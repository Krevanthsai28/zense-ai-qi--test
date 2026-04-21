/**
 * OpenAI Integration
 * 
 * Alternative LLM provider using GPT-4 for high-quality defect analysis.
 */

import OpenAI from 'openai';

export interface OpenAIConfig {
  model: string;
  temperature: number;
  max_tokens: number;
}

export const OPENAI_CONFIG: OpenAIConfig = {
  model: 'gpt-4-turbo-preview',
  temperature: 0.1, // Lower temperature for more focused, analytical responses
  max_tokens: 8000, // Substantial token limit for detailed analysis
};

// Lazy-initialized client — avoids throwing at module load time when the key
// is not yet in process.env (instrumentation loads it just before first request)
let _openai: OpenAI | null = null;
export function getOpenAIClient(): OpenAI {
  if (!_openai) {
    _openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || '' });
  }
  return _openai;
}

// Keep the named export for any code that imports `openai` directly,
// but resolve it lazily so module init never throws
export const openai = new Proxy({} as OpenAI, {
  get(_target, prop) {
    return (getOpenAIClient() as any)[prop];
  },
});

/**
 * Generate content using OpenAI
 */
export async function generateWithOpenAI(
  prompt: string,
  config: Partial<OpenAIConfig> & { enhancePrompt?: boolean } = {}
): Promise<string> {
  const finalConfig = { ...OPENAI_CONFIG, ...config };

  console.log('🤖 Using OpenAI API - Model:', finalConfig.model);
  console.log('🔧 OpenAI Config:', finalConfig);

  // Enhanced prompt for comprehensive analysis (matching Gemini's depth)
  const enhancedPrompt = config.enhancePrompt !== false ? `${prompt}

CRITICAL: This analysis must be COMPREHENSIVE, DETAILED, and ENTERPRISE-GRADE. Provide:
- Detailed explanations with specific examples
- Thorough reasoning for every assessment
- Multiple perspectives and considerations
- Specific, actionable recommendations
- Complete coverage of all framework requirements
- Professional depth matching senior consultant analysis` : prompt;

  try {
    const response = await openai.chat.completions.create({
      model: finalConfig.model,
      messages: [
        {
          role: 'user',
          content: enhancedPrompt,
        },
      ],
      temperature: finalConfig.temperature,
      max_tokens: finalConfig.max_tokens,
    });

    // Safely extract content with multiple fallbacks
    if (!response || !response.choices || response.choices.length === 0) {
      console.error('❌ Invalid OpenAI response structure:', JSON.stringify(response).substring(0, 500));
      throw new Error('OpenAI returned an invalid response structure');
    }

    const content = response.choices[0]?.message?.content;
    
    if (!content) {
      console.error('❌ OpenAI response has no content:', JSON.stringify(response.choices[0]));
      throw new Error('OpenAI returned an empty response');
    }
    
    console.log('✅ OpenAI API response received, length:', content.length);
    
    return content;
  } catch (error: any) {
    // Detect corporate firewall blocks
    const errorStr = error?.message || String(error);
    if (errorStr.includes('<!DOCTYPE html>') || 
        errorStr.includes('Site Blocked') || 
        errorStr.includes('content filtering') ||
        error?.status === 403 ||
        error?.code === 'ECONNREFUSED') {
      console.error('❌ OpenAI API appears to be blocked by corporate firewall');
      throw new Error('BLOCKED_BY_FIREWALL: OpenAI API is blocked by corporate network filters. Please use Gemini or Claude instead, or contact infosec@zensar.com to request access.');
    }
    
    console.error('❌ OpenAI API error:', error);
    throw error;
  }
}

/**
 * Generate content with streaming support
 */
export async function generateWithOpenAIStream(
  prompt: string,
  config: Partial<OpenAIConfig> = {},
  onChunk?: (chunk: string) => void
): Promise<string> {
  const finalConfig = { ...OPENAI_CONFIG, ...config };

  console.log('🤖 Using OpenAI API (Streaming) - Model:', finalConfig.model);

  try {
    const stream = await openai.chat.completions.create({
      model: finalConfig.model,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
      temperature: finalConfig.temperature,
      max_tokens: finalConfig.max_tokens,
      stream: true,
    });

    let fullContent = '';

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content || '';
      fullContent += content;
      
      if (onChunk && content) {
        onChunk(content);
      }
    }

    console.log('✅ OpenAI streaming complete, total length:', fullContent.length);
    
    return fullContent;
  } catch (error) {
    console.error('❌ OpenAI streaming error:', error);
    throw error;
  }
}

export default openai;
