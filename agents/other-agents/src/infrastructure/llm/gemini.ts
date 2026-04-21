/**
 * Google Gemini AI Integration
 * 
 * Primary LLM provider using Gemini 2.5 Flash for high-quality user story evaluation.
 */

import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';

export interface GoogleAIConfig {
  model: string;
  temperature: number;
  maxOutputTokens: number;
  topK: number;
  topP: number;
}

export const GOOGLE_CONFIG: GoogleAIConfig = {
  model: process.env.GOOGLE_MODEL || 'gemini-2.5-flash',
  temperature: 0.1, // Lower temperature for more focused, analytical responses
  maxOutputTokens: 8000, // Substantial token limit for detailed analysis
  topK: 40,
  topP: 0.9, // Slightly more focused probability
};

// Initialize Google AI client
const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY!);

const SAFETY_SETTINGS = [
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
];

// Backwards-compatible default model (used when no overrides are provided)
export const googleModel = genAI.getGenerativeModel({
  model: GOOGLE_CONFIG.model,
  generationConfig: {
    temperature: GOOGLE_CONFIG.temperature,
    maxOutputTokens: GOOGLE_CONFIG.maxOutputTokens,
    topK: GOOGLE_CONFIG.topK,
    topP: GOOGLE_CONFIG.topP,
  },
  safetySettings: SAFETY_SETTINGS,
});

export async function generateWithGemini(
  systemPrompt: string,
  userPrompt: string,
  overrides?: { temperature?: number; model?: string }
): Promise<string> {
  try {
    const modelId = overrides?.model || GOOGLE_CONFIG.model;
    const temperature =
      typeof overrides?.temperature === 'number'
        ? Math.max(0, Math.min(1, overrides.temperature))
        : GOOGLE_CONFIG.temperature;

    console.log('🤖 Using Real Gemini API - Model:', modelId);
    console.log('🔧 Gemini Config:', {
      temperature,
      maxTokens: GOOGLE_CONFIG.maxOutputTokens,
      model: modelId,
    });
    
    // Enhanced prompt for comprehensive analysis
    const enhancedPrompt = `${systemPrompt}

CRITICAL: This analysis must be COMPREHENSIVE, DETAILED, and ENTERPRISE-GRADE. Provide:
- Detailed explanations with specific examples
- Thorough reasoning for every assessment
- Multiple perspectives and considerations
- Specific, actionable recommendations
- Complete coverage of all framework requirements
- Professional depth matching senior consultant analysis

User Request:
${userPrompt}`;
    
    const model = genAI.getGenerativeModel({
      model: modelId,
      generationConfig: {
        temperature,
        maxOutputTokens: GOOGLE_CONFIG.maxOutputTokens,
        topK: GOOGLE_CONFIG.topK,
        topP: GOOGLE_CONFIG.topP,
      },
      safetySettings: SAFETY_SETTINGS,
    });

    const result = await model.generateContent(enhancedPrompt);
    const response = await result.response;
    const text = response.text();
    
    if (!text) {
      throw new Error('Empty response from Gemini API');
    }
    
    console.log('✅ Real Gemini API response received, length:', text.length);
    return text;
  } catch (error) {
    console.error('❌ Gemini API Error:', error);
    throw new Error(`Failed to generate response from real Gemini API: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

// Chat completion style function for compatibility
export async function generateChatCompletion(
  messages: Array<{ role: string; content: string }>,
  overrides?: { temperature?: number; model?: string }
): Promise<string> {
  // Convert messages to a single prompt
  const systemMessage = messages.find(m => m.role === 'system')?.content || '';
  const userMessages = messages.filter(m => m.role === 'user').map(m => m.content).join('\n\n');
  
  return generateWithGemini(systemMessage, userMessages, overrides);
}