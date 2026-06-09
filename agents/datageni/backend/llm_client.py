"""Minimal LLM client — routes to Azure Foundry, Google Gemini, or Ollama.

Mirrors the per-request override pattern other agents use: caller passes
api_key/model/endpoint explicitly (from frontend integrations), or this falls
back to agents/.env.
"""
from __future__ import annotations

import json
import os
from typing import Any

import httpx


def _normalize_provider(provider: str | None) -> str:
    if not provider:
        return os.getenv("LLM_PROVIDER", "google").strip().lower()
    p = provider.strip().lower()
    if p in ("azure", "azure-foundry", "azure_foundry", "azure-openai"):
        return "azure_foundry"
    if p in ("google", "google-gemini", "gemini"):
        return "google"
    if p == "ollama":
        return "ollama"
    return p


def call_llm(
    *,
    system: str,
    user: str,
    provider: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
    endpoint: str | None = None,
    temperature: float = 0.4,
    max_tokens: int = 4096,
    timeout: float = 90.0,
) -> str:
    """Synchronous LLM call. Returns raw text response (caller parses JSON)."""
    p = _normalize_provider(provider)

    if p == "azure_foundry":
        return _call_azure(system, user, model, api_key, endpoint, temperature, max_tokens, timeout)
    if p == "google":
        return _call_google(system, user, model, api_key, temperature, max_tokens, timeout)
    if p == "ollama":
        return _call_ollama(system, user, model, endpoint, temperature, max_tokens, timeout)

    # Default: try google
    return _call_google(system, user, model, api_key, temperature, max_tokens, timeout)


# ─── Azure Foundry / Azure OpenAI ────────────────────────────────────────────
#
# Mirrors the proven routing logic from agents/deepspeci/llm/foundry_client.py
# and agents/casegeni/src/llm/client.py. Picks the right URL/auth/payload by
# model family + endpoint host:
#
#   ┌─────────────────────────────────┬────────────────────────┬──────┐
#   │ Endpoint                        │ Route                  │ For  │
#   ├─────────────────────────────────┼────────────────────────┼──────┤
#   │ *.cognitiveservices.azure.com   │ /openai/responses      │ GPT  │
#   │ *.services.ai.azure.com         │ /anthropic/v1/messages │Claude│
#   │ *.services.ai.azure.com         │ /models/chat/complet.  │ Rest │
#   └─────────────────────────────────┴────────────────────────┴──────┘
#
# Note: /models/chat/completions does NOT accept ?api-version=, and the
# multi-model route requires `Authorization: Bearer <key>`, not `api-key`.

_GPT_API_VERSION = "2025-04-01-preview"

_PATH_SUFFIXES = (
    "/anthropic/v1/messages",
    "/models/chat/completions",
    "/openai/responses",
    "/openai/v1/chat/completions",
    "/openai/v1",
    "/openai/deployments",
)


def _strip_to_base(endpoint: str) -> str:
    base = endpoint.split("?")[0].rstrip("/")
    for suffix in _PATH_SUFFIXES:
        if base.endswith(suffix):
            base = base[: -len(suffix)].rstrip("/")
    return base


def _call_azure(system: str, user: str, model: str | None, api_key: str | None,
                endpoint: str | None, temperature: float, max_tokens: int, timeout: float) -> str:
    key = api_key or os.getenv("AZURE_OPENAI_API_KEY") or ""
    raw_base = (endpoint or os.getenv("AZURE_OPENAI_ENDPOINT") or "")
    deployment = (model or os.getenv("AZURE_OPENAI_MODEL")
                  or os.getenv("AZURE_OPENAI_DEPLOYMENT") or "gpt-4o-mini")

    if not key or not raw_base:
        raise RuntimeError("Azure Foundry not configured (missing endpoint / api key)")

    base = _strip_to_base(raw_base)
    model_lower = deployment.lower()
    is_gpt = model_lower.startswith("gpt-") or model_lower.startswith("o1-") or model_lower.startswith("o3-")
    is_claude = model_lower.startswith("claude-")

    # ── Auto-switch endpoint domain to match model family ──
    if is_gpt and "services.ai.azure.com" in base:
        base = base.replace("services.ai.azure.com", "cognitiveservices.azure.com")
    elif not is_gpt and "cognitiveservices.azure.com" in base:
        base = base.replace("cognitiveservices.azure.com", "services.ai.azure.com")

    # ── GPT (Azure OpenAI Responses API) ──
    if is_gpt:
        url = f"{base}/openai/responses?api-version={_GPT_API_VERSION}"
        headers = {"Content-Type": "application/json", "api-key": key}
        payload: dict[str, Any] = {
            "model": deployment,
            "input": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            "max_output_tokens": max_tokens,
        }
        with httpx.Client(timeout=timeout) as cx:
            r = cx.post(url, headers=headers, json=payload)
            r.raise_for_status()
            data = r.json()
        # Responses API: output[0].content[0].text
        for item in data.get("output", []) or []:
            if item.get("type") == "message":
                for part in item.get("content", []) or []:
                    if part.get("type") in ("output_text", "text"):
                        return part.get("text", "") or ""
        # Fallback for chat-completions-compat shape
        choices = data.get("choices") or []
        if choices:
            return choices[0].get("message", {}).get("content", "") or ""
        return ""

    # ── Claude on Foundry (Anthropic Messages API) ──
    if is_claude:
        url = f"{base}/anthropic/v1/messages"
        headers = {
            "Content-Type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
        }
        payload = {
            "model": deployment,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        with httpx.Client(timeout=timeout) as cx:
            r = cx.post(url, headers=headers, json=payload)
            r.raise_for_status()
            data = r.json()
        blocks = data.get("content") or []
        return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")

    # ── Other models on Foundry (Llama, Mistral, Grok, …) ──
    url = f"{base}/models/chat/completions"
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {key}"}
    token_key = "max_completion_tokens" if any(x in model_lower for x in ("gpt-4o", "gpt-5", "o1-", "o3-")) else "max_tokens"
    payload = {
        "model": deployment,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": temperature,
        token_key: max_tokens,
    }
    with httpx.Client(timeout=timeout) as cx:
        r = cx.post(url, headers=headers, json=payload)
        r.raise_for_status()
        data = r.json()
    return (data.get("choices") or [{}])[0].get("message", {}).get("content", "") or ""


# ─── Google Gemini ───────────────────────────────────────────────────────────


def _call_google(system: str, user: str, model: str | None, api_key: str | None,
                 temperature: float, max_tokens: int, timeout: float) -> str:
    key = api_key or os.getenv("GOOGLE_API_KEY") or ""
    m = model or os.getenv("GOOGLE_MODEL") or "gemini-2.5-flash"
    if not key:
        raise RuntimeError("GOOGLE_API_KEY not configured")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={key}"
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": max_tokens,
            "responseMimeType": "application/json",
        },
    }
    with httpx.Client(timeout=timeout) as cx:
        r = cx.post(url, json=payload)
        r.raise_for_status()
        data = r.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = candidates[0].get("content", {}).get("parts", [])
        return "".join(p.get("text", "") for p in parts)


# ─── Ollama ──────────────────────────────────────────────────────────────────


def _call_ollama(system: str, user: str, model: str | None, endpoint: str | None,
                 temperature: float, max_tokens: int, timeout: float) -> str:
    url = (endpoint or "http://localhost:11434").rstrip("/") + "/api/chat"
    m = model or os.getenv("OLLAMA_MODEL") or "llama3:8b"
    payload = {
        "model": m,
        "stream": False,
        "options": {"temperature": temperature, "num_predict": max_tokens},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    }
    with httpx.Client(timeout=timeout) as cx:
        r = cx.post(url, json=payload)
        r.raise_for_status()
        data = r.json()
        return data.get("message", {}).get("content", "") or ""
