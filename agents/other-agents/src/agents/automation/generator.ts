/**
 * Phase 3 Multi-Call Sequential Generation
 * 
 * Implements a reliable multi-step approach for generating Playwright automation frameworks
 * by breaking down the generation into focused API calls.
 */

import { generateChatCompletion, GOOGLE_CONFIG } from '@/infrastructure/llm/gemini';
import { generateWithOpenAI } from '@/infrastructure/llm/openai';
import { generateWithClaude } from '@/infrastructure/llm/claude';
import { generateWithAzureFoundry } from '@/infrastructure/llm/azure-foundry';
import { getModelConfig } from '@/infrastructure/llm/modelMapping';
import { Phase2Output } from '@/types';
import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY || '');

/**
 * Universal content generation supporting all providers
 */
async function generateContent(prompt: string, modelName?: string): Promise<string> {
  const modelConfig = getModelConfig(modelName || 'Gemini Flash');
  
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
      return await generateWithOpenAI(enhancedPrompt, { 
        model: modelConfig.model,
        temperature: GOOGLE_CONFIG.temperature,
        enhancePrompt: false
      });
    } else if (modelConfig.provider === 'anthropic') {
      return await generateWithClaude(enhancedPrompt, { 
        model: modelConfig.model,
        temperature: GOOGLE_CONFIG.temperature,
        enhancePrompt: false
      });
    } else if (modelConfig.provider === 'azure_foundry') {
      return await generateWithAzureFoundry(enhancedPrompt, {
        model: modelConfig.model,
        temperature: GOOGLE_CONFIG.temperature,
        enhancePrompt: false
      });
    } else {
      // Default to Gemini
      const messages = [{ role: 'user', content: enhancedPrompt }];
      return await generateChatCompletion(messages, {
        model: modelConfig.model,
        temperature: GOOGLE_CONFIG.temperature
      });
    }
  } catch (error: any) {
    // Auto-fallback to Gemini if OpenAI is blocked by corporate firewall
    if (error?.message?.includes('BLOCKED_BY_FIREWALL') && modelConfig.provider === 'openai') {
      console.warn('⚠️ OpenAI blocked by firewall, falling back to Gemini Flash');
      const model = genAI.getGenerativeModel({ 
        model: 'gemini-2.0-flash',
        generationConfig: {
          temperature: GOOGLE_CONFIG.temperature,
          maxOutputTokens: GOOGLE_CONFIG.maxOutputTokens,
        }
      });
      const result = await model.generateContent(enhancedPrompt);
      return result.response.text();
    }
    
    console.error(`Error generating content with ${modelConfig.provider}:`, error);
    throw error;
  }
}

export interface FrameworkManifest {
  projectStructure: {
    projectName: string;
    description: string;
    techStack: string[];
    folderStructure: Array<{
      path: string;
      description: string;
    }>;
  };
  testFilesManifest: Array<{
    filepath: string;
    filename: string;
    testCasesMapped: string[];
    userStoriesCovered: string[];
    description: string;
    pageObjectsNeeded: string[];
    fixturesNeeded: string[];
    testDataNeeded: string[];
    estimatedLinesOfCode: number;
  }>;
  pageObjectsManifest: Array<{
    filepath: string;
    filename: string;
    className: string;
    pagesCovered: string[];
    methods: string[];
    locators: string[];
    estimatedLinesOfCode: number;
  }>;
  fixturesManifest: Array<{
    filepath: string;
    filename: string;
    purpose: string;
    exportedFixtures: string[];
  }>;
  testDataManifest: Array<{
    filepath: string;
    filename: string;
    dataTypes: string[];
    format: string;
  }>;
  utilitiesManifest: Array<{
    filepath: string;
    filename: string;
    functions: string[];
  }>;
  typesManifest: Array<{
    filepath: string;
    filename: string;
    interfaces: string[];
  }>;
  configurationManifest: Array<{
    filepath: string;
    filename: string;
    purpose: string;
  }>;
  totalEstimatedFiles: number;
  totalEstimatedLOC: number;
}

export interface GeneratedFile {
  filepath: string;
  filename: string;
  content: string;
  type: string;
  metadata?: any;
  generatedSuccessfully: boolean;
  error?: string;
}

/**
 * Step 1: Generate Framework Manifest
 * Creates a blueprint of all files that need to be generated
 */
export async function generateFrameworkManifest(phase2Results: Phase2Output, modelName?: string): Promise<FrameworkManifest> {
  console.log('📋 Step 1: Generating framework manifest...');
  
  const prompt = `You are a Senior Test Automation Architect. Analyze the test cases and generate a comprehensive automation framework manifest.

PHASE 2 TEST CASES:
${JSON.stringify(phase2Results, null, 2)}

Generate a detailed manifest (blueprint) of ALL files that need to be created for a complete Playwright TypeScript automation framework.

CRITICAL: Generate ONLY the manifest/blueprint with metadata. Do NOT generate actual code yet.

Output MUST be valid JSON with this structure:
{
  "projectStructure": {
    "projectName": "Playwright Automation Framework",
    "description": "Enterprise-grade test automation framework",
    "techStack": ["Playwright", "TypeScript", "Node.js"],
    "folderStructure": [
      {"path": "/tests/functional", "description": "Functional test suites"},
      {"path": "/tests/smoke", "description": "Smoke test suites"},
      {"path": "/pages", "description": "Page Object Model classes"},
      {"path": "/fixtures", "description": "Test fixtures for setup/teardown"},
      {"path": "/test-data", "description": "Test data files"},
      {"path": "/types", "description": "TypeScript type definitions"},
      {"path": "/utils", "description": "Utility functions"},
      {"path": "/config", "description": "Configuration files"}
    ]
  },
  "testFilesManifest": [
    {
      "filepath": "/tests/functional/login.spec.ts",
      "filename": "login.spec.ts",
      "testCasesMapped": ["TC001-001", "TC001-002"],
      "userStoriesCovered": ["US001"],
      "description": "Login functionality tests",
      "pageObjectsNeeded": ["LoginPage", "DashboardPage"],
      "fixturesNeeded": ["authFixture"],
      "testDataNeeded": ["validUsers", "invalidCredentials"],
      "estimatedLinesOfCode": 120
    }
  ],
  "pageObjectsManifest": [
    {
      "filepath": "/pages/LoginPage.ts",
      "filename": "LoginPage.ts",
      "className": "LoginPage",
      "pagesCovered": ["Login", "Authentication"],
      "methods": ["navigate()", "login()", "getErrorMessage()"],
      "locators": ["usernameInput", "passwordInput", "loginButton", "errorMessage"],
      "estimatedLinesOfCode": 80
    }
  ],
  "fixturesManifest": [
    {
      "filepath": "/fixtures/authFixtures.ts",
      "filename": "authFixtures.ts",
      "purpose": "Authentication setup and teardown",
      "exportedFixtures": ["authenticatedUser", "guestUser"]
    }
  ],
  "testDataManifest": [
    {
      "filepath": "/test-data/users.json",
      "filename": "users.json",
      "dataTypes": ["validUsers", "invalidCredentials", "testAccounts"],
      "format": "JSON"
    }
  ],
  "utilitiesManifest": [
    {
      "filepath": "/utils/helpers.ts",
      "filename": "helpers.ts",
      "functions": ["generateRandomEmail", "formatDate", "waitForApiResponse"]
    }
  ],
  "typesManifest": [
    {
      "filepath": "/types/user.types.ts",
      "filename": "user.types.ts",
      "interfaces": ["User", "Credentials", "LoginResponse"]
    }
  ],
  "configurationManifest": [
    {
      "filepath": "/playwright.config.ts",
      "filename": "playwright.config.ts",
      "purpose": "Playwright configuration for multi-environment testing"
    },
    {
      "filepath": "/package.json",
      "filename": "package.json",
      "purpose": "Project dependencies and scripts"
    },
    {
      "filepath": "/tsconfig.json",
      "filename": "tsconfig.json",
      "purpose": "TypeScript compiler configuration"
    }
  ],
  "totalEstimatedFiles": 15,
  "totalEstimatedLOC": 2500
}

IMPORTANT: Respond with ONLY valid JSON. No markdown, no explanations, just the JSON object.`;

  const systemPrompt = 'You are a Senior Test Automation Architect. Generate ONLY valid JSON manifests for automation frameworks. No markdown formatting, no code blocks, just clean JSON.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  const response = await generateContent(fullPrompt, modelName);
  
  // Extract and parse JSON
  let jsonStr = response;
  const jsonMatch = response.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    jsonStr = jsonMatch[0];
  }
  
  const manifest = JSON.parse(jsonStr);
  console.log(`✅ Manifest generated: ${manifest.totalEstimatedFiles} files planned`);
  
  return manifest;
}

/**
 * Step 2: Generate Individual Test File
 */
export async function generateTestFile(
  fileSpec: FrameworkManifest['testFilesManifest'][0],
  phase2Results: Phase2Output,
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`📝 Generating test file: ${fileSpec.filename}`);
  
  const relevantTestCases = phase2Results.testSuites
    .flatMap(suite => suite.testCases)
    .filter(tc => fileSpec.testCasesMapped.includes(tc.testCaseId));

  const prompt = `Generate a complete Playwright TypeScript test file for: ${fileSpec.description}

TEST FILE SPECIFICATION:
- File: ${fileSpec.filepath}
- Test Cases to Cover: ${fileSpec.testCasesMapped.join(', ')}
- User Stories: ${fileSpec.userStoriesCovered.join(', ')}
- Page Objects Available: ${fileSpec.pageObjectsNeeded.join(', ')}
- Fixtures Available: ${fileSpec.fixturesNeeded.join(', ')}

TEST CASE DETAILS:
${JSON.stringify(relevantTestCases, null, 2)}

REQUIREMENTS:
1. Use TypeScript with strong typing
2. Import required page objects: ${fileSpec.pageObjectsNeeded.map(po => `import { ${po} } from '../pages/${po}'`).join('; ')}
3. Follow Playwright best practices (auto-wait, no fixed sleeps)
4. Use data-driven approach with test.each where applicable
5. Include traceability comments mapping to test case IDs
6. Business-focused assertions
7. Proper test categorization with test.describe

CRITICAL: Generate ONLY the TypeScript test file code. Do NOT wrap in JSON or markdown code blocks. 
Start directly with the imports.`;

  const systemPrompt = 'You are a Playwright TypeScript expert. Generate clean, production-ready test code. Output ONLY TypeScript code, no markdown, no JSON wrapping, no explanations.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    
    // Clean up any markdown code blocks if present
    let cleanedContent = content;
    const codeBlockMatch = content.match(/```(?:typescript|ts)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: fileSpec.filepath,
      filename: fileSpec.filename,
      content: cleanedContent.trim(),
      type: 'test',
      metadata: {
        testCasesMapped: fileSpec.testCasesMapped,
        userStoriesCovered: fileSpec.userStoriesCovered
      },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${fileSpec.filename}:`, error);
    return {
      filepath: fileSpec.filepath,
      filename: fileSpec.filename,
      content: '',
      type: 'test',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 3: Generate Individual Page Object
 */
export async function generatePageObject(
  poSpec: FrameworkManifest['pageObjectsManifest'][0],
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`🏛️ Generating page object: ${poSpec.filename}`);
  
  const prompt = `Generate a Playwright TypeScript Page Object class for: ${poSpec.className}

PAGE OBJECT SPECIFICATION:
- Class Name: ${poSpec.className}
- File: ${poSpec.filepath}
- Pages Covered: ${poSpec.pagesCovered.join(', ')}
- Methods: ${poSpec.methods.join(', ')}
- Locators: ${poSpec.locators.join(', ')}

REQUIREMENTS:
1. Use TypeScript class with Page parameter in constructor
2. Strong typing for all properties and methods
3. Private locators, public business methods
4. Use data-testid for stable selectors (assume they exist)
5. Include JSDoc comments
6. Follow Page Object Model best practices
7. Async/await for all Playwright actions
8. Proper error handling

EXAMPLE STRUCTURE:
import { Page, Locator } from '@playwright/test';

export class ${poSpec.className} {
  private readonly page: Page;
  private readonly locator1: Locator;
  
  constructor(page: Page) { }
  
  async method1() { }
}

CRITICAL: Generate ONLY the TypeScript Page Object code. No markdown, no JSON, no explanations.
Start directly with the import statement.`;

  const systemPrompt = 'You are a Playwright TypeScript expert specializing in Page Object Model design. Generate clean, production-ready Page Object classes. Output ONLY TypeScript code.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    
    let cleanedContent = content;
    const codeBlockMatch = content.match(/```(?:typescript|ts)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: poSpec.filepath,
      filename: poSpec.filename,
      content: cleanedContent.trim(),
      type: 'pageObject',
      metadata: {
        className: poSpec.className,
        pagesCovered: poSpec.pagesCovered
      },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${poSpec.filename}:`, error);
    return {
      filepath: poSpec.filepath,
      filename: poSpec.filename,
      content: '',
      type: 'pageObject',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 4: Generate Fixtures
 */
export async function generateFixture(
  fixtureSpec: FrameworkManifest['fixturesManifest'][0],
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`🔧 Generating fixture: ${fixtureSpec.filename}`);
  
  const prompt = `Generate Playwright TypeScript fixtures for: ${fixtureSpec.purpose}

FIXTURE SPECIFICATION:
- File: ${fixtureSpec.filepath}
- Purpose: ${fixtureSpec.purpose}
- Fixtures to Export: ${fixtureSpec.exportedFixtures.join(', ')}

REQUIREMENTS:
1. Use Playwright's test.extend() pattern
2. TypeScript typing for fixtures
3. Proper setup and teardown
4. Export extended test object

EXAMPLE STRUCTURE:
import { test as base } from '@playwright/test';

type CustomFixtures = {
  fixture1: ReturnType;
};

export const test = base.extend<CustomFixtures>({ });

CRITICAL: Generate ONLY TypeScript fixture code. No markdown, no JSON.`;

  const systemPrompt = 'You are a Playwright fixtures expert. Generate clean fixture code. Output ONLY TypeScript code.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    let cleanedContent = content;
    const codeBlockMatch = content.match(/```(?:typescript|ts)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: fixtureSpec.filepath,
      filename: fixtureSpec.filename,
      content: cleanedContent.trim(),
      type: 'fixture',
      metadata: { purpose: fixtureSpec.purpose },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${fixtureSpec.filename}:`, error);
    return {
      filepath: fixtureSpec.filepath,
      filename: fixtureSpec.filename,
      content: '',
      type: 'fixture',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 5: Generate Test Data
 */
export async function generateTestData(
  dataSpec: FrameworkManifest['testDataManifest'][0],
  phase2Results: Phase2Output,
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`📊 Generating test data: ${dataSpec.filename}`);
  
  const prompt = `Generate test data file: ${dataSpec.filename}

DATA SPECIFICATION:
- Data Types: ${dataSpec.dataTypes.join(', ')}
- Format: ${dataSpec.format}

Based on test cases from Phase 2, generate realistic test data.

REQUIREMENTS:
1. Valid JSON format
2. Realistic data values
3. Cover positive and negative scenarios
4. Include edge cases

CRITICAL: Generate ONLY the JSON data. No code, no markdown.`;

  const systemPrompt = 'You are a test data expert. Generate realistic test data in JSON format. Output ONLY JSON.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    let cleanedContent = content;
    const jsonMatch = content.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      cleanedContent = jsonMatch[0];
    }
    
    return {
      filepath: dataSpec.filepath,
      filename: dataSpec.filename,
      content: cleanedContent.trim(),
      type: 'testData',
      metadata: { dataTypes: dataSpec.dataTypes },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${dataSpec.filename}:`, error);
    return {
      filepath: dataSpec.filepath,
      filename: dataSpec.filename,
      content: '{}',
      type: 'testData',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 6: Generate Utilities
 */
export async function generateUtility(
  utilSpec: FrameworkManifest['utilitiesManifest'][0],
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`🛠️ Generating utility: ${utilSpec.filename}`);
  
  const prompt = `Generate utility functions file: ${utilSpec.filename}

UTILITIES SPECIFICATION:
- Functions: ${utilSpec.functions.join(', ')}

REQUIREMENTS:
1. TypeScript with proper typing
2. Export each function
3. Include JSDoc comments
4. Error handling

CRITICAL: Generate ONLY TypeScript utility code. No markdown.`;

  const systemPrompt = 'You are a TypeScript utilities expert. Generate clean utility functions. Output ONLY TypeScript code.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    let cleanedContent = content;
    const codeBlockMatch = content.match(/```(?:typescript|ts)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: utilSpec.filepath,
      filename: utilSpec.filename,
      content: cleanedContent.trim(),
      type: 'utility',
      metadata: { functions: utilSpec.functions },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${utilSpec.filename}:`, error);
    return {
      filepath: utilSpec.filepath,
      filename: utilSpec.filename,
      content: '',
      type: 'utility',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 7: Generate Type Definitions
 */
export async function generateTypes(
  typeSpec: FrameworkManifest['typesManifest'][0],
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`📐 Generating types: ${typeSpec.filename}`);
  
  const prompt = `Generate TypeScript type definitions file: ${typeSpec.filename}

TYPE SPECIFICATION:
- Interfaces: ${typeSpec.interfaces.join(', ')}

REQUIREMENTS:
1. Export all interfaces
2. Proper TypeScript typing
3. Include comments
4. Follow naming conventions

CRITICAL: Generate ONLY TypeScript interface definitions. No markdown.`;

  const systemPrompt = 'You are a TypeScript type definitions expert. Generate clean interface definitions. Output ONLY TypeScript code.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    let cleanedContent = content;
    const codeBlockMatch = content.match(/```(?:typescript|ts)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: typeSpec.filepath,
      filename: typeSpec.filename,
      content: cleanedContent.trim(),
      type: 'types',
      metadata: { interfaces: typeSpec.interfaces },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${typeSpec.filename}:`, error);
    return {
      filepath: typeSpec.filepath,
      filename: typeSpec.filename,
      content: '',
      type: 'types',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Step 8: Generate Configuration File
 */
export async function generateConfigFile(
  configSpec: FrameworkManifest['configurationManifest'][0],
  modelName?: string
): Promise<GeneratedFile> {
  console.log(`⚙️ Generating config: ${configSpec.filename}`);
  
  const prompt = `Generate configuration file: ${configSpec.filename}

PURPOSE: ${configSpec.purpose}

REQUIREMENTS:
${configSpec.filename === 'playwright.config.ts' ? `
- Multi-browser support (chromium, firefox, webkit)
- Multi-environment configuration (dev, qa, staging, prod)
- Parallel execution settings
- Screenshot/video on failure
- Retry strategy
- TypeScript configuration
` : configSpec.filename === 'package.json' ? `
- Dependencies: @playwright/test, typescript
- DevDependencies: @types/node
- Scripts: test, test:headed, test:debug, test:report, test:ui
- Proper versioning
` : configSpec.filename === 'tsconfig.json' ? `
- Strict TypeScript settings
- ES2020 target
- Module resolution
- Proper paths
` : ''}

CRITICAL: Generate ONLY the file content. No markdown, no explanations.`;

  const systemPrompt = 'You are a configuration expert. Generate production-ready config files. Output ONLY the file content.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    let cleanedContent = content;
    
    // Remove code blocks
    const codeBlockMatch = content.match(/```(?:typescript|ts|json)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      cleanedContent = codeBlockMatch[1];
    }
    
    return {
      filepath: configSpec.filepath,
      filename: configSpec.filename,
      content: cleanedContent.trim(),
      type: 'configuration',
      metadata: { purpose: configSpec.purpose },
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error(`❌ Failed to generate ${configSpec.filename}:`, error);
    return {
      filepath: configSpec.filepath,
      filename: configSpec.filename,
      content: '',
      type: 'configuration',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}

/**
 * Generate README documentation
 */
export async function generateDocumentation(
  manifest: FrameworkManifest,
  modelName?: string
): Promise<GeneratedFile> {
  console.log('📚 Generating documentation...');
  
  const prompt = `Generate a comprehensive README.md for the Playwright automation framework.

PROJECT: ${manifest.projectStructure.projectName}
DESCRIPTION: ${manifest.projectStructure.description}
TECH STACK: ${manifest.projectStructure.techStack.join(', ')}

Include sections for:
1. Project Overview
2. Prerequisites
3. Installation Steps
4. Project Structure
5. Running Tests
6. Configuration
7. Writing New Tests
8. CI/CD Integration
9. Troubleshooting

Make it professional and comprehensive.

CRITICAL: Generate ONLY markdown content. No code blocks wrapping the markdown.`;

  const systemPrompt = 'You are a technical documentation expert. Generate clear, professional documentation. Output ONLY markdown content.';
  const fullPrompt = `${systemPrompt}\n\n${prompt}`;

  try {
    const content = await generateContent(fullPrompt, modelName);
    
    return {
      filepath: '/README.md',
      filename: 'README.md',
      content: content.trim(),
      type: 'documentation',
      generatedSuccessfully: true
    };
  } catch (error) {
    console.error('❌ Failed to generate documentation:', error);
    return {
      filepath: '/README.md',
      filename: 'README.md',
      content: '# Automation Framework\n\nSetup instructions needed.',
      type: 'documentation',
      generatedSuccessfully: false,
      error: String(error)
    };
  }
}
