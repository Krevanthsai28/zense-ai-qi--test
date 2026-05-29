"""
AI Visual Analysis Service — uses vision-capable LLMs to analyse Playwright screenshots.

Features:
1. Visual Diff Narration — human-readable description of visual differences
2. CSS Fix Suggestions — specific CSS patches to fix each deviation
3. Design Compliance Score — weighted score across categories
4. Component-Level Matching — segment and compare UI components
5. Accessibility Gap Detection — WCAG compliance issues

Recommended model: GPT-4o (best vision accuracy), Gemini 2.5 Flash (fastest + cheapest),
Claude Sonnet 4 (best reasoning). All support image input.
"""
from __future__ import annotations

import base64
import json
import logging
from pathlib import Path
from typing import Any, Optional

from app.services import llm_service
from app.core.paths import run_reports_dir, run_baseline_dir

logger = logging.getLogger(__name__)


class _LLMProvider:
    """Lightweight adapter so _call_vision_llm keeps the same interface."""
    __slots__ = ("provider", "model", "baseUrl")

    def __init__(self, config: Optional[dict]):
        self.provider = (config or {}).get("provider", "")
        self.model = (config or {}).get("model", "")
        self.baseUrl = (config or {}).get("endpoint") or (config or {}).get("base_url")


def _resolve_llm(llm_config: Optional[dict]) -> tuple["_LLMProvider | None", "str | None"]:
    """Return (provider_obj, api_key) from a platform llm_config dict."""
    if not llm_config:
        return None, None
    provider = _LLMProvider(llm_config)
    api_key = llm_config.get("api_key") or llm_config.get("apiKey")
    if not provider.provider or not api_key:
        return None, None
    return provider, api_key


# ── UI/UX Design Standards Reference ─────────────────────────────────────────

DESIGN_STANDARDS = {
    "wcag_2_2": {
        "name": "WCAG 2.2 (Web Content Accessibility Guidelines)",
        "key_criteria": [
            "Color contrast ratio: 4.5:1 for normal text, 3:1 for large text",
            "Touch/click targets: minimum 24x24px (Level AA), 44x44px recommended",
            "Focus indicators: 2px minimum, 3:1 contrast against adjacent colors",
            "Text spacing: line-height 1.5x, paragraph spacing 2x, letter-spacing 0.12em, word-spacing 0.16em",
            "Reflow: content must not require 2D scrolling at 320px width",
        ],
    },
    "material_design_3": {
        "name": "Material Design 3 (Google)",
        "key_criteria": [
            "Typography scale: Display(57-45px), Headline(36-24px), Title(22-14px), Body(16-14px), Label(14-11px)",
            "Spacing: 4px grid system, 8px baseline grid",
            "Border radius: 0(none), 4(extra-small), 8(small), 12(medium), 16(large), 28(extra-large)",
            "Elevation: 0dp-5dp levels with specific dp values",
            "Color: Primary, Secondary, Tertiary, Error, Surface, Background with tonal variations",
        ],
    },
    "apple_hig": {
        "name": "Apple Human Interface Guidelines",
        "key_criteria": [
            "Minimum touch target: 44x44pt",
            "Typography: SF Pro with Dynamic Type support",
            "Spacing: 8pt grid, 16pt margins",
            "Border radius: continuous (squircle) corners",
            "Safe areas: respect system UI boundaries",
        ],
    },
    "nielsen_heuristics": {
        "name": "Nielsen's 10 Usability Heuristics",
        "key_criteria": [
            "Visibility of system status",
            "Match between system and real world",
            "User control and freedom",
            "Consistency and standards",
            "Error prevention",
            "Recognition rather than recall",
            "Flexibility and efficiency of use",
            "Aesthetic and minimalist design",
            "Help users recognize, diagnose, recover from errors",
            "Help and documentation",
        ],
    },
    "design_token_standards": {
        "name": "Design Token Standards (W3C Draft)",
        "key_criteria": [
            "Colors: defined as hex/rgba with semantic naming (primary, secondary, surface)",
            "Typography: font-family, font-size, font-weight, line-height, letter-spacing",
            "Spacing: consistent scale (4, 8, 12, 16, 24, 32, 48, 64, 96)",
            "Border: width, style, color, radius",
            "Shadow: x-offset, y-offset, blur, spread, color",
            "Motion: duration, easing, delay",
        ],
    },
}


# ── Vision LLM call (supports image input) ───────────────────────────────────


async def _call_vision_llm(
    provider,
    api_key: str,
    system_prompt: str,
    user_prompt: str,
    images: list[dict],
    max_tokens: int = 4096,
) -> str:
    """
    Call a vision-capable LLM with text + images.
    Images are passed as base64-encoded data URIs.
    Supports: GPT-4o, Gemini 2.5 Flash/Pro, Claude Sonnet 4.
    """
    if provider.provider == "gemini":
        return await _gemini_vision(api_key, provider.model, system_prompt, user_prompt, images, max_tokens)
    elif provider.provider == "openai":
        return await _openai_vision(api_key, provider.model, system_prompt, user_prompt, images, provider.baseUrl, max_tokens)
    elif provider.provider == "claude":
        return await _claude_vision(api_key, provider.model, system_prompt, user_prompt, images, max_tokens)
    elif provider.provider == "azure-foundry":
        return await _azure_vision(api_key, provider.model, system_prompt, user_prompt, images, provider.baseUrl, max_tokens)
    else:
        raise llm_service.LLMError(f"Vision not supported for provider: {provider.provider}")


async def _openai_vision(api_key, model, system_prompt, user_prompt, images, base_url, max_tokens):
    import httpx
    url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
    content = [{"type": "text", "text": user_prompt}]
    for img in images:
        content.append({
            "type": "image_url",
            "image_url": {"url": f"data:image/png;base64,{img['data']}", "detail": "high"},
        })
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": content},
        ],
        "max_tokens": max_tokens,
        "temperature": 0.2,
    }
    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(url, json=payload, headers={"Authorization": f"Bearer {api_key}"})
        resp.raise_for_status()
    return resp.json()["choices"][0]["message"]["content"]


async def _gemini_vision(api_key, model, system_prompt, user_prompt, images, max_tokens):
    import httpx
    parts = [{"text": f"{system_prompt}\n\n{user_prompt}"}]
    for img in images:
        parts.append({"inline_data": {"mime_type": "image/png", "data": img["data"]}})
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": max_tokens},
    }
    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
    return resp.json()["candidates"][0]["content"]["parts"][0]["text"]


async def _claude_vision(api_key, model, system_prompt, user_prompt, images, max_tokens):
    import httpx
    content = []
    for img in images:
        content.append({
            "type": "image",
            "source": {"type": "base64", "media_type": "image/png", "data": img["data"]},
        })
    content.append({"type": "text", "text": user_prompt})
    payload = {
        "model": model,
        "max_tokens": max_tokens,
        "temperature": 0.2,
        "system": system_prompt,
        "messages": [{"role": "user", "content": content}],
    }
    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(
            "https://api.anthropic.com/v1/messages",
            json=payload,
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        )
        resp.raise_for_status()
    return resp.json()["content"][0]["text"]


async def _azure_vision(api_key, model, system_prompt, user_prompt, images, base_url, max_tokens):
    """
    Azure AI Foundry vision — matches llm_service.py routing exactly:
      GPT models  → Responses API (/openai/responses) on cognitiveservices.azure.com
      Claude      → Anthropic Messages API (/anthropic/v1/messages) on services.ai.azure.com
    """
    import httpx
    import os
    verify = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")
    base = llm_service._az_strip_base((base_url or "").rstrip("/"))

    if llm_service._az_is_gpt(model):
        # GPT must use cognitiveservices endpoint + Responses API (matching llm_service)
        if "services.ai.azure.com" in base:
            base = base.replace("services.ai.azure.com", "cognitiveservices.azure.com")
        url = f"{base}/openai/responses?api-version=2025-04-01-preview"

        # Build Responses API multimodal input:
        # Flatten system+user into a single user message with image parts
        input_parts = [{"type": "input_text", "text": f"Instructions:\n{system_prompt}\n\n{user_prompt}"}]
        for img in images:
            input_parts.append({
                "type": "input_image",
                "image_url": f"data:image/png;base64,{img['data']}",
            })

        payload = {
            "model": model,
            "input": [{"role": "user", "content": input_parts}],
            "max_output_tokens": max_tokens,
            "temperature": 0.2,
        }
        headers = {"Content-Type": "application/json", "api-key": api_key}
        logger.info("[Azure/GPT-Vision] POST %s  model=%s  images=%d", url, model, len(images))

        data = await llm_service._azure_post(url, headers, payload)

        # Parse Responses API format: output[].content[].text
        for item in data.get("output", []):
            if item.get("type") == "message":
                for part in item.get("content", []):
                    if part.get("type") in ("output_text", "text"):
                        return part.get("text", "")

        # Fallback: Chat Completions compat format
        choices = data.get("choices", [])
        if choices:
            return choices[0].get("message", {}).get("content", "")

        raise llm_service.LLMError(f"Could not extract text from Azure GPT Vision response. Keys: {list(data.keys())}")

    elif llm_service._az_is_claude(model):
        if "cognitiveservices.azure.com" in base:
            base = base.replace("cognitiveservices.azure.com", "services.ai.azure.com")
        url = f"{base}/anthropic/v1/messages"
        content = []
        for img in images:
            content.append({
                "type": "image",
                "source": {"type": "base64", "media_type": "image/png", "data": img["data"]},
            })
        content.append({"type": "text", "text": user_prompt})
        payload = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": 0.2,
            "system": system_prompt,
            "messages": [{"role": "user", "content": content}],
        }
        headers = {"Content-Type": "application/json", "x-api-key": api_key, "anthropic-version": "2023-06-01"}
        logger.info("[Azure/Claude-Vision] POST %s  model=%s  images=%d", url, model, len(images))

        data = await llm_service._azure_post(url, headers, payload)
        parts = [item.get("text", "") for item in data.get("content", []) if item.get("type") == "text"]
        if parts:
            return "\n".join(parts)
        raise llm_service.LLMError(f"Could not extract text from Azure Claude Vision response. Keys: {list(data.keys())}")

    raise llm_service.LLMError(f"Vision not supported for Azure model: {model}")


# ── Image loading utilities ───────────────────────────────────────────────────


def _load_image_b64(path: Path) -> Optional[str]:
    """Load an image file and return base64-encoded string."""
    if not path.exists():
        return None
    return base64.b64encode(path.read_bytes()).decode("utf-8")


def _find_screenshots(run_id: str) -> dict[str, Optional[str]]:
    """
    Find the expected (Figma baseline), actual (live site), and diff images
    from the Playwright test-results directory.
    """
    reports = run_reports_dir(run_id)
    baseline_dir = run_baseline_dir(run_id)
    result = {"expected": None, "actual": None, "diff": None, "baseline_png": None}

    # The Figma baseline image
    baseline_img = baseline_dir / "figma-page-baseline.png"
    if baseline_img.exists():
        result["baseline_png"] = str(baseline_img)

    # Search test-results for the visual comparison screenshots
    test_results = reports / "playwright-report"
    if not test_results.exists():
        test_results = reports

    # Look for expected/actual/diff pattern in test-results
    # Priority order matters: check "actual" and "diff" BEFORE generic "figma-design"
    # because Playwright names files like figma-design-viewport-actual.png
    for png_file in _find_pngs_recursive(reports):
        name = png_file.name.lower()
        if "actual" in name or "received" in name:
            result["actual"] = str(png_file)
        elif "diff" in name:
            result["diff"] = str(png_file)
        elif "expected" in name or name == "visual-expected-figma.png":
            result["expected"] = str(png_file)

    # Also check the test-results directory directly in playwright-runner
    from app.core.paths import PLAYWRIGHT_PROJECT_DIR
    pw_test_results = PLAYWRIGHT_PROJECT_DIR / "test-results"
    if pw_test_results.exists():
        for png_file in _find_pngs_recursive(pw_test_results):
            name = png_file.name.lower()
            if ("actual" in name or "received" in name) and not result["actual"]:
                result["actual"] = str(png_file)
            elif "diff" in name and not result["diff"]:
                result["diff"] = str(png_file)
            elif ("expected" in name or name == "visual-expected-figma.png") and not result["expected"]:
                result["expected"] = str(png_file)

    return result


def _find_pngs_recursive(directory: Path) -> list[Path]:
    """Find all PNG files recursively in a directory."""
    if not directory.exists():
        return []
    return list(directory.rglob("*.png"))


# ── Feature 1: Visual Diff Narration ─────────────────────────────────────────

_NARRATION_SYSTEM = """\
You are a Senior UI/UX Design QA Analyst. You are comparing a Figma design (expected) against a live website screenshot (actual).

Analyse the visual differences and provide a structured, actionable report.

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "summary": "One-sentence overall assessment",
  "deviationCount": 5,
  "severity": "high|medium|low",
  "deviations": [
    {
      "id": 1,
      "category": "typography|spacing|color|layout|component|image|animation",
      "element": "Hero heading",
      "description": "Font size is 32px on live vs 36px in Figma design",
      "severity": "high|medium|low",
      "location": "Top section, center",
      "figmaValue": "36px Inter Bold",
      "actualValue": "32px Inter Regular",
      "impact": "Visual hierarchy disrupted — heading appears less prominent"
    }
  ],
  "matchedElements": ["Navigation bar", "Footer", "Logo"],
  "overallFidelity": 72
}

Rules:
- overallFidelity: 0-100 score of how closely the live site matches the Figma design
- Focus on meaningful UX-impacting differences, not pixel noise
- Group related issues (e.g., all typography issues together)
- severity: high = breaks visual hierarchy/usability, medium = noticeable but functional, low = minor polish
- Be specific: use px values, color codes, element names
- Maximum 15 deviations (most important first)"""


async def analyse_visual_diff(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 1: Analyse screenshots and produce human-readable diff narration.
    Returns the analysis dict or error info.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "narration": None}
    if not api_key:
        return {"error": "api_key_missing", "narration": None}

    screenshots = _find_screenshots(run_id)
    images = []

    # Load available images
    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "expected_figma_design"})

    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "actual_live_site"})

    if not images:
        # Fallback: use baseline PNG directly
        baseline_dir = run_baseline_dir(run_id)
        baseline_img = baseline_dir / "figma-page-baseline.png"
        if baseline_img.exists():
            data = _load_image_b64(baseline_img)
            if data:
                images.append({"data": data, "label": "figma_design_baseline"})

    if len(images) < 1:
        return {"error": "no_screenshots_available", "narration": None}

    user_prompt = "Analyse these screenshots. "
    if len(images) >= 2:
        user_prompt += "Image 1 is the EXPECTED Figma design. Image 2 is the ACTUAL live website. Identify all visual differences."
    else:
        user_prompt += "This is the Figma design baseline. Note the design specifications visible in the image."

    try:
        raw = await _call_vision_llm(provider, api_key, _NARRATION_SYSTEM, user_prompt, images, max_tokens=4096)
        narration = _parse_json_safe(raw)
        return {"error": None, "narration": narration}
    except Exception as exc:
        logger.exception("Visual diff narration failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "narration": None}


# ── Feature 2: CSS Fix Suggestions ───────────────────────────────────────────

_CSS_FIX_SYSTEM = """\
You are a Senior Frontend Developer specializing in CSS. Given a Figma design (expected) and a live website screenshot (actual), generate specific CSS fixes for each visual deviation.

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "fixes": [
    {
      "id": 1,
      "element": ".hero-title",
      "description": "Fix hero heading font-size mismatch",
      "priority": "high|medium|low",
      "currentCss": "font-size: 32px; font-weight: 400;",
      "suggestedCss": "font-size: 36px; font-weight: 700;",
      "selector": ".hero-title, h1.main-heading",
      "explanation": "Figma design specifies 36px Bold, live site renders 32px Regular"
    }
  ],
  "cssSnippet": "/* Combined CSS fix patch */\\n.hero-title { font-size: 36px; font-weight: 700; }\\n.cta-button { border-radius: 8px; padding: 12px 24px; }",
  "frameworkHints": {
    "tailwind": "text-4xl font-bold → should replace text-3xl font-normal",
    "cssModules": "Update styles.heroTitle fontSize and fontWeight"
  }
}

Rules:
- Provide valid CSS selectors (use common patterns: class, tag, id)
- Include both the problematic CSS and the fix
- Group related fixes
- Provide a combined snippet that can be copy-pasted
- Include framework-specific hints (Tailwind, CSS Modules) when applicable
- Maximum 10 fixes (highest priority first)"""


async def suggest_css_fixes(run_id: str, narration: Optional[dict] = None, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 2: Generate CSS fix suggestions based on visual differences.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "fixes": None}
    if not api_key:
        return {"error": "api_key_missing", "fixes": None}

    screenshots = _find_screenshots(run_id)
    images = []

    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "expected"})
    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "actual"})

    if len(images) < 2:
        return {"error": "need_both_screenshots", "fixes": None}

    user_prompt = "Image 1 = Figma design (expected). Image 2 = Live website (actual). Generate CSS fixes for all differences."
    if narration:
        user_prompt += f"\n\nKnown deviations: {json.dumps(narration.get('deviations', [])[:10])}"

    try:
        raw = await _call_vision_llm(provider, api_key, _CSS_FIX_SYSTEM, user_prompt, images, max_tokens=4096)
        fixes = _parse_json_safe(raw)
        return {"error": None, "fixes": fixes}
    except Exception as exc:
        logger.exception("CSS fix suggestions failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "fixes": None}


# ── Feature 3: Design Compliance Score ────────────────────────────────────────

_COMPLIANCE_SYSTEM = """\
You are a Design Systems Compliance Auditor. Score how well a live website implementation matches its Figma design across standardized categories.

Reference standards:
- WCAG 2.2: Color contrast (4.5:1 normal, 3:1 large), touch targets (44x44px), text spacing
- Material Design 3: 4px grid, typography scale, elevation levels
- Apple HIG: 44pt touch targets, SF Pro typography, 8pt grid
- W3C Design Tokens: Consistent color/spacing/typography token usage

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "overallScore": 78,
  "grade": "B+",
  "categories": [
    {
      "name": "Typography",
      "score": 85,
      "weight": 25,
      "findings": [
        {"status": "pass|warn|fail", "rule": "Font family matches design spec", "detail": "Inter used consistently"},
        {"status": "fail", "rule": "Font sizes match design tokens", "detail": "H1 is 32px, should be 36px per design"}
      ]
    },
    {
      "name": "Spacing & Layout",
      "score": 72,
      "weight": 25,
      "findings": [...]
    },
    {
      "name": "Colors & Contrast",
      "score": 90,
      "weight": 20,
      "findings": [...]
    },
    {
      "name": "Component Fidelity",
      "score": 68,
      "weight": 20,
      "findings": [...]
    },
    {
      "name": "Responsive & Accessibility",
      "score": 75,
      "weight": 10,
      "findings": [...]
    }
  ],
  "recommendations": [
    "Increase CTA button size to meet WCAG 2.5.8 target size requirements",
    "Align heading hierarchy with design token scale"
  ],
  "standardsApplied": ["WCAG 2.2 AA", "Material Design 3", "W3C Design Tokens"]
}

Rules:
- overallScore is the weighted average of category scores
- grade: A+ (95+), A (90-94), A- (87-89), B+ (83-86), B (80-82), B- (77-79), C+ (73-76), C (70-72), D (60-69), F (<60)
- Each category has 3-5 specific findings with pass/warn/fail status
- Reference specific standard criteria in findings
- Maximum 5 recommendations (most impactful first)"""


async def calculate_compliance_score(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 3: Calculate design compliance score against industry standards.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "compliance": None}
    if not api_key:
        return {"error": "api_key_missing", "compliance": None}

    screenshots = _find_screenshots(run_id)
    images = []

    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "figma_design"})
    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "live_site"})

    if not images:
        return {"error": "no_screenshots_available", "compliance": None}

    user_prompt = "Score the design compliance. "
    if len(images) >= 2:
        user_prompt += "Image 1 = Figma design (target). Image 2 = Live website (implementation). Audit against WCAG 2.2, Material Design 3, and design token standards."
    else:
        user_prompt += "This is the design baseline. Audit against WCAG 2.2 and Material Design 3 standards."

    try:
        raw = await _call_vision_llm(provider, api_key, _COMPLIANCE_SYSTEM, user_prompt, images, max_tokens=4096)
        compliance = _parse_json_safe(raw)
        return {"error": None, "compliance": compliance}
    except Exception as exc:
        logger.exception("Compliance scoring failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "compliance": None}


# ── Feature 4: Component-Level Matching ───────────────────────────────────────

_COMPONENT_SYSTEM = """\
You are a UI Component Detection Specialist. Identify and compare individual UI components between a Figma design and a live website implementation.

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "components": [
    {
      "name": "Navigation Bar",
      "type": "navigation|hero|card|button|form|footer|header|sidebar|modal|table|list",
      "figmaPresent": true,
      "livePresent": true,
      "matchScore": 94,
      "location": {"x": 0, "y": 0, "width": 1440, "height": 64},
      "deviations": ["Logo size slightly smaller", "Menu items use different font-weight"],
      "status": "match|partial|missing|extra"
    },
    {
      "name": "Product Card",
      "type": "card",
      "figmaPresent": true,
      "livePresent": false,
      "matchScore": 0,
      "location": {"x": 100, "y": 400, "width": 300, "height": 450},
      "deviations": ["Component not found on live page"],
      "status": "missing"
    }
  ],
  "totalComponents": 12,
  "matchedCount": 9,
  "partialCount": 2,
  "missingCount": 1,
  "extraCount": 0,
  "overallComponentScore": 82
}

Rules:
- Identify ALL distinct UI components (buttons, cards, navbars, footers, forms, etc.)
- matchScore: 0-100 per component
- status: match (>85%), partial (40-85%), missing (in Figma but not live), extra (in live but not Figma)
- Include approximate location coordinates
- Maximum 20 components"""


async def match_components(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 4: Component-level matching between Figma and live site.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "components": None}
    if not api_key:
        return {"error": "api_key_missing", "components": None}

    screenshots = _find_screenshots(run_id)
    images = []

    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "figma_design"})
    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "live_site"})

    if len(images) < 2:
        return {"error": "need_both_screenshots", "components": None}

    user_prompt = "Image 1 = Figma design. Image 2 = Live website. Identify all UI components in both and compare them."

    try:
        raw = await _call_vision_llm(provider, api_key, _COMPONENT_SYSTEM, user_prompt, images, max_tokens=4096)
        components = _parse_json_safe(raw)
        return {"error": None, "components": components}
    except Exception as exc:
        logger.exception("Component matching failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "components": None}


# ── Feature 5: Design Token Extraction & Validation ───────────────────────────

_TOKEN_SYSTEM = """\
You are a Design Systems Engineer. Extract design tokens from a Figma design and validate them against the live website implementation.

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "tokens": {
    "colors": [
      {"name": "primary", "figmaValue": "#1A1A2E", "liveValue": "#333333", "match": false, "usage": "Primary text color"},
      {"name": "accent", "figmaValue": "#E94560", "liveValue": "#E94560", "match": true, "usage": "CTA buttons"}
    ],
    "typography": [
      {"name": "heading-1", "figmaValue": "36px/700 Inter", "liveValue": "32px/400 Arial", "match": false, "usage": "Page title"},
      {"name": "body", "figmaValue": "16px/400 Inter", "liveValue": "16px/400 Inter", "match": true, "usage": "Body text"}
    ],
    "spacing": [
      {"name": "section-gap", "figmaValue": "64px", "liveValue": "48px", "match": false, "usage": "Between major sections"},
      {"name": "card-padding", "figmaValue": "24px", "liveValue": "24px", "match": true, "usage": "Inside card components"}
    ],
    "borders": [
      {"name": "card-radius", "figmaValue": "12px", "liveValue": "8px", "match": false, "usage": "Card corner radius"},
      {"name": "button-radius", "figmaValue": "8px", "liveValue": "4px", "match": false, "usage": "Button corner radius"}
    ],
    "shadows": [
      {"name": "card-shadow", "figmaValue": "0 4px 12px rgba(0,0,0,0.1)", "liveValue": "0 2px 8px rgba(0,0,0,0.05)", "match": false, "usage": "Card elevation"}
    ]
  },
  "summary": {
    "totalTokens": 15,
    "matchedTokens": 6,
    "mismatchedTokens": 9,
    "tokenCoverage": 40,
    "driftSeverity": "moderate"
  },
  "systemDrift": [
    "Primary color shifted from brand navy (#1A1A2E) to generic dark (#333333)",
    "Typography scale not following 4px baseline grid",
    "Border radius inconsistent across components (mix of 4px, 8px, 12px)"
  ]
}

Rules:
- Extract all visible design tokens from both images
- Compare equivalent tokens between Figma and live site
- Flag systematic drift (same deviation across multiple elements)
- tokenCoverage: percentage of Figma tokens found in live implementation
- driftSeverity: none (>90% match), low (75-90%), moderate (50-75%), high (<50%)"""


async def extract_design_tokens(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 5: Extract and validate design tokens between Figma and live site.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "tokens": None}
    if not api_key:
        return {"error": "api_key_missing", "tokens": None}

    screenshots = _find_screenshots(run_id)
    images = []

    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "figma_design"})
    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "live_site"})

    if len(images) < 2:
        return {"error": "need_both_screenshots", "tokens": None}

    # Also include Figma JSON baseline for richer token extraction
    baseline_dir = run_baseline_dir(run_id)
    figma_json = baseline_dir / "figma-element-properties.json"
    extra_context = ""
    if figma_json.exists():
        try:
            data = json.loads(figma_json.read_text(encoding="utf-8"))
            # Extract style information from Figma nodes
            styles = _extract_styles_from_figma(data.get("root", data))
            if styles:
                extra_context = f"\n\nFigma node style data (from API):\n{json.dumps(styles[:30], indent=2)}"
        except Exception:
            pass

    user_prompt = f"Image 1 = Figma design. Image 2 = Live website. Extract and compare all design tokens.{extra_context}"

    try:
        raw = await _call_vision_llm(provider, api_key, _TOKEN_SYSTEM, user_prompt, images, max_tokens=4096)
        tokens = _parse_json_safe(raw)
        return {"error": None, "tokens": tokens}
    except Exception as exc:
        logger.exception("Design token extraction failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "tokens": None}


def _extract_styles_from_figma(node: dict, acc: Optional[list] = None) -> list[dict]:
    """Extract style tokens from Figma node tree."""
    if acc is None:
        acc = []
    style = node.get("style")
    fills = node.get("fills")
    if style or fills:
        entry = {"name": node.get("name", ""), "type": node.get("type", "")}
        if style:
            entry["style"] = style
        if fills:
            entry["fills"] = fills
        acc.append(entry)
    for child in node.get("children", []):
        _extract_styles_from_figma(child, acc)
    return acc


# ── Feature 9: Accessibility Gap Detection ───────────────────────────────────

_ACCESSIBILITY_SYSTEM = """\
You are a WCAG 2.2 Accessibility Specialist. Analyse both the Figma design intent and the live website implementation to identify accessibility gaps.

Reference Standards:
- WCAG 2.2 Level AA (minimum) and AAA (enhanced)
- Section 508 compliance
- EN 301 549 (European standard)
- ADA (Americans with Disabilities Act)

CRITICAL: Output ONLY valid JSON — no markdown, no explanation outside the JSON.

Return this exact JSON structure:
{
  "overallScore": 72,
  "level": "partial_AA",
  "issues": [
    {
      "id": 1,
      "criterion": "1.4.3 Contrast (Minimum)",
      "level": "AA",
      "severity": "critical|major|minor",
      "element": "Body text on light background",
      "description": "Text contrast ratio appears below 4.5:1 threshold",
      "figmaIntent": "Design uses #666666 on #FFFFFF (3.9:1 ratio)",
      "liveImplementation": "Live uses #999999 on #FFFFFF (2.8:1 ratio)",
      "recommendation": "Use #595959 or darker for 4.5:1 minimum ratio",
      "wcagLink": "https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html"
    },
    {
      "id": 2,
      "criterion": "2.5.8 Target Size (Minimum)",
      "level": "AA",
      "severity": "major",
      "element": "Navigation menu items",
      "description": "Touch targets appear smaller than 24x24px minimum",
      "figmaIntent": "Design specifies 44x44px touch area",
      "liveImplementation": "Rendered buttons are approximately 32x20px",
      "recommendation": "Add padding to achieve minimum 24x24px target, ideally 44x44px",
      "wcagLink": "https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html"
    }
  ],
  "passedCriteria": [
    {"criterion": "1.4.1 Use of Color", "note": "Information not conveyed by color alone"},
    {"criterion": "1.3.1 Info and Relationships", "note": "Heading hierarchy appears correct"}
  ],
  "designIntentGaps": [
    "Figma design uses 44x44px buttons but live implementation reduced to 32x28px",
    "Design specified high-contrast mode colors not implemented"
  ],
  "recommendations": [
    {"priority": "critical", "action": "Fix text contrast ratios to meet 4.5:1 minimum"},
    {"priority": "major", "action": "Increase touch target sizes to 44x44px"},
    {"priority": "minor", "action": "Add visible focus indicators matching design spec"}
  ]
}

Rules:
- level: full_AAA | full_AA | partial_AA | below_AA
- Focus on visual accessibility (contrast, sizing, spacing) since we're analyzing screenshots
- Compare Figma design INTENT vs live IMPLEMENTATION (both may have issues)
- Reference specific WCAG 2.2 success criteria numbers
- Maximum 10 issues, 5 passed criteria, 5 recommendations"""


async def detect_accessibility_gaps(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Feature 9: Detect accessibility gaps between Figma intent and live implementation.
    """
    provider, api_key = _resolve_llm(llm_config)
    if not provider:
        return {"error": "no_active_provider", "accessibility": None}
    if not api_key:
        return {"error": "api_key_missing", "accessibility": None}

    screenshots = _find_screenshots(run_id)
    images = []

    expected_path = screenshots.get("expected") or screenshots.get("baseline_png")
    actual_path = screenshots.get("actual")

    if expected_path:
        data = _load_image_b64(Path(expected_path))
        if data:
            images.append({"data": data, "label": "figma_design"})
    if actual_path:
        data = _load_image_b64(Path(actual_path))
        if data:
            images.append({"data": data, "label": "live_site"})

    if not images:
        return {"error": "no_screenshots_available", "accessibility": None}

    user_prompt = "Audit accessibility compliance. "
    if len(images) >= 2:
        user_prompt += "Image 1 = Figma design (intent). Image 2 = Live website (implementation). Identify WCAG 2.2 gaps in BOTH the design and implementation."
    else:
        user_prompt += "Analyse this design for WCAG 2.2 accessibility compliance."

    try:
        raw = await _call_vision_llm(provider, api_key, _ACCESSIBILITY_SYSTEM, user_prompt, images, max_tokens=4096)
        accessibility = _parse_json_safe(raw)
        return {"error": None, "accessibility": accessibility}
    except Exception as exc:
        logger.exception("Accessibility detection failed for run %s: %s", run_id, exc)
        return {"error": str(exc), "accessibility": None}


# ── Full AI Analysis Pipeline ─────────────────────────────────────────────────


async def run_full_analysis(run_id: str, llm_config: Optional[dict] = None) -> dict:
    """
    Run all AI analysis features for a completed run.
    Returns combined results from all analysis modules.
    """
    logger.info("Starting full AI analysis for run %s", run_id)

    results = {
        "runId": run_id,
        "narration": None,
        "cssFixes": None,
        "compliance": None,
        "components": None,
        "designTokens": None,
        "accessibility": None,
        "error": None,
    }

    try:
        # Run narration first (other features can reference it)
        narration_result = await analyse_visual_diff(run_id, llm_config=llm_config)
        results["narration"] = narration_result.get("narration")

        # Run remaining analyses in parallel (they don't depend on each other)
        import asyncio
        css_task = suggest_css_fixes(run_id, narration_result.get("narration"), llm_config=llm_config)
        compliance_task = calculate_compliance_score(run_id, llm_config=llm_config)
        component_task = match_components(run_id, llm_config=llm_config)
        token_task = extract_design_tokens(run_id, llm_config=llm_config)
        accessibility_task = detect_accessibility_gaps(run_id, llm_config=llm_config)

        css_result, compliance_result, component_result, token_result, a11y_result = await asyncio.gather(
            css_task, compliance_task, component_task, token_task, accessibility_task,
            return_exceptions=True,
        )

        if not isinstance(css_result, Exception):
            results["cssFixes"] = css_result.get("fixes")
        if not isinstance(compliance_result, Exception):
            results["compliance"] = compliance_result.get("compliance")
        if not isinstance(component_result, Exception):
            results["components"] = component_result.get("components")
        if not isinstance(token_result, Exception):
            results["designTokens"] = token_result.get("tokens")
        if not isinstance(a11y_result, Exception):
            results["accessibility"] = a11y_result.get("accessibility")

    except Exception as exc:
        logger.exception("Full analysis pipeline failed for run %s: %s", run_id, exc)
        results["error"] = str(exc)

    logger.info("Full AI analysis complete for run %s", run_id)
    return results


# ── JSON parsing utility ──────────────────────────────────────────────────────


def _parse_json_safe(text: str) -> Any:
    """Parse JSON from LLM response, handling fences and prose wrapping."""
    import re
    if not text or not text.strip():
        return {}

    # Strip markdown fences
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

    # Find JSON start
    first_brace = text.find("{")
    first_bracket = text.find("[")

    if first_brace == -1 and first_bracket == -1:
        return {}

    if first_brace == -1:
        start, close_ch = first_bracket, "]"
    elif first_bracket == -1:
        start, close_ch = first_brace, "}"
    elif first_brace < first_bracket:
        start, close_ch = first_brace, "}"
    else:
        start, close_ch = first_bracket, "]"

    last_close = text.rfind(close_ch)
    if last_close > start:
        candidate = text[start:last_close + 1]
        candidate = re.sub(r",\s*([}\]])", r"\1", candidate)
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            pass

    # Fallback: try the entire text
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {}
