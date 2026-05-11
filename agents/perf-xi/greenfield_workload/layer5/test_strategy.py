"""
Layer 5a — Performance Test Strategy Generator
Transforms the workload model into a prioritised catalogue of
performance test scenarios with rationale and criticality scoring.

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
from config.settings import OUTPUT_DIR


# ─────────────────────────────────────────────────────────────────────────────
# SCENARIO TEMPLATES
# Each template is enriched with actual workload numbers at runtime.
# ─────────────────────────────────────────────────────────────────────────────

SCENARIO_TEMPLATES = [
    {
        "scenario_id": "SCN-001",
        "name": "Baseline Load Test",
        "type": "baseline",
        "objective": (
            "Establish baseline response times and resource utilisation "
            "under average daytime load. Confirm the system meets SLA targets "
            "under normal operating conditions."
        ),
        "load_basis": "avg",          # uses tps_bands avg
        "concurrency_basis": "mid",
        "duration_minutes": 60,
        "ramp_up_override": 15,       # fixed 15-min ramp for baseline
        "criticality": 5,
        "rationale": (
            "Baseline must be established before any other test is meaningful. "
            "Validates that the system functions correctly under representative load "
            "and provides the reference point for all subsequent comparisons."
        ),
        "entry_criteria": [
            "All services deployed and smoke-tested",
            "Test data seeded for all personas",
            "Monitoring and APM agents active",
        ],
        "exit_criteria": [
            "60-minute run completed without errors > 1%",
            "p95 response times within NFR targets",
            "No memory leaks detected over run duration",
        ],
        "pattern_relevance": ["acquisition_funnel", "multi_step_onboarding", "default"],
    },
    {
        "scenario_id": "SCN-002",
        "name": "Peak Load Test",
        "type": "peak",
        "objective": (
            "Validate system behaviour under peak-hour load. Confirm SLA targets "
            "are maintained at the highest expected normal traffic level."
        ),
        "load_basis": "peak",
        "concurrency_basis": "high",
        "duration_minutes": 60,
        "criticality": 5,
        "rationale": (
            "Peak-hour load represents the highest sustained traffic the system "
            "must handle in normal operation. Failure here directly impacts "
            "revenue and customer experience during the busiest periods."
        ),
        "entry_criteria": [
            "Baseline test passed",
            "Infrastructure scaled to production spec",
            "Database at representative data volume",
        ],
        "exit_criteria": [
            "60-minute peak run completed",
            "p95 latency within NFR targets throughout",
            "Error rate < 0.5%",
            "No circuit breakers triggered",
        ],
        "pattern_relevance": ["acquisition_funnel", "multi_step_onboarding", "default"],
    },
    {
        "scenario_id": "SCN-003",
        "name": "Campaign Burst Test",
        "type": "campaign_burst",
        "objective": (
            "Validate system behaviour under sudden campaign-driven traffic spike. "
            "Confirm auto-scaling response time, queue depth management, and "
            "graceful degradation under burst load."
        ),
        "load_basis": "campaign",
        "concurrency_basis": "campaign_high",
        "duration_minutes": 120,
        "criticality": 5,
        "rationale": (
            "Campaign emails and SMS drops cause near-simultaneous arrival of a "
            "large user cohort. This is the most likely cause of production outage "
            "for an acquisition portal. The system must either scale fast enough "
            "or queue gracefully."
        ),
        "entry_criteria": [
            "Peak load test passed",
            "Auto-scaling policies configured",
            "Rate limiting and queue depth limits set",
        ],
        "exit_criteria": [
            "System handles campaign burst without total failure",
            "Recovery to normal latency within 15 minutes of burst peak",
            "No data loss or corruption during burst",
        ],
        "pattern_relevance": ["acquisition_funnel", "multi_step_onboarding"],
    },
    {
        "scenario_id": "SCN-004",
        "name": "Submission Critical Path Test",
        "type": "critical_path",
        "objective": (
            "Isolate and stress-test the end-to-end application submission journey "
            "at peak concurrency. Confirm that the most business-critical path "
            "meets latency and reliability targets under concurrent submission load."
        ),
        "load_basis": "peak",
        "concurrency_basis": "high",
        "duration_minutes": 45,
        "criticality": 5,
        "rationale": (
            "Application submission is the primary revenue-generating transaction. "
            "Drop-off or failure at this step has direct financial impact. "
            "Must be tested in isolation to identify bottlenecks in the critical path."
        ),
        "entry_criteria": [
            "Full submission journey scripted end-to-end",
            "All external dependencies (OTP, credit bureau) mocked with SLA-compliant responses",
            "Database write throughput benchmarked",
        ],
        "exit_criteria": [
            "Submit transaction p95 latency within NFR target",
            "Zero data loss on concurrent submissions",
            "Idempotency confirmed (duplicate submit handled correctly)",
        ],
        "pattern_relevance": ["acquisition_funnel", "multi_step_onboarding"],
    },
    {
        "scenario_id": "SCN-005",
        "name": "OTP Dependency Stress Test",
        "type": "dependency_stress",
        "objective": (
            "Stress the OTP send/verify/resend flow under peak concurrent "
            "verification attempts. Identify retry storm behaviour, gateway "
            "saturation points, and timeout cascade risks."
        ),
        "load_basis": "peak",
        "concurrency_basis": "high",
        "duration_minutes": 30,
        "criticality": 4,
        "rationale": (
            "OTP verification is a synchronous external dependency in the critical path. "
            "Gateway latency directly causes user abandonment. Retry storms (users "
            "clicking resend) can amplify load 1.25x–1.5x above baseline OTP volume."
        ),
        "entry_criteria": [
            "SMS gateway mock configured with variable latency profiles",
            "OTP retry logic confirmed in application code",
            "Timeout thresholds set per NFR",
        ],
        "exit_criteria": [
            "OTP delivery p95 within SLA target",
            "Retry amplification stays below 1.3x",
            "No timeout cascade to application submission layer",
        ],
        "pattern_relevance": ["otp_dependency_flow", "acquisition_funnel", "multi_step_onboarding"],
    },
    {
        "scenario_id": "SCN-006",
        "name": "Document Upload Concurrency Test",
        "type": "concurrency",
        "objective": (
            "Validate upload throughput and storage write performance under "
            "concurrent document submissions. Confirm virus scan and OCR "
            "processing queues do not back up under peak upload load."
        ),
        "load_basis": "peak",
        "concurrency_basis": "mid",
        "duration_minutes": 30,
        "criticality": 4,
        "rationale": (
            "Document upload is the single highest-latency step in the onboarding "
            "journey. Concurrent uploads consume bandwidth and storage write IOPS. "
            "Queue back-pressure from virus scan can stall the entire submission flow."
        ),
        "entry_criteria": [
            "Upload endpoint scripted with representative file sizes (500KB–5MB)",
            "Storage backend at representative capacity",
            "Virus scan and OCR service mocked with realistic latency",
        ],
        "exit_criteria": [
            "Upload p95 within 10 seconds for files up to 5MB",
            "Processing queue depth < 50 at sustained load",
            "Zero upload failures due to storage contention",
        ],
        "pattern_relevance": ["document_upload_flow", "multi_step_onboarding"],
    },
    {
        "scenario_id": "SCN-007",
        "name": "Endurance / Soak Test",
        "type": "endurance",
        "objective": (
            "Run sustained average load for an extended period to detect "
            "memory leaks, connection pool exhaustion, thread growth, "
            "and gradual performance degradation."
        ),
        "load_basis": "avg",
        "concurrency_basis": "mid",
        "duration_minutes": 480,   # 8 hours
        "criticality": 3,
        "rationale": (
            "Short-duration tests miss slow resource leaks. An 8-hour soak at "
            "average load is sufficient to surface memory growth, connection leaks, "
            "and GC pressure that would cause a production incident within a week."
        ),
        "entry_criteria": [
            "Baseline and peak tests passed",
            "JVM/runtime metrics collection enabled",
            "Connection pool monitoring active",
        ],
        "exit_criteria": [
            "8-hour run completed without manual intervention",
            "Response times stable (no upward drift > 10%)",
            "Heap / memory growth < 5% over run duration",
            "No connection pool exhaustion warnings",
        ],
        "pattern_relevance": ["acquisition_funnel", "multi_step_onboarding", "default"],
    },
    {
        "scenario_id": "SCN-008",
        "name": "Dependency Degradation Test",
        "type": "chaos_dependency",
        "objective": (
            "Inject latency and failure into external dependencies "
            "(credit bureau, OTP gateway, document storage) and confirm "
            "the application degrades gracefully with appropriate fallback behaviour."
        ),
        "load_basis": "avg",
        "concurrency_basis": "mid",
        "duration_minutes": 60,
        "criticality": 4,
        "rationale": (
            "External dependencies are outside the team's control. The system must "
            "handle degraded dependency performance without cascading failure. "
            "Timeout settings, circuit breakers, and fallback messages must be verified."
        ),
        "entry_criteria": [
            "Fault injection framework available (e.g. Toxiproxy, Chaos Monkey)",
            "Circuit breaker thresholds configured",
            "Fallback user messages defined for each dependency",
        ],
        "exit_criteria": [
            "Application remains available when any single dependency degrades",
            "Circuit breaker triggers correctly at threshold",
            "User-facing error messages shown (not raw exceptions)",
            "Recovery confirmed when dependency returns to health",
        ],
        "pattern_relevance": [
            "otp_dependency_flow", "acquisition_funnel",
            "document_upload_flow", "payment_flow",
        ],
    },
]


# ─────────────────────────────────────────────────────────────────────────────
# TEST STRATEGY GENERATOR
# ─────────────────────────────────────────────────────────────────────────────

class TestStrategyGenerator:
    """
    Layer 5a: Generates prioritised performance test scenario catalogue.

    Input:  workload_model (from Layer 4)
    Output: test_strategy dict with enriched, prioritised scenarios
    """

    def __init__(self, workload_model: Dict, pattern_report: Dict, output_dir: str = None):
        self.wl = workload_model
        self._output_dir = output_dir
        self.primary_pattern = workload_model.get("primary_pattern", "default")
        self.secondary_patterns = [
            m.get("pattern_id", "")
            for m in pattern_report.get("secondary_patterns", [])
        ]

    def _is_relevant(self, template: Dict) -> bool:
        """Check if scenario is relevant to detected patterns."""
        relevance = template.get("pattern_relevance", [])
        if "default" in relevance:
            return True
        if self.primary_pattern in relevance:
            return True
        return any(p in relevance for p in self.secondary_patterns)

    def _enrich_scenario(self, template: Dict) -> Dict:
        """Fill in actual workload numbers from the workload model."""
        scenario = dict(template)  # copy

        tps_bands  = self.wl.get("tps_bands", {})
        concurrency = self.wl.get("concurrency_model", {})
        campaign    = self.wl.get("campaign_scenario", {})
        tx_mix      = self.wl.get("transaction_mix", {})

        # Resolve TPS target
        basis = template.get("load_basis", "avg")
        system_tps = tps_bands.get("system_tps", {})
        if basis == "avg":
            tps_target = system_tps.get("avg", 0)
        elif basis == "peak":
            tps_target = system_tps.get("peak", 0)
        elif basis == "campaign":
            tps_target = campaign.get("campaign_tps", {}).get("high", 0)
        else:
            tps_target = system_tps.get("avg", 0)

        # Resolve concurrency target
        conc_basis = template.get("concurrency_basis", "mid")
        if conc_basis == "mid":
            conc_target = concurrency.get("concurrent_sessions", {}).get("mid", 0)
        elif conc_basis == "high":
            conc_target = concurrency.get("concurrent_sessions", {}).get("high", 0)
        elif conc_basis == "campaign_high":
            conc_target = campaign.get("campaign_concurrent_sessions", {}).get("high", 0)
        else:
            conc_target = concurrency.get("concurrent_sessions", {}).get("mid", 0)

        # Critical transactions = top 3 by TPS for this scenario
        tx_entries = tx_mix.get("transactions", {})
        top_tx = sorted(tx_entries.items(), key=lambda x: x[1].get("tps_peak", 0), reverse=True)[:3]
        critical_txns = [name for name, _ in top_tx]

        scenario["workload_profile"] = {
            "target_tps": round(tps_target, 2),
            "target_concurrent_users": int(conc_target),
            "ramp_up_minutes": template.get("ramp_up_override", max(5, scenario["duration_minutes"] // 10)),
            "sustain_minutes": scenario["duration_minutes"],
            "ramp_down_minutes": 5,
        }
        scenario["critical_transactions"] = critical_txns
        scenario["pattern_basis"] = self.primary_pattern

        return scenario

    def run(self) -> Dict:
        """Generate and return the test strategy catalogue."""
        applicable = []
        for template in SCENARIO_TEMPLATES:
            if self._is_relevant(template):
                enriched = self._enrich_scenario(template)
                applicable.append(enriched)

        # Sort by criticality descending
        applicable.sort(key=lambda x: x["criticality"], reverse=True)

        # Build summary
        by_type: Dict[str, int] = {}
        for s in applicable:
            t = s["type"]
            by_type[t] = by_type.get(t, 0) + 1

        strategy = {
            "scenarios": applicable,
            "summary": {
                "total_scenarios": len(applicable),
                "by_type": by_type,
                "recommended_execution_order": [s["scenario_id"] for s in applicable],
                "estimated_total_duration_hours": round(
                    sum(s["duration_minutes"] for s in applicable) / 60, 1
                ),
                "primary_pattern_basis": self.primary_pattern,
            },
        }

        return strategy

    def save_strategy(self, strategy: Dict) -> str:
        out_dir = self._output_dir or OUTPUT_DIR
        os.makedirs(out_dir, exist_ok=True)
        filepath = os.path.join(out_dir, "test_strategy.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(strategy, f, indent=2, ensure_ascii=False)
        return filepath
