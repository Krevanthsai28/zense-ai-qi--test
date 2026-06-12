/**
 * Playwright MCP Client for extracting locators from live pages
 * This integrates with the MCP server to get real DOM elements and locators
 */

const axios = require('axios');
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const MCP_SERVER_URL = process.env.MCP_SERVER_URL || 'http://localhost:4001/mcp';
const INPUT_CANDIDATE_SELECTOR = "input:not([type='hidden']), textarea";

// ── HTML5 Input Type Constants ────────────────────────────────────
const INPUT_TYPE_PASSWORD = 'password';
const INPUT_TYPE_EMAIL = 'email';
const INPUT_TYPE_TEXT = 'text';
const INPUT_TYPE_CHECKBOX = 'checkbox';
const INPUT_TYPE_RADIO = 'radio';
const INPUT_TYPE_SUBMIT = 'submit';
const INPUT_TYPE_BUTTON = 'button';
const INPUT_TYPE_HIDDEN = 'hidden';

function pickCredentials(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const nested = (obj.credentials && typeof obj.credentials === 'object') ? obj.credentials : {};
  const username =
    obj.locatorUsername || obj.username || obj.userName || obj.loginUsername || nested.username || null;
  const password =
    obj.locatorPassword || obj.password || obj.userPassword || obj.loginPassword || nested.password || null;
  if (!username || !password) return null;
  return { username: String(username), password: String(password) };
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function resolveCredentialsForExtraction(credentials) {
  const provided = pickCredentials(credentials || {});
  if (provided) return provided;

  const configsDir = path.join(__dirname, '..', 'configs');
  const preferred = [
    path.join(configsDir, 'new', 'config.json'),
    path.join(configsDir, 'config.json'),
  ];

  for (const p of preferred) {
    const parsed = readJsonSafe(p);
    const fromFile = pickCredentials(parsed || {});
    if (fromFile) {
      console.log('[MCP-Client] Using credentials from config file:', p);
      return fromFile;
    }
  }

  try {
    if (fs.existsSync(configsDir)) {
      const files = fs.readdirSync(configsDir)
        .filter((f) => /^config-.*\.json$/i.test(f))
        .map((f) => ({
          file: path.join(configsDir, f),
          mtime: fs.statSync(path.join(configsDir, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const entry of files) {
        const parsed = readJsonSafe(entry.file);
        const fromFile = pickCredentials(parsed || {});
        if (fromFile) {
          console.log('[MCP-Client] Using credentials from latest config file:', entry.file);
          return fromFile;
        }
      }
    }
  } catch {
    // Ignore config scan failures.
  }

  return null;
}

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
  const resolvedCredentials = resolveCredentialsForExtraction(credentials);
  
  try {
    console.log('[MCP-Client] Launching Playwright browser for locator extraction...');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    
    console.log('[MCP-Client] Navigating to:', url);
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    
    // If credentials provided, try to find and fill login form
    if (resolvedCredentials && resolvedCredentials.username && resolvedCredentials.password) {
      console.log('[MCP-Client] Attempting login with provided credentials...');
      await attemptLogin(page, resolvedCredentials);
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
 * Dynamically detects username and password fields from the page without hardcoded selectors
 */
async function attemptLogin(page, credentials) {
  try {
    let detected = await findCredentialFields(page);

    if (!detected.usernameField || !detected.passwordField) {
      const clicked = await clickSignInEntryPoint(page);
      if (clicked) {
        try { await page.waitForLoadState('networkidle', { timeout: 5000 }); } catch { /* ignore */ }
        await page.waitForTimeout(800);
        detected = await findCredentialFields(page);
      }
    }

    const usernameField = detected.usernameField;
    const passwordField = detected.passwordField;
    if (!usernameField || !passwordField) {
      console.log('[MCP-Client] Could not identify both username and password fields from page');
      return { success: false, formFound: false };
    }

    if (usernameField.index === passwordField.index) {
      console.log('[MCP-Client] Username/password resolved to same input; forcing distinct field selection');
      const alternate = detected.visibleInputs.find((f) => f.index !== passwordField.index && f.type !== 'password');
      const altSel = alternate ? buildElementSelector(alternate) : null;
      if (altSel) {
        await page.locator(altSel).fill(credentials.username);
      } else {
        const uSel = buildElementSelector(usernameField);
        if (uSel) await page.locator(uSel).fill(credentials.username);
      }
    } else {
      const uSel = buildElementSelector(usernameField);
      if (uSel) await page.locator(uSel).fill(credentials.username);
    }
    const pSel = buildElementSelector(passwordField);
    if (pSel) await page.locator(pSel).fill(credentials.password);

    const usernameLocator = buildElementSelector(usernameField);
    const passwordLocator = buildElementSelector(passwordField);
    console.log('[MCP-Client] Dynamically detected and filled login fields');
    return {
      success: true,
      formFound: true,
      usernameField,
      passwordField,
      usernameLocator,
      passwordLocator,
    };
  } catch (err) {
    console.error('[MCP-Client] Dynamic login attempt error:', err.message);
    return { success: false, error: err.message };
  }
}

async function findCredentialFields(page) {
  const allInputs = await page.$$eval(INPUT_CANDIDATE_SELECTOR, function(elements) {
    return elements.map(function(el, idx) {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const visible = !!(rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none');
      return {
        index: idx,
        tag: el.tagName.toLowerCase(),
        type: (el.type || 'text').toLowerCase(),
        id: el.id || undefined,
        name: el.name || undefined,
        placeholder: el.placeholder || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        visible,
      };
    });
  });

  const visibleInputs = allInputs.filter(function(el) { return el.visible; });
  let passwordField = visibleInputs.find(function(el) { return el.type === INPUT_TYPE_PASSWORD; }) || null;
  let usernameField = null;

  if (passwordField) {
    const candidates = visibleInputs.filter(function(el) { return el.index !== passwordField.index; });
    usernameField = pickBestUsernameField(candidates) || null;
  }
  if (!usernameField) {
    usernameField = pickBestUsernameField(visibleInputs) || null;
  }
  if (!usernameField && passwordField && visibleInputs.length === 2) {
    usernameField = visibleInputs.find(function(el) { return el.index !== passwordField.index; }) || null;
  }

  return { usernameField, passwordField, visibleInputs };
}

function pickBestUsernameField(inputs) {
  if (!Array.isArray(inputs) || inputs.length === 0) return null;
  let best = null;
  let bestScore = -999;
  for (const input of inputs) {
    if (input.type === INPUT_TYPE_PASSWORD) continue;
    const signals = [input.name, input.id, input.placeholder, input.ariaLabel].filter(Boolean).join(' ').toLowerCase();
    let score = 0;
    if (input.type === INPUT_TYPE_EMAIL) score += 12;
    if (/username|user\s*name|login\s*id|userid|user/.test(signals)) score += 10;
    if (/email|e-?mail/.test(signals)) score += 10;
    if (input.type === INPUT_TYPE_TEXT) score += 3;
    if (score > bestScore) {
      best = input;
      bestScore = score;
    }
  }
  return best;
}

async function clickSignInEntryPoint(page) {
  try {
    // Collect matching elements via DOM eval — returns attribute-based selectors,
    // no index-based locators needed.
    const found = await page.$$eval(
      'a, button, [role="button"], input[type="button"], input[type="submit"]',
      function(els) {
        function sig(el) {
          return ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('value') || '')).toLowerCase();
        }
        return els
          .filter(function(el) {
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            const visible = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
            return visible && /\bsign\s*in\b|\blog\s*in\b|\blogin\b|\bmy\s*account\b|\baccount\b/.test(sig(el));
          })
          .slice(0, 3)
          .map(function(el) {
            return el.id ? '#' + el.id
              : el.name ? el.tagName.toLowerCase() + '[name="' + el.name + '"]'
              : el.getAttribute('aria-label') ? '[aria-label="' + el.getAttribute('aria-label') + '"]'
              : null;
          })
          .filter(Boolean);
      }
    ).catch(function() { return []; });

    for (const sel of found) {
      try {
        const loc = page.locator(sel);
        if (await loc.count() > 0) {
          await loc.click({ timeout: 5000 });
          console.log('[MCP-Client] Clicked sign-in/account entry point before credential fill');
          return true;
        }
      } catch { /* try next */ }
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Build a selector for an element using available attributes (no hardcoded patterns)
 */
function buildElementSelector(el) {
  if (!el) return null;
  
  // Priority: id -> name -> combination of attributes
  if (el.id) {
    return '#' + el.id.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }
  if (el.name) {
    return 'input[name="' + el.name.replace(/"/g, '\\"') + '"]';
  }
  if (el.ariaLabel) {
    return 'input[aria-label="' + el.ariaLabel.replace(/"/g, '\\"') + '"]';
  }
  
  return null;
}

/**
 * Extract all interactive elements from the page
 */
async function extractPageElements(page) {
  const url = page.url();
  const title = await page.title();
  
  // Extract buttons
  const buttons = await page.$$eval("button, input[type='submit'], input[type='button'], [role='button']", function(elements) {
    function isVisible(el) {
      const style = window.getComputedStyle(el);
      if (!style) return true;
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return !!(rect && rect.width > 0 && rect.height > 0);
    }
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
        visible: isVisible(el),
        disabled: !!el.disabled,
        _domIndex: idx,
      };
    });
  });
  
  // Extract links
  const links = await page.$$eval("a[href]", function(elements) {
    function isVisible(el) {
      const style = window.getComputedStyle(el);
      if (!style) return true;
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return !!(rect && rect.width > 0 && rect.height > 0);
    }
    return elements.map(function(el, idx) {
      return {
        tag: 'a',
        text: el.textContent ? el.textContent.trim() : '',
        id: el.id || undefined,
        href: el.getAttribute('href') || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        visible: isVisible(el),
        disabled: !!el.disabled,
        _domIndex: idx,
      };
    });
  });
  
  // Extract input fields
  const inputs = await page.$$eval("input, textarea, select", function(elements) {
    function isVisible(el) {
      const style = window.getComputedStyle(el);
      if (!style) return true;
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return !!(rect && rect.width > 0 && rect.height > 0);
    }
    return elements.map(function(el, idx) {
      // Find parent form if this input is inside one
      let parentForm = null;
      let parent = el;
      while (parent && parent !== document) {
        parent = parent.parentElement;
        if (parent && parent.tagName === 'FORM') {
          parentForm = { id: parent.id || undefined, name: parent.name || undefined };
          break;
        }
      }
      
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || undefined,
        name: el.name || undefined,
        type: el.type || undefined,
        placeholder: el.placeholder || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
        visible: isVisible(el),
        disabled: !!el.disabled,
        form: parentForm,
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
  
  // Extract forms with field inventory (email, password, text, etc.)
  const forms = await page.$$eval("form", function(elements, typeHints) {
    return elements.map(function(form) {
      // Scan form for input types
      const inputs = form.querySelectorAll('input, textarea, select');
      const hasEmail = Array.from(inputs).some(function(inp) { return inp.type === typeHints.email; });
      const hasPassword = Array.from(inputs).some(function(inp) { return inp.type === typeHints.password; });
      const hasText = Array.from(inputs).some(function(inp) { return inp.type === typeHints.text || inp.type === ''; });
      
      return {
        id: form.id || undefined,
        name: form.name || undefined,
        action: form.action || undefined,
        hasEmail: hasEmail,
        hasPassword: hasPassword,
        hasText: hasText,
      };
    });
  }, {
    email: INPUT_TYPE_EMAIL,
    password: INPUT_TYPE_PASSWORD,
    text: INPUT_TYPE_TEXT,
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

  // ── Extract visible text nodes (table cells, labels, spans, paragraphs) ──
  // These elements are NOT buttons/links/inputs/headings but are needed for
  // assert_visible steps (e.g., premium amounts, transaction IDs, statuses).
  const textNodes = await page.$$eval(
    'td, th, label, caption, [data-testid], p, li, span, div',
    function(elements) {
      function isVisible(el) {
        const style = window.getComputedStyle(el);
        if (!style) return true;
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
        const rect = el.getBoundingClientRect();
        return !!(rect && rect.width > 0 && rect.height > 0);
      }
      // Only capture elements whose OWN direct text (not all descendants) contains
      // meaningful content — skip containers that just hold child elements.
      return elements
        .filter(function(el) {
          if (!isVisible(el)) return false;
          // Direct text content only (children excluded) — prevents huge container matches
          const directText = Array.from(el.childNodes)
            .filter(function(n) { return n.nodeType === 3; }) // TEXT_NODE
            .map(function(n) { return n.textContent.trim(); })
            .join('');
          return directText.length > 0 && directText.length < 300;
        })
        .map(function(el) {
          const directText = Array.from(el.childNodes)
            .filter(function(n) { return n.nodeType === 3; })
            .map(function(n) { return n.textContent.trim(); })
            .join(' ')
            .trim();
          return {
            tag: el.tagName.toLowerCase(),
            text: directText,
            id: el.id || undefined,
            dataTestId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || undefined,
            ariaLabel: el.getAttribute('aria-label') || undefined,
            visible: true,
          };
        })
        // Keep only elements that contain monetary amounts, IDs (6+ digits),
        // or short status phrases — avoids drowning the pool with generic text.
        .filter(function(el) {
          const t = el.text;
          return /[$€£]\s?[\d,]+/.test(t)          // currency amounts
              || /\b\d{6,}\b/.test(t)               // long numeric IDs
              || /\b(valid|invalid|error|success|warning|submitted|approved|denied|pending)\b/i.test(t);
        });
    }
  ).catch(function() { return []; });

  const processedTextNodes = textNodes.map(function(n) {
    // Prefer getByText for text nodes since they have no reliable id/name
    const locator = n.id
      ? `page.locator(${JSON.stringify('#' + n.id)})`
      : n.dataTestId
        ? `page.getByTestId(${JSON.stringify(n.dataTestId)})`
        : `page.getByText(${JSON.stringify(n.text)}, { exact: false })`;
    return { ...n, _kind: 'text', suggestedLocator: locator, purpose: 'text-node' };
  });

  // ── LIVE UNIQUENESS VERIFICATION ────────────────────────────
  // For each element, test candidate locators in this strict order:
  // id -> name -> css -> relative xpath. Never use nth()/index selectors.
  const allCollections = [processedButtons, processedLinks, processedInputs, processedHeadings];
  for (const collection of allCollections) {
    await ensureUniqueLocators(page, collection, forms);
  }
  // Text nodes use getByText — no uniqueness verification needed (there may be
  // multiple elements with the same text, which is fine for assert_visible).

  return {
    url: url,
    title: title,
    forms: forms,
    buttons: processedButtons,
    links: processedLinks,
    inputs: processedInputs,
    headings: processedHeadings,
    texts: processedTextNodes,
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
async function ensureUniqueLocators(page, elements, forms) {
  for (const el of elements) {
    const candidates = buildLocatorCandidates(el, forms);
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
 * Priority: id > name > type (for auth fields) > aria-label > placeholder
 * For auth fields (email/password), prefer type-based selectors + form context
 */
function generateLocator(el) {
  // Strict priority: id > name > type-css > ariaLabel-css
  // > dataTestId > role+text > link text > bare text.
  // Final unique selection is confirmed in ensureUniqueLocators().
  if (el.id) {
    return "page.locator('#" + escapeCssIdent(el.id) + "')";
  }

  if (el.name) {
    return "page.locator('[name=\"" + escapeCssValue(el.name) + "\"]')";
  }

  const tag = (el.tag || '').toLowerCase();

  // For other input types (except text/submit/button which are too generic)
  if (el.type && el.type !== INPUT_TYPE_TEXT && el.type !== INPUT_TYPE_SUBMIT && el.type !== INPUT_TYPE_BUTTON) {
    return "page.locator('" + (tag || 'input') + "[type=\"" + escapeCssValue(el.type) + "\"]')";
  }

  if (el.ariaLabel) {
    return "page.locator('" + (tag || '*') + "[aria-label=\"" + escapeCssValue(el.ariaLabel) + "\"]')";
  }

  if (el.dataTestId) {
    return "page.getByTestId('" + el.dataTestId + "')";
  }

  // Prefer role+name (getByRole) over bare role CSS — avoids `div[role="button"]` matching multiple elements
  if (el.role && el.text && el.text.trim()) {
    const roleMap = { button: 'button', link: 'link', tab: 'tab', checkbox: 'checkbox', radio: 'radio', menuitem: 'menuitem', option: 'option', heading: 'heading', combobox: 'combobox', textbox: 'textbox' };
    const pw = roleMap[el.role.toLowerCase()] || el.role.toLowerCase();
    return "page.getByRole('" + pw + "', { name: '" + escapeString(el.text.trim()) + "' })";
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

function buildLocatorCandidates(el, forms) {
  forms = forms || [];
  const candidates = [];
  const push = function (expr, type) {
    if (!expr) return;
    if (expr.indexOf('.nth(') !== -1 || expr.indexOf(':nth-child') !== -1) return;
    if (!candidates.some(function (c) { return c.expr === expr; })) {
      candidates.push({ expr, type });
    }
  };

  // TIER 1: ID (strongest, always unique)
  if (el.id) {
    const idExpr = 'page.locator(' + JSON.stringify('#' + escapeCssIdent(el.id)) + ')';
    push(idExpr, 'id');
  }

  // TIER 2: NAME (strong for form fields)
  if (el.name) {
    const nameExpr = 'page.locator(' + JSON.stringify('[name="' + escapeCssValue(el.name) + '"]') + ')';
    push(nameExpr, 'name');
  }

  // TIER 3: FORM-CONTEXT AWARE (for ANY field inside forms)
  // Use form-qualified selectors based on actual element attributes (id/name)
  // Do NOT hardcode type checks - let element attributes guide selector strategy
  if (el.form) {
    // If form has an ID and element has a name, qualify the name selector with form ID
    if (el.form.id && el.name) {
      push('page.locator(' + JSON.stringify('#' + escapeCssIdent(el.form.id) + ' [name="' + escapeCssValue(el.name) + '"]') + ')', 'form-id-name');
    }
    
    // If element has ID, form-qualify it
    if (el.form.id && el.id) {
      push('page.locator(' + JSON.stringify('#' + escapeCssIdent(el.form.id) + ' #' + escapeCssIdent(el.id)) + ')', 'form-id-element-id');
    }
  }

  // TIER 4: TYPE-BASED CSS (only for elements with no id/name)
  // Use when element has a specific type but no identifying attributes
  if (el.tag && el.type && el.type !== INPUT_TYPE_TEXT && el.type !== INPUT_TYPE_SUBMIT && el.type !== INPUT_TYPE_BUTTON) {
    push('page.locator(' + JSON.stringify(el.tag + '[type="' + escapeCssValue(el.type) + '"]') + ')', 'css');
  }

  // TIER 5: ARIA-LABEL (good for accessibility)
  if (el.tag && el.ariaLabel) {
    push('page.locator(' + JSON.stringify(el.tag + '[aria-label="' + escapeCssValue(el.ariaLabel) + '"]') + ')', 'aria');
  }

  // TIER 5.5: ROLE + NAME via Playwright getByRole (best approach for role=button/link/etc. with text)
  // This avoids `div[role="button"]` CSS which matches ALL such divs — getByRole scopes by visible name.
  if (el.role && el.text && el.text.trim()) {
    const roleName = el.role.toLowerCase();
    // Map common div/span role values to Playwright ARIA role names
    const ariaRoleMap = { button: 'button', link: 'link', tab: 'tab', checkbox: 'checkbox', radio: 'radio', menuitem: 'menuitem', option: 'option', heading: 'heading', combobox: 'combobox', listbox: 'listbox', textbox: 'textbox' };
    const playwrightRole = ariaRoleMap[roleName] || roleName;
    push("page.getByRole('" + playwrightRole + "', { name: " + JSON.stringify(el.text.trim().slice(0, 60)) + " })", 'role-name');
    // Also add exact-match variant for disambiguation
    push("page.getByRole('" + playwrightRole + "', { name: " + JSON.stringify(el.text.trim().slice(0, 60)) + ", exact: true })", 'role-name-exact');
  }

  // TIER 6: ROLE CSS (fallback only — much less specific than getByRole+name above)
  if (el.tag && el.role) {
    push('page.locator(' + JSON.stringify(el.tag + '[role="' + escapeCssValue(el.role) + '"]') + ')', 'role');
  }

  // TIER 7: CLASS NAME (less unique but still better than placeholder)
  if (el.tag && el.className) {
    const firstClass = String(el.className).trim().split(/\s+/).filter(Boolean)[0];
    if (firstClass) {
      push('page.locator(' + JSON.stringify(el.tag + '.' + escapeCssIdent(firstClass)) + ')', 'class');
    }
  }

  // TIER 7.5: getByText — for clickable elements with visible text (better than bare tag)
  if (el.text && el.text.trim()) {
    const trimmedText = el.text.trim().slice(0, 60);
    if (el.tag === 'button' || el.role === 'button') {
      push("page.getByRole('button', { name: " + JSON.stringify(trimmedText) + " })", 'role-name');
    } else if (el.tag === 'a') {
      push("page.getByRole('link', { name: " + JSON.stringify(trimmedText) + " })", 'role-name');
    } else {
      push('page.getByText(' + JSON.stringify(trimmedText) + ', { exact: true })', 'text');
    }
  }

  // TIER 8: BARE TAG (very weak, but better than nothing)
  if (el.tag) {
    push('page.locator(' + JSON.stringify(el.tag) + ')', 'tag');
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
 * Infer the purpose of an element from its actual attributes
 * PRINCIPLE: Analyze what the page provides (id, name, type, placeholder, aria-label)
 * without making hardcoded assumptions. Let semantic patterns emerge from real data.
 * Include unique identifier suffix for disambiguation when multiple similar elements exist.
 */
function inferPurpose(el) {
  var type = (el.type || '').toLowerCase();
  var name = (el.name || '').toLowerCase();
  var id = (el.id || '').toLowerCase();
  var placeholder = (el.placeholder || '').toLowerCase();
  var ariaLabel = (el.ariaLabel || '').toLowerCase();
  var className = (el.className || '').toLowerCase();
  var text = (el.text || '').toLowerCase();
  
  // Combine all text signals to detect purpose
  var allSignals = type + ' ' + name + ' ' + id + ' ' + placeholder + ' ' + ariaLabel + ' ' + className + ' ' + text;
  
  // Extract unique identifier suffix for disambiguation
  var uniqueSuffix = '';
  if (el.id && el.id.match(/\d+$/)) {
    // ID ends with number: Input2, emailField1, etc.
    uniqueSuffix = el.id.replace(/^.*?(\d+)$/, '$1');
  } else if (el.name && el.name.match(/\d+$/)) {
    // Name ends with number
    uniqueSuffix = el.name.replace(/^.*?(\d+)$/, '$1');
  } else if (el.dataTestId && el.dataTestId.match(/\d+$/)) {
    // DataTestId ends with number
    uniqueSuffix = el.dataTestId.replace(/^.*?(\d+)$/, '$1');
  }
  
  var purposeBase = '';
  
  // TYPE-BASED DETECTION (most reliable - directly from HTML)
  if (type === INPUT_TYPE_PASSWORD) {
    purposeBase = 'password-input';
  } else if (type === INPUT_TYPE_EMAIL) {
    purposeBase = 'email-input';
  } else if (type === INPUT_TYPE_CHECKBOX) {
    purposeBase = 'checkbox-input';
  } else if (type === INPUT_TYPE_RADIO) {
    purposeBase = 'radio-input';
  } else if (type === INPUT_TYPE_SUBMIT || type === INPUT_TYPE_BUTTON) {
    purposeBase = 'submit-button';
  } else if (name.includes('password') || id.includes('password')) {
    purposeBase = 'password-input';
  } else if (name.includes('email') || id.includes('email')) {
    purposeBase = 'email-input';
  } else if (
    name.includes('username')
    || id.includes('username')
    || name.includes('user')
    || id.includes('user')
    || name === 'login'
    || id === 'login'
    || name.includes('login')
    || id.includes('login')
  ) {
    purposeBase = 'username-input';
  } else if (placeholder.includes('password')) {
    purposeBase = 'password-input';
  } else if (placeholder.includes('email')) {
    purposeBase = 'email-input';
  } else if (placeholder.includes('username') || placeholder.includes('user')) {
    purposeBase = 'username-input';
  } else if (ariaLabel.includes('password')) {
    purposeBase = 'password-input';
  } else if (ariaLabel.includes('email')) {
    purposeBase = 'email-input';
  } else if (ariaLabel.includes('username') || ariaLabel.includes('user')) {
    purposeBase = 'username-input';
  } else if (el.tag === 'button' || (el.tag === 'input' && (type === INPUT_TYPE_SUBMIT || type === INPUT_TYPE_BUTTON))) {
    purposeBase = 'button-action';
  } else if (el.tag === 'a') {
    purposeBase = 'link-action';
  } else if (el.tag === 'select') {
    purposeBase = 'select-dropdown';
  } else if (el.tag === 'textarea') {
    purposeBase = 'textarea-input';
  } else if (el.tag === 'input') {
    purposeBase = 'text-input';
  } else if (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(el.tag)) {
    purposeBase = 'heading-text';
  } else {
    purposeBase = 'interactive-element';
  }
  
  // Append unique suffix if available (e.g., "email-input" becomes "email-input2")
  return uniqueSuffix ? purposeBase + uniqueSuffix : purposeBase;
}

/**
 * Extract locators - uses MCP server if available, otherwise direct Playwright
 */
async function extractLocators(url, credentials) {
  const resolvedCredentials = resolveCredentialsForExtraction(credentials);
  // Try MCP server first
  const mcpAvailable = await isMCPAvailable();
  
  if (mcpAvailable) {
    console.log('[MCP-Client] Using MCP server for locator extraction');
    try {
      const response = await axios.post(MCP_SERVER_URL, {
        tool: 'extract-locators',
        payload: { url, credentials: resolvedCredentials }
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
  return await extractLocatorsDirect(url, resolvedCredentials);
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
  const resolvedCredentials = resolveCredentialsForExtraction(credentials);
  let browser = null;
  const pageDataByUrl = new Map();

  async function waitForPageSettle(page, opts = {}) {
    const {
      timeoutMs = 12000,
      expectInputs = false,
      minQuietMs = 400,
    } = opts;

    const started = Date.now();
    try {
      await page.waitForLoadState('domcontentloaded', { timeout: Math.min(timeoutMs, 6000) }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: Math.min(timeoutMs, 8000) }).catch(() => {});
    } catch {
      // best-effort
    }

    if (expectInputs) {
      await page.waitForSelector("input:not([type='hidden']), textarea, select", { timeout: Math.min(timeoutMs, 5000) }).catch(() => {});
    }

    await page.evaluate(({ maxWait, quiet }) => {
      return new Promise((resolve) => {
        const start = Date.now();
        let lastMutation = Date.now();
        const obs = new MutationObserver(() => { lastMutation = Date.now(); });
        try {
          obs.observe(document.documentElement || document.body, {
            childList: true,
            subtree: true,
            attributes: true,
          });
        } catch {
          resolve(true);
          return;
        }

        const tick = () => {
          const now = Date.now();
          if ((now - lastMutation >= quiet && document.readyState === 'complete') || (now - start > maxWait)) {
            try { obs.disconnect(); } catch {}
            resolve(true);
            return;
          }
          setTimeout(tick, 120);
        };
        tick();
      });
    }, { maxWait: Math.max(1000, timeoutMs - 1000), quiet: minQuietMs }).catch(() => {});

    const elapsed = Date.now() - started;
    if (elapsed < 250) await page.waitForTimeout(250 - elapsed);
  }

  async function captureCurrentPage(page) {
    try {
      await waitForPageSettle(page, { timeoutMs: 10000, expectInputs: false });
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

    const hintText = String(hint).trim();
    const hintTokens = tokeniseHint(hintText);
    const hintLower = hintText.toLowerCase();
    const actionable = captured.filter((el) => el && el.visible !== false && !el.disabled);
    const scope = actionable.length > 0 ? actionable : captured;

    const elSignal = (el) => [
      el.text,
      el.ariaLabel,
      el.placeholder,
      el.name,
      el.id,
      el.purpose,
      el.href,
    ].filter(Boolean).join(' ').toLowerCase();

    // Exact quoted/id/currency target first (critical for manual steps like
    // transaction id "0001890977" and premium "$652.00").
    const normalizedHintNoSpace = hintText.replace(/\s+/g, '');
    const exact = scope.find((el) => {
      const sig = elSignal(el);
      return sig.includes(hintLower) || sig.replace(/\s+/g, '').includes(normalizedHintNoSpace.toLowerCase());
    });
    if (exact) {
      return exact.suggestedLocator || null;
    }

    let best = null;
    let bestScore = 0;

    for (const el of scope) {
      const score = scoreHintMatch(el, hintTokens, action);
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }

    // Prefer a stronger threshold for click/assert to avoid generic post-login misclicks.
    const minScore = (action === 'click' || action === 'assert_visible') ? 3 : 1;
    if (bestScore >= minScore && best) {
      return best.suggestedLocator || null;
    }

    // Fallback: action-based generic matching (no domain-specific keywords).
    if (action === 'type') {
      const inputCandidates = scope.filter((el) => el._kind === 'input');
      const rankedInputs = inputCandidates.filter((el) => el.id || el.name || el.placeholder || el.ariaLabel || el.dataTestId);
      const pickedInput = (rankedInputs[0] || inputCandidates[0] || null);
      if (pickedInput) return pickedInput.suggestedLocator || null;
    }

    if (action === 'click') {
      const clickCandidates = scope.filter((el) => el._kind === 'button' || el._kind === 'link' || el._kind === 'input');
      const rankedClicks = clickCandidates.filter((el) => el.id || el.name || el.text || el.ariaLabel || el.dataTestId);
      const pickedClick = (rankedClicks[0] || clickCandidates[0] || null);
      if (pickedClick) return pickedClick.suggestedLocator || null;
    }

    if (action === 'assert_visible') {
      const assertCandidates = scope.filter((el) => el.text || el.ariaLabel || el.id || el.name);
      if (assertCandidates[0]) return assertCandidates[0].suggestedLocator || null;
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
      await waitForPageSettle(page, { timeoutMs: 12000, expectInputs: true });
    } catch (navErr) {
      console.warn('[MCP-Client][steps] Initial navigation timed out, continuing with current page:', navErr.message);
    }

    if (resolvedCredentials && resolvedCredentials.username && resolvedCredentials.password) {
      try {
        await attemptLogin(page, resolvedCredentials);
        await waitForPageSettle(page, { timeoutMs: 15000, expectInputs: false });
      } catch (loginErr) {
        console.warn('[MCP-Client][steps] Initial login attempt failed:', loginErr.message);
      }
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
          await waitForPageSettle(page, { timeoutMs: 12000, expectInputs: true });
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
                // Do not use .first()/.nth() — if count > 1 the locator is ambiguous
                // and should be refined. For now, click the single match directly.
                const matchCount = await locatorObj.count();
                if (matchCount === 1) {
                  await locatorObj.click({ timeout: 8000 });
                } else {
                  // Multiple matches: use the most visible one via filter
                  await locatorObj.filter({ visible: true }).click({ timeout: 8000 });
                }
                console.log('[MCP-Client][steps]   ✓ click succeeded');
                await waitForPageSettle(page, { timeoutMs: 12000, expectInputs: /sign\s*in|login|password|username|email/.test(String(loc || '').toLowerCase()) });
                // Always recapture after click — URL may or may not change,
                // but DOM will (modals, overlays, page transitions).
                await captureCurrentPage(page);
                // If captureCurrentPage failed for the new URL, retry once so
                // login-form elements are available for subsequent type steps.
                const postClickUrl = page.url();
                if (!pageDataByUrl.has(postClickUrl) ||
                    !(pageDataByUrl.get(postClickUrl) || {}).success) {
                  console.log('[MCP-Client][steps]   ↻ retry capture at:', postClickUrl);
                  await captureCurrentPage(page);
                }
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
          let typeExpr = /^page\./i.test(loc)
            ? loc
            : findLocatorForHint(loc, 'type', currentPool);

          // If no match in the current-URL pool (captureCurrentPage failed or
          // the login form lives at a page not yet captured), retry capture
          // once then search across ALL captured pages as a last resort.
          if (!typeExpr) {
            if (currentPool.length === 0) {
              console.log('[MCP-Client][steps] Pool empty for type step — retrying capture...');
              await captureCurrentPage(page);
              const retryEntry = pageDataByUrl.get(page.url());
              if (retryEntry && retryEntry.data) {
                const rd = retryEntry.data;
                const retryPool = [
                  ...(rd.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
                  ...(rd.links || []).map((e) => ({ ...e, _kind: 'link' })),
                  ...(rd.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
                  ...(rd.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
                ];
                typeExpr = findLocatorForHint(loc, 'type', retryPool);
              }
            }
            // Still no match — search every page captured so far.
            if (!typeExpr) {
              for (const [, entry] of pageDataByUrl) {
                if (!entry || !entry.data) continue;
                const pd = entry.data;
                const crossPool = [
                  ...(pd.buttons || []).map((e) => ({ ...e, _kind: 'button' })),
                  ...(pd.links || []).map((e) => ({ ...e, _kind: 'link' })),
                  ...(pd.inputs || []).map((e) => ({ ...e, _kind: 'input' })),
                  ...(pd.headings || []).map((e) => ({ ...e, _kind: 'heading' })),
                ];
                const candidate = findLocatorForHint(loc, 'type', crossPool);
                if (candidate) {
                  typeExpr = candidate;
                  console.log('[MCP-Client][steps]   → Cross-page fallback matched type "' + loc + '"');
                  break;
                }
              }
            }
          }

          if (typeExpr) {
            console.log('[MCP-Client][steps] type "' + loc + '" ← ' + JSON.stringify(step.value).slice(0, 30) + '... → ' + typeExpr);
            try {
              const locatorObj = resolveLocator(page, typeExpr);
              if (locatorObj && await locatorObj.count() > 0) {
                // Avoid index-based access — filter to visible inputs only
                const visibleLoc = locatorObj.filter({ visible: true });
                await (await visibleLoc.count() > 0 ? visibleLoc : locatorObj)
                  .fill(step.value, { timeout: 5000 });
                console.log('[MCP-Client][steps]   ✓ type succeeded');
              } else {
                console.warn('[MCP-Client][steps]   ✗ locator resolved but found 0 elements on live page');
              }
            } catch (e) {
              console.warn('[MCP-Client][steps]   ✗ type exception:', e.message);
            }
          } else {
            const dbgTokens = String(loc || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
            console.warn('[MCP-Client][steps] NO MATCH for type "' + loc + '" (tokens: [' + dbgTokens.join(',') + '], pool size: ' + currentPool.length + ')');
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
