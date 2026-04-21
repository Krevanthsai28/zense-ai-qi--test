# Selenium + Java + POM + Maven + Cucumber BDD Framework

## Project Structure

```
selenium-cucumber/
├── pom.xml                                    # Maven config with all dependencies
├── src/
│   ├── main/java/com/automation/
│   │   ├── config/
│   │   │   └── ConfigReader.java              # Reads config.properties
│   │   ├── drivers/
│   │   │   └── DriverManager.java             # WebDriver lifecycle (ThreadLocal)
│   │   ├── pages/
│   │   │   ├── BasePage.java                  # All reusable browser actions
│   │   │   ├── LoginPage.java                 # Login page object (sample)
│   │   │   └── HomePage.java                  # Home page object (sample)
│   │   └── utils/
│   │       ├── ScreenshotUtil.java            # Screenshot capture utility
│   │       ├── WaitUtil.java                  # Fluent & custom wait utility
│   │       └── TestUtil.java                  # Random data & helper functions
│   └── test/
│       ├── java/com/automation/
│       │   ├── hooks/
│       │   │   └── Hooks.java                 # @Before, @After, @AfterStep hooks
│       │   ├── runners/
│       │   │   ├── TestRunner.java             # Main Cucumber runner
│       │   │   └── FailedTestRunner.java       # Reruns failed scenarios
│       │   └── stepdefinitions/
│       │       ├── LoginSteps.java             # Login step definitions
│       │       ├── HomeSteps.java              # Home page step definitions
│       │       └── CommonSteps.java            # Generic reusable steps
│       └── resources/
│           ├── config.properties               # App & browser configuration
│           ├── extent.properties               # Extent Reports config
│           ├── extent-config.xml               # Extent Reports theme/styling
│           ├── log4j2.xml                      # Logging configuration
│           └── features/
│               ├── login.feature               # Login feature scenarios
│               └── home.feature                # Home page feature scenarios
├── test-data/
│   └── test-data.json                         # External test data
├── reports/                                    # Generated reports (gitignored)
├── screenshots/                                # Failure screenshots (gitignored)
└── logs/                                       # Log files (gitignored)
```

## Prerequisites

- **Java JDK 17+**
- **Maven 3.8+**
- **Chrome / Firefox / Edge browser**

## Quick Start

### Run all tests
```bash
mvn clean test
```

### Run by tags
```bash
mvn clean test -Dcucumber.filter.tags="@smoke"
mvn clean test -Dcucumber.filter.tags="@regression"
mvn clean test -Dcucumber.filter.tags="@smoke and @login"
```

### Run with specific browser
```bash
mvn clean test -Dbrowser=firefox
mvn clean test -Dbrowser=chrome -Dheadless=true
```

### Generate Cucumber HTML Report
```bash
mvn clean verify
```

### Rerun failed tests
```bash
mvn clean test -Dtest=FailedTestRunner
```

## Reports

After execution, reports are available at:

| Report              | Location                                      |
|---------------------|-----------------------------------------------|
| Cucumber HTML       | `reports/cucumber-html-report.html`           |
| Cucumber JSON       | `reports/cucumber.json`                       |
| Extent Report       | `reports/ExtentReport.html`                   |
| Maven Cucumber Rpt  | `target/cucumber-reports/overview-features.html` |
| JUnit XML           | `reports/cucumber.xml`                        |

## BasePage Reusable Actions

The `BasePage` class provides 60+ reusable browser actions:

| Category       | Methods                                                        |
|----------------|----------------------------------------------------------------|
| Navigation     | `navigateTo`, `navigateBack`, `navigateForward`, `refreshPage` |
| Clicks         | `click`, `doubleClick`, `rightClick`, `jsClick`                |
| Input/Type     | `type`, `clearField`, `clearAndType`, `pressEnter`, `pressTab` |
| Dropdowns      | `selectByVisibleText`, `selectByValue`, `selectByIndex`        |
| Checkbox/Radio | `checkCheckbox`, `uncheckCheckbox`, `selectRadioButton`        |
| Waits          | `waitForElementVisible`, `waitForElementClickable`, etc.       |
| Element State  | `isElementDisplayed`, `isElementEnabled`, `getText`, etc.      |
| Mouse/Hover    | `hoverOver`, `hoverAndClick`, `dragAndDrop`                    |
| Scrolling      | `scrollToElement`, `scrollToTop`, `scrollToBottom`             |
| Alerts         | `acceptAlert`, `dismissAlert`, `getAlertText`, `typeInAlert`   |
| Frames         | `switchToFrame`, `switchToDefaultContent`, `switchToParentFrame` |
| Windows/Tabs   | `switchToNewWindow`, `switchToWindowByTitle`, `openNewTab`     |
| JavaScript     | `executeJavaScript`, `highlightElement`, `jsType`              |
| Screenshots    | `takeScreenshot`, `takeScreenshotAsBase64`                     |
| Tables         | `getTableRowCount`, `getTableCellData`, `getTableColumnData`   |
| File Upload    | `uploadFile`                                                   |
| Cookies        | `deleteAllCookies`, `deleteCookie`, `getCookieValue`           |

## Adding New Pages

1. Create a new class in `src/main/java/com/automation/pages/`
2. Extend `BasePage`
3. Define `@FindBy` elements
4. Write page action methods using inherited BasePage utilities

```java
public class MyPage extends BasePage {
    @FindBy(id = "myElement")
    private WebElement myElement;

    public void clickMyElement() {
        click(myElement);
    }
}
```

## Configuration

Edit `src/test/resources/config.properties` to change:
- **base.url** — Application URL
- **browser** — chrome / firefox / edge / safari
- **headless** — true / false
- **implicit.wait** / **explicit.wait** — Timeout values
- **screenshot.on.failure** — Auto-capture on failure
