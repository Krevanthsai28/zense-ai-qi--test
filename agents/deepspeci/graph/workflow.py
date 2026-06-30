from langgraph.graph import StateGraph, START, END
from graph.nodes import (
    DeepSpecState,
    classify_and_detect_node,
    store_embeddings_node,
    retrieve_context_node,
    extract_features_node,
    extract_capabilities_node,
    generate_stories_from_features_node,
    generate_stories_from_capabilities_node,
    generate_stories_from_existing_node,
    structure_stories_node,
    critique_and_refine_node,
    acceptance_criteria_node,
    pre_refinement_gates_node,
    post_refinement_gates_node,
    check_threshold_node,
)

def route_document(state: DeepSpecState):
    doc_type = state.get("document_type", "Other").lower()
    if "brd" in doc_type:
        return "brd_pipeline"
    elif "technical" in doc_type or "spec" in doc_type:
        return "tech_spec_pipeline"
    elif "stor" in doc_type:
        return "user_story_pipeline"
    else:
        # Default to BRD pipeline
        return "brd_pipeline"


def route_after_threshold_check(state: DeepSpecState):
    """Determine whether to continue refinement or end the pipeline.
    
    Logic (config-driven):
    - If _pipeline_failed: END immediately (fail-fast)
    - If gate_compliance_score >= threshold: END (quality target achieved)
    - If gate_compliance_score < threshold AND attempts < max: CONTINUE (retry refinement)
    - If gate_compliance_score < threshold AND attempts >= max: END (max attempts reached)
    
    NOTE: Uses gate_compliance_score (not blended overall_quality_score) to match
    check_threshold_node logic. Blended score can mask unmet gate compliance.
    """
    # Fail-fast: if refinement failed, stop immediately
    if state.get("_pipeline_failed"):
        print(f"[Workflow Router] => END_PIPELINE (fail-fast: refinement failed)")
        return "end_pipeline"

    from config.gate_config import get_refinement_config
    ref_config = get_refinement_config()
    threshold = state.get("gate_compliance_threshold", ref_config.get("default_threshold", 80))
    max_attempts = state.get("max_refinement_attempts", ref_config.get("max_attempts", 2))
    current_attempt = state.get("current_refinement_attempt", 0)
    gate_compliance_score = state.get("gate_compliance_score") or state.get("overall_quality_score", 0.0)
    
    threshold_met = gate_compliance_score >= threshold
    max_reached = current_attempt >= max_attempts
    # No-improvement short-circuit: if a refinement attempt has already run and
    # produced no measurable gain, retrying with the same prompts/inputs will
    # almost certainly waste another LLM round-trip. We compare the latest
    # blended post-score against the initial blended pre-score baseline.
    improvement_score = float(state.get("improvement_score") or 0.0)
    no_improvement = current_attempt >= 1 and improvement_score <= 0.5

    print(f"[Workflow Router] Gate Compliance: {gate_compliance_score:.1f}% | Threshold: {threshold}% | Attempt: {current_attempt}/{max_attempts} | Improvement: {improvement_score:+.1f}")

    if threshold_met:
        print(f"[Workflow Router] => END_PIPELINE (threshold met: {gate_compliance_score:.1f}% >= {threshold}%)")
        return "end_pipeline"
    elif max_reached:
        print(f"[Workflow Router] => END_PIPELINE (max attempts reached: {current_attempt} >= {max_attempts})")
        return "end_pipeline"
    elif no_improvement:
        print(f"[Workflow Router] => END_PIPELINE (no improvement after attempt {current_attempt}: delta={improvement_score:+.1f} <= 0.5 — further retries unlikely to help)")
        return "end_pipeline"
    else:
        print(f"[Workflow Router] => CONTINUE_REFINEMENT (gate compliance {gate_compliance_score:.1f}% < threshold {threshold}%)")
        return "continue_refinement"

def _parallel_quality_analysis(state: DeepSpecState) -> dict:
    """Run NLP preprocess + ambiguity + conflict + testability in parallel."""
    import concurrent.futures
    import time
    from llm.model_adapter import (
        get_azure_config,
        set_azure_config,
        get_frontend_model,
        get_frontend_temperature,
        set_frontend_model,
        get_eval_model,
        get_eval_temperature,
        get_eval_provider,
        get_eval_api_key,
        get_eval_endpoint,
        set_eval_model,
        set_google_provider,
    )

    stories = state.get("user_stories", [])
    domain = state.get("domain", "General software")

    # Capture thread-local config from main thread to pass to workers
    from llm.model_adapter import get_active_provider, set_openai_config
    from llm.google_client import _effective_api_key as _get_google_key, set_google_api_key
    from llm.openai_client import _effective_api_key as _get_openai_key
    azure_cfg = get_azure_config()
    frontend_model = get_frontend_model()
    frontend_temp = get_frontend_temperature()
    eval_model = get_eval_model()
    eval_temp = get_eval_temperature()
    eval_provider = get_eval_provider()
    eval_api_key = get_eval_api_key()
    eval_endpoint = get_eval_endpoint()
    active_provider = get_active_provider()
    google_api_key = _get_google_key() if active_provider == "google" else ""
    openai_api_key = _get_openai_key() if active_provider == "openai" else ""

    def _with_config(fn, *args):
        """Wrapper that sets thread-local config before running the function."""
        # Re-apply Azure config in worker thread
        if azure_cfg.get("endpoint"):
            set_azure_config(
                endpoint=azure_cfg.get("endpoint"),
                api_key=azure_cfg.get("api_key"),
                provider="azure_foundry",
            )
        # Re-apply OpenAI config in worker thread
        elif active_provider == "openai" and openai_api_key:
            set_openai_config(openai_api_key)
        elif active_provider == "google":
            set_google_provider()
            if google_api_key:
                set_google_api_key(google_api_key)
        if frontend_model:
            set_frontend_model(frontend_model, temperature=frontend_temp)
        if eval_model:
            set_eval_model(
                eval_model,
                temperature=eval_temp,
                provider=eval_provider,
                api_key=eval_api_key,
                endpoint=eval_endpoint,
            )
        return fn(*args)

    t0 = time.time()
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        from agents.ambiguity_agent import detect_ambiguities
        from agents.conflict_agent import detect_conflicts
        from agents.testability_agent import analyze_testability
        from agents.nlp_preprocess import run_nlp_preprocess

        futures = {
            executor.submit(_with_config, run_nlp_preprocess, stories): "nlp_preprocess",
            executor.submit(_with_config, detect_ambiguities, stories, domain): "ambiguity_report",
            executor.submit(_with_config, detect_conflicts, stories, domain): "conflict_report",
            executor.submit(_with_config, analyze_testability, stories, domain): "testability_report",
        }
        # Use timeout to prevent hanging on failed LLM calls (180s total)
        try:
            for future in concurrent.futures.as_completed(futures, timeout=180):
                key = futures[future]
                try:
                    results[key] = future.result(timeout=60)
                except concurrent.futures.TimeoutError:
                    print(f"   Parallel {key} TIMEOUT (60s)")
                    results[key] = {} if key == "nlp_preprocess" else []
                except concurrent.futures.CancelledError as e:
                    print(f"   Parallel {key} cancelled: {e}")
                    results[key] = {} if key == "nlp_preprocess" else []
                except Exception as e:
                    # Log the full exception type and message for debugging
                    exc_type = type(e).__name__
                    exc_msg = str(e)
                    print(f"   Parallel {key} failed [{exc_type}]: {exc_msg}")
                    # If it's a gRPC error, log more detail
                    import traceback
                    if "InvalidArgument" in exc_type or "grpc" in exc_msg.lower():
                        print(f"   [DEBUG] Full traceback for {key}:")
                        traceback.print_exc()
                    results[key] = {} if key == "nlp_preprocess" else []
        except concurrent.futures.TimeoutError:
            print(f"   [parallel_quality] OVERALL TIMEOUT (180s) — some tasks did not complete")
            # Fill in missing results with defaults
            for future, key in futures.items():
                if key not in results:
                    print(f"   Parallel {key} did not complete in time")
                    results[key] = {} if key == "nlp_preprocess" else []

    elapsed = time.time() - t0
    print(f"   [parallel_quality] completed in {elapsed:.1f}s (4 agents: nlp + ambiguity + conflict + testability)")
    return results

def parallel_quality_node(state: DeepSpecState):
    """Node that runs NLP preprocess + ambiguity + conflict + testability in parallel."""
    from graph.nodes import _emit_progress, _check_cancelled
    _emit_progress("Running quality checks (parallel)", 65)
    _check_cancelled()
    stories = state.get("user_stories", [])
    print(f"-> Running Quality Analysis (parallel: nlp + ambiguity + conflict + testability) — stories={len(stories)}")
    result = _parallel_quality_analysis(state)
    for key in ["nlp_preprocess", "ambiguity_report", "conflict_report", "testability_report"]:
        items = result.get(key, [])
        count = items.get("total_issues", 0) if isinstance(items, dict) else len(items)
        print(f"   [{key}] returned {count} items")
    return result

def build_workflow():
    workflow = StateGraph(DeepSpecState)

    # ── Shared entry node (combined classify + domain) ──────────
    workflow.add_node("classify_and_detect", classify_and_detect_node)
    workflow.add_node("store_embeddings", store_embeddings_node)
    workflow.add_node("retrieve_context", retrieve_context_node)

    # ── BRD pipeline ────────────────────────────────────────────
    workflow.add_node("extract_features", extract_features_node)
    workflow.add_node("generate_brd_stories", generate_stories_from_features_node)

    # ── Tech Spec pipeline ──────────────────────────────────────
    workflow.add_node("extract_capabilities", extract_capabilities_node)
    workflow.add_node("generate_tech_stories", generate_stories_from_capabilities_node)

    # ── User Story pipeline ─────────────────────────────────────
    workflow.add_node("load_existing_stories", generate_stories_from_existing_node)

    # ── Story structuring (deterministic, pre-NLP) ──────────────
    workflow.add_node("structure_stories", structure_stories_node)

    # ── Quality analysis (parallel: NLP + ambiguity + conflict + testability) ─
    workflow.add_node("parallel_quality", parallel_quality_node)

    # ── Quality gates (pre-refinement) ──────────────────────────
    workflow.add_node("pre_refinement_gates", pre_refinement_gates_node)

    # ── Acceptance criteria generation ──────────────────────────
    workflow.add_node("acceptance_criteria", acceptance_criteria_node)

    # ── Combined critique + refine + validate (single LLM call) ─
    workflow.add_node("critique_and_refine", critique_and_refine_node)

    # ── Quality gates (post-refinement) ─────────────────────────
    workflow.add_node("post_refinement_gates", post_refinement_gates_node)

    # ── Threshold check node (determines if refinement loop should continue) ─
    workflow.add_node("check_threshold", check_threshold_node)

    # ── Linear flow: no validation loop ─────────────────────────
    workflow.add_edge(START, "classify_and_detect")

    # ── Route early: user stories skip embeddings but still retrieve KB context ──
    workflow.add_conditional_edges("classify_and_detect", route_document, {
        "brd_pipeline": "store_embeddings",
        "tech_spec_pipeline": "store_embeddings",
        "user_story_pipeline": "retrieve_context",
    })

    workflow.add_edge("store_embeddings", "retrieve_context")

    # ── Conditional routing by document type (BRD vs Tech) ──────
    workflow.add_conditional_edges("retrieve_context", route_document, {
        "brd_pipeline": "extract_features",
        "tech_spec_pipeline": "extract_capabilities",
        "user_story_pipeline": "load_existing_stories",  # won't reach but keeps map complete
    })

    # Pipeline 1: BRD
    workflow.add_edge("extract_features", "generate_brd_stories")
    workflow.add_edge("generate_brd_stories", "structure_stories")

    # Pipeline 2: Tech Spec
    workflow.add_edge("extract_capabilities", "generate_tech_stories")
    workflow.add_edge("generate_tech_stories", "structure_stories")

    # Pipeline 3: User Story — skips embeddings but gets KB context via retrieve_context
    workflow.add_edge("load_existing_stories", "structure_stories")

    # Story structuring → route: skip quality gates (lite mode) or full pipeline
    def route_after_structure(state: DeepSpecState):
        if state.get("skip_quality_gates"):
            return "lite_pipeline"
        return "full_pipeline"

    workflow.add_conditional_edges("structure_stories", route_after_structure, {
        "lite_pipeline": END,   # skip parallel_quality, gates, critique+refine, LLM judge entirely
        "full_pipeline": "parallel_quality",
    })

    # ── Quality → Pre-Refinement Gates → AC → Critique+Refine → Post-Refinement Gates → Check Threshold ─
    workflow.add_edge("parallel_quality", "pre_refinement_gates")
    workflow.add_edge("pre_refinement_gates", "acceptance_criteria")
    workflow.add_edge("acceptance_criteria", "critique_and_refine")
    workflow.add_edge("critique_and_refine", "post_refinement_gates")
    workflow.add_edge("post_refinement_gates", "check_threshold")

    # ── Conditional edge: check if threshold is met or loop back ─
    workflow.add_conditional_edges("check_threshold", route_after_threshold_check, {
        "end_pipeline": END,
        "continue_refinement": "critique_and_refine",
    })

    return workflow.compile()
