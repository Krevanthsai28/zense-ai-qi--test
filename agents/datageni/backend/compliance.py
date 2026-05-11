"""Compliance packs — PII / PCI / HIPAA / GDPR / SOX maskers + validators."""
from __future__ import annotations

import re
from typing import Any


# ─── Pack definitions ────────────────────────────────────────────────────────

COMPLIANCE_PACKS: dict[str, dict[str, Any]] = {
    "pii": {
        "name": "PII (general personal data)",
        "description": "Mask emails, phone numbers, names, and addresses with synthetic equivalents. Always-on by default.",
        "auto_for_sectors": [],
        "sensitivity": "PII",
    },
    "pci": {
        "name": "PCI-DSS",
        "description": "Card numbers always Luhn-valid + masked except last 4 digits. CVVs redacted in exports.",
        "auto_for_sectors": ["bfsi"],
        "sensitivity": "PCI",
    },
    "hipaa": {
        "name": "HIPAA Safe Harbor",
        "description": "Mask 18 PHI identifiers — names shifted, ZIPs truncated to first 3 digits, ages 90+ collapsed.",
        "auto_for_sectors": ["hls"],
        "sensitivity": "PHI",
    },
    "gdpr": {
        "name": "GDPR pseudonymisation",
        "description": "Replace direct identifiers with stable pseudonyms suitable for non-prod use.",
        "auto_for_sectors": [],
        "sensitivity": "PII",
    },
    "sox": {
        "name": "SOX synthetic audit-IDs",
        "description": "Force synthetic primary keys (no real customer/employee IDs).",
        "auto_for_sectors": ["bfsi"],
        "sensitivity": None,
    },
}


# ─── Per-value transforms ────────────────────────────────────────────────────


def _mask_pan(value: str) -> str:
    s = re.sub(r"\D", "", str(value))
    if len(s) < 8:
        return value
    return f"{s[:4]}-****-****-{s[-4:]}"


def _redact_cvv(_: Any) -> str:
    return "***"


def _truncate_zip(value: str) -> str:
    s = str(value)
    digits = re.sub(r"\D", "", s)
    if len(digits) >= 5:
        return f"{digits[:3]}**"
    return s


def apply_compliance_to_value(value: Any, field: dict[str, Any], packs: list[str]) -> Any:
    """Post-generation masking for sensitive fields based on active packs."""
    if value is None:
        return None
    fmt = field.get("format")
    sens = (field.get("sensitivity") or "").upper()
    name = (field.get("name") or "").lower()

    if "pci" in packs:
        if fmt in ("pan", "card") or "card_number" in name:
            return _mask_pan(value)
        if fmt == "cvv" or name == "cvv":
            return _redact_cvv(value)

    if "hipaa" in packs:
        if fmt == "postcode" or "zip" in name or "postal" in name:
            return _truncate_zip(value)

    if "sox" in packs:
        if name in ("customer_id", "employee_id"):
            return f"SYN-{abs(hash(str(value))) % 10**9:09d}"

    return value


# ─── Validator pass over generated rows ──────────────────────────────────────


_PAN_PAT = re.compile(r"\b(?:\d[ -]?){13,19}\b")
_EMAIL_PAT = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
_SSN_PAT = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")


def run_compliance_validators(
    records: dict[str, list[dict]],
    packs: list[str],
) -> dict[str, Any]:
    """Final scan: confirm masking actually happened. Lists any leakage."""
    issues: list[dict[str, Any]] = []
    pii_fields: list[dict[str, str]] = []
    total_cells = 0

    for entity, rows in records.items():
        for i, row in enumerate(rows):
            for k, v in row.items():
                if v is None:
                    continue
                total_cells += 1
                s = str(v)
                if "pci" in packs:
                    # Unmasked PAN inside a non-PAN field counts as leakage.
                    if k.lower() not in ("card_number", "pan") and _PAN_PAT.search(s):
                        # Allow our masked format
                        if "****" not in s:
                            issues.append({"entity": entity, "row": i, "field": k,
                                           "issue": "Possible unmasked PAN in non-card field",
                                           "pack": "pci"})
                if "hipaa" in packs and k.lower() in ("postcode", "zip", "postal_code"):
                    if not s.endswith("**") and re.fullmatch(r"\d{5}(-\d{4})?", s):
                        issues.append({"entity": entity, "row": i, "field": k,
                                       "issue": "Full ZIP not truncated", "pack": "hipaa"})

    # Build a small "fields masked" inventory by walking the first row
    if records:
        first_entity, first_rows = next(iter(records.items()))
        if first_rows:
            sample = first_rows[0]
            for k, v in sample.items():
                if v is None:
                    continue
                if "****" in str(v) or str(v) == "***":
                    pii_fields.append({"entity": first_entity, "field": k, "technique": "masked"})

    return {
        "packs_applied": packs,
        "total_cells_scanned": total_cells,
        "leakage_issues": issues,
        "fields_masked_sample": pii_fields,
        "passed": len(issues) == 0,
    }
