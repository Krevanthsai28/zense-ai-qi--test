from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from run_pipeline import _build_llm_client
from security_framework.llm import default_timeout_for_provider


class RunPipelineLlmBuildTests(unittest.TestCase):
    def test_grok_provider_uses_env_key_when_flag_not_passed(self) -> None:
        args = SimpleNamespace(
            llm_provider="grok",
            llm_model="",
            llm_api_key="",
            llm_base_url="",
            llm_timeout=45,
        )
        with patch.dict(
            "os.environ",
            {
                "GROK_API_KEY": "xai_from_env",
                "GROK_MODEL": "grok-3-mini",
            },
            clear=False,
        ):
            client = _build_llm_client(args)
            self.assertIsNotNone(client)
            self.assertEqual(client.config.normalized_provider, "grok")
            self.assertEqual(client.config.api_key, "xai_from_env")
            self.assertTrue(client.is_enabled)

    def test_cli_flag_overrides_env_values(self) -> None:
        args = SimpleNamespace(
            llm_provider="grok",
            llm_model="grok-3-fast",
            llm_api_key="xai_from_cli",
            llm_base_url="https://api.x.ai/v1",
            llm_timeout=45,
        )
        with patch.dict(
            "os.environ",
            {
                "GROK_API_KEY": "xai_from_env",
                "GROK_MODEL": "grok-3-mini",
            },
            clear=False,
        ):
            client = _build_llm_client(args)
            self.assertIsNotNone(client)
            self.assertEqual(client.config.api_key, "xai_from_cli")
            self.assertEqual(client.config.model, "grok-3-fast")
            self.assertEqual(client.config.base_url, "https://api.x.ai/v1")

    def test_ollama_cli_provider_uses_env_command_and_model(self) -> None:
        args = SimpleNamespace(
            llm_provider="ollama_cli",
            llm_model="",
            llm_api_key="",
            llm_base_url="",
            llm_timeout=0,
        )
        with patch.dict(
            "os.environ",
            {
                "OLLAMA_MODEL": "qwen2.5-coder:7b",
                "OLLAMA_CLI_CMD": "ollama run {model}",
            },
            clear=False,
        ):
            client = _build_llm_client(args)
            self.assertIsNotNone(client)
            self.assertEqual(client.config.normalized_provider, "ollama_cli")
            self.assertEqual(client.config.model, "qwen2.5-coder:7b")
            self.assertEqual(client.config.base_url, "ollama run {model}")
            self.assertEqual(client.config.timeout_seconds, default_timeout_for_provider("ollama_cli"))
            self.assertEqual(client.config.api_key, "")
            self.assertTrue(client.is_enabled)


if __name__ == "__main__":
    unittest.main()
