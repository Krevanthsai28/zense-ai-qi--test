from __future__ import annotations

import hashlib
import hmac
import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from security_framework.internal_logging import get_logger, log_event

LOGGER = get_logger(__name__)


@dataclass
class ToolManifest:
    tool_id: str
    version: str
    binary_path: str
    capabilities: List[str] = field(default_factory=list)
    allowed_roles: List[str] = field(default_factory=list)
    rate_limit_rpm: int = 30
    sha256_checksum: str = ""
    hmac_signature: str = ""


class ToolRegistry:
    def __init__(self, manifest_path: str | None = None, hmac_key: str | None = None) -> None:
        self._hmac_key = (hmac_key or os.getenv("TOOL_MANIFEST_HMAC_KEY", "")).encode()
        self._tools: Dict[str, ToolManifest] = {}
        if manifest_path is None:
            manifest_path = str(Path(__file__).parent / "tools_manifest.json")
        self._manifest_path = manifest_path
        if Path(manifest_path).exists():
            self._load(manifest_path)

    def _compute_hmac(self, data: str) -> str:
        if not self._hmac_key:
            return ""
        return hmac.new(self._hmac_key, data.encode(), hashlib.sha256).hexdigest()

    def _load(self, path: str) -> None:
        raw = Path(path).read_text(encoding="utf-8")
        manifest_data = json.loads(raw)
        tools = manifest_data.get("tools", [])

        for entry in tools:
            stored_sig = entry.pop("hmac_signature", "")
            if self._hmac_key:
                canonical = json.dumps(entry, sort_keys=True, separators=(",", ":"))
                expected = self._compute_hmac(canonical)
                if not hmac.compare_digest(stored_sig, expected):
                    log_event(LOGGER, "tool_manifest_tampered", tool_id=entry.get("tool_id", ""))
                    raise ValueError(f"HMAC verification failed for tool: {entry.get('tool_id', 'unknown')}")
            entry["hmac_signature"] = stored_sig

            tool = ToolManifest(
                tool_id=entry["tool_id"],
                version=entry.get("version", "0.0.0"),
                binary_path=entry.get("binary_path", ""),
                capabilities=entry.get("capabilities", []),
                allowed_roles=entry.get("allowed_roles", []),
                rate_limit_rpm=entry.get("rate_limit_rpm", 30),
                sha256_checksum=entry.get("sha256_checksum", ""),
                hmac_signature=stored_sig,
            )
            self._tools[tool.tool_id] = tool

        log_event(LOGGER, "tool_registry_loaded", tools=list(self._tools.keys()))

    def get_tool(self, tool_id: str) -> ToolManifest:
        if tool_id not in self._tools:
            raise KeyError(f"Tool not registered: {tool_id}")
        return self._tools[tool_id]

    def list_tools(self) -> List[str]:
        return list(self._tools.keys())

    def validate_binary(self, tool_id: str) -> bool:
        tool = self.get_tool(tool_id)
        if not tool.sha256_checksum or not tool.binary_path:
            return True
        binary = Path(tool.binary_path)
        if not binary.exists():
            log_event(LOGGER, "tool_binary_missing", tool_id=tool_id, path=tool.binary_path)
            return False
        sha256 = hashlib.sha256()
        with binary.open("rb") as fh:
            for chunk in iter(lambda: fh.read(65536), b""):
                sha256.update(chunk)
        actual = sha256.hexdigest()
        if actual != tool.sha256_checksum:
            log_event(
                LOGGER,
                "tool_binary_checksum_mismatch",
                tool_id=tool_id,
                expected=tool.sha256_checksum,
                actual=actual,
            )
            return False
        return True

    @staticmethod
    def sign_manifest(manifest_path: str, hmac_key: str) -> None:
        raw = Path(manifest_path).read_text(encoding="utf-8")
        data = json.loads(raw)
        key = hmac_key.encode()
        for entry in data.get("tools", []):
            entry.pop("hmac_signature", None)
            canonical = json.dumps(entry, sort_keys=True, separators=(",", ":"))
            sig = hmac.new(key, canonical.encode(), hashlib.sha256).hexdigest()
            entry["hmac_signature"] = sig
        Path(manifest_path).write_text(json.dumps(data, indent=2), encoding="utf-8")
