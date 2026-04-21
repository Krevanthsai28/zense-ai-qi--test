from __future__ import annotations

import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from security_framework.jira import JiraConfig, JiraConnector
from security_framework.local_docs import build_payload_from_document_text, load_payload_from_local_path


class SourceIngestionTests(unittest.TestCase):
    def test_local_document_builder_extracts_endpoints_and_stack(self) -> None:
        text = """
        Wallet API Security Story
        Implement /v1/wallet/transfer endpoint for public users.
        - OAuth2 authentication required
        - Rate limiting enabled
        Stack: python fastapi kubernetes aws
        """
        payload = build_payload_from_document_text(text, source_id="wallet_story.md")

        self.assertEqual(payload["artifact_type"], "api")
        self.assertIn("/v1/wallet/transfer", payload["api_inventory"])
        self.assertIn("python", payload["tech_stack"]["languages"])
        self.assertIn("fastapi", payload["tech_stack"]["frameworks"])
        self.assertTrue(payload["security_context"]["internet_exposed"])

    def test_local_document_loader_from_path_json_passthrough(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "payload.json"
            path.write_text('{"source_type":"custom","summary":"x","description":"y"}')
            payload = load_payload_from_local_path(str(path))
            self.assertEqual(payload["source_type"], "custom")

    def test_local_document_loader_supports_pdf_upload(self) -> None:
        with patch("security_framework.local_docs._extract_pdf_text", return_value="API /v1/payments Python FastAPI OAuth2 AWS"):
            from security_framework.local_docs import load_payload_from_uploaded_file

            payload = load_payload_from_uploaded_file("spec.pdf", b"%PDF-1.4 fake")
            self.assertIn("/v1/payments", payload["api_inventory"])
            self.assertIn("python", payload["tech_stack"]["languages"])
            self.assertIn("fastapi", payload["tech_stack"]["frameworks"])

    def test_local_document_loader_supports_url(self) -> None:
        class _Resp:
            headers = {"content-type": "text/html; charset=utf-8"}
            text = "<html><body>Public API /v1/accounts uses Python FastAPI on AWS with OAuth2</body></html>"
            content = b""

            def raise_for_status(self) -> None:
                return None

        with patch("security_framework.local_docs.requests.get", return_value=_Resp()):
            payload = load_payload_from_local_path("https://example.com/security-notes")
            self.assertIn("/v1/accounts", payload["api_inventory"])
            self.assertIn("python", payload["tech_stack"]["languages"])
            self.assertIn("fastapi", payload["tech_stack"]["frameworks"])

    def test_github_repo_url_runs_repo_security_intake_scan(self) -> None:
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w") as zf:
            zf.writestr("acme-repo-main/README.md", "Payments API service for public users with OAuth2.")
            zf.writestr("acme-repo-main/requirements.txt", "fastapi==0.110.0\nrequests==2.31.0\n")
            zf.writestr("acme-repo-main/src/app.py", "API_KEY='demo_key_123456789012'\n@app.get('/v1/payments')\n")

        archive_bytes = archive.getvalue()

        class _Resp:
            def __init__(self, *, status: int = 200, headers: dict | None = None, text: str = "", content: bytes = b"", json_body: dict | None = None) -> None:
                self.status_code = status
                self.headers = headers or {}
                self.text = text
                self.content = content
                self._json_body = json_body or {}

            def raise_for_status(self) -> None:
                if self.status_code >= 400:
                    raise RuntimeError(f"http {self.status_code}")

            def json(self) -> dict:
                return self._json_body

        def _mock_get(url: str, **kwargs):  # noqa: ANN001
            if url == "https://api.github.com/repos/acme/payments":
                return _Resp(
                    json_body={
                        "default_branch": "main",
                        "private": False,
                        "description": "Acme payments API",
                    }
                )
            if url == "https://api.github.com/repos/acme/payments/zipball/main":
                return _Resp(content=archive_bytes)
            raise AssertionError(f"Unexpected URL: {url}")

        with patch("security_framework.local_docs.requests.get", side_effect=_mock_get):
            payload = load_payload_from_local_path("https://github.com/acme/payments")
            self.assertEqual(payload["source_type"], "github")
            self.assertEqual(payload["application_name"], "payments")
            self.assertEqual(payload["project"], "acme")
            self.assertIn("/v1/payments", payload["api_inventory"])
            self.assertIn("python", payload["tech_stack"]["languages"])
            self.assertIn("fastapi", payload["tech_stack"]["frameworks"])
            self.assertIn("github-repo-scan", payload["tags"])
            self.assertIn("secret-indicator-detected", payload["tags"])

    def test_jira_issue_parser(self) -> None:
        issue = {
            "key": "SEC-100",
            "fields": {
                "summary": "Add transfer API endpoint",
                "description": {
                    "type": "doc",
                    "content": [
                        {"type": "paragraph", "content": [{"type": "text", "text": "Expose /v1/transfer for public app"}]}
                    ],
                },
                "project": {"key": "SEC", "name": "SecurityProgram"},
                "labels": ["public", "pci", "critical"],
                "components": [{"name": "PaymentsCore"}],
                "customfield_10001": ["JWT required", "MFA for admin"],
            },
        }

        connector = JiraConnector(
            JiraConfig(
                base_url="https://example.atlassian.net",
                bearer_token="token",
                acceptance_fields=["customfield_10001"],
            )
        )
        payload = connector.issue_to_payload(issue)
        self.assertEqual(payload["source_type"], "jira")
        self.assertEqual(payload["project"], "SEC")
        self.assertIn("/v1/transfer", payload["api_inventory"])
        self.assertEqual(payload["security_context"]["data_classification"], "restricted")


if __name__ == "__main__":
    unittest.main()
