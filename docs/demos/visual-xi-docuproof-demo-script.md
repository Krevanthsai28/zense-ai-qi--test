# 🎬 ZensaAI.QI — Demo Voice-Over Script
### Visual Xi (Visual Detector) & DocuProof (PDF Validator)

---

## ⚙️ Before You Start (30-sec pre-flight — don't say this aloud)
- In **Integrations**, confirm a **Figma** token, an **LLM provider**, and (for the cloud-device demo) **TestMu AI** are connected — otherwise red/amber warning banners appear on the input screen.

---
---

# PART 1 — VISUAL XI (Visual Detector)

### 🎤 Opening (set the stage)
> "Now we are going to see **Visual Xi**. The problem it solves is simple but expensive: a designer hands over a Figma design and the developers build it, and then someone has to manually eyeball whether the live website actually *matches* the expected design. Visual Xi automates this review process. It takes the **Figma design as the source of truth**, opens the **live website**, and uses **AI plus image analysis** to tell you exactly where they differ — visually and in CSS and accessibility, and other insights. Let me show you."

---

## 1A. INPUT SCREEN

`[ON SCREEN: "Device Profile" card — point to the Desktop / Mobile toggle.]`

> "First, we should select what platform we are going to perform comparison. **Desktop** is a standard 1920×1080 browser viewport And mobile is interesting: I can either run a **responsive browser**, or run on a **real cloud device** — an actual Samsung Galaxy or iPhone — through our **TestMu AI** integration."


`[ON SCREEN: "Run Configuration" section — point to the three fields in Run 1.]`

> "Now the actual inputs. There are just three things per run:
> - An optional **Label** so we can name the run,
> - The **Figma Design URL** — I paste the link to the specific frame,
> - And the **Target Site URL** — the live page we want to check."

`[ON SCREEN: paste a Figma URL. Point to the green confirmation line "File: … | Node: …".]`

> "Watch this — the moment I paste the Figma link, it **parses out the file and the exact frame node** and confirms it in green. If I'd copied a link without selecting a specific frame, it would warn me right here — so we never kick off a bad run."

`[ON SCREEN: point to "+ Add Run", the "Upload Design Excel" button, and the "HTTP Authentication (optional)" toggle.]`

> "A few power-user touches: I can hit **'+ Add Run'** to compare several pages at once, or **'Upload Design Excel'** to bulk-import dozens of Figma-to-URL pairs from a spreadsheet — each row becomes one parallel run. There's also an optional **HTTP Authentication** toggle for staging sites behind a login."

`[ON SCREEN: hover the "Run Visual Detection" button.]`

> "And one thing worth calling out for the technical folks: I never enter my Figma token, my device credentials, or my AI key on this screen. Those live encrypted in our backend. So, we give the input like this — and click **Run Visual Detection**."

---

## 1B. WHILE IT'S PROCESSING — *the technical voice-over*
`[ON SCREEN: it advances to the "Running" step — a spinner, a live stage label, and a progress bar with a percentage.]`

> "Now while it runs, let me explain what's actually happening behind the scenes — because there's a lot. The progress bar you see is driven by **live server-sent events** streaming straight from the agent. Let me walk through each stage as it happens."

**Narrate these in time with the on-screen stage label and %:**

`[≈10% — stage: "Fetching Figma baseline…"]`
> "**Stage one — the Figma baseline.** Our backend securely injects the Figma token and calls the **Figma REST API**. It pulls down two things: the rendered **PNG of your design frame**, and the full **design metadata** — every color, font, spacing and style value in that frame. This becomes our 'source of truth', and we cache it so repeat runs are fast."

`[≈25% — stage: "Generating test code with AI…"]`
> "**Stage two — AI code generation.** This is the clever part. We feed that Figma metadata to the **LLM**, and it generates a **Playwright browser-automation test** on the fly, tailored to this page. We're not hard-coding test scripts — the AI writes them per design."

`[≈40% — stage: "Running visual tests…"]`
> "**next stage — execution.** Playwright now opens the **live website**, captures the **actual screenshot**, and does a **pixel-level comparison** against the Figma baseline. In the same pass it also runs an **accessibility audit** using axe-core, and a **broken-link health check** across the page."

`[≈80% — stage: "Running AI-powered design analysis…"]`
> "**Next stage, the most valuable — AI design analysis.** We hand both images to a **vision-capable AI model**, which acts like a senior design-QA reviewer. It produces six things: a plain-language **diff narration**, ready-to-apply **CSS fixes**, a **design-compliance score** against standards like WCAG and Material Design, **component-level matching**, **design-token drift** — are the colors and fonts off-brand — and an **accessibility gap** analysis comparing design intent to the live build."

`[≈100% — stage: "Analysis complete"]`
> "And we're done — it flips to the **Results** view. Every AI call's token usage is tracked per run, too. Let's look at what it found."

---

## 1C. RESULTS — walk every tab
`[ON SCREEN: the results area now shows six tabs: Summary · AI Analysis · Accessibility (axe) · Link Health · Neural Analysis · Playwright Report.]`

> "The results are organized into six tabs. Let me walk through each one."

### Tab 1 — Summary
`[ON SCREEN: click "Summary".]`
> "**Summary** is the executive view. Up top, the headline stats — **Total Tests, Passed, Failed, Duration** — and a clear **PASSED or FAILED** badge. Below that, four AI scores: **Visual Fidelity**, **Pixel Match percentage**, a **Compliance grade**, and an **Accessibility score**, all color-coded green-amber-red. Then a **side-by-side thumbnail** of Expected-Figma versus Actual-Live, and the top deviations, top accessibility issues, and top CSS fixes — so a stakeholder gets the whole story in one glance, with **Recommended Actions** at the bottom."

### Tab 2 — AI Analysis
`[ON SCREEN: click "AI Analysis"; point to its six sub-tabs.]`
> "**AI Analysis** is the deep dive, with its own six sub-tabs:
> - **Visual Diff** — the AI narrates each deviation: 'the hero heading is 32 pixels on live but 36 in Figma.'
> - **Compliance** — a scored, category-by-category audit you can expand.
> - **CSS Fixes** — and this is a developer favorite: it shows the **current CSS in red, the suggested fix in green**, and gives a **one-click 'Copy' combined patch** a developer can paste straight in.
> - **Components** — did the nav bar, the cards, the footer match? Each scored match, partial, or missing.
> - **Design Tokens** — are the brand colors, type, and spacing on-spec, or drifting?
> - And an **Accessibility narrative** comparing design intent to implementation."

### Tab 3 — Accessibility (axe)
`[ON SCREEN: click "Accessibility (axe)"; the tab badge shows the violation count.]`
> "This tab is **deterministic, DOM-based accessibility** from axe-core. The badge on the tab shows the violation count. You get a WCAG score, every **violation** with the exact failing element and HTML snippet, items that **need manual review**, and the checks that **passed** — filterable by severity: critical, serious, moderate, minor."

### Tab 4 — Link Health
`[ON SCREEN: click "Link Health".]`
> "**Link Health** crawls every link on the page and reports an HTTP-status **health score** — how many are healthy, redirecting, broken, or erroring. You can filter and search the full table. A quick way to catch dead links before customers do."

### Tab 5 — Neural Analysis  ⭐ *(the visual showpiece)*
`[ON SCREEN: click "Neural Analysis" — the Visual Comparison panel. Point to the five view-mode tabs: Side by Side, Slider, Diff Highlight, Onion Skin, Heatmap.]`
> "This is the section which everyone loves — the **visual comparison studio**. We render the Figma 'Expected' and the live 'Actual' and let you compare them five different ways."

`[Demo each mode live:]`
- `[Side by Side]` > "**Side by Side** — Expected on the left, Actual on the right."
- `[Slider — drag the handle]` > "**Slider** — I drag this handle to wipe between the two images and spot exactly where they diverge."
- `[Diff Highlight]` > "**Diff Highlight** — it paints the changed pixels and tells me the exact count that changed."
- `[Onion Skin — drag the opacity slider]` > "**Onion Skin** — and here we **overlay the two images and adjust the opacity** with this slider, so you can fade between the expected and the actual skin and see the difference bleed through. It's the most intuitive way to catch a few-pixel misalignment."
- `[Heatmap]` > "And **Heatmap** — a thermal view showing where the most change is concentrated."

`[ON SCREEN: point to the "Strict / Layout / Content" pills and the "Ignore Region" button.]`
> "I can also change the **match strictness** — **Strict** is pixel-perfect, **Layout** checks structure only, **Content** checks text and edges. And if there's a dynamic area I want to ignore — say a rotating banner — I click **'Ignore Region'** and draw a box over it, and it's excluded from the comparison."

### Tab 6 — Playwright Report
`[ON SCREEN: click "Playwright Report".]`
> "Finally, for the QA engineers, the **full native Playwright HTML report** is embedded right here, with an 'Open Full Screen' option — the complete technical test artifact, no context-switching."

> "So that's Visual Xi: from a Figma link to a complete, AI-reviewed visual, CSS, accessibility, and design-system audit of the live site."

---
---

# PART 2 — DOCUPROOF (PDF Validator)

### 🎤 Transition + Opening
> "The second agent solves a completely different but equally painful problem — **comparing documents**. Think invoices, financial statements, test reports, clinical summaries. Today people compare two PDF versions by hand, line by line, and they get fooled by things that *changed but don't matter* like a date, an invoice number, today's timestamp. So our **DocuProof** compares two PDFs intelligently — it **masks the noise** like dates and prices, finds the differences that **actually matter**, validates table structure, and gives you an **AI plain-language summary** of what changed."

---

## 2A. INPUT SCREEN
`[ON SCREEN: the DocuProof page — title "DocuProof", "Beta" badge, subtitle about uploading a baseline and candidate.]`

> "The concept is **baseline versus candidate** — the original document versus the new one."

`[ON SCREEN: point to the two upload zones — "Baseline PDF" and "Candidate PDF". Click "Load Sample".]`

> "I drop the **Baseline PDF** on the left and the **Candidate PDF** on the right. To keep this quick, I'll hit **'Load Sample'** — we ship realistic pairs: a **Monthly Invoice**, a **Test Execution Report**, a **Financial Statement**, and a **Clinical Summary**, each with deliberate changes baked in."

`[Pick the Invoice sample. It confirms "…sample loaded" and lists the dynamic fields.]`

> "I'll load the invoice. Notice it tells me which **dynamic fields** it'll exclude — prices, dates, invoice numbers."

`[ON SCREEN: "Comparison Mode" section — four cards: Strict, Layout, Content, Dynamic.]`

> "Next, **how strict should the comparison be?** Four modes:
> - **Strict** will do exact text match, for contracts and legal docs.
> - under **Layout** the section structure and headings must match, but values can differ.
> - **Content** will check semantic meaning, validated by the **LLM**. it's great for narrative reports.
> - **Dynamic** is full AI analysis with all exclusion tiers applied, for data-heavy documents.
> For this invoice I'll use **Dynamic**."

`[ON SCREEN: "Exclusion Presets" — point to the chips: Dates, Prices/Currency, Reference/IDs, Emails, Phones, Percentages, Page numbers.]`

> "Here's the smart part — **Exclusion Presets**. These are the 'don't flag this' rules. With one click I mask out **dates, prices, IDs, emails, phone numbers, percentages, page numbers**. So if only the invoice date or the total changed, DocuProof won't scream about it — because those are *expected* to be changed."

`[ON SCREEN: "Custom regex rules" — type an example, e.g. version numbers, and add it.]`

> "And if I have something domain-specific — say version numbers or a batch code — I add my own **custom regex rule** right here."

`[ON SCREEN: point to the "Knowledge" and the LLM model picker buttons top-right, then the "Compare PDFs" button.]`

> "Up top I can attach a **Knowledge Base** to give the AI domain context, and pick the **AI model**. Then — **Compare PDFs**."

---

## 2B. WHILE IT'S PROCESSING — *the technical voice-over*
`[ON SCREEN: the animated progress ring with a five-stage pipeline: Extract → Exclude → Diff → AI Analysis → Report.]`

> "Same as before, this is **streaming live from the backend** over server-sent events. Five stages — let me narrate them."

`[≈10% — "Extracting text"]`
> "**Extract** — using a PDF parsing engine, we pull the **text and table structure** out of every page of both documents — headers, columns, row counts."

`[≈25% — "Applying exclusion rules"]`
> "**Exclude** — now we apply those exclusion rules. Every date, price, and ID that matches a pattern gets **masked out** before we compare anything — this is what kills the false positives."

`[≈45% → 60% — "Computing text diff" → "Comparing table structures"]`
> "**Diff** — we run a precise **text diff** on the masked content to find added, removed, and changed lines. Then we separately **validate table structure** — did a column get added, did the column count or headers change — *without* getting distracted by the actual cell values."

`[≈75% — "Running AI analysis"]`
> "**AI Analysis** — in Content or Dynamic mode, we send both versions to the **LLM**, which writes a **plain-language summary** of the *meaningful* differences. And note — if a page is a **scanned image with no text layer**, we fall back to the **vision model for OCR** to read it."

`[≈90% → 100% — "Assembling report" → "Complete"]`
> "**Report** — everything is assembled into the final comparison, and we land on the results."

---

## 2C. RESULTS — walk every feature
`[ON SCREEN: results view replaces the form. Point to the status banner at the top.]`

> "Right at the top, the verdict: a green **'Documents are identical'** or a red **'Differences found'**, with the file names and page count — and a **'Download Report'** button that exports everything as a shareable Markdown file."

### Feature 1 — Side-by-Side Visual Diff (the showpiece)
`[ON SCREEN: the PDF Canvas Viewer — both PDFs rendered side by side.]`
> "This is the heart of it — the **side-by-side visual diff**. Baseline on the left, Candidate on the right, both **fully rendered as the real PDF pages**. The **changed text is highlighted in place** — **red on the baseline** for what was removed or changed, **green on the candidate** for what's new. The two panels **scroll in sync**, and I can **zoom** and set the **viewer height**. Critically, the highlighting is **word-level** — it only lights up text that genuinely changed, so unchanged shared content stays clean."

### Feature 2 — Diff Metrics
`[ON SCREEN: the three metric cards.]`
> "Three quick metrics — **Lines Added**, **Lines Removed**, and **Unchanged** — the at-a-glance magnitude of the change."

### Feature 3 — AI Semantic Summary
`[ON SCREEN: the "AI Semantic Summary" card.]`
> "Then the **AI Semantic Summary** — instead of making a human read a raw diff, the AI explains it in business language: for this invoice, something like 'a new service line item was added and the total increased, while the invoice date and reference number changed as expected.' That's the difference between *data* and *insight*."

### Feature 4 — Table Structure Validation
`[ON SCREEN: the "Table Structure Validation" card.]`
> "**Table Structure Validation** flags structural changes specifically — for example, 'Table 1: column count changed from 3 to 4' — or confirms there are none. This catches schema-level changes that a plain text diff would miss."

### Feature 5 — Smart Exclusion Rules Applied
`[ON SCREEN: the "Smart Exclusion Rules Applied" card with the rule pills.]`
> "For transparency and audit, we list exactly **which exclusion rules were applied** — so a reviewer knows precisely what was masked and why something wasn't flagged."

### Feature 6 — Text Diff (expandable)
`[ON SCREEN: expand the "Text Diff" section.]`
> "And for anyone who wants the raw detail, the full **unified text diff** is here on demand — color-coded, green for additions, red for removals — the complete line-by-line evidence behind the summary."

> "So DocuProof turns a tedious, error-prone manual document review into a few seconds of intelligent, noise-filtered comparison with an AI explanation and a downloadable audit trail."

---
---

## 🎤 Closing (tie it together)
> "So to summarize — **Visual Xi** guarantees what we *ship* matches what we *designed*, down to the pixel, the CSS, and accessibility. **DocuProof** guarantees our *documents* are correct, intelligently ignoring the noise. Both follow the same platform pattern: a clean input screen, **all credentials encrypted server-side**, **live-streaming AI processing**, and rich, drill-down results. And both are just two of the agents in the ZensaAI.QI pipeline — each one replacing hours of manual QA with minutes of AI-driven analysis."

---

## 🧭 Quick cue-cards (glance reference while presenting)

| | **Visual Xi** | **DocuProof** |
|---|---|---|
| **On-screen title** | "Visual Xi" | "DocuProof" (Beta) |
| **Input** | Device → Figma URL + Target URL | Baseline PDF + Candidate PDF |
| **Processing stages** | Baseline → AI Codegen → Env → Playwright → Parse → AI Analysis | Extract → Exclude → Diff → AI Analysis → Report |
| **Results tabs/features** | Summary · AI Analysis · Accessibility (axe) · Link Health · Neural Analysis · Playwright Report | Side-by-side diff · Metrics · AI Summary · Table Validation · Exclusions · Text Diff |
| **"Wow" moment** | **Onion Skin** opacity slider (Neural Analysis tab) | **Side-by-side** red/green in-place highlighting |

---

## 📋 Appendix — exact backend processing stages (for Q&A accuracy)

### Visual Xi — SSE `progress` events (agent service, port 8013)
| Stage key | Message | % | What happens technically |
|---|---|---|---|
| `baseline` | "Fetching Figma baseline..." | 10 | Figma REST API: download frame PNG + node metadata; cache baseline |
| `codegen` | "Generating test code with AI..." | 25 | LLM generates a tailored Playwright spec from Figma metadata |
| `env` | "Preparing test environment..." | 35 | Build browser env (viewport/scale/thresholds) or wire TestMu AI cloud device |
| `playwright` | "Running visual tests..." | 40 | Capture live screenshot, pixel diff vs baseline, axe-core a11y, link health |
| `parsing` | "Parsing test results..." | 70 | Collect expected/actual/diff images, stats, axe + link reports |
| `analysis` | "Running AI-powered design analysis..." | 80 | Vision LLM: diff narration, CSS fixes, compliance, components, tokens, a11y gaps |
| `completed` | "Analysis complete" | 100 | Persist run + token usage; stream final result |

### DocuProof — SSE `progress` events (agent service, `pdf-validator`, transport SSE)
| Message | % | What happens technically |
|---|---|---|
| "Extracting text" | 10 | pdfplumber: extract text + table structure (headers, row counts) per page |
| "Applying exclusion rules" | 25 | Mask preset + custom regex matches → `<<<EXCLUDED>>>` before diffing |
| "Computing text diff" | 45 | `difflib` unified diff on masked text (added/removed/changed lines) |
| "Comparing table structures" | 60 | Compare table count, column count, header text — not cell values |
| "Running AI analysis" | 75 | LLM semantic summary (Content/Dynamic modes); vision-LLM OCR fallback for scanned pages |
| "Assembling report" | 90 | Build final payload (status, text_diff, table_issues, ai_summary, exclusions) |
| "Complete" | 100 | Emit `result` then `done` |

> **Platform architecture talking point:** Frontend → **Common Backend** (Bearer JWT) → agent service. The browser never sees raw secrets — the Common Backend resolves the tenant's encrypted Figma token, TestMu AI credentials, and LLM key just-in-time and injects them server-side into the upstream request.
