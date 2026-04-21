# Orchestrator Pipeline — WebApp | API | UI

## Supported input_kind values

| input_kind | Description | Accepted file types |
|------------|-------------|---------------------|
| `webapp`   | HTTP-level web flow simulation (no real browser) | `.json` |
| `api`      | Direct REST/HTTP API testing from Postman or CSV | `.json`, `.xml`, `.xlsx`, `.csv` |
| `ui`       | Real-browser UI testing via JMeter WebDriver or K6 Browser | `.json` |

## Supported tools per input_kind

| Tool     | webapp | api | ui |
|----------|--------|-----|----|
| JMeter   | ✅      | ✅   | ✅ (WebDriver Sampler plugin) |
| K6       | ✅      | ✅   | ✅ (k6/browser module) |
| Gatling  | ✅      | ✅   | ❌ |
| Locust   | ✅      | ✅   | ❌ |
| Artillery| ✅      | ✅   | ❌ |
| LoadRunner| ✅     | ✅   | ❌ |

## Pipeline Flow

```
Input (.json)
    │
    ▼
Orchestrator  ──asks──▶  input_kind? (webapp | api | ui)
    │
    ├─ webapp ──▶  Agent2_WebApps_Script_Logic_Design.md  ──▶  HTTP-level script_logic.json
    ├─ api    ──▶  Agent2_API_Script_Logic_Design.md       ──▶  API script_logic.json
    └─ ui     ──▶  Agent2_UI_Script_Logic_Design.md        ──▶  UI script_logic.json (with locators)
                                          │
                          APPROVE / EDIT  │
                                          ▼
                          Orchestrator ──asks──▶  tool? 
                                                  (ui: jmeter | k6 only)
                                          │
                          Agent3_Performance_Script_Generation.md
                            ├─ JMeter UI Mode  ──▶  <TestName>_UI.jmx + credentials.csv + env.properties
                            └─ K6 UI Mode      ──▶  <test_name>_ui.js + credentials.csv + k6-ui-config.json
                                          │
                                          ▼
                                  ZIP (4 artifacts)
```

## Output Folder Locations

```
Output/
  Agent2/
    UI/{ProjectName}_{Date}/{RoundN}/
      {ProjectName}_{Date}_script_logic.json   ← browser interaction steps + locators
      {ProjectName}_{Date}_report.html
  Agent3/
    UI/{ProjectName}_{Date}/{RoundN}/
      {ProjectName}_{Date}.jmx  (or .js)       ← ready-to-run browser script
      credentials.csv
      env.properties  (JMeter) | k6-ui-config.json  (K6)
```

## UI Mode Notes

- **JMeter WebDriver Sampler** requires the `jmeter-plugins-webdriver` plugin (install via JMeter Plugins Manager). ChromeDriver binary must be on PATH or placed in `./drivers/`.
- **K6 Browser** (`k6/browser`) is bundled since K6 v0.51 — no extra install needed. Chromium is included.
- Locators flagged `NEEDS_INSPECTION` in the Agent 2 output must be resolved manually using browser DevTools before running the script.
- Both tools default to **headless** mode. Set `HEADLESS=false` (K6) or update `ChromeDriverConfig.headless=false` (JMeter) for headed/debug runs.
- Load parameters (VUs, ramp-up, duration) are always externalized — never hardcoded.

Steps: Orchestrator → Agent 2 → (APPROVE/EDIT) → Agent 3 → ZIP

