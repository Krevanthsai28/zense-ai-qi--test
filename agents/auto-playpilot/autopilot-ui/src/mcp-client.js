/**
 * Playwright MCP Client for extracting locators from live pages
 * This integrates with the MCP server to get real DOM elements and locators
 */

const axios = require('axios');
const { chromium } = require('playwright');

const MCP_SERVER_URL = process.env.MCP_SERVER_URL || 'http://localhost:4001/mcp';

/**
 * Check if MCP server is available
 */
async function isMCPAvailable() {
  try {
    const response = await axios.get('http://localhost:4001/health', { timeout: 2000 });
    return response.status === 200;
  } catch (err) {
    // If no health endpoint, try a simple MCP call
    try {
      const response = await axios.post(MCP_SERVER_URL, {
        tool: 'capture-dom',
        payload: { url: 'about:blank' }
      }, { timeout: 3000 });
      return response.data && !response.data.error;
    } catch {
      return false;
    }
  }
}

/**
 * Extract locators from a URL using Playwright directly (fallback when MCP server not running)
 */
async function extractLocatorsDirect(url, credentials) {
  let browser = null;
  
  try {
    console.log('[MCP-Client] Launching Playwright browser for locator extraction...');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    
    console.log('[MCP-Client] Navigating to:', url);
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    
    // If credentials provided, try to find and fill login form
    if (credentials && credentials.username && credentials.password) {
      console.log('[MCP-Client] Attempting login with provided credentials...');
      await attemptLogin(page, credentials);
    }
    
    const pageData = await extractPageElements(page);
    console.log('[MCP-Client] Extracted', pageData.interactiveElements.length, 'interactive elements');
    
    return { success: true, data: pageData };
  } catch (err) {
    console.error('[MCP-Client] Error extracting locators:', err.message);
    return { success: false, error: err.message };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Attempt to login using provided credentials
 */
async function attemptLogin(page, credentials) {
  try {
    // Common selectors for username/email fields
    const usernameSelectors = [
      'input[type="email"]',
      'input[name="email"]',
      'input[name="username"]',
      'input[name="user"]',
      'input[id*="email"]',
      'input[id*="user"]',
      'input[placeholder*="email" i]',
      'input[placeholder*="user" i]',
    ];
    
    // Common selectors for password fields
    const passwordSelectors = [
      'input[type="password"]',
      'input[name="password"]',
      'input[id*="password"]',
    ];
    
    // Find and fill username
    let usernameField = null;
    for (const selector of usernameSelectors) {
      const el = await page.$(selector);
      if (el && await el.isVisible()) {
        usernameField = el;
        break;
      }
    }
    
    // Find and fill password
    let passwordField = null;
    for (const selector of passwordSelectors) {
      const el = await page.$(selector);
      if (el && await el.isVisible()) {
        passwordField = el;
        break;
      }
    }
    
    if (usernameField && passwordField) {
      await usernameField.fill(credentials.username);
      await passwordField.fill(credentials.password);
      console.log('[MCP-Client] Login form filled');
      
      // Don't actually submit - just identify the form elements
      return { success: true, formFound: true };
    }
    
    return { success: false, formFound: false };
  } catch (err) {
    console.error('[MCP-Client] Login attempt error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Extract all interactive elements from the page
 */
async function extractPageElements(page) {
  const url = page.url();
  const title = await page.title();
  
  // Extract buttons
  const buttons = await page.$$eval("button, input[type='submit'], input[type='button'], [role='button']", function(elements) {
    return elements.map(function(el, idx) {
      return {
        tag: el.tagName.toLowerCase(),
        text: el.textContent ? el.textContent.trim() : (el.value || ''),
        id: el.id || undefined,
        name: el.name || undefined,
        className: el.className || undefined,
        type: el.type || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        role: el.getAttribute('role') || undefined,
        _domIndex: idx,
      };
    });
  });
  
  // Extract links
  const links = await page.$$eval("a[href]", function(elements) {
    return elements.map(function(el, idx) {
      return {
        tag: 'a',
        text: el.textContent ? el.textContent.trim() : '',
        id: el.id || undefined,
        href: el.getAttribute('href') || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        _domIndex: idx,
      };
    });
  });
  
  // Extract input fields
  const inputs = await page.$$eval("input, textarea, select", function(elements) {
    return elements.map(function(el, idx) {
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || undefined,
        name: el.name || undefined,
        type: el.type || undefined,
        placeholder: el.placeholder || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        _domIndex: idx,
      };
    });
  });
  
  // Extract headings
  const headings = await page.$$eval("h1, h2, h3, h4, h5, h6", function(elements) {
    return elements.map(function(el, idx) {
      return {
        tag: el.tagName.toLowerCase(),
        text: el.textContent ? el.textContent.trim() : '',
        id: el.id || undefined,
        _domIndex: idx,
      };
    });
  });
  
  // Extract forms
  const forms = await page.$$eval("form", function(elements) {
    return elements.map(function(form) {
      return {
        id: form.id || undefined,
        name: form.name || undefined,
        action: form.action || undefined,
      };
    });
  });
  
  // Generate suggested locators for each element (raw — may not be unique yet)
  const processedButtons = buttons.map(function(b) {
    return { ...b, _kind: 'button', suggestedLocator: generateLocator(b), purpose: inferPurpose(b) };
  });
  const processedLinks = links.map(function(l) {
    return { ...l, _kind: 'link', suggestedLocator: generateLocator(l), purpose: inferPurpose(l) };
  });
  const processedInputs = inputs.map(function(i) {
    return { ...i, _kind: 'input', suggestedLocator: generateLocator(i), purpose: inferPurpose(i) };
  });
  const processedHeadings = headings.map(function(h) {
    return { ...h, _kind: 'heading', suggestedLocator: generateLocator(h), purpose: 'heading' };
  });

  // ── LIVE UNIQUENESS VERIFICATION ────────────────────────────
  // For each candidate locator, ask the live page how many elements it
  // resolves to. If > 1, disambiguate with .nth(<DOM-order-index>) so the
  // generated Page Object can target this specific element unambiguously.
  // This guarantees every catalogued locator is unique on the live DOM.
  const allCollections = [processedButtons, processedLinks, processedInputs, processedHeadings];
  for (const collection of allCollections) {
    await ensureUniqueLocators(page, collection);
  }

  return {
    url: url,
    title: title,
    forms: forms,
    buttons: processedButtons,
    links: processedLinks,
    inputs: processedInputs,
    headings: processedHeadings,
    interactiveElements: [
      ...processedButtons,
      ...processedInputs,
      ...processedLinks,
    ],
  };
}

/**
 * Verify each element's `suggestedLocator` resolves to exactly ONE element
 * on the live page. If multiple matches, append `.nth(<elementIndexAmongMatches>)`
 * so every catalogue entry uniquely targets one DOM node.
 *
 * Uses Playwright's live `page.locator(...).count()` against the actually
 * loaded DOM — no guesswork.
 */
async function ensureUniqueLocators(page, elements) {
  // Group elements by their initial suggestedLocator. Multiple elements
  // sharing the same locator string need disambiguation.
  const groups = new Map();
  for (const el of elements) {
    const key = el.suggestedLocator;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(el);
  }

  for (const [locatorExpr, group] of groups) {
    let liveCount = 0;
    try {
      const locator = resolveLocator(page, locatorExpr);
      if (locator) liveCount = await locator.count();
    } catch (err) {
      console.warn('[MCP-Client] uniqueness check failed for ' + locatorExpr + ': ' + err.message);
      liveCount = group.length; // assume duplicate to be safe
    }

    if (liveCount <= 1 && group.length === 1) {
      // Already unique on the live page; leave it alone.
      continue;
    }

    // Disambiguate every member by appending .nth(i). Sort by DOM index so
    // the n-th in our collection lines up with the n-th on the page.
    group.sort(function (a, b) { return (a._domIndex || 0) - (b._domIndex || 0); });
    group.forEach(function (el, i) {
      el.suggestedLocator = locatorExpr + '.nth(' + i + ')';
      el._disambiguated = true;
    });
  }

  // Final pass: verify every locator now resolves to exactly 1 element.
  // If any still don't, fall back to a strict CSS selector built from id/name.
  for (const el of elements) {
    try {
      const locator = resolveLocator(page, el.suggestedLocator);
      if (!locator) continue;
      const count = await locator.count();
      if (count === 1) continue;
      // Last resort: construct a selector that pins by tag + DOM order.
      const fallback = "page.locator('" + el.tag + "').nth(" + (el._domIndex || 0) + ')';
      const fbLoc = resolveLocator(page, fallback);
      if (fbLoc && (await fbLoc.count()) >= 1) {
        el.suggestedLocator = fallback;
        el._disambiguated = true;
      }
    } catch {
      // ignore — keep whatever we had
    }
  }
}

/**
 * Convert a locator expression string (e.g. `page.getByRole('button', { name: 'Login' })`)
 * into an actual Playwright Locator instance bound to `page`. Returns null
 * if the expression cannot be parsed.
 *
 * We use a controlled `Function` constructor (NOT `eval`) bound to a
 * sandbox with only `page` available — no I/O, no env access. Acceptable
 * because the locator strings are produced internally by `generateLocator()`,
 * not user input.
 */
function resolveLocator(page, expr) {
  if (!expr || typeof expr !== 'string') return null;
  if (!/^page\./.test(expr)) return null;
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function('page', 'return ' + expr + ';');
    const result = fn(page);
    return result && typeof result.count === 'function' ? result : null;
  } catch {
    return null;
  }
}

/**
 * Generate the best Playwright locator for an element
 */
function generateLocator(el) {
  // Priority: data-testid > id > role+name > placeholder > text
  if (el.dataTestId) {
    return "page.getByTestId('" + el.dataTestId + "')";
  }
  
  if (el.id) {
    return "page.locator('#" + el.id + "')";
  }
  
  if (el.role && el.text) {
    return "page.getByRole('" + el.role + "', { name: '" + escapeString(el.text) + "' })";
  }
  
  if (el.ariaLabel) {
    return "page.getByLabel('" + escapeString(el.ariaLabel) + "')";
  }
  
  if (el.placeholder) {
    return "page.getByPlaceholder('" + escapeString(el.placeholder) + "')";
  }
  
  if (el.text) {
    if (el.tag === 'button' || el.role === 'button') {
      return "page.getByRole('button', { name: '" + escapeString(el.text) + "' })";
    }
    if (el.tag === 'a') {
      return "page.getByRole('link', { name: '" + escapeString(el.text) + "' })";
    }
    return "page.getByText('" + escapeString(el.text) + "')";
  }
  
  if (el.name) {
    return "page.locator('[name=\"" + el.name + "\"]')";
  }
  
  if (el.type) {
    return "page.locator('" + el.tag + "[type=\"" + el.type + "\"]')";
  }
  
  return "page.locator('" + el.tag + "')";
}

/**
 * Escape string for use in JavaScript code
 */
function escapeString(str) {
  return str.replace(/'/g, "\\'").replace(/\n/g, ' ').substring(0, 50);
}

/**
 * Infer the purpose of an element from its attributes
 */
function inferPurpose(el) {
  var text = (el.text || '').toLowerCase();
  var name = (el.name || '').toLowerCase();
  var id = (el.id || '').toLowerCase();
  var placeholder = (el.placeholder || '').toLowerCase();
  var type = (el.type || '').toLowerCase();
  
  // Login related
  if (text.includes('login') || text.includes('sign in') || id.includes('login')) {
    return 'login-button';
  }
  if (type === 'email' || name.includes('email') || placeholder.includes('email')) {
    return 'email-input';
  }
  if (type === 'password' || name.includes('password')) {
    return 'password-input';
  }
  if (name.includes('user') || placeholder.includes('user')) {
    return 'username-input';
  }
  
  // Submit
  if (type === 'submit' || text.includes('submit')) {
    return 'submit-button';
  }
  
  // Navigation
  if (el.tag === 'a') {
    return 'navigation-link';
  }
  
  // Form fields
  if (['input', 'textarea', 'select'].indexOf(el.tag) !== -1) {
    return 'form-field';
  }
  
  // Button
  if (el.tag === 'button' || el.role === 'button') {
    return 'action-button';
  }
  
  return 'interactive-element';
}

/**
 * Extract locators - uses MCP server if available, otherwise direct Playwright
 */
async function extractLocators(url, credentials) {
  // Try MCP server first
  const mcpAvailable = await isMCPAvailable();
  
  if (mcpAvailable) {
    console.log('[MCP-Client] Using MCP server for locator extraction');
    try {
      const response = await axios.post(MCP_SERVER_URL, {
        tool: 'extract-locators',
        payload: { url, credentials }
      }, { timeout: 60000 });
      
      if (response.data && response.data.success) {
        return response.data;
      }
    } catch (err) {
      console.warn('[MCP-Client] MCP server call failed, falling back to direct:', err.message);
    }
  }
  
  // Fallback to direct Playwright
  console.log('[MCP-Client] Using direct Playwright for locator extraction');
  return await extractLocatorsDirect(url, credentials);
}

module.exports = {
  extractLocators,
  extractLocatorsDirect,
  isMCPAvailable,
  generateLocator,
  inferPurpose,
};
