import { test as base, Page, BrowserContext } from '@playwright/test';
import { info, debug } from '../../src/config/logger';
import { getEnvConfig } from '../../src/config/envConfig';

type CookieAcceptanceFixture = {
  pageWithCookies: Page;
};

/**
 * Extract the root domain from a URL for cookie scoping.
 * e.g. "https://www.michaelkors.global/in/en/..." → ".michaelkors.global"
 */
function extractCookieDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    // Strip "www." prefix and prepend dot for domain-wide cookie
    const base = hostname.replace(/^www\./, '');
    return `.${base}`;
  } catch {
    return '.localhost';
  }
}

/**
 * Fixture that pre-accepts cookies AND suppresses country/region selection popups
 * before page navigation. Blocks consent scripts and injects acceptance tokens.
 */
export const test = base.extend<CookieAcceptanceFixture>({
  pageWithCookies: async ({ page, context }, use) => {
    const targetUrl = getEnvConfig().baseUrl;
    const cookieDomain = extractCookieDomain(targetUrl);
    info(`🍪 Cookie fixture: domain=${cookieDomain} for ${targetUrl}`);
    // Block OneTrust and other cookie consent scripts before they load
    await context.route(
      /cdn\.cookielaw\.org|onetrust\.com|optanon|cookielaw/i,
      (route) => {
        info(`🚫 Blocked OneTrust script: ${route.request().url()}`);
        route.abort('blockedbyclient');
      }
    );

    // Also block common cookie consent vendors
    await context.route(
      /cookieconsent|cookie-consent|cookie-banner|consent-manager|cookiepro/i,
      (route) => {
        const url = route.request().url();
        if (route.request().resourceType() === 'script') {
          info(`🚫 Blocked cookie consent script: ${url}`);
          route.abort('blockedbyclient');
        } else {
          route.continue();
        }
      }
    );

    // Pre-add cookies to context before any navigation
    await context.addCookies([
      // OneTrust consent cookies
      {
        name: 'OptanonConsent',
        value: 'isGeoEnabled=1&datestamp=' + new Date().toISOString() + '&version=202501&browserGeoHash=&consentId=&interactionCount=1&groups=C0001:1%7CC0002:1%7CC0003:1%7CC0004:1&legIotry=',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'OptanonAlertBoxClosed',
        value: new Date().toISOString(),
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      // Generic cookie consent cookies (for other vendors)
      {
        name: 'cookieconsent',
        value: 'necessary%7Cfunctional%7Canalytical%7Cmarketing',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      // Country / region selection suppression — prevents the geo-redirect popup
      {
        name: 'countryCode',
        value: 'IN',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'selectedLocale',
        value: 'in/en',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'MK_COUNTRY_SELECTED',
        value: 'true',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      // Generic geo/region cookies used by many e-commerce sites
      {
        name: 'geo_country',
        value: 'IN',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'country_selected',
        value: 'true',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'region_selected',
        value: 'true',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'locale',
        value: 'en_IN',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'shipping_country',
        value: 'IN',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
      {
        name: 'store_selector_dismissed',
        value: 'true',
        domain: cookieDomain,
        path: '/',
        sameSite: 'Lax',
        secure: true,
        httpOnly: false,
      },
    ]);

    info(`🍪 Cookie fixture: Scripts blocked + cookies pre-accepted (domain: ${cookieDomain})`);

    // Inject script on every page as defensive backup (in case some HTML-embedded banners exist)
    await context.addInitScript(() => {
      // Mark as accepted in localStorage
      localStorage.setItem('OptanonConsent', 'isGeoEnabled=1');
      localStorage.setItem('OptanonAlertBoxClosed', 'true');
      localStorage.setItem('cookieconsent', 'necessary|functional|analytical|marketing');
      // Country/region selection — suppress geo-redirect popup via localStorage flags
      localStorage.setItem('countrySelected', 'true');
      localStorage.setItem('MK_COUNTRY_SELECTED', 'true');
      localStorage.setItem('selectedLocale', 'in/en');
      localStorage.setItem('countryCode', 'IN');
      localStorage.setItem('geo_country', 'IN');
      localStorage.setItem('region_selected', 'true');
      localStorage.setItem('country_selected', 'true');
      localStorage.setItem('store_selector_dismissed', 'true');
      localStorage.setItem('locale', 'en_IN');
      localStorage.setItem('shipping_country', 'IN');

      // Also set in sessionStorage (some sites use this)
      sessionStorage.setItem('countrySelected', 'true');
      sessionStorage.setItem('region_selected', 'true');
      sessionStorage.setItem('geo_popup_dismissed', 'true');
      sessionStorage.setItem('store_selector_dismissed', 'true');

      // Hide any banner, country/region popup, or side-panel HTML that might exist inline
      const hideOverlays = () => {
        const cookieSelectors = [
          '#onetrust-banner-sdk',
          '#onetrust-consent-sdk',
          '.onetrust-pcm-container',
          '.cookie-banner',
          '.cookie-consent',
          '[data-testid="cookie-banner"]',
          '.cookie-notice',
          '.consent-banner',
        ];
        const countrySelectors = [
          '[class*="countrySelector"]',
          '[class*="CountrySelector"]',
          '[class*="country-selector"]',
          '[class*="country-modal"]',
          '[class*="countryModal"]',
          '[class*="CountryModal"]',
          '[class*="region-selector"]',
          '[class*="region-modal"]',
          '[class*="regionModal"]',
          '[class*="geo-redirect"]',
          '[class*="geoRedirect"]',
          '[class*="locale-selector"]',
          '[class*="localeSwitcher"]',
          '[class*="localeSelector"]',
          '[class*="ship-to-modal"]',
          '[class*="shipTo"]',
          '[data-testid="country-modal"]',
          '[data-testid="region-modal"]',
          '[data-testid="locale-modal"]',
          '[data-testid="geo-modal"]',
          '.modal--country',
          '.modal--region',
        ];
        [...cookieSelectors, ...countrySelectors].forEach((sel) => {
          document.querySelectorAll(sel).forEach((el) => {
            (el as HTMLElement).style.display = 'none';
            (el as HTMLElement).style.visibility = 'hidden';
          });
        });

        // Also check visible dialogs/panels for country/region text content
        const overlays = document.querySelectorAll(
          '[role="dialog"], .modal, [class*="overlay"], [class*="popup"], [class*="Modal"], ' +
          '[class*="drawer"], [class*="panel"], [class*="sidebar"], [class*="slide"]'
        );
        overlays.forEach((el) => {
          const htmlEl = el as HTMLElement;
          const style = window.getComputedStyle(htmlEl);
          if (style.display === 'none' || style.visibility === 'hidden') return;
          const text = (htmlEl.innerText || '').toLowerCase();
          if (
            text.includes('select your country') || text.includes('select your region') ||
            text.includes('choose your country') || text.includes('choose your region') ||
            text.includes('ship to') || text.includes('deliver to') ||
            text.includes('shopping from') || text.includes('where are you') ||
            text.includes('we noticed you')
          ) {
            htmlEl.style.display = 'none';
            htmlEl.style.visibility = 'hidden';
            // Remove body scroll lock
            document.body.style.overflow = '';
            document.documentElement.style.overflow = '';
          }
        });

        // Remove backdrop/overlay that might be blocking interaction
        document.querySelectorAll('.modal-backdrop, [class*="backdrop"], [class*="Backdrop"]').forEach(el => {
          const htmlEl = el as HTMLElement;
          if (window.getComputedStyle(htmlEl).display !== 'none') {
            htmlEl.style.display = 'none';
          }
        });
      };

      // Run on load and periodically for the first 10 seconds
      hideOverlays();
      window.addEventListener('load', hideOverlays);
      window.addEventListener('DOMContentLoaded', hideOverlays);
      const interval = setInterval(hideOverlays, 500);
      setTimeout(() => clearInterval(interval), 10000);
    });

    debug('✓ Cookie acceptance fixture initialized with script blocking');

    // Use the page in tests
    await use(page);

    // Cleanup (implicit)
    info('Cookie acceptance fixture cleanup');
  },
});

export { expect } from '@playwright/test';
