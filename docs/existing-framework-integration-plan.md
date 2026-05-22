# Existing Framework Integration — Implementation Plan & Status

> Feature: Let Auto-PlayPilot consume an **existing** automation framework
> (from a Git repo or local folder), reuse its conventions, and generate /
> push only the missing pieces.

---

## 1. Goal

When the user picks **"Use Existing"** in the Auto-PlayPilot UI:

1. Pull the configured framework repo (GitHub / Azure DevOps / GitLab / Bitbucket) or read a local folder.
2. Analyze it — detect framework, folder layout, naming, locator strategy, imports, existing pages/specs/data.
3. Take the **CaseGeni → DataGeni** pipeline output (test cases + test data) as input.
4. Decide for each item: **SKIP** (already covered) / **UPDATE** / **APPEND** / **CREATE**.
5. Generate only the new code using an LLM, conforming to the repo's existing patterns.
6. Commit on a feature branch and open a PR with labels.

---

## 2. Pipeline Position

```
┌───────────┐    ┌──────────┐    ┌───────────────────────────────────┐
│ CaseGeni  │ -> │ DataGeni │ -> │ Auto-PlayPilot                    │
│ testcases │    │ testdata │    │  ├─ framework-generation (new)    │
└───────────┘    └──────────┘    │  └─ framework-integration (new)   │
                                 │       → commits + PR to repo      │
                                 └───────────────────────────────────┘
```

---

## 3. UI Changes (Frontend)

Files updated in **both** repos (`agent-code-pack-2/` and `NewZen/zense-ai-qi-demo/`):

| File | Change |
| --- | --- |
| `frontend/src/modules/agent/auto-playpilot/components/ConfigForm.tsx` | "Use Existing" button: `disabled={true}` → `disabled={disabled}`, removed "Soon" badge, added onClick that sets `frameworkSource = "github"`, added active styling driven by `frameworkSource !== "generate"`. Azure DevOps option: removed `disabled: true`. |
| `frontend/src/modules/agent/auto-playpilot/components/PipelineConfigForm.tsx` | Same enablement + styling for the pipeline form. |

Result: "Use Existing" tile is now selectable; "Soon" badge is gone.

---

## 4. Backend Modules (TypeScript, under `agents/auto-playpilot/src/`)

### 4.1 `framework-integration/` — Use existing repo

| Path | Responsibility |
| --- | --- |
| `types/index.ts` | `RepoConfig`, `FrameworkProfile`, `AutoPlaypilotInput` (incl. optional `llm`), `TestCase`, `TestStep`, `GenerationPlan`, `PlanItem`, `GeneratedFile`. |
| `repo/RepoProvider.ts` | Common interface: `sync()`, `createBranch()`, `stage()`, `commit()`, `push()`, `createPullRequest()`. |
| `repo/GitOps.ts` | Thin wrapper over local `git` CLI used by all providers. |
| `repo/GitHubProvider.ts` | GitHub clone + REST PR creation. |
| `repo/AzureDevOpsProvider.ts` | Azure DevOps repos + PR API. |
| `repo/GitLabProvider.ts` | GitLab MR API. |
| `repo/BitbucketProvider.ts` | Bitbucket PR API. |
| `repo/index.ts` | `createRepoProvider(config)` factory. |
| `analyzer/FrameworkAnalyzer.ts` | Detects framework (`package.json` / `pom.xml` / `requirements.txt`); maps `pages/`, `helpers/`, `fixtures/`, `tests/`, `testData/`; extracts patterns (naming, locator strategy, import style, path aliases); builds inventory of existing pages (with methods) and specs (with test names) and data files (with schema). |
| `ingest/InputIngestor.ts` | Validates CaseGeni/DataGeni payload, links test data to test cases, warns on orphan data and missing placeholders. |
| `planner/GenerationPlanner.ts` | Async `plan()`. Groups items by feature. Uses **Jaccard similarity** for fast path (≥ 0.85 → duplicate → SKIP). Borderline cases (0.4 – 0.85) escalate to the LLM via `similarTestPrompt`. Derives method names from steps and checks reuse via `methodReusePrompt`. Emits `SKIP / CREATE / UPDATE / APPEND` per item. |
| `generator/CodeGenerator.ts` | Async `generate()`. Asks LLM (with few-shot from real repo files) via `pageObjectPrompt` / `specPrompt`. Falls back to deterministic templates if `fallbackToHeuristic` is set. `stripCodeFences()` helper. |
| `publisher/Publisher.ts` | Writes files, groups commits by kind (`pages` / `tests` / `data` / `fixtures`), pushes branch `auto-playpilot/<feature>-<timestamp>`, opens PR with labels `['auto-generated', 'automation-tests']`. |
| `Orchestrator.ts` | `FrameworkIntegrationOrchestrator.run(input, options)` → **sync → analyze → ingest → plan → generate → publish**. Wires LLM client into planner + generator. |
| `cli.ts` | `npm run integrate -- --input <path> [--dry-run] [--feature <label>]`. |

### 4.2 `framework-generation/` — Bootstrap a brand-new framework

| Path | Responsibility |
| --- | --- |
| `types.ts` | `FrameworkTemplate = 'playwright-framework' | 'selenium-cucumber' | 'selenium-testng-framework'`. |
| `FrameworkGenerator.ts` | Two modes: `initEmpty: true` → `git init` + push to default branch; `initEmpty: false` → clone + feature branch + PR. Copies from `config/frameworks/offline-framework/<template>/` and does `{{VARIABLE}}` substitution on text files. |
| `cli.ts` | `npm run framework:generate -- --input <path>`. |

### 4.3 `llm/` — Multi-provider LLM layer (shared)

| Path | Responsibility |
| --- | --- |
| `MultiProviderLLMClient.ts` | `complete()` + `completeJson<T>()`. Routes to `azure-openai`, `openai`, `anthropic`, `google`, `ollama`, `foundry`. |
| `prompts.ts` | System base prompt + 4 task prompts: `similarTestPrompt`, `methodReusePrompt`, `pageObjectPrompt`, `specPrompt`. |

---

## 5. Decision Logic (per plan item)

```
score = jaccard(newTestSignature, existingTestSignature)

if score ≥ 0.85          → SKIP (duplicate of existing test)
elif 0.4 ≤ score < 0.85  → ask LLM (similarTestPrompt) → SKIP / UPDATE / APPEND / CREATE
else                     → CREATE

for each step needed:
  if method exists on a Page object → reuse
  if borderline               → ask LLM (methodReusePrompt)
  else                        → emit new method via pageObjectPrompt
```

`fallbackToHeuristic: true` in config means LLM failures degrade to the deterministic path instead of erroring out.

---

## 6. Configuration

`agents/auto-playpilot/config/project.config.json` (added blocks):

```jsonc
{
  "repository": {
    "provider": "github",            // github | azure-devops | gitlab | bitbucket
    "url": "https://github.com/your-org/your-test-automation-repo",
    "branch": "main",
    "tokenEnvVar": "GITHUB_TOKEN",
    "localPath": ".cache/target-repo"
  },
  "frameworkIntegration": {
    "enabled": true,
    "prLabels": ["auto-generated", "automation-tests"],
    "reviewers": [],
    "llm": {
      "enabled": true,
      "provider": "azure-openai",
      "endpoint": "https://your-resource.openai.azure.com",
      "deployment": "gpt-4o",
      "model": "gpt-4o",
      "apiVersion": "2024-08-01-preview",
      "apiKeyEnvVar": "AZURE_OPENAI_API_KEY",
      "temperature": 0.2,
      "maxTokens": 2048,
      "fallbackToHeuristic": true
    }
  }
}
```

`package.json` scripts added:

| Script | Command |
| --- | --- |
| `integrate` | `ts-node src/framework-integration/cli.ts` |
| `integrate:dry` | `ts-node src/framework-integration/cli.ts --dry-run` |
| `framework:generate` | `ts-node src/framework-generation/cli.ts` |
| `build` | `tsc -p .` |

`tsconfig.json`: added `resolveJsonModule`, `skipLibCheck`, `include`, `exclude`.

---

## 7. Examples

- `agents/auto-playpilot/examples/sample-input.json` — full CaseGeni + DataGeni payload for the integrate flow.
- `agents/auto-playpilot/examples/sample-framework-gen.json` — framework bootstrap payload.

---

## 8. Status

| Area | `agent-code-pack-2` | `NewZen/zense-ai-qi-demo` |
| --- | --- | --- |
| Frontend "Use Existing" enabled (both forms) | ✅ | ✅ |
| `framework-integration/` module | ✅ | ✅ |
| `framework-generation/` module | ✅ | ✅ |
| LLM multi-provider client + prompts | ✅ | ✅ |
| Updated `package.json` / `tsconfig.json` / `project.config.json` | ✅ | ✅ |
| Example inputs | ✅ | ✅ |
| Wired into running HTTP server (port 8002) | ❌ pending | ❌ pending |

---

## 9. How to Run

```bash
cd agents/auto-playpilot
npm install

# 1. Bootstrap a brand-new framework into a target repo
npm run framework:generate -- --input examples/sample-framework-gen.json

# 2. Integrate generated tests into an existing repo (dry run first)
export GITHUB_TOKEN=...        # or AZURE_DEVOPS_PAT, GITLAB_TOKEN, BITBUCKET_TOKEN
export AZURE_OPENAI_API_KEY=...
npm run integrate:dry -- --input examples/sample-input.json
npm run integrate     -- --input examples/sample-input.json
```

---

## 10. Open / Next Steps

1. **HTTP endpoint** on the running `autoplaypilot` server (port 8002) so the frontend "Use Existing" flow invokes the orchestrator directly instead of via CLI.
2. **Progress streaming** (SSE / websocket) to surface analyze → plan → generate → publish stages in the UI.
3. **PR preview** in UI before push.
4. **Local folder mode** for `RepoProvider` (skip clone/PR; write files in place) — interface is ready, provider implementation pending.
5. **Telemetry** of SKIP/CREATE/UPDATE/APPEND counts per run.
