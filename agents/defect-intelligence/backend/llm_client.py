"""Defect Intelligence — LLM Client

Multi-provider LLM client supporting Google Gemini, OpenAI, Azure OpenAI,
Azure AI Foundry, and Anthropic Claude.  Mirrors CaseGeni's LLMClient pattern.
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
import urllib.error
import ssl
from typing import Optional

import certifi

_SSL_CTX = ssl.create_default_context(cafile=certifi.where())


class LLMClient:
    """Thin, dependency-free LLM caller using urllib (no SDK required)."""

    def __init__(self, config: dict):
        self.provider = config.get("provider", "google")
        self.model = config.get("model", "gemini-2.5-flash")
        self.api_key = config.get("api_key", "")
        self.base_url = config.get("base_url", "")
        self.temperature = config.get("temperature", 0.7)
        self.max_tokens = config.get("max_tokens", 16384)
        self.use_json_format = config.get("use_json_format", False)
        # Azure-specific
        self.auth_header = config.get("auth_header", "Authorization")
        self.auth_value = config.get("auth_value", f"Bearer {self.api_key}")
        self.token_key = config.get("token_key", "max_completion_tokens")
        # Azure Foundry
        self.is_foundry = self.provider == "azure_foundry"

    # ── Content Safety ──────────────────────────────────────────

    @staticmethod
    def _sanitize(text: str) -> str:
        """Mask patterns that trigger Azure content safety filters.
        
        Optimized for large text (100KB+) by:
        - Combining multiple patterns into single passes where possible
        - Using non-capturing groups
        - Avoiding DOTALL flag (matches can be large)
        - Short-circuiting on empty text
        """
        if not text or len(text) < 50:  # Skip small inputs
            return text
        
        # Single pass for common credential/assignment patterns
        text = re.sub(
            r'(?i)(?:password|passwd|pwd|secret|token|api\s*key)\s*[:=]\s*\S+',
            '[redacted]', 
            text,
            flags=re.IGNORECASE
        )
        
        # Email addresses
        text = re.sub(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b', '[email]', text)
        
        # URLs (simpler pattern — greedy up to first space/quote/bracket)
        text = re.sub(r'https?://\S+', '[url]', text)
        
        # File paths — Windows and Unix
        text = re.sub(r'[A-Za-z]:[\\\/][\w\.\-\\\/]+', '[path]', text)  # Windows
        text = re.sub(r'\/[\w\.\-\/]{5,}', '[path]', text)  # Unix (at least 5 chars after /)
        
        # Credit cards and SSNs
        text = re.sub(r'\d{4}[\s\-]?\d{4}[\s\-]?\d{4}[\s\-]?\d{4}', '[card]', text)
        text = re.sub(r'\d{3}-\d{2}-\d{4}', '[ssn]', text)
        
        # Phone numbers
        text = re.sub(r'(?:\+\d{1,3}[\s.\-]?)?\(?​\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}', '[phone]', text)
        
        # Security test names (single pass, case-insensitive)
        text = re.sub(
            r'(?i)(?:'
            r'sql\s*injection|xss|cross\s*site\s*script|'
            r'brute\s*force|privilege\s*escalat|buffer\s*overflow|'
            r'remote\s*code\s*exec|command\s*inject|path\s*traversal|'
            r'admin\s*bypass|auth\s*bypass|access\s*control\s*bypass'
            r')',
            '[sec-test]',
            text
        )
        
        # SQL patterns (without complex regex)
        text = re.sub(r'(?i)(?:union\s+select|drop\s+table|exec\s*\(|insert\s+into)', '[sql]', text)
        
        # Script tags (limit match size — don't use DOTALL for large content)
        # Match only within reasonable bounds to avoid catastrophic backtracking
        text = re.sub(r'<\s*script[^>]{0,200}?>', '[script]', text, flags=re.IGNORECASE)
        
        return text

    # ── Public API ──────────────────────────────────────────────

    def generate(self, system_prompt: str, user_prompt: str,
                 temperature: Optional[float] = None,
                 max_tokens: Optional[int] = None,
                 json_mode: bool = False) -> str:
        """Send a chat completion request and return the assistant text."""
        temp = temperature if temperature is not None else self.temperature
        tokens = max_tokens or self.max_tokens
        # Sanitize both prompts before sending to any provider
        user_prompt = self._sanitize(user_prompt)
        system_prompt = self._sanitize(system_prompt)

        if self.is_foundry:
            return self._call_foundry(system_prompt, user_prompt, temp, tokens, json_mode)

        if self.provider == "anthropic":
            return self._call_anthropic(system_prompt, user_prompt, temp, tokens)

        # Google / OpenAI / Azure — all OpenAI-compatible
        return self._call_openai_compat(system_prompt, user_prompt, temp, tokens, json_mode)

    # ── OpenAI-compatible (Google Gemini, OpenAI, Azure OpenAI) ─

    def _call_openai_compat(self, system: str, user: str,
                            temperature: float, max_tokens: int,
                            json_mode: bool) -> str:
        url = f"{self.base_url.rstrip('/')}/chat/completions"
        headers = {
            self.auth_header: self.auth_value,
            "Content-Type": "application/json",
        }
        if self.provider == "azure" and not getattr(self, "_is_serverless", False):
            url += "?api-version=2024-12-01-preview"

        body: dict = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": temperature,
            self.token_key: max_tokens,
        }
        if json_mode or self.use_json_format:
            body["response_format"] = {"type": "json_object"}

        return self._http_post(url, headers, body)

        # ── Azure AI Foundry ────────────────────────────────────────

    def _call_foundry(self, system: str, user: str,
                      temperature: float, max_tokens: int,
                      json_mode: bool) -> str:
        base = self.base_url.rstrip("/")
        model_lower = self.model.lower()

        # Route by model family
        if "claude" in model_lower:
            url = f"{base}/anthropic/v1/messages"
            return self._call_anthropic_raw(url, system, user, temperature, max_tokens)
        else:
            url = f"{base}/openai/v1/chat/completions"
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            }
            # Use dynamic token key (same as DeepSpeci pattern)
            _uses_ct = "gpt-5." in model_lower or any(x in model_lower for x in ("o1", "o3", "o4-mini", "gpt-4o"))
            tk = "max_completion_tokens" if _uses_ct else "max_tokens"
            body: dict = {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                "temperature": temperature,
                tk: max_tokens,
            }
            if json_mode:
                body["response_format"] = {"type": "json_object"}
            return self._http_post(url, headers, body)

    # ── Anthropic (direct or via Foundry) ───────────────────────

    def _call_anthropic(self, system: str, user: str,
                        temperature: float, max_tokens: int) -> str:
        url = "https://api.anthropic.com/v1/messages"
        return self._call_anthropic_raw(url, system, user, temperature, max_tokens)

    def _call_anthropic_raw(self, url: str, system: str, user: str,
                            temperature: float, max_tokens: int) -> str:
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }
        if self.is_foundry:
            headers = {
                "x-api-key": self.api_key,
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
            }
        body = {
            "model": self.model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        data = json.dumps(body).encode()
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        with urllib.request.urlopen(req, context=_SSL_CTX, timeout=300) as resp:
            result = json.loads(resp.read().decode())
        # Anthropic response format
        return result.get("content", [{}])[0].get("text", "")

    # ── HTTP helper ─────────────────────────────────────────────

    def _http_post(self, url: str, headers: dict, body: dict,
                   retries: int = 3) -> str:
        data = json.dumps(body).encode()
        for attempt in range(retries):
            try:
                req = urllib.request.Request(url, data=data, headers=headers, method="POST")
                with urllib.request.urlopen(req, context=_SSL_CTX, timeout=300) as resp:
                    result = json.loads(resp.read().decode())
                # OpenAI-compatible response
                choices = result.get("choices", [])
                if choices:
                    return choices[0].get("message", {}).get("content", "")
                return json.dumps(result)
            except urllib.error.HTTPError as e:
                err_body = e.read().decode() if e.fp else ""
                print(f"[LLM] HTTP {e.code} (attempt {attempt+1}): {err_body[:500]}")
                if e.code == 429 or e.code >= 500:
                    time.sleep(2 ** attempt)
                    continue
                raise RuntimeError(f"LLM API error {e.code}: {err_body[:300]}")
            except Exception as e:
                print(f"[LLM] Non-HTTP error (attempt {attempt+1}): {type(e).__name__}: {e}")
                if attempt < retries - 1:
                    time.sleep(2 ** attempt)
                    continue
                raise RuntimeError(f"LLM call failed: {e}")
        raise RuntimeError("LLM call failed after retries")

    # ── JSON extraction helper ──────────────────────────────────

    def extract_json(self, text: str) -> dict | list | None:
        """Try to extract JSON from LLM text output."""
        # Try direct parse
        text = text.strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*\n?", "", text)
            text = re.sub(r"\n?```\s*$", "", text)
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            pass
        # Find first { or [
        for ch, end_ch in [("{", "}"), ("[", "]")]:
            start = text.find(ch)
            if start == -1:
                continue
            depth = 0
            for i in range(start, len(text)):
                if text[i] == ch:
                    depth += 1
                elif text[i] == end_ch:
                    depth -= 1
                    if depth == 0:
                        try:
                            return json.loads(text[start:i + 1])
                        except json.JSONDecodeError:
                            break
        return None
