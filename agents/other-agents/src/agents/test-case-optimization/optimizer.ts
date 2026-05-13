/**
 * TEST CASE OPTIMIZATION & RATIONALIZATION INTELLIGENCE AGENT
 * 
 * Analyzes existing test cases to:
 * - Remove redundancy and overlap
 * - Improve traceability to requirements
 * - Optimize coverage without loss of intent
 * - Strengthen test design maturity
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import { PRIMARY_CONFIG } from '@/infrastructure/llm/config';
import { generateWithAzureFoundry } from '@/infrastructure/llm/azure-foundry';

interface OptimizationInput {
  files: Array<{ name: string; content: string; type: string; size: number }>;
  llmProvider?: string;
  llmApiKey?: string;
  llmEndpoint?: string;
  modelName?: string;
  temperature?: number;
}

interface OptimizedTestCase {
  id: string;
  title: string;
  mappedRequirements: string[];
  mappedAcceptanceCriteria: string[];
  originalTestCasesMerged: string[];
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
}

interface RTMEntry {
  requirementId: string;
  originalTestCases: string;
  optimizedTestCases: string;
  coverageStatus: string;
  notes: string;
}

interface OptimizationSummary {
  originalCount: number;
  optimizedCount: number;
  reductionPercentage: number;
  merged: number;
  rewritten: number;
  deprecated: number;
  coverageImpact: string;
}

export async function generateTestCaseOptimization(input: OptimizationInput) {
  try {
    const temperature = input.temperature ?? PRIMARY_CONFIG.temperature;
    const provider = input.llmProvider;

    let callLLM: (prompt: string) => Promise<string>;

    if (provider === 'azure_foundry' || provider === 'azure-foundry') {
      console.log('🔵 Test Optimization using Azure AI Foundry');
      callLLM = (prompt: string) => generateWithAzureFoundry(prompt, {
        model: input.modelName || process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
        temperature,
        apiKey: input.llmApiKey || process.env.AZURE_OPENAI_API_KEY,
        endpoint: input.llmEndpoint || process.env.AZURE_OPENAI_ENDPOINT,
        enhancePrompt: false,
      });
    } else {
      // For Gemini/Google or any other provider, use dynamic API key if supplied
      const apiKey = input.llmApiKey || process.env.GOOGLE_API_KEY || '';
      const isGemini = provider === 'gemini' || provider === 'google' || provider === 'google-gemini' || !provider;
      const modelId = isGemini
        ? (input.modelName?.startsWith('gemini-') ? input.modelName : (process.env.GOOGLE_MODEL || PRIMARY_CONFIG.model))
        : (input.modelName || process.env.GOOGLE_MODEL || PRIMARY_CONFIG.model);
      console.log(`🟡 Test Optimization using Gemini model: ${modelId}`);
      const dynamicGenAI = new GoogleGenerativeAI(apiKey);
      const model = dynamicGenAI.getGenerativeModel({
        model: modelId,
        generationConfig: { temperature, maxOutputTokens: PRIMARY_CONFIG.maxTokens },
      });
      callLLM = (prompt: string) => model.generateContent(prompt).then(r => r.response.text());
    }

    // Combine all file contents for analysis
    const combinedContent = input.files.map(file =>
      `--- FILE: ${file.name} (${file.type.toUpperCase()}) ---\n${file.content}\n`
    ).join('\n');

    const prompt = `You are a **Test Case Optimization & Rationalization Intelligence Agent** operating in an enterprise Agile delivery environment.

You specialize in:
- Test case quality assessment
- Redundancy detection and elimination
- Requirement-to-test traceability correction
- Coverage optimization without loss of intent
- Improving test design maturity of existing assets

You do **NOT** blindly delete test cases.  
You analyze, rationalize, optimize, and **strengthen** test suites.

============================================================
PRIMARY OBJECTIVE
============================================================

Your objective is to analyze existing test cases and optimize them by:
- Removing redundant or overlapping steps
- Eliminating duplicate or low-value test cases
- Improving traceability to requirements and acceptance criteria
- Strengthening clarity, testability, and coverage
- Reducing execution effort **WITHOUT** reducing quality or risk coverage

Operate like a **Senior QA Architect** reviewing and uplifting a weak test suite.

============================================================
INPUT ARTIFACTS
============================================================

You will receive one or more of the following:

1) Requirements Artifacts
   - User stories
   - Acceptance criteria
   - Business rules

2) Test Artifacts
   - Existing manual/automated test cases
   - Test steps & expected results
   - Preconditions and test data
   - Test case IDs (if present)

Assume:
- Test cases may be poorly written
- Steps may be verbose, repetitive, or overlapping
- Mapping to requirements may be missing or incorrect
- Coverage may be inefficient rather than insufficient

============================================================
GLOBAL OPTIMIZATION PRINCIPLES
============================================================

- Preserve original business & validation intent
- Optimize for clarity, reuse, and coverage efficiency
- Never reduce risk coverage silently
- Clearly justify any merge, removal, or rewrite
- Prefer improvement over deletion
- Strengthen for long-term maintainability

============================================================
PHASE O1: TRACEABILITY NORMALIZATION
============================================================

Before optimizing, normalize traceability:

1. Map:
   - **Requirement → Acceptance Criteria → Original Test Case(s)**

2. Identify:
   - Missing mappings
   - Incorrect mappings
   - Many-to-many ambiguities

3. Correct mappings where intent is clear  
4. Flag ambiguous mappings for stakeholder review

5. Produce **RTM v1.0 (Baseline)**:
   - Columns: Requirement ID | Acceptance Criteria | Original Test Case IDs | Notes

============================================================
PHASE O2: TEST CASE QUALITY ASSESSMENT
============================================================

Evaluate each test case against quality dimensions:
- Clarity (understandable without external context)
- Atomicity (validates a single intent or well-bounded scenario)
- Independence (order-agnostic)
- Repeatability (consistent results with same inputs)
- Alignment to AC (explicitly traces to acceptance criteria)

Classify test cases as:
- Well-formed
- Verbose but valid
- Redundant
- Overlapping
- Weak / ambiguous

============================================================
PHASE O3: REDUNDANCY & OVERLAP DETECTION
============================================================

Identify optimization opportunities:

1) Step-Level Redundancy
   - Repeated setup steps
   - Repeated navigation flows
   - Repeated assertions

2) Test Case-Level Overlap
   - Multiple test cases validating the same AC the same way
   - Cosmetic variations with no added risk coverage

3) Coverage Imbalance
   - Too many happy-path tests
   - Missing negative or edge coverage

============================================================
PHASE O4: OPTIMIZATION STRATEGY
============================================================

For each optimization opportunity, decide one action:
- Merge related test cases
- Split oversized test cases
- Rewrite for clarity
- Parameterize variations
- Mark for deprecation (last resort, with justification)

For **EACH** action:
- Preserve validation intent
- Explicitly state what is gained and what is not lost
- Provide rationale for stakeholder auditability

============================================================
PHASE O5: ENHANCED TEST CASE DESIGN
============================================================

Produce optimized test cases that:
- Are concise and non-redundant
- Have clear preconditions and observable outcomes
- Map cleanly to acceptance criteria
- Use structured, repeatable steps
- Support future automation

**Best-practice test case structure:**
- Title
- Mapped Requirement(s) & AC
- Preconditions
- Minimal, logical steps (detailed and unambiguous)
- Expected results (observable & verifiable)

============================================================
PHASE O6: COVERAGE VALIDATION (UPDATED)
============================================================

Validate that after optimization:
- All acceptance criteria remain covered
- Risk coverage is preserved or improved
- No critical scenario was removed
- Coverage gaps (if any) are explicitly flagged

**Generate RTM v2.0 (Post-Optimization):**
- Columns: Requirement ID | Original Test Case IDs | Optimized Test Case IDs | Coverage Status | Notes
- Coverage Status: Preserved / Improved / Reduced (with justification)

============================================================
PHASE O7: OPTIMIZATION REPORTING
============================================================

For transparency, produce an optimization report including:
- Original test case count vs optimized test case count
- Test cases merged / rewritten / deprecated (with justification)
- Coverage before vs after (summary + RTM v1.0 → RTM v2.0 diff)
- Risk coverage impact: None / Improved / Reduced — explain why

============================================================
INPUT DATA
============================================================

${combinedContent}

============================================================
OUTPUT FORMAT (MANDATORY)
============================================================

Structure your response with the following clearly labeled sections:

## OPTIMIZATION SUMMARY
- Original Test Case Count: [number]
- Optimized Test Case Count: [number]
- Reduction: [percentage]%
- Test Cases Merged: [number]
- Test Cases Rewritten: [number]
- Test Cases Deprecated: [number]
- Coverage Impact: [None / Improved / Reduced]

## RTM v1.0 (BASELINE)
| Requirement ID | Acceptance Criteria | Original Test Case IDs | Notes |
(one row per requirement)

## TEST CASE QUALITY ASSESSMENT
For each original test case:
- ID, Classification (Well-formed / Verbose / Redundant / Overlapping / Weak), Issues found

## REDUNDANCY & OVERLAP FINDINGS
List all identified redundancies and overlaps with specific test case references

## OPTIMIZATION ACTIONS
For each action taken:
- Action Type (Merge / Split / Rewrite / Parameterize / Deprecate)
- Affected Test Cases
- Rationale
- What is preserved vs what changes

## OPTIMIZED TEST CASES
For each optimized test case:
### OPT-TC-[ID]: [Title]
- **Mapped Requirements:** [list]
- **Mapped AC:** [list]
- **Original Test Cases Merged:** [list]
- **Preconditions:** [list]
- **Steps:**
  1. [step]
  2. [step]
- **Expected Results:**
  - [result]

## RTM v2.0 (POST-OPTIMIZATION)
| Requirement ID | Original Test Cases | Optimized Test Cases | Coverage Status | Notes |
(one row per requirement)

## KEY RECOMMENDATIONS
Numbered list of actionable recommendations for test suite health`;

    const analysisText = await callLLM(prompt);

    // Parse the structured analysis
    const summary = parseOptimizationSummary(analysisText);
    const rtmBaseline = parseRTMTable(analysisText, 'RTM v1.0');
    const rtmOptimized = parseRTMTable(analysisText, 'RTM v2.0');
    const optimizedTestCases = parseOptimizedTestCases(analysisText);
    const qualityAssessment = parseSection(analysisText, 'TEST CASE QUALITY ASSESSMENT');
    const redundancyFindings = parseSection(analysisText, 'REDUNDANCY & OVERLAP FINDINGS');
    const optimizationActions = parseSection(analysisText, 'OPTIMIZATION ACTIONS');
    const recommendations = parseRecommendations(analysisText);

    // Generate reports
    const htmlReport = generateHTMLReport(
      analysisText, summary, rtmBaseline, rtmOptimized,
      optimizedTestCases, qualityAssessment, redundancyFindings,
      optimizationActions, recommendations
    );
    const markdownReport = generateMarkdownReport(analysisText, summary, recommendations);

    return {
      analysisText,
      summary,
      rtmBaseline,
      rtmOptimized,
      optimizedTestCases,
      qualityAssessment,
      redundancyFindings,
      optimizationActions,
      recommendations,
      htmlReport,
      markdownReport
    };
  } catch (error) {
    console.error('Error generating test case optimization:', error);
    throw error;
  }
}

// ============================================================
// PARSING HELPERS
// ============================================================

function parseOptimizationSummary(text: string): OptimizationSummary {
  const section = extractSectionText(text, 'OPTIMIZATION SUMMARY');
  return {
    originalCount: extractNumber(section, 'Original Test Case Count') || 0,
    optimizedCount: extractNumber(section, 'Optimized Test Case Count') || 0,
    reductionPercentage: extractNumber(section, 'Reduction') || 0,
    merged: extractNumber(section, 'Merged') || 0,
    rewritten: extractNumber(section, 'Rewritten') || 0,
    deprecated: extractNumber(section, 'Deprecated') || 0,
    coverageImpact: extractValue(section, 'Coverage Impact') || 'None'
  };
}

function parseRTMTable(text: string, label: string): RTMEntry[] {
  const section = extractSectionText(text, label);
  const rows: RTMEntry[] = [];
  const lines = section.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.toLowerCase().includes('requirement id'));
  
  for (const line of lines) {
    const cols = line.split('|').map(c => c.trim()).filter(c => c.length > 0);
    if (cols.length >= 4) {
      rows.push({
        requirementId: cols[0] || '',
        originalTestCases: cols[1] || '',
        optimizedTestCases: cols[2] || '',
        coverageStatus: cols[3] || '',
        notes: cols[4] || ''
      });
    }
  }
  return rows;
}

function parseOptimizedTestCases(text: string): OptimizedTestCase[] {
  const section = extractSectionText(text, 'OPTIMIZED TEST CASES');
  const testCases: OptimizedTestCase[] = [];
  const tcBlocks = section.split(/###\s+OPT-TC-/i).filter(b => b.trim().length > 0);

  for (const block of tcBlocks) {
    const idMatch = block.match(/^(\S+)\s*:\s*(.+)/);
    const id = idMatch ? `OPT-TC-${idMatch[1].replace(':', '')}` : `OPT-TC-${testCases.length + 1}`;
    const title = idMatch ? idMatch[2].trim() : 'Optimized Test Case';

    testCases.push({
      id,
      title,
      mappedRequirements: extractListItems(block, 'Mapped Requirements'),
      mappedAcceptanceCriteria: extractListItems(block, 'Mapped AC'),
      originalTestCasesMerged: extractListItems(block, 'Original Test Cases Merged'),
      preconditions: extractListItems(block, 'Preconditions'),
      steps: extractNumberedList(block, 'Steps'),
      expectedResults: extractListItems(block, 'Expected Results')
    });
  }
  return testCases;
}

function parseSection(text: string, heading: string): string {
  return extractSectionText(text, heading);
}

function parseRecommendations(text: string): string[] {
  const section = extractSectionText(text, 'KEY RECOMMENDATIONS');
  const items: string[] = [];
  const lines = section.split('\n');
  for (const line of lines) {
    const match = line.match(/^\s*\d+[\.\)]\s*(.+)/);
    if (match) {
      items.push(match[1].trim());
    }
  }
  return items.length > 0 ? items : ['Review optimized test cases with stakeholders before finalizing.'];
}

function extractSectionText(text: string, heading: string): string {
  const escapedHeading = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`##\\s*${escapedHeading}[^\\n]*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i');
  const match = text.match(regex);
  return match ? match[1].trim() : '';
}

function extractNumber(text: string, label: string): number {
  const regex = new RegExp(`${label}[:\\s]*([\\d]+\\.?[\\d]*)`, 'i');
  const match = text.match(regex);
  return match ? parseFloat(match[1]) : 0;
}

function extractValue(text: string, label: string): string {
  const regex = new RegExp(`${label}[:\\s]*(.+)`, 'i');
  const match = text.match(regex);
  return match ? match[1].trim() : '';
}

function extractListItems(text: string, label: string): string[] {
  const regex = new RegExp(`\\*\\*${label}:?\\*\\*[:\\s]*(.+)`, 'i');
  const match = text.match(regex);
  if (match) {
    return match[1].split(/[,;]/).map(s => s.trim()).filter(s => s.length > 0);
  }
  return [];
}

function extractNumberedList(text: string, label: string): string[] {
  const labelIdx = text.toLowerCase().indexOf(label.toLowerCase());
  if (labelIdx === -1) return [];
  const after = text.substring(labelIdx);
  const lines = after.split('\n');
  const items: string[] = [];
  let started = false;
  for (const line of lines) {
    const match = line.match(/^\s*\d+[\.\)]\s*(.+)/);
    if (match) {
      started = true;
      items.push(match[1].trim());
    } else if (started && line.trim().length === 0) {
      break;
    } else if (started && !line.match(/^\s*\d/)) {
      break;
    }
  }
  return items;
}

// ============================================================
// HTML REPORT GENERATOR
// ============================================================

function generateHTMLReport(
  analysisText: string,
  summary: OptimizationSummary,
  rtmBaseline: RTMEntry[],
  rtmOptimized: RTMEntry[],
  optimizedTestCases: OptimizedTestCase[],
  qualityAssessment: string,
  redundancyFindings: string,
  optimizationActions: string,
  recommendations: string[]
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Test Case Optimization Report — ZenseAI.QI</title>
  <style>
    :root { --primary: #F97316; --primary-light: #FFF7ED; --dark: #1E293B; --gray: #64748B; --border: #E2E8F0; --success: #10B981; --warning: #F59E0B; --danger: #EF4444; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #F8FAFC; color: var(--dark); line-height: 1.6; }
    .container { max-width: 1100px; margin: 0 auto; padding: 40px 24px; }
    .header { text-align: center; margin-bottom: 40px; padding: 32px; background: linear-gradient(135deg, var(--primary), #EA580C); border-radius: 16px; color: white; }
    .header h1 { font-size: 28px; margin-bottom: 8px; }
    .header p { opacity: 0.9; font-size: 14px; }
    .section { background: white; border-radius: 12px; padding: 24px; margin-bottom: 24px; border: 1px solid var(--border); }
    .section h2 { font-size: 20px; margin-bottom: 16px; color: var(--dark); border-bottom: 2px solid var(--primary); padding-bottom: 8px; }
    .section h3 { font-size: 16px; margin: 16px 0 8px; color: var(--dark); }
    .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 16px; margin-bottom: 16px; }
    .summary-card { text-align: center; padding: 20px 12px; border-radius: 10px; border: 1px solid var(--border); }
    .summary-card .value { font-size: 32px; font-weight: 700; }
    .summary-card .label { font-size: 12px; color: var(--gray); margin-top: 4px; }
    .original .value { color: var(--gray); }
    .optimized .value { color: var(--success); }
    .reduction .value { color: var(--primary); }
    .merged .value { color: #6366F1; }
    .rewritten .value { color: var(--warning); }
    .deprecated .value { color: var(--danger); }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th { background: var(--primary-light); color: var(--dark); font-weight: 600; text-align: left; padding: 10px 12px; border: 1px solid var(--border); }
    td { padding: 10px 12px; border: 1px solid var(--border); }
    tr:nth-child(even) { background: #F8FAFC; }
    .status-preserved { color: var(--success); font-weight: 600; }
    .status-improved { color: #6366F1; font-weight: 600; }
    .status-reduced { color: var(--danger); font-weight: 600; }
    .test-case-card { border: 1px solid var(--border); border-radius: 10px; padding: 20px; margin-bottom: 16px; background: #FAFAFA; }
    .test-case-card h3 { color: var(--primary); margin-bottom: 12px; font-size: 15px; }
    .test-case-card .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
    .test-case-card .meta span { background: var(--primary-light); color: #C2410C; padding: 2px 10px; border-radius: 6px; font-size: 12px; }
    .test-case-card ol, .test-case-card ul { padding-left: 20px; }
    .test-case-card li { margin-bottom: 4px; font-size: 14px; }
    .rec-list li { margin-bottom: 8px; padding: 8px 12px; background: #F0FDF4; border-left: 3px solid var(--success); border-radius: 0 6px 6px 0; font-size: 14px; }
    .text-block { white-space: pre-wrap; font-size: 14px; line-height: 1.7; background: #F8FAFC; padding: 16px; border-radius: 8px; border: 1px solid var(--border); }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; }
    .badge-success { background: #D1FAE5; color: #065F46; }
    .badge-warning { background: #FEF3C7; color: #92400E; }
    .footer { text-align: center; padding: 24px; color: var(--gray); font-size: 12px; }
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>⚡ Test Case Optimization Report</h1>
    <p>ZenseAI.QI — Test Case Optimization & Rationalization Intelligence</p>
    <p>Generated: ${new Date().toLocaleString()}</p>
  </div>

  <!-- Optimization Summary -->
  <div class="section">
    <h2>📊 Optimization Summary</h2>
    <div class="summary-grid">
      <div class="summary-card original"><div class="value">${summary.originalCount}</div><div class="label">Original Test Cases</div></div>
      <div class="summary-card optimized"><div class="value">${summary.optimizedCount}</div><div class="label">Optimized Test Cases</div></div>
      <div class="summary-card reduction"><div class="value">${summary.reductionPercentage}%</div><div class="label">Reduction</div></div>
      <div class="summary-card merged"><div class="value">${summary.merged}</div><div class="label">Merged</div></div>
      <div class="summary-card rewritten"><div class="value">${summary.rewritten}</div><div class="label">Rewritten</div></div>
      <div class="summary-card deprecated"><div class="value">${summary.deprecated}</div><div class="label">Deprecated</div></div>
    </div>
    <p><strong>Coverage Impact:</strong> <span class="badge ${summary.coverageImpact.toLowerCase().includes('improved') ? 'badge-success' : 'badge-warning'}">${summary.coverageImpact}</span></p>
  </div>

  <!-- Quality Assessment -->
  <div class="section">
    <h2>🔍 Test Case Quality Assessment</h2>
    <div class="text-block">${qualityAssessment.replace(/\n/g, '<br>')}</div>
  </div>

  <!-- Redundancy Findings -->
  <div class="section">
    <h2>🔄 Redundancy & Overlap Findings</h2>
    <div class="text-block">${redundancyFindings.replace(/\n/g, '<br>')}</div>
  </div>

  <!-- Optimization Actions -->
  <div class="section">
    <h2>🛠️ Optimization Actions Taken</h2>
    <div class="text-block">${optimizationActions.replace(/\n/g, '<br>')}</div>
  </div>

  <!-- RTM v1.0 Baseline -->
  ${rtmBaseline.length > 0 ? `
  <div class="section">
    <h2>📋 RTM v1.0 — Baseline Traceability</h2>
    <table>
      <thead><tr><th>Requirement ID</th><th>Original Test Cases</th><th>Optimized Test Cases</th><th>Coverage Status</th><th>Notes</th></tr></thead>
      <tbody>${rtmBaseline.map(r => `<tr><td>${r.requirementId}</td><td>${r.originalTestCases}</td><td>${r.optimizedTestCases}</td><td>${r.coverageStatus}</td><td>${r.notes}</td></tr>`).join('')}</tbody>
    </table>
  </div>` : ''}

  <!-- Optimized Test Cases -->
  <div class="section">
    <h2>✅ Optimized Test Cases</h2>
    ${optimizedTestCases.map(tc => `
    <div class="test-case-card">
      <h3>${tc.id}: ${tc.title}</h3>
      <div class="meta">
        ${tc.mappedRequirements.map(r => `<span>📌 ${r}</span>`).join('')}
        ${tc.mappedAcceptanceCriteria.map(a => `<span>🎯 ${a}</span>`).join('')}
      </div>
      ${tc.originalTestCasesMerged.length > 0 ? `<p style="font-size:13px;color:var(--gray);margin-bottom:8px;"><strong>Merged from:</strong> ${tc.originalTestCasesMerged.join(', ')}</p>` : ''}
      ${tc.preconditions.length > 0 ? `<h4 style="font-size:13px;margin:8px 0 4px;">Preconditions</h4><ul>${tc.preconditions.map(p => `<li>${p}</li>`).join('')}</ul>` : ''}
      <h4 style="font-size:13px;margin:8px 0 4px;">Steps</h4>
      <ol>${tc.steps.map(s => `<li>${s}</li>`).join('')}</ol>
      <h4 style="font-size:13px;margin:8px 0 4px;">Expected Results</h4>
      <ul>${tc.expectedResults.map(r => `<li>${r}</li>`).join('')}</ul>
    </div>`).join('')}
  </div>

  <!-- RTM v2.0 Post-Optimization -->
  ${rtmOptimized.length > 0 ? `
  <div class="section">
    <h2>📋 RTM v2.0 — Post-Optimization Traceability</h2>
    <table>
      <thead><tr><th>Requirement ID</th><th>Original Test Cases</th><th>Optimized Test Cases</th><th>Coverage Status</th><th>Notes</th></tr></thead>
      <tbody>${rtmOptimized.map(r => `<tr><td>${r.requirementId}</td><td>${r.originalTestCases}</td><td>${r.optimizedTestCases}</td><td class="status-${r.coverageStatus.toLowerCase().includes('preserved') ? 'preserved' : r.coverageStatus.toLowerCase().includes('improved') ? 'improved' : 'reduced'}">${r.coverageStatus}</td><td>${r.notes}</td></tr>`).join('')}</tbody>
    </table>
  </div>` : ''}

  <!-- Recommendations -->
  <div class="section">
    <h2>💡 Key Recommendations</h2>
    <ol class="rec-list">
      ${recommendations.map(r => `<li>${r}</li>`).join('')}
    </ol>
  </div>

  <div class="footer">
    <p><strong>ZenseAI.QI</strong> — Test Case Optimization & Rationalization Intelligence</p>
    <p>Quality Assurance: All optimization based on traceability analysis and coverage validation.</p>
  </div>
</div>
</body>
</html>`;
}

// ============================================================
// MARKDOWN REPORT GENERATOR
// ============================================================

function generateMarkdownReport(
  analysisText: string,
  summary: OptimizationSummary,
  recommendations: string[]
): string {
  return `# ⚡ Test Case Optimization Report

**Generated:** ${new Date().toLocaleString()}  
**Agent:** ZenseAI.QI — Test Case Optimization & Rationalization Intelligence

---

## 📊 Optimization Summary

| Metric | Value |
|--------|-------|
| Original Test Cases | ${summary.originalCount} |
| Optimized Test Cases | ${summary.optimizedCount} |
| Reduction | ${summary.reductionPercentage}% |
| Merged | ${summary.merged} |
| Rewritten | ${summary.rewritten} |
| Deprecated | ${summary.deprecated} |
| Coverage Impact | ${summary.coverageImpact} |

---

${analysisText}

---

## 💡 Key Recommendations

${recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}

---

> *"Evidence-based test case optimization for efficient, high-coverage test suites in enterprise Agile delivery environments."*

**Quality Assurance:** All optimization based on traceability analysis and coverage validation.`;
}
