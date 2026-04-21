"""Gate 2: Regulatory Compliance — domain-specific checklist evaluation.

Scans user stories for references to domain-specific regulatory requirements.
Uses keyword matching against the REGULATORY_RULESETS configuration.
Now context-aware: checks only apply when story content is relevant.

  - PCI-DSS only when payment/card data keywords present
  - WCAG only when UI/accessibility keywords present
  - Privacy only when personal data keywords present

Pass threshold: 100% of APPLICABLE regulations addressed
"""

import re

# ── Per-check content triggers ──────────────────────────────────
# A check is only applicable if the story content matches its trigger keywords.
# If no trigger is defined for a check, it's always applicable.
_CHECK_TRIGGERS = {
    # E-commerce
    "Payment security (PCI-DSS) referenced": [
        "payment", "credit card", "debit card", "pci", "card data",
        "card number", "cvv", "checkout", "billing", "charge",
        "stripe", "paypal", "transaction",
    ],
    "Privacy policy / data consent specified": [
        "personal data", "pii", "consent", "privacy", "cookie",
        "tracking", "email", "profile", "registration", "sign up",
        "gdpr", "ccpa", "data collection",
    ],
    "Accessibility requirements (WCAG) included": [
        "ui", "interface", "display", "screen", "page", "form",
        "button", "input", "navigation", "wcag", "accessibility",
        "visual", "layout", "responsive", "modal", "dialog",
    ],
    "Tax calculation logic defined": [
        "tax", "vat", "gst", "invoice", "pricing", "checkout",
        "order total", "subtotal",
    ],
    "Consumer data protection addressed": [
        "personal data", "customer data", "pii", "email", "address",
        "phone", "profile", "account", "registration", "gdpr", "ccpa",
    ],
    # Healthcare
    "PHI/PII data protection specified": [
        "patient", "phi", "pii", "medical record", "health data",
        "personal data", "ssn", "date of birth",
    ],
    "Breach notification procedures referenced": [
        "breach", "incident", "notification", "alert", "security event",
    ],
    # Financial
    "Payment data encryption specified": [
        "payment", "credit", "debit", "card", "encryption", "pci",
        "transaction", "transfer", "wire",
    ],
    "Fraud detection/monitoring referenced": [
        "fraud", "suspicious", "anomaly", "monitoring", "alert",
        "transaction", "unusual activity",
    ],
}


def _detect_domain_from_keywords(stories: list, rulesets: dict) -> str:
    """Detect best-matching domain from story content if domain is generic."""
    full_text = " ".join(
        s.get("description", "") + " " + " ".join(s.get("acceptance_criteria", []))
        for s in stories if isinstance(s, dict)
    ).lower()

    best_domain = "generic"
    best_count = 0
    for domain, config in rulesets.items():
        if domain == "generic":
            continue
        keywords = config.get("keywords", [])
        count = sum(1 for kw in keywords if kw.lower() in full_text)
        if count > best_count:
            best_count = count
            best_domain = domain

    return best_domain if best_count >= 2 else "generic"


def _check_is_applicable(check: str, full_text: str) -> bool:
    """Determine if a regulatory check is applicable to the given story content.

    Returns True if the check's trigger keywords appear in the content,
    or if no triggers are defined (always applicable).
    """
    triggers = _CHECK_TRIGGERS.get(check)
    if not triggers:
        # No triggers defined — check is always applicable
        return True

    # Check requires at least 1 trigger keyword to be present in content
    return any(trigger in full_text for trigger in triggers)


def evaluate_regulatory(stories: list, domain: str = "General software") -> dict:
    """Run Gate 2: Regulatory compliance evaluation.

    Context-aware: only evaluates checks that are relevant to the actual
    story content. A login story in e-commerce won't trigger PCI-DSS checks.
    """
    from config.settings import REGULATORY_RULESETS

    # Normalize domain
    domain_key = domain.lower().replace(" ", "").replace("-", "")
    domain_map = {
        "healthcare": "healthcare", "health": "healthcare", "medical": "healthcare",
        "financial": "financial", "finance": "financial", "banking": "financial",
        "fintech": "financial",
        "ecommerce": "ecommerce", "e-commerce": "ecommerce", "retail": "ecommerce",
        "manufacturing": "manufacturing", "supplychain": "manufacturing",
        "logistics": "logistics", "transportation": "logistics",
        "construction": "construction", "realestate": "construction",
        "general": "generic", "generalsoftware": "generic", "generic": "generic",
        "software": "generic", "other": "generic",
    }

    resolved_domain = domain_map.get(domain_key, None)
    if not resolved_domain:
        resolved_domain = _detect_domain_from_keywords(stories, REGULATORY_RULESETS)

    # For generic/unrecognized domains, this gate is not applicable
    is_applicable = resolved_domain != "generic"

    ruleset = REGULATORY_RULESETS.get(resolved_domain, REGULATORY_RULESETS["generic"])
    standards = ruleset.get("standards", [])
    checks = ruleset.get("checks", [])

    # Build full text corpus from all stories
    full_text = " ".join(
        s.get("description", "") + " " + " ".join(s.get("acceptance_criteria", []))
        for s in stories if isinstance(s, dict)
    ).lower()

    check_results = []
    passed_checks = 0
    applicable_checks = 0
    skipped_checks = 0

    for check in checks:
        # Context-aware: skip checks that aren't relevant to the content
        if not _check_is_applicable(check, full_text):
            check_results.append({
                "check": check,
                "found": True,  # Treat as passed (not applicable)
                "applicable": False,
                "evidence": "not applicable to story content — skipped",
            })
            skipped_checks += 1
            passed_checks += 1  # Skipped checks don't penalize
            applicable_checks += 1  # Still count in denominator for scoring
            continue

        applicable_checks += 1
        # Generate search terms from the check description
        search_terms = [w.lower() for w in check.split() if len(w) > 3]
        # A check passes if at least 2 key terms appear in stories
        found_terms = [t for t in search_terms if t in full_text]
        found = len(found_terms) >= 2

        check_results.append({
            "check": check,
            "found": found,
            "applicable": True,
            "evidence": ", ".join(found_terms[:3]) if found else "not addressed",
        })
        if found:
            passed_checks += 1

    total_checks = max(applicable_checks, 1)
    score = round((passed_checks / total_checks) * 100)

    # Build reason and suggested_fix from check results
    if not is_applicable:
        reason = f"Not applicable for '{resolved_domain}' domain — auto-pass"
        suggested_fix = "No action needed"
    else:
        failed_checks = [c["check"] for c in check_results if c.get("applicable", True) and not c["found"]]
        if failed_checks:
            reason = f"{len(failed_checks)}/{applicable_checks} applicable regulatory checks not addressed: {', '.join(failed_checks[:3])}"
            suggested_fix = f"Add references to: {'; '.join(failed_checks[:3])}"
        else:
            applicable_real = applicable_checks - skipped_checks
            reason = f"All {applicable_real} applicable regulatory checks addressed for {resolved_domain} domain ({skipped_checks} checks skipped as not relevant to content)"
            suggested_fix = "No action needed"

    failed_issues = [c["check"] for c in check_results if c.get("applicable", True) and not c["found"]] if is_applicable else []

    return {
        "gate_name": "Regulatory Compliance",
        "gate_id": "gate_2_regulatory",
        "score": score if is_applicable else 100,
        "pass": (score >= 100) if is_applicable else True,
        "threshold": 100,
        "confidence": 1.0,
        "issues": [f"Missing regulatory check: {c}" for c in failed_issues],
        "reasoning": [reason],
        "suggestions": [suggested_fix] if suggested_fix != "No action needed" else [],
        "applicable": is_applicable,
        "detected_domain": resolved_domain,
        "applicable_standards": standards,
        "checks": check_results,
        "skipped_checks": skipped_checks,
        "reason": reason,
        "suggested_fix": suggested_fix,
        "details": f"Regulatory compliance: {passed_checks}/{total_checks} checks passed for {resolved_domain} domain ({skipped_checks} skipped, standards: {', '.join(standards)})" if is_applicable else f"Regulatory gate not applicable for '{resolved_domain}' domain — auto-pass",
    }
