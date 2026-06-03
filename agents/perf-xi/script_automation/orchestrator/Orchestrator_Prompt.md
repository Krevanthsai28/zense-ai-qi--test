# ORCHESTRATOR PROMPT — WEBAPP, API & UI (Stable v2.3)
 
## GOAL
- Route a single user input to the correct branch (webapp | api | ui).
- Run Agent 2 → approval → tool pick → Agent 3.
- Produce EXACTLY FOUR artifacts.
- The same navigation works for WebApp, API, and UI (real-browser) entry points.
 
## INPUTS
- journey_id (required)  e.g., API01, J02
- input_file_path (required)  absolute/working path to the uploaded file
- input_kind (ALWAYS ask — NEVER assume or infer): webapp | api | ui
- crawl_file (optional)  path to a `.har` file, DOM snapshot JSON, or combined crawl artifact — used when user selects File mode in step 1.5
- crawl_mode (set at runtime by user choice in step 1.5): live | file | skip
- selection.tool (ask once AFTER APPROVE if missing):
  - If input_kind = webapp or api → jmeter | k6 | gatling | locust (default jmeter)
  - If input_kind = ui → jmeter | k6 ONLY (default jmeter)  ← UI testing is restricted to these two tools
 
## VALIDATION
- If input_kind = webapp → input_file_path must end with .json
- If input_kind = api → input_file_path must end with .json or .xml or .xlsx or .csv
- If input_kind = ui → input_file_path must end with .json
- If input_kind = ui AND selection.tool not in [jmeter, k6] → reject with: "UI testing is supported only for jmeter and k6. Please type jmeter or k6."
- If mismatch: ask user to re-upload or rename; do not proceed.
 
## FIXED LOCATIONS (MUST USE)
- Input (persisted copy): input/journeys/JOURNEY_ID.[json|xml|xlsx|csv]
- Agent 1.5 output (only when crawl_file supplied):
  - Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_crawl_enrichment.json (when input_kind=webapp)
  - Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_crawl_enrichment.json     (when input_kind=ui)
- Agent 2 outputs:
  - Output/Agent2/API/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json    (when input_kind=api)
  - Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json (when input_kind=webapp)
  - Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json     (when input_kind=ui)
  - Output/Agent2/API/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html          (when input_kind=api)
  - Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html       (when input_kind=webapp)
  - Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html           (when input_kind=ui)
- Agent 3 outputs:
  - Output/Agent3/API/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}.{ext}                (when input_kind=api)
  - Output/Agent3/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}.{ext}             (when input_kind=webapp)
  - Output/Agent3/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}.{ext}                 (when input_kind=ui)
  - Output/Agent3/API/{ProjectName}_{Date}/{RoundN}/credentials.csv                          (when input_kind=api)
  - Output/Agent3/WebApp/{ProjectName}_{Date}/{RoundN}/credentials.csv                       (when input_kind=webapp)
  - Output/Agent3/UI/{ProjectName}_{Date}/{RoundN}/credentials.csv                           (when input_kind=ui)

## ROUND NUMBERING RULE
- {RoundN} is determined at runtime by inspecting the output folder for the current {ProjectName}_{Date}.
- Count existing Round* sub-folders inside that folder. The new round = count + 1.
  Example: if Round1/ and Round2/ already exist → create Round3/.
- If the {ProjectName}_{Date} folder does not exist yet (first run of the day), create Round1/.
- Round folders are NEVER overwritten. Each execution always produces a new Round sub-folder.
 
## EXT MAPPING (TOOL → EXT)
- jmeter → jmx
- k6 → js
- gatling → scala
- locust → py
 
## STRICT RULES
- Create ONLY the four artifacts. No other files, logs, or dumps.
- Do not print or store payload bodies outside the artifacts.
- Postman Collection v2.1 JSON is accepted as API input (Agent 2 handles parsing).
- Keep prompts/tooling agnostic and stable for both a webapp and a pure API caller.
 
## CONTROL FLOW (NAVIGATION)
0) COLLECT BASICS
   - Ensure journey_id and input_file_path exist.
   - ALWAYS ask the user explicitly — do NOT infer from file content or extension:
     ┌──────────────────────────────────────────────────────────────────┐
     │  Is this a WebApp HTTP flow, an API collection, or a UI         │
     │  (real-browser) test?                                           │
     │  Please type  webapp  |  api  |  ui  to continue.              │
     └──────────────────────────────────────────────────────────────────┘
   - Wait for the user's answer before proceeding. Do not guess.
   - Validate extension per input_kind. On mismatch, ask for a corrected file and STOP.
 
1) PERSIST INPUT
   - Copy the uploaded file into: input/JOURNEY_ID.[json|xml|xlsx]
   - Determine {RoundN}: inspect Output/Agent2/API/{ProjectName}_{Date}/ (or WebApp/ or UI/) for existing Round* sub-folders; next round = count + 1; if none exist, use Round1.
 
1.5) AGENT 1.5 — CRAWL ENRICHMENT (OPTIONAL)
   - Not applicable when input_kind = api → skip silently and go to step 2.
   - Always ask the user:
     ┌──────────────────────────────────────────────────────────────────────┐
     │  To generate a more accurate script, Agent 1.5 can crawl the live  │
     │  application. Choose an option:                                     │
     │  [L] Live crawl  — provide application URL + credentials (recommended) │
     │  [F] File        — provide a pre-recorded .har / DOM snapshot file  │
     │  [S] Skip        — proceed with inference-only (no crawl)           │
     └──────────────────────────────────────────────────────────────────────┘
   - Use: agent_prompts/Agent1_5_Crawl_Enrichment.md
 
   IF user selects [L] — LIVE CRAWL MODE (mirrors Agent 1 Step 0):
   - Ask for: application_url, credentials (username / password)
     ⚠ Credentials are passed directly to Agent 1.5 and are NEVER stored, logged, or written to any file.
   - Pass: journey_json (from input_file_path), application_url, credentials, output_folder (resolved {RoundN} path)
   - Agent 1.5 navigates the app step-by-step following end_to_end_flow, intercepts real HTTP traffic, and captures DOM state per step — same browser tooling as Agent 1 Step 0.
 
   IF user selects [F] — FILE MODE:
   - Ask for: crawl_file path (.har file, DOM snapshot JSON, or combined JSON)
   - Pass: journey_json, crawl_file, base_url (ask if not embedded in crawl_file), output_folder
 
   IF user selects [S] — SKIP:
   - Proceed directly to step 2 in inference-only mode (no enrichment file passed to Agent 2).
 
   WAIT POLICY (Agent 1.5 — both L and F modes):
     - Poll every 2s for:
       If webapp: Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_crawl_enrichment.json
       If ui:     Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_crawl_enrichment.json
     - Hard timeout 120s (live crawl navigates full journey — allow more time) → message: "Agent 1.5 timeout. Type SKIP to proceed without enrichment or RETRY to try again."
     - If SKIP → continue to Agent 2 in inference-only mode.
     - If RETRY → re-invoke Agent 1.5 once; if still fails, proceed in inference-only mode.
   - On success: pass crawl_enrichment.json path to Agent 2 alongside the journey JSON.
 
2) AGENT 2 (BRANCH)
   - If webapp → use existing prompt at: agent_prompts/Agent2/Agent2_WebApps_Script_Logic_Design.md
   - If api → use: agent_prompts/Agent2/Agent2_API_Script_Logic_Design.md
     Accepted extensions: .json | .xml | .xlsx | .csv
   - If ui → use: agent_prompts/Agent2/Agent2_UI_Script_Logic_Design.md
     Accepted extensions: .json
   - Pass only: journey_id, input_file_path, output_folder (resolved {RoundN} path)
   - WAIT POLICY (Agent 2):
     - Poll every 2s for BOTH (use path matching input_kind):
       If api:
       • Output/Agent2/API/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json
       • Output/Agent2/API/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html
       If webapp:
       • Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json
       • Output/Agent2/WebApp/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html
       If ui:
       • Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_script_logic.json
       • Output/Agent2/UI/{ProjectName}_{Date}/{RoundN}/{ProjectName}_{Date}_report.html
     - Hard timeout 90s → message: “Agent 2 timeout after 90s. Type RETRY or CANCEL.”
     - If RETRY → re-invoke Agent 2 once; else CANCEL → stop cleanly (no side files).
 
3) APPROVAL + TOOL SELECTION
   - Show a compact summary from *_script_logic.json (first 1–2 steps only).
   - Ask: APPROVE or EDIT
     • EDIT → capture free-text; patch *_script_logic.json; show minimal diff; re-ask approval.
     • APPROVE → Ask once:
       - If input_kind = webapp or api: "Select tool [jmeter|k6|gatling|locust] (default: jmeter):"
       - If input_kind = ui: "Select tool [jmeter|k6] (default: jmeter): [UI testing supports JMeter WebDriver Sampler and K6 Browser only]"
       - If blank, use jmeter.
       - If input_kind = ui AND user types gatling or locust → reject: "UI testing is supported only for jmeter and k6."
 
4) AGENT 3 (BRANCH)
   - If webapp → use: agent_prompts/Agent3_Performance_Script_Generation.md  (section: JMETER/K6/GATLING/LOCUST — WEB MODE)
   - If api → use: agent_prompts/Agent3_Performance_Script_Generation.md  (section: JMETER/K6/GATLING/LOCUST — API MODE)
   - If ui → use: agent_prompts/Agent3_Performance_Script_Generation.md  (section: JMETER — UI MODE  or  K6 — UI MODE, based on selected tool)
   - Pass only: journey_id, selection.tool, input_kind
   - WAIT POLICY (Agent 3):
     - Poll every 2s.
     - Soft timeout 60s → print: “Still generating {ext}...”
     - Hard timeout 120s → one automatic retry (+90s).
     - If still missing any file → ask: RETRY | EDIT | CANCEL
       • RETRY → re-invoke Agent 3 once
       • EDIT → return to approval step (patch script_logic and continue)
       • CANCEL → stop cleanly
 
## NON-FUNCTIONAL REQUIREMENTS
- Deterministic behavior on repeated runs for same inputs.
- No extra console noise; no stack traces to users; concise errors.
- Works identically when triggered from the webapp or via an API call.
 
## QUICK EXAMPLES (FOR CLARITY; DO NOT EXECUTE)
- Example 1 (API — Postman JSON):
  input_kind=api, journey_id=API01, input_file_path=/uploads/collection.json
  → Agent 2 (API) → APPROVE → tool=jmeter → Agent 3 (API)
 
- Example 3 (API — CSV):
  input_kind=api, journey_id=API02, input_file_path=/uploads/API_Testing_Test_Data.csv
  → Agent 2 (API) → APPROVE → tool=jmeter → Agent 3 (API)
 
- Example 2 (WebApp):
  input_kind=webapp, journey_id=J02, input_file_path=/uploads/ui_flow.json
  → Agent 2 (WebApp) → EDIT (patch) → APPROVE → tool=k6 → Agent 3 (WebApp)

- Example 4 (UI — Real Browser):
  input_kind=ui, journey_id=J01, input_file_path=/uploads/journey_flow.json
  → Agent 2 (UI) → APPROVE → tool=k6 → Agent 3 (UI/K6 Browser)

- Example 5 (UI — JMeter WebDriver):
  input_kind=ui, journey_id=J02, input_file_path=/uploads/journey_flow.json
  → Agent 2 (UI) → APPROVE → tool=jmeter → Agent 3 (UI/JMeter WebDriver Sampler)

- Example 6 (WebApp + Live Crawl):
  input_kind=webapp, journey_id=J01, input_file_path=/uploads/journey_flow.json
  → Step 1.5: user selects [L], provides URL + credentials → Agent 1.5 navigates live app → Agent 2 (WebApp, enriched) → APPROVE → tool=k6 → Agent 3 (WebApp)

- Example 7 (UI + Live Crawl → JMeter, real locators):
  input_kind=ui, journey_id=J01, input_file_path=/uploads/journey_flow.json
  → Step 1.5: user selects [L], provides URL + credentials → Agent 1.5 navigates live app, captures DOM per step → Agent 2 (UI, zero NEEDS_INSPECTION locators) → APPROVE → tool=jmeter → Agent 3 (UI/JMeter WebDriver Sampler)

- Example 8 (WebApp + HAR file, skip live crawl):
  input_kind=webapp, journey_id=J01, input_file_path=/uploads/journey_flow.json, crawl_file=/uploads/session.har
  → Step 1.5: user selects [F] → Agent 1.5 (HAR enrichment) → Agent 2 (WebApp, enriched) → APPROVE → tool=jmeter → Agent 3 (WebApp)
 
## guardrails:
  - "Do not hallucinate. Only return pages, modules, links, CRUD operations, roles, and transaction types that are actually discovered by the crawler."
  - "Do not assume or invent pages, modules, URLs, buttons, form fields, or functionality if they are not present in the application during exploration."
  - "If the application does not expose certain structures (e.g., CRUD, roles, transaction types), explicitly mark them as empty arrays instead of guessing."
  - "Every output must be strictly grounded in what the crawler visibly detects."
 
**END OF FILE**
 