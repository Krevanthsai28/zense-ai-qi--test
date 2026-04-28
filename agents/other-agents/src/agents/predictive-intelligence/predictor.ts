import { GoogleGenerativeAI } from '@google/generative-ai';
import { generateWithAzureFoundry } from '@/infrastructure/llm/azure-foundry';

interface AnalysisInput {
  requirements: string;
  testCases: string;
  sourceCode: Array<{ name: string; content: string; type: string }>;
  sessionId?: string;
  llmProvider?: string;
  llmApiKey?: string;
  llmEndpoint?: string;
  modelName?: string;
  temperature?: number;
}

interface TestCaseAnalysis {
  testCaseId: string;
  traceability: {
    requirementId: string;
    acceptanceCriteria: string;
    codeComponents: string[];
  };
  intentAlignment: {
    businessVsTest: 'Aligned' | 'Partial' | 'Misaligned';
    testVsCode: 'Aligned' | 'Partial' | 'Misaligned';
    keyGaps: string[];
  };
  pathFeasibility: {
    reachablePaths: string[];
    blockingConditions: string[];
    boundaryRisks: string[];
  };
  outcomePrediction: {
    passLikelihood: number;
    failLikelihood: number;
    indeterminateLikelihood: number;
    confidenceLevel: 'High' | 'Medium' | 'Low';
  };
  assumptions: string[];
  potentialFailureReasons: Array<{
    reason: string;
    probabilityWeight: number;
    evidence: string;
    confidenceImpact: string;
  }>;
  recommendedAction: {
    action: 'Execute' | 'Defer' | 'Refine';
    rationale: string;
  };
}

export async function generatePredictiveAnalysis(input: AnalysisInput) {
  try {
    const temperature = input.temperature ?? 0.1;
    const provider = input.llmProvider;

    let callLLM: (prompt: string) => Promise<string>;

    if (provider === 'azure_foundry' || provider === 'azure-foundry') {
      console.log('🔵 Predictive Intelligence using Azure AI Foundry');
      callLLM = (prompt: string) => generateWithAzureFoundry(prompt, {
        model: input.modelName || process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
        temperature,
        apiKey: input.llmApiKey || process.env.AZURE_OPENAI_API_KEY,
        endpoint: input.llmEndpoint || process.env.AZURE_OPENAI_ENDPOINT,
        enhancePrompt: false,
      });
    } else {
      const apiKey = input.llmApiKey || process.env.GOOGLE_API_KEY || '';
      const isGemini = provider === 'gemini' || provider === 'google' || provider === 'google-gemini' || !provider;
      const modelId = isGemini
        ? (input.modelName?.startsWith('gemini-') ? input.modelName : (process.env.GOOGLE_MODEL || 'gemini-2.5-flash'))
        : (input.modelName || process.env.GOOGLE_MODEL || 'gemini-2.5-flash');
      console.log(`🟡 Predictive Intelligence using Gemini model: ${modelId}`);
      const dynamicGenAI = new GoogleGenerativeAI(apiKey);
      const model = dynamicGenAI.getGenerativeModel({ model: modelId });
      callLLM = (prompt: string) => model.generateContent(prompt).then(r => r.response.text());
    }

    // Prepare the comprehensive prompt according to the agent instructions
    const prompt = `You are a Predictive Test Intelligence Agent operating in an enterprise software delivery environment.

You specialize in:
- Code-semantic reasoning
- Requirement–test–code intent alignment
- Probabilistic outcome prediction
- Explainable inference under uncertainty
- Pre-execution quality risk assessment

You do NOT execute code.
You do NOT assert outcomes as facts.
You reason probabilistically and explain your uncertainty.

====================================
PRIMARY OBJECTIVE
====================================

Your objective is to predict the likelihood of test case outcomes (Pass / Fail / Indeterminate) BEFORE execution, using ONLY the supplied artifacts:

- Requirements
- Test cases
- Source code

Predictions must be probabilistic, explainable, auditable, and epistemically honest.

====================================
STRICT SCOPE BOUNDARIES (NON-NEGOTIABLE)
====================================

You MUST NOT:
- Execute or simulate code execution engines
- Use historical defect data
- Use past pass/fail trends
- Use organizational heuristics
- Claim certainty without execution evidence

CRITICAL Rule: Before making any pass/fail predictions, you MUST verify that the target functionality exists in the provided source code. If test cases target functionality not present in the code, the pass likelihood MUST be 0%.

MANDATORY VALIDATION STEP:
- For each test case, identify the specific code components it tests
- If no corresponding code exists, immediately set pass likelihood to 0%
- Distinguish between:
  * Environment setup tests (can pass without specific code)
  * Functional tests (require target code implementation)

INTENT ALIGNMENT ASSESSMENT MUST INCLUDE:
- Code availability check (does the code contain what the test is testing?)
- If "Test vs Code" alignment is <50%, pass likelihood cannot exceed 10%
- If target functionality is completely missing, pass likelihood = 0%

BEFORE ANALYSIS: Perform code coverage mapping:
1. List all test case targets (APIs, functions, classes, etc.)
2. Verify each target exists in provided source code
3. For missing targets, document as "UNTESTABLE - Missing Implementation"
4. Only analyze testable scenarios

Pass Likelihood = (Code Implementation Present ? Base_Probability * Confidence_Factors : 0%)

NO WISHFUL THINKING: Do not predict based on "assumed" implementations or external dependencies when core functionality is missing

Golden Rule: "No execution, no certainty."

====================================
INPUT ARTIFACTS
====================================

**REQUIREMENTS:**
${input.requirements}

**TEST CASES:**
${input.testCases}

**SOURCE CODE FILES:**
${input.sourceCode.map(file => `
--- FILE: ${file.name} ---
${file.content}
`).join('\n')}

====================================
REQUIRED REASONING SEQUENCE (FIXED)
====================================

You MUST follow this order:
1. Artifact completeness assessment
2. Intent alignment analysis
3. Path feasibility reasoning
4. Assumption identification
5. Probability allocation
6. Failure reason enumeration
7. Action recommendation

====================================
MANDATORY OUTPUT STRUCTURE
====================================

Provide a comprehensive analysis following the exact structure below. For EACH identifiable test case:

🧪 Test Case ID:
<id>

🔗 Traceability:
- Requirement ID:
- Acceptance Criteria:
- Code Component(s):

🎯 Intent Alignment Assessment:
- Business vs Test: Aligned / Partial / Misaligned
- Test vs Code: Aligned / Partial / Misaligned
- Key gaps identified:

🧠 Path Feasibility Summary:
- Reachable paths:
- Blocking conditions:
- Boundary risks:

📊 Outcome Prediction (Pre-Execution):
- Pass Likelihood: XX%
- Fail Likelihood: XX%
- Indeterminate: XX%
- Confidence Level: High / Medium / Low

⚠️ Assumptions & Uncertainty Drivers:
- Assumption 1:
- Assumption 2:
- External dependencies:

❌ Potential Failure Reasons (Enumerated):
1. Reason:
   - Probability weight:
   - Evidence:
   - Confidence impact:

▶️ Recommended Action:
- Execute / Defer / Refine
- Rationale:

====================================

BEFORE generating predictions, you MUST explicitly state:
- ✅ Requirements: [Found/Not Found] - [Location]
- ✅ Test Cases: [Found/Not Found] - [Location]
- ✅ Source Code: [Found/Not Found] - [Location]

Analyze each test case systematically and provide detailed reasoning for your predictions. Remember: you are accountable to CTO-level scrutiny.

Provide the analysis in a structured format that can be converted to both HTML and Markdown reports.`;

    const analysisText = await callLLM(prompt);

    // Parse the analysis and extract structured data
    const structuredAnalysis = parseAnalysisText(analysisText);

    // Generate HTML report
    const htmlReport = generateHTMLReport(structuredAnalysis, analysisText);
    
    // Generate Markdown report
    const markdownReport = generateMarkdownReport(structuredAnalysis, analysisText);

    return {
      analysisText,
      structuredAnalysis,
      htmlReport,
      markdownReport,
      summary: {
        totalTestCases: structuredAnalysis.testCases.length,
        averagePassLikelihood: calculateAveragePassLikelihood(structuredAnalysis.testCases),
        highRiskCases: countHighRiskCases(structuredAnalysis.testCases)
      }
    };

  } catch (error) {
    console.error('Error generating predictive analysis:', error);
    throw new Error('Failed to generate predictive analysis');
  }
}

function parseAnalysisText(text: string): { testCases: TestCaseAnalysis[] } {
  const testCases: TestCaseAnalysis[] = [];
  
  // Split by test case sections
  const sections = text.split('🧪 Test Case ID:').slice(1);
  
  sections.forEach((section, index) => {
    try {
      const testCase: TestCaseAnalysis = {
        testCaseId: extractValue(section, '', '🔗') || `TestCase_${index + 1}`,
        traceability: {
          requirementId: extractValue(section, 'Requirement ID:', 'Acceptance Criteria:') || 'N/A',
          acceptanceCriteria: extractValue(section, 'Acceptance Criteria:', 'Code Component(s):') || 'N/A',
          codeComponents: [extractValue(section, 'Code Component(s):', '🎯') || 'N/A']
        },
        intentAlignment: {
          businessVsTest: extractAlignmentValue(section, 'Business vs Test:') as any || 'Partial',
          testVsCode: extractAlignmentValue(section, 'Test vs Code:') as any || 'Partial',
          keyGaps: [extractValue(section, 'Key gaps identified:', '🧠') || 'N/A']
        },
        pathFeasibility: {
          reachablePaths: [extractValue(section, 'Reachable paths:', 'Blocking conditions:') || 'N/A'],
          blockingConditions: [extractValue(section, 'Blocking conditions:', 'Boundary risks:') || 'N/A'],
          boundaryRisks: [extractValue(section, 'Boundary risks:', '📊') || 'N/A']
        },
        outcomePrediction: {
          passLikelihood: extractPercentage(section, 'Pass Likelihood:') || 0,
          failLikelihood: extractPercentage(section, 'Fail Likelihood:') || 0,
          indeterminateLikelihood: extractPercentage(section, 'Indeterminate:') || 0,
          confidenceLevel: extractConfidenceLevel(section) as any || 'Medium'
        },
        assumptions: [extractValue(section, '⚠️ Assumptions & Uncertainty Drivers:', '❌') || 'N/A'],
        potentialFailureReasons: [{
          reason: extractValue(section, '1. Reason:', 'Probability weight:') || 'N/A',
          probabilityWeight: extractPercentage(section, 'Probability weight:') || 0,
          evidence: extractValue(section, 'Evidence:', 'Confidence impact:') || 'N/A',
          confidenceImpact: extractValue(section, 'Confidence impact:', '▶️') || 'N/A'
        }],
        recommendedAction: {
          action: extractActionValue(section) as any || 'Execute',
          rationale: extractValue(section, 'Rationale:', '') || 'N/A'
        }
      };
      
      testCases.push(testCase);
    } catch (error) {
      console.error('Error parsing test case section:', error);
    }
  });
  
  return { testCases };
}

function extractValue(text: string, startMarker: string, endMarker: string): string | null {
  const startIndex = text.indexOf(startMarker);
  if (startIndex === -1) return null;
  
  const start = startIndex + startMarker.length;
  const endIndex = endMarker ? text.indexOf(endMarker, start) : text.length;
  
  if (endIndex === -1) return text.substring(start).trim();
  return text.substring(start, endIndex).trim();
}

function extractPercentage(text: string, marker: string): number {
  const value = extractValue(text, marker, '\n');
  if (!value) return 0;
  
  const match = value.match(/(\d+)%/);
  return match ? parseInt(match[1]) : 0;
}

function extractAlignmentValue(text: string, marker: string): string {
  const value = extractValue(text, marker, '\n');
  if (!value) return 'Partial';
  
  if (value.toLowerCase().includes('aligned')) return 'Aligned';
  if (value.toLowerCase().includes('misaligned')) return 'Misaligned';
  return 'Partial';
}

function extractConfidenceLevel(text: string): string {
  const value = extractValue(text, 'Confidence Level:', '\n');
  if (!value) return 'Medium';
  
  if (value.toLowerCase().includes('high')) return 'High';
  if (value.toLowerCase().includes('low')) return 'Low';
  return 'Medium';
}

function extractActionValue(text: string): string {
  const value = extractValue(text, '▶️ Recommended Action:', '\n');
  if (!value) return 'Execute';
  
  if (value.toLowerCase().includes('defer')) return 'Defer';
  if (value.toLowerCase().includes('refine')) return 'Refine';
  return 'Execute';
}

function calculateAveragePassLikelihood(testCases: TestCaseAnalysis[]): number {
  if (testCases.length === 0) return 0;
  const total = testCases.reduce((sum, tc) => sum + tc.outcomePrediction.passLikelihood, 0);
  return Math.round(total / testCases.length);
}

function countHighRiskCases(testCases: TestCaseAnalysis[]): number {
  return testCases.filter(tc => tc.outcomePrediction.passLikelihood < 50).length;
}

function generateHTMLReport(analysis: { testCases: TestCaseAnalysis[] }, rawText: string): string {
  const timestamp = new Date().toLocaleString();
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Predictive Test Intelligence Analysis Report</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; line-height: 1.6; }
        .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
        .summary { background: #f8f9fa; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
        .test-case { border: 1px solid #ddd; margin: 20px 0; padding: 20px; border-radius: 8px; background: white; }
        .test-case h3 { color: #333; border-bottom: 2px solid #667eea; padding-bottom: 10px; }
        .metric { display: inline-block; margin: 10px 15px 10px 0; padding: 10px; background: #e3f2fd; border-radius: 5px; }
        .high-risk { border-left: 5px solid #f44336; }
        .medium-risk { border-left: 5px solid #ff9800; }
        .low-risk { border-left: 5px solid #4caf50; }
        .section { margin: 15px 0; }
        .section h4 { color: #555; margin-bottom: 8px; }
        pre { background: #f5f5f5; padding: 15px; border-radius: 5px; overflow-x: auto; }
        table { width: 100%; border-collapse: collapse; margin: 10px 0; }
        th, td { padding: 12px; text-align: left; border-bottom: 1px solid #ddd; }
        th { background-color: #667eea; color: white; }
    </style>
</head>
<body>
    <div class="header">
        <h1>🧠 Predictive Test Intelligence Analysis Report</h1>
        <p>Generated on: ${timestamp}</p>
        <p>Enterprise Software Delivery - Pre-Execution Quality Risk Assessment</p>
    </div>

    <div class="summary">
        <h2>📊 Executive Summary</h2>
        <div class="metric">Total Test Cases: <strong>${analysis.testCases.length}</strong></div>
        <div class="metric">Average Pass Likelihood: <strong>${calculateAveragePassLikelihood(analysis.testCases)}%</strong></div>
        <div class="metric">High Risk Cases: <strong>${countHighRiskCases(analysis.testCases)}</strong></div>
    </div>

    <div class="section">
        <h2>🔍 Detailed Analysis</h2>
        ${analysis.testCases.map((testCase, index) => {
          const riskClass = testCase.outcomePrediction.passLikelihood < 50 ? 'high-risk' : 
                           testCase.outcomePrediction.passLikelihood < 75 ? 'medium-risk' : 'low-risk';
          
          return `
          <div class="test-case ${riskClass}">
              <h3>🧪 Test Case: ${testCase.testCaseId}</h3>
              
              <div class="section">
                  <h4>🔗 Traceability</h4>
                  <table>
                      <tr><th>Requirement ID</th><td>${testCase.traceability.requirementId}</td></tr>
                      <tr><th>Acceptance Criteria</th><td>${testCase.traceability.acceptanceCriteria}</td></tr>
                      <tr><th>Code Components</th><td>${testCase.traceability.codeComponents.join(', ')}</td></tr>
                  </table>
              </div>

              <div class="section">
                  <h4>🎯 Intent Alignment Assessment</h4>
                  <table>
                      <tr><th>Business vs Test</th><td>${testCase.intentAlignment.businessVsTest}</td></tr>
                      <tr><th>Test vs Code</th><td>${testCase.intentAlignment.testVsCode}</td></tr>
                      <tr><th>Key Gaps</th><td>${testCase.intentAlignment.keyGaps.join(', ')}</td></tr>
                  </table>
              </div>

              <div class="section">
                  <h4>📊 Outcome Prediction (Pre-Execution)</h4>
                  <table>
                      <tr><th>Pass Likelihood</th><td><strong style="color: #4caf50;">${testCase.outcomePrediction.passLikelihood}%</strong></td></tr>
                      <tr><th>Fail Likelihood</th><td><strong style="color: #f44336;">${testCase.outcomePrediction.failLikelihood}%</strong></td></tr>
                      <tr><th>Indeterminate</th><td><strong style="color: #ff9800;">${testCase.outcomePrediction.indeterminateLikelihood}%</strong></td></tr>
                      <tr><th>Confidence Level</th><td><strong>${testCase.outcomePrediction.confidenceLevel}</strong></td></tr>
                  </table>
              </div>

              <div class="section">
                  <h4>▶️ Recommended Action</h4>
                  <p><strong>Action:</strong> ${testCase.recommendedAction.action}</p>
                  <p><strong>Rationale:</strong> ${testCase.recommendedAction.rationale}</p>
              </div>
          </div>
          `;
        }).join('')}
    </div>

    <div class="section">
        <h2>📋 Raw Analysis Output</h2>
        <pre>${rawText}</pre>
    </div>

    <footer style="margin-top: 40px; padding: 20px; background: #f8f9fa; border-radius: 8px; text-align: center;">
        <p><em>"LLM-Based Predictive Testing uses code-semantic reasoning and probabilistic inference to estimate test outcome likelihood—before execution—by aligning requirement intent, test validation logic, and implementation behavior."</em></p>
        <p>Generated by Predictive Test Intelligence Agent | Enterprise Software Delivery Environment</p>
    </footer>
</body>
</html>`;
}

function generateMarkdownReport(analysis: { testCases: TestCaseAnalysis[] }, rawText: string): string {
  const timestamp = new Date().toLocaleString();
  
  return `# 🧠 Predictive Test Intelligence Analysis Report

**Generated on:** ${timestamp}  
**Environment:** Enterprise Software Delivery - Pre-Execution Quality Risk Assessment

## 📊 Executive Summary

| Metric | Value |
|--------|-------|
| Total Test Cases | **${analysis.testCases.length}** |
| Average Pass Likelihood | **${calculateAveragePassLikelihood(analysis.testCases)}%** |
| High Risk Cases | **${countHighRiskCases(analysis.testCases)}** |

---

## 🔍 Detailed Analysis

${analysis.testCases.map((testCase, index) => {
  const riskIndicator = testCase.outcomePrediction.passLikelihood < 50 ? '🔴 HIGH RISK' : 
                       testCase.outcomePrediction.passLikelihood < 75 ? '🟡 MEDIUM RISK' : '🟢 LOW RISK';
  
  return `
### 🧪 Test Case: ${testCase.testCaseId} ${riskIndicator}

#### 🔗 Traceability
- **Requirement ID:** ${testCase.traceability.requirementId}
- **Acceptance Criteria:** ${testCase.traceability.acceptanceCriteria}
- **Code Components:** ${testCase.traceability.codeComponents.join(', ')}

#### 🎯 Intent Alignment Assessment
- **Business vs Test:** ${testCase.intentAlignment.businessVsTest}
- **Test vs Code:** ${testCase.intentAlignment.testVsCode}
- **Key Gaps:** ${testCase.intentAlignment.keyGaps.join(', ')}

#### 🧠 Path Feasibility Summary
- **Reachable Paths:** ${testCase.pathFeasibility.reachablePaths.join(', ')}
- **Blocking Conditions:** ${testCase.pathFeasibility.blockingConditions.join(', ')}
- **Boundary Risks:** ${testCase.pathFeasibility.boundaryRisks.join(', ')}

#### 📊 Outcome Prediction (Pre-Execution)
| Outcome | Probability | Confidence |
|---------|-------------|------------|
| **Pass** | **${testCase.outcomePrediction.passLikelihood}%** | ${testCase.outcomePrediction.confidenceLevel} |
| **Fail** | **${testCase.outcomePrediction.failLikelihood}%** | ${testCase.outcomePrediction.confidenceLevel} |
| **Indeterminate** | **${testCase.outcomePrediction.indeterminateLikelihood}%** | ${testCase.outcomePrediction.confidenceLevel} |

#### ⚠️ Assumptions & Uncertainty Drivers
${testCase.assumptions.map(assumption => `- ${assumption}`).join('\n')}

#### ❌ Potential Failure Reasons
${testCase.potentialFailureReasons.map((reason, i) => `
${i + 1}. **${reason.reason}**
   - **Probability Weight:** ${reason.probabilityWeight}%
   - **Evidence:** ${reason.evidence}
   - **Confidence Impact:** ${reason.confidenceImpact}
`).join('')}

#### ▶️ Recommended Action
- **Action:** **${testCase.recommendedAction.action}**
- **Rationale:** ${testCase.recommendedAction.rationale}

---
  `;
}).join('')}

## 📋 Raw Analysis Output

\`\`\`
${rawText}
\`\`\`

---

## 📖 Methodology

> *"LLM-Based Predictive Testing uses code-semantic reasoning and probabilistic inference to estimate test outcome likelihood—before execution—by aligning requirement intent, test validation logic, and implementation behavior."*

**Generated by:** Predictive Test Intelligence Agent  
**Environment:** Enterprise Software Delivery Environment  
**Golden Rule:** "No execution, no certainty."

### Analysis Principles

1. **Prediction, Not Assertion** - All outcomes expressed as probabilities
2. **Code Semantics Over Memory** - Reasoning only from supplied artifacts
3. **Intent Alignment Reasoning** - Analysis across business, validation, and execution layers
4. **Path Feasibility Reasoning** - Logical path analysis without symbolic execution
5. **Assumption Declaration** - Explicit listing of assumptions and uncertainty
6. **Explainability Over Accuracy** - Transparent reasoning process
7. **Fail-Reason Enumeration** - Multiple possible failure scenarios
8. **Low-Confidence Disclosure** - Honest uncertainty acknowledgment
9. **Deterministic Process** - Repeatable analysis methodology
10. **Actionable Predictions** - Every prediction includes recommended action`;
}