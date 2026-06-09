/**
 * QA Autopilot — Express Server
 * Serves the UI and exposes API endpoints for configuration and project generation
 */

const path = require('path');
// Load shared agents/.env first, then local .env overrides (e.g. PORT)
require('dotenv').config({ path: path.resolve(__dirname, '../../..', '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env'), override: true });
const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const multer  = require('multer');
const archiver = require('archiver');
const os = require('os');
const { execSync } = require('child_process');
const axios = require('axios');
const { saveProjectConfig, generateProject } = require('./generator');
const dslManager = require('./dsl-manager');
const llm = require('./llm');
const { analyseRepository, enhanceProfileWithLlm, readJsonSafe, safeRead } = require('./framework-analyzer');
// Accessibility routes moved to standalone service at port 8005

const app  = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || 'localhost';

// Crash-resilience: an unhandled rejection from any async path inside the
// generator/DSL/MCP pipeline must NOT kill the process. If it did, every
// concurrent request from the common backend would surface as "fetch failed".
process.on('unhandledRejection', (reason) => {
  console.error('[autoplaypilot] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[autoplaypilot] uncaughtException:', err);
});

// ── Uploads Directory Setup ──────────────────────────────────
const uploadsDir = path.join(__dirname, '..', 'uploads');
const testcasesDir = path.join(uploadsDir, 'testcases');
const testdataDir = path.join(uploadsDir, 'testdata');
const configsDir = path.join(__dirname, '..', 'configs');

if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(testcasesDir)) fs.mkdirSync(testcasesDir, { recursive: true });
if (!fs.existsSync(testdataDir)) fs.mkdirSync(testdataDir, { recursive: true });
if (!fs.existsSync(configsDir)) fs.mkdirSync(configsDir, { recursive: true });

/**
 * Clear all files in a directory (keeps the directory itself)
 */
function clearDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const files = fs.readdirSync(dirPath);
  for (const file of files) {
    const filePath = path.join(dirPath, file);
    if (fs.statSync(filePath).isFile()) {
      fs.unlinkSync(filePath);
    }
  }
}

// ── Multer Configuration for File Uploads ────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (file.fieldname === 'testCaseFiles') {
      cb(null, testcasesDir);
    } else if (file.fieldname === 'testDataFiles') {
      cb(null, testdataDir);
    } else {
      cb(null, uploadsDir);
    }
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const safeName = file.originalname.replace(/[^a-z0-9.-]/gi, '_').toLowerCase();
    cb(null, `${timestamp}-${safeName}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedExts = [
    '.txt', '.pdf', '.doc', '.docx',       // test cases
    '.json', '.csv', '.xml',                // test data
    '.xlsx', '.xls',                        // test data (Excel)
    '.yaml', '.yml',                        // Swagger / OpenAPI specs
  ];
  const fileExt = path.extname(file.originalname).toLowerCase();
  if (allowedExts.includes(fileExt)) {
    cb(null, true);
  } else {
    cb(new Error(`Unsupported file type: ${file.originalname}`), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 20 * 1024 * 1024, files: 30 } // 20MB per file, max 30 files total
});

// ── Middleware ──────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// ── API: Health ─────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  const result = { status: 'ok', version: '1.0.0', timestamp: new Date().toISOString() };
  
  // Check KB connectivity
  try {
    const kbUrl = process.env.KNOWLEDGE_SERVICE_URL || 'http://localhost:8009';
    const kbRes = await fetch(`${kbUrl}/health`, { signal: AbortSignal.timeout(3000) });
    result.knowledge_base = kbRes.ok ? 'connected' : 'unreachable';
  } catch {
    result.knowledge_base = 'unavailable';
  }
  
  res.json(result);
});

// ═══════════════════════════════════════════════════════════════════
// Knowledge Base Integration
// ═══════════════════════════════════════════════════════════════════

const KB_SERVICE_URL = process.env.KNOWLEDGE_SERVICE_URL || 'http://localhost:8009';

app.get('/api/kb/projects', async (req, res) => {
  try {
    const kbRes = await fetch(`${KB_SERVICE_URL}/api/projects/`, { signal: AbortSignal.timeout(10000) });
    if (!kbRes.ok) {
      return res.json({ error: 'Knowledge Base service unavailable', projects: [] });
    }
    const data = await kbRes.json();
    res.json({
      projects: (data.projects || []).map(p => ({
        id: p.external_id,
        name: p.name,
        description: p.description || '',
        domain: p.domain || 'other',
        document_count: p.items_count || 0,
      })),
      total: data.total || 0,
    });
  } catch (err) {
    res.json({ error: err.message, projects: [] });
  }
});

app.post('/api/kb/projects', async (req, res) => {
  try {
    const { external_id, name, description, domain } = req.body;
    const kbRes = await fetch(`${KB_SERVICE_URL}/api/projects/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ external_id, name, description, domain: domain || 'other' }),
      signal: AbortSignal.timeout(10000),
    });
    
    if (kbRes.status === 409) {
      return res.json({ error: `Project '${external_id}' already exists` });
    }
    
    if (!kbRes.ok) {
      return res.json({ error: 'Knowledge Base service unavailable' });
    }
    
    const data = await kbRes.json();
    res.json({
      success: true,
      project: {
        id: data.external_id,
        name: data.name,
        description: data.description,
        domain: data.domain,
      }
    });
  } catch (err) {
    res.json({ error: err.message });
  }
});

app.post('/api/kb/items/bulk', async (req, res) => {
  try {
    const { project_id, agent_source = 'auto-playpilot', items, skip_duplicates = true, integration } = req.body;
    const payload = { project_id, agent_source, items, skip_duplicates };
    if (integration) payload.integration = integration;
    
    const kbRes = await fetch(`${KB_SERVICE_URL}/api/projects/${project_id}/items/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(300000),
    });
    
    if (kbRes.status === 404) {
      return res.json({ error: `Project '${project_id}' not found` });
    }
    
    if (!kbRes.ok) {
      return res.json({ error: 'Knowledge Base service unavailable' });
    }
    
    const data = await kbRes.json();
    res.json(data);
  } catch (err) {
    res.json({ error: err.message });
  }
});

// ── API: Save Configuration (with file uploads) ──────────────
app.post('/api/save-config', upload.fields([
  { name: 'testCaseFiles', maxCount: 10 },
  { name: 'testDataFiles', maxCount: 20 },
]), async (req, res) => {
  try {
    const { appName, projectName, appUrl, outputFolder, framework, language, testType, testTypes, locatorStrategy, locatorAppUrl, locatorUsername, locatorPassword, codeSourceLang, codeDestLang, reports, pipeline, additionalTesting, documentation, maintainTestData, repoUrl, repoBranch, repoToken, mode } = req.body;

    // ── Filepath Mode: read files from local paths instead of uploads (DLP workaround) ──
    const isFilePathMode = req.body.filePathMode === 'true';
    let uploadedTestCaseFiles = (req.files && req.files['testCaseFiles']) || [];
    let uploadedTestDataFiles = (req.files && req.files['testDataFiles']) || [];

    if (isFilePathMode) {
      // Parse file paths from form fields
      const tcPaths = req.body.testCaseFilePaths
        ? (Array.isArray(req.body.testCaseFilePaths) ? req.body.testCaseFilePaths : [req.body.testCaseFilePaths])
        : [];
      const tdPaths = req.body.testDataFilePaths
        ? (Array.isArray(req.body.testDataFilePaths) ? req.body.testDataFilePaths : [req.body.testDataFilePaths])
        : [];

      // Validate and copy files from local paths into uploads directory
      const copyLocalFile = (srcPath, destDir) => {
        const resolved = path.resolve(srcPath);
        if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
          throw new Error(`File not found: ${srcPath}`);
        }
        const originalName = path.basename(resolved);
        const safeName = originalName.replace(/[^a-z0-9.-]/gi, '_').toLowerCase();
        const destName = `${Date.now()}-${safeName}`;
        const destPath = path.join(destDir, destName);
        fs.copyFileSync(resolved, destPath);
        return {
          fieldname: destDir === testcasesDir ? 'testCaseFiles' : 'testDataFiles',
          originalname: originalName,
          filename: destName,
          path: destPath,
          size: fs.statSync(destPath).size,
          mimetype: 'application/octet-stream',
        };
      };

      // Clear existing files in upload dirs before copying
      clearDirectory(testcasesDir);
      clearDirectory(testdataDir);

      uploadedTestCaseFiles = tcPaths.map(p => copyLocalFile(p, testcasesDir));
      uploadedTestDataFiles = tdPaths.map(p => copyLocalFile(p, testdataDir));
    }

    // Clear old files before saving new ones (skip if filepath mode already cleared dirs)
    if (!isFilePathMode && uploadedTestCaseFiles.length > 0) {
      // Remove previously uploaded files from testcases dir (except the ones just uploaded)
      const newTestCaseNames = new Set(uploadedTestCaseFiles.map(f => f.filename));
      const existingTcFiles = fs.readdirSync(testcasesDir);
      for (const file of existingTcFiles) {
        if (!newTestCaseNames.has(file)) {
          try { fs.unlinkSync(path.join(testcasesDir, file)); } catch {}
        }
      }
    }
    if (!isFilePathMode && uploadedTestDataFiles.length > 0) {
      const newTestDataNames = new Set(uploadedTestDataFiles.map(f => f.filename));
      const existingTdFiles = fs.readdirSync(testdataDir);
      for (const file of existingTdFiles) {
        if (!newTestDataNames.has(file)) {
          try { fs.unlinkSync(path.join(testdataDir, file)); } catch {}
        }
      }
    }

    // Validate required fields
    const missing = [];
    if (!appName)   missing.push('appName');
    if (!framework) missing.push('framework');
    if (!language)  missing.push('language');
    if (!testType)  missing.push('testType');
    // Test case files are only required for Test Script mode (not Framework or Code Conversion)
    const isCodeConversion = testType === 'Code Conversion' || mode === 'code-conversion';
    const isFrameworkMode = mode === 'framework';
    const isJira = req.body.jiraEnabled === 'true';
    // Only require test case files for test-script mode
    if (!isCodeConversion && !isFrameworkMode && !isJira && uploadedTestCaseFiles.length === 0) {
      missing.push('testCaseFiles');
    }

    // Validate Application UI fields if selected — only URL is required; credentials are optional
    if (locatorStrategy === 'Application UI') {
      if (!locatorAppUrl) missing.push('Application UI URL');
    }

    if (missing.length) {
      // Clean up uploaded files if validation fails
      [...uploadedTestCaseFiles, ...uploadedTestDataFiles].forEach(f => {
        try { fs.unlinkSync(f.path); } catch {}
      });
      return res.status(400).json({
        success: false,
        error: `Missing required fields: ${missing.join(', ')}`
      });
    }

    // Prepare test case files info
    const testCaseFiles = uploadedTestCaseFiles.map(f => ({
      originalName: f.originalname,
      uploadedName: f.filename,
      path: f.path,
      size: f.size,
      mimeType: f.mimetype,
      timestamp: new Date().toISOString(),
    }));

    const testDataFiles = uploadedTestDataFiles.map(f => ({
      originalName: f.originalname,
      uploadedName: f.filename,
      path: f.path,
      size: f.size,
      mimeType: f.mimetype,
      timestamp: new Date().toISOString(),
    }));

    // Save configuration
    const result = await saveProjectConfig({
      appName,
      projectName: projectName || `${slugify(appName)}-${framework.toLowerCase()}-tests`,
      appUrl,
      outputFolder: outputFolder || process.env.BASE_OUTPUT_DIR || './generated-projects',
      framework,
      language,
      testType,
      testTypes: testTypes ? (Array.isArray(testTypes) ? testTypes : [testTypes]) : [],
      mode: mode || 'test-script',
      locatorStrategy: locatorStrategy || null,
      locatorAppUrl: locatorAppUrl || null,
      locatorUsername: locatorUsername || null,
      locatorPassword: locatorPassword || null,
      codeSourceLang: codeSourceLang || null,
      codeDestLang: codeDestLang || null,
      pipeline,
      additionalTesting: additionalTesting || null,
      documentation: documentation || null,
      maintainTestData: maintainTestData || null,
      repoUrl: repoUrl || null,
      repoBranch: repoBranch || 'main',
      repoToken: repoToken || null,
      bddEnabled: req.body.bddEnabled === 'true' || req.body.bddEnabled === true,
      // Flow Preview settings — forwarded as JSON from the UI. Without
      // parsing this, the per-tenant toggles (recordVideo, autoStart,
      // captureAppSignals, etc.) are silently dropped and the preview
      // always runs with backend defaults (recordVideo=false → no .webm).
      flowPreview: safeParseJson(req.body.flowPreview) || null,
      // Existing-framework integration fields
      frameworkSource: req.body.frameworkSource || 'generate',
      githubRepoUrl: req.body.githubRepoUrl || null,
      githubBranch: req.body.githubBranch || null,
      githubToken: req.body.githubToken || null,
      detectedProfile: safeParseJson(req.body.detectedProfile),
      detectedLlmInsights: safeParseJson(req.body.detectedLlmInsights),
      llmModel: req.body.llmModel || req.body.llm_model || null,
      llmTemperature: req.body.llmTemperature ? parseFloat(req.body.llmTemperature) : 1.0,
      llmProvider: req.body.llmProvider || req.body.llm_provider || null,
      llmApiKey: req.body.llmApiKey || req.body.llm_api_key || null,
      llmEndpoint: req.body.llmEndpoint || req.body.llm_endpoint || null,
      llmDeploymentName: req.body.llmDeploymentName || null,
      llmApiVersion: req.body.llmApiVersion || null,
      kb_enabled: req.body.kb_enabled === 'true' || req.body.kb_enabled === true,
      kb_project_ids: req.body.kb_project_ids ? String(req.body.kb_project_ids).split(',').filter(Boolean) : [],
      // Vendor connector locked by template (e.g. "Guidewire"). Used by the
      // domain-pack loader to inject vendor-specific selector conventions
      // into the LLM prompt alongside RAG context.
      requiredKBConnector: req.body.requiredKBConnector || req.body.required_kb_connector || null,
      reports: reports ? (Array.isArray(reports) ? reports : [reports]) : [],
      testCaseFiles: testCaseFiles,
      testDataFiles: testDataFiles,
    });

    res.json({ 
      success: true,
      configId: result.configId,
      configPath: result.configPath,
      testCaseFiles: result.testCaseFiles,
      testDataFiles: result.testDataFiles || [],
      message: 'Configuration saved successfully',
    });
  } catch (err) {
    // Clean up uploaded files on error
    const allFiles = [
      ...((req.files && req.files['testCaseFiles']) || []),
      ...((req.files && req.files['testDataFiles']) || []),
    ];
    allFiles.forEach(f => { try { fs.unlinkSync(f.path); } catch {} });
    console.error('[save-config] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Generate Project (from saved config) ────────────────
app.post('/api/generate', async (req, res) => {
  const { configId } = req.body;

  if (!configId) {
    return res.status(400).json({
      success: false,
      error: 'configId is required'
    });
  }

  try {
    const configPath = path.join(configsDir, `${configId}.json`);
    
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({
        success: false,
        error: `Configuration not found: ${configId}`
      });
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    // Merge LLM credentials injected by the common backend into the saved
    // config so the generator uses the tenant's configured provider instead
    // of falling back to environment defaults.
    if (req.body.llmApiKey)    config.llmApiKey    = req.body.llmApiKey;
    if (req.body.llmProvider)  config.llmProvider  = req.body.llmProvider;
    if (req.body.llmModel)     config.llmModel     = req.body.llmModel;
    if (req.body.llmEndpoint)  config.llmEndpoint  = req.body.llmEndpoint;
    // Also accept snake_case (Python convention used by some callers)
    if (req.body.llm_api_key)   config.llmApiKey   = req.body.llm_api_key;
    if (req.body.llm_provider)  config.llmProvider  = req.body.llm_provider;
    if (req.body.llm_model)     config.llmModel     = req.body.llm_model;
    if (req.body.llm_endpoint)  config.llmEndpoint  = req.body.llm_endpoint;

    const result = await generateProject(config);

    // Persist generation metadata back into the saved config so the Flow
    // Preview endpoint can later replay ONLY the newly-generated test
    // artifacts (`.feature` files / spec files) instead of also walking
    // pre-existing tests that ship with the cloned framework repo.
    try {
      const post = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      post.bddMode = !!result.bddMode;
      post.outputDir = result.projectPath || post.outputDir || null;
      post.newTests = Array.isArray(result.newTests) ? result.newTests : [];
      post.existingFrameworkMode = !!result.existingFrameworkMode;
      post.generatedAt = new Date().toISOString();
      fs.writeFileSync(configPath, JSON.stringify(post, null, 2));
    } catch (e) {
      console.warn('[generate] failed to persist generation metadata:', e.message);
    }

    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[generate] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Download Project as ZIP ─────────────────────────────
app.get('/api/download/:configId', async (req, res) => {
  const { configId } = req.params;

  try {
    const configPath = path.join(configsDir, `${configId}.json`);
    
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({
        success: false,
        error: `Configuration not found: ${configId}`
      });
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const projectPath = path.resolve(config.outputFolder, config.projectName);

    if (!fs.existsSync(projectPath)) {
      return res.status(404).json({
        success: false,
        error: `Project not found at: ${projectPath}. Please generate the project first.`
      });
    }

    // Set headers for zip download
    const zipName = `${config.projectName || 'project'}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    // Create archive and pipe to response
    const archive = archiver('zip', {
      zlib: { level: 9 } // Maximum compression
    });

    // Handle archive errors
    archive.on('error', (err) => {
      console.error('[download] Archive error:', err);
      res.status(500).json({ success: false, error: err.message });
    });

    // Pipe archive data to response
    archive.pipe(res);

    // Add the entire project directory to the archive
    archive.directory(projectPath, config.projectName);

    // Finalize the archive
    await archive.finalize();

    console.log(`[download] Successfully created zip for ${configId}: ${zipName}`);
  } catch (err) {
    console.error('[download] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Apply Suggested Fixes ───────────────────────────────
// Body: { fixes: [{ id, file, currentCode, suggestedCode }] }
// Performs verbatim string replacement. Skips fixes whose currentCode no
// longer appears in the file or matches multiple places (defensive — the
// file may have changed since the review was generated). Path-traversal
// is blocked. Returns per-fix result + summary counts.
app.post('/api/apply-fixes/:configId', async (req, res) => {
  const { configId } = req.params;
  const { fixes } = req.body || {};

  if (!Array.isArray(fixes) || fixes.length === 0) {
    return res.status(400).json({ success: false, error: 'No fixes provided' });
  }

  try {
    const configPath = path.join(configsDir, `${configId}.json`);
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({ success: false, error: `Configuration not found: ${configId}` });
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const projectPath = path.resolve(config.outputFolder, config.projectName);
    if (!fs.existsSync(projectPath)) {
      return res.status(404).json({ success: false, error: `Project not found at: ${projectPath}` });
    }

    const results = [];
    for (const fix of fixes) {
      const id = fix.id || null;
      try {
        if (!fix.file || !fix.currentCode || !fix.suggestedCode) {
          results.push({ id, file: fix.file, status: 'skipped', reason: 'missing currentCode or suggestedCode' });
          continue;
        }
        const absPath = path.resolve(projectPath, fix.file);
        if (!absPath.startsWith(projectPath)) {
          results.push({ id, file: fix.file, status: 'error', reason: 'path traversal blocked' });
          continue;
        }
        if (!fs.existsSync(absPath)) {
          results.push({ id, file: fix.file, status: 'skipped', reason: 'file not found' });
          continue;
        }
        const original = fs.readFileSync(absPath, 'utf8');
        const occurrences = original.split(fix.currentCode).length - 1;
        if (occurrences === 0) {
          results.push({ id, file: fix.file, status: 'skipped', reason: 'currentCode not found (file may have changed)' });
          continue;
        }
        if (occurrences > 1) {
          results.push({ id, file: fix.file, status: 'skipped', reason: `currentCode matches ${occurrences} places; cannot apply safely` });
          continue;
        }
        const updated = original.replace(fix.currentCode, fix.suggestedCode);
        fs.writeFileSync(absPath, updated, 'utf8');
        results.push({ id, file: fix.file, status: 'applied' });
      } catch (err) {
        results.push({ id: fix.id || null, file: fix.file, status: 'error', reason: err.message });
      }
    }

    const applied = results.filter((r) => r.status === 'applied').length;
    const skipped = results.filter((r) => r.status === 'skipped').length;
    const errored = results.filter((r) => r.status === 'error').length;
    console.log(`[apply-fixes] ${configId}: applied=${applied} skipped=${skipped} error=${errored}`);
    res.json({ success: true, applied, skipped, errored, results });
  } catch (err) {
    console.error('[apply-fixes] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Get File Content (for preview) ──────────────────────
app.get('/api/file-content/:configId', async (req, res) => {
  const { configId } = req.params;
  const { path: relativePath } = req.query;

  try {
    if (!relativePath) {
      return res.status(400).json({
        success: false,
        error: 'Missing required query parameter: path'
      });
    }

    const configPath = path.join(configsDir, `${configId}.json`);
    
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({
        success: false,
        error: `Configuration not found: ${configId}`
      });
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    // Prefer outputDir (written by /api/generate and clone-repo);
    // fall back to legacy outputFolder/projectName combo.
    const projectPath = config.outputDir
      || (config.outputFolder && config.projectName
        ? path.resolve(config.outputFolder, config.projectName)
        : null);
    if (!projectPath) {
      return res.status(404).json({ success: false, error: 'Project path not resolvable for this config' });
    }

    // Construct the full file path and validate it's within the project
    const filePath = path.resolve(projectPath, relativePath);
    
    // Security check: ensure the file is within the project directory
    if (!filePath.startsWith(projectPath)) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: Path traversal detected'
      });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        error: `File not found: ${relativePath}`
      });
    }

    const stats = fs.statSync(filePath);
    
    // Limit file size to 1MB for preview
    if (stats.size > 1024 * 1024) {
      return res.status(413).json({
        success: false,
        error: 'File too large for preview (max 1MB)'
      });
    }

    // Check if it's a directory
    if (stats.isDirectory()) {
      return res.status(400).json({
        success: false,
        error: 'Cannot preview directories'
      });
    }

    const content = fs.readFileSync(filePath, 'utf8');
    
    res.json({
      success: true,
      content,
      path: relativePath,
      size: stats.size,
    });

    console.log(`[file-content] Served file preview: ${relativePath} (${stats.size} bytes)`);
  } catch (err) {
    console.error('[file-content] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: List Saved Configurations ───────────────────────────
app.get('/api/configs', (req, res) => {
  try {
    if (!fs.existsSync(configsDir)) return res.json({ configs: [] });
    
    const files = fs.readdirSync(configsDir).filter(f => f.endsWith('.json'));
    const configs = files.map(f => {
      try {
        const config = JSON.parse(fs.readFileSync(path.join(configsDir, f), 'utf8'));
        return {
          id: f.replace('.json', ''),
          appName: config.appName,
          projectName: config.projectName,
          framework: config.framework,
          language: config.language,
          testType: config.testType,
          locatorStrategy: config.locatorStrategy,
          testCaseFiles: config.testCaseFiles.length,
          savedAt: config.savedAt,
        };
      } catch {
        return null;
      }
    }).filter(Boolean);

    res.json({ configs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── API: Get Configuration Details ───────────────────────────
app.get('/api/config/:id', (req, res) => {
  try {
    const configPath = path.join(configsDir, `${req.params.id}.json`);
    
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({ error: 'Configuration not found' });
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── API: List Generated Projects ────────────────────────────
app.get('/api/projects', (req, res) => {
  const baseDir = process.env.BASE_OUTPUT_DIR || path.join(__dirname, '..', 'generated-projects');
  try {
    if (!fs.existsSync(baseDir)) return res.json({ projects: [] });
    const dirs = fs.readdirSync(baseDir).filter(d =>
      fs.statSync(path.join(baseDir, d)).isDirectory()
    );
    const projects = dirs.map(d => {
      const cfgPath = path.join(baseDir, d, 'qa-autopilot.config.json');
      let config = {};
      if (fs.existsSync(cfgPath)) {
        try { config = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch {}
      }
      return { name: d, path: path.join(baseDir, d), config };
    });
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── API: Delete Generated Project ────────────────────────────
app.delete('/api/project/:projectName', (req, res) => {
  const { projectName } = req.params;
  const baseDir = process.env.BASE_OUTPUT_DIR || path.join(__dirname, '..', 'generated-projects');
  
  try {
    const projectPath = path.join(baseDir, projectName);
    
    if (!fs.existsSync(projectPath)) {
      return res.status(404).json({ 
        success: false, 
        error: `Project not found: ${projectName}` 
      });
    }
    
    // Recursively delete the project directory
    fs.rmSync(projectPath, { recursive: true, force: true });
    
    console.log(`[delete] Successfully deleted project: ${projectName}`);
    res.json({ success: true, message: `Project ${projectName} deleted successfully` });
  } catch (err) {
    console.error('[delete] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Delete All Generated Projects ───────────────────────
app.delete('/api/projects', (req, res) => {
  const baseDir = process.env.BASE_OUTPUT_DIR || path.join(__dirname, '..', 'generated-projects');
  
  try {
    if (!fs.existsSync(baseDir)) {
      return res.json({ success: true, message: 'No projects to delete', deletedCount: 0 });
    }
    
    const dirs = fs.readdirSync(baseDir).filter(d =>
      fs.statSync(path.join(baseDir, d)).isDirectory()
    );
    
    let deletedCount = 0;
    for (const dir of dirs) {
      try {
        fs.rmSync(path.join(baseDir, dir), { recursive: true, force: true });
        deletedCount++;
      } catch (e) {
        console.error(`[delete] Failed to delete ${dir}:`, e.message);
      }
    }
    
    console.log(`[delete] Deleted ${deletedCount} projects`);
    res.json({ success: true, message: `Deleted ${deletedCount} projects`, deletedCount });
  } catch (err) {
    console.error('[delete] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Delete Configuration ────────────────────────────────
app.delete('/api/config/:configId', (req, res) => {
  const { configId } = req.params;
  
  try {
    const configPath = path.join(configsDir, `${configId}.json`);
    
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({ 
        success: false, 
        error: `Configuration not found: ${configId}` 
      });
    }
    
    fs.unlinkSync(configPath);
    
    console.log(`[delete] Successfully deleted config: ${configId}`);
    res.json({ success: true, message: `Configuration ${configId} deleted successfully` });
  } catch (err) {
    console.error('[delete] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: Cleanup All (projects, configs, uploads) ────────────
app.delete('/api/cleanup', (req, res) => {
  const baseDir = process.env.BASE_OUTPUT_DIR || path.join(__dirname, '..', 'generated-projects');
  
  try {
    let cleaned = { projects: 0, configs: 0, uploads: 0 };
    
    // Delete all generated projects
    if (fs.existsSync(baseDir)) {
      const dirs = fs.readdirSync(baseDir).filter(d =>
        fs.statSync(path.join(baseDir, d)).isDirectory()
      );
      for (const dir of dirs) {
        try {
          fs.rmSync(path.join(baseDir, dir), { recursive: true, force: true });
          cleaned.projects++;
        } catch {}
      }
    }
    
    // Delete all configs
    if (fs.existsSync(configsDir)) {
      const configs = fs.readdirSync(configsDir).filter(f => f.endsWith('.json'));
      for (const cfg of configs) {
        try {
          fs.unlinkSync(path.join(configsDir, cfg));
          cleaned.configs++;
        } catch {}
      }
    }
    
    // Clear uploads
    clearDirectory(testcasesDir);
    clearDirectory(testdataDir);
    cleaned.uploads = 1;
    
    console.log(`[cleanup] Deleted ${cleaned.projects} projects, ${cleaned.configs} configs, cleared uploads`);
    res.json({ success: true, cleaned });
  } catch (err) {
    console.error('[cleanup] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── API: DSL inspection ──────────────────────────────────────
app.get('/api/dsl/:configId', (req, res) => {
  try {
    const files = dslManager.listDSLForConfig(req.params.configId);
    const items = files.map((filename) => {
      const dsl = dslManager.readDSLFile(filename);
      return dsl
        ? {
            filename,
            testCaseId: dsl.testCaseId,
            testCaseName: dsl.testCaseName,
            steps: dsl.steps.length,
            coverage: dsl._meta && dsl._meta.coverage ? dsl._meta.coverage : null,
          }
        : { filename, error: 'unreadable' };
    });
    res.json({ configId: req.params.configId, total: items.length, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/dsl/:configId/:filename', (req, res) => {
  try {
    if (!req.params.filename.startsWith(req.params.configId)) {
      return res.status(400).json({ error: 'filename does not match configId' });
    }
    const dsl = dslManager.readDSLFile(req.params.filename);
    if (!dsl) return res.status(404).json({ error: 'DSL file not found' });
    res.json(dsl);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── API: Push generated project to remote repository ─────────
//
// Body: {
//   provider: 'github' | 'azuredevops' | 'gitlab' | 'bitbucket',
//   url: 'https://github.com/owner/repo' | 'https://dev.azure.com/org/project/_git/repo',
//   branch: 'main',                        // base branch (for PR) OR initial branch (initEmpty)
//   token: '<PAT>',                        // held in memory only — never persisted
//   initEmpty: false,                      // true = push as initial commit to empty repo
//   commitMessage?: 'optional override',
//   prTitle?: 'optional override',
//   reviewers?: ['user1']                  // optional
// }
//
// Token is used in-process only to build an authenticated remote URL and call
// the provider REST API. It is NOT written to disk or git config.
app.post('/api/push-to-repo/:configId', async (req, res) => {
  const { configId } = req.params;
  const {
    provider,
    url,
    branch = 'main',
    token,
    initEmpty = false,
    commitMessage,
    prTitle,
    reviewers = [],
  } = req.body || {};

  const validProviders = ['github', 'azuredevops', 'gitlab', 'bitbucket'];
  if (!provider || !validProviders.includes(provider)) {
    return res.status(400).json({ success: false, error: `provider must be one of ${validProviders.join(', ')}` });
  }
  if (!url || !/^https?:\/\//.test(url)) {
    return res.status(400).json({ success: false, error: 'url is required and must be http(s)' });
  }
  if (!token) {
    return res.status(400).json({ success: false, error: 'token is required' });
  }

  try {
    const configPath = path.join(configsDir, `${configId}.json`);
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({ success: false, error: `Configuration not found: ${configId}` });
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const sourceDir = path.resolve(config.outputFolder, config.projectName);
    if (!fs.existsSync(sourceDir)) {
      return res.status(404).json({ success: false, error: `Project not found at: ${sourceDir}. Generate first.` });
    }

    const projectName = config.projectName || 'project';
    const result = initEmpty
      ? await pushAsInitialCommit({ sourceDir, projectName, provider, url, branch, token, commitMessage })
      : await pushToExistingRepoViaPR({ sourceDir, projectName, provider, url, branch, token, commitMessage, prTitle, reviewers });

    console.log(`[push-to-repo] Success (${provider}, initEmpty=${initEmpty}):`, result);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[push-to-repo] Error:', err.message);
    // Never echo the token back
    const safeMessage = String(err.message || err).replace(/(?:x-access-token|oauth2|x-token-auth|anything):[^@\s]+@/g, '<redacted>@');
    res.status(500).json({ success: false, error: safeMessage });
  }
});

// ── Helpers: git + provider REST ─────────────────────────────

function injectTokenIntoUrl(url, provider, token) {
  // Strip any existing creds, then inject provider-specific prefix
  const cleaned = url.replace(/^https:\/\/[^@/]+@/, 'https://');
  switch (provider) {
    case 'github':
      return cleaned.replace('https://', `https://x-access-token:${encodeURIComponent(token)}@`);
    case 'azuredevops':
      return cleaned.replace('https://', `https://anything:${encodeURIComponent(token)}@`);
    case 'gitlab':
      return cleaned.replace('https://', `https://oauth2:${encodeURIComponent(token)}@`);
    case 'bitbucket':
      return cleaned.replace('https://', `https://x-token-auth:${encodeURIComponent(token)}@`);
    default:
      return cleaned;
  }
}

function runGit(cwd, args) {
  // Use array form to avoid shell-escaping issues with the token in the URL
  const { spawnSync } = require('child_process');
  const result = spawnSync('git', args, { cwd, encoding: 'utf-8' });
  if (result.status !== 0) {
    const stderr = (result.stderr || '').replace(/https:\/\/[^@/]+@/g, 'https://<redacted>@');
    throw new Error(`git ${args[0]} failed: ${stderr.trim() || result.stdout?.trim() || 'unknown error'}`);
  }
  return (result.stdout || '').trim();
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function pushAsInitialCommit({ sourceDir, projectName, provider, url, branch, token, commitMessage }) {
  // Pre-flight: make sure the remote is actually empty (or at least that `branch` doesn't already exist).
  // initEmpty does a non-fast-forward push from a fresh history — if the remote has anything,
  // it will be rejected. Fail fast with an actionable message instead of letting git reject the push.
  const authedUrlForCheck = injectTokenIntoUrl(url, provider, token);
  let remoteRefs = '';
  try {
    const { spawnSync } = require('child_process');
    const probe = spawnSync('git', ['ls-remote', '--heads', authedUrlForCheck], { encoding: 'utf-8' });
    if (probe.status !== 0) {
      const stderr = (probe.stderr || '').replace(/https:\/\/[^@/]+@/g, 'https://<redacted>@');
      throw new Error(`Cannot reach repository: ${stderr.trim() || 'unknown error'}`);
    }
    remoteRefs = (probe.stdout || '').trim();
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }
  if (remoteRefs) {
    const branchExists = new RegExp(`\\srefs/heads/${branch.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\s*$`, 'm').test(remoteRefs);
    const msg = branchExists
      ? `The remote branch "${branch}" already exists. "Push as initial commit" is only for empty repositories. Disable that toggle to create a feature branch + pull request instead.`
      : `The remote already contains commits. "Push as initial commit" is only for empty repositories. Disable that toggle to create a feature branch + pull request instead.`;
    throw new Error(msg);
  }

  // Work in a temp clone of the generated project so we don't leave a .git in the source folder
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'autoplaypilot-push-'));
  try {
    copyDirRecursive(sourceDir, work);
    runGit(work, ['init', '-q']);
    runGit(work, ['checkout', '-B', branch]);
    runGit(work, ['config', 'user.email', 'auto-playpilot@local']);
    runGit(work, ['config', 'user.name', 'Auto-Playpilot']);
    const authedUrl = injectTokenIntoUrl(url, provider, token);
    runGit(work, ['remote', 'add', 'origin', authedUrl]);
    runGit(work, ['add', '.']);
    runGit(work, ['commit', '-q', '-m', commitMessage || `chore: bootstrap ${projectName} via Auto-Playpilot`]);
    runGit(work, ['push', '-u', 'origin', branch]);
    return { mode: 'initial-commit', branch, repoUrl: url };
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function pushToExistingRepoViaPR({ sourceDir, projectName, provider, url, branch, token, commitMessage, prTitle, reviewers }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'autoplaypilot-push-'));
  try {
    const authedUrl = injectTokenIntoUrl(url, provider, token);
    runGit(path.dirname(work), ['clone', '--branch', branch, '--depth', '1', authedUrl, work]);
    runGit(work, ['config', 'user.email', 'auto-playpilot@local']);
    runGit(work, ['config', 'user.name', 'Auto-Playpilot']);
    const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const featureBranch = `auto-playpilot/bootstrap-${ts}`;
    runGit(work, ['checkout', '-B', featureBranch]);

    // Copy generated files on top of the cloned repo
    copyDirRecursive(sourceDir, work);

    runGit(work, ['add', '.']);
    // status check — if nothing changed, abort cleanly
    const status = runGit(work, ['status', '--porcelain']);
    if (!status) {
      return { mode: 'no-op', message: 'Generated files already match the repository — nothing to push.' };
    }
    runGit(work, ['commit', '-q', '-m', commitMessage || `feat: scaffold ${projectName} (Auto-Playpilot)`]);
    runGit(work, ['push', '-u', 'origin', featureBranch]);

    const pr = await openPullRequest({
      provider,
      url,
      token,
      branch,
      featureBranch,
      title: prTitle || `[Auto-Playpilot] Scaffold ${projectName}`,
      body: `## Auto-Playpilot — Framework Bootstrap\n\n**Project:** \`${projectName}\`\n\nThis PR scaffolds a generated test-automation framework. Review and merge.`,
      reviewers,
    });
    return { mode: 'pull-request', branch: featureBranch, baseBranch: branch, ...pr };
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function openPullRequest({ provider, url, token, branch, featureBranch, title, body, reviewers }) {
  switch (provider) {
    case 'github': {
      const m = url.match(/github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/);
      if (!m) throw new Error(`Cannot parse GitHub URL: ${url}`);
      const [, owner, repo] = m;
      const res = await axios.post(
        `https://api.github.com/repos/${owner}/${repo}/pulls`,
        { title, body, head: featureBranch, base: branch },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } },
      );
      if (reviewers?.length) {
        await axios.post(
          `https://api.github.com/repos/${owner}/${repo}/pulls/${res.data.number}/requested_reviewers`,
          { reviewers },
          { headers: { Authorization: `Bearer ${token}` } },
        ).catch(() => { /* non-fatal */ });
      }
      return { pullRequestUrl: res.data.html_url, number: res.data.number };
    }
    case 'gitlab': {
      // url: https://gitlab.com/group/project(.git)
      const m = url.match(/gitlab\.com\/(.+?)(?:\.git)?$/);
      if (!m) throw new Error(`Cannot parse GitLab URL: ${url}`);
      const projectId = encodeURIComponent(m[1]);
      const res = await axios.post(
        `https://gitlab.com/api/v4/projects/${projectId}/merge_requests`,
        { source_branch: featureBranch, target_branch: branch, title, description: body },
        { headers: { 'PRIVATE-TOKEN': token } },
      );
      return { pullRequestUrl: res.data.web_url, number: res.data.iid };
    }
    case 'bitbucket': {
      // url: https://bitbucket.org/workspace/repo
      const m = url.match(/bitbucket\.org\/([^/]+)\/([^/.]+?)(?:\.git)?$/);
      if (!m) throw new Error(`Cannot parse Bitbucket URL: ${url}`);
      const [, workspace, repo] = m;
      const res = await axios.post(
        `https://api.bitbucket.org/2.0/repositories/${workspace}/${repo}/pullrequests`,
        {
          title,
          description: body,
          source: { branch: { name: featureBranch } },
          destination: { branch: { name: branch } },
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      return { pullRequestUrl: res.data.links?.html?.href, number: res.data.id };
    }
    case 'azuredevops': {
      // url: https://dev.azure.com/<org>/<project>/_git/<repo>
      const m = url.match(/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?]+)/);
      if (!m) throw new Error(`Cannot parse Azure DevOps URL: ${url}`);
      const [, org, project, repo] = m;
      const auth = Buffer.from(`:${token}`).toString('base64');
      const res = await axios.post(
        `https://dev.azure.com/${org}/${project}/_apis/git/repositories/${repo}/pullrequests?api-version=7.1-preview.1`,
        {
          sourceRefName: `refs/heads/${featureBranch}`,
          targetRefName: `refs/heads/${branch}`,
          title,
          description: body,
        },
        { headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' } },
      );
      const prUrl = `https://dev.azure.com/${org}/${project}/_git/${repo}/pullrequest/${res.data.pullRequestId}`;
      return { pullRequestUrl: prUrl, number: res.data.pullRequestId };
    }
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
}

// ── API: List branches from a remote repo ───────────────────
//
// POST /api/list-branches
// Body: { url, token?, provider? }
// Uses `git ls-remote --heads` to list branches without cloning. The token is
// used only in-process to build an authenticated URL and is never written to
// disk. Returns { branches: string[], defaultBranch?: string }.
app.post('/api/list-branches', async (req, res) => {
  const { url, token, provider: providerHint } = req.body || {};
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ success: false, error: 'url is required and must be http(s)' });
  }

  const provider = providerHint || detectProviderFromUrl(url);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fwk-ls-'));

  try {
    const remoteUrl = token ? injectTokenIntoUrl(url, provider, token) : url;

    // List branches
    const headsOut = runGit(workDir, ['ls-remote', '--heads', remoteUrl]);
    const branches = headsOut
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/\s+/);
        const ref = parts[1] || '';
        return ref.replace(/^refs\/heads\//, '');
      })
      .filter(Boolean);

    // Try to discover the default branch via HEAD symref
    let defaultBranch;
    try {
      const headOut = runGit(workDir, ['ls-remote', '--symref', remoteUrl, 'HEAD']);
      const match = headOut.match(/ref:\s*refs\/heads\/([^\s\t]+)\s+HEAD/);
      if (match) defaultBranch = match[1];
    } catch {
      // Some providers don't return a symref; fall back to common defaults below.
    }

    if (!defaultBranch) {
      if (branches.includes('main')) defaultBranch = 'main';
      else if (branches.includes('master')) defaultBranch = 'master';
      else defaultBranch = branches[0];
    }

    // De-dup + sort alphabetically while keeping default branch first
    const unique = Array.from(new Set(branches));
    unique.sort((a, b) => a.localeCompare(b));
    const ordered = defaultBranch
      ? [defaultBranch, ...unique.filter((b) => b !== defaultBranch)]
      : unique;

    res.json({ success: true, provider, branches: ordered, defaultBranch });
  } catch (err) {
    const safeMessage = String(err.message || err).replace(/https:\/\/[^@/\s]+@/g, 'https://<redacted>@');
    console.error('[list-branches] Error:', safeMessage);
    res.status(500).json({ success: false, error: safeMessage });
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* noop */ }
  }
});

// ── API: Detect Framework from a connected repo ─────────────
//
// POST /api/detect-framework
// Body: { url, branch?, token?, provider? }
// Clones the repo shallowly into a temp dir, analyses its layout/manifests
// (package.json, tsconfig, pom.xml, requirements.txt, .feature files, etc.),
// then returns a rich profile for the UI. The token is used only in-process
// to build an authenticated clone URL and is never written to disk.
app.post('/api/detect-framework', async (req, res) => {
  const {
    url,
    branch,
    token,
    provider: providerHint,
    // Optional LLM enrichment config (mirrors /api/generate). If omitted,
    // we fall back to env defaults baked into agents/.env via llm.js.
    llmApiKey,
    llmProvider,
    llmModel,
    llmEndpoint,
    llmTemperature,
    useLLM = true,
  } = req.body || {};
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ success: false, error: 'url is required and must be http(s)' });
  }

  const provider = providerHint || detectProviderFromUrl(url);
  const targetBranch = (branch && branch.trim()) || 'main';

  // Build a unique temp working dir
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fwk-detect-'));

  try {
    // Build authenticated URL (token optional — public repos still work)
    const cloneUrl = token ? injectTokenIntoUrl(url, provider, token) : url;

    // Shallow clone for speed
    try {
      runGit(workDir, ['clone', '--depth', '1', '--branch', targetBranch, '--single-branch', cloneUrl, 'repo']);
    } catch (cloneErr) {
      // Try without --branch in case the default branch differs
      try {
        runGit(workDir, ['clone', '--depth', '1', cloneUrl, 'repo']);
      } catch (fallbackErr) {
        throw new Error(`Failed to clone repository. Verify URL, branch ("${targetBranch}") and access token. ${cloneErr.message}`);
      }
    }

    const repoRoot = path.join(workDir, 'repo');
    const profile = analyseRepository(repoRoot);

    // ── LLM enrichment ────────────────────────────────────
    // The LLM reads the actual directory tree + key files and returns a
    // concrete `directoryMap` plus narrative insights. The directoryMap is
    // merged into `profile.structure` (when paths exist on disk) so the
    // returned profile reflects the real layout rather than the heuristic
    // candidate list.
    let llmInsights = null;
    let llmError = null;
    if (useLLM) {
      // Configure LLM from request if provided, else fall back to env via llm.js
      try {
        if (llmApiKey && llmProvider) {
          llm.configure({
            provider: llmProvider,
            apiKey: llmApiKey,
            model: llmModel,
            endpoint: llmEndpoint,
            temperature: llmTemperature,
          });
        } else {
          llm.clearConfig();
        }

        const enhanced = await enhanceProfileWithLlm(repoRoot, profile, llm);
        llmInsights = enhanced.llmInsights;
        llmError = enhanced.llmError;
      } catch (err) {
        llmError = String(err.message || err);
        console.warn('[detect-framework] LLM enrichment failed:', llmError);
      } finally {
        llm.clearConfig();
      }
    }

    res.json({
      success: true,
      repoUrl: url,
      branch: targetBranch,
      provider,
      profile,
      llm: llmInsights,
      llmError,
    });
  } catch (err) {
    const safeMessage = String(err.message || err).replace(/https:\/\/[^@/\s]+@/g, 'https://<redacted>@');
    console.error('[detect-framework] Error:', safeMessage);
    res.status(500).json({ success: false, error: safeMessage });
  } finally {
    // Best-effort cleanup
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* noop */ }
  }
});

// `collectRepoEvidence` and `runLlmFrameworkAnalysis` now live in
// `framework-analyzer.js` and are invoked via `enhanceProfileWithLlm` above,
// so both server.js and generator.js share the same analysis pipeline.

function detectProviderFromUrl(url) {
  if (/github\.com/i.test(url)) return 'github';
  if (/dev\.azure\.com|visualstudio\.com/i.test(url)) return 'azuredevops';
  if (/gitlab\./i.test(url)) return 'gitlab';
  if (/bitbucket\./i.test(url)) return 'bitbucket';
  return 'github';
}

function safeParseJson(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

// ── Flow Preview routes ─────────────────────────────────────
// Live walk of test-case steps against `appUrl` using Playwright +
// LLM-driven step interpretation. Produces per-step screenshots, optional
// video, optional locator-highlight overlay, and an optional LLM narrative.
// Artifacts are scoped by `x-project-id` / `x-pipeline-run-id` headers so
// standalone and pipeline runs never collide:
//   <previewsDir>/standalone/<configId>/...
//   <previewsDir>/pipeline/<projectId>/<runId>/<configId>/...
const flowPreview = require('./flow-preview');
const testExecutor = require('./test-executor');

const previewsDir = path.join(__dirname, '..', 'previews');
if (!fs.existsSync(previewsDir)) fs.mkdirSync(previewsDir, { recursive: true });

const executionsDir = path.join(__dirname, '..', 'executions');
if (!fs.existsSync(executionsDir)) fs.mkdirSync(executionsDir, { recursive: true });

/**
 * Deterministic Gherkin parser used for the flow preview. We do NOT round-trip
 * BDD files through an LLM here because the LLM tends to emit both a merged
 * paraphrase AND the original split steps as siblings, which the UI then
 * renders as visible duplicates (e.g. "Enter valid credentials and click
 * Login" followed by "Enter username X and password Y" and "Click the Login
 * button" — three steps that describe the same logical action).
 *
 * The parser preserves the `Given|When|Then|And|But` keyword in each step's
 * text so the flow-preview timeline reads exactly like the generated
 * `.feature` file. Scenario Outline `Examples:` tables are expanded so each
 * row becomes its own scenario with placeholders substituted.
 */
function parseGherkinScenarios(content) {
  const STEP_KW = /^\s*(Given|When|Then|And|But)\s+(.+?)\s*$/i;
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');

  const scenarios = [];
  // Background is feature-scoped state, NOT a standalone scenario. Steps
  // collected here are auto-prepended to every Scenario / Scenario Outline
  // that appears later under the same Feature. A new `Feature:` resets it.
  // (This matters because the preview combines multiple .feature files into
  // one string — each file's Background must apply only to its own
  // scenarios, not leak across files or render as a standalone "Background"
  // row in the UI.)
  let currentBackground = [];
  let inBackground = false;
  let current = null;          // current Scenario being built
  let exampleHeaders = null;   // string[] | null
  let outlineTemplate = null;  // ref to current Scenario when it's an Outline
  let counter = 0;

  const flush = () => {
    if (current && current.steps.length > 0) scenarios.push(current);
    current = null;
    inBackground = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    // New Feature: flush current state and reset Background scope.
    if (/^Feature\s*:/i.test(line)) {
      flush();
      currentBackground = [];
      continue;
    }

    if (/^Background\s*:/i.test(line)) {
      flush();
      currentBackground = [];
      inBackground = true;
      continue;
    }

    const scenarioMatch = line.match(/^Scenario(?:\s+Outline)?\s*:\s*(.*)$/i);
    if (scenarioMatch) {
      flush();
      counter++;
      const title = scenarioMatch[1].trim() || `Scenario ${counter}`;
      // Seed scenario steps with the feature's Background steps so the UI
      // shows the full execution sequence as a single timeline.
      current = {
        id: `TC-${String(counter).padStart(3, '0')}`,
        title,
        steps: currentBackground.slice(),
      };
      outlineTemplate = /Outline/i.test(line) ? current : null;
      exampleHeaders = null;
      continue;
    }

    if (/^Examples\s*:/i.test(line)) {
      exampleHeaders = null;
      continue;
    }

    // Examples table row: | h1 | h2 | ... |
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.slice(1, -1).split('|').map((c) => c.trim());
      if (!exampleHeaders) {
        exampleHeaders = cells;
      } else if (outlineTemplate) {
        counter++;
        const expanded = {
          id: `TC-${String(counter).padStart(3, '0')}`,
          title: `${outlineTemplate.title} [${cells.join(' / ')}]`,
          steps: outlineTemplate.steps.map((step) => {
            let out = step;
            exampleHeaders.forEach((h, idx) => {
              out = out.split(`<${h}>`).join(cells[idx] != null ? cells[idx] : '');
            });
            return out;
          }),
        };
        scenarios.push(expanded);
      }
      continue;
    }

    const stepMatch = line.match(STEP_KW);
    if (stepMatch) {
      const keyword = stepMatch[1];
      const body = stepMatch[2];
      const stepText = `${keyword.charAt(0).toUpperCase()}${keyword.slice(1).toLowerCase()} ${body}`;
      if (inBackground) {
        currentBackground.push(stepText);
      } else if (current) {
        current.steps.push(stepText);
      }
      continue;
    }
  }
  flush();

  const real = scenarios;

  // Outline template scenarios are placeholders only — drop them if any
  // examples were expanded (they have `<placeholder>` markers in steps).
  // Also dedupe by (title + step-signature) so a scenario that appears in
  // multiple concatenated .feature files (or is read twice because
  // `config.newTests` had two test cases pointing at the same file) only
  // surfaces once. Without this, React sees duplicate keys.
  const sigOf = (s) => `${s.title}\u0001${(s.steps || []).join('\u0002')}`.toLowerCase();
  const seenSig = new Set();
  return real
    .filter((s) => !s.steps.some((t) => /<[^>]+>/.test(t)) || !real.some((o) => o !== s && o.title.startsWith(s.title + ' [')))
    .filter((s) => {
      const sig = sigOf(s);
      if (seenSig.has(sig)) return false;
      seenSig.add(sig);
      return true;
    })
    .map((s, i) => ({
      // Always re-issue a contiguous, padded ID so we never emit duplicate
      // IDs even if the parser counter advanced past gaps.
      id: `TC-${String(i + 1).padStart(3, '0')}`,
      title: s.title,
      steps: dedupeAdjacent(s.steps).map((text, j) => ({ text, index: j })),
    }))
    .filter((s) => s.steps.length > 0);
}

/** Collapse adjacent steps whose normalized text matches (case/punctuation-insensitive). */
function dedupeAdjacent(steps) {
  const out = [];
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  let lastKey = '';
  for (const s of steps) {
    const key = norm(s);
    if (key && key !== lastKey) {
      out.push(s);
      lastKey = key;
    }
  }
  return out;
}

/**
 * Recursively collect `.feature` files under `root` so a BDD project's
 * generated Gherkin can be replayed as preview steps verbatim. Skips
 * heavy build/install directories.
 */
function collectFeatureFiles(root) {
  const SKIP = new Set(['node_modules', 'target', 'build', 'dist', '.git', '.idea', '.vscode', 'venv', '.venv']);
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (SKIP.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && /\.feature$/i.test(ent.name)) out.push(full);
      if (out.length > 200) return; // safety cap
    }
  };
  walk(root);
  return out;
}

// Static artifact server — read-only access to screenshots, videos, JSON.
app.use(
  '/api/preview/files',
  express.static(previewsDir, {
    fallthrough: false,
    maxAge: '5m',
    setHeaders(res) {
      res.set('Cache-Control', 'public, max-age=300');
    },
  })
);

// POST /api/preview/:configId — start a preview job
app.post('/api/preview/:configId', async (req, res) => {
  try {
    const { configId } = req.params;
    const configPath = path.join(configsDir, `${configId}.json`);
    if (!fs.existsSync(configPath)) {
      return res.status(404).json({ success: false, error: 'Configuration not found' });
    }
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    const appUrl = config.appUrl || config.locatorAppUrl;
    if (!appUrl) {
      return res.status(400).json({ success: false, error: 'appUrl is required for flow preview' });
    }

    // When the project is BDD (either user opted in or an existing framework
    // was detected as BDD), prefer the generated `.feature` files for the
    // preview so the timeline step text matches the executable Gherkin
    // verbatim ("When the user enters …", "Then the account home page is
    // displayed", etc.) instead of the original prose test cases.
    const bddOptIn = config.bddMode === true
      || config.bddEnabled === true
      || (config.detectedProfile && config.detectedProfile.bdd && config.detectedProfile.bdd.enabled === true);
    let featureSources = [];
    const projectRoot = config.outputDir
      || (config.outputFolder && config.projectName
        ? path.resolve(config.outputFolder, config.projectName)
        : null);

    // CRITICAL: when an existing framework was overlaid with new tests, the
    // cloned repo already contains its own .feature/spec files that we must
    // NOT walk. Restrict the preview to the files we actually generated in
    // this run (`config.newTests`) so users only see flows for newly-added
    // test cases, not the existing test suite.
    if (bddOptIn && projectRoot && Array.isArray(config.newTests) && config.newTests.length > 0) {
      const seen = new Set();
      for (const nt of config.newTests) {
        if (!nt || !nt.file) continue;
        const abs = path.resolve(projectRoot, nt.file);
        // Path-traversal guard
        if (!abs.startsWith(projectRoot)) continue;
        // Multiple test cases often map to the same .feature file (BDD groups
        // scenarios under one feature). Dedupe so we don't parse the same
        // content multiple times — that produces duplicate scenario IDs and
        // triggers React key collisions in the UI.
        if (seen.has(abs)) continue;
        if (/\.feature$/i.test(abs) && fs.existsSync(abs)) {
          featureSources.push(abs);
          seen.add(abs);
        }
      }
      console.log(`[flow-preview] restricted to ${featureSources.length} newly-generated .feature file(s) from this run`);
    } else if (bddOptIn && projectRoot && !config.existingFrameworkMode) {
      // Greenfield BDD project (no existing framework) — walk every .feature
      // because everything in the project was generated by us.
      try {
        if (fs.existsSync(projectRoot)) {
          featureSources = collectFeatureFiles(projectRoot);
          console.log(`[flow-preview] greenfield BDD project → ${featureSources.length} .feature file(s)`);
        }
      } catch (e) {
        console.warn('[flow-preview] feature-file discovery failed:', e.message);
      }
    }

    // Build test-cases content from saved file paths (fallback / non-BDD).
    const tcFiles = config.testCaseFiles || [];
    if (featureSources.length === 0 && tcFiles.length === 0) {
      return res.status(400).json({ success: false, error: 'No test case files to walk' });
    }

    let combined = '';
    if (featureSources.length > 0) {
      for (const f of featureSources) {
        try { combined += fs.readFileSync(f, 'utf8') + '\n\n'; } catch {}
      }
    } else {
      for (const f of tcFiles) {
        try {
          if (f.path && fs.existsSync(f.path)) {
            combined += fs.readFileSync(f.path, 'utf8') + '\n\n---\n\n';
          }
        } catch (e) {
          console.warn('[flow-preview] failed to read', f.path, e.message);
        }
      }
    }
    if (!combined.trim()) {
      return res.status(400).json({ success: false, error: 'Test case files are empty or unreadable' });
    }

    // Detect BDD/Gherkin content so the preview steps match the generated
    // .feature script exactly (Given/When/Then/And lines) and do NOT get
    // re-paraphrased by the LLM (which would otherwise emit a merged
    // "Enter credentials and click Login" step alongside the split
    // per-field steps, causing visible duplication in the UI).
    const looksLikeBdd = /(^|\n)\s*(Feature|Scenario(?: Outline)?)\s*:/i.test(combined)
      || /(^|\n)\s*(Given|When|Then|And|But)\s+\S/i.test(combined);

    let parsed = [];
    if (looksLikeBdd) {
      // Parse each .feature file INDIVIDUALLY so every scenario carries
      // a `sourceFile` path. This lets the "Apply Fix" flow rewrite the
      // exact file that owns the failing literal (e.g. update an asserted
      // error-message string with the page's real text).
      for (const f of featureSources) {
        try {
          const text = fs.readFileSync(f, 'utf8');
          const scenarios = parseGherkinScenarios(text);
          for (const s of scenarios) parsed.push({ ...s, sourceFile: f });
        } catch {}
      }
      console.log(`[flow-preview] BDD content detected → parsed ${parsed.length} scenario(s) deterministically`);
      // Re-issue contiguous IDs across the merged scenario list so we
      // don't end up with duplicates like TC-001 appearing once per file.
      parsed = parsed.map((s, i) => ({ ...s, id: `TC-${String(i + 1).padStart(3, '0')}` }));
    }

    // Fallback (or non-BDD content): parse via LLM if available.
    if (parsed.length === 0) {
      const parsedRaw = await llm.parseTestCases(combined).catch(() => []);
      parsed = (parsedRaw || []).map((tc, i) => ({
        // Always re-issue a contiguous, padded ID. The LLM occasionally
        // returns duplicate IDs across test cases which crashes the UI
        // (duplicate React keys), so we ignore tc.id entirely.
        id: `TC-${String(i + 1).padStart(3, '0')}`,
        title: tc.title || `Test ${i + 1}`,
        steps: dedupeAdjacent((tc.steps || []).map((s) =>
          typeof s === 'string' ? s : (s.text || JSON.stringify(s))
        )).map((text, j) => ({ text, index: j })),
      })).filter((t) => t.steps.length > 0);
    }

    // Final safety net: ensure all IDs are unique regardless of upstream
    // bugs. Any collision is renamed with a numeric suffix.
    const idSeen = new Set();
    parsed = parsed.map((t) => {
      let id = t.id;
      let n = 2;
      while (idSeen.has(id)) id = `${t.id}-${n++}`;
      idSeen.add(id);
      return { ...t, id };
    });

    if (parsed.length === 0) {
      return res.status(400).json({ success: false, error: 'No parsable test cases with steps' });
    }

    // Configure LLM (same shape used elsewhere) so the orchestrator's
    // generateJson calls hit the user's provider.
    const llmRequestConfig = req.body && req.body.llm ? req.body.llm : null;

    const result = flowPreview.startPreview({
      baseDir: previewsDir,
      configId,
      req,
      appUrl,
      credentials: config.locatorUsername && config.locatorPassword
        ? { username: config.locatorUsername, password: config.locatorPassword }
        : null,
      testCases: parsed,
      flowPreviewConfig: (config.flowPreview || {}),
      llmRequestConfig,
    });

    if (!result.ok) return res.status(409).json({ success: false, error: result.error });
    return res.json({
      success: true,
      jobId: result.jobId,
      scope: result.scope.scope,
      relUrl: result.scope.relUrl,
    });
  } catch (err) {
    console.error('[flow-preview:start] error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/preview/:configId/stream — SSE progress
app.get('/api/preview/:configId/stream', (req, res) => {
  const { configId } = req.params;
  const scope = flowPreview.resolveScope(previewsDir, configId, req);

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders && res.flushHeaders();

  const send = (evt) => {
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  };

  const job = flowPreview.getJob(scope.scopeKey);
  if (!job) {
    // No active job — emit a one-shot manifest if it exists on disk.
    const manifest = flowPreview.readManifest(scope.dir);
    if (manifest) send({ type: 'manifest', manifest });
    send({ type: 'status', status: 'idle' });
    return res.end();
  }

  const unsubscribe = flowPreview.subscribe(scope.scopeKey, (evt) => {
    send(evt);
    if (evt.type === 'status' && ['complete', 'error', 'cancelled'].includes(evt.status)) {
      // Send final manifest then close.
      const manifest = flowPreview.readManifest(scope.dir);
      if (manifest) send({ type: 'manifest', manifest });
      try { unsubscribe(); } catch {}
      res.end();
    }
  });

  req.on('close', () => {
    try { unsubscribe(); } catch {}
  });
});

// GET /api/preview/:configId — fetch latest manifest + job state
app.get('/api/preview/:configId', (req, res) => {
  try {
    const { configId } = req.params;
    const scope = flowPreview.resolveScope(previewsDir, configId, req);
    const manifest = flowPreview.readManifest(scope.dir);
    const job = flowPreview.getJob(scope.scopeKey);
    res.json({
      success: true,
      scope: scope.scope,
      relUrl: scope.relUrl,
      job: job ? flowPreview.snapshotJob(job) : null,
      manifest: manifest || null,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/preview/:configId/cancel — cancel an in-flight job
app.post('/api/preview/:configId/cancel', (req, res) => {
  const { configId } = req.params;
  const scope = flowPreview.resolveScope(previewsDir, configId, req);
  const cancelled = flowPreview.cancel(scope.scopeKey);
  res.json({ success: true, cancelled });
});

/**
 * Rewrite a `.feature` file to fix a failing assertion. The frontend calls
 * this after the user reviews a "Suggested Fix" panel (expected vs actual
 * page text) and clicks "Apply Fix". We do a literal first-occurrence
 * replacement so the surrounding Gherkin keywords / formatting stay intact.
 *
 * Safety:
 *   - The target file must live under one of the project's configured
 *     `newTests` paths (resolved against `config.outputDir` / `projectRoot`).
 *   - `oldText` must appear exactly once to avoid clobbering similar lines.
 */
app.post('/api/preview/:configId/fix-feature', express.json(), (req, res) => {
  try {
    const { configId } = req.params;
    const { file, oldText, newText } = req.body || {};
    if (!file || typeof oldText !== 'string' || typeof newText !== 'string') {
      return res.status(400).json({ success: false, error: 'file, oldText, newText are required' });
    }
    const cfgPath = path.join(configsDir, `${configId}.json`);
    if (!fs.existsSync(cfgPath)) {
      return res.status(404).json({ success: false, error: 'Config not found' });
    }
    const config = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const allowed = new Set([
      ...(config.newTests || []),
      ...((config.testCaseFiles || []).map((t) => t && t.path).filter(Boolean)),
    ].map((p) => path.resolve(p)));
    const target = path.resolve(file);
    if (!allowed.has(target)) {
      return res.status(403).json({ success: false, error: 'File is not part of this config' });
    }
    if (!fs.existsSync(target)) {
      return res.status(404).json({ success: false, error: 'Feature file not found on disk' });
    }
    const original = fs.readFileSync(target, 'utf8');
    const occurrences = original.split(oldText).length - 1;
    if (occurrences === 0) {
      return res.status(409).json({ success: false, error: 'Original text not found in file (may have been edited).' });
    }
    if (occurrences > 1) {
      return res.status(409).json({ success: false, error: `Original text appears ${occurrences} times — refusing ambiguous replace.` });
    }
    const updated = original.replace(oldText, newText);
    fs.writeFileSync(target, updated, 'utf8');
    return res.json({ success: true, file: target, replacedLength: oldText.length });
  } catch (e) {
    console.error('[fix-feature] error:', e);
    return res.status(500).json({ success: false, error: e.message || String(e) });
  }
});

// ═══════════════════════════════════════════════════════════════════
// Test Execution — run generated Playwright tests and serve artifacts
// ═══════════════════════════════════════════════════════════════════

/**
 * Resolve the absolute project directory for a given configId. Generated
 * projects live under `config.outputDir` (preferred — written by /api/generate)
 * or `path.resolve(config.outputFolder, config.projectName)` (legacy fallback).
 */
function resolveProjectDirForConfig(configId) {
  const configPath = path.join(configsDir, `${configId}.json`);
  if (!fs.existsSync(configPath)) return { error: `Configuration not found: ${configId}` };
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const projectDir = config.outputDir
    || (config.outputFolder && config.projectName
      ? path.resolve(config.outputFolder, config.projectName)
      : null);
  if (!projectDir || !fs.existsSync(projectDir)) {
    return { error: 'Generated project not found on disk. Run Script Generation first.' };
  }
  return { projectDir, config };
}

// Static mount for execution artifacts (HTML reports, logs, screenshots, traces)
app.use('/api/test-execution/files', express.static(executionsDir, {
  fallthrough: false,
  maxAge: '5m',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.set('Cache-Control', 'no-cache');
    else res.set('Cache-Control', 'public, max-age=300');
  },
}));

// POST /api/test-execution/clone-repo → clone an external Playwright framework repo
// body: { url, branch?, token?, provider? }  → returns { configId }
// Registers the clone as a temporary saved config so it appears in /api/configs
// and is consumable by /api/test-execution/discover and /start.
app.post('/api/test-execution/clone-repo', (req, res) => {
  try {
    const { url, branch, token, provider } = req.body || {};
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, error: 'url is required' });
    }

    let authedUrl = url.trim();
    if (token && /^https?:\/\//i.test(authedUrl)) {
      try {
        const u = new URL(authedUrl);
        if (provider === 'azuredevops') {
          u.username = '';
          u.password = encodeURIComponent(token);
        } else {
          u.username = 'x-access-token';
          u.password = encodeURIComponent(token);
        }
        authedUrl = u.toString();
      } catch {
        // fall through with raw url
      }
    }

    const clonesRoot = path.join(__dirname, '..', 'cloned');
    if (!fs.existsSync(clonesRoot)) fs.mkdirSync(clonesRoot, { recursive: true });
    const cloneId = `repo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const projectDir = path.join(clonesRoot, cloneId);

    const args = ['clone', '--depth', '1'];
    if (branch) args.push('-b', String(branch));
    args.push(authedUrl, projectDir);

    const { spawnSync } = require('child_process');
    const result = spawnSync('git', args, { encoding: 'utf-8' });
    if (result.status !== 0) {
      const stderr = String(result.stderr || result.stdout || 'git clone failed')
        .replace(authedUrl, url)
        .replace(token || '', token ? '****' : '');
      return res.status(400).json({ success: false, error: stderr.trim() });
    }

    let projectName = cloneId;
    try {
      projectName = path.basename(url.replace(/\.git$/, '')) || cloneId;
    } catch { /* ignore */ }

    const configId = cloneId;
    const configPayload = {
      appName: projectName,
      projectName,
      framework: 'playwright',
      language: 'typescript',
      testType: 'e2e',
      locatorStrategy: 'auto',
      testCaseFiles: [],
      outputDir: projectDir,
      source: { kind: 'repository', url, branch: branch || null, provider: provider || null },
      savedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(configsDir, `${configId}.json`),
      JSON.stringify(configPayload, null, 2),
    );

    res.json({ success: true, configId, projectName, projectDir });
  } catch (err) {
    console.error('[test-execution:clone-repo] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────
// POST /api/test-execution/upload-folder → upload a zip OR a set of files
// (with webkitRelativePath preserved) and register it as a config.
// Supported uploads:
//   - Single .zip file in field "file"  → extracted via `unzip` (or `tar` fallback)
//   - Multiple files in field "files[]" → laid out using their relative paths
// Body fields (optional): projectName, framework, language
// Returns: { success, configId, projectName, projectDir }
// ─────────────────────────────────────────────────────────────
const uploadFolderStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const stagingDir = path.join(__dirname, '..', 'uploads', 'folder-staging');
    if (!fs.existsSync(stagingDir)) fs.mkdirSync(stagingDir, { recursive: true });
    cb(null, stagingDir);
  },
  filename: (req, file, cb) => {
    const ts = Date.now();
    const rand = Math.random().toString(36).slice(2, 8);
    const safe = (file.originalname || 'upload').replace(/[^a-z0-9.\-]/gi, '_');
    cb(null, `${ts}-${rand}-${safe}`);
  },
});
const uploadFolderMulter = multer({
  storage: uploadFolderStorage,
  limits: { fileSize: 200 * 1024 * 1024, files: 5000 }, // 200MB / file, up to 5000 files
});

app.post(
  '/api/test-execution/upload-folder',
  uploadFolderMulter.fields([
    { name: 'file', maxCount: 1 },
    { name: 'files', maxCount: 5000 },
  ]),
  (req, res) => {
    const cleanupPaths = [];
    try {
      const zipFile = (req.files && req.files['file'] && req.files['file'][0]) || null;
      const folderFiles = (req.files && req.files['files']) || [];
      if (!zipFile && folderFiles.length === 0) {
        return res.status(400).json({ success: false, error: 'No file or files uploaded' });
      }

      const clonesRoot = path.join(__dirname, '..', 'cloned');
      if (!fs.existsSync(clonesRoot)) fs.mkdirSync(clonesRoot, { recursive: true });
      const uploadId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const projectDir = path.join(clonesRoot, uploadId);
      fs.mkdirSync(projectDir, { recursive: true });

      let projectName = (req.body && typeof req.body.projectName === 'string' && req.body.projectName.trim()) || '';

      if (zipFile) {
        cleanupPaths.push(zipFile.path);
        const ext = path.extname(zipFile.originalname || zipFile.filename || '').toLowerCase();
        if (ext !== '.zip') {
          return res.status(400).json({ success: false, error: 'Only .zip files are supported for archive uploads' });
        }
        const { spawnSync } = require('child_process');
        let extractResult = spawnSync('unzip', ['-q', '-o', zipFile.path, '-d', projectDir], { encoding: 'utf-8' });
        if (extractResult.status !== 0) {
          // Fallback: try `tar -xf` (bsdtar on macOS can extract zips)
          extractResult = spawnSync('tar', ['-xf', zipFile.path, '-C', projectDir], { encoding: 'utf-8' });
        }
        if (extractResult.status !== 0) {
          const stderr = String(extractResult.stderr || extractResult.stdout || 'Failed to extract zip').trim();
          return res.status(400).json({ success: false, error: `Unzip failed: ${stderr}` });
        }
        // If the zip contained a single top-level dir, hoist it as the project root
        const entries = fs.readdirSync(projectDir);
        if (entries.length === 1) {
          const onlyEntry = path.join(projectDir, entries[0]);
          if (fs.statSync(onlyEntry).isDirectory()) {
            if (!projectName) projectName = entries[0];
            // Move children up
            for (const child of fs.readdirSync(onlyEntry)) {
              fs.renameSync(path.join(onlyEntry, child), path.join(projectDir, child));
            }
            fs.rmdirSync(onlyEntry);
          }
        }
        if (!projectName) {
          projectName = path.basename(zipFile.originalname || uploadId, '.zip') || uploadId;
        }
      } else {
        // Folder upload: each file carries a relative path in `originalname` (we set it
        // client-side from `webkitRelativePath`). Some browsers may include only the
        // filename; in that case files land at project root.
        for (const f of folderFiles) {
          cleanupPaths.push(f.path);
          let rel = String(f.originalname || '').replace(/\\/g, '/').replace(/^\/+/, '');
          // Strip any leading directory traversal segments for safety
          rel = rel.split('/').filter((seg) => seg && seg !== '.' && seg !== '..').join('/');
          if (!rel) rel = path.basename(f.path);
          const dest = path.join(projectDir, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(f.path, dest);
        }
        if (!projectName) {
          // Derive from first file's top-level dir if any
          const first = folderFiles[0];
          const rel = String((first && first.originalname) || '').replace(/\\/g, '/');
          const top = rel.split('/')[0];
          projectName = (top && top !== rel) ? top : uploadId;
        }
      }

      const configId = uploadId;
      const configPayload = {
        appName: projectName,
        projectName,
        framework: (req.body && req.body.framework) || 'playwright',
        language: (req.body && req.body.language) || 'typescript',
        testType: 'e2e',
        locatorStrategy: 'auto',
        testCaseFiles: [],
        outputDir: projectDir,
        source: { kind: 'upload', original: zipFile ? zipFile.originalname : 'folder' },
        savedAt: new Date().toISOString(),
      };
      fs.writeFileSync(
        path.join(configsDir, `${configId}.json`),
        JSON.stringify(configPayload, null, 2),
      );

      // Best-effort cleanup of staging files
      for (const p of cleanupPaths) {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }

      res.json({ success: true, configId, projectName, projectDir });
    } catch (err) {
      console.error('[test-execution:upload-folder] Error:', err.message);
      for (const p of cleanupPaths) {
        try { fs.unlinkSync(p); } catch { /* ignore */ }
      }
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/test-execution/discover/:configId → list runnable tests
app.post('/api/test-execution/discover/:configId', (req, res) => {
  try {
    const { configId } = req.params;
    const resolved = resolveProjectDirForConfig(configId);
    if (resolved.error) return res.status(404).json({ success: false, error: resolved.error });
    const { tests } = testExecutor.discoverTests(resolved.projectDir);
    res.json({ success: true, projectDir: resolved.projectDir, tests });
  } catch (err) {
    console.error('[test-execution:discover] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/test-execution/run/:configId → kick off a Playwright run (returns executionId)
app.post('/api/test-execution/run/:configId', (req, res) => {
  try {
    const { configId } = req.params;
    const { selectedFiles, options, appUrl: appUrlOverride } = req.body || {};
    console.log('[test-execution:run] hit', { configId, selectedFiles, options });
    const resolved = resolveProjectDirForConfig(configId);
    if (resolved.error) return res.status(404).json({ success: false, error: resolved.error });

    const cfg = resolved.config || {};
    const credentials = cfg.locatorUsername && cfg.locatorPassword
      ? { username: cfg.locatorUsername, password: cfg.locatorPassword }
      : null;
    const appUrl = appUrlOverride || cfg.locatorAppUrl || cfg.appUrl || null;

    const result = testExecutor.startExecution({
      baseDir: executionsDir,
      configId,
      req,
      projectDir: resolved.projectDir,
      selectedFiles: Array.isArray(selectedFiles) ? selectedFiles : [],
      options: options || {},
      appUrl,
      credentials,
    });
    res.json({ success: true, executionId: result.executionId, scope: result.scope.scope, relUrl: result.scope.relUrl });
  } catch (err) {
    console.error('[test-execution:run] Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/test-execution/stream/:configId/:executionId → SSE
app.get('/api/test-execution/stream/:configId/:executionId', (req, res) => {
  const { configId, executionId } = req.params;
  const scope = testExecutor.resolveScope(executionsDir, configId, req);

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders && res.flushHeaders();

  const send = (evt) => res.write(`data: ${JSON.stringify(evt)}\n\n`);

  const job = testExecutor.getJob(scope.scopeKey, executionId);
  if (!job) {
    // No active job — return latest persisted state if any.
    const run = testExecutor.getExecution(executionsDir, configId, executionId, req);
    if (run && run.summary) send({ type: 'status', status: run.meta && run.meta.status, summary: run.summary });
    else send({ type: 'status', status: 'idle' });
    return res.end();
  }

  // Replay current snapshot so late subscribers see latest counters.
  send({ type: 'status', total: job.testsTotal, done: job.testsDone, passed: job.passed, failed: job.failed, skipped: job.skipped });

  const unsubscribe = testExecutor.subscribe(scope.scopeKey, executionId, (evt) => {
    send(evt);
    if (evt.type === 'status' && ['complete', 'error', 'cancelled'].includes(evt.status)) {
      try { unsubscribe(); } catch {}
      res.end();
    }
  });

  req.on('close', () => { try { unsubscribe(); } catch {} });
});

// GET /api/test-execution/history/:configId → list past runs (up to 20)
// NOTE: Must be registered BEFORE the generic /:configId/:executionId route
// below, otherwise Express matches "history" as a configId.
app.get('/api/test-execution/history/:configId', (req, res) => {
  try {
    const { configId } = req.params;
    const hist = testExecutor.listExecutions(executionsDir, configId, req);
    res.json({ success: true, ...hist });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/test-execution/:configId/:executionId → run details
app.get('/api/test-execution/:configId/:executionId', (req, res) => {
  try {
    const { configId, executionId } = req.params;
    const run = testExecutor.getExecution(executionsDir, configId, executionId, req);
    if (!run) return res.status(404).json({ success: false, error: 'Execution not found' });
    res.json({
      success: true,
      executionId: run.executionId,
      relUrl: run.relUrl,
      meta: run.meta,
      summary: run.summary,
      reportUrl: `${run.relUrl}/report/index.html`,
      logUrl: `${run.relUrl}/execution.log`,
      summaryUrl: `${run.relUrl}/summary.json`,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/test-execution/cancel/:configId/:executionId
app.post('/api/test-execution/cancel/:configId/:executionId', (req, res) => {
  try {
    const { configId, executionId } = req.params;
    const scope = testExecutor.resolveScope(executionsDir, configId, req);
    const ok = testExecutor.cancel(scope.scopeKey, executionId);
    res.json({ success: true, cancelled: ok });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/test-execution/artifact/:configId/:executionId/:kind → raw text content
// kind ∈ "log" | "summary" | "report"
app.get('/api/test-execution/artifact/:configId/:executionId/:kind', (req, res) => {
  try {
    const { configId, executionId, kind } = req.params;
    const run = testExecutor.getExecution(executionsDir, configId, executionId, req);
    if (!run) return res.status(404).json({ success: false, error: 'Execution not found' });
    let filePath;
    let contentType = 'text/plain';
    if (kind === 'log') filePath = run.logPath;
    else if (kind === 'summary') { filePath = run.summaryPath; contentType = 'application/json'; }
    else if (kind === 'report') { filePath = run.reportPath; contentType = 'text/html'; }
    else return res.status(400).json({ success: false, error: 'Unknown artifact kind' });

    if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, error: `Artifact not found: ${kind}` });
    res.set('Content-Type', contentType);
    res.send(fs.readFileSync(filePath));
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ── Catch-all: serve index.html for SPA ────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ── Start ───────────────────────────────────────────────────
const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  █████╗ ██╗   ██╗████████╗ ██████╗     ██████╗ ██╗      █████╗ ██╗   ██╗');
  console.log(' ██╔══██╗██║   ██║╚══██╔══╝██╔═══██╗    ██╔══██╗██║     ██╔══██╗╚██╗ ██╔╝');
  console.log(' ███████║██║   ██║   ██║   ██║   ██║ █║ ██████╔╝██║     ███████║ ╚████╔╝ ');
  console.log(' ██╔══██║██║   ██║   ██║   ██║   ██║    ██╔═══╝ ██║     ██╔══██║  ╚██╔╝  ');
  console.log(' ██║  ██║╚██████╔╝   ██║   ╚██████╔╝    ██║     ███████╗██║  ██║   ██║   ');
  console.log(' ╚═╝  ╚═╝ ╚═════╝    ╚═╝    ╚═════╝     ╚═╝     ╚══════╝╚═╝  ╚═╝   ╚═╝   ');
  console.log('');
  console.log(' ██████╗ ██╗██╗      ██████╗ ████████╗');
  console.log(' ██╔══██╗██║██║     ██╔═══██╗╚══██╔══╝');
  console.log(' ██████╔╝██║██║     ██║   ██║   ██║   ');
  console.log(' ██╔═══╝ ██║██║     ██║   ██║   ██║   ');
  console.log(' ██║     ██║███████╗╚██████╔╝   ██║   ');
  console.log(' ╚═╝     ╚═╝╚══════╝ ╚═════╝    ╚═╝   ');
  console.log('');
  console.log(`  🚀  Auto-PlayPilot running at http://${HOST}:${PORT}`);
  console.log(`  📡  API ready at http://${HOST}:${PORT}/api`);
  console.log(`  🌍  Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log('');
});

// Long-running generation pipelines (DSL parse → MCP locator capture per
// page → LLM page-object/spec/verify per file) routinely run beyond Node's
// default 5-minute requestTimeout. Disable per-request timeouts here so the
// upstream caller never sees a mid-run socket close ("fetch failed") and
// keep alive timeouts well above any reasonable LLM call.
server.requestTimeout = 0;          // never time out an individual request
server.headersTimeout = 0;          // disable the headers-received timer
server.keepAliveTimeout = 30 * 60 * 1000; // 30 min between keep-alive packets

// ── Helpers ─────────────────────────────────────────────────
function slugify(v) {
  return (v || '').trim().toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}
