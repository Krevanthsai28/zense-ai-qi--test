from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from config import settings as _settings
from orchestrator import get_orchestrator
from security_framework.cicd.gate import GatePolicy, SecurityGate
from security_framework.internal_logging import configure_app_logging, get_logger, log_event
from security_framework.jira import JiraConfig, JiraConnector
from security_framework.llm import LlmClient, LlmConfig
from security_framework.local_docs import load_payload_from_local_path

LOGGER = get_logger(__name__)


def _provider_env_defaults(provider: str) -> tuple[str, str, str]:
    """Return (model, api_key, base_url) from provider-specific env vars.

    Falls back to generic LLM_MODEL / LLM_API_KEY / LLM_BASE_URL from
    the centralised settings object so there is a single source of truth.
    """
    provider = provider.strip().lower()
    _model_fallback = _settings.llm.model
    _key_fallback = _settings.llm.api_key
    _url_fallback = _settings.llm.base_url

    if provider == "openai":
        return (
            os.getenv("OPENAI_MODEL", _model_fallback),
            os.getenv("OPENAI_API_KEY", _key_fallback),
            os.getenv("OPENAI_BASE_URL", _url_fallback),
        )
    if provider == "groq":
        return (
            os.getenv("GROQ_MODEL", _model_fallback),
            os.getenv("GROQ_API_KEY", _key_fallback),
            os.getenv("GROQ_BASE_URL", _url_fallback),
        )
    if provider == "anthropic":
        return (
            os.getenv("ANTHROPIC_MODEL", _model_fallback),
            os.getenv("ANTHROPIC_API_KEY", _key_fallback),
            _url_fallback,
        )
    if provider == "gemini":
        return (
            os.getenv("GEMINI_MODEL", _model_fallback),
            os.getenv("GEMINI_API_KEY", _key_fallback),
            _url_fallback,
        )
    if provider == "openai_compatible":
        return (
            os.getenv("OPENAI_COMPATIBLE_MODEL", _model_fallback),
            os.getenv("OPENAI_COMPATIBLE_API_KEY", _key_fallback),
            os.getenv("OPENAI_COMPATIBLE_BASE_URL", _url_fallback),
        )
    if provider == "copilot_cli":
        return (
            os.getenv("COPILOT_CLI_MODEL", _model_fallback),
            "",
            os.getenv("COPILOT_CLI_CMD", _url_fallback),
        )
    if provider == "ollama_cli":
        return (
            os.getenv("OLLAMA_MODEL", _model_fallback),
            "",
            os.getenv("OLLAMA_CLI_CMD", _url_fallback),
        )
    return ("", "", "")


def _build_llm_client(args: argparse.Namespace) -> LlmClient | None:
    if not args.llm_provider:
        return None
    provider = args.llm_provider
    provider_model, provider_key, provider_base_url = _provider_env_defaults(provider)
    # Precedence: CLI arg > provider-specific env > centralised settings
    model = args.llm_model or provider_model or _settings.llm.model
    api_key = args.llm_api_key or provider_key or _settings.llm.api_key
    base_url = args.llm_base_url or provider_base_url or _settings.llm.base_url
    cfg = LlmConfig(
        provider=provider,
        model=model,
        api_key=api_key,
        base_url=base_url,
        timeout_seconds=args.llm_timeout,
    )
    client = LlmClient(cfg)
    if provider not in {"none"} and not client.is_enabled:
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
    parser.add_argument("--tenant", default=_settings.service.tenant_default, help="Tenant ID")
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
        choices=["", "none", "openai", "groq", "anthropic", "gemini", "openai_compatible", "copilot_cli", "ollama_cli"],
        help="LLM provider override. If omitted, environment-based auto config is used.",
    )
    parser.add_argument("--llm-model", default="", help="LLM model")
    parser.add_argument("--llm-api-key", default="", help="LLM API key")
    parser.add_argument("--llm-base-url", default="", help="LLM base URL")
    parser.add_argument("--llm-timeout", default=45, type=int, help="LLM timeout in seconds")

    # Scan and gate options
    parser.add_argument("--gate", action="store_true", help="Evaluate security gate policy; exit 1 on violation")
    parser.add_argument("--scan-agents", default="", help="Comma-separated scan agent IDs to include (e.g. zap_scan,nuclei_scan)")
    parser.add_argument("--dry-run", action="store_true", help="Force SCAN_DRY_RUN=true for this run")

    args = parser.parse_args()

    # Apply dry-run override (--dry-run flag supersedes env; default comes from settings)
    if args.dry_run or _settings.scan.dry_run:
        os.environ["SCAN_DRY_RUN"] = "true"

    # Parse scan-agents into selected_agents list
    scan_agent_selection: list[str] | None = None
    if args.scan_agents:
        scan_agent_selection = [a.strip() for a in args.scan_agents.split(",") if a.strip()]

    log_event(
        LOGGER,
        "cli_pipeline_start",
        source=args.source,
        tenant_id=args.tenant,
        llm_provider=args.llm_provider or "env_auto",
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
        .run(payload, tenant_id=args.tenant, selected_agents=scan_agent_selection, progress_callback=_cli_progress)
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

    # Security gate evaluation
    if args.gate:
        from security_framework.schemas import PipelineReport as PRModel
        report_obj = PRModel.model_validate(report)
        gate = SecurityGate(GatePolicy())
        gate_result = gate.evaluate(report_obj)
        print(f"\n{gate_result.summary}", file=sys.stderr)
        if not gate_result.passed:
            for v in gate_result.violations:
                print(f"  - {v}", file=sys.stderr)
            sys.exit(gate_result.exit_code)


if __name__ == "__main__":
    main()
