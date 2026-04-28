/**
 * LLM Client for Accessibility Intelligence
 * Supports multiple LLM providers: Google Gemini, Azure AI Foundry, Ollama, OpenAI-compatible APIs
 */

const path = require('path');

// Load shared agents/.env first
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '.env'), override: true });

// Default LLM Provider Configuration (can be overridden at runtime)
const DEFAULT_LLM_PROVIDER = (process.env.LLM_PROVIDER || 'google').toLowerCase();

// Google Gemini
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GOOGLE_MODEL = process.env.GOOGLE_MODEL || 'gemini-2.5-flash';

// Azure AI Foundry
const AZURE_OPENAI_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT;
const AZURE_OPENAI_API_KEY = process.env.AZURE_OPENAI_API_KEY;
const AZURE_OPENAI_MODEL = process.env.AZURE_OPENAI_MODEL || 'gpt-4o';

// Ollama (local)
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3:8b';

// OpenAI-compatible (OpenAI, Azure OpenAI, LM Studio, etc.)
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o';

// ── Model context window limits ──────────────────────────────────────────────
const MODEL_CONTEXT_LIMITS = {
  'gpt-5.4-mini': 128000, 'gpt-5.4-nano': 64000, 'gpt-5': 128000,
  'gpt-4o': 128000, 'gpt-4o-mini': 128000, 'gpt-4-turbo': 128000, 'gpt-4': 8192,
  'claude-sonnet-4': 200000, 'claude-opus-4': 200000, 'claude-3.5-sonnet': 200000,
  'llama-3.3-70b': 128000, 'llama3:8b': 8192,
  'gemini-2.5': 1000000, 'gemini-2.0': 1000000,
  'default': 8192,
};

/**
 * Get context window limit for a model
 */
function getModelContextLimit(model) {
  const modelLower = (model || '').toLowerCase();
  for (const [key, limit] of Object.entries(MODEL_CONTEXT_LIMITS)) {
    if (key !== 'default' && (modelLower === key || modelLower.startsWith(key) || modelLower.includes(key))) {
      return limit;
    }
  }
  return MODEL_CONTEXT_LIMITS['default'];
}

/**
 * Estimate token count (~4 chars per token)
 */
function estimateTokens(text) {
  return Math.ceil((text || '').length / 4);
}

/**
 * Calculate optimal max_tokens dynamically based on input size and model
 */
function calculateDynamicMaxTokens(prompt, model, defaultMax = 8192, minTokens = 512, safetyBuffer = 512) {
  const contextLimit = getModelContextLimit(model);
  const inputTokens = estimateTokens(prompt);
  const availableOutput = contextLimit - inputTokens - safetyBuffer;
  
  // Scale for accessibility remediation: larger pages may need more output
  const scaleFactor = Math.min(2.0, 1.0 + (inputTokens / 15000) * 0.3);
  const scaledDefault = Math.floor(defaultMax * scaleFactor);
  
  let dynamicMax;
  if (availableOutput > scaledDefault * 1.5) {
    dynamicMax = scaledDefault;
  } else if (availableOutput > minTokens) {
    dynamicMax = availableOutput;
  } else {
    dynamicMax = minTokens;
  }
  
  dynamicMax = Math.max(minTokens, Math.min(dynamicMax, 32768));
  
  if (dynamicMax !== defaultMax) {
    console.log(`   [DYNAMIC TOKENS] input≈${inputTokens}, context=${contextLimit}, default=${defaultMax}, dynamic=${dynamicMax}`);
  }
  return dynamicMax;
}

// Runtime config storage (set from frontend)
let runtimeConfig = null;

// Knowledge Base context (set per-request from server)
let kbContext = '';

/**
 * Set Knowledge Base context to be injected into LLM prompts
 */
function setKBContext(context) {
  kbContext = context || '';
}

/**
 * Clear Knowledge Base context
 */
function clearKBContext() {
  kbContext = '';
}

/**
 * Configure LLM at runtime (called from server with frontend settings)
 */
function configure(config) {
  if (config && config.provider && config.apiKey) {
    runtimeConfig = {
      provider: (config.provider || '').toLowerCase(),
      apiKey: config.apiKey,
      model: config.model || 'gpt-4o',
      endpoint: config.endpoint || '',
      temperature: config.temperature ?? 0.2,
    };
    console.log(`[LLM] Configured with provider: ${runtimeConfig.provider}, model: ${runtimeConfig.model}`);
    return true;
  }
  return false;
}

/**
 * Clear runtime config (use env defaults)
 */
function clearConfig() {
  runtimeConfig = null;
}

/**
 * Check if LLM is configured based on the selected provider
 */
function isConfigured() {
  // Check runtime config first
  if (runtimeConfig) {
    return !!(runtimeConfig.apiKey && runtimeConfig.provider);
  }

  // Fall back to env config
  const provider = DEFAULT_LLM_PROVIDER;
  switch (provider) {
    case 'google':
    case 'gemini':
      return !!GOOGLE_API_KEY;
    case 'azure_foundry':
    case 'azure-foundry':
      return !!(AZURE_OPENAI_ENDPOINT && AZURE_OPENAI_API_KEY);
    case 'ollama':
      return !!OLLAMA_BASE_URL;
    case 'openai':
    case 'azure':
    case 'lmstudio':
      return !!OPENAI_BASE_URL;
    default:
      return !!GOOGLE_API_KEY;
  }
}

/**
 * Get current provider info for logging
 */
function getProviderInfo() {
  if (runtimeConfig) {
    return { provider: runtimeConfig.provider, model: runtimeConfig.model };
  }

  const provider = DEFAULT_LLM_PROVIDER;
  switch (provider) {
    case 'google':
    case 'gemini':
      return { provider: 'Google Gemini', model: GOOGLE_MODEL };
    case 'azure_foundry':
    case 'azure-foundry':
      return { provider: 'Azure AI Foundry', model: AZURE_OPENAI_MODEL };
    case 'ollama':
      return { provider: 'Ollama', model: OLLAMA_MODEL };
    case 'openai':
      return { provider: 'OpenAI', model: OPENAI_MODEL };
    case 'azure':
      return { provider: 'Azure OpenAI', model: OPENAI_MODEL };
    case 'lmstudio':
      return { provider: 'LM Studio', model: OPENAI_MODEL };
    default:
      return { provider: 'Google Gemini', model: GOOGLE_MODEL };
  }
}

/**
 * Generate content using the configured LLM provider
 */
async function generate(systemPrompt, userPrompt, options = {}) {
  if (!isConfigured()) {
    throw new Error('LLM is not configured. Check your provider settings in Integrations or agents/.env');
  }

  // Inject KB context into system prompt if available
  const effectiveSystemPrompt = kbContext
    ? `${systemPrompt}\n\nUse the following Knowledge Base context to enhance your response where relevant:\n${kbContext}`
    : systemPrompt;

  const { maxTokens = 8192, temperature = 0.2 } = options;
  const info = getProviderInfo();
  console.log('[LLM] Using ' + info.provider + ' with model: ' + info.model);

  // Calculate dynamic max_tokens based on input size
  const combinedPrompt = `${effectiveSystemPrompt}\n\n${userPrompt}`;
  const dynamicMaxTokens = calculateDynamicMaxTokens(combinedPrompt, info.model, maxTokens);

  // Use runtime config if available
  if (runtimeConfig) {
    const provider = runtimeConfig.provider;
    if (provider === 'azure_foundry' || provider === 'azure-foundry') {
      return generateWithAzureFoundry(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature: runtimeConfig.temperature ?? temperature });
    } else if (provider === 'google' || provider === 'gemini') {
      return generateWithGemini(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    } else if (provider === 'ollama') {
      return generateWithOllama(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    } else {
      return generateWithOpenAI(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    }
  }

  // Fall back to env-based provider
  const provider = DEFAULT_LLM_PROVIDER;
  switch (provider) {
    case 'google':
    case 'gemini':
      return generateWithGemini(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature });
    case 'azure_foundry':
    case 'azure-foundry':
      return generateWithAzureFoundry(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature });
    case 'ollama':
      return generateWithOllama(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature });
    case 'openai':
    case 'azure':
    case 'lmstudio':
      return generateWithOpenAI(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature });
    default:
      return generateWithGemini(effectiveSystemPrompt, userPrompt, { maxTokens: dynamicMaxTokens, temperature });
  }
}

/**
 * Generate with Google Gemini
 */
async function generateWithGemini(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const apiKey = config?.apiKey || GOOGLE_API_KEY;
  const model = config?.model || GOOGLE_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: systemPrompt + '\n\n' + userPrompt }]
      }
    ],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
    }
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Gemini API error ${response.status}: ${errorBody.slice(0, 500)}`);
    }

    const data = await response.json();
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
    
    if (!content) {
      throw new Error('No content in Gemini response');
    }
    return content;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error('Gemini API request timed out after 120 seconds');
    }
    throw error;
  }
}

/**
 * Generate with Azure AI Foundry (auto-routes by endpoint domain + model family)
 */
async function generateWithAzureFoundry(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const apiKey = config?.apiKey || AZURE_OPENAI_API_KEY;
  const model = config?.model || AZURE_OPENAI_MODEL;
  let endpoint = config?.endpoint || AZURE_OPENAI_ENDPOINT;

  if (!endpoint || !apiKey) {
    throw new Error('Azure AI Foundry requires endpoint and API key');
  }

  // Strip query string and known path suffixes to get clean base URL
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
  // Also strip deployment name if present
  base = base.replace(/\/openai\/deployments\/[^/]+$/, '');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  try {
    let url, headers, payload, data;

    // Route based on endpoint domain and model family
    if (base.includes('cognitiveservices.azure.com')) {
      // Azure OpenAI (GPT) — Responses API
      url = `${base}/openai/responses?api-version=2025-04-01-preview`;
      headers = { 'Content-Type': 'application/json', 'api-key': apiKey };
      payload = {
        model: model,
        input: [{ role: 'user', content: `${systemPrompt}\n\n${userPrompt}` }],
        temperature,
        max_output_tokens: maxTokens,
      };
      console.log(`[LLM] Azure Foundry/GPT-Responses POST ${url}`);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Azure GPT API error ${response.status}: ${errorBody.slice(0, 500)}`);
      }

      data = await response.json();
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
        messages: [{ role: 'user', content: userPrompt }],
        temperature,
        max_tokens: maxTokens,
      };
      console.log(`[LLM] Azure Foundry/Claude POST ${url}`);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Azure Claude API error ${response.status}: ${errorBody.slice(0, 500)}`);
      }

      data = await response.json();
      const parts = (data.content || []).filter(b => b.type === 'text').map(b => b.text);
      return parts.join('\n');

    } else {
      // Azure AI Foundry + other models → Chat Completions API
      url = `${base}/models/chat/completions`;
      headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      };
      payload = {
        model: model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature,
        max_tokens: maxTokens,
      };
      console.log(`[LLM] Azure Foundry/ChatCompletions POST ${url}`);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Azure ChatCompletions API error ${response.status}: ${errorBody.slice(0, 500)}`);
      }

      data = await response.json();
      return data.choices?.[0]?.message?.content || '';
    }
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error('Azure AI Foundry request timed out after 120 seconds');
    }
    throw error;
  }
}

/**
 * Generate with Ollama (local)
 */
async function generateWithOllama(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const baseUrl = config?.endpoint || OLLAMA_BASE_URL;
  const model = config?.model || OLLAMA_MODEL;
  const url = `${baseUrl}/api/generate`;

  const payload = {
    model: model,
    prompt: userPrompt,
    system: systemPrompt,
    stream: false,
    options: {
      temperature,
      num_predict: maxTokens,
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Ollama API error ${response.status}: ${errorBody.slice(0, 500)}`);
  }

  const data = await response.json();
  return data.response;
}

/**
 * Generate with OpenAI-compatible API
 */
async function generateWithOpenAI(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const baseUrl = config?.endpoint || OPENAI_BASE_URL;
  const apiKey = config?.apiKey || OPENAI_API_KEY;
  const model = config?.model || OPENAI_MODEL;
  const url = `${baseUrl}/chat/completions`;

  const headers = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const payload = {
    model: model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    max_tokens: maxTokens,
    temperature,
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OpenAI API error ${response.status}: ${errorBody.slice(0, 500)}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content;
}

/**
 * Parse JSON from LLM response (handles markdown code blocks and truncation)
 */
function parseJSON(text) {
  // Remove markdown code blocks if present
  let cleaned = (text || '').trim();
  if (cleaned.startsWith('```json')) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3);
  }
  cleaned = cleaned.trim();

  // Try parsing directly first
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    // Try to repair truncated JSON
    const repaired = repairTruncatedJSON(cleaned);
    if (repaired) {
      return JSON.parse(repaired);
    }
    throw e;
  }
}

/**
 * Repair truncated JSON by finding last complete array element
 */
function repairTruncatedJSON(text) {
  // Find JSON start
  let jsonStart = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{' || text[i] === '[') {
      jsonStart = i;
      break;
    }
  }
  if (jsonStart < 0) return null;

  // Track nesting and find last cleanly-closed array element
  const stack = [];
  let inString = false;
  let escape = false;
  let lastCleanEnd = -1;
  let depthAtArray = -1;

  for (let i = jsonStart; i < text.length; i++) {
    const ch = text[i];

    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{' || ch === '[') {
      if (ch === '[' && depthAtArray < 0 && stack.length >= 1) {
        depthAtArray = stack.length;
      }
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      if (stack.length === 0) break;
      const openCh = stack.pop();
      const valid = (openCh === '{' && ch === '}') || (openCh === '[' && ch === ']');
      if (!valid) break;
      // If we closed a direct child of the tracked array
      if (depthAtArray >= 0 && stack.length === depthAtArray + 1) {
        lastCleanEnd = i + 1;
      }
      // Fully closed
      if (stack.length === 0) {
        const candidate = text.slice(jsonStart, i + 1);
        try {
          JSON.parse(candidate);
          return candidate;
        } catch (e) {
          break;
        }
      }
    }
  }

  // Truncation recovery
  if (lastCleanEnd > jsonStart) {
    let trimmed = text.slice(jsonStart, lastCleanEnd).trimEnd();
    if (trimmed.endsWith(',')) {
      trimmed = trimmed.slice(0, -1);
    }

    // Re-scan for open brackets
    const scanStack = [];
    let scanInString = false;
    let scanEscape = false;
    for (const ch of trimmed) {
      if (scanInString) {
        if (scanEscape) {
          scanEscape = false;
        } else if (ch === '\\') {
          scanEscape = true;
        } else if (ch === '"') {
          scanInString = false;
        }
        continue;
      }
      if (ch === '"') {
        scanInString = true;
      } else if (ch === '{' || ch === '[') {
        scanStack.push(ch);
      } else if (ch === '}' || ch === ']') {
        if (scanStack.length > 0) {
          scanStack.pop();
        }
      }
    }

    // Close open brackets
    const closers = { '[': ']', '{': '}' };
    const suffix = scanStack.reverse().map(b => closers[b]).join('');
    const repaired = trimmed + suffix;

    try {
      JSON.parse(repaired);
      console.log(`[LLM] Repaired truncated JSON — recovered ${lastCleanEnd - jsonStart} chars`);
      return repaired;
    } catch (e) {
      return null;
    }
  }

  return null;
}

module.exports = {
  generate,
  isConfigured,
  getProviderInfo,
  parseJSON,
  configure,
  clearConfig,
  setKBContext,
  clearKBContext,
};
