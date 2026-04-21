# Folder structure for Karate API automation framework

project-root/
│
├── src/
│   ├── test/
│   │   ├── java/
│   │   │   └── runners/
│   │   │       └── TestRunner.java
│   │   │
│   │   └── resources/
│   │       ├── features/
│   │       │   ├── user/
│   │       │   │   ├── getUser.feature
│   │       │   │   ├── createUser.feature
│   │       │   │
│   │       │   ├── order/
│   │       │   │   ├── createOrder.feature
│   │       │
│   │       ├── payloads/
│   │       │   ├── userPayload.json
│   │       │
│   │       ├── config/
│   │       │   ├── dev.json
│   │       │   ├── qa.json
│   │       │   ├── prod.json
│   │       │
│   │       ├── helpers/
│   │       │   ├── common.feature
│   │       │
│   │       └── karate-config.js
│
├── pom.xml
└── target/

# Files to include
- features
- runners
- payloads
- config/
- karate-config.js
- helpers
