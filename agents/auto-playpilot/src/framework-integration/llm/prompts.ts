/**
 * Prompt templates for the LLM-assisted phases of framework integration.
 * Kept in one place so they can be reviewed and version-controlled together.
 */
import {
  FrameworkProfile,
  PageObjectInfo,
  TestCase,
  TestDataSet,
  TestSpecInfo,
} from '../types';
import { LLMMessage } from './LLMClient';

const SYSTEM_BASE =
  'You are an expert test-automation engineer integrated into the Auto-Playpilot agent. ' +
  'Your job is to compare and generate test code that matches an existing framework exactly. ' +
  'You never invent features, you only translate provided test cases and data into framework-native code.';

// ── Phase 4: semantic similarity ─────────────────────────────────────────────

export function similarTestPrompt(
  incoming: TestCase,
  candidates: { id: string; title: string; filePath: string }[],
): LLMMessage[] {
  return [
    { role: 'system', content: SYSTEM_BASE },
    {
      role: 'user',
      content: `Determine if any existing test already covers the incoming test case (same behavior, regardless of wording).

INCOMING TEST CASE:
${JSON.stringify(incoming, null, 2)}

EXISTING CANDIDATE TESTS (same feature):
${JSON.stringify(candidates, null, 2)}

Return JSON:
{
  "duplicate": true|false,
  "matchedTestTitle": "<title>" | null,
  "matchedFilePath": "<path>" | null,
  "confidence": 0..1,
  "reasoning": "<one short sentence>"
}`,
    },
  ];
}

export function methodReusePrompt(
  stepDescription: string,
  existingMethods: string[],
): LLMMessage[] {
  return [
    { role: 'system', content: SYSTEM_BASE },
    {
      role: 'user',
      content: `Given this test step and the list of existing page-object methods, decide if one of them already implements this step (semantically).

STEP: ${stepDescription}

EXISTING METHODS:
${existingMethods.join('\n')}

Return JSON:
{
  "match": "<methodName>" | null,
  "confidence": 0..1
}`,
    },
  ];
}

// ── Phase 5: code generation ─────────────────────────────────────────────────

export function pageObjectPrompt(
  profile: FrameworkProfile,
  featureName: string,
  requiredMethods: string[],
  testCases: TestCase[],
  fewShotPage: { filePath: string; content: string } | null,
): LLMMessage[] {
  const fewShot = fewShotPage
    ? `\n\nREFERENCE PAGE OBJECT (match this style EXACTLY — imports, base class, naming, locator strategy):\nFile: ${fewShotPage.filePath}\n\`\`\`ts\n${fewShotPage.content}\n\`\`\``
    : '';

  return [
    { role: 'system', content: SYSTEM_BASE },
    {
      role: 'user',
      content: `Generate a Page Object for the "${featureName}" feature.

FRAMEWORK PROFILE:
- Framework: ${profile.framework}
- Language: ${profile.language}
- Base class: ${profile.baseClasses.page || 'BasePage'}
- Locator strategy: ${profile.locatorStrategy}
- Import style: ${profile.importStyle}
- Path aliases: ${JSON.stringify(profile.pathAliases)}

REQUIRED METHODS (must all exist):
${requiredMethods.join('\n')}

TEST CASES THAT WILL USE THIS PAGE (for context only):
${JSON.stringify(testCases.map((c) => ({ id: c.id, title: c.title, steps: c.steps })), null, 2)}
${fewShot}

Return ONLY the TypeScript source code for the page object. No markdown, no commentary.`,
    },
  ];
}

export function specPrompt(
  profile: FrameworkProfile,
  featureName: string,
  testCases: TestCase[],
  dataSets: TestDataSet[] | null,
  pageClassName: string,
  fewShotSpec: { filePath: string; content: string } | null,
): LLMMessage[] {
  const fewShot = fewShotSpec
    ? `\n\nREFERENCE SPEC (match this style EXACTLY — imports, describe/test structure, Allure metadata, fixture usage):\nFile: ${fewShotSpec.filePath}\n\`\`\`ts\n${fewShotSpec.content}\n\`\`\``
    : '';
  return [
    { role: 'system', content: SYSTEM_BASE },
    {
      role: 'user',
      content: `Generate a Playwright/TypeScript spec file for the "${featureName}" feature.

FRAMEWORK PROFILE:
- Framework: ${profile.framework}
- Test runner: ${profile.testRunner}
- Reporter: ${profile.reporter}
- Path aliases: ${JSON.stringify(profile.pathAliases)}
- Import style: ${profile.importStyle}

PAGE OBJECT CLASS: ${pageClassName}

TEST CASES TO IMPLEMENT (one test() per case):
${JSON.stringify(testCases, null, 2)}

DATA SETS (if non-empty, use data-driven loop, import from <feature>.data file):
${dataSets ? JSON.stringify(dataSets, null, 2) : 'NONE'}
${fewShot}

Return ONLY the TypeScript source code for the spec. No markdown, no commentary.`,
    },
  ];
}
