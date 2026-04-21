from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from orchestrator import get_orchestrator
from security_framework.internal_logging import configure_app_logging, get_logger, log_event
from security_framework.jira import JiraConfig, JiraConnector
from security_framework.llm import (
    DEFAULT_BASE_URLS,
    DEFAULT_MODELS,
    LlmClient,
    LlmConfig,
    resolve_timeout_seconds,
)
from security_framework.local_docs import load_payload_from_local_path

LOGGER = get_logger(__name__)


def _provider_env_defaults(provider: str) -> tuple[str, str, str]:
    provider = provider.strip().lower()

    if provider == "openai":
        return (
            os.getenv("OPENAI_MODEL", DEFAULT_MODELS.get(provider, "")),
            os.getenv("OPENAI_API_KEY", ""),
            os.getenv("OPENAI_BASE_URL", DEFAULT_BASE_URLS.get(provider, "")),
        )
    if provider == "grok":
        return (
            os.getenv("GROK_MODEL", DEFAULT_MODELS.get(provider, "")),
            os.getenv("GROK_API_KEY", ""),
            os.getenv("GROK_BASE_URL", DEFAULT_BASE_URLS.get(provider, "")),
        )
    if provider == "claude":
        return (
            os.getenv("CLAUDE_MODEL", DEFAULT_MODELS.get(provider, "")),
            os.getenv("CLAUDE_API_KEY", ""),
            os.getenv("CLAUDE_BASE_URL", DEFAULT_BASE_URLS.get(provider, "")),
        )
    if provider == "copilot_cli":
        return (
            os.getenv("COPILOT_CLI_MODEL", DEFAULT_MODELS.get(provider, "")),
            "",
            os.getenv("COPILOT_CLI_CMD", DEFAULT_BASE_URLS.get(provider, "")),
        )
    if provider == "ollama_cli":
        return (
            os.getenv("OLLAMA_MODEL", DEFAULT_MODELS.get(provider, "")),
            "",
            os.getenv("OLLAMA_CLI_CMD", DEFAULT_BASE_URLS.get(provider, "")),
        )
    return ("", "", "")


def _build_llm_client(args: argparse.Namespace) -> LlmClient:
    if not args.llm_provider:
        client = LlmClient.from_env()
        if not client.is_enabled:
            raise ValueError(
                "LLM-only execution is enforced. Set --llm-provider (or configure environment LLM settings) before running."
            )
        return client

    provider = args.llm_provider
    provider_model, provider_key, provider_base_url = _provider_env_defaults(provider)
    model = args.llm_model or os.getenv("LLM_MODEL", "") or provider_model or DEFAULT_MODELS.get(provider, "")
    api_key = args.llm_api_key or os.getenv("LLM_API_KEY", "") or provider_key
    base_url = args.llm_base_url or os.getenv("LLM_BASE_URL", "") or provider_base_url or DEFAULT_BASE_URLS.get(provider, "")
    cfg = LlmConfig(
        provider=provider,
        model=model,
        api_key=api_key,
        base_url=base_url,
        timeout_seconds=resolve_timeout_seconds(provider, args.llm_timeout),
    )
    client = LlmClient(cfg)
    if not client.is_enabled:
        raise ValueError(
            f"LLM provider `{provider}` is selected but not fully configured. "
            "Provide required model/key/base-url inputs."
        )
    return client


def _load_payload(args: argparse.Namespace) -> dict:
    if args.source == "payload_json":
        if not args.input:
            raise ValueError("--input is required when --source payload_json")
        return json.loads(Path(args.input).read_text())

    if args.source == "local_doc":
        if not args.input:
            raise ValueError("--input is required when --source local_doc")
        return load_payload_from_local_path(args.input)

    if args.source == "jira":
        if not args.jira_url or not args.jira_issue:
            raise ValueError("--jira-url and --jira-issue are required when --source jira")
        acceptance_fields = [item.strip() for item in args.jira_acceptance_fields.split(",") if item.strip()]
        connector = JiraConnector(
            JiraConfig(
                base_url=args.jira_url,
                email=args.jira_email or "",
                api_token=args.jira_token or "",
                bearer_token=args.jira_bearer or "",
                verify_ssl=not args.jira_insecure,
                acceptance_fields=acceptance_fields,
            )
        )
        return connector.load_issue_payload(args.jira_issue)

    raise ValueError(f"Unsupported source: {args.source}")


def main() -> None:
    configure_app_logging()
    parser = argparse.ArgumentParser(description="Run Security Agent Mesh pipeline")
    parser.add_argument(
        "--source",
        default="payload_json",
        choices=["payload_json", "jira", "local_doc"],
        help="Where to load analysis input from",
    )
    parser.add_argument("--input", help="Path to JSON payload or local document based on --source")
    parser.add_argument("--tenant", default="TENANT_DEFAULT", help="Tenant ID")
    parser.add_argument("--output", default="", help="Optional output JSON file")

    # Jira options
    parser.add_argument("--jira-url", default="", help="Jira base URL, e.g. https://company.atlassian.net")
    parser.add_argument("--jira-issue", default="", help="Jira issue key, e.g. SEC-123")
    parser.add_argument("--jira-email", default="", help="Jira email for API token auth")
    parser.add_argument("--jira-token", default="", help="Jira API token")
    parser.add_argument("--jira-bearer", default="", help="Jira bearer token")
    parser.add_argument("--jira-acceptance-fields", default="", help="Comma-separated Jira custom field IDs")
    parser.add_argument("--jira-insecure", action="store_true", help="Disable Jira SSL verification")

    # LLM options
    parser.add_argument(
        "--llm-provider",
        default="",
        choices=["", "openai", "grok", "claude", "copilot_cli", "ollama_cli"],
        help="LLM provider override. If omitted, environment-based auto config is used.",
    )
    parser.add_argument("--llm-model", default="", help="LLM model")
    parser.add_argument("--llm-api-key", default="", help="LLM API key")
    parser.add_argument("--llm-base-url", default="", help="LLM base URL")
    parser.add_argument(
        "--llm-timeout",
        default=0,
        type=int,
        help="LLM timeout in seconds (0 uses provider default).",
    )

    args = parser.parse_args()

    log_event(
        LOGGER,
        "cli_pipeline_start",
        source=args.source,
        tenant_id=args.tenant,
        llm_provider=args.llm_provider or "from_env",
    )
    payload = _load_payload(args)
    llm_client = _build_llm_client(args)

    def _cli_progress(event: dict) -> None:
        stage = str(event.get("stage", "")).strip().lower()
        if stage == "agent_start":
            LOGGER.info(
                "running agent %s (%s/%s)",
                event.get("agent_id", ""),
                event.get("agent_index", 0),
                event.get("total_agents", 0),
            )
        elif stage == "agent_retry":
            LOGGER.warning(
                "retrying agent %s attempt %s",
                event.get("agent_id", ""),
                event.get("attempt", 0),
            )
        elif stage == "agent_failed":
            LOGGER.error("agent failed %s: %s", event.get("agent_id", ""), event.get("error", ""))
        elif stage == "run_completed":
            LOGGER.info(
                "pipeline completed status=%s failed_agents=%s",
                event.get("run_status", "unknown"),
                event.get("failed_agents", []),
            )

    report = (
        get_orchestrator(llm_client=llm_client)
        .run(payload, tenant_id=args.tenant, progress_callback=_cli_progress)
        .model_dump(mode="json")
    )
    text = json.dumps(report, indent=2)

    if args.output:
        Path(args.output).write_text(text)
    else:
        print(text)
    log_event(
        LOGGER,
        "cli_pipeline_complete",
        run_id=report.get("run_id", ""),
        run_status=report.get("run_status", "unknown"),
        failed_agents=report.get("failed_agents", []),
        total_findings=report.get("total_findings", 0),
    )


if __name__ == "__main__":
    main()
