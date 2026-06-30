"""Payments Rail QE Agent — FastAPI app.

Generates rail-aware test SCENARIOS (Given/When/Then) for payment flows with:
  • Static RAG via rules/<region>.yaml (M2)
  • Contextual engineering — region/rail/compliance auto-detection (M3)
  • LLM enrichment pass for Given/When/Then prose (M4)
  • Conversational refinement via /chat/stream (M5)
  • Attachment upload + gap analysis (M6)
  • Dynamic RAG via Knowledge Base project IDs (M7)
"""
from __future__ import annotations

import asyncio
import json
import re
import sys
import uuid
from pathlib import Path
from typing import Any, Literal, Optional

# UTF-8 console (Windows safety)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from dotenv import load_dotenv

# Shared agents/.env (../.env relative to this file)
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import attachments, context_detector, enricher, generator, guardrails, kb_client, rules_loader
from . import upstream_adapter, upstream_client
from .llm_client import call_llm
from .upstream_client import UPSTREAM_ENABLED_DEFAULT, LLMConfig


# ─── Pydantic models ─────────────────────────────────────────────────────────


class DeepSpeciStoryLite(BaseModel):
    id: Optional[str] = None
    title: Optional[str] = None
    refined_requirement: Optional[str] = None
    acceptance_criteria: list[str] = Field(default_factory=list)


class AttachmentRef(BaseModel):
    upload_id: str
    kind: str = "existing_test_cases"


class PaymentsRailRequest(BaseModel):
    deepspeci_story: Optional[DeepSpeciStoryLite] = None
    prompt: Optional[str] = None
    rails: list[str] = Field(default_factory=list)
    regions: list[str] = Field(default_factory=list)
    message_formats: list[str] = Field(default_factory=list)
    compliance_packs: list[str] = Field(default_factory=list)
    attachments: list[AttachmentRef] = Field(default_factory=list)
    tenant_id: Optional[str] = None
    product_id: Optional[str] = None
    kb_project_ids: list[str] = Field(default_factory=list)
    use_llm: bool = False
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    llm_temperature: float = 0.3
    max_scenarios: int = 24
    iterations_max: int = 3
    use_upstream_agents: Optional[bool] = None  # None → use env default
    embedding_integration: Optional[dict[str, Any]] = None  # KB embedding provider config from backend


class ChatMessage(BaseModel):
    role: Literal["user", "assistant", "system"] = "user"
    content: str


class ChatRequest(BaseModel):
    transcript: list[ChatMessage]
    current_scenarios: list[dict[str, Any]] = Field(default_factory=list)
    user_story: Optional[dict[str, Any]] = None
    user_stories: list[dict[str, Any]] = Field(default_factory=list)
    detected_context: Optional[dict[str, Any]] = None
    upload_ids: list[str] = Field(default_factory=list)
    kb_project_ids: list[str] = Field(default_factory=list)
    use_llm: bool = True
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    llm_temperature: float = 0.4


class DetectRequest(BaseModel):
    prompt: Optional[str] = None
    user_story_text: Optional[str] = None
    rails: list[str] = Field(default_factory=list)
    regions: list[str] = Field(default_factory=list)
    message_formats: list[str] = Field(default_factory=list)
    compliance_packs: list[str] = Field(default_factory=list)


# ─── App state ───────────────────────────────────────────────────────────────


_active_tasks: dict[str, asyncio.Event] = {}
_uploads: dict[str, dict[str, Any]] = {}


def create_app() -> FastAPI:
    app = FastAPI(
        title="Payments Rail QE Agent",
        description="Rail-aware test scenario generation with static + dynamic RAG",
        version="0.2.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # ── Read-only metadata ────────────────────────────────────────────────

    @app.get("/health")
    def health():
        return {
            "status": "ok",
            "version": "0.2.0",
            "milestone": "M2-M7",
            "available_regions": rules_loader.list_available_regions(),
        }

    @app.get("/config")
    def config():
        glossary = rules_loader.load_glossary()
        return {
            "rails": rules_loader.list_supported_rails(),
            "regions": rules_loader.list_available_regions(),
            "rails_by_region": rules_loader.list_rails_by_region(),
            "message_formats": ["pain.001", "pacs.008", "pacs.002", "MT103", "MT202", "NACHA"],
            "compliance_packs": rules_loader.list_compliance_packs(),
            "scenario_categories": [
                "happy_path", "negative", "boundary", "regulatory", "operational"
            ],
            "max_scenarios_default": 24,
            "guardrails": {
                "approved_rails": glossary.get("approved_rails", []),
                "approved_customer_tiers": glossary.get("approved_customer_tiers", []),
                "approved_corridor_classifications": glossary.get(
                    "approved_corridor_classifications", []
                ),
                "approved_message_formats": glossary.get("approved_message_formats", []),
                "confidence_labels": glossary.get("confidence_labels", []),
                "source_basis_labels": glossary.get("source_basis_labels", []),
                "fallback_wording": glossary.get("fallback_wording", {}),
                "cash_funded_indicators": glossary.get("cash_funded_indicators", []),
            },
        }

    # ── M3 detector exposed for the UI ────────────────────────────────────

    @app.post("/context/detect")
    def detect(req: DetectRequest):
        return context_detector.detect_context(
            prompt=req.prompt,
            user_story_text=req.user_story_text,
            explicit_rails=req.rails,
            explicit_regions=req.regions,
            explicit_compliance_packs=req.compliance_packs,
            explicit_message_formats=req.message_formats,
        )

    # ── M6 attachments ────────────────────────────────────────────────────

    @app.post("/attachments/upload")
    async def upload(file: UploadFile = File(...), kind: str = Form("existing_test_cases")):
        raw = await file.read()
        result = attachments.parse_upload(file.filename or "upload", raw)
        if result.error:
            raise HTTPException(status_code=400, detail=result.error)
        upload_id = str(uuid.uuid4())
        _uploads[upload_id] = {
            "filename": file.filename,
            "kind": kind,
            "test_cases": result.test_cases,
            "warnings": result.warnings,
        }
        return {
            "upload_id": upload_id,
            "filename": file.filename,
            "test_case_count": len(result.test_cases),
            "warnings": result.warnings,
            "preview": [
                {"external_id": tc.external_id, "title": tc.title, "tags": tc.tags}
                for tc in result.test_cases[:5]
            ],
        }

    @app.get("/attachments/{upload_id}")
    def get_upload(upload_id: str):
        info = _uploads.get(upload_id)
        if not info:
            raise HTTPException(status_code=404, detail="upload not found")
        return {
            "upload_id": upload_id,
            "filename": info["filename"],
            "kind": info["kind"],
            "test_case_count": len(info["test_cases"]),
            "warnings": info["warnings"],
        }

    @app.delete("/attachments/{upload_id}")
    def delete_upload(upload_id: str):
        _uploads.pop(upload_id, None)
        return {"status": "deleted", "upload_id": upload_id}

    # ── Streaming generation (main entry) ─────────────────────────────────

    @app.post("/generate/stream")
    async def generate_stream(req: PaymentsRailRequest):
        task_id = str(uuid.uuid4())
        cancel_event = asyncio.Event()
        _active_tasks[task_id] = cancel_event

        async def stream():
            try:
                yield _sse({"event": "started", "task_id": task_id})
                async for evt in _run_pipeline(task_id, req, cancel_event):
                    yield evt
            finally:
                _active_tasks.pop(task_id, None)

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.post("/generate/cancel")
    def cancel(task_id: str):
        ev = _active_tasks.get(task_id)
        if ev:
            ev.set()
            return {"status": "cancelling", "task_id": task_id}
        return {"status": "not_found", "task_id": task_id}

    # ── M5 conversational refinement ──────────────────────────────────────

    @app.post("/chat/stream")
    async def chat_stream(req: ChatRequest):
        task_id = str(uuid.uuid4())
        cancel_event = asyncio.Event()
        _active_tasks[task_id] = cancel_event

        async def stream():
            try:
                yield _sse({"event": "started", "task_id": task_id})
                async for evt in _run_chat(task_id, req, cancel_event):
                    yield evt
            finally:
                _active_tasks.pop(task_id, None)

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return app


# ─── SSE helper ──────────────────────────────────────────────────────────────


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


# ─── Main generation pipeline ────────────────────────────────────────────────


async def _run_pipeline(task_id: str, req: PaymentsRailRequest, cancel: asyncio.Event):
    """Full pipeline: optional upstream chaining (DeepSpeci → CaseGeni) →
    detect → draft story → generate skeletons → KB → enrich → gap.

    When upstream chaining is enabled and the agents are reachable, the result
    preserves every DeepSpeci user story and every CaseGeni test case, merging
    them alongside the rule-driven Payments Rail scenarios into a single view.
    """

    use_upstream = (
        req.use_upstream_agents
        if req.use_upstream_agents is not None
        else UPSTREAM_ENABLED_DEFAULT
    )
    llm_cfg = LLMConfig(
        provider=req.llm_provider,
        model=req.llm_model,
        api_key=req.llm_api_key,
        endpoint=req.llm_endpoint,
        temperature=req.llm_temperature,
    )
    upstream_meta: dict[str, Any] = {
        "enabled": use_upstream,
        "deepspeci": {"called": False, "ok": False, "story_count": 0},
        "casegeni": {"called": False, "ok": False, "test_case_count": 0},
    }
    deepspeci_stories: list[dict[str, Any]] = []
    casegeni_test_cases: list[dict[str, Any]] = []

    # Diagnostic: surface the KB projects forwarded into the chain so we can
    # confirm the frontend's selection actually reached the agent (we have
    # historically seen the default ['global'] silently override real picks).
    print(f"[payments-rail] task={task_id} kb_project_ids={req.kb_project_ids!r} use_upstream={use_upstream}")

    # ── 0a. DeepSpeci — refine raw prompt into structured user stories ──
    initial_prompt = (req.prompt or "").strip() or _user_story_text(req) or ""

    # Input validation — bail out early on prompts that are too vague,
    # empty, or clearly outside the payments domain so we don't waste an
    # entire LLM-driven pipeline run on garbage in.
    validation_error = _validate_prompt(initial_prompt, req)
    if validation_error:
        yield _sse({
            "event": "validation_error",
            "task_id": task_id,
            "detail": validation_error,
        })
        return

    # Pre-fetch payments-rail KB chunks so the same context that powers the
    # M7 enrichment also shapes the user stories DeepSpeci generates. Without
    # this the RAG-on vs RAG-off runs produce nearly identical stories
    # because DeepSpeci only sees the raw user prompt either way.
    early_kb_chunks: list[dict[str, Any]] = []
    if use_upstream and req.kb_project_ids and initial_prompt:
        try:
            early_kb_chunks = await asyncio.to_thread(
                kb_client.fetch_kb_context,
                kb_project_ids=req.kb_project_ids,
                query=initial_prompt[:500],
                top_k=4,
                embedding_integration=req.embedding_integration,
            )
        except Exception as exc:  # pragma: no cover - defensive
            print(f"[payments-rail] early KB fetch failed: {exc}")
            early_kb_chunks = []
        print(
            f"[payments-rail] early KB enrichment for DeepSpeci: "
            f"{len(early_kb_chunks)} chunk(s) from projects={req.kb_project_ids}"
        )

    # If we have KB context, prepend it to the prompt as a "Knowledge base
    # context" preamble so DeepSpeci's story generation is grounded in the
    # tenant's payments domain (regulations, scheme rules, etc.).
    deepspeci_prompt = initial_prompt
    if early_kb_chunks:
        kb_section = kb_client.kb_context_to_prompt_section(early_kb_chunks)
        if kb_section:
            deepspeci_prompt = (
                f"{kb_section}\n\n"
                f"---\n"
                f"User request:\n{initial_prompt}"
            )

    if use_upstream and initial_prompt:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        yield _sse({
            "event": "progress",
            "stage": "deepspeci",
            "percent": 8,
            "detail": (
                f"Refining requirements with DeepSpeci"
                + (f" (with {len(early_kb_chunks)} KB chunks)" if early_kb_chunks else "")
                + "…"
            ),
        })
        upstream_meta["deepspeci"]["called"] = True
        ds_result = await upstream_client.call_deepspeci(
            prompt=deepspeci_prompt,
            llm=llm_cfg,
            kb_project_ids=req.kb_project_ids or None,
            sector_hint="bfsi",
            embedding_integration=req.embedding_integration,
        )
        if ds_result and isinstance(ds_result.get("user_stories"), list):
            deepspeci_stories = ds_result["user_stories"] or []
            upstream_meta["deepspeci"]["ok"] = True
            upstream_meta["deepspeci"]["story_count"] = len(deepspeci_stories)
            yield _sse({
                "event": "progress",
                "stage": "deepspeci_done",
                "percent": 20,
                "detail": f"DeepSpeci returned {len(deepspeci_stories)} user story(ies)",
            })
        else:
            yield _sse({
                "event": "warning",
                "stage": "deepspeci",
                "detail": "DeepSpeci unavailable or returned no stories — continuing without refinement",
            })

    # ── 0b. CaseGeni — generic test cases from the refined stories ──
    if use_upstream and deepspeci_stories:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        yield _sse({
            "event": "progress",
            "stage": "casegeni",
            "percent": 22,
            "detail": f"Generating CaseGeni test cases for {len(deepspeci_stories)} story(ies)…",
        })
        upstream_meta["casegeni"]["called"] = True

        # CaseGeni doesn't natively preserve multi-story → multi-test-case
        # mapping when fed plain-text headers. We call it ONCE PER STORY in
        # parallel so each test case can be tagged with the correct
        # ``story_id`` (DeepSpeci's US-001 / US-002 / …). This is what makes
        # the UI's per-story scenario grouping work for multi-story prompts.
        async def _run_one(story: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
            sid = story.get("story_id") or ""
            one_text = upstream_adapter.deepspeci_stories_to_text([story])
            res = await upstream_client.call_casegeni(
                text=one_text,
                llm=llm_cfg,
                kb_project_ids=req.kb_project_ids or None,
                sector_hint="bfsi",
                embedding_integration=req.embedding_integration,
            )
            tcs = (res or {}).get("test_cases") or []
            # Force-tag every test case with the originating story_id, since
            # CaseGeni assigns its own opaque IDs.
            for tc in tcs:
                if isinstance(tc, dict):
                    tc["story_id"] = sid
            return sid, tcs

        cg_results = await asyncio.gather(
            *(_run_one(s) for s in deepspeci_stories),
            return_exceptions=True,
        )
        casegeni_test_cases = []
        ok_stories = 0
        for entry in cg_results:
            if isinstance(entry, Exception):
                continue
            _sid, tcs = entry
            if tcs:
                ok_stories += 1
                casegeni_test_cases.extend(tcs)

        if casegeni_test_cases:
            upstream_meta["casegeni"]["ok"] = True
            upstream_meta["casegeni"]["test_case_count"] = len(casegeni_test_cases)
            yield _sse({
                "event": "progress",
                "stage": "casegeni_done",
                "percent": 32,
                "detail": (
                    f"CaseGeni returned {len(casegeni_test_cases)} test case(s) "
                    f"across {ok_stories}/{len(deepspeci_stories)} story(ies)"
                ),
            })
        else:
            yield _sse({
                "event": "warning",
                "stage": "casegeni",
                "detail": "CaseGeni unavailable or returned no test cases — continuing with rule-driven scenarios only",
            })

    # 1. Context detection (M3) — boosted with DeepSpeci story text when present
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    await asyncio.sleep(0.05)
    user_story_text = (
        upstream_adapter.deepspeci_stories_to_text(deepspeci_stories)
        if deepspeci_stories
        else _user_story_text(req)
    )
    context = context_detector.detect_context(
        prompt=req.prompt,
        user_story_text=user_story_text,
        explicit_rails=req.rails,
        explicit_regions=req.regions,
        explicit_compliance_packs=req.compliance_packs,
        explicit_message_formats=req.message_formats,
    )
    yield _sse({
        "event": "progress",
        "stage": "context_gathered",
        "percent": 40,
        "detail": f"Detected {len(context['rails'])} rail(s), {len(context['regions'])} region(s)",
        "context": context,
    })

    # 2. Build merged user-story list — preserve every DeepSpeci story.
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    if deepspeci_stories:
        user_stories = [
            upstream_adapter.deepspeci_story_to_payments_rail(s)
            for s in deepspeci_stories
        ]
    else:
        user_stories = [_draft_user_story(req, context)]
    primary_story = user_stories[0]
    yield _sse({
        "event": "progress",
        "stage": "story_drafted",
        "percent": 48,
        "detail": f"Prepared {len(user_stories)} user story(ies)",
    })

    # 3. Rule-driven skeleton generation (Payments Rail M2) — domain
    #    specific scenarios tagged against the primary story.
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    rule_skeletons = generator.generate_skeleton_scenarios(
        detected=context,
        prompt=req.prompt,
        max_scenarios=req.max_scenarios,
    )
    # Distribute rule-driven skeletons round-robin across DeepSpeci stories so
    # every story has at least some scenarios. When there's only one story
    # this collapses to the original behaviour.
    story_ids = [s.get("id") for s in user_stories if s.get("id")] or [primary_story.get("id")]
    for idx, sc in enumerate(rule_skeletons):
        sc.setdefault("upstream_story_id", story_ids[idx % len(story_ids)])
        sc.setdefault("source_basis", ["Payments Rail rules"])

    # 3b. CaseGeni scenarios — merge alongside rule-driven skeletons.
    cg_scenarios = upstream_adapter.casegeni_test_cases_to_scenarios(
        casegeni_test_cases,
        context=context,
        fallback_rail=(context.get("rails") or ["EFT"])[0],
        fallback_region=(context.get("regions") or ["SA"])[0],
    )

    # When CaseGeni returned scenarios, surface ONLY those (per requirement:
    # "Generated Test Scenarios should match those produced by CaseGenI").
    # Rule-driven skeletons are kept as a fallback for the offline / no-LLM
    # case so payments-rail still produces something useful when upstream is
    # disabled or unreachable.
    if cg_scenarios:
        skeletons = cg_scenarios
    else:
        skeletons = rule_skeletons

    # M8 guardrails — provenance + cash-funded detection (initial pass)
    cash_funded = guardrails.is_cash_funded(req.prompt, user_story_text)
    skeletons = guardrails.stamp_provenance(
        skeletons,
        explicit_rails=req.rails,
        detected_rails=context.get("rails", []),
        has_kb_context=bool(req.kb_project_ids),
        has_attachments=bool(req.attachments),
    )
    skeletons = guardrails.validate_scenarios(skeletons, cash_funded=cash_funded)
    yield _sse({
        "event": "progress",
        "stage": "scenarios_generated",
        "percent": 60,
        "detail": (
            f"Generated {len(skeletons)} scenario(s) "
            f"({'CaseGeni A4' if cg_scenarios else 'rule-driven fallback'})"
        ),
    })

    # 4. Dynamic RAG via Knowledge Base (M7) — reuse early-fetched chunks
    #    when available so we don't pay for two embedding calls per run.
    kb_chunks: list[dict[str, Any]] = list(early_kb_chunks)
    if req.kb_project_ids and not kb_chunks:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        query = " ".join(filter(None, [req.prompt, user_story_text]))[:500] or "payment scenarios"
        kb_chunks = await asyncio.to_thread(
            kb_client.fetch_kb_context,
            kb_project_ids=req.kb_project_ids,
            query=query,
            top_k=5,
            embedding_integration=req.embedding_integration,
        )
        print(
            f"[payments-rail] KB enrichment: retrieved {len(kb_chunks)} chunk(s) "
            f"from projects={req.kb_project_ids} query={query[:80]!r}"
        )
    if req.kb_project_ids:
        yield _sse({
            "event": "progress",
            "stage": "kb_retrieved",
            "percent": 70,
            "detail": f"Using {len(kb_chunks)} KB chunk(s) for enrichment",
        })

    # 5. LLM enrichment (M4)
    if req.use_llm and skeletons:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        yield _sse({
            "event": "progress",
            "stage": "enriching",
            "percent": 80,
            "detail": "Enriching scenarios with LLM",
        })
        kb_section = kb_client.kb_context_to_prompt_section(kb_chunks)
        story_text_for_enrich = (user_story_text or "") + ("\n\n" + kb_section if kb_section else "")
        try:
            skeletons = await asyncio.to_thread(
                enricher.enrich_scenarios,
                skeletons,
                context=context,
                user_story_text=story_text_for_enrich,
                provider=req.llm_provider,
                model=req.llm_model,
                api_key=req.llm_api_key,
                endpoint=req.llm_endpoint,
                temperature=req.llm_temperature,
                cash_funded=cash_funded,
            )
        except Exception as exc:  # pragma: no cover - defensive
            yield _sse({
                "event": "warning",
                "stage": "enriching",
                "detail": f"LLM enrichment failed: {exc} — using deterministic skeletons",
            })

    yield _sse({
        "event": "progress",
        "stage": "enriched",
        "percent": 90,
        "detail": "Filled Given/When/Then for each scenario",
    })

    # 6. Gap analysis (M6) if attachments present
    gap: dict[str, Any] | None = None
    existing_cases = _existing_cases_from_attachments(req.attachments)
    if existing_cases:
        gap = attachments.gap_analysis(existing_cases, skeletons)
        yield _sse({
            "event": "progress",
            "stage": "gap_analysis",
            "percent": 95,
            "detail": (
                f"Gap analysis: {gap['stats']['duplicate_count']} duplicate(s), "
                f"{gap['stats']['new_coverage_count']} new, "
                f"{gap['stats']['uncovered_count']} uncovered existing"
            ),
        })

    coverage: dict[str, list[str]] = {}
    for sc in skeletons:
        for rid in sc.get("rule_references", []):
            coverage.setdefault(rid, []).append(sc["scenario_id"])

    result = {
        "task_id": task_id,
        "user_story": primary_story,          # backward-compat: primary only
        "user_stories": user_stories,         # NEW: all DeepSpeci stories
        "detected_context": context,
        "scenarios": skeletons,
        "scenario_coverage_matrix": coverage,
        "gap_analysis": gap,
        "kb_chunks": kb_chunks if kb_chunks else None,
        "upstream_meta": upstream_meta,
    }
    yield _sse({"event": "complete", "task_id": task_id, "result": result})


# ─── Helpers ─────────────────────────────────────────────────────────────────


# Words that indicate the prompt is at least vaguely about payments / banking.
# A prompt with NONE of these keywords is almost certainly off-domain (e.g.
# "write me a poem", "what's the weather"). Lower-cased, partial-match.
_PAYMENTS_KEYWORDS = (
    "payment", "transfer", "transaction", "remittance", "wire", "ach",
    "rtgs", "rtp", "swift", "iso 20022", "pacs", "pain", "mt103", "mt202",
    "nacha", "sepa", "faster payment", "fps", "upi", "imps", "neft",
    "eft", "card", "settle", "settlement", "clearing", "beneficiary",
    "remit", "payee", "payer", "debit", "credit", "balance", "kyc",
    "aml", "sanction", "ofac", "fica", "finsurv", "sarb", "fatca",
    "compliance", "reg e", "psd2", "iban", "swift bic", "routing",
    "account", "bank", "fund", "money", "currency", "fx", "forex",
    "cross-border", "domestic", "instant", "batch", "scheme",
)

# Rails / regions that we explicitly DO NOT support — used to give a friendly
# rejection rather than letting the pipeline grind through 3 minutes of LLM
# calls on something we can't handle well.
_UNSUPPORTED_HINTS = (
    "crypto", "bitcoin", "ethereum", "blockchain", "token", "nft",
    "gift card", "voucher", "loyalty point",
)


def _validate_prompt(prompt: str, req: PaymentsRailRequest) -> str | None:
    """Return a user-facing error string if the prompt is unusable; else None."""
    p = (prompt or "").strip()
    if not p:
        return (
            "Please describe a payment scenario you'd like to test "
            "(for example: \"R50,000 cross-border EFT from SA to Namibia\")."
        )
    if len(p) < 12:
        return (
            "Your brief is too short to generate meaningful test scenarios. "
            "Please add more detail about the payment rail, region, amount, "
            "and any compliance constraints."
        )
    p_lower = p.lower()
    for token in _UNSUPPORTED_HINTS:
        if token in p_lower:
            return (
                f"Your brief mentions \"{token}\", which is outside the scope "
                f"of the Payments Rail QE agent. This agent generates test "
                f"scenarios for traditional payment rails (EFT, RTGS, ACH, "
                f"SWIFT, RTP, etc.). Please rephrase your scenario."
            )
    # Off-domain check — only when no rails/regions/compliance are explicitly
    # specified (those override the keyword heuristic).
    if not (req.rails or req.regions or req.compliance_packs or req.message_formats):
        if not any(kw in p_lower for kw in _PAYMENTS_KEYWORDS):
            return (
                "Your brief doesn't appear to describe a payment scenario. "
                "Please include details such as the payment rail (EFT, ACH, "
                "RTGS, SWIFT, RTP…), region, amount, and any compliance "
                "constraints."
            )
    return None


def _user_story_text(req: PaymentsRailRequest) -> str | None:
    if req.deepspeci_story and (req.deepspeci_story.refined_requirement or req.deepspeci_story.title):
        story = req.deepspeci_story
        return "\n".join(filter(None, [
            story.title,
            story.refined_requirement,
            *(story.acceptance_criteria or []),
        ]))
    return req.prompt


def _draft_user_story(req: PaymentsRailRequest, context: dict[str, list[str]]) -> dict[str, Any]:
    if req.deepspeci_story and req.deepspeci_story.title:
        ds = req.deepspeci_story
        return {
            "id": ds.id or "PR-US-001",
            "title": ds.title,
            "as_a": "Retail banking customer",
            "i_want": ds.refined_requirement or "to execute the payment flow",
            "so_that": "the obligation is settled while remaining compliant",
            "acceptance_criteria": ds.acceptance_criteria or _default_acceptance_criteria(context),
        }
    rail = (context.get("rails") or ["EFT"])[0]
    title = (req.prompt or f"Payment flow on {rail}")[:160]
    return {
        "id": "PR-US-001",
        "title": title,
        "as_a": "Retail banking customer",
        "i_want": f"to transfer funds via {rail}",
        "so_that": "the obligation settles while staying compliant with scheme and regulatory rules",
        "acceptance_criteria": _default_acceptance_criteria(context),
    }


def _default_acceptance_criteria(context: dict[str, list[str]]) -> list[str]:
    return [
        "All mandatory checks (KYC, balance, sanctions) must run before submission",
        f"Successful payments must dispatch a valid {(context.get('message_formats') or ['ISO 20022'])[0]} message",
        "Threshold-triggered regulatory filings must be generated automatically",
    ]


def _existing_cases_from_attachments(refs: list[AttachmentRef]) -> list[attachments.ExistingTestCase]:
    out: list[attachments.ExistingTestCase] = []
    for ref in refs:
        info = _uploads.get(ref.upload_id)
        if not info:
            continue
        out.extend(info["test_cases"])
    return out


# ─── Chat pipeline (M5) ──────────────────────────────────────────────────────


_CHAT_SYSTEM_PROMPT_BASE = """You are the Payments Rail QE assistant. The user is iteratively
refining a set of payment test scenarios. You will receive:
  • the conversation transcript so far
  • the current scenarios (already enriched)
  • the user story and detected context

The user may ask to:
  • add a new scenario for a specific edge case
  • refine an existing scenario by id
  • explain a rule reference
  • adjust the user story

ALWAYS respond with STRICT JSON in this shape:

{
  "assistant_message": "<short conversational reply to show in the chat>",
  "scenario_patches": [
    {
      "action": "add" | "update" | "remove",
      "scenario_id": "<existing id for update/remove; new id like PR-SC-NN for add>",
      "scenario": { /* full TestScenario object with rail_confidence + source_basis — required for add/update */ }
    }
  ],
  "story_patch": { /* OPTIONAL — replacement user_story object */ } | null
}

Preserve rule_references on any updated scenario. Never invent regulatory rules; only
use those the user mentioned or that already appear in the scenario set.
"""


def _chat_system_prompt() -> str:
    return _CHAT_SYSTEM_PROMPT_BASE + "\n\n" + guardrails.build_prompt_section()


async def _run_chat(task_id: str, req: ChatRequest, cancel: asyncio.Event):
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return

    yield _sse({"event": "progress", "stage": "thinking", "percent": 20})

    user_msg = json.dumps({
        "transcript": [m.model_dump() for m in req.transcript],
        "current_scenarios": req.current_scenarios,
        "user_story": req.user_story,
        "user_stories": req.user_stories,
        "detected_context": req.detected_context,
    }, indent=2)

    try:
        raw = await asyncio.to_thread(
            call_llm,
            system=_chat_system_prompt(),
            user="Process this chat turn:\n\n" + user_msg,
            provider=req.llm_provider,
            model=req.llm_model,
            api_key=req.llm_api_key,
            endpoint=req.llm_endpoint,
            temperature=req.llm_temperature,
            max_tokens=6000,
        )
    except Exception as exc:
        yield _sse({"event": "error", "detail": f"LLM call failed: {exc}"})
        return

    parsed = _parse_chat_response(raw)
    if not parsed:
        yield _sse({
            "event": "complete",
            "task_id": task_id,
            "result": {
                "assistant_message": "I couldn't parse a clean response — please rephrase your request.",
                "scenario_patches": [],
                "story_patch": None,
            },
        })
        return

    # Guardrails on any scenario patches returned by the LLM.
    cash_funded = guardrails.is_cash_funded(
        " ".join(m.content for m in req.transcript if m.role == "user")
    )
    patched_scenarios: list[dict[str, Any]] = []
    for patch in parsed.get("scenario_patches") or []:
        sc = patch.get("scenario")
        if isinstance(sc, dict):
            patched_scenarios.append(sc)
    if patched_scenarios:
        validated = guardrails.validate_scenarios(patched_scenarios, cash_funded=cash_funded)
        validated_by_id = {v.get("scenario_id"): v for v in validated}
        for patch in parsed["scenario_patches"]:
            sc = patch.get("scenario")
            if isinstance(sc, dict):
                v = validated_by_id.get(sc.get("scenario_id"))
                if v:
                    patch["scenario"] = v

    yield _sse({"event": "complete", "task_id": task_id, "result": parsed})


def _parse_chat_response(raw: str) -> dict[str, Any] | None:
    if not raw:
        return None
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.MULTILINE).strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return None
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            return None
    if not isinstance(data, dict):
        return None
    return {
        "assistant_message": data.get("assistant_message", "") or "",
        "scenario_patches": data.get("scenario_patches", []) or [],
        "story_patch": data.get("story_patch"),
    }


# Module-level app for uvicorn
app = create_app()
