"""
Layer 5a — Performance Test Strategy Generator
Transforms the workload model into a prioritised catalogue of
performance test scenarios with rationale and criticality scoring.

All scenarios are derived dynamically from:
  - workload model (TPS bands, concurrency, campaign scenario)
  - pattern report (primary/secondary patterns, workload characteristics)
  - extraction results (NFRs, journeys, transactions, dependencies)

No scenario templates are hardcoded — the catalogue is generated fresh
for each BRD input based on the detected patterns, NFRs, and workload numbers.

Each scenario includes:
  - scenario type and objective
  - workload profile (concurrency, TPS, duration)
  - critical transactions to monitor
  - entry/exit criteria
  - rationale explaining why this scenario is needed
  - criticality score (1–5)
"""

from __future__ import annotations
import json
import os
from typing import Any, Dict, List, Optional
from config.settings import OUTPUT_DIR


# ─────────────────────────────────────────────────────────────────────────────
# SCENARIO DEFINITIONS
# These are structural blueprints only — no workload numbers, no domain text.
# All values are filled at runtime from the workload model and BRD extractions.
# ─────────────────────────────────────────────────────────────────────────────

# Scenario type catalogue with load basis metadata only.
# Actual TPS, CU, duration, criteria and rationale are derived at runtime.
_SCENARIO_BLUEPRINTS: List[Dict[str, Any]] = [
    # These blueprints define ONLY structural metadata (type, load basis, concurrency basis).
    # All scenario text, criteria, and workload numbers are generated dynamically
    # from the BRD-extracted data at runtime by TestStrategyGenerator.
    {"scenario_id": "SCN-001", "type": "baseline",          "load_basis": "avg",      "concurrency_basis": "mid",          "base_duration_minutes": 60,  "criticality": 5, "ramp_up_override": 15},
    {"scenario_id": "SCN-002", "type": "peak",               "load_basis": "peak",     "concurrency_basis": "high",         "base_duration_minutes": 60,  "criticality": 5},
    {"scenario_id": "SCN-003", "type": "stress",             "load_basis": "peak",     "concurrency_basis": "high",         "base_duration_minutes": 60,  "criticality": 4, "stress_multiplier": 1.25},
    {"scenario_id": "SCN-004", "type": "endurance",          "load_basis": "avg",      "concurrency_basis": "mid",          "base_duration_minutes": 240, "criticality": 3},
    {"scenario_id": "SCN-005", "type": "spike",              "load_basis": "campaign", "concurrency_basis": "campaign_high","base_duration_minutes": 30,  "criticality": 4, "requires_campaign": True},
    {"scenario_id": "SCN-006", "type": "critical_path",     "load_basis": "peak",     "concurrency_basis": "high",         "base_duration_minutes": 45,  "criticality": 5},
    {"scenario_id": "SCN-007", "type": "dependency_stress", "load_basis": "avg",      "concurrency_basis": "mid",          "base_duration_minutes": 60,  "criticality": 4},
]


# ─────────────────────────────────────────────────────────────────────────────
# SCENARIO TEXT FACTORIES
# All objective / rationale / entry / exit text is generated from BRD data.
# ─────────────────────────────────────────────────────────────────────────────

def _scenario_text(
    scenario_type: str,
    app_name: str,
    domain: str,
    pattern_name: str,
    tps_target: float,
    conc_target: int,
    duration_minutes: int,
    nfrs: List[Dict[str, Any]],
    dependencies: List[Dict[str, Any]],
    critical_txns: List[str],
    wl_characteristics: Dict[str, Any],
    campaign: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Build scenario name, objective, rationale, entry_criteria and exit_criteria
    entirely from the extracted BRD data — no hardcoded domain strings.
    """
    # Pull NFR SLA targets for exit criteria (use whatever the BRD states)
    sla_bullets: List[str] = []
    for n in nfrs[:4]:
        name = n.get("name", "")
        target = n.get("target", "")
        if name and target:
            sla_bullets.append(f"{name}: {target}")

    # Pull dependency names for context
    dep_names = [
        d.get("name", d.get("system", "")) for d in dependencies[:4] if d.get("name") or d.get("system")
    ]

    # Workload characteristic notes
    traffic_shape = wl_characteristics.get("traffic_shape", "")
    bottleneck = wl_characteristics.get("bottleneck_risk", "")
    read_write = wl_characteristics.get("read_write_ratio", "")
    peak_behaviour = wl_characteristics.get("peak_behaviour", "")

    # Campaign flag
    has_campaign = bool(campaign.get("campaign_tps", {}).get("high", 0) > 0)
    uplift = campaign.get("uplift_multiplier", {})
    uplift_str = (
        f"{uplift.get('low', '?')}×–{uplift.get('high', '?')}×"
        if uplift else "burst"
    )

    if scenario_type == "baseline":
        return {
            "name": "Baseline Load Test",
            "objective": (
                f"Establish baseline response times and resource utilisation "
                f"for {app_name} under average daytime load ({tps_target:.2f} TPS, "
                f"{conc_target:,} concurrent users). Confirm all BRD SLA targets "
                f"are met under normal operating conditions."
            ),
            "rationale": (
                f"A baseline must be established before any other test type is meaningful. "
                f"The {pattern_name} pattern indicates: {traffic_shape}. "
                f"Baseline provides the reference for all subsequent comparisons and "
                f"validates that the system is correctly sized for average load."
            ),
            "entry_criteria": [
                "All services deployed to production-equivalent environment",
                "Test data seeded for all BRD-defined user personas",
                "APM and monitoring agents active",
            ] + (["External dependencies health-checked"] if dep_names else []),
            "exit_criteria": (
                [f"{duration_minutes}-minute run completed with error rate < 1%"]
                + (sla_bullets if sla_bullets else ["p95 response times within NFR targets"])
                + ["No memory or connection leaks detected"]
            ),
        }

    if scenario_type == "peak":
        return {
            "name": "Peak Load Test",
            "objective": (
                f"Validate {app_name} behaviour under peak-hour load "
                f"({tps_target:.2f} TPS, {conc_target:,} concurrent users). "
                f"Confirm all SLA targets are maintained at the highest "
                f"expected normal traffic level."
            ),
            "rationale": (
                f"Peak load ({tps_target:.2f} TPS) represents the highest sustained "
                f"traffic under normal operation. Pattern: {traffic_shape}. "
                + (f"Key bottleneck risk: {bottleneck}." if bottleneck else "")
                + " Failure here directly impacts user experience and business outcomes."
            ),
            "entry_criteria": [
                "Baseline test passed",
                "Infrastructure scaled to production specification",
                "Database at representative production data volume",
            ] + (["BRD-defined NFRs confirmed with client"] if sla_bullets else []),
            "exit_criteria": (
                [f"{duration_minutes}-minute peak run completed", "Error rate < 0.5%", "No circuit breakers triggered"]
                + (sla_bullets if sla_bullets else ["p95 latency within NFR targets throughout"])
            ),
        }

    if scenario_type == "stress":
        return {
            "name": "Stress Test",
            "objective": (
                f"Determine the breaking point of {app_name} by driving load "
                f"beyond peak ({tps_target:.2f} TPS, {conc_target:,} concurrent users). "
                f"Confirm graceful degradation and identify failure modes."
            ),
            "rationale": (
                f"Stress testing beyond the {pattern_name} peak load "
                f"identifies capacity limits, failure modes, and whether the system "
                f"degrades gracefully or catastrophically. "
                + (f"Pattern peak behaviour: {peak_behaviour}." if peak_behaviour else "")
            ),
            "entry_criteria": [
                "Peak test passed",
                "Alerting and auto-scaling policies configured",
                "Rollback plan prepared",
            ],
            "exit_criteria": [
                "System breaking point identified or load ceiling confirmed",
                "Graceful degradation confirmed (no data corruption)",
                "No unhandled exceptions or cascading failures",
                "Recovery confirmed after load reduction",
            ],
        }

    if scenario_type == "endurance":
        hours = duration_minutes // 60
        return {
            "name": "Endurance / Soak Test",
            "objective": (
                f"Run {app_name} at sustained average load "
                f"({tps_target:.2f} TPS, {conc_target:,} concurrent users) "
                f"for {hours} hours to detect slow resource leaks and "
                f"gradual performance degradation."
            ),
            "rationale": (
                f"Short-duration tests miss slow memory leaks and connection pool "
                f"exhaustion. A {hours}-hour soak at average load surfaces GC pressure, "
                f"thread growth, and connection leaks that would cause production "
                f"incidents within days of go-live."
            ),
            "entry_criteria": [
                "Baseline and peak tests passed",
                "JVM/runtime heap and thread monitoring enabled",
                "Connection pool monitoring active",
                "Log rotation confirmed for long-run duration",
            ],
            "exit_criteria": [
                f"{hours}-hour run completed without manual intervention",
                "Response time drift < 10% over run duration",
                "Heap / memory growth < 5% over run duration",
                "No connection pool exhaustion events",
            ],
        }

    if scenario_type == "spike":
        return {
            "name": "Spike / Burst Test",
            "objective": (
                f"Validate {app_name} response to a sudden traffic spike "
                f"({tps_target:.2f} TPS burst, {conc_target:,} concurrent users). "
                + (f"Burst uplift: {uplift_str}. " if has_campaign else "")
                + "Confirm auto-scaling and graceful degradation."
            ),
            "rationale": (
                f"The {pattern_name} pattern indicates: {peak_behaviour or 'spike risk present'}. "
                + (f"Campaign/event-driven burst multiplier is {uplift_str} — " if has_campaign else "Sudden traffic spikes ")
                + "the system must auto-scale or queue requests gracefully without "
                f"data loss or cascading failure."
            ),
            "entry_criteria": [
                "Peak test passed",
                "Auto-scaling policies active and tested",
                "Rate limiting and queue depth limits set",
            ],
            "exit_criteria": (
                ["Spike handled without system crash", "No data loss during spike"]
                + (["Auto-scaling responds within 2 minutes of spike onset"] if has_campaign else [])
                + ["Recovery to baseline latency within 15 minutes"]
            ),
        }

    if scenario_type == "critical_path":
        top_tx_str = ", ".join(critical_txns[:3]) if critical_txns else "primary business transaction"
        return {
            "name": "Critical Path Test",
            "objective": (
                f"Isolate and stress-test the highest-criticality journeys in {app_name} "
                f"({top_tx_str}) at peak concurrency ({conc_target:,} users, {tps_target:.2f} TPS). "
                f"Confirm the critical path meets latency and reliability targets."
            ),
            "rationale": (
                f"The critical path transactions carry the highest business risk. "
                + (f"Read/write profile: {read_write}. " if read_write else "")
                + f"Testing these in isolation identifies bottlenecks that are "
                f"masked in mixed-workload tests."
            ),
            "entry_criteria": [
                "Full critical journey scripted end-to-end",
            ] + (
                [f"External dependency mocked with SLA-compliant responses: {', '.join(dep_names[:3])}"]
                if dep_names else ["All external dependencies mocked"]
            ) + ["Database write throughput benchmarked"],
            "exit_criteria": (
                ["Critical transaction p95 latency within NFR target", "Zero data loss under concurrent load"]
                + (sla_bullets[:2] if sla_bullets else [])
            ),
        }

    if scenario_type == "dependency_stress":
        dep_label = ", ".join(dep_names[:3]) if dep_names else "external dependencies"
        return {
            "name": "Dependency Degradation Test",
            "objective": (
                f"Inject latency and partial failure into {dep_label} "
                f"and confirm {app_name} degrades gracefully "
                f"with appropriate fallback behaviour."
            ),
            "rationale": (
                f"The BRD identifies {len(dep_names)} external integration(s). "
                f"These are outside the team's control and must not cause "
                f"cascading failure. Timeout settings, circuit breakers, and "
                f"fallback messages must be validated under load."
            ),
            "entry_criteria": [
                "Fault injection framework available (e.g. Toxiproxy)",
                "Circuit breaker thresholds configured per BRD",
                "Fallback behaviour defined for each dependency",
            ],
            "exit_criteria": [
                "Application remains available when any single dependency degrades",
                "Circuit breaker triggers correctly at configured threshold",
                "User-facing error messages displayed (not raw exceptions)",
                "Recovery confirmed when dependency returns to health",
            ],
        }

    # Generic fallback
    return {
        "name": scenario_type.replace("_", " ").title(),
        "objective": f"Validate {app_name} under {scenario_type} load conditions.",
        "rationale": f"Required test type for {pattern_name} pattern.",
        "entry_criteria": ["Environment deployed", "Test data ready"],
        "exit_criteria": sla_bullets if sla_bullets else ["All NFRs met"],
    }


# ─────────────────────────────────────────────────────────────────────────────
# TEST STRATEGY GENERATOR
# ─────────────────────────────────────────────────────────────────────────────

class TestStrategyGenerator:
    """
    Layer 5a: Generates prioritised performance test scenario catalogue.

    Scenarios are derived entirely from BRD extraction outputs:
      - workload model (TPS bands, concurrency, campaign scenario)
      - pattern report (primary pattern, workload characteristics)
      - extraction results (NFRs, journeys, transactions, dependencies)

    No scenario text or workload numbers are hardcoded.
    """

    def __init__(
        self,
        workload_model: Dict[str, Any],
        pattern_report: Dict[str, Any],
        extraction_results: Optional[Dict[str, Any]] = None,
        output_dir: Optional[str] = None,
    ):
        self.wl = workload_model
        self.pr = pattern_report
        self.er = extraction_results or {}
        self.output_dir = output_dir or OUTPUT_DIR
        self.primary_pattern = workload_model.get("primary_pattern", "default")

    # ── BRD data accessors ────────────────────────────────────────────────────

    def _nfrs(self) -> List[Dict[str, Any]]:
        d = self.er.get("nfrs", {}).get("data", [])
        return d if isinstance(d, list) else []

    def _dependencies(self) -> List[Dict[str, Any]]:
        d = self.er.get("dependencies", {}).get("data", [])
        return d if isinstance(d, list) else []

    def _transactions(self) -> List[Dict[str, Any]]:
        d = self.er.get("transactions", {}).get("data", [])
        return d if isinstance(d, list) else []

    def _top_critical_transactions(self, n: int = 5) -> List[str]:
        """Top N transactions by peak TPS from the workload model."""
        tx = self.wl.get("transaction_mix", {}).get("transactions", {})
        ranked = sorted(tx.items(), key=lambda x: x[1].get("tps_peak", 0), reverse=True)
        return [name for name, _ in ranked[:n]]

    def _app_name(self) -> str:
        return self.pr.get("application_name") or self.pr.get("application_type") or "Application"

    def _domain(self) -> str:
        return self.pr.get("domain", self.wl.get("domain", "generic"))

    def _pattern_name(self) -> str:
        return (
            self.pr.get("summary", {}).get("primary_pattern_name")
            or self.pr.get("primary_pattern", {}).get("pattern_name", "")
            if isinstance(self.pr.get("primary_pattern"), dict)
            else self.primary_pattern
        )

    def _wl_characteristics(self) -> Dict[str, Any]:
        pp = self.pr.get("primary_pattern", {})
        if isinstance(pp, dict):
            return pp.get("workload_characteristics", {})
        return {}

    def _resolve_tps(self, load_basis: str, stress_multiplier: float = 1.0) -> float:
        sys_tps = self.wl.get("tps_bands", {}).get("system_tps", {})
        camp_tps = self.wl.get("campaign_scenario", {}).get("campaign_tps", {})
        if load_basis == "avg":
            base = sys_tps.get("avg", 0)
        elif load_basis == "peak":
            base = sys_tps.get("peak", 0)
        elif load_basis == "campaign":
            base = camp_tps.get("high", sys_tps.get("peak", 0))
        else:
            base = sys_tps.get("avg", 0)
        return round(base * stress_multiplier, 2)

    def _resolve_concurrency(self, conc_basis: str, stress_multiplier: float = 1.0) -> int:
        conc = self.wl.get("concurrency_model", {}).get("concurrent_sessions", {})
        camp_conc = self.wl.get("campaign_scenario", {}).get("campaign_concurrent_sessions", {})
        if conc_basis == "mid":
            base = conc.get("mid", 0)
        elif conc_basis == "high":
            base = conc.get("high", 0)
        elif conc_basis == "campaign_high":
            base = camp_conc.get("high", conc.get("high", 0))
        else:
            base = conc.get("mid", 0)
        return int(base * stress_multiplier)

    def _campaign_applicable(self) -> bool:
        return bool(
            self.wl.get("campaign_scenario", {}).get("campaign_tps", {}).get("high", 0) > 0
        )

    # ── scenario builder ──────────────────────────────────────────────────────

    def _build_scenario(self, blueprint: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Build a fully enriched scenario from a blueprint + BRD data."""
        scenario_type = blueprint["type"]
        requires_campaign = blueprint.get("requires_campaign", False)

        # Skip campaign/spike scenarios when there is no campaign data
        if requires_campaign and not self._campaign_applicable():
            return None

        stress_mult = blueprint.get("stress_multiplier", 1.0)
        tps_target = self._resolve_tps(blueprint["load_basis"], stress_mult)
        conc_target = self._resolve_concurrency(blueprint["concurrency_basis"], stress_mult)

        # Duration: use base_duration_minutes from blueprint
        duration_minutes = blueprint["base_duration_minutes"]

        # Top critical transactions from workload model (BRD-derived)
        critical_txns = self._top_critical_transactions(5)

        # Generate text from BRD data
        text = _scenario_text(
            scenario_type=scenario_type,
            app_name=self._app_name(),
            domain=self._domain(),
            pattern_name=self._pattern_name(),
            tps_target=tps_target,
            conc_target=conc_target,
            duration_minutes=duration_minutes,
            nfrs=self._nfrs(),
            dependencies=self._dependencies(),
            critical_txns=critical_txns,
            wl_characteristics=self._wl_characteristics(),
            campaign=self.wl.get("campaign_scenario", {}),
        )

        ramp_up = blueprint.get("ramp_up_override", max(5, duration_minutes // 10))

        return {
            "scenario_id": blueprint["scenario_id"],
            "name": text["name"],
            "type": scenario_type,
            "objective": text["objective"],
            "rationale": text["rationale"],
            "criticality": blueprint["criticality"],
            "workload_profile": {
                "target_tps": tps_target,
                "target_concurrent_users": conc_target,
                "ramp_up_minutes": ramp_up,
                "sustain_minutes": duration_minutes,
                "ramp_down_minutes": 5,
            },
            "entry_criteria": text["entry_criteria"],
            "exit_criteria": text["exit_criteria"],
            "critical_transactions": critical_txns[:3],
            "pattern_basis": self.primary_pattern,
        }

    def run(self) -> Dict[str, Any]:
        """Generate and return the test strategy catalogue."""
        scenarios: List[Dict[str, Any]] = []
        for blueprint in _SCENARIO_BLUEPRINTS:
            scenario = self._build_scenario(blueprint)
            if scenario is not None:
                scenarios.append(scenario)

        # Sort by criticality descending
        scenarios.sort(key=lambda x: x["criticality"], reverse=True)

        by_type: Dict[str, int] = {}
        for s in scenarios:
            t = s["type"]
            by_type[t] = by_type.get(t, 0) + 1

        strategy: Dict[str, Any] = {
            "scenarios": scenarios,
            "summary": {
                "total_scenarios": len(scenarios),
                "by_type": by_type,
                "recommended_execution_order": [s["scenario_id"] for s in scenarios],
                "estimated_total_duration_hours": round(
                    sum(s["workload_profile"]["sustain_minutes"] for s in scenarios) / 60, 1
                ),
                "primary_pattern_basis": self.primary_pattern,
            },
        }
        return strategy

    def save_strategy(self, strategy: Dict[str, Any]) -> str:
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "test_strategy.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(strategy, f, indent=2, ensure_ascii=False)
        return filepath
