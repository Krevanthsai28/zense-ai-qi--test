"""
Layer 3b — Assumption Management Engine
Receives the gap report from Layer 2 and the extraction results, then:
  1. Promotes all BRD-extracted assumptions to the register with provenance
  2. Applies benchmark defaults for RED/AMBER gaps (labelled, not silent)
  3. Exposes override slots for architect review
  4. Produces the validated assumption register consumed by Layer 4+

Provenance hierarchy (as per implementation plan):
  1. User / Business Input (from BRD)     — highest priority
  2. RAG-Extracted Value (from extraction) — high
  3. SME-Confirmed Value                  — high (set via override)
  4. Benchmark Default (labelled)         — medium
  5. Architect Override                   — applied last
"""

from __future__ import annotations
import json
import os
from config.settings import OUTPUT_DIR


# ─────────────────────────────────────────────────────────────────────────────
# PROVENANCE LABELS
# ─────────────────────────────────────────────────────────────────────────────

class Provenance:
    BUSINESS_INPUT    = "BUSINESS_INPUT"      # Extracted from BRD
    RAG_EXTRACTED     = "RAG_EXTRACTED"        # From Layer 2 extraction
    SME_CONFIRMED     = "SME_CONFIRMED"        # Confirmed by subject matter expert
    BENCHMARK_DEFAULT = "BENCHMARK_DEFAULT"    # From curated benchmark library
    ARCHITECT_OVERRIDE = "ARCHITECT_OVERRIDE"  # Manually set during review


# ─────────────────────────────────────────────────────────────────────────────
# BENCHMARK LIBRARY
# Curated credit card portal defaults — used only when BRD data is missing.
# Every benchmark is labelled so the architect can see what was defaulted.
# ─────────────────────────────────────────────────────────────────────────────

BENCHMARK_LIBRARY: Dict[str, Dict] = {
    # ── Volumetrics ──────────────────────────────────────────────────────────
    "monthly_unique_visitors": {
        "assumption_id": "VOL-001",
        "category": "volumetrics",
        "name": "Monthly Unique Visitors",
        "default_value": "100,000 – 500,000",
        "unit": "visitors/month",
        "source": "Industry benchmark: mid-sized bank digital acquisition portal",
        "rationale": "Typical range for a new credit card portal pre-campaign. Adjust based on brand size.",
        "confidence": "LOW",
    },
    "daily_active_users": {
        "assumption_id": "VOL-002",
        "category": "volumetrics",
        "name": "Daily Active Users",
        "default_value": "3% – 5% of monthly visitors",
        "unit": "users/day",
        "source": "Benchmark: 1/20 to 1/30 of monthly visitors for financial services portals",
        "rationale": "Financial services portals see lower DAU:MAU ratios vs social/entertainment apps.",
        "confidence": "MEDIUM",
    },
    "peak_hour_traffic_share": {
        "assumption_id": "VOL-003",
        "category": "volumetrics",
        "name": "Peak Hour Traffic Share",
        "default_value": "10% – 15% of daily traffic in single peak hour",
        "unit": "% of daily traffic",
        "source": "Benchmark: financial services digital channels, peak 12:00–14:00 and 19:00–21:00",
        "rationale": "Lunch and evening peaks typical for retail financial applications.",
        "confidence": "MEDIUM",
    },
    "conversion_rate_browse_to_apply": {
        "assumption_id": "VOL-004",
        "category": "volumetrics",
        "name": "Browse-to-Apply Conversion Rate",
        "default_value": "2% – 8%",
        "unit": "%",
        "source": "Benchmark: credit card acquisition funnels, financial services",
        "rationale": "Wide range; adjust based on campaign targeting quality and brand trust.",
        "confidence": "LOW",
    },
    "application_completion_rate": {
        "assumption_id": "VOL-005",
        "category": "volumetrics",
        "name": "Application Completion Rate",
        "default_value": "55% – 70% of started applications",
        "unit": "%",
        "source": "Benchmark: multi-step financial application forms",
        "rationale": "Drop-off at document upload and employment details steps is common.",
        "confidence": "MEDIUM",
    },
    "campaign_uplift_multiplier": {
        "assumption_id": "VOL-006",
        "category": "volumetrics",
        "name": "Campaign Traffic Uplift Multiplier",
        "default_value": "3x – 5x normal traffic",
        "unit": "multiplier",
        "source": "Benchmark: financial services campaign launch events",
        "rationale": "Email/SMS campaign drops can spike traffic 3–5x within the first 2 hours.",
        "confidence": "MEDIUM",
    },

    # ── NFRs ─────────────────────────────────────────────────────────────────
    "page_load_time": {
        "assumption_id": "NFR-001",
        "category": "nfrs",
        "name": "Page Load Time Target",
        "default_value": "< 3 seconds",
        "unit": "seconds",
        "source": "Industry standard: Google Core Web Vitals LCP threshold",
        "rationale": "3s threshold aligns with industry abandonment research for financial portals.",
        "confidence": "HIGH",
    },
    "api_response_time": {
        "assumption_id": "NFR-002",
        "category": "nfrs",
        "name": "API Response Time Target",
        "default_value": "< 1 second (p95)",
        "unit": "seconds",
        "source": "Industry standard: REST API SLA for financial services",
        "rationale": "Sub-second p95 keeps the UI responsive during concurrent load.",
        "confidence": "HIGH",
    },
    "system_availability": {
        "assumption_id": "NFR-003",
        "category": "nfrs",
        "name": "System Availability Target",
        "default_value": "99.5%",
        "unit": "%",
        "source": "Benchmark: digital banking channels, non-core banking portal",
        "rationale": "99.5% allows ~44h downtime/year; appropriate for acquisition portal.",
        "confidence": "HIGH",
    },
    "otp_delivery_time": {
        "assumption_id": "NFR-004",
        "category": "nfrs",
        "name": "OTP Delivery SLA",
        "default_value": "< 30 seconds",
        "unit": "seconds",
        "source": "Benchmark: SMS gateway SLA for OTP delivery",
        "rationale": "Users abandon OTP step after 60s; 30s target maintains completion rate.",
        "confidence": "MEDIUM",
    },
    "document_upload_time": {
        "assumption_id": "NFR-005",
        "category": "nfrs",
        "name": "Document Upload Completion Time",
        "default_value": "< 10 seconds for files up to 5MB",
        "unit": "seconds",
        "source": "Benchmark: mobile document upload UX research",
        "rationale": "Uploads over 10s cause user anxiety and retry behaviour.",
        "confidence": "MEDIUM",
    },

    # ── Assumptions ──────────────────────────────────────────────────────────
    "session_duration": {
        "assumption_id": "ASM-001",
        "category": "assumptions",
        "name": "Average Session Duration",
        "default_value": "6 – 12 minutes",
        "unit": "minutes",
        "source": "Benchmark: financial services application sessions",
        "rationale": "Multi-step applications keep users engaged longer than browse sessions.",
        "confidence": "MEDIUM",
    },
    "concurrent_sessions_ratio": {
        "assumption_id": "ASM-002",
        "category": "assumptions",
        "name": "Concurrent Sessions Ratio",
        "default_value": "15% – 25% of hourly active users",
        "unit": "% of active users",
        "source": "Benchmark: Little's Law approximation for session overlap",
        "rationale": "Session duration × arrival rate determines concurrency; 15–25% is typical.",
        "confidence": "MEDIUM",
    },
    "retry_rate_otp": {
        "assumption_id": "ASM-003",
        "category": "assumptions",
        "name": "OTP Retry Rate",
        "default_value": "15% – 25% of OTP requests",
        "unit": "%",
        "source": "Benchmark: mobile OTP flows with SMS delivery variance",
        "rationale": "Retry load amplifies OTP transaction volume; plan for 1.25x multiplier.",
        "confidence": "MEDIUM",
    },
    "status_check_frequency": {
        "assumption_id": "ASM-004",
        "category": "assumptions",
        "name": "Status Check Frequency per Applicant",
        "default_value": "3 – 5 checks per submitted application",
        "unit": "checks/application",
        "source": "Benchmark: post-submission behaviour for financial applications",
        "rationale": "Applicants typically check twice in the first day, then once per day for 2–3 days.",
        "confidence": "LOW",
    },
    "mobile_channel_share": {
        "assumption_id": "ASM-005",
        "category": "assumptions",
        "name": "Mobile Channel Share",
        "default_value": "60% – 70% mobile, 30% – 40% desktop",
        "unit": "%",
        "source": "Benchmark: Indian financial services digital channels 2023–2024",
        "rationale": "Mobile-first behaviour dominates; desktop higher for complex form completion.",
        "confidence": "MEDIUM",
    },
}

# Which benchmark keys to apply per gap category
BENCHMARK_MAPPING: Dict[str, List[str]] = {
    "volumetrics": [
        "monthly_unique_visitors",
        "daily_active_users",
        "peak_hour_traffic_share",
        "conversion_rate_browse_to_apply",
        "application_completion_rate",
        "campaign_uplift_multiplier",
    ],
    "nfrs": [
        "page_load_time",
        "api_response_time",
        "system_availability",
        "otp_delivery_time",
        "document_upload_time",
    ],
    "assumptions": [
        "session_duration",
        "concurrent_sessions_ratio",
        "retry_rate_otp",
        "status_check_frequency",
        "mobile_channel_share",
    ],
}


# ─────────────────────────────────────────────────────────────────────────────
# ASSUMPTION RECORD BUILDER
# ─────────────────────────────────────────────────────────────────────────────

def _make_assumption(
    assumption_id: str,
    category: str,
    name: str,
    value: str,
    provenance: str,
    source: str,
    rationale: str,
    confidence: str,
    requires_review: bool = False,
    override_value: Optional[str] = None,
) -> Dict:
    effective_value = override_value if override_value else value
    effective_provenance = Provenance.ARCHITECT_OVERRIDE if override_value else provenance

    return {
        "assumption_id": assumption_id,
        "category": category,
        "name": name,
        "value": effective_value,
        "original_value": value,
        "provenance": effective_provenance,
        "source": source,
        "rationale": rationale,
        "confidence": confidence,
        "requires_review": requires_review,
        "override_value": override_value,
        "override_applied": override_value is not None,
    }


# ─────────────────────────────────────────────────────────────────────────────
# ASSUMPTION MANAGEMENT ENGINE  (public class)
# ─────────────────────────────────────────────────────────────────────────────

class AssumptionEngine:
    """
    Layer 3b: Builds the validated assumption register.

    Inputs:
        extraction_results  — structured output from Layer 2 ExtractionEngine
        gap_report          — completeness report from Layer 2 GapAnalyzer
        architect_overrides — optional dict {assumption_id: new_value}

    Output:
        assumption_register — complete, provenance-tagged register for Layer 4
    """

    def __init__(
        self,
        extraction_results: Dict,
        gap_report: Dict,
        architect_overrides: Optional[Dict[str, str]] = None,
        output_dir: str = None,
        domain: str = "generic",
    ):
        self.extraction_results = extraction_results
        self.gap_report = gap_report
        self.overrides = architect_overrides or {}
        self._output_dir = output_dir
        self._domain = domain
        self._register: List[Dict] = []
        self._id_counter: Dict[str, int] = {}

    # ── ID generation ────────────────────────────────────────────────────────

    def _next_id(self, prefix: str) -> str:
        n = self._id_counter.get(prefix, 0) + 1
        self._id_counter[prefix] = n
        return f"{prefix}-{n:03d}"

    # ── Promote BRD-extracted assumptions ────────────────────────────────────

    def _ingest_brd_assumptions(self):
        """
        Promote all assumptions, volumetrics, and NFRs extracted by Layer 2
        into the register with BUSINESS_INPUT / RAG_EXTRACTED provenance.
        """
        # Explicit assumptions from BRD
        assumption_items = (
            self.extraction_results.get("assumptions", {}).get("data", []) or []
        )
        for item in assumption_items:
            text = item.get("assumption", "")
            value = item.get("value", "")
            source = item.get("source", "BRD document")
            if not text:
                continue
            self._register.append(_make_assumption(
                assumption_id=self._next_id("BRD"),
                category="assumptions",
                name=text[:80],
                value=value or "(stated in BRD — see source)",
                provenance=Provenance.BUSINESS_INPUT,
                source=source,
                rationale="Directly stated in BRD document.",
                confidence="HIGH",
                requires_review=False,
                override_value=self.overrides.get(self._next_id("BRD")),
            ))

        # Volumetrics from BRD
        vol_items = (
            self.extraction_results.get("volumetrics", {}).get("data", []) or []
        )
        for item in vol_items:
            metric = item.get("metric", "")
            value = item.get("value", "")
            source = item.get("source", "BRD document")
            if not metric or not value:
                continue
            aid = self._next_id("VOL")
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="volumetrics",
                name=metric[:80],
                value=value,
                provenance=Provenance.RAG_EXTRACTED,
                source=f"RAG-extracted from: {source}",
                rationale="Extracted from BRD via RAG retrieval.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

        # NFRs from BRD
        nfr_items = (
            self.extraction_results.get("nfrs", {}).get("data", []) or []
        )
        for item in nfr_items:
            req = item.get("requirement", "")
            target = item.get("target", "")
            source = item.get("condition", "BRD document")
            if not req or not target:
                continue
            aid = self._next_id("NFR")
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="nfrs",
                name=req[:80],
                value=target,
                provenance=Provenance.RAG_EXTRACTED,
                source=f"RAG-extracted NFR. Condition: {source}",
                rationale="Non-functional requirement extracted from BRD.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

    # ── Apply benchmark defaults for gaps ─────────────────────────────────────

    def _apply_benchmark_defaults(self):
        """
        For every RED or AMBER gap category, inject benchmark defaults.
        Defaults are clearly labelled with BENCHMARK_DEFAULT provenance.
        """
        gap_categories = self.gap_report.get("categories", {})

        for category, gap_info in gap_categories.items():
            quality = gap_info.get("quality", "GREEN")

            if quality == "GREEN":
                continue  # BRD data is sufficient

            benchmark_keys = BENCHMARK_MAPPING.get(category, [])

            for bkey in benchmark_keys:
                bmark = BENCHMARK_LIBRARY.get(bkey)
                if not bmark:
                    continue

                aid = bmark["assumption_id"]
                # Only inject if no BRD value already covers this
                existing_names = [a["name"].lower() for a in self._register]
                if bmark["name"].lower() in existing_names:
                    continue

                requires_review = quality in ("RED", "AMBER")  # RED and AMBER need review
                # Fix 7: For RED gaps, flag explicitly as requires_brd_input so
                # workload engine and Layer 6 can distinguish hard defaults from
                # supplementary ones.
                rationale_prefix = (
                    "[RED GAP — BRD INPUT REQUIRED] " if quality == "RED"
                    else "[AMBER GAP — PARTIAL BRD DATA] "
                )

                assumption = _make_assumption(
                    assumption_id=aid,
                    category=category,
                    name=bmark["name"],
                    value=bmark["default_value"],
                    provenance=Provenance.BENCHMARK_DEFAULT,
                    source=bmark["source"],
                    rationale=(
                        f"{rationale_prefix}{bmark['rationale']} "
                        f"BRD had {'no' if quality == 'RED' else 'partial'} data for {category}."
                    ),
                    confidence=("LOW" if quality == "RED" else bmark["confidence"]),
                    requires_review=requires_review,
                    override_value=self.overrides.get(aid),
                )
                assumption["requires_brd_input"] = (quality == "RED")
                self._register.append(assumption)

    # ── Build summary ─────────────────────────────────────────────────────────

    def _build_summary(self) -> Dict:
        total = len(self._register)
        by_provenance: Dict[str, int] = {}
        by_confidence: Dict[str, int] = {}
        flagged_for_review = 0

        for a in self._register:
            prov = a["provenance"]
            conf = a["confidence"]
            by_provenance[prov] = by_provenance.get(prov, 0) + 1
            by_confidence[conf] = by_confidence.get(conf, 0) + 1
            if a["requires_review"]:
                flagged_for_review += 1

        override_count = sum(1 for a in self._register if a["override_applied"])

        return {
            "total_assumptions": total,
            "by_provenance": by_provenance,
            "by_confidence": by_confidence,
            "flagged_for_review": flagged_for_review,
            "overrides_applied": override_count,
            "register_status": (
                "READY_FOR_REVIEW" if flagged_for_review > 0
                else "COMPLETE"
            ),
            "governance_note": (
                f"{flagged_for_review} assumption(s) flagged for mandatory architect review "
                f"(RED gap defaults). "
                f"{by_provenance.get(Provenance.BENCHMARK_DEFAULT, 0)} benchmark default(s) applied. "
                f"{override_count} architect override(s) in effect."
            ),
        }

    # ── Main run ──────────────────────────────────────────────────────────────

    def run(self) -> Dict:
        """
        Build the complete assumption register.

        Returns the register dict consumed by Layer 4.
        """
        self._register = []
        self._id_counter = {}

        # Step 1: Promote BRD-extracted values (highest provenance)
        self._ingest_brd_assumptions()

        # Step 2: Fill gaps with benchmark defaults (labelled)
        self._apply_benchmark_defaults()

        # Step 3: Build register report
        register = {
            "assumptions": self._register,
            "summary": self._build_summary(),
            "gap_report_reference": self.gap_report.get("summary", {}),
        }

        return register

    def apply_override(self, assumption_id: str, new_value: str):
        """
        Apply an architect override to a specific assumption by ID.
        Can be called after run() to update the register in-place.
        """
        for assumption in self._register:
            if assumption["assumption_id"] == assumption_id:
                assumption["override_value"] = new_value
                assumption["override_applied"] = True
                assumption["value"] = new_value
                assumption["provenance"] = Provenance.ARCHITECT_OVERRIDE
                return True
        return False  # ID not found

    def get_assumptions_by_category(self, category: str) -> List[Dict]:
        """Return all assumptions for a given category."""
        return [a for a in self._register if a["category"] == category]

    def get_flagged_for_review(self) -> List[Dict]:
        """Return all assumptions requiring architect review."""
        return [a for a in self._register if a["requires_review"]]

    def save_register(self, register: Dict) -> str:
        """Save assumption register to output directory."""
        out_dir = self._output_dir or OUTPUT_DIR
        os.makedirs(out_dir, exist_ok=True)
        filepath = os.path.join(out_dir, "assumption_register.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(register, f, indent=2, ensure_ascii=False)
        return filepath

    def save_review_sheet(self) -> str:
        """
        Save a focused review sheet with only flagged assumptions.
        Used by architects during the review phase.
        """
        flagged = self.get_flagged_for_review()
        out_dir = self._output_dir or OUTPUT_DIR
        os.makedirs(out_dir, exist_ok=True)
        filepath = os.path.join(out_dir, "review_required.json")
        review_sheet = {
            "flagged_count": len(flagged),
            "instruction": (
                "Review each assumption below. "
                "Provide override_value where the benchmark default is not appropriate. "
                "Set requires_review to false once confirmed."
            ),
            "assumptions": flagged,
        }
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(review_sheet, f, indent=2, ensure_ascii=False)
        return filepath
