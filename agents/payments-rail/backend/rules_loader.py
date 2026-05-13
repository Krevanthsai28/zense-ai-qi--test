"""Rules loader for Payments Rail QE.

Loads YAML rule files from agents/payments-rail/rules/ and exposes a small
typed-ish API for the generator and context detector to consume. Files are
cached after first load.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

_RULES_DIR = Path(__file__).resolve().parent.parent / "rules"
_CACHE: dict[str, dict[str, Any]] = {}
_GLOSSARY_CACHE: dict[str, Any] | None = None

# Files under rules/ that are NOT region rule packs.
_NON_REGION_FILES = {"glossary"}


def list_available_regions() -> list[str]:
    """Region codes for which a rules YAML exists, uppercased."""
    if not _RULES_DIR.exists():
        return []
    return sorted(
        p.stem.upper()
        for p in _RULES_DIR.glob("*.yaml")
        if p.is_file() and p.stem.lower() not in _NON_REGION_FILES
    )


def load_glossary() -> dict[str, Any]:
    """Load and cache the domain glossary + rail classification rules.
    Returns an empty dict if the file is missing."""
    global _GLOSSARY_CACHE
    if _GLOSSARY_CACHE is not None:
        return _GLOSSARY_CACHE
    path = _RULES_DIR / "glossary.yaml"
    if not path.exists():
        _GLOSSARY_CACHE = {}
        return _GLOSSARY_CACHE
    with path.open("r", encoding="utf-8") as f:
        _GLOSSARY_CACHE = yaml.safe_load(f) or {}
    return _GLOSSARY_CACHE


def load_region(region: str) -> dict[str, Any] | None:
    """Load and cache the rule set for `region` (e.g. "SA", "US"). None if missing."""
    key = region.strip().upper()
    if key in _CACHE:
        return _CACHE[key]

    path = _RULES_DIR / f"{key.lower()}.yaml"
    if not path.exists():
        return None

    with path.open("r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    _CACHE[key] = data
    return data


def get_threshold(region: str, threshold_id: str) -> dict[str, Any] | None:
    """Lookup a named threshold inside a region's rules."""
    rules = load_region(region)
    if not rules:
        return None
    for t in rules.get("thresholds", []) or []:
        if t.get("id") == threshold_id:
            return t
    return None


def get_scheme(region: str, scheme_id: str) -> dict[str, Any] | None:
    """Lookup a payment scheme (EFT, RTC, ACH, FedNow, ...) inside a region."""
    rules = load_region(region)
    if not rules:
        return None
    return (rules.get("schemes") or {}).get(scheme_id)


def list_supported_rails() -> list[str]:
    """Aggregate all schemes across all loaded regions."""
    seen: set[str] = set()
    for region in list_available_regions():
        rules = load_region(region) or {}
        seen.update((rules.get("schemes") or {}).keys())
    return sorted(seen)


def list_rails_by_region() -> dict[str, list[str]]:
    """Map each region code to the rails (schemes) supported in that region."""
    out: dict[str, list[str]] = {}
    for region in list_available_regions():
        rules = load_region(region) or {}
        out[region] = sorted((rules.get("schemes") or {}).keys())
    return out


def list_compliance_packs() -> list[dict[str, Any]]:
    """Aggregate compliance packs across all regions, tagged with their region."""
    out: list[dict[str, Any]] = []
    for region in list_available_regions():
        rules = load_region(region) or {}
        for pack in rules.get("compliance_packs", []) or []:
            entry = {
                "id": pack["id"],
                "name": pack.get("name", pack["id"]),
                "regions": [region],
                "applies_to": pack.get("applies_to", []),
            }
            # Merge with existing entry if same id seen across regions
            existing = next((p for p in out if p["id"] == entry["id"]), None)
            if existing:
                if region not in existing["regions"]:
                    existing["regions"].append(region)
            else:
                out.append(entry)
    return out
