/**
 * flow-preview.js — Test flow preview orchestrator.
 *
 * Walks the manual test-case steps against a live `appUrl` using Playwright,
 * driven by an LLM that interprets each natural-language step into a concrete
 * page action (click / fill / goto / press / etc.). For every step we capture:
 *
 *   - before/after screenshot (with locator highlight overlay)
 *   - the locator we used
 *   - status (success / error / skipped) + duration
 *   - optional console + network signals (captured for the whole test)
 *
 * Artifacts are written under a scoped directory so standalone and pipeline
 * runs never collide:
 *
 *   <base>/standalone/<configId>/
 *   <base>/pipeline/<projectId>/<pipelineRunId>/<configId>/
 *
 * The third-tab UI in GenerationResult reads the resulting manifest.
 *
 * NOTE: This module is intentionally framework-agnostic — it does NOT run the
 * generated Playwright/Cypress/etc. test files. It re-interprets the original
 * test-case steps so a preview can be produced for any target framework
 * (including code-conversion mode where the generated code may not run yet).
 */

const fs = require('fs');
const path = require('path');
const { chromium, firefox, webkit } = require('playwright');
const llm = require('./llm');

// ── Defaults & limits ────────────────────────────────────────
const DEFAULTS = {
  browser: 'chromium',
  viewport: { width: 1280, height: 800 },
  perStepTimeoutMs: 15_000,
  navTimeoutMs: 30_000,
  maxStepsPerTest: 25,
  maxTests: 10,
  // Soft budget: total LLM "act" calls across the whole preview run. Stops
  // walking further tests once exceeded.
  maxLlmCalls: 100,
};

// ── In-process job tracking ──────────────────────────────────
/** @type {Map<string, PreviewJob>} */
const activeJobs = new Map();

/**
 * @typedef {Object} PreviewJob
 * @property {string} id              `${scopeKey}::${configId}`
 * @property {'idle'|'running'|'complete'|'error'|'cancelled'} status
 * @property {number} startedAt
 * @property {number=} completedAt
 * @property {number} stepsTotal
 * @property {number} stepsDone
 * @property {number} testsTotal
 * @property {number} testsDone
 * @property {string=} currentTestTitle
 * @property {string=} currentStepText
 * @property {string=} error
 * @property {Set<(evt:any)=>void>} listeners
 * @property {AbortController=} abortController
 */

/**
 * Resolve the on-disk root for preview artifacts based on scope headers or
 * query params (EventSource can't set headers, so SSE endpoints fall back to
 * `?projectId=...&pipelineRunId=...`).
 *
 *   - standalone (no scope)      → <baseDir>/standalone/<configId>
 *   - pipeline (both supplied)   → <baseDir>/pipeline/<projectId>/<runId>/<configId>
 *
 * Returns both the directory and a stable scopeKey for in-memory job lookup.
 */
function resolveScope(baseDir, configId, req) {
  const headerProject = req && req.get ? req.get('x-project-id') : null;
  const headerRun = req && req.get ? req.get('x-pipeline-run-id') : null;
  const queryProject = req && req.query ? req.query.projectId : null;
  const queryRun = req && req.query ? req.query.pipelineRunId : null;
  const projectId = sanitizeId(headerProject || queryProject);
  const runId = sanitizeId(headerRun || queryRun);
  const safeConfigId = sanitizeId(configId);

  if (projectId && runId) {
    return {
      scope: 'pipeline',
      projectId,
      pipelineRunId: runId,
      dir: path.join(baseDir, 'pipeline', projectId, runId, safeConfigId),
      scopeKey: `pipeline:${projectId}:${runId}:${safeConfigId}`,
      relUrl: `/api/preview/files/pipeline/${projectId}/${runId}/${safeConfigId}`,
    };
  }
  return {
    scope: 'standalone',
    dir: path.join(baseDir, 'standalone', safeConfigId),
    scopeKey: `standalone:${safeConfigId}`,
    relUrl: `/api/preview/files/standalone/${safeConfigId}`,
  };
}

function sanitizeId(value) {
  if (!value || typeof value !== 'string') return '';
  // Allow letters, digits, hyphen, underscore, dot. Reject path-traversal.
  return value.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 128);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ── Public API ────────────────────────────────────────────────

/**
 * Start a preview job. Returns immediately with the job descriptor; progress
 * is streamed via `subscribe()` and the final manifest is written to disk.
 */
function startPreview({
  baseDir,
  configId,
  req,
  appUrl,
  credentials,
  testCases,           // [{ id, title, steps: [{ text, index }] }, ...]
  flowPreviewConfig,   // FlowPreviewConfig (see types/index.ts)
  llmRequestConfig,    // for llm.configure()
}) {
  const cfg = { ...DEFAULTS, ...(flowPreviewConfig || {}) };
  const scope = resolveScope(baseDir, configId, req);
  const jobId = scope.scopeKey;

  const existing = activeJobs.get(jobId);
  if (existing && existing.status === 'running') {
    return { ok: false, error: 'Preview already running for this config', jobId };
  }

  // Cap test count
  const cappedTests = (testCases || []).slice(0, cfg.maxTests);
  const totalSteps = cappedTests.reduce(
    (acc, t) => acc + Math.min((t.steps || []).length, cfg.maxStepsPerTest),
    0,
  );

  const job = {
    id: jobId,
    status: 'running',
    startedAt: Date.now(),
    stepsTotal: totalSteps,
    stepsDone: 0,
    testsTotal: cappedTests.length,
    testsDone: 0,
    listeners: new Set(),
    abortController: new AbortController(),
  };
  activeJobs.set(jobId, job);

  ensureDir(scope.dir);
  ensureDir(path.join(scope.dir, 'tests'));

  // Configure LLM for this run
  if (llmRequestConfig) {
    try { llm.configure(llmRequestConfig); } catch (e) {
      console.warn('[flow-preview] llm.configure failed:', e.message);
    }
  }

  // Fire-and-forget — don't await; the caller is hitting an SSE endpoint.
  walkAll({ job, scope, appUrl, credentials, cappedTests, cfg })
    .then(() => finalizeJob(job, scope, 'complete'))
    .catch((err) => {
      console.error('[flow-preview] job failed:', err);
      job.error = err.message || String(err);
      finalizeJob(job, scope, 'error');
    });

  return { ok: true, jobId, scope };
}

/** Subscribe to live progress events. Returns an unsubscribe function. */
function subscribe(jobId, listener) {
  const job = activeJobs.get(jobId);
  if (!job) return () => {};
  job.listeners.add(listener);
  // Replay current snapshot so the new subscriber catches up.
  try { listener({ type: 'snapshot', job: snapshotJob(job) }); } catch {}
  return () => job.listeners.delete(listener);
}

/** Find the current/last job for a scope, even if it's already finished. */
function getJob(jobId) {
  return activeJobs.get(jobId) || null;
}

/** Cancel an in-flight job. */
function cancel(jobId) {
  const job = activeJobs.get(jobId);
  if (!job || job.status !== 'running') return false;
  job.status = 'cancelled';
  try { job.abortController && job.abortController.abort(); } catch {}
  emit(job, { type: 'status', status: 'cancelled' });
  return true;
}

/** Read the manifest from disk. */
function readManifest(scopeDir) {
  const file = path.join(scopeDir, 'manifest.json');
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// ── Internal: orchestration ──────────────────────────────────

async function walkAll({ job, scope, appUrl, credentials, cappedTests, cfg }) {
  const browserType = pickBrowser(cfg.browser);
  const recordVideo = cfg.recordVideo === true;
  const browser = await browserType.launch({ headless: true });

  const tests = [];
  let llmCallCount = 0;

  try {
    for (let testIdx = 0; testIdx < cappedTests.length; testIdx++) {
      if (job.status !== 'running') break;
      if (llmCallCount >= cfg.maxLlmCalls) {
        emit(job, { type: 'log', message: `Hit max LLM budget (${cfg.maxLlmCalls}); stopping.` });
        break;
      }

      const tc = cappedTests[testIdx];
      job.currentTestTitle = tc.title;
      emit(job, { type: 'test-start', index: testIdx, title: tc.title });

      const testDirName = sanitizeId(tc.id || `t${testIdx}`);
      const testDir = path.join(scope.dir, 'tests', testDirName);
      ensureDir(testDir);
      ensureDir(path.join(testDir, 'steps'));

      const contextOptions = {
        viewport: cfg.viewport || DEFAULTS.viewport,
        ignoreHTTPSErrors: true,
      };
      if (recordVideo) {
        contextOptions.recordVideo = { dir: testDir, size: cfg.viewport || DEFAULTS.viewport };
      }

      const context = await browser.newContext(contextOptions);
      const page = await context.newPage();
      const networkLog = [];
      const consoleLog = [];

      if (cfg.captureAppSignals) {
        page.on('console', (msg) => {
          consoleLog.push({
            type: msg.type(),
            text: msg.text(),
            time: Date.now(),
          });
        });
        page.on('request', (req) => {
          if (!isPageNavigation(req.url())) return;
          networkLog.push({ phase: 'request', url: req.url(), method: req.method(), time: Date.now() });
        });
        page.on('response', (res) => {
          if (!isPageNavigation(res.url())) return;
          networkLog.push({ phase: 'response', url: res.url(), status: res.status(), time: Date.now() });
        });
      }

      const testResult = {
        id: tc.id || null,
        dirName: testDirName,
        index: testIdx,
        title: tc.title,
        status: 'running',
        startedAt: Date.now(),
        steps: [],
        videoFile: null,
      };

      // Detect whether the FIRST step is a "navigate to URL" instruction. If
      // it is, we skip the implicit navigation so the user sees a real
      // before→after transition (blank page → app loaded) for that step. For
      // every other case we still do an implicit navigation so subsequent
      // action steps have a page to operate on.
      const firstStepText = ((tc.steps || [])[0] || {}).text || '';
      const firstStepIsNavigation = /\b(navigate|open|visit|launch|go to)\b/i.test(
        firstStepText,
      ) && /\b(url|app|application|site|page|browser|homepage|home page)\b/i.test(
        firstStepText,
      );

      if (!firstStepIsNavigation) {
        try {
          await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: cfg.navTimeoutMs });
        } catch (err) {
          emit(job, { type: 'log', message: `Navigation failed: ${err.message}` });
          testResult.status = 'error';
          testResult.error = `Failed to load appUrl: ${err.message}`;
          await closeContextSafe(context);
          tests.push(testResult);
          continue;
        }

        // Auto-login is OPT-IN. Defaults to off so tests that explicitly need
        // a logged-out state (e.g. "blank credentials show validation") aren't
        // sabotaged by an auto-login pre-step. Enable via `flowPreview.autoLogin`.
        if (cfg.autoLogin === true && credentials && credentials.username && credentials.password) {
          try { await attemptLogin(page, credentials); } catch (e) {
            emit(job, { type: 'log', message: `Login attempt failed: ${e.message}` });
          }
        }
      }

      const cappedSteps = (tc.steps || []).slice(0, cfg.maxStepsPerTest);
      for (let stepIdx = 0; stepIdx < cappedSteps.length; stepIdx++) {
        if (job.status !== 'running') break;
        if (llmCallCount >= cfg.maxLlmCalls) break;

        const step = cappedSteps[stepIdx];
        job.currentStepText = step.text;
        emit(job, {
          type: 'step-start',
          testIndex: testIdx,
          stepIndex: stepIdx,
          text: step.text,
        });

        const stepResult = await walkStep({
          page,
          step,
          stepIdx,
          testDir,
          cfg,
          appUrl,
          highlightLocators: cfg.highlightLocators !== false,
        });
        // Each step may execute multiple actions (e.g. "Enter valid credentials
        // and click Login" → fill user + fill pass + click). Charge the LLM
        // budget only once per step but track action count for cost telemetry.
        llmCallCount++;
        testResult.steps.push(stepResult);
        job.stepsDone++;

        emit(job, {
          type: 'step-end',
          testIndex: testIdx,
          stepIndex: stepIdx,
          status: stepResult.status,
          stepsDone: job.stepsDone,
          stepsTotal: job.stepsTotal,
        });

        // If a step errors, continue to the next step (best-effort flow).
      }

      // Optional narrative
      if (cfg.generateNarrative !== false && testResult.steps.length > 0) {
        try {
          testResult.narrative = await generateNarrative(testResult);
        } catch (e) {
          emit(job, { type: 'log', message: `Narrative generation failed: ${e.message}` });
        }
      }

      if (cfg.captureAppSignals) {
        fs.writeFileSync(path.join(testDir, 'network.json'), JSON.stringify(networkLog, null, 2));
        fs.writeFileSync(path.join(testDir, 'console.json'), JSON.stringify(consoleLog, null, 2));
        testResult.appSignals = {
          networkFile: 'network.json',
          consoleFile: 'console.json',
          networkCount: networkLog.length,
          consoleCount: consoleLog.length,
        };
      }

      testResult.status = testResult.steps.some((s) => s.status === 'error') ? 'partial' : 'success';
      testResult.completedAt = Date.now();
      testResult.durationMs = testResult.completedAt - testResult.startedAt;

      await closeContextSafe(context);

      // Video file name (Playwright writes after context.close).
      if (recordVideo) {
        try {
          const files = fs.readdirSync(testDir).filter((f) => f.endsWith('.webm'));
          if (files.length > 0) testResult.videoFile = files[0];
        } catch {}
      }

      fs.writeFileSync(path.join(testDir, 'test.json'), JSON.stringify(testResult, null, 2));
      tests.push(testResult);
      job.testsDone++;
      emit(job, { type: 'test-end', index: testIdx, status: testResult.status });
    }
  } finally {
    try { await browser.close(); } catch {}
  }

  // Write top-level manifest
  const manifest = {
    schemaVersion: 1,
    scope: scope.scope,
    projectId: scope.projectId,
    pipelineRunId: scope.pipelineRunId,
    configId: path.basename(scope.dir),
    appUrl,
    config: {
      browser: cfg.browser,
      viewport: cfg.viewport,
      recordVideo: !!cfg.recordVideo,
      captureAppSignals: !!cfg.captureAppSignals,
      highlightLocators: cfg.highlightLocators !== false,
      generateNarrative: cfg.generateNarrative !== false,
      maxStepsPerTest: cfg.maxStepsPerTest,
      maxTests: cfg.maxTests,
      maxLlmCalls: cfg.maxLlmCalls,
    },
    relUrl: scope.relUrl,
    startedAt: job.startedAt,
    completedAt: Date.now(),
    durationMs: Date.now() - job.startedAt,
    llmCallsUsed: llmCallCount,
    tests,
  };
  fs.writeFileSync(path.join(scope.dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function walkStep({ page, step, stepIdx, testDir, cfg, appUrl, highlightLocators }) {
  const stepDir = path.join(testDir, 'steps', String(stepIdx).padStart(3, '0'));
  ensureDir(stepDir);

  const stepStart = Date.now();
  const result = {
    index: stepIdx,
    text: step.text,
    sourceStep: step.index ?? null,
    actions: [],
    locator: null,
    status: 'pending',
    durationMs: 0,
  };

  // Capture "before" screenshot. For an unloaded page (about:blank) we still
  // try — Playwright returns a white frame which correctly conveys "nothing
  // happened yet".
  try {
    await page.screenshot({
      path: path.join(stepDir, 'before.png'),
      fullPage: false,
    });
    result.beforeScreenshot = 'before.png';
  } catch {}

  // Ask LLM what action(s) to take. A single natural-language step like
  // "Enter valid credentials and click the Login button" can need multiple
  // actions, so we accept a list.
  let actions = [];
  try {
    actions = await interpretStep(page, step.text, { appUrl });
    if (!Array.isArray(actions)) actions = [actions];
    actions = actions.filter(Boolean).slice(0, 6); // cap fan-out
    result.actions = actions;
  } catch (err) {
    result.status = 'error';
    result.error = `Step interpretation failed: ${err.message}`;
    result.durationMs = Date.now() - stepStart;
    try { await page.screenshot({ path: path.join(stepDir, 'after.png') }); } catch {}
    result.afterScreenshot = 'after.png';
    fs.writeFileSync(path.join(stepDir, 'step.json'), JSON.stringify(result, null, 2));
    return result;
  }

  // Execute all actions sequentially with bounded per-action timeout.
  let lastError = null;
  let lastLocator = null;
  for (const action of actions) {
    try {
      await executeAction(page, action, cfg.perStepTimeoutMs);
      if (action.locator) lastLocator = action.locator;
    } catch (err) {
      lastError = err.message || String(err);
      // Don't break — try remaining actions in best-effort mode so a flaky
      // password fill doesn't prevent a click attempt that might still work.
    }
  }

  // After all actions, capture the "after" frame, with optional highlight of
  // the final actionable locator so the user can see where the test ended up.
  try {
    if (highlightLocators && lastLocator) {
      try { await highlightAndScreenshot(page, lastLocator, path.join(stepDir, 'after.png')); }
      catch { await page.screenshot({ path: path.join(stepDir, 'after.png') }); }
    } else {
      await page.screenshot({ path: path.join(stepDir, 'after.png') });
    }
    result.afterScreenshot = 'after.png';
  } catch {}

  result.locator = lastLocator;
  result.url = page.url();
  result.title = await page.title().catch(() => null);
  result.status = lastError ? 'error' : 'success';
  if (lastError) result.error = lastError;
  result.durationMs = Date.now() - stepStart;
  fs.writeFileSync(path.join(stepDir, 'step.json'), JSON.stringify(result, null, 2));
  return result;
}

/**
 * Use the LLM to translate a natural-language step into one or more concrete
 * browser actions against the current page. Returns an array:
 *
 *   [ { action: 'click'|'fill'|'goto'|'press'|'select'|'wait'|'noop',
 *       locator: '<Playwright locator expr>' | css string | undefined,
 *       value: string | undefined,
 *       reasoning: string }, ... ]
 *
 * Multi-action support is critical for compound steps like
 * "Enter username and password and click Login".
 */
async function interpretStep(page, stepText, ctx = {}) {
  // Build a compact page snapshot for the LLM.
  const snapshot = await capturePageSnapshot(page);
  const url = page.url();

  const systemPrompt = `You are a browser automation agent. Given a natural-language test step and a compact snapshot of the current page, return the ORDERED list of browser actions needed to complete that step.

Return JSON with this exact shape:
{
  "actions": [
    {
      "action": "click" | "fill" | "goto" | "press" | "select" | "wait" | "noop",
      "locator": "<Playwright locator expression>",
      "value": "<string>",
      "reasoning": "<one short sentence>"
    }
  ]
}

Rules:
- Decompose compound steps. e.g. "Enter valid credentials and click Login" → fill username, fill password, click Login = THREE actions.
- "Navigate to the application URL" / "Open the app" / "Launch the site" → one "goto" action with the appUrl as the value.
- Prefer role-based locators: getByRole, getByLabel, getByPlaceholder, getByText, getByTestId.
- "locator" is REQUIRED for click/fill/press/select; OMIT for goto/wait/noop.
- "value" is REQUIRED for fill/select/press/goto. For fill of username/password use realistic placeholder values inferred from the step text (e.g. "standard_user", "secret_sauce") unless the step provides specifics.
- For "press", value is the key name (e.g. "Enter").
- For "goto", value is the absolute URL.
- For "wait", value is milliseconds as string (max 5000).
- If the step describes an outcome / assertion ONLY ("system shows error", "user is redirected"), return a single "noop" action with reasoning.
- Return at most 6 actions.`;

  const userPrompt = `Step: ${stepText}

Current URL: ${url}
${ctx.appUrl ? `Application URL: ${ctx.appUrl}` : ''}

Page snapshot:
${JSON.stringify(snapshot).slice(0, 6000)}

Return ONLY the JSON object with the "actions" array.`;

  const response = await llm.generateJson(systemPrompt, userPrompt, { temperature: 0.1 });

  // Tolerate both shapes: { actions: [...] } or a single object / array.
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.actions)) return response.actions;
  if (response && response.action) return [response];
  return [];
}

async function capturePageSnapshot(page) {
  // Lightweight ARIA-style snapshot: title, headings, buttons, inputs, links.
  return await page.evaluate(() => {
    const trim = (s) => (s || '').trim().slice(0, 80);
    const els = (sel, fn) => Array.from(document.querySelectorAll(sel)).slice(0, 40).map(fn);
    return {
      title: document.title,
      headings: els('h1,h2,h3', (el) => ({ tag: el.tagName.toLowerCase(), text: trim(el.textContent) })),
      buttons: els('button, [role="button"], input[type="submit"]', (el) => ({
        text: trim(el.textContent || el.value),
        name: el.getAttribute('name') || undefined,
        id: el.id || undefined,
        testid: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        role: el.getAttribute('role') || 'button',
      })),
      inputs: els('input, textarea, select', (el) => ({
        type: el.type || el.tagName.toLowerCase(),
        name: el.getAttribute('name') || undefined,
        id: el.id || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        label: el.getAttribute('aria-label') || undefined,
        testid: el.getAttribute('data-testid') || undefined,
      })),
      links: els('a[href]', (el) => ({ text: trim(el.textContent), href: el.getAttribute('href') })),
    };
  });
}

async function executeAction(page, action, timeoutMs) {
  if (!action || !action.action) throw new Error('Empty action');
  const t = Math.min(timeoutMs || 15_000, 30_000);
  const value = action.value;

  switch (action.action) {
    case 'goto':
      if (!value) throw new Error('goto requires value');
      await page.goto(value, { waitUntil: 'domcontentloaded', timeout: t });
      return;
    case 'click': {
      const loc = resolveLocator(page, action.locator);
      if (!loc) throw new Error('click requires locator');
      await loc.first().click({ timeout: t });
      return;
    }
    case 'fill': {
      const loc = resolveLocator(page, action.locator);
      if (!loc) throw new Error('fill requires locator');
      await loc.first().fill(String(value ?? ''), { timeout: t });
      return;
    }
    case 'press': {
      const loc = resolveLocator(page, action.locator);
      if (loc) await loc.first().press(String(value || 'Enter'), { timeout: t });
      else await page.keyboard.press(String(value || 'Enter'));
      return;
    }
    case 'select': {
      const loc = resolveLocator(page, action.locator);
      if (!loc) throw new Error('select requires locator');
      await loc.first().selectOption(String(value ?? ''), { timeout: t });
      return;
    }
    case 'wait': {
      const ms = Math.min(parseInt(value || '500', 10) || 500, 5000);
      await page.waitForTimeout(ms);
      return;
    }
    case 'noop':
      return;
    default:
      throw new Error(`Unsupported action: ${action.action}`);
  }
}

/**
 * Convert an LLM-emitted locator expression into a Playwright Locator.
 * Supports `getByRole("name", { name: "..." })`, `getByText("...")`, etc.
 * Falls back to CSS selectors.
 */
function resolveLocator(page, expr) {
  if (!expr || typeof expr !== 'string') return null;
  const trimmed = expr.trim();

  // page.getByRole("button", { name: "Login" })
  const role = trimmed.match(/^(?:page\.)?getByRole\(\s*["']([^"']+)["'](?:\s*,\s*\{([^}]*)\})?\s*\)$/);
  if (role) {
    const [, roleName, optsRaw] = role;
    const opts = parseInlineOpts(optsRaw);
    return page.getByRole(roleName, opts);
  }

  const text = trimmed.match(/^(?:page\.)?getByText\(\s*["']([^"']+)["']\s*\)$/);
  if (text) return page.getByText(text[1]);

  const label = trimmed.match(/^(?:page\.)?getByLabel\(\s*["']([^"']+)["']\s*\)$/);
  if (label) return page.getByLabel(label[1]);

  const placeholder = trimmed.match(/^(?:page\.)?getByPlaceholder\(\s*["']([^"']+)["']\s*\)$/);
  if (placeholder) return page.getByPlaceholder(placeholder[1]);

  const testId = trimmed.match(/^(?:page\.)?getByTestId\(\s*["']([^"']+)["']\s*\)$/);
  if (testId) return page.getByTestId(testId[1]);

  // Fall back to CSS / xpath
  return page.locator(trimmed);
}

function parseInlineOpts(raw) {
  if (!raw) return {};
  const opts = {};
  const nameMatch = raw.match(/name\s*:\s*["']([^"']+)["']/);
  if (nameMatch) opts.name = nameMatch[1];
  const exactMatch = raw.match(/exact\s*:\s*(true|false)/);
  if (exactMatch) opts.exact = exactMatch[1] === 'true';
  return opts;
}

/**
 * Draw an overlay rectangle around the target element, screenshot the page,
 * then remove the overlay. The screenshot includes a red box highlighting
 * the locator so users can visually verify the right element was targeted.
 */
async function highlightAndScreenshot(page, locatorExpr, outPath) {
  const loc = resolveLocator(page, locatorExpr);
  if (!loc) {
    await page.screenshot({ path: outPath });
    return;
  }
  const box = await loc.first().boundingBox().catch(() => null);
  if (!box) {
    await page.screenshot({ path: outPath });
    return;
  }
  await page.evaluate((b) => {
    const overlay = document.createElement('div');
    overlay.id = '__zenseai_preview_highlight';
    Object.assign(overlay.style, {
      position: 'fixed',
      left: b.x + 'px',
      top: b.y + 'px',
      width: b.width + 'px',
      height: b.height + 'px',
      border: '3px solid #ef4444',
      'border-radius': '4px',
      'box-shadow': '0 0 0 4px rgba(239, 68, 68, 0.25)',
      'pointer-events': 'none',
      'z-index': '2147483647',
    });
    document.body.appendChild(overlay);
  }, box);
  await page.screenshot({ path: outPath });
  await page.evaluate(() => {
    const el = document.getElementById('__zenseai_preview_highlight');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  });
}

async function attemptLogin(page, credentials) {
  // Best-effort: find a visible username + password field on the current page.
  const userSelectors = [
    'input[type="email"]',
    'input[name="email"]',
    'input[name="username"]',
    'input[name="user"]',
    'input[id*="email" i]',
    'input[id*="user" i]',
  ];
  const passSelectors = ['input[type="password"]', 'input[name="password"]'];

  let userEl = null;
  for (const s of userSelectors) {
    const el = await page.$(s);
    if (el && (await el.isVisible().catch(() => false))) { userEl = el; break; }
  }
  let passEl = null;
  for (const s of passSelectors) {
    const el = await page.$(s);
    if (el && (await el.isVisible().catch(() => false))) { passEl = el; break; }
  }
  if (!userEl || !passEl) return false;
  await userEl.fill(credentials.username);
  await passEl.fill(credentials.password);

  const submit = await page.$('button[type="submit"], input[type="submit"]');
  if (submit && (await submit.isVisible().catch(() => false))) {
    await Promise.all([
      page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => null),
      submit.click({ timeout: 5_000 }).catch(() => null),
    ]);
  } else {
    await passEl.press('Enter').catch(() => null);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => null);
  }
  return true;
}

async function generateNarrative(testResult) {
  const steps = testResult.steps.map((s, i) => `${i + 1}. [${s.status}] ${s.text}`).join('\n');
  const systemPrompt =
    'You write short, plain-English narrations of automated test flows. Return one paragraph (2-4 sentences) describing what the user did from a business perspective. No JSON, no bullets.';
  const userPrompt = `Test: ${testResult.title}\n\nSteps walked:\n${steps}`;
  try {
    const text = await llm.generate(systemPrompt, userPrompt, { temperature: 0.4, maxTokens: 300 });
    return (text || '').trim();
  } catch {
    return '';
  }
}

function pickBrowser(name) {
  if (name === 'firefox') return firefox;
  if (name === 'webkit') return webkit;
  return chromium;
}

function isPageNavigation(url) {
  // Filter out chrome-extension, data:, blob:
  return /^https?:/i.test(url);
}

async function closeContextSafe(ctx) {
  try { await ctx.close(); } catch {}
}

// ── Event plumbing ───────────────────────────────────────────

function emit(job, evt) {
  if (!job || !job.listeners) return;
  for (const l of job.listeners) {
    try { l(evt); } catch {}
  }
}

function snapshotJob(job) {
  return {
    id: job.id,
    status: job.status,
    stepsTotal: job.stepsTotal,
    stepsDone: job.stepsDone,
    testsTotal: job.testsTotal,
    testsDone: job.testsDone,
    currentTestTitle: job.currentTestTitle,
    currentStepText: job.currentStepText,
    error: job.error,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
  };
}

function finalizeJob(job, scope, status) {
  job.status = status;
  job.completedAt = Date.now();
  emit(job, { type: 'status', status, scopeDir: scope.dir, relUrl: scope.relUrl });
  // Keep job in registry briefly so late SSE catches the terminal state.
  setTimeout(() => {
    if (activeJobs.get(job.id) === job) activeJobs.delete(job.id);
  }, 60_000);
}

module.exports = {
  startPreview,
  subscribe,
  getJob,
  cancel,
  readManifest,
  resolveScope,
  snapshotJob,
};
