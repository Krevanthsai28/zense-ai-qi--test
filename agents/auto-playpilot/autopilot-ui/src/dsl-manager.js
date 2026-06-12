/**
 * DSL Manager — single source of truth for parsing, persisting and
 * enriching DSL test-case files under src/dsl/.
 *
 * Schema reference: agents/auto-playpilot/governance/dsl-schema.json
 *
 * Lifecycle
 *  1. parseUploadsToDSL(rawText, configId, appUrl)
 *       → wipes previous DSL files for configId
 *       → asks LLM (with strict schema prompt) to convert raw text
 *       → falls back to a deterministic regex parser if LLM unavailable
 *       → validates each entry against the schema
 *       → writes one <configId>__<tcSlug>.dsl.json file per test case
 *  2. enrichDSLWithLocators(configId, pageDataMap)
 *       → for every step that has a hint, looks up the best real locator
 *         from the MCP page data and rewrites the DSL file in place
 *       → records resolution metadata (_locatorSources) per file
 *  3. listDSLForConfig(configId), readDSLFile(filename)
 *       → consumed by the test-script generator and by API endpoints
 */

const fs = require('fs');
const path = require('path');

const DSL_DIR = path.join(__dirname, 'dsl');
const SCHEMA_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'auto-playpilot',
  'governance',
  'dsl-schema.json',
);

const VALID_ACTIONS = ['navigate', 'type', 'click', 'select', 'check', 'assert_visible'];

// Ensure DSL folder exists at module load (idempotent).
try {
  if (!fs.existsSync(DSL_DIR)) fs.mkdirSync(DSL_DIR, { recursive: true });
} catch (err) {
  console.warn('[DSL] Could not create DSL directory:', err.message);
}

// Load schema once (best effort — used for documentation, validation is hand-rolled).
let schema = null;
try {
  if (fs.existsSync(SCHEMA_PATH)) {
    schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    console.log('[DSL] Loaded schema from:', SCHEMA_PATH);
  } else {
    console.warn('[DSL] Schema file not found at:', SCHEMA_PATH);
  }
} catch (err) {
  console.warn('[DSL] Could not load DSL schema:', err.message);
}

// ── Validation ───────────────────────────────────────────────

function validateDSL(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { valid: false, errors: ['DSL must be an object'] };

  if (!obj.testCaseId || typeof obj.testCaseId !== 'string') {
    errors.push('testCaseId is required and must be a string');
  }
  if (!obj.testCaseName || typeof obj.testCaseName !== 'string') {
    errors.push('testCaseName is required and must be a string');
  }
  if (!Array.isArray(obj.steps)) {
    errors.push('steps must be an array');
  } else {
    obj.steps.forEach((step, idx) => {
      if (!step || typeof step !== 'object') {
        errors.push(`Step ${idx}: must be an object`);
        return;
      }
      if (!VALID_ACTIONS.includes(step.action)) {
        errors.push(`Step ${idx}: action must be one of ${VALID_ACTIONS.join(', ')}`);
      }
      // navigate uses `value` for the URL; everything else needs at least a hint/locator.
      if (step.action !== 'navigate' && !step.locator) {
        errors.push(`Step ${idx} (${step.action}): locator is required`);
      }
    });
  }
  return { valid: errors.length === 0, errors };
}

// ── Filesystem ───────────────────────────────────────────────

function dslFileName(configId, testCaseId) {
  const safeCfg = String(configId || 'default').replace(/[^a-z0-9_-]/gi, '_');
  const safeTc = String(testCaseId || 'tc').replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
  return `${safeCfg}__${safeTc}.dsl.json`;
}

function clearDSLForConfig(configId) {
  if (!fs.existsSync(DSL_DIR)) return 0;
  const prefix = `${String(configId).replace(/[^a-z0-9_-]/gi, '_')}__`;
  let removed = 0;
  for (const f of fs.readdirSync(DSL_DIR)) {
    if (f.startsWith(prefix) && f.endsWith('.dsl.json')) {
      try {
        fs.unlinkSync(path.join(DSL_DIR, f));
        removed += 1;
      } catch (err) {
        console.warn('[DSL] Could not remove old file', f, err.message);
      }
    }
  }
  if (removed) console.log(`[DSL] Cleared ${removed} previous DSL file(s) for ${configId}`);
  return removed;
}

/**
 * Wipe every DSL file under src/dsl/. Called at the start of each
 * generation run so leftover artefacts from prior runs (potentially from a
 * different configId or a crashed run) never leak into the new pipeline.
 */
function clearAllDSL() {
  if (!fs.existsSync(DSL_DIR)) return 0;
  let removed = 0;
  for (const f of fs.readdirSync(DSL_DIR)) {
    if (!f.endsWith('.dsl.json')) continue;
    try {
      fs.unlinkSync(path.join(DSL_DIR, f));
      removed += 1;
    } catch (err) {
      console.warn('[DSL] Could not remove file', f, err.message);
    }
  }
  if (removed) console.log(`[DSL] clearAllDSL — removed ${removed} file(s) at run start`);
  return removed;
}

function writeDSL(configId, dslObject) {
  const validation = validateDSL(dslObject);
  if (!validation.valid) {
    throw new Error(`DSL validation failed for ${dslObject?.testCaseId || '<unknown>'}: ${validation.errors.join('; ')}`);
  }
  if (!fs.existsSync(DSL_DIR)) fs.mkdirSync(DSL_DIR, { recursive: true });
  const filename = dslFileName(configId, dslObject.testCaseId);
  const filePath = path.join(DSL_DIR, filename);
  const enriched = {
    ...dslObject,
    _meta: {
      ...(dslObject._meta || {}),
      configId,
      savedAt: new Date().toISOString(),
    },
  };
  fs.writeFileSync(filePath, JSON.stringify(enriched, null, 2), 'utf8');
  console.log(`[DSL] Wrote ${filename} (${enriched.steps.length} steps)`);
  return { filename, filePath };
}

function readDSLFile(filename) {
  const filePath = path.join(DSL_DIR, filename);
  if (!filePath.startsWith(DSL_DIR)) throw new Error('Path traversal blocked');
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function listDSLForConfig(configId) {
  if (!fs.existsSync(DSL_DIR)) return [];
  const prefix = `${String(configId).replace(/[^a-z0-9_-]/gi, '_')}__`;
  return fs
    .readdirSync(DSL_DIR)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.dsl.json'));
}

// ── Parsing uploads → DSL ────────────────────────────────────

/**
 * Convert raw test-case text into validated DSL files on disk.
 * Tries LLM first (strict schema prompt), then a deterministic fallback.
 *
 * @param {string} rawText  Combined text from uploaded files.
 * @param {string} configId Stable id used to namespace files.
 * @param {string} appUrl   Base application URL (used for navigate steps).
 * @param {object} llmModule The local llm.js module (passed in to avoid cycle).
 * @param {{username?: string, password?: string}|null} credentials Optional configured credentials.
 * @returns {Promise<object[]>} Array of validated DSL objects (also written to disk).
 */
async function parseUploadsToDSL(rawText, configId, appUrl, llmModule, credentials = null) {
  if (!rawText || !rawText.trim()) {
    console.log('[DSL] No raw text provided — skipping parse');
    return [];
  }
  if (!configId) throw new Error('configId is required to parse DSL');

  clearDSLForConfig(configId);

  let dslArray = null;

  // Always run the regex fallback so we can compare step counts below.
  const fallbackArray = fallbackParseToDSL(rawText, appUrl, credentials);

  // Count how many actionable (non-navigate) steps the regex fallback found,
  // keyed by test case index. This is used as a minimum step-count floor.
  const fallbackStepCounts = fallbackArray.map((tc) =>
    (tc.steps || []).filter((s) => s && s.action && s.action !== 'navigate').length
  );

  if (llmModule && typeof llmModule.parseTestCasesToDSL === 'function' && llmModule.isConfigured()) {
    try {
      dslArray = await llmModule.parseTestCasesToDSL(rawText, appUrl);
    } catch (err) {
      console.warn('[DSL] LLM parse failed, falling back to regex parser:', err.message);
    }
  } else {
    console.log('[DSL] LLM not available for parsing — using regex fallback');
  }

  if (!Array.isArray(dslArray) || dslArray.length === 0) {
    dslArray = fallbackArray;
  } else {
    // Per-test-case step-count guard: if the LLM dropped steps compared to the
    // regex fallback, substitute the regex version for that test case so no
    // manual steps are silently lost.
    dslArray = dslArray.map((llmTc, i) => {
      const fallbackTc = fallbackArray[i];
      if (!fallbackTc) return llmTc; // no matching fallback case
      const llmActionable = (llmTc.steps || []).filter(
        (s) => s && s.action && s.action !== 'navigate'
      ).length;
      const fbActionable = fallbackStepCounts[i] || 0;
      if (llmActionable < fbActionable) {
        console.warn(
          `[DSL] LLM produced ${llmActionable} actionable step(s) for TC ${i + 1} ` +
          `but regex fallback found ${fbActionable} — using fallback to preserve all steps`
        );
        // Keep LLM metadata (testCaseId, testCaseName, description) but use fallback steps
        return {
          ...fallbackTc,
          testCaseId: llmTc.testCaseId || fallbackTc.testCaseId,
          testCaseName: llmTc.testCaseName || fallbackTc.testCaseName,
          description: llmTc.description || fallbackTc.description,
        };
      }
      return llmTc;
    });
  }

  const written = [];
  for (let i = 0; i < dslArray.length; i++) {
    const candidate = normalizeDSL(dslArray[i], i + 1, appUrl, credentials);
    const validation = validateDSL(candidate);
    if (!validation.valid) {
      console.warn(`[DSL] Skipping invalid entry #${i + 1}:`, validation.errors.join('; '));
      continue;
    }
    try {
      writeDSL(configId, candidate);
      written.push(candidate);
    } catch (err) {
      console.warn('[DSL] Failed to persist DSL entry:', err.message);
    }
  }

  // Safety net: if LLM/fallback parsing produced no valid cases, use the
  // already-computed fallbackArray (avoids re-parsing the raw text).
  if (written.length === 0) {
    try {
      for (let i = 0; i < fallbackArray.length; i++) {
        const candidate = normalizeDSL(fallbackArray[i], i + 1, appUrl, credentials);
        const validation = validateDSL(candidate);
        if (!validation.valid) continue;
        writeDSL(configId, candidate);
        written.push(candidate);
      }
      if (written.length > 0) {
        console.warn('[DSL] Primary parse produced 0 valid entries; fallback safety parser recovered ' + written.length + ' case(s)');
      }
    } catch (recoveryErr) {
      console.warn('[DSL] Safety fallback parse failed:', recoveryErr.message);
    }
  }

  console.log(`[DSL] Parse complete — ${written.length} valid test case(s) saved for ${configId}`);
  return written;
}

function appendInferredSteps(targetSteps, inferred) {
  if (!inferred) return;
  if (Array.isArray(inferred)) {
    for (const step of inferred) {
      if (step && typeof step === 'object') targetSteps.push(step);
    }
    return;
  }
  if (typeof inferred === 'object') targetSteps.push(inferred);
}

function normalizeDSL(entry, ordinal, appUrl, credentials = null) {
  const out = {
    testCaseId: String(entry?.testCaseId || entry?.id || `TC-${String(ordinal).padStart(3, '0')}`),
    testCaseName: String(entry?.testCaseName || entry?.title || entry?.name || `Test Case ${ordinal}`),
    description: entry?.description || '',
    steps: [],
  };
  const rawSteps = Array.isArray(entry?.steps) ? entry.steps : [];
  // Ensure first step navigates to appUrl when missing.
  const hasNavigate = rawSteps.some((s) => s && s.action === 'navigate');
  if (!hasNavigate && appUrl) {
    out.steps.push({ action: 'navigate', value: appUrl });
  }
  for (const step of rawSteps) {
    if (!step) continue;
    if (typeof step === 'string') {
      const inferred = inferStepFromText(step, appUrl, credentials);
      appendInferredSteps(out.steps, inferred);
      continue;
    }
    if (typeof step !== 'object') continue;
    const action = VALID_ACTIONS.includes(step.action) ? step.action : null;
    if (!action) {
      // Try to infer from a free-text "instruction" property
      const inferred = inferStepFromText(step.instruction || step.text || '', appUrl, credentials);
      appendInferredSteps(out.steps, inferred);
      continue;
    }
    const inferredValue = (step.value !== undefined && String(step.value).trim() !== '')
      ? step.value
      : null;
    out.steps.push({
      action,
      ...(step.locator ? { locator: step.locator } : {}),
      ...(inferredValue !== undefined && inferredValue !== null ? { value: inferredValue } : {}),
    });
  }
  // Normalize locators BEFORE deduplication to catch malformed payloads
  out.steps = normalizeStepLocators(out.steps);
  out.steps = dedupeSteps(out.steps);
  return out;
}

/**
 * Normalize step locators before deduplication.
 * This ensures that malformed payloads (e.g., "locator · value") are split,
 * and all locators are consistently formatted for effective deduplication.
 *
 * Also detects a common LLM mistake: using the VALUE from a preceding `type`
 * step (e.g., password "gw") as the LOCATOR for the next `click` step.
 * When detected, the leaking locator is reset to null so that MCP enrichment
 * and the synthetic-locator fallback can supply the correct expression.
 */
function normalizeStepLocators(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return steps || [];

  // Build a set of values from type steps so we can detect credential leakage.
  const typeValues = new Set();
  for (const step of steps) {
    if (step && step.action === 'type' && step.value && String(step.value).trim()) {
      typeValues.add(String(step.value).trim().toLowerCase());
    }
  }

  return steps.map((step) => {
    if (!step || typeof step !== 'object') return step;

    const out = { ...step };

    // Skip navigate steps — they don't have locators
    if (out.action === 'navigate') return out;

    if (!out.locator || typeof out.locator !== 'string') return out;

    const rawLocator = out.locator.trim();
    let cleanedLocator = rawLocator
      .replace(/^\s*\d+\s*[.)]\s*/, '')
      .replace(/^(?:fill|type|click|press|select|navigate|assert(?:_visible)?)\s*(?:→|->|:|-)\s*/i, '')
      .replace(/\s*(?:,\s*)?the\s+step\s+asks[\s\S]*$/i, '')
      .split('\n')[0]
      .trim();

    // Check for merged "locator · value" format (happens when value field is missing from LLM output)
    // Accept bullet/arrows as separators.
    const merged = cleanedLocator.match(/^(.*?)\s*(?:[·•]|->|=>)\s*(.+)$/);
    if (merged) {
      // Split: first part is locator, second part is value
      out.locator = merged[1].trim();
      // Only set value if the action expects one and we don't already have it
      if (out.value === undefined || String(out.value).trim() === '') {
        out.value = merged[2].trim();
      }
      console.log(`[DSL] normalizeStepLocators — recovered merged payload: locator="${out.locator}" value="${out.value}"`);
    } else {
      out.locator = cleanedLocator;
    }

    // ── Credential-value leakage detection ─────────────────────────────────
    // LLMs sometimes copy the value from the previous type step (e.g., "gw")
    // as the locator for the next click step. Detect this by checking:
    //   1. The step is click or assert_visible (not type/select)
    //   2. The locator exactly matches one of the typed values
    //   3. The locator is short (≤ 20 chars) and looks like a data value
    //      rather than a UI element description
    const locLower = String(out.locator || '').toLowerCase().trim();
    const isActionStep = out.action === 'click' || out.action === 'assert_visible';
    const isLeakedValue = typeValues.has(locLower) && locLower.length <= 20
      && !/button|link|input|field|form|menu|tab|page|submit|login|sign/i.test(locLower);
    if (isActionStep && isLeakedValue) {
      if (out.action === 'click') {
        // Determine whether this is a login-submit click by checking whether
        // any preceding step typed into a password field.
        const stepIndex = steps.indexOf(step);
        const hasPasswordTypeBefore = steps.slice(0, stepIndex).some(
          (s) => s && s.action === 'type' && /password|passcode|pwd/i.test(String(s.locator || ''))
        );
        // Replace leaking locator with a meaningful hint instead of deleting it.
        // This ensures coerceToPlaywrightLocator can still produce a sensible locator
        // when MCP hasn't captured the element.
        out.locator = hasPasswordTypeBefore ? 'Log In' : 'submit button';
        console.warn(`[DSL] normalizeStepLocators — credential-value leakage on click: replaced "${locLower}" → "${out.locator}"`);
      } else {
        // assert_visible with a leaked value — just clear it; MCP will re-resolve
        console.warn(`[DSL] normalizeStepLocators — detected credential-value leakage: action="${out.action}" locator="${out.locator}" — clearing locator for MCP re-resolution`);
        delete out.locator;
      }
    }

    // Normalize placeholder-based locators to consistent format for auth fields
    if (out.locator && /email|password|username|user\s*name/i.test(out.locator)) {
      out.locator = out.locator
        .replace(/input\s*\[\s*placeholder\s*=\s*['"]([^'"]+)['"]\s*\]/gi, 'input[placeholder="$1"]')
        .replace(/input\s*\[\s*placeholder\s*\*=\s*['"]([^'"]+)['"]\s*\]/gi, 'input[placeholder*="$1"]')
        .replace(/input\s*\[\s*type\s*=\s*['"]([^'"]+)['"]\s*\]/gi, 'input[type="$1"]')
        .replace(/\s+/g, ' ');
    }

    return out;
  });
}

/**
 * Remove duplicate DSL steps so the generated spec doesn't repeat actions.
 *
 * Rules applied in order:
 *   1. Navigate to the same URL: globally deduplicated — only the first
 *      occurrence is kept regardless of position.
 *   2. Phantom "click on field" steps: when a locator has a `type` step
 *      with a real value elsewhere in the list, any no-value `click` step
 *      on the same locator is a focus-click artifact and is dropped.
 *      (Pre-scan so the phantom is caught whether it appears before or after
 *      the real type step.)
 *   3. Global duplicate: a step with the same action+locator+value that has
 *      already appeared earlier in the list is dropped.
 *   4. Consecutive exact duplicate (final safety net).
 */
function dedupeSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return steps || [];

  // ── Pre-scan ──────────────────────────────────────────────────────────────
  // Collect every locator for which a `type` step with a real value exists.
  // A valueless `click` on the same locator is a phantom focus-click.
  const typedLocators = new Set();
  // Also collect every unique full step key (action|locator|value) that
  // appears MORE than once so we can globally deduplicate.
  const stepKeyCount = new Map();
  for (const step of steps) {
    if (step.action === 'type' && step.locator &&
        step.value !== undefined && String(step.value).trim() !== '') {
      typedLocators.add(String(step.locator).trim().toLowerCase());
    }
    const k = `${step.action}|${step.locator || ''}|${step.value === undefined ? '' : String(step.value)}`;
    stepKeyCount.set(k, (stepKeyCount.get(k) || 0) + 1);
  }

  // ── Pass 1: deduplicate navigate steps by URL ─────────────────────────────
  const navigateSeen = new Set();
  const afterNavDedup = [];
  for (const step of steps) {
    if (step.action === 'navigate') {
      const navKey = String(step.value || '');
      if (navigateSeen.has(navKey)) {
        console.log(`[DSL] dedupeSteps — dropped duplicate navigate to "${navKey}"`);
        continue;
      }
      navigateSeen.add(navKey);
    }
    afterNavDedup.push(step);
  }

  // ── Pass 2: smart auth-field dedup (email/password fills with same value) ──
  // Track auth-like fills (email/password) so we can deduplicate fills of the
  // same value but different locators (e.g., two email fills on the same page).
  const authFieldSeen = new Map(); // key: "email|value" or "password|value", value: step index
  const authFieldSteps = [];
  
  for (let i = 0; i < afterNavDedup.length; i++) {
    const step = afterNavDedup[i];
    if (!step) continue;
    
    // Detect email/password-like fills
    if ((step.action === 'type' || step.action === 'fill') && step.value !== undefined) {
      const locLow = String(step.locator || '').toLowerCase();
      const valLow = String(step.value).toLowerCase();
      
      if (/email|username|user\s*name/.test(locLow) && valLow.includes('@')) {
        // This is an email fill
        const key = `email|${step.value}`;
        if (authFieldSeen.has(key)) {
          console.log(`[DSL] dedupeSteps — dropped duplicate email fill: "${step.value}" (already filled earlier)`);
          continue;
        }
        authFieldSeen.set(key, i);
      } else if (/password|passcode|pwd/.test(locLow)) {
        // This is a password fill
        const key = `password|${step.value}`;
        if (authFieldSeen.has(key)) {
          console.log(`[DSL] dedupeSteps — dropped duplicate password fill: "****" (already filled earlier)`);
          continue;
        }
        authFieldSeen.set(key, i);
      }
    }
    
    authFieldSteps.push(step);
  }

  // ── Pass 3: phantom clicks + exact duplicate handling ──────────────────────
  const globalSeen = new Set();
  const out = [];
  let prevKey = null;
  for (const step of authFieldSteps) {
    const fullKey = `${step.action}|${step.locator || ''}|${step.value === undefined ? '' : String(step.value)}`;

    // Consecutive exact duplicate — always drop.
    if (fullKey === prevKey) continue;

    // Phantom focus-click: a valueless click on a locator that also has a
    // real `type` step.  Detected by pre-scan so it works whether this step
    // appears before or after the type step.
    const hasNoValue = (step.value === undefined || String(step.value).trim() === '');
    if (step.action === 'click' && hasNoValue && step.locator &&
        typedLocators.has(String(step.locator).trim().toLowerCase())) {
      console.log(`[DSL] dedupeSteps — dropped phantom click on typed locator: "${step.locator}"`);
      continue;
    }

    // Drop exact global duplicates for all actions.
    // This keeps intentional repeats when value/locator/action differ,
    // but removes accidental duplicated steps produced by parser/LLM drift.
    if (globalSeen.has(fullKey)) {
      console.log(`[DSL] dedupeSteps — dropped exact duplicate ${step.action}: "${step.locator || step.value || ''}"`);
      continue;
    }
    globalSeen.add(fullKey);

    prevKey = fullKey;
    out.push(step);
  }
  return out;
}

/**
 * Heuristic parser for plain-text instructions. Produces best-effort DSL
 * entries without an LLM. Used when the LLM is unavailable.
 */
function fallbackParseToDSL(rawText, appUrl, credentials = null) {
  // The reader emits one block per test case separated by `---`. Honour the
  // separator first so we don't bleed steps from one case into the next.
  const blocks = rawText.split(/\n\s*---\s*\n/).map((b) => b.trim()).filter(Boolean);
  const cases = [];
  let counter = 0;

  for (const block of blocks) {
    counter += 1;
    const lines = block.split(/\r?\n/);
    let id = `TC-${String(counter).padStart(3, '0')}`;
    let title = `Test Case ${counter}`;
    const stepsText = [];
    let inSteps = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) { inSteps = false; continue; }

      // [ID:TC00003] Title text…
      const idMatch = line.match(/^\[ID:\s*([^\]]+)\]\s*(.*)$/i);
      if (idMatch) {
        id = idMatch[1].trim().toUpperCase();
        if (idMatch[2]) title = idMatch[2].trim();
        inSteps = false;
        continue;
      }

      // Legacy "TC001:" style
      const legacyId = line.match(/^(TC[_-]?\d+)\s*[:\-]\s*(.*)$/i);
      if (legacyId) {
        id = legacyId[1].toUpperCase();
        if (legacyId[2]) title = legacyId[2].trim();
        inSteps = false;
        continue;
      }

      if (/^title\s*[:\-]/i.test(line)) {
        title = line.replace(/^title\s*[:\-]\s*/i, '').trim();
        inSteps = false;
        continue;
      }
      if (/^preconditions?\s*[:\-]/i.test(line)) { inSteps = false; continue; }
      if (/^expected\s*[:\-]/i.test(line))       { inSteps = false; continue; }
      if (/^steps\s*[:\-]?\s*$/i.test(line))     { inSteps = true; continue; }

      const looksActionLike = /\b(?:enter|type|input|fill|click|tap|press|select|check|tick|toggle|verify|assert|ensure|confirm|see|open|visit|navigate|go\s+to|login|log\s*in)\b/i.test(line);

      // Numbered/bulleted lines belong to the steps section.
      if (inSteps || /^(?:\d+[\.)]|[-*])\s+/.test(line)) {
        stepsText.push(line.replace(/^\s*(?:\d+[\.)]|[-*])\s*/, '').trim());
      } else if (looksActionLike) {
        // Accept free-form action lines even when the source omitted an
        // explicit "Steps:" section or bullet/number formatting.
        stepsText.push(line);
      }
    }

    const tc = {
      testCaseId: id,
      testCaseName: title,
      description: '',
      steps: appUrl ? [{ action: 'navigate', value: appUrl }] : [],
    };
    for (const s of stepsText) {
      const inferred = inferStepFromText(s, appUrl, credentials);
      appendInferredSteps(tc.steps, inferred);
    }
    cases.push(tc);
  }

  return cases;
}

function inferStepFromText(text, appUrl, credentials = null) {
  if (!text) return null;
  const t = text.replace(/^\s*\d+[\.)]\s*/, '').replace(/^[-*]\s*/, '').trim();
  if (!t) return null;
  const lower = t.toLowerCase();

  // Explicit two-field combo line (label/value + label/value + click target).
  // Example: "Enter username 'su' and password 'gw' and click the Login button."
  const authCombo = t.match(/enter\s+([a-z][a-z0-9_\s-]{1,40})\s+["']([^"']+)["']\s+and\s+([a-z][a-z0-9_\s-]{1,40})\s+["']([^"']+)["']\s+and\s+click\s+(?:on\s+)?(?:the\s+)?(.+)/i);
  if (authCombo) {
    const firstLocator = authCombo[1].replace(/\s+(field|input|textbox|box)$/i, '').trim();
    const secondLocator = authCombo[3].replace(/\s+(field|input|textbox|box)$/i, '').trim();
    return [
      { action: 'type', locator: firstLocator || authCombo[1].trim(), value: authCombo[2].trim() },
      { action: 'type', locator: secondLocator || authCombo[3].trim(), value: authCombo[4].trim() },
      { action: 'click', locator: authCombo[5].replace(/\s+(button|link|tab|icon)\.?$/i, '').trim() },
    ];
  }

  // Split compound natural-language instructions into atomic actions when a
  // single line contains multiple action verbs joined by "and/then".
  const splitParts = splitCompoundInstruction(t);
  if (splitParts.length > 1) {
    const out = [];
    let lastAtomicAction = null;
    for (const part of splitParts) {
      let inferred = inferStepFromText(part, appUrl, credentials);
      if (!inferred && lastAtomicAction === 'type') {
        inferred = inferTypeContinuation(part);
      }
      appendInferredSteps(out, inferred);
      if (Array.isArray(inferred) && inferred.length > 0) {
        const last = inferred[inferred.length - 1];
        lastAtomicAction = last && last.action ? last.action : lastAtomicAction;
      } else if (inferred && inferred.action) {
        lastAtomicAction = inferred.action;
      }
    }
    return out;
  }

  // ── Click / tap / press — checked BEFORE navigate so "from the open transactions"
  // does not accidentally trigger the "open" navigate branch.
  const clickQuoted = t.match(/\b(?:click|tap|press)\b[\s\S]*?["']([^"']+)["']/i);
  if (clickQuoted) {
    return { action: 'click', locator: clickQuoted[1].trim() };
  }
  const clickMatch = t.match(/\b(?:click|tap|press)\s+(?:on\s+)?(?:the\s+)?(.+)/i);
  if (clickMatch) {
    return { action: 'click', locator: clickMatch[1].replace(/\s+(button|link|tab|icon)\.?$/i, '').trim() };
  }

  // ── Navigate — checked after click so "open" in a click step doesn't misfire ──
  // Extract URL directly first — handles "Navigate to the application URL https://..." patterns
  const inlineUrl = t.match(/https?:\/\/\S+/i);
  if (inlineUrl) return { action: 'navigate', value: inlineUrl[0].replace(/[.,;)>"']+$/, '') };
  // Plain navigate verb without inline URL (e.g. "Navigate to the login page")
  const navMatch = t.match(/\b(?:navigate to|go to|open|visit)\s+(?:the\s+)?(?:application\s+)?(?:url\s+)?(\S+)/i);
  if (navMatch && !navMatch[1].match(/^(the|a|an|this|that|application|url)$/i)) {
    return { action: 'navigate', value: navMatch[1].replace(/[.,;)>"']+$/, '') };
  }
  if (/\b(navigate|open|launch|visit)\b/.test(lower) && appUrl) {
    return { action: 'navigate', value: appUrl };
  }

  // Pattern: "enter 'value' in the Field" / "enter value in Field" (with or without quotes, with preposition)
  const enterMatch = t.match(/\b(?:enter|type|input|fill)\s+["']?([^"']+?)["']?\s+(?:in(?:to)?|on|for)\s+(?:the\s+)?(.+)/i);
  if (enterMatch) {
    return { action: 'type', locator: enterMatch[2].trim().replace(/\s+(field|input|textbox|box)$/i, '').trim(), value: enterMatch[1].trim() };
  }

  // Pattern: "enter Field 'value'" / "type Field value" — field name BEFORE the value
  // e.g. "Enter Username su" / "Enter Password gw" / "Enter the Password 'gw'"
  const enterFieldValue = t.match(/\b(?:enter|type|input|fill)\s+((?:the\s+)?[a-z][a-z0-9_\s-]{1,40}?)\s+["']([^"']+)["']/i);
  if (enterFieldValue) {
    const fieldHint = enterFieldValue[1]
      .trim()
      .replace(/^the\s+/i, '')       // strip leading "the "
      .replace(/\s+(field|input|textbox|box)$/i, '')
      .trim();
    return { action: 'type', locator: fieldHint, value: enterFieldValue[2].trim() };
  }

  // Pattern: "Enter FieldName value" (no quotes, last word is the value, preceding words are field)
  // e.g. "Enter Username su" → locator "Username", value "su"
  // Only apply when there are exactly 2 tokens after the verb (field + value)
  const enterTwoTokens = t.match(/\b(?:enter|type|input|fill)\s+((?:the\s+)?[a-z][a-z0-9_-]+)\s+([^\s]+)\s*$/i);
  if (enterTwoTokens) {
    const field = enterTwoTokens[1].trim().replace(/^the\s+/i, '').replace(/\s+(field|input|textbox|box)$/i, '').trim();
    const val = enterTwoTokens[2].trim().replace(/[.,;]$/, '');
    // Only use this pattern when "field" looks like a semantic label (not a URL or number)
    if (!/^https?:\/\//.test(val) && field.length >= 2) {
      return { action: 'type', locator: field, value: val };
    }
  }

  const enterShort = t.match(/\b(?:enter|type|input|fill)\s+(.+)/i);
  if (enterShort) {
    // Don't use the value text as a locator — treat the whole fragment as a hint
    // and leave value empty; enrichment will resolve the locator from the hint.
    return { action: 'type', locator: enterShort[1].trim().replace(/\s+(field|input|textbox|box)$/i, '').trim(), value: '' };
  }

  // (click/tap/press patterns are already checked above navigate block)

  const selectMatch = t.match(/\bselect\s+["']?([^"']+?)["']?\s+(?:from|in)\s+(?:the\s+)?(.+)/i);
  if (selectMatch) {
    return { action: 'select', locator: selectMatch[2].trim(), value: selectMatch[1].trim() };
  }

  const checkMatch = t.match(/\b(?:check|tick|toggle)\s+(?:the\s+)?(.+)/i);
  if (checkMatch) {
    return { action: 'check', locator: checkMatch[1].trim() };
  }

  if (/\b(verify|assert|ensure|confirm|see|should\s+see|displayed|visible)\b/.test(lower)) {
    // Keep exact money/ID/text tokens when present so downstream matching can
    // bind to the real element text rather than broad semantic hints.
    const quoted = t.match(/["']([^"']+)["']/);
    if (quoted && quoted[1]) {
      return { action: 'assert_visible', locator: quoted[1].trim() };
    }
    const money = t.match(/([$€£]\s?[0-9][0-9,]*(?:\.[0-9]{2})?)/);
    if (money && money[1]) {
      return { action: 'assert_visible', locator: money[1].replace(/\s+/g, '') };
    }
    const target = t.replace(/^(verify|assert|ensure|confirm|see|that|the)\s+/i, '').replace(/\s+(is|are)\s+(visible|displayed|shown).*/i, '').trim();
    return { action: 'assert_visible', locator: target || t };
  }

  return null;
}

function inferTypeContinuation(text) {
  const t = String(text || '').replace(/^\s*(?:and\s+)?/i, '').trim();
  if (!t) return null;

  // Example: Password "Password@123" password field
  let m = t.match(/^(?:the\s+)?([a-z][a-z0-9_\s-]{1,40})\s+["']([^"']+)["']\s+(?:in(?:to)?|on|for)?\s*(?:the\s+)?(.+)$/i);
  if (m) {
    const locator = (m[3] || m[1] || '').replace(/\s+(field|input|textbox|box)$/i, '').trim();
    if (locator) return { action: 'type', locator, value: m[2].trim() };
  }

  // Example: "Password@123" in password field
  m = t.match(/^["']([^"']+)["']\s+(?:in(?:to)?|on|for)\s+(?:the\s+)?(.+)$/i);
  if (m) {
    const locator = (m[2] || '').replace(/\s+(field|input|textbox|box)$/i, '').trim();
    if (locator) return { action: 'type', locator, value: m[1].trim() };
  }

  return null;
}

function splitCompoundInstruction(text) {
  const src = String(text || '').trim();
  if (!src) return [];
  const actionVerbRe = /\b(?:enter|type|input|fill|click|tap|press|select|check|tick|toggle|verify|assert|ensure|confirm|see|open|visit|navigate|go\s+to|login|log\s*in)\b/gi;
  const verbs = src.match(actionVerbRe) || [];
  if (verbs.length < 2) return [src];

  const parts = src
    .split(/\s+(?:and\s+then|then|and)\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) return [src];
  return parts;
}

// ── Locator enrichment using MCP page data ────────────────────

/**
 * Update DSL files for a config with real locators resolved from the
 * extracted MCP page data. Mutates the on-disk DSL JSON in place.
 *
 * @param {string} configId
 * @param {Map<string, object>|object} pageDataMap  url → MCP pageData
 * @returns {{ resolved: number, total: number, perFile: object[] }}
 */
function enrichDSLWithLocators(configId, pageDataMap) {
  const files = listDSLForConfig(configId);
  const map = pageDataMap instanceof Map ? pageDataMap : new Map(Object.entries(pageDataMap || {}));
  const allElements = collectAllElements(map);

  let totalSteps = 0;
  let resolvedSteps = 0;
  const perFile = [];

  for (const filename of files) {
    const dsl = readDSLFile(filename);
    if (!dsl) continue;
    const sources = {};
    let fileTotal = 0;
    let fileResolved = 0;
    let activeUrl = null;

    dsl.steps = dsl.steps.map((step, idx) => {
      if (step.action === 'navigate') {
        activeUrl = step.value || activeUrl;
        return step;
      }
      fileTotal += 1;
      totalSteps += 1;
      const hint = step.locator || '';
      // If the hint already looks like a real locator (page....), keep it.
      if (isResolvedLocator(hint)) {
        fileResolved += 1;
        resolvedSteps += 1;
        return step;
      }
      const candidates = activeUrl && map.get(activeUrl) ? collectElementsFromPage(map.get(activeUrl)) : allElements;
      const resolved = resolveHintToLocator(hint, step.action, candidates);
      if (resolved) {
        sources[`step_${idx}`] = {
          hint,
          locator: resolved.locator,
          locatorType: resolved.locatorType || null,
          isUnique: resolved.isUnique === true,
          source: 'mcp',
          purpose: resolved.purpose,
          page: resolved.url || activeUrl || null,
        };
        fileResolved += 1;
        resolvedSteps += 1;
        return { ...step, locator: resolved.locator };
      }
      return step;
    });

    dsl._meta = {
      ...(dsl._meta || {}),
      enrichedAt: new Date().toISOString(),
      locatorSources: sources,
      coverage: {
        total: fileTotal,
        resolved: fileResolved,
        percent: fileTotal === 0 ? 100 : Math.round((fileResolved / fileTotal) * 100),
      },
    };

    fs.writeFileSync(path.join(DSL_DIR, filename), JSON.stringify(dsl, null, 2), 'utf8');
    perFile.push({ filename, total: fileTotal, resolved: fileResolved });
  }

  console.log(`[DSL] Enriched ${files.length} file(s): ${resolvedSteps}/${totalSteps} steps got real locators`);
  return { resolved: resolvedSteps, total: totalSteps, perFile };
}

function collectElementsFromPage(pageData) {
  if (!pageData || !pageData.success || !pageData.data) return [];
  const data = pageData.data;
  const url = data.url;
  const collect = (arr, kind) => (arr || []).map((el) => ({ ...el, _kind: kind, _url: url }));
  return [
    ...collect(data.inputs, 'input'),
    ...collect(data.buttons, 'button'),
    ...collect(data.links, 'link'),
    ...collect(data.headings, 'heading'),
    // Text nodes: table cells, labels, spans with monetary/ID/status text.
    // Used for assert_visible steps that target non-interactive content.
    ...collect(data.texts, 'text'),
  ];
}

function collectAllElements(pageDataMap) {
  const all = [];
  for (const [, value] of pageDataMap) {
    all.push(...collectElementsFromPage(value));
  }
  return all;
}

/**
 * Split text into lowercase tokens, handling camelCase and separator chars.
 * e.g. "userNameField" -> ["user","name","field"]
 *      "sign-in_link"  -> ["sign","in","link"]
 */
function tokenise(text) {
  return String(text || '')
    // split camelCase / PascalCase
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    // treat hyphens, underscores, dots as spaces
    .replace(/[-_.]+/g, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

function resolveHintToLocator(hint, action, elements) {
  if (!hint || elements.length === 0) return null;
  const hintTokens = tokenise(hint);
  const hintLower = String(hint).toLowerCase();

  // If hint is already a concrete Playwright/CSS/XPath locator, preserve it.
  if (isResolvedLocator(hint)) {
    return {
      locator: String(hint).trim(),
      locatorType: inferLocatorType(hint),
      isUnique: true,
      purpose: 'pre-resolved',
      url: null,
    };
  }

  // ── Fast path: exact text match on button/link elements for click hints ──
  // This catches "Login button", "Sign In button", "Submit" hints directly.
  if (action === 'click' || action === 'assert_visible') {
    // Extract the core label from hints like "Login button", "Sign In button", "Submit button"
    const labelHint = hintLower
      .replace(/\b(button|link|tab|icon|element)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (labelHint) {
      // Try exact text match first (most reliable for buttons)
      const exactMatch = elements.find((el) => {
        const elText = String(el.text || '').toLowerCase().trim();
        return elText === labelHint || elText === hintLower.trim();
      });
      if (exactMatch) {
        const locator = strictQualityLocator(exactMatch) || exactMatch.suggestedLocator || fallbackLocator(exactMatch);
        return {
          locator,
          locatorType: inferLocatorType(locator),
          isUnique: exactMatch._isUnique === true,
          purpose: exactMatch.purpose || exactMatch._kind,
          url: exactMatch._url,
        };
      }
      // Try partial/contains match for button text
      const partialMatch = elements.find((el) => {
        if (el._kind !== 'button' && el._kind !== 'link') return false;
        const elText = String(el.text || '').toLowerCase().trim();
        return elText.includes(labelHint) || labelHint.includes(elText);
      });
      if (partialMatch) {
        const locator = strictQualityLocator(partialMatch) || partialMatch.suggestedLocator || fallbackLocator(partialMatch);
        return {
          locator,
          locatorType: inferLocatorType(locator),
          isUnique: partialMatch._isUnique === true,
          purpose: partialMatch.purpose || partialMatch._kind,
          url: partialMatch._url,
        };
      }
    }
  }

  let best = null;
  let bestScore = 0;

  for (const el of elements) {
    const score = scoreElement(el, hintTokens, action);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  // Require a minimum confidence so weak token overlap doesn't pick wrong elements.
  if (best && bestScore >= 3) {
    const locator = strictQualityLocator(best) || best.suggestedLocator || fallbackLocator(best);
    const locatorType = inferLocatorType(locator);
    return {
      locator,
      locatorType,
      isUnique: best._isUnique === true,
      purpose: best.purpose || best._kind,
      url: best._url,
    };
  }

  // Fallback: pattern-based matching for common cases
  if (action === 'type') {
    if (/password|pwd|passcode/.test(hintLower)) {
      const pwd = elements.find((el) => el._kind === 'input' && el.type === 'password' && el.visible !== false);
      if (pwd) return { locator: pwd.suggestedLocator || fallbackLocator(pwd), locatorType: 'css', isUnique: pwd._isUnique, purpose: 'password', url: pwd._url };
    }
    if (/username|email|userid|user\s*id|e-?mail/.test(hintLower)) {
      let match = elements.find((el) => el._kind === 'input' && el.visible !== false && (el.name && /^login$/i.test(String(el.name || ''))));
      if (!match) match = elements.find((el) => el._kind === 'input' && el.visible !== false && (el.type === 'email' || (el.name && /email|user|login/.test(el.name.toLowerCase()))));
      if (!match) match = elements.find((el) => el._kind === 'input' && el.visible !== false && el.type === 'text' && (el.name || el.id));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'username', url: match._url };
    }
  }

  if (action === 'click') {
    // If the hint contains a quoted/id token (e.g. transaction id), bind exact text first.
    const idLike = hintLower.match(/["']?([0-9]{6,})["']?/);
    if (idLike && idLike[1]) {
      const token = idLike[1];
      const exactId = elements.find((el) =>
        (el._kind === 'link' || el._kind === 'button' || el._kind === 'input') &&
        String(el.text || '').includes(token)
      );
      if (exactId) {
        return { locator: exactId.suggestedLocator || fallbackLocator(exactId), locatorType: 'css', isUnique: exactId._isUnique, purpose: 'transaction-id', url: exactId._url };
      }
    }

    if (/my\s*submissions?|submission/.test(hintLower)) {
      let match = elements.find((el) => (el._kind === 'button' || el._kind === 'link') &&
                                         (el.text && /my\s*submissions?|submission/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'my-submissions', url: match._url };
    }
    if (/signin|sign in|login|log in|logon/.test(hintLower)) {
      let match = elements.find((el) => (el._kind === 'button' || el._kind === 'link') &&
                                         (el.text && /signin|sign in|login|log in/i.test(el.text)));
      if (match) {
        const loc = strictQualityLocator(match) || match.suggestedLocator || fallbackLocator(match);
        return { locator: loc, locatorType: inferLocatorType(loc), isUnique: match._isUnique, purpose: 'signin', url: match._url };
      }
    }
    if (/^cart$|shopping\s*cart|my\s*cart|basket|trolley/.test(hintLower)) {
      let match = elements.find((el) => (el._kind === 'button' || el._kind === 'link') &&
                                         (el.text && /cart|basket|bag|trolley/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'cart', url: match._url };
    }
  }

  if (action === 'assert_visible') {
    const money = hintLower.match(/[$€£]\s?[0-9][0-9,]*(?:\.[0-9]{2})?/);
    if (money && money[0]) {
      const token = money[0].replace(/\s+/g, '');
      const exactMoney = elements.find((el) => String(el.text || '').replace(/\s+/g, '').includes(token));
      if (exactMoney) {
        return { locator: exactMoney.suggestedLocator || fallbackLocator(exactMoney), locatorType: 'css', isUnique: exactMoney._isUnique, purpose: 'amount', url: exactMoney._url };
      }
    }
    if (/order|total|charge|price|breakdown|premium/i.test(hintLower)) {
      let match = elements.find((el) => el._kind === 'heading' || (el.text && /order|total|charge|price|breakdown|premium/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'order-info', url: match._url };
    }

    // ── Final catch-all for assert_visible ─────────────────────────────────
    // If no specific element was found in the captured DOM pool, fall back to
    // page.getByText() which searches ALL visible text nodes — table cells, spans,
    // paragraphs, etc. This is the semantically correct Playwright idiom for
    // "verify that text is visible anywhere on the page".
    return {
      locator: `page.getByText(${JSON.stringify(hint)}, { exact: false })`,
      locatorType: 'text',
      isUnique: false,
      purpose: 'assert-visible-text',
      url: null,
    };
  }

  return null;
}

/**
 * Return the highest-quality deterministic locator for an element.
 * Priority: id > name > type-css > ariaLabel-css > role+name(getByRole) > placeholder-css > dataTestId > null
 */
function strictQualityLocator(el) {
  const tag = (el.tag || '').toLowerCase();
  if (el.id) return `page.locator(${JSON.stringify('#' + el.id)})`;
  if (el.name) return `page.locator(${JSON.stringify('[name="' + el.name + '"]')})`;
  if (el.type && el.type !== 'text' && el.type !== 'submit' && el.type !== 'button') {
    return `page.locator(${JSON.stringify((tag || 'input') + '[type="' + el.type + '"]')})`;
  }
  if (el.ariaLabel) return `page.locator(${JSON.stringify((tag || '*') + '[aria-label="' + el.ariaLabel + '"]')})`;
  // Prefer getByRole+name over CSS role selector — avoids ambiguous div[role="button"] matches
  if (el.role && el.text && el.text.trim()) {
    const roleMap = { button: 'button', link: 'link', tab: 'tab', checkbox: 'checkbox', radio: 'radio', menuitem: 'menuitem', option: 'option', heading: 'heading', combobox: 'combobox', textbox: 'textbox' };
    const pw = roleMap[(el.role || '').toLowerCase()] || (el.role || '').toLowerCase();
    return `page.getByRole('${pw}', { name: ${JSON.stringify(el.text.trim().slice(0, 60))} })`;
  }
  if (el.text && (tag === 'button' || tag === 'a')) {
    const pwRole = tag === 'a' ? 'link' : 'button';
    return `page.getByRole('${pwRole}', { name: ${JSON.stringify(el.text.trim().slice(0, 60))} })`;
  }
  if (el.placeholder) return `page.locator(${JSON.stringify((tag || 'input') + '[placeholder="' + el.placeholder + '"]')})`;
  if (el.dataTestId) return `page.getByTestId(${JSON.stringify(el.dataTestId)})`;
  return null;
}

function inferLocatorType(locator) {
  const v = String(locator || '');
  if (/locator\(['"]#/.test(v)) return 'id';
  if (/\[name=/.test(v)) return 'name';
  if (/xpath=/.test(v)) return 'relative-xpath';
  if (/getByRole\(/.test(v)) return 'role';
  if (/getByLabel\(/.test(v)) return 'label';
  if (/getByPlaceholder\(/.test(v)) return 'placeholder';
  if (/getByText\(/.test(v)) return 'text';
  if (/getByTestId\(/.test(v)) return 'testid';
  return 'css';
}

function scoreElement(el, hintTokens, action) {
  // Tokenise every identity attribute of the element with the same splitter.
  // Include el.type so hints like "password field" match input[type="password"].
  const elTokens = [
    ...tokenise(el.id),
    ...tokenise(el.name),
    ...tokenise(el.type),
    ...tokenise(el.ariaLabel),
    ...tokenise(el.placeholder),
    ...tokenise(el.text),
    ...tokenise(el.dataTestId),
    ...tokenise(el.purpose),
  ];

  if (elTokens.length === 0) return 0;

  let score = 0;
  for (const ht of hintTokens) {
    if (elTokens.includes(ht)) {
      score += 3; // exact token match
    } else if (elTokens.some((et) => et.startsWith(ht) || ht.startsWith(et))) {
      score += 1; // prefix match (partial)
    }
  }

  // Action-affinity bonuses — do not depend on domain knowledge.
  if (action === 'click' && el._kind === 'button') score += 2;
  if (action === 'click' && el._kind === 'link') score += 1;
  if (action === 'type' && el._kind === 'input') score += 2;
  if (action === 'select' && el._kind === 'input' && (el.tag || '').toLowerCase() === 'select') score += 3;
  if (action === 'assert_visible' && (el._kind === 'heading' || el.text)) score += 1;

  // Small bonus for elements that have strong identity attributes (id/name)
  // so they are preferred over anonymous elements with the same text.
  if (el.id || el.name) score += 1;

  return score;
}

function fallbackLocator(el) {
  if (el.dataTestId) return `page.getByTestId('${el.dataTestId}')`;
  if (el.id) return `page.locator('#${el.id}')`;
  if (el.name) return `page.locator('[name="${el.name}"]')`;
  if (el.text) return `page.getByText(${JSON.stringify(el.text.slice(0, 60))})`;
  return `page.locator('${el.tag || 'body'}')`;
}

// ── Test-case → page-object grouping ─────────────────────────

/**
 * Return URLs touched by a DSL file (every navigate step).
 */
function urlsForDSL(dsl) {
  const urls = [];
  for (const step of dsl.steps || []) {
    if (step.action === 'navigate' && step.value) urls.push(step.value);
  }
  return urls;
}

/**
 * Steps that should be backed by page-object methods (non-navigate, locator-bearing).
 */
function actionableSteps(dsl) {
  return (dsl.steps || []).filter((s) => s.action !== 'navigate' && s.locator && isResolvedLocator(s.locator));
}

function isResolvedLocator(locator) {
  const loc = String(locator || '').trim();
  if (!loc) return false;
  return /^page\./.test(loc)
    || /^(#|\.|\[|\/\/|xpath=|css=)/i.test(loc)
    || /^([a-z][a-z0-9_-]*)\s*(\[|\.|#|:)/i.test(loc);
}

module.exports = {
  DSL_DIR,
  schema,
  validateDSL,
  clearDSLForConfig,
  clearAllDSL,
  writeDSL,
  readDSLFile,
  listDSLForConfig,
  parseUploadsToDSL,
  enrichDSLWithLocators,
  urlsForDSL,
  actionableSteps,
  // Exposed for tests / advanced use:
  fallbackParseToDSL,
  inferStepFromText,
  resolveHintToLocator,
  normalizeStepLocators,
};
