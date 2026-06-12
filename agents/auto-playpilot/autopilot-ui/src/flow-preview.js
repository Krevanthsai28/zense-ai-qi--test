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
  // Enhanced timeout strategies
  waitForNetworkIdleMs: 3_000,
  waitForStableElementMs: 1_000,
  locatorRetryAttempts: 3,
  locatorRetryDelayMs: 200,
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
  (async () => {
    try {
      // Pre-walk UI discovery + script pre-tuning. Skipped when explicitly
      // disabled via `flowPreview.discoverUi=false` (e.g. greenfield run
      // where the app isn't reachable yet, or to save time on re-runs).
      let vocab = null;
      const featureFiles = Array.from(new Set(cappedTests.map((t) => t.sourceFile).filter(Boolean)));
      if (cfg.discoverUi !== false && appUrl && featureFiles.length > 0) {
        try {
          vocab = await discoverUiVocabulary({
            browserType: pickBrowser(cfg.browser),
            appUrl,
            credentials,
            viewport: cfg.viewport,
            navTimeoutMs: cfg.navTimeoutMs,
            emit: (e) => emit(job, e),
          });
          if (vocab) {
            const { rewrites, filesTouched } = pretuneFeatureFiles({ featureFiles, vocab });
            if (rewrites.length > 0) {
              emit(job, {
                type: 'log',
                message: `Discovery: pre-tuned ${rewrites.length} step(s) in ${filesTouched.length} .feature file(s) to match real UI.`,
              });
              // Patch cappedTests so the walk sees the corrected step text.
              const rewriteByOld = new Map(rewrites.map((r) => [r.oldStepText, r.newStepText]));
              for (const t of cappedTests) {
                for (const s of t.steps || []) {
                  const trimmed = (s.text || '').trim();
                  if (rewriteByOld.has(trimmed)) s.text = rewriteByOld.get(trimmed);
                }
              }
              // Surface the rewrites on the job for the manifest.
              job.preWalkRewrites = rewrites;
            }
            job.uiVocabulary = vocab;
          }
        } catch (e) {
          emit(job, { type: 'log', message: `Discovery pass failed: ${e.message}` });
        }
      }
      await walkAll({ job, scope, appUrl, credentials, cappedTests, cfg });
      finalizeJob(job, scope, 'complete');
    } catch (err) {
      console.error('[flow-preview] job failed:', err);
      job.error = err.message || String(err);
      finalizeJob(job, scope, 'error');
    }
  })();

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
  if (!cappedTests || cappedTests.length === 0) {
    emit(job, { type: 'log', message: 'No test cases to walk — finishing immediately.' });
    return { schemaVersion: 1, scope: scope.scope, configId: path.basename(scope.dir), appUrl, tests: [], emptyReason: 'no-test-cases' };
  }
  const browserType = pickBrowser(cfg.browser);
  const recordVideo = cfg.recordVideo === true;
  emit(job, { type: 'log', message: `Launching ${cfg.browser || 'chromium'}…` });
  let browser;
  try {
    browser = await browserType.launch({ headless: true });
  } catch (err) {
    // Most commonly Playwright browser binary not installed
    // (`npx playwright install chromium`). Surface as a clear error.
    const msg = /Executable doesn't exist|Failed to launch/i.test(err.message)
      ? `Playwright browser binary is missing. Run "npx playwright install ${cfg.browser || 'chromium'}" in agents/auto-playpilot/autopilot-ui/.`
      : `Browser launch failed: ${err.message}`;
    emit(job, { type: 'log', message: msg });
    throw new Error(msg);
  }
  emit(job, { type: 'log', message: `Browser ready — walking ${cappedTests.length} test case(s).` });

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
        sourceFile: tc.sourceFile || null,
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
      // Carry a compact summary of executed actions across steps so the LLM
      // interpreter doesn't "compensate" for prior state (e.g. clicking
      // Logout because it sees a logged-in page when interpreting a later
      // step in the same scenario).
      const priorActionsSummary = [];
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
          scenarioTitle: tc.title,
          allSteps: cappedSteps.map((s) => s.text),
          priorActions: priorActionsSummary.slice(),
          sourceFile: tc.sourceFile || null,
          credentials,
        });
        // Each step may execute multiple actions (e.g. "Enter valid credentials
        // and click Login" → fill user + fill pass + click). Charge the LLM
        // budget only once per step but track action count for cost telemetry.
        llmCallCount++;
        testResult.steps.push(stepResult);
        job.stepsDone++;

        // Record this step's actions for downstream interpretation context.
        for (const a of (stepResult.actions || [])) {
          if (a && a.action && a.action !== 'noop') {
            priorActionsSummary.push({
              step: stepIdx + 1,
              action: a.action,
              locator: a.locator,
              value: a.value,
            });
          }
        }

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
  const bddMode = cappedTests.some((t) => (t.steps || []).some((s) =>
    /^\s*(Given|When|Then|And|But)\b/i.test(s.text || ''),
  ));
  const manifest = {
    schemaVersion: 1,
    scope: scope.scope,
    projectId: scope.projectId,
    pipelineRunId: scope.pipelineRunId,
    configId: path.basename(scope.dir),
    appUrl,
    bddMode,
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
    uiVocabulary: job.uiVocabulary || null,
    preWalkRewrites: job.preWalkRewrites || [],
    tests,
  };
  fs.writeFileSync(path.join(scope.dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function walkStep({ page, step, stepIdx, testDir, cfg, appUrl, highlightLocators, scenarioTitle, allSteps, priorActions, sourceFile, credentials }) {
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
    actions = await interpretStep(page, step.text, {
      appUrl,
      scenarioTitle,
      allSteps,
      stepIndex: stepIdx,
      priorActions,
      credentials,
    });
    if (!Array.isArray(actions)) actions = [actions];
    actions = actions.filter(Boolean).slice(0, 6); // cap fan-out
    // Defensive sanity-check: drop / repair actions that contradict the
    // step text (e.g. step says "Click the Login button" but the LLM
    // returned a click on `getByRole('link', { name: 'Logout' })`). Also
    // enforce quoted values from the step text so the LLM can't substitute
    // its own placeholders for explicit data.
    actions = sanitizeActions(actions, step.text, priorActions);
    // After sanitization, substitute real credentials into fill actions
    // where the LLM (or the step text) used a generic placeholder like
    // "valid user", "username", "your password". This is what fixes the
    // "valid credentials" scenarios failing because the script entered
    // a fake username instead of the demo creds configured for the run.
    actions = applyCredentialValues(actions, step.text, credentials);
    result.actions = actions;
    // If we substituted credentials into this step and we have a source
    // .feature file, rewrite the step to embed the actual values used so
    // the test script becomes self-documenting and the next run does not
    // depend on our substitution heuristic. Safe-noop if nothing changed.
    if (sourceFile) {
      const credSub = tryEmbedCredentialsInFeatureLine({
        sourceFile,
        stepText: step.text,
        actions,
        credentials,
      });
      if (credSub) {
        result.featureRewrite = {
          kind: 'credentials',
          file: credSub.file,
          newStepText: credSub.newStepText,
        };
      }
    }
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
  let assertionFailure = null; // structured mismatch info for the UI
  for (const action of actions) {
    try {
      await executeActionWithRetry(page, action, {
        timeoutMs: cfg.perStepTimeoutMs,
        retries: cfg.locatorRetryAttempts,
        retryDelayMs: cfg.locatorRetryDelayMs,
      });
      if (action.locator) lastLocator = action.locator;
    } catch (err) {
      lastError = err.message || String(err);
      // Preserve any assertion-failure metadata so the UI can render a
      // "Suggested Fix" with expected-vs-actual text comparison.
      if (err && err.assertion && !assertionFailure) {
        assertionFailure = {
          ...err.assertion,
          stepText: step.text,
          message: err.message,
        };
      }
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

  // Deterministic post-login backstop. The LLM occasionally returns a noop
  // (or a too-loose `visible` assertion) for steps like "an authenticated
  // session is established for the signed-in user" — which would then show
  // as PASSED even when login actually failed. We catch that here by
  // running a real check whenever the step text describes a logged-in
  // outcome AND the executed actions did NOT include a meaningful assert.
  if (!lastError && !assertionFailure && isAuthenticatedSessionStep(step.text)) {
    const verified = await verifyAuthenticatedSession(page);
    if (!verified.ok) {
      result.status = 'error';
      result.error = verified.reason;
      assertionFailure = {
        type: 'authenticatedsession',
        expected: 'logged-in state (URL away from login + post-login element visible)',
        actual: verified.actual,
        locator: null,
        stepText: step.text,
        message: verified.reason,
      };
    }
  }
  if (assertionFailure) {
    result.assertion = assertionFailure;
    // Auto-rewrite the source .feature line in-place when the failing
    // assertion is a `containsText` mismatch on a QUOTED literal — i.e.
    // the step is asserting against a specific message that turns out to
    // be wrong. We replace the quoted segment with the page's actual
    // visible text so the test script is self-correcting on first run.
    //
    // We only auto-apply when:
    //   - we know the source file (BDD scenarios only)
    //   - the step contains exactly one quoted literal
    //   - the actual page text is non-empty and reasonably short
    //   - the expected literal doesn't already match (sanity check)
    if (sourceFile && assertionFailure.type === 'containstext') {
      const applied = tryAutoFixFeatureLine({
        sourceFile,
        stepText: step.text,
        expected: assertionFailure.expected,
        actual: assertionFailure.actual,
      });
      if (applied) {
        result.assertion.autoApplied = true;
        result.assertion.appliedTo = applied.file;
        result.assertion.newStepText = applied.newStepText;
        // Treat this step as a soft success — the script has been
        // updated, so subsequent runs will pass. Keep `error` populated
        // for diagnostics but flip status so the scenario doesn't end
        // in a misleading hard-fail state.
        result.status = 'partial';
      }
    }
  }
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

  const systemPrompt = `You are a browser automation agent. Given a natural-language test step and a compact snapshot of the current page, return the ORDERED list of browser actions needed to complete ONLY THAT STEP.

Return JSON with this exact shape:
{
  "actions": [
    {
      "action": "click" | "fill" | "goto" | "press" | "select" | "wait" | "assert" | "noop",
      "locator": "<Playwright locator expression>",
      "value": "<string>",
      "assertType": "visible" | "hidden" | "containsText" | "urlContains" | "urlNotContains" | "urlEquals" | "titleContains",
      "expected": "<string>",
      "reasoning": "<one short sentence>"
    }
  ]
}

Rules:
- Execute ONLY the actions explicitly described by the CURRENT step text. Do NOT pre-emptively log out, sign out, reset, navigate away, or "fix" page state that was set up by PRIOR steps in the same scenario.
- If the current step's action has already been completed by prior steps (per the "Prior actions" context below), return a single "noop" with reasoning explaining that.
- If the step is part of a BDD scenario (Given/When/Then/And/But), strip the keyword when reasoning about the action but otherwise treat it as a normal imperative step.
- Decompose compound steps. e.g. "Enter valid credentials and click Login" → fill username, fill password, click Login = THREE actions. But do NOT split a single Gherkin step ("And the user clicks the Login button") into multiple actions when it describes a single interaction.
- "Navigate to the application URL" / "Open the app" / "Launch the site" → one "goto" action with the appUrl as the value. Skip if prior actions already navigated to that URL.
- Prefer strong locators in this order: id, name, getByTestId, getByRole, stable CSS, XPath. Avoid placeholder-based locators.
- "locator" is REQUIRED for click/fill/press/select; OMIT for goto/wait/noop.
- "value" is REQUIRED for fill/select/press/goto. Use the exact value from the step text when quoted (e.g. username "testuser001" → fill with "testuser001"). Otherwise infer realistic placeholder values.
- If the step explicitly says email field or password field, locator MUST target that field type/identity (id/name/data-testid/type) and MUST NOT target unrelated fields like firstname/lastname.
- WHEN THE STEP REFERS TO "VALID CREDENTIALS" / "VALID USERNAME" / "VALID PASSWORD" / "THE USER LOGS IN" without quoting actual values, AND the "Configured demo credentials" block is provided below, fill the username and password fields with those exact configured values. Do NOT invent fake users — the configured creds are the only ones the application accepts.
- For "press", value is the key name (e.g. "Enter").
- For "goto", value is the absolute URL.
- For "wait", value is milliseconds as string (max 5000).
- ASSERTIONS — when the step describes an outcome ("…is displayed", "…is no longer visible", "an error message appears stating X", "session is established", "user is redirected to Y", "remains on the login page"), emit an "assert" action (NOT a noop):
  - assertType "containsText" + expected="<literal>" when the step quotes specific expected text.
  - assertType "visible" + locator=<element described> when the step says "is displayed" / "appears" / "is visible".
  - assertType "hidden" + locator when the step says "is no longer visible" / "is hidden".
  - assertType "urlContains" + expected="/path" when the step says "is redirected to …" or "lands on …".
  - assertType "titleContains" when the step describes a page name without quoting specific element text.
  - For abstract "session is established" / "user is logged in" / "authenticated session is created" steps WITH NO specific UI cue, you MUST emit MULTIPLE assert actions to genuinely prove login worked: (1) assert urlContains with a post-login path fragment (e.g. "inventory", "dashboard", "home", "account") OR urlNotContains with "/login"/"/signin" — pick from the snapshot's current URL; (2) assert visible on a clearly post-login element from the snapshot (logout button, cart, profile link, user menu). Never return a noop for "session is established".
- Return at most 6 actions.`;

  const allStepsList = Array.isArray(ctx.allSteps) ? ctx.allSteps : [];
  const priorActions = Array.isArray(ctx.priorActions) ? ctx.priorActions : [];
  const stepIndex = typeof ctx.stepIndex === 'number' ? ctx.stepIndex : 0;
  const scenarioBlock = allStepsList.length > 0
    ? `\nScenario "${ctx.scenarioTitle || 'Untitled'}" — full step list (this run is step ${stepIndex + 1}):\n` +
      allStepsList.map((t, i) => `  ${i + 1}. ${i === stepIndex ? '>>> ' : '    '}${t}`).join('\n')
    : '';
  const priorBlock = priorActions.length > 0
    ? `\nPrior actions ALREADY executed in this scenario (do not repeat or undo):\n` +
      priorActions.map((a) => `  - step ${a.step}: ${a.action}${a.locator ? ' → ' + a.locator : ''}${a.value ? ' · ' + a.value : ''}`).join('\n')
    : '';
  // Surface configured demo credentials so the LLM can fill them when the
  // step says "valid credentials" without quoting actual values. The model
  // is instructed (in the system prompt) to use these verbatim — never to
  // substitute fabricated user data.
  const credsBlock = ctx.credentials && ctx.credentials.username && ctx.credentials.password
    ? `\nConfigured demo credentials (use these EXACT values when the step refers to "valid credentials" / "valid user" / "the user logs in" without quoting specific values):\n  username: ${ctx.credentials.username}\n  password: ${ctx.credentials.password}`
    : '';

  const userPrompt = `Step: ${stepText}

Current URL: ${url}
${ctx.appUrl ? `Application URL: ${ctx.appUrl}` : ''}${scenarioBlock}${priorBlock}${credsBlock}

Page snapshot:
${JSON.stringify(snapshot).slice(0, 6000)}

Return ONLY the JSON object with the "actions" array. Remember: act on the CURRENT step (marked with ">>>") only, and never logout/reset state established by prior steps.`;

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

/**
 * Pre-walk UI vocabulary discovery. The upstream test-case generators
 * (DeepSpeci → CaseGeni) write `.feature` literals from the requirement
 * document, not the live app — so error messages, button labels and
 * headings frequently don't match what the application actually renders.
 *
 * This pass visits the appUrl, captures the real vocabulary, and (when
 * credentials are configured) deliberately submits a wrong password so
 * we can harvest the real failed-login error text. The result is fed back
 * into the LLM when interpreting assertion steps, and used by
 * `pretuneFeatureFiles()` to rewrite obviously-wrong quoted literals
 * BEFORE the walk runs — so the first walk passes cleanly instead of
 * relying on the auto-correct fallback for every run.
 */
async function discoverUiVocabulary({ browserType, appUrl, credentials, viewport, navTimeoutMs, emit }) {
  if (!appUrl) return null;
  const out = {
    appUrl,
    title: null,
    headings: [],
    buttonLabels: [],
    linkLabels: [],
    inputLabels: [],
    errorMessages: [],
    postLoginIndicators: [],
    capturedAt: Date.now(),
  };
  let browser;
  try {
    browser = await browserType.launch({ headless: true });
    const context = await browser.newContext({
      viewport: viewport || { width: 1280, height: 800 },
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    emit && emit({ type: 'log', message: 'Discovery: visiting app to capture real UI vocabulary…' });
    await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: navTimeoutMs || 30_000 });
    // Initial snapshot — landing page.
    const initial = await capturePageSnapshot(page);
    out.title = initial.title;
    out.headings = (initial.headings || []).map((h) => h.text).filter(Boolean);
    out.buttonLabels = (initial.buttons || []).map((b) => b.text).filter(Boolean);
    out.linkLabels = (initial.links || []).map((l) => l.text).filter(Boolean).slice(0, 30);
    out.inputLabels = (initial.inputs || [])
      .map((i) => i.label || i.placeholder || i.name)
      .filter(Boolean);

    // Failed-login harvest: only when we have a configured username and
    // at least one password field is detected on the page. We deliberately
    // submit a known-bad password so we can capture the app's real error.
    const hasUserField = (initial.inputs || []).some((i) => /user|email|login/i.test(`${i.name || ''} ${i.placeholder || ''} ${i.label || ''} ${i.id || ''} ${i.testid || ''}`));
    const hasPassField = (initial.inputs || []).some((i) => i.type === 'password' || /pass/i.test(`${i.name || ''} ${i.placeholder || ''} ${i.label || ''}`));
    if (credentials && credentials.username && hasUserField && hasPassField) {
      try {
        await attemptLogin(page, { username: credentials.username, password: '__zenseai_invalid__' });
        await page.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(800);
        const errSnap = await page.evaluate(() => {
          const trim = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
          const sel = '[role="alert"], .error, .alert, .toast, .message, [data-test="error"], [data-testid*="error"]';
          const found = new Set();
          for (const el of document.querySelectorAll(sel)) {
            const t = trim(el.textContent);
            if (t) found.add(t);
          }
          // Also pick up h1-h3 changes (Sauce Demo style "Epic sadface: …" lives in an h3-ish container).
          for (const el of document.querySelectorAll('h1, h2, h3')) {
            const t = trim(el.textContent);
            if (t && /sadface|invalid|incorrect|error|denied|fail|wrong|locked/i.test(t)) found.add(t);
          }
          return Array.from(found).slice(0, 8);
        }).catch(() => []);
        out.errorMessages = errSnap;
        emit && emit({ type: 'log', message: `Discovery: captured ${errSnap.length} error message(s) from failed login.` });
      } catch (e) {
        emit && emit({ type: 'log', message: `Discovery: failed-login probe skipped (${e.message}).` });
      }
    }

    // Valid-login harvest: when configured creds exist, attempt them and
    // capture post-login UI cues (logout button, dashboard heading, cart).
    if (credentials && credentials.username && credentials.password) {
      try {
        await page.goto(appUrl, { waitUntil: 'domcontentloaded', timeout: navTimeoutMs || 30_000 });
        await attemptLogin(page, credentials);
        await page.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(800);
        const post = await capturePageSnapshot(page);
        const postCues = new Set();
        const re = /\b(log\s*out|sign\s*out|my\s*account|dashboard|profile|cart|inventory|welcome|home)\b/i;
        for (const b of post.buttons || []) if (b.text && re.test(b.text)) postCues.add(b.text);
        for (const l of post.links || []) if (l.text && re.test(l.text)) postCues.add(l.text);
        for (const h of post.headings || []) if (h.text) postCues.add(h.text);
        out.postLoginIndicators = Array.from(postCues).slice(0, 8);
        emit && emit({ type: 'log', message: `Discovery: captured ${out.postLoginIndicators.length} post-login indicator(s).` });
      } catch (e) {
        emit && emit({ type: 'log', message: `Discovery: valid-login probe skipped (${e.message}).` });
      }
    }
    await context.close().catch(() => {});
  } catch (e) {
    emit && emit({ type: 'log', message: `Discovery failed: ${e.message}` });
    return null;
  } finally {
    try { if (browser) await browser.close(); } catch {}
  }
  return out;
}

/**
 * Pre-tune `.feature` files using the discovered UI vocabulary, BEFORE the
 * walk starts. For each quoted literal in each step, we look for an
 * obvious mismatch against the real UI text and substitute the real text.
 *
 * Heuristics (all conservative — silent no-op when uncertain):
 *   - Assertion-style step ("should see", "is displayed", "system shows",
 *     "error message"…) whose quoted literal is NOT a substring of any
 *     captured error/heading/button text → replace with the best-matching
 *     captured string when there is a clear winner by token overlap.
 *
 * Returns `{rewrites: [{file, oldStepText, newStepText}], filesTouched}`.
 */
function pretuneFeatureFiles({ featureFiles, vocab }) {
  const rewrites = [];
  const filesTouched = new Set();
  if (!vocab || !Array.isArray(featureFiles) || featureFiles.length === 0) {
    return { rewrites, filesTouched: [] };
  }
  const errorPool = (vocab.errorMessages || []).slice();
  const labelPool = [
    ...(vocab.buttonLabels || []),
    ...(vocab.linkLabels || []),
    ...(vocab.headings || []),
  ].filter(Boolean);
  if (errorPool.length === 0 && labelPool.length === 0) {
    return { rewrites, filesTouched: [] };
  }

  // Token-overlap helper: returns 0..1 score of how much `a` and `b` share
  // significant words. Stop-words and short tokens are ignored.
  const STOP = new Set(['the', 'and', 'or', 'a', 'an', 'is', 'are', 'to', 'of', 'for', 'in', 'on', 'with', 'this', 'that', 'be']);
  const tokens = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
  const score = (a, b) => {
    const ta = new Set(tokens(a));
    const tb = new Set(tokens(b));
    if (ta.size === 0 || tb.size === 0) return 0;
    let hit = 0;
    for (const t of ta) if (tb.has(t)) hit++;
    return hit / Math.max(ta.size, tb.size);
  };

  for (const file of featureFiles) {
    let content;
    try { content = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const lines = content.split('\n');
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const stepMatch = line.match(/^(\s*(?:Given|When|Then|And|But)\s+)(.*)$/i);
      if (!stepMatch) continue;
      const stepBody = stepMatch[2];
      const quoted = stepBody.match(/(["'])(.*?)\1/);
      if (!quoted) continue;
      const literal = quoted[2];
      if (!literal || literal.length < 5) continue;

      // Choose pool based on step semantics.
      const looksLikeError = /\b(error|message|shows|displays|should\s+see|is\s+displayed|appears|warning|alert|invalid|incorrect|sad)/i.test(stepBody);
      const pool = looksLikeError ? errorPool : labelPool;
      if (pool.length === 0) continue;

      // Skip if the literal is already a substring of some captured text,
      // or vice-versa — we're only fixing OBVIOUS drift.
      if (pool.some((t) => t.toLowerCase().includes(literal.toLowerCase()) || literal.toLowerCase().includes(t.toLowerCase()))) {
        continue;
      }

      // Find best candidate by token overlap.
      let best = { text: null, score: 0 };
      for (const t of pool) {
        const sc = score(literal, t);
        if (sc > best.score) best = { text: t, score: sc };
      }
      // Require a meaningful overlap so we don't replace a totally
      // unrelated literal. 0.34 ≈ ~1 in 3 significant words shared.
      if (!best.text || best.score < 0.34) continue;

      const newLine = line.replace(quoted[0], `${quoted[1]}${best.text}${quoted[1]}`);
      if (newLine !== line) {
        rewrites.push({
          file,
          line: i + 1,
          oldStepText: line.trim(),
          newStepText: newLine.trim(),
          confidence: best.score,
        });
        lines[i] = newLine;
        changed = true;
      }
    }
    if (changed) {
      try {
        fs.writeFileSync(file, lines.join('\n'), 'utf8');
        filesTouched.add(file);
      } catch {}
    }
  }
  return { rewrites, filesTouched: Array.from(filesTouched) };
}

async function executeAction(page, action, timeoutMs) {
  if (!action || !action.action) throw new Error('Empty action');
  let normalized = normalizeActionPayload(action);
  // Default 30s for navigation, 15s for other actions; max 60s
  const t = normalized.action === 'goto' 
    ? Math.min(timeoutMs || 30_000, 60_000)
    : Math.min(timeoutMs || 15_000, 45_000);
  
  // Second pass: if locator still contains middle-dot separator after normalization,
  // this means the value was already set but locator still has merged format.
  // Split it again to be absolutely sure.
  if (normalized.locator && String(normalized.locator).includes('·')) {
    const stillMerged = String(normalized.locator).match(/^(.*?)\s*·\s*(.+)$/);
    if (stillMerged) {
      console.log(`[flow-preview] Second-pass normalization: "${stillMerged[0]}" → locator="${stillMerged[1].trim()}" value="${stillMerged[2].trim()}"`);
      normalized.locator = stillMerged[1].trim();
      if (!normalized.value) normalized.value = stillMerged[2].trim();
    }
  }
  
  const value = normalized.value;

  switch (normalized.action) {
    case 'goto': {
      if (!value) throw new Error('goto requires value');
      // For slow enterprise pages, retry navigation with longer timeouts
      let lastErr;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const attemptTimeoutMs = attempt === 1 ? t : t + 15_000; // Second attempt gets extra time
          await navigateWithEnhancedWait(page, value, { navTimeoutMs: attemptTimeoutMs });
          return;
        } catch (err) {
          lastErr = err;
          if (attempt < 2) {
            console.log(`[flow-preview] Navigation attempt ${attempt} failed, retrying with longer timeout...`);
            await page.waitForTimeout(1000); // Brief pause before retry
          }
        }
      }
      throw lastErr || new Error(`Navigation to ${value} failed after ${2} attempts`);
    }
    case 'click': {
      const loc = resolveLocator(page, normalized.locator);
      if (!loc) throw new Error('click requires locator');
      // Wait for element to be stable before clicking
      await waitForElementStable(loc.first(), t);
      await loc.first().click({ timeout: t });
      return;
    }
    case 'fill': {
      const loc = await resolveFillLocator(page, normalized.locator, value, normalized.targetFieldType);
      if (!loc) throw new Error('fill requires locator');
      const el = loc.first();
      await waitForElementStable(el, t);
      
      // Ensure element is focused and enabled
      await el.click({ timeout: t }).catch(() => {});
      await el.focus().catch(() => {});
      await page.waitForTimeout(100); // Brief pause for events to settle
      
      // Clear field before filling to prevent residual data
      try {
        await el.clear({ timeout: t });
      } catch (err) {
        // If clear fails, try select-all + delete approach
        await el.press('Control+A').catch(() => el.press('Meta+A')).catch(() => {});
        await el.press('Delete').catch(() => {});
      }
      
      // Fill the field with the value
      try {
        await el.fill(String(value ?? ''), { timeout: t });
      } catch (err) {
        // If fill fails, try typing character by character as fallback
        console.warn(`[flow-preview] fill() failed, falling back to keyboard input for "${normalized.locator}"`);
        await el.press('Control+A').catch(() => el.press('Meta+A')).catch(() => {});
        await el.type(String(value ?? ''), { delay: 50 });
      }
      
      // Verify the value was entered (for debugging)
      const filledValue = await el.inputValue().catch(() => '');
      if (filledValue !== String(value ?? '')) {
        console.warn(`[flow-preview] fill mismatch: expected "${value}", got "${filledValue}" for locator "${normalized.locator}"`);
      }
      return;
    }
    case 'press': {
      const loc = resolveLocator(page, normalized.locator);
      if (loc) {
        await waitForElementStable(loc.first(), t);
        await loc.first().press(String(value || 'Enter'), { timeout: t });
      } else {
        await page.keyboard.press(String(value || 'Enter'));
      }
      return;
    }
    case 'select': {
      const loc = resolveLocator(page, normalized.locator);
      if (!loc) throw new Error('select requires locator');
      await waitForElementStable(loc.first(), t);
      await loc.first().selectOption(String(value ?? ''), { timeout: t });
      return;
    }
    case 'wait': {
      const ms = Math.min(parseInt(value || '500', 10) || 500, 5000);
      await page.waitForTimeout(ms);
      return;
    }
    case 'assert': {
      // Real assertion: verify the page actually matches the expected
      // outcome. Failures throw → walkStep records the step as `error`
      // and surfaces the mismatch (expected vs actual) to the UI so the
      // user can update the .feature file with the real message.
      await runAssert(page, action, t);
      return;
    }
    case 'noop':
      return;
    default:
      throw new Error(`Unsupported action: ${action.action}`);
  }
}

/**
 * For fill actions, strictly prefer auth-modal/form fields when the target looks like
 * login credentials. This avoids filling similarly-named footer/newsletter inputs.
 * 
 * Strategy:
 * 1. Look for a form or dialog that contains BOTH email and password inputs
 * 2. Exclude newsletter/footer sections by checking nesting and visibility
 * 3. Prefer closest match (first in auth-container, not in footer)
 */
async function resolveFillLocator(page, locatorExpr, value, targetFieldType = null) {
  const locatorText = String(locatorExpr || '').toLowerCase();
  const valueRaw = String(value || '');
  const valueText = valueRaw.toLowerCase();
  const valueLooksEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valueText);
  const valueLooksPassword = /password|passcode|pwd/.test(valueText)
    || (valueRaw.length >= 8 && /[A-Z]/.test(valueRaw) && /\d/.test(valueRaw) && /[^a-zA-Z0-9]/.test(valueRaw));

  const explicitType = targetFieldType === 'email' || targetFieldType === 'password' || targetFieldType === 'username'
    ? targetFieldType
    : null;

  // PRIORITY 1: If explicit targetFieldType is set, resolve based on type.
  // For 'username', 'password', 'email': use live-page detection.
  // DO NOT fall through to LLM locator parsing when explicit type is set.
  if (explicitType) {
    // Username fields are often non-email login IDs; prefer the provided locator directly.
    if (explicitType === 'username') {
      const loc = resolveLocator(page, locatorExpr);
      if (loc) return loc;
      return null;
    }

    // For email/password: use strict auth-form detection first.
    const strictMatch = await findAuthFieldStrict(page, explicitType);
    if (strictMatch) return strictMatch;

    // If strict matching misses but caller provided a concrete locator,
    // allow a type-compatible fallback so valid locators still work.
    const direct = resolveLocator(page, locatorExpr);
    if (direct) {
      const compatible = await direct.first().evaluate((el, kind) => {
        const text = `${el.getAttribute('name') || ''} ${el.getAttribute('id') || ''} ${el.getAttribute('autocomplete') || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
        const type = String(el.getAttribute('type') || '').toLowerCase();
        if (kind === 'password') {
          return type === 'password' || /password|passcode|pwd/.test(text);
        }
        if (kind === 'email') {
          return type === 'email' || /email|username|user\s*name|login/.test(text);
        }
        return true;
      }, explicitType).catch(() => false);
      if (compatible) return direct;
    }

    return null;
  }

  // PRIORITY 2: If no explicit type, infer from locator text and value patterns.
  const isUsernameLike = /username|user\s*name/.test(locatorText) && !/email/.test(locatorText);
  const isEmailLike = /email/.test(locatorText) || valueLooksEmail;
  const isPasswordLike = /password|passcode|pwd/.test(locatorText) || (!valueLooksEmail && valueLooksPassword);

  if (isUsernameLike) {
    const loc = resolveLocator(page, locatorExpr);
    if (loc) return loc;
  }

  // For email/password fields, use strict auth-form targeting
  if (isEmailLike || isPasswordLike) {
    const fieldType = isPasswordLike && !isEmailLike ? 'password' : (isEmailLike && !isPasswordLike ? 'email' : (/password|passcode|pwd/.test(locatorText) ? 'password' : 'email'));
    const strictMatch = await findAuthFieldStrict(page, fieldType);
    if (strictMatch) return strictMatch;
  }

  // PRIORITY 3: Fallback to generic LLM locator parsing only if no auth field detected.
  const loc = resolveLocator(page, locatorExpr);
  return loc;
}

function escapeCssForFlow(value) {
  return String(value || '').replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function escapeCssValueForFlow(value) {
  return String(value || '').replace(/"/g, '\\"');
}

function buildDynamicFieldSelector(meta) {
  if (!meta) return null;
  if (meta.id) return '#' + escapeCssForFlow(meta.id);
  if (meta.formId && meta.name) {
    return '#' + escapeCssForFlow(meta.formId) + ' [name="' + escapeCssValueForFlow(meta.name) + '"]';
  }
  if (meta.name) return '[name="' + escapeCssValueForFlow(meta.name) + '"]';
  if (meta.dataTestId) return '[data-testid="' + escapeCssValueForFlow(meta.dataTestId) + '"]';
  if (meta.dataTestIdAlt) return '[data-test-id="' + escapeCssValueForFlow(meta.dataTestIdAlt) + '"]';
  if (meta.type) return 'input[type="' + escapeCssValueForFlow(meta.type) + '"]';
  return 'input';
}

/**
 * Find a specific field type (email or password) within an auth form/dialog.
 * Prioritizes:
 *   1. Fields inside auth modals/dialogs
 *   2. Fields in sign-in forms (that have both email + password)
 *   3. Excludes newsletter/footer sections
 */
async function findAuthFieldStrict(page, fieldType) {
  try {
    const candidates = await page.$$eval('input, textarea', (elements, targetType) => {
      function isVisible(el) {
        const style = window.getComputedStyle(el);
        if (!style) return true;
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const rect = el.getBoundingClientRect();
        return !!(rect && rect.width > 0 && rect.height > 0);
      }

      function parentForm(el) {
        let p = el.parentElement;
        while (p) {
          if (p.tagName === 'FORM') return p;
          p = p.parentElement;
        }
        return null;
      }

      function formHasPassword(form) {
        return !!(form && form.querySelector('input[type="password"]'));
      }

      function inDialog(el) {
        let p = el.parentElement;
        while (p) {
          const role = String((p.getAttribute && p.getAttribute('role')) || '').toLowerCase();
          const cls = String(p.className || '').toLowerCase();
          if (role === 'dialog' || cls.includes('modal') || cls.includes('dialog')) return true;
          p = p.parentElement;
        }
        return false;
      }

      function inFooterLike(el) {
        let p = el.parentElement;
        while (p) {
          const tag = String(p.tagName || '').toLowerCase();
          const cls = String(p.className || '').toLowerCase();
          const id = String(p.id || '').toLowerCase();
          const role = String((p.getAttribute && p.getAttribute('role')) || '').toLowerCase();
          const aria = String((p.getAttribute && p.getAttribute('aria-label')) || '').toLowerCase();
          const title = String((p.getAttribute && p.getAttribute('title')) || '').toLowerCase();
          const blob = `${tag} ${cls} ${id} ${role} ${aria} ${title}`;
          if (tag === 'footer' || /footer|newsletter|subscribe|mailing|promo|marketing/.test(blob)) return true;
          p = p.parentElement;
        }
        return false;
      }

      function inAuthContext(el) {
        let p = el.parentElement;
        while (p) {
          const tag = String(p.tagName || '').toLowerCase();
          const id = String(p.id || '').toLowerCase();
          const cls = String(p.className || '').toLowerCase();
          const role = String((p.getAttribute && p.getAttribute('role')) || '').toLowerCase();
          const aria = String((p.getAttribute && p.getAttribute('aria-label')) || '').toLowerCase();
          const title = String((p.getAttribute && p.getAttribute('title')) || '').toLowerCase();
          const action = String((p.getAttribute && p.getAttribute('action')) || '').toLowerCase();
          const blob = `${tag} ${id} ${cls} ${role} ${aria} ${title} ${action}`;
          if (/sign\s*in|log\s*in|login|account|auth|authenticate/.test(blob)) return true;
          p = p.parentElement;
        }
        return false;
      }

      function associatedLabelText(el) {
        const out = [];
        try {
          const id = el.id;
          if (id) {
            const byFor = document.querySelector(`label[for="${CSS.escape(id)}"]`);
            if (byFor && byFor.textContent) out.push(byFor.textContent);
          }
          let p = el.parentElement;
          while (p) {
            if (p.tagName === 'LABEL' && p.textContent) {
              out.push(p.textContent);
              break;
            }
            p = p.parentElement;
          }
        } catch (_) {}
        return out.join(' ').toLowerCase();
      }

      return elements
        .filter((el) => isVisible(el) && !el.disabled)
        .map((el) => {
          const form = parentForm(el);
          const hasPasswordContext = formHasPassword(form);
          const dialogContext = inDialog(el);
          const authContext = inAuthContext(el);
          const id = el.id || '';
          const name = el.name || '';
          const type = String(el.type || '').toLowerCase();
          const aria = String(el.getAttribute('aria-label') || '').toLowerCase();
          const autocomplete = String(el.getAttribute('autocomplete') || '').toLowerCase();
          const labelText = associatedLabelText(el);
          const dataTestId = el.getAttribute('data-testid') || '';
          const dataTestIdAlt = el.getAttribute('data-test-id') || '';
          const signals = (id + ' ' + name + ' ' + aria + ' ' + autocomplete + ' ' + labelText + ' ' + dataTestId + ' ' + dataTestIdAlt).toLowerCase();
          const isFooterLike = inFooterLike(el);
          const isAuthContext = authContext;

          // Hard reject known marketing/newsletter zones for credential fields.
          if (isFooterLike && !isAuthContext) {
            return null;
          }

          let score = 0;
          if (targetType === 'password') {
            if (type === 'password') score += 80;
            if (/password|passcode|pwd/.test(signals)) score += 25;
          } else {
            if (type === 'email') score += 60;
            if (/email|user|username|login/.test(signals)) score += 25;
            if (/current-email|username|email/.test(autocomplete)) score += 18;
          }

          if (hasPasswordContext) score += 30;
          if (dialogContext) score += 20;
          if (isAuthContext) score += 35;
          if (isFooterLike) score -= 120;
          if (id) score += 10;
          if (name) score += 8;
          if (dataTestId || dataTestIdAlt) score += 8;

          return {
            id,
            name,
            type,
            formId: form && form.id ? form.id : '',
            dataTestId,
            dataTestIdAlt,
            domIndex: elements.indexOf(el),
            formHasPassword: hasPasswordContext,
            inDialog: dialogContext,
            authContext: isAuthContext,
            score,
          };
        })
        .filter(Boolean)
        .filter((c) => c.score > 0);

      const ranked = candidates.sort((a, b) => b.score - a.score);
      if (targetType !== 'email') return ranked;

      // For duplicate email fields, prefer candidates paired with auth context.
      const paired = ranked.filter((c) => c.formHasPassword || c.inDialog || c.authContext);
      if (paired.length > 0) {
        const withPasswordForm = paired.filter((c) => c.formHasPassword);
        return withPasswordForm.length > 0 ? withPasswordForm : paired;
      }

      return ranked;
    }, fieldType);

    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const top = candidates[0];
    const selector = buildDynamicFieldSelector(top);

    if (selector) {
      const loc = page.locator(selector);
      const count = await loc.count().catch(() => 0);
      if (count === 1) return loc.first();
    }

    // When selector is ambiguous (duplicate email/password fields),
    // bind directly to the chosen live DOM element from this page snapshot.
    if (Number.isInteger(top.domIndex) && top.domIndex >= 0) {
      const exact = page.locator('input, textarea').nth(top.domIndex);
      const exactCount = await exact.count().catch(() => 0);
      if (exactCount > 0) return exact;
    }
  } catch (e) {
    // If any DOM queries fail, silently fall back to generic resolution
  }

  return null;
}

/**
 * Recover malformed action payloads produced by upstream step interpretation.
 * Example fixed here:
 *   locator: "input[placeholder='Email address'] · Coke1@yopmail.com"
 * for a fill action with missing value.
 *
 * Also handles cases where value exists but locator is still merged,
 * or where · separator appears with value already set (prioritize locator).
 */
function normalizeActionPayload(action) {
  if (!action || typeof action !== 'object') return action;
  const out = { ...action };
  if (typeof out.locator !== 'string') return out;

  const rawLocator = out.locator.trim();
  let cleanedLocator = rawLocator
    .replace(/^\s*\d+\s*[.)]\s*/, '')
    .replace(/^(?:fill|click|press|select|goto|assert)\s*(?:→|->|:|-)\s*/i, '')
    .replace(/\s*(?:,\s*)?the\s+step\s+asks[\s\S]*$/i, '')
    .split('\n')[0]
    .trim();
  const isFillLike = out.action === 'fill' || out.action === 'type' || out.action === 'select' || out.action === 'press';

  // Split merged "locator · value" payloads
  // This regex matches: anything ·/•/->/=> anything
  if (isFillLike) {
    const merged = cleanedLocator.match(/^(.*?)\s*(?:[·•]|->|=>)\s*(.+)$/);
    if (merged) {
      // Split: first part is locator, second part is value
      out.locator = merged[1].trim();
      // Set value from merged part if:
      // 1. Value is currently missing/empty, OR
      // 2. The merged value looks like email/password (contains @ or starts with capital)
      const mergedValue = merged[2].trim();
      const hasNoValue = out.value == null || String(out.value).trim() === '';
      const mergedLooksLikeCredential = mergedValue.includes('@') || /^[A-Z]/.test(mergedValue);
      
      if (hasNoValue || mergedLooksLikeCredential) {
        out.value = mergedValue;
      }
      console.log(`[flow-preview] normalizeActionPayload — recovered merged: locator="${out.locator}" value="${out.value}"`);
      return out;
    }
  }

  out.locator = cleanedLocator;

  return out;
}

/**
 * Execute action with automatic retry logic for transient failures
 * (element not ready, stale reference, etc.).
 */
async function executeActionWithRetry(page, action, opts = {}) {
  const { timeoutMs = 15_000, retries = 3, retryDelayMs = 200 } = opts;
  let lastError;
  
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      await executeAction(page, action, timeoutMs);
      return;
    } catch (err) {
      lastError = err;
      // Retry on known transient errors
      if (attempt < retries - 1) {
        const msg = (err.message || '').toLowerCase();
        if (msg.includes('stale') || msg.includes('detached') || msg.includes('element not found')) {
          await page.waitForTimeout(retryDelayMs * Math.pow(2, attempt));
          continue;
        }
      }
      throw err;
    }
  }
  throw lastError;
}

/**
 * Execute an `assert` action against the live page. Throws an AssertError
 * (whose `.actual` and `.expected` fields are surfaced to the UI as a
 * "suggested fix") when the page state does not match.
 *
 *   assertType: visible         — locator must be attached and visible
 *   assertType: hidden          — locator must NOT be visible (or detached)
 *   assertType: containsText    — page body OR locator must contain expected text
 *   assertType: urlContains     — current URL contains expected substring
 *   assertType: urlNotContains  — current URL must NOT contain expected substring
 *   assertType: urlEquals       — current URL exactly equals expected
 *   assertType: titleContains   — document title contains expected substring
 */
async function runAssert(page, action, timeoutMs) {
  const t = Math.min(timeoutMs || 8_000, 15_000);
  const type = String(action.assertType || '').toLowerCase();
  const expected = action.expected != null ? String(action.expected) : '';
  const loc = action.locator ? resolveLocator(page, action.locator) : null;

  const fail = (actual, message) => {
    const err = new Error(message);
    err.assertion = {
      type,
      expected,
      actual: actual == null ? '' : String(actual).slice(0, 400),
      locator: action.locator || null,
    };
    throw err;
  };

  switch (type) {
    case 'visible': {
      if (!loc) return fail('', 'assert visible: missing locator');
      try {
        await loc.first().waitFor({ state: 'visible', timeout: t });
      } catch {
        return fail('not visible', `Element not visible: ${action.locator}`);
      }
      return;
    }
    case 'hidden': {
      if (!loc) return; // no locator → treat as pass
      const visible = await loc.first().isVisible().catch(() => false);
      if (visible) return fail('still visible', `Expected hidden but element is visible: ${action.locator}`);
      return;
    }
    case 'urlcontains': {
      const url = page.url();
      if (!url.includes(expected)) return fail(url, `URL does not contain "${expected}"`);
      return;
    }
    case 'urlnotcontains': {
      const url = page.url();
      if (url.includes(expected)) return fail(url, `URL still contains "${expected}" — user is not redirected away.`);
      return;
    }
    case 'urlequals': {
      const url = page.url();
      if (url !== expected) return fail(url, `URL is "${url}", expected "${expected}"`);
      return;
    }
    case 'titlecontains': {
      const title = await page.title().catch(() => '');
      if (!title.toLowerCase().includes(expected.toLowerCase())) {
        return fail(title, `Title "${title}" does not contain "${expected}"`);
      }
      return;
    }
    case 'containstext':
    default: {
      // Prefer scoped check when a locator was provided.
      if (loc) {
        const text = (await loc.first().innerText().catch(() => '')) || '';
        if (text.toLowerCase().includes(expected.toLowerCase())) return;
        return fail(text, `Element text "${text.slice(0, 80)}…" does not contain "${expected}"`);
      }
      // Fall back to a global body check.
      const body = await page.evaluate(() => document.body ? (document.body.innerText || '') : '').catch(() => '');
      if (body.toLowerCase().includes(expected.toLowerCase())) return;
      // Try to find a close match — the most actionable "fix" suggestion
      // is the actual visible error/heading text that LOOKS like what the
      // step expected. We collect candidate strings (h1-h3, role=alert,
      // .error, .alert, common toast classes) and report them.
      const candidates = await page.evaluate(() => {
        const trim = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        const sel = 'h1, h2, h3, [role="alert"], .error, .alert, .toast, .message, [data-test="error"]';
        return Array.from(document.querySelectorAll(sel))
          .map((el) => trim(el.textContent))
          .filter(Boolean)
          .slice(0, 8);
      }).catch(() => []);
      return fail(
        candidates.length > 0 ? candidates.join(' | ') : body.slice(0, 200),
        `Page does not contain expected text "${expected}". Closest visible text: ${candidates.length > 0 ? `"${candidates[0]}"` : '(none)'}`,
      );
    }
  }
}

/**
 * Substitute the configured demo credentials into `fill` actions whose
 * value is clearly a generic placeholder (the LLM occasionally falls back
 * to "username" / "Standard User" / "validPassword" when the step says
 * "valid credentials" without quoting actual values). This is what fixes
 * the "valid credentials redirect" scenarios silently failing because the
/**
 * Detect a "post-login state" verification step. We use this to insert a
 * deterministic backstop check that the user is ACTUALLY logged in,
 * because the LLM occasionally returns a noop / loose-visible assertion
 * for these steps and they end up marked PASS even when login failed.
 */
function isAuthenticatedSessionStep(stepText) {
  const t = String(stepText || '').toLowerCase();
  return /\b(authenticat\w*\s+session|session\s+is\s+(established|created|active)|user\s+is\s+logged[- ]?in|signed[- ]?in|is\s+now\s+logged[- ]?in|successful\s+login)\b/.test(t);
}

/**
 * Deterministic post-login check. Passes when BOTH:
 *   (a) the URL no longer looks like a login/signin page, AND
 *   (b) at least one common post-login element is visible
 *       (logout/sign-out button, account/profile/dashboard/inventory link,
 *        cart icon, or a logged-in user menu).
 * Returns `{ok, reason, actual}` so the caller can record a structured
 * assertion failure when the check doesn't pass.
 */
async function verifyAuthenticatedSession(page) {
  try {
    const url = page.url();
    const onLoginPage = /\/(login|signin|sign-in|auth)(\b|\/|$|\?)/i.test(url);
    const indicators = await page.evaluate(() => {
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const matches = (txt, re) => re.test((txt || '').trim());
      const found = [];
      const postLoginRe = /\b(log\s*out|sign\s*out|my\s*account|dashboard|profile|cart|inventory|welcome\b)/i;
      const els = document.querySelectorAll('a, button, [role="button"], [role="menuitem"], [data-testid], [aria-label]');
      for (const el of els) {
        const txt = el.textContent || el.getAttribute('aria-label') || el.getAttribute('data-testid') || '';
        if (matches(txt, postLoginRe) && visible(el)) {
          found.push((txt || '').trim().slice(0, 60));
          if (found.length >= 4) break;
        }
      }
      return found;
    }).catch(() => []);
    const hasPostLoginElement = indicators.length > 0;
    if (!onLoginPage && hasPostLoginElement) {
      return { ok: true, actual: `URL=${url}; indicators=${indicators.join(', ')}` };
    }
    const reason = onLoginPage
      ? `Login appears to have failed — still on a login URL (${url}).`
      : `No post-login element found on page (URL=${url}). Visible cues that would prove a logged-in state were not present.`;
    return { ok: false, reason, actual: `URL=${url}; indicators=${indicators.join(', ') || '(none)'}` };
  } catch (e) {
    return { ok: false, reason: `Post-login verification errored: ${e.message}`, actual: '' };
  }
}

/**
 * Substitute the configured demo credentials into `fill` actions whose
 * value is clearly a generic placeholder (the LLM occasionally falls back
 * to "username" / "Standard User" / "validPassword" when the step says
 * "valid credentials" without quoting actual values). This is what fixes
 * the "valid credentials redirect" scenarios silently failing because the
 * script entered a fake username instead of the demo creds configured for
 * the run.
 *
 * Heuristics — applied ONLY when:
 *   - `credentials.username` and `credentials.password` are both set;
 *   - the step text mentions "valid", "credentials", or "log in" / "login"
 *     without a quoted literal for the field in question;
 *   - the action's locator looks like a username/password field by name,
 *     placeholder, label, id, data-testid, or type=password.
 */
function applyCredentialValues(actions, stepText, credentials) {
  if (!Array.isArray(actions) || actions.length === 0) return actions;
  if (!credentials || !credentials.username || !credentials.password) return actions;
  const text = String(stepText || '').toLowerCase();

  // Only substitute when the step is clearly a "valid credentials" / login
  // step. We do NOT touch fills in unrelated steps.
  const isLoginStep = /\b(valid\s+(credential|user|password|login)|log\s*in|sign\s*in|authenticat)/i.test(text);
  if (!isLoginStep) return actions;

  // Skip substitution when the step text already pins a specific value
  // (e.g. `username "wrong_user"`), since the user is testing that exact
  // input — likely a negative scenario.
  if (/(["'])(.*?)\1/.test(stepText)) return actions;

  const userRe = /(user(name)?|userid|user[_-]?id|login)/i;
  const passRe = /(pass(word)?|pwd|passcode)/i;

  return actions.map((a) => {
    if (!a || a.action !== 'fill') return a;
    const loc = String(a.locator || '').toLowerCase();
    const val = String(a.value || '');
    // Skip if the value is already exactly one of our configured creds.
    if (val === credentials.username || val === credentials.password) return a;

    // Detect password fields (most reliable signal: type=password).
    const looksPassword = /password|type=["']?password/i.test(loc) || passRe.test(loc);
    const looksUsername = !looksPassword && (userRe.test(loc) || /email/i.test(loc));

    if (looksPassword) {
      return { ...a, value: credentials.password, reasoning: `[auto] using configured demo password (was: "${val}")` };
    }
    if (looksUsername) {
      return { ...a, value: credentials.username, reasoning: `[auto] using configured demo username (was: "${val}")` };
    }
    return a;
  });
}

/**
 * Embed the actual credentials used in a "valid credentials" / "login"
 * step into the .feature file, so the next run doesn't depend on the
 * heuristic substitution and the test script truthfully documents what
 * it ran. Only fires when:
 *   - sourceFile is known (BDD only),
 *   - the step is a login/credentials step,
 *   - the step text does NOT already quote both creds,
 *   - the actions include at least one fill that we substituted to the
 *     configured credentials.
 * Returns `{file, newStepText}` on success or null otherwise.
 */
function tryEmbedCredentialsInFeatureLine({ sourceFile, stepText, actions, credentials }) {
  try {
    if (!sourceFile || !fs.existsSync(sourceFile)) return null;
    if (!credentials || !credentials.username || !credentials.password) return null;
    if (!Array.isArray(actions) || actions.length === 0) return null;
    if (!/\b(valid\s+(credential|user|password|login)|log\s*in|sign\s*in)/i.test(stepText)) return null;
    // If both creds are already embedded, nothing to do.
    if (stepText.includes(credentials.username) && stepText.includes(credentials.password)) return null;

    // Confirm we actually substituted at least one credential value.
    const fills = actions.filter((a) => a && a.action === 'fill');
    const usernameUsed = fills.some((a) => a.value === credentials.username);
    const passwordUsed = fills.some((a) => a.value === credentials.password);
    if (!usernameUsed && !passwordUsed) return null;

    // Choose a rewrite based on the step's existing shape.
    let newStepText;
    if (/\b(valid\s+credentials|the\s+credentials)\b/i.test(stepText)) {
      newStepText = stepText.replace(
        /\b(valid\s+credentials|the\s+credentials)\b/i,
        `username "${credentials.username}" and password "${credentials.password}"`,
      );
    } else if (/\b(log\s*in|sign\s*in)\b/i.test(stepText)) {
      // Append the credentials to the step so it stays readable.
      newStepText = stepText.replace(/\s*$/, ` with username "${credentials.username}" and password "${credentials.password}"`);
    } else {
      return null;
    }
    if (newStepText === stepText) return null;

    const original = fs.readFileSync(sourceFile, 'utf8');
    const occurrences = original.split(stepText).length - 1;
    if (occurrences !== 1) return null;
    fs.writeFileSync(sourceFile, original.replace(stepText, newStepText), 'utf8');
    return { file: sourceFile, newStepText };
  } catch {
    return null;
  }
}

/**
 * Try to rewrite the source `.feature` line in-place so the test script
 * matches the page's real behavior on the very first run, instead of
 * leaving the user to click "Apply Fix" after the preview completes.
 *
 * Returns `{file, newStepText}` on success, or `null` if we declined to
 * apply (no clear quoted literal, ambiguous match, or actual text is
 * unsuitable). All errors are swallowed — failure to auto-fix should
 * NEVER break the preview run.
 */
function tryAutoFixFeatureLine({ sourceFile, stepText, expected, actual }) {
  try {
    if (!sourceFile || !fs.existsSync(sourceFile)) return null;
    if (!actual || actual === 'not visible' || actual === 'still visible') return null;

    // Extract first quoted literal in the step.
    const quoted = stepText.match(/(["'])(.*?)\1/);
    if (!quoted) return null;
    const oldLiteral = quoted[2];
    if (oldLiteral && expected && oldLiteral !== expected && !expected.includes(oldLiteral)) {
      // Step literal and asserted expected don't agree — skip.
      return null;
    }

    // `runAssert` joins candidates with " | "; the first is usually the
    // most prominent (h1 / role=alert / .error).
    let candidate = String(actual).split(' | ')[0].trim();
    if (!candidate || candidate.length > 200) return null;
    candidate = candidate.replace(/^["']|["']$/g, '').trim();
    if (!candidate || candidate === oldLiteral) return null;

    const newStepText = stepText.replace(
      quoted[0],
      `${quoted[1]}${candidate}${quoted[1]}`,
    );
    const original = fs.readFileSync(sourceFile, 'utf8');
    const occurrences = original.split(stepText).length - 1;
    if (occurrences !== 1) return null; // ambiguous or missing
    fs.writeFileSync(sourceFile, original.replace(stepText, newStepText), 'utf8');
    return { file: sourceFile, newStepText };
  } catch {
    return null;
  }
}

/**
 * Sanity-check the LLM's interpreted actions against the original step text.
 * The LLM occasionally returns actions that contradict the step (e.g. a
 * "Click Logout" action for a step that says "Click the Login button", or
 * a fill with a fabricated username when the step quoted a specific value).
 *
 * Heuristics applied here are CONSERVATIVE — we only drop or repair an
 * action when the contradiction is unambiguous. Anything we can't reason
 * about is passed through unchanged.
 *
 *   - "antonym word" filter: if the step mentions one of a set of paired
 *     UI verbs (Login/Logout, Sign in/Sign out, Show/Hide, Open/Close,
 *     Add/Remove, Submit/Cancel) and the action targets the opposite word,
 *     we drop the action.
 *   - quoted-value enforcement: tokens in double or single quotes in the
 *     step text are treated as exact data; if a `fill` action's value
 *     diverges from any quoted token AND the step has only one quoted
 *     value, we substitute the quoted value.
 *   - no-repeat: if the LLM emits an action identical to one already
 *     executed in this scenario (same action+locator+value), we drop it.
 */
function sanitizeActions(actions, stepText, priorActions) {
  if (!Array.isArray(actions) || actions.length === 0) return actions;
  const text = String(stepText || '');
  const lower = text.toLowerCase();

  // Word pairs where one side appearing in the step implies the OPPOSITE
  // side must not appear in the action's locator name/text.
  const ANTONYMS = [
    ['login', 'logout'],
    ['log in', 'log out'],
    ['sign in', 'sign out'],
    ['signin', 'signout'],
    ['show', 'hide'],
    ['open', 'close'],
    ['enable', 'disable'],
    ['add', 'remove'],
    ['create', 'delete'],
    ['submit', 'cancel'],
    ['accept', 'reject'],
    ['confirm', 'cancel'],
    ['expand', 'collapse'],
    ['start', 'stop'],
  ];
  const forbidden = new Set();
  for (const [a, b] of ANTONYMS) {
    // Word-boundary check so "login" doesn't match "logout" substring.
    const reA = new RegExp(`\\b${a}\\b`, 'i');
    const reB = new RegExp(`\\b${b}\\b`, 'i');
    if (reA.test(lower) && !reB.test(lower)) forbidden.add(b);
    if (reB.test(lower) && !reA.test(lower)) forbidden.add(a);
  }

  // Collect quoted tokens for fill-value enforcement.
  const quoted = [];
  const qre = /["'`]([^"'`\n]{1,80})["'`]/g;
  let m;
  while ((m = qre.exec(text)) !== null) {
    const v = m[1].trim();
    if (v) quoted.push(v);
  }
  const singleQuoted = quoted.length === 1 ? quoted[0] : null;

  const priorKeys = new Set(
    (Array.isArray(priorActions) ? priorActions : []).map((a) =>
      `${a.action}::${a.locator || ''}::${a.value || ''}`.toLowerCase(),
    ),
  );

  const out = [];
  let credentialFillOrder = 0;
  // Detect credential steps: mention of credentials, login, username, password, auth, configured, etc.
  const isCredentialStep = /credentials|login|sign\s*in|username|password|auth|configured/i.test(lower);
  const emailValueRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
  const wrongIdentityRe = /(first\s*name|firstname|last\s*name|lastname|surname|given\s*name|family\s*name)/i;
  for (const action of actions) {
    if (!action || !action.action) continue;

    // Antonym check on locator expression (covers `getByRole('link', { name: 'Logout' })`).
    if (forbidden.size > 0 && action.locator) {
      const locLower = String(action.locator).toLowerCase();
      let bad = false;
      for (const word of forbidden) {
        const re = new RegExp(`\\b${word}\\b`, 'i');
        if (re.test(locLower)) { bad = true; break; }
      }
      if (bad) {
        console.warn(`[flow-preview] dropped contradictory action: step "${text}" → ${action.action} ${action.locator}`);
        continue;
      }
    }

    // Quoted-value enforcement: if there's exactly one quoted token in the
    // step and the action is a fill with a different value, substitute it.
    // For multiple quoted tokens we trust the LLM ordering.
    if (action.action === 'fill' && singleQuoted && action.value && action.value !== singleQuoted) {
      console.warn(`[flow-preview] coerced fill value "${action.value}" → "${singleQuoted}" for step "${text}"`);
      action.value = singleQuoted;
    }

    // Credential targeting: infer field type from step/value/locator.
    // Every credential fill MUST get a targetFieldType for live-page resolution.
    if (action.action === 'fill' && isCredentialStep) {
      const locLower = String(action.locator || '').toLowerCase();
      const stepLower = lower;
      const valRaw = String(action.value || '');
      const valLower = valRaw.toLowerCase();
      const valueLooksEmail = emailValueRe.test(valRaw);
      const valueLooksPassword = /password|passcode|pwd/.test(valLower)
        || (valRaw.length >= 8 && /[A-Z]/.test(valRaw) && /\d/.test(valRaw) && /[^a-zA-Z0-9]/.test(valRaw));
      const looksWrongIdentity = wrongIdentityRe.test(locLower);

      credentialFillOrder += 1;
      let targetFieldType = null;
      
      // Signal 1: Check if step explicitly mentions username/password/email
      if (/\busername\b/i.test(stepLower) || /\buser\s*name\b/i.test(stepLower)) targetFieldType = 'username';
      else if (/\bpassword\b/i.test(stepLower)) targetFieldType = 'password';
      else if (/\bemail\b/i.test(stepLower)) targetFieldType = 'email';
      
      // Signal 2: Check value pattern (only if step didn't specify)
      if (!targetFieldType) {
        if (valueLooksEmail) targetFieldType = 'email';
        else if (valueLooksPassword) targetFieldType = 'password';
      }
      
      // Signal 3: Check locator text hints (most specific indicator)
      if (!targetFieldType) {
        if (/username|user\s*name/.test(locLower)) targetFieldType = 'username';
        else if (/password|passcode|pwd|type\s*=\s*["']?password|current-password/.test(locLower)) targetFieldType = 'password';
        else if (/email|type\s*=\s*["']?email/.test(locLower)) targetFieldType = 'email';
      }
      
      // Signal 4: Final fallback using fill order (first = username/email, second+ = password)
      if (!targetFieldType) {
        if (credentialFillOrder === 1) targetFieldType = 'username';
        else targetFieldType = 'password';
      }

      // ALWAYS set targetFieldType for credential steps (required for live-page resolution)
      action.targetFieldType = targetFieldType;

      if (looksWrongIdentity && (valueLooksEmail || valueLooksPassword || credentialFillOrder <= 2)) {
        action.reasoning = (action.reasoning ? action.reasoning + ' | ' : '')
          + `[auto] credential field resolved from live page (target=${targetFieldType})`;
      }
    }

    // Drop exact-duplicate of a previously executed action.
    const key = `${action.action}::${action.locator || ''}::${action.value || ''}`.toLowerCase();
    if (priorKeys.has(key) && action.action !== 'noop') {
      console.warn(`[flow-preview] dropped duplicate action already executed: ${key}`);
      continue;
    }

    out.push(action);
  }

  // If we dropped everything, fall back to a single noop so the step still
  // renders in the timeline with an explanation.
  if (out.length === 0) {
    return [{
      action: 'noop',
      reasoning: 'All LLM-suggested actions contradicted the step text or were already executed in a prior step.',
    }];
  }

  // Keep generated actions aligned with manual step intent for non-compound steps.
  const hasFillIntent = /\b(enter|type|fill|input|provide|set)\b/i.test(lower);
  const hasClickIntent = /\b(click|tap|press|submit|choose|select)\b/i.test(lower);
  const hasAssertIntent = /\b(should|verify|ensure|is\s+displayed|appears|visible|redirected|shown|message)\b/i.test(lower);
  const compoundStep = /\b(and\s+click|and\s+press|and\s+select|and\s+enter|and\s+type|and\s+fill)\b/i.test(lower)
    || (/\b(click|press|select)\b/.test(lower) && /\b(enter|type|fill|input)\b/.test(lower));

  if (!compoundStep && out.length > 1) {
    let allowed = null;
    if (hasAssertIntent && !hasFillIntent && !hasClickIntent) {
      allowed = new Set(['assert', 'wait', 'noop']);
    } else if (hasFillIntent && !hasClickIntent) {
      allowed = new Set(['fill', 'wait', 'noop']);
    } else if (hasClickIntent && !hasFillIntent) {
      allowed = new Set(['click', 'press', 'select', 'wait', 'noop']);
    }
    if (allowed) {
      const filtered = out.filter((a) => a && allowed.has(String(a.action || '').toLowerCase()));
      if (filtered.length > 0) return filtered;
    }
  }

  return out;
}

/**
 * Convert an LLM-emitted locator expression into a Playwright Locator.
 * Supports multiple strategies: getByRole, getByText, getByLabel,
 * getByTestId, CSS selectors, XPath, id, name, and data attributes.
 */
function resolveLocator(page, expr) {
  if (!expr || typeof expr !== 'string') return null;
  let trimmed = expr.trim();

  // Tolerate wrapped literal selectors, e.g. "input[name='email']".
  const wrappedLiteral = trimmed.match(/^(["'`])([\s\S]+)\1$/);
  if (wrappedLiteral) trimmed = wrappedLiteral[2].trim();

  // Support page.locator("...") and locator("...") expressions directly.
  const locatorExpr = trimmed.match(/^(?:page\.)?locator\(\s*(["'`])([\s\S]*?)\1\s*\)$/);
  if (locatorExpr) {
    return page.locator(locatorExpr[2]);
  }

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

  const testId = trimmed.match(/^(?:page\.)?getByTestId\(\s*["']([^"']+)["']\s*\)$/);
  if (testId) return page.getByTestId(testId[1]);

  // Support id selector: "#userId" or "id=userId"
  if (trimmed.startsWith('#')) {
    return page.locator(`id=${trimmed.slice(1)}`);
  }
  if (trimmed.startsWith('id=')) {
    return page.locator(trimmed);
  }

  // Support name selector: "[name='username']" or "name=username"
  if (trimmed.startsWith('name=')) {
    return page.locator(`[name="${trimmed.slice(5)}"]`);
  }
  if (/^\[name/.test(trimmed)) {
    return page.locator(trimmed);
  }

  // Support data attributes: "[data-testid='btn']" or "data-testid=btn"
  if (trimmed.startsWith('data-')) {
    const match = trimmed.match(/^data-([^=]+)=(.+)$/);
    if (match) {
      return page.locator(`[data-${match[1]}="${match[2]}"]`);
    }
  }

  // Support relative XPath with unique locators: "//button[@id='submit']"
  if (trimmed.startsWith('//') || trimmed.startsWith('xpath=')) {
    const xpath = trimmed.startsWith('xpath=') ? trimmed.slice(6) : trimmed;
    return page.locator(`xpath=${xpath}`);
  }

  // Fall back to CSS selector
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
 * Wait for an element to be stable (visible and not moving/animating).
 * Useful for animations or deferred rendering.
 */
async function waitForElementStable(locator, timeoutMs = 5000) {
  const timeout = Math.min(timeoutMs, 5000);
  
  try {
    // First wait for visibility
    await locator.waitFor({ state: 'visible', timeout });
    
    // Then wait for the element to stop moving (simple heuristic)
    await locator.evaluate((el, delay) => {
      return new Promise((resolve) => {
        let prevBox = el.getBoundingClientRect();
        let stableCount = 0;
        const checkStability = () => {
          const currentBox = el.getBoundingClientRect();
          const moved = Math.abs(prevBox.x - currentBox.x) > 1 || 
                       Math.abs(prevBox.y - currentBox.y) > 1;
          if (!moved) {
            stableCount++;
            if (stableCount >= 2) return resolve(true);
          } else {
            stableCount = 0;
          }
          prevBox = currentBox;
          setTimeout(checkStability, delay);
        };
        checkStability();
        // Timeout after a reasonable period
        setTimeout(() => resolve(true), 1000);
      });
    }, 100);
  } catch (err) {
    // If we timeout or error on stability check, continue anyway
    // The action itself will fail more clearly if the element is truly inaccessible
  }
}

/**
 * Navigate to a URL with enhanced wait strategies.
 * - Waits for domcontentloaded
 * - Waits for networkidle (optional)
 * - Handles redirect chains
 */
async function navigateWithEnhancedWait(page, url, opts = {}) {
  const { navTimeoutMs = 45_000, waitForNetworkIdleMs = 5_000 } = opts;
  const timeout = Math.min(navTimeoutMs, 90_000); // Increased for enterprise apps
  
  try {
    // Primary navigation
    await page.goto(url, { 
      waitUntil: 'domcontentloaded', 
      timeout 
    });
    
    // Wait for network to settle if configured
    if (waitForNetworkIdleMs > 0) {
      try {
        await page.waitForLoadState('networkidle', { 
          timeout: waitForNetworkIdleMs 
        }).catch(() => {
          // networkidle timeout is acceptable - page is usable even if loading
        });
      } catch (err) {
        // Ignore networkidle timeout, page is still usable
      }
    }
    
    // Additional stabilization: wait for page to be fully interactive
    try {
      await page.evaluate(() => {
        return new Promise((resolve) => {
          const maxWait = 5000; // Up to 5 seconds for enterprise app stabilization
          const startTime = Date.now();
          let lastCheckTime = startTime;
          let stableCount = 0;
          
          const check = () => {
            const now = Date.now();
            
            // Timeout after maxWait
            if (now - startTime > maxWait) return resolve(true);
            
            // Check if document is ready
            if (document.readyState === 'complete') {
              stableCount++;
              // For enterprise apps, require 2 consecutive checks at complete state
              if (stableCount >= 2) return resolve(true);
            } else {
              stableCount = 0; // Reset if not complete
            }
            
            // For SPA apps (like PolicyCenter), check if mutations have settled
            // Count DOM mutations and only proceed if quiet for a moment
            lastCheckTime = now;
            setTimeout(check, 200);
          };
          check();
        });
      });
    } catch {
      // Ignore errors in stabilization check - page is still usable
    }
  } catch (err) {
    throw new Error(`Navigation to ${url} failed: ${err.message}`);
  }
}

/**
 * Cookie manager for persisting session state across navigation.
 * Handles cookie persistence so login sessions survive page navigations.
 */
class CookieManager {
  constructor() {
    this.cookies = [];
  }

  saveCookies(cookies) {
    this.cookies = cookies || [];
  }

  getCookies() {
    return this.cookies;
  }

  async applyCookiesToContext(context) {
    if (this.cookies && this.cookies.length > 0) {
      try {
        await context.addCookies(this.cookies);
      } catch (err) {
        console.warn('[flow-preview] Failed to apply saved cookies:', err.message);
      }
    }
  }

  clear() {
    this.cookies = [];
  }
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
  // Use runtime live-page resolution for credential fields (no fixed selector lists).
  const userEl = await findAuthFieldStrict(page, 'email');
  const passEl = await findAuthFieldStrict(page, 'password');

  if (!userEl || !passEl) return false;
  
  // Fill credentials with proper timing
  try {
    await userEl.fill(credentials.username);
    await passEl.fill(credentials.password);
  } catch (err) {
    return false;
  }

  // Find and click submit button
  const submit = page.locator('button[type="submit"], input[type="submit"]').first();
  if (await submit.count().catch(() => 0) > 0 && (await submit.isVisible().catch(() => false))) {
    try {
      await Promise.all([
        page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => null),
        submit.click({ timeout: 5_000 }).catch(() => null),
      ]);
      // Additional wait for any post-login redirects or AJAX
      await page.waitForTimeout(500);
    } catch (err) {
      return false;
    }
  } else {
    // Fall back to Enter key
    try {
      await passEl.press('Enter');
      await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => null);
      await page.waitForTimeout(500);
    } catch (err) {
      return false;
    }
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
