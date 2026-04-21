/**
 * Accessibility Audit Engine
 * Uses Playwright + axe-core for WCAG compliance testing
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

// Path to axe-core library
const AXE_PATH = path.join(__dirname, '..', '..', '..', 'Accessibility', 'node_modules', 'axe-core', 'axe.min.js');

/**
 * Run accessibility audit on a website
 * @param {Object} config - Audit configuration
 * @param {string} config.baseUrl - Base URL to audit
 * @param {string[]} config.axeTags - axe-core tags to test (e.g., ['wcag2a', 'wcag2aa'])
 * @param {string} config.scanMode - 'single' or 'crawl'
 * @param {string[]} config.pagePaths - Specific paths to audit (optional)
 * @param {number} config.crawlDepth - Max crawl depth for multi-page mode
 * @param {Object} config.auth - Authentication configuration
 * @param {Object} config.customHeaders - Custom HTTP headers
 * @param {number} config.waitTime - Wait time for dynamic content (ms)
 * @param {Object} config.viewport - { width, height }
 * @param {string} config.outputDir - Directory to save results
 * @returns {Promise<Object>} Audit results
 */
async function runAccessibilityAudit(config) {
  const {
    baseUrl,
    axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
    scanMode = 'single',
    pagePaths = [],
    crawlDepth = 2,
    auth = { type: 'none' },
    customHeaders = {},
    waitTime = 1500,
    viewport = { width: 1280, height: 720 },
    outputDir,
  } = config;

  // Load axe-core source
  let axeSource;
  if (fs.existsSync(AXE_PATH)) {
    axeSource = fs.readFileSync(AXE_PATH, 'utf8');
  } else {
    // Fallback: try to load from local node_modules
    const localAxePath = path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js');
    if (fs.existsSync(localAxePath)) {
      axeSource = fs.readFileSync(localAxePath, 'utf8');
    } else {
      throw new Error('axe-core library not found. Please install axe-core package.');
    }
  }

  // Launch browser
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport,
    extraHTTPHeaders: customHeaders,
  });

  // Strip CSP headers to allow axe-core injection
  await context.route('**/*', async (route) => {
    try {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      delete headers['content-security-policy'];
      delete headers['content-security-policy-report-only'];
      await route.fulfill({ response, headers });
    } catch {
      await route.continue();
    }
  });

  const page = await context.newPage();
  const results = { pages: [] };

  try {
    // Handle authentication
    await handleAuthentication(page, baseUrl, auth);

    // Determine pages to audit
    let pagesToAudit = [];

    if (scanMode === 'single') {
      pagesToAudit = [baseUrl];
      if (pagePaths.length > 0) {
        pagesToAudit = pagePaths.map(p => new URL(p, baseUrl).href);
      }
    } else {
      // Crawl mode: discover pages
      pagesToAudit = await crawlPages(page, baseUrl, crawlDepth, pagePaths);
    }

    console.log(`[accessibility] Auditing ${pagesToAudit.length} pages...`);

    // Audit each page
    for (const url of pagesToAudit) {
      console.log(`[accessibility] Auditing: ${url}`);
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
        await page.waitForTimeout(waitTime);

        const title = await page.title();
        const axeResult = await runAxeOnPage(page, axeSource, axeTags);

        results.pages.push({
          url,
          title,
          violations: axeResult.violations,
          passes: axeResult.passes,
          incomplete: axeResult.incomplete,
          inapplicable: axeResult.inapplicable,
        });

        console.log(`[accessibility]   ✓ ${axeResult.violations.length} violations, ${axeResult.passes} passed`);
      } catch (err) {
        console.error(`[accessibility]   ✗ Error on ${url}: ${err.message}`);
        results.pages.push({
          url,
          title: 'ERROR',
          violations: [],
          passes: 0,
          incomplete: 0,
          inapplicable: 0,
          error: err.message,
        });
      }
    }

    // Save raw results
    if (outputDir) {
      const rawResultsPath = path.join(outputDir, 'axe-results.json');
      fs.writeFileSync(rawResultsPath, JSON.stringify(results, null, 2));
    }

  } finally {
    await browser.close();
  }

  return results;
}

/**
 * Handle different authentication types
 */
async function handleAuthentication(page, baseUrl, auth) {
  switch (auth.type) {
    case 'none':
      // No authentication needed
      break;

    case 'password':
      // Simple password protection (e.g., Netlify)
      console.log('[accessibility] Authenticating with password...');
      await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30000 });
      
      // Try common password field selectors
      const passwordSelectors = [
        'input[placeholder="Password"]',
        'input[type="password"]',
        'input[name="password"]',
      ];
      
      for (const selector of passwordSelectors) {
        const input = await page.$(selector);
        if (input) {
          await input.fill(auth.password);
          const submitBtn = await page.$('button[type="submit"], button:has-text("Submit"), button:has-text("Enter")');
          if (submitBtn) {
            await Promise.all([
              page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
              submitBtn.click(),
            ]);
          }
          break;
        }
      }
      console.log('[accessibility] Password authentication complete');
      break;

    case 'cookie':
      // Set cookies before navigation
      console.log('[accessibility] Setting authentication cookies...');
      const cookies = (auth.cookies || []).map(c => ({
        name: c.name,
        value: c.value,
        domain: c.domain || new URL(baseUrl).hostname,
        path: c.path || '/',
      }));
      await page.context().addCookies(cookies);
      break;

    case 'oauth':
      // Set authorization header
      console.log('[accessibility] Setting OAuth token...');
      const headerName = auth.headerName || 'Authorization';
      const tokenValue = auth.tokenType === 'Basic' 
        ? `Basic ${auth.token}` 
        : `Bearer ${auth.token}`;
      
      await page.context().setExtraHTTPHeaders({
        [headerName]: tokenValue,
      });
      break;

    case 'custom':
      // Custom login flow
      console.log('[accessibility] Performing custom login...');
      await page.goto(auth.loginUrl, { waitUntil: 'networkidle', timeout: 30000 });
      
      // Fill username
      if (auth.usernameSelector) {
        await page.fill(auth.usernameSelector, auth.username);
      }
      
      // Fill password
      if (auth.passwordSelector) {
        await page.fill(auth.passwordSelector, auth.password);
      }
      
      // Submit
      if (auth.submitSelector) {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
          page.click(auth.submitSelector),
        ]);
      }
      
      // Verify login success
      if (auth.successIndicator) {
        try {
          await page.waitForSelector(auth.successIndicator, { timeout: 10000 });
          console.log('[accessibility] Custom login successful');
        } catch {
          console.warn('[accessibility] Could not verify login success');
        }
      }
      break;
  }
}

/**
 * Crawl pages starting from base URL
 */
async function crawlPages(page, baseUrl, maxDepth, restrictToPaths = []) {
  const visited = new Set();
  const toVisit = [{ url: baseUrl, depth: 0 }];
  const baseHostname = new URL(baseUrl).hostname;

  while (toVisit.length > 0) {
    const { url, depth } = toVisit.shift();
    
    if (visited.has(url) || depth > maxDepth) continue;
    visited.add(url);

    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      
      // Find all links on the page
      const links = await page.$$eval('a[href]', (anchors, hostname) => {
        return anchors
          .map(a => a.href)
          .filter(href => {
            try {
              const u = new URL(href);
              return u.hostname === hostname && !href.includes('#');
            } catch {
              return false;
            }
          });
      }, baseHostname);

      // Add new links to visit
      for (const link of links) {
        if (!visited.has(link) && depth < maxDepth) {
          // If restrictToPaths is specified, only add matching URLs
          if (restrictToPaths.length > 0) {
            const pathname = new URL(link).pathname;
            if (restrictToPaths.some(p => pathname.startsWith(p))) {
              toVisit.push({ url: link, depth: depth + 1 });
            }
          } else {
            toVisit.push({ url: link, depth: depth + 1 });
          }
        }
      }
    } catch (err) {
      console.warn(`[accessibility] Could not crawl ${url}: ${err.message}`);
    }
  }

  return Array.from(visited);
}

/**
 * Run axe-core on a page
 */
async function runAxeOnPage(page, axeSource, tags) {
  // Inject axe-core
  await page.evaluate(axeSource);

  // Run axe
  const result = await page.evaluate(async (runTags) => {
    const r = await window.axe.run(document, {
      runOnly: { type: 'tag', values: runTags },
    });

    return {
      violations: r.violations.map(v => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        wcagTags: v.tags.filter(t => t.startsWith('wcag') || t.startsWith('best-practice')),
        nodeCount: v.nodes.length,
        nodeDetails: v.nodes.slice(0, 5).map(n => ({
          html: n.html ? n.html.substring(0, 300) : '',
          failureSummary: n.failureSummary ? n.failureSummary.substring(0, 500) : '',
          target: n.target ? n.target.join(', ') : '',
        })),
      })),
      passes: r.passes.length,
      incomplete: r.incomplete.length,
      inapplicable: r.inapplicable.length,
    };
  }, tags);

  return result;
}

module.exports = { runAccessibilityAudit };
