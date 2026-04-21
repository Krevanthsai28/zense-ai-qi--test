/**
 * Claude AI Integration (Anthropic)
 * 
 * Alternative LLM provider using Claude 3.5 Sonnet for high-quality analysis.
 */

import Anthropic from '@anthropic-ai/sdk';

export interface ClaudeConfig {
  model: string;
  temperature: number;
  max_tokens: number;
}

export const CLAUDE_CONFIG: ClaudeConfig = {
  model: 'claude-3-5-sonnet-20241022',
  temperature: 0.1,
  max_tokens: 8000,
};

export const CLAUDE_OPUS_CONFIG: ClaudeConfig = {
  model: 'claude-3-opus-20240229',
  temperature: 0.1,
  max_tokens: 8000,
};

// Initialize Claude client
export const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

/**
 * Generate content using Claude
 */
export async function generateWithClaude(
  prompt: string,
  config: Partial<ClaudeConfig> & { enhancePrompt?: boolean } = {}
): Promise<string> {
  const finalConfig = { ...CLAUDE_CONFIG, ...config };

  console.log('🤖 Using Claude API - Model:', finalConfig.model);
  console.log('🔧 Claude Config:', finalConfig);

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
    const response = await anthropic.messages.create({
      model: finalConfig.model,
      max_tokens: finalConfig.max_tokens,
      temperature: finalConfig.temperature,
      messages: [
        {
          role: 'user',
          content: enhancedPrompt,
        },
      ],
    });

    const content = response.content[0]?.type === 'text' ? response.content[0].text : '';
    
    console.log('✅ Claude API response received, length:', content.length);
    
    return content;
  } catch (error) {
    console.error('❌ Claude API error:', error);
    throw error;
  }
}

/**
 * Generate content with streaming support
 */
export async function generateWithClaudeStream(
  prompt: string,
  config: Partial<ClaudeConfig> = {},
  onChunk?: (chunk: string) => void
): Promise<string> {
  const finalConfig = { ...CLAUDE_CONFIG, ...config };

  console.log('🤖 Using Claude API (Streaming) - Model:', finalConfig.model);

  try {
    const stream = await anthropic.messages.create({
      model: finalConfig.model,
      max_tokens: finalConfig.max_tokens,
      temperature: finalConfig.temperature,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
      stream: true,
    });

    let fullContent = '';

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        const content = event.delta.text;
        fullContent += content;
        
        if (onChunk && content) {
          onChunk(content);
        }
      }
    }

    console.log('✅ Claude streaming complete, total length:', fullContent.length);
    
    return fullContent;
  } catch (error) {
    console.error('❌ Claude streaming error:', error);
    throw error;
  }
}

export default anthropic;
