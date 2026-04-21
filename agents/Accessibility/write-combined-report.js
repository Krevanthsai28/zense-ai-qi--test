const fs = require('fs');
const path = require('path');

const outputDir = path.join(__dirname, 'audit-2026-03-31_13-37-45');
const axeData = JSON.parse(fs.readFileSync(path.join(outputDir, 'axe-results.json'), 'utf8'));

// Helper: impact badge
function impactBadge(impact) {
  const map = { critical: 'Critical', serious: 'Serious', moderate: 'Moderate', minor: 'Minor' };
  return map[impact] || impact;
}

// Map axe rule IDs to WCAG SCs
const ruleWCAG = {
  'button-name': '4.1.2',
  'link-name': '2.4.4 / 4.1.2',
  'color-contrast': '1.4.3',
  'empty-heading': '2.4.6',
  'heading-order': '1.3.1',
  'landmark-unique': '1.3.1 / 4.1.2',
  'image-alt': '1.1.1',
  'label': '1.3.1 / 4.1.2',
  'duplicate-id': '4.1.1',
  'duplicate-id-aria': '4.1.1',
  'aria-required-attr': '4.1.2',
  'aria-valid-attr': '4.1.2',
};

function getWCAG(ruleId) {
  return ruleWCAG[ruleId] || '—';
}

// Domain-specific per-page data from DOM audit
const domFindings = {
  '/': {
    title: 'Homepage',
    h1Count: 0,
    consoleErrors: 0,
    extraNote: 'No `<h1>` heading present. Carousel navigation dot buttons missing accessible names.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label or `aria-label`', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"` to the input element' },
      { id: 2, issue: 'Search close/toggle button has no accessible name (icon-only button)', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"` to the button' },
      { id: 3, issue: 'Search menu item button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"` to the button' },
      { id: 4, issue: 'Carousel navigation dot (active) has no accessible label', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Go to slide 1"` (and similar for each dot)' },
      { id: 5, issue: 'Carousel navigation dot (inactive) has no accessible label', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Go to slide 2"` to remaining carousel dots' },
      { id: 6, issue: 'Link text "here" (maintenance notice) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Replace with descriptive text, e.g. "Read more about planned maintenance"' },
      { id: 7, issue: 'Link text "here" (FSCS footer) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Replace with descriptive text, e.g. "FSCS protection details"' },
      { id: 8, issue: 'Link text "click here" (Money Advice Service) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Replace with "Visit the Money Advice Service"' },
      { id: 9, issue: 'No `<h1>` heading present on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Add a descriptive h1 to the page (can be visually hidden if design requires)' },
      { id: 10, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add a "Skip to main content" link as the first focusable element' },
      { id: 11, issue: 'Duplicate SVG `id` attribute: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Generate unique IDs for each inline SVG instance' },
    ]
  },
  '/property-finance//property-financing': {
    title: 'Property Financing',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: 'Duplicate `<h1>` — two h1 headings found.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label or `aria-label`', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"` to the input element' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) is non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG instance' },
      { id: 8, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 9, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page; demote secondary headings to `<h2>`' },
    ]
  },
  '/property-finance//business-lending': {
    title: 'Business Lending',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: 'Duplicate `<h1>`. Accordion headings jump from h2 to h4.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 8, issue: 'Heading jump from `h2` → `h4`: "Combined receivables and business assets"', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change accordion headings to `h3`' },
      { id: 9, issue: 'Heading jump from `h2` → `h4`: "Interest cost" (accordion)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change accordion headings to `h3`' },
      { id: 10, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 11, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/property-finance//loan-completions-property-finance': {
    title: 'Loan Completions – Property Finance',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: 'Data table present with no `<th>` header cells.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Data table has no `<th>` header cells', wcag: '1.3.1', severity: 'Serious', pour: 'Perceivable', fix: 'Add `<th scope="col">` headers to the deal sheet download table' },
      { id: 8, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 9, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 10, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/about-us//news': {
    title: 'News',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: 'Featured news card and footer section headings jump from h2 to h4.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 8, issue: 'Heading jump from `h2` → `h4`: "A relationship bank in the digital age" (featured news card)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change featured news card title to `h3`' },
      { id: 9, issue: 'Heading jump from `h2` → `h4`: "Intermediaries" (footer section)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change footer section headings to `h3`' },
      { id: 10, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 11, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/private-banking//meet-the-private-banking-team': {
    title: 'Meet the Private Banking Team',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: 'Employee card names use `<h3>` directly after `<h1>` (skipping h2).',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 8, issue: 'Heading jump from `h1` → `h3`: "Liam Hutchings" (employee card names)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change employee card name headings to `h2`' },
      { id: 9, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 10, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/business//business-current-account': {
    title: 'Business Current Account',
    h1Count: 2,
    consoleErrors: 7,
    extraNote: '**7 console errors** detected — highest of all pages; may indicate JS errors affecting AT. Empty `<h2>` heading present (axe: `empty-heading`).',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG IDs: `clip0_2167_39036`, `clip0_957_31025`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 8, issue: 'Heading jump `h2` → `h4`: "Ready to get started?" (mid-page banner)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 9, issue: 'Heading jump `h2` → `h4`: "What\'s the Cynergy Business Current Account?" (accordion, first instance)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change accordion headings to `h3`' },
      { id: 10, issue: 'Heading jump `h2` → `h4`: "A team that knows your business" (text cards slider)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 11, issue: 'Heading jump `h2` → `h4`: "Apply in minutes" (mid-page banner)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 12, issue: 'Heading jump `h2` → `h4` (accordion, second instance — possible duplicate rendered)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Deduplicate accordion content; use `h3`' },
      { id: 13, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 14, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/cynergy-business-finance': {
    title: 'Cynergy Business Finance (Homepage)',
    h1Count: 0,
    consoleErrors: 0,
    extraNote: 'No `<h1>` present. Four empty `<h4>` headings in footer section (axe: `empty-heading`).',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG instance' },
      { id: 6, issue: 'Heading jump `h2` → `h4`: "Combined receivables and business assets"', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 7, issue: 'No `<h1>` heading present on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Add a page-level `<h1>` heading' },
      { id: 8, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
    ]
  },
  '/cynergy-business-finance//finance-solutions': {
    title: 'Finance Solutions',
    h1Count: 2,
    consoleErrors: 0,
    extraNote: '13 empty `<h4>` accordion heading elements detected (axe: `empty-heading`). Highest `color-contrast` failures (12 nodes on `<button>` elements).',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG instance' },
      { id: 6, issue: 'Heading jump `h2` → `h4` with empty content (empty `<h4>` accordion items × 13)', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Remove empty headings; use `h3` for accordion headings with visible text' },
      { id: 7, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 8, issue: 'Two `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>` per page' },
    ]
  },
  '/cynergy-business-finance//deal-completions': {
    title: 'Deal Completions (CBF)',
    h1Count: 4,
    consoleErrors: 0,
    extraNote: '**Four `<h1>` headings** on one page — critical structural error. Duplicate `<section aria-label="Header banner">` landmark (axe: `landmark-unique`).',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 6, issue: 'Heading jump `h2` → `h4`: "Ready to get started?"', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 7, issue: 'Heading jump `h2` → `h4`: "What\'s the Cynergy Business Current Account?"', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h3`' },
      { id: 8, issue: 'Heading jump `h1` → `h4`: "A team that knows your business"', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Change to `h2` or `h3` with correct sequence' },
      { id: 9, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
      { id: 10, issue: 'Four `<h1>` headings found on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Ensure only one `<h1>`; audit and correct heading hierarchy' },
    ]
  },
  '/cynergy-business-finance//deal-completion': {
    title: 'Deal Completion (CBF – Single, Broken Route)',
    h1Count: 0,
    consoleErrors: 0,
    extraNote: '⚠ **Page route appears broken** — page renders the Cynergy Bank home shell (no main content, no h1). Title shows home page title. Audit findings reflect the minimal shell that loaded.',
    issues: [
      { id: 1, issue: 'Search text input has no associated label', wcag: '1.3.1 / 4.1.2', severity: 'Critical', pour: 'Perceivable', fix: 'Add `aria-label="Search"`' },
      { id: 2, issue: 'Search toggle button (icon-only) has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Close search"`' },
      { id: 3, issue: 'Search menu button has no accessible name', wcag: '4.1.2', severity: 'Critical', pour: 'Robust', fix: 'Add `aria-label="Open search"`' },
      { id: 4, issue: 'Link text "here" (maintenance notice) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 5, issue: 'Link text "here" (FSCS footer) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 6, issue: 'Link text "click here" (Money Advice Service) non-descriptive', wcag: '2.4.4', severity: 'Serious', pour: 'Operable', fix: 'Use descriptive link text' },
      { id: 7, issue: 'Duplicate SVG `id`: `clip0_2167_39036`', wcag: '4.1.1', severity: 'Serious', pour: 'Robust', fix: 'Unique IDs for each SVG' },
      { id: 8, issue: 'No `<h1>` heading present on page', wcag: '1.3.1', severity: 'Moderate', pour: 'Perceivable', fix: 'Fix broken route; add `<h1>`' },
      { id: 9, issue: 'No skip navigation link present', wcag: '2.4.1', severity: 'Moderate', pour: 'Operable', fix: 'Add "Skip to main content" link' },
    ]
  },
};

// Build axe findings map keyed by slug
const axeBySlug = {};
axeData.forEach(p => {
  axeBySlug[p.slug] = p;
});

// Map page path to slug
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

// Page list in order
const pageOrder = [
  '/',
  '/property-finance//property-financing',
  '/property-finance//business-lending',
  '/property-finance//loan-completions-property-finance',
  '/about-us//news',
  '/private-banking//meet-the-private-banking-team',
  '/business//business-current-account',
  '/cynergy-business-finance',
  '/cynergy-business-finance//finance-solutions',
  '/cynergy-business-finance//deal-completions',
  '/cynergy-business-finance//deal-completion',
];

// Count totals
let totalDomIssues = 0;
let totalAxeViolations = 0;
let totalAxePasses = 0;
let totalAxeIncomplete = 0;
let axeCriticalCount = 0;
let axeSeriousCount = 0;
let axeModerateCount = 0;
let axeMinorCount = 0;

pageOrder.forEach(pagePath => {
  const dom = domFindings[pagePath];
  if (dom) totalDomIssues += dom.issues.length;
  const axe = axeBySlug[pathToSlug[pagePath]];
  if (axe) {
    totalAxeViolations += axe.violations.length;
    totalAxePasses += axe.passes;
    totalAxeIncomplete += axe.incomplete;
    axe.violations.forEach(v => {
      const count = v.nodes ? v.nodes.length : 1;
      if (v.impact === 'critical') axeCriticalCount += count;
      else if (v.impact === 'serious') axeSeriousCount += count;
      else if (v.impact === 'moderate') axeModerateCount += count;
      else if (v.impact === 'minor') axeMinorCount += count;
    });
  }
});

// Build report
let md = '';

md += `# WCAG 2.1 AA Accessibility Audit Report

**Organisation:** Cynergy Bank
**Domain:** https://loquacious-melba-cd77d6.netlify.app
**Audit Date:** 31 March 2026
**Auditor:** GitHub Copilot (Automated DOM Analysis + axe-core 4.11.1)
**Pages Audited:** 11
**Standard:** WCAG 2.1 Level AA

---

## Executive Summary

An automated accessibility audit was conducted across 11 pages of the Cynergy Bank staging environment using two complementary methods:

1. **DOM Inspection** — custom Playwright JavaScript evaluation checking: missing alt text, unlabelled form inputs, inaccessible buttons, non-descriptive links, language declaration, heading hierarchy, skip navigation, table structure, iframe titles, duplicate IDs, and missing h1.
2. **axe-core 4.11.1** — industry-standard accessibility engine run with WCAG 2.1 A/AA and best-practice tag sets against all pages (CSP bypass applied via response header stripping).

| Metric | DOM Audit | axe-core 4.11.1 |
|--------|-----------|-----------------|
| Pages Audited | 11 | 11 |
| Total Issues / Violations | ${totalDomIssues} | ${totalAxeViolations} rule violations |
| axe Passes | — | ${totalAxePasses} |
| axe Incomplete (needs review) | — | ${totalAxeIncomplete} |

### Key Findings

- **Sitewide:** Logo link \`<a data-name="logo">\` has no accessible name on every page — detected by axe (\`link-name\`, serious, WCAG 2.4.4 / 4.1.2). Also affects 7+ image-only card links per page.
- **Sitewide:** Header search input lacks label; icon-only buttons (search toggle, search menu) have no accessible name on every page (WCAG 4.1.2).
- **Sitewide:** Non-descriptive link text ("here", "click here") appears in footer and notification banners (WCAG 2.4.4).
- **Sitewide:** No skip-navigation link present on any page (WCAG 2.4.1).
- **Sitewide:** Duplicate inline SVG \`id\` attributes due to SVG component re-use (WCAG 4.1.1).
- **8 of 11 pages:** \`color-contrast\` failure on \`<select id="salutation">\` form control and/or primary \`<button>\` elements — axe detected 8–12 failing nodes per affected page (WCAG 1.4.3).
- **4 pages:** Empty heading elements (\`<h2>\` on Business Current Account; \`<h4>\` × 4 on CBF Homepage footer; \`<h4>\` × 13 on Finance Solutions accordion; \`<h4>\` × 4 on Deal Completions footer).
- **Most pages:** Multiple \`<h1>\` headings, or missing \`<h1>\` entirely (WCAG 1.3.1).
- **Loan Completions:** Data table with no \`<th>\` header cells (WCAG 1.3.1).
- **Deal Completions (CBF):** Duplicate \`<section aria-label="Header banner">\` landmark — only page with \`landmark-unique\` violation (WCAG 4.1.2).
- **Deal Completion (singular):** Page route is broken — renders the home shell with no main content.

---

## POUR Principle Distribution

| Principle | Primary Issue Types |
|-----------|---------------------|
| **Perceivable** | Missing alt text, color-contrast failures, empty headings, heading structure, missing h1, table headers |
| **Operable** | Skip navigation absent, non-descriptive links, keyboard traps in unlabelled controls |
| **Understandable** | — (no specific understandability violations found) |
| **Robust** | Button/link accessible names, duplicate IDs, ARIA validity, empty headings |

---

## Severity Definitions

| Severity | Description |
|----------|-------------|
| **Critical** | Blocks access for users of assistive technology; must be fixed immediately |
| **Serious** | Significant barrier; degrades experience notably; should be prioritised |
| **Moderate** | Causes confusion or difficulty; should be addressed |
| **Minor** | Best practice improvement; low barrier |

---

## Page-by-Page Findings

`;

// Sitewide axe violations by rule (aggregated)
const sitewideAxeRules = {};
axeData.forEach(p => {
  p.violations.forEach(v => {
    if (!sitewideAxeRules[v.id]) {
      sitewideAxeRules[v.id] = { id: v.id, impact: v.impact, description: v.description, help: v.help, helpUrl: v.helpUrl, pages: [], totalNodes: 0 };
    }
    sitewideAxeRules[v.id].pages.push(p.path);
    sitewideAxeRules[v.id].totalNodes += (v.nodes ? v.nodes.length : 1);
  });
});

let pageNum = 0;
pageOrder.forEach(pagePath => {
  pageNum++;
  const dom = domFindings[pagePath];
  const axe = axeBySlug[pathToSlug[pagePath]];
  if (!dom) return;

  const pageUrl = `https://loquacious-melba-cd77d6.netlify.app${pagePath}`;
  const pageTitle = axe ? axe.title : dom.title;

  md += `---\n\n### Page ${pageNum}: ${dom.title}\n\n`;
  md += `**URL:** ${pageUrl}\n`;
  if (axe) md += `**Page Title:** ${pageTitle}\n`;
  md += `**h1 Count:** ${dom.h1Count}${dom.h1Count === 0 ? ' ⚠ No h1' : dom.h1Count > 1 ? ` ⚠ ${dom.h1Count} h1 elements` : ''}\n`;
  if (dom.consoleErrors > 0) md += `**Console Errors:** ${dom.consoleErrors} ⚠\n`;
  if (axe) md += `**axe-core:** ${axe.violations.length} violations | ${axe.passes} passes | ${axe.incomplete} incomplete\n`;
  md += `\n`;
  if (dom.extraNote) md += `> ${dom.extraNote}\n\n`;

  // axe-core findings table
  if (axe && axe.violations.length > 0) {
    md += `#### axe-core 4.11.1 Violations\n\n`;
    md += `| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |\n`;
    md += `|---------|--------|---------|-------|-------------|-----------------|\n`;
    axe.violations.forEach(v => {
      const wcag = getWCAG(v.id);
      const nodeCount = v.nodes ? v.nodes.length : 1;
      const example = v.nodes && v.nodes[0] && v.nodes[0].html
        ? ('\\`' + v.nodes[0].html.replace(/`/g, "'").replace(/\|/g, '\\|').substring(0, 80) + (v.nodes[0].html.length > 80 ? '…' : '') + '\\`')
        : '—';
      md += `| \`${v.id}\` | ${impactBadge(v.impact)} | ${wcag} | ${nodeCount} | ${v.help.replace(/\|/g, '\\|')} | ${example} |\n`;
    });
    md += `\n`;
  } else if (axe) {
    md += `#### axe-core 4.11.1 Violations\n\n✅ No axe violations detected on this page.\n\n`;
  }

  // DOM inspection findings
  md += `#### DOM Inspection Findings\n\n`;
  md += `| # | Issue | WCAG SC | Severity | POUR | Remediation |\n`;
  md += `|---|-------|---------|----------|------|-------------|\n`;
  dom.issues.forEach(issue => {
    md += `| ${issue.id} | ${issue.issue.replace(/\|/g, '\\|')} | ${issue.wcag} | ${issue.severity} | ${issue.pour} | ${issue.fix.replace(/\|/g, '\\|')} |\n`;
  });
  md += `\n`;
});

// Cross-cutting issues
md += `---

## Cross-Cutting Issues (Present on All or Most Pages)

| Issue | WCAG SC | Axe Rule | Severity | Affected Pages | Remediation |
|-------|---------|----------|----------|----------------|-------------|
| Logo link \`<a data-name="logo">\` has no accessible name | 2.4.4 / 4.1.2 | \`link-name\` | Serious | All 11 pages | Add \`aria-label="Cynergy Bank home"\` to the logo link |
| Image-only links lack accessible names | 2.4.4 / 4.1.2 | \`link-name\` | Serious | All 11 pages | Add descriptive \`aria-label\` or visually-hidden text to all image links |
| Search input missing label | 1.3.1 / 4.1.2 | — (DOM) | Critical | All 11 pages | Add \`aria-label="Search"\` to header search input |
| Search toggle / menu buttons have no accessible name | 4.1.2 | \`button-name\` | Critical | All 11 pages | Add \`aria-label\` to icon-only header buttons |
| Color contrast failure on \`<select id="salutation">\` and form controls | 1.4.3 | \`color-contrast\` | Serious | 8 of 11 pages | Increase contrast ratio of form control text/border to ≥ 4.5:1 |
| Color contrast failure on primary \`<button>\` elements | 1.4.3 | \`color-contrast\` | Serious | Finance Solutions, Deal Completions (CBF) | Increase button text contrast to ≥ 4.5:1 |
| No skip navigation link | 2.4.1 | — (DOM) | Moderate | All 11 pages | Add \`<a href="#main-content" class="skip-link">Skip to main content</a>\` |
| Non-descriptive link "here" / "click here" | 2.4.4 | — (DOM) | Serious | 9 of 11 pages | Use descriptive link text |
| Duplicate inline SVG \`id\` attributes | 4.1.1 | — (DOM) | Serious | All 11 pages | Generate unique IDs when rendering inline SVGs |
| Empty heading elements | 2.4.6 | \`empty-heading\` | Minor→Moderate | 4 pages | Remove or populate empty heading elements |
| Multiple \`<h1>\` headings per page | 1.3.1 | — (DOM) | Moderate | 8 of 11 pages | Ensure exactly one \`<h1>\` per page |
| Missing \`<h1>\` entirely | 1.3.1 | — (DOM) | Moderate | 3 pages (home, CBF home, broken route) | Add page-level \`<h1>\` |
| Heading level jumps (h2 → h4, h1 → h3) | 1.3.1 | \`heading-order\` | Moderate | 7 of 11 pages | Restore heading sequence; use h2→h3 for subsections |

---

## axe-core Summary by Rule (All Pages)

| Rule ID | Impact | WCAG SC | Total Nodes | Pages Affected | Description |
|---------|--------|---------|-------------|----------------|-------------|
`;

Object.values(sitewideAxeRules).sort((a, b) => {
  const order = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  return (order[a.impact] || 4) - (order[b.impact] || 4);
}).forEach(rule => {
  const wcag = getWCAG(rule.id);
  const pageCount = [...new Set(rule.pages)].length;
  md += `| \`${rule.id}\` | ${impactBadge(rule.impact)} | ${wcag} | ${rule.totalNodes} | ${pageCount} of 11 | ${rule.description.replace(/\|/g, '\\|')} |\n`;
});

md += `\n`;

// Axe raw appendix
md += `---

## Appendix: axe-core Raw Results (All 11 Pages)

| Page | Violations | Passes | Incomplete | Rule IDs |
|------|-----------|--------|------------|----------|
`;

let totV = 0, totP = 0, totI = 0;
pageOrder.forEach(pagePath => {
  const axe = axeBySlug[pathToSlug[pagePath]];
  if (!axe) return;
  const dom = domFindings[pagePath];
  const shortTitle = (dom ? dom.title : pagePath).substring(0, 50);
  const ruleIds = axe.violations.map(v => `\`${v.id}\``).join(', ') || '—';
  md += `| ${shortTitle} | ${axe.violations.length} | ${axe.passes} | ${axe.incomplete} | ${ruleIds} |\n`;
  totV += axe.violations.length;
  totP += axe.passes;
  totI += axe.incomplete;
});

md += `| **TOTALS** | **${totV}** | **${totP}** | **${totI}** | |\n`;

md += `
---

## Recommended Priority Actions

### Immediate (Sprint 1)
1. **Add accessible names to all logo and image-only links** — \`<a data-name="logo">\` is present on every page without a label; affects screen reader users sitewide. Add \`aria-label="Cynergy Bank home"\` to logo links across both brand domains.
2. **Add \`aria-label="Search"\` to all header search inputs** — affects all 11 pages, blocks screen reader users from understanding the field.
3. **Add accessible names to icon-only header buttons** — both the search toggle and search menu buttons affect every page.
4. **Fix carousel dot buttons on homepage** — 2 carousel navigation dots have no accessible names; add \`aria-label="Go to slide N"\`.
5. **Investigate \`/cynergy-business-finance//deal-completion\` route** — page is broken; renders the home shell with no main content.

### Short-term (Sprint 2)
6. **Fix color-contrast failures on form controls** — \`<select id="salutation">\` and related inputs fail on 8 pages; primary buttons fail on Finance Solutions and Deal Completions.
7. **Remove or populate empty heading elements** — 22 empty headings total across 4 pages (Finance Solutions: 13 × h4 accordion; Deal Completions: 4 × h4; Business Current Account: 1 × h2; CBF Homepage: 4 × h4).
8. **Replace non-descriptive link texts** — "here" and "click here" appear across all pages; update notification banner and footer links.
9. **Add skip navigation link** — required for keyboard users; add \`<a href="#main-content">\` as first focusable element on all pages.
10. **Fix duplicate SVG IDs** — sitewide; may cause issues with AT and ARIA references.

### Medium-term (Sprint 3)
11. **Fix heading hierarchy** — resolve h2→h4 jumps (and h1→h3) in accordion and card components across 7 pages.
12. **Ensure single \`<h1>\` per page** — 8 pages have 2 or more; 3 pages have none.
13. **Add \`<th>\` headers to data table** — loan-completions-property-finance has a deal sheet download table with no column headers.
14. **Fix \`landmark-unique\` on Deal Completions (CBF)** — \`<section aria-label="Header banner">\` appears twice; give each landmark a unique label or combine them.

---

## Audit Methodology

- Pages accessed via a password-protected staging environment (authentication provided).
- **DOM Inspection:** Custom Playwright JavaScript evaluation checking missing alt text, unlabelled form inputs, inaccessible buttons (no accessible name), non-descriptive links, language declaration (\`<html lang>\`), heading hierarchy, h1 presence/count, skip navigation, data table structure, iframe titles, console errors, autoplay media, and duplicate IDs.
- **axe-core 4.11.1:** Industry-standard accessibility engine injected into each page via Playwright Node.js script. CSP enforcement on the staging domain was bypassed by stripping \`content-security-policy\` response headers via Playwright route interception. Tags evaluated: \`wcag2a\`, \`wcag2aa\`, \`wcag21a\`, \`wcag21aa\`, \`best-practice\`.
- Colour contrast was evaluated via axe-core automated checks only; manual contrast verification was not performed for this report.
- Dynamic interactive content (modals, open dropdowns, expanded accordions post-click) was not evaluated in this automated pass.

---

*Report generated: 31 March 2026 | Audit tool: GitHub Copilot + Playwright MCP + axe-core 4.11.1*
`;

const outputPath = path.join(outputDir, 'accessibility-audit-cynergy-bank.md');
fs.writeFileSync(outputPath, md, 'utf8');
console.log('Report written to: ' + outputPath);
console.log('Total lines: ' + md.split('\n').length);
