/**
 * PHASE 3 QUALITY VALIDATOR
 * 
 * Implements LLM-as-Judge validation for Playwright automation framework generation
 * to ensure enterprise-grade quality standards are met.
 */

import { generateChatCompletion } from '@/infrastructure/llm/gemini';
import { PHASE3_BASELINE_STANDARD, Phase3QualityStandard } from './baseline';

export interface Phase3QualityAssessment {
  score: number;
  feedback: string;
  improvements: string[];
  approved: boolean;
  assessmentDetails: {
    architecturalCompleteness: number;
    codeQuality: number;
    testDesign: number;
    enterpriseReadiness: number;
    playwrightBestPractices: number;
    productionStandards: number;
  };
}

export interface Phase3QualityValidationResult {
  attempt: number;
  assessment: Phase3QualityAssessment;
  improvedOutput?: any;
  finalResult: boolean;
}

export class Phase3QualityValidator {
  private standard: Phase3QualityStandard;
  private maxAttempts: number = 3;

  constructor() {
    this.standard = PHASE3_BASELINE_STANDARD;
  }

  async validateAndImprove(
    automationOutput: any,
    originalInput: any,
    attempt: number = 1
  ): Promise<Phase3QualityValidationResult> {
    
    console.log(`Phase 3 Quality Validation - Attempt ${attempt}`);
    
    try {
      // Perform quality assessment
      const assessment = await this.assessQuality(automationOutput, originalInput);
    
    // If quality is acceptable or we've reached max attempts, return
    if (assessment.approved || attempt >= this.maxAttempts) {
      return {
        attempt,
        assessment,
        finalResult: assessment.approved
      };
    }
    
    // Attempt improvement
    const improvedOutput = await this.improveQuality(
      automationOutput, 
      assessment, 
      originalInput
    );
    
    // Recursive validation of improved output
    return this.validateAndImprove(improvedOutput, originalInput, attempt + 1);
    
    } catch (error) {
      console.error('Phase 3 Quality Validation failed with error:', error);
      // Return a fallback result to prevent total failure
      return {
        attempt,
        assessment: {
          approved: false,
          score: 50,
          feedback: `Quality validation failed due to error: ${error instanceof Error ? error.message : 'Unknown error'}`,
          improvements: ['Manual review required due to validation error'],
          assessmentDetails: {
            architecturalCompleteness: 30,
            codeQuality: 40,
            testDesign: 40,
            enterpriseReadiness: 30,
            playwrightBestPractices: 40,
            productionStandards: 30
          }
        },
        finalResult: false
      };
    }
  }

  private async assessQuality(
    automationOutput: any, 
    originalInput: any
  ): Promise<Phase3QualityAssessment> {
    
    try {
      const assessmentPrompt = `
${this.standard.validationPrompts.judge_system_prompt}

${this.standard.validationPrompts.assessment_prompt}

BASELINE STANDARD TO EVALUATE AGAINST:
${this.standard.baselineExample}

AUTOMATION FRAMEWORK TO ASSESS:
${JSON.stringify(automationOutput, null, 2)}

ORIGINAL REQUIREMENTS:
${JSON.stringify(originalInput, null, 2)}

Please provide assessment in this exact JSON format:
{
  "score": [0-100 numerical score],
  "feedback": "[detailed feedback on overall quality]",
  "improvements": ["specific improvement suggestion 1", "specific improvement suggestion 2"],
  "approved": [true if score >= 85, false otherwise],
  "assessmentDetails": {
    "architecturalCompleteness": [0-100 score],
    "codeQuality": [0-100 score], 
    "testDesign": [0-100 score],
    "enterpriseReadiness": [0-100 score],
    "playwrightBestPractices": [0-100 score],
    "productionStandards": [0-100 score]
  }
}`;

      const messages = [
        {
          role: "system", 
          content: "You are a Senior Test Automation Architect expert at assessing Playwright automation framework quality. Respond only with valid JSON."
        },
        { role: "user", content: assessmentPrompt }
      ];

      const assessmentText = await generateChatCompletion(messages);
      
      // Extract JSON from response
      const jsonMatch = assessmentText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No valid JSON found in assessment response');
      }
      
      let assessment;
      try {
        assessment = JSON.parse(jsonMatch[0]);
      } catch (parseError) {
        console.warn('Quality assessment JSON parsing failed, attempting to fix:', parseError);
        try {
          // Apply basic JSON cleaning
          let cleanedJson = jsonMatch[0]
            .replace(/\n/g, ' ')
            .replace(/\r/g, '')
            .replace(/\t/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/,\s*}/g, '}')
            .replace(/,\s*]/g, ']')
            .replace(/\\\\"/g, '\\"')
            .replace(/,\s*,/g, ',')
            .trim();
          
          assessment = JSON.parse(cleanedJson);
        } catch (secondError) {
          console.warn('Quality assessment JSON cleanup also failed, using defaults');
          assessment = {
            score: 50,
            feedback: 'Assessment JSON parsing failed, using default values',
            improvements: ['Manual review required due to parsing error'],
            approved: false,
            assessmentDetails: {
              architecturalCompleteness: 50,
              codeQuality: 50,
              testDesign: 50,
              enterpriseReadiness: 50,
              playwrightBestPractices: 50,
              productionStandards: 50
            }
          };
        }
      }
      
      return {
        score: assessment.score || 0,
        feedback: assessment.feedback || 'Assessment completed',
        improvements: assessment.improvements || [],
        approved: assessment.approved || false,
        assessmentDetails: assessment.assessmentDetails || {
          architecturalCompleteness: 0,
          codeQuality: 0,
          testDesign: 0,
          enterpriseReadiness: 0,
          playwrightBestPractices: 0,
          productionStandards: 0
        }
      };
      
    } catch (error) {
      console.error('Error in Phase 3 quality assessment:', error);
      return {
        score: 50,
        feedback: `Assessment error: ${error}`,
        improvements: ['Fix technical assessment issues'],
        approved: false,
        assessmentDetails: {
          architecturalCompleteness: 50,
          codeQuality: 50,
          testDesign: 50,
          enterpriseReadiness: 50,
          playwrightBestPractices: 50,
          productionStandards: 50
        }
      };
    }
  }

  private async improveQuality(
    originalOutput: any,
    assessment: Phase3QualityAssessment,
    originalInput: any
  ): Promise<any> {
    
    try {
      const improvementPrompt = `You are a Senior Test Automation Architect tasked with improving Playwright automation framework quality.

CURRENT QUALITY ASSESSMENT:
Score: ${assessment.score}/100
Feedback: ${assessment.feedback}
Required Improvements: ${assessment.improvements.join(', ')}

BASELINE STANDARD TO ACHIEVE:
${this.standard.baselineExample}

ARCHITECTURAL PRINCIPLES TO FOLLOW:
${this.standard.architecturalPrinciples.join('\n')}

PROJECT STRUCTURE REQUIREMENTS:
${this.standard.projectStructureRequirements.join('\n')}

CODE QUALITY STANDARDS:
${this.standard.codeQualityStandards.join('\n')}

CURRENT AUTOMATION FRAMEWORK OUTPUT:
${JSON.stringify(originalOutput, null, 2)}

ORIGINAL INPUT:
${JSON.stringify(originalInput, null, 2)}

Generate an IMPROVED automation framework that addresses all identified issues and meets enterprise-grade standards. 

Focus specifically on:
${assessment.improvements.map(imp => `- ${imp}`).join('\n')}

CRITICAL OUTPUT REQUIREMENTS:
1. Respond with ONLY valid JSON - no markdown code blocks, no explanatory text
2. Ensure all strings are properly escaped (quotes, newlines, backslashes)
3. Use proper comma placement between all properties and array elements
4. Verify JSON syntax before responding

Provide the improved automation framework in the same JSON format with enhanced quality.`;

      const messages = [
        {
          role: "system",
          content: "You are a Senior Test Automation Architect expert at generating high-quality Playwright TypeScript automation frameworks. CRITICAL: Always respond with clean, valid JSON that can be parsed immediately. No markdown formatting, no explanatory text, only properly formatted JSON."
        },
        { role: "user", content: improvementPrompt }
      ];

      console.log('🚀 Quality Validator: Using Gemini API for quality improvement...');
      console.log('🔧 Gemini Model: gemini-2.0-flash');
      console.log('📊 Improvement prompt length:', improvementPrompt.length);
      
      const improvedText = await generateChatCompletion(messages);
      console.log('✅ Quality Validator: Received Gemini API response, length:', improvedText?.length || 0);
      
      // Extract JSON from response with improved parsing
      console.log('🔍 Processing Gemini API response for JSON extraction...');
      
      // Try to find JSON in various formats
      let jsonStr = '';
      const patterns = [
        /```json\s*(\{[\s\S]*?\})\s*```/i,  // JSON code blocks
        /```\s*(\{[\s\S]*?\})\s*```/i,       // Generic code blocks
        /(\{[\s\S]*\})/                      // Any JSON-like structure
      ];
      
      for (const pattern of patterns) {
        const match = improvedText.match(pattern);
        if (match) {
          jsonStr = match[1];
          break;
        }
      }
      
      if (!jsonStr) {
        console.warn('No JSON structure found in response');
        return originalOutput; // Return original if no JSON found
      }
      
      try {
        return JSON.parse(jsonStr);
      } catch (parseError) {
        console.warn('Quality validator JSON parsing failed, attempting to fix:', parseError);
        console.log('Raw JSON string length:', jsonStr.length);
        console.log('JSON sample (first 200 chars):', jsonStr.substring(0, 200));
        
        // Enhanced JSON cleaning specifically for Gemini responses
        let cleanedJson = jsonStr.trim();
        
        try {
          // Remove any leading/trailing text outside braces
          const firstBrace = cleanedJson.indexOf('{');
          const lastBrace = cleanedJson.lastIndexOf('}');
          if (firstBrace >= 0 && lastBrace >= 0) {
            cleanedJson = cleanedJson.substring(firstBrace, lastBrace + 1);
          }
          
          // Fix bad escaped characters (common AI error)
          cleanedJson = cleanedJson.replace(/\\(?!["\\/bfnrtu])/g, '\\\\');
          
          // Fix unescaped quotes in string values
          cleanedJson = cleanedJson.replace(/"([^"]*)"([^",:\]}\s]*)"([^"]*)"(\s*):/g, '"$1\\"$2\\"$3"$4:');
          
          // Fix missing commas between objects and arrays
          cleanedJson = cleanedJson.replace(/}(\s*){/g, '}, {');
          cleanedJson = cleanedJson.replace(/](\s*)\[/g, '], [');
          cleanedJson = cleanedJson.replace(/}(\s*)\[/g, '}, [');
          cleanedJson = cleanedJson.replace(/](\s*){/g, '], {');
          
          // Fix missing commas after property values - enhanced patterns for Gemini
          cleanedJson = cleanedJson.replace(/("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*"\s*:)/g, '$1, $2');
          cleanedJson = cleanedJson.replace(/(\d)\s+("(?:[^"\\]|\\.)*"\s*:)/g, '$1, $2');
          cleanedJson = cleanedJson.replace(/(true|false)\s+("(?:[^"\\]|\\.)*"\s*:)/g, '$1, $2');
          cleanedJson = cleanedJson.replace(/null\s+("(?:[^"\\]|\\.)*"\s*:)/g, 'null, $2');
          
          // Fix missing commas between array elements
          cleanedJson = cleanedJson.replace(/]\s+\[/g, '], [');
          cleanedJson = cleanedJson.replace(/}\s+{/g, '}, {');
          
          // Fix missing quotes around property names
          cleanedJson = cleanedJson.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');
          
          // Fix string values without quotes (but be careful not to break boolean/null/number values)
          cleanedJson = cleanedJson.replace(/:\s*([a-zA-Z][a-zA-Z0-9_\s]*[a-zA-Z0-9_])\s*([,}])/g, (match, value, separator) => {
            if (['true', 'false', 'null'].includes(value.trim().toLowerCase())) {
              return match; // Don't quote boolean/null values
            }
            return `: "${value.trim()}"${separator}`;
          });
          
          // Basic cleanup
          cleanedJson = cleanedJson
            .replace(/\n/g, ' ')
            .replace(/\r/g, '')
            .replace(/\t/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/,\s*}/g, '}')
            .replace(/,\s*]/g, ']')
            .replace(/\\\\"/g, '\\"')
            .replace(/,\s*,/g, ',')
            .trim();
          
          // Remove trailing content after last valid JSON structure
          const lastValidBrace = this.findLastValidBrace(cleanedJson);
          if (lastValidBrace > 0) {
            cleanedJson = cleanedJson.substring(0, lastValidBrace + 1);
          }
            
          console.log('🔧 Cleaned JSON sample (first 200 chars):', cleanedJson.substring(0, 200));
          
          const parsed = JSON.parse(cleanedJson);
          console.log('✅ Successfully parsed cleaned JSON');
          return parsed;
          
        } catch (secondError) {
          console.warn('Quality validator JSON cleanup also failed:', secondError);
          console.log('Failed JSON sample:', cleanedJson?.substring(0, 500) || 'undefined cleanedJson');
          return {
            ...originalOutput,
            _quality_improvement_note: 'Quality improvement attempted but JSON parsing failed. Using original output.',
            _parsing_error: String(secondError),
            _original_json_sample: jsonStr?.substring(0, 500) || 'undefined jsonStr'
          };
        }
      }
      
    } catch (error) {
      console.error('Error in Phase 3 quality improvement:', error);
      return originalOutput;
    }
  }

  // Validation method to ensure automation output contains required structure
  validateAutomationStructure(automationOutput: any): boolean {
    // Core required sections that must be present
    const coreRequiredSections = [
      'projectStructure',
      'testFiles', 
      'pageObjects'
    ];

    // Optional sections that enhance the framework but aren't strictly required
    const optionalSections = [
      'packageConfiguration',
      'testData',
      'fixtures',
      'types',
      'utilities',
      'documentation',
      'cicdIntegration',
      'coverageAnalysis',
      'executionSummary'
    ];

    // Check core requirements
    const missingCoreComponents = coreRequiredSections.filter(section => 
      !automationOutput.hasOwnProperty(section) || 
      automationOutput[section] === null || 
      automationOutput[section] === undefined ||
      (Array.isArray(automationOutput[section]) && automationOutput[section].length === 0)
    );

    if (missingCoreComponents.length > 0) {
      console.error('Missing critical automation framework components:', missingCoreComponents);
      return false;
    }

    // Check optional sections and log warnings for missing ones
    const missingOptionalComponents = optionalSections.filter(section => 
      !automationOutput.hasOwnProperty(section) || 
      automationOutput[section] === null || 
      automationOutput[section] === undefined
    );

    if (missingOptionalComponents.length > 0) {
      console.warn('Missing optional automation framework components:', missingOptionalComponents);
    }

    // Check for legacy structure compatibility
    if (automationOutput.configuration && !automationOutput.packageConfiguration) {
      console.log('Legacy configuration structure detected, framework is still valid');
    }

    if (automationOutput.summary && !automationOutput.executionSummary) {
      console.log('Legacy summary structure detected, framework is still valid');
    }

    return true;
  }
  
  private findLastValidBrace(jsonStr: string): number {
    let braceCount = 0;
    let lastValidPos = -1;
    
    for (let i = 0; i < jsonStr.length; i++) {
      const char = jsonStr[i];
      if (char === '{') {
        braceCount++;
      } else if (char === '}') {
        braceCount--;
        if (braceCount === 0) {
          lastValidPos = i;
        }
      }
    }
    
    return lastValidPos;
  }
}

export const phase3QualityValidator = new Phase3QualityValidator();