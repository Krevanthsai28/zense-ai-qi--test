/**
 * test-executor.js — Test Execution orchestrator for Auto-PlayPilot
 *
 * Responsibilities:
 *   1. Discover runnable Playwright tests in a previously-generated project
 *      directory (`config.outputDir`) — both `*.spec.ts|js` files and
 *      `*.feature` files for BDD projects.
 *   2. Spawn `npx playwright test` with selected files + reporters
 *      (`html` for the canonical report, `json` for normalized summary,
 *      `line` for stdout/stderr logs).
 *   3. Stream progress via SSE (subscribe pattern, identical to flow-preview).
 *   4. Persist run artifacts under a scoped per-execution directory:
 *        <baseDir>/standalone/<configId>/<executionId>/
 *        <baseDir>/pipeline/<projectId>/<runId>/<configId>/<executionId>/
 *      Each run contains: report/index.html, execution.log, summary.json,
 *      meta.json (run metadata for history).
 *   5. Prune oldest runs per scope so at most `MAX_RUNS_PER_SCOPE = 20` remain.
 *   6. Cancel: SIGTERM the spawned process; persist a partial summary.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const selfHeal = require('./self-heal');

// ── Constants ────────────────────────────────────────────────
const MAX_RUNS_PER_SCOPE = 20;
const PLAYWRIGHT_SPEC_PATTERNS = [/\.spec\.[tj]sx?$/, /\.test\.[tj]sx?$/];
const FEATURE_PATTERN = /\.feature$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', '__pycache__']);

// ── In-process job tracking ──────────────────────────────────
/** @type {Map<string, ExecutionJob>} */
const activeJobs = new Map();

/**
 * @typedef {Object} ExecutionJob
 * @property {string} id                  scopeKey + executionId
 * @property {string} scopeKey
 * @property {string} executionId
 * @property {string} runDir
 * @property {'running'|'complete'|'cancelled'|'error'} status
 * @property {number} startedAt
 * @property {number=} completedAt
 * @property {number} testsTotal
 * @property {number} testsDone
 * @property {number} passed
 * @property {number} failed
 * @property {number} skipped
 * @property {string=} currentTest
 * @property {string=} error
 * @property {Set<(evt:any)=>void>} listeners
 * @property {import('child_process').ChildProcess=} proc
 */

// ── Scope resolution (mirrors flow-preview.js) ───────────────
function sanitizeId(value) {
  if (!value || typeof value !== 'string') return '';
  return value.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 128);
}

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
      relUrl: `/api/test-execution/files/pipeline/${projectId}/${runId}/${safeConfigId}`,
    };
  }
  return {
    scope: 'standalone',
    dir: path.join(baseDir, 'standalone', safeConfigId),
    scopeKey: `standalone:${safeConfigId}`,
    relUrl: `/api/test-execution/files/standalone/${safeConfigId}`,
  };
}

function ensureDir(dir) { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }

// ── Test discovery ───────────────────────────────────────────
function discoverTests(projectDir) {
  if (!projectDir || !fs.existsSync(projectDir)) return { tests: [], error: 'Project directory not found' };

  const tests = [];
  const walk = (dir, rel = '') => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      const relPath = path.posix.join(rel.split(path.sep).join('/'), ent.name);
      if (ent.isDirectory()) {
        walk(full, relPath);
        continue;
      }
      if (!ent.isFile()) continue;

      const isFeature = FEATURE_PATTERN.test(ent.name);
      const isSpec = PLAYWRIGHT_SPEC_PATTERNS.some((p) => p.test(ent.name));
      if (!isFeature && !isSpec) continue;

      try {
        const content = fs.readFileSync(full, 'utf8');
        const items = parseTestItems(content, isFeature);
        const tagSet = new Set();
        items.forEach((it) => (it.tags || []).forEach((t) => tagSet.add(t)));
        tests.push({
          file: relPath,
          type: isFeature ? 'feature' : 'spec',
          suite: rel.split(path.sep).join('/') || '(root)',
          titles: items.map((i) => i.title),
          tags: Array.from(tagSet),
        });
      } catch (e) {
        // ignore unreadable files
      }
      if (tests.length > 500) return; // safety cap
    }
  };
  walk(projectDir);
  return { tests };
}

function parseTestItems(content, isFeature) {
  const items = [];
  if (isFeature) {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    let pendingTags = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('@')) {
        pendingTags = line.split(/\s+/).filter((t) => t.startsWith('@')).map((t) => t.slice(1));
        continue;
      }
      const m = line.match(/^Scenario(?:\s+Outline)?\s*:\s*(.+)$/i);
      if (m) {
        items.push({ title: m[1].trim(), tags: pendingTags.slice() });
        pendingTags = [];
      } else if (line && !line.startsWith('#') && !line.startsWith('|')) {
        // any non-tag, non-comment line ends the tag block
        if (!line.match(/^(Given|When|Then|And|But|Feature|Background|Examples|Scenario)/i)) {
          // noop
        }
      }
    }
  } else {
    // Playwright spec: extract test() / it() titles
    const titleRe = /(?:test|it)\s*\(\s*['"`]([^'"`]+)['"`]/g;
    let m;
    while ((m = titleRe.exec(content)) !== null) {
      items.push({ title: m[1], tags: [] });
    }
    if (items.length === 0) items.push({ title: '(unknown)', tags: [] });
  }
  return items;
}

// ── Execution ────────────────────────────────────────────────
function newExecutionId() {
  return `exec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Remove the `paths: [...]` key from a project's cucumber.js config.
 * cucumber-js v11 merges config paths with CLI feature args, so a stale
 * `paths: ['features/**\/*.feature']` causes every spawn to run every
 * feature regardless of CLI selection. Idempotent and best-effort: any
 * read/parse/write failure is swallowed so execution can proceed.
 *
 * NOTE: `require` is *also* merged by cucumber-js, but we leave it in
 * the repo's config (it's needed for users running `npx cucumber-js`
 * standalone). For scoped runs we instead write a per-execution config
 * (see `writeScopedCucumberConfig`) and pass `--config` to fully
 * override the repo default.
 */
function stripCucumberConfigPaths(projectDir) {
  const candidates = ['cucumber.js', 'cucumber.cjs'];
  for (const name of candidates) {
    const p = path.join(projectDir, name);
    if (!fs.existsSync(p)) continue;
    try {
      const orig = fs.readFileSync(p, 'utf8');
      const patched = orig.replace(/^\s*paths\s*:\s*\[[^\]]*\]\s*,?\s*\r?\n/m, '');
      if (patched !== orig) fs.writeFileSync(p, patched, 'utf8');
    } catch { /* best-effort */ }
  }
}

/**
 * Write a per-execution cucumber config file that scopes step-definition
 * loading to only the files matching the selected features (+ the shared
 * support folder). Returns the path to the config file *relative to
 * projectDir* (the spawn cwd), suitable for `--config` CLI arg.
 *
 * cucumber-js resolves `--config <path>` relative to cwd (which is the
 * spawn's `projectDir`), so the config MUST live inside projectDir.
 * We use a dotted, executionId-suffixed name to avoid clobbering the
 * repo's standalone `cucumber.js` and to make concurrent runs safe.
 *
 * Passing `--config` makes that file the sole source of config — the
 * repo's default cucumber.js is not consulted, which is the only
 * reliable way to override the merged `require` glob.
 */
function writeScopedCucumberConfig(projectDir, executionId, requireGlobs, isTs, runDir) {
  const fileName = `.cucumber.${executionId}.cjs`;
  const absPath = path.join(projectDir, fileName);
  const requireList = JSON.stringify(requireGlobs, null, 2);
  // Cucumber resolves `format` output paths relative to cwd (projectDir).
  // We want the HTML/JSON reports to land in runDir/report/ so the
  // existing artifact endpoints (which serve from runDir) find them at
  // `report/index.html` and `report/results.json`. Embed absolute paths
  // in the config to avoid any cwd ambiguity.
  const htmlReport = JSON.stringify(path.join(runDir, 'report', 'index.html'));
  const jsonReport = JSON.stringify(path.join(runDir, 'report', 'results.json'));
  const body = `// Auto-generated per-execution cucumber config. Safe to delete.
// Scopes step-definition loading to selected features only, avoiding
// the ambiguity that arises when LLM-generated repos define the same
// generic step patterns across every per-feature steps file.
module.exports = {
  default: {
    require: ${requireList},
    ${isTs ? "requireModule: ['ts-node/register/transpile-only']," : ''}
    format: [
      'progress',
      'html:' + ${htmlReport},
      'json:' + ${jsonReport}
    ],
    formatOptions: { snippetInterface: 'async-await' }
  }
};
`;
  fs.writeFileSync(absPath, body, 'utf8');
  return { absPath, relPath: fileName };
}

/**
 * Pre-flight repair for step-definition files in `cloned/` repos.
 *
 * The LLM occasionally emits a `Before(...)` / `After(...)` / `BeforeAll(...)`
 * hook in a step file without including those symbols in the
 * `@cucumber/cucumber` import line — which throws `ReferenceError: Before is
 * not defined` at require-time and aborts the *entire* cucumber run (so all
 * 36 selected features report 0 tests executed).
 *
 * This function scans each step file, detects bare hook calls, and extends
 * the existing import to include the missing symbols. Idempotent — files
 * with correct imports are left untouched. Best-effort: any read/write error
 * is swallowed so execution can proceed.
 */
function sanitizeStepDefinitionFiles(projectDir) {
  const stepsDir = path.join(projectDir, 'features', 'step-definitions');
  if (!fs.existsSync(stepsDir)) return;
  const hooks = ['Before', 'After', 'BeforeAll', 'AfterAll', 'BeforeStep', 'AfterStep', 'setWorldConstructor'];
  let entries;
  try { entries = fs.readdirSync(stepsDir); } catch { return; }
  for (const name of entries) {
    if (!/\.(ts|js)$/i.test(name)) continue;
    const filePath = path.join(stepsDir, name);
    let src;
    try { src = fs.readFileSync(filePath, 'utf8'); } catch { continue; }
    const used = new Set();
    for (const h of hooks) {
      // Bare call at column-0 (start-of-line or start-of-file), not preceded
      // by `.` (which would indicate `this.Before` etc.) or another identifier.
      const re = new RegExp('(^|\\n)\\s*' + h + '\\s*\\(', 'g');
      if (re.test(src)) used.add(h);
    }
    if (used.size === 0) continue;
    const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]@cucumber\/cucumber['"]\s*;?/;
    const requireRe = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"]@cucumber\/cucumber['"]\s*\)\s*;?/;
    let patched = src;
    const importMatch = src.match(importRe);
    const requireMatch = !importMatch ? src.match(requireRe) : null;
    if (importMatch) {
      const existing = importMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      const merged = new Set(existing);
      let added = false;
      for (const u of used) {
        if (!merged.has(u)) { merged.add(u); added = true; }
      }
      if (!added) continue;
      const newImport = `import { ${Array.from(merged).join(', ')} } from '@cucumber/cucumber';`;
      patched = src.replace(importRe, newImport);
    } else if (requireMatch) {
      const existing = requireMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      const merged = new Set(existing);
      let added = false;
      for (const u of used) {
        if (!merged.has(u)) { merged.add(u); added = true; }
      }
      if (!added) continue;
      const newReq = `const { ${Array.from(merged).join(', ')} } = require('@cucumber/cucumber');`;
      patched = src.replace(requireRe, newReq);
    } else {
      // No cucumber import at all — prepend one with Given/When/Then + hooks.
      const isTs = /\.ts$/i.test(name);
      const symbols = ['Given', 'When', 'Then', ...used];
      const line = isTs
        ? `import { ${symbols.join(', ')} } from '@cucumber/cucumber';\n`
        : `const { ${symbols.join(', ')} } = require('@cucumber/cucumber');\n`;
      patched = line + src;
    }
    if (patched !== src) {
      try { fs.writeFileSync(filePath, patched, 'utf8'); } catch { /* best-effort */ }
    }
  }
}

/**
 * Given a list of selected feature files (paths relative to projectDir),
 * return the set of `--require` arguments that should be passed to
 * cucumber-js so it loads ONLY the step definitions matching those
 * features (plus the shared support folder).
 *
 * Mapping convention: `features/<slug>.feature` ⇒
 * `features/step-definitions/<slug>.steps.{ts,js}`. If no matching step
 * file exists, falls back to loading every step definition for that
 * feature so cucumber can still report missing-step snippets.
 *
 * Always includes the shared support folder (hooks, world, fixtures).
 */
function resolveStepRequiresForFeatures(projectDir, featureFiles) {
  const out = new Set();
  // Shared support (hooks, world, fixtures) — always needed.
  // Paths are absolute so they resolve correctly when the scoped config
  // lives outside projectDir (under runDir/).
  const supportDir = path.join(projectDir, 'features', 'support');
  if (fs.existsSync(supportDir)) {
    out.add(path.join(supportDir, '**', '*.ts'));
    out.add(path.join(supportDir, '**', '*.js'));
  }
  let matchedAny = false;
  for (const feature of featureFiles) {
    const slug = path.basename(feature).replace(/\.feature$/i, '');
    for (const ext of ['ts', 'js']) {
      const candidate = path.join(projectDir, 'features', 'step-definitions', `${slug}.steps.${ext}`);
      if (fs.existsSync(candidate)) {
        out.add(candidate);
        matchedAny = true;
      }
    }
    // Also include a `common.steps.*` if the repo has one (future-proofing
    // the shared-steps refactor).
    for (const ext of ['ts', 'js']) {
      const candidate = path.join(projectDir, 'features', 'step-definitions', `common.steps.${ext}`);
      if (fs.existsSync(candidate)) {
        out.add(candidate);
      }
    }
  }
  // Last-resort fallback: if nothing matched (unusual layout), load all
  // step definitions so cucumber can surface useful errors.
  if (!matchedAny) {
    const stepsDir = path.join(projectDir, 'features', 'step-definitions');
    out.add(path.join(stepsDir, '**', '*.ts'));
    out.add(path.join(stepsDir, '**', '*.js'));
  }
  return Array.from(out);
}

function pruneOldRuns(scopeDir) {
  if (!fs.existsSync(scopeDir)) return;
  let entries;
  try { entries = fs.readdirSync(scopeDir, { withFileTypes: true }); } catch { return; }
  const runs = entries
    .filter((e) => e.isDirectory() && e.name.startsWith('exec_'))
    .map((e) => ({ name: e.name, dir: path.join(scopeDir, e.name), mtime: safeMtime(path.join(scopeDir, e.name)) }))
    .sort((a, b) => b.mtime - a.mtime);
  const toDelete = runs.slice(MAX_RUNS_PER_SCOPE);
  for (const r of toDelete) {
    try { fs.rmSync(r.dir, { recursive: true, force: true }); } catch {}
  }
}

function safeMtime(dir) {
  try { return fs.statSync(dir).mtimeMs; } catch { return 0; }
}

/**
 * Start a Playwright execution.
 *
 * @param {Object} args
 * @param {string} args.baseDir            executions base directory
 * @param {string} args.configId
 * @param {Object} args.req                Express req (for scope resolution)
 * @param {string} args.projectDir         absolute path to the generated project
 * @param {string[]} args.selectedFiles    list of test file paths (relative to projectDir)
 * @param {Object} args.options
 * @param {string} [args.options.browser]  chromium|firefox|webkit
 * @param {boolean} [args.options.headed]  default false
 * @param {number} [args.options.workers]  default 1
 * @param {string} [args.appUrl]           optional override for BASE_URL env
 * @param {Object} [args.credentials]      { username, password }
 */
function startExecution({ baseDir, configId, req, projectDir, selectedFiles, options, appUrl, credentials }) {
  const scope = resolveScope(baseDir, configId, req);
  const executionId = newExecutionId();
  const runDir = path.join(scope.dir, executionId);
  ensureDir(runDir);
  ensureDir(path.join(runDir, 'report'));

  const browser = (options && options.browser) || 'chromium';
  const headed = !!(options && options.headed);
  const workers = (options && options.workers) || 1;
  const selfHealEnabled = !!(options && options.selfHeal);

  const meta = {
    executionId,
    configId,
    scope: scope.scope,
    projectId: scope.projectId,
    pipelineRunId: scope.pipelineRunId,
    projectDir,
    selectedFiles: selectedFiles || [],
    browser,
    headed,
    workers,
    selfHeal: selfHealEnabled,
    appUrl: appUrl || null,
    startedAt: new Date().toISOString(),
    status: 'running',
  };
  fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify(meta, null, 2));

  const logPath = path.join(runDir, 'execution.log');
  const jsonReportPath = path.join(runDir, 'report', 'results.json');
  const htmlReportDir = path.join(runDir, 'report');

  // Partition selected files: Playwright runs .spec/.test files; Cucumber runs .feature files.
  // Empty selection ⇒ run all (Playwright only, as cucumber-js path resolution is project-specific).
  const allSelected = selectedFiles || [];
  const featureFiles = allSelected.filter((f) => /\.feature$/i.test(f));
  const specFiles = allSelected.filter((f) => /\.(spec|test)\.[tj]sx?$/i.test(f));
  const otherFiles = allSelected.filter((f) => !featureFiles.includes(f) && !specFiles.includes(f));
  // Treat unrecognized selections as spec patterns (Playwright will regex-match them).
  specFiles.push(...otherFiles);

  const hasCucumber = fs.existsSync(path.join(projectDir, 'cucumber.js'))
    || fs.existsSync(path.join(projectDir, 'cucumber.cjs'))
    || fs.existsSync(path.join(projectDir, 'cucumber.json'));

  // Build sequential command queue. Cancellation hits the currently-running proc.
  /** @type {Array<{label: string, cmd: string, args: string[]}>} */
  const commandQueue = [];
  // Per-execution scratch files written into projectDir (e.g. scoped
  // cucumber config). Removed after finalize so we don't pollute the
  // user's repo.
  /** @type {string[]} */
  const cleanupPaths = [];

  // Playwright command (only if we have spec selections OR no selection at all and no features-only intent)
  const shouldRunPlaywright = specFiles.length > 0 || (allSelected.length === 0);
  if (shouldRunPlaywright) {
    // Ensure the correct browser revision is present before running.
    const pwBin = path.join(projectDir, 'node_modules', '.bin', 'playwright');
    if (fs.existsSync(pwBin)) {
      commandQueue.push({ label: 'Install Playwright browsers (one-time)', cmd: pwBin, args: ['install', 'chromium'] });
    }
    const pwArgs = ['playwright', 'test', '--reporter=line,html,json'];
    if (browser && browser !== 'default') pwArgs.push(`--project=${browser}`);
    if (headed) pwArgs.push('--headed');
    if (workers > 0) pwArgs.push(`--workers=${workers}`);
    specFiles.forEach((f) => pwArgs.push(f));
    commandQueue.push({ label: 'Playwright', cmd: 'npx', args: pwArgs });
  }

  // Cucumber command for .feature files
  if (featureFiles.length > 0) {
    if (!hasCucumber) {
      // Fall back: let Playwright try (will likely fail), but log a hint.
      const pwArgs = ['playwright', 'test', '--reporter=line,html,json'];
      if (browser && browser !== 'default') pwArgs.push(`--project=${browser}`);
      if (headed) pwArgs.push('--headed');
      if (workers > 0) pwArgs.push(`--workers=${workers}`);
      featureFiles.forEach((f) => pwArgs.push(f));
      commandQueue.push({ label: 'Playwright (.feature fallback — no cucumber.js found)', cmd: 'npx', args: pwArgs });
    } else {
      // ts-node resolves modules from the project's local node_modules, so we MUST install
      // @cucumber/cucumber + ts-node + typescript into the project itself (not via npx temp cache).
      // We only do this once — check for the marker dir first.
      const cucumberInstalled = fs.existsSync(path.join(projectDir, 'node_modules', '@cucumber', 'cucumber'));
      const tsNodeInstalled = fs.existsSync(path.join(projectDir, 'node_modules', 'ts-node'));
      if (!cucumberInstalled || !tsNodeInstalled) {
        commandQueue.push({
          label: 'Install Cucumber runner (one-time)',
          cmd: 'npm',
          args: [
            'install',
            '--no-save',
            '--no-audit',
            '--no-fund',
            '--prefer-offline',
            '--loglevel=error',
            '@cucumber/cucumber@^11',
            'ts-node@^10',
            'typescript',
            '@types/node',
          ],
        });
      }
      // Ensure Playwright browser binaries are present BEFORE cucumber starts.
      // We must do this as a separate command-queue step (not inside BeforeAll)
      // because cucumber's BeforeAll has a 30-second timeout — too short to
      // download 260 MB of browser binaries. This step is a fast no-op when
      // the exact revision already exists.
      // The cmd/args are resolved lazily at spawn time (via a thunk) so that
      // if the npm install step above just ran and created node_modules/.bin/playwright,
      // we pick up the project-local binary rather than falling back to npx.
      const playwrightBinPath = path.join(projectDir, 'node_modules', '.bin', 'playwright');
      commandQueue.push({
        label: 'Install Playwright browsers (pre-flight)',
        // thunk: resolved at spawn time so the npm install step above has already run
        cmdThunk: () => {
          const binExists = fs.existsSync(playwrightBinPath);
          return {
            cmd: binExists ? playwrightBinPath : 'npx',
            args: binExists ? ['install', 'chromium'] : ['playwright', 'install', 'chromium'],
          };
        },
      });
      // Run cucumber-js once with all selected features as positional args.
      // Spawning per-feature would multiply totals (cucumber.js default
      // `paths` glob is additive with CLI positionals, so each spawn re-runs
      // every .feature in the project). One spawn = correct scenario count
      // and matches what `npx cucumber-js` does at the CLI directly.
      //
      // cucumber-js v11 *merges* config `paths` with CLI feature args (it
      // does not replace). If the project's cucumber.js has a `paths` key,
      // every spawn re-runs every .feature regardless of what we pass on
      // the CLI. Strip it here so CLI positionals are authoritative. Safe
      // to no-op for already-clean configs.
      stripCucumberConfigPaths(projectDir);
      // Repair any step-definition files where the LLM forgot to import
      // Before/After/BeforeAll/AfterAll/setWorldConstructor — those would
      // otherwise throw `ReferenceError: <hook> is not defined` at
      // require-time and abort the entire cucumber run.
      sanitizeStepDefinitionFiles(projectDir);
      // Dedupe overlapping Given/When/Then phrases across step files.
      // Cucumber treats two definitions of the same phrase as ambiguous
      // and aborts the scenario. The LLM is instructed not to redefine
      // patterns owned by common.steps, but it does anyway in some runs,
      // so we apply a deterministic guard at execution time too — this
      // also fixes ANY pre-existing project (e.g. an existing framework
      // the user just cloned) without requiring re-generation.
      try {
        const { dedupeStepDefinitionsTree } = require('./generator');
        const { changedFiles } = dedupeStepDefinitionsTree(projectDir);
        if (changedFiles.length > 0) {
          console.log(`[test-executor] step-definition dedupe rewrote ${changedFiles.length} file(s) before cucumber run`);
        }
      } catch (e) {
        console.warn('[test-executor] step-definition dedupe failed:', e.message);
      }
      // Auto-quote raw parameter values in .feature files so cucumber's
      // `{string}` expression matches them (e.g. bare ACCT-TEST-00001 →
      // "ACCT-TEST-00001"). Heals already-generated projects in place.
      try {
        const { quoteUnquotedStepParametersTree } = require('./generator');
        const { changedFiles, totalEdits } = quoteUnquotedStepParametersTree(projectDir);
        if (changedFiles.length > 0) {
          console.log(`[test-executor] auto-quoted ${totalEdits} step parameter(s) across ${changedFiles.length} feature file(s)`);
        }
      } catch (e) {
        console.warn('[test-executor] step-parameter auto-quote failed:', e.message);
      }
      // Repair stale page-object caches so scenario #2+ doesn't fail with
      // "Target page, context or browser has been closed".
      try {
        const { unstickPageObjectCachesTree } = require('./generator');
        const { changedFiles, totalEdits } = unstickPageObjectCachesTree(projectDir);
        if (changedFiles.length > 0) {
          console.log(`[test-executor] unstuck ${totalEdits} page-object cache(s) across ${changedFiles.length} step file(s)`);
        }
      } catch (e) {
        console.warn('[test-executor] page-object cache unstick failed:', e.message);
      }
      // Detect whether the project uses TypeScript step files so the
      // scoped config can register ts-node/transpile-only.
      const projectIsTs = fs.existsSync(path.join(projectDir, 'tsconfig.json'))
        || (fs.existsSync(path.join(projectDir, 'features', 'step-definitions'))
            && fs.readdirSync(path.join(projectDir, 'features', 'step-definitions')).some((f) => f.endsWith('.ts')));
      const requireGlobs = resolveStepRequiresForFeatures(projectDir, featureFiles);
      const scoped = writeScopedCucumberConfig(projectDir, executionId, requireGlobs, projectIsTs, runDir);
      // Track for post-run cleanup; the spawn cwd is projectDir so we
      // can use the relative filename.
      cleanupPaths.push(scoped.absPath);
      const args = ['--no-install', 'cucumber-js', '--config', scoped.relPath];
      featureFiles.forEach((f) => args.push(f));
      commandQueue.push({ label: `Cucumber (${featureFiles.length} feature${featureFiles.length === 1 ? '' : 's'})`, cmd: 'npx', args });
    }
  }

  // Safety net: if for some reason nothing was queued, run Playwright over everything.
  if (commandQueue.length === 0) {
    commandQueue.push({ label: 'Playwright', cmd: 'npx', args: ['playwright', 'test', '--reporter=line,html,json'] });
  }

  const env = {
    ...process.env,
    PLAYWRIGHT_HTML_REPORT: htmlReportDir,
    PLAYWRIGHT_JSON_OUTPUT_NAME: jsonReportPath,
    // Some projects honor BASE_URL / APP_URL
    BASE_URL: appUrl || process.env.BASE_URL || '',
    APP_URL: appUrl || process.env.APP_URL || '',
  };
  if (credentials && credentials.username) env.TEST_USERNAME = credentials.username;
  if (credentials && credentials.password) env.TEST_PASSWORD = credentials.password;

  const logStream = fs.createWriteStream(logPath, { flags: 'a' });

  const job = {
    id: `${scope.scopeKey}:${executionId}`,
    scopeKey: scope.scopeKey,
    executionId,
    runDir,
    status: 'running',
    startedAt: Date.now(),
    testsTotal: 0,
    testsDone: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    listeners: new Set(),
    proc: null,
  };
  activeJobs.set(job.id, job);

  const emit = (evt) => {
    for (const l of job.listeners) {
      try { l(evt); } catch {}
    }
  };

  let queueIndex = 0;
  let overallStatus = 'complete';

  // Wrapper that removes per-execution scratch files (scoped cucumber
  // config etc.) before delegating to the real finalize. Idempotent: a
  // run hitting multiple termination branches will only attempt each
  // unlink once.
  const finalizeOnce = () => {
    for (const p of cleanupPaths.splice(0)) {
      try { fs.unlinkSync(p); } catch { /* best-effort */ }
    }
    finalize(job, runDir, meta, logStream, emit);
  };

  // Tracks whether the self-heal pass has been attempted for this job
  // — we only ever run it once per execution, regardless of how many
  // retry steps are queued.
  let healAttempted = false;

  const maybeRunSelfHeal = () => {
    if (!selfHealEnabled || healAttempted || job.status === 'cancelled') return false;
    healAttempted = true;
    if (job.failed === 0) return false;

    // Build the failed-tests list from the JSON report so we have file
    // paths + error messages without depending on stdout parsing.
    const jsonPath = path.join(runDir, 'report', 'results.json');
    let failedTests = [];
    try {
      if (fs.existsSync(jsonPath)) {
        const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        if (raw && Array.isArray(raw.suites)) {
          walkSuites(raw.suites, '', failedTests);
        }
      }
    } catch (err) {
      logStream.write(`\n[self-heal] failed to read report: ${err.message}\n`);
    }
    const candidates = failedTests.filter((t) => t.status === 'failed');
    if (candidates.length === 0) return false;

    logStream.write(`\n[${new Date().toISOString()}] Self-heal: ${candidates.length} failed test(s) detected — attempting AI repair\n`);
    emit({ type: 'heal', stage: 'start', message: `Self-heal: analysing ${candidates.length} failure${candidates.length === 1 ? '' : 's'}` });

    selfHeal
      .healFailedTests({
        projectDir,
        executionId,
        failedTests: candidates,
        appUrl,
        credentials,
        log: (line) => logStream.write(`${line}\n`),
        emit,
      })
      .then(({ healedFiles, skipped }) => {
        if (skipped.length > 0) {
          logStream.write(`[self-heal] skipped: ${JSON.stringify(skipped)}\n`);
        }
        if (healedFiles.length === 0) {
          logStream.write('[self-heal] no files patched — keeping original results\n');
          emit({ type: 'heal', stage: 'done', healed: 0, message: 'No locator-class failures were healable' });
          // Finalize as originally planned
          job.status = overallStatus;
          finalizeOnce();
          return;
        }

        // Reset counters for the retry pass and enqueue ONE Playwright
        // step targeting only the healed files.
        logStream.write(`[self-heal] retrying ${healedFiles.length} healed file(s): ${healedFiles.join(', ')}\n`);
        emit({ type: 'heal', stage: 'retry', files: healedFiles, message: `Retrying ${healedFiles.length} healed file(s)` });

        // Snapshot the pre-heal JSON report so buildSummary can merge it
        // with the retry's results — otherwise we'd lose the originally
        // passing tests in files we never touched.
        try {
          const pre = path.join(runDir, 'report', 'results.json');
          const snap = path.join(runDir, 'report', 'results.before-heal.json');
          if (fs.existsSync(pre)) fs.copyFileSync(pre, snap);
        } catch (e) {
          logStream.write(`[self-heal] snapshot warning: ${e.message}\n`);
        }

        // Persist the list of healed files so the merge step knows which
        // files in the pre-heal report should be replaced.
        try {
          fs.writeFileSync(
            path.join(runDir, 'heal-manifest.json'),
            JSON.stringify({ healedFiles, skipped }, null, 2),
          );
        } catch { /* best-effort */ }

        // Reset per-test counters; total stays at the original count so
        // the UI progress bar doesn't go backwards.
        job.passed = 0;
        job.failed = 0;
        job.skipped = 0;
        job.testsDone = 0;
        overallStatus = 'complete';

        const retryArgs = ['playwright', 'test', '--reporter=line,html,json'];
        if (browser && browser !== 'default') retryArgs.push(`--project=${browser}`);
        if (headed) retryArgs.push('--headed');
        if (workers > 0) retryArgs.push(`--workers=${workers}`);
        healedFiles.forEach((f) => retryArgs.push(f));
        commandQueue.push({ label: 'Playwright (self-heal retry)', cmd: 'npx', args: retryArgs });

        // Resume the queue runner — it will now pick up the new step.
        runNext();
      })
      .catch((err) => {
        logStream.write(`[self-heal] unexpected error: ${err.message}\n`);
        emit({ type: 'heal', stage: 'error', message: err.message });
        job.status = overallStatus;
        finalizeOnce();
      });

    return true; // tell caller we've taken over termination
  };

  const runNext = () => {
    if (job.status === 'cancelled') {
      finalizeOnce();
      return;
    }
    if (queueIndex >= commandQueue.length) {
      // Give self-heal a chance to enqueue a retry step before we finalize.
      if (maybeRunSelfHeal()) return;
      job.status = overallStatus;
      finalizeOnce();
      return;
    }
    const step = commandQueue[queueIndex++];
    // Resolve lazy thunks (e.g. playwright install where the binary path is
    // only known after a prior npm install step has completed).
    if (step.cmdThunk) {
      const resolved = step.cmdThunk();
      step.cmd = resolved.cmd;
      step.args = resolved.args;
    }
    logStream.write(`\n[${new Date().toISOString()}] Starting ${step.label}: ${step.cmd} ${step.args.join(' ')}\n`);

    const proc = spawn(step.cmd, step.args, {
      cwd: projectDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    job.proc = proc;

    let buf = '';
    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      logStream.write(text);
      buf += text;
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) parseProgressLine(line, job, emit);
    });
    proc.stderr.on('data', (chunk) => { logStream.write(chunk); });

    proc.on('error', (err) => {
      logStream.write(`\n[error] ${step.label}: ${err.message}\n`);
      overallStatus = 'error';
      job.error = err.message;
      // Skip remaining steps on hard error
      queueIndex = commandQueue.length;
      runNext();
    });

    proc.on('close', (code, signal) => {
      logStream.write(`\n[${new Date().toISOString()}] ${step.label} exited (code=${code} signal=${signal})\n`);
      if (job.status === 'cancelled') {
        finalizeOnce();
        return;
      }
      if (code === null && signal) {
        job.status = 'cancelled';
        finalizeOnce();
        return;
      }
      // Non-zero exit codes from test runners typically mean test failures (still "complete").
      runNext();
    });
  };

  runNext();

  // Schedule prune asynchronously so it doesn't block start
  setImmediate(() => pruneOldRuns(scope.dir));

  return { ok: true, executionId, scope, runDir };
}

function parseProgressLine(line, job, emit) {
  const trimmed = line.trim();
  if (!trimmed) return;
  // Playwright line reporter examples:
  //   "Running 12 tests using 1 worker"
  //   "  ✓  1 [chromium] › tests/login.spec.ts:5:1 › login › valid credentials (2.3s)"
  //   "  ✘  2 [chromium] › tests/login.spec.ts:15:1 › login › invalid (0.8s)"
  //   "  -  3 [chromium] › ... (skipped)"

  const runningMatch = trimmed.match(/^Running\s+(\d+)\s+tests?/i);
  if (runningMatch) {
    job.testsTotal = parseInt(runningMatch[1], 10);
    emit({ type: 'status', total: job.testsTotal, done: 0 });
    return;
  }

  // Match a result line
  const resultMatch = trimmed.match(/^(✓|✘|-)\s+\d+\s+(?:\[[^\]]+\]\s+›\s+)?(.+?)\s+\(([\d.]+)(ms|s)\)\s*$/);
  if (resultMatch) {
    const sym = resultMatch[1];
    const title = resultMatch[2].trim();
    if (sym === '✓') job.passed++;
    else if (sym === '✘') job.failed++;
    else if (sym === '-') job.skipped++;
    job.testsDone = job.passed + job.failed + job.skipped;
    job.currentTest = title;
    emit({
      type: 'test',
      title,
      status: sym === '✓' ? 'passed' : sym === '✘' ? 'failed' : 'skipped',
      done: job.testsDone,
      total: job.testsTotal,
      passed: job.passed,
      failed: job.failed,
      skipped: job.skipped,
    });
    return;
  }

  // Cucumber summary lines, e.g.: "5 scenarios (3 passed, 1 failed, 1 skipped)"
  const ccSummary = trimmed.match(/^(\d+)\s+scenarios?\s*\((.*)\)\s*$/i);
  if (ccSummary) {
    const total = parseInt(ccSummary[1], 10);
    const breakdown = ccSummary[2];
    const passed = parseInt((breakdown.match(/(\d+)\s+passed/i) || [])[1] || '0', 10);
    const failed = parseInt((breakdown.match(/(\d+)\s+failed/i) || [])[1] || '0', 10);
    const skipped = parseInt((breakdown.match(/(\d+)\s+(?:skipped|pending|undefined)/i) || [])[1] || '0', 10);
    job.passed += passed;
    job.failed += failed;
    job.skipped += skipped;
    job.testsTotal += total;
    job.testsDone = job.passed + job.failed + job.skipped;
    emit({
      type: 'status',
      total: job.testsTotal,
      done: job.testsDone,
      passed: job.passed,
      failed: job.failed,
      skipped: job.skipped,
    });
  }
}

function finalize(job, runDir, meta, logStream, emit) {
  job.completedAt = Date.now();
  try { logStream.end(); } catch {}

  // Build normalized summary.json
  const summary = buildSummary(job, runDir, meta);

  // If nothing ran (e.g. compile error before any test executed), surface the tail of the log
  // so the UI can show a useful message instead of "0 tests".
  if (!summary.error && summary.totals.total === 0) {
    try {
      const logPath = path.join(runDir, 'execution.log');
      if (fs.existsSync(logPath)) {
        const raw = fs.readFileSync(logPath, 'utf8');
        const tail = raw.split('\n').filter(Boolean).slice(-25).join('\n');
        summary.error = `No tests executed. Last log output:\n${tail}`;
      }
    } catch {}
  }

  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2));

  // Update meta
  meta.status = job.status;
  meta.finishedAt = new Date(job.completedAt).toISOString();
  meta.durationMs = job.completedAt - job.startedAt;
  meta.totals = { total: summary.totals.total, passed: summary.totals.passed, failed: summary.totals.failed, skipped: summary.totals.skipped };
  fs.writeFileSync(path.join(runDir, 'meta.json'), JSON.stringify(meta, null, 2));

  emit({ type: 'status', status: job.status, summary });
  // Keep the job in memory briefly so a late subscriber sees the final state.
  setTimeout(() => activeJobs.delete(job.id), 5 * 60 * 1000);
}

function buildSummary(job, runDir, meta) {
  let raw = null;
  const jsonPath = path.join(runDir, 'report', 'results.json');
  try {
    if (fs.existsSync(jsonPath)) raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  } catch {}

  // If a self-heal retry happened, the current results.json only covers
  // the healed files. Merge the original results back in for everything
  // else so the final summary represents the full original selection.
  const preHealPath = path.join(runDir, 'report', 'results.before-heal.json');
  const manifestPath = path.join(runDir, 'heal-manifest.json');
  let healedFiles = [];
  try {
    if (fs.existsSync(manifestPath)) {
      healedFiles = (JSON.parse(fs.readFileSync(manifestPath, 'utf8')).healedFiles) || [];
    }
  } catch {}

  const tests = [];
  let total = 0, passed = 0, failed = 0, skipped = 0;
  let framework = 'Playwright';
  let healInfo = null;

  if (raw && raw.suites) {
    // Playwright JSON reporter shape: top-level { suites: [...] }
    walkSuites(raw.suites, '', tests);

    if (healedFiles.length > 0 && fs.existsSync(preHealPath)) {
      try {
        const preRaw = JSON.parse(fs.readFileSync(preHealPath, 'utf8'));
        const preTests = [];
        if (preRaw && preRaw.suites) walkSuites(preRaw.suites, '', preTests);
        const healedSet = new Set(healedFiles);
        // Carry over results from files NOT touched by self-heal; the
        // retry's results take precedence for healed files.
        for (const t of preTests) {
          if (t.file && !healedSet.has(t.file)) tests.push(t);
        }
        healInfo = {
          healedFiles,
          attempted: preTests.filter((t) => t.status === 'failed' && healedSet.has(t.file)).length,
          recoveredAfterHeal: tests.filter((t) => t.status === 'passed' && healedSet.has(t.file)).length,
        };
      } catch {
        // ignore — fall back to retry-only results
      }
    }

    for (const t of tests) {
      total++;
      if (t.status === 'passed') passed++;
      else if (t.status === 'failed') failed++;
      else skipped++;
    }
  } else if (Array.isArray(raw)) {
    // Cucumber JSON formatter shape: top-level array of feature objects.
    framework = 'Cucumber';
    walkCucumberFeatures(raw, tests);
    for (const t of tests) {
      total++;
      if (t.status === 'passed') passed++;
      else if (t.status === 'failed') failed++;
      else skipped++;
    }
  } else {
    // Fallback to counters from stdout parsing
    total = job.testsTotal || (job.passed + job.failed + job.skipped);
    passed = job.passed;
    failed = job.failed;
    skipped = job.skipped;
  }

  return {
    executionId: job.executionId,
    configId: meta.configId,
    framework,
    browser: meta.browser,
    headed: meta.headed,
    startedAt: meta.startedAt,
    finishedAt: new Date(job.completedAt).toISOString(),
    durationMs: job.completedAt - job.startedAt,
    status: job.status,
    totals: { total, passed, failed, skipped },
    tests,
    selfHeal: healInfo,
    error: job.error || null,
  };
}

/**
 * Parse Cucumber JSON formatter output into the normalized test list shape
 * shared with Playwright results. Each scenario becomes one entry; durations
 * are summed across its steps (cucumber reports step durations in ns).
 *
 * Status mapping:
 *   - any step `failed` ⇒ scenario `failed`
 *   - any step `undefined` / `ambiguous` ⇒ scenario `failed` (treat as
 *     authoring errors that prevent the test from running meaningfully)
 *   - any step `skipped` / `pending` and no failures ⇒ `skipped`
 *   - all steps `passed` ⇒ `passed`
 */
function walkCucumberFeatures(features, out) {
  for (const feature of features || []) {
    const featureName = feature.name || feature.uri || '';
    const fileRel = feature.uri || null;
    for (const el of feature.elements || []) {
      if (el.type === 'background') continue;
      let status = 'passed';
      let durationNs = 0;
      let errorMsg = null;
      let stack = null;
      const stepLines = [];
      for (const step of el.steps || []) {
        const res = step.result || {};
        durationNs += Number(res.duration) || 0;
        const s = (res.status || '').toLowerCase();
        const stepLabel = `${(step.keyword || '').trim()} ${step.name || ''}`.trim();
        stepLines.push(`${s ? `[${s}]` : ''} ${stepLabel}`.trim());
        if (s === 'failed' || s === 'undefined' || s === 'ambiguous') {
          status = 'failed';
          if (!errorMsg) {
            errorMsg = res.error_message
              || (s === 'undefined' ? `Undefined step: "${stepLabel}"` : null)
              || (s === 'ambiguous' ? `Ambiguous step: "${stepLabel}"` : null)
              || `Step ${s}`;
            // Cucumber puts the full stack in error_message; split into msg + stack heuristically.
            if (res.error_message && typeof res.error_message === 'string') {
              const idx = res.error_message.indexOf('\n');
              if (idx > 0) {
                errorMsg = res.error_message.slice(0, idx);
                stack = res.error_message.slice(idx + 1);
              }
            }
          }
        } else if ((s === 'skipped' || s === 'pending') && status === 'passed') {
          status = 'skipped';
        }
      }
      out.push({
        file: fileRel,
        title: featureName ? `${featureName} › ${el.name || ''}`.trim() : (el.name || ''),
        status,
        durationMs: Math.round(durationNs / 1e6),
        error: errorMsg,
        // Append step trace to stack for debug context.
        stack: [stack, stepLines.length ? `\nSteps:\n  ${stepLines.join('\n  ')}` : ''].filter(Boolean).join('\n') || null,
      });
    }
  }
}

function walkSuites(suites, parentTitle, out) {
  for (const s of suites || []) {
    const title = parentTitle ? `${parentTitle} › ${s.title}` : s.title;
    if (Array.isArray(s.specs)) {
      for (const spec of s.specs) {
        for (const test of spec.tests || []) {
          const result = (test.results || [])[0] || {};
          out.push({
            file: spec.file || s.file || null,
            title: `${title} › ${spec.title}`,
            status: normalizeStatus(test.status, result.status),
            durationMs: result.duration || 0,
            error: result.error ? (result.error.message || String(result.error)) : null,
            stack: result.error && result.error.stack ? result.error.stack : null,
          });
        }
      }
    }
    if (Array.isArray(s.suites)) walkSuites(s.suites, title, out);
  }
}

function normalizeStatus(testStatus, resultStatus) {
  const s = (resultStatus || testStatus || '').toLowerCase();
  if (s === 'passed' || s === 'expected') return 'passed';
  if (s === 'failed' || s === 'unexpected' || s === 'timedout') return 'failed';
  return 'skipped';
}

// ── Cancellation ────────────────────────────────────────────
function cancel(scopeKey, executionId) {
  const id = `${scopeKey}:${executionId}`;
  const job = activeJobs.get(id);
  if (!job || job.status !== 'running') return false;
  job.status = 'cancelled';
  try { job.proc && job.proc.kill('SIGTERM'); } catch {}
  // Hard kill after grace period
  setTimeout(() => { try { job.proc && job.proc.kill('SIGKILL'); } catch {} }, 5000);
  return true;
}

// ── Subscribers (SSE) ───────────────────────────────────────
function subscribe(scopeKey, executionId, listener) {
  const id = `${scopeKey}:${executionId}`;
  const job = activeJobs.get(id);
  if (!job) return () => {};
  job.listeners.add(listener);
  return () => { job.listeners.delete(listener); };
}

function getJob(scopeKey, executionId) {
  return activeJobs.get(`${scopeKey}:${executionId}`) || null;
}

function snapshotJob(job) {
  return {
    executionId: job.executionId,
    status: job.status,
    startedAt: job.startedAt,
    completedAt: job.completedAt || null,
    testsTotal: job.testsTotal,
    testsDone: job.testsDone,
    passed: job.passed,
    failed: job.failed,
    skipped: job.skipped,
    currentTest: job.currentTest || null,
    error: job.error || null,
  };
}

// ── History ─────────────────────────────────────────────────
function listExecutions(baseDir, configId, req) {
  const scope = resolveScope(baseDir, configId, req);
  if (!fs.existsSync(scope.dir)) return { scope: scope.scope, runs: [] };
  let entries;
  try { entries = fs.readdirSync(scope.dir, { withFileTypes: true }); } catch { return { scope: scope.scope, runs: [] }; }
  const runs = entries
    .filter((e) => e.isDirectory() && e.name.startsWith('exec_'))
    .map((e) => {
      const runDir = path.join(scope.dir, e.name);
      let meta = null, summary = null;
      try { meta = JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8')); } catch {}
      try { summary = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8')); } catch {}
      return {
        executionId: e.name,
        startedAt: meta && meta.startedAt,
        finishedAt: meta && meta.finishedAt,
        status: meta && meta.status,
        totals: (summary && summary.totals) || (meta && meta.totals) || null,
        browser: meta && meta.browser,
        headed: meta && meta.headed,
        durationMs: meta && meta.durationMs,
      };
    })
    .filter((r) => r.startedAt)
    .sort((a, b) => (b.startedAt > a.startedAt ? 1 : -1));
  return { scope: scope.scope, scopeDir: scope.dir, relUrl: scope.relUrl, runs };
}

function getExecution(baseDir, configId, executionId, req) {
  const scope = resolveScope(baseDir, configId, req);
  const runDir = path.join(scope.dir, sanitizeId(executionId));
  if (!fs.existsSync(runDir)) return null;
  let meta = null, summary = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8')); } catch {}
  try { summary = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8')); } catch {}
  return {
    executionId,
    runDir,
    relUrl: `${scope.relUrl}/${sanitizeId(executionId)}`,
    meta,
    summary,
    reportPath: path.join(runDir, 'report', 'index.html'),
    logPath: path.join(runDir, 'execution.log'),
    summaryPath: path.join(runDir, 'summary.json'),
  };
}

module.exports = {
  resolveScope,
  discoverTests,
  startExecution,
  cancel,
  subscribe,
  getJob,
  snapshotJob,
  listExecutions,
  getExecution,
  MAX_RUNS_PER_SCOPE,
};
