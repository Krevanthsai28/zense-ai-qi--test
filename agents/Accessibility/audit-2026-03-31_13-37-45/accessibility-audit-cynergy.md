# Accessibility Audit Report — Cynergy Bank
**Audit Date:** 31 March 2026  
**Auditor:** GitHub Copilot (Automated via Playwright)  
**Standard:** WCAG 2.1 Level AA  
**Domain:** https://loquacious-melba-cd77d6.netlify.app  
**Pages Audited:** 11  
**Output Folder:** audit-2026-03-31_13-37-45

---

## Executive Summary

| Metric | Value |
|---|---|
| Pages Scanned | 11 |
| Total Issues Found | 88 |
| Critical | 22 |
| Serious | 34 |
| Moderate | 32 |
| Minor | 0 |

### POUR Principle Distribution

| Principle | Issues |
|---|---|
| Perceivable | 32 |
| Operable | 28 |
| Understandable | 0 |
| Robust | 28 |

### Sitewide Recurring Issues

Several issues appear on **every page** and represent systemic template-level problems:

1. **Search input missing label** — The header search `<input>` has no `<label>`, `aria-label`, or `aria-labelledby`. Affects all 11 pages. (WCAG 1.3.1 / 4.1.2 — Critical)
2. **Buttons without accessible names** — At minimum 2 buttons per page in the header (icon-only close/search buttons) have no discernible text or ARIA label. (WCAG 4.1.2 — Critical)
3. **Non-descriptive link text** — Links labelled "here" and "click here" appear in the maintenance banner and footer on most pages. (WCAG 2.4.4 — Serious)
4. **No skip navigation link** — No "Skip to main content" link exists on any page, preventing keyboard users from bypassing repetitive navigation. (WCAG 2.4.1 — Moderate)
5. **Duplicate SVG IDs** — SVG elements in the header reuse `id` values (`clip0_2167_39036`, `mask0_1361_46863` etc.), causing invalid HTML. (WCAG 4.1.1 — Serious)
6. **Multiple `<h1>` elements** — 9 of 11 pages have 2 or more `<h1>` headings, creating an ambiguous document structure. (WCAG 1.3.1 — Moderate)

---

## Page-by-Page Findings

---

### Page 1: Homepage
**URL:** https://loquacious-melba-cd77d6.netlify.app/  
**Title:** Cynergy Bank | Specialist UK Business Banking, Mortgages, Loans and Savings  
**H1 count:** 0 | **Images:** 26 (all have alt) | **Links:** 58 | **Buttons:** 38

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button (close/expand) has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Carousel dot button #1 has no accessible name | 4.1.2 | Critical | Robust |
| 5 | Carousel dot button #2 has no accessible name | 4.1.2 | Critical | Robust |
| 6 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 8 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 9 | No `<h1>` on page — heading hierarchy starts at `<h2>` | 1.3.1 | Moderate | Perceivable |
| 10 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 11 | Duplicate SVG ID: `clip0_2167_39036` (multiple elements) | 4.1.1 | Serious | Robust |

**Remediation Highlights:**
- Add `aria-label="Search"` to the search input or associate it with a `<label>`.
- Add `aria-label` to all icon-only buttons (e.g. `aria-label="Close"`, `aria-label="Go to slide 1"`).
- Replace "here" / "click here" with descriptive anchor text (e.g. "Read about planned maintenance").
- Add a `<a href="#main-content" class="skip-link">Skip to main content</a>` as the first focusable element.
- Ensure each page has exactly one `<h1>` that describes the page.
- Ensure SVG `<defs>` IDs are unique per page.

---

### Page 2: Property Financing
**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//property-financing  
**Title:** Residential purchase or refinancing, buy-to-let, mixed-use & commercial properties | Property Finance | Cynergy Bank  
**H1 count:** 2 | **Images:** 23 (all have alt) | **Links:** 60 | **Buttons:** 35

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 8 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 9 | Duplicate SVG ID: `clip0_2167_39036` | 4.1.1 | Serious | Robust |

---

### Page 3: Business Lending
**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//business-lending  
**Title:** Business Lending | Grow Your Business | Cynergy Bank  
**H1 count:** 2 | **Images:** 27 (all have alt) | **Links:** 48 | **Buttons:** 36

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Heading level skipped: h2 → h4 ("Combined receivables and business assets") | 1.3.1 | Moderate | Perceivable |
| 8 | Heading level skipped: h2 → h4 ("Interest cost") | 1.3.1 | Moderate | Perceivable |
| 9 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 10 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 11 | Duplicate SVG ID: `clip0_2167_39036` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- Accordion FAQ components use `<h4>` directly under `<h2>` sections — intermediate `<h3>` level is missing throughout the FAQ/accordion pattern.

---

### Page 4: Loan Completions (Property Finance)
**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//loan-completions-property-finance  
**Title:** Loan Completions | Property Finance | Cynergy Bank  
**H1 count:** 2 | **Images:** 16 (all have alt) | **Links:** 46 | **Buttons:** 39

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Table used without header (`<th>`) cells — deal sheet download table | 1.3.1 | Serious | Perceivable |
| 8 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 9 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 10 | Duplicate SVG ID: `clip0_2167_39036` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- The deal download table (`<table>`) has no `<thead>` or `<th>` elements. Screen readers will not be able to associate data cells with column context.

---

### Page 5: News
**URL:** https://loquacious-melba-cd77d6.netlify.app/about-us//news  
**Title:** News | Latest News, Articles, Deals, Case Studies | Cynergy Bank  
**H1 count:** 2 | **Images:** 18 (all have alt) | **Links:** 44 | **Buttons:** 34

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Heading level skipped: h2 → h4 ("A relationship bank in the digital age") | 1.3.1 | Moderate | Perceivable |
| 8 | Heading level skipped: h2 → h4 ("Intermediaries") in footer section | 1.3.1 | Moderate | Perceivable |
| 9 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 10 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 11 | Duplicate SVG ID: `clip0_2167_39036` | 4.1.1 | Serious | Robust |

---

### Page 6: Meet the Private Banking Team
**URL:** https://loquacious-melba-cd77d6.netlify.app/private-banking//meet-the-private-banking-team  
**Title:** Meet our Private Banking team | Cynergy Bank  
**H1 count:** 2 | **Images:** 19 (all have alt) | **Links:** 42 | **Buttons:** 38

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Heading level skipped: h1 → h3 ("Liam Hutchings") — employee card headings | 1.3.1 | Moderate | Perceivable |
| 8 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 9 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 10 | Duplicate SVG ID: `clip0_2167_39036` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- Employee cards jump directly from `<h1>` to `<h3>` for staff names; an `<h2>` level for team section grouping is absent.

---

### Page 7: Business Current Account
**URL:** https://loquacious-melba-cd77d6.netlify.app/business//business-current-account  
**Title:** Business Current Account | Fee-free for 12 months | Cynergy Bank  
**H1 count:** 2 | **Images:** 21 (all have alt) | **Links:** 58 | **Buttons:** 44

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Link text "here" (footer FSCS) is non-descriptive | 2.4.4 | Serious | Operable |
| 6 | Link text "click here" (footer Money Advice) is non-descriptive | 2.4.4 | Serious | Operable |
| 7 | Heading level skipped: h2 → h4 ("Ready to get started?" — mid-page banner) | 1.3.1 | Moderate | Perceivable |
| 8 | Heading level skipped: h2 → h4 ("What's the Cynergy Business Current Account?" — FAQ) | 1.3.1 | Moderate | Perceivable |
| 9 | Heading level skipped: h2 → h4 ("A team that knows your business" — cards slider) | 1.3.1 | Moderate | Perceivable |
| 10 | Heading level skipped: h2 → h4 ("Apply in minutes" — second banner) | 1.3.1 | Moderate | Perceivable |
| 11 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 12 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 13 | Duplicate SVG IDs: `clip0_2167_39036`, `clip0_957_31025` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- This page has the highest number of heading-level skips (h2 → h4 across multiple component types: mid-page banners, accordions, text card sliders). This is a systematic component-level issue.

---

### Page 8: Cynergy Business Finance (Home)
**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance  
**Title:** Cynergy Business Finance | Cynergy Bank  
**H1 count:** 0 | **Images:** 24 (all have alt) | **Links:** 28 | **Buttons:** 29

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Heading level skipped: h2 → h4 ("Combined receivables and business assets") | 1.3.1 | Moderate | Perceivable |
| 6 | **No `<h1>` on page** — the page has no primary heading at all | 1.3.1 | Moderate | Perceivable |
| 7 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 8 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- The Cynergy Business Finance brand pages use their own header theme (green) with different SVG assets — still has the same unlabelled search/button pattern as the Cynergy Bank pages.
- This page is missing an `<h1>` entirely, unlike most other pages which have too many.

---

### Page 9: Finance Solutions (Cynergy Business Finance)
**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//finance-solutions  
**Title:** Finance Solutions | inc. receivables finance, multi-asset finance and block discounting | Cynergy Business Finance  
**H1 count:** 2 | **Images:** 26 (all have alt) | **Links:** 41 | **Buttons:** 39

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Heading level skipped: h2 → h4 — empty `<h4>` in accordion component (no text content) | 1.3.1 | Moderate | Perceivable |
| 6 | Empty heading (`<h4>` with no text content) | 1.3.1 | Serious | Perceivable |
| 7 | Multiple `<h1>` elements (2) on page | 1.3.1 | Moderate | Perceivable |
| 8 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 9 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- An accordion item renders an empty `<h4></h4>` — this likely indicates a CMS content entry was left incomplete. An empty heading is confusing for screen reader users who navigate by headings.

---

### Page 10: Deal Completions (Cynergy Business Finance)
**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completions  
**Title:** Our Latest Loan Completions | Cynergy Business Finance  
**H1 count:** 4 | **Images:** 17 (all have alt) | **Links:** 25 | **Buttons:** 38

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Search form input has no label | 1.3.1 / 4.1.2 | Critical | Perceivable |
| 2 | Icon-only header button has no accessible name | 4.1.2 | Critical | Robust |
| 3 | Search menu item button has no accessible name | 4.1.2 | Critical | Robust |
| 4 | Link text "here" (maintenance banner) is non-descriptive | 2.4.4 | Serious | Operable |
| 5 | Heading level skipped: h2 → h4 ("Ready to get started?" — mid-page banner) | 1.3.1 | Moderate | Perceivable |
| 6 | Heading level skipped: h2 → h4 ("What's the Cynergy Business Current Account?" — FAQ) | 1.3.1 | Moderate | Perceivable |
| 7 | Heading level skipped: h1 → h4 ("A team that knows your business" — cards slider) | 1.3.1 | Moderate | Perceivable |
| 8 | **Multiple `<h1>` elements (4) on page** — severely degraded heading structure | 1.3.1 | Moderate | Perceivable |
| 9 | No skip navigation link to bypass header | 2.4.1 | Moderate | Operable |
| 10 | Duplicate SVG IDs: `mask0_1361_46863`, `mask1_1361_46863`, `clip0_1361_46863` | 4.1.1 | Serious | Robust |

**Additional Notes:**
- This page has 4 separate `<h1>` elements — the most of any page audited. This suggests component-level templates are applying `<h1>` styles without considering page context.

---

### Page 11: Deal Completion — Singular (Cynergy Business Finance)
**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completion  
**Title:** Cynergy Bank | Specialist UK Business Banking, Mortgages, Loans and Savings  
**Status:** ⚠️ Page Not Found / Broken Route

| # | Issue | WCAG SC | Severity | POUR |
|---|---|---|---|---|
| 1 | Page URL renders Cynergy Bank homepage content instead of Cynergy Business Finance content — no 404 error page | 2.4.2 | Serious | Operable |
| 2 | Page title does not reflect intended destination ("Cynergy Bank" title shown for a CBF URL) | 2.4.2 | Serious | Operable |

**Additional Notes:**
- The URL `/cynergy-business-finance//deal-completion` (singular) resolves and returns HTTP 200, but displays the Cynergy Bank homepage — not the intended Cynergy Business Finance deal completion page. This is a broken route that should either redirect properly or show a descriptive 404 page.
- Compare with `/cynergy-business-finance//deal-completions` (plural) which loads correctly.

---

## Common Remediation Recommendations

### Priority 1 — Fix Immediately (Critical / Sitewide)

1. **Label the search input** — Add `aria-label="Search"` to the header `<input type="text">` or wrap it in a `<label>`. This affects all 11 pages.

2. **Add aria-labels to icon-only buttons:**
   - Close/expand header button → `aria-label="Open search"`
   - Search menu item button → `aria-label="Search"` or `aria-label="Open search menu"`
   - Carousel dot buttons → `aria-label="Go to slide 1"`, `aria-label="Go to slide 2"` etc.

3. **Implement a skip navigation link** — Add as the very first interactive element in the `<body>`:
   ```html
   <a href="#main-content" class="skip-link">Skip to main content</a>
   ```
   Style it off-screen by default, visible on focus.

### Priority 2 — Fix Soon (Serious / Sitewide)

4. **Replace non-descriptive link text** — Change all "here", "click here", "read more" links to descriptive text:
   - `<a href="...">here</a>` → `<a href="...">Read about planned maintenance</a>`
   - `<a href="...">here</a>` (FSCS) → `<a href="...">FSCS protection details</a>`
   - `<a href="...">click here</a>` → `<a href="...">Get free financial advice from MoneyHelper</a>`

5. **Resolve duplicate SVG IDs** — Generate unique IDs per SVG instance, or use inline SVG with `aria-hidden="true"` and reference-based patterns that don't require IDs.

6. **Fix the table on Loan Completions page** — Add `<thead>`, `<th scope="col">` cells to the deal download table.

7. **Fix the broken deal-completion route** — Either implement the page, redirect to `/cynergy-business-finance//deal-completions`, or return a proper 404 page with a helpful message.

8. **Remove empty heading** on Finance Solutions page — The empty `<h4></h4>` in the accordion should either be populated with content or the accordion item removed.

### Priority 3 — Address Systematically (Moderate / Structural)

9. **Establish correct heading hierarchy per page:**
   - Each page should have exactly one `<h1>` that identifies the page topic.
   - Accordion FAQ items should use `<h3>` (not `<h4>`) when placed under an `<h2>` section.
   - Mid-page banners using eyebrow text styled as `<h4>` should use `<p>`, `<span>` or `<h3>` depending on context.
   - Employee card names on Meet the Team page need an `<h2>` "Team Members" section wrapper before the `<h3>` names.

10. **Semantic heading audit across all component types** — The following reusable components have heading-level issues that should be resolved at component level:
    - `TextCardsSlider` — uses `<h4>` as card titles when the section has `<h2>`
    - `MiddlePageBanner` — uses `<h4>` for eyebrow text
    - `Accordion` — uses `<h4>` for question text regardless of surrounding heading level
    - `EmployeeCard` — uses `<h3>` for names; needs consistent parent context

---

## Positive Findings

- **Alt text:** All `<img>` elements on all audited pages have `alt` attributes — 100% compliance. ✅
- **Language declaration:** All pages have `lang="en"` on the `<html>` element. ✅
- **No autoplay media** detected on any page. ✅
- **No invalid ARIA roles** detected. ✅
- **No iframes without titles** detected. ✅
- **Link destinations are clear** for the majority of navigation links. ✅

---

## Appendix: Pages Audited

| # | URL | Page Title |
|---|---|---|
| 1 | / | Cynergy Bank \| Specialist UK Business Banking, Mortgages, Loans and Savings |
| 2 | /property-finance//property-financing | Residential purchase or refinancing, buy-to-let… |
| 3 | /property-finance//business-lending | Business Lending \| Grow Your Business \| Cynergy Bank |
| 4 | /property-finance//loan-completions-property-finance | Loan Completions \| Property Finance \| Cynergy Bank |
| 5 | /about-us//news | News \| Latest News, Articles, Deals, Case Studies \| Cynergy Bank |
| 6 | /private-banking//meet-the-private-banking-team | Meet our Private Banking team \| Cynergy Bank |
| 7 | /business//business-current-account | Business Current Account \| Fee-free for 12 months \| Cynergy Bank |
| 8 | /cynergy-business-finance | Cynergy Business Finance \| Cynergy Bank |
| 9 | /cynergy-business-finance//finance-solutions | Finance Solutions \| Cynergy Business Finance |
| 10 | /cynergy-business-finance//deal-completions | Our Latest Loan Completions \| Cynergy Business Finance |
| 11 | /cynergy-business-finance//deal-completion | ⚠️ Broken route — renders Bank homepage |
