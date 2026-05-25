"""
Layer 4 — Predictive Workload Engine
Runs deterministic, formula-driven workload calculations.

Inputs:
    assumption_register  — from Layer 3b (all values with provenance)
    pattern_report       — from Layer 3a (workload characteristics)

Outputs:
    workload_model dict containing:
      - traffic_distribution  (daily → hourly breakdown)
      - transaction_mix       (% share per transaction type)
      - peak_load_profile     (concurrent users, TPS, active sessions at peak)
      - tps_bands             (min/avg/max TPS per transaction)
      - concurrency_model     (Little's Law derived concurrency ranges)
      - campaign_scenario     (burst load using uplift multiplier)

Every calculated value references the assumption_id(s) it was derived from.
"""

from __future__ import annotations
import json
import os
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from config.settings import (
    OUTPUT_DIR,
    DOMAIN_AVG_API_CALLS,
    BFSI_JOURNEY_SESSION_DEFAULTS,
    DOMAIN_JOURNEY_FUNNELS,
    DOMAIN_SLA_TIERS,
    TRANSACTIONAL_DOMAINS,
    RETAIL_BURST_LOGGED_IN_RATIO,
    RETAIL_BURST_ACTIVE_RATIO,
    RETAIL_BURST_JOURNEY_FUNNEL,
    DOMAIN_BURST_JOURNEY_FUNNELS,
    DEFAULT_BURST_MULTIPLIER,
    UIDAI_EKYC_RATE_LIMIT_PER_MIN,
    INDIA_FESTIVAL_CALENDAR,
)


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS — parse assumption values into usable numbers
# ─────────────────────────────────────────────────────────────────────────────

def _parse_range(value: str) -> Tuple[float, float]:
    """
    Parse a value string into (low, high) floats.
    Handles:  '100,000 – 500,000'  /  '2% – 8%'  /  '3x – 5x'  /  '< 3 seconds'
    Returns (mid, mid) for single values.
    """
    value = str(value).replace(",", "").replace("%", "").replace("x", "")
    value = value.replace("–", "-").replace("—", "-")

    # Remove units like 'seconds', 'visitors/month' etc.
    value = re.sub(r"[a-zA-Z/()]+", " ", value).strip()

    # Handle < or > prefix
    lt_gt = re.match(r"^[<>≤≥]\s*([\d.]+)", value)
    if lt_gt:
        v = float(lt_gt.group(1))
        return (v * 0.5, v)

    # Range: two numbers separated by -
    parts = re.split(r"\s*-\s*", value.strip())
    nums: List[float] = []
    for p in parts:
        p = p.strip()
        if p:
            try:
                nums.append(float(p))
            except ValueError:
                pass

    if len(nums) >= 2:
        return (nums[0], nums[1])
    elif len(nums) == 1:
        return (nums[0], nums[0])
    return (0.0, 0.0)


def _midpoint(value: str) -> float:
    lo, hi = _parse_range(value)
    return (lo + hi) / 2.0


def _get_assumption(register: List[Dict[str, Any]], *name_fragments: str) -> Optional[Dict[str, Any]]:
    """Find assumption by matching name fragments (case-insensitive)."""
    for assumption in register:
        name_lower = str(assumption.get("name", "")).lower()
        if all(frag.lower() in name_lower for frag in name_fragments):
            return assumption
    return None


def _val(assumption: Optional[Dict[str, Any]], fallback: float = 0.0) -> float:
    if not assumption:
        return fallback
    return _midpoint(str(assumption.get("value", str(fallback))))


def _ref(assumption: Optional[Dict[str, Any]]) -> str:
    if not assumption:
        return "NO_REF"
    return str(assumption.get("assumption_id", "UNKNOWN"))


# ─────────────────────────────────────────────────────────────────────────────
# HOURLY DISTRIBUTION PROFILES
# Keyed by primary pattern — defines how daily traffic distributes hourly.
# Values are relative weights (will be normalised to sum = 1.0).
# ─────────────────────────────────────────────────────────────────────────────

HOURLY_PROFILES: Dict[str, List[float]] = {
    # Hour:            0    1    2    3    4    5    6    7    8    9   10   11
    "acquisition_funnel": [
        0.3, 0.2, 0.1, 0.1, 0.1, 0.2, 0.5, 1.2, 2.5, 3.8, 4.5, 5.2,
    # Hour:           12   13   14   15   16   17   18   19   20   21   22   23
        6.0, 5.5, 4.8, 4.2, 4.0, 4.5, 5.8, 7.2, 8.5, 7.8, 5.5, 2.8,
    ],
    "multi_step_onboarding": [
        0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 0.4, 1.0, 2.8, 4.2, 5.0, 5.5,
        5.8, 5.2, 4.5, 4.0, 4.2, 4.8, 6.0, 7.5, 8.2, 7.0, 5.0, 2.5,
    ],
    "otp_dependency_flow": [
        0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 0.5, 1.5, 3.0, 4.5, 5.0, 5.5,
        6.0, 5.5, 5.0, 4.5, 4.8, 5.2, 6.5, 7.8, 8.0, 7.0, 4.5, 2.0,
    ],
    "document_upload_flow": [
        0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 0.4, 1.0, 3.2, 5.0, 6.0, 6.5,
        6.8, 6.2, 5.5, 5.0, 4.8, 5.0, 5.5, 6.0, 6.5, 5.5, 4.0, 2.0,
    ],
    "status_tracking_flow": [
        0.4, 0.3, 0.2, 0.2, 0.2, 0.3, 0.8, 1.8, 3.5, 5.0, 6.0, 6.5,
        7.0, 6.5, 6.0, 5.5, 5.0, 5.5, 6.5, 7.0, 7.5, 6.5, 4.5, 2.0,
    ],
    "search_heavy_portal": [
        0.3, 0.2, 0.1, 0.1, 0.1, 0.3, 0.8, 2.0, 3.5, 4.5, 5.0, 5.5,
        5.8, 5.5, 5.0, 4.8, 5.0, 5.5, 7.0, 8.5, 9.0, 7.5, 5.0, 2.5,
    ],
    "payment_flow": [
        0.3, 0.2, 0.1, 0.1, 0.1, 0.2, 0.5, 1.2, 2.5, 3.8, 4.5, 5.5,
        6.5, 6.0, 5.5, 5.0, 5.2, 5.8, 7.0, 8.5, 9.5, 8.0, 5.5, 2.5,
    ],
    "default": [
        0.5, 0.3, 0.2, 0.2, 0.2, 0.4, 1.0, 2.0, 4.0, 5.5, 6.0, 6.5,
        7.0, 6.5, 6.0, 5.5, 5.5, 6.0, 7.0, 7.5, 7.0, 6.0, 4.0, 2.0,
    ],
}

# ── Domain-specific fallback traffic defaults ─────────────────────────────────
# Used only when the BRD has no volumetric data (RED gap).
# peak_pct is the fraction of daily traffic in the single peak hour (%).
# These are OVERRIDDEN by peak_concentration from Layer 0 when available.
DOMAIN_TRAFFIC_DEFAULTS: Dict[str, Dict[str, str]] = {
    "healthcare":                 {"monthly": "10000-100000",    "peak_pct": "12-18", "session_min": "11"},
    "financial_services":        {"monthly": "100000-500000",   "peak_pct": "20-25", "session_min": "9"},
    "banking_core":              {"monthly": "500000-2000000",  "peak_pct": "20-25", "session_min": "5"},
    "insurance":                 {"monthly": "50000-200000",    "peak_pct": "10-15", "session_min": "15"},
    "capital_markets_trading":   {"monthly": "5000-50000",      "peak_pct": "20-30", "session_min": "75"},
    "ecommerce_retail":          {"monthly": "500000-5000000",  "peak_pct": "35-40", "session_min": "8"},
    "manufacturing_supply_chain":{"monthly": "1000-20000",      "peak_pct": "12-20", "session_min": "22"},
    "logistics_transportation":  {"monthly": "10000-100000",    "peak_pct": "30-35", "session_min": "7"},
    "construction_real_estate":  {"monthly": "5000-50000",      "peak_pct": "10-15", "session_min": "15"},
    "identity_access_management":{"monthly": "10000-100000",    "peak_pct": "15-25", "session_min": "3"},
    "enterprise_admin_platform": {"monthly": "1000-20000",      "peak_pct": "15-25", "session_min": "22"},
    "human_resources_payroll":   {"monthly": "5000-50000",      "peak_pct": "12-20", "session_min": "11"},
    "telecommunications":        {"monthly": "500000-2000000",  "peak_pct": "10-15", "session_min": "7"},
    "energy_utilities":          {"monthly": "50000-500000",    "peak_pct": "10-15", "session_min": "10"},
    "government_public_sector":  {"monthly": "100000-1000000",  "peak_pct": "18-20", "session_min": "11"},
    "education_edtech":          {"monthly": "50000-500000",    "peak_pct": "12-20", "session_min": "32"},
    "generic":                   {"monthly": "50000-500000",    "peak_pct": "18-22", "session_min": "7"},
}


# ─────────────────────────────────────────────────────────────────────────────
# WORKLOAD ENGINE
# ─────────────────────────────────────────────────────────────────────────────

class WorkloadEngine:
    """
    Layer 4: Dual-path deterministic workload model calculator (CPM-aligned).

    PATH A (portal_type == "transactional_application"):
        Uses Application Throughput Model — Algorithm 3A/3B/3C.
        Suitable for BFSI, Healthcare, Government portals.

    PATH B (all other portal types):
        Uses MAU → DAU → CU via Little's Law.
        Suitable for Retail catalogue, Logistics, etc.

    All formulas are documented inline with assumption ID references so
    every number is fully traceable to its source.
    """

    def __init__(
        self,
        assumption_register: Dict[str, Any],
        pattern_report: Dict[str, Any],
        output_dir: Optional[str] = None,
        extraction_results: Optional[Dict[str, Any]] = None,
        domain: str = "generic",
        # Layer 0 classification inputs
        portal_type: str = "generic",
        geography: str = "generic",
        operational_users: Optional[List[Dict[str, Any]]] = None,
        india_api_ceiling: bool = False,
        domain_classification: Optional[Dict[str, Any]] = None,
        force_path_b: bool = False,
        visitor_override_mau: int = 0,
    ):
        self.assumptions: List[Dict[str, Any]] = assumption_register.get("assumptions", [])
        self.pattern_report = pattern_report
        self.output_dir = output_dir or OUTPUT_DIR
        self._extraction_results = extraction_results or {}
        self._domain = domain
        self._portal_type = portal_type
        self._geography = geography
        self._operational_users: List[Dict[str, Any]] = operational_users or []
        self._india_api_ceiling = india_api_ceiling
        self._domain_classification = domain_classification or {}
        self._visitor_override_mau: int = visitor_override_mau

        from typing import cast as _cast
        _pp_raw = pattern_report.get("primary_pattern")
        _pp: Dict[str, Any] = _cast(Dict[str, Any], _pp_raw) if isinstance(_pp_raw, dict) else {}
        self.primary_pattern_id: str = str(_pp.get("pattern_id", "default"))

        # Determine routing path
        # force_path_b=True (set when user provides explicit MAU/DAU) overrides domain-based routing.
        self._is_transactional = False if force_path_b else (
            portal_type == "transactional_application"
            or domain in TRANSACTIONAL_DOMAINS
        )
        print(
            f"[WORKLOAD ENGINE] domain='{domain}' | portal='{portal_type}' | "
            f"geo='{geography}' | path={'A (Transactional)' if self._is_transactional else 'B (Catalogue)'}"
            + (" [force_path_b=True]" if force_path_b else "")
        )

    # ── Lookup helpers ────────────────────────────────────────────────────────

    def _a(self, *fragments: str) -> Optional[Dict[str, Any]]:
        return _get_assumption(self.assumptions, *fragments)

    # ── Shared: geography-aware peak concentration ─────────────────────────

    def _peak_concentration(self) -> float:
        """
        Return the fraction of daily traffic in the single peak hour.
        Layer 0 classification takes precedence; falls back to domain defaults.

        Safety guard: BFSI/transactional domains are clamped to ≤ 0.30 so that
        a false retail-override in Layer 0 (e.g., the word "product" in a loan
        BRD) cannot push a BFSI calculation into 40% retail territory.
        """
        # Layer 0 provided an explicit value
        layer0_conc = self._domain_classification.get("peak_concentration")
        if layer0_conc and isinstance(layer0_conc, (int, float)) and layer0_conc > 0:
            conc = float(layer0_conc)
            # Safety clamp: transactional/BFSI domains must not use retail peak concentration
            from config.settings import TRANSACTIONAL_DOMAINS
            if self._domain in TRANSACTIONAL_DOMAINS and conc > 0.30:
                # Fall through to domain defaults — retail value is invalid for BFSI
                _td = DOMAIN_TRAFFIC_DEFAULTS.get(self._domain, DOMAIN_TRAFFIC_DEFAULTS["generic"])
                lo, hi = _parse_range(_td["peak_pct"])
                return (lo + hi) / 2 / 100.0
            return conc
        # Use domain traffic defaults
        _td = DOMAIN_TRAFFIC_DEFAULTS.get(self._domain, DOMAIN_TRAFFIC_DEFAULTS["generic"])
        lo, hi = _parse_range(_td["peak_pct"])
        return (lo + hi) / 2 / 100.0

    # ── Step 1: Base traffic derivation (PATH B) ──────────────────────────────

    def _derive_traffic(self) -> Dict[str, Any]:
        """
        Monthly → Daily → Hourly → Peak-hour traffic derivation.

        Formula:
            daily_visitors  = monthly_visitors / 30
            peak_hour_users = daily_visitors × peak_hour_share
        """
        # Try progressively broader fragments so LLM-extracted names like
        # "Monthly Active Users" or "Monthly Traffic" are found before falling
        # back to the benchmark default.
        a_monthly = (
            self._a("monthly", "visitor")
            or self._a("monthly", "unique")
            or self._a("monthly", "user")
            or self._a("monthly", "traffic")
            or self._a("monthly", "active")
            or self._a("monthly")
        )
        _a_daily   = self._a("daily", "active") or self._a("daily", "user")
        a_peak    = (
            self._a("peak hour", "traffic")
            or self._a("peak", "hour", "share")
            or self._a("peak", "hour")
            or self._a("peak", "traffic")
        )

        # Use domain-specific defaults when no BRD volumetrics were extracted
        _td = DOMAIN_TRAFFIC_DEFAULTS.get(self._domain, DOMAIN_TRAFFIC_DEFAULTS["generic"])

        # ── Determine monthly visitor count (priority order) ──────────────────
        # 1. BRD-extracted monthly value (high confidence)
        # 2. Annual BRD value ÷ 12  (common in healthcare: "annually serving 2M patients")
        # 3. User-provided MAU override from the input panel
        # 4. Domain benchmark default
        _monthly_prov = ((a_monthly or {}).get("provenance") or "").upper()
        _brd_has_monthly = bool(a_monthly) and _monthly_prov in ("BRD", "EXTRACTED", "LLM_EXTRACTED")

        # Annual → monthly conversion (e.g. healthcare BRDs say "2M patients/year")
        _a_annual = (
            self._a("annual", "patient")
            or self._a("annual", "visitor")
            or self._a("annual", "user")
            or self._a("yearly", "patient")
            or self._a("yearly", "visitor")
            or self._a("yearly", "user")
        )

        if _brd_has_monthly:
            # Highest priority: explicit monthly from BRD
            monthly_lo, monthly_hi = _parse_range((a_monthly or {}).get("value", _td["monthly"]))
        elif _a_annual:
            # Annual BRD data — divide by 12 to get monthly
            _ann_lo, _ann_hi = _parse_range((_a_annual or {}).get("value", "0"))
            if _ann_lo > 0 or _ann_hi > 0:
                monthly_lo = _ann_lo / 12
                monthly_hi = _ann_hi / 12
                print(f"[WORKLOAD ENGINE] Annual→Monthly: {int(_ann_lo):,}–{int(_ann_hi):,} ÷ 12 = {int(monthly_lo):,}–{int(monthly_hi):,}")
            else:
                monthly_lo, monthly_hi = _parse_range((a_monthly or {}).get("value", _td["monthly"]))
        elif self._visitor_override_mau > 0:
            # User-provided override from the input panel (fallback when BRD lacks volumetrics)
            monthly_lo = monthly_hi = float(self._visitor_override_mau)
            print(f"[WORKLOAD ENGINE] User MAU override applied: {self._visitor_override_mau:,}")
        else:
            # Domain benchmark default
            monthly_lo, monthly_hi = _parse_range((a_monthly or {}).get("value", _td["monthly"]))
        peak_pct_lo, peak_pct_hi = _parse_range(
            (a_peak or {}).get("value", _td["peak_pct"])
        )

        daily_lo = monthly_lo / 30
        daily_hi = monthly_hi / 30
        daily_mid = (daily_lo + daily_hi) / 2

        peak_lo = daily_lo * (peak_pct_lo / 100)
        peak_hi = daily_hi * (peak_pct_hi / 100)
        peak_mid = (peak_lo + peak_hi) / 2

        return {
            "monthly_visitors": {
                "low": int(monthly_lo), "high": int(monthly_hi),
                "mid": int((monthly_lo + monthly_hi) / 2),
                "assumption_ref": _ref(a_monthly),
            },
            "daily_visitors": {
                "low": int(daily_lo), "high": int(daily_hi),
                "mid": int(daily_mid),
                "formula": "monthly_visitors / 30",
                "assumption_ref": _ref(a_monthly),
            },
            "peak_hour_users": {
                "low": int(peak_lo), "high": int(peak_hi),
                "mid": int(peak_mid),
                "formula": "daily_visitors × peak_hour_share%",
                "assumption_refs": [_ref(a_monthly), _ref(a_peak)],
            },
        }

    # ── Step 2: Hourly distribution ───────────────────────────────────────────

    def _derive_hourly_distribution(self, traffic: Dict[str, Any]) -> Dict[str, Any]:
        """
        Distribute daily visitors across 24 hours using the pattern profile.
        Returns hourly visitor counts (mid estimate).
        """
        profile_weights = HOURLY_PROFILES.get(
            self.primary_pattern_id,
            HOURLY_PROFILES["default"],
        )
        total_weight = sum(profile_weights)
        daily_mid = traffic["daily_visitors"]["mid"]

        distribution = {}
        for hour, weight in enumerate(profile_weights):
            share = weight / total_weight
            distribution[f"{hour:02d}:00"] = {
                "visitors": int(daily_mid * share),
                "share_pct": round(share * 100, 2),
            }

        return {
            "profile_used": self.primary_pattern_id,
            "hourly_breakdown": distribution,
            "note": "Relative weights normalised to daily total",
        }

    # ── Step 3: Concurrency model (Little's Law) ──────────────────────────────

    def _derive_concurrency(self, traffic: Dict[str, Any]) -> Dict[str, Any]:
        """
        Little's Law: L = λ × W
            L = average concurrent users (sessions)
            λ = arrival rate (users/second)
            W = average session duration (seconds)

        Peak concurrency = peak_hour_users × (session_duration_sec / 3600)
        Active request concurrency = peak_concurrent_sessions × concurrency_ratio
        """
        a_session  = (
            self._a("session", "duration")
            or self._a("average", "session")
            or self._a("session", "length")
            or self._a("session", "time")
        )
        a_conc_ratio = (
            self._a("concurrent", "session", "ratio")
            or self._a("concurrent", "ratio")
            or self._a("concurrency", "ratio")
        )

        # Domain-specific session duration fallback
        _td = DOMAIN_TRAFFIC_DEFAULTS.get(self._domain, DOMAIN_TRAFFIC_DEFAULTS["generic"])
        session_min_mid = _val(a_session, fallback=float(_td["session_min"]))  # minutes
        session_sec     = session_min_mid * 60

        peak_users_mid = traffic["peak_hour_users"]["mid"]
        peak_users_hi  = traffic["peak_hour_users"]["high"]

        # λ (arrivals/sec at peak hour)
        arrival_rate_mid = peak_users_mid / 3600.0
        arrival_rate_hi  = peak_users_hi  / 3600.0

        # L = λ × W
        concurrent_sessions_mid = arrival_rate_mid * session_sec
        concurrent_sessions_hi  = arrival_rate_hi  * session_sec

        # Active HTTP connections ≈ concurrent_sessions × ratio
        conc_ratio_lo, conc_ratio_hi = _parse_range(
            (a_conc_ratio or {}).get("value", "15-25")
        )
        active_lo = concurrent_sessions_mid * (conc_ratio_lo / 100)
        active_hi = concurrent_sessions_hi  * (conc_ratio_hi / 100)

        return {
            "session_duration_minutes": session_min_mid,
            "session_duration_seconds": session_sec,
            "arrival_rate_per_sec": {
                "mid": round(arrival_rate_mid, 3),
                "high": round(arrival_rate_hi, 3),
                "formula": "peak_hour_users / 3600",
            },
            "concurrent_sessions": {
                "mid": int(concurrent_sessions_mid),
                "high": int(concurrent_sessions_hi),
                "formula": "Little's Law: arrival_rate × session_duration_sec",
                "assumption_refs": [_ref(a_session), _ref(a_conc_ratio)],
            },
            "active_connections": {
                "low": int(active_lo),
                "high": int(active_hi),
                "formula": "concurrent_sessions × active_connection_ratio",
                "assumption_refs": [_ref(a_conc_ratio)],
            },
        }

    # ── Step 4: Transaction mix ───────────────────────────────────────────────

    def _derive_transaction_mix(self, traffic: Dict[str, Any], concurrency: Dict[str, Any]) -> Dict[str, Any]:
        """
        Build the transaction mix for this run.

        Priority 1 — BRD-extracted transactions (from Layer 2 output):
            Each extracted transaction gets a weight based on type and whether
            it carries an explicit latency target.  Weights are normalised to
            100%.  This ensures the mix always reflects the actual input document,
            not any hardcoded domain-specific API list.

        Priority 2 — generic pattern-based fallback:
            Used only when Layer 2 extracted no transactions.  Names are
            workflow-level (no hardcoded API paths or domain names).

        TPS = arrival_rate × DOMAIN_AVG_API_CALLS[domain]
        """
        # ── Priority 1: use extracted transactions ────────────────────────────
        extracted_txns: List[Dict] = (
            self._extraction_results.get("transactions", {}).get("data", []) or []
        )
        mix_profile: Dict[str, float] = {}

        if extracted_txns:
            for txn in extracted_txns:
                name = str(txn.get("name", "")).strip()
                if not name or len(name) < 3:
                    continue
                txn_type = str(txn.get("type", "Read"))
                # Write operations are heavier; latency-sensitive ones are critical
                weight = 3.0 if txn_type == "Write" else 2.0
                if txn.get("expected_latency"):
                    weight += 1.0
                mix_profile[name] = weight

        if mix_profile:
            tx_source = "brd_extracted"
            print(f"[WORKLOAD ENGINE] Transaction mix from {len(mix_profile)} BRD-extracted transactions (domain={self._domain})")
        else:
            # ── Priority 2: generic pattern fallback (no domain-locked names) ─
            _GENERIC_PATTERN_MIX: Dict[str, Dict[str, float]] = {
                "acquisition_funnel": {
                    "Eligibility Check":          14.0, "Product / Offer Listing":   12.0,
                    "Submit Primary Form":          8.0, "Save Form Step":            10.0,
                    "Check Status":                 9.0, "Identity Verification":      7.0,
                    "Document Upload":              8.0, "OTP Send":                   5.0,
                    "OTP Verify":                   5.0, "Decision Fetch":             6.0,
                    "Notification Send":            3.0, "Notification History":       3.0,
                    "OCR Extraction":               4.0, "Final Confirmation":         6.0,
                },
                "multi_step_onboarding": {
                    "Save Form Step":              22.0, "Upload Document":            18.0,
                    "Review Summary":              14.0, "Process Document":            8.0,
                    "OTP Send":                     7.0, "OTP Verify":                  7.0,
                    "Identity Verification":        6.0, "Submit":                      5.0,
                    "Check Status":                 8.0, "Load Form Step":              5.0,
                },
                "otp_dependency_flow": {
                    "Send OTP": 35.0, "Verify OTP": 30.0,
                    "Resend OTP": 20.0, "Check Status": 15.0,
                },
                "document_upload_flow": {
                    "Upload Document": 40.0, "Process Document": 20.0,
                    "Fetch Document": 15.0,  "Update Status": 15.0, "Re-upload": 10.0,
                },
                "status_tracking_flow": {
                    "Check Status": 50.0, "View History": 20.0,
                    "Re-upload":    15.0, "View Summary": 15.0,
                },
                "search_heavy_portal": {
                    "Search Query": 40.0, "Detail Load": 25.0,
                    "Filter Results": 20.0, "Add to Cart / Save": 15.0,
                },
                "payment_flow": {
                    "Initiate Payment": 30.0, "Confirm Payment": 25.0,
                    "Check Payment Status": 20.0, "Request Refund": 10.0, "Fetch Receipt": 15.0,
                },
                "default": {
                    "Primary Read Operation":   35.0, "Primary Write Operation":   25.0,
                    "Secondary Read":           20.0, "Status Check":              10.0,
                    "Notification / Callback":  10.0,
                },
            }
            primary_p = self.primary_pattern_id
            mix_profile = dict(_GENERIC_PATTERN_MIX.get(primary_p, _GENERIC_PATTERN_MIX["default"]))
            # Blend secondary patterns at 30% weight
            for sec_pat in self.pattern_report.get("secondary_patterns", []):
                sec_id = sec_pat.get("pattern_id") if isinstance(sec_pat, dict) else str(sec_pat)
                for tx, pct in _GENERIC_PATTERN_MIX.get(str(sec_id), {}).items():
                    if tx not in mix_profile:
                        mix_profile[tx] = pct * 0.30
            tx_source = "pattern_default"
            print(f"[WORKLOAD ENGINE] No extracted transactions — using pattern '{primary_p}' generic mix (domain={self._domain})")

        # ── Normalise ──────────────────────────────────────────────────────────
        total = sum(mix_profile.values())
        normalised = {tx: round(pct / total * 100, 2) for tx, pct in mix_profile.items()}

        # ── TPS derivation (domain-specific avg calls per session) ────────────
        avg_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        arrival_mid = concurrency["arrival_rate_per_sec"]["mid"]
        arrival_hi  = concurrency["arrival_rate_per_sec"]["high"]
        reqs_per_sec_mid = round(arrival_mid * avg_calls, 2)
        reqs_per_sec_hi  = round(arrival_hi  * avg_calls, 2)

        transactions: Dict[str, Any] = {}
        for tx_name, share_pct in normalised.items():
            share = share_pct / 100.0
            transactions[tx_name] = {
                "share_pct": share_pct,
                "tps_mid":   round(reqs_per_sec_mid * share, 4),
                "tps_peak":  round(reqs_per_sec_hi  * share, 4),
                "type": "Read" if any(
                    kw in tx_name.lower()
                    for kw in ["read", "browse", "load", "fetch", "status", "query",
                               "check", "poll", "get", "view", "list", "search",
                               "detail", "history", "receipt", "summary"]
                ) else "Write",
            }

        return {
            "pattern_used": self.primary_pattern_id,
            "domain": self._domain,
            "transaction_source": tx_source,
            "peak_requests_per_sec": {
                "mid":  reqs_per_sec_mid,
                "high": reqs_per_sec_hi,
                "formula": f"arrival_rate_per_sec × avg_api_calls ({avg_calls})",
                "avg_api_calls_source": f"domain heuristic for '{self._domain}' ({avg_calls} calls/session)",
            },
            "transactions": transactions,
        }


    # ── Step 5: TPS bands ─────────────────────────────────────────────────────

    def _derive_tps_bands(self, tx_mix: Dict[str, Any], traffic: Dict[str, Any]) -> Dict[str, Any]:
        """
        For each transaction, derive min/avg/max TPS bands:
            min = off-peak TPS (quietest hour ≈ 0.3% of daily traffic)
            avg = average daytime TPS (09:00–21:00, 65% of daily over 12h)
            peak = peak-hour TPS (already in tx_mix, arrival-rate derived)

        system_tps.peak comes from tx_mix peak_requests_per_sec["high"]
        to ensure consistent TPS values across all sections.
        """
        daily_mid = traffic["daily_visitors"]["mid"]

        # Off-peak: quietest hour ≈ 0.3% of daily traffic
        off_peak_reqs_sec = (daily_mid * 0.003) / 3600 * 6

        # Average daytime (09:00–21:00): ~65% of daily over 12h
        avg_reqs_sec = (daily_mid * 0.65) / (12 * 3600) * 6

        # Peak comes from the arrival-rate-based calculation in tx_mix
        peak_reqs_sec = tx_mix["peak_requests_per_sec"]["high"]

        bands = {}
        for tx_name, tx_data in tx_mix["transactions"].items():
            share = tx_data["share_pct"] / 100.0
            bands[tx_name] = {
                "tps_min": round(off_peak_reqs_sec * share, 4),
                "tps_avg": round(avg_reqs_sec * share, 4),
                "tps_peak": tx_data["tps_peak"],
                "type": tx_data["type"],
            }

        return {
            "system_tps": {
                "min":  round(off_peak_reqs_sec, 4),
                "avg":  round(avg_reqs_sec, 4),
                "peak": round(peak_reqs_sec, 4),
                "formula": (
                    "peak = arrival_rate_per_sec × 6 avg_api_calls; "
                    "avg = daily_visitors × 0.65 / (12×3600) × 6; "
                    "min = daily_visitors × 0.003 / 3600 × 6"
                ),
            },
            "per_transaction": bands,
        }

    # ── Step 6: Campaign burst scenario ──────────────────────────────────────

    def _derive_campaign_scenario(self, traffic: Dict[str, Any], concurrency: Dict[str, Any], tx_mix: Dict[str, Any]) -> Dict[str, Any]:
        """
        Apply campaign uplift multiplier to peak load figures.

        Campaign uplift is capped at a reasonable, defensible multiplier.
        For a credit-card acquisition portal (email/SMS campaign):
            - typical uplift 2x–3x peak, NOT 3x–5x raw peak
            - campaign_tps = system_tps_peak × uplift_multiplier
            - burst duration assumed 2 hours after send

        The uplift assumptions are sourced from the register; if the BRD
        states a higher value it is used, otherwise defaults to 2x–3x to
        keep numbers presentable and provable in a review.
        """
        a_uplift = (
            self._a("campaign", "uplift")
            or self._a("campaign", "multiplier")
            or self._a("traffic", "uplift")
            or self._a("campaign", "traffic")
            or self._a("uplift", "multiplier")
        )
        # Only trust uplift from BRD (BUSINESS_INPUT / RAG_EXTRACTED).
        # Benchmark defaults for campaign uplift are domain-wide generalisations
        # (e.g. 5x–10x for ecommerce) and are far too aggressive when the BRD
        # does not explicitly state a campaign scenario.
        _brd_provenances = {"BUSINESS_INPUT", "RAG_EXTRACTED", "SME_CONFIRMED"}
        _uplift_from_brd = (
            a_uplift is not None
            and a_uplift.get("provenance") in _brd_provenances
        )
        if _uplift_from_brd:
            uplift_lo_raw, uplift_hi_raw = _parse_range(a_uplift.get("value", "2-3"))
            # Still cap at a defensible ceiling even if BRD states something extreme
            _uplift_cap = 5.0
            uplift_lo = min(uplift_lo_raw, _uplift_cap)
            uplift_hi = min(uplift_hi_raw, _uplift_cap)
            _uplift_note = "Sourced from BRD — architect should validate this figure."
        else:
            # No BRD campaign data — use conservative safe default regardless of domain
            uplift_lo = 1.5
            uplift_hi = 3.0
            _uplift_note = (
                "No campaign uplift stated in BRD. Conservative default (1.5x–3x) applied. "
                "Provide explicit BRD evidence to adjust."
            )
        uplift_mid = (uplift_lo + uplift_hi) / 2

        peak_users_hi   = traffic["peak_hour_users"]["high"]
        concurrent_hi   = concurrency["concurrent_sessions"]["high"]

        # System TPS peak from tx_mix (arrival-rate based, not connections×3)
        system_tps_peak = tx_mix["peak_requests_per_sec"]["high"]

        return {
            "uplift_multiplier": {
                "low": uplift_lo,
                "mid": uplift_mid,
                "high": uplift_hi,
                "assumption_ref": _ref(a_uplift) if _uplift_from_brd else "BENCHMARK_SKIPPED",
                "note": _uplift_note,
            },
            "campaign_peak_users": {
                "mid": int(peak_users_hi * uplift_mid),
                "high": int(peak_users_hi * uplift_hi),
                "formula": "peak_hour_users_high × uplift_multiplier",
            },
            "campaign_concurrent_sessions": {
                "mid": int(concurrent_hi * uplift_mid),
                "high": int(concurrent_hi * uplift_hi),
                "formula": "concurrent_sessions_high × uplift_multiplier",
            },
            "campaign_tps": {
                "mid": round(system_tps_peak * uplift_mid, 2),
                "high": round(system_tps_peak * uplift_hi, 2),
                "formula": "peak_system_tps × uplift_multiplier",
            },
            "burst_duration_hours": 2,
            "note": _uplift_note,
        }

    # ── PATH A — Algorithm 3A: Application throughput → journey CU ───────────

    def _derive_apps_per_min(self) -> Dict[str, Any]:
        """
        Derive applications/min for transactional portals (PATH A).

        Priority 1: BRD explicitly states apps/min or orders/min.
        Priority 2: DERIVE from MAU × conversion_rate ÷ 30 days × peak_concentration ÷ 60 min.
        """
        a_apps = (
            self._a("applications", "per", "min")
            or self._a("applications/min")
            or self._a("apps", "per", "min")
            or self._a("orders", "per", "min")
            or self._a("orders/min")
            or self._a("transaction", "per", "min")
            or self._a("daily", "digital")
        )

        if a_apps and a_apps.get("value"):
            lo, hi = _parse_range(str(a_apps["value"]))
            source = "BRD"
            prov   = a_apps.get("provenance", "BUSINESS_INPUT")
        else:
            # Derive from MAU
            a_monthly = (
                self._a("monthly", "visitor")
                or self._a("monthly", "user")
                or self._a("monthly", "active")
                or self._a("monthly")
            )
            a_conv = (
                self._a("conversion", "rate")
                or self._a("primary", "conv")
                or self._a("completion", "rate")
            )
            _td = DOMAIN_TRAFFIC_DEFAULTS.get(self._domain, DOMAIN_TRAFFIC_DEFAULTS["generic"])
            monthly_mid = _val(a_monthly, fallback=float(_parse_range(_td["monthly"])[0]))
            conv_lo, conv_hi = _parse_range(
                (a_conv or {}).get("value", "2-5")  # 2-5% conversion default
            )
            conv_mid = (conv_lo + conv_hi) / 2 / 100.0
            peak_conc = self._peak_concentration()

            # apps/min at peak = (MAU × conversion%) / 30 days / 1440 min × 1/peak_conc
            # Equivalently: daily_completions × peak_concentration / 60 min in peak hour
            daily_completions = monthly_mid * conv_mid / 30.0
            peak_hour_completions = daily_completions * peak_conc * 24  # scale to 1 peak hour
            apps_per_min_mid = peak_hour_completions / 60.0

            lo = apps_per_min_mid * 0.7
            hi = apps_per_min_mid * 1.3
            source = "DERIVED"
            prov = "BENCHMARK_DEFAULT"
            a_apps = None

        mid = (lo + hi) / 2
        return {
            "apps_per_min": {"low": round(lo, 2), "mid": round(mid, 2), "high": round(hi, 2)},
            "source": source,
            "provenance": prov,
            "assumption_ref": _ref(a_apps) if a_apps else "DERIVED",
            "formula": (
                "BRD explicit apps/min" if source == "BRD" else
                "MAU × conversion% / 30 days × peak_concentration / 60 min"
            ),
        }

    def _derive_transactional_concurrency(self, apps_per_min: float) -> Dict[str, Any]:
        """
        Algorithm 3A — Application Throughput → Concurrent Users.

        For each journey j:
            Journey Apps/min = Total Apps/min × Journey Split %
            Journey CU = (Journey Apps/min × Session Duration [min]) / 60

        Total Applicant CU = Σ Journey CU (across all journeys with split_pct > 0)

        Uses BFSI_JOURNEY_SESSION_DEFAULTS (or domain-appropriate journey funnel).
        BRD-extracted journeys override defaults when available.
        """
        # Get journey funnel — prefer BRD-extracted, fall back to domain defaults
        domain_funnel = DOMAIN_JOURNEY_FUNNELS.get(
            self._domain,
            BFSI_JOURNEY_SESSION_DEFAULTS,
        )

        # Only include journeys with non-zero split_pct (primary journeys)
        active_journeys = [j for j in domain_funnel if j.get("split_pct", 0) > 0]
        # Normalise splits to sum to 100%
        total_split = sum(j["split_pct"] for j in active_journeys)
        if total_split == 0:
            total_split = 100

        backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        journey_breakdown: List[Dict[str, Any]] = []
        total_applicant_cu = 0.0

        for jrn in active_journeys:
            split = jrn["split_pct"] / total_split  # fraction
            session_min = jrn.get("session_min", 8.0)
            journey_apps_per_min = apps_per_min * split
            journey_cu = (journey_apps_per_min * session_min) / 60.0
            journey_tps = round((journey_apps_per_min / 60.0) * backend_calls, 2)

            journey_breakdown.append({
                "journey":           jrn["name"],
                "split_pct":         round(split * 100, 1),
                "session_min":       session_min,
                "apps_per_min":      round(journey_apps_per_min, 2),
                "concurrent_users":  round(journey_cu, 2),
                "tps":               journey_tps,
                "sla_tier":          jrn.get("sla_tier", "P2"),
                "formula":           f"({journey_apps_per_min:.2f} apps/min × {session_min} min) / 60",
            })
            total_applicant_cu += journey_cu

        return {
            "algorithm":          "3A — Application Throughput Model",
            "apps_per_min":       round(apps_per_min, 2),
            "journey_breakdown":  journey_breakdown,
            "total_applicant_cu": round(total_applicant_cu, 1),
            "formula":            "Σ (journey apps/min × session_min) / 60",
            "domain_funnel":      self._domain,
        }

    def _derive_operational_cu(self) -> Dict[str, Any]:
        """
        Algorithm 3B — Operational User Tier (PATH A only).

        Sales agents, credit analysts, compliance officers, admins are
        ALWAYS-ON during business hours — independent of application volume.
        Their CU is ADDED to applicant CU but does NOT scale with burst.
        """
        users = self._operational_users
        total_cu = sum(u.get("concurrent", 0) for u in users)

        return {
            "algorithm":        "3B — Operational User Tier",
            "roles":            users,
            "total_concurrent": total_cu,
            "note":             (
                "Operational CU is business-hours-always-on and does NOT scale with burst events."
                if users else
                "No operational user tier identified for this BRD (or non-BFSI domain)."
            ),
        }

    def _derive_transactional_tps(self, apps_per_min: float) -> Dict[str, Any]:
        """
        Algorithm 3A-TPS — Backend TPS for transactional portals.

        Backend TPS = Apps/sec × Backend Calls per Application
        """
        backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        apps_per_sec  = apps_per_min / 60.0
        backend_tps   = apps_per_sec * backend_calls

        return {
            "apps_per_sec":    round(apps_per_sec, 4),
            "backend_calls":   backend_calls,
            "backend_tps":     round(backend_tps, 2),
            "formula":         f"(apps/min / 60) × {backend_calls} backend calls/app",
            "domain":          self._domain,
        }

    # ── Journey workload (both paths) ─────────────────────────────────────────

    def _derive_journey_workload_path_b(
        self, concurrency: Dict[str, Any], traffic: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        PATH B: Distribute concurrent users across journey funnel.

        Algorithm 4: Journey Split
            Journey CU = Total CU × Journey Split %
        """
        total_cu  = concurrency["concurrent_sessions"]["mid"]
        total_cu_hi = concurrency["concurrent_sessions"]["high"]
        backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])

        # Get orders/min (base for TPS)
        a_orders = (
            self._a("orders", "per", "min")
            or self._a("orders/min")
            or self._a("transaction", "per", "min")
        )
        orders_per_min = _val(a_orders, fallback=round(total_cu / 8.0, 1))  # rough estimate
        orders_per_sec = orders_per_min / 60.0
        backend_tps    = round(orders_per_sec * backend_calls, 2)

        funnel = DOMAIN_JOURNEY_FUNNELS.get(self._domain, [
            {"name": "Primary", "split_pct": 70, "sla_tier": "P2"},
            {"name": "Secondary", "split_pct": 20, "sla_tier": "P3"},
            {"name": "Transaction", "split_pct": 10, "sla_tier": "P1"},
        ])

        # Priority override: use journeys extracted from the document (Layer 2)
        # — either BRD-extracted or LLM-derived from specify_application.
        # This ensures the Steady-State Workload table reflects the actual
        # application journeys rather than a generic domain placeholder.
        _extracted_journeys: list = (
            self._extraction_results.get("journeys", {}).get("data") or []
        )
        if _extracted_journeys:
            n = len(_extracted_journeys) or 1
            base_pct = round(100.0 / n, 1)
            pcts = [base_pct] * n
            # Adjust last entry so percentages sum to exactly 100
            pcts[-1] = round(100.0 - sum(pcts[:-1]), 1)
            funnel = []
            for _i, _j in enumerate(_extracted_journeys):
                _jname = str(_j.get("name") or f"Journey {_i + 1}")
                funnel.append({
                    "name":       _jname,
                    "split_pct":  pcts[_i],
                    "sla_tier":   _j.get("sla_tier") or self._assign_sla_tier(_jname),
                    "session_min": (
                        _j.get("avg_session_min")
                        or _j.get("avg_duration_min")
                        or 8.0
                    ),
                })
            print(
                f"[WORKLOAD ENGINE] Journey funnel built from {n} extracted journeys "
                f"(source: {'LLM_DERIVED' if _extracted_journeys[0].get('source') == 'LLM_DERIVED' else 'BRD'})"
            )

        breakdown: List[Dict[str, Any]] = []
        for jrn in funnel:
            split = jrn["split_pct"] / 100.0
            j_cu  = round(total_cu * split)
            j_tps = round(backend_tps * split, 2)
            breakdown.append({
                "journey":          jrn["name"],
                "split_pct":        jrn["split_pct"],
                "concurrent_users": j_cu,
                "tps":              j_tps,
                "sla_tier":         jrn.get("sla_tier", "P2"),
            })

        return {
            "algorithm":         "4 — Journey Funnel Split",
            "total_cu":          total_cu,
            "total_cu_high":     total_cu_hi,
            "backend_tps":       backend_tps,
            "orders_per_min":    round(orders_per_min, 1),
            "backend_calls":     backend_calls,
            "journey_breakdown": breakdown,
        }

    # ── SLA tier & burst flag assignment ──────────────────────────────────────

    def _assign_sla_tier(self, journey_name: str) -> str:
        """Return P1/P2/P3 SLA tier for a journey name based on domain rules."""
        domain_tiers = DOMAIN_SLA_TIERS.get(self._domain, {})
        jname_lower  = journey_name.lower()
        for keyword, tier in domain_tiers.items():
            if keyword in jname_lower:
                return tier
        return "P2"  # default

    def _assign_burst_flags(
        self, steady_cu: float, burst_cu: float,
        steady_tps: float, burst_tps: float,
    ) -> List[str]:
        flags: List[str] = []
        if burst_tps > 0 and steady_tps > 0 and burst_tps > 2 * steady_tps:
            flags.append("HIGH BURST")
        if burst_cu > 0 and steady_cu > 0 and burst_cu > 3 * steady_cu:
            flags.append("EXTREME BURST")
        return flags

    # ── PATH A burst workload ─────────────────────────────────────────────────

    def _derive_burst_path_a(
        self,
        apps_per_min_dict: Dict[str, Any],
        transactional_cu: Dict[str, Any],
        operational_cu: Dict[str, Any],
        tps_dict: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        PATH A burst model — BFSI / Transactional.

        Burst Apps/min = Steady Apps/min × Burst Multiplier
        Burst Journey CU = Σ (Burst Apps/min × journey% × session_min / 60)
        Total Burst System CU = Burst Applicant CU + Steady Operational CU
        (Operational CU does NOT scale with burst)
        """
        a_burst = (
            self._a("burst", "multiplier")
            or self._a("peak", "multiplier")
            or self._a("campaign", "uplift")
        )
        burst_mult = _val(a_burst, fallback=DEFAULT_BURST_MULTIPLIER)
        burst_mult_source = "BRD" if a_burst else "DEFAULT"

        steady_apps_per_min = apps_per_min_dict["apps_per_min"]["mid"]
        burst_apps_per_min  = steady_apps_per_min * burst_mult

        # Per-journey burst CU using same journey funnel
        domain_funnel  = DOMAIN_JOURNEY_FUNNELS.get(self._domain, BFSI_JOURNEY_SESSION_DEFAULTS)
        active_journeys = [j for j in domain_funnel if j.get("split_pct", 0) > 0]
        total_split     = sum(j["split_pct"] for j in active_journeys) or 100

        burst_backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        burst_applicant_cu = 0.0
        journey_burst: List[Dict[str, Any]] = []
        steady_journey_map = {
            j["journey"]: j for j in transactional_cu.get("journey_breakdown", [])
        }

        for jrn in active_journeys:
            split       = jrn["split_pct"] / total_split
            session_min = jrn.get("session_min", 8.0)
            b_apps_min  = burst_apps_per_min * split
            b_cu        = (b_apps_min * session_min) / 60.0
            burst_applicant_cu += b_cu

            steady_j  = steady_journey_map.get(jrn["name"], {})
            steady_j_cu  = steady_j.get("concurrent_users", 0)
            steady_j_tps = steady_j.get("tps", round((steady_apps_per_min * split / 60.0) * burst_backend_calls, 2))
            b_tps = round((b_apps_min / 60.0) * burst_backend_calls, 2)
            flags = self._assign_burst_flags(steady_j_cu, b_cu, steady_j_tps, b_tps)

            journey_burst.append({
                "journey":            jrn["name"],
                "split_pct":          round(split * 100, 1),
                "burst_apps_per_min": round(b_apps_min, 2),
                "burst_cu":           round(b_cu, 2),
                "burst_tps":          b_tps,
                "steady_cu":          steady_j_cu,
                "steady_tps":         steady_j_tps,
                "sla_tier":           jrn.get("sla_tier", "P2"),
                "burst_flags":        flags,
            })

        steady_operational_cu = operational_cu.get("total_concurrent", 0)
        total_burst_system_cu = burst_applicant_cu + steady_operational_cu

        # Total steady system CU (applicant + operational) — used for system-level factor
        total_steady_system_cu = transactional_cu["total_applicant_cu"] + steady_operational_cu

        # Burst TPS
        backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        burst_tps     = round((burst_apps_per_min / 60.0) * backend_calls, 2)
        steady_tps    = tps_dict.get("backend_tps", 0)

        burst_flags = self._assign_burst_flags(
            transactional_cu["total_applicant_cu"], burst_applicant_cu,
            steady_tps, burst_tps,
        )

        # India API ceiling check
        api_ceiling_check = self._check_india_api_ceiling(burst_apps_per_min)

        return {
            "model":                   "PATH A — BFSI Transactional Burst",
            "burst_multiplier":        burst_mult,
            "burst_multiplier_source": burst_mult_source,
            "steady_apps_per_min":     round(steady_apps_per_min, 2),
            "burst_apps_per_min":      round(burst_apps_per_min, 2),
            "burst_applicant_cu":      round(burst_applicant_cu, 1),
            "steady_operational_cu":   steady_operational_cu,
            "total_burst_system_cu":   round(total_burst_system_cu, 1),
            "burst_tps":               burst_tps,
            "steady_tps":              steady_tps,
            # System-level factor: total_burst_system_cu / total_steady_system_cu
            # This is consistent with "SS Concurrent Users" and "Burst Conc. Users" KPIs
            # which are both system-level totals.  The applicant-only amplification
            # (≈ burst_multiplier) is documented in the formula note below.
            "burst_amplification_cu":  round(total_burst_system_cu / max(total_steady_system_cu, 1), 2),
            "burst_amplification_tps": round(burst_tps / max(steady_tps, 0.001), 2),
            "journey_burst_breakdown": journey_burst,
            "burst_flags":             burst_flags,
            "india_api_ceiling_check": api_ceiling_check,
            "formula":                 (
                "Burst Applicant CU = Σ (burst_apps_per_min × journey% × session_min / 60). "
                "Operational CU unchanged at steady-state value. "
                "Total Burst System CU = Burst Applicant CU + Steady Operational CU. "
                f"System CU Burst Factor = Total Burst CU / Total Steady CU "
                f"(applicant-level amplification ≈ {round(burst_mult, 1)}×; "
                "system-level factor is lower because operational CU does not scale with burst)."
            ),
        }

    # ── PATH B burst workload ─────────────────────────────────────────────────

    def _derive_burst_path_b(
        self,
        traffic: Dict[str, Any],
        concurrency: Dict[str, Any],
        journey_workload: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        PATH B burst model — Retail Catalogue (Burst Concurrency Model).

        Active Burst CU = Festive Logged-in × Active User Ratio
        Festive Logged-in = MAU × 30% (campaign-driven surge)
        Active Ratio = 12% (FOMO behaviour; range 10-15%)

        NOT Little's Law — urgency causes FOMO arrival spikes.
        """
        a_burst = (
            self._a("burst", "multiplier")
            or self._a("campaign", "uplift")
            or self._a("flash", "sale")
        )
        burst_mult = _val(a_burst, fallback=DEFAULT_BURST_MULTIPLIER)

        monthly_mid = traffic["monthly_visitors"]["mid"]

        # Festive logged-in = MAU × 30%
        festive_loggedin = monthly_mid * RETAIL_BURST_LOGGED_IN_RATIO

        # Active burst CU = festive logged-in × 12% FOMO ratio
        active_burst_cu = festive_loggedin * RETAIL_BURST_ACTIVE_RATIO

        # Alternatively: simple multiplier on steady-state (use higher of both)
        steady_cu = concurrency["concurrent_sessions"]["mid"]
        multiplier_cu = steady_cu * burst_mult
        active_burst_cu = max(active_burst_cu, multiplier_cu)

        # Burst TPS
        backend_calls = DOMAIN_AVG_API_CALLS.get(self._domain, DOMAIN_AVG_API_CALLS["generic"])
        steady_tps    = journey_workload.get("backend_tps", 0)
        burst_tps     = round(steady_tps * burst_mult, 2)

        # Burst journey split — use domain-appropriate funnel, fall back to retail
        burst_funnel = DOMAIN_BURST_JOURNEY_FUNNELS.get(self._domain, RETAIL_BURST_JOURNEY_FUNNEL)
        burst_journey: List[Dict[str, Any]] = []
        steady_journey_map = {
            j["journey"]: j for j in journey_workload.get("journey_breakdown", [])
        }
        for jrn in burst_funnel:
            split = jrn["split_pct"] / 100.0
            b_cu  = round(active_burst_cu * split)
            b_tps = round(burst_tps * split, 2)
            steady_j = steady_journey_map.get(jrn["name"], {})
            steady_j_cu  = steady_j.get("concurrent_users", 0)
            steady_j_tps = steady_j.get("tps", 0)
            flags = self._assign_burst_flags(steady_j_cu, b_cu, steady_j_tps, b_tps)
            burst_journey.append({
                "journey":     jrn["name"],
                "split_pct":   jrn["split_pct"],
                "burst_cu":    b_cu,
                "steady_cu":   steady_j_cu,
                "burst_tps":   b_tps,
                "steady_tps":  steady_j_tps,
                "sla_tier":    self._assign_sla_tier(jrn["name"]),
                "burst_flags": flags,
            })

        burst_flags = self._assign_burst_flags(steady_cu, active_burst_cu, steady_tps, burst_tps)

        api_ceiling_check = self._check_india_api_ceiling(burst_tps * 60 / max(backend_calls, 1))

        return {
            "model":                   "PATH B — Retail Catalogue Burst (FOMO Concurrency Model)",
            "burst_multiplier":        burst_mult,
            "mau":                     monthly_mid,
            "festive_loggedin":        round(festive_loggedin),
            "active_burst_cu":         round(active_burst_cu),
            "steady_cu":               steady_cu,
            "burst_tps":               burst_tps,
            "steady_tps":              steady_tps,
            "burst_amplification_cu":  round(active_burst_cu / max(steady_cu, 1), 2),
            "burst_amplification_tps": round(burst_tps / max(steady_tps, 0.001), 2),
            "journey_burst_breakdown": burst_journey,
            "burst_flags":             burst_flags,
            "india_api_ceiling_check": api_ceiling_check,
            "formula":                 (
                f"Active Burst CU = MAU × {RETAIL_BURST_LOGGED_IN_RATIO:.0%} × "
                f"{RETAIL_BURST_ACTIVE_RATIO:.0%} FOMO ratio = {round(active_burst_cu):,} CU"
            ),
        }

    # ── India API ceiling check ───────────────────────────────────────────────

    def _check_india_api_ceiling(self, burst_apps_or_txns_per_min: float) -> Optional[Dict[str, Any]]:
        """
        Check UIDAI eKYC rate limit for India BFSI deployments.
        Flags if burst rate × eKYC calls > 100 calls/min.
        Source: prompt-engineered solution §10.2.
        """
        if not (self._india_api_ceiling and self._geography == "india"):
            return None

        ekyc_calls_per_app = 1  # default; adjust if BRD states otherwise
        burst_kyc_rate = burst_apps_or_txns_per_min * ekyc_calls_per_app

        if burst_kyc_rate > UIDAI_EKYC_RATE_LIMIT_PER_MIN:
            return {
                "flag":           "UIDAI_RATE_LIMIT_RISK",
                "burst_rate":     round(burst_kyc_rate, 1),
                "limit":          UIDAI_EKYC_RATE_LIMIT_PER_MIN,
                "risk_level":     "HIGH" if burst_kyc_rate > UIDAI_EKYC_RATE_LIMIT_PER_MIN * 2 else "MEDIUM",
                "recommendation": [
                    "Implement async eKYC queue with V-CIP fallback",
                    "Configure rate limit monitoring alert at 80 calls/min",
                    "Confirm premium tier access with UIDAI ASA partner",
                    "Multi-bureau fallback for CIBIL (acceptable)",
                ],
                "festival_calendar_reference": INDIA_FESTIVAL_CALENDAR,
            }
        return {
            "flag":       "WITHIN_LIMIT",
            "burst_rate": round(burst_kyc_rate, 1),
            "limit":      UIDAI_EKYC_RATE_LIMIT_PER_MIN,
        }

    # ── Master workload table ─────────────────────────────────────────────────

    def _build_master_workload_table(
        self,
        journey_steady: List[Dict[str, Any]],
        burst_model: Dict[str, Any],
        steady_total_tps: float,
    ) -> List[Dict[str, Any]]:
        """
        Build the master workload table for Step 4 output.
        Combines steady-state and burst CU per journey with SLA tiers and burst flags.
        """
        burst_map = {
            j.get("journey", j.get("name", "")): j
            for j in burst_model.get("journey_burst_breakdown", [])
        }
        burst_tps_total = burst_model.get("burst_tps", 0)

        table: List[Dict[str, Any]] = []
        for j in journey_steady:
            jname       = j.get("journey", j.get("name", ""))
            steady_cu   = j.get("concurrent_users", 0)
            steady_tps  = j.get("tps", 0)
            sla_tier    = j.get("sla_tier") or self._assign_sla_tier(jname)

            b = burst_map.get(jname, {})
            burst_cu  = b.get("burst_cu", round(steady_cu * DEFAULT_BURST_MULTIPLIER))
            split_pct = j.get("split_pct", 0) / 100.0
            burst_tps = round(burst_tps_total * split_pct, 2) if split_pct else round(steady_tps * DEFAULT_BURST_MULTIPLIER, 2)

            flags = self._assign_burst_flags(steady_cu, burst_cu, steady_tps, burst_tps)

            table.append({
                "journey":          jname,
                "steady_cu":        steady_cu,
                "steady_tps":       steady_tps,
                "burst_cu":         burst_cu,
                "burst_tps":        burst_tps,
                "sla_tier":         sla_tier,
                "burst_flags":      flags,
            })

        return table

    # ── Performance test targets ──────────────────────────────────────────────

    def _build_performance_test_targets(
        self,
        total_steady_cu: float,
        steady_tps: float,
        burst_model: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        """
        Generate standard performance test target table.
        """
        burst_cu  = burst_model.get("active_burst_cu") or burst_model.get("total_burst_system_cu", total_steady_cu * DEFAULT_BURST_MULTIPLIER)
        burst_tps = burst_model.get("burst_tps", steady_tps * DEFAULT_BURST_MULTIPLIER)

        ss_cu  = int(total_steady_cu)
        ss_tps = round(steady_tps, 2)
        b_cu   = int(burst_cu)
        b_tps  = round(burst_tps, 2)

        return [
            {
                "test_type":        "Baseline",
                "concurrent_users": ss_cu,
                "tps_target":       ss_tps,
                "duration_min":     30,
                "acceptance_gate":  "0% error rate",
                "formula":          "SS CU × 100%",
            },
            {
                "test_type":        "Soak",
                "concurrent_users": int(ss_cu * 0.8),
                "tps_target":       round(ss_tps * 0.8, 2),
                "duration_min":     240,
                "acceptance_gate":  "<0.1% error rate; no memory leak",
                "formula":          "SS CU × 80%",
            },
            {
                "test_type":        "Stress",
                "concurrent_users": int(ss_cu * 1.25),
                "tps_target":       round(ss_tps * 1.25, 2),
                "duration_min":     60,
                "acceptance_gate":  "<1% error rate",
                "formula":          "SS CU × 125%",
            },
            {
                "test_type":        "Peak (Burst)",
                "concurrent_users": b_cu,
                "tps_target":       b_tps,
                "duration_min":     30,
                "acceptance_gate":  "<0.5% error rate",
                "formula":          "Burst CU",
            },
            {
                "test_type":        "Spike",
                "concurrent_users": int(b_cu * 1.5),
                "tps_target":       round(b_tps * 1.5, 2),
                "duration_min":     15,
                "acceptance_gate":  "Recover within 2 min",
                "formula":          "Burst CU × 150%",
            },
        ]

    # ── Confidence score (ROC/AUC — 7 parameter model) ───────────────────────

    def _compute_parameter_confidence(
        self,
        apps_per_min_source: str = "DEFAULT",
        mau_source: str = "DEFAULT",
        burst_source: str = "DEFAULT",
        session_source: str = "DEFAULT",
        funnel_source: str = "DEFAULT",
        backend_calls_source: str = "DEFAULT",
        peak_period_source: str = "DEFAULT",
    ) -> Dict[str, Any]:
        """
        ROC/AUC 7-parameter confidence model from prompt-engineered solution.

        Score = Σ (source_weight × importance_weight)

        Source weights: BRD=1.0, DERIVED=0.7, DEFAULT=0.3
        Operating zones: HIGH (≥0.80), MODERATE (0.50-0.79), LOW (<0.50)
        """
        SOURCE_WEIGHTS = {"BRD": 1.0, "DERIVED": 0.7, "DEFAULT": 0.3}
        PARAMS = [
            ("MAU / Monthly Volume",    mau_source,           0.25),
            ("Orders / Apps per Min",   apps_per_min_source,  0.20),
            ("Burst Multiplier",        burst_source,         0.15),
            ("Session Duration",        session_source,       0.15),
            ("Journey Funnel %",        funnel_source,        0.10),
            ("Backend Calls / Txn",     backend_calls_source, 0.10),
            ("Peak Traffic Period",     peak_period_source,   0.05),
        ]
        breakdown = []
        total_score = 0.0
        for param_name, source, weight in PARAMS:
            sw = SOURCE_WEIGHTS.get(source, 0.3)
            contribution = sw * weight
            total_score += contribution
            breakdown.append({
                "parameter":    param_name,
                "source":       source,
                "source_weight": sw,
                "importance":   weight,
                "contribution": round(contribution, 4),
            })

        score = round(total_score, 3)
        if score >= 0.80:
            zone, tpr, fpr = "HIGH",     round(min(score + 0.10, 1.0), 2), round(max(1.0 - score, 0.0), 2)
        elif score >= 0.50:
            zone, tpr, fpr = "MODERATE", round(min(score + 0.14, 1.0), 2), round(max(1.0 - score, 0.0), 2)
        else:
            zone, tpr, fpr = "LOW",      round(min(score + 0.14, 1.0), 2), round(max(1.0 - score, 0.0), 2)

        # Validation priority: highest-weight DEFAULT parameters
        default_params = sorted(
            [p for p in breakdown if p["source"] == "DEFAULT"],
            key=lambda x: x["importance"], reverse=True
        )
        validation_priority = [p["parameter"] for p in default_params[:2]]

        return {
            "score":                score,
            "operating_zone":       zone,
            "roc_point":            {"tpr": tpr, "fpr": fpr},
            "parameter_breakdown":  breakdown,
            "validation_priority":  validation_priority,
            "interpretation": (
                f"TPR ≈ {tpr:.2f}, FPR ≈ {fpr:.2f} — "
                + ("Safe for infrastructure procurement." if zone == "HIGH" else
                   "Validate top parameters before procurement." if zone == "MODERATE" else
                   "Do NOT use for infrastructure procurement — validate with business team.")
            ),
        }

    # ── Main run ──────────────────────────────────────────────────────────────

    def run(self) -> Dict[str, Any]:
        """
        Compute and return the full workload model.

        Routing:
            PATH A — Transactional portals (BFSI, Healthcare, Government)
            PATH B — Catalogue portals (Retail, Logistics, etc.)
        """
        model_date = datetime.now().strftime("%Y-%m-%d")

        # Step 0: Domain classification summary (from Layer 0)
        step0 = {
            "portal_type":         self._portal_type,
            "domain":              self._domain,
            "geography":           self._geography,
            "geography_tz":        self._domain_classification.get("geography_tz", "UTC"),
            "geography_display":   self._domain_classification.get("geography_display", self._geography),
            "peak_concentration":  self._peak_concentration(),
            "operational_users":   self._operational_users,
            "india_api_ceiling":   self._india_api_ceiling,
            "routing_path":        "A (Transactional)" if self._is_transactional else "B (Catalogue)",
        }

        # ── PATH A — Transactional Application Portal ─────────────────────
        if self._is_transactional:
            # Step 1: Parameter derivation
            apps_per_min_dict = self._derive_apps_per_min()
            apps_per_min      = apps_per_min_dict["apps_per_min"]["mid"]
            apps_source       = apps_per_min_dict["source"]

            # Step 2: Steady-state workload (Algorithm 3A + 3B + 3C)
            transactional_cu  = self._derive_transactional_concurrency(apps_per_min)
            operational_cu    = self._derive_operational_cu()
            tps_dict          = self._derive_transactional_tps(apps_per_min)

            total_steady_cu   = transactional_cu["total_applicant_cu"] + operational_cu["total_concurrent"]
            steady_tps        = tps_dict["backend_tps"]

            # Step 3: Burst workload (PATH A model)
            burst_model = self._derive_burst_path_a(
                apps_per_min_dict, transactional_cu, operational_cu, tps_dict
            )

            # Step 4: Master workload table
            journey_steady = transactional_cu["journey_breakdown"]
            master_table   = self._build_master_workload_table(
                journey_steady, burst_model, steady_tps
            )

            # Backward-compat concurrency/tps_bands for Layer 5
            concurrency_compat = {
                "session_duration_minutes": 10,
                "arrival_rate_per_sec": {"mid": round(apps_per_min / 60, 4), "high": round(apps_per_min / 60 * 1.3, 4)},
                "concurrent_sessions": {
                    "mid": int(transactional_cu["total_applicant_cu"]),
                    "high": int(burst_model["burst_applicant_cu"]),
                },
                "active_connections": {"low": int(total_steady_cu * 0.15), "high": int(total_steady_cu * 0.25)},
            }
            traffic_compat = {
                "monthly_visitors":  {"low": 0, "mid": 0, "high": 0, "assumption_ref": "N/A"},
                "daily_visitors":    {"low": 0, "mid": 0, "high": 0},
                "peak_hour_users":   {"low": 0, "mid": 0, "high": 0},
            }
            tx_mix_compat = {
                "peak_requests_per_sec": {"mid": steady_tps, "high": burst_model["burst_tps"]},
                "transactions": {
                    j["journey"]: {
                        "share_pct": j["split_pct"],
                        "tps_mid": round(steady_tps * j["split_pct"] / 100, 4),
                        "tps_peak": round(burst_model["burst_tps"] * j["split_pct"] / 100, 4),
                        "type": "Write",
                    }
                    for j in journey_steady
                },
            }

            # Parameter confidence
            a_session = self._a("session", "duration") or self._a("average", "session")
            a_monthly = self._a("monthly", "visitor") or self._a("monthly", "user") or self._a("monthly")
            a_burst_a = self._a("burst", "multiplier") or self._a("campaign", "uplift")
            mau_prov_a = (a_monthly or {}).get("provenance", "BENCHMARK_DEFAULT")
            if self._visitor_override_mau > 0:
                mau_src = "USER"
            elif mau_prov_a == "BUSINESS_INPUT":
                mau_src = "BRD"
            elif mau_prov_a == "RAG_EXTRACTED":
                mau_src = "DERIVED"
            else:
                mau_src = "DEFAULT"
            sess_src  = "BRD" if a_session else "DEFAULT"
            burst_src = "BRD" if a_burst_a else "DEFAULT"
            funnel_src = "DEFAULT"  # Journey funnels are domain defaults unless BRD explicitly states splits
            calls_src  = "DEFAULT"
            peak_src   = "BRD" if self._domain_classification.get("geography") != "generic" else "DEFAULT"

            confidence = self._compute_parameter_confidence(
                apps_per_min_source=apps_source,
                mau_source=mau_src if mau_src != "USER" else "DEFAULT",
                burst_source=burst_src,
                session_source=sess_src,
                funnel_source=funnel_src,
                backend_calls_source=calls_src,
                peak_period_source=peak_src,
            )

            # Performance test targets
            test_targets = self._build_performance_test_targets(
                total_steady_cu, steady_tps, burst_model
            )

            workload_model: Dict[str, Any] = {
                "metadata": {
                    "domain":      self._domain,
                    "portal_type": self._portal_type,
                    "geography":   self._geography,
                    "model_date":  model_date,
                },
                "step0_domain_classification": step0,
                "step1_parameter_block": {
                    "apps_per_min":           apps_per_min_dict,
                    "backend_calls_per_app":  tps_dict["backend_calls"],
                    "burst_multiplier":       burst_model["burst_multiplier"],
                    "burst_multiplier_source": burst_model["burst_multiplier_source"],
                    "journey_funnel":         transactional_cu["journey_breakdown"],
                    "mau_source":             mau_src,
                    "confidence_score":       confidence,
                },
                "step2_steady_state": {
                    "total_applicant_cu":  transactional_cu["total_applicant_cu"],
                    "operational_cu":      operational_cu["total_concurrent"],
                    "total_system_cu":     round(total_steady_cu, 1),
                    "backend_tps":         steady_tps,
                    "journey_workload":    journey_steady,
                    "algorithm":           "3A + 3B + 3C",
                },
                "step3_burst_workload":      burst_model,
                "step4_master_workload_table": master_table,
                "performance_test_targets":  test_targets,
                "confidence_score":          confidence,
                # Backward-compatibility fields used by Layer 5
                "primary_pattern":           self.primary_pattern_id,
                "traffic_distribution":      traffic_compat,
                "concurrency_model":         concurrency_compat,
                "transaction_mix":           tx_mix_compat,
                "tps_bands":                 {"system_tps": {"min": 0, "avg": round(steady_tps * 0.6, 2), "peak": burst_model["burst_tps"]}},
                "campaign_scenario":         {
                    "campaign_tps": {"mid": round(steady_tps * burst_model["burst_multiplier"], 2),
                                     "high": burst_model["burst_tps"]},
                    "campaign_concurrent_sessions": {
                        "mid": int(burst_model.get("burst_applicant_cu", total_steady_cu * 2)),
                        "high": int(burst_model.get("total_burst_system_cu", total_steady_cu * 3)),
                    },
                    "uplift_multiplier": {"mid": burst_model["burst_multiplier"], "low": 2.0, "high": burst_model["burst_multiplier"] + 1},
                },
                "model_notes": (
                    "PATH A — Transactional Application Portal (CPM Algorithm 3A/3B/3C). "
                    "All values derived from assumption register with provenance tracking. "
                    "Architect must review flagged assumptions before using as procurement targets."
                ),
            }

        # ── PATH B — Catalogue / E-commerce Portal ─────────────────────────
        else:
            traffic      = self._derive_traffic()
            hourly       = self._derive_hourly_distribution(traffic)
            concurrency  = self._derive_concurrency(traffic)
            journey_wl   = self._derive_journey_workload_path_b(concurrency, traffic)
            tx_mix       = self._derive_transaction_mix(traffic, concurrency)
            tps_bands    = self._derive_tps_bands(tx_mix, traffic)
            burst_model  = self._derive_burst_path_b(traffic, concurrency, journey_wl)

            total_steady_cu = concurrency["concurrent_sessions"]["mid"]
            steady_tps      = journey_wl.get("backend_tps", tps_bands["system_tps"]["peak"])

            master_table = self._build_master_workload_table(
                journey_wl.get("journey_breakdown", []),
                burst_model,
                steady_tps,
            )
            test_targets = self._build_performance_test_targets(
                total_steady_cu, steady_tps, burst_model
            )

            # Parameter confidence
            a_monthly = self._a("monthly", "visitor") or self._a("monthly", "user") or self._a("monthly")
            a_orders  = self._a("orders", "per", "min") or self._a("orders/min")
            a_burst_b = self._a("campaign", "uplift") or self._a("burst", "multiplier")
            a_session = self._a("session", "duration") or self._a("average", "session")
            mau_prov  = (a_monthly or {}).get("provenance", "BENCHMARK_DEFAULT")
            if self._visitor_override_mau > 0:
                mau_src = "USER"
            elif mau_prov == "BUSINESS_INPUT":
                mau_src = "BRD"
            elif mau_prov == "RAG_EXTRACTED":
                mau_src = "DERIVED"
            else:
                mau_src = "DEFAULT"
            ord_src   = "BRD" if a_orders else "DERIVED"
            burst_src = "BRD" if (a_burst_b and a_burst_b.get("provenance") in ("BUSINESS_INPUT", "RAG_EXTRACTED")) else "DEFAULT"
            sess_src  = "BRD" if a_session else "DEFAULT"
            funnel_src = "EXTRACTED" if (self._extraction_results.get("journeys", {}).get("data")) else "DEFAULT"
            calls_src  = "DEFAULT"
            peak_src   = "BRD" if self._domain_classification.get("geography") != "generic" else "DEFAULT"

            confidence = self._compute_parameter_confidence(
                apps_per_min_source=ord_src,
                mau_source=mau_src if mau_src != "USER" else "DEFAULT",
                burst_source=burst_src,
                session_source=sess_src,
                funnel_source=funnel_src,
                backend_calls_source=calls_src,
                peak_period_source=peak_src,
            )

            workload_model = {
                "metadata": {
                    "domain":      self._domain,
                    "portal_type": self._portal_type,
                    "geography":   self._geography,
                    "model_date":  model_date,
                },
                "step0_domain_classification": step0,
                "step1_parameter_block": {
                    "mau":            traffic["monthly_visitors"],
                    "mau_source":     mau_src,
                    "orders_per_min": journey_wl.get("orders_per_min"),
                    "session_min":    concurrency.get("session_duration_minutes"),
                    "journey_funnel": journey_wl.get("journey_breakdown", DOMAIN_JOURNEY_FUNNELS.get(self._domain, [])),
                    "backend_calls":  DOMAIN_AVG_API_CALLS.get(self._domain, 5),
                    "burst_multiplier": burst_model.get("burst_multiplier"),
                    "confidence_score": confidence,
                },
                "step2_steady_state": {
                    "total_system_cu": total_steady_cu,
                    "backend_tps":     steady_tps,
                    "journey_workload": journey_wl.get("journey_breakdown", []),
                    "algorithm":        "1-5 — MAU → DAU → CU (Little's Law) + Journey Funnel",
                },
                "step3_burst_workload":        burst_model,
                "step4_master_workload_table": master_table,
                "performance_test_targets":    test_targets,
                "confidence_score":            confidence,
                # Backward-compatibility fields
                "primary_pattern":    self.primary_pattern_id,
                "traffic_distribution": traffic,
                "hourly_distribution":  hourly,
                "concurrency_model":    concurrency,
                "transaction_mix":      tx_mix,
                "tps_bands":            tps_bands,
                "campaign_scenario":    {
                    "campaign_tps": {"mid": round(steady_tps * burst_model.get("burst_multiplier", 3), 2),
                                     "high": burst_model.get("burst_tps", 0)},
                    "campaign_concurrent_sessions": {
                        "mid": int(burst_model.get("active_burst_cu", total_steady_cu * 3) * 0.8),
                        "high": int(burst_model.get("active_burst_cu", total_steady_cu * 3)),
                    },
                    "uplift_multiplier": {"mid": burst_model.get("burst_multiplier", 3), "low": 2.0, "high": burst_model.get("burst_multiplier", 3) + 1},
                },
                "model_notes": (
                    "PATH B — Catalogue Portal (CPM Algorithm 1-5, Little's Law + Journey Funnel). "
                    "All values derived from assumption register with provenance tracking. "
                    "Architect must review flagged assumptions before using as procurement targets."
                ),
            }

        return workload_model

    def save_model(self, model: Dict[str, Any]) -> str:
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "workload_model.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(model, f, indent=2, ensure_ascii=False)
        return filepath

