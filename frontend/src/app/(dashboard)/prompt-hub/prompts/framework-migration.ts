import { Prompt } from "./types";

export const FRAMEWORK_MIGRATION_PROMPTS: Prompt[] = [
  {
    id: "fm-selenium-to-playwright",
    title: "Selenium to Playwright Migration Guide",
    description: "Generate a comprehensive migration guide from Selenium to Playwright with concept mappings, locator conversions, page object examples, and a migration checklist.",
    category: "framework-migration",
    tags: ["selenium", "playwright", "migration", "automation", "guide"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini 2.5, Claude 3.5+",
    variables: [
      { key: "SOURCE_LANG", label: "Source Language", type: "select", options: ["Java", "Python", "C#", "JavaScript", "Ruby"], default: "Java" },
      { key: "TARGET_LANG", label: "Target Language", type: "select", options: ["TypeScript", "JavaScript", "Python", "C# (.NET)", "Java"], default: "TypeScript" },
      { key: "PATTERN", label: "Test Pattern", type: "select", options: ["Page Object Model", "Screenplay Pattern", "Flat/Linear Scripts", "BDD (Cucumber/SpecFlow)"], default: "Page Object Model" },
    ],
    template: `You are an expert test automation engineer migrating from Selenium ({{SOURCE_LANG}}) to Playwright ({{TARGET_LANG}}).

The existing codebase uses the {{PATTERN}} design pattern.

Provide a complete migration guide:

## 1. Concept Mapping Table
| Selenium ({{SOURCE_LANG}}) | Playwright ({{TARGET_LANG}}) | Notes |
|---|---|---|

## 2. Setup & Configuration
- Project structure for Playwright {{TARGET_LANG}}
- Dependencies / package.json or equivalent
- Playwright config file with best practices

## 3. Common Conversions

### Element Locators
Show Selenium → Playwright equivalents for:
- ID, CSS, XPath, Text, Class locators
- Dynamic waits → Playwright auto-wait
- Explicit waits → Playwright assertions

### Page Object Model Migration
- Before (Selenium {{SOURCE_LANG}}) → After (Playwright {{TARGET_LANG}})
- Full working example of a login page object

### Assertions
- Selenium assertions → Playwright expect() API

### Browser & Context Management
- WebDriver → Browser/Context/Page
- Parallel execution setup

## 4. Advanced Patterns
- API mocking/interception
- Visual testing integration
- Trace viewer usage
- Auto-retries and test isolation

## 5. Migration Checklist
- [ ] Step-by-step migration tasks
- [ ] Risk areas to watch
- [ ] Validation criteria

Provide COMPLETE, RUNNABLE code examples for each section.`,
  },
  {
    id: "fm-selenium-to-playwright-execution",
    title: "Selenium → Playwright Migration Execution",
    description: "Execute an end-to-end migration of an existing Selenium framework to Playwright. Analyzes source framework, maps every component, executes migration with locator/URL/config preservation, and produces a migration report with accuracy metrics.",
    category: "framework-migration",
    tags: ["selenium", "playwright", "migration", "execution", "bdd", "pom", "report"],
    difficulty: "advanced",
    modelHint: "Claude Opus 4.6, GPT-4, Gemini 2.5 Pro",
    variables: [
      { key: "MIGRATION_PATH", label: "Migration Path", type: "select", options: ["Playwright-BDD TypeScript (preserve .feature files)", "Playwright-POM TypeScript (convert to test() blocks)"], default: "Playwright-BDD TypeScript (preserve .feature files)" },
      { key: "SOURCE_PATH", label: "Source Framework Path", type: "text", default: "" },
      { key: "OUTPUT_PATH", label: "Migrated Output Path", type: "text", default: "" },
      { key: "LOCATOR_STRATEGY", label: "Locator Strategy", type: "select", options: ["preserve (keep XPath as XPath, CSS as CSS)", "modernize (convert to getByRole, getByTestId)"], default: "preserve (keep XPath as XPath, CSS as CSS)" },
    ],
    template: `You are an expert test automation migration engineer. Perform an end-to-end framework migration.

## Migration Configuration
- **Migration Path:** {{MIGRATION_PATH}}
- **Source Framework:** {{SOURCE_PATH}}
- **Output Path:** {{OUTPUT_PATH}}
- **Locator Strategy:** {{LOCATOR_STRATEGY}}

## Instructions

Execute a 10-phase migration following this workflow:

### Phase 1: Framework Detection
Scan the source path and auto-detect: project type, language, automation tool, test runner, BDD framework, design pattern, reporting, CI/CD. Create a full component inventory (page classes, step definitions, feature files, utilities, configs, hooks, runners, test data).

### Phase 2: Feasibility Analysis
Score migration feasibility (0-100%). Classify every component as: Fully Migratable, Partially Migratable, or Not Migratable.

### Phase 3: Incompatibility Report
List every source library/tool not supported in the target stack with alternatives.

### Phase 4: Migration Options
Present Standard Migration (idiomatic target structure) vs Custom Migration (retain source structure).

### Phase 5: Component Mapping
Generate three tables from the ACTUAL source files detected (not hardcoded examples):
- **Table A:** Source → Target path mapping with category and action (Migrate/Copy/Merge/Eliminate/New)
- **Table B:** Transformation type, method/locator counts, migration status per file
- **Table C:** Notes and risks for files needing attention

**Every file with Action = Eliminate MUST include a detailed reason.**

### Phase 6: User Validation
STOP and present the mapping for review before proceeding. Wait for approval.

### Phase 7: Migration Execution

**Critical rules:**
- **Locator Strategy = preserve:** Locator types MUST stay the same (XPath→XPath, CSS→CSS). Flag any conversion as CRITICAL MISMATCH.
- **Locator Strategy = modernize:** Convert to Playwright-idiomatic locators (getByRole, getByTestId) where possible. Tag as [MODERNIZED].
- **URLs & configs:** Preserve ALL values exactly — only change syntax/format.
- **Zero-omission:** Every method, class, and component must be accounted for. Flag anything that cannot be migrated.
- **Feature files (BDD path):** Copy byte-for-byte as-is with ZERO modifications.
- **Feature files (POM path):** Convert each scenario to test() blocks, each Feature to test.describe().

**Execution order:** Build config → Project config → Env config → Test data → Models → Utilities → Base pages → Page Objects → Step definitions → Feature files → Hooks → Runners → Reporting → CI/CD.

### Phase 8: Migration Report
Tag every component with: [FULLY MIGRATED], [PARTIALLY MIGRATED], [SKIPPED], [ELIMINATED], or [CRITICAL MISMATCH].

Generate:
- Component-level details (class, method, locator granularity)
- Unmigrated components report
- Critical mismatch flags
- Migration accuracy metrics (files, methods, locators, URLs, configs)

### Phase 9: Best Practices
Identify anti-patterns in source, suggest target framework improvements.

### Phase 10: Summary Dashboard
Produce a migration accuracy score with full breakdown.

## Output
1. **Migrated framework** at the output path — ready to run
2. **Migration report** (Markdown) with all 10 phases
3. **Stakeholder HTML report** — self-contained, professional layout`,
  },
  {
    id: "fm-cypress-to-playwright",
    title: "Cypress to Playwright Migration",
    description: "Migrate Cypress test suites to Playwright with equivalent patterns and assertions.",
    category: "framework-migration",
    tags: ["cypress", "playwright", "migration"],
    difficulty: "intermediate",
    variables: [
      { key: "TARGET_LANG", label: "Target Language", type: "select", options: ["TypeScript", "JavaScript"], default: "TypeScript" },
      { key: "HAS_COMPONENT_TESTS", label: "Has Component Tests?", type: "select", options: ["Yes", "No"], default: "No" },
    ],
    template: `You are migrating a Cypress test suite to Playwright ({{TARGET_LANG}}).
{{HAS_COMPONENT_TESTS}} — the project includes component tests.

Provide a comprehensive migration guide:

## 1. Key Differences
| Concept | Cypress | Playwright |
|---|---|---|

## 2. Command Mapping
Convert common Cypress commands:
- cy.visit() → page.goto()
- cy.get() → page.locator()
- cy.intercept() → page.route()
- cy.fixture() → test data loading
- Custom commands → helper functions/fixtures

## 3. Configuration
- cypress.config.js → playwright.config.ts
- Environment variables
- Base URL, timeouts, retries

## 4. Test Structure
- describe/it → test.describe/test
- before/beforeEach → fixtures and hooks
- Cypress plugins → Playwright fixtures

## 5. Full Example
Convert a realistic e-commerce checkout test from Cypress to Playwright.

## 6. Migration Steps & Timeline
Provide a phased approach for a team to execute.`,
  },
  {
    id: "fm-testng-to-playwright",
    title: "TestNG/JUnit to Playwright Java",
    description: "Migrate Java TestNG or JUnit Selenium tests to Playwright for Java.",
    category: "framework-migration",
    tags: ["java", "testng", "junit", "playwright"],
    difficulty: "advanced",
    variables: [
      { key: "SOURCE_FRAMEWORK", label: "Source Framework", type: "select", options: ["TestNG", "JUnit 5", "JUnit 4"], default: "TestNG" },
      { key: "BUILD_TOOL", label: "Build Tool", type: "select", options: ["Maven", "Gradle"], default: "Maven" },
    ],
    template: `You are migrating a {{SOURCE_FRAMEWORK}} + Selenium Java project (using {{BUILD_TOOL}}) to Playwright for Java.

Provide:

## 1. Project Setup
- {{BUILD_TOOL}} dependencies (pom.xml or build.gradle)
- Project structure
- Playwright Java configuration

## 2. Annotation Mapping
| {{SOURCE_FRAMEWORK}} | Playwright Java Equivalent |
|---|---|

## 3. Page Object Conversion
Full before/after example with factory pattern

## 4. Data-Driven Testing
Convert {{SOURCE_FRAMEWORK}} @DataProvider → Playwright parameterized tests

## 5. Parallel Execution
{{SOURCE_FRAMEWORK}} parallel config → Playwright parallel mode

## 6. Reporting
Existing reports → Playwright trace + custom reporters

## 7. CI Integration
Update CI pipeline for Playwright Java

Provide complete, compilable code examples.`,
  },
  {
    id: "fm-selenium-python-to-playwright",
    title: "Selenium Python → Playwright Python",
    description: "Migrate Selenium Python (pytest) tests to Playwright for Python with pytest-playwright.",
    category: "framework-migration",
    tags: ["selenium", "python", "playwright", "pytest"],
    difficulty: "intermediate",
    variables: [
      { key: "TEST_RUNNER", label: "Test Runner", type: "select", options: ["pytest", "unittest", "Robot Framework"], default: "pytest" },
      { key: "PATTERN", label: "Current Pattern", type: "select", options: ["Page Object Model", "Simple/Linear Scripts", "Keyword-Driven", "BDD (Behave)"], default: "Page Object Model" },
    ],
    template: `Migrate Selenium Python tests (using {{TEST_RUNNER}}) with {{PATTERN}} pattern to Playwright for Python.

## 1. Dependency Changes
- Old: selenium, webdriver-manager, etc.
- New: playwright, pytest-playwright
- pyproject.toml / requirements.txt changes

## 2. Setup Changes
- WebDriver initialization → Playwright fixtures
- conftest.py updates
- Browser/context/page lifecycle

## 3. Locator Migration
| Selenium Python | Playwright Python |
|---|---|
| find_element(By.ID, "x") | page.locator("#x") |
| find_element(By.XPATH, "//...") | page.locator("xpath=//...") |
| find_element(By.CSS_SELECTOR, ".x") | page.locator(".x") |
| WebDriverWait(...).until(EC...) | (auto-wait) |

## 4. Page Object Conversion
Full before/after with {{PATTERN}}:
- Properties → locators
- Methods → actions with auto-wait
- Assertions using expect()

## 5. Common Patterns
- Dropdowns, file uploads, alerts
- iframes, new windows/tabs
- Network interception
- Screenshot/trace on failure

## 6. {{TEST_RUNNER}} Integration
- Fixtures and markers
- Parallel execution
- Reporting (HTML, Allure)

Provide complete working examples.`,
  },
  {
    id: "fm-selenium-csharp-to-playwright",
    title: "Selenium C# → Playwright C#",
    description: "Migrate Selenium C# (.NET) tests with NUnit/xUnit to Playwright for .NET.",
    category: "framework-migration",
    tags: ["selenium", "csharp", "dotnet", "playwright", "nunit"],
    difficulty: "intermediate",
    variables: [
      { key: "TEST_FRAMEWORK", label: "Test Framework", type: "select", options: ["NUnit", "xUnit", "MSTest"], default: "NUnit" },
      { key: "PATTERN", label: "Pattern", type: "select", options: ["Page Object Model", "SpecFlow (BDD)", "Simple Tests"], default: "Page Object Model" },
    ],
    template: `Migrate Selenium C# tests using {{TEST_FRAMEWORK}} with {{PATTERN}} to Playwright for .NET.

## 1. Project Changes
- NuGet packages to remove/add
- .csproj configuration
- Playwright CLI setup (install browsers)

## 2. Base Class Migration
- IWebDriver → IPage, IBrowser, IBrowserContext
- Setup/Teardown → Playwright {{TEST_FRAMEWORK}} base
- Configuration (appsettings.json, runsettings)

## 3. Locator & Action Mapping
| Selenium C# | Playwright .NET |
|---|---|
| driver.FindElement(By.Id("x")) | page.Locator("#x") |
| element.Click() | await locator.ClickAsync() |
| SelectElement | page.SelectOptionAsync() |
| Actions builder | locator.HoverAsync() / DragToAsync() |
| WebDriverWait | (auto-wait built in) |

## 4. Page Object Model
Complete before/after conversion:
- Properties, methods, constructor
- Async patterns in C#

## 5. SpecFlow Integration (if {{PATTERN}} is BDD)
- Step definitions with Playwright
- Hooks and context injection
- Scenario context sharing

## 6. Parallel Execution
- {{TEST_FRAMEWORK}} parallel config
- Browser context isolation
- Thread safety

Provide complete, compilable C# examples.`,
  },
  {
    id: "fm-testcafe-to-playwright",
    title: "TestCafe → Playwright Migration",
    description: "Migrate TestCafe test suites to Playwright TypeScript/JavaScript.",
    category: "framework-migration",
    tags: ["testcafe", "playwright", "migration"],
    difficulty: "intermediate",
    variables: [
      { key: "TARGET_LANG", label: "Target Language", type: "select", options: ["TypeScript", "JavaScript"], default: "TypeScript" },
    ],
    template: `Migrate a TestCafe test suite to Playwright ({{TARGET_LANG}}).

## 1. Concept Mapping
| TestCafe | Playwright |
|---|---|
| fixture / test | test.describe / test |
| Selector() | page.locator() |
| t.click() | await locator.click() |
| t.typeText() | await locator.fill() |
| t.expect().ok() | await expect(locator).toBeVisible() |
| ClientFunction | page.evaluate() |
| RequestMock | page.route() |
| Role | storageState |
| .page\`url\` | await page.goto(url) |

## 2. Configuration
- .testcaferc.json → playwright.config.ts
- Browser configuration
- Concurrent test execution

## 3. Selector Migration
- TestCafe Selector chains → Playwright locator chains
- filterVisible, nth, withText → Playwright equivalents
- Custom selectors → custom locator helpers

## 4. Authentication
- TestCafe Roles → Playwright storageState / global setup

## 5. Assertions
- Full mapping of t.expect() API → Playwright expect() API

## 6. Complete Example
Convert a realistic multi-page user flow from TestCafe to Playwright.

## 7. CI Changes
- TestCafe CLI → Playwright CLI flags
- Docker image changes
- Reporter migration`,
  },
  {
    id: "fm-appium-to-playwright",
    title: "Appium → Playwright Mobile Testing",
    description: "Migrate mobile web tests from Appium to Playwright's device emulation and mobile testing capabilities.",
    category: "framework-migration",
    tags: ["appium", "playwright", "mobile", "emulation"],
    difficulty: "advanced",
    variables: [
      { key: "SOURCE_LANG", label: "Source Language", type: "select", options: ["Java", "Python", "JavaScript"], default: "Java" },
      { key: "MOBILE_TYPE", label: "Test Type", type: "select", options: ["Mobile Web (browser testing)", "Responsive Design Testing", "PWA Testing"], default: "Mobile Web (browser testing)" },
    ],
    template: `Migrate {{MOBILE_TYPE}} tests from Appium ({{SOURCE_LANG}}) to Playwright TypeScript.

**Note:** Playwright handles mobile WEB testing via device emulation. For native app testing, Appium is still needed.

## 1. What Can Migrate (and what can't)
- ✅ Mobile web browser tests → Playwright device emulation
- ✅ Responsive layout verification → Playwright viewports
- ✅ Touch gestures (tap, swipe) → Playwright touch actions
- ✅ PWA testing → Playwright service worker support
- ⚠️ Native app elements → Stay with Appium

## 2. Device Configuration
- Playwright device descriptors (iPhone, Pixel, iPad)
- Custom device profiles
- Geolocation, permissions, locale

## 3. Gesture Migration
| Appium | Playwright |
|---|---|
| TouchAction.tap() | page.tap() / locator.tap() |
| swipe | page.mouse.move() + wheel |
| pinch/zoom | (page.evaluate with touch events) |
| long press | locator.click({delay}) |

## 4. Mobile-Specific Testing
- Viewport and orientation changes
- Network throttling (3G, offline)
- Touch vs mouse behavior differences
- Mobile-specific selectors

## 5. Configuration
Complete playwright.config.ts with mobile projects

## 6. Example Migration
Full Appium {{SOURCE_LANG}} test → Playwright TypeScript equivalent`,
  },
];
