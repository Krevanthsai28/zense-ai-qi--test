# Accessibility Audit Report

## Project: EBRD.com

- **Website:** https://www.ebrd.com/#
- **WCAG Level:** WCAG2AA
- **Completed:** 4/14/2026, 6:56:54 PM
- **Duration:** 395.3s

---

## Summary

| Metric | Value |
|--------|-------|
| Pages Audited | 52 |
| Total Issues | 344 |
| Unique Issues | 24 |
| Pass Rate | 86% |

### By Severity

- **Critical:** 113
- **Serious:** 123
- **Moderate:** 98
- **Minor:** 10

### By POUR Category

- **Perceivable:** 0
- **Operable:** 132
- **Understandable:** 0
- **Robust:** 212

---

## Page Results


### Home

**URL:** https://www.ebrd.com  
**Issues:** 6 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Overview: why finance with us?</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 2

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/south-eastern-europe/serbia/serbia-hero-1440x800.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/ukraine/Ukraine%20flag.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Links must have discernible text

Ensures links have discernible text

**WCAG:** wcag2a, wcag244, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="/home/what-we-do/focus-areas/nuclear-safety/making-chornobyl-safe.html" target="_self">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/link-name?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Products and services

**URL:** https://www.ebrd.com/home/what-we-do/products-and-services.html  
**Issues:** 11 | **Passed:** 39



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 5

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```
```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 4

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/united-kingdom/hq-wide-1400x300.png" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/south-eastern-europe/serbia/fructus-honey-farm/serbia-honey-hero.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### What we do

**URL:** https://www.ebrd.com/home/what-we-do.html  
**Issues:** 12 | **Passed:** 39



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 4

```html
<span aria-label="Author name" class="main-quote__left--sub-text"></span>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 3

```html
<h3>We deliver prosperity by strengthening a sustainable, well-run private sector—combining finance, expertise and policy reform.</h3>
```
```html
<h4>Supporting Ukraine</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/central-europe-and-baltic-states/croatia/Croatia%201400x800.png" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Who we are

**URL:** https://www.ebrd.com/home/who-we-are.html  
**Issues:** 13 | **Passed:** 39



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>A-Z list of all contacts</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/armenia/annual-meeting-2024-yerevan/am%202024%20donor%20day%201018.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### News and events

**URL:** https://www.ebrd.com/home/news-and-events.html  
**Issues:** 12 | **Passed:** 42



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 12

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3></h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3></h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/Design%20assets/events/homepage1017x500-nologo.png" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Contact the EBRD

**URL:** https://www.ebrd.com/home/contacts.html  
**Issues:** 9 | **Passed:** 38



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3>All contacts </h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Where we invest

**URL:** https://www.ebrd.com/home/what-we-do/where-we-invest.html  
**Issues:** 10 | **Passed:** 39



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Alternative text of images should not be repeated as text

Ensure image alternative is not repeated as text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<img class="flag-img" src="/content/dam/ebrd_dxp/assets/images/Design%20assets/country-flags/new/bosnia-herzegovina-flag-small-50x50.png" alt="Bosnia and Herzegovina" title="Bosnia and Herzegovina" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-redundant-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD business sectors

**URL:** https://www.ebrd.com/home/what-we-do/ebrd-sectors.html  
**Issues:** 7 | **Passed:** 40



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 10

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 10

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h2 class="related-content__header"></h2>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 10

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/ukraine/Oschadbank-hero-1282x682.png" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/united-kingdom/ebrd-hq/canary-wharf-building-hero-1282x682.png" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Environmental and social sustainability

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability.html  
**Issues:** 7 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<span aria-label="See All Events" class="main-cta__title--all"></span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```
```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Green economy transition and Paris alignment</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 3

```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/general-and-stock/solar-roof-hero-1129x736.jpg">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/Design%20assets/press-releases/2209_Moldova_0636.JPG" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Making Chornobyl safe

**URL:** https://www.ebrd.com/home/what-we-do/focus-areas/nuclear-safety/making-chornobyl-safe.html  
**Issues:** 8 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Buttons must have discernible text

Ensures buttons have discernible text

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<button class="nav-arrow nav-right" style="display: block;"><span class="ebrd-icon-chevron-right" aria-hidden="true"></span></button>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/button-name?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<h3>&nbsp;</h3>
```
```html
<h3>&nbsp;</h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4><strong>Interim Spent Fuel Storage Facility 2 (ISF2)</strong></h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 19

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/ukraine/chornobyl/chornobyl-story/2%2013.png" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/ukraine/chornobyl/chornobyl-story/desk-1440x800.jpeg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Links must be distinguishable without relying on color

Ensure links are distinguished from surrounding text in a way that does not rely on color

**WCAG:** wcag2a, wcag141  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="/home/what-we-do/focus-areas/nuclear-safety/chernobyl-shelter-fund.html">CSF</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/link-in-text-block?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Project financing

**URL:** https://www.ebrd.com/home/what-we-do/products-and-services/ebrd-project-financing.html  
**Issues:** 7 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-a971ee6831" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-a971ee6831-item-58459faeb1-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-a971ee6831-item-58459faeb1-tabpanel" aria-posinset="1" aria-setsize="2" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Our financial products</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Loans</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/assets/images/countries/united-kingdom/bank%20st%20building%20flyover%20hero_.png">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Office of the Chief Compliance Officer

**URL:** https://www.ebrd.com/home/who-we-are/strategies-governance-compliance/office-chief-compliance-officer.html  
**Issues:** 8 | **Passed:** 43



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-f3f41f68ff" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 4

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```
```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-f3f41f68ff-item-55be2d0108-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-f3f41f68ff-item-55be2d0108-tabpanel" aria-posinset="1" aria-setsize="8" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3>We lead the EBRD's commitment to ethical standards, which are crucial for upholding integrity in all the Bank’s financed projects. The EBRD's conduct and integrity are reinforced and reflected in our dedication to good governance and sustainable recovery.</h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/people/Senior%20management/senior-leadership-group/Jelena%20Madir/jelena-madir-quoteblock-68ax681.jpg" class="main-quote__image" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Independent Project Accountability Mechanism

**URL:** https://www.ebrd.com/home/what-we-do/projects/independent-project-accountability-mechanism.html  
**Issues:** 6 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a rel="noopener noreferrer" target="_self" aria-label="Assessment" title="Assessment">
					<span class="ebrd-icon-arrow-right high-level-cta__row--arrow" aria-hidden="true"></span>
				</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3>Submit a complaint</h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 3

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/people/IPAM%20landing%20page%20visual-1017x800.jpeg" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/Design%20assets/publications/pap/PAP-19--1282x682.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Information Request

**URL:** https://www.ebrd.com/home/forms/information-request.html  
**Issues:** 7 | **Passed:** 48



#### [MINOR] ARIA role should be appropriate for the element

Ensures role attribute has an appropriate value for the element

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<option data-empty-option="" role="none" value="">Please Select</option>
```
```html
<option data-empty-option="" role="none" value="">Please select</option>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-role?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Main landmark should not be contained in another landmark

Ensures the main landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="guideContainerWrapperNode guideContainerNode container" role="main" data-path="/content/forms/af/contact-us/jcr:content/guideContainer" data-guide-test-data="null" data-tmproot="3bd7af56-c616-4a00-9cfc-a2faffc9c6e4">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-main-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one main landmark

Ensures the document has at most one main landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<main class="container responsivegrid aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-main?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<main class="container responsivegrid aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Cookie policy

**URL:** https://www.ebrd.com/home/cookie-policy.html  
**Issues:** 4 | **Passed:** 46



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Site map

**URL:** https://www.ebrd.com/home/site-map.html  
**Issues:** 3 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Comment on proposal

**URL:** https://www.ebrd.com/home/comment-on-proposal.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Report fraud corruption prohibited practices

**URL:** https://www.ebrd.com/home/who-we-are/strategies-governance-compliance/office-chief-compliance-officer/report-fraud-corruption-prohibited-practices.html  
**Issues:** 4 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Report fraud, corruption and other Prohibited Practices or EBRD Staff Misconduct</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Project financing

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/what-we-do/products-and-services/ebrd-project-financing.html  
**Issues:** 7 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-a971ee6831" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks sidebar-relatedlinks--proposed" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-a971ee6831-item-58459faeb1-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-a971ee6831-item-58459faeb1-tabpanel" aria-posinset="1" aria-setsize="2" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Our financial products</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Loans</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/assets/images/countries/united-kingdom/bank%20st%20building%20flyover%20hero_.png">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Equity

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/what-we-do/products-and-services/equity.html  
**Issues:** 11 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-a2774af758" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-a2774af758-item-25254e9b3d-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-a2774af758-item-25254e9b3d-tabpanel" aria-posinset="1" aria-setsize="8" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<h4>Energy</h4>
```
```html
<h4>Project finance</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/digital/abstract-graphs-equity-1440x800.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform; transform: translate3d(0px, 20.37px, 0px);">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Trade Facilitation Programme | We invest in changing lives

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/work-with-us/trade-facilitation-programme.html  
**Issues:** 10 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-4235b87ce6" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-4235b87ce6-item-8ca99c425c-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-4235b87ce6-item-8ca99c425c-tabpanel" aria-posinset="1" aria-setsize="9" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 2

```html
<img src="/content/dam/ebrd_dxp/general-and-stock/GettyImages-1893699235.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```
```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/general-and-stock/abstract-laptop-typing-1282x682.jpg">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Support for startups and MSMEs

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/what-we-do/products-and-services/support-for-start-ups-and-msmes.html  
**Issues:** 6 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<span aria-label="See All Events" class="main-cta__title--all"></span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Explore our programmes</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 5

```html
<img src="/content/dam/ebrd_dxp/assets/images/Design%20assets/getty-raw/MSMEs%20getty%20image-1017x500-v1.jpg" loading="lazy">
```
```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/assets/images/Design%20assets/getty-raw/MSMEs%20webinar%20getty%20image-1282x682.jpg">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Policy and business advice

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/what-we-do/policy-and-business-advice.html  
**Issues:** 6 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-0c81714350" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-0c81714350-item-e362d160d3-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-0c81714350-item-e362d160d3-tabpanel" aria-posinset="1" aria-setsize="3" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">What we do</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Digitalisation</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/people/policy2.png" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Terms and conditions

**URL:** https://www.ebrd.com/home/terms-and-conditions.html  
**Issues:** 5 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3><strong>4. Content</strong></h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD values

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values.html  
**Issues:** 5 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Transition</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/general-and-stock/flowers-and-windfarms.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Human Capital and Equality of Opportunity

**URL:** https://www.ebrd.com/home/what-we-do/focus-areas/equality-of-opportunity.html  
**Issues:** 13 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-f85244836a" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-f85244836a-item-4f99be6ad1-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-f85244836a-item-4f99be6ad1-tabpanel" aria-posinset="1" aria-setsize="5" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Megatrends shaping our world and work</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 2

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/ukraine/svoja%201400x800.png" loading="lazy">
```
```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/assets/images/countries/central-asia/kazakhstan/HCEO_Borusan_Makina_Kazakhstan-1282x682.jpg">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Links must have discernible text

Ensures links have discernible text

**WCAG:** wcag2a, wcag244, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="/home/what-we-do/focus-areas/equality-of-opportunity/our-work.html" rel="noopener noreferrer" target="_blank">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/link-name?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Strategic and Capital Framework

**URL:** https://www.ebrd.com/home/what-we-do/strategic-and-capital-framework.html  
**Issues:** 4 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 9

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/united-kingdom/hq-wide-1400x300.png" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/green/robot-farm-wide-1400x300.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Access to Information Policy

**URL:** https://www.ebrd.com/home/who-we-are/strategies-governance-compliance/access-to-information-policy.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### History of the EBRD

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-history.html  
**Issues:** 6 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/rest-of-world/germany/Berlin%20Wall%201989/berlin%20wall%20hero.png" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Links must have discernible text

Ensures links have discernible text

**WCAG:** wcag2a, wcag244, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="/home/what-we-do/focus-areas/our-response-to-the-covid-19-pandemic.html"></a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/link-name?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD governance and leadership

**URL:** https://www.ebrd.com/home/who-we-are/our-organisation/ebrd-governance-leadership.html  
**Issues:** 7 | **Passed:** 40



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h2 class="related-content__header"></h2>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 3

```html
<h4>Directors of the EBRD</h4>
```
```html
<h4>EBRD Executive Committee</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Basic documents of the EBRD

**URL:** https://www.ebrd.com/home/news-and-events/publications/institutional-documents/basic-documents.html  
**Issues:** 12 | **Passed:** 37



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h2> </h2>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [MODERATE] All page content should be contained by landmarks

Ensures all page content is contained by landmarks

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<div class="hero-block">
        <div class="hero-block__text-wrapper">
            
                <h1>Basic documents of the EBRD </h1>
            
            
        </div>
        
    </div>
```
```html
<div class="publicationblock aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/region?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### The EBRD and transition

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-transition.html  
**Issues:** 6 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>Inclusive</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/people/people%20in%20street%20timelapse%20abstract-pano.jpg" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Our shareholders

**URL:** https://www.ebrd.com/home/who-we-are/our-organisation/shareholders.html  
**Issues:** 5 | **Passed:** 44



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-8974e008c3" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-8974e008c3-item-bfcee2ea58-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-8974e008c3-item-bfcee2ea58-tabpanel" aria-posinset="1" aria-setsize="3" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3 class="cmp-accordion__header main-accordion__header">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Media Enquiries

**URL:** https://www.ebrd.com/home/contacts/ebrd-media-enquiries.html  
**Issues:** 3 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Strategies and Policies

**URL:** https://www.ebrd.com/home/who-we-are/strategies-governance-compliance/ebrd-strategies-policies.html  
**Issues:** 4 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA roles used must conform to valid values

Ensures all elements with a role attribute use a valid value

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<div class="sidebar-relatedlinks" aria-label="Related Links Sidebar" role="Related Links Sidebar">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-roles?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Contacts List

**URL:** https://www.ebrd.com/home/contacts/ebrd-contacts-list.html  
**Issues:** 6 | **Passed:** 41



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<ol role="tab list" class="az-list__list" aria-multiselectable="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [MINOR] ARIA role should be appropriate for the element

Ensures role attribute has an appropriate value for the element

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<ol role="tab list" class="az-list__list" aria-multiselectable="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-role?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must be contained by particular parents

Ensures elements with an ARIA role that require parent roles are contained by them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 20

```html
<li role="tab" id="atoz-ff922e5ddd-item-7817506a35-tab" class="az-list__tab cmp-tabs__tab--active" aria-controls="atoz-ff922e5ddd-item-7817506a35-tabpanel" tabindex="0" data-cmp-hook-tabs="tab" aria-selected="true">A</li>
```
```html
<li role="tab" id="atoz-ff922e5ddd-item-a7596d99d3-tab" class="az-list__tab" aria-controls="atoz-ff922e5ddd-item-a7596d99d3-tabpanel" tabindex="-1" data-cmp-hook-tabs="tab" aria-selected="false">B</li>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-parent?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Our headquarters

**URL:** https://www.ebrd.com/home/who-we-are/our-organisation/our-headquarters.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Website Feedback

**URL:** https://www.ebrd.com/home/contacts/ebrd-website-feedback.html  
**Issues:** 3 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Our staff

**URL:** https://www.ebrd.com/home/who-we-are/our-organisation/ebrd-people.html  
**Issues:** 5 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h3 class="related-content__title">Where we invest</h3>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD additionality

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-additionality.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Multiparty Democracy and Pluralism

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-multiparty-democracy-and-pluralism.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Transparency and accountability

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/transparency-and-accountability.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Gender Equality

**URL:** https://www.ebrd.com/home/what-we-do/focus-areas/ebrd-gender-equality.html  
**Issues:** 5 | **Passed:** 42



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-101b207b1a" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-101b207b1a-item-3424fc8f01-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-101b207b1a-item-3424fc8f01-tabpanel" aria-posinset="1" aria-setsize="5" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 2

```html
<img src="/content/dam/ebrd_dxp/assets/images/countries/eastern-europe-and-the-caucasus/armenia/la-solar/2310_LASolar_Armenia_smaller.JPG" loading="lazy">
```
```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/testing/medium-shot-woman-holding-book.jpg">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Our work

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability/our-work.html  
**Issues:** 3 | **Passed:** 41



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD Green

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability/EBRD-green.html  
**Issues:** 11 | **Passed:** 38



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 3

```html
<h4>Green Cities</h4>
```
```html
<h4>MDBs and other international organisations</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 3

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/green/treetops-aerial-1017x424.png" loading="lazy">
```
```html
<img src="/content/dam/ebrd_dxp/assets/images/Design%20assets/press-releases/2209_Moldova_0636.JPG" loading="lazy">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Links must have discernible text

Ensures links have discernible text

**WCAG:** wcag2a, wcag244, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability/EBRD-green/Green-Economy-Transition-Paris-alignment.html" target="_self">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/link-name?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Policies and reports

**URL:** https://www.ebrd.com/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability/reports-and-policies.html  
**Issues:** 7 | **Passed:** 40



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 3

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 6

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4>10 performance requirements</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/general-and-stock/power%20energy%20windfarm%20generic%20hero.png">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Sustainability Awards

**URL:** https://www.ebrd.com/content/ebrd_dxp/uk/en/home/who-we-are/ebrd-values/ebrd-environmental-social-sustainability/sustainability-awards.html  
**Issues:** 4 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h4><strong>Sustainable Energy – joint winners</strong></h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### EBRD focus areas and initiatives

**URL:** https://www.ebrd.com/home/what-we-do/focus-areas.html  
**Issues:** 6 | **Passed:** 40



#### [CRITICAL] Elements must only use supported ARIA attributes

Ensures an element's role supports its ARIA attributes

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 10

```html
<span aria-expanded="false">View</span>
```
```html
<span aria-expanded="false">View</span>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-attr?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [SERIOUS] Elements must only use permitted ARIA attributes

Ensures ARIA attributes are not prohibited for an element's role

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 10

```html
<p class="related-content__date" aria-label="card date"></p>
```
```html
<p class="related-content__date" aria-label="card date"></p>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-prohibited-attr?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MINOR] Headings should not be empty

Ensures headings have discernible text

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<h2 class="related-content__header"></h2>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/empty-heading?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Independent Evaluation

**URL:** https://www.ebrd.com/home/who-we-are/strategies-governance-compliance/evaluation.html  
**Issues:** 4 | **Passed:** 44



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-bc3746ea4e" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-bc3746ea4e-item-c56ecefb97-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-bc3746ea4e-item-c56ecefb97-tabpanel" aria-posinset="1" aria-setsize="7" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Business Enquiry

**URL:** https://www.ebrd.com/home/forms/business-enquiry.html  
**Issues:** 7 | **Passed:** 48



#### [MINOR] ARIA role should be appropriate for the element

Ensures role attribute has an appropriate value for the element

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 4

```html
<option data-empty-option="" role="none" value="">Please select</option>
```
```html
<option data-empty-option="" role="none" value="">Please select</option>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-allowed-role?application=axeAPI)

---

#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 1

```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Main landmark should not be contained in another landmark

Ensures the main landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="guideContainerWrapperNode guideContainerNode container" role="main" data-path="/content/forms/af/business-enquiry-form/jcr:content/guideContainer" data-guide-test-data="null" data-tmproot="e25e3031-e240-4b30-a284-133f80368d3d">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-main-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one main landmark

Ensures the document has at most one main landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<main class="container responsivegrid aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-main?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<main class="container responsivegrid aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Equity

**URL:** https://www.ebrd.com/home/what-we-do/products-and-services/equity.html  
**Issues:** 11 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-a2774af758" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-a2774af758-item-25254e9b3d-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-a2774af758-item-25254e9b3d-tabpanel" aria-posinset="1" aria-setsize="8" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [MODERATE] Heading levels should only increase by one

Ensures the order of headings is semantically correct

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<h4>Energy</h4>
```
```html
<h4>Project finance</h4>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/heading-order?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 1

```html
<img src="/content/dam/ebrd_dxp/assets/images/stock-and-abstract/digital/abstract-graphs-equity-1440x800.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---


### Trade Facilitation Programme | We invest in changing lives

**URL:** https://www.ebrd.com/home/work-with-us/trade-facilitation-programme.html  
**Issues:** 10 | **Passed:** 40



#### [SERIOUS] ARIA dialog and alertdialog nodes should have an accessible name

Ensures every ARIA dialog and alertdialog node has an accessible name

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<div class="cookie-consent" id="cookie-banner" data-cookie-lifespan="30" role="dialog" aria-modal="true" tabindex="0" style="display: flex;">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-dialog-name?application=axeAPI)

---

#### [CRITICAL] Certain ARIA roles must contain particular children

Ensures elements with an ARIA role that require child roles contain them

**WCAG:** wcag2a, wcag131  
**POUR:** operable  
**Elements affected:** 1

```html
<nav id="customtab-4235b87ce6" class="cmp-tabs tabs-toggle fadeIn" role="tablist" aria-label="tab navigation" data-placeholder-text="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-required-children?application=axeAPI)

---

#### [CRITICAL] ARIA attributes must conform to valid values

Ensures all ARIA attributes have valid values

**WCAG:** wcag2a, wcag412  
**POUR:** operable  
**Elements affected:** 2

```html
<li role="tab" id="customtab-4235b87ce6-item-8ca99c425c-tab" class="tabs-toggle__tab cmp-tabs__tab--active" aria-controls="customtab-4235b87ce6-item-8ca99c425c-tabpanel" aria-posinset="1" aria-setsize="9" aria-selected="true" tabindex="0" data-cmp-hook-tabs="tab">Overview</li>
```
```html
<a href="#" aria-label="Customise choices" title="Customise choices" id="customizeCookieSettings" class="btn-with-border btn--open-modal-cookie" aria-controls="modal" tabindex="0">Customise choices</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/aria-valid-attr-value?application=axeAPI)

---

#### [CRITICAL] Images must have alternate text

Ensures <img> elements have alternate text or a role of none or presentation

**WCAG:** wcag2a, wcag111  
**POUR:** operable  
**Elements affected:** 2

```html
<img src="/content/dam/ebrd_dxp/general-and-stock/GettyImages-1893699235.jpg" class="parallax-bg" loading="lazy" style="width: 100%; height: 160%; object-fit: cover; position: absolute; top: -20%; left: 0px; backface-visibility: hidden; will-change: transform;">
```
```html
<img class="feature-50-50-block__image" src="/content/dam/ebrd_dxp/general-and-stock/abstract-laptop-typing-1282x682.jpg">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/image-alt?application=axeAPI)

---

#### [MODERATE] Banner landmark should not be contained in another landmark

Ensures the banner landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="app-nav" id="app-nav" data-idp-status="false">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-banner-is-top-level?application=axeAPI)

---

#### [MODERATE] Contentinfo landmark should not be contained in another landmark

Ensures the contentinfo landmark is at top level

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer id="ebrd-footer" class="footer">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-contentinfo-is-top-level?application=axeAPI)

---

#### [MODERATE] Document should not have more than one banner landmark

Ensures the document has at most one banner landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-banner?application=axeAPI)

---

#### [MODERATE] Document should not have more than one contentinfo landmark

Ensures the document has at most one contentinfo landmark

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 1

```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-no-duplicate-contentinfo?application=axeAPI)

---

#### [MODERATE] Ensures landmarks are unique

Landmarks should have a unique role or role/label/title (i.e. accessible name) combination

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<header class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```
```html
<footer class="experiencefragment aem-GridColumn aem-GridColumn--default--12">
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/landmark-unique?application=axeAPI)

---

#### [SERIOUS] Elements should not have tabindex greater than zero

Ensures tabindex attribute values are not greater than 0

**WCAG:** best-practice  
**POUR:** robust  
**Elements affected:** 2

```html
<a tabindex="1" href="#" class="sr-only sr-only-focusable skip-content" title="Skip to Content" aria-label="Skip to Content">Skip to Content</a>
```
```html
<a tabindex="1" href="#ebrd-footer" class="sr-only sr-only-focusable skip-content" title="Skip to Footer" aria-label="Skip to Footer">Skip to Footer</a>
```

[Learn more](https://dequeuniversity.com/rules/axe/4.9/tabindex?application=axeAPI)

---



---

*Generated by Accessibility Intelligence — ZenseAI.QI*
