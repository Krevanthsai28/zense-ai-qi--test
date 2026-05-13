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
from typing import Any, Dict, List, Optional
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
# DOMAIN BENCHMARK LIBRARY
# Domain-specific defaults — applied only when BRD data is missing.
# Every entry carries BENCHMARK_DEFAULT provenance so architects can see and
# override what was defaulted.  No credit-card or any other domain values are
# silently assumed for a different domain.
#
# To add a new domain: add an entry to _DOMAIN_PROFILES below.
# ─────────────────────────────────────────────────────────────────────────────

# Per-domain numeric profiles.  Fields:
#   monthly_visitors   — "low – high" range string for monthly uniques
#   dau_pct            — daily active users as % of monthly
#   peak_hour_pct      — % of daily traffic in peak hour
#   primary_conv_rate  — primary task / workflow completion rate
#   workflow_completion — full session completion rate
#   campaign_uplift    — traffic multiplier on campaign / event
#   availability       — system availability SLA target
#   api_response_p95   — p95 API response time with unit inline
#   session_min        — session duration range in minutes
#   mobile_share       — channel split string
#   peak_hint          — plain-text description of peak timing
#   domain_label       — human-readable domain label used in rationale text
_DOMAIN_PROFILES: Dict[str, Dict] = {

    "healthcare": dict(
        monthly_visitors="10,000 – 100,000", dau_pct="5% – 8%",
        peak_hour_pct="12% – 18%", primary_conv_rate="30% – 60%",
        workflow_completion="60% – 80%", campaign_uplift="1.5x – 2.5x",
        availability="99.9%", api_response_p95="< 2 seconds (p95)",
        session_min="8 – 15", mobile_share="55% – 70% mobile, 30% – 45% desktop",
        peak_hint="morning appointment slots (08:00–10:00)",
        domain_label="patient / clinic portal",
    ),

    "financial_services": dict(
        monthly_visitors="100,000 – 500,000", dau_pct="3% – 5%",
        peak_hour_pct="10% – 15%", primary_conv_rate="2% – 8%",
        workflow_completion="55% – 70%", campaign_uplift="3x – 5x",
        availability="99.9%", api_response_p95="< 1 second (p95)",
        session_min="6 – 12", mobile_share="65% – 75% mobile, 25% – 35% desktop",
        peak_hint="lunch (12:00–14:00) and evening (19:00–21:00)",
        domain_label="fintech / card / payment portal",
    ),

    "banking_core": dict(
        monthly_visitors="500,000 – 2,000,000", dau_pct="10% – 20%",
        peak_hour_pct="8% – 12%", primary_conv_rate="60% – 80%",
        workflow_completion="70% – 90%", campaign_uplift="2x – 3x",
        availability="99.95%", api_response_p95="< 500 ms (p95)",
        session_min="3 – 8", mobile_share="70% – 80% mobile, 20% – 30% desktop",
        peak_hint="morning banking hours (09:00–11:00) and salary credit dates",
        domain_label="internet / mobile banking portal",
    ),

    "insurance": dict(
        monthly_visitors="50,000 – 200,000", dau_pct="2% – 4%",
        peak_hour_pct="10% – 15%", primary_conv_rate="1% – 5%",
        workflow_completion="40% – 65%", campaign_uplift="2x – 4x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="10 – 20", mobile_share="45% – 60% mobile, 40% – 55% desktop",
        peak_hint="renewal periods and post-campaign windows",
        domain_label="insurance portal",
    ),

    "capital_markets_trading": dict(
        monthly_visitors="5,000 – 50,000", dau_pct="40% – 70%",
        peak_hour_pct="20% – 30%", primary_conv_rate="70% – 90%",
        workflow_completion="80% – 95%", campaign_uplift="1x – 2x",
        availability="99.99%", api_response_p95="< 100 ms (p95)",
        session_min="30 – 120", mobile_share="20% – 40% mobile, 60% – 80% desktop",
        peak_hint="market open (09:15–10:00) and close (15:00–15:30)",
        domain_label="trading / capital markets platform",
    ),

    "ecommerce_retail": dict(
        monthly_visitors="500,000 – 5,000,000", dau_pct="8% – 15%",
        peak_hour_pct="10% – 18%", primary_conv_rate="2% – 4%",
        workflow_completion="50% – 70%", campaign_uplift="5x – 10x",
        availability="99.9%", api_response_p95="< 1 second (p95)",
        session_min="4 – 8", mobile_share="70% – 80% mobile, 20% – 30% desktop",
        peak_hint="evenings (18:00–22:00); extreme spikes on flash-sale events",
        domain_label="e-commerce / retail portal",
    ),

    "manufacturing_supply_chain": dict(
        monthly_visitors="1,000 – 20,000", dau_pct="30% – 60%",
        peak_hour_pct="12% – 20%", primary_conv_rate="70% – 90%",
        workflow_completion="75% – 95%", campaign_uplift="1x – 1.5x",
        availability="99.5%", api_response_p95="< 3 seconds (p95)",
        session_min="15 – 30", mobile_share="15% – 30% mobile, 70% – 85% desktop",
        peak_hint="business hours (08:00–17:00); month/quarter-end spikes",
        domain_label="manufacturing / supply chain ERP portal",
    ),

    "logistics_transportation": dict(
        monthly_visitors="10,000 – 100,000", dau_pct="15% – 30%",
        peak_hour_pct="12% – 18%", primary_conv_rate="60% – 80%",
        workflow_completion="70% – 90%", campaign_uplift="2x – 3x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="5 – 10", mobile_share="50% – 70% mobile, 30% – 50% desktop",
        peak_hint="morning dispatch windows (06:00–10:00) and afternoon deliveries",
        domain_label="logistics / TMS portal",
    ),

    "construction_real_estate": dict(
        monthly_visitors="5,000 – 50,000", dau_pct="5% – 12%",
        peak_hour_pct="10% – 15%", primary_conv_rate="5% – 15%",
        workflow_completion="40% – 65%", campaign_uplift="1.5x – 2.5x",
        availability="99.0%", api_response_p95="< 3 seconds (p95)",
        session_min="10 – 20", mobile_share="55% – 70% mobile, 30% – 45% desktop",
        peak_hint="evenings and weekends (property browsing behaviour)",
        domain_label="construction / real estate portal",
    ),

    "identity_access_management": dict(
        monthly_visitors="10,000 – 100,000", dau_pct="40% – 80%",
        peak_hour_pct="15% – 25%", primary_conv_rate="90% – 99%",
        workflow_completion="95% – 99%", campaign_uplift="1x – 1.5x",
        availability="99.99%", api_response_p95="< 500 ms (p95)",
        session_min="2 – 5", mobile_share="40% – 60% mobile, 40% – 60% desktop",
        peak_hint="business-day start (08:00–09:30) — bulk authentication at shift open",
        domain_label="IAM / SSO platform",
    ),

    "enterprise_admin_platform": dict(
        monthly_visitors="1,000 – 20,000", dau_pct="20% – 50%",
        peak_hour_pct="15% – 25%", primary_conv_rate="80% – 95%",
        workflow_completion="85% – 98%", campaign_uplift="1x – 2x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="15 – 30", mobile_share="10% – 25% mobile, 75% – 90% desktop",
        peak_hint="business hours (09:00–17:00); period-end reporting spikes",
        domain_label="enterprise admin / SaaS management platform",
    ),

    "human_resources_payroll": dict(
        monthly_visitors="5,000 – 50,000", dau_pct="10% – 25%",
        peak_hour_pct="12% – 20%", primary_conv_rate="80% – 95%",
        workflow_completion="85% – 98%", campaign_uplift="1.5x – 3x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="8 – 15", mobile_share="40% – 60% mobile, 40% – 60% desktop",
        peak_hint="payroll run dates, appraisal cycles, and leave-period peaks",
        domain_label="HRMS / payroll portal",
    ),

    "telecommunications": dict(
        monthly_visitors="500,000 – 2,000,000", dau_pct="5% – 10%",
        peak_hour_pct="10% – 15%", primary_conv_rate="10% – 25%",
        workflow_completion="50% – 75%", campaign_uplift="3x – 5x",
        availability="99.9%", api_response_p95="< 1 second (p95)",
        session_min="5 – 10", mobile_share="75% – 85% mobile, 15% – 25% desktop",
        peak_hint="evenings (19:00–22:00); recharge spikes on plan expiry dates",
        domain_label="telecom self-care / billing portal",
    ),

    "energy_utilities": dict(
        monthly_visitors="50,000 – 500,000", dau_pct="3% – 8%",
        peak_hour_pct="10% – 15%", primary_conv_rate="30% – 60%",
        workflow_completion="60% – 80%", campaign_uplift="2x – 3x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="5 – 15", mobile_share="55% – 70% mobile, 30% – 45% desktop",
        peak_hint="billing cycle dates; morning meter-reading submission windows",
        domain_label="energy / utility customer portal",
    ),

    "government_public_sector": dict(
        monthly_visitors="100,000 – 1,000,000", dau_pct="2% – 5%",
        peak_hour_pct="12% – 20%", primary_conv_rate="40% – 70%",
        workflow_completion="50% – 75%", campaign_uplift="2x – 5x",
        availability="99.5%", api_response_p95="< 3 seconds (p95)",
        session_min="8 – 15", mobile_share="60% – 75% mobile, 25% – 40% desktop",
        peak_hint="deadline-driven peaks (tax filing, scheme application cut-off)",
        domain_label="government / e-governance citizen portal",
    ),

    "education_edtech": dict(
        monthly_visitors="50,000 – 500,000", dau_pct="10% – 25%",
        peak_hour_pct="12% – 20%", primary_conv_rate="15% – 40%",
        workflow_completion="40% – 70%", campaign_uplift="3x – 6x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="20 – 45", mobile_share="65% – 75% mobile, 25% – 35% desktop",
        peak_hint="admission season peaks; exam result and assignment submission spikes",
        domain_label="education / e-learning platform",
    ),

    "generic": dict(
        monthly_visitors="50,000 – 500,000", dau_pct="3% – 8%",
        peak_hour_pct="10% – 15%", primary_conv_rate="10% – 30%",
        workflow_completion="50% – 75%", campaign_uplift="2x – 3x",
        availability="99.5%", api_response_p95="< 2 seconds (p95)",
        session_min="5 – 10", mobile_share="55% – 65% mobile, 35% – 45% desktop",
        peak_hint="standard business hours with morning and lunch peaks",
        domain_label="enterprise web portal",
    ),
}


def _build_domain_benchmarks(domain: str) -> Dict[str, Dict]:
    """Build full benchmark records for a domain from its _DOMAIN_PROFILES entry."""
    p   = _DOMAIN_PROFILES.get(domain, _DOMAIN_PROFILES["generic"])
    lbl = p["domain_label"]
    pk  = p["peak_hint"]
    return {
        "monthly_unique_visitors": {
            "assumption_id": "VOL-001", "category": "volumetrics",
            "name": "Monthly Unique Visitors",
            "default_value": p["monthly_visitors"], "unit": "visitors/month",
            "source": f"Industry benchmark: {lbl}",
            "rationale": f"Typical range for a {lbl}. Adjust based on target market size.",
            "confidence": "LOW",
        },
        "daily_active_users": {
            "assumption_id": "VOL-002", "category": "volumetrics",
            "name": "Daily Active Users",
            "default_value": p["dau_pct"], "unit": "% of monthly visitors",
            "source": f"Benchmark: {lbl} DAU:MAU ratio",
            "rationale": f"Reflects typical return visit frequency for a {lbl}.",
            "confidence": "MEDIUM",
        },
        "peak_hour_traffic_share": {
            "assumption_id": "VOL-003", "category": "volumetrics",
            "name": "Peak Hour Traffic Share",
            "default_value": f"{p['peak_hour_pct']} of daily traffic in peak hour",
            "unit": "% of daily traffic",
            "source": f"Benchmark: {lbl} hourly traffic distribution",
            "rationale": f"Peak driven by {pk}.",
            "confidence": "MEDIUM",
        },
        "conversion_rate_browse_to_apply": {
            "assumption_id": "VOL-004", "category": "volumetrics",
            "name": "Primary Flow Completion Rate",
            "default_value": p["primary_conv_rate"], "unit": "%",
            "source": f"Benchmark: {lbl} primary user funnel",
            "rationale": f"Completion rate for the primary user flow in a {lbl}.",
            "confidence": "LOW",
        },
        "application_completion_rate": {
            "assumption_id": "VOL-005", "category": "volumetrics",
            "name": "Workflow Completion Rate",
            "default_value": p["workflow_completion"], "unit": "% of started sessions",
            "source": f"Benchmark: {lbl} multi-step workflow completion",
            "rationale": f"Full journey completion rate for a {lbl}.",
            "confidence": "MEDIUM",
        },
        "campaign_uplift_multiplier": {
            "assumption_id": "VOL-006", "category": "volumetrics",
            "name": "Campaign Traffic Uplift Multiplier",
            "default_value": p["campaign_uplift"], "unit": "multiplier",
            "source": f"Benchmark: {lbl} campaign / event traffic spike",
            "rationale": f"Expected burst multiplier from marketing campaigns for a {lbl}.",
            "confidence": "MEDIUM",
        },
        "page_load_time": {
            "assumption_id": "NFR-001", "category": "nfrs",
            "name": "Page Load Time Target",
            "default_value": "< 3 seconds", "unit": "seconds",
            "source": "Industry standard: Google Core Web Vitals LCP threshold",
            "rationale": "3 s LCP threshold; universally applicable across all domains.",
            "confidence": "HIGH",
        },
        "api_response_time": {
            "assumption_id": "NFR-002", "category": "nfrs",
            "name": "API Response Time Target",
            "default_value": p["api_response_p95"], "unit": "ms/s",
            "source": f"Benchmark: {lbl} API SLA",
            "rationale": f"p95 response time appropriate for a {lbl} based on user tolerance.",
            "confidence": "HIGH",
        },
        "system_availability": {
            "assumption_id": "NFR-003", "category": "nfrs",
            "name": "System Availability Target",
            "default_value": p["availability"], "unit": "%",
            "source": f"Benchmark: {lbl} SLA",
            "rationale": f"Availability target for a {lbl} based on business criticality.",
            "confidence": "HIGH",
        },
        "otp_delivery_time": {
            "assumption_id": "NFR-004", "category": "nfrs",
            "name": "OTP / Verification Delivery SLA",
            "default_value": "< 30 seconds", "unit": "seconds",
            "source": "Benchmark: SMS / email verification SLA (domain-agnostic)",
            "rationale": "Users abandon verification after 60 s; 30 s target is safe across domains.",
            "confidence": "MEDIUM",
        },
        "document_upload_time": {
            "assumption_id": "NFR-005", "category": "nfrs",
            "name": "Document Upload Completion Time",
            "default_value": "< 10 seconds for files up to 5 MB", "unit": "seconds",
            "source": "Benchmark: file upload UX research (domain-agnostic)",
            "rationale": "Uploads over 10 s cause retry behaviour across all user types.",
            "confidence": "MEDIUM",
        },
        "session_duration": {
            "assumption_id": "ASM-001", "category": "assumptions",
            "name": "Average Session Duration",
            "default_value": f"{p['session_min']} minutes", "unit": "minutes",
            "source": f"Benchmark: {lbl} session analysis",
            "rationale": f"Typical session length for a {lbl} based on workflow complexity.",
            "confidence": "MEDIUM",
        },
        "concurrent_sessions_ratio": {
            "assumption_id": "ASM-002", "category": "assumptions",
            "name": "Concurrent Sessions Ratio",
            "default_value": "15% – 25% of hourly active users", "unit": "% of active users",
            "source": "Benchmark: Little's Law approximation for session overlap",
            "rationale": "Session duration × arrival rate determines concurrency.",
            "confidence": "MEDIUM",
        },
        "retry_rate_otp": {
            "assumption_id": "ASM-003", "category": "assumptions",
            "name": "Retry Rate",
            "default_value": "10% – 20% of initial requests", "unit": "%",
            "source": f"Benchmark: {lbl} transactional retry patterns",
            "rationale": "Retry load amplifies transaction volume; plan for 1.2x multiplier.",
            "confidence": "MEDIUM",
        },
        "status_check_frequency": {
            "assumption_id": "ASM-004", "category": "assumptions",
            "name": "Repeat Engagement Frequency",
            "default_value": "2 – 4 return visits per active task", "unit": "visits/task",
            "source": f"Benchmark: {lbl} post-action return behaviour",
            "rationale": "Users return to check status / progress after initiating a workflow.",
            "confidence": "LOW",
        },
        "mobile_channel_share": {
            "assumption_id": "ASM-005", "category": "assumptions",
            "name": "Mobile Channel Share",
            "default_value": p["mobile_share"], "unit": "%",
            "source": f"Benchmark: {lbl} device distribution",
            "rationale": f"Channel split for a {lbl} based on typical user demographics.",
            "confidence": "MEDIUM",
        },
    }


def _get_domain_benchmarks(domain: str) -> Dict[str, Dict]:
    """Return benchmark records for *domain*.  Falls back to 'generic'."""
    resolved = domain if domain in _DOMAIN_PROFILES else "generic"
    if resolved != domain:
        print(f"[ASSUMPTION ENGINE] Unknown domain '{domain}' — using 'generic' benchmarks")
    return _build_domain_benchmarks(resolved)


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
) -> Dict[str, Any]:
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
        output_dir: Optional[str] = None,
        domain: str = "generic",
    ):
        self.extraction_results = extraction_results
        self.gap_report = gap_report
        self.overrides = architect_overrides or {}
        self.output_dir = output_dir or OUTPUT_DIR
        self.domain = domain
        self._register: List[Dict] = []
        self._id_counter: Dict[str, int] = {}
        print(f"[ASSUMPTION ENGINE] domain='{domain}' — using domain-specific benchmark defaults")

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

        # User roles from BRD — each extracted role is BRD evidence
        role_items = (
            self.extraction_results.get("user_roles", {}).get("data", []) or []
        )
        for item in role_items:
            name = item.get("name", "")
            if not name:
                continue
            aid = self._next_id("ROLE")
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="user_roles",
                name=f"User Role: {name[:60]}",
                value=item.get("description", name)[:120],
                provenance=Provenance.RAG_EXTRACTED,
                source="RAG-extracted user role/persona from BRD",
                rationale="User role or persona explicitly identified in BRD.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

        # Journeys from BRD
        journey_items = (
            self.extraction_results.get("journeys", {}).get("data", []) or []
        )
        for item in journey_items:
            name = item.get("name", "")
            if not name:
                continue
            aid = self._next_id("JRN")
            steps = item.get("steps", [])
            value = f"{len(steps)} steps" if steps else item.get("entry_point", name)[:80]
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="journeys",
                name=f"Journey: {name[:60]}",
                value=value,
                provenance=Provenance.RAG_EXTRACTED,
                source="RAG-extracted user journey from BRD",
                rationale="User journey/workflow identified in BRD.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

        # Transactions from BRD
        tx_items = (
            self.extraction_results.get("transactions", {}).get("data", []) or []
        )
        for item in tx_items:
            name = item.get("name", "")
            if not name:
                continue
            aid = self._next_id("TXN")
            value = f"{item.get('type', 'Unknown')} — {item.get('expected_latency', 'latency not stated')}"
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="transactions",
                name=f"Transaction: {name[:60]}",
                value=value,
                provenance=Provenance.RAG_EXTRACTED,
                source="RAG-extracted business transaction from BRD",
                rationale="Business transaction identified and typed from BRD.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

        # Dependencies from BRD
        dep_items = (
            self.extraction_results.get("dependencies", {}).get("data", []) or []
        )
        for item in dep_items:
            name = item.get("name", "")
            if not name:
                continue
            aid = self._next_id("DEP")
            value = item.get("sla") or item.get("protocol") or "see purpose"
            self._register.append(_make_assumption(
                assumption_id=aid,
                category="dependencies",
                name=f"Dependency: {name[:60]}",
                value=value[:120],
                provenance=Provenance.RAG_EXTRACTED,
                source="RAG-extracted external dependency from BRD",
                rationale="External system dependency stated in BRD.",
                confidence="MEDIUM",
                requires_review=False,
                override_value=self.overrides.get(aid),
            ))

    # ── Apply benchmark defaults for gaps ─────────────────────────────────────

    def _apply_benchmark_defaults(self):
        """
        For every RED or AMBER gap category, inject domain-specific benchmark
        defaults.  Defaults are clearly labelled with BENCHMARK_DEFAULT
        provenance so the architect can see and override them.
        """
        # Resolve domain-specific benchmarks once for this run
        domain_benchmarks = _get_domain_benchmarks(self.domain)
        gap_categories = self.gap_report.get("categories", {})

        for category, gap_info in gap_categories.items():
            quality = gap_info.get("quality", "GREEN")

            if quality == "GREEN":
                continue  # BRD data is sufficient

            benchmark_keys = BENCHMARK_MAPPING.get(category, [])

            for bkey in benchmark_keys:
                bmark = domain_benchmarks.get(bkey)  # domain-specific lookup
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

    def _build_summary(self) -> Dict[str, Any]:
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

    def run(self) -> Dict[str, Any]:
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

    def get_assumptions_by_category(self, category: str) -> List[Dict[str, Any]]:
        """Return all assumptions for a given category."""
        return [a for a in self._register if a["category"] == category]

    def get_flagged_for_review(self) -> List[Dict[str, Any]]:
        """Return all assumptions requiring architect review."""
        return [a for a in self._register if a["requires_review"]]

    def save_register(self, register: Dict[str, Any]) -> str:
        """Save assumption register to output directory."""
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "assumption_register.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(register, f, indent=2, ensure_ascii=False)
        return filepath

    def save_review_sheet(self) -> str:
        """
        Save a focused review sheet with only flagged assumptions.
        Used by architects during the review phase.
        """
        flagged = self.get_flagged_for_review()
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "review_required.json")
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
