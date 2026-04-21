from __future__ import annotations

import hashlib
import json
import os
from abc import ABC, abstractmethod
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agent_schemas import (
    load_agent_input_schema,
    load_agent_output_contract,
    load_agent_prompt_output_schema,
)
from security_framework.internal_logging import get_logger, log_event, trace_event
from security_framework.llm import LlmClient
from security_framework.prompts import build_prompt, build_testcase_self_evaluation_guidance
from security_framework.schemas import (
    AgentExecutionRequest,
    AgentExecutionResult,
    Finding,
    Severity,
)

LOGGER = get_logger(__name__)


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
        return load_agent_output_contract(self.agent_id)

    def input_schema(self) -> Dict[str, Any]:
        return load_agent_input_schema(self.agent_id)

    def prompt_output_schema(self) -> Dict[str, Any]:
        return load_agent_prompt_output_schema(self.agent_id)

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
                "llm_mode": request.policy_context.get("llm_mode", "llm_only"),
            },
        )
        log_event(
            LOGGER,
            "agent_execution_start",
            run_id=request.run_id,
            agent_id=self.agent_id,
            llm_mode=request.policy_context.get("llm_mode", "llm_only"),
        )

        llm_enabled = bool(request.policy_context.get("llm_enabled", True))
        llm_mode = str(request.policy_context.get("llm_mode", "llm_only")).strip().lower()
        llm_client_ready = bool(self.llm_client and self.llm_client.is_enabled)

        if llm_mode != "llm_only":
            raise RuntimeError(
                f"{self.agent_id} received unsupported execution mode `{llm_mode}`. Only `llm_only` is allowed."
            )
        if not llm_enabled or not llm_client_ready:
            raise RuntimeError(
                f"{self.agent_id} requires an enabled LLM client for llm_only execution."
            )

        try:
            findings, outputs, llm_notes = self._execute_llm_only(request, context)
            outputs = outputs if isinstance(outputs, dict) else {}
            outputs["_content_source"] = "llm"
            if llm_notes:
                outputs["llm_generation"] = llm_notes
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError(f"{self.agent_id} LLM-only execution failed: {exc}") from exc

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

        input_schema = self.input_schema()
        output_contract = self.output_contract()
        output_prompt_schema = self.prompt_output_schema()
        prompt_input = {
            "run_id": request.run_id,
            "request_time_utc": datetime.now(timezone.utc).isoformat(),
            "agent_id": self.agent_id,
            "metadata": request.metadata.model_dump(mode="json"),
            "shared_context": self._json_safe(shared_context),
            "required_input_schema": input_schema,
            "required_output_contract": output_contract,
            "required_output_schema": output_prompt_schema,
        }
        user_prompt = self._build_llm_user_prompt(
            prompt_input=prompt_input,
            include_testcase_quality_gate=self._should_apply_testcase_quality_gate(output_contract),
        )

        system_prompt = self.prompt("LLM-only execution")
        context_limit = self._context_limit_tokens(request)
        max_tokens = self._fit_output_budget(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            desired_max_tokens=2200,
            context_limit_tokens=context_limit,
        )
        if max_tokens <= 0:
            prompt_input["shared_context"] = self._json_safe(shared_context, depth=2)
            user_prompt = self._build_llm_user_prompt(
                prompt_input=prompt_input,
                include_testcase_quality_gate=self._should_apply_testcase_quality_gate(output_contract),
            )
            max_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=1400,
                context_limit_tokens=context_limit,
            )
        if max_tokens <= 0:
            prompt_input["shared_context"] = {}
            user_prompt = self._build_llm_user_prompt(
                prompt_input=prompt_input,
                include_testcase_quality_gate=self._should_apply_testcase_quality_gate(output_contract),
            )
            max_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=900,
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
        outputs = self._apply_output_contract(outputs, output_contract)

        notes = {
            "status": "ok",
            "provider": response.get("_provider"),
            "model": response.get("_model"),
            "generated_findings": len(parsed_findings),
            "notes": response.get("notes", []),
        }
        return parsed_findings, outputs, notes

    def _build_llm_user_prompt(
        self,
        *,
        prompt_input: Dict[str, Any],
        include_testcase_quality_gate: bool,
    ) -> str:
        quality_gate = ""
        if include_testcase_quality_gate:
            quality_gate = (
                "When outputs include test case artifacts, include "
                "`outputs.testcase_quality_assessment` using this exact rubric and JSON schema:\n"
                f"{build_testcase_self_evaluation_guidance()}\n"
            )

        real_time_directive = ""
        if self.agent_id == "remediation_dashboarding":
            real_time_directive = (
                "REAL-TIME LLM ONLY for remediation board: derive backlog rows, owner roles, SLA, ETA, "
                "verification steps, and executive summary strictly from this INPUT snapshot. "
                "Do not reuse cached memory, old run outputs, static templates, or hardcoded defaults. "
                "If evidence is missing, keep fields empty/null and mark needs_human_review with explicit evidence gaps.\n"
            )

        return (
            "Generate full agent output from metadata and shared context. "
            "Return strict JSON with keys: findings(list), outputs(object), notes(list). "
            "Each finding must include title, description, severity, confidence, category, remediation, "
            "asset_token, endpoint_token, cwe_ids(list), cve_ids(list), standards_mapping(list), evidence_refs(list), "
            "needs_human_review(bool). "
            "Populate outputs strictly using required_output_schema and required_output_contract only; "
            "do not add extra output keys outside schema. "
            "Use required_input_schema to interpret allowed input context and expected evidence fields. "
            "Infer practical enterprise values from context. "
            "Do not include markdown or prose outside JSON.\n"
            f"{real_time_directive}"
            f"{quality_gate}\n"
            f"INPUT:\n{json.dumps(prompt_input)}"
        )

    def _should_apply_testcase_quality_gate(self, output_contract: Dict[str, Any]) -> bool:
        if not isinstance(output_contract, dict):
            return False
        quality_gate_keys = {
            "test_cases",
            "security_test_scenarios_coverage",
            "scan_plan",
            "fuzz_plan",
            "tools_and_automation",
            "test_approach_strategy",
        }
        return any(key in output_contract for key in quality_gate_keys)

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
        if not isinstance(contract, dict):
            return dict(outputs) if isinstance(outputs, dict) else {}
        candidate = outputs if isinstance(outputs, dict) else {}
        pruned = self._prune_to_contract(candidate, contract)
        return self._deep_fill_contract_defaults(pruned, contract)

    def _prune_to_contract(self, value: Any, contract: Any) -> Any:
        if isinstance(contract, dict):
            source = value if isinstance(value, dict) else {}
            pruned: Dict[str, Any] = {}
            for key, schema_value in contract.items():
                if key in source:
                    pruned[key] = self._prune_to_contract(source.get(key), schema_value)
            return pruned

        if isinstance(contract, list):
            if not isinstance(value, list):
                return []
            if not contract:
                return value
            template = contract[0]
            if isinstance(template, (dict, list)):
                return [self._prune_to_contract(item, template) for item in value]
            return value

        return value

    def _deep_fill_contract_defaults(self, value: Any, contract: Any) -> Any:
        if isinstance(contract, dict):
            source = value if isinstance(value, dict) else {}
            merged: Dict[str, Any] = {}
            for key, schema_value in contract.items():
                if key in source:
                    merged[key] = self._deep_fill_contract_defaults(source.get(key), schema_value)
                else:
                    merged[key] = deepcopy(schema_value)
            return merged

        if isinstance(contract, list):
            if not isinstance(value, list):
                return deepcopy(contract)
            if not contract:
                return value
            template = contract[0]
            if isinstance(template, (dict, list)):
                return [self._deep_fill_contract_defaults(item, template) for item in value]
            return value

        if value == "":
            return deepcopy(contract)
        if value is None:
            return deepcopy(contract)
        return value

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
        env_value = os.getenv("LLM_CONTEXT_LIMIT_TOKENS", "6000").strip()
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
