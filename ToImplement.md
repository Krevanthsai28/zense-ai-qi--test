# ToImplement — ZenseAI.QI

Tracked backlog of features, fixes, and enhancements.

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

---

## Source Code → Test Case Generation (Detail — Item #1 & #6)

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

### Open questions
- Language support scope? (Start with Python + TypeScript/JS, expand later)
- Where does the indexer run — new agent or extension of existing agents?
- Security: sandboxing of local file reads, credential stripping from repos
- Token budget: large codebases need summarisation before LLM enrichment
