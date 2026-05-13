import json
import re
from llm.model_adapter import generate_response, parse_json_response

# ── Sector → preferred domains mapping ──────────────────────────
# When a sector is selected, these domains are preferred over false positives
_SECTOR_PREFERRED_DOMAINS = {
    "bfsi": ["Banking / Fintech", "Insurance"],
    "mcs": ["E-Commerce", "Logistics"],
    "hls": ["Healthcare"],
    "tmt": ["Telecom", "Gaming & Interactive Entertainment"],
}

# Sector → fallback domain when keywords are ambiguous
_SECTOR_FALLBACK_DOMAIN = {
    "bfsi": "Banking / Fintech",
    "mcs": "E-Commerce",
    "hls": "Healthcare",
    "tmt": "Telecom",
}


def resolve_domain_with_sector(
    detected_domain: str,
    keyword_confidence: float,
    sector_hint: str,
    text: str,
) -> str:
    """Use LLM to detect domain when sector hint is available.
    
    The LLM is given the sector's preferred domains and asked to pick the best match.
    Falls back to keyword/sector heuristics if LLM call fails.
    """
    preferred = _SECTOR_PREFERRED_DOMAINS.get(sector_hint, [])
    fallback = _SECTOR_FALLBACK_DOMAIN.get(sector_hint)
    
    if not fallback:
        return detected_domain

    # Build the candidate domain list: sector-preferred + General software
    candidate_domains = preferred + ["General software"]
    domain_list = "\n".join(f"- {d}" for d in candidate_domains)
    
    try:
        prompt = f"""Analyze the following document and determine which business domain it belongs to.

Choose EXACTLY ONE from this list:
{domain_list}

Rules:
- Pick the domain that best matches the document's business context.
- Pick "General software" ONLY if the content has no clear connection to any specific domain.
- Base your decision on the overall business intent, not just individual keywords.

Return ONLY a JSON object: {{"domain": "CHOSEN_DOMAIN"}}

Document:
{text[:4000]}"""
        
        response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "domain_detection"})
        data = parse_json_response(response_text)
        llm_domain = data.get("domain", "").strip()
        
        # Validate it's one of the candidates
        if llm_domain in candidate_domains:
            print(f"   [Domain] LLM sector-aware detection: '{llm_domain}' (sector={sector_hint}, candidates={candidate_domains})")
            # If LLM says General software, use sector fallback
            if llm_domain == "General software":
                print(f"   [Domain] LLM chose General software → using sector fallback '{fallback}'")
                return fallback
            return llm_domain
        else:
            print(f"   [Domain] LLM returned '{llm_domain}' not in candidates — using fallback '{fallback}'")
            return fallback
            
    except Exception as e:
        print(f"   [Domain] LLM sector-aware detection failed: {e} — using fallback '{fallback}'")
        return fallback


# ── Keyword dictionaries for hybrid domain detection ────────────

_DOMAIN_KEYWORDS = {
    "Banking / Fintech": [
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
    "Healthcare": [
        "patient", "provider", "diagnosis", "clinical", "treatment",
        "medical record", "ehr", "emr", "hipaa", "prescription", "dosage",
        "pharmacy", "lab result", "vitals", "appointment", "referral",
        "discharge", "icd", "cpt", "fhir", "hl7", "telehealth",
        "insurance claim", "copay", "deductible", "prior authorization",
        "prognosis", "symptom", "chronic", "acute care",
    ],
    "Insurance": [
        "policy", "premium", "claim", "underwriting", "actuarial",
        "beneficiary", "coverage", "deductible", "insured", "insurer",
        "reinsurance", "endorsement", "rider", "exclusion", "policyholder",
        "loss ratio", "adjuster", "subrogation", "indemnity", "annuity",
        "liability", "peril", "renewal",
    ],
    "E-Commerce": [
        "shopping cart", "checkout", "product catalog", "sku", "inventory",
        "order fulfillment", "shipping", "wishlist", "add to cart",
        "marketplace", "storefront", "coupon", "discount code", "product listing",
        "return policy", "refund", "payment processing", "merchant",
        "buy now", "price comparison", "customer review", "rating",
        "ecommerce", "e-commerce", "online store", "order", "orders",
        "login", "sign in", "sign up", "register", "account",
        "guest checkout", "cart", "social login", "forgot password",
    ],
    "Telecom": [
        "subscriber", "sim card", "roaming", "bandwidth", "data plan",
        "call record", "cdr", "network", "base station", "5g", "lte",
        "mobile number", "portability", "voip", "telecom", "handset",
        "prepaid", "postpaid", "recharge", "tariff", "carrier",
    ],
    "Logistics": [
        "shipment", "warehouse", "freight", "supply chain", "delivery route",
        "tracking number", "carrier", "last mile", "dispatch", "fleet",
        "bill of lading", "customs", "container", "logistics",
        "inventory management", "pick and pack", "distribution center",
        "consignment", "manifest", "port", "3pl",
    ],
    "Gaming & Interactive Entertainment": [
        "game", "player", "gameplay", "game mode", "multiplayer", "single player",
        "matchmaking", "leaderboard", "score", "level", "quest", "mission",
        "character", "avatar", "npc", "boss fight", "loot", "inventory",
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
        # EA Sports / FIFA / Madden / Ultimate Team specific
        "ultimate team", "fut", "squad", "formation", "objective", "objectives",
        "playstyle", "playstyles", "evolution", "reward", "rewards",
        "match", "matches", "squad battles", "rivals", "champions",
        "division", "season", "pack", "packs", "coins", "points",
        "chemistry", "tactics", "manager", "stadium", "kit", "badge",
        "sbc", "squad building challenge", "milestone", "milestones",
        "weekly", "daily", "challenge", "challenges", "promo", "event",
    ],
}


def detect_domain_by_keywords(text: str) -> tuple[str, float]:
    """Detect domain using keyword frequency analysis.

    Returns (domain, confidence) where confidence is 0.0-1.0.
    """
    text_lower = text.lower()
    scores = {}  # raw hit counts
    raw_hits = {}  # for logging

    for domain, keywords in _DOMAIN_KEYWORDS.items():
        hits = 0
        matched_keywords = []
        for kw in keywords:
            # Use word boundary matching for single words, substring for phrases
            if " " in kw:
                count = len(re.findall(re.escape(kw), text_lower))
            else:
                count = len(re.findall(r'\b' + re.escape(kw) + r'\b', text_lower))
            if count > 0:
                hits += count
                matched_keywords.append(f"{kw}({count})")
        if hits > 0:
            # Use raw hit count - more hits = higher confidence
            # Normalize to 0-1 scale using log scale (10 hits = ~0.5, 50+ hits = ~1.0)
            import math
            normalized = min(1.0, math.log10(hits + 1) / 2)
            scores[domain] = normalized
            raw_hits[domain] = (hits, matched_keywords[:10])  # Store top 10 matched keywords

    if not scores:
        print(f"   [Domain] No keyword matches found in {len(text_lower)} chars of text")
        return "General software", 0.0

    best_domain = max(scores, key=scores.get)
    best_score = scores[best_domain]

    # Debug: log all domain scores with matched keywords
    for d, s in sorted(scores.items(), key=lambda x: x[1], reverse=True)[:5]:  # Top 5
        hits_info = raw_hits.get(d, (0, []))
        keywords_sample = ", ".join(hits_info[1][:5]) if hits_info[1] else "none"
        print(f"   [Domain] Keyword score: {d} = {s:.3f} (hits={hits_info[0]}, matched: {keywords_sample})")

    # Require minimum signal strength (lowered from 0.05 to 0.15 = ~3 hits)
    if best_score < 0.15:
        print(f"   [Domain] Best score {best_score:.3f} below threshold 0.15 — defaulting to General software")
        return "General software", best_score

    # Confidence based on signal strength and margin over second-best
    sorted_scores = sorted(scores.values(), reverse=True)
    margin = sorted_scores[0] - (sorted_scores[1] if len(sorted_scores) > 1 else 0)
    confidence = min(1.0, best_score * 2 + margin)

    return best_domain, confidence


def detect_domain(text: str) -> str:
    """Detects the business domain using hybrid keyword + LLM approach."""
    # Step 1: Keyword-based detection
    kw_domain, kw_confidence = detect_domain_by_keywords(text)
    print(f"   [Domain] Keyword detection: {kw_domain} (confidence={kw_confidence:.2f})")

    # Medium-high confidence from keywords — skip LLM call (lowered from 0.3 to 0.4 = ~5 hits)
    if kw_confidence >= 0.4:
        print(f"   [Domain] High keyword confidence ({kw_confidence:.2f} >= 0.4) — using '{kw_domain}'")
        return kw_domain
    
    # If we have SOME keyword matches (> 0.15), trust keywords over LLM for specific domains
    if kw_confidence >= 0.15 and kw_domain != "General software":
        print(f"   [Domain] Sufficient keyword evidence ({kw_confidence:.2f} >= 0.15) — using '{kw_domain}'")
        return kw_domain

    # Step 2: LLM-based detection for ambiguous cases
    prompt = f"""Analyze the provided document text and determine the primary business domain.

Choose the MOST SPECIFIC match from these domains:
- Banking / Fintech
- Healthcare
- Insurance
- E-Commerce
- Telecom
- Logistics
- Gaming & Interactive Entertainment
- General software

Domain selection rules:
- "Gaming & Interactive Entertainment" — for video games, game engines, esports, game studios (e.g. EA Sports, FIFA, Madden), multiplayer, leaderboards, matchmaking, game modes, player stats. Do NOT classify these as "General software".
- Pick "General software" ONLY if none of the specific domains match.

Return ONLY a JSON object with this schema:
{{"domain": "DOMAIN"}}

Document Text:
{text[:4000]}
"""
    try:
        response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "domain_detection"})
        print(f"   [Domain] LLM raw response: {response_text[:200]}...")
        data = parse_json_response(response_text)
        llm_domain = data.get("domain", "General software")
        print(f"   [Domain] LLM detection: {llm_domain}")

        # If keywords found a domain with ANY confidence, prefer it over a generic LLM answer
        if kw_confidence > 0 and llm_domain.lower() in ["general software", "general"]:
            print(f"   [Domain] LLM generic but keywords detected '{kw_domain}' (conf={kw_confidence:.2f}) — using keyword result")
            return kw_domain

        return llm_domain
    except Exception as e:
        print(f"   [Domain] LLM parse error: {e} — response was: {response_text[:200] if 'response_text' in dir() else 'N/A'}")
        # Fall back to keyword result if available
        return kw_domain if kw_confidence > 0 else "General software"
