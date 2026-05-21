from __future__ import annotations

from typing import List

from security_framework.constants import CRITICALITY_WEIGHTS
from security_framework.schemas import CorrelatedRisk, Finding, SEVERITY_SCORES, Severity


def _severity_from_score(score: float) -> Severity:
    # Thresholds are env-driven via config settings; imported lazily to avoid
    # circular imports with security_framework during early boot.
    from config import settings as _s  # noqa: PLC0415
    t = _s.risk
    if score >= t.score_critical:
        return Severity.CRITICAL
    if score >= t.score_high:
        return Severity.HIGH
    if score >= t.score_medium:
        return Severity.MEDIUM
    if score >= t.score_low:
        return Severity.LOW
    return Severity.INFO


def correlate_risk(
    findings: List[Finding],
    business_criticality: str,
    internet_exposed: bool,
) -> CorrelatedRisk:
    if not findings:
        baseline = 10.0
        rationale = ["No findings returned by active agents; baseline risk retained."]
    else:
        weighted = [SEVERITY_SCORES[f.severity] * max(0.2, f.confidence) for f in findings]
        baseline = sum(weighted) / max(1, len(weighted))
        rationale = [
            f"{len(findings)} findings contributed to aggregate severity/confidence score.",
        ]

    criticality_weight = CRITICALITY_WEIGHTS.get(business_criticality.lower(), 2)
    baseline += criticality_weight * 8
    rationale.append(f"Business criticality weight applied: {criticality_weight}.")

    if internet_exposed:
        baseline += 10
        rationale.append("Internet exposure uplift applied (+10).")

    score = round(min(100.0, baseline), 2)
    severity = _severity_from_score(score)
    return CorrelatedRisk(severity=severity, score=score, rationale=rationale)
