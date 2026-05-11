/**
 * Accessibility Intelligence — Standalone Server
 * API endpoints for WCAG compliance auditing using Playwright + axe-core
 * Now with AI-powered remediation, summaries, and code fixes
 * 
 * Port: 8005
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '.env'), override: true });

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { runAccessibilityAudit } = require('./audit-engine');
const { retrieveKnowledgeContext } = require('./knowledge_client');

// Polished HTML report generator
const { generateHtmlReport } = require('./generate-report');

// AI-powered features
let aiRemediation;
let llm;
try {
  aiRemediation = require('./ai-remediation');
  llm = require('./llm');
  console.log('[server] AI remediation module loaded');
} catch (e) {
  console.log('[server] AI remediation module not available:', e.message);
  aiRemediation = null;
  llm = null;
}

const app = express();
const PORT = process.env.PORT || 8005;
const HOST = process.env.HOST || '0.0.0.0';

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// ── Storage Directories ─────────────────────────────────────────────────────
const PROJECTS_DIR = path.join(__dirname, 'projects');
const REPORTS_DIR = path.join(__dirname, 'reports');

if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });

// ── Helpers ─────────────────────────────────────────────────────────────────

function generateProjectId(projectName) {
  const slug = projectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${slug}-${timestamp}`;
}

function getAxeTags(wcagLevel, includeBestPractices) {
  const tags = [];
  switch (wcagLevel) {
    case 'wcag2a':
      tags.push('wcag2a', 'wcag21a');
      break;
    case 'wcag2aa':
      tags.push('wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa');
      break;
    case 'wcag2aaa':
      tags.push('wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa');
      break;
  }
  if (includeBestPractices) {
    tags.push('best-practice');
  }
  return tags;
}

function getPourCategory(wcagTags) {
  if (!wcagTags || wcagTags.length === 0) return 'robust';
  
  for (const tag of wcagTags) {
    const match = tag.match(/wcag(\d)/);
    if (match) {
      const principle = parseInt(match[1]);
      if (principle === 1) return 'perceivable';
      if (principle === 2) return 'operable';
      if (principle === 3) return 'understandable';
      if (principle === 4) return 'robust';
    }
  }
  return 'robust';
}

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── API: Health Check ───────────────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  const aiStatus = llm && llm.isConfigured() ? llm.getProviderInfo() : null;
  
  const result = { 
    status: 'ok', 
    service: 'accessibility-intelligence',
    version: '1.2.0',
    features: {
      wcagAudit: true,
      smartLogin: true,
      aiRemediation: !!aiStatus,
      aiSummary: !!aiStatus,
      aiCodeFixes: !!aiStatus,
    },
    ai: aiStatus ? {
      enabled: true,
      provider: aiStatus.provider,
      model: aiStatus.model,
    } : {
      enabled: false,
      message: 'Configure LLM via Integrations page or set GOOGLE_API_KEY / AZURE_OPENAI_API_KEY in agents/.env'
    },
    supportedProviders: ['google', 'gemini', 'azure_foundry', 'azure-foundry', 'openai', 'ollama', 'lmstudio'],
    timestamp: new Date().toISOString() 
  };
  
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
    const { project_id, agent_source = 'accessibility', items, skip_duplicates = true, integration } = req.body;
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

// ── API: Run Accessibility Audit ────────────────────────────────────────────
app.post('/api/accessibility/audit', async (req, res) => {
  const startTime = Date.now();
  const auditId = uuidv4();
  
  try {
    const {
      websiteUrl,
      projectName,
      wcagLevel = 'wcag2aa',
      scanMode = 'single',
      includeBestPractices = true,
      pagePaths = [],
      crawlDepth = 2,
      useAICrawl = false,
      auth = { type: 'none' },
      customHeaders = {},
      waitTime = 1500,
      viewportWidth = 1280,
      viewportHeight = 720,
      // LLM configuration from frontend (Integrations page)
      llm_provider,
      llm_api_key,
      llm_model,
      llm_endpoint,
      llm_temperature,
      // Knowledge Base
      kb_project_ids,
    } = req.body;

    // Configure LLM from frontend settings if provided
    if (llm && llm_provider && llm_api_key) {
      llm.configure({
        provider: llm_provider,
        apiKey: llm_api_key,
        model: llm_model,
        endpoint: llm_endpoint,
        temperature: llm_temperature,
      });
      console.log(`[accessibility] LLM configured from frontend: ${llm_provider} / ${llm_model}`);
    }

    // Fetch Knowledge Base context if project IDs provided
    if (llm && kb_project_ids && kb_project_ids.length > 0) {
      try {
        const kbQuery = `WCAG accessibility audit for ${projectName || websiteUrl}`;
        const kbCtx = await retrieveKnowledgeContext(kbQuery, kb_project_ids);
        if (kbCtx) {
          llm.setKBContext(kbCtx);
          console.log(`[accessibility] KB context loaded (${kbCtx.length} chars) from ${kb_project_ids.length} projects`);
        }
      } catch (err) {
        console.warn('[accessibility] KB context fetch failed:', err.message);
      }
    } else if (llm) {
      llm.clearKBContext();
    }

    // Validate required fields
    if (!websiteUrl || !projectName) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: websiteUrl, projectName',
      });
    }

    // Validate URL
    let baseUrl;
    try {
      baseUrl = new URL(websiteUrl);
    } catch {
      return res.status(400).json({
        success: false,
        error: 'Invalid websiteUrl',
      });
    }

    console.log(`[accessibility] Starting audit for ${websiteUrl} (${projectName})`);
    console.log(`[Accessibility] Received config - llm_provider: ${llm_provider || 'env'}, llm_model: ${llm_model || 'env'}, wcag_level: ${wcagLevel}, scan_mode: ${scanMode}`);
    console.log(`[accessibility] WCAG Level: ${wcagLevel}, Mode: ${scanMode}, Crawl Depth: ${crawlDepth}`);
    console.log(`[accessibility] useAICrawl received: ${useAICrawl} (type: ${typeof useAICrawl})`);
    console.log(`[accessibility] Full req.body keys:`, Object.keys(req.body));

    // Prepare audit configuration
    const axeTags = getAxeTags(wcagLevel, includeBestPractices);
    const projectId = generateProjectId(projectName);
    const projectDir = path.join(PROJECTS_DIR, projectId);
    const reportDir = path.join(REPORTS_DIR, projectId);

    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(reportDir, { recursive: true });

    // Run the audit
    const auditResult = await runAccessibilityAudit({
      baseUrl: websiteUrl,
      axeTags,
      scanMode,
      pagePaths,
      crawlDepth,
      useAICrawl,
      auth,
      customHeaders,
      waitTime,
      viewport: { width: viewportWidth, height: viewportHeight },
      outputDir: reportDir,
    });

    // Process results and calculate summary
    const pages = auditResult.pages.map(page => ({
      url: page.url,
      path: new URL(page.url).pathname,
      title: page.title,
      violations: page.violations.map(v => ({
        id: v.id,
        impact: v.impact || 'moderate',
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        wcagTags: v.wcagTags || [],
        wcagCriteria: (v.wcagTags || []).find(t => t.match(/wcag\d+/)) || '',
        pourCategory: getPourCategory(v.wcagTags),
        nodeCount: v.nodeCount || 0,
        nodes: (v.nodeDetails || []).map(n => ({
          html: n.html,
          target: n.target,
          failureSummary: n.failureSummary,
        })),
        remediation: v.help || '',
      })),
      passCount: page.passes || 0,
      incompleteCount: page.incomplete || 0,
      inapplicableCount: page.inapplicable || 0,
      auditedAt: new Date().toISOString(),
      error: page.error || null,
    }));

    // Calculate summary statistics
    const totalViolations = pages.reduce((sum, p) => sum + p.violations.length, 0);
    const totalPasses = pages.reduce((sum, p) => sum + p.passCount, 0);
    const uniqueViolationIds = new Set(pages.flatMap(p => p.violations.map(v => v.id)));

    const severityCounts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    const pourCounts = { perceivable: 0, operable: 0, understandable: 0, robust: 0 };
    const issueCounter = {};

    pages.forEach(page => {
      page.violations.forEach(v => {
        severityCounts[v.impact] = (severityCounts[v.impact] || 0) + 1;
        pourCounts[v.pourCategory] = (pourCounts[v.pourCategory] || 0) + 1;
        
        if (!issueCounter[v.id]) {
          issueCounter[v.id] = { id: v.id, description: v.help, count: 0, severity: v.impact };
        }
        issueCounter[v.id].count++;
      });
    });

    const topIssues = Object.values(issueCounter)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const passRate = totalPasses > 0 
      ? Math.round((totalPasses / (totalPasses + totalViolations)) * 100) 
      : (totalViolations === 0 ? 100 : 0);

    // Build the report
    const report = {
      id: auditId,
      projectId,  // Add projectId for file downloads
      projectName,
      websiteUrl,
      wcagLevel,
      scanMode,
      startedAt: new Date(startTime).toISOString(),
      completedAt: new Date().toISOString(),
      duration: Date.now() - startTime,
      summary: {
        totalPages: pages.length,
        totalViolations,
        uniqueViolations: uniqueViolationIds.size,
        totalPasses,
        passRate,
        severityCounts,
        pourCounts,
        topIssues,
      },
      pages,
      exportPaths: {
        html: path.join(reportDir, 'report.html'),
        json: path.join(reportDir, 'report.json'),
        markdown: path.join(reportDir, 'report.md'),
      },
    };

    // Save project metadata
    const projectMeta = {
      id: projectId,
      auditId,
      name: projectName,
      websiteUrl,
      wcagLevel,
      createdAt: new Date().toISOString(),
      lastAuditAt: new Date().toISOString(),
      totalViolations,
      passRate,
      reportPath: reportDir,
    };
    fs.writeFileSync(path.join(projectDir, 'project.json'), JSON.stringify(projectMeta, null, 2));

    // Save report files
    fs.writeFileSync(path.join(reportDir, 'report.json'), JSON.stringify(report, null, 2));
    generateHtmlReport(report, path.join(reportDir, 'report.html'));
    generateMarkdownReport(report, path.join(reportDir, 'report.md'));

    console.log(`[accessibility] Audit complete. ${totalViolations} violations found across ${pages.length} pages.`);

    res.json(report);

  } catch (err) {
    console.error('[accessibility] Audit error:', err.message);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
});

// ── API: Get Audit Status ───────────────────────────────────────────────────
app.get('/api/accessibility/audit/:id/status', (req, res) => {
  res.json({
    phase: 'complete',
    currentPage: 0,
    totalPages: 0,
    message: 'Audit complete',
  });
});

// ── API: Get Report ─────────────────────────────────────────────────────────
app.get('/api/accessibility/reports/:id', (req, res) => {
  const reportPath = path.join(REPORTS_DIR, req.params.id, 'report.json');
  
  if (!fs.existsSync(reportPath)) {
    return res.status(404).json({ error: 'Report not found' });
  }

  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  res.json(report);
});

// ── API: Download Report ────────────────────────────────────────────────────
app.get('/api/accessibility/reports/:id/download', (req, res) => {
  const format = req.query.format || 'json';
  const ext = format === 'markdown' ? 'md' : format;
  const fileName = `report.${ext}`;
  const filePath = path.join(REPORTS_DIR, req.params.id, fileName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Report file not found' });
  }

  const contentTypes = {
    html: 'text/html',
    json: 'application/json',
    md: 'text/markdown',
  };

  res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}-${fileName}"`);
  res.sendFile(filePath);
});

// ── API: List Projects ──────────────────────────────────────────────────────
app.get('/api/accessibility/projects', (req, res) => {
  try {
    const projects = [];
    
    if (fs.existsSync(PROJECTS_DIR)) {
      const dirs = fs.readdirSync(PROJECTS_DIR);
      
      for (const dir of dirs) {
        const metaPath = path.join(PROJECTS_DIR, dir, 'project.json');
        if (fs.existsSync(metaPath)) {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          projects.push(meta);
        }
      }
    }

    projects.sort((a, b) => new Date(b.lastAuditAt) - new Date(a.lastAuditAt));
    
    res.json(projects);
  } catch (err) {
    console.error('[accessibility] Error listing projects:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Get Project ────────────────────────────────────────────────────────
app.get('/api/accessibility/projects/:id', (req, res) => {
  const projectDir = path.join(PROJECTS_DIR, req.params.id);
  const metaPath = path.join(projectDir, 'project.json');

  if (!fs.existsSync(metaPath)) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  
  const reportPath = path.join(meta.reportPath, 'report.json');
  if (fs.existsSync(reportPath)) {
    meta.audits = [JSON.parse(fs.readFileSync(reportPath, 'utf8'))];
  } else {
    meta.audits = [];
  }

  res.json(meta);
});

// ── API: Delete Project ─────────────────────────────────────────────────────
app.delete('/api/accessibility/projects/:id', (req, res) => {
  const projectDir = path.join(PROJECTS_DIR, req.params.id);
  const reportDir = path.join(REPORTS_DIR, req.params.id);

  try {
    if (fs.existsSync(projectDir)) {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
    if (fs.existsSync(reportDir)) {
      fs.rmSync(reportDir, { recursive: true, force: true });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[accessibility] Error deleting project:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// AI-POWERED FEATURES
// ═══════════════════════════════════════════════════════════════════════════════

// ── API: Generate AI Executive Summary ──────────────────────────────────────
app.post('/api/accessibility/ai/summary', async (req, res) => {
  if (!aiRemediation) {
    return res.status(501).json({ 
      error: 'AI features not available. Configure LLM in agents/.env' 
    });
  }

  try {
    const { report } = req.body;
    if (!report) {
      return res.status(400).json({ error: 'Report data required' });
    }

    console.log('[AI] Generating executive summary...');
    const summary = await aiRemediation.generateExecutiveSummary(report);
    
    res.json({ success: true, summary });
  } catch (err) {
    console.error('[AI] Summary error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Generate AI Remediation for Violation ──────────────────────────────
app.post('/api/accessibility/ai/remediation', async (req, res) => {
  if (!aiRemediation) {
    return res.status(501).json({ 
      error: 'AI features not available. Configure LLM in agents/.env' 
    });
  }

  try {
    const { violation } = req.body;
    if (!violation) {
      return res.status(400).json({ error: 'Violation data required' });
    }

    console.log('[AI] Generating remediation for:', violation.id);
    const remediation = await aiRemediation.generateRemediation(violation);
    
    res.json({ success: true, remediation });
  } catch (err) {
    console.error('[AI] Remediation error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Generate AI Remediation for Multiple Violations ────────────────────
app.post('/api/accessibility/ai/remediation/batch', async (req, res) => {
  if (!aiRemediation) {
    return res.status(501).json({ 
      error: 'AI features not available. Configure LLM in agents/.env' 
    });
  }

  try {
    const { violations } = req.body;
    if (!violations || !Array.isArray(violations)) {
      return res.status(400).json({ error: 'Violations array required' });
    }

    console.log(`[AI] Generating batch remediation for ${violations.length} violations...`);
    const remediations = await aiRemediation.generateBatchRemediation(violations);
    
    res.json({ success: true, remediations });
  } catch (err) {
    console.error('[AI] Batch remediation error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Generate AI Code Fixes ─────────────────────────────────────────────
app.post('/api/accessibility/ai/code-fix', async (req, res) => {
  if (!aiRemediation) {
    return res.status(501).json({ 
      error: 'AI features not available. Configure LLM in agents/.env' 
    });
  }

  try {
    const { violation } = req.body;
    if (!violation) {
      return res.status(400).json({ error: 'Violation data required' });
    }

    console.log('[AI] Generating code fix for:', violation.id);
    const fixes = await aiRemediation.generateCodeFixes(violation);
    
    res.json({ success: true, fixes });
  } catch (err) {
    console.error('[AI] Code fix error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Generate AI Code Fixes for Multiple Violations ─────────────────────
app.post('/api/accessibility/ai/code-fix/batch', async (req, res) => {
  if (!aiRemediation) {
    return res.status(501).json({ 
      error: 'AI features not available. Configure LLM in agents/.env' 
    });
  }

  try {
    const { violations } = req.body;
    if (!violations || !Array.isArray(violations)) {
      return res.status(400).json({ error: 'Violations array required' });
    }

    console.log(`[AI] Generating batch code fixes for ${violations.length} violations...`);
    const fixes = await aiRemediation.generateBatchCodeFixes(violations);
    
    res.json({ success: true, fixes });
  } catch (err) {
    console.error('[AI] Batch code fix error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── API: Check AI Status ────────────────────────────────────────────────────
app.get('/api/accessibility/ai/status', (req, res) => {
  if (!llm || !aiRemediation) {
    return res.json({
      enabled: false,
      message: 'AI modules not loaded',
    });
  }

  const configured = llm.isConfigured();
  const providerInfo = configured ? llm.getProviderInfo() : null;

  res.json({
    enabled: configured,
    provider: providerInfo?.provider || null,
    model: providerInfo?.model || null,
    features: {
      smartLoginDetection: configured,
      executiveSummary: configured,
      remediation: configured,
      codeFixes: configured,
    },
  });
});

// ── Report Generation ───────────────────────────────────────────────────────

// generateHtmlReport is imported from ./generate-report.js

function generateMarkdownReport(report, outputPath) {
  const md = `# Accessibility Audit Report

## Project: ${report.projectName}

- **Website:** ${report.websiteUrl}
- **WCAG Level:** ${report.wcagLevel.toUpperCase()}
- **Completed:** ${new Date(report.completedAt).toLocaleString()}
- **Duration:** ${(report.duration / 1000).toFixed(1)}s

---

## Summary

| Metric | Value |
|--------|-------|
| Pages Audited | ${report.summary.totalPages} |
| Total Issues | ${report.summary.totalViolations} |
| Unique Issues | ${report.summary.uniqueViolations} |
| Pass Rate | ${report.summary.passRate}% |

### By Severity

- **Critical:** ${report.summary.severityCounts.critical}
- **Serious:** ${report.summary.severityCounts.serious}
- **Moderate:** ${report.summary.severityCounts.moderate}
- **Minor:** ${report.summary.severityCounts.minor}

### By POUR Category

- **Perceivable:** ${report.summary.pourCounts.perceivable}
- **Operable:** ${report.summary.pourCounts.operable}
- **Understandable:** ${report.summary.pourCounts.understandable}
- **Robust:** ${report.summary.pourCounts.robust}

---

## Page Results

${report.pages.map(page => `
### ${page.title || page.path}

**URL:** ${page.url}  
**Issues:** ${page.violations.length} | **Passed:** ${page.passCount}

${page.violations.length === 0 ? '✅ No accessibility issues found!\n' : ''}
${page.violations.map(v => `
#### [${v.impact.toUpperCase()}] ${v.help}

${v.description}

**WCAG:** ${v.wcagTags.join(', ') || 'N/A'}  
**POUR:** ${v.pourCategory}  
**Elements affected:** ${v.nodeCount}

${v.nodes.slice(0, 2).map(n => `\`\`\`html\n${n.html}\n\`\`\``).join('\n')}

[Learn more](${v.helpUrl})

---
`).join('')}
`).join('')}

---

*Generated by Accessibility Intelligence — ZenseAI.QI*
`;

  fs.writeFileSync(outputPath, md);
}

// ── Start Server ────────────────────────────────────────────────────────────
app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ╔═══════════════════════════════════════════════════════════╗');
  console.log('  ║     ACCESSIBILITY INTELLIGENCE                            ║');
  console.log('  ║     WCAG Compliance Auditing Service                      ║');
  console.log('  ╚═══════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`  🔍  Server running at http://${HOST}:${PORT}`);
  console.log(`  📡  API ready at http://${HOST}:${PORT}/api`);
  console.log(`  🌍  Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log('');
});
