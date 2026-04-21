"""Quality Gate Orchestrator — runs all 9 deterministic gates and computes overall score.

Entry point: `run_all_gates(...)` returns a consolidated gate report used by
the pre- and post-refinement nodes.

Gate execution is deterministic (no LLM calls) and targets < 1s total.

Each gate returns a unified result structure:
{
    score: float (0–100),
    confidence: float (0–1),
    issues: list[str],
    suggestions: list[str],
    reasoning: list[str],
    pass: bool,
    gate_name: str,
    threshold: int,
    ...gate-specific fields
}
"""

import logging

from config.gate_config import get_gate_config, is_gate_enabled, compute_status, get_gate_applicability
from agents.classification_engine import classify_document_concerns

from agents.gate_6cs_agent import evaluate_6cs
from agents.gate_regulatory_agent import evaluate_regulatory
from agents.gate_moscow_agent import evaluate_moscow
from agents.gate_okr_agent import evaluate_okr
from agents.gate_feasibility_agent import evaluate_feasibility
from agents.gate_security_agent import evaluate_security
from agents.gate_duplicate_resolution_agent import evaluate_duplicates
from agents.gate_test_readiness_agent import evaluate_test_readiness
from agents.gate_risk_agent import evaluate_risk

logger = logging.getLogger(__name__)


def _normalize_gate_result(gate_id: str, raw_result: dict) -> dict:
    """Normalize any gate result into the unified structure.

    Ensures every gate result has: score, confidence, issues, suggestions,
    reasoning, pass, gate_name, threshold — regardless of what the gate
    implementation actually returns.
    """
    result = dict(raw_result)

    # Ensure score is valid 0–100
    score = result.get("score")
    if score is None or not isinstance(score, (int, float)):
        score = 0.0
    result["score"] = max(0.0, min(100.0, float(score)))

    # Ensure confidence is 0–1 (default 1.0 for deterministic gates)
    confidence = result.get("confidence")
    if confidence is None or not isinstance(confidence, (int, float)):
        confidence = 1.0
    result["confidence"] = max(0.0, min(1.0, float(confidence)))

    # Ensure list fields exist
    for field in ("issues", "suggestions", "reasoning"):
        if not isinstance(result.get(field), list):
            result[field] = []

    # Populate issues from per_story if not already set
    if not result["issues"]:
        for ps in result.get("per_story", []):
            if isinstance(ps, dict):
                for iss in ps.get("issues", []):
                    result["issues"].append(f"{ps.get('story_id', '?')}: {iss}")

    # Populate suggestions from suggested_fix if present
    if not result["suggestions"]:
        fix = result.get("suggested_fix", "")
        if fix and fix != "No action needed":
            result["suggestions"].append(fix)

    # Populate reasoning from reason if present
    if not result["reasoning"]:
        reason = result.get("reason", "")
        if reason:
            result["reasoning"].append(reason)

    # Ensure gate_name exists
    if "gate_name" not in result:
        result["gate_name"] = gate_id

    return result


def run_all_gates(
    stories: list,
    domain: str = "general",
    nlp_data: dict = None,
    ambiguity_report: list = None,
    conflict_report: list = None,
    testability_report: list = None,
    threshold: int = None,
    classification: dict = None,
    full_text: str = "",
) -> dict:
    """Execute quality gates filtered by domain relevance and compute overall weighted score.

    Gate 0 (Classification Engine): Uses multi-domain classification to
    determine which gates are selected vs rejected. Only selected gates execute.

    Args:
        stories:            List of user story dicts
        domain:             Detected domain string
        nlp_data:           NLP preprocess results (for Gate 1 integration)
        ambiguity_report:   Ambiguity agent results (for Gate 1 clarity)
        conflict_report:    Conflict agent results (for Gate 1 consistency)
        testability_report: Testability agent results (for Gate 8 integration)
        threshold:          Dynamic threshold from frontend slider (for status)
        classification:     Pre-computed classification result (optional)
        full_text:          Full document text for classification (used if classification is None)

    Returns:
        {
            "overall_score":   float,      # weighted 0-100
            "overall_pass":    bool,
            "overall_status":  str,        # green/amber/red
            "gates_passed":    int,
            "gates_total":     int,        # only gates that actually ran
            "gate_results":    {gate_id: normalized_result_dict, ...},
            "blocking_gates":  [gate_ids that failed],
            "gate_applicability": {gate_id: "required"|"optional"|"skip", ...},
            "skipped_gates":   [gate_ids skipped due to domain],
            "classification":  dict,       # full classification engine output
        }
    """
    nlp_data = nlp_data or {}
    ambiguity_report = ambiguity_report or []
    conflict_report = conflict_report or []
    testability_report = testability_report or []

    # Gate 0: Run classification engine if not provided
    if classification is None:
        story_text = " ".join(
            (s.get("description", "") or "") + " " + " ".join(s.get("acceptance_criteria", []) if isinstance(s.get("acceptance_criteria"), list) else [])
            for s in stories if isinstance(s, dict)
        )
        classification = classify_document_concerns(full_text or story_text, domain)

    selected_gates = set(classification.get("selected_gates", []))
    rejected_gates = set(classification.get("rejected_gates", []))

    # Also get config-based applicability for weight adjustment
    applicability = get_gate_applicability(domain)
    skipped_gates = sorted(rejected_gates)

    if skipped_gates:
        print(f"   [Gate 0] Domain '{domain}' — skipping gates: {', '.join(skipped_gates)}")
    print(f"   [Gate 0] Classification: selected={len(selected_gates)}, "
          f"rejected={len(rejected_gates)}, "
          f"concerns={classification.get('primary_domains', [])}")

    gate_results = {}

    # Gate dispatch table — each entry: (gate_id, callable)
    _gate_dispatch = [
        ("gate_1_6cs",            lambda: evaluate_6cs(stories, domain, nlp_data, ambiguity_report, conflict_report)),
        ("gate_2_regulatory",     lambda: evaluate_regulatory(stories, domain)),
        ("gate_3_moscow",         lambda: evaluate_moscow(stories)),
        ("gate_4_okr",            lambda: evaluate_okr(stories, domain)),
        ("gate_5_feasibility",    lambda: evaluate_feasibility(stories, domain)),
        ("gate_6_security",       lambda: evaluate_security(stories, domain)),
        ("gate_7_duplicate",      lambda: evaluate_duplicates(stories, nlp_data)),
        ("gate_8_test_readiness", lambda: evaluate_test_readiness(stories, testability_report)),
        ("gate_9_risk",           lambda: evaluate_risk(stories, domain)),
    ]

    for gate_id, gate_fn in _gate_dispatch:
        if not is_gate_enabled(gate_id):
            print(f"   [Gate] {gate_id} SKIPPED (disabled in config)")
            continue

        # Classification engine routing: skip rejected gates
        if gate_id in rejected_gates:
            print(f"   [Gate] {gate_id} SKIPPED (not relevant to detected concerns)")
            continue

        raw_result = gate_fn()
        normalized = _normalize_gate_result(gate_id, raw_result)
        # Tag with applicability level from config
        gate_level = applicability.get(gate_id, "optional")
        if gate_id in selected_gates:
            # Override: if classification selected it, use config level or required
            gate_level = applicability.get(gate_id, "required")
        normalized["applicability"] = gate_level
        gate_results[gate_id] = normalized

    # Compute overall weighted score (domain-aware)
    overall_score = _compute_overall_score(gate_results)

    blocking = [
        gid for gid, gr in gate_results.items()
        if not gr.get("pass", True) and gr.get("applicability") == "required"
    ]
    passed = sum(1 for gr in gate_results.values() if gr.get("pass", False))

    cfg = get_gate_config()
    overall_threshold = cfg.get("overall", {}).get("min", 90)

    # Compute per-gate status using dynamic threshold
    effective_threshold = threshold if threshold is not None else overall_threshold
    for gid, gr in gate_results.items():
        gate_threshold = cfg.get(gid, {}).get("min", effective_threshold)
        gr["status"] = compute_status(gr["score"], gate_threshold)

    # Compute overall status
    overall_status = compute_status(overall_score, effective_threshold)

    return {
        "overall_score": overall_score,
        "overall_pass": overall_score >= overall_threshold and len(blocking) == 0,
        "overall_status": overall_status,
        "gates_passed": passed,
        "gates_total": len(gate_results),
        "gate_results": gate_results,
        "blocking_gates": blocking,
        "gate_applicability": applicability,
        "skipped_gates": skipped_gates,
        "classification": classification,
    }


def _compute_overall_score(gate_results: dict) -> float:
    """Weighted average of gate scores using quality_gates.yaml weights.

    Domain-aware scoring:
    - "required" gates: full weight from config
    - "optional" gates: weight halved (informational but still counted)
    - Gates with weight=0.00 (e.g. duplicate) are pass/fail only
    - Gates marked as not applicable are excluded
    """
    weighted_sum = 0.0
    total_weight = 0.0
    thresholds = get_gate_config()

    for gate_id, result in gate_results.items():
        cfg = thresholds.get(gate_id, {})
        weight = cfg.get("weight", 0.0)
        if weight <= 0:
            continue

        # Skip inapplicable gates from weighted average
        if result.get("applicable") is False:
            continue

        # Domain routing: optional gates contribute at half weight
        gate_level = result.get("applicability", "required")
        if gate_level == "optional":
            weight = weight * 0.5

        score = result.get("score")
        if score is None:
            logger.warning("[Gate] %s returned no score — skipping from weighted average", gate_id)
            continue
        # Score already validated by _normalize_gate_result, but clamp defensively
        if not isinstance(score, (int, float)) or score < 0 or score > 100:
            logger.warning("[Gate] %s returned invalid score %s — clamping to 0-100", gate_id, score)
            score = max(0, min(100, float(score))) if isinstance(score, (int, float)) else 0

        weighted_sum += score * weight
        total_weight += weight

        # Debug logging
        logger.debug("[Gate] %s: score=%s threshold=%s pass=%s weight=%s applicability=%s",
                     result.get('gate_name', gate_id), score,
                     result.get('threshold', '?'), result.get('pass', '?'), weight, gate_level)
        print(f"   [Gate] {result.get('gate_name', gate_id)}: score={score} "
              f"threshold={result.get('threshold', '?')} "
              f"pass={result.get('pass', '?')} weight={weight} [{gate_level}]")

    if total_weight > 0:
        overall = round(weighted_sum / total_weight, 1)
    else:
        logger.warning("[Gates] No gates contributed to weighted score (total_weight=0)")
        overall = 0.0

    # Clamp overall score to valid range
    overall = max(0.0, min(100.0, overall))

    print(f"   [Gates] Overall weighted score: {overall}/100 "
          f"(weighted_sum={round(weighted_sum, 1)}, total_weight={round(total_weight, 2)})")
    return overall
