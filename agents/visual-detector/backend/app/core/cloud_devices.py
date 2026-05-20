"""
Loads the cloud device catalog from cloud_device_catalog.json.
The catalog is a static JSON file listing LambdaTest devices available
for Android and iOS real-device testing.
"""
import json
from pathlib import Path
from typing import Optional

_CATALOG_PATH = Path(__file__).parent / "cloud_device_catalog.json"
_catalog: Optional[dict] = None


def _load() -> dict:
    global _catalog
    if _catalog is None:
        _catalog = json.loads(_CATALOG_PATH.read_text(encoding="utf-8"))
    return _catalog


def get_catalog() -> dict:
    """Return the full catalog: {android: [...], ios: [...]}."""
    return _load()


def list_devices(platform: str) -> list[dict]:
    """Return device list for a platform ('android' or 'ios')."""
    return _load().get(platform, [])


def get_device(platform: str, device_id: str) -> Optional[dict]:
    """Look up a single device by platform and id."""
    for device in list_devices(platform):
        if device["id"] == device_id:
            return device
    return None
