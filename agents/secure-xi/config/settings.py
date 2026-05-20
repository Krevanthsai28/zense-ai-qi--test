"""
config/settings.py
Re-exports Settings from the config package for backwards compatibility.
Import from ``config.settings`` or directly from ``config``.
"""
from config import settings, Settings, LlmSettings, GateSettings, OrchestratorSettings

__all__ = ["settings", "Settings", "LlmSettings", "GateSettings", "OrchestratorSettings"]
