"""
Device profile definitions.
Each profile maps to viewport dimensions, device scale factor, and Figma export scale.
"""

DEVICE_PROFILES: dict[str, dict] = {
    "desktop": {
        "label": "Desktop",
        "viewportWidth": 1440,
        "viewportHeight": 900,
        "deviceScaleFactor": 1,
        "figmaScale": 2.0,
        "userAgent": None,
    },
    "mobile": {
        "label": "Mobile",
        "viewportWidth": 375,
        "viewportHeight": 812,
        "deviceScaleFactor": 2,
        "figmaScale": 2.0,
        "userAgent": None,
    },
}

DEFAULT_PROFILE = "desktop"


def get_profile(name: str) -> dict:
    """Return profile dict by name. Falls back to desktop if name is unknown."""
    return DEVICE_PROFILES.get(name, DEVICE_PROFILES[DEFAULT_PROFILE])
