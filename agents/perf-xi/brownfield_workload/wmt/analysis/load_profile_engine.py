"""
Load Profile Engine
===================
Computes VU distribution, pacing, and ramp schedule from a PersonaModel.

Two modes
---------
auto   — VU count per persona comes from Little's Law (persona_engine already
         computed concurrency_vu).  Pacing is derived from observed response
         times and think times.
manual — User specifies total_vu and observed_tps.  VUs are distributed by
         traffic share (largest-remainder rounding).  Pacing is TPS-locked so
         the total throughput never exceeds observed_tps regardless of VU count.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import List, Dict, Optional

from wmt.analysis.persona_engine import PersonaModel, PersonaJourney


# ─── Output data models ───────────────────────────────────────────────────────

@dataclass
class PersonaAllocation:
    name: str
    traffic_share_pct: float
    allocated_vus: int
    pacing_sec: float
    iteration_rate: float          # journey completions per second
    target_tps: float              # HTTP transactions per second
    recommended_think_ms: float    # effective think time used in the test script
    gaussian_think_ms: float       # Gaussian timer value: mean + σ_factor × std  [ms]
    think_time_mean_ms: float      # observed mean think time
    think_time_std_ms: float       # observed std-dev think time
    journey_steps: List[str]
    step_count: int


@dataclass
class RampSchedulePoint:
    time_sec: int
    total_vus: int


@dataclass
class LoadProfile:
    mode: str                                    # "auto" | "manual"
    total_vus: int
    ramp_up_sec: int
    steady_state_sec: int
    ramp_down_sec: int
    total_duration_sec: int
    overall_target_tps: float
    observed_tps_used: float
    think_sigma_factor: float = 0.0              # Gaussian σ factor applied (0 = mean only)
    think_override_min_ms: Optional[float] = None  # custom range lower bound (ms)
    think_override_max_ms: Optional[float] = None  # custom range upper bound (ms)
    allocations: List[PersonaAllocation] = field(default_factory=list)
    ramp_schedule: List[RampSchedulePoint] = field(default_factory=list)


# ─── Engine ───────────────────────────────────────────────────────────────────

class LoadProfileEngine:
    """Stateless engine — call run() with all inputs, receive a LoadProfile."""

    # ── VU distribution ───────────────────────────────────────────────────────

    @staticmethod
    def _distribute_vus(
        personas: List[PersonaJourney],
        total_vus: int,
    ) -> Dict[str, int]:
        """
        Largest-remainder rounding.
        Guarantees sum(allocated_vus) == total_vus for any share distribution.
        """
        if not personas:
            return {}
        raw = {p.name: (p.traffic_share / 100.0) * total_vus for p in personas}
        floored = {name: int(math.floor(v)) for name, v in raw.items()}
        remainder = {name: raw[name] - floored[name] for name in raw}
        deficit = total_vus - sum(floored.values())
        # Give 1 extra VU to the personas with the largest remainders.
        sorted_names = sorted(remainder, key=remainder.__getitem__, reverse=True)
        for name in sorted_names[:deficit]:
            floored[name] += 1
        return floored

    # ── Mean endpoint stats helpers ───────────────────────────────────────────

    @staticmethod
    def _mean_think(persona: PersonaJourney) -> float:
        """Return the mean think time in ms across all endpoints for the persona."""
        times = [v['mean_ms'] for v in persona.think_times.values() if 'mean_ms' in v]
        return sum(times) / len(times) if times else 1000.0

    @staticmethod
    def _std_think(persona: PersonaJourney) -> float:
        stds = [v.get('std_ms', 0.0) for v in persona.think_times.values()]
        return sum(stds) / len(stds) if stds else 0.0

    @staticmethod
    def _mean_resp(persona: PersonaJourney,
                   endpoint_stats: List[Dict]) -> float:
        """
        Average response time in ms for the endpoints in this persona's dominant path.
        Falls back to 200 ms if no matching endpoint data exists.
        """
        ep_map = {e['endpoint']: e.get('mean_ms', 200.0) for e in endpoint_stats}
        resps = [ep_map.get(ep, 200.0) for ep in persona.dominant_path]
        return sum(resps) / len(resps) if resps else 200.0

    # ── Auto mode pacing ──────────────────────────────────────────────────────

    @staticmethod
    def _pacing_auto(
        vus: int,
        step_count: int,
        mean_resp_ms: float,
        mean_think_ms: float,
        std_think_ms: float = 0.0,
        sigma_factor: float = 0.0,
    ) -> dict:
        """
        Gaussian Timer pacing:
          effective_think = mean_think + sigma_factor × std_think  [ms]
          pacing_sec = (N_steps × mean_resp + (N_steps − 1) × effective_think) / 1000

        sigma_factor = 0.0    → mean only (current / baseline behaviour)
        sigma_factor = 1.0    → 84th-percentile think time
        sigma_factor = 1.645  → 95th-percentile think time (recommended safety buffer)
        sigma_factor = 2.0    → 97.7th-percentile think time (conservative)

        Think time slots appear between steps only (N−1 gaps, not after the last step).
        """
        effective_think = mean_think_ms + sigma_factor * std_think_ms
        think_gaps = max(0, step_count - 1)
        pacing_ms = step_count * mean_resp_ms + think_gaps * effective_think
        pacing_sec = max(0.001, pacing_ms / 1000.0)
        iteration_rate = vus / pacing_sec
        target_tps = iteration_rate * step_count
        return {
            'pacing_sec': round(pacing_sec, 4),
            'iteration_rate': round(iteration_rate, 6),
            'target_tps': round(target_tps, 6),
            'recommended_think_ms': round(effective_think, 1),
            'gaussian_think_ms': round(effective_think, 1),
        }

    # ── TPS-locked pacing (manual mode) ──────────────────────────────────────

    @staticmethod
    def _pacing_tps_locked(
        vus: int,
        step_count: int,
        observed_tps: float,
        traffic_share_pct: float,
        mean_resp_ms: float,
    ) -> dict:
        """
        Fix the throughput at the observed production TPS.
        Deriving pacing and recommended think time from VU count + TPS constraint.

        persona_txn_tps = observed_tps × traffic_share / 100
        iter_rate       = persona_txn_tps / step_count
        pacing_sec      = vus / iter_rate
        rec_think_ms    = max(0, (pacing_sec × 1000 − N × mean_resp) / think_gaps)
        """
        persona_txn_tps = observed_tps * traffic_share_pct / 100.0
        # Avoid division by zero.
        iter_rate = (persona_txn_tps / step_count) if step_count > 0 else 0.0
        pacing_sec = (vus / iter_rate) if iter_rate > 0 else 0.0

        think_gaps = max(1, step_count - 1)
        rec_think_ms = max(
            0.0,
            (pacing_sec * 1000.0 - step_count * mean_resp_ms) / think_gaps,
        )
        return {
            'persona_txn_tps': round(persona_txn_tps, 6),
            'pacing_sec': round(pacing_sec, 4),
            'iteration_rate': round(iter_rate, 6),
            'target_tps': round(persona_txn_tps, 6),
            'recommended_think_ms': round(rec_think_ms, 1),
        }

    # ── Ramp schedule ─────────────────────────────────────────────────────────

    @staticmethod
    def _ramp_schedule(
        total_vus: int,
        ramp_up_sec: int,
        steady_state_sec: int,
        ramp_down_sec: int,
        interval: int = 30,
    ) -> List[RampSchedulePoint]:
        """
        Build a three-phase VU ramp schedule at `interval`-second granularity.
        Always starts at 0 VUs (time=0) and ends at 0 VUs (time=total_sec).
        """
        total_sec = ramp_up_sec + steady_state_sec + ramp_down_sec
        steady_start = ramp_up_sec
        steady_end = ramp_up_sec + steady_state_sec
        schedule: List[RampSchedulePoint] = []

        # Phase 1 — Ramp-up
        t = 0
        while t <= ramp_up_sec:
            vus = round(total_vus * t / ramp_up_sec) if ramp_up_sec > 0 else total_vus
            schedule.append(RampSchedulePoint(time_sec=int(t), total_vus=int(vus)))
            if t == ramp_up_sec:
                break
            t = min(t + interval, ramp_up_sec)

        # Phase 2 — Steady state
        t = ramp_up_sec + interval
        while t <= steady_end:
            schedule.append(RampSchedulePoint(time_sec=int(t), total_vus=total_vus))
            if t == steady_end:
                break
            t = min(t + interval, steady_end)

        # Phase 3 — Ramp-down
        t = steady_end + interval
        while t < total_sec:
            elapsed_down = t - steady_end
            vus = round(total_vus * (1.0 - elapsed_down / ramp_down_sec)) if ramp_down_sec > 0 else 0
            vus = max(0, vus)
            schedule.append(RampSchedulePoint(time_sec=int(t), total_vus=int(vus)))
            t = min(t + interval, total_sec)

        # Final point — always 0 VUs at total_sec
        if not schedule or schedule[-1].time_sec != total_sec:
            schedule.append(RampSchedulePoint(time_sec=int(total_sec), total_vus=0))
        else:
            schedule[-1] = RampSchedulePoint(time_sec=int(total_sec), total_vus=0)

        return schedule

    # ── Main entry point ──────────────────────────────────────────────────────

    def run(
        self,
        persona_model: PersonaModel,
        endpoint_stats: List[Dict],
        mode: str,
        target_vu: Optional[int],
        observed_tps: float,
        ramp_up_min: float,
        steady_state_min: float,
        ramp_down_min: float,
        ramp_interval_sec: int = 30,
        think_sigma_factor: float = 0.0,
        think_override_min_ms: Optional[float] = None,
        think_override_max_ms: Optional[float] = None,
    ) -> LoadProfile:
        """
        Parameters
        ----------
        persona_model          PersonaModel produced by PersonaEngine.
        endpoint_stats         List of endpoint dicts with 'endpoint' and 'mean_ms'.
        mode                   "auto" | "manual"
        target_vu              Required in manual mode; ignored in auto.
        observed_tps           Production TPS used in TPS-locked calculations.
        ramp_up_min            Ramp-up phase duration (minutes).
        steady_state_min       Steady-state phase duration (minutes).
        ramp_down_min          Ramp-down phase duration (minutes).
        ramp_interval_sec      Granularity of ramp schedule (default 30 s).
        think_sigma_factor     Gaussian σ multiplier on std_think (0 = mean only).
        think_override_min_ms  Override trace think times with a custom range lower bound (ms).
        think_override_max_ms  Override trace think times with a custom range upper bound (ms).
                               When both are provided: mean=(min+max)/2, std=(max-min)/2.
        """
        # ── Resolve custom think time override ─────────────────────────────
        _override_mean: Optional[float] = None
        _override_std: Optional[float] = None
        if think_override_min_ms is not None and think_override_max_ms is not None:
            lo = min(think_override_min_ms, think_override_max_ms)
            hi = max(think_override_min_ms, think_override_max_ms)
            _override_mean = (lo + hi) / 2.0
            _override_std  = (hi - lo) / 2.0  # 1σ covers the full [lo, hi] range
        personas = persona_model.personas
        ramp_up_sec = int(ramp_up_min * 60)
        steady_state_sec = int(steady_state_min * 60)
        ramp_down_sec = int(ramp_down_min * 60)
        total_sec = ramp_up_sec + steady_state_sec + ramp_down_sec

        if mode == 'auto':
            # Derive per-persona VU count from observed_tps at Gaussian-adjusted pacing.
            # Using effective_think = mean + sigma_factor × std so the VU count already
            # accounts for the think time percentile chosen by the user.
            #
            #   effective_think = mean_think + sigma_factor × std_think
            #   pacing_sec      = (N_steps × mean_resp + (N_steps-1) × effective_think) / 1000
            #   persona_txn_tps = observed_tps × traffic_share / 100
            #   iter_rate       = persona_txn_tps / step_count
            #   vus             = max(1, round(iter_rate × pacing_sec))
            vu_map: dict = {}
            for p in personas:
                _sc = max(1, len(p.dominant_path))
                _resp = self._mean_resp(p, endpoint_stats)
                _think = _override_mean if _override_mean is not None else self._mean_think(p)
                _std   = _override_std  if _override_std  is not None else self._std_think(p)
                _effective_think = _think + think_sigma_factor * _std  # Gaussian effective think
                _pacing_sec = max(0.001, (_sc * _resp + max(0, _sc - 1) * _effective_think) / 1000.0)
                _persona_tps = observed_tps * p.traffic_share / 100.0
                _iter_rate = _persona_tps / _sc if _sc > 0 else 0.0
                vu_map[p.name] = max(1, round(_iter_rate * _pacing_sec))
            total_vus = max(1, sum(vu_map.values()))
        else:
            total_vus = max(1, target_vu or 1)
            # Distribute VUs by traffic share (largest-remainder rounding).
            vu_map = self._distribute_vus(personas, total_vus)

        allocations: List[PersonaAllocation] = []
        total_target_tps = 0.0

        for p in personas:
            vus = vu_map.get(p.name, 0)
            step_count = max(1, len(p.dominant_path))
            mean_resp  = self._mean_resp(p, endpoint_stats)
            # Use custom override if provided, otherwise fall back to trace-observed values.
            mean_think = _override_mean if _override_mean is not None else self._mean_think(p)
            std_think  = _override_std  if _override_std  is not None else self._std_think(p)
            # Gaussian effective think time (same formula as VU calculation above).
            gaussian_think = mean_think + think_sigma_factor * std_think

            if mode == 'auto':
                pacing = self._pacing_auto(
                    vus, step_count, mean_resp, mean_think, std_think, think_sigma_factor
                )
                # The VU count is an integer approximation (round() introduces up
                # to 0.5 VU error).  Overwrite back-calculated TPS/iter_rate with
                # the exact targets derived from observed_tps × traffic_share so
                # that the report always shows the user's configured throughput,
                # not the slightly-off integer-rounded value.
                _exact_tps = round(observed_tps * p.traffic_share / 100.0, 6)
                pacing['target_tps'] = _exact_tps
                pacing['iteration_rate'] = (
                    round(_exact_tps / step_count, 6) if step_count > 0 else 0.0
                )
            else:
                pacing = self._pacing_tps_locked(
                    vus, step_count, observed_tps, p.traffic_share, mean_resp
                )

            total_target_tps += pacing['target_tps']
            allocations.append(PersonaAllocation(
                name=p.name,
                traffic_share_pct=p.traffic_share,
                allocated_vus=vus,
                pacing_sec=pacing['pacing_sec'],
                iteration_rate=pacing['iteration_rate'],
                target_tps=pacing['target_tps'],
                recommended_think_ms=pacing['recommended_think_ms'],
                gaussian_think_ms=round(gaussian_think, 1),
                # Store the source: if overridden, the raw trace values are replaced.
                think_time_mean_ms=round(mean_think, 1),
                think_time_std_ms=round(std_think, 1),
                journey_steps=p.dominant_path,
                step_count=step_count,
            ))

        ramp_schedule = self._ramp_schedule(
            total_vus, ramp_up_sec, steady_state_sec, ramp_down_sec, ramp_interval_sec
        )

        return LoadProfile(
            mode=mode,
            total_vus=total_vus,
            ramp_up_sec=ramp_up_sec,
            steady_state_sec=steady_state_sec,
            ramp_down_sec=ramp_down_sec,
            total_duration_sec=total_sec,
            # In auto mode use the configured observed_tps directly (per-persona
            # totals already equal it via exact traffic_share math; avoids any
            # floating-point accumulation drift).
            overall_target_tps=round(observed_tps if mode == 'auto' else total_target_tps, 6),
            observed_tps_used=round(observed_tps, 6),
            think_sigma_factor=think_sigma_factor,
            think_override_min_ms=think_override_min_ms,
            think_override_max_ms=think_override_max_ms,
            allocations=allocations,
            ramp_schedule=ramp_schedule,
        )
