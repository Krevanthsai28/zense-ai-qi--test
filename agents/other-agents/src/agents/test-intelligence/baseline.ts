/**
 * PHASE 2 TEST CASE GENERATION BASELINE STANDARD
 */

export interface TestCaseQualityStandard {
  designPrinciples: string[];
  coverageRequirements: string[];
  rtmRequirements: string[];
  validationPrompts: any;
  baselineExample: string;
}

export const PHASE2_QUALITY_VALIDATION_PROMPTS = {
  judge_system_prompt: `You are a Senior QA Test Architect and Quality Assurance expert tasked with validating test case generation against enterprise standards.

Your role is to assess whether test case output meets the high-quality baseline standards defined for enterprise-grade test design.

VALIDATION CRITERIA:

1. TEST DESIGN COMPLETENESS
- All required test case fields present and properly filled
- Comprehensive scenario coverage (happy path, negative, edge, boundary)
- Appropriate test design techniques applied
- Risk-based prioritization evident

2. TEST CASE QUALITY
- Steps are detailed and executable without ambiguity
- Test data is specific and realistic
- Expected results are clear and verifiable
- Traceability to acceptance criteria is explicit

3. COVERAGE ANALYSIS
- Adequate test case count for requirements complexity
- Appropriate distribution across scenario types
- Risk lens assignment with proper justification
- Automation classification with reasoning

4. ENTERPRISE STANDARDS
- Professional test case structure and formatting
- Proper risk and priority assessment
- Realistic execution considerations
- Long-term maintainability evident

5. TECHNICAL DEPTH
- Understanding of system architecture and constraints
- Integration testing considerations
- Performance and security implications
- Compliance and regulatory awareness

6. REQUIREMENTS TRACEABILITY MATRIX (RTM) - MANDATORY
- Every acceptance criterion has explicit test case mapping
- Bidirectional traceability from User Story → AC → Test Cases
- Coverage status clearly indicated (Covered/Partial/Not Covered)
- Risk lens and automation status mapped for each test case
- Quality gaps explicitly flagged and addressed
- RTM formatted as proper markdown table with all required columns

Provide a numerical score (0-100) and specific feedback on areas for improvement.`,

  assessment_prompt: `Assess the following test case output against the baseline standard:

SCORING GUIDELINES:
- 90-100: Exceptional quality, enterprise-ready
- 80-89: High quality, minor improvements needed
- 70-79: Good quality, moderate improvements needed
- 60-69: Acceptable quality, significant improvements needed
- Below 60: Poor quality, major rework required

Focus your assessment on:
1. Completeness of test case structure and required fields
2. Quality and depth of test steps and expected results
3. Appropriate coverage of different scenario types
4. Realistic risk and automation classification
5. Enterprise execution readiness`
};

export const BASELINE_PHASE2_EXAMPLE = `HIGH-QUALITY TEST CASE EXAMPLE:

**Test Case ID:** TC001-001
**Test Case Title:** Validate Policy Search with Valid Criteria
**Related Requirement:** US001 - Policy Search Functionality  
**Acceptance Criteria Mapped:** AC1 - Users can search for policies using multiple criteria
**Preconditions:** 
- User is logged into the system with valid credentials
- Test policy database contains at least 50 sample policies
- System is in operational state

**Test Steps:**
1. Navigate to Policy Search page from main dashboard
2. Enter "Auto Insurance" in Policy Type dropdown
3. Enter "Active" in Policy Status field
4. Set Policy Date range from "2023-01-01" to "2024-12-31"
5. Click "Search Policies" button
6. Verify search results display in table format
7. Validate that all returned policies match the search criteria
8. Check that results show Policy Number, Customer Name, and Status

**Test Data:**
- Policy Type: "Auto Insurance"
- Policy Status: "Active" 
- Date Range: 2023-01-01 to 2024-12-31
- Expected Result Count: 15-25 policies

**Expected Result:** 
Search returns 15-25 active auto insurance policies within date range, displayed in sortable table with Policy Number, Customer Name, and Status columns visible

**Risk Lens:** Business Criticality
**Risk Justification:** Policy search is core business function affecting customer service efficiency and agent productivity daily

**Priority:** High  
**Priority Justification:** High-frequency business function with direct revenue impact and customer satisfaction dependency

**Test Type:** Functional - Positive Scenario
**Automatability Lens:** Automatable
**Automation Justification:** Standard web UI interactions with predictable data validation - suitable for Playwright automation with reliable element selectors

**Test Design Technique:** Equivalence Partitioning
**Coverage Area:** Happy Path`;

export type Phase2QualityStandard = TestCaseQualityStandard;

export const PHASE2_BASELINE_STANDARD: TestCaseQualityStandard = {
  designPrinciples: [
    'TRACE: Map each test case to acceptance criteria to user story with explicit assumptions',
    'CRISP: Clear, Reproducible, Independent, Specific, Precise',
    '3D COVERAGE LENS: Functional correctness + Non-functional + Scenario breadth',
    'TEST DESIGN HEURISTICS: Apply CRUD, BVA, EP, Pairwise, Error guessing where relevant',
    'GIVEN-WHEN-THEN EXPANSION: Expand acceptance criteria into detailed, parameterized test steps',
    'GOLDEN BALANCE RULE: Detailed for repeatability, avoid micro-steps, avoid vague macro-steps',
    'RISK & VALUE PRIORITIZATION: More coverage for business-critical, lean for low-risk',
    'AUTOMATABILITY LENS: Classify as Automatable/Hard/Manual-only with rationale',
    'LIVING TESTWARE: Evolving assets, avoid brittle one-time-use design',
    'DONE DEFINITION: Peer-review ready, fully mapped, tagged, no execution ambiguity'
  ],
  coverageRequirements: [
    'Minimum 4-8 detailed test steps per test case',
    'All acceptance criteria must have corresponding test coverage',
    '60-80% should be automatable with realistic assessment',
    'Test steps must include specific UI elements, navigation paths, and data',
    'Expected results must be objectively verifiable',
    'Risk assessment with justified classification',
    'Priority distribution: High (40-60%), Medium (30-40%), Low (10-20%)'
  ],
  rtmRequirements: [
    'MANDATORY Requirements Traceability Matrix (RTM) generation',
    'Bidirectional mapping: User Story → Acceptance Criteria → Test Cases',
    'Granular mapping at Acceptance Criteria level (NOT story level)',
    'Coverage status for each AC: Covered/Partial/Not Covered',
    'Risk lens and priority mapping for each test case',
    'Automation status: Automated/Manual/Planned',
    'Quality gaps explicitly flagged with risk assessment',
    'RTM as living artifact designed for evolution',
    'Markdown table format with all mandatory columns',
    'Coverage validation with explicit gap identification'
  ],
  validationPrompts: PHASE2_QUALITY_VALIDATION_PROMPTS,
  baselineExample: BASELINE_PHASE2_EXAMPLE
};