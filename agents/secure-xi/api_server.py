from __future__ import annotations

import sys

# Force UTF-8 output on Windows (avoids UnicodeEncodeError with cp1252/charmap)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from pathlib import Path
from dotenv import load_dotenv

# Load shared agents/.env (one level up from this file)
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from typing import Any, Dict, List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from orchestrator import get_orchestrator
from security_framework.internal_logging import configure_app_logging, get_logger, log_event
from security_framework.jira import JiraConfig, JiraConnector
from security_framework.llm import LlmClient, LlmConfig, resolve_timeout_seconds
from security_framework.local_docs import load_payload_from_local_path
from security_framework.prompts import AGENT_PROMPTS, GLOBAL_SYSTEM_PROMPT

ALLOWED_LLM_PROVIDERS = {"copilot_cli", "ollama_cli", "claude", "openai", "grok", "azure", "azure_foundry", "azure-foundry"}


class LlmSettings(BaseModel):
    provider: str = ""
    model: str = ""
    api_key: str = ""
    base_url: str = ""
    timeout_seconds: int = 0
    temperature: float = 0.1


class RunRequest(BaseModel):
    tenant_id: str = "TENANT_DEFAULT"
    payload: Dict[str, Any] = Field(default_factory=dict)
    llm: Optional[LlmSettings] = None
    eval_llm: Optional[LlmSettings] = None  # Evaluation LLM (LLM-as-a-Judge)
    selected_agents: Optional[List[str]] = None
    kb_enabled: bool = True
    kb_project_ids: List[str] = Field(default_factory=lambda: ["global"])


class JiraRunRequest(BaseModel):
    tenant_id: str = "TENANT_DEFAULT"
    issue_key: str
    jira_base_url: str
    jira_email: str = ""
    jira_api_token: str = ""
    jira_bearer_token: str = ""
    jira_verify_ssl: bool = True
    jira_acceptance_fields: List[str] = Field(default_factory=list)
    llm: Optional[LlmSettings] = None


class LocalFileRunRequest(BaseModel):
    tenant_id: str = "TENANT_DEFAULT"
    file_path: str
    llm: Optional[LlmSettings] = None


configure_app_logging()
LOGGER = get_logger(__name__)
app = FastAPI(title="Security Agent Mesh API", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
default_orchestrator = get_orchestrator()


def _build_orchestrator(llm: Optional[LlmSettings]):
    if llm is None:
        return get_orchestrator()
    provider_value = (llm.provider or "").strip().lower()
    if provider_value and provider_value not in ALLOWED_LLM_PROVIDERS:
        raise ValueError(
            f"Unsupported LLM provider `{llm.provider}`. "
            f"Allowed providers: {sorted(ALLOWED_LLM_PROVIDERS)}."
        )
    cfg = LlmConfig(
        provider=provider_value,
        model=llm.model,
        api_key=llm.api_key,
        base_url=llm.base_url,
        timeout_seconds=resolve_timeout_seconds(provider_value, llm.timeout_seconds),
        temperature=llm.temperature,
    )
    client = LlmClient(cfg)
    provider = cfg.normalized_provider
    if provider and not client.is_enabled:
        raise ValueError(
            f"LLM provider `{provider}` is selected but not fully configured. "
            "Provide required model/key/base-url settings."
        )
    return get_orchestrator(llm_client=client)


@app.get("/health")
def health() -> Dict[str, str]:
    log_event(LOGGER, "api_health_check")
    
    result = {"status": "ok"}
    
    # Check KB connectivity
    try:
        from security_framework.knowledge_client import get_knowledge_client
        kb_client = get_knowledge_client()
        result["knowledge_base"] = "connected" if kb_client.health_check() else "unreachable"
    except Exception:
        result["knowledge_base"] = "unavailable"
    
    return result


@app.get("/agents")
def list_agents() -> Dict[str, Any]:
    return {
        "agents": list(default_orchestrator.registry.list_agents().keys()),
        "prompt_registry": sorted(AGENT_PROMPTS.keys()),
    }


@app.get("/prompts")
def get_prompts() -> Dict[str, Any]:
    return {"global_system_prompt": GLOBAL_SYSTEM_PROMPT, "agent_prompts": AGENT_PROMPTS}


@app.get("/llm/config")
def llm_config() -> Dict[str, Any]:
    return LlmClient.from_env().config.safe_dict()


@app.post("/run")
def run_pipeline(body: RunRequest) -> Dict[str, Any]:
    log_event(LOGGER, "api_run_start", source_type="payload", tenant_id=body.tenant_id)
    
    # Log received config similar to DeepSpeci
    llm_info = body.llm
    print(f"[Secure-Xi] Received config - llm_provider: {llm_info.provider if llm_info else 'default'}, llm_model: {llm_info.model if llm_info else 'default'}, tenant_id: {body.tenant_id}")
    if body.eval_llm and body.eval_llm.provider:
        print(f"[Secure-Xi] Eval LLM configured: provider={body.eval_llm.provider}, model={body.eval_llm.model}")
    
    # ── KB Retrieval (RAG) ──
    kb_context = ""
    if body.kb_enabled and body.kb_project_ids:
        try:
            from security_framework.knowledge_client import retrieve_knowledge_context
            # Extract domain from payload if available
            domain = body.payload.get("domain", "other")
            # Build query from payload text (user stories, acceptance criteria)
            query_parts = []
            for story in body.payload.get("user_stories", []):
                if isinstance(story, dict):
                    query_parts.append(story.get("title", ""))
                    query_parts.append(story.get("description", ""))
                elif isinstance(story, str):
                    query_parts.append(story)
            query_text = " ".join(query_parts)[:500] if query_parts else None
            kb_context = retrieve_knowledge_context(
                domain=domain,
                project_ids=body.kb_project_ids,
                query=query_text,
                enabled=True,
            )
            if kb_context:
                print(f"[Secure-Xi] KB context retrieved: {len(kb_context)} chars")
        except Exception as e:
            print(f"[Secure-Xi] KB retrieval failed (non-fatal): {e}")
    
    orchestrator = _build_orchestrator(body.llm)
    report = orchestrator.run(body.payload, tenant_id=body.tenant_id, selected_agents=body.selected_agents, kb_context=kb_context)
    result = report.model_dump(mode="json")
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
    )
    return result


@app.post("/run/source/local-file")
def run_from_local_file(body: LocalFileRunRequest) -> Dict[str, Any]:
    log_event(LOGGER, "api_run_start", source_type="local_file", tenant_id=body.tenant_id, file_path=body.file_path)
    payload = load_payload_from_local_path(body.file_path)
    orchestrator = _build_orchestrator(body.llm)
    report = orchestrator.run(payload, tenant_id=body.tenant_id)
    result = report.model_dump(mode="json")
    result["input_source"] = {"type": "local_file", "file_path": body.file_path}
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
    )
    return result


@app.post("/run/source/jira")
def run_from_jira(body: JiraRunRequest) -> Dict[str, Any]:
    log_event(
        LOGGER,
        "api_run_start",
        source_type="jira",
        tenant_id=body.tenant_id,
        issue_key=body.issue_key,
        jira_base_url=body.jira_base_url,
    )
    connector = JiraConnector(
        JiraConfig(
            base_url=body.jira_base_url,
            email=body.jira_email,
            api_token=body.jira_api_token,
            bearer_token=body.jira_bearer_token,
            verify_ssl=body.jira_verify_ssl,
            acceptance_fields=body.jira_acceptance_fields,
        )
    )
    payload = connector.load_issue_payload(body.issue_key)
    orchestrator = _build_orchestrator(body.llm)
    report = orchestrator.run(payload, tenant_id=body.tenant_id)
    result = report.model_dump(mode="json")
    result["input_source"] = {
        "type": "jira",
        "issue_key": body.issue_key,
        "jira_base_url": body.jira_base_url,
    }
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
        issue_key=body.issue_key,
    )
    return result


# ═══════════════════════════════════════════════════════════════════
# Knowledge Base Integration
# ═══════════════════════════════════════════════════════════════════

class KBProjectCreate(BaseModel):
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class KBBulkItem(BaseModel):
    title: str
    content: str
    content_type: str = "security_finding"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class KBBulkSaveRequest(BaseModel):
    project_id: str
    agent_source: str = "secure-xi"
    items: List[KBBulkItem]
    skip_duplicates: bool = True
    integration: Optional[Dict[str, Any]] = None


@app.get("/kb/projects")
def list_kb_projects() -> Dict[str, Any]:
    """List available Knowledge Base projects for selection."""
    try:
        from security_framework.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable", "projects": []}
        
        response = httpx.get(f"{client.base_url}/api/projects/", timeout=10)
        response.raise_for_status()
        data = response.json()
        
        return {
            "projects": [
                {
                    "id": p.get("external_id"),
                    "name": p.get("name"),
                    "description": p.get("description", ""),
                    "domain": p.get("domain", "other"),
                    "document_count": p.get("items_count", 0),
                }
                for p in data.get("projects", [])
            ],
            "total": data.get("total", 0),
        }
    except Exception as e:
        return {"error": str(e), "projects": []}


@app.post("/kb/projects")
def create_kb_project(request: KBProjectCreate) -> Dict[str, Any]:
    """Create a new Knowledge Base project."""
    try:
        from security_framework.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        response = httpx.post(
            f"{client.base_url}/api/projects/",
            json={
                "external_id": request.external_id,
                "name": request.name,
                "description": request.description,
                "domain": request.domain,
            },
            timeout=10
        )
        
        if response.status_code == 409:
            return {"error": f"Project '{request.external_id}' already exists"}
        
        response.raise_for_status()
        data = response.json()
        
        return {
            "success": True,
            "project": {
                "id": data.get("external_id"),
                "name": data.get("name"),
                "description": data.get("description"),
                "domain": data.get("domain"),
            }
        }
    except Exception as e:
        return {"error": str(e)}


@app.post("/kb/items/bulk")
def bulk_save_kb_items(request: KBBulkSaveRequest) -> Dict[str, Any]:
    """Bulk save security findings to Knowledge Base."""
    try:
        from security_framework.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        items_data = [
            {
                "title": item.title,
                "content": item.content,
                "content_type": item.content_type,
                "external_id": item.external_id,
                "external_url": item.external_url,
                "metadata": item.metadata or {},
            }
            for item in request.items
        ]
        
        payload = {
                "project_id": request.project_id,
                "agent_source": request.agent_source,
                "items": items_data,
                "skip_duplicates": request.skip_duplicates,
            }
        if request.integration:
            payload["integration"] = request.integration
        response = httpx.post(
            f"{client.base_url}/api/projects/{request.project_id}/items/bulk",
            json=payload,
            timeout=300
        )
        
        if response.status_code == 404:
            return {"error": f"Project '{request.project_id}' not found"}
        
        response.raise_for_status()
        return response.json()
        
    except Exception as e:
        return {"error": str(e)}
