"""A4 — Pattern Detector Agent

Analyses clusters and execution data to find recurring error patterns,
systemic issues, and module-level risk hotspots.  Enriches the A3 output
with deeper pattern analysis using LLM when available.
"""
from __future__ import annotations

from backend.llm_client import LLMClient


SYSTEM_PROMPT = """You are an expert QA analytics agent. Given failure clusters and execution data,
identify deeper patterns: recurring error signatures, systemic weaknesses,
module-level correlations, and environmental factors.
Return your findings as structured analysis."""

USER_PROMPT_TEMPLATE = """Given the following failure analysis data, identify deeper patterns and systemic issues.

## Cluster Summary
{cluster_summary}

## Error Patterns Found
{error_patterns}

## Module Hotspots
{module_hotspots}

Provide:
1. RECURRING ERROR SIGNATURES — patterns that appear across multiple clusters
2. SYSTEMIC WEAKNESSES — infrastructure, process, or architecture issues causing multiple failures
3. MODULE CORRELATION MATRIX — which modules have correlated failures
4. ENVIRONMENTAL FACTORS — config, timing, or infrastructure contributing factors
5. RISK HEAT MAP — severity × frequency ranking of all patterns

Format each section with markdown headers and bullet points."""


class A4PatternDetector:
    """Enriches cluster data with deeper pattern analysis."""

    def execute(self, clusters: list[dict], error_patterns: list[dict],
                module_hotspots: list[dict], llm_config: dict) -> dict:
        """
        Returns:
            {recurring_signatures, systemic_weaknesses, module_correlations,
             environmental_factors, risk_heat_map, enriched_analysis}
        """
        # Build summaries for the prompt
        cluster_summary = "\n".join(
            f"- {c['name']} (severity={c['severity']}, affected={c['affected_count']}, "
            f"category={c['category']}): {c['root_cause']}"
            for c in clusters
        )
        err_summary = "\n".join(
            f"- {p['pattern']} — {p['occurrences']} occurrences ({p['impact']})"
            for p in error_patterns
        )
        mod_summary = "\n".join(
            f"- {h['module']}: {h['failure_count']} failures"
            for h in module_hotspots
        )

        if not clusters:
            return {
                "recurring_signatures": [],
                "systemic_weaknesses": [],
                "module_correlations": [],
                "environmental_factors": [],
                "risk_heat_map": [],
                "enriched_analysis": "No clusters to analyze.",
            }

        client = LLMClient(llm_config)
        user_prompt = USER_PROMPT_TEMPLATE.format(
            cluster_summary=cluster_summary or "None identified",
            error_patterns=err_summary or "None identified",
            module_hotspots=mod_summary or "None identified",
        )

        enriched = client.generate(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=llm_config.get("temperature", 0.3),
            max_tokens=8192,
        )

        # Derive structured data from enriched analysis
        import re

        def extract_items(text: str, header: str) -> list[str]:
            items = []
            pattern = re.compile(rf"#+\s*\d*\.?\s*{re.escape(header)}", re.IGNORECASE)
            m = pattern.search(text)
            if not m:
                return items
            rest = text[m.end():]
            for line in rest.split("\n"):
                line = line.strip()
                if line.startswith("#") and items:
                    break
                if line.startswith("- ") or line.startswith("* "):
                    items.append(line[2:].strip())
            return items

        return {
            "recurring_signatures": extract_items(enriched, "RECURRING ERROR SIGNATURES"),
            "systemic_weaknesses": extract_items(enriched, "SYSTEMIC WEAKNESSES"),
            "module_correlations": extract_items(enriched, "MODULE CORRELATION"),
            "environmental_factors": extract_items(enriched, "ENVIRONMENTAL FACTORS"),
            "risk_heat_map": extract_items(enriched, "RISK HEAT MAP"),
            "enriched_analysis": enriched,
        }
