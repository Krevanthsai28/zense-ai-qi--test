"""A0 — Intake Agent: parses all input sources and builds initial state."""
from __future__ import annotations

import json
import uuid
from typing import Any

from src.agents.base import AgentBase


class A0Intake(AgentBase):
    """Parse and normalize all 5 input types into a unified pipeline state."""

    def __init__(self, **kwargs: Any):
        super().__init__("A0 — Intake", **kwargs)

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Parsing input sources…", 5, "Classifying inputs")

        request_data = state.get("request", {})
        input_sources = request_data.get("input_sources", {})

        # Parse each input type
        feature_description = (input_sources.get("feature_description") or "").strip()
        config_file = input_sources.get("config_file") or {}
        metadata_json = input_sources.get("metadata_json") or {}
        screenshots = input_sources.get("screenshots") or []
        runtime_logs = (input_sources.get("runtime_logs") or "").strip()

        # Determine which input types are present
        active_inputs = []
        if feature_description:
            active_inputs.append("feature_description")
        if config_file:
            active_inputs.append("config_file")
        if metadata_json:
            active_inputs.append("metadata_json")
        if screenshots:
            active_inputs.append("screenshots")
        if runtime_logs:
            active_inputs.append("runtime_logs")

        # Extract game info
        game_title = request_data.get("game_title", "Untitled Game")
        platforms = request_data.get("platforms", ["pc"])
        game_genre = request_data.get("game_genre", "")

        # Extract accessibility features from config file
        config_features = self._extract_config_features(config_file)

        # Extract metadata declarations
        metadata_declarations = self._extract_metadata_declarations(metadata_json)

        self.emit_progress("Parsing input sources…", 10,
                           f"{len(active_inputs)} input source(s) detected")

        return {
            "session_id": state.get("session_id", str(uuid.uuid4())),
            "game_title": game_title,
            "platforms": platforms,
            "game_genre": game_genre,
            "active_inputs": active_inputs,
            "feature_description": feature_description,
            "config_file": config_file,
            "config_features": config_features,
            "metadata_json": metadata_json,
            "metadata_declarations": metadata_declarations,
            "screenshots": screenshots,
            "runtime_logs": runtime_logs,
        }

    def _extract_config_features(self, config: dict) -> dict[str, Any]:
        """Extract accessibility-related settings from a game config."""
        if not config:
            return {}

        features: dict[str, Any] = {}
        accessibility = config.get("accessibility", config)

        # Normalize known keys
        key_map = {
            "subtitles": "subtitles_enabled",
            "colorblind_mode": "colorblind_mode",
            "colorblind": "colorblind_mode",
            "text_size": "text_size_option",
            "font_size": "text_size_option",
            "high_contrast": "high_contrast_mode",
            "screen_narration": "screen_narration",
            "tts": "screen_narration",
            "input_remapping": "input_remapping",
            "remap_controls": "input_remapping",
            "toggle_sprint": "toggle_hold_options",
            "toggle_aim": "toggle_hold_options",
            "volume_controls": "separate_volume_controls",
            "mono_audio": "mono_audio",
            "difficulty_options": "difficulty_options",
            "pause_anywhere": "pause_anywhere",
            "save_system": "save_system",
        }

        for key, normalized in key_map.items():
            if key in accessibility:
                features[normalized] = accessibility[key]

        # Pass through any unrecognized keys
        for key, value in accessibility.items():
            norm = key.lower().replace("-", "_").replace(" ", "_")
            if norm not in features and norm not in key_map:
                features[norm] = value

        return features

    def _extract_metadata_declarations(self, metadata: dict) -> dict[str, Any]:
        """Extract ESA/IARC metadata declarations."""
        if not metadata:
            return {}

        declarations: dict[str, Any] = {}
        # IARC metadata has a known schema structure
        for category in ["visual", "audio", "motor", "cognitive"]:
            if category in metadata:
                declarations[category] = metadata[category]

        # Also check top-level feature keys
        for key in ["subtitles", "colorblind", "remapping", "difficulty",
                     "tts", "captions", "mono_audio", "volume_controls"]:
            if key in metadata and key not in declarations:
                declarations[key] = metadata[key]

        return declarations
