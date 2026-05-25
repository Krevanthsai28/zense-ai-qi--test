from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict


PROJECT_ROOT = Path(__file__).resolve().parent.parent
INPUT_SCHEMA_DIR = PROJECT_ROOT / "input_schema"
OUTPUT_SCHEMA_DIR = PROJECT_ROOT / "output_schema"

DEFAULT_FINDING_SCHEMA: Dict[str, Any] = {
    "title": "string",
    "description": "string",
    "severity": "critical|high|medium|low|info",
    "confidence": "number",
    "category": "string",
    "remediation": "string",
    "asset_token": "string",
    "endpoint_token": "string",
    "cwe_ids": ["string"],
    "cve_ids": ["string"],
    "standards_mapping": ["string"],
    "evidence_refs": ["string"],
    "needs_human_review": "bool",
}


def _schema_path(schema_dir: Path, agent_id: str) -> Path:
    return schema_dir / f"{agent_id}.json"


def _read_json(path: Path) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Missing schema file: {path}")
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"Schema file must contain a JSON object: {path}")
    return payload


@lru_cache(maxsize=64)
def load_agent_input_schema(agent_id: str) -> Dict[str, Any]:
    schema = _read_json(_schema_path(INPUT_SCHEMA_DIR, agent_id))
    return schema


@lru_cache(maxsize=64)
def load_agent_output_schema(agent_id: str) -> Dict[str, Any]:
    schema = _read_json(_schema_path(OUTPUT_SCHEMA_DIR, agent_id))
    return schema


def load_agent_output_contract(agent_id: str) -> Dict[str, Any]:
    schema = load_agent_output_schema(agent_id)
    contract = schema.get("output_contract", {})
    if not isinstance(contract, dict):
        raise ValueError(f"`output_contract` must be an object in output schema for {agent_id}")
    return contract


def load_agent_prompt_output_schema(agent_id: str) -> Dict[str, Any]:
    schema = load_agent_output_schema(agent_id)
    prompt_schema = schema.get("llm_response_schema")
    if isinstance(prompt_schema, dict) and prompt_schema:
        return prompt_schema
    return {
        "findings": [DEFAULT_FINDING_SCHEMA],
        "outputs": load_agent_output_contract(agent_id),
        "notes": ["string"],
    }


def load_agent_validation_rules(agent_id: str) -> Dict[str, Any]:
    schema = load_agent_output_schema(agent_id)
    rules = schema.get("validation", {})
    if not isinstance(rules, dict):
        return {}
    return rules


def clear_schema_cache() -> None:
    load_agent_input_schema.cache_clear()
    load_agent_output_schema.cache_clear()
