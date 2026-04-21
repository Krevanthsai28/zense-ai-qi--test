import { NextRequest, NextResponse } from 'next/server';
import { generateChatCompletion } from '@/infrastructure/llm/gemini';
import { SYSTEM_PROMPTS, PHASE_PROMPTS } from '@/agents/prompts';
import { Phase2QualityValidator } from '@/agents/test-intelligence/validator';

// Helper function to fix incomplete JSON
function fixIncompleteJson(jsonStr: string): string {
  try {
    JSON.parse(jsonStr);
    return jsonStr;
  } catch (error) {
    console.log('🔧 Attempting to fix incomplete JSON...');
    let fixed = jsonStr.trim();
    let braceCount = 0;
    let bracketCount = 0;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < fixed.length; i++) {
      const char = fixed[i];
      if (escaped) { escaped = false; continue; }
      if (char === '\\') { escaped = true; continue; }
      if (char === '"') { inString = !inString; continue; }
      if (!inString) {
        if (char === '{') braceCount++;
        else if (char === '}') braceCount--;
        else if (char === '[') bracketCount++;
        else if (char === ']') bracketCount--;
      }
    }
    if (inString) {
      const lastQuote = fixed.lastIndexOf('"');
      if (lastQuote > 0) fixed = fixed.substring(0, lastQuote);
    }
    fixed = fixed.replace(/,\s*$/, '');
    while (bracketCount > 0) { fixed += ']'; bracketCount--; }
    while (braceCount > 0) { fixed += '}'; braceCount--; }
    try {
      JSON.parse(fixed);
      console.log('✅ Successfully fixed incomplete JSON');
      return fixed;
    } catch { return jsonStr; }
  }
}

export async function POST(request: NextRequest) {
  try {
    const { userStories } = await request.json();

    if (!userStories || typeof userStories !== 'string' || !userStories.trim()) {
      return NextResponse.json(
        { success: false, error: 'User stories content is required' },
        { status: 400 }
      );
    }

    console.log('\n🧪 Standalone Test Intelligence Agent: Generating test cases from uploaded user stories');
    console.log('Content length:', userStories.length, 'characters');

    // Build a synthetic phase1-like result from uploaded content so the same prompt works
    const syntheticPhase1Data = {
      stories: [
        {
          id: 'UPLOADED-STORIES',
          title: 'Uploaded User Stories',
          original: userStories,
          refined: userStories,
          acceptanceCriteria: [],
          evaluation: { overallScore: 'N/A', recommendation: 'Direct upload — no evaluation phase' }
        }
      ],
      rawContent: userStories,
      source: 'standalone-upload'
    };

    const validator = new Phase2QualityValidator();
    let attempts = 0;
    const maxAttempts = 3;
    let bestResults: any = null;
    let bestValidation: any = null;

    while (attempts < maxAttempts) {
      attempts++;

      const messages = [
        { role: 'system', content: SYSTEM_PROMPTS.phase2 },
        {
          role: 'user',
          content: `# ENTERPRISE TEST CASE GENERATION TASK

## INPUT — USER STORIES (uploaded directly):
${userStories}

## TASK INSTRUCTIONS:

Transform the provided user stories into comprehensive, enterprise-grade test cases following the mandatory design framework from your system instructions.

Analyze the user stories carefully, extract acceptance criteria where possible, and design test cases with:
- Full traceability to the provided stories
- Risk-weighted prioritization
- 3D coverage (Functional + Non-functional + Scenario breadth)
- Automation readiness classification
- Requirements Traceability Matrix (RTM)

Return a valid JSON object with the following structure:
{
  "testSuites": [
    {
      "userStoryId": "US-001",
      "userStoryTitle": "...",
      "testCases": [
        {
          "testCaseId": "TC001-001",
          "testCaseTitle": "...",
          "acceptanceCriteriaMapped": "...",
          "preconditions": ["..."],
          "testSteps": ["..."],
          "testData": {},
          "expectedResult": "...",
          "riskLens": "...",
          "riskJustification": "...",
          "priority": "High|Medium|Low",
          "testType": "Functional|Non-Functional|Negative|Exploratory",
          "automatabilityLens": "Automatable|Hard|Manual-only",
          "automationJustification": "..."
        }
      ]
    }
  ],
  "testSuiteSummary": {
    "totalTestCases": 0,
    "testCaseDistribution": {
      "byPriority": { "high": 0, "medium": 0, "low": 0 },
      "byRiskLens": {}
    },
    "coverageAnalysis": { "acceptanceCriteriaCovered": "..." },
    "automationReadiness": { "automationPercentage": 0, "automationRecommendations": [] }
  },
  "requirementsTraceabilityMatrix": {
    "rtmTable": [
      {
        "userStoryId": "...",
        "userStoryTitle": "...",
        "acceptanceCriteriaId": "...",
        "acceptanceCriteriaDescription": "...",
        "testCaseIds": ["..."],
        "priority": "...",
        "riskLens": "...",
        "coverageStatus": "Covered|Partial|Not Covered",
        "automationStatus": "Automated|Planned|Manual"
      }
    ],
    "coverageAnalysis": {
      "coveredCriteria": 0,
      "partiallyConvered": 0,
      "uncoveredCriteria": 0,
      "coveragePercentage": 0,
      "qualityGaps": [],
      "riskAssessment": "..."
    }
  }
}

CRITICAL: Return ONLY valid JSON. No markdown, no explanatory text.`
        }
      ];

      const responseContent = await generateChatCompletion(messages);
      if (!responseContent) throw new Error('No response from Gemini');

      let jsonContent = responseContent;
      const jsonMatch = responseContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonContent = jsonMatch[1];
      } else {
        const jsonStart = responseContent.indexOf('{');
        const jsonEnd = responseContent.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
          jsonContent = responseContent.substring(jsonStart, jsonEnd + 1);
        }
      }

      try {
        let results: any;
        try {
          results = JSON.parse(jsonContent.trim());
        } catch {
          const fixedJson = fixIncompleteJson(jsonContent.trim());
          results = JSON.parse(fixedJson);
        }

        const validation = await validator.validateTestCases(results);

        if (validation.isValid && validation.score >= 75) {
          bestResults = results;
          bestValidation = validation;
          break;
        }

        if (!bestResults || (bestValidation && validation.score > bestValidation.score)) {
          bestResults = results;
          bestValidation = validation;
        }

        if (attempts < maxAttempts && validation.score < 75) {
          console.log(`Standalone TI attempt ${attempts}: score ${validation.score}, retrying...`);
          results = await validator.improveTestCases(results, validation);
          const improvedValidation = await validator.validateTestCases(results);
          if (improvedValidation.score > validation.score) {
            bestResults = results;
            bestValidation = improvedValidation;
            if (improvedValidation.score >= 75) break;
          }
        }
      } catch (parseError) {
        console.error(`Standalone TI attempt ${attempts} — JSON parse error:`, parseError);
        if (attempts === maxAttempts) {
          throw new Error('Failed to parse JSON response after all attempts');
        }
      }
    }

    if (!bestResults) {
      throw new Error('Failed to generate valid test cases after all attempts');
    }

    return NextResponse.json({
      success: true,
      results: bestResults,
      qualityInfo: bestValidation ? {
        qualityScore: bestValidation.score,
        qualityFeedback: bestValidation.feedback,
        attemptsUsed: attempts
      } : null,
      message: 'Standalone test case generation completed successfully'
    });

  } catch (error) {
    console.error('Standalone Test Intelligence Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to generate test cases' },
      { status: 500 }
    );
  }
}
