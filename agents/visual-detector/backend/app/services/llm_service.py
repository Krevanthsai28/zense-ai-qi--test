"""
LLM abstraction layer — used for code generation and report summarization.

Azure routing mirrors the sample-agent's foundry_client.py + azure_client.py logic:

  Endpoint domain                    Model family   API used
  ─────────────────────────────────  ─────────────  ──────────────────────────────────
  *.openai.azure.com (any)           gpt-*          Responses API  (2025-04-01-preview)
  *.cognitiveservices.azure.com      gpt-*          Responses API  (2025-04-01-preview)
  *.services.ai.azure.com            claude-*       Anthropic Messages API
  *.services.ai.azure.com            other          Chat Completions (/models/…)

Set AZURE_SSL_VERIFY=false in the environment when behind a corporate SSL inspection
proxy (ZScaler, Zensar VPN) whose CA cert is not in certifi's bundle.
"""
import asyncio
import logging
import os
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

# SSL verification — disable only for corporate proxy environments
_AZURE_SSL_VERIFY: bool = (
    os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")
)

# Azure API versions (matching sample-agent)
_AZURE_API_VERSION_RESPONSES = "2025-04-01-preview"   # GPT via Responses API
_AZURE_API_VERSION_CHAT = "2024-12-01-preview"         # fallback Chat Completions

_AZURE_MAX_RETRIES = 2
_AZURE_TIMEOUT = 90.0


class LLMError(Exception):
    pass


# ── Token usage normalization ────────────────────────────────────────────────

@dataclass
class TokenUsage:
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0

    def __add__(self, other: "TokenUsage") -> "TokenUsage":
        return TokenUsage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
            total_tokens=self.total_tokens + other.total_tokens,
        )


@dataclass
class LLMCallResult:
    text: str
    usage: TokenUsage = field(default_factory=TokenUsage)
    model: str = ""


# ── Per-run usage capture ────────────────────────────────────────────────────
# ContextVar so concurrent runs (executed as separate asyncio.create_task) get
# their own accumulator inherited at task creation. Within a single run_id all
# nested awaits (chat + vision) share the same context.

_usage_acc: ContextVar[Optional[TokenUsage]] = ContextVar("llm_usage_acc", default=None)
_model_acc: ContextVar[Optional[str]] = ContextVar("llm_model_acc", default=None)


def start_usage_capture() -> None:
    """Reset the per-run usage accumulator. Call once at the start of a run."""
    _usage_acc.set(TokenUsage())
    _model_acc.set(None)


def get_captured_usage() -> tuple[TokenUsage, Optional[str]]:
    """Read the accumulated usage. Returns (TokenUsage, model)."""
    return _usage_acc.get() or TokenUsage(), _model_acc.get()


def record_call(usage: TokenUsage, model: str) -> None:
    """Add one LLM call's usage to the running total for this context."""
    acc = _usage_acc.get()
    if acc is not None:
        _usage_acc.set(acc + usage)
    # Capture the first non-empty model seen — analyses + code-gen all use the
    # same provider in practice, so the first call is representative.
    if model and _model_acc.get() in (None, ""):
        _model_acc.set(model)


def _extract_usage_openai_chat(data: dict) -> TokenUsage:
    """OpenAI Chat Completions / Azure Chat Completions response shape."""
    usage = data.get("usage") or {}
    inp = int(usage.get("prompt_tokens") or 0)
    out = int(usage.get("completion_tokens") or 0)
    total = int(usage.get("total_tokens") or (inp + out))
    return TokenUsage(input_tokens=inp, output_tokens=out, total_tokens=total)


def _extract_usage_responses_api(data: dict) -> TokenUsage:
    """Azure OpenAI Responses API response shape — different field names from Chat Completions."""
    usage = data.get("usage") or {}
    # Responses API uses input_tokens/output_tokens directly
    inp = int(usage.get("input_tokens") or usage.get("prompt_tokens") or 0)
    out = int(usage.get("output_tokens") or usage.get("completion_tokens") or 0)
    total = int(usage.get("total_tokens") or (inp + out))
    return TokenUsage(input_tokens=inp, output_tokens=out, total_tokens=total)


def _extract_usage_anthropic(data: dict) -> TokenUsage:
    """Anthropic Messages API (direct or via Azure Foundry) response shape."""
    usage = data.get("usage") or {}
    inp = int(usage.get("input_tokens") or 0)
    out = int(usage.get("output_tokens") or 0)
    return TokenUsage(input_tokens=inp, output_tokens=out, total_tokens=inp + out)


def _extract_usage_gemini(data: dict) -> TokenUsage:
    """Google Gemini generateContent response shape."""
    meta = data.get("usageMetadata") or {}
    inp = int(meta.get("promptTokenCount") or 0)
    out = int(meta.get("candidatesTokenCount") or 0)
    total = int(meta.get("totalTokenCount") or (inp + out))
    return TokenUsage(input_tokens=inp, output_tokens=out, total_tokens=total)


# ── Public entry points ──────────────────────────────────────────────────────


async def chat_completion(
    provider: str,
    api_key: str,
    model: str,
    messages: list[dict],
    base_url: Optional[str] = None,
    temperature: float = 0.3,
    max_tokens: int = 1024,
) -> str:
    """
    Unified chat completion — returns the assistant message content string.

    Backward-compatible thin wrapper around ``chat_completion_with_usage``;
    new callers that need to track token spend should use that instead.
    """
    result = await chat_completion_with_usage(
        provider=provider, api_key=api_key, model=model, messages=messages,
        base_url=base_url, temperature=temperature, max_tokens=max_tokens,
    )
    return result.text


async def chat_completion_with_usage(
    provider: str,
    api_key: str,
    model: str,
    messages: list[dict],
    base_url: Optional[str] = None,
    temperature: float = 0.3,
    max_tokens: int = 1024,
) -> LLMCallResult:
    """
    Unified chat completion that also returns token usage and the model that
    served the request. Use this when you need to track LLM spend per run.

    Side-effect: records the usage into the per-task accumulator. Use
    ``start_usage_capture()`` at the top of a run to enable; ``get_captured_usage()``
    at the end to read the aggregate.
    """
    if provider == "gemini":
        result = await _gemini_chat(api_key, model, messages, temperature, max_tokens)
    elif provider == "azure-foundry":
        result = await _azure_foundry_chat(api_key, model, messages, base_url, temperature, max_tokens)
    elif provider == "openai":
        result = await _openai_chat(api_key, model, messages, base_url, temperature, max_tokens)
    elif provider == "claude":
        result = await _claude_chat(api_key, model, messages, temperature, max_tokens)
    else:
        raise LLMError(f"Unsupported provider: {provider}")

    record_call(result.usage, result.model)
    return result


# ── Azure AI Foundry / Azure OpenAI ──────────────────────────────────────────


def _az_strip_base(endpoint: str) -> str:
    """Remove well-known path suffixes and query strings, returning the bare base URL."""
    base = endpoint.split("?")[0].rstrip("/")
    for suffix in (
        "/anthropic/v1/messages",
        "/models/chat/completions",
        "/openai/responses",
        "/openai/v1/chat/completions",
        "/openai/v1",
        "/openai/deployments",
        "/chat/completions",
    ):
        if base.endswith(suffix):
            base = base[: -len(suffix)].rstrip("/")
    return base


def _az_is_gpt(model: str) -> bool:
    return (model or "").lower().startswith("gpt-")


def _az_is_claude(model: str) -> bool:
    return (model or "").lower().startswith("claude-")


def _az_messages_to_prompt(messages: list[dict]) -> str:
    """Flatten system + user messages into a single string for the Responses API."""
    parts = []
    for m in messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        if role == "system":
            parts.append(f"Instructions:\n{content}")
        else:
            parts.append(content)
    return "\n\n".join(parts)


async def _azure_post(url: str, headers: dict, payload: dict) -> dict:
    """POST with retry + exponential back-off.  Respects AZURE_SSL_VERIFY env flag."""
    last_exc: Optional[Exception] = None
    for attempt in range(_AZURE_MAX_RETRIES + 1):
        try:
            async with httpx.AsyncClient(timeout=_AZURE_TIMEOUT, verify=_AZURE_SSL_VERIFY) as client:
                resp = await client.post(url, json=payload, headers=headers)
                if resp.status_code in (429, 500, 502, 503, 504):
                    logger.warning("Azure transient HTTP %d (attempt %d)", resp.status_code, attempt + 1)
                    if attempt < _AZURE_MAX_RETRIES:
                        await asyncio.sleep(2 ** attempt)
                        continue
                    raise LLMError(f"Azure failed after {_AZURE_MAX_RETRIES + 1} attempts: HTTP {resp.status_code}")
                if resp.status_code >= 400:
                    body = resp.text[:500] if resp.text else "(empty)"
                    logger.warning("Azure HTTP %d — URL: %s — Body: %s", resp.status_code, url, body)
                resp.raise_for_status()
                return resp.json()
        except (LLMError, httpx.HTTPStatusError):
            raise
        except Exception as exc:
            last_exc = exc
            logger.warning("Azure request error (attempt %d): %s", attempt + 1, exc)
            if attempt < _AZURE_MAX_RETRIES:
                await asyncio.sleep(2 ** attempt)
                continue
    raise LLMError(f"Azure request failed after {_AZURE_MAX_RETRIES + 1} attempts: {last_exc}") from last_exc


async def _azure_call_responses(
    base: str, api_key: str, model: str, messages: list[dict],
    temperature: float, max_tokens: int,
) -> LLMCallResult:
    """GPT models via Azure OpenAI Responses API (matching foundry_client._call_gpt_responses)."""
    url = f"{base}/openai/responses?api-version={_AZURE_API_VERSION_RESPONSES}"
    prompt = _az_messages_to_prompt(messages)
    payload = {
        "model": model,
        "input": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        "max_output_tokens": max_tokens,
    }
    headers = {"Content-Type": "application/json", "api-key": api_key}
    logger.info("[Azure/GPT] POST %s  model=%s", url, model)
    data = await _azure_post(url, headers, payload)

    text = ""
    # Try Responses API format: output[].content[].text
    for item in data.get("output", []):
        if item.get("type") == "message":
            for part in item.get("content", []):
                if part.get("type") in ("output_text", "text"):
                    text = part.get("text", "")
                    break
            if text:
                break

    # Fallback: Chat Completions compat choices format
    if not text:
        choices = data.get("choices", [])
        if choices:
            text = choices[0].get("message", {}).get("content", "")

    if not text:
        raise LLMError(f"Could not extract text from Azure GPT Responses API. Keys: {list(data.keys())}")

    return LLMCallResult(text=text, usage=_extract_usage_responses_api(data), model=model)


async def _azure_call_anthropic(
    base: str, api_key: str, model: str, messages: list[dict],
    temperature: float, max_tokens: int,
) -> LLMCallResult:
    """Claude via Azure AI Foundry Anthropic Messages endpoint."""
    url = f"{base}/anthropic/v1/messages"
    system = next((m["content"] for m in messages if m["role"] == "system"), None)
    user_messages = [m for m in messages if m["role"] != "system"]
    payload: dict = {
        "model": model, "max_tokens": max_tokens, "temperature": temperature,
        "messages": user_messages,
    }
    if system:
        payload["system"] = system
    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
    }
    logger.info("[Azure/Claude] POST %s  model=%s", url, model)
    data = await _azure_post(url, headers, payload)
    parts = [item.get("text", "") for item in data.get("content", []) if item.get("type") == "text"]
    if not parts:
        raise LLMError(f"Could not extract text from Azure Claude response. Keys: {list(data.keys())}")
    return LLMCallResult(text="\n".join(parts), usage=_extract_usage_anthropic(data), model=model)


async def _azure_call_chat_completions(
    base: str, api_key: str, model: str, messages: list[dict],
    temperature: float, max_tokens: int,
) -> LLMCallResult:
    """Non-GPT, non-Claude models via Azure AI Foundry Chat Completions."""
    url = f"{base}/models/chat/completions"
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"}
    payload = {"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    logger.info("[Azure/Other] POST %s  model=%s", url, model)
    data = await _azure_post(url, headers, payload)
    choices = data.get("choices", [])
    if not choices:
        raise LLMError(f"Could not extract text from Azure Chat Completions response. Keys: {list(data.keys())}")
    text = choices[0].get("message", {}).get("content", "")
    return LLMCallResult(text=text, usage=_extract_usage_openai_chat(data), model=model)


async def _azure_foundry_chat(
    api_key: str, model: str, messages: list[dict],
    base_url: Optional[str], temperature: float, max_tokens: int,
) -> LLMCallResult:
    """
    Full Azure routing — mirrors sample-agent/llm/foundry_client.py:

    GPT models (gpt-*):
      Any endpoint → Responses API (/openai/responses?api-version=2025-04-01-preview)
      Auto-switch services.ai.azure.com → cognitiveservices.azure.com for GPT

    Claude models (claude-*):
      Requires services.ai.azure.com → Anthropic Messages API

    Other models (Llama, Mistral, etc.):
      services.ai.azure.com → Chat Completions (/models/chat/completions)
    """
    base = _az_strip_base((base_url or "").rstrip("/"))

    if _az_is_gpt(model):
        # GPT must use cognitiveservices-style endpoint
        if "services.ai.azure.com" in base:
            base = base.replace("services.ai.azure.com", "cognitiveservices.azure.com")
            logger.info("[Azure] Auto-switched to cognitiveservices endpoint for GPT model")
        return await _azure_call_responses(base, api_key, model, messages, temperature, max_tokens)

    # Non-GPT: must use services.ai.azure.com
    if "cognitiveservices.azure.com" in base:
        base = base.replace("cognitiveservices.azure.com", "services.ai.azure.com")
        logger.info("[Azure] Auto-switched to services endpoint for non-GPT model")

    if _az_is_claude(model):
        return await _azure_call_anthropic(base, api_key, model, messages, temperature, max_tokens)

    return await _azure_call_chat_completions(base, api_key, model, messages, temperature, max_tokens)


# ── Other providers ───────────────────────────────────────────────────────────


async def _openai_chat(
    api_key: str, model: str, messages: list[dict],
    base_url: Optional[str], temperature: float, max_tokens: int,
) -> LLMCallResult:
    url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
    payload = {"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, json=payload, headers={"Authorization": f"Bearer {api_key}"})
        resp.raise_for_status()
    data = resp.json()
    text = data["choices"][0]["message"]["content"]
    return LLMCallResult(text=text, usage=_extract_usage_openai_chat(data), model=model)


async def _gemini_chat(
    api_key: str, model: str, messages: list[dict],
    temperature: float, max_tokens: int,
) -> LLMCallResult:
    # Convert OpenAI-style messages to Gemini format (system → user role)
    contents = [
        {"role": m["role"] if m["role"] != "system" else "user", "parts": [{"text": m["content"]}]}
        for m in messages
    ]
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": contents,
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
    }
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
    data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    return LLMCallResult(text=text, usage=_extract_usage_gemini(data), model=model)


async def _claude_chat(
    api_key: str, model: str, messages: list[dict],
    temperature: float, max_tokens: int,
) -> LLMCallResult:
    system = next((m["content"] for m in messages if m["role"] == "system"), None)
    user_messages = [m for m in messages if m["role"] != "system"]
    payload: dict = {"model": model, "max_tokens": max_tokens, "temperature": temperature, "messages": user_messages}
    if system:
        payload["system"] = system
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            "https://api.anthropic.com/v1/messages",
            json=payload,
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        )
        resp.raise_for_status()
    data = resp.json()
    text = data["content"][0]["text"]
    return LLMCallResult(text=text, usage=_extract_usage_anthropic(data), model=model)


async def validate_provider(
    provider: str, api_key: str, model: str, base_url: Optional[str] = None
) -> bool:
    """Test that the API key works by sending a minimal request."""
    try:
        await chat_completion(
            provider=provider, api_key=api_key, model=model,
            messages=[{"role": "user", "content": "ping"}],
            base_url=base_url, max_tokens=5,
        )
        return True
    except Exception as exc:
        logger.warning("Provider validation failed for %s/%s: %s", provider, model, exc)
        return False
