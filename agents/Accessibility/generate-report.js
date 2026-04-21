/**
 * Generate Polished Accessibility Dashboard Report
 *
 * Produces a self-contained HTML dashboard matching the sample report layout,
 * driven entirely from actual audit data (no hardcoded values).
 */

const fs = require('fs');

// ── WCAG SC Extraction ─────────────────────────────────────────────────────
function extractWcagSC(wcagTags) {
  if (!wcagTags || wcagTags.length === 0) return '—';
  const scs = [];
  for (const tag of wcagTags) {
    const match = tag.match(/^wcag(\d)(\d)(\d+)$/);
    if (match) {
      scs.push(`${match[1]}.${match[2]}.${match[3]}`);
    }
  }
  return scs.length > 0 ? [...new Set(scs)].join(' / ') : '—';
}

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── POUR Category ──────────────────────────────────────────────────────────
function getPourFromSC(sc) {
  if (!sc || sc === '—') return 'robust';
  const n = parseFloat(sc.split('/')[0].trim());
  if (n >= 1 && n < 2) return 'perceivable';
  if (n >= 2 && n < 3) return 'operable';
  if (n >= 3 && n < 4) return 'understandable';
  return 'robust';
}

// ── WCAG Level Label ───────────────────────────────────────────────────────
function wcagLevelLabel(level) {
  const map = {
    'wcag2a': 'WCAG 2.1 Level A',
    'wcag2aa': 'WCAG 2.1 Level AA',
    'wcag2aaa': 'WCAG 2.1 Level AAA',
  };
  return map[level] || 'WCAG 2.1 Level AA';
}

// ── Format Date ────────────────────────────────────────────────────────────
function formatDate(isoDate) {
  const d = new Date(isoDate);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function formatDateShort(isoDate) {
  const d = new Date(isoDate);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ── Aggregate axe rules across pages ───────────────────────────────────────
function aggregateAxeRules(pages) {
  const ruleMap = {};
  const totalPages = pages.length;

  pages.forEach(page => {
    page.violations.forEach(v => {
      if (!ruleMap[v.id]) {
        ruleMap[v.id] = {
          id: v.id,
          impact: v.impact || 'moderate',
          description: v.help || v.description,
          wcag: extractWcagSC(v.wcagTags),
          pagesAffected: new Set(),
          totalNodes: 0,
        };
      }
      ruleMap[v.id].pagesAffected.add(page.url);
      ruleMap[v.id].totalNodes += v.nodeCount || 1;
    });
  });

  return Object.values(ruleMap)
    .sort((a, b) => {
      const sevOrder = { critical: 0, serious: 1, moderate: 2, minor: 3 };
      return (sevOrder[a.impact] || 3) - (sevOrder[b.impact] || 3) || b.totalNodes - a.totalNodes;
    })
    .map(r => ({
      ...r,
      pagesAffected: r.pagesAffected.size,
      totalPages,
    }));
}

// ── Build remediation plan from violations ─────────────────────────────────
function buildRemediationPlan(pages) {
  const issuesByRule = {};

  pages.forEach(page => {
    page.violations.forEach(v => {
      const key = v.id;
      if (!issuesByRule[key]) {
        issuesByRule[key] = {
          id: v.id,
          impact: v.impact || 'moderate',
          help: v.help || v.description,
          helpUrl: v.helpUrl || '',
          pagesAffected: new Set(),
          totalNodes: 0,
          exampleNodes: [],
        };
      }
      issuesByRule[key].pagesAffected.add(page.path || page.url);
      issuesByRule[key].totalNodes += v.nodeCount || 1;
      if (issuesByRule[key].exampleNodes.length < 3 && v.nodes && v.nodes.length > 0) {
        issuesByRule[key].exampleNodes.push(v.nodes[0]);
      }
    });
  });

  const allIssues = Object.values(issuesByRule).map(i => ({
    ...i,
    pageCount: i.pagesAffected.size,
  }));

  const byPriority = {
    immediate: allIssues.filter(i => i.impact === 'critical')
      .sort((a, b) => b.pageCount - a.pageCount),
    high: allIssues.filter(i => i.impact === 'serious')
      .sort((a, b) => b.pageCount - a.pageCount),
    medium: allIssues.filter(i => i.impact === 'moderate')
      .sort((a, b) => b.pageCount - a.pageCount),
    low: allIssues.filter(i => i.impact === 'minor')
      .sort((a, b) => b.pageCount - a.pageCount),
  };

  return byPriority;
}

// ── WCAG Compliance Summary ────────────────────────────────────────────────
const WCAG_AA_CRITERIA = [
  { sc: '1.1.1', desc: 'Non-text Content' },
  { sc: '1.2.1', desc: 'Audio-only and Video-only' },
  { sc: '1.3.1', desc: 'Info and Relationships' },
  { sc: '1.3.2', desc: 'Meaningful Sequence' },
  { sc: '1.3.3', desc: 'Sensory Characteristics' },
  { sc: '1.4.1', desc: 'Use of Color' },
  { sc: '1.4.2', desc: 'Audio Control' },
  { sc: '1.4.3', desc: 'Contrast (Minimum)' },
  { sc: '1.4.4', desc: 'Resize Text' },
  { sc: '1.4.5', desc: 'Images of Text' },
  { sc: '2.1.1', desc: 'Keyboard' },
  { sc: '2.1.2', desc: 'No Keyboard Trap' },
  { sc: '2.2.1', desc: 'Timing Adjustable' },
  { sc: '2.2.2', desc: 'Pause, Stop, Hide' },
  { sc: '2.3.1', desc: 'Three Flashes or Below Threshold' },
  { sc: '2.4.1', desc: 'Bypass Blocks' },
  { sc: '2.4.2', desc: 'Page Titled' },
  { sc: '2.4.3', desc: 'Focus Order' },
  { sc: '2.4.4', desc: 'Link Purpose (In Context)' },
  { sc: '2.4.5', desc: 'Multiple Ways' },
  { sc: '2.4.6', desc: 'Headings and Labels' },
  { sc: '2.4.7', desc: 'Focus Visible' },
  { sc: '3.1.1', desc: 'Language of Page' },
  { sc: '3.1.2', desc: 'Language of Parts' },
  { sc: '3.2.1', desc: 'On Focus' },
  { sc: '3.2.2', desc: 'On Input' },
  { sc: '3.2.3', desc: 'Consistent Navigation' },
  { sc: '3.2.4', desc: 'Consistent Identification' },
  { sc: '3.3.1', desc: 'Error Identification' },
  { sc: '3.3.2', desc: 'Labels or Instructions' },
  { sc: '3.3.3', desc: 'Error Suggestion' },
  { sc: '3.3.4', desc: 'Error Prevention (Legal, Financial, Data)' },
  { sc: '4.1.1', desc: 'Parsing' },
  { sc: '4.1.2', desc: 'Name, Role, Value' },
];

function buildComplianceSummary(pages) {
  // Collect all WCAG SCs that have violations
  const failedSCs = {};
  const partialSCs = {};

  pages.forEach(page => {
    page.violations.forEach(v => {
      const sc = extractWcagSC(v.wcagTags);
      if (sc === '—') return;
      const scList = sc.split(' / ').map(s => s.trim());
      scList.forEach(s => {
        if (!failedSCs[s]) failedSCs[s] = { count: 0, notes: new Set() };
        failedSCs[s].count++;
        const note = `${v.help || v.description}`;
        if (failedSCs[s].notes.size < 3) failedSCs[s].notes.add(note);
      });
    });
  });

  return WCAG_AA_CRITERIA.map(criterion => {
    const failed = failedSCs[criterion.sc];
    const partial = partialSCs[criterion.sc];
    let status, statusClass, notes;

    if (failed && failed.count > 0) {
      status = '\u2718 Fails';
      statusClass = 'fail';
      notes = [...failed.notes].join('; ');
    } else if (partial) {
      status = '\u26A0 Partial';
      statusClass = 'part';
      notes = [...partial.notes].join('; ');
    } else {
      status = '\u2714 Passes';
      statusClass = 'pass';
      notes = 'No violations detected';
    }

    return { sc: criterion.sc, desc: criterion.desc, status, statusClass, notes };
  });
}

// ── Build page data for client-side JS ─────────────────────────────────────
function buildPageDataJSON(pages) {
  return pages.map(page => {
    const shortTitle = (page.title || page.path || 'Unknown Page')
      .replace(/\s*[-–|]\s*.*$/, '') // strip "Page - Site Name" suffixes
      .substring(0, 50);

    const issues = page.violations.map(v => ({
      d: v.help || v.description || 'Unknown issue',
      s: v.impact || 'moderate',
      w: extractWcagSC(v.wcagTags),
      p: v.pourCategory || getPourFromSC(extractWcagSC(v.wcagTags)),
    }));

    return {
      n: shortTitle,
      u: page.url,
      note: page.error || '',
      i: issues,
    };
  });
}

// ── Main Report Generator ──────────────────────────────────────────────────
function generateHtmlReport(report, outputPath) {
  const { summary, pages } = report;
  const sev = summary.severityCounts;
  const pour = summary.pourCounts;
  const totalIssues = summary.totalViolations;
  const totalPages = summary.totalPages;
  const auditDate = formatDate(report.completedAt);
  const auditDateShort = formatDateShort(report.completedAt);
  const wcagLabel = wcagLevelLabel(report.wcagLevel);

  // Build page data for the client-side JS
  const pgData = buildPageDataJSON(pages);
  const pgDataJSON = JSON.stringify(pgData);

  // Aggregate axe rules for the summary table
  const axeRules = aggregateAxeRules(pages);

  // Build remediation plan
  const remediation = buildRemediationPlan(pages);

  // Build WCAG compliance
  const compliance = buildComplianceSummary(pages);

  // Build top findings
  const topFindings = summary.topIssues.slice(0, 10);

  // ── Sidebar page nav links ──
  const sidebarPages = pgData.map((p, i) => {
    const cr = p.i.filter(x => x.s === 'critical').length;
    const dotColor = cr >= 3 ? '#c0392b' : cr >= 1 ? '#e67e22' : '#27ae60';
    return `<a class="nav" href="#pages" onclick="selectPage(${i})"><span class="dot" style="background:${dotColor}"></span>${escapeHtml(p.n)}</a>`;
  }).join('\n    ');

  // ── axe-core table rows ──
  const axeTableRows = axeRules.map(r =>
    `<tr><td><code>${escapeHtml(r.id)}</code></td><td><span class="sb ${r.impact}">${r.impact}</span></td><td><span class="wc">${escapeHtml(r.wcag)}</span></td><td>${r.pagesAffected} / ${r.totalPages}</td><td>${r.totalNodes}</td><td>${escapeHtml(r.description)}</td></tr>`
  ).join('\n          ');

  // ── Top findings ──
  const findingsHtml = topFindings.map((f, i) =>
    `<div class="fi"><span class="fn">${i + 1}</span><span><b>${escapeHtml(f.description)}</b> &ndash; Found on ${f.count} page${f.count !== 1 ? 's' : ''}. Severity: ${f.severity}.</span></div>`
  ).join('\n        ');

  // ── Remediation sections ──
  function remediationSection(label, cssClass, items) {
    if (!items || items.length === 0) return '';
    const liHtml = items.map((item, i) =>
      `<li data-n="${i + 1}">${escapeHtml(item.help)} &mdash; affects ${item.pageCount} page${item.pageCount !== 1 ? 's' : ''}, ${item.totalNodes} element${item.totalNodes !== 1 ? 's' : ''}.${item.helpUrl ? ` <a href="${escapeHtml(item.helpUrl)}" target="_blank" style="color:inherit;text-decoration:underline">Learn more</a>` : ''}</li>`
    ).join('\n          ');
    return `
      <div class="rg ${cssClass}">
        <h4>${label}</h4>
        <ul class="rl">
          ${liHtml}
        </ul>
      </div>`;
  }

  const remediationHtml = [
    remediationSection('Immediate &mdash; Fix Before Launch (Critical)', 'imm', remediation.immediate),
    remediationSection('High Priority &mdash; Fix in Next Sprint (Serious)', 'hi', remediation.high),
    remediationSection('Medium Priority &mdash; Fix in Upcoming Release', 'med', remediation.medium),
    remediationSection('Minor &mdash; Clean Up When Possible', 'low', remediation.low),
  ].filter(Boolean).join('\n');

  // ── WCAG compliance rows ──
  // Only include criteria that have violations (fails/partial) plus a few common pass ones
  const failingCriteria = compliance.filter(c => c.statusClass !== 'pass');
  const passingCriteria = compliance.filter(c => c.statusClass === 'pass');
  // Show all failing, plus a few passing for context
  const shownCriteria = [...failingCriteria, ...passingCriteria.slice(0, 5)].sort((a, b) => a.sc.localeCompare(b.sc, undefined, { numeric: true }));

  const complianceRows = shownCriteria.map(c =>
    `<tr><td class="wc">${c.sc}</td><td>${escapeHtml(c.desc)}</td><td class="${c.statusClass}">${c.status}</td><td>${escapeHtml(c.notes)}</td></tr>`
  ).join('\n          ');

  // ── Severity data for JS charts ──
  const severityData = JSON.stringify([
    { k: 'critical', l: 'Critical', n: sev.critical, c: '#c0392b' },
    { k: 'serious', l: 'Serious', n: sev.serious, c: '#e67e22' },
    { k: 'moderate', l: 'Moderate', n: sev.moderate, c: '#d4ac0d' },
    { k: 'minor', l: 'Minor', n: sev.minor, c: '#27ae60' },
  ]);

  const pourData = JSON.stringify([
    { l: 'Perceivable', n: pour.perceivable, c: '#2980b9' },
    { l: 'Operable', n: pour.operable, c: '#8e44ad' },
    { l: 'Understandable', n: pour.understandable, c: '#16a085' },
    { l: 'Robust', n: pour.robust, c: '#c0392b' },
  ]);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Accessibility Audit - ${escapeHtml(report.projectName)} | ${auditDate}</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
html{font-size:15px;scroll-behavior:smooth}
body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:#f0f2f5;color:#1a1a2e;line-height:1.6}
:root{
  --crit:#c0392b;--crit-l:#fdecea;
  --ser:#e67e22;--ser-l:#fef3e2;
  --mod:#d4ac0d;--mod-l:#fefbd1;
  --mnr:#27ae60;--mnr-l:#e8f8ee;
  --P:#2980b9;--O:#8e44ad;--U:#16a085;--R:#c0392b;
  --brand:#1a1a2e;--brand2:#16213e;--accent:#0f3460;--hi:#e94560;
  --bdr:#dde2ec;--bg:#ffffff;--muted:#6b7280;
}
.wrap{display:grid;grid-template-columns:256px 1fr;min-height:100vh}
aside{background:var(--brand);color:#e2e8f0;position:sticky;top:0;height:100vh;overflow-y:auto;display:flex;flex-direction:column}
aside::-webkit-scrollbar{width:4px}
aside::-webkit-scrollbar-thumb{background:rgba(255,255,255,.15);border-radius:4px}
.logo{padding:26px 22px 18px;border-bottom:1px solid rgba(255,255,255,.1)}
.logo h1{font-size:.95rem;font-weight:700;color:#fff;line-height:1.3}
.logo .sub{font-size:.68rem;color:rgba(255,255,255,.45);margin-top:3px}
.ns{padding:14px 0 6px}
.nl{font-size:.62rem;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:rgba(255,255,255,.32);padding:0 22px;margin-bottom:5px}
a.nav{display:flex;align-items:center;gap:9px;padding:8px 22px;font-size:.8rem;color:rgba(255,255,255,.68);text-decoration:none;transition:all .15s;cursor:pointer}
a.nav:hover,a.nav.on{background:rgba(255,255,255,.08);color:#fff}
.dot{width:7px;height:7px;border-radius:50%;flex-shrink:0}
main{padding:30px 34px;display:flex;flex-direction:column;gap:26px}
.hdr{background:linear-gradient(135deg,var(--brand2),var(--accent));color:#fff;border-radius:14px;padding:30px 34px;display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:14px}
.hdr h2{font-size:1.5rem;font-weight:700;margin-bottom:5px}
.hdr .meta{font-size:.8rem;color:rgba(255,255,255,.72);display:flex;flex-direction:column;gap:3px}
.hdr .meta a{color:rgba(255,255,255,.83);word-break:break-all}
.hdr .badges{display:flex;gap:8px;flex-wrap:wrap;align-self:flex-start}
.badge{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);color:#fff;border-radius:20px;padding:6px 13px;font-size:.72rem;font-weight:600;white-space:nowrap}
.card{background:var(--bg);border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)}
.ct{font-size:.76rem;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:var(--muted);padding:16px 22px 0}
.cb{padding:14px 22px 22px}
.kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:14px}
.kpi{border-radius:12px;padding:18px 16px;text-align:center;background:var(--bg);box-shadow:0 1px 4px rgba(0,0,0,.06)}
.kpi .v{font-size:2.1rem;font-weight:800;line-height:1;margin-bottom:5px}
.kpi .l{font-size:.68rem;font-weight:600;text-transform:uppercase;letter-spacing:.6px;color:var(--muted)}
.kpi.tot{background:var(--accent);color:#fff}
.kpi.tot .v,.kpi.tot .l{color:#fff}
.kpi.tot .l{color:rgba(255,255,255,.68)}
.kpi.pg .v{color:var(--accent)}
.kpi.cr .v{color:var(--crit)} .kpi.cr{background:var(--crit-l)}
.kpi.se .v{color:var(--ser)}  .kpi.se{background:var(--ser-l)}
.kpi.mo .v{color:var(--mod)}  .kpi.mo{background:var(--mod-l)}
.kpi.mi .v{color:var(--mnr)}  .kpi.mi{background:var(--mnr-l)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.bars{display:flex;flex-direction:column;gap:11px}
.bm{display:flex;justify-content:space-between;margin-bottom:4px}
.bm .n{font-size:.83rem;font-weight:600}
.bm .c{font-size:.8rem;color:var(--muted);font-weight:600}
.bt{height:9px;background:#eef0f5;border-radius:6px;overflow:hidden}
.bf{height:100%;border-radius:6px}
.dw{display:flex;align-items:center;gap:22px}
.dl{display:flex;flex-direction:column;gap:9px}
.dr{display:flex;align-items:center;gap:9px;font-size:.8rem}
.ds{width:11px;height:11px;border-radius:3px;flex-shrink:0}
.dn{flex:1;color:var(--muted)}
.dv{font-weight:700}
.pg4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.pc{border-radius:10px;padding:16px 14px;border-left:4px solid}
.pl{font-size:.65rem;font-weight:700;text-transform:uppercase;letter-spacing:.8px;margin-bottom:3px}
.pn{font-size:1.9rem;font-weight:800;line-height:1;margin-bottom:3px}
.pd{font-size:.68rem;color:var(--muted)}
.pp{border-left-color:var(--P);background:#eaf4fb} .pp .pl,.pp .pn{color:var(--P)}
.po{border-left-color:var(--O);background:#f5eefb} .po .pl,.po .pn{color:var(--O)}
.pu{border-left-color:var(--U);background:#e8f8f5} .pu .pl,.pu .pn{color:var(--U)}
.pr{border-left-color:var(--R);background:var(--crit-l)} .pr .pl,.pr .pn{color:var(--R)}
.fl{display:flex;flex-direction:column;gap:9px}
.fi{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;background:#f8f9fc;border-radius:8px;border-left:3px solid var(--hi);font-size:.85rem;line-height:1.55}
.fn{background:var(--hi);color:#fff;font-size:.7rem;font-weight:700;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
.fi b{color:var(--accent)}
.axe-badge{display:inline-block;background:#1565c0;color:#fff;font-size:.6rem;font-weight:700;padding:1px 5px;border-radius:3px;margin-left:4px;vertical-align:middle;letter-spacing:.3px}
.tabs{display:flex;flex-wrap:wrap;gap:7px;padding:14px 22px;border-bottom:1px solid var(--bdr);background:#fafbfd}
.tb{padding:5px 13px;border-radius:20px;font-size:.76rem;font-weight:600;cursor:pointer;border:1.5px solid var(--bdr);background:var(--bg);color:var(--muted);transition:all .15s;white-space:nowrap}
.tb:hover{border-color:var(--accent);color:var(--accent)}
.tb.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.iw{padding:18px 22px}
.fr{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px;align-items:center}
.fr span{font-size:.76rem;color:var(--muted);margin-right:2px}
.fc{padding:4px 11px;border-radius:20px;font-size:.72rem;font-weight:600;cursor:pointer;border:1.5px solid transparent;transition:all .15s}
.fc.all{background:#eef0f5;color:var(--brand);border-color:#dde2ec}
.fc.all.on{background:var(--brand);color:#fff;border-color:var(--brand)}
.fc.cr{background:var(--crit-l);color:var(--crit);border-color:var(--crit)}
.fc.cr.on{background:var(--crit);color:#fff}
.fc.se{background:var(--ser-l);color:var(--ser);border-color:var(--ser)}
.fc.se.on{background:var(--ser);color:#fff}
.fc.mo{background:var(--mod-l);color:#b7950b;border-color:var(--mod)}
.fc.mo.on{background:var(--mod);color:#fff}
.fc.mi{background:var(--mnr-l);color:var(--mnr);border-color:var(--mnr)}
.fc.mi.on{background:var(--mnr);color:#fff}
.pnote{font-size:.76rem;color:#e67e22;background:#fef3e2;border-radius:6px;padding:6px 12px;margin-bottom:12px;display:none}
.pnote.show{display:block}
table{width:100%;border-collapse:collapse;font-size:.81rem}
table thead tr{background:#f4f5f8}
table th{text-align:left;padding:9px 13px;font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);border-bottom:2px solid var(--bdr)}
table td{padding:10px 13px;border-bottom:1px solid #eef0f5;vertical-align:top;line-height:1.5}
table tr:last-child td{border-bottom:none}
table tr:hover td{background:#fbfcfe}
.sb{display:inline-block;padding:2px 8px;border-radius:20px;font-size:.67rem;font-weight:700;text-transform:uppercase;letter-spacing:.4px;white-space:nowrap}
.sb.critical{background:var(--crit-l);color:var(--crit)}
.sb.serious{background:var(--ser-l);color:var(--ser)}
.sb.moderate{background:var(--mod-l);color:#9a7d0a}
.sb.minor{background:var(--mnr-l);color:var(--mnr)}
.pb{display:inline-block;padding:2px 6px;border-radius:4px;font-size:.66rem;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:.4px}
.pb.perceivable{background:var(--P)}
.pb.operable{background:var(--O)}
.pb.understandable{background:var(--U)}
.pb.robust{background:var(--R)}
.wc{font-family:'Courier New',monospace;font-size:.76rem;color:var(--accent);font-weight:600}
.ct2 th{background:#f4f5f8}
.pass{color:#27ae60;font-weight:700}
.fail{color:var(--crit);font-weight:700}
.part{color:var(--ser);font-weight:700}
.rg{margin-bottom:22px}
.rg:last-child{margin-bottom:0}
.rg h4{font-size:.8rem;font-weight:700;margin-bottom:11px;display:flex;align-items:center;gap:7px}
.rg h4::before{content:'';display:inline-block;width:9px;height:9px;border-radius:50%;flex-shrink:0}
.rg.imm h4::before{background:var(--crit)}
.rg.hi h4::before{background:var(--ser)}
.rg.med h4::before{background:var(--mod)}
.rg.low h4::before{background:var(--mnr)}
.rl{list-style:none;display:flex;flex-direction:column;gap:7px}
.rl li{display:flex;gap:9px;font-size:.82rem;padding:9px 13px;border-radius:8px;line-height:1.5}
.rg.imm .rl li{background:var(--crit-l)}
.rg.hi  .rl li{background:var(--ser-l)}
.rg.med .rl li{background:var(--mod-l)}
.rg.low .rl li{background:var(--mnr-l)}
.rl li::before{content:attr(data-n);font-weight:700;font-size:.72rem;flex-shrink:0;margin-top:2px}
.rg.imm .rl li::before{color:var(--crit)}
.rg.hi  .rl li::before{color:var(--ser)}
.rg.med .rl li::before{color:#9a7d0a}
.rg.low .rl li::before{color:var(--mnr)}
.foot{background:var(--bg);border-radius:10px;padding:12px 22px;font-size:.72rem;color:var(--muted);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:7px;box-shadow:0 1px 4px rgba(0,0,0,.06)}
code{background:#eef0f5;border-radius:4px;padding:1px 5px;font-size:.82em}
@media(max-width:900px){.wrap{grid-template-columns:1fr}.kpis{grid-template-columns:repeat(3,1fr)}.two,.pg4{grid-template-columns:1fr}aside{position:relative;height:auto}}
</style>
</head>
<body>
<div class="wrap">
<aside>
  <div class="logo">
    <h1>Accessibility Audit</h1>
    <div class="sub">${escapeHtml(report.projectName)} &middot; ${auditDateShort}</div>
  </div>
  <nav class="ns">
    <div class="nl">Overview</div>
    <a class="nav on" href="#summary"><span class="dot" style="background:#e94560"></span>Executive Summary</a>
    <a class="nav" href="#pour"><span class="dot" style="background:#8e44ad"></span>POUR Distribution</a>
    <a class="nav" href="#findings"><span class="dot" style="background:#e67e22"></span>Key Findings</a>
    <a class="nav" href="#axe"><span class="dot" style="background:#1565c0"></span>axe-core Results</a>
  </nav>
  <nav class="ns">
    <div class="nl">Pages Audited</div>
    ${sidebarPages}
  </nav>
  <nav class="ns">
    <div class="nl">Reports</div>
    <a class="nav" href="#remediation"><span class="dot" style="background:#27ae60"></span>Remediation Plan</a>
    <a class="nav" href="#compliance"><span class="dot" style="background:#2980b9"></span>WCAG Compliance</a>
  </nav>
</aside>
<main>
  <!-- Banner -->
  <div class="hdr">
    <div>
      <h2>Accessibility Audit Report</h2>
      <div class="meta">
        <span>${escapeHtml(report.projectName)}</span>
        <a href="${escapeHtml(report.websiteUrl)}" target="_blank">${escapeHtml(report.websiteUrl)}</a>
        <span>Audit Date: ${auditDate} &nbsp;&middot;&nbsp; Standard: ${escapeHtml(wcagLabel)} &nbsp;&middot;&nbsp; Auditor: ZenseAI.QI</span>
        <span>Methods: DOM Inspection + axe-core (Playwright) &nbsp;&middot;&nbsp; Duration: ${(report.duration / 1000).toFixed(1)}s</span>
      </div>
    </div>
    <div class="badges">
      <span class="badge">${escapeHtml(wcagLabel)}</span>
      <span class="badge" style="background:rgba(21,101,192,.4);border-color:rgba(21,101,192,.6)">axe-core</span>
    </div>
  </div>

  <!-- KPIs -->
  <div id="summary" class="kpis">
    <div class="kpi pg"><div class="v">${totalPages}</div><div class="l">Pages Scanned</div></div>
    <div class="kpi tot"><div class="v">${totalIssues}</div><div class="l">Total Issues</div></div>
    <div class="kpi cr"><div class="v">${sev.critical}</div><div class="l">Critical</div></div>
    <div class="kpi se"><div class="v">${sev.serious}</div><div class="l">Serious</div></div>
    <div class="kpi mo"><div class="v">${sev.moderate}</div><div class="l">Moderate</div></div>
    <div class="kpi mi"><div class="v">${sev.minor}</div><div class="l">Minor</div></div>
  </div>

  <!-- Charts -->
  <div class="two">
    <div class="card">
      <div class="ct">Severity Distribution</div>
      <div class="cb"><div class="bars" id="sev-chart"></div></div>
    </div>
    <div class="card">
      <div class="ct">POUR Principles Breakdown</div>
      <div class="cb">
        <div class="dw">
          <svg id="dsvg" width="128" height="128" viewBox="0 0 128 128"></svg>
          <div class="dl" id="dleg"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- POUR cards -->
  <div id="pour" class="pg4">
    <div class="pc pp"><div class="pl">Perceivable</div><div class="pn">${pour.perceivable}</div><div class="pd">Alt text, contrast, headings &middot; WCAG 1.x</div></div>
    <div class="pc po"><div class="pl">Operable</div><div class="pn">${pour.operable}</div><div class="pd">Keyboard, links, navigation &middot; WCAG 2.x</div></div>
    <div class="pc pu"><div class="pl">Understandable</div><div class="pn">${pour.understandable}</div><div class="pd">Language, labels, predictability &middot; WCAG 3.x</div></div>
    <div class="pc pr"><div class="pl">Robust</div><div class="pn">${pour.robust}</div><div class="pd">Valid ARIA, semantic HTML &middot; WCAG 4.x</div></div>
  </div>

  <!-- Key Findings -->
  <div class="card" id="findings">
    <div class="ct">Top ${topFindings.length} Key Findings</div>
    <div class="cb">
      <div class="fl">
        ${findingsHtml || '<div class="fi"><span class="fn">-</span><span>No significant findings.</span></div>'}
      </div>
    </div>
  </div>

  <!-- Per-page detail -->
  <div class="card" id="pages">
    <div class="ct">Detailed Findings by Page</div>
    <div class="tabs" id="ptabs"></div>
    <div class="iw">
      <div id="pnote" class="pnote"></div>
      <div class="fr">
        <span>Filter:</span>
        <button class="fc all on" onclick="setF('all',this)">All</button>
        <button class="fc cr" onclick="setF('critical',this)">Critical</button>
        <button class="fc se" onclick="setF('serious',this)">Serious</button>
        <button class="fc mo" onclick="setF('moderate',this)">Moderate</button>
        <button class="fc mi" onclick="setF('minor',this)">Minor</button>
      </div>
      <table aria-label="Accessibility issues">
        <thead><tr>
          <th style="width:52%">Issue</th>
          <th style="width:11%">Severity</th>
          <th style="width:13%">WCAG SC</th>
          <th>POUR</th>
        </tr></thead>
        <tbody id="itb"></tbody>
      </table>
    </div>
  </div>

  <!-- axe-core summary -->
  <div class="card" id="axe">
    <div class="ct">axe-core &mdash; Violations by Rule (All Pages)</div>
    <div class="cb" style="padding:0">
      <table aria-label="axe-core rule violations">
        <thead><tr>
          <th style="width:18%">Rule ID</th>
          <th style="width:11%">Impact</th>
          <th style="width:11%">WCAG SC</th>
          <th style="width:10%">Pages</th>
          <th style="width:10%">Nodes</th>
          <th>Description</th>
        </tr></thead>
        <tbody>
          ${axeTableRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:#6b7280">No axe-core violations found.</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>

  <!-- Remediation -->
  <div class="card" id="remediation">
    <div class="ct">Remediation Plan</div>
    <div class="cb">
      ${remediationHtml || '<p style="color:#6b7280;text-align:center;padding:20px">No remediation items needed.</p>'}
    </div>
  </div>

  <!-- WCAG Compliance -->
  <div class="card" id="compliance">
    <div class="ct">${escapeHtml(wcagLabel)} Compliance Summary</div>
    <div class="cb" style="padding:0">
      <table class="ct2" aria-label="WCAG compliance status">
        <thead><tr>
          <th style="width:13%">Criterion</th>
          <th style="width:34%">Description</th>
          <th style="width:13%">Status</th>
          <th>Notes</th>
        </tr></thead>
        <tbody>
          ${complianceRows}
        </tbody>
      </table>
    </div>
  </div>

  <div class="foot">
    <span>Accessibility Audit &middot; ${escapeHtml(report.projectName)} &middot; ${auditDate}</span>
    <span>Standard: ${escapeHtml(wcagLabel)} &middot; Methods: DOM Inspection + axe-core &middot; Generated by ZenseAI.QI</span>
  </div>
</main>
</div>
<script>
const PG=${pgDataJSON};

// Severity bars
const SD=${severityData};
const mx=Math.max(...SD.map(d=>d.n),1);
document.getElementById("sev-chart").innerHTML=SD.map(d=>\`
<div><div class="bm"><span class="n" style="color:\${d.c}">\${d.l}</span><span class="c">\${d.n} issues</span></div>
<div class="bt"><div class="bf" style="width:\${(d.n/mx*100).toFixed(1)}%;background:\${d.c}"></div></div></div>\`).join("");

// Donut
const PD=${pourData}.filter(d=>d.n>0);
const T=PD.reduce((a,d)=>a+d.n,0)||1,CX=64,CY=64,R=46;
let ag=-Math.PI/2,ps=[];
if(PD.length>0){
  PD.forEach(d=>{
    const a=(d.n/T)*2*Math.PI,x1=CX+R*Math.cos(ag),y1=CY+R*Math.sin(ag);ag+=a;
    const x2=CX+R*Math.cos(ag),y2=CY+R*Math.sin(ag);
    ps.push(\`<path d="M\${CX},\${CY} L\${x1.toFixed(2)},\${y1.toFixed(2)} A\${R},\${R} 0 \${a>Math.PI?1:0},1 \${x2.toFixed(2)},\${y2.toFixed(2)} Z" fill="\${d.c}" opacity=".87"/>\`);
  });
}
ps.push(\`<circle cx="\${CX}" cy="\${CY}" r="28" fill="white"/>\`);
ps.push(\`<text x="\${CX}" y="\${CY-5}" text-anchor="middle" font-size="12" font-weight="800" fill="#1a1a2e">\${T}</text>\`);
ps.push(\`<text x="\${CX}" y="\${CY+8}" text-anchor="middle" font-size="7" fill="#6b7280" font-weight="600">ISSUES</text>\`);
document.getElementById("dsvg").innerHTML=ps.join("");
document.getElementById("dleg").innerHTML=${pourData}.map(d=>\`<div class="dr"><span class="ds" style="background:\${d.c}"></span><span class="dn">\${d.l}</span><span class="dv" style="color:\${d.c}">\${d.n}</span></div>\`).join("");

// Tabs + table
let CP=0,CF="all";
function esc(s){return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}
function buildTabs(){
  document.getElementById("ptabs").innerHTML=PG.map((p,i)=>{
    const cr=p.i.filter(x=>x.s==="critical").length;
    return\`<button class="tb\${i===0?" on":""}" onclick="selectPage(\${i})">\${esc(p.n)}\${cr?' <span style="background:#c0392b;color:#fff;border-radius:10px;padding:1px 5px;font-size:.62rem">'+cr+'</span>':""}</button>\`;
  }).join("");
}
function selectPage(i){
  CP=i;
  document.querySelectorAll(".tb").forEach((t,j)=>t.classList.toggle("on",j===i));
  const note=document.getElementById("pnote");
  if(PG[i].note){note.textContent=PG[i].note;note.classList.add("show");}else{note.classList.remove("show");}
  render();
}
function setF(f,el){CF=f;document.querySelectorAll(".fc").forEach(c=>c.classList.remove("on"));el.classList.add("on");render();}
function render(){
  const pg=PG[CP];
  const iss=CF==="all"?pg.i:pg.i.filter(x=>x.s===CF);
  const tb=document.getElementById("itb");
  if(!iss.length){tb.innerHTML=\`<tr><td colspan="4" style="text-align:center;padding:28px;color:#6b7280">No issues match this filter for this page.</td></tr>\`;return;}
  tb.innerHTML=iss.map(x=>{
    const dClean=esc(x.d);
    return\`<tr><td>\${dClean}</td><td><span class="sb \${x.s}">\${x.s}</span></td><td><span class="wc">\${x.w}</span></td><td><span class="pb \${x.p}">\${x.p.charAt(0).toUpperCase()}</span> <span style="font-size:.76rem;color:#6b7280">\${x.p.charAt(0).toUpperCase()+x.p.slice(1)}</span></td></tr>\`;
  }).join("");
}
buildTabs();render();

// Highlight active nav on scroll
const sections=["summary","pour","findings","axe","pages","remediation","compliance"];
const navLinks=document.querySelectorAll("a.nav[href^='#']");
window.addEventListener("scroll",()=>{
  let cur="";
  sections.forEach(id=>{const el=document.getElementById(id);if(el&&el.getBoundingClientRect().top<160)cur=id;});
  navLinks.forEach(a=>{a.classList.toggle("on",a.getAttribute("href")==="#"+cur);});
},{passive:true});
</script>
</body>
</html>`;

  fs.writeFileSync(outputPath, html);
}

module.exports = { generateHtmlReport };
