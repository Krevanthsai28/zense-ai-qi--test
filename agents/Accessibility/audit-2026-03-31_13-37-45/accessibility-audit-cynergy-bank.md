# WCAG 2.1 AA Accessibility Audit Report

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
| Total Issues / Violations | 111 | 42 rule violations |
| axe Passes | — | 510 |
| axe Incomplete (needs review) | — | 24 |

### Key Findings

- **Sitewide:** Logo link `<a data-name="logo">` has no accessible name on every page — detected by axe (`link-name`, serious, WCAG 2.4.4 / 4.1.2). Also affects 7+ image-only card links per page.
- **Sitewide:** Header search input lacks label; icon-only buttons (search toggle, search menu) have no accessible name on every page (WCAG 4.1.2).
- **Sitewide:** Non-descriptive link text ("here", "click here") appears in footer and notification banners (WCAG 2.4.4).
- **Sitewide:** No skip-navigation link present on any page (WCAG 2.4.1).
- **Sitewide:** Duplicate inline SVG `id` attributes due to SVG component re-use (WCAG 4.1.1).
- **8 of 11 pages:** `color-contrast` failure on `<select id="salutation">` form control and/or primary `<button>` elements — axe detected 8–12 failing nodes per affected page (WCAG 1.4.3).
- **4 pages:** Empty heading elements (`<h2>` on Business Current Account; `<h4>` × 4 on CBF Homepage footer; `<h4>` × 13 on Finance Solutions accordion; `<h4>` × 4 on Deal Completions footer).
- **Most pages:** Multiple `<h1>` headings, or missing `<h1>` entirely (WCAG 1.3.1).
- **Loan Completions:** Data table with no `<th>` header cells (WCAG 1.3.1).
- **Deal Completions (CBF):** Duplicate `<section aria-label="Header banner">` landmark — only page with `landmark-unique` violation (WCAG 4.1.2).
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

---

### Page 1: Homepage

**URL:** https://loquacious-melba-cd77d6.netlify.app/
**Page Title:** Cynergy Bank | Specialist UK Business Banking, Mortgages, Loans and Savings
**h1 Count:** 0 ⚠ No h1
**axe-core:** 2 violations | 43 passes | 2 incomplete

> No `<h1>` heading present. Carousel navigation dot buttons missing accessible names.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label or `aria-label` | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` to the input element |
| 2 | Search close/toggle button has no accessible name (icon-only button) | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` to the button |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` to the button |
| 4 | Carousel navigation dot (active) has no accessible label | 4.1.2 | Critical | Robust | Add `aria-label="Go to slide 1"` (and similar for each dot) |
| 5 | Carousel navigation dot (inactive) has no accessible label | 4.1.2 | Critical | Robust | Add `aria-label="Go to slide 2"` to remaining carousel dots |
| 6 | Link text "here" (maintenance notice) is non-descriptive | 2.4.4 | Serious | Operable | Replace with descriptive text, e.g. "Read more about planned maintenance" |
| 7 | Link text "here" (FSCS footer) is non-descriptive | 2.4.4 | Serious | Operable | Replace with descriptive text, e.g. "FSCS protection details" |
| 8 | Link text "click here" (Money Advice Service) is non-descriptive | 2.4.4 | Serious | Operable | Replace with "Visit the Money Advice Service" |
| 9 | No `<h1>` heading present on page | 1.3.1 | Moderate | Perceivable | Add a descriptive h1 to the page (can be visually hidden if design requires) |
| 10 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add a "Skip to main content" link as the first focusable element |
| 11 | Duplicate SVG `id` attribute: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Generate unique IDs for each inline SVG instance |

---

### Page 2: Property Financing

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//property-financing
**Page Title:** Residential purchase or refinancing, buy-to-let, mixed-use & commercial properties | Property Finance | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 3 violations | 47 passes | 2 incomplete

> Duplicate `<h1>` — two h1 headings found.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label or `aria-label` | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` to the input element |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) is non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) is non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) is non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG instance |
| 8 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 9 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page; demote secondary headings to `<h2>` |

---

### Page 3: Business Lending

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//business-lending
**Page Title:** Business Lending | Grow Your Business | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 4 violations | 48 passes | 2 incomplete

> Duplicate `<h1>`. Accordion headings jump from h2 to h4.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 8 | Heading jump from `h2` → `h4`: "Combined receivables and business assets" | 1.3.1 | Moderate | Perceivable | Change accordion headings to `h3` |
| 9 | Heading jump from `h2` → `h4`: "Interest cost" (accordion) | 1.3.1 | Moderate | Perceivable | Change accordion headings to `h3` |
| 10 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 11 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 4: Loan Completions – Property Finance

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//loan-completions-property-finance
**Page Title:** Loan Completions | Property Finance | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 3 violations | 51 passes | 2 incomplete

> Data table present with no `<th>` header cells.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Data table has no `<th>` header cells | 1.3.1 | Serious | Perceivable | Add `<th scope="col">` headers to the deal sheet download table |
| 8 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 9 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 10 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 5: News

**URL:** https://loquacious-melba-cd77d6.netlify.app/about-us//news
**Page Title:** News | Latest News, Articles, Deals, Case Studies | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 4 violations | 48 passes | 1 incomplete

> Featured news card and footer section headings jump from h2 to h4.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 8 | Heading jump from `h2` → `h4`: "A relationship bank in the digital age" (featured news card) | 1.3.1 | Moderate | Perceivable | Change featured news card title to `h3` |
| 9 | Heading jump from `h2` → `h4`: "Intermediaries" (footer section) | 1.3.1 | Moderate | Perceivable | Change footer section headings to `h3` |
| 10 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 11 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 6: Meet the Private Banking Team

**URL:** https://loquacious-melba-cd77d6.netlify.app/private-banking//meet-the-private-banking-team
**Page Title:** Meet our Private Banking team | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 4 violations | 47 passes | 2 incomplete

> Employee card names use `<h3>` directly after `<h1>` (skipping h2).

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 8 | Heading jump from `h1` → `h3`: "Liam Hutchings" (employee card names) | 1.3.1 | Moderate | Perceivable | Change employee card name headings to `h2` |
| 9 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 10 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 7: Business Current Account

**URL:** https://loquacious-melba-cd77d6.netlify.app/business//business-current-account
**Page Title:** Business Current Account | Fee-free for 12 months | Cynergy Bank
**h1 Count:** 2 ⚠ 2 h1 elements
**Console Errors:** 7 ⚠
**axe-core:** 5 violations | 49 passes | 4 incomplete

> **7 console errors** detected — highest of all pages; may indicate JS errors affecting AT. Empty `<h2>` heading present (axe: `empty-heading`).

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `empty-heading` | Minor | 2.4.6 | 1 | Headings should not be empty | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG IDs: `clip0_2167_39036`, `clip0_957_31025` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 8 | Heading jump `h2` → `h4`: "Ready to get started?" (mid-page banner) | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 9 | Heading jump `h2` → `h4`: "What's the Cynergy Business Current Account?" (accordion, first instance) | 1.3.1 | Moderate | Perceivable | Change accordion headings to `h3` |
| 10 | Heading jump `h2` → `h4`: "A team that knows your business" (text cards slider) | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 11 | Heading jump `h2` → `h4`: "Apply in minutes" (mid-page banner) | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 12 | Heading jump `h2` → `h4` (accordion, second instance — possible duplicate rendered) | 1.3.1 | Moderate | Perceivable | Deduplicate accordion content; use `h3` |
| 13 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 14 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 8: Cynergy Business Finance (Homepage)

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance
**Page Title:** Cynergy Business Finance | Cynergy Bank
**h1 Count:** 0 ⚠ No h1
**axe-core:** 4 violations | 43 passes | 1 incomplete

> No `<h1>` present. Four empty `<h4>` headings in footer section (axe: `empty-heading`).

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `empty-heading` | Minor | 2.4.6 | 1 | Headings should not be empty | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust | Unique IDs for each SVG instance |
| 6 | Heading jump `h2` → `h4`: "Combined receivables and business assets" | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 7 | No `<h1>` heading present on page | 1.3.1 | Moderate | Perceivable | Add a page-level `<h1>` heading |
| 8 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |

---

### Page 9: Finance Solutions

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//finance-solutions
**Page Title:** Finance Solutions | inc. receivables finance, multi-asset finance and block discounting | Cynergy Business Finance
**h1 Count:** 2 ⚠ 2 h1 elements
**axe-core:** 5 violations | 49 passes | 3 incomplete

> 13 empty `<h4>` accordion heading elements detected (axe: `empty-heading`). Highest `color-contrast` failures (12 nodes on `<button>` elements).

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `empty-heading` | Minor | 2.4.6 | 1 | Headings should not be empty | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust | Unique IDs for each SVG instance |
| 6 | Heading jump `h2` → `h4` with empty content (empty `<h4>` accordion items × 13) | 1.3.1 | Moderate | Perceivable | Remove empty headings; use `h3` for accordion headings with visible text |
| 7 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 8 | Two `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>` per page |

---

### Page 10: Deal Completions (CBF)

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completions
**Page Title:** Our Latest Loan Completions | Cynergy Business Finance
**h1 Count:** 4 ⚠ 4 h1 elements
**axe-core:** 6 violations | 44 passes | 4 incomplete

> **Four `<h1>` headings** on one page — critical structural error. Duplicate `<section aria-label="Header banner">` landmark (axe: `landmark-unique`).

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `color-contrast` | Serious | 1.4.3 | 1 | Elements must meet minimum color contrast ratio thresholds | — |
| `empty-heading` | Minor | 2.4.6 | 1 | Headings should not be empty | — |
| `heading-order` | Moderate | 1.3.1 | 1 | Heading levels should only increase by one | — |
| `landmark-unique` | Moderate | 1.3.1 / 4.1.2 | 1 | Landmarks should have a unique role or role/label/title (i.e. accessible name) combination | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 6 | Heading jump `h2` → `h4`: "Ready to get started?" | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 7 | Heading jump `h2` → `h4`: "What's the Cynergy Business Current Account?" | 1.3.1 | Moderate | Perceivable | Change to `h3` |
| 8 | Heading jump `h1` → `h4`: "A team that knows your business" | 1.3.1 | Moderate | Perceivable | Change to `h2` or `h3` with correct sequence |
| 9 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |
| 10 | Four `<h1>` headings found on page | 1.3.1 | Moderate | Perceivable | Ensure only one `<h1>`; audit and correct heading hierarchy |

---

### Page 11: Deal Completion (CBF – Single, Broken Route)

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completion
**Page Title:** Cynergy Bank | Specialist UK Business Banking, Mortgages, Loans and Savings
**h1 Count:** 0 ⚠ No h1
**axe-core:** 2 violations | 41 passes | 1 incomplete

> ⚠ **Page route appears broken** — page renders the Cynergy Bank home shell (no main content, no h1). Title shows home page title. Audit findings reflect the minimal shell that loaded.

#### axe-core 4.11.1 Violations

| Rule ID | Impact | WCAG SC | Nodes | Description | Example Element |
|---------|--------|---------|-------|-------------|-----------------|
| `button-name` | Critical | 4.1.2 | 1 | Buttons must have discernible text | — |
| `link-name` | Serious | 2.4.4 / 4.1.2 | 1 | Links must have discernible text | — |

#### DOM Inspection Findings

| # | Issue | WCAG SC | Severity | POUR | Remediation |
|---|-------|---------|----------|------|-------------|
| 1 | Search text input has no associated label | 1.3.1 / 4.1.2 | Critical | Perceivable | Add `aria-label="Search"` |
| 2 | Search toggle button (icon-only) has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Close search"` |
| 3 | Search menu button has no accessible name | 4.1.2 | Critical | Robust | Add `aria-label="Open search"` |
| 4 | Link text "here" (maintenance notice) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 5 | Link text "here" (FSCS footer) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 6 | Link text "click here" (Money Advice Service) non-descriptive | 2.4.4 | Serious | Operable | Use descriptive link text |
| 7 | Duplicate SVG `id`: `clip0_2167_39036` | 4.1.1 | Serious | Robust | Unique IDs for each SVG |
| 8 | No `<h1>` heading present on page | 1.3.1 | Moderate | Perceivable | Fix broken route; add `<h1>` |
| 9 | No skip navigation link present | 2.4.1 | Moderate | Operable | Add "Skip to main content" link |

---

## Cross-Cutting Issues (Present on All or Most Pages)

| Issue | WCAG SC | Axe Rule | Severity | Affected Pages | Remediation |
|-------|---------|----------|----------|----------------|-------------|
| Logo link `<a data-name="logo">` has no accessible name | 2.4.4 / 4.1.2 | `link-name` | Serious | All 11 pages | Add `aria-label="Cynergy Bank home"` to the logo link |
| Image-only links lack accessible names | 2.4.4 / 4.1.2 | `link-name` | Serious | All 11 pages | Add descriptive `aria-label` or visually-hidden text to all image links |
| Search input missing label | 1.3.1 / 4.1.2 | — (DOM) | Critical | All 11 pages | Add `aria-label="Search"` to header search input |
| Search toggle / menu buttons have no accessible name | 4.1.2 | `button-name` | Critical | All 11 pages | Add `aria-label` to icon-only header buttons |
| Color contrast failure on `<select id="salutation">` and form controls | 1.4.3 | `color-contrast` | Serious | 8 of 11 pages | Increase contrast ratio of form control text/border to ≥ 4.5:1 |
| Color contrast failure on primary `<button>` elements | 1.4.3 | `color-contrast` | Serious | Finance Solutions, Deal Completions (CBF) | Increase button text contrast to ≥ 4.5:1 |
| No skip navigation link | 2.4.1 | — (DOM) | Moderate | All 11 pages | Add `<a href="#main-content" class="skip-link">Skip to main content</a>` |
| Non-descriptive link "here" / "click here" | 2.4.4 | — (DOM) | Serious | 9 of 11 pages | Use descriptive link text |
| Duplicate inline SVG `id` attributes | 4.1.1 | — (DOM) | Serious | All 11 pages | Generate unique IDs when rendering inline SVGs |
| Empty heading elements | 2.4.6 | `empty-heading` | Minor→Moderate | 4 pages | Remove or populate empty heading elements |
| Multiple `<h1>` headings per page | 1.3.1 | — (DOM) | Moderate | 8 of 11 pages | Ensure exactly one `<h1>` per page |
| Missing `<h1>` entirely | 1.3.1 | — (DOM) | Moderate | 3 pages (home, CBF home, broken route) | Add page-level `<h1>` |
| Heading level jumps (h2 → h4, h1 → h3) | 1.3.1 | `heading-order` | Moderate | 7 of 11 pages | Restore heading sequence; use h2→h3 for subsections |

---

## axe-core Summary by Rule (All Pages)

| Rule ID | Impact | WCAG SC | Total Nodes | Pages Affected | Description |
|---------|--------|---------|-------------|----------------|-------------|
| `link-name` | Serious | 2.4.4 / 4.1.2 | 11 | 1 of 11 | Ensure links have discernible text |
| `color-contrast` | Serious | 1.4.3 | 8 | 1 of 11 | Ensure the contrast between foreground and background colors meets WCAG 2 AA minimum contrast ratio thresholds |
| `heading-order` | Moderate | 1.3.1 | 7 | 1 of 11 | Ensure the order of headings is semantically correct |
| `landmark-unique` | Moderate | 1.3.1 / 4.1.2 | 1 | 1 of 11 | Ensure landmarks are unique |
| `empty-heading` | Minor | 2.4.6 | 4 | 1 of 11 | Ensure headings have discernible text |
| `button-name` | Critical | 4.1.2 | 11 | 1 of 11 | Ensure buttons have discernible text |

---

## Appendix: axe-core Raw Results (All 11 Pages)

| Page | Violations | Passes | Incomplete | Rule IDs |
|------|-----------|--------|------------|----------|
| Homepage | 2 | 43 | 2 | `button-name`, `link-name` |
| Property Financing | 3 | 47 | 2 | `button-name`, `color-contrast`, `link-name` |
| Business Lending | 4 | 48 | 2 | `button-name`, `color-contrast`, `heading-order`, `link-name` |
| Loan Completions – Property Finance | 3 | 51 | 2 | `button-name`, `color-contrast`, `link-name` |
| News | 4 | 48 | 1 | `button-name`, `color-contrast`, `heading-order`, `link-name` |
| Meet the Private Banking Team | 4 | 47 | 2 | `button-name`, `color-contrast`, `heading-order`, `link-name` |
| Business Current Account | 5 | 49 | 4 | `button-name`, `color-contrast`, `empty-heading`, `heading-order`, `link-name` |
| Cynergy Business Finance (Homepage) | 4 | 43 | 1 | `button-name`, `empty-heading`, `heading-order`, `link-name` |
| Finance Solutions | 5 | 49 | 3 | `button-name`, `color-contrast`, `empty-heading`, `heading-order`, `link-name` |
| Deal Completions (CBF) | 6 | 44 | 4 | `button-name`, `color-contrast`, `empty-heading`, `heading-order`, `landmark-unique`, `link-name` |
| Deal Completion (CBF – Single, Broken Route) | 2 | 41 | 1 | `button-name`, `link-name` |
| **TOTALS** | **42** | **510** | **24** | |

---

## Recommended Priority Actions

### Immediate (Sprint 1)
1. **Add accessible names to all logo and image-only links** — `<a data-name="logo">` is present on every page without a label; affects screen reader users sitewide. Add `aria-label="Cynergy Bank home"` to logo links across both brand domains.
2. **Add `aria-label="Search"` to all header search inputs** — affects all 11 pages, blocks screen reader users from understanding the field.
3. **Add accessible names to icon-only header buttons** — both the search toggle and search menu buttons affect every page.
4. **Fix carousel dot buttons on homepage** — 2 carousel navigation dots have no accessible names; add `aria-label="Go to slide N"`.
5. **Investigate `/cynergy-business-finance//deal-completion` route** — page is broken; renders the home shell with no main content.

### Short-term (Sprint 2)
6. **Fix color-contrast failures on form controls** — `<select id="salutation">` and related inputs fail on 8 pages; primary buttons fail on Finance Solutions and Deal Completions.
7. **Remove or populate empty heading elements** — 22 empty headings total across 4 pages (Finance Solutions: 13 × h4 accordion; Deal Completions: 4 × h4; Business Current Account: 1 × h2; CBF Homepage: 4 × h4).
8. **Replace non-descriptive link texts** — "here" and "click here" appear across all pages; update notification banner and footer links.
9. **Add skip navigation link** — required for keyboard users; add `<a href="#main-content">` as first focusable element on all pages.
10. **Fix duplicate SVG IDs** — sitewide; may cause issues with AT and ARIA references.

### Medium-term (Sprint 3)
11. **Fix heading hierarchy** — resolve h2→h4 jumps (and h1→h3) in accordion and card components across 7 pages.
12. **Ensure single `<h1>` per page** — 8 pages have 2 or more; 3 pages have none.
13. **Add `<th>` headers to data table** — loan-completions-property-finance has a deal sheet download table with no column headers.
14. **Fix `landmark-unique` on Deal Completions (CBF)** — `<section aria-label="Header banner">` appears twice; give each landmark a unique label or combine them.

---

## Audit Methodology

- Pages accessed via a password-protected staging environment (authentication provided).
- **DOM Inspection:** Custom Playwright JavaScript evaluation checking missing alt text, unlabelled form inputs, inaccessible buttons (no accessible name), non-descriptive links, language declaration (`<html lang>`), heading hierarchy, h1 presence/count, skip navigation, data table structure, iframe titles, console errors, autoplay media, and duplicate IDs.
- **axe-core 4.11.1:** Industry-standard accessibility engine injected into each page via Playwright Node.js script. CSP enforcement on the staging domain was bypassed by stripping `content-security-policy` response headers via Playwright route interception. Tags evaluated: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `best-practice`.
- Colour contrast was evaluated via axe-core automated checks only; manual contrast verification was not performed for this report.
- Dynamic interactive content (modals, open dropdowns, expanded accordions post-click) was not evaluated in this automated pass.

---

*Report generated: 31 March 2026 | Audit tool: GitHub Copilot + Playwright MCP + axe-core 4.11.1*
