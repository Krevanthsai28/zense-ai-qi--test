from __future__ import annotations
import re
from collections import Counter
from src.agents.base import AgentBase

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
        "account", "transaction", "repayment", "mortgage", "deposit", "withdrawal",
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


class A2DomainApp(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A2 Domain and app - Offline.updated.json")

    def execute(self, document_text: str, project_state: str, state_driven_focus: str) -> dict:
        # ── Domain detection using DeepSpeci-aligned keyword matching ──
        detected_domain, confidence = _detect_domain_by_keywords(document_text)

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
        roles = sorted(set(re.findall(r"As a[n]? ([^,\.\n]+)", document_text, flags=re.I)))[:6]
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
            "likely_process_flows": process_flows,
            "applicable_regulations": self.config.get("regulations_by_domain", {}).get(primary, [])[:6],
            "domain_test_focus": self.config.get("testing_focus_by_domain", {}).get(primary, []) if "testing_focus_by_domain" in self.config else [],
            "reasoning": f"Detected domain={primary} (confidence={confidence_score:.2f}) using keyword-based analysis.",
        }
