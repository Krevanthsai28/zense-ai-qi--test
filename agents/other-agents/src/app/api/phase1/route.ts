import { NextRequest, NextResponse } from 'next/server';
import { generateChatCompletion, GOOGLE_CONFIG } from '@/infrastructure/llm/gemini';
import { generateWithOpenAI } from '@/infrastructure/llm/openai';
import { generateWithClaude } from '@/infrastructure/llm/claude';
import { getModelConfig } from '@/infrastructure/llm/modelMapping';
import { PHASE_PROMPTS, SYSTEM_PROMPTS } from '@/agents/prompts';
import { qualityValidator, ValidationResult } from '@/agents/requirement-evaluation/validator';
import { loadSession, saveSession } from '@/infrastructure/storage/sessionStore';
import { Phase1Output, PhaseResult } from '@/types';
import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY || '');

// Helper function to fix incomplete JSON
function fixIncompleteJson(jsonStr: string): string {
  try {
    // Try parsing as-is first
    JSON.parse(jsonStr);
    return jsonStr;
  } catch (error) {
    console.log('🔧 Attempting to fix incomplete JSON...');
    
    let fixed = jsonStr.trim();
    
    // Remove any trailing incomplete elements after last complete object/array
    const lastCompleteObject = fixed.lastIndexOf('}');
    const lastCompleteArray = fixed.lastIndexOf(']');
    const lastComplete = Math.max(lastCompleteObject, lastCompleteArray);
    
    if (lastComplete > 0) {
      // Check if there's incomplete content after the last complete structure
      const afterLastComplete = fixed.substring(lastComplete + 1).trim();
      if (afterLastComplete && !afterLastComplete.match(/^[}\],\s]*$/)) {
        // There's incomplete content, truncate to last complete structure
        fixed = fixed.substring(0, lastComplete + 1);
      }
    }
    
    // Count brackets and braces to find missing closures
    let braceCount = 0;
    let bracketCount = 0;
    let inString = false;
    let escaped = false;
    
    for (let i = 0; i < fixed.length; i++) {
      const char = fixed[i];
      
      if (escaped) {
        escaped = false;
        continue;
      }
      
      if (char === '\\') {
        escaped = true;
        continue;
      }
      
      if (char === '"') {
        inString = !inString;
        continue;
      }
      
      if (!inString) {
        if (char === '{') braceCount++;
        else if (char === '}') braceCount--;
        else if (char === '[') bracketCount++;
        else if (char === ']') bracketCount--;
      }
    }
    
    // Remove trailing incomplete content if we find an unterminated string
    if (inString) {
      const lastQuote = fixed.lastIndexOf('"');
      if (lastQuote > 0) {
        fixed = fixed.substring(0, lastQuote);
      }
    }
    
    // Remove trailing comma if it exists
    fixed = fixed.replace(/,\s*$/, '');
    
    // Close missing brackets and braces
    while (bracketCount > 0) {
      fixed += ']';
      bracketCount--;
    }
    
    while (braceCount > 0) {
      fixed += '}';
      braceCount--;
    }
    
    // Try to parse the fixed version
    try {
      JSON.parse(fixed);
      console.log('✅ Successfully fixed incomplete JSON');
      return fixed;
    } catch (fixError) {
      console.log('⚠️ Could not fix JSON, returning original');
      return jsonStr;
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    const { sessionId, llmConfig } = await request.json();

    if (!sessionId) {
      return NextResponse.json(
        { success: false, error: 'Session ID is required' },
        { status: 400 }
      );
    }

    // Load session
    const session = await loadSession(sessionId);
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Session not found' },
        { status: 404 }
      );
    }

    // Update session status
    session.status = 'processing';
    session.currentPhase = 1;
    session.phases.phase1 = {
      status: 'processing',
      startTime: new Date(),
      results: null
    };
    await saveSession(session);

    try {
      console.log('🔍 Starting Phase 1 evaluation with dynamic model selection...');

      const requestedTemperature =
        typeof llmConfig?.temperature === 'number'
          ? Math.max(0, Math.min(1, llmConfig.temperature))
          : GOOGLE_CONFIG.temperature;

      const selectedModelLabel: string | undefined = llmConfig?.model;
      
      // Get model configuration from universal mapping
      const modelConfig = getModelConfig(selectedModelLabel || 'Gemini Flash');
      console.log(`🎯 Using ${modelConfig.provider} model: ${modelConfig.model}`);

      // Prepare messages
      const messages = [
        {
          role: 'system',
          content: SYSTEM_PROMPTS.phase1
        },
        {
          role: 'user',
          content: PHASE_PROMPTS.phase1(session.input.userStories.join('\n\n'))
        }
      ];

      let responseContent: string;
      
      try {
        // Route to appropriate provider based on model config
        if (modelConfig.provider === 'openai') {
          responseContent = await generateWithOpenAI(
            messages.map(m => m.content).join('\n\n'),
            { model: modelConfig.model, temperature: requestedTemperature }
          );
        } else if (modelConfig.provider === 'anthropic') {
          responseContent = await generateWithClaude(
            messages.map(m => m.content).join('\n\n'),
            { model: modelConfig.model, temperature: requestedTemperature }
          );
        } else {
          // Default to Gemini
          responseContent = await generateChatCompletion(messages, {
            temperature: requestedTemperature,
            model: modelConfig.model,
          });
        }
      } catch (modelError: any) {
        // Auto-fallback to Gemini if OpenAI is blocked by corporate firewall
        if (modelError?.message?.includes('BLOCKED_BY_FIREWALL') && modelConfig.provider === 'openai') {
          console.warn('⚠️ OpenAI blocked by firewall, falling back to Gemini Flash in Phase 1');
          const model = genAI.getGenerativeModel({ 
            model: 'gemini-2.0-flash',
            generationConfig: {
              temperature: requestedTemperature,
              maxOutputTokens: GOOGLE_CONFIG.maxOutputTokens,
            }
          });
          const result = await model.generateContent(messages.map(m => m.content).join('\n\n'));
          responseContent = result.response.text();
        } else {
          console.warn(`⚠️ ${modelConfig.provider} API error: ${modelError.message}`);
          throw new Error(`${modelConfig.provider} API failed: ${modelError.message}`);
        }
      }

      console.log(`✅ Successfully generated response with ${modelConfig.displayName}`);

      if (!responseContent) {
        throw new Error(`No response from ${modelConfig.provider}`);
      }

      // Extract JSON from markdown formatting if present
      let jsonContent = responseContent;
      
      // Remove markdown code blocks if they exist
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

      // Clean and prepare JSON content
      jsonContent = jsonContent
        .trim()
        .replace(/\n/g, ' ')                    // Replace newlines with spaces
        .replace(/\r/g, '')                     // Remove carriage returns  
        .replace(/\t/g, ' ')                    // Replace tabs with spaces
        .replace(/\s+/g, ' ')                   // Replace multiple spaces with single space
        .replace(/,\s*}/g, '}')                 // Remove trailing commas before }
        .replace(/,\s*]/g, ']')                 // Remove trailing commas before ]
        .replace(/\\\\"/g, '\\"')               // Fix double-escaped quotes
        .replace(/"\s*:\s*"/g, '":"')           // Fix spacing around colons in key-value pairs
        .replace(/,\s*,/g, ',')                 // Remove duplicate commas
        .replace(/\}\s*,\s*\]/g, '}]')          // Fix trailing comma before closing array
        .replace(/\]\s*,\s*\}/g, ']}');         // Fix trailing comma before closing object

      // Parse initial results
      let initialResults: Phase1Output;
      try {
        console.log('🔍 Attempting to parse JSON response...');
        console.log('JSON content length:', jsonContent.length);
        console.log('JSON preview (first 200 chars):', jsonContent.substring(0, 200));
        initialResults = JSON.parse(jsonContent);
        console.log('✅ Successfully parsed JSON on first attempt');
      } catch (parseError) {
        console.error('Initial JSON parsing failed, attempting to fix...');
        console.error('Parse error:', parseError);
        console.error('Problematic JSON content (first 500 chars):', jsonContent.substring(0, 500));
        
        let cleanedJson = '';
        try {
          // Try advanced cleaning techniques
          cleanedJson = jsonContent
            .replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '')  // Remove non-printable ASCII, keep Unicode
            .replace(/\\n/g, ' ')                 // Convert literal \n to spaces
            .replace(/\\t/g, ' ')                 // Convert literal \t to spaces
            .replace(/\\r/g, '')                  // Remove literal \r
            .replace(/\\\\/g, '\\')               // Fix double backslashes
            .replace(/,\s*([}\]])/g, '$1')        // Remove trailing commas
            .replace(/([}\]])\s*,/g, '$1')        // Remove commas after closing brackets
            .replace(/"\s*:\s*([^",\[\{]+),/g, '": "$1",')  // Quote unquoted string values
            .replace(/:s*([^",\[\{\s][^",\[\}]*[^",\[\}\s])\s*([,\}])/g, ': "$1"$2'); // Quote unquoted values
          
          cleanedJson = fixIncompleteJson(cleanedJson);
          
          console.log('🔧 Attempting to parse cleaned JSON...');
          console.log('Cleaned JSON preview (first 200 chars):', cleanedJson.substring(0, 200));
          initialResults = JSON.parse(cleanedJson);
          console.log('✅ Successfully parsed JSON after cleaning');
        } catch (secondParseError) {
          console.error('❌ Second parsing attempt failed:', secondParseError);
          console.error('Cleaned JSON content (first 500 chars):', cleanedJson.substring(0, 500));
          
          // Final attempt: try to extract valid JSON using regex
          try {
            const jsonObjectMatch = jsonContent.match(/\{[\s\S]*\}/);
            if (jsonObjectMatch) {
              console.log('🔄 Attempting final JSON extraction with regex...');
              let extractedJson = fixIncompleteJson(jsonObjectMatch[0]);
              initialResults = JSON.parse(extractedJson);
              console.log('✅ Successfully parsed JSON with regex extraction');
            } else {
              throw new Error('No valid JSON object found in response');
            }
          } catch (finalError) {
            console.error('❌ All JSON parsing attempts failed');
            console.log('🔄 Creating fallback Phase 1 structure...');
            
            // Create a basic fallback structure instead of failing completely
            initialResults = {
              stories: [
                {
                  originalStory: "Story parsing failed",
                  goldenChecklist: {
                    independent: { status: '🚩', reasoning: 'Manual review required due to parsing error' },
                    negotiable: { status: '🚩', reasoning: 'Manual review required due to parsing error' },
                    valuable: { status: '🚩', reasoning: 'Manual review required due to parsing error' },
                    estimable: { status: '🚩', reasoning: 'Manual review required due to parsing error' },
                    small: { status: '🚩', reasoning: 'Manual review required due to parsing error' },
                    testable: { status: '🚩', reasoning: 'Manual review required due to parsing error' }
                  },
                  usqsScoring: {
                    value: 0,
                    clarity: 0,
                    feasibility: 0,
                    testability: 0,
                    alignment: 0,
                    total: 0,
                    label: 'Red' as const
                  },
                  refinementRecommendations: ['Manual review required due to JSON parsing error'],
                  refinedStory: {
                    story: 'Manual review required',
                    acceptanceCriteria: ['Review original AI response manually']
                  },
                  dorCheck: {
                    ready: false,
                    reason: 'JSON parsing failed, manual review required'
                  }
                }
              ],
              summary: {
                totalStories: 1,
                goldStories: 0,
                silverStories: 0,
                bronzeStories: 0,
                redStories: 1
              }
            };
            console.log('✅ Using fallback structure due to parsing failure');
          }
        }
      }

      console.log('🎯 Initial evaluation complete. Running quality validation...');

      // Apply LLM-as-Judge quality validation
      const validationResult: ValidationResult = await qualityValidator.validateOutput(
        session.input.userStories.join('\n\n'),
        initialResults,
        'phase1'
      );

      // Use improved output if validation provided one, otherwise use original
      const finalResults = validationResult.improved_output || initialResults;

      console.log(`✅ Quality validation complete. Quality Score: ${validationResult.assessment.quality_score}/10`);
      console.log(`📊 Validation Result: ${validationResult.passed ? 'PASSED' : 'NEEDS_IMPROVEMENT'}`);
      console.log(`🔄 Improvement Iterations: ${validationResult.iteration_count}`);

      // Parse JSON response
      const results: Phase1Output = finalResults;

      // Update session with results
      const phaseResult: PhaseResult<Phase1Output> = {
        status: 'completed',
        startTime: session.phases.phase1!.startTime,
        endTime: new Date(),
        results,
        metadata: {
          qualityScore: validationResult.assessment.quality_score,
          qualityPassed: validationResult.passed,
          improvementIterations: validationResult.iteration_count,
          qualityFeedback: validationResult.assessment.specific_feedback
        }
      };

      session.phases.phase1 = phaseResult;
      session.status = 'completed';
      session.currentPhase = 2;
      await saveSession(session);

      return NextResponse.json({
        success: true,
        sessionId,
        phase: 1,
        results,
        nextPhaseReady: true,
        message: 'Phase 1 completed successfully',
        qualityMetadata: {
          qualityScore: validationResult.assessment.quality_score,
          qualityPassed: validationResult.passed,
          improvementIterations: validationResult.iteration_count,
          strengths: validationResult.assessment.strengths,
          improvementAreas: validationResult.assessment.improvement_areas
        }
      });

    } catch (apiError) {
      console.error('Gemini API Error:', apiError);
      
      // Update session with error
      session.phases.phase1 = {
        status: 'error',
        startTime: session.phases.phase1!.startTime,
        endTime: new Date(),
        results: null,
        error: apiError instanceof Error ? apiError.message : 'API call failed'
      };
      session.status = 'error';
      await saveSession(session);

      return NextResponse.json(
        { success: false, error: 'Failed to process with AI. Please check your Google API key.' },
        { status: 500 }
      );
    }

  } catch (error) {
    console.error('Error in Phase 1:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to process Phase 1' },
      { status: 500 }
    );
  }
}