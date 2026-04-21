from __future__ import annotations

import unittest
from unittest.mock import patch

from security_framework.llm import (
    DEFAULT_MODELS,
    PROVIDER_MODEL_OPTIONS,
    LlmConfig,
    default_timeout_for_provider,
    resolve_timeout_seconds,
)


class LlmConfigTests(unittest.TestCase):
    def test_provider_model_options_include_default_model(self) -> None:
        for provider, default_model in DEFAULT_MODELS.items():
            if default_model:
                self.assertIn(default_model, PROVIDER_MODEL_OPTIONS.get(provider, []))

    def test_placeholder_key_is_not_enabled(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "claude",
                "LLM_MODEL": "claude-3-5-haiku-latest",
                "LLM_API_KEY": "your_real_api_key_here",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertFalse(cfg.enabled)

    def test_claude_uses_provider_specific_env_defaults(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "claude",
                "CLAUDE_API_KEY": "claude_test_key",
                "CLAUDE_MODEL": "claude-3-5-haiku-latest",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "claude")
            self.assertEqual(cfg.api_key, "claude_test_key")
            self.assertEqual(cfg.model, "claude-3-5-haiku-latest")
            self.assertTrue(cfg.enabled)

    def test_grok_uses_provider_specific_env_defaults(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "grok",
                "GROK_API_KEY": "xai_test_key",
                "GROK_MODEL": "grok-3-mini",
                "GROK_BASE_URL": "https://api.x.ai/v1",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "grok")
            self.assertEqual(cfg.api_key, "xai_test_key")
            self.assertEqual(cfg.model, "grok-3-mini")
            self.assertEqual(cfg.base_url, "https://api.x.ai/v1")
            self.assertTrue(cfg.enabled)

    def test_grok_auto_detects_when_grok_key_is_set(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "",
                "LLM_API_KEY": "",
                "OPENAI_API_KEY": "",
                "CLAUDE_API_KEY": "",
                "GROK_API_KEY": "xai_auto",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "grok")

    def test_copilot_cli_can_run_without_key_when_command_is_configured(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "copilot_cli",
                "LLM_MODEL": "",
                "LLM_BASE_URL": "copilot",
                "LLM_API_KEY": "",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertTrue(cfg.enabled)

    def test_ollama_cli_can_run_without_key_when_command_is_configured(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "ollama_cli",
                "LLM_MODEL": "qwen2.5-coder:7b",
                "LLM_BASE_URL": "ollama run {model}",
                "LLM_API_KEY": "",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "ollama_cli")
            self.assertTrue(cfg.enabled)

    def test_auto_detects_ollama_cli_when_ollama_env_is_set(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "",
                "LLM_API_KEY": "",
                "OPENAI_API_KEY": "",
                "GROK_API_KEY": "",
                "CLAUDE_API_KEY": "",
                "COPILOT_CLI_CMD": "",
                "OLLAMA_MODEL": "qwen2.5-coder:7b",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "ollama_cli")
            self.assertTrue(cfg.enabled)

    def test_provider_timeout_defaults_include_higher_ollama_timeout(self) -> None:
        self.assertGreater(default_timeout_for_provider("ollama_cli"), default_timeout_for_provider("openai"))

    def test_resolve_timeout_uses_provider_default_when_zero_or_invalid(self) -> None:
        ollama_default = default_timeout_for_provider("ollama_cli")
        self.assertEqual(resolve_timeout_seconds("ollama_cli", 0), ollama_default)
        self.assertEqual(resolve_timeout_seconds("ollama_cli", "invalid"), ollama_default)
        self.assertEqual(resolve_timeout_seconds("ollama_cli", 90), 90)


if __name__ == "__main__":
    unittest.main()
