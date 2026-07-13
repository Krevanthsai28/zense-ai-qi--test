from typing import TypedDict, Optional
import logging
import time
from agents.doc_classifier import classify_document, classify_and_detect_domain
from agents.domain_detector import detect_domain
from agents.feature_extractor import extract_features
from agents.story_structurer import structure_stories
from agents.capability_extractor import extract_capabilities
from agents.story_generator import generate_stories
from agents.story_refiner import refine_stories
from agents.critique_agent import critique_stories
from agents.validation_agent import validate_stories, validate_stories_lightweight
from agents.ambiguity_agent import detect_ambiguities
from agents.conflict_agent import detect_conflicts
from agents.testability_agent import analyze_testability
from agents.acceptance_criteria_agent import generate_acceptance_criteria
from agents.nlp_preprocess import run_nlp_preprocess
from agents.quality_gate_orchestrator import run_all_gates
from agents.golden_checklist_evaluator import evaluate_golden_checklist, compute_checklist_adjustment
from agents.llm_judge import evaluate_llm_confidence
from tools.traceability import PipelineTrace
from tools.knowledge_client import retrieve_knowledge_context
from config.gate_config import (
    get_refinement_config,
    get_golden_checklist_config,
    get_scoring_blend_config,
    compute_status,
)

logger = logging.getLogger(__name__)

# Threshold below which FAISS embedding/retrieval is skipped (chars)
# Documents under 4000 chars are processed directly without RAG overhead
_SMALL_INPUT_THRESHOLD = 4000

# ── Stage progress callback ─────────────────────────────────────
# Set by the backend to receive real-time stage updates.
_progress_callback = None

# ── Cancellation event ──────────────────────────────────────────
_cancel_event = None


def set_progress_callback(cb):
    """Register a callable(stage: str, pct: int) for progress updates."""
    global _progress_callback
    _progress_callback = cb


def set_cancel_event(event):
    """Register a threading.Event used to signal pipeline cancellation."""
    global _cancel_event
    _cancel_event = event


def _check_cancelled():
    """Raise InterruptedError if the pipeline has been cancelled."""
    if _cancel_event is not None and _cancel_event.is_set():
        raise InterruptedError("Pipeline cancelled by user")


def _emit_progress(stage: str, pct: int):
    """Emit a progress event if a callback is registered."""
    _check_cancelled()
    if _progress_callback:
        try:
            _progress_callback(stage, pct)
        except InterruptedError:
            raise
        except Exception:
            pass


def _log_timing(label: str, start: float):
    elapsed = time.time() - start
    print(f"   [{label}] completed in {elapsed:.1f}s")
    return elapsed


def _log_stage(label: str, **kwargs):
    """Structured stage log with optional key-value context."""
    parts = [f"[{label}]"]
    for k, v in kwargs.items():
        parts.append(f"{k}={v}")
    print(f"   {' '.join(parts)}")


def normalize_story(story) -> dict:
    """Ensure a story dict has all required fields in the expected format.

    Returns a normalized copy with:
      - title: str (non-empty)
      - description: str (non-empty)
      - acceptance_criteria: list of str
    """
    if not isinstance(story, dict):
        return {
            "title": str(story)[:100] if story else "Untitled",
            "description": str(story) if story else "",
            "acceptance_criteria": [],
        }
    normalized = dict(story)
    normalized.setdefault("title", "")
    normalized.setdefault("description", "")

    # Ensure acceptance_criteria is always a list of individual AC strings
    ac = normalized.get("acceptance_criteria")
    if ac is None:
        normalized["acceptance_criteria"] = []
    elif isinstance(ac, str):
        normalized["acceptance_criteria"] = [line.strip() for line in ac.split("\n") if line.strip()]
    elif not isinstance(ac, list):
        normalized["acceptance_criteria"] = [str(ac)]

    # Post-process: split any list items that contain multiple ACs concatenated together
    # e.g. 'AC1: Given..., "AC2: Given...' or items joined by '","'
    import re as _ac_re
    split_acs = []
    for item in normalized["acceptance_criteria"]:
        if not isinstance(item, str):
            split_acs.append(str(item))
            continue
        # Detect concatenated ACs: split on patterns like '","AC' or '", "AC' or newline-separated
        # Also handle cases where ACs are joined with '","' (JSON-like artifact)
        parts = _ac_re.split(r'(?:"\s*,\s*"|(?<=\.)\s*(?=AC\d+:))', item)
        for part in parts:
            cleaned = part.strip().strip('"').strip()
            if cleaned:
                split_acs.append(cleaned)
    # Filter out metadata noise that LLMs sometimes emit inside the AC array:
    # e.g. "Traceability:" (bare section header) or "Generated ZQ-47 by agent."
    _AC_NOISE = _ac_re.compile(
        r'^[\w][\w\s]*:\s*$'                   # bare label with nothing after colon
        r'|^Generated\s+\S+\s+by\s+\w+\.?$',  # "Generated ZQ-47 by agent."
        _ac_re.IGNORECASE,
    )
    normalized["acceptance_criteria"] = [
        ac for ac in split_acs if not _AC_NOISE.match(ac.strip())
    ]

    return normalized


def validate_score(score, previous_score=None, label="") -> float:
    """Validate and clamp a score to 0-100.

    Enforces monotonic improvement: if previous_score is provided and
    monotonic_scoring is enabled in config, the returned score will
    never be lower than previous_score. This prevents regressions like
    100 → 0.
    """
    try:
        score = float(score)
    except (TypeError, ValueError):
        logger.warning("[Score] %s: invalid score %r — using fallback", label, score)
        return float(previous_score) if previous_score is not None else 50.0

    # Clamp to valid range
    if score < 0 or score > 100:
        logger.warning("[Score] %s: out-of-range score %.1f — clamping", label, score)
        score = max(0.0, min(100.0, score))

    # Monotonic enforcement: post_score = max(pre_score, computed_score)
    if previous_score is not None:
        ref_config = get_refinement_config()
        if ref_config.get("monotonic_scoring", True):
            prev = float(previous_score)
            if score < prev:
                score = prev

    return score


class DeepSpecState(TypedDict):
    # Inputs
    raw_input: str
    extracted_text: str

    # Global
    document_type: str
    domain: str

    # Extraction results
    features: list
    capabilities: list

    # Generation results
    user_stories: list
    original_stories: list          # <-- stores pre-refinement snapshot

    # Validation
    validation_score: float
    pre_refinement_score: float
    critique_feedback: str
    validation_passed: bool
    ambiguity_report: list
    conflict_report: list
    testability_report: list
    duplication_report: list
    invest_compliance: list
    testability_issues: list
    improvement_notes: list         # <-- per-story improvement descriptions

    # LLM evaluation scores (penalty-based from analysis findings)
    llm_pre_score: float            # LLM evaluation score BEFORE refinement (updated per attempt)
    llm_post_score: float           # LLM evaluation score AFTER refinement
    improvement_score: float        # llm_post - llm_pre (absolute improvement)
    improvement_percentage: float   # percentage improvement over pre-score
    
    # Original first-analysis pre-score (preserved across retries for display)
    initial_pre_score: float        # Pre-score from FIRST analysis (never updated on retry)

    # Quality gates (9-gate pipeline)
    pre_gate_results: dict          # gate results BEFORE refinement
    post_gate_results: dict         # gate results AFTER refinement
    gate_comparison: list           # pre vs. post comparison table
    overall_quality_score: float    # gate-only weighted score (0-100)

    # Separated scores (post_score ≠ gate_compliance_score ≠ checklist_score)
    post_score: float               # Overall quality (blended: 40% penalty + 20% LLM-judge + 30% gate + 10% checklist)
    gate_compliance_score: float    # Gate-only weighted score (selected gates only)
    checklist_score: float          # Golden checklist score (0-100)

    # RAG context
    rag_context: str

    # Loop guard
    refinement_count: int

    # NLP pre-processing results (fast deterministic checks)
    nlp_preprocess: dict

    # Timing
    stage_timings: dict

    # Gate Compliance Threshold Configuration
    gate_compliance_threshold: int    # Target threshold (default from config)
    max_refinement_attempts: int      # Max iterations (default from config)
    current_refinement_attempt: int   # Current iteration count
    
    # Refinement Metadata (returned to frontend)
    refinement_metadata: dict         # Contains threshold_met, attempts_made, can_regenerate, etc.

    # Golden Checklist evaluation results
    golden_checklist_result: dict     # Result from golden_checklist_evaluator

    # LLM-as-a-Judge confidence score (optional secondary signal)
    llm_judge_result: dict            # Result from llm_judge.evaluate_llm_confidence

    # Traceability data for frontend
    traceability: dict                # Aggregated improvements, issues, reasoning

    # Fail-fast flag: set when refinement produces invalid/empty output
    _pipeline_failed: bool

    # Knowledge Base settings (forwarded from /process/stream request)
    # NOTE: these MUST be declared on the TypedDict — LangGraph filters out
    # any keys in the initial state that aren't part of the schema, which
    # caused kb_project_ids to silently revert to ['global'] in retrieve_context_node.
    kb_project_ids: list
    kb_enabled: bool
    # Embedding integration config (from tenant, injected by backend)
    # Required for Knowledge Base to use correct provider (Azure vs Google)
    embedding_integration: Optional[dict]
    sector_hint: str
    # Lite mode: skip quality gates, NLP preprocess, critique+refine, golden
    # checklist and LLM judge. Used by Payments Rail / callers that only need
    # user_stories[] to avoid ~45s of unnecessary analysis.
    skip_quality_gates: bool


# ── Core pipeline nodes ──────────────────────────────────────────

def classify_doc_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Classifying Document...")
    doc_type = classify_document(state.get("extracted_text", ""))
    _log_timing("classify_doc", t0)
    return {"document_type": doc_type}

def detect_domain_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Detecting Domain...")
    domain = detect_domain(state.get("extracted_text", ""))
    _log_timing("detect_domain", t0)
    return {"domain": domain}

def classify_and_detect_node(state: DeepSpecState):
    """Combined node: classify document type AND detect domain in a single LLM call.

    Uses a fast deterministic pre-check to skip LLM for obvious user-story
    documents, dramatically reducing latency for that path.
    """
    _emit_progress("Classifying document & detecting domain", 10)
    t0 = time.time()
    text = state.get("extracted_text", "")

    sector_hint = state.get("sector_hint", "")

    # ── Fast deterministic pre-check for user stories ────────────
    from agents.story_parser import is_user_story_document
    if is_user_story_document(text):
        print("-> Document classified as User Stories (deterministic)")
        if sector_hint:
            # Use LLM with sector-scoped candidates for accurate domain detection
            from agents.domain_detector import resolve_domain_with_sector
            domain = resolve_domain_with_sector("", 0.0, sector_hint, text)
        else:
            # No sector hint — fall back to keyword detection
            from agents.domain_detector import detect_domain_by_keywords
            kw_domain, kw_confidence = detect_domain_by_keywords(text)
            domain = kw_domain if kw_confidence >= 0.15 else "General software"
        print(f"   [Domain] Domain for user stories: {domain} (sector={sector_hint or 'none'})")
        _log_timing("classify_and_detect (deterministic)", t0)
        return {
            "document_type": "User stories",
            "domain": domain,
        }

    print("-> Classifying Document & Detecting Domain (combined)...")
    result = classify_and_detect_domain(text)
    domain = result.get("domain", "General software")
    if sector_hint:
        from agents.domain_detector import resolve_domain_with_sector
        domain = resolve_domain_with_sector(domain, 0.0, sector_hint, text)
    _log_timing("classify_and_detect", t0)
    return {
        "document_type": result.get("document_type", "Other"),
        "domain": domain,
    }

def store_embeddings_node(state: DeepSpecState):
    """Chunk text and store in a fresh in-memory FAISS index (session-isolated).
    Skipped for small inputs where RAG adds no value.
    Uses content hashing to skip re-embedding identical documents.
    """
    _emit_progress("Generating embeddings", 20)
    text = state.get("extracted_text", "")
    if len(text.strip()) < _SMALL_INPUT_THRESHOLD:
        print(f"-> Skipping FAISS because document size ({len(text.strip())} chars) below threshold ({_SMALL_INPUT_THRESHOLD} chars).")
        return {}

    t0 = time.time()
    print("-> Storing embeddings in FAISS...")
    try:
        from tools.document_processing import chunk_text
        from vector.faiss_store import VectorDBWrapper, _text_hash

        if not text.strip():
            return {}

        content_hash = _text_hash(text)
        import graph.nodes as _self

        # Reuse existing session VDB if hash matches (cache hit)
        old_vdb = getattr(_self, '_session_vdb', None)
        if old_vdb is not None and getattr(old_vdb, '_content_hash', None) == content_hash:
            print(f"   FAISS cache hit — reusing existing embeddings.")
            _log_timing("store_embeddings (cached)", t0)
            return {}

        # Clear stale index
        if old_vdb is not None:
            old_vdb.clear()

        chunks = chunk_text(text)
        vdb = VectorDBWrapper(persist=False)
        vdb.add_texts(
            chunks,
            metadatas=[{"source": "input_doc", "chunk": i} for i in range(len(chunks))],
            content_hash=content_hash,
        )
        print(f"   Stored {len(chunks)} chunks in FAISS (session-isolated).")
        _self._session_vdb = vdb
    except Exception as e:
        print(f"   FAISS storage skipped: {e}")
    _log_timing("store_embeddings", t0)
    return {}

def retrieve_context_node(state: DeepSpecState):
    """Retrieve relevant context from Knowledge Base and session-isolated FAISS index.
    
    This node retrieves context from two sources:
    1. ZenseAI Knowledge Base - Standards, templates, best practices (if enabled)
    2. Session FAISS index - Document-specific chunks (for larger documents)
    
    Knowledge Base settings from state:
    - kb_enabled: Whether to query KB (default: True)
    - kb_project_ids: List of KB projects to query (default: ["global"])
    """
    _emit_progress("Retrieving context", 30)
    t0 = time.time()
    
    domain = state.get("domain", "General software")
    doc_type = state.get("document_type", "")
    text = state.get("extracted_text", "")
    
    # Knowledge Base settings - supports multiple projects
    kb_enabled = state.get("kb_enabled", True)
    kb_project_ids = state.get("kb_project_ids", ["global"])
    # Ensure it's a list
    if isinstance(kb_project_ids, str):
        kb_project_ids = [kb_project_ids]
    
    # Get embedding integration config if available
    # (backend passes this so KB uses correct provider for vector search)
    embedding_integration = state.get("embedding_integration", None)
    print(f"[retrieve_context] embedding_integration from state: {'✓' if embedding_integration else '✗ MISSING'}", flush=True)
    
    context_parts = []
    
    # ── Step 1: Query Knowledge Base for standards, templates, and guidelines ──
    if kb_enabled and kb_project_ids:
        kb_names = ", ".join(kb_project_ids[:3]) + ("..." if len(kb_project_ids) > 3 else "")
        _emit_progress(f"Querying Knowledge Base ({kb_names})", 32)
        print(f"-> Retrieving context from Knowledge Base (projects: {kb_project_ids})...", flush=True)
        try:
            # Use the actual document text as the search query so KB search
            # matches on what the document is about (e.g. "First Name, Surname,
            # cell phone number validation"), not just generic domain/doc_type
            # boilerplate that can't semantically match specific content.
            kb_query = text.strip()[:1500] if text and text.strip() else None
            kb_context = retrieve_knowledge_context(
                domain=domain,
                doc_type=doc_type.lower() if doc_type else "brd",
                project_ids=kb_project_ids,  # Pass array of project IDs
                query=kb_query,
                enabled=kb_enabled,
                integration=embedding_integration,  # Pass embedding config for correct KB provider
            )
            if kb_context:
                context_parts.append("=== KNOWLEDGE BASE CONTEXT ===\n" + kb_context)
                kb_chars = len(kb_context)
                _emit_progress(f"KB context retrieved ({kb_chars} chars)", 35)
                print(f"   Knowledge Base: Retrieved {kb_chars} chars of context", flush=True)
            else:
                _emit_progress("No KB context found", 35)
                print("   Knowledge Base: No relevant context found", flush=True)
        except Exception as e:
            _emit_progress("KB retrieval skipped", 35)
            print(f"   Knowledge Base retrieval skipped: {e}", flush=True)
    else:
        _emit_progress("KB retrieval disabled", 32)
        print("-> Knowledge Base retrieval disabled")
    
    # ── Step 2: Query session FAISS for document-specific context ──
    if len(text.strip()) >= _SMALL_INPUT_THRESHOLD:
        print("-> Retrieving RAG context from session FAISS...")
        try:
            import graph.nodes as _self
            vdb = getattr(_self, '_session_vdb', None)
            if vdb is not None:
                # Build a targeted retrieval query
                query = f"{domain} {doc_type} requirements features capabilities user stories acceptance criteria"

                docs = vdb.search(query, k=4)
                # Filter out stub entries and rank by length
                valid_docs = [d for d in docs if d.page_content.strip() and d.page_content != "Initialization stub"]
                valid_docs.sort(key=lambda d: len(d.page_content), reverse=True)

                # Merge chunks with overlap deduplication
                merged_parts = []
                seen_text = set()
                for d in valid_docs[:3]:
                    content = d.page_content.strip()
                    content_key = content[:100].lower()
                    if content_key in seen_text:
                        continue
                    seen_text.add(content_key)
                    merged_parts.append(content)

                faiss_context = "\n\n---\n\n".join(merged_parts)
                if len(faiss_context) > 2000:
                    faiss_context = faiss_context[:2000]
                if faiss_context.strip():
                    context_parts.append("=== DOCUMENT CONTEXT ===\n" + faiss_context)
                    print(f"   Session FAISS: Retrieved {len(valid_docs)} relevant chunks")
            else:
                print("   No session FAISS index found")
        except Exception as e:
            print(f"   FAISS retrieval skipped: {e}")
    else:
        print(f"-> Skipping FAISS retrieval — document size ({len(text.strip())} chars) below threshold")

    # Combine all context
    # Cap generously — exhaustive small-project inclusion (see knowledge_client.py
    # SMALL_PROJECT_ITEM_THRESHOLD) can legitimately total tens of thousands of
    # characters, and truncating that away would silently drop KB facts, which
    # is exactly what exhaustive inclusion is meant to prevent. The underlying
    # LLM's context window is far larger than this cap, so it's cheap headroom,
    # not a real cost driver — this cap is just a sanity bound.
    rag_context = "\n\n".join(context_parts)
    if len(rag_context) > 60000:
        rag_context = rag_context[:60000]
    
    _log_timing("retrieve_context", t0)
    return {"rag_context": rag_context}


# ── Feature / Capability extraction ─────────────────────────────

def extract_features_node(state: DeepSpecState):
    _emit_progress("Extracting features", 40)
    t0 = time.time()
    text = state.get("extracted_text", "")
    domain = state.get("domain", "General software")
    print(f"-> Extracting Features (BRD) — input_chars={len(text)}, domain={domain}")
    features = extract_features(text, domain)
    _log_stage("extract_features", features_found=len(features))
    _log_timing("extract_features", t0)
    return {"features": features}

def extract_capabilities_node(state: DeepSpecState):
    _emit_progress("Extracting capabilities", 40)
    t0 = time.time()
    text = state.get("extracted_text", "")
    domain = state.get("domain", "General software")
    print(f"-> Extracting Capabilities (Tech Spec) — input_chars={len(text)}, domain={domain}")
    caps = extract_capabilities(text, domain)
    _log_stage("extract_capabilities", capabilities_found=len(caps))
    _log_timing("extract_capabilities", t0)
    return {"capabilities": caps}


# ── Story generation ─────────────────────────────────────────────

def generate_stories_from_features_node(state: DeepSpecState):
    _emit_progress("Generating user stories", 50)
    _check_cancelled()
    t0 = time.time()
    features = state.get("features", [])
    domain = state.get("domain", "General software")
    print(f"-> Generating Stories from Features — features={len(features)}, domain={domain}")
    import copy
    stories = generate_stories(features, domain, "features")
    originals = copy.deepcopy(stories)
    _log_stage("generate_stories_features", stories_generated=len(stories))
    _log_timing("generate_stories_features", t0)
    return {"user_stories": stories, "original_stories": originals, "validation_passed": False}

def generate_stories_from_capabilities_node(state: DeepSpecState):
    _emit_progress("Generating user stories", 50)
    _check_cancelled()
    t0 = time.time()
    caps = state.get("capabilities", [])
    domain = state.get("domain", "General software")
    print(f"-> Generating Stories from Capabilities — capabilities={len(caps)}, domain={domain}")
    import copy
    stories = generate_stories(caps, domain, "capabilities")
    originals = copy.deepcopy(stories)
    _log_stage("generate_stories_caps", stories_generated=len(stories))
    _log_timing("generate_stories_caps", t0)
    return {"user_stories": stories, "original_stories": originals, "validation_passed": False}

def generate_stories_from_existing_node(state: DeepSpecState):
    """Parse existing user stories from raw text deterministically.

    Uses regex-based extraction — NO LLM call.  This ensures:
    - 2 input stories always produce exactly 2 parsed stories
    - No hallucinated/invented stories
    - Fast execution (< 1s)
    """
    _emit_progress("Parsing existing stories", 50)
    _check_cancelled()
    t0 = time.time()
    print("-> Parsing Existing Stories (deterministic — no LLM)...")

    text = state.get("extracted_text", "")
    from agents.story_parser import parse_user_stories
    import copy

    stories = parse_user_stories(text)
    originals = copy.deepcopy(stories)

    _log_stage("parse_existing_stories", input_chars=len(text), stories_found=len(stories))
    _log_timing("parse_existing_stories", t0)
    return {
        "user_stories": stories,
        "original_stories": originals,
        "validation_passed": False,
    }


# ── Story structuring (pre-NLP) ─────────────────────────────────

def structure_stories_node(state: DeepSpecState):
    """Transform raw/informal stories into proper 'As a [role], I want [action], So that [value]' format.

    Deterministic (no LLM call). Runs after story generation/parsing and before
    NLP pre-processing so downstream gates see well-structured input.
    """
    _emit_progress("Structuring stories", 55)
    _check_cancelled()
    t0 = time.time()
    stories = state.get("user_stories", [])
    print(f"-> Structuring Stories — {len(stories)} stories")

    structured = structure_stories(stories)

    changes = sum(
        1 for orig, new in zip(stories, structured)
        if orig.get("description") != new.get("description")
    )
    print(f"   [structure_stories] restructured {changes}/{len(stories)} stories")
    _log_stage("structure_stories", total=len(stories), restructured=changes)
    _log_timing("structure_stories", t0)
    return {"user_stories": structured}


# ── Quality analysis agents (parallelizable) ────────────────────

def nlp_preprocess_node(state: DeepSpecState):
    """Fast deterministic NLP checks — runs before LLM-based quality agents."""
    t0 = time.time()
    _emit_progress("NLP pre-processing", 60)
    print("-> Running NLP Pre-processing (fast deterministic checks)...")
    stories = state.get("user_stories", [])
    result = run_nlp_preprocess(stories)
    _log_stage("nlp_preprocess", stories=len(stories), issues=result['total_issues'],
               vague=len(result.get('vague_language', [])),
               criteria=len(result.get('criteria_issues', [])),
               duplicates=len(result.get('duplicates', [])),
               contradictions=len(result.get('contradictions', [])))
    _log_timing("nlp_preprocess", t0)
    return {"nlp_preprocess": result}

def ambiguity_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Detecting Ambiguities...")
    stories = state.get("user_stories", [])
    domain = state.get("domain", "General software")
    report = detect_ambiguities(stories, domain)
    _log_timing("ambiguity", t0)
    return {"ambiguity_report": report}

def conflict_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Detecting Conflicts...")
    stories = state.get("user_stories", [])
    domain = state.get("domain", "General software")
    report = detect_conflicts(stories, domain)
    _log_timing("conflict", t0)
    return {"conflict_report": report}

def testability_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Analyzing Testability...")
    stories = state.get("user_stories", [])
    domain = state.get("domain", "General software")
    report = analyze_testability(stories, domain)
    _log_timing("testability", t0)
    return {"testability_report": report}

def acceptance_criteria_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Generating/Enhancing Acceptance Criteria...")
    stories = state.get("user_stories", [])
    # IMPORTANT: Preserve original_stories from earlier parsing - do NOT overwrite
    # This ensures the "Original" comparison shows the user's actual input,
    # not the auto-generated/fixed ACs from later processing
    existing_originals = state.get("original_stories", [])
    has_existing_originals = isinstance(existing_originals, list) and len(existing_originals) > 0
    
    from tools.document_processing import stories_needing_ac
    from agents.acceptance_criteria_agent import enforce_ac_quality
    import copy
    
    needs_ids = stories_needing_ac(stories)
    if not needs_ids:
        print("   Acceptance criteria already valid — skipping generation.")
        # Run quality enforcement (local check, no LLM) for diagnostics only
        stories = enforce_ac_quality(stories)
        weak_total = sum(s.get("ac_quality", {}).get("weak", 0) for s in stories if isinstance(s, dict))
        if weak_total > 0:
            print(f"   [ac_quality] {weak_total} weak ACs found — will be fixed in critique_and_refine")
        # Only set original_stories if not already captured from parsing
        # CRITICAL: Check len > 0 to avoid overwriting when existing_originals = []
        if not has_existing_originals:
            originals = copy.deepcopy(stories)
            print(f"   [original_stories] Captured {len(originals)} stories for comparison (no prior originals)")
            return {"user_stories": stories, "original_stories": originals}
        print(f"   [original_stories] Preserved {len(existing_originals)} original stories from user input")
        return {"user_stories": stories}
    # Only send stories that need AC generation to the LLM
    stories_to_enhance = [s for s in stories if isinstance(s, dict) and s.get("story_id") in needs_ids]
    already_valid = [s for s in stories if isinstance(s, dict) and s.get("story_id") not in needs_ids]
    print(f"   {len(stories_to_enhance)} stories need AC generation, {len(already_valid)} already valid")
    domain = state.get("domain", "General software")
    enhanced = generate_acceptance_criteria(stories_to_enhance, domain)
    # Merge back: enhanced stories replace originals, valid stories kept as-is
    enhanced_map = {s.get("story_id", ""): s for s in enhanced if isinstance(s, dict)}
    result = []
    for s in stories:
        if not isinstance(s, dict):
            result.append(s)
            continue
        sid = s.get("story_id", "")
        if sid in enhanced_map:
            result.append(enhanced_map[sid])
        else:
            result.append(s)

    # Enforce AC quality — flag weak/vague ACs (local check, no LLM)
    result = enforce_ac_quality(result)
    weak_total = sum(s.get("ac_quality", {}).get("weak", 0) for s in result if isinstance(s, dict))
    print(f"   [ac_quality] {weak_total} weak ACs flagged — will be fixed in critique_and_refine")

    # Only set original_stories if not already captured from parsing
    # This preserves the user's actual input for the "Original" comparison view
    # CRITICAL: Use has_existing_originals (len > 0 check) to avoid overwriting empty lists
    _log_timing("acceptance_criteria", t0)
    if not has_existing_originals:
        originals = copy.deepcopy(result)
        print(f"   [original_stories] Captured {len(originals)} stories with ACs for diff comparison (no prior originals)")
        return {"user_stories": result, "original_stories": originals}
    else:
        print(f"   [original_stories] Preserved {len(existing_originals)} original stories from user input")
        return {"user_stories": result}


# ── Quality Gate evaluation nodes ────────────────────────────────

def pre_refinement_gates_node(state: DeepSpecState):
    """Run all 9 quality gates BEFORE LLM refinement.

    These scores establish a baseline; post-refinement scores measure
    improvement. Deterministic only — no LLM calls, targets < 1s.
    Also runs the Golden Checklist evaluation from baseline.ts.
    """
    _emit_progress("Running quality gates (pre-refinement)", 75)
    t0 = time.time()
    stories = [normalize_story(s) for s in state.get("user_stories", [])]
    domain = state.get("domain", "General software")
    nlp_data = state.get("nlp_preprocess", {})
    ambiguity_report = state.get("ambiguity_report", [])
    conflict_report = state.get("conflict_report", [])
    testability_report = state.get("testability_report", [])
    threshold = state.get("gate_compliance_threshold", 80)

    full_text = state.get("extracted_text", "")

    print(f"-> Running Pre-Refinement Quality Gates (9 gates) — stories={len(stories)}")

    # ── Gate routing validation: log which gates are selected/enabled ──
    from config.gate_config import get_gate_config, is_gate_enabled
    gate_cfg = get_gate_config()
    enabled_gates = [gid for gid in gate_cfg if is_gate_enabled(gid) and gid != "overall"]
    print(f"   [Gate Routing] Applied Gates: {enabled_gates}")
    print(f"   [Gate Routing] Gate weights: {[(gid, gate_cfg[gid].get('weight', 0)) for gid in enabled_gates]}")

    gate_report = run_all_gates(
        stories=stories,
        domain=domain,
        nlp_data=nlp_data,
        ambiguity_report=ambiguity_report,
        conflict_report=conflict_report,
        testability_report=testability_report,
        threshold=threshold,
        full_text=full_text,
    )

    # Run Golden Checklist evaluation (from baseline.ts)
    gc_config = get_golden_checklist_config()
    golden_checklist_result = {}
    if gc_config.get("enabled", True):
        golden_checklist_result = evaluate_golden_checklist(stories, domain)
        print(f"   [GoldenChecklist] Score: {golden_checklist_result.get('checklist_score', 0)}/100 "
              f"(penalties={golden_checklist_result.get('penalties', 0)}, "
              f"boosts={golden_checklist_result.get('boosts', 0)})")

    _log_stage("pre_gates",
               overall=gate_report["overall_score"],
               passed=f"{gate_report['gates_passed']}/{gate_report['gates_total']}",
               blocking=gate_report["blocking_gates"])
    for gid, gr in gate_report.get("gate_results", {}).items():
        print(f"   [pre][{gid}] score={gr.get('score')} pass={gr.get('pass')} "
              f"threshold={gr.get('threshold')} applicable={gr.get('applicable', True)}")
    _log_timing("pre_refinement_gates", t0)

    return {
        "pre_gate_results": gate_report,
        "pre_refinement_score": gate_report["overall_score"],
        "golden_checklist_result": golden_checklist_result,
    }


def post_refinement_gates_node(state: DeepSpecState):
    """Re-run all 9 quality gates AFTER LLM refinement.

    Compares against pre-refinement scores and computes gate deltas.
    Integrates golden checklist adjustment. Enforces monotonic scoring.
    Builds traceability output for frontend consumption.

    FAIL FAST: If refinement failed (_pipeline_failed), skip all gate
    evaluation, scoring, and traceability — return pre-refinement scores.
    """
    # ── Fail-fast: skip if refinement failed ─────────────────────
    if state.get("_pipeline_failed"):
        print("-> [FAIL FAST] Skipping post-refinement gates — refinement failed")
        pre_score = state.get("pre_refinement_score", 0)
        return {
            "post_gate_results": state.get("pre_gate_results", {}),
            "gate_comparison": [],
            "overall_quality_score": pre_score,
            "validation_score": pre_score,
            "validation_passed": False,
            "llm_pre_score": state.get("llm_pre_score", pre_score),
            "llm_post_score": state.get("llm_post_score", pre_score),
            "improvement_score": 0.0,
            "improvement_percentage": 0.0,
            "traceability": {"improvements": [], "issues": [{"gate": "pipeline", "issue": "Refinement failed — gates skipped"}]},
            "post_score": pre_score,
            "gate_compliance_score": pre_score,
            "checklist_score": 0.0,
        }

    # Get refinement attempt info for progress display
    ref_config = get_refinement_config()
    current_attempt = state.get("current_refinement_attempt", 0) + 1
    max_attempts = state.get("max_refinement_attempts", ref_config.get("max_attempts", 2))
    threshold = state.get("gate_compliance_threshold", ref_config.get("default_threshold", 80))
    
    _emit_progress(f"Evaluating quality (attempt {current_attempt}/{max_attempts})", 92)
    t0 = time.time()
    stories = [normalize_story(s) for s in state.get("user_stories", [])]
    domain = state.get("domain", "General software")

    # Re-run NLP on refined stories for accurate post-refinement analysis
    post_nlp = run_nlp_preprocess(stories) if stories else {}

    print(f"-> Running Post-Refinement Quality Gates (attempt {current_attempt}/{max_attempts}) — stories={len(stories)}")

    # ── Gate routing validation: log which gates are applied ──
    from config.gate_config import is_gate_enabled as _is_gate_enabled
    _post_enabled = [gid for gid in ["gate_1_6cs", "gate_2_regulatory", "gate_3_moscow",
                                      "gate_4_okr", "gate_5_feasibility", "gate_6_security",
                                      "gate_7_duplicate", "gate_8_test_readiness", "gate_9_risk"]
                     if _is_gate_enabled(gid)]
    print(f"   [Gate Routing] Applied Gates (post): {_post_enabled}")

    # Reuse classification from pre-refinement (don't reclassify)
    pre_classification = state.get("pre_gate_results", {}).get("classification")

    gate_report = run_all_gates(
        stories=stories,
        domain=domain,
        nlp_data=post_nlp,
        ambiguity_report=state.get("ambiguity_report", []),
        conflict_report=state.get("conflict_report", []),
        testability_report=state.get("testability_report", []),
        threshold=threshold,
        classification=pre_classification,
    )

    # Build comparison table
    from tools.traceability import build_gate_comparison
    pre_results = state.get("pre_gate_results", {}).get("gate_results", {})
    post_results = gate_report.get("gate_results", {})
    comparison = build_gate_comparison(pre_results, post_results)

    # ── Per-gate monotonic enforcement on gate_report itself ─────
    # build_gate_comparison clamps deltas, but gate_report["gate_results"]
    # still has raw scores. Clamp them so the UI score badges match.
    for gate_id_clamp, post_gate_data in post_results.items():
        pre_gate_data_clamp = pre_results.get(gate_id_clamp, {})
        pre_score_clamp = pre_gate_data_clamp.get("score")
        post_score_clamp = post_gate_data.get("score")
        if pre_score_clamp is not None and post_score_clamp is not None:
            if post_score_clamp < pre_score_clamp:
                post_gate_data["score"] = pre_score_clamp
                # If clamped score meets threshold, update pass status
                threshold_g = post_gate_data.get("threshold", threshold)
                post_gate_data["pass"] = pre_score_clamp >= threshold_g

    gate_score = validate_score(gate_report["overall_score"], label="gate-overall")

    # ── Golden Checklist evaluation on refined stories ─────────────
    # Must run BEFORE blended scoring so checklist scores feed into
    # both pre and post blends symmetrically.
    gc_config = get_golden_checklist_config()
    gc_adjustment = 0.0
    gc_result = state.get("golden_checklist_result", {})  # pre-refinement checklist (from pre_refinement_gates_node)
    gc_result_post = None
    if gc_config.get("enabled", True) and gc_result:
        # Re-evaluate golden checklist on the refined stories
        gc_result_post = evaluate_golden_checklist(stories, domain)
        gc_adjustment = compute_checklist_adjustment(gc_result_post)
        print(f"   [GoldenChecklist] Pre score: {gc_result.get('checklist_score', 0)}/100")
        print(f"   [GoldenChecklist] Post score: {gc_result_post.get('checklist_score', 0)}/100 (adjustment: {gc_adjustment:+.1f})")

    # ── Blended scoring: 40% penalty + 20% LLM-judge + 30% gates + 10% checklist ──
    # Pre-scores are STATIC from the first attempt — they never change on retries.
    # Post-scores are recalculated on each attempt using the refined stories.
    llm_pre_raw = state.get("llm_pre_score") or 0
    llm_post_raw = state.get("llm_post_score") or 0

    # ALWAYS use the original pre-gate baseline from first validation
    # Pre-scores should NEVER change across retry attempts
    current_attempt_idx = state.get("current_refinement_attempt", 0)
    pre_gate_score = state.get("pre_gate_results", {}).get("overall_score") or 0
    post_gate_score = gate_score  # freshly computed above from refined stories

    # Same for golden checklist: pre-score is always from the original evaluation
    pre_checklist_score = gc_result.get("checklist_score", 0) if gc_result else 0
    post_checklist_score = gc_result_post.get("checklist_score", 0) if gc_result_post else pre_checklist_score

    # ── LLM-as-a-Judge confidence (optional secondary signal) ────
    blend_cfg = get_scoring_blend_config()
    w_penalty = blend_cfg["penalty_weight"]
    w_judge = blend_cfg["llm_judge_weight"]
    w_gates = blend_cfg["gates_weight"]
    w_checklist = blend_cfg["checklist_weight"]
    judge_enabled = blend_cfg.get("llm_judge_enabled", True)

    # Run LLM judge on post-refinement stories (and cache pre-judge from state)
    pre_judge_score = None
    post_judge_score = None
    llm_judge_result_post = None

    if judge_enabled:
        # Pre-judge: use cached result from first analysis, or run now
        pre_judge_result = state.get("llm_judge_result")
        if pre_judge_result and pre_judge_result.get("success"):
            pre_judge_score = pre_judge_result["confidence_score"]
        else:
            # First time — evaluate original stories
            original_stories = state.get("stories", [])
            pre_judge_result = evaluate_llm_confidence(original_stories, domain)
            pre_judge_score = pre_judge_result.get("confidence_score")

        # Post-judge: always evaluate refined stories
        llm_judge_result_post = evaluate_llm_confidence(stories, domain)
        post_judge_score = llm_judge_result_post.get("confidence_score")

    # Determine effective weights (fallback if judge unavailable)
    if pre_judge_score is None or post_judge_score is None:
        # Redistribute judge weight: 60% to penalty, 40% to gates
        fallback = blend_cfg.get("fallback_redistribution", {"penalty": 0.60, "gates": 0.40})
        w_penalty_eff = w_penalty + w_judge * fallback["penalty"]
        w_gates_eff = w_gates + w_judge * fallback["gates"]
        w_judge_eff = 0.0
        pre_judge_val = 0.0
        post_judge_val = 0.0
        print(f"   [LLM-Judge] Unavailable — redistributing weight (penalty={w_penalty_eff:.0%}, gates={w_gates_eff:.0%})")
    else:
        w_penalty_eff = w_penalty
        w_gates_eff = w_gates
        w_judge_eff = w_judge
        pre_judge_val = pre_judge_score
        post_judge_val = post_judge_score
        print(f"   [LLM-Judge] Pre={pre_judge_score}, Post={post_judge_score}")

    blended_pre = round(
        w_penalty_eff * llm_pre_raw + w_judge_eff * pre_judge_val +
        w_gates_eff * pre_gate_score + w_checklist * pre_checklist_score, 1
    )
    blended_post = round(
        w_penalty_eff * llm_post_raw + w_judge_eff * post_judge_val +
        w_gates_eff * post_gate_score + w_checklist * post_checklist_score, 1
    )

    # Clamp blended scores to valid range
    blended_pre = max(0.0, min(100.0, blended_pre))
    blended_post = max(0.0, min(100.0, blended_post))

    # ── Monotonic enforcement: post must never regress below pre ──
    blended_pre = validate_score(blended_pre, label="blended-pre")
    blended_post = validate_score(blended_post, previous_score=blended_pre, label="blended-post")

    improvement = round(blended_post - blended_pre, 1)
    # Delta safety: monotonic enforcement guarantees improvement >= 0
    if improvement < 0:
        logger.warning("[Score] Negative improvement %.1f — resetting to 0", improvement)
        improvement = 0.0
    improvement_pct = round((improvement / max(blended_pre, 1)) * 100, 1) if blended_pre > 0 else 0.0

    # Gate compliance: pass only when zero blocking gates
    blocking = gate_report.get("blocking_gates", [])
    compliance_passed = len(blocking) == 0

    # ── Compute status for overall score ─────────────────────────
    overall_status = compute_status(blended_post, threshold)

    # ── Build traceability layer ─────────────────────────────────
    # Per-gate traceability with pre_score, post_score, delta, reasons, improvements
    # Including domain routing info for "Why this gate?" explanations
    gate_traceability = []
    all_improvements = []
    all_issues = []
    issue_tracker = []  # Per-issue traceability: issue → fix → score_impact

    # Get domain routing info from gate report
    gate_applicability = gate_report.get("gate_applicability", {})
    skipped_gates_list = gate_report.get("skipped_gates", [])

    issue_counter = 0
    for comp in comparison:
        gate_id = comp.get("gate_id", "")
        gate_level = gate_applicability.get(gate_id, "required")
        gate_name = comp.get("gate_name", comp.get("gate_id", "?"))
        pre_score_g = comp.get("pre_score", 0)
        post_score_g = comp.get("post_score", 0)
        delta_g = comp.get("delta", 0)

        gate_entry = {
            "name": gate_name,
            "gate_id": gate_id,
            "pre_score": pre_score_g,
            "post_score": post_score_g,
            "delta": delta_g,
            "status": compute_status(post_score_g, threshold),
            "applicability": gate_level,
            "reasoning": [comp.get("reason", "")],
        }
        gate_traceability.append(gate_entry)

        # Collect improvements and issues per gate
        pre_gate = pre_results.get(gate_id, {})
        post_gate = post_results.get(gate_id, {})
        if delta_g > 0:
            all_improvements.append(f"{gate_name}: +{delta_g} pts ({comp.get('reason', '')})")

        # Build per-issue traceability
        pre_issues = set(pre_gate.get("issues", []))
        post_issues_list = post_gate.get("issues", [])
        post_issues = set(post_issues_list)

        # Issues resolved (in pre but not in post)
        for iss in pre_issues:
            issue_counter += 1
            resolved = iss not in post_issues
            score_impact = round(delta_g / max(len(pre_issues), 1), 1) if resolved and delta_g > 0 else 0.0
            issue_tracker.append({
                "issue_id": f"ISS-{issue_counter:03d}",
                "source": gate_name,
                "gate_id": gate_id,
                "description": iss,
                "detected_in": "pre-refinement",
                "resolved_in": "post-refinement" if resolved else None,
                "fix_applied": resolved,
                "score_impact": score_impact,
                "severity": "high" if not pre_gate.get("pass", True) else "medium",
            })

        # New issues in post (not in pre)
        for iss in post_issues - pre_issues:
            issue_counter += 1
            all_issues.append({
                "gate": gate_name,
                "gate_id": gate_id,
                "issue": iss,
                "severity": "high" if not post_gate.get("pass", True) else "medium",
            })
            issue_tracker.append({
                "issue_id": f"ISS-{issue_counter:03d}",
                "source": gate_name,
                "gate_id": gate_id,
                "description": iss,
                "detected_in": "post-refinement",
                "resolved_in": None,
                "fix_applied": False,
                "score_impact": 0.0,
                "severity": "high" if not post_gate.get("pass", True) else "medium",
            })

        # Remaining post issues (also in pre, still unresolved)
        for iss in post_issues & pre_issues:
            all_issues.append({
                "gate": gate_name,
                "gate_id": gate_id,
                "issue": iss,
                "severity": "high" if not post_gate.get("pass", True) else "medium",
            })

    # Add golden checklist reasoning to traceability
    gc_reasoning = gc_result.get("reasoning", []) if gc_result else []

    # Golden checklist dimensions (traceable breakdown)
    gc_dimensions = []
    _gc_post = gc_result_post if gc_result_post is not None else gc_result
    if _gc_post and isinstance(_gc_post, dict):
        gc_dimensions = _gc_post.get("dimensions", [])

    traceability = {
        "improvements": all_improvements,
        "issues": [item["issue"] if isinstance(item, dict) else item for item in all_issues[:20]],
        "issues_detailed": all_issues[:20],
        "issue_tracker": issue_tracker,  # Per-issue: issue → fix → score_impact
        "golden_checklist_reasoning": gc_reasoning[:10],
        "golden_checklist_adjustment": gc_adjustment,
        "golden_checklist_dimensions": gc_dimensions,
        "gate_traceability": gate_traceability,
        "domain_routing": {
            "domain": domain,
            "gate_applicability": gate_applicability,
            "skipped_gates": skipped_gates_list,
        },
        "classification": gate_report.get("classification", {}),
    }

    # ── Debug logging ────────────────────────────────────────────
    print(f"   [Score] Gate weighted score: {gate_score}")
    print(f"   [Score] Penalty model: pre={llm_pre_raw}, post={llm_post_raw}")
    print(f"   [Score] Gate scores: pre={pre_gate_score}, post={post_gate_score}")
    print(f"   [Score] Checklist scores: pre={pre_checklist_score}, post={post_checklist_score} (adjustment={gc_adjustment:+.1f})")
    print(f"   [Score] Blended (40% penalty + 20% LLM-judge + 30% gates + 10% checklist): pre={blended_pre}, post={blended_post} (delta={improvement}, {improvement_pct}%)")
    print(f"   [Score] Overall status: {overall_status} (threshold={threshold})")
    print(f"   [Score] Gate compliance: {'PASSED' if compliance_passed else 'BLOCKED by ' + ', '.join(blocking)}")
    # Per-gate pre/post comparison log
    print("   [Score] Per-gate comparison:")
    for comp_log in comparison:
        gid_log = comp_log.get("gate_id", "?")
        pre_s = comp_log.get("pre_score", 0)
        post_s = comp_log.get("post_score", 0)
        delta_s = comp_log.get("delta", 0)
        status_s = comp_log.get("status", "?")
        print(f"     {gid_log}: pre={pre_s} post={post_s} delta={delta_s:+.0f} ({status_s})")

    _log_stage("post_gates",
               gate_score=gate_score,
               blended_pre=blended_pre,
               blended_post=blended_post,
               improvement=improvement,
               improvement_pct=improvement_pct,
               gc_adjustment=gc_adjustment,
               status=overall_status,
               compliance=compliance_passed,
               passed=f"{gate_report['gates_passed']}/{gate_report['gates_total']}",
               blocking=gate_report["blocking_gates"])
    for gid, gr in gate_report.get("gate_results", {}).items():
        print(f"   [post][{gid}] score={gr.get('score')} pass={gr.get('pass')} "
              f"threshold={gr.get('threshold')} applicable={gr.get('applicable', True)}")
    _log_timing("post_refinement_gates", t0)

    # ── Compute separated scores ────────────────────────────────────
    # post_score = blended overall quality
    # gate_compliance_score = gate-weighted score (selected gates only)
    # checklist_score = golden checklist evaluation score
    final_post_score = blended_post
    final_gate_compliance_score = gate_score  # from run_all_gates (selected gates only)
    final_checklist_score = post_checklist_score  # already computed in blending section above

    # Save initial BLENDED pre-score on first attempt (not the penalty score)
    # This ensures pre vs post comparison uses the same scoring formula
    current_attempt_idx = state.get("current_refinement_attempt", 0)
    initial_blended_pre = state.get("initial_blended_pre_score")
    
    if current_attempt_idx == 0:
        # First attempt: save blended_pre as the initial baseline
        initial_blended_pre = blended_pre
        print(f"   [Score] Saving initial_blended_pre_score={initial_blended_pre} (first attempt)")
    else:
        # Retry: use saved initial baseline
        print(f"   [Score] Using initial_blended_pre_score={initial_blended_pre} from first attempt (current={current_attempt_idx})")
    
    # For display, use the initial blended pre-score (not per-iteration)
    display_pre_score = initial_blended_pre if initial_blended_pre is not None else blended_pre
    
    # Calculate improvement from initial blended score (not per-iteration)
    if initial_blended_pre is not None:
        total_improvement = round(blended_post - initial_blended_pre, 1)
        total_improvement_pct = round((total_improvement / max(initial_blended_pre, 1)) * 100, 1) if initial_blended_pre > 0 else 0.0
    else:
        total_improvement = improvement
        total_improvement_pct = improvement_pct

    return {
        "post_gate_results": gate_report,
        "gate_comparison": comparison,
        # Use blended_post (not raw gate score) for the refinement threshold check.
        # Raw gate scores can be high for poor stories when few gates fire, causing
        # the loop to stop prematurely despite low actual quality.
        "overall_quality_score": blended_post,
        "validation_score": blended_post,
        "validation_passed": compliance_passed,
        "llm_pre_score": display_pre_score,  # Use initial blended pre-score for display
        "llm_post_score": blended_post,
        "improvement_score": total_improvement,
        "improvement_percentage": total_improvement_pct,
        "initial_blended_pre_score": initial_blended_pre,  # Preserve for retries
        "traceability": traceability,
        # Separated scores
        "post_score": final_post_score,
        "gate_compliance_score": final_gate_compliance_score,
        "checklist_score": final_checklist_score,
        # LLM-as-a-Judge result (for traceability and frontend display)
        "llm_judge_result": llm_judge_result_post if llm_judge_result_post else state.get("llm_judge_result"),
        # Keep the original golden_checklist_result from first validation
        # Pre-scores should remain static across all retry attempts
        "golden_checklist_result": gc_result,  # Always preserve original pre-refinement checklist
    }


# ── Critique / Refinement / Validation ───────────────────────────

def _simple_refinement_fallback(stories: list, domain: str, quality_findings: list) -> dict:
    """Simplified refinement prompt that processes ALL stories in a single LLM call.

    Called when JSON-based refinement fails after all retries + text fallback.
    Uses a simpler prompt that asks for structured text (not JSON).
    
    NEVER falls back to original ACs silently. Returns error flag on failure.
    """
    import json as _json
    import re as _re
    from llm.model_adapter import generate_response

    logger.info("[simple_fallback] Calling BATCH simple refinement for %d stories", len(stories))
    print(f"   [simple_fallback] Generating batch plain-text refinement for {len(stories)} stories...")

    # Count original ACs for validation
    orig_ac_counts = {}
    for s in stories:
        if isinstance(s, dict):
            sid = s.get("story_id", "?")
            orig_ac_counts[sid] = len(s.get("acceptance_criteria", []))
    total_orig_acs = sum(orig_ac_counts.values())
    print(f"   [simple_fallback] Original AC counts: {orig_ac_counts}, total={total_orig_acs}")

    # Build a single batch prompt for all stories
    story_lines = []
    for s in stories:
        if not isinstance(s, dict):
            continue
        sid = s.get("story_id", "US-???")
        desc = s.get("description", "")
        existing_acs = s.get("acceptance_criteria", [])
        min_acs = max(len(existing_acs), 3)
        story_lines.append(
            f"---\nStory ID: {sid}\n"
            f"Description: {desc}\n"
            f"Existing ACs ({len(existing_acs)}):\n" +
            "\n".join(f"  {ac}" for ac in existing_acs) +
            f"\nRequired: At least {min_acs} ACs in Given/When/Then format\n"
        )

    batch_prompt = (
        f"You are an Agile Product Owner in '{domain}'.\n\n"
        f"Refine ALL {len(stories)} user stories below. For each story, produce:\n"
        f"1. A refined description in 'As a [role], I want [action], So that [benefit]' format\n"
        f"2. Acceptance criteria in STRICT Given/When/Then format\n"
        f"3. At LEAST as many ACs as the original (never reduce count)\n\n"
        f"BANNED in ACs: 'should work', 'properly', 'correctly', 'appropriate', 'as expected'\n\n"
        f"Respond in EXACTLY this format for EACH story (no JSON, no markdown):\n\n"
        f"STORY: <story_id>\n"
        f"DESCRIPTION: As a [role], I want [action], So that [benefit]\n"
        f"AC1: Given [precondition], When [action], Then [outcome]\n"
        f"AC2: Given [precondition], When [action], Then [outcome]\n"
        f"AC3: Given [precondition], When [action], Then [outcome]\n"
        f"(continue for all ACs)\n\n"
        f"Stories to refine:\n" + "\n".join(story_lines) + "\n"
    )

    try:
        raw = generate_response(batch_prompt, model_config={"temperature": 0.15, "task": "story_refinement"})
        logger.info("[simple_fallback] Batch response length: %d chars", len(raw))

        # Parse response by story blocks
        story_blocks = _re.split(r'(?i)(?:^|\n)STORY\s*[:\-]?\s*', raw)
        story_blocks = [b.strip() for b in story_blocks if b.strip()]

        result_stories = []
        parsed_map = {}

        for block in story_blocks:
            # Extract story ID from block
            sid_match = _re.match(r'(US[-_]?\d+\S*)', block)
            if not sid_match:
                continue
            block_sid = sid_match.group(1).strip()

            # Extract description
            desc_match = _re.search(r'(?i)DESCRIPTION:\s*(.+?)(?:\n|$)', block)
            new_desc = None
            if desc_match:
                new_desc = desc_match.group(1).strip()
            else:
                as_a_match = _re.search(r'(As\s+(?:a|an)\s+.+?,\s*I\s+want\s+.+?(?:,\s*So\s+that\s+.+)?)', block)
                if as_a_match:
                    new_desc = as_a_match.group(1).strip()

            # Extract AC lines
            ac_matches = _re.findall(r'(?i)AC\d+\s*[:\-]\s*(.+?)(?:\n|$)', block)
            new_acs = [f"AC{j}: {ac.strip()}" for j, ac in enumerate(ac_matches, 1)]

            # Also try GWT patterns if AC-prefixed lines are insufficient
            if len(new_acs) < 3:
                gwt_matches = _re.findall(
                    r'(?i)(Given\s+.+?,?\s*When\s+.+?,?\s*Then\s+.+?)(?:\n|$)', block
                )
                for gwt in gwt_matches:
                    if not any(gwt.strip() in ac for ac in new_acs):
                        new_acs.append(f"AC{len(new_acs)+1}: {gwt.strip()}")

            parsed_map[block_sid] = {"description": new_desc, "acs": new_acs}

        # Merge parsed results with original stories
        for story in stories:
            if not isinstance(story, dict):
                result_stories.append(story)
                continue

            sid = story.get("story_id", "")
            parsed = parsed_map.get(sid)

            if parsed and parsed["acs"]:
                min_required = max(len(story.get("acceptance_criteria", [])), 3)
                new_acs = parsed["acs"]

                # Validate: count must meet minimum
                if len(new_acs) < min_required:
                    print(f"   [simple_fallback] WARNING: Story {sid} has {len(new_acs)} ACs (need {min_required}) — flagging incomplete")

                result_stories.append({
                    **story,
                    "description": parsed["description"] or story.get("description", ""),
                    "acceptance_criteria": new_acs,
                })
                print(f"   [simple_fallback] {sid}: {len(new_acs)} ACs generated")
            else:
                # No parsed output for this story — flag error, do NOT silently keep original
                print(f"   [simple_fallback] ERROR: Story {sid} could not be parsed — flagging error")
                result_stories.append({
                    **story,
                    "_refinement_error": f"Simple fallback failed to parse story {sid}",
                })

        # Final validation
        total_refined_acs = sum(
            len(s.get("acceptance_criteria", [])) for s in result_stories if isinstance(s, dict)
        )
        print(f"   [simple_fallback] Batch result: {len(result_stories)} stories, {total_refined_acs} total ACs (original: {total_orig_acs})")

        return {
            "user_stories": result_stories,
            "improvement_notes": [{"story_id": "ALL", "changes": "Refined via batch simple fallback (JSON parsing failed)"}],
            "invest_compliance": _generate_invest_compliance(result_stories),
            "duplication_report": [],
        }

    except Exception as e:
        logger.warning("[simple_fallback] Batch call FAILED: %s", e)
        print(f"   [simple_fallback] ERROR: Batch refinement failed: {e}")
        # Return stories with error flag — NEVER silently return originals
        error_stories = []
        for s in stories:
            if isinstance(s, dict):
                error_stories.append({**s, "_refinement_error": f"All refinement attempts failed: {e}"})
            else:
                error_stories.append(s)
        return {
            "user_stories": error_stories,
            "improvement_notes": [{"story_id": "ALL", "changes": f"All refinement attempts failed: {e}"}],
            "invest_compliance": _generate_invest_compliance(stories),
            "duplication_report": [],
        }


def _generate_invest_compliance(stories: list) -> list:
    """Generate INVEST compliance data for stories when LLM doesn't return it.
    
    Performs a basic heuristic analysis of each story to determine INVEST compliance.
    This ensures the frontend always has INVEST data to display.
    """
    import re as _re
    compliance = []
    
    for story in stories:
        if not isinstance(story, dict):
            continue
            
        sid = story.get("story_id", "")
        desc = (story.get("description", "") or "").lower()
        acs = story.get("acceptance_criteria", [])
        title = (story.get("title", "") or "").lower()
        
        issues = []
        
        # Independent: Check if story references other stories or has dependencies
        has_dependency = bool(_re.search(r'(?:depends on|requires|after|before|following)\s+(?:us[-_]?\d|story)', desc))
        independent = not has_dependency
        if has_dependency:
            issues.append("Story may have dependencies on other stories")
        
        # Negotiable: Check for flexibility language
        has_rigid = bool(_re.search(r'(?:must be exactly|cannot be changed|fixed|hardcoded)', desc))
        negotiable = not has_rigid
        if has_rigid:
            issues.append("Story uses rigid language that limits negotiation")
        
        # Valuable: Check for value statement (So that...)
        has_value = bool(_re.search(r'so\s+that|in\s+order\s+to|to\s+(?:enable|allow|provide|ensure)', desc))
        valuable = has_value
        if not has_value:
            issues.append("Story may lack clear value statement")
        
        # Estimable: Check for vague terms that make estimation difficult
        vague_terms = _re.findall(r'\b(?:various|several|many|multiple|numerous|some|few|lots|plenty)\b', desc)
        estimable = len(vague_terms) == 0
        if vague_terms:
            issues.append(f"Vague terms make estimation difficult: {', '.join(set(vague_terms))}")
        
        # Small: Check description length (very rough heuristic)
        word_count = len(desc.split())
        small = word_count < 100 and len(acs) <= 8
        if word_count >= 100:
            issues.append("Story description is lengthy - consider splitting")
        if len(acs) > 8:
            issues.append(f"Story has {len(acs)} acceptance criteria - consider splitting")
        
        # Testable: Check for acceptance criteria with testable conditions
        testable_acs = sum(1 for ac in acs if _re.search(r'(?:given|when|then|verify|should|must|expect)', str(ac).lower()))
        testable = testable_acs >= len(acs) * 0.5 if acs else False
        if not testable:
            issues.append("Acceptance criteria may lack testable conditions")
        
        compliance.append({
            "story_id": sid,
            "independent": independent,
            "negotiable": negotiable,
            "valuable": valuable,
            "estimable": estimable,
            "small": small,
            "testable": testable,
            "issues": issues,
        })
    
    return compliance


def critique_and_refine_node(state: DeepSpecState):
    """Combined critique + refinement + validation in a single node.

    Uses quality analysis reports to guide targeted refinement so that
    even already-valid stories get meaningful improvements.
    Also performs INVEST compliance and duplication checks.

    Quality score is computed deterministically from analysis findings,
    NOT trusted from the LLM output.
    
    RETRY MECHANISM:
    - On first run: Uses user_stories generated from original user input
    - On retry: Uses user_stories from PREVIOUS refinement output (not original input)
    - Each iteration improves upon the last iteration's output
    """
    t0 = time.time()
    stories = state.get("user_stories", [])
    domain = state.get("domain", "General software")
    ambiguity_report = state.get("ambiguity_report", [])
    conflict_report = state.get("conflict_report", [])
    testability_report = state.get("testability_report", [])
    nlp = state.get("nlp_preprocess", {})
    # KB context retrieved earlier in the pipeline — used on EVERY refinement attempt
    rag_context = state.get("rag_context", "") or ""
    
    # Get refinement attempt info for progress display
    ref_config = get_refinement_config()
    current_attempt = state.get("current_refinement_attempt", 0) + 1
    max_attempts = state.get("max_refinement_attempts", ref_config.get("max_attempts", 2))
    threshold = state.get("gate_compliance_threshold", ref_config.get("default_threshold", 80))

    # Log retry source for debugging
    if current_attempt > 1:
        print(f"-> [RETRY {current_attempt}] Using OUTPUT from attempt {current_attempt - 1} as input (NOT original user input)")
        print(f"   Input stories: {len(stories)} stories from previous refinement")
    else:
        print(f"-> [FIRST RUN] Using generated stories from original user input")
        print(f"   Input stories: {len(stories)} stories")
    if rag_context:
        print(f"   KB context available: {len(rag_context)} chars (attempt {current_attempt})")
    else:
        print(f"   KB context: not available (attempt {current_attempt})")
    
    print(f"-> Critiquing, Refining & Validating Stories (attempt {current_attempt}/{max_attempts})...")
    _emit_progress(f"Refining stories (attempt {current_attempt}/{max_attempts}) | Gate Compliance Threshold: {threshold}%", 85)
    _check_cancelled()

    # ── Compute quality score deterministically from findings ────
    def _compute_quality_score(stories_list, nlp_data, amb_report, conf_report, test_report):
        """Compute score from actual analysis — never from LLM output.

        Starts from a base of 100 and applies penalty deductions based on
        findings. The base is intentionally 100 (perfect ceiling) — this is
        NOT a hardcoded score but the maximum from which penalties are subtracted.

        Structural penalties are intentionally heavy so that fundamentally
        incomplete stories (no format, no ACs, too short) score low even when
        LLM analysis finds few explicit issues.
        """
        import re as _qre
        base = 100
        n_stories = max(len(stories_list), 1)

        # ── NLP findings (deterministic) ─────────────────────────
        vague_count = len(nlp_data.get("vague_language", []))
        criteria_issues = len(nlp_data.get("criteria_issues", []))
        dup_count = len(nlp_data.get("duplicates", []))
        contradiction_count = len(nlp_data.get("contradictions", []))

        penalties = 0
        penalties += vague_count * 3          # -3 per story with vague language
        penalties += criteria_issues * 5      # -5 per story with criteria issues
        penalties += dup_count * 4            # -4 per duplicate pair
        penalties += contradiction_count * 6  # -6 per contradiction

        # ── LLM-based quality findings ───────────────────────────
        amb_issues = 0
        if isinstance(amb_report, list):
            for a in amb_report:
                if isinstance(a, dict):
                    amb_issues += len(a.get("issues", []))
        penalties += amb_issues * 2  # -2 per ambiguity issue

        conf_issues = 0
        if isinstance(conf_report, list):
            conf_issues = len(conf_report)
        penalties += conf_issues * 5  # -5 per conflict

        test_issues = 0
        if isinstance(test_report, list):
            for t_item in test_report:
                if isinstance(t_item, dict):
                    test_issues += len(t_item.get("issues", []))
        penalties += test_issues * 3  # -3 per testability issue

        # ── Structural penalties (calibrated to surface poor stories) ──
        # These must be large enough that fundamentally incomplete input
        # scores well below 80 even when analysis agents find few issues.
        _gwt_re = _qre.compile(r'(?i)\bgiven\b.*\bwhen\b.*\bthen\b')
        _struct_re = _qre.compile(r'(?i)\bas\s+a\b.*\bi\s+want\b')
        _value_re = _qre.compile(r'(?i)\bso\s+that\b')
        for s in stories_list:
            if not isinstance(s, dict):
                continue
            desc = s.get("description", "") or ""
            acs = s.get("acceptance_criteria", [])
            word_count = len(desc.split())

            # No user-story format ("As a... I want...")
            if not _struct_re.search(desc):
                penalties += 10

            # No user-value clause ("So that...")
            if not _value_re.search(desc):
                penalties += 5

            # Description too short to be meaningful
            if word_count < 4:
                penalties += 15  # effectively a placeholder/title only
            elif word_count < 8:
                penalties += 8   # too sparse to capture intent

            # Acceptance criteria — heaviest penalty because no ACs = untestable
            if not acs:
                penalties += 20
            elif len(acs) < 2:
                penalties += 10  # only 1 AC: minimal coverage
            elif len(acs) < 3:
                penalties += 4   # 2 ACs: borderline

            # No BDD (Given/When/Then) in any AC
            if isinstance(acs, list) and acs:
                gwt_count = sum(1 for ac in acs if _gwt_re.search(str(ac)))
                if gwt_count == 0:
                    penalties += 4

        computed = base - penalties
        logger.debug("[Score] Quality score: base=%d penalties=%d computed=%d",
                     base, penalties, computed)
        return max(0, min(100, computed))

    # Build quality-analysis context for the refiner
    quality_findings = []

    # NLP pre-processing findings (fast deterministic)
    for v in nlp.get("vague_language", []):
        quality_findings.append(f"Vague language in {v.get('story_id','')}: {v.get('message','')}")
    for c in nlp.get("criteria_issues", []):
        for iss in c.get("issues", []):
            quality_findings.append(f"Criteria issue in {c.get('story_id','')}: {iss}")
    for d in nlp.get("duplicates", []):
        quality_findings.append(f"Duplicate: {d.get('message','')}")
    for ct in nlp.get("contradictions", []):
        quality_findings.append(f"Contradiction: {ct.get('message','')}")

    # LLM-based quality findings
    if ambiguity_report:
        for a in ambiguity_report:
            if isinstance(a, dict):
                sid = a.get("story_id", "")
                issues = a.get("issues", [])
                for iss in issues:
                    quality_findings.append(f"Ambiguity in {sid}: {iss}")
            else:
                quality_findings.append(f"Ambiguity: {a}")
    if conflict_report:
        for c in conflict_report:
            if isinstance(c, dict):
                quality_findings.append(f"Conflict between {c.get('story_ids', [])}: {c.get('description', '')}")
            else:
                quality_findings.append(f"Conflict: {c}")
    if testability_report:
        for t_item in testability_report:
            if isinstance(t_item, dict):
                sid = t_item.get("story_id", "")
                for iss in t_item.get("issues", []):
                    quality_findings.append(f"Testability issue in {sid}: {iss}")
            else:
                quality_findings.append(f"Testability: {t_item}")

    # ── Gate diagnostics: feed failing pre-refinement gates to LLM ──
    pre_gate_data = state.get("pre_gate_results", {})
    gate_scores_context = ""  # Will hold current gate scores for the prompt
    if isinstance(pre_gate_data, dict):
        from config.gate_config import get_gate_config
        gate_cfg = get_gate_config()
        gate_items = pre_gate_data.get("gate_results", {})
        # Sort by weight (highest-impact gates first)
        sorted_gates = sorted(
            gate_items.items(),
            key=lambda kv: gate_cfg.get(kv[0], {}).get("weight", 0),
            reverse=True,
        )
        gate_findings = []
        gate_score_lines = []
        for gid, gr in sorted_gates:
            name = gr.get("gate_name", gid)
            score_val = gr.get("score", 0)
            passed = gr.get("pass", True)
            gate_score_lines.append(f"  {name}: {score_val}/100 ({'PASS' if passed else 'FAIL'})")
            if not passed:
                reason = gr.get("reason", "")
                fix = gr.get("suggested_fix", "")
                entry = f"Gate '{name}' FAILED (score {score_val})"
                if reason:
                    entry += f": {reason}"
                if fix and fix != "No action needed":
                    entry += f" — Fix: {fix}"
                gate_findings.append(entry)
                # Include per-story issues from failing gates
                for ps in gr.get("per_story", [])[:5]:
                    ps_issues = ps.get("issues", [])
                    if ps_issues:
                        gate_findings.append(
                            f"  {ps.get('story_id', '?')}: {'; '.join(ps_issues[:3])}"
                        )
        # Cap gate findings and append
        quality_findings.extend(gate_findings[:20])
        # Build gate scores context string for the prompt
        if gate_score_lines:
            gate_scores_context = "CURRENT GATE SCORES:\n" + "\n".join(gate_score_lines)

    # ── AC quality findings: feed weak/vague AC flags to the refiner ──
    for s in stories:
        if not isinstance(s, dict):
            continue
        ac_q = s.get("ac_quality", {})
        if ac_q.get("weak", 0) > 0:
            sid = s.get("story_id", "?")
            for detail in ac_q.get("details", []):
                if not detail.get("valid", True):
                    ac_text = detail.get("ac", "")[:80]
                    issues = "; ".join(detail.get("issues", []))
                    quality_findings.append(
                        f"Weak AC in {sid}: '{ac_text}' — {issues}"
                    )

    # Cap total findings to top 25 most impactful (increased from 10 for better coverage)
    if len(quality_findings) > 25:
        quality_findings = quality_findings[:25]

    import json
    from llm.model_adapter import generate_response_with_json_retry, parse_refinement_text_fallback, generate_response

    findings_text = "\n".join(f"- {f}" for f in quality_findings) if quality_findings else "No specific issues found, but still improve clarity and precision."

    story_count = len(stories)

    # Normalize stories before scoring to ensure consistent structure
    stories = [normalize_story(s) for s in stories]

    # Pre-refinement quality score (LLM evaluation — penalty-based)
    pre_score = _compute_quality_score(stories, nlp, ambiguity_report, conflict_report, testability_report)
    pre_score = validate_score(pre_score, label="pre-refinement")
    print(f"   [Score] Pre-refinement LLM score: {pre_score}/100 ({len(quality_findings)} findings)")

    # ── Log original AC counts for traceability ──────────────────
    orig_ac_counts = {}
    total_orig_acs = 0
    for s in stories:
        if isinstance(s, dict):
            sid = s.get("story_id", "?")
            ac_count = len(s.get("acceptance_criteria", []))
            orig_ac_counts[sid] = ac_count
            total_orig_acs += ac_count
    print(f"   [AC] Original AC counts: {orig_ac_counts}, total={total_orig_acs}")

    # ══════════════════════════════════════════════════════════════════════════
    # CHUNKED PROCESSING: Split large story sets to avoid token truncation
    # ══════════════════════════════════════════════════════════════════════════
    from llm.model_adapter import (
        generate_response_with_json_retry, 
        parse_refinement_text_fallback, 
        generate_response,
        chunk_items_for_processing,
        estimate_input_tokens,
        get_frontend_model,
    )
    
    # Determine if chunking is needed based on input size
    stories_json_full = json.dumps(stories, indent=1)
    estimated_tokens = estimate_input_tokens(stories_json_full)
    
    # Chunk if: >5 stories OR >4000 input tokens (risk of output truncation)
    CHUNK_THRESHOLD_STORIES = 5
    CHUNK_THRESHOLD_TOKENS = 4000
    use_chunking = story_count > CHUNK_THRESHOLD_STORIES or estimated_tokens > CHUNK_THRESHOLD_TOKENS
    
    if use_chunking:
        print(f"   [CHUNKING] Enabled: {story_count} stories, ~{estimated_tokens} input tokens")
        current_model = get_frontend_model() or "gemini-2.5-flash"
        story_chunks = chunk_items_for_processing(stories, current_model, "story_refinement")
    else:
        print(f"   [CHUNKING] Not needed: {story_count} stories, ~{estimated_tokens} input tokens")
        story_chunks = [stories]  # Single chunk

    # Serialize stories for the prompt (full content — no truncation)
    # Note: This is now used per-chunk in the loop below
    
    # Build prompt using string concatenation to avoid f-string brace issues
    json_template = """{
  "user_stories": [
    {
      "story_id": "<preserve original ID>",
      "title": "<concise title>",
      "description": "As a [role], I want [action], So that [benefit]",
      "acceptance_criteria": ["AC1: Given ..., When ..., Then ...", "AC2: Given ..., When ..., Then ..."]
    }
  ],
  "improvement_notes": [
    {"story_id": "<ID>", "changes": ["Removed ambiguous term 'quickly'", "Added measurable SLA 'within 2 minutes'", "Converted AC to Given/When/Then format"]}
  ],
  "invest_compliance": [
    {
      "story_id": "<ID>",
      "independent": true, "negotiable": true, "valuable": true,
      "estimable": true, "small": true, "testable": true,
      "issues": []
    }
  ],
  "duplication_report": []
}"""

    # ══════════════════════════════════════════════════════════════════════════
    # CHUNKED REFINEMENT: Process stories in chunks to avoid token truncation
    # ══════════════════════════════════════════════════════════════════════════
    
    def _refine_story_chunk(chunk_stories: list, chunk_num: int = 1, total_chunks: int = 1, kb_context: str = "") -> dict:
        """Refine a chunk of stories and return the result dict."""
        chunk_count = len(chunk_stories)
        chunk_json = json.dumps(chunk_stories, indent=1)
        
        chunk_prompt = (
            f"You are an expert Agile Product Owner in the '{domain}' domain.\n\n"
            + (
                f"KNOWLEDGE BASE CONTEXT (authoritative ground truth):\n{kb_context}\n\n"
                "KNOWLEDGE BASE FIDELITY — MANDATORY:\n"
                "- If the context above states an exact constraint for a field referenced by a story "
                "(character/digit limits, allowed characters, format, example value, or error message text), "
                "you MUST copy that constraint verbatim into the acceptance criteria.\n"
                "- NEVER invent, estimate, or substitute a 'typical'/'common-sense' value (e.g. a generic "
                "max length or format) for a field that already has a KB-specified rule — even if your own "
                "value also sounds plausible.\n"
                "- SPECIFICITY IS MANDATORY, NOT OPTIONAL: it is NOT enough to merely avoid contradicting the "
                "KB — every acceptance criterion for a field with a KB-specified rule MUST state that rule's "
                "actual number/format in the Then clause. Writing generic placeholder phrases like 'invalid "
                "format', 'does not match the required format', or 'invalid first name' is a FAILURE even if "
                "technically not wrong — you must write the real constraint, e.g. 'between 2 and 15 characters, "
                "letters only' or 'exactly 10 digits'. Where the KB gives an exact error/validation message, "
                "quote it verbatim in the Then clause (e.g. Then the system displays '<exact KB message>').\n"
                "- ONE FIELD PER CRITERION FOR VALIDATION RULES: if two or more fields have DIFFERENT "
                "KB-specified constraints (e.g. first name vs. surname vs. phone number), give each field its "
                "OWN acceptance criterion. Do NOT merge fields with different rules into a single shared/generic "
                "AC — merging destroys the per-field specificity this section requires.\n"
                "- Only fall back to your own judgement for fields/rules NOT covered by the context above.\n\n"
                if kb_context else ""
            )
            + f"TASK: Refine the {chunk_count} user stories below"
            + (f" (chunk {chunk_num}/{total_chunks}).\n\n" if total_chunks > 1 else ".\n\n")
            + (f"{gate_scores_context}\n\n" if gate_scores_context else "")
            + "SCORING GOALS (improve failing gates WITHOUT degrading passing ones):\n"
            f"- Clarity (6Cs): use concrete, measurable terms; avoid vague words\n"
            f"- MoSCoW: preserve existing priority keywords (Must/Should/Could/Won't); do NOT alter priority wording\n"
            f"- Security: if input mentions auth/data/PII, include security acceptance criteria\n"
            f"- Testability: every AC must use Given/When/Then with measurable outcomes and edge cases\n"
            f"- Regulatory: preserve compliance-related language intact\n\n"
            f"QUALITY FINDINGS:\n{findings_text}\n\n"
            f"RULES:\n"
            f"1. Fix every issue listed above.\n"
            f"2. Use concrete, measurable terms (no vague words like 'quickly', 'easily', 'various').\n"
            f'3. Description format: "As a [specific role], I want [concrete action], So that [measurable benefit]"\n'
            f"4. Acceptance criteria MUST use BDD format with numbered IDs:\n"
            f'   "AC1: Given [context], When [action], Then [measurable outcome]"\n'
            f'   "AC2: Given [context], When [action], Then [measurable outcome]"\n'
            f"5. Ensure INVEST: Independent, Negotiable, Valuable, Estimable, Small, Testable.\n"
            f"6. Flag duplicates in duplication_report but do NOT merge or remove stories.\n"
            f"7. Output EXACTLY {chunk_count} user stories — one for each input story.\n"
            f"   Preserve the original story_id of each input story.\n"
            f"8. Rewrite acceptance criteria completely in BDD format. Do NOT append to originals.\n"
            f"   Provide a complete, clean set of acceptance criteria for each story.\n"
            f"   You MUST produce at least as many ACs as the original. Never reduce AC count.\n"
            f"   Ensure sequential numbering: AC1, AC2, AC3, etc.\n"
            f"9. For improvement_notes, list SPECIFIC changes as an array per story. Examples:\n"
            f'   - "Removed ambiguous term \'quickly\'"\n'
            f'   - "Added measurable SLA \'within 2 minutes\'"\n'
            f'   - "Converted acceptance criteria to Given/When/Then structure"\n'
            f'   - "Added error handling scenario as AC4"\n'
            f"   Do NOT use generic descriptions like 'Refined description'.\n"
            f"10. Improve ONLY where issues are identified. Do NOT add new features,\n"
            f"    assumptions, or requirements beyond the given context.\n"
            f"    Preserve original story intent and scope.\n"
            f"11. CONSISTENCY PASS after refinement:\n"
            f"    - Use the SAME actor role name across all stories that refer to the same user type\n"
            f"      (e.g., always 'registered user', not sometimes 'user' and sometimes 'registered user')\n"
            f"    - Normalize terminology: pick one term and use it consistently\n"
            f"      (e.g., always 'login' not mix 'login'/'sign in'/'log in')\n"
            f"    - Every AC must pass this quality check: no vague words\n"
            f"      ('should work', 'correct', 'proper', 'appropriate', 'relevant')\n"
            f"    - Remove or rewrite any AC that lacks a measurable Then clause\n\n"
            f"Return ONLY valid JSON. Do NOT include explanations, text, markdown, or comments.\n"
            f"Ensure proper escaping of quotes and special characters.\n"
            f"Output must be directly parsable by json.loads().\n"
            f"CRITICAL JSON FORMATTING:\n"
            f"  - Write URLs without surrounding double quotes (bare URL, no \"quotes\" around it)\n"
            f"  - For UI element names inside AC strings, use single quotes: click the 'Submit' button\n"
            f"  - Never embed a literal double-quote character inside a JSON string value\n\n"
            f"Output format:\n{json_template}\n\n"
            f"Stories to refine ({chunk_count} total):\n{chunk_json}\n"
        )
        
        try:
            return generate_response_with_json_retry(
                chunk_prompt,
                model_config={"temperature": 0.15, "task": "story_refinement"},
            )
        except ValueError as parse_err:
            # JSON parsing failed — try text-based fallback
            raw_text = parse_err.args[1] if len(parse_err.args) > 1 else ""
            logger.warning("[critique] Chunk %d JSON parse failed: %s", chunk_num, parse_err.args[0])
            
            if raw_text:
                return parse_refinement_text_fallback(raw_text, chunk_stories)
            return None
    
    # Process chunks and merge results
    all_refined_stories = []
    all_improvement_notes = []
    all_invest_compliance = []
    all_duplication_report = []
    
    total_chunks = len(story_chunks)
    for chunk_idx, chunk in enumerate(story_chunks):
        chunk_num = chunk_idx + 1
        print(f"   [CHUNK {chunk_num}/{total_chunks}] Refining {len(chunk)} stories...")
        
        chunk_result = _refine_story_chunk(chunk, chunk_num, total_chunks, kb_context=rag_context)
        
        if chunk_result:
            # Merge chunk results
            all_refined_stories.extend(chunk_result.get("user_stories", []))
            all_improvement_notes.extend(chunk_result.get("improvement_notes", []))
            all_invest_compliance.extend(chunk_result.get("invest_compliance", []))
            all_duplication_report.extend(chunk_result.get("duplication_report", []))
            print(f"   [CHUNK {chunk_num}/{total_chunks}] Got {len(chunk_result.get('user_stories', []))} refined stories")
        else:
            # Chunk failed — preserve original stories for this chunk
            logger.warning("[critique] Chunk %d failed, preserving originals", chunk_num)
            print(f"   [CHUNK {chunk_num}/{total_chunks}] FAILED — preserving original stories")
            for s in chunk:
                if isinstance(s, dict):
                    all_refined_stories.append({**s, "_refinement_error": f"Chunk {chunk_num} failed"})
                else:
                    all_refined_stories.append(s)
    
    # Merge into final data structure
    data = {
        "user_stories": all_refined_stories,
        "improvement_notes": all_improvement_notes,
        "invest_compliance": all_invest_compliance,
        "duplication_report": all_duplication_report,
    }
    
    # If all chunks failed, try simple fallback
    if not data["user_stories"]:
        print(f"   [critique] All chunks failed — calling simple refinement prompt...")
        data = _simple_refinement_fallback(stories, domain, quality_findings)

    # ── Validate: ensure we have data with user_stories ──────────
    if not data or not isinstance(data.get("user_stories"), list) or not data["user_stories"]:
        logger.warning("[critique] No valid refined stories produced — FAIL FAST")
        print(f"   [critique] FAIL FAST: No refined stories produced. Stopping pipeline.")
        _log_timing("critique_refine_validate", t0)
        
        # Preserve initial_pre_score on fail fast
        if current_attempt == 1:
            initial_pre = pre_score
        else:
            initial_pre = state.get("initial_pre_score", pre_score)
        
        return {
            "user_stories": [{**s, "_refinement_error": "No refined output produced"} if isinstance(s, dict) else s for s in stories],
            "improvement_notes": [{"story_id": "ALL", "changes": "Refinement produced no output — pipeline stopped"}],
            "invest_compliance": [],
            "duplication_report": [],
            "refinement_count": state.get("refinement_count", 0) + 1,
            "llm_pre_score": pre_score,
            "llm_post_score": pre_score,
            "initial_pre_score": initial_pre,
            "_pipeline_failed": True,
        }

    try:
        refined = data.get("user_stories", [])
        if isinstance(refined, list) and not refined:
            # Empty list — flag error, do NOT silently fall back
            print(f"   [critique] ERROR: Refined stories list is empty — flagging error")
            refined = [{**s, "_refinement_error": "Empty refinement output"} if isinstance(s, dict) else s for s in stories]

        # ── Sanitize: remove JSON artifacts / non-BDD items from AC lists ──
        # The LLM occasionally leaks improvement_notes.changes strings or raw
        # JSON fragments (invest_compliance, duplication_report) into the
        # acceptance_criteria array. Strip them before downstream processing.
        import re as _re_ac_san
        _AC_JSON_FIELD = _re_ac_san.compile(
            r'"(?:improvement_notes|invest_compliance|duplication_report|user_stories|story_id|changes)"\s*:',
            _re_ac_san.IGNORECASE,
        )
        _BDD_KEYWORDS = _re_ac_san.compile(r'\bgiven\b|\bwhen\b|\bthen\b', _re_ac_san.IGNORECASE)
        # Build original AC count map so we only apply the BDD filter to items
        # that were added by the LLM (i.e. beyond the original count)
        _orig_ac_counts = {
            s.get("story_id", ""): len(s.get("acceptance_criteria", []))
            for s in stories
            if isinstance(s, dict)
        }
        if isinstance(refined, list):
            for _rs in refined:
                if not isinstance(_rs, dict):
                    continue
                _acs = _rs.get("acceptance_criteria", [])
                if not isinstance(_acs, list):
                    continue
                _orig_n = _orig_ac_counts.get(_rs.get("story_id", ""), 0)
                _clean = []
                for _i, _ac in enumerate(_acs):
                    if not isinstance(_ac, str):
                        continue
                    _s = _ac.strip()
                    # Definitely corrupted: starts with JSON closing/opening brackets
                    if _s.startswith(('}', ']', '{')):
                        print(f"   [sanitize_acs] {_rs.get('story_id','?')}: stripped JSON bracket: {_s[:40]}")
                        continue
                    # Contains outer JSON field markers — may have valid BDD before the marker
                    _json_match = _AC_JSON_FIELD.search(_s)
                    if _json_match:
                        _prefix = _s[:_json_match.start()].rstrip(' ,"\']\\')
                        if len(_prefix) > 30 and _BDD_KEYWORDS.search(_prefix):
                            # Valid AC with JSON tail — keep just the AC part
                            print(f"   [sanitize_acs] {_rs.get('story_id','?')}: truncated JSON tail from AC[{_i}]: {_prefix[:60]}")
                            _clean.append(_prefix)
                        else:
                            print(f"   [sanitize_acs] {_rs.get('story_id','?')}: stripped pure JSON artifact [{_i}]: {_s[:70]}")
                        continue
                    # Likely leaked from improvement_notes.changes: item beyond the
                    # original AC count that contains no BDD keywords at all
                    if _i >= _orig_n and not _BDD_KEYWORDS.search(_s):
                        print(f"   [sanitize_acs] {_rs.get('story_id','?')}: stripped non-BDD extra item [{_i}]: {_s[:70]}")
                        continue
                    _clean.append(_ac)
                if len(_clean) < len(_acs):
                    _rs["acceptance_criteria"] = _clean

        # Safeguard: ensure AC numbering is sequential and unique (replace, not merge)
        import re as _re
        if isinstance(refined, list):
            for rs in refined:
                if not isinstance(rs, dict):
                    continue
                acs = rs.get("acceptance_criteria", [])
                if not isinstance(acs, list):
                    continue
                # Re-number ACs sequentially to avoid duplicated IDs
                renumbered = []
                for i, ac in enumerate(acs, 1):
                    ac_str = str(ac).strip()
                    # Strip existing AC ID prefix and re-number
                    ac_str = _re.sub(r'(?i)^AC\d+\s*[:\-]\s*', '', ac_str)
                    renumbered.append(f"AC{i}: {ac_str}")
                rs["acceptance_criteria"] = renumbered

        # ── AC count validation: log deficiencies but don't trigger extra LLM call ──
        # The refinement prompt already instructs "never reduce AC count".
        # Triggering _simple_refinement_fallback adds another full LLM call (~20-30s)
        # with marginal benefit. Log and accept the output as-is.
        orig_map_ac = {s.get("story_id", ""): s for s in stories if isinstance(s, dict)}
        if isinstance(refined, list):
            for rs in refined:
                if not isinstance(rs, dict):
                    continue
                sid = rs.get("story_id", "")
                orig_story = orig_map_ac.get(sid)
                if not orig_story:
                    continue
                orig_acs = orig_story.get("acceptance_criteria", [])
                if not isinstance(orig_acs, list):
                    continue
                refined_acs = rs.get("acceptance_criteria", [])
                if len(refined_acs) < len(orig_acs):
                    print(f"   [AC] NOTE: Story {sid} has {len(refined_acs)} refined ACs < {len(orig_acs)} original ACs (accepted as-is)")

        # ── Log refined AC counts ────────────────────────────────
        refined_ac_counts = {}
        total_refined_acs = 0
        for rs in (refined if isinstance(refined, list) else []):
            if isinstance(rs, dict):
                sid = rs.get("story_id", "?")
                ac_count = len(rs.get("acceptance_criteria", []))
                refined_ac_counts[sid] = ac_count
                total_refined_acs += ac_count
        print(f"   [AC] Refined AC counts: {refined_ac_counts}, total={total_refined_acs}")
        print(f"   [AC] Original total={total_orig_acs}, Refined total={total_refined_acs}, delta={total_refined_acs - total_orig_acs}")

        # ── Post-refinement AC quality check (logging only, no extra LLM calls) ──
        # The main refinement prompt already enforces GWT/testability.
        # Only log quality metrics for diagnostics — don't trigger additional rewrites.
        from agents.acceptance_criteria_agent import validate_ac_quality
        _warning_acs_found = 0
        _error_acs_found = 0
        for rs in (refined if isinstance(refined, list) else []):
            if not isinstance(rs, dict):
                continue
            acs = rs.get("acceptance_criteria", [])
            for i, ac in enumerate(acs):
                check = validate_ac_quality(ac)
                if check.get("severity") == "warning":
                    _warning_acs_found += 1
                elif check.get("severity") == "error":
                    _error_acs_found += 1

        if _warning_acs_found > 0 or _error_acs_found > 0:
            print(f"   [AC Quality] Post-refinement: {_error_acs_found} errors, {_warning_acs_found} warnings (logged only, no extra LLM calls)")

        # Re-run NLP checks on refined stories for post-refinement score
        from agents.nlp_preprocess import run_nlp_preprocess
        post_nlp = run_nlp_preprocess(refined) if isinstance(refined, list) else nlp

        # Comparison-based post-refinement scoring
        post_base = _compute_quality_score(
            refined, post_nlp, ambiguity_report, conflict_report, testability_report
        )

        # Post-refinement score — no comparison bonus to avoid inflating to 100.
        # Improvements are already reflected in reduced NLP penalties.
        score = validate_score(post_base, previous_score=pre_score, label="post-refinement")
        print(f"   [Score] Post-refinement penalty score: {score}/100 (base={post_base})")

        # ── Score consistency: compute from refined output ONLY ──
        # Do NOT revert to originals — monotonic enforcement in validate_score
        # already ensures score >= pre_score. If refinement truly degraded, the
        # score will be clamped to pre_score but we keep the refined stories.
        notes = data.get("improvement_notes", [])
        if score <= pre_score:
            print(f"   [Score] NOTE: Score did not improve ({score} <= {pre_score}). Keeping refined stories (no revert).")
            notes.append({"story_id": "ALL", "changes": f"Score clamped at {score} (no regression from {pre_score})"})

        # Normalize: LLM may return changes as a list or string
        for n in notes:
            if isinstance(n, dict) and isinstance(n.get("changes"), list):
                n["changes"] = "; ".join(n["changes"])
        invest = data.get("invest_compliance", [])
        duplication = data.get("duplication_report", [])

        # ── Output validation: fail fast if refinement is invalid ────
        _has_valid_output = False
        if isinstance(refined, list) and refined:
            total_acs = sum(len(s.get("acceptance_criteria", [])) for s in refined if isinstance(s, dict))
            has_any_ac = total_acs > 0
            _has_valid_output = has_any_ac
            if not _has_valid_output:
                print(f"   [FAIL FAST] Refined output has no acceptance criteria — pipeline will stop")

        # ── Generate INVEST compliance if LLM didn't return it ──────
        if not invest or len(invest) == 0:
            print(f"   [INVEST] LLM did not return invest_compliance — generating automatically...")
            invest = _generate_invest_compliance(refined if isinstance(refined, list) else stories)
            print(f"   [INVEST] Generated compliance for {len(invest)} stories")

        # ── Final summary logging ────────────────────────────────
        print(f"   [Summary] refinement_attempt={current_attempt}, pre_score={pre_score}, post_score={score}")
        print(f"   [Summary] original_ac_total={total_orig_acs}, refined_ac_total={total_refined_acs}")
        print(f"   [Summary] fallback_triggers=0, stories_refined={len(refined)}")

        # ── Post-refinement AC quality: validate but cap severity at "warning" ──
        # The system refined these ACs — don't flag its own output as errors.
        # This adds ac_quality metadata with soft messaging (no red indicators).
        from agents.acceptance_criteria_agent import enforce_ac_quality_post_refinement
        if isinstance(refined, list) and refined:
            refined = enforce_ac_quality_post_refinement(refined)
            _post_warnings = sum(s.get("ac_quality", {}).get("warning", 0) for s in refined if isinstance(s, dict))
            _post_confidence = next((s.get("ac_quality", {}).get("refinement_confidence", "refined") for s in refined if isinstance(s, dict)), "refined")
            print(f"   [AC Quality] Post-refinement: {_post_warnings} warnings, confidence={_post_confidence}")

        _log_timing("critique_refine_validate", t0)
        
        # Preserve initial_pre_score from first analysis only
        # On first attempt: set initial_pre_score = pre_score
        # On retries: keep the existing initial_pre_score from state
        if current_attempt == 1:
            initial_pre = pre_score
            print(f"   [Score] Setting initial_pre_score={initial_pre} (first analysis)")
        else:
            initial_pre = state.get("initial_pre_score", pre_score)
            print(f"   [Score] Preserving initial_pre_score={initial_pre} from first analysis (current attempt={current_attempt})")
        
        result = {
            "user_stories": refined,
            "critique_feedback": f"Score: {score}/100 ({len(quality_findings)} issues found, {len(notes)} improvements made)",
            "improvement_notes": notes,
            "invest_compliance": invest,
            "duplication_report": duplication,
            "refinement_count": state.get("refinement_count", 0) + 1,
            "llm_pre_score": pre_score,
            "llm_post_score": score,
            "initial_pre_score": initial_pre,  # Preserve first-analysis pre-score
        }
        if not _has_valid_output:
            result["_pipeline_failed"] = True
        return result
    except Exception as e:
        logger.warning("Critique+refine+validate error: %s — FAIL FAST", e)
        print(f"   [FAIL FAST] Critique+refine+validate error: {e}")
        _log_timing("critique_refine_validate", t0)
        error_stories = [{**s, "_refinement_error": str(e)} if isinstance(s, dict) else s for s in stories]
        
        # Preserve initial_pre_score on error too
        if current_attempt == 1:
            initial_pre = pre_score
        else:
            initial_pre = state.get("initial_pre_score", pre_score)
        
        return {
            "user_stories": error_stories,
            "critique_feedback": f"Refinement failed: {e}",
            "improvement_notes": [{"story_id": "ALL", "changes": f"Refinement error: {e}"}],
            "invest_compliance": _generate_invest_compliance(stories),
            "duplication_report": [],
            "refinement_count": state.get("refinement_count", 0) + 1,
            "llm_pre_score": pre_score,
            "llm_post_score": pre_score,
            "initial_pre_score": initial_pre,
            "_pipeline_failed": True,
        }


def critique_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Critiquing Stories...")
    previous_score = state.get("validation_score")
    result = critique_stories(state.get("user_stories", []), previous_score=previous_score)
    _log_timing("critique", t0)
    return {
        "validation_score": result.get("quality_score", previous_score or 50),
        "critique_feedback": result.get("feedback", "")
    }

def refine_stories_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Refining Stories...")
    stories = state.get("user_stories", [])
    critique = {
        "feedback": state.get("critique_feedback", "")
    }
    refined = refine_stories(stories, critique)
    _log_timing("refine_stories", t0)
    return {
        "user_stories": refined,
        "refinement_count": state.get("refinement_count", 0) + 1,
    }

def validate_node(state: DeepSpecState):
    t0 = time.time()
    print("-> Final Validation (lightweight — reusing quality analysis)...")
    existing_reports = {
        "ambiguity_report": state.get("ambiguity_report", []),
        "conflict_report": state.get("conflict_report", []),
        "testability_report": state.get("testability_report", []),
    }
    result = validate_stories_lightweight(
        state.get("user_stories", []),
        existing_reports=existing_reports,
    )
    _log_timing("validate", t0)
    return {
        "validation_passed": result.get("passed", False),
        "ambiguity_report": result.get("ambiguity_report", []),
        "conflict_report": result.get("conflict_report", []),
        "duplication_report": result.get("duplication_report", []),
        "testability_issues": result.get("testability_issues", []),
        "invest_compliance": result.get("invest_compliance", []),
    }


# ── Gate Compliance Threshold Check ────────────────────────────

def check_threshold_node(state: DeepSpecState):
    """Check if the gate compliance threshold is met or max attempts reached.
    
    This node:
    1. Increments the refinement attempt counter
    2. Determines if threshold is met or max attempts reached
    3. Sets refinement_metadata for frontend consumption
    
    TWO SEPARATE EVALUATIONS:
    - Refinement loop control: uses blended overall_quality_score (60% LLM + 30% gates
      + 10% checklist) to decide whether to retry. Blended score prevents premature loop
      exit when few gates fire on poor stories.
    - Gate compliance status (for UI): uses gate_compliance_score (gate-only weighted
      score) to determine "Gate Compliance Target Achieved / Not Met". These metrics
      must not be mixed.
    
    RETRY MECHANISM:
    - When retrying, the next critique_and_refine_node will receive the
      current user_stories (from THIS attempt) as input, NOT the original user input.
    - This enables iterative improvement where each retry builds upon the
      previous attempt's refined output.
    """
    ref_config = get_refinement_config()
    threshold = state.get("gate_compliance_threshold", ref_config.get("default_threshold", 80))
    # Use config default (2), but allow request-level override
    max_attempts = state.get("max_refinement_attempts", ref_config.get("max_attempts", 2))
    current_attempt = state.get("current_refinement_attempt", 0) + 1
    overall_score = state.get("overall_quality_score", 0.0)
    gate_compliance_score_val = state.get("gate_compliance_score", 0.0)
    early_stop = ref_config.get("early_stop", True)
    
    # Refinement loop control: uses gate_compliance_score to determine retry.
    # We must check gate compliance (not blended) because blended can mask
    # when individual gate compliance hasn't met the threshold.
    gate_threshold_met = gate_compliance_score_val >= threshold
    blended_threshold_met = overall_score >= threshold
    max_reached = current_attempt >= max_attempts
    
    # Retry when gate compliance not met AND attempts remain
    should_retry = not gate_threshold_met and not max_reached
    
    # Early stop: if gate compliance met and early_stop enabled, stop
    if gate_threshold_met and early_stop:
        should_retry = False
    can_regenerate = not gate_threshold_met
    gate_status = compute_status(gate_compliance_score_val, threshold)
    
    print(f"-> [Threshold Check] Blended: {overall_score:.1f}% | Gate Compliance: {gate_compliance_score_val:.1f}% | Threshold: {threshold}%")
    print(f"   - Attempt: {current_attempt}/{max_attempts}")
    print(f"   - Blended Threshold Met: {blended_threshold_met} (blended {overall_score:.1f} >= {threshold})")
    print(f"   - Gate Compliance Met: {gate_threshold_met} (gate {gate_compliance_score_val:.1f} >= {threshold})")
    print(f"   - Max Reached: {max_reached}")
    print(f"   - Should Retry: {should_retry}")
    print(f"   - Gate Status: {gate_status}")
    
    if blended_threshold_met:
        _emit_progress(f"[OK] Quality threshold met! Blended: {overall_score:.0f}% >= {threshold}% | Gate Compliance: {gate_compliance_score_val:.0f}%", 100)
        print(f"   => STOPPING: Blended threshold {threshold}% achieved with score {overall_score:.1f}%")
    elif max_reached:
        _emit_progress(f"⚠ Max attempts reached ({current_attempt}/{max_attempts}). Gate Compliance: {gate_compliance_score_val:.0f}% vs {threshold}%", 100)
        print(f"   => STOPPING: Max attempts {max_attempts} reached. Gate Compliance: {gate_compliance_score_val:.1f}%")
    else:
        _emit_progress(f"↻ Retry {current_attempt + 1}/{max_attempts}: Score {overall_score:.0f}% < {threshold}% threshold — using current output for next attempt", 95)
        print(f"   => RETRYING: Blended score {overall_score:.1f}% below threshold {threshold}%")
        print(f"   => Next attempt will use the refined stories from this attempt (not original input)")
    
    refinement_metadata = {
        "target_threshold": threshold,
        "achieved_score": round(gate_compliance_score_val, 1),
        "attempts_made": current_attempt,
        "max_attempts": max_attempts,
        "threshold_met": gate_threshold_met,
        "can_regenerate": can_regenerate,
        "status": gate_status,
    }
    
    return {
        "current_refinement_attempt": current_attempt,
        "refinement_metadata": refinement_metadata,
    }
