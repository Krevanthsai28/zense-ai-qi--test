from __future__ import annotations

import unittest
from unittest.mock import patch

from security_framework.llm import DEFAULT_MODELS, PROVIDER_MODEL_OPTIONS, LlmConfig


class LlmConfigTests(unittest.TestCase):
    def test_provider_model_options_include_default_model(self) -> None:
        for provider, default_model in DEFAULT_MODELS.items():
            if default_model:
                self.assertIn(default_model, PROVIDER_MODEL_OPTIONS.get(provider, []))

    def test_placeholder_key_is_not_enabled(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "gemini",
                "LLM_MODEL": "gemini-1.5-flash",
                "LLM_API_KEY": "your_real_api_key_here",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertFalse(cfg.enabled)

    def test_openai_compatible_can_run_without_key(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "openai_compatible",
                "LLM_MODEL": "llama3.1",
                "LLM_BASE_URL": "http://localhost:11434/v1",
                "LLM_API_KEY": "",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertTrue(cfg.enabled)

    def test_groq_uses_provider_specific_env_defaults(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "groq",
                "GROQ_API_KEY": "gsk_test_key",
                "GROQ_MODEL": "llama-3.1-8b-instant",
                "GROQ_BASE_URL": "https://api.groq.com/openai/v1",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "groq")
            self.assertEqual(cfg.api_key, "gsk_test_key")
            self.assertEqual(cfg.model, "llama-3.1-8b-instant")
            self.assertEqual(cfg.base_url, "https://api.groq.com/openai/v1")
            self.assertTrue(cfg.enabled)

    def test_groq_auto_detects_when_groq_key_is_set(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "LLM_PROVIDER": "",
                "LLM_API_KEY": "",
                "OPENAI_API_KEY": "",
                "ANTHROPIC_API_KEY": "",
                "GEMINI_API_KEY": "",
                "GROQ_API_KEY": "gsk_auto",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "groq")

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
                "GROQ_API_KEY": "",
                "ANTHROPIC_API_KEY": "",
                "GEMINI_API_KEY": "",
                "COPILOT_CLI_CMD": "",
                "OPENAI_COMPATIBLE_BASE_URL": "",
                "OLLAMA_MODEL": "qwen2.5-coder:7b",
            },
            clear=False,
        ):
            cfg = LlmConfig.from_env()
            self.assertEqual(cfg.normalized_provider, "ollama_cli")
            self.assertTrue(cfg.enabled)


if __name__ == "__main__":
    unittest.main()
