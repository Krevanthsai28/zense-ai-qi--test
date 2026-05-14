"""
Reads Figma tokens and LambdaTest credentials from the platform's
``tenant_source_configs`` + ``source_providers`` tables.

These are configured by the user on the platform's global Integrations page
and stored encrypted with AES-256-GCM.
"""
import logging
from typing import Optional
from dataclasses import dataclass

from app.repositories.db import get_pool
from app.core.crypto import decrypt_secret, mask_secret

logger = logging.getLogger(__name__)


@dataclass
class FigmaConfig:
    config_id: str
    token: str          # decrypted
    token_hint: str     # masked for display


@dataclass
class LambdaTestConfig:
    config_id: str
    username: str
    access_key: str     # decrypted
    access_key_hint: str


async def get_figma_config(tenant_id: str) -> Optional[FigmaConfig]:
    """Get the tenant's active Figma token from TenantSourceConfig."""
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        SELECT tsc.id, tsc.api_token_encrypted, tsc.api_token_hint
        FROM tenant_source_configs tsc
        JOIN source_providers sp ON sp.id = tsc.provider_id
        WHERE tsc.tenant_id = $1
          AND sp.code = 'figma'
          AND tsc.is_enabled = true
        LIMIT 1
        """,
        tenant_id,
    )
    if not row:
        return None
    try:
        token = decrypt_secret(row["api_token_encrypted"])
    except Exception:
        logger.exception("Failed to decrypt Figma token for tenant %s", tenant_id)
        return None
    return FigmaConfig(
        config_id=row["id"],
        token=token,
        token_hint=row["api_token_hint"],
    )


async def get_lambdatest_config(tenant_id: str) -> Optional[LambdaTestConfig]:
    """Get the tenant's active LambdaTest credentials from TenantSourceConfig."""
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        SELECT tsc.id, tsc.email, tsc.api_token_encrypted, tsc.api_token_hint
        FROM tenant_source_configs tsc
        JOIN source_providers sp ON sp.id = tsc.provider_id
        WHERE tsc.tenant_id = $1
          AND sp.code = 'lambdatest'
          AND tsc.is_enabled = true
        LIMIT 1
        """,
        tenant_id,
    )
    if not row:
        return None
    try:
        access_key = decrypt_secret(row["api_token_encrypted"])
    except Exception:
        logger.exception("Failed to decrypt LambdaTest key for tenant %s", tenant_id)
        return None
    return LambdaTestConfig(
        config_id=row["id"],
        username=row["email"] or "",
        access_key=access_key,
        access_key_hint=row["api_token_hint"],
    )
