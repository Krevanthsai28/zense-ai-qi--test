/**
 * self-heal.js — Optional post-execution AI self-heal hook for Auto-PlayPilot.
 *
 * Flow:
 *   1. After a Playwright run, identify failed tests whose error message
 *      looks like a locator/selector issue (timeout waiting for selector,
 *      strict-mode violation, element not found, etc.).
 *   2. For each unique failing spec file, ask the MCP client to extract
 *      the current live-DOM locator map for the app under test.
 *   3. Send the failing test file + error messages + live locator map to
 *      the LLM, prompting it to rewrite ONLY the broken locators using
 *      values from the live snapshot.
 *   4. Write a `.heal-backup.<ts>` next to the original, save the patched
 *      file, and return the list of healed files so the caller can re-run
 *      Playwright against them.
 *
 * The hook is fully opt-in — caller must pass `options.selfHeal === true`
 * AND provide an `appUrl` (no app URL means we cannot capture live DOM).
 * It is also non-fatal: any failure inside self-heal is logged and the
 * original test result is preserved.
 */

const fs = require('fs');
const path = require('path');
const llm = require('./llm');
const mcpClient = require('./mcp-client');

/**
 * Patterns that indicate a Playwright / Cucumber failure is locator-related
 * and therefore a reasonable candidate for self-heal. Anything else
 * (assertion mismatch, business-logic fail, network error) is left alone.
 */
const LOCATOR_FAILURE_PATTERNS = [
  /Timeout .* exceeded.* waiting for (?:selector|locator)/i,
  /locator\([^)]+\).*resolved to 0 elements/i,
  /strict mode violation/i,
  /element is not attached to the DOM/i,
  /no element matches selector/i,
  /element not found/i,
  /waiting for selector/i,
  /getBy(?:Role|Text|Label|Placeholder|TestId|Title)/i,
  /page\.locator/i,
];

function isLocatorFailure(errorMessage) {
  if (!errorMessage || typeof errorMessage !== 'string') return false;
  return LOCATOR_FAILURE_PATTERNS.some((re) => re.test(errorMessage));
}

/**
 * From a list of normalized failed tests (the same shape `buildSummary`
 * produces in test-executor.js), group them by source file and keep only
 * those classified as locator failures.
 *
 * @param {Array<{file: string|null, title: string, error: string|null}>} failedTests
 * @returns {Array<{file: string, errors: Array<{title:string, error:string}>}>}
 */
function groupHealableFailures(failedTests) {
  const byFile = new Map();
  for (const t of failedTests || []) {
    if (!t || t.status !== 'failed' || !t.file) continue;
    if (!isLocatorFailure(t.error)) continue;
    const entry = byFile.get(t.file) || { file: t.file, errors: [] };
    entry.errors.push({ title: t.title || '', error: t.error || '' });
    byFile.set(t.file, entry);
  }
  return Array.from(byFile.values());
}

/**
 * Capture a fresh locator snapshot for the app under test. Falls back to
 * direct Playwright (inside mcp-client) when no MCP server is running.
 * Returns null when the capture fails — callers should treat that as
 * "skip self-heal for this run".
 */
async function captureLocatorSnapshot(appUrl, credentials, logFn) {
  try {
    const result = await mcpClient.extractLocators(appUrl, credentials);
    if (!result || !result.success || !result.data) {
      logFn(`[self-heal] locator extraction failed: ${(result && result.error) || 'no data'}`);
      return null;
    }
    return result.data;
  } catch (err) {
    logFn(`[self-heal] locator extraction threw: ${err.message}`);
    return null;
  }
}

/**
 * Trim a locator snapshot into a compact JSON form for the LLM prompt.
 * Full DOM snapshots can be huge; we only need the actionable elements.
 */
function compactSnapshot(snapshot) {
  if (!snapshot) return null;
  const els = Array.isArray(snapshot.interactiveElements) ? snapshot.interactiveElements : [];
  // Cap to a reasonable number to keep the prompt under control.
  return els.slice(0, 120).map((el) => ({
    tag: el.tag,
    role: el.role,
    text: el.text,
    purpose: el.purpose,
    locator: el.locator,
    name: el.name,
    id: el.id,
  }));
}

/**
 * Extract a JSON / fenced code block from an LLM response. Mirrors the
 * conventions used elsewhere in llm.js so the hook plays nicely with
 * existing prompt patterns.
 */
function extractCodeBlock(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:typescript|ts|javascript|js)?\s*\n([\s\S]*?)\n```/i);
  if (fenced) return fenced[1].trim();
  // No fence — assume the response is the file body verbatim, but only if
  // it looks like code (has at least one import/test/feature keyword).
  if (/\b(import|require|test\(|describe\(|Scenario|Feature)\b/.test(text)) {
    return text.trim();
  }
  return null;
}

/**
 * Ask the LLM to patch a single failing spec file using the live locator
 * snapshot. Returns the new file body or null on any failure.
 */
async function patchSpecFile({ filePath, originalCode, errors, snapshotCompact, language }) {
  const systemPrompt = [
    'You are an expert Playwright / Cucumber test maintainer.',
    'You are given a test file that just failed at runtime, plus the actual',
    'list of locators present on the live page right now. Your job is to',
    'REPAIR ONLY THE FAILING LOCATORS in the file using values from the',
    'PAGE_SNAPSHOT below.',
    '',
    'STRICT RULES:',
    '- Do NOT change test logic, assertions, step names, or feature wording.',
    '- Do NOT add new tests or remove existing ones.',
    '- Only modify selector / getBy* / page.locator(...) calls that are',
    '  implicated by the failure messages.',
    '- Prefer role/name-based locators (getByRole, getByLabel, getByText)',
    '  over raw CSS/XPath.',
    '- If you cannot confidently fix a locator, leave it unchanged.',
    '- Return ONLY the full file contents inside a single fenced code block,',
    '  no commentary, no diff format.',
  ].join('\n');

  const errorsText = errors
    .map((e, i) => `  Failure ${i + 1}: ${e.title}\n    ${e.error.split('\n')[0]}`)
    .join('\n');

  const userPrompt = [
    `FILE: ${filePath}`,
    `LANGUAGE: ${language}`,
    '',
    'FAILURES OBSERVED:',
    errorsText,
    '',
    'PAGE_SNAPSHOT (live locators currently present on the app):',
    '```json',
    JSON.stringify(snapshotCompact, null, 2),
    '```',
    '',
    'CURRENT FILE CONTENTS:',
    '```' + language,
    originalCode,
    '```',
    '',
    'Return the full repaired file body in a single fenced code block.',
  ].join('\n');

  try {
    const response = await llm.generate(systemPrompt, userPrompt, { temperature: 0.1 });
    return extractCodeBlock(response);
  } catch (err) {
    return null;
  }
}

function detectLanguage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.ts' || ext === '.tsx') return 'typescript';
  if (ext === '.feature') return 'gherkin';
  return 'javascript';
}

/**
 * Backup the original file alongside it as `<file>.heal-backup.<timestamp>`.
 * Idempotent for same-timestamp invocations (rare) — overwrites if exists.
 */
function backupFile(absPath, executionId) {
  const dir = path.dirname(absPath);
  const base = path.basename(absPath);
  const backup = path.join(dir, `${base}.heal-backup.${executionId}`);
  fs.copyFileSync(absPath, backup);
  return backup;
}

/**
 * Main entry point. Heals failed tests for a single execution and returns
 * the list of files that were modified so the caller can re-run them.
 *
 * @param {object} args
 * @param {string} args.projectDir   Project root used by Playwright runner
 * @param {string} args.executionId  Tagged onto backups for traceability
 * @param {Array}  args.failedTests  Normalized failed-test list from buildSummary
 * @param {string=} args.appUrl      Live URL of the app under test
 * @param {{username?:string, password?:string}=} args.credentials
 * @param {(evt:any)=>void=} args.emit  Optional SSE-style progress emitter
 * @param {(line:string)=>void=} args.log Optional log writer
 *
 * @returns {Promise<{healedFiles: string[], skipped: Array<{file:string, reason:string}>}>}
 */
async function healFailedTests(args) {
  const {
    projectDir,
    executionId,
    failedTests,
    appUrl,
    credentials = null,
    emit = () => {},
    log = () => {},
  } = args;

  const healedFiles = [];
  const skipped = [];

  if (!appUrl) {
    log('[self-heal] no appUrl provided — skipping');
    return { healedFiles, skipped: [{ file: '*', reason: 'no appUrl provided' }] };
  }
  if (!llm.isConfigured()) {
    log('[self-heal] LLM not configured — skipping');
    return { healedFiles, skipped: [{ file: '*', reason: 'LLM not configured' }] };
  }

  const groups = groupHealableFailures(failedTests);
  if (groups.length === 0) {
    log('[self-heal] no locator-class failures found — nothing to heal');
    return { healedFiles, skipped };
  }

  emit({ type: 'heal', stage: 'capture', message: `Capturing live locators from ${appUrl}` });
  const snapshot = await captureLocatorSnapshot(appUrl, credentials, log);
  if (!snapshot) {
    return { healedFiles, skipped: [{ file: '*', reason: 'locator capture failed' }] };
  }
  const snapshotCompact = compactSnapshot(snapshot);
  log(`[self-heal] captured ${(snapshotCompact || []).length} interactive locators`);

  for (const group of groups) {
    const relFile = group.file;
    const absPath = path.isAbsolute(relFile) ? relFile : path.join(projectDir, relFile);
    if (!fs.existsSync(absPath)) {
      skipped.push({ file: relFile, reason: 'file not found on disk' });
      continue;
    }
    let original;
    try {
      original = fs.readFileSync(absPath, 'utf8');
    } catch (err) {
      skipped.push({ file: relFile, reason: `read failed: ${err.message}` });
      continue;
    }

    emit({ type: 'heal', stage: 'patch', file: relFile, message: `Asking LLM to repair locators in ${relFile}` });
    log(`[self-heal] patching ${relFile} (${group.errors.length} failure${group.errors.length === 1 ? '' : 's'})`);

    const language = detectLanguage(absPath);
    const patched = await patchSpecFile({
      filePath: relFile,
      originalCode: original,
      errors: group.errors,
      snapshotCompact,
      language,
    });

    if (!patched || patched.trim() === original.trim()) {
      skipped.push({ file: relFile, reason: patched ? 'no change proposed' : 'LLM returned no code' });
      continue;
    }

    try {
      const backupPath = backupFile(absPath, executionId);
      fs.writeFileSync(absPath, patched, 'utf8');
      healedFiles.push(relFile);
      log(`[self-heal] patched ${relFile} (backup: ${path.basename(backupPath)})`);
      emit({ type: 'heal', stage: 'patched', file: relFile, backup: path.basename(backupPath) });
    } catch (err) {
      skipped.push({ file: relFile, reason: `write failed: ${err.message}` });
    }
  }

  return { healedFiles, skipped };
}

module.exports = {
  isLocatorFailure,
  groupHealableFailures,
  healFailedTests,
};
