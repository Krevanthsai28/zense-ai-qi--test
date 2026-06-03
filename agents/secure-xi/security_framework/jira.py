from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Optional

import requests

from security_framework.local_docs import (
    AUTH_KEYWORDS,
    ENDPOINT_RE,
    FRAMEWORK_KEYWORDS,
    INFRA_KEYWORDS,
    LANGUAGE_KEYWORDS,
)


def _detect_terms(text: str, mapping: Dict[str, str]) -> List[str]:
    low = text.lower()
    items: List[str] = []
    for marker, canonical in mapping.items():
        if marker in low and canonical not in items:
            items.append(canonical)
    return items


def _flatten_adf(node: Any) -> str:
    if node is None:
        return ""
    if isinstance(node, str):
        return node
    if isinstance(node, list):
        return "\n".join(part for part in (_flatten_adf(item) for item in node) if part)
    if isinstance(node, dict):
        text = node.get("text", "")
        content = node.get("content")
        extracted = _flatten_adf(content)
        if text and extracted:
            return f"{text}\n{extracted}"
        return text or extracted
    return str(node)


def _to_list(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        out: List[str] = []
        for item in value:
            if isinstance(item, dict):
                out.append(_flatten_adf(item).strip())
            else:
                out.append(str(item).strip())
        return [v for v in out if v]
    if isinstance(value, dict):
        text = _flatten_adf(value).strip()
        return [text] if text else []
    text = str(value).strip()
    return [text] if text else []


def _extract_acceptance_from_description(description_text: str) -> List[str]:
    lines = [line.strip(" -\t") for line in description_text.splitlines()]
    criteria: List[str] = []
    collecting = False
    for line in lines:
        low = line.lower()
        if "acceptance criteria" in low:
            collecting = True
            continue
        if collecting:
            if not line:
                if criteria:
                    break
                continue
            if re.match(r"^[A-Z][A-Za-z ]+:$", line):
                if criteria:
                    break
                continue
            if len(line) > 3:
                criteria.append(line)
    return criteria[:12]


@dataclass
class JiraConfig:
    base_url: str
    email: str = ""
    api_token: str = ""
    bearer_token: str = ""
    verify_ssl: bool = True
    acceptance_fields: List[str] = None

    @classmethod
    def from_env(cls) -> "JiraConfig":
        acceptance_fields_raw = os.getenv("JIRA_ACCEPTANCE_FIELDS", "")
        acceptance_fields = [f.strip() for f in acceptance_fields_raw.split(",") if f.strip()]
        verify_ssl = os.getenv("JIRA_VERIFY_SSL", "true").strip().lower() != "false"
        return cls(
            base_url=os.getenv("JIRA_BASE_URL", ""),
            email=os.getenv("JIRA_EMAIL", ""),
            api_token=os.getenv("JIRA_API_TOKEN", ""),
            bearer_token=os.getenv("JIRA_BEARER_TOKEN", ""),
            verify_ssl=verify_ssl,
            acceptance_fields=acceptance_fields,
        )

    def validate(self) -> None:
        if not self.base_url:
            raise ValueError("JIRA base URL is required")
        if not (self.bearer_token or (self.email and self.api_token)):
            raise ValueError("JIRA credentials required: bearer token OR email+api token")


class JiraConnector:
    def __init__(self, config: JiraConfig) -> None:
        self.config = config

    def _headers(self) -> Dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.config.bearer_token:
            headers["Authorization"] = f"Bearer {self.config.bearer_token}"
        return headers

    def _auth(self) -> Optional[tuple[str, str]]:
        if self.config.bearer_token:
            return None
        if self.config.email and self.config.api_token:
            return (self.config.email, self.config.api_token)
        return None

    def fetch_issue(self, issue_key: str) -> Dict[str, Any]:
        self.config.validate()
        endpoint = f"{self.config.base_url.rstrip('/')}/rest/api/3/issue/{issue_key}"
        response = requests.get(
            endpoint,
            headers=self._headers(),
            auth=self._auth(),
            timeout=45,
            verify=self.config.verify_ssl,
        )
        response.raise_for_status()
        return response.json()

    def issue_to_payload(self, issue: Dict[str, Any]) -> Dict[str, Any]:
        fields = issue.get("fields", {})
        key = issue.get("key", "ISSUE_UNKNOWN")

        summary = fields.get("summary", "")
        description_text = _flatten_adf(fields.get("description", ""))

        acceptance: List[str] = []
        for field_name in self.config.acceptance_fields or []:
            acceptance.extend(_to_list(fields.get(field_name)))

        if not acceptance:
            acceptance = _extract_acceptance_from_description(description_text)

        labels = fields.get("labels", []) or []
        components = [item.get("name") for item in fields.get("components", []) if isinstance(item, dict)]
        project_key = (fields.get("project") or {}).get("key", "PROJECT_UNKNOWN")

        combined_text = "\n".join([summary, description_text, " ".join(labels), " ".join(components)])

        endpoints = sorted(set(ENDPOINT_RE.findall(combined_text)))
        languages = _detect_terms(combined_text, LANGUAGE_KEYWORDS)
        frameworks = _detect_terms(combined_text, FRAMEWORK_KEYWORDS)
        infra = _detect_terms(combined_text, INFRA_KEYWORDS)
        auth = _detect_terms(combined_text, AUTH_KEYWORDS)

        label_low = [label.lower() for label in labels]
        data_classification = "internal"
        if any(tag in label_low for tag in ["restricted", "pci", "financial"]):
            data_classification = "restricted"
        elif any(tag in label_low for tag in ["confidential", "pii", "sensitive"]):
            data_classification = "confidential"

        internet_exposed = any(tag in label_low for tag in ["public", "internet", "external"])
        if not internet_exposed:
            internet_exposed = any(term in combined_text.lower() for term in ["internet", "public api", "external"])

        business_criticality = "medium"
        if any(tag in label_low for tag in ["critical", "p0", "p1", "payment", "banking"]):
            business_criticality = "high"

        payload = {
            "source_type": "jira",
            "project": project_key,
            "issue_key": key,
            "summary": summary,
            "description": description_text,
            "acceptance_criteria": acceptance,
            "artifact_type": "api" if endpoints else "web_app",
            "application_name": (fields.get("project") or {}).get("name", "JiraApplication"),
            "services": components,
            "api_inventory": endpoints,
            "tech_stack": {
                "languages": languages,
                "frameworks": frameworks,
                "infra": infra,
                "auth": auth,
            },
            "security_context": {
                "data_classification": data_classification,
                "internet_exposed": internet_exposed,
                "business_criticality": business_criticality,
                "deployment_env": "unknown",
            },
            "tags": labels,
        }
        return payload

    def load_issue_payload(self, issue_key: str) -> Dict[str, Any]:
        issue = self.fetch_issue(issue_key)
        return self.issue_to_payload(issue)
