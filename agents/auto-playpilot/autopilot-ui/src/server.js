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
const { saveProjectConfig, generateProject } = require('./generator');
// Accessibility routes moved to standalone service at port 8005

const app  = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || 'localhost';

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
    const projectPath = path.resolve(config.outputFolder, config.projectName);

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

// ── Catch-all: serve index.html for SPA ────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ── Start ───────────────────────────────────────────────────
app.listen(PORT, HOST, () => {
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

// ── Helpers ─────────────────────────────────────────────────
function slugify(v) {
  return (v || '').trim().toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}
