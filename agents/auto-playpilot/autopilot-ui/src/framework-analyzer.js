/**
 * Framework analyzer — JS port shared between the /api/detect-framework
 * endpoint (server.js) and the existing-framework generation path
 * (generator.js).
 *
 * Inspects a cloned repo and returns a DetectedFrameworkProfile describing
 * framework, language, conventions, structure, inventory, and CI hints.
 */
const fs = require('fs');
const path = require('path');

function analyseRepository(repoRoot) {
  const pkg = readJsonSafe(path.join(repoRoot, 'package.json'));
  const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};

  let framework = 'unknown';
  let language = 'unknown';
  let testRunner = 'unknown';
  let reporter = 'none';
  let packageManager = 'unknown';

  if (pkg) {
    if (deps['@playwright/test']) {
      framework = 'playwright';
      testRunner = '@playwright/test';
    } else if (deps['cypress']) {
      framework = 'cypress';
      testRunner = 'cypress';
    } else if (deps['webdriverio'] || deps['@wdio/cli']) {
      framework = 'selenium';
      testRunner = 'wdio';
    } else if (deps['selenium-webdriver']) {
      framework = 'selenium';
      testRunner = 'mocha';
    } else if (deps['jest']) {
      framework = framework === 'unknown' ? 'jest' : framework;
      testRunner = 'jest';
    }

    if (deps['allure-playwright'] || deps['@shelex/cypress-allure-plugin'] || deps['allure-js-commons']) reporter = 'allure';
    else if (deps['mochawesome']) reporter = 'mochawesome';
    else if (framework === 'playwright') reporter = 'html';

    language = fs.existsSync(path.join(repoRoot, 'tsconfig.json')) ? 'typescript' : 'javascript';

    if (fs.existsSync(path.join(repoRoot, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
    else if (fs.existsSync(path.join(repoRoot, 'yarn.lock'))) packageManager = 'yarn';
    else if (fs.existsSync(path.join(repoRoot, 'package-lock.json'))) packageManager = 'npm';
    else packageManager = 'npm';
  } else if (fs.existsSync(path.join(repoRoot, 'pom.xml'))) {
    framework = 'selenium'; language = 'java'; testRunner = 'testng'; reporter = 'extent'; packageManager = 'maven';
  } else if (fs.existsSync(path.join(repoRoot, 'build.gradle')) || fs.existsSync(path.join(repoRoot, 'build.gradle.kts'))) {
    framework = 'selenium'; language = 'java'; testRunner = 'junit'; reporter = 'allure'; packageManager = 'gradle';
  } else if (fs.existsSync(path.join(repoRoot, 'requirements.txt')) || fs.existsSync(path.join(repoRoot, 'pyproject.toml'))) {
    framework = 'selenium'; language = 'python'; testRunner = 'pytest'; reporter = 'allure'; packageManager = 'pip';
  } else if (hasFileMatching(repoRoot, /\.csproj$/)) {
    framework = 'selenium'; language = 'csharp'; testRunner = 'nunit'; reporter = 'specflow'; packageManager = 'nuget';
  }

  const bdd = detectBdd(repoRoot, deps);

  // Heuristic directory candidates — kept intentionally small. These are
  // only a fast fallback for when LLM enhancement isn't configured or fails.
  // The LLM analysis (see `enhanceProfileWithLlm`) is the primary source of
  // truth: it inspects the actual directory tree of the cloned repo and
  // returns the real paths, regardless of whether they match common
  // conventions.
  const structureCandidates = {
    pages: ['src/pages', 'pages', 'tests/pages'],
    helpers: ['src/helpers', 'helpers'],
    fixtures: ['src/fixtures', 'fixtures', 'tests/fixtures'],
    tests: ['tests', 'src/tests', 'specs', 'e2e', 'cypress/e2e'],
    testData: ['test-data', 'data', 'fixtures/data'],
    features: ['features', 'src/features', 'tests/features'],
    stepDefinitions: [
      'features/step-definitions',
      'features/step_definitions',
      'features/steps',
      'src/step-definitions',
      'steps',
    ],
    config: ['src/config', 'config'],
    utils: ['src/utils', 'utils'],
  };
  const structure = {};
  for (const [key, candidates] of Object.entries(structureCandidates)) {
    for (const c of candidates) {
      if (fs.existsSync(path.join(repoRoot, c))) { structure[key] = c; break; }
    }
  }

  const specExts = ['.spec.ts', '.spec.js', '.test.ts', '.test.js', '.spec.py', '_test.py'];
  const specs = structure.tests ? walkRepo(repoRoot, structure.tests, specExts) : [];
  const pages = structure.pages ? walkRepo(repoRoot, structure.pages, ['.ts', '.js', '.java', '.py', '.cs']) : [];
  const helpers = structure.helpers ? walkRepo(repoRoot, structure.helpers, ['.ts', '.js']) : [];
  const fixtures = structure.fixtures ? walkRepo(repoRoot, structure.fixtures, ['.ts', '.js']) : [];
  const features = structure.features ? walkRepo(repoRoot, structure.features, ['.feature']) : [];
  const dataFiles = structure.testData ? walkRepo(repoRoot, structure.testData, ['.json', '.ts', '.js', '.csv']) : [];

  const sampleContent = pages.slice(0, 5).map(f => safeRead(path.join(repoRoot, f))).join('\n');
  let locatorStrategy = 'unknown';
  if (/getByRole\s*\(/.test(sampleContent)) locatorStrategy = 'getByRole';
  else if (/data-testid/.test(sampleContent)) locatorStrategy = 'data-testid';
  else if (/getByText\s*\(/.test(sampleContent)) locatorStrategy = 'getByText';
  else if (/xpath|\/\//i.test(sampleContent)) locatorStrategy = 'xpath';
  else if (/page\.locator|\.css\(|By\.css/.test(sampleContent)) locatorStrategy = 'css';

  const importStyle = /from\s+['"]@\w+\//.test(sampleContent) ? 'alias' : 'relative';

  const pathAliases = {};
  const tsconfig = readJsonSafe(path.join(repoRoot, 'tsconfig.json'));
  if (tsconfig && tsconfig.compilerOptions && tsconfig.compilerOptions.paths) {
    for (const [alias, targets] of Object.entries(tsconfig.compilerOptions.paths)) {
      pathAliases[alias.replace('/*', '')] = (Array.isArray(targets) ? targets[0] : targets).replace('/*', '');
    }
  }

  const samplePage = pages[0] || '';
  const sampleSpec = specs[0] || '';
  const conventions = {
    pageFile: /\.page\.(ts|js)$/i.test(samplePage)
      ? '<feature>.page.ts'
      : /Page\.(ts|js)$/.test(samplePage) ? '<Feature>Page.ts' : 'unknown',
    specFile: /\.spec\.(ts|js)$/i.test(sampleSpec)
      ? '<feature>.spec.ts'
      : /\.test\.(ts|js)$/i.test(sampleSpec) ? '<feature>.test.ts' : 'unknown',
    className: /^[A-Z]/.test(path.basename(samplePage)) ? 'PascalCase' : 'camelCase',
    fileNameCase: /[A-Z]/.test(path.basename(samplePage)) ? 'pascal' : 'kebab',
  };

  const ci = {
    githubActions: fs.existsSync(path.join(repoRoot, '.github', 'workflows')),
    azurePipelines: fs.existsSync(path.join(repoRoot, 'azure-pipelines.yml')),
    gitlabCi: fs.existsSync(path.join(repoRoot, '.gitlab-ci.yml')),
    jenkinsfile: fs.existsSync(path.join(repoRoot, 'Jenkinsfile')),
    circleCi: fs.existsSync(path.join(repoRoot, '.circleci', 'config.yml')),
  };

  const readme = ['README.md', 'README.rst', 'README.txt']
    .map(f => path.join(repoRoot, f))
    .find(f => fs.existsSync(f));
  const readmeExcerpt = readme ? (safeRead(readme).split('\n').slice(0, 8).join('\n')) : '';

  return {
    repoName: pkg && pkg.name ? pkg.name : path.basename(repoRoot),
    framework,
    language,
    testRunner,
    reporter,
    packageManager,
    bdd,
    structure,
    conventions,
    locatorStrategy,
    importStyle,
    pathAliases,
    inventory: {
      pageCount: pages.length,
      specCount: specs.length,
      helperCount: helpers.length,
      fixtureCount: fixtures.length,
      featureCount: features.length,
      dataFileCount: dataFiles.length,
      samplePages: pages.slice(0, 5),
      sampleSpecs: specs.slice(0, 5),
      sampleFeatures: features.slice(0, 5),
      allSpecs: specs,
      allFeatures: features,
    },
    ci,
    readmeExcerpt,
  };
}

function detectBdd(repoRoot, deps) {
  const cucumberDeps = ['@cucumber/cucumber', 'cucumber', 'playwright-bdd', '@badeball/cypress-cucumber-preprocessor'];
  const hasCucumberDep = Object.keys(deps || {}).some(d => cucumberDeps.includes(d));
  const featureFiles = hasFileMatching(repoRoot, /\.feature$/, ['features', 'src/features', 'tests/features', 'cypress/e2e']);
  const stepDefs = hasFileMatching(repoRoot, /(step|steps)\.(ts|js|py|java)$/i, ['step-definitions', 'steps', 'src/steps', 'tests/steps']);
  const pytestBdd = deps && Object.keys(deps).some(d => /pytest[-_]bdd/i.test(d));
  const specFlow = hasFileMatching(repoRoot, /\.feature$/) && hasFileMatching(repoRoot, /\.cs$/);

  const enabled = hasCucumberDep || featureFiles || pytestBdd || specFlow;
  let flavour = 'none';
  if (deps && deps['@cucumber/cucumber']) flavour = 'cucumber';
  else if (deps && deps['playwright-bdd']) flavour = 'playwright-bdd';
  else if (deps && deps['@badeball/cypress-cucumber-preprocessor']) flavour = 'cypress-cucumber';
  else if (pytestBdd) flavour = 'pytest-bdd';
  else if (specFlow) flavour = 'specflow';
  else if (featureFiles) flavour = 'cucumber';

  return { enabled, flavour, hasFeatureFiles: !!featureFiles, hasStepDefinitions: !!stepDefs };
}

function walkRepo(repoRoot, relDir, exts) {
  const abs = path.join(repoRoot, relDir);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  const stack = [abs];
  const SKIP = new Set(['node_modules', 'dist', '.git', '.next', 'build', 'coverage']);
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) stack.push(full);
      } else if (exts.some(e => entry.name.toLowerCase().endsWith(e))) {
        out.push(path.relative(repoRoot, full));
        if (out.length >= 500) return out;
      }
    }
  }
  return out;
}

function hasFileMatching(repoRoot, regex, dirs) {
  const roots = (dirs && dirs.length ? dirs : ['']).map(d => path.join(repoRoot, d)).filter(d => fs.existsSync(d));
  const stack = [...roots];
  const SKIP = new Set(['node_modules', 'dist', '.git', '.next', 'build', 'coverage']);
  let visited = 0;
  while (stack.length && visited < 2000) {
    const current = stack.pop();
    let entries;
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      visited++;
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) stack.push(path.join(current, entry.name));
      } else if (regex.test(entry.name)) {
        return true;
      }
    }
  }
  return false;
}

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf-8')); } catch { return null; }
}

function safeRead(filePath) {
  try { return fs.readFileSync(filePath, 'utf-8'); } catch { return ''; }
}

/**
 * Scan existing spec files in the repo and extract test titles
 * (works for Playwright/Cypress/WDIO/Jest patterns: test('...'), it('...'),
 * describe('...'), Scenario:).
 */
function extractAutomatedTestTitles(repoRoot, profile) {
  const specs = (profile && profile.inventory && profile.inventory.allSpecs) || [];
  const titles = [];
  for (const rel of specs) {
    const content = safeRead(path.join(repoRoot, rel));
    if (!content) continue;
    const patterns = [
      /\btest\s*\(\s*['"`]([^'"`\n]+)['"`]/g,
      /\bit\s*\(\s*['"`]([^'"`\n]+)['"`]/g,
      /\bdescribe\s*\(\s*['"`]([^'"`\n]+)['"`]/g,
      /^\s*Scenario:\s*(.+)$/gm,
      /\bScenario\s*\(\s*['"`]([^'"`\n]+)['"`]/g,
    ];
    for (const re of patterns) {
      let m;
      while ((m = re.exec(content)) !== null) {
        const t = (m[1] || '').trim();
        if (t) titles.push({ title: t, file: rel });
      }
    }
  }
  return titles;
}

function normalizeTitle(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── LLM-driven enhancement ──────────────────────────────────
// The heuristic above only knows a small set of common directory names. The
// LLM helpers below let us inspect the actual repo and ask the model to map
// the real directories to our canonical structure keys. Used by both
// `/api/detect-framework` (server.js) and the existing-framework generator
// (generator.js) so the analysis stays consistent.

/**
 * Walk the top of the repo tree and return relative directory paths up to
 * `maxDepth` levels deep. Skips dependency/build folders. Kept small so it
 * fits comfortably in an LLM prompt.
 */
function listTopDirectories(repoRoot, maxDepth = 3, maxEntries = 120) {
  const SKIP = new Set([
    'node_modules', '.git', '.next', 'dist', 'build', 'coverage',
    '.venv', 'venv', '__pycache__', 'target', 'out', '.idea', '.vscode',
    '.pytest_cache', '.cache',
  ]);
  const out = [];
  const stack = [{ abs: repoRoot, depth: 0 }];
  while (stack.length && out.length < maxEntries) {
    const { abs, depth } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
      const full = path.join(abs, entry.name);
      const rel = path.relative(repoRoot, full).split(path.sep).join('/');
      out.push(rel);
      if (out.length >= maxEntries) break;
      if (depth + 1 < maxDepth) stack.push({ abs: full, depth: depth + 1 });
    }
  }
  return out.sort();
}

/**
 * Build the small evidence payload sent to the LLM. We cap each slice so
 * the prompt stays well under context limits even for large repos.
 */
function collectRepoEvidence(repoRoot, profile) {
  const TRIM = (s, n = 4000) => (s.length > n ? s.slice(0, n) + '\n…[truncated]' : s);
  const out = {
    packageJson: null,
    tsconfigJson: null,
    readme: '',
    samplePage: null,
    sampleSpec: null,
    sampleFeature: null,
    sampleStepDef: null,
    ciFile: null,
    dirTree: listTopDirectories(repoRoot),
  };

  const pkg = readJsonSafe(path.join(repoRoot, 'package.json'));
  if (pkg) {
    out.packageJson = {
      name: pkg.name,
      scripts: pkg.scripts || {},
      dependencies: pkg.dependencies || {},
      devDependencies: pkg.devDependencies || {},
    };
  }
  const tsconfig = readJsonSafe(path.join(repoRoot, 'tsconfig.json'));
  if (tsconfig) out.tsconfigJson = tsconfig;

  const readme = ['README.md', 'README.rst', 'README.txt']
    .map(f => path.join(repoRoot, f))
    .find(f => fs.existsSync(f));
  if (readme) out.readme = TRIM(safeRead(readme), 3000);

  const inv = (profile && profile.inventory) || {};
  if (inv.samplePages && inv.samplePages[0]) {
    out.samplePage = { path: inv.samplePages[0], content: TRIM(safeRead(path.join(repoRoot, inv.samplePages[0]))) };
  }
  if (inv.sampleSpecs && inv.sampleSpecs[0]) {
    out.sampleSpec = { path: inv.sampleSpecs[0], content: TRIM(safeRead(path.join(repoRoot, inv.sampleSpecs[0]))) };
  }
  if (inv.sampleFeatures && inv.sampleFeatures[0]) {
    out.sampleFeature = { path: inv.sampleFeatures[0], content: TRIM(safeRead(path.join(repoRoot, inv.sampleFeatures[0])), 2000) };
  }

  const ciCandidates = [
    '.github/workflows',
    'azure-pipelines.yml',
    '.gitlab-ci.yml',
    'Jenkinsfile',
    '.circleci/config.yml',
  ];
  for (const c of ciCandidates) {
    const abs = path.join(repoRoot, c);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) {
      const first = fs.readdirSync(abs).find(n => /\.(ya?ml)$/.test(n));
      if (first) {
        out.ciFile = { path: path.join(c, first), content: TRIM(safeRead(path.join(abs, first)), 2000) };
        break;
      }
    } else {
      out.ciFile = { path: c, content: TRIM(safeRead(abs), 2000) };
      break;
    }
  }

  return out;
}

/**
 * Run the LLM framework analysis. Returns the parsed JSON insights, or
 * throws on failure. `llmModule` is injected (require('./llm')) so this
 * module doesn't pull in the heavyweight LLM module unless requested.
 */
async function runLlmFrameworkAnalysis(llmModule, profile, evidence) {
  const systemPrompt =
    'You are a senior test-automation architect. Given a static snapshot of a test-automation ' +
    'repository (heuristic profile + key file excerpts + a directory tree), produce a structured ' +
    'assessment. Be concise and concrete. Cite filenames when applicable. Do not fabricate facts ' +
    'not present in the evidence.\n\n' +
    'Respond with STRICT JSON that matches this schema (no markdown, no commentary):\n' +
    '{\n' +
    '  "summary": "1–3 sentence overview of what this repo is and how its tests are organised",\n' +
    '  "architecturePatterns": ["e.g. Page Object Model", "Fixture-based DI", ...],\n' +
    '  "conventionsObserved": ["e.g. kebab-case page files", "@playwright/test with web-first locators", ...],\n' +
    '  "bdd": { "used": boolean, "flavour": "cucumber|playwright-bdd|specflow|pytest-bdd|cypress-cucumber|none", "evidence": "short note" },\n' +
    '  "directoryMap": {\n' +
    '    "pages": "relative path or null",\n' +
    '    "tests": "relative path or null",\n' +
    '    "features": "relative path or null",\n' +
    '    "stepDefinitions": "relative path or null",\n' +
    '    "helpers": "relative path or null",\n' +
    '    "fixtures": "relative path or null",\n' +
    '    "testData": "relative path or null",\n' +
    '    "config": "relative path or null",\n' +
    '    "utils": "relative path or null"\n' +
    '  },\n' +
    '  "strengths": ["short bullets"],\n' +
    '  "gaps": ["short bullets of risks or missing pieces"],\n' +
    '  "recommendations": ["actionable advice when generating new code against this repo"],\n' +
    '  "newCodeStyleGuide": {\n' +
    '    "fileNaming": "string",\n' +
    '    "locatorStrategy": "string",\n' +
    '    "importStyle": "string",\n' +
    '    "testStructure": "string"\n' +
    '  },\n' +
    '  "confidence": "low|medium|high"\n' +
    '}\n\n' +
    'For `directoryMap`, return ONLY paths that actually appear in the provided `dirTree`. ' +
    'Use null when a category does not exist in the repo. Prefer the deepest/most specific ' +
    'path (e.g. "tests/e2e/specs" over "tests" if both exist and specs live in the former). ' +
    'For BDD repos make sure `features` and `stepDefinitions` reflect the real folders.';

  const userPrompt = JSON.stringify({ heuristicProfile: profile, evidence }, null, 2);
  return await llmModule.generateJson(systemPrompt, userPrompt, { maxTokens: 2048, temperature: 0.2 });
}

/**
 * Merge the LLM-discovered directory map into `profile.structure`. We only
 * accept a path if it actually exists on disk (defensive against
 * hallucinations). The original heuristic value is preserved when the LLM
 * returns nothing.
 */
function mergeLlmDirectoryMap(profile, repoRoot, directoryMap) {
  if (!profile || !directoryMap || typeof directoryMap !== 'object') return profile;
  if (!profile.structure) profile.structure = {};
  for (const [key, rel] of Object.entries(directoryMap)) {
    if (!rel || typeof rel !== 'string') continue;
    const cleaned = rel.replace(/^\.\/+/, '').replace(/\/+$/, '');
    if (!cleaned) continue;
    if (cleaned.includes('..')) continue; // refuse path traversal
    const abs = path.join(repoRoot, cleaned);
    if (!abs.startsWith(repoRoot)) continue;
    let stat;
    try { stat = fs.statSync(abs); } catch { continue; }
    if (!stat.isDirectory()) continue;
    profile.structure[key] = cleaned;
  }
  return profile;
}

/**
 * One-shot helper: run the LLM analysis and merge its directory map into the
 * profile. Returns `{ profile, llmInsights, llmError }`. If LLM is not
 * configured or fails, the profile is returned unchanged and `llmError` is
 * populated.
 */
async function enhanceProfileWithLlm(repoRoot, profile, llmModule) {
  if (!llmModule || typeof llmModule.isConfigured !== 'function' || !llmModule.isConfigured()) {
    return { profile, llmInsights: null, llmError: 'LLM not configured' };
  }
  let llmInsights = null;
  let llmError = null;
  try {
    const evidence = collectRepoEvidence(repoRoot, profile);
    llmInsights = await runLlmFrameworkAnalysis(llmModule, profile, evidence);
    if (llmInsights && llmInsights.directoryMap) {
      mergeLlmDirectoryMap(profile, repoRoot, llmInsights.directoryMap);
    }
  } catch (err) {
    llmError = String(err && err.message ? err.message : err);
  }
  return { profile, llmInsights, llmError };
}

module.exports = {
  analyseRepository,
  extractAutomatedTestTitles,
  normalizeTitle,
  // LLM-driven enhancement
  listTopDirectories,
  collectRepoEvidence,
  runLlmFrameworkAnalysis,
  mergeLlmDirectoryMap,
  enhanceProfileWithLlm,
  // exported in case server.js prefers to reuse helpers:
  readJsonSafe,
  safeRead,
  hasFileMatching,
  walkRepo,
};
