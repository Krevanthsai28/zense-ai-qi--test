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


# ─── Azure Foundry ───────────────────────────────────────────────────────────


def _call_azure(system: str, user: str, model: str | None, api_key: str | None,
                endpoint: str | None, temperature: float, max_tokens: int, timeout: float) -> str:
    key = api_key or os.getenv("AZURE_OPENAI_API_KEY") or ""
    base = (endpoint or os.getenv("AZURE_OPENAI_ENDPOINT") or "").rstrip("/")
    deployment = model or os.getenv("AZURE_OPENAI_MODEL") or os.getenv("AZURE_OPENAI_DEPLOYMENT") or "gpt-4o-mini"
    api_version = os.getenv("AZURE_OPENAI_API_VERSION", "2024-08-01-preview")

    if not key or not base:
        raise RuntimeError("Azure Foundry not configured (missing endpoint / api key)")

    # Choose the right route based on host + model family. Azure Foundry's
    # "services.ai.azure.com" hosts multi-vendor models behind /openai/v1/chat/completions
    # while classic Azure OpenAI uses /openai/deployments/{deploy}/chat/completions
    is_foundry_multi = "services.ai.azure.com" in base
    is_anthropic_route = is_foundry_multi and "claude" in deployment.lower()

    if is_anthropic_route:
        url = f"{base}/anthropic/v1/messages?api-version={api_version}"
        payload = {
            "model": deployment,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        headers = {"Content-Type": "application/json", "api-key": key}
        with httpx.Client(timeout=timeout) as cx:
            r = cx.post(url, headers=headers, json=payload)
            r.raise_for_status()
            data = r.json()
            blocks = data.get("content") or []
            return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")

    if is_foundry_multi:
        url = f"{base}/openai/v1/chat/completions"
    else:
        url = f"{base}/openai/deployments/{deployment}/chat/completions?api-version={api_version}"

    payload: dict[str, Any] = {
        "model": deployment,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": temperature,
        "max_completion_tokens": max_tokens,
    }
    headers = {"Content-Type": "application/json", "api-key": key}
    with httpx.Client(timeout=timeout) as cx:
        r = cx.post(url, headers=headers, json=payload)
        # If the multi-model path returns 400 "unsupported", fall back to
        # deployment-specific path (some Azure resources don't support /v1/).
        if r.status_code == 400 and is_foundry_multi:
            try:
                body = r.json()
                msg = str(body.get("error", {}).get("message", ""))
            except Exception:
                msg = r.text
            if "unsupported" in msg.lower():
                fallback_url = f"{base}/openai/deployments/{deployment}/chat/completions?api-version={api_version}"
                r = cx.post(fallback_url, headers=headers, json=payload)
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
