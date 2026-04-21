const fs = require('fs');
const path = require('path');

const outputDir = path.join(__dirname, 'audit-2026-03-31_13-37-45');
const axeData = JSON.parse(fs.readFileSync(path.join(outputDir, 'axe-results.json'), 'utf8'));

// Map axe rule IDs to WCAG SCs and POUR
const ruleMap = {
  'button-name':    { wcag: '4.1.2',          pour: 'robust',       severity: 'critical' },
  'link-name':      { wcag: '2.4.4 / 4.1.2',  pour: 'operable',     severity: 'serious' },
  'color-contrast': { wcag: '1.4.3',           pour: 'perceivable',  severity: 'serious' },
  'empty-heading':  { wcag: '2.4.6',           pour: 'operable',     severity: 'minor' },
  'heading-order':  { wcag: '1.3.1',           pour: 'perceivable',  severity: 'moderate' },
  'landmark-unique':{ wcag: '1.3.1 / 4.1.2',  pour: 'robust',       severity: 'moderate' },
};

function getPOUR(wcag) {
  if (!wcag) return 'robust';
  const n = parseFloat(wcag.split('/')[0].trim());
  if (n >= 1 && n < 2) return 'perceivable';
  if (n >= 2 && n < 3) return 'operable';
  if (n >= 3 && n < 4) return 'understandable';
  return 'robust';
}

// Define all per-page data
const pageData = [
  {
    path: '/', title: 'Homepage', h1Count: 0, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search" to the input element' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search" to the button' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search" to the button' },
      { title: 'Carousel dot (active) has no accessible label', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Go to slide 1"' },
      { title: 'Carousel dot (inactive) has no accessible label', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Go to slide 2"' },
      { title: 'Link text "here" (maintenance notice) is non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Replace with descriptive text e.g. "Read more about planned maintenance"' },
      { title: 'Link text "here" (FSCS footer) is non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Replace with descriptive text e.g. "FSCS protection details"' },
      { title: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Replace with "Visit the Money Advice Service"' },
      { title: 'No <h1> heading present on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Add a descriptive h1 (can be visually hidden if design requires)' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link as first focusable element' },
      { title: 'Duplicate SVG id attribute: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Generate unique IDs for each inline SVG instance' },
    ]
  },
  {
    path: '/property-finance//property-financing', title: 'Property Financing', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/property-finance//business-lending', title: 'Business Lending', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h2 → h4: "Combined receivables and business assets"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change accordion headings to h3' },
      { title: 'Heading jump h2 → h4: "Interest cost" (accordion)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change accordion headings to h3' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/property-finance//loan-completions-property-finance', title: 'Loan Completions – Property Finance', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Data table has no <th> header cells', wcag: '1.3.1', severity: 'serious', pour: 'perceivable', fix: 'Add <th scope="col"> headers to the deal sheet table' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/about-us//news', title: 'News', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h2 → h4: "A relationship bank in the digital age"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change featured news card title to h3' },
      { title: 'Heading jump h2 → h4: "Intermediaries" (footer)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change footer section headings to h3' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/private-banking//meet-the-private-banking-team', title: 'Meet the Private Banking Team', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h1 → h3: "Liam Hutchings" (employee card names)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change employee card name headings to h2' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/business//business-current-account', title: 'Business Current Account', h1Count: 2, consoleErrors: 7,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG IDs: clip0_2167_39036, clip0_957_31025', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h2 → h4: "Ready to get started?" (mid-page banner)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'Heading jump h2 → h4: "What\'s the Cynergy Business Current Account?" (accordion)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change accordion headings to h3' },
      { title: 'Heading jump h2 → h4: "A team that knows your business" (card slider)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'Heading jump h2 → h4: "Apply in minutes"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'Heading jump h2 → h4: accordion heading (possible duplicate rendered)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Deduplicate accordion content; use h3' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/cynergy-business-finance', title: 'Cynergy Business Finance (Homepage)', h1Count: 0, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG IDs: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h2 → h4: "Combined receivables and business assets"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'No <h1> heading present on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Add a page-level <h1> heading' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
    ]
  },
  {
    path: '/cynergy-business-finance//finance-solutions', title: 'Finance Solutions', h1Count: 2, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG IDs: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: '13 empty <h4> accordion heading elements (empty-heading)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Remove empty headings; use h3 with visible text' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Two <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1> per page' },
    ]
  },
  {
    path: '/cynergy-business-finance//deal-completions', title: 'Deal Completions (CBF)', h1Count: 4, consoleErrors: 0,
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG IDs: mask0_1361_46863, mask1_1361_46863, clip0_1361_46863', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'Heading jump h2 → h4: "Ready to get started?"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'Heading jump h2 → h4: "What\'s the Cynergy Business Current Account?"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h3' },
      { title: 'Heading jump h1 → h4: "A team that knows your business"', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Change to h2 or h3 with correct sequence' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
      { title: 'Four <h1> headings found on page', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Ensure only one <h1>; audit heading hierarchy' },
    ]
  },
  {
    path: '/cynergy-business-finance//deal-completion', title: 'Deal Completion (CBF – Broken Route)', h1Count: 0, consoleErrors: 0,
    note: '⚠ Page route is broken — renders the Cynergy Bank home shell with no main content',
    domIssues: [
      { title: 'Search input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'critical', pour: 'perceivable', fix: 'Add aria-label="Search"' },
      { title: 'Search close/toggle button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Close search"' },
      { title: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'critical', pour: 'robust', fix: 'Add aria-label="Open search"' },
      { title: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Link text "click here" non-descriptive', wcag: '2.4.4', severity: 'serious', pour: 'operable', fix: 'Use descriptive link text' },
      { title: 'Duplicate SVG id: clip0_2167_39036', wcag: '4.1.1', severity: 'serious', pour: 'robust', fix: 'Unique IDs for each SVG' },
      { title: 'No <h1> heading present (broken route — shell only)', wcag: '1.3.1', severity: 'moderate', pour: 'perceivable', fix: 'Fix broken route; add <h1>' },
      { title: 'No skip navigation link present', wcag: '2.4.1', severity: 'moderate', pour: 'operable', fix: 'Add "Skip to main content" link' },
    ]
  },
];

// Build axe findings map by slug
const axeBySlug = {};
axeData.forEach(p => { axeBySlug[p.slug] = p; });

const pathToSlug = {
  '/': 'home',
  '/property-finance//property-financing': 'property-financing',
  '/property-finance//business-lending': 'business-lending',
  '/property-finance//loan-completions-property-finance': 'loan-completions-property-finance',
  '/about-us//news': 'news',
  '/private-banking//meet-the-private-banking-team': 'meet-the-private-banking-team',
  '/business//business-current-account': 'business-current-account',
  '/cynergy-business-finance': 'cynergy-business-finance',
  '/cynergy-business-finance//finance-solutions': 'finance-solutions',
  '/cynergy-business-finance//deal-completions': 'deal-completions',
  '/cynergy-business-finance//deal-completion': 'deal-completion',
};

// Merge all issues per page
const pages = pageData.map(pd => {
  const axePage = axeBySlug[pathToSlug[pd.path]];
  const allIssues = [];

  // Add axe issues first
  if (axePage) {
    axePage.violations.forEach(v => {
      const rm = ruleMap[v.id] || { wcag: '—', pour: getPOUR(v.id), severity: v.impact };
      const nodeCount = v.nodes ? v.nodes.length : 1;
      const exampleHtml = v.nodes && v.nodes[0] ? v.nodes[0].html : '';
      allIssues.push({
        title: v.help + (nodeCount > 1 ? ` (${nodeCount} elements)` : ''),
        wcag: rm.wcag,
        severity: v.impact,
        pour: rm.pour,
        fix: v.helpUrl ? 'See: ' + v.helpUrl : 'Review axe-core rule: ' + v.id,
        source: 'axe-core',
        ruleId: v.id,
        exampleHtml: exampleHtml.substring(0, 120),
      });
    });
  }

  // Add DOM issues
  pd.domIssues.forEach(i => {
    allIssues.push({ ...i, source: 'dom' });
  });

  const sev = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  const pour = { perceivable: 0, operable: 0, understandable: 0, robust: 0 };
  allIssues.forEach(i => {
    if (sev[i.severity] !== undefined) sev[i.severity]++;
    if (pour[i.pour] !== undefined) pour[i.pour]++;
  });

  return {
    path: pd.path,
    title: pd.title,
    url: 'https://loquacious-melba-cd77d6.netlify.app' + pd.path,
    h1Count: pd.h1Count,
    consoleErrors: pd.consoleErrors || 0,
    note: pd.note || '',
    axeViolations: axePage ? axePage.violations.length : 0,
    axePasses: axePage ? axePage.passes : 0,
    axeIncomplete: axePage ? axePage.incomplete : 0,
    issues: allIssues,
    severity: sev,
    pour: pour,
  };
});

// Compute totals
const totals = {
  pages: pages.length,
  issues: pages.reduce((s, p) => s + p.issues.length, 0),
  severity: { critical: 0, serious: 0, moderate: 0, minor: 0 },
  pour: { perceivable: 0, operable: 0, understandable: 0, robust: 0 },
  axeViolations: pages.reduce((s, p) => s + p.axeViolations, 0),
  axePasses: pages.reduce((s, p) => s + p.axePasses, 0),
  axeIncomplete: pages.reduce((s, p) => s + p.axeIncomplete, 0),
};
pages.forEach(p => {
  ['critical','serious','moderate','minor'].forEach(k => totals.severity[k] += p.severity[k]);
  ['perceivable','operable','understandable','robust'].forEach(k => totals.pour[k] += p.pour[k]);
});

const jsonData = JSON.stringify({ pages, totals });

// Read template
const templatePath = path.join(__dirname, 'templates', 'dashboard.html');
let template = fs.readFileSync(templatePath, 'utf8');

// Build the HTML with embedded JSON data approach (replace the script section)
const dashboardHtml = template.replace(
  /<script id="markdown-report" type="text\/markdown">[\s\S]*?<\/script>/,
  `<script id="audit-json-data" type="application/json">${jsonData}</script>`
).replace(
  /document\.addEventListener\('DOMContentLoaded', \(\) => \{[\s\S]*?<\/script>/,
  `document.addEventListener('DOMContentLoaded', () => {
            const rawData = document.getElementById('audit-json-data');
            if (!rawData) { showNoData(); return; }
            const data = JSON.parse(rawData.textContent);
            renderFromJSON(data);
        });

        function renderFromJSON(d) {
            const { pages, totals } = d;
            document.getElementById('audit-url').textContent = 'loquacious-melba-cd77d6.netlify.app';
            document.getElementById('audit-date').textContent = '31 March 2026';
            document.getElementById('pages-count').textContent = totals.pages;
            document.getElementById('total-issues').textContent = totals.issues;
            document.getElementById('critical-count').textContent = totals.severity.critical;
            document.getElementById('serious-count').textContent = totals.severity.serious;
            document.getElementById('moderate-count').textContent = totals.severity.moderate;
            document.getElementById('minor-count').textContent = totals.severity.minor;
            document.getElementById('perceivable-count').textContent = totals.pour.perceivable;
            document.getElementById('operable-count').textContent = totals.pour.operable;
            document.getElementById('understandable-count').textContent = totals.pour.understandable;
            document.getElementById('robust-count').textContent = totals.pour.robust;

            renderBarChart('severity-chart', totals.severity, ['critical','serious','moderate','minor']);
            renderBarChart('pour-chart', totals.pour, ['perceivable','operable','understandable','robust']);

            const pagesList = document.getElementById('pages-list');
            pagesList.innerHTML = pages.map((p, i) => {
                const badgeHtml = ['critical','serious','moderate','minor']
                    .filter(s => p.severity[s] > 0)
                    .map(s => \`<span class="badge \${s}">\${p.severity[s]}</span>\`)
                    .join('');
                const corrupt = p.note ? ' style="border-left:3px solid #d32f2f"' : '';
                return \`<div class="page-item \${i===0?'active':''}" data-page="\${i}"\${corrupt}>
                    <div>
                        <div style="font-weight:600;font-size:.9rem">\${escapeHtml(p.title)}</div>
                        <div class="page-url">\${escapeHtml(p.path)}</div>
                        \${p.note?'<div style="font-size:.75rem;color:#d32f2f;margin-top:2px">'+escapeHtml(p.note)+'</div>':''}
                        <div style="font-size:.75rem;color:#888;margin-top:2px">axe: \${p.axeViolations} violations · \${p.axePasses} passes</div>
                    </div>
                    <div class="page-badges">\${badgeHtml || '<span class="badge minor">0</span>'}</div>
                </div>\`;
            }).join('');

            pagesList.querySelectorAll('.page-item').forEach(item => {
                item.addEventListener('click', () => {
                    pagesList.querySelectorAll('.page-item').forEach(x => x.classList.remove('active'));
                    item.classList.add('active');
                    showPageIssues(pages[parseInt(item.dataset.page)]);
                });
            });

            showPageIssues(pages[0]);
            setupFilters();
        }

        function showPageIssues(page) {
            const container = document.getElementById('issues-display');
            if (!page.issues.length) {
                container.innerHTML = '<div class="no-data"><div class="icon">✅</div><p>No issues on this page</p></div>';
                return;
            }
            container.innerHTML = page.issues.map(issue => {
                const sev = (issue.severity||'moderate').toLowerCase();
                const pour = issue.pour||'perceivable';
                const pourLabel = pour.charAt(0).toUpperCase();
                const sourceTag = issue.source === 'axe-core'
                    ? '<span style="font-size:.65rem;padding:2px 5px;border-radius:3px;background:#1565c0;color:white;margin-left:4px">axe-core</span>'
                    : '<span style="font-size:.65rem;padding:2px 5px;border-radius:3px;background:#424242;color:white;margin-left:4px">DOM</span>';
                const codeBlock = issue.exampleHtml
                    ? \`<div class="detail-row"><div class="detail-label">Example Element</div><div class="element-code">\${escapeHtml(issue.exampleHtml)}</div></div>\`
                    : '';
                return \`<div class="issue-card" data-severity="\${sev}" data-pour="\${pour}">
                    <div class="issue-header">
                        <div>
                            <div class="issue-title">
                                \${escapeHtml(issue.title)}
                                <span class="pour-tag \${pour}">\${pourLabel}</span>
                                \${sourceTag}
                            </div>
                            <div class="issue-meta">WCAG \${issue.wcag||'N/A'}\${issue.ruleId?' · axe: '+issue.ruleId:''}</div>
                        </div>
                        <span class="severity-tag \${sev}">\${issue.severity}</span>
                    </div>
                    <div class="issue-details">
                        \${codeBlock}
                        <div class="detail-row">
                            <div class="detail-label">POUR Principle</div>
                            <div class="detail-value">\${pour.charAt(0).toUpperCase()+pour.slice(1)}</div>
                        </div>
                        <div class="detail-row">
                            <div class="detail-label">Remediation</div>
                            <div class="remediation">\${escapeHtml(issue.fix)}</div>
                        </div>
                    </div>
                </div>\`;
            }).join('');
            container.querySelectorAll('.issue-header').forEach(h => {
                h.addEventListener('click', () => h.closest('.issue-card').classList.toggle('expanded'));
            });
            applyFilters();
        }

        function showNoData() {
            document.getElementById('audit-url').textContent = 'No report loaded';
            document.getElementById('audit-date').textContent = '-';
            document.getElementById('pages-list').innerHTML = '<div class="no-data"><p>No audit data found</p></div>';
            document.getElementById('issues-display').innerHTML = '<div class="no-data"><p>Run an accessibility audit to see results</p></div>';
        }

        function renderBarChart(containerId, values, keys) {
            const container = document.getElementById(containerId);
            const max = Math.max(...Object.values(values), 1);
            container.innerHTML = keys.map(key => {
                const count = values[key] || 0;
                const width = (count / max * 100);
                const label = key.charAt(0).toUpperCase() + key.slice(1);
                return \`<div class="bar-row">
                    <span class="bar-label">\${label}</span>
                    <div class="bar-track"><div class="bar-fill \${key}" style="width:\${width}%"></div></div>
                    <span class="bar-count">\${count}</span>
                </div>\`;
            }).join('');
        }

        function setupFilters() {
            document.querySelectorAll('.filter-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    applyFilters();
                });
            });
            document.querySelectorAll('.pour-filter-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    document.querySelectorAll('.pour-filter-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    applyFilters();
                });
            });
        }

        function applyFilters() {
            const sevFilter = document.querySelector('.filter-btn.active')?.dataset.filter || 'all';
            const pourFilter = document.querySelector('.pour-filter-btn.active')?.dataset.pour || 'all';
            document.querySelectorAll('.issue-card').forEach(card => {
                const matchSev = sevFilter === 'all' || card.dataset.severity === sevFilter;
                const matchPour = pourFilter === 'all' || card.dataset.pour === pourFilter;
                card.style.display = (matchSev && matchPour) ? '' : 'none';
            });
        }

        function escapeHtml(text) {
            if (!text) return '';
            const div = document.createElement('div');
            div.textContent = text;
            return div.innerHTML;
        }
    </script>`
);

const outPath = path.join(outputDir, 'accessibility-dashboard.html');
fs.writeFileSync(outPath, dashboardHtml, 'utf8');
console.log('Dashboard written to: ' + outPath);
console.log('Total issues embedded: ' + totals.issues);
console.log('Severity: critical=' + totals.severity.critical + ' serious=' + totals.severity.serious + ' moderate=' + totals.severity.moderate + ' minor=' + totals.severity.minor);
console.log('POUR: P=' + totals.pour.perceivable + ' O=' + totals.pour.operable + ' U=' + totals.pour.understandable + ' R=' + totals.pour.robust);
