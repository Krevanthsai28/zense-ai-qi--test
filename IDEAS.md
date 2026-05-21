# IDEAS — ZenseAI.QI

Unified backlog of features, fixes, enhancements, and design notes.
Replaces the prior `ToImplement.md` and the repo-memory `todos.md`.

---

## Payments Rail QE

| # | Item | Priority | Status |
|---|------|----------|--------|
| 1 | **Source Code → Test Case Generation** — Read application source from local folder or Git repo, analyse code paths/business logic, and auto-generate test scenarios grounded in actual implementation | High | Planned |
| 2 | **Export scenarios** — Download generated scenarios as CSV / JSON / Gherkin `.feature` files | Medium | Not started |
| 3 | **Save to Knowledge Base** — One-click save of generated user story + scenarios back to KB for reuse | Medium | Not started |
| 4 | **Multi-region in single run** — Generate scenarios for SA + US simultaneously with diff markers | Low | Not started |
| 5 | **Chat history persistence** — Save/restore conversation turns across page reloads (localStorage or backend) | Medium | Not started |

---

## Platform-wide

| # | Item | Priority | Status |
|---|------|----------|--------|
| 6 | **Source Code Analysis Agent (new)** — Standalone agent that reads a codebase (local path or Git clone), builds a function/class map, and feeds structured context to downstream agents (DeepSpeci, CaseGeni, Payments Rail) | High | Planned |
| 7 | **Register missing agents in frontend catalogue** — `accessibility-intelligence`, `game-xi`, `insights360` are seeded in backend but missing from `available-agents.ts` | Medium | Not started |
| 8 | **Register `test-reviewer` in backend seed** — Frontend has it but backend doesn't seed it | Low | Not started |
| 9 | **RIA agent registration** — Backend exists at port 8010 but not registered in frontend or backend seed | Low | Not started |
| 10 | **Defect Intelligence port consolidation** — Clarify canonical backend: `other-agents:8003` vs dedicated `defect-intelligence:8011` | Medium | Not started |
| 11 | **KB duplicate Global entry (other agents)** — Same `external_id`/`id` mapping fix needed for agents that go through their own proxies (casegeni, auto-playpilot, secure-xi, perf-xi, game-xi) — verify each proxy normalises fields | Low | Not started |
| 12 | **Accessibility audit output gitignore** — `agents/Accessibility/projects/` and `agents/Accessibility/reports/` are generated output but not in `.gitignore` | Low | Not started |
| 13 | **Parallel agent execution in pipelines** — Independent agents (Secure-Xi, Perf-Xi, Accessibility) currently require separate pipelines; introduce `parallel: true` / `runAfter: string[]` on `PipelineAgent` + parallel-aware dispatcher | High | Planned |
| 14 | **Knowledge Base RAG wiring — fill gaps** — Wire remaining agents to KB service at `agents/knowledge/` (:8009) | High | Planned |

---

## Source Code → Test Case Generation (Detail — Items #1 & #6)

### Concept

Allow users to point at their application source code and have agents generate test scenarios grounded in the actual implementation — not just requirements text.

### Input modes
- **Local folder path** — user provides a path on their machine; backend reads files
- **Git repo URL** — backend clones/shallow-fetches the repo and indexes it
- **File upload** — drag-and-drop source files into the workspace

### Proposed flow
1. User provides repo URL or folder path + optional focus area (e.g. "payment processing module")
2. **Code Indexer** scans the codebase → extracts functions, classes, routes, DB models, API endpoints
3. **Context Builder** identifies business logic, branching, error handling, edge cases
4. **Test Generator** (can be Payments Rail, CaseGeni, or DeepSpeci) receives structured code context → generates Given/When/Then scenarios grounded in real code paths
5. **Gap Analyser** compares generated scenarios against existing test suites (if uploaded)

### Implementation options (May-2026 discussion)
- **Option A** — New dedicated agent (`code-casegeni` / `CodeGen-Xi`) on a new port. Clean separation; 11th agent to maintain.
- **Option B** — Extend CaseGeni with `input_type: "spec" | "source"` on its existing endpoint. Fastest; mixed concerns.
- **Option C (recommended)** — New endpoint `/generate/source/stream` inside CaseGeni, separate graph, shared utilities. Single deployment unit, clear separation.

### MVP scope (Option C)
- Accept `{ files: [{path, content}], framework, language }`
- tree-sitter parse → function list
- Per-symbol LLM generation with KB context
- Frameworks phase 1: TS/JS (Jest, Vitest), Python (pytest)
- Frontend: new "Source Code" tab in CaseGeni workspace
- Output: per-function generated test, copy/download

### Phase 2
- Coverage-gap analysis vs existing tests (parse existing test files)
- GitHub repo import via existing integrations
- Sandboxed validation run (confirm tests parse/compile)
- PR creation via GitHub integration

### Pipeline placement
```
Source Code Input → Code-CaseGeni → Defect Intelligence
                                  → Test Optimization
```
Spec-driven and code-driven branches converge at Defect Intelligence for unified reporting.

### Open questions
- Language support scope? (Start with Python + TypeScript/JS, expand later)
- Where does the indexer run — new agent or extension of existing agents?
- Security: sandboxing of local file reads, credential stripping from repos
- Token budget: large codebases need summarisation before LLM enrichment

---

## Parallel Agent Execution (Detail — Item #13)

- Pipeline model is currently a linear ordered list. Independent agents (Secure-Xi, Perf-Xi, Accessibility) must be added as separate pipelines.
- For "full coverage" templates (e.g. Loan Origination + Security), we currently split into two templates rather than one chain.
- **Future work**: introduce a `parallel: true` (or `runAfter: string[]`) field on `PipelineAgent` and a parallel-aware dispatcher.
- **Easiest path** — Option C from the May-2026 discussion: mark independent agents in the registry, then have the runner fire them concurrently with the main chain.

### Templates to merge once parallelism lands
- `tpl-bfsi-loan-origination` + `tpl-bfsi-loan-security` → one pipeline w/ parallel Secure-Xi
- `tpl-mcs-ecom-checkout` + `tpl-mcs-ecom-performance` → one pipeline w/ parallel Perf-Xi
- `tpl-hls-ehr-hipaa` (Secure-Xi + Accessibility) currently chains them sequentially; should also be parallel

---

## Knowledge Base RAG Wiring (Detail — Item #14)

KB service runs at `agents/knowledge/` on :8009.

### Wired ✅
deepspeci, casegeni, auto-playpilot, Accessibility, game-xi, perf-xi, ria, defect-intelligence, payments-rail

### Gaps ❌
- **secure-xi** — no KB client. Highest impact: security findings benefit from project context (past CVEs, threat models). Wire next.
- **other-agents** (:8003 — Defect / Predictive / TestOpt / KnowledgeGraph) — no KB client in `src/agents/` or `src/app/api/`. Add Node KB client and inject into LLM calls.
- **visual-detector** — no KB client. Could pull UI/brand guidelines from KB.
- **datageni** — no client file found; confirm + add if missing.

### Inconsistency to fix
Env var names vary across agents: `KB_BASE_URL`, `KB_SERVICE_URL`, `KNOWLEDGE_SERVICE_URL`, `KB_API_URL`. **Standardize to `KB_BASE_URL`.**
