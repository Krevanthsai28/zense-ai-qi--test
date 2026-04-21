/**
 * Accessibility Audit Engine
 * Uses Playwright + axe-core for WCAG compliance testing
 * Now with AI-powered smart login detection
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// AI-powered features
let aiRemediation;
try {
  aiRemediation = require('./ai-remediation');
} catch (e) {
  console.log('[audit-engine] AI remediation module not available');
  aiRemediation = null;
}

// Load axe-core script
const axePath = path.join(__dirname, 'axe.min.js');
let axeSource;
try {
  axeSource = fs.readFileSync(axePath, 'utf8');
} catch (e) {
  // Fallback: try to require axe-core
  try {
    axeSource = fs.readFileSync(require.resolve('axe-core'), 'utf8');
  } catch (e2) {
    console.error('[audit-engine] Could not load axe-core. Please ensure axe.min.js exists or axe-core is installed.');
    axeSource = null;
  }
}

// LLM module for AI-powered crawl
let llm;
try {
  llm = require('./llm');
} catch (e) {
  console.log('[audit-engine] LLM module not available for AI crawl');
  llm = null;
}

/**
 * Run accessibility audit on one or more pages
 */
async function runAccessibilityAudit(config) {
  const {
    baseUrl,
    axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    scanMode = 'single',
    pagePaths = [],
    crawlDepth = 2,
    useAICrawl = false,
    auth = { type: 'none' },
    customHeaders = {},
    waitTime = 1500,
    viewport = { width: 1280, height: 720 },
    outputDir = null,
  } = config;

  const results = {
    pages: [],
    errors: [],
  };

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const context = await browser.newContext({
      viewport,
      extraHTTPHeaders: customHeaders,
    });

    const page = await context.newPage();

    // Handle authentication if needed
    await handleAuthentication(page, auth, baseUrl);

    // Determine pages to audit
    let urlsToAudit = [];

    if (scanMode === 'single') {
      urlsToAudit = [baseUrl];
    } else if (scanMode === 'specified') {
      urlsToAudit = [baseUrl, ...pagePaths.map(p => {
        try {
          return new URL(p, baseUrl).href;
        } catch {
          return null;
        }
      }).filter(Boolean)];
    } else if (scanMode === 'crawl') {
      console.log(`[audit-engine] Crawl mode - useAICrawl: ${useAICrawl}, llm available: ${!!llm}, crawlDepth: ${crawlDepth}`);
      if (useAICrawl) {
        console.log('[audit-engine] Using AI-powered crawl mode');
        urlsToAudit = await aiPoweredCrawl(page, baseUrl, crawlDepth);
      } else {
        console.log('[audit-engine] Using standard crawl mode');
        urlsToAudit = await crawlPages(page, baseUrl, crawlDepth);
      }
      console.log(`[audit-engine] Crawl returned ${urlsToAudit.length} URLs:`, urlsToAudit.slice(0, 10));
    }

    // Remove duplicates
    urlsToAudit = [...new Set(urlsToAudit)];

    console.log(`[audit-engine] Auditing ${urlsToAudit.length} pages...`);

    // Audit each page
    for (const url of urlsToAudit) {
      try {
        console.log(`[audit-engine] Auditing: ${url}`);
        
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(waitTime);

        const axeResults = await runAxeOnPage(page, axeTags);
        
        results.pages.push({
          url,
          title: await page.title(),
          violations: axeResults.violations.map(v => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            help: v.help,
            helpUrl: v.helpUrl,
            wcagTags: v.tags.filter(t => t.startsWith('wcag') || t.startsWith('best-practice')),
            nodeCount: v.nodes.length,
            nodeDetails: v.nodes.slice(0, 10).map(n => ({
              html: n.html,
              target: n.target,
              failureSummary: n.failureSummary,
            })),
          })),
          passes: axeResults.passes.length,
          incomplete: axeResults.incomplete.length,
          inapplicable: axeResults.inapplicable.length,
        });

      } catch (err) {
        console.error(`[audit-engine] Error auditing ${url}:`, err.message);
        results.pages.push({
          url,
          title: '',
          violations: [],
          passes: 0,
          incomplete: 0,
          inapplicable: 0,
          error: err.message,
        });
        results.errors.push({ url, error: err.message });
      }
    }

    await context.close();

  } finally {
    await browser.close();
  }

  return results;
}

/**
 * Handle various authentication types
 */
async function handleAuthentication(page, auth, baseUrl) {
  if (!auth || auth.type === 'none') {
    return;
  }

  console.log(`[audit-engine] Handling authentication: ${auth.type}`);

  switch (auth.type) {
    case 'password':
      // Basic HTTP authentication
      const url = new URL(baseUrl);
      url.username = auth.username || '';
      url.password = auth.password || '';
      await page.goto(url.href, { waitUntil: 'networkidle' });
      break;

    case 'cookie':
      // Set cookies before navigation
      if (auth.cookies && Array.isArray(auth.cookies)) {
        const parsedUrl = new URL(baseUrl);
        const cookies = auth.cookies.map(c => ({
          name: c.name,
          value: c.value,
          domain: c.domain || parsedUrl.hostname,
          path: c.path || '/',
        }));
        await page.context().addCookies(cookies);
      }
      break;

    case 'oauth':
      // For OAuth, we expect a token to be provided
      if (auth.token) {
        await page.context().addCookies([{
          name: auth.tokenName || 'access_token',
          value: auth.token,
          domain: new URL(baseUrl).hostname,
          path: '/',
        }]);
      }
      break;

    case 'custom':
      // Smart auto-detection login flow using Playwright MCP
      await handleSmartLogin(page, auth, baseUrl);
      break;
  }
}

/**
 * Smart login handler - auto-detects login form elements
 * Uses AI (LLM) first for intelligent detection, falls back to pattern matching
 * Only requires username and password - selectors are found automatically
 */
async function handleSmartLogin(page, auth, baseUrl) {
  if (!auth.username || !auth.password) {
    console.log('[audit-engine] Custom auth requires username and password');
    return;
  }

  const loginUrl = auth.loginUrl || baseUrl;
  console.log(`[audit-engine] Smart login: Navigating to ${loginUrl}`);
  
  await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1000); // Wait for dynamic content

  let usernameField = null;
  let passwordField = null;
  let submitButton = null;

  // ═══════════════════════════════════════════════════════════════════════════
  // STEP 1: Try AI-powered login detection first
  // ═══════════════════════════════════════════════════════════════════════════
  if (aiRemediation && aiRemediation.isLLMConfigured()) {
    console.log('[audit-engine] 🤖 Using AI to detect login form elements...');
    
    try {
      // Get page HTML for AI analysis
      const pageHtml = await page.content();
      const aiResult = await aiRemediation.detectLoginElements(pageHtml);
      
      if (aiResult && aiResult.confidence > 0.5) {
        console.log(`[audit-engine] AI detection confidence: ${(aiResult.confidence * 100).toFixed(0)}%`);
        console.log(`[audit-engine] AI reasoning: ${aiResult.reasoning}`);
        
        // Validate AI-suggested selectors
        if (aiResult.usernameSelector) {
          try {
            const el = await page.$(aiResult.usernameSelector);
            if (el && await el.isVisible()) {
              usernameField = aiResult.usernameSelector;
              console.log(`[audit-engine] ✓ AI username selector valid: ${usernameField}`);
            }
          } catch (e) { /* selector invalid */ }
        }
        
        if (aiResult.passwordSelector) {
          try {
            const el = await page.$(aiResult.passwordSelector);
            if (el && await el.isVisible()) {
              passwordField = aiResult.passwordSelector;
              console.log(`[audit-engine] ✓ AI password selector valid: ${passwordField}`);
            }
          } catch (e) { /* selector invalid */ }
        }
        
        if (aiResult.submitSelector) {
          try {
            const el = await page.$(aiResult.submitSelector);
            if (el && await el.isVisible()) {
              submitButton = aiResult.submitSelector;
              console.log(`[audit-engine] ✓ AI submit selector valid: ${submitButton}`);
            }
          } catch (e) { /* selector invalid */ }
        }
      }
    } catch (err) {
      console.log('[audit-engine] AI detection failed, falling back to pattern matching:', err.message);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STEP 2: Fall back to pattern matching for any missing selectors
  // ═══════════════════════════════════════════════════════════════════════════
  if (!usernameField || !passwordField) {
    console.log('[audit-engine] Using pattern matching for login detection...');
    
    // ── Auto-detect username/email field ──────────────────────────────────
    if (!usernameField) {
      const usernameSelectors = [
        'input[type="email"]',
        'input[type="text"]',
        'input[name="email"]',
        'input[name="username"]',
        'input[name="user"]',
        'input[name="login"]',
        'input[name="userId"]',
        'input[name="user_id"]',
        'input[name="emailAddress"]',
        'input[name="loginId"]',
        'input[id*="email" i]',
        'input[id*="user" i]',
        'input[id*="login" i]',
        'input[placeholder*="email" i]',
        'input[placeholder*="user" i]',
        'input[placeholder*="login" i]',
        'input[aria-label*="email" i]',
        'input[aria-label*="user" i]',
        'input[autocomplete="email"]',
        'input[autocomplete="username"]',
      ];
      
      for (const selector of usernameSelectors) {
        try {
          const el = await page.$(selector);
          if (el && await el.isVisible()) {
            usernameField = selector;
            console.log(`[audit-engine] Pattern match - username: ${selector}`);
            break;
          }
        } catch (e) { /* continue */ }
      }
    }

    // ── Auto-detect password field ────────────────────────────────────────
    if (!passwordField) {
      const passwordSelectors = [
        'input[type="password"]',
        'input[name="password"]',
        'input[name="pass"]',
        'input[name="pwd"]',
        'input[id*="password" i]',
        'input[id*="pass" i]',
        'input[placeholder*="password" i]',
        'input[aria-label*="password" i]',
        'input[autocomplete="current-password"]',
      ];
      
      for (const selector of passwordSelectors) {
        try {
          const el = await page.$(selector);
          if (el && await el.isVisible()) {
            passwordField = selector;
            console.log(`[audit-engine] Pattern match - password: ${selector}`);
            break;
          }
        } catch (e) { /* continue */ }
      }
    }
  }

  // ── Auto-detect submit button (if not found by AI) ────────────────────
  if (!submitButton) {
    const submitSelectors = [
      'button[type="submit"]',
      'input[type="submit"]',
      'button:has-text("Log in")',
      'button:has-text("Login")',
      'button:has-text("Sign in")',
      'button:has-text("Sign In")',
      'button:has-text("Submit")',
      'button:has-text("Continue")',
      'button:has-text("Enter")',
      'button[id*="login" i]',
      'button[id*="signin" i]',
      'button[id*="submit" i]',
      'button[name*="login" i]',
      'button[aria-label*="log in" i]',
      'button[aria-label*="sign in" i]',
      'form button',
      '[role="button"]:has-text("Log in")',
      '[role="button"]:has-text("Sign in")',
    ];
    
    for (const selector of submitSelectors) {
      try {
        const el = await page.$(selector);
        if (el && await el.isVisible()) {
          submitButton = selector;
          console.log(`[audit-engine] Pattern match - submit: ${selector}`);
          break;
        }
      } catch (e) { /* continue */ }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STEP 3: Perform login if we found the required fields
  // ═══════════════════════════════════════════════════════════════════════════
  if (usernameField && passwordField) {
    console.log('[audit-engine] ✓ Login form detected, filling credentials...');
    
    try {
      // Clear and fill username
      await page.click(usernameField);
      await page.fill(usernameField, '');
      await page.fill(usernameField, auth.username);
      
      // Clear and fill password
      await page.click(passwordField);
      await page.fill(passwordField, '');
      await page.fill(passwordField, auth.password);
      
      // Submit the form
      if (submitButton) {
        console.log('[audit-engine] Clicking submit button...');
        await page.click(submitButton);
      } else {
        console.log('[audit-engine] No submit button found, pressing Enter...');
        await page.press(passwordField, 'Enter');
      }
      
      // Wait for navigation
      try {
        await page.waitForNavigation({ waitUntil: 'networkidle', timeout: 15000 });
      } catch (e) {
        // Navigation might not happen if it's a SPA
        await page.waitForTimeout(3000);
      }
      
      // Verify login success if indicator provided
      if (auth.successIndicator) {
        try {
          await page.waitForSelector(auth.successIndicator, { timeout: 10000 });
          console.log('[audit-engine] ✓ Login success verified!');
        } catch (e) {
          console.log('[audit-engine] ⚠ Warning: Success indicator not found, login may have failed');
        }
      } else {
        console.log('[audit-engine] Login attempt completed (no success indicator to verify)');
      }
      
    } catch (err) {
      console.error('[audit-engine] Login error:', err.message);
    }
  } else {
    console.log('[audit-engine] ✗ Could not detect login form:');
    console.log(`  - Username field: ${usernameField ? 'found' : 'NOT FOUND'}`);
    console.log(`  - Password field: ${passwordField ? 'found' : 'NOT FOUND'}`);
  }
}

/**
 * Crawl pages up to a certain depth
 * Starts from the current page (preserving auth state) and discovers linked pages
 * Works for both authenticated and non-authenticated sites
 */
async function crawlPages(page, baseUrl, maxDepth, visited = new Set()) {
  console.log(`[crawlPages] Starting with baseUrl: ${baseUrl}, maxDepth: ${maxDepth}`);
  
  // Normalize the baseUrl - remove trailing hash/fragments
  const normalizedBase = baseUrl.split('#')[0].replace(/\/$/, '');
  
  // Check if we're already on a real page (after auth redirect) or need to navigate
  const currentUrl = page.url();
  const isOnRealPage = currentUrl && currentUrl !== 'about:blank' && !currentUrl.startsWith('chrome:');
  
  // For authenticated sites: start from current page (post-login redirect)
  // For non-authenticated sites: start from baseUrl
  let startUrl = isOnRealPage ? currentUrl : normalizedBase;
  startUrl = startUrl.split('#')[0]; // Remove any hash fragments
  
  const needsFirstNavigation = !isOnRealPage;
  
  console.log(`[audit-engine] Starting crawl from: ${startUrl} (current: ${currentUrl}, needsNav: ${needsFirstNavigation})`);
  
  const urls = [startUrl];
  const toVisit = [{ url: startUrl, depth: 0, needsNavigation: needsFirstNavigation }];
  visited.add(startUrl);
  visited.add(startUrl + '/'); // Also mark with trailing slash variant
  
  // If we started from a redirected page (auth), also mark baseUrl as visited 
  // to avoid going back to login page
  if (isOnRealPage && startUrl !== normalizedBase) {
    visited.add(normalizedBase);
    visited.add(normalizedBase + '/');
    console.log(`[audit-engine] Marked login page as visited: ${normalizedBase}`);
  }

  while (toVisit.length > 0) {
    const { url, depth, needsNavigation } = toVisit.shift();

    if (depth >= maxDepth) continue;

    try {
      // Only navigate if we're not already on this page
      if (needsNavigation) {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        // Wait a bit more for dynamic content to load
        await page.waitForTimeout(2000);
      }
      
      // Get all links on the page - improved link discovery
      const links = await page.evaluate((base) => {
        const baseUrl = new URL(base);
        const foundLinks = new Set();
        
        // Get links from <a> tags
        document.querySelectorAll('a[href]').forEach(a => {
          try {
            // a.href is already the resolved absolute URL
            const href = a.href;
            if (!href) return;
            
            const url = new URL(href);
            // Only include same-origin links, exclude common non-page resources
            if (url.origin === baseUrl.origin) {
              const cleanUrl = url.href.split('#')[0]; // Remove fragments
              // Skip resource files
              if (!/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|pdf|zip|doc|docx|xls|xlsx)$/i.test(cleanUrl)) {
                foundLinks.add(cleanUrl);
              }
            }
          } catch {}
        });
        
        // Also check for links in onclick handlers or data attributes (common in SPAs)
        document.querySelectorAll('[data-href], [data-url], [data-link]').forEach(el => {
          try {
            const href = el.dataset.href || el.dataset.url || el.dataset.link;
            if (href) {
              const url = new URL(href, base);
              if (url.origin === baseUrl.origin) {
                const cleanUrl = url.href.split('#')[0];
                if (!/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|pdf|zip|doc|docx|xls|xlsx)$/i.test(cleanUrl)) {
                  foundLinks.add(cleanUrl);
                }
              }
            }
          } catch {}
        });
        
        return Array.from(foundLinks);
      }, normalizedBase);

      console.log(`[audit-engine] Found ${links.length} links at depth ${depth} on ${url}`);
      if (links.length > 0) {
        console.log(`[audit-engine] Sample links: ${links.slice(0, 5).join(', ')}`);
      }

      for (const link of links) {
        // Normalize link for comparison
        const normalizedLink = link.replace(/\/$/, '');
        if (!visited.has(link) && !visited.has(normalizedLink) && !visited.has(link + '/')) {
          visited.add(link);
          visited.add(normalizedLink);
          urls.push(link);
          toVisit.push({ url: link, depth: depth + 1, needsNavigation: true });
        }
      }

    } catch (err) {
      console.log(`[audit-engine] Crawl error at ${url}: ${err.message}`);
    }

    // Limit total pages
    if (urls.length >= 50) {
      console.log('[audit-engine] Reached max page limit (50)');
      break;
    }
  }

  console.log(`[audit-engine] Crawl complete: discovered ${urls.length} pages`);
  return urls;
}

/**
 * Run axe-core on the current page
 */
async function runAxeOnPage(page, tags) {
  if (!axeSource) {
    console.error('[audit-engine] axe-core not loaded');
    return { violations: [], passes: [], incomplete: [], inapplicable: [] };
  }

  // Inject axe-core
  await page.evaluate(axeSource);

  // Run axe
  const results = await page.evaluate((runTags) => {
    return new Promise((resolve, reject) => {
      if (typeof axe === 'undefined') {
        reject(new Error('axe is not defined'));
        return;
      }
      axe.run(document, {
        runOnly: {
          type: 'tag',
          values: runTags,
        },
      }).then(resolve).catch(reject);
    });
  }, tags);

  return results;
}

/**
 * AI-Powered Crawl - Uses LLM to intelligently discover and prioritize pages
 * Analyzes page structure, navigation menus, and content to find important pages
 */
async function aiPoweredCrawl(page, baseUrl, maxDepth, visited = new Set()) {
  console.log(`[aiPoweredCrawl] Starting with baseUrl: ${baseUrl}, maxDepth: ${maxDepth}`);
  console.log('[audit-engine] Starting AI-powered crawl...');
  
  // Normalize the baseUrl
  const normalizedBase = baseUrl.split('#')[0].replace(/\/$/, '');
  
  // Check current page state
  const currentUrl = page.url();
  const isOnRealPage = currentUrl && currentUrl !== 'about:blank' && !currentUrl.startsWith('chrome:');
  
  let startUrl = isOnRealPage ? currentUrl : normalizedBase;
  startUrl = startUrl.split('#')[0];
  
  const needsFirstNavigation = !isOnRealPage;
  
  console.log(`[audit-engine] AI crawl starting from: ${startUrl}`);
  
  const urls = [startUrl];
  const toVisit = [{ url: startUrl, depth: 0, needsNavigation: needsFirstNavigation }];
  visited.add(startUrl);
  visited.add(startUrl + '/');
  
  // Mark login page if we're post-auth
  if (isOnRealPage && startUrl !== normalizedBase) {
    visited.add(normalizedBase);
    visited.add(normalizedBase + '/');
  }

  while (toVisit.length > 0) {
    const { url, depth, needsNavigation } = toVisit.shift();

    if (depth >= maxDepth) continue;

    try {
      if (needsNavigation) {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(2000);
      }
      
      // Try to expand any hamburger menus to reveal navigation links
      try {
        const hamburgerSelectors = [
          '.bm-burger-button', '#react-burger-menu-btn', '.hamburger', 
          '.menu-toggle', '[aria-label="Open Menu"]', '.nav-toggle',
          'button[class*="burger"]', 'button[class*="menu"]'
        ];
        for (const sel of hamburgerSelectors) {
          const btn = await page.$(sel);
          if (btn) {
            console.log(`[audit-engine] Found hamburger menu: ${sel}, clicking to expand...`);
            await btn.click();
            await page.waitForTimeout(500);
            break;
          }
        }
      } catch (menuErr) {
        // Ignore menu expansion errors
      }
      
      // Extract page structure for AI analysis
      const pageData = await page.evaluate((base) => {
        const baseUrl = new URL(base);
        const seenHrefs = new Set();
        
        const extractHref = (a) => {
          if (!a || !a.href) return null;
          try {
            const linkUrl = new URL(a.href);
            if (linkUrl.origin !== baseUrl.origin) return null;
            const cleanUrl = a.href.split('#')[0];
            if (/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|pdf|zip|doc|docx|xls|xlsx)$/i.test(cleanUrl)) return null;
            return cleanUrl;
          } catch { return null; }
        };
        
        // Get navigation elements - especially sidebar menus like SauceDemo's burger menu
        const navLinks = [];
        const navSelectors = [
          'nav a', '[role="navigation"] a', 'header a', '.nav a', '.menu a', '.navigation a',
          '.bm-menu a', '.bm-item-list a', '.bm-menu-wrap a', // React burger menu
          '.sidebar a', '.side-menu a', '#menu a', '.drawer a', // Common sidebar patterns
          '[class*="sidebar"] a', '[class*="drawer"] a', '[class*="menu"] a'
        ];
        document.querySelectorAll(navSelectors.join(', ')).forEach(a => {
          const href = extractHref(a);
          if (href && !seenHrefs.has(href)) {
            seenHrefs.add(href);
            navLinks.push({
              href,
              text: a.textContent?.trim() || '',
              ariaLabel: a.getAttribute('aria-label') || ''
            });
          }
        });
        
        // Get main content links - expanded selectors for product pages, cards, etc.
        const contentLinks = [];
        const contentSelectors = [
          'main a', 'article a', '.content a', '[role="main"] a',
          '.inventory_item a', 'a.inventory_item_name', '.inventory_item_label a', // SauceDemo
          '.inventory_item_img a', '.inventory_details a', // SauceDemo detail links
          '.product a', '.card a', '.item a', '.product-item a',
          '[data-test] a', '[data-testid] a' // Test attribute links
        ];
        document.querySelectorAll(contentSelectors.join(', ')).forEach(a => {
          const href = extractHref(a);
          if (href && !seenHrefs.has(href)) {
            seenHrefs.add(href);
            contentLinks.push({
              href,
              text: a.textContent?.trim() || '',
              context: a.closest('section, article, div')?.querySelector('h1, h2, h3, .inventory_item_name')?.textContent?.trim() || ''
            });
          }
        });
        
        // Get footer links (often important pages like About, Contact, Privacy)
        const footerLinks = [];
        document.querySelectorAll('footer a, [role="contentinfo"] a').forEach(a => {
          const href = extractHref(a);
          if (href && !seenHrefs.has(href)) {
            seenHrefs.add(href);
            footerLinks.push({
              href,
              text: a.textContent?.trim() || ''
            });
          }
        });
        
        // Get ALL links on page - very thorough
        const allLinks = [];
        document.querySelectorAll('a[href]').forEach(a => {
          const href = extractHref(a);
          if (href && !seenHrefs.has(href)) {
            seenHrefs.add(href);
            allLinks.push(href);
          }
        });
        
        // SauceDemo-specific: Find clickable inventory items that use JS routing
        // These items have data-test attributes and navigate to inventory-item.html?id=X
        const clickableItems = [];
        document.querySelectorAll('.inventory_item, .inventory_item_name, .inventory_item_img, [data-test*="item"]').forEach(el => {
          // Check for onclick or data attributes that might contain routing info
          const itemId = el.closest('.inventory_item')?.querySelector('[data-test]')?.getAttribute('data-test')?.match(/item-(\d+)/)?.[1];
          if (itemId) {
            const href = `${baseUrl.origin}/inventory-item.html?id=${itemId}`;
            if (!seenHrefs.has(href)) {
              seenHrefs.add(href);
              clickableItems.push(href);
            }
          }
        });
        
        // Also check for any elements with data-test that look like product links
        document.querySelectorAll('[data-test]').forEach(el => {
          const dataTest = el.getAttribute('data-test') || '';
          const match = dataTest.match(/item-(\d+)-(title-link|img-link)/);
          if (match) {
            const href = `${baseUrl.origin}/inventory-item.html?id=${match[1]}`;
            if (!seenHrefs.has(href)) {
              seenHrefs.add(href);
              clickableItems.push(href);
            }
          }
        });
        
        // Get page title and meta description for context
        const title = document.title || '';
        const metaDesc = document.querySelector('meta[name="description"]')?.content || '';
        
        // Debug: list all hrefs found
        const debugAllHrefs = Array.from(document.querySelectorAll('a[href]')).map(a => a.href).slice(0, 20);
        
        return {
          title,
          metaDesc,
          navLinks: navLinks.slice(0, 30),
          contentLinks: contentLinks.slice(0, 20),
          footerLinks: footerLinks.slice(0, 15),
          allLinks,
          clickableItems,
          debugAllHrefs
        };
      }, normalizedBase);

      console.log(`[audit-engine] AI analyzing page: ${url}`);
      console.log(`[audit-engine] Page data: title="${pageData.title}", nav=${pageData.navLinks.length}, content=${pageData.contentLinks.length}, footer=${pageData.footerLinks.length}, all=${pageData.allLinks.length}, clickable=${pageData.clickableItems?.length || 0}`);
      console.log(`[audit-engine] Debug all hrefs on page: ${pageData.debugAllHrefs.join(', ')}`);
      if (pageData.navLinks.length > 0) {
        console.log(`[audit-engine] Nav links: ${pageData.navLinks.map(l => l.href).join(', ')}`);
      }
      if (pageData.contentLinks.length > 0) {
        console.log(`[audit-engine] Content links: ${pageData.contentLinks.map(l => l.href).join(', ')}`);
      }
      if (pageData.clickableItems?.length > 0) {
        console.log(`[audit-engine] Clickable items (JS routing): ${pageData.clickableItems.join(', ')}`);
      }
      console.log(`[audit-engine] Found: ${pageData.navLinks.length} nav, ${pageData.contentLinks.length} content, ${pageData.footerLinks.length} footer links`);

      // Use AI to prioritize and select pages
      let prioritizedLinks = [];
      
      if (llm && pageData.allLinks.length > 0) {
        try {
          const systemPrompt = `You are an intelligent web crawler for accessibility testing. Your job is to analyze page structure and select the most important pages to audit for accessibility compliance.`;
          
          const userPrompt = `Analyze the following page structure and return a JSON array of URLs to crawl, prioritized by importance for accessibility testing.

Current Page: ${url}
Page Title: ${pageData.title}
Page Description: ${pageData.metaDesc}

Navigation Links:
${pageData.navLinks.map(l => `- ${l.text}: ${l.href}`).join('\n')}

Content Links:
${pageData.contentLinks.map(l => `- ${l.text} (${l.context}): ${l.href}`).join('\n')}

Footer Links:
${pageData.footerLinks.map(l => `- ${l.text}: ${l.href}`).join('\n')}

Total unique links found: ${pageData.allLinks.length}

INSTRUCTIONS:
1. Prioritize pages that are likely to have diverse UI components (forms, tables, modals)
2. Include main navigation pages (Home, About, Contact, Services, Products)
3. Include pages likely to have accessibility issues (forms, media, interactive elements)
4. Exclude duplicate pages (same content with different URLs)
5. Exclude utility pages (login, logout, cart, checkout) unless specifically needed
6. Return at most 15 high-priority URLs

Return ONLY a JSON array of URLs, no explanation:
["url1", "url2", ...]`;

          const response = await llm.generate(systemPrompt, userPrompt, { temperature: 0.3 });
          
          // Parse the JSON response
          try {
            // Extract JSON array from response
            const jsonMatch = response.match(/\[[\s\S]*\]/);
            if (jsonMatch) {
              prioritizedLinks = JSON.parse(jsonMatch[0]);
              console.log(`[audit-engine] AI selected ${prioritizedLinks.length} priority pages`);
            }
          } catch (parseErr) {
            console.log('[audit-engine] AI response parsing failed, using fallback');
          }
        } catch (aiErr) {
          console.log(`[audit-engine] AI analysis failed: ${aiErr.message}`);
        }
      }
      
      // Fallback: if AI didn't return enough results, supplement with heuristic approach
      // Use heuristics if AI returned 0 or very few results (< 3)
      if (prioritizedLinks.length < 3) {
        console.log(`[audit-engine] AI returned ${prioritizedLinks.length} links, supplementing with heuristics...`);
        // Priority: nav links > content links > footer links > all links
        const seenUrls = new Set(prioritizedLinks);
        const addUnique = (links) => {
          links.forEach(l => {
            const href = typeof l === 'string' ? l : l.href;
            if (href && !seenUrls.has(href)) {
              seenUrls.add(href);
              prioritizedLinks.push(href);
            }
          });
        };
        
        addUnique(pageData.navLinks);
        addUnique(pageData.contentLinks);
        addUnique(pageData.footerLinks);
        addUnique(pageData.clickableItems || []); // SauceDemo-style JS routing items
        addUnique(pageData.allLinks);
        
        // Limit to 15 per page
        prioritizedLinks = prioritizedLinks.slice(0, 15);
        console.log(`[audit-engine] After heuristic supplement: ${prioritizedLinks.length} links`);
      }
      
      // Log all discovered links for debugging
      console.log(`[audit-engine] Links to crawl from ${url}:`, prioritizedLinks.slice(0, 5).join(', ') + (prioritizedLinks.length > 5 ? `... (${prioritizedLinks.length} total)` : ''));

      // Add prioritized links to crawl queue
      for (const link of prioritizedLinks) {
        const normalizedLink = link.replace(/\/$/, '');
        if (!visited.has(link) && !visited.has(normalizedLink) && !visited.has(link + '/')) {
          visited.add(link);
          visited.add(normalizedLink);
          urls.push(link);
          toVisit.push({ url: link, depth: depth + 1, needsNavigation: true });
        }
      }

    } catch (err) {
      console.log(`[audit-engine] AI crawl error at ${url}: ${err.message}`);
    }

    // Limit total pages
    if (urls.length >= 50) {
      console.log('[audit-engine] Reached max page limit (50)');
      break;
    }
  }

  console.log(`[audit-engine] AI crawl complete: discovered ${urls.length} pages`);
  return urls;
}

module.exports = {
  runAccessibilityAudit,
  handleAuthentication,
  handleSmartLogin,
  crawlPages,
  aiPoweredCrawl,
  runAxeOnPage,
};
