"""
Unit tests for LoadProfileEngine — spec §7 Load Profile Engine tests.
"""
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from wmt.analysis.load_profile_engine import LoadProfileEngine, LoadProfile
from wmt.analysis.persona_engine import PersonaEngine, PersonaJourney, PersonaModel


# ─── Helpers ─────────────────────────────────────────────────────────────────

def make_persona(name: str, share: float, steps: int, concurrency_vu: int = 10) -> PersonaJourney:
    path = [f"/step{i}" for i in range(steps)]
    return PersonaJourney(
        name=name,
        cluster_id=0,
        session_count=100,
        traffic_share=share,
        dominant_path=path,
        entry_endpoint=path[0] if path else "",
        exit_endpoint=path[-1] if path else "",
        avg_session_len=float(steps),
        think_times={ep: {"mean_ms": 2000.0, "std_ms": 500.0, "count": 50} for ep in path},
        transitions={},
        concurrency_vu=concurrency_vu,
    )


def make_model(*personas: PersonaJourney) -> PersonaModel:
    return PersonaModel(
        personas=list(personas),
        total_sessions=sum(p.session_count for p in personas),
        signal_used="session_id",
        session_coverage=95.0,
        available=True,
    )


ENDPOINT_STATS = [{"endpoint": f"/step{i}", "mean_ms": 200.0} for i in range(10)]
ENGINE = LoadProfileEngine()


# ─── VU Distribution ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("total_vu,shares", [
    (500, [50.0, 30.0, 20.0]),
    (100, [33.33, 33.33, 33.34]),
    (7,   [40.0, 40.0, 20.0]),
    (1,   [60.0, 40.0]),
    (999, [50.0, 50.0]),
])
def test_distribute_vus_sum_equals_target(total_vu, shares):
    """Largest-remainder rounding must guarantee sum == total_vus."""
    personas = [make_persona(f"p{i}", s, 3) for i, s in enumerate(shares)]
    allocated = ENGINE._distribute_vus(personas, total_vu)
    assert sum(allocated.values()) == total_vu


# ─── Pacing formula (auto) ────────────────────────────────────────────────────

def test_pacing_auto_formula():
    """pacing_sec = (N*resp + (N-1)*think) / 1000"""
    result = ENGINE._pacing_auto(vus=10, step_count=3, mean_resp_ms=200.0, mean_think_ms=1000.0)
    expected_pacing_ms = 3 * 200.0 + 2 * 1000.0   # 2600 ms
    assert abs(result["pacing_sec"] - expected_pacing_ms / 1000.0) < 0.001


def test_pacing_auto_single_step_no_think_gaps():
    """A 1-step journey has 0 think gaps."""
    result = ENGINE._pacing_auto(vus=5, step_count=1, mean_resp_ms=300.0, mean_think_ms=2000.0)
    expected_pacing_sec = 300.0 / 1000.0
    assert abs(result["pacing_sec"] - expected_pacing_sec) < 0.001


# ─── TPS formula (auto) ──────────────────────────────────────────────────────

def test_tps_auto_formula():
    """target_tps = (vus / pacing_sec) * step_count"""
    vus, step_count, resp_ms, think_ms = 10, 3, 200.0, 1000.0
    result = ENGINE._pacing_auto(vus=vus, step_count=step_count, mean_resp_ms=resp_ms, mean_think_ms=think_ms)
    expected_tps = (vus / result["pacing_sec"]) * step_count
    assert abs(result["target_tps"] - expected_tps) < 0.0001


# ─── TPS-lock mode ───────────────────────────────────────────────────────────

def test_tps_lock_total_equals_observed():
    """sum(persona_txn_tps) must equal observed_tps."""
    personas = [
        make_persona("A", 50.0, 3),
        make_persona("B", 30.0, 5),
        make_persona("C", 20.0, 2),
    ]
    model = make_model(*personas)
    observed_tps = 12.889
    profile = ENGINE.run(
        persona_model=model,
        endpoint_stats=ENDPOINT_STATS,
        mode="manual",
        target_vu=500,
        observed_tps=observed_tps,
        ramp_up_min=10,
        steady_state_min=45,
        ramp_down_min=5,
    )
    total_tps = sum(a.target_tps for a in profile.allocations)
    assert abs(total_tps - observed_tps) < 0.01, f"Expected ~{observed_tps}, got {total_tps}"


def test_tps_lock_vu_count_does_not_inflate_tps():
    """Doubling VU count should produce the same overall_target_tps."""
    personas = [make_persona("A", 60.0, 3), make_persona("B", 40.0, 5)]
    model = make_model(*personas)
    observed_tps = 10.0

    profile_100 = ENGINE.run(model, ENDPOINT_STATS, "manual", 100, observed_tps, 10, 30, 5)
    profile_500 = ENGINE.run(model, ENDPOINT_STATS, "manual", 500, observed_tps, 10, 30, 5)

    assert abs(profile_100.overall_target_tps - observed_tps) < 0.01
    assert abs(profile_500.overall_target_tps - observed_tps) < 0.01


# ─── Ramp schedule ───────────────────────────────────────────────────────────

def _run_profile(ramp_up=10, steady=45, ramp_down=5, total_vu=500) -> LoadProfile:
    personas = [make_persona("A", 60.0, 3, 300), make_persona("B", 40.0, 2, 200)]
    model = make_model(*personas)
    return ENGINE.run(model, ENDPOINT_STATS, "manual", total_vu, 12.0, ramp_up, steady, ramp_down)


def test_ramp_schedule_starts_at_zero():
    profile = _run_profile()
    assert profile.ramp_schedule[0].total_vus == 0


def test_ramp_schedule_ends_at_zero():
    profile = _run_profile()
    assert profile.ramp_schedule[-1].total_vus == 0


def test_ramp_schedule_last_time_equals_total_sec():
    profile = _run_profile(ramp_up=10, steady=45, ramp_down=5)
    expected_total = (10 + 45 + 5) * 60
    assert profile.ramp_schedule[-1].time_sec == expected_total


def test_ramp_schedule_steady_state_constant_vus():
    ramp_up, steady, ramp_down = 10, 45, 5
    profile = _run_profile(ramp_up, steady, ramp_down, total_vu=400)
    ramp_up_sec = ramp_up * 60
    steady_end_sec = (ramp_up + steady) * 60
    steady_points = [
        p for p in profile.ramp_schedule
        if ramp_up_sec < p.time_sec <= steady_end_sec
    ]
    assert all(p.total_vus == profile.total_vus for p in steady_points), \
        "Steady-state points must all equal total_vus"


def test_total_duration_arithmetic():
    ramp_up, steady, ramp_down = 8, 30, 7
    profile = _run_profile(ramp_up, steady, ramp_down)
    expected = (ramp_up + steady + ramp_down) * 60
    assert profile.total_duration_sec == expected
    assert profile.ramp_up_sec + profile.steady_state_sec + profile.ramp_down_sec == expected
