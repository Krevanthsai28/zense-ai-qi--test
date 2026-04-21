import { generateChatCompletion, GOOGLE_CONFIG } from '@/infrastructure/llm/gemini';
import { QUALITY_VALIDATION_PROMPTS } from './baseline';

export interface QualityAssessment {
  meets_standard: boolean;
  quality_score: number; // 1-10
  strengths: string[];
  improvement_areas: string[];
  specific_feedback: string;
  recommendation: 'approve' | 'revise' | 'major_revision_needed';
}

export interface ValidationResult {
  passed: boolean;
  assessment: QualityAssessment;
  original_output?: any;
  improved_output?: any;
  iteration_count: number;
}

/**
 * LLM-as-Judge Quality Validation System
 * 
 * This system validates the quality of evaluation outputs against enterprise baseline standards.
 * It uses a separate LLM call to act as a quality judge and can iteratively improve outputs.
 */
export class LLMQualityValidator {
  private maxIterations = 2; // Prevent infinite loops
  private qualityThreshold = 7; // Minimum quality score out of 10

  /**
   * Validates the quality of an evaluation output
   */
  async validateOutput(
    originalInput: string, 
    evaluationOutput: any, 
    phase: 'phase1' | 'phase2' | 'phase3' = 'phase1'
  ): Promise<ValidationResult> {
    let currentOutput = evaluationOutput;
    let iterationCount = 0;
    let lastAssessment: QualityAssessment;

    while (iterationCount < this.maxIterations) {
      iterationCount++;

      // Get quality assessment
      const assessment = await this.assessQuality(originalInput, currentOutput, phase);
      lastAssessment = assessment;

      // Check if quality meets standards
      if (assessment.meets_standard && assessment.quality_score >= this.qualityThreshold) {
        return {
          passed: true,
          assessment,
          original_output: evaluationOutput,
          improved_output: iterationCount > 1 ? currentOutput : undefined,
          iteration_count: iterationCount
        };
      }

      // If quality is not met and we haven't reached max iterations, try to improve
      if (iterationCount < this.maxIterations && assessment.recommendation === 'revise') {
        try {
          currentOutput = await this.improveOutput(originalInput, currentOutput, assessment, phase);
        } catch (error) {
          console.error('Failed to improve output:', error);
          break; // Exit improvement loop on error
        }
      } else {
        break; // Exit if major revision needed or max iterations reached
      }
    }

    return {
      passed: false,
      assessment: lastAssessment!,
      original_output: evaluationOutput,
      improved_output: iterationCount > 1 ? currentOutput : undefined,
      iteration_count: iterationCount
    };
  }

  /**
   * Assesses the quality of an evaluation output using LLM-as-Judge
   */
  private async assessQuality(
    originalInput: string,
    output: any,
    phase: string
  ): Promise<QualityAssessment> {
    const assessmentPrompt = `
${QUALITY_VALIDATION_PROMPTS.judge_system_prompt}

## ORIGINAL INPUT:
${originalInput}

## EVALUATION OUTPUT TO ASSESS:
${JSON.stringify(output, null, 2)}

## PHASE: ${phase}

Please assess this evaluation output against the enterprise baseline standards and provide your assessment in the required JSON format.

Focus particularly on:
1. Completeness of framework application (INVEST, CLEAR+SMART, WHO/WHAT/WHY/WORTH, USQS)
2. Quality and specificity of reasoning for each assessment
3. Realistic and justified scoring
4. Business context understanding
5. Actionable refinement recommendations
6. Comprehensive acceptance criteria quality
7. Overall enterprise readiness

Return only the JSON assessment object with no additional text.`;

    try {
      const messages = [
        {
          role: 'user',
          content: assessmentPrompt
        }
      ];

      const responseContent = await generateChatCompletion(messages);
      if (!responseContent) {
        throw new Error('No response from quality assessment');
      }

      // Parse JSON response
      let jsonContent = responseContent;
      const jsonMatch = responseContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonContent = jsonMatch[1];
      }

      return JSON.parse(jsonContent.trim()) as QualityAssessment;
    } catch (error) {
      console.error('Quality assessment failed:', error);
      
      // Return a default assessment if quality check fails
      return {
        meets_standard: false,
        quality_score: 5,
        strengths: [],
        improvement_areas: ['Quality assessment failed - using original output'],
        specific_feedback: 'Unable to assess quality due to technical error',
        recommendation: 'approve' // Fallback to approve to avoid blocking
      };
    }
  }

  /**
   * Improves the evaluation output based on quality feedback
   */
  private async improveOutput(
    originalInput: string,
    currentOutput: any,
    assessment: QualityAssessment,
    phase: string
  ): Promise<any> {
    const improvementPrompt = `
${QUALITY_VALIDATION_PROMPTS.improvement_prompt}

## ORIGINAL INPUT:
${originalInput}

## CURRENT OUTPUT:
${JSON.stringify(currentOutput, null, 2)}

## QUALITY ASSESSMENT FEEDBACK:
Quality Score: ${assessment.quality_score}/10
Meets Standard: ${assessment.meets_standard}

Strengths:
${assessment.strengths.map(s => `- ${s}`).join('\n')}

Areas for Improvement:
${assessment.improvement_areas.map(a => `- ${a}`).join('\n')}

Specific Feedback:
${assessment.specific_feedback}

## IMPROVEMENT TASK:
Please revise and enhance the evaluation output to address the identified improvement areas while maintaining the original structure and format. Focus on:

1. Adding more detailed and specific reasoning for all scores and assessments
2. Ensuring all required frameworks are properly applied with enterprise-level depth
3. Providing more actionable and specific refinement recommendations
4. Demonstrating deeper business context understanding
5. Creating more comprehensive acceptance criteria
6. Ensuring realistic and well-justified scoring

Return the improved evaluation in the same JSON format as the original, but with enhanced quality and depth.`;

    try {
      const messages = [
        {
          role: 'user',
          content: improvementPrompt
        }
      ];

      const responseContent = await generateChatCompletion(messages);
      if (!responseContent) {
        throw new Error('No response from improvement process');
      }

      // Parse JSON response
      let jsonContent = responseContent;
      const jsonMatch = responseContent.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        jsonContent = jsonMatch[1];
      } else {
        // If no markdown, try to find JSON object directly
        const jsonStart = responseContent.indexOf('{');
        const jsonEnd = responseContent.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1 && jsonEnd > jsonStart) {
          jsonContent = responseContent.substring(jsonStart, jsonEnd + 1);
        }
      }

      return JSON.parse(jsonContent.trim());
    } catch (error) {
      console.error('Output improvement failed:', error);
      throw error; // Re-throw to handle in main validation loop
    }
  }
}

// Export singleton instance
export const qualityValidator = new LLMQualityValidator();