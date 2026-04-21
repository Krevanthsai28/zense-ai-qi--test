/**
 * Azure AI Foundry Integration
 * 
 * Multi-model support for Azure AI Foundry:
 *   - cognitiveservices.azure.com → GPT Responses API
 *   - services.ai.azure.com + claude-* → Anthropic Messages API
 *   - services.ai.azure.com + other → Chat Completions API
 */

export interface AzureFoundryConfig {
  model: string;
  temperature: number;
  max_tokens: number;
  endpoint?: string;
  apiKey?: string;
}

export const AZURE_FOUNDRY_CONFIG: AzureFoundryConfig = {
  model: process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
  temperature: 0.1,
  max_tokens: 8000,
  endpoint: process.env.AZURE_OPENAI_ENDPOINT || '',
  apiKey: process.env.AZURE_OPENAI_API_KEY || '',
};

/**
 * Generate content using Azure AI Foundry
 * Auto-routes based on endpoint domain and model family
 */
export async function generateWithAzureFoundry(
  prompt: string,
  config: Partial<AzureFoundryConfig> & { enhancePrompt?: boolean; systemPrompt?: string } = {}
): Promise<string> {
  const finalConfig = { ...AZURE_FOUNDRY_CONFIG, ...config };
  const endpoint = config.endpoint || finalConfig.endpoint || process.env.AZURE_OPENAI_ENDPOINT || '';
  const apiKey = config.apiKey || finalConfig.apiKey || process.env.AZURE_OPENAI_API_KEY || '';
  const model = config.model || finalConfig.model;

  if (!endpoint || !apiKey) {
    throw new Error('Azure AI Foundry requires endpoint and API key. Set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY in .env');
  }

  console.log('🔵 Using Azure AI Foundry - Model:', model);
  console.log('🔧 Azure Foundry Config:', { ...finalConfig, apiKey: '***' });

  // Enhanced prompt for comprehensive analysis
  const enhancementSuffix = `

CRITICAL: This analysis must be COMPREHENSIVE, DETAILED, and ENTERPRISE-GRADE. Provide:
- Detailed explanations with specific examples
- Thorough reasoning for every assessment
- Multiple perspectives and considerations
- Specific, actionable recommendations
- Complete coverage of all framework requirements
- Professional depth matching senior consultant analysis`;

  const enhancedPrompt = config.enhancePrompt !== false ? prompt + enhancementSuffix : prompt;

  const systemPrompt = config.systemPrompt || 'You are an expert AI assistant providing detailed, accurate analysis.';

  // Clean base URL
  let base = endpoint.split('?')[0].replace(/\/+$/, '');
  const suffixes = [
    '/anthropic/v1/messages',
    '/models/chat/completions',
    '/openai/responses',
    '/openai/v1/chat/completions',
    '/openai/v1',
    '/openai/deployments',
    '/chat/completions',
  ];
  for (const suffix of suffixes) {
    if (base.endsWith(suffix)) {
      base = base.slice(0, -suffix.length).replace(/\/+$/, '');
    }
  }
  // Strip deployment name if present
  base = base.replace(/\/openai\/deployments\/[^/]+$/, '');

  let url: string;
  let headers: Record<string, string>;
  let payload: Record<string, unknown>;

  // Route based on endpoint domain and model family
  if (base.includes('cognitiveservices.azure.com')) {
    // Azure OpenAI (GPT) — Responses API
    url = `${base}/openai/responses?api-version=2025-04-01-preview`;
    headers = { 'Content-Type': 'application/json', 'api-key': apiKey };
    payload = {
      model: model,
      input: [{ role: 'user', content: `${systemPrompt}\n\n${enhancedPrompt}` }],
      temperature: finalConfig.temperature,
      max_output_tokens: finalConfig.max_tokens,
    };

    console.log('📡 Azure Foundry/GPT-Responses POST', url);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('❌ Azure GPT API error:', response.status, errorBody.slice(0, 500));
      throw new Error(`Azure GPT API error ${response.status}: ${errorBody.slice(0, 500)}`);
    }

    const data = await response.json();
    // Parse Responses API format
    for (const item of (data.output || [])) {
      if (item.type === 'message') {
        for (const part of (item.content || [])) {
          if (part.type === 'output_text' || part.type === 'text') {
            return part.text || '';
          }
        }
      }
    }
    // Fallback to choices format
    if (data.choices?.[0]?.message?.content) {
      return data.choices[0].message.content;
    }
    return '';

  } else if (model.toLowerCase().startsWith('claude-')) {
    // Azure AI Foundry + Claude → Anthropic Messages API
    url = `${base}/anthropic/v1/messages`;
    headers = {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,  // Claude uses x-api-key, not api-key
      'anthropic-version': '2023-06-01',
    };
    payload = {
      model: model,
      system: systemPrompt,
      messages: [{ role: 'user', content: enhancedPrompt }],
      temperature: finalConfig.temperature,
      max_tokens: finalConfig.max_tokens,
    };

    console.log('📡 Azure Foundry/Claude POST', url);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('❌ Azure Claude API error:', response.status, errorBody.slice(0, 500));
      throw new Error(`Azure Claude API error ${response.status}: ${errorBody.slice(0, 500)}`);
    }

    const data = await response.json();
    const parts = (data.content || [])
      .filter((b: { type: string }) => b.type === 'text')
      .map((b: { text: string }) => b.text);
    return parts.join('\n');

  } else {
    // Azure AI Foundry + other models → Chat Completions API
    url = `${base}/models/chat/completions`;
    headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    };
    // Use max_completion_tokens for newer models (gpt-4o, gpt-5, o1, o3), max_tokens for older
    const modelLower = model.toLowerCase();
    const useNewTokenParam = ['gpt-4o', 'gpt-5', 'o1-', 'o3-'].some(x => modelLower.includes(x));
    payload = {
      model: model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: enhancedPrompt },
      ],
      temperature: finalConfig.temperature,
      ...(useNewTokenParam 
        ? { max_completion_tokens: finalConfig.max_tokens }
        : { max_tokens: finalConfig.max_tokens }),
    };

    console.log('📡 Azure Foundry/ChatCompletions POST', url);

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('❌ Azure ChatCompletions API error:', response.status, errorBody.slice(0, 500));
      throw new Error(`Azure ChatCompletions API error ${response.status}: ${errorBody.slice(0, 500)}`);
    }

    const data = await response.json();
    return data.choices?.[0]?.message?.content || '';
  }
}

/**
 * Check if Azure AI Foundry is configured
 */
export function isAzureFoundryConfigured(): boolean {
  return Boolean(
    process.env.AZURE_OPENAI_ENDPOINT &&
    process.env.AZURE_OPENAI_API_KEY
  );
}

/**
 * Test connection to Azure AI Foundry
 */
export async function testAzureFoundryConnection(): Promise<{ ok: boolean; message: string }> {
  if (!isAzureFoundryConfigured()) {
    return {
      ok: false,
      message: 'Azure AI Foundry not configured. Set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY in environment.',
    };
  }

  try {
    const result = await generateWithAzureFoundry('Reply with: pong', {
      max_tokens: 10,
      enhancePrompt: false,
      systemPrompt: 'You are a helpful assistant. Reply briefly.',
    });
    
    if (result && result.toLowerCase().includes('pong')) {
      return {
        ok: true,
        message: `Connected to Azure AI Foundry - Model: ${AZURE_FOUNDRY_CONFIG.model}`,
      };
    }
    return {
      ok: true,
      message: `Connected to Azure AI Foundry (response: ${result.slice(0, 50)})`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      message: `Azure AI Foundry connection failed: ${message}`,
    };
  }
}
