# PromptHub Assistant Tab — Implementation Plan

## Overview

A conversational chat tab added **before the Library tab** in QI PromptHub. The user describes what they want in natural language, the system matches it to the prompt library, collects variable inputs conversationally (GHCP-style), runs the prompt through the configured LLM + Knowledge Base, and streams the response — all within the platform.

---

## Tab Order (Updated)

```
[Assistant]  [Library]  [Playground]  [Community]  [Packs]
```

Tab value: `"assistant"` | Display label: **"Assistant"** | Icon: `Bot` (lucide-react)

---

## User Flow

```
User types natural language intent
        ↓
[MATCHING] — keyword/tag search against prompt library
        ↓
[SUGGESTING] — show top 3 matched prompts as cards
               each card: title, category, description, [View Template] [Use This]
        ↓
User selects a prompt
        ↓
[COLLECTING_VARS] — bot asks each PromptVariable one at a time
                    select options shown as clickable chips
                    text inputs shown as inline input boxes
                    user can skip (uses default) or answer
        ↓
[RUNNING] — prompt rendered with filled variables + KB context injected
            streamed via llmComplete() → token-by-token in chat bubble
        ↓
[DONE] — response rendered as markdown
         action buttons: [Copy] [Run Again] [Open in Playground] [Save to KB]
         user can type a new message to start again
```

---

## State Machine

```typescript
type AssistantState =
  | 'idle'
  | 'matching'
  | 'suggesting'          // showing matched prompt cards
  | 'preview'             // user clicked "View Template"
  | 'collecting_vars'     // asking variables one by one
  | 'confirming'          // all vars filled — show summary before running
  | 'running'             // LLM streaming in progress
  | 'done';               // response complete
```

---

## Chat Message Types

```typescript
type MessageRole = 'user' | 'assistant' | 'system';

interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;                    // markdown text
  type: 'text' | 'prompt_cards' | 'variable_ask' | 'result' | 'error';
  promptCards?: Prompt[];             // for 'prompt_cards' type
  variableAsk?: {                     // for 'variable_ask' type
    variable: PromptVariable;
    promptTitle: string;
    varIndex: number;
    totalVars: number;
  };
  streaming?: boolean;                // true while tokens are arriving
  timestamp: Date;
}
```

---

## Intent Matching — Keyword/Tag Approach

No LLM call required. Fast and deterministic.

```typescript
function matchPrompts(userMessage: string, prompts: Prompt[]): Prompt[] {
  const query = userMessage.toLowerCase();
  const tokens = query.split(/\s+/);

  return prompts
    .map(p => {
      let score = 0;
      // Title match (highest weight)
      if (p.title.toLowerCase().includes(query)) score += 10;
      tokens.forEach(t => {
        if (p.title.toLowerCase().includes(t)) score += 3;
        if (p.description.toLowerCase().includes(t)) score += 2;
        if (p.tags.some(tag => tag.includes(t))) score += 2;
        if (p.category.includes(t)) score += 1;
      });
      return { prompt: p, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(x => x.prompt);
}
```

**Keyword aliases to add** (user speaks naturally, not in prompt taxonomy terms):

| User says | Maps to |
|---|---|
| "test plan" | `test-strategy` category |
| "migrate selenium" | `framework-migration` |
| "bdd", "gherkin", "feature file" | `bdd-scenarios` |
| "security", "owasp" | `security` |
| "performance", "load test" | `performance` |
| "api test" | `api-testing` |
| "test data" | `test-data` |
| "accessibility", "wcag" | `accessibility` |

---

## Variable Collection — Conversational Loop

```
promptVariables = selectedPrompt.variables  // e.g. [{key: DOMAIN}, {key: APP_TYPE}, ...]
currentVarIndex = 0

for each variable:
  if variable.type === 'select':
    bot asks: "What {variable.label}?"
    renders: clickable chip buttons for each option
    default chip highlighted

  if variable.type === 'text':
    bot asks: "What {variable.label}?"
    renders: inline text input with placeholder = variable.default

  user responds → store in variableValues[variable.key]
  move to next variable

when all vars collected:
  bot shows summary card of all filled values
  [Run Now] button
```

---

## LLM Execution

Uses existing `llmComplete()` from `lib/llmClient.ts`. Same pattern as Playground tab.

```typescript
async function runAssistant() {
  const rendered = getRenderedPrompt();       // existing function — substitutes {{VAR}} 
  const withKb = kbRetrievedContent
    ? `${rendered}\n\n---\n**Knowledge Base Context:**\n${kbRetrievedContent}`
    : rendered;

  // Stream token by token into the last chat message
  const result = await llmComplete({
    providerCode: FE_TO_BACKEND_PROVIDER[llmPicker.providerId],
    model: llmPicker.model,
    temperature: llmPicker.temperature,
    maxTokens: 4096,
    messages: [
      { role: 'system', content: 'You are an expert QA engineering assistant.' },
      { role: 'user', content: withKb },
    ],
  });
}
```

> **Note:** `llmComplete()` currently returns the full response in one call. To get token-by-token streaming in the chat bubble, we either:
> - Use the existing `/api/llm/complete` endpoint with SSE (check if it supports streaming), or
> - Simulate streaming by chunking the response on the client side (simpler, acceptable UX)

---

## LLM + KB Picker Placement

Shown at the top of the Assistant tab as a collapsed/expandable config bar — same pattern as Payment Rails agent:

```
┌─────────────────────────────────────────────────────────┐
│ 🤖  LLM: [Gemini 3.1 Pro ▼]  KB: [CHC Banking ▼]  [⚙] │
└─────────────────────────────────────────────────────────┘
```

Uses:
- `LLMProviderModelPicker` component (already imported in page.tsx)
- `selectedKbProject` + KB retrieval logic (already exists in page.tsx)

---

## Files to Create / Modify

### New file
```
frontend/src/app/(dashboard)/prompt-hub/AssistantTab.tsx
```
Self-contained component. Receives:
- `llmPicker` + `setLlmPicker` (LLM config)
- `kbProjects` + `selectedKbProject` + `setSelectedKbProject` (KB config)
- `kbRetrievedContent` (injected KB context, fetched when prompt is selected)

### Modified file
```
frontend/src/app/(dashboard)/prompt-hub/page.tsx
```
Changes:
1. Add `"assistant"` to `activeTab` initial value
2. Add `<TabsTrigger value="assistant">` before Library trigger
3. Add `<TabsContent value="assistant">` rendering `<AssistantTab />`
4. Pass shared state (llmPicker, kbProjects, etc.) as props

---

## AssistantTab Component Structure

```
<AssistantTab>
  ├── Config Bar (LLMProviderModelPicker + KB selector) — collapsed by default
  ├── Chat Thread (scrollable)
  │   ├── WelcomeMessage (shown when messages = [])
  │   ├── UserBubble
  │   ├── AssistantBubble (text | prompt_cards | variable_ask | result)
  │   │   ├── PromptCardList (when type = 'prompt_cards')
  │   │   │   └── PromptCard × 3 ([View Template] [Use This])
  │   │   ├── VariableAskMessage (when type = 'variable_ask')
  │   │   │   ├── SelectChips (for select variables)
  │   │   │   └── InlineTextInput (for text variables)
  │   │   └── ResultMessage (when type = 'result' — markdown rendered)
  │   └── StreamingIndicator (animated dots while running)
  └── InputBar
      ├── Textarea (user message)
      └── SendButton
```

---

## Welcome Message (shown on load)

```
Hi! I'm your QI Prompt Assistant.

Tell me what you want to do — for example:
  • "Generate a test plan for a banking API"
  • "Create BDD scenarios for a login feature"
  • "Write a security test plan"
  • "Migrate Selenium tests to Playwright"

I'll find the right prompt, ask you a few questions, then run it through your configured LLM.
```

---

## Suggested Quick-Start Chips (shown below welcome)

```
[Test Plan]  [BDD Scenarios]  [API Tests]  [Security]  [Selenium → Playwright]  [Test Data]
```

Clicking a chip triggers matching as if the user typed that text.

---

## Post-Run Actions

After response is streamed:
```
[📋 Copy]  [🔄 Run Again with Different Inputs]  [🎮 Open in Playground]  [💾 Save to KB]
```

---

## What This Replicates from GHCP

| GHCP Behaviour | PromptHub Assistant Equivalent |
|---|---|
| `/generate-tests` slash command | Natural language intent → prompt match |
| GHCP asks for input parameters inline | Variable collection one-by-one in chat |
| Response streamed in IDE | Response streamed in browser chat bubble |
| Model locked to GitHub catalog | Any LLM via Azure Foundry / Gemini / Claude |
| No KB grounding | KB-grounded with CHC BRDs and domain rules |
| IDE only | Browser — accessible to BAs, QA leads, non-devs |

---

## Decisions — Confirmed ✓

| # | Decision | Confirmed |
|---|---|---|
| 1 | Streaming approach | **Client-side simulation** — chunk the response on receipt; simpler, no backend change needed. Upgrade to real SSE in a future iteration. |
| 2 | Variable collection | **One at a time conversationally** — bot asks each variable as a separate chat message; select variables shown as clickable chips, text variables as inline input. |
| 3 | Tab name | **"Assistant"** |
| 4 | Matched prompts shown | **Top 3 cards** — title, category badge, description snippet, [View Template] [Use This] |
| 5 | Save to KB endpoint | **`/api/kb/proxy/documents`** — same endpoint used by SaveToKBPanel |

---

## Status: ✅ Ready for Implementation

All decisions confirmed. Implementation starts with `AssistantTab.tsx`, then wires into `page.tsx`.

| Task | Effort |
|---|---|
| `AssistantTab.tsx` component (chat UI + state machine) | ~4–6 hrs |
| Intent matching function | ~30 min |
| Variable collection loop | ~1–2 hrs |
| LLM execution + streaming wiring | ~1 hr (reuse existing) |
| `page.tsx` tab integration | ~30 min |
| Polish (markdown rendering, chips, animations) | ~1–2 hrs |
| **Total** | **~8–12 hrs** |
