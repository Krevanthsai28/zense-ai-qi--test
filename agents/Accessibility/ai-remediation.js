/**
 * AI-Powered Accessibility Features
 * Uses LLM for smart login detection, remediation suggestions, and executive summaries
 */

const { generate, parseJSON, isConfigured } = require('./llm');

// ═══════════════════════════════════════════════════════════════════════════════
// 1. SMART LOGIN DETECTION - Analyze HTML to find login form elements
// ═══════════════════════════════════════════════════════════════════════════════

const LOGIN_DETECTION_SYSTEM_PROMPT = `You are an expert web developer specializing in identifying login form elements on web pages.
Your task is to analyze HTML and identify the exact CSS selectors for login form elements.

You must return a JSON object with this exact structure:
{
  "usernameSelector": "CSS selector for username/email input",
  "passwordSelector": "CSS selector for password input", 
  "submitSelector": "CSS selector for submit button",
  "confidence": number between 0 and 1,
  "reasoning": "Brief explanation of why you chose these selectors"
}

Guidelines:
- Prefer unique selectors: id > name > data-testid > aria-label > type/class combinations
- For username: Look for email, username, user, login fields
- For password: Look for password, pass, pwd fields  
- For submit: Look for login, sign in, submit buttons
- If you can't find an element, use null for that selector
- Confidence should reflect how certain you are (1.0 = very certain, 0.5 = guessing)`;

/**
 * Use LLM to intelligently detect login form elements from page HTML
 */
async function detectLoginElements(pageHtml) {
  if (!isConfigured()) {
    console.log('[AI] LLM not configured, skipping smart login detection');
    return null;
  }

  try {
    // Truncate HTML to avoid token limits (keep form-related sections)
    const truncatedHtml = extractFormContext(pageHtml);
    
    const userPrompt = `Analyze this HTML and identify the login form elements:

\`\`\`html
${truncatedHtml}
\`\`\`

Return ONLY a valid JSON object with usernameSelector, passwordSelector, submitSelector, confidence, and reasoning.`;

    console.log('[AI] Analyzing page HTML for login elements...');
    const response = await generate(LOGIN_DETECTION_SYSTEM_PROMPT, userPrompt, {
      maxTokens: 1024,
      temperature: 0.1,
    });

    const result = parseJSON(response);
    console.log('[AI] Login detection result:', {
      confidence: result.confidence,
      reasoning: result.reasoning,
    });

    return result;
  } catch (err) {
    console.error('[AI] Login detection error:', err.message);
    return null;
  }
}

/**
 * Extract form-related HTML context to reduce token usage
 */
function extractFormContext(html) {
  // Try to extract just form elements and surrounding context
  const formMatch = html.match(/<form[\s\S]*?<\/form>/gi);
  if (formMatch && formMatch.length > 0) {
    return formMatch.join('\n').slice(0, 15000);
  }
  
  // Fallback: extract input/button elements with context
  const inputPattern = /<(?:input|button|select|textarea)[^>]*>/gi;
  const matches = html.match(inputPattern);
  if (matches) {
    return matches.join('\n').slice(0, 15000);
  }
  
  // Last resort: truncate entire HTML
  return html.slice(0, 15000);
}

// ═══════════════════════════════════════════════════════════════════════════════
// 2. REMEDIATION SUGGESTIONS - Generate AI-powered fix recommendations
// ═══════════════════════════════════════════════════════════════════════════════

const REMEDIATION_SYSTEM_PROMPT = `You are an accessibility expert specializing in WCAG compliance.
Your task is to provide specific, actionable remediation guidance for accessibility violations.

For each violation, provide:
1. A clear explanation of WHY this is an accessibility issue
2. The IMPACT on users with disabilities
3. Step-by-step instructions on HOW to fix it
4. Code examples showing the fix

Format your response as a JSON object:
{
  "explanation": "Why this is a problem",
  "impact": "How it affects users",
  "steps": ["Step 1", "Step 2", ...],
  "codeExample": {
    "before": "The problematic HTML",
    "after": "The fixed HTML"
  },
  "wcagCriteria": "Relevant WCAG success criteria",
  "priority": "critical|high|medium|low"
}`;

/**
 * Generate AI-powered remediation suggestions for a violation
 */
async function generateRemediation(violation) {
  if (!isConfigured()) {
    return getDefaultRemediation(violation);
  }

  try {
    const userPrompt = `Generate remediation guidance for this accessibility violation:

**Violation ID:** ${violation.id}
**Impact:** ${violation.impact}
**Description:** ${violation.description}
**Help:** ${violation.help}
**WCAG Tags:** ${violation.wcagTags?.join(', ') || 'N/A'}

**Affected HTML Examples:**
${violation.nodes?.slice(0, 3).map(n => n.html).join('\n') || 'N/A'}

Provide specific, actionable remediation guidance as JSON.`;

    console.log('[AI] Generating remediation for:', violation.id);
    const response = await generate(REMEDIATION_SYSTEM_PROMPT, userPrompt, {
      maxTokens: 2048,
      temperature: 0.3,
    });

    return parseJSON(response);
  } catch (err) {
    console.error('[AI] Remediation generation error:', err.message);
    return getDefaultRemediation(violation);
  }
}

/**
 * Generate remediation for multiple violations (batched)
 */
async function generateBatchRemediation(violations) {
  if (!isConfigured()) {
    return violations.map(v => ({ violationId: v.id, ...getDefaultRemediation(v) }));
  }

  // Process in batches to avoid rate limits
  const results = [];
  const batchSize = 5;
  
  for (let i = 0; i < violations.length; i += batchSize) {
    const batch = violations.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (v) => {
        const remediation = await generateRemediation(v);
        return { violationId: v.id, ...remediation };
      })
    );
    results.push(...batchResults);
  }

  return results;
}

/**
 * Default remediation when LLM is not available
 */
function getDefaultRemediation(violation) {
  return {
    explanation: violation.description,
    impact: `This ${violation.impact} issue affects users who rely on assistive technologies.`,
    steps: [violation.help],
    codeExample: null,
    wcagCriteria: violation.wcagTags?.find(t => t.match(/wcag\d+/)) || 'WCAG 2.1',
    priority: violation.impact === 'critical' ? 'critical' : 
              violation.impact === 'serious' ? 'high' : 
              violation.impact === 'moderate' ? 'medium' : 'low',
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// 3. EXECUTIVE SUMMARY - Generate natural language audit summaries
// ═══════════════════════════════════════════════════════════════════════════════

const SUMMARY_SYSTEM_PROMPT = `You are an accessibility consultant writing an executive summary for stakeholders.
Your summary should be professional, clear, and actionable.

Structure your response as JSON:
{
  "headline": "One-line summary (max 100 chars)",
  "overallStatus": "passed|needs-work|critical",
  "summary": "2-3 paragraph executive summary",
  "keyFindings": ["Finding 1", "Finding 2", ...],
  "topPriorities": ["Priority 1", "Priority 2", "Priority 3"],
  "recommendations": ["Recommendation 1", "Recommendation 2", ...],
  "complianceStatement": "Statement about WCAG compliance status"
}`;

/**
 * Generate an executive summary of the audit results
 */
async function generateExecutiveSummary(auditReport) {
  if (!isConfigured()) {
    return getDefaultSummary(auditReport);
  }

  try {
    const { summary, pages, projectName, websiteUrl, wcagLevel } = auditReport;
    
    const userPrompt = `Generate an executive summary for this accessibility audit:

**Project:** ${projectName}
**Website:** ${websiteUrl}
**WCAG Level:** ${wcagLevel.toUpperCase()}

**Summary Statistics:**
- Pages Audited: ${summary.totalPages}
- Total Violations: ${summary.totalViolations}
- Unique Issues: ${summary.uniqueViolations}
- Pass Rate: ${summary.passRate}%

**Severity Breakdown:**
- Critical: ${summary.severityCounts?.critical || 0}
- Serious: ${summary.severityCounts?.serious || 0}
- Moderate: ${summary.severityCounts?.moderate || 0}
- Minor: ${summary.severityCounts?.minor || 0}

**POUR Category Breakdown:**
- Perceivable: ${summary.pourCounts?.perceivable || 0}
- Operable: ${summary.pourCounts?.operable || 0}
- Understandable: ${summary.pourCounts?.understandable || 0}
- Robust: ${summary.pourCounts?.robust || 0}

**Top Issues:**
${summary.topIssues?.slice(0, 5).map(i => `- ${i.description} (${i.count} occurrences)`).join('\n') || 'None'}

Generate a professional executive summary suitable for presentation to stakeholders.`;

    console.log('[AI] Generating executive summary...');
    const response = await generate(SUMMARY_SYSTEM_PROMPT, userPrompt, {
      maxTokens: 2048,
      temperature: 0.4,
    });

    return parseJSON(response);
  } catch (err) {
    console.error('[AI] Summary generation error:', err.message);
    return getDefaultSummary(auditReport);
  }
}

/**
 * Default summary when LLM is not available
 */
function getDefaultSummary(auditReport) {
  const { summary, projectName, wcagLevel } = auditReport;
  const criticalCount = summary.severityCounts?.critical || 0;
  const seriousCount = summary.severityCounts?.serious || 0;
  
  let overallStatus = 'passed';
  if (criticalCount > 0) overallStatus = 'critical';
  else if (seriousCount > 0 || summary.passRate < 80) overallStatus = 'needs-work';

  return {
    headline: `${projectName}: ${summary.totalViolations} accessibility issues found`,
    overallStatus,
    summary: `The accessibility audit of ${projectName} against ${wcagLevel.toUpperCase()} standards found ${summary.totalViolations} violations across ${summary.totalPages} pages. The overall pass rate is ${summary.passRate}%.`,
    keyFindings: [
      `${summary.totalViolations} total accessibility issues identified`,
      `${criticalCount} critical and ${seriousCount} serious issues require immediate attention`,
      `Pass rate of ${summary.passRate}% against ${wcagLevel.toUpperCase()} criteria`,
    ],
    topPriorities: summary.topIssues?.slice(0, 3).map(i => i.description) || [],
    recommendations: [
      'Address critical and serious issues first',
      'Implement automated accessibility testing in CI/CD pipeline',
      'Conduct manual testing with assistive technologies',
    ],
    complianceStatement: summary.passRate >= 95 
      ? `The website substantially meets ${wcagLevel.toUpperCase()} requirements.`
      : `The website does not yet meet ${wcagLevel.toUpperCase()} requirements. Remediation is needed.`,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// 4. CODE FIX GENERATION - Generate actual code fixes for issues
// ═══════════════════════════════════════════════════════════════════════════════

const CODE_FIX_SYSTEM_PROMPT = `You are an expert frontend developer specializing in accessible HTML, CSS, and JavaScript.
Your task is to generate complete, production-ready code fixes for accessibility violations.

For each violation, provide:
1. The corrected HTML/CSS/JS code
2. Explanation of the changes
3. Testing guidance to verify the fix

Format your response as JSON:
{
  "fixes": [
    {
      "original": "Original problematic code",
      "fixed": "Corrected accessible code",
      "language": "html|css|javascript",
      "explanation": "What was changed and why",
      "testingTips": "How to verify this fix works"
    }
  ],
  "additionalNotes": "Any extra context or best practices"
}

Guidelines:
- Preserve existing functionality
- Use semantic HTML where possible
- Include ARIA attributes only when necessary
- Follow WCAG 2.1 AA guidelines
- Make minimal changes to achieve compliance`;

/**
 * Generate code fixes for accessibility violations
 */
async function generateCodeFixes(violation) {
  if (!isConfigured()) {
    return getDefaultCodeFix(violation);
  }

  try {
    const userPrompt = `Generate code fixes for this accessibility violation:

**Violation:** ${violation.id}
**Impact:** ${violation.impact}
**Description:** ${violation.description}
**Help:** ${violation.help}
**Help URL:** ${violation.helpUrl}

**Problematic HTML:**
${violation.nodes?.slice(0, 5).map(n => `\`\`\`html\n${n.html}\n\`\`\``).join('\n\n') || 'N/A'}

**Failure Summary:**
${violation.nodes?.[0]?.failureSummary || 'N/A'}

Generate production-ready code fixes as JSON.`;

    console.log('[AI] Generating code fixes for:', violation.id);
    const response = await generate(CODE_FIX_SYSTEM_PROMPT, userPrompt, {
      maxTokens: 4096,
      temperature: 0.2,
    });

    return parseJSON(response);
  } catch (err) {
    console.error('[AI] Code fix generation error:', err.message);
    return getDefaultCodeFix(violation);
  }
}

/**
 * Generate code fixes for multiple violations
 */
async function generateBatchCodeFixes(violations) {
  if (!isConfigured()) {
    return violations.map(v => ({ violationId: v.id, ...getDefaultCodeFix(v) }));
  }

  const results = [];
  for (const violation of violations.slice(0, 10)) { // Limit to 10 to manage API calls
    const fixes = await generateCodeFixes(violation);
    results.push({ violationId: violation.id, ...fixes });
  }
  return results;
}

/**
 * Default code fix when LLM is not available
 */
function getDefaultCodeFix(violation) {
  return {
    fixes: violation.nodes?.slice(0, 3).map(node => ({
      original: node.html,
      fixed: `<!-- Fix needed: ${violation.help} -->\n${node.html}`,
      language: 'html',
      explanation: violation.help,
      testingTips: `Test with screen reader and keyboard navigation. See: ${violation.helpUrl}`,
    })) || [],
    additionalNotes: `Refer to ${violation.helpUrl} for detailed remediation guidance.`,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════════

module.exports = {
  // Login detection
  detectLoginElements,
  
  // Remediation
  generateRemediation,
  generateBatchRemediation,
  
  // Executive summary
  generateExecutiveSummary,
  
  // Code fixes
  generateCodeFixes,
  generateBatchCodeFixes,
  
  // Utility
  isLLMConfigured: isConfigured,
};
