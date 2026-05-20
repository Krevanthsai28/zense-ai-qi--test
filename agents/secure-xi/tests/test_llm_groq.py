from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

import requests

from security_framework.llm import LlmClient, LlmConfig


class GroqLlmClientTests(unittest.TestCase):
    @patch("security_framework.llm.requests.post")
    def test_generate_json_uses_groq_provider_and_parses_response(self, post_mock: MagicMock) -> None:
        response = MagicMock(status_code=200)
        response.json.return_value = {"choices": [{"message": {"content": '{"notes":["ok"]}'}}]}
        post_mock.return_value = response

        client = LlmClient(
            LlmConfig(
                provider="groq",
                model="llama-3.1-8b-instant",
                api_key="gsk_test",
                base_url="https://api.groq.com/openai/v1",
                timeout_seconds=5,
            )
        )

        result = client.generate_json(system_prompt="sys", user_prompt="user", max_tokens=200)

        self.assertEqual(result.get("notes"), ["ok"])
        self.assertEqual(result.get("_provider"), "groq")
        self.assertEqual(post_mock.call_count, 1)
        endpoint = post_mock.call_args.args[0]
        headers = post_mock.call_args.kwargs["headers"]
        self.assertEqual(endpoint, "https://api.groq.com/openai/v1/chat/completions")
        self.assertEqual(headers.get("Authorization"), "Bearer gsk_test")

    @patch("security_framework.llm.random.uniform", return_value=0.0)
    @patch("security_framework.llm.sleep")
    @patch("security_framework.llm.requests.post")
    def test_generate_json_retries_on_429_and_recovers(
        self,
        post_mock: MagicMock,
        sleep_mock: MagicMock,
        _uniform_mock: MagicMock,
    ) -> None:
        rate_limited = MagicMock(status_code=429, headers={"Retry-After": "0"})
        rate_limited.raise_for_status.side_effect = requests.HTTPError(
            "429 Too Many Requests", response=rate_limited
        )
        ok = MagicMock(status_code=200, headers={})
        ok.json.return_value = {"choices": [{"message": {"content": '{"notes":["ok-after-retry"]}'}}]}
        post_mock.side_effect = [rate_limited, ok]

        client = LlmClient(
            LlmConfig(
                provider="groq",
                model="llama-3.1-8b-instant",
                api_key="gsk_test",
                base_url="https://api.groq.com/openai/v1",
                timeout_seconds=5,
                max_retries=2,
                retry_backoff_seconds=0.01,
            )
        )

        result = client.generate_json(system_prompt="sys", user_prompt="user", max_tokens=200)

        self.assertEqual(result.get("notes"), ["ok-after-retry"])
        self.assertEqual(result.get("_provider"), "groq")
        self.assertEqual(post_mock.call_count, 2)
        sleep_mock.assert_called_once()

    @patch("security_framework.llm.random.uniform", return_value=0.0)
    @patch("security_framework.llm.sleep")
    @patch("security_framework.llm.requests.post")
    def test_generate_json_returns_clear_error_when_rate_limited_after_retries(
        self,
        post_mock: MagicMock,
        _sleep_mock: MagicMock,
        _uniform_mock: MagicMock,
    ) -> None:
        rate_limited = MagicMock(status_code=429, headers={"Retry-After": "0"})
        rate_limited.raise_for_status.side_effect = requests.HTTPError(
            "429 Too Many Requests", response=rate_limited
        )
        post_mock.return_value = rate_limited

        client = LlmClient(
            LlmConfig(
                provider="groq",
                model="llama-3.1-8b-instant",
                api_key="gsk_test",
                base_url="https://api.groq.com/openai/v1",
                timeout_seconds=5,
                max_retries=1,
                retry_backoff_seconds=0.01,
            )
        )

        result = client.generate_json(system_prompt="sys", user_prompt="user", max_tokens=200)

        self.assertIn("_error", result)
        self.assertIn("Rate limited by groq", str(result.get("_error")))
        self.assertEqual(result.get("_provider"), "groq")


if __name__ == "__main__":
    unittest.main()
