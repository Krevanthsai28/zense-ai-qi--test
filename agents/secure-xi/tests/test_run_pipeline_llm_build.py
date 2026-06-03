from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from run_pipeline import _build_llm_client


class RunPipelineLlmBuildTests(unittest.TestCase):
    def test_groq_provider_uses_env_key_when_flag_not_passed(self) -> None:
        args = SimpleNamespace(
            llm_provider="groq",
            llm_model="",
            llm_api_key="",
            llm_base_url="",
            llm_timeout=45,
        )
        with patch.dict(
            "os.environ",
            {
                "GROQ_API_KEY": "gsk_from_env",
                "GROQ_MODEL": "llama-3.1-8b-instant",
            },
            clear=False,
        ):
            client = _build_llm_client(args)
            self.assertIsNotNone(client)
            self.assertEqual(client.config.normalized_provider, "groq")
            self.assertEqual(client.config.api_key, "gsk_from_env")
            self.assertTrue(client.is_enabled)

    def test_cli_flag_overrides_env_values(self) -> None:
        args = SimpleNamespace(
            llm_provider="groq",
            llm_model="openai/gpt-oss-20b",
            llm_api_key="gsk_from_cli",
            llm_base_url="https://api.groq.com/openai/v1",
            llm_timeout=45,
        )
        with patch.dict(
            "os.environ",
            {
                "GROQ_API_KEY": "gsk_from_env",
                "GROQ_MODEL": "llama-3.1-8b-instant",
            },
            clear=False,
        ):
            client = _build_llm_client(args)
            self.assertIsNotNone(client)
            self.assertEqual(client.config.api_key, "gsk_from_cli")
            self.assertEqual(client.config.model, "openai/gpt-oss-20b")
            self.assertEqual(client.config.base_url, "https://api.groq.com/openai/v1")

    def test_ollama_cli_provider_uses_env_command_and_model(self) -> None:
        args = SimpleNamespace(
            llm_provider="ollama_cli",
            llm_model="",
            llm_api_key="",
            llm_base_url="",
            llm_timeout=45,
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
            self.assertEqual(client.config.api_key, "")
            self.assertTrue(client.is_enabled)


if __name__ == "__main__":
    unittest.main()
