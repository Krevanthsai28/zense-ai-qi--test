"""A5 — Remediation Engine

Generates actionable fix recommendations: quick wins, sprint focus,
medium-term improvements, and a priority matrix based on the analysis.
"""
from __future__ import annotations

from backend.llm_client import LLMClient


SYSTEM_PROMPT = """You are a Senior QA Engineering Lead. Given defect analysis data,
generate specific, actionable remediation recommendations prioritised by impact and effort.
Each recommendation must include: what to do, why, expected impact, and effort estimate."""

USER_PROMPT_TEMPLATE = """Based on the following defect analysis, generate detailed remediation recommendations.

## Execution Summary
- Total: {total}, Passed: {passed}, Failed: {failed}, Pass Rate: {pass_rate}%

## Top Failure Clusters
{top_clusters}

## Systemic Weaknesses
{systemic_weaknesses}

## Module Hotspots
{module_hotspots}

Generate recommendations in these EXACT sections:

### QUICK WINS (0–2 days, immediate impact)
For each: [Action] — [Why] — [Expected Impact] — [Effort: hours/days]

### SPRINT FOCUS (1–2 sprints)
For each: [Action] — [Why] — [Expected Impact] — [Effort: story points]

### MEDIUM TERM (1–3 months)
For each: [Action] — [Why] — [Expected Impact] — [Effort: sprints]

### PRIORITY MATRIX
🚨 CRITICAL (immediate action required):
- <item>
⚠️ HIGH (this sprint):
- <item>
📋 MEDIUM (next sprint):
- <item>
📌 ONGOING (continuous improvement):
- <item>"""


class A5RemediationEngine:
    """Generates prioritised remediation recommendations."""

    def execute(self, summary: dict, clusters: list[dict],
                pattern_data: dict, module_hotspots: list[dict],
                llm_config: dict) -> dict:
        """
        Returns:
            {quick_wins, sprint_focus, medium_term, priority_matrix, raw_remediation}
        """
        top_clusters = "\n".join(
            f"- [{c['severity']}] {c['name']}: {c['root_cause']} ({c['affected_count']} tests)"
            for c in sorted(clusters, key=lambda x: -x["affected_count"])[:10]
        )
        systemic = "\n".join(
            f"- {w}" for w in pattern_data.get("systemic_weaknesses", [])
        )
        mods = "\n".join(
            f"- {h['module']}: {h['failure_count']} failures"
            for h in module_hotspots[:10]
        )

        client = LLMClient(llm_config)
        user_prompt = USER_PROMPT_TEMPLATE.format(
            total=summary.get("total", 0),
            passed=summary.get("passed", 0),
            failed=summary.get("failed", 0),
            pass_rate=summary.get("pass_rate", 0),
            top_clusters=top_clusters or "None",
            systemic_weaknesses=systemic or "None identified",
            module_hotspots=mods or "None identified",
        )

        raw = client.generate(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=llm_config.get("temperature", 0.3),
            max_tokens=8192,
        )

        # Parse sections
        import re

        def extract_section(text: str, header: str) -> list[str]:
            items = []
            m = re.search(rf"###?\s*{re.escape(header)}", text, re.IGNORECASE)
            if not m:
                return items
            rest = text[m.end():]
            for line in rest.split("\n"):
                line = line.strip()
                if line.startswith("###") and items:
                    break
                if line.startswith("- ") or line.startswith("* "):
                    items.append(line[2:].strip())
            return items

        def extract_priority(text: str, emoji_header: str) -> list[str]:
            items = []
            m = re.search(rf"{re.escape(emoji_header)}", text)
            if not m:
                return items
            rest = text[m.end():]
            for line in rest.split("\n"):
                line = line.strip()
                if line.startswith(("🚨", "⚠️", "📋", "📌")) and items:
                    break
                if line.startswith("- ") or line.startswith("* "):
                    items.append(line[2:].strip())
            return items

        return {
            "quick_wins": extract_section(raw, "QUICK WINS"),
            "sprint_focus": extract_section(raw, "SPRINT FOCUS"),
            "medium_term": extract_section(raw, "MEDIUM TERM"),
            "priority_matrix": {
                "critical": extract_priority(raw, "🚨 CRITICAL"),
                "high": extract_priority(raw, "⚠️ HIGH"),
                "medium": extract_priority(raw, "📋 MEDIUM"),
                "ongoing": extract_priority(raw, "📌 ONGOING"),
            },
            "raw_remediation": raw,
        }
