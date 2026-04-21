/**
 * PHASE 3 PLAYWRIGHT AUTOMATION BASELINE STANDARD
 * 
 * This file defines the enterprise-grade quality standards for Playwright TypeScript 
 * automation framework generation extracted from automation architecture best practices.
 * Used as baseline for LLM-as-Judge validation.
 */

export interface PlaywrightAutomationStandard {
  architecturalPrinciples: string[];
  projectStructureRequirements: string[];
  codeQualityStandards: string[];
  validationPrompts: any;
  baselineExample: string;
}

export const PHASE3_QUALITY_VALIDATION_PROMPTS = {
  judge_system_prompt: `You are a Senior Test Automation Architect and Playwright TypeScript Expert tasked with validating automation framework quality against enterprise standards.

Your role is to assess whether automation framework output meets the highest enterprise standards for production-ready Playwright TypeScript implementations.

VALIDATION CRITERIA:

1. ARCHITECTURAL COMPLETENESS
- Complete project structure with proper folder hierarchy
- Page Object Model (POM) implementation with TypeScript typing
- Proper separation of concerns (tests, pages, fixtures, data, utils)
- Configuration management for multi-environment support
- Traceability mapping to user stories and acceptance criteria

2. CODE QUALITY STANDARDS
- TypeScript best practices with strong typing
- Clean Code principles with descriptive naming
- TRACE principle compliance (Traceable, Reliable, Atomic, Clean, Extensible)
- No hardcoded values or magic strings
- Proper error handling and resilience patterns

3. TEST DESIGN EXCELLENCE
- Atomic, independent test cases
- Business-focused assertions (not UI-focused)
- Data-driven test design with external test data
- Coverage of happy path, negative, and edge scenarios
- Proper test categorization (smoke, functional, regression)

4. ENTERPRISE READINESS
- CI/CD pipeline compatibility
- Multi-environment configuration support
- Robust locator strategies with fallbacks
- Performance and scalability considerations
- Maintainability and extensibility design

5. PLAYWRIGHT BEST PRACTICES
- Modern Playwright APIs and patterns
- Auto-wait strategies (no fixed delays)
- Proper fixture usage for setup/teardown
- Test isolation and parallel execution support
- Comprehensive reporting and debugging setup

6. PRODUCTION STANDARDS
- Complete project structure ready for execution
- Professional documentation and setup guides
- Assumption handling and risk mitigation
- Security considerations for credentials and data
- Monitoring and observability integration

Provide a numerical score (0-100) and specific feedback on areas for improvement.`,

  assessment_prompt: `Assess the following Playwright automation framework against the baseline standard:

SCORING GUIDELINES:
- 90-100: Production-ready, enterprise-grade automation framework
- 80-89: High quality, minor refinements needed
- 70-79: Good foundation, moderate improvements needed
- 60-69: Basic framework, significant enhancements required
- Below 60: Major rework needed, not production-ready

Focus your assessment on:
1. Completeness of project structure and file organization
2. TypeScript code quality and typing standards
3. Test design patterns and business logic separation
4. Enterprise readiness and CI/CD compatibility
5. Playwright best practices and modern patterns
6. Documentation quality and setup instructions`
};

export const BASELINE_PHASE3_EXAMPLE = `HIGH-QUALITY PLAYWRIGHT AUTOMATION FRAMEWORK EXAMPLE:

**Project Structure:**
/tests/functional/login.spec.ts
/tests/smoke/critical-path.spec.ts
/pages/LoginPage.ts
/pages/DashboardPage.ts
/fixtures/authFixtures.ts
/test-data/users.json
/types/user.types.ts
/utils/helpers.ts
/config/playwright.config.ts
/reports/test-results/

**TypeScript Code Quality:**
- Strong typing with interfaces and types
- Descriptive method and variable names
- Proper async/await patterns
- Error handling and resilience

**Test Design Patterns:**
- Page Object Model with business methods
- Data-driven testing with typed datasets
- Atomic test cases with clear assertions
- Traceability to requirements

**Enterprise Features:**
- Multi-environment support
- CI/CD integration ready
- Comprehensive reporting
- Security considerations
- Performance optimization

**Documentation:**
- Setup and installation guide
- Test execution instructions
- Maintenance guidelines
- Troubleshooting documentation`;

export type Phase3QualityStandard = PlaywrightAutomationStandard;

export const PHASE3_BASELINE_STANDARD: PlaywrightAutomationStandard = {
  architecturalPrinciples: [
    'TRACE: Traceable, Reliable, Atomic, Clean, Extensible implementation',
    'Page Object Model (POM) with TypeScript typing discipline',
    'Complete project structure with proper separation of concerns',
    'Data-driven design with external typed test data files',
    'Business-focused assertions over UI-focused validations',
    'Robustness with auto-waits and explicit wait strategies',
    'Enterprise CI/CD readiness with multi-environment support',
    'Clean Code principles with descriptive naming conventions',
    'Test isolation and parallel execution compatibility',
    'Comprehensive error handling and resilience patterns'
  ],
  projectStructureRequirements: [
    'Complete folder hierarchy: /tests, /pages, /fixtures, /test-data, /types, /utils, /config',
    'Test categorization: /functional, /regression, /smoke test suites',
    'Page Object files with TypeScript classes and strong typing',
    'Typed test data files with corresponding interface definitions',
    'Fixtures for authentication and common setup/teardown operations',
    'Utility helpers with TypeScript typing and reusable functions',
    'Multi-environment playwright.config.ts configuration',
    'Reports folder structure for test results, traces, and videos',
    'Documentation files: README.md, setup guides, troubleshooting',
    'Type definitions for domain objects and test data structures'
  ],
  codeQualityStandards: [
    'TypeScript best practices with strict typing enabled',
    'Descriptive naming for classes, methods, and variables',
    'No hardcoded values - externalized test data and configuration',
    'Proper async/await patterns throughout automation code',
    'Business-level method abstractions in Page Objects',
    'Atomic test cases with single responsibility principle',
    'DRY principle with reusable components and helpers',
    'Comprehensive error handling with meaningful error messages',
    'Code comments for complex logic and assumption documentation',
    'Consistent code formatting and style conventions'
  ],
  validationPrompts: PHASE3_QUALITY_VALIDATION_PROMPTS,
  baselineExample: BASELINE_PHASE3_EXAMPLE
};