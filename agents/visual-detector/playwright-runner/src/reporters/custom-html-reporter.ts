import type { Reporter, TestCase, TestResult, Suite, FullResult } from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';

interface AttributeComparison {
  element: string;
  field: string;
  expected: string | number | null;
  actual: string | number | null;
  status: 'pass' | 'fail';
}

interface TestReport {
  title: string;
  fullTitle: string;
  status: 'passed' | 'failed' | 'skipped';
  duration: number;
  type: 'attribute' | 'visual' | 'other';
  attributeComparisons?: AttributeComparison[];
  elementScreenshots?: Array<{ label: string; dataUrl: string; status?: 'pass' | 'fail' }>;
  visualExpected?: string;
  visualActual?: string;
  visualDiff?: string;
  visualExpectedSource?: string;
  visualActualSource?: string;
  visualDiffSource?: string;
  error?: string;
}

function toDataUrl(buffer: Buffer | null): string {
  if (!buffer) return '';
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

function readImageAsDataUrl(filePath: string): string {
  try {
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      return toDataUrl(buffer);
    }
  } catch {}
  return '';
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}

export default class CustomHtmlReporter implements Reporter {
  private reports: Map<string, TestReport> = new Map(); // Use Map keyed by fullTitle to deduplicate retries
  private outputFile: string;
  private startTime: number = Date.now();

  constructor(options: { outputFile?: string } = {}) {
    this.outputFile = options.outputFile || 'reports/custom-visual-report.html';
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const title = test.title;
    const fullTitle = test.titlePath().join(' › ');
    const status = result.status as 'passed' | 'failed' | 'skipped';
    const duration = result.duration;

    const report: TestReport = {
      title,
      fullTitle,
      status,
      duration,
      type: 'other',
      error: result.error?.message?.replace(/\u001b\[[0-9;]*m/g, ''), // strip ANSI
    };

    // Determine test type
    if (title.includes('attribute') || title.includes('UI element')) {
      report.type = 'attribute';
      report.attributeComparisons = [];
      report.elementScreenshots = [];
    } else if (title.includes('visual') || title.includes('image comparison') || title.includes('screenshot')) {
      report.type = 'visual';
    }

    // Process attachments
    for (const attachment of result.attachments) {
      const name = attachment.name;

      // ---- Attribute test attachments ----
      if (name === 'attribute-comparisons') {
        try {
          const jsonStr = attachment.body?.toString() || '';
          report.attributeComparisons = JSON.parse(jsonStr);
        } catch {}
      }

      if (name.startsWith('element-highlight-')) {
        // Name format: element-highlight-{PASS|FAIL}-{label}
        const withoutPrefix = name.replace('element-highlight-', '');
        const statusMatch = withoutPrefix.match(/^(PASS|FAIL)-(.+)$/);
        const elemStatus = statusMatch ? (statusMatch[1].toLowerCase() as 'pass' | 'fail') : 'fail';
        const label = statusMatch ? statusMatch[2] : withoutPrefix;
        const dataUrl = attachment.body ? toDataUrl(attachment.body) : '';
        if (dataUrl) {
          report.elementScreenshots = report.elementScreenshots || [];
          report.elementScreenshots.push({ label, dataUrl, status: elemStatus });
        }
      }

      // ---- Visual test attachments ----
      // Handles both our manual attachments (visual-actual/visual-expected) and
      // Playwright's auto-generated ones on failure (e.g. product-page-full-actual/diff/expected)
      const resolveImg = (a: typeof attachment) =>
        a.body ? toDataUrl(a.body) : a.path ? readImageAsDataUrl(a.path) : '';

      if (name === 'visual-actual' || name.endsWith('-actual')) {
        report.visualActual = resolveImg(attachment);
        if (attachment.path) report.visualActualSource = attachment.path;
      } 
      
      if (name === 'visual-expected' || name.endsWith('-expected')) {
        report.visualExpected = resolveImg(attachment);
        if (attachment.path) report.visualExpectedSource = attachment.path;
      }
      
      if (name === 'visual-diff' || name === 'diff' || name.endsWith('-diff')) {
        report.visualDiff = resolveImg(attachment);
        if (attachment.path) report.visualDiffSource = attachment.path;
      }
      
    }

    this.reports.set(report.fullTitle, report); // Overwrites previous attempt with latest (final) result
    
      // If visual test but images still missing, scan file system for them
      if (report.type === 'visual' && (!report.visualActual || !report.visualExpected || !report.visualDiff)) {
        // Find test-results directory from any attachment path
        let testResultsPath = '';
        for (const att of result.attachments) {
          if (att.path && att.path.includes('/test-results/')) {
            const parts = att.path.split('/test-results/');
            testResultsPath = parts[0] + '/test-results';
            break;
          }
        }
      
        if (testResultsPath && fs.existsSync(testResultsPath)) {
          // Scan for any *-expected.png, *-actual.png, *-diff.png files
          const scanDir = (dir: string) => {
            try {
              const files = fs.readdirSync(dir);
              for (const file of files) {
                const fullPath = path.join(dir, file);
                const stat = fs.statSync(fullPath);
                if (stat.isDirectory()) {
                  scanDir(fullPath); // Recurse
                } else if (stat.isFile()) {
                  if (!report.visualExpected && file.endsWith('-expected.png')) {
                    report.visualExpected = readImageAsDataUrl(fullPath);
                    report.visualExpectedSource = fullPath;
                  }
                  if (!report.visualActual && file.endsWith('-actual.png')) {
                    report.visualActual = readImageAsDataUrl(fullPath);
                    report.visualActualSource = fullPath;
                  }
                  if (!report.visualDiff && file.endsWith('-diff.png')) {
                    report.visualDiff = readImageAsDataUrl(fullPath);
                    report.visualDiffSource = fullPath;
                  }
                }
              }
            } catch (e) {
              // Ignore errors opening directories
            }
          };
          scanDir(testResultsPath);
        }
      }
  }

  async onEnd(_result: FullResult): Promise<void> {
    const reportArray = Array.from(this.reports.values()); // Convert Map to array for iteration
    const totalDuration = Date.now() - this.startTime;
    const passed = reportArray.filter(r => r.status === 'passed').length;
    const failed = reportArray.filter(r => r.status === 'failed').length;

    const outputDir = path.dirname(this.outputFile);
    const assetDirName = `${path.basename(this.outputFile, path.extname(this.outputFile))}-assets`;
    const assetDir = path.join(outputDir, assetDirName);
    if (!fs.existsSync(assetDir)) fs.mkdirSync(assetDir, { recursive: true });

    for (const report of reportArray) {
      const baseName = sanitizeFileName(report.fullTitle || report.title);
      const copyAsset = (sourcePath: string | undefined, suffix: string): string | undefined => {
        if (!sourcePath || !fs.existsSync(sourcePath)) return undefined;
        const fileName = `${baseName}-${suffix}${path.extname(sourcePath) || '.png'}`;
        const targetPath = path.join(assetDir, fileName);
        fs.copyFileSync(sourcePath, targetPath);
        return `${assetDirName}/${fileName}`;
      };

      report.visualExpected = copyAsset(report.visualExpectedSource, 'expected') || report.visualExpected;
      report.visualActual = copyAsset(report.visualActualSource, 'actual') || report.visualActual;
      report.visualDiff = copyAsset(report.visualDiffSource, 'diff') || report.visualDiff;
    }

    const html = this.buildHtml({ passed, failed, totalDuration }, reportArray);

    // Ensure output dir exists
    const dir = path.dirname(this.outputFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    fs.writeFileSync(this.outputFile, html, 'utf-8');
    console.log(`\n📊 Custom HTML report saved to: ${this.outputFile}\n`);
  }

  private buildHtml(summary: { passed: number; failed: number; totalDuration: number }, reports: TestReport[]): string {
    const testSections = reports.map(r => this.buildTestSection(r)).join('\n');
    const total = reports.length;
    const { passed, failed, totalDuration } = summary;
    const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;
    const runDate = new Date().toLocaleString();

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Visual Test Report</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f0f2f5; color: #1a1a1a; }
  
  .header { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%); color: white; padding: 32px 40px; }
  .header h1 { font-size: 28px; font-weight: 700; margin-bottom: 6px; }
  .header .subtitle { opacity: 0.7; font-size: 14px; }
  
  .summary-bar { display: flex; gap: 20px; padding: 20px 40px; background: white; border-bottom: 1px solid #e8e8e8; flex-wrap: wrap; align-items: center; }
  .stat { display: flex; flex-direction: column; align-items: center; padding: 10px 24px; border-radius: 10px; }
  .stat.total { background: #f0f4ff; }
  .stat.pass  { background: #f0fff4; }
  .stat.fail  { background: #fff0f0; }
  .stat-num { font-size: 28px; font-weight: 800; }
  .stat.total .stat-num { color: #4361ee; }
  .stat.pass  .stat-num { color: #22c55e; }
  .stat.fail  .stat-num { color: #ef4444; }
  .stat-label { font-size: 12px; color: #666; margin-top: 2px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
  .progress-bar { flex: 1; min-width: 200px; }
  .progress-track { height: 10px; background: #f0f0f0; border-radius: 99px; overflow: hidden; }
  .progress-fill  { height: 100%; border-radius: 99px; background: linear-gradient(90deg, #22c55e, #4ade80); transition: width 0.5s; }
  .progress-label { font-size: 12px; color: #666; margin-top: 4px; text-align: right; }
  
  .content { max-width: 1400px; margin: 0 auto; padding: 30px 40px; }
  
  .test-card { background: white; border-radius: 14px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); margin-bottom: 28px; overflow: hidden; }
  .test-header { display: flex; align-items: center; gap: 14px; padding: 18px 24px; border-bottom: 1px solid #f0f0f0; }
  .test-badge { padding: 4px 12px; border-radius: 99px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; }
  .badge-passed { background: #dcfce7; color: #16a34a; }
  .badge-failed { background: #fee2e2; color: #dc2626; }
  .badge-skipped { background: #fef9c3; color: #ca8a04; }
  .test-type-badge { padding: 3px 10px; border-radius: 99px; font-size: 11px; font-weight: 600; background: #eff6ff; color: #3b82f6; }
  .test-title { font-size: 16px; font-weight: 600; flex: 1; }
  .test-duration { font-size: 12px; color: #999; }
  
  .test-body { padding: 24px; }
  
  /* Error block */
  .error-block { background: #fff5f5; border: 1px solid #fecaca; border-radius: 8px; padding: 14px 18px; margin-bottom: 20px; }
  .error-block pre { font-size: 12px; color: #dc2626; white-space: pre-wrap; word-break: break-word; }
  
  /* ----- VISUAL COMPARISON ----- */
  .section-title { font-size: 14px; font-weight: 700; color: #374151; text-transform: uppercase; letter-spacing: 0.6px; margin-bottom: 16px; padding-bottom: 8px; border-bottom: 2px solid #f0f0f0; }
  .visual-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; margin-bottom: 24px; }
  @media (max-width: 900px) { .visual-grid { grid-template-columns: 1fr; } }
  .visual-panel { border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; }
  .visual-panel-header { padding: 8px 14px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; }
  .panel-expected .visual-panel-header { background: #eff6ff; color: #2563eb; }
  .panel-actual   .visual-panel-header { background: #f0fdf4; color: #16a34a; }
  .panel-diff     .visual-panel-header { background: #fff7ed; color: #ea580c; }
  .visual-panel img { width: 100%; display: block; cursor: zoom-in; }
  .no-image { display: flex; align-items: center; justify-content: center; height: 120px; color: #9ca3af; font-size: 13px; background: #fafafa; }
  .diff-marker { font-size: 11px; color: #ea580c; padding: 6px 14px; background: #fff7ed; border-top: 1px solid #fed7aa; }
  
  /* ----- ATTRIBUTE COMPARISON ----- */
  .attr-section { margin-bottom: 24px; }
  .attr-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .attr-table th { background: #f8fafc; padding: 10px 14px; text-align: left; font-weight: 700; color: #374151; border-bottom: 2px solid #e5e7eb; }
  .attr-table td { padding: 10px 14px; border-bottom: 1px solid #f0f0f0; vertical-align: middle; }
  .attr-table tr:last-child td { border-bottom: none; }
  .attr-table tr.row-pass { background: #f0fdf4; }
  .attr-table tr.row-fail { background: #fff5f5; }
  .attr-table td.screenshot-cell { min-width: 240px; width: 240px; vertical-align: top; }
  .cell-pass { color: #16a34a; font-weight: 600; }
  .cell-fail { color: #dc2626; font-weight: 600; }
  .status-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 10px; border-radius: 99px; font-size: 11px; font-weight: 700; }
  .pill-pass { background: #dcfce7; color: #16a34a; }
  .pill-fail { background: #fee2e2; color: #dc2626; }
  
  /* Element screenshots */
  .element-screenshots { margin-top: 24px; }
  .elem-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
  .elem-card { border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; }
  .elem-card-header { padding: 8px 14px; font-size: 12px; font-weight: 700; color: #374151; background: #f8fafc; border-bottom: 1px solid #f0f0f0; display: flex; align-items: center; gap: 8px; }
  .elem-card img { width: 100%; display: block; cursor: zoom-in; }
  .elem-card.inline { margin: 0; }
  .elem-card.inline .elem-card-header { padding: 6px 10px; font-size: 11px; }
  .elem-card.inline img { max-height: 180px; object-fit: cover; object-position: top; }
  .no-screenshot { color: #9ca3af; font-size: 12px; font-style: italic; }
  
  /* Light-box */
  .lightbox { display: none; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.85); z-index: 9999; align-items: center; justify-content: center; cursor: zoom-out; }
  .lightbox.active { display: flex; }
  .lightbox img { max-width: 92vw; max-height: 92vh; border-radius: 8px; box-shadow: 0 20px 60px rgba(0,0,0,0.6); }
  
  .run-info { font-size: 12px; color: #999; margin-left: auto; }
  
  .no-tests { text-align: center; padding: 60px; color: #9ca3af; }
</style>
</head>
<body>

<div class="header">
  <h1>🎯 Visual Automation Test Report</h1>
  <div class="subtitle">Run Date: ${runDate} &nbsp;·&nbsp; Duration: ${(totalDuration / 1000).toFixed(1)}s</div>
</div>

<div class="summary-bar">
  <div class="stat total"><span class="stat-num">${total}</span><span class="stat-label">Total</span></div>
  <div class="stat pass"><span class="stat-num">${passed}</span><span class="stat-label">Passed</span></div>
  <div class="stat fail"><span class="stat-num">${failed}</span><span class="stat-label">Failed</span></div>
  <div class="progress-bar">
    <div class="progress-track"><div class="progress-fill" style="width:${passRate}%"></div></div>
    <div class="progress-label">Pass Rate: ${passRate}%</div>
  </div>
</div>

<div class="content">
  ${reports.length === 0 ? '<div class="no-tests">No tests recorded.</div>' : testSections}
</div>

<!-- Lightbox -->
<div class="lightbox" id="lightbox" onclick="this.classList.remove('active')">
  <img id="lightbox-img" src="" alt=""/>
</div>

<script>
  document.querySelectorAll('img[data-zoom]').forEach(img => {
    img.addEventListener('click', () => {
      document.getElementById('lightbox-img').src = img.src;
      document.getElementById('lightbox').classList.add('active');
    });
  });
</script>
</body>
</html>`;
  }

  private buildTestSection(r: TestReport): string {
    const badgeClass = `badge-${r.status}`;
    const durationStr = r.duration > 1000 ? `${(r.duration / 1000).toFixed(1)}s` : `${r.duration}ms`;

    let body = '';

    // Error block
    if (r.status === 'failed' && r.error) {
      body += `
      <div class="error-block">
        <pre>${this.escapeHtml(r.error)}</pre>
      </div>`;
    }

    // Visual comparison
    if (r.type === 'visual') {
      body += this.buildVisualSection(r);
    }

    // Attribute comparison
    if (r.type === 'attribute') {
      body += this.buildAttributeSection(r);
    }

    return `
<div class="test-card">
  <div class="test-header">
    <span class="test-badge ${badgeClass}">${r.status}</span>
    <span class="test-type-badge">${r.type}</span>
    <span class="test-title">${this.escapeHtml(r.title)}</span>
    <span class="test-duration">${durationStr}</span>
  </div>
  <div class="test-body">${body || '<p style="color:#999;font-size:13px">No detailed data captured.</p>'}</div>
</div>`;
  }

  private buildVisualSection(r: TestReport): string {
    const expected = r.visualExpected || '';
    const actual = r.visualActual || '';
    const diff = r.visualDiff || '';

    const hasDiff = !!diff;
    const diffMarker = hasDiff
      ? '<div class="diff-marker">⚠️ Pixel differences detected — highlighted in diff image</div>'
      : r.status === 'passed'
      ? '<div class="diff-marker" style="background:#f0fff4;border-color:#bbf7d0;color:#16a34a">✓ No visual differences detected</div>'
      : '<div class="diff-marker">Diff image not available</div>';

    return `
    <div class="attr-section">
      <div class="section-title">📸 Visual Screenshot Comparison</div>
      <div class="visual-grid">
        <div class="visual-panel panel-expected">
          <div class="visual-panel-header">🖼️ Expected (Baseline)</div>
          ${expected ? `<img src="${expected}" alt="Expected" data-zoom/>` : '<div class="no-image">No expected image attached</div>'}
        </div>
        <div class="visual-panel panel-actual">
          <div class="visual-panel-header">📷 Actual (Captured)</div>
          ${actual ? `<img src="${actual}" alt="Actual" data-zoom/>` : '<div class="no-image">No actual screenshot attached</div>'}
        </div>
        <div class="visual-panel panel-diff">
          <div class="visual-panel-header">🔍 Diff (Highlighted Differences)</div>
          ${diff ? `<img src="${diff}" alt="Diff" data-zoom/>` : '<div class="no-image">No diff (test passed)</div>'}
          ${diffMarker}
        </div>
      </div>
    </div>`;
  }

  private buildAttributeSection(r: TestReport): string {
    const comparisons = r.attributeComparisons || [];
    const elementScreenshots = r.elementScreenshots || [];
    const screenshotByLabel = new Map(elementScreenshots.map(es => [es.label, es]));

    let tableRows = '';
    if (comparisons.length > 0) {
      const groupedComparisons = comparisons.reduce<Array<{ element: string; items: AttributeComparison[] }>>((groups, comparison) => {
        const existingGroup = groups.find(group => group.element === comparison.element);
        if (existingGroup) {
          existingGroup.items.push(comparison);
        } else {
          groups.push({ element: comparison.element, items: [comparison] });
        }
        return groups;
      }, []);

      tableRows = groupedComparisons.map(group => {
        const screenshot = screenshotByLabel.get(group.element);
        const screenshotStatus = screenshot?.status === 'fail'
          ? '<span class="status-pill pill-fail">✗ Fail</span>'
          : '<span class="status-pill pill-pass">✓ Pass</span>';
        const screenshotCell = screenshot
          ? `
        <td class="screenshot-cell" rowspan="${group.items.length}">
          <div class="elem-card inline" style="border-color:${screenshot.status === 'fail' ? '#fca5a5' : '#bbf7d0'}">
            <div class="elem-card-header" style="background:${screenshot.status === 'fail' ? '#fff0f0' : '#f0fff4'};color:${screenshot.status === 'fail' ? '#dc2626' : '#16a34a'}">
              🔲 ${this.escapeHtml(group.element)} ${screenshotStatus}
            </div>
            <img src="${screenshot.dataUrl}" alt="${this.escapeHtml(group.element)}" data-zoom/>
          </div>
        </td>`
          : `
        <td class="screenshot-cell" rowspan="${group.items.length}">
          <div class="no-screenshot">No highlighted screenshot available</div>
        </td>`;

        return group.items.map((c, index) => {
          const rowClass = c.status === 'pass' ? 'row-pass' : 'row-fail';
          const pill = c.status === 'pass'
            ? '<span class="status-pill pill-pass">✓ Pass</span>'
            : '<span class="status-pill pill-fail">✗ Fail</span>';
          const expectedStr = c.expected !== null && c.expected !== undefined ? String(c.expected) : '—';
          const actualStr = c.actual !== null && c.actual !== undefined ? String(c.actual) : '—';
          const valClass = c.status === 'fail' ? 'cell-fail' : 'cell-pass';
          return `
      <tr class="${rowClass}">
        <td><strong>${this.escapeHtml(c.element)}</strong></td>
        <td>${this.escapeHtml(c.field)}</td>
        <td>${this.escapeHtml(expectedStr)}</td>
        <td class="${valClass}">${this.escapeHtml(actualStr)}</td>
        <td>${pill}</td>${index === 0 ? screenshotCell : ''}
      </tr>`;
        }).join('');
      }).join('');
    } else {
      tableRows = `<tr><td colspan="6" style="text-align:center;color:#9ca3af;padding:20px;">No attribute comparison data captured</td></tr>`;
    }

    const tableHtml = `
    <div class="attr-section">
      <div class="section-title">📋 Attribute Comparison</div>
      <table class="attr-table">
        <thead>
          <tr>
            <th>Element</th>
            <th>Attribute</th>
            <th>Expected</th>
            <th>Actual</th>
            <th>Status</th>
            <th>Screenshot</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>`;

    return tableHtml;
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
