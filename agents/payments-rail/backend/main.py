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
from .llm_client import call_llm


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


class ChatMessage(BaseModel):
    role: Literal["user", "assistant", "system"] = "user"
    content: str


class ChatRequest(BaseModel):
    transcript: list[ChatMessage]
    current_scenarios: list[dict[str, Any]] = Field(default_factory=list)
    user_story: Optional[dict[str, Any]] = None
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
    """Full pipeline: detect → draft story → generate skeletons → KB → enrich → gap."""

    # 1. Context detection (M3)
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    await asyncio.sleep(0.1)
    user_story_text = _user_story_text(req)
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
        "percent": 15,
        "detail": f"Detected {len(context['rails'])} rail(s), {len(context['regions'])} region(s)",
        "context": context,
    })

    # 2. Story drafting
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    story = _draft_user_story(req, context)
    yield _sse({
        "event": "progress",
        "stage": "story_drafted",
        "percent": 30,
        "detail": "Drafted user story",
    })

    # 3. Rule-driven skeleton generation (M2)
    if cancel.is_set():
        yield _sse({"event": "cancelled", "task_id": task_id}); return
    skeletons = generator.generate_skeleton_scenarios(
        detected=context,
        prompt=req.prompt,
        max_scenarios=req.max_scenarios,
    )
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
        "percent": 55,
        "detail": f"Generated {len(skeletons)} skeleton scenario(s)",
    })

    # 4. Dynamic RAG via Knowledge Base (M7)
    kb_chunks: list[dict[str, Any]] = []
    if req.kb_project_ids:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        query = " ".join(filter(None, [req.prompt, user_story_text]))[:500] or "payment scenarios"
        kb_chunks = await asyncio.to_thread(
            kb_client.fetch_kb_context,
            kb_project_ids=req.kb_project_ids,
            query=query,
            top_k=5,
        )
        yield _sse({
            "event": "progress",
            "stage": "kb_retrieved",
            "percent": 65,
            "detail": f"Retrieved {len(kb_chunks)} KB chunk(s)",
        })

    # 5. LLM enrichment (M4)
    if req.use_llm and skeletons:
        if cancel.is_set():
            yield _sse({"event": "cancelled", "task_id": task_id}); return
        yield _sse({
            "event": "progress",
            "stage": "enriching",
            "percent": 75,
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
        "percent": 85,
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
        "user_story": story,
        "detected_context": context,
        "scenarios": skeletons,
        "scenario_coverage_matrix": coverage,
        "gap_analysis": gap,
        "kb_chunks": kb_chunks if kb_chunks else None,
    }
    yield _sse({"event": "complete", "task_id": task_id, "result": result})


# ─── Helpers ─────────────────────────────────────────────────────────────────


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
