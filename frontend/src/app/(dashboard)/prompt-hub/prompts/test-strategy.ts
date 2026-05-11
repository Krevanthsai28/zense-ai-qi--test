import { Prompt } from "./types";

export const TEST_STRATEGY_PROMPTS: Prompt[] = [
  {
    id: "ts-domain-strategy",
    title: "Domain-Specific Test Strategy",
    description: "Generate a comprehensive test strategy tailored to a specific business domain with risk areas, coverage goals, and tool recommendations.",
    category: "test-strategy",
    tags: ["strategy", "domain", "planning"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro, Claude 3.5+",
    variables: [
      { key: "DOMAIN", label: "Business Domain", type: "select", options: ["BFSI (Banking & Finance)", "Healthcare", "E-Commerce / Retail", "ERP / Enterprise", "Telecom", "Insurance", "Manufacturing"], default: "BFSI (Banking & Finance)" },
      { key: "APP_TYPE", label: "Application Type", type: "select", options: ["Web Application", "Mobile App", "API/Microservices", "Desktop Application", "Hybrid"], default: "Web Application" },
      { key: "TEAM_SIZE", label: "QA Team Size", type: "select", options: ["1-3 (Small)", "4-8 (Medium)", "9-20 (Large)", "20+ (Enterprise)"], default: "4-8 (Medium)" },
    ],
    template: `You are a Senior QA Architect specializing in {{DOMAIN}}.

Generate a comprehensive test strategy document for a {{APP_TYPE}} with a QA team of {{TEAM_SIZE}}.

Include the following sections:

1. **Executive Summary** — High-level approach and goals
2. **Scope & Objectives** — What's in/out of scope, success criteria
3. **Risk Analysis** — Domain-specific risks (regulatory, data sensitivity, compliance)
4. **Test Levels & Types**
   - Unit Testing approach
   - Integration Testing (API contracts, service interactions)
   - System/E2E Testing
   - Non-Functional Testing (Performance, Security, Accessibility)
5. **Environment Strategy** — Test environments, data management
6. **Automation Strategy**
   - Framework recommendations for {{APP_TYPE}}
   - Automation coverage targets (% by test level)
   - Tool stack recommendation
7. **Test Data Strategy** — Synthetic data, masking, compliance (especially for {{DOMAIN}})
8. **Defect Management** — Severity/priority matrix, SLAs
9. **Metrics & KPIs** — Quality gates, dashboards
10. **Timeline & Milestones** — Phase-wise plan

Format as a professional document with markdown headings and bullet points.`,
  },
  {
    id: "ts-regression-suite",
    title: "Regression Test Suite Design",
    description: "Design an optimized regression test suite with prioritization and risk-based selection.",
    category: "test-strategy",
    tags: ["regression", "optimization", "risk-based"],
    difficulty: "advanced",
    variables: [
      { key: "APP_NAME", label: "Application Name", type: "text", default: "MyApp" },
      { key: "MODULE_COUNT", label: "Number of Modules", type: "select", options: ["5-10", "10-25", "25-50", "50+"], default: "10-25" },
      { key: "RELEASE_CADENCE", label: "Release Cadence", type: "select", options: ["Weekly", "Bi-weekly", "Monthly", "Quarterly"], default: "Bi-weekly" },
    ],
    template: `You are a QA Lead designing a regression test suite for "{{APP_NAME}}" which has {{MODULE_COUNT}} modules and releases {{RELEASE_CADENCE}}.

Create a regression suite design that includes:

1. **Risk-Based Test Prioritization Matrix**
   - P1 (Critical Path) — Must run every release
   - P2 (High Risk) — Run for major changes
   - P3 (Medium) — Rotational coverage
   - P4 (Low) — Quarterly full regression only

2. **Module Dependency Map** — Which modules affect others when changed

3. **Smart Selection Criteria**
   - Change-impact based selection
   - Historical defect density weighting
   - Business criticality scoring

4. **Execution Strategy**
   - Parallel execution plan
   - Environment requirements
   - Estimated execution time per priority level

5. **Maintenance Plan**
   - Test case retirement criteria
   - Addition triggers for new regression cases
   - Review cadence

Provide specific examples and a sample prioritization table.`,
  },
  {
    id: "ts-test-plan",
    title: "Comprehensive Test Plan",
    description: "Generate a detailed test plan document (IEEE 829-inspired) for a specific feature or release cycle.",
    category: "test-strategy",
    tags: ["test-plan", "planning", "documentation", "ieee-829"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro, Claude 3.5+",
    variables: [
      { key: "PROJECT_NAME", label: "Project / Feature Name", type: "text", default: "User Authentication Module" },
      { key: "RELEASE_VERSION", label: "Release Version", type: "text", default: "v2.5.0" },
      { key: "DOMAIN", label: "Business Domain", type: "select", options: ["BFSI (Banking & Finance)", "Healthcare", "E-Commerce / Retail", "ERP / Enterprise", "Telecom", "Insurance", "SaaS Platform", "Government"], default: "E-Commerce / Retail" },
      { key: "TEST_TYPE", label: "Primary Test Focus", type: "select", options: ["Functional Testing", "End-to-End Testing", "Integration Testing", "UAT (User Acceptance)", "System Testing", "Smoke & Sanity"], default: "Functional Testing" },
      { key: "TIMELINE", label: "Testing Timeline", type: "select", options: ["1 Sprint (2 weeks)", "2 Sprints (4 weeks)", "1 Month", "6 Weeks", "2 Months"], default: "2 Sprints (4 weeks)" },
      { key: "TEAM_SIZE", label: "QA Team Size", type: "select", options: ["1-2 (Individual)", "3-5 (Small Team)", "6-10 (Medium Team)", "10+ (Large Team)"], default: "3-5 (Small Team)" },
    ],
    template: `You are a Senior QA Manager creating a formal Test Plan for "{{PROJECT_NAME}}" ({{RELEASE_VERSION}}) in the {{DOMAIN}} domain.

Generate a comprehensive Test Plan document covering {{TEST_TYPE}} with a team of {{TEAM_SIZE}} and a timeline of {{TIMELINE}}.

Structure the document as follows:

---

# Test Plan: {{PROJECT_NAME}} — {{RELEASE_VERSION}}

## 1. Introduction
- Purpose of this test plan
- Project overview and background
- References (PRD, design docs, user stories)

## 2. Test Objectives
- What will be validated
- Success criteria and quality gates
- Acceptance criteria (entry/exit)

## 3. Scope
### 3.1 In-Scope
- Features and modules to be tested
- Supported platforms / browsers / devices

### 3.2 Out-of-Scope
- Explicitly excluded areas and rationale

## 4. Test Approach
- Testing levels (Unit, Integration, System, UAT)
- Testing types ({{TEST_TYPE}}, Regression, Exploratory)
- Automation vs. Manual split with justification
- Risk-based testing priorities

## 5. Test Environment
- Environment details (URL, infra, config)
- Test data requirements and setup
- Third-party dependencies / mocks / stubs

## 6. Test Schedule
- Phase-wise breakdown within {{TIMELINE}}
- Milestones and key dates
- Dependencies and assumptions

## 7. Test Deliverables
- Test cases / scripts
- Test execution reports
- Defect reports
- Test summary report

## 8. Resource Plan
- Team roles and responsibilities ({{TEAM_SIZE}})
- Skill requirements
- Training needs (if any)

## 9. Risk & Mitigation
| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|------------|
| (identify 5-8 domain-specific risks for {{DOMAIN}}) |

## 10. Defect Management
- Defect lifecycle workflow
- Severity / Priority matrix
- SLAs for defect resolution
- Tools (Jira, Azure DevOps, etc.)

## 11. Entry & Exit Criteria
### Entry Criteria
- (list 5-6 criteria)

### Exit Criteria
- (list 5-6 criteria including pass rate, critical defects, coverage %)

## 12. Approvals
- Sign-off stakeholders and roles

---

Make the plan professional, specific to {{DOMAIN}}, and actionable. Include realistic examples in tables and bullet points.`,
  },
  {
    id: "ts-exploratory-charter",
    title: "Exploratory Testing Charters",
    description: "Generate structured exploratory testing session charters with time-boxed missions and note-taking templates.",
    category: "test-strategy",
    tags: ["exploratory", "session-based", "charter", "testing"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro, Claude 3.5+",
    variables: [
      { key: "FEATURE", label: "Feature / Module", type: "text", default: "Shopping Cart Checkout" },
      { key: "APP_TYPE", label: "Application Type", type: "select", options: ["Web Application", "Mobile App", "API / Backend", "Desktop Application", "Progressive Web App"], default: "Web Application" },
      { key: "SESSION_COUNT", label: "Number of Sessions", type: "select", options: ["3 sessions (1.5 hrs)", "5 sessions (2.5 hrs)", "8 sessions (4 hrs)", "10 sessions (5 hrs)"], default: "5 sessions (2.5 hrs)" },
      { key: "RISK_AREA", label: "Risk Focus", type: "select", options: ["New functionality", "Integration points", "Edge cases & boundaries", "Performance under load", "Security & authorization", "Usability & UX", "Data integrity"], default: "New functionality" },
    ],
    template: `You are an expert exploratory tester. Generate {{SESSION_COUNT}} time-boxed Session-Based Test Management (SBTM) charters for "{{FEATURE}}" ({{APP_TYPE}}).

Focus area: {{RISK_AREA}}

For each charter, provide:

---

## Charter [N]: [Descriptive Title]

**Mission:** One sentence describing what to explore and why.

**Areas:** Specific features, pages, or components to cover.

**Duration:** 30 minutes

**Setup Required:**
- Test data needed
- Preconditions
- Environment config

**Exploration Ideas:**
1. (5-7 specific test ideas to investigate)
2. Include boundary values, error paths, interruptions
3. Consider state transitions and race conditions

**Oracles:**
- How will you recognize a bug? (consistency, standards, user expectations, comparable products)

**Note-Taking Template:**
| Time | Action | Observation | Bug? | Notes |
|------|--------|-------------|------|-------|
| 0:00 | | | | |

**Session Metrics:**
- Charter vs Opportunity: ___% / ___%
- Bugs found: ___
- Issues/Questions: ___

---

After all charters, provide:
- Recommended execution order (dependencies)
- Coverage heuristics used (SFDPOT, RCRCRC, etc.)
- Debrief questions for each session`,
  },
  {
    id: "ts-test-estimation",
    title: "Test Effort Estimation",
    description: "Generate test effort estimates using industry techniques (Test Point Analysis, Use Case Points, Expert Judgment).",
    category: "test-strategy",
    tags: ["estimation", "planning", "effort", "metrics"],
    difficulty: "advanced",
    modelHint: "GPT-4, Claude 3.5+",
    variables: [
      { key: "PROJECT_NAME", label: "Project / Feature", type: "text", default: "Payment Gateway Integration" },
      { key: "SCOPE", label: "Scope Size", type: "select", options: ["Small (1-5 user stories)", "Medium (6-15 user stories)", "Large (16-40 user stories)", "Very Large (40+ user stories)"], default: "Medium (6-15 user stories)" },
      { key: "METHOD", label: "Estimation Technique", type: "select", options: ["Test Point Analysis (TPA)", "Use Case Points", "Work Breakdown Structure", "Three-Point Estimation (PERT)", "All Methods Combined"], default: "All Methods Combined" },
      { key: "TEAM_EXP", label: "Team Experience", type: "select", options: ["Junior (< 2 years)", "Mid-level (2-5 years)", "Senior (5+ years)", "Mixed team"], default: "Mixed team" },
    ],
    template: `Generate a detailed test effort estimation for "{{PROJECT_NAME}}" using {{METHOD}}.

**Scope:** {{SCOPE}}
**Team Experience:** {{TEAM_EXP}}

## 1. Estimation Breakdown

### Test Point Analysis
| Test Factor | Complexity | Weight | Points |
|-------------|-----------|--------|--------|
| Test case design | | | |
| Test execution | | | |
| Regression testing | | | |
| Environment setup | | | |
| Test data preparation | | | |
| Defect retesting | | | |
| Test reporting | | | |

### Effort Distribution (%)
| Phase | % of Total | Hours |
|-------|-----------|-------|
| Planning & Analysis | 15% | |
| Test Design | 25% | |
| Environment & Data | 10% | |
| Execution (Cycle 1) | 25% | |
| Regression (Cycle 2) | 15% | |
| Reporting & Closure | 10% | |

## 2. Assumptions & Constraints
- List 8-10 assumptions affecting the estimate
- Identify constraints (timeline, resources, dependencies)

## 3. Risk Buffer
- Complexity risk: +X%
- Dependency risk: +X%
- New technology: +X%
- Recommended total buffer: ___%

## 4. Confidence Level
- Best case (optimistic): ___ person-days
- Most likely: ___ person-days
- Worst case (pessimistic): ___ person-days
- **PERT Estimate:** (O + 4M + P) / 6 = ___ person-days

## 5. Resource Mapping
- Roles needed and allocation %
- Calendar timeline with buffer
- Dependencies on other teams

Provide realistic numbers for {{SCOPE}} with {{TEAM_EXP}} team.`,
  },
  {
    id: "ts-mobile-testing-strategy",
    title: "Mobile Testing Strategy",
    description: "Comprehensive mobile testing strategy covering device matrix, real device vs emulator, and platform-specific scenarios.",
    category: "test-strategy",
    tags: ["mobile", "android", "ios", "device-matrix", "responsive"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro",
    variables: [
      { key: "APP_NAME", label: "App Name", type: "text", default: "MyFinance App" },
      { key: "APP_TYPE", label: "App Type", type: "select", options: ["Native (iOS + Android)", "React Native / Flutter", "Hybrid (Ionic/Cordova)", "Progressive Web App (PWA)", "Mobile Web Only"], default: "React Native / Flutter" },
      { key: "TARGET_MARKET", label: "Target Market", type: "select", options: ["Global", "North America", "Europe", "Asia-Pacific", "India-specific", "Middle East & Africa"], default: "Global" },
      { key: "TEST_INFRA", label: "Test Infrastructure", type: "select", options: ["Real devices (in-house lab)", "Cloud (BrowserStack/Sauce Labs)", "Emulators/Simulators only", "Hybrid (real + cloud)"], default: "Cloud (BrowserStack/Sauce Labs)" },
    ],
    template: `Create a comprehensive mobile testing strategy for "{{APP_NAME}}" ({{APP_TYPE}}) targeting {{TARGET_MARKET}} market using {{TEST_INFRA}}.

## 1. Device & OS Matrix

### Priority Tier 1 (Must Test)
| Device | OS Version | Screen Size | Rationale |
|--------|-----------|-------------|-----------|
| (top 5 devices for {{TARGET_MARKET}}) |

### Priority Tier 2 (Should Test)
| Device | OS Version | Screen Size | Rationale |
|--------|-----------|-------------|-----------|
| (next 5 devices) |

### OS Version Coverage
- Android: minimum supported → latest
- iOS: minimum supported → latest
- Coverage rationale based on {{TARGET_MARKET}} analytics

## 2. Test Types

### Functional Testing
- Core user journeys on each Tier 1 device
- Platform-specific behavior (back button, gestures, permissions)

### Compatibility Testing
- Screen sizes and resolutions
- Orientation (portrait/landscape)
- Font scaling / accessibility settings
- Dark mode / light mode

### Performance Testing
- App launch time (cold/warm start)
- Memory usage and leaks
- Battery consumption
- Network conditions (4G, 3G, 2G, offline)
- CPU usage during key operations

### Interruption Testing
- Incoming calls, notifications
- App backgrounding/foregrounding
- Low battery mode
- OS updates during usage
- Multi-window / split screen

### Network Testing
- Bandwidth throttling
- Connection switching (WiFi → cellular)
- Airplane mode recovery
- Offline-first capabilities

### Security (Mobile-specific)
- Data at rest (keychain/keystore)
- Certificate pinning validation
- Biometric authentication
- Clipboard data exposure
- Screenshot prevention (sensitive screens)

## 3. Automation Strategy for {{APP_TYPE}}
- Framework recommendation
- Page Object / Screen Object pattern
- CI/CD integration with {{TEST_INFRA}}
- Parallel execution setup

## 4. {{TEST_INFRA}} Configuration
- Device allocation strategy
- Session timeout and queuing
- Network simulation profiles
- Video/screenshot capture settings

## 5. Release Checklist
- Pre-release testing checklist (15+ items)
- App store guidelines compliance
- Crash-free rate targets`,
  },
  {
    id: "ts-smoke-sanity-suite",
    title: "Smoke & Sanity Test Suite",
    description: "Generate a prioritized smoke/sanity test suite for quick validation of builds and deployments.",
    category: "test-strategy",
    tags: ["smoke", "sanity", "build-verification", "quick-check"],
    difficulty: "beginner",
    modelHint: "Any model",
    variables: [
      { key: "APP_NAME", label: "Application Name", type: "text", default: "E-Commerce Platform" },
      { key: "MODULES", label: "Key Modules (comma-separated)", type: "text", default: "Login, Search, Cart, Checkout, Payment, Order History" },
      { key: "ENV", label: "Target Environment", type: "select", options: ["Development", "QA / Staging", "Pre-Production", "Production (post-deploy)"], default: "QA / Staging" },
      { key: "TIME_BUDGET", label: "Execution Time Budget", type: "select", options: ["5 minutes (critical only)", "15 minutes (core flows)", "30 minutes (comprehensive)", "60 minutes (extended)"], default: "15 minutes (core flows)" },
    ],
    template: `Generate a Smoke & Sanity test suite for "{{APP_NAME}}" deployable to {{ENV}} within {{TIME_BUDGET}}.

**Modules to cover:** {{MODULES}}

## Smoke Test Suite (Build Verification)

### Critical Path Tests (P0 — must pass for release)
| # | Test Case | Module | Steps (brief) | Expected Result | Time |
|---|-----------|--------|---------------|-----------------|------|
| (generate 8-12 critical tests) |

### Core Functionality Tests (P1 — should pass)
| # | Test Case | Module | Steps (brief) | Expected Result | Time |
|---|-----------|--------|---------------|-----------------|------|
| (generate 8-10 core tests) |

## Sanity Test Checklist (Post-fix verification)
For each module in {{MODULES}}:
- [ ] Module loads without errors
- [ ] Primary action completes successfully
- [ ] Data displays correctly
- [ ] Navigation works within module
- [ ] Error handling is graceful

## API Health Checks
| Endpoint | Method | Expected Status | Response Check |
|----------|--------|-----------------|----------------|
| (10 critical API endpoints) |

## Infrastructure Checks
- [ ] Application URL responds (< 3s)
- [ ] Database connectivity
- [ ] Cache service (Redis) available
- [ ] Message queue processing
- [ ] Third-party integrations responding

## Execution Guidelines
- **Go/No-Go Criteria:** All P0 tests must pass; max 1 P1 failure allowed
- **Automation:** Tag these as @smoke for CI/CD pipeline
- **Reporting:** Screenshot on failure, timing metrics logged

## Environment-Specific Notes for {{ENV}}
- Data setup requirements
- Known environment limitations
- Parallel execution safe? (yes/no)

Total estimated time: {{TIME_BUDGET}}`,
  },
  {
    id: "ts-database-testing",
    title: "Database & ETL Testing",
    description: "Generate database testing scenarios including data validation, ETL pipeline testing, and stored procedure verification.",
    category: "test-strategy",
    tags: ["database", "etl", "sql", "data-validation", "migration"],
    difficulty: "advanced",
    modelHint: "GPT-4, Claude 3.5+",
    variables: [
      { key: "DB_TYPE", label: "Database Type", type: "select", options: ["PostgreSQL", "MySQL", "SQL Server", "Oracle", "MongoDB", "Multi-DB (heterogeneous)"], default: "PostgreSQL" },
      { key: "SCENARIO", label: "Testing Scenario", type: "select", options: ["Data Migration Validation", "ETL Pipeline Testing", "Stored Procedure / Function Testing", "Schema Change Verification", "Performance / Query Optimization", "Data Integrity & Constraints"], default: "ETL Pipeline Testing" },
      { key: "SOURCE_TABLE", label: "Source Table/Entity", type: "text", default: "orders" },
      { key: "VOLUME", label: "Data Volume", type: "select", options: ["Small (< 10K rows)", "Medium (10K - 1M rows)", "Large (1M - 100M rows)", "Very Large (100M+ rows)"], default: "Medium (10K - 1M rows)" },
    ],
    template: `Generate comprehensive {{SCENARIO}} test cases for {{DB_TYPE}} involving "{{SOURCE_TABLE}}" table with {{VOLUME}} data volume.

## 1. Pre-Validation Checks
- Source record counts
- Schema structure verification
- Constraint and index validation
- Data type compatibility

## 2. Test Scenarios for {{SCENARIO}}

### Data Completeness
| Test ID | Description | SQL Query / Check | Expected | Priority |
|---------|-------------|-------------------|----------|----------|
| (generate 8-10 completeness checks) |

### Data Accuracy
| Test ID | Description | Validation Logic | Expected | Priority |
|---------|-------------|-----------------|----------|----------|
| (generate 8-10 accuracy checks with sample SQL) |

### Data Transformation Rules
| Source Field | Transformation | Target Field | Test Query |
|-------------|---------------|-------------|------------|
| (map 8-10 transformation rules) |

### Boundary & Edge Cases
- NULL handling across all nullable columns
- Maximum field length data
- Special characters (Unicode, emoji, SQL injection strings)
- Date boundary values (leap year, timezone, epoch)
- Numeric precision and overflow
- Empty strings vs NULLs

### Referential Integrity
- Foreign key relationships validated
- Orphan record detection
- Cascade delete/update verification

## 3. Performance Validation
- Query execution plans for critical queries
- Index usage verification
- Deadlock and blocking scenarios
- Connection pool exhaustion tests

## 4. Negative Testing
- Duplicate key insertion handling
- Constraint violation behavior
- Transaction rollback verification
- Concurrent modification conflicts

## 5. Reconciliation Report Template
| Metric | Source | Target | Match | Variance |
|--------|--------|--------|-------|----------|
| Total Records | | | ✓/✗ | |
| SUM(amount) | | | ✓/✗ | |
| DISTINCT keys | | | ✓/✗ | |
| NULL count | | | ✓/✗ | |

## 6. Automation Scripts
Provide reusable {{DB_TYPE}} SQL scripts for:
- Row count comparison
- Column-level data validation
- Hash-based record comparison
- Incremental load verification`,
  },
  {
    id: "ts-shift-left-testing",
    title: "Shift-Left Testing Strategy",
    description: "Design a shift-left testing approach with early testing activities, static analysis, and developer testing integration.",
    category: "test-strategy",
    tags: ["shift-left", "developer-testing", "static-analysis", "early-testing"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro",
    variables: [
      { key: "TEAM_SIZE", label: "Engineering Team Size", type: "select", options: ["Small (3-8 devs)", "Medium (10-25 devs)", "Large (25-50 devs)", "Enterprise (50+ devs)"], default: "Medium (10-25 devs)" },
      { key: "TECH_STACK", label: "Primary Tech Stack", type: "select", options: ["Java / Spring Boot", "Node.js / TypeScript", "Python / Django/FastAPI", ".NET / C#", "React + Java Microservices", "Full-stack JavaScript"], default: "React + Java Microservices" },
      { key: "MATURITY", label: "Current Testing Maturity", type: "select", options: ["Level 1: Manual only", "Level 2: Some automation (UI level)", "Level 3: Automation pyramid (unit + integration + e2e)", "Level 4: CI/CD with quality gates"], default: "Level 2: Some automation (UI level)" },
      { key: "GOAL", label: "Primary Goal", type: "select", options: ["Reduce defect escape rate", "Faster release cycles", "Reduce testing costs", "Improve developer confidence", "All of the above"], default: "All of the above" },
    ],
    template: `Design a Shift-Left Testing Strategy for a {{TEAM_SIZE}} team using {{TECH_STACK}}, currently at {{MATURITY}}.

**Primary Goal:** {{GOAL}}

## 1. Current State Assessment
- Testing maturity: {{MATURITY}}
- Typical defect detection points
- Cost of defect at each stage (requirements → production)

## 2. Shift-Left Testing Pyramid

### Layer 1: Requirements & Design Phase
- Testability reviews in grooming
- Acceptance criteria validation (INVEST + Given-When-Then)
- Architecture decision records (ADR) review
- Threat modeling sessions
- API contract first approach

### Layer 2: Development Phase (Developer Testing)
- Unit testing standards and coverage targets
- TDD/BDD workflow integration
- Component testing (isolated)
- Mutation testing gates
- Pre-commit hooks and checks

### Layer 3: Code Review & Static Analysis
- Linting rules for {{TECH_STACK}}
- SAST tools configuration
- Code complexity thresholds
- Test code review checklist
- Automated test quality metrics

### Layer 4: Integration & Build
- Contract testing (consumer-driven)
- Integration test suite (fast feedback)
- Database migration testing
- Configuration validation tests

## 3. Quality Gates (CI Pipeline)
| Gate | Trigger | Criteria | Block Deploy? |
|------|---------|----------|---------------|
| Pre-commit | git commit | Lint + unit tests pass | Yes (local) |
| PR Check | Pull Request | Coverage ≥ X%, no critical issues | Yes |
| Build | Merge to main | Full unit + integration pass | Yes |
| Deploy to QA | Auto after build | Smoke tests pass | Yes |
| Release | Manual approval | All quality metrics met | Yes |

## 4. Tooling Recommendations for {{TECH_STACK}}
| Category | Tool | Purpose |
|----------|------|---------|
| Static Analysis | | |
| Unit Testing | | |
| Contract Testing | | |
| Mutation Testing | | |
| Coverage | | |
| Security (SAST) | | |

## 5. Metrics & KPIs
- Defect escape rate (target: < X%)
- Mean time to detect (MTTD)
- Test automation ratio at each level
- Build feedback time (target: < X min)
- Developer testing hours vs QA testing hours

## 6. Rollout Plan (3-6 months)
- Month 1-2: Quick wins for {{MATURITY}} level
- Month 3-4: Intermediate improvements
- Month 5-6: Advanced practices

## 7. Cultural Changes
- Developer ownership of quality
- Pairing: QA + Dev for test design
- Testing dojos and communities of practice
- Gamification of quality metrics`,
  },
  {
    id: "ts-test-automation-roi",
    title: "Test Automation ROI Calculator",
    description: "Generate a detailed ROI analysis and business case for test automation investment.",
    category: "test-strategy",
    tags: ["roi", "automation", "business-case", "cost-benefit"],
    difficulty: "intermediate",
    modelHint: "Any model",
    variables: [
      { key: "MANUAL_TC_COUNT", label: "Manual Test Cases Count", type: "select", options: ["50-100 test cases", "100-300 test cases", "300-500 test cases", "500-1000 test cases", "1000+ test cases"], default: "300-500 test cases" },
      { key: "RELEASE_FREQ", label: "Release Frequency", type: "select", options: ["Daily (CI/CD)", "Weekly", "Bi-weekly (Sprint)", "Monthly", "Quarterly"], default: "Bi-weekly (Sprint)" },
      { key: "TEAM_COST", label: "Avg QA Hourly Cost (USD)", type: "select", options: ["$25-40 (offshore)", "$40-60 (nearshore)", "$60-90 (onshore mid)", "$90-150 (onshore senior)"], default: "$60-90 (onshore mid)" },
      { key: "FRAMEWORK", label: "Target Automation Framework", type: "select", options: ["Playwright", "Cypress", "Selenium", "Appium", "API (Postman/RestAssured)"], default: "Playwright" },
    ],
    template: `Generate a detailed Test Automation ROI analysis and business case.

**Current State:** {{MANUAL_TC_COUNT}} executed {{RELEASE_FREQ}}
**Team Cost:** {{TEAM_COST}} per hour
**Target Framework:** {{FRAMEWORK}}

## 1. Current Cost Analysis (Manual Testing)

### Per Release Cycle
| Activity | Hours/Cycle | Cost/Cycle |
|----------|-------------|------------|
| Test execution | | |
| Regression testing | | |
| Environment setup | | |
| Defect retesting | | |
| Test reporting | | |
| **Total per cycle** | | |

### Annual Cost (based on {{RELEASE_FREQ}} releases)
- Total manual testing cost/year: $___

## 2. Automation Investment

### One-Time Costs
| Item | Estimated Cost |
|------|---------------|
| Framework setup & infra | |
| Tool licenses (if any) | |
| Initial script development | |
| Team training | |
| CI/CD integration | |
| **Total initial investment** | |

### Ongoing Annual Costs
| Item | Estimated Cost |
|------|---------------|
| Test maintenance (X% of suite) | |
| Infrastructure (cloud runners) | |
| Tool renewals | |
| New test development | |
| **Total annual maintenance** | |

## 3. ROI Calculation

### Benefits (Annual Savings)
| Benefit | Value |
|---------|-------|
| Regression time saved | |
| Earlier defect detection | |
| Faster release cycles | |
| Reduced manual effort | |
| Fewer production defects | |
| **Total annual benefit** | |

### ROI Formula
- **ROI = (Annual Benefits - Annual Costs) / Total Investment × 100**
- Break-even point: ___ months
- 3-year net benefit: $___

## 4. Non-Financial Benefits
- Faster feedback loops
- Improved test coverage
- Team morale (less repetitive work)
- Compliance and audit trail
- Scalability for {{RELEASE_FREQ}} releases

## 5. Risk-Adjusted Timeline
| Quarter | Milestone | Automation % | Savings |
|---------|-----------|-------------|---------|
| Q1 | Framework + 20% coverage | | |
| Q2 | 50% coverage + CI/CD | | |
| Q3 | 75% coverage + reporting | | |
| Q4 | Optimized, 85%+ coverage | | |

## 6. Executive Summary (1-pager)
- Problem statement
- Proposed solution
- Investment required
- Expected returns
- Recommendation

Provide realistic numbers for {{MANUAL_TC_COUNT}} with {{TEAM_COST}} team rates.`,
  },
  {
    id: "ts-uat-scenarios",
    title: "UAT Scenarios & Sign-off",
    description: "Generate User Acceptance Testing scenarios with business-readable scripts and sign-off criteria.",
    category: "test-strategy",
    tags: ["uat", "acceptance", "business-testing", "sign-off"],
    difficulty: "beginner",
    modelHint: "Any model",
    variables: [
      { key: "FEATURE", label: "Feature / Epic", type: "text", default: "Customer Onboarding Flow" },
      { key: "DOMAIN", label: "Business Domain", type: "select", options: ["BFSI (Banking & Finance)", "Healthcare", "E-Commerce / Retail", "Insurance", "Telecom", "Government / Public Sector", "Education", "Manufacturing"], default: "BFSI (Banking & Finance)" },
      { key: "USER_ROLE", label: "Primary User Role", type: "text", default: "Branch Manager" },
      { key: "ACCEPTANCE_STYLE", label: "Script Style", type: "select", options: ["Business-readable (non-technical)", "Given-When-Then (BDD)", "Step-by-step with screenshots placeholders", "Checklist format"], default: "Business-readable (non-technical)" },
    ],
    template: `Generate UAT scenarios for "{{FEATURE}}" in the {{DOMAIN}} domain, written for {{USER_ROLE}} in {{ACCEPTANCE_STYLE}} format.

## UAT Overview

**Feature:** {{FEATURE}}
**Business Owner:** [Name]
**UAT Period:** [Start Date] — [End Date]
**Primary Tester:** {{USER_ROLE}}

## Entry Criteria for UAT
- [ ] All development complete and deployed to UAT environment
- [ ] System testing passed with 0 critical defects
- [ ] Test data prepared and verified
- [ ] UAT environment stable and accessible
- [ ] Training provided to business testers

---

## UAT Scenarios

### Scenario 1: Happy Path — [Primary Use Case]
**Business Objective:** [What business goal does this validate?]

| Step | Action ({{ACCEPTANCE_STYLE}}) | Expected Outcome | Pass/Fail | Notes |
|------|------|---------|-----------|-------|
| 1 | | | ☐ | |
| 2 | | | ☐ | |
| (generate 6-8 steps) |

### Scenario 2: [Alternative Flow]
(same structure)

### Scenario 3: [Business Rule Validation]
(same structure)

### Scenario 4: [Error Handling — Business Perspective]
(same structure)

### Scenario 5: [Integration with Other Systems]
(same structure)

(Generate 8-10 scenarios total covering the feature comprehensively)

---

## Business Rules Validation
| Rule # | Business Rule | Test Data | Expected Behavior | Result |
|--------|--------------|-----------|-------------------|--------|
| (identify 5-8 domain-specific business rules for {{DOMAIN}}) |

## Data Validation Points
- [ ] Data accuracy matches source system
- [ ] Calculations are correct (fees, taxes, etc.)
- [ ] Reports reflect UAT transactions
- [ ] Audit trail is complete

## UAT Defect Categorization
| Severity | Definition | Example | Block Sign-off? |
|----------|-----------|---------|----------------|
| Critical | Cannot complete business process | Payment fails | Yes |
| High | Workaround exists but painful | Incorrect calculation | Yes |
| Medium | Cosmetic or minor impact | Wrong label | No |
| Low | Enhancement request | Nice-to-have | No |

## Sign-Off Criteria
- [ ] All critical/high scenarios pass
- [ ] No open Critical or High defects
- [ ] Business rules validated and correct
- [ ] {{USER_ROLE}} confirms usability acceptable
- [ ] Data migration verified (if applicable)
- [ ] Training materials reviewed and approved

## Sign-Off Form
| Stakeholder | Role | Decision | Date | Signature |
|-------------|------|----------|------|-----------|
| | {{USER_ROLE}} | ☐ Approved ☐ Conditional ☐ Rejected | | |
| | Business Owner | ☐ Approved ☐ Conditional ☐ Rejected | | |
| | IT Manager | ☐ Approved ☐ Conditional ☐ Rejected | | |`,
  },
];
