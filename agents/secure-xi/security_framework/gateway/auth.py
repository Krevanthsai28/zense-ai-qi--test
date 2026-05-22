from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set

from security_framework.internal_logging import get_logger, log_event

LOGGER = get_logger(__name__)

_ROLE_HIERARCHY: Dict[str, Set[str]] = {
    "admin": {"admin", "scanner", "analyst", "readonly"},
    "scanner": {"scanner", "analyst", "readonly"},
    "analyst": {"analyst", "readonly"},
    "readonly": {"readonly"},
}


@dataclass
class GatewayAuthContext:
    caller_id: str
    roles: List[str] = field(default_factory=lambda: ["readonly"])
    tenant_id: str = "TENANT_DEFAULT"
    correlation_id: str = ""
    issued_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class RbacEngine:
    def __init__(self) -> None:
        self._effective_cache: Dict[str, Set[str]] = {}

    def _effective_roles(self, roles: List[str]) -> Set[str]:
        key = ",".join(sorted(roles))
        if key in self._effective_cache:
            return self._effective_cache[key]
        effective: Set[str] = set()
        for role in roles:
            effective.update(_ROLE_HIERARCHY.get(role.lower(), set()))
        self._effective_cache[key] = effective
        return effective

    def can_invoke(self, context: GatewayAuthContext, tool_id: str, operation: str, allowed_roles: List[str]) -> bool:
        effective = self._effective_roles(context.roles)
        if not allowed_roles:
            granted = "readonly" not in effective or len(effective) > 1
        else:
            granted = bool(effective & {r.lower() for r in allowed_roles})

        if not granted:
            log_event(
                LOGGER,
                "rbac_denied",
                caller_id=context.caller_id,
                tenant_id=context.tenant_id,
                tool_id=tool_id,
                operation=operation,
                roles=context.roles,
            )
        return granted
