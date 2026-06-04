from __future__ import annotations
import json
import re
from collections import Counter
from src.agents.base import AgentBase
from src.llm.client import LLMClient

# ── Keyword dictionaries for domain detection ─────────────────────
# Aligned with DeepSpeci's domain_detector.py for consistent results.

_DOMAIN_KEYWORDS = {
    "healthcare": [
        "patient", "provider", "diagnosis", "clinical", "treatment",
        "medical record", "ehr", "emr", "hipaa", "prescription", "dosage",
        "pharmacy", "lab result", "vitals", "appointment", "referral",
        "discharge", "icd", "cpt", "fhir", "hl7", "telehealth",
        "insurance claim", "copay", "deductible", "prior authorization",
        "prognosis", "symptom", "chronic", "acute care",
    ],
    "financial_services": [
        "loan", "borrower", "credit score", "risk assessment", "interest rate",
        "bank account", "transaction", "repayment", "mortgage", "deposit", "withdrawal",
        "banking", "fintech", "ledger", "debit", "credit", "wire transfer",
        "overdraft", "collateral", "amortization", "fico", "underwriting",
        "kyc", "aml", "anti-money laundering", "know your customer",
        "payment gateway", "clearing", "settlement", "forex", "currency",
        "savings account", "checking account", "atm", "swift", "iban",
        "credit card", "loan origination", "disbursement",
        "transfer", "beneficiary", "balance", "payment", "fund",
        "bank", "interest", "neft", "rtgs", "upi", "ifsc",
    ],
    "ecommerce_retail": [
        "shopping cart", "checkout", "product catalog", "sku",
        "order fulfillment", "shipping", "wishlist", "add to cart",
        "marketplace", "storefront", "coupon", "discount code", "product listing",
        "return policy", "refund", "payment processing", "merchant",
        "buy now", "price comparison", "customer review", "rating",
        "ecommerce", "e-commerce", "login", "register", "forgot password",
        "social login", "account", "orders", "order history", "cart",
        "inventory", "product", "catalog", "price", "promo code",
    ],
    "telecom": [
        "subscriber", "sim card", "roaming", "bandwidth", "data plan",
        "call record", "cdr", "network", "base station", "5g", "lte",
        "mobile number", "portability", "voip", "telecom", "handset",
        "prepaid", "postpaid", "recharge", "tariff", "carrier",
    ],
    "logistics_transportation": [
        "shipment", "warehouse", "freight", "supply chain", "delivery route",
        "tracking number", "carrier", "last mile", "dispatch", "fleet",
        "bill of lading", "customs", "container", "logistics",
        "inventory management", "pick and pack", "distribution center",
        "consignment", "manifest", "port", "3pl",
    ],
    "manufacturing_supply_chain": [
        "bom", "bill of materials", "work order", "routing", "production",
        "assembly", "lot", "batch", "serial number", "bin location",
        "fifo", "lifo", "rfq", "vendor", "supplier", "receiving", "inspection",
    ],
    "construction_real_estate": [
        "change order", "rfi", "submittal", "lien waiver",
        "bid", "bond", "retainage", "substantial completion", "punch list",
        "lease", "tenant", "rent", "maintenance",
    ],
    "gaming": [
        "game", "player", "gameplay", "game mode", "multiplayer", "single player",
        "matchmaking", "leaderboard", "score", "level", "quest", "mission",
        "character", "avatar", "npc", "boss fight", "loot",
        "game engine", "unity", "unreal engine", "sprite", "texture", "shader",
        "fps", "rpg", "mmorpg", "moba", "battle royale", "sandbox",
        "esports", "tournament", "ranked", "competitive", "casual",
        "ea sports", "fifa", "madden", "nba 2k", "call of duty", "fortnite",
        "steam", "playstation", "xbox", "nintendo", "console", "pc gaming",
        "game studio", "game developer", "game design", "game server",
        "lobby", "spawn", "respawn", "power-up", "health bar", "xp",
        "experience points", "skill tree", "crafting", "in-game",
        "microtransaction", "loot box", "season pass", "battle pass",
        "game session", "save game", "checkpoint", "difficulty",
        "co-op", "pvp", "pve", "clan", "guild", "raid",
        "controller", "joystick", "gamepad",
    ],
}


def _detect_domain_by_keywords(text: str) -> tuple[str, float]:
    """Detect domain using keyword frequency analysis with word-boundary matching.

    Aligned with DeepSpeci's detect_domain_by_keywords() for consistent results.
    Returns (domain, confidence) where confidence is 0.0-1.0.
    """
    text_lower = text.lower()
    scores: dict[str, float] = {}

    for domain, keywords in _DOMAIN_KEYWORDS.items():
        hits = 0
        for kw in keywords:
            if " " in kw:
                hits += len(re.findall(re.escape(kw), text_lower))
            else:
                hits += len(re.findall(r'\b' + re.escape(kw) + r'\b', text_lower))
        if hits > 0:
            # Normalize by keyword count to avoid bias toward larger dictionaries
            scores[domain] = hits / len(keywords)

    if not scores:
        return "generic", 0.0

    best_domain = max(scores, key=scores.get)  # type: ignore[arg-type]
    best_score = scores[best_domain]

    if best_score < 0.05:
        return "generic", best_score

    # Confidence based on signal strength and margin over second-best
    sorted_scores = sorted(scores.values(), reverse=True)
    margin = sorted_scores[0] - (sorted_scores[1] if len(sorted_scores) > 1 else 0)
    confidence = min(1.0, best_score * 2 + margin)

    return best_domain, confidence


# Sector → candidate domains for LLM-based detection (aligned with DeepSpeci)
_SECTOR_PREFERRED_DOMAINS = {
    "bfsi": ["financial_services", "insurance"],
    "mcs": ["ecommerce_retail", "logistics_transportation"],
    "hls": ["healthcare"],
    "tmt": ["telecom", "gaming"],
}

_SECTOR_FALLBACK_DOMAIN = {
    "bfsi": "financial_services",
    "mcs": "ecommerce_retail",
    "hls": "healthcare",
    "tmt": "telecom",
}


def _extract_roles_and_access_signals(text: str) -> tuple[list[str], list[str]]:
    """Extract explicit/implicit user roles and permission-related phrases.

    Returns:
      (roles, access_control_signals)
    """
    role_patterns = [
        r"\b(admin(?:istrator)?|manager|approver|reviewer|editor|owner|viewer|tester|auditor|operator)\b",
        r"\bas\s+a[n]?\s+([^,\.\n]+)",
        r"\b(role(?:\s+of)?\s+[^,\.\n]+)",
    ]
    access_patterns = [
        r"\b(permission|authorized|unauthorized|access control|forbidden|rbac|least privilege)\b",
        r"\b(can|cannot|must not|only)\s+[^,\.\n]{0,80}\b(create|update|delete|approve|view|edit)\b",
    ]

    roles: set[str] = set()
    for pattern in role_patterns:
        for match in re.findall(pattern, text, flags=re.I):
            role = (match if isinstance(match, str) else " ".join(match)).strip()
            role = re.sub(r"\s+", " ", role)
            if role and len(role) <= 60:
                roles.add(role.title())

    access_signals: set[str] = set()
    for pattern in access_patterns:
        for match in re.findall(pattern, text, flags=re.I):
            signal = (match if isinstance(match, str) else " ".join(match)).strip()
            signal = re.sub(r"\s+", " ", signal)
            if signal:
                access_signals.add(signal)

    return sorted(roles)[:8], sorted(access_signals)[:10]


def _resolve_domain_with_llm(
    detected_domain: str,
    keyword_confidence: float,
    sector_hint: str,
    text: str,
    llm_config: dict,
) -> str:
    """Use LLM to detect the correct domain when sector hint is available.

    Similar to DeepSpeci's resolve_domain_with_sector().
    Falls back to sector default if LLM call fails.
    """
    preferred = _SECTOR_PREFERRED_DOMAINS.get(sector_hint, [])
    fallback = _SECTOR_FALLBACK_DOMAIN.get(sector_hint)
    if not fallback:
        return detected_domain

    candidate_domains = preferred + ["generic"]
    domain_list = "\n".join(f"- {d}" for d in candidate_domains)

    try:
        client = LLMClient(
            model=llm_config.get("model", ""),
            api_key=llm_config.get("api_key", ""),
            base_url=llm_config.get("base_url", ""),
            temperature=0.1,
            max_tokens=256,
            use_json_format=llm_config.get("use_json_format", True),
            provider=llm_config.get("provider", "google"),
        )
        if not client.is_configured():
            print(f"[CaseGeni] A2 LLM not configured — using sector fallback '{fallback}'")
            return fallback

        system = "You are a domain classification expert. Return strict JSON only."
        user_msg = (
            f"Analyze the following document and determine which business domain it belongs to.\n\n"
            f"Choose EXACTLY ONE from this list:\n{domain_list}\n\n"
            f"Rules:\n"
            f"- Pick the domain that best matches the document's business context.\n"
            f"- Pick \"generic\" ONLY if the content has no clear connection to any specific domain.\n"
            f"- Base your decision on the overall business intent, not just individual keywords.\n\n"
            f"Return ONLY a JSON object: {{\"domain\": \"CHOSEN_DOMAIN\"}}\n\n"
            f"Document:\n{text[:4000]}"
        )

        payload = client.generate_json(system, user_msg)
        llm_domain = ""
        if isinstance(payload, dict):
            llm_domain = payload.get("domain", "").strip()

        if llm_domain in candidate_domains:
            print(f"[CaseGeni] A2 LLM domain detection: '{llm_domain}' (sector={sector_hint}, keyword='{detected_domain}'@{keyword_confidence:.2f})")
            if llm_domain == "generic":
                print(f"[CaseGeni] A2 LLM chose generic → using sector fallback '{fallback}'")
                return fallback
            return llm_domain
        else:
            print(f"[CaseGeni] A2 LLM returned '{llm_domain}' not in candidates — using fallback '{fallback}'")
            return fallback

    except Exception as e:
        print(f"[CaseGeni] A2 LLM domain detection failed: {e} — using fallback '{fallback}'")
        return fallback


class A2DomainApp(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A2 Domain and app - Offline.updated.json")

    def execute(self, document_text: str, project_state: str, state_driven_focus: str,
                sector_hint: str = "", llm_config: dict | None = None) -> dict:
        # ── Domain detection using DeepSpeci-aligned keyword matching ──
        detected_domain, confidence = _detect_domain_by_keywords(document_text)

        # Use LLM to validate/override domain when sector hint is available
        if sector_hint and llm_config:
            detected_domain = _resolve_domain_with_llm(
                detected_domain, confidence, sector_hint, document_text, llm_config)
            confidence = max(confidence, 0.5)
        elif sector_hint and sector_hint in _SECTOR_FALLBACK_DOMAIN:
            # No LLM config — use simple sector fallback for ambiguous cases
            sector_domain = _SECTOR_FALLBACK_DOMAIN[sector_hint]
            if detected_domain != sector_domain and confidence < 0.6:
                print(f"[CaseGeni] A2 sector override: {detected_domain} → {sector_domain} (sector={sector_hint}, confidence={confidence:.2f})")
                detected_domain = sector_domain
                confidence = max(confidence, 0.5)

        # Fall back to config-based detection if new keywords found nothing
        if detected_domain == "generic" and confidence == 0.0:
            text = document_text.lower()
            keywords = self.config["domain_keywords"]
            scores = {}
            for domain, rule in keywords.items():
                score = 0
                for term in rule.get("primary", []):
                    if term in text:
                        score += 3
                for term in rule.get("secondary", []):
                    if term in text:
                        score += 1
                scores[domain] = score
            primary = max(scores, key=scores.get)
            if scores[primary] > 0:
                detected_domain = primary
                confidence = min(0.99, max(0.35, scores[primary] / 12))

        primary = detected_domain
        confidence_score = min(0.99, max(0.35, confidence)) if primary != "generic" else 0.35

        text = document_text.lower()

        storyish = re.findall(r"(epic|user story|story|module|product|application)\s*:\s*(.+)", document_text, flags=re.I)
        module_candidates = []
        app_name = ""
        for kind, value in storyish:
            if kind.lower() in {"product", "application"} and not app_name:
                app_name = value.strip()
            if kind.lower() in {"module"}:
                module_candidates.append(value.strip())
        if not module_candidates:
            nouns = re.findall(r"\b(order|profile|checkout|payment|shipment|inventory|claims|patient|account|reporting|notification|sync|audit)\b", text)
            module_candidates = [w.replace("_", " ").title() for w, _ in Counter(nouns).most_common(4)] or ["General"]
        roles, access_signals = _extract_roles_and_access_signals(document_text)
        process_flows = [s.strip() for s in re.findall(r"so that ([^\.\n]+)", document_text, flags=re.I)][:5]

        # Build domain signals from whichever keywords matched
        domain_kws = _DOMAIN_KEYWORDS.get(primary, [])
        domain_signals = [kw for kw in domain_kws if kw in text][:10]
        if not domain_signals:
            # Fall back to config-based signals
            domain_signals = [k for k in (self.config.get("domain_keywords", {}).get(primary) or {}).get("primary", []) if k in text][:10]

        return {
            "project_state": project_state,
            "state_driven_focus": state_driven_focus,
            "primary_domain": primary,
            "secondary_domain": "",
            "confidence_score": confidence_score,
            "application_or_product": app_name or "Requirement Driven Product",
            "module_or_submodules": module_candidates,
            "domain_signals": domain_signals,
            "business_entities": module_candidates[:],
            "user_roles": roles,
            "access_control_signals": access_signals,
            "role_detection_meta": {
                "source": "regex_signals",
                "role_count": len(roles),
                "access_signal_count": len(access_signals),
            },
            "likely_process_flows": process_flows,
            "applicable_regulations": self.config.get("regulations_by_domain", {}).get(primary, [])[:6],
            "domain_test_focus": self.config.get("testing_focus_by_domain", {}).get(primary, []) if "testing_focus_by_domain" in self.config else [],
            "reasoning": f"Detected domain={primary} (confidence={confidence_score:.2f}) using keyword-based analysis.",
        }
