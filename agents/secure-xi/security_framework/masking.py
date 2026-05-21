from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

_SALT_FILE = Path(__file__).resolve().parents[1] / ".masking_salt"


def _resolve_salt() -> str:
    env_salt = os.getenv("MASKING_SALT", "").strip()
    if env_salt:
        return env_salt
    if _SALT_FILE.exists():
        try:
            return _SALT_FILE.read_text().strip()
        except OSError:
            pass
    generated = os.urandom(16).hex()
    try:
        fd = os.open(str(_SALT_FILE), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as fh:
            fh.write(generated)
    except OSError:
        pass
    return generated


class MaskingEngine:
    EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
    IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
    HOST_RE = re.compile(r"\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b")
    SECRET_RE = re.compile(r"\b(?:AKIA|AIza|ghp_|xoxb-|eyJ[A-Za-z0-9_-]{10,})[A-Za-z0-9._-]*\b")

    KEY_PREFIX_RULES = {
        "application": "APP",
        "app": "APP",
        "name_token": "APP",
        "service": "API",
        "endpoint": "API",
        "repo": "REPO",
        "project": "PRJ",
        "issue": "ISSUE",
        "team": "TEAM",
        "owner": "USR",
        "user": "USR",
        "host": "HOST",
        "env": "ENV",
    }

    def __init__(self, salt: str | None = None) -> None:
        self.salt = salt if salt is not None else _resolve_salt()
        self._token_map: Dict[str, str] = {}
        self._inverse_map: Dict[str, str] = {}
        self._masked_fields: List[str] = []

    def _tokenize(self, raw: str, prefix: str) -> str:
        key = f"{prefix}:{raw}"
        if key in self._token_map:
            return self._token_map[key]
        digest = hashlib.sha256(f"{self.salt}:{raw}".encode("utf-8")).hexdigest()[:8].upper()
        token = f"{prefix}_{digest}"
        self._token_map[key] = token
        self._inverse_map[token] = raw
        return token

    def _detect_prefix(self, key_name: str, default_prefix: str = "META") -> str:
        key_lower = key_name.lower()
        for k, prefix in self.KEY_PREFIX_RULES.items():
            if k in key_lower:
                return prefix
        return default_prefix

    def _mask_text(self, text: str) -> str:
        def email_repl(match: re.Match[str]) -> str:
            return self._tokenize(match.group(0), "USR")

        def ip_repl(match: re.Match[str]) -> str:
            return self._tokenize(match.group(0), "HOST")

        def host_repl(match: re.Match[str]) -> str:
            return self._tokenize(match.group(0), "HOST")

        def secret_repl(match: re.Match[str]) -> str:
            return self._tokenize(match.group(0), "SECRET")

        masked = self.EMAIL_RE.sub(email_repl, text)
        masked = self.IPV4_RE.sub(ip_repl, masked)
        masked = self.SECRET_RE.sub(secret_repl, masked)
        masked = self.HOST_RE.sub(host_repl, masked)
        return masked

    def _mask_value(self, key: str, value: Any, field_path: str) -> Any:
        if isinstance(value, dict):
            out: Dict[str, Any] = {}
            for child_key, child_val in value.items():
                child_path = f"{field_path}.{child_key}" if field_path else child_key
                out[child_key] = self._mask_value(child_key, child_val, child_path)
            return out

        if isinstance(value, list):
            masked_list: List[Any] = []
            for idx, item in enumerate(value):
                child_path = f"{field_path}[{idx}]"
                masked_list.append(self._mask_value(key, item, child_path))
            return masked_list

        if isinstance(value, str):
            masked_text = self._mask_text(value)
            if masked_text != value:
                self._masked_fields.append(field_path)
                return masked_text

            should_tokenize = any(
                term in key.lower()
                for term in [
                    "application",
                    "name_token",
                    "service",
                    "endpoint",
                    "repo",
                    "project",
                    "issue",
                    "team",
                    "owner",
                    "user",
                    "host",
                    "env",
                ]
            )
            if should_tokenize and value:
                token = self._tokenize(value, self._detect_prefix(key))
                self._masked_fields.append(field_path)
                return token

        return value

    def mask_payload(self, payload: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        self._token_map.clear()
        self._inverse_map.clear()
        self._masked_fields.clear()

        masked = self._mask_value("root", payload, "")
        token_count = len(self._inverse_map)
        quality_score = round(min(1.0, 0.35 + (token_count * 0.04)), 2)
        report = {
            "token_count": token_count,
            "masked_fields": sorted(set(filter(None, self._masked_fields))),
            "quality_score": quality_score,
            "token_map_preview": dict(list(self._inverse_map.items())[:20]),
        }
        return masked, report
