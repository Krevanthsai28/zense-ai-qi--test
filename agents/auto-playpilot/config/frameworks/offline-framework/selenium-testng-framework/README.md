# Selenium + Java + POM + TestNG Automation Framework

An enterprise-ready test automation framework built with:

| Component | Library / Version |
|-----------|-------------------|
| Browser automation | Selenium Java 4.18 |
| Test runner | TestNG 7.9 |
| Driver management | WebDriverManager 5.7 (auto-downloads) |
| HTML reports | Extent Reports 5.1 (Spark / dark theme) |
| Excel test data | Apache POI 5.2 |
| Logging | Log4j2 2.22 |
| Build tool | Maven |

---

## Project Structure

```
selenium-testng-framework/
├── pom.xml                                    ← Maven dependencies & Surefire config
├── testng.xml                                 ← Suite definition (smoke + regression)
│
├── src/main/java/com/framework/
│   ├── base/
│   │   ├── BaseTest.java                      ← @BeforeSuite/@BeforeMethod/@AfterMethod lifecycle
│   │   └── BasePage.java                      ← Parent of all Page Objects
│   ├── config/
│   │   └── ConfigReader.java                  ← config.properties reader (CI-override ready)
│   ├── drivers/
│   │   └── DriverManager.java                 ← ThreadLocal WebDriver (parallel-safe)
│   ├── listeners/
│   │   └── TestListener.java                  ← TestNG listener → Extent Reports
│   ├── pages/
│   │   ├── LoginPage.java                     ← Sample Page Object
│   │   └── DashboardPage.java                 ← Sample Page Object
│   ├── reports/
│   │   └── ExtentReportManager.java           ← Extent Reports lifecycle manager
│   └── utils/
│       ├── BrowserActions.java                ← All Selenium interactions
│       ├── WaitUtils.java                     ← Explicit / Fluent waits
│       ├── ExcelDataReader.java               ← Apache POI Excel reader
│       └── ScreenshotUtils.java               ← Screenshot capture (file + base64)
│
├── src/main/resources/
│   ├── config.properties                      ← Browser, URL, timeouts, credentials
│   └── log4j2.xml                             ← Console + rolling file logger
│
├── src/test/java/com/tests/
│   └── LoginTest.java                         ← Sample tests (smoke + data-driven)
│
└── src/test/resources/
    └── testdata/
        └── README.md                          ← Excel format guide + sample data
```

---

## Quick Start

### 1. Prerequisites

- Java 11+
- Maven 3.8+
- Chrome / Firefox / Edge installed

### 2. Run tests

```bash
# All tests (uses testng.xml)
mvn test

# Smoke tests only
mvn test -Dgroups=smoke

# Different browser
mvn test -Dbrowser=firefox

# Headless mode
mvn test -Dheadless=true

# Override base URL (CI/CD)
mvn test -Dbase.url=https://staging.myapp.com

# Combine overrides
mvn test -Dbrowser=chrome -Dheadless=true -Dbase.url=https://qa.myapp.com
```

### 3. View reports

Reports are generated at:
```
test-output/ExtentReports/ExtentReport_<timestamp>.html
test-output/screenshots/           ← failure screenshots
test-output/logs/automation.log    ← full log file
```

---

## Configuration (`config.properties`)

| Property | Default | Description |
|----------|---------|-------------|
| `browser` | `chrome` | `chrome` / `firefox` / `edge` |
| `base.url` | `https://www.example.com` | Application URL |
| `headless` | `false` | Run headless |
| `implicit.wait` | `10` | Implicit wait (seconds) |
| `explicit.wait` | `20` | Explicit wait timeout (seconds) |
| `page.load.timeout` | `30` | Page load timeout (seconds) |
| `reports.path` | `test-output/ExtentReports/` | Report output directory |
| `screenshots.path` | `test-output/screenshots/` | Screenshot directory |
| `testdata.path` | `src/test/resources/testdata/` | Excel test data directory |
| `app.username` | `testuser` | App username (override in CI) |
| `app.password` | `testpass` | App password (override in CI) |

> **CI/CD:** All properties can be overridden via `-D` system properties:  
> `mvn test -Dapp.username=$USERNAME -Dapp.password=$PASSWORD`

---

## Adding a New Page Object

```java
package com.framework.pages;

import com.framework.base.BasePage;
import org.openqa.selenium.By;

public class MyPage extends BasePage {

    private final By someButton = By.id("myButton");
    private final By someInput  = By.name("myInput");

    public MyPage() { super(); }

    @Override
    public boolean isPageLoaded() {
        return waits.isElementVisible(someButton);
    }

    public void clickSomeButton() {
        actions.click(someButton);
    }

    public void fillInput(String value) {
        actions.clearAndType(someInput, value);
    }
}
```

---

## Adding a New Test

```java
package com.tests;

import com.framework.base.BaseTest;
import com.framework.pages.MyPage;
import com.framework.reports.ExtentReportManager;
import org.testng.Assert;
import org.testng.annotations.Test;

public class MyFeatureTest extends BaseTest {

    @Test(groups = {"smoke"})
    public void testSomething() {
        MyPage page = new MyPage();
        Assert.assertTrue(page.isPageLoaded());
        page.clickSomeButton();
        ExtentReportManager.logPass("Button clicked successfully");
    }
}
```

Then add the class to `testng.xml`:
```xml
<class name="com.tests.MyFeatureTest"/>
```

---

## Excel Data-Driven Testing

1. Create `src/test/resources/testdata/MyTestData.xlsx`
2. First row must be headers; subsequent rows are data.
3. Use in test:

```java
@DataProvider(name = "myData")
public Object[][] getData() {
    ExcelDataReader reader = new ExcelDataReader(ConfigReader.getTestDataPath() + "MyTestData.xlsx");
    Object[][] data = reader.getDataForProvider("Sheet1");
    reader.closeWorkbook();
    return data;
}

@Test(dataProvider = "myData")
@SuppressWarnings("unchecked")
public void testWithData(Map<String, String> row) {
    String field = row.get("ColumnHeader");
    // use field...
}
```

---

## Key Classes Reference

| Class | Purpose |
|-------|---------|
| `BrowserActions` | `click`, `type`, `hover`, `dragAndDrop`, `selectByText`, scroll, alerts, frames, windows |
| `WaitUtils` | `waitForVisible`, `waitForClickable`, `waitForInvisible`, `fluentWait`, `waitForPageLoad` |
| `ExcelDataReader` | `getSheetDataAsMaps`, `getDataForProvider`, `getColumnData`, `getCellValue` |
| `ScreenshotUtils` | `captureScreenshot` (file), `captureBase64` (report-embed) |
| `ExtentReportManager` | `logPass`, `logFail`, `logInfo`, `logFailWithScreenshot`, `logPassWithScreenshot` |
| `ConfigReader` | `getBrowser`, `getBaseUrl`, `isHeadless`, `getExplicitWait`, `getTestDataPath` |
