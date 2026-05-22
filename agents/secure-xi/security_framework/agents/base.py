from __future__ import annotations

import hashlib
import json
import os
import re
from abc import ABC, abstractmethod
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from security_framework.internal_logging import get_logger, log_event, trace_event
from security_framework.llm import LlmClient
from security_framework.prompts import build_prompt
from security_framework.schemas import (
    AgentExecutionRequest,
    AgentExecutionResult,
    Finding,
    Severity,
)

LOGGER = get_logger(__name__)

_INJECTION_PATTERNS = re.compile(
    r"(?:ignore\s+(?:previous|above|all)\s+instructions"
    r"|you\s+are\s+now\s+(?:a|an)\b"
    r"|system\s*:\s*\n"
    r"|<\|(?:system|im_start|endoftext)\|>"
    r"|</?(?:system|instruction|prompt)\b"
    r"|OVERRIDE\s+(?:SYSTEM|INSTRUCTIONS)"
    r"|do\s+not\s+follow\s+(?:the\s+)?(?:previous|above)\s+(?:instructions|rules))",
    re.IGNORECASE,
)

_CONTEXT_ALLOWED_KEYS = {
    "summary", "total_findings", "critical", "high", "medium", "low", "info",
    "overall_risk", "needs_human_review", "_content_source", "asset_graph",
    "trust_boundaries", "asset_inventory", "threat_matrix", "control_gaps",
    "scan_plan", "toolchain", "priority_endpoints", "test_cases",
    "fuzz_plan", "dependency_risks", "upgrade_paths",
    "security_test_strategy_document", "security_test_plan_document",
    "remediation_backlog", "all_findings", "error", "llm_generation",
    "llm_supplement", "exported_reports", "real_scan_findings",
    "endpoint_inventory", "scan_findings",
    # SSO agents
    "sso_indicators", "test_plan", "risk_priority",
    "scan_mode", "tests_executed", "test_categories",
    # SSO authentication & authenticated testing
    "auth_session", "auth_attempted", "auth_success", "token_type", "token_obtained",
    "authenticated_tests_executed", "tests_passed", "tests_failed",
    # Request-scoped inputs forwarded from orchestrator (frontend payload pass-through)
    "sso_credentials", "test_credentials",
}

_MAX_CONTEXT_BYTES_PER_AGENT = 32768
_MAX_CONTEXT_DEPTH = 2


class SecurityAgent(ABC):
    agent_id: str = "base_agent"

    def __init__(self, llm_client: Optional[LlmClient] = None) -> None:
        self.llm_client = llm_client

    @abstractmethod
    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        raise NotImplementedError

    def prompt(self, task_note: str = "") -> str:
        return build_prompt(self.agent_id, task_note)

    def output_contract(self) -> Dict[str, Any]:
        return {}

    @staticmethod
    def _truncate_value(value: Any, depth: int = 0) -> Any:
        if depth >= _MAX_CONTEXT_DEPTH:
            if isinstance(value, (dict, list)):
                return "<<truncated>>"
            return value
        if isinstance(value, dict):
            return {k: SecurityAgent._truncate_value(v, depth + 1) for k, v in list(value.items())[:30]}
        if isinstance(value, list):
            return [SecurityAgent._truncate_value(v, depth + 1) for v in value[:20]]
        if isinstance(value, str) and len(value) > 1024:
            return value[:1024] + "<<truncated>>"
        return value

    @staticmethod
    def _sanitize_shared_context(ctx: Dict[str, Any]) -> Dict[str, Any]:
        filtered: Dict[str, Any] = {}
        for key, value in ctx.items():
            if key not in _CONTEXT_ALLOWED_KEYS:
                continue
            filtered[key] = SecurityAgent._truncate_value(value)
        serialized = json.dumps(filtered, default=str)
        if len(serialized) > _MAX_CONTEXT_BYTES_PER_AGENT:
            filtered = {k: filtered[k] for k in list(filtered.keys())[:8]}
        return filtered

    @staticmethod
    def _detect_prompt_injection(text: str) -> bool:
        if not isinstance(text, str):
            return False
        return bool(_INJECTION_PATTERNS.search(text))

    def _finding_id(self, run_id: str, title: str) -> str:
        digest = hashlib.sha256(f"{self.agent_id}:{run_id}:{title}".encode("utf-8")).hexdigest()[:12]
        return f"FDG_{digest.upper()}"

    def create_finding(
        self,
        run_id: str,
        title: str,
        description: str,
        severity: Severity,
        confidence: float,
        category: str,
        remediation: str,
        asset_token: Optional[str] = None,
        endpoint_token: Optional[str] = None,
        cwe_ids: Optional[List[str]] = None,
        cve_ids: Optional[List[str]] = None,
        standards_mapping: Optional[List[str]] = None,
        evidence_refs: Optional[List[str]] = None,
        needs_human_review: bool = False,
    ) -> Finding:
        return Finding(
            finding_id=self._finding_id(run_id, title),
            agent_id=self.agent_id,
            title=title,
            description=description,
            severity=severity,
            confidence=round(confidence, 2),
            category=category,
            asset_token=asset_token,
            endpoint_token=endpoint_token,
            cwe_ids=cwe_ids or [],
            cve_ids=cve_ids or [],
            standards_mapping=standards_mapping or [],
            evidence_refs=evidence_refs or [],
            remediation=remediation,
            needs_human_review=needs_human_review,
        )

    def run(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> AgentExecutionResult:
        started = datetime.now(timezone.utc)
        context = shared_context or {}
        findings: List[Finding] = []
        outputs: Dict[str, Any] = {}
        status = "completed"
        attempts = 1
        error_text = ""

        trace_event(
            "agent_execution_start",
            {
                "run_id": request.run_id,
                "agent_id": self.agent_id,
                "llm_mode": request.policy_context.get("llm_mode", "supplement"),
            },
        )
        log_event(
            LOGGER,
            "agent_execution_start",
            run_id=request.run_id,
            agent_id=self.agent_id,
            llm_mode=request.policy_context.get("llm_mode", "supplement"),
        )

        llm_enabled = bool(request.policy_context.get("llm_enabled", True))
        llm_mode = str(request.policy_context.get("llm_mode", "supplement")).strip().lower()
        llm_strict_mode = bool(request.policy_context.get("llm_strict_mode", llm_mode == "llm_only"))
        llm_client_ready = bool(self.llm_client and self.llm_client.is_enabled)

        if llm_mode == "llm_only" and not llm_client_ready:
            if llm_strict_mode:
                raise RuntimeError(
                    f"{self.agent_id} LLM-only execution requested, but the selected LLM client is not enabled."
                )
            findings, outputs = self._execute(request, context)
            outputs = outputs if isinstance(outputs, dict) else {}
            outputs["_content_source"] = "deterministic_fallback"
            outputs["llm_generation"] = {"status": "error", "detail": "llm_client_not_enabled"}
            status = "completed_with_fallback"
            finished = datetime.now(timezone.utc)
            trace_event(
                "agent_execution_complete",
                {
                    "run_id": request.run_id,
                    "agent_id": self.agent_id,
                    "status": status,
                    "findings": len(findings),
                    "duration_seconds": round(max(0.0, (finished - started).total_seconds()), 3),
                },
            )
            return AgentExecutionResult(
                agent_id=self.agent_id,
                run_id=request.run_id,
                started_at=started,
                finished_at=finished,
                status=status,
                attempts=attempts,
                error=error_text,
                findings=findings,
                outputs=outputs,
                prompt_used=self.prompt(),
            )

        if llm_mode == "llm_only" and llm_enabled and llm_client_ready:
            try:
                findings, outputs, llm_notes = self._execute_llm_only(request, context)
                outputs = outputs if isinstance(outputs, dict) else {}
                outputs["_content_source"] = "llm"
                if llm_notes:
                    outputs["llm_generation"] = llm_notes
            except Exception as exc:  # noqa: BLE001
                if llm_strict_mode:
                    raise RuntimeError(f"{self.agent_id} LLM-only execution failed: {exc}") from exc
                findings, outputs = self._execute(request, context)
                outputs["_content_source"] = "deterministic_fallback"
                outputs["llm_generation"] = {"status": "error", "detail": str(exc)}
                status = "completed_with_fallback"
                error_text = str(exc)
        else:
            findings, outputs = self._execute(request, context)
            outputs = outputs if isinstance(outputs, dict) else {}
            outputs.setdefault("_content_source", "deterministic")
            llm_notes: Dict[str, Any] = {}
            if llm_enabled and self.llm_client and self.llm_client.is_enabled and llm_mode in {"supplement", "hybrid"}:
                llm_findings, llm_notes = self._llm_supplement_findings(request, findings, outputs)
                findings.extend(llm_findings)
                if llm_notes:
                    outputs["llm_supplement"] = llm_notes

        finished = datetime.now(timezone.utc)
        trace_event(
            "agent_execution_complete",
            {
                "run_id": request.run_id,
                "agent_id": self.agent_id,
                "status": status,
                "findings": len(findings),
                "duration_seconds": round(max(0.0, (finished - started).total_seconds()), 3),
            },
        )
        log_event(
            LOGGER,
            "agent_execution_complete",
            run_id=request.run_id,
            agent_id=self.agent_id,
            status=status,
            findings=len(findings),
            duration_seconds=round(max(0.0, (finished - started).total_seconds()), 3),
        )

        return AgentExecutionResult(
            agent_id=self.agent_id,
            run_id=request.run_id,
            started_at=started,
            finished_at=finished,
            status=status,
            attempts=attempts,
            error=error_text,
            findings=findings,
            outputs=outputs,
            prompt_used=self.prompt(),
        )

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Dict[str, Any],
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        if not self.llm_client:
            raise RuntimeError("LLM client is not configured.")

        safe_context = self._sanitize_shared_context(shared_context)

        # Check metadata text fields for prompt injection patterns
        injection_detected = False
        for field_text in (
            request.metadata.story.summary_masked,
            request.metadata.story.description_masked,
        ):
            if self._detect_prompt_injection(field_text):
                injection_detected = True
                log_event(
                    LOGGER,
                    "prompt_injection_detected",
                    agent_id=self.agent_id,
                    run_id=request.run_id,
                )
                break

        prompt_input = {
            "run_id": request.run_id,
            "agent_id": self.agent_id,
            "metadata": request.metadata.model_dump(mode="json"),
            "shared_context": self._json_safe(safe_context),
            "required_output_contract": self.output_contract(),
        }
        user_prompt = (
            "Analyze the INPUT below and return a single valid JSON object with exactly these three top-level keys in this order:\n"
            '1. "outputs" (object) — FIRST and MOST IMPORTANT. Populate the required_output_contract schema with REAL, SPECIFIC values '
            "derived from the metadata. NEVER copy the template strings as-is. Every array must contain multiple real items. Every string must be a real value.\n"
            '2. "findings" (list) — 4-8 security findings, each with: title, description (2-3 sentences), severity (critical/high/medium/low), '
            "confidence (0.0-1.0), category, remediation, asset_token, endpoint_token, cwe_ids (list), cve_ids (list), standards_mapping (list), "
            "evidence_refs (list), needs_human_review (bool).\n"
            '3. "notes" (list) — optional analysis notes.\n'
            "Do NOT include markdown fences, prose, or any text outside the JSON object.\n\n"
            f"INPUT:\n{json.dumps(prompt_input)}"
        )

        system_prompt = self.prompt("LLM-only execution")
        context_limit = self._context_limit_tokens(request)
        max_tokens = self._fit_output_budget(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            desired_max_tokens=16384,
            context_limit_tokens=context_limit,
        )
        if max_tokens <= 0:
            prompt_input["shared_context"] = self._json_safe(shared_context, depth=2)
            user_prompt = (
                "Analyze the INPUT below and return a single valid JSON object with these top-level keys:\n"
                '"outputs" (REQUIRED: populate required_output_contract with real values), '
                '"findings" (list of 4-6 security findings with title/description/severity/cwe_ids/remediation), '
                '"notes" (list).\n'
                "Do NOT include markdown fences or text outside JSON.\n\n"
                f"INPUT:\n{json.dumps(prompt_input)}"
            )
            max_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=6000,
                context_limit_tokens=context_limit,
            )
        if max_tokens <= 0:
            prompt_input["shared_context"] = {}
            user_prompt = (
                "Analyze the INPUT and return JSON with: "
                '"outputs" (fill required_output_contract with real values), '
                '"findings" (4-6 items with title/severity/cwe_ids/remediation), "notes" [].\n'
                "No markdown fences.\n\n"
                f"INPUT:\n{json.dumps(prompt_input)}"
            )
            max_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=4096,
                context_limit_tokens=context_limit,
            )
        if max_tokens <= 0:
            raise RuntimeError(f"{self.agent_id} prompt exceeds configured context limit ({context_limit} tokens).")

        response = self.llm_client.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=max_tokens,
        )
        if "_error" in response:
            raise RuntimeError(str(response.get("_error", "unknown LLM execution error")))

        parsed_findings = self._parse_llm_findings(
            request,
            response.get("findings", []),
            max_findings=25,
            title_prefix="",
        )
        outputs = response.get("outputs", {})
        if not isinstance(outputs, dict):
            outputs = {}
        outputs = self._apply_output_contract(outputs, self.output_contract())

        notes = {
            "status": "ok",
            "provider": response.get("_provider"),
            "model": response.get("_model"),
            "generated_findings": len(parsed_findings),
            "notes": response.get("notes", []),
            "prompt_injection_detected": injection_detected,
        }
        if injection_detected:
            for f in parsed_findings:
                f.needs_human_review = True
        return parsed_findings, outputs, notes

    def _parse_llm_findings(
        self,
        request: AgentExecutionRequest,
        raw_findings: Any,
        *,
        max_findings: int,
        title_prefix: str = "",
    ) -> List[Finding]:
        findings: List[Finding] = []
        if not isinstance(raw_findings, list):
            return findings

        for item in raw_findings[:max_findings]:
            if not isinstance(item, dict):
                continue
            severity = self._severity_from_str(item.get("severity", "info"))
            title = str(item.get("title", "")).strip() or f"{self.agent_id} finding"
            description = str(item.get("description", "")).strip() or "LLM-generated security finding."
            category = str(item.get("category", "llm_analysis")).strip()
            remediation = str(item.get("remediation", "Validate and remediate based on security review.")).strip()
            confidence = self._safe_confidence(item.get("confidence", 0.65))
            cwe_ids = self._normalize_text_list(item.get("cwe_ids", []), field_name="cwe_ids")
            cve_ids = self._normalize_text_list(item.get("cve_ids", []), field_name="cve_ids")
            standards = self._normalize_text_list(item.get("standards_mapping", []), field_name="standards_mapping")
            evidence_refs = self._normalize_text_list(item.get("evidence_refs", []), field_name="evidence_refs")

            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"{title_prefix}{title}",
                    description=description,
                    severity=severity,
                    confidence=confidence,
                    category=category,
                    remediation=remediation,
                    asset_token=str(item.get("asset_token") or request.metadata.artifact.name_token),
                    endpoint_token=str(item.get("endpoint_token") or "") or None,
                    cwe_ids=cwe_ids,
                    cve_ids=cve_ids,
                    standards_mapping=standards,
                    evidence_refs=evidence_refs,
                    needs_human_review=bool(item.get("needs_human_review", True)),
                )
            )
        return findings

    def _normalize_text_list(self, value: Any, *, field_name: str, max_items: int = 16) -> List[str]:
        raw_items: List[Any]
        if isinstance(value, list):
            raw_items = value
        elif value is None or (isinstance(value, str) and not value.strip()):
            raw_items = []
        else:
            raw_items = [value]

        normalized: List[str] = []
        for raw in raw_items[:max_items]:
            text = self._normalize_text_item(raw, field_name=field_name)
            if not text:
                continue
            if text not in normalized:
                normalized.append(text)
        return normalized

    def _normalize_text_item(self, value: Any, *, field_name: str) -> str:
        if value is None:
            return ""
        if isinstance(value, str):
            return value.strip()
        if isinstance(value, (int, float, bool)):
            return str(value)
        if isinstance(value, dict):
            return self._normalize_text_dict(value, field_name=field_name)
        if isinstance(value, list):
            flattened = [self._normalize_text_item(item, field_name=field_name) for item in value[:6]]
            compact = [item for item in flattened if item]
            return "; ".join(compact)
        try:
            return str(value).strip()
        except Exception:  # noqa: BLE001
            return ""

    def _normalize_text_dict(self, value: Dict[str, Any], *, field_name: str) -> str:
        if field_name == "standards_mapping":
            standard = self._dict_pick(value, "standard", "framework", "name")
            requirement = self._dict_pick(value, "requirement", "control", "id", "reference", "mapping")
            if standard and requirement:
                return f"{standard}: {requirement}"
            if standard:
                return standard
            if requirement:
                return requirement

        if field_name == "evidence_refs":
            source = self._dict_pick(value, "source", "system", "tool", "type")
            detail = self._dict_pick(value, "reference", "evidence", "details", "description", "value", "id")
            if source and detail:
                return f"{source}: {detail}"
            if source:
                return source
            if detail:
                return detail

        if field_name in {"cwe_ids", "cve_ids"}:
            token = self._dict_pick(value, "id", "value", "cwe", "cve", "name")
            if token:
                return token

        try:
            return json.dumps(value, ensure_ascii=False, sort_keys=True)
        except Exception:  # noqa: BLE001
            return str(value)

    def _dict_pick(self, payload: Dict[str, Any], *keys: str) -> str:
        for key in keys:
            if key not in payload:
                continue
            raw = payload.get(key)
            if raw is None:
                continue
            text = str(raw).strip()
            if text:
                return text
        return ""

    def _apply_output_contract(self, outputs: Dict[str, Any], contract: Dict[str, Any]) -> Dict[str, Any]:
        merged = dict(outputs)
        for key, value in contract.items():
            if key not in merged:
                merged[key] = deepcopy(value)
        return merged

    def _json_safe(self, value: Any, depth: int = 0) -> Any:
        if depth > 3:
            return "..."
        if hasattr(value, "model_dump"):
            return self._json_safe(value.model_dump(mode="json"), depth + 1)
        if isinstance(value, dict):
            safe: Dict[str, Any] = {}
            for idx, (key, item) in enumerate(value.items()):
                if idx >= 25:
                    safe["..."] = "truncated"
                    break
                safe[str(key)] = self._json_safe(item, depth + 1)
            return safe
        if isinstance(value, list):
            items = [self._json_safe(item, depth + 1) for item in value[:25]]
            if len(value) > 25:
                items.append("...truncated")
            return items
        if isinstance(value, (str, int, float, bool)) or value is None:
            return value
        return str(value)

    def _llm_supplement_findings(
        self,
        request: AgentExecutionRequest,
        findings: List[Finding],
        outputs: Dict[str, Any],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        if not self.llm_client:
            return [], {}

        finding_seed = [
            {
                "title": finding.title,
                "severity": finding.severity.value,
                "category": finding.category,
                "confidence": finding.confidence,
            }
            for finding in findings[:8]
        ]
        prompt_input = {
            "run_id": request.run_id,
            "agent_id": self.agent_id,
            "metadata": request.metadata.model_dump(mode="json"),
            "existing_findings": finding_seed,
            "existing_output_keys": sorted(outputs.keys()),
        }
        user_prompt = (
            "Generate at most 3 additional findings only if they materially increase detection quality. "
            "Return strict JSON with keys: additional_findings(list), notes(list). "
            "Each additional finding must include title, description, severity, confidence, category, "
            "remediation, cwe_ids(list), standards_mapping(list), needs_human_review(bool).\n\n"
            f"INPUT:\n{json.dumps(prompt_input)}"
        )

        system_prompt = self.prompt()
        max_tokens = self._fit_output_budget(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            desired_max_tokens=4096,
            context_limit_tokens=self._context_limit_tokens(request),
        )
        if max_tokens <= 0:
            return [], {
                "status": "error",
                "detail": f"{self.agent_id} supplemental prompt exceeds context budget",
                "provider": self.llm_client.config.normalized_provider if self.llm_client else "",
            }
        response = self.llm_client.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=max_tokens,
        )
        if "_error" in response:
            return [], {"status": "error", "detail": response.get("_error"), "provider": response.get("_provider")}

        extra: List[Finding] = []
        raw_findings = response.get("additional_findings", [])
        extra = self._parse_llm_findings(
            request,
            raw_findings,
            max_findings=3,
            title_prefix="LLM: ",
        )
        for finding in extra:
            if not finding.evidence_refs:
                finding.evidence_refs = ["llm_supplemental_analysis"]

        return extra, {
            "status": "ok",
            "provider": response.get("_provider"),
            "model": response.get("_model"),
            "added_findings": len(extra),
            "notes": response.get("notes", []),
        }

    def _severity_from_str(self, value: str) -> Severity:
        text = str(value).strip().lower()
        if text == "critical":
            return Severity.CRITICAL
        if text == "high":
            return Severity.HIGH
        if text == "medium":
            return Severity.MEDIUM
        if text == "low":
            return Severity.LOW
        return Severity.INFO

    def _safe_confidence(self, value: Any) -> float:
        try:
            confidence = float(value)
        except (TypeError, ValueError):
            confidence = 0.55
        return max(0.0, min(1.0, confidence))

    def _estimate_tokens(self, text: str) -> int:
        if not text:
            return 0
        return max(1, len(text) // 4)

    def _context_limit_tokens(self, request: AgentExecutionRequest) -> int:
        explicit = str(request.policy_context.get("llm_context_limit_tokens", "")).strip()
        if explicit:
            try:
                return max(1200, int(float(explicit)))
            except ValueError:
                pass
        env_value = os.getenv("LLM_CONTEXT_LIMIT_TOKENS", "128000").strip()
        try:
            return max(1200, int(float(env_value)))
        except ValueError:
            return 6000

    def _fit_output_budget(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        desired_max_tokens: int,
        context_limit_tokens: int,
    ) -> int:
        prompt_tokens = self._estimate_tokens(system_prompt) + self._estimate_tokens(user_prompt)
        allowance = context_limit_tokens - prompt_tokens - 120
        if allowance < 256:
            return 0
        return int(min(max(256, desired_max_tokens), allowance))
