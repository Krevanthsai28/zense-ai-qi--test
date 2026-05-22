from __future__ import annotations

import os
import subprocess
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from security_framework.gateway.auth import GatewayAuthContext, RbacEngine
from security_framework.gateway.audit import AuditLogger
from security_framework.gateway.rate_limiter import TokenBucketRateLimiter
from security_framework.gateway.registry import ToolRegistry
from security_framework.internal_logging import get_logger, log_event

LOGGER = get_logger(__name__)

_MAX_OUTPUT_BYTES = 1_048_576  # 1 MB


@dataclass
class ToolResult:
    tool_id: str
    exit_code: int
    stdout: str = ""
    stderr: str = ""
    duration_ms: float = 0.0
    correlation_id: str = ""
    error: str = ""


class ToolExecutor:
    def __init__(
        self,
        registry: ToolRegistry | None = None,
        rbac: RbacEngine | None = None,
        rate_limiter: TokenBucketRateLimiter | None = None,
        audit: AuditLogger | None = None,
    ) -> None:
        self.registry = registry or ToolRegistry()
        self.rbac = rbac or RbacEngine()
        self.rate_limiter = rate_limiter or TokenBucketRateLimiter()
        self.audit = audit or AuditLogger()

    def invoke(
        self,
        context: GatewayAuthContext,
        tool_id: str,
        args: List[str],
        timeout: int = 300,
        operation: str = "scan",
        env_override: Dict[str, str] | None = None,
    ) -> ToolResult:
        # 1. Look up tool manifest
        try:
            manifest = self.registry.get_tool(tool_id)
        except KeyError as exc:
            return ToolResult(tool_id=tool_id, exit_code=-1, error=str(exc))

        # 2. RBAC check
        if not self.rbac.can_invoke(context, tool_id, operation, manifest.allowed_roles):
            return ToolResult(
                tool_id=tool_id,
                exit_code=-1,
                error=f"RBAC denied: {context.caller_id} lacks required roles for {tool_id}",
            )

        # 3. Rate limit
        if not self.rate_limiter.allow(tool_id, context.tenant_id, manifest.rate_limit_rpm):
            return ToolResult(
                tool_id=tool_id,
                exit_code=-1,
                error=f"Rate limit exceeded for {tool_id} (tenant={context.tenant_id})",
            )

        # 4. Validate binary integrity
        if not self.registry.validate_binary(tool_id):
            return ToolResult(
                tool_id=tool_id,
                exit_code=-1,
                error=f"Binary integrity check failed for {tool_id}",
            )

        # 5. Execute in sandbox subprocess
        cmd = [manifest.binary_path] + args if manifest.binary_path else args
        env = dict(os.environ)
        if env_override:
            env.update(env_override)

        start = time.monotonic()
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout,
                env=env,
            )
            duration_ms = (time.monotonic() - start) * 1000.0
            stdout = proc.stdout[:_MAX_OUTPUT_BYTES] if proc.stdout else ""
            stderr = proc.stderr[:_MAX_OUTPUT_BYTES] if proc.stderr else ""

            result = ToolResult(
                tool_id=tool_id,
                exit_code=proc.returncode,
                stdout=stdout,
                stderr=stderr,
                duration_ms=round(duration_ms, 2),
                correlation_id=context.correlation_id,
            )
        except subprocess.TimeoutExpired:
            duration_ms = (time.monotonic() - start) * 1000.0
            result = ToolResult(
                tool_id=tool_id,
                exit_code=-1,
                error=f"Tool {tool_id} timed out after {timeout}s",
                duration_ms=round(duration_ms, 2),
                correlation_id=context.correlation_id,
            )
        except FileNotFoundError:
            result = ToolResult(
                tool_id=tool_id,
                exit_code=-1,
                error=f"Binary not found: {manifest.binary_path}",
                correlation_id=context.correlation_id,
            )

        # 6. Audit log
        self.audit.log(
            caller_id=context.caller_id,
            tenant_id=context.tenant_id,
            tool_id=tool_id,
            operation=operation,
            args_summary=" ".join(args[:5]),
            result_code=result.exit_code,
            duration_ms=result.duration_ms,
            correlation_id=context.correlation_id,
        )

        return result
