"""
Figma Comment Writeback Service.

Feature 9 (Tier 3): After a comparison run completes, auto-post results back into
Figma as comments pinned to the specific frames/components that have deviations.
Designers see feedback inside their own tool.

Uses Figma REST API POST /v1/files/{file_key}/comments
"""
import json
import logging
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

FIGMA_API = "https://api.figma.com"


async def post_results_to_figma(
    file_key: str,
    node_id: str,
    token: str,
    analysis: dict,
    run_id: str,
    report_url: Optional[str] = None,
) -> dict:
    """
    Post analysis results as Figma comments on the specified node.
    Returns {success, commentIds, error}.
    """
    if not token or not file_key or not node_id:
        return {"success": False, "commentIds": [], "error": "Missing credentials"}

    comments_to_post = _build_comments(analysis, run_id, report_url)
    if not comments_to_post:
        return {"success": True, "commentIds": [], "error": None, "message": "No deviations to report"}

    comment_ids = []
    errors = []

    for comment in comments_to_post:
        try:
            comment_id = await _post_comment(file_key, node_id, token, comment)
            if comment_id:
                comment_ids.append(comment_id)
        except Exception as exc:
            errors.append(str(exc))
            logger.warning("Failed to post Figma comment: %s", exc)

    return {
        "success": len(comment_ids) > 0,
        "commentIds": comment_ids,
        "totalPosted": len(comment_ids),
        "totalFailed": len(errors),
        "error": "; ".join(errors) if errors else None,
    }


def _build_comments(analysis: dict, run_id: str, report_url: Optional[str]) -> list[str]:
    """Build comment strings from analysis results."""
    comments = []

    # Summary comment
    narration = analysis.get("narration")
    compliance = analysis.get("compliance")

    summary_parts = [f"🔍 Design QA Report (Run: {run_id[:20]}...)"]

    if compliance:
        score = compliance.get("overallScore", "—")
        grade = compliance.get("grade", "—")
        summary_parts.append(f"📊 Compliance Score: {score}/100 (Grade: {grade})")

    if narration:
        fidelity = narration.get("overallFidelity", "—")
        deviation_count = narration.get("deviationCount", 0)
        summary_parts.append(f"🎯 Visual Fidelity: {fidelity}%")
        summary_parts.append(f"⚠️ Deviations Found: {deviation_count}")

    accessibility = analysis.get("accessibility")
    if accessibility:
        a11y_score = accessibility.get("overallScore", "—")
        a11y_level = accessibility.get("level", "—")
        summary_parts.append(f"♿ Accessibility: {a11y_score}/100 ({a11y_level})")

    if report_url:
        summary_parts.append(f"\n📋 Full Report: {report_url}")

    comments.append("\n".join(summary_parts))

    # Deviation details (top 5)
    if narration and narration.get("deviations"):
        deviations = narration["deviations"][:5]
        deviation_lines = ["📝 Top Deviations:"]
        for d in deviations:
            severity_icon = {"high": "🔴", "medium": "🟡", "low": "🟢"}.get(d.get("severity", ""), "⚪")
            deviation_lines.append(
                f"{severity_icon} {d.get('element', 'Unknown')}: {d.get('description', '')}"
            )
        comments.append("\n".join(deviation_lines))

    # Accessibility issues (top 3)
    if accessibility and accessibility.get("issues"):
        issues = accessibility["issues"][:3]
        a11y_lines = ["♿ Accessibility Issues:"]
        for issue in issues:
            sev_icon = {"critical": "🔴", "major": "🟠", "minor": "🟡"}.get(issue.get("severity", ""), "⚪")
            a11y_lines.append(
                f"{sev_icon} [{issue.get('criterion', '')}] {issue.get('description', '')}"
            )
        comments.append("\n".join(a11y_lines))

    return comments


async def _post_comment(
    file_key: str,
    node_id: str,
    token: str,
    message: str,
) -> Optional[str]:
    """Post a single comment to a Figma file node."""
    url = f"{FIGMA_API}/v1/files/{file_key}/comments"

    # Figma expects node_id in format "X:Y" for the comment to be pinned
    normalized_node = node_id.replace("%3A", ":").replace("-", ":")

    payload = {
        "message": message,
        "client_meta": {
            "node_id": normalized_node,
            "node_offset": {"x": 0, "y": 0},
        },
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            url,
            json=payload,
            headers={
                "X-Figma-Token": token,
                "Content-Type": "application/json",
            },
        )

    if resp.status_code in (200, 201):
        data = resp.json()
        return data.get("id")
    elif resp.status_code in (401, 403):
        raise PermissionError("Figma token does not have comment write permissions")
    else:
        raise Exception(f"Figma API error {resp.status_code}: {resp.text[:200]}")


async def delete_previous_comments(
    file_key: str,
    token: str,
    comment_ids: list[str],
) -> int:
    """Delete previously posted comments (cleanup before re-posting)."""
    deleted = 0
    for comment_id in comment_ids:
        try:
            url = f"{FIGMA_API}/v1/files/{file_key}/comments/{comment_id}"
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.delete(url, headers={"X-Figma-Token": token})
                if resp.status_code in (200, 204):
                    deleted += 1
        except Exception as exc:
            logger.warning("Failed to delete comment %s: %s", comment_id, exc)
    return deleted
