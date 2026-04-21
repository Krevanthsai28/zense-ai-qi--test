# Playwright + TypeScript UI Automation Framework

Production-ready Playwright framework with custom fixtures, reusable browser actions, Allure + Playwright reporting, and structured logging.

| Component | Technology |
|-----------|-----------|
| Browser Automation | Playwright 1.42+ |
| Language | TypeScript 5.4 |
| Reporting | Allure Reporter + Playwright HTML |
| Logging | Winston (console + file) |
| Config | dotenv (.env) |
| Design Pattern | Page Object Model + Fixtures |

---

## Project Structure

```
playwright-framework/
├── playwright.config.ts               ← Playwright config (browsers, timeouts, reporters)
├── package.json                       ← Dependencies & npm scripts
├── tsconfig.json                      ← TypeScript config with path aliases
├── .env                               ← Environment variables (URL, credentials, etc.)
├── .gitignore
├── global-setup.ts                    ← Runs once before all tests (auth, seeding)
├── global-teardown.ts                 ← Runs once after all tests (cleanup)
│
├── src/
│   ├── config/
│   │   └── env.config.ts              ← Centralised config reader
│   ├── fixtures/
│   │   └── test.fixture.ts            ← Custom fixtures (actions, page objects, secondPage)
│   ├── helpers/
│   │   ├── browser-actions.ts         ← 60+ reusable browser action methods
│   │   └── index.ts
│   ├── pages/
│   │   ├── base.page.ts               ← Abstract base page
│   │   ├── login.page.ts              ← Login Page Object
│   │   ├── dashboard.page.ts          ← Dashboard Page Object
│   │   └── index.ts                   ← Barrel export
│   └── utils/
│       ├── logger.ts                  ← Winston logger (console + file + errors-only)
│       ├── allure-helper.ts           ← Allure metadata helpers (epic, feature, step)
│       └── index.ts
│
├── tests/
│   ├── login/
│   │   ├── login.spec.ts              ← Login smoke & regression tests
│   │   └── login-data-driven.spec.ts  ← Data-driven login tests
│   └── demo/
│       └── browser-actions.spec.ts    ← Demo tests for framework utilities
│
└── test-data/
    └── login.data.ts                  ← Parameterised test data
```

---

## Quick Start

### 1. Install

```bash
cd playwright-framework
npm install
npx playwright install
```

### 2. Run Tests

```bash
# All tests (default: chromium)
npx playwright test

# Headed mode (see the browser)
npx playwright test --headed

# Specific browser
npx playwright test --project=firefox

# Tag-based runs
npx playwright test --grep @smoke
npx playwright test --grep @regression

# UI mode (interactive)
npx playwright test --ui

# Debug mode
npx playwright test --debug

# Parallel with 4 workers
npx playwright test --workers=4
```

Or use the npm scripts:
```bash
npm test                  # all tests
npm run test:headed       # headed
npm run test:chrome       # chromium only
npm run test:smoke        # @smoke tag
npm run test:regression   # @regression tag
```

### 3. View Reports

**Playwright HTML Report:**
```bash
npm run report:playwright
```

**Allure Report:**
```bash
npm run report:allure
```
This generates + opens the Allure report in your browser.

---

## Configuration (`.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `BASE_URL` | `https://www.example.com` | Application URL |
| `BROWSER` | `chromium` | `chromium` / `firefox` / `webkit` |
| `HEADLESS` | `true` | Run headless |
| `DEFAULT_TIMEOUT` | `30000` | Action timeout (ms) |
| `NAVIGATION_TIMEOUT` | `30000` | Navigation timeout (ms) |
| `EXPECT_TIMEOUT` | `10000` | Assertion timeout (ms) |
| `VIEWPORT_WIDTH` | `1920` | Browser width |
| `VIEWPORT_HEIGHT` | `1080` | Browser height |
| `RETRIES` | `1` | Test retry count |
| `WORKERS` | `4` | Parallel workers |
| `APP_USERNAME` | `testuser` | App credentials |
| `APP_PASSWORD` | `testpass` | App credentials |
| `SCREENSHOT_ON_FAILURE` | `true` | Auto-screenshot on fail |
| `VIDEO_ON_FAILURE` | `retain-on-failure` | Video recording |
| `TRACE_ON_FAILURE` | `retain-on-failure` | Trace recording |

**CI/CD:** Override via environment variables:
```bash
BASE_URL=https://staging.myapp.com npx playwright test
```

---

## Custom Fixtures

Tests import `test` and `expect` from the custom fixture file:

```ts
import { test, expect } from "../../src/fixtures/test.fixture";

test("example", async ({ actions, loginPage, dashboardPage }) => {
  // `actions`       → BrowserActions helper (click, fill, scroll, etc.)
  // `loginPage`     → LoginPage POM instance
  // `dashboardPage` → DashboardPage POM instance
});
```

| Fixture | Type | Description |
|---------|------|-------------|
| `actions` | `BrowserActions` | All reusable browser interactions |
| `loginPage` | `LoginPage` | Login page POM |
| `dashboardPage` | `DashboardPage` | Dashboard page POM |
| `secondPage` | `Page` | Second tab for multi-window tests |

---

## BrowserActions — Full Method List

### Click
`click`, `doubleClick`, `rightClick`, `forceClick`, `clickAndWaitForNavigation`

### Input
`fill`, `type`, `clear`, `clearAndFill`, `pressKey`, `pressEnter`, `pressTab`, `pressEscape`, `uploadFile`

### Element State
`getText`, `getInnerText`, `getInputValue`, `getAttribute`, `isVisible`, `isEnabled`, `isChecked`, `isHidden`, `count`, `getAllTexts`

### Checkbox / Radio
`check`, `uncheck`, `setChecked`

### Dropdowns
`selectByLabel`, `selectByValue`, `selectByIndex`, `selectByText`, `getDropdownOptions`

### Navigation
`goto`, `goBack`, `goForward`, `reload`, `getCurrentUrl`, `getTitle`

### Dialogs
`acceptDialog`, `dismissDialog`

### Frames
`frameLocator`, `clickInFrame`, `fillInFrame`

### Windows / Tabs
`clickAndWaitForNewTab`, `closeCurrentPage`, `getAllPages`

### Scrolling
`scrollToElement`, `scrollToTop`, `scrollToBottom`, `scrollBy`

### Mouse
`hover`, `dragAndDrop`

### Waits
`waitForVisible`, `waitForHidden`, `waitForAttached`, `waitForDetached`, `waitForLoadState`, `waitForUrl`, `waitForResponse`, `waitForTimeout`

### Assertions
`expectVisible`, `expectHidden`, `expectText`, `expectValue`, `expectEnabled`, `expectDisabled`, `expectChecked`, `expectUrl`, `expectTitle`, `expectCount`, `expectContainsText`, `expectAttribute`

### Screenshots
`takeScreenshot`, `takeElementScreenshot`

### JavaScript
`evaluate`

---

## Adding a New Page Object

```ts
// src/pages/myfeature.page.ts
import { type Page, type Locator } from "@playwright/test";
import { BasePage } from "./base.page";
import { createLogger } from "../utils/logger";

const log = createLogger("MyFeaturePage");

export class MyFeaturePage extends BasePage {
  readonly someButton: Locator;

  constructor(page: Page) {
    super(page);
    this.someButton = page.locator("#myButton");
  }

  async isLoaded(): Promise<boolean> {
    return this.someButton.isVisible();
  }

  async clickButton(): Promise<void> {
    log.info("Click some button");
    await this.someButton.click();
  }
}
```

Then register it in [src/fixtures/test.fixture.ts](src/fixtures/test.fixture.ts):
```ts
myFeaturePage: async ({ page }, use) => {
  await use(new MyFeaturePage(page));
},
```

---

## Allure Report Metadata

```ts
import { AllureHelper } from "../../src/utils/allure-helper";

test("example", async ({ actions }) => {
  AllureHelper.epic("Shopping");
  AllureHelper.feature("Cart");
  AllureHelper.story("Add Item");
  AllureHelper.severity("critical");
  AllureHelper.owner("QA Team");
  AllureHelper.tag("E2E");

  await AllureHelper.step("Add item to cart", async () => {
    await actions.click("#addToCart");
  });
});
```

---

## Output Locations

| Artifact | Path |
|----------|------|
| Playwright HTML Report | `playwright-report/` |
| Allure Raw Results | `allure-results/` |
| Allure HTML Report | `allure-report/` |
| Screenshots | `test-results/screenshots/` |
| Videos | `test-results/` |
| Traces | `test-results/` |
| Logs | `logs/automation.log`, `logs/errors.log` |
