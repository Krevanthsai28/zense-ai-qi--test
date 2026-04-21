import { NextRequest, NextResponse } from 'next/server';
import { generateChatCompletion, GOOGLE_CONFIG } from '@/infrastructure/llm/gemini';
import { generateWithOpenAI } from '@/infrastructure/llm/openai';
import { generateWithClaude } from '@/infrastructure/llm/claude';
import { getModelConfig } from '@/infrastructure/llm/modelMapping';
import { PHASE_PROMPTS, SYSTEM_PROMPTS } from '@/agents/prompts';
import { loadSession, saveSession } from '@/infrastructure/storage/sessionStore';
import { Phase2Output, PhaseResult } from '@/types';
import { Phase2QualityValidator } from '@/agents/test-intelligence/validator';
import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY || '');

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
    
    if (inString) {
      const lastQuote = fixed.lastIndexOf('"');
      if (lastQuote > 0) {
        fixed = fixed.substring(0, lastQuote);
      }
    }
    
    fixed = fixed.replace(/,\s*$/, '');
    
    while (bracketCount > 0) {
      fixed += ']';
      bracketCount--;
    }
    
    while (braceCount > 0) {
      fixed += '}';
      braceCount--;
    }
    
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

    // Check if Phase 1 is completed
    if (!session.phases.phase1?.results) {
      return NextResponse.json(
        { success: false, error: 'Phase 1 must be completed first' },
        { status: 400 }
      );
    }

    // Update session status
    session.status = 'processing';
    session.currentPhase = 2;
    session.phases.phase2 = {
      status: 'processing',
      startTime: new Date(),
      results: null
    };
    await saveSession(session);

    try {
      const validator = new Phase2QualityValidator();
      let attempts = 0;
      const maxAttempts = 3;
      let bestResults: Phase2Output | null = null;
      let bestValidation: any = null;
      
      // Get model configuration from Control Plane
      const requestedTemperature =
        typeof llmConfig?.temperature === 'number'
          ? Math.max(0, Math.min(1, llmConfig.temperature))
          : GOOGLE_CONFIG.temperature;

      const selectedModelLabel: string | undefined = llmConfig?.model;
      const modelConfig = getModelConfig(selectedModelLabel || 'Gemini Flash');
      console.log(`🎯 Phase 2 using ${modelConfig.provider} model: ${modelConfig.model}`);

      while (attempts < maxAttempts) {
        attempts++;

        // Prepare messages
        const messages = [
            {
              role: 'system',
              content: SYSTEM_PROMPTS.phase2
            },
            {
              role: 'user',
              content: PHASE_PROMPTS.phase2(session.phases.phase1.results)
            }
          ];

        let responseContent: string;
        
        // Route to appropriate provider based on model config
        try {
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
            console.warn('⚠️ OpenAI blocked by firewall, falling back to Gemini Flash in Phase 2');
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

        try {
          // Parse JSON response
          let results: Phase2Output;
          try {
            results = JSON.parse(jsonContent.trim());
          } catch (parseError) {
            console.error('Initial JSON parsing failed, attempting to fix...');
            console.error('Parse error:', parseError);
            const fixedJson = fixIncompleteJson(jsonContent.trim());
            results = JSON.parse(fixedJson);
            console.log('✅ Successfully parsed JSON after fixing');
          }

          // Validate quality
          const validation = await validator.validateTestCases(results);

          // If quality is good enough, use these results
          if (validation.isValid && validation.score >= 75) {
            bestResults = results;
            bestValidation = validation;
            break;
          }

          // If this is better than what we had, keep it
          if (!bestResults || (bestValidation && validation.score > bestValidation.score)) {
            bestResults = results;
            bestValidation = validation;
          }

          // Try to improve if we have more attempts
          if (attempts < maxAttempts && validation.score < 75) {
            console.log(`Phase 2 attempt ${attempts}: Quality score ${validation.score}, trying to improve...`);
            results = await validator.improveTestCases(results, validation);
            
            // Re-validate the improved version
            const improvedValidation = await validator.validateTestCases(results);
            if (improvedValidation.score > validation.score) {
              bestResults = results;
              bestValidation = improvedValidation;
              if (improvedValidation.score >= 75) break;
            }
          }

        } catch (parseError) {
          console.error(`Phase 2 attempt ${attempts} - JSON Parse Error:`, parseError);
          console.error('Raw response content:', responseContent.substring(0, 500));
          
          if (attempts === maxAttempts) {
            throw new Error(`Failed to parse JSON response after ${maxAttempts} attempts. Response format: ${responseContent.substring(0, 200)}...`);
          }
          // Continue to next attempt
        }
      }

      if (!bestResults) {
        throw new Error('Failed to generate valid test cases after all attempts');
      }

      // Use the best results we got
      const finalResults = bestResults;
      const qualityInfo = bestValidation ? {
        qualityScore: bestValidation.score,
        qualityFeedback: bestValidation.feedback,
        qualityImprovements: bestValidation.improvements,
        attemptsUsed: attempts
      } : null;

      // Update session with results
      const phaseResult: PhaseResult<Phase2Output> = {
        status: 'completed',
        startTime: session.phases.phase2!.startTime,
        endTime: new Date(),
        results: finalResults,
        metadata: qualityInfo || undefined
      };

      session.phases.phase2 = phaseResult;
      session.status = 'completed';
      session.currentPhase = 3;
      await saveSession(session);

      return NextResponse.json({
        success: true,
        sessionId,
        phase: 2,
        results: finalResults,
        qualityInfo,
        nextPhaseReady: true,
        message: 'Phase 2 completed successfully'
      });

    } catch (apiError) {
      console.error('Gemini API Error:', apiError);
      
      // Update session with error
      session.phases.phase2 = {
        status: 'error',
        startTime: session.phases.phase2!.startTime,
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
    console.error('Error in Phase 2:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to process Phase 2' },
      { status: 500 }
    );
  }
}