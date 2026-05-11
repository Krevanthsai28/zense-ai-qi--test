"""Config loader — reads quality_gates.yaml with fallback to settings.py defaults.

Public API:
    get_gate_config()             → dict  (same shape as QUALITY_GATE_THRESHOLDS)
    get_sixcs_weights()           → dict
    get_security_checklist()      → dict
    get_risk_weights()            → dict
    get_okr_config()              → list
    is_gate_enabled(gate_id)      → bool
    get_refinement_config()       → dict
    get_status_config()           → dict
    get_golden_checklist_config() → dict
    compute_status(score, threshold) → str
"""

import os
from typing import Optional, Dict

import yaml

# ── Locate the YAML file (sibling of this module) ───────────────
_YAML_PATH = os.path.join(os.path.dirname(__file__), "quality_gates.yaml")

_cache: Optional[Dict] = None


def _load_yaml() -> dict:
    """Load and cache the YAML config. Returns {} on failure."""
    global _cache
    if _cache is not None:
        return _cache
    try:
        with open(_YAML_PATH, "r") as f:
            _cache = yaml.safe_load(f) or {}
    except Exception as e:
        print(f"[gate_config] YAML load failed ({e}), falling back to settings.py")
        _cache = {}
    return _cache


def reload():
    """Force re-read (useful in tests or after hot-editing the YAML)."""
    global _cache
    _cache = None
    return _load_yaml()


# ── Fallback defaults (mirror of settings.py) ───────────────────

_DEFAULT_THRESHOLDS = {
    "gate_1_6cs":            {"min": 85,  "target": 90,  "weight": 0.15},
    "gate_2_regulatory":     {"min": 100, "target": 100, "weight": 0.20},
    "gate_3_moscow":         {"min": 80,  "target": 90,  "weight": 0.10},
    "gate_4_okr":            {"min": 70,  "target": 80,  "weight": 0.05},
    "gate_5_feasibility":    {"min": 75,  "target": 85,  "weight": 0.10},
    "gate_6_security":       {"min": 100, "target": 100, "weight": 0.15},
    "gate_7_duplicate":      {"min": 100, "target": 100, "weight": 0.00},
    "gate_8_test_readiness": {"min": 80,  "target": 90,  "weight": 0.10},
    "gate_9_risk":           {"min": 75,  "target": 85,  "weight": 0.15},
    "overall":               {"min": 90,  "target": 95},
}

_DEFAULT_SIXCS = {
    "clarity": 0.20, "completeness": 0.20, "consistency": 0.15,
    "correctness": 0.15, "checkable": 0.15, "context": 0.15,
}

_DEFAULT_SECURITY_CHECKLIST = {
    "data_classification": [
        "Data sensitivity level identified",
        "Data handling requirements specified",
        "Data retention policies defined",
    ],
    "access_control": [
        "Authentication mechanism specified",
        "Authorization model defined (RBAC/ABAC)",
        "Principle of least privilege applied",
    ],
    "data_protection": [
        "Encryption at rest specified",
        "Encryption in transit specified",
        "Data masking for non-production",
    ],
    "audit_monitoring": [
        "Audit logging requirements defined",
        "Security event monitoring included",
        "Log retention period specified",
    ],
}

_DEFAULT_RISK_WEIGHTS = {
    "complexity": 0.30, "business_impact": 0.40,
    "technical_debt": 0.20, "data_sensitivity": 0.10,
}

_DEFAULT_OKR_CONFIG = [
    {"objective": "Improve operational efficiency",
     "key_results": ["Reduce processing time", "Automate workflows"]},
    {"objective": "Enhance customer satisfaction",
     "key_results": ["Improve response time", "Increase usability"]},
    {"objective": "Ensure regulatory compliance",
     "key_results": ["Pass audit requirements", "Meet security standards"]},
]


# ── Public getters ───────────────────────────────────────────────

def get_gate_config() -> dict:
    """Return gate thresholds dict (same shape as QUALITY_GATE_THRESHOLDS).

    Merges YAML `gates:` section with defaults so missing keys are safe.
    """
    cfg = _load_yaml()
    gates_yaml = cfg.get("gates", {})
    if not gates_yaml:
        return dict(_DEFAULT_THRESHOLDS)

    merged = {}
    for gate_id, defaults in _DEFAULT_THRESHOLDS.items():
        yaml_entry = gates_yaml.get(gate_id, {})
        merged[gate_id] = {
            "min": yaml_entry.get("min", defaults.get("min")),
            "target": yaml_entry.get("target", defaults.get("target")),
            "weight": yaml_entry.get("weight", defaults.get("weight", 0.0)),
        }
        # Propagate 'enabled' flag (True if absent)
        if "enabled" in yaml_entry:
            merged[gate_id]["enabled"] = yaml_entry["enabled"]
    return merged


def is_gate_enabled(gate_id: str) -> bool:
    """Check whether a gate is enabled in the YAML config."""
    cfg = _load_yaml()
    gates_yaml = cfg.get("gates", {})
    entry = gates_yaml.get(gate_id, {})
    return entry.get("enabled", True)


def get_sixcs_weights() -> dict:
    cfg = _load_yaml()
    return cfg.get("sixcs_weights", _DEFAULT_SIXCS)


def get_security_checklist() -> dict:
    cfg = _load_yaml()
    return cfg.get("security_checklist", _DEFAULT_SECURITY_CHECKLIST)


def get_risk_weights() -> dict:
    cfg = _load_yaml()
    return cfg.get("risk_weights", _DEFAULT_RISK_WEIGHTS)


def get_okr_config() -> list:
    cfg = _load_yaml()
    return cfg.get("okr_config", _DEFAULT_OKR_CONFIG)


# ── Refinement & status config ───────────────────────────────────

_DEFAULT_REFINEMENT = {
    "max_attempts": 2,  # align with quality_gates.yaml
    "default_threshold": 80,
    "early_stop": True,
    "monotonic_scoring": True,
}

_DEFAULT_STATUS = {
    "amber_margin": 10,
}

_DEFAULT_GOLDEN_CHECKLIST = {
    "enabled": True,
    "max_adjustment": 10,
    "weights": {
        "invest": 0.30,
        "usqs": 0.30,
        "clear_smart": 0.20,
        "who_what_why": 0.20,
    },
}

# ── Blended scoring weights ──────────────────────────────────────
# Hybrid approach: deterministic penalty + LLM-judge + gates + checklist
# When LLM judge is unavailable, its weight is redistributed to penalty + gates.
_DEFAULT_SCORING_BLEND = {
    "penalty_weight": 0.40,       # Deterministic penalty model (primary signal)
    "llm_judge_weight": 0.20,     # LLM-as-a-Judge confidence score (secondary)
    "gates_weight": 0.30,         # Quality gates pipeline
    "checklist_weight": 0.10,     # Golden checklist (INVEST)
    "llm_judge_enabled": True,    # Set False to disable LLM judge entirely
    # Fallback redistribution when LLM judge is unavailable:
    # penalty gets 60% of judge weight, gates gets 40%
    "fallback_redistribution": {"penalty": 0.60, "gates": 0.40},
}


def get_refinement_config() -> dict:
    """Return refinement pipeline settings from YAML (max_attempts, early_stop, etc.)."""
    cfg = _load_yaml()
    yaml_ref = cfg.get("refinement", {})
    merged = dict(_DEFAULT_REFINEMENT)
    merged.update({k: v for k, v in yaml_ref.items() if v is not None})
    return merged


def get_status_config() -> dict:
    """Return status threshold config (amber_margin)."""
    cfg = _load_yaml()
    yaml_status = cfg.get("status", {})
    merged = dict(_DEFAULT_STATUS)
    merged.update({k: v for k, v in yaml_status.items() if v is not None})
    return merged


def get_scoring_blend_config() -> dict:
    """Return blended scoring weights (penalty / llm_judge / gates / checklist)."""
    cfg = _load_yaml()
    yaml_blend = cfg.get("scoring_blend", {})
    merged = dict(_DEFAULT_SCORING_BLEND)
    if yaml_blend:
        merged.update({k: v for k, v in yaml_blend.items() if v is not None})
    return merged


def get_golden_checklist_config() -> dict:
    """Return golden checklist evaluator config."""
    cfg = _load_yaml()
    yaml_gc = cfg.get("golden_checklist", {})
    merged = dict(_DEFAULT_GOLDEN_CHECKLIST)
    if yaml_gc:
        merged.update({k: v for k, v in yaml_gc.items() if v is not None})
    return merged


def compute_status(score: float, threshold: int) -> str:
    """Compute Green/Amber/Red status based on score vs dynamic threshold.

    - Green: score >= threshold
    - Amber: score >= (threshold - amber_margin)
    - Red:   score < (threshold - amber_margin)
    """
    amber_margin = get_status_config().get("amber_margin", 10)
    if score >= threshold:
        return "green"
    elif score >= (threshold - amber_margin):
        return "amber"
    else:
        return "red"


# ── Gate 0: Domain-based gate routing ────────────────────────────

def get_domain_gate_routing() -> dict:
    """Return domain_gate_routing config from YAML."""
    cfg = _load_yaml()
    return cfg.get("domain_gate_routing", {})


def get_gate_applicability(domain: str) -> dict[str, str]:
    """Determine gate applicability levels for a given domain.

    Returns a dict: {gate_id: "required" | "optional" | "skip"}
    for all 9 gates.

    Logic:
    1. Gates in always_required → "required" for all domains
    2. Domain-specific overrides add required/optional/skip
    3. Gates not mentioned default to "optional"
    """
    routing = get_domain_gate_routing()
    always_required = set(routing.get("always_required", []))

    # Normalize domain for matching
    domain_lower = domain.lower().strip()
    domains_cfg = routing.get("domains", {})
    default_cfg = routing.get("default", {})

    # Find matching domain config (case-insensitive partial match)
    domain_overrides = None
    for cfg_domain, cfg_val in domains_cfg.items():
        if cfg_domain.lower() in domain_lower or domain_lower in cfg_domain.lower():
            domain_overrides = cfg_val
            break

    if domain_overrides is None:
        domain_overrides = default_cfg

    # Build applicability map for all gates
    all_gate_ids = [
        "gate_1_6cs", "gate_2_regulatory", "gate_3_moscow", "gate_4_okr",
        "gate_5_feasibility", "gate_6_security", "gate_7_duplicate",
        "gate_8_test_readiness", "gate_9_risk",
    ]

    skip_set = set(domain_overrides.get("skip", []))
    required_set = set(domain_overrides.get("required", []))
    optional_set = set(domain_overrides.get("optional", []))

    applicability = {}
    for gate_id in all_gate_ids:
        if gate_id in skip_set:
            applicability[gate_id] = "skip"
        elif gate_id in always_required or gate_id in required_set:
            applicability[gate_id] = "required"
        elif gate_id in optional_set:
            applicability[gate_id] = "optional"
        else:
            # Not mentioned anywhere → default to optional
            applicability[gate_id] = "optional"

    return applicability
