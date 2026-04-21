"""A_input — Input Quality Validator: LLM-based garbage detection."""
from __future__ import annotations

import json
import logging
from typing import Any

from src.agents.base import AgentBase
from src.llm.client import LLMClient

log = logging.getLogger("game-xi.a_input_validator")

_SYSTEM_PROMPT = """You are a game accessibility QA analyst.
Your job is to evaluate whether the user's input contains meaningful,
real game accessibility information that can be validly tested against
Xbox Accessibility Guidelines (XAG), Game Accessibility Guidelines (GAG),
or IARC/ESA accessibility metadata standards.

Score the input on a 0–1 confidence scale:
  1.0 = clearly describes a real game's accessibility features
  0.7 = reasonable but missing detail
  0.3 = very vague or barely relevant
  0.0 = garbage, random text, or completely unrelated to games/accessibility

Return JSON:
{
  "confidence": 0.85,
  "quality": "good",
  "reason": "Input describes a real game with subtitle settings, colorblind mode, and input remapping.",
  "detected_features": ["subtitles", "colorblind_mode", "input_remapping"],
  "missing_areas": ["audio accessibility", "cognitive aids"],
  "suggestion": "Consider adding information about audio cues and cognitive accessibility features."
}

quality must be one of: "excellent", "good", "fair", "poor", "garbage"
"""


class AInputValidator(AgentBase):
    """Validate input quality using LLM before the pipeline proceeds."""

    def __init__(self, llm_client: LLMClient | None = None, **kwargs: Any):
        super().__init__("A_input — Input Validator", **kwargs)
        self._llm = llm_client

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Validating input quality…", 8, "AI is reviewing your input")

        # Build a summary of all provided inputs
        feature_desc = state.get("feature_description", "")
        config_features = state.get("config_features", {})
        metadata_declarations = state.get("metadata_declarations", {})
        game_title = state.get("game_title", "")
        game_genre = state.get("game_genre", "")
        active_inputs = state.get("active_inputs", [])

        input_summary_parts = [f"Game title: {game_title}"]
        if game_genre:
            input_summary_parts.append(f"Genre: {game_genre}")
        if feature_desc:
            input_summary_parts.append(f"Feature description:\n{feature_desc[:2000]}")
        if config_features:
            input_summary_parts.append(
                f"Config features:\n{json.dumps(config_features, indent=2)[:1500]}"
            )
        if metadata_declarations:
            input_summary_parts.append(
                f"ESA metadata:\n{json.dumps(metadata_declarations, indent=2)[:1500]}"
            )
        input_summary_parts.append(f"Active input types: {', '.join(active_inputs) or 'none'}")

        user_prompt = "\n\n".join(input_summary_parts)

        if not self._llm or not self._llm.is_configured():
            log.warning("No LLM configured — skipping input validation")
            return {
                "input_confidence": 1.0,
                "input_quality": "unknown",
                "input_quality_reason": "LLM not available for input validation",
            }

        try:
            result = self._llm.chat_json(_SYSTEM_PROMPT, user_prompt)
            confidence = float(result.get("confidence", 0.5))
            quality = result.get("quality", "unknown")
            reason = result.get("reason", "")

            log.info(
                "Input validation: confidence=%.2f quality=%s reason=%s",
                confidence, quality, reason[:100],
            )

            self.emit_progress(
                "Validating input quality…", 12,
                f"Input quality: {quality} (confidence: {confidence:.0%})"
            )

            return {
                "input_confidence": confidence,
                "input_quality": quality,
                "input_quality_reason": reason,
                "detected_features": result.get("detected_features", []),
                "missing_areas": result.get("missing_areas", []),
                "input_suggestion": result.get("suggestion", ""),
            }

        except Exception as exc:
            log.error("Input validation LLM call failed: %s", exc)
            # On LLM failure for validation, let the pipeline continue
            # but with a warning — the main agents will fail if AI_REQUIRED
            return {
                "input_confidence": 0.5,
                "input_quality": "unknown",
                "input_quality_reason": f"Validation LLM call failed: {exc}",
            }
