"""
ZenseAI.QI Knowledge Service — Payments Completeness Auditor

After extraction, validates that a set of PaymentFlowChunks collectively
covers the essential lifecycle phases for a payments document.

Returns a structured audit report that is included in the upload API
response so callers know exactly what is well-covered and what is missing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Optional


# ── What a "complete" payments document should cover ─────────────────────

REQUIRED_COVERAGE_AREAS: Dict[str, str] = {
    "mandate":              "Mandate lifecycle (creation, authentication, amendment, cancellation)",
    "payment_execution":    "Payment execution (initiation, authorisation, routing, confirmation)",
    "clearing_settlement":  "Clearing & settlement (netting, finality, liquidity management)",
    "exception":            "Exception handling (returns, disputes, refusals, chargebacks)",
}

OPTIONAL_COVERAGE_AREAS: Dict[str, str] = {
    "compliance":      "Compliance & AML screening",
    "supporting_rule": "Supporting policies / rules",
}

# What each category's chunks SHOULD contain for quality
CATEGORY_QUALITY_CHECKS: Dict[str, Dict[str, str]] = {
    "mandate": {
        "actors":           "Actors identified (e.g. Creditor, Debtor, AEDO, DebiCheck Hub)",
        "state_transitions":"State transitions defined (e.g. PENDING→AUTHENTICATED)",
        "business_rules":   "Business rules extracted",
        "exceptions":       "Exception paths captured (timeout, dispute, cancellation)",
    },
    "payment_execution": {
        "input_messages":   "Input message types referenced (e.g. pacs.008, pain.001)",
        "state_transitions":"State transitions defined",
        "business_rules":   "Business rules extracted",
        "exceptions":       "Exception paths captured",
    },
    "clearing_settlement": {
        "actors":           "Participants identified (e.g. clearing house, settlement bank)",
        "business_rules":   "Netting / settlement rules extracted",
        "exceptions":       "Failure / reject paths captured",
    },
    "exception": {
        "exceptions":       "Exception types enumerated",
        "business_rules":   "Return / rejection rules",
        "state_transitions":"Recovery state path",
    },
}


@dataclass
class CategoryCoverage:
    """Per-category chunk quality assessment."""
    category: str
    label: str
    chunk_count: int
    missing_fields: List[str] = field(default_factory=list)
    quality_score: float = 1.0  # 0–1; 1 = all quality checks pass


@dataclass
class PaymentsAuditReport:
    """Full audit of a set of PaymentFlowChunks."""

    # Overall
    total_chunks: int = 0
    categories_found: List[str] = field(default_factory=list)
    missing_required_areas: List[str] = field(default_factory=list)
    missing_optional_areas: List[str] = field(default_factory=list)
    overall_completeness: float = 0.0   # 0–1

    # Per-category detail
    category_details: List[CategoryCoverage] = field(default_factory=list)

    # Human-readable summary
    summary: str = ""
    recommendations: List[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "total_chunks": self.total_chunks,
            "categories_found": self.categories_found,
            "missing_required_areas": self.missing_required_areas,
            "missing_optional_areas": self.missing_optional_areas,
            "overall_completeness": round(self.overall_completeness, 2),
            "category_details": [
                {
                    "category": c.category,
                    "label": c.label,
                    "chunk_count": c.chunk_count,
                    "missing_fields": c.missing_fields,
                    "quality_score": round(c.quality_score, 2),
                }
                for c in self.category_details
            ],
            "summary": self.summary,
            "recommendations": self.recommendations,
        }


class PaymentsCompletenessAuditor:
    """
    Validates a list of PaymentFlowChunk objects against the expected
    coverage model for a payments document.
    """

    def audit(self, chunks: list) -> PaymentsAuditReport:
        """
        Accepts a list of PaymentFlowChunk and returns an audit report.

        Parameters
        ----------
        chunks : list[PaymentFlowChunk]
            Output from PaymentsFlowExtractor.extract()
        """
        report = PaymentsAuditReport()
        report.total_chunks = len(chunks)

        if not chunks:
            report.summary = "No payment flow chunks were extracted."
            report.missing_required_areas = list(REQUIRED_COVERAGE_AREAS.values())
            report.overall_completeness = 0.0
            return report

        # Build category index
        from collections import defaultdict
        by_category: dict[str, list] = defaultdict(list)
        for chunk in chunks:
            by_category[chunk.flow_category].append(chunk)

        found_cats = set(by_category.keys())
        report.categories_found = sorted(found_cats)

        # Required area gaps
        for cat, label in REQUIRED_COVERAGE_AREAS.items():
            if cat not in found_cats:
                report.missing_required_areas.append(f"{label} ({cat})")

        # Optional area gaps
        for cat, label in OPTIONAL_COVERAGE_AREAS.items():
            if cat not in found_cats:
                report.missing_optional_areas.append(f"{label} ({cat})")

        # Per-category quality check
        for cat, cat_chunks in by_category.items():
            checks = CATEGORY_QUALITY_CHECKS.get(cat, {})
            total_checks = len(checks)
            passed = 0
            missing: List[str] = []
            for field_name, description in checks.items():
                # Does at least one chunk in this category have this field populated?
                if any(
                    bool(getattr(c, field_name, None))
                    for c in cat_chunks
                ):
                    passed += 1
                else:
                    missing.append(description)

            quality = passed / total_checks if total_checks > 0 else 1.0

            from core.payments_extractor import FLOW_CATEGORIES
            coverage = CategoryCoverage(
                category=cat,
                label=FLOW_CATEGORIES.get(cat, cat),
                chunk_count=len(cat_chunks),
                missing_fields=missing,
                quality_score=quality,
            )
            report.category_details.append(coverage)

        # Overall completeness = (required areas covered / total required) × avg quality
        required_covered = len(REQUIRED_COVERAGE_AREAS) - len(report.missing_required_areas)
        required_total = len(REQUIRED_COVERAGE_AREAS)
        area_score = required_covered / required_total

        if report.category_details:
            avg_quality = sum(c.quality_score for c in report.category_details) / len(report.category_details)
        else:
            avg_quality = 0.0

        report.overall_completeness = (area_score * 0.6) + (avg_quality * 0.4)

        # Build summary and recommendations
        report.summary = self._build_summary(report)
        report.recommendations = self._build_recommendations(report)

        return report

    # ── Helpers ────────────────────────────────────────────────────────────

    def _build_summary(self, report: PaymentsAuditReport) -> str:
        pct = int(report.overall_completeness * 100)
        found = ", ".join(report.categories_found) or "none"
        missing = len(report.missing_required_areas)
        return (
            f"Extracted {report.total_chunks} payment flow chunk(s) across "
            f"categories: {found}. "
            f"Overall completeness: {pct}%. "
            f"{missing} required coverage area(s) missing."
        )

    def _build_recommendations(self, report: PaymentsAuditReport) -> List[str]:
        recs: List[str] = []
        for area in report.missing_required_areas:
            recs.append(f"Add documentation covering: {area}.")
        for detail in report.category_details:
            for missing_field in detail.missing_fields:
                recs.append(
                    f"[{detail.label}] Enrich chunks with: {missing_field}."
                )
        return recs


# ── Singleton factory ──────────────────────────────────────────────────────

_auditor: Optional[PaymentsCompletenessAuditor] = None


def get_payments_auditor() -> PaymentsCompletenessAuditor:
    global _auditor
    if _auditor is None:
        _auditor = PaymentsCompletenessAuditor()
    return _auditor
