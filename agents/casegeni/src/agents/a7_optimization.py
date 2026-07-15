from __future__ import annotations
from collections import defaultdict
import json
from src.agents.base import AgentBase
from src.llm.client import LLMClient


class A7Optimization(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A7 Optimization - Offline.updated.json")

    def _semantic_key(self, tc: dict) -> tuple[str, str, str]:
        layer = str(tc.get("test_case_layer", "")).strip().lower()
        scenario = str(tc.get("scenario_type", "")).strip().lower()
        title = str(tc.get("title", "")).strip().lower()
        expected = str(tc.get("expected_result", "")).strip().lower()
        text = f"{title} {expected}"
        text = " ".join(text.split())
        return layer, scenario, text

    def _score_for_group_selection(self, tc: dict) -> tuple[int, int, int, int]:
        priority_rank = {"P0": 3, "P1": 2, "P2": 1, "P3": 0}.get(str(tc.get("priority", "P2")), 1)
        steps_count = len(tc.get("steps") or [])
        data_count = len(tc.get("test_data") or [])
        expected_len = len(str(tc.get("expected_result", "") or ""))
        return priority_rank, steps_count, data_count, expected_len

    def _make_llm_client(self, llm_config: dict | None) -> LLMClient | None:
        cfg = llm_config or {}
        client = LLMClient(
            model=cfg.get("model", ""),
            api_key=cfg.get("api_key", ""),
            base_url=cfg.get("base_url", ""),
            temperature=0.0,
            max_tokens=min(int(cfg.get("max_tokens", 4096)), 4096),
            use_json_format=cfg.get("use_json_format", True),
            ssl_verify=cfg.get("ssl_verify", True),
            provider=cfg.get("provider", "google"),
            auth_header=cfg.get("auth_header", "Authorization"),
            auth_value=cfg.get("auth_value", f"Bearer {cfg.get('api_key', '')}"),
            token_key=cfg.get("token_key", "max_tokens"),
            api_version=cfg.get("api_version", ""),
        )
        if not client.is_configured():
            return None
        return client

    def _dedupe_semantic_llm(self, test_cases: list[dict], llm_config: dict | None) -> list[dict]:
        if len(test_cases) <= 1:
            return test_cases

        client = self._make_llm_client(llm_config)
        if client is None:
            return test_cases

        slim = []
        by_id = {}
        for tc in test_cases:
            tc_id = str(tc.get("test_case_id", ""))
            if not tc_id:
                continue
            by_id[tc_id] = tc
            slim.append({
                "test_case_id": tc_id,
                "story_id": tc.get("story_id", ""),
                "ac_id": tc.get("ac_id", ""),
                "layer": tc.get("test_case_layer", ""),
                "scenario_type": tc.get("scenario_type", ""),
                "priority": tc.get("priority", "P2"),
                "title": tc.get("title", ""),
                "expected_result": tc.get("expected_result", ""),
            })

        if len(slim) <= 1:
            return test_cases

        system = (
            "You are a QA optimizer. Deduplicate semantically similar test cases. "
            "Return strict JSON only with key keep_ids as an array of test_case_id strings. "
            "Keep exactly one best test for each duplicate intent cluster, preferring broader coverage and higher priority. "
            "Do not invent IDs."
        )
        user = json.dumps({
            "task": "semantic_deduplicate",
            "rules": [
                "Treat wording variations of same business intent as duplicates.",
                "If two tests validate same intent, keep one with richer steps/data/expected_result.",
                "Prefer priority P0>P1>P2>P3 when quality is similar.",
                "Do not dedupe across different layers unless intent and outcome are materially identical.",
            ],
            "test_cases": slim,
        }, ensure_ascii=False)

        try:
            payload = client.generate_json(system, user)
            keep_ids = payload.get("keep_ids") if isinstance(payload, dict) else None
            if not isinstance(keep_ids, list):
                return test_cases
            keep_set = {str(x).strip() for x in keep_ids if str(x).strip() in by_id}
            if not keep_set:
                return test_cases
            return [tc for tc in test_cases if str(tc.get("test_case_id", "")) in keep_set]
        except Exception:
            return test_cases

    def execute(self, test_cases: list[dict], max_test_count: int, max_per_ac: int = 10, llm_config: dict | None = None) -> dict:
        before = len(test_cases)
        deduped = []
        seen = set()
        for tc in test_cases:
            key = (tc["story_id"], tc["ac_id"], tc["scenario_type"], tc["test_case_layer"], tc.get("expected_result", "").lower()[:120])
            if key not in seen:
                deduped.append(tc)
                seen.add(key)

        # Semantic near-duplicate pass (LLM-based), after fast exact/rule dedupe.
        deduped = self._dedupe_semantic_llm(deduped, llm_config)

        _SCENARIO_ORDER = {"Positive": 0, "Smoke": 0, "Sanity": 1, "Negative": 2, "Edge Case": 3, "Exception Handling": 4}
        _LAYER_ORDER = {"UI": 0, "API": 1, "Database": 2, "ETL": 3}

        def rank(tc: dict) -> tuple:
            scenario_rank = _SCENARIO_ORDER.get(tc.get("scenario_type", ""), 5)
            layer_rank = _LAYER_ORDER.get(tc.get("test_case_layer", ""), 5)
            priority_rank = {"P0": 0, "P1": 1, "P2": 2, "P3": 3}.get(tc.get("priority", "P2"), 2)
            return (tc.get("story_id", ""), tc.get("ac_id", ""), scenario_rank, layer_rank, priority_rank, tc.get("title", ""))

        # Per-AC cap: group by AC, rank within each group, keep top max_per_ac
        ac_groups: dict = defaultdict(list)
        for tc in deduped:
            ac_groups[(tc.get("story_id", ""), tc.get("ac_id", ""))].append(tc)
        per_ac_selected: list = []
        for key in sorted(ac_groups.keys()):
            per_ac_selected.extend(sorted(ac_groups[key], key=rank)[:max_per_ac])

        optimized = sorted(per_ac_selected, key=rank)[:max_test_count]
        for tc in optimized:
            # Preserve test_type if already set by A5 LLM; default to Functional.
            tt = tc.get("test_type", "")
            if tt not in {"Functional", "Non-Functional"}:
                tt = "Functional"
            tc["test_type"] = tt
            # Leave execution_tags as-is; the pipeline normalises them to the
            # user-selected set after the full generation chain completes.
            # Only set a bare default here if tags are completely absent so that
            # downstream formatters never encounter a missing field.
            if not tc.get("execution_tags"):
                tc["execution_tags"] = []

        # Identify removed test cases BEFORE re-sequencing IDs, while the
        # original IDs from A5 are still intact on all dict objects.
        deduped_ids = {tc["test_case_id"] for tc in deduped}
        kept_original_ids = {tc["test_case_id"] for tc in optimized}

        # Build per-AC removed TC list for downstream traceability enrichment
        removed_by_ac: dict[str, list] = defaultdict(list)
        for tc in test_cases:
            if tc["test_case_id"] not in kept_original_ids:
                ac_key = str(tc.get("ac_id", ""))
                if tc["test_case_id"] not in deduped_ids:
                    reason = "Duplicate — identical scenario/layer/outcome already represented by a retained test"
                else:
                    reason = "Priority cap — lower-priority variant within this AC; higher-coverage tests were retained"
                removed_by_ac[ac_key].append({
                    "id": tc["test_case_id"],
                    "title": tc.get("title", ""),
                    "layer": tc.get("test_case_layer", ""),
                    "priority": tc.get("priority", ""),
                    "scenario": tc.get("scenario_type", ""),
                    "reason": reason,
                })

        # Re-sequence IDs so the final list is always TC00001 … TC000N with no gaps.
        # A5 assigned IDs before optimization; after removals the numbers would
        # otherwise have gaps (e.g. TC00001, TC00003, TC00007 …).
        for new_idx, tc in enumerate(optimized, start=1):
            tc["test_case_id"] = f"TC{new_idx:05d}"

        dedup_removed = before - len(deduped)
        rank_removed = len(deduped) - len(optimized)
        dedup_pct = round((dedup_removed / before) * 100, 2) if before else 0
        rank_pct = round((rank_removed / before) * 100, 2) if before else 0

        p12 = [x for x in deduped if x.get("priority") in {"P0", "P1"}]
        return {
            "test_cases_before_optimization": test_cases,
            "test_cases_after_optimization": optimized,
            "removed_by_ac": dict(removed_by_ac),
            "optimization_summary": {
                "tests_removed": max(0, before - len(optimized)),
                "reduction_percent": round(((before - len(optimized)) / before) * 100, 2) if before else 0,
                "deduplication_reduction_percent": dedup_pct,
                "priority_scoring_reduction_percent": rank_pct,
                "smoke_count": sum(1 for x in optimized if "Smoke" in (x.get("execution_tags") or [])),
                "functional_count": sum(1 for x in optimized if x.get("test_type") == "Functional"),
                "non_functional_count": sum(1 for x in optimized if x.get("test_type") == "Non-Functional"),
                "critical_coverage_preserved": "Yes" if all(any(o["test_case_id"] == p["test_case_id"] for o in optimized) for p in p12[: min(len(p12), len(optimized))]) else "No",
            },
        }
