"""
ZenseAI.QI Knowledge Service — Document LLM Normalizer (Phase 2)

When extraction_mode is 'llm-assisted', raw text extracted from a document
(PDF, DOCX, XLSX, PPTX, etc.) is passed through an LLM to:
  - Fix OCR artifacts and garbled characters
  - Remove repeated headers/footers and formatting noise
  - Preserve and clearly structure all factual content
  - Improve text quality for RAG retrieval

Also provides describe_visual_content() for vision-capable models:
  - Architecture diagrams in PPT slides or PDF pages
  - Standalone image uploads (PNG/JPG)
  - Embedded visuals that OCR cannot meaningfully describe

The actual API key for the selected provider is resolved server-side by the
Node backend and forwarded as 'document_llm_api_key'. No secrets ever reach
the browser.

Supported providers:
  - azure-foundry  → Azure OpenAI (via openai SDK, AzureOpenAI client)
  - openai         → OpenAI (via openai SDK)
  - google / google-gemini → Google Gemini (via google-generativeai SDK)
"""

import asyncio
import logging
from typing import Optional

logger = logging.getLogger(__name__)

# ── Prompt ────────────────────────────────────────────────────────

_SYSTEM_PROMPT = """You are a document normalization assistant for a QA knowledge base.
You receive raw text extracted from business documents (PDF, DOCX, XLSX, PPTX, etc.)
that may contain OCR artifacts, garbled text, table formatting noise, repeated
page headers/footers, or structural issues.

Your task: produce a clean, well-structured version of the SAME content that is
optimized for semantic search and retrieval by QA engineers.

Rules:
- Preserve ALL factual information: requirement IDs, test IDs, numbers, names, dates,
  acceptance criteria, steps, expected results, version numbers.
- Fix obvious OCR errors only where contextually certain (e.g. "requlrement" → "requirement").
- Remove boilerplate noise: page numbers, repeated headers/footers, watermarks, "Draft v0.1"
  stamps, table-of-contents page entries that duplicate section headings.
- Preserve table data but format it as readable lines (not ASCII-art borders).
- For requirements documents: group items by section and preserve hierarchy.
- For test case documents: preserve test ID, preconditions, steps, expected results.
- For spreadsheet data: preserve row-column relationships in readable form.
- For presentations: preserve slide titles and bullet points in logical order.
- Do NOT add new information. Do NOT summarize. Do NOT shorten content.
- Output ONLY the cleaned content — no preamble, no "Here is the cleaned version:" prefix."""

_SEGMENT_SIZE = 12_000   # characters per LLM call
_MAX_SEGMENTS = 20       # safety cap — prevents runaway costs on huge docs


# ── Public API ─────────────────────────────────────────────────────

async def normalize_document(
    raw_text: str,
    filename: str,
    content_type: str,
    llm_config: dict,
) -> str:
    """
    Normalize raw extracted text using an LLM.

    Args:
        raw_text: The extracted text from the document.
        filename: Original filename (used for context in the prompt).
        content_type: KB content type hint (e.g. 'documentation', 'test_case').
        llm_config: Dict with keys: provider, model, api_key, endpoint (optional).

    Returns:
        Normalized text. Falls back to raw_text if the LLM call fails.
    """
    provider = (llm_config.get("provider") or "").lower()
    model = llm_config.get("model") or ""
    api_key = llm_config.get("api_key") or ""
    endpoint = llm_config.get("endpoint") or ""

    if not provider or not api_key:
        logger.warning("[document_llm] Missing provider or api_key — skipping normalization")
        return raw_text

    if not raw_text.strip():
        return raw_text

    # Split into segments so very large documents stay within context limits.
    segments = _split_segments(raw_text)
    if not segments:
        return raw_text

    # Cap at safety limit to avoid runaway cost.
    if len(segments) > _MAX_SEGMENTS:
        logger.warning(
            "[document_llm] Document has %d segments, capping at %d",
            len(segments), _MAX_SEGMENTS,
        )
        segments = segments[:_MAX_SEGMENTS]

    user_context = (
        f"Document: {filename}\nContent type: {content_type}\n\n"
        "Normalize the following extracted text:\n\n"
    )

    try:
        if provider in ("azure-foundry", "azure", "azure_foundry"):
            normalizer = _AzureNormalizer(api_key=api_key, endpoint=endpoint, model=model)
        elif provider in ("google", "google-gemini", "gemini"):
            normalizer = _GeminiNormalizer(api_key=api_key, model=model)
        elif provider in ("openai",):
            normalizer = _OpenAINormalizer(api_key=api_key, model=model)
        else:
            logger.warning("[document_llm] Unknown provider '%s' — skipping normalization", provider)
            return raw_text

        normalized_parts = []
        for i, segment in enumerate(segments):
            try:
                result = await normalizer.call(
                    system=_SYSTEM_PROMPT,
                    user=user_context + segment,
                )
                normalized_parts.append(result.strip())
            except Exception as seg_err:
                logger.warning(
                    "[document_llm] Segment %d/%d normalization failed: %s — using original",
                    i + 1, len(segments), seg_err,
                )
                normalized_parts.append(segment)

        normalized = "\n\n".join(normalized_parts)
        logger.info(
            "[document_llm] Normalized %d chars → %d chars via %s/%s",
            len(raw_text), len(normalized), provider, model,
        )
        return normalized

    except Exception as err:
        logger.warning(
            "[document_llm] Normalization setup failed for provider '%s': %s — using original text",
            provider, err,
        )
        return raw_text


# ── Segment splitter ───────────────────────────────────────────────

def _split_segments(text: str) -> list[str]:
    """Split text into segments no larger than _SEGMENT_SIZE characters,
    breaking preferably at double-newlines (paragraph boundaries)."""
    if len(text) <= _SEGMENT_SIZE:
        return [text]

    segments = []
    start = 0
    while start < len(text):
        end = min(start + _SEGMENT_SIZE, len(text))
        if end < len(text):
            # Prefer splitting at a paragraph break
            split_pos = text.rfind("\n\n", start, end)
            if split_pos > start + _SEGMENT_SIZE // 2:
                end = split_pos + 2  # include the double-newline
        segments.append(text[start:end])
        start = end

    return segments


# ── Azure endpoint helpers (mirrors foundry_client.py in deepspeci) ───────────

def _strip_azure_base(endpoint: str) -> str:
    """Remove model-specific path suffixes so we always have a plain base URL."""
    base = endpoint.rstrip("/")
    for suffix in (
        "/anthropic/v1/messages",
        "/models/chat/completions",
        "/openai/responses",
        "/openai/v1/chat/completions",
        "/openai/v1",
        "/openai/deployments",
    ):
        if base.endswith(suffix):
            base = base[: -len(suffix)].rstrip("/")
    return base


# ── Provider implementations ───────────────────────────────────────

class _AzureNormalizer:
    """Azure AI Foundry normalizer.

    Routes automatically:
      claude-*  → Anthropic Messages API  (requires anthropic-version header)
      everything else → Azure OpenAI SDK  (GPT, Llama, Mistral, …)
    """

    def __init__(self, api_key: str, endpoint: str, model: str):
        self._api_key = api_key
        self._endpoint = endpoint.rstrip("/") if endpoint else ""
        self._model = model or "gpt-4o"

    async def call(self, system: str, user: str) -> str:
        if self._model.lower().startswith("claude-"):
            return await self._call_anthropic(system, user)
        return await self._call_openai_sdk(system, user)

    async def _call_anthropic(self, system: str, user: str) -> str:
        """Call Claude via Azure AI Foundry Anthropic Messages API."""
        import httpx  # noqa: PLC0415 — already in requirements.txt

        if not self._endpoint:
            raise ValueError("Azure endpoint is required for Claude models on Azure AI Foundry")

        base = _strip_azure_base(self._endpoint)
        url = f"{base}/anthropic/v1/messages"
        headers = {
            "Content-Type": "application/json",
            "x-api-key": self._api_key,       # Azure Anthropic uses x-api-key
            "anthropic-version": "2023-06-01",
        }
        payload = {
            "model": self._model,
            "max_tokens": 4096,
            "temperature": 0.1,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        async with httpx.AsyncClient(timeout=90) as client:
            resp = await client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
            parts = [
                item["text"]
                for item in data.get("content", [])
                if item.get("type") == "text"
            ]
            return "\n".join(parts)

    async def _call_openai_sdk(self, system: str, user: str) -> str:
        """Call GPT / Llama / Mistral via the OpenAI-compatible Azure SDK."""
        from openai import AsyncAzureOpenAI  # noqa: PLC0415

        if not self._endpoint:
            raise ValueError("Azure endpoint is required for azure-foundry provider")

        client = AsyncAzureOpenAI(
            api_key=self._api_key,
            azure_endpoint=self._endpoint,
            api_version="2024-02-01",
        )
        common = dict(
            model=self._model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=0.1,
        )
        # Newer models (gpt-5-series, o1, etc.) require max_completion_tokens;
        # older deployments use max_tokens.  Try the new name first.
        try:
            response = await client.chat.completions.create(
                **common,
                max_completion_tokens=4096,
            )
        except Exception as exc:
            err = str(exc)
            if "max_completion_tokens" in err or "unsupported_parameter" in err:
                response = await client.chat.completions.create(
                    **common,
                    max_tokens=4096,
                )
            else:
                raise
        return response.choices[0].message.content or ""


class _OpenAINormalizer:
    def __init__(self, api_key: str, model: str):
        self._api_key = api_key
        self._model = model or "gpt-4o"

    async def call(self, system: str, user: str) -> str:
        from openai import AsyncOpenAI  # noqa: PLC0415

        client = AsyncOpenAI(api_key=self._api_key)
        common = dict(
            model=self._model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            temperature=0.1,
        )
        try:
            response = await client.chat.completions.create(
                **common,
                max_completion_tokens=4096,
            )
        except Exception as exc:
            err = str(exc)
            if "max_completion_tokens" in err or "unsupported_parameter" in err:
                response = await client.chat.completions.create(
                    **common,
                    max_tokens=4096,
                )
            else:
                raise
        return response.choices[0].message.content or ""


class _GeminiNormalizer:
    def __init__(self, api_key: str, model: str):
        self._api_key = api_key
        self._model = model or "gemini-1.5-flash"

    async def call(self, system: str, user: str) -> str:
        import google.generativeai as genai  # noqa: PLC0415

        # google-generativeai is synchronous — run in thread pool.
        def _sync_call() -> str:
            genai.configure(api_key=self._api_key)
            llm = genai.GenerativeModel(
                model_name=self._model,
                system_instruction=system,
            )
            result = llm.generate_content(
                user,
                generation_config=genai.GenerationConfig(
                    temperature=0.1,
                    max_output_tokens=4096,
                ),
            )
            return result.text or ""

        return await asyncio.get_event_loop().run_in_executor(None, _sync_call)


# ── Vision API — describe images / architecture diagrams ──────────────────────

_VISION_PROMPT = """You are an expert technical analyst for a QA knowledge base.
You are viewing an image that may contain an architecture diagram, system design,
flowchart, network diagram, PPT slide, data model, or process flow.

Provide a comprehensive textual description of everything visible that would be
useful for QA engineers searching a knowledge base.

For architecture / system diagrams:
- List every component, service, box, or node with its exact label.
- Describe every connection and arrow: which components are connected, direction,
  and any label (protocol, port, data type).
- Note the overall flow (e.g. "left-to-right: Browser → API Gateway → Microservices").
- Call out cloud provider logos, database icons, or technology indicators.

For flowcharts / process flows:
- Describe each step and decision node with its label.
- Describe branching conditions (Yes/No paths).
- Note start and end points.

For PPT slides with mixed content:
- Describe any diagram or visual in the slide alongside the text content.

Output plain prose — no markdown, no bullet lists, no preamble.
Start directly with the description. Be specific and complete."""


def _detect_image_mime(image_bytes: bytes) -> str:
    """Detect image MIME type from magic bytes."""
    if image_bytes[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if image_bytes[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if image_bytes[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP":
        return "image/webp"
    return "image/png"  # safe default for rendered pixmaps


async def describe_visual_content(
    image_bytes: bytes,
    filename: str,
    llm_config: dict,
) -> Optional[str]:
    """
    Send an image to a vision-capable LLM and return a rich text description.

    Used for:
      - Standalone image uploads (PNG / JPG)
      - PPTX slides rendered or media-extracted
      - PDF pages that are mostly visual (architecture / diagram pages)

    Returns None if vision is not supported by the provider or the call fails.
    """
    import base64

    provider = (llm_config.get("provider") or "").lower()
    model = llm_config.get("model") or ""
    api_key = llm_config.get("api_key") or ""
    endpoint = llm_config.get("endpoint") or ""

    if not provider or not api_key:
        return None

    mime = _detect_image_mime(image_bytes)
    b64 = base64.b64encode(image_bytes).decode("utf-8")
    user_prompt = f"Image: {filename}\n\n{_VISION_PROMPT}"

    try:
        if provider in ("azure-foundry", "azure", "azure_foundry"):
            if model.lower().startswith("claude-"):
                return await _azure_vision_anthropic(api_key, endpoint, model, b64, mime, user_prompt)
            return await _azure_vision_openai(api_key, endpoint, model, b64, mime, user_prompt)
        elif provider in ("openai",):
            return await _openai_vision(api_key, model, b64, mime, user_prompt)
        elif provider in ("google", "google-gemini", "gemini"):
            return await _gemini_vision(api_key, model, image_bytes, user_prompt)
        else:
            logger.warning("[document_llm] Provider '%s' does not support vision", provider)
            return None
    except Exception as exc:
        logger.warning("[document_llm] Vision description failed for %s: %s", filename, exc)
        return None


async def _azure_vision_openai(
    api_key: str, endpoint: str, model: str,
    b64: str, mime: str, user_prompt: str,
) -> str:
    from openai import AsyncAzureOpenAI  # noqa: PLC0415

    client = AsyncAzureOpenAI(
        api_key=api_key,
        azure_endpoint=endpoint,
        api_version="2024-02-01",
    )
    response = await client.chat.completions.create(
        model=model,
        messages=[{
            "role": "user",
            "content": [
                {"type": "text", "text": user_prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}", "detail": "high"}},
            ],
        }],
        max_tokens=2048,
        temperature=0.1,
    )
    return response.choices[0].message.content or ""


async def _azure_vision_anthropic(
    api_key: str, endpoint: str, model: str,
    b64: str, mime: str, user_prompt: str,
) -> str:
    import httpx  # noqa: PLC0415

    base = _strip_azure_base(endpoint)
    url = f"{base}/anthropic/v1/messages"
    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
    }
    payload = {
        "model": model,
        "max_tokens": 2048,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64}},
                {"type": "text", "text": user_prompt},
            ],
        }],
    }
    async with httpx.AsyncClient(timeout=90) as client:
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()
        return "\n".join(
            item["text"] for item in data.get("content", []) if item.get("type") == "text"
        )


async def _openai_vision(
    api_key: str, model: str,
    b64: str, mime: str, user_prompt: str,
) -> str:
    from openai import AsyncOpenAI  # noqa: PLC0415

    client = AsyncOpenAI(api_key=api_key)
    response = await client.chat.completions.create(
        model=model or "gpt-4o",
        messages=[{
            "role": "user",
            "content": [
                {"type": "text", "text": user_prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}", "detail": "high"}},
            ],
        }],
        max_tokens=2048,
        temperature=0.1,
    )
    return response.choices[0].message.content or ""


async def _gemini_vision(
    api_key: str, model: str,
    image_bytes: bytes, user_prompt: str,
) -> str:
    import io  # noqa: PLC0415
    import google.generativeai as genai  # noqa: PLC0415

    def _sync() -> str:
        from PIL import Image  # noqa: PLC0415
        genai.configure(api_key=api_key)
        pil_img = Image.open(io.BytesIO(image_bytes))
        m = genai.GenerativeModel(model_name=model or "gemini-1.5-flash")
        result = m.generate_content(
            [user_prompt, pil_img],
            generation_config=genai.GenerationConfig(temperature=0.1, max_output_tokens=2048),
        )
        return result.text or ""

    return await asyncio.get_event_loop().run_in_executor(None, _sync)
