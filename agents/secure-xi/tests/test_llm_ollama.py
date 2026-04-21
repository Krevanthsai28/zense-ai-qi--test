from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

from security_framework.llm import LlmClient, LlmConfig


class OllamaLlmClientTests(unittest.TestCase):
    @patch("security_framework.llm.subprocess.run")
    def test_generate_json_uses_ollama_cli_and_parses_response(self, run_mock: MagicMock) -> None:
        run_mock.return_value = MagicMock(returncode=0, stdout='{"notes":["ok"]}', stderr="")
        client = LlmClient(
            LlmConfig(
                provider="ollama_cli",
                model="qwen2.5-coder:7b",
                base_url="ollama run {model}",
                timeout_seconds=5,
            )
        )

        result = client.generate_json(system_prompt="sys", user_prompt="user", max_tokens=200)

        self.assertEqual(result.get("notes"), ["ok"])
        self.assertEqual(result.get("_provider"), "ollama_cli")
        command = run_mock.call_args.args[0]
        self.assertEqual(command[:3], ["ollama", "run", "qwen2.5-coder:7b"])
        self.assertGreaterEqual(len(command), 4)


if __name__ == "__main__":
    unittest.main()
