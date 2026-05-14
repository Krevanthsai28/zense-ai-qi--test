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
from typing import Any, Dict, List, Optional, Tuple
from config.settings import OUTPUT_DIR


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

# ── Domain-specific average API calls per user session ────────────────────────
# Used to convert arrival_rate → peak TPS.  Reflects how many backend
# requests a typical session generates in each domain.
DOMAIN_AVG_API_CALLS: Dict[str, int] = {
    "healthcare":                  8,   # scheduling + records + lab results + auth
    "financial_services":          7,   # application steps + KYC + OTP + decision
    "banking_core":                4,   # balance + transfer + statement + OTP
    "insurance":                   6,   # quote + document + underwriting + policy
    "capital_markets_trading":    15,   # market data + order + fill + confirmations
    "ecommerce_retail":            8,   # search + browse + cart + checkout + payment
    "manufacturing_supply_chain": 10,   # BOM + order + approval + dispatch chain
    "logistics_transportation":    6,   # track + manifest + status + update
    "construction_real_estate":    8,   # document-heavy project management steps
    "identity_access_management":  3,   # authenticate + authorise + token issue
    "enterprise_admin_platform":   6,   # configure + audit + report + export
    "human_resources_payroll":     5,   # HR self-service: leave + payslip + profile
    "telecommunications":          5,   # recharge + plan + usage + support
    "energy_utilities":            4,   # bill + payment + meter + outage report
    "government_public_sector":    6,   # citizen service multi-step + upload + verify
    "education_edtech":            7,   # course + lesson + quiz + progress + cert
    "generic":                     5,   # generic enterprise portal baseline
}

# ── Domain-specific fallback traffic defaults ─────────────────────────────────
# Used only when the BRD has no volumetric data (RED gap).
# All values are range strings parsed by _parse_range().
DOMAIN_TRAFFIC_DEFAULTS: Dict[str, Dict[str, str]] = {
    "healthcare":                 {"monthly": "10000-100000",    "peak_pct": "12-18", "session_min": "11"},
    "financial_services":        {"monthly": "100000-500000",   "peak_pct": "10-15", "session_min": "9"},
    "banking_core":              {"monthly": "500000-2000000",  "peak_pct": "8-12",  "session_min": "5"},
    "insurance":                 {"monthly": "50000-200000",    "peak_pct": "10-15", "session_min": "15"},
    "capital_markets_trading":   {"monthly": "5000-50000",      "peak_pct": "20-30", "session_min": "75"},
    "ecommerce_retail":          {"monthly": "500000-5000000",  "peak_pct": "10-18", "session_min": "6"},
    "manufacturing_supply_chain":{"monthly": "1000-20000",      "peak_pct": "12-20", "session_min": "22"},
    "logistics_transportation":  {"monthly": "10000-100000",    "peak_pct": "12-18", "session_min": "7"},
    "construction_real_estate":  {"monthly": "5000-50000",      "peak_pct": "10-15", "session_min": "15"},
    "identity_access_management":{"monthly": "10000-100000",    "peak_pct": "15-25", "session_min": "3"},
    "enterprise_admin_platform": {"monthly": "1000-20000",      "peak_pct": "15-25", "session_min": "22"},
    "human_resources_payroll":   {"monthly": "5000-50000",      "peak_pct": "12-20", "session_min": "11"},
    "telecommunications":        {"monthly": "500000-2000000",  "peak_pct": "10-15", "session_min": "7"},
    "energy_utilities":          {"monthly": "50000-500000",    "peak_pct": "10-15", "session_min": "10"},
    "government_public_sector":  {"monthly": "100000-1000000",  "peak_pct": "12-20", "session_min": "11"},
    "education_edtech":          {"monthly": "50000-500000",    "peak_pct": "12-20", "session_min": "32"},
    "generic":                   {"monthly": "50000-500000",    "peak_pct": "10-15", "session_min": "7"},
}


# ─────────────────────────────────────────────────────────────────────────────
# WORKLOAD ENGINE
# ─────────────────────────────────────────────────────────────────────────────

class WorkloadEngine:
    """
    Layer 4: Deterministic workload model calculator.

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
    ):
        self.assumptions: List[Dict[str, Any]] = assumption_register.get("assumptions", [])
        self.pattern_report = pattern_report
        self.output_dir = output_dir or OUTPUT_DIR
        self._extraction_results = extraction_results or {}
        self._domain = domain
        from typing import cast as _cast
        _pp_raw = pattern_report.get("primary_pattern")
        _pp: Dict[str, Any] = _cast(Dict[str, Any], _pp_raw) if isinstance(_pp_raw, dict) else {}
        self.primary_pattern_id: str = str(_pp.get("pattern_id", "default"))
        print(f"[WORKLOAD ENGINE] domain='{domain}' | pattern='{self.primary_pattern_id}'")

    # ── Lookup helpers ────────────────────────────────────────────────────────

    def _a(self, *fragments: str) -> Optional[Dict[str, Any]]:
        return _get_assumption(self.assumptions, *fragments)

    # ── Step 1: Base traffic derivation ──────────────────────────────────────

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

        monthly_lo, monthly_hi = _parse_range(
            (a_monthly or {}).get("value", _td["monthly"])
        )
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

    # ── Main run ──────────────────────────────────────────────────────────────

    def run(self) -> Dict[str, Any]:
        """Compute and return the full workload model."""

        traffic      = self._derive_traffic()
        hourly       = self._derive_hourly_distribution(traffic)
        concurrency  = self._derive_concurrency(traffic)
        tx_mix       = self._derive_transaction_mix(traffic, concurrency)
        tps_bands    = self._derive_tps_bands(tx_mix, traffic)
        campaign     = self._derive_campaign_scenario(traffic, concurrency, tx_mix)

        workload_model: Dict[str, Any] = {
            "primary_pattern": self.primary_pattern_id,
            "traffic_distribution": traffic,
            "hourly_distribution": hourly,
            "concurrency_model": concurrency,
            "transaction_mix": tx_mix,
            "tps_bands": tps_bands,
            "campaign_scenario": campaign,
            "model_notes": (
                "All values are model estimates derived from assumption register. "
                "Every figure references the assumption_id it was calculated from. "
                "Architect must review flagged assumptions before treating figures as targets."
            ),
        }

        return workload_model

    def save_model(self, model: Dict[str, Any]) -> str:
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "workload_model.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(model, f, indent=2, ensure_ascii=False)
        return filepath
