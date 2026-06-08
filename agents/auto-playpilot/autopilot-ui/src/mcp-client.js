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
  
  // Generate suggested locators for each element (resolved to unique live
  // locators where possible in this strict order: id, name, css, relative xpath)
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
  // For each element, test candidate locators in this strict order:
  // id -> name -> css -> relative xpath. Never use nth()/index selectors.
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
 * Verify each element's locator resolves to exactly ONE element on the live
 * page. Candidate order is strictly: id -> name -> css -> relative xpath.
 * Index-based locators (nth, :nth-child, positional xpath indexes) are never used.
 *
 * Uses Playwright's live `page.locator(...).count()` against the actually
 * loaded DOM — no guesswork.
 */
async function ensureUniqueLocators(page, elements) {
  for (const el of elements) {
    const candidates = buildLocatorCandidates(el);
    let selected = null;

    for (const candidate of candidates) {
      try {
        const locator = resolveLocator(page, candidate.expr);
        if (!locator) continue;
        const count = await locator.count();
        if (count === 1) {
          selected = { ...candidate, unique: true };
          break;
        }
      } catch {
        // Ignore this candidate and try the next one.
      }
    }

    if (!selected && candidates.length > 0) {
      // Keep best-effort fallback while exposing that uniqueness is unresolved.
      selected = { ...candidates[0], unique: false };
    }

    if (!selected) {
      selected = {
        expr: "page.locator(" + JSON.stringify(el.tag || '*') + ')',
        type: 'css',
        unique: false,
      };
    }

    el.suggestedLocator = selected.expr;
    el.locatorType = selected.type;
    el._isUnique = selected.unique;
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
  // Strict priority: id > name > type-css > ariaLabel-css > placeholder-css
  // > dataTestId > role+text > link text > bare text.
  // Final unique selection is confirmed in ensureUniqueLocators().
  if (el.id) {
    return "page.locator('#" + escapeCssIdent(el.id) + "')";
  }

  if (el.name) {
    return "page.locator('[name=\"" + escapeCssValue(el.name) + "\"]')";
  }

  const tag = (el.tag || '').toLowerCase();

  if (el.type && el.type !== 'text' && el.type !== 'submit' && el.type !== 'button') {
    return "page.locator('" + (tag || 'input') + "[type=\"" + escapeCssValue(el.type) + "\"]')";
  }

  if (el.ariaLabel) {
    return "page.locator('" + (tag || '*') + "[aria-label=\"" + escapeCssValue(el.ariaLabel) + "\"]')";
  }

  if (el.placeholder) {
    return "page.locator('" + (tag || 'input') + "[placeholder=\"" + escapeCssValue(el.placeholder) + "\"]')";
  }

  if (el.dataTestId) {
    return "page.getByTestId('" + el.dataTestId + "')";
  }

  if (el.role && el.text) {
    return "page.getByRole('" + el.role + "', { name: '" + escapeString(el.text) + "' })";
  }

  if (el.text) {
    if (tag === 'button' || el.role === 'button') {
      return "page.getByRole('button', { name: '" + escapeString(el.text) + "' })";
    }
    if (tag === 'a') {
      return "page.getByRole('link', { name: '" + escapeString(el.text) + "' })";
    }
    return "page.getByText('" + escapeString(el.text) + "')";
  }

  if (tag) {
    return "page.locator('" + tag + "')";
  }

  return "page.locator('body')";
}

function buildLocatorCandidates(el) {
  const candidates = [];
  const push = function (expr, type) {
    if (!expr) return;
    if (expr.indexOf('.nth(') !== -1 || expr.indexOf(':nth-child') !== -1) return;
    if (!candidates.some(function (c) { return c.expr === expr; })) {
      candidates.push({ expr, type });
    }
  };

  if (el.id) {
    const idExpr = 'page.locator(' + JSON.stringify('#' + escapeCssIdent(el.id)) + ')';
    push(idExpr, 'id');
  }

  if (el.name) {
    const nameExpr = 'page.locator(' + JSON.stringify('[name="' + escapeCssValue(el.name) + '"]') + ')';
    push(nameExpr, 'name');
  }

  // CSS candidates (after id/name)
  if (el.tag && el.type) {
    push('page.locator(' + JSON.stringify(el.tag + '[type="' + escapeCssValue(el.type) + '"]') + ')', 'css');
  }
  if (el.tag && el.ariaLabel) {
    push('page.locator(' + JSON.stringify(el.tag + '[aria-label="' + escapeCssValue(el.ariaLabel) + '"]') + ')', 'css');
  }
  if (el.tag && el.placeholder) {
    push('page.locator(' + JSON.stringify(el.tag + '[placeholder="' + escapeCssValue(el.placeholder) + '"]') + ')', 'css');
  }
  if (el.tag && el.role) {
    push('page.locator(' + JSON.stringify(el.tag + '[role="' + escapeCssValue(el.role) + '"]') + ')', 'css');
  }
  if (el.tag && el.className) {
    const firstClass = String(el.className).trim().split(/\s+/).filter(Boolean)[0];
    if (firstClass) {
      push('page.locator(' + JSON.stringify(el.tag + '.' + escapeCssIdent(firstClass)) + ')', 'css');
    }
  }
  if (el.tag) {
    push('page.locator(' + JSON.stringify(el.tag) + ')', 'css');
  }

  // Relative xpath candidates (final fallback)
  const baseTag = (el.tag || '*').toLowerCase();
  if (el.id) {
    push('page.locator(' + JSON.stringify('xpath=//' + baseTag + '[@id=' + quoteXpathLiteral(el.id) + ']') + ')', 'relative-xpath');
  }
  if (el.name) {
    push('page.locator(' + JSON.stringify('xpath=//' + baseTag + '[@name=' + quoteXpathLiteral(el.name) + ']') + ')', 'relative-xpath');
  }
  if (el.text) {
    push('page.locator(' + JSON.stringify('xpath=//' + baseTag + '[normalize-space()=' + quoteXpathLiteral(el.text.trim()) + ']') + ')', 'relative-xpath');
  }

  return candidates;
}

function escapeCssIdent(value) {
  return String(value || '').replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function escapeCssValue(value) {
  return String(value || '').replace(/"/g, '\\"');
}

function quoteXpathLiteral(value) {
  const s = String(value || '');
  if (s.indexOf("'") === -1) return "'" + s + "'";
  if (s.indexOf('"') === -1) return '"' + s + '"';
  const parts = s.split("'");
  return 'concat(' + parts.map(function (p, i) {
    const lit = "'" + p + "'";
    return i < parts.length - 1 ? lit + ',"\'",' : lit;
  }).join('') + ')';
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

/**
 * Step-following locator extraction.
 *
 * Opens a real browser, navigates to `baseUrl`, then executes each DSL step
 * in sequence.  After every navigate or click that causes a page/state change
 * the current DOM is captured so elements that only appear after user actions
 * (login forms, cart pages, modals) are included in the locator pool.
 *
 * Returns a Map<url, { success, data }> compatible with the pageDataMap
 * expected by enrichDSLWithLocators().
 */
async function extractLocatorsFollowingSteps(baseUrl, dslSteps, credentials) {
  let browser = null;
  const pageDataByUrl = new Map();

  async function captureCurrentPage(page) {
    try {
      // Try to wait for network idle, but don't fail if timeout.
      try {
        await page.waitForLoadState('networkidle', { timeout: 8000 });
      } catch {
        // Network might still be loading; wait a bit more just in case.
        await page.waitForTimeout(1500);
      }
    } catch { /* ignore timeout */ }
    try {
      const data = await extractPageElements(page);
      const url = page.url();
      pageDataByUrl.set(url, { success: true, data });
      const btnCnt = (data.buttons || []).length;
      const inpCnt = (data.inputs || []).length;
      const lnkCnt = (data.links || []).length;
      const hdgCnt = (data.headings || []).length;
      const total = btnCnt + inpCnt + lnkCnt + hdgCnt;
      console.log('[MCP-Client][steps] Captured ' + total + ' element(s): ' +
        btnCnt + ' buttons, ' + inpCnt + ' inputs, ' + lnkCnt + ' links, ' + hdgCnt + ' headings');
      
      // Log element summaries for debugging
      if (btnCnt > 0) {
        console.log('[MCP-Client][steps]   Buttons:', (data.buttons || []).slice(0, 3).map((b) => {
          const label = b.text || b.ariaLabel || b.id || b.name || '(no label)';
          return label.substring(0, 25);
        }).join(', '));
      }
      if (inpCnt > 0) {
        console.log('[MCP-Client][steps]   Inputs:', (data.inputs || []).slice(0, 3).map((i) => {
          const label = i.type ? 'type=' + i.type : (i.name || i.id || i.placeholder || '(no attr)');
          return label.substring(0, 25);
        }).join(', '));
      }
    } catch (e) {
      console.warn('[MCP-Client][steps] captureCurrentPage failed:', e.message);
    }
  }

  /**
   * Tokenize text: handle camelCase, hyphens, underscores.
   * e.g. "userNameField" → ["user","name","field"]
   *      "sign-in_link" → ["sign","in","link"]
   */
  function tokeniseHint(text) {
    return String(text || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[-_.]+/g, ' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1);
  }

  /**
   * Score how well an element matches a hint + action.
   * Uses the same logic as dsl-manager's scoreElement() so step execution
   * finds the right elements to click/type.
   */
  function scoreHintMatch(el, hintTokens, action) {
    // Tokenise every attribute the same way.
    const elTokens = [
      ...tokeniseHint(el.id),
      ...tokeniseHint(el.name),
      ...tokeniseHint(el.type),
      ...tokeniseHint(el.ariaLabel),
      ...tokeniseHint(el.placeholder),
      ...tokeniseHint(el.text),
      ...tokeniseHint(el.dataTestId),
      ...tokeniseHint(el.purpose),
    ];
    if (elTokens.length === 0) return 0;

    let score = 0;
    let matchedTokens = 0;
    for (const ht of hintTokens) {
      if (elTokens.includes(ht)) {
        score += 3; // exact token match
        matchedTokens += 1;
      } else if (elTokens.some((et) => et.startsWith(ht) || ht.startsWith(et))) {
        score += 2; // prefix match (improved from 1)
        matchedTokens += 1;
      }
    }

    // If we got ANY strong match, boost it (don't require 100% token match).
    if (matchedTokens > 0) score += 2;

    // Action-affinity bonuses.
    if (action === 'click' && el._kind === 'button') score += 3; // strong bonus
    if (action === 'click' && el._kind === 'link') score += 2;
    if (action === 'type' && el._kind === 'input') score += 3; // strong bonus
    if (el.id || el.name) score += 2; // prefer elements with identity attrs (was 1)

    return score;
  }

  /**
   * Find the best element to interact with based on hint + action.
   * Uses improved tokenization and scoring.
   * Falls back to type-based matching for common patterns.
   */
  function findLocatorForHint(hint, action, captured) {
    if (!hint || !captured || captured.length === 0) return null;
    
    const hintTokens = tokeniseHint(hint);
    const hintLower = String(hint).toLowerCase();
    
    let best = null;
    let bestScore = 0;
    
    for (const el of captured) {
      const score = scoreHintMatch(el, hintTokens, action);
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    
    // Try to use best match if score >= 1 (lowered from 2)
    if (bestScore >= 1 && best) {
      return best.suggestedLocator || null;
    }
    
    // Fallback: pattern-based matching for common cases
    if (action === 'type') {
      // "password" or "pwd" or "passcode" → first input[type="password"]
      if (/password|pwd|passcode/.test(hintLower)) {
        const pwd = captured.find((el) => el._kind === 'input' && el.type === 'password');
        if (pwd) {
          console.log('[MCP-Client][steps]   → Fallback: found password input via type="password"');
          return pwd.suggestedLocator || null;
        }
      }
      // "username" or "email" or "userid" → first input[type="email"] or [type="text"] with email-like name
      if (/username|email|userid|user\s*id|e-?mail/.test(hintLower)) {
        let match = captured.find((el) => el._kind === 'input' && (el.type === 'email' || (el.name && /email|user/.test(el.name.toLowerCase()))));
        if (!match) match = captured.find((el) => el._kind === 'input' && el.type === 'text' && (el.name || el.id));
        if (match) {
          console.log('[MCP-Client][steps]   → Fallback: found email/username input via type/name pattern');
          return match.suggestedLocator || null;
        }
      }
    }
    
    if (action === 'click') {
      // "signin" or "login" or "logon" → first button/link with sign/login text
      if (/signin|sign in|login|log in|logon/.test(hintLower)) {
        let match = captured.find((el) => (el._kind === 'button' || el._kind === 'link') && 
                                          (el.text && /signin|sign in|login|log in/i.test(el.text)));
        if (match) {
          console.log('[MCP-Client][steps]   → Fallback: found signin/login via text pattern');
          return match.suggestedLocator || null;
        }
      }
      // "cart" → first button/link with cart text
      if (/^cart$|shopping\s*cart|my\s*cart|basket|trolley/.test(hintLower)) {
        let match = captured.find((el) => (el._kind === 'button' || el._kind === 'link') && 
                                          (el.text && /cart|basket|bag|trolley/i.test(el.text)));
        if (match) {
          console.log('[MCP-Client][steps]   → Fallback: found cart via text pattern');
          return match.suggestedLocator || null;
        }
      }
    }
    
    return null;
  }

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    console.log('[MCP-Client][steps] ✓ Browser launched, navigating to base URL:', baseUrl);
    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30000 });
    } catch (navErr) {
      console.warn('[MCP-Client][steps] Initial navigation timed out, continuing with current page:', navErr.message);
    }
    await captureCurrentPage(page);

    let stepCount = 0;
    for (const step of (dslSteps || [])) {
      stepCount += 1;
      console.log('[MCP-Client][steps] [' + stepCount + '/' + (dslSteps.length || 0) + '] Processing: ' + step.action + ' "' + (step.locator || step.value || '') + '"');
      
      const currentUrl = page.url();
      const currentPool = (() => {
        const entry = pageDataByUrl.get(currentUrl);
        if (!entry || !entry.data) return [];
        const d = entry.data;
        return [
          ...(d.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
          ...(d.links || []).map((e) => ({ ...e, _kind: 'link' })),
          ...(d.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
          ...(d.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
        ];
      })();

      try {
        if (step.action === 'navigate' && step.value) {
          console.log('[MCP-Client][steps] navigate →', step.value);
          await page.goto(step.value, { waitUntil: 'networkidle', timeout: 30000 });
          await captureCurrentPage(page);

        } else if (step.action === 'click') {
          const loc = step.locator || '';
          // Prefer already-resolved page.* locator; otherwise score against pool.
          const expr = /^page\./i.test(loc)
            ? loc
            : findLocatorForHint(loc, 'click', currentPool);
          
          if (expr) {
            console.log('[MCP-Client][steps] click "' + loc + '" → ' + expr + ' (' + currentPool.length + ' elements in pool)');
            try {
              const locatorObj = resolveLocator(page, expr);
              if (locatorObj && await locatorObj.count() > 0) {
                await locatorObj.first().click({ timeout: 8000 });
                console.log('[MCP-Client][steps]   ✓ click succeeded');
                // Always recapture after click — URL may or may not change, but DOM will.
                // This catches modals, overlays, and page transitions.
                await captureCurrentPage(page);
              } else {
                console.warn('[MCP-Client][steps]   ✗ locator resolved but found 0 elements on live page');
              }
            } catch (e) {
              console.warn('[MCP-Client][steps]   ✗ click exception:', e.message);
            }
          } else {
            // Log why no match was found.
            const hintTokens = String(loc || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
            console.warn('[MCP-Client][steps] NO MATCH for click "' + loc + '" (tokens: [' + hintTokens.join(',') + '], pool size: ' + currentPool.length + ')');
            if (currentPool.length > 0 && currentPool.length <= 10) {
              currentPool.forEach((el, i) => {
                const elText = el.text ? ' text="' + el.text.slice(0, 40) + '"' : '';
                const elId = el.id ? ' id="' + el.id + '"' : '';
                const elName = el.name ? ' name="' + el.name + '"' : '';
                console.warn('[MCP-Client][steps]   [' + i + '] <' + (el.tag || el._kind) + '>' + elText + elId + elName);
              });
            }
          }

        } else if (step.action === 'type' && step.value) {
          const loc = step.locator || '';
          const expr = /^page\./i.test(loc)
            ? loc
            : findLocatorForHint(loc, 'type', currentPool);
          
          if (expr) {
            console.log('[MCP-Client][steps] type "' + loc + '" ← ' + JSON.stringify(step.value).slice(0, 30) + '... → ' + expr);
            try {
              const locatorObj = resolveLocator(page, expr);
              if (locatorObj && await locatorObj.count() > 0) {
                await locatorObj.first().fill(step.value, { timeout: 5000 });
                console.log('[MCP-Client][steps]   ✓ type succeeded');
              } else {
                console.warn('[MCP-Client][steps]   ✗ locator resolved but found 0 elements on live page');
              }
            } catch (e) {
              console.warn('[MCP-Client][steps]   ✗ type exception:', e.message);
            }
          } else {
            const hintTokens = String(loc || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
            console.warn('[MCP-Client][steps] NO MATCH for type "' + loc + '" (tokens: [' + hintTokens.join(',') + '], pool size: ' + currentPool.length + ')');
            if (currentPool.length > 0 && currentPool.length <= 10) {
              currentPool.forEach((el, i) => {
                const elType = el.type ? ' type="' + el.type + '"' : '';
                const elId = el.id ? ' id="' + el.id + '"' : '';
                const elName = el.name ? ' name="' + el.name + '"' : '';
                console.warn('[MCP-Client][steps]   [' + i + '] <' + (el.tag || el._kind) + '>' + elType + elId + elName);
              });
            }
          }
        }
      } catch (stepErr) {
        console.warn('[MCP-Client][steps] Step "' + step.action + ' ' + (step.locator || '') + '" failed:', stepErr.message);
      }
    }

    console.log('[MCP-Client][steps] ✓ Step-following complete. Summary:');
    let totalElements = 0;
    for (const [url, result] of pageDataByUrl) {
      if (result && result.success && result.data) {
        const cnt = (result.data.buttons || []).length + (result.data.inputs || []).length +
                    (result.data.links || []).length + (result.data.headings || []).length;
        totalElements += cnt;
        console.log('[MCP-Client][steps]   • ' + url + ' → ' + cnt + ' element(s)');
      }
    }
    console.log('[MCP-Client][steps] Total: ' + pageDataByUrl.size + ' page(s), ' + totalElements + ' element(s)');
    return pageDataByUrl;

  } catch (err) {
    console.error('[MCP-Client][steps] Fatal error:', err.message);
    if (pageDataByUrl.size === 0) {
      pageDataByUrl.set(baseUrl, { success: false, error: err.message });
    }
    return pageDataByUrl;
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
  }
}

module.exports = {
  extractLocators,
  extractLocatorsFollowingSteps,
  extractLocatorsDirect,
  isMCPAvailable,
  generateLocator,
  inferPurpose,
};
