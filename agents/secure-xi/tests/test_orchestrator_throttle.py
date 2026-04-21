from __future__ import annotations

import unittest
from unittest.mock import patch

from security_framework.orchestrator import SecurityOrchestrator


class OrchestratorThrottleTests(unittest.TestCase):
    def test_throttle_disabled_for_deterministic_mode(self) -> None:
        orch = SecurityOrchestrator()
        value = orch._agent_throttle_seconds(
            llm_mode="deterministic",
            llm_provider="openai",
            llm_model="",
        )
        self.assertEqual(value, 0.0)

    def test_grok_heavy_model_gets_higher_default_throttle(self) -> None:
        orch = SecurityOrchestrator()
        with patch.dict("os.environ", {}, clear=False):
            heavy = orch._agent_throttle_seconds(
                llm_mode="llm_only",
                llm_provider="grok",
                llm_model="grok-3-fast",
            )
            light = orch._agent_throttle_seconds(
                llm_mode="llm_only",
                llm_provider="grok",
                llm_model="grok-3-mini",
            )
        self.assertGreater(heavy, light)
        self.assertGreater(light, 0.0)

    def test_explicit_env_throttle_override_is_respected(self) -> None:
        orch = SecurityOrchestrator()
        with patch.dict("os.environ", {"LLM_AGENT_THROTTLE_SECONDS": "2.75"}, clear=False):
            value = orch._agent_throttle_seconds(
                llm_mode="llm_only",
                llm_provider="grok",
                llm_model="grok-3-mini",
            )
        self.assertEqual(value, 2.75)


if __name__ == "__main__":
    unittest.main()
