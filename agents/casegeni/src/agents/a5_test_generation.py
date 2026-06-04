from __future__ import annotations
import json
import time
from src.agents.base import AgentBase
from src.llm.client import LLMClient, ContentFilterError
from src.rag.retriever import RAGRetriever


class A5TestGeneration(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A5 Test Cases Generation - Offline.updated.json")
        self.rag = RAGRetriever()

    @staticmethod
    def _extract_ac_context(bp: dict) -> dict:
        """Derive field name, boundary value, format and role hints from AC text.
        Used to populate test data with meaningful values instead of [specify...] placeholders."""
        import re
        text = bp.get("ac_text", "") or ""
        module = (bp.get("module") or "record").title()
        domain = (bp.get("domain") or "").title()
        seed_type = bp.get("seed_type") or bp.get("scenario_type") or "Positive"

        # ── Field name: first noun phrase before a modal verb ──────────────────
        _NOISE = {"the system", "the application", "a user", "the user", "users",
                  "it", "they", "this", "that", "each", "every", "all", "any", "system"}
        field_name = module
        for pattern in [
            r'(?:^|[.;]\s*)(?:[Tt]he\s+)?([A-Za-z][A-Za-z /\-]{2,50}?)\s+(?:must|should|cannot|shall|needs? to|is required|will be)',
            r'(?:ensure|verify|validate|check)\s+(?:that\s+)?(?:the\s+)?([A-Za-z][A-Za-z /\-]{2,40}?)\s+',
            r'(?:^|\s)(?:[Tt]he\s+)([A-Za-z][A-Za-z /\-]{3,40}?)\s+(?:field|value|attribute|property)\b',
        ]:
            m = re.search(pattern, text)
            if m:
                candidate = m.group(1).strip().rstrip("'s").strip()
                if candidate.lower() not in _NOISE and 2 < len(candidate) < 55:
                    field_name = candidate.title()
                    break

        # ── Field type inference ───────────────────────────────────────────────
        tl = text.lower()
        field_type = "string"
        if any(k in tl for k in ["email", "e-mail"]):
            field_type = "email"
        elif any(k in tl for k in ["phone", "mobile", "contact number", "telephone"]):
            field_type = "phone"
        elif any(k in tl for k in ["date", "dob", "timestamp"]):
            field_type = "date"
        elif any(k in tl for k in ["amount", "price", "cost", "currency"]):
            field_type = "currency"
        elif any(k in tl for k in ["percentage", "percent", "%"]):
            field_type = "percentage"
        elif any(k in tl for k in ["id", "identifier", "reference number"]):
            field_type = "id"
        elif any(k in tl for k in ["password", "passcode"]):
            field_type = "password"
        elif any(k in tl for k in ["address", "location"]):
            field_type = "address"

        # ── Boundary / numeric constraint ──────────────────────────────────
        boundary_value = ""
        bm = re.search(
            r'\b(\d[\d,]*\s*(?:character|char|digit|byte|day|second|minute|hour|record|item|user|%|percent)?s?)\b',
            text, re.IGNORECASE
        )
        if bm:
            boundary_value = bm.group(1).strip()

        min_value = ""
        max_value = ""
        mm = re.search(r'(?i)\bmin(?:imum)?\s*(?:of|=|:)?\s*(\d+)\b', text)
        mx = re.search(r'(?i)\bmax(?:imum)?\s*(?:of|=|:)?\s*(\d+)\b', text)
        if mm:
            min_value = mm.group(1)
        if mx:
            max_value = mx.group(1)
        rng = re.search(r'(?i)\b(\d+)\s*(?:to|-)\s*(\d+)\b', text)
        if rng and not (min_value or max_value):
            min_value, max_value = rng.group(1), rng.group(2)

        # ── Format hint ────────────────────────────────────────────────
        format_hint = ""
        fmt_m = re.search(r'(?:format|pattern|regex|valid format)[:\s]+([^\.,;]{4,60})', text, re.IGNORECASE)
        if fmt_m:
            format_hint = fmt_m.group(1).strip()

        # ── Role hint ───────────────────────────────────────────────────
        role_hint = f"{module}_Admin or {module}_Editor"
        rm = re.search(r'\b(admin(?:istrator)?|manager|user|editor|viewer|owner|approver|reviewer)\b', text, re.IGNORECASE)
        if rm:
            role_hint = f"{rm.group(1).title()} role with access to {module}"

        # Pull richer role hints if propagated from A2
        upstream_roles = bp.get("user_roles") or []
        if isinstance(upstream_roles, list) and upstream_roles:
            role_hint = " or ".join(str(r) for r in upstream_roles[:2]) + f" with access to {module}"

        # ── Expected HTTP status by scenario type ─────────────────────────────
        http_status = "200 or 201" if seed_type == "Positive" else ("401 or 403" if "auth" in (bp.get("focus", "") + text).lower() else "400 or 422")

        return {
            "field_name": field_name,
            "field_type": field_type,
            "boundary_value": boundary_value,
            "min_value": min_value,
            "max_value": max_value,
            "format_hint": format_hint,
            "role_hint": role_hint,
            "module": module,
            "domain": domain,
            "http_status": http_status,
            "ac_summary": (text[:150].rstrip() + "...") if len(text) > 150 else text,
        }

    @staticmethod
    def _score_ac_richness(ac_text: str) -> dict:
        """Score how much structured information AC carries for deterministic generation."""
        import re
        txt = (ac_text or "").lower()
        signals = {
            "has_role": bool(re.search(r'\b(as\s+a|admin|manager|approver|reviewer|viewer|editor)\b', txt)),
            "has_bounds": bool(re.search(r'\b(min|max|minimum|maximum|\d+\s*(to|- )\s*\d+)\b', txt)),
            "has_format": bool(re.search(r'\b(format|pattern|regex|must be|valid format)\b', txt)),
            "has_action": bool(re.search(r'\b(create|update|delete|submit|approve|reject|view|edit)\b', txt)),
            "has_condition": bool(re.search(r'\b(if|when|unless|only if|in case)\b', txt)),
        }
        score = sum(1 for v in signals.values() if v)
        return {"score": score, "needs_defaults": score < 2, "signals": signals}

    @staticmethod
    def _synth_values(field_type: str, field_name: str, min_value: str, max_value: str, seed_type: str) -> list[str]:
        """Return deterministic synthetic values without LLM/token overhead."""
        fname = (field_name or "Field").strip()
        ftype = (field_type or "string").lower()
        vals: list[str] = []

        if ftype == "email":
            vals = [f"{fname} Valid: testuser[at]example[dot]com", f"{fname} Invalid: testuser.example.com"]
        elif ftype == "phone":
            vals = [f"{fname} Valid: +1-555-000-0001", f"{fname} Invalid: 12345"]
        elif ftype == "date":
            vals = [f"{fname} Valid: 2026-06-03", f"{fname} Invalid: 2026-13-40"]
        elif ftype == "currency":
            vals = [f"{fname} Valid: 1250.75", f"{fname} Invalid: -1.00"]
        elif ftype == "percentage":
            vals = [f"{fname} Valid: 75%", f"{fname} Invalid: 120%"]
        elif ftype == "id":
            vals = [f"{fname} Valid: ID-10045", f"{fname} Invalid: ID-@@@"]
        elif ftype == "password":
            vals = [f"{fname} Valid: T3st@Pass2026", f"{fname} Invalid: pass"]
        elif ftype == "address":
            vals = [f"{fname} Valid: 1 Test Lane, Sampleville, TS 00001", f"{fname} Invalid: ???"]
        else:
            vals = [f"{fname} Valid: TestValueAlpha", f"{fname} Invalid: <empty>"]

        if min_value.isdigit() and max_value.isdigit():
            mn, mx = int(min_value), int(max_value)
            vals.append(f"{fname} At Min Length: {'A' * max(1, mn)}")
            vals.append(f"{fname} At Max Length: {'B' * max(1, min(mx, 64))}")
            if seed_type in {"Negative", "Edge Case", "Exception Handling"}:
                vals.append(f"{fname} Above Max Length: {'C' * max(1, min(mx + 1, 64))}")

        return vals[:5]

    def _offline_generate_one(self, bp: dict) -> dict:
        candidates = bp.get("layer_candidates") or ["UI"]
        layer = candidates[0] if candidates else "UI"
        scenario_key = bp.get("scenario_key", "general")
        ac_text = bp["ac_text"]
        domain = bp["domain"]
        module = bp["module"]
        functional_type = bp.get("functional_test_type", "Functional")
        non_functional_type = bp.get("non_functional_type", "")
        # seed_type set by A4 offline; LLM blueprints may use scenario_type instead
        seed_type = bp.get("seed_type") or bp.get("scenario_type") or "Positive"

        # ── Default preconditions from config with Python fallback ────────────
        _default_pres_cfg = self.config.get("default_preconditions", [
            "Application is deployed and accessible in the test environment.",
            "MODULE module is available and the feature under test is enabled.",
        ])
        preconditions = [p.replace("MODULE", module) for p in _default_pres_cfg]

        test_data = [
            f"Domain: {domain}",
            f"Acceptance Criterion: {bp['ac_id']}",
            f"Requirement Text: {ac_text[:120]}",
        ]
        steps = []
        expected = ""
        title = bp.get("title_hint") or f"Validate {bp['ac_id']}"

        # ── Scenario template library — fully config-driven ──────────────────
        library = self.config.get("scenario_templates", {})

        if scenario_key in library:
            selected = library[scenario_key]
        else:
            # ── Seed-type fallback from config ────────────────────────────────
            _fallback_map = self.config.get("seed_type_fallback_map", {
                "Negative": "generic_negative",
                "Exception Handling": "generic_negative",
                "Edge Case": "generic_edge_case",
            })
            fallback_key = _fallback_map.get(seed_type, "generic_positive")
            selected = library.get(fallback_key, library.get("generic_positive", {"pre": [], "steps": [], "expected": ""}))
        preconditions.extend(selected["pre"])
        steps.extend(selected["steps"])
        expected = selected["expected"]

        # ── Derive context from the AC text for all test data entries ────────────
        ctx = self._extract_ac_context(bp)
        richness = self._score_ac_richness(bp.get("ac_text", ""))
        is_baseline = scenario_key not in library  # True for A4-generated baseline blueprints

        # For baseline blueprints: sharpen the title and expected result with AC context
        if is_baseline:
            title = f"{layer} | {seed_type} \u2014 {ctx['field_name']} | {bp['ac_id']}"
            boundary_clause = f" Boundary value: {ctx['boundary_value']}." if ctx["boundary_value"] else ""
            expected = expected.rstrip(".") + f".{boundary_clause} Per AC: \"{ctx['ac_summary'][:120]}\""

        if non_functional_type:
            functional_type = ""

        # ── Context-aware test data (no more [specify ...] placeholders) ────────
        boundary_note = f" (boundary: {ctx['boundary_value']})" if ctx["boundary_value"] and seed_type in {"Edge Case", "Negative", "Exception Handling"} else ""
        format_note = f" (format: {ctx['format_hint']})" if ctx["format_hint"] else ""
        deterministic_values = self._synth_values(
            ctx.get("field_type", "string"),
            ctx.get("field_name", module),
            ctx.get("min_value", ""),
            ctx.get("max_value", ""),
            seed_type,
        )

        if layer == "UI":
            test_data.append(f"User Role: {ctx['role_hint']}")
            test_data.append(f"Target Record ID: Existing {ctx['module']} record in test environment")
            test_data.append(f"Field Under Test: {ctx['field_name']}{boundary_note}{format_note}")
            test_data.extend(deterministic_values[:3])
            _env = self.config.get("target_environment", "Test")
            test_data.append(f"Environment: {_env}")
        elif layer == "API":
            test_data.append(f"Endpoint: PUT or POST /api/v1/{ctx['module'].lower().replace(' ', '-')}/{{id}}")
            test_data.append(f"Auth Token: Bearer token with {ctx['module'].replace(' ', '')}_UPDATE scope")
            payload_seed = deterministic_values[0].split(": ", 1)[-1] if deterministic_values else f"<{seed_type.lower()} value{boundary_note}>"
            payload_note = f"\"{ctx['field_name']}\": \"{payload_seed}\""
            test_data.append(f"Request Payload: JSON body with {payload_note}")
            test_data.append(f"Expected HTTP Status: {ctx['http_status']}")
        elif layer == "Database":
            table_name = ctx['module'].lower().replace(' ', '_') + "_master"
            test_data.append(f"Target Table: {table_name} (or related audit/history table)")
            test_data.append(f"Record Identifier: Primary key of {ctx['module']} record under test")
            test_data.append(f"Pre-Update {ctx['field_name']} Value: {deterministic_values[1].split(': ',1)[-1] if len(deterministic_values) > 1 else 'InitialValue'}")
            test_data.append(f"Post-Update {ctx['field_name']} Expected: {deterministic_values[0].split(': ',1)[-1] if deterministic_values else 'UpdatedValue'}")
        elif layer in {"ETL", "ETL Integration"}:
            test_data.append(f"Source Record ID: {ctx['module']} identifier in source system")
            test_data.append(f"Field Under Test: {ctx['field_name']}{boundary_note} in source payload")
            test_data.append(f"Expected Downstream {ctx['field_name']}: mapped value in downstream system per business rule")
            test_data.append(f"Integration Job / Queue: [{ctx['domain']} sync or ETL pipeline name]")
        elif layer in {"E2E", "EndToEnd"}:
            test_data.append(f"Business Record ID: {ctx['module']} identifier traceable across source and downstream systems")
            test_data.append(f"Source Entry Point: UI screen or API endpoint that triggers the {ctx['field_name'].lower()} change")
            test_data.append(f"Downstream System and Field: [system name] — {ctx['field_name']}{boundary_note}")
            test_data.extend(deterministic_values[:2])

        # AC quality fallback marker for traceability and tuning
        if richness.get("needs_defaults"):
            test_data.append("AC Quality: Low-detail AC detected; deterministic defaults applied")

        return {
            "story_id": bp["story_id"],
            "story_title": bp["story_title"],
            "ac_id": bp["ac_id"],
            "ac_text": bp["ac_text"],
            "title": title,
            "domain": domain,
            "module": module,
            "submodule": bp.get("submodule", ""),
            "test_case_layer": layer,
            "scenario_type": seed_type,
            "functional_test_type": functional_type,
            "non_functional_type": non_functional_type,
            "preconditions": preconditions,
            "test_data": test_data,
            "steps": steps,
            "expected_result": expected,
            "tags": [],  # domain/layer/seed_type/ac_id are dedicated fields — not repeated here
            "risk_tags": list(bp.get("risk_tags", [])),
            "source": "offline_rules",
        }

    def _merge_with_blueprint(self, bp: dict, tc: dict) -> dict:
        merged = self._offline_generate_one(bp)
        merged.update(tc or {})
        for key in ["story_id", "story_title", "ac_id", "ac_text", "domain", "module", "submodule"]:
            merged[key] = bp.get(key, merged.get(key))
        if not merged.get("test_case_layer"):
            merged["test_case_layer"] = bp["layer_candidates"][0]
        merged.setdefault("functional_test_type", bp.get("functional_test_type", "Functional"))
        # ── Watch-point fix: NF classification must be consistent ─────────────
        # Blueprint's non_functional_type is the ground truth (set by A4 domain rules).
        # The LLM may return scenario_type=Positive for a Security test — override here
        # before the schema guardrail ever sees the dict.
        _NF_SUBTYPES = {"Security", "Performance", "Compatibility"}
        bp_nft = bp.get("non_functional_type", "")
        effective_nft = (merged.get("non_functional_type") or "") or bp_nft
        if effective_nft in _NF_SUBTYPES:
            merged["non_functional_type"] = effective_nft
            merged["test_type"] = "Non-Functional"
            # Only override scenario_type if it didn't come back as a valid NF subtype
            if merged.get("scenario_type") not in _NF_SUBTYPES:
                merged["scenario_type"] = effective_nft
        else:
            merged["non_functional_type"] = ""
            if merged.get("test_type") not in {"Functional", "Non-Functional"}:
                merged["test_type"] = "Functional"
        return merged

    @staticmethod
    def _looks_placeholder(text: str) -> bool:
        t = (text or "").strip().lower()
        if not t:
            return True
        placeholder_patterns = [
            r"\[specify",
            r"<specify",
            r"\bany\s+value\b",
            r"\bvalid\s+value\b",
            r"\bexisting\s+customer\b",
            r"\btbd\b",
            r"\bto\s+be\s+provided\b",
            r"\[value",
            r"\[system\s+name\]",
        ]
        import re
        return any(re.search(p, t, flags=re.IGNORECASE) for p in placeholder_patterns)

    @staticmethod
    def _normalize_list_of_strings(value) -> list[str]:
        if isinstance(value, list):
            out = []
            for item in value:
                if isinstance(item, str):
                    s = item.strip()
                elif isinstance(item, dict):
                    s = str(item.get("step") or item.get("description") or "").strip()
                else:
                    s = str(item).strip()
                if s:
                    out.append(s)
            return out
        if isinstance(value, str) and value.strip():
            return [value.strip()]
        return []

    @staticmethod
    def _build_scenario_aware_preconditions(merged: dict, baseline: dict) -> list[str]:
        """Build scenario-specific preconditions establishing appropriate test context."""
        import re
        scenario = merged.get("scenario_type", "Positive")
        layer = merged.get("test_case_layer", "UI")
        module = merged.get("module", "Record")
        title = merged.get("title", "")
        field_name = title.split("|")[-1].strip() if "|" in title else module
        test_data_str = " ".join(str(d) for d in merged.get("test_data", []))
        
        base_pre = merged.get("preconditions", [])
        if isinstance(base_pre, str):
            base_pre = [base_pre]
        scenario_pre = list(base_pre) if base_pre else [
            f"Application is deployed and accessible in Test environment.",
            f"{module} module is available and enabled.",
        ]
        
        # Role-based setup
        role_hint = ""
        for td in merged.get("test_data", []):
            if isinstance(td, str) and ("Role" in td or "role" in td):
                role_hint = td
                break
        if not any("role" in p.lower() for p in scenario_pre):
            if role_hint:
                scenario_pre.append(role_hint.replace("User Role:", "User with role:").strip())
            else:
                scenario_pre.append(f"User has appropriate role for {module} operations.")
        
        # Scenario-specific preconditions
        if scenario == "Positive":
            if layer == "UI":
                if not any("user is logged in" in p.lower() for p in scenario_pre):
                    scenario_pre.append(f"User is logged into the application.")
                if not any("record" in p.lower() or "data" in p.lower() for p in scenario_pre):
                    scenario_pre.append(f"A valid {module} record exists in the test environment.")
            elif layer == "API":
                if not any("auth" in p.lower() or "token" in p.lower() for p in scenario_pre):
                    scenario_pre.append(f"Valid authentication token with appropriate scope is available.")
        elif scenario == "Negative":
            if layer == "UI":
                scenario_pre.append(f"User is logged into the application.")
                scenario_pre.append(f"A valid {module} record exists and is ready to be modified.")
                scenario_pre.append(f"The {field_name} field is visible and interactive.")
            elif layer == "API":
                scenario_pre.append(f"Valid authentication token exists.")
                scenario_pre.append(f"Target {module} record exists with valid data.")
        elif scenario == "Edge Case":
            if layer == "UI":
                scenario_pre.append(f"User is logged into the application.")
                scenario_pre.append(f"A {module} record exists ready for boundary testing.")
                if "boundary" in test_data_str.lower() or "min" in test_data_str.lower() or "max" in test_data_str.lower():
                    scenario_pre.append(f"Test environment has sufficient data to test boundary conditions.")
            elif layer == "API":
                scenario_pre.append(f"Valid authentication token and endpoint URL are available.")
                scenario_pre.append(f"Target {module} record exists for boundary value testing.")
        elif scenario == "Exception Handling":
            if layer == "UI":
                scenario_pre.append(f"User is logged into the application.")
                scenario_pre.append(f"A {module} record exists that will trigger an exception condition.")
                scenario_pre.append(f"Environment is set up to simulate the exception scenario.")
            elif layer == "API":
                scenario_pre.append(f"Authentication token is configured (may be expired or invalid based on test scenario).")
                scenario_pre.append(f"Target {module} record or endpoint is in a state that triggers an exception.")
        
        seen = set()
        unique_pre = []
        for p in scenario_pre:
            p_lower = p.lower()
            if p_lower not in seen:
                seen.add(p_lower)
                unique_pre.append(p)
        return unique_pre if unique_pre else scenario_pre

    @staticmethod
    def _build_scenario_aware_steps(merged: dict, baseline: dict) -> list[str]:
        """Build scenario-specific test steps independent and execution-ready."""
        import re
        scenario = merged.get("scenario_type", "Positive")
        layer = merged.get("test_case_layer", "UI")
        module = merged.get("module", "Record")
        ac_text = merged.get("ac_text", "")
        title = merged.get("title", "")
        
        field_match = re.search(r'[\u2014|]\s*([A-Za-z ]+?)\s*[\u2014|]', title)
        field_name = field_match.group(1).strip() if field_match else module
        
        action_patterns = {"create": ["create", "add", "new"], "update": ["update", "edit", "modify", "change"], "delete": ["delete", "remove"], "validate": ["validate", "verify", "check", "ensure"], "search": ["search", "find", "filter", "query"]}
        action_type = "validate"
        for action, keywords in action_patterns.items():
            if any(kw in ac_text.lower() or kw in title.lower() for kw in keywords):
                action_type = action
                break
        
        steps = []
        if layer == "UI":
            steps.append("Navigate to the application URL in the browser.")
            if scenario == "Positive":
                steps.append(f"Log in with valid credentials.")
                if action_type in ["create", "add"]:
                    steps.extend([f"Click 'Add {module}' or equivalent button.", f"Fill in the {field_name} field with a valid value.", f"Fill in all other required fields with valid data.", f"Click the Save button."])
                elif action_type in ["update", "edit"]:
                    steps.extend([f"Locate and open an existing {module} record.", f"Click the Edit button or modify the {field_name} field directly.", f"Enter a valid value for {field_name}.", f"Click the Save button."])
                elif action_type == "delete":
                    steps.extend([f"Locate an existing {module} record.", f"Click the Delete button or menu option.", f"Confirm the deletion in the dialog box."])
                else:
                    steps.extend([f"Navigate to the {module} list or search screen.", f"Locate a record with the {field_name} field populated.", f"Verify the field displays the expected value or format."])
            elif scenario == "Negative":
                steps.append(f"Log in with valid credentials.")
                if action_type in ["create"]:
                    steps.extend([f"Click 'Add {module}' or equivalent button.", f"Leave the {field_name} field empty (or enter invalid data per test data specification).", f"Fill in all other required fields with valid data.", f"Click the Save button."])
                elif action_type in ["update"]:
                    steps.extend([f"Locate and open an existing {module} record.", f"Click the Edit button.", f"Enter invalid or empty value for {field_name} as specified in test data.", f"Click the Save button."])
                else:
                    steps.extend([f"Navigate to the {module} record screen.", f"Attempt to perform the action with invalid {field_name} value.", f"Observe the system response."])
            elif scenario == "Edge Case":
                steps.append(f"Log in with valid credentials.")
                if "length" in title.lower() or "character" in ac_text.lower():
                    steps.extend([f"Navigate to the {module} entry screen.", f"Focus on the {field_name} field.", f"Enter the boundary value specified in test data (min/max length or value).", f"Click the Save button or submit the form."])
                else:
                    steps.extend([f"Locate a {module} record.", f"Attempt to set the {field_name} field to the boundary value from test data.", f"Click the Save button."])
            elif scenario == "Exception Handling":
                steps.extend([f"Log in with valid credentials.", f"Navigate to a {module} record in the exception state per preconditions.", f"Attempt the action that triggers the exception.", f"Observe the exception message and system behavior."])
        elif layer == "API":
            endpoint_map = {"create": "POST", "update": "PUT", "delete": "DELETE", "validate": "GET", "search": "GET"}
            method = endpoint_map.get(action_type, "POST")
            endpoint = f"/api/v1/{module.lower().replace(' ', '-')}"
            if action_type != "create":
                endpoint += "/{id}"
            if scenario == "Positive":
                steps.extend([f"Prepare authentication token with appropriate privileges.", f"Call {method} {endpoint} with valid JSON payload.", f"Verify HTTP response status is 200/201/204 as appropriate.", f"Parse response and verify {field_name} field value."])
            elif scenario == "Negative":
                steps.extend([f"Prepare valid authentication token.", f"Prepare request payload with invalid {field_name} value (empty, wrong type, etc.).", f"Call {method} {endpoint} with invalid payload.", f"Verify HTTP error response (400, 422, etc.) is returned.", f"Verify error details mention the {field_name} field."])
            elif scenario == "Edge Case":
                steps.extend([f"Prepare valid authentication token.", f"Prepare request payload with boundary value for {field_name} (max/min length, range).", f"Call {method} {endpoint}.", f"Verify response: either success (201/200) or expected boundary error."])
            elif scenario == "Exception Handling":
                steps.extend([f"Prepare authentication (may be expired/invalid per scenario).", f"Call {method} {endpoint} in exception scenario.", f"Verify appropriate error response (401, 403, 500, etc.)."])
        elif layer == "Database":
            table = f"{module.lower().replace(' ', '_')}_master"
            if scenario == "Positive":
                steps.extend([f"Connect to test database.", f"Query the {table} table for the target record.", f"Verify the {field_name} column contains the expected value.", f"Check audit/history table for corresponding entry if applicable."])
            elif scenario == "Negative":
                steps.extend([f"Connect to test database.", f"Query for the target record pre-update.", f"Note the current {field_name} value.", f"Trigger invalid update via UI/API.", f"Query again to verify {field_name} was NOT changed."])
            elif scenario == "Edge Case":
                steps.extend([f"Connect to test database.", f"Execute boundary test from UI/API layer.", f"Query {table} to verify field stores the boundary value correctly.", f"Check field data type and storage constraints."])
            elif scenario == "Exception Handling":
                steps.extend([f"Connect to test database.", f"Verify the exception was logged in error tables or audit logs.", f"Confirm transaction rollback for {field_name} changes if applicable."])
        elif layer in ["ETL", "ETL Integration"]:
            if scenario == "Positive":
                steps.extend([f"Prepare source {module} record with valid {field_name} value.", f"Trigger ETL/sync job manually or wait for scheduled run.", f"Monitor job logs for successful completion.", f"Verify {field_name} was mapped correctly to downstream system."])
            elif scenario == "Negative":
                steps.extend([f"Prepare source {module} record with invalid {field_name} value.", f"Trigger ETL job.", f"Check job logs for validation errors or rejection.", f"Verify record was not propagated to downstream system."])
            elif scenario == "Edge Case":
                steps.extend([f"Prepare source record with boundary value for {field_name}.", f"Trigger ETL sync.", f"Verify downstream value matches or is correctly transformed."])
            elif scenario == "Exception Handling":
                steps.extend([f"Simulate downstream system unavailability or transformation error.", f"Trigger ETL job.", f"Verify job fails gracefully and records are queued for retry."])
        elif layer in ["E2E", "EndToEnd"]:
            if scenario == "Positive":
                steps.extend([f"Start with source system UI or API entry point.", f"Create/update {module} with valid {field_name}.", f"Wait for background sync/ETL to complete.", f"Verify changes are reflected in downstream system.", f"Verify audit trail across all systems for consistency."])
            elif scenario == "Negative":
                steps.extend([f"Attempt to create {module} with invalid {field_name} in source.", f"Verify rejection at source before reaching downstream.", f"Confirm downstream system does not receive the invalid record."])
            elif scenario == "Exception Handling":
                steps.extend([f"Introduce a failure in downstream system or network.", f"Update {module} in source system.", f"Verify source system logs the sync failure.", f"Verify automatic retry or manual recovery option is triggered."])
        
        if not steps or len(steps) < 2:
            original_steps = merged.get("steps", [])
            if original_steps and isinstance(original_steps, list):
                return [s for s in original_steps if isinstance(s, str) and s.strip()]
            steps = ["Follow the test data and expected result guidance for scenario-specific execution."]
        return steps

    @staticmethod
    def _is_login_step_applicable(merged: dict, baseline: dict) -> bool:
        """Return True only when AC/context implies authentication is part of execution."""
        import re

        def _to_text(v) -> str:
            if isinstance(v, list):
                return " ".join(str(x) for x in v)
            if isinstance(v, dict):
                return " ".join(f"{k}:{val}" for k, val in v.items())
            return str(v or "")

        corpus = " ".join([
            _to_text(merged.get("title")),
            _to_text(merged.get("preconditions")),
            _to_text(merged.get("test_data")),
            _to_text(merged.get("steps")),
            _to_text(merged.get("expected_result")),
            _to_text(baseline.get("title")),
            _to_text(baseline.get("preconditions")),
            _to_text(baseline.get("test_data")),
            _to_text(baseline.get("steps")),
            _to_text(baseline.get("expected_result")),
        ]).lower()

        auth_patterns = [
            r"\blog\s*in\b", r"\blogin\b", r"\bsign\s*in\b", r"\bauth(?:enticate|entication)?\b",
            r"\bcredential(?:s)?\b", r"\busername\b", r"\bpassword\b", r"\bsession\b",
            r"\baccess token\b", r"\bbearer token\b", r"\brole[-\s]?based access\b",
            r"\bunauthori[sz]ed\b", r"\bforbidden\b", r"\b401\b", r"\b403\b",
        ]
        return any(re.search(p, corpus, flags=re.IGNORECASE) for p in auth_patterns)

    def _sanitize_online_test_case(self, merged: dict, baseline: dict) -> dict:
        """Enforce minimum output quality post-merge without extra LLM/tokens.
        Focus on making each test case independent with scenario-aware steps and preconditions."""
        # Normalize arrays
        merged["preconditions"] = self._normalize_list_of_strings(merged.get("preconditions"))
        merged["test_data"] = self._normalize_list_of_strings(merged.get("test_data"))
        merged["steps"] = self._normalize_list_of_strings(merged.get("steps"))

        base_pre = self._normalize_list_of_strings(baseline.get("preconditions"))
        base_td = self._normalize_list_of_strings(baseline.get("test_data"))
        base_steps = self._normalize_list_of_strings(baseline.get("steps"))
        base_exp = str(baseline.get("expected_result") or "").strip()

        # Replace placeholder-heavy test data with deterministic baseline values
        if not merged["test_data"] or all(self._looks_placeholder(x) for x in merged["test_data"]):
            merged["test_data"] = base_td

        # LLM already generated context-aware steps based on AC and KB
        # Just validate they're not placeholders; use baseline only if truly empty
        if not merged["steps"] or all(self._looks_placeholder(x) for x in merged["steps"]):
            merged["steps"] = base_steps

        # Expected result should not be blank/vague
        expected = str(merged.get("expected_result") or "").strip()
        if not expected or self._looks_placeholder(expected) or expected.lower() in {
            "system works as expected",
            "works as expected",
            "success",
        }:
            merged["expected_result"] = base_exp or expected

        return merged

    @staticmethod
    def _infer_execution_tags(merged: dict, allowed_tags: list[str] | None = None) -> None:
        """Add Smoke / E2E / Integration execution tags based on content signals
        when the LLM omitted them. Mutates merged in-place.

        allowed_tags: if provided, only tags from this list will be added and the
        default fallback uses the first entry instead of always 'Regression'.
        """
        title    = (merged.get("title") or "").lower()
        expected = (merged.get("expected_result") or "").lower()
        raw_steps = merged.get("steps") or []
        # LLM sometimes returns steps as list of dicts instead of strings
        steps = " ".join(
            s if isinstance(s, str) else (s.get("step") or s.get("description") or str(s))
            for s in raw_steps
        ).lower()
        combined = f"{title} {expected} {steps}"
        tags: set[str] = set(merged.get("execution_tags") or [])

        _E2E_SIGNALS         = {"end-to-end", "e2e", "cross-system", "multi-system",
                                 "across systems", "cross system", "hire-to-pay", "pay-to-ledger"}
        _INTEGRATION_SIGNALS = {"downstream", "upstream", "integration", "etl", "sync",
                                 "webhook", "external system", "api call", "cross-service"}
        _SMOKE_SIGNALS       = {"health check", "smoke", "app launches", "core api",
                                 "login works", "system is up", "service is running"}

        if any(s in combined for s in _E2E_SIGNALS):
            tags.add("E2E")
        if any(s in combined for s in _INTEGRATION_SIGNALS):
            tags.add("Integration")
        if any(s in combined for s in _SMOKE_SIGNALS):
            tags.add("Smoke")

        # If an allowed-set is defined, restrict inferred tags to that set first.
        if allowed_tags:
            _allowed_set = set(allowed_tags)
            tags = tags & _allowed_set
            if not tags:
                # Default to the first user-selected tag (no longer always 'Regression')
                tags = {allowed_tags[0]}
        else:
            if not tags:
                tags = {"Regression"}  # legacy default when no selection provided

        merged["execution_tags"] = sorted(tags)

    def _online_generate_from_groups(self, blueprints: list[dict], document_text: str, llm_config: dict, selected_exec_tags: list[str] | None = None, selected_test_types: list[str] | None = None, progress_callback=None, kb_context: str = "") -> tuple[list[dict], dict]:
        # Use user-configured max_tokens (default 8192). Each rich test case costs ~550 tokens;
        # 4-8 test cases per AC requires ~2200-4400 tokens — 8192 gives safe headroom.
        # A5 generates full test cases (preconditions, test_data, steps, expected_result)
        # for 4-8 cases per AC. Each case costs ~550 tokens; 8 cases across 4 layers = ~4400
        # output tokens minimum. Enforce a floor of 4096 to prevent truncation regardless
        # of what the user configured (A4 enforces a ceiling of 1500 for its compact blueprints).
        _A5_MIN_TOKENS = 4096
        configured_tokens = llm_config.get("max_tokens", 8192)
        effective_tokens = max(configured_tokens, _A5_MIN_TOKENS)
        client = LLMClient(
            model=llm_config.get("model", ""),
            api_key=llm_config.get("api_key", ""),
            base_url=llm_config.get("base_url", ""),
            temperature=llm_config.get("temperature", 0.2),
            max_tokens=effective_tokens,
            use_json_format=llm_config.get("use_json_format", True),
            ssl_verify=llm_config.get("ssl_verify", True),
            provider=llm_config.get("provider", "google"),
        )
        meta = {"requested": True, "used": False, "fallback_reason": "", "generator_source": "offline_rules", "model": llm_config.get("model", ""), "base_url": llm_config.get("base_url", ""), "batch_count": 0, "response_time_sec": 0.0, "raw_preview": "", "strategy": "per_ac_generation", "max_tokens_used": effective_tokens}
        if not client.is_configured():
            raise ValueError("LLM configuration incomplete — model and base_url are required for online mode.")

        # --- Group blueprints by (story_id, ac_id) — no pre-built drafts ---
        ac_groups: dict[tuple[str, str], dict] = {}
        for bp in blueprints:
            key = (bp["story_id"], bp["ac_id"])
            if key not in ac_groups:
                ac_groups[key] = {
                    "story_id": bp["story_id"],
                    "story_title": bp["story_title"],
                    "ac_id": bp["ac_id"],
                    "ac_text": bp["ac_text"],
                    "blueprints": [],
                }
            ac_groups[key]["blueprints"].append(bp)

        doc_excerpt = document_text[:600].strip()
        # KB context is injected separately so it is never truncated by the 600-char doc excerpt limit
        kb_context_block = (
            f"\n\nKNOWLEDGE BASE CONTEXT — apply these standards and patterns when generating test cases:\n{kb_context.strip()}"
            if kb_context and kb_context.strip()
            else ""
        )

        # Pre-compute selection-aware values used in prompts
        _NF_NAMES = {"Security", "Performance", "Accessibility", "Compatibility"}
        _nf_selected = [t for t in (selected_test_types or []) if t in _NF_NAMES]
        _functional_selected = "Functional" in (selected_test_types or ["Functional"])
        _allowed_test_types = (["Functional"] if _functional_selected else []) + (["Non-Functional"] if _nf_selected else [])
        _nf_prompt_line = (
            f"NON-FUNCTIONAL TESTS: after all Functional tests, also generate Non-Functional test cases "
            f"for ONLY these selected subtypes: {_nf_selected}. Generate ZERO tests for any other NF subtype.\n\n"
            if _nf_selected
            else "NON-FUNCTIONAL TESTS: do NOT generate any Non-Functional test cases — none were selected by the user.\n\n"
        )

        system = (
            "You are a senior enterprise QA architect. Return strict JSON only — no markdown, no prose, no explanation outside the JSON. "
            "Generate business-specific, execution-ready test cases for one acceptance criterion.\n\n"
            "CRITICAL — PII-FREE TEST DATA (ABSOLUTE RULE, NO EXCEPTIONS):\n"
            "  You MUST NOT generate any real or realistic personally identifiable information in test data. This is mandatory.\n"
            "  - Addresses: ALWAYS use purely fictional values: '1 Test Lane, Sampleville, TS 00001'. NEVER use real street names, real cities, real postal codes, or real countries.\n"
            "  - Emails: ALWAYS write as 'testuser[at]example[dot]com'. NEVER use the @ symbol.\n"
            "  - Phone numbers: use only fictional formats like '+1-555-000-0001'.\n"
            "  - Names: use obviously fictional names like 'Test User', 'Jane Sample', 'John Doe'.\n"
            "  - IDs/account numbers: use clearly synthetic values like 'ACCT-TEST-00001'.\n"
            "  Violation of this rule will cause the entire response to be rejected. When in doubt, use more abstract/fictional values.\n\n"
            "MANDATORY COVERAGE RULE — for EVERY AC without exception:\n"
            "  - Always include at least one Positive (scenario_type: Positive) test case — the success/happy-path scenario that proves the AC works end-to-end.\n"
            "  - Never skip the positive case even when the AC is primarily about validation or rejection.\n\n"
            f"TEST TYPE CLASSIFICATION (MANDATORY — assign exactly ONE per test case — ONLY from this list: {_allowed_test_types}):\n"
            "  - Functional: validates business rules, ACs, or functional requirements. DEFAULT for all business-logic tests.\n"
            "  - Non-Functional: validates quality attributes (Security, Performance, Accessibility, Compatibility ONLY).\n\n"
            "SCENARIO TYPE — set based on test_type:\n"
            "  - If test_type is Functional: scenario_type must be exactly one of: Positive, Negative, Edge Case, Exception Handling.\n"
            f"  - If test_type is Non-Functional: scenario_type must be exactly one of the SELECTED NF subtypes: {_nf_selected or ['none — do not generate NF tests']}.\n\n"
            f"EXECUTION TAGS (optional array — only assign from this user-selected list: {selected_exec_tags or ['Smoke', 'E2E', 'Integration', 'Regression', 'UAT', 'Parity', 'Migration']}).\n"
            "  Never include a tag that is not in the user-selected list above.\n"
            "  - Smoke: post-deploy health verification of core system paths.\n"
            "  - E2E: end-to-end flow spanning multiple systems or modules.\n"
            "  - Integration: cross-service or cross-system integration verification.\n"
            "  - Regression: re-run after code changes.\n\n"
            "LAYER-SPECIFIC EXPECTED RESULT RULES (MANDATORY):\n"
            "  - test_case_layer=UI: expected_result must describe VISIBLE UI feedback only — screen messages, form validation errors, page state changes, navigation behaviour. NEVER include HTTP status codes, JSON response bodies, or API-level details in UI test expected results.\n"
            "  - test_case_layer=API: expected_result should include the HTTP status code and key response body details.\n"
            "  - test_case_layer=Database: expected_result should describe the database state (rows inserted/updated, column values, audit entries).\n\n"
        ) + _nf_prompt_line + (
            "GOLDEN PRINCIPLES — every test case MUST follow all of these:\n"
            "PRECONDITIONS — state only, never actions:\n"
            "  - Describe system state, user role with exact permissions, config, and required data BEFORE execution.\n"
            f"  - NEVER write actions. BAD: 'Navigate to application'. GOOD: 'Application is deployed and accessible in {self.config.get('target_environment', 'Test')} environment.'\n"
            "  - NEVER be vague. BAD: 'User is logged in'. GOOD: 'User account exists with role Customer_Service_Agent and has edit permission on Customer Profile module.'\n"
            "TEST DATA — specific values, never placeholders:\n"
            "  - GOOD: 'Customer ID: CUST-10045', 'Name: John Smith', 'Phone: +1-555-0100'.\n"
            "  - NEVER: 'valid name', 'existing customer', 'any phone number'.\n"
            "  - For email fields use the format: testuser[at]example[dot]com — NEVER use real email syntax with @ symbol.\n"
            "  - For address fields use abstract references such as '123 Test Street, Sample City, TC 00001' — avoid real-world city names, postal codes, or street names.\n"
            "STEPS — one action per step, verb-first, no assertions:\n"
            "  - BAD: 'Verify salary is calculated'. GOOD: 'Click the Save button.'\n"
            "  - UI test cases MUST always start from the entry point: Step 1 is 'Navigate to the application URL in the browser.' Include a login step only when authentication is actually part of the AC/context (e.g., mentions login, credentials, authentication, session, 401/403). For non-auth flows, do not add login.\n"
            "  - STEPS MUST BE CONTEXT-AWARE AND INDEPENDENT:\n"
            "    * Reference the KNOWLEDGE BASE CONTEXT below for actual application workflows, UI paths, and API patterns — do NOT use generic placeholder steps.\n"
            "    * Understand AC DEPENDENCIES: if this AC depends on previous ACs (see seed_blueprints), reference their outcomes instead of repeating their setup.\n"
            "    * Example Good Context-Aware Step: 'Navigate to Dashboard → Sales Pipeline → Click New Deal (per KB workflow)' instead of 'Click a button.'\n"
            "    * Example Dependency-Aware Step: 'Use Customer ID from AC-01 (Customer Creation) to link this Order' instead of 'Enter a customer ID.'\n"
            "    * For NEGATIVE scenarios: steps should show the invalid action/value EXACTLY, not be vague — 'Enter \"invalid@\" (invalid email format)' not 'Enter invalid value.'\n"
            "    * For EDGE CASE scenarios: steps should reference the boundary value from test_data —'Enter 256 characters (exceeding max 255)' not 'Test boundary.'\n"
            "EXPECTED RESULTS — assertive, measurable, present-tense:"
            "  - BAD: 'System works as expected'.\n"
            "  - GOOD (UI layer): 'An inline validation error appears beneath the Name field: Name is required. The Save button remains disabled.'\n"
            "  - GOOD (API layer): 'HTTP 400 is returned. Response body contains field-level error: {\"field\": \"name\", \"message\": \"Name is required\"}.'\n"
            "  - GOOD (Database layer): 'The name column in the users table is updated to the submitted value. A corresponding audit row is inserted with old_value and new_value populated.'\n"
            "test_case_layer must be exactly one of the layers in allowed_layers.\n"
            "Use each layer only when it adds unique verification value. All array fields must be JSON arrays."
        ) + kb_context_block

        out: list[dict] = []
        total_acs = len(ac_groups)
        completed = 0
        any_llm_success = False
        started = time.time()

        for (story_id, ac_id), ac_data in ac_groups.items():
            grp_bps = ac_data["blueprints"]
            allowed_layers = sorted({bp["layer_candidates"][0] for bp in grp_bps})

            # Wire retry notifications into the progress bar for this AC.
            if progress_callback:
                _label = ac_id
                _done_ref = [completed]
                _total_ref = total_acs
                def _make_retry_cb(label: str, done_ref: list, tot: int):
                    def _cb(attempt: int, err: str) -> None:
                        progress_callback(done_ref[0], tot, f"⚠️ Retrying {label} (attempt {attempt}): {err[:80]}")
                    return _cb
                client.on_retry = _make_retry_cb(_label, _done_ref, _total_ref)

            # Extract AC dependencies to make steps context-aware and avoid duplication
            base_bp = grp_bps[0] if grp_bps else {}
            ac_module = base_bp.get("module", "").lower()
            ac_action = base_bp.get("ac_text", "").lower()
            
            # Find upstream ACs (that should complete before this one)
            upstream_summary = []
            action_keywords = {"create": 0, "add": 0, "update": 1, "delete": 2}
            current_action_level = max([level for act, level in action_keywords.items() if act in ac_action], default=1)
            for bp in blueprints:
                if bp.get("ac_id") != ac_id and bp.get("module", "").lower() == ac_module:
                    bp_action = bp.get("ac_text", "").lower()
                    bp_action_level = max([level for act, level in action_keywords.items() if act in bp_action], default=1)
                    if bp_action_level < current_action_level:
                        upstream_summary.append(f"AC {bp.get('ac_id')}: {bp.get('ac_text', '')[:80]}")
            
            # Build KB workflow summary for this module/action
            kb_workflow_summary = kb_context[:400] if kb_context else "No KB workflow patterns available."
            
            user = json.dumps({
                "story_id": story_id,
                "story_title": ac_data["story_title"],
                "ac_id": ac_id,
                "ac_text": ac_data["ac_text"],
                "document_excerpt": doc_excerpt,
                "allowed_layers": allowed_layers,
                "seed_blueprints": grp_bps,
                "kb_context_applied": bool(kb_context_block),
                "ac_dependencies": {
                    "upstream_acs": upstream_summary,
                    "note": "If upstream_acs are listed, your preconditions should reference their outcomes and steps should NOT repeat their setup. This makes each test independent."
                },
                "kb_workflow_for_this_module": kb_workflow_summary,
                "context_aware_step_guidance": "Generate steps that reference actual KB workflow patterns (not generic placeholders). If upstream ACs exist, reference their outcomes instead of repeating setup. For Negative tests, specify the invalid value exactly. For Edge Cases, reference the boundary value from test_data.",
                "generation_rules": [
                    "CRITICAL — ALL test data must be 100% fictional and PII-free. Never use real addresses, real city names, real postal codes, real email addresses (use 'user[at]example[dot]com'), or real phone numbers. Use clearly synthetic values only.",
                    "Return JSON with a single key 'test_cases' containing an array.",
                    "Every test case must set 'ac_id' to the ac_id value provided above.",
                    f"Generate 4-8 test cases per AC. Always start with at least one Positive (happy-path) test case. Then cover Negative, Edge Case, and Exception Handling variants.{' Non-Functional tests (' + ', '.join(_nf_selected) + ') come last.' if _nf_selected else ' Do NOT generate any Non-Functional tests.'} Do not pad — every test must add distinct coverage.",
                    f"test_type must be exactly one of: {_allowed_test_types}. Default to Functional for all business-logic tests.",
                    f"scenario_type depends on test_type: if Functional use one of Positive, Negative, Edge Case, Exception Handling; if Non-Functional use one of the selected NF subtypes: {_nf_selected or ['NONE — do not generate NF tests']}.",
                    f"Non-Functional subtypes allowed: {_nf_selected if _nf_selected else 'NONE — generate zero Non-Functional test cases'}.",
                    f"execution_tags: array of zero or more tags — ONLY use values from this allowed list: {selected_exec_tags or ['Smoke', 'E2E', 'Integration', 'Regression', 'UAT', 'Parity', 'Migration']}.",
                    "Each test case must include: ac_id, title, test_case_layer (from allowed_layers), test_type, scenario_type, execution_tags (array), non_functional_type, preconditions (array), test_data (array), steps (array), expected_result (string).",
                    "Titles must be concrete and outcome-specific. BAD: 'Validate AC-01'. GOOD: 'Blank name field returns inline validation error on Save'.",
                    "PRECONDITIONS: system state and user role only. Never actions, never vague. If ac_dependencies.upstream_acs lists prior ACs, preconditions MUST reference their outcomes (e.g., 'AC-01 Customer Creation has completed, leaving valid Customer record with ID CUST-10045'). This makes tests independent.",
                    "TEST DATA: concrete values and identifiers. Never placeholders. For email fields, write them as 'testuser[at]example[dot]com' — never use the @ symbol in email addresses. For address fields use fictional values such as '123 Test Street, Sample City, TC 00001' — never use real city names, postal codes, or street names.",
                    "STEPS: CONTEXT-AWARE AND INDEPENDENT (CRITICAL). Reference kb_workflow_for_this_module — use ACTUAL UI paths/API endpoints from KB, never generic 'click button.' If upstream_acs exist, reference their outcomes instead of repeating setup: 'Use Customer ID from AC-01' not 'Enter a customer ID.' Verb-first, one action per step, no assertions. For UI: Step 1 is 'Navigate to the application URL in the browser.' Add login ONLY if AC mentions auth (login/credentials/session/401/403). For Negative tests, specify the invalid value exactly: 'Enter invalid@' not 'enter invalid value.' For Edge Case tests, reference the boundary: 'Enter 256 characters (exceeding max 255).'",
                    "EXPECTED RESULTS: assertive, present-tense, measurable. No vague language.",
                ],
            }, indent=2)

            try:
                payload = client.generate_json(system, user)
                meta["batch_count"] += 1
                if not meta["raw_preview"]:
                    meta["raw_preview"] = json.dumps(payload, ensure_ascii=False)[:1200]

                # LLM may return a bare list instead of {"test_cases": [...]}
                if isinstance(payload, list):
                    improved = payload
                else:
                    improved = payload.get("test_cases", [])
                if not isinstance(improved, list) or not improved:
                    raise ValueError(f"LLM returned no test cases for {story_id}/{ac_id}")
                # Filter out non-dict items (LLM sometimes returns strings)
                improved = [item for item in improved if isinstance(item, dict)]
                if not improved:
                    raise ValueError(f"LLM returned no valid test case objects for {story_id}/{ac_id}")

                base_bp = grp_bps[0]
                baseline_tc = self._offline_generate_one(base_bp)
                improved_out: list[dict] = []
                for tc in improved:
                    merged = self._merge_with_blueprint(base_bp, tc)
                    chosen_layer = merged.get("test_case_layer") or merged.get("layer") or base_bp["layer_candidates"][0]
                    if chosen_layer not in allowed_layers:
                        chosen_layer = allowed_layers[0]
                    merged["test_case_layer"] = chosen_layer
                    merged["story_id"] = story_id
                    merged["ac_id"] = ac_id
                    merged["story_title"] = base_bp["story_title"]
                    merged["ac_text"] = base_bp["ac_text"]
                    merged["domain"] = base_bp["domain"]
                    merged["module"] = base_bp["module"]
                    merged["submodule"] = base_bp.get("submodule", "")
                    merged["source"] = "online_llm"
                    self._infer_execution_tags(merged, allowed_tags=selected_exec_tags)
                    # ── UI-layer guard: strip HTTP status codes from expected results ──
                    if merged.get("test_case_layer") == "UI":
                        import re as _re
                        _er = merged.get("expected_result") or ""
                        # Remove leading "HTTP NNN ..." or "NNN status code..." patterns
                        _er = _re.sub(r'\bHTTP\s+[1-5]\d{2}\b[^.;]*[.;]?\s*', '', _er, flags=_re.IGNORECASE)
                        _er = _re.sub(r'\b[1-5]\d{2}\s+(?:status\s+code|response)[^.;]*[.;]?\s*', '', _er, flags=_re.IGNORECASE)
                        merged["expected_result"] = _er.strip() or _er
                    merged = self._sanitize_online_test_case(merged, baseline_tc)
                    improved_out.append(merged)
                out.extend(improved_out)
                any_llm_success = True

            except ContentFilterError as exc:
                # Azure PII content filter blocked this AC.
                # Retry ONCE with a hard-override system prompt that strips all
                # address/PII context before falling back to offline rules.
                print(f"[CaseGeni] A5 content filter on {story_id}/{ac_id} — retrying with PII-free override prompt...")
                _PII_OVERRIDE = (
                    "URGENT: Your previous response was BLOCKED by an automated PII safety filter. "
                    "You MUST regenerate with ZERO real-world personally identifiable information.\n"
                    "HARD RULES — no exceptions:\n"
                    "  - Addresses: write ONLY as '1 Test Lane, Sampleville, TS 00001'. "
                    "Never use real street names, real city names, real country names, or real postal/ZIP codes.\n"
                    "  - Emails: write ONLY as 'user[at]domain[dot]com'. Never use the @ symbol.\n"
                    "  - Phones: use '+1-555-000-0001' only.\n"
                    "  - Names: use 'Test User', 'Jane Sample', 'John Doe' only.\n"
                    "  - Any real address or postal code will cause another rejection. Use abstract tokens instead.\n\n"
                )
                retry_payload = None
                try:
                    retry_payload = client.generate_json(_PII_OVERRIDE + system, user)
                except Exception as retry_exc:
                    print(f"[CaseGeni] A5 PII-free retry also failed on {story_id}/{ac_id}: {retry_exc} — falling back to offline.")

                if retry_payload is not None:
                    print(f"[CaseGeni] A5 PII-free retry succeeded for {story_id}/{ac_id}.")
                    if isinstance(retry_payload, list):
                        retry_tcs = retry_payload
                    else:
                        retry_tcs = retry_payload.get("test_cases", [])
                    retry_tcs = [item for item in retry_tcs if isinstance(item, dict)]
                    if retry_tcs:
                        base_bp = grp_bps[0]
                        baseline_tc = self._offline_generate_one(base_bp)
                        for tc in retry_tcs:
                            merged = self._merge_with_blueprint(base_bp, tc)
                            chosen_layer = merged.get("test_case_layer") or merged.get("layer") or base_bp["layer_candidates"][0]
                            if chosen_layer not in allowed_layers:
                                chosen_layer = allowed_layers[0]
                            merged["test_case_layer"] = chosen_layer
                            merged["story_id"] = story_id
                            merged["ac_id"] = ac_id
                            merged["story_title"] = base_bp["story_title"]
                            merged["ac_text"] = base_bp["ac_text"]
                            merged["domain"] = base_bp["domain"]
                            merged["module"] = base_bp["module"]
                            merged["submodule"] = base_bp.get("submodule", "")
                            merged["source"] = "online_llm_pii_retry"
                            self._infer_execution_tags(merged, allowed_tags=selected_exec_tags)
                            merged = self._sanitize_online_test_case(merged, baseline_tc)
                            out.append(merged)
                        any_llm_success = True
                    else:
                        raise ValueError(f"LLM retry returned no valid test case objects for {story_id}/{ac_id}")
                else:
                    raise RuntimeError(f"PII-safe retry failed for {story_id}/{ac_id}")
            except Exception as exc:
                # Online mode only: no offline fallback allowed.
                print(f"[CaseGeni] A5 LLM error on {story_id}/{ac_id}: {exc}")
                meta.setdefault("failed_acs", []).append({"story_id": story_id, "ac_id": ac_id, "error": str(exc)[:200]})
                raise

            completed += 1
            if progress_callback:
                progress_callback(completed, total_acs, f"A5 {completed}/{total_acs}: {ac_id}")
            # Brief pause between AC calls to avoid burst-triggering 503 on shared capacity
            if completed < total_acs:
                time.sleep(0.8)

        meta["response_time_sec"] = round(time.time() - started, 2)
        meta["used"] = True
        meta["generator_source"] = "online_llm"
        return out, meta

    def execute(self, scenario_blueprints: list[dict], document_text: str, execution_mode: str, llm_config: dict, selected_exec_tags: list[str] | None = None, selected_test_types: list[str] | None = None, progress_callback=None, kb_context: str = "") -> dict:
        llm_meta = {"requested": execution_mode == "online", "used": False, "fallback_reason": "", "generator_source": "offline_rules"}
        
        # KB context is passed directly to _online_generate_from_groups (not appended to document_text)
        # to prevent it from being silently truncated by the 600-char doc_excerpt slice.
        if kb_context:
            llm_meta["kb_context_used"] = True
            llm_meta["kb_context_length"] = len(kb_context)
        
        if execution_mode == "online":
            tests, llm_meta = self._online_generate_from_groups(scenario_blueprints, document_text, llm_config, selected_exec_tags=selected_exec_tags, selected_test_types=selected_test_types, progress_callback=progress_callback, kb_context=kb_context)
        else:
            tests = [self._offline_generate_one(bp) for bp in scenario_blueprints]
        for idx, tc in enumerate(tests, start=1):
            tc["test_case_id"] = f"TC{idx:05d}"
            if not tc.get("automated"):
                tc["automated"] = "May be"
        return {"test_cases": tests, "llm_meta": llm_meta}
