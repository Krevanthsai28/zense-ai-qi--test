"""
Unit tests for PersonaEngine manual mode — spec §7 Persona Engine tests.
"""
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from datetime import datetime, timedelta
from wmt.analysis.persona_engine import PersonaEngine, JourneyDef, _is_subsequence
from wmt.models.trace_record import TraceRecord, SourceType, SignalType, QualityFlags


# ─── Helpers ─────────────────────────────────────────────────────────────────

def make_rec(
    session_id: str,
    endpoint: str,
    offset_sec: float = 0.0,
    duration_ms: float = 200.0,
    is_bot: bool = False,
) -> TraceRecord:
    base = datetime(2024, 1, 15, 9, 0, 0)
    return TraceRecord(
        timestamp=base + timedelta(seconds=offset_sec),
        endpoint=endpoint,
        duration_ms=duration_ms,
        status_code=200,
        source_type=SourceType.CSV,
        session_id=session_id,
        user_id=None,
        method="GET",
        payload_bytes=None,
        ip_address="1.2.3.4",
        user_agent="Mozilla/5.0",
        resolved_session_id=session_id,
        signal_used=SignalType.SESSION_ID,
        quality=QualityFlags(
            has_session_signal=True,
            has_user_signal=False,
            clock_skew_detected=False,
            is_synthetic=False,
            is_bot=is_bot,
        ),
    )


def build_session(session_id: str, endpoints: list[str]) -> list[TraceRecord]:
    """Build a sequence of TraceRecords simulating a user session."""
    return [make_rec(session_id, ep, offset_sec=i * 5.0) for i, ep in enumerate(endpoints)]


# ─── _is_subsequence ─────────────────────────────────────────────────────────

def test_subsequence_contiguous_match():
    assert _is_subsequence(["/a", "/b", "/c"], ["/a", "/b", "/c"]) is True


def test_subsequence_non_contiguous_match():
    assert _is_subsequence(["/a", "/c"], ["/a", "/b", "/c", "/d"]) is True


def test_subsequence_no_match():
    assert _is_subsequence(["/x", "/y"], ["/a", "/b", "/c"]) is False


def test_subsequence_empty_steps():
    assert _is_subsequence([], ["/a", "/b"]) is True


def test_subsequence_longer_than_path():
    assert _is_subsequence(["/a", "/b", "/c", "/d"], ["/a", "/b"]) is False


# ─── Bot filter ──────────────────────────────────────────────────────────────

def test_bot_filter_removes_flagged_records():
    records = (
        build_session("real_1", ["/home", "/products", "/cart", "/checkout"])
        + build_session("real_2", ["/home", "/products", "/cart", "/checkout"])
        + [make_rec("bot_session", "/home", is_bot=True)]
        + [make_rec("bot_session", "/products", offset_sec=5, is_bot=True)]
        + [make_rec("bot_session", "/cart", offset_sec=10, is_bot=True)]
    )
    journeys = [JourneyDef(persona="Buyer", steps=["/home", "/products", "/cart"], think_time_ms=2000)]
    engine = PersonaEngine(bot_filter=True, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    # bot_session should not appear as a matched session
    assert all(p.name != "bot_session" for p in model.personas)
    buyer = next((p for p in model.personas if p.name == "Buyer"), None)
    assert buyer is not None
    assert buyer.session_count == 2


# ─── Short session filter ─────────────────────────────────────────────────────

def test_short_session_filter():
    records = (
        build_session("long_1", ["/home", "/products", "/cart"])
        + build_session("long_2", ["/home", "/products", "/cart"])
        + [make_rec("short_1", "/home")]   # only 1 request — below min_session_len=2
    )
    journeys = [JourneyDef(persona="Shopper", steps=["/home", "/products"], think_time_ms=2000)]
    engine = PersonaEngine(bot_filter=False, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    shopper = next((p for p in model.personas if p.name == "Shopper"), None)
    assert shopper is not None
    assert shopper.session_count == 2  # short_1 must be excluded


# ─── Traffic share sum ───────────────────────────────────────────────────────

def test_traffic_share_sums_to_100():
    records = (
        build_session("s1", ["/home", "/category", "/product"])
        + build_session("s2", ["/home", "/category", "/product"])
        + build_session("s3", ["/cart", "/checkout", "/confirm"])
        + build_session("s4", ["/other", "/page"])
    )
    journeys = [
        JourneyDef(persona="Browser", steps=["/home", "/category"], think_time_ms=2000),
        JourneyDef(persona="Buyer",   steps=["/cart", "/checkout"], think_time_ms=3000),
    ]
    engine = PersonaEngine(bot_filter=False, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    total_share = sum(p.traffic_share for p in model.personas)
    assert abs(total_share - 100.0) < 0.5, f"Share sum={total_share}"


# ─── Uncategorised bucket ────────────────────────────────────────────────────

def test_unmatched_sessions_go_to_uncategorised():
    records = (
        build_session("matched_1", ["/home", "/products", "/cart"])
        + build_session("unmatched_1", ["/admin", "/settings"])
        + build_session("unmatched_2", ["/admin", "/users"])
    )
    journeys = [JourneyDef(persona="Shopper", steps=["/home", "/products"], think_time_ms=2000)]
    engine = PersonaEngine(bot_filter=False, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    uncategorised = next((p for p in model.personas if p.name == "Uncategorised"), None)
    assert uncategorised is not None
    assert uncategorised.session_count == 2


# ─── Little's Law VU ─────────────────────────────────────────────────────────

def test_littles_law_vu_at_least_one():
    records = build_session("s1", ["/home", "/products"])
    journeys = [JourneyDef(persona="Browser", steps=["/home", "/products"], think_time_ms=1000)]
    engine = PersonaEngine(bot_filter=False, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    for p in model.personas:
        assert p.concurrency_vu >= 1, f"concurrency_vu must be >= 1, got {p.concurrency_vu} for {p.name}"


# ─── Manual mode end-to-end ───────────────────────────────────────────────────

def test_manual_mode_persona_names_match_config():
    records = (
        build_session("s1", ["/home", "/category", "/product"])
        + build_session("s2", ["/home", "/category", "/product"])
        + build_session("s3", ["/cart", "/checkout", "/confirm"])
    )
    journeys = [
        JourneyDef(persona="Browsing User", steps=["/home", "/category", "/product"], think_time_ms=2000),
        JourneyDef(persona="Checkout User", steps=["/cart", "/checkout", "/confirm"], think_time_ms=5000),
    ]
    engine = PersonaEngine(bot_filter=False, min_session_len=2)
    model = engine.run(records, mode="manual", journeys=journeys)
    names = {p.name for p in model.personas}
    assert "Browsing User" in names
    assert "Checkout User" in names
