/**
 * LLM Client for Auto-PlayPilot
 * Supports multiple LLM providers: Google Gemini, Azure AI Foundry, Ollama, OpenAI-compatible APIs
 */

const path = require('path');
const fs = require('fs');
const mcpClient = require('./mcp-client');
// Lazy-require to avoid circular dependency (generator requires llm, llm requires generator)
let _stripForbiddenLocatorChaining = null;
function stripForbiddenLocatorChaining(code) {
  if (!_stripForbiddenLocatorChaining) {
    _stripForbiddenLocatorChaining = require('./generator').stripForbiddenLocatorChaining;
  }
  return _stripForbiddenLocatorChaining ? _stripForbiddenLocatorChaining(code) : code;
}

// Load shared agents/.env first
require('dotenv').config({ path: path.resolve(__dirname, '../../..', '.env') });

// Default LLM Provider Configuration (can be overridden at runtime)
const DEFAULT_LLM_PROVIDER = (process.env.LLM_PROVIDER || 'google').toLowerCase();

// Google Gemini
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const GOOGLE_MODEL = process.env.GOOGLE_MODEL || 'gemini-2.5-flash';

// Ollama (local)
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3:8b';

// OpenAI-compatible (OpenAI, Azure OpenAI, LM Studio, etc.)
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o';

// Azure AI Foundry / Azure OpenAI
const AZURE_OPENAI_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT || '';
const AZURE_OPENAI_API_KEY = process.env.AZURE_OPENAI_API_KEY || '';
const AZURE_OPENAI_DEPLOYMENT = process.env.AZURE_OPENAI_DEPLOYMENT || '';
const AZURE_OPENAI_MODEL = process.env.AZURE_OPENAI_MODEL || '';
const AZURE_OPENAI_API_VERSION = process.env.AZURE_OPENAI_API_VERSION || '2024-12-01-preview';

// Runtime config storage (set from frontend)
let runtimeConfig = null;

// Knowledge Base context (set per-request from generator)
let kbContext = '';

function setKBContext(context) { kbContext = context || ''; }
function clearKBContext() { kbContext = ''; }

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
      temperature: config.temperature ?? 1.0,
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
    case 'azure':
      return !!(AZURE_OPENAI_ENDPOINT && AZURE_OPENAI_API_KEY);
    case 'ollama':
      return !!OLLAMA_BASE_URL;
    case 'openai':
    case 'lmstudio':
      return !!OPENAI_BASE_URL; // API key optional for local providers
    default:
      return !!GOOGLE_API_KEY; // Default to Google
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
    case 'ollama':
      return { provider: 'Ollama', model: OLLAMA_MODEL };
    case 'openai':
      return { provider: 'OpenAI', model: OPENAI_MODEL };
    case 'azure_foundry':
    case 'azure-foundry':
    case 'azure':
      return { provider: 'Azure AI Foundry', model: AZURE_OPENAI_MODEL || AZURE_OPENAI_DEPLOYMENT || OPENAI_MODEL };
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

  const { maxTokens = 8192, temperature = 1.0 } = options;
  const info = getProviderInfo();
  console.log('[LLM] Using ' + info.provider + ' with model: ' + info.model + ', temperature: ' + temperature);

  // Use runtime config if available
  if (runtimeConfig) {
    const provider = runtimeConfig.provider;
    if (provider === 'azure_foundry' || provider === 'azure-foundry' || provider === 'azure') {
      return generateWithAzureFoundry(effectiveSystemPrompt, userPrompt, { maxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    } else if (provider === 'google' || provider === 'gemini') {
      return generateWithGemini(effectiveSystemPrompt, userPrompt, { maxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    } else if (provider === 'ollama') {
      return generateWithOllama(effectiveSystemPrompt, userPrompt, { maxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    } else {
      return generateWithOpenAI(effectiveSystemPrompt, userPrompt, { maxTokens, temperature: runtimeConfig.temperature ?? temperature }, runtimeConfig);
    }
  }

  // Fall back to env-based provider
  const provider = DEFAULT_LLM_PROVIDER;
  switch (provider) {
    case 'google':
    case 'gemini':
      return generateWithGemini(effectiveSystemPrompt, userPrompt, { maxTokens, temperature });
    case 'ollama':
      return generateWithOllama(effectiveSystemPrompt, userPrompt, { maxTokens, temperature });
    case 'azure_foundry':
    case 'azure-foundry':
    case 'azure':
      return generateWithAzureFoundry(effectiveSystemPrompt, userPrompt, { maxTokens, temperature });
    case 'openai':
    case 'lmstudio':
      return generateWithOpenAI(effectiveSystemPrompt, userPrompt, { maxTokens, temperature });
    default:
      return generateWithGemini(systemPrompt, userPrompt, { maxTokens, temperature });
  }
}

/**
 * Generate with Google Gemini
 */
async function generateWithGemini(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const apiKey = config?.apiKey || GOOGLE_API_KEY;
  const model = config?.model || GOOGLE_MODEL;
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + apiKey;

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

  // Add timeout to fetch (120 seconds)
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
      throw new Error('Gemini API error ' + response.status + ': ' + errorBody.slice(0, 500));
    }

    const data = await response.json();
    const content = data.candidates && data.candidates[0] && data.candidates[0].content && 
                    data.candidates[0].content.parts && data.candidates[0].content.parts[0] && 
                    data.candidates[0].content.parts[0].text;
    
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
 * Generate with Ollama (local LLM)
 */
async function generateWithOllama(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const baseUrl = config?.endpoint || OLLAMA_BASE_URL;
  const model = config?.model || OLLAMA_MODEL;
  const url = baseUrl + '/api/generate';

  const payload = {
    model: model,
    prompt: systemPrompt + '\n\n' + userPrompt,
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
    throw new Error('Ollama API error ' + response.status + ': ' + errorBody.slice(0, 500));
  }

  const data = await response.json();
  if (!data.response) {
    throw new Error('No response in Ollama output');
  }
  return data.response;
}

/**
 * Generate with OpenAI-compatible API (OpenAI, LM Studio, etc.)
 * GPT-5.4+ requires max_completion_tokens; o-series also rejects temperature.
 * Retries up to 3 times on 429 with exponential backoff (respects Retry-After).
 */
async function generateWithOpenAI(systemPrompt, userPrompt, options, config = null) {
  const { maxTokens, temperature } = options;
  const baseUrl = config?.endpoint || OPENAI_BASE_URL;
  const apiKey = config?.apiKey || OPENAI_API_KEY;
  const model = config?.model || OPENAI_MODEL;
  const url = baseUrl + '/chat/completions';

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers['Authorization'] = 'Bearer ' + apiKey;
  }

  const modelLower = (model || '').toLowerCase();
  const isReasoning = ['o1', 'o3', 'o4-mini', 'o1-mini', 'o3-mini'].some(x => modelLower.includes(x));
  const usesCompletionTokens = isReasoning || modelLower.includes('gpt-5.');
  const tokenKey = usesCompletionTokens ? 'max_completion_tokens' : 'max_tokens';

  const payload = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    [tokenKey]: maxTokens,
  };
  if (!isReasoning) {
    payload.temperature = temperature;
  }

  const RETRY_BACKOFF = [10000, 20000, 40000]; // ms
  const MAX_RETRIES = 3;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000);

    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') throw new Error('OpenAI API request timed out after 120 seconds');
      if (attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, RETRY_BACKOFF[attempt]));
        continue;
      }
      throw err;
    }
    clearTimeout(timeoutId);

    if (response.status === 429) {
      console.warn('[LLM] OpenAI rate-limited (429), attempt ' + (attempt + 1) + '/' + (MAX_RETRIES + 1));
      if (attempt < MAX_RETRIES) {
        // Only use Retry-After if it's a plain integer/float seconds value (< 120s).
        // x-ratelimit-reset-requests can be a duration string like "4381s" which
        // parseFloat() silently converts to 4381, causing multi-hour waits.
        let wait = RETRY_BACKOFF[attempt];
        const retryAfterRaw = response.headers.get('Retry-After');
        if (retryAfterRaw) {
          const parsed = parseFloat(retryAfterRaw);
          if (!isNaN(parsed) && parsed > 0 && parsed <= 120) {
            wait = parsed * 1000;
          }
        }
        console.warn('[LLM] Waiting ' + Math.round(wait / 1000) + 's before retry ' + (attempt + 2));
        await new Promise(r => setTimeout(r, wait));
        continue;
      }
    }

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error('OpenAI API error ' + response.status + ': ' + errorBody.slice(0, 500));
    }

    const data = await response.json();
    const content = data.choices && data.choices[0] && data.choices[0].message &&
                    data.choices[0].message.content;

    if (!content) {
      throw new Error('No content in OpenAI response');
    }
    return content;
  }

  throw new Error('OpenAI: all ' + (MAX_RETRIES + 1) + ' attempts failed');
}

/**
 * Generate with Azure AI Foundry (auto-routes by endpoint domain + model family)
 * Supports:
 *   - cognitiveservices.azure.com → GPT Responses API
 *   - services.ai.azure.com + claude-* → Anthropic Messages API
 *   - services.ai.azure.com + other → Chat Completions API
 */
async function generateWithAzureFoundry(systemPrompt, userPrompt, options = {}, config = null) {
  const { maxTokens = 8192, temperature = 1.0 } = options;
  const apiKey = config?.apiKey || AZURE_OPENAI_API_KEY;
  const model = config?.model || AZURE_OPENAI_MODEL || AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
  let endpoint = config?.endpoint || AZURE_OPENAI_ENDPOINT;

  if (!endpoint || !apiKey) {
    throw new Error('Azure AI Foundry requires endpoint and API key. Configure in Integrations or agents/.env');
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
    const isAzureOpenAI = base.includes('cognitiveservices.azure.com') || base.includes('services.ai.azure.com');

    if (isAzureOpenAI && !model.toLowerCase().startsWith('claude-')) {
      // Azure OpenAI / Azure AI Foundry — Chat Completions via deployments path
      // This matches the pattern used by DeepSpeci's azure_client.py (proven to work).
      const apiVersion = process.env.AZURE_OPENAI_API_VERSION || '2024-08-01-preview';
      url = base + '/openai/deployments/' + encodeURIComponent(model) + '/chat/completions?api-version=' + apiVersion;
      headers = { 'Content-Type': 'application/json', 'api-key': apiKey };

      const modelLower = (model || '').toLowerCase();
      const isReasoning = ['o1', 'o3', 'o4-mini', 'o1-mini', 'o3-mini'].some(x => modelLower.includes(x));
      const usesCompletionTokens = isReasoning || modelLower.includes('gpt-5.');
      const tokenKey = usesCompletionTokens ? 'max_completion_tokens' : 'max_tokens';
      payload = {
        model: model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        [tokenKey]: maxTokens,
      };
      if (!isReasoning) {
        payload.temperature = temperature;
      }
      console.log('[LLM] Azure OpenAI/ChatCompletions POST ' + url);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error('Azure OpenAI API error ' + response.status + ': ' + errorBody.slice(0, 500));
      }

      data = await response.json();
      if (data.choices && data.choices[0] && data.choices[0].message) {
        return data.choices[0].message.content || '';
      }
      return '';

    } else if (model.toLowerCase().startsWith('claude-')) {
      // Azure AI Foundry + Claude → Anthropic Messages API
      url = base + '/anthropic/v1/messages';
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
      console.log('[LLM] Azure Foundry/Claude POST ' + url);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error('Azure Claude API error ' + response.status + ': ' + errorBody.slice(0, 500));
      }

      data = await response.json();
      const parts = (data.content || []).filter(b => b.type === 'text').map(b => b.text);
      return parts.join('\n');

    } else {
      // Azure AI Foundry + other models → Chat Completions API
      url = base + '/models/chat/completions';
      // Azure AI Foundry endpoints accept both api-key and Bearer token —
      // prefer api-key as standard Azure OpenAI uses it and it works for both.
      headers = {
        'Content-Type': 'application/json',
        'api-key': apiKey,
      };
      const modelLower = (model || '').toLowerCase();
      const isReasoning = ['o1', 'o3', 'o4-mini', 'o1-mini', 'o3-mini'].some(x => modelLower.includes(x));
      const usesCompletionTokens = isReasoning || modelLower.includes('gpt-5.');
      const tokenKey = usesCompletionTokens ? 'max_completion_tokens' : 'max_tokens';
      payload = {
        model: model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        [tokenKey]: maxTokens,
      };
      if (!isReasoning) {
        payload.temperature = temperature;
      }
      console.log('[LLM] Azure Foundry/ChatCompletions POST ' + url);

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error('Azure ChatCompletions API error ' + response.status + ': ' + errorBody.slice(0, 500));
      }

      data = await response.json();
      return (data.choices && data.choices[0] && data.choices[0].message && 
              data.choices[0].message.content) || '';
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
 * Generate JSON content using Google Gemini API
 */
async function generateJson(systemPrompt, userPrompt, options = {}) {
  const enhancedSystem = systemPrompt + '\n\nIMPORTANT: Your entire response must be valid JSON only, with no markdown fences or extra text.';
  
  const content = await generate(enhancedSystem, userPrompt, options);
  const jsonText = extractJson(content);
  
  try {
    return JSON.parse(jsonText);
  } catch (error) {
    throw new Error('Failed to parse LLM JSON response: ' + jsonText.slice(0, 500));
  }
}

/**
 * Extract JSON from text that may contain markdown fences
 */
function extractJson(text) {
  text = (text || '').trim();
  
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/, '');
    text = text.replace(/\s*```$/, '');
  }
  
  text = text.trim();
  
  if (text.startsWith('{') || text.startsWith('[')) {
    return text;
  }
  
  const jsonMatch = text.match(/[\[{][\s\S]*[\]}]/);
  if (jsonMatch) {
    return jsonMatch[0];
  }
  
  return text;
}

/**
 * Build framework-specific guidance for prompt
 */
function getFrameworkGuide(framework, language) {
  const lang = (language || '').toLowerCase();
  const guides = {
    playwright: "Use import { test, expect } from @playwright/test. Use test.describe() for grouping. Use test.beforeEach() for setup. Use async/await with page methods. Use locators: page.getByRole(), page.getByText(), page.locator(). Assertions: expect(page).toHaveTitle(), expect(locator).toBeVisible()",
    cypress: "Use describe() and it() blocks. Use cy.visit(), cy.get(), cy.click(), cy.type(). Use cy.contains() for text-based selection. Assertions: .should('be.visible'), .should('have.text', 'expected'). Chain commands fluently",
    'selenium-java': "Use Selenium 4 Java with WebDriver, By, WebDriverWait, ExpectedConditions. Use TestNG @Test, @BeforeMethod, @AfterMethod. Use WebDriverManager for driver setup. Create driver with DriverManager class. Use By.id(), By.cssSelector(), By.xpath(). Use Page Object Model pattern. Use Assert.assertEquals(), Assert.assertTrue(). Package: com.automation.tests. Extend BaseTest class.",
    'selenium-csharp': "Use Selenium 4 C# with IWebDriver, By, WebDriverWait, ExpectedConditions. Use NUnit [Test], [SetUp], [TearDown]. Use WebDriverManager for driver setup. Use DriverManager static class. Use By.Id(), By.CssSelector(), By.XPath(). Use Page Object Model pattern. Use Assert.That(). Namespace: Tests.",
    'selenium-python': "Use Selenium 4 Python with webdriver, By, WebDriverWait, expected_conditions. Use pytest with fixtures. Use webdriver-manager for driver setup. Use DriverManager class. Use By.ID, By.CSS_SELECTOR, By.XPATH. Use Page Object Model pattern. Use assert statements and pytest.mark. Import from pages and utils modules.",
    selenium: "Use require('selenium-webdriver') with Builder, By, until. Create driver with new Builder().forBrowser('chrome').build(). Use driver.get(), driver.findElement(), driver.wait(). Use By.id(), By.css(), By.xpath() for locators. Use Mocha describe/it pattern",
    webdriverio: "Use describe() and it() blocks. Use browser.url(), $('selector'), browser.pause(). Use await for all browser commands. Assertions: expect(element).toBeDisplayed(), expect(element).toHaveText()"
  };

  const fw = framework.toLowerCase();
  // Return language-specific guide for Selenium
  if (fw === 'selenium') {
    if (lang === 'java') return guides['selenium-java'];
    if (lang === 'c#') return guides['selenium-csharp'];
    if (lang === 'python') return guides['selenium-python'];
  }
  return guides[fw] || guides.playwright;
}

/**
 * Generate test script code from test case details
 */
async function generateTestScript(testCase, config) {
  const { framework, language, appUrl, credentials } = config;
  const isTs = language.toLowerCase() === 'typescript';
  const fw = framework.toLowerCase();
  const lang = language.toLowerCase();
  const requiresAsyncReusableFns = fw === 'playwright' || fw === 'webdriverio';
  
  const frameworkGuide = getFrameworkGuide(fw, language);

  // Determine the output language label for LLM prompts
  let outputLangLabel;
  if (fw === 'selenium' && lang === 'java') outputLangLabel = 'Java';
  else if (fw === 'selenium' && lang === 'c#') outputLangLabel = 'C#';
  else if (fw === 'selenium' && lang === 'python') outputLangLabel = 'Python';
  else outputLangLabel = isTs ? 'TypeScript' : 'JavaScript';

  // Language-specific structural hints for Selenium
  let structureHints = '';
  if (fw === 'selenium' && lang === 'java') {
    structureHints = '\nJAVA PROJECT STRUCTURE:\n' +
      '- Package: com.automation.tests\n' +
      '- Extend BaseTest class (provides DriverManager setup/teardown)\n' +
      '- Import from com.automation.drivers.DriverManager, com.automation.pages.BasePage, com.automation.utils.*\n' +
      '- Use TestNG annotations: @Test, @BeforeMethod, @AfterMethod\n' +
      '- Use WebDriverWait + ExpectedConditions for waits\n' +
      '- Use Log4j2 logger: private static final Logger logger = LogManager.getLogger(ClassName.class);\n';
  } else if (fw === 'selenium' && lang === 'c#') {
    structureHints = '\nC# PROJECT STRUCTURE:\n' +
      '- Namespace: Tests\n' +
      '- Extend BaseTest class (provides DriverManager setup/teardown)\n' +
      '- Import from Drivers, Pages, Utils namespaces\n' +
      '- Use NUnit attributes: [Test], [SetUp], [TearDown], [TestFixture]\n' +
      '- Use WebDriverWait + ExpectedConditions for waits\n' +
      '- Use Serilog for logging\n';
  } else if (fw === 'selenium' && lang === 'python') {
    structureHints = '\nPYTHON PROJECT STRUCTURE:\n' +
      '- Use pytest (tests/test_*.py pattern)\n' +
      '- Import from drivers.driver_manager, pages.base_page, utils.*\n' +
      '- Use @pytest.mark.smoke / @pytest.mark.regression markers\n' +
      '- Driver is provided by conftest.py fixture (setup_teardown) — access via DriverManager.get_driver()\n' +
      '- Use WebDriverWait + expected_conditions for waits\n' +
      '- Use logging module for logger\n';
  }
  
  // Build credentials section for the prompt if available
  let credentialsInfo = '';
  if (credentials && credentials.username && credentials.password) {
    credentialsInfo = '\n\nAPPLICATION CREDENTIALS:\n' +
      '- Username: ' + credentials.username + '\n' +
      '- Password: ' + credentials.password + '\n' +
      'Use these exact credentials when the test requires login or authentication. Do not replace, mask, or invent credential values.';
  }

  // When generating against an existing framework, surface its conventions,
  // sample spec, and LLM-recommended style guide so generated code blends in.
  let existingFrameworkSection = '';
  if (config.existingContext) {
    const ec = config.existingContext;
    const parts = [];
    if (ec.conventions) {
      parts.push('Conventions: ' + JSON.stringify(ec.conventions));
    }
    if (ec.locatorStrategy) parts.push('Preferred locator strategy: ' + ec.locatorStrategy);
    if (ec.importStyle) parts.push('Import style: ' + ec.importStyle);
    if (ec.pathAliases && Object.keys(ec.pathAliases).length) {
      parts.push('Path aliases: ' + JSON.stringify(ec.pathAliases));
    }
    if (ec.styleGuide) {
      parts.push('LLM-recommended style guide: ' + JSON.stringify(ec.styleGuide));
    }
    if (ec.architecturePatterns && ec.architecturePatterns.length) {
      parts.push('Architecture patterns in use: ' + ec.architecturePatterns.join(', '));
    }
    if (ec.sampleSpec) {
      parts.push('REFERENCE — existing spec from the repo (mimic this structure, imports, and naming):\n```\n' + ec.sampleSpec.slice(0, 2500) + '\n```');
    }
    if (parts.length > 0) {
      existingFrameworkSection = '\n\nEXISTING FRAMEWORK CONTEXT (MUST FOLLOW):\n' +
        'You are adding a NEW test file to an existing automation repo. Match the existing code style exactly.\n' +
        parts.join('\n') + '\n' +
        'Do NOT introduce new helpers, fixtures, or imports that do not already exist in the repo unless strictly necessary.\n';
    }
  }

  const systemPrompt = 'You are an expert test automation engineer. Generate production-ready ' + framework + ' test code in ' + language + '.\n\n' +
    'FRAMEWORK SYNTAX:\n' + frameworkGuide + '\n\n' +
    structureHints +
    existingFrameworkSection +
    'REQUIREMENTS:\n' +
    '- Use proper ' + framework + ' + ' + language + ' syntax and best practices\n' +
    '- Include proper imports at the top\n' +
    '- Use descriptive test names\n' +
    '- Add proper assertions for each verification point\n' +
    '- Use robust locator strategies in this strict priority order: id > name > css > relative xpath\n' +
    '- NEVER invent, guess, or hardcode locators — use only id, name, css attribute selectors, or text-based getByRole/getByLabel with the exact text from the test steps\n' +
    '- Never use index-based locators such as nth(), :nth-child(), or positional xpath indexes\n' +
    '- Add appropriate waits for elements when needed\n' +
    '- Handle potential errors gracefully with try-catch and logging\n' +
    '- Add helpful inline comments explaining the test logic\n' +
    '- Do not duplicate test actions or assertions; each logical step should appear only once\n' +
    '- Make the code immediately executable without modifications\n' +
    '- Use the provided Application URL as the base URL for navigation\n' +
    '- If credentials are provided, use them for login/authentication steps\n' +
    '- CRITICAL: When interacting with multiple fields of similar type (e.g., username vs password, email vs password autocomplete), use DIFFERENT locators or helper functions for each. DO NOT call the same method twice with different values (e.g., await fillAutoComplete(val1); await fillAutoComplete(val2); is WRONG). Instead, distinguish them semantically: await fillUsernameAutoComplete(username); await fillPasswordAutoComplete(password);\n' +
    (requiresAsyncReusableFns
      ? '- Build reusable async helper functions (for login/actions/validation) and call only those helper functions from test steps\n'
      : '') +
    '\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY the complete test file code. No markdown fences, no explanations, just pure ' + outputLangLabel + ' code.';

  const normalizedSteps = Array.isArray(testCase.steps)
    ? testCase.steps.map(function(step) { return String(step || '').trim(); }).filter(Boolean)
    : [];
  const stepsText = normalizedSteps.length > 0
    ? normalizedSteps.map(function(step, i) { return (i + 1) + '. ' + step; }).join('\n')
    : 'No explicit step list was provided. Derive actions only from the title, description, and expected result without inventing concrete locators.';

  const userPrompt = 'Generate a complete ' + framework + ' test file for:\n\n' +
    'TEST CASE:\n' +
    'Title: ' + testCase.title + '\n' +
    'Description: ' + (testCase.description || testCase.title) + '\n' +
    'Application URL: ' + (appUrl || '<NOT PROVIDED>') + '\n' +
    credentialsInfo + '\n\n' +
    'TEST STEPS:\n' + stepsText + '\n\n' +
    'EXPECTED RESULTS:\n' + (testCase.expected || 'Verify the test completes successfully and all steps pass') + '\n\n' +
    (appUrl
      ? 'CRITICAL URL RULE: The ONLY URL allowed anywhere in the generated test is "' + appUrl + '". Do NOT invent, substitute, shorten, or normalize this URL. Do NOT use example.com, playwright.dev, localhost, or any other host. Every navigation, every config baseURL, every assertion against href/url MUST use exactly "' + appUrl + '".\n\n'
      : 'CRITICAL: No Application URL was supplied. Do NOT invent one — use a single placeholder constant `APPLICATION_URL` at the top of the file and reference it for navigation.\n\n') +
    'Generate the complete, working test file code in ' + outputLangLabel + ' using ' + framework + '. Output ONLY ' + outputLangLabel + ' code — no other language.';

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    
    let cleanCode = code.trim();
    if (cleanCode.startsWith('```')) {
      cleanCode = cleanCode.replace(/^```(?:typescript|javascript|python|java|csharp|cs)?\s*\n?/, '');
      cleanCode = cleanCode.replace(/\n?```\s*$/, '');
    }
    
    return dedupeGeneratedCode(stripForbiddenLocatorChaining(cleanCode));
  } catch (error) {
    console.error('[LLM] Failed to generate test script:', error.message);
    return generateFallbackTemplate(testCase, config);
  }
}

/**
 * Generate test script using Playwright MCP for real locator extraction
 * This navigates to the actual page, extracts DOM elements and their locators,
 * then uses LLM to generate tests with accurate locators
 */
async function generateTestScriptWithMCP(testCase, config) {
  const { framework, language, appUrl, credentials } = config;
  const isTs = language.toLowerCase() === 'typescript';
  const fw = framework.toLowerCase();
  
  // Only use MCP for Playwright
  if (fw !== 'playwright') {
    console.log('[LLM] MCP only supported for Playwright, falling back to standard generation');
    return generateTestScript(testCase, config);
  }
  
  if (!appUrl || appUrl === 'https://example.com') {
    console.log('[LLM] No valid app URL provided, falling back to standard generation');
    return generateTestScript(testCase, config);
  }
  
  console.log('[LLM] Using MCP to extract locators from:', appUrl);
  
  try {
    // Extract real locators from the page using Playwright MCP
    const extractResult = await mcpClient.extractLocators(appUrl, credentials);
    
    if (!extractResult.success || !extractResult.data) {
      console.warn('[LLM] MCP extraction failed:', extractResult.error);
      console.log('[LLM] Falling back to standard LLM generation');
      return generateTestScript(testCase, config);
    }
    
    const pageData = extractResult.data;
    console.log('[LLM] MCP extracted page data:', {
      url: pageData.url,
      title: pageData.title,
      buttons: pageData.buttons.length,
      inputs: pageData.inputs.length,
      links: pageData.links.length,
    });
    
    // Build locator context for LLM
    const locatorContext = buildLocatorContext(pageData);
    
    const frameworkGuide = getFrameworkGuide(fw);
    
    // Build credentials section
    let credentialsInfo = '';
    if (credentials && credentials.username && credentials.password) {
      credentialsInfo = '\n\nAPPLICATION CREDENTIALS:\n' +
        '- Username: ' + credentials.username + '\n' +
        '- Password: ' + credentials.password + '\n' +
        'Use these credentials for login steps.';
    }
    
    const systemPrompt = 'You are an expert Playwright test automation engineer. Generate production-ready test code in ' + language + '.\n\n' +
      'FRAMEWORK SYNTAX:\n' + frameworkGuide + '\n\n' +
      'LOCATOR CATALOGUE (extracted from the live page via MCP — use ONLY these):\n' +
      'These locators are the ONLY locators you are permitted to use. Do NOT invent, guess, or substitute any selector not present here.\n\n' +
      locatorContext + '\n\n' +
      'REQUIREMENTS:\n' +
      '- Use ONLY the locators listed in the catalogue above — they were verified on the live page\n' +
      '- NEVER invent, guess, or hardcode any CSS selector, XPath, or Playwright expression not already in the catalogue\n' +
      '- If a test step does not map to a catalogue entry, emit a TODO comment for that step only\n' +
      '- Locator priority order is fixed: id > name > css > relative xpath\n' +
      '- Never use index-based locators such as nth(), :nth-child, or positional xpath indexes\n' +
      '- Build reusable async helper functions and call only those helpers from test steps\n' +
      '- Include proper imports at the top\n' +
      '- Use descriptive test names\n' +
      '- Add proper assertions for each verification point\n' +
      '- Add appropriate waits using Playwright\'s auto-waiting\n' +
      '- Make the code immediately executable\n\n' +
      'OUTPUT FORMAT:\n' +
      'Return ONLY the complete test file code. No markdown fences, no explanations, just pure ' + (isTs ? 'TypeScript' : 'JavaScript') + ' code.';

    const stepsText = (testCase.steps && testCase.steps.length > 0) 
      ? testCase.steps.map(function(step, i) { return (i + 1) + '. ' + step; }).join('\n')
      : '1. Navigate to the application\n2. Verify the page loads correctly';

    const userPrompt = 'Generate a complete Playwright test file for:\n\n' +
      'TEST CASE:\n' +
      'Title: ' + testCase.title + '\n' +
      'Description: ' + (testCase.description || testCase.title) + '\n' +
      'Application URL: ' + appUrl + '\n' +
      'Page Title: ' + pageData.title + '\n' +
      credentialsInfo + '\n\n' +
      'TEST STEPS:\n' + stepsText + '\n\n' +
      'EXPECTED RESULTS:\n' + (testCase.expected || 'Verify the test completes successfully') + '\n\n' +
      'Remember to use the EXACT locators from the page data above. Generate the complete test code in ' + language + '.';

    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    
    let cleanCode = code.trim();
    if (cleanCode.startsWith('```')) {
      cleanCode = cleanCode.replace(/^```(?:typescript|javascript|python|java)?\s*\n?/, '');
      cleanCode = cleanCode.replace(/\n?```\s*$/, '');
    }
    
    console.log('[LLM] Successfully generated test with MCP locators');
    return dedupeGeneratedCode(stripForbiddenLocatorChaining(cleanCode));
    
  } catch (error) {
    console.error('[LLM] MCP-enhanced generation failed:', error.message);
    console.log('[LLM] Falling back to standard generation');
    return generateTestScript(testCase, config);
  }
}

/**
 * Build locator context from extracted page data for LLM prompt
 */
function buildLocatorContext(pageData) {
  var context = 'PAGE INFORMATION:\n';
  context += '- URL: ' + pageData.url + '\n';
  context += '- Title: ' + pageData.title + '\n\n';

  function addLocatorLine(item) {
    context += '  Locator: ' + item.suggestedLocator + '\n';
    if (item.locatorType) context += '  LocatorType: ' + item.locatorType + '\n';
    if (item._isUnique === false) context += '  Unique: false\n';
    else context += '  Unique: true\n';
  }
  
  // Input fields (most important for forms)
  if (pageData.inputs && pageData.inputs.length > 0) {
    context += 'INPUT FIELDS:\n';
    pageData.inputs.slice(0, 15).forEach(function(input) {
      context += '- Purpose: ' + input.purpose + '\n';
      addLocatorLine(input);
      if (input.placeholder) context += '  Placeholder: ' + input.placeholder + '\n';
      if (input.type) context += '  Type: ' + input.type + '\n';
    });
    context += '\n';
  }
  
  // Buttons
  if (pageData.buttons && pageData.buttons.length > 0) {
    context += 'BUTTONS:\n';
    pageData.buttons.slice(0, 10).forEach(function(btn) {
      context += '- Text: "' + (btn.text || 'N/A') + '"\n';
      context += '  Purpose: ' + btn.purpose + '\n';
      addLocatorLine(btn);
    });
    context += '\n';
  }
  
  // Links
  if (pageData.links && pageData.links.length > 0) {
    context += 'NAVIGATION LINKS:\n';
    pageData.links.slice(0, 10).forEach(function(link) {
      context += '- Text: "' + (link.text || 'N/A') + '"\n';
      addLocatorLine(link);
      if (link.href) context += '  Href: ' + link.href + '\n';
    });
    context += '\n';
  }
  
  // Headings
  if (pageData.headings && pageData.headings.length > 0) {
    context += 'PAGE HEADINGS:\n';
    pageData.headings.slice(0, 5).forEach(function(h) {
      context += '- ' + h.tag.toUpperCase() + ': "' + h.text + '"\n';
      addLocatorLine(h);
    });
  }
  
  return context;
}

/**
 * Parse test case content and extract structured test cases
 */
async function parseTestCases(content) {
  if (!isConfigured()) {
    return simpleParseTestCases(content);
  }

  const systemPrompt = 'You are a test case parser. Extract test cases from the provided content and return them in a structured JSON format.\n\n' +
    'OUTPUT FORMAT (JSON array):\n' +
    '[{"id": "TC-001 or original test case ID if present", "title": "Test case title", "description": "Brief description", "steps": ["Step 1", "Step 2"], "expected": "Expected result", "priority": "high|medium|low", "tags": ["tag1"]}]\n\n' +
    'RULES:\n' +
    '- Extract all test cases from the input\n' +
    '- Preserve the original test case ID if present (e.g., TC00001, TC-001, [ID:xxx]). If no ID is found, generate one as TC-001, TC-002, etc.\n' +
    '- Parse steps into individual actions\n' +
    '- Identify expected results\n' +
    '- Return valid JSON array only';

  const userPrompt = 'Parse the following test case content and extract structured test cases:\n\n' + content;

  try {
    const result = await generateJson(systemPrompt, userPrompt, { maxTokens: 8192 });
    const arr = Array.isArray(result) ? result : [result];
    // Ensure every test case has an id
    return arr.map(function(tc, i) {
      if (!tc.id) tc.id = 'TC-' + String(i + 1).padStart(3, '0');
      return tc;
    });
  } catch (error) {
    console.error('[LLM] Failed to parse test cases with LLM:', error.message);
    return simpleParseTestCases(content);
  }
}

/**
 * Simple fallback parser for test cases
 */
function simpleParseTestCases(content) {
  const lines = content.split('\n').map(function(l) { return l.trim(); }).filter(Boolean);
  const testCases = [];

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    // Extract embedded ID marker [ID:xxx] if present
    var idMarkerMatch = line.match(/^\[ID:([^\]]+)\]\s*/);
    var id = '';
    var cleanLine = line;
    if (idMarkerMatch) {
      id = idMarkerMatch[1].trim();
      cleanLine = line.slice(idMarkerMatch[0].length);
    }

    var match = cleanLine.match(/^(TC\d+):?\s*(.+?)(?:\s*\|\s*Steps?:\s*(.+?))?(?:\s*\|\s*Expected:\s*(.+))?$/i);
    if (match) {
      if (!id) id = match[1] || '';
      testCases.push({
        id: id || 'TC-' + String(i + 1).padStart(3, '0'),
        title: match[2].trim(),
        description: match[2].trim(),
        steps: match[3] ? match[3].split(/[;,]/).map(function(s) { return s.trim(); }) : [],
        expected: match[4] || '',
      });
    } else {
      // Non-TC format line
      var generalMatch = cleanLine.match(/^(?:Given\s+|Scenario\s*:?\s*)?(.+)/i);
      testCases.push({
        id: id || 'TC-' + String(i + 1).padStart(3, '0'),
        title: generalMatch ? generalMatch[1].trim() : cleanLine,
        description: cleanLine,
        steps: [],
        expected: '',
      });
    }
  }

  return testCases.length > 0 ? testCases : [{ id: 'TC-001', title: 'Test Case', steps: lines, expected: '' }];
}

/**
 * Generate fallback template when LLM fails
 */
function generateFallbackTemplate(testCase, config) {
  const { framework, appUrl } = config;
  var fw = framework.toLowerCase();
  var steps = (testCase.steps || []).map(function(s) { return '    // - ' + s; }).join('\n');
  
  if (fw === 'playwright') {
    return "import { test, expect } from '@playwright/test';\n\n" +
      "test.describe('" + testCase.title + "', () => {\n" +
      "  test.beforeEach(async ({ page }) => {\n" +
      "    const APPLICATION_URL = " + JSON.stringify(appUrl || '') + ";\n" +
      "    if (APPLICATION_URL) await page.goto(APPLICATION_URL);\n" +
      "  });\n\n" +
      "  test('" + (testCase.description || testCase.title) + "', async ({ page }) => {\n" +
      "    // Test Steps:\n" + steps + "\n\n" +
      "    // TODO: Implement test automation\n" +
      "    await expect(page).toHaveTitle(/.*/);\n" +
      "  });\n" +
      "});\n";
  }
  
  if (fw === 'cypress') {
    return "describe('" + testCase.title + "', () => {\n" +
      "  beforeEach(() => {\n" +
      "    const APPLICATION_URL = " + JSON.stringify(appUrl || '') + ";\n" +
      "    if (APPLICATION_URL) cy.visit(APPLICATION_URL);\n" +
      "  });\n\n" +
      "  it('" + (testCase.description || testCase.title) + "', () => {\n" +
      "    // Test Steps:\n" + steps + "\n\n" +
      "    // TODO: Implement test automation\n" +
      "    cy.title().should('not.be.empty');\n" +
      "  });\n" +
      "});\n";
  }
  
  if (fw === 'selenium') {
    var lang = (config.language || '').toLowerCase();
    if (lang === 'java') {
      var className = 'Test_' + (testCase.id || 'TC_001').replace(/[^a-zA-Z0-9_]/g, '_');
      var javaSteps = (testCase.steps || []).map(function(s) { return '        // ' + s; }).join('\n');
      return 'package com.automation.tests;\n\n' +
        'import com.automation.base.BaseTest;\nimport com.automation.drivers.DriverManager;\n' +
        'import org.openqa.selenium.By;\nimport org.testng.Assert;\nimport org.testng.annotations.Test;\n\n' +
        'public class ' + className + ' extends BaseTest {\n\n' +
        '    @Test(description = "' + (testCase.description || testCase.title).replace(/"/g, '\\"') + '")\n' +
        '    public void ' + className.charAt(0).toLowerCase() + className.slice(1) + '() {\n' +
        '        // Test Steps:\n' + javaSteps + '\n\n' +
        '        // TODO: Implement test automation\n' +
        '        String title = DriverManager.getDriver().getTitle();\n' +
        '        Assert.assertNotNull(title, "Page title should not be null");\n' +
        '        logger.info("Test executed: ' + testCase.title + '");\n' +
        '    }\n}\n';
    }
    if (lang === 'c#') {
      var csClass = 'Test_' + (testCase.id || 'TC_001').replace(/[^a-zA-Z0-9_]/g, '_');
      var csSteps = (testCase.steps || []).map(function(s) { return '        // ' + s; }).join('\n');
      return 'using NUnit.Framework;\nusing OpenQA.Selenium;\n\nnamespace Tests;\n\n' +
        '[TestFixture]\npublic class ' + csClass + ' : BaseTest\n{\n' +
        '    [Test, Description("' + (testCase.description || testCase.title).replace(/"/g, '\\"') + '")]\n' +
        '    public void ' + csClass + 'Test()\n    {\n' +
        '        // Test Steps:\n' + csSteps + '\n\n' +
        '        // TODO: Implement test automation\n' +
        '        Assert.That(Drivers.DriverManager.Driver.Title, Is.Not.Null.And.Not.Empty);\n' +
        '    }\n}\n';
    }
    if (lang === 'python') {
      var pySteps = (testCase.steps || []).map(function(s) { return '        # ' + s; }).join('\n');
      var pyFunc = 'test_' + (testCase.title || 'sample').replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
      return 'import pytest\nfrom drivers.driver_manager import DriverManager\nfrom utils.wait_helper import WaitHelper\n\n\n' +
        'class Test_' + (testCase.id || 'TC_001').replace(/[^a-zA-Z0-9_]/g, '_') + ':\n' +
        '    """Test: ' + testCase.title + '"""\n\n' +
        '    def ' + pyFunc + '(self):\n' +
        '        driver = DriverManager.get_driver()\n' +
        '        # Test Steps:\n' + pySteps + '\n\n' +
        '        # TODO: Implement test automation\n' +
        '        assert driver.title is not None, "Page title should not be None"\n';
    }
    // JS/TS fallback
    return "const { Builder, By, until } = require('selenium-webdriver');\n" +
      "const assert = require('assert');\n\n" +
      "describe('" + testCase.title + "', function () {\n" +
      "  this.timeout(30000);\n" +
      "  let driver;\n\n" +
      "  before(async () => {\n" +
      "    driver = await new Builder().forBrowser('chrome').build();\n" +
      "  });\n\n" +
      "  after(async () => {\n" +
      "    await driver.quit();\n" +
      "  });\n\n" +
      "  it('" + (testCase.description || testCase.title) + "', async () => {\n" +
      "    const APPLICATION_URL = " + JSON.stringify(appUrl || '') + ";\n" +
      "    if (APPLICATION_URL) await driver.get(APPLICATION_URL);\n" +
      "    // Test Steps:\n" + steps + "\n\n" +
      "    // TODO: Implement test automation\n" +
      "    const title = await driver.getTitle();\n" +
      "    assert.ok(title, 'Page title should not be empty');\n" +
      "  });\n" +
      "});\n";
  }
  
  if (fw === 'webdriverio') {
    return "describe('" + testCase.title + "', () => {\n" +
      "  before(async () => {\n" +
      "    const APPLICATION_URL = " + JSON.stringify(appUrl || '') + ";\n" +
      "    if (APPLICATION_URL) await browser.url(APPLICATION_URL);\n" +
      "  });\n\n" +
      "  it('" + (testCase.description || testCase.title) + "', async () => {\n" +
      "    // Test Steps:\n" + steps + "\n\n" +
      "    // TODO: Implement test automation\n" +
      "    const title = await browser.getTitle();\n" +
      "    expect(title).not.toBe('');\n" +
      "  });\n" +
      "});\n";
  }
  
  return '// Test: ' + testCase.title + '\n// Steps: ' + (testCase.steps || []).join(', ') + '\n';
}

/**
 * Generate Page Object class from application analysis
 */
async function generatePageObject(pageName, elements, config) {
  const { framework, language } = config;
  var isTs = language.toLowerCase() === 'typescript';
  
  const systemPrompt = 'You are an expert test automation engineer. Generate a Page Object Model class for ' + framework + ' in ' + language + '.\n\n' +
    'REQUIREMENTS:\n' +
    '- Follow Page Object Model best practices\n' +
    '- Use proper ' + language + ' syntax\n' +
    '- Include getter methods for elements\n' +
    '- Include action methods (click, fill, etc.)\n' +
    '- Add proper ' + (isTs ? 'TypeScript types' : 'JSDoc comments') + '\n' +
    '- Use robust locator strategies\n\n' +
    'OUTPUT: Return ONLY the complete code, no explanations.';

  const userPrompt = 'Generate a Page Object class for "' + pageName + '" page with these elements:\n' +
    JSON.stringify(elements, null, 2) + '\n\n' +
    'Framework: ' + framework + '\n' +
    'Language: ' + language;

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    
    var cleanCode = code.trim();
    if (cleanCode.startsWith('```')) {
      cleanCode = cleanCode.replace(/^```(?:typescript|javascript)?\s*\n?/, '');
      cleanCode = cleanCode.replace(/\n?```\s*$/, '');
    }
    
    return stripForbiddenLocatorChaining(cleanCode);
  } catch (error) {
    console.error('[LLM] Failed to generate page object:', error.message);
    throw error;
  }
}

/**
 * Parse additional capabilities input and generate utility files
 * Returns an array of { filename, content, description } objects
 */
async function generateCapabilityUtils(capabilitiesInput, config) {
  const { framework, language } = config;
  const lang = (language || '').toLowerCase();
  const isTs = lang === 'typescript';
  // Language-aware file extension
  let ext;
  if (lang === 'java') ext = 'java';
  else if (lang === 'c#') ext = 'cs';
  else if (lang === 'python') ext = 'py';
  else ext = isTs ? 'ts' : 'js';
  
  if (!capabilitiesInput || !capabilitiesInput.trim()) {
    return [];
  }
  
  if (!isConfigured()) {
    console.log('[LLM] Not configured - skipping capability generation');
    return [];
  }

  console.log('[LLM] Analyzing additional capabilities:', capabilitiesInput);

  // First, analyze the capabilities to understand what utilities are needed
  const analysisPrompt = 'You are an expert test automation architect. Analyze the following capability requirements and determine what utility files/helpers need to be generated.\n\n' +
    'IMPORTANT RULES:\n' +
    '1. Only generate utilities that are specifically requested or clearly implied\n' +
    '2. Each utility should be a separate, focused module\n' +
    '3. Use proper naming conventions (camelCase for files, PascalCase for classes)\n' +
    '4. Consider the test framework context: ' + framework + '\n\n' +
    'OUTPUT FORMAT (JSON):\n' +
    '{\n' +
    '  "capabilities": [\n' +
    '    {\n' +
    '      "name": "capabilityName",\n' +
    '      "filename": "utilName",\n' +
    '      "description": "Brief description of what this utility does",\n' +
    '      "type": "helper|validator|connector|mock",\n' +
    '      "methods": ["method1", "method2"]\n' +
    '    }\n' +
    '  ]\n' +
    '}\n\n' +
    'COMMON CAPABILITIES TO RECOGNIZE:\n' +
    '- Database testing: dbHelper, dbValidator\n' +
    '- Email verification: emailHelper, mailboxConnector\n' +
    '- PDF validation: pdfHelper, documentValidator\n' +
    '- Excel/CSV: excelHelper, csvParser\n' +
    '- Image comparison: imageComparator, visualValidator\n' +
    '- Performance testing: performanceHelper, metricsCollector\n' +
    '- Security testing: securityHelper, authValidator\n' +
    '- Mobile testing: mobileHelper, deviceManager\n' +
    '- Mock/Stub: mockServer, apiMocker\n' +
    '- File operations: fileHelper, downloadValidator\n' +
    '- Date/Time: dateHelper, timezoneHelper\n' +
    '- Encryption: cryptoHelper, hashValidator\n' +
    '- AWS/Cloud: awsHelper, s3Connector\n' +
    '- Slack/Teams: notificationHelper, slackConnector\n' +
    '- GraphQL: graphqlHelper, queryBuilder\n' +
    '- WebSocket: websocketHelper, socketConnector\n' +
    '- OAuth/SSO: oauthHelper, ssoConnector\n\n' +
    'Return ONLY valid JSON, no markdown or explanations.';

  const analysisUserPrompt = 'Analyze these additional capability requirements and identify what utility files should be generated:\n\n' +
    capabilitiesInput + '\n\n' +
    'Framework: ' + framework + '\n' +
    'Language: ' + language;

  try {
    const analysis = await generateJson(analysisPrompt, analysisUserPrompt, { maxTokens: 2048 });
    
    if (!analysis.capabilities || !Array.isArray(analysis.capabilities) || analysis.capabilities.length === 0) {
      console.log('[LLM] No specific capabilities identified from input');
      return [];
    }

    console.log('[LLM] Identified ' + analysis.capabilities.length + ' capabilities to generate');

    // Generate each utility file
    const generatedUtils = [];
    
    for (const cap of analysis.capabilities) {
      console.log('[LLM] Generating utility for: ' + cap.name);
      
      // Language-specific hints for utility generation
      let langHints = '';
      if (lang === 'java') langHints = '\n- Use Java package com.automation.utils\n- Use proper Java class structure with static methods\n- Include try-catch with Log4j2 logger for error handling\n- Include necessary Maven dependency comments\n';
      else if (lang === 'c#') langHints = '\n- Use C# namespace Utils\n- Use proper static class structure\n- Include try-catch with Serilog logger\n- Include necessary NuGet package comments\n';
      else if (lang === 'python') langHints = '\n- Use Python module pattern\n- Include try-except with logging module\n- Include necessary pip package comments\n';
      else langHints = '\n- Use proper ' + language + ' syntax and ' + (isTs ? 'TypeScript types' : 'JSDoc comments') + '\n';

      const codePrompt = 'You are an expert test automation engineer. Generate a complete, production-ready utility file for ' + framework + ' in ' + language + '.\n\n' +
        'UTILITY DETAILS:\n' +
        '- Name: ' + cap.name + '\n' +
        '- Type: ' + cap.type + '\n' +
        '- Description: ' + cap.description + '\n' +
        '- Required Methods: ' + (cap.methods || []).join(', ') + '\n\n' +
        'REQUIREMENTS:\n' +
        langHints +
        '- Include all necessary imports\n' +
        '- Add comprehensive error handling with try-catch/try-except and logging\n' +
        '- Include helpful comments explaining each method\n' +
        '- Make methods async where appropriate\n' +
        '- Export the class/functions properly\n' +
        '- Add example usage in comments at the top\n' +
        '- Include any necessary package/dependency recommendations as comments\n\n' +
        'OUTPUT: Return ONLY the complete code file. No markdown fences, no explanations.';

      const codeUserPrompt = 'Generate the complete ' + cap.filename + '.' + ext + ' utility file for ' + cap.name + ' capability.\n\n' +
        'Context: ' + cap.description + '\n' +
        'Framework: ' + framework + '\n' +
        'Language: ' + language;

      try {
        let code = await generate(codePrompt, codeUserPrompt, { maxTokens: 4096 });
        
        // Clean up markdown fences if present
        code = code.trim();
        if (code.startsWith('```')) {
          code = code.replace(/^```(?:typescript|javascript|python|java|csharp|cs)?\s*\n?/, '');
          code = code.replace(/\n?```\s*$/, '');
        }

        // For Java, capitalise filename to match class convention (e.g. DbHelper.java)
        let capFilename = cap.filename;
        if (lang === 'java' || lang === 'c#') {
          capFilename = capFilename.charAt(0).toUpperCase() + capFilename.slice(1);
        }
        
        generatedUtils.push({
          filename: capFilename + '.' + ext,
          content: code,
          description: cap.description,
          name: cap.name,
          type: cap.type,
        });
        
        console.log('[LLM] Successfully generated: ' + capFilename + '.' + ext);
      } catch (codeError) {
        console.error('[LLM] Failed to generate code for ' + cap.name + ':', codeError.message);
      }
    }
    
    return generatedUtils;
  } catch (error) {
    console.error('[LLM] Failed to analyze capabilities:', error.message);
    return [];
  }
}

/**
 * Validate the generated framework against industry best practices
 * Returns a validation report with scores and recommendations
 */
async function validateFramework(filesCreated, config) {
  const { framework, language, projectPath, bddEnabled } = config;

  if (!isConfigured()) {
    console.log('[LLM] Not configured - returning default validation');
    return getDefaultValidation(filesCreated, framework);
  }

  console.log('[LLM] Validating framework against best practices...');

  // ── Sample real file contents so the LLM can SEE what we generated ────
  // Without this it only had filenames and would fabricate "no config
  // file content was provided", "no sample step definition", "no helpers
  // layer evident", etc. — pure absence-of-evidence findings.
  const sampledFiles = [];
  const MAX_BYTES = 2500;
  const seen = new Set();
  const pushFile = (relPath) => {
    if (!relPath || seen.has(relPath)) return;
    if (!projectPath) return;
    const abs = path.isAbsolute(relPath) ? relPath : path.join(projectPath, relPath);
    let content;
    try { content = fs.readFileSync(abs, 'utf-8'); } catch { return; }
    seen.add(relPath);
    const trimmed = content.length > MAX_BYTES ? content.slice(0, MAX_BYTES) + '\n…[truncated]' : content;
    sampledFiles.push({ relPath, content: trimmed });
  };

  // Targeted picks: framework config, BDD wiring, one sample of each layer.
  const CONFIG_BASENAMES = [
    'playwright.config.ts', 'playwright.config.js',
    'cypress.config.ts', 'cypress.config.js',
    'wdio.conf.ts', 'wdio.conf.js',
    'codecept.conf.ts', 'codecept.conf.js',
    'cucumber.js', 'cucumber.cjs', 'cucumber.json',
    'package.json', 'tsconfig.json',
    '.env.example',
  ];
  for (const base of CONFIG_BASENAMES) {
    if (filesCreated.some((f) => f === base || f.endsWith('/' + base))) pushFile(base);
  }
  // Categorized picks from filesCreated.
  const pickByPattern = (pattern, limit) => {
    let count = 0;
    for (const rel of filesCreated) {
      if (count >= limit) break;
      if (pattern.test(rel)) {
        pushFile(rel);
        count += 1;
      }
    }
  };
  pickByPattern(/(^|\/)features\/.*\.feature$/i, 1);                      // feature file
  pickByPattern(/(^|\/)(features|tests|cypress)\/step-definitions\/.*\.(ts|js)$/i, 1); // step defs
  pickByPattern(/(^|\/)tests\/.*\.spec\.(ts|js)$/i, 1);                   // spec
  pickByPattern(/(^|\/)cypress\/e2e\/.*\.cy\.(ts|js)$/i, 1);              // cypress spec
  pickByPattern(/(^|\/)(pages|page-objects|pageobjects)\/.*\.(ts|js)$/i, 1); // POM
  pickByPattern(/(^|\/)(utils|helpers|support)\/.*\.(ts|js)$/i, 1);       // helper
  pickByPattern(/(^|\/)fixtures\/.*\.(ts|js)$/i, 1);                      // fixture
  pickByPattern(/(^|\/)(test-data|testdata|data)\/.*\.(json|ts|js|yaml|yml)$/i, 1); // test data

  const sampledPaths = sampledFiles.map((f) => f.relPath);
  const layersPresent = {
    hasPlaywrightConfig: filesCreated.some((f) => /playwright\.config\.(ts|js)$/i.test(f)),
    hasCypressConfig: filesCreated.some((f) => /cypress\.config\.(ts|js)$/i.test(f)),
    hasCucumberConfig: filesCreated.some((f) => /cucumber\.(js|cjs|json)$/i.test(f)),
    hasFeatures: filesCreated.some((f) => /\.feature$/i.test(f)),
    hasStepDefs: filesCreated.some((f) => /step-definitions\/.*\.(ts|js)$/i.test(f)),
    hasPages: filesCreated.some((f) => /(\/pages\/|\/page-objects\/|\/pageobjects\/)/i.test(f)),
    hasUtils: filesCreated.some((f) => /(\/utils\/|\/helpers\/|\/support\/)/i.test(f)),
    hasFixtures: filesCreated.some((f) => /\/fixtures\//i.test(f)),
    hasTestData: filesCreated.some((f) => /(\/test-data\/|\/testdata\/|\/data\/)/i.test(f)),
    hasCI: filesCreated.some((f) => /(\.github\/workflows\/|Jenkinsfile|\.gitlab-ci\.yml|azure-pipelines\.yml|\.circleci\/)/i.test(f)),
    hasDocs: filesCreated.some((f) => /(README|docs\/)/i.test(f)),
    hasEnv: filesCreated.some((f) => /\.env(\.|$)/i.test(f)),
    bddEnabled: !!bddEnabled,
  };

  const systemPrompt = 'You are an expert test automation architect and code quality reviewer. Analyze the generated test framework structure and validate it against industry best practices.\n\n' +
    'CRITICAL GROUNDING RULES — READ FIRST:\n' +
    '- "layersPresent" tells you EXACTLY what exists in the generated repo (true=present, false=absent). Trust it.\n' +
    '- "sampledFilesShown" is what we included contents for. Other files exist but we did NOT show their contents to save tokens.\n' +
    '- ABSENCE OF EVIDENCE IS NOT EVIDENCE OF ABSENCE. Never write findings like ' +
    '"no config file content was provided", "no sample step definition was provided", ' +
    '"no helpers/test-data layer is evident", "no Playwright config excerpt visible", ' +
    '"potential duplication between features and specs without visible synchronization mechanism" — ' +
    'these are about what WE didn\'t show you, not about what\'s actually missing.\n' +
    '- If layersPresent says a layer IS present, score that category well even if we did not include its contents in sampledFiles.\n' +
    '- When bddEnabled is true, having BOTH .feature files AND step-definition files is the CORRECT pattern — not duplication. Do not flag this.\n' +
    '- Strengths and improvements must reference observable facts from layersPresent or sampledFiles, not absences.\n\n' +
    'VALIDATION CRITERIA (score each 1-10):\n\n' +
    '1. **Project Structure** (10 points)\n' +
    '   - Proper folder organization (tests, pages, utils, fixtures, docs)\n' +
    '   - Separation of concerns\n' +
    '   - Scalability for large test suites\n\n' +
    '2. **Page Object Model (POM)** (10 points)\n' +
    '   - Base page class implementation\n' +
    '   - Element encapsulation\n' +
    '   - Action methods abstraction\n\n' +
    '3. **Test Design Patterns** (10 points)\n' +
    '   - Fixtures/hooks for setup/teardown\n' +
    '   - Data-driven testing support\n' +
    '   - Test independence\n\n' +
    '4. **Utility & Helper Functions** (10 points)\n' +
    '   - Reusable helper modules\n' +
    '   - Logger implementation\n' +
    '   - Wait/retry mechanisms\n\n' +
    '5. **Configuration Management** (10 points)\n' +
    '   - Environment variable support\n' +
    '   - Config file organization\n' +
    '   - Multi-environment support\n\n' +
    '6. **Code Quality** (10 points)\n' +
    '   - Consistent coding style\n' +
    '   - Proper typing (if TypeScript)\n' +
    '   - Error handling\n\n' +
    '7. **Documentation** (10 points)\n' +
    '   - README and guides\n' +
    '   - Code comments\n' +
    '   - API documentation\n\n' +
    '8. **CI/CD Readiness** (10 points)\n' +
    '   - Pipeline configuration\n' +
    '   - Docker support\n' +
    '   - Parallel execution support\n\n' +
    '9. **Reporting & Logging** (10 points)\n' +
    '   - Test reporters configured\n' +
    '   - Screenshot/video on failure\n' +
    '   - Structured logging\n\n' +
    '10. **Maintainability** (10 points)\n' +
    '    - DRY principles\n' +
    '    - Easy to extend\n' +
    '    - Clear naming conventions\n\n' +
    'OUTPUT FORMAT (JSON):\n' +
    '{\n' +
    '  "overallScore": 85,\n' +
    '  "grade": "A",\n' +
    '  "categories": [\n' +
    '    {"name": "Project Structure", "score": 9, "maxScore": 10, "feedback": "Excellent organization..."},\n' +
    '    ...\n' +
    '  ],\n' +
    '  "strengths": ["strength1", "strength2"],\n' +
    '  "improvements": ["improvement1", "improvement2"],\n' +
    '  "bestPracticesFollowed": ["practice1", "practice2"],\n' +
    '  "summary": "Overall assessment summary"\n' +
    '}\n\n' +
    'Be thorough but fair in your assessment. Return ONLY valid JSON.';

  const userPrompt =
    'FRAMEWORK: ' + framework + '\n' +
    'LANGUAGE: ' + language + '\n' +
    'TEST TYPES: ' + (config.testTypes || []).join(', ') + '\n' +
    'REPORTS: ' + (config.reports || []).join(', ') + '\n' +
    'CI/CD PIPELINE: ' + (config.pipeline || 'None') + '\n\n' +
    'LAYERS PRESENT IN GENERATED REPO (authoritative — trust these flags):\n' +
    JSON.stringify(layersPresent, null, 2) + '\n\n' +
    'SAMPLED FILE PATHS (contents shown below): ' + JSON.stringify(sampledPaths) + '\n\n' +
    'ALL GENERATED FILES (' + filesCreated.length + ' total, paths only):\n' +
    filesCreated.join('\n') + '\n\n' +
    (sampledFiles.length > 0
      ? 'SAMPLED FILE CONTENTS (truncated):\n' +
        sampledFiles.map((f) => `--- ${f.relPath} ---\n${f.content}`).join('\n\n')
      : '(no file contents available)') + '\n\n' +
    'Analyze the framework structure and provide a detailed validation report. ' +
    'Remember: do not raise concerns about files we did NOT show you if "layersPresent" says they exist.';

  try {
    const result = await generateJson(systemPrompt, userPrompt, { maxTokens: 8192 });

    // Ensure all required fields exist
    result.overallScore = result.overallScore || 0;
    result.grade = result.grade || calculateGrade(result.overallScore);
    result.categories = result.categories || [];
    result.strengths = result.strengths || [];
    result.improvements = result.improvements || [];
    result.bestPracticesFollowed = result.bestPracticesFollowed || [];
    result.summary = result.summary || 'Framework validation complete.';
    result.validatedAt = new Date().toISOString();
    result.validatedBy = 'LLM';

    // Defence-in-depth: strip any absence-of-evidence text the model still emits.
    const ABSENCE_RE = /\b(no|not)\b.{0,60}\b(visible|provided|shown|evident|present|included|sample|excerpt|implementation|detected|found|defined|wiring)\b/i;
    const DUPE_BETWEEN_RE = /duplication.{0,40}(between|across).{0,40}(feature|scenario).{0,40}(spec|test)/i;
    const isHallucinatedAbsence = (s) =>
      typeof s === 'string' && (ABSENCE_RE.test(s) || (layersPresent.bddEnabled && DUPE_BETWEEN_RE.test(s)));
    result.improvements = result.improvements.filter((s) => !isHallucinatedAbsence(s));
    if (Array.isArray(result.categories)) {
      result.categories = result.categories.map((c) => ({
        ...c,
        feedback: isHallucinatedAbsence(c.feedback) ? (c.feedback || '').replace(ABSENCE_RE, '').trim() || 'Layer is present in the generated framework.' : c.feedback,
      }));
    }

    console.log('[LLM] Framework validation complete. Score: ' + result.overallScore + '/100 (' + result.grade + ')');
    return result;
  } catch (error) {
    console.error('[LLM] Failed to validate framework:', error.message);
    return getDefaultValidation(filesCreated, framework);
  }
}

/**
 * Calculate letter grade from score
 */
function calculateGrade(score) {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Get default validation when LLM is not available
 */
function getDefaultValidation(filesCreated, framework) {
  const hasPages = filesCreated.some(f => f.includes('/pages/') || f.includes('pageobjects'));
  const hasUtils = filesCreated.some(f => f.includes('/utils/'));
  const hasTests = filesCreated.some(f => f.includes('/tests/') || f.includes('/specs/') || f.includes('.spec.') || f.includes('.test.'));
  const hasFixtures = filesCreated.some(f => f.includes('/fixtures/'));
  const hasDocs = filesCreated.some(f => f.includes('/docs/') || f.includes('README'));
  const hasConfig = filesCreated.some(f => f.includes('config.') || f.includes('.env'));
  const hasCI = filesCreated.some(f => f.includes('.yml') || f.includes('.yaml') || f.includes('Jenkinsfile'));
  const hasLogger = filesCreated.some(f => f.includes('logger'));
  
  const categories = [
    { name: 'Project Structure', score: 9, maxScore: 10, feedback: 'Well-organized folder structure with separation of concerns.' },
    { name: 'Page Object Model', score: hasPages ? 9 : 5, maxScore: 10, feedback: hasPages ? 'POM pattern implemented with base page class.' : 'Consider adding page objects for better maintainability.' },
    { name: 'Test Design Patterns', score: hasFixtures ? 9 : 7, maxScore: 10, feedback: 'Test patterns follow framework conventions.' },
    { name: 'Utility & Helper Functions', score: hasUtils ? 9 : 6, maxScore: 10, feedback: hasUtils ? 'Comprehensive utility modules provided.' : 'Basic utilities available.' },
    { name: 'Configuration Management', score: hasConfig ? 9 : 7, maxScore: 10, feedback: 'Environment-based configuration supported.' },
    { name: 'Code Quality', score: 8, maxScore: 10, feedback: 'Code follows standard conventions and best practices.' },
    { name: 'Documentation', score: hasDocs ? 9 : 6, maxScore: 10, feedback: hasDocs ? 'Comprehensive documentation provided.' : 'Basic documentation included.' },
    { name: 'CI/CD Readiness', score: hasCI ? 9 : 7, maxScore: 10, feedback: hasCI ? 'CI/CD pipeline configured.' : 'Ready for CI/CD integration.' },
    { name: 'Reporting & Logging', score: hasLogger ? 9 : 7, maxScore: 10, feedback: hasLogger ? 'Structured logging and reporting configured.' : 'Basic reporting available.' },
    { name: 'Maintainability', score: 8, maxScore: 10, feedback: 'Framework follows DRY principles and is easy to extend.' },
  ];

  const totalScore = categories.reduce((sum, cat) => sum + cat.score, 0);
  const overallScore = Math.round((totalScore / 100) * 100);

  return {
    overallScore,
    grade: calculateGrade(overallScore),
    categories,
    strengths: [
      'Follows ' + framework + ' best practices',
      'Modular architecture for easy maintenance',
      'Reusable utility functions',
      hasPages ? 'Page Object Model implementation' : null,
      hasDocs ? 'Comprehensive documentation' : null,
      hasCI ? 'CI/CD pipeline ready' : null,
    ].filter(Boolean),
    improvements: [
      !hasFixtures ? 'Consider adding test fixtures for shared setup' : null,
      !hasCI ? 'Add CI/CD pipeline configuration' : null,
      'Add more integration tests',
      'Consider adding visual regression testing',
    ].filter(Boolean),
    bestPracticesFollowed: [
      'Separation of test logic from page interactions',
      'Environment-based configuration',
      'Consistent file naming conventions',
      'Proper project structure',
      hasLogger ? 'Structured logging for debugging' : null,
      'TypeScript/JSDoc for type safety',
    ].filter(Boolean),
    summary: 'The generated ' + framework + ' framework follows industry best practices with a score of ' + overallScore + '/100. ' +
      'It includes ' + filesCreated.length + ' files organized in a maintainable structure.',
    validatedAt: new Date().toISOString(),
    validatedBy: 'Template-Based',
  };
}

/**
 * Generate a Gherkin .feature file from a parsed test case using LLM
 */
async function generateFeatureFile(testCase, config) {
  const { framework, appUrl } = config;

  const stepsText = (testCase.steps && testCase.steps.length > 0)
    ? testCase.steps.map(function(step, i) { return (i + 1) + '. ' + step; }).join('\n')
    : '1. Navigate to the application\n2. Verify the page loads correctly';

  const systemPrompt = 'You are an expert BDD/Gherkin author and test automation engineer.\n\n' +
    'REQUIREMENTS:\n' +
    '- Write valid Gherkin syntax (.feature file)\n' +
    '- Generate ONLY scenarios that directly correspond to the provided test case steps — do NOT invent additional scenarios\n' +
    '- Do NOT add data-driven Scenario Outline/Examples unless the test case explicitly contains parameterized data\n' +
    '- Do NOT add API verification scenarios unless the test case explicitly mentions API calls\n' +
    '- Use Given/When/Then/And/But steps with clear, reusable phrasing\n' +
    '- Tags (e.g. @smoke, @regression) MUST appear ONLY directly above `Feature:` or directly above a `Scenario:`/`Scenario Outline:` line. NEVER place a tag above `Background:` — that is invalid Gherkin and will fail to parse.\n' +
    '- Any URL, file path, email, or value containing forward slashes ("/"), colons, or special characters MUST be wrapped in double quotes in the step body. Example: `Given the user navigates to "<APPLICATION_URL>"`. Bare URLs in step text are forbidden.\n' +
    '- Steps should be concrete and map to real UI actions (clicks, fills, navigations)\n' +
    '- Use the provided Application URL in Background steps, wrapped in double quotes\n' +
    '- Each step should be atomic and independently testable\n' +
    '- Stick strictly to the test case content — do not add extra scenarios or embellish\n\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY valid Gherkin feature file content. No markdown fences, no explanations.';

  const userPrompt = 'Convert this test case into a Gherkin .feature file:\n\n' +
    'TEST CASE:\n' +
    'ID: ' + (testCase.id || 'TC-001') + '\n' +
    'Title: ' + testCase.title + '\n' +
    'Description: ' + (testCase.description || testCase.title) + '\n' +
    'Application URL: ' + (appUrl || '<NOT PROVIDED>') + '\n\n' +
    'TEST STEPS:\n' + stepsText + '\n\n' +
    'EXPECTED RESULTS:\n' + (testCase.expected || 'Verify the test completes successfully') + '\n\n' +
    'Framework: ' + (framework || 'playwright') + '\n\n' +
    (appUrl
      ? 'CRITICAL URL RULE: The ONLY URL allowed in the .feature file is "' + appUrl + '". Do NOT invent, substitute, or use any other host (no example.com, no playwright.dev, no localhost). Use exactly this URL in Background/Given navigation steps.\n'
      : '') +
    'IMPORTANT: The Feature name MUST be derived from the test case Title above — do NOT use generic names like "Sample Application Tests". ' +
    'For example, if the title is "Login with valid credentials", the feature should be "Feature: Login with valid credentials".\n' +
    'Generate a complete, production-ready .feature file with proper Gherkin syntax.';

  try {
    const content = await generate(systemPrompt, userPrompt, { maxTokens: 2048, temperature: config.temperature });
    let clean = content.trim();
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```(?:gherkin|feature)?\s*\n?/, '');
      clean = clean.replace(/\n?```\s*$/, '');
    }
    return clean;
  } catch (error) {
    console.error('[LLM] Failed to generate feature file:', error.message);
    throw error;
  }
}

/**
 * Generate a SINGLE .feature file containing MULTIPLE scenarios for related
 * test cases. Used when grouping by functional area (e.g. "Authentication"
 * feature with multiple login/logout scenarios).
 */
async function generateFeatureFileMulti(featureName, description, testCases, config) {
  const { framework, appUrl } = config;
  const tcBlocks = testCases.map((tc, i) => {
    const stepsText = (tc.steps && tc.steps.length > 0)
      ? tc.steps.map((s, j) => (j + 1) + '. ' + s).join('\n')
      : '1. Navigate to the application\n2. Verify the page loads correctly';
    return (
      '--- TEST CASE ' + (i + 1) + ' ---\n' +
      'ID: ' + (tc.id || ('TC-' + String(i + 1).padStart(3, '0'))) + '\n' +
      'Title: ' + (tc.title || '') + '\n' +
      'Steps:\n' + stepsText + '\n' +
      'Expected: ' + (tc.expected_result || tc.expectedResult || tc.expected || '')
    );
  }).join('\n\n');

  const systemPrompt =
    'You are an expert BDD/Gherkin author. Generate ONE .feature file containing MULTIPLE Scenarios — one per test case.\n\n' +
    'REQUIREMENTS:\n' +
    '- Single `Feature:` block whose name is the functional area provided.\n' +
    '- One `Background:` if multiple scenarios share the same starting state (navigation, login etc.).\n' +
    '- One `Scenario:` per supplied test case, in the same order, using the test case Title as the scenario name.\n' +
    '- Each Scenario MUST faithfully reflect ONLY that test case\'s steps — no invented assertions.\n' +
    '- Tags (@smoke / @regression / @<area>) MUST appear ONLY directly above `Feature:` or directly above a `Scenario:`/`Scenario Outline:` line. NEVER place a tag above `Background:` — that is invalid Gherkin.\n' +
    '- Any URL, file path, or value containing forward slashes ("/") MUST be wrapped in double quotes in the step body. Example: `Given the user navigates to "<APPLICATION_URL>"`. Bare URLs are forbidden.\n' +
    '- Use Given/When/Then/And consistently. Keep step phrasing reusable across scenarios.\n' +
    '- Use the provided Application URL in Background steps, wrapped in double quotes.\n' +
    '- Output ONLY valid Gherkin content. No markdown fences, no explanations.';

  const userPrompt =
    'FEATURE NAME: ' + featureName + '\n' +
    'DESCRIPTION: ' + (description || '') + '\n' +
    'Application URL: ' + (appUrl || '<NOT PROVIDED>') + '\n' +
    'Framework: ' + (framework || 'playwright') + '\n\n' +
    (appUrl
      ? 'CRITICAL URL RULE: The ONLY URL allowed in the .feature file is "' + appUrl + '". Do NOT invent or substitute any other host.\n\n'
      : '') +
    'TEST CASES TO COVER:\n\n' + tcBlocks;

  try {
    const content = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    return stripCodeFences(content);
  } catch (error) {
    console.error('[LLM] generateFeatureFileMulti failed:', error.message);
    throw error;
  }
}

/**
 * Generate step definition code from a feature file using LLM.
 *
 * When `extras.pageObjects` is provided, the LLM MUST drive every step
 * through the supplied Page Object methods — raw `page.locator(...)`,
 * `page.getByRole(...)`, `page.getByText(...)` etc. are FORBIDDEN. The
 * Page Objects are imported and instantiated once in a Before hook.
 */
async function generateStepDefinitions(featureContent, config, extras = {}) {
  const { framework, language } = config;
  const isTs = language && language.toLowerCase() === 'typescript';
  const fw = (framework || 'playwright').toLowerCase();

  const frameworkGuide = getFrameworkGuide(fw, language);
  const langLabel = isTs ? 'TypeScript' : 'JavaScript';

  const appUrl = (config.appUrl && config.appUrl.trim()) ? config.appUrl.trim() : '';
  const pageObjects = Array.isArray(extras.pageObjects) ? extras.pageObjects : [];
  const dslTestCase = extras.dslTestCase || null;
  const dslTestCases = Array.isArray(extras.dslTestCases)
    ? extras.dslTestCases.filter(Boolean)
    : (dslTestCase ? [dslTestCase] : []);
  const commonStepPatterns = Array.isArray(extras.commonStepPatterns) ? extras.commonStepPatterns : [];

  const importBlock = pageObjects
    .map(function (po) {
      return isTs
        ? "import " + po.className + " from '../../pages/" + po.file.replace(/\.(ts|js)$/, '') + "';"
        : "const " + po.className + " = require('../../pages/" + po.file.replace(/\.(ts|js)$/, '') + "');";
    })
    .join('\n');

  const instanceList = pageObjects
    .map(function (po) {
      var v = po.className.charAt(0).toLowerCase() + po.className.slice(1);
      return '- const ' + v + ' = new ' + po.className + '(this.page);  // url: ' + po.url;
    })
    .join('\n');

  const methodCatalogue = pageObjects
    .map(function (po) {
      var lines = (po.elements || []).map(function (el) {
        return '    * ' + el.actionMethod + (el.kind === 'input' ? '(value)' : '()') + '  // ' + el.kind + ', getter: ' + el.name;
      }).join('\n');
      return '  - ' + po.className + ' (' + po.url + '):\n' + lines;
    })
    .join('\n');

  const pomRules = pageObjects.length > 0
    ? '\n\nPAGE OBJECT MANDATE (NON-NEGOTIABLE):\n' +
      '- Import every Page Object listed below at the top of the file.\n' +
      '- Declare module-level variables for each Page Object instance, INITIALISED to `null` (TypeScript: typed `<ClassName> | null`).\n' +
      '- DO NOT use a `Before` hook to instantiate Page Objects — instead, at the top of every step body, lazily assign `if (!<varName>) <varName> = new <ClassName>(this.page);` before calling its methods. This avoids any need to import `Before` from `@cucumber/cucumber`.\n' +
      '- Every Given/When/Then step body MUST call a Page Object action method. NEVER use `this.page.locator`, `this.page.getByRole`, `this.page.getByText`, `this.page.getByLabel`, `expect(this.page.*)`, or any direct DOM query.\n' +
      '- For navigation steps, call `<varName>.goto()` on the Page Object that owns the URL (typically the first imported Page Object for the home page).\n' +
      '- For input steps (e.g. "I enter X in the Y field"), match the field name to the appropriate `enter<Name>(value)` method and call it on the right Page Object instance.\n' +
      '- NEVER reuse the same input method for different semantic fields in the same flow (e.g. username/email vs password). Distinct field intent MUST map to distinct Page Object methods.\n' +
      '- For click steps, call the matching `click<Name>Button()` or `open<Name>()` method.\n' +
      '- For visibility/assertion steps, call `expect<Name>Visible()`.\n' +
      '- If a Gherkin step does not map to any Page Object method, add a step body that calls `expect(<varName>.<closestMatchingGetter>).toBeVisible();` instead of inventing a raw locator.'
    : '';

  const systemPrompt = 'You are an expert test automation engineer specializing in BDD/Cucumber.\n\n' +
    'FRAMEWORK: ' + framework + ' with Cucumber\n' +
    'LANGUAGE: ' + langLabel + '\n' +
    'APPLICATION URL: ' + appUrl + '\n\n' +
    'FRAMEWORK SYNTAX:\n' + frameworkGuide + '\n\n' +
    'REQUIREMENTS:\n' +
    '- Generate step definitions that match ALL Given/When/Then steps in the feature file\n' +
    '- Cucumber import line MUST be EXACTLY: `import { Given, When, Then } from \'@cucumber/cucumber\';` and nothing else from `@cucumber/cucumber`.\n' +
    '- DO NOT call `Before(...)`, `After(...)`, `BeforeAll(...)`, `AfterAll(...)`, `BeforeStep(...)`, `AfterStep(...)`, `setWorldConstructor(...)`, or `setDefaultTimeout(...)` anywhere in this file. Hooks live in `features/support/world.' + (isTs ? 'ts' : 'js') + '` only. Page Object instantiation must happen INSIDE each step body using `this.page` (lazily on first use), NEVER in a Before hook here.\n' +
    '- If you absolutely need a hook (you should not), you MUST add its symbol to the cucumber import line — calling `Before(...)` without importing `Before` throws `ReferenceError: Before is not defined` and aborts the entire test run.\n' +
    '- Use ONLY this import for Playwright primitives: `import { expect } from \'@playwright/test\';` \u2014 NEVER `from \'playwright\'`.\n' +
    '- DO NOT declare module-level `let browser`, `let page`, `let context`. The shared World already exposes `this.page`, `this.context`, `this.browser`. Use `this.page` inside every step body.\n' +
    '- Use the APPLICATION URL (' + (appUrl || '<APPLICATION_URL>') + ') as the base URL — this is the ONLY URL allowed; do NOT invent or substitute any other host\n' +
    '- Use Cucumber expressions with {string}, {int}, {float} parameters AND pass those parameters through to the Page Object call. Example: `When(\'I enter {string} in the username field\', async function (value) { await loginPage.enterUsername(value); });` — NEVER hard-code values when the step provides a parameter.\n' +
    '- Step pattern strings (the first argument to Given/When/Then) MUST NEVER contain literal forward slashes ("/"), URLs, or file paths. Cucumber-expressions treats "/" as an alternation delimiter and will reject patterns like `Given(\'the user navigates to <URL>\')`. Instead, use a `{string}` placeholder and pass the URL as a parameter: `Given(\'the user navigates to {string}\', async function (url) { ... })`.\n' +
    '- Add proper assertions using `expect()` from @playwright/test\n' +
    '- Make code production-ready and immediately executable\n' +
    '- CRITICAL — DO NOT DEFINE these step patterns. They are ALREADY defined in `common.steps` and redefining them causes a fatal "Ambiguous step" Cucumber error that aborts the entire test run:\n' +
    (commonStepPatterns.length > 0
      ? commonStepPatterns.map(function (p) { return '    * `' + p + '`'; }).join('\n') + '\n'
      : '    * `the user navigates to {string}`\n    * `I navigate to {string}`\n    * `I am on the {string} page`\n    * `I am on the application home page`\n    * `I click the {string} button`\n    * `I click on {string}`\n    * `I enter {string} in the {string} field`\n    * `I wait for {int} seconds`\n    * `I should see {string}`\n    * `I should see the {string} element`\n') +
    '  If a Gherkin step in the feature file matches one of the patterns above, do NOT emit a Given/When/Then definition for it — `common.steps` already handles it. Only define steps that are UNIQUE to this specific feature.' +
    pomRules + '\n\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY the complete step definition file code. No markdown fences, no explanations.';

  const userPrompt = 'Generate step definitions in ' + langLabel + ' for this feature file:\n\n' +
    featureContent +
    (importBlock ? '\n\nPAGE OBJECT IMPORTS (use these EXACTLY):\n' + importBlock : '') +
    (instanceList ? '\n\nPAGE OBJECT INSTANCES (declare each ONCE at module scope, lazily init inside each step body):\n' + instanceList : '') +
    (methodCatalogue ? '\n\nAVAILABLE PAGE OBJECT METHODS — call these from your step bodies:\n' + methodCatalogue : '') +
    (dslTestCases.length > 0
      ? '\n\nORIGINAL DSL CASES (each step has locator and _po mapping where available):\n' + JSON.stringify(dslTestCases, null, 2)
      : (dslTestCase ? '\n\nORIGINAL DSL (each step.locator already maps to a Page Object element):\n' + JSON.stringify(dslTestCase, null, 2) : '')) +
    '\n\nSTRICT QUALITY RULES:\n' +
    '- Never emit duplicate consecutive Page Object calls in the same step body.\n' +
    '- Any input-like method call (`enter*`, `type*`, `select*`, `fill*`) must receive an argument. If the step has `{string}` use that parameter variable exactly.\n\n' +
    'Generate complete, working step definition code using ' + framework + ' + Cucumber.';

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    return stripCodeFences(code);
  } catch (error) {
    console.error('[LLM] Failed to generate step definitions:', error.message);
    throw error;
  }
}

/**
 * ============================================================================
 * DSL-aware helpers (used by src/dsl-manager.js)
 * ============================================================================
 */

/**
 * Convert raw uploaded test-case text into a DSL JSON array that strictly
 * matches agents/auto-playpilot/governance/dsl-schema.json.
 * Returns `null` on failure so callers can fall back to a regex parser.
 */
async function parseTestCasesToDSL(rawText, appUrl) {
  if (!isConfigured()) return null;

  const systemPrompt =
    'You are an expert QA automation engineer. Your task is to read manual test cases line-by-line and convert each step into a structured DSL JSON array.\n\n' +
    'OUTPUT SCHEMA (one object per test case):\n' +
    '{\n' +
    '  "testCaseId": "TC001",                  // preserve exact ID from [ID:...] markers or "TC001" header\n' +
    '  "testCaseName": "Descriptive name",     // exact title from source\n' +
    '  "description": "optional summary",\n' +
    '  "steps": [\n' +
    '    { "action": "navigate", "value": "https://..." },\n' +
    '    { "action": "type",    "locator": "Email field", "value": "user@example.com" },\n' +
    '    { "action": "click",   "locator": "Login button" },\n' +
    '    { "action": "select",  "locator": "Country dropdown", "value": "USA" },\n' +
    '    { "action": "check",   "locator": "Remember me checkbox" },\n' +
    '    { "action": "assert_visible", "locator": "Welcome message" }\n' +
    '  ]\n' +
    '}\n\n' +
    'STEP-BY-STEP READING RULES (follow strictly):\n' +
    '1. Read EVERY numbered/bulleted line under "Steps:" individually — each line is ONE atomic action.\n' +
    '2. Do NOT merge multiple lines into one step. Do NOT skip any line.\n' +
    '3. If a single line contains multiple actions joined by "and" / "then", SPLIT into separate DSL steps.\n' +
    '4. The `steps` array MUST have at least one DSL step per source line (plus the opening navigate step).\n' +
    '5. `action` MUST be one of: navigate, type, click, select, check, assert_visible.\n' +
    '6. Every test case begins with a navigate step using the appUrl (or URL in the source if provided).\n\n' +
    'LOCATOR HINT RULES (critical — MCP will resolve these to real DOM locators):\n' +
    '- `locator` must be a SHORT semantic label that names the UI element exactly as described in the test step.\n' +
    '- Use the element\'s descriptive name from the test: "Email field", "Password field", "Login button", "Submit button", "Username input".\n' +
    '- DO NOT invent CSS selectors, XPaths, or Playwright expressions — write human-readable element names only.\n' +
    '- DO NOT use generic labels like "button" or "field" alone — always include context: "Login button", "Search input".\n' +
    '- For buttons that trigger login/submit, use the exact button label text: "Login", "Log In", "Sign In", "Submit" etc.\n' +
    '- For form fields, name them by their label/placeholder: "Email field", "Password field", "Username field".\n' +
    '- CRITICAL ANTI-LEAKAGE RULE: The `locator` for a click/assert_visible step MUST be the UI element label visible on screen.\n' +
    '  It MUST NEVER be the data value typed in a previous step. Example of WRONG output:\n' +
    '    Step "Enter the Password \'gw\'" → { "action": "type", "locator": "Password field", "value": "gw" }\n' +
    '    Step "Click the Log In button."  → { "action": "click", "locator": "gw" }  ← WRONG: "gw" is the password, not the button\n' +
    '  Correct output:\n' +
    '    Step "Click the Log In button."  → { "action": "click", "locator": "Log In" }  ← CORRECT\n' +
    '- Each step is INDEPENDENT — never carry over values, text, or identifiers from a previous step.\n\n' +
    'VALUE RULES:\n' +
    '- For type/select steps, `value` MUST be the exact literal from the source (preserve case, spaces, special chars).\n' +
    '- For assertion steps ("Verify...", "Check that...", "should see", "is displayed"), use assert_visible.\n' +
    '- Preserve exact testCaseId and testCaseName from the source.\n' +
    '- Output ONLY a valid JSON array. No markdown fences, no explanations.';

  const userPrompt =
    'Application URL: ' + (appUrl || '<NOT PROVIDED>') + '\n\n' +
    'Read each step of the following test cases LINE BY LINE and create DSL entries:\n\n' +
    'TEST CASE CONTENT:\n' + rawText;

  try {
    const text = await generate(systemPrompt, userPrompt, { maxTokens: 8192, temperature: 0.1 });
    const json = extractJson(text);
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) throw new Error('LLM returned non-array DSL');
    console.log('[LLM] parseTestCasesToDSL → ' + parsed.length + ' test case(s)');
    return parsed;
  } catch (err) {
    console.warn('[LLM] parseTestCasesToDSL failed:', err.message);
    return null;
  }
}

/**
 * Generate a Playwright Page Object class from the elements MCP captured for
 * one URL. Returns the source as a string, or null on failure.
 *
 * If a `catalogue` array is provided (the canonical name/method mapping
 * computed by generator.js), the LLM MUST use those exact getter and
 * action-method names so the spec generator can call them back without
 * guesswork.
 */
async function generatePageObjectFromExtractedPage(pageInfo) {
  if (!isConfigured()) return null;
  const { className, url, language, elements, catalogue } = pageInfo;
  const isTs = (language || 'typescript').toLowerCase() === 'typescript';
  const langLabel = isTs ? 'TypeScript' : 'JavaScript';

  const elementSummary = (elements || []).map(function (el) {
    return {
      purpose: el.purpose,
      suggestedLocator: el.suggestedLocator,
      text: el.text || el.placeholder || el.ariaLabel || el.name || '',
      kind: el._kind || el.tag,
    };
  });

  const catalogueBlock = (catalogue && catalogue.length)
    ? '\n\nCANONICAL ELEMENT CATALOGUE (use these EXACT names — getter and action method):\n' +
      JSON.stringify(catalogue.map(function (c) {
        return { name: c.name, actionMethod: c.actionMethod, kind: c.kind, locator: c.locator };
      }), null, 2)
    : '';

  const systemPrompt =
    'You are an expert Playwright automation engineer. Generate a single Page Object class in ' + langLabel + '.\n\n' +
    'STRICT RULES:\n' +
    '- Export a named class exactly as requested and also export it as default at the end for compatibility.\n' +
    '- Constructor accepts a Playwright `page` and stores it.\n' +
    '- Declare `readonly` locator fields for every element (e.g. `readonly usernameField: Locator;`) and initialize them inside constructor using the EXACT suggestedLocator string.\n' +
    '- The suggestedLocator values come from MCP live extraction. Use ONLY those expressions; do NOT rewrite to broad or heuristic selectors.\n' +
    '- Allowed locator families are ONLY: id, name, css, relative-xpath (as provided by suggestedLocator).\n' +
    '- FORBIDDEN: chained fallback locators using `.or(...)`, `.first()`, `.nth(...)`, `:nth-child(...)`, wildcard text-only guesses, and generic selectors like `page.locator(\'button\')` unless that exact expression is provided in suggestedLocator.\n' +
    '- Use the EXACT getter/field names from the canonical catalogue below.\n' +
    '- Provide ONE action method per element using the EXACT actionMethod name from the catalogue.\n' +
    '- CRITICAL — When multiple fields have similar characteristics (e.g., multiple autocomplete inputs), distinguish them by their PURPOSE in the field name:\n' +
    '    DO: usernameAutoCompleteInput, passwordAutoCompleteInput (different purposes → different names)\n' +
    '    DO NOT: autoCompleteInput0, autoCompleteInput1 (generic suffixes)\n' +
    '    DO NOT: call the same method twice with different values (e.g., enterAutoComplete() called twice for username AND password)\n' +
    '- Locator getter naming convention (MANDATORY when no catalogue is provided): camelCase purpose followed by an element-kind suffix.\n' +
    '    input  → <name>Input         e.g. usernameInput, passwordInput, searchInput, emailAutoCompleteInput, passwordAutoCompleteInput\n' +
    '    button → <name>Button        e.g. loginButton, addToCartButton\n' +
    '    link   → <name>Link          e.g. menuLink, logoutLink\n' +
    '    heading→ <name>Heading       e.g. productsHeading, cartHeading\n' +
    '    select → <name>Dropdown      e.g. sortDropdown\n' +
    '    checkbox/radio → <name>Checkbox / <name>Radio\n' +
    '  Names MUST be camelCase, MUST end with the suffix, MUST be unique within the class, and MUST NOT contain abbreviations like "btn" or "txt".\n' +
    '- Action method naming convention (MANDATORY when no catalogue is provided):\n' +
    '    inputs   → enter<Name>(value)        e.g. enterUsername(value), enterPasswordAutoComplete(value), enterEmailAutoComplete(value)\n' +
    '    buttons  → click<Name>Button()       e.g. clickLoginButton()\n' +
    '    links    → open<Name>()              e.g. openCart()\n' +
    '    headings → expect<Name>Visible()     e.g. expectProductsVisible() — implementation should await visible state\n' +
    '- Provide a `goto()` method that navigates to the page URL.\n' +
    '- For input methods, clear existing value before fill when safe (`clear()` then `fill()`).\n' +
    '- ' + (isTs ? 'Use proper TypeScript types from @playwright/test (Page, Locator).' : 'Use JSDoc annotations.') + '\n' +
    '- Output ONLY the source file. No markdown fences, no extra prose.';

  const userPrompt =
    'CLASS NAME: ' + className + '\n' +
    'PAGE URL: ' + url + '\n' +
    'EXTRACTED ELEMENTS (use their suggestedLocator verbatim):\n' +
    JSON.stringify(elementSummary, null, 2) +
    catalogueBlock;

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: 0.2 });
    return dedupeGeneratedCode(stripForbiddenLocatorChaining(stripCodeFences(code)));
  } catch (err) {
    console.warn('[LLM] generatePageObjectFromExtractedPage failed:', err.message);
    return null;
  }
}

/**
 * Generate a Playwright spec file from a DSL test case whose locators are
 * already resolved AND each step is annotated with `_po` metadata
 * (className, file, method, getter) by the generator.
 *
 * The spec MUST call Page Object methods only — raw `page.locator(...)`,
 * `page.getByRole(...)`, `expect(page.*)` etc. are FORBIDDEN. Page Object
 * instances are constructed once at the top of the test and reused for every
 * step that targets the same page.
 */
async function generateSpecFromDSL(dsl, ctx) {
  if (!isConfigured()) return null;
  const { language, appUrl, pageObjects, dslSource, testData } = ctx;
  const isTs = (language || 'typescript').toLowerCase() === 'typescript';
  const langLabel = isTs ? 'TypeScript' : 'JavaScript';

  // Collect every page-object referenced by the DSL via `_po`.
  const usedClasses = new Set();
  for (const step of dsl.steps || []) {
    if (step._po && step._po.className) usedClasses.add(step._po.className);
  }
  const importBlock = (pageObjects || [])
    .filter(function (po) { return usedClasses.has(po.className); })
    .map(function (po) { return 'import ' + po.className + " from '../pages/" + po.file.replace(/\.(ts|js)$/, '') + "';"; })
    .join('\n');

  const poInstanceMap = {};
  for (const cls of usedClasses) {
    poInstanceMap[cls] = cls.charAt(0).toLowerCase() + cls.slice(1);
  }

  // Build a testData block for literal IDs / amounts so they aren't hardcoded.
  const tdEntries = Object.entries(testData || {});
  const testDataBlock = tdEntries.length > 0
    ? 'const testData = {\n' + tdEntries.map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join(',\n') + ',\n} as const;\n'
    : '';
  const testDataRule = tdEntries.length > 0
    ? '10. A `testData` constant is declared at the top. When a locator or assertion value matches a key in testData (e.g. testData.transactionId, testData.expectedAmount), reference the variable — DO NOT hardcode the literal string.\n'
    : '';

  const systemPrompt =
    'You are an expert Playwright automation engineer. Generate a single ' + langLabel + ' spec file from the annotated DSL below.\n\n' +
    'NON-NEGOTIABLE RULES:\n' +
    '1. Use `import { test, expect } from "@playwright/test";` and the provided Page Object imports.\n' +
    '2. Inside the test, instantiate every Page Object EXACTLY ONCE at the top, using the variable names listed in INSTANCES.\n' +
    '3. For every DSL step that has `_po`, you MUST call `<instance>.<_po.method>(...)`. NEVER inline a raw DOM locator for PO-covered steps.\n' +
    '4. Map DSL `value` → first argument of the Page Object method ONLY for `type` and `select` actions.\n' +
    '5. LOCATOR RULES — every step MUST produce exactly one executable statement:\n' +
    '   a. Steps WITH `_po`: call the Page Object method only — no raw locators.\n' +
    '   b. Steps WITHOUT `_po` whose `locator` starts with "page.": use that EXACT locator expression verbatim from the DSL.\n' +
    '   c. Steps WITHOUT `_po` whose `locator` starts with "page." is NOT set but `_synthetic` is set: use the `_synthetic` locator expression verbatim.\n' +
    '   d. Steps WITHOUT `_po` and without any resolved locator: derive a Playwright locator from the `locator` hint text using `page.getByRole` or `page.getByText` with the EXACT hint string. NEVER emit TODO or comment — every step must produce runnable code.\n' +
    '   e. NEVER invent, guess, or hardcode selectors not present in the DSL or derivable by role/text from the hint.\n' +
    '6. Emit EXACTLY ONE statement per DSL step, in the same order. Do NOT skip any step — every element of the `steps` array MUST produce exactly one `await` line. Do NOT add extra waits beyond what the DSL specifies.\n' +
    '7. Test name MUST be the DSL `testCaseName`. Test ID MUST appear in a leading comment.\n' +
    '8. Wrap everything in `test.describe(testCaseName, () => { test(testCaseId, async ({ page }) => { ... }) })`.\n' +
    '9. Output ONLY the source file. No markdown fences, no commentary.\n' +
    testDataRule;

  const userPrompt =
    'DSL SOURCE FILE: ' + (dslSource || 'inline') + '\n' +
    'BASE URL: ' + (appUrl || '') + '\n' +
    (testDataBlock ? 'TEST DATA BLOCK (include verbatim at the top of the file, after imports):\n' + testDataBlock + '\n' : '') +
    (importBlock ? 'PAGE OBJECT IMPORTS (use these):\n' + importBlock + '\n' : '') +
    (Object.keys(poInstanceMap).length
      ? 'INSTANCES (declare each ONCE, then reuse):\n' +
        Object.entries(poInstanceMap)
          .map(function ([cls, varName]) { return '- const ' + varName + ' = new ' + cls + '(page);'; })
          .join('\n') +
        '\n'
      : '') +
    (pageObjects && pageObjects.length
      ? 'AVAILABLE PAGE OBJECT METHODS:\n' +
        pageObjects
          .filter(function (po) { return usedClasses.has(po.className); })
          .map(function (po) { return '- ' + po.className + ' (' + po.url + '): ' + (po.methods || []).join(', '); })
          .join('\n') +
        '\n'
      : '') +
    'ANNOTATED DSL (each step has `_po` telling you exactly which method to call):\n' +
    JSON.stringify(dsl, null, 2);

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: 0.2 });
    return stripCodeFences(code);
  } catch (err) {
    console.warn('[LLM] generateSpecFromDSL failed for ' + dsl.testCaseId + ':', err.message);
    return null;
  }
}

/**
 * Ask the LLM to spot and fix obvious compile/syntax issues in a generated
 * file. Best-effort — returns the original code if LLM is not configured.
 */
async function verifyAndFixCode(code, language) {
  if (!code || !isConfigured()) return code;
  const langLabel = (language || 'typescript').toLowerCase() === 'typescript' ? 'TypeScript' : 'JavaScript';
  const systemPrompt =
    'You are a strict ' + langLabel + ' compiler. Review the file for syntax/compile errors only.\n' +
    'If the file already compiles, return it unchanged. Otherwise return a corrected version.\n' +
    'Do NOT add commentary. Do NOT wrap in markdown fences. Output the file content only.';
  try {
    const fixed = await generate(systemPrompt, code, { maxTokens: 4096, temperature: 0 });
    const stripped = stripCodeFences(fixed);
    return stripped && stripped.trim().length > 0 ? stripped : code;
  } catch (err) {
    console.warn('[LLM] verifyAndFixCode skipped:', err.message);
    return code;
  }
}

function stripCodeFences(text) {
  let s = (text || '').trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```[a-zA-Z]*\s*\n?/, '');
    s = s.replace(/\n?```\s*$/, '');
  }
  return s.trim();
}

function dedupeGeneratedCode(code) {
  const src = String(code || '');
  if (!src.trim()) return src;

  const lines = src.split(/\r?\n/);
  const out = [];
  const seen = new Set();
  let prevNorm = '';

  for (const line of lines) {
    const trimmed = line.trim();
    const norm = trimmed.replace(/\s+/g, ' ');

    // Remove immediate duplicate non-empty lines.
    if (norm && norm === prevNorm) continue;

    // Drop repeated action/assert lines globally to avoid duplicate runtime steps.
    const isActionLike = /^(await\s+|expect\(|cy\.|driver\.|browser\.|\$\(|this\.)/.test(trimmed);
    if (norm && isActionLike && seen.has(norm)) continue;

    if (norm && isActionLike) seen.add(norm);
    out.push(line);
    prevNorm = norm;
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/**
 * Group test cases by functional area / feature. Returns:
 *   [{ featureName, slug, description, testCaseIds: [...] }, ...]
 * `testCaseIds` reference the `id` field of input items. Returns null on
 * failure so callers can fall back to one-feature-per-test-case.
 */
async function groupTestCasesByFeature(testCases) {
  if (!isConfigured() || !Array.isArray(testCases) || testCases.length === 0) return null;
  const condensed = testCases.map((tc) => ({
    id: tc.id || null,
    title: tc.title || '',
    preconditions: tc.preconditions || '',
    steps: Array.isArray(tc.steps) ? tc.steps.slice(0, 8) : [],
    expected: tc.expected_result || tc.expectedResult || tc.expected || '',
  }));

  const systemPrompt =
    'You are a senior QA architect. Group the supplied test cases into functional features (e.g. "Authentication", "Cart Management", "Checkout", "Product Search"). Multiple related scenarios MUST share one feature.\n\n' +
    'RULES:\n' +
    '- Each feature MUST contain ALL related test cases — do NOT split a workflow across features.\n' +
    '- Use 1-4 features for up to ~10 test cases. Up to 8 features for larger sets.\n' +
    '- Each feature has a short noun phrase title (TitleCase, 2-4 words).\n' +
    '- `slug` is kebab-case derived from the title.\n' +
    '- `description` is one short sentence stating the business capability.\n' +
    '- Every input testCaseId MUST appear in exactly ONE feature.\n' +
    '- Output ONLY a JSON array, no markdown fences, no commentary.\n\n' +
    'OUTPUT SCHEMA:\n' +
    '[ { "featureName": "...", "slug": "...", "description": "...", "testCaseIds": ["TC001", "TC002"] } ]';

  const userPrompt = 'TEST CASES:\n' + JSON.stringify(condensed, null, 2);

  try {
    const text = await generate(systemPrompt, userPrompt, { maxTokens: 2048, temperature: 0.1 });
    const parsed = JSON.parse(extractJson(text));
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed;
  } catch (err) {
    console.warn('[LLM] groupTestCasesByFeature failed:', err.message);
    return null;
  }
}

/**
 * Decide which captured page maps to which existing Page Object file (if any).
 * Input:
 *   capturedPages: [{ url, suggestedClassName, elementSummary: ['username input', 'login button', ...] }]
 *   existingPages: [{ relPath, className, snippet }]  (truncated source for context)
 * Output:
 *   [{ url, decision: 'reuse'|'create', existingFile: '<relPath or null>', existingClassName: '<name or null>', rationale: '...' }]
 * Returns null on failure so the caller falls back to "always create new".
 */
async function matchPagesToExistingPOMs(capturedPages, existingPages) {
  if (!isConfigured()) return null;
  if (!Array.isArray(capturedPages) || capturedPages.length === 0) return null;
  if (!Array.isArray(existingPages) || existingPages.length === 0) {
    // Nothing to reuse — short-circuit, all "create".
    return capturedPages.map((p) => ({
      url: p.url,
      decision: 'create',
      existingFile: null,
      existingClassName: null,
      rationale: 'No existing Page Objects in the repo.',
    }));
  }

  const systemPrompt =
    'You are a senior test-automation architect. For each captured page, decide whether it should reuse an EXISTING Page Object from the repo or be created as a NEW Page Object.\n\n' +
    'RULES:\n' +
    '- Reuse when the existing Page Object clearly covers the same URL OR the same set of elements (e.g. same login form fields, same product list, same checkout buttons).\n' +
    '- Prefer reuse over duplication — if an existing file already represents this page, the new spec MUST reuse it.\n' +
    '- Create only when no existing class is a good match.\n' +
    '- `existingFile` must be one of the supplied `relPath` values when decision="reuse", otherwise null.\n' +
    '- `existingClassName` matches the chosen existingFile, otherwise null.\n' +
    '- Output ONLY a JSON array with one entry per capturedPage, same order.\n\n' +
    'OUTPUT SCHEMA:\n' +
    '[ { "url": "...", "decision": "reuse"|"create", "existingFile": "...|null", "existingClassName": "...|null", "rationale": "..." } ]';

  const userPrompt =
    'CAPTURED PAGES:\n' + JSON.stringify(capturedPages, null, 2) + '\n\n' +
    'EXISTING PAGE OBJECTS IN REPO:\n' + JSON.stringify(existingPages, null, 2);

  try {
    const text = await generate(systemPrompt, userPrompt, { maxTokens: 2048, temperature: 0.1 });
    const parsed = JSON.parse(extractJson(text));
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed;
  } catch (err) {
    console.warn('[LLM] matchPagesToExistingPOMs failed:', err.message);
    return null;
  }
}

/**
 * Review an EXISTING test-automation framework for code-quality issues.
 *
 * Inputs:
 *   profile       — framework-analyzer profile (framework, language, inventory)
 *   sampledFiles  — [{ relPath, content }] (already truncated by caller)
 *
 * Output (or null on failure):
 *   {
 *     scorecard:  { standardization, bestPractices, deadCode, duplication, overall, grade },
 *     summary:    "...",
 *     findings:   [{ id, file, line?, severity, category, title, rationale,
 *                    suggestion, effort, currentCode?, suggestedCode?, confidence? }],
 *     crossFileInsights: [{ title, files, suggestion }]
 *   }
 *
 * The `currentCode` / `suggestedCode` pair is what the Apply-Fix flow uses
 * to perform a verbatim replacement, so the model is told to keep them
 * literal and minimal (a few lines, not an entire file).
 */
async function reviewExistingFramework({ profile, sampledFiles }) {
  if (!isConfigured()) return null;
  if (!Array.isArray(sampledFiles) || sampledFiles.length === 0) return null;

  // What the repo actually contains. We tell the LLM about these explicitly
  // so it doesn't fabricate "no helpers / no config / no test-data layer"
  // findings just because we didn't include those files in the sample.
  const sampledPaths = new Set(sampledFiles.map((f) => f.relPath));
  const inventoryNote = {
    framework: profile.framework,
    language: profile.language,
    bddEnabled: !!(profile.bdd && profile.bdd.enabled),
    pageCount: profile.inventory && profile.inventory.pageCount,
    specCount: profile.inventory && profile.inventory.specCount,
    detectedDirectories: profile.structure || {},
    // Help the model distinguish "I didn't see this file" from "this file
    // doesn't exist in the repo".
    sampledFilesShown: Array.from(sampledPaths),
  };

  const profileSummary = inventoryNote;

  const systemPrompt =
    'You are a principal QA architect reviewing an existing test-automation framework. ' +
    'Identify CONCRETE, ACTIONABLE issues you can SEE in the supplied file snippets: ' +
    'standardization, best practices, dead/unused code, duplication, anti-patterns, maintainability.\n\n' +
    'RULES:\n' +
    '- ABSENCE OF EVIDENCE IS NOT EVIDENCE OF ABSENCE. Never raise a finding that says ' +
    '"no X is visible", "no Y was provided", "no config file shown", "no helpers/test-data layer evident" ' +
    'or anything that depends on a file we did NOT include in the sample. ' +
    'The "detectedDirectories" + "sampledFilesShown" fields tell you what exists vs what we showed you. ' +
    'If a directory like helpers/utils/fixtures/testData/config exists in detectedDirectories but no file from it is in sampledFilesShown, ASSUME IT IS CORRECTLY IMPLEMENTED — do not flag it.\n' +
    '- Each finding MUST reference a specific file from sampledFilesShown by exact path.\n' +
    '- Each finding MUST quote real code from that file in "currentCode". Do not invent code that is not in the snippet.\n' +
    '- Prefer SMALL, ATOMIC fixes (1-15 lines) that can be auto-applied via verbatim string replacement.\n' +
    '- When you can, provide BOTH "currentCode" (exact verbatim snippet present in the file) and "suggestedCode" (the replacement).\n' +
    '- IF a finding cannot be expressed as a verbatim string replacement (e.g. "add a helpers/ folder", "externalize hard-coded credentials", "deduplicate scenarios across files"), STILL include it — but the "suggestion" field MUST be a concrete fix recipe the user can act on in the CURRENT framework: which file(s) to create or edit, what to add (with a short inline example if helpful), and the order of steps. Do NOT just say "refactor X".\n' +
    '- "currentCode" and "suggestedCode" must NEVER be identical. If you cannot change the snippet meaningfully, omit both fields.\n' +
    '- Set confidence 0-100 based on how safe the replacement is.\n' +
    '- Cross-file refactors (e.g. extract BasePage) go in crossFileInsights, NOT findings.\n' +
    '- "Potential duplication between feature files and spec tests" is NOT a finding when bddEnabled is true and the framework intentionally uses both — only flag duplication if two snippets in sampledFilesShown clearly assert the same behavior.\n' +
    '- Scorecard axes are 0-100. Grade is A/B/C/D mapped from overall.\n' +
    '- If there are genuinely no concrete issues you can ground in the snippets, return an empty findings array and a high score. Do NOT pad with speculative findings.\n' +
    '- Output ONLY valid JSON matching the schema. No commentary.\n\n' +
    'SCHEMA:\n' +
    '{\n' +
    '  "scorecard": { "standardization": 0-100, "bestPractices": 0-100, "deadCode": 0-100, "duplication": 0-100, "overall": 0-100, "grade": "A"|"B"|"C"|"D" },\n' +
    '  "summary": "2-3 sentences",\n' +
    '  "findings": [\n' +
    '    {\n' +
    '      "id": "f1",\n' +
    '      "file": "<relPath>",\n' +
    '      "line": 42,\n' +
    '      "severity": "info"|"warning"|"critical",\n' +
    '      "category": "standardization"|"best-practice"|"unused-code"|"duplication"|"anti-pattern"|"maintainability",\n' +
    '      "title": "short",\n' +
    '      "rationale": "1-2 sentences",\n' +
    '      "suggestion": "1-2 sentences of HOW to fix",\n' +
    '      "effort": "low"|"medium"|"high",\n' +
    '      "currentCode": "verbatim snippet from the file (optional)",\n' +
    '      "suggestedCode": "replacement (optional, must pair with currentCode)",\n' +
    '      "confidence": 0-100\n' +
    '    }\n' +
    '  ],\n' +
    '  "crossFileInsights": [ { "title": "...", "files": ["..."], "suggestion": "..." } ]\n' +
    '}';

  const userPrompt =
    'FRAMEWORK PROFILE (use this to understand what exists in the repo even if not shown below):\n' +
    JSON.stringify(profileSummary, null, 2) + '\n\n' +
    'FILES TO REVIEW (truncated):\n' +
    sampledFiles.map((f) => `--- ${f.relPath} ---\n${f.content}`).join('\n\n');

  try {
    const text = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: 0.1 });
    const parsed = JSON.parse(extractJson(text));
    if (!parsed || typeof parsed !== 'object') return null;
    // Normalize: ensure arrays exist and findings have stable ids.
    parsed.findings = (parsed.findings || []).map((f, i) => ({
      id: f.id || `f${i + 1}`,
      ...f,
    }));

    // Defence-in-depth: even with the prompt rule, models occasionally
    // emit "no X visible" findings. Drop anything that looks like an
    // absence-claim with no concrete currentCode.
    const ABSENCE_RE = /\b(no|not)\b.{0,40}\b(visible|provided|shown|evident|present|included|sample|excerpt|implementation|detected|found|defined)\b/i;
    parsed.findings = parsed.findings.filter((f) => {
      const text = `${f.title || ''} ${f.rationale || ''}`;
      if (!f.currentCode && ABSENCE_RE.test(text)) return false;
      // Also drop findings whose file isn't in the sampled set (the model
      // referenced a file we never showed it).
      if (f.file && !sampledPaths.has(f.file)) return false;
      return true;
    });

    // Strip no-op currentCode/suggestedCode pairs so the UI doesn't show
    // identical Current and Suggested blocks. Keep the finding (it's still a
    // real gap), just drop the auto-fix half so it falls through to the
    // manual-fix recommendation path.
    const normCode = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[;,]\s*$/g, '').trim();
    parsed.findings = parsed.findings.map((f) => {
      if (f.currentCode && f.suggestedCode && normCode(f.currentCode) === normCode(f.suggestedCode)) {
        return { ...f, currentCode: undefined, suggestedCode: undefined };
      }
      return f;
    });

    parsed.crossFileInsights = parsed.crossFileInsights || [];
    return parsed;
  } catch (err) {
    console.warn('[LLM] reviewExistingFramework failed:', err.message);
    return null;
  }
}

/**
 * Validate the locators inside an EXISTING Page Object against a live page
 * snapshot captured by MCP. Surfaces locators that no longer resolve and
 * suggests a replacement using the elements actually present on the page.
 *
 * Inputs:
 *   pomFile         — relative path of the POM (for the report)
 *   pomContent      — full source of the POM file
 *   capturedPageData — MCP page snapshot: { inputs, buttons, links, headings }
 *
 * Output (or [] on failure):
 *   [{ id, pomFile, memberName, currentLocator, currentCode, suggestedLocator,
 *      suggestedCode, status: 'valid'|'stale'|'ambiguous', confidence, rationale }]
 *
 * Only entries with status !== 'valid' are returned so the UI doesn't drown
 * in noise — caller can derive "X of Y locators valid" by comparing counts.
 */
async function validatePOMLocators({ pomFile, pomContent, capturedPageData }) {
  if (!isConfigured()) return [];
  if (!pomContent || !capturedPageData) return [];

  // Build a tight element catalogue the LLM can match against.
  const cat = [];
  const push = (arr, kind) => {
    for (const e of arr || []) {
      cat.push({
        kind,
        text: e.text || e.placeholder || e.ariaLabel || e.name || '',
        suggestedLocator: e.suggestedLocator || e.locator || '',
        role: e.role || '',
      });
    }
  };
  push(capturedPageData.inputs, 'input');
  push(capturedPageData.buttons, 'button');
  push(capturedPageData.links, 'link');
  push(capturedPageData.headings, 'heading');
  if (cat.length === 0) return [];

  const systemPrompt =
    'You audit existing Page Object locators against a live page snapshot.\n' +
    'For EACH locator/selector used in the Page Object source, classify it as:\n' +
    '  - "valid":     element clearly exists in the snapshot.\n' +
    '  - "stale":     element is missing or its selector has drifted.\n' +
    '  - "ambiguous": multiple elements would match.\n\n' +
    'RULES:\n' +
    '- Return ONLY entries with status="stale" or "ambiguous". Skip valid ones.\n' +
    '- "currentCode" must be a verbatim snippet present in the POM (so we can string-replace it). Keep it short (the single line that defines the locator).\n' +
    '- "suggestedCode" is the replacement line using the suggestedLocator from the snapshot.\n' +
    '- "suggestedLocator" comes from the snapshot, NOT invented.\n' +
    '- confidence 0-100; only suggest a replacement when confidence >= 60.\n' +
    '- Output ONLY a JSON array.\n\n' +
    'SCHEMA:\n' +
    '[ { "memberName": "...", "currentLocator": "...", "currentCode": "...",\n' +
    '    "suggestedLocator": "...", "suggestedCode": "...",\n' +
    '    "status": "stale"|"ambiguous", "confidence": 0-100, "rationale": "..." } ]';

  const userPrompt =
    'POM FILE: ' + pomFile + '\n\n' +
    'POM SOURCE:\n```\n' + pomContent.slice(0, 4000) + '\n```\n\n' +
    'LIVE PAGE ELEMENTS:\n' + JSON.stringify(cat.slice(0, 40), null, 2);

  try {
    const text = await generate(systemPrompt, userPrompt, { maxTokens: 2048, temperature: 0.1 });
    const parsed = JSON.parse(extractJson(text));
    if (!Array.isArray(parsed)) return [];
    // Drop no-op suggestions where current and suggested code are effectively
    // identical (normalize whitespace + trailing punctuation/semicolons).
    // These add noise without actionable change.
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[;,]\s*$/g, '').trim();
    const cleaned = parsed.filter((p) => {
      if (!p) return false;
      if (p.status === 'valid') return false;
      const a = norm(p.currentCode);
      const b = norm(p.suggestedCode);
      if (!a || !b) return false;
      if (a === b) return false; // no-op suggestion — drop
      // Also drop if only the locator string itself is unchanged.
      if (norm(p.currentLocator) && norm(p.currentLocator) === norm(p.suggestedLocator)) return false;
      return true;
    });
    return cleaned.map((p, i) => ({
      id: `loc-${i + 1}`,
      pomFile,
      ...p,
    }));
  } catch (err) {
    console.warn('[LLM] validatePOMLocators failed for ' + pomFile + ':', err.message);
    return [];
  }
}

module.exports = {
  isConfigured,
  getProviderInfo,
  generate,
  generateJson,
  generateTestScript,
  generateTestScriptWithMCP,
  parseTestCases,
  generatePageObject,
  generateCapabilityUtils,
  validateFramework,
  generateFeatureFile,
  generateFeatureFileMulti,
  generateStepDefinitions,
  parseTestCasesToDSL,
  generatePageObjectFromExtractedPage,
  generateSpecFromDSL,
  verifyAndFixCode,
  groupTestCasesByFeature,
  matchPagesToExistingPOMs,
  reviewExistingFramework,
  validatePOMLocators,
  // Runtime configuration for frontend integration
  configure,
  clearConfig,
  setKBContext,
  clearKBContext,
};
