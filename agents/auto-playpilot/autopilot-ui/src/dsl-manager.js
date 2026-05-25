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
 * @returns {Promise<object[]>} Array of validated DSL objects (also written to disk).
 */
async function parseUploadsToDSL(rawText, configId, appUrl, llmModule) {
  if (!rawText || !rawText.trim()) {
    console.log('[DSL] No raw text provided — skipping parse');
    return [];
  }
  if (!configId) throw new Error('configId is required to parse DSL');

  clearDSLForConfig(configId);

  let dslArray = null;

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
    dslArray = fallbackParseToDSL(rawText, appUrl);
  }

  const written = [];
  for (let i = 0; i < dslArray.length; i++) {
    const candidate = normalizeDSL(dslArray[i], i + 1, appUrl);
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

  console.log(`[DSL] Parse complete — ${written.length} valid test case(s) saved for ${configId}`);
  return written;
}

function normalizeDSL(entry, ordinal, appUrl) {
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
      const inferred = inferStepFromText(step, appUrl);
      if (inferred) out.steps.push(inferred);
      continue;
    }
    if (typeof step !== 'object') continue;
    const action = VALID_ACTIONS.includes(step.action) ? step.action : null;
    if (!action) {
      // Try to infer from a free-text "instruction" property
      const inferred = inferStepFromText(step.instruction || step.text || '', appUrl);
      if (inferred) out.steps.push(inferred);
      continue;
    }
    out.steps.push({
      action,
      ...(step.locator ? { locator: step.locator } : {}),
      ...(step.value !== undefined ? { value: step.value } : {}),
    });
  }
  out.steps = dedupeSteps(out.steps);
  return out;
}

/**
 * Remove duplicate DSL steps so the generated spec doesn't repeat actions.
 * Two rules:
 *   1. Drop a step if it is identical to the immediately previous step
 *      (action + locator + value). This catches LLM emitting both an
 *      explicit and an implicit duplicate of the same instruction.
 *   2. Drop subsequent identical (action,locator,value) tuples globally so
 *      we never click/type/assert the same element twice in a row through
 *      the whole test. Navigate steps are kept so we can re-enter pages.
 */
function dedupeSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return steps || [];
  const seen = new Set();
  const out = [];
  let prevKey = null;
  for (const step of steps) {
    const key = `${step.action}|${step.locator || ''}|${step.value === undefined ? '' : String(step.value)}`;
    if (key === prevKey) continue; // rule 1 — consecutive duplicate
    if (step.action !== 'navigate' && seen.has(key)) continue; // rule 2 — global duplicate (except navigate)
    seen.add(key);
    prevKey = key;
    out.push(step);
  }
  return out;
}

/**
 * Heuristic parser for plain-text instructions. Produces best-effort DSL
 * entries without an LLM. Used when the LLM is unavailable.
 */
function fallbackParseToDSL(rawText, appUrl) {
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

      // Numbered/bulleted lines belong to the steps section.
      if (inSteps || /^(?:\d+[\.)]|[-*])\s+/.test(line)) {
        stepsText.push(line.replace(/^\s*(?:\d+[\.)]|[-*])\s*/, '').trim());
      }
    }

    const tc = {
      testCaseId: id,
      testCaseName: title,
      description: '',
      steps: appUrl ? [{ action: 'navigate', value: appUrl }] : [],
    };
    for (const s of stepsText) {
      const inferred = inferStepFromText(s, appUrl);
      if (inferred) tc.steps.push(inferred);
    }
    cases.push(tc);
  }

  return cases;
}

function inferStepFromText(text, appUrl) {
  if (!text) return null;
  const t = text.replace(/^\s*\d+[\.)]\s*/, '').replace(/^[-*]\s*/, '').trim();
  if (!t) return null;
  const lower = t.toLowerCase();

  const navMatch = t.match(/\b(?:navigate to|go to|open|visit)\s+(\S+)/i);
  if (navMatch) return { action: 'navigate', value: navMatch[1].replace(/[.,;]$/, '') };
  if (/\b(navigate|open|launch|visit)\b/.test(lower) && appUrl) {
    return { action: 'navigate', value: appUrl };
  }

  const enterMatch = t.match(/\b(?:enter|type|input|fill)\s+["']?([^"']+?)["']?\s+(?:in(?:to)?|on|for)\s+(?:the\s+)?(.+)/i);
  if (enterMatch) {
    return { action: 'type', locator: enterMatch[2].trim().replace(/\s+(field|input|textbox|box)$/i, '').trim(), value: enterMatch[1].trim() };
  }
  const enterShort = t.match(/\b(?:enter|type|input|fill)\s+(.+)/i);
  if (enterShort) {
    return { action: 'type', locator: enterShort[1].trim(), value: '' };
  }

  const clickMatch = t.match(/\b(?:click|tap|press)\s+(?:on\s+)?(?:the\s+)?(.+)/i);
  if (clickMatch) {
    return { action: 'click', locator: clickMatch[1].replace(/\s+(button|link|tab|icon)$/i, '').trim() };
  }

  const selectMatch = t.match(/\bselect\s+["']?([^"']+?)["']?\s+(?:from|in)\s+(?:the\s+)?(.+)/i);
  if (selectMatch) {
    return { action: 'select', locator: selectMatch[2].trim(), value: selectMatch[1].trim() };
  }

  const checkMatch = t.match(/\b(?:check|tick|toggle)\s+(?:the\s+)?(.+)/i);
  if (checkMatch) {
    return { action: 'check', locator: checkMatch[1].trim() };
  }

  if (/\b(verify|assert|ensure|confirm|see|should\s+see|displayed|visible)\b/.test(lower)) {
    const target = t.replace(/^(verify|assert|ensure|confirm|see|that|the)\s+/i, '').replace(/\s+(is|are)\s+(visible|displayed|shown).*/i, '').trim();
    return { action: 'assert_visible', locator: target || t };
  }

  return null;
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
      if (/^page\./.test(hint) || /^[#.\[]/.test(hint)) {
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
  ];
}

function collectAllElements(pageDataMap) {
  const all = [];
  for (const [, value] of pageDataMap) {
    all.push(...collectElementsFromPage(value));
  }
  return all;
}

function resolveHintToLocator(hint, action, elements) {
  if (!hint || elements.length === 0) return null;
  const target = hint.toLowerCase();
  const tokens = target.split(/[^a-z0-9]+/).filter((t) => t.length > 1);

  let best = null;
  let bestScore = 0;

  for (const el of elements) {
    const score = scoreElement(el, tokens, action);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (!best || bestScore < 2) return null;

  return {
    locator: best.suggestedLocator || fallbackLocator(best),
    purpose: best.purpose || best._kind,
    url: best._url,
  };
}

function scoreElement(el, tokens, action) {
  const haystacks = [
    el.text,
    el.ariaLabel,
    el.placeholder,
    el.name,
    el.id,
    el.dataTestId,
    el.purpose,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (!haystacks) return 0;

  let score = 0;
  for (const token of tokens) {
    if (haystacks.includes(token)) score += 2;
  }
  // Action-affinity bonuses.
  if (action === 'click' && (el._kind === 'button' || el._kind === 'link')) score += 1;
  if (action === 'type' && el._kind === 'input') score += 1;
  if (action === 'select' && el._kind === 'input' && el.tag === 'select') score += 2;
  if (action === 'assert_visible' && (el._kind === 'heading' || el.text)) score += 1;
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
  return (dsl.steps || []).filter((s) => s.action !== 'navigate' && s.locator);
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
};
