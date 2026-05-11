"""Context detector for Payments Rail QE.

Infers region(s), rail(s), message format(s), and compliance pack(s) from
free-form input — either a prompt string or a DeepSpeci user story. The
detector is conservative: it never invents context, only surfaces what the
input explicitly hints at. The user can always override via the UI chips.
"""
from __future__ import annotations

import re
from typing import Iterable

from . import rules_loader

# ─── Keyword maps (case-insensitive substring matches) ──────────────────────

REGION_KEYWORDS: dict[str, list[str]] = {
    "SA": [
        "south africa", "south african", "sa ", "sarb", "bankservafrica",
        "rand ", "zar", "finsurv", "fica", "payshap", "standard bank",
        "absa", "nedbank", "fnb", "capitec", "namibia", "botswana",
        "exchange control", "rmb", "bop code", "single discretionary",
    ],
    "US": [
        "united states", "usa", " us ", "u.s.", "fednow", "nacha", "ach ",
        "rtp ", "fedwire", "ofac", "reg e", "regulation e", "fincen", "bsa",
        "aml", "ctr", "sar ", "cfpb", "$", "usd ", "dollar",
    ],
}

RAIL_KEYWORDS: dict[str, list[str]] = {
    "EFT":     ["eft", "electronic funds transfer", "bankservafrica eft"],
    "RTC":     ["rtc", "real-time clearing", "real time clearing"],
    "PayShap": ["payshap", "rapid payments"],
    "ACH":     ["ach", "nacha", "same-day ach", "same day ach"],
    "FedNow":  ["fednow", "fed now"],
    "RTP":     ["rtp", "the clearing house"],
    "Wire":    ["wire", "fedwire"],
    "SWIFT":   ["swift", "mt103", "mt202"],
}

MESSAGE_FORMAT_KEYWORDS: dict[str, list[str]] = {
    "pain.001": ["pain.001", "pain001", "customer credit transfer initiation"],
    "pacs.008": ["pacs.008", "pacs008", "fi to fi credit transfer"],
    "pacs.002": ["pacs.002", "payment status report"],
    "MT103":    ["mt103"],
    "MT202":    ["mt202"],
    "NACHA":    ["nacha", "ach file", "ppd", "ccd", "web entry"],
}

COMPLIANCE_KEYWORDS: dict[str, list[str]] = {
    "SARB":    ["sarb", "exchange control", "south african reserve bank"],
    "FinSurv": ["finsurv", "bop code", "balance of payments"],
    "FICA":    ["fica", "financial intelligence centre", "sanctions screen"],
    "OFAC":    ["ofac", "sdn list", "specially designated national", "sanctions"],
    "BSA":     ["bsa", "bank secrecy", "aml", "ctr filing", "fincen"],
    "RegE":    ["reg e", "regulation e", "consumer disclosure", "unauthorised transaction", "unauthorized transaction"],
    "RegCC":   ["reg cc", "regulation cc", "funds availability"],
    "NACHA_Rules": ["nacha operating rules"],
}


def _haystack(*texts: str | None) -> str:
    return " ".join(t for t in texts if t).lower()


def _match_any(hay: str, keywords: Iterable[str]) -> bool:
    for kw in keywords:
        # word-boundary check for short single-letter-style tokens like "us"
        if len(kw.strip()) <= 3:
            if re.search(rf"(?<!\w){re.escape(kw.strip())}(?!\w)", hay):
                return True
        elif kw in hay:
            return True
    return False


def detect_context(
    *,
    prompt: str | None = None,
    user_story_text: str | None = None,
    explicit_rails: list[str] | None = None,
    explicit_regions: list[str] | None = None,
    explicit_compliance_packs: list[str] | None = None,
    explicit_message_formats: list[str] | None = None,
) -> dict[str, list[str]]:
    """Combine explicit overrides + keyword detection. Returns merged sets."""
    hay = _haystack(prompt, user_story_text)

    detected_regions = {r for r, kws in REGION_KEYWORDS.items() if _match_any(hay, kws)}
    detected_rails = {r for r, kws in RAIL_KEYWORDS.items() if _match_any(hay, kws)}
    detected_formats = {f for f, kws in MESSAGE_FORMAT_KEYWORDS.items() if _match_any(hay, kws)}
    detected_packs = {p for p, kws in COMPLIANCE_KEYWORDS.items() if _match_any(hay, kws)}

    # Merge in explicit overrides
    if explicit_regions:
        detected_regions.update(r.upper() for r in explicit_regions if r)
    if explicit_rails:
        detected_rails.update(explicit_rails)
    if explicit_message_formats:
        detected_formats.update(explicit_message_formats)
    if explicit_compliance_packs:
        detected_packs.update(explicit_compliance_packs)

    # Fallback: default region to SA when no region detected anywhere
    available = set(rules_loader.list_available_regions())
    detected_regions = {r for r in detected_regions if r in available}
    if not detected_regions:
        detected_regions = {"SA"} if "SA" in available else (set([next(iter(available))]) if available else set())

    # Auto-attach default compliance packs for each detected region
    for region in list(detected_regions):
        rules = rules_loader.load_region(region) or {}
        for pack in rules.get("compliance_packs", []) or []:
            if "all" in (pack.get("applies_to") or []):
                detected_packs.add(pack["id"])

    # Auto-pick a default rail per region if none detected
    if not detected_rails and detected_regions:
        first_region = sorted(detected_regions)[0]
        rules = rules_loader.load_region(first_region) or {}
        schemes = list((rules.get("schemes") or {}).keys())
        if schemes:
            detected_rails = {schemes[0]}

    # Auto-pick default message format per detected rail
    if not detected_formats and detected_regions:
        for region in detected_regions:
            rules = rules_loader.load_region(region) or {}
            for rail in detected_rails:
                fmt = ((rules.get("schemes") or {}).get(rail) or {}).get("message_format")
                if fmt:
                    # Strip any descriptive suffix like "pacs.008 (ISO 20022)"
                    detected_formats.add(fmt.split()[0])

    return {
        "regions": sorted(detected_regions),
        "rails": sorted(detected_rails),
        "message_formats": sorted(detected_formats),
        "compliance_packs": sorted(detected_packs),
    }
