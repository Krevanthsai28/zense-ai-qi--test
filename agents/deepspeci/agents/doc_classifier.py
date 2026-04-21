import json
from llm.model_adapter import generate_response, parse_json_response

# ── Predefined domain list for accurate detection ────────────────
_DOMAIN_LIST = [
    "Banking & Finance",
    "Healthcare & Life Sciences",
    "Insurance",
    "Retail & E-Commerce",
    "Supply Chain & Logistics",
    "Telecommunications",
    "Education & EdTech",
    "Real Estate & PropTech",
    "Travel & Hospitality",
    "Media & Entertainment",
    "Gaming & Interactive Entertainment",
    "Government & Public Sector",
    "Human Resources & Workforce",
    "Manufacturing & Industrial",
    "Automotive",
    "Energy & Utilities",
    "Agriculture & AgriTech",
    "Legal & Compliance",
    "Cybersecurity",
    "Cloud & Infrastructure",
    "General Software",
]

_DOMAIN_LIST_STR = ", ".join(_DOMAIN_LIST)


def classify_document(text: str) -> str:
    """Detects document type: BRD, Technical specification, User stories, Other."""
    prompt = f"""Analyze the provided document text and determine its type.
Choose ONE of the following precise categories:
- BRD
- Technical specification
- User stories
- Other

Return ONLY a JSON object with this schema:
{{"document_type": "CATEGORY"}}

Document Text:
{text[:3000]}
"""
    response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "classification", "json_mode": True})
    try:
        data = parse_json_response(response_text)
        return data.get("document_type", "Other")
    except Exception as e:
        print(f"Classification parse error: {e}")
        return "Other"


def classify_and_detect_domain(text: str) -> dict:
    """Combined: detect document type AND business domain in a single LLM call.

    Uses a predefined domain list for accurate, consistent results.
    """
    snippet = text[:3000]
    prompt = f"""Analyze the provided document and determine TWO things:

1. **Document type** — choose ONE of: BRD, Technical specification, User stories, Other

2. **Business domain** — choose the MOST SPECIFIC match from this list:
{_DOMAIN_LIST_STR}

Domain selection rules:
- Pick the most specific domain that fits, not a broader parent category.
- "Gaming & Interactive Entertainment" — for video games, game engines, esports, game studios (e.g. EA Sports, FIFA, Madden, multiplayer lobbies, leaderboards, game modes, player stats, matchmaking). Do NOT classify these as "Media & Entertainment".
- "Media & Entertainment" — for streaming, news, publishing, music, film, TV, social media platforms.
- "Banking & Finance" — for loans, mortgages, accounts, transactions, fintech.
- "Healthcare & Life Sciences" — for patients, diagnosis, EMR, clinical data.
- "Retail & E-Commerce" — for shopping carts, checkout, product catalogs.
- Pick "General Software" ONLY if none of the specific domains match.

Return ONLY a JSON object:
{{"document_type": "CATEGORY", "domain": "DOMAIN"}}

Document Text:
{snippet}
"""
    response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "classify_and_detect", "json_mode": True})
    try:
        data = parse_json_response(response_text)
        domain = data.get("domain", "General Software")
        # Normalize: accept close matches from the predefined list
        domain_lower = domain.lower().strip()
        for d in _DOMAIN_LIST:
            if d.lower() in domain_lower or domain_lower in d.lower():
                domain = d
                break
        return {
            "document_type": data.get("document_type", "Other"),
            "domain": domain,
        }
    except Exception as e:
        print(f"Classify+domain parse error: {e}")
        return {"document_type": "Other", "domain": "General Software"}
