const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const PASSWORD = 'cynergy2026£';
const OUTPUT_DIR = '/Users/s.sathyanathan/Accessibility/Acces_XI 2/audit-2026-03-31_13-37-45';
const AXE_PATH = path.join(__dirname, 'node_modules/axe-core/axe.min.js');
const axeSource = fs.readFileSync(AXE_PATH, 'utf8');

const PAGES = [
  { url: 'https://loquacious-melba-cd77d6.netlify.app/', slug: 'home' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/property-finance//property-financing', slug: 'property-financing' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/property-finance//business-lending', slug: 'business-lending' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/property-finance//loan-completions-property-finance', slug: 'loan-completions-property-finance' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/about-us//news', slug: 'news' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/private-banking//meet-the-private-banking-team', slug: 'meet-the-private-banking-team' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/business//business-current-account', slug: 'business-current-account' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance', slug: 'cynergy-business-finance' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//finance-solutions', slug: 'finance-solutions' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completions', slug: 'deal-completions' },
  { url: 'https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completion', slug: 'deal-completion' },
];

async function runAxe(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }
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
          html: n.html.substring(0, 200),
          failureSummary: n.failureSummary ? n.failureSummary.substring(0, 300) : '',
          target: n.target ? n.target.join(', ') : ''
        }))
      })),
      passes: r.passes.length,
      incomplete: r.incomplete.length,
      inapplicable: r.inapplicable.length
    };
  });
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });

  // Strip CSP on all HTML responses only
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

  // Authenticate
  console.log('Authenticating...');
  await page.goto('https://loquacious-melba-cd77d6.netlify.app/');
  const pageTitle = await page.title();
  if (pageTitle === 'Password Protection' || (await page.$('input[placeholder="Password"]'))) {
    await page.fill('input[placeholder="Password"]', PASSWORD);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
      page.click('button.button, button:has-text("Submit"), button')
    ]);
  }
  console.log('Authenticated. Starting audit...\n');

  const allResults = [];

  for (const { url, slug } of PAGES) {
    console.log(`Auditing: ${url}`);
    try {
      await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 });
      await page.waitForTimeout(1500); // let dynamic content settle

      const title = await page.title();
      const axeResult = await runAxe(page);

      allResults.push({
        url,
        slug,
        title,
        ...axeResult
      });

      console.log(`  Violations: ${axeResult.violations.length} | Passes: ${axeResult.passes} | Incomplete: ${axeResult.incomplete}`);
    } catch (err) {
      console.error(`  ERROR on ${url}: ${err.message}`);
      allResults.push({ url, slug, title: 'ERROR', violations: [], passes: 0, incomplete: 0, error: err.message });
    }
  }

  await browser.close();

  const outFile = path.join(OUTPUT_DIR, 'axe-results.json');
  fs.writeFileSync(outFile, JSON.stringify(allResults, null, 2));
  console.log(`\nAxe results saved to: ${outFile}`);
})();
