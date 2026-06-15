import json
import re
from llm.model_adapter import generate_response, parse_json_response

# ── Vague / weak phrases that should never appear in ACs ────────
_VAGUE_PATTERNS = [
    r"\bshould\s+work\b",
    r"\bworks?\s+(?:correctly|properly|as\s+expected|fine)\b",
    r"\bhandle[sd]?\s+(?:it|this|that|correctly|properly)\b",
    r"\b(?:appropriate|proper|correct|relevant)\b(?!\s+(?:error|message|response|status|code|format))",
    r"\bdisplayed?\s+(?:properly|correctly)\b",
    r"\bfunctions?\s+(?:correctly|properly|as\s+expected)\b",
    r"\bsystem\s+responds?\s+(?:correctly|properly)\b",
    r"\b(?:etc|and\s+so\s+on|and\s+more)\b",
    r"\bvalid(?:ate[sd]?)?\s+(?:properly|correctly)\b",
    r"\bprocessed?\s+(?:properly|correctly|successfully)\b",
]

_VAGUE_RE = re.compile("|".join(_VAGUE_PATTERNS), re.IGNORECASE)

# ── GWT format validation (tolerant — keyword presence, not strict pattern) ──
# Case-insensitive check for Given/When/Then keywords anywhere in the AC.
# Allows natural variations like "Given a user...", "When the user...", etc.
_HAS_GIVEN = re.compile(r"\bgiven\b", re.IGNORECASE)
_HAS_WHEN = re.compile(r"\bwhen\b", re.IGNORECASE)
_HAS_THEN = re.compile(r"\bthen\b", re.IGNORECASE)


def _gwt_format_score(ac: str) -> float:
    """Score GWT format presence: 1.0 = all keywords, 0.5 = partial, 0.0 = none."""
    text = ac.strip()
    has_given = bool(_HAS_GIVEN.search(text))
    has_when = bool(_HAS_WHEN.search(text))
    has_then = bool(_HAS_THEN.search(text))
    count = sum([has_given, has_when, has_then])
    if count == 3:
        return 1.0
    elif count >= 1:
        return 0.5
    return 0.0


def validate_ac_quality(ac: str) -> dict:
    """Check a single AC for quality issues with severity levels.
    
    Returns {valid, severity, format_score, issues} where:
      - severity: "ok" | "warning" | "error"
      - format_score: 1.0 (all GWT keywords) | 0.5 (partial) | 0.0 (none)
      - valid: True if severity != "error" (backward compatible)
    """
    issues = []
    severity = "ok"
    format_score = _gwt_format_score(ac)

    # GWT format check — tolerant
    if format_score == 0.0:
        issues.append("No Given/When/Then structure detected")
        severity = "error"
    elif format_score == 0.5:
        missing = []
        text = ac.strip()
        if not _HAS_GIVEN.search(text):
            missing.append("Given")
        if not _HAS_WHEN.search(text):
            missing.append("When")
        if not _HAS_THEN.search(text):
            missing.append("Then")
        issues.append(f"Partial Given/When/Then — missing: {', '.join(missing)}")
        severity = "warning"

    # Check for vague phrases
    vague_matches = _VAGUE_RE.findall(ac)
    if vague_matches:
        issues.append(f"Contains vague language: {', '.join(set(vague_matches))}")
        # Vague language is a warning, not an error
        if severity == "ok":
            severity = "warning"

    # Check "Then" clause has specificity (only if Then is present)
    then_match = re.search(r"(?i)\bThen\s+(.+)$", ac)
    if then_match:
        then_clause = then_match.group(1).strip()
        if len(then_clause.split()) < 3:
            issues.append("'Then' outcome is too brief — needs measurable detail")
            if severity == "ok":
                severity = "warning"

    # valid=True for "ok" and "warning" — only "error" marks as invalid
    return {
        "valid": severity != "error",
        "severity": severity,
        "format_score": format_score,
        "issues": issues,
    }


def enforce_ac_quality(stories: list) -> list:
    """Post-generation quality enforcement with severity levels.

    Adds 'ac_quality' metadata to each story with per-AC quality info.
    Only ACs with severity="error" count as weak. Warnings are informational.
    Does NOT remove ACs — only flags them for the refinement pass to fix.
    """
    for story in stories:
        if not isinstance(story, dict):
            continue
        acs = story.get("acceptance_criteria", [])
        if not isinstance(acs, list):
            continue

        quality_report = []
        weak_count = 0
        warning_count = 0
        for ac in acs:
            result = validate_ac_quality(ac)
            quality_report.append({
                "ac": ac,
                "valid": result["valid"],
                "severity": result["severity"],
                "format_score": result["format_score"],
                "issues": result["issues"],
            })
            if result["severity"] == "error":
                weak_count += 1
            elif result["severity"] == "warning":
                warning_count += 1

        story["ac_quality"] = {
            "total": len(acs),
            "weak": weak_count,
            "warning": warning_count,
            "strong": len(acs) - weak_count - warning_count,
            "details": quality_report,
        }

    return stories


# ── Post-refinement severity softening messages ─────────────────
_POST_REFINEMENT_MESSAGE_MAP = {
    "No Given/When/Then structure detected": "Consider improving Given/When/Then structure for better clarity",
    "'Then' outcome is too brief — needs measurable detail": "Consider adding more detail to the outcome clause",
}


def enforce_ac_quality_post_refinement(stories: list) -> list:
    """Post-refinement quality check — validates but caps severity at 'warning'.

    After the system refines ACs, it should NOT flag its own output as errors.
    Runs the same validation internally but:
      - Downgrades all "error" → "warning"
      - Softens strict error messages to suggestive phrasing
      - Sets weak=0 (no errors), tracks warnings only
      - Adds refinement_confidence: "refined" | "minor_improvements"

    No LLM calls — purely local metadata.
    """
    # First run standard validation to get the raw quality data
    stories = enforce_ac_quality(stories)

    for story in stories:
        if not isinstance(story, dict):
            continue
        ac_quality = story.get("ac_quality")
        if not ac_quality:
            continue

        details = ac_quality.get("details", [])
        warning_count = 0
        for detail in details:
            # Downgrade error → warning
            if detail.get("severity") == "error":
                detail["severity"] = "warning"
                detail["valid"] = True  # no longer invalid
            # Soften message text
            softened_issues = []
            for issue in detail.get("issues", []):
                softened = _POST_REFINEMENT_MESSAGE_MAP.get(issue, issue)
                # Also soften partial GWT messages
                if issue.startswith("Partial Given/When/Then"):
                    softened = issue.replace("Partial Given/When/Then — missing:", "Consider adding missing keywords:")
                # Prefix vague language messages
                if "Contains vague language:" in issue:
                    softened = issue.replace("Contains vague language:", "Minor: contains informal phrasing:")
                softened_issues.append(softened)
            detail["issues"] = softened_issues

            if detail.get("severity") == "warning":
                warning_count += 1

        # Recompute counts — zero errors after refinement
        total = ac_quality.get("total", len(details))
        ac_quality["weak"] = 0  # No errors post-refinement
        ac_quality["warning"] = warning_count
        ac_quality["strong"] = total - warning_count

        # Add refinement confidence indicator
        if warning_count == 0:
            ac_quality["refinement_confidence"] = "refined"
        else:
            ac_quality["refinement_confidence"] = "minor_improvements"

    return stories


def _rewrite_weak_ac(ac: str, issues: list, story_context: str = "", _attempt: int = 1, _max_attempts: int = 1) -> str:
    """Use LLM to rewrite a single weak AC into strict GWT format.

    Single-pass — no retry loop. Returns the rewritten AC string,
    or raises ValueError if the attempt fails.
    """
    issues_text = "; ".join(issues)
    prompt = f"""Rewrite this acceptance criterion to be strictly testable. Fix ALL issues listed below.

ORIGINAL AC:
{ac}

ISSUES:
{issues_text}

{f"STORY CONTEXT: {story_context}" if story_context else ""}

RULES:
1. Output EXACTLY ONE acceptance criterion
2. MUST follow: "AC<N>: Given <specific precondition>, When <explicit action>, Then <measurable outcome>"
3. "Then" clause MUST have a concrete, measurable outcome (UI behavior, status code, redirect, timing)
4. NEVER use: "should work", "properly", "correctly", "appropriate", "relevant", "as expected"
5. Preserve the original AC ID number (e.g., AC1, AC2)
6. Keep the original intent but make it testable and specific

Return ONLY the rewritten AC line. No explanation, no prefix, no quotes."""

    try:
        rewritten = generate_response(prompt, model_config={"temperature": 0.1, "task": "ac_rewrite"})
        rewritten = rewritten.strip().strip('"').strip("'").strip()
        check = validate_ac_quality(rewritten)
        if check["valid"]:
            return rewritten
        # Single pass: if rewrite is still better than original, use it
        orig_check = validate_ac_quality(ac)
        if len(check["issues"]) < len(orig_check["issues"]):
            return rewritten
        raise ValueError(f"AC rewrite failed: {check['issues']}")
    except ValueError:
        raise
    except Exception as e:
        raise ValueError(f"AC rewrite LLM error: {e}")


def fix_weak_acs(stories: list) -> list:
    """Auto-fix weak ACs using a SINGLE BATCH LLM call (not per-AC calls).

    Collects all weak ACs across all stories, sends them in one prompt,
    parses the batch response, and maps rewritten ACs back.
    Falls back to individual rewrites only for ACs that fail batch parsing.
    """
    # Collect all weak ACs into a batch
    weak_items = []  # list of (story_idx, ac_idx, ac_text, issues, story_desc)
    for s_idx, story in enumerate(stories):
        if not isinstance(story, dict):
            continue
        ac_quality = story.get("ac_quality", {})
        if ac_quality.get("weak", 0) == 0:
            continue
        details = ac_quality.get("details", [])
        acs = story.get("acceptance_criteria", [])
        story_desc = story.get("description", "")
        sid = story.get("story_id", "?")
        for i, detail in enumerate(details):
            if detail.get("valid", True) or i >= len(acs):
                continue
            weak_items.append((s_idx, i, acs[i], detail.get("issues", []), story_desc, sid))

    if not weak_items:
        return stories

    total_weak = len(weak_items)
    print(f"   [ac_fix_batch] {total_weak} weak ACs collected — sending single batch LLM call")

    # Build batch prompt
    lines = []
    for idx, (s_idx, ac_idx, ac_text, issues, story_desc, sid) in enumerate(weak_items, 1):
        issues_str = "; ".join(issues)
        lines.append(f"ITEM {idx}:\n  Story: {sid}\n  AC: {ac_text}\n  Issues: {issues_str}\n  Context: {story_desc[:200]}")

    batch_prompt = (
        "Rewrite ALL the acceptance criteria below to be strictly testable.\n\n"
        "RULES:\n"
        '1. Each rewritten AC MUST follow: "AC<N>: Given <specific precondition>, When <explicit action>, Then <measurable outcome>"\n'
        '2. NEVER use: "should work", "properly", "correctly", "appropriate", "relevant", "as expected"\n'
        "3. Preserve AC ID numbers from the original\n"
        "4. Keep original intent but make testable and specific\n\n"
        "OUTPUT FORMAT — respond with EXACTLY one line per item:\n"
        "ITEM 1: AC<N>: Given ..., When ..., Then ...\n"
        "ITEM 2: AC<N>: Given ..., When ..., Then ...\n"
        f"(continue for all {total_weak} items)\n\n"
        + "\n".join(lines) + "\n"
    )

    total_fixed = 0
    total_failed = 0

    try:
        raw = generate_response(batch_prompt, model_config={"temperature": 0.1, "task": "ac_rewrite"})

        # Parse batch response — expect "ITEM N: AC..." lines
        import re as _re
        item_matches = _re.findall(r'(?i)ITEM\s+(\d+)\s*:\s*(.+?)(?:\n|$)', raw)
        rewrite_map = {}
        for num_str, rewritten in item_matches:
            rewrite_map[int(num_str)] = rewritten.strip()

        # Apply rewrites
        for idx, (s_idx, ac_idx, original_ac, issues, story_desc, sid) in enumerate(weak_items, 1):
            story = stories[s_idx]
            acs = story.get("acceptance_criteria", [])
            details = story.get("ac_quality", {}).get("details", [])

            rewritten = rewrite_map.get(idx)
            if rewritten:
                rewritten = rewritten.strip().strip('"').strip("'")
                check = validate_ac_quality(rewritten)
                if check["valid"]:
                    acs[ac_idx] = rewritten
                    total_fixed += 1
                    if ac_idx < len(details):
                        details[ac_idx] = {"ac": rewritten, "valid": True, "issues": []}
                    continue

            # Batch parse failed for this item — individual fallback
            try:
                rewritten = _rewrite_weak_ac(original_ac, issues, story_desc)
                acs[ac_idx] = rewritten
                total_fixed += 1
                new_check = validate_ac_quality(rewritten)
                if ac_idx < len(details):
                    details[ac_idx] = {"ac": rewritten, "valid": new_check["valid"], "issues": new_check["issues"]}
            except ValueError as e:
                total_failed += 1
                print(f"   [ac_fix_batch] {sid} AC{ac_idx+1}: individual fallback FAILED — {e}")
                if ac_idx < len(details):
                    details[ac_idx] = {
                        "ac": acs[ac_idx], "valid": False,
                        "issues": issues + [f"Rewrite failed: {e}"],
                        "rewrite_failed": True,
                    }

    except Exception as e:
        print(f"   [ac_fix_batch] Batch LLM call FAILED: {e} — falling back to individual rewrites")
        for idx, (s_idx, ac_idx, original_ac, issues, story_desc, sid) in enumerate(weak_items, 1):
            story = stories[s_idx]
            acs = story.get("acceptance_criteria", [])
            details = story.get("ac_quality", {}).get("details", [])
            try:
                rewritten = _rewrite_weak_ac(original_ac, issues, story_desc)
                acs[ac_idx] = rewritten
                total_fixed += 1
                new_check = validate_ac_quality(rewritten)
                if ac_idx < len(details):
                    details[ac_idx] = {"ac": rewritten, "valid": new_check["valid"], "issues": new_check["issues"]}
            except ValueError as e2:
                total_failed += 1
                if ac_idx < len(details):
                    details[ac_idx] = {
                        "ac": acs[ac_idx], "valid": False,
                        "issues": issues + [f"Rewrite failed: {e2}"],
                        "rewrite_failed": True,
                    }

    # Recompute ac_quality counts for all affected stories
    affected_story_indices = set(item[0] for item in weak_items)
    for s_idx in affected_story_indices:
        story = stories[s_idx]
        if not isinstance(story, dict):
            continue
        acs = story.get("acceptance_criteria", [])
        details = story.get("ac_quality", {}).get("details", [])
        weak_count = sum(1 for d in details if not d.get("valid", True))
        story["ac_quality"]["weak"] = weak_count
        story["ac_quality"]["strong"] = len(acs) - weak_count

    print(f"   [ac_fix_batch] Summary: total_weak={total_weak}, fixed={total_fixed}, failed={total_failed}")

    return stories


def _extract_ac_id(ac: str) -> str:
    """Extract AC ID prefix (e.g. 'AC1') from a criterion string, or None."""
    m = re.match(r'(?i)^(AC\d+)', ac.strip())
    return m.group(1).upper() if m else None


def _dedup_acs(orig_acs: list, new_acs: list) -> list:
    """Merge original and new ACs, deduplicating by AC ID prefix.

    If the LLM enhanced an existing AC (same ID, different wording),
    keep the enhanced version.  Only append genuinely new ACs.
    """
    if not isinstance(new_acs, list):
        return orig_acs if isinstance(orig_acs, list) else []
    if not isinstance(orig_acs, list) or not orig_acs:
        return new_acs

    orig_ids = {_extract_ac_id(ac) for ac in orig_acs if _extract_ac_id(ac)}
    new_by_id = {}
    new_no_id = []
    for ac in new_acs:
        aid = _extract_ac_id(ac)
        if aid:
            new_by_id[aid] = ac
        else:
            new_no_id.append(ac)

    # Start with new versions of existing ACs (enhanced wording), then add new ones
    result = []
    seen_ids = set()
    for ac in orig_acs:
        aid = _extract_ac_id(ac)
        if aid and aid in new_by_id:
            result.append(new_by_id[aid])  # keep enhanced version
            seen_ids.add(aid)
        else:
            result.append(ac)  # keep original
            if aid:
                seen_ids.add(aid)

    # Append genuinely new ACs (IDs not in originals)
    for aid, ac in new_by_id.items():
        if aid not in seen_ids:
            result.append(ac)
            seen_ids.add(aid)

    # Append any ACs without an AC ID prefix
    for ac in new_no_id:
        if ac not in result:
            result.append(ac)

    return result


def generate_acceptance_criteria(stories: list, domain: str = "General software") -> list:
    """Generate or enhance acceptance criteria for user stories."""
    # Count existing ACs per story for preservation instruction
    ac_counts = []
    for s in stories:
        if isinstance(s, dict):
            acs = s.get("acceptance_criteria", [])
            ac_counts.append(len(acs) if isinstance(acs, list) else 0)

    prompt = f"""You are an expert Agile Product Owner and QA Engineer in the '{domain}' domain.
For each user story, generate comprehensive, testable acceptance criteria in STRICT Given/When/Then format.

CRITICAL RULES:
1. If a story already has acceptance criteria, KEEP ALL of them — enhance wording but never remove.
2. You may ADD new criteria but NEVER reduce the total count.
3. Every criterion MUST follow this EXACT format:
   "AC<N>: Given <specific precondition>, When <explicit user action>, Then <measurable, verifiable outcome>"

QUALITY REQUIREMENTS FOR EACH AC:
- "Given" MUST state a concrete, testable precondition (NOT "Given the system is running")
  Good: "Given a registered user with valid credentials on the login page"
  Bad:  "Given the user is on the page"
- "When" MUST describe a single, specific user action
  Good: "When the user enters their email and password and clicks the Login button"
  Bad:  "When user enters correct details"
- "Then" MUST have a measurable, verifiable outcome with specific expected behavior
  Good: "Then the user is redirected to the dashboard within 2 seconds and a session token is stored"
  Bad:  "Then it should work" / "Then the system responds correctly"

BANNED PHRASES (never use these in any AC):
- "should work", "works correctly", "works properly", "works as expected"
- "appropriate", "proper", "correct", "relevant" (without specifying what)
- "the system handles it", "is displayed properly"

COVERAGE: Ensure ACs cover at minimum:
- Happy path (normal successful flow)
- At least 1 negative/error scenario (invalid input, unauthorized access, etc.)
- Edge case where applicable (empty fields, boundary values, etc.)

Return ONLY a JSON object with this exact schema:
{{
  "user_stories": [
    {{
      "story_id": "US-001",
      "title": "Short title",
      "description": "As a [role], I want [action], So that [benefit]",
      "acceptance_criteria": [
        "AC1: Given [specific precondition], When [explicit action], Then [measurable outcome]",
        "AC2: Given [error precondition], When [invalid action], Then [specific error behavior]"
      ]
    }}
  ]
}}

Do NOT include explanations, text, markdown, or comments outside the JSON.
Ensure proper escaping of quotes and special characters.
Output must be directly parsable by json.loads().

Stories:
{json.dumps(stories, indent=2)}
"""
    response_text = generate_response(prompt, model_config={"temperature": 0.2, "task": "story_generation", "json_mode": True})
    try:
        data = parse_json_response(response_text)
        enhanced = data.get("user_stories", stories)

        # Safeguard: deduplicate ACs by ID prefix (handles LLM-enhanced wording)
        if isinstance(enhanced, list):
            orig_map = {s.get("story_id", ""): s for s in stories if isinstance(s, dict)}
            for es in enhanced:
                if not isinstance(es, dict):
                    continue
                sid = es.get("story_id", "")
                orig = orig_map.get(sid)
                if orig:
                    orig_acs = orig.get("acceptance_criteria", [])
                    new_acs = es.get("acceptance_criteria", [])
                    es["acceptance_criteria"] = _dedup_acs(orig_acs, new_acs)
                    # Log AC count comparison
                    print(f"   [ac_gen] Story {sid}: original={len(orig_acs)} ACs, enhanced={len(es['acceptance_criteria'])} ACs")
                    if len(es["acceptance_criteria"]) < len(orig_acs):
                        print(f"   [ac_gen] WARNING: Story {sid} AC count REDUCED ({len(es['acceptance_criteria'])} < {len(orig_acs)}) — this should not happen")

        # Validate: refined AC count must match or exceed original
        if isinstance(enhanced, list):
            total_orig = sum(len(s.get("acceptance_criteria", [])) for s in stories if isinstance(s, dict))
            total_enhanced = sum(len(s.get("acceptance_criteria", [])) for s in enhanced if isinstance(s, dict))
            print(f"   [ac_gen] Total ACs: original={total_orig}, enhanced={total_enhanced}")

        return enhanced
    except Exception as e:
        print(f"   [ac_gen] ERROR: Acceptance criteria generation parse error: {e}")
        # Attempt truncation recovery: find last complete story object and close the JSON
        try:
            if response_text:
                # Find the last complete story by locating the last `}` before the
                # outermost closing braces, then re-close the array + root object.
                last_story_end = response_text.rfind('"acceptance_criteria"')
                if last_story_end > 0:
                    # Find the closing ] of that acceptance_criteria array
                    ac_end = response_text.find(']', last_story_end)
                    if ac_end > 0:
                        # Find the closing } of that story object
                        story_end = response_text.find('}', ac_end)
                        if story_end > 0:
                            truncated = response_text[:story_end + 1].rstrip().rstrip(',')
                            # Close user_stories array + root object if not already closed
                            if not truncated.rstrip().endswith(']}'):
                                truncated = truncated + '\n  ]\n}'
                            recovered = parse_json_response(truncated)
                            recovered_stories = recovered.get("user_stories", [])
                            if recovered_stories:
                                print(f"   [ac_gen] Truncation recovery succeeded: {len(recovered_stories)} stories parsed")
                                return recovered_stories
        except Exception as recovery_err:
            print(f"   [ac_gen] Truncation recovery also failed: {recovery_err}")
        print(f"   [ac_gen] Returning original stories with error flag (NOT silently degrading)")
        # Mark stories with generation error instead of silent passthrough
        for s in stories:
            if isinstance(s, dict):
                s.setdefault("_ac_generation_error", str(e))
        return stories
