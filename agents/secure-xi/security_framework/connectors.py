from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from security_framework.constants import DEFAULT_COMPLIANCE_BY_CLASSIFICATION
from security_framework.masking import MaskingEngine
from security_framework.schemas import (
    ArtifactInfo,
    ArtifactType,
    SecurityContext,
    SecurityMetadata,
    SourceInfo,
    SourceType,
    StoryInfo,
    TechContext,
)


def _read_path(payload: Dict[str, Any], path: str, default: Any = None) -> Any:
    current: Any = payload
    for key in path.split("."):
        if not isinstance(current, dict) or key not in current:
            return default
        current = current[key]
    return current


def _first_non_empty(payload: Dict[str, Any], paths: Iterable[str], default: Any = None) -> Any:
    for path in paths:
        value = _read_path(payload, path, None)
        if value not in (None, "", [], {}):
            return value
    return default


def _ensure_list(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v) for v in value if str(v).strip()]
    if isinstance(value, str):
        parts = [v.strip() for v in value.split(",")]
        return [p for p in parts if p]
    return [str(value)]


def _to_artifact_type(value: Any) -> ArtifactType:
    if not value:
        return ArtifactType.UNKNOWN
    text = str(value).strip().lower()
    mapping = {
        "web": ArtifactType.WEB_APP,
        "web_app": ArtifactType.WEB_APP,
        "mobile": ArtifactType.MOBILE_APP,
        "mobile_app": ArtifactType.MOBILE_APP,
        "api": ArtifactType.API,
        "service": ArtifactType.MICROSERVICE,
        "microservice": ArtifactType.MICROSERVICE,
        "pipeline": ArtifactType.DATA_PIPELINE,
        "data_pipeline": ArtifactType.DATA_PIPELINE,
    }
    return mapping.get(text, ArtifactType.UNKNOWN)


def _to_source_type(value: Any) -> SourceType:
    if not value:
        return SourceType.CUSTOM
    text = str(value).strip().lower()
    mapping = {
        "jira": SourceType.JIRA,
        "zephyr": SourceType.ZEPHYR,
        "azure_devops": SourceType.AZURE_DEVOPS,
        "github": SourceType.GITHUB,
    }
    return mapping.get(text, SourceType.CUSTOM)


class UpstreamNormalizer:
    def __init__(self, masking_engine: Optional[MaskingEngine] = None) -> None:
        self.masker = masking_engine or MaskingEngine()

    def _build_display_trace(self, canonical: Dict[str, Any], masked_payload: Dict[str, Any]) -> Dict[str, Any]:
        source_raw = canonical.get("source", {}) if isinstance(canonical.get("source", {}), dict) else {}
        artifact_raw = canonical.get("artifact", {}) if isinstance(canonical.get("artifact", {}), dict) else {}

        source_masked = masked_payload.get("source", {}) if isinstance(masked_payload.get("source", {}), dict) else {}
        artifact_masked = masked_payload.get("artifact", {}) if isinstance(masked_payload.get("artifact", {}), dict) else {}

        id_resolution: Dict[str, str] = {}

        def add_mapping(masked_value: Any, raw_value: Any) -> None:
            if not isinstance(masked_value, str) or not masked_value.strip():
                return
            if not isinstance(raw_value, str) or not raw_value.strip():
                return
            if masked_value == raw_value:
                return
            id_resolution[masked_value] = raw_value

        add_mapping(source_masked.get("project"), source_raw.get("project"))
        add_mapping(source_masked.get("issue_token"), source_raw.get("issue_token"))
        add_mapping(artifact_masked.get("name_token"), artifact_raw.get("name_token"))
        add_mapping(artifact_masked.get("repo_token"), artifact_raw.get("repo_token"))

        for masked_service, raw_service in zip(
            _ensure_list(artifact_masked.get("service_tokens", [])),
            _ensure_list(artifact_raw.get("service_tokens", [])),
        ):
            add_mapping(masked_service, raw_service)

        for masked_endpoint, raw_endpoint in zip(
            _ensure_list(artifact_masked.get("endpoint_tokens", [])),
            _ensure_list(artifact_raw.get("endpoint_tokens", [])),
        ):
            add_mapping(masked_endpoint, raw_endpoint)

        return {
            "source": {
                "project": source_raw.get("project", ""),
                "issue_key": source_raw.get("issue_token", ""),
            },
            "artifact": {
                "name": artifact_raw.get("name_token", ""),
                "repo": artifact_raw.get("repo_token", ""),
                "services": _ensure_list(artifact_raw.get("service_tokens", [])),
                "endpoints": _ensure_list(artifact_raw.get("endpoint_tokens", [])),
            },
            "id_resolution": id_resolution,
        }

    def _build_canonical_unmasked(self, payload: Dict[str, Any], tenant_id: str) -> Dict[str, Any]:
        source_type = _to_source_type(
            _first_non_empty(payload, ["source.type", "source_type", "type"], "custom")
        )

        source = {
            "type": source_type.value,
            "project": _first_non_empty(payload, ["source.project", "project", "project_key"], "PROJECT_UNKNOWN"),
            "issue_token": _first_non_empty(
                payload,
                ["source.issue_token", "issue_token", "issue_key", "id", "ticket_id"],
                "ISSUE_UNKNOWN",
            ),
            "external_id": _first_non_empty(payload, ["external_id", "source.external_id"], None),
        }

        artifact = {
            "type": _to_artifact_type(
                _first_non_empty(payload, ["artifact.type", "artifact_type", "asset_type", "application_type"], "unknown")
            ).value,
            "name_token": _first_non_empty(
                payload,
                ["artifact.name", "artifact.name_token", "application_name", "app_name", "service_name"],
                "APP_UNKNOWN",
            ),
            "repo_token": _first_non_empty(payload, ["artifact.repo", "repo", "repository"], None),
            "service_tokens": _ensure_list(
                _first_non_empty(payload, ["artifact.services", "services", "service_list"], [])
            ),
            "endpoint_tokens": _ensure_list(
                _first_non_empty(payload, ["artifact.endpoints", "api_inventory", "endpoints"], [])
            ),
        }

        acceptance = _first_non_empty(
            payload,
            ["story.acceptance_criteria", "acceptance_criteria", "acceptanceCriteria", "criteria"],
            [],
        )

        story = {
            "summary_masked": _first_non_empty(payload, ["story.summary", "summary", "title"], ""),
            "description_masked": _first_non_empty(payload, ["story.description", "description", "details"], ""),
            "acceptance_criteria_masked": _ensure_list(acceptance),
            "labels": _ensure_list(_first_non_empty(payload, ["story.labels", "labels", "tags"], [])),
        }

        tech_context = {
            "languages": _ensure_list(_first_non_empty(payload, ["tech_context.languages", "tech_stack.languages", "languages"], [])),
            "frameworks": _ensure_list(
                _first_non_empty(payload, ["tech_context.frameworks", "tech_stack.frameworks", "frameworks"], [])
            ),
            "infra": _ensure_list(_first_non_empty(payload, ["tech_context.infra", "infra", "infrastructure"], [])),
            "auth": _ensure_list(
                _first_non_empty(payload, ["tech_context.auth", "tech_stack.auth", "auth", "authentication_type"], [])
            ),
        }

        data_classification = str(
            _first_non_empty(
                payload,
                ["security_context.data_classification", "data_classification", "classification"],
                "internal",
            )
        ).lower()

        compliance_tags = _ensure_list(
            _first_non_empty(payload, ["security_context.compliance_tags", "compliance_tags", "compliance"], [])
        )
        if not compliance_tags:
            compliance_tags = DEFAULT_COMPLIANCE_BY_CLASSIFICATION.get(
                data_classification,
                DEFAULT_COMPLIANCE_BY_CLASSIFICATION["internal"],
            )

        security_context = {
            "data_classification": data_classification,
            "compliance_tags": compliance_tags,
            "internet_exposed": bool(
                _first_non_empty(payload, ["security_context.internet_exposed", "internet_exposed", "public_exposure"], False)
            ),
            "business_criticality": str(
                _first_non_empty(payload, ["security_context.business_criticality", "criticality", "business_impact"], "medium")
            ).lower(),
            "deployment_env": str(
                _first_non_empty(payload, ["security_context.deployment_env", "deployment_environment", "environment"], "unknown")
            ).lower(),
        }

        canonical = {
            "schema_version": "security_metadata.v1",
            "tenant_id": tenant_id,
            "source": source,
            "artifact": artifact,
            "story": story,
            "tech_context": tech_context,
            "security_context": security_context,
            "raw_trace": {
                "input_keys": sorted(payload.keys()),
                "ingested_at": datetime.now(timezone.utc).isoformat(),
            },
        }
        return canonical

    def normalize(self, payload: Dict[str, Any], tenant_id: str = "TENANT_DEFAULT") -> SecurityMetadata:
        canonical = self._build_canonical_unmasked(payload, tenant_id)
        masked_payload, mask_report = self.masker.mask_payload(canonical)
        masked_payload["mask_report"] = mask_report
        raw_trace = masked_payload.get("raw_trace", {})
        if not isinstance(raw_trace, dict):
            raw_trace = {}
        raw_trace["display"] = self._build_display_trace(canonical, masked_payload)
        masked_payload["raw_trace"] = raw_trace

        return SecurityMetadata(
            schema_version=masked_payload.get("schema_version", "security_metadata.v1"),
            tenant_id=masked_payload.get("tenant_id", tenant_id),
            source=SourceInfo.model_validate(masked_payload.get("source", {})),
            artifact=ArtifactInfo.model_validate(masked_payload.get("artifact", {})),
            story=StoryInfo.model_validate(masked_payload.get("story", {})),
            tech_context=TechContext.model_validate(masked_payload.get("tech_context", {})),
            security_context=SecurityContext.model_validate(masked_payload.get("security_context", {})),
            mask_report=masked_payload.get("mask_report", {}),
            raw_trace=masked_payload.get("raw_trace", {}),
        )
