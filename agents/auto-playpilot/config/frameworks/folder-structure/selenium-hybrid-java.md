# Folder structure for hybrid automation framework
HybridFramework/
│
├── pom.xml
│
├── src/
│   ├── main/
│   │   ├── java/
│   │   │   ├── base/
│   │   │   │   └── BaseTest.java
│   │   │   │
│   │   │   ├── pages/                  # Page Object Model classes
│   │   │   │   ├── LoginPage.java
│   │   │   │   ├── HomePage.java
│   │   │   │   └── DashboardPage.java
│   │   │   │
│   │   │   ├── keywords/               # Keyword-driven implementation
│   │   │   │   ├── KeywordEngine.java
│   │   │   │   └── Keywords.java
│   │   │   │
│   │   │   ├── utilities/
│   │   │   │   ├── ExcelUtils.java
│   │   │   │   ├── ConfigReader.java
│   │   │   │   ├── DriverFactory.java
│   │   │   │   ├── WaitUtils.java
│   │   │   │   └── ScreenshotUtils.java
│   │   │   │
│   │   │   └── constants/
│   │   │       └── FrameworkConstants.java
│   │   │
│   │   └── resources/
│   │       ├── config.properties
│   │       ├── log4j2.xml
│   │       └── testdata/
│   │           └── TestData.xlsx
│   │
│   └── test/
│       ├── java/
│       │   ├── tests/
│       │   │   ├── LoginTest.java
│       │   │   └── DashboardTest.java
│       │   │
│       │   ├── runners/
│       │   │   └── TestRunner.java
│       │   │
│       │   └── dataproviders/
│       │       └── DataProviders.java
│       │
│       └── resources/
│           └── testng.xml
│
├── reports/
│   ├── extent-reports/
│   └── screenshots/
│
└── logs/

# Files to include
- base
- pages
- keywords
- utilities
- config.properties
- tests
- runners
- dataproviders
- logs
