/**
 * QA Autopilot — Project Generator
 * Creates the scaffold folder structure and config files for each framework/language combo
 * Now with LLM-powered intelligent test script generation!
 */

const fs   = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { execSync, spawnSync, spawn } = require('child_process');
const llm = require('./llm');
const dslManager = require('./dsl-manager');
const mcpClient = require('./mcp-client');
const { retrieveKnowledgeContext } = require('./knowledge_client');
const { getDomainContext } = require('./domain-packs');
const { analyseRepository, extractAutomatedTestTitles, normalizeTitle, enhanceProfileWithLlm, safeRead } = require('./framework-analyzer');

/**
 * Read and parse test case files to extract test case content.
 *
 * Supports: .txt, .xlsx, .xls, .csv, .json
 *
 * For tabular files (xlsx/xls/csv) the columns are matched by HEADER NAME
 * (case-insensitive, ignores spaces/underscores) so we don't lose data when
 * the column order differs. The full step list is preserved verbatim — pipe
 * (`|`) and newline separators are normalised so each atomic step lands on
 * its own line, which makes it trivial for the LLM/DSL parser to emit one
 * DSL step per source step.
 *
 * @param {Array} testCaseFiles  Array of { path, originalName }
 * @returns {string}             Combined, structured test case content
 */
function readTestCaseFiles(testCaseFiles = []) {
  const blocks = [];
  console.log(`[readTestCaseFiles] Processing ${testCaseFiles.length} file(s)`);

  for (const file of testCaseFiles) {
    if (!file.path || !fs.existsSync(file.path)) {
      console.warn(`[readTestCaseFiles] Skipping file - path missing or not found:`, file.path || '(no path)', file.originalName || '');
      continue;
    }

    const ext = path.extname(file.originalName || file.path).toLowerCase();

    try {
      if (ext === '.xlsx' || ext === '.xls') {
        const workbook = XLSX.readFile(file.path);
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
          blocks.push(...extractTabularTestCases(rows, sheetName));
        }
      } else if (ext === '.csv') {
        const content = fs.readFileSync(file.path, 'utf8');
        const rows = parseSimpleCsv(content);
        blocks.push(...extractTabularTestCases(rows, file.originalName || 'csv'));
      } else if (ext === '.json') {
        const json = JSON.parse(fs.readFileSync(file.path, 'utf8'));
        if (Array.isArray(json)) {
          json.forEach((tc, i) => blocks.push(formatJsonTestCase(tc, i + 1)));
        }
      } else {
        const content = fs.readFileSync(file.path, 'utf8');
        blocks.push(content);
      }
    } catch (err) {
      console.warn(`[readTestCaseFiles] Failed to parse ${file.originalName}:`, err.message);
    }
  }

  const combined = blocks.filter(Boolean).join('\n\n---\n\n');
  console.log(`[readTestCaseFiles] Extracted ${blocks.length} test case block(s) (${combined.length} chars)`);
  return combined;
}

/**
 * Locate the header row in a sheet (the first row that contains a known
 * column name). Returns -1 if no recognisable header is found.
 */
function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const normalised = row.map((c) => normalizeHeader(c));
    const score = normalised.reduce((acc, h) => acc + (HEADER_HINTS_FLAT.includes(h) ? 1 : 0), 0);
    if (score >= 2) return i;
  }
  return -1;
}

const HEADER_ALIASES = {
  testCaseId: ['testcaseid', 'tcid', 'tc', 'id', 'testid', 'caseid', 'testcasenumber', 'tcnumber', 'tcno'],
  title:      ['title', 'testcasename', 'name', 'scenario', 'summary', 'description', 'testcasetitle'],
  steps:      ['steps', 'teststeps', 'step', 'action', 'actions', 'procedure', 'testprocedure'],
  expected:   ['expectedresult', 'expected', 'expectedresults', 'expectedoutcome', 'result'],
  precond:    ['preconditions', 'precondition', 'prerequisites', 'prerequisite', 'setup'],
};

const HEADER_HINTS_FLAT = Object.values(HEADER_ALIASES).flat();

function normalizeHeader(cell) {
  return String(cell || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Build a column index map from a header row using the alias table.
 */
function mapColumns(headerRow) {
  const map = {};
  headerRow.forEach((cell, idx) => {
    const norm = normalizeHeader(cell);
    if (!norm) return;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (map[field] === undefined && aliases.includes(norm)) {
        map[field] = idx;
        break;
      }
    }
  });
  return map;
}

/**
 * Convert a tabular sheet into a list of formatted test case blocks. Steps
 * are split on `|` and newline so each atomic step appears on its own line.
 *
 * If no recognisable header row is found, falls back to positional columns
 * (id, title, steps, expected) so legacy templates still parse.
 */
function extractTabularTestCases(rows, sheetLabel) {
  const blocks = [];
  if (!Array.isArray(rows) || rows.length === 0) return blocks;

  const headerIdx = findHeaderRow(rows);
  let columns = {};
  let dataStart = 0;

  if (headerIdx >= 0) {
    columns = mapColumns(rows[headerIdx]);
    dataStart = headerIdx + 1;
    console.log(`[readTestCaseFiles] '${sheetLabel}' header at row ${headerIdx} → columns:`, columns);
  } else {
    columns = { testCaseId: 0, title: 1, steps: 2, expected: 3 };
    dataStart = (rows[0] && typeof rows[0][0] === 'string' && /test|title|id/i.test(rows[0][0])) ? 1 : 0;
    console.warn(`[readTestCaseFiles] '${sheetLabel}' no header detected — using positional columns`);
  }

  for (let i = dataStart; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === '' || c === null || c === undefined)) continue;

    const tcId = pickCell(row, columns.testCaseId);
    const title = pickCell(row, columns.title);
    const stepsRaw = pickCell(row, columns.steps);
    const expected = pickCell(row, columns.expected);
    const precond = pickCell(row, columns.precond);

    if (!title && !stepsRaw && !tcId) continue;

    const steps = splitSteps(stepsRaw);
    const safeId = tcId || `TC${String(i).padStart(3, '0')}`;
    const safeTitle = title || `Test Case ${i}`;

    let block = `[ID:${safeId}] ${safeTitle}`;
    if (precond) block += `\nPreconditions: ${precond}`;
    if (steps.length > 0) {
      block += `\nSteps:\n` + steps.map((s, idx) => `  ${idx + 1}. ${s}`).join('\n');
    }
    if (expected) block += `\nExpected: ${expected}`;
    blocks.push(block);
  }

  return blocks;
}

function pickCell(row, idx) {
  if (idx === undefined || idx === null) return '';
  const v = row[idx];
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

/**
 * Split a steps cell into atomic steps. Authors commonly use `|`, newlines,
 * or numbered prefixes ("1.", "Step 1:") to separate steps. We honour all of
 * them, then strip leading numbering so each step starts with the action.
 */
function splitSteps(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/\r?\n|\s*\|\s*/)
    .map((s) => s.replace(/^\s*(?:step\s*)?\d+[\.\)\:\-]\s*/i, '').trim())
    .filter((s) => s.length > 0);
}

/**
 * Minimal CSV splitter that handles quoted cells with commas/newlines.
 * Avoids pulling in a heavyweight CSV dependency just for this one path.
 */
function parseSimpleCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') { inQuotes = false; }
      else { cell += c; }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
      row = []; cell = '';
      if (c === '\r' && text[i + 1] === '\n') i += 1;
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

function formatJsonTestCase(tc, ordinal) {
  const tcId = tc.test_case_id || tc.tc_id || tc.testCaseId || tc.id || `TC${String(ordinal).padStart(3, '0')}`;
  const title = tc.title || tc.name || tc.testCaseName || `Test Case ${ordinal}`;
  const steps = Array.isArray(tc.steps)
    ? tc.steps
    : splitSteps(tc.steps || '');
  const precond = Array.isArray(tc.preconditions) ? tc.preconditions.join(' | ') : (tc.preconditions || '');
  const expected = tc.expected_result || tc.expectedResult || tc.expected || '';

  let block = `[ID:${tcId}] ${title}`;
  if (precond) block += `\nPreconditions: ${precond}`;
  if (steps.length > 0) block += `\nSteps:\n` + steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n');
  if (expected) block += `\nExpected: ${expected}`;
  return block;
}

/**
 * Parse uploaded test-case files into a structured list of { id, title, steps,
 * expected, description } items. Used by the existing-framework overlay path
 * which needs per-test metadata for dedup + LLM generation. Independent of
 * `readTestCaseFiles` (which returns a concatenated string for the scaffold
 * generators).
 */
function parseTestCaseItems(testCaseFiles = []) {
  const items = [];
  // Normalize whatever steps shape we find into a string[] so downstream
  // consumers (llm.generateTestScript) can iterate safely.
  const toStepsArray = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
    return String(raw)
      .split(/\r?\n|;|\u2022|\u2192/)
      .map((s) => s.trim())
      .filter(Boolean);
  };
  for (const file of testCaseFiles) {
    if (!file.path || !fs.existsSync(file.path)) continue;
    const ext = path.extname(file.originalName || file.path).toLowerCase();
    try {
      if (ext === '.xlsx' || ext === '.xls') {
        const workbook = XLSX.readFile(file.path);
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const data = XLSX.utils.sheet_to_json(sheet, { header: 1 });
          const firstCell = (data[0] && typeof data[0][0] === 'string') ? data[0][0].toLowerCase() : '';
          const startRow = (firstCell.includes('test') || firstCell.includes('title') || firstCell.includes('id')) ? 1 : 0;
          for (let i = startRow; i < data.length; i++) {
            const row = data[i] || [];
            if (row.length === 0) continue;
            const tcId = (row[0] && String(row[0]).match(/^TC/i)) ? String(row[0]).trim() : '';
            const title = String(row[1] || row[0] || '').trim();
            if (!title) continue;
            items.push({
              id: tcId || null,
              title,
              steps: toStepsArray(row[2] || row[3] || ''),
              expected: row[4] || row[5] || '',
            });
          }
        }
      } else if (ext === '.json') {
        const json = JSON.parse(fs.readFileSync(file.path, 'utf8'));
        const arr = Array.isArray(json) ? json : [];
        arr.forEach((tc, i) => {
          const title = tc.title || tc.name || tc.test_case_id || `Test ${i + 1}`;
          items.push({
            id: tc.test_case_id || tc.tc_id || tc.id || null,
            title: String(title).trim(),
            description: tc.description || '',
            preconditions: tc.preconditions || [],
            steps: toStepsArray(tc.steps),
            expected: tc.expected_result || '',
            layer: tc.layer || '',
          });
        });
      } else if (ext === '.csv') {
        const content = fs.readFileSync(file.path, 'utf8');
        const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
          const title = cols[1] || cols[0];
          if (!title) continue;
          items.push({
            id: (cols[0] && /^TC/i.test(cols[0])) ? cols[0] : null,
            title,
            steps: toStepsArray(cols[2] || ''),
            expected: cols[3] || '',
          });
        }
      } else {
        const content = fs.readFileSync(file.path, 'utf8');
        const blocks = content.split(/\n(?=TC\d+|Test Case|\[ID:)/i).map((b) => b.trim()).filter(Boolean);
        blocks.forEach((block, idx) => {
          const firstLine = block.split('\n')[0].trim();
          const idMatch = firstLine.match(/\bTC[-_]?\d+\b/i) || firstLine.match(/\[ID:([^\]]+)\]/i);
          items.push({
            id: idMatch ? (idMatch[1] || idMatch[0]) : null,
            title: firstLine.replace(/^\[ID:[^\]]+\]\s*/i, '').replace(/^TC\d+:\s*/i, '') || `Test ${idx + 1}`,
            steps: toStepsArray(block.split('\n').slice(1).join('\n')),
            expected: '',
          });
        });
      }
    } catch (err) {
      console.warn(`[parseTestCaseItems] Failed to parse ${file.originalName}:`, err.message);
    }
  }
  console.log(`[parseTestCaseItems] Structured ${items.length} test case item(s)`);
  return items;
}

/**
 * Save project configuration to a JSON file without generating the project
 * @param {object} opts
 * @returns {{ configId, configPath, testCaseFiles }}
 */
async function saveProjectConfig(opts) {
  const configsDir = path.join(__dirname, '..', 'configs');
  ensureDir(configsDir);

  const configId = generateConfigId();
  const configPath = path.join(configsDir, `${configId}.json`);

  const configData = {
    configId,
    appName: opts.appName,
    projectName: opts.projectName,
    // Frontend sends the URL as locatorAppUrl; fall back so opts.appUrl is always populated downstream.
    appUrl: opts.appUrl || opts.locatorAppUrl,
    outputFolder: opts.outputFolder,
    framework: opts.framework,
    language: opts.language,
    testType: opts.testType,
    testTypes: opts.testTypes || [],
    mode: opts.mode || 'test-script',
    locatorStrategy: opts.locatorStrategy || null,
    locatorAppUrl: opts.locatorAppUrl || null,
    locatorUsername: opts.locatorUsername || null,
    locatorPassword: opts.locatorPassword || null,
    codeSourceLang: opts.codeSourceLang || null,
    codeDestLang: opts.codeDestLang || null,
    additionalTesting: opts.additionalTesting || null,
    documentation: opts.documentation || null,
    maintainTestData: opts.maintainTestData || null,
    pipeline: opts.pipeline || null,
    repoUrl: opts.repoUrl || null,
    repoBranch: opts.repoBranch || 'main',
    repoToken: opts.repoToken || null,
    bddEnabled: opts.bddEnabled || false,
    // Flow Preview settings (Playwright walk after generation). Persisted
    // so the `/api/preview/:configId` endpoint can honor the user's UI
    // toggles (recordVideo, autoStart, captureAppSignals, etc.).
    flowPreview: opts.flowPreview || null,
    // Existing-framework integration (test-script mode against an existing repo)
    frameworkSource: opts.frameworkSource || 'generate',
    githubRepoUrl: opts.githubRepoUrl || null,
    githubBranch: opts.githubBranch || null,
    githubToken: opts.githubToken || null,
    detectedProfile: opts.detectedProfile || null,
    detectedLlmInsights: opts.detectedLlmInsights || null,
    // LLM Configuration
    llmProvider: opts.llmProvider || null,
    llmApiKey: opts.llmApiKey || null,
    llmModel: opts.llmModel || null,
    llmEndpoint: opts.llmEndpoint || null,
    llmTemperature: opts.llmTemperature ?? 1.0,
    llmDeploymentName: opts.llmDeploymentName || null,
    llmApiVersion: opts.llmApiVersion || null,
    reports: opts.reports || [],
    testCaseFiles: opts.testCaseFiles || [],
    testDataFiles: opts.testDataFiles || [],
    savedAt: new Date().toISOString(),
  };

  writeFile(configsDir, `${configId}.json`, JSON.stringify(configData, null, 2));

  // Also write a copy to configs/new/config.json (always overwritten with the latest config)
  const newDir = path.join(configsDir, 'new');
  ensureDir(newDir);
  writeFile(newDir, 'config.json', JSON.stringify(configData, null, 2));

  return {
    configId,
    configPath,
    testCaseFiles: opts.testCaseFiles || [],
    testDataFiles: opts.testDataFiles || [],
  };
}

/**
 * Generate a unique configuration ID
 * @returns {string}
 */
function generateConfigId() {
  return `config-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Pre-install all execution prerequisites inside the generated project directory
 * so that "Run Test" never needs to download anything at runtime.
 *
 * Steps:
 *  1. npm install (installs @playwright/test, @cucumber/cucumber, ts-node, etc.)
 *  2. playwright install chromium  (downloads the browser binary once, locally)
 */
/**
 * Fire-and-forget: runs `npm install` then `playwright install chromium` in
 * the background so the HTTP response is NOT blocked. The process is detached
 * and unreffed — it outlives the parent request but is fully non-blocking.
 */
function preInstallExecutionDeps(projectPath) {
  try {
    const pkgJson = path.join(projectPath, 'package.json');
    if (!fs.existsSync(pkgJson)) {
      console.log('[preInstall] No package.json found, skipping pre-install.');
      return;
    }

    // Cross-platform: execute through host shell (cmd.exe on Windows, sh/bash on Unix).
    // Keep it cwd-scoped so path quoting remains stable.
    const script = 'npm install && npx playwright install chromium';

    console.log('[preInstall] Launching background dependency install for', projectPath);
    const child = spawn(script, [], {
      cwd: projectPath,
      shell: true,
      stdio: 'ignore',
      detached: true,
    });
    child.on('error', (err) => {
      // Non-fatal: generation has already completed; runtime install remains fallback.
      console.warn('[preInstall] Background install process error (non-fatal):', err.message);
    });
    child.unref(); // allow parent process to exit/continue without waiting
  } catch (err) {
    // Non-fatal — test execution will still queue the installs as a fallback.
    console.warn('[preInstall] Pre-install launch failed (non-fatal):', err.message);
  }
}

/**
 * Main entry point — called by the API route.
 * @param {object} opts
 * @returns {{ projectPath, filesCreated, config }}
 */
async function generateProject(opts) {
  // Defensive: older saved configs may have appUrl=undefined and only locatorAppUrl set.
  // Normalize once so every scaffolder/template sees the correct URL.
  if (!opts.appUrl && opts.locatorAppUrl) opts.appUrl = opts.locatorAppUrl;

  const { appName, projectName, appUrl, outputFolder, framework, language, pipeline, reports, testCaseFiles } = opts;

  // Log received config similar to DeepSpeci
  console.log(`[Auto-PlayPilot] Received config - framework: ${framework}, language: ${language}, llm_provider: ${opts.llmProvider || 'env'}, llm_model: ${opts.llmModel || 'env'}, pipeline: ${pipeline || 'none'}`);

  // Configure LLM runtime with the settings from the request/config
  // This allows each generation request to use a different LLM provider
  if (opts.llmApiKey && opts.llmProvider) {
    llm.configure({
      provider: opts.llmProvider,
      apiKey: opts.llmApiKey,
      model: opts.llmModel,
      endpoint: opts.llmEndpoint,
      temperature: opts.llmTemperature,
    });
    console.log(`[generateProject] Configured LLM from request: provider=${opts.llmProvider}, model=${opts.llmModel}`);
  } else if (opts.llmApiKey) {
    // If API key but no explicit provider, try to detect from model name
    const modelLower = (opts.llmModel || '').toLowerCase();
    let detectedProvider = 'google'; // default
    if (modelLower.includes('gpt') || modelLower.includes('o1') || modelLower.includes('o3') || modelLower.includes('o4')) {
      detectedProvider = 'openai';
    } else if (modelLower.includes('claude')) {
      detectedProvider = 'openai'; // Claude via OpenAI-compatible API
    } else if (modelLower.includes('llama') || modelLower.includes('mistral') || modelLower.includes('codestral')) {
      detectedProvider = opts.llmEndpoint ? 'azure_foundry' : 'ollama';
    }
    llm.configure({
      provider: detectedProvider,
      apiKey: opts.llmApiKey,
      model: opts.llmModel,
      endpoint: opts.llmEndpoint,
      temperature: opts.llmTemperature,
    });
    console.log(`[generateProject] Configured LLM from request (auto-detected provider): provider=${detectedProvider}, model=${opts.llmModel}`);
  } else {
    // No API key in request — use env defaults
    console.log('[generateProject] No LLM API key in request, using environment defaults');
    llm.clearConfig();
  }

  // Read and parse test case files to extract content
  const testCases = readTestCaseFiles(testCaseFiles || []);

  // ── Existing-framework branch ───────────────────────────────
  // When the user picked an existing GitHub framework, we don't scaffold
  // from scratch. We clone the repo, re-analyse it, dedupe incoming test
  // cases against already-automated tests, and generate only NEW spec files
  // that follow the detected conventions/style guide.
  const usingExistingFramework =
    opts.frameworkSource && opts.frameworkSource !== 'generate' && opts.githubRepoUrl;
  if (usingExistingFramework) {
    return await generateAgainstExistingFramework({ ...opts, testCases });
  }

  // Fetch Knowledge Base context if configured
  let kbContext = '';
  const kbProjectIds = opts.kb_project_ids || [];
  if (kbProjectIds.length > 0) {
    try {
      const kbQuery = `Test automation framework ${framework} ${language} for ${appName}`;
      kbContext = await retrieveKnowledgeContext(kbQuery, kbProjectIds);
      if (kbContext) {
        console.log(`[generateProject] KB context loaded (${kbContext.length} chars) from ${kbProjectIds.length} projects`);
      }
    } catch (err) {
      console.warn('[generateProject] KB context fetch failed:', err.message);
    }
  }

  // Append vendor domain pack (e.g. Guidewire) when the template locked a
  // connector. RAG provides domain prose; the pack provides deterministic
  // selector conventions, screen ids, and wait strategies the model can
  // ground on directly when emitting Playwright code.
  const domainContext = getDomainContext(opts.requiredKBConnector);
  if (domainContext) {
    console.log(`[generateProject] Domain pack loaded for "${opts.requiredKBConnector}" (${domainContext.length} chars)`);
    kbContext = kbContext ? `${kbContext}\n${domainContext}` : domainContext;
  }

  // Add testCases and kbContext to opts for scaffold functions
  const optsWithTestCases = { ...opts, testCases, kbContext };

  // Set KB context on LLM module so all generate() calls include it
  if (kbContext) {
    llm.setKBContext(kbContext);
  } else {
    llm.clearKBContext();
  }

  const projectPath = path.resolve(outputFolder, projectName);

  // Create root directory
  ensureDir(projectPath);

  // Delegate to framework-specific scaffolder
  const fw = framework.toLowerCase();
  let filesCreated = [];

  if (fw === 'playwright')   filesCreated = await scaffoldPlaywright(projectPath, optsWithTestCases);
  else if (fw === 'cypress') filesCreated = await scaffoldCypress(projectPath, optsWithTestCases);
  else if (fw === 'selenium')filesCreated = await scaffoldSelenium(projectPath, optsWithTestCases);
  else if (fw === 'webdriverio') filesCreated = await scaffoldWebdriverIO(projectPath, optsWithTestCases);
  else                        filesCreated = await scaffoldGeneric(projectPath, optsWithTestCases);

  // Write master config JSON
  const config = {
    configId: opts.configId || null,
    app: appName,
    project: projectName,
    url: appUrl,
    // Expose the canonical field the frontend reads (Test Flows tab gate,
    // FlowPreviewSection, etc.). Keep `url` above for back-compat with the
    // qa-autopilot.config.json contract.
    appUrl: appUrl || opts.locatorAppUrl || null,
    framework,
    language,
    testType: opts.testType || null,
    mode: opts.mode || 'test-script',
    testTypes: opts.testTypes || [],
    locatorStrategy: opts.locatorStrategy || [],
    locatorAppUrl: opts.locatorAppUrl || null,
    locatorUsername: opts.locatorUsername || null,
    locatorPassword: opts.locatorPassword || null,
    pipeline: opts.pipeline || null,
    // Surface flow-preview config so the frontend `autoStart` gate works.
    flowPreview: opts.flowPreview || null,
    reports,
    outputDir: projectPath,
    generatedAt: new Date().toISOString(),
  };

  writeFile(projectPath, 'qa-autopilot.config.json', JSON.stringify(config, null, 2));
  filesCreated.push('qa-autopilot.config.json');

  // Generate CI/CD pipeline files based on selection
  if (pipeline) {
    const pipelineFiles = generatePipeline(projectPath, pipeline, framework, opts);
    filesCreated.push(...pipelineFiles);
  }

  // Write README
  writeFile(projectPath, 'README.md', buildReadme(opts, projectPath));
  filesCreated.push('README.md');

  // Validate the generated framework against best practices (with timeout)
  // This is optional and won't block generation if it fails
  let validation = null;
  try {
    console.log('[generateProject] Validating framework against best practices...');
    
    // Add timeout to validation (10 seconds max)
    const validationPromise = llm.validateFramework(filesCreated, {
      framework,
      language,
      testTypes: opts.testTypes || [],
      reports: opts.reports || [],
      pipeline: opts.pipeline || null,
      bddEnabled: !!opts.bddEnabled,
      projectPath,
    });
    
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Validation timeout')), 30000)
    );
    
    validation = await Promise.race([validationPromise, timeoutPromise]);
    
    // Write validation report to project
    if (validation) {
      writeFile(projectPath, 'docs/VALIDATION_REPORT.md', generateValidationMarkdown(validation));
      filesCreated.push('docs/VALIDATION_REPORT.md');
      console.log(`[generateProject] Validation complete: ${validation.overallScore}/100 (${validation.grade})`);
    }
  } catch (err) {
    console.warn('[generateProject] Framework validation skipped:', err.message);
    // Continue without validation - don't let it block generation
  }

  // Push to repository if configured
  let repoPushResult = null;
  if (opts.repoUrl && opts.repoToken) {
    repoPushResult = await pushToRepository(projectPath, opts);
  }

  // Pre-install all test-execution prerequisites in the background so "Run Test"
  // needs no downloads — and so this HTTP response is not blocked.
  preInstallExecutionDeps(projectPath);

  return { projectPath, filesCreated, config, repoPushResult, validation };
}

// ─────────────────────────────────────────────────────────────
// Existing-framework generation (overlay mode)
// ─────────────────────────────────────────────────────────────

/**
 * Inject provider-specific auth into a clone URL.
 * Mirrors injectTokenIntoUrl() in server.js for the existing-framework flow.
 */
function buildAuthedCloneUrl(url, token) {
  if (!token) return url;
  const cleaned = url.replace(/^https:\/\/[^@/]+@/, 'https://');
  if (/dev\.azure\.com|visualstudio\.com/i.test(url)) {
    return cleaned.replace('https://', `https://anything:${encodeURIComponent(token)}@`);
  }
  if (/gitlab\./i.test(url)) {
    return cleaned.replace('https://', `https://oauth2:${encodeURIComponent(token)}@`);
  }
  if (/bitbucket\./i.test(url)) {
    return cleaned.replace('https://', `https://x-token-auth:${encodeURIComponent(token)}@`);
  }
  // default → github
  return cleaned.replace('https://', `https://x-access-token:${encodeURIComponent(token)}@`);
}

function runGitClone(args) {
  const result = spawnSync('git', args, { encoding: 'utf-8' });
  if (result.status !== 0) {
    const stderr = (result.stderr || '').replace(/https:\/\/[^@/]+@/g, 'https://<redacted>@');
    throw new Error(`git ${args[0]} failed: ${stderr.trim() || 'unknown error'}`);
  }
  return (result.stdout || '').trim();
}

function rmrf(target) {
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Decide the file name and target directory for a new spec inside the
 * existing repo, honoring detected conventions where possible.
 */
function planNewSpecPath(profile, testCase, slug) {
  const lang = (profile.language || 'typescript').toLowerCase();
  const testsDir = (profile.structure && profile.structure.tests) || 'tests';

  let ext;
  if (lang === 'typescript') ext = 'ts';
  else if (lang === 'javascript') ext = 'js';
  else if (lang === 'python') return path.join(testsDir, `test_${slug.replace(/-/g, '_')}.py`);
  else if (lang === 'java') {
    const pascal = slug.split(/[-_]/).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('');
    return path.join(testsDir, `${pascal}Test.java`);
  } else if (lang === 'csharp' || lang === 'c#') {
    const pascal = slug.split(/[-_]/).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('');
    return path.join(testsDir, `${pascal}Tests.cs`);
  } else {
    ext = 'js';
  }

  const specStyle = (profile.conventions && profile.conventions.specFile) || '<feature>.spec.ts';
  const isTestExt = /\.test\.(ts|js)$/.test(specStyle);
  const isPascal = (profile.conventions && profile.conventions.fileNameCase) === 'pascal';
  const name = isPascal
    ? slug.split(/[-_]/).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('')
    : slug;
  return path.join(testsDir, `${name}.${isTestExt ? 'test' : 'spec'}.${ext}`);
}

/**
 * Check whether an incoming test case is already automated in the existing
 * repo by comparing normalized titles. Returns the matching spec file path
 * or null.
 */
function findAutomatedMatch(testCase, automatedTitles) {
  const tcNorm = normalizeTitle(testCase.title || '');
  if (!tcNorm) return null;
  // Strong match: full equality
  for (const t of automatedTitles) {
    if (normalizeTitle(t.title) === tcNorm) return t.file;
  }
  // Fuzzy match: incoming title contained in existing title or vice versa,
  // when both are at least 4 tokens long (avoids false positives on short titles).
  const tcTokens = tcNorm.split(' ');
  if (tcTokens.length >= 4) {
    for (const t of automatedTitles) {
      const ex = normalizeTitle(t.title);
      if (!ex) continue;
      if (ex.includes(tcNorm) || tcNorm.includes(ex)) return t.file;
    }
  }
  return null;
}

function slugifyTitle(s) {
  return (s || 'test')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'test';
}

/**
 * Generate against an existing framework: clone the repo, dedupe test cases,
 * and append only NEW spec files following the detected conventions.
 */
async function generateAgainstExistingFramework(opts) {
  const {
    appName, projectName, outputFolder, githubRepoUrl, githubBranch,
    githubToken, testCaseFiles, appUrl, locatorAppUrl, locatorUsername,
    locatorPassword, detectedProfile,
  } = opts;
  // `detectedLlmInsights` is mutated below when we run a fresh LLM analysis
  // against the cloned repo, so we keep it as a `let`.
  let detectedLlmInsights = opts.detectedLlmInsights;

  // Build a structured list of test cases from the uploaded files. The legacy
  // `testCases` field on opts is a concatenated string used by scaffold mode;
  // we cannot iterate it for dedup/LLM, so we re-parse here.
  const testCaseItems = parseTestCaseItems(testCaseFiles || []);

  const projectPath = path.resolve(outputFolder, projectName);

  // Always start from a clean working copy so the user gets a fresh repo
  // alongside their generated additions.
  rmrf(projectPath);
  ensureDir(path.dirname(projectPath));

  const authedUrl = buildAuthedCloneUrl(githubRepoUrl, githubToken);
  const branch = (githubBranch && githubBranch.trim()) || 'main';

  console.log(`[existing-framework] Cloning ${githubRepoUrl} (branch=${branch}) → ${projectPath}`);
  try {
    runGitClone(['clone', '--depth', '1', '--branch', branch, '--single-branch', authedUrl, projectPath]);
  } catch (e) {
    // Fallback: clone default branch when the requested branch doesn't exist
    console.warn(`[existing-framework] Branch clone failed (${e.message}); falling back to default branch`);
    rmrf(projectPath);
    runGitClone(['clone', '--depth', '1', authedUrl, projectPath]);
  }

  // Re-analyse the cloned repo for an up-to-date profile (the cached profile
  // from the detect step may be stale).
  let profile;
  try {
    profile = analyseRepository(projectPath);
  } catch (e) {
    console.warn('[existing-framework] Repo analysis failed:', e.message);
    profile = detectedProfile || { framework: opts.framework, language: opts.language };
  }

  // Ask the LLM to inspect the actual directory tree and refine the profile.
  // This is where `profile.structure.features`, `profile.structure.stepDefinitions`,
  // etc. get the real paths used by the repo (instead of falling back to a
  // hardcoded candidate list). Silently no-ops if LLM is not configured.
  try {
    const { llmInsights, llmError } = await enhanceProfileWithLlm(projectPath, profile, llm);
    if (llmInsights) {
      console.log('[existing-framework] LLM-enhanced structure:', JSON.stringify(profile.structure));
      // Refresh insights so the downstream styleGuide/architecturePatterns
      // reflect the freshest analysis when the caller didn't pass any.
      if (!detectedLlmInsights) detectedLlmInsights = llmInsights;
    } else if (llmError) {
      console.warn('[existing-framework] LLM structure enhancement skipped:', llmError);
    }
  } catch (err) {
    console.warn('[existing-framework] LLM structure enhancement failed:', err.message);
  }

  // Build the LLM "existing framework" context once and reuse it per test.
  const styleGuide = (detectedLlmInsights && detectedLlmInsights.newCodeStyleGuide) || null;
  const architecturePatterns = (detectedLlmInsights && detectedLlmInsights.architecturePatterns) || null;
  let sampleSpec = '';
  if (profile.inventory && profile.inventory.sampleSpecs && profile.inventory.sampleSpecs.length) {
    sampleSpec = safeRead(path.join(projectPath, profile.inventory.sampleSpecs[0]));
  }
  const existingContext = {
    conventions: profile.conventions,
    locatorStrategy: profile.locatorStrategy,
    importStyle: profile.importStyle,
    pathAliases: profile.pathAliases,
    styleGuide,
    architecturePatterns,
    sampleSpec,
  };

  // Collect titles of tests already automated in the repo (test()/it()/Scenario()
  // calls in spec files). For BDD repos, also collect Scenario: titles from .feature
  // files so we don't re-generate features that already exist.
  const automatedTitles = extractAutomatedTestTitles(projectPath, profile);
  const featureFiles = (profile.inventory && profile.inventory.allFeatures) || [];
  if (featureFiles.length > 0) {
    for (const rel of featureFiles) {
      const content = safeRead(path.join(projectPath, rel));
      if (!content) continue;
      const re = /^\s*Scenario(?:\s+Outline)?\s*:\s*(.+)$/gm;
      let m;
      while ((m = re.exec(content)) !== null) {
        const t = (m[1] || '').trim();
        if (t) automatedTitles.push({ title: t, file: rel });
      }
    }
  }
  console.log(`[existing-framework] Found ${automatedTitles.length} already-automated test title(s) across ${(profile.inventory && profile.inventory.specCount) || 0} spec file(s) and ${featureFiles.length} feature file(s)`);

  // BDD detection — repo has Cucumber-style features OR the user opted into BDD.
  const bddMode = Boolean(
    (profile.bdd && profile.bdd.enabled) ||
    opts.bddEnabled ||
    featureFiles.length > 0,
  );

  // Dedup + generate.
  const fw = (profile.framework || opts.framework || 'playwright').toLowerCase();
  const llmConfig = {
    framework: fw,
    language: profile.language || opts.language || 'typescript',
    appUrl: locatorAppUrl || appUrl || '',
    credentials: resolveConfiguredCredentials(opts) || undefined,
    temperature: opts.llmTemperature,
    existingContext,
  };

  const filesCreated = [];
  const updatedFiles = [];   // files that already existed and were rewritten (POMs)
  const reusedFiles = [];    // existing files we decided to keep AS-IS and import from new steps
  const newTests = [];
  const skippedTestCases = [];
  const featureGroups = []; // [{ featureName, slug, featureFile, stepsFile, scenarios:[{id,title}] }]
  const pomValidations = []; // [{ pomFile, totalLocators, staleCount, findings: [...] }]
  let frameworkReview = null; // populated below when there's something to review
  const usedNames = new Set();

  // Resolve target directories for BDD artifacts (honor what the repo already uses).
  const featuresDir = (profile.structure && profile.structure.features) || 'features';
  const stepsDir = (profile.structure && profile.structure.stepDefinitions) || path.posix.join(featuresDir, 'step-definitions');
  const pagesDir = (profile.structure && profile.structure.pages) || 'pages';
  const stepExt = (profile.language || 'typescript').toLowerCase() === 'javascript' ? 'js' : 'ts';

  if (bddMode) {
    console.log(`[existing-framework] BDD mode → writing .feature into ${featuresDir}/ and step defs into ${stepsDir}/`);
  }

  // ── DSL → MCP → Page Object pipeline (BDD mode only) ──────────
  // Captures real locators, then asks the LLM to decide for each captured
  // page whether to REUSE an existing Page Object or CREATE a new one.
  // Reused POMs are imported by step-defs without being rewritten — only
  // brand-new pages are written into the repo's detected pages/ directory.
  let pageObjectIndex = null;
  let bddDslArray = null;
  const useLLM = llm.isConfigured();
  const effectiveConfigId = String(opts.configId || ('existingfw_' + Date.now()));

  // ── Framework Health review (runs for ANY existing-framework run) ──
  // BDD-agnostic, MCP-agnostic, generation-agnostic. Only requires an LLM
  // and some files worth reviewing (POMs OR specs OR step-defs).
  if (useLLM) {
    const existingPagesInfo = collectExistingPageObjects(projectPath, pagesDir);
    const sampled = sampleFilesForReview(projectPath, profile, existingPagesInfo);
    if (sampled.length === 0) {
      console.log('[existing-framework] First-run framework (no reviewable files) — skipping Framework Health review');
    } else {
      try {
        console.log('[existing-framework] Framework Health review — sampling ' + sampled.length + ' file(s)');
        frameworkReview = await llm.reviewExistingFramework({ profile, sampledFiles: sampled });
        if (frameworkReview) {
          const fc = (frameworkReview.findings || []).length;
          console.log('[existing-framework] Framework Health: grade ' +
            (frameworkReview.scorecard && frameworkReview.scorecard.grade) + ', ' + fc + ' finding(s)');
        } else {
          console.warn('[existing-framework] Framework Health review returned null');
        }
      } catch (err) {
        console.warn('[existing-framework] Framework Health review failed:', err.message);
      }
    }
  } else {
    console.log('[existing-framework] LLM not configured — skipping Framework Health review');
  }

  // ── DSL → MCP → Page Object pipeline (BDD mode only) ──────────
  // Captures real locators, then asks the LLM to decide for each captured
  // page whether to REUSE an existing Page Object or CREATE a new one.
  // Reused POMs are imported by step-defs without being rewritten — only
  // brand-new pages are written into the repo's detected pages/ directory.
  const useDSL = bddMode && useLLM && llmConfig.appUrl && llmConfig.appUrl !== 'https://example.com' && Boolean(effectiveConfigId);
  if (bddMode && !useDSL) {
    console.log('[existing-framework][BDD] DSL pipeline disabled — step-defs will not have Page Object backing. Reasons: ' +
      'useLLM=' + Boolean(useLLM) +
      ', appUrl=' + (llmConfig.appUrl || '(missing)') +
      ', configId=' + effectiveConfigId);
  }
  if (useDSL) {
    try {
      const rawTestCaseText = readTestCaseFiles(testCaseFiles || []);
      console.log('[existing-framework][BDD] DSL pipeline starting for config:', effectiveConfigId);
      bddDslArray = await dslManager.parseUploadsToDSL(rawTestCaseText, effectiveConfigId, llmConfig.appUrl, llm, llmConfig.credentials || null);
      if (!Array.isArray(bddDslArray) || bddDslArray.length === 0) {
        console.warn('[existing-framework][BDD] parseUploadsToDSL returned 0 test cases — NO Page Objects will be generated.');
      } else {
        const urls = collectUniqueUrls(bddDslArray, llmConfig.appUrl);
        console.log('[existing-framework][BDD] URLs to capture via MCP:', urls);
        const credentials = llmConfig.credentials || null;
        const pageDataMap = await extractLocatorsForUrls(urls, credentials, bddDslArray);
        const captured = Array.from(pageDataMap.values()).filter((r) => r && r.success).length;
        if (captured === 0) {
          console.warn('[existing-framework][BDD] MCP locator capture failed for ALL ' + urls.length + ' URL(s) — NO Page Objects will be generated.');
        }
        const enrichSummary = dslManager.enrichDSLWithLocators(effectiveConfigId, pageDataMap);
        console.log('[existing-framework][BDD] DSL locator coverage:', enrichSummary.resolved + '/' + enrichSummary.total);

        // Re-scan existing POMs here (review used its own scan) so reuse
        // decisions and locator validation share fresh data.
        const existingPagesInfo = collectExistingPageObjects(projectPath, pagesDir);

        const capturedSummaries = Array.from(pageDataMap.entries())
          .filter(([, r]) => r && r.success && r.data)
          .map(([url, r]) => ({
            url,
            suggestedClassName: derivePageClassName(r.data, 1),
            elementSummary: summarizeElementsForLLM(r.data),
          }));
        let reuseDecisions = null;
        if (capturedSummaries.length > 0 && existingPagesInfo.length > 0) {
          try {
            reuseDecisions = await llm.matchPagesToExistingPOMs(capturedSummaries, existingPagesInfo);
            if (reuseDecisions) {
              const reuseCount = reuseDecisions.filter((d) => d.decision === 'reuse').length;
              console.log('[existing-framework][BDD] POM reuse decisions:', reuseCount + '/' + reuseDecisions.length + ' reused');
            }
          } catch (err) {
            console.warn('[existing-framework][BDD] matchPagesToExistingPOMs failed:', err.message);
          }
        }

        // Build pageObjectIndex honoring reuse decisions.
        const isTs = stepExt === 'ts';
        pageObjectIndex = await buildPageObjectIndexWithReuse({
          projectPath, ext: stepExt, isTs, language: profile.language || opts.language,
          pageDataMap, pagesDir, reuseDecisions, existingPagesInfo,
          filesCreated, updatedFiles, reusedFiles, pomValidations,
        });
        console.log('[existing-framework][BDD] Page Objects: ' +
          (pageObjectIndex || []).length + ' total (' +
          reusedFiles.length + ' reused, ' + updatedFiles.length + ' updated, ' +
          (pageObjectIndex.length - reusedFiles.length - updatedFiles.length) + ' new)');
      }
    } catch (err) {
      console.warn('[existing-framework][BDD] DSL pipeline failed:', err.message);
    } finally {
      try {
        const removed = dslManager.clearDSLForConfig(effectiveConfigId);
        if (removed > 0) console.log('[existing-framework][BDD] DSL cleanup — removed ' + removed + ' file(s)');
      } catch {}
    }
  }

  // ── Dedup: split test cases into already-automated vs to-generate ──
  const tcsToGenerate = [];
  for (const tc of testCaseItems) {
    if (!tc || !tc.title) continue;
    const matchedFile = findAutomatedMatch(tc, automatedTitles);
    if (matchedFile) {
      skippedTestCases.push({
        id: tc.id || null,
        title: tc.title,
        reason: 'already-automated',
        matchedFile,
      });
      continue;
    }
    tcsToGenerate.push(tc);
  }

  // ── BDD path: group scenarios by feature, write ONE .feature per group ──
  if (bddMode && tcsToGenerate.length > 0) {
    // Ask the LLM how to group the to-generate test cases by functional area.
    let groups = null;
    if (useLLM) {
      try {
        groups = await llm.groupTestCasesByFeature(tcsToGenerate);
      } catch (err) {
        console.warn('[existing-framework][BDD] groupTestCasesByFeature failed:', err.message);
      }
    }
    // Fallback: single group per test case (legacy behavior).
    if (!Array.isArray(groups) || groups.length === 0) {
      console.log('[existing-framework][BDD] Falling back to one feature per test case');
      groups = tcsToGenerate.map((tc) => ({
        featureName: tc.title,
        slug: slugifyTitle(tc.title),
        description: tc.title,
        testCaseIds: [tc.id || tc.title],
      }));
    } else {
      console.log('[existing-framework][BDD] Grouped ' + tcsToGenerate.length + ' test case(s) into ' + groups.length + ' feature(s):',
        groups.map((g) => g.featureName + ' (' + (g.testCaseIds || []).length + ')').join(', '));
    }

    // Index tcs by ID and by title for lookup.
    const tcById = new Map();
    for (const tc of tcsToGenerate) {
      if (tc.id) tcById.set(String(tc.id).toLowerCase(), tc);
      if (tc.title) tcById.set(slugifyTitle(tc.title), tc);
    }

    for (const group of groups) {
      const slug = (group.slug && slugifyTitle(group.slug)) || slugifyTitle(group.featureName || 'feature');
      const memberIds = Array.isArray(group.testCaseIds) ? group.testCaseIds : [];
      const members = memberIds
        .map((id) => tcById.get(String(id).toLowerCase()) || tcById.get(slugifyTitle(String(id))))
        .filter(Boolean);
      if (members.length === 0) continue;

      let featureRel = path.posix.join(featuresDir, `${slug}.feature`);
      let stepsRel = path.posix.join(stepsDir, `${slug}.steps.${stepExt}`);
      let suffix = 1;
      while (
        usedNames.has(featureRel) ||
        fs.existsSync(path.join(projectPath, featureRel)) ||
        fs.existsSync(path.join(projectPath, stepsRel))
      ) {
        const s = `${slug}-${suffix++}`;
        featureRel = path.posix.join(featuresDir, `${s}.feature`);
        stepsRel = path.posix.join(stepsDir, `${s}.steps.${stepExt}`);
      }
      usedNames.add(featureRel);
      usedNames.add(stepsRel);

      // Generate ONE feature file containing all scenarios in the group.
      let featureContent;
      try {
        if (members.length > 1) {
          featureContent = await llm.generateFeatureFileMulti(group.featureName, group.description, members, llmConfig);
        } else {
          featureContent = await llm.generateFeatureFile(members[0], llmConfig);
        }
      } catch (err) {
        console.warn(`[existing-framework][BDD] feature generation failed for "${group.featureName}":`, err.message);
        for (const tc of members) {
          skippedTestCases.push({ id: tc.id || null, title: tc.title, reason: 'llm-error', error: err.message });
        }
        continue;
      }

      const absFeature = path.join(projectPath, featureRel);
      ensureDir(path.dirname(absFeature));
      fs.writeFileSync(absFeature, sanitizeFeatureContent(featureContent), 'utf-8');
      filesCreated.push(featureRel);

      // Generate step defs for the consolidated feature file.
      let stepCode;
      try {
        // Attach ALL matching DSL test cases for this grouped feature so the
        // LLM has per-scenario locator context instead of a single first match.
        const dslMatches = Array.isArray(bddDslArray)
          ? bddDslArray
              .filter((d) => {
                const dslTitleSlug = slugifyTitle(d.testCaseName || d.testCaseId || '');
                return members.some((m) => slugifyTitle(m.title) === dslTitleSlug);
              })
              .map((d) => annotateDSLWithPageObjects(d, pageObjectIndex || []))
          : [];
        const dslPrimary = dslMatches[0] || null;
        stepCode = await llm.generateStepDefinitions(featureContent, llmConfig, {
          pageObjects: pageObjectIndex,
          dslTestCase: dslPrimary,
          dslTestCases: dslMatches,
        });
      } catch (err) {
        console.warn(`[existing-framework][BDD] step-def generation failed for "${group.featureName}":`, err.message);
        for (const tc of members) {
          newTests.push({ id: tc.id || null, title: tc.title, file: featureRel });
        }
        featureGroups.push({
          featureName: group.featureName,
          featureFile: featureRel,
          stepsFile: null,
          scenarios: members.map((tc) => ({ id: tc.id || null, title: tc.title })),
        });
        continue;
      }

      const absSteps = path.join(projectPath, stepsRel);
      ensureDir(path.dirname(absSteps));
      fs.writeFileSync(absSteps, sanitizeStepDefinitions(stepCode, stepExt === 'ts'), 'utf-8');
      filesCreated.push(stepsRel);

      for (const tc of members) {
        newTests.push({ id: tc.id || null, title: tc.title, file: featureRel });
      }
      featureGroups.push({
        featureName: group.featureName,
        featureFile: featureRel,
        stepsFile: stepsRel,
        scenarios: members.map((tc) => ({ id: tc.id || null, title: tc.title })),
      });
    }
  }

  // ── Default (non-BDD) path: one regular spec file per test case ──
  if (!bddMode) {
   for (const tc of tcsToGenerate) {
    const slug = slugifyTitle(tc.title);

    let target = planNewSpecPath(profile, tc, slug);
    let unique = target;
    let suffix = 1;
    while (usedNames.has(unique) || fs.existsSync(path.join(projectPath, unique))) {
      unique = planNewSpecPath(profile, tc, `${slug}-${suffix++}`);
    }
    usedNames.add(unique);

    let code;
    try {
      code = await llm.generateTestScript(tc, llmConfig);
    } catch (err) {
      console.warn(`[existing-framework] LLM generation failed for "${tc.title}": ${err.message}`);
      skippedTestCases.push({
        id: tc.id || null,
        title: tc.title,
        reason: 'llm-error',
        error: err.message,
      });
      continue;
    }

    const absTarget = path.join(projectPath, unique);
    ensureDir(path.dirname(absTarget));
    fs.writeFileSync(absTarget, code, 'utf-8');
    filesCreated.push(unique);
    newTests.push({ id: tc.id || null, title: tc.title, file: unique });
   }
  }

  console.log(`[existing-framework] Generated ${newTests.length} new ${bddMode ? 'scenario' : 'spec'}(s); skipped ${skippedTestCases.length}; reused ${reusedFiles.length} existing POM(s); updated ${updatedFiles.length} POM file(s)`);

  // Belt-and-suspenders sweep: ensure every step-definition file in the
  // project is sanitized regardless of which code path wrote it. Catches
  // any path that wrote a step file without calling sanitizeStepDefinitions.
  try {
    sanitizeStepDefinitionsTree(projectPath);
  } catch (err) {
    console.warn('[existing-framework] step-definition sweep failed:', err.message);
  }

  // Cross-file dedupe: Cucumber treats two definitions of the same step
  // phrase as ambiguous and aborts the scenario. Remove duplicates so the
  // run is guaranteed unambiguous regardless of what the LLM produced.
  try {
    const { changedFiles } = dedupeStepDefinitionsTree(projectPath);
    if (changedFiles.length > 0) {
      console.log(`[existing-framework] step-definition dedupe rewrote ${changedFiles.length} file(s)`);
    }
  } catch (err) {
    console.warn('[existing-framework] step-definition dedupe failed:', err.message);
  }

  // Auto-quote raw parameter values in .feature files so cucumber's
  // `{string}` expression actually matches (the LLM frequently emits bare
  // tokens like `username ACCT-TEST-00001` which cucumber treats as
  // undefined). Idempotent and only acts on data-shaped tokens.
  try {
    const { changedFiles, totalEdits } = quoteUnquotedStepParametersTree(projectPath);
    if (changedFiles.length > 0) {
      console.log(`[existing-framework] auto-quoted ${totalEdits} step parameter(s) across ${changedFiles.length} feature file(s)`);
    }
  } catch (err) {
    console.warn('[existing-framework] step-parameter auto-quote failed:', err.message);
  }

  // Repair stale page-object caches so every scenario re-binds the POM to
  // its own fresh `this.page`. Without this, scenario #2+ fails with
  // "Target page, context or browser has been closed".
  try {
    const { changedFiles, totalEdits } = unstickPageObjectCachesTree(projectPath);
    if (changedFiles.length > 0) {
      console.log(`[existing-framework] unstuck ${totalEdits} page-object cache(s) across ${changedFiles.length} step file(s)`);
    }
  } catch (err) {
    console.warn('[existing-framework] page-object cache unstick failed:', err.message);
  }

  // Push to remote if user supplied a different push target (rare in this
  // mode — usually the cloned repo IS the target, handled via Push to Repo).
  let repoPushResult = null;
  if (opts.repoUrl && opts.repoToken) {
    try {
      repoPushResult = await pushToRepository(projectPath, opts);
    } catch (err) {
      console.warn('[existing-framework] Push to repository failed:', err.message);
    }
  }

  const config = {
    configId: opts.configId || null,
    app: appName,
    project: projectName,
    url: appUrl,
    // Canonical field consumed by the frontend (Test Flows tab, etc.).
    appUrl: appUrl || opts.locatorAppUrl || null,
    locatorAppUrl: opts.locatorAppUrl || null,
    flowPreview: opts.flowPreview || null,
    framework: profile.framework || opts.framework,
    language: profile.language || opts.language,
    mode: 'existing-framework',
    frameworkSource: opts.frameworkSource,
    outputDir: projectPath,
    generatedAt: new Date().toISOString(),
  };

  return {
    projectPath,
    filesCreated,
    config,
    repoPushResult,
    validation: null,
    existingFrameworkMode: true,
    bddMode,
    detectedProfile: profile,
    newTests,
    skippedTestCases,
    totalRequested: testCaseItems.length,
    automatedTitlesFound: automatedTitles.length,
    updatedFiles,
    reusedFiles,
    featureGroups,
    frameworkReview,
    pomValidations,
  };
}

// ── Playwright ───────────────────────────────────────────────
async function scaffoldPlaywright(root, opts) {
  const { language, reports, testCases, appUrl, testType, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const isTs = language.toLowerCase() === 'typescript';
  const ext  = isTs ? 'ts' : 'js';
  const files = [];
  const effectiveConfigId = String(opts.configId || ('autoplaypilot_' + Date.now()));

  // Wipe src/dsl/ before every run. DSL files are intermediate artefacts;
  // any leftovers from a previous (potentially crashed) run must not leak
  // into this one.
  try {
    dslManager.clearAllDSL();
  } catch (err) {
    console.warn('[scaffoldPlaywright] clearAllDSL failed at run start:', err.message);
  }

  // LLM configuration for test generation - use locatorAppUrl if available, fallback to appUrl
  const llmConfig = { 
    framework: 'playwright', 
    language, 
    appUrl: locatorAppUrl || appUrl,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature,
  };
  const useLLM = llm.isConfigured();
  
  if (useLLM) {
    console.log('[scaffoldPlaywright] LLM is configured - will generate intelligent test scripts');
  } else {
    console.log('[scaffoldPlaywright] LLM not configured - using template-based generation');
  }

  // Parse test types
  const testTypes = (testType || 'Web UI').split(',').map(t => t.trim().toLowerCase());
  const hasWebUI = testTypes.some(t => t.includes('web'));
  const hasAPI = testTypes.some(t => t.includes('api'));

  // Create directory structure
  ensureDir(path.join(root, 'tests'));
  ensureDir(path.join(root, 'pages'));
  ensureDir(path.join(root, 'fixtures'));
  ensureDir(path.join(root, 'utils'));
  ensureDir(path.join(root, 'logs'));
  ensureDir(path.join(root, 'reports'));
  ensureDir(path.join(root, 'docs'));

  // playwright.config
  writeFile(root, `playwright.config.${ext}`, playwrightConfig(opts));
  files.push(`playwright.config.${ext}`);

  // package.json with all dependencies
  writeFile(root, 'package.json', playwrightPackageJson(opts));
  files.push('package.json');

  // tsconfig if TS
  if (isTs) {
    writeFile(root, 'tsconfig.json', tsconfigJson());
    files.push('tsconfig.json');
  }

  // ── Logger Utility ──────────────────────────────────────────
  writeFile(root, `utils/logger.${ext}`, loggerUtilTemplate(isTs));
  files.push(`utils/logger.${ext}`);

  // ── Test Context Helper ─────────────────────────────────────
  writeFile(root, `utils/testContext.${ext}`, testContextTemplate(isTs));
  files.push(`utils/testContext.${ext}`);

  // ── Report Helper ───────────────────────────────────────────
  writeFile(root, `utils/reportHelper.${ext}`, reportHelperTemplate(isTs, reports));
  files.push(`utils/reportHelper.${ext}`);

  // ── Web UI Utils (if Web UI selected) ───────────────────────
  if (hasWebUI) {
    writeFile(root, `utils/webHelper.${ext}`, webHelperTemplate(isTs));
    files.push(`utils/webHelper.${ext}`);
    
    writeFile(root, `utils/elementHelper.${ext}`, elementHelperTemplate(isTs));
    files.push(`utils/elementHelper.${ext}`);
    
    writeFile(root, `utils/waitHelper.${ext}`, waitHelperTemplate(isTs));
    files.push(`utils/waitHelper.${ext}`);
  }

  // ── API Utils (if API selected) ─────────────────────────────
  if (hasAPI) {
    writeFile(root, `utils/apiHelper.${ext}`, apiHelperTemplate(isTs));
    files.push(`utils/apiHelper.${ext}`);
    
    writeFile(root, `utils/apiValidator.${ext}`, apiValidatorTemplate(isTs));
    files.push(`utils/apiValidator.${ext}`);
  }

  // ── Common Utils ────────────────────────────────────────────
  writeFile(root, `utils/dataHelper.${ext}`, dataHelperTemplate(isTs));
  files.push(`utils/dataHelper.${ext}`);

  // ── Fixtures ────────────────────────────────────────────────
  writeFile(root, `fixtures/testFixtures.${ext}`, testFixturesTemplate(isTs, hasWebUI, hasAPI));
  files.push(`fixtures/testFixtures.${ext}`);

  // Generate test files from test cases (with LLM/MCP if available)
  // Skip regular test scripts when BDD is enabled — BDD feature files replace them
  if (!opts.bddEnabled) {
    // For Framework mode (no test cases), create sample test files instead
    if (testCases && testCases.trim()) {
      // ── DSL-first pipeline ─────────────────────────────────
      // 1) Parse uploads → DSL files under src/dsl/ (deletes prior files)
      // 2) MCP captures real locators → enrich the same DSL files
      // 3) Generate Page Objects per page + spec files driven by the DSL
      const useDSL = useLLM && llmConfig.appUrl && llmConfig.appUrl !== 'https://example.com' && Boolean(effectiveConfigId);
      let dslFilesWritten = [];

      if (!useDSL) {
        console.log('[scaffoldPlaywright] DSL pipeline disabled — falling back to legacy regex parser. Reasons: ' +
          'useLLM=' + Boolean(useLLM) +
          ', appUrl=' + (llmConfig.appUrl || '(missing)') +
          ', configId=' + effectiveConfigId);
      }

      if (useDSL) {
        try {
          console.log('[scaffoldPlaywright] DSL pipeline starting for config:', effectiveConfigId);
          const dslArray = await dslManager.parseUploadsToDSL(testCases, effectiveConfigId, llmConfig.appUrl, llm, llmConfig.credentials || null);
          if (Array.isArray(dslArray) && dslArray.length > 0) {
            // ── Locator extraction with MCP ─────────────────
            const urls = collectUniqueUrls(dslArray, llmConfig.appUrl);
            console.log('[scaffoldPlaywright] URLs to extract locators from: ' + urls.length + ' total');
            urls.forEach((u) => console.log('[scaffoldPlaywright]   • ' + u));
            const credentials = llmConfig.credentials || null;
            const pageDataMap = await extractLocatorsForUrls(urls, credentials, dslArray);
            
            // Summarize MCP results
            let successCount = 0, failCount = 0;
            for (const [, result] of pageDataMap) {
              if (result && result.success) successCount++;
              else failCount++;
            }
            console.log('[scaffoldPlaywright] MCP extraction summary: ' + successCount + ' succeeded, ' + failCount + ' failed');

            // ── Enrich DSL files in place with real locators ─
            const enrichSummary = dslManager.enrichDSLWithLocators(effectiveConfigId, pageDataMap);
            console.log('[scaffoldPlaywright] DSL locator enrichment: ' + enrichSummary.resolved + '/' + enrichSummary.total + ' steps got real locators');

            // ── Generate Page Objects per URL ───────────────
            // Pass configId so we can read enriched DSL files and use them as fallback when MCP fails
            const pageObjectIndex = await generatePageObjectsForUrls(root, ext, isTs, language, pageDataMap, 'pages', effectiveConfigId);
            console.log('[scaffoldPlaywright] Page Object generation: ' + pageObjectIndex.length + ' file(s) created');
            for (const po of pageObjectIndex) files.push(po.relPath);

            // ── Generate one spec per DSL test case (parallel) ──
            // Each spec is independent — running them in parallel cuts the
            // total wall-clock time roughly N× and avoids hitting the upstream
            // request timeout on long input batches.
            const dslFiles = dslManager.listDSLForConfig(effectiveConfigId);
            dslFilesWritten = dslFiles;

            const specResults = await Promise.all(dslFiles.map(async (dslFilename) => {
              const dsl = dslManager.readDSLFile(dslFilename);
              if (!dsl) return null;
              const actionable = dslManager.actionableSteps(dsl);
              if (actionable.length === 0) {
                console.warn('[scaffoldPlaywright] ' + dsl.testCaseId + ': no actionable resolved locators; generating deterministic fallback spec');
                const specName = `tests/${slugify(dsl.testCaseId)}.spec.${ext}`;
                const fallback = buildSpecFallback(annotateDSLWithPageObjects(dsl, pageObjectIndex), isTs, pageObjectIndex);
                writeFile(root, specName, fallback);
                return specName;
              }
              const specName = `tests/${slugify(dsl.testCaseId)}.spec.${ext}`;
              try {
                const specCode = await generateSpecForDSL(dsl, dslFilename, language, llmConfig.appUrl, pageObjectIndex);
                writeFile(root, specName, specCode);
                console.log('[scaffoldPlaywright] Generated spec: ' + specName);
                return specName;
              } catch (err) {
                console.warn('[scaffoldPlaywright] Spec generation failed for ' + dsl.testCaseId + ':', err.message);
                // Fall back to deterministic spec so the run never breaks.
                const fallback = buildSpecFallback(annotateDSLWithPageObjects(dsl, pageObjectIndex), isTs, pageObjectIndex);
                writeFile(root, specName, fallback);
                return specName;
              }
            }));
            const writtenSpecs = specResults.filter(Boolean);
            for (const s of writtenSpecs) files.push(s);
          } else {
            console.warn('[scaffoldPlaywright] DSL pipeline produced no test cases — falling back to legacy generation');
          }
        } catch (err) {
          console.warn('[scaffoldPlaywright] DSL pipeline failed, falling back:', err.message);
        } finally {
          // DSL files are intermediate artefacts — ALWAYS clean them up,
          // whether the pipeline finished successfully, fell back, or threw.
          // Leaving them on disk causes nodemon to restart the dev server
          // on the next write and pollutes future runs with stale state.
          try {
            const removed = dslManager.clearDSLForConfig(effectiveConfigId);
            if (removed > 0) {
              console.log('[scaffoldPlaywright] DSL cleanup — removed ' + removed + ' file(s)');
            }
          } catch (cleanupErr) {
            console.warn('[scaffoldPlaywright] DSL cleanup failed:', cleanupErr.message);
          }
        }
      }

      // Legacy fallback: only run when DSL pipeline produced nothing
      if (dslFilesWritten.length === 0) {
        const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
        const useMCP = useLLM && llmConfig.appUrl && llmConfig.appUrl !== 'https://example.com';
        if (useMCP) {
          console.log('[scaffoldPlaywright] (legacy) MCP mode enabled - will extract real locators from:', llmConfig.appUrl);
          try {
            const pageDataMap = await extractLocatorsForUrls([llmConfig.appUrl], llmConfig.credentials || null);
            const successCount = Array.from(pageDataMap.values()).filter((r) => r && r.success).length;
            console.log('[scaffoldPlaywright] (legacy) MCP extraction: ' + successCount + '/' + pageDataMap.size + ' URL(s) succeeded');
            if (successCount > 0) {
              const legacyPageObjects = await generatePageObjectsForUrls(root, ext, isTs, language, pageDataMap, 'pages', effectiveConfigId);
              console.log('[scaffoldPlaywright] (legacy) Generated ' + legacyPageObjects.length + ' page object(s) via MCP');
              for (const po of legacyPageObjects) files.push(po.relPath);
            } else {
              console.warn('[scaffoldPlaywright] (legacy) MCP extraction failed; tests will use inline locators');
            }
          } catch (mcpErr) {
            console.warn('[scaffoldPlaywright] (legacy) MCP page object generation failed:', mcpErr.message);
          }
        }
        for (let i = 0; i < tcs.length; i++) {
          const tc = tcs[i];
          const tcId = tc.id || `TC-${String(i + 1).padStart(3, '0')}`;
          const filename = `tests/${slugify(tcId)}.spec.${ext}`;
          let testCode;
          if (useLLM) {
            try {
              testCode = useMCP
                ? await llm.generateTestScriptWithMCP(tc, llmConfig)
                : await llm.generateTestScript(tc, llmConfig);
            } catch (err) {
              console.warn(`[scaffoldPlaywright] Generation failed for ${tc.title}, using template:`, err.message);
              testCode = playwrightTestTemplate(tc, llmConfig.appUrl, isTs);
            }
          } else {
            testCode = playwrightTestTemplate(tc, llmConfig.appUrl, isTs);
          }
          writeFile(root, filename, testCode);
          files.push(filename);
        }
      }
    } else {
      // Framework mode - create sample test files
      console.log('[scaffoldPlaywright] Framework mode - creating sample test files');
      writeFile(root, `tests/sample.spec.${ext}`, samplePlaywrightTest(llmConfig.appUrl, isTs, hasWebUI, hasAPI));
      files.push(`tests/sample.spec.${ext}`);
    }
  } else {
    console.log('[scaffoldPlaywright] BDD enabled - skipping regular test scripts (will generate BDD feature files instead)');
  }

  // Page Object base
  writeFile(root, `pages/BasePage.${ext}`, basePageTemplate(isTs));
  files.push(`pages/BasePage.${ext}`);

  // ── Documentation ───────────────────────────────────────────
  writeFile(root, 'docs/FRAMEWORK_GUIDE.md', frameworkGuideDoc(opts, hasWebUI, hasAPI));
  files.push('docs/FRAMEWORK_GUIDE.md');
  
  writeFile(root, 'docs/FOLDER_STRUCTURE.md', folderStructureDoc(opts, hasWebUI, hasAPI));
  files.push('docs/FOLDER_STRUCTURE.md');
  
  writeFile(root, 'docs/UTILS_REFERENCE.md', utilsReferenceDoc(opts, hasWebUI, hasAPI));
  files.push('docs/UTILS_REFERENCE.md');
  
  writeFile(root, 'docs/BEST_PRACTICES.md', bestPracticesDoc(opts));
  files.push('docs/BEST_PRACTICES.md');

  // .gitignore
  writeFile(root, '.gitignore', nodeGitignore());
  files.push('.gitignore');

  // .env.example
  writeFile(root, '.env.example', envExampleTemplate(opts, hasWebUI, hasAPI));
  files.push('.env.example');

  // ── Additional Capabilities (LLM-generated) ─────────────────
  if (opts.additionalTesting && useLLM) {
    console.log('[scaffoldPlaywright] Generating additional capability utilities with LLM...');
    try {
      const capabilityUtils = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const util of capabilityUtils) {
        const utilPath = `utils/${util.filename}`;
        writeFile(root, utilPath, util.content);
        files.push(utilPath);
        console.log(`[scaffoldPlaywright] Generated capability util: ${utilPath} - ${util.description}`);
      }
    } catch (err) {
      console.warn('[scaffoldPlaywright] Failed to generate capability utilities:', err.message);
    }
  }

  // ── BDD (Cucumber/Gherkin) Support ──────────────────────────
  if (opts.bddEnabled) {
    console.log('[scaffoldPlaywright] BDD enabled - generating Cucumber/Gherkin structure');

    // Run the DSL → MCP → Page Object pipeline FIRST so step definitions can
    // import and call real Page Object methods (no inline locators in step
    // defs). This mirrors the non-BDD path and keeps a single source of
    // truth for element naming.
    let pageObjectIndex = null;
    let bddDslArray = null;
    const useDSL = useLLM && llmConfig.appUrl && llmConfig.appUrl !== 'https://example.com' && Boolean(effectiveConfigId);
    if (!useDSL && testCases && testCases.trim()) {
      console.log('[scaffoldPlaywright][BDD] DSL pipeline disabled — falling back to legacy parser. Reasons: ' +
        'useLLM=' + Boolean(useLLM) +
        ', appUrl=' + (llmConfig.appUrl || '(missing)') +
        ', configId=' + effectiveConfigId);
    }
    if (useDSL && testCases && testCases.trim()) {
      try {
        console.log('[scaffoldPlaywright][BDD] DSL pipeline starting for config:', effectiveConfigId);
        bddDslArray = await dslManager.parseUploadsToDSL(testCases, effectiveConfigId, llmConfig.appUrl, llm, llmConfig.credentials || null);
        if (!Array.isArray(bddDslArray) || bddDslArray.length === 0) {
          console.warn('[scaffoldPlaywright][BDD] parseUploadsToDSL returned 0 test cases — NO Page Objects will be generated. Step-defs will fall back to plain locators.');
        } else {
          const urls = collectUniqueUrls(bddDslArray, llmConfig.appUrl);
          console.log('[scaffoldPlaywright][BDD] URLs to capture via MCP:', urls);
          const credentials = llmConfig.credentials || null;
          const pageDataMap = await extractLocatorsForUrls(urls, credentials, bddDslArray);
          const captured = Array.from(pageDataMap.values()).filter((r) => r && r.success).length;
          if (captured === 0) {
            console.warn('[scaffoldPlaywright][BDD] MCP locator capture failed for ALL ' + urls.length + ' URL(s) — NO Page Objects will be generated. Check that the MCP server is running at :4001 OR that Playwright chromium is installed for the direct fallback.');
          }
          const enrichSummary = dslManager.enrichDSLWithLocators(effectiveConfigId, pageDataMap);
          console.log('[scaffoldPlaywright][BDD] DSL locator coverage:', enrichSummary.resolved + '/' + enrichSummary.total);
          pageObjectIndex = await generatePageObjectsForUrls(root, ext, isTs, language, pageDataMap, 'pages', effectiveConfigId);
          console.log('[scaffoldPlaywright][BDD] Page Objects generated:', (pageObjectIndex || []).length);
          for (const po of pageObjectIndex) files.push(po.relPath);
        }
      } catch (err) {
        console.warn('[scaffoldPlaywright][BDD] Page Object pipeline failed:', err.message);
      } finally {
        // DSL files are intermediate — always clean up.
        try {
          const removed = dslManager.clearDSLForConfig(effectiveConfigId);
          if (removed > 0) console.log('[scaffoldPlaywright][BDD] DSL cleanup — removed ' + removed + ' file(s)');
        } catch (cleanupErr) {
          console.warn('[scaffoldPlaywright][BDD] DSL cleanup failed:', cleanupErr.message);
        }
      }
    }

    const bddFiles = await scaffoldBDDStructure(root, opts, isTs, ext, llmConfig, pageObjectIndex, bddDslArray);
    files.push(...bddFiles);
  }

  return files;
}

// ── DSL pipeline helpers (Playwright) ────────────────────────

/**
 * Collect every URL the DSL navigates to, plus the base appUrl as a fallback.
 */
function collectUniqueUrls(dslArray, baseUrl) {
  const set = new Set();
  if (baseUrl) set.add(baseUrl);
  for (const dsl of dslArray) {
    for (const url of dslManager.urlsForDSL(dsl)) set.add(url);
  }
  return Array.from(set);
}

/**
 * Run MCP locator extraction for every URL in parallel. Returns
 * Map<url, mcpResult>. Failures are kept (with success=false) so callers can
 * decide how to react. Parallelism keeps total time bounded by the slowest
 * single capture, not the sum of all of them.
 */
async function extractLocatorsForUrls(urls, credentials, dslArray) {
  // When DSL steps are available use step-following extraction so MCP opens
  // the browser and executes each step in order (click "Sign In" → login form
  // appears → capture inputs, submit → post-auth pages → capture cart etc.).
  // All captured page states are merged into the pageDataMap keyed by URL.
  if (dslArray && dslArray.length > 0) {
    const allSteps = dslArray.flatMap((d) => d.steps || []);
    const baseUrl = urls[0]; // navigate from the primary app URL
    console.log('[scaffoldPlaywright] MCP step-following extraction starting from:', baseUrl,
      '(' + allSteps.length + ' step(s) across ' + dslArray.length + ' test case(s))');
    try {
      const pageDataByUrl = await mcpClient.extractLocatorsFollowingSteps(baseUrl, allSteps, credentials);
      let total = 0;
      for (const [url, result] of pageDataByUrl) {
        if (result && result.success && result.data) {
          const n = (result.data.inputs || []).length + (result.data.buttons || []).length +
                    (result.data.links || []).length + (result.data.headings || []).length;
          console.log('[scaffoldPlaywright]   ✓ ' + url + ' — ' + n + ' element(s)');
          total += n;
        } else {
          console.warn('[scaffoldPlaywright]   ✗ ' + url + ' — ' + ((result && result.error) || 'failed'));
        }
      }
      console.log('[scaffoldPlaywright] MCP step-following complete: ' + pageDataByUrl.size + ' page(s), ' + total + ' total element(s)');
      return pageDataByUrl;
    } catch (err) {
      console.warn('[scaffoldPlaywright] Step-following extraction failed, falling back to parallel URL extraction:', err.message);
    }
  }

  // Fallback: parallel single-pass extraction per URL (no step context).
  const entries = await Promise.all(urls.map(async (url) => {
    try {
      console.log('[scaffoldPlaywright] MCP capture starting for: ' + url);
      const result = await mcpClient.extractLocators(url, credentials);
      if (result && result.success && result.data) {
        const elementCount = (result.data.inputs || []).length + (result.data.buttons || []).length + 
                             (result.data.links || []).length + (result.data.headings || []).length;
        console.log('[scaffoldPlaywright]   ✓ MCP extraction succeeded — ' + elementCount + ' element(s)');
      } else {
        const errMsg = result && result.error ? result.error : 'unknown error';
        console.warn('[scaffoldPlaywright]   ✗ MCP extraction failed: ' + errMsg);
      }
      return [url, result];
    } catch (err) {
      console.warn('[scaffoldPlaywright]   ✗ MCP capture exception for ' + url + ':', err.message);
      return [url, { success: false, error: err.message }];
    }
  }));
  return new Map(entries);
}

/**
 * Scan the cloned repo's pages directory for existing Page Object files and
 * return a compact summary the LLM can use to decide reuse vs create.
 * Returns [{ relPath, className, snippet }] with snippet trimmed to ~1500 chars.
 */
function collectExistingPageObjects(projectPath, pagesDir) {
  const out = [];
  if (!projectPath || !pagesDir) return out;
  const absDir = path.join(projectPath, pagesDir);
  if (!fs.existsSync(absDir)) return out;
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(ts|js|java|py|cs)$/.test(e.name)) {
        const content = safeRead(full) || '';
        const rel = path.relative(projectPath, full).split(path.sep).join('/');
        // Extract first class name (best effort).
        const m = content.match(/class\s+([A-Z][A-Za-z0-9_]+)/);
        out.push({
          relPath: rel,
          className: m ? m[1] : path.basename(e.name, path.extname(e.name)),
          snippet: content.length > 1500 ? content.slice(0, 1500) + '\n…' : content,
        });
      }
    }
  };
  walk(absDir);
  return out;
}

/**
 * Pick a representative set of framework files for the standardization /
 * best-practice review. We deliberately cap counts and truncate each file so
 * a single LLM call stays cheap and reliable.
 *
 * IMPORTANT: we ALSO sample config files (playwright.config, cypress.config,
 * package.json, tsconfig.json) and one example from each helper/util/fixture/
 * test-data directory if present. Otherwise the LLM will hallucinate
 * "no config visible" or "no helpers layer" findings purely because we
 * didn't show it those files.
 */
function sampleFilesForReview(projectPath, profile, existingPagesInfo) {
  const MAX_BYTES = 2500;
  const out = [];
  const seen = new Set();
  const pushFile = (relPath, content) => {
    if (!content || seen.has(relPath)) return;
    seen.add(relPath);
    const trimmed = content.length > MAX_BYTES ? content.slice(0, MAX_BYTES) + '\n…[truncated]' : content;
    out.push({ relPath, content: trimmed });
  };

  // (1) Config files at the repo root — playwright.config, cypress.config,
  //     wdio.conf, codecept.conf, jest.config, package.json, tsconfig.json,
  //     plus any *.config.{ts,js} we happen to find.
  const CONFIG_BASENAMES = [
    'playwright.config.ts', 'playwright.config.js',
    'cypress.config.ts', 'cypress.config.js',
    'wdio.conf.ts', 'wdio.conf.js',
    'codecept.conf.ts', 'codecept.conf.js',
    'cucumber.js', 'cucumber.cjs', 'cucumber.json',
    'jest.config.ts', 'jest.config.js',
    'package.json', 'tsconfig.json',
  ];
  for (const base of CONFIG_BASENAMES) {
    const abs = path.join(projectPath, base);
    if (fs.existsSync(abs)) pushFile(base, safeRead(abs));
  }

  // (2) Page Objects (or any equivalent) — already truncated by caller.
  for (const p of (existingPagesInfo || []).slice(0, 6)) {
    pushFile(p.relPath, p.snippet);
  }

  // (3) Step definitions (BDD frameworks only).
  const stepsDir = profile.structure && profile.structure.stepDefinitions;
  if (stepsDir) {
    const absSteps = path.join(projectPath, stepsDir);
    if (fs.existsSync(absSteps)) {
      let count = 0;
      const walk = (dir) => {
        if (count >= 4) return;
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          if (count >= 4) return;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) walk(full);
          else if (/(step|steps)\.(ts|js|java|py)$/i.test(e.name)) {
            const rel = path.relative(projectPath, full).split(path.sep).join('/');
            pushFile(rel, safeRead(full));
            count += 1;
          }
        }
      };
      walk(absSteps);
    }
  }

  // (4) Specs / scenarios.
  const specs = (profile.inventory && profile.inventory.allSpecs) || [];
  const specQuota = (existingPagesInfo || []).length === 0 ? 8 : 3;
  for (const rel of specs.slice(0, specQuota)) {
    pushFile(rel, safeRead(path.join(projectPath, rel)));
  }

  // (5) Helpers / utilities / fixtures / test-data — one representative
  //     file per directory so the LLM can SEE that these layers exist.
  const supportDirKeys = ['helpers', 'utils', 'fixtures', 'testData', 'config'];
  for (const key of supportDirKeys) {
    const rel = profile.structure && profile.structure[key];
    if (!rel) continue;
    const abs = path.join(projectPath, rel);
    if (!fs.existsSync(abs)) continue;
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { continue; }
    let picked = 0;
    for (const e of entries) {
      if (picked >= 2) break;
      if (!e.isFile()) continue;
      if (!/\.(ts|js|java|py|cs|json|yaml|yml)$/.test(e.name)) continue;
      const fileRel = path.posix.join(rel.replace(/\\/g, '/'), e.name);
      pushFile(fileRel, safeRead(path.join(abs, e.name)));
      picked += 1;
    }
  }

  // (6) Last-resort fallback: nothing matched any heuristic but the repo
  //     isn't empty. Scan a couple of common roots so the LLM still has
  //     SOMETHING.
  if (out.length === 0) {
    const candidates = ['tests', 'test', 'src', 'e2e', 'cypress', 'spec'];
    let count = 0;
    for (const c of candidates) {
      if (count >= 4) break;
      const abs = path.join(projectPath, c);
      if (!fs.existsSync(abs)) continue;
      let entries;
      try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (count >= 4) break;
        if (e.isFile() && /\.(ts|js|java|py|cs)$/.test(e.name)) {
          const rel = path.posix.join(c, e.name);
          pushFile(rel, safeRead(path.join(abs, e.name)));
          count += 1;
        }
      }
    }
  }

  return out;
}

function summarizeElementsForLLM(data) {
  const out = [];
  const push = (arr, kind) => {
    for (const e of arr || []) {
      const label = e.text || e.placeholder || e.ariaLabel || e.name || e.purpose || '';
      if (label) out.push(kind + ': ' + label);
    }
  };
  push(data.inputs, 'input');
  push(data.buttons, 'button');
  push(data.links, 'link');
  push(data.headings, 'heading');
  return out.slice(0, 25);
}

/**
 * Build a pageObjectIndex honoring per-page reuse decisions:
 *   - decision='reuse' → keep the existing file as-is, return an index entry
 *     pointing at the existing relPath + className so generated step-defs
 *     import the existing class instead of writing a new one.
 *   - decision='create' (or no decision) → fall through to the standard
 *     generatePageObjectsForUrls path which writes a new file.
 */
async function buildPageObjectIndexWithReuse({
  projectPath, ext, isTs, language, pageDataMap, pagesDir,
  reuseDecisions, existingPagesInfo, filesCreated, updatedFiles, reusedFiles,
  pomValidations,
}) {
  const decisions = new Map();
  for (const d of reuseDecisions || []) {
    if (d && d.url) decisions.set(d.url, d);
  }
  const existingByPath = new Map(
    (existingPagesInfo || []).map((p) => [p.relPath, p]),
  );

  const index = [];
  let n = 0;
  for (const [url, result] of pageDataMap) {
    n += 1;
    if (!result || !result.success || !result.data) {
      console.warn('[scaffoldPlaywright] Skipping page object for ' + url + ' (no data)');
      continue;
    }
    const d = decisions.get(url);
    if (d && d.decision === 'reuse' && d.existingFile && existingByPath.has(d.existingFile)) {
      // Reuse: don't write, just return an index entry pointing at the existing file.
      const existing = existingByPath.get(d.existingFile);
      const elements = [
        ...(result.data.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
        ...(result.data.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
        ...(result.data.links || []).map((e) => ({ ...e, _kind: 'link' })),
        ...(result.data.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
      ];
      const catalogue = buildElementCatalogue(elements);
      index.push({
        className: d.existingClassName || existing.className,
        file: path.basename(existing.relPath),
        relPath: existing.relPath,
        url,
        methods: extractMethodNames(existing.snippet || ''),
        elements: catalogue,
        reused: true,
      });
      if (reusedFiles) reusedFiles.push({ url, relPath: existing.relPath, className: d.existingClassName || existing.className, rationale: d.rationale || '' });
      console.log('[scaffoldPlaywright] Reusing existing Page Object ' + existing.relPath + ' for ' + url);

      // ── Validate existing locators against the live page snapshot ──
      // When we reuse a POM, audit ALL of its locators (not just the
      // method we're calling) so users learn about drift in the same run.
      if (pomValidations && llm.isConfigured()) {
        try {
          const fullSource = safeRead(path.join(projectPath, existing.relPath)) || existing.snippet || '';
          const findings = await llm.validatePOMLocators({
            pomFile: existing.relPath,
            pomContent: fullSource,
            capturedPageData: result.data,
          });
          const totalLocators = (fullSource.match(/(?:locator|getByRole|getByText|getByPlaceholder|getByLabel|css|xpath|findElement|FindBy)\s*\(/g) || []).length;
          pomValidations.push({
            pomFile: existing.relPath,
            className: d.existingClassName || existing.className,
            url,
            totalLocators,
            staleCount: findings.filter((f) => f.status === 'stale').length,
            ambiguousCount: findings.filter((f) => f.status === 'ambiguous').length,
            findings,
          });
          if (findings.length > 0) {
            console.log('[scaffoldPlaywright] POM ' + existing.relPath + ' has ' + findings.length + ' locator issue(s)');
          }
        } catch (err) {
          console.warn('[scaffoldPlaywright] validatePOMLocators failed for ' + existing.relPath + ':', err.message);
        }
      }
      continue;
    }

    // Create a fresh POM as before.
    const className = derivePageClassName(result.data, n);
    const fileName = className + '.' + ext;
    const relPath = `${pagesDir}/${fileName}`;
    const elements = [
      ...(result.data.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
      ...(result.data.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
      ...(result.data.links || []).map((e) => ({ ...e, _kind: 'link' })),
      ...(result.data.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
    ];
    const catalogue = buildElementCatalogue(elements);

    let code = null;
    if (llm.isConfigured()) {
      try {
        code = await llm.generatePageObjectFromExtractedPage({
          className, url, language, elements, catalogue,
        });
        if (hasForbiddenLocatorChaining(code)) {
          console.warn('[scaffoldPlaywright] Rejecting LLM page object for ' + url + ' due to forbidden locator chaining (.or/.first/.nth)');
          code = null;
        }
      } catch (err) {
        console.warn('[scaffoldPlaywright] LLM page object failed for ' + url + ':', err.message);
      }
    }
    if (!code) code = buildPageObjectFallback(className, url, catalogue, isTs);

    const absPath = path.join(projectPath, relPath);
    const isUpdate = fs.existsSync(absPath);
    ensureDir(path.dirname(absPath));
    fs.writeFileSync(absPath, code, 'utf-8');
    if (isUpdate && updatedFiles) updatedFiles.push(relPath);
    if (filesCreated) filesCreated.push(relPath);

    index.push({
      className, file: fileName, relPath, url,
      methods: extractMethodNames(code),
      elements: catalogue,
      reused: false,
    });
  }
  return index;
}

/**
 * Read enriched DSL files from disk (previously written and updated by
 * enrichDSLWithLocators) and extract a URL → [locators] mapping. This provides
 * a fallback catalogue when MCP extraction fails, so page objects can still
 * be generated using the real locators that were resolved during DSL enrichment.
 *
 * Returns Map<url, [{locator, name, kind, purpose}]>
 */
function buildCatalogueFromEnrichedDSL(configId) {
  const catalogue = new Map();
  if (!configId) return catalogue;

  try {
    const dslFiles = dslManager.listDSLForConfig(configId);
    console.log('[scaffoldPlaywright] Reading ' + dslFiles.length + ' enriched DSL file(s) for catalogue build');

    for (const filename of dslFiles) {
      try {
        const dsl = dslManager.readDSLFile(filename);
        if (!dsl || !dsl.steps) continue;

        // Build step index → active URL map.
        const stepUrlMap = new Map();
        let activeUrl = null;
        for (let i = 0; i < (dsl.steps || []).length; i++) {
          const step = dsl.steps[i];
          if (step && step.action === 'navigate' && step.value) activeUrl = step.value;
          stepUrlMap.set(i, activeUrl);
        }

        // PASS 1: MCP-resolved locators from locatorSources (best quality).
        // Accept both unique and non-unique — getByRole locators are always
        // safe even when CSS count > 1, so we never discard them.
        const sources = (dsl._meta && dsl._meta.locatorSources) ? dsl._meta.locatorSources : {};
        const resolvedStepKeys = new Set();

        for (const [stepKey, source] of Object.entries(sources)) {
          if (!source || !source.locator) continue;
          if (source.source && source.source !== 'mcp') continue;
          const locatorExpr = String(source.locator);
          if (!isLiveLocatorExpression(locatorExpr)) continue;

          const stepIdxMatch = String(stepKey).match(/^step_(\d+)$/);
          const stepIdx = stepIdxMatch ? Number(stepIdxMatch[1]) : -1;
          const step = (stepIdx >= 0 && stepIdx < (dsl.steps || []).length) ? dsl.steps[stepIdx] : null;
          const action = step && step.action ? step.action : 'click';
          const pageUrl = source.page || stepUrlMap.get(stepIdx) || null;
          if (!pageUrl) continue;

          if (!catalogue.has(pageUrl)) catalogue.set(pageUrl, []);
          const entries = catalogue.get(pageUrl);
          if (!entries.find((e) => e.locator === locatorExpr)) {
            const hint = source.hint || source.purpose || (step && step.locator) || locatorExpr;
            const semanticHint = semanticNameHint(hint);
            entries.push({
              locator: locatorExpr,
              name: semanticHint,
              kind: inferElementKind(action),
              purpose: semanticHint || action,
              value: step && step.value !== undefined ? step.value : null,
              locatorType: inferLocatorType(locatorExpr),
            });
          }
          resolvedStepKeys.add(String(stepKey));
        }

        // PASS 2: For every actionable DSL step NOT resolved by MCP, synthesise
        // a best-effort locator so every manual test step appears in the automation.
        for (let i = 0; i < (dsl.steps || []).length; i++) {
          const step = dsl.steps[i];
          if (!step || step.action === 'navigate') continue;
          if (resolvedStepKeys.has('step_' + i)) continue; // already covered
          const pageUrl = stepUrlMap.get(i) || null;
          if (!pageUrl) continue;
          const rawLoc = String(step.locator || '').trim();
          if (!rawLoc) continue;

          // If already a Playwright expression, use directly; otherwise synthesise.
          const isResolved = isLiveLocatorExpression(rawLoc);
          const locatorExpr = isResolved ? rawLoc : coerceToPlaywrightLocator(rawLoc, step.action);
          if (!locatorExpr) continue;

          if (!catalogue.has(pageUrl)) catalogue.set(pageUrl, []);
          const entries = catalogue.get(pageUrl);
          if (entries.find((e) => e.locator === locatorExpr)) continue;

          const semanticHint = semanticNameHint(rawLoc);
          entries.push({
            locator: locatorExpr,
            name: semanticHint,
            kind: inferElementKind(step.action),
            purpose: semanticHint || step.action,
            value: step.value !== undefined ? step.value : null,
            locatorType: inferLocatorType(locatorExpr),
            _bestEffort: !isResolved,
          });
        }

        // Log coverage per DSL file
        const coverage = dsl._meta && dsl._meta.coverage ? dsl._meta.coverage : null;
        if (coverage) {
          console.log('[scaffoldPlaywright]   ' + filename + ': ' + coverage.resolved + '/' + coverage.total + ' locators (' + coverage.percent + '%)');
        }
      } catch (err) {
        console.warn('[scaffoldPlaywright] Failed to read DSL file ' + filename + ':', err.message);
      }
    }
  } catch (err) {
    console.warn('[scaffoldPlaywright] DSL catalogue build failed:', err.message);
  }

  return catalogue;
}

/**
 * Map an action type to a likely element kind for error messages/fallback logic
 */
function inferElementKind(action) {
  if (action === 'type') return 'input';
  if (action === 'click') return 'button';
  if (action === 'select') return 'input';
  if (action === 'check') return 'input';
  if (action === 'assert_visible') return 'element';
  return 'element';
}

function isLiveLocatorExpression(locatorExpr) {
  const v = String(locatorExpr || '').trim();
  if (!v) return false;
  return /^page\./i.test(v)
    || /^xpath=/i.test(v)
    || /^css=/i.test(v)
    || /^(#|\.|\[|\/\/)/.test(v);
}

function semanticNameHint(rawHint) {
  const raw = String(rawHint || '').trim();
  if (!raw) return 'element';

  // Extract the `name` parameter from getByRole/getByLabel/getByPlaceholder/getByText
  // e.g. page.getByRole('button', { name: 'Login' }) → "Login"
  // e.g. page.getByLabel('Email address') → "Email address"
  // e.g. page.getByText('Welcome') → "Welcome"
  const nameParam = raw.match(/[{,]\s*name\s*:\s*['"]([^'"]+)['"]/i);
  if (nameParam && nameParam[1]) return nameParam[1].trim();

  const getByLabel = raw.match(/getByLabel\s*\(\s*['"]([^'"]+)['"]/i);
  if (getByLabel && getByLabel[1]) return getByLabel[1].trim();

  const getByPlaceholder = raw.match(/getByPlaceholder\s*\(\s*['"]([^'"]+)['"]/i);
  if (getByPlaceholder && getByPlaceholder[1]) return getByPlaceholder[1].trim();

  const getByText = raw.match(/getByText\s*\(\s*['"]([^'"]+)['"]/i);
  if (getByText && getByText[1]) return getByText[1].trim();

  const getByTestId = raw.match(/getByTestId\s*\(\s*['"]([^'"]+)['"]/i);
  if (getByTestId && getByTestId[1]) return getByTestId[1].trim();

  // Extract value from id/name CSS selectors: #loginBtn → loginBtn, [name="username"] → username
  const idSelector = raw.match(/#([a-zA-Z][a-zA-Z0-9_-]*)/);
  if (idSelector && idSelector[1]) return idSelector[1].trim();

  const nameAttr = raw.match(/\[name\s*=\s*['"]?([^'"'\]]+)['"]?\]/i);
  if (nameAttr && nameAttr[1]) return nameAttr[1].trim();

  // Fallback: strip Playwright API wrappers and clean the remainder
  const cleaned = raw
    .replace(/^page\./i, '')
    .replace(/getby(role|label|placeholder|text|testid)\(/gi, ' ')
    .replace(/\blocator\(/gi, ' ')
    .replace(/[{},;:[\]()'"]/g, ' ')
    .replace(/\b(button|link|field|input|textbox|text box|icon|tab|true|false|exact)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || normalizeLocatorHint(rawHint) || 'element';
}

function looksLikePlaywrightLocator(raw) {
  const v = String(raw || '').trim();
  return /^page\./i.test(v)
    || /^(css=|xpath=)/i.test(v)
    || /^(#|\.|\[|\/\/)/.test(v)
    || /^([a-z][a-z0-9_-]*)\s*(\[|\.|#|:)/i.test(v);
}

function escapeRegexText(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function coerceToPlaywrightLocator(rawHint, action) {
  const hint = String(rawHint || '').trim();
  if (!hint) return "page.locator('body')";
  if (looksLikePlaywrightLocator(hint)) {
    if (/^page\./i.test(hint)) return hint;
    if (/^xpath=/i.test(hint) || /^css=/i.test(hint)) return `page.locator(${JSON.stringify(hint)})`;
    return `page.locator(${JSON.stringify(hint)})`;
  }

  const h = semanticNameHint(hint).toLowerCase();
  const token = normalizeLocatorHint(hint).split(/\s+/).find(Boolean) || 'field';
  // Keep the original hint text for text-based matching (preserves spaces and case).
  const hintText = hint.replace(/\s+(button|link|tab|icon|element|field|input|textbox)$/i, '').trim();

  if (action === 'type' || action === 'select' || action === 'check') {
    if (/password|passcode|pwd/.test(h)) {
      return "page.locator('input[type=\"password\"]')";
    }
    if (/username|user name|email|e mail|mobile|phone/.test(h)) {
      return "page.locator('input[name*=\"user\" i], input[name*=\"email\" i], input[type=\"email\"]')";
    }
    return `page.locator('[name*="${token}" i], [id*="${token}" i], textarea[name*="${token}" i], select[name*="${token}" i]')`;
  }

  if (action === 'click') {
    // Auth actions: submit buttons — role='button' is definitive
    if (/signin|sign in|login|log in|log out/.test(h)) {
      return `page.getByRole('button', { name: ${JSON.stringify(hintText)} })`;
    }
    // Navigation-style items (tabs, menus, sidebar links) — role='link' is definitive
    if (/submission|account|menu|tab|dashboard|home|policy|claim|billing/.test(h)) {
      return `page.getByRole('link', { name: ${JSON.stringify(hintText)} })`;
    }
    // Transaction IDs, reference numbers, numeric codes — exact text match
    if (/^\d{6,}$/.test(hintText) || /^[A-Z]{2,}-\d+$/.test(hintText)) {
      return `page.getByText(${JSON.stringify(hintText)}, { exact: true })`;
    }
    // Default: prefer getByRole('button'); if the element turns out to be a link
    // the test author should update the role — no index fallback.
    return `page.getByRole('button', { name: ${JSON.stringify(hintText)} })`;
  }

  if (action === 'assert_visible') {
    // Money amounts, IDs, specific text — getByText with partial match
    if (/[$€£]/.test(hint) || /^\d/.test(hint)) {
      return `page.getByText(${JSON.stringify(hintText)})`;
    }
    return `page.getByText(${JSON.stringify(hintText)})`;
  }

  return `page.getByText(${JSON.stringify(hintText)})`;
}

function hasForbiddenLocatorChaining(code) {
  const src = String(code || '');
  return /\.or\s*\(/.test(src) || /\.first\s*\(/.test(src) || /\.nth\s*\(/.test(src) || /:nth-child\s*\(/.test(src);
}

function inferLocatorType(locatorExpr) {
  const v = String(locatorExpr || '');
  if (/getByRole\(/.test(v)) return 'role';
  if (/getByLabel\(/.test(v)) return 'label';
  if (/getByPlaceholder\(/.test(v)) return 'placeholder';
  if (/getByText\(/.test(v)) return 'text';
  if (/^page\.locator\(['\"]#/.test(v)) return 'id';
  if (/name\*=/.test(v) || /\[name=/.test(v)) return 'name';
  if (/xpath=|\/\//.test(v)) return 'xpath';
  return 'css';
}

/**
 * Generate one Page Object class per captured URL. Tries LLM first; if that
 * fails, writes a deterministic template using the suggestedLocator strings.
 *
 * Returns an index: [{ className, file, relPath, url, methods, elements }]
 *   - `elements` is the per-element catalogue (locator → name → method) used
 *     by the spec generator to map each DSL step to the right Page Object
 *     method instead of hardcoding a raw locator in the test.
 */
async function generatePageObjectsForUrls(root, ext, isTs, language, pageDataMap, pagesDir, configIdOrDslArray) {
  const index = [];
  const dir = pagesDir || 'pages';
  let n = 0;
  const seenCanonicalUrls = new Set();
  const classNameCounts = new Map();
  
  // Read enriched DSL files from disk to build fallback catalogues keyed by URL.
  // configIdOrDslArray can be either configId string or dslArray for backwards compat.
  const configId = typeof configIdOrDslArray === 'string' ? configIdOrDslArray : null;
  const urlToCatalogue = buildCatalogueFromEnrichedDSL(configId);
  console.log('[scaffoldPlaywright] Built fallback catalogues from DSL: ' + urlToCatalogue.size + ' URL(s)');
  
  for (const [url, result] of pageDataMap) {
    n += 1;
    let canonicalUrl = String(url || '');
    try {
      const u = new URL(url);
      canonicalUrl = `${u.origin}${u.pathname}`.replace(/\/+$/, '') || `${u.origin}/`;
    } catch {
      // keep raw url if parsing fails
    }
    if (seenCanonicalUrls.has(canonicalUrl)) {
      console.log('[scaffoldPlaywright] Skipping duplicate page capture for:', canonicalUrl);
      continue;
    }
    seenCanonicalUrls.add(canonicalUrl);

    let elements = [];
    let fallbackDslCatalogue = [];
    let elementSource = 'unknown';
    
    if (result && result.success && result.data) {
      elements = [
        ...(result.data.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
        ...(result.data.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
        ...(result.data.links || []).map((e) => ({ ...e, _kind: 'link' })),
        ...(result.data.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
      ];
      elementSource = 'MCP (' + elements.length + ' elements)';
    } else {
      const mcpError = result && result.error ? result.error : 'unknown error';
      console.warn('[scaffoldPlaywright] MCP extraction failed for ' + url + ': ' + mcpError);
      
      // Use DSL-derived catalogue as fallback
      fallbackDslCatalogue = urlToCatalogue.get(url) || [];
      if (fallbackDslCatalogue.length > 0) {
        // Convert DSL catalogue entries to element objects compatible with page object generation
        elements = fallbackDslCatalogue.map((entry) => ({
          locator: entry.locator,
          name: entry.name,
          _kind: entry.kind || 'element',
          suggestedLocator: entry.locator,
          locatorType: entry.locatorType || 'fallback',
          _isUnique: false,
        }));
        elementSource = 'DSL fallback (' + elements.length + ' elements from enriched DSL)';
      } else {
        console.warn('[scaffoldPlaywright] No DSL catalogue available for ' + url + ' — skipping page object');
        continue;
      }
    }
    
    console.log('[scaffoldPlaywright] ' + url + ' — ' + elementSource);
    
    const inferredTitle = (!result || !result.success || !result.data)
      ? inferFallbackPageTitle(url, fallbackDslCatalogue)
      : '';
    const baseClassName = derivePageClassName(result && result.data ? result.data : { url, title: inferredTitle }, n);
    const classCount = classNameCounts.get(baseClassName) || 0;
    const className = classCount > 0 ? `${baseClassName}${classCount + 1}` : baseClassName;
    classNameCounts.set(baseClassName, classCount + 1);

    const fileName = className + '.' + ext;
    const relPath = `${dir}/${fileName}`;

    // Deterministic catalogue — locator → getterName → actionMethod. Both
    // the LLM (via the prompt) and the fallback page-object body MUST use
    // these exact names so the spec generator can call them back.
    const catalogue = buildElementCatalogue(elements);

    let code = null;
    if (llm.isConfigured()) {
      try {
        code = await llm.generatePageObjectFromExtractedPage({
          className,
          url,
          language,
          elements,
          catalogue, // pass the canonical names so the LLM matches them
        });
        if (hasForbiddenLocatorChaining(code)) {
          console.warn('[scaffoldPlaywright] Rejecting LLM page object for ' + url + ' due to forbidden locator chaining (.or/.first/.nth)');
          code = null;
        }
      } catch (err) {
        console.warn('[scaffoldPlaywright] LLM page object failed for ' + url + ':', err.message);
      }
    }
    if (!code) code = buildPageObjectFallback(className, url, catalogue, isTs);

    // Deterministic post-patch: ensure `goto` accepts an optional URL so the
    // BDD step-definition generator (which calls `pageObject.goto(url)`) compiles.
    code = patchPageObjectGoto(code, url, isTs);
    code = patchPageObjectMethodParams(code, isTs);

    writeFile(root, relPath, code);
    index.push({
      className,
      file: fileName,
      relPath,
      url,
      methods: extractMethodNames(code),
      elements: catalogue, // [{ locator, name, actionMethod, kind, purpose }]
    });
  }
  return index;
}

/**
 * Normalize `goto()` on a generated Page Object so it accepts an optional URL.
 * Required because LLM-generated BDD step defs commonly call
 * `pageObject.goto(url)` (1 arg) while the page object declares `goto()` (0 args),
 * which fails TS compile with TS2554.
 *
 * Handles both fallback-emitted and LLM-emitted shapes, TS and JS.
 */
function patchPageObjectGoto(code, pageUrl, isTs) {
  if (!code || typeof code !== 'string') return code;
  const urlLit = JSON.stringify(pageUrl || '');
  // Strip `export default` statements (LLM-generated page objects use named export only)
    code = code.replace(/\n\s*export\s+default\s+\w+\s*;?\s*$/m, '');
    code = code.replace(/\n\s*module\.exports\s*=\s*\w+\s*;?\s*$/m, '');
  // TS variants:
  //   async goto(): Promise<void> { await this.page.goto(this.url); }
  //   goto() { return this.page.goto('https://...'); }
  // JS variants:
  //   async goto() { ... }
  //   goto() { ... }
  if (isTs) {
    code = code.replace(
      /(\basync\s+)?goto\s*\(\s*\)\s*(?::\s*Promise<\s*void\s*>\s*)?\{\s*(?:return\s+)?await\s+this\.page\.goto\([^)]*\)\s*;?\s*\}/g,
      `async goto(url?: string): Promise<void> { await this.page.goto(url || ${urlLit}); }`,
    );
    code = code.replace(
      /(\basync\s+)?goto\s*\(\s*\)\s*(?::\s*Promise<\s*void\s*>\s*)?\{\s*return\s+this\.page\.goto\([^)]*\)\s*;?\s*\}/g,
      `async goto(url?: string): Promise<void> { await this.page.goto(url || ${urlLit}); }`,
    );
  } else {
    code = code.replace(
      /(\basync\s+)?goto\s*\(\s*\)\s*\{\s*(?:return\s+)?(?:await\s+)?this\.page\.goto\([^)]*\)\s*;?\s*\}/g,
      `async goto(url) { await this.page.goto(url || ${urlLit}); }`,
    );
  }
   const trimmed = code.trimEnd();
  // Ensure the class is properly closed. The LLM sometimes emits `};`,
  // a trailing comment, or simply omits the closing brace entirely.
  const hasClass = /\bexport\s+class\b|\bclass\s+[A-Z][A-Za-z0-9_]*\b/.test(trimmed);
  const endsWithClassBrace = /\}\s*;?\s*$/.test(trimmed);
  // Count open vs close braces to decide if an extra `}` is actually needed.
  const openCount = (trimmed.match(/\{/g) || []).length;
  const closeCount = (trimmed.match(/\}/g) || []).length;
  if (hasClass && openCount > closeCount) {
    code = trimmed + '\n}\n';
  } else if (hasClass && !endsWithClassBrace) {
    code = trimmed + '\n}\n';
  } else {
    code = trimmed + '\n';
  }
  return code;
}

/**
 * Make generated page-object methods resilient to call-site argument gaps.
 * Converts common one-arg action methods to optional/default parameters.
 */
function patchPageObjectMethodParams(code, isTs) {
  if (!code || typeof code !== 'string') return code;
  let out = code;

  if (isTs) {
    out = out
      .replace(/(async\s+enter[A-Za-z0-9_$]*\s*\()\s*value\s*:\s*string\s*(\)\s*:\s*Promise<\s*void\s*>\s*\{)/g, '$1value: string = \'\'$2')
      .replace(/(async\s+select[A-Za-z0-9_$]*\s*\()\s*value\s*:\s*string\s*(\)\s*:\s*Promise<\s*void\s*>\s*\{)/g, '$1value: string = \'\'$2')
      .replace(/(async\s+type[A-Za-z0-9_$]*\s*\()\s*value\s*:\s*string\s*(\)\s*:\s*Promise<\s*void\s*>\s*\{)/g, '$1value: string = \'\'$2');
  } else {
    out = out
      .replace(/(async\s+enter[A-Za-z0-9_$]*\s*\()\s*value\s*(\)\s*\{)/g, '$1value = \'\'$2')
      .replace(/(async\s+select[A-Za-z0-9_$]*\s*\()\s*value\s*(\)\s*\{)/g, '$1value = \'\'$2')
      .replace(/(async\s+type[A-Za-z0-9_$]*\s*\()\s*value\s*(\)\s*\{)/g, '$1value = \'\'$2');
  }

  return out;
}

/**
 * Sanitize a generated .feature file so it parses cleanly under Gherkin:
 *  - Drops stray tag lines that appear directly before `Background:` (illegal).
 *  - Quotes bare http(s) URLs in step bodies so the matching step pattern can
 *    use `{string}` instead of literal forward slashes (cucumber-expressions
 *    treats `/` as an alternation delimiter).
 *  - Ensures the file ends with a newline.
 */
function sanitizeFeatureContent(content) {
  if (!content || typeof content !== 'string') return content;
  let out = content.replace(/\r\n/g, '\n');

  // 1) Remove tag lines that immediately precede `Background:` — tags are
  //    only legal before `Feature:` or `Scenario:`/`Scenario Outline:`.
  out = out.replace(/(^|\n)([ \t]*@[^\n]*\n)+([ \t]*Background:)/g, '$1$3');

  // 2) Quote bare URLs inside Gherkin step lines so they survive cucumber
  //    expression parsing. Only touch lines that start with a Gherkin keyword.
  out = out.split('\n').map((line) => {
    const m = line.match(/^([ \t]*(?:Given|When|Then|And|But)\s+)(.*)$/);
    if (!m) return line;
    const head = m[1];
    let body = m[2];
    // Skip if URL is already inside quotes anywhere on the line.
    body = body.replace(/(^|[^"'])\b(https?:\/\/[^\s"'<>)\]]+)/g, (full, pre, url) => {
      // Trim trailing punctuation that isn't part of the URL.
      const trimmed = url.replace(/[).,;:!?]+$/, '');
      const tail = url.slice(trimmed.length);
      return `${pre}"${trimmed}"${tail}`;
    });
    return head + body;
  }).join('\n');

  if (!out.endsWith('\n')) out += '\n';
  return out;
}

/**
 * Force page-object imports to named form so generated code consistently uses:
 *   import { LoginPage } from '../pages/LoginPage';
 * Also normalizes CommonJS require default patterns for page-object paths.
 */
function normalizePageObjectImports(code) {
  if (!code || typeof code !== 'string') return code;
  let out = code;

  // ESM default import -> named import
  out = out.replace(
    /^import\s+([A-Z][A-Za-z0-9_$]*)\s+from\s+(['"][^'"]*\/pages\/[^'"]+['"])\s*;?$/gm,
    'import { $1 } from $2;'
  );

  // CommonJS default import -> named destructuring
  out = out.replace(
    /^(?:const|let|var)\s+([A-Z][A-Za-z0-9_$]*)\s*=\s*require\(\s*(['"][^'"]*\/pages\/[^'"]+['"])\s*\)\s*;?$/gm,
    'const { $1 } = require($2);'
  );

  // CommonJS require(...).default -> named destructuring
  out = out.replace(
    /^(?:const|let|var)\s+([A-Z][A-Za-z0-9_$]*)\s*=\s*require\(\s*(['"][^'"]*\/pages\/[^'"]+['"])\s*\)\s*\.default\s*;?$/gm,
    'const { $1 } = require($2);'
  );

  return out;
}

/**
 * Sanitize generated step-definition code so cucumber-js loads it without
 * a runtime crash:
 *  - Ensures any bare `Before/After/BeforeAll/AfterAll/BeforeStep/AfterStep
 *    /setWorldConstructor/setDefaultTimeout` call has a corresponding symbol
 *    in the `@cucumber/cucumber` import (or `require`) line. The LLM
 *    occasionally emits a hook without including it in the import, which
 *    throws `ReferenceError: <hook> is not defined` at require-time and
 *    aborts the *entire* cucumber run (every selected feature reports 0
 *    tests executed).
 *  - Escapes literal forward slashes inside Given/When/Then string patterns
 *    so cucumber-expressions doesn't reject them as alternation tokens.
 *  - Adds a `// @ts-nocheck` pragma on TS files so ts-node transpile-only
 *    never fails on missing type annotations.
 *
 * Idempotent — re-running it on already-clean code is a no-op.
 */
function sanitizeStepDefinitions(code, isTs) {
  if (!code || typeof code !== 'string') return code;
  let out = code.replace(/\r\n/g, '\n');

  // Detect which hook symbols are referenced bare (called as functions).
  const hooks = [
    'Before', 'After',
    'BeforeAll', 'AfterAll',
    'BeforeStep', 'AfterStep',
    'setWorldConstructor',
    'setDefaultTimeout',
  ];
  const used = new Set();
  for (const h of hooks) {
    // Bare call at start of line — avoid `this.Before` / `obj.Before` etc.
    const re = new RegExp('(^|\\n)\\s*' + h + '\\s*\\(');
    if (re.test(out)) used.add(h);
  }

  if (used.size > 0) {
    // Prefer extending an existing ES module import.
    const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]@cucumber\/cucumber['"]\s*;?/;
    const importMatch = out.match(importRe);
    if (importMatch) {
      const existing = importMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      const merged = new Set(existing);
      used.forEach((u) => merged.add(u));
      // Only rewrite if something changed (idempotent).
      if (merged.size !== existing.length) {
        const newImport = `import { ${Array.from(merged).join(', ')} } from '@cucumber/cucumber';`;
        out = out.replace(importRe, newImport);
      }
    } else {
      // CommonJS require form: `const { Given } = require('@cucumber/cucumber');`
      const requireRe = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"]@cucumber\/cucumber['"]\s*\)\s*;?/;
      const requireMatch = out.match(requireRe);
      if (requireMatch) {
        const existing = requireMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
        const merged = new Set(existing);
        used.forEach((u) => merged.add(u));
        if (merged.size !== existing.length) {
          const newReq = `const { ${Array.from(merged).join(', ')} } = require('@cucumber/cucumber');`;
          out = out.replace(requireRe, newReq);
        }
      } else {
        // No import at all — prepend one with the standard step symbols + hooks.
        const symbols = ['Given', 'When', 'Then', ...used];
        const importLine = isTs
          ? `import { ${symbols.join(', ')} } from '@cucumber/cucumber';\n`
          : `const { ${symbols.join(', ')} } = require('@cucumber/cucumber');\n`;
        out = importLine + out;
      }
    }
  }

  // Escape literal forward slashes inside Given/When/Then/And/But string
  // patterns (first arg). Cucumber-expressions treats `/` as alternation.
  out = out.replace(
    /(Given|When|Then|And|But)\(\s*(['"])([^'"\n]*)\2/g,
    (full, kw, q, pattern) => {
      // Replace any `/` that is not already preceded by a backslash with `\/`.
      const escaped = pattern.replace(/(^|[^\\])\//g, '$1\\/');
      return `${kw}(${q}${escaped}${q}`;
    },
  );
  // Normalize all page-object imports to named style.
  out = normalizePageObjectImports(out);
  // For TS files, add ts-nocheck to avoid implicit-any/strict failures under
  // transpile-only (it still transpiles cleanly).
  if (isTs && !/^\s*\/\/\s*@ts-nocheck\b/.test(out)) {
    out = '// @ts-nocheck\n' + out;
  }

  // Final deterministic cleanup for LLM drift inside step bodies:
  //   1) collapse accidental consecutive duplicate Page Object calls
  //   2) if a step callback has parameters, wire them into empty input-like
  //      method calls (enter*/type*/select*/fill*)
  out = sanitizeGeneratedStepBodies(out);

  if (!out.endsWith('\n')) out += '\n';
  return out;
}

function sanitizeGeneratedStepBodies(code) {
  const blocks = parseStepDefinitionBlocks(code);
  if (!Array.isArray(blocks) || blocks.length === 0) return code;

  let out = code;
  // Rewrite from the end so range offsets remain stable.
  const ordered = blocks.slice().sort((a, b) => b.blockStart - a.blockStart);

  for (const b of ordered) {
    const raw = out.slice(b.blockStart, b.blockEnd);
    let fixed = raw;

    // Remove immediate duplicate await-calls emitted back-to-back.
    fixed = fixed.replace(
      /(^[ \t]*await\s+([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\(([^\n;]*)\)\s*;\s*\n)([ \t]*await\s+\2\.\3\(\4\)\s*;\s*\n)+/gm,
      '$1',
    );

    // Remove semantically duplicate consecutive actions that LLM often emits:
    // 1) two immediate navigations on the same page object
    // 2) login/submit click variants fired back-to-back on the same object
    fixed = stripConsecutiveConflictingPageCalls(fixed);

    const firstParam = extractFirstStepCallbackParam(fixed);
    if (firstParam) {
      fixed = fixed.replace(
        /(\bawait\s+[A-Za-z_$][\w$]*\.(?:enter|type|select|fill)[A-Z][A-Za-z0-9_]*\()\s*\)(\s*;)/g,
        `$1${firstParam})$2`,
      );
    }

    if (fixed !== raw) {
      out = out.slice(0, b.blockStart) + fixed + out.slice(b.blockEnd);
    }
  }

  return out;
}

function stripConsecutiveConflictingPageCalls(code) {
  let out = String(code || '');

  // Consecutive `.goto(...)` on the same variable is almost always accidental.
  // Keep the first call and drop immediate repeats.
  out = out.replace(
    /(^[ \t]*await\s+([A-Za-z_$][\w$]*)\.goto\([^\n;]*\)\s*;\s*\n)([ \t]*await\s+\2\.goto\([^\n;]*\)\s*;\s*\n)+/gm,
    '$1',
  );

  const submitLike = '(?:clickLoginButton|clickSubmitButton|clickLogin|clickSubmit|submit|login)';
  const submitPair = new RegExp(
    '(^[ \\t]*await\\s+([A-Za-z_$][\\w$]*)\\.' + submitLike + '\\([^\\n;]*\\)\\s*;\\s*\\n)' +
    '([ \\t]*await\\s+\\2\\.' + submitLike + '\\([^\\n;]*\\)\\s*;\\s*\\n)+',
    'gm',
  );

  // Same object + back-to-back submit-like actions are treated as duplicates.
  out = out.replace(submitPair, '$1');

  return out;
}

function extractFirstStepCallbackParam(stepBlock) {
  if (!stepBlock || typeof stepBlock !== 'string') return null;

  // Covers `async function (value) {}` and `(value) => {}` forms.
  const m = stepBlock.match(/(?:async\s+)?function\s*\(([^)]*)\)|\(([^)]*?)\)\s*=>/);
  const paramsRaw = (m && (m[1] || m[2]) || '').trim();
  if (!paramsRaw) return null;

  const first = paramsRaw.split(',')[0].trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(first)) return null;
  return first;
}

/**
 * Walk a generated/cloned project tree and re-apply `sanitizeStepDefinitions`
 * to every `features/step-definitions/*.{ts,js}` file. This is a belt-and-
 * suspenders pass that runs *after* all per-file writes — it catches:
 *   - Step files written by a code path that forgot to call sanitize
 *   - Step files copied from a template that the LLM later overwrote
 *   - Step files in nested step-definition folders (multi-package repos)
 *
 * Best-effort: any read/write error is swallowed.
 */
function sanitizeStepDefinitionsTree(projectPath) {
  if (!projectPath || !fs.existsSync(projectPath)) return;
  const stack = [projectPath];
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', '__pycache__']);
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (/\.steps\.(ts|js)$/i.test(e.name) && /[\\/]step-definitions[\\/]/i.test(full)) {
        const isTs = /\.ts$/i.test(e.name);
        try {
          const src = fs.readFileSync(full, 'utf8');
          const fixed = sanitizeStepDefinitions(src, isTs);
          if (fixed !== src) {
            fs.writeFileSync(full, fixed, 'utf8');
          }
        } catch { /* best-effort */ }
      }
    }
  }
}

/**
 * Walk forward from `code[startIdx]` (which must be `(`) and return the
 * index of the matching closing `)`. Honors string literals (', ", `),
 * line comments and block comments so parens inside them are ignored.
 * Returns -1 if no match found (caller should treat as parse failure).
 */
function findMatchingParen(code, startIdx) {
  if (code[startIdx] !== '(') return -1;
  let depth = 0;
  let i = startIdx;
  const len = code.length;
  // Track the last "syntactic" non-whitespace character so we can decide
  // whether a `/` starts a regex literal (after `(`, `,`, `=`, `:`, `?`,
  // `&&`, `||`, `!`, `return`, etc.) or is a division operator. We only
  // care about the simple cases that occur inside cucumber step calls
  // (regexes appear right after `(` or `,`).
  let lastSyntactic = '(';
  while (i < len) {
    const c = code[i];
    // Skip line comments
    if (c === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }
    // Skip block comments
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    // Skip regex literals — only when `/` appears in a context where a
    // regex is syntactically valid (right after `(`, `,`, `=`, `:`, `?`,
    // `;`, `{`, `&`, `|`, `!`, or start of the call). This avoids treating
    // division operators as regex starts. We scan until the matching
    // unescaped `/` outside of character classes.
    if (c === '/' && /[(,=:?;{&|!]/.test(lastSyntactic)) {
      i += 1;
      let inClass = false;
      while (i < len) {
        const ch = code[i];
        if (ch === '\\') { i += 2; continue; }
        if (ch === '[') { inClass = true; i += 1; continue; }
        if (ch === ']' && inClass) { inClass = false; i += 1; continue; }
        if (ch === '/' && !inClass) { i += 1; break; }
        if (ch === '\n') break; // safety: regex shouldn't span lines
        i += 1;
      }
      // Skip regex flags
      while (i < len && /[gimsuy]/.test(code[i])) i += 1;
      lastSyntactic = '/'; // treat as completed value
      continue;
    }
    // Skip string literals (', ", `).
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      i += 1;
      while (i < len) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === quote) { i += 1; break; }
        i += 1;
      }
      lastSyntactic = quote;
      continue;
    }
    if (c === '(') { depth += 1; lastSyntactic = '('; i += 1; continue; }
    if (c === ')') {
      depth -= 1;
      if (depth === 0) return i;
      lastSyntactic = ')';
      i += 1;
      continue;
    }
    if (!/\s/.test(c)) lastSyntactic = c;
    i += 1;
  }
  return -1;
}

/**
 * Extract all top-level cucumber step-definition calls from a step file.
 * Returns a list of { kind, pattern, blockStart, blockEnd } where pattern
 * is the raw literal of the first argument (string or regex source). The
 * range [blockStart, blockEnd) covers the whole statement including a
 * trailing `;` and the newline after it, so callers can splice it out
 * cleanly.
 */
function parseStepDefinitionBlocks(code) {
  const out = [];
  const re = /(^|\n)([ \t]*)(Given|When|Then|And|But)\s*\(/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const kw = m[3];
    // Index of the opening `(` for the call.
    const callParenIdx = re.lastIndex - 1;
    const closeIdx = findMatchingParen(code, callParenIdx);
    if (closeIdx === -1) continue;

    // Parse the first argument literal.
    // Skip whitespace after `(`.
    let argStart = callParenIdx + 1;
    while (argStart < closeIdx && /\s/.test(code[argStart])) argStart += 1;
    let patternLiteral = null;
    const first = code[argStart];
    if (first === '"' || first === "'" || first === '`') {
      // String literal — read until matching unescaped quote.
      let j = argStart + 1;
      while (j < closeIdx) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === first) { patternLiteral = code.slice(argStart, j + 1); break; }
        j += 1;
      }
    } else if (first === '/') {
      // Regex literal — read until matching unescaped `/`.
      let j = argStart + 1;
      while (j < closeIdx) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === '/') { patternLiteral = code.slice(argStart, j + 1); break; }
        j += 1;
      }
    }
    if (!patternLiteral) continue;

    // Determine the end of the statement: optional trailing `;` and one
    // trailing newline (so we don't leave a blank line behind).
    let blockEnd = closeIdx + 1;
    while (blockEnd < code.length && /[ \t]/.test(code[blockEnd])) blockEnd += 1;
    if (code[blockEnd] === ';') blockEnd += 1;
    if (code[blockEnd] === '\n') blockEnd += 1;

    // Statement start: rewind to start of line (after the optional
    // leading newline captured by the regex) so the indentation goes
    // away with the block.
    const blockStart = (m[1] === '\n') ? (re.lastIndex - m[0].length + 1) : (re.lastIndex - m[0].length);

    out.push({ kind: kw, patternLiteral, blockStart, blockEnd });
  }
  return out;
}

/**
 * Normalize a step pattern literal so duplicates can be detected across
 * files. Removes the surrounding quotes / slashes and collapses whitespace.
 * Regex flags are dropped (e.g. `/foo/i` → `foo`).
 */
function normalizeStepPattern(literal) {
  if (!literal || typeof literal !== 'string') return '';
  const trimmed = literal.trim();
  if (!trimmed) return '';
  const first = trimmed[0];
  if (first === '"' || first === "'" || first === '`') {
    // Strip quotes; collapse interior escaped quote characters back to
    // their bare form so two equivalent patterns written with different
    // quote styles still match.
    let inner = trimmed.slice(1, -1);
    inner = inner.replace(/\\(['"`])/g, '$1');
    return inner.replace(/\s+/g, ' ').trim();
  }
  if (first === '/') {
    // Strip leading `/` and trailing `/flags`.
    const lastSlash = trimmed.lastIndexOf('/');
    if (lastSlash <= 0) return '';
    return trimmed.slice(1, lastSlash).replace(/\s+/g, ' ').trim();
  }
  return trimmed;
}

/**
 * Dedupe step-definition patterns across `features/step-definitions/*.steps.{ts,js}`.
 *
 * Rules:
 *   - If a pattern is defined in `common.steps.*` AND in any per-feature file,
 *     keep the one in `common.steps.*` and remove the per-feature copies.
 *   - If a pattern is defined in multiple per-feature files (but NOT in
 *     common.steps), keep the alphabetically-first file and remove the rest.
 *
 * Cucumber treats two definitions of the same step phrase as "ambiguous" and
 * aborts the whole scenario; this pass guarantees the generated suite is
 * always uniquely-bound.
 */
function dedupeStepDefinitionsTree(projectPath) {
  if (!projectPath || !fs.existsSync(projectPath)) return { changedFiles: [] };
  const stack = [projectPath];
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', '__pycache__']);
  const stepFiles = [];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (/\.steps\.(ts|js)$/i.test(e.name) && /[\\/]step-definitions[\\/]/i.test(full)) {
        stepFiles.push(full);
      }
    }
  }
  if (stepFiles.length < 2) return { changedFiles: [] };

  // Order so common.steps.* wins ownership ties, then alphabetical for the rest.
  stepFiles.sort((a, b) => {
    const ac = /[\\/]common\.steps\.(ts|js)$/i.test(a) ? 0 : 1;
    const bc = /[\\/]common\.steps\.(ts|js)$/i.test(b) ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return a.localeCompare(b);
  });

  // Parse all files once.
  const parsed = stepFiles.map((file) => {
    let code = '';
    try { code = fs.readFileSync(file, 'utf8'); } catch { /* skip */ }
    return { file, code, blocks: parseStepDefinitionBlocks(code) };
  });

  // First pass: determine the OWNER (first file in sort order) for each pattern.
  const owner = new Map(); // normalized -> file path
  for (const f of parsed) {
    for (const b of f.blocks) {
      const key = normalizeStepPattern(b.patternLiteral);
      if (!key) continue;
      if (!owner.has(key)) owner.set(key, f.file);
    }
  }

  // Collect every regex pattern defined in the OWNER (common.steps.*)
  // file(s). Per-feature literal patterns that would also match such a
  // regex are subsumed: Cucumber would otherwise mark them ambiguous.
  // We compile each regex once and compare against a synthetic example
  // generated by substituting cucumber expression placeholders with
  // concrete tokens (`{string}` → `"X"`, `{int}` → `0`, `{word}` → `word`,
  // `{float}` → `1.0`).
  const commonFile = parsed.find((p) => /[\\/]common\.steps\.(ts|js)$/i.test(p.file));
  const commonRegexes = [];
  if (commonFile) {
    for (const b of commonFile.blocks) {
      const lit = (b.patternLiteral || '').trim();
      if (lit.startsWith('/')) {
        const lastSlash = lit.lastIndexOf('/');
        if (lastSlash > 0) {
          try {
            commonRegexes.push(new RegExp(lit.slice(1, lastSlash), lit.slice(lastSlash + 1)));
          } catch { /* skip invalid */ }
        }
      }
    }
  }
  const synthesize = (cukeExpr) => cukeExpr
    .replace(/\{string\}/g, '"X"')
    .replace(/\{int\}/g, '0')
    .replace(/\{float\}/g, '1.0')
    .replace(/\{word\}/g, 'word')
    .replace(/\{any\}/g, 'X');

  // Second pass: in every file, splice out duplicate blocks.
  // - In NON-owner files: remove anything whose pattern is owned elsewhere
  //   OR subsumed by a common.steps regex.
  // - In ALL files: remove SECOND+ occurrences of the same pattern within
  //   the same file (LLM occasionally emits the same step twice).
  const changedFiles = [];
  for (const f of parsed) {
    const ranges = [];
    const seenInFile = new Set();
    for (const b of f.blocks) {
      const key = normalizeStepPattern(b.patternLiteral);
      if (!key) continue;
      // Intra-file duplicate: keep first, drop later occurrences.
      if (seenInFile.has(key)) {
        ranges.push({ start: b.blockStart, end: b.blockEnd, kind: b.kind, key, ownerFile: f.file, reason: 'intra-file duplicate' });
        continue;
      }
      seenInFile.add(key);
      const ownerFile = owner.get(key);
      let dupReason = null;
      let dupOwner = null;
      if (ownerFile && ownerFile !== f.file) {
        dupReason = key;
        dupOwner = ownerFile;
      } else if (commonFile && f.file !== commonFile.file && commonRegexes.length > 0) {
        // Only check non-common files against common's regexes.
        const sample = synthesize(key);
        for (const rx of commonRegexes) {
          if (rx.test(sample)) {
            dupReason = `subsumed by ${rx.toString()}`;
            dupOwner = commonFile.file;
            break;
          }
        }
      }
      if (dupReason) {
        ranges.push({ start: b.blockStart, end: b.blockEnd, kind: b.kind, key, ownerFile: dupOwner, reason: dupReason });
      }
    }
    if (ranges.length === 0) continue;
    // Splice from highest offset down so earlier offsets stay valid.
    ranges.sort((a, b) => b.start - a.start);
    let newCode = f.code;
    for (const r of ranges) {
      const removed = newCode.slice(r.start, r.end);
      // Replace removal with a one-line comment so the file structure
      // (and any blank-line spacing the LLM produced) is preserved and
      // future runs can audit what happened.
      const ownerRel = r.ownerFile ? path.relative(path.dirname(f.file), r.ownerFile) : '(unknown)';
      const marker = `// [auto-playpilot] duplicate ${r.kind}(${JSON.stringify(r.key)}) — ${r.reason === r.key ? `defined in ${ownerRel}` : r.reason + ` in ${ownerRel}`}, removed here\n`;
      newCode = newCode.slice(0, r.start) + marker + newCode.slice(r.end);
      // (`removed` retained for debugging via future inspection only)
      void removed;
    }
    try {
      fs.writeFileSync(f.file, newCode, 'utf8');
      changedFiles.push(f.file);
    } catch { /* best-effort */ }
  }

  return { changedFiles };
}

/**
 * Quote unquoted parameter values in Gherkin step lines so they match
 * step-definition patterns written with `{string}`.
 *
 * The LLM sometimes emits raw tokens after phrases like
 *   `the user enters username ACCT-TEST-00001 in the Username field`
 * while the matching step definition is written as
 *   `the user enters username {string} in the Username field`.
 *
 * Cucumber's `{string}` cucumber-expression only matches a single- or
 * double-quoted literal — bare tokens are reported as `undefined`, even
 * though every other scenario in the same feature uses quotes. This pass
 * fixes the asymmetry deterministically.
 *
 * Heuristic: in a Gherkin step line (one that starts with Given/When/Then/
 * And/But), find substrings of the form `<keyword> <TOKEN>` where:
 *   - `<keyword>` matches one of: navigates to, enters username,
 *     enters password, enters, types, clicks, sees, in the … field,
 *     value, with value, to value, set to
 *   - `<TOKEN>` is a non-quoted, non-keyword run of non-space characters
 *     containing at least one of: digit, hyphen, dollar, dot, slash,
 *     underscore, or uppercase (i.e. looks like data not English).
 * Then wrap `<TOKEN>` in double quotes.
 *
 * Idempotent: tokens already wrapped in quotes are left alone.
 * Conservative: if the rest of the line is empty after the token we
 * leave it alone (likely free text like `Then the user remains signed
 * out` — no parameter).
 */
function quoteUnquotedStepParameters(featureSrc) {
  if (!featureSrc || typeof featureSrc !== 'string') return { code: featureSrc, changed: 0 };
  const lines = featureSrc.split('\n');
  let changed = 0;

  // Phrases AFTER which the very next whitespace-separated token is a
  // parameter value worth quoting. Order matters — longer phrases first
  // so we don't shadow them with shorter prefixes.
  const PARAM_AFTER = [
    /(\benters?\s+username)\s+(?!["'])([^\s"'][^\s]*)/i,
    /(\benters?\s+password)\s+(?!["'])([^\s"'][^\s]*)/i,
    // Catch the very common phrasing
    //   `the user enters ACCT-TEST-00004 in the Username field`
    // — quote the value between `enters` and ` in the ... field`.
    /(\benters?)\s+(?!["'])([^\s"'][^\s]*)(\s+in\s+the\s+\w[\w ]*?\s+field\b)/i,
    /(\btypes?)\s+(?!["'])([^\s"'][^\s]*)(\s+in\s+the\s+\w[\w ]*?\s+field\b)/i,
    /(\bnavigates?\s+to)\s+(?!["'])(https?:\/\/\S+)/i,
    /(\bgoes?\s+to)\s+(?!["'])(https?:\/\/\S+)/i,
    /(\bvisits?)\s+(?!["'])(https?:\/\/\S+)/i,
    /(\bopens?)\s+(?!["'])(https?:\/\/\S+)/i,
    /(\bsets?\s+(?:the\s+)?\w+(?:\s+field)?\s+to)\s+(?!["'])([^\s"'][^\s]*)/i,
    /(\bwith\s+value)\s+(?!["'])([^\s"'][^\s]*)/i,
    /(\bof\s+value)\s+(?!["'])([^\s"'][^\s]*)/i,
    /(\bequal\s+to)\s+(?!["'])([^\s"'][^\s]*)/i,
  ];

  // Quote any token that has data-like shape (uppercase + non-letter mix,
  // contains digits/punctuation typical of IDs / passwords / URLs).
  const looksLikeData = (token) => {
    if (!token) return false;
    if (token.length < 2) return false;
    if (/^(true|false|null|undefined)$/i.test(token)) return false;
    // URL → quote (matches `https?:\/\/…`).
    if (/^https?:\/\//i.test(token)) return true;
    // Anything with a digit and a non-digit, or with $%!~ etc.
    if (/\d/.test(token) && /[A-Za-z\-_./$%!~@]/.test(token)) return true;
    // ALL-CAPS-WITH-HYPHENS / mixed punctuation → likely data
    if (/^[A-Z][A-Z0-9\-_/.]+$/.test(token)) return true;
    if (/[$!~@%]/.test(token)) return true;
    return false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const original = lines[i];
    const stripped = original.replace(/^\s+/, '');
    if (!/^(Given|When|Then|And|But)\b/i.test(stripped)) continue;
    let line = original;

    for (const re of PARAM_AFTER) {
      line = line.replace(re, (full, prefix, token, suffix) => {
        // Trim trailing punctuation that's part of the sentence, not the value.
        let strip = '';
        while (token.length > 1 && /[.,;:]$/.test(token)) {
          strip = token.slice(-1) + strip;
          token = token.slice(0, -1);
        }
        if (!looksLikeData(token)) return full;
        return `${prefix} "${token}"${strip}${suffix || ''}`;
      });
    }

    if (line !== original) {
      lines[i] = line;
      changed += 1;
    }
  }

  return { code: lines.join('\n'), changed };
}

/**
 * Walk a project tree and apply `quoteUnquotedStepParameters` to every
 * `*.feature` file under `features/` (and any nested feature folders).
 * Best-effort: read/write errors are swallowed.
 */
function quoteUnquotedStepParametersTree(projectPath) {
  if (!projectPath || !fs.existsSync(projectPath)) return { changedFiles: [], totalEdits: 0 };
  const stack = [projectPath];
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', '__pycache__']);
  const featureFiles = [];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (/\.feature$/i.test(e.name)) featureFiles.push(full);
    }
  }
  const changedFiles = [];
  let totalEdits = 0;
  for (const f of featureFiles) {
    let src;
    try { src = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const { code, changed } = quoteUnquotedStepParameters(src);
    if (changed > 0 && code !== src) {
      try {
        fs.writeFileSync(f, code, 'utf8');
        changedFiles.push(f);
        totalEdits += changed;
      } catch { /* best-effort */ }
    }
  }
  return { changedFiles, totalEdits };
}

/**
 * Repair stale page-object caches in step-definition files.
 *
 * The LLM frequently emits module-level POM singletons:
 *
 *     let loginPage: LoginPage | null = null;
 *     When('...', async function () {
 *       if (!loginPage) loginPage = new LoginPage(this.page);
 *       await loginPage.doStuff();
 *     });
 *
 * This breaks under Cucumber's per-scenario isolation: scenario 1 caches a
 * POM bound to scenario 1's `page`. The After hook closes that page; for
 * scenario 2 the cache survives but `loginPage.page` is closed → every
 * subsequent scenario fails with "Target page, context or browser has been
 * closed".
 *
 * Fix: rewrite the guard so the POM is rebound to `this.page` on every step
 * invocation (POMs are cheap to construct, this is the standard pattern).
 *
 *   if (!loginPage) loginPage = new LoginPage(this.page);   →
 *     loginPage = new LoginPage(this.page);
 *
 *   const x = loginPage || (loginPage = new LoginPage(this.page));   →
 *     const x = (loginPage = new LoginPage(this.page));
 *
 * Idempotent. Safe to run multiple times.
 */
function unstickPageObjectCaches(code) {
  let changed = 0;
  let out = code;

  // Pattern 1: `if (!xxxPage) xxxPage = new XxxPage(this.page);`
  // (with optional braces, await, semicolon, trailing comments)
  out = out.replace(
    /\bif\s*\(\s*!\s*([A-Za-z_$][\w$]*)\s*\)\s*\{?\s*\1\s*=\s*(new\s+[A-Za-z_$][\w$]*\s*\(\s*this\.page\s*\)\s*;?)\s*\}?/g,
    (_m, name, ctor) => { changed++; return `${name} = ${ctor.replace(/;?\s*$/, ';')}`; }
  );

  // Pattern 2: `xxxPage || (xxxPage = new XxxPage(this.page))`
  out = out.replace(
    /\b([A-Za-z_$][\w$]*)\s*\|\|\s*\(\s*\1\s*=\s*(new\s+[A-Za-z_$][\w$]*\s*\(\s*this\.page\s*\))\s*\)/g,
    (_m, _name, ctor) => { changed++; return `(${_name} = ${ctor})`; }
  );

  return { code: out, changed };
}

function unstickPageObjectCachesTree(projectPath) {
  if (!projectPath || !fs.existsSync(projectPath)) return { changedFiles: [], totalEdits: 0 };
  const stack = [projectPath];
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.venv', '__pycache__']);
  const stepFiles = [];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (/\.steps\.(ts|js|mjs)$/i.test(e.name)) stepFiles.push(full);
    }
  }
  const changedFiles = [];
  let totalEdits = 0;
  for (const f of stepFiles) {
    let src;
    try { src = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const { code, changed } = unstickPageObjectCaches(src);
    if (changed > 0 && code !== src) {
      try {
        fs.writeFileSync(f, code, 'utf8');
        changedFiles.push(f);
        totalEdits += changed;
      } catch { /* best-effort */ }
    }
  }
  return { changedFiles, totalEdits };
}

/**
 * Build the deterministic element catalogue for one page. Every entry has:
 *   - locator      Playwright locator string (matches DSL step.locator)
 *   - name         camelCase getter (e.g. usernameInput, loginButton)
 *   - actionMethod the method spec files should call
 *                  (input → enter<Name>, button → click<Name>Button,
 *                   link → open<Name>, heading → expect<Name>Visible)
 *   - kind/purpose carried over from the MCP element for prompt context
 */
function buildElementCatalogue(elements) {
  const seen = new Set();
  const seenLocators = new Set();
  const seenMethods = new Set();
  const methodToPurpose = new Map(); // Track which purpose led to each method
  const catalogue = [];
  
  for (const el of elements) {
    const locator = el.suggestedLocator || `page.locator('${(el.tag || 'body')}')`;
    const locatorKey = normalizeLocatorExpression(locator) || normalizeLocatorHint(locator);
    if (locatorKey && seenLocators.has(locatorKey)) {
      continue;
    }
    if (locatorKey) seenLocators.add(locatorKey);

    const suffix = locatorSuffixFor(el);
    const type = String(el.type || '').toLowerCase();
    let baseName = deriveElementBaseName(el);
    if (el._kind === 'input' && type === 'password') {
      baseName = 'password';
    }
    // Avoid redundant suffix doubling (e.g. `loginButton` + `Button` → `loginButtonButton`,
    // `usernameInput` + `Input` → `usernameInputInput`). Strip ANY trailing
    // case-insensitive match for the suffix before appending the canonical one.
    if (baseName && suffix) {
      const sufLc = suffix.toLowerCase();
      while (baseName.toLowerCase().endsWith(sufLc) && baseName.length > sufLc.length) {
        baseName = baseName.slice(0, -suffix.length);
      }
    }
    const proposed = ensureIdentifier(baseName ? baseName + suffix : 'element' + suffix);
    let name = proposed;
    let i = 2;
    while (seen.has(name)) { name = proposed + i; i += 1; }
    seen.add(name);

    const methodSubjectType = ensureIdentifier(capitalize(stripAnySuffix(name, ['Input', 'Dropdown', 'Field'])) || capitalize(name));
    const methodSubjectCheck = ensureIdentifier(capitalize(stripAnySuffix(name, ['Checkbox', 'Radio', 'Input', 'Field'])) || capitalize(name));
    const methodSubjectClick = ensureIdentifier(capitalize(name));
    const methodSubjectAssert = ensureIdentifier(capitalize(stripAnySuffix(name, ['Heading', 'Label', 'Text'])) || capitalize(name));
    const methods = {};

    /**
     * Smart method name deduplication: prefer semantic suffixes from purpose over numeric ones
     * e.g., enterUsername, enterPassword instead of enterText, enterText2
     */
    const reserveMethod = (candidate) => {
      const clean = ensureIdentifier(candidate);
      let out = clean;
      
      // Check if this method name is already taken
      if (!seenMethods.has(out)) {
        seenMethods.add(out);
        methodToPurpose.set(out, el.purpose || '');
        return out;
      }
      
      // If duplicate found and we have semantic purpose info, try to disambiguate
      const purposeStr = String(el.purpose || '').toLowerCase();
      if (purposeStr && !isGenericIdentifier(purposeStr)) {
        // Extract semantic core from purpose (e.g., "username-input" → "username")
        const semanticPart = purposeStr
          .replace(/-(input|button|link|heading|text|field|action|element|autocomplete|autocomplete-input)$/i, '')
          .replace(/[_-]/g, ' ')
          .trim();
        
        if (semanticPart) {
          const semanticSuffix = capitalize(semanticPart);
          const semanticName = clean.replace(/(\d+)$/, '') + semanticSuffix; // Remove any existing numeric suffix
          if (!seenMethods.has(semanticName)) {
            seenMethods.add(semanticName);
            methodToPurpose.set(semanticName, el.purpose || '');
            return semanticName;
          }
        }
      }
      
      // Fall back to numeric suffix only if semantic suffix didn't work
      let m = 2;
      while (seenMethods.has(clean + m)) { m += 1; }
      const numericName = clean + m;
      seenMethods.add(numericName);
      methodToPurpose.set(numericName, el.purpose || '');
      return numericName;
    };

    if (el._kind === 'input') {
      const tag = String(el.tag || '').toLowerCase();
      if (type === 'submit' || type === 'button') {
        methods.click = reserveMethod(`click${methodSubjectClick}`);
      } else {
         const textInputTypes = new Set([
        'text', 'password', 'email', 'search', 'tel', 'url',
        'number', 'date', 'time', 'datetime-local', 'month', 'week',
        ''
      ]);
      const clickInputTypes = new Set(['submit', 'button', 'image', 'reset']);

      if (tag === 'select') {
        methods.select = reserveMethod(`select${methodSubjectType}`);
      } else if (tag === 'textarea' || textInputTypes.has(type)) {
        methods.type = type === 'password'
          ? reserveMethod('enterPassword')
          : reserveMethod(`enter${methodSubjectType}`);
           } else if (clickInputTypes.has(type)) {
        methods.click = reserveMethod(`click${methodSubjectClick}`);
      }

        if (type === 'checkbox' || type === 'radio') {
        methods.check = reserveMethod(`check${methodSubjectCheck}`);
      }
        if (tag === 'select') methods.select = reserveMethod(`select${methodSubjectType}`);
        if (type === 'checkbox') methods.check = reserveMethod(`check${methodSubjectCheck}`);
      }
    
    } else if (el._kind === 'button' || el._kind === 'link') {
      methods.click = reserveMethod(`click${methodSubjectClick}`);
    } else if (el._kind === 'heading') {
      methods.assert_visible = reserveMethod(`expect${methodSubjectAssert}Visible`);
    } else {
      methods.default = reserveMethod(`use${methodSubjectClick}`);
    }

    const actionMethod = methods.click
      || methods.type
      || methods.select
      || methods.check
      || methods.assert_visible
      || methods.default;

    const purposeContext = [
      el.purpose,
      el.text,
      el.ariaLabel,
      el.placeholder,
      el.name,
      el.id,
      type,
    ].filter(Boolean).join(' ');

    catalogue.push({
      locator,
      name,
      actionMethod,
      methods,
      kind: el._kind,
      purpose: el.purpose,
      purposeContext,
      visible: el.visible,
      disabled: el.disabled,
    });
  }
  return catalogue;
}

function deriveElementBaseName(el) {
  // PRIORITY 1: Concrete field identifiers (id, name, data-testid) — most reliable & user-explicit
  // These are what the developer actually put in the page HTML
  const concreteIdCandidates = [
    el.id,
    el.name,
    el.dataTestId,
  ];

  for (const c of concreteIdCandidates) {
    const raw = String(c || '').trim();
    if (!raw) continue;
    const name = camelCaseName(cleanNameCandidate(raw));
    if (!name) continue;
    if (isGenericIdentifier(name)) continue;
    if (name.length > 25) continue;
    return name;
  }
  
  // PRIORITY 2: Use PURPOSE as semantic fallback when no concrete id/name provided
  // Purpose comes from detected HTML attributes (username-input, password-input, email-input, etc.)
  // IMPORTANT: purpose should be a single semantic token (e.g. "username-input"), not a concatenation
  if (el.purpose) {
    const purposeStr = String(el.purpose).toLowerCase().trim();
    
    // Extract the core semantic part, strip kind suffix if present
    // e.g., "username-input" → "username", "password-autocomplete-input" → "password-autocomplete"
    const semanticPart = purposeStr
      .replace(/-(input|button|link|heading|text|field|action|element|autocomplete-input)$/i, '')
      .trim();
    
    if (semanticPart && !isGenericIdentifier(semanticPart)) {
      const purposeName = camelCaseName(semanticPart.replace(/[_-]+/g, ' '));
      if (purposeName && !isGenericIdentifier(purposeName) && purposeName.length <= 20) {
        return purposeName;
      }
    }
  }
  
  // PRIORITY 3: Fallback to other semantic attributes (placeholder, aria-label)
  const semanticAttributes = [
    el.ariaLabel,
    el.placeholder,
    extractSemanticTextFromLocator(el.suggestedLocator || el.locator),
  ];

  for (const c of semanticAttributes) {
    const raw = String(c || '').trim();
    if (!raw) continue;
    const name = camelCaseName(cleanNameCandidate(raw));
    if (!name) continue;
    if (isGenericIdentifier(name)) continue;
    if (name.length > 25) continue;
    return name;
  }
  
  // PRIORITY 4: Last resort - use PURPOSE value directly (even if it looks generic by strict standards)
  // This ensures username-input fields are named "usernameInput" not "textInput"
  if (el.purpose) {
    const purpose = String(el.purpose).toLowerCase().trim();
    const lastResortName = camelCaseName(purpose.replace(/[_-]+/g, ' '));
    if (lastResortName && lastResortName !== 'element' && lastResortName !== 'field') {
      return lastResortName;
    }
  }
  
  // PRIORITY 5: Use element text/kind as fallback
  if (el.text && String(el.text).trim()) {
    const textName = camelCaseName(cleanNameCandidate(el.text));
    if (textName && !isGenericIdentifier(textName)) {
      return textName;
    }
  }
  
  // Ultimate fallback
  return 'element';
}

function cleanNameCandidate(value) {
  const cleaned = String(value || '')
    .replace(/\$\{[^}]+\}/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(btn|button|link|field|input|textbox|txt|icon|lbl|label)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const firstWord = cleaned.split(/\s+/)[0];
  return firstWord || cleaned;
}

function extractSemanticTextFromLocator(locator) {
  const loc = String(locator || '');
  let m = loc.match(/getByLabel\(\s*['\"]([^'\"]+)['\"]/i);
  if (m) return m[1];
  m = loc.match(/getByPlaceholder\(\s*['\"]([^'\"]+)['\"]/i);
  if (m) return m[1];
  m = loc.match(/getByText\(\s*['\"]([^'\"]+)['\"]/i);
  if (m) return m[1];
  m = loc.match(/name\s*:\s*['\"]([^'\"]+)['\"]/i);
  if (m) return m[1];
  m = loc.match(/name\s*:\s*\/([^/]+)\//i);
  if (m) return m[1];
  m = loc.match(/locator\(\s*['\"]#([a-zA-Z0-9_-]+)['\"]/i);
  if (m) return m[1];
  m = loc.match(/locator\(\s*['\"]\[name=['\"]?([a-zA-Z0-9_-]+)['\"]?\]['\"]/i);
  if (m) return m[1];
  m = loc.match(/locator\(\s*['\"]\[data-testid=['\"]?([^'\"\]]+)['\"]?\]['\"]/i);
  if (m) return m[1];
  m = loc.match(/locator\(\s*['\"]\[aria-label=['\"]?([^'\"\]]+)['\"]?\]['\"]/i);
  if (m) return m[1];
  m = loc.match(/locator\(\s*['\"]\[placeholder=['\"]?([^'\"\]]+)['\"]?\]['\"]/i);
  if (m) return m[1];
  m = loc.match(/xpath=\/\/[^\[]+\[@id=(?:'|\")([^'\"]+)(?:'|\")\]/i);
  if (m) return m[1];
  m = loc.match(/xpath=\/\/[^\[]+\[@name=(?:'|\")([^'\"]+)(?:'|\")\]/i);
  if (m) return m[1];
  m = loc.match(/xpath=\/\/[^\[]+\[normalize-space\(\)=(?:'|\")([^'\"]+)(?:'|\")\]/i);
  if (m) return m[1];
  return '';
}

function isGenericIdentifier(name) {
  return /^(element|field|input|button|link|heading|label|value|item|text)$/.test(String(name || '').toLowerCase());
}

function ensureIdentifier(name) {
  let out = String(name || '').replace(/[^a-zA-Z0-9_$]/g, '');
  if (!out) out = 'element';
  if (!/^[a-zA-Z_$]/.test(out)) out = 'n' + out;
  return out;
}

function inferFallbackPageTitle(url, dslCatalogue) {
  const combined = (dslCatalogue || [])
    .map((e) => `${e.name || ''} ${e.purpose || ''}`)
    .join(' ')
    .toLowerCase();

  if (/sign\s*in|signin|log\s*in|login|username|password/.test(combined)) {
    return 'Login';
  }

  try {
    const u = new URL(url || '');
    const path = (u.pathname || '').replace(/\/+$/, '');
    if (!path || path === '/') return 'Home';
    const last = path.split('/').filter(Boolean).pop();
    if (last) return last.replace(/[-_]+/g, ' ');

    const hostCore = (u.hostname || '').replace(/^www\./i, '').split('.')[0];
    if (hostCore) return hostCore.replace(/[-_]+/g, ' ');
  } catch {
    // ignore
  }

  return 'Page';
}

function inferPagePurposeFromData(data) {
  if (!data || typeof data !== 'object') return '';
  const inputs = Array.isArray(data.inputs) ? data.inputs : [];
  const buttons = Array.isArray(data.buttons) ? data.buttons : [];
  const links = Array.isArray(data.links) ? data.links : [];

  const hasPassword = inputs.some((i) => String(i.type || '').toLowerCase() === 'password' || /password|passcode|pwd/i.test(String(i.name || '') + ' ' + String(i.id || '') + ' ' + String(i.placeholder || '')));
  const hasUser = inputs.some((i) => /user|username|email|mobile|phone/i.test(String(i.name || '') + ' ' + String(i.id || '') + ' ' + String(i.placeholder || '')));
  const hasAuthAction = buttons.concat(links).some((e) => /sign\s*in|signin|login|log\s*in/i.test(String(e.text || '') + ' ' + String(e.ariaLabel || '')));

  if ((hasPassword && hasUser) || hasAuthAction) return 'Login';
  return '';
}

/**
 * Derive a CamelCase class name from the URL path (preferred) or page title.
 *
 * SPAs typically share the same <title> across every route (e.g. "Swag Labs"
 * on every SauceDemo page), which would collapse every captured page into a
 * single SwagLabsPage.ts file and silently overwrite earlier output. We
 * therefore base the class name on the URL pathname and only fall back to
 * the page title when the pathname is empty (e.g. site root).
 */
function derivePageClassName(data, ordinal) {
  let pathSegment = '';
  try {
    const u = new URL(data.url);
    pathSegment = u.pathname.replace(/\.[a-z0-9]+$/i, '').replace(/^\/+|\/+$/g, '');
  } catch { /* ignore */ }

  // Take the last meaningful path segment ("inventory", "checkout-step-one"…)
  const segments = pathSegment.split('/').filter(Boolean);
  let sourceRaw = segments.length ? segments[segments.length - 1] : '';
  const purpose = inferPagePurposeFromData(data);
  if (!sourceRaw && purpose) sourceRaw = purpose;
  if (!sourceRaw) sourceRaw = (data.title || '').trim();

  const cleaned = sourceRaw.replace(/[^a-zA-Z0-9 ]+/g, ' ').trim();
  if (!cleaned) return `Page${ordinal}`;
  const camel = cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');
  return camel.endsWith('Page') ? camel : camel + 'Page';
}

/**
 * Deterministic Page Object body used when the LLM is unavailable.
 * Consumes the canonical element catalogue produced by `buildElementCatalogue`
 * so getter/method names are guaranteed to match what the spec generator
 * will call.
 */
function buildPageObjectFallback(className, url, catalogue, isTs) {
  const locatorFields = [];
  const ctorAssignments = [];
  const actions = [];
  const emittedMethods = new Set();

  for (const el of catalogue) {
    const locExpr = el.locator.replace('page.', 'this.page.');
    if (isTs) {
      locatorFields.push(`  readonly ${el.name}: Locator;`);
      ctorAssignments.push(`    this.${el.name} = ${locExpr};`);
    } else {
      ctorAssignments.push(`    this.${el.name} = ${locExpr};`);
    }

    const methods = el.methods || (el.actionMethod ? { default: el.actionMethod } : {});
    const defs = [];

    if (methods.type) {
      defs.push(isTs
        ? `  async ${methods.type}(value: string = ''): Promise<void> { await this.${el.name}.clear(); await this.${el.name}.fill(value); }`
        : `  async ${methods.type}(value = '') { await this.${el.name}.fill(value); }`);
    }
    if (methods.select) {
      defs.push(isTs
        ? `  async ${methods.select}(value: string = ''): Promise<void> { await this.${el.name}.selectOption(value); }`
        : `  async ${methods.select}(value = '') { await this.${el.name}.selectOption(value); }`);
    }
    if (methods.check) {
      defs.push(isTs
        ? `  async ${methods.check}(): Promise<void> { await this.${el.name}.check(); }`
        : `  async ${methods.check}() { await this.${el.name}.check(); }`);
    }
    if (methods.click) {
      defs.push(isTs
        ? `  async ${methods.click}(): Promise<void> { await this.${el.name}.click(); }`
        : `  async ${methods.click}() { await this.${el.name}.click(); }`);
    }
    if (methods.assert_visible) {
      defs.push(isTs
        ? `  async ${methods.assert_visible}(): Promise<void> { await this.${el.name}.waitFor({ state: 'visible' }); }`
        : `  async ${methods.assert_visible}() { await this.${el.name}.waitFor({ state: 'visible' }); }`);
    }
    if (!defs.length && methods.default) {
      defs.push(isTs
        ? `  async ${methods.default}(): Promise<void> { await this.${el.name}.click(); }`
        : `  async ${methods.default}() { await this.${el.name}.click(); }`);
    }

    for (const def of defs) {
      const m = def.match(/async\s+([a-zA-Z_$][\w$]*)\s*\(/);
      const methodName = m ? m[1] : null;
      if (!methodName || emittedMethods.has(methodName)) continue;
      emittedMethods.add(methodName);
      actions.push(def);
    }
  }

  const header = isTs
    ? `import { Page, Locator } from '@playwright/test';\n\nexport class ${className} {\n  readonly page: Page;\n  readonly url: string;\n${locatorFields.length ? '  ' + locatorFields.join('\n  ') + '\n' : ''}\n  constructor(page: Page) {\n    this.page = page;\n    this.url = ${JSON.stringify(url)};\n${ctorAssignments.length ? ctorAssignments.join('\n') + '\n' : ''}  }\n\n  async goto(): Promise<void> { await this.page.goto(this.url); }\n`
    : `class ${className} {\n  constructor(page) {\n    this.page = page;\n    this.url = ${JSON.stringify(url)};\n${ctorAssignments.length ? ctorAssignments.join('\n') + '\n' : ''}  }\n\n  async goto() { await this.page.goto(this.url); }\n`;
 // We emit a named export for both JS and TS page objects.
  const body = actions.length ? actions.join('\n') + '\n' : '';
  const footer = '}\n';
  return header + '\n' + body + footer;
}

function locatorSuffixFor(el) {
  const kind = el._kind;
  const tag = (el.tag || '').toLowerCase();
  const type = (el.type || '').toLowerCase();
  if (kind === 'button') return 'Button';
  if (kind === 'link') return 'Link';
  if (kind === 'heading') return 'Heading';
  if (kind === 'input') {
    if (type === 'submit' || type === 'button') return 'Button';
    if (tag === 'select') return 'Dropdown';
    if (type === 'checkbox') return 'Checkbox';
    if (type === 'radio') return 'Radio';
    return 'Input';
  }
  return capitalize(kind || 'Element');
}

function stripSuffix(name, suffix) {
  return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}

function stripAnySuffix(name, suffixes) {
  let out = String(name || '');
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of suffixes || []) {
      if (s && out.endsWith(s) && out.length > s.length) {
        out = out.slice(0, -s.length);
        changed = true;
      }
    }
  }
  return out;
}

function camelCaseName(text) {
  const cleaned = String(text || '').replace(/[^a-zA-Z0-9]+/g, ' ').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/);
  return parts[0].toLowerCase() + parts.slice(1).map(capitalize).join('');
}

function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

/**
 * Best-effort scrape of method/getter names from generated page-object source.
 * Used purely as hints for the spec-generator prompt.
 */
function extractMethodNames(code) {
  if (!code) return [];
  const names = new Set();
  const reMethod = /async\s+([a-zA-Z_$][\w$]*)\s*\(/g;
  const reGetter = /get\s+([a-zA-Z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = reMethod.exec(code))) names.add(m[1]);
  while ((m = reGetter.exec(code))) names.add(m[1]);
  names.delete('constructor');
  return Array.from(names);
}

function sanitizeGeneratedPlaywrightSpec(code) {
  let src = String(code || '');
  if (!src) return src;

  // Normalize default page-object imports to named imports.
  src = src.replace(
    /^import\s+([A-Z][A-Za-z0-9_$]*)\s+from\s+(['"](?:\.\.\/)+pages\/[^'"]+['"])\s*;/gm,
    'import { $1 } from $2;'
  );

  // Remove duplicate awaited page-object calls within each test body.
  // Tracks seen calls per-test so the same method+args cannot appear twice
  // in one test (consecutive or not), while allowing reuse across tests.
  const lines = src.split(/\r?\n/);
  const out = [];
  let previousAwait = null;
  let insideTest = false;
  const seenInCurrentTest = new Set();

  for (const line of lines) {
    const normalized = line.trim();

    // Detect entry of a test(...) async block.
    if (/^\s*test\s*\(/.test(line) && /=>\s*\{/.test(line)) {
      insideTest = true;
      seenInCurrentTest.clear();
    }

    const isAwaitCall = /^await\s+[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*\([^)]*\);$/.test(normalized);

    if (isAwaitCall) {
      // Drop consecutive identical lines.
      if (normalized === previousAwait) continue;
      // Within a test body, drop non-consecutive repeats of the same call.
      if (insideTest && seenInCurrentTest.has(normalized)) continue;
      if (insideTest) seenInCurrentTest.add(normalized);
    }

    // Detect end of test block.
    if (insideTest && /^\s*\}\s*\)\s*;?\s*$/.test(line)) {
      insideTest = false;
      seenInCurrentTest.clear();
    }

    out.push(line);
    previousAwait = isAwaitCall ? normalized : null;
  }
  return out.join('\n');
}

function preservesDslStepOrder(code, annotatedDsl) {
  const src = String(code || '');
  if (!src || !annotatedDsl || !Array.isArray(annotatedDsl.steps)) return false;

  // ── 1. PO-method order check (existing) ────────────────────────────────────
  let cursor = -1;
  for (const step of annotatedDsl.steps) {
    let token = null;
    if (step.action === 'navigate') {
      token = '.goto(';
    } else if (step._po && step._po.method) {
      token = '.' + step._po.method + '(';
    } else {
      continue;
    }

    const idx = src.indexOf(token, cursor + 1);
    if (idx === -1 || idx < cursor) return false;
    cursor = idx;
  }

  // ── 2. Total executable-step count check ───────────────────────────────────
  // The spec MUST have at least as many `await` statements as there are
  // actionable DSL steps (navigate + type + click + assert_visible + select + check).
  // If the count is lower, the LLM silently dropped steps and we must reject.
  const actionableCount = annotatedDsl.steps.filter(
    (s) => s && s.action && s.action !== 'navigate',
  ).length + 1; // +1 for goto()

  const awaitCount = (src.match(/\bawait\b/g) || []).length;
  if (awaitCount < actionableCount) {
    console.warn('[scaffoldPlaywright] LLM spec has fewer await statements (' +
      awaitCount + ') than DSL steps (' + actionableCount + ') — rejecting');
    return false;
  }

  return true;
}

/**
 * Produce the spec source for one DSL test case. Tries LLM first; if that
 * fails, builds a deterministic spec that ALWAYS calls Page Object methods
 * (never embeds raw locators).
 *
 * Each DSL step is annotated with `_po` metadata (page class + method) before
 * being passed to the LLM, so the model has a clear, deterministic mapping
 * to follow and no room to invent raw `page.locator(...)` calls.
 */
async function generateSpecForDSL(dsl, dslFilename, language, appUrl, pageObjectIndex) {
  const isTs = (language || 'typescript').toLowerCase() === 'typescript';
  // Annotate DSL steps with page object mappings.
  const annotated = annotateDSLWithPageObjects(dsl, pageObjectIndex);

  // Pre-enrich: for every step that has no _po AND no resolved page.* locator,
  // synthesise a best-effort Playwright locator from the hint text and attach it
  // as `_synthetic`. This guarantees the LLM always has a real expression to use —
  // no step is ever silently dropped as a TODO comment.
  for (const step of annotated.steps || []) {
    if (step.action === 'navigate' || step._po) continue;
    const loc = String(step.locator || '').trim();
    const isResolved = /^page\./i.test(loc) || /^(#|\.|\/\/|xpath=|css=|\[)/i.test(loc);
    if (!isResolved && loc) {
      step._synthetic = coerceToPlaywrightLocator(loc, step.action);
    }
  }

  const specTestData = extractTestData(annotated);

  if (llm.isConfigured()) {
    try {
      const code = await llm.generateSpecFromDSL(annotated, {
        language,
        appUrl,
        pageObjects: pageObjectIndex,
        dslSource: dslFilename,
        testData: specTestData,
      });
      if (code && code.trim().length > 0) {
        const sanitized = sanitizeGeneratedSpecCode(code);

        // Same guard as page-object generation: if the LLM still emitted
        // chained/index locators (.or, .first, .nth) after sanitisation,
        // reject and use the deterministic fallback.
        if (hasForbiddenLocatorChaining(sanitized)) {
          console.warn('[scaffoldPlaywright] LLM spec has forbidden locator chaining for ' + dsl.testCaseId + ' — using deterministic fallback');
          return sanitizeGeneratedSpecCode(buildSpecFallback(annotated, isTs, pageObjectIndex));
        }
        if (/\?\.\s*[a-zA-Z_$][\w$]*\s*\(/.test(sanitized)) {
          console.warn('[scaffoldPlaywright] LLM emitted optional-chaining method calls for ' + dsl.testCaseId + ' — using deterministic fallback');
          return sanitizeGeneratedSpecCode(buildSpecFallback(annotated, isTs, pageObjectIndex));
        }
        if (!preservesDslStepOrder(sanitized, annotated)) {
          console.warn('[scaffoldPlaywright] LLM spec order drift for ' + dsl.testCaseId + ' — using deterministic fallback');
          return sanitizeGeneratedSpecCode(buildSpecFallback(annotated, isTs, pageObjectIndex));
        }
        if (hasMissingStepMethodArgs(sanitized, annotated)) {
          console.warn('[scaffoldPlaywright] LLM spec has missing method args for type/select steps in ' + dsl.testCaseId + ' — using deterministic fallback');
          return sanitizeGeneratedSpecCode(buildSpecFallback(annotated, isTs, pageObjectIndex));
        }
        // Optional second LLM pass to catch syntax errors. Off by default
        // because it ~doubles generation time; enable per-run with
        // AUTOPLAYPILOT_VERIFY_FIX=true.
        if (process.env.AUTOPLAYPILOT_VERIFY_FIX === 'true') {
          try {
            const fixed = await llm.verifyAndFixCode(sanitized, language);
            return sanitizeGeneratedSpecCode(fixed || sanitized);
          } catch (err) {
            console.warn('[scaffoldPlaywright] verifyAndFixCode failed for ' + dsl.testCaseId + ':', err.message);
          }
        }
        return sanitized;
      }
    } catch (err) {
      console.warn('[scaffoldPlaywright] LLM spec generation failed for ' + dsl.testCaseId + ':', err.message);
    }
  }
  return sanitizeGeneratedSpecCode(buildSpecFallback(annotated, isTs, pageObjectIndex));
}

/**
 * Remove accidental consecutive duplicate Page Object calls in generated
 * Playwright spec files.
 *
 * Example fixed:
 *   await loginPage.clickSubmit();
 *   await loginPage.clickSubmit();
 */
/**
 * Remove Playwright locator chaining patterns that use positional indexes.
 * - .first()  →  removed (positional — picks element by DOM order)
 * - .nth(n)   →  removed (positional)
 * - .or(...)  →  removed (ambiguous multi-locator chain; pick the best single locator instead)
 *
 * These are forbidden because they make tests fragile and are explicitly
 * rejected by hasForbiddenLocatorChaining() in page-object generation.
 * The same guarantee must hold for specs and all other generated files.
 */
function stripForbiddenLocatorChaining(src) {
  let out = String(src || '');

  // 1. Remove .first() — always a trailing call on a Playwright locator
  out = out.replace(/\.first\s*\(\s*\)/g, '');

  // 2. Remove .nth(n) — always a trailing call
  out = out.replace(/\.nth\s*\(\s*\d+\s*\)/g, '');

  // 3. Remove .or(page.something(...)) — find the opening "(" and walk to
  //    its matching ")" to handle arbitrarily nested expressions.
  let result = '';
  let i = 0;
  while (i < out.length) {
    const orIdx = out.indexOf('.or(', i);
    if (orIdx === -1) { result += out.slice(i); break; }
    result += out.slice(i, orIdx);
    // Walk past the .or( and find its matching closing paren.
    let depth = 0;
    let j = orIdx + 3; // position of '('
    while (j < out.length) {
      if (out[j] === '(') depth += 1;
      else if (out[j] === ')') {
        if (depth === 0) { j += 1; break; } // closing paren of .or(...)
        depth -= 1;
      }
      j += 1;
    }
    // Skip the .or(...) — do not emit it.
    i = j;
  }
  out = result;

  return out;
}

function sanitizeGeneratedSpecCode(code) {
  let out = String(code || '');
  if (!out) return out;

  // Ensure generated specs always navigate using env/config-driven URL.
  // If LLM emits `await loginPage.goto();`, rewrite to use BASE_URL/APP_URL.
  out = out.replace(
    /(await\s+[A-Za-z_$][\w$]*\.goto\()\s*(\)\s*;)/g,
    "$1process.env.BASE_URL || process.env.APP_URL || '/'$2",
  );

  // Normalize all page-object imports to named style.
  out = normalizePageObjectImports(out);

  // Strip index-based and chained fallback locators before any other processing.
  out = stripForbiddenLocatorChaining(out);

  // Remove accidental consecutive duplicate Page Object calls.
  out = out.replace(
    /(^[ \t]*await\s+([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\(([^\n;]*)\)\s*;\s*\n)([ \t]*await\s+\2\.\3\(\4\)\s*;\s*\n)+/gm,
    '$1',
  );

  // Remove common semantically-duplicate consecutive actions (goto/login/submit).
  out = stripConsecutiveConflictingPageCalls(out);

  if (!out.endsWith('\n')) out += '\n';
  return out;
}

/**
 * Walk DSL steps; for every actionable step, find the Page Object element
 * whose locator matches and attach `_po = { className, file, method, getter }`.
 * Navigate steps get `_po = { className, method: 'goto' }` for the page that
 * owns the destination URL. Returns a deep copy of the DSL.
 */
function normalizeLocatorHint(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeLocatorExpression(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^page\./, '')
    .replace(/locator|getbyrole|getbytext|getbylabel|getbyplaceholder|getbytestid|xpath/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeHint(value) {
  return normalizeLocatorHint(value).split(/\s+/).filter((t) => t.length > 1);
}

function isResolvedDslLocator(value) {
  const v = String(value || '').trim();
  if (!v) return false;
  return /^page\./i.test(v)
    || /^(#|\.|\[|\/\/|xpath=|css=)/i.test(v)
    || /^([a-z][a-z0-9_-]*)\s*(\[|\.|#|:)/i.test(v);
}

function normalizeForCompare(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';

  let v = raw;
  const pageLocatorMatch = v.match(/^page\.locator\((['"`])([\s\S]*?)\1\)$/i);
  if (pageLocatorMatch) {
    v = pageLocatorMatch[2];
  } else {
    v = v
      .replace(/^page\./i, '')
      .replace(/^locator\(/i, '')
      .replace(/\)$/g, '');
  }

  v = v
    .replace(/^xpath=/i, '')
    .replace(/^css=/i, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/["'`]/g, '');

  return v;
}

function overlapScore(tokensA, tokensB) {
  let score = 0;
  for (const t of tokensA) {
    if (tokensB.includes(t)) score += 2;
    else if (tokensB.some((x) => x.startsWith(t) || t.startsWith(x))) score += 1;
  }
  return score;
}

function scoreElementForStep(step, el, poPriority, context) {
  const hint = String(step.locator || '');
  const hintTokens = tokenizeHint(hint);
  const hintNorm = normalizeLocatorHint(hint);

  // Split camelCase in element name so `signInRegisterLink` contributes tokens
  // ['sign','in','register','link'] not one opaque blob 'signinregisterlink'.
  const camelSplit = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const semantic = [
    normalizeLocatorHint(camelSplit(el.name)),
    normalizeLocatorHint(el.purpose),
    normalizeLocatorExpression(el.locator),
  ].join(' ');
  const semanticTokens = semantic.split(/\s+/).filter((t) => t.length > 1);

  let score = 0;

  // Strongly prefer exact getter-name matches (important for disambiguating
  // duplicate fields such as fldEmailAddressSmlInput vs fldEmailAddressSmlInput2).
  const elNameNorm = normalizeLocatorHint(el.name || '');
  if (hintNorm && elNameNorm && hintNorm === elNameNorm) score += 60;

  // Keep active page object preference while still allowing cross-page fallback.
  score += Math.max(0, 10 - poPriority);

  // Prefer actionable elements from MCP extraction metadata.
  if (el.visible === false) score -= 20;
  if (el.disabled) score -= 16;

  // Strong exact locator hit.
  if (normalizeForCompare(el.locator) === normalizeForCompare(step.locator)) score += 100;

  // Strip generic element-type suffix words from the hint before semantic
  // overlap scoring. Words like 'button', 'link', 'field', 'input' describe
  // the element type — already captured by action-affinity bonus — not its
  // semantic identity. Without stripping, 'Login button' gives a free +2
  // exact-match bonus to EVERY button-kind element whose camelCase name ends
  // in 'Button', so a generic 'hereButton' outscores a real login button.
  const GENERIC_SUFFIX_WORDS = new Set([
    'button', 'link', 'input', 'field', 'dropdown',
    'checkbox', 'radio', 'heading', 'element', 'label', 'icon', 'tab',
  ]);
  const semanticHintTokens = hintTokens.filter((t) => !GENERIC_SUFFIX_WORDS.has(t));
  // Fall back to full tokens if stripping leaves nothing.
  score += overlapScore(semanticHintTokens.length > 0 ? semanticHintTokens : hintTokens, semanticTokens);

  // Action compatibility.
  if (step.action === 'type') {
    score += el.kind === 'input' ? 8 : -8;
    // Penalise reuse of the same locator for consecutive type steps.
    const avoidLocator = context && context.avoidLocatorForType;
    if (avoidLocator && normalizeForCompare(el.locator) === normalizeForCompare(avoidLocator)) {
      score -= 40;
    }
    // Penalise reuse of the same Page Object method for consecutive type steps.
    const avoidMethod = context && context.avoidMethodForType;
    const elMethod = (el.methods && el.methods.type) ? el.methods.type : el.actionMethod;
    if (avoidMethod && elMethod && avoidMethod === elMethod) {
      score -= 35;
    }
    // Email-like values route to type=email inputs.
    const value = String(step.value || '');
    const hintLow = hint.toLowerCase();
    const elSem = (semantic + ' ' + String(el.locator || '')).toLowerCase();
    const asksForPassword = /\b(password|passcode|pwd)\b/i.test(hintLow);
    const asksForUserLike = /\b(username|userid|user\s*id|user\s*name|login\s*id|login|email|e-?mail)\b/i.test(hintLow);

    // Hard penalties to prevent cross-mapping between username/email and password fields.
    if (asksForPassword && !/password|passcode|passwd|pwd/.test(elSem)) score -= 22;
    if (asksForUserLike && /password|passcode|passwd|pwd/.test(elSem)) score -= 24;

    // Value-shape hard constraints.
    if (value && value.includes('@') && /password|passcode|passwd|pwd/.test(elSem)) score -= 26;

    if (value && value.includes('@') && /\btype\s*email\b/.test(normalizeLocatorExpression(el.locator))) {
      score += 6;
    }
    // Password-like values should prefer password semantics when present.
    const isPasswordLike = !!value
      && !value.includes('@')
      && (
        /password|passcode|pwd/i.test(value)
        || /[^a-zA-Z0-9]/.test(value)
      );
    if (isPasswordLike) {
      const elSemForPassword = (semantic + ' ' + String(el.locator || '')).toLowerCase();
      if (/password|passcode|passwd|pwd/.test(elSemForPassword)) score += 10;
      if (/email|username|user(?!.*password)/.test(elSemForPassword)) score -= 6;
      if (!/password|passcode|passwd|pwd/.test(elSemForPassword)) score -= 18;
    }
    // Credential semantic equivalence bonuses.
    if (/\b(username|userid|user\s*id|user\s*name|login\s*id|login|email|e-?mail)\b/i.test(hintLow) &&
        /email|username|user(?!.*password)/.test(elSem)) {
      score += 8;
    }
    if (/\blogin\b/i.test(hintLow) && /\bname\s*login\b|\[name\s*=\s*login\]|\bid\s*login\b/.test(normalizeLocatorExpression(String(el.locator || '')))) {
      score += 14;
    }
    if (/\bpassword\b/i.test(hintLow) && /password|passwd|pwd/.test(elSem)) {
      score += 8;
    }
  }

  if (step.action === 'click') {
    const hintLow = hint.toLowerCase();
    const elSem = (semantic + ' ' + String(el.locator || '')).toLowerCase();

    // Detect submit/button inputs — valid click targets despite _kind='input'.
    const isSubmitInput = el.kind === 'input' && (
      /\[type\s*=\s*['"]?(submit|button)['"]?\]/i.test(String(el.locator || ''))
      || String(el.purpose || '').toLowerCase().includes('submit')
    );
    if (el.kind === 'input' && !isSubmitInput) {
      score -= 20; // text/password/email inputs must not be click targets
    } else {
      score += (el.kind === 'button' || el.kind === 'link' || isSubmitInput) ? 8 : -6;
    }

    // For login click steps, strongly prefer submit/login controls.
    if (/signin|sign\s*in|login|log\s*in|logon|submit/.test(hintLow)) {
      if (isSubmitInput || el.kind === 'button') score += 10;
      if (/submit|signin|sign\s*in|login|log\s*in/.test(elSem)) score += 8;
      if (el.kind === 'link' && !/signin|sign\s*in|login|log\s*in/.test(elSem)) score -= 6;
      if (/cookie|consent|dismiss|close|banner|clear\s*cookie/.test(elSem)) score -= 28;
    }
  }

  if (step.action === 'assert_visible') {
    if (el.kind === 'heading') score += 6;
  }

  return score;
}

function findPageObjectMatchForStep(step, search, context) {
  const stepLoc = String(step.locator || '');

  // DSL-first binding: if DSL already contains a resolved locator from MCP,
  // bind only by exact locator equality (normalized). No fuzzy fallback.
  if (isResolvedDslLocator(stepLoc)) {
    for (let i = 0; i < search.length; i += 1) {
      const po = search[i];
      const exact = (po.elements || []).find((e) => normalizeForCompare(e.locator) === normalizeForCompare(stepLoc));
      if (exact) return { po, el: exact };
    }
    return null;
  }

  const bestMatch = (preferAlternativeType) => {
    let best = null;
    let bestScore = -Infinity;

    for (let i = 0; i < search.length; i += 1) {
      const po = search[i];
      for (const el of (po.elements || [])) {
        if (preferAlternativeType && step.action === 'type') {
          const avoidLocator = context && context.avoidLocatorForType;
          const avoidMethod = context && context.avoidMethodForType;
          const elMethod = (el.methods && el.methods.type) ? el.methods.type : el.actionMethod;
          if (avoidLocator && normalizeForCompare(el.locator) === normalizeForCompare(avoidLocator)) continue;
          if (avoidMethod && elMethod && avoidMethod === elMethod) continue;
        }
        const score = scoreElementForStep(step, el, i, context);
        if (score > bestScore) {
          bestScore = score;
          best = { po, el };
        }
      }
    }
    if (!best || bestScore < 6) return null;
    return best;
  };

  // For consecutive `type` steps, first try a different field/method, then fallback.
  if (step.action === 'type' && context && (context.avoidLocatorForType || context.avoidMethodForType)) {
    return bestMatch(true) || bestMatch(false);
  }
  return bestMatch(false);
}

function annotateDSLWithPageObjects(dsl, pageObjectIndex) {
  const out = { ...dsl, steps: [] };
  const byUrl = new Map((pageObjectIndex || []).map((po) => [po.url, po]));
  let activePo = null;
  let lastTypeLocator = null;
  let lastTypeMethod = null;
  for (const step of dsl.steps || []) {
    const copy = { ...step };
    if (step.action === 'navigate') {
      const po = byUrl.get(step.value) || (pageObjectIndex && pageObjectIndex.length === 1 ? pageObjectIndex[0] : null);
      if (po) {
        activePo = po;
        copy._po = { className: po.className, file: po.file, method: 'goto' };
      }
      lastTypeLocator = null;
      lastTypeMethod = null;
      out.steps.push(copy);
      continue;
    }
    // Look up the locator across all PO catalogues; prefer the active page.
    const search = activePo
      ? [activePo, ...(pageObjectIndex || []).filter((p) => p !== activePo)]
      : (pageObjectIndex || []);
    const matched = findPageObjectMatchForStep(step, search, {
      avoidLocatorForType: step.action === 'type' ? lastTypeLocator : null,
      avoidMethodForType: step.action === 'type' ? lastTypeMethod : null,
    });
    if (matched) {
      const preferredMethod = matched.el.methods && matched.el.methods[step.action]
        ? matched.el.methods[step.action]
        : matched.el.actionMethod;
      copy._po = {
        className: matched.po.className,
        file: matched.po.file,
        method: preferredMethod,
        getter: matched.el.name,
      };
      if (step.action === 'type') {
        lastTypeLocator = matched.el.locator || null;
        lastTypeMethod = preferredMethod || null;
      }
    }
    if (step.action !== 'type') {
      lastTypeLocator = null;
      lastTypeMethod = null;
    }
    out.steps.push(copy);
  }
  return out;
}

/**
 * Deterministic spec fallback. ALWAYS routes through Page Object methods
 * when one is available for the step; only assert_visible without a PO match
 * falls back to a raw locator (and even then only if the locator was already
 * resolved to a real Playwright expression).
 */
/**
 * Scan DSL steps for values that should live in a test-data block rather than
 * being hardcoded inline. Returns a plain object of { key: value } pairs.
 * Recognised patterns:
 *  - Numeric IDs 6+ digits  (e.g. "0001890977")  → testData.transactionId
 *  - Currency amounts        (e.g. "$652.00")      → testData.expectedAmount
 *  - Locator hints that look like IDs/amounts used in click / assert_visible
 */
function extractTestData(dsl) {
  const data = {};
  for (const step of dsl.steps || []) {
    const loc = String(step.locator || '').trim();
    const val = String(step.value || '').trim();

    // Numeric ID in a locator (e.g. click "0001890977")
    if (/^\d{6,}$/.test(loc) && step.action === 'click') {
      data.transactionId = data.transactionId || loc;
    }
    // Currency amount in a locator (e.g. assert_visible "$652.00")
    if (/^[$€£][\d,.]+$/.test(loc) && step.action === 'assert_visible') {
      data.expectedAmount = data.expectedAmount || loc;
    }
    // Quoted numeric in locator hint
    const numericInLoc = loc.match(/^["']?(\d{6,})["']?$/);
    if (numericInLoc && step.action === 'click') {
      data.transactionId = data.transactionId || numericInLoc[1];
    }
  }
  return data;
}

function buildSpecFallback(dsl, isTs, pageObjectIndex) {
  const lines = [];
  lines.push(isTs
    ? "import { test, expect } from '@playwright/test';"
    : "const { test, expect } = require('@playwright/test');");

  // Import every page object that appears in the DSL.
  const usedPos = new Map();
  for (const step of dsl.steps || []) {
    if (step._po && step._po.className) usedPos.set(step._po.className, step._po.file);
  }
  for (const [className, file] of usedPos) {
    const importPath = `../pages/${file.replace(/\.(ts|js)$/, '')}`;
    lines.push(isTs
      ? `import { ${className} } from ${JSON.stringify(importPath)};`
      : `const ${className} = require(${JSON.stringify(importPath)});`);
  }

  const envBaseExpr = "process.env.BASE_URL || process.env.APP_URL";
  const dslBase = String((dsl && (dsl.appUrl || dsl.url)) || '').trim();
  const fallbackBase = dslBase || '/';

  // ── Test-data block: externalise literal IDs / amounts ──────────────
  const testData = extractTestData(dsl);
  const tdEntries = Object.entries(testData);
  if (tdEntries.length > 0) {
    lines.push('');
    lines.push('// Test data — edit here, not inside the test body.');
    const tdPairs = tdEntries.map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join(',\n');
    lines.push(isTs
      ? `const testData = {\n${tdPairs},\n} as const;`
      : `const testData = {\n${tdPairs},\n};`);
  }

  lines.push('');
  lines.push(`// DSL: ${dsl.testCaseId}`);
  lines.push(`test.describe(${JSON.stringify(dsl.testCaseName)}, () => {`);
  lines.push(`  test(${JSON.stringify(dsl.testCaseId)}, async ({ page }) => {`);
  lines.push(`    const baseUrl = ${envBaseExpr} || ${JSON.stringify(fallbackBase)};`);

  // Instantiate every page object up front so steps can reuse the variables.
  const instances = new Map();
  for (const className of usedPos.keys()) {
    const varName = className.charAt(0).toLowerCase() + className.slice(1);
    instances.set(className, varName);
    lines.push(`    const ${varName} = new ${className}(page);`);
  }
  let lastRenderedStep = null;
  for (const step of dsl.steps || []) {
    lines.push('    ' + dslStepToPlaywright(step, instances, testData, 'baseUrl'));
  }
  lines.push('  });');
  lines.push('});');
  return lines.join('\n') + '\n';
}

function hasRenderableStepValue(step) {
  if (!step || step.value === undefined || step.value === null) return false;
  if (typeof step.value === 'string') return step.value.trim().length > 0;
  return true;
}

function hasRenderableStepValue(step) {
  if (!step || step.value === undefined || step.value === null) return false;
  if (typeof step.value === 'string') return step.value.trim().length > 0;
  return true;
}

function dslStepToPlaywright(step, instances, testData, baseUrlVar = 'baseUrl') {
  const value = step.value !== undefined ? JSON.stringify(step.value) : '';

  // Page-object path (preferred — never hardcodes a locator).
  if (step._po && instances && instances.has(step._po.className)) {
    const inst = instances.get(step._po.className);
    const methodName = String(step._po.method || '').toLowerCase();
    const isDataEntryMethod = /enter|type|fill|set|select/.test(methodName);
    if (step.action === 'navigate') {
      return `await ${inst}.goto(${baseUrlVar});`;
    }
    if (step.action === 'assert_visible') {
      // The PO method already encapsulates the visibility wait.
      return `await ${inst}.${step._po.method}();`;
    }
      // Skip data-entry methods (enter*, type*, fill*, set*, select*) without values.
    if (isDataEntryMethod && !hasRenderableStepValue(step)) {
      return null;
    }
    if (step.action === 'type' || step.action === 'select') {
      if (!hasRenderableStepValue(step)) return null;
       return `await ${inst}.${step._po.method}(${value});`;
    }
    return `await ${inst}.${step._po.method}();`;
  }

  // No PO mapping: use a locator from the DSL.
  const loc = String(step.locator || '').trim();

  const isMcpResolved = /^page\./i.test(loc)
    || /^(#|\.|\/\/|xpath=|css=)/i.test(loc)
    || /^\[/.test(loc);

  // Replace literal test-data values with testData.* references.
  // This prevents hardcoding transaction IDs / amounts in the locator expressions.
  const resolveTestDataRef = (rawLoc) => {
    if (!testData) return rawLoc;
    if (testData.transactionId && rawLoc.includes(testData.transactionId)) {
      return rawLoc.replace(JSON.stringify(testData.transactionId), 'testData.transactionId');
    }
    if (testData.expectedAmount && rawLoc.includes(testData.expectedAmount)) {
      return rawLoc.replace(JSON.stringify(testData.expectedAmount), 'testData.expectedAmount');
    }
    return rawLoc;
  };

  // Determine the actual locator expression to use.
  let target = null;
  const bestEffortComment = !isMcpResolved && loc ? ' /* best-effort: verify locator */' : '';
  if (isMcpResolved) {
    target = /^page\./i.test(loc) ? loc : `page.locator(${JSON.stringify(loc)})`;
  } else if (step._synthetic) {
    target = step._synthetic;
  } else if (loc) {
    target = coerceToPlaywrightLocator(loc, step.action) || null;
  }

  // Substitute testData references so values aren't hardcoded.
  if (target) target = resolveTestDataRef(target);

   switch (step.action) {
    case 'navigate':
      return `await page.goto(${baseUrlVar});`;
    case 'type':
      return `await ${target}.fill(${value || '""'});`;
    case 'click':
      if (!target) return `// TODO: click "${String(step.locator || '').replace(/"/g, '\\"')}" — locator could not be resolved`;
      return `await ${target}.click();${bestEffortComment}`;
    case 'select':
      if (!target) return `// TODO: select "${String(step.locator || '').replace(/"/g, '\\"')}" — locator could not be resolved`;
      return `await ${target}.selectOption(${value || '""'});${bestEffortComment}`;
    case 'check':
      if (!target) return `// TODO: check "${String(step.locator || '').replace(/"/g, '\\"')}" — locator could not be resolved`;
      return `await ${target}.check();${bestEffortComment}`;
    case 'assert_visible':
      if (!target) return `// TODO: assert visible "${String(step.locator || '').replace(/"/g, '\\"')}" — locator could not be resolved`;
      return `await expect(${target}).toBeVisible();${bestEffortComment}`;
    default: return `// unsupported action: ${step.action}`;
  }
}

function hasMissingStepMethodArgs(code, annotatedDsl) {
  const src = String(code || '');
  if (!src || !annotatedDsl || !Array.isArray(annotatedDsl.steps)) return false;

  for (const step of annotatedDsl.steps) {
    if (!step || !step._po || !step._po.method) continue;
    if (step.action !== 'type' && step.action !== 'select') continue;
    const method = String(step._po.method);
    const noArgCall = new RegExp(`\\.${method}\\s*\\(\\s*\\)`, 'm');
    if (noArgCall.test(src)) return true;
  }
  return false;
}

// ── Cypress ──────────────────────────────────────────────────
async function scaffoldCypress(root, opts) {
  const { language, appUrl, testCases, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const isTs = language.toLowerCase() === 'typescript';
  const ext  = isTs ? 'ts' : 'js';
  const files = [];
  
  // LLM configuration for test generation - use locatorAppUrl if available, fallback to appUrl
  const llmConfig = { 
    framework: 'cypress', 
    language, 
    appUrl: locatorAppUrl || appUrl,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature,
  };
  const useLLM = llm.isConfigured();

  ensureDir(path.join(root, 'cypress/e2e'));
  ensureDir(path.join(root, 'cypress/support'));
  ensureDir(path.join(root, 'cypress/fixtures'));
  ensureDir(path.join(root, 'cypress/pages'));

  writeFile(root, 'cypress.config.js', cypressConfig(opts));
  files.push('cypress.config.js');

  writeFile(root, 'package.json', cypressPackageJson(opts));
  files.push('package.json');

  if (isTs) {
    writeFile(root, 'tsconfig.json', tsconfigJson());
    files.push('tsconfig.json');
  }

  // Generate test files from test cases (with LLM if available)
  // Skip regular test scripts when BDD is enabled — BDD feature files replace them
  if (!opts.bddEnabled) {
    // For Framework mode (no test cases), create sample test files instead
    if (testCases && testCases.trim()) {
      const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
      
      for (let i = 0; i < tcs.length; i++) {
        const tc = tcs[i];
        const tcId = tc.id || `TC-${String(i + 1).padStart(3, '0')}`;
        const filename = `cypress/e2e/${slugify(tcId)}.cy.${ext}`;
        
        let testCode;
        if (useLLM) {
          console.log(`[scaffoldCypress] Generating test script with LLM for: ${tc.title}`);
          try {
            testCode = await llm.generateTestScript(tc, llmConfig);
          } catch (err) {
            console.warn(`[scaffoldCypress] LLM failed for ${tc.title}, using template:`, err.message);
            testCode = cypressTestTemplate(tc, appUrl, isTs);
          }
        } else {
          testCode = cypressTestTemplate(tc, appUrl, isTs);
        }
        
        writeFile(root, filename, testCode);
        files.push(filename);
      }
    } else {
      // Framework mode - create sample test file
      console.log('[scaffoldCypress] Framework mode - creating sample test file');
      writeFile(root, `cypress/e2e/sample.cy.${ext}`, sampleCypressTest(appUrl, isTs));
      files.push(`cypress/e2e/sample.cy.${ext}`);
    }
  } else {
    console.log('[scaffoldCypress] BDD enabled - skipping regular test scripts (will generate BDD feature files instead)');
  }

  writeFile(root, `cypress/support/commands.${ext}`, cypressCommands(isTs));
  files.push(`cypress/support/commands.${ext}`);

  writeFile(root, `cypress/support/e2e.${ext}`, `import './commands';\n`);
  files.push(`cypress/support/e2e.${ext}`);

  writeFile(root, '.gitignore', nodeGitignore());
  files.push('.gitignore');

  // ── Additional Capabilities (LLM-generated) ─────────────────
  if (opts.additionalTesting && useLLM) {
    console.log('[scaffoldCypress] Generating additional capability utilities with LLM...');
    try {
      ensureDir(path.join(root, 'cypress', 'support', 'utils'));
      const capabilityUtils = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const util of capabilityUtils) {
        const utilPath = `cypress/support/utils/${util.filename}`;
        writeFile(root, utilPath, util.content);
        files.push(utilPath);
        console.log(`[scaffoldCypress] Generated capability util: ${utilPath} - ${util.description}`);
      }
    } catch (err) {
      console.warn('[scaffoldCypress] Failed to generate capability utilities:', err.message);
    }
  }

  // ── BDD (Cucumber/Gherkin) Support ──────────────────────────
  if (opts.bddEnabled) {
    console.log('[scaffoldCypress] BDD enabled - generating Cucumber/Gherkin structure');
    const bddFiles = await scaffoldBDDStructure(root, opts, isTs, ext, llmConfig);
    files.push(...bddFiles);
  }

  return files;
}

// ── Selenium ─────────────────────────────────────────────────
// Dispatcher: routes to language-specific scaffolder
async function scaffoldSelenium(root, opts) {
  const lang = (opts.language || '').toLowerCase();
  if (lang === 'java')   return scaffoldSeleniumJava(root, opts);
  if (lang === 'c#')     return scaffoldSeleniumCSharp(root, opts);
  if (lang === 'python') return scaffoldSeleniumPython(root, opts);
  // JS / TS fallback
  return scaffoldSeleniumJS(root, opts);
}

// ── Selenium – JavaScript / TypeScript (original behaviour) ──
async function scaffoldSeleniumJS(root, opts) {
  const { language, appUrl, testCases, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const isTs = language.toLowerCase() === 'typescript';
  const ext  = isTs ? 'ts' : 'js';
  const files = [];
  const llmConfig = { framework: 'selenium', language, appUrl: locatorAppUrl || appUrl,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature };
  const useLLM = llm.isConfigured();

  ensureDir(path.join(root, 'tests'));
  ensureDir(path.join(root, 'pages'));
  ensureDir(path.join(root, 'utils'));
  ensureDir(path.join(root, 'drivers'));

  writeFile(root, 'package.json', seleniumPackageJson(opts));
  files.push('package.json');
  if (isTs) { writeFile(root, 'tsconfig.json', tsconfigJson()); files.push('tsconfig.json'); }

  if (!opts.bddEnabled) {
    if (testCases && testCases.trim()) {
      const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
      for (let i = 0; i < tcs.length; i++) {
        const tc = tcs[i];
        const tcId = tc.id || `TC-${String(i + 1).padStart(3, '0')}`;
        const filename = `tests/${slugify(tcId)}.test.${ext}`;
        let testCode;
        if (useLLM) {
          try { testCode = await llm.generateTestScript(tc, llmConfig); }
          catch (err) { testCode = seleniumTestTemplate(tc, appUrl, isTs); }
        } else { testCode = seleniumTestTemplate(tc, appUrl, isTs); }
        writeFile(root, filename, testCode); files.push(filename);
      }
    } else {
      writeFile(root, `tests/sample.test.${ext}`, sampleSeleniumTest(appUrl, isTs));
      files.push(`tests/sample.test.${ext}`);
    }
  } else {
    console.log('[scaffoldSeleniumJS] BDD enabled - skipping regular test scripts');
  }

  writeFile(root, `utils/driver.${ext}`, seleniumDriverUtil(isTs)); files.push(`utils/driver.${ext}`);
  writeFile(root, '.gitignore', nodeGitignore()); files.push('.gitignore');

  if (opts.additionalTesting && useLLM) {
    try {
      const caps = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const u of caps) { writeFile(root, `utils/${u.filename}`, u.content); files.push(`utils/${u.filename}`); }
    } catch (_) {}
  }
  if (opts.bddEnabled) { const b = await scaffoldBDDStructure(root, opts, isTs, ext, llmConfig); files.push(...b); }
  return files;
}

// ══════════════════════════════════════════════════════════════
// ── Selenium – Java (Maven + TestNG / Cucumber) ──────────────
// ══════════════════════════════════════════════════════════════
async function scaffoldSeleniumJava(root, opts) {
  const { appUrl, testCases, reports, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const url = locatorAppUrl || appUrl || 'https://example.com';
  const files = [];
  const useLLM = llm.isConfigured();
  const llmConfig = { framework: 'selenium', language: 'java', appUrl: url,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature };

  const useCucumber = opts.bddEnabled || (reports && reports.some(r => r.toLowerCase() === 'cucumber'));
  const pkg = 'com/automation';

  // ── Directory structure ──────────────────────────────────────
  const dirs = [
    `src/main/java/${pkg}/config`,
    `src/main/java/${pkg}/drivers`,
    `src/main/java/${pkg}/pages`,
    `src/main/java/${pkg}/utils`,
    `src/main/java/${pkg}/listeners`,
    `src/test/java/${pkg}/base`,
    `src/test/java/${pkg}/tests`,
    `src/test/resources`,
    'logs', 'reports', 'screenshots', 'test-data', 'docs',
  ];
  if (useCucumber) {
    dirs.push(`src/test/java/${pkg}/runners`, `src/test/java/${pkg}/stepdefinitions`,
              `src/test/java/${pkg}/hooks`, 'src/test/resources/features');
  }
  dirs.forEach(d => ensureDir(path.join(root, d)));

  // ── pom.xml ──────────────────────────────────────────────────
  writeFile(root, 'pom.xml', seleniumJavaPom(opts, useCucumber));
  files.push('pom.xml');

  // ── config.properties ────────────────────────────────────────
  writeFile(root, 'src/test/resources/config.properties', seleniumJavaConfig(url));
  files.push('src/test/resources/config.properties');

  // ── log4j2.xml ───────────────────────────────────────────────
  writeFile(root, 'src/test/resources/log4j2.xml', seleniumJavaLog4j2());
  files.push('src/test/resources/log4j2.xml');

  // ── ConfigReader.java ────────────────────────────────────────
  writeFile(root, `src/main/java/${pkg}/config/ConfigReader.java`, seleniumJavaConfigReader());
  files.push(`src/main/java/${pkg}/config/ConfigReader.java`);

  // ── DriverManager.java ───────────────────────────────────────
  writeFile(root, `src/main/java/${pkg}/drivers/DriverManager.java`, seleniumJavaDriverManager());
  files.push(`src/main/java/${pkg}/drivers/DriverManager.java`);

  // ── BasePage.java ────────────────────────────────────────────
  writeFile(root, `src/main/java/${pkg}/pages/BasePage.java`, seleniumJavaBasePage());
  files.push(`src/main/java/${pkg}/pages/BasePage.java`);

  // ── Utility classes ──────────────────────────────────────────
  writeFile(root, `src/main/java/${pkg}/utils/WaitHelper.java`, seleniumJavaWaitHelper());
  files.push(`src/main/java/${pkg}/utils/WaitHelper.java`);
  writeFile(root, `src/main/java/${pkg}/utils/ScreenshotHelper.java`, seleniumJavaScreenshotHelper());
  files.push(`src/main/java/${pkg}/utils/ScreenshotHelper.java`);
  writeFile(root, `src/main/java/${pkg}/utils/ElementHelper.java`, seleniumJavaElementHelper());
  files.push(`src/main/java/${pkg}/utils/ElementHelper.java`);
  writeFile(root, `src/main/java/${pkg}/utils/TestDataHelper.java`, seleniumJavaTestDataHelper());
  files.push(`src/main/java/${pkg}/utils/TestDataHelper.java`);

  // ── TestListener (Extent Reports integration) ────────────────
  writeFile(root, `src/main/java/${pkg}/listeners/TestListener.java`, seleniumJavaTestListener());
  files.push(`src/main/java/${pkg}/listeners/TestListener.java`);

  // ── BaseTest.java ────────────────────────────────────────────
  writeFile(root, `src/test/java/${pkg}/base/BaseTest.java`, seleniumJavaBaseTest(url));
  files.push(`src/test/java/${pkg}/base/BaseTest.java`);

  // ── Test files ───────────────────────────────────────────────
  if (testCases && testCases.trim()) {
    const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
    for (let i = 0; i < tcs.length; i++) {
      const tc = tcs[i];
      const tcId = tc.id || `TC_${String(i + 1).padStart(3, '0')}`;
      const className = `Test_${slugify(tcId).replace(/-/g, '_')}`;
      const filename = `src/test/java/${pkg}/tests/${className}.java`;
      let testCode;
      if (useLLM) {
        try { testCode = await llm.generateTestScript(tc, llmConfig); }
        catch (_) { testCode = seleniumJavaTestTemplate(tc, url, className); }
      } else { testCode = seleniumJavaTestTemplate(tc, url, className); }
      writeFile(root, filename, testCode); files.push(filename);
    }
  } else {
    writeFile(root, `src/test/java/${pkg}/tests/SampleTest.java`, seleniumJavaSampleTest(url));
    files.push(`src/test/java/${pkg}/tests/SampleTest.java`);
  }

  // ── Cucumber / BDD extras ────────────────────────────────────
  if (useCucumber) {
    writeFile(root, `src/test/java/${pkg}/runners/TestRunner.java`, seleniumJavaCucumberRunner());
    files.push(`src/test/java/${pkg}/runners/TestRunner.java`);
    writeFile(root, `src/test/java/${pkg}/hooks/Hooks.java`, seleniumJavaCucumberHooks());
    files.push(`src/test/java/${pkg}/hooks/Hooks.java`);
    writeFile(root, `src/test/java/${pkg}/stepdefinitions/CommonSteps.java`, seleniumJavaCommonSteps(url));
    files.push(`src/test/java/${pkg}/stepdefinitions/CommonSteps.java`);
    writeFile(root, 'src/test/resources/features/sample.feature', seleniumJavaFeatureFile(url));
    files.push('src/test/resources/features/sample.feature');
  }

  // ── testng.xml (if not cucumber-only) ────────────────────────
  if (!useCucumber) {
    writeFile(root, 'testng.xml', seleniumJavaTestNGXml(opts));
    files.push('testng.xml');
  }

  // ── Test data ────────────────────────────────────────────────
  writeFile(root, 'test-data/test-data.json', JSON.stringify({ users: [{ username: 'testuser', password: 'Test@123' }] }, null, 2));
  files.push('test-data/test-data.json');

  // ── Documentation ────────────────────────────────────────────
  writeFile(root, 'docs/FRAMEWORK_GUIDE.md', seleniumJavaFrameworkGuide(opts, useCucumber));
  files.push('docs/FRAMEWORK_GUIDE.md');
  writeFile(root, 'docs/FOLDER_STRUCTURE.md', seleniumJavaFolderStructure(useCucumber));
  files.push('docs/FOLDER_STRUCTURE.md');
  writeFile(root, 'docs/BEST_PRACTICES.md', seleniumJavaBestPractices());
  files.push('docs/BEST_PRACTICES.md');
  writeFile(root, 'docs/UTILS_REFERENCE.md', seleniumJavaUtilsReference());
  files.push('docs/UTILS_REFERENCE.md');

  // ── .gitignore ───────────────────────────────────────────────
  writeFile(root, '.gitignore', javaGitignore());
  files.push('.gitignore');

  // ── LLM capability utils ─────────────────────────────────────
  if (opts.additionalTesting && useLLM) {
    try {
      const caps = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const u of caps) { writeFile(root, `src/main/java/${pkg}/utils/${u.filename}`, u.content); files.push(`src/main/java/${pkg}/utils/${u.filename}`); }
    } catch (_) {}
  }

  console.log(`[scaffoldSeleniumJava] Generated ${files.length} files`);
  return files;
}

// ══════════════════════════════════════════════════════════════
// ── Selenium – C# (.NET + NUnit / SpecFlow) ──────────────────
// ══════════════════════════════════════════════════════════════
async function scaffoldSeleniumCSharp(root, opts) {
  const { appUrl, testCases, reports, locatorAppUrl, locatorUsername, locatorPassword, projectName } = opts;
  const url = locatorAppUrl || appUrl || 'https://example.com';
  const files = [];
  const useLLM = llm.isConfigured();
  const llmConfig = { framework: 'selenium', language: 'c#', appUrl: url,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature };

  const useSpecFlow = opts.bddEnabled || (reports && reports.some(r => r.toLowerCase() === 'specflow'));
  const safeProject = (projectName || 'SeleniumTests').replace(/[^a-zA-Z0-9]/g, '');

  // ── Directories ──────────────────────────────────────────────
  const dirs = ['Config', 'Drivers', 'Pages', 'Utils', 'Tests', 'Reports', 'Screenshots', 'TestData', 'docs'];
  if (useSpecFlow) dirs.push('Features', 'StepDefinitions', 'Hooks');
  dirs.forEach(d => ensureDir(path.join(root, d)));

  // ── .csproj ──────────────────────────────────────────────────
  writeFile(root, `${safeProject}.csproj`, seleniumCSharpCsproj(safeProject, useSpecFlow));
  files.push(`${safeProject}.csproj`);

  // ── appsettings.json ─────────────────────────────────────────
  writeFile(root, 'appsettings.json', seleniumCSharpAppSettings(url));
  files.push('appsettings.json');

  // ── ConfigReader.cs ──────────────────────────────────────────
  writeFile(root, 'Config/ConfigReader.cs', seleniumCSharpConfigReader(safeProject));
  files.push('Config/ConfigReader.cs');

  // ── DriverManager.cs ─────────────────────────────────────────
  writeFile(root, 'Drivers/DriverManager.cs', seleniumCSharpDriverManager(safeProject));
  files.push('Drivers/DriverManager.cs');

  // ── BasePage.cs ──────────────────────────────────────────────
  writeFile(root, 'Pages/BasePage.cs', seleniumCSharpBasePage(safeProject));
  files.push('Pages/BasePage.cs');

  // ── Utils ────────────────────────────────────────────────────
  writeFile(root, 'Utils/WaitHelper.cs', seleniumCSharpWaitHelper(safeProject));
  files.push('Utils/WaitHelper.cs');
  writeFile(root, 'Utils/ScreenshotHelper.cs', seleniumCSharpScreenshotHelper(safeProject));
  files.push('Utils/ScreenshotHelper.cs');
  writeFile(root, 'Utils/ElementHelper.cs', seleniumCSharpElementHelper(safeProject));
  files.push('Utils/ElementHelper.cs');

  // ── BaseTest.cs ──────────────────────────────────────────────
  writeFile(root, 'Tests/BaseTest.cs', seleniumCSharpBaseTest(safeProject, url));
  files.push('Tests/BaseTest.cs');

  // ── Test files ───────────────────────────────────────────────
  if (testCases && testCases.trim()) {
    const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
    for (let i = 0; i < tcs.length; i++) {
      const tc = tcs[i];
      const tcId = tc.id || `TC_${String(i + 1).padStart(3, '0')}`;
      const className = `Test_${slugify(tcId).replace(/-/g, '_')}`;
      const filename = `Tests/${className}.cs`;
      let testCode;
      if (useLLM) {
        try { testCode = await llm.generateTestScript(tc, llmConfig); }
        catch (_) { testCode = seleniumCSharpTestTemplate(tc, url, className, safeProject); }
      } else { testCode = seleniumCSharpTestTemplate(tc, url, className, safeProject); }
      writeFile(root, filename, testCode); files.push(filename);
    }
  } else {
    writeFile(root, 'Tests/SampleTests.cs', seleniumCSharpSampleTest(safeProject, url));
    files.push('Tests/SampleTests.cs');
  }

  // ── SpecFlow / BDD ───────────────────────────────────────────
  if (useSpecFlow) {
    writeFile(root, 'Features/Sample.feature', seleniumCSharpFeatureFile(url));
    files.push('Features/Sample.feature');
    writeFile(root, 'StepDefinitions/CommonSteps.cs', seleniumCSharpCommonSteps(safeProject, url));
    files.push('StepDefinitions/CommonSteps.cs');
    writeFile(root, 'Hooks/ScenarioHooks.cs', seleniumCSharpHooks(safeProject));
    files.push('Hooks/ScenarioHooks.cs');
  }

  // ── TestDataHelper.cs ────────────────────────────────────────
  writeFile(root, 'Utils/TestDataHelper.cs', seleniumCSharpTestDataHelper(safeProject));
  files.push('Utils/TestDataHelper.cs');

  // ── Test data ────────────────────────────────────────────────
  writeFile(root, 'TestData/test-data.json', JSON.stringify({ users: [{ username: 'testuser', password: 'Test@123' }] }, null, 2));
  files.push('TestData/test-data.json');

  // ── Documentation ────────────────────────────────────────────
  writeFile(root, 'docs/FRAMEWORK_GUIDE.md', seleniumCSharpFrameworkGuide(opts, useSpecFlow));
  files.push('docs/FRAMEWORK_GUIDE.md');
  writeFile(root, 'docs/FOLDER_STRUCTURE.md', seleniumCSharpFolderStructure(useSpecFlow));
  files.push('docs/FOLDER_STRUCTURE.md');
  writeFile(root, 'docs/UTILS_REFERENCE.md', seleniumCSharpUtilsReference());
  files.push('docs/UTILS_REFERENCE.md');
  writeFile(root, 'docs/BEST_PRACTICES.md', seleniumCSharpBestPractices());
  files.push('docs/BEST_PRACTICES.md');

  // ── .gitignore ───────────────────────────────────────────────
  writeFile(root, '.gitignore', csharpGitignore());
  files.push('.gitignore');

  // ── LLM capability utils ─────────────────────────────────────
  if (opts.additionalTesting && useLLM) {
    try {
      const caps = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const u of caps) { writeFile(root, `Utils/${u.filename}`, u.content); files.push(`Utils/${u.filename}`); }
    } catch (_) {}
  }

  console.log(`[scaffoldSeleniumCSharp] Generated ${files.length} files`);
  return files;
}

// ══════════════════════════════════════════════════════════════
// ── Selenium – Python (pytest) ───────────────────────────────
// ══════════════════════════════════════════════════════════════
async function scaffoldSeleniumPython(root, opts) {
  const { appUrl, testCases, reports, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const url = locatorAppUrl || appUrl || 'https://example.com';
  const files = [];
  const useLLM = llm.isConfigured();
  const llmConfig = { framework: 'selenium', language: 'python', appUrl: url,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature };

  const useBehave = opts.bddEnabled || (reports && reports.some(r => r.toLowerCase() === 'cucumber'));

  // ── Directories ──────────────────────────────────────────────
  const dirs = ['config', 'drivers', 'pages', 'utils', 'tests', 'reports', 'screenshots', 'logs', 'test_data', 'docs'];
  if (useBehave) dirs.push('features', 'features/steps', 'features/environment');
  dirs.forEach(d => ensureDir(path.join(root, d)));

  // ── requirements.txt ─────────────────────────────────────────
  writeFile(root, 'requirements.txt', seleniumPythonRequirements(opts, useBehave));
  files.push('requirements.txt');

  // ── pytest.ini ───────────────────────────────────────────────
  writeFile(root, 'pytest.ini', seleniumPythonPytestIni());
  files.push('pytest.ini');

  // ── config ───────────────────────────────────────────────────
  writeFile(root, 'config/config.yaml', seleniumPythonConfigYaml(url));
  files.push('config/config.yaml');
  writeFile(root, 'config/config_reader.py', seleniumPythonConfigReader());
  files.push('config/config_reader.py');
  writeFile(root, 'config/__init__.py', ''); files.push('config/__init__.py');

  // ── Driver manager ───────────────────────────────────────────
  writeFile(root, 'drivers/driver_manager.py', seleniumPythonDriverManager());
  files.push('drivers/driver_manager.py');
  writeFile(root, 'drivers/__init__.py', ''); files.push('drivers/__init__.py');

  // ── Pages ────────────────────────────────────────────────────
  writeFile(root, 'pages/base_page.py', seleniumPythonBasePage());
  files.push('pages/base_page.py');
  writeFile(root, 'pages/__init__.py', ''); files.push('pages/__init__.py');

  // ── Utils ────────────────────────────────────────────────────
  writeFile(root, 'utils/wait_helper.py', seleniumPythonWaitHelper());
  files.push('utils/wait_helper.py');
  writeFile(root, 'utils/screenshot_helper.py', seleniumPythonScreenshotHelper());
  files.push('utils/screenshot_helper.py');
  writeFile(root, 'utils/element_helper.py', seleniumPythonElementHelper());
  files.push('utils/element_helper.py');
  writeFile(root, 'utils/logger_helper.py', seleniumPythonLoggerHelper());
  files.push('utils/logger_helper.py');
  writeFile(root, 'utils/__init__.py', ''); files.push('utils/__init__.py');

  // ── conftest.py (pytest fixtures) ────────────────────────────
  writeFile(root, 'tests/conftest.py', seleniumPythonConftest(url));
  files.push('tests/conftest.py');
  writeFile(root, 'tests/__init__.py', ''); files.push('tests/__init__.py');

  // ── Test files ───────────────────────────────────────────────
  if (testCases && testCases.trim()) {
    const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
    for (let i = 0; i < tcs.length; i++) {
      const tc = tcs[i];
      const tcId = tc.id || `TC_${String(i + 1).padStart(3, '0')}`;
      const filename = `tests/test_${slugify(tcId).replace(/-/g, '_')}.py`;
      let testCode;
      if (useLLM) {
        try { testCode = await llm.generateTestScript(tc, llmConfig); }
        catch (_) { testCode = seleniumPythonTestTemplate(tc, url); }
      } else { testCode = seleniumPythonTestTemplate(tc, url); }
      writeFile(root, filename, testCode); files.push(filename);
    }
  } else {
    writeFile(root, 'tests/test_sample.py', seleniumPythonSampleTest(url));
    files.push('tests/test_sample.py');
  }

  // ── Behave / BDD ─────────────────────────────────────────────
  if (useBehave) {
    writeFile(root, 'features/sample.feature', seleniumPythonFeatureFile(url));
    files.push('features/sample.feature');
    writeFile(root, 'features/steps/common_steps.py', seleniumPythonCommonSteps(url));
    files.push('features/steps/common_steps.py');
    writeFile(root, 'features/environment/hooks.py', seleniumPythonBehaveHooks());
    files.push('features/environment/hooks.py');
  }

  // ── Test data ────────────────────────────────────────────────
  writeFile(root, 'test_data/test_data.json', JSON.stringify({ users: [{ username: 'testuser', password: 'Test@123' }] }, null, 2));
  files.push('test_data/test_data.json');

  // ── Documentation ────────────────────────────────────────────
  writeFile(root, 'docs/FRAMEWORK_GUIDE.md', seleniumPythonFrameworkGuide(opts, useBehave));
  files.push('docs/FRAMEWORK_GUIDE.md');
  writeFile(root, 'docs/FOLDER_STRUCTURE.md', seleniumPythonFolderStructure(useBehave));
  files.push('docs/FOLDER_STRUCTURE.md');
  writeFile(root, 'docs/UTILS_REFERENCE.md', seleniumPythonUtilsReference());
  files.push('docs/UTILS_REFERENCE.md');
  writeFile(root, 'docs/BEST_PRACTICES.md', seleniumPythonBestPractices());
  files.push('docs/BEST_PRACTICES.md');

  // ── .gitignore ───────────────────────────────────────────────
  writeFile(root, '.gitignore', pythonGitignore());
  files.push('.gitignore');

  // ── LLM capability utils ─────────────────────────────────────
  if (opts.additionalTesting && useLLM) {
    try {
      const caps = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const u of caps) { writeFile(root, `utils/${u.filename}`, u.content); files.push(`utils/${u.filename}`); }
    } catch (_) {}
  }

  console.log(`[scaffoldSeleniumPython] Generated ${files.length} files`);
  return files;
}

// ── WebdriverIO ──────────────────────────────────────────────
async function scaffoldWebdriverIO(root, opts) {
  const { language, appUrl, testCases, locatorAppUrl, locatorUsername, locatorPassword } = opts;
  const isTs = language.toLowerCase() === 'typescript';
  const ext  = isTs ? 'ts' : 'js';
  const files = [];
  
  // LLM configuration for test generation - use locatorAppUrl if available, fallback to appUrl
  const llmConfig = { 
    framework: 'webdriverio', 
    language, 
    appUrl: locatorAppUrl || appUrl,
    credentials: resolveConfiguredCredentials(opts),
    temperature: opts.llmTemperature,
  };
  const useLLM = llm.isConfigured();

  ensureDir(path.join(root, 'test/specs'));
  ensureDir(path.join(root, 'test/pageobjects'));
  ensureDir(path.join(root, 'test/data'));

  writeFile(root, 'wdio.conf.js', wdioConfig(opts));
  files.push('wdio.conf.js');

  writeFile(root, 'package.json', wdioPackageJson(opts));
  files.push('package.json');

  if (isTs) {
    writeFile(root, 'tsconfig.json', tsconfigJson());
    files.push('tsconfig.json');
  }

  // Generate test files from test cases (with LLM if available)
  // For Framework mode (no test cases), create sample test files instead
  if (testCases && testCases.trim()) {
    const tcs = useLLM ? await llm.parseTestCases(testCases) : parseTestCases(testCases);
    
    for (let i = 0; i < tcs.length; i++) {
      const tc = tcs[i];
      const tcId = tc.id || `TC-${String(i + 1).padStart(3, '0')}`;
      const filename = `test/specs/${slugify(tcId)}.e2e.${ext}`;
      
      let testCode;
      if (useLLM) {
        console.log(`[scaffoldWebdriverIO] Generating test script with LLM for: ${tc.title}`);
        try {
          testCode = await llm.generateTestScript(tc, llmConfig);
        } catch (err) {
          console.warn(`[scaffoldWebdriverIO] LLM failed for ${tc.title}, using template:`, err.message);
          testCode = wdioTestTemplate(tc, appUrl, isTs);
        }
      } else {
        testCode = wdioTestTemplate(tc, appUrl, isTs);
      }
      
      writeFile(root, filename, testCode);
      files.push(filename);
    }
  } else {
    // Framework mode - create sample test file
    console.log('[scaffoldWebdriverIO] Framework mode - creating sample test file');
    writeFile(root, `test/specs/sample.e2e.${ext}`, sampleWdioTest(appUrl, isTs));
    files.push(`test/specs/sample.e2e.${ext}`);
  }

  writeFile(root, `test/pageobjects/Page.${ext}`, wdioPageBase(isTs));
  files.push(`test/pageobjects/Page.${ext}`);

  writeFile(root, '.gitignore', nodeGitignore());
  files.push('.gitignore');

  // ── Additional Capabilities (LLM-generated) ─────────────────
  if (opts.additionalTesting && useLLM) {
    console.log('[scaffoldWebdriverIO] Generating additional capability utilities with LLM...');
    try {
      ensureDir(path.join(root, 'test', 'utils'));
      const capabilityUtils = await llm.generateCapabilityUtils(opts.additionalTesting, llmConfig);
      for (const util of capabilityUtils) {
        const utilPath = `test/utils/${util.filename}`;
        writeFile(root, utilPath, util.content);
        files.push(utilPath);
        console.log(`[scaffoldWebdriverIO] Generated capability util: ${utilPath} - ${util.description}`);
      }
    } catch (err) {
      console.warn('[scaffoldWebdriverIO] Failed to generate capability utilities:', err.message);
    }
  }

  // ── BDD (Cucumber/Gherkin) Support ──────────────────────────
  if (opts.bddEnabled) {
    console.log('[scaffoldWebdriverIO] BDD enabled - generating Cucumber/Gherkin structure');
    const bddFiles = await scaffoldBDDStructure(root, opts, isTs, ext, llmConfig);
    files.push(...bddFiles);
  }

  return files;
}

// ── BDD (Cucumber/Gherkin) Structure ─────────────────────────
async function scaffoldBDDStructure(root, opts, isTs, ext, llmConfig, pageObjectIndex, dslArray) {
  const files = [];
  const useLLM = llm.isConfigured();
  const testCases = opts.testCases;
  
  // Create BDD directories
  ensureDir(path.join(root, 'features'));
  ensureDir(path.join(root, 'features', 'step-definitions'));
  ensureDir(path.join(root, 'features', 'support'));
  
  // Generate feature files from test cases using LLM, or fall back to sample template
  if (testCases && testCases.trim() && useLLM) {
    console.log('[scaffoldBDDStructure] LLM enabled - generating real feature files from test cases');
    const tcs = await llm.parseTestCases(testCases);

    // Group test cases by functional area to avoid ambiguous step definitions.
    let groups = null;
    try {
      groups = await llm.groupTestCasesByFeature(tcs);
    } catch (err) {
      console.warn('[scaffoldBDDStructure] groupTestCasesByFeature failed:', err.message);
    }
    if (!Array.isArray(groups) || groups.length === 0) {
      // Fallback: one feature per test case (legacy)
      console.log('[scaffoldBDDStructure] Falling back to one feature per test case');
      groups = tcs.map((tc) => ({
        featureName: tc.title,
        slug: slugify(tc.id || tc.title),
        description: tc.title,
        testCaseIds: [tc.id || tc.title],
      }));
    } else {
      console.log('[scaffoldBDDStructure] Grouped ' + tcs.length + ' test case(s) into ' + groups.length + ' feature(s):',
        groups.map((g) => g.featureName + ' (' + (g.testCaseIds || []).length + ')').join(', '));
    }

    // Build lookup maps for test cases
    const tcById = new Map();
    for (const tc of tcs) {
      if (tc.id) tcById.set(String(tc.id).toLowerCase(), tc);
      if (tc.title) tcById.set(slugify(tc.title), tc);
    }

    // ── Generate common.steps file with shared/generic step definitions ──
    // This prevents "Ambiguous step" errors by defining common steps (navigation,
    // login, etc.) in one place. Per-feature step files MUST NOT redefine these.
    const commonStepPatterns = [
      'the user navigates to {string}',
      'I navigate to {string}',
      'I am on the {string} page',
      'I am on the application home page',
      'I click the {string} button',
      'I click on {string}',
      'I enter {string} in the {string} field',
      'I wait for {int} seconds',
      'I should see {string}',
      'I should see the {string} element',
    ];
    const commonStepsFile = generateCommonStepsFile(isTs, opts.appUrl || opts.locatorAppUrl, commonStepPatterns, pageObjectIndex);
    writeFile(root, `features/step-definitions/common.steps.${ext}`, commonStepsFile);
    files.push(`features/step-definitions/common.steps.${ext}`);

    for (const group of groups) {
      const slug = (group.slug && slugify(group.slug)) || slugify(group.featureName || 'feature');
      const memberIds = Array.isArray(group.testCaseIds) ? group.testCaseIds : [];
      const members = memberIds
        .map((id) => tcById.get(String(id).toLowerCase()) || tcById.get(slugify(String(id))))
        .filter(Boolean);
      if (members.length === 0) continue;

      const featureFilename = `features/${slug}.feature`;
      const stepsFilename = `features/step-definitions/${slug}.steps.${ext}`;

      // Generate ONE feature file containing all scenarios in the group.
      let featureContent;
      try {
        console.log(`[scaffoldBDDStructure] Generating feature file for group: ${group.featureName} (${members.length} scenarios)`);
        if (members.length > 1) {
          featureContent = await llm.generateFeatureFileMulti(group.featureName, group.description, members, llmConfig || { framework: opts.framework, language: isTs ? 'typescript' : 'javascript', appUrl: opts.appUrl || opts.locatorAppUrl, temperature: opts.llmTemperature });
        } else {
          featureContent = await llm.generateFeatureFile(members[0], llmConfig || { framework: opts.framework, language: isTs ? 'typescript' : 'javascript', appUrl: opts.appUrl || opts.locatorAppUrl, temperature: opts.llmTemperature });
        }
        featureContent = sanitizeFeatureContent(featureContent);
        writeFile(root, featureFilename, featureContent);
        files.push(featureFilename);
      } catch (err) {
        console.warn(`[scaffoldBDDStructure] LLM feature generation failed for ${group.featureName}, using test-case-based fallback:`, err.message);
        writeFile(root, featureFilename, bddFeatureFromTestCase(members[0], opts));
        files.push(featureFilename);
        featureContent = null;
      }

      // Generate ONE step-definitions file for the entire group.
      if (featureContent) {
        try {
          console.log(`[scaffoldBDDStructure] Generating step definitions for group: ${group.featureName}`);
          const dslMatches = Array.isArray(dslArray)
            ? dslArray
                .filter((d) => {
                  const dslTitleSlug = slugify(d.testCaseName || d.testCaseId || '');
                  return members.some((m) => slugify(m.title) === dslTitleSlug);
                })
                .map((d) => annotateDSLWithPageObjects(d, pageObjectIndex || []))
            : [];
          const dslPrimary = dslMatches[0] || null;
          const stepCode = await llm.generateStepDefinitions(
            featureContent,
            llmConfig || { framework: opts.framework, language: isTs ? 'typescript' : 'javascript', appUrl: opts.appUrl || opts.locatorAppUrl, temperature: opts.llmTemperature },
            { pageObjects: pageObjectIndex, dslTestCase: dslPrimary, dslTestCases: dslMatches, commonStepPatterns }
          );
          writeFile(root, stepsFilename, sanitizeStepDefinitions(stepCode, isTs));
          files.push(stepsFilename);
        } catch (err) {
          console.warn(`[scaffoldBDDStructure] LLM step generation failed for ${group.featureName}, using template:`, err.message);
          writeFile(root, stepsFilename, bddStepDefinitionsTemplate(isTs, opts.appUrl || opts.locatorAppUrl, pageObjectIndex));
          files.push(stepsFilename);
        }
      } else {
        writeFile(root, stepsFilename, bddStepDefinitionsTemplate(isTs, opts.appUrl || opts.locatorAppUrl, pageObjectIndex));
        files.push(stepsFilename);
      }
    }
  } else {
    // No test cases or no LLM — generate feature from test case text if available
    console.log(`[scaffoldBDDStructure] No LLM or test cases empty (testCases length=${testCases ? testCases.length : 0}, useLLM=${useLLM}) — using template`);
    const featureContent = testCases && testCases.trim()
      ? bddFeatureFromText(opts, testCases)
      : bddFeatureTemplate(opts);
    writeFile(root, 'features/sample.feature', featureContent);
    files.push('features/sample.feature');
    
    writeFile(root, `features/step-definitions/common.steps.${ext}`, bddStepDefinitionsTemplate(isTs, opts.appUrl || opts.locatorAppUrl, pageObjectIndex));
    files.push(`features/step-definitions/common.steps.${ext}`);
  }
  
  // World/Support file (always generated from template)
  writeFile(root, `features/support/world.${ext}`, bddWorldTemplate(isTs));
  files.push(`features/support/world.${ext}`);
  
  // Cucumber configuration
  writeFile(root, 'cucumber.js', bddCucumberConfigTemplate(isTs));
  files.push('cucumber.js');
  
  // BDD documentation
  writeFile(root, 'docs/BDD_GUIDE.md', bddGuideDocTemplate(opts));
  files.push('docs/BDD_GUIDE.md');
  
  console.log(`[scaffoldBDDStructure] Created BDD/Cucumber structure with ${files.length} files` + (useLLM && testCases ? ' (LLM-generated from test cases)' : ' (sample templates)'));

  // Belt-and-suspenders sweep — ensure every emitted step file has its
  // cucumber-hook imports in order. Catches any path above that bypassed
  // sanitizeStepDefinitions (e.g. template fallback, future code paths).
  try {
    sanitizeStepDefinitionsTree(root);
  } catch (err) {
    console.warn('[scaffoldBDDStructure] step-definition sweep failed:', err.message);
  }

  // Cross-file dedupe so Cucumber doesn't fail every scenario with the
  // "Multiple step definitions match" / ambiguous error. The LLM is
  // instructed not to redefine common patterns, but it still does — this
  // is the deterministic guard.
  try {
    const { changedFiles } = dedupeStepDefinitionsTree(root);
    if (changedFiles.length > 0) {
      console.log(`[scaffoldBDDStructure] step-definition dedupe rewrote ${changedFiles.length} file(s)`);
    }
  } catch (err) {
    console.warn('[scaffoldBDDStructure] step-definition dedupe failed:', err.message);
  }

  // Auto-quote raw parameter values in .feature files so cucumber's
  // `{string}` expression actually matches (e.g. wrap ACCT-TEST-00001 in
  // quotes when it appears after `enters username`). Idempotent.
  try {
    const { changedFiles, totalEdits } = quoteUnquotedStepParametersTree(root);
    if (changedFiles.length > 0) {
      console.log(`[scaffoldBDDStructure] auto-quoted ${totalEdits} step parameter(s) across ${changedFiles.length} feature file(s)`);
    }
  } catch (err) {
    console.warn('[scaffoldBDDStructure] step-parameter auto-quote failed:', err.message);
  }

  // Repair stale page-object caches in generated step files so each
  // scenario re-binds the POM to its own fresh `this.page`. Without this
  // every scenario after the first fails with "Target page, context or
  // browser has been closed".
  try {
    const { changedFiles, totalEdits } = unstickPageObjectCachesTree(root);
    if (changedFiles.length > 0) {
      console.log(`[scaffoldBDDStructure] unstuck ${totalEdits} page-object cache(s) across ${changedFiles.length} step file(s)`);
    }
  } catch (err) {
    console.warn('[scaffoldBDDStructure] page-object cache unstick failed:', err.message);
  }

  return files;
}

// ── BDD Template Functions ───────────────────────────────────

/**
 * Generate a .feature file directly from a parsed test case object (no LLM needed)
 */
function bddFeatureFromTestCase(tc, opts) {
  const appUrl = opts.appUrl || opts.locatorAppUrl || 'https://example.com';
  const title = tc.title || 'Untitled Test Case';
  const steps = (tc.steps && tc.steps.length > 0) ? tc.steps : ['Navigate to the application', 'Verify the page loads correctly'];
  const expected = tc.expected || 'The test completes successfully';

  let gherkin = `Feature: ${title}\n`;
  gherkin += `  As a user of the application\n`;
  gherkin += `  I want to ${title.toLowerCase()}\n`;
  gherkin += `  So that I can verify the expected behavior\n\n`;
  gherkin += `  Background:\n`;
  gherkin += `    Given I am on the application "${appUrl}"\n\n`;
  gherkin += `  @regression\n`;
  gherkin += `  Scenario: ${title}\n`;
  for (let i = 0; i < steps.length; i++) {
    const keyword = i === 0 ? 'Given' : (steps[i].toLowerCase().startsWith('verify') || steps[i].toLowerCase().startsWith('then') || steps[i].toLowerCase().startsWith('expect') ? 'Then' : 'When');
    const stepText = steps[i].replace(/^(given|when|then|and|but)\s+/i, '');
    gherkin += `    ${keyword} ${stepText}\n`;
  }
  gherkin += `    Then ${expected}\n`;
  return gherkin;
}

/**
 * Generate a .feature file from raw test case text (fallback when LLM not available)
 */
function bddFeatureFromText(opts, testCasesText) {
  const appUrl = opts.appUrl || opts.locatorAppUrl || 'https://example.com';
  const appName = opts.appName || 'Application';
  // Parse using simple line-based parsing (same logic as llm.js simpleParseTestCases)
  const lines = testCasesText.split('\n').map(l => l.trim()).filter(Boolean);
  const tcs = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const idMatch = line.match(/^\[ID:([^\]]+)\]\s*/);
    const cleanLine = idMatch ? line.slice(idMatch[0].length) : line;
    const m = cleanLine.match(/^(TC\d+):?\s*(.+?)(?:\s*\|\s*Steps?:\s*(.+?))?(?:\s*\|\s*Expected:\s*(.+))?$/i);
    if (m) {
      tcs.push({ title: m[2].trim(), steps: m[3] ? m[3].split(/[;,]/).map(s => s.trim()) : [], expected: m[4] || '' });
    } else {
      tcs.push({ title: cleanLine, steps: [], expected: '' });
    }
  }

  let gherkin = `Feature: ${appName} Tests\n`;
  gherkin += `  As a user of ${appName}\n`;
  gherkin += `  I want to verify the application functionality\n\n`;
  gherkin += `  Background:\n`;
  gherkin += `    Given I am on the application "${appUrl}"\n\n`;

  for (const tc of tcs) {
    gherkin += `  @regression\n`;
    gherkin += `  Scenario: ${tc.title}\n`;
    const steps = (tc.steps && tc.steps.length > 0) ? tc.steps : ['Navigate to the application'];
    for (let i = 0; i < steps.length; i++) {
      const keyword = i === 0 ? 'Given' : 'When';
      gherkin += `    ${keyword} ${steps[i]}\n`;
    }
    gherkin += `    Then ${tc.expected || 'the expected result is verified'}\n\n`;
  }

  return gherkin;
}

function bddFeatureTemplate(opts) {
  const appUrl = opts.appUrl || opts.locatorAppUrl || 'https://example.com';
  return `# Sample Feature File
# This file demonstrates BDD/Gherkin syntax with Playwright

Feature: Sample Application Tests
  As a user of the application
  I want to verify core functionality
  So that I can ensure the application works correctly

  Background:
    Given I am on the application home page

  @smoke @critical
  Scenario: Verify home page loads successfully
    Then I should see the page title
    And the page should be fully loaded

  @regression
  Scenario: User can navigate to different sections
    When I click on the navigation menu
    Then I should see the navigation options
    When I select a menu option
    Then I should be redirected to the correct page

  @data-driven
  Scenario Outline: Validate form inputs
    Given I am on the form page
    When I enter "<input_value>" in the "<field_name>" field
    Then I should see "<expected_result>"

    Examples:
      | field_name | input_value    | expected_result     |
      | username   | testuser       | Valid input         |
      | email      | test@test.com  | Valid email format  |
      | phone      | 1234567890     | Valid phone number  |

  @api
  Scenario: Verify API response
    When I send a GET request to the API endpoint
    Then the response status should be 200
    And the response should contain valid data
`;
}

/**
 * Generate a common.steps file that defines shared/generic step definitions.
 * These steps handle navigation, basic interactions, and generic assertions
 * so that per-feature step files do NOT redefine them (avoiding Cucumber
 * "Ambiguous step" errors).
 */
function generateCommonStepsFile(isTs, appUrl, patterns, pageObjectIndex) {
  const langLabel = isTs ? 'TypeScript' : 'JavaScript';
  const baseUrl = appUrl || 'https://example.com';

  // If Page Objects available, use the first one for navigation
  const hasPOM = Array.isArray(pageObjectIndex) && pageObjectIndex.length > 0;
  const firstPO = hasPOM ? pageObjectIndex[0] : null;

  const importLine = isTs
    ? "import { Given, When, Then } from '@cucumber/cucumber';\nimport { expect } from '@playwright/test';"
    : "const { Given, When, Then } = require('@cucumber/cucumber');\nconst { expect } = require('@playwright/test');";

 const pomImport = hasPOM && firstPO
    ? (isTs
      ? `\nimport { ${firstPO.className} } from '../../pages/${firstPO.file.replace(/\.(ts|js)$/, '')}';`
      : `\nconst { ${firstPO.className} } = require('../../pages/${firstPO.file.replace(/\.(ts|js)$/, '')}');`)
    : '';

  const pomVarDecl = hasPOM && firstPO
    ? `\nlet ${firstPO.className.charAt(0).toLowerCase() + firstPO.className.slice(1)}${isTs ? ': ' + firstPO.className + ' | null' : ''} = null;\n`
    : '';

  const navBody = hasPOM && firstPO
    ? `  const varName = ${firstPO.className.charAt(0).toLowerCase() + firstPO.className.slice(1)} || (${firstPO.className.charAt(0).toLowerCase() + firstPO.className.slice(1)} = new ${firstPO.className}(this.page));
  await varName.goto();`
    : `  await this.page.goto(url);
  await this.page.waitForLoadState('networkidle');`;

  return `${importLine}${pomImport}
${pomVarDecl}
// ─── Common/Shared Step Definitions ──────────────────────────────────
// These generic steps are defined ONCE here. Per-feature step files
// MUST NOT redefine these patterns — doing so causes "Ambiguous step" errors.

Given('the user navigates to {string}', async function${isTs ? '(this: any, url: string)' : '(url)'} {
${navBody}
});

Given('I navigate to {string}', async function${isTs ? '(this: any, url: string)' : '(url)'} {
  await this.page.goto(url);
  await this.page.waitForLoadState('networkidle');
});

Given('I am on the {string} page', async function${isTs ? '(this: any, pageName: string)' : '(pageName)'} {
  const baseUrl = process.env.BASE_URL || '${baseUrl}';
  const path = pageName.toLowerCase().replace(/\\s+/g, '-');
  await this.page.goto(\`\${baseUrl}/\${path}\`);
  await this.page.waitForLoadState('networkidle');
});

Given('I am on the application home page', async function${isTs ? '(this: any)' : '()'} {
  const baseUrl = process.env.BASE_URL || '${baseUrl}';
  await this.page.goto(baseUrl);
  await this.page.waitForLoadState('networkidle');
});

When('I click the {string} button', async function${isTs ? '(this: any, buttonName: string)' : '(buttonName)'} {
  await this.page.getByRole('button', { name: buttonName }).click();
});

When('I click on {string}', async function${isTs ? '(this: any, text: string)' : '(text)'} {
  await this.page.getByText(text).click();
});

When('I enter {string} in the {string} field', async function${isTs ? '(this: any, value: string, fieldName: string)' : '(value, fieldName)'} {
  await this.page.getByLabel(fieldName).fill(value);
});

// Generic "the user enters/types <value> in the <field> field" so feature
// authors don't have to mention every field name in a custom step. These
// MUST stay in the common file only — per-feature files must NOT redefine
// them (would cause ambiguity).
When('the user enters {string} in the {string} field', async function${isTs ? '(this: any, value: string, fieldName: string)' : '(value, fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.fill(value);
});

// Bare-field variant (e.g. ‘the user enters "x" in the Username field’)
When(/^(?:the user|I) (?:enters|types|inputs) "([^"]*)" in the (\\w[\\w ]*?) field$/, async function${isTs ? '(this: any, value: string, fieldName: string)' : '(value, fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.fill(value);
});

When('the user types {string} in the {string} field', async function${isTs ? '(this: any, value: string, fieldName: string)' : '(value, fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.fill(value);
});

When('the user leaves the {string} field empty', async function${isTs ? '(this: any, fieldName: string)' : '(fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.fill('');
});

// Bare-field variant (e.g. ‘the user leaves the Password field empty’)
When(/^(?:the user|I) leaves? the (\\w[\\w ]*?) field empty$/, async function${isTs ? '(this: any, fieldName: string)' : '(fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.fill('');
});

When('the user clicks the {string} button', async function${isTs ? '(this: any, name: string)' : '(name)'} {
  await this.page.getByRole('button', { name }).click();
});

// Bare-name click variants so feature authors don't need to quote field/button names.
// Matches: the user clicks the Login button / I click the Submit button /
//          the user clicks the Password field / I click on Login
When(/^(?:the user|I) clicks? (?:on )?the (\\w[\\w ]*?) button$/, async function${isTs ? '(this: any, name: string)' : '(name)'} {
  await this.page.getByRole('button', { name: new RegExp(name, 'i') }).click();
});

When(/^(?:the user|I) clicks? (?:on )?the (\\w[\\w ]*?) field$/, async function${isTs ? '(this: any, fieldName: string)' : '(fieldName)'} {
  const token = fieldName.toLowerCase().replace(/\s+/g, ' ').trim();
  const loc = this.page.locator('[name*="' + token + '" i], [id*="' + token.replace(/\s+/g, '') + '" i], input[placeholder*="' + token + '" i], textarea[placeholder*="' + token + '" i]');
  await loc.click();
});

When('the user clicks on {string}', async function${isTs ? '(this: any, text: string)' : '(text)'} {
  await this.page.getByText(text).click();
});

When('I wait for {int} seconds', async function${isTs ? '(this: any, seconds: number)' : '(seconds)'} {
  await this.page.waitForTimeout(seconds * 1000);
});

Then('I should see {string}', async function${isTs ? '(this: any, text: string)' : '(text)'} {
  await expect(this.page.getByText(text)).toBeVisible();
});

Then('I should see the {string} element', async function${isTs ? '(this: any, selector: string)' : '(selector)'} {
  await expect(this.page.locator(selector)).toBeVisible();
});
`;
}

function bddStepDefinitionsTemplate(isTs, appUrl, pageObjectIndex) {
  // When Page Objects are available, emit a step-def file that imports each
  // PO, instantiates it in Before, and routes generic Given/When/Then steps
  // through the PO action methods. This guarantees zero raw locators in the
  // step file — the Gherkin author can call `enter<X>`, `click<X>Button`,
  // `open<X>`, `expect<X>Visible` from the catalogue without touching the
  // DOM directly.
  if (Array.isArray(pageObjectIndex) && pageObjectIndex.length > 0) {
    return bddStepDefinitionsTemplateWithPOM(isTs, appUrl, pageObjectIndex);
  }
  const importStatement = isTs
    ? `import { Given, When, Then, Before, After } from '@cucumber/cucumber';
import { expect, Page, Browser, chromium } from '@playwright/test';
import { World } from '../support/world';`
    : `const { Given, When, Then, Before, After } = require('@cucumber/cucumber');
const { expect, chromium } = require('@playwright/test');`;

  const typeAnnotation = isTs ? ': World' : '';
  const baseUrlFallback = appUrl || 'https://example.com';
  const apiUrlFallback = appUrl ? `${appUrl.replace(/\/$/, '')}/api` : 'https://api.example.com';

  return `${importStatement}

// ─── Hooks ───────────────────────────────────────────────────

Before(async function(this${typeAnnotation}) {
  this.browser = await chromium.launch({ headless: true });
  this.context = await this.browser.newContext();
  this.page = await this.context.newPage();
});

After(async function(this${typeAnnotation}) {
  await this.page?.close();
  await this.context?.close();
  await this.browser?.close();
});

// ─── Given Steps ─────────────────────────────────────────────

Given('I am on the application home page', async function(this${typeAnnotation}) {
  const baseUrl = process.env.BASE_URL || '${baseUrlFallback}';
  await this.page.goto(baseUrl);
  await this.page.waitForLoadState('networkidle');
});

Given('I am on the form page', async function(this${typeAnnotation}) {
  const baseUrl = process.env.BASE_URL || '${baseUrlFallback}';
  await this.page.goto(\`\${baseUrl}/form\`);
});

// ─── When Steps ──────────────────────────────────────────────

When('I click on the navigation menu', async function(this${typeAnnotation}) {
  await this.page.click('[data-testid="nav-menu"], .nav-menu, #nav-menu');
});

When('I select a menu option', async function(this${typeAnnotation}) {
  await this.page.click('[data-testid="menu-option"]:first-child');
});

When('I enter {string} in the {string} field', async function(this${typeAnnotation}, value${isTs ? ': string' : ''}, fieldName${isTs ? ': string' : ''}) {
  const selector = \`[name="\${fieldName}"], [data-testid="\${fieldName}"], #\${fieldName}\`;
  await this.page.fill(selector, value);
});

When('I send a GET request to the API endpoint', async function(this${typeAnnotation}) {
  const apiUrl = process.env.API_URL || '${apiUrlFallback}';
  this.apiResponse = await this.page.request.get(\`\${apiUrl}/data\`);
});

// ─── Then Steps ──────────────────────────────────────────────

Then('I should see the page title', async function(this${typeAnnotation}) {
  const title = await this.page.title();
  expect(title).toBeTruthy();
});

Then('the page should be fully loaded', async function(this${typeAnnotation}) {
  await expect(this.page).toHaveURL(/.*/);
});

Then('I should see the navigation options', async function(this${typeAnnotation}) {
  const navOptions = this.page.locator('[data-testid="nav-options"], .nav-options');
  await expect(navOptions).toBeVisible();
});

Then('I should be redirected to the correct page', async function(this${typeAnnotation}) {
  await this.page.waitForLoadState('networkidle');
  const currentUrl = this.page.url();
  expect(currentUrl).not.toBe('');
});

Then('I should see {string}', async function(this${typeAnnotation}, expectedText${isTs ? ': string' : ''}) {
  const content = await this.page.textContent('body');
  expect(content).toContain(expectedText);
});

Then('the response status should be {int}', async function(this${typeAnnotation}, statusCode${isTs ? ': number' : ''}) {
  expect(this.apiResponse.status()).toBe(statusCode);
});

Then('the response should contain valid data', async function(this${typeAnnotation}) {
  const responseBody = await this.apiResponse.json();
  expect(responseBody).toBeTruthy();
});
`;
}

/**
 * Page-Object–aware step definitions template (Playwright + Cucumber).
 * Imports every Page Object generated by the DSL/MCP pipeline, instantiates
 * each one in a Before hook, and exposes generic Cucumber expressions that
 * dispatch to the correct PO action method by purpose name.
 */
function bddStepDefinitionsTemplateWithPOM(isTs, appUrl, pageObjectIndex) {
  const baseUrlFallback = appUrl || 'https://example.com';
  const tab = '  ';

  const imports = pageObjectIndex.map((po) =>
    isTs
      ? `import { ${po.className} } from '../../pages/${po.file.replace(/\.(ts|js)$/, '')}';`
      : `const { ${po.className} } = require('../../pages/${po.file.replace(/\.(ts|js)$/, '')}');`
  ).join('\n');

  // Build dispatch tables keyed by purpose (camelCase) so generic Gherkin
  // steps like `When I enter "x" in the "username" field` resolve to
  // `loginPage.enterUsername("x")` via the catalogue.
  const entries = [];
  for (const po of pageObjectIndex) {
    const varName = po.className.charAt(0).toLowerCase() + po.className.slice(1);
    for (const el of po.elements || []) {
      entries.push({ varName, className: po.className, ...el });
    }
  }

  const inputMap = entries.filter((e) => e.kind === 'input').map((e) =>
    `${tab}${tab}${JSON.stringify(stripSuffix(e.name, 'Input'))}: (v) => ${e.varName}.${e.actionMethod}(v)`
  ).join(',\n');
  const buttonMap = entries.filter((e) => e.kind === 'button').map((e) =>
    `${tab}${tab}${JSON.stringify(stripSuffix(e.name, 'Button'))}: () => ${e.varName}.${e.actionMethod}()`
  ).join(',\n');
  const linkMap = entries.filter((e) => e.kind === 'link').map((e) =>
    `${tab}${tab}${JSON.stringify(stripSuffix(e.name, 'Link'))}: () => ${e.varName}.${e.actionMethod}()`
  ).join(',\n');
  const headingMap = entries.filter((e) => e.kind === 'heading').map((e) =>
    `${tab}${tab}${JSON.stringify(stripSuffix(e.name, 'Heading'))}: () => ${e.varName}.${e.actionMethod}()`
  ).join(',\n');

  const instances = pageObjectIndex.map((po) => {
    const v = po.className.charAt(0).toLowerCase() + po.className.slice(1);
    return `${tab}let ${v}${isTs ? `: ${po.className}` : ''};`;
  }).join('\n');

  const instanceInit = pageObjectIndex.map((po) => {
    const v = po.className.charAt(0).toLowerCase() + po.className.slice(1);
    return `${tab}${tab}${v} = new ${po.className}(this.page);`;
  }).join('\n');

  const firstPo = pageObjectIndex[0];
  const firstPoVar = firstPo.className.charAt(0).toLowerCase() + firstPo.className.slice(1);

  const cucumberImport = isTs
    ? `import { Given, When, Then, Before, After } from '@cucumber/cucumber';`
    : `const { Given, When, Then, Before, After } = require('@cucumber/cucumber');`;
  const playwrightImport = isTs
    ? `import { expect, chromium } from '@playwright/test';`
    : `const { expect, chromium } = require('@playwright/test');`;

  return `${cucumberImport}
${playwrightImport}
${imports}

// Page Object instances — initialised in Before, reused by every step.
${instances}

// Action dispatch tables generated from the captured element catalogue. The
// keys are the camelCase purpose names (without the kind suffix), so
// Gherkin can use human-readable identifiers like "username" or "login".
const inputActions${isTs ? ': Record<string, (v: string) => Promise<void>>' : ''} = {
${inputMap || tab + tab + '// (no input elements captured)'}
};
const buttonActions${isTs ? ': Record<string, () => Promise<void>>' : ''} = {
${buttonMap || tab + tab + '// (no button elements captured)'}
};
const linkActions${isTs ? ': Record<string, () => Promise<void>>' : ''} = {
${linkMap || tab + tab + '// (no link elements captured)'}
};
const headingActions${isTs ? ': Record<string, () => Promise<void>>' : ''} = {
${headingMap || tab + tab + '// (no heading elements captured)'}
};

Before(async function () {
${tab}this.browser = await chromium.launch({ headless: true });
${tab}this.context = await this.browser.newContext();
${tab}this.page = await this.context.newPage();
${instanceInit}
});

After(async function () {
${tab}await this.page?.close();
${tab}await this.context?.close();
${tab}await this.browser?.close();
});

// ─── Generic Given ───────────────────────────────────────────

Given('I am on the application home page', async function () {
${tab}await ${firstPoVar}.goto();
});

Given('I am on the application {string}', async function (url${isTs ? ': string' : ''}) {
${tab}await this.page.goto(url || '${baseUrlFallback}');
});

// ─── Generic When (driven by Page Object methods) ────────────

When('I enter {string} in the {string} field', async function (value${isTs ? ': string' : ''}, fieldName${isTs ? ': string' : ''}) {
${tab}const action = inputActions[camelize(fieldName)];
${tab}if (!action) throw new Error('No Page Object input matches: ' + fieldName);
${tab}await action(value);
});

When('I click the {string} button', async function (buttonName${isTs ? ': string' : ''}) {
${tab}const action = buttonActions[camelize(buttonName)];
${tab}if (!action) throw new Error('No Page Object button matches: ' + buttonName);
${tab}await action();
});

When('I open the {string} link', async function (linkName${isTs ? ': string' : ''}) {
${tab}const action = linkActions[camelize(linkName)];
${tab}if (!action) throw new Error('No Page Object link matches: ' + linkName);
${tab}await action();
});

// ─── Generic Then (driven by Page Object expectations) ───────

Then('I should see the {string} heading', async function (headingName${isTs ? ': string' : ''}) {
${tab}const action = headingActions[camelize(headingName)];
${tab}if (!action) throw new Error('No Page Object heading matches: ' + headingName);
${tab}await action();
});

Then('I should see {string}', async function (expectedText${isTs ? ': string' : ''}) {
${tab}await expect(this.page.getByText(expectedText, { exact: false })).toBeVisible();
});

// ─── Helpers ─────────────────────────────────────────────────

function camelize(text${isTs ? ': string' : ''})${isTs ? ': string' : ''} {
${tab}return String(text || '')
${tab}${tab}.replace(/[^a-zA-Z0-9]+/g, ' ')
${tab}${tab}.trim()
${tab}${tab}.split(/\\s+/)
${tab}${tab}.map((w, i) => i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
${tab}${tab}.join('');
}
`;
}

function bddWorldTemplate(isTs) {
  if (isTs) {
    return `import { Browser, BrowserContext, Page, APIResponse, chromium } from '@playwright/test';
import {
  World as CucumberWorld,
  IWorldOptions,
  setWorldConstructor,
  setDefaultTimeout,
  BeforeAll,
  AfterAll,
  Before,
  After,
} from '@cucumber/cucumber';

// Cucumber's default 5s step timeout is too tight for any real browser flow.
setDefaultTimeout(30 * 1000);

export interface World extends CucumberWorld {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  apiResponse?: APIResponse;
}

let sharedBrowser: Browser | null = null;

export class CustomWorld extends CucumberWorld implements World {
  browser!: Browser;
  context!: BrowserContext;
  page!: Page;
  apiResponse?: APIResponse;

  constructor(options: IWorldOptions) {
    super(options);
  }
}

setWorldConstructor(CustomWorld);

// Launch Chromium once per test run — not once per scenario.
// Browser binaries are pre-installed by the test executor before cucumber starts.
BeforeAll(async function () {
  sharedBrowser = await chromium.launch({ headless: !process.env.HEADED });
});

AfterAll(async function () {
  if (sharedBrowser) {
    await sharedBrowser.close();
    sharedBrowser = null;
  }
});

// Fresh context + page per scenario for isolation, but reuse the browser.
Before(async function (this: World) {
  if (!sharedBrowser) throw new Error('Browser not initialised — BeforeAll did not run');
  this.browser = sharedBrowser;
  this.context = await sharedBrowser.newContext();
  this.page = await this.context.newPage();
});

After(async function (this: World) {
  if (this.page) await this.page.close().catch(() => {});
  if (this.context) await this.context.close().catch(() => {});
});
`;
  } else {
    return `const { chromium } = require('@playwright/test');
const {
  World,
  setWorldConstructor,
  setDefaultTimeout,
  BeforeAll,
  AfterAll,
  Before,
  After,
} = require('@cucumber/cucumber');

setDefaultTimeout(30 * 1000);

let sharedBrowser = null;

class CustomWorld extends World {
  constructor(options) {
    super(options);
    this.browser = null;
    this.context = null;
    this.page = null;
    this.apiResponse = null;
  }
}

setWorldConstructor(CustomWorld);

// Browser binaries are pre-installed by the test executor before cucumber starts.
BeforeAll(async function () {
  sharedBrowser = await chromium.launch({ headless: !process.env.HEADED });
});

AfterAll(async function () {
  if (sharedBrowser) {
    await sharedBrowser.close();
    sharedBrowser = null;
  }
});

Before(async function () {
  if (!sharedBrowser) throw new Error('Browser not initialised');
  this.browser = sharedBrowser;
  this.context = await sharedBrowser.newContext();
  this.page = await this.context.newPage();
});

After(async function () {
  if (this.page) await this.page.close().catch(() => {});
  if (this.context) await this.context.close().catch(() => {});
});

module.exports = { CustomWorld };
`;
  }
}

function bddCucumberConfigTemplate(isTs) {
  const ext = isTs ? 'ts' : 'js';
  // NOTE: intentionally no `paths` key. cucumber-js v11 *merges* config paths
  // with CLI feature args (it does not replace), so any `paths` here would
  // cause `npx cucumber-js features/foo.feature` to still run every feature
  // in the project. Leaving it unset lets CLI positionals control fully,
  // and falls back to cucumber-js's default `features/**/*.feature` scan
  // when no positionals are supplied.
  return `// Cucumber configuration
module.exports = {
  default: {
    require: [
      'features/step-definitions/**/*.${ext}',
      'features/support/**/*.${ext}'
    ],
    ${isTs ? "requireModule: ['ts-node/register/transpile-only']," : ''}
    format: [
      'progress',
      'html:reports/cucumber-report.html',
      'json:reports/cucumber-report.json'
    ],
    formatOptions: {
      snippetInterface: 'async-await'
    }
  }
};
`;
}

function bddGuideDocTemplate(opts) {
  return `# BDD (Behavior-Driven Development) Guide

## Overview

This project includes BDD support using **Cucumber** with **Gherkin** syntax, integrated with **${opts.framework}**.

## Directory Structure

\`\`\`
features/
├── *.feature              # Feature files with Gherkin scenarios
├── step-definitions/      # Step implementation files
│   └── common.steps.${opts.language === 'TypeScript' ? 'ts' : 'js'}
└── support/
    └── world.${opts.language === 'TypeScript' ? 'ts' : 'js'}              # World context configuration
\`\`\`

## Writing Feature Files

Feature files use Gherkin syntax to describe application behavior in plain English:

\`\`\`gherkin
Feature: User Authentication
  As a registered user
  I want to log into the application
  So that I can access my dashboard

  Scenario: Successful login
    Given I am on the login page
    When I enter valid credentials
    And I click the login button
    Then I should be redirected to the dashboard
\`\`\`

## Running BDD Tests

\`\`\`bash
# Run all feature tests
npm run test:bdd

# Run specific feature
npm run test:bdd -- --tags @smoke

# Run with specific tag
npm run test:bdd -- --tags "@smoke and @critical"
\`\`\`

## Tags

Use tags to organize and filter tests:

- \`@smoke\` - Quick smoke tests
- \`@regression\` - Full regression suite
- \`@critical\` - Critical path tests
- \`@wip\` - Work in progress (skip in CI)
- \`@api\` - API-specific tests
- \`@ui\` - UI-specific tests

## Best Practices

1. **Keep scenarios independent** - Each scenario should be able to run in isolation
2. **Use Background** - For common setup steps shared across scenarios
3. **Scenario Outlines** - For data-driven testing with Examples tables
4. **Descriptive step names** - Steps should be readable and self-documenting
5. **Reusable steps** - Write generic steps that can be reused across features

## Resources

- [Cucumber Documentation](https://cucumber.io/docs)
- [Gherkin Reference](https://cucumber.io/docs/gherkin/reference/)
- [Playwright + Cucumber Integration](https://playwright.dev/docs/test-runners)
`;
}

// ── Generic fallback ─────────────────────────────────────────
async function scaffoldGeneric(root, opts) {
  const files = [];
  ensureDir(path.join(root, 'tests'));
  writeFile(root, 'package.json', JSON.stringify({ name: opts.projectName, version: '1.0.0', scripts: { test: 'echo "Configure your test runner"' } }, null, 2));
  files.push('package.json');
  writeFile(root, '.gitignore', nodeGitignore());
  files.push('.gitignore');
  return files;
}

// ── Config templates ─────────────────────────────────────────

function playwrightConfig({ appUrl, language, reports }) {
  const reporters = buildPlaywrightReporters(reports);
  const isTs = language.toLowerCase() === 'typescript';
  return `import { defineConfig, devices } from '@playwright/test';
${isTs ? '' : '// @ts-check\n'}
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: ${reporters},
  use: {
    baseURL: '${appUrl}',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox',  use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit',   use: { ...devices['Desktop Safari'] } },
  ],
});
`;
}

function buildPlaywrightReporters(reports = []) {
  const r = [];
  if (!reports.length) return "'list'";
  r.push("['list']");
  reports.forEach(rep => {
    const rn = rep.toLowerCase();
    if (rn === 'html') r.push("['html', { open: 'never' }]");
    if (rn === 'allure') r.push("['allure-playwright']");
    if (rn.includes('junit')) r.push("['junit', { outputFile: 'results/junit.xml' }]");
    if (rn === 'cucumber') r.push("['json', { outputFile: 'reports/cucumber-report.json' }]");
  });
  return `[\n    ${r.join(',\n    ')}\n  ]`;
}

function playwrightPackageJson({ projectName, language, reports, bddEnabled }) {
  const isTs = language.toLowerCase() === 'typescript';
  const devDeps = { '@playwright/test': '^1.59.1' };
  if (isTs) { devDeps['typescript'] = '^5.3.2'; devDeps['@types/node'] = '^20.10.0'; }
  if (reports.some(r => r.toLowerCase() === 'allure')) devDeps['allure-playwright'] = '^2.9.2';
  if (reports.some(r => r.toLowerCase() === 'cucumber')) {
    devDeps['@cucumber/cucumber'] = '^11.0.0';
    devDeps['cucumber-html-reporter'] = '^7.1.1';
    devDeps['multiple-cucumber-html-reporter'] = '^3.6.2';
  }
  
  // BDD/Cucumber dependencies
  if (bddEnabled) {
    devDeps['@cucumber/cucumber'] = '^11.0.0';
    if (isTs) {
      devDeps['ts-node'] = '^10.9.2';
    }
  }
  
  const scripts = {
    test: 'playwright test',
    'test:headed': 'playwright test --headed',
    'test:debug': 'playwright test --debug',
    'report:html': 'playwright show-report',
  };
  
  // Add BDD test script
  if (bddEnabled) {
    scripts['test:bdd'] = 'cucumber-js';
    scripts['test:bdd:tags'] = 'cucumber-js --tags';
  }
  
  return JSON.stringify({
    name: projectName, version: '1.0.0',
    scripts,
    devDependencies: devDeps,
  }, null, 2);
}

function cypressConfig({ appUrl, reports }) {
  return `const { defineConfig } = require('cypress');

module.exports = defineConfig({
  e2e: {
    baseUrl: '${appUrl}',
    specPattern: 'cypress/e2e/**/*.cy.{js,ts}',
    supportFile: 'cypress/support/e2e.{js,ts}',
    setupNodeEvents(on, config) {
      // implement node event listeners here
      ${reports.some(r => r.toLowerCase() === 'allure') ? "require('@shelex/cypress-allure-plugin/writer')(on, config);" : ''}
      return config;
    },
  },
  reporter: '${reports.includes('Mochawesome') ? 'mochawesome' : 'spec'}',
  ${reports.includes('Mochawesome') ? `reporterOptions: { reportDir: 'cypress/reports', overwrite: false, html: true, json: true },` : ''}
  screenshotsFolder: 'cypress/screenshots',
  videosFolder: 'cypress/videos',
  video: true,
});
`;
}

function cypressPackageJson({ projectName, language, reports }) {
  const isTs = language.toLowerCase() === 'typescript';
  const deps = { cypress: '^13.6.0' };
  if (reports.some(r => r.toLowerCase() === 'allure')) deps['@shelex/cypress-allure-plugin'] = '^2.40.0';
  if (reports.some(r => r.toLowerCase() === 'mochawesome')) { deps['mochawesome'] = '^7.1.3'; deps['mochawesome-merge'] = '^4.3.0'; }
  if (reports.some(r => r.toLowerCase() === 'cucumber')) {
    deps['@badeball/cypress-cucumber-preprocessor'] = '^20.0.0';
    deps['cucumber-html-reporter'] = '^7.1.1';
    deps['multiple-cucumber-html-reporter'] = '^3.6.2';
  }
  if (isTs) { deps['typescript'] = '^5.3.2'; }
  return JSON.stringify({
    name: projectName, version: '1.0.0',
    scripts: {
      'cy:open': 'cypress open',
      'cy:run': 'cypress run',
      'cy:run:headed': 'cypress run --headed',
    },
    devDependencies: deps,
  }, null, 2);
}

function seleniumPackageJson({ projectName, language, reports }) {
  const isTs = language.toLowerCase() === 'typescript';
  const deps = { 'selenium-webdriver': '^4.16.0', mocha: '^10.2.0' };
  if (isTs) { deps['typescript'] = '^5.3.2'; deps['ts-node'] = '^10.9.2'; deps['@types/selenium-webdriver'] = '^4.1.21'; deps['@types/mocha'] = '^10.0.6'; }
  if (reports && reports.some(r => r.toLowerCase() === 'cucumber')) {
    deps['@cucumber/cucumber'] = '^11.0.0';
    deps['cucumber-html-reporter'] = '^7.1.1';
    deps['multiple-cucumber-html-reporter'] = '^3.6.2';
  }
  return JSON.stringify({
    name: projectName, version: '1.0.0',
    scripts: { test: isTs ? 'ts-mocha tests/**/*.test.ts' : 'mocha tests/**/*.test.js' },
    dependencies: { 'selenium-webdriver': '^4.16.0' },
    devDependencies: deps,
  }, null, 2);
}

function wdioConfig({ appUrl, language }) {
  const isTs = language.toLowerCase() === 'typescript';
  return `exports.config = {
  runner: 'local',
  specs: ['./test/specs/**/*.e2e.${isTs ? 'ts' : 'js'}'],
  exclude: [],
  maxInstances: 10,
  capabilities: [{
    maxInstances: 5,
    browserName: 'chrome',
    acceptInsecureCerts: true,
  }],
  logLevel: 'info',
  bail: 0,
  baseUrl: '${appUrl}',
  waitforTimeout: 10000,
  connectionRetryTimeout: 120000,
  connectionRetryCount: 3,
  framework: 'mocha',
  reporters: ['spec'],
  mochaOpts: { ui: 'bdd', timeout: 60000 },
  ${isTs ? `autoCompileOpts: { autoCompile: true, tsNodeOpts: { project: './tsconfig.json' } },` : ''}
};
`;
}

function wdioPackageJson({ projectName, language, reports }) {
  const isTs = language.toLowerCase() === 'typescript';
  const deps = { '@wdio/cli': '^8.25.0', '@wdio/local-runner': '^8.25.0', '@wdio/mocha-framework': '^8.25.0', '@wdio/spec-reporter': '^8.25.0', 'chromedriver': 'latest' };
  if (isTs) { deps['typescript'] = '^5.3.2'; deps['ts-node'] = '^10.9.2'; }
  if (reports && reports.some(r => r.toLowerCase() === 'cucumber')) {
    deps['@wdio/cucumber-framework'] = '^8.25.0';
    deps['@cucumber/cucumber'] = '^11.0.0';
    deps['cucumber-html-reporter'] = '^7.1.1';
    deps['multiple-cucumber-html-reporter'] = '^3.6.2';
  }
  return JSON.stringify({
    name: projectName, version: '1.0.0',
    scripts: { test: 'wdio run wdio.conf.js' },
    devDependencies: deps,
  }, null, 2);
}

// ── Test file templates ───────────────────────────────────────

function playwrightTestTemplate(tc, appUrl, isTs) {
  const typeImport = isTs ? `import { test, expect } from '@playwright/test';\n\n` : `import { test, expect } from '@playwright/test';\n\n`;
  return `${typeImport}test.describe('${tc.title}', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('${appUrl}');
  });

  test('${tc.description || tc.title}', async ({ page }) => {
    // TODO: Implement test steps for: ${tc.title}
    // Steps:
${(tc.steps || ['// Add your test steps here']).map(s => `    // ${s}`).join('\n')}

    // Example assertion — replace with actual logic:
    await expect(page).toHaveTitle(/.*/);
  });
});
`;
}

function cypressTestTemplate(tc, appUrl, isTs) {
  return `describe('${tc.title}', () => {
  beforeEach(() => {
    cy.visit('${appUrl}');
  });

  it('${tc.description || tc.title}', () => {
    // TODO: Implement test steps for: ${tc.title}
    // Steps:
${(tc.steps || ['// Add your test steps here']).map(s => `    // ${s}`).join('\n')}

    // Example assertion — replace with actual logic:
    cy.title().should('not.be.empty');
  });
});
`;
}

function seleniumTestTemplate(tc, appUrl, isTs) {
  const imp = isTs
    ? `import { Builder, By, until, WebDriver } from 'selenium-webdriver';`
    : `const { Builder, By, until } = require('selenium-webdriver');`;
  return `${imp}
const assert = require('assert');

describe('${tc.title}', function () {
  this.timeout(30000);
  let driver${isTs ? ': WebDriver' : ''};

  before(async () => {
    driver = await new Builder().forBrowser('chrome').build();
  });

  after(async () => {
    await driver.quit();
  });

  it('${tc.description || tc.title}', async () => {
    await driver.get('${appUrl}');
    // TODO: Implement test steps for: ${tc.title}
${(tc.steps || ['// Add your test steps here']).map(s => `    // ${s}`).join('\n')}
    const title = await driver.getTitle();
    assert.ok(title, 'Page title should not be empty');
  });
});
`;
}

function wdioTestTemplate(tc, appUrl, isTs) {
  return `describe('${tc.title}', () => {
  before(async () => {
    await browser.url('${appUrl}');
  });

  it('${tc.description || tc.title}', async () => {
    // TODO: Implement test steps for: ${tc.title}
${(tc.steps || ['// Add your test steps here']).map(s => `    // ${s}`).join('\n')}

    // Example assertion:
    const title = await browser.getTitle();
    expect(title).not.toBe('');
  });
});
`;
}

// ── Sample test templates for Framework mode ──────────────────

function samplePlaywrightTest(appUrl, isTs, hasWebUI, hasAPI) {
  const url = appUrl || 'https://example.com';
  let content = `import { test, expect } from '@playwright/test';
import { BasePage } from '../pages/BasePage';
import { logger } from '../utils/logger';

/**
 * Sample test file - Framework Generated
 * Replace with your actual test cases
 */

test.describe('Sample Test Suite', () => {
  test.beforeEach(async ({ page }) => {
    logger.info('Starting test...');
    await page.goto('${url}');
  });

  test.afterEach(async ({ page }) => {
    logger.info('Test completed');
  });
`;

  if (hasWebUI) {
    content += `
  test('Sample UI Test - Page Load', async ({ page }) => {
    // Verify page loads successfully
    await expect(page).toHaveTitle(/.*/);
    logger.info('Page loaded successfully');
    
    // Add your UI test steps here
    // Example: await page.getByRole('button', { name: 'Submit' }).click();
  });

  test('Sample UI Test - Element Visibility', async ({ page }) => {
    // Check if main content is visible
    await expect(page.locator('body')).toBeVisible();
    
    // Add your visibility checks here
    // Example: await expect(page.getByTestId('header')).toBeVisible();
  });
`;
  }

  if (hasAPI) {
    content += `
  test('Sample API Test - GET Request', async ({ request }) => {
    // Make a sample API request
    const response = await request.get('${url}/api/health');
    
    // Verify response
    expect(response.ok()).toBeTruthy();
    logger.info('API health check passed');
  });

  test('Sample API Test - POST Request', async ({ request }) => {
    // Sample POST request
    const response = await request.post('${url}/api/data', {
      data: {
        name: 'Test',
        value: 123
      }
    });
    
    // Add your assertions here
    // expect(response.status()).toBe(201);
  });
`;
  }

  content += `});
`;
  return content;
}

function sampleCypressTest(appUrl, isTs) {
  const url = appUrl || 'https://example.com';
  return `/**
 * Sample test file - Framework Generated
 * Replace with your actual test cases
 */

describe('Sample Test Suite', () => {
  beforeEach(() => {
    cy.visit('${url}');
  });

  it('Sample Test - Page Load', () => {
    // Verify page loads successfully
    cy.title().should('not.be.empty');
    
    // Add your test steps here
    // Example: cy.get('[data-testid="submit"]').click();
  });

  it('Sample Test - Element Visibility', () => {
    // Check if main content is visible
    cy.get('body').should('be.visible');
    
    // Add your visibility checks here
    // Example: cy.get('[data-testid="header"]').should('be.visible');
  });

  it('Sample API Test', () => {
    // Make a sample API request
    cy.request('${url}/api/health').then((response) => {
      expect(response.status).to.eq(200);
    });
  });
});
`;
}

function sampleSeleniumTest(appUrl, isTs) {
  const url = appUrl || 'https://example.com';
  const imp = isTs
    ? `import { Builder, By, until, WebDriver } from 'selenium-webdriver';`
    : `const { Builder, By, until } = require('selenium-webdriver');`;
  return `${imp}
const assert = require('assert');

/**
 * Sample test file - Framework Generated
 * Replace with your actual test cases
 */

describe('Sample Test Suite', function () {
  this.timeout(30000);
  let driver${isTs ? ': WebDriver' : ''};

  before(async () => {
    driver = await new Builder().forBrowser('chrome').build();
  });

  after(async () => {
    await driver.quit();
  });

  it('Sample Test - Page Load', async () => {
    await driver.get('${url}');
    
    // Verify page loads
    const title = await driver.getTitle();
    assert.ok(title, 'Page should have a title');
    
    // Add your test steps here
    // Example: await driver.findElement(By.id('submit')).click();
  });

  it('Sample Test - Element Visibility', async () => {
    await driver.get('${url}');
    
    // Wait for element to be visible
    await driver.wait(until.elementLocated(By.tagName('body')), 5000);
    
    // Add your visibility checks here
  });
});
`;
}

function sampleWdioTest(appUrl, isTs) {
  const url = appUrl || 'https://example.com';
  return `/**
 * Sample test file - Framework Generated
 * Replace with your actual test cases
 */

describe('Sample Test Suite', () => {
  before(async () => {
    await browser.url('${url}');
  });

  it('Sample Test - Page Load', async () => {
    // Verify page loads successfully
    const title = await browser.getTitle();
    expect(title).not.toBe('');
    
    // Add your test steps here
    // Example: await $('[data-testid="submit"]').click();
  });

  it('Sample Test - Element Visibility', async () => {
    // Check if element is displayed
    const body = await $('body');
    await expect(body).toBeDisplayed();
    
    // Add your visibility checks here
  });
});
`;
}

// ── Support file templates ────────────────────────────────────

function basePageTemplate(isTs) {
  return `${isTs ? "import { Page } from '@playwright/test';\n\n" : ''}export class BasePage {
  ${isTs ? 'readonly page: Page;\n' : ''}
  constructor(page${isTs ? ': Page' : ''}) {
    this.page = page;
  }

  async navigate(path = '/') {
    await this.page.goto(path);
  }

  async waitForLoad() {
    await this.page.waitForLoadState('networkidle');
  }
}
`;
}

function cypressCommands(isTs) {
  return `// Add custom Cypress commands here
// Example:
// Cypress.Commands.add('login', (email, password) => {
//   cy.visit('/login');
//   cy.get('[data-cy=email]').type(email);
//   cy.get('[data-cy=password]').type(password);
//   cy.get('[data-cy=submit]').click();
// });
${isTs ? '\nexport {};\n' : ''}`;
}

function seleniumDriverUtil(isTs) {
  const imp = isTs
    ? `import { Builder, WebDriver } from 'selenium-webdriver';\n`
    : `const { Builder } = require('selenium-webdriver');\n`;
  return `${imp}
${isTs ? 'export ' : 'module.exports = { '}async function createDriver(browser = 'chrome')${isTs ? ': Promise<WebDriver>' : ''} {
  return new Builder().forBrowser(browser).build();
}${isTs ? '' : ' };'}
`;
}

function wdioPageBase(isTs) {
  return `${isTs ? 'export ' : 'module.exports = '}class Page {
  open(path = '/') {
    return browser.url(path);
  }
}
`;
}

// ── NEW: Enhanced Utility Templates ───────────────────────────

/**
 * Logger utility with browser, OS, and detailed error information
 */
function loggerUtilTemplate(isTs) {
  const types = isTs ? `
interface LogContext {
  browser?: string;
  os?: string;
  testName?: string;
  step?: string;
}

type LogLevel = 'info' | 'warn' | 'error' | 'debug' | 'success';
` : '';

  const imports = isTs 
    ? "import * as fs from 'fs';\nimport * as path from 'path';\nimport * as os from 'os';" 
    : "const fs = require('fs');\nconst path = require('path');\nconst os = require('os');";

  const classFields = isTs 
    ? 'private logDir: string;\n  private currentLogFile: string;\n  private context: LogContext;' 
    : '';

  const privateKeyword = isTs ? 'private ' : '';

  return imports + '\n' + types + `
/**
 * Enhanced Logger with browser, OS, and error tracking
 * Generates detailed logs for test execution
 */
class Logger {
  ${classFields}

  constructor(logDir = './logs') {
    this.logDir = logDir;
    this.context = {};
    this.currentLogFile = '';
    this.ensureLogDir();
  }

  ${privateKeyword}ensureLogDir() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  /**
   * Set execution context (browser, OS, test name)
   */
  setContext(context${isTs ? ': LogContext' : ''}) {
    this.context = { ...this.context, ...context };
  }

  /**
   * Initialize log file for a test run
   */
  initTestLog(testName${isTs ? ': string' : ''}) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const sanitizedName = testName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    this.currentLogFile = path.join(this.logDir, timestamp + '_' + sanitizedName + '.log');
    
    const systemInfo = this.getSystemInfo();
    this.writeToFile([
      '================================================================================',
      'TEST EXECUTION LOG',
      '================================================================================',
      'Test Name    : ' + testName,
      'Started At   : ' + new Date().toISOString(),
      'Browser      : ' + (this.context.browser || 'Not specified'),
      'OS           : ' + systemInfo.platform + ' ' + systemInfo.release,
      'Architecture : ' + systemInfo.arch,
      'Node Version : ' + process.version,
      'CPU Cores    : ' + systemInfo.cpus,
      'Memory       : ' + systemInfo.totalMemory,
      '================================================================================',
    ].join('\\n'));
  }

  ${privateKeyword}getSystemInfo() {
    return {
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpus: os.cpus().length,
      totalMemory: Math.round(os.totalmem() / 1024 / 1024 / 1024) + 'GB',
      freeMemory: Math.round(os.freemem() / 1024 / 1024 / 1024) + 'GB',
      hostname: os.hostname(),
    };
  }

  ${privateKeyword}formatMessage(level${isTs ? ': LogLevel' : ''}, message${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}) {
    const timestamp = new Date().toISOString();
    const levelColors = {
      info: '📘',
      warn: '⚠️',
      error: '❌',
      debug: '🔍',
      success: '✅',
    };
    const icon = levelColors[level] || '📝';
    const contextStr = this.context.step ? ' [Step: ' + this.context.step + ']' : '';
    let logMessage = '[' + timestamp + '] ' + icon + ' [' + level.toUpperCase() + ']' + contextStr + ' ' + message;
    
    if (data) {
      if (data instanceof Error) {
        logMessage += '\\n  Error: ' + data.message + '\\n  Stack: ' + data.stack;
      } else {
        logMessage += '\\n  Data: ' + JSON.stringify(data, null, 2);
      }
    }
    
    return logMessage;
  }

  ${privateKeyword}writeToFile(message${isTs ? ': string' : ''}) {
    if (this.currentLogFile) {
      fs.appendFileSync(this.currentLogFile, message + '\\n');
    }
  }

  info(message${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}) {
    const formatted = this.formatMessage('info', message, data);
    console.log(formatted);
    this.writeToFile(formatted);
  }

  warn(message${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}) {
    const formatted = this.formatMessage('warn', message, data);
    console.warn(formatted);
    this.writeToFile(formatted);
  }

  error(message${isTs ? ': string' : ''}, error${isTs ? '?: Error | any' : ''}) {
    const formatted = this.formatMessage('error', message, error);
    console.error(formatted);
    this.writeToFile(formatted);
    
    // Also write to error-specific log
    const errorLogFile = path.join(this.logDir, 'errors.log');
    fs.appendFileSync(errorLogFile, formatted + '\\n\\n');
  }

  debug(message${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}) {
    if (process.env.DEBUG === 'true') {
      const formatted = this.formatMessage('debug', message, data);
      console.log(formatted);
      this.writeToFile(formatted);
    }
  }

  success(message${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}) {
    const formatted = this.formatMessage('success', message, data);
    console.log(formatted);
    this.writeToFile(formatted);
  }

  step(stepNumber${isTs ? ': number' : ''}, description${isTs ? ': string' : ''}) {
    this.context.step = String(stepNumber);
    this.info('Step ' + stepNumber + ': ' + description);
  }

  /**
   * Log test completion with summary
   */
  endTest(status${isTs ? ': "passed" | "failed" | "skipped"' : ''}, duration${isTs ? ': number' : ''}) {
    const summary = [
      '================================================================================',
      'TEST COMPLETED',
      '================================================================================',
      'Status   : ' + status.toUpperCase(),
      'Duration : ' + duration + 'ms',
      'Ended At : ' + new Date().toISOString(),
      '================================================================================',
    ].join('\\n');
    this.writeToFile(summary);
    if (status === 'passed') {
      this.success('Test completed successfully');
    } else if (status === 'failed') {
      this.error('Test failed');
    }
  }
}

${isTs ? 'export' : 'module.exports ='} { Logger };
`;
}

/**
 * Test context helper for managing test state
 */
function testContextTemplate(isTs) {
  return `${isTs ? "import { BrowserContext, Page } from '@playwright/test';" : ''}

/**
 * Test Context Manager
 * Manages browser context, test data, and shared state across tests
 */
class TestContext {
  ${isTs ? 'private static instance: TestContext;\n  private data: Map<string, any> = new Map();\n  public browser: string = "";\n  public browserVersion: string = "";\n  public platform: string = "";' : ''}

  constructor() {
    ${isTs ? '' : 'this.data = new Map();\n    this.browser = "";\n    this.browserVersion = "";\n    this.platform = "";'}
  }

  ${isTs ? 'static ' : ''}getInstance()${isTs ? ': TestContext' : ''} {
    if (!${isTs ? 'TestContext.' : 'this.'}instance) {
      ${isTs ? 'TestContext.' : 'this.'}instance = new TestContext();
    }
    return ${isTs ? 'TestContext.' : 'this.'}instance;
  }

  /**
   * Set browser info from Playwright browser
   */
  async setBrowserInfo(browser${isTs ? ': any' : ''}) {
    const browserType = browser.browserType();
    this.browser = browserType.name();
    this.browserVersion = browser.version();
    this.platform = process.platform;
  }

  /**
   * Store data in context
   */
  set(key${isTs ? ': string' : ''}, value${isTs ? ': any' : ''}) {
    this.data.set(key, value);
  }

  /**
   * Retrieve data from context
   */
  get${isTs ? '<T>' : ''}(key${isTs ? ': string' : ''})${isTs ? ': T | undefined' : ''} {
    return this.data.get(key);
  }

  /**
   * Check if key exists
   */
  has(key${isTs ? ': string' : ''})${isTs ? ': boolean' : ''} {
    return this.data.has(key);
  }

  /**
   * Clear all stored data
   */
  clear() {
    this.data.clear();
  }

  /**
   * Get all stored data as object
   */
  toJSON() {
    const obj${isTs ? ': Record<string, any>' : ''} = {};
    this.data.forEach((value, key) => {
      obj[key] = value;
    });
    return {
      browser: this.browser,
      browserVersion: this.browserVersion,
      platform: this.platform,
      data: obj,
    };
  }
}

${isTs ? '' : 'TestContext.instance = null;\n'}
${isTs ? 'export' : 'module.exports ='} { TestContext };
`;
}

/**
 * Report helper for integrating various report formats
 */
function reportHelperTemplate(isTs, reports = []) {
  const hasHtml = reports.includes('HTML');
  const hasJunit = reports.includes('JUnit');

  let code = isTs 
    ? "import * as fs from 'fs';\nimport * as path from 'path';\n\n"
    : "const fs = require('fs');\nconst path = require('path');\n\n";

  code += `/**
 * Report Helper
 * Utilities for generating and managing test reports
 * Configured reports: ${reports.join(', ') || 'Default HTML'}
 */
class ReportHelper {
  ${isTs ? 'private reportsDir: string;\n' : ''}
  constructor(reportsDir = './reports') {
    this.reportsDir = reportsDir;
    this.ensureDir();
  }

  ${isTs ? 'private ' : ''}ensureDir() {
    if (!fs.existsSync(this.reportsDir)) {
      fs.mkdirSync(this.reportsDir, { recursive: true });
    }
  }

  /**
   * Capture screenshot and save to reports
   */
  async captureScreenshot(page${isTs ? ': any' : ''}, name${isTs ? ': string' : ''}) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = timestamp + '_' + name + '.png';
    const filepath = path.join(this.reportsDir, 'screenshots', filename);
    
    const screenshotDir = path.join(this.reportsDir, 'screenshots');
    if (!fs.existsSync(screenshotDir)) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }

    await page.screenshot({ path: filepath, fullPage: true });
    return filepath;
  }

  /**
   * Add custom data to report
   */
  addReportData(testName${isTs ? ': string' : ''}, data${isTs ? ': Record<string, any>' : ''}) {
    const reportFile = path.join(this.reportsDir, 'custom-data.json');
    let existingData = [];
    
    if (fs.existsSync(reportFile)) {
      existingData = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    }
    
    existingData.push({
      testName,
      timestamp: new Date().toISOString(),
      ...data,
    });
    
    fs.writeFileSync(reportFile, JSON.stringify(existingData, null, 2));
  }
`;

  if (hasHtml) {
    code += `
  /**
   * Generate HTML summary report
   */
  generateHtmlSummary(results${isTs ? ': Array<{name: string; status: string; duration: number}>' : ''}) {
    const passed = results.filter(r => r.status === 'passed').length;
    const failed = results.filter(r => r.status === 'failed').length;
    const skipped = results.filter(r => r.status === 'skipped').length;
    
    let rows = results.map(r => '<tr><td>' + r.name + '</td><td class="status-' + r.status + '">' + r.status + '</td><td>' + r.duration + 'ms</td></tr>').join('\\n    ');
    
    const html = '<!DOCTYPE html><html><head><title>Test Report</title>' +
      '<style>body{font-family:Arial,sans-serif;margin:20px}.summary{display:flex;gap:20px;margin-bottom:20px}' +
      '.stat{padding:15px;border-radius:8px;color:white}.passed{background:#4CAF50}.failed{background:#f44336}' +
      '.skipped{background:#ff9800}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}' +
      'th{background:#f5f5f5}.status-passed{color:#4CAF50}.status-failed{color:#f44336}.status-skipped{color:#ff9800}</style></head>' +
      '<body><h1>Test Execution Report</h1><p>Generated: ' + new Date().toISOString() + '</p>' +
      '<div class="summary"><div class="stat passed">Passed: ' + passed + '</div>' +
      '<div class="stat failed">Failed: ' + failed + '</div><div class="stat skipped">Skipped: ' + skipped + '</div></div>' +
      '<table><tr><th>Test Name</th><th>Status</th><th>Duration</th></tr>' + rows + '</table></body></html>';
    
    const reportPath = path.join(this.reportsDir, 'summary.html');
    fs.writeFileSync(reportPath, html);
    return reportPath;
  }
`;
  }

  if (hasJunit) {
    code += `
  /**
   * Generate JUnit XML report
   */
  generateJunitReport(testSuite${isTs ? ': string' : ''}, results${isTs ? ': Array<{name: string; status: string; duration: number; error?: string}>' : ''}) {
    const tests = results.length;
    const failures = results.filter(r => r.status === 'failed').length;
    const time = results.reduce((sum, r) => sum + r.duration, 0) / 1000;
    
    let xml = '<?xml version="1.0" encoding="UTF-8"?><testsuite name="' + testSuite + '" tests="' + tests + '" failures="' + failures + '" time="' + time.toFixed(3) + '">';
    
    results.forEach(r => {
      xml += '<testcase name="' + r.name + '" time="' + (r.duration / 1000).toFixed(3) + '">';
      if (r.status === 'failed') {
        xml += '<failure message="Test failed">' + (r.error || 'Unknown error') + '</failure>';
      }
      xml += '</testcase>';
    });
    
    xml += '</testsuite>';
    
    const reportPath = path.join(this.reportsDir, 'junit-report.xml');
    fs.writeFileSync(reportPath, xml);
    return reportPath;
  }
`;
  }

  code += `}

${isTs ? 'export' : 'module.exports ='} { ReportHelper };
`;

  return code;
}

/**
 * Web helper utilities for browser interactions
 */
function webHelperTemplate(isTs) {
  return `${isTs ? "import { Page, Locator, expect } from '@playwright/test';" : ''}

/**
 * Web Helper
 * Reusable methods for common web interactions
 */
class WebHelper {
  ${isTs ? 'private page: Page;' : ''}

  constructor(page${isTs ? ': Page' : ''}) {
    this.page = page;
  }

  /**
   * Navigate to URL with wait
   */
  async navigateTo(url${isTs ? ': string' : ''}, waitForLoad = true) {
    await this.page.goto(url);
    if (waitForLoad) {
      await this.page.waitForLoadState('networkidle');
    }
  }

  /**
   * Click element with auto-wait
   */
  async click(selector${isTs ? ': string' : ''}, options${isTs ? '?: { force?: boolean; timeout?: number }' : ''} = {}) {
    const element = this.page.locator(selector);
    await element.click(options);
  }

  /**
   * Type text into input with optional clear
   */
  async type(selector${isTs ? ': string' : ''}, text${isTs ? ': string' : ''}, clearFirst = true) {
    const element = this.page.locator(selector);
    if (clearFirst) {
      await element.clear();
    }
    await element.fill(text);
  }

  /**
   * Select dropdown option by value, label, or index
   */
  async selectOption(selector${isTs ? ': string' : ''}, option${isTs ? ': string | { value?: string; label?: string; index?: number }' : ''}) {
    const element = this.page.locator(selector);
    if (typeof option === 'string') {
      await element.selectOption(option);
    } else {
      await element.selectOption(option);
    }
  }

  /**
   * Check/uncheck checkbox
   */
  async setCheckbox(selector${isTs ? ': string' : ''}, checked${isTs ? ': boolean' : ''}) {
    const element = this.page.locator(selector);
    if (checked) {
      await element.check();
    } else {
      await element.uncheck();
    }
  }

  /**
   * Get text content of element
   */
  async getText(selector${isTs ? ': string' : ''})${isTs ? ': Promise<string>' : ''} {
    const element = this.page.locator(selector);
    return await element.textContent() || '';
  }

  /**
   * Get input value
   */
  async getValue(selector${isTs ? ': string' : ''})${isTs ? ': Promise<string>' : ''} {
    const element = this.page.locator(selector);
    return await element.inputValue();
  }

  /**
   * Check if element is visible
   */
  async isVisible(selector${isTs ? ': string' : ''})${isTs ? ': Promise<boolean>' : ''} {
    const element = this.page.locator(selector);
    return await element.isVisible();
  }

  /**
   * Check if element is enabled
   */
  async isEnabled(selector${isTs ? ': string' : ''})${isTs ? ': Promise<boolean>' : ''} {
    const element = this.page.locator(selector);
    return await element.isEnabled();
  }

  /**
   * Hover over element
   */
  async hover(selector${isTs ? ': string' : ''}) {
    const element = this.page.locator(selector);
    await element.hover();
  }

  /**
   * Double click element
   */
  async doubleClick(selector${isTs ? ': string' : ''}) {
    const element = this.page.locator(selector);
    await element.dblclick();
  }

  /**
   * Right click element
   */
  async rightClick(selector${isTs ? ': string' : ''}) {
    const element = this.page.locator(selector);
    await element.click({ button: 'right' });
  }

  /**
   * Press keyboard key
   */
  async pressKey(key${isTs ? ': string' : ''}) {
    await this.page.keyboard.press(key);
  }

  /**
   * Upload file
   */
  async uploadFile(selector${isTs ? ': string' : ''}, filePath${isTs ? ': string' : ''}) {
    const element = this.page.locator(selector);
    await element.setInputFiles(filePath);
  }

  /**
   * Accept alert/dialog
   */
  async acceptDialog() {
    this.page.on('dialog', dialog => dialog.accept());
  }

  /**
   * Dismiss alert/dialog
   */
  async dismissDialog() {
    this.page.on('dialog', dialog => dialog.dismiss());
  }

  /**
   * Switch to iframe
   */
  async switchToFrame(selector${isTs ? ': string' : ''}) {
    const frame = this.page.frameLocator(selector);
    return frame;
  }

  /**
   * Scroll element into view
   */
  async scrollIntoView(selector${isTs ? ': string' : ''}) {
    const element = this.page.locator(selector);
    await element.scrollIntoViewIfNeeded();
  }

  /**
   * Take screenshot
   */
  async screenshot(name${isTs ? ': string' : ''}) {
    await this.page.screenshot({ path: './reports/screenshots/' + name + '.png', fullPage: true });
  }

  /**
   * Get current URL
   */
  getCurrentUrl()${isTs ? ': string' : ''} {
    return this.page.url();
  }

  /**
   * Get page title
   */
  async getTitle()${isTs ? ': Promise<string>' : ''} {
    return await this.page.title();
  }

  /**
   * Refresh page
   */
  async refresh() {
    await this.page.reload();
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Go back
   */
  async goBack() {
    await this.page.goBack();
  }

  /**
   * Go forward
   */
  async goForward() {
    await this.page.goForward();
  }
}

${isTs ? 'export' : 'module.exports ='} { WebHelper };
`;
}

/**
 * Element helper for advanced element interactions
 */
function elementHelperTemplate(isTs) {
  return `${isTs ? "import { Page, Locator } from '@playwright/test';" : ''}

/**
 * Element Helper
 * Advanced element finding and manipulation utilities
 */
class ElementHelper {
  ${isTs ? 'private page: Page;' : ''}

  constructor(page${isTs ? ': Page' : ''}) {
    this.page = page;
  }

  /**
   * Find element by various strategies
   */
  findElement(strategy${isTs ? ': "css" | "xpath" | "text" | "role" | "testId"' : ''}, value${isTs ? ': string' : ''})${isTs ? ': Locator' : ''} {
    switch (strategy) {
      case 'css':
        return this.page.locator(value);
      case 'xpath':
        return this.page.locator('xpath=' + value);
      case 'text':
        return this.page.getByText(value);
      case 'role':
        return this.page.getByRole(value${isTs ? ' as any' : ''});
      case 'testId':
        return this.page.getByTestId(value);
      default:
        return this.page.locator(value);
    }
  }

  /**
   * Find all matching elements
   */
  findElements(selector${isTs ? ': string' : ''})${isTs ? ': Locator' : ''} {
    return this.page.locator(selector);
  }

  /**
   * Get element count
   */
  async getElementCount(selector${isTs ? ': string' : ''})${isTs ? ': Promise<number>' : ''} {
    return await this.page.locator(selector).count();
  }

  /**
   * Get element by index hint (indexing disabled by policy)
   */
  getElementByIndex(selector${isTs ? ': string' : ''}, index${isTs ? ': number' : ''})${isTs ? ': Locator' : ''} {
    return this.page.locator(selector);
  }

  /**
   * Get first element hint (explicit first()/nth() disabled by policy)
   */
  getFirstElement(selector${isTs ? ': string' : ''})${isTs ? ': Locator' : ''} {
    return this.page.locator(selector);
  }

  /**
   * Get last element hint (explicit last()/nth() disabled by policy)
   */
  getLastElement(selector${isTs ? ': string' : ''})${isTs ? ': Locator' : ''} {
    return this.page.locator(selector);
  }

  /**
   * Get element attribute
   */
  async getAttribute(selector${isTs ? ': string' : ''}, attribute${isTs ? ': string' : ''})${isTs ? ': Promise<string | null>' : ''} {
    return await this.page.locator(selector).getAttribute(attribute);
  }

  /**
   * Get all attributes of element
   */
  async getAllAttributes(selector${isTs ? ': string' : ''}) {
    return await this.page.locator(selector).evaluate(el => {
      const attrs${isTs ? ': Record<string, string>' : ''} = {};
      for (const attr of el.attributes) {
        attrs[attr.name] = attr.value;
      }
      return attrs;
    });
  }

  /**
   * Check if element has class
   */
  async hasClass(selector${isTs ? ': string' : ''}, className${isTs ? ': string' : ''})${isTs ? ': Promise<boolean>' : ''} {
    const classAttr = await this.getAttribute(selector, 'class');
    return classAttr ? classAttr.includes(className) : false;
  }

  /**
   * Get computed style
   */
  async getComputedStyle(selector${isTs ? ': string' : ''}, property${isTs ? ': string' : ''}) {
    return await this.page.locator(selector).evaluate((el, prop) => {
      return window.getComputedStyle(el).getPropertyValue(prop);
    }, property);
  }

  /**
   * Get element bounding box
   */
  async getBoundingBox(selector${isTs ? ': string' : ''}) {
    return await this.page.locator(selector).boundingBox();
  }

  /**
   * Filter elements by condition
   */
  filterElements(selector${isTs ? ': string' : ''}, filterFn${isTs ? ': (locator: Locator) => Promise<boolean>' : ''})${isTs ? ': Locator' : ''} {
    return this.page.locator(selector).filter({ has: this.page.locator('*') });
  }

  /**
   * Wait for element state
   */
  async waitForState(selector${isTs ? ': string' : ''}, state${isTs ? ': "visible" | "hidden" | "attached" | "detached"' : ''}, timeout = 30000) {
    await this.page.locator(selector).waitFor({ state, timeout });
  }
}

${isTs ? 'export' : 'module.exports ='} { ElementHelper };
`;
}

/**
 * Wait helper for various wait conditions
 */
function waitHelperTemplate(isTs) {
  return `${isTs ? "import { Page } from '@playwright/test';" : ''}

/**
 * Wait Helper
 * Various wait strategies and conditions
 */
class WaitHelper {
  ${isTs ? 'private page: Page;' : ''}

  constructor(page${isTs ? ': Page' : ''}) {
    this.page = page;
  }

  /**
   * Wait for element to be visible
   */
  async waitForVisible(selector${isTs ? ': string' : ''}, timeout = 30000) {
    await this.page.locator(selector).waitFor({ state: 'visible', timeout });
  }

  /**
   * Wait for element to be hidden
   */
  async waitForHidden(selector${isTs ? ': string' : ''}, timeout = 30000) {
    await this.page.locator(selector).waitFor({ state: 'hidden', timeout });
  }

  /**
   * Wait for element to be enabled
   */
  async waitForEnabled(selector${isTs ? ': string' : ''}, timeout = 30000) {
    await this.page.locator(selector).waitFor({ state: 'visible', timeout });
    await this.page.waitForFunction(
      (sel) => {
        const el = document.querySelector(sel);
        return el && !el.hasAttribute('disabled');
      },
      selector,
      { timeout }
    );
  }

  /**
   * Wait for text to be present
   */
  async waitForText(selector${isTs ? ': string' : ''}, text${isTs ? ': string' : ''}, timeout = 30000) {
    await this.page.locator(selector).filter({ hasText: text }).waitFor({ timeout });
  }

  /**
   * Wait for URL to match
   */
  async waitForUrl(urlPattern${isTs ? ': string | RegExp' : ''}, timeout = 30000) {
    await this.page.waitForURL(urlPattern, { timeout });
  }

  /**
   * Wait for network idle
   */
  async waitForNetworkIdle(timeout = 30000) {
    await this.page.waitForLoadState('networkidle', { timeout });
  }

  /**
   * Wait for DOM content loaded
   */
  async waitForDomContentLoaded(timeout = 30000) {
    await this.page.waitForLoadState('domcontentloaded', { timeout });
  }

  /**
   * Wait for specific network request
   */
  async waitForRequest(urlPattern${isTs ? ': string | RegExp' : ''}, timeout = 30000) {
    return await this.page.waitForRequest(urlPattern, { timeout });
  }

  /**
   * Wait for specific network response
   */
  async waitForResponse(urlPattern${isTs ? ': string | RegExp' : ''}, timeout = 30000) {
    return await this.page.waitForResponse(urlPattern, { timeout });
  }

  /**
   * Wait for download
   */
  async waitForDownload(timeout = 30000) {
    return await this.page.waitForEvent('download', { timeout });
  }

  /**
   * Wait for popup/new window
   */
  async waitForPopup(timeout = 30000) {
    return await this.page.waitForEvent('popup', { timeout });
  }

  /**
   * Wait for custom condition
   */
  async waitForCondition(conditionFn${isTs ? ': () => Promise<boolean>' : ''}, timeout = 30000, pollInterval = 100) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeout) {
      if (await conditionFn()) {
        return true;
      }
      await this.page.waitForTimeout(pollInterval);
    }
    throw new Error('Condition not met within ' + timeout + 'ms');
  }

  /**
   * Simple delay
   */
  async delay(ms${isTs ? ': number' : ''}) {
    await this.page.waitForTimeout(ms);
  }
}

${isTs ? 'export' : 'module.exports ='} { WaitHelper };
`;
}

/**
 * API helper for API testing
 */
function apiHelperTemplate(isTs) {
  return `${isTs ? "import { APIRequestContext, APIResponse } from '@playwright/test';" : ''}

/**
 * API Helper
 * Reusable methods for API testing
 */
class ApiHelper {
  ${isTs ? 'private request: APIRequestContext;\n  private baseUrl: string;\n  private defaultHeaders: Record<string, string>;' : ''}

  constructor(request${isTs ? ': APIRequestContext' : ''}, baseUrl = '') {
    this.request = request;
    this.baseUrl = baseUrl;
    this.defaultHeaders = {
      'Content-Type': 'application/json',
    };
  }

  /**
   * Set default headers for all requests
   */
  setDefaultHeaders(headers${isTs ? ': Record<string, string>' : ''}) {
    this.defaultHeaders = { ...this.defaultHeaders, ...headers };
  }

  /**
   * Set authorization token
   */
  setAuthToken(token${isTs ? ': string' : ''}, type = 'Bearer') {
    this.defaultHeaders['Authorization'] = type + ' ' + token;
  }

  /**
   * Build full URL
   */
  ${isTs ? 'private ' : ''}buildUrl(endpoint${isTs ? ': string' : ''})${isTs ? ': string' : ''} {
    if (endpoint.startsWith('http')) return endpoint;
    return this.baseUrl + endpoint;
  }

  /**
   * GET request
   */
  async get(endpoint${isTs ? ': string' : ''}, options${isTs ? '?: { headers?: Record<string, string>; params?: Record<string, string> }' : ''} = {})${isTs ? ': Promise<APIResponse>' : ''} {
    const url = this.buildUrl(endpoint);
    return await this.request.get(url, {
      headers: { ...this.defaultHeaders, ...options.headers },
      params: options.params,
    });
  }

  /**
   * POST request
   */
  async post(endpoint${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}, options${isTs ? '?: { headers?: Record<string, string> }' : ''} = {})${isTs ? ': Promise<APIResponse>' : ''} {
    const url = this.buildUrl(endpoint);
    return await this.request.post(url, {
      headers: { ...this.defaultHeaders, ...options.headers },
      data,
    });
  }

  /**
   * PUT request
   */
  async put(endpoint${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}, options${isTs ? '?: { headers?: Record<string, string> }' : ''} = {})${isTs ? ': Promise<APIResponse>' : ''} {
    const url = this.buildUrl(endpoint);
    return await this.request.put(url, {
      headers: { ...this.defaultHeaders, ...options.headers },
      data,
    });
  }

  /**
   * PATCH request
   */
  async patch(endpoint${isTs ? ': string' : ''}, data${isTs ? '?: any' : ''}, options${isTs ? '?: { headers?: Record<string, string> }' : ''} = {})${isTs ? ': Promise<APIResponse>' : ''} {
    const url = this.buildUrl(endpoint);
    return await this.request.patch(url, {
      headers: { ...this.defaultHeaders, ...options.headers },
      data,
    });
  }

  /**
   * DELETE request
   */
  async delete(endpoint${isTs ? ': string' : ''}, options${isTs ? '?: { headers?: Record<string, string> }' : ''} = {})${isTs ? ': Promise<APIResponse>' : ''} {
    const url = this.buildUrl(endpoint);
    return await this.request.delete(url, {
      headers: { ...this.defaultHeaders, ...options.headers },
    });
  }

  /**
   * Get response body as JSON
   */
  async getJson${isTs ? '<T>' : ''}(response${isTs ? ': APIResponse' : ''})${isTs ? ': Promise<T>' : ''} {
    return await response.json();
  }

  /**
   * Get response body as text
   */
  async getText(response${isTs ? ': APIResponse' : ''})${isTs ? ': Promise<string>' : ''} {
    return await response.text();
  }

  /**
   * Check response status
   */
  isOk(response${isTs ? ': APIResponse' : ''})${isTs ? ': boolean' : ''} {
    return response.ok();
  }

  /**
   * Get response status code
   */
  getStatusCode(response${isTs ? ': APIResponse' : ''})${isTs ? ': number' : ''} {
    return response.status();
  }

  /**
   * Get response headers
   */
  getHeaders(response${isTs ? ': APIResponse' : ''})${isTs ? ': Record<string, string>' : ''} {
    return response.headers();
  }

  /**
   * Get specific header
   */
  getHeader(response${isTs ? ': APIResponse' : ''}, name${isTs ? ': string' : ''})${isTs ? ': string | undefined' : ''} {
    return response.headers()[name.toLowerCase()];
  }

  /**
   * Measure response time
   */
  async measureResponseTime(requestFn${isTs ? ': () => Promise<APIResponse>' : ''})${isTs ? ': Promise<{ response: APIResponse; duration: number }>' : ''} {
    const startTime = Date.now();
    const response = await requestFn();
    const duration = Date.now() - startTime;
    return { response, duration };
  }
}

${isTs ? 'export' : 'module.exports ='} { ApiHelper };
`;
}

/**
 * API validator for response validation
 */
function apiValidatorTemplate(isTs) {
  return `${isTs ? "import { APIResponse, expect } from '@playwright/test';" : "const { expect } = require('@playwright/test');"}

/**
 * API Validator
 * Response validation utilities
 */
class ApiValidator {
  ${isTs ? 'private response: APIResponse;' : ''}

  constructor(response${isTs ? ': APIResponse' : ''}) {
    this.response = response;
  }

  /**
   * Validate status code
   */
  async expectStatus(status${isTs ? ': number' : ''}) {
    expect(this.response.status()).toBe(status);
    return this;
  }

  /**
   * Validate status is success (2xx)
   */
  async expectSuccess() {
    expect(this.response.ok()).toBeTruthy();
    return this;
  }

  /**
   * Validate status is error (4xx or 5xx)
   */
  async expectError() {
    expect(this.response.ok()).toBeFalsy();
    return this;
  }

  /**
   * Validate response has header
   */
  expectHeader(name${isTs ? ': string' : ''}, value${isTs ? '?: string' : ''}) {
    const headers = this.response.headers();
    expect(headers[name.toLowerCase()]).toBeDefined();
    if (value !== undefined) {
      expect(headers[name.toLowerCase()]).toBe(value);
    }
    return this;
  }

  /**
   * Validate content type
   */
  expectContentType(type${isTs ? ': string' : ''}) {
    const contentType = this.response.headers()['content-type'];
    expect(contentType).toContain(type);
    return this;
  }

  /**
   * Validate JSON body contains keys
   */
  async expectJsonKeys(keys${isTs ? ': string[]' : ''}) {
    const body = await this.response.json();
    for (const key of keys) {
      expect(body).toHaveProperty(key);
    }
    return this;
  }

  /**
   * Validate JSON body matches schema (basic validation)
   */
  async expectJsonSchema(schema${isTs ? ': Record<string, string>' : ''}) {
    const body = await this.response.json();
    for (const [key, type] of Object.entries(schema)) {
      expect(body).toHaveProperty(key);
      expect(typeof body[key]).toBe(type);
    }
    return this;
  }

  /**
   * Validate JSON body value
   */
  async expectJsonValue(path${isTs ? ': string' : ''}, value${isTs ? ': any' : ''}) {
    const body = await this.response.json();
    const keys = path.split('.');
    let current = body;
    for (const key of keys) {
      current = current[key];
    }
    expect(current).toEqual(value);
    return this;
  }

  /**
   * Validate response time
   */
  expectResponseTime(maxMs${isTs ? ': number' : ''}) {
    // Note: This needs to be called with actual timing data
    // Implementation depends on how timing is captured
    return this;
  }

  /**
   * Validate JSON array length
   */
  async expectArrayLength(path${isTs ? ': string' : ''}, length${isTs ? ': number' : ''}) {
    const body = await this.response.json();
    const keys = path.split('.');
    let current = body;
    for (const key of keys) {
      current = current[key];
    }
    expect(Array.isArray(current)).toBeTruthy();
    expect(current.length).toBe(length);
    return this;
  }

  /**
   * Validate JSON body is not empty
   */
  async expectNotEmpty() {
    const body = await this.response.json();
    if (Array.isArray(body)) {
      expect(body.length).toBeGreaterThan(0);
    } else {
      expect(Object.keys(body).length).toBeGreaterThan(0);
    }
    return this;
  }
}

${isTs ? 'export' : 'module.exports ='} { ApiValidator };
`;
}

/**
 * Data helper for test data management
 */
function dataHelperTemplate(isTs) {
  return `${isTs ? "import * as fs from 'fs';\nimport * as path from 'path';" : "const fs = require('fs');\nconst path = require('path');"}

/**
 * Data Helper
 * Test data generation and management utilities
 */
class DataHelper {
  /**
   * Generate random string
   */
  static randomString(length = 10)${isTs ? ': string' : ''} {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  /**
   * Generate random email
   */
  static randomEmail(domain = 'test.com')${isTs ? ': string' : ''} {
    return 'test_' + Date.now() + '_' + this.randomString(5) + '@' + domain;
  }

  /**
   * Generate random number
   */
  static randomNumber(min = 0, max = 100)${isTs ? ': number' : ''} {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  /**
   * Generate random phone number
   */
  static randomPhone()${isTs ? ': string' : ''} {
    return '+1' + this.randomNumber(200, 999) + this.randomNumber(200, 999) + this.randomNumber(1000, 9999);
  }

  /**
   * Generate random date
   */
  static randomDate(start = new Date(2020, 0, 1), end = new Date())${isTs ? ': Date' : ''} {
    return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
  }

  /**
   * Generate UUID
   */
  static uuid()${isTs ? ': string' : ''} {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  /**
   * Load test data from JSON file
   */
  static loadJson${isTs ? '<T>' : ''}(filePath${isTs ? ': string' : ''})${isTs ? ': T' : ''} {
    const fullPath = path.resolve(filePath);
    const data = fs.readFileSync(fullPath, 'utf8');
    return JSON.parse(data);
  }

  /**
   * Load test data from CSV file
   */
  static loadCsv(filePath${isTs ? ': string' : ''})${isTs ? ': Record<string, string>[]' : ''} {
    const fullPath = path.resolve(filePath);
    const data = fs.readFileSync(fullPath, 'utf8');
    const lines = data.split('\\n').filter(line => line.trim());
    const headers = lines[0].split(',').map(h => h.trim());
    
    return lines.slice(1).map(line => {
      const values = line.split(',').map(v => v.trim());
      const row${isTs ? ': Record<string, string>' : ''} = {};
      headers.forEach((header, index) => {
        row[header] = values[index] || '';
      });
      return row;
    });
  }

  /**
   * Parameterize test data
   */
  static parameterize${isTs ? '<T>' : ''}(testCases${isTs ? ': T[]' : ''})${isTs ? ': T[]' : ''} {
    return testCases;
  }

  /**
   * Deep clone object
   */
  static clone${isTs ? '<T>' : ''}(obj${isTs ? ': T' : ''})${isTs ? ': T' : ''} {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Merge objects
   */
  static merge${isTs ? '<T extends object>' : ''}(target${isTs ? ': T' : ''}, ...sources${isTs ? ': Partial<T>[]' : ''})${isTs ? ': T' : ''} {
    return Object.assign({}, target, ...sources);
  }

  /**
   * Timestamp generator
   */
  static timestamp()${isTs ? ': string' : ''} {
    return new Date().toISOString();
  }

  /**
   * Format date
   */
  static formatDate(date${isTs ? ': Date' : ''}, format = 'YYYY-MM-DD')${isTs ? ': string' : ''} {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    
    return format
      .replace('YYYY', String(year))
      .replace('MM', month)
      .replace('DD', day);
  }
}

${isTs ? 'export' : 'module.exports ='} { DataHelper };
`;
}

/**
 * Test fixtures template
 */
function testFixturesTemplate(isTs, hasWebUI, hasAPI) {
  return `${isTs ? "import { test as base } from '@playwright/test';" : "const { test: base } = require('@playwright/test');"}
${isTs ? "import { Logger } from '../utils/logger';" : "const { Logger } = require('../utils/logger');"}
${isTs ? "import { TestContext } from '../utils/testContext';" : "const { TestContext } = require('../utils/testContext');"}
${isTs ? "import { ReportHelper } from '../utils/reportHelper';" : "const { ReportHelper } = require('../utils/reportHelper');"}
${hasWebUI ? (isTs ? "import { WebHelper } from '../utils/webHelper';" : "const { WebHelper } = require('../utils/webHelper');") : ''}
${hasWebUI ? (isTs ? "import { WaitHelper } from '../utils/waitHelper';" : "const { WaitHelper } = require('../utils/waitHelper');") : ''}
${hasAPI ? (isTs ? "import { ApiHelper } from '../utils/apiHelper';" : "const { ApiHelper } = require('../utils/apiHelper');") : ''}

${isTs ? `
// Define custom fixtures type
type CustomFixtures = {
  logger: Logger;
  testContext: TestContext;
  reportHelper: ReportHelper;${hasWebUI ? '\n  webHelper: WebHelper;\n  waitHelper: WaitHelper;' : ''}${hasAPI ? '\n  apiHelper: ApiHelper;' : ''}
};
` : ''}

/**
 * Extended test with custom fixtures
 */
export const test = base.extend${isTs ? '<CustomFixtures>' : ''}({
  // Logger fixture
  logger: async ({}, use, testInfo) => {
    const logger = new Logger('./logs');
    logger.initTestLog(testInfo.title);
    await use(logger);
    logger.endTest(testInfo.status${isTs ? ' as any' : ''} || 'unknown', testInfo.duration);
  },

  // Test context fixture
  testContext: async ({ browser }, use) => {
    const context = TestContext${isTs ? '.getInstance()' : '.prototype.getInstance()'};
    await context.setBrowserInfo(browser);
    await use(context);
    context.clear();
  },

  // Report helper fixture
  reportHelper: async ({}, use) => {
    const helper = new ReportHelper('./reports');
    await use(helper);
  },
${hasWebUI ? `
  // Web helper fixture
  webHelper: async ({ page }, use) => {
    const helper = new WebHelper(page);
    await use(helper);
  },

  // Wait helper fixture
  waitHelper: async ({ page }, use) => {
    const helper = new WaitHelper(page);
    await use(helper);
  },
` : ''}${hasAPI ? `
  // API helper fixture
  apiHelper: async ({ request }, use) => {
    const helper = new ApiHelper(request, process.env.API_BASE_URL || '');
    await use(helper);
  },
` : ''}});

export { expect } from '@playwright/test';
`;
}

/**
 * Framework guide documentation
 */
function frameworkGuideDoc(opts, hasWebUI, hasAPI) {
  const { framework, language, reports } = opts;
  const ext = language.toLowerCase() === 'typescript' ? 'ts' : 'js';
  const lang = language.toLowerCase() === 'typescript' ? 'typescript' : 'javascript';
  
  let content = `# Framework Guide

## Overview

This test automation framework is built with **${framework}** using **${language}**.
It follows industry best practices for maintainable, scalable, and reliable test automation.

## Quick Start

\`\`\`bash
# Install dependencies
npm install

# Run all tests
npm test

# Run tests with UI
npm run test:ui

# Run specific test file
npm test -- tests/your-test.spec.${ext}
\`\`\`

## Key Features

`;

  if (hasWebUI) {
    content += `### Web UI Testing
- **Page Object Model**: Organized page classes in \`pages/\` directory
- **Web Helper**: Reusable methods for common interactions
- **Wait Helper**: Smart waiting strategies
- **Element Helper**: Advanced element finding utilities

`;
  }

  if (hasAPI) {
    content += `### API Testing
- **API Helper**: RESTful API request methods
- **API Validator**: Response validation utilities
- **Request/Response logging**: Detailed API logs

`;
  }

  content += `### Logging & Reporting
- **Detailed Logs**: Browser, OS, timestamp, step-by-step execution
- **Reports**: ${reports.join(', ') || 'HTML report'}
- **Screenshots**: Automatic capture on failures

### Test Data Management
- **Data Helper**: Random data generation
- **Fixtures**: Test data files support
- **Environment Config**: \`.env\` based configuration

## Configuration

### Environment Variables

Create a \`.env\` file (copy from \`.env.example\`):

\`\`\`
BASE_URL=https://your-app.com
${hasAPI ? 'API_BASE_URL=https://api.your-app.com\n' : ''}DEBUG=false
\`\`\`

### Playwright Config

Key configuration options in \`playwright.config.${ext}\`:

- **Browsers**: Chromium, Firefox, WebKit
- **Retries**: Automatic retry on failure
- **Parallel**: Run tests in parallel
- **Reporters**: ${reports.join(', ') || 'HTML'}

## Writing Tests

### Basic Test Structure

\`\`\`${lang}
import { test, expect } from '../fixtures/testFixtures';

test('example test', async ({ page, logger, webHelper }) => {
  logger.step(1, 'Navigate to homepage');
  await webHelper.navigateTo('https://example.com');
  
  logger.step(2, 'Verify page title');
  await expect(page).toHaveTitle(/Example/);
  
  logger.success('Test completed');
});
\`\`\`

## Best Practices

1. **Use Page Objects** for UI interactions
2. **Use fixtures** for shared setup/teardown
3. **Log steps** for better debugging
4. **Keep tests independent** - no test should depend on another
5. **Use meaningful test names** that describe the scenario
6. **Handle dynamic waits** properly - avoid hardcoded sleeps

## Troubleshooting

### Common Issues

1. **Element not found**: Check selectors, add proper waits
2. **Timeout errors**: Increase timeout or check network
3. **Flaky tests**: Use proper wait conditions

### Getting Help

- Check the [Playwright Documentation](https://playwright.dev/docs/intro)
- Review logs in \`./logs\` directory
- Check screenshots in \`./reports/screenshots\`
`;

  return content;
}

/**
 * Folder structure documentation
 */
function folderStructureDoc(opts, hasWebUI, hasAPI) {
  const ext = opts.language.toLowerCase() === 'typescript' ? 'ts' : 'js';
  
  let utilsSection = `│   ├── logger.${ext}          # Logging utility
│   ├── testContext.${ext}     # Test context manager
│   ├── reportHelper.${ext}    # Report generation
│   ├── dataHelper.${ext}      # Test data utilities`;
  
  if (hasWebUI) {
    utilsSection += `
│   ├── webHelper.${ext}       # Web interaction methods
│   ├── elementHelper.${ext}   # Element utilities
│   └── waitHelper.${ext}      # Wait strategies`;
  }
  
  if (hasAPI) {
    utilsSection += `
│   ├── apiHelper.${ext}       # API request methods
│   └── apiValidator.${ext}    # Response validation`;
  }

  return `# Folder Structure

## Project Layout

\`\`\`
project-root/
├── tests/                    # Test files
│   └── *.spec.${ext}          # Test specifications
│
├── pages/                    # Page Object Models
│   └── BasePage.${ext}        # Base page class
│
├── utils/                    # Utility functions
${utilsSection}
│
├── fixtures/                 # Test fixtures
│   └── testFixtures.${ext}    # Custom test fixtures
│
├── logs/                     # Test execution logs
│   └── *.log                 # Log files
│
├── reports/                  # Test reports
│   ├── screenshots/          # Failure screenshots
│   └── *.html                # HTML reports
│
├── docs/                     # Documentation
│   ├── FRAMEWORK_GUIDE.md    # This guide
│   ├── FOLDER_STRUCTURE.md   # Structure overview
│   ├── UTILS_REFERENCE.md    # Utils API reference
│   └── BEST_PRACTICES.md     # Best practices
│
├── playwright.config.${ext}   # Playwright configuration
├── package.json              # Dependencies
├── .env.example              # Environment template
├── .gitignore                # Git ignore rules
└── README.md                 # Project README
\`\`\`

## Directory Descriptions

### \`/tests\`
Contains all test specification files. Each file should test a specific feature or user flow.

### \`/pages\`
Page Object Model classes. Each page of your application should have a corresponding class.

### \`/utils\`
Shared utility functions and helpers used across tests.

### \`/fixtures\`
Playwright fixtures for dependency injection and test setup.

### \`/logs\`
Execution logs with detailed information including browser, OS, timestamps, and errors.

### \`/reports\`
Generated test reports and screenshots from test runs.

### \`/docs\`
Framework documentation and guides.
`;
}

/**
 * Utils reference documentation
 */
function utilsReferenceDoc(opts, hasWebUI, hasAPI) {
  let content = `# Utils Reference

## Logger

Enhanced logging with browser, OS, and error details.

### Methods

| Method | Description | Parameters |
|--------|-------------|------------|
| \`initTestLog(testName)\` | Initialize log file for test | testName: string |
| \`setContext(context)\` | Set execution context | context: { browser?, os?, testName? } |
| \`info(message, data?)\` | Log info message | message: string, data?: any |
| \`warn(message, data?)\` | Log warning | message: string, data?: any |
| \`error(message, error?)\` | Log error with stack | message: string, error?: Error |
| \`debug(message, data?)\` | Debug log (when DEBUG=true) | message: string, data?: any |
| \`success(message, data?)\` | Log success | message: string, data?: any |
| \`step(num, description)\` | Log test step | num: number, description: string |
| \`endTest(status, duration)\` | Finalize test log | status: string, duration: number |

---

## DataHelper

Test data generation and management.

### Static Methods

| Method | Description | Returns |
|--------|-------------|---------|
| \`randomString(length)\` | Random alphanumeric | string |
| \`randomEmail(domain?)\` | Random email address | string |
| \`randomNumber(min, max)\` | Random integer | number |
| \`randomPhone()\` | Random phone number | string |
| \`randomDate(start?, end?)\` | Random date | Date |
| \`uuid()\` | Generate UUID v4 | string |
| \`loadJson(path)\` | Load JSON file | object |
| \`loadCsv(path)\` | Load CSV as array | object[] |
| \`clone(obj)\` | Deep clone object | object |
| \`timestamp()\` | Current ISO timestamp | string |

`;

  if (hasWebUI) {
    content += `---

## WebHelper

Common web interaction methods.

### Methods

| Method | Description | Parameters |
|--------|-------------|------------|
| \`navigateTo(url, waitForLoad?)\` | Navigate to URL | url: string |
| \`click(selector, options?)\` | Click element | selector: string |
| \`type(selector, text, clear?)\` | Type into input | selector, text: string |
| \`selectOption(selector, option)\` | Select dropdown | selector, option: string |
| \`setCheckbox(selector, checked)\` | Check/uncheck | selector: string, checked: bool |
| \`getText(selector)\` | Get text content | selector: string |
| \`getValue(selector)\` | Get input value | selector: string |
| \`isVisible(selector)\` | Check visibility | selector: string |
| \`isEnabled(selector)\` | Check if enabled | selector: string |
| \`hover(selector)\` | Hover element | selector: string |
| \`uploadFile(selector, path)\` | Upload file | selector, path: string |
| \`screenshot(name)\` | Take screenshot | name: string |
| \`refresh()\` | Refresh page | - |

---

## WaitHelper

Wait strategies and conditions.

### Methods

| Method | Description | Parameters |
|--------|-------------|------------|
| \`waitForVisible(selector, timeout?)\` | Wait visible | selector: string |
| \`waitForHidden(selector, timeout?)\` | Wait hidden | selector: string |
| \`waitForEnabled(selector, timeout?)\` | Wait enabled | selector: string |
| \`waitForText(selector, text)\` | Wait for text | selector, text: string |
| \`waitForUrl(pattern, timeout?)\` | Wait URL match | pattern: string/RegExp |
| \`waitForNetworkIdle(timeout?)\` | Wait network idle | timeout?: number |
| \`waitForRequest(pattern)\` | Wait for request | pattern: string/RegExp |
| \`waitForResponse(pattern)\` | Wait for response | pattern: string/RegExp |
| \`delay(ms)\` | Simple delay | ms: number |

`;
  }

  if (hasAPI) {
    content += `---

## ApiHelper

RESTful API request methods.

### Methods

| Method | Description | Parameters |
|--------|-------------|------------|
| \`setDefaultHeaders(headers)\` | Set default headers | headers: object |
| \`setAuthToken(token, type?)\` | Set auth token | token: string |
| \`get(endpoint, options?)\` | GET request | endpoint: string |
| \`post(endpoint, data?, options?)\` | POST request | endpoint, data: any |
| \`put(endpoint, data?, options?)\` | PUT request | endpoint, data: any |
| \`patch(endpoint, data?, options?)\` | PATCH request | endpoint, data: any |
| \`delete(endpoint, options?)\` | DELETE request | endpoint: string |
| \`getJson(response)\` | Get JSON body | response: APIResponse |
| \`getText(response)\` | Get text body | response: APIResponse |
| \`isOk(response)\` | Check success | response: APIResponse |
| \`getStatusCode(response)\` | Get status | response: APIResponse |

---

## ApiValidator

Response validation utilities.

### Methods

| Method | Description | Returns |
|--------|-------------|---------|
| \`expectStatus(status)\` | Validate status code | this |
| \`expectSuccess()\` | Validate 2xx | this |
| \`expectError()\` | Validate 4xx/5xx | this |
| \`expectHeader(name, value?)\` | Validate header | this |
| \`expectContentType(type)\` | Validate content-type | this |
| \`expectJsonKeys(keys)\` | Validate JSON keys | this |
| \`expectJsonValue(path, value)\` | Validate JSON value | this |
| \`expectArrayLength(path, len)\` | Validate array length | this |

`;
  }

  return content;
}

/**
 * Best practices documentation
 */
function bestPracticesDoc(opts) {
  return `# Best Practices

## Test Design

### 1. Keep Tests Independent
Each test should be able to run independently without relying on other tests.

\`\`\`javascript
// Good - Self-contained test
test('user can login', async ({ page }) => {
  await page.goto('/login');
  await page.fill('#email', 'test@example.com');
  await page.fill('#password', 'password');
  await page.click('#submit');
  await expect(page).toHaveURL('/dashboard');
});

// Bad - Depends on previous test state
test('user can logout', async ({ page }) => {
  // Assumes user is already logged in from previous test
  await page.click('#logout');
});
\`\`\`

### 2. Use Meaningful Test Names
Test names should describe the scenario and expected outcome.

\`\`\`javascript
// Good
test('should display error when login with invalid credentials', ...);

// Bad
test('test1', ...);
test('login test', ...);
\`\`\`

### 3. Follow AAA Pattern
Arrange, Act, Assert - structure your tests clearly.

\`\`\`javascript
test('example AAA pattern', async ({ page }) => {
  // Arrange - Setup test data and conditions
  const testUser = DataHelper.randomEmail();
  
  // Act - Perform the action
  await page.goto('/register');
  await page.fill('#email', testUser);
  await page.click('#submit');
  
  // Assert - Verify the outcome
  await expect(page.locator('.success')).toBeVisible();
});
\`\`\`

## Selectors

### Prefer Stable Selectors
Use data attributes over CSS classes or text content.

\`\`\`javascript
// Best - Data test ID
await page.click('[data-testid="submit-button"]');

// Good - Semantic role
await page.getByRole('button', { name: 'Submit' });

// Okay - CSS selector
await page.click('#submit-btn');

// Avoid - Fragile selectors
await page.click('.btn.btn-primary.mt-4');
await page.click('div > form > button.primary-action');
\`\`\`

## Waits

### Avoid Hard-Coded Waits
Use proper waiting mechanisms instead of waitForTimeout.

\`\`\`javascript
// Good - Wait for specific condition
await page.waitForSelector('#result');
await expect(page.locator('#result')).toBeVisible();

// Good - Wait for network
await page.waitForLoadState('networkidle');

// Bad - Arbitrary wait
await page.waitForTimeout(5000);
\`\`\`

## Error Handling

### Log Meaningful Errors
Provide context when errors occur.

\`\`\`javascript
test('test with error handling', async ({ page, logger }) => {
  try {
    logger.step(1, 'Attempting to click element');
    await page.click('#element', { timeout: 5000 });
  } catch (error) {
    logger.error('Failed to click element', error);
    await page.screenshot({ path: 'error-screenshot.png' });
    throw error;
  }
});
\`\`\`

## Page Objects

### Keep Page Objects Focused
Each page object should represent one page or component.

\`\`\`javascript
// Good - Focused page object
class LoginPage {
  constructor(page) { this.page = page; }
  
  async login(email, password) {
    await this.page.fill('#email', email);
    await this.page.fill('#password', password);
    await this.page.click('#submit');
  }
}

// Bad - Too many responsibilities
class AppPage {
  async login() { ... }
  async register() { ... }
  async checkout() { ... }
  async profile() { ... }
}
\`\`\`

## Test Data

### Use Dynamic Test Data
Generate unique data to avoid conflicts.

\`\`\`javascript
// Good - Unique data each run
const email = DataHelper.randomEmail();

// Bad - Static data may cause conflicts
const email = 'test@example.com';
\`\`\`

## Reporting

### Add Context to Reports
Include relevant information for debugging.

\`\`\`javascript
test('test with reporting', async ({ logger, reportHelper }) => {
  logger.setContext({ feature: 'checkout', priority: 'high' });
  
  logger.step(1, 'Add item to cart');
  // ... test steps
  
  reportHelper.addReportData('checkout-test', {
    items: 3,
    total: 99.99
  });
});
\`\`\`
`;
}

/**
 * Environment example file
 */
function envExampleTemplate(opts, hasWebUI, hasAPI) {
  let content = `# Environment Configuration
# Copy this file to .env and update values

# Application URL
BASE_URL=${opts.appUrl || 'https://your-app.com'}

`;

  if (hasAPI) {
    content += `# API Base URL
API_BASE_URL=https://api.your-app.com

`;
  }

  content += `# Debug mode (enables verbose logging)
DEBUG=false

# Browser settings
HEADLESS=true
SLOW_MO=0

# Test timeout (ms)
TEST_TIMEOUT=30000

# Retry failed tests
RETRIES=1

# Parallel workers
WORKERS=4
`;

  if (opts.pipeline) {
    content += `
# CI/CD Settings
CI=true
`;
  }

  return content;
}

// ── Shared templates ─────────────────────────────────────────

function tsconfigJson() {
  return JSON.stringify({
    compilerOptions: {
      target: 'ES2020', module: 'commonjs', lib: ['ES2020'],
      strict: true, esModuleInterop: true, resolveJsonModule: true,
      outDir: './dist', rootDir: './', skipLibCheck: true,
    },
    include: ['**/*.ts'], exclude: ['node_modules', 'dist'],
  }, null, 2);
}

function nodeGitignore() {
  return `node_modules/
dist/
.env
*.log
test-results/
playwright-report/
cypress/screenshots/
cypress/videos/
cypress/reports/
allure-results/
allure-report/
reports/
`;
}

/**
 * Generate markdown validation report
 */
function generateValidationMarkdown(validation) {
  if (!validation) {
    return '# Framework Validation Report\n\nValidation was skipped or not available.\n';
  }

  const gradeEmoji = {
    'A': '[A+]',
    'B': '[B]',
    'C': '[C]',
    'D': '[D]',
    'F': '[F]',
  };

  let md = `# Framework Validation Report

> Generated by Auto-PlayPilot Quality Assurance

## Overall Score

| Score | Grade | Status |
|-------|-------|--------|
| **${validation.overallScore || 0}/100** | **${validation.grade || 'N/A'}** | ${gradeEmoji[validation.grade] || '[?]'} |

---

## Category Scores

| Category | Score | Rating |
|----------|-------|--------|
`;

  for (const cat of (validation.categories || [])) {
    const percentage = Math.round((cat.score / cat.maxScore) * 100);
    const rating = percentage >= 90 ? 'Excellent' : percentage >= 70 ? 'Good' : percentage >= 50 ? 'Fair' : 'Needs Work';
    md += `| ${cat.name} | ${cat.score}/${cat.maxScore} | ${rating} |
`;
  }

  md += `
---

## Detailed Feedback

`;

  for (const cat of (validation.categories || [])) {
    md += `### ${cat.name}

**Score:** ${cat.score}/${cat.maxScore}

${cat.feedback}

`;
  }

  md += `---

## Strengths

`;

  for (const strength of (validation.strengths || [])) {
    md += `- ${strength}
`;
  }

  md += `
## Areas for Improvement

`;

  for (const improvement of (validation.improvements || [])) {
    md += `- ${improvement}
`;
  }

  md += `
## Best Practices Followed

`;

  for (const practice of (validation.bestPracticesFollowed || [])) {
    md += `- ${practice}
`;
  }

  md += `
---

## Summary

${validation.summary || 'No summary available.'}

---

*Validated at: ${validation.validatedAt || 'N/A'}*
*Validated by: ${validation.validatedBy || 'Auto-PlayPilot'}*
`;

  return md;
}

function buildReadme({ appName, projectName, framework, language, reports, appUrl }, projectPath) {
  const lang = (language || '').toLowerCase();
  const isSeleniumJava = framework.toLowerCase() === 'selenium' && lang === 'java';
  const isSeleniumCSharp = framework.toLowerCase() === 'selenium' && lang === 'c#';
  const isSeleniumPython = framework.toLowerCase() === 'selenium' && lang === 'python';

  let quickStart;
  let structure;

  if (isSeleniumJava) {
    quickStart = `\`\`\`bash
# Install dependencies
mvn clean install -DskipTests

# Run all tests
mvn test

# Run smoke tests
mvn test -Dgroups=smoke
\`\`\``;
    structure = `\`\`\`
${projectName}/
├── pom.xml
├── testng.xml
├── src/main/java/com/automation/
│   ├── pages/          # Page Object Models
│   ├── drivers/        # WebDriver management
│   ├── utils/          # Helpers & utilities
│   └── config/         # Configuration reader
├── src/test/java/com/automation/
│   ├── tests/          # Test classes
│   └── base/           # BaseTest lifecycle
├── qa-autopilot.config.json
└── README.md
\`\`\``;
  } else if (isSeleniumCSharp) {
    quickStart = `\`\`\`bash
# Restore packages
dotnet restore

# Run all tests
dotnet test

# Run by category
dotnet test --filter "TestCategory=Smoke"
\`\`\``;
    structure = `\`\`\`
${projectName}/
├── ${(projectName || 'SeleniumTests').replace(/[^a-zA-Z0-9]/g, '')}.csproj
├── appsettings.json
├── Pages/              # Page Object Models
├── Drivers/            # WebDriver management
├── Utils/              # Helpers & utilities
├── Config/             # Configuration reader
├── Tests/              # Test classes
├── qa-autopilot.config.json
└── README.md
\`\`\``;
  } else if (isSeleniumPython) {
    quickStart = `\`\`\`bash
# Create virtual environment
python -m venv venv && source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run all tests
pytest

# Run smoke tests
pytest -m smoke
\`\`\``;
    structure = `\`\`\`
${projectName}/
├── requirements.txt
├── pytest.ini
├── config/             # Configuration
├── pages/              # Page Object Models
├── drivers/            # WebDriver management
├── utils/              # Helpers & utilities
├── tests/              # Test classes (conftest.py + tests)
├── qa-autopilot.config.json
└── README.md
\`\`\``;
  } else {
    quickStart = `\`\`\`bash
# Install dependencies
npm install

# Run tests
npm test
\`\`\``;
    structure = `\`\`\`
${projectName}/
├── tests/              # Test files
├── pages/              # Page Object Models
├── utils/              # Helpers & utilities
├── qa-autopilot.config.json
└── README.md
\`\`\``;
  }

  return `# ${projectName}

> Auto-generated by **QA Autopilot** 🚀

## Configuration

| Field | Value |
|-------|-------|
| Application | ${appName} |
| URL | ${appUrl} |
| Framework | ${framework} |
| Language | ${language} |
| Reports | ${reports.length ? reports.join(', ') : 'Default'} |

## Getting Started

${quickStart}

## Project Structure

${structure}

## Generated by QA Autopilot
_${new Date().toISOString()}_
`;
}

// ── Utilities ─────────────────────────────────────────────────

function parseTestCases(raw = '') {
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, index) => {
    // Extract embedded ID marker [ID:xxx] if present (from JSON/pipeline input)
    const idMarkerMatch = line.match(/^\[ID:([^\]]+)\]\s*/);
    let id = '';
    let cleanLine = line;
    if (idMarkerMatch) {
      id = idMarkerMatch[1].trim();
      cleanLine = line.slice(idMarkerMatch[0].length);
    }

    // Extract TC prefix ID (e.g., TC001, TC00001)
    const tcMatch = cleanLine.match(/^(TC\d+)\s*:?\s*(.+)/i);
    if (tcMatch && !id) {
      id = tcMatch[1];
    }

    const match = cleanLine.match(/^(?:TC\d+\s*:?\s*|Given\s+|Scenario\s*:?\s*)?(.+)/i);
    return {
      id: id || `TC-${String(index + 1).padStart(3, '0')}`,
      title: match ? match[1].trim() : cleanLine,
      description: cleanLine,
      steps: [],
    };
  });
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  ensureDir(path.dirname(full));
  fs.writeFileSync(full, content, 'utf8');
}

function slugify(v) {
  return (v || '').trim().toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-');
}

function resolveConfiguredCredentials(opts = {}) {
  function pickCreds(source) {
    const fromNested = (source && source.credentials && typeof source.credentials === 'object') ? source.credentials : {};
    const username =
      (source && (source.locatorUsername || source.username || source.userName || source.loginUsername)) ||
      fromNested.username ||
      null;
    const password =
      (source && (source.locatorPassword || source.password || source.userPassword || source.loginPassword)) ||
      fromNested.password ||
      null;
    return (username && password) ? { username: String(username), password: String(password) } : null;
  }

  function readJsonSafe(filePath) {
    try {
      if (!fs.existsSync(filePath)) return null;
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return null;
    }
  }

  const direct = pickCreds(opts || {});
  if (direct) return direct;

  // Fallback: use the latest saved config when test cases don't include creds.
  const configsDir = path.join(__dirname, '..', 'configs');
  const preferred = [
    path.join(configsDir, 'new', 'config.json'),
    path.join(configsDir, 'config.json'),
  ];

  for (const p of preferred) {
    const parsed = readJsonSafe(p);
    const fromFile = pickCreds(parsed || {});
    if (fromFile) {
      console.log('[generator] Using credentials from config file:', p);
      return fromFile;
    }
  }

  try {
    if (fs.existsSync(configsDir)) {
      const files = fs.readdirSync(configsDir)
        .filter((f) => /^config-.*\.json$/i.test(f))
        .map((f) => ({
          file: path.join(configsDir, f),
          mtime: fs.statSync(path.join(configsDir, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const entry of files) {
        const parsed = readJsonSafe(entry.file);
        const fromFile = pickCreds(parsed || {});
        if (fromFile) {
          console.log('[generator] Using credentials from latest config file:', entry.file);
          return fromFile;
        }
      }
    }
  } catch {
    // best-effort only
  }

  return null;
}

// ── CI/CD Pipeline Generation ─────────────────────────────────────────────────

/**
 * Generate CI/CD pipeline files based on selected platform
 * @param {string} projectPath - Root path of the generated project
 * @param {string} pipeline - Pipeline type: 'github', 'azure', 'jenkins'
 * @param {string} framework - Test framework: 'playwright', 'cypress', etc.
 * @param {object} opts - Project options
 * @returns {string[]} Array of created file paths
 */
function generatePipeline(projectPath, pipeline, framework, opts) {
  const files = [];
  const pl = pipeline.toLowerCase();
  const fw = framework.toLowerCase();

  if (pl === 'github') {
    ensureDir(path.join(projectPath, '.github', 'workflows'));
    writeFile(projectPath, '.github/workflows/test.yml', githubActionsWorkflow(fw, opts));
    files.push('.github/workflows/test.yml');
  } else if (pl === 'azure') {
    writeFile(projectPath, 'azure-pipelines.yml', azureDevOpsPipeline(fw, opts));
    files.push('azure-pipelines.yml');
  } else if (pl === 'jenkins') {
    writeFile(projectPath, 'Jenkinsfile', jenkinsfile(fw, opts));
    files.push('Jenkinsfile');
  } else if (pl === 'gitlab') {
    writeFile(projectPath, '.gitlab-ci.yml', gitlabCIPipeline(fw, opts));
    files.push('.gitlab-ci.yml');
  }

  return files;
}

/**
 * GitHub Actions workflow
 */
function githubActionsWorkflow(framework, opts) {
  const { projectName } = opts;
  
  if (framework === 'playwright') {
    return `name: Playwright Tests

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  test:
    timeout-minutes: 60
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - uses: actions/setup-node@v4
      with:
        node-version: 20
        
    - name: Install dependencies
      run: npm ci
      
    - name: Install Playwright Browsers
      run: npx playwright install --with-deps
      
    - name: Run Playwright tests
      run: npx playwright test
      
    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: playwright-report
        path: playwright-report/
        retention-days: 30
`;
  } else if (framework === 'cypress') {
    return `name: Cypress Tests

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  cypress-run:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v4
    
    - uses: actions/setup-node@v4
      with:
        node-version: 20
        
    - name: Install dependencies
      run: npm ci
      
    - name: Run Cypress tests
      uses: cypress-io/github-action@v6
      with:
        browser: chrome
        
    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: cypress-screenshots
        path: cypress/screenshots/
        retention-days: 30
        
    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: cypress-videos
        path: cypress/videos/
        retention-days: 30
`;
  } else {
    // Language-aware pipeline for Selenium / generic
    const lang = (opts.language || '').toLowerCase();
    if (lang === 'java') {
      return `name: Selenium Java Tests

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v4

    - uses: actions/setup-java@v4
      with:
        distribution: temurin
        java-version: 17

    - name: Cache Maven packages
      uses: actions/cache@v4
      with:
        path: ~/.m2
        key: \${{ runner.os }}-m2-\${{ hashFiles('**/pom.xml') }}

    - name: Run tests
      run: mvn clean test

    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: test-results
        path: |
          reports/
          target/surefire-reports/
          screenshots/
        retention-days: 30
`;
    } else if (lang === 'c#') {
      return `name: Selenium C# Tests

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v4

    - uses: actions/setup-dotnet@v4
      with:
        dotnet-version: 8.0.x

    - name: Restore packages
      run: dotnet restore

    - name: Build
      run: dotnet build --no-restore

    - name: Run tests
      run: dotnet test --no-build --logger "trx;LogFileName=results.trx"

    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: test-results
        path: |
          TestResults/
          Reports/
          Screenshots/
        retention-days: 30
`;
    } else if (lang === 'python') {
      return `name: Selenium Python Tests

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v4

    - uses: actions/setup-python@v5
      with:
        python-version: '3.11'

    - name: Install dependencies
      run: |
        python -m pip install --upgrade pip
        pip install -r requirements.txt

    - name: Run tests
      run: pytest --html=reports/report.html --self-contained-html

    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: test-results
        path: |
          reports/
          screenshots/
        retention-days: 30
`;
    } else {
      return `name: Test Automation

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest

    steps:
    - uses: actions/checkout@v4

    - uses: actions/setup-node@v4
      with:
        node-version: 20

    - name: Install dependencies
      run: npm ci

    - name: Run tests
      run: npm test

    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: test-results
        path: reports/
        retention-days: 30
`;
    }
  }
}

/**
 * Azure DevOps Pipeline
 */
function azureDevOpsPipeline(framework, opts) {
  if (framework === 'playwright') {
    return `trigger:
  - main
  - master

pool:
  vmImage: 'ubuntu-latest'

steps:
- task: NodeTool@0
  inputs:
    versionSpec: '20.x'
  displayName: 'Install Node.js'

- script: npm ci
  displayName: 'Install dependencies'

- script: npx playwright install --with-deps
  displayName: 'Install Playwright Browsers'

- script: npx playwright test
  displayName: 'Run Playwright tests'
  continueOnError: true

- task: PublishTestResults@2
  inputs:
    testResultsFormat: 'JUnit'
    testResultsFiles: '**/results/*.xml'
    failTaskOnFailedTests: true
  condition: always()

- task: PublishPipelineArtifact@1
  inputs:
    targetPath: 'playwright-report'
    artifact: 'playwright-report'
    publishLocation: 'pipeline'
  condition: always()
`;
  } else if (framework === 'cypress') {
    return `trigger:
  - main
  - master

pool:
  vmImage: 'ubuntu-latest'

steps:
- task: NodeTool@0
  inputs:
    versionSpec: '20.x'
  displayName: 'Install Node.js'

- script: npm ci
  displayName: 'Install dependencies'

- script: npx cypress run --browser chrome
  displayName: 'Run Cypress tests'
  continueOnError: true

- task: PublishTestResults@2
  inputs:
    testResultsFormat: 'JUnit'
    testResultsFiles: '**/cypress/results/*.xml'
    failTaskOnFailedTests: true
  condition: always()

- task: PublishPipelineArtifact@1
  inputs:
    targetPath: 'cypress/screenshots'
    artifact: 'cypress-screenshots'
    publishLocation: 'pipeline'
  condition: always()

- task: PublishPipelineArtifact@1
  inputs:
    targetPath: 'cypress/videos'
    artifact: 'cypress-videos'
    publishLocation: 'pipeline'
  condition: always()
`;
  } else {
    const lang = (opts.language || '').toLowerCase();
    if (lang === 'java') {
      return `trigger:\n  - main\n  - master\n\npool:\n  vmImage: 'ubuntu-latest'\n\nsteps:\n- task: JavaToolInstaller@0\n  inputs:\n    versionSpec: '17'\n    jdkArchitectureOption: x64\n    jdkSourceOption: PreInstalled\n  displayName: 'Set up Java 17'\n\n- script: mvn clean test\n  displayName: 'Run tests'\n  continueOnError: true\n\n- task: PublishTestResults@2\n  inputs:\n    testResultsFormat: 'JUnit'\n    testResultsFiles: '**/target/surefire-reports/*.xml'\n    failTaskOnFailedTests: true\n  condition: always()\n\n- task: PublishPipelineArtifact@1\n  inputs:\n    targetPath: 'reports'\n    artifact: 'test-reports'\n    publishLocation: 'pipeline'\n  condition: always()\n`;
    } else if (lang === 'c#') {
      return `trigger:\n  - main\n  - master\n\npool:\n  vmImage: 'ubuntu-latest'\n\nsteps:\n- task: UseDotNet@2\n  inputs:\n    packageType: sdk\n    version: 8.0.x\n  displayName: 'Set up .NET 8'\n\n- script: dotnet restore\n  displayName: 'Restore packages'\n\n- script: dotnet test --logger "trx;LogFileName=results.trx"\n  displayName: 'Run tests'\n  continueOnError: true\n\n- task: PublishTestResults@2\n  inputs:\n    testResultsFormat: 'VSTest'\n    testResultsFiles: '**/*.trx'\n    failTaskOnFailedTests: true\n  condition: always()\n`;
    } else if (lang === 'python') {
      return `trigger:\n  - main\n  - master\n\npool:\n  vmImage: 'ubuntu-latest'\n\nsteps:\n- task: UsePythonVersion@0\n  inputs:\n    versionSpec: '3.11'\n  displayName: 'Set up Python'\n\n- script: |\n    python -m pip install --upgrade pip\n    pip install -r requirements.txt\n  displayName: 'Install dependencies'\n\n- script: pytest --html=reports/report.html --self-contained-html\n  displayName: 'Run tests'\n  continueOnError: true\n\n- task: PublishPipelineArtifact@1\n  inputs:\n    targetPath: 'reports'\n    artifact: 'test-reports'\n    publishLocation: 'pipeline'\n  condition: always()\n`;
    } else {
      return `trigger:\n  - main\n  - master\n\npool:\n  vmImage: 'ubuntu-latest'\n\nsteps:\n- task: NodeTool@0\n  inputs:\n    versionSpec: '20.x'\n  displayName: 'Install Node.js'\n\n- script: npm ci\n  displayName: 'Install dependencies'\n\n- script: npm test\n  displayName: 'Run tests'\n  continueOnError: true\n\n- task: PublishTestResults@2\n  inputs:\n    testResultsFormat: 'JUnit'\n    testResultsFiles: '**/results/*.xml'\n    failTaskOnFailedTests: true\n  condition: always()\n`;
    }
  }
}

/**
 * Jenkinsfile
 */
function jenkinsfile(framework, opts) {
  if (framework === 'playwright') {
    return `pipeline {
    agent any
    
    tools {
        nodejs 'Node-20'
    }
    
    environment {
        CI = 'true'
    }
    
    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }
        
        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }
        
        stage('Install Playwright Browsers') {
            steps {
                sh 'npx playwright install --with-deps'
            }
        }
        
        stage('Run Tests') {
            steps {
                sh 'npx playwright test'
            }
        }
    }
    
    post {
        always {
            publishHTML(target: [
                allowMissing: true,
                alwaysLinkToLastBuild: true,
                keepAll: true,
                reportDir: 'playwright-report',
                reportFiles: 'index.html',
                reportName: 'Playwright Report'
            ])
            
            archiveArtifacts artifacts: 'playwright-report/**/*', allowEmptyArchive: true
        }
        
        failure {
            echo 'Tests failed!'
        }
        
        success {
            echo 'Tests passed!'
        }
    }
}
`;
  } else if (framework === 'cypress') {
    return `pipeline {
    agent any
    
    tools {
        nodejs 'Node-20'
    }
    
    environment {
        CI = 'true'
    }
    
    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }
        
        stage('Install Dependencies') {
            steps {
                sh 'npm ci'
            }
        }
        
        stage('Run Cypress Tests') {
            steps {
                sh 'npx cypress run --browser chrome'
            }
        }
    }
    
    post {
        always {
            archiveArtifacts artifacts: 'cypress/screenshots/**/*', allowEmptyArchive: true
            archiveArtifacts artifacts: 'cypress/videos/**/*', allowEmptyArchive: true
            
            junit 'cypress/results/*.xml'
        }
        
        failure {
            echo 'Tests failed!'
        }
        
        success {
            echo 'Tests passed!'
        }
    }
}
`;
  } else {
    const lang = (opts.language || '').toLowerCase();
    if (lang === 'java') {
      return `pipeline {
    agent any
    tools { maven 'Maven-3' \n        jdk 'JDK-17' }
    environment { CI = 'true' }
    stages {
        stage('Checkout') { steps { checkout scm } }
        stage('Run Tests') { steps { sh 'mvn clean test' } }
    }
    post {
        always {
            archiveArtifacts artifacts: 'reports/**/*,screenshots/**/*', allowEmptyArchive: true
            junit '**/target/surefire-reports/*.xml'
        }
        failure { echo 'Tests failed!' }
        success { echo 'Tests passed!' }
    }
}
`;
    } else if (lang === 'c#') {
      return `pipeline {
    agent any
    environment { CI = 'true' }
    stages {
        stage('Checkout') { steps { checkout scm } }
        stage('Restore') { steps { sh 'dotnet restore' } }
        stage('Build') { steps { sh 'dotnet build --no-restore' } }
        stage('Test') { steps { sh 'dotnet test --no-build --logger "trx"' } }
    }
    post {
        always {
            archiveArtifacts artifacts: 'Reports/**/*,Screenshots/**/*', allowEmptyArchive: true
            mstest testResultsFile: '**/*.trx'
        }
        failure { echo 'Tests failed!' }
        success { echo 'Tests passed!' }
    }
}
`;
    } else if (lang === 'python') {
      return `pipeline {
    agent any
    environment { CI = 'true' }
    stages {
        stage('Checkout') { steps { checkout scm } }
        stage('Setup') { steps { sh 'pip install -r requirements.txt' } }
        stage('Test') { steps { sh 'pytest --html=reports/report.html --self-contained-html' } }
    }
    post {
        always {
            archiveArtifacts artifacts: 'reports/**/*,screenshots/**/*', allowEmptyArchive: true
            publishHTML(target: [reportDir: 'reports', reportFiles: 'report.html', reportName: 'Test Report'])
        }
        failure { echo 'Tests failed!' }
        success { echo 'Tests passed!' }
    }
}
`;
    } else {
      return `pipeline {
    agent any
    tools { nodejs 'Node-20' }
    environment { CI = 'true' }
    stages {
        stage('Checkout') { steps { checkout scm } }
        stage('Install Dependencies') { steps { sh 'npm ci' } }
        stage('Run Tests') { steps { sh 'npm test' } }
    }
    post {
        always {
            archiveArtifacts artifacts: 'reports/**/*', allowEmptyArchive: true
            junit '**/results/*.xml'
        }
        failure { echo 'Tests failed!' }
        success { echo 'Tests passed!' }
    }
}
`;
    }
  }
}

/**
 * GitLab CI Pipeline
 */
function gitlabCIPipeline(framework, opts) {
  if (framework === 'playwright') {
    return `image: mcr.microsoft.com/playwright:v1.59.1-jammy

stages:
  - test

variables:
  npm_config_cache: "$CI_PROJECT_DIR/.npm"

cache:
  paths:
    - .npm/
    - node_modules/

test:
  stage: test
  script:
    - npm ci
    - npx playwright test
  artifacts:
    when: always
    paths:
      - playwright-report/
    expire_in: 1 week
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
`;
  } else if (framework === 'cypress') {
    return `image: cypress/browsers:node-20.9.0-chrome-118.0.5993.88-1-ff-118.0.2-edge-118.0.2088.46-1

stages:
  - test

variables:
  npm_config_cache: "$CI_PROJECT_DIR/.npm"

cache:
  paths:
    - .npm/
    - node_modules/

test:
  stage: test
  script:
    - npm ci
    - npx cypress run --browser chrome
  artifacts:
    when: always
    paths:
      - cypress/screenshots/
      - cypress/videos/
    expire_in: 1 week
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
`;
  } else {
    const lang = (opts.language || '').toLowerCase();
    if (lang === 'java') {
      return `image: maven:3.9-eclipse-temurin-17\n\nstages:\n  - test\n\ncache:\n  paths:\n    - .m2/repository\n\nvariables:\n  MAVEN_OPTS: "-Dmaven.repo.local=$CI_PROJECT_DIR/.m2/repository"\n\ntest:\n  stage: test\n  script:\n    - mvn clean test\n  artifacts:\n    when: always\n    paths:\n      - reports/\n      - target/surefire-reports/\n      - screenshots/\n    expire_in: 1 week\n    reports:\n      junit: target/surefire-reports/*.xml\n  rules:\n    - if: $CI_PIPELINE_SOURCE == "merge_request_event"\n    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH\n`;
    } else if (lang === 'c#') {
      return `image: mcr.microsoft.com/dotnet/sdk:8.0\n\nstages:\n  - test\n\ntest:\n  stage: test\n  script:\n    - dotnet restore\n    - dotnet test --logger "trx;LogFileName=results.trx"\n  artifacts:\n    when: always\n    paths:\n      - TestResults/\n      - Reports/\n      - Screenshots/\n    expire_in: 1 week\n  rules:\n    - if: $CI_PIPELINE_SOURCE == "merge_request_event"\n    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH\n`;
    } else if (lang === 'python') {
      return `image: python:3.11\n\nstages:\n  - test\n\ncache:\n  paths:\n    - .pip/\n\nvariables:\n  PIP_CACHE_DIR: "$CI_PROJECT_DIR/.pip"\n\ntest:\n  stage: test\n  script:\n    - pip install -r requirements.txt\n    - pytest --html=reports/report.html --self-contained-html\n  artifacts:\n    when: always\n    paths:\n      - reports/\n      - screenshots/\n    expire_in: 1 week\n  rules:\n    - if: $CI_PIPELINE_SOURCE == "merge_request_event"\n    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH\n`;
    } else {
      return `image: node:20\n\nstages:\n  - test\n\nvariables:\n  npm_config_cache: "$CI_PROJECT_DIR/.npm"\n\ncache:\n  paths:\n    - .npm/\n    - node_modules/\n\ntest:\n  stage: test\n  script:\n    - npm ci\n    - npm test\n  artifacts:\n    when: always\n    paths:\n      - reports/\n    expire_in: 1 week\n  rules:\n    - if: $CI_PIPELINE_SOURCE == "merge_request_event"\n    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH\n`;
    }
  }
}

// ── Push to Repository ────────────────────────────────────────────────────────

/**
 * Initialize git and push generated project to remote repository
 * @param {string} projectPath - Path to generated project
 * @param {object} opts - Options containing repoUrl, repoBranch, repoToken
 * @returns {object} Result with success status and message
 */
async function pushToRepository(projectPath, opts) {
  const { repoUrl, repoBranch = 'main', repoToken } = opts;
  
  if (!repoUrl || !repoToken) {
    return { success: false, message: 'Repository URL and token are required' };
  }

  try {
    // Parse repo URL to inject token for authentication
    const urlObj = new URL(repoUrl);
    let authenticatedUrl;
    
    if (urlObj.hostname.includes('github.com')) {
      // GitHub: https://token@github.com/user/repo.git
      authenticatedUrl = `https://${repoToken}@${urlObj.hostname}${urlObj.pathname}`;
    } else if (urlObj.hostname.includes('dev.azure.com')) {
      // Azure DevOps: https://token@dev.azure.com/org/project/_git/repo
      authenticatedUrl = `https://${repoToken}@${urlObj.hostname}${urlObj.pathname}`;
    } else {
      // Generic: try basic token auth
      authenticatedUrl = `https://${repoToken}@${urlObj.hostname}${urlObj.pathname}`;
    }

    const execOptions = { cwd: projectPath, stdio: 'pipe', encoding: 'utf8' };

    // Initialize git repository
    execSync('git init', execOptions);
    
    // Configure git user (use generic for automation)
    execSync('git config user.email "autoplaypilot@zenseai.com"', execOptions);
    execSync('git config user.name "Auto-PlayPilot"', execOptions);
    
    // Add all files
    execSync('git add .', execOptions);
    
    // Commit
    execSync('git commit -m "Initial test automation framework - Generated by Auto-PlayPilot"', execOptions);
    
    // Rename branch to target branch
    execSync(`git branch -M ${repoBranch}`, execOptions);
    
    // Add remote and push
    execSync(`git remote add origin ${authenticatedUrl}`, execOptions);
    execSync(`git push -u origin ${repoBranch} --force`, execOptions);

    return { 
      success: true, 
      message: `Successfully pushed to ${repoUrl} on branch ${repoBranch}`,
      repoUrl,
      branch: repoBranch,
    };
  } catch (error) {
    console.error('[pushToRepository] Error:', error.message);
    return { 
      success: false, 
      message: `Failed to push to repository: ${error.message}`,
      error: error.message,
    };
  }
}

// ══════════════════════════════════════════════════════════════
// ── JAVA SELENIUM TEMPLATE FUNCTIONS ─────────────────────────
// ══════════════════════════════════════════════════════════════

function seleniumJavaPom(opts, useCucumber) {
  const projName = opts.projectName || 'selenium-automation';
  const reports = opts.reports || [];
  const hasExtent = reports.some(r => r.toLowerCase().includes('extent'));
  const hasAllure = reports.some(r => r.toLowerCase() === 'allure');
  let deps = `
    <!-- Selenium -->
    <dependency>
      <groupId>org.seleniumhq.selenium</groupId>
      <artifactId>selenium-java</artifactId>
      <version>4.27.0</version>
    </dependency>
    <!-- WebDriverManager -->
    <dependency>
      <groupId>io.github.bonigarcia</groupId>
      <artifactId>webdrivermanager</artifactId>
      <version>5.9.2</version>
    </dependency>`;
  if (!useCucumber) {
    deps += `
    <!-- TestNG -->
    <dependency>
      <groupId>org.testng</groupId>
      <artifactId>testng</artifactId>
      <version>7.10.2</version>
      <scope>test</scope>
    </dependency>`;
  }
  if (useCucumber) {
    deps += `
    <!-- Cucumber -->
    <dependency>
      <groupId>io.cucumber</groupId>
      <artifactId>cucumber-java</artifactId>
      <version>7.20.1</version>
    </dependency>
    <dependency>
      <groupId>io.cucumber</groupId>
      <artifactId>cucumber-testng</artifactId>
      <version>7.20.1</version>
    </dependency>`;
  }
  if (hasExtent || useCucumber) {
    deps += `
    <!-- Extent Reports -->
    <dependency>
      <groupId>com.aventstack</groupId>
      <artifactId>extentreports</artifactId>
      <version>5.1.2</version>
    </dependency>`;
    if (useCucumber) {
      deps += `
    <dependency>
      <groupId>tech.grasshopper</groupId>
      <artifactId>extentreports-cucumber7-adapter</artifactId>
      <version>1.14.0</version>
    </dependency>`;
    }
  }
  if (hasAllure) {
    deps += `
    <!-- Allure -->
    <dependency>
      <groupId>io.qameta.allure</groupId>
      <artifactId>allure-testng</artifactId>
      <version>2.25.0</version>
    </dependency>`;
  }
  deps += `
    <!-- Logging -->
    <dependency>
      <groupId>org.apache.logging.log4j</groupId>
      <artifactId>log4j-core</artifactId>
      <version>2.24.3</version>
    </dependency>
    <dependency>
      <groupId>org.apache.logging.log4j</groupId>
      <artifactId>log4j-api</artifactId>
      <version>2.24.3</version>
    </dependency>
    <!-- JSON parsing -->
    <dependency>
      <groupId>com.google.code.gson</groupId>
      <artifactId>gson</artifactId>
      <version>2.11.0</version>
    </dependency>
    <!-- Faker for test data -->
    <dependency>
      <groupId>com.github.javafaker</groupId>
      <artifactId>javafaker</artifactId>
      <version>1.0.2</version>
    </dependency>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.automation</groupId>
  <artifactId>${projName}</artifactId>
  <version>1.0-SNAPSHOT</version>
  <packaging>jar</packaging>
  <name>${projName}</name>

  <properties>
    <maven.compiler.source>17</maven.compiler.source>
    <maven.compiler.target>17</maven.compiler.target>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>

  <dependencies>${deps}
  </dependencies>

  <build>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.2.5</version>
        <configuration>
          ${useCucumber ? '<suiteXmlFiles><suiteXmlFile>testng.xml</suiteXmlFile></suiteXmlFiles>' : '<suiteXmlFiles><suiteXmlFile>testng.xml</suiteXmlFile></suiteXmlFiles>'}
        </configuration>
      </plugin>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-compiler-plugin</artifactId>
        <version>3.13.0</version>
        <configuration>
          <source>17</source>
          <target>17</target>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>
`;
}

function seleniumJavaConfig(url) {
  return `# Application Configuration
base.url=${url}
browser=chrome
implicit.wait=10
explicit.wait=15
page.load.timeout=30

# Browser Options
headless=false
maximize=true

# Screenshot Settings
screenshot.on.failure=true
screenshot.path=screenshots/

# Report Settings
report.path=reports/
`;
}

function seleniumJavaLog4j2() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Configuration status="WARN">
  <Appenders>
    <Console name="Console" target="SYSTEM_OUT">
      <PatternLayout pattern="%d{yyyy-MM-dd HH:mm:ss} [%t] %-5level %logger{36} - %msg%n"/>
    </Console>
    <RollingFile name="File" fileName="logs/automation.log"
                 filePattern="logs/automation-%d{yyyy-MM-dd}-%i.log.gz">
      <PatternLayout pattern="%d{yyyy-MM-dd HH:mm:ss} [%t] %-5level %logger{36} - %msg%n"/>
      <Policies>
        <SizeBasedTriggeringPolicy size="10MB"/>
      </Policies>
      <DefaultRolloverStrategy max="5"/>
    </RollingFile>
  </Appenders>
  <Loggers>
    <Root level="info">
      <AppenderRef ref="Console"/>
      <AppenderRef ref="File"/>
    </Root>
  </Loggers>
</Configuration>
`;
}

function seleniumJavaConfigReader() {
  return `package com.automation.config;

import java.io.FileInputStream;
import java.io.IOException;
import java.util.Properties;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

/**
 * Reads configuration properties from config.properties file.
 * Provides centralised access to all configuration values.
 */
public class ConfigReader {
    private static final Logger logger = LogManager.getLogger(ConfigReader.class);
    private static Properties properties;

    static {
        try {
            properties = new Properties();
            FileInputStream fis = new FileInputStream("src/test/resources/config.properties");
            properties.load(fis);
            fis.close();
            logger.info("Configuration loaded successfully");
        } catch (IOException e) {
            logger.error("Failed to load config.properties", e);
            throw new RuntimeException("Could not load config.properties", e);
        }
    }

    public static String get(String key) {
        String value = System.getProperty(key);
        if (value != null) return value;
        return properties.getProperty(key);
    }

    public static String get(String key, String defaultValue) {
        String value = get(key);
        return value != null ? value : defaultValue;
    }

    public static int getInt(String key, int defaultValue) {
        String value = get(key);
        try { return value != null ? Integer.parseInt(value) : defaultValue; }
        catch (NumberFormatException e) { return defaultValue; }
    }

    public static boolean getBoolean(String key, boolean defaultValue) {
        String value = get(key);
        return value != null ? Boolean.parseBoolean(value) : defaultValue;
    }
}
`;
}

function seleniumJavaDriverManager() {
  return `package com.automation.drivers;

import io.github.bonigarcia.wdm.WebDriverManager;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.chrome.ChromeOptions;
import org.openqa.selenium.firefox.FirefoxDriver;
import org.openqa.selenium.firefox.FirefoxOptions;
import org.openqa.selenium.edge.EdgeDriver;
import org.openqa.selenium.edge.EdgeOptions;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import com.automation.config.ConfigReader;

import java.time.Duration;

/**
 * Thread-safe WebDriver manager using ThreadLocal for parallel execution.
 */
public class DriverManager {
    private static final Logger logger = LogManager.getLogger(DriverManager.class);
    private static final ThreadLocal<WebDriver> driver = new ThreadLocal<>();

    public static WebDriver getDriver() {
        return driver.get();
    }

    public static void initDriver() {
        initDriver(ConfigReader.get("browser", "chrome"));
    }

    public static void initDriver(String browser) {
        if (driver.get() != null) return;
        logger.info("Initialising {} browser", browser);

        WebDriver webDriver;
        boolean headless = ConfigReader.getBoolean("headless", false);

        switch (browser.toLowerCase()) {
            case "firefox":
                WebDriverManager.firefoxdriver().setup();
                FirefoxOptions ffOpts = new FirefoxOptions();
                if (headless) ffOpts.addArguments("--headless");
                webDriver = new FirefoxDriver(ffOpts);
                break;
            case "edge":
                WebDriverManager.edgedriver().setup();
                EdgeOptions edgeOpts = new EdgeOptions();
                if (headless) edgeOpts.addArguments("--headless");
                webDriver = new EdgeDriver(edgeOpts);
                break;
            default:
                WebDriverManager.chromedriver().setup();
                ChromeOptions chromeOpts = new ChromeOptions();
                if (headless) chromeOpts.addArguments("--headless=new");
                chromeOpts.addArguments("--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage");
                webDriver = new ChromeDriver(chromeOpts);
                break;
        }

        int implicitWait = ConfigReader.getInt("implicit.wait", 10);
        int pageLoad = ConfigReader.getInt("page.load.timeout", 30);
        webDriver.manage().timeouts().implicitlyWait(Duration.ofSeconds(implicitWait));
        webDriver.manage().timeouts().pageLoadTimeout(Duration.ofSeconds(pageLoad));
        if (ConfigReader.getBoolean("maximize", true)) webDriver.manage().window().maximize();

        driver.set(webDriver);
        logger.info("{} browser initialised successfully", browser);
    }

    public static void quitDriver() {
        WebDriver d = driver.get();
        if (d != null) {
            logger.info("Quitting browser");
            d.quit();
            driver.remove();
        }
    }
}
`;
}

function seleniumJavaBasePage() {
  return `package com.automation.pages;

import org.openqa.selenium.*;
import org.openqa.selenium.interactions.Actions;
import org.openqa.selenium.support.PageFactory;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.Select;
import org.openqa.selenium.support.ui.WebDriverWait;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import com.automation.drivers.DriverManager;

import java.time.Duration;
import java.util.List;

/**
 * Base page object with reusable Selenium helper methods.
 * All page objects should extend this class.
 */
public class BasePage {
    protected static final Logger logger = LogManager.getLogger(BasePage.class);
    protected WebDriver driver;
    protected WebDriverWait wait;

    public BasePage() {
        this.driver = DriverManager.getDriver();
        this.wait = new WebDriverWait(driver, Duration.ofSeconds(15));
        PageFactory.initElements(driver, this);
    }

    // ── Navigation ─────────────────────────────────────────────
    public void navigateTo(String url) {
        driver.get(url);
        logger.info("Navigated to: {}", url);
    }

    public String getPageTitle() { return driver.getTitle(); }
    public String getCurrentUrl() { return driver.getCurrentUrl(); }

    // ── Click ──────────────────────────────────────────────────
    public void click(By locator) {
        waitForClickable(locator).click();
        logger.info("Clicked element: {}", locator);
    }

    // ── Input ──────────────────────────────────────────────────
    public void type(By locator, String text) {
        WebElement el = waitForVisible(locator);
        el.clear();
        el.sendKeys(text);
        logger.info("Typed '{}' into: {}", text, locator);
    }

    // ── Read ───────────────────────────────────────────────────
    public String getText(By locator) {
        return waitForVisible(locator).getText();
    }

    public String getAttribute(By locator, String attr) {
        return waitForVisible(locator).getAttribute(attr);
    }

    // ── Visibility ─────────────────────────────────────────────
    public boolean isDisplayed(By locator) {
        try { return driver.findElement(locator).isDisplayed(); }
        catch (NoSuchElementException e) { return false; }
    }

    public boolean isEnabled(By locator) { return driver.findElement(locator).isEnabled(); }

    // ── Dropdowns ──────────────────────────────────────────────
    public void selectByVisibleText(By locator, String text) {
        new Select(waitForVisible(locator)).selectByVisibleText(text);
    }

    public void selectByValue(By locator, String value) {
        new Select(waitForVisible(locator)).selectByValue(value);
    }

    // ── Waits ──────────────────────────────────────────────────
    public WebElement waitForVisible(By locator) {
        return wait.until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public WebElement waitForClickable(By locator) {
        return wait.until(ExpectedConditions.elementToBeClickable(locator));
    }

    public boolean waitForInvisible(By locator) {
        return wait.until(ExpectedConditions.invisibilityOfElementLocated(locator));
    }

    // ── Actions ────────────────────────────────────────────────
    public void hover(By locator) {
        new Actions(driver).moveToElement(driver.findElement(locator)).perform();
    }

    public void doubleClick(By locator) {
        new Actions(driver).doubleClick(driver.findElement(locator)).perform();
    }

    public void rightClick(By locator) {
        new Actions(driver).contextClick(driver.findElement(locator)).perform();
    }

    // ── JavaScript ─────────────────────────────────────────────
    public Object executeJs(String script, Object... args) {
        return ((JavascriptExecutor) driver).executeScript(script, args);
    }

    public void scrollToElement(By locator) {
        executeJs("arguments[0].scrollIntoView({behavior:'smooth',block:'center'});", driver.findElement(locator));
    }

    // ── Frames / Windows ───────────────────────────────────────
    public void switchToFrame(By locator) { driver.switchTo().frame(driver.findElement(locator)); }
    public void switchToDefaultContent() { driver.switchTo().defaultContent(); }

    // ── Alerts ─────────────────────────────────────────────────
    public void acceptAlert() { driver.switchTo().alert().accept(); }
    public void dismissAlert() { driver.switchTo().alert().dismiss(); }
    public String getAlertText() { return driver.switchTo().alert().getText(); }

    // ── Collections ────────────────────────────────────────────
    public List<WebElement> findElements(By locator) { return driver.findElements(locator); }
    public int getElementCount(By locator) { return findElements(locator).size(); }
}
`;
}

function seleniumJavaWaitHelper() {
  return `package com.automation.utils;

import org.openqa.selenium.*;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.FluentWait;
import org.openqa.selenium.support.ui.WebDriverWait;
import com.automation.drivers.DriverManager;

import java.time.Duration;
import java.util.function.Function;

/**
 * Advanced wait utilities for Selenium tests.
 */
public class WaitHelper {

    public static WebElement waitForVisible(By locator, int timeoutSec) {
        return new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSec))
                .until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public static WebElement waitForClickable(By locator, int timeoutSec) {
        return new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSec))
                .until(ExpectedConditions.elementToBeClickable(locator));
    }

    public static boolean waitForInvisible(By locator, int timeoutSec) {
        return new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSec))
                .until(ExpectedConditions.invisibilityOfElementLocated(locator));
    }

    public static boolean waitForUrlContains(String urlPart, int timeoutSec) {
        return new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSec))
                .until(ExpectedConditions.urlContains(urlPart));
    }

    public static void waitForPageLoad(int timeoutSec) {
        new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSec)).until(
            d -> ((JavascriptExecutor) d).executeScript("return document.readyState").equals("complete"));
    }

    public static <V> V fluentWait(Function<WebDriver, V> condition, int timeoutSec, int pollMs) {
        return new FluentWait<>(DriverManager.getDriver())
                .withTimeout(Duration.ofSeconds(timeoutSec))
                .pollingEvery(Duration.ofMillis(pollMs))
                .ignoring(NoSuchElementException.class)
                .ignoring(StaleElementReferenceException.class)
                .until(condition);
    }
}
`;
}

function seleniumJavaScreenshotHelper() {
  return `package com.automation.utils;

import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import com.automation.drivers.DriverManager;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * Screenshot utilities for capturing test evidence.
 */
public class ScreenshotHelper {
    private static final Logger logger = LogManager.getLogger(ScreenshotHelper.class);

    public static String capture(String testName) {
        try {
            String timestamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss"));
            String fileName = testName.replaceAll("[^a-zA-Z0-9]", "_") + "_" + timestamp + ".png";
            Path destDir = Paths.get("screenshots");
            Files.createDirectories(destDir);
            File src = ((TakesScreenshot) DriverManager.getDriver()).getScreenshotAs(OutputType.FILE);
            Path dest = destDir.resolve(fileName);
            Files.copy(src.toPath(), dest);
            logger.info("Screenshot saved: {}", dest);
            return dest.toString();
        } catch (IOException e) {
            logger.error("Failed to capture screenshot", e);
            return null;
        }
    }

    public static String captureAsBase64() {
        return ((TakesScreenshot) DriverManager.getDriver()).getScreenshotAs(OutputType.BASE64);
    }
}
`;
}

function seleniumJavaElementHelper() {
  return `package com.automation.utils;

import org.openqa.selenium.*;
import org.openqa.selenium.interactions.Actions;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.Select;
import org.openqa.selenium.support.ui.WebDriverWait;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import com.automation.drivers.DriverManager;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Comprehensive element interaction helper with logging and error handling.
 * Provides reusable methods for all common Selenium interactions.
 */
public class ElementHelper {
    private static final Logger logger = LogManager.getLogger(ElementHelper.class);
    private static final int DEFAULT_TIMEOUT = 15;

    private static WebDriver driver() { return DriverManager.getDriver(); }

    private static WebDriverWait wait() {
        return new WebDriverWait(driver(), Duration.ofSeconds(DEFAULT_TIMEOUT));
    }

    private static WebDriverWait wait(int seconds) {
        return new WebDriverWait(driver(), Duration.ofSeconds(seconds));
    }

    // ══════════════════════════════════════════════════════════
    // ── CLICK ACTIONS ────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Click an element after waiting for it to be clickable. */
    public static void click(By locator) {
        try {
            wait().until(ExpectedConditions.elementToBeClickable(locator)).click();
            logger.info("Clicked element: {}", locator);
        } catch (TimeoutException e) {
            logger.error("Element not clickable within timeout: {}", locator);
            throw new RuntimeException("Element not clickable: " + locator, e);
        } catch (ElementClickInterceptedException e) {
            logger.warn("Click intercepted on {}. Trying JS click.", locator);
            jsClick(locator);
        } catch (Exception e) {
            logger.error("Failed to click element: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Click failed on: " + locator, e);
        }
    }

    /** Click an element using JavaScript (for obscured elements). */
    public static void jsClick(By locator) {
        try {
            WebElement el = driver().findElement(locator);
            ((JavascriptExecutor) driver()).executeScript("arguments[0].click();", el);
            logger.info("JS-clicked element: {}", locator);
        } catch (Exception e) {
            logger.error("JS click failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("JS click failed on: " + locator, e);
        }
    }

    /** Double-click an element. */
    public static void doubleClick(By locator) {
        try {
            WebElement el = wait().until(ExpectedConditions.elementToBeClickable(locator));
            new Actions(driver()).doubleClick(el).perform();
            logger.info("Double-clicked element: {}", locator);
        } catch (Exception e) {
            logger.error("Double-click failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Double-click failed on: " + locator, e);
        }
    }

    /** Right-click (context click) an element. */
    public static void rightClick(By locator) {
        try {
            WebElement el = wait().until(ExpectedConditions.elementToBeClickable(locator));
            new Actions(driver()).contextClick(el).perform();
            logger.info("Right-clicked element: {}", locator);
        } catch (Exception e) {
            logger.error("Right-click failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Right-click failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TEXT INPUT ────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Clear field and type text. */
    public static void clearAndType(By locator, String text) {
        try {
            WebElement el = wait().until(ExpectedConditions.visibilityOfElementLocated(locator));
            el.clear();
            el.sendKeys(text);
            logger.info("Typed '{}' into: {}", text, locator);
        } catch (Exception e) {
            logger.error("Failed to type into: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Type failed on: " + locator, e);
        }
    }

    /** Clear field and type using JavaScript (for non-standard inputs). */
    public static void jsClearAndType(By locator, String text) {
        try {
            WebElement el = driver().findElement(locator);
            ((JavascriptExecutor) driver()).executeScript(
                    "arguments[0].value='';", el);
            el.sendKeys(text);
            logger.info("JS-typed '{}' into: {}", text, locator);
        } catch (Exception e) {
            logger.error("JS type failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("JS type failed on: " + locator, e);
        }
    }

    /** Send keyboard keys to an element. */
    public static void sendKeys(By locator, CharSequence... keys) {
        try {
            wait().until(ExpectedConditions.visibilityOfElementLocated(locator)).sendKeys(keys);
            logger.info("Sent keys to: {}", locator);
        } catch (Exception e) {
            logger.error("SendKeys failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("SendKeys failed on: " + locator, e);
        }
    }

    /** Clear the input field. */
    public static void clearField(By locator) {
        try {
            wait().until(ExpectedConditions.visibilityOfElementLocated(locator)).clear();
            logger.info("Cleared field: {}", locator);
        } catch (Exception e) {
            logger.error("Clear failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Clear failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TEXT / ATTRIBUTE READING ──────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Get visible text of an element. */
    public static String getText(By locator) {
        try {
            String text = wait().until(ExpectedConditions.visibilityOfElementLocated(locator)).getText();
            logger.info("Got text '{}' from: {}", text, locator);
            return text;
        } catch (Exception e) {
            logger.error("getText failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("getText failed on: " + locator, e);
        }
    }

    /** Get the value of an attribute. */
    public static String getAttribute(By locator, String attribute) {
        try {
            String val = driver().findElement(locator).getAttribute(attribute);
            logger.info("Got attribute '{}={}' from: {}", attribute, val, locator);
            return val;
        } catch (Exception e) {
            logger.error("getAttribute('{}') failed on: {} — {}", attribute, locator, e.getMessage());
            throw new RuntimeException("getAttribute failed on: " + locator, e);
        }
    }

    /** Get the CSS property value. */
    public static String getCssValue(By locator, String property) {
        try {
            return driver().findElement(locator).getCssValue(property);
        } catch (Exception e) {
            logger.error("getCssValue('{}') failed on: {} — {}", property, locator, e.getMessage());
            throw new RuntimeException("getCssValue failed on: " + locator, e);
        }
    }

    /** Get the tag name of an element. */
    public static String getTagName(By locator) {
        try {
            return driver().findElement(locator).getTagName();
        } catch (Exception e) {
            logger.error("getTagName failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("getTagName failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── ELEMENT STATE CHECKS ─────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Check if element is displayed (no exception on missing). */
    public static boolean isDisplayed(By locator) {
        try {
            boolean displayed = driver().findElement(locator).isDisplayed();
            logger.debug("isDisplayed({}) = {}", locator, displayed);
            return displayed;
        } catch (NoSuchElementException e) {
            logger.debug("Element not found for isDisplayed: {}", locator);
            return false;
        } catch (StaleElementReferenceException e) {
            logger.debug("Stale element for isDisplayed: {}", locator);
            return false;
        }
    }

    /** Check if element is enabled. */
    public static boolean isEnabled(By locator) {
        try {
            return driver().findElement(locator).isEnabled();
        } catch (NoSuchElementException e) {
            logger.debug("Element not found for isEnabled: {}", locator);
            return false;
        }
    }

    /** Check if checkbox/radio is selected. */
    public static boolean isSelected(By locator) {
        try {
            return driver().findElement(locator).isSelected();
        } catch (NoSuchElementException e) {
            logger.debug("Element not found for isSelected: {}", locator);
            return false;
        }
    }

    /** Check if element exists in the DOM. */
    public static boolean isPresent(By locator) {
        try {
            driver().findElement(locator);
            return true;
        } catch (NoSuchElementException e) {
            return false;
        }
    }

    /** Get count of elements matching locator. */
    public static int getElementCount(By locator) {
        try {
            return driver().findElements(locator).size();
        } catch (Exception e) {
            logger.error("getElementCount failed on: {} — {}", locator, e.getMessage());
            return 0;
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── DROPDOWNS / SELECT ───────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Select dropdown option by visible text. */
    public static void selectDropdownByText(By locator, String text) {
        try {
            new Select(wait().until(ExpectedConditions.visibilityOfElementLocated(locator)))
                    .selectByVisibleText(text);
            logger.info("Selected dropdown text '{}' on: {}", text, locator);
        } catch (Exception e) {
            logger.error("selectDropdownByText('{}') failed on: {} — {}", text, locator, e.getMessage());
            throw new RuntimeException("Dropdown select by text failed on: " + locator, e);
        }
    }

    /** Select dropdown option by value attribute. */
    public static void selectDropdownByValue(By locator, String value) {
        try {
            new Select(wait().until(ExpectedConditions.visibilityOfElementLocated(locator)))
                    .selectByValue(value);
            logger.info("Selected dropdown value '{}' on: {}", value, locator);
        } catch (Exception e) {
            logger.error("selectDropdownByValue('{}') failed on: {} — {}", value, locator, e.getMessage());
            throw new RuntimeException("Dropdown select by value failed on: " + locator, e);
        }
    }

    /** Select dropdown option by index. */
    public static void selectDropdownByIndex(By locator, int index) {
        try {
            new Select(wait().until(ExpectedConditions.visibilityOfElementLocated(locator)))
                    .selectByIndex(index);
            logger.info("Selected dropdown index {} on: {}", index, locator);
        } catch (Exception e) {
            logger.error("selectDropdownByIndex({}) failed on: {} — {}", index, locator, e.getMessage());
            throw new RuntimeException("Dropdown select by index failed on: " + locator, e);
        }
    }

    /** Get all dropdown option texts. */
    public static List<String> getAllDropdownOptions(By locator) {
        try {
            List<String> options = new Select(driver().findElement(locator)).getOptions()
                    .stream().map(WebElement::getText).collect(Collectors.toList());
            logger.info("Got {} dropdown options from: {}", options.size(), locator);
            return options;
        } catch (Exception e) {
            logger.error("getAllDropdownOptions failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("getAllDropdownOptions failed on: " + locator, e);
        }
    }

    /** Get currently selected dropdown option text. */
    public static String getSelectedDropdownText(By locator) {
        try {
            return new Select(driver().findElement(locator)).getFirstSelectedOption().getText();
        } catch (Exception e) {
            logger.error("getSelectedDropdownText failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("getSelectedDropdownText failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── CHECKBOXES & RADIO BUTTONS ───────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Set checkbox to checked or unchecked. */
    public static void setCheckbox(By locator, boolean check) {
        try {
            WebElement cb = wait().until(ExpectedConditions.elementToBeClickable(locator));
            if (cb.isSelected() != check) {
                cb.click();
                logger.info("Checkbox {} set to: {}", locator, check);
            } else {
                logger.debug("Checkbox {} already in desired state: {}", locator, check);
            }
        } catch (Exception e) {
            logger.error("setCheckbox failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("setCheckbox failed on: " + locator, e);
        }
    }

    /** Select a radio button. */
    public static void selectRadio(By locator) {
        try {
            WebElement radio = wait().until(ExpectedConditions.elementToBeClickable(locator));
            if (!radio.isSelected()) {
                radio.click();
                logger.info("Selected radio button: {}", locator);
            }
        } catch (Exception e) {
            logger.error("selectRadio failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("selectRadio failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── MOUSE / HOVER / DRAG ─────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Hover over an element. */
    public static void hover(By locator) {
        try {
            WebElement el = wait().until(ExpectedConditions.visibilityOfElementLocated(locator));
            new Actions(driver()).moveToElement(el).perform();
            logger.info("Hovered on: {}", locator);
        } catch (Exception e) {
            logger.error("Hover failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("Hover failed on: " + locator, e);
        }
    }

    /** Drag element from source to target. */
    public static void dragAndDrop(By source, By target) {
        try {
            WebElement src = driver().findElement(source);
            WebElement tgt = driver().findElement(target);
            new Actions(driver()).dragAndDrop(src, tgt).perform();
            logger.info("Dragged from {} to {}", source, target);
        } catch (Exception e) {
            logger.error("Drag-and-drop failed from {} to {} — {}", source, target, e.getMessage());
            throw new RuntimeException("DragAndDrop failed", e);
        }
    }

    /** Drag element by pixel offset. */
    public static void dragAndDropByOffset(By locator, int xOffset, int yOffset) {
        try {
            WebElement el = driver().findElement(locator);
            new Actions(driver()).dragAndDropBy(el, xOffset, yOffset).perform();
            logger.info("Dragged {} by ({}, {})", locator, xOffset, yOffset);
        } catch (Exception e) {
            logger.error("DragAndDropByOffset failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("DragAndDropByOffset failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── SCROLLING ────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Scroll element into view (center). */
    public static void scrollToElement(By locator) {
        try {
            WebElement el = driver().findElement(locator);
            ((JavascriptExecutor) driver()).executeScript(
                    "arguments[0].scrollIntoView({behavior:'smooth',block:'center'});", el);
            logger.info("Scrolled to element: {}", locator);
        } catch (Exception e) {
            logger.error("scrollToElement failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("scrollToElement failed on: " + locator, e);
        }
    }

    /** Scroll page to top. */
    public static void scrollToTop() {
        try {
            ((JavascriptExecutor) driver()).executeScript("window.scrollTo(0, 0);");
            logger.info("Scrolled to top of page");
        } catch (Exception e) {
            logger.error("scrollToTop failed — {}", e.getMessage());
        }
    }

    /** Scroll page to bottom. */
    public static void scrollToBottom() {
        try {
            ((JavascriptExecutor) driver()).executeScript("window.scrollTo(0, document.body.scrollHeight);");
            logger.info("Scrolled to bottom of page");
        } catch (Exception e) {
            logger.error("scrollToBottom failed — {}", e.getMessage());
        }
    }

    /** Scroll by pixel amount. */
    public static void scrollByPixels(int x, int y) {
        try {
            ((JavascriptExecutor) driver()).executeScript("window.scrollBy(" + x + "," + y + ");");
            logger.info("Scrolled by ({}, {})", x, y);
        } catch (Exception e) {
            logger.error("scrollByPixels failed — {}", e.getMessage());
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── FILE UPLOAD ──────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Upload a file via file input element. */
    public static void uploadFile(By locator, String filePath) {
        try {
            driver().findElement(locator).sendKeys(filePath);
            logger.info("Uploaded file '{}' to: {}", filePath, locator);
        } catch (Exception e) {
            logger.error("uploadFile failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("File upload failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TABLES ───────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Get the number of rows in a table. */
    public static int getTableRowCount(By tableLocator) {
        try {
            int count = driver().findElement(tableLocator).findElements(By.tagName("tr")).size();
            logger.info("Table {} has {} rows", tableLocator, count);
            return count;
        } catch (Exception e) {
            logger.error("getTableRowCount failed on: {} — {}", tableLocator, e.getMessage());
            throw new RuntimeException("getTableRowCount failed on: " + tableLocator, e);
        }
    }

    /** Get the number of columns in first row. */
    public static int getTableColumnCount(By tableLocator) {
        try {
            WebElement firstRow = driver().findElement(tableLocator).findElement(By.tagName("tr"));
            int cols = firstRow.findElements(By.tagName("th")).size();
            if (cols == 0) cols = firstRow.findElements(By.tagName("td")).size();
            logger.info("Table {} has {} columns", tableLocator, cols);
            return cols;
        } catch (Exception e) {
            logger.error("getTableColumnCount failed on: {} — {}", tableLocator, e.getMessage());
            throw new RuntimeException("getTableColumnCount failed on: " + tableLocator, e);
        }
    }

    /** Get cell text by row and column index (0-based). */
    public static String getTableCellText(By tableLocator, int row, int col) {
        try {
            List<WebElement> rows = driver().findElement(tableLocator).findElements(By.tagName("tr"));
            List<WebElement> cells = rows.get(row).findElements(By.tagName("td"));
            if (cells.isEmpty()) cells = rows.get(row).findElements(By.tagName("th"));
            String text = cells.get(col).getText();
            logger.info("Table cell [{},{}] = '{}'", row, col, text);
            return text;
        } catch (IndexOutOfBoundsException e) {
            logger.error("Table cell index out of bounds: [{},{}] on {}", row, col, tableLocator);
            throw new RuntimeException("Table cell out of bounds: [" + row + "," + col + "]", e);
        } catch (Exception e) {
            logger.error("getTableCellText failed on: {} — {}", tableLocator, e.getMessage());
            throw new RuntimeException("getTableCellText failed on: " + tableLocator, e);
        }
    }

    /** Get all text from a table column by column index (0-based, skips header). */
    public static List<String> getTableColumnTexts(By tableLocator, int colIndex) {
        try {
            List<WebElement> rows = driver().findElement(tableLocator).findElements(By.tagName("tr"));
            List<String> texts = new ArrayList<>();
            for (int i = 1; i < rows.size(); i++) {
                List<WebElement> cells = rows.get(i).findElements(By.tagName("td"));
                if (colIndex < cells.size()) texts.add(cells.get(colIndex).getText());
            }
            return texts;
        } catch (Exception e) {
            logger.error("getTableColumnTexts failed — {}", e.getMessage());
            throw new RuntimeException("getTableColumnTexts failed", e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── ALERTS ───────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Accept (OK) the current alert. */
    public static void acceptAlert() {
        try {
            wait().until(ExpectedConditions.alertIsPresent());
            driver().switchTo().alert().accept();
            logger.info("Alert accepted");
        } catch (Exception e) {
            logger.error("acceptAlert failed — {}", e.getMessage());
            throw new RuntimeException("acceptAlert failed", e);
        }
    }

    /** Dismiss (Cancel) the current alert. */
    public static void dismissAlert() {
        try {
            wait().until(ExpectedConditions.alertIsPresent());
            driver().switchTo().alert().dismiss();
            logger.info("Alert dismissed");
        } catch (Exception e) {
            logger.error("dismissAlert failed — {}", e.getMessage());
            throw new RuntimeException("dismissAlert failed", e);
        }
    }

    /** Get alert text. */
    public static String getAlertText() {
        try {
            wait().until(ExpectedConditions.alertIsPresent());
            String text = driver().switchTo().alert().getText();
            logger.info("Alert text: {}", text);
            return text;
        } catch (Exception e) {
            logger.error("getAlertText failed — {}", e.getMessage());
            throw new RuntimeException("getAlertText failed", e);
        }
    }

    /** Type into the alert prompt and accept. */
    public static void typeIntoAlertAndAccept(String text) {
        try {
            wait().until(ExpectedConditions.alertIsPresent());
            Alert alert = driver().switchTo().alert();
            alert.sendKeys(text);
            alert.accept();
            logger.info("Typed '{}' into alert and accepted", text);
        } catch (Exception e) {
            logger.error("typeIntoAlertAndAccept failed — {}", e.getMessage());
            throw new RuntimeException("typeIntoAlertAndAccept failed", e);
        }
    }

    /** Check if alert is present. */
    public static boolean isAlertPresent() {
        try {
            driver().switchTo().alert();
            return true;
        } catch (NoAlertPresentException e) {
            return false;
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── FRAMES / IFRAMES ─────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Switch to a frame by locator. */
    public static void switchToFrame(By locator) {
        try {
            wait().until(ExpectedConditions.frameToBeAvailableAndSwitchToIt(locator));
            logger.info("Switched to frame: {}", locator);
        } catch (Exception e) {
            logger.error("switchToFrame failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("switchToFrame failed on: " + locator, e);
        }
    }

    /** Switch to frame by index. */
    public static void switchToFrame(int index) {
        try {
            driver().switchTo().frame(index);
            logger.info("Switched to frame index: {}", index);
        } catch (Exception e) {
            logger.error("switchToFrame({}) failed — {}", index, e.getMessage());
            throw new RuntimeException("switchToFrame failed at index: " + index, e);
        }
    }

    /** Switch back to default content. */
    public static void switchToDefaultContent() {
        try {
            driver().switchTo().defaultContent();
            logger.info("Switched to default content");
        } catch (Exception e) {
            logger.error("switchToDefaultContent failed — {}", e.getMessage());
        }
    }

    /** Switch to parent frame. */
    public static void switchToParentFrame() {
        try {
            driver().switchTo().parentFrame();
            logger.info("Switched to parent frame");
        } catch (Exception e) {
            logger.error("switchToParentFrame failed — {}", e.getMessage());
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── WINDOWS / TABS ───────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Switch to a new window/tab (the latest opened). */
    public static void switchToNewWindow() {
        try {
            String current = driver().getWindowHandle();
            Set<String> handles = driver().getWindowHandles();
            for (String handle : handles) {
                if (!handle.equals(current)) {
                    driver().switchTo().window(handle);
                    logger.info("Switched to new window: {}", handle);
                    return;
                }
            }
            logger.warn("No new window found to switch to");
        } catch (Exception e) {
            logger.error("switchToNewWindow failed — {}", e.getMessage());
            throw new RuntimeException("switchToNewWindow failed", e);
        }
    }

    /** Switch to a window by its title. */
    public static void switchToWindowByTitle(String title) {
        try {
            for (String handle : driver().getWindowHandles()) {
                driver().switchTo().window(handle);
                if (driver().getTitle().contains(title)) {
                    logger.info("Switched to window with title containing: {}", title);
                    return;
                }
            }
            throw new RuntimeException("No window found with title: " + title);
        } catch (Exception e) {
            logger.error("switchToWindowByTitle('{}') failed — {}", title, e.getMessage());
            throw new RuntimeException("switchToWindowByTitle failed", e);
        }
    }

    /** Close current window and switch back to the original. */
    public static void closeCurrentWindow() {
        try {
            String current = driver().getWindowHandle();
            driver().close();
            Set<String> remaining = driver().getWindowHandles();
            if (!remaining.isEmpty()) {
                driver().switchTo().window(remaining.iterator().next());
            }
            logger.info("Closed window: {}", current);
        } catch (Exception e) {
            logger.error("closeCurrentWindow failed — {}", e.getMessage());
        }
    }

    /** Get count of open windows/tabs. */
    public static int getWindowCount() {
        return driver().getWindowHandles().size();
    }

    // ══════════════════════════════════════════════════════════
    // ── JAVASCRIPT EXECUTION ─────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Execute JavaScript and return the result. */
    public static Object executeJs(String script, Object... args) {
        try {
            Object result = ((JavascriptExecutor) driver()).executeScript(script, args);
            logger.debug("Executed JS: {}", script.substring(0, Math.min(80, script.length())));
            return result;
        } catch (Exception e) {
            logger.error("executeJs failed — {}", e.getMessage());
            throw new RuntimeException("JavaScript execution failed", e);
        }
    }

    /** Highlight an element briefly (useful for debugging). */
    public static void highlightElement(By locator) {
        try {
            WebElement el = driver().findElement(locator);
            String originalStyle = el.getAttribute("style");
            ((JavascriptExecutor) driver()).executeScript(
                    "arguments[0].setAttribute('style','border:3px solid red;background:#ffffcc');", el);
            Thread.sleep(300);
            ((JavascriptExecutor) driver()).executeScript(
                    "arguments[0].setAttribute('style','" + (originalStyle != null ? originalStyle : "") + "');", el);
        } catch (Exception e) {
            logger.debug("highlightElement failed on: {} — {}", locator, e.getMessage());
        }
    }

    /** Set a hidden element's value via JavaScript. */
    public static void jsSetValue(By locator, String value) {
        try {
            WebElement el = driver().findElement(locator);
            ((JavascriptExecutor) driver()).executeScript(
                    "arguments[0].value='" + value + "';", el);
            logger.info("JS set value '{}' on: {}", value, locator);
        } catch (Exception e) {
            logger.error("jsSetValue failed on: {} — {}", locator, e.getMessage());
            throw new RuntimeException("jsSetValue failed on: " + locator, e);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── COOKIES ──────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Get a cookie by name. */
    public static Cookie getCookie(String name) {
        try {
            return driver().manage().getCookieNamed(name);
        } catch (Exception e) {
            logger.error("getCookie('{}') failed — {}", name, e.getMessage());
            return null;
        }
    }

    /** Delete a cookie by name. */
    public static void deleteCookie(String name) {
        try {
            driver().manage().deleteCookieNamed(name);
            logger.info("Deleted cookie: {}", name);
        } catch (Exception e) {
            logger.error("deleteCookie('{}') failed — {}", name, e.getMessage());
        }
    }

    /** Delete all cookies. */
    public static void deleteAllCookies() {
        try {
            driver().manage().deleteAllCookies();
            logger.info("All cookies deleted");
        } catch (Exception e) {
            logger.error("deleteAllCookies failed — {}", e.getMessage());
        }
    }

    /** Add a cookie. */
    public static void addCookie(String name, String value) {
        try {
            driver().manage().addCookie(new Cookie(name, value));
            logger.info("Added cookie: {}={}", name, value);
        } catch (Exception e) {
            logger.error("addCookie('{}') failed — {}", name, e.getMessage());
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── NAVIGATION ───────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Navigate back. */
    public static void navigateBack() {
        try { driver().navigate().back(); logger.info("Navigated back"); }
        catch (Exception e) { logger.error("navigateBack failed — {}", e.getMessage()); }
    }

    /** Navigate forward. */
    public static void navigateForward() {
        try { driver().navigate().forward(); logger.info("Navigated forward"); }
        catch (Exception e) { logger.error("navigateForward failed — {}", e.getMessage()); }
    }

    /** Refresh the page. */
    public static void refreshPage() {
        try { driver().navigate().refresh(); logger.info("Page refreshed"); }
        catch (Exception e) { logger.error("refreshPage failed — {}", e.getMessage()); }
    }

    /** Navigate to URL. */
    public static void navigateTo(String url) {
        try { driver().navigate().to(url); logger.info("Navigated to: {}", url); }
        catch (Exception e) { logger.error("navigateTo('{}') failed — {}", url, e.getMessage()); throw new RuntimeException("Navigation failed to: " + url, e); }
    }

    /** Get current page title. */
    public static String getPageTitle() { return driver().getTitle(); }

    /** Get current page URL. */
    public static String getCurrentUrl() { return driver().getCurrentUrl(); }

    /** Get page source. */
    public static String getPageSource() { return driver().getPageSource(); }

    // ══════════════════════════════════════════════════════════
    // ── COLLECTION HELPERS ───────────────────────────────────
    // ══════════════════════════════════════════════════════════

    /** Get text of all matching elements. */
    public static List<String> getAllTexts(By locator) {
        try {
            return driver().findElements(locator).stream()
                    .map(WebElement::getText).collect(Collectors.toList());
        } catch (Exception e) {
            logger.error("getAllTexts failed on: {} — {}", locator, e.getMessage());
            return new ArrayList<>();
        }
    }

    /** Click the first element in a list matching the text. */
    public static void clickElementByText(By locator, String text) {
        try {
            List<WebElement> elements = driver().findElements(locator);
            for (WebElement el : elements) {
                if (el.getText().trim().equalsIgnoreCase(text)) {
                    el.click();
                    logger.info("Clicked element with text '{}' in: {}", text, locator);
                    return;
                }
            }
            throw new RuntimeException("No element found with text: " + text);
        } catch (Exception e) {
            logger.error("clickElementByText('{}') failed — {}", text, e.getMessage());
            throw new RuntimeException("clickElementByText failed", e);
        }
    }
}
`;
}

function seleniumJavaTestDataHelper() {
  return `package com.automation.utils;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.reflect.TypeToken;

import java.io.FileReader;
import java.io.IOException;
import java.lang.reflect.Type;
import java.util.List;
import java.util.Map;

/**
 * Test data loading from JSON files.
 */
public class TestDataHelper {
    private static final Gson gson = new Gson();

    public static JsonObject loadJson(String filePath) throws IOException {
        try (FileReader reader = new FileReader(filePath)) {
            return gson.fromJson(reader, JsonObject.class);
        }
    }

    public static <T> T loadJson(String filePath, Class<T> clazz) throws IOException {
        try (FileReader reader = new FileReader(filePath)) {
            return gson.fromJson(reader, clazz);
        }
    }

    public static List<Map<String, String>> loadJsonArray(String filePath) throws IOException {
        try (FileReader reader = new FileReader(filePath)) {
            Type type = new TypeToken<List<Map<String, String>>>(){}.getType();
            return gson.fromJson(reader, type);
        }
    }
}
`;
}

function seleniumJavaTestListener() {
  return `package com.automation.listeners;

import com.automation.utils.ScreenshotHelper;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.testng.ITestListener;
import org.testng.ITestResult;

/**
 * TestNG listener for logging and screenshot capture on failure.
 */
public class TestListener implements ITestListener {
    private static final Logger logger = LogManager.getLogger(TestListener.class);

    @Override public void onTestStart(ITestResult result) {
        logger.info("▶ STARTING: {}", result.getMethod().getMethodName());
    }

    @Override public void onTestSuccess(ITestResult result) {
        logger.info("✅ PASSED: {}", result.getMethod().getMethodName());
    }

    @Override public void onTestFailure(ITestResult result) {
        logger.error("❌ FAILED: {} — {}", result.getMethod().getMethodName(), result.getThrowable().getMessage());
        ScreenshotHelper.capture(result.getMethod().getMethodName());
    }

    @Override public void onTestSkipped(ITestResult result) {
        logger.warn("⏭ SKIPPED: {}", result.getMethod().getMethodName());
    }
}
`;
}

function seleniumJavaBaseTest(url) {
  return `package com.automation.base;

import com.automation.config.ConfigReader;
import com.automation.drivers.DriverManager;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.testng.annotations.*;

/**
 * Base test class — all TestNG test classes should extend this.
 * Handles browser lifecycle per method.
 */
@Listeners(com.automation.listeners.TestListener.class)
public class BaseTest {
    protected static final Logger logger = LogManager.getLogger(BaseTest.class);

    @BeforeMethod
    public void setUp() {
        DriverManager.initDriver();
        DriverManager.getDriver().get(ConfigReader.get("base.url", "${url}"));
        logger.info("Browser started and navigated to base URL");
    }

    @AfterMethod
    public void tearDown() {
        DriverManager.quitDriver();
        logger.info("Browser closed");
    }
}
`;
}

function seleniumJavaTestTemplate(tc, url, className) {
  return `package com.automation.tests;

import com.automation.base.BaseTest;
import com.automation.drivers.DriverManager;
import org.openqa.selenium.By;
import org.testng.Assert;
import org.testng.annotations.Test;

/**
 * Test: ${tc.title}
 */
public class ${className} extends BaseTest {

    @Test(description = "${(tc.description || tc.title).replace(/"/g, '\\"')}")
    public void ${className.charAt(0).toLowerCase() + className.slice(1)}() {
        // TODO: Implement test steps for: ${tc.title}
${(tc.steps || ['// Add your test steps here']).map(s => `        // ${s}`).join('\n')}

        String title = DriverManager.getDriver().getTitle();
        Assert.assertNotNull(title, "Page title should not be null");
        logger.info("Test executed: ${tc.title}");
    }
}
`;
}

function seleniumJavaSampleTest(url) {
  return `package com.automation.tests;

import com.automation.base.BaseTest;
import com.automation.drivers.DriverManager;
import com.automation.utils.WaitHelper;
import com.automation.utils.ScreenshotHelper;
import org.openqa.selenium.By;
import org.testng.Assert;
import org.testng.annotations.Test;

/**
 * Sample test class — replace with your actual test cases.
 */
public class SampleTest extends BaseTest {

    @Test(priority = 1, groups = {"smoke"}, description = "Verify page loads successfully")
    public void testPageLoad() {
        WaitHelper.waitForPageLoad(10);
        String title = DriverManager.getDriver().getTitle();
        Assert.assertNotNull(title, "Page title should not be null");
        logger.info("Page loaded with title: {}", title);
    }

    @Test(priority = 2, groups = {"smoke"}, description = "Verify page title is not empty")
    public void testPageTitle() {
        String title = DriverManager.getDriver().getTitle();
        Assert.assertFalse(title.isEmpty(), "Page title should not be empty");
    }

    @Test(priority = 3, groups = {"regression"}, description = "Verify page URL")
    public void testPageUrl() {
        String currentUrl = DriverManager.getDriver().getCurrentUrl();
        Assert.assertTrue(currentUrl.contains("${url.replace(/^https?:\/\//, '')}"),
                "URL should contain the base domain");
    }

    @Test(priority = 4, groups = {"regression"}, description = "Capture screenshot")
    public void testScreenshotCapture() {
        String path = ScreenshotHelper.capture("sampleTest");
        Assert.assertNotNull(path, "Screenshot path should not be null");
        logger.info("Screenshot saved at: {}", path);
    }
}
`;
}

function seleniumJavaCucumberRunner() {
  return `package com.automation.runners;

import io.cucumber.testng.AbstractTestNGCucumberTests;
import io.cucumber.testng.CucumberOptions;
import org.testng.annotations.DataProvider;

@CucumberOptions(
    features = "src/test/resources/features",
    glue = {"com.automation.stepdefinitions", "com.automation.hooks"},
    plugin = {
        "pretty",
        "html:reports/cucumber-report.html",
        "json:reports/cucumber-report.json",
        "com.aventstack.extentreports.cucumber.adapter.ExtentCucumberAdapter:"
    },
    tags = "@smoke or @regression",
    monochrome = true
)
public class TestRunner extends AbstractTestNGCucumberTests {

    @Override
    @DataProvider(parallel = true)
    public Object[][] scenarios() {
        return super.scenarios();
    }
}
`;
}

function seleniumJavaCucumberHooks() {
  return `package com.automation.hooks;

import com.automation.drivers.DriverManager;
import com.automation.utils.ScreenshotHelper;
import io.cucumber.java.After;
import io.cucumber.java.Before;
import io.cucumber.java.Scenario;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

public class Hooks {
    private static final Logger logger = LogManager.getLogger(Hooks.class);

    @Before
    public void setUp(Scenario scenario) {
        logger.info("▶ Starting scenario: {}", scenario.getName());
        DriverManager.initDriver();
    }

    @After
    public void tearDown(Scenario scenario) {
        if (scenario.isFailed()) {
            logger.error("❌ Scenario failed: {}", scenario.getName());
            String base64 = ScreenshotHelper.captureAsBase64();
            if (base64 != null) {
                scenario.attach(java.util.Base64.getDecoder().decode(base64),
                        "image/png", scenario.getName());
            }
        }
        DriverManager.quitDriver();
        logger.info("Browser closed after scenario: {}", scenario.getName());
    }
}
`;
}

function seleniumJavaCommonSteps(url) {
  return `package com.automation.stepdefinitions;

import com.automation.config.ConfigReader;
import com.automation.drivers.DriverManager;
import com.automation.utils.WaitHelper;
import io.cucumber.java.en.*;
import org.openqa.selenium.By;
import org.testng.Assert;

public class CommonSteps {

    @Given("I am on the application home page")
    public void iAmOnTheHomePage() {
        DriverManager.getDriver().get(ConfigReader.get("base.url", "${url}"));
        WaitHelper.waitForPageLoad(10);
    }

    @Then("I should see the page title")
    public void iShouldSeeThePageTitle() {
        String title = DriverManager.getDriver().getTitle();
        Assert.assertNotNull(title, "Page title should not be null");
    }

    @Then("the page should be fully loaded")
    public void thePageShouldBeFullyLoaded() {
        WaitHelper.waitForPageLoad(15);
    }

    @When("I click on element {string}")
    public void iClickOnElement(String locator) {
        DriverManager.getDriver().findElement(By.cssSelector(locator)).click();
    }

    @When("I enter {string} in the {string} field")
    public void iEnterInTheField(String value, String field) {
        DriverManager.getDriver().findElement(By.name(field)).sendKeys(value);
    }

    @Then("I should see text {string}")
    public void iShouldSeeText(String text) {
        Assert.assertTrue(DriverManager.getDriver().getPageSource().contains(text),
                "Page should contain text: " + text);
    }
}
`;
}

function seleniumJavaFeatureFile(url) {
  return `# Sample Feature File
# Generated by Auto-PlayPilot

Feature: Sample Application Tests
  As a user of the application
  I want to verify core functionality
  So that I can ensure the application works correctly

  Background:
    Given I am on the application home page

  @smoke @critical
  Scenario: Verify home page loads successfully
    Then I should see the page title
    And the page should be fully loaded

  @regression
  Scenario Outline: Validate form inputs
    When I enter "<value>" in the "<field>" field
    Then I should see text "<expected>"

    Examples:
      | field    | value         | expected     |
      | username | testuser      | testuser     |
      | email    | test@test.com | test@test.com|
`;
}

function seleniumJavaTestNGXml(opts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE suite SYSTEM "https://testng.org/testng-1.0.dtd">
<suite name="${opts.projectName || 'Selenium Test Suite'}" parallel="methods" thread-count="3">
  <listeners>
    <listener class-name="com.automation.listeners.TestListener"/>
  </listeners>
  <test name="Smoke Tests">
    <groups>
      <run><include name="smoke"/></run>
    </groups>
    <packages>
      <package name="com.automation.tests"/>
    </packages>
  </test>
  <test name="Regression Tests">
    <groups>
      <run><include name="regression"/></run>
    </groups>
    <packages>
      <package name="com.automation.tests"/>
    </packages>
  </test>
</suite>
`;
}

function javaGitignore() {
  return `target/
*.class
*.jar
*.war
*.ear
.idea/
*.iml
.project
.classpath
.settings/
logs/
reports/
screenshots/
allure-results/
allure-report/
test-output/
.env
`;
}

function seleniumJavaFrameworkGuide(opts, useCucumber) {
  return `# Selenium Java Framework Guide

## Overview
This is a **Selenium 4 + Java 17 + ${useCucumber ? 'Cucumber BDD' : 'TestNG'}** test automation framework
generated by Auto-PlayPilot.

## Prerequisites
- Java JDK 17+
- Apache Maven 3.8+
- Chrome / Firefox / Edge browser

## Quick Start

\`\`\`bash
# Install dependencies
mvn clean install -DskipTests

# Run all tests
mvn test

# Run smoke tests only
mvn test -Dgroups=smoke

# Run with a specific browser
mvn test -Dbrowser=firefox
\`\`\`

${useCucumber ? `## BDD / Cucumber
- Feature files: \`src/test/resources/features/\`
- Step definitions: \`src/test/java/com/automation/stepdefinitions/\`
- Run with tags: \`mvn test -Dcucumber.filter.tags="@smoke"\`
` : ''}

## Key Components
| Component | Location | Purpose |
|-----------|----------|---------|
| Page Objects | \`src/main/java/com/automation/pages/\` | Page Object Model classes |
| Tests | \`src/test/java/com/automation/tests/\` | TestNG test classes |
| Utilities | \`src/main/java/com/automation/utils/\` | Reusable helpers |
| Config | \`src/test/resources/config.properties\` | Environment configuration |
| Driver | \`src/main/java/com/automation/drivers/\` | Thread-safe WebDriver management |

## Reports
After test execution, reports are available in:
- \`reports/\` — HTML reports
- \`test-output/\` — TestNG default reports
${opts.reports && opts.reports.some(r => r.toLowerCase() === 'allure') ? '- `allure-results/` — Run `allure serve allure-results`' : ''}
`;
}

function seleniumJavaFolderStructure(useCucumber) {
  return `# Folder Structure

\`\`\`
├── pom.xml                          # Maven build config
├── testng.xml                       # TestNG suite config
├── src/
│   ├── main/java/com/automation/
│   │   ├── config/
│   │   │   └── ConfigReader.java    # Properties loader
│   │   ├── drivers/
│   │   │   └── DriverManager.java   # Thread-safe driver factory
│   │   ├── pages/
│   │   │   └── BasePage.java        # Base POM with helpers
│   │   ├── utils/
│   │   │   ├── WaitHelper.java      # Explicit/fluent waits
│   │   │   ├── ScreenshotHelper.java
│   │   │   ├── ElementHelper.java   # Extended interactions
│   │   │   └── TestDataHelper.java  # JSON data loader
│   │   └── listeners/
│   │       └── TestListener.java    # Auto screenshots on failure
│   └── test/
│       ├── java/com/automation/
│       │   ├── base/
│       │   │   └── BaseTest.java    # Setup/teardown lifecycle
│       │   ├── tests/
│       │   │   └── SampleTest.java  # Sample test class
${useCucumber ? `│       │   ├── runners/
│       │   │   └── TestRunner.java  # Cucumber runner
│       │   ├── stepdefinitions/
│       │   │   └── CommonSteps.java
│       │   └── hooks/
│       │       └── Hooks.java       # Cucumber hooks` : '│       │   └── ...'}
│       └── resources/
│           ├── config.properties    # Test configuration
│           ├── log4j2.xml           # Logging config
${useCucumber ? '│           └── features/\n│               └── sample.feature' : ''}
├── test-data/                       # External test data
├── screenshots/                     # Failure screenshots
├── reports/                         # Generated reports
├── logs/                            # Execution logs
└── docs/                            # Documentation
\`\`\`
`;
}

function seleniumJavaBestPractices() {
  return `# Best Practices

## Page Object Model
- One page class per application page/component
- Extend \`BasePage\` for built-in helpers
- Use \`@FindBy\` annotations or \`By\` locators
- Keep locators private, expose actions as public methods

## Test Design
- Extend \`BaseTest\` for automatic setup/teardown
- Use TestNG \`@Test(groups = {"smoke"})\` for categorisation
- Keep tests independent — no test should depend on another
- Use data providers for data-driven testing

## Waits
- **Never use** \`Thread.sleep()\`
- Use \`WaitHelper\` for explicit waits
- Use fluent waits for polling conditions

## Configuration
- All environment values in \`config.properties\`
- Override via system properties: \`-Dbrowser=firefox\`

## Parallel Execution
- \`DriverManager\` uses \`ThreadLocal\` — safe for parallel tests
- Configure in \`testng.xml\`: \`parallel="methods" thread-count=3\`
`;
}

function seleniumJavaUtilsReference() {
  return `# Utils API Reference — Selenium Java

> Auto-generated documentation for all utility classes in the framework.

---

## ElementHelper

Comprehensive element interaction helper with Log4j2 logging and try-catch error handling.

### Click Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`click(By)\` | Click element (waits for clickable, falls back to JS click) | locator |
| \`jsClick(By)\` | Click via JavaScript | locator |
| \`doubleClick(By)\` | Double-click element | locator |
| \`rightClick(By)\` | Context click element | locator |

### Text Input

| Method | Description | Parameters |
|--------|-------------|------------|
| \`clearAndType(By, String)\` | Clear field and type text | locator, text |
| \`jsClearAndType(By, String)\` | Clear via JS and type | locator, text |
| \`sendKeys(By, CharSequence...)\` | Send keys to element | locator, keys |
| \`clearField(By)\` | Clear input field | locator |

### Reading Values

| Method | Description | Returns |
|--------|-------------|---------|
| \`getText(By)\` | Get visible text | String |
| \`getAttribute(By, String)\` | Get attribute value | String |
| \`getCssValue(By, String)\` | Get CSS property value | String |
| \`getTagName(By)\` | Get element tag name | String |

### State Checks

| Method | Description | Returns |
|--------|-------------|---------|
| \`isDisplayed(By)\` | Check if displayed (safe) | boolean |
| \`isEnabled(By)\` | Check if enabled | boolean |
| \`isSelected(By)\` | Check if selected | boolean |
| \`isPresent(By)\` | Check if exists in DOM | boolean |
| \`getElementCount(By)\` | Count matching elements | int |

### Dropdowns

| Method | Description | Parameters |
|--------|-------------|------------|
| \`selectDropdownByText(By, String)\` | Select by visible text | locator, text |
| \`selectDropdownByValue(By, String)\` | Select by value attribute | locator, value |
| \`selectDropdownByIndex(By, int)\` | Select by index | locator, index |
| \`getAllDropdownOptions(By)\` | Get all option texts | locator |
| \`getSelectedDropdownText(By)\` | Get selected option text | locator |

### Checkboxes & Radio

| Method | Description | Parameters |
|--------|-------------|------------|
| \`setCheckbox(By, boolean)\` | Set checkbox state | locator, check |
| \`selectRadio(By)\` | Select radio button | locator |

### Mouse Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`hover(By)\` | Hover over element | locator |
| \`dragAndDrop(By, By)\` | Drag source to target | source, target |
| \`dragAndDropByOffset(By, int, int)\` | Drag by pixel offset | locator, x, y |

### Scrolling

| Method | Description | Parameters |
|--------|-------------|------------|
| \`scrollToElement(By)\` | Scroll element to center | locator |
| \`scrollToTop()\` | Scroll page to top | — |
| \`scrollToBottom()\` | Scroll page to bottom | — |
| \`scrollByPixels(int, int)\` | Scroll by x,y pixels | x, y |

### File Upload

| Method | Description | Parameters |
|--------|-------------|------------|
| \`uploadFile(By, String)\` | Upload via file input | locator, filePath |

### Tables

| Method | Description | Returns |
|--------|-------------|---------|
| \`getTableRowCount(By)\` | Get table row count | int |
| \`getTableColumnCount(By)\` | Get column count | int |
| \`getTableCellText(By, int, int)\` | Get cell text | String |
| \`getTableColumnTexts(By, int)\` | Get all column texts | List\\<String\\> |

### Alerts

| Method | Description | Returns |
|--------|-------------|---------|
| \`acceptAlert()\` | Accept alert dialog | void |
| \`dismissAlert()\` | Dismiss alert dialog | void |
| \`getAlertText()\` | Get alert text | String |
| \`typeIntoAlertAndAccept(String)\` | Type into prompt and accept | void |
| \`isAlertPresent()\` | Check if alert is present | boolean |

### Frames & Windows

| Method | Description | Parameters |
|--------|-------------|------------|
| \`switchToFrame(By)\` | Switch to frame by locator | locator |
| \`switchToFrame(int)\` | Switch to frame by index | index |
| \`switchToDefaultContent()\` | Switch to default content | — |
| \`switchToParentFrame()\` | Switch to parent frame | — |
| \`switchToNewWindow()\` | Switch to latest window/tab | — |
| \`switchToWindowByTitle(String)\` | Switch by window title | title |
| \`closeCurrentWindow()\` | Close current window | — |
| \`getWindowCount()\` | Count open windows | — |

### JavaScript & Cookies

| Method | Description | Parameters |
|--------|-------------|------------|
| \`executeJs(String, Object...)\` | Execute JavaScript | script, args |
| \`highlightElement(By)\` | Highlight for debugging | locator |
| \`jsSetValue(By, String)\` | Set value via JS | locator, value |
| \`getCookie(String)\` | Get cookie by name | name |
| \`deleteCookie(String)\` | Delete cookie by name | name |
| \`deleteAllCookies()\` | Delete all cookies | — |
| \`addCookie(String, String)\` | Add a cookie | name, value |

### Navigation & Collections

| Method | Description | Returns |
|--------|-------------|---------|
| \`navigateBack()\` | Go back | void |
| \`navigateForward()\` | Go forward | void |
| \`refreshPage()\` | Refresh page | void |
| \`navigateTo(String)\` | Navigate to URL | void |
| \`getPageTitle()\` | Get page title | String |
| \`getCurrentUrl()\` | Get current URL | String |
| \`getPageSource()\` | Get page source | String |
| \`getAllTexts(By)\` | Get text from all matches | List\\<String\\> |
| \`clickElementByText(By, String)\` | Click element matching text | locator, text |

---

## WaitHelper

Explicit and fluent wait strategies.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`waitForVisible(By, int)\` | Wait for element visible | locator, timeoutSec |
| \`waitForClickable(By, int)\` | Wait for element clickable | locator, timeoutSec |
| \`waitForInvisible(By, int)\` | Wait for element hidden | locator, timeoutSec |
| \`waitForPageLoad(int)\` | Wait for page ready state | timeoutSec |
| \`waitForUrlContains(String, int)\` | Wait for URL pattern | pattern, timeoutSec |
| \`fluentWait(Function, int, int)\` | Custom polling wait | condition, timeout, polling |

---

## ScreenshotHelper

Screenshot capture utility with timestamped file names.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`captureScreenshot(WebDriver, String)\` | Take full-page screenshot | driver, testName |
| \`getScreenshotPath()\` | Get screenshots directory | — |

---

## TestDataHelper

JSON-based test data loader.

| Method | Description | Returns |
|--------|-------------|---------|
| \`loadTestData(String)\` | Load JSON file as JsonObject | JsonObject |
| \`getTestDataValue(String, String)\` | Get value by key path | String |

---

## BasePage

Base Page Object Model class with built-in helpers.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`navigateTo(String)\` | Open URL | url |
| \`click(By)\` | Click element with wait | locator |
| \`type(By, String)\` | Clear and type | locator, text |
| \`getText(By)\` | Get element text | locator |
| \`isDisplayed(By)\` | Check visibility | locator |
| \`waitForVisible(By)\` | Wait until visible | locator |
| \`waitForClickable(By)\` | Wait until clickable | locator |
| \`getTitle()\` | Get page title | — |
| \`takeScreenshot(String)\` | Capture screenshot | name |

---

## ConfigReader

Properties file reader for \`config.properties\`.

| Method | Description | Returns |
|--------|-------------|---------|
| \`getProperty(String)\` | Get property value | String |
| \`getBaseUrl()\` | Get base URL | String |
| \`getBrowser()\` | Get browser name | String |
| \`isHeadless()\` | Check headless mode | boolean |

---

## DriverManager

Thread-safe WebDriver lifecycle management using ThreadLocal.

| Method | Description |
|--------|-------------|
| \`getDriver()\` | Get current thread's WebDriver |
| \`initDriver(String)\` | Initialize browser (chrome/firefox/edge) |
| \`quitDriver()\` | Quit and dispose driver |
`;
}

// ══════════════════════════════════════════════════════════════
// ── C# SELENIUM TEMPLATE FUNCTIONS ──────────────────────────
// ══════════════════════════════════════════════════════════════

function seleniumCSharpCsproj(projectName, useSpecFlow) {
  let pkgs = `
    <PackageReference Include="Selenium.WebDriver" Version="4.27.0" />
    <PackageReference Include="Selenium.Support" Version="4.27.0" />
    <PackageReference Include="WebDriverManager" Version="2.17.4" />
    <PackageReference Include="NUnit" Version="4.3.2" />
    <PackageReference Include="NUnit3TestAdapter" Version="4.6.0" />
    <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.12.0" />
    <PackageReference Include="Microsoft.Extensions.Configuration" Version="9.0.0" />
    <PackageReference Include="Microsoft.Extensions.Configuration.Json" Version="9.0.0" />
    <PackageReference Include="ExtentReports" Version="5.0.4" />
    <PackageReference Include="Serilog" Version="4.2.0" />
    <PackageReference Include="Serilog.Sinks.Console" Version="6.0.0" />
    <PackageReference Include="Serilog.Sinks.File" Version="6.0.4" />`;
  if (useSpecFlow) {
    pkgs += `
    <PackageReference Include="SpecFlow" Version="3.9.74" />
    <PackageReference Include="SpecFlow.NUnit" Version="3.9.74" />
    <PackageReference Include="SpecFlow.Tools.MsBuild.Generation" Version="3.9.74" />`;
  }

  return `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <IsPackable>false</IsPackable>
    <RootNamespace>${projectName}</RootNamespace>
  </PropertyGroup>
  <ItemGroup>${pkgs}
  </ItemGroup>
</Project>
`;
}

function seleniumCSharpAppSettings(url) {
  return JSON.stringify({
    TestSettings: {
      BaseUrl: url,
      Browser: 'chrome',
      Headless: false,
      ImplicitWaitSeconds: 10,
      PageLoadTimeoutSeconds: 30,
      ScreenshotOnFailure: true,
      ScreenshotPath: 'Screenshots/',
      ReportPath: 'Reports/'
    }
  }, null, 2);
}

function seleniumCSharpConfigReader(ns) {
  return `using Microsoft.Extensions.Configuration;

namespace ${ns}.Config;

/// <summary>
/// Reads test configuration from appsettings.json.
/// </summary>
public static class ConfigReader
{
    private static readonly IConfiguration _config;

    static ConfigReader()
    {
        _config = new ConfigurationBuilder()
            .SetBasePath(Directory.GetCurrentDirectory())
            .AddJsonFile("appsettings.json", optional: false, reloadOnChange: true)
            .Build();
    }

    public static string Get(string key) => _config[$"TestSettings:{key}"] ?? "";
    public static string Get(string key, string defaultValue) => _config[$"TestSettings:{key}"] ?? defaultValue;
    public static int GetInt(string key, int defaultValue) =>
        int.TryParse(_config[$"TestSettings:{key}"], out var v) ? v : defaultValue;
    public static bool GetBool(string key, bool defaultValue) =>
        bool.TryParse(_config[$"TestSettings:{key}"], out var v) ? v : defaultValue;
}
`;
}

function seleniumCSharpDriverManager(ns) {
  return `using OpenQA.Selenium;
using OpenQA.Selenium.Chrome;
using OpenQA.Selenium.Firefox;
using OpenQA.Selenium.Edge;
using WebDriverManager;
using WebDriverManager.DriverConfigs.Impl;
using ${ns}.Config;

namespace ${ns}.Drivers;

/// <summary>
/// Thread-safe WebDriver factory using ThreadLocal for parallel execution.
/// </summary>
public static class DriverManager
{
    private static readonly ThreadLocal<IWebDriver> _driver = new();

    public static IWebDriver Driver => _driver.Value
        ?? throw new InvalidOperationException("Driver not initialised. Call InitDriver() first.");

    public static void InitDriver(string? browser = null)
    {
        browser ??= ConfigReader.Get("Browser", "chrome");
        bool headless = ConfigReader.GetBool("Headless", false);

        IWebDriver driver = browser.ToLower() switch
        {
            "firefox" => InitFirefox(headless),
            "edge" => InitEdge(headless),
            _ => InitChrome(headless),
        };

        int implicitWait = ConfigReader.GetInt("ImplicitWaitSeconds", 10);
        int pageLoad = ConfigReader.GetInt("PageLoadTimeoutSeconds", 30);
        driver.Manage().Timeouts().ImplicitWait = TimeSpan.FromSeconds(implicitWait);
        driver.Manage().Timeouts().PageLoad = TimeSpan.FromSeconds(pageLoad);
        driver.Manage().Window.Maximize();

        _driver.Value = driver;
    }

    private static IWebDriver InitChrome(bool headless)
    {
        new DriverManager().SetUpDriver(new ChromeConfig());
        var opts = new ChromeOptions();
        if (headless) opts.AddArgument("--headless=new");
        opts.AddArguments("--disable-gpu", "--no-sandbox");
        return new ChromeDriver(opts);
    }

    private static IWebDriver InitFirefox(bool headless)
    {
        new DriverManager().SetUpDriver(new FirefoxConfig());
        var opts = new FirefoxOptions();
        if (headless) opts.AddArgument("--headless");
        return new FirefoxDriver(opts);
    }

    private static IWebDriver InitEdge(bool headless)
    {
        new DriverManager().SetUpDriver(new EdgeConfig());
        var opts = new EdgeOptions();
        if (headless) opts.AddArgument("--headless");
        return new EdgeDriver(opts);
    }

    public static void QuitDriver()
    {
        _driver.Value?.Quit();
        _driver.Value = null;
    }
}
`;
}

function seleniumCSharpBasePage(ns) {
  return `using OpenQA.Selenium;
using OpenQA.Selenium.Interactions;
using OpenQA.Selenium.Support.UI;
using ${ns}.Drivers;

namespace ${ns}.Pages;

/// <summary>
/// Base page object with reusable Selenium helper methods.
/// All page objects should extend this class.
/// </summary>
public abstract class BasePage
{
    protected IWebDriver Driver => DriverManager.Driver;
    protected WebDriverWait Wait => new(Driver, TimeSpan.FromSeconds(15));

    // ── Navigation ─────────────────────────────────────
    public void NavigateTo(string url) => Driver.Navigate().GoToUrl(url);
    public string PageTitle => Driver.Title;
    public string CurrentUrl => Driver.Url;

    // ── Click ──────────────────────────────────────────
    public void Click(By locator) => WaitForClickable(locator).Click();

    // ── Input ──────────────────────────────────────────
    public void Type(By locator, string text)
    {
        var el = WaitForVisible(locator);
        el.Clear();
        el.SendKeys(text);
    }

    // ── Read ───────────────────────────────────────────
    public string GetText(By locator) => WaitForVisible(locator).Text;
    public string GetAttribute(By locator, string attr) => WaitForVisible(locator).GetAttribute(attr);

    // ── Visibility ─────────────────────────────────────
    public bool IsDisplayed(By locator)
    {
        try { return Driver.FindElement(locator).Displayed; }
        catch (NoSuchElementException) { return false; }
    }

    // ── Dropdowns ──────────────────────────────────────
    public void SelectByText(By locator, string text) =>
        new SelectElement(WaitForVisible(locator)).SelectByText(text);

    // ── Waits ──────────────────────────────────────────
    public IWebElement WaitForVisible(By locator) =>
        Wait.Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!;
    public IWebElement WaitForClickable(By locator) =>
        Wait.Until(d => { var e = d.FindElement(locator); return e.Displayed && e.Enabled ? e : null; })!;

    // ── Actions ────────────────────────────────────────
    public void Hover(By locator) =>
        new Actions(Driver).MoveToElement(Driver.FindElement(locator)).Perform();

    // ── JavaScript ─────────────────────────────────────
    public object ExecuteJs(string script, params object[] args) =>
        ((IJavaScriptExecutor)Driver).ExecuteScript(script, args);

    public void ScrollToElement(By locator) =>
        ExecuteJs("arguments[0].scrollIntoView({behavior:'smooth',block:'center'});", Driver.FindElement(locator));
}
`;
}

function seleniumCSharpWaitHelper(ns) {
  return `using OpenQA.Selenium;
using OpenQA.Selenium.Support.UI;
using ${ns}.Drivers;

namespace ${ns}.Utils;

/// <summary>
/// Advanced wait utilities.
/// </summary>
public static class WaitHelper
{
    public static IWebElement WaitForVisible(By locator, int timeoutSec = 15)
    {
        var wait = new WebDriverWait(DriverManager.Driver, TimeSpan.FromSeconds(timeoutSec));
        return wait.Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!;
    }

    public static IWebElement WaitForClickable(By locator, int timeoutSec = 15)
    {
        var wait = new WebDriverWait(DriverManager.Driver, TimeSpan.FromSeconds(timeoutSec));
        return wait.Until(d => { var e = d.FindElement(locator); return e.Displayed && e.Enabled ? e : null; })!;
    }

    public static void WaitForPageLoad(int timeoutSec = 30)
    {
        var wait = new WebDriverWait(DriverManager.Driver, TimeSpan.FromSeconds(timeoutSec));
        wait.Until(d => ((IJavaScriptExecutor)d).ExecuteScript("return document.readyState").Equals("complete"));
    }

    public static void WaitForUrlContains(string urlPart, int timeoutSec = 15)
    {
        var wait = new WebDriverWait(DriverManager.Driver, TimeSpan.FromSeconds(timeoutSec));
        wait.Until(d => d.Url.Contains(urlPart));
    }
}
`;
}

function seleniumCSharpScreenshotHelper(ns) {
  return `using OpenQA.Selenium;
using ${ns}.Drivers;

namespace ${ns}.Utils;

/// <summary>
/// Screenshot capture utilities.
/// </summary>
public static class ScreenshotHelper
{
    public static string Capture(string testName)
    {
        var timestamp = DateTime.Now.ToString("yyyyMMdd_HHmmss");
        var fileName = $"{testName.Replace(" ", "_")}_{timestamp}.png";
        var dir = Path.Combine(Directory.GetCurrentDirectory(), "Screenshots");
        Directory.CreateDirectory(dir);
        var filePath = Path.Combine(dir, fileName);

        var screenshot = ((ITakesScreenshot)DriverManager.Driver).GetScreenshot();
        screenshot.SaveAsFile(filePath);
        return filePath;
    }
}
`;
}

function seleniumCSharpElementHelper(ns) {
  return `using OpenQA.Selenium;
using OpenQA.Selenium.Interactions;
using OpenQA.Selenium.Support.UI;
using Serilog;
using ${ns}.Drivers;

namespace ${ns}.Utils;

/// <summary>
/// Comprehensive element interaction helper with logging and error handling.
/// Provides reusable methods for all common Selenium interactions.
/// </summary>
public static class ElementHelper
{
    private static readonly ILogger Log = Serilog.Log.ForContext(typeof(ElementHelper));
    private static IWebDriver Driver => DriverManager.Driver;
    private static WebDriverWait Wait(int sec = 15) => new(Driver, TimeSpan.FromSeconds(sec));

    // ══════════════════════════════════════════════════════════
    // ── CLICK ACTIONS ────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void Click(By locator)
    {
        try
        {
            Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed && e.Enabled ? e : null; })!.Click();
            Log.Information("Clicked element: {Locator}", locator);
        }
        catch (WebDriverException ex) when (ex.Message.Contains("intercept"))
        {
            Log.Warning("Click intercepted on {Locator}. Trying JS click.", locator);
            JsClick(locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Click failed on: {Locator}", locator);
            throw new InvalidOperationException($"Click failed on: {locator}", ex);
        }
    }

    public static void JsClick(By locator)
    {
        try
        {
            var el = Driver.FindElement(locator);
            ((IJavaScriptExecutor)Driver).ExecuteScript("arguments[0].click();", el);
            Log.Information("JS-clicked element: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "JS click failed on: {Locator}", locator);
            throw new InvalidOperationException($"JS click failed on: {locator}", ex);
        }
    }

    public static void DoubleClick(By locator)
    {
        try
        {
            var el = Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!;
            new Actions(Driver).DoubleClick(el).Perform();
            Log.Information("Double-clicked: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Double-click failed on: {Locator}", locator);
            throw new InvalidOperationException($"Double-click failed on: {locator}", ex);
        }
    }

    public static void RightClick(By locator)
    {
        try
        {
            var el = Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!;
            new Actions(Driver).ContextClick(el).Perform();
            Log.Information("Right-clicked: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Right-click failed on: {Locator}", locator);
            throw new InvalidOperationException($"Right-click failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TEXT INPUT ────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void ClearAndType(By locator, string text)
    {
        try
        {
            var el = Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!;
            el.Clear();
            el.SendKeys(text);
            Log.Information("Typed '{Text}' into: {Locator}", text, locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Type failed on: {Locator}", locator);
            throw new InvalidOperationException($"Type failed on: {locator}", ex);
        }
    }

    public static void SendKeys(By locator, string keys)
    {
        try
        {
            Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!.SendKeys(keys);
            Log.Information("Sent keys to: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SendKeys failed on: {Locator}", locator);
            throw new InvalidOperationException($"SendKeys failed on: {locator}", ex);
        }
    }

    public static void ClearField(By locator)
    {
        try
        {
            Driver.FindElement(locator).Clear();
            Log.Information("Cleared field: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Clear failed on: {Locator}", locator);
            throw new InvalidOperationException($"Clear failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TEXT / ATTRIBUTE READING ──────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static string GetText(By locator)
    {
        try
        {
            var text = Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!.Text;
            Log.Information("Got text '{Text}' from: {Locator}", text, locator);
            return text;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "GetText failed on: {Locator}", locator);
            throw new InvalidOperationException($"GetText failed on: {locator}", ex);
        }
    }

    public static string GetAttribute(By locator, string attribute)
    {
        try { return Driver.FindElement(locator).GetAttribute(attribute); }
        catch (Exception ex)
        {
            Log.Error(ex, "GetAttribute('{Attr}') failed on: {Locator}", attribute, locator);
            throw new InvalidOperationException($"GetAttribute failed on: {locator}", ex);
        }
    }

    public static string GetCssValue(By locator, string property)
    {
        try { return Driver.FindElement(locator).GetCssValue(property); }
        catch (Exception ex)
        {
            Log.Error(ex, "GetCssValue('{Prop}') failed on: {Locator}", property, locator);
            throw new InvalidOperationException($"GetCssValue failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── ELEMENT STATE ────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static bool IsDisplayed(By locator)
    {
        try { return Driver.FindElement(locator).Displayed; }
        catch (NoSuchElementException) { return false; }
        catch (StaleElementReferenceException) { return false; }
    }

    public static bool IsEnabled(By locator)
    {
        try { return Driver.FindElement(locator).Enabled; }
        catch (NoSuchElementException) { return false; }
    }

    public static bool IsSelected(By locator)
    {
        try { return Driver.FindElement(locator).Selected; }
        catch (NoSuchElementException) { return false; }
    }

    public static bool IsPresent(By locator)
    {
        try { Driver.FindElement(locator); return true; }
        catch (NoSuchElementException) { return false; }
    }

    public static int GetElementCount(By locator)
    {
        try { return Driver.FindElements(locator).Count; }
        catch { return 0; }
    }

    // ══════════════════════════════════════════════════════════
    // ── DROPDOWNS ────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void SelectDropdownByText(By locator, string text)
    {
        try
        {
            new SelectElement(Wait().Until(d => { var e = d.FindElement(locator); return e.Displayed ? e : null; })!)
                .SelectByText(text);
            Log.Information("Selected dropdown text '{Text}' on: {Locator}", text, locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SelectDropdownByText('{Text}') failed on: {Locator}", text, locator);
            throw new InvalidOperationException($"Dropdown select by text failed on: {locator}", ex);
        }
    }

    public static void SelectDropdownByValue(By locator, string value)
    {
        try
        {
            new SelectElement(Driver.FindElement(locator)).SelectByValue(value);
            Log.Information("Selected dropdown value '{Value}' on: {Locator}", value, locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SelectDropdownByValue failed on: {Locator}", locator);
            throw new InvalidOperationException($"Dropdown select by value failed on: {locator}", ex);
        }
    }

    public static void SelectDropdownByIndex(By locator, int index)
    {
        try
        {
            new SelectElement(Driver.FindElement(locator)).SelectByIndex(index);
            Log.Information("Selected dropdown index {Index} on: {Locator}", index, locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SelectDropdownByIndex failed on: {Locator}", locator);
            throw new InvalidOperationException($"Dropdown select by index failed on: {locator}", ex);
        }
    }

    public static List<string> GetAllDropdownOptions(By locator)
    {
        try { return new SelectElement(Driver.FindElement(locator)).Options.Select(o => o.Text).ToList(); }
        catch (Exception ex)
        {
            Log.Error(ex, "GetAllDropdownOptions failed on: {Locator}", locator);
            throw new InvalidOperationException($"GetAllDropdownOptions failed on: {locator}", ex);
        }
    }

    public static string GetSelectedDropdownText(By locator)
    {
        try { return new SelectElement(Driver.FindElement(locator)).SelectedOption.Text; }
        catch (Exception ex)
        {
            Log.Error(ex, "GetSelectedDropdownText failed on: {Locator}", locator);
            throw new InvalidOperationException($"GetSelectedDropdownText failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── CHECKBOXES & RADIO ───────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void SetCheckbox(By locator, bool check)
    {
        try
        {
            var cb = Driver.FindElement(locator);
            if (cb.Selected != check) { cb.Click(); Log.Information("Checkbox {Locator} set to {State}", locator, check); }
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SetCheckbox failed on: {Locator}", locator);
            throw new InvalidOperationException($"SetCheckbox failed on: {locator}", ex);
        }
    }

    public static void SelectRadio(By locator)
    {
        try
        {
            var radio = Driver.FindElement(locator);
            if (!radio.Selected) { radio.Click(); Log.Information("Selected radio: {Locator}", locator); }
        }
        catch (Exception ex)
        {
            Log.Error(ex, "SelectRadio failed on: {Locator}", locator);
            throw new InvalidOperationException($"SelectRadio failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── MOUSE / HOVER / DRAG ─────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void Hover(By locator)
    {
        try
        {
            new Actions(Driver).MoveToElement(Driver.FindElement(locator)).Perform();
            Log.Information("Hovered on: {Locator}", locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Hover failed on: {Locator}", locator);
            throw new InvalidOperationException($"Hover failed on: {locator}", ex);
        }
    }

    public static void DragAndDrop(By source, By target)
    {
        try
        {
            new Actions(Driver).DragAndDrop(Driver.FindElement(source), Driver.FindElement(target)).Perform();
            Log.Information("Dragged from {Src} to {Tgt}", source, target);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "DragAndDrop failed");
            throw new InvalidOperationException("DragAndDrop failed", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── SCROLLING ────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void ScrollToElement(By locator)
    {
        try
        {
            ((IJavaScriptExecutor)Driver).ExecuteScript(
                "arguments[0].scrollIntoView({behavior:'smooth',block:'center'});",
                Driver.FindElement(locator));
            Log.Information("Scrolled to: {Locator}", locator);
        }
        catch (Exception ex) { Log.Error(ex, "ScrollToElement failed on: {Locator}", locator); }
    }

    public static void ScrollToTop() =>
        ((IJavaScriptExecutor)Driver).ExecuteScript("window.scrollTo(0,0);");

    public static void ScrollToBottom() =>
        ((IJavaScriptExecutor)Driver).ExecuteScript("window.scrollTo(0,document.body.scrollHeight);");

    // ══════════════════════════════════════════════════════════
    // ── FILE UPLOAD ──────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void UploadFile(By locator, string filePath)
    {
        try
        {
            Driver.FindElement(locator).SendKeys(filePath);
            Log.Information("Uploaded file '{File}' to: {Locator}", filePath, locator);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "UploadFile failed on: {Locator}", locator);
            throw new InvalidOperationException($"UploadFile failed on: {locator}", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── TABLES ───────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static int GetTableRowCount(By tableLocator)
    {
        try { return Driver.FindElement(tableLocator).FindElements(By.TagName("tr")).Count; }
        catch (Exception ex)
        {
            Log.Error(ex, "GetTableRowCount failed on: {Locator}", tableLocator);
            throw new InvalidOperationException($"GetTableRowCount failed on: {tableLocator}", ex);
        }
    }

    public static string GetTableCellText(By tableLocator, int row, int col)
    {
        try
        {
            var rows = Driver.FindElement(tableLocator).FindElements(By.TagName("tr"));
            var cells = rows[row].FindElements(By.TagName("td"));
            if (cells.Count == 0) cells = rows[row].FindElements(By.TagName("th"));
            return cells[col].Text;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "GetTableCellText failed at [{Row},{Col}]", row, col);
            throw new InvalidOperationException($"GetTableCellText failed at [{row},{col}]", ex);
        }
    }

    // ══════════════════════════════════════════════════════════
    // ── ALERTS ───────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void AcceptAlert()
    {
        try { Wait().Until(d => d.SwitchTo().Alert()); Driver.SwitchTo().Alert().Accept(); Log.Information("Alert accepted"); }
        catch (Exception ex) { Log.Error(ex, "AcceptAlert failed"); throw; }
    }

    public static void DismissAlert()
    {
        try { Wait().Until(d => d.SwitchTo().Alert()); Driver.SwitchTo().Alert().Dismiss(); Log.Information("Alert dismissed"); }
        catch (Exception ex) { Log.Error(ex, "DismissAlert failed"); throw; }
    }

    public static string GetAlertText()
    {
        try { Wait().Until(d => d.SwitchTo().Alert()); return Driver.SwitchTo().Alert().Text; }
        catch (Exception ex) { Log.Error(ex, "GetAlertText failed"); throw; }
    }

    public static bool IsAlertPresent()
    {
        try { Driver.SwitchTo().Alert(); return true; }
        catch (NoAlertPresentException) { return false; }
    }

    // ══════════════════════════════════════════════════════════
    // ── FRAMES ───────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void SwitchToFrame(By locator)
    {
        try { Wait().Until(d => d.SwitchTo().Frame(d.FindElement(locator))); Log.Information("Switched to frame: {Locator}", locator); }
        catch (Exception ex) { Log.Error(ex, "SwitchToFrame failed on: {Locator}", locator); throw; }
    }

    public static void SwitchToFrame(int index)
    {
        try { Driver.SwitchTo().Frame(index); Log.Information("Switched to frame index: {Index}", index); }
        catch (Exception ex) { Log.Error(ex, "SwitchToFrame({Index}) failed", index); throw; }
    }

    public static void SwitchToDefaultContent() => Driver.SwitchTo().DefaultContent();
    public static void SwitchToParentFrame() => Driver.SwitchTo().ParentFrame();

    // ══════════════════════════════════════════════════════════
    // ── WINDOWS / TABS ───────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void SwitchToNewWindow()
    {
        try
        {
            var current = Driver.CurrentWindowHandle;
            foreach (var h in Driver.WindowHandles)
            {
                if (h != current) { Driver.SwitchTo().Window(h); Log.Information("Switched to window: {Handle}", h); return; }
            }
            Log.Warning("No new window found");
        }
        catch (Exception ex) { Log.Error(ex, "SwitchToNewWindow failed"); throw; }
    }

    public static void SwitchToWindowByTitle(string title)
    {
        try
        {
            foreach (var h in Driver.WindowHandles)
            {
                Driver.SwitchTo().Window(h);
                if (Driver.Title.Contains(title)) { Log.Information("Switched to window with title: {Title}", title); return; }
            }
            throw new InvalidOperationException($"No window with title: {title}");
        }
        catch (Exception ex) { Log.Error(ex, "SwitchToWindowByTitle failed"); throw; }
    }

    public static int GetWindowCount() => Driver.WindowHandles.Count;

    // ══════════════════════════════════════════════════════════
    // ── JAVASCRIPT ───────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static object? ExecuteJs(string script, params object[] args)
    {
        try { return ((IJavaScriptExecutor)Driver).ExecuteScript(script, args); }
        catch (Exception ex) { Log.Error(ex, "ExecuteJs failed"); throw; }
    }

    public static void HighlightElement(By locator)
    {
        try
        {
            var el = Driver.FindElement(locator);
            var js = (IJavaScriptExecutor)Driver;
            var orig = el.GetAttribute("style") ?? "";
            js.ExecuteScript("arguments[0].setAttribute('style','border:3px solid red;background:#ffffcc');", el);
            Thread.Sleep(300);
            js.ExecuteScript($"arguments[0].setAttribute('style','{orig}');", el);
        }
        catch { /* debug-only, swallow */ }
    }

    // ══════════════════════════════════════════════════════════
    // ── COOKIES ──────────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static Cookie? GetCookie(string name)
    { try { return Driver.Manage().Cookies.GetCookieNamed(name); } catch { return null; } }

    public static void DeleteCookie(string name)
    { try { Driver.Manage().Cookies.DeleteCookieNamed(name); Log.Information("Deleted cookie: {Name}", name); } catch (Exception ex) { Log.Error(ex, "DeleteCookie failed"); } }

    public static void DeleteAllCookies()
    { try { Driver.Manage().Cookies.DeleteAllCookies(); Log.Information("All cookies deleted"); } catch (Exception ex) { Log.Error(ex, "DeleteAllCookies failed"); } }

    // ══════════════════════════════════════════════════════════
    // ── NAVIGATION ───────────────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static void NavigateBack() { Driver.Navigate().Back(); Log.Information("Navigated back"); }
    public static void NavigateForward() { Driver.Navigate().Forward(); Log.Information("Navigated forward"); }
    public static void RefreshPage() { Driver.Navigate().Refresh(); Log.Information("Page refreshed"); }
    public static void NavigateTo(string url) { Driver.Navigate().GoToUrl(url); Log.Information("Navigated to: {Url}", url); }
    public static string GetPageTitle() => Driver.Title;
    public static string GetCurrentUrl() => Driver.Url;

    // ══════════════════════════════════════════════════════════
    // ── COLLECTION HELPERS ───────────────────────────────────
    // ══════════════════════════════════════════════════════════

    public static List<string> GetAllTexts(By locator)
    {
        try { return Driver.FindElements(locator).Select(e => e.Text).ToList(); }
        catch (Exception ex) { Log.Error(ex, "GetAllTexts failed on: {Locator}", locator); return new List<string>(); }
    }

    public static void ClickElementByText(By locator, string text)
    {
        try
        {
            foreach (var el in Driver.FindElements(locator))
            {
                if (el.Text.Trim().Equals(text, StringComparison.OrdinalIgnoreCase))
                { el.Click(); Log.Information("Clicked element with text '{Text}'", text); return; }
            }
            throw new InvalidOperationException($"No element with text: {text}");
        }
        catch (Exception ex) { Log.Error(ex, "ClickElementByText failed"); throw; }
    }
}
`;
}

function seleniumCSharpBaseTest(ns, url) {
  return `using NUnit.Framework;
using ${ns}.Config;
using ${ns}.Drivers;
using ${ns}.Utils;

namespace ${ns}.Tests;

/// <summary>
/// Base test class — all NUnit test classes should extend this.
/// </summary>
public class BaseTest
{
    [SetUp]
    public void SetUp()
    {
        DriverManager.InitDriver();
        DriverManager.Driver.Navigate().GoToUrl(ConfigReader.Get("BaseUrl", "${url}"));
    }

    [TearDown]
    public void TearDown()
    {
        if (TestContext.CurrentContext.Result.Outcome.Status == NUnit.Framework.Interfaces.TestStatus.Failed)
        {
            ScreenshotHelper.Capture(TestContext.CurrentContext.Test.Name);
        }
        DriverManager.QuitDriver();
    }
}
`;
}

function seleniumCSharpTestTemplate(tc, url, className, ns) {
  return `using NUnit.Framework;
using OpenQA.Selenium;
using ${ns}.Drivers;

namespace ${ns}.Tests;

/// <summary>
/// Test: ${tc.title}
/// </summary>
[TestFixture]
public class ${className} : BaseTest
{
    [Test, Description("${(tc.description || tc.title).replace(/"/g, '\\"')}")]
    public void ${className}Test()
    {
        // TODO: Implement test steps for: ${tc.title}
${(tc.steps || ['// Add your test steps here']).map(s => `        // ${s}`).join('\n')}

        Assert.That(DriverManager.Driver.Title, Is.Not.Null.And.Not.Empty,
            "Page title should not be empty");
    }
}
`;
}

function seleniumCSharpSampleTest(ns, url) {
  return `using NUnit.Framework;
using OpenQA.Selenium;
using ${ns}.Drivers;
using ${ns}.Utils;

namespace ${ns}.Tests;

/// <summary>
/// Sample test class — replace with your actual test cases.
/// </summary>
[TestFixture]
public class SampleTests : BaseTest
{
    [Test, Category("Smoke"), Description("Verify page loads successfully")]
    public void TestPageLoad()
    {
        WaitHelper.WaitForPageLoad();
        Assert.That(DriverManager.Driver.Title, Is.Not.Null, "Page title should not be null");
    }

    [Test, Category("Smoke"), Description("Verify page title is not empty")]
    public void TestPageTitle()
    {
        Assert.That(DriverManager.Driver.Title, Is.Not.Empty, "Page title should not be empty");
    }

    [Test, Category("Regression"), Description("Verify page URL")]
    public void TestPageUrl()
    {
        Assert.That(DriverManager.Driver.Url, Does.Contain("${url.replace(/^https?:\/\//, '')}"),
            "URL should contain the base domain");
    }

    [Test, Category("Regression"), Description("Capture screenshot")]
    public void TestScreenshotCapture()
    {
        var path = ScreenshotHelper.Capture("SampleTest");
        Assert.That(path, Is.Not.Null, "Screenshot path should not be null");
    }
}
`;
}

function seleniumCSharpFeatureFile(url) {
  return `# Sample Feature File
# Generated by Auto-PlayPilot

Feature: Sample Application Tests
  As a user of the application
  I want to verify core functionality
  So that I can ensure the application works correctly

  Background:
    Given I am on the application home page

  @smoke @critical
  Scenario: Verify home page loads successfully
    Then I should see the page title
    And the page should be fully loaded

  @regression
  Scenario Outline: Validate form inputs
    When I enter "<value>" in the "<field>" field
    Then I should see text "<expected>"

    Examples:
      | field    | value         | expected      |
      | username | testuser      | testuser      |
      | email    | test@test.com | test@test.com |
`;
}

function seleniumCSharpCommonSteps(ns, url) {
  return `using TechTalk.SpecFlow;
using NUnit.Framework;
using ${ns}.Config;
using ${ns}.Drivers;
using ${ns}.Utils;

namespace ${ns}.StepDefinitions;

[Binding]
public class CommonSteps
{
    [Given("I am on the application home page")]
    public void GivenIAmOnTheHomePage()
    {
        DriverManager.Driver.Navigate().GoToUrl(ConfigReader.Get("BaseUrl", "${url}"));
        WaitHelper.WaitForPageLoad();
    }

    [Then("I should see the page title")]
    public void ThenIShouldSeeThePageTitle()
    {
        Assert.That(DriverManager.Driver.Title, Is.Not.Null.And.Not.Empty);
    }

    [Then("the page should be fully loaded")]
    public void ThenThePageShouldBeFullyLoaded()
    {
        WaitHelper.WaitForPageLoad();
    }

    [When("I enter {string} in the {string} field")]
    public void WhenIEnterInTheField(string value, string field)
    {
        DriverManager.Driver.FindElement(OpenQA.Selenium.By.Name(field)).SendKeys(value);
    }

    [Then("I should see text {string}")]
    public void ThenIShouldSeeText(string text)
    {
        Assert.That(DriverManager.Driver.PageSource, Does.Contain(text));
    }
}
`;
}

function seleniumCSharpHooks(ns) {
  return `using TechTalk.SpecFlow;
using ${ns}.Drivers;
using ${ns}.Utils;

namespace ${ns}.Hooks;

[Binding]
public class ScenarioHooks
{
    [BeforeScenario]
    public void BeforeScenario()
    {
        DriverManager.InitDriver();
    }

    [AfterScenario]
    public void AfterScenario(ScenarioContext context)
    {
        if (context.TestError != null)
        {
            ScreenshotHelper.Capture(context.ScenarioInfo.Title);
        }
        DriverManager.QuitDriver();
    }
}
`;
}

function csharpGitignore() {
  return `bin/
obj/
.vs/
*.user
*.suo
*.cache
TestResults/
Reports/
Screenshots/
logs/
.env
*.nupkg
`;
}

function seleniumCSharpFrameworkGuide(opts, useSpecFlow) {
  return `# Selenium C# Framework Guide

## Overview
This is a **Selenium 4 + .NET 8 + ${useSpecFlow ? 'SpecFlow BDD' : 'NUnit'}** test automation framework
generated by Auto-PlayPilot.

## Prerequisites
- .NET 8 SDK
- Chrome / Firefox / Edge browser

## Quick Start

\`\`\`bash
# Restore packages
dotnet restore

# Run all tests
dotnet test

# Run by category
dotnet test --filter "TestCategory=Smoke"

# Run with verbose output
dotnet test --logger "console;verbosity=detailed"
\`\`\`

${useSpecFlow ? `## SpecFlow / BDD
- Feature files: \`Features/\`
- Step definitions: \`StepDefinitions/\`
- Hooks: \`Hooks/\`
` : ''}

## Key Components
| Component | Location | Purpose |
|-----------|----------|---------|
| Page Objects | \`Pages/\` | Page Object Model classes |
| Tests | \`Tests/\` | NUnit test classes |
| Utilities | \`Utils/\` | Reusable helpers |
| Config | \`appsettings.json\` | Environment configuration |
| Driver | \`Drivers/\` | Thread-safe WebDriver management |
`;
}

function seleniumCSharpFolderStructure(useSpecFlow) {
  return `# Folder Structure

\`\`\`
├── ${useSpecFlow ? 'ProjectName' : 'ProjectName'}.csproj   # .NET project file
├── appsettings.json              # Test configuration
├── Config/
│   └── ConfigReader.cs           # Configuration reader
├── Drivers/
│   └── DriverManager.cs          # Thread-safe driver factory
├── Pages/
│   └── BasePage.cs               # Base POM with helpers
├── Utils/
│   ├── WaitHelper.cs             # Explicit waits
│   ├── ScreenshotHelper.cs       # Screenshot capture
│   └── ElementHelper.cs          # Extended interactions
├── Tests/
│   ├── BaseTest.cs               # Setup/teardown lifecycle
│   └── SampleTests.cs            # Sample test class
${useSpecFlow ? `├── Features/
│   └── Sample.feature            # Gherkin scenarios
├── StepDefinitions/
│   └── CommonSteps.cs            # Step implementations
├── Hooks/
│   └── ScenarioHooks.cs          # SpecFlow hooks` : ''}
├── Reports/                      # Generated reports
├── Screenshots/                  # Failure screenshots
└── docs/                         # Documentation
\`\`\`
`;
}

function seleniumCSharpTestDataHelper(ns) {
  return `using System.Text.Json;
using Serilog;

namespace ${ns}.Utils;

/// <summary>
/// Test data management: JSON loading, random data generation, and data factories.
/// </summary>
public static class TestDataHelper
{
    private static readonly ILogger Log = Serilog.Log.ForContext(typeof(TestDataHelper));
    private static readonly Random Rng = new();

    // ── JSON Data Loading ────────────────────────────────────────

    /// <summary>Load JSON file and deserialize to type T.</summary>
    public static T LoadJson<T>(string filePath)
    {
        try
        {
            var json = File.ReadAllText(filePath);
            Log.Information("Loaded test data from: {File}", filePath);
            return JsonSerializer.Deserialize<T>(json)!;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Failed to load JSON from: {File}", filePath);
            throw;
        }
    }

    /// <summary>Load JSON file as dynamic JsonDocument.</summary>
    public static JsonDocument LoadJsonDocument(string filePath)
    {
        var json = File.ReadAllText(filePath);
        return JsonDocument.Parse(json);
    }

    // ── Random Data Generation ───────────────────────────────────

    public static string RandomString(int length = 10)
    {
        const string chars = "abcdefghijklmnopqrstuvwxyz0123456789";
        return new string(Enumerable.Range(0, length).Select(_ => chars[Rng.Next(chars.Length)]).ToArray());
    }

    public static string RandomEmail(string domain = "test.com")
        => $"user_{RandomString(8)}@{domain}";

    public static int RandomNumber(int min = 1, int max = 10000)
        => Rng.Next(min, max + 1);

    public static string RandomPhone()
        => $"+1{Rng.Next(200, 999)}{Rng.Next(1000000, 9999999)}";

    public static DateTime RandomDate(int daysBack = 365)
        => DateTime.Now.AddDays(-Rng.Next(0, daysBack));

    public static string Uuid() => Guid.NewGuid().ToString();

    public static string Timestamp() => DateTime.UtcNow.ToString("o");

    public static string RandomFromList(params string[] items)
        => items[Rng.Next(items.Length)];

    // ── Deep Clone ───────────────────────────────────────────────

    public static T DeepClone<T>(T obj)
    {
        var json = JsonSerializer.Serialize(obj);
        return JsonSerializer.Deserialize<T>(json)!;
    }
}
`;
}

function seleniumCSharpUtilsReference() {
  return `# Utils API Reference — Selenium C# (.NET)

> Auto-generated documentation for all utility classes in the framework.

---

## ElementHelper

Comprehensive element interaction helper with Serilog logging and try-catch error handling.

### Click Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`Click(By)\` | Click element (waits for clickable, falls back to JS click) | locator |
| \`JsClick(By)\` | Click via JavaScript | locator |
| \`DoubleClick(By)\` | Double-click element | locator |
| \`RightClick(By)\` | Context click element | locator |

### Text Input

| Method | Description | Parameters |
|--------|-------------|------------|
| \`ClearAndType(By, string)\` | Clear field and type text | locator, text |
| \`SendKeys(By, string)\` | Send keys to element | locator, keys |
| \`ClearField(By)\` | Clear input field | locator |

### Reading Values

| Method | Description | Returns |
|--------|-------------|---------|
| \`GetText(By)\` | Get visible text | string |
| \`GetAttribute(By, string)\` | Get attribute value | string |
| \`GetCssValue(By, string)\` | Get CSS property value | string |

### State Checks

| Method | Description | Returns |
|--------|-------------|---------|
| \`IsDisplayed(By)\` | Check if displayed (safe) | bool |
| \`IsEnabled(By)\` | Check if enabled | bool |
| \`IsSelected(By)\` | Check if selected | bool |
| \`IsPresent(By)\` | Check if exists in DOM | bool |
| \`GetElementCount(By)\` | Count matching elements | int |

### Dropdowns

| Method | Description | Parameters |
|--------|-------------|------------|
| \`SelectDropdownByText(By, string)\` | Select by visible text | locator, text |
| \`SelectDropdownByValue(By, string)\` | Select by value attribute | locator, value |
| \`SelectDropdownByIndex(By, int)\` | Select by index | locator, index |
| \`GetAllDropdownOptions(By)\` | Get all option texts | locator |
| \`GetSelectedDropdownText(By)\` | Get selected option text | locator |

### Checkboxes & Radio

| Method | Description | Parameters |
|--------|-------------|------------|
| \`SetCheckbox(By, bool)\` | Set checkbox state | locator, check |
| \`SelectRadio(By)\` | Select radio button | locator |

### Mouse Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`Hover(By)\` | Hover over element | locator |
| \`DragAndDrop(By, By)\` | Drag source to target | source, target |

### Scrolling

| Method | Description | Parameters |
|--------|-------------|------------|
| \`ScrollToElement(By)\` | Scroll element to center | locator |
| \`ScrollToTop()\` | Scroll page to top | — |
| \`ScrollToBottom()\` | Scroll page to bottom | — |

### Alerts

| Method | Description | Returns |
|--------|-------------|---------|
| \`AcceptAlert()\` | Accept alert dialog | void |
| \`DismissAlert()\` | Dismiss alert dialog | void |
| \`GetAlertText()\` | Get alert text | string |
| \`IsAlertPresent()\` | Check if alert is present | bool |

### Frames & Windows

| Method | Description | Parameters |
|--------|-------------|------------|
| \`SwitchToFrame(By)\` | Switch to frame by locator | locator |
| \`SwitchToFrame(int)\` | Switch to frame by index | index |
| \`SwitchToDefaultContent()\` | Switch to default content | — |
| \`SwitchToNewWindow()\` | Switch to latest window/tab | — |
| \`SwitchToWindowByTitle(string)\` | Switch by window title | title |
| \`GetWindowCount()\` | Count open windows | — |

### JavaScript & Cookies

| Method | Description | Parameters |
|--------|-------------|------------|
| \`ExecuteJs(string, params)\` | Execute JavaScript | script, args |
| \`HighlightElement(By)\` | Highlight for debugging | locator |
| \`GetCookie(string)\` | Get cookie by name | name |
| \`DeleteCookie(string)\` | Delete cookie by name | name |
| \`DeleteAllCookies()\` | Delete all cookies | — |

### Navigation & Collections

| Method | Description | Returns |
|--------|-------------|---------|
| \`NavigateBack()\` | Go back | void |
| \`NavigateForward()\` | Go forward | void |
| \`RefreshPage()\` | Refresh page | void |
| \`NavigateTo(string)\` | Navigate to URL | void |
| \`GetPageTitle()\` | Get page title | string |
| \`GetCurrentUrl()\` | Get current URL | string |
| \`GetAllTexts(By)\` | Get text from all matches | List\\<string\\> |
| \`ClickElementByText(By, string)\` | Click element matching text | locator, text |

---

## WaitHelper

Explicit and fluent wait strategies.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`WaitForVisible(By, int?)\` | Wait for element visible | locator, timeout |
| \`WaitForClickable(By, int?)\` | Wait for element clickable | locator, timeout |
| \`WaitForInvisible(By, int?)\` | Wait for element hidden | locator, timeout |
| \`WaitForPageLoad(int?)\` | Wait for page ready state | timeout |
| \`WaitForUrlContains(string, int?)\` | Wait for URL pattern | pattern, timeout |
| \`FluentWait(Func, int?, int?)\` | Custom polling wait | condition, timeout, interval |

---

## ScreenshotHelper

Screenshot capture utility.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`CaptureScreenshot(IWebDriver, string)\` | Take full-page screenshot | driver, testName |
| \`GetScreenshotPath()\` | Get screenshots directory | — |

---

## TestDataHelper

Test data management and random data generation.

| Method | Description | Returns |
|--------|-------------|---------|
| \`LoadJson<T>(string)\` | Load JSON file as typed object | T |
| \`LoadJsonDocument(string)\` | Load JSON as JsonDocument | JsonDocument |
| \`RandomString(int)\` | Random alphanumeric string | string |
| \`RandomEmail(string?)\` | Random email address | string |
| \`RandomNumber(int, int)\` | Random integer in range | int |
| \`RandomPhone()\` | Random US phone number | string |
| \`RandomDate(int)\` | Random date within N days back | DateTime |
| \`Uuid()\` | Generate UUID | string |
| \`Timestamp()\` | Current ISO timestamp | string |
| \`RandomFromList(params string[])\` | Pick random from list | string |
| \`DeepClone<T>(T)\` | Deep clone via JSON | T |

---

## BasePage

Base Page Object Model class with built-in helpers.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`NavigateTo(string)\` | Open URL | url |
| \`Click(By)\` | Click element | locator |
| \`Type(By, string)\` | Clear and type | locator, text |
| \`GetText(By)\` | Get element text | locator |
| \`IsDisplayed(By)\` | Check if displayed | locator |
| \`WaitForVisible(By, int?)\` | Wait until visible | locator, timeout |
| \`WaitForClickable(By, int?)\` | Wait until clickable | locator, timeout |
| \`GetPageTitle()\` | Get current title | — |
| \`TakeScreenshot(string)\` | Capture screenshot | name |

---

## ConfigReader

Configuration reader for \`appsettings.json\`.

| Property | Description | Type |
|----------|-------------|------|
| \`BaseUrl\` | Application base URL | string |
| \`Browser\` | Browser name (chrome/firefox/edge) | string |
| \`Headless\` | Run headless mode | bool |
| \`ImplicitWaitSeconds\` | Implicit wait timeout | int |
| \`PageLoadTimeoutSeconds\` | Page load timeout | int |
| \`ScreenshotOnFailure\` | Auto-capture on failure | bool |

---

## DriverManager

Thread-safe WebDriver lifecycle management.

| Property/Method | Description |
|-----------------|-------------|
| \`Driver\` | Get current thread's WebDriver |
| \`InitDriver(string?)\` | Initialize browser (chrome/firefox/edge) |
| \`QuitDriver()\` | Quit and dispose driver |
`;
}

function seleniumCSharpBestPractices() {
  return `# Best Practices — Selenium C# (.NET)

## Page Object Model

### Keep Page Objects Focused
Each page object should represent one page or component.

${'```'}csharp
// Good — Focused page object
public class LoginPage : BasePage
{
    private readonly By _emailField = By.Id("email");
    private readonly By _passwordField = By.Id("password");
    private readonly By _submitBtn = By.Id("submit");

    public LoginPage(IWebDriver driver) : base(driver) { }

    public void Login(string email, string password)
    {
        Type(_emailField, email);
        Type(_passwordField, password);
        Click(_submitBtn);
    }
}

// Bad — Too many responsibilities
public class AppPage : BasePage
{
    public void Login() { /* ... */ }
    public void Register() { /* ... */ }
    public void Checkout() { /* ... */ }
}
${'```'}

## Test Design

### Follow AAA Pattern
Arrange, Act, Assert — structure tests clearly.

${'```'}csharp
[Test]
[Category("Smoke")]
public void ShouldDisplayError_WhenLoginWithInvalidCredentials()
{
    // Arrange
    var email = TestDataHelper.RandomEmail();

    // Act
    ElementHelper.ClearAndType(By.Id("email"), email);
    ElementHelper.ClearAndType(By.Id("password"), "wrong");
    ElementHelper.Click(By.Id("submit"));

    // Assert
    Assert.That(ElementHelper.IsDisplayed(By.CssSelector(".error-message")), Is.True);
}
${'```'}

### Use Meaningful Test Names
${'```'}csharp
// Good
[Test] public void ShouldDisplayError_WhenLoginWithInvalidCredentials() { }

// Bad
[Test] public void Test1() { }
${'```'}

### Keep Tests Independent
Each test must run independently — no shared state between tests.

## Selectors

### Prefer Stable Selectors
${'```'}csharp
// Best — Data test ID
By.CssSelector("[data-testid='submit-button']")

// Good — ID
By.Id("submit-btn")

// Okay — CSS selector
By.CssSelector("#form .submit")

// Avoid — Fragile XPath
By.XPath("//div[3]/form/button[2]")
${'```'}

## Waits

### Never Use Thread.Sleep()
${'```'}csharp
// Good — Explicit wait
WaitHelper.WaitForVisible(By.Id("result"));

// Bad — Hard-coded wait
Thread.Sleep(5000);
${'```'}

## Configuration

- All settings in ${'`'}appsettings.json${'`'}
- Use ${'`'}ConfigReader${'`'} for type-safe access
- Override via environment variables for CI/CD

## Parallel Execution

- ${'`'}DriverManager${'`'} uses ${'`'}ThreadLocal<IWebDriver>${'`'} — safe for parallel runs
- Configure in ${'`'}.runsettings${'`'}: ${'`'}<MaxCpuCount>0</MaxCpuCount>${'`'}
- Or via CLI: ${'`'}dotnet test --settings .runsettings${'`'}

## Error Handling

${'```'}csharp
// ElementHelper methods already have try-catch with Serilog logging.
// For custom test-level error handling:
try
{
    ElementHelper.Click(By.Id("submit"));
}
catch (Exception ex)
{
    Log.Error(ex, "Custom error context");
    ScreenshotHelper.CaptureScreenshot(driver, "error_submit");
    throw;
}
${'```'}
`;
}

// ══════════════════════════════════════════════════════════════
// ── PYTHON SELENIUM TEMPLATE FUNCTIONS ──────────────────────
// ══════════════════════════════════════════════════════════════

function seleniumPythonRequirements(opts, useBehave) {
  const reports = opts.reports || [];
  const hasAllure = reports.some(r => r.toLowerCase() === 'allure');
  let deps = `selenium==4.27.1
webdriver-manager==4.0.2
pytest==8.3.4
pytest-html==4.1.1
pytest-xdist==3.5.0
PyYAML==6.0.2
python-dotenv==1.0.1
Faker==33.1.0`;
  if (hasAllure) deps += '\nallure-pytest==2.13.5';
  if (useBehave) deps += '\nbehave==1.2.6\nbehave-html-formatter==0.9.10';
  return deps + '\n';
}

function seleniumPythonPytestIni() {
  return `[pytest]
testpaths = tests
python_files = test_*.py
python_classes = Test*
python_functions = test_*
addopts = -v --tb=short --html=reports/report.html --self-contained-html
markers =
    smoke: Smoke test cases
    regression: Regression test cases
    sanity: Sanity test cases
`;
}

function seleniumPythonConfigYaml(url) {
  return `# Test Configuration
base_url: "${url}"
browser: chrome
headless: false
implicit_wait: 10
explicit_wait: 15
page_load_timeout: 30
maximize: true

# Screenshot Settings
screenshot_on_failure: true
screenshot_path: screenshots/

# Report Settings
report_path: reports/
`;
}

function seleniumPythonConfigReader() {
  return `import os
import yaml


class ConfigReader:
    """Reads configuration from config.yaml file."""

    _config = None

    @classmethod
    def _load(cls):
        if cls._config is None:
            config_path = os.path.join(
                os.path.dirname(os.path.abspath(__file__)), "config.yaml"
            )
            with open(config_path, "r") as f:
                cls._config = yaml.safe_load(f)
        return cls._config

    @classmethod
    def get(cls, key, default=None):
        """Get a config value. Supports env var override via uppercase key."""
        env_val = os.environ.get(key.upper())
        if env_val is not None:
            return env_val
        return cls._load().get(key, default)

    @classmethod
    def get_bool(cls, key, default=False):
        val = cls.get(key, default)
        if isinstance(val, bool):
            return val
        return str(val).lower() in ("true", "1", "yes")

    @classmethod
    def get_int(cls, key, default=0):
        try:
            return int(cls.get(key, default))
        except (ValueError, TypeError):
            return default
`;
}

function seleniumPythonDriverManager() {
  return `import threading
from selenium import webdriver
from selenium.webdriver.chrome.service import Service as ChromeService
from selenium.webdriver.firefox.service import Service as FirefoxService
from selenium.webdriver.edge.service import Service as EdgeService
from webdriver_manager.chrome import ChromeDriverManager
from webdriver_manager.firefox import GeckoDriverManager
from webdriver_manager.microsoft import EdgeChromiumDriverManager
from config.config_reader import ConfigReader


class DriverManager:
    """Thread-safe WebDriver manager for parallel execution."""

    _driver = threading.local()

    @classmethod
    def get_driver(cls):
        driver = getattr(cls._driver, "instance", None)
        if driver is None:
            raise RuntimeError("Driver not initialised. Call init_driver() first.")
        return driver

    @classmethod
    def init_driver(cls, browser=None):
        if getattr(cls._driver, "instance", None) is not None:
            return cls._driver.instance

        browser = browser or ConfigReader.get("browser", "chrome")
        headless = ConfigReader.get_bool("headless", False)

        if browser.lower() == "firefox":
            opts = webdriver.FirefoxOptions()
            if headless:
                opts.add_argument("--headless")
            driver = webdriver.Firefox(
                service=FirefoxService(GeckoDriverManager().install()), options=opts
            )
        elif browser.lower() == "edge":
            opts = webdriver.EdgeOptions()
            if headless:
                opts.add_argument("--headless")
            driver = webdriver.Edge(
                service=EdgeService(EdgeChromiumDriverManager().install()), options=opts
            )
        else:
            opts = webdriver.ChromeOptions()
            if headless:
                opts.add_argument("--headless=new")
            opts.add_argument("--disable-gpu")
            opts.add_argument("--no-sandbox")
            opts.add_argument("--disable-dev-shm-usage")
            driver = webdriver.Chrome(
                service=ChromeService(ChromeDriverManager().install()), options=opts
            )

        implicit_wait = ConfigReader.get_int("implicit_wait", 10)
        page_load = ConfigReader.get_int("page_load_timeout", 30)
        driver.implicitly_wait(implicit_wait)
        driver.set_page_load_timeout(page_load)
        if ConfigReader.get_bool("maximize", True):
            driver.maximize_window()

        cls._driver.instance = driver
        return driver

    @classmethod
    def quit_driver(cls):
        driver = getattr(cls._driver, "instance", None)
        if driver:
            driver.quit()
            cls._driver.instance = None
`;
}

function seleniumPythonBasePage() {
  return `from selenium.webdriver.common.by import By
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.support.ui import WebDriverWait, Select
from selenium.webdriver.support import expected_conditions as EC
from drivers.driver_manager import DriverManager
from utils.logger_helper import logger


class BasePage:
    """Base page object with reusable Selenium helper methods.
    All page objects should extend this class.
    """

    def __init__(self):
        self.driver = DriverManager.get_driver()
        self.wait = WebDriverWait(self.driver, 15)

    # ── Navigation ─────────────────────────────────────
    def navigate_to(self, url):
        self.driver.get(url)
        logger.info(f"Navigated to: {url}")

    @property
    def page_title(self):
        return self.driver.title

    @property
    def current_url(self):
        return self.driver.current_url

    # ── Click ──────────────────────────────────────────
    def click(self, locator):
        self.wait_for_clickable(locator).click()
        logger.info(f"Clicked element: {locator}")

    # ── Input ──────────────────────────────────────────
    def type_text(self, locator, text):
        el = self.wait_for_visible(locator)
        el.clear()
        el.send_keys(text)
        logger.info(f"Typed '{text}' into: {locator}")

    # ── Read ───────────────────────────────────────────
    def get_text(self, locator):
        return self.wait_for_visible(locator).text

    def get_attribute(self, locator, attr):
        return self.wait_for_visible(locator).get_attribute(attr)

    # ── Visibility ─────────────────────────────────────
    def is_displayed(self, locator):
        try:
            return self.driver.find_element(*locator).is_displayed()
        except Exception:
            return False

    # ── Dropdowns ──────────────────────────────────────
    def select_by_visible_text(self, locator, text):
        Select(self.wait_for_visible(locator)).select_by_visible_text(text)

    def select_by_value(self, locator, value):
        Select(self.wait_for_visible(locator)).select_by_value(value)

    # ── Waits ──────────────────────────────────────────
    def wait_for_visible(self, locator):
        return self.wait.until(EC.visibility_of_element_located(locator))

    def wait_for_clickable(self, locator):
        return self.wait.until(EC.element_to_be_clickable(locator))

    def wait_for_invisible(self, locator):
        return self.wait.until(EC.invisibility_of_element_located(locator))

    # ── Actions ────────────────────────────────────────
    def hover(self, locator):
        ActionChains(self.driver).move_to_element(
            self.driver.find_element(*locator)
        ).perform()

    # ── JavaScript ─────────────────────────────────────
    def execute_js(self, script, *args):
        return self.driver.execute_script(script, *args)

    def scroll_to_element(self, locator):
        el = self.driver.find_element(*locator)
        self.execute_js(
            "arguments[0].scrollIntoView({behavior:'smooth',block:'center'});", el
        )

    # ── Alerts ─────────────────────────────────────────
    def accept_alert(self):
        self.driver.switch_to.alert.accept()

    def dismiss_alert(self):
        self.driver.switch_to.alert.dismiss()

    # ── Frames ─────────────────────────────────────────
    def switch_to_frame(self, locator):
        self.driver.switch_to.frame(self.driver.find_element(*locator))

    def switch_to_default(self):
        self.driver.switch_to.default_content()
`;
}

function seleniumPythonWaitHelper() {
  return `from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import NoSuchElementException, StaleElementReferenceException
from drivers.driver_manager import DriverManager


class WaitHelper:
    """Advanced wait utilities for Selenium tests."""

    @staticmethod
    def wait_for_visible(locator, timeout=15):
        return WebDriverWait(DriverManager.get_driver(), timeout).until(
            EC.visibility_of_element_located(locator)
        )

    @staticmethod
    def wait_for_clickable(locator, timeout=15):
        return WebDriverWait(DriverManager.get_driver(), timeout).until(
            EC.element_to_be_clickable(locator)
        )

    @staticmethod
    def wait_for_invisible(locator, timeout=15):
        return WebDriverWait(DriverManager.get_driver(), timeout).until(
            EC.invisibility_of_element_located(locator)
        )

    @staticmethod
    def wait_for_url_contains(url_part, timeout=15):
        return WebDriverWait(DriverManager.get_driver(), timeout).until(
            EC.url_contains(url_part)
        )

    @staticmethod
    def wait_for_page_load(timeout=30):
        WebDriverWait(DriverManager.get_driver(), timeout).until(
            lambda d: d.execute_script("return document.readyState") == "complete"
        )

    @staticmethod
    def fluent_wait(condition, timeout=15, poll_frequency=0.5):
        return WebDriverWait(
            DriverManager.get_driver(),
            timeout,
            poll_frequency=poll_frequency,
            ignored_exceptions=[NoSuchElementException, StaleElementReferenceException],
        ).until(condition)
`;
}

function seleniumPythonScreenshotHelper() {
  return `import os
from datetime import datetime
from drivers.driver_manager import DriverManager
from utils.logger_helper import logger


class ScreenshotHelper:
    """Screenshot capture utilities."""

    @staticmethod
    def capture(test_name, directory="screenshots"):
        os.makedirs(directory, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        safe_name = test_name.replace(" ", "_").replace("/", "_")
        file_path = os.path.join(directory, f"{safe_name}_{timestamp}.png")
        try:
            DriverManager.get_driver().save_screenshot(file_path)
            logger.info(f"Screenshot saved: {file_path}")
            return file_path
        except Exception as e:
            logger.error(f"Failed to capture screenshot: {e}")
            return None
`;
}

function seleniumPythonElementHelper() {
  return `import logging
from typing import List, Optional
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import Select, WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import (
    NoSuchElementException,
    StaleElementReferenceException,
    TimeoutException,
    NoAlertPresentException,
    ElementClickInterceptedException,
)
from drivers.driver_manager import DriverManager

logger = logging.getLogger("automation.element_helper")
DEFAULT_TIMEOUT = 15


class ElementHelper:
    """Comprehensive element interaction helper with logging and error handling.
    Provides reusable methods for all common Selenium interactions.
    """

    # ══════════════════════════════════════════════════════════
    # ── PRIVATE HELPERS ───────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @staticmethod
    def _driver():
        return DriverManager.get_driver()

    @classmethod
    def _wait(cls, timeout=DEFAULT_TIMEOUT):
        return WebDriverWait(cls._driver(), timeout)

    # ══════════════════════════════════════════════════════════
    # ── CLICK ACTIONS ─────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def click(cls, locator, timeout=DEFAULT_TIMEOUT):
        """Click element after waiting for it to be clickable."""
        try:
            cls._wait(timeout).until(EC.element_to_be_clickable(locator)).click()
            logger.info(f"Clicked element: {locator}")
        except ElementClickInterceptedException:
            logger.warning(f"Click intercepted on {locator}. Trying JS click.")
            cls.js_click(locator)
        except TimeoutException as e:
            logger.error(f"Element not clickable within {timeout}s: {locator}")
            raise RuntimeError(f"Element not clickable: {locator}") from e
        except Exception as e:
            logger.error(f"Click failed on: {locator} — {e}")
            raise RuntimeError(f"Click failed on: {locator}") from e

    @classmethod
    def js_click(cls, locator):
        """Click element using JavaScript (for obscured elements)."""
        try:
            el = cls._driver().find_element(*locator)
            cls._driver().execute_script("arguments[0].click();", el)
            logger.info(f"JS-clicked element: {locator}")
        except Exception as e:
            logger.error(f"JS click failed on: {locator} — {e}")
            raise RuntimeError(f"JS click failed on: {locator}") from e

    @classmethod
    def double_click(cls, locator, timeout=DEFAULT_TIMEOUT):
        """Double-click an element."""
        try:
            el = cls._wait(timeout).until(EC.element_to_be_clickable(locator))
            ActionChains(cls._driver()).double_click(el).perform()
            logger.info(f"Double-clicked: {locator}")
        except Exception as e:
            logger.error(f"Double-click failed on: {locator} — {e}")
            raise RuntimeError(f"Double-click failed on: {locator}") from e

    @classmethod
    def right_click(cls, locator, timeout=DEFAULT_TIMEOUT):
        """Right-click (context click) an element."""
        try:
            el = cls._wait(timeout).until(EC.element_to_be_clickable(locator))
            ActionChains(cls._driver()).context_click(el).perform()
            logger.info(f"Right-clicked: {locator}")
        except Exception as e:
            logger.error(f"Right-click failed on: {locator} — {e}")
            raise RuntimeError(f"Right-click failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── TEXT INPUT ────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def clear_and_type(cls, locator, text, timeout=DEFAULT_TIMEOUT):
        """Clear field and type text."""
        try:
            el = cls._wait(timeout).until(EC.visibility_of_element_located(locator))
            el.clear()
            el.send_keys(text)
            logger.info(f"Typed '{text}' into: {locator}")
        except Exception as e:
            logger.error(f"Type failed on: {locator} — {e}")
            raise RuntimeError(f"Type failed on: {locator}") from e

    @classmethod
    def js_clear_and_type(cls, locator, text):
        """Clear field using JS and type (for non-standard inputs)."""
        try:
            el = cls._driver().find_element(*locator)
            cls._driver().execute_script("arguments[0].value='';", el)
            el.send_keys(text)
            logger.info(f"JS-typed '{text}' into: {locator}")
        except Exception as e:
            logger.error(f"JS type failed on: {locator} — {e}")
            raise RuntimeError(f"JS type failed on: {locator}") from e

    @classmethod
    def send_keys(cls, locator, *keys, timeout=DEFAULT_TIMEOUT):
        """Send keyboard keys to an element."""
        try:
            cls._wait(timeout).until(EC.visibility_of_element_located(locator)).send_keys(*keys)
            logger.info(f"Sent keys to: {locator}")
        except Exception as e:
            logger.error(f"SendKeys failed on: {locator} — {e}")
            raise RuntimeError(f"SendKeys failed on: {locator}") from e

    @classmethod
    def clear_field(cls, locator, timeout=DEFAULT_TIMEOUT):
        """Clear input field."""
        try:
            cls._wait(timeout).until(EC.visibility_of_element_located(locator)).clear()
            logger.info(f"Cleared field: {locator}")
        except Exception as e:
            logger.error(f"Clear failed on: {locator} — {e}")
            raise RuntimeError(f"Clear failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── TEXT / ATTRIBUTE READING ──────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def get_text(cls, locator, timeout=DEFAULT_TIMEOUT) -> str:
        """Get visible text of an element."""
        try:
            text = cls._wait(timeout).until(EC.visibility_of_element_located(locator)).text
            logger.info(f"Got text '{text}' from: {locator}")
            return text
        except Exception as e:
            logger.error(f"get_text failed on: {locator} — {e}")
            raise RuntimeError(f"get_text failed on: {locator}") from e

    @classmethod
    def get_attribute(cls, locator, attribute) -> Optional[str]:
        """Get the value of an attribute."""
        try:
            return cls._driver().find_element(*locator).get_attribute(attribute)
        except Exception as e:
            logger.error(f"get_attribute('{attribute}') failed on: {locator} — {e}")
            raise RuntimeError(f"get_attribute failed on: {locator}") from e

    @classmethod
    def get_css_value(cls, locator, prop) -> str:
        """Get CSS property value."""
        try:
            return cls._driver().find_element(*locator).value_of_css_property(prop)
        except Exception as e:
            logger.error(f"get_css_value('{prop}') failed on: {locator} — {e}")
            raise RuntimeError(f"get_css_value failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── ELEMENT STATE ─────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def is_displayed(cls, locator) -> bool:
        """Check if element is displayed (safe, no exception)."""
        try:
            return cls._driver().find_element(*locator).is_displayed()
        except (NoSuchElementException, StaleElementReferenceException):
            return False

    @classmethod
    def is_enabled(cls, locator) -> bool:
        try:
            return cls._driver().find_element(*locator).is_enabled()
        except NoSuchElementException:
            return False

    @classmethod
    def is_selected(cls, locator) -> bool:
        try:
            return cls._driver().find_element(*locator).is_selected()
        except NoSuchElementException:
            return False

    @classmethod
    def is_present(cls, locator) -> bool:
        """Check if element exists in the DOM."""
        try:
            cls._driver().find_element(*locator)
            return True
        except NoSuchElementException:
            return False

    @classmethod
    def get_element_count(cls, locator) -> int:
        try:
            return len(cls._driver().find_elements(*locator))
        except Exception:
            return 0

    # ══════════════════════════════════════════════════════════
    # ── DROPDOWNS ─────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def select_dropdown_by_text(cls, locator, text, timeout=DEFAULT_TIMEOUT):
        """Select dropdown option by visible text."""
        try:
            Select(cls._wait(timeout).until(EC.visibility_of_element_located(locator))).select_by_visible_text(text)
            logger.info(f"Selected dropdown text '{text}' on: {locator}")
        except Exception as e:
            logger.error(f"select_dropdown_by_text('{text}') failed on: {locator} — {e}")
            raise RuntimeError(f"Dropdown select by text failed on: {locator}") from e

    @classmethod
    def select_dropdown_by_value(cls, locator, value, timeout=DEFAULT_TIMEOUT):
        """Select dropdown option by value attribute."""
        try:
            Select(cls._wait(timeout).until(EC.visibility_of_element_located(locator))).select_by_value(value)
            logger.info(f"Selected dropdown value '{value}' on: {locator}")
        except Exception as e:
            logger.error(f"select_dropdown_by_value('{value}') failed on: {locator} — {e}")
            raise RuntimeError(f"Dropdown select by value failed on: {locator}") from e

    @classmethod
    def select_dropdown_by_index(cls, locator, index, timeout=DEFAULT_TIMEOUT):
        """Select dropdown option by index."""
        try:
            Select(cls._wait(timeout).until(EC.visibility_of_element_located(locator))).select_by_index(index)
            logger.info(f"Selected dropdown index {index} on: {locator}")
        except Exception as e:
            logger.error(f"select_dropdown_by_index({index}) failed on: {locator} — {e}")
            raise RuntimeError(f"Dropdown select by index failed on: {locator}") from e

    @classmethod
    def get_all_dropdown_options(cls, locator) -> List[str]:
        """Get all dropdown option texts."""
        try:
            return [o.text for o in Select(cls._driver().find_element(*locator)).options]
        except Exception as e:
            logger.error(f"get_all_dropdown_options failed on: {locator} — {e}")
            raise RuntimeError(f"get_all_dropdown_options failed on: {locator}") from e

    @classmethod
    def get_selected_dropdown_text(cls, locator) -> str:
        """Get currently selected dropdown option text."""
        try:
            return Select(cls._driver().find_element(*locator)).first_selected_option.text
        except Exception as e:
            logger.error(f"get_selected_dropdown_text failed on: {locator} — {e}")
            raise RuntimeError(f"get_selected_dropdown_text failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── CHECKBOXES & RADIO ────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def set_checkbox(cls, locator, check=True):
        """Set checkbox to checked or unchecked."""
        try:
            cb = cls._wait().until(EC.element_to_be_clickable(locator))
            if cb.is_selected() != check:
                cb.click()
                logger.info(f"Checkbox {locator} set to: {check}")
        except Exception as e:
            logger.error(f"set_checkbox failed on: {locator} — {e}")
            raise RuntimeError(f"set_checkbox failed on: {locator}") from e

    @classmethod
    def select_radio(cls, locator):
        """Select a radio button."""
        try:
            radio = cls._wait().until(EC.element_to_be_clickable(locator))
            if not radio.is_selected():
                radio.click()
                logger.info(f"Selected radio: {locator}")
        except Exception as e:
            logger.error(f"select_radio failed on: {locator} — {e}")
            raise RuntimeError(f"select_radio failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── MOUSE / HOVER / DRAG ──────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def hover(cls, locator, timeout=DEFAULT_TIMEOUT):
        """Hover over an element."""
        try:
            el = cls._wait(timeout).until(EC.visibility_of_element_located(locator))
            ActionChains(cls._driver()).move_to_element(el).perform()
            logger.info(f"Hovered on: {locator}")
        except Exception as e:
            logger.error(f"Hover failed on: {locator} — {e}")
            raise RuntimeError(f"Hover failed on: {locator}") from e

    @classmethod
    def drag_and_drop(cls, source, target):
        """Drag element from source to target."""
        try:
            src = cls._driver().find_element(*source)
            tgt = cls._driver().find_element(*target)
            ActionChains(cls._driver()).drag_and_drop(src, tgt).perform()
            logger.info(f"Dragged from {source} to {target}")
        except Exception as e:
            logger.error(f"drag_and_drop failed — {e}")
            raise RuntimeError("drag_and_drop failed") from e

    @classmethod
    def drag_and_drop_by_offset(cls, locator, x_offset, y_offset):
        """Drag element by pixel offset."""
        try:
            el = cls._driver().find_element(*locator)
            ActionChains(cls._driver()).drag_and_drop_by_offset(el, x_offset, y_offset).perform()
            logger.info(f"Dragged {locator} by ({x_offset}, {y_offset})")
        except Exception as e:
            logger.error(f"drag_and_drop_by_offset failed on: {locator} — {e}")
            raise RuntimeError(f"drag_and_drop_by_offset failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── SCROLLING ─────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def scroll_to_element(cls, locator):
        """Scroll element into view (center)."""
        try:
            el = cls._driver().find_element(*locator)
            cls._driver().execute_script(
                "arguments[0].scrollIntoView({behavior:'smooth',block:'center'});", el
            )
            logger.info(f"Scrolled to: {locator}")
        except Exception as e:
            logger.error(f"scroll_to_element failed on: {locator} — {e}")

    @classmethod
    def scroll_to_top(cls):
        try:
            cls._driver().execute_script("window.scrollTo(0, 0);")
            logger.info("Scrolled to top")
        except Exception as e:
            logger.error(f"scroll_to_top failed — {e}")

    @classmethod
    def scroll_to_bottom(cls):
        try:
            cls._driver().execute_script("window.scrollTo(0, document.body.scrollHeight);")
            logger.info("Scrolled to bottom")
        except Exception as e:
            logger.error(f"scroll_to_bottom failed — {e}")

    @classmethod
    def scroll_by_pixels(cls, x, y):
        try:
            cls._driver().execute_script(f"window.scrollBy({x}, {y});")
        except Exception as e:
            logger.error(f"scroll_by_pixels failed — {e}")

    # ══════════════════════════════════════════════════════════
    # ── FILE UPLOAD ───────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def upload_file(cls, locator, file_path):
        """Upload a file via file input element."""
        try:
            cls._driver().find_element(*locator).send_keys(file_path)
            logger.info(f"Uploaded file '{file_path}' to: {locator}")
        except Exception as e:
            logger.error(f"upload_file failed on: {locator} — {e}")
            raise RuntimeError(f"File upload failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── TABLES ────────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def get_table_row_count(cls, table_locator) -> int:
        try:
            return len(cls._driver().find_element(*table_locator).find_elements(By.TAG_NAME, "tr"))
        except Exception as e:
            logger.error(f"get_table_row_count failed on: {table_locator} — {e}")
            raise RuntimeError(f"get_table_row_count failed on: {table_locator}") from e

    @classmethod
    def get_table_column_count(cls, table_locator) -> int:
        try:
            first_row = cls._driver().find_element(*table_locator).find_element(By.TAG_NAME, "tr")
            cols = first_row.find_elements(By.TAG_NAME, "th")
            if not cols:
                cols = first_row.find_elements(By.TAG_NAME, "td")
            return len(cols)
        except Exception as e:
            logger.error(f"get_table_column_count failed — {e}")
            raise RuntimeError(f"get_table_column_count failed") from e

    @classmethod
    def get_table_cell_text(cls, table_locator, row, col) -> str:
        try:
            rows = cls._driver().find_element(*table_locator).find_elements(By.TAG_NAME, "tr")
            cells = rows[row].find_elements(By.TAG_NAME, "td")
            if not cells:
                cells = rows[row].find_elements(By.TAG_NAME, "th")
            return cells[col].text
        except IndexError as e:
            logger.error(f"Table cell out of bounds: [{row},{col}]")
            raise RuntimeError(f"Table cell out of bounds: [{row},{col}]") from e
        except Exception as e:
            logger.error(f"get_table_cell_text failed — {e}")
            raise RuntimeError(f"get_table_cell_text failed") from e

    @classmethod
    def get_table_column_texts(cls, table_locator, col_index) -> List[str]:
        """Get all text from a column (skipping header row)."""
        try:
            rows = cls._driver().find_element(*table_locator).find_elements(By.TAG_NAME, "tr")
            texts = []
            for row in rows[1:]:
                cells = row.find_elements(By.TAG_NAME, "td")
                if col_index < len(cells):
                    texts.append(cells[col_index].text)
            return texts
        except Exception as e:
            logger.error(f"get_table_column_texts failed — {e}")
            raise RuntimeError(f"get_table_column_texts failed") from e

    # ══════════════════════════════════════════════════════════
    # ── ALERTS ────────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def accept_alert(cls, timeout=DEFAULT_TIMEOUT):
        try:
            cls._wait(timeout).until(EC.alert_is_present())
            cls._driver().switch_to.alert.accept()
            logger.info("Alert accepted")
        except Exception as e:
            logger.error(f"accept_alert failed — {e}")
            raise RuntimeError("accept_alert failed") from e

    @classmethod
    def dismiss_alert(cls, timeout=DEFAULT_TIMEOUT):
        try:
            cls._wait(timeout).until(EC.alert_is_present())
            cls._driver().switch_to.alert.dismiss()
            logger.info("Alert dismissed")
        except Exception as e:
            logger.error(f"dismiss_alert failed — {e}")
            raise RuntimeError("dismiss_alert failed") from e

    @classmethod
    def get_alert_text(cls, timeout=DEFAULT_TIMEOUT) -> str:
        try:
            cls._wait(timeout).until(EC.alert_is_present())
            return cls._driver().switch_to.alert.text
        except Exception as e:
            logger.error(f"get_alert_text failed — {e}")
            raise RuntimeError("get_alert_text failed") from e

    @classmethod
    def type_into_alert_and_accept(cls, text, timeout=DEFAULT_TIMEOUT):
        try:
            cls._wait(timeout).until(EC.alert_is_present())
            alert = cls._driver().switch_to.alert
            alert.send_keys(text)
            alert.accept()
            logger.info(f"Typed '{text}' into alert and accepted")
        except Exception as e:
            logger.error(f"type_into_alert_and_accept failed — {e}")
            raise RuntimeError("type_into_alert_and_accept failed") from e

    @classmethod
    def is_alert_present(cls) -> bool:
        try:
            cls._driver().switch_to.alert
            return True
        except NoAlertPresentException:
            return False

    # ══════════════════════════════════════════════════════════
    # ── FRAMES / IFRAMES ──────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def switch_to_frame(cls, locator_or_index, timeout=DEFAULT_TIMEOUT):
        """Switch to frame by locator tuple or integer index."""
        try:
            if isinstance(locator_or_index, int):
                cls._driver().switch_to.frame(locator_or_index)
                logger.info(f"Switched to frame index: {locator_or_index}")
            else:
                cls._wait(timeout).until(EC.frame_to_be_available_and_switch_to_it(locator_or_index))
                logger.info(f"Switched to frame: {locator_or_index}")
        except Exception as e:
            logger.error(f"switch_to_frame failed — {e}")
            raise RuntimeError(f"switch_to_frame failed") from e

    @classmethod
    def switch_to_default_content(cls):
        cls._driver().switch_to.default_content()
        logger.info("Switched to default content")

    @classmethod
    def switch_to_parent_frame(cls):
        cls._driver().switch_to.parent_frame()
        logger.info("Switched to parent frame")

    # ══════════════════════════════════════════════════════════
    # ── WINDOWS / TABS ────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def switch_to_new_window(cls):
        """Switch to the latest opened window/tab."""
        try:
            current = cls._driver().current_window_handle
            for handle in cls._driver().window_handles:
                if handle != current:
                    cls._driver().switch_to.window(handle)
                    logger.info(f"Switched to new window: {handle}")
                    return
            logger.warning("No new window found")
        except Exception as e:
            logger.error(f"switch_to_new_window failed — {e}")
            raise RuntimeError("switch_to_new_window failed") from e

    @classmethod
    def switch_to_window_by_title(cls, title):
        """Switch to window matching title."""
        try:
            for handle in cls._driver().window_handles:
                cls._driver().switch_to.window(handle)
                if title in cls._driver().title:
                    logger.info(f"Switched to window with title: {title}")
                    return
            raise RuntimeError(f"No window with title: {title}")
        except Exception as e:
            logger.error(f"switch_to_window_by_title('{title}') failed — {e}")
            raise

    @classmethod
    def close_current_window(cls):
        try:
            cls._driver().close()
            remaining = cls._driver().window_handles
            if remaining:
                cls._driver().switch_to.window(remaining[0])
            logger.info("Closed current window")
        except Exception as e:
            logger.error(f"close_current_window failed — {e}")

    @classmethod
    def get_window_count(cls) -> int:
        return len(cls._driver().window_handles)

    # ══════════════════════════════════════════════════════════
    # ── JAVASCRIPT ────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def execute_js(cls, script, *args):
        try:
            return cls._driver().execute_script(script, *args)
        except Exception as e:
            logger.error(f"execute_js failed — {e}")
            raise RuntimeError("JavaScript execution failed") from e

    @classmethod
    def highlight_element(cls, locator, duration=0.3):
        """Highlight element briefly (for debugging)."""
        import time
        try:
            el = cls._driver().find_element(*locator)
            original = el.get_attribute("style") or ""
            cls._driver().execute_script(
                "arguments[0].setAttribute('style','border:3px solid red;background:#ffffcc');", el
            )
            time.sleep(duration)
            cls._driver().execute_script(
                f"arguments[0].setAttribute('style','{original}');", el
            )
        except Exception:
            pass  # debug-only, swallow

    @classmethod
    def js_set_value(cls, locator, value):
        """Set hidden element value via JS."""
        try:
            el = cls._driver().find_element(*locator)
            cls._driver().execute_script(f"arguments[0].value='{value}';", el)
            logger.info(f"JS set value '{value}' on: {locator}")
        except Exception as e:
            logger.error(f"js_set_value failed on: {locator} — {e}")
            raise RuntimeError(f"js_set_value failed on: {locator}") from e

    # ══════════════════════════════════════════════════════════
    # ── COOKIES ───────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def get_cookie(cls, name) -> Optional[dict]:
        try:
            return cls._driver().get_cookie(name)
        except Exception as e:
            logger.error(f"get_cookie('{name}') failed — {e}")
            return None

    @classmethod
    def delete_cookie(cls, name):
        try:
            cls._driver().delete_cookie(name)
            logger.info(f"Deleted cookie: {name}")
        except Exception as e:
            logger.error(f"delete_cookie('{name}') failed — {e}")

    @classmethod
    def delete_all_cookies(cls):
        try:
            cls._driver().delete_all_cookies()
            logger.info("All cookies deleted")
        except Exception as e:
            logger.error(f"delete_all_cookies failed — {e}")

    @classmethod
    def add_cookie(cls, cookie_dict):
        """Add cookie. E.g. {'name': 'foo', 'value': 'bar'}."""
        try:
            cls._driver().add_cookie(cookie_dict)
            logger.info(f"Added cookie: {cookie_dict.get('name')}")
        except Exception as e:
            logger.error(f"add_cookie failed — {e}")

    # ══════════════════════════════════════════════════════════
    # ── NAVIGATION ────────────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def navigate_back(cls):
        try:
            cls._driver().back()
            logger.info("Navigated back")
        except Exception as e:
            logger.error(f"navigate_back failed — {e}")

    @classmethod
    def navigate_forward(cls):
        try:
            cls._driver().forward()
            logger.info("Navigated forward")
        except Exception as e:
            logger.error(f"navigate_forward failed — {e}")

    @classmethod
    def refresh_page(cls):
        try:
            cls._driver().refresh()
            logger.info("Page refreshed")
        except Exception as e:
            logger.error(f"refresh_page failed — {e}")

    @classmethod
    def navigate_to(cls, url):
        try:
            cls._driver().get(url)
            logger.info(f"Navigated to: {url}")
        except Exception as e:
            logger.error(f"navigate_to('{url}') failed — {e}")
            raise RuntimeError(f"Navigation failed to: {url}") from e

    @classmethod
    def get_page_title(cls) -> str:
        return cls._driver().title

    @classmethod
    def get_current_url(cls) -> str:
        return cls._driver().current_url

    @classmethod
    def get_page_source(cls) -> str:
        return cls._driver().page_source

    # ══════════════════════════════════════════════════════════
    # ── COLLECTION HELPERS ────────────────────────────────────
    # ══════════════════════════════════════════════════════════

    @classmethod
    def get_all_texts(cls, locator) -> List[str]:
        """Get text of all matching elements."""
        try:
            return [el.text for el in cls._driver().find_elements(*locator)]
        except Exception as e:
            logger.error(f"get_all_texts failed on: {locator} — {e}")
            return []

    @classmethod
    def click_element_by_text(cls, locator, text):
        """Click first element in a list that matches text."""
        try:
            for el in cls._driver().find_elements(*locator):
                if el.text.strip().lower() == text.strip().lower():
                    el.click()
                    logger.info(f"Clicked element with text '{text}'")
                    return
            raise RuntimeError(f"No element found with text: {text}")
        except Exception as e:
            logger.error(f"click_element_by_text('{text}') failed — {e}")
            raise
`;
}

function seleniumPythonLoggerHelper() {
  return `import logging
import os
from datetime import datetime


def _setup_logger():
    log_dir = "logs"
    os.makedirs(log_dir, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    log_file = os.path.join(log_dir, f"automation_{timestamp}.log")

    log = logging.getLogger("automation")
    log.setLevel(logging.DEBUG)

    fmt = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(name)s - %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    fh = logging.FileHandler(log_file)
    fh.setLevel(logging.DEBUG)
    fh.setFormatter(fmt)

    ch = logging.StreamHandler()
    ch.setLevel(logging.INFO)
    ch.setFormatter(fmt)

    log.addHandler(fh)
    log.addHandler(ch)
    return log


logger = _setup_logger()
`;
}

function seleniumPythonConftest(url) {
  return `import pytest
from drivers.driver_manager import DriverManager
from config.config_reader import ConfigReader
from utils.screenshot_helper import ScreenshotHelper
from utils.logger_helper import logger


@pytest.fixture(autouse=True)
def setup_teardown(request):
    """Fixture: initialise browser before each test, quit after."""
    logger.info(f"▶ Starting test: {request.node.name}")
    driver = DriverManager.init_driver()
    driver.get(ConfigReader.get("base_url", "${url}"))

    yield driver

    # Screenshot on failure
    if request.node.rep_call and request.node.rep_call.failed:
        ScreenshotHelper.capture(request.node.name)

    DriverManager.quit_driver()
    logger.info(f"Browser closed after: {request.node.name}")


@pytest.hookimpl(tryfirst=True, hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """Hook to make test result available in fixture."""
    import pytest
    outcome = yield
    rep = outcome.get_result()
    setattr(item, f"rep_{rep.when}", rep)
`;
}

function seleniumPythonTestTemplate(tc, url) {
  return `import pytest
from drivers.driver_manager import DriverManager
from utils.wait_helper import WaitHelper


class Test_${(tc.id || 'TC_001').replace(/-/g, '_')}:
    """Test: ${tc.title}"""

    def test_${(tc.title || 'sample').replace(/[^a-zA-Z0-9]/g, '_').toLowerCase()}(self):
        driver = DriverManager.get_driver()
        # TODO: Implement test steps for: ${tc.title}
${(tc.steps || ['# Add your test steps here']).map(s => `        # ${s}`).join('\n')}

        assert driver.title is not None, "Page title should not be None"
`;
}

function seleniumPythonSampleTest(url) {
  return `import pytest
from drivers.driver_manager import DriverManager
from utils.wait_helper import WaitHelper
from utils.screenshot_helper import ScreenshotHelper
from utils.logger_helper import logger


class TestSample:
    """Sample test class — replace with your actual test cases."""

    @pytest.mark.smoke
    def test_page_load(self):
        """Verify page loads successfully."""
        driver = DriverManager.get_driver()
        WaitHelper.wait_for_page_load()
        assert driver.title is not None, "Page title should not be None"
        logger.info(f"Page loaded with title: {driver.title}")

    @pytest.mark.smoke
    def test_page_title_not_empty(self):
        """Verify page title is not empty."""
        driver = DriverManager.get_driver()
        assert len(driver.title) > 0, "Page title should not be empty"

    @pytest.mark.regression
    def test_page_url(self):
        """Verify page URL contains expected domain."""
        driver = DriverManager.get_driver()
        assert "${url.replace(/^https?:\/\//, '')}" in driver.current_url, \\
            "URL should contain the base domain"

    @pytest.mark.regression
    def test_screenshot_capture(self):
        """Verify screenshot capture works."""
        path = ScreenshotHelper.capture("sample_test")
        assert path is not None, "Screenshot path should not be None"
        logger.info(f"Screenshot saved at: {path}")
`;
}

function seleniumPythonFeatureFile(url) {
  return `# Sample Feature File
# Generated by Auto-PlayPilot

Feature: Sample Application Tests
  As a user of the application
  I want to verify core functionality
  So that I can ensure the application works correctly

  Background:
    Given I am on the application home page

  @smoke @critical
  Scenario: Verify home page loads successfully
    Then I should see the page title
    And the page should be fully loaded

  @regression
  Scenario Outline: Validate form inputs
    When I enter "<value>" in the "<field>" field
    Then I should see text "<expected>"

    Examples:
      | field    | value         | expected      |
      | username | testuser      | testuser      |
      | email    | test@test.com | test@test.com |
`;
}

function seleniumPythonCommonSteps(url) {
  return `from behave import given, when, then
from selenium.webdriver.common.by import By
from drivers.driver_manager import DriverManager
from config.config_reader import ConfigReader
from utils.wait_helper import WaitHelper


@given("I am on the application home page")
def step_on_home_page(context):
    context.driver = DriverManager.get_driver()
    context.driver.get(ConfigReader.get("base_url", "${url}"))
    WaitHelper.wait_for_page_load()


@then("I should see the page title")
def step_see_page_title(context):
    assert context.driver.title is not None, "Page title should not be None"


@then("the page should be fully loaded")
def step_page_fully_loaded(context):
    WaitHelper.wait_for_page_load()


@when('I enter "{value}" in the "{field}" field')
def step_enter_value(context, value, field):
    context.driver.find_element(By.NAME, field).send_keys(value)


@then('I should see text "{text}"')
def step_see_text(context, text):
    assert text in context.driver.page_source, f"Page should contain text: {text}"
`;
}

function seleniumPythonBehaveHooks() {
  return `from drivers.driver_manager import DriverManager
from utils.screenshot_helper import ScreenshotHelper
from utils.logger_helper import logger


def before_scenario(context, scenario):
    logger.info(f"▶ Starting scenario: {scenario.name}")
    context.driver = DriverManager.init_driver()


def after_scenario(context, scenario):
    if scenario.status == "failed":
        logger.error(f"❌ Scenario failed: {scenario.name}")
        ScreenshotHelper.capture(scenario.name)
    DriverManager.quit_driver()
    logger.info(f"Browser closed after scenario: {scenario.name}")
`;
}

function pythonGitignore() {
  return `__pycache__/
*.py[cod]
*.egg-info/
dist/
build/
.eggs/
venv/
.venv/
.env
*.log
logs/
reports/
screenshots/
allure-results/
allure-report/
.pytest_cache/
htmlcov/
.coverage
`;
}

function seleniumPythonFrameworkGuide(opts, useBehave) {
  return `# Selenium Python Framework Guide

## Overview
This is a **Selenium 4 + Python + ${useBehave ? 'Behave BDD' : 'pytest'}** test automation framework
generated by Auto-PlayPilot.

## Prerequisites
- Python 3.9+
- pip package manager
- Chrome / Firefox / Edge browser

## Quick Start

\`\`\`bash
# Create virtual environment
python -m venv venv
source venv/bin/activate  # macOS/Linux
# venv\\Scripts\\activate   # Windows

# Install dependencies
pip install -r requirements.txt

# Run all tests
pytest

# Run smoke tests only
pytest -m smoke

# Run with parallel execution
pytest -n auto

# Run with Allure reporting
pytest --alluredir=allure-results
allure serve allure-results
\`\`\`

${useBehave ? `## BDD / Behave
\`\`\`bash
# Run behave
behave

# Run specific tags
behave --tags=@smoke
\`\`\`
- Feature files: \`features/\`
- Step definitions: \`features/steps/\`
- Environment hooks: \`features/environment/\`
` : ''}

## Key Components
| Component | Location | Purpose |
|-----------|----------|---------|
| Page Objects | \`pages/\` | Page Object Model classes |
| Tests | \`tests/\` | pytest test classes |
| Utilities | \`utils/\` | Reusable helpers |
| Config | \`config/config.yaml\` | Environment configuration |
| Driver | \`drivers/\` | Thread-safe WebDriver management |
| Fixtures | \`tests/conftest.py\` | pytest fixtures (setup/teardown) |
`;
}

function seleniumPythonFolderStructure(useBehave) {
  return `# Folder Structure

\`\`\`
├── requirements.txt              # Python dependencies
├── pytest.ini                    # pytest configuration
├── config/
│   ├── config.yaml               # Test configuration
│   └── config_reader.py          # YAML config reader
├── drivers/
│   └── driver_manager.py         # Thread-safe driver factory
├── pages/
│   └── base_page.py              # Base POM with helpers
├── utils/
│   ├── wait_helper.py            # Explicit/fluent waits
│   ├── screenshot_helper.py      # Screenshot capture
│   ├── element_helper.py         # Extended interactions
│   └── logger_helper.py          # Logging configuration
├── tests/
│   ├── conftest.py               # pytest fixtures
│   └── test_sample.py            # Sample test class
${useBehave ? `├── features/
│   ├── sample.feature            # Gherkin scenarios
│   ├── steps/
│   │   └── common_steps.py       # Step implementations
│   └── environment/
│       └── hooks.py              # Behave hooks` : ''}
├── test_data/                    # External test data
├── screenshots/                  # Failure screenshots
├── reports/                      # Generated reports
├── logs/                         # Execution logs
└── docs/                         # Documentation
\`\`\`
`;
}

function seleniumPythonUtilsReference() {
  return `# Utils API Reference — Selenium Python

> Auto-generated documentation for all utility modules in the framework.

---

## ElementHelper

Comprehensive element interaction helper with logging and try-except error handling.

### Click Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`click(locator, timeout)\` | Click element (waits, falls back to JS click) | locator tuple, timeout |
| \`js_click(locator)\` | Click via JavaScript | locator tuple |
| \`double_click(locator, timeout)\` | Double-click element | locator tuple, timeout |
| \`right_click(locator, timeout)\` | Context click element | locator tuple, timeout |

### Text Input

| Method | Description | Parameters |
|--------|-------------|------------|
| \`clear_and_type(locator, text, timeout)\` | Clear field and type text | locator, text, timeout |
| \`js_clear_and_type(locator, text)\` | Clear via JS and type | locator, text |
| \`send_keys(locator, *keys, timeout)\` | Send keys to element | locator, keys, timeout |
| \`clear_field(locator, timeout)\` | Clear input field | locator, timeout |

### Reading Values

| Method | Description | Returns |
|--------|-------------|---------|
| \`get_text(locator, timeout)\` | Get visible text | str |
| \`get_attribute(locator, attribute)\` | Get attribute value | Optional[str] |
| \`get_css_value(locator, prop)\` | Get CSS property value | str |

### State Checks

| Method | Description | Returns |
|--------|-------------|---------|
| \`is_displayed(locator)\` | Check if displayed (safe) | bool |
| \`is_enabled(locator)\` | Check if enabled | bool |
| \`is_selected(locator)\` | Check if selected | bool |
| \`is_present(locator)\` | Check if exists in DOM | bool |
| \`get_element_count(locator)\` | Count matching elements | int |

### Dropdowns

| Method | Description | Parameters |
|--------|-------------|------------|
| \`select_dropdown_by_text(locator, text)\` | Select by visible text | locator, text |
| \`select_dropdown_by_value(locator, value)\` | Select by value attribute | locator, value |
| \`select_dropdown_by_index(locator, index)\` | Select by index | locator, index |
| \`get_all_dropdown_options(locator)\` | Get all option texts | locator |
| \`get_selected_dropdown_text(locator)\` | Get selected text | locator |

### Checkboxes & Radio

| Method | Description | Parameters |
|--------|-------------|------------|
| \`set_checkbox(locator, check)\` | Set checkbox state | locator, check=True |
| \`select_radio(locator)\` | Select radio button | locator |

### Mouse Actions

| Method | Description | Parameters |
|--------|-------------|------------|
| \`hover(locator, timeout)\` | Hover over element | locator, timeout |
| \`drag_and_drop(source, target)\` | Drag source to target | source, target |
| \`drag_and_drop_by_offset(locator, x, y)\` | Drag by pixel offset | locator, x, y |

### Scrolling

| Method | Description | Parameters |
|--------|-------------|------------|
| \`scroll_to_element(locator)\` | Scroll element to center | locator |
| \`scroll_to_top()\` | Scroll page to top | — |
| \`scroll_to_bottom()\` | Scroll page to bottom | — |
| \`scroll_by_pixels(x, y)\` | Scroll by x,y pixels | x, y |

### Tables

| Method | Description | Returns |
|--------|-------------|---------|
| \`get_table_row_count(table_locator)\` | Get table row count | int |
| \`get_table_column_count(table_locator)\` | Get column count | int |
| \`get_table_cell_text(table_locator, row, col)\` | Get cell text | str |
| \`get_table_column_texts(table_locator, col_index)\` | Get all column texts | List[str] |

### Alerts

| Method | Description | Returns |
|--------|-------------|---------|
| \`accept_alert(timeout)\` | Accept alert dialog | None |
| \`dismiss_alert(timeout)\` | Dismiss alert dialog | None |
| \`get_alert_text(timeout)\` | Get alert text | str |
| \`type_into_alert_and_accept(text, timeout)\` | Type into prompt & accept | None |
| \`is_alert_present()\` | Check if alert is present | bool |

### Frames & Windows

| Method | Description | Parameters |
|--------|-------------|------------|
| \`switch_to_frame(locator_or_index)\` | Switch to frame | locator tuple or int |
| \`switch_to_default_content()\` | Switch to default content | — |
| \`switch_to_parent_frame()\` | Switch to parent frame | — |
| \`switch_to_new_window()\` | Switch to latest window | — |
| \`switch_to_window_by_title(title)\` | Switch by window title | title |
| \`close_current_window()\` | Close current window | — |
| \`get_window_count()\` | Count open windows | — |

### JavaScript, Cookies & Navigation

| Method | Description | Returns |
|--------|-------------|---------|
| \`execute_js(script, *args)\` | Execute JavaScript | any |
| \`highlight_element(locator, duration)\` | Highlight for debugging | None |
| \`js_set_value(locator, value)\` | Set value via JS | None |
| \`get_cookie(name)\` | Get cookie by name | Optional[dict] |
| \`delete_cookie(name)\` | Delete cookie | None |
| \`delete_all_cookies()\` | Delete all cookies | None |
| \`add_cookie(cookie_dict)\` | Add a cookie | None |
| \`navigate_back()\` | Go back | None |
| \`navigate_forward()\` | Go forward | None |
| \`refresh_page()\` | Refresh page | None |
| \`navigate_to(url)\` | Navigate to URL | None |
| \`get_page_title()\` | Get page title | str |
| \`get_current_url()\` | Get current URL | str |
| \`get_all_texts(locator)\` | Get text from all matches | List[str] |
| \`click_element_by_text(locator, text)\` | Click element matching text | None |

---

## WaitHelper

Explicit and fluent wait strategies.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`wait_for_visible(locator, timeout)\` | Wait for element visible | locator, timeout |
| \`wait_for_clickable(locator, timeout)\` | Wait for element clickable | locator, timeout |
| \`wait_for_invisible(locator, timeout)\` | Wait for element hidden | locator, timeout |
| \`wait_for_page_load(timeout)\` | Wait for page ready state | timeout |
| \`wait_for_url_contains(text, timeout)\` | Wait for URL pattern | text, timeout |
| \`fluent_wait(condition, timeout, poll)\` | Custom polling wait | condition, timeout, poll |

---

## ScreenshotHelper

Screenshot capture utility with timestamped file names.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`capture_screenshot(driver, test_name)\` | Take full-page screenshot | driver, test_name |
| \`get_screenshot_path()\` | Get screenshots directory path | — |

---

## LoggerHelper

Custom logging configuration for tests.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`setup_logger(name, log_dir)\` | Create file+console logger | name, log_dir |
| \`get_logger(name)\` | Get named logger instance | name |

---

## BasePage

Base Page Object Model class with built-in helpers.

| Method | Description | Parameters |
|--------|-------------|------------|
| \`navigate_to(url)\` | Open URL | url |
| \`click(locator)\` | Click element with wait | locator |
| \`type_text(locator, text)\` | Clear and type | locator, text |
| \`get_text(locator)\` | Get element text | locator |
| \`is_displayed(locator)\` | Check visibility (safe) | locator |
| \`wait_for_visible(locator)\` | Wait until visible | locator |
| \`wait_for_clickable(locator)\` | Wait until clickable | locator |
| \`get_title()\` | Get page title | — |
| \`take_screenshot(name)\` | Capture screenshot | name |

---

## ConfigReader

YAML-based configuration reader for \`config/config.yaml\`.

| Method | Description | Returns |
|--------|-------------|---------|
| \`get(key)\` | Get config value by key | str |
| \`get_base_url()\` | Get base URL | str |
| \`get_browser()\` | Get browser name | str |
| \`is_headless()\` | Check headless mode | bool |

---

## DriverManager

Thread-safe WebDriver lifecycle management using threading.local().

| Method | Description |
|--------|-------------|
| \`get_driver()\` | Get current thread's WebDriver |
| \`init_driver(browser)\` | Initialize browser (chrome/firefox/edge) |
| \`quit_driver()\` | Quit and dispose driver |
`;
}

function seleniumPythonBestPractices() {
  return `# Best Practices — Selenium Python

## Page Object Model

### Keep Page Objects Focused
Each page object should represent one page or component.

${'```'}python
# Good — Focused page object
class LoginPage(BasePage):
    EMAIL = (By.ID, "email")
    PASSWORD = (By.ID, "password")
    SUBMIT = (By.ID, "submit")

    def login(self, email, password):
        self.type_text(self.EMAIL, email)
        self.type_text(self.PASSWORD, password)
        self.click(self.SUBMIT)

# Bad — Too many responsibilities
class AppPage(BasePage):
    def login(self): ...
    def register(self): ...
    def checkout(self): ...
${'```'}

## Test Design

### Follow AAA Pattern
Arrange, Act, Assert — structure tests clearly.

${'```'}python
class TestLogin:
    def test_should_display_error_on_invalid_login(self, driver):
        # Arrange
        page = LoginPage(driver)

        # Act
        page.login("invalid@test.com", "wrong")

        # Assert
        assert ElementHelper.is_displayed((By.CSS_SELECTOR, ".error-msg"))
${'```'}

### Use Meaningful Test Names
${'```'}python
# Good
def test_should_display_error_when_login_with_invalid_credentials(self): ...

# Bad
def test_1(self): ...
${'```'}

### Keep Tests Independent
Each test must run independently — no shared state between tests.

## Selectors

### Prefer Stable Selectors
${'```'}python
# Best — Data test ID
(By.CSS_SELECTOR, "[data-testid='submit-button']")

# Good — ID
(By.ID, "submit-btn")

# Okay — CSS selector
(By.CSS_SELECTOR, "#form .submit")

# Avoid — Fragile XPath
(By.XPATH, "//div[3]/form/button[2]")
${'```'}

## Waits

### Never Use time.sleep()
${'```'}python
# Good — Explicit wait
WaitHelper.wait_for_visible((By.ID, "result"))

# Bad — Hard-coded wait
import time; time.sleep(5)
${'```'}

## Configuration

- All settings in config/config.yaml
- Use ConfigReader for type-safe access
- Use .env + python-dotenv for secrets

## Parallel Execution

- DriverManager uses threading.local() — safe for parallel runs
- Run with: pytest -n auto (requires pytest-xdist)

## Fixtures

- Use conftest.py for shared fixtures (driver, pages, data)
- pytest fixtures are preferred over setup/teardown methods
- Scope fixtures appropriately: function, class, session

## Error Handling

ElementHelper methods have built-in try-except with logging. For custom handling:

${'```'}python
try:
    ElementHelper.click((By.ID, "submit"))
except RuntimeError as e:
    logger.error(f"Custom context: {e}")
    ScreenshotHelper.capture_screenshot(driver, "error_submit")
    raise
${'```'}
`;
}

module.exports = { saveProjectConfig, generateProject, dedupeStepDefinitionsTree, quoteUnquotedStepParametersTree, unstickPageObjectCachesTree, stripForbiddenLocatorChaining };
