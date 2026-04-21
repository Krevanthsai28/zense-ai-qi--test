import { NextRequest, NextResponse } from 'next/server';

interface ExportRequest {
  framework: 'playwright' | 'selenium-python' | 'selenium-java' | 'cypress';
  testCaseIds: string[];
  testCases: TestCaseForExport[];
  options: {
    browsers?: string[];
    parallel?: boolean;
    workers?: number;
    retries?: number;
    timeout?: number;
    headless?: boolean;
    baseUrl?: string;
    suiteType?: 'smoke' | 'regression' | 'functional' | 'e2e';
    includeCI?: boolean;
    ciProvider?: 'github' | 'gitlab' | 'jenkins' | 'azure';
  };
}

interface TestCaseForExport {
  id: string;
  label: string;
  module?: string;
  steps?: string[];
  expectedResult?: string;
  priority?: 'high' | 'medium' | 'low';
}

interface ExportResult {
  files: {
    path: string;
    content: string;
    language: string;
  }[];
}

/**
 * Generate Playwright configuration and tests
 */
function generatePlaywrightExport(testCases: TestCaseForExport[], options: ExportRequest['options']): ExportResult {
  const files: ExportResult['files'] = [];
  
  // playwright.config.ts
  const config = `import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: ${options.parallel !== false},
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? ${options.retries || 2} : 0,
  workers: process.env.CI ? ${options.workers || 4} : undefined,
  reporter: [
    ['html'],
    ['list'],
    ${options.includeCI ? "['junit', { outputFile: 'results/junit.xml' }]," : ''}
  ],
  use: {
    baseURL: '${options.baseUrl || 'http://localhost:3000'}',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    headless: ${options.headless !== false},
  },
  projects: [
    ${(options.browsers || ['chromium']).map(b => {
      const deviceMap: Record<string, string> = {
        chromium: 'Desktop Chrome',
        firefox: 'Desktop Firefox',
        webkit: 'Desktop Safari',
      };
      return `{
      name: '${b}',
      use: { ...devices['${deviceMap[b] || 'Desktop Chrome'}'] },
    }`;
    }).join(',\n    ')}
  ],
  timeout: ${options.timeout || 30000},
});
`;
  files.push({ path: 'playwright.config.ts', content: config, language: 'typescript' });
  
  // Group test cases by module
  const moduleGroups = testCases.reduce((acc, tc) => {
    const module = tc.module || 'general';
    if (!acc[module]) acc[module] = [];
    acc[module].push(tc);
    return acc;
  }, {} as Record<string, TestCaseForExport[]>);
  
  // Generate test files per module
  Object.entries(moduleGroups).forEach(([module, cases]) => {
    const fileName = module.toLowerCase().replace(/[^a-z0-9]/g, '-');
    const testFile = `import { test, expect } from '@playwright/test';

test.describe('${module}', () => {
${cases.map(tc => `
  test('${tc.label.replace(/'/g, "\\'")}', async ({ page }) => {
${(tc.steps || ['Navigate to page', 'Perform action', 'Verify result']).map((step, i) => 
  `    // Step ${i + 1}: ${step}
    await page.goto('/');
    // TODO: Implement - ${step}`
).join('\n')}
    
    // Expected: ${tc.expectedResult || 'Test passes successfully'}
    await expect(page.locator('body')).toBeVisible();
  });
`).join('')}
});
`;
    files.push({ 
      path: `tests/${fileName}.spec.ts`, 
      content: testFile, 
      language: 'typescript' 
    });
  });
  
  return { files };
}

/**
 * Generate Selenium Python configuration and tests
 */
function generateSeleniumPythonExport(testCases: TestCaseForExport[], options: ExportRequest['options']): ExportResult {
  const files: ExportResult['files'] = [];
  
  // pytest.ini
  files.push({
    path: 'pytest.ini',
    content: `[pytest]
testpaths = tests
python_files = test_*.py
python_functions = test_*
addopts = -v --tb=short${options.parallel !== false ? ' -n auto' : ''}
markers =
    smoke: Smoke tests
    regression: Regression tests
    functional: Functional tests
`,
    language: 'ini',
  });
  
  // conftest.py
  const conftest = `import pytest
from selenium import webdriver
from selenium.webdriver.chrome.options import Options as ChromeOptions
from selenium.webdriver.firefox.options import Options as FirefoxOptions

@pytest.fixture(scope="function")
def driver(request):
    browser = request.config.getoption("--browser", default="chrome")
    headless = request.config.getoption("--headless", default=${options.headless !== false})
    
    if browser == "chrome":
        options = ChromeOptions()
        if headless:
            options.add_argument("--headless")
        options.add_argument("--no-sandbox")
        options.add_argument("--disable-dev-shm-usage")
        driver = webdriver.Chrome(options=options)
    elif browser == "firefox":
        options = FirefoxOptions()
        if headless:
            options.add_argument("--headless")
        driver = webdriver.Firefox(options=options)
    else:
        raise ValueError(f"Unsupported browser: {browser}")
    
    driver.implicitly_wait(10)
    driver.set_page_load_timeout(${options.timeout || 30000} / 1000)
    
    yield driver
    driver.quit()

def pytest_addoption(parser):
    parser.addoption("--browser", action="store", default="chrome")
    parser.addoption("--headless", action="store_true", default=False)
    parser.addoption("--base-url", action="store", default="${options.baseUrl || 'http://localhost:3000'}")
`;
  files.push({ path: 'conftest.py', content: conftest, language: 'python' });
  
  // requirements.txt
  files.push({
    path: 'requirements.txt',
    content: `selenium>=4.0.0
pytest>=7.0.0
${options.parallel !== false ? 'pytest-xdist>=3.0.0' : ''}
webdriver-manager>=4.0.0
`,
    language: 'text',
  });
  
  // Group and generate test files
  const moduleGroups = testCases.reduce((acc, tc) => {
    const module = tc.module || 'general';
    if (!acc[module]) acc[module] = [];
    acc[module].push(tc);
    return acc;
  }, {} as Record<string, TestCaseForExport[]>);
  
  Object.entries(moduleGroups).forEach(([module, cases]) => {
    const fileName = module.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const testFile = `import pytest
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

class Test${module.replace(/[^a-zA-Z0-9]/g, '')}:
    """Test class for ${module}"""
    
${cases.map(tc => {
  const funcName = tc.label.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 50);
  const marker = tc.priority === 'high' ? '@pytest.mark.smoke' : 
                 tc.priority === 'low' ? '@pytest.mark.regression' : '@pytest.mark.functional';
  return `    ${marker}
    def test_${funcName}(self, driver, request):
        """${tc.label}"""
        base_url = request.config.getoption("--base-url")
        
${(tc.steps || ['Navigate to page']).map((step, i) => 
  `        # Step ${i + 1}: ${step}
        # TODO: Implement - ${step}`
).join('\n')}
        
        # Expected: ${tc.expectedResult || 'Test passes'}
        assert True  # Replace with actual assertion
`;
}).join('\n')}
`;
    files.push({ path: `tests/test_${fileName}.py`, content: testFile, language: 'python' });
  });
  
  return { files };
}

/**
 * Generate Cypress configuration and tests
 */
function generateCypressExport(testCases: TestCaseForExport[], options: ExportRequest['options']): ExportResult {
  const files: ExportResult['files'] = [];
  
  // cypress.config.js
  const config = `const { defineConfig } = require('cypress');

module.exports = defineConfig({
  e2e: {
    baseUrl: '${options.baseUrl || 'http://localhost:3000'}',
    specPattern: 'cypress/e2e/**/*.cy.{js,jsx,ts,tsx}',
    supportFile: 'cypress/support/e2e.js',
    video: true,
    screenshotOnRunFailure: true,
    defaultCommandTimeout: ${options.timeout || 10000},
    viewportWidth: 1280,
    viewportHeight: 720,
    retries: {
      runMode: ${options.retries || 2},
      openMode: 0,
    },
  },
});
`;
  files.push({ path: 'cypress.config.js', content: config, language: 'javascript' });
  
  // Support file
  files.push({
    path: 'cypress/support/e2e.js',
    content: `// Cypress support file
import './commands';

Cypress.on('uncaught:exception', (err) => {
  console.error('Uncaught exception:', err.message);
  return false;
});
`,
    language: 'javascript',
  });
  
  files.push({
    path: 'cypress/support/commands.js',
    content: `// Custom Cypress commands
Cypress.Commands.add('login', (username, password) => {
  cy.visit('/login');
  cy.get('[data-cy=username]').type(username);
  cy.get('[data-cy=password]').type(password);
  cy.get('[data-cy=submit]').click();
});
`,
    language: 'javascript',
  });
  
  // Group and generate test files
  const moduleGroups = testCases.reduce((acc, tc) => {
    const module = tc.module || 'general';
    if (!acc[module]) acc[module] = [];
    acc[module].push(tc);
    return acc;
  }, {} as Record<string, TestCaseForExport[]>);
  
  Object.entries(moduleGroups).forEach(([module, cases]) => {
    const fileName = module.toLowerCase().replace(/[^a-z0-9]/g, '-');
    const testFile = `describe('${module}', () => {
  beforeEach(() => {
    cy.visit('/');
  });

${cases.map(tc => `
  it('${tc.label.replace(/'/g, "\\'")}', () => {
${(tc.steps || ['Visit page', 'Perform action', 'Verify result']).map((step, i) => 
  `    // Step ${i + 1}: ${step}
    // TODO: Implement - ${step}`
).join('\n')}
    
    // Expected: ${tc.expectedResult || 'Test passes successfully'}
    cy.get('body').should('be.visible');
  });
`).join('')}
});
`;
    files.push({ 
      path: `cypress/e2e/${fileName}.cy.js`, 
      content: testFile, 
      language: 'javascript' 
    });
  });
  
  return { files };
}

/**
 * Generate Selenium Java configuration and tests
 */
function generateSeleniumJavaExport(testCases: TestCaseForExport[], options: ExportRequest['options']): ExportResult {
  const files: ExportResult['files'] = [];
  
  // pom.xml
  const pom = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
    <modelVersion>4.0.0</modelVersion>
    <groupId>com.automation</groupId>
    <artifactId>selenium-tests</artifactId>
    <version>1.0-SNAPSHOT</version>
    <properties>
        <maven.compiler.source>17</maven.compiler.source>
        <maven.compiler.target>17</maven.compiler.target>
        <selenium.version>4.16.1</selenium.version>
        <testng.version>7.9.0</testng.version>
    </properties>
    <dependencies>
        <dependency>
            <groupId>org.seleniumhq.selenium</groupId>
            <artifactId>selenium-java</artifactId>
            <version>\${selenium.version}</version>
        </dependency>
        <dependency>
            <groupId>org.testng</groupId>
            <artifactId>testng</artifactId>
            <version>\${testng.version}</version>
        </dependency>
        <dependency>
            <groupId>io.github.bonigarcia</groupId>
            <artifactId>webdrivermanager</artifactId>
            <version>5.6.3</version>
        </dependency>
    </dependencies>
    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-surefire-plugin</artifactId>
                <version>3.2.3</version>
                <configuration>
                    <suiteXmlFiles>
                        <suiteXmlFile>testng.xml</suiteXmlFile>
                    </suiteXmlFiles>
                </configuration>
            </plugin>
        </plugins>
    </build>
</project>`;
  files.push({ path: 'pom.xml', content: pom, language: 'xml' });
  
  // testng.xml
  const moduleGroups = testCases.reduce((acc, tc) => {
    const module = tc.module || 'General';
    if (!acc[module]) acc[module] = [];
    acc[module].push(tc);
    return acc;
  }, {} as Record<string, TestCaseForExport[]>);
  
  const testngXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE suite SYSTEM "https://testng.org/testng-1.0.dtd">
<suite name="Automation Suite" parallel="${options.parallel !== false ? 'methods' : 'none'}" thread-count="${options.workers || 4}">
${Object.keys(moduleGroups).map(module => `    <test name="${module}">
        <classes>
            <class name="com.automation.tests.${module.replace(/[^a-zA-Z0-9]/g, '')}Test"/>
        </classes>
    </test>`).join('\n')}
</suite>`;
  files.push({ path: 'testng.xml', content: testngXml, language: 'xml' });
  
  // Base test class
  const baseTest = `package com.automation.base;

import io.github.bonigarcia.wdm.WebDriverManager;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.chrome.ChromeOptions;
import org.openqa.selenium.firefox.FirefoxDriver;
import org.openqa.selenium.firefox.FirefoxOptions;
import org.testng.annotations.*;

import java.time.Duration;

public class BaseTest {
    protected WebDriver driver;
    protected static final String BASE_URL = "${options.baseUrl || 'http://localhost:3000'}";
    
    @BeforeMethod
    @Parameters({"browser"})
    public void setUp(@Optional("chrome") String browser) {
        if (browser.equalsIgnoreCase("chrome")) {
            WebDriverManager.chromedriver().setup();
            ChromeOptions options = new ChromeOptions();
            ${options.headless !== false ? 'options.addArguments("--headless");' : ''}
            options.addArguments("--no-sandbox");
            options.addArguments("--disable-dev-shm-usage");
            driver = new ChromeDriver(options);
        } else if (browser.equalsIgnoreCase("firefox")) {
            WebDriverManager.firefoxdriver().setup();
            FirefoxOptions options = new FirefoxOptions();
            ${options.headless !== false ? 'options.addArguments("--headless");' : ''}
            driver = new FirefoxDriver(options);
        }
        
        driver.manage().timeouts().implicitlyWait(Duration.ofSeconds(10));
        driver.manage().timeouts().pageLoadTimeout(Duration.ofMillis(${options.timeout || 30000}));
        driver.manage().window().maximize();
    }
    
    @AfterMethod
    public void tearDown() {
        if (driver != null) {
            driver.quit();
        }
    }
}`;
  files.push({ path: 'src/test/java/com/automation/base/BaseTest.java', content: baseTest, language: 'java' });
  
  // Generate test classes per module
  Object.entries(moduleGroups).forEach(([module, cases]) => {
    const className = `${module.replace(/[^a-zA-Z0-9]/g, '')}Test`;
    const testClass = `package com.automation.tests;

import com.automation.base.BaseTest;
import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.WebDriverWait;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.time.Duration;

public class ${className} extends BaseTest {
${cases.map(tc => {
  const methodName = tc.label
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .split(/\s+/)
    .map((w, i) => i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('')
    .substring(0, 50);
  const priority = tc.priority === 'high' ? 1 : tc.priority === 'low' ? 3 : 2;
  return `
    @Test(priority = ${priority}, description = "${tc.label.replace(/"/g, '\\"')}")
    public void test${methodName.charAt(0).toUpperCase() + methodName.slice(1)}() {
        driver.get(BASE_URL);
        WebDriverWait wait = new WebDriverWait(driver, Duration.ofSeconds(10));
        
${(tc.steps || ['Navigate to page']).map((step, i) => 
  `        // Step ${i + 1}: ${step}
        // TODO: Implement - ${step}`
).join('\n')}
        
        // Expected: ${tc.expectedResult || 'Test passes'}
        Assert.assertTrue(driver.findElement(By.tagName("body")).isDisplayed());
    }`;
}).join('\n')}
}`;
    files.push({ 
      path: `src/test/java/com/automation/tests/${className}.java`, 
      content: testClass, 
      language: 'java' 
    });
  });
  
  return { files };
}

/**
 * Generate CI workflow
 */
function generateCIWorkflow(framework: string, ciProvider: string, options: ExportRequest['options']): ExportResult['files'][0] | null {
  if (!options.includeCI || !options.ciProvider) return null;
  
  const commands: Record<string, { install: string; test: string }> = {
    playwright: { install: 'npm ci && npx playwright install --with-deps', test: 'npx playwright test' },
    'selenium-python': { install: 'pip install -r requirements.txt', test: 'pytest' },
    'selenium-java': { install: 'mvn clean install -DskipTests', test: 'mvn test' },
    cypress: { install: 'npm ci', test: 'npx cypress run' },
  };
  
  const cmd = commands[framework];
  
  switch (ciProvider) {
    case 'github':
      return {
        path: '.github/workflows/tests.yml',
        content: `name: Automated Tests
on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      ${framework.includes('java') ? `
      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: 'temurin'` : ''}
      ${framework.includes('python') ? `
      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: '3.11'` : ''}
      ${framework === 'playwright' || framework === 'cypress' ? `
      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'` : ''}
      
      - name: Install dependencies
        run: ${cmd.install}
      
      - name: Run tests
        run: ${cmd.test}
      
      - name: Upload results
        uses: actions/upload-artifact@v4
        if: always()
        with:
          name: test-results
          path: |
            playwright-report/
            results/
            cypress/screenshots/
            cypress/videos/
            target/surefire-reports/
`,
        language: 'yaml',
      };
    
    case 'gitlab':
      return {
        path: '.gitlab-ci.yml',
        content: `stages:
  - test

test:
  stage: test
  image: ${framework.includes('java') ? 'maven:3.9-eclipse-temurin-17' : 
          framework.includes('python') ? 'python:3.11' : 'node:20'}
  script:
    - ${cmd.install}
    - ${cmd.test}
  artifacts:
    when: always
    paths:
      - playwright-report/
      - results/
      - cypress/screenshots/
      - cypress/videos/
    reports:
      junit: results/*.xml
`,
        language: 'yaml',
      };
    
    default:
      return null;
  }
}

/**
 * POST /api/traceability/export
 * Generate automation configuration files
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as ExportRequest;
    const { framework, testCases, options } = body;

    if (!testCases || testCases.length === 0) {
      return NextResponse.json(
        { error: 'No test cases provided' },
        { status: 400 }
      );
    }

    let result: ExportResult;
    
    switch (framework) {
      case 'playwright':
        result = generatePlaywrightExport(testCases, options);
        break;
      case 'selenium-python':
        result = generateSeleniumPythonExport(testCases, options);
        break;
      case 'selenium-java':
        result = generateSeleniumJavaExport(testCases, options);
        break;
      case 'cypress':
        result = generateCypressExport(testCases, options);
        break;
      default:
        return NextResponse.json(
          { error: `Unsupported framework: ${framework}` },
          { status: 400 }
        );
    }

    // Add CI workflow if requested
    const ciWorkflow = generateCIWorkflow(framework, options.ciProvider || '', options);
    if (ciWorkflow) {
      result.files.push(ciWorkflow);
    }

    return NextResponse.json({
      framework,
      testCount: testCases.length,
      files: result.files,
    });
  } catch (error) {
    console.error('Error generating export:', error);
    return NextResponse.json(
      { error: 'Failed to generate automation configuration' },
      { status: 500 }
    );
  }
}
