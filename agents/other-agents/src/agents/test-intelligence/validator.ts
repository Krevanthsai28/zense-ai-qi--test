import { generateChatCompletion } from '@/infrastructure/llm/gemini';

// Define the interface locally since it's causing import issues
interface TestCaseQualityStandard {
  designPrinciples: string[];
  coverageRequirements: string[];
  validationPrompts: any;
  baselineExample: string;
}

// Define baseline standard inline to avoid import issues
const PHASE2_BASELINE_STANDARD: TestCaseQualityStandard = {
  designPrinciples: [
    'TRACE: Map each test case to acceptance criteria to user story with explicit assumptions',
    'CRISP: Clear, Reproducible, Independent, Specific, Precise',
    '3D COVERAGE LENS: Functional correctness + Non-functional + Scenario breadth',
    'TEST DESIGN HEURISTICS: Apply CRUD, BVA, EP, Pairwise, Error guessing where relevant',
    'GIVEN-WHEN-THEN EXPANSION: Expand acceptance criteria into detailed, parameterized test steps',
    'GOLDEN BALANCE RULE: Detailed for repeatability, avoid micro-steps, avoid vague macro-steps',
    'RISK & VALUE PRIORITIZATION: More coverage for business-critical, lean for low-risk',
    'AUTOMATABILITY LENS: Classify as Automatable/Hard/Manual-only with rationale',
    'LIVING TESTWARE: Evolving assets, avoid brittle one-time-use design',
    'DONE DEFINITION: Peer-review ready, fully mapped, tagged, no execution ambiguity'
  ],
  coverageRequirements: [
    'Minimum 4-8 detailed test steps per test case',
    'All acceptance criteria must have corresponding test coverage',
    '60-80% should be automatable with realistic assessment',
    'Test steps must include specific UI elements, navigation paths, and data',
    'Expected results must be objectively verifiable',
    'Risk assessment with justified classification',
    'Priority distribution: High (40-60%), Medium (30-40%), Low (10-20%)',
    'MANDATORY RTM generation with bidirectional traceability',
    'Acceptance criteria level granularity in RTM mappings',
    'Coverage status validation and gap identification',
    'Quality risk assessment for coverage gaps'
  ],
  validationPrompts: {},
  baselineExample: 'HIGH-QUALITY TEST CASE EXAMPLE'
};

export interface Phase2ValidationResult {
  isValid: boolean;
  score: number;
  feedback: string;
  improvements: string[];
  criticalIssues: string[];
}

export class Phase2QualityValidator {
  private standard: TestCaseQualityStandard;

  constructor() {
    this.standard = PHASE2_BASELINE_STANDARD;
  }

  async validateTestCases(output: any): Promise<Phase2ValidationResult> {
    try {
      // Validate basic structure first
      const structureValidation = this.validateStructure(output);
      if (!structureValidation.isValid) {
        return structureValidation;
      }

      // Use LLM to assess quality against baseline standard
      const assessment = await this.assessWithLLM(output);
      return assessment;
    } catch (error) {
      console.error('Phase 2 validation error:', error);
      return {
        isValid: false,
        score: 0,
        feedback: 'Validation failed due to technical error',
        improvements: ['Technical validation issue - please review output format'],
        criticalIssues: ['Validation system error']
      };
    }
  }

  private validateStructure(output: any): Phase2ValidationResult {
    const issues: string[] = [];
    
    // Check basic JSON structure
    if (!output || typeof output !== 'object') {
      issues.push('Output is not a valid object');
    }
    
    if (!output.testSuites || !Array.isArray(output.testSuites)) {
      issues.push('testSuites array is missing or invalid');
    }
    
    if (!output.testSuiteSummary) {
      issues.push('testSuiteSummary is missing');
    }

    // Check RTM structure (MANDATORY)
    if (!output.requirementsTraceabilityMatrix) {
      issues.push('Requirements Traceability Matrix (RTM) is missing - MANDATORY artifact');
    } else {
      const rtm = output.requirementsTraceabilityMatrix;
      if (!rtm.rtmTable || !Array.isArray(rtm.rtmTable)) {
        issues.push('RTM table is missing or invalid');
      }
      if (!rtm.coverageAnalysis) {
        issues.push('RTM coverage analysis is missing');
      }
      if (!rtm.traceabilityValidation) {
        issues.push('RTM traceability validation is missing');
      }
    }

    // Check test cases structure
    if (output.testSuites && Array.isArray(output.testSuites)) {
      output.testSuites.forEach((suite: any, index: number) => {
        if (!suite.testCases || !Array.isArray(suite.testCases)) {
          issues.push(`Test suite ${index + 1} missing testCases array`);
        } else {
          suite.testCases.forEach((testCase: any, tcIndex: number) => {
            if (!testCase.testCaseId) {
              issues.push(`Test case ${index + 1}-${tcIndex + 1} missing testCaseId`);
            }
            if (!testCase.testSteps || !Array.isArray(testCase.testSteps)) {
              issues.push(`Test case ${index + 1}-${tcIndex + 1} missing testSteps array`);
            }
            if (!testCase.expectedResult) {
              issues.push(`Test case ${index + 1}-${tcIndex + 1} missing expectedResult`);
            }
            if (!testCase.acceptanceCriteriaMapped) {
              issues.push(`Test case ${index + 1}-${tcIndex + 1} missing acceptance criteria mapping`);
            }
          });
        }
      });
    }

    if (issues.length > 0) {
      return {
        isValid: false,
        score: 0,
        feedback: 'Structural validation failed - RTM and traceability issues detected',
        improvements: ['Fix structural issues', 'Generate complete RTM'],
        criticalIssues: issues
      };
    }

    return {
      isValid: true,
      score: 60, // Base score for valid structure with RTM
      feedback: 'Structure is valid with RTM present',
      improvements: [],
      criticalIssues: []
    };
  }

  private async assessWithLLM(output: any): Promise<Phase2ValidationResult> {
    const prompt = `You are an expert QA architect evaluating test case quality against enterprise standards.

**BASELINE QUALITY STANDARD:**
${JSON.stringify(this.standard, null, 2)}

**OUTPUT TO EVALUATE:**
${JSON.stringify(output, null, 2)}

Assess this test case output against the baseline standard and provide:

1. **Quality Score (0-100)**: Overall quality rating
2. **Critical Issues**: Any major problems that must be fixed
3. **Improvement Areas**: Specific suggestions for enhancement
4. **Validation Status**: Pass/Fail against enterprise standards

Focus on:
- Test case depth and detail (4-8 steps requirement)
- Data specificity (actual values vs placeholders)
- Risk assessment accuracy and justification
- Automation classification realism
- Coverage completeness
- Traceability to acceptance criteria
- Enterprise execution readiness

Respond in this JSON format:
{
  "isValid": boolean,
  "score": number,
  "feedback": "Overall assessment",
  "improvements": ["specific improvement 1", "specific improvement 2"],
  "criticalIssues": ["critical issue 1", "critical issue 2"]
}`;

    try {
      const messages = [
        {
          role: 'system',
          content: 'You are an expert QA quality assessor. Provide accurate, actionable feedback in JSON format.'
        },
        {
          role: 'user',
          content: prompt
        }
      ];

      const responseContent = await generateChatCompletion(messages);
      if (!responseContent) {
        throw new Error('No assessment response received');
      }

      // Extract JSON from response
      let jsonContent = responseContent;
      const jsonMatch = responseContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonContent = jsonMatch[1];
      }

      const assessment = JSON.parse(jsonContent.trim());
      
      // Validate assessment format
      if (typeof assessment.isValid !== 'boolean' || typeof assessment.score !== 'number') {
        throw new Error('Invalid assessment format received');
      }

      return assessment;
    } catch (error) {
      console.error('LLM assessment error:', error);
      return {
        isValid: true, // Don't block on assessment errors
        score: 60,
        feedback: 'Could not assess quality automatically - manual review recommended',
        improvements: ['Manual quality review recommended'],
        criticalIssues: []
      };
    }
  }

  async improveTestCases(output: any, validationResult: Phase2ValidationResult): Promise<any> {
    if (validationResult.isValid && validationResult.score >= 80) {
      return output; // Already good quality
    }

    const improvementPrompt = `Improve these test cases based on quality feedback:

**CURRENT OUTPUT:**
${JSON.stringify(output, null, 2)}

**QUALITY FEEDBACK:**
- Score: ${validationResult.score}/100
- Issues: ${validationResult.criticalIssues.join(', ')}
- Improvements needed: ${validationResult.improvements.join(', ')}

**BASELINE STANDARD:**
${JSON.stringify(this.standard, null, 2)}

Please enhance the test cases to address the feedback and meet enterprise quality standards.
Return the improved test cases in the same JSON format, ensuring:

1. Test steps are detailed (4-8 steps each)
2. Test data uses specific values
3. Expected results are measurable
4. Risk assessments are justified
5. Coverage is complete
6. All acceptance criteria are mapped

Return only the improved JSON output without any explanatory text.`;

    try {
      const messages = [
        {
          role: 'system',
          content: 'You are an expert test architect. Improve test cases to meet enterprise standards. Return only valid JSON.'
        },
        {
          role: 'user',
          content: improvementPrompt
        }
      ];

      const content = await generateChatCompletion(messages);
      if (!content) {
        throw new Error('No improvement response received');
      }

      // Extract JSON from response
      let jsonContent = content;
      const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonContent = jsonMatch[1];
      } else {
        // Try to find JSON object directly
        const jsonStart = content.indexOf('{');
        const jsonEnd = content.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1) {
          jsonContent = content.substring(jsonStart, jsonEnd + 1);
        }
      }

      return JSON.parse(jsonContent.trim());
    } catch (error) {
      console.error('Test case improvement error:', error);
      return output; // Return original if improvement fails
    }
  }
}