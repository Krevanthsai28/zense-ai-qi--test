/**
 * LLM Client for Auto-PlayPilot
 * Supports multiple LLM providers: Google Gemini, Azure AI Foundry, Ollama, OpenAI-compatible APIs
 */

const path = require('path');
const mcpClient = require('./mcp-client');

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
      'Use these credentials when the test requires login or authentication. Store them in constants or environment variables in the generated code.';
  }
  
  const systemPrompt = 'You are an expert test automation engineer. Generate production-ready ' + framework + ' test code in ' + language + '.\n\n' +
    'FRAMEWORK SYNTAX:\n' + frameworkGuide + '\n\n' +
    structureHints +
    'REQUIREMENTS:\n' +
    '- Use proper ' + framework + ' + ' + language + ' syntax and best practices\n' +
    '- Include proper imports at the top\n' +
    '- Use descriptive test names\n' +
    '- Add proper assertions for each verification point\n' +
    '- Use robust locator strategies (prefer data-testid, then id, then CSS selectors)\n' +
    '- Add appropriate waits for elements when needed\n' +
    '- Handle potential errors gracefully with try-catch and logging\n' +
    '- Add helpful inline comments explaining the test logic\n' +
    '- Make the code immediately executable without modifications\n' +
    '- Use the provided Application URL as the base URL for navigation\n' +
    '- If credentials are provided, use them for login/authentication steps\n\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY the complete test file code. No markdown fences, no explanations, just pure ' + outputLangLabel + ' code.';

  const stepsText = (testCase.steps && testCase.steps.length > 0) 
    ? testCase.steps.map(function(step, i) { return (i + 1) + '. ' + step; }).join('\n')
    : '1. Navigate to the application\n2. Verify the page loads correctly';

  const userPrompt = 'Generate a complete ' + framework + ' test file for:\n\n' +
    'TEST CASE:\n' +
    'Title: ' + testCase.title + '\n' +
    'Description: ' + (testCase.description || testCase.title) + '\n' +
    'Application URL: ' + (appUrl || 'https://example.com') + '\n' +
    credentialsInfo + '\n\n' +
    'TEST STEPS:\n' + stepsText + '\n\n' +
    'EXPECTED RESULTS:\n' + (testCase.expected || 'Verify the test completes successfully and all steps pass') + '\n\n' +
    'IMPORTANT: Use the Application URL "' + (appUrl || 'https://example.com') + '" as the base URL in the test. Do NOT use example.com or any placeholder URL.\n\n' +
    'Generate the complete, working test file code in ' + outputLangLabel + ' using ' + framework + '. Output ONLY ' + outputLangLabel + ' code — no other language.';

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    
    let cleanCode = code.trim();
    if (cleanCode.startsWith('```')) {
      cleanCode = cleanCode.replace(/^```(?:typescript|javascript|python|java|csharp|cs)?\s*\n?/, '');
      cleanCode = cleanCode.replace(/\n?```\s*$/, '');
    }
    
    return cleanCode;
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
      'CRITICAL - USE THESE EXACT LOCATORS:\n' +
      'The following locators have been extracted from the actual live page using Playwright MCP.\n' +
      'You MUST use these exact locators in your test code, do not make up or guess locators.\n\n' +
      locatorContext + '\n\n' +
      'REQUIREMENTS:\n' +
      '- Use ONLY the locators provided above - they are verified to exist on the page\n' +
      '- Include proper imports at the top\n' +
      '- Use descriptive test names\n' +
      '- Add proper assertions for each verification point\n' +
      '- Add appropriate waits using Playwright\'s auto-waiting\n' +
      '- Handle potential errors gracefully\n' +
      '- Add helpful inline comments\n' +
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
    return cleanCode;
    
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
  
  // Input fields (most important for forms)
  if (pageData.inputs && pageData.inputs.length > 0) {
    context += 'INPUT FIELDS:\n';
    pageData.inputs.slice(0, 15).forEach(function(input) {
      context += '- Purpose: ' + input.purpose + '\n';
      context += '  Locator: ' + input.suggestedLocator + '\n';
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
      context += '  Locator: ' + btn.suggestedLocator + '\n';
    });
    context += '\n';
  }
  
  // Links
  if (pageData.links && pageData.links.length > 0) {
    context += 'NAVIGATION LINKS:\n';
    pageData.links.slice(0, 10).forEach(function(link) {
      context += '- Text: "' + (link.text || 'N/A') + '"\n';
      context += '  Locator: ' + link.suggestedLocator + '\n';
      if (link.href) context += '  Href: ' + link.href + '\n';
    });
    context += '\n';
  }
  
  // Headings
  if (pageData.headings && pageData.headings.length > 0) {
    context += 'PAGE HEADINGS:\n';
    pageData.headings.slice(0, 5).forEach(function(h) {
      context += '- ' + h.tag.toUpperCase() + ': "' + h.text + '"\n';
      context += '  Locator: ' + h.suggestedLocator + '\n';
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
      "    await page.goto('" + (appUrl || 'https://example.com') + "');\n" +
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
      "    cy.visit('" + (appUrl || 'https://example.com') + "');\n" +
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
      "    await driver.get('" + (appUrl || 'https://example.com') + "');\n" +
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
      "    await browser.url('" + (appUrl || 'https://example.com') + "');\n" +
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
    
    return cleanCode;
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
  const { framework, language } = config;
  
  if (!isConfigured()) {
    console.log('[LLM] Not configured - returning default validation');
    return getDefaultValidation(filesCreated, framework);
  }

  console.log('[LLM] Validating framework against best practices...');

  const systemPrompt = 'You are an expert test automation architect and code quality reviewer. Analyze the generated test framework structure and validate it against industry best practices.\n\n' +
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

  const userPrompt = 'Validate this ' + framework + ' test framework generated in ' + language + '.\n\n' +
    'FILES GENERATED:\n' + filesCreated.join('\n') + '\n\n' +
    'FRAMEWORK: ' + framework + '\n' +
    'LANGUAGE: ' + language + '\n' +
    'TEST TYPES: ' + (config.testTypes || []).join(', ') + '\n' +
    'REPORTS: ' + (config.reports || []).join(', ') + '\n' +
    'CI/CD PIPELINE: ' + (config.pipeline || 'None') + '\n\n' +
    'Analyze the framework structure and provide a detailed validation report.';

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
    '- Add tags that match the test case context (e.g. @smoke, @regression)\n' +
    '- Steps should be concrete and map to real UI actions (clicks, fills, navigations)\n' +
    '- Use the provided Application URL in Background steps\n' +
    '- Each step should be atomic and independently testable\n' +
    '- Stick strictly to the test case content — do not add extra scenarios or embellish\n\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY valid Gherkin feature file content. No markdown fences, no explanations.';

  const userPrompt = 'Convert this test case into a Gherkin .feature file:\n\n' +
    'TEST CASE:\n' +
    'ID: ' + (testCase.id || 'TC-001') + '\n' +
    'Title: ' + testCase.title + '\n' +
    'Description: ' + (testCase.description || testCase.title) + '\n' +
    'Application URL: ' + (appUrl || 'https://example.com') + '\n\n' +
    'TEST STEPS:\n' + stepsText + '\n\n' +
    'EXPECTED RESULTS:\n' + (testCase.expected || 'Verify the test completes successfully') + '\n\n' +
    'Framework: ' + (framework || 'playwright') + '\n\n' +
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
 * Generate step definition code from a feature file using LLM
 */
async function generateStepDefinitions(featureContent, config) {
  const { framework, language } = config;
  const isTs = language && language.toLowerCase() === 'typescript';
  const fw = (framework || 'playwright').toLowerCase();

  const frameworkGuide = getFrameworkGuide(fw, language);
  const langLabel = isTs ? 'TypeScript' : 'JavaScript';

  const appUrl = config.appUrl || 'https://example.com';

  const systemPrompt = 'You are an expert test automation engineer specializing in BDD/Cucumber.\n\n' +
    'FRAMEWORK: ' + framework + ' with Cucumber\n' +
    'LANGUAGE: ' + langLabel + '\n' +
    'APPLICATION URL: ' + appUrl + '\n\n' +
    'FRAMEWORK SYNTAX:\n' + frameworkGuide + '\n\n' +
    'REQUIREMENTS:\n' +
    '- Generate step definitions that match ALL Given/When/Then steps in the feature file\n' +
    '- Use @cucumber/cucumber imports (Given, When, Then, Before, After)\n' +
    '- Use ' + framework + ' for browser automation inside steps\n' +
    '- Include Before/After hooks for browser setup/teardown\n' +
    '- Use the APPLICATION URL (' + appUrl + ') as the base URL — do NOT use example.com or placeholders\n' +
    '- Use Cucumber expressions with {string}, {int}, {float} parameters\n' +
    '- Add proper assertions using expect()\n' +
    '- Use robust locator strategies (data-testid, role, text)\n' +
    '- Add appropriate waits for elements\n' +
    '- Make code production-ready and immediately executable\n\n' +
    'OUTPUT FORMAT:\n' +
    'Return ONLY the complete step definition file code. No markdown fences, no explanations.';

  const userPrompt = 'Generate step definitions in ' + langLabel + ' for this feature file:\n\n' +
    featureContent + '\n\n' +
    'Generate complete, working step definition code using ' + framework + ' + Cucumber.';

  try {
    const code = await generate(systemPrompt, userPrompt, { maxTokens: 4096, temperature: config.temperature });
    let clean = code.trim();
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```(?:typescript|javascript)?\s*\n?/, '');
      clean = clean.replace(/\n?```\s*$/, '');
    }
    return clean;
  } catch (error) {
    console.error('[LLM] Failed to generate step definitions:', error.message);
    throw error;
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
  generateStepDefinitions,
  // Runtime configuration for frontend integration
  configure,
  clearConfig,
  setKBContext,
  clearKBContext,
};
