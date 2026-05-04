"""A3 — Root Cause Analyzer

Parses the raw LLM analysis into structured data: summary, categories, clusters.
Uses regex-based parsing with LLM fallback for JSON conversion.
"""
from __future__ import annotations

import json
import re
from backend.llm_client import LLMClient


# ── Text cleaners (defensive — enforce terse output even if LLM ignored prompt) ──

_MD_BOLD = re.compile(r"\*\*(.+?)\*\*")
_MD_ITALIC = re.compile(r"(?<!\w)\*(.+?)\*(?!\w)")
_INLINE_ENUM = re.compile(r"\s*\((\d+)\)\s+")
_REPEATED_LABELS = re.compile(
    r"\s*(?:—\s*)?(?:\*\*)?(?:Why|Expected Impact|Effort|Impact|Rationale)(?:\*\*)?\s*:\s*",
    re.IGNORECASE,
)


def _strip_markdown_emphasis(text: str) -> str:
    if not text:
        return text
    text = _MD_BOLD.sub(r"\1", text)
    text = _MD_ITALIC.sub(r"\1", text)
    return text


def _strip_bracketed(text: str) -> str:
    """Strip surrounding [brackets] from a category label."""
    if not text:
        return text
    return re.sub(r"^\s*\[(.+?)\]\s*$", r"\1", text.strip())


def _first_sentence(text: str, max_chars: int) -> str:
    """Return the first complete sentence, or text trimmed to max_chars at a word boundary."""
    if not text or len(text) <= max_chars:
        return text
    # Try sentence boundary first
    m = re.search(r"[.!?](?:\s|$)", text[: max_chars + 80])
    if m and m.end() <= max_chars + 80:
        return text[: m.end()].strip()
    # Fallback: word boundary
    cut = text[:max_chars].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"


def _clean_text(text: str, max_chars: int = 280) -> str:
    """Normalise LLM-generated prose into terse, plain text.

    - Strips markdown emphasis (** **, * *)
    - Strips repeated rhetorical labels ("Why:", "Expected Impact:", "Effort:")
    - Removes leading dash/asterisk bullet markers
    - Replaces semicolon-joined run-on sentences with periods
    - Removes inline (1)(2)(3) enumeration markers
    - Trims to first sentence (or word boundary) when over max_chars
    """
    if not text:
        return text
    s = str(text).strip()
    # Drop leading bullet markers
    s = re.sub(r"^\s*[-*•]\s+", "", s)
    s = _strip_markdown_emphasis(s)
    s = _REPEATED_LABELS.sub(" ", s)
    s = _INLINE_ENUM.sub(" ", s)
    # Convert " — " separators followed by labels to periods
    s = re.sub(r"\s+—\s+", " — ", s)
    # Replace semicolons that join sentences with periods
    s = re.sub(r"\s*;\s+", ". ", s)
    # Collapse repeated whitespace
    s = re.sub(r"\s{2,}", " ", s).strip()
    # Trim trailing fragments like "—" or "."
    s = re.sub(r"[\s—–\-]+$", "", s).strip()
    return _first_sentence(s, max_chars)


def _clean_category(value: str) -> str:
    if not value:
        return "Other"
    return _strip_markdown_emphasis(_strip_bracketed(value)).strip() or "Other"


def _parse_summary(text: str) -> dict:
    """Extract execution summary numbers from section A."""
    summary = {"total": 0, "passed": 0, "failed": 0, "blocked": 0, "pass_rate": 0.0, "observation": ""}
    patterns = {
        "total": r"Total\s*(?:Test\s*Cases?)?\s*:\s*(\d+)",
        "passed": r"Passed\s*:\s*(\d+)",
        "failed": r"Failed\s*:\s*(\d+)",
        "blocked": r"(?:Blocked|Skipped|Other)\s*:\s*(\d+)",
    }
    for key, pattern in patterns.items():
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            summary[key] = int(m.group(1))
    if summary["total"] > 0:
        summary["pass_rate"] = round(summary["passed"] / summary["total"] * 100, 1)
    # Extract observation narrative from section A (between summary header and section A1/B)
    summary["observation"] = _parse_observation(text)
    return summary


def _parse_observation(text: str) -> str:
    """Extract the narrative observation text from the execution summary section."""
    # Find section A header
    m = re.search(r"##\s*A\)?\s*(?:EXECUTION SUMMARY|Executive Summary)", text, re.IGNORECASE)
    if not m:
        # Fallback: grab text between first ## and first table/cluster
        m = re.search(r"^##\s", text, re.MULTILINE)
    if not m:
        return ""
    rest = text[m.end():]
    # Find the end: next major section (A1, B, or first table row)
    end_m = re.search(r"(?:^##\s*(?:A1|B)\b|^---CLUSTER|^\|\s*Category)", rest, re.MULTILINE | re.IGNORECASE)
    section = rest[:end_m.start()] if end_m else rest[:2000]
    # Clean up: extract meaningful lines (skip table rows, pure numbers)
    lines = []
    for line in section.split("\n"):
        stripped = line.strip()
        if not stripped:
            continue
        # Skip table rows and pure stat lines already parsed
        if stripped.startswith("|") or stripped.startswith("---"):
            continue
        if re.match(r"^[-*]\s*(Total|Passed|Failed|Blocked|Skipped)\s*", stripped, re.IGNORECASE):
            continue
        if re.match(r"^(?:[-*]\s*)?verification\s*:", stripped, re.IGNORECASE):
            continue
        if re.match(r"^(?:[-*]\s*)?[\d\s+%=().-]+(?:✅|✓)?\s*$", stripped):
            continue
        if re.match(r"^(?:[-*]\s*)?\d+\s*\+\s*\d+(?:\s*\+\s*\d+)*\s*=\s*\d+\s*(?:✅|✓)?\s*$", stripped):
            continue
        # Keep narrative text
        if len(stripped) > 20:
            lines.append(stripped)
    return " ".join(lines).strip()[:2000]


def _parse_categories(text: str) -> list[dict]:
    """Extract issue categorization table from section A1."""
    categories = []
    # Match table rows: | Category | Count | Percentage | Description |
    pattern = r"\|\s*(Script Issue|Application Bug|Data Issue|Environment Issue|Other)\s*\|\s*(\d+)\s*\|\s*([\d.]+)%?\s*\|\s*([^|]+)\|"
    for m in re.finditer(pattern, text, re.IGNORECASE):
        categories.append({
            "category": _clean_category(m.group(1)),
            "count": int(m.group(2)),
            "percentage": float(m.group(3)),
            "description": _clean_text(m.group(4), max_chars=160),
        })
    return categories


def _parse_clusters(text: str) -> list[dict]:
    """Extract failure clusters from CLUSTER START/END markers."""
    clusters = []
    blocks = re.findall(
        r"---CLUSTER START---\s*\n(.*?)---CLUSTER END---",
        text, re.DOTALL
    )
    for block in blocks:
        cluster: dict = {
            "name": "",
            "root_cause": "",
            "category": "Other",
            "severity": "Medium",
            "affected_count": 0,
            "affected_test_cases": [],
            "recommended_fix": "",
        }
        for line in block.split("\n"):
            line = line.strip()
            if line.startswith("CLUSTER:"):
                cluster["name"] = _clean_text(line.split(":", 1)[1], max_chars=140)
            elif line.startswith("ROOT CAUSE:"):
                cluster["root_cause"] = _clean_text(line.split(":", 1)[1], max_chars=240)
            elif line.startswith("CATEGORY:"):
                cluster["category"] = _clean_category(line.split(":", 1)[1])
            elif line.startswith("SEVERITY:"):
                cluster["severity"] = _strip_markdown_emphasis(line.split(":", 1)[1]).strip() or "Medium"
            elif line.startswith("AFFECTED COUNT:"):
                try:
                    cluster["affected_count"] = int(re.search(r"\d+", line).group())
                except Exception:
                    pass
            elif line.startswith("RECOMMENDED FIX:"):
                cluster["recommended_fix"] = _clean_text(line.split(":", 1)[1], max_chars=240)
            elif line.startswith("- ") and cluster["name"]:
                # Test case line — may include error info after " — ", " : ", or " | "
                tc_raw = line[2:].strip()
                if tc_raw and tc_raw.lower() not in ("none", "n/a"):
                    tc_obj = _parse_test_case_line(tc_raw)
                    cluster["affected_test_cases"].append(tc_obj)

        if cluster["name"]:
            if not cluster["affected_count"]:
                cluster["affected_count"] = len(cluster["affected_test_cases"])
            # Flag clusters the LLM couldn't confidently categorize
            cluster["needs_review"] = _needs_category_review(cluster)
            clusters.append(cluster)

    return clusters


_KNOWN_CATEGORIES = {
    "application bug", "script issue", "data issue", "environment issue",
    "api / integration issue", "api/integration issue",
    "ui / frontend issue", "ui/frontend issue",
    "data / validation issue", "data/validation issue",
    "security / auth issue", "security/auth issue",
    "performance / timeout", "performance/timeout",
    "environment / config issue", "environment/config issue",
    "network / connectivity", "network/connectivity",
}


def _needs_category_review(cluster: dict) -> bool:
    """Return True if the LLM couldn't map this to a specific bug type."""
    cat = cluster.get("category", "").strip().lower()
    if not cat or cat == "other" or cat == "uncategorized":
        return True
    if cat not in _KNOWN_CATEGORIES:
        # Check partial matches (e.g. "Application Bug - Login" still matches)
        for known in _KNOWN_CATEGORIES:
            if known in cat or cat.startswith(known.split("/")[0].strip()):
                return False
        return True
    return False


def _parse_test_case_line(line: str) -> dict:
    """Parse a test case line into {name, status, error, scenario}.

    Handles formats like:
      - TC_001 — Login page timeout error
      - TC_001: ElementNotFoundException on LoginButton
      - TC_001 | Failed | NullPointerException at line 42
      - TC_001 (Failed) - Connection refused
      - TC_001
    """
    tc: dict = {"name": line, "status": "Failed", "error": "", "scenario": ""}

    # Try splitting by common delimiters
    for sep in (" — ", " - ", " : ", " | "):
        if sep in line:
            parts = line.split(sep, 1)
            tc["name"] = parts[0].strip()
            tc["error"] = parts[1].strip()
            break

    # Handle "(Failed)" or "(Error)" annotation in name
    m = re.match(r"^(.+?)\s*\((Failed|Error|Blocked|Skipped)\)\s*[-:]?\s*(.*)", tc["name"], re.IGNORECASE)
    if m:
        tc["name"] = m.group(1).strip()
        tc["status"] = m.group(2).strip()
        if m.group(3):
            tc["error"] = m.group(3).strip() or tc["error"]

    # Normalise — keep names compact and errors short and human-readable
    tc["name"] = _strip_markdown_emphasis(tc["name"]).strip()
    tc["error"] = _clean_text(tc["error"], max_chars=180)
    return tc


def _compute_cluster_percentages(clusters: list[dict], summary: dict) -> None:
    """Add percent_of_failures and percent_of_total to each cluster in-place."""
    total = summary.get("total", 0) or 1
    failed = summary.get("failed", 0) or 1
    for c in clusters:
        count = c.get("affected_count", 0)
        c["percent_of_failures"] = round(count / failed * 100, 1)
        c["percent_of_total"] = round(count / total * 100, 1)


def _parse_error_patterns(text: str) -> list[dict]:
    """Extract common error checkpoints from section C."""
    patterns = []
    # Table rows: | Pattern | Occurrences | Impact |
    for m in re.finditer(r"\|\s*([^|]{3,})\|\s*(\d+)\s*\|\s*([^|]+)\|", text):
        pat = m.group(1).strip()
        if pat.lower() in ("pattern", "---", "error pattern"):
            continue
        patterns.append({
            "pattern": pat,
            "occurrences": int(m.group(2)),
            "impact": m.group(3).strip(),
        })
    return patterns


def _parse_section(text: str, header_pattern: str, max_chars: int = 220) -> list[str]:
    """Extract bullet points under a markdown section header — cleaned and trimmed."""
    items = []
    m = re.search(header_pattern, text, re.IGNORECASE)
    if not m:
        return items
    rest = text[m.end():]
    for line in rest.split("\n"):
        line = line.strip()
        if line.startswith("## ") or line.startswith("### ") and items:
            break
        if line.startswith("- "):
            cleaned = _clean_text(line[2:], max_chars=max_chars)
            if cleaned:
                items.append(cleaned)
    return items


def _parse_takeaways(text: str) -> dict:
    """Extract key takeaways from section D."""
    return {
        "primary_failure_modes": _parse_section(text, r"###?\s*Primary Failure Modes"),
        "systemic_analysis": _parse_section(text, r"###?\s*Systemic Analysis"),
        "quality_risk_hotspots": _parse_section(text, r"###?\s*Quality Risk Hotspots"),
    }


def _parse_recommendations(text: str) -> dict:
    """Extract recommendations from section E."""
    return {
        "quick_wins": _parse_section(text, r"###?\s*Quick Wins"),
        "sprint_focus": _parse_section(text, r"###?\s*Sprint Focus"),
        "medium_term": _parse_section(text, r"###?\s*Medium Term"),
    }


def _parse_priority_matrix(text: str) -> dict:
    """Extract priority matrix from section G."""
    return {
        "critical": _parse_section(text, r"###?\s*🚨\s*CRITICAL"),
        "high": _parse_section(text, r"###?\s*⚠️\s*HIGH"),
        "medium": _parse_section(text, r"###?\s*📋\s*MEDIUM"),
        "ongoing": _parse_section(text, r"###?\s*📌\s*ONGOING"),
    }


def _parse_module_hotspots(clusters: list[dict]) -> list[dict]:
    """Derive module hotspots from cluster data."""
    module_map: dict[str, int] = {}
    for c in clusters:
        # Use the cluster name as a proxy for module
        module = c["name"].split(" - ")[0] if " - " in c["name"] else c["name"]
        module_map[module] = module_map.get(module, 0) + c["affected_count"]
    return [{"module": m, "failure_count": cnt}
            for m, cnt in sorted(module_map.items(), key=lambda x: -x[1])]


class A3RootCauseAnalyzer:
    """Parses raw analysis markdown into structured data."""

    def execute(self, raw_analysis: str, llm_config: dict) -> dict:
        """
        Returns:
            {summary, categories, clusters, error_patterns, module_hotspots,
             takeaways, recommendations, priority_matrix}
        """
        summary = _parse_summary(raw_analysis)
        categories = _parse_categories(raw_analysis)
        clusters = _parse_clusters(raw_analysis)
        error_patterns = _parse_error_patterns(raw_analysis)
        module_hotspots = _parse_module_hotspots(clusters)
        takeaways = _parse_takeaways(raw_analysis)
        recommendations = _parse_recommendations(raw_analysis)
        priority_matrix = _parse_priority_matrix(raw_analysis)

        # If regex parsing missed clusters, try LLM-based JSON extraction
        if not clusters and len(raw_analysis) > 500:
            print("[A3] Regex parsing found no clusters, attempting LLM JSON extraction...")
            try:
                client = LLMClient(llm_config)
                json_prompt = (
                    "Convert the following defect analysis into a JSON object with these keys:\n"
                    '- "clusters": array of {name, root_cause, category, severity, affected_count, affected_test_cases: string[], recommended_fix}\n'
                    '- "summary": {total, passed, failed, blocked, pass_rate}\n'
                    '- "categories": array of {category, count, percentage, description}\n\n'
                    f"Analysis:\n{raw_analysis[:12000]}"
                )
                resp = client.generate(
                    system_prompt="You extract structured JSON from markdown analysis reports. Return ONLY valid JSON.",
                    user_prompt=json_prompt,
                    json_mode=True,
                    temperature=0.1,
                )
                parsed = client.extract_json(resp)
                if parsed and isinstance(parsed, dict):
                    clusters = parsed.get("clusters", clusters)
                    if parsed.get("summary"):
                        summary = {**summary, **parsed["summary"]}
                    if parsed.get("categories"):
                        categories = parsed["categories"]
            except Exception as e:
                print(f"[A3] LLM JSON extraction failed: {e}")

        # Compute cluster percentages
        _compute_cluster_percentages(clusters, summary)

        return {
            "summary": summary,
            "categories": categories,
            "clusters": clusters,
            "error_patterns": error_patterns,
            "module_hotspots": module_hotspots,
            "takeaways": takeaways,
            "recommendations": recommendations,
            "priority_matrix": priority_matrix,
        }
