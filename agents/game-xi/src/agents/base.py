"""Base class for all Game-Xi pipeline agents."""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Callable


ProgressCallback = Callable[[str, int, str], None]


class AgentBase(ABC):
    """Base class that all pipeline agents inherit from.

    Parameters
    ----------
    name : str
        Human-readable agent name (e.g. "A0 — Intake").
    progress_cb : ProgressCallback | None
        Optional callback ``(stage_label, percent, detail)`` for SSE progress.
    """

    def __init__(self, name: str, progress_cb: ProgressCallback | None = None):
        self.name = name
        self._progress_cb = progress_cb

    def emit_progress(self, stage: str, percent: int, detail: str = "") -> None:
        if self._progress_cb:
            self._progress_cb(stage, percent, detail)

    @abstractmethod
    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        """Run this agent's logic. Receives the shared pipeline state dict
        and returns updated/new keys to merge into it."""
        ...
