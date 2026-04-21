/**
 * Accessibility Intelligence — Backend Router
 * API endpoints for WCAG compliance auditing using Playwright + axe-core
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { runAccessibilityAudit } = require('./accessibility-audit');

const router = express.Router();

// ── Storage Directories ─────────────────────────────────────
const PROJECTS_DIR = path.join(__dirname, '..', 'accessibility-projects');
const REPORTS_DIR = path.join(__dirname, '..', 'accessibility-reports');

// Ensure directories exist
if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
if (!fs.existsSync(REPORTS_DIR)) fs.mkdirSync(REPORTS_DIR, { recursive: true });

/**
 * Helper: Generate unique project ID
 */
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

/**
 * Helper: Map WCAG level to axe-core tags
 */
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

/**
 * Helper: Map axe rule ID to POUR category
 */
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

/**
 * API: Run accessibility audit
 * POST /api/accessibility/audit
 */
router.post('/audit', async (req, res) => {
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
      auth = { type: 'none' },
      customHeaders = {},
      waitTime = 1500,
      viewportWidth = 1280,
      viewportHeight = 720,
    } = req.body;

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
    console.log(`[accessibility] WCAG Level: ${wcagLevel}, Mode: ${scanMode}`);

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

/**
 * API: Get audit status (for polling)
 * GET /api/accessibility/audit/:id/status
 */
router.get('/audit/:id/status', (req, res) => {
  // For now, audits are synchronous. This endpoint can be extended for async support.
  res.json({
    phase: 'complete',
    currentPage: 0,
    totalPages: 0,
    message: 'Audit complete',
  });
});

/**
 * API: Get report by ID
 * GET /api/accessibility/reports/:id
 */
router.get('/reports/:id', (req, res) => {
  const reportPath = path.join(REPORTS_DIR, req.params.id, 'report.json');
  
  if (!fs.existsSync(reportPath)) {
    return res.status(404).json({ error: 'Report not found' });
  }

  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  res.json(report);
});

/**
 * API: Download report in specified format
 * GET /api/accessibility/reports/:id/download?format=html|json|markdown
 */
router.get('/reports/:id/download', (req, res) => {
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

/**
 * API: List all projects
 * GET /api/accessibility/projects
 */
router.get('/projects', (req, res) => {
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

    // Sort by most recent
    projects.sort((a, b) => new Date(b.lastAuditAt) - new Date(a.lastAuditAt));
    
    res.json(projects);
  } catch (err) {
    console.error('[accessibility] Error listing projects:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * API: Get project details
 * GET /api/accessibility/projects/:id
 */
router.get('/projects/:id', (req, res) => {
  const projectDir = path.join(PROJECTS_DIR, req.params.id);
  const metaPath = path.join(projectDir, 'project.json');

  if (!fs.existsSync(metaPath)) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  
  // Load associated report
  const reportPath = path.join(meta.reportPath, 'report.json');
  if (fs.existsSync(reportPath)) {
    meta.audits = [JSON.parse(fs.readFileSync(reportPath, 'utf8'))];
  } else {
    meta.audits = [];
  }

  res.json(meta);
});

/**
 * API: Delete project
 * DELETE /api/accessibility/projects/:id
 */
router.delete('/projects/:id', (req, res) => {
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

/**
 * API: Re-run audit for existing project
 * POST /api/accessibility/projects/:id/rerun
 */
router.post('/projects/:id/rerun', async (req, res) => {
  const metaPath = path.join(PROJECTS_DIR, req.params.id, 'project.json');

  if (!fs.existsSync(metaPath)) {
    return res.status(404).json({ error: 'Project not found' });
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

  // Trigger a new audit with the same configuration
  req.body = {
    websiteUrl: meta.websiteUrl,
    projectName: meta.name,
    wcagLevel: meta.wcagLevel,
    ...req.body,
  };

  // Forward to the main audit endpoint
  return router.handle(req, res);
});

// ── Report Generation Helpers ───────────────────────────────

function generateHtmlReport(report, outputPath) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Accessibility Audit Report - ${report.projectName}</title>
  <style>
    :root { --critical: #d32f2f; --serious: #f57c00; --moderate: #fbc02d; --minor: #388e3c; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; padding: 2rem; max-width: 1200px; margin: 0 auto; }
    h1 { color: #ea580c; margin-bottom: 0.5rem; }
    h2 { margin-top: 2rem; margin-bottom: 1rem; border-bottom: 2px solid #ea580c; padding-bottom: 0.5rem; }
    .meta { color: #666; margin-bottom: 2rem; }
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
    .stat { background: #f5f5f5; padding: 1rem; border-radius: 8px; text-align: center; }
    .stat .number { font-size: 2rem; font-weight: bold; color: #ea580c; }
    .stat .label { color: #666; font-size: 0.85rem; }
    .severity { display: inline-block; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: bold; color: white; }
    .severity.critical { background: var(--critical); }
    .severity.serious { background: var(--serious); }
    .severity.moderate { background: var(--moderate); color: #333; }
    .severity.minor { background: var(--minor); }
    .page { background: #fff; border: 1px solid #ddd; border-radius: 8px; margin-bottom: 1rem; }
    .page-header { padding: 1rem; border-bottom: 1px solid #ddd; background: #fafafa; cursor: pointer; }
    .page-header h3 { margin: 0; }
    .page-body { padding: 1rem; }
    .violation { border-left: 4px solid #ea580c; padding: 1rem; margin-bottom: 1rem; background: #fff8f0; }
    .violation h4 { margin-bottom: 0.5rem; }
    .violation code { background: #f0f0f0; padding: 0.5rem; display: block; margin-top: 0.5rem; overflow-x: auto; font-size: 0.85rem; }
  </style>
</head>
<body>
  <h1>🔍 Accessibility Audit Report</h1>
  <div class="meta">
    <p><strong>Project:</strong> ${report.projectName}</p>
    <p><strong>Website:</strong> <a href="${report.websiteUrl}" target="_blank">${report.websiteUrl}</a></p>
    <p><strong>WCAG Level:</strong> ${report.wcagLevel.toUpperCase()}</p>
    <p><strong>Completed:</strong> ${new Date(report.completedAt).toLocaleString()}</p>
    <p><strong>Duration:</strong> ${(report.duration / 1000).toFixed(1)}s</p>
  </div>
  
  <h2>📊 Summary</h2>
  <div class="summary">
    <div class="stat"><div class="number">${report.summary.totalPages}</div><div class="label">Pages Audited</div></div>
    <div class="stat"><div class="number">${report.summary.totalViolations}</div><div class="label">Total Issues</div></div>
    <div class="stat"><div class="number">${report.summary.uniqueViolations}</div><div class="label">Unique Issues</div></div>
    <div class="stat"><div class="number">${report.summary.passRate}%</div><div class="label">Pass Rate</div></div>
  </div>
  
  <h3>By Severity</h3>
  <p>
    <span class="severity critical">Critical: ${report.summary.severityCounts.critical}</span>
    <span class="severity serious">Serious: ${report.summary.severityCounts.serious}</span>
    <span class="severity moderate">Moderate: ${report.summary.severityCounts.moderate}</span>
    <span class="severity minor">Minor: ${report.summary.severityCounts.minor}</span>
  </p>
  
  <h2>📄 Page Results</h2>
  ${report.pages.map(page => `
    <div class="page">
      <div class="page-header">
        <h3>${page.title || page.path}</h3>
        <p>${page.path} — ${page.violations.length} issues, ${page.passCount} passed</p>
      </div>
      <div class="page-body">
        ${page.violations.length === 0 ? '<p style="color: green;">✓ No accessibility issues found!</p>' : ''}
        ${page.violations.map(v => `
          <div class="violation">
            <h4><span class="severity ${v.impact}">${v.impact}</span> ${v.help}</h4>
            <p>${v.description}</p>
            ${v.nodes.slice(0, 2).map(n => `<code>${escapeHtml(n.html)}</code>`).join('')}
            <p><a href="${v.helpUrl}" target="_blank">Learn more →</a></p>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('')}
  
  <footer style="margin-top: 2rem; text-align: center; color: #666; font-size: 0.85rem;">
    Generated by Accessibility Intelligence — ZenseAI.QI
  </footer>
</body>
</html>`;

  fs.writeFileSync(outputPath, html);
}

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

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = router;
