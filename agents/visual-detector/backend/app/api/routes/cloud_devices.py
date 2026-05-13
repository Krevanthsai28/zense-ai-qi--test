from fastapi import APIRouter, HTTPException
from app.core.cloud_devices import get_catalog, list_devices

router = APIRouter(prefix="/cloud-devices", tags=["Cloud Devices"])


@router.get("")
async def get_device_catalog() -> dict:
    """Return the full cloud device catalog."""
    return get_catalog()


@router.get("/{platform}")
async def get_devices_for_platform(platform: str) -> list[dict]:
    """Return devices for a specific platform ('android' or 'ios')."""
    if platform not in ("android", "ios"):
        raise HTTPException(status_code=400, detail={
            "code": "INVALID_PLATFORM",
            "message": f"Platform must be 'android' or 'ios', got '{platform}'.",
        })
    return list_devices(platform)
