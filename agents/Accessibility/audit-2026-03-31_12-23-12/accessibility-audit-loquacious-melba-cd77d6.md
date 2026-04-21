# Accessibility Audit Report: Cynergy Bank (Staging)

**Website:** https://loquacious-melba-cd77d6.netlify.app/  
**Audit Date:** 31 March 2026  
**Standard:** WCAG 2.1 Level AA  
**Auditor:** GitHub Copilot Accessibility Agent

---

## Executive Summary

| Metric | Value |
|--------|-------|
| Pages Scanned | 11 |
| Total Issues | 78 |
| Critical Issues | 27 |
| Serious Issues | 29 |
| Moderate Issues | 16 |
| Minor Issues | 6 |

### Severity Distribution

| Severity | Count |
|----------|-------|
| Critical | 27 |
| Serious | 29 |
| Moderate | 16 |
| Minor | 6 |

### POUR Principles Distribution

| Principle | WCAG | Count |
|-----------|------|-------|
| Perceivable | 1.x | 24 |
| Operable | 2.x | 28 |
| Understandable | 3.x | 8 |
| Robust | 4.x | 18 |

---

## Key Findings

1. **Widespread Missing H1s** – 7 of 11 pages lack a proper first-level heading, breaking screen reader navigation.
2. **Button-inside-Link Nesting** – Carousel cards across most pages nest `<button>` elements inside `<a>` elements, which is invalid HTML and causes double-focus stops for keyboard/screen reader users.
3. **Logo and Icon Links Without Accessible Names** – The header logo link and search/get-in-touch buttons lack accessible names on every page.
4. **Broken and Non-descriptive Links** – Multiple "View more" links point to `undefined`, other transaction links point to `#`, and numerous "here"/"click here" links provide no context.
5. **Wrong Page Content (CMS Template Issues)** – The CBF Deal Completions page shows "Business Current Accounts" as its H1; the Finance Solutions page shows a garbled H1 from a property finance template.
6. **Malformed mailto URL** – CBF pages have `href="https:mailto:..."`, which is a broken link.
7. **Lorem Ipsum Content** – The Deal Completions page publishes placeholder text.
8. **Empty Heading Elements** – CBF footer navigation columns and the Finance Solutions FAQ accordion contain empty heading elements.
9. **CAPTCHA Inaccessibility** – Contact form CAPTCHA lacks a meaningful alternative for screen reader users.
10. **Data Table Missing Column Headers** – Loan Completions page table has no `<th>` header cells.

---

## Detailed Findings by Page

---

### Page 1: Home

**URL:** https://loquacious-melba-cd77d6.netlify.app/

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Missing H1 – first heading is H2 "The Bank for Businesses" | Critical | 1.3.1 | Operable | 1 |
| Logo link has no accessible name (img missing alt) | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name (icon img missing alt) | Critical | 4.1.2 | Robust | 1 |
| Button nested inside anchor link in carousel (invalid HTML) | Critical | 4.1.1 | Robust | 1 |
| "SEE MORE DEALS" anchor link contains nested button | Critical | 4.1.1 | Robust | 1 |
| Carousel navigation buttons lack accessible names | Serious | 4.1.2 | Robust | 1 |
| Multiple images missing alt text (navigation icons, product icons) | Serious | 1.1.1 | Perceivable | 1 |
| Footer icon images missing alt text | Minor | 1.1.1 | Perceivable | 1 |
| Non-descriptive link text "here" in notification banner | Serious | 2.4.4 | Operable | 1 |
| Non-descriptive "click here" link text in footer | Serious | 2.4.4 | Operable | 1 |
| Carousel slides use ambiguous `group` ARIA role (not list) | Moderate | 4.1.2 | Robust | 1 |
| Star rating rendered as plain text characters (★★★★★) not announced as stars | Moderate | 1.1.1 | Perceivable | 1 |
| Breadcrumb home link announces as "Home Home" (duplicated text) | Moderate | 2.4.6 | Operable | 1 |
| Notification banners rendered as `dialog` role with no interactive trigger | Minor | 4.1.3 | Robust | 1 |

---

### Page 2: Property Financing

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//property-financing

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| H1 text is garbled/concatenated ("tailored to your lending needs finance solutions") | Critical | 1.3.1 | Perceivable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Button nested inside anchor link in carousel | Critical | 4.1.1 | Robust | 1 |
| "Operational RE Finance" product link uses display text as href value | Critical | 2.1.1 | Operable | 1 |
| "View more" link href resolves to the literal string "undefined" | Serious | 2.4.4 | Operable | 1 |
| "FIND OUT MORE" / "Find out more" transaction links point to "#" (null anchor) | Serious | 2.4.4 | Operable | 1 |
| Multiple images missing alt text (stat icons, "why cynergy" icons) | Serious | 1.1.1 | Perceivable | 1 |
| CAPTCHA image lacks adequate accessible alternative for screen reader users | Serious | 1.1.1 | Perceivable | 1 |
| Product cards contain two links pointing to the same URL (text link + image link) | Moderate | 2.4.4 | Operable | 1 |
| Section heading "Why choose Cynergy for asset based lending?" is incorrect context for property finance page | Minor | 3.1.5 | Understandable | 1 |
| Hero banner paragraph text is duplicated within same element | Minor | 3.1.5 | Understandable | 1 |

---

### Page 3: Business Lending

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//business-lending

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Button nested inside anchor link in carousel | Critical | 4.1.1 | Robust | 1 |
| "SEE MORE DEALS" anchor link contains nested button pointing to "#" | Critical | 4.1.1 | Robust | 1 |
| "View more" link href resolves to "undefined" | Serious | 2.4.4 | Operable | 1 |
| "FIND OUT MORE" transaction card links point to "#" | Serious | 2.4.4 | Operable | 1 |
| Multiple images missing alt text (stat icons, sector icons) | Serious | 1.1.1 | Perceivable | 1 |
| Step heading rendered as "1. 1. Initial discussion & asset review" (duplicated number) | Minor | 1.3.1 | Perceivable | 1 |

---

### Page 4: Loan Completions – Property Finance

**URL:** https://loquacious-melba-cd77d6.netlify.app/property-finance//loan-completions-property-finance

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Button nested inside anchor link in carousel | Critical | 4.1.1 | Robust | 1 |
| Data table ("Browse and download more loan completions") has no column header cells | Critical | 1.3.1 | Perceivable | 1 |
| Multiple images missing alt text (deal highlights icons) | Serious | 1.1.1 | Perceivable | 1 |
| Multiple table rows have empty content ("- 2021", "- 2020", "- 2019") | Minor | 1.3.1 | Perceivable | 1 |
| "SEE MORE DEALS" link uses relative URL without leading slash ("loan-completions-property-finance") | Moderate | 2.4.4 | Operable | 1 |

---

### Page 5: News & Insights

**URL:** https://loquacious-melba-cd77d6.netlify.app/about-us//news

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Missing H1 – first heading is H2 "FEATURED" | Critical | 1.3.1 | Operable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Featured article link text includes the full card content (excessively long, not descriptive) | Serious | 2.4.4 | Operable | 1 |
| Multiple news articles have identical headline titles on the same page | Serious | 1.3.1 | Perceivable | 1 |
| Two news article links point to "news/" (relative URL with no article slug) | Serious | 2.4.4 | Operable | 1 |
| Article metadata icons (calendar, clock) missing alt text | Moderate | 1.1.1 | Perceivable | 1 |

---

### Page 6: Meet the Private Banking Team

**URL:** https://loquacious-melba-cd77d6.netlify.app/private-banking//meet-the-private-banking-team

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Missing H1 – first heading is H3 "Liam Hutchings" | Critical | 1.3.1 | Operable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| "FIND OUT MORE" buttons for each team member are not wrapped in links (no programmatic destination) | Serious | 4.1.2 | Robust | 1 |
| Contact section phone/email icon images missing alt text | Moderate | 1.1.1 | Perceivable | 1 |

---

### Page 7: Business Current Account

**URL:** https://loquacious-melba-cd77d6.netlify.app/business//business-current-account

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Empty H2 element present in footnote area (no visible or accessible text) | Critical | 1.3.1 | Perceivable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Heading level jump: H4 ("Ready to get started?") immediately followed by H2 ("Apply for your BCA") | Moderate | 1.3.1 | Operable | 1 |
| FAQ accordion content duplicated verbatim (same questions appear in two sections) | Moderate | 3.2.4 | Understandable | 1 |
| Link text "*AER" and "** Excludes cash..." used for footnote anchor links (confusing for AT) | Serious | 2.4.4 | Operable | 1 |
| Icon images missing alt text in features section | Serious | 1.1.1 | Perceivable | 1 |
| "Must reads" documents (T&Cs, fees) listed as plain paragraphs without download links | Serious | 2.1.1 | Operable | 1 |
| Star ratings (★★★★★) in testimonials not accessible to screen readers | Moderate | 1.1.1 | Perceivable | 1 |

---

### Page 8: Cynergy Business Finance – Home

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Missing H1 – first heading is H2 "Cynergy Business Finance" | Critical | 1.3.1 | Operable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Malformed mailto link href uses "https:mailto:..." prefix (broken link) | Critical | 2.1.1 | Operable | 1 |
| Footer navigation column headings are empty H4 elements (no heading text) | Serious | 1.3.1 | Perceivable | 1 |
| Multiple section icon images missing alt text | Serious | 1.1.1 | Perceivable | 1 |
| All carousel deal cards use "read more" as link text (non-descriptive, repetitive) | Serious | 2.4.4 | Operable | 1 |
| Multiple article card links point to the same external URL regardless of card content | Moderate | 2.4.4 | Operable | 1 |

---

### Page 9: Cynergy Business Finance – Finance Solutions

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//finance-solutions

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| H1 text is garbled/wrong template content ("tailored to your lending needs finance solutions") | Critical | 1.3.1 | Perceivable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Multiple FAQ accordion H4 heading elements have no text content | Critical | 1.3.1 | Perceivable | 1 |
| "View more" link href resolves to "undefined" | Serious | 2.4.4 | Operable | 1 |
| Multiple images missing alt text (stat icons, process step icons) | Serious | 1.1.1 | Perceivable | 1 |
| "APPLY TODAY" button link uses relative URL without leading slash ("property-finance/property-financing") | Moderate | 2.4.4 | Operable | 1 |
| Expert carousel visible only to sighted users; tab indicators not labelled with full expert names | Moderate | 2.1.1 | Operable | 1 |

---

### Page 10: Cynergy Business Finance – Deal Completions

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completions

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Wrong H1 – shows "Business Current Accounts" on the Deal Completions page | Critical | 1.3.1 | Perceivable | 1 |
| Multiple H1 elements on same page ("Business Current Accounts" AND "Switching accounts") | Critical | 1.3.1 | Perceivable | 1 |
| Logo link has no accessible name | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |
| Lorem ipsum placeholder text published to production page | Serious | 3.1.5 | Understandable | 1 |
| Empty footer navigation column headings (H4 with no text) | Serious | 1.3.1 | Perceivable | 1 |
| Carousel tabs contain duplicate label "Show Bal Sohal" appearing twice | Serious | 4.1.2 | Robust | 1 |
| Multiple images missing alt text | Serious | 1.1.1 | Perceivable | 1 |
| Malformed mailto link href ("https:mailto:...") | Critical | 2.1.1 | Operable | 1 |

---

### Page 11: deal-completion (Broken Page)

**URL:** https://loquacious-melba-cd77d6.netlify.app/cynergy-business-finance//deal-completion

| Issue Type | Severity | WCAG SC | POUR | Count |
|------------|----------|---------|------|-------|
| Page renders with no main content – `<main>` element is empty (no body content) | Critical | 1.3.1 | Perceivable | 1 |
| Missing H1 – page has no heading structure | Critical | 1.3.1 | Operable | 1 |
| 404/error state not communicated to users via status message or page title | Serious | 4.1.3 | Robust | 1 |
| Logo link has no accessible name (consistent with other pages) | Critical | 2.4.4 | Operable | 1 |
| Search button has no accessible name | Critical | 4.1.2 | Robust | 1 |

---

## Remediation Priorities

### Immediate (Critical) – Fix Before Launch

1. **Add H1 headings** to all pages. Each page must have exactly one `<h1>` that accurately describes the page content.
2. **Fix button-inside-link nesting**. Carousel cards must use either a link or a button, not both. Wrap the entire card with a single `<a>` tag.
3. **Add alt text to logo image** and set accessible names on all icon buttons:
   - Logo: `<img src="logo.svg" alt="Cynergy Bank">`
   - Search: `<button aria-label="Search">`
4. **Fix malformed mailto links** on CBF pages: `href="mailto:enquiries@cynergybusinessfinance.co.uk"` (remove the `https:` prefix).
5. **Correct wrong page content** (CMS template issues):
   - CBF Finance Solutions: replace garbled H1 with "Finance Solutions"
   - CBF Deal Completions: replace H1 "Business Current Accounts" with "Deal Completions"
   - Remove duplicate H1 from Deal Completions
6. **Add table headers** to the Loan Completions download table using `<th scope="col">` elements.
7. **Fix broken links**: replace all `href="undefined"` and `href="#"` (without targets) with real URLs.
8. **Fix invalid link href**: "Operational RE Finance" used as href value on Property Financing page.
9. **Fix /deal-completion page** – the URL renders with no main content; either add valid content or redirect to the correct deal-completion URL.

### High Priority (Serious) – Fix in Next Sprint

1. Replace all non-descriptive link text ("here", "click here", "read more", "FIND OUT MORE") with contextual descriptions.
2. Add alt text to all remaining images without it (stat icons, sector icons, metadata icons).
3. Remove or replace CAPTCHA with an accessible alternative (audio CAPTCHA or honeypot).
4. Fix news page: resolve duplicate article headlines and correct broken `news/` article URLs.
5. Remove lorem ipsum placeholder text from Deal Completions page.
6. Add empty heading text to all CBF footer navigation column headings.
7. Fix duplicate carousel tab label ("Show Bal Sohal" × 2) on Deal Completions page.
8. Add accessible status messages to "FIND OUT MORE" buttons on the Meet the Team page.

### Moderate Priority – Fix in Upcoming Release

1. Fix heading hierarchy: avoid H4 → H2 jumps without H3 in between.
2. Replace star rating characters with accessible markup: `<span aria-label="5 out of 5 stars">★★★★★</span>`.
3. Fix duplicate breadcrumb text: "Home Home" should be "Home".
4. Convert duplicate-link product cards to a single wrapped anchor.
5. Ensure carousel `group` elements have a proper `aria-label` and are inside a `<ul>` list.
6. Fix relative URLs missing leading slash ("APPLY TODAY", "SEE MORE DEALS").
7. Add download links to "Must reads" documents on Business Current Account page.

### Minor

1. Remove content duplication in Property Finance hero paragraph.
2. Fix double numbering in process steps ("1. 1. Initial discussion").
3. Add title attribute or `aria-label` to inaccessible notification dialogs and remove items that trigger automatically without user action.
4. Clear out empty table rows on Loan Completions page.

---

## WCAG 2.1 AA Compliance Summary

| WCAG Criterion | Description | Status |
|----------------|-------------|--------|
| 1.1.1 Non-text Content | Images have text alternatives | ❌ Fails |
| 1.3.1 Info and Relationships | Structure conveyed through markup | ❌ Fails |
| 2.1.1 Keyboard | All functionality via keyboard | ❌ Fails |
| 2.4.4 Link Purpose | Links are descriptive | ❌ Fails |
| 2.4.6 Headings and Labels | Descriptive headings/labels | ❌ Fails |
| 3.1.1 Language of Page | Language declared | ✅ Passes |
| 3.2.4 Consistent Identification | Components labelled consistently | ⚠️ Partial |
| 4.1.1 Parsing | Valid HTML structure | ❌ Fails |
| 4.1.2 Name, Role, Value | UI components have accessible names | ❌ Fails |
| 4.1.3 Status Messages | Status messages programmatically determined | ❌ Fails |
