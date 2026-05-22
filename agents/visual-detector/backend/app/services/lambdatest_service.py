"""
LambdaTest credential validation.
Calls the LambdaTest REST API to verify username + access key.
"""
import logging
import httpx

logger = logging.getLogger(__name__)

_LT_API_BASE = "https://api.lambdatest.com/automation/api/v1"


async def validate_credentials(username: str, access_key: str) -> tuple[bool, str]:
    """
    Test LambdaTest credentials by calling a lightweight API endpoint.
    Returns (ok, message).
    """
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                f"{_LT_API_BASE}/builds",
                auth=(username, access_key),
                params={"limit": 1},
            )
        if resp.status_code == 200:
            return True, "Connection successful."
        if resp.status_code == 401:
            return False, "Invalid credentials — check username and access key."
        return False, f"Unexpected response from LambdaTest (HTTP {resp.status_code})."
    except httpx.TimeoutException:
        return False, "Connection timed out — LambdaTest API unreachable."
    except Exception as exc:
        logger.warning("LambdaTest validation error: %s", exc)
        return False, f"Connection failed: {exc}"
