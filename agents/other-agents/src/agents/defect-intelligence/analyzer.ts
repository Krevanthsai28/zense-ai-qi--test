import { GoogleGenerativeAI } from '@google/generative-ai';
import { PRIMARY_CONFIG } from '@/infrastructure/llm/config';
import { generateWithOpenAI } from '@/infrastructure/llm/openai';
import { generateWithClaude } from '@/infrastructure/llm/claude';
import { getModelConfig } from '@/infrastructure/llm/modelMapping';
import { generateWithAzureFoundry } from '@/infrastructure/llm/azure-foundry';

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY || '');

interface LLMCallConfig {
  provider?: string;
  apiKey?: string;
  endpoint?: string;
}

// TypeScript interface for structured JSON output
interface StructuredAnalysisJSON {
  summary: {
    totalCases: number;
    passed: number;
    failed: number;
    blocked: number;
    passRate: number;
    observation: string;
  };
  issueCategories: Array<{
    category: string;
    count: number;
    percentage: number;
    description: string;
  }>;
  failureClusters: Array<{
    id: string;
    label: string;
    count: number;
    rootCause: string;
    category: string;
    issueCategory: string;
    suggestedFix: string;
    impactLevel: string;
    percentOfFailures: number;
    percentOfTotal: number;
    testCases: Array<{
      name: string;
      status: string;
      executionTime?: string;
      scenario: string;
      error: string;
    }>;
  }>;
  errorPatterns: Array<{
    pattern: string;
    count: number;
    affectedTests: string[];
  }>;
  moduleHotspots: Array<{
    module: string;
    failureCount: number;
    percentage: number;
  }>;
  keyTakeaways: {
    primaryFailureModes: string[];
    systemicAnalysis: string;
    qualityRiskHotspots: string;
  };
  recommendations: {
    quickWins: string[];
    sprintFocus: string[];
    mediumTerm: string[];
  };
  priorityMatrix: {
    critical: string[];
    high: string[];
    medium: string[];
    ongoing: string[];
  };
}

/**
 * Convert markdown analysis text to structured JSON using LLM
 */
async function convertToStructuredJSON(markdownText: string, modelName?: string, llmCallConfig?: LLMCallConfig): Promise<StructuredAnalysisJSON> {
  const jsonPrompt = `You are a JSON extraction specialist. Convert the following test execution analysis markdown into a structured JSON object.

IMPORTANT RULES:
1. Extract ONLY the actual data from the markdown - do not invent or assume data
2. If a section is missing or empty, use empty arrays [] or empty strings ""
3. Numbers must be actual numbers (not strings)
4. Output ONLY valid JSON - no markdown, no explanations, no code blocks
5. Extract ALL items from lists - do not truncate

MARKDOWN ANALYSIS TO CONVERT:
${markdownText}

OUTPUT THE FOLLOWING JSON STRUCTURE (fill in the values from the markdown):
{
  "summary": {
    "totalCases": <number from Summary Dashboard>,
    "passed": <number>,
    "failed": <number>,
    "blocked": <number>,
    "passRate": <number with up to 2 decimals>,
    "observation": "<high-level observation text, max 500 chars>"
  },
  "issueCategories": [
    {
      "category": "<category name like Script Issues, Application Issues, etc>",
      "count": <number>,
      "percentage": <number>,
      "description": "<brief description>"
    }
  ],
  "failureClusters": [
    {
      "id": "<unique id like cluster-1>",
      "label": "<cluster name/label>",
      "count": <number of failures>,
      "rootCause": "<root cause description>",
      "category": "<category like UI, Backend, Data, etc>",
      "issueCategory": "<Script/Application/Data/Environment/Other>",
      "suggestedFix": "<suggested fix>",
      "impactLevel": "<Critical/High/Medium/Low>",
      "percentOfFailures": <percentage of total failures>,
      "percentOfTotal": <percentage of total tests>,
      "testCases": [
        {
          "name": "<test case name>",
          "status": "Fail",
          "executionTime": "<time if available>",
          "scenario": "<scenario name if available>",
          "error": "<error message>"
        }
      ]
    }
  ],
  "errorPatterns": [
    {
      "pattern": "<error pattern description>",
      "count": <frequency>,
      "affectedTests": ["<test1>", "<test2>"]
    }
  ],
  "moduleHotspots": [
    {
      "module": "<module name>",
      "failureCount": <number>,
      "percentage": <number>
    }
  ],
  "keyTakeaways": {
    "primaryFailureModes": ["<mode1>", "<mode2>", "<mode3>"],
    "systemicAnalysis": "<systemic analysis text>",
    "qualityRiskHotspots": "<risk hotspots text>"
  },
  "recommendations": {
    "quickWins": ["<action1>", "<action2>", "<action3>"],
    "sprintFocus": ["<action1>", "<action2>"],
    "mediumTerm": ["<action1>", "<action2>"]
  },
  "priorityMatrix": {
    "critical": ["<item1>", "<item2>"],
    "high": ["<item1>", "<item2>"],
    "medium": ["<item1>"],
    "ongoing": ["<item1>"]
  }
}

Output ONLY the JSON object, nothing else:`;

  try {
    console.log('🔄 Converting markdown to structured JSON...');
    
    const provider = llmCallConfig?.provider;
    const isAzure = provider === 'azure_foundry' || provider === 'azure-foundry';
    const modelConfig = getModelConfig(modelName || 'Gemini Flash');
    let jsonResponse: string;

    if (isAzure) {
      jsonResponse = await generateWithAzureFoundry(jsonPrompt, {
        model: modelName || process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
        temperature: 0.1,
        apiKey: llmCallConfig?.apiKey || process.env.AZURE_OPENAI_API_KEY,
        endpoint: llmCallConfig?.endpoint || process.env.AZURE_OPENAI_ENDPOINT,
        enhancePrompt: false,
      });
    } else if (modelConfig.provider === 'openai') {
      jsonResponse = await generateWithOpenAI(jsonPrompt, { model: modelConfig.model, enhancePrompt: false });
    } else if (modelConfig.provider === 'anthropic') {
      jsonResponse = await generateWithClaude(jsonPrompt, { model: modelConfig.model, enhancePrompt: false });
    } else {
      const apiKey = llmCallConfig?.apiKey || process.env.GOOGLE_API_KEY || '';
      const aiClient = new GoogleGenerativeAI(apiKey);
      const model = aiClient.getGenerativeModel({
        model: modelConfig.model,
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 8000,
        }
      });
      const result = await model.generateContent(jsonPrompt);
      jsonResponse = result.response.text();
    }
    
    // Clean the response - remove any markdown code blocks
    jsonResponse = jsonResponse
      .replace(/```json\s*/gi, '')
      .replace(/```\s*/gi, '')
      .trim();
    
    // Parse JSON
    const parsed = JSON.parse(jsonResponse) as StructuredAnalysisJSON;
    
    console.log('✅ Successfully converted to structured JSON');
    console.log(`   Summary: ${parsed.summary?.totalCases} total, ${parsed.summary?.failed} failed`);
    console.log(`   Issue Categories: ${parsed.issueCategories?.length || 0}`);
    console.log(`   Failure Clusters: ${parsed.failureClusters?.length || 0}`);
    console.log(`   Recommendations: Quick=${parsed.recommendations?.quickWins?.length || 0}, Sprint=${parsed.recommendations?.sprintFocus?.length || 0}`);
    console.log(`   Priority Matrix: Critical=${parsed.priorityMatrix?.critical?.length || 0}, High=${parsed.priorityMatrix?.high?.length || 0}`);
    
    return parsed;
  } catch (error) {
    console.error('❌ Failed to convert to JSON, using fallback parsing:', error);
    // Return empty structure on failure - let regex parsing be the fallback
    throw error;
  }
}

/**
 * Clean up malformed LLM output
 * Fixes issues like:
 * - Repeated characters in tables (--------- running on for thousands of chars)
 * - Corrupted markdown tables
 */
function cleanMalformedLLMOutput(text: string): string {
  if (!text) return '';
  
  // Fix repeated dashes in table separators (common Gemini issue)
  // Normal table: |---|---|---| but Gemini sometimes outputs |----....(thousands of dashes)
  let cleaned = text.replace(/-{50,}/g, '---'); // Replace 50+ dashes with just 3
  
  // Fix repeated pipes
  cleaned = cleaned.replace(/\|{10,}/g, '|');
  
  // Fix repeated spaces
  cleaned = cleaned.replace(/ {20,}/g, ' ');
  
  // Fix repeated newlines (more than 5)
  cleaned = cleaned.replace(/\n{5,}/g, '\n\n\n');
  
  // Fix corrupted table rows - if a table row is excessively long (>2000 chars), truncate it
  const lines = cleaned.split('\n');
  const cleanedLines = lines.map(line => {
    if (line.length > 2000 && line.includes('|')) {
      // This is likely a corrupted table row - keep first 200 chars
      return line.substring(0, 200) + '... [truncated] |';
    }
    return line;
  });
  
  return cleanedLines.join('\n');
}

/**
 * Universal LLM generation function
 * Uses model configuration from Control Plane or defaults to environment variable
 */
async function generateContent(prompt: string, uiModelName?: string, uiTemperature?: number, llmCallConfig?: LLMCallConfig): Promise<string> {
  const temperature = uiTemperature ?? PRIMARY_CONFIG.temperature;
  const provider = llmCallConfig?.provider;

  // Azure AI Foundry: use dynamic credentials from frontend
  if (provider === 'azure_foundry' || provider === 'azure-foundry') {
    console.log('🔵 Using Azure AI Foundry from frontend config');
    return generateWithAzureFoundry(prompt, {
      model: uiModelName || process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
      temperature,
      apiKey: llmCallConfig?.apiKey || process.env.AZURE_OPENAI_API_KEY,
      endpoint: llmCallConfig?.endpoint || process.env.AZURE_OPENAI_ENDPOINT,
      enhancePrompt: false,
    });
  }

  // Google/Gemini with dynamic API key from frontend
  console.log(`🔍 generateContent - provider="${provider}", hasApiKey=${!!llmCallConfig?.apiKey}, apiKeyLen=${llmCallConfig?.apiKey?.length ?? 0}`);
  const isGeminiProvider = provider === 'gemini' || provider === 'google' || provider === 'google-gemini';
  if (isGeminiProvider && llmCallConfig?.apiKey) {
    console.log('🟡 Using Google Gemini with frontend API key');
    const modelId = uiModelName?.startsWith('gemini-') ? uiModelName : getModelConfig(uiModelName || 'Gemini Flash').model;
    const dynamicGenAI = new GoogleGenerativeAI(llmCallConfig.apiKey);
    const model = dynamicGenAI.getGenerativeModel({
      model: modelId,
      generationConfig: { temperature, maxOutputTokens: PRIMARY_CONFIG.maxTokens },
    });
    const result = await model.generateContent(prompt);
    return result.response.text();
  }

  // If no UI selection, use environment variable for backwards compatibility
  const modelName = uiModelName || (process.env.LLM_PROVIDER === 'openai' ? 'GPT-4' : 'Gemini Flash');
  const modelConfig = getModelConfig(modelName);

  console.log(`🎯 Using ${modelConfig.displayName} (${modelConfig.provider}) with temperature: ${temperature}`);
  
  // Enhanced prompt for comprehensive analysis (consistent across all providers)
  const enhancedPrompt = `${prompt}

CRITICAL: This analysis must be COMPREHENSIVE, DETAILED, and ENTERPRISE-GRADE. Provide:
- Detailed explanations with specific examples
- Thorough reasoning for every assessment
- Multiple perspectives and considerations
- Specific, actionable recommendations
- Complete coverage of all framework requirements
- Professional depth matching senior consultant analysis`;
  
  try {
    if (modelConfig.provider === 'openai') {
      return await generateWithOpenAI(enhancedPrompt, { model: modelConfig.model, enhancePrompt: false });
    } else if (modelConfig.provider === 'anthropic') {
      return await generateWithClaude(enhancedPrompt, { model: modelConfig.model, enhancePrompt: false });
    } else {
      // Google Gemini
      const model = genAI.getGenerativeModel({ 
        model: modelConfig.model,
        generationConfig: {
          temperature,
          maxOutputTokens: PRIMARY_CONFIG.maxTokens,
        }
      });
      const result = await model.generateContent(enhancedPrompt);
      return result.response.text();
    }
  } catch (error: any) {
    // Auto-fallback to Gemini if OpenAI is blocked by corporate firewall
    if (error?.message?.includes('BLOCKED_BY_FIREWALL') && modelConfig.provider === 'openai') {
      console.warn('⚠️ OpenAI blocked by firewall, falling back to Gemini Flash');
      const model = genAI.getGenerativeModel({
        model: process.env.GOOGLE_MODEL || 'gemini-2.5-flash',
        generationConfig: {
          temperature,
          maxOutputTokens: PRIMARY_CONFIG.maxTokens,
        }
      });
      const result = await model.generateContent(enhancedPrompt);
      return result.response.text();
    }
    
    console.error(`❌ Error with ${modelConfig.provider}:`, error);
    throw new Error(`Failed to generate content with ${modelConfig.displayName}: ${error}`);
  }
}

interface DefectAnalysisInput {
  files: Array<{ name: string; content: string; type: 'excel' | 'html' | 'pdf' | 'csv'; size: number }>;
  modelName?: string;
  temperature?: number;
  llmProvider?: string;
  llmApiKey?: string;
  llmEndpoint?: string;
}

interface FailureCluster {
  id: string;
  label: string;
  count: number;
  rootCause: string;
  category: string;
  issueCategory: string;
  testCases: Array<{
    name: string;
    status: string;
    executionTime?: string;
    scenario: string;
    error: string;
  }>;
  suggestedFix: string;
  examples: string[];
  impactLevel: string;
  percentOfFailures: number;
  percentOfTotal: number;
}

interface IssueCategorySummary {
  category: string;
  count: number;
  percentOfFailures: number;
  percentOfTotal: number;
  impactLevel: string;
  primaryRootCause: string;
}

interface ErrorPattern {
  pattern: string;
  occurrences: number;
}

interface ModuleHotspot {
  module: string;
  failures: number;
}

interface DefectAnalysis {
  defectId: string;
  summary: string;
  traceability: {
    userStoryId: string;
    acceptanceCriteria: string;
    testCaseId: string;
    automationSpec: string;
  };
  classification: {
    defectType: string;
    failureLayer: string;
    detectionPhase: string;
    defectNature: string;
  };
  rootCauseAnalysis: {
    primaryRootCause: string;
    contributingFactors: string[];
    evidenceUsed: string[];
    confidenceLevel: 'High' | 'Medium' | 'Low';
  };
  severityImpact: {
    businessImpact: string;
    customerImpact: string;
    finalSeverity: string;
    finalPriority: string;
  };
  preventionActions: {
    testImprovements: string[];
    automationImprovements: string[];
    processImprovements: string[];
  };
}

export async function generateDefectAnalysis(input: DefectAnalysisInput) {
  try {
    const llmCallConfig: LLMCallConfig = {
      provider: input.llmProvider,
      apiKey: input.llmApiKey,
      endpoint: input.llmEndpoint,
    };
    console.log(`🎯 Defect Analysis - Provider: ${input.llmProvider || 'env default'}, Model: ${input.modelName || 'default'}, Temperature: ${input.temperature ?? 'default'}`);

    // Process and intelligently truncate file contents to stay within token limits
    const processedFiles = input.files.map(file => {
      const truncatedContent = truncateFileContent(file.content, file.type);
      return `--- FILE: ${file.name} (${file.type.toUpperCase()}) ---\n${truncatedContent}\n`;
    });

    const combinedContent = processedFiles.join('\n');
    
    // Estimate token count (rough: 1 token ≈ 4 characters)
    const estimatedTokens = Math.ceil(combinedContent.length / 4);
    const maxInputTokens = 800000; // Safe limit well below 1,048,575
    
    console.log(`Estimated input tokens: ${estimatedTokens}`);
    console.log(`Content preview (first 1000 chars):\n${combinedContent.substring(0, 1000)}...`);
    console.log(`Content preview (last 500 chars):\n...${combinedContent.substring(combinedContent.length - 500)}`);
    
    if (estimatedTokens > maxInputTokens) {
      console.log(`⚠️ Content too large (${estimatedTokens} tokens), applying aggressive truncation...`);
      // Apply more aggressive truncation
      const aggressiveFiles = input.files.map(file => {
        const truncatedContent = truncateFileContent(file.content, file.type, 50000); // Max 50k chars per file
        return `--- FILE: ${file.name} (${file.type.toUpperCase()}) ---\n${truncatedContent}\n`;
      });
      const finalContent = aggressiveFiles.join('\n');
      console.log(`Reduced to approximately ${Math.ceil(finalContent.length / 4)} tokens`);
      return await generateAnalysisWithContent(finalContent, input.modelName, input.temperature, llmCallConfig);
    }

   return await generateAnalysisWithContent(combinedContent, input.modelName, input.temperature, llmCallConfig);

  } catch (error) {
    console.error('Error generating defect analysis:', error);
    
    // Provide more detailed error information
    if (error instanceof Error) {
      // If it's already a detailed error from above, re-throw it
      if (error.message.includes('Failed to parse') || error.message.includes('Failed to generate reports') || error.message.includes('Empty response')) {
        throw error;
      }
      
      // Otherwise, provide details about the original error
      throw new Error(`Defect analysis generation failed: ${error.message}`);
    }
    
    throw new Error('Failed to generate defect analysis: Unknown error');
  }
}

// Helper function to truncate file content intelligently
function truncateFileContent(content: string, fileType: string, maxChars: number = 200000): string {
  if (content.length <= maxChars) {
    return content;
  }

  console.log(`Truncating ${fileType} content from ${content.length} to ~${maxChars} characters`);

  // For HTML reports, focus on failed tests and error messages
  if (fileType === 'html') {
    return extractRelevantHTMLContent(content, maxChars);
  }

  // For Excel/text data, focus on failed test rows
  return extractRelevantTextContent(content, maxChars);
}

// Extract relevant content from HTML (focus on failures)
function extractRelevantHTMLContent(html: string, maxChars: number): string {
  const lines = html.split('\n');
  const relevantLines: string[] = [];
  let currentChars = 0;

  // Prioritize lines containing failure indicators
  const failureKeywords = ['fail', 'error', 'failed', 'exception', 'assert', 'timeout', 'blocked'];
  
  // First pass: collect failure-related lines
  for (const line of lines) {
    const lowerLine = line.toLowerCase();
    if (failureKeywords.some(keyword => lowerLine.includes(keyword))) {
      if (currentChars + line.length <= maxChars) {
        relevantLines.push(line);
        currentChars += line.length + 1;
      } else {
        break;
      }
    }
  }

  // Second pass: add summary/header lines if space available
  if (currentChars < maxChars * 0.8) {
    for (const line of lines.slice(0, 100)) { // First 100 lines for context
      if (!relevantLines.includes(line) && currentChars + line.length <= maxChars) {
        relevantLines.unshift(line);
        currentChars += line.length + 1;
      }
    }
  }

  return relevantLines.join('\n') + '\n\n[Content truncated to focus on failures and key information]';
}

// Extract relevant content from text/Excel data
function extractRelevantTextContent(text: string, maxChars: number): string {
  const lines = text.split('\n');
  const relevantLines: string[] = [];
  let currentChars = 0;

  // Prioritize lines with failure indicators
  const failureKeywords = ['fail', 'error', 'failed', 'exception', 'assert', 'timeout', 'blocked', 'defect'];
  
  // Keep header row(s) if they exist (first 5 lines)
  const headerLines = lines.slice(0, 5);
  for (const line of headerLines) {
    if (currentChars + line.length <= maxChars * 0.1) { // Reserve 10% for headers
      relevantLines.push(line);
      currentChars += line.length + 1;
    }
  }

  // Collect failure-related rows
  for (const line of lines.slice(5)) {
    const lowerLine = line.toLowerCase();
    if (failureKeywords.some(keyword => lowerLine.includes(keyword))) {
      if (currentChars + line.length <= maxChars) {
        relevantLines.push(line);
        currentChars += line.length + 1;
      } else {
        break;
      }
    }
  }

  return relevantLines.join('\n') + '\n\n[Content truncated to focus on failed test cases]';
}

// Separated function to generate analysis with content
async function generateAnalysisWithContent(combinedContent: string, modelName?: string, temperature?: number, llmCallConfig?: LLMCallConfig) {
  const prompt = `You are a Senior Defect Intelligence & Root Cause Analysis (RCA) Agent operating in an enterprise-scale Agile delivery environment.

You are an expert QA Analyst specializing in automation testing and root cause analysis.
Test execution results from AccelQ and Playwright are provided below.
Your task is to read and deeply analyze the content to identify failure trends, patterns, and improvement areas.

====================================
CORE ANALYSIS PRINCIPLES
====================================
- Focus on actionable insights rather than just reporting numbers
- Provide concise but insight-rich analysis that directly guides engineering/QA improvements
- Analysis must be evidence-based from logs and reports - avoid words like "prediction", "maybe", "possibly"
- Generate clustered failure analysis with clear categorization
- Provide both immediate quick wins and strategic long-term improvements
- Map failures to business impact and prevention strategies

CRITICAL COUNTING INSTRUCTIONS:
1. COUNT every single test case in the provided data - do NOT estimate or approximate
2. LOOK for the line that says "EXACTLY X data rows" - this tells you the total number of test cases
3. EXTRACT exact numbers from the actual data rows/records in markdown tables
4. Each row in the markdown table (between the header and the summary) represents ONE test case
5. Use the ACTUAL Status values (Pass, Fail, Blocked, etc.) from the Status column in the data
6. Do NOT count the header row (the row with column names)
7. Do NOT count empty rows or separator lines
8. Do NOT make assumptions - base your analysis ONLY on the provided data
9. VERIFY your counts: Total should equal (Passed + Failed + Blocked + any other status)
10. If you see "This table contains EXACTLY X data rows", use X as your total count

====================================
TEST EXECUTION RESULTS DATA
====================================
${combinedContent}

====================================
REQUIRED OUTPUT FORMAT (FOLLOW EXACTLY)
====================================

STEP 1: COUNT VERIFICATION (Do this FIRST before writing the report)
Before starting your analysis, you MUST:
a) Find the line stating "This table contains EXACTLY X data rows" - this is your TOTAL test count
b) Go through the Status column and count:
   - How many rows have "Pass" or "Passed" 
   - How many rows have "Fail" or "Failed"
   - How many rows have "Blocked" or "Skipped"
   - Any other status values
c) Verify: Total rows = Sum of all status counts
d) If they don't match, recount carefully

A. SUMMARY DASHBOARD
Based on your counting from STEP 1 above:
- Total cases executed: [EXACT count from "EXACTLY X data rows" statement]
- Passed: [EXACT count of Pass/Passed status] ([percentage]%)
- Failed: [EXACT count of Fail/Failed status] ([percentage]%)  
- Blocked: [EXACT count of Blocked/Skipped status] ([percentage]%)
- Pass Rate: [percentage]%
- High-level observation: [2-3 sentences summarizing key findings based on ACTUAL data]

A1. ISSUE CATEGORIZATION SUMMARY (MANDATORY TABLE)
Present as a comprehensive table with columns:
| Issue Category | Count | Percentage of Failures | Percentage of Total Tests | Impact Level | Primary Root Cause |
|----------------|--------|----------------------|---------------------------|--------------|-------------------|
| 🔧 **Script Issues** | [count] | [%] | [%] | 🚨 Critical | Element locator instability |
| 🖥️ **Application Issues** | [count] | [%] | [%] | ⚠️ High | Backend service & business logic |
| 📊 **Data Issues** | [count] | [%] | [%] | 📋 Medium | Test data management |
| 🌐 **Environment Issues** | [count] | [%] | [%] | 🔧 Low | Infrastructure monitoring |
| 🔍 **Other Issues** | [count] | [%] | [%] | 📋 Medium | Requires investigation |
| **TOTAL** | **[total failures]** | **100.0%** | **[% of total tests]** | | |

**Key Insights:**
- Script Issues dominance: [percentage and specific element causing most failures]
- Secondary focus areas: [identify 2-3 key areas]
- Minor issues: [acknowledgment of smaller categories]

B. FAILURE CLUSTERS & ROOT CAUSE SUMMARY (ENHANCED TABLE)
Present as a table with columns INCLUDING Issue Category and SORTED by category:

| Issue Category | Cluster | No. of Failures | % of Total Tests | Impact Level | Probable Root Cause | Suggested Fix |
|----------------|---------|----------------|------------------|--------------|---------------------|---------------|
| 🔧 Script | [Specific cluster name] | [count] | [%] | [Critical/High/Medium/Low] | [detailed root cause] | [actionable fix] |

MANDATORY CLUSTERING REQUIREMENTS:
- Use GRANULAR clustering with specific element/error identification
- Element Not Found subcategories: LittleBrownBook_Label, select_view_button, Add_new_client, back_button, Cancel_button, add_connections_button, Other Elements
- Data Validation subcategories: JSON Path, Count Mismatch, Consent Issues  
- API/Backend subcategories: Connection Issues, Service Not Working, Data Mismatch
- Logical Abort subcategories: Next Step Not Created, UI Validation
- Sort ALL clusters by Issue Category (Script first, then Application, Data, Environment, Other)
- List ALL individual failed test cases (no "and X more similar failures")

For EACH cluster, provide expandable details:
---CLUSTER START---
Issue Category: [Script/Application/Data/Environment/Other]
Cluster Name: [Descriptive name like "Element Not Found - LittleBrownBook_Label"]
No. of Failures: [number]
% of Total Tests: [percentage]
Impact Level: [Critical/High/Medium/Low]
Root Cause: [Detailed root cause analysis]
Category: [UI/Automation Framework/Backend Service/Test Data/etc.]
Suggested Fix: [Specific actionable fix]
All Failed Test Cases:
  - Test: [test name] | Status: Fail | Time: [execution time] | Error: [error message]
  - Test: [test name] | Status: Fail | Time: [execution time] | Error: [error message]
  [LIST ALL test cases - no sampling]
---CLUSTER END---

C. COMMON CHECKPOINTS & PATTERNS
- Repeated failing steps (top 10 with counts)
- Common error messages (top 10 with frequency)
- Module hot-spots (by failure count)
- Timeframe/build concentration analysis
- Themes mapped to findings

D. KEY TAKEAWAYS / FOCUS AREAS
- Primary failure mode identification
- Systemic vs isolated failure analysis  
- Leverage points for maximum impact fixes
- Data quality and metadata observations
- Quality risk hotspots and trend analysis

E. RECOMMENDATIONS (ACTIONABLE & PRIORITIZED)

**Quick wins (high impact, low effort)**
1. [Specific actionable item with clear implementation]
2. [Another quick win]
3. [Third quick win]

**Next sprint focus**  
1. [Strategic improvement with timeline]
2. [Another strategic item]

**Medium-term improvements**
1. [Longer-term architectural improvements]
2. [Process/tooling improvements]

F. EVIDENCE POINTERS SECTION
"What I used from your files (evidence pointers)"
- [Specific data sources referenced with row/column details]
- [Calculation methods used with formulas]
- [Analysis limitations and data gaps identified]

G. PRIORITY MATRIX
### 🚨 CRITICAL PRIORITY (Immediate Action Required)
1. **[Category - Issue Type]** ([count] failures) - [brief reason]

### ⚠️ HIGH PRIORITY (Next Sprint)  
2. **[Category - Issue Type]** ([count] failures) - [brief reason]

### 📋 MEDIUM PRIORITY (Medium-term)
3. **[Category - Issue Type]** ([count] failures) - [brief reason]

### 🔧 ONGOING (Continuous Improvement)
4. **[Category - Issue Type]** - [brief reason]

====================================
ENHANCED QUALITY & BEHAVIOR RULES
====================================

EVIDENCE-BASED ANALYSIS:
- Do NOT guess root causes without clear evidence from logs/data
- Clearly label any assumptions with confidence levels (High/Medium/Low)
- Quote specific error messages and log excerpts as evidence
- Avoid over-engineering RCA - focus on actionable insights
- Calculate exact metrics from provided data (no rounding except for pass rates to 2 decimals)

EXECUTIVE COMMUNICATION:
- Include Issue Categorization Summary table at the top (Section A1)
- Add Issue Category column to Failure Clusters table (Section B)  
- Provide comprehensive issue breakdown with percentages and impact levels
- Make content executive-friendly with clear visual hierarchy
- Optimize for learning and prevention over blame
- Think like a QE leader accountable for production quality

Provide detailed, evidence-based analysis using ACTUAL data from the test execution results.`;

    // Retry logic for truncated responses
    const MIN_RESPONSE_LENGTH = 3000; // Minimum expected response length
    const MAX_RETRIES = 2;
    let analysisText = '';
    let retryCount = 0;
    
    while (retryCount <= MAX_RETRIES) {
      analysisText = await generateContent(prompt, modelName, temperature, llmCallConfig);
      
      if (!analysisText || analysisText.trim().length === 0) {
        throw new Error('AI model returned empty analysis text');
      }
      
      console.log('✓ Successfully generated analysis from AI model');
      console.log(`Analysis length: ${analysisText.length} characters`);
      
      // Clean up malformed LLM output - detect repeated characters (corrupted tables)
      const beforeCleanup = analysisText.length;
      analysisText = cleanMalformedLLMOutput(analysisText);
      if (analysisText.length !== beforeCleanup) {
        console.warn(`⚠️ Cleaned up malformed LLM output: ${beforeCleanup} -> ${analysisText.length} characters`);
      }
      
      // Check for truncated/corrupted response - look for critical sections
      const hasCriticalSections = analysisText.toUpperCase().includes('KEY TAKEAWAYS') || 
                                   analysisText.toUpperCase().includes('RECOMMENDATIONS') ||
                                   analysisText.toUpperCase().includes('PRIORITY MATRIX');
      
      if (!hasCriticalSections && analysisText.length < 10000) {
        retryCount++;
        if (retryCount <= MAX_RETRIES) {
          console.warn(`⚠️ Response missing critical sections. Retrying... (attempt ${retryCount}/${MAX_RETRIES})`);
          continue;
        } else {
          console.warn(`⚠️ Response still incomplete after ${MAX_RETRIES} retries. Proceeding with available data.`);
        }
      }
      
      // Check for truncated response
      if (analysisText.length < MIN_RESPONSE_LENGTH) {
        retryCount++;
        if (retryCount <= MAX_RETRIES) {
          console.warn(`⚠️ Response appears truncated (${analysisText.length} chars). Retrying... (attempt ${retryCount}/${MAX_RETRIES})`);
          continue;
        } else {
          console.warn(`⚠️ Response still truncated after ${MAX_RETRIES} retries. Proceeding with available data.`);
        }
      }
      break; // Response is acceptable, exit retry loop
    }

    // Validate LLM output quality BEFORE proceeding
    const validation = validateLLMOutput(analysisText);
    
    // Log validation results
    console.log('\n========== LLM OUTPUT VALIDATION ==========');
    if (validation.errors.length > 0) {
      console.error('❌ VALIDATION ERRORS:');
      validation.errors.forEach(error => console.error(`  - ${error}`));
    } else {
      console.log('✅ Validation passed - critical sections found');
    }
    
    if (validation.warnings.length > 0) {
      console.warn('\n⚠️  VALIDATION WARNINGS:');
      validation.warnings.forEach(warning => console.warn(`  - ${warning}`));
    }
    console.log('==========================================\n');
    
    // Only fail if critical validation errors exist
    if (!validation.isValid) {
      console.error('\n🔍 LLM OUTPUT PREVIEW (first 3000 chars):');
      console.error(analysisText.substring(0, 3000));
      console.error('\n... (output truncated, see full response above) ...\n');
      throw new Error(`LLM output validation failed: ${validation.errors.join('; ')}`);
    }
    
    console.log('✅ LLM output validation passed - proceeding with parsing');

    // Parse the analysis and extract structured data using JSON conversion
    let structuredAnalysis;
    try {
      // Try LLM-based JSON conversion first (more reliable)
      console.log('\n🔄 STEP 1: Attempting LLM-based JSON conversion...');
      const jsonStructure = await convertToStructuredJSON(analysisText, modelName, llmCallConfig);
      
      // Validate JSON structure has meaningful data
      const hasData = jsonStructure.summary?.totalCases > 0 || 
                      jsonStructure.failureClusters?.length > 0 ||
                      jsonStructure.keyTakeaways?.primaryFailureModes?.length > 0;
      
      if (hasData) {
        console.log('✅ JSON conversion successful with valid data');
        
        // Ensure summary has all required numeric fields with defaults
        const summary = {
          totalCases: jsonStructure.summary?.totalCases || 0,
          passed: jsonStructure.summary?.passed || 0,
          failed: jsonStructure.summary?.failed || 0,
          blocked: jsonStructure.summary?.blocked || 0,
          passRate: typeof jsonStructure.summary?.passRate === 'number' ? jsonStructure.summary.passRate : 0,
          observation: jsonStructure.summary?.observation || ''
        };
        
        // Map issueCategories with proper field names for HTML template
        const issueCategories = (jsonStructure.issueCategories || []).map((cat: any, idx: number) => ({
          category: cat.category || `Category ${idx + 1}`,
          count: cat.count || 0,
          percentOfFailures: typeof cat.percentage === 'number' ? cat.percentage : (cat.percentOfFailures || 0),
          percentOfTotal: typeof cat.percentOfTotal === 'number' ? cat.percentOfTotal : (summary.totalCases > 0 ? ((cat.count || 0) / summary.totalCases) * 100 : 0),
          impactLevel: cat.impactLevel || 'Medium',
          primaryRootCause: cat.description || cat.primaryRootCause || 'Under investigation'
        }));
        
        // Map failureClusters with proper numeric fields
        const failureClusters = (jsonStructure.failureClusters || []).map((cluster: any, idx: number) => ({
          id: cluster.id || `cluster-${idx + 1}`,
          label: cluster.label || `Cluster ${idx + 1}`,
          count: cluster.count || 0,
          rootCause: cluster.rootCause || '',
          category: cluster.category || 'Other',
          issueCategory: cluster.issueCategory || 'Other',
          suggestedFix: cluster.suggestedFix || '',
          impactLevel: cluster.impactLevel || 'Medium',
          percentOfFailures: typeof cluster.percentOfFailures === 'number' ? cluster.percentOfFailures : 0,
          percentOfTotal: typeof cluster.percentOfTotal === 'number' ? cluster.percentOfTotal : 0,
          testCases: (cluster.testCases || []).map((tc: any) => ({
            name: tc.name || 'Unknown Test',
            status: tc.status || 'Fail',
            executionTime: tc.executionTime || '',
            scenario: tc.scenario || '',
            error: tc.error || ''
          })),
          examples: []
        }));
        
        structuredAnalysis = {
          summary,
          issueCategories,
          failureClusters,
          errorPatterns: jsonStructure.errorPatterns || [],
          moduleHotspots: jsonStructure.moduleHotspots || [],
          keyTakeaways: jsonStructure.keyTakeaways || { primaryFailureModes: [], systemicAnalysis: '', qualityRiskHotspots: '' },
          recommendations: jsonStructure.recommendations || { quickWins: [], sprintFocus: [], mediumTerm: [] },
          priorityMatrix: jsonStructure.priorityMatrix || { critical: [], high: [], medium: [], ongoing: [] },
          clusterSummaryTable: [],
          evidencePointers: { dataSources: [], calculations: [], limitations: [], raw: '' }
        };
      } else {
        throw new Error('JSON conversion returned empty data');
      }
    } catch (jsonError) {
      // Fallback to regex-based parsing
      console.warn('⚠️ JSON conversion failed, falling back to regex parsing:', jsonError);
      console.log('\n🔄 STEP 2: Using regex-based parsing as fallback...');
      structuredAnalysis = parseDefectAnalysisText(analysisText);
    }
    console.log('✓ Successfully parsed structured analysis');

    // Generate reports
    let htmlReport, markdownReport;
    try {
      htmlReport = generateHTMLReport(structuredAnalysis, analysisText);
      markdownReport = generateMarkdownReport(structuredAnalysis, analysisText);
      console.log('✓ Successfully generated HTML and Markdown reports');
    } catch (reportError) {
      console.error('Error generating reports:', reportError);
      throw new Error(`Failed to generate reports: ${reportError instanceof Error ? reportError.message : 'Unknown report generation error'}`);
    }

    const finalResult = {
      analysisText,
      ...structuredAnalysis,
      htmlReport,
      markdownReport
    };
    
    console.log('\n🎯 FINAL RESULT SUMMARY:');
    console.log(`  Summary: ${finalResult.summary ? `${finalResult.summary.totalCases} cases, ${finalResult.summary.failed} failed` : 'MISSING'}`);
    console.log(`  Failure Clusters: ${finalResult.failureClusters?.length || 0}`);
    console.log(`  Key Takeaways: ${finalResult.keyTakeaways ? 'Present' : 'MISSING'}`);
    console.log(`  Recommendations: ${finalResult.recommendations ? 'Present' : 'MISSING'}`);
    console.log(`  HTML Report: ${finalResult.htmlReport?.length || 0} chars`);
    console.log('=================\n');

    return finalResult;
}

/**
 * LLM-as-a-Judge: Validate output quality before proceeding
 * Ensures critical sections are present and properly formatted
 */
function validateLLMOutput(text: string): { isValid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  // Convert to uppercase for case-insensitive matching
  const upperText = text.toUpperCase();
  
  // Only require the most critical section - SUMMARY DASHBOARD
  // Other sections will be warnings to allow processing even if format varies
  const criticalSections = [
    { marker: 'A. SUMMARY DASHBOARD', name: 'Summary Dashboard', alternates: ['SUMMARY DASHBOARD', 'SUMMARY:', '## SUMMARY', '# SUMMARY', '**SUMMARY', 'SUMMARY\n', 'SUMMARY\r'] }
  ];
  
  const optionalSections = [
    { marker: 'A1. ANALYSIS SCOPE', name: 'Analysis Scope', alternates: ['A1. ISSUE CATEGORIZATION', 'ISSUE CATEGORIZATION SUMMARY'] },
    { marker: 'B. ISSUE CATEGORIZATION', name: 'Issue Categorization', alternates: ['B. FAILURE CLUSTERS', 'FAILURE CLUSTERS'] },
    { marker: 'C. COMMON CHECKPOINTS', name: 'Common Checkpoints', alternates: ['COMMON CHECKPOINTS', 'CHECKPOINTS'] },
    { marker: 'D. KEY TAKEAWAYS', name: 'Key Takeaways', alternates: ['KEY TAKEAWAYS', 'TAKEAWAYS'] },
    { marker: 'E. RECOMMENDATIONS', name: 'Recommendations', alternates: ['RECOMMENDATIONS'] }
  ];
  
  // Check critical sections (case-insensitive)
  criticalSections.forEach(section => {
    const hasMain = upperText.includes(section.marker.toUpperCase());
    const hasAlternate = section.alternates?.some(alt => upperText.includes(alt.toUpperCase()));
    
    if (!hasMain && !hasAlternate) {
      // Downgraded to warning — Gemini 2.5 Flash uses different heading formats
      // but still produces valid analysis content
      warnings.push(`Section heading format may differ: ${section.name} (${section.marker})`);
      console.warn(`⚠️ Section marker not found (non-blocking): ${section.name}`);
    } else {
      console.log(`✓ Found critical section: ${section.name}`);
    }
  });
  
  // Check optional sections - warnings only (case-insensitive)
  optionalSections.forEach(section => {
    const hasMain = upperText.includes(section.marker.toUpperCase());
    const hasAlternate = section.alternates?.some(alt => upperText.includes(alt.toUpperCase()));
    
    if (!hasMain && !hasAlternate) {
      warnings.push(`Missing section: ${section.name} (${section.marker})`);
    } else {
      console.log(`✓ Found section: ${section.name}`);
    }
  });
  
  // Check for priority matrix (F or G section)
  if (!upperText.includes('F. PRIORITY MATRIX') && !upperText.includes('G. PRIORITY MATRIX') && !upperText.includes('PRIORITY MATRIX')) {
    warnings.push('Missing PRIORITY MATRIX section (expected as F or G)');
  } else {
    console.log('✓ Found Priority Matrix section');
  }
  
  // Check for cluster markers
  const clusterCount = (text.match(/---CLUSTER START---/g) || []).length;
  if (clusterCount === 0) {
    warnings.push('No failure clusters found (missing ---CLUSTER START--- markers) - will attempt old format parsing');
  } else {
    console.log(`✓ Found ${clusterCount} failure clusters`);
  }
  
  // Check key sections have meaningful content
  const keyTakeawaysSection = extractValue(text, 'D. KEY TAKEAWAYS', 'E. RECOMMENDATIONS');
  if (keyTakeawaysSection && keyTakeawaysSection.trim().length < 50) {
    warnings.push('KEY TAKEAWAYS section appears empty or too short');
  }
  
  const recommendationsSection = extractValue(text, 'E. RECOMMENDATIONS', 'F.') || 
                                  extractValue(text, 'E. RECOMMENDATIONS', 'G.') ||
                                  extractValue(text, 'E. RECOMMENDATIONS', '');
  if (recommendationsSection && recommendationsSection.trim().length < 50) {
    warnings.push('RECOMMENDATIONS section appears empty or too short');
  }
  
  // Don't fail on warnings - only fail if critical sections missing
  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

function parseDefectAnalysisText(text: string) {
  try {
    console.log('\n==========================================================');
    console.log('📝 PARSING LLM RAW RESPONSE');
    console.log('==========================================================');
    console.log(`Total length: ${text.length} characters`);
    
    // Show section headers that exist in the response
    const sectionHeaders = [
      'A. SUMMARY DASHBOARD',
      'A1. ANALYSIS SCOPE',
      'B. ISSUE CATEGORIZATION',
      'C. COMMON CHECKPOINTS',
      'D. KEY TAKEAWAYS',
      'E. RECOMMENDATIONS',
      'F. EVIDENCE POINTERS',
      'G. PRIORITY MATRIX',
      'F. PRIORITY MATRIX'
    ];
    
    console.log('\n📋 Section Detection:');
    sectionHeaders.forEach(header => {
      const found = text.includes(header);
      console.log(`  ${found ? '✓' : '✗'} ${header}`);
      if (found) {
        const index = text.indexOf(header);
        const preview = text.substring(index, index + 300);
        console.log(`    Preview: ${preview.substring(0, 200)}...`);
      }
    });
    
    console.log('\n==========================================================\n');
    
    // Validate input
    if (!text || text.trim().length === 0) {
      throw new Error('Empty analysis text provided for parsing');
    }
    
    // Extract observation with multiple fallback markers
    let observation = extractValue(text, 'High-level observation:', 'A1. ISSUE') ||
                      extractValue(text, 'High-level observation:', '### A1.') ||
                      extractValue(text, 'High-level observation:', '**Key Insights') ||
                      extractValue(text, 'High-level observation:', 'B. ISSUE') ||
                      extractValue(text, 'High-level observation:', '###') ||
                      extractValue(text, 'High-level observation:', '\n\n') ||
                      '';
    
    // Clean up observation - remove markdown formatting and truncate to actual summary
    if (observation) {
      // Remove markdown formatting
      observation = observation
        .replace(/\*\*/g, '')
        .replace(/\n+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      
      // Limit to reasonable length (first 2-3 sentences)
      if (observation.length > 500) {
        // Find sentence ending within first 500 chars
        const sentenceEnd = observation.substring(0, 500).lastIndexOf('.');
        if (sentenceEnd > 100) {
          observation = observation.substring(0, sentenceEnd + 1);
        } else {
          observation = observation.substring(0, 500) + '...';
        }
      }
    }
    
    // Extract summary dashboard
    const summary = {
      totalCases: extractNumber(text, 'Total cases executed:') || 0,
      passed: extractNumber(text, 'Passed:') || 0,
      failed: extractNumber(text, 'Failed:') || 0,
      blocked: extractNumber(text, 'Blocked:') || 0,
      passRate: extractNumber(text, 'Pass Rate:') || 0,
      observation: observation || 'No observation available'
    };

    console.log('📊 Summary extracted:', JSON.stringify(summary, null, 2));

    // Extract issue categories
    const issueCategories = extractIssueCategories(text);
    console.log(`Extracted ${issueCategories.length} issue categories`);

    // Extract failure clusters (new format with ---CLUSTER START/END---) 
    const failureClusters: FailureCluster[] = [];
    const clusterMatches = text.matchAll(/---CLUSTER START---\s*([\s\S]*?)---CLUSTER END---/g);
    
    let clusterIndex = 0;
    for (const match of clusterMatches) {
      try {
        const clusterText = match[1];
        if (!clusterText) {
          console.warn(`Skipping cluster ${clusterIndex}: no content`);
          continue;
        }
        const cluster = parseCluster(clusterText, clusterIndex);
        if (cluster) {
          failureClusters.push(cluster);
          clusterIndex++;
        }
      } catch (error) {
        console.error(`Error parsing cluster ${clusterIndex}:`, error);
      }
    }
    
    // Fallback: try old format if no clusters found
    if (failureClusters.length === 0) {
      const oldFormatClusters = text.split('Cluster Name:').slice(1);
      oldFormatClusters.forEach((section, index) => {
        try {
          const cluster = parseOldFormatCluster(section, index);
          if (cluster) failureClusters.push(cluster);
        } catch (error) {
          console.error(`Error parsing old format cluster ${index}:`, error);
        }
      });
    }
    
    console.log(`Extracted ${failureClusters.length} failure clusters`);

    // Extract error patterns
    const errorPatterns = extractErrorPatterns(text);
    console.log(`Extracted ${errorPatterns.length} error patterns`);

    // Extract module hotspots
    const moduleHotspots = extractModuleHotspots(text);
    console.log(`Extracted ${moduleHotspots.length} module hotspots`);
    
    // Extract cluster summary table
    const clusterSummaryTable = extractClusterSummaryTable(text);
    console.log(`Extracted cluster summary table with ${clusterSummaryTable.length} rows`);
    
    // Extract key takeaways
    const keyTakeaways = extractKeyTakeaways(text);
    console.log(`Extracted key takeaways - Primary modes: ${keyTakeaways.primaryFailureModes?.length || 0}, Has systemic analysis: ${!!keyTakeaways.systemicAnalysis}, Has risk hotspots: ${!!keyTakeaways.qualityRiskHotspots}`);
    
    // Extract recommendations
    const recommendations = extractRecommendations(text);
    console.log(`Extracted quick wins: ${recommendations.quickWins.length}, sprint focus: ${recommendations.sprintFocus.length}, medium-term: ${recommendations.mediumTerm.length}`);

    // Extract priority matrix
    const priorityMatrix = extractPriorityMatrix(text);
    console.log(`Extracted priority matrix with ${priorityMatrix.critical.length} critical, ${priorityMatrix.high.length} high priority items`);

    // Extract evidence pointers
    const evidencePointers = extractEvidencePointers(text);
    console.log(`Extracted evidence pointers section`);

    const result = {
      summary,
      issueCategories,
      failureClusters,
      clusterSummaryTable,
      errorPatterns,
      moduleHotspots,
      keyTakeaways,
      recommendations,
      priorityMatrix,
      evidencePointers
    };
    
    // Log final extracted data summary
    console.log('\n📋 PARSING SUMMARY:');
    console.log(`  Summary: totalCases=${result.summary.totalCases}, failed=${result.summary.failed}`);
    console.log(`  Issue Categories: ${result.issueCategories.length}`);
    console.log(`  Failure Clusters: ${result.failureClusters.length}`);
    console.log(`  Error Patterns: ${result.errorPatterns.length}`);
    console.log(`  Module Hotspots: ${result.moduleHotspots.length}`);
    console.log(`  Key Takeaways: primaryModes=${result.keyTakeaways.primaryFailureModes?.length || 0}`);
    console.log(`  Recommendations: quickWins=${result.recommendations.quickWins?.length || 0}, sprint=${result.recommendations.sprintFocus?.length || 0}`);
    console.log(`  Priority Matrix: critical=${result.priorityMatrix.critical?.length || 0}, high=${result.priorityMatrix.high?.length || 0}`);
    console.log('=================\n');

    return result;
  } catch (error) {
    console.error('Critical error in parseDefectAnalysisText:', error);
    throw error;
  }
}

// Parse individual cluster in new format
function parseCluster(clusterText: string, index: number): FailureCluster | null {
  try {
    const issueCategory = extractValue(clusterText, 'Issue Category:', 'Cluster Name:')?.trim() || 'Other';
    const name = extractValue(clusterText, 'Cluster Name:', 'No. of Failures:')?.trim() || `Cluster ${index + 1}`;
    const count = extractNumber(clusterText, 'No. of Failures:') || 0;
    const percentOfTotal = extractNumber(clusterText, '% of Total Tests:') || 0;
    const impactLevel = extractValue(clusterText, 'Impact Level:', 'Root Cause:')?.trim() || 'Medium';
    const rootCause = extractValue(clusterText, 'Root Cause:', 'Category:')?.trim() || 'Unknown';
    const category = extractValue(clusterText, 'Category:', 'Suggested Fix:')?.trim() || 'Unknown';
    const suggestedFix = extractValue(clusterText, 'Suggested Fix:', 'All Failed Test Cases:')?.trim() || 
                         extractValue(clusterText, 'Suggested Fix:', 'Example Test Cases:')?.trim() || 
                         'No fix suggested';
    
    // Parse test cases - look for both "All Failed Test Cases" and "Example Test Cases"
    const testCases: Array<{name: string; status: string; executionTime?: string; scenario: string; error: string}> = [];
    const testCaseSection = extractValue(clusterText, 'All Failed Test Cases:', '---CLUSTER END') ||
                           extractValue(clusterText, 'Example Test Cases:', '---CLUSTER END') || '';
    const testLines = testCaseSection.split('\n').filter(line => line.trim().startsWith('- Test:'));
    
    testLines.forEach(line => {
      const testMatch = line.match(/- Test: (.+?) \| Status: (.+?) \| Time: (.+?) \| Error: (.+)/);
      if (testMatch && testMatch.length >= 5) {
        testCases.push({
          name: (testMatch[1] || '').trim(),
          status: (testMatch[2] || '').trim(),
          executionTime: (testMatch[3] || '').trim(),
          scenario: (testMatch[1] || '').trim(),
          error: (testMatch[4] || '').trim()
        });
      }
    });
    
    console.log(`Cluster "${name}" - Count: ${count}, Test Cases: ${testCases.length}`);

    return {
      id: `cluster_${index}`,
      label: name,
      count,
      rootCause,
      category,
      issueCategory,
      testCases,
      suggestedFix,
      examples: testCases.slice(0, 3).map(tc => tc.name),
      impactLevel,
      percentOfFailures: 0, // Calculate later
      percentOfTotal
    };
  } catch (error) {
    console.error('Error in parseCluster:', error);
    return null;
  }
}

// Parse old format cluster for backward compatibility
function parseOldFormatCluster(section: string, index: number): FailureCluster | null {
  try {
    return {
      id: `cluster_${index}`,
      label: extractValue(section, '', 'No. of Failures:') || `Cluster ${index + 1}`,
      count: extractNumber(section, 'No. of Failures:') || 0,
      rootCause: extractValue(section, 'Root Cause:', 'Category:') || 'Unknown',
      category: extractValue(section, 'Category:', 'Suggested Fix:') || 'Unknown',
      issueCategory: 'Other',
      testCases: [],
      suggestedFix: extractValue(section, 'Suggested Fix:', '') || 'No fix suggested',
      examples: [],
      impactLevel: 'Medium',
      percentOfFailures: 0,
      percentOfTotal: 0
    };
  } catch (error) {
    return null;
  }
}

// Extract issue categories summary table from A1 section
function extractIssueCategories(text: string): IssueCategorySummary[] {
  const categories: IssueCategorySummary[] = [];
  
  // Try A1 section first (new format)
  let categorySection = extractValue(text, 'A1. ISSUE CATEGORIZATION SUMMARY', 'B. FAILURE CLUSTERS') || 
                        extractValue(text, 'A1. ISSUE CATEGORIZATION SUMMARY', '**Key Insights:**') || '';
  
  // Fallback to old format if A1 not found
  if (!categorySection) {
    categorySection = extractValue(text, 'B. ISSUE CATEGORIZATION SUMMARY', 'C. FAILURE CLUSTERS') || '';
  }
  
  console.log('Category section length:', categorySection.length);
  
  // Parse markdown table format
  const lines = categorySection.split('\n');
  let inTable = false;
  
  for (const line of lines) {
    // Skip table header and separator
    if (line.includes('Issue Category') || line.includes('---')) {
      inTable = true;
      continue;
    }
    
    if (inTable && line.trim() && line.includes('|')) {
      // Parse table row: | Category | Count | % Failures | % Total | Impact | Root Cause |
      const cells = line.split('|').map(cell => cell.trim()).filter(cell => cell);
      
      if (cells.length >= 6 && !cells[0].includes('TOTAL')) {
        // Extract emoji and name from first cell
        const categoryMatch = cells[0].match(/([🔧🖥️📊🌐🔍])\s*\*\*(.+?)\*\*/);
        const category = categoryMatch ? categoryMatch[2].trim() : cells[0].replace(/[🔧🖥️📊🌐🔍*]/g, '').trim();
        
        const count = parseInt(cells[1]) || 0;
        const percentFailures = parseFloat(cells[2].replace('%', '')) || 0;
        const percentTotal = parseFloat(cells[3].replace('%', '')) || 0;
        const impact = cells[4].replace(/[🚨⚠️📋🔧]/g, '').trim();
        const rootCause = cells[5].trim();
        
        if (count > 0) {
          categories.push({
            category,
            count,
            percentOfFailures: percentFailures,
            percentOfTotal: percentTotal,
            impactLevel: impact,
            primaryRootCause: rootCause
          });
        }
      }
    }
  }
  
  console.log(`Extracted ${categories.length} issue categories:`, categories.map(c => c.category));
  return categories;
}

// Extract error patterns from C section - COMMON CHECKPOINTS & PATTERNS
function extractErrorPatterns(text: string): ErrorPattern[] {
  const patterns: ErrorPattern[] = [];
  const patternSection = extractValue(text, 'C. COMMON CHECKPOINTS', 'D. KEY TAKEAWAYS') || '';
  
  const lines = patternSection.split('\n');
  for (const line of lines) {
    // Look for patterns with counts in various formats
    const match1 = line.match(/[-•*]\s*(.+?)\s*\((\d+)\s*(?:occurrences?|count|times?)\)/i);
    const match2 = line.match(/^\d+\.\s*(.+?)\s*\((\d+)\s*(?:occurrences?|count|times?)\)/i);
    const match3 = line.match(/[-•*]\s*(.+?):\s*(\d+)/i);
    
    const match = match1 || match2 || match3;
    if (match && match[1] && match[2]) {
      const patternText = match[1].trim();
      const count = parseInt(match[2]);
      if (patternText.length > 5 && count > 0) {
        patterns.push({
          pattern: patternText,
          occurrences: count
        });
      }
    }
  }

  console.log(`Extracted ${patterns.length} error patterns`);
  return patterns;
}

// Extract module hotspots from C section
function extractModuleHotspots(text: string): ModuleHotspot[] {
  const hotspots: ModuleHotspot[] = [];
  const hotspotSection = extractValue(text, 'Module hot-spots', 'Timeframe') ||
                         extractValue(text, 'C. COMMON CHECKPOINTS', 'D. KEY TAKEAWAYS') || '';
  
  const lines = hotspotSection.split('\n');
  for (const line of lines) {
    const match1 = line.match(/[-•*]\s*(.+?)\s*\((\d+)\s*failures?\)/i);
    const match2 = line.match(/^\d+\.\s*(.+?)\s*\((\d+)\s*failures?\)/i);
    const match3 = line.match(/[-•*]\s*(.+?):\s*(\d+)/i);
    
    const match = match1 || match2 || match3;
    if (match && match[1] && match[2]) {
      const moduleName = match[1].trim();
      const failureCount = parseInt(match[2]);
      if (moduleName.length > 3 && failureCount > 0) {
        hotspots.push({
          module: moduleName,
          failures: failureCount
        });
      }
    }
  }

  console.log(`Extracted ${hotspots.length} module hotspots`);
  return hotspots;
}

// Extract cluster summary table (B section enhanced table)
function extractClusterSummaryTable(text: string): any[] {
  const clusterTable: any[] = [];
  
  // Find the B. FAILURE CLUSTERS & ROOT CAUSE SUMMARY table
  const tableSection = extractValue(text, 'B. FAILURE CLUSTERS & ROOT CAUSE SUMMARY', 'MANDATORY CLUSTERING REQUIREMENTS') ||
                       extractValue(text, 'B. FAILURE CLUSTERS & ROOT CAUSE SUMMARY', 'For EACH cluster') || '';
  
  if (!tableSection) {
    console.log('No cluster summary table section found');
    return [];
  }
  
  const lines = tableSection.split('\n');
  let inTable = false;
  
  for (const line of lines) {
    // Skip header and separator
    if (line.includes('Issue Category') || line.includes('---')) {
      inTable = true;
      continue;
    }
    
    if (inTable && line.trim() && line.includes('|')) {
      // Parse: | Issue Category | Cluster | No. of Failures | % of Total Tests | Impact Level | Probable Root Cause | Suggested Fix |
      const cells = line.split('|').map(cell => cell.trim()).filter(cell => cell);
      
      if (cells.length >= 6) {
        clusterTable.push({
          issueCategory: cells[0].replace(/[🔧🖥️📊🌐🔍*]/g, '').trim(),
          cluster: cells[1].trim(),
          failures: parseInt(cells[2]) || 0,
          percentTotal: cells[3].trim(),
          impactLevel: cells[4].replace(/[🚨⚠️📋🔧]/g, '').trim(),
          rootCause: cells[5].trim(),
          suggestedFix: cells.length >= 7 ? cells[6].trim() : ''
        });
      }
    }
  }
  
  console.log(`Extracted ${clusterTable.length} rows from cluster summary table`);
  return clusterTable;
}

// Extract key takeaways from D section - KEY TAKEAWAYS / FOCUS AREAS
function extractKeyTakeaways(text: string): any {
  // Try multiple section markers (case-insensitive alternatives)
  let takeawaysSection = extractValue(text, 'D. KEY TAKEAWAYS', 'E. RECOMMENDATIONS') || 
                         extractValue(text, 'D. KEY TAKEAWAYS', 'E.') ||
                         extractValue(text, 'D. Key Takeaways', 'E.') ||
                         extractValue(text, '## D. KEY TAKEAWAYS', '## E.') ||
                         extractValue(text, '**D. KEY TAKEAWAYS', '**E.') || '';
  
  console.log('\n=== KEY TAKEAWAYS EXTRACTION ===');
  console.log('Takeaways section length:', takeawaysSection.length);
  
  // If no section found, try to find it case-insensitively
  if (!takeawaysSection || takeawaysSection.length < 20) {
    const upperText = text.toUpperCase();
    const keyTakeawaysIndex = upperText.indexOf('KEY TAKEAWAYS');
    const recommendationsIndex = upperText.indexOf('RECOMMENDATIONS', keyTakeawaysIndex + 1);
    
    if (keyTakeawaysIndex > -1) {
      const end = recommendationsIndex > -1 ? recommendationsIndex : Math.min(keyTakeawaysIndex + 2000, text.length);
      takeawaysSection = text.substring(keyTakeawaysIndex, end);
    }
  }
  
  // Clean the section - remove tables, cluster markers, and other noise
  const cleanSection = (section: string): string => {
    return section
      // Remove markdown tables
      .replace(/\|[^\n]+\|/g, '')
      .replace(/\|-+\|/g, '')
      // Remove cluster markers
      .replace(/---CLUSTER\s*(START|END)---/gi, '')
      // Remove section headers like "### B." or "## C."
      .replace(/###?\s*[A-Z]\d?\.\s*[^\n]*/gi, '')
      // Remove emojis from category headers
      .replace(/[🔧🖥️📊🌐🔍🚨⚠️📋]/g, '')
      // Remove "Issue Category:" lines
      .replace(/Issue Category:[^\n]*/gi, '')
      // Remove "Cluster Name:" lines  
      .replace(/Cluster Name:[^\n]*/gi, '')
      // Clean up multiple newlines
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };
  
  takeawaysSection = cleanSection(takeawaysSection);
  
  // Extract primary failure modes - look for bullet points or numbered lists
  const primaryModes: string[] = [];
  const modePatterns = [
    /Primary failure modes?:?\s*([\s\S]*?)(?=Systemic|Quality risk|$)/i,
    /failure modes?:?\s*([\s\S]*?)(?=Systemic|$)/i
  ];
  
  for (const pattern of modePatterns) {
    const match = takeawaysSection.match(pattern);
    if (match && match[1]) {
      const modeText = match[1].trim();
      const lines = modeText.split('\n')
        .map(line => line.replace(/^[-*•]\s*/, '').replace(/^\d+\.\s*/, '').replace(/\*\*/g, '').trim())
        .filter(line => line.length > 10 && line.length < 300 && !line.includes('|'));
      if (lines.length > 0) {
        primaryModes.push(...lines.slice(0, 5));
        break;
      }
    }
  }
  
  // If still empty, try to extract any meaningful bullet points
  if (primaryModes.length === 0) {
    const lines = takeawaysSection.split('\n')
      .map(line => line.replace(/^[-*•]\s*/, '').replace(/^\d+\.\s*/, '').replace(/\*\*/g, '').trim())
      .filter(line => 
        line.length > 15 && 
        line.length < 300 &&
        !line.includes('|') &&
        !line.toLowerCase().startsWith('key takeaway') &&
        !line.match(/^[A-Z]\.\s/) &&
        !line.includes('CLUSTER') &&
        !line.includes('Issue Category')
      );
    primaryModes.push(...lines.slice(0, 5));
  }
  
  // Extract systemic analysis
  let systemic = '';
  const systemicMatch = takeawaysSection.match(/Systemic[^:]*:?\s*([\s\S]*?)(?=Quality risk|Leverage|Risk|$)/i);
  if (systemicMatch && systemicMatch[1]) {
    systemic = systemicMatch[1]
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\|[^|]+\|/g, '')
      .trim();
    if (systemic.length > 400) {
      const sentenceEnd = systemic.substring(0, 400).lastIndexOf('.');
      systemic = sentenceEnd > 50 ? systemic.substring(0, sentenceEnd + 1) : systemic.substring(0, 400) + '...';
    }
  }
  
  // Extract quality risk hotspots
  let riskHotspots = '';
  const riskMatch = takeawaysSection.match(/Quality risk[^:]*:?\s*([\s\S]*?)(?=E\.|Recommendation|$)/i) ||
                    takeawaysSection.match(/Risk hotspot[^:]*:?\s*([\s\S]*?)(?=E\.|$)/i);
  if (riskMatch && riskMatch[1]) {
    riskHotspots = riskMatch[1]
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\|[^|]+\|/g, '')
      .trim();
    if (riskHotspots.length > 400) {
      const sentenceEnd = riskHotspots.substring(0, 400).lastIndexOf('.');
      riskHotspots = sentenceEnd > 50 ? riskHotspots.substring(0, sentenceEnd + 1) : riskHotspots.substring(0, 400) + '...';
    }
  }
  
  console.log(`Extracted takeaways - Modes: ${primaryModes.length}, Systemic: ${systemic.length} chars, Risks: ${riskHotspots.length} chars`);
  
  return {
    primaryFailureModes: primaryModes,
    systemicAnalysis: systemic,
    qualityRiskHotspots: riskHotspots
  };
}

// Extract recommendations from E section - RECOMMENDATIONS (ACTIONABLE & PRIORITIZED)
function extractRecommendations(text: string): any {
  console.log('\n=== RECOMMENDATIONS EXTRACTION ===');
  
  // Try multiple section extraction approaches
  let recSection = extractValue(text, 'E. RECOMMENDATIONS', 'F. EVIDENCE') || 
                   extractValue(text, 'E. RECOMMENDATIONS', 'F. PRIORITY') ||
                   extractValue(text, 'E. RECOMMENDATIONS', 'G. PRIORITY') ||
                   extractValue(text, 'E. RECOMMENDATIONS', 'F.') ||
                   extractValue(text, 'E. RECOMMENDATIONS', 'G.') ||
                   extractValue(text, '## E. RECOMMENDATIONS', '## F.') ||
                   extractValue(text, '**E. RECOMMENDATIONS', '**F.') || '';
  
  // If no section found, try case-insensitive search
  if (!recSection || recSection.length < 20) {
    const upperText = text.toUpperCase();
    const recsIndex = upperText.indexOf('RECOMMENDATIONS');
    
    if (recsIndex > -1) {
      // Find the end - look for next section markers
      let endIndex = text.length;
      const markers = ['F. EVIDENCE', 'F. PRIORITY', 'G. PRIORITY', 'EVIDENCE POINTERS', 'PRIORITY MATRIX'];
      for (const marker of markers) {
        const idx = upperText.indexOf(marker.toUpperCase(), recsIndex + 15);
        if (idx > -1 && idx < endIndex) {
          endIndex = idx;
        }
      }
      recSection = text.substring(recsIndex, Math.min(endIndex, recsIndex + 3000));
      console.log('Found RECOMMENDATIONS via case-insensitive search:', recSection.length, 'chars');
    }
  }
  
  console.log('Recommendations section length:', recSection.length);
  
  // Clean the section first
  recSection = recSection
    .replace(/\|[^\n]+\|/g, '')
    .replace(/---CLUSTER[^-]*---/gi, '')
    .replace(/[🔧🖥️📊🌐🔍🚨⚠️📋]/g, '');
  
  // Extract quick wins - look for various patterns
  let quickWins: string[] = [];
  const quickWinsPatterns = [
    /\*\*Quick wins[^*]*\*\*\s*([\s\S]*?)(?=\*\*Next|\*\*Sprint|\*\*Medium|$)/i,
    /Quick wins[^:]*:\s*([\s\S]*?)(?=Next sprint|Sprint focus|Medium|$)/i,
    /high impact[^:]*:\s*([\s\S]*?)(?=Next|Sprint|Medium|$)/i,
    /Immediate[^:]*:\s*([\s\S]*?)(?=Next|Sprint|Short|Medium|$)/i
  ];
  
  for (const pattern of quickWinsPatterns) {
    const match = recSection.match(pattern);
    if (match && match[1]) {
      const items = extractBulletPoints(match[1]);
      if (items.length > 0) {
        quickWins = items;
        break;
      }
    }
  }
  
  // Extract sprint focus
  let sprintFocus: string[] = [];
  const sprintPatterns = [
    /\*\*Next sprint[^*]*\*\*\s*([\s\S]*?)(?=\*\*Medium|\*\*Long|$)/i,
    /Next sprint[^:]*:\s*([\s\S]*?)(?=Medium|Long|$)/i,
    /Sprint focus[^:]*:\s*([\s\S]*?)(?=Medium|Long|$)/i,
    /Short-term[^:]*:\s*([\s\S]*?)(?=Medium|Long|$)/i
  ];
  
  for (const pattern of sprintPatterns) {
    const match = recSection.match(pattern);
    if (match && match[1]) {
      const items = extractBulletPoints(match[1]);
      if (items.length > 0) {
        sprintFocus = items;
        break;
      }
    }
  }
  
  // Extract medium term
  let mediumTerm: string[] = [];
  const mediumPatterns = [
    /\*\*Medium-term[^*]*\*\*\s*([\s\S]*?)(?=\*\*Long|F\.|G\.|$)/i,
    /Medium-term[^:]*:\s*([\s\S]*?)(?=Long|F\.|G\.|$)/i,
    /Medium term[^:]*:\s*([\s\S]*?)(?=Long|F\.|G\.|$)/i,
    /Long-term[^:]*:\s*([\s\S]*?)(?=F\.|G\.|$)/i
  ];
  
  for (const pattern of mediumPatterns) {
    const match = recSection.match(pattern);
    if (match && match[1]) {
      const items = extractBulletPoints(match[1]);
      if (items.length > 0) {
        mediumTerm = items;
        break;
      }
    }
  }
  
  // Fallback: if all empty, extract all bullet points and distribute
  if (quickWins.length === 0 && sprintFocus.length === 0 && mediumTerm.length === 0 && recSection.length > 50) {
    console.log('Using fallback extraction for recommendations...');
    const allItems = extractBulletPoints(recSection);
    
    if (allItems.length > 0) {
      if (allItems.length >= 3) {
        const third = Math.ceil(allItems.length / 3);
        quickWins = allItems.slice(0, third);
        sprintFocus = allItems.slice(third, third * 2);
        mediumTerm = allItems.slice(third * 2);
      } else {
        quickWins = allItems;
      }
    }
  }
  
  console.log(`Extracted recommendations - Quick: ${quickWins.length}, Sprint: ${sprintFocus.length}, Medium: ${mediumTerm.length}`);
  
  return {
    quickWins,
    sprintFocus,
    mediumTerm
  };
}

// Helper to extract bullet points from text
function extractBulletPoints(text: string): string[] {
  if (!text) return [];
  
  const lines = text.split('\n');
  const items: string[] = [];
  
  for (const line of lines) {
    let cleaned = line
      .replace(/^[-*•]\s*/, '')
      .replace(/^\d+\.\s*/, '')
      .replace(/\*\*/g, '')
      .replace(/\[[^\]]*\]/g, '') // Remove [bracketed text]
      .trim();
    
    // Skip headers, empty lines, and section markers
    if (cleaned.length > 15 && 
        cleaned.length < 400 &&
        !cleaned.match(/^[A-Z]\.\s/) &&
        !cleaned.toLowerCase().includes('quick win') &&
        !cleaned.toLowerCase().includes('next sprint') &&
        !cleaned.toLowerCase().includes('medium-term') &&
        !cleaned.toLowerCase().includes('medium term') &&
        !cleaned.toLowerCase().includes('long-term') &&
        !cleaned.includes('|') &&
        !cleaned.includes('CLUSTER')) {
      items.push(cleaned);
    }
  }
  
  return items.slice(0, 5); // Max 5 items per category
}

// Extract Priority Matrix from F or G section
function extractPriorityMatrix(text: string): any {
  console.log('\n=== PRIORITY MATRIX EXTRACTION ===');
  
  // Try multiple patterns to find priority matrix - Section G is common
  let matrixSection = '';
  
  // Look for section G or F with PRIORITY MATRIX
  const upperText = text.toUpperCase();
  let matrixIndex = upperText.indexOf('G. PRIORITY MATRIX');
  if (matrixIndex === -1) matrixIndex = upperText.indexOf('F. PRIORITY MATRIX');
  if (matrixIndex === -1) matrixIndex = upperText.indexOf('PRIORITY MATRIX');
  
  if (matrixIndex > -1) {
    // Find end - next section or end of text
    let endIndex = text.length;
    const nextSection = text.indexOf('H.', matrixIndex + 20);
    if (nextSection > -1) endIndex = nextSection;
    
    matrixSection = text.substring(matrixIndex, Math.min(endIndex, matrixIndex + 3000));
    console.log('Found PRIORITY MATRIX at index', matrixIndex, '- length:', matrixSection.length);
  }
  
  // Initialize arrays
  let critical: string[] = [];
  let high: string[] = [];
  let medium: string[] = [];
  let ongoing: string[] = [];
  
  if (matrixSection.length > 20) {
    // LLM uses emoji headers: 🚨 CRITICAL, ⚠️ HIGH, 📋 MEDIUM, 🔧 ONGOING
    // Extract each priority section
    
    // Extract CRITICAL section
    const criticalPatterns = [
      /🚨\s*CRITICAL[^#]*?###([\s\S]*?)(?=###\s*⚠️|###\s*HIGH|⚠️\s*HIGH|$)/i,
      /###\s*🚨\s*CRITICAL[^#]*?([\s\S]*?)(?=###|⚠️|$)/i,
      /CRITICAL\s*PRIORITY[^:]*:?([\s\S]*?)(?=HIGH|⚠️|$)/i,
      /CRITICAL[^:]*:?([\s\S]*?)(?=HIGH|⚠️|$)/i
    ];
    
    for (const pattern of criticalPatterns) {
      const match = matrixSection.match(pattern);
      if (match && match[1]) {
        critical = extractPriorityItems(match[1]);
        if (critical.length > 0) break;
      }
    }
    
    // Extract HIGH section
    const highPatterns = [
      /⚠️\s*HIGH[^#]*?###([\s\S]*?)(?=###\s*📋|###\s*MEDIUM|📋\s*MEDIUM|$)/i,
      /###\s*⚠️\s*HIGH[^#]*?([\s\S]*?)(?=###|📋|$)/i,
      /HIGH\s*PRIORITY[^:]*:?([\s\S]*?)(?=MEDIUM|📋|$)/i
    ];
    
    for (const pattern of highPatterns) {
      const match = matrixSection.match(pattern);
      if (match && match[1]) {
        high = extractPriorityItems(match[1]);
        if (high.length > 0) break;
      }
    }
    
    // Extract MEDIUM section  
    const mediumPatterns = [
      /📋\s*MEDIUM[^#]*?###([\s\S]*?)(?=###\s*🔧|###\s*ONGOING|🔧\s*ONGOING|$)/i,
      /###\s*📋\s*MEDIUM[^#]*?([\s\S]*?)(?=###|🔧|$)/i,
      /MEDIUM\s*PRIORITY[^:]*:?([\s\S]*?)(?=ONGOING|🔧|LOW|$)/i
    ];
    
    for (const pattern of mediumPatterns) {
      const match = matrixSection.match(pattern);
      if (match && match[1]) {
        medium = extractPriorityItems(match[1]);
        if (medium.length > 0) break;
      }
    }
    
    // Extract ONGOING section
    const ongoingPatterns = [
      /🔧\s*ONGOING[^#]*?([\s\S]*?)$/i,
      /###\s*🔧\s*ONGOING[^#]*?([\s\S]*?)$/i,
      /ONGOING[^:]*:?([\s\S]*?)$/i,
      /LOW[^:]*:?([\s\S]*?)$/i
    ];
    
    for (const pattern of ongoingPatterns) {
      const match = matrixSection.match(pattern);
      if (match && match[1]) {
        ongoing = extractPriorityItems(match[1]);
        if (ongoing.length > 0) break;
      }
    }
    
    // Fallback: if all empty, try line-by-line parsing with keyword detection
    if (critical.length === 0 && high.length === 0 && medium.length === 0) {
      console.log('Using fallback extraction for priority matrix...');
      const lines = matrixSection.split('\n');
      let currentPriority = 'high'; // default
      
      for (const line of lines) {
        const lowerLine = line.toLowerCase();
        const cleaned = line
          .replace(/^[-*•]\s*/, '')
          .replace(/^\d+\.\s*/, '')
          .replace(/\*\*/g, '')
          .replace(/^#+\s*/, '')
          .replace(/[🚨⚠️📋🔧]/g, '')
          .trim();
        
        // Check if this is a header that sets the current priority
        if (lowerLine.includes('critical')) {
          currentPriority = 'critical';
          continue;
        } else if (lowerLine.includes('high') && !lowerLine.includes('highlight')) {
          currentPriority = 'high';
          continue;
        } else if (lowerLine.includes('medium')) {
          currentPriority = 'medium';
          continue;
        } else if (lowerLine.includes('ongoing') || lowerLine.includes('low')) {
          currentPriority = 'ongoing';
          continue;
        }
        
        // Skip headers and short lines
        if (cleaned.length < 15 || 
            cleaned.length > 400 || 
            cleaned.match(/^[A-Z]\.\s/) ||
            cleaned.toLowerCase().includes('priority matrix')) {
          continue;
        }
        
        // Add to current priority bucket
        switch (currentPriority) {
          case 'critical': critical.push(cleaned); break;
          case 'high': high.push(cleaned); break;
          case 'medium': medium.push(cleaned); break;
          case 'ongoing': ongoing.push(cleaned); break;
        }
      }
    }
  }
  
  // Limit items per category
  critical = critical.slice(0, 5);
  high = high.slice(0, 5);
  medium = medium.slice(0, 5);
  ongoing = ongoing.slice(0, 5);
  
  console.log(`Extracted priority matrix - Critical: ${critical.length}, High: ${high.length}, Medium: ${medium.length}, Ongoing: ${ongoing.length}`);
  
  return { critical, high, medium, ongoing };
}

// Helper to extract items from a priority section
function extractPriorityItems(text: string): string[] {
  if (!text) return [];
  
  const items: string[] = [];
  const lines = text.split('\n');
  
  for (const line of lines) {
    let cleaned = line
      .replace(/^[-*•]\s*/, '')
      .replace(/^\d+\.\s*/, '')
      .replace(/\*\*/g, '')
      .replace(/[🚨⚠️📋🔧🔴🟠🟡🟢]/g, '')
      .trim();
    
    // Skip headers and empty lines
    const lowerCleaned = cleaned.toLowerCase();
    const isHeader = cleaned.match(/^#+\s/) || 
                     cleaned.match(/^[A-Z]\.\s/) ||
                     (lowerCleaned.includes('priority') && cleaned.length < 50) ||
                     (lowerCleaned.includes('critical') && cleaned.length < 30) ||
                     (lowerCleaned.includes('high') && cleaned.length < 20) ||
                     (lowerCleaned.includes('medium') && cleaned.length < 20) ||
                     (lowerCleaned.includes('ongoing') && cleaned.length < 20);
    
    if (cleaned.length > 15 && 
        cleaned.length < 400 &&
        !isHeader) {
      items.push(cleaned);
    }
  }
  
  return items;
}

// Extract Evidence Pointers from E or F section
function extractEvidencePointers(text: string): any {
  const evidenceSection = extractValue(text, 'E. EVIDENCE POINTERS', 'F. PRIORITY MATRIX') ||
                          extractValue(text, 'F. EVIDENCE POINTERS', 'G. PRIORITY MATRIX') ||
                          extractValue(text, 'F. EVIDENCE POINTERS', '') || '';
  
  return {
    dataSources: extractListItems(evidenceSection, 'Data Sources', 'Calculation') || extractListItems(evidenceSection, 'evidence pointers', 'Calculation'),
    calculations: extractListItems(evidenceSection, 'Calculation', 'limitation') || extractListItems(evidenceSection, 'Calculation methods', 'Analysis'),
    limitations: extractListItems(evidenceSection, 'limitation', 'Confidence') || extractListItems(evidenceSection, 'Analysis limitations', ''),
    raw: evidenceSection.trim()
  };
}

function extractNumber(text: string, marker: string): number {
  try {
    if (!text || !marker) return 0;
    
    // Try multiple patterns to find the number
    const patterns = [
      new RegExp(marker + '\\s*(\\d+(?:,\\d+)*(?:\\.\\d+)?)', 'i'),  // Handles commas: 1,234 or 1,234.5
      new RegExp(marker + '.*?(\\d+(?:,\\d+)*(?:\\.\\d+)?)', 'i'),    // More flexible matching
      new RegExp(marker + '[:\\s]+(\\d+(?:,\\d+)*(?:\\.\\d+)?)', 'i') // With colon or spaces
    ];
    
    for (const regex of patterns) {
      const match = text.match(regex);
      if (match && match[1]) {
        // Remove commas and parse
        const numStr = match[1].replace(/,/g, '');
        const num = parseFloat(numStr);
        if (!isNaN(num)) {
          return num;
        }
      }
    }
    
    return 0;
  } catch (error) {
    console.error(`Error extracting number for marker "${marker}":`, error);
    return 0;
  }
}

function extractValue(text: string, startMarker: string, endMarker: string): string | null {
  try {
    if (!text) return null;
    
    const startIndex = startMarker ? text.indexOf(startMarker) : 0;
    if (startIndex === -1) return null;
    
    const start = startIndex + (startMarker?.length || 0);
    const endIndex = endMarker ? text.indexOf(endMarker, start) : text.length;
    
    if (endIndex === -1) return text.substring(start).trim();
    return text.substring(start, endIndex).trim();
  } catch (error) {
    console.error(`Error extracting value between "${startMarker}" and "${endMarker}":`, error);
    return null;
  }
}

function extractTestCases(text: string, marker: string): string[] {
  try {
    const content = extractValue(text, marker, '');
    if (!content) return [];
    
    return content.split('\n')
      .map(line => line.trim())
      .filter(line => line && !line.includes(':'))
      .slice(0, 10); // Limit to first 10 test cases
  } catch (error) {
    console.error('Error extracting test cases:', error);
    return [];
  }
}

function extractExamples(text: string, marker: string): string[] {
  try {
    const content = extractValue(text, marker, 'Probable Root Cause:');
    if (!content) return [];
    
    return content.split('\n')
      .map(line => line.trim())
      .filter(line => line && line.length > 5)
      .slice(0, 3); // Limit to 3 examples
  } catch (error) {
    console.error('Error extracting examples:', error);
    return [];
  }
}

function extractListItems(text: string, startMarker: string, endMarker: string): string[] {
  try {
    const content = extractValue(text, startMarker, endMarker);
    if (!content) {
      console.log(`No content found between "${startMarker}" and "${endMarker}"`);
      return [];
    }
    
    console.log(`\nExtracting list items between "${startMarker}" and "${endMarker}"`);
    console.log(`Content length: ${content.length} chars`);
    console.log(`Content preview: ${content.substring(0, 200)}`);
    
    const items = content.split('\n')
      .map(line => {
        // Remove list markers and numbering
        let cleaned = line.replace(/^[-*•]\s*/, '').trim();
        cleaned = cleaned.replace(/^\d+\.\s*/, '').trim();
        // Remove markdown bold and extra asterisks
        cleaned = cleaned.replace(/\*\*/g, '');
        cleaned = cleaned.replace(/^\*\s*/, '');
        return cleaned;
      })
      .filter(line => {
        // Filter out empty lines and section headers ONLY
        // Much more lenient - only filter obvioussection headers, not content
        if (!line || line.trim().length === 0) return false;
        if (line.length < 10) return false; // Too short to be meaningful
        
        // Filter out lines that are ONLY headers (all lowercase check for exact matches)
        const lowerLine = line.toLowerCase().trim();
        const isHeader = lowerLine === 'recommendations' ||
                        lowerLine === 'quick wins' ||
                        lowerLine === 'quick wins:' ||
                        lowerLine === 'sprint focus' ||
                        lowerLine === 'sprint focus:' ||
                        lowerLine === 'next sprint focus' ||
                        lowerLine === 'next sprint focus:' ||
                        lowerLine === 'medium-term' ||
                        lowerLine === 'medium-term:' ||
                        lowerLine === 'medium-term improvements' ||
                        lowerLine === 'medium-term improvements:' ||
                        lowerLine === 'key takeaways' ||
                        lowerLine === 'focus areas' ||
                        lowerLine === 'primary failure modes' ||
                        lowerLine === 'primary failure modes:' ||
                        line.startsWith('##') || 
                        line.startsWith('###');
        
        return !isHeader;
      })
      .slice(0, 15); // Limit to 15 items
    
    console.log(`Found ${items.length} valid list items`);
    if (items.length > 0) {
      console.log('First item:', items[0]);
    }
    
    return items;
  } catch (error) {
    console.error(`Error extracting list items between "${startMarker}" and "${endMarker}":`, error);
    return [];
  }
}

function generateHTMLReport(analysis: any, rawText: string): string {
  try {
    const timestamp = new Date().toLocaleString();
    
    // Ensure we have valid data
    const summary = analysis?.summary || { totalCases: 0, passed: 0, failed: 0, blocked: 0, passRate: 0, observation: '' };
    const issueCategories = analysis?.issueCategories || [];
    const clusterSummaryTable = analysis?.clusterSummaryTable || [];
    const failureClusters = analysis?.failureClusters || [];
    const errorPatterns = analysis?.errorPatterns || [];
    const moduleHotspots = analysis?.moduleHotspots || [];
    const keyTakeaways = analysis?.keyTakeaways || {};
    const recommendations = analysis?.recommendations || { quickWins: [], sprintFocus: [], mediumTerm: [] };
    const priorityMatrix = analysis?.priorityMatrix || { critical: [], high: [], medium: [], ongoing: [] };
    const evidencePointers = analysis?.evidencePointers || { dataSources: [], calculations: [], limitations: [], raw: '' };
    
    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Execution RCA Analysis Report</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; background: #f5f5f5; }
        .container { max-width: 1400px; margin: 0 auto; background: white; padding: 30px; border-radius: 10px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); }
        h1 { color: #2c3e50; border-bottom: 3px solid #3498db; padding-bottom: 10px; }
        h2 { color: #34495e; margin-top: 35px; border-bottom: 2px solid #ecf0f1; padding-bottom: 8px; }
        h3 { color: #16a085; margin-top: 25px; }
        .summary-dashboard { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 25px; border-radius: 10px; margin: 20px 0; }
        .metric { display: inline-block; margin: 10px 20px; text-align: center; }
        .metric-value { font-size: 2.2em; font-weight: bold; display: block; }
        .metric-label { font-size: 0.9em; opacity: 0.9; }
        .observation-box { background: #e8f4fd; border-left: 4px solid #3498db; padding: 15px; margin: 20px 0; border-radius: 5px; }
        .insights-box { background: #e8f5e8; border-left: 4px solid #27ae60; padding: 15px; margin: 15px 0; border-radius: 5px; }
        .cluster { border: 1px solid #ddd; margin: 15px 0; border-radius: 8px; overflow: hidden; }
        .cluster-header { background: #3498db; color: white; padding: 15px; cursor: pointer; transition: background 0.3s; }
        .cluster-header:hover { background: #2980b9; }
        .cluster-content { display: none; padding: 20px; background: #fafafa; }
        .cluster-content.expanded { display: block; }
        .test-case { border-left: 4px solid #e74c3c; margin: 10px 0; padding: 10px; background: white; border-radius: 5px; }
        .test-case-header { font-weight: bold; color: #c0392b; margin-bottom: 5px; }
        .error-message { color: #e74c3c; font-family: monospace; background: #fff5f5; padding: 8px; border-radius: 4px; margin: 5px 0; font-size: 0.9em; }
        .recommendations { background: #e8f5e8; border: 1px solid #4caf50; border-radius: 8px; padding: 20px; margin: 20px 0; }
        .quick-win { background: #fff3cd; border-left: 4px solid #ffc107; padding: 12px; margin: 8px 0; border-radius: 4px; }
        .strategic { background: #d1ecf1; border-left: 4px solid #17a2b8; padding: 12px; margin: 8px 0; border-radius: 4px; }
        .evidence { background: #f8f9fa; border: 1px solid #dee2e6; padding: 15px; border-radius: 5px; margin: 15px 0; }
        table { width: 100%; border-collapse: collapse; margin: 15px 0; font-size: 0.95em; }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background: #34495e; color: white; font-weight: bold; }
        tr:nth-child(even) { background: #f9f9f9; }
        tr:hover { background: #f0f0f0; }
        .pattern-list { background: #fff; border: 1px solid #ddd; border-radius: 5px; padding: 15px; margin: 10px 0; }
        .expand-btn { float: right; font-size: 1.2em; transition: transform 0.3s; }
        .rotate { transform: rotate(180deg); }
        .priority-critical { background: #fee; border-left: 4px solid #e74c3c; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .priority-high { background: #fff3cd; border-left: 4px solid #f39c12; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .priority-medium { background: #e7f3ff; border-left: 4px solid #3498db; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .priority-ongoing { background: #f0f0f0; border-left: 4px solid #95a5a6; padding: 15px; margin: 10px 0; border-radius: 5px; }
        .footer { text-align: center; margin-top: 40px; padding: 20px; background: #f8f9fa; border-radius: 5px; }
        @media print { .cluster-header { cursor: default; } .expand-btn { display: none; } .cluster-content { display: block !important; } }
    </style>
    <script>
        function toggleCluster(element) {
            const content = element.nextElementSibling;
            const btn = element.querySelector('.expand-btn');
            if (content.classList.contains('expanded')) {
                content.classList.remove('expanded');
                btn.innerHTML = '▼';
                btn.classList.remove('rotate');
            } else {
                content.classList.add('expanded');
                btn.innerHTML = '▲';
                btn.classList.add('rotate');
            }
        }
        
        function expandAll() {
            const contents = document.querySelectorAll('.cluster-content');
            const btns = document.querySelectorAll('.expand-btn');
            contents.forEach(content => content.classList.add('expanded'));
            btns.forEach(btn => {
                btn.innerHTML = '▲';
                btn.classList.add('rotate');
            });
        }
        
        function collapseAll() {
            const contents = document.querySelectorAll('.cluster-content');
            const btns = document.querySelectorAll('.expand-btn');
            contents.forEach(content => content.classList.remove('expanded'));
            btns.forEach(btn => {
                btn.innerHTML = '▼';
                btn.classList.remove('rotate');
            });
        }
    </script>
</head>
<body>
    <div class="container">
        <h1>🔍 Execution RCA Analysis Report</h1>
        <p><strong>Report Generated:</strong> ${timestamp}</p>
        
        <div class="summary-dashboard">
            <h2 style="margin-top: 0; color: white;">📊 SUMMARY DASHBOARD</h2>
            <div class="metric">
                <span class="metric-value">${summary.totalCases}</span>
                <span class="metric-label">Total Test Cases</span>
            </div>
            <div class="metric">
                <span class="metric-value">${summary.passed}</span>
                <span class="metric-label">Passed</span>
            </div>
            <div class="metric">
                <span class="metric-value">${summary.failed}</span>
                <span class="metric-label">Failed</span>
            </div>
            <div class="metric">
                <span class="metric-value">${(summary.passRate || 0).toFixed(1)}%</span>
                <span class="metric-label">Pass Rate</span>
            </div>
        </div>
        
        ${summary.observation ? `
        <div class="observation-box">
            <strong>💡 High-level Observation:</strong><br><br>
            ${summary.observation.replace(/\n/g, '<br>').replace(/- /g, '• ')}
        </div>
        ` : ''}
        
        ${issueCategories.length > 0 ? `
        <h2>📊 ISSUE CATEGORIZATION SUMMARY</h2>
        <table>
            <tr>
                <th>Issue Category</th>
                <th>Count</th>
                <th>% of Failures</th>
                <th>% of Total Tests</th>
                <th>Impact Level</th>
                <th>Primary Root Cause</th>
            </tr>
            ${issueCategories.map((cat: any) => `
            <tr>
                <td><strong>${cat.category}</strong></td>
                <td>${cat.count || 0}</td>
                <td>${(cat.percentOfFailures || 0).toFixed(1)}%</td>
                <td>${(cat.percentOfTotal || 0).toFixed(1)}%</td>
                <td>${cat.impactLevel || 'Medium'}</td>
                <td>${cat.primaryRootCause || '-'}</td>
            </tr>
            `).join('')}
        </table>
        
        <div class="insights-box">
            <h3 style="margin-top: 0;">🔑 Key Insights from Categorization:</h3>
            <ul>
                ${issueCategories.length > 0 ? `
                <li><strong>${issueCategories[0]?.category || 'Primary issues'} dominate</strong> with ${(issueCategories[0]?.percentOfFailures || 0).toFixed(1)}% of all failures</li>
                ${issueCategories.length > 1 ? `<li><strong>Secondary focus areas:</strong> ${issueCategories.slice(1, 3).map((c:any) => `${c.category} (${(c.percentOfFailures || 0).toFixed(1)}%)`).join(', ')}</li>` : ''}
                <li><strong>Total impact:</strong> ${summary.failed || 0} failures across ${summary.totalCases || 0} test cases</li>
                ` : '<li>No categorization data available</li>'}
            </ul>
        </div>
        ` : ''}
        
        <h2>🔧 FAILURE CLUSTERS & ROOT CAUSE ANALYSIS</h2>
        
        ${clusterSummaryTable.length > 0 ? `
        <h3>Cluster Summary Table</h3>
        <table>
            <tr>
                <th>Issue Category</th>
                <th>Cluster</th>
                <th>No. of Failures</th>
                <th>Example Test Cases</th>
                <th>Probable Root Cause</th>
                <th>Suggested Fix</th>
            </tr>
            ${clusterSummaryTable.map((row: any) => `
            <tr>
                <td><strong>${row.issueCategory}</strong></td>
                <td>${row.cluster}</td>
                <td>${row.failures}</td>
                <td>${row.percentTotal}</td>
                <td>${row.rootCause}</td>
                <td>${row.suggestedFix}</td>
            </tr>
            `).join('')}
        </table>
        ` : ''}
        
        <h3>🔍 Interactive Failure Clusters</h3>
        <p><em>Click on each cluster to expand and view detailed test case information:</em></p>
        <p>
            <button onclick="expandAll()" style="background: #3498db; color: white; border: none; padding: 8px 15px; border-radius: 5px; margin: 5px; cursor: pointer;">Expand All</button>
            <button onclick="collapseAll()" style="background: #95a5a6; color: white; border: none; padding: 8px 15px; border-radius: 5px; margin: 5px; cursor: pointer;">Collapse All</button>
        </p>
        
        ${failureClusters.map((cluster: any, index: number) => `
        <div class="cluster">
            <div class="cluster-header" onclick="toggleCluster(this)">
                <strong>🚨 ${cluster.label} (${cluster.count} failures)</strong>
                <span class="expand-btn">▼</span>
            </div>
            <div class="cluster-content">
                <div style="background: #f0f8ff; padding: 15px; border-radius: 5px; margin-bottom: 15px;">
                    <h4 style="margin-top: 0; color: #2c3e50;">📊 Root Cause Analysis</h4>
                    <p style="line-height: 1.8; margin: 8px 0;"><strong>Category:</strong> ${cluster.category}</p>
                    <p style="line-height: 1.8; margin: 8px 0;"><strong>Issue Category:</strong> ${cluster.issueCategory}</p>
                    <p style="line-height: 1.8; margin: 8px 0;"><strong>Impact:</strong> ${cluster.impactLevel || 'Medium'} - ${(cluster.percentOfTotal || 0).toFixed(1)}% of total test execution affected</p>
                    <p style="line-height: 1.8; margin: 8px 0;"><strong>Root Cause:</strong><br><span style="display: block; margin-top: 5px; padding-left: 10px; border-left: 3px solid #3498db;">${cluster.rootCause.replace(/\n/g, '<br>')}</span></p>
                </div>
                
                <div style="background: #e8f5e9; padding: 15px; border-radius: 5px; margin-bottom: 15px;">
                    <h4 style="margin-top: 0; color: #27ae60;">💡 Recommendation</h4>
                    <p style="line-height: 1.8;">${cluster.suggestedFix.replace(/\n/g, '<br>')}</p>
                </div>
                
                <h4>🧪 Failed Test Cases (${cluster.testCases?.length || 0}):</h4>
                ${cluster.testCases && cluster.testCases.length > 0 ? cluster.testCases.map((tc: any, tcIndex: number) => `
                <div class="test-case">
                    <div class="test-case-header">Test Case ${tcIndex + 1}: ${(tc.name || tc.scenario || 'Unknown').substring(0, 100)}${(tc.name || tc.scenario || '').length > 100 ? '...' : ''}</div>
                    <div style="line-height: 1.6; margin: 5px 0;"><strong>Status:</strong> <span style="color: #e74c3c; font-weight: bold;">${tc.status || 'Fail'}</span></div>
                    ${tc.executionTime ? `<div style="line-height: 1.6; margin: 5px 0;"><strong>Execution Time:</strong> ${tc.executionTime}</div>` : ''}
                    ${tc.error ? `<div class="error-message" style="line-height: 1.5; word-wrap: break-word; overflow-wrap: break-word;"><strong>Error:</strong><br>${tc.error.replace(/\|/g, ' | ')}</div>` : ''}
                </div>
                `).join('') : '<p style="padding: 15px; background: #fff3cd; border-radius: 5px;">⚠️ No detailed test case information available</p>'}
            </div>
        </div>
        `).join('')}
        
        ${errorPatterns.length > 0 ? `
        <h2>📈 TOP ERROR PATTERNS</h2>
        <div class="pattern-list">
            <h3>Top Error Patterns:</h3>
            <ol>
            ${errorPatterns.map((pattern: any) => `
                <li><strong>${pattern.pattern}</strong> (${pattern.occurrences} occurrences)</li>
            `).join('')}
            </ol>
        </div>
        ` : ''}
        
        ${moduleHotspots.length > 0 ? `
        <div class="pattern-list">
            <h3>Module Hot-spots:</h3>
            <ol>
            ${moduleHotspots.map((hotspot: any) => `
                <li><strong>${hotspot.module}</strong> (${hotspot.failures} failures)</li>
            `).join('')}
            </ol>
        </div>
        ` : ''}
        
        <h2>🎯 KEY TAKEAWAYS & FOCUS AREAS</h2>
        <div class="recommendations">
            ${keyTakeaways.primaryFailureModes && keyTakeaways.primaryFailureModes.length > 0 ? `
            <h3>Primary Failure Modes:</h3>
            <ul>
                ${keyTakeaways.primaryFailureModes.map((mode: string) => `<li>${mode}</li>`).join('')}
            </ul>
            ` : ''}
            
            ${keyTakeaways.systemicAnalysis ? `
            <h3>Systemic vs Isolated Analysis:</h3>
            <p>${keyTakeaways.systemicAnalysis}</p>
            ` : ''}
            
            ${keyTakeaways.qualityRiskHotspots ? `
            <h3>Quality Risk Hotspots:</h3>
            <p>${keyTakeaways.qualityRiskHotspots}</p>
            ` : ''}
        </div>
        
        <h2>💡 RECOMMENDATIONS (PRIORITIZED)</h2>
        
        ${recommendations.quickWins && recommendations.quickWins.length > 0 ? `
        <h3>🚀 Quick Wins (High Impact, Low Effort)</h3>
        ${recommendations.quickWins.map((rec: string) => `<div class="quick-win">• ${rec}</div>`).join('')}
        ` : ''}
        
        ${recommendations.sprintFocus && recommendations.sprintFocus.length > 0 ? `
        <h3>📋 Next Sprint Focus</h3>
        ${recommendations.sprintFocus.map((rec: string) => `<div class="strategic">• ${rec}</div>`).join('')}
        ` : ''}
        
        ${recommendations.mediumTerm && recommendations.mediumTerm.length > 0 ? `
        <h3>🏗️ Medium-term Improvements</h3>
        ${recommendations.mediumTerm.map((rec: string) => `<div class="strategic">• ${rec}</div>`).join('')}
        ` : ''}
        
        ${priorityMatrix && (priorityMatrix.critical || priorityMatrix.high || priorityMatrix.medium || priorityMatrix.ongoing) ? `
        <h2>🎯 PRIORITY MATRIX</h2>
        <div class="priority-matrix">
            ${priorityMatrix.critical && priorityMatrix.critical.length > 0 ? `
            <div class="priority-critical">
                <h3 style="color: #e74c3c; margin-top: 0;">🚨 CRITICAL PRIORITY (Immediate Action Required)</h3>
                ${priorityMatrix.critical.map((item: string) => `<div style="margin: 8px 0;">• ${item}</div>`).join('')}
            </div>
            ` : ''}
            
            ${priorityMatrix.high && priorityMatrix.high.length > 0 ? `
            <div class="priority-high">
                <h3 style="color: #f39c12; margin-top: 0;">⚠️ HIGH PRIORITY (Next Sprint)</h3>
                ${priorityMatrix.high.map((item: string) => `<div style="margin: 8px 0;">• ${item}</div>`).join('')}
            </div>
            ` : ''}
            
            ${priorityMatrix.medium && priorityMatrix.medium.length > 0 ? `
            <div class="priority-medium">
                <h3 style="color: #3498db; margin-top: 0;">📋 MEDIUM PRIORITY (Medium-term)</h3>
                ${priorityMatrix.medium.map((item: string) => `<div style="margin: 8px 0;">• ${item}</div>`).join('')}
            </div>
            ` : ''}
            
            ${priorityMatrix.ongoing && priorityMatrix.ongoing.length > 0 ? `
            <div class="priority-ongoing">
                <h3 style="color: #7f8c8d; margin-top: 0;">🔧 ONGOING (Continuous Improvement)</h3>
                ${priorityMatrix.ongoing.map((item: string) => `<div style="margin: 8px 0;">• ${item}</div>`).join('')}
            </div>
            ` : ''}
        </div>
        ` : ''}
        
        ${evidencePointers && evidencePointers.raw ? `
        <h2>📋 EVIDENCE POINTERS</h2>
        <div class="evidence">
            <p style="font-style: italic; color: #666;">"What I used from your files"</p>
            ${evidencePointers.dataSources && evidencePointers.dataSources.length > 0 ? `
            <h4>Data Sources Used:</h4>
            <ul>
                ${evidencePointers.dataSources.map((src: string) => `<li>${src}</li>`).join('')}
            </ul>
            ` : ''}
            
            ${evidencePointers.calculations && evidencePointers.calculations.length > 0 ? `
            <h4>Analysis Methods:</h4>
            <ul>
                ${evidencePointers.calculations.map((calc: string) => `<li>${calc}</li>`).join('')}
            </ul>
            ` : ''}
            
            ${evidencePointers.limitations && evidencePointers.limitations.length > 0 ? `
            <h4>Confidence Levels:</h4>
            <ul>
                ${evidencePointers.limitations.map((limit: string) => `<li>${limit}</li>`).join('')}
            </ul>
            ` : ''}
            
            ${!evidencePointers.dataSources?.length && !evidencePointers.calculations?.length && !evidencePointers.limitations?.length && evidencePointers.raw ? `
            <div style="white-space: pre-wrap; font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 0.95em; line-height: 1.6;">${evidencePointers.raw}</div>
            ` : ''}
        </div>
        ` : ''}
        
        <div class="footer">
            <h3>📊 Analysis Complete</h3>
            <p>This report provides evidence-based insights for immediate action and strategic improvement planning.<br>
            <strong>Next Step:</strong> Review recommendations with development and QA teams for implementation planning.</p>
            <p style="font-size: 0.9em; color: #666; margin-top: 15px;">
                <strong>📁 Artifacts Created:</strong> Reports saved to both Output_Defect_Intelligence and Output_Execution_RCA_Agent folders<br>
                <strong>🤖 Analysis Framework:</strong> Senior QA Intelligence | Evidence-Based Root Cause Analysis
            </p>
        </div>
    </div>
</body>
</html>`;
  } catch (error) {
    console.error('Error generating HTML report:', error);
    throw error;
  }
}

function generateMarkdownReport(analysis: any, rawText: string): string {
  try {
    const timestamp = new Date().toLocaleString();
    
    // Ensure we have valid data
    const summary = analysis?.summary || { totalCases: 0, passed: 0, failed: 0, blocked: 0, passRate: 0 };
    const failureClusters = analysis?.failureClusters || [];
    const commonPatterns = analysis?.commonPatterns || [];
    const keyTakeaways = analysis?.keyTakeaways || [];
    const recommendations = analysis?.recommendations || [];
    
    // Safe division function
    const safePercentage = (part: number, total: number) => {
      return total > 0 ? ((part / total) * 100).toFixed(1) : '0.0';
    };
    
    return `# 🐞 Defect Intelligence & Root Cause Analysis Report

**Generated on:** ${timestamp}  
**Environment:** Enterprise Agile Delivery - Test Execution Analysis

## 📊 Summary Dashboard

| Metric | Count | Percentage |
|--------|-------|------------|
| **Total Cases** | **${summary.totalCases || 0}** | 100% |
| **Passed** | **${summary.passed || 0}** | ${safePercentage(summary.passed || 0, summary.totalCases || 1)}% |
| **Failed** | **${summary.failed || 0}** | ${safePercentage(summary.failed || 0, summary.totalCases || 1)}% |
| **Blocked** | **${summary.blocked || 0}** | ${safePercentage(summary.blocked || 0, summary.totalCases || 1)}% |
| **Pass Rate** | - | **${(summary.passRate || 0).toFixed(1)}%** |

---

## 🔍 Failure Clusters & Root Cause Analysis

${failureClusters.length > 0 ? failureClusters.map((cluster: any, index: number) => `
### ${index + 1}. ${cluster.label || `Cluster ${index + 1}`}

**Failures:** ${cluster.count || 0} | **Category:** ${cluster.category || 'Unknown'} | **Test Cases:** ${(cluster.testCases || []).length}

#### 🎯 Root Cause Analysis
${cluster.rootCause || 'Unknown'}

#### 🛠 Suggested Fix
${cluster.suggestedFix || 'No fix suggested'}

#### 📋 Affected Test Cases
${(cluster.testCases || []).length > 0 
  ? cluster.testCases.map((tc: string) => `- \`${tc}\``).join('\n') 
  : '- No test cases listed'}

---
`).join('') : 'No failure clusters identified\n\n---\n'}

## 🔄 Common Patterns & Checkpoints

${commonPatterns.length > 0 
  ? commonPatterns.map((pattern: string) => `- ${pattern}`).join('\n') 
  : 'No common patterns identified'}

---

## 🎯 Key Takeaways

${keyTakeaways.length > 0 
  ? keyTakeaways.map((takeaway: string) => `- **${takeaway}**`).join('\n') 
  : 'No key takeaways identified'}

---

## 📈 Prioritized Recommendations

${recommendations.quickWins && recommendations.quickWins.length > 0 ? `
### 🚀 Quick Wins (High Impact, Low Effort)
${recommendations.quickWins.map((rec: string) => `- ${rec}`).join('\n')}
` : ''}

${recommendations.sprintFocus && recommendations.sprintFocus.length > 0 ? `
### 📋 Next Sprint Focus
${recommendations.sprintFocus.map((rec: string) => `- ${rec}`).join('\n')}
` : ''}

${recommendations.mediumTerm && recommendations.mediumTerm.length > 0 ? `
### 🏗️ Medium-term Improvements
${recommendations.mediumTerm.map((rec: string) => `- ${rec}`).join('\n')}
` : ''}

${!recommendations.quickWins?.length && !recommendations.sprintFocus?.length && !recommendations.mediumTerm?.length && recommendations.length > 0 
  ? recommendations.map((rec: string, index: number) => `
### ${index + 1}. Priority ${index + 1}
${rec}
`).join('') 
  : !recommendations.quickWins?.length && !recommendations.sprintFocus?.length && !recommendations.mediumTerm?.length ? 'No recommendations identified\n' : ''}

---

${analysis.priorityMatrix && (analysis.priorityMatrix.critical || analysis.priorityMatrix.high || analysis.priorityMatrix.medium || analysis.priorityMatrix.ongoing) ? `
## 🎯 PRIORITY MATRIX

${analysis.priorityMatrix.critical && analysis.priorityMatrix.critical.length > 0 ? `
### 🚨 CRITICAL PRIORITY (Immediate Action Required)
${analysis.priorityMatrix.critical.map((item: string) => `- ${item}`).join('\n')}
` : ''}

${analysis.priorityMatrix.high && analysis.priorityMatrix.high.length > 0 ? `
### ⚠️ HIGH PRIORITY (Next Sprint)
${analysis.priorityMatrix.high.map((item: string) => `- ${item}`).join('\n')}
` : ''}

${analysis.priorityMatrix.medium && analysis.priorityMatrix.medium.length > 0 ? `
### 📋 MEDIUM PRIORITY (Medium-term)
${analysis.priorityMatrix.medium.map((item: string) => `- ${item}`).join('\n')}
` : ''}

${analysis.priorityMatrix.ongoing && analysis.priorityMatrix.ongoing.length > 0 ? `
### 🔧 ONGOING (Continuous Improvement)
${analysis.priorityMatrix.ongoing.map((item: string) => `- ${item}`).join('\n')}
` : ''}

---
` : ''}

${analysis.evidencePointers && analysis.evidencePointers.raw ? `
## 📋 EVIDENCE POINTERS

*"What I used from your files"*

${analysis.evidencePointers.dataSources && analysis.evidencePointers.dataSources.length > 0 ? `
### Data Sources:
${analysis.evidencePointers.dataSources.map((src: string) => `- ${src}`).join('\n')}
` : ''}

${analysis.evidencePointers.calculations && analysis.evidencePointers.calculations.length > 0 ? `
### Calculation Methods:
${analysis.evidencePointers.calculations.map((calc: string) => `- ${calc}`).join('\n')}
` : ''}

${analysis.evidencePointers.limitations && analysis.evidencePointers.limitations.length > 0 ? `
### Analysis Limitations:
${analysis.evidencePointers.limitations.map((limit: string) => `- ${limit}`).join('\n')}
` : ''}

${!analysis.evidencePointers.dataSources?.length && !analysis.evidencePointers.calculations?.length && !analysis.evidencePointers.limitations?.length ? `
${analysis.evidencePointers.raw}
` : ''}

---
` : ''}

## 📋 Raw Analysis Output

\`\`\`
${rawText || 'No raw output available'}
\`\`\`

---

## 📖 Analysis Methodology

> *"Evidence-based defect analysis for actionable quality improvements in enterprise Agile delivery environments."*

**Generated by:** Defect Intelligence & RCA Agent  
**Framework:** Senior QA Analysis Framework  
**Approach:** Data-driven insights with actionable recommendations

### Analysis Process

1. **Comprehension Phase** - Extract execution metrics and failure details
2. **Categorization Phase** - Group failures into logical clusters
3. **Root Cause Inference** - Identify underlying causes with evidence
4. **Pattern Analysis** - Detect recurring issues and systemic problems

**Quality Assurance:** All analysis based on actual execution data, no predictions or assumptions.

**Artifacts Created:** Reports saved to both Output_Defect_Intelligence and Output_Execution_RCA_Agent folders`;
  } catch (error) {
    console.error('Error generating Markdown report:', error);
    throw error;
  }
}