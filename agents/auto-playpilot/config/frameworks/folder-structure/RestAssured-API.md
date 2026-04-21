# Folder structure for playwright automation framework

project-root/
│
├── src/
│   ├── main/
│   │   └── java/
│   │       ├── config/
│   │       │   └── ConfigManager.java
│   │       │
│   │       ├── utils/
│   │       │   ├── JsonUtils.java
│   │       │   ├── ExcelUtils.java
│   │       │
│   │       ├── base/
│   │       │   └── BaseTest.java
│   │       │
│   │       └── client/
│   │           └── ApiClient.java
│   │
│   ├── test/
│   │   └── java/
│   │       ├── tests/
│   │       │   ├── UserTests.java
│   │       │   ├── OrderTests.java
│   │       │
│   │       ├── pojo/
│   │       │   ├── User.java
│   │       │
│   │       └── data/
│   │           └── TestData.java
│   │
│   └── resources/
│       ├── config/
│       │   ├── dev.properties
│       │   ├── qa.properties
│       │   ├── prod.properties
│       │
│       ├── payloads/
│       │   └── user.json
│       │
│       └── schemas/
│           └── userSchema.json
│
├── pom.xml
└── target/

# Files to include
- tests
- client
- base
- config/
- payloads
- pojo
- utils
