"""Golden Checklist Evaluator — evaluates stories against baseline.ts frameworks.

Loads evaluation frameworks dynamically from <<BASELINE_FILE_PATH>> via the
baseline_adapter module. NEVER duplicates framework definitions.

Evaluates:
  - INVEST compliance (Independent, Negotiable, Valuable, Estimable, Small, Testable)
  - USQS enterprise scoring (Value, Clarity, Feasibility, Testability, Alignment)
  - CLEAR/SMART quality criteria
  - WHO/WHAT/WHY/WORTH completeness

Returns:
  {
    checklist_score: float (0–100),
    penalties: float,
    boosts: float,
    reasoning: list[str],
    invest_results: dict,
    usqs_results: dict,
    clear_smart_results: dict,
    who_what_why_results: dict,
  }

Integration:
  - Adjustment applied to overall score: max ±10 impact
  - MUST NOT override individual gate scores
  - Reasoning added to traceability output
"""

import re
import logging
from typing import Optional

from agents.baseline_adapter import (
    get_invest_criteria,
    get_clear_smart_criteria,
    get_who_what_why_criteria,
    get_usqs_criteria,
)

logger = logging.getLogger(__name__)

# Maximum absolute impact the checklist can have on the overall score
_MAX_ADJUSTMENT = 10


def evaluate_golden_checklist(stories: list, domain: str = "general") -> dict:
    """Evaluate stories against all four frameworks from baseline.ts.

    Args:
        stories: List of user story dicts with title, description, acceptance_criteria
        domain: Detected business domain

    Returns:
        Checklist evaluation result with score, penalties, boosts, and reasoning.
    """
    if not stories:
        return _empty_result()

    invest_result = _evaluate_invest(stories)
    usqs_result = _evaluate_usqs(stories)
    clear_smart_result = _evaluate_clear_smart(stories)
    who_what_why_result = _evaluate_who_what_why(stories)

    # Aggregate penalties and boosts across all frameworks
    total_penalties = (
        invest_result["penalties"]
        + usqs_result["penalties"]
        + clear_smart_result["penalties"]
        + who_what_why_result["penalties"]
    )
    total_boosts = (
        invest_result["boosts"]
        + usqs_result["boosts"]
        + clear_smart_result["boosts"]
        + who_what_why_result["boosts"]
    )

    # Aggregate reasoning
    reasoning = (
        invest_result["reasoning"]
        + usqs_result["reasoning"]
        + clear_smart_result["reasoning"]
        + who_what_why_result["reasoning"]
    )

    # Compute raw checklist score (0–100) from weighted sub-scores
    # INVEST: 30%, USQS: 30%, CLEAR+SMART: 20%, WHO/WHAT/WHY: 20%
    raw_score = (
        invest_result["score"] * 0.30
        + usqs_result["score"] * 0.30
        + clear_smart_result["score"] * 0.20
        + who_what_why_result["score"] * 0.20
    )
    checklist_score = max(0.0, min(100.0, round(raw_score, 1)))

    return {
        "checklist_score": checklist_score,
        "penalties": round(total_penalties, 2),
        "boosts": round(total_boosts, 2),
        "reasoning": reasoning,
        "invest_results": invest_result,
        "usqs_results": usqs_result,
        "clear_smart_results": clear_smart_result,
        "who_what_why_results": who_what_why_result,
        # Traceable per-dimension breakdown
        "dimensions": [
            _build_dimension_summary("INVEST", invest_result, 0.30),
            _build_dimension_summary("USQS", usqs_result, 0.30),
            _build_dimension_summary("CLEAR+SMART", clear_smart_result, 0.20),
            _build_dimension_summary("WHO/WHAT/WHY/WORTH", who_what_why_result, 0.20),
        ],
    }


def compute_checklist_adjustment(checklist_result: dict) -> float:
    """Compute the score adjustment from checklist evaluation.

    Returns a value in [-MAX_ADJUSTMENT, +MAX_ADJUSTMENT] that should be
    added to the overall quality score. This MUST NOT override gate scores.
    """
    score = checklist_result.get("checklist_score", 50.0)
    # Map 0–100 score to [-MAX_ADJUSTMENT, +MAX_ADJUSTMENT]
    # 50 = neutral (0 adjustment), 100 = +MAX, 0 = -MAX
    adjustment = ((score - 50.0) / 50.0) * _MAX_ADJUSTMENT
    return max(-_MAX_ADJUSTMENT, min(_MAX_ADJUSTMENT, round(adjustment, 2)))


# ── INVEST Evaluation ────────────────────────────────────────────

def _evaluate_invest(stories: list) -> dict:
    """Evaluate INVEST compliance for all stories."""
    criteria = get_invest_criteria()  # From baseline.ts
    n_stories = max(len(stories), 1)
    penalties = 0.0
    boosts = 0.0
    reasoning = []
    per_story = []

    _as_a_re = re.compile(r'(?i)\bas\s+a\b.*\bi\s+want\b')
    _gwt_re = re.compile(r'(?i)\bgiven\b.*\bwhen\b.*\bthen\b')
    _so_that_re = re.compile(r'(?i)\bso\s+that\b')
    _vague_words = {
        "quickly", "easily", "various", "appropriate", "relevant",
        "significant", "reasonable", "adequate", "properly", "efficiently",
        "effectively", "seamlessly", "robust", "optimal", "flexible",
        "scalable", "user-friendly", "intuitive", "simple", "fast",
    }

    for story in stories:
        if not isinstance(story, dict):
            continue
        sid = story.get("story_id", "?")
        desc = (story.get("description", "") or "").lower()
        title = (story.get("title", "") or "").lower()
        acs = story.get("acceptance_criteria", [])
        text = f"{title} {desc} " + " ".join(str(a) for a in (acs if isinstance(acs, list) else []))

        story_result = {}
        story_issues = []

        # Independent: no explicit cross-references to other stories
        has_cross_ref = bool(re.search(r'(?i)(depends on|requires|after|before)\s+(US-|story)', text))
        story_result["Independent"] = not has_cross_ref
        if has_cross_ref:
            penalties += 1.5
            story_issues.append("Story has cross-dependencies (not Independent)")

        # Negotiable: description allows for discussion (not overly prescriptive)
        overly_prescriptive = bool(re.search(r'(?i)(must use|shall implement|required to use)\s+\w+\s+(library|framework|api)', text))
        story_result["Negotiable"] = not overly_prescriptive
        if overly_prescriptive:
            penalties += 1.0
            story_issues.append("Story is overly prescriptive (not Negotiable)")

        # Valuable: has clear business value (So that / benefit clause)
        has_value = bool(_so_that_re.search(desc))
        story_result["Valuable"] = has_value
        if has_value:
            boosts += 1.0
        else:
            penalties += 2.0
            story_issues.append("Missing 'So that' clause (no clear Value)")

        # Estimable: specific enough to estimate (no vague terms, has ACs)
        vague_count = sum(1 for w in _vague_words if w in text)
        has_acs = isinstance(acs, list) and len(acs) > 0
        estimable = vague_count <= 1 and has_acs
        story_result["Estimable"] = estimable
        if not estimable:
            penalties += 1.5
            if vague_count > 1:
                story_issues.append(f"Contains {vague_count} vague terms (not Estimable)")
            if not has_acs:
                story_issues.append("No acceptance criteria (not Estimable)")
        elif vague_count == 0 and has_acs:
            boosts += 0.5

        # Small: not too long (description < 500 chars, title < 100 chars)
        desc_len = len(story.get("description", "") or "")
        small = desc_len <= 500
        story_result["Small"] = small
        if not small:
            penalties += 1.0
            story_issues.append(f"Description too long ({desc_len} chars, max 500)")

        # Testable: has Given/When/Then ACs
        gwt_count = sum(1 for ac in (acs if isinstance(acs, list) else []) if _gwt_re.search(str(ac)))
        testable = gwt_count > 0
        story_result["Testable"] = testable
        if testable:
            boosts += 1.0
        else:
            penalties += 2.0
            story_issues.append("No Given/When/Then acceptance criteria (not Testable)")

        passed = sum(1 for v in story_result.values() if v)
        per_story.append({
            "story_id": sid,
            "criteria": story_result,
            "passed": passed,
            "total": len(criteria),
            "issues": story_issues,
        })

        if story_issues:
            reasoning.append(f"[INVEST] {sid}: {'; '.join(story_issues)}")
        elif passed == len(criteria):
            reasoning.append(f"[INVEST] {sid}: Full INVEST compliance")

    # Score = (total criteria passed / total possible) * 100
    total_passed = sum(ps["passed"] for ps in per_story)
    total_possible = sum(ps["total"] for ps in per_story) or 1
    score = round((total_passed / total_possible) * 100, 1)

    return {
        "score": score,
        "penalties": penalties,
        "boosts": boosts,
        "reasoning": reasoning,
        "per_story": per_story,
    }


# ── USQS Enterprise Evaluation ──────────────────────────────────

def _evaluate_usqs(stories: list) -> dict:
    """Evaluate USQS enterprise scoring (Value, Clarity, Feasibility, Testability, Alignment)."""
    usqs = get_usqs_criteria()  # From baseline.ts
    criteria_names = usqs["criteria"]
    max_per = usqs["max_score_per_criterion"]
    n_stories = max(len(stories), 1)

    penalties = 0.0
    boosts = 0.0
    reasoning = []
    per_story = []

    _so_that_re = re.compile(r'(?i)\bso\s+that\b')
    _as_a_re = re.compile(r'(?i)\bas\s+a\b.*\bi\s+want\b')
    _gwt_re = re.compile(r'(?i)\bgiven\b.*\bwhen\b.*\bthen\b')
    _measure_re = re.compile(r'\d+\s*(?:second|minute|hour|ms|%|percent|day|mb|gb|request)')

    for story in stories:
        if not isinstance(story, dict):
            continue
        sid = story.get("story_id", "?")
        desc = (story.get("description", "") or "")
        acs = story.get("acceptance_criteria", [])
        text = f"{desc} " + " ".join(str(a) for a in (acs if isinstance(acs, list) else []))

        scores = {}

        # Value (0–6): business value clarity
        value = 3
        if _so_that_re.search(desc):
            value += 2
        if re.search(r'(?i)(revenue|cost|efficiency|compliance|risk|customer)', text):
            value += 1
        scores["Value"] = min(max_per, value)

        # Clarity (0–6): clear structure and language
        clarity = 3
        if _as_a_re.search(desc):
            clarity += 2
        vague = sum(1 for w in ["quickly", "easily", "various", "appropriate", "robust"]
                    if w in text.lower())
        clarity -= min(vague, 2)
        scores["Clarity"] = max(0, min(max_per, clarity))

        # Feasibility (0–6): realistic and implementable
        feasibility = 4
        if _measure_re.search(text):
            feasibility += 1
        if len(desc) < 20:
            feasibility -= 2  # Too vague to assess feasibility
        scores["Feasibility"] = max(0, min(max_per, feasibility))

        # Testability (0–6): verifiable acceptance criteria
        testability = 2
        if isinstance(acs, list) and acs:
            testability += 1
            gwt = sum(1 for ac in acs if _gwt_re.search(str(ac)))
            testability += min(gwt, 3)
        scores["Testability"] = max(0, min(max_per, testability))

        # Alignment (0–6): strategic/domain alignment
        alignment = 3
        if re.search(r'(?i)(compliance|regulation|security|privacy|audit)', text):
            alignment += 2
        elif re.search(r'(?i)(business|strategic|goal|objective|kpi)', text):
            alignment += 1
        scores["Alignment"] = max(0, min(max_per, alignment))

        total = sum(scores.values())
        label = _get_usqs_label(total, usqs["score_labels"])

        per_story.append({
            "story_id": sid,
            "scores": scores,
            "total": total,
            "max_total": usqs["total_max"],
            "label": label,
        })

        # Penalties/boosts based on label
        if label.startswith("Gold"):
            boosts += 2.0
        elif label.startswith("Red"):
            penalties += 3.0
            reasoning.append(f"[USQS] {sid}: Scored {total}/{usqs['total_max']} ({label}) — needs rewrite")
        elif label.startswith("Bronze"):
            penalties += 1.5
            reasoning.append(f"[USQS] {sid}: Scored {total}/{usqs['total_max']} ({label}) — significant work needed")

    # Aggregate: average USQS total as % of max → 0-100
    avg_total = sum(ps["total"] for ps in per_story) / max(len(per_story), 1)
    score = round((avg_total / usqs["total_max"]) * 100, 1)

    return {
        "score": score,
        "penalties": penalties,
        "boosts": boosts,
        "reasoning": reasoning,
        "per_story": per_story,
    }


def _get_usqs_label(total: int, labels: dict) -> str:
    """Map a USQS total score to its label using ranges from baseline.ts."""
    for range_str, label in labels.items():
        parts = range_str.split("-")
        if len(parts) == 2:
            try:
                low, high = int(parts[0]), int(parts[1])
                if low <= total <= high:
                    return label
            except ValueError:
                continue
    return "Unclassified"


# ── CLEAR+SMART Evaluation ──────────────────────────────────────

def _evaluate_clear_smart(stories: list) -> dict:
    """Evaluate CLEAR+SMART quality criteria."""
    criteria = get_clear_smart_criteria()  # From baseline.ts
    penalties = 0.0
    boosts = 0.0
    reasoning = []
    per_story = []

    for story in stories:
        if not isinstance(story, dict):
            continue
        sid = story.get("story_id", "?")
        desc = (story.get("description", "") or "")
        acs = story.get("acceptance_criteria", [])

        results = {}

        # Concise: description <= 300 chars
        concise = len(desc) <= 300
        results["Concise"] = concise
        if not concise:
            penalties += 0.5

        # Language: clear, no jargon or ambiguity
        jargon = sum(1 for w in ["leverage", "synergy", "paradigm", "holistic", "streamline"]
                     if w in desc.lower())
        good_language = jargon == 0
        results["Language"] = good_language
        if not good_language:
            penalties += 0.5
            reasoning.append(f"[CLEAR+SMART] {sid}: Contains business jargon ({jargon} terms)")

        # Estimable: has enough detail for estimation
        has_specifics = bool(re.search(r'\d+|specific|defined|identified', desc.lower()))
        results["Estimable"] = has_specifics
        if has_specifics:
            boosts += 0.5

        # Achievable: realistic scope (not too broad)
        has_scope_words = bool(re.search(r'(?i)(all|every|everything|entire|complete system)', desc))
        achievable = not has_scope_words
        results["Achievable"] = achievable
        if not achievable:
            penalties += 1.0
            reasoning.append(f"[CLEAR+SMART] {sid}: Scope too broad (not Achievable)")

        # Relevant: connects to business need
        has_business_link = bool(re.search(r'(?i)(so that|in order to|to enable|to ensure|to reduce|to improve)', desc))
        results["Relevant"] = has_business_link
        if has_business_link:
            boosts += 0.5

        passed = sum(1 for v in results.values() if v)
        per_story.append({
            "story_id": sid,
            "criteria": results,
            "passed": passed,
            "total": len(criteria),
        })

    total_passed = sum(ps["passed"] for ps in per_story)
    total_possible = sum(ps["total"] for ps in per_story) or 1
    score = round((total_passed / total_possible) * 100, 1)

    return {
        "score": score,
        "penalties": penalties,
        "boosts": boosts,
        "reasoning": reasoning,
        "per_story": per_story,
    }


# ── WHO/WHAT/WHY/WORTH Evaluation ───────────────────────────────

def _evaluate_who_what_why(stories: list) -> dict:
    """Evaluate WHO/WHAT/WHY/WORTH completeness."""
    criteria = get_who_what_why_criteria()  # From baseline.ts
    penalties = 0.0
    boosts = 0.0
    reasoning = []
    per_story = []

    _role_re = re.compile(r'(?i)\bas\s+a[n]?\s+(\w[\w\s]*\w)')
    _want_re = re.compile(r'(?i)\bi\s+want\s+(.*?)(?:,|\.|so\s+that|$)')
    _so_that_re = re.compile(r'(?i)\bso\s+that\s+(.*?)(?:\.|$)')

    for story in stories:
        if not isinstance(story, dict):
            continue
        sid = story.get("story_id", "?")
        desc = (story.get("description", "") or "")
        acs = story.get("acceptance_criteria", [])

        results = {}
        issues = []

        # WHO: clear persona / role
        role_match = _role_re.search(desc)
        has_who = role_match is not None
        results["WHO"] = has_who
        if has_who:
            role = role_match.group(1).strip()
            if role.lower() in ("user", "person", "someone"):
                penalties += 0.5
                issues.append(f"WHO is too generic: '{role}'")
            else:
                boosts += 0.5
        else:
            penalties += 1.5
            issues.append("Missing WHO (no clear persona/role)")

        # WHAT: specific functionality
        want_match = _want_re.search(desc)
        has_what = want_match is not None
        results["WHAT"] = has_what
        if has_what:
            boosts += 0.5
        else:
            penalties += 1.5
            issues.append("Missing WHAT (no specific functionality)")

        # WHY: business justification
        why_match = _so_that_re.search(desc)
        has_why = why_match is not None
        results["WHY"] = has_why
        if has_why:
            boosts += 0.5
        else:
            penalties += 1.0
            issues.append("Missing WHY (no business justification)")

        # WORTH: value proposition (quantifiable benefit)
        text = f"{desc} " + " ".join(str(a) for a in (acs if isinstance(acs, list) else []))
        has_worth = bool(re.search(
            r'(?i)(reduc|increas|improv|sav|prevent|enabl|ensur|minimiz|maximiz|eliminat)',
            text
        ))
        results["WORTH"] = has_worth
        if has_worth:
            boosts += 0.5
        else:
            penalties += 0.5
            issues.append("Missing WORTH (no clear value proposition)")

        passed = sum(1 for v in results.values() if v)
        per_story.append({
            "story_id": sid,
            "criteria": results,
            "passed": passed,
            "total": len(criteria),
            "issues": issues,
        })

        if issues:
            reasoning.append(f"[WHO/WHAT/WHY/WORTH] {sid}: {'; '.join(issues)}")
        elif passed == len(criteria):
            reasoning.append(f"[WHO/WHAT/WHY/WORTH] {sid}: All elements present")

    total_passed = sum(ps["passed"] for ps in per_story)
    total_possible = sum(ps["total"] for ps in per_story) or 1
    score = round((total_passed / total_possible) * 100, 1)

    return {
        "score": score,
        "penalties": penalties,
        "boosts": boosts,
        "reasoning": reasoning,
        "per_story": per_story,
    }


# ── Empty result ─────────────────────────────────────────────────

def _build_dimension_summary(dimension_name: str, result: dict, weight: float) -> dict:
    """Build a traceable per-dimension summary with rule-level breakdown.

    Returns:
        {
            "dimension": str,
            "score": float,
            "weight": float,
            "weighted_score": float,
            "penalties": float,
            "boosts": float,
            "rules": [
                {"rule": str, "status": "pass"|"fail", "evidence": str, "impact": float}
            ],
            "per_story": [...]
        }
    """
    score = result.get("score", 0.0)
    rules = []

    per_story = result.get("per_story", [])
    if per_story:
        # Aggregate rule-level pass/fail across all stories
        criteria_keys = set()
        for ps in per_story:
            criteria = ps.get("criteria", ps.get("scores", {}))
            criteria_keys.update(criteria.keys())

        for rule in sorted(criteria_keys):
            passed_count = 0
            total_count = 0
            for ps in per_story:
                criteria = ps.get("criteria", ps.get("scores", {}))
                if rule in criteria:
                    total_count += 1
                    val = criteria[rule]
                    if isinstance(val, bool):
                        if val:
                            passed_count += 1
                    elif isinstance(val, (int, float)):
                        # USQS: score > threshold (>= 4 out of 6 is pass)
                        if val >= 4:
                            passed_count += 1

            status = "pass" if total_count > 0 and passed_count >= total_count * 0.7 else "fail"
            pass_rate = (passed_count / max(total_count, 1)) * 100
            rules.append({
                "rule": rule,
                "status": status,
                "evidence": f"{passed_count}/{total_count} stories pass ({pass_rate:.0f}%)",
                "impact": round(weight * (100 - pass_rate) / 100 * -10, 2) if status == "fail" else 0.0,
            })

    return {
        "dimension": dimension_name,
        "score": score,
        "weight": weight,
        "weighted_score": round(score * weight, 1),
        "penalties": result.get("penalties", 0.0),
        "boosts": result.get("boosts", 0.0),
        "rules": rules,
        "per_story": per_story,
    }


def _empty_result() -> dict:
    return {
        "checklist_score": 0.0,
        "penalties": 0.0,
        "boosts": 0.0,
        "reasoning": ["No stories to evaluate"],
        "invest_results": {"score": 0, "penalties": 0, "boosts": 0, "reasoning": [], "per_story": []},
        "usqs_results": {"score": 0, "penalties": 0, "boosts": 0, "reasoning": [], "per_story": []},
        "clear_smart_results": {"score": 0, "penalties": 0, "boosts": 0, "reasoning": [], "per_story": []},
        "who_what_why_results": {"score": 0, "penalties": 0, "boosts": 0, "reasoning": [], "per_story": []},
    }
