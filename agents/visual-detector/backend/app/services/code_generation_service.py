"""
Code generation service: reads Figma JSON baseline → one LLM analysis call → writes
src/pages/FigmaGeneratedPage.ts with design-specific contentBounds, tag inference, and
price pattern — works for any page type (product, contact, landing, checkout, etc.).

Never raises — all errors are caught and logged so the run continues without code gen.
"""
import json
import logging
import re
from pathlib import Path
from typing import Any, Optional

from app.services import llm_service
from app.services.workspace_service import write_text_atomic

logger = logging.getLogger(__name__)


async def generate_code_artifacts(
    run_id: str,
    workspace_dir: Path,
    baseline_json_path: Path,
    target_url: str,
    llm_config: Optional[dict] = None,
) -> dict:
    """
    Orchestrates LLM-based code generation for one run.
    Returns a summary dict; never propagates exceptions.
    ``workspace_dir`` is the per-run isolated Playwright workspace; the
    generated page object is written into its src/pages/ directory using
    an atomic rename so a parallel run cannot read a half-written file.
    ``llm_config`` is the platform-injected LLM credentials dict
    (keys: provider, model, api_key, endpoint).
    """
    generated_page_file = workspace_dir / "src" / "pages" / "FigmaGeneratedPage.ts"
    result = {"page_object_written": False, "skipped_reason": None}

    if not llm_config or not llm_config.get("api_key"):
        result["skipped_reason"] = "no_llm_config"
        logger.warning("Run %s: no LLM config provided — skipping code generation", run_id)
        return result

    class _Prov:
        def __init__(self, cfg: dict):
            self.provider = cfg.get("provider", "")
            self.model = cfg.get("model", "")
            self.baseUrl = cfg.get("endpoint") or cfg.get("base_url")

    provider = _Prov(llm_config)
    api_key = llm_config.get("api_key") or llm_config.get("apiKey", "")

    if not baseline_json_path.exists():
        result["skipped_reason"] = "baseline_json_missing"
        logger.warning("Run %s: baseline JSON not found at %s", run_id, baseline_json_path)
        return result

    try:
        figma_data = json.loads(baseline_json_path.read_text(encoding="utf-8"))
    except Exception as exc:
        result["skipped_reason"] = f"baseline_json_parse_error"
        logger.warning("Run %s: failed to parse baseline JSON: %s", run_id, exc)
        return result

    text_nodes = _extract_text_nodes(figma_data.get("root", figma_data))
    if not text_nodes:
        result["skipped_reason"] = "no_text_nodes"
        logger.warning("Run %s: no text nodes in baseline JSON", run_id)
        return result

    logger.info("Run %s: %d text nodes extracted from Figma baseline", run_id, len(text_nodes))

    # ── Task 1: FigmaGeneratedPage.ts ────────────────────────────────────────
    try:
        analysis = await _analyse_figma_elements(provider, api_key, text_nodes)
        ts_code = _render_page_object_template(analysis)
        write_text_atomic(generated_page_file, ts_code)
        result["page_object_written"] = True
        logger.info("Run %s: wrote FigmaGeneratedPage.ts", run_id)
    except Exception as exc:
        logger.warning("Run %s: page object generation failed (non-fatal): %s", run_id, exc)

    return result


# ── Figma node extraction ─────────────────────────────────────────────────────


def _extract_text_nodes(node: dict, acc: Optional[list] = None) -> list[dict]:
    """Recursively collect all text-bearing nodes from the Figma node tree."""
    if acc is None:
        acc = []
    # Figma nodes may use 'text' or 'characters' for the visible string
    text = node.get("text") or node.get("characters") or ""
    if isinstance(text, str) and len(text.strip()) > 1:
        acc.append(
            {
                "name": node.get("name", ""),
                "text": text.strip(),
                "x": node.get("x", 0),
                "y": node.get("y", 0),
                "width": node.get("width", 0),
                "height": node.get("height", 0),
                "type": node.get("type", ""),
            }
        )
    for child in node.get("children", []):
        _extract_text_nodes(child, acc)
    return acc


# ── LLM wrappers ─────────────────────────────────────────────────────────────


async def _call_llm(provider, api_key: str, messages: list[dict], max_tokens: int = 2048) -> str:
    return await llm_service.chat_completion(
        provider=provider.provider,
        api_key=api_key,
        model=provider.model,
        messages=messages,
        base_url=provider.baseUrl,
        temperature=0.2,
        max_tokens=max_tokens,
    )


def _parse_json(text: str) -> Any:
    """
    Robustly extract and parse JSON from an LLM response.
    Handles markdown fences, leading/trailing prose, trailing commas,
    and truncated JSON (closes unclosed braces as last resort).
    Mirrors sample-agent's extract_json_from_response + _clean_json_string logic.
    """
    if not text or not text.strip():
        raise ValueError("Empty LLM response")

    # ── Strip markdown fences ─────────────────────────────────────────────────
    if "```json" in text:
        text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text:
        parts = text.split("```")
        if len(parts) >= 3:
            candidate = parts[1].strip()
            if candidate.lower().startswith("json"):
                candidate = candidate[4:].strip()
            text = candidate
    text = text.strip()

    # ── Find start of JSON object or array ────────────────────────────────────
    first_brace = text.find("{")
    first_bracket = text.find("[")

    if first_brace == -1 and first_bracket == -1:
        raise ValueError("No JSON object or array found in LLM response")

    if first_brace == -1:
        start, open_ch, close_ch = first_bracket, "[", "]"
    elif first_bracket == -1:
        start, open_ch, close_ch = first_brace, "{", "}"
    elif first_brace < first_bracket:
        start, open_ch, close_ch = first_brace, "{", "}"
    else:
        start, open_ch, close_ch = first_bracket, "[", "]"

    # Quick path: last matching close bracket
    last_close = text.rfind(close_ch)
    if last_close > start:
        candidate = text[start : last_close + 1]
        # Strip trailing commas before } or ]
        candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            pass

    # Bracket-counting fallback
    depth = 0
    in_string = False
    escape_next = False
    end_idx = start
    for i, ch in enumerate(text[start:], start=start):
        if escape_next:
            escape_next = False
            continue
        if ch == "\\" and in_string:
            escape_next = True
            continue
        if ch == '"':
            in_string = not in_string
        if not in_string:
            if ch == open_ch:
                depth += 1
            elif ch == close_ch:
                depth -= 1
                if depth == 0:
                    end_idx = i
                    break

    candidate = text[start : end_idx + 1]
    candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        pass

    # Last resort: close unclosed braces/brackets
    open_braces = candidate.count("{") - candidate.count("}")
    open_brackets = candidate.count("[") - candidate.count("]")
    closed = candidate.rstrip().rstrip(",") + "]" * open_brackets + "}" * open_braces
    try:
        return json.loads(closed)
    except json.JSONDecodeError as exc:
        raise ValueError(f"No JSON object or array found in LLM response: {exc}") from exc


# ── Task 1: Analyse elements → spatial + tag metadata ────────────────────────

_ANALYSE_SYSTEM = """\
You are a Principal Automation Engineer. Analyse Figma text nodes and return a JSON object.

CRITICAL: Output ONLY the raw JSON object below — no explanation, no markdown, no prose.

{
  "pageType": "contact",
  "buttonTexts": ["SUBMIT", "SEND MESSAGE"],
  "headingTexts": ["Contact Us"],
  "pricePattern": null,
  "contentBounds": { "minX": 0, "minY": 0, "maxX": 1440, "maxY": 800 }
}

Rules:
- pageType: one of product|contact|landing|checkout|pricing|blog|dashboard|other — infer from content
- buttonTexts: prominent CTA labels (often ALL-CAPS) or any node whose name includes "button"
- headingTexts: primary page heading or section title text values
- pricePattern: JS regex string matching price text (e.g. "^[$₹€£¥]"); null if no prices
- contentBounds: bounding box of the primary content area to validate, inferred from the actual
  node x/y coordinates. minX=0 for full-width layouts; use a larger minX only when there is a
  distinct left panel to exclude (e.g. a product image column). maxY should cap just below the
  first fold. maxX is typically the full design width. Derive all four values from the node data."""


async def _analyse_figma_elements(provider, api_key: str, text_nodes: list[dict]) -> dict:
    node_summary = [
        {"name": n["name"], "text": n["text"], "x": n["x"], "y": n["y"]}
        for n in text_nodes[:80]
    ]
    messages = [
        {"role": "system", "content": _ANALYSE_SYSTEM},
        {
            "role": "user",
            "content": (
                "Analyse these Figma text nodes and return the JSON object:\n\n"
                + json.dumps(node_summary, indent=2)
            ),
        },
    ]
    raw = await _call_llm(provider, api_key, messages, max_tokens=600)
    return _parse_json(raw)


# ── Task 1b: Render FigmaGeneratedPage.ts ────────────────────────────────────


def _render_page_object_template(analysis: dict) -> str:
    button_texts: list[str] = analysis.get("buttonTexts") or []
    heading_texts: list[str] = analysis.get("headingTexts") or []
    price_pattern: Optional[str] = analysis.get("pricePattern") or None
    bounds: dict = analysis.get("contentBounds") or {}
    min_x: int = int(bounds.get("minX") or 0)
    min_y: int = int(bounds.get("minY") or 0)
    max_x: int = int(bounds.get("maxX") or 1440)
    max_y: int = int(bounds.get("maxY") or 900)

    button_set = ", ".join(f'"{t}"' for t in button_texts)
    heading_set = ", ".join(f'"{t}"' for t in heading_texts)

    # Escape backslashes for embedding the regex into a TypeScript string
    ts_price_regex = price_pattern.replace("\\", "\\\\") if price_pattern else None

    price_branch = (
        f"    if (/{ts_price_regex}/.test(text)) {{\n      return 'span';\n    }}\n"
        if price_pattern else ""
    )

    return f"""\
import {{ Page }} from '@playwright/test';
import {{ GenericPage, ValidationTextTarget, FigmaTextTarget }} from './GenericPage';

/**
 * Auto-generated by code_generation_service — DO NOT edit manually.
 * Re-run the agent to regenerate based on the current Figma baseline.
 */
export class FigmaGeneratedPage extends GenericPage {{
  constructor(page: Page) {{
    super(page);
  }}

  static override getExpectedTagForTextTarget(
    target: Pick<FigmaTextTarget, 'name' | 'text'>,
  ): string {{
    const text = target.text.trim();
    const name = target.name.toLowerCase();
    const buttonTexts = new Set([{button_set}]);
    const headingTexts = new Set([{heading_set}]);

    if (buttonTexts.has(text) || name.includes('button') || name.includes('cta')) {{
      return 'button';
    }}
    if (headingTexts.has(text) || name.includes('title') || name.includes('heading')) {{
      return 'h1';
    }}
{price_branch}    return 'div';
  }}

  static override loadValidationTextTargets(): ValidationTextTarget[] {{
    const seen = new Set<string>();
    return GenericPage.loadFigmaTextTargets()
      .filter(
        (t: FigmaTextTarget) =>
          t.figmaX >= {min_x} && t.figmaX <= {max_x} &&
          t.figmaY >= {min_y} && t.figmaY < {max_y} &&
          t.text.length > 2 &&
          t.text.length < 120,
      )
      .filter((t: FigmaTextTarget) => {{
        if (seen.has(t.text)) return false;
        seen.add(t.text);
        return true;
      }})
      .map((t: FigmaTextTarget) => ({{
        ...t,
        expectedTag: FigmaGeneratedPage.getExpectedTagForTextTarget(t),
      }}));
  }}
}}
"""
