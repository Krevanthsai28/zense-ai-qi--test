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
    dslArray = fallbackParseToDSL(rawText, appUrl, credentials);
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

  // Safety net: if LLM/fallback parsing produced no valid cases, create one
  // deterministic case from the raw text so downstream generation still runs.
  if (written.length === 0) {
    try {
      const fallbackCases = fallbackParseToDSL(rawText, appUrl, credentials);
      for (let i = 0; i < fallbackCases.length; i++) {
        const candidate = normalizeDSL(fallbackCases[i], i + 1, appUrl, credentials);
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
  out.steps = dedupeSteps(out.steps);
  return out;
}

/**
 * Remove duplicate DSL steps so the generated spec doesn't repeat actions.
 * Rule:
 *   Drop a step only when it is identical to the immediately previous step
 *   (action + locator + value). This removes accidental duplicate emissions
 *   while preserving the original manual order including intentional repeats.
 */
function dedupeSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return steps || [];
  const out = [];
  let prevKey = null;
  for (const step of steps) {
    const key = `${step.action}|${step.locator || ''}|${step.value === undefined ? '' : String(step.value)}`;
    if (key === prevKey) continue; // consecutive duplicate only
    prevKey = key;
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

  let best = null;
  let bestScore = 0;

  for (const el of elements) {
    const score = scoreElement(el, hintTokens, action);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  // Try best match if score >= 1 (lowered from 2 for better matching).
  if (best && bestScore >= 1) {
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
      const pwd = elements.find((el) => el._kind === 'input' && el.type === 'password');
      if (pwd) return { locator: pwd.suggestedLocator || fallbackLocator(pwd), locatorType: 'css', isUnique: pwd._isUnique, purpose: 'password', url: pwd._url };
    }
    if (/username|email|userid|user\s*id|e-?mail/.test(hintLower)) {
      let match = elements.find((el) => el._kind === 'input' && (el.type === 'email' || (el.name && /email|user/.test(el.name.toLowerCase()))));
      if (!match) match = elements.find((el) => el._kind === 'input' && el.type === 'text' && (el.name || el.id));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'username', url: match._url };
    }
  }

  if (action === 'click') {
    if (/signin|sign in|login|log in|logon/.test(hintLower)) {
      let match = elements.find((el) => (el._kind === 'button' || el._kind === 'link') && 
                                         (el.text && /signin|sign in|login|log in/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'signin', url: match._url };
    }
    if (/^cart$|shopping\s*cart|my\s*cart|basket|trolley/.test(hintLower)) {
      let match = elements.find((el) => (el._kind === 'button' || el._kind === 'link') && 
                                         (el.text && /cart|basket|bag|trolley/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'cart', url: match._url };
    }
  }

  if (action === 'assert_visible') {
    if (/order|total|charge|price|breakdown/i.test(hintLower)) {
      let match = elements.find((el) => el._kind === 'heading' || (el.text && /order|total|charge|price|breakdown/i.test(el.text)));
      if (match) return { locator: match.suggestedLocator || fallbackLocator(match), locatorType: 'css', isUnique: match._isUnique, purpose: 'order-info', url: match._url };
    }
  }

  return null;
}

/**
 * Return the highest-quality deterministic locator for an element.
 * Priority: id > name > type-css > ariaLabel-css > placeholder-css > dataTestId > null
 */
function strictQualityLocator(el) {
  const tag = (el.tag || '').toLowerCase();
  if (el.id) return `page.locator(${JSON.stringify('#' + el.id)})`;
  if (el.name) return `page.locator(${JSON.stringify('[name="' + el.name + '"]')})`;
  if (el.type && el.type !== 'text' && el.type !== 'submit' && el.type !== 'button') {
    return `page.locator(${JSON.stringify((tag || 'input') + '[type="' + el.type + '"]')})`;
  }
  if (el.ariaLabel) return `page.locator(${JSON.stringify((tag || '*') + '[aria-label="' + el.ariaLabel + '"]')})`;
  if (el.placeholder) return `page.locator(${JSON.stringify((tag || 'input') + '[placeholder="' + el.placeholder + '"]')})`;
  if (el.dataTestId) return `page.getByTestId(${JSON.stringify(el.dataTestId)})`;
  return null;
}

function inferLocatorType(locator) {
  const v = String(locator || '');
  if (/locator\(['"]#/.test(v)) return 'id';
  if (/\[name=/.test(v)) return 'name';
  if (/xpath=/.test(v)) return 'relative-xpath';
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
};
