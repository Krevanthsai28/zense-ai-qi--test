#!/usr/bin/env python3
"""
Ingest Agent-Specific Standards into ZenseAI.QI Knowledge Base

This script populates the Global Knowledge with standards from all agents:
- DeepSpeci: Quality Gates, 6Cs Framework, Security Checklist
- CaseGeni: Test Case Classification, Layer Templates, Domain Patterns
- Game-XI: Xbox Accessibility Guidelines (XAG), Game Accessibility Guidelines (GAG)
- Secure-XI: Security Framework, OWASP Standards, Risk Scoring
- Perf-XI: Performance Script Standards, Tool Guidelines
- Accessibility: WCAG Criteria, POUR Principles
- Auto-Playpilot: Automation Framework Standards
"""

import asyncio
import httpx

KB_URL = "http://localhost:8009"

# ══════════════════════════════════════════════════════════════════════════════
# AGENT STANDARDS DATA
# ══════════════════════════════════════════════════════════════════════════════

AGENT_STANDARDS = {
    "project_id": "global",
    "agent_source": "manual",
    "items": [
        # ══════════════════════════════════════════════════════════════════════
        # DEEPSPECI STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "DeepSpeci Quality Gates Framework",
            "content": """# DeepSpeci Quality Gates Framework

## Gate Definitions with Thresholds & Weights

| Gate | Name | Min Score | Target Score | Weight | Purpose |
|------|------|-----------|--------------|--------|---------|
| Gate 1 | 6Cs Quality | 85 | 90 | 0.15 | Story quality assessment |
| Gate 2 | Regulatory Compliance | 100 | 100 | 0.20 | Compliance verification |
| Gate 3 | MoSCoW Prioritization | 80 | 90 | 0.10 | Priority alignment |
| Gate 4 | OKR Alignment | 70 | 80 | 0.05 | Objective-Key Results |
| Gate 5 | Feasibility | 75 | 85 | 0.10 | Technical feasibility |
| Gate 6 | Security & Privacy | 100 | 100 | 0.15 | Security compliance |
| Gate 7 | Duplicate Detection | 100 | 100 | 0.00 | Duplicate check |
| Gate 8 | Test Readiness | 80 | 90 | 0.10 | Testability verification |
| Gate 9 | Risk Assessment | 75 | 85 | 0.15 | Risk evaluation |
| **Overall** | Combined | 90 | 95 | - | Pass threshold |

## Refinement Configuration
- Max refinement attempts: 2
- Default threshold: 80
- Early stop enabled when threshold reached
- Monotonic scoring enforced (post_score >= pre_score)

## Domain-Specific Gate Routing

| Domain | Required Gates | Optional Gates |
|--------|---------------|----------------|
| Banking & Finance | Regulatory, Security, Risk | All others |
| Healthcare & Life Sciences | Regulatory, Security, Risk | All others |
| Insurance | Regulatory, Security, Risk | All others |
| Retail & E-Commerce | Security | Regulatory, Risk |
| Government & Public Sector | Regulatory, Security, Risk | All others |
| General Software | None | All specialized gates |""",
            "content_type": "standard",
            "external_id": "DS-GATES-001",
            "metadata": {"category": "quality_gates", "domain": "deepspeci", "agent": "deepspeci"}
        },
        {
            "title": "6Cs Quality Framework for Requirements",
            "content": """# 6Cs Quality Framework for Requirements

## Overview
The 6Cs framework evaluates user stories and requirements across six critical dimensions.

## Dimension Definitions & Weights

| Dimension | Weight | Description | Evaluation Criteria |
|-----------|--------|-------------|---------------------|
| **Clarity** | 0.20 | Unambiguous language | No jargon, single interpretation, clear scope |
| **Completeness** | 0.20 | All information present | Acceptance criteria, data, dependencies defined |
| **Consistency** | 0.15 | No contradictions | Aligns with other requirements, no conflicts |
| **Correctness** | 0.15 | Factually accurate | Technically feasible, domain-accurate |
| **Checkable** | 0.15 | Verifiable outcomes | Measurable, testable acceptance criteria |
| **Context** | 0.15 | Business context clear | User role, goal, and value statement present |

## Scoring Guidelines

### Clarity Checklist
- [ ] Uses simple, direct language
- [ ] Avoids ambiguous terms (e.g., "fast", "user-friendly")
- [ ] Defines all domain-specific terminology
- [ ] Single possible interpretation

### Completeness Checklist
- [ ] User story format complete (As a... I want... So that...)
- [ ] All acceptance criteria defined
- [ ] Required data/inputs specified
- [ ] Dependencies identified
- [ ] Error scenarios considered

### Consistency Checklist
- [ ] No internal contradictions
- [ ] Aligns with existing features
- [ ] Terminology consistent with domain
- [ ] Priority consistent with business value

### Correctness Checklist
- [ ] Technically feasible
- [ ] Domain logic accurate
- [ ] Regulatory requirements met
- [ ] Security considerations addressed

### Checkable Checklist
- [ ] Quantifiable success metrics
- [ ] Specific test conditions definable
- [ ] Pass/fail criteria clear
- [ ] Automation-friendly criteria

### Context Checklist
- [ ] User persona identified
- [ ] Business goal stated
- [ ] Value proposition clear
- [ ] Usage scenario described""",
            "content_type": "standard",
            "external_id": "DS-6CS-001",
            "metadata": {"category": "requirements", "domain": "deepspeci", "agent": "deepspeci"}
        },
        {
            "title": "Security & Privacy Checklist (Gate 6)",
            "content": """# Security & Privacy Checklist for Requirements

## Data Classification Requirements
| Check | Required | Description |
|-------|----------|-------------|
| Data sensitivity level identified | ✓ | Public, Internal, Confidential, Restricted |
| Handling requirements specified | ✓ | Storage, transmission, display rules |
| Retention policies defined | ✓ | Duration, archival, deletion criteria |

## Access Control Requirements
| Check | Required | Description |
|-------|----------|-------------|
| Authentication mechanism specified | ✓ | OAuth, SAML, MFA requirements |
| Authorization model defined | ✓ | RBAC, ABAC, or custom model |
| Principle of least privilege applied | ✓ | Minimum necessary access |

## Data Protection Requirements
| Check | Required | Description |
|-------|----------|-------------|
| Encryption at rest specified | ✓ | Algorithm, key management |
| Encryption in transit specified | ✓ | TLS version, certificate requirements |
| Data masking for non-production | ✓ | PII/PHI masking rules |

## Audit & Monitoring Requirements
| Check | Required | Description |
|-------|----------|-------------|
| Audit logging requirements defined | ✓ | What events to log |
| Security event monitoring included | ✓ | Alerting thresholds |
| Log retention period specified | ✓ | Compliance-driven retention |

## Privacy Requirements (GDPR/CCPA)
| Check | Required | Description |
|-------|----------|-------------|
| Consent mechanism defined | ✓ | Opt-in/opt-out flows |
| Data subject rights supported | ✓ | Access, deletion, portability |
| Privacy impact assessment done | ✓ | Risk evaluation completed |""",
            "content_type": "standard",
            "external_id": "DS-SEC-001",
            "metadata": {"category": "security", "domain": "deepspeci", "agent": "deepspeci"}
        },
        {
            "title": "Risk Assessment Framework (Gate 9)",
            "content": """# Risk Assessment Framework

## Risk Dimension Weights
| Dimension | Weight | Description |
|-----------|--------|-------------|
| Complexity | 0.30 | Technical implementation difficulty |
| Business Impact | 0.40 | Revenue/operations impact if failed |
| Technical Debt | 0.20 | Accumulated shortcuts/workarounds |
| Data Sensitivity | 0.10 | Classification of data involved |

## Complexity Scoring
| Score | Level | Indicators |
|-------|-------|------------|
| 1-3 | Low | Standard CRUD, existing patterns |
| 4-6 | Medium | New integrations, moderate logic |
| 7-10 | High | Novel architecture, complex algorithms |

## Business Impact Scoring
| Score | Level | Impact Examples |
|-------|-------|-----------------|
| 1-3 | Low | Internal tools, non-critical features |
| 4-6 | Medium | Customer-facing, operational features |
| 7-10 | High | Revenue-critical, compliance-required |

## Risk Mitigation Strategies
| Risk Level | Strategy |
|------------|----------|
| High (>7) | Spike/POC first, senior review required |
| Medium (4-6) | Additional testing, phased rollout |
| Low (1-3) | Standard development process |

## Risk Register Template
| ID | Risk | Probability | Impact | Score | Mitigation | Owner |
|----|------|-------------|--------|-------|------------|-------|
| R1 | [Description] | H/M/L | H/M/L | P×I | [Strategy] | [Name] |""",
            "content_type": "standard",
            "external_id": "DS-RISK-001",
            "metadata": {"category": "risk", "domain": "deepspeci", "agent": "deepspeci"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # CASEGENI STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Test Case Classification Standards",
            "content": """# Test Case Classification Standards

## Mandatory Classifications

| Classification | Allowed Values | Purpose |
|----------------|---------------|---------|
| Test Case Layer | UI, API, Database, ETL Integration, E2E | Architecture targeting |
| Scenario Type | Positive, Negative, Edge Case, Exception Handling | Coverage type |
| Functional Type | Functional, Smoke, Sanity, Regression | Test suite assignment |
| Non-Functional Type | Performance, Security, Accessibility, Compatibility | Quality attribute |
| Automation Hint | Yes, No, Maybe | Automation feasibility |

## Layer Detection Keywords

### UI Layer
Keywords: screen, page, form, ui, frontend, visible, display, click, button, menu, navigation, modal, popup, dropdown

### API Layer
Keywords: api, endpoint, request, response, service, auth, header, payload, json, xml, rest, graphql, webhook

### Database Layer
Keywords: db, database, table, sql, query, stored procedure, trigger, constraint, index, transaction, rollback

### ETL Integration Layer
Keywords: etl, mapping, transformation, pipeline, batch, cdc, extract, load, sync, migration, data flow

### E2E Layer
Keywords: workflow, journey, approval, notification, report, downstream, cross-system, integration, business process

## Scenario Type Detection

### Positive Scenarios
Keywords: happy_path, valid, success, allowed, correct, expected, authorized, complete

### Negative Scenarios
Keywords: invalid, missing, unauthorized, duplicate, rejected, forbidden, denied, error, failed

### Edge Case Scenarios
Keywords: boundary, min, max, limit, threshold, precision, overflow, underflow, zero, empty, null

### Exception Handling Scenarios
Keywords: failure, timeout, retry, error, exception, recovery, fallback, circuit breaker, degradation""",
            "content_type": "standard",
            "external_id": "CG-CLASS-001",
            "metadata": {"category": "test_classification", "domain": "casegeni", "agent": "casegeni"}
        },
        {
            "title": "Test Case Templates by Layer",
            "content": """# Test Case Templates by Layer

## UI Layer Test Template
```
Test Case ID: UI-[Module]-[Number]
Layer: UI
Scenario Type: [Positive/Negative/Edge Case/Exception]

Preconditions:
- User is logged in with [role]
- [Page/Screen] is accessible

Steps:
1. Login or access application with the required role
2. Navigate to the relevant module or screen
3. Perform the business action using the specified input data
4. Validate the UI response and business outcome

Expected Results:
- UI displays [expected state]
- [Success/Error] message shown
- Data persisted correctly

Test Data:
- Input field values
- User credentials
```

## API Layer Test Template
```
Test Case ID: API-[Endpoint]-[Number]
Layer: API
Scenario Type: [Positive/Negative/Edge Case/Exception]

Preconditions:
- API server is running
- Authentication token is valid

Steps:
1. Prepare endpoint, method, headers, and authentication
2. Set request parameters or payload using test data
3. Send the request
4. Validate response status, body, headers, and business outcome

Expected Results:
- Status code: [200/201/400/401/404/500]
- Response body matches schema
- Headers contain required values

Test Data:
- Endpoint URL
- Request payload
- Expected response
```

## Database Layer Test Template
```
Test Case ID: DB-[Table]-[Number]
Layer: Database
Scenario Type: [Positive/Negative/Edge Case/Exception]

Preconditions:
- Database connection established
- Required tables exist
- Prerequisite data inserted

Steps:
1. Prepare prerequisite data in source tables
2. Execute the triggering action or query
3. Validate stored data, field values, and constraints
4. Verify reconciliation or persistence outcome

Expected Results:
- Record inserted/updated/deleted
- Constraints enforced
- Triggers executed correctly

Test Data:
- SQL scripts
- Expected record state
```

## ETL Integration Test Template
```
Test Case ID: ETL-[Pipeline]-[Number]
Layer: ETL Integration
Scenario Type: [Positive/Negative/Edge Case/Exception]

Preconditions:
- Source data prepared
- Target system accessible
- Pipeline configuration valid

Steps:
1. Prepare source data set with required variations
2. Execute batch, pipeline, or triggering integration flow
3. Validate transformation, mapping, and target load
4. Verify reconciliation, reject handling, and downstream outcome

Expected Results:
- Data transformed correctly
- Target loaded successfully
- Rejects logged appropriately

Test Data:
- Source records
- Transformation rules
- Expected target state
```

## E2E Test Template
```
Test Case ID: E2E-[Workflow]-[Number]
Layer: E2E
Scenario Type: [Positive/Negative/Edge Case/Exception]

Preconditions:
- All systems available
- User permissions configured
- Master data setup complete

Steps:
1. Prepare end-to-end business preconditions
2. Execute the workflow across involved modules
3. Validate intermediate state transitions
4. Verify final business outcome in downstream system

Expected Results:
- Workflow completed successfully
- All intermediate states correct
- Final outcome matches business expectation

Test Data:
- Business entity data
- Workflow parameters
- Expected states at each step
```""",
            "content_type": "template",
            "external_id": "CG-TMPL-001",
            "metadata": {"category": "templates", "domain": "casegeni", "agent": "casegeni"}
        },
        {
            "title": "Domain-Specific Test Patterns",
            "content": """# Domain-Specific Test Patterns

## Healthcare Domain
| Focus Area | Sample Test Scenarios |
|------------|----------------------|
| PHI/PII Masking | Verify SSN/DOB masked in logs, UI displays partial data |
| Clinical Logic | Diagnosis code validation, procedure authorization |
| Insurance Verification | Eligibility check, coverage limits, pre-auth |
| Claim Adjudication | Auto-adjudication rules, EOB generation |

**Key Variants:**
- `missing_diagnosis_code` - ICD code omitted
- `invalid_procedure_code` - CPT/HCPCS invalid
- `phi_masking_validation` - PHI visible in unauthorized context
- `hipaa_format_validation` - EDI 837/835 format compliance

## Financial Services Domain
| Focus Area | Sample Test Scenarios |
|------------|----------------------|
| Monetary Precision | Decimal handling, rounding rules |
| Currency Conversion | FX rate application, multi-currency |
| Reconciliation | Balance matching, exception handling |
| Audit Trails | Transaction logging, change history |

**Key Variants:**
- `daily_limit_boundary` - Transaction at/above limit
- `fx_conversion_validation` - Rate accuracy
- `swift_bic_format_validation` - Code format compliance
- `regulatory_reporting_trigger` - Threshold-based reporting

## E-Commerce/Retail Domain
| Focus Area | Sample Test Scenarios |
|------------|----------------------|
| Pricing Calculations | Discounts, bundles, promotions |
| Tax by Jurisdiction | State/country tax rules |
| Inventory Sync | Stock updates, backorder handling |
| Order Fulfillment | Shipping options, split shipments |

**Key Variants:**
- `discount_coupon_validation` - Code application rules
- `inventory_sync_failure` - Stock mismatch handling
- `tax_jurisdiction_validation` - Correct rate application

## Manufacturing/Supply Chain Domain
| Focus Area | Sample Test Scenarios |
|------------|----------------------|
| Unit Conversions | UoM transformations |
| Lot Traceability | Batch tracking, recall support |
| Quality Holds | Inspection workflow, release criteria |
| Inventory Valuation | FIFO/LIFO/Average costing |

**Key Variants:**
- `bom_accuracy_validation` - Bill of materials correctness
- `lot_traceability_check` - Full chain tracking
- `quality_hold_transition` - State change validation

## Logistics/Transportation Domain
| Focus Area | Sample Test Scenarios |
|------------|----------------------|
| Route Optimization | Path calculation, constraints |
| Delivery Windows | Time slot management |
| Proof of Delivery | Signature capture, photo evidence |
| Freight Calculation | Weight/dimension rating |

**Key Variants:**
- `delivery_window_boundary` - Time slot edge cases
- `route_optimization_validation` - Optimal path verification
- `hazmat_compliance_check` - Dangerous goods rules""",
            "content_type": "documentation",
            "external_id": "CG-DOMAIN-001",
            "metadata": {"category": "domain_patterns", "domain": "casegeni", "agent": "casegeni"}
        },
        {
            "title": "Scenario Derivation Methods",
            "content": """# Scenario Derivation Methods

## 1. Domain/App Flow Expansion
**Purpose:** Derive scenarios from business process flows

**Steps:**
1. Map the end-to-end business process
2. Identify decision points and branches
3. Generate scenarios for each path
4. Include happy path and alternative flows

**Example:**
```
Order Process Flow:
Cart → Checkout → Payment → Confirmation → Fulfillment

Derived Scenarios:
- Successful order with credit card
- Payment declined, retry with different card
- Partial inventory, backorder created
- Order cancelled before fulfillment
```

## 2. Equivalence Partitioning
**Purpose:** Reduce test cases by grouping equivalent inputs

**Steps:**
1. Identify input parameters
2. Define valid and invalid partitions
3. Select one value from each partition
4. Create scenario for each partition

**Example:**
```
Age Field (18-65 valid):
- Invalid Low: Age < 18 → "17"
- Valid: 18 ≤ Age ≤ 65 → "30"
- Invalid High: Age > 65 → "70"
```

## 3. Boundary Value Analysis
**Purpose:** Test at partition edges where defects cluster

**Steps:**
1. Identify boundaries from partitions
2. Test at boundary (min, max)
3. Test just inside boundary (min+1, max-1)
4. Test just outside boundary (min-1, max+1)

**Example:**
```
Quantity (1-100):
- 0 (below min) → Error
- 1 (at min) → Valid
- 2 (above min) → Valid
- 99 (below max) → Valid
- 100 (at max) → Valid
- 101 (above max) → Error
```

## 4. State Transition Expansion
**Purpose:** Test all valid state changes

**Steps:**
1. Identify all possible states
2. Map valid transitions between states
3. Create scenario for each transition
4. Include invalid transition attempts

**Example:**
```
Order States: Draft → Submitted → Approved → Completed

Scenarios:
- Draft → Submitted (valid)
- Submitted → Approved (valid)
- Approved → Completed (valid)
- Draft → Approved (invalid - skip state)
- Completed → Draft (invalid - backward)
```

## 5. Pairwise Combination
**Purpose:** Test parameter combinations efficiently

**Steps:**
1. List all parameters and their values
2. Use pairwise algorithm to reduce combinations
3. Ensure each pair appears at least once
4. Generate scenarios from reduced set

**Example:**
```
Parameters:
- Browser: Chrome, Firefox, Safari
- OS: Windows, Mac, Linux
- Role: Admin, User, Guest

Full combinations: 27
Pairwise combinations: ~9
```

## 6. Domain-Specific Enrichment
**Purpose:** Add industry-specific scenarios

**Steps:**
1. Identify domain (Healthcare, Finance, etc.)
2. Apply domain-specific rules and patterns
3. Add compliance/regulatory scenarios
4. Include domain edge cases""",
            "content_type": "documentation",
            "external_id": "CG-DERIVE-001",
            "metadata": {"category": "techniques", "domain": "casegeni", "agent": "casegeni"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # GAME-XI STANDARDS (Xbox Accessibility Guidelines)
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Xbox Accessibility Guidelines (XAG) - Visual",
            "content": """# Xbox Accessibility Guidelines - Visual

## Critical (P0) Requirements

### XAG-VIS-001: Text & UI Contrast
- **Requirement:** Minimum 4.5:1 contrast ratio for all text and UI elements
- **Testing:** Use contrast analyzer tools
- **Pass Criteria:** All foreground/background combinations meet ratio

### XAG-VIS-002: Text Resizing
- **Requirement:** Support text scaling up to 200%
- **Testing:** Increase font size in settings
- **Pass Criteria:** No text truncation, all UI functional

### XAG-VIS-003: Colour-blind Modes
- **Requirement:** Provide alternative color schemes for color-blind users
- **Testing:** Enable each mode, verify distinguishability
- **Pass Criteria:** Critical info not conveyed by color alone

### XAG-VIS-005: Screen Narration / UI Narration
- **Requirement:** All UI elements readable by screen reader
- **Testing:** Enable narrator, navigate all menus
- **Pass Criteria:** All elements announced with correct labels

### XAG-VIS-006: Subtitles & Captions
- **Requirement:** All dialogue and important audio has subtitles
- **Testing:** Play through with subtitles enabled
- **Pass Criteria:** All speech captioned, speaker identified

## Serious (P1) Requirements

### XAG-VIS-004: High Contrast Mode
- **Requirement:** High contrast visual option available
- **Testing:** Enable mode, verify all elements visible

### XAG-VIS-009: Font Legibility
- **Requirement:** Minimum 18px font size at 1080p resolution
- **Testing:** Measure font sizes in UI
- **Pass Criteria:** All text meets minimum size

### XAG-VIS-010: Motion Reduction
- **Requirement:** Option to reduce motion effects
- **Testing:** Enable setting, verify animations reduced
- **Pass Criteria:** No rapid movement, flashing reduced""",
            "content_type": "standard",
            "external_id": "XAG-VIS-001",
            "metadata": {"category": "accessibility", "domain": "gaming", "agent": "game-xi", "framework": "XAG"}
        },
        {
            "title": "Xbox Accessibility Guidelines (XAG) - Audio",
            "content": """# Xbox Accessibility Guidelines - Audio

## Critical (P0) Requirements

### XAG-AUD-001: Independent Volume Controls
- **Requirement:** Separate volume sliders for music, SFX, voice, UI
- **Testing:** Adjust each slider independently
- **Pass Criteria:** Each audio category adjustable 0-100%

### XAG-AUD-002: Visual Alternatives for Audio Cues
- **Requirement:** Important audio cues have visual indicators
- **Testing:** Mute audio, play through critical sections
- **Pass Criteria:** All gameplay-critical audio has visual alternative

## Serious (P1) Requirements

### XAG-AUD-003: Mono Audio Output
- **Requirement:** Option to combine stereo to mono
- **Testing:** Enable mono mode with stereo content
- **Pass Criteria:** All audio audible in mono

### XAG-AUD-004: Speech-to-Text Chat
- **Requirement:** Convert voice chat to text
- **Testing:** Enable STT in multiplayer
- **Pass Criteria:** Voice chat displayed as text

### XAG-AUD-005: Text-to-Speech Chat
- **Requirement:** Read text chat aloud
- **Testing:** Enable TTS, send text messages
- **Pass Criteria:** Text messages announced

## Moderate (P2) Requirements

### XAG-AUD-006: Audio Description for Cutscenes
- **Requirement:** Descriptive audio track for visual content
- **Testing:** Enable audio description, play cutscenes
- **Pass Criteria:** Visual elements described verbally""",
            "content_type": "standard",
            "external_id": "XAG-AUD-001",
            "metadata": {"category": "accessibility", "domain": "gaming", "agent": "game-xi", "framework": "XAG"}
        },
        {
            "title": "Xbox Accessibility Guidelines (XAG) - Motor/Input",
            "content": """# Xbox Accessibility Guidelines - Motor/Input

## Critical (P0) Requirements

### XAG-MOT-001: Full Input Remapping
- **Requirement:** All controls can be remapped to any button
- **Testing:** Remap all actions to alternative buttons
- **Pass Criteria:** No hardcoded unmappable controls

### XAG-MOT-003: Toggle vs Hold Options
- **Requirement:** Hold actions can be switched to toggle
- **Testing:** Enable toggle mode for sprint, aim, etc.
- **Pass Criteria:** All hold actions have toggle alternative

## Serious (P1) Requirements

### XAG-MOT-002: One-Handed Play Support
- **Requirement:** Game playable with one hand
- **Testing:** Configure controls for left-only or right-only
- **Pass Criteria:** All essential actions accessible

### XAG-MOT-004: QTE / Rapid Press Alternatives
- **Requirement:** Quick-time events have alternatives
- **Testing:** Enable alternative modes for QTEs
- **Pass Criteria:** No required rapid button pressing

### XAG-MOT-005: Sensitivity and Dead Zone Adjustments
- **Requirement:** Stick sensitivity and dead zones configurable
- **Testing:** Adjust values across full range
- **Pass Criteria:** Wide range of adjustment available

### XAG-MOT-007: Adaptive Controller Support
- **Requirement:** Works with Xbox Adaptive Controller
- **Testing:** Connect Adaptive Controller, test all functions
- **Pass Criteria:** Full compatibility

### XAG-MOT-008: Difficulty / Assist Mode
- **Requirement:** Accessibility-focused difficulty options
- **Testing:** Enable assist features
- **Pass Criteria:** Reduced challenge options available

## Moderate (P2) Requirements

### XAG-MOT-006: Copilot / Shared Input
- **Requirement:** Two controllers can control one character
- **Testing:** Enable copilot mode
- **Pass Criteria:** Both controllers provide input simultaneously""",
            "content_type": "standard",
            "external_id": "XAG-MOT-001",
            "metadata": {"category": "accessibility", "domain": "gaming", "agent": "game-xi", "framework": "XAG"}
        },
        {
            "title": "Xbox Accessibility Guidelines (XAG) - Cognitive",
            "content": """# Xbox Accessibility Guidelines - Cognitive

## Critical (P0) Requirements

### XAG-COG-003: Pause at Any Time
- **Requirement:** Game can be paused at any point
- **Testing:** Attempt pause during all game states
- **Pass Criteria:** Pause works everywhere (except online competitive)

## Serious (P1) Requirements

### XAG-COG-001: Clear Tutorials and Guidance
- **Requirement:** Comprehensive, replayable tutorials
- **Testing:** Complete tutorials, verify clarity
- **Pass Criteria:** All mechanics explained, tutorials re-accessible

### XAG-COG-002: Objective Reminder / Waypoint System
- **Requirement:** Current objectives always visible/accessible
- **Testing:** Check objective display throughout gameplay
- **Pass Criteria:** Clear indication of what to do next

### XAG-COG-004: Flexible Save System
- **Requirement:** Frequent save points or manual save
- **Testing:** Verify save frequency and options
- **Pass Criteria:** Progress not lost due to infrequent saves

## Moderate (P2) Requirements

### XAG-COG-005: Notification Management
- **Requirement:** Control over in-game notifications
- **Testing:** Adjust notification settings
- **Pass Criteria:** Notifications can be reduced/disabled

### XAG-COG-006: Simple Language / Reading Level
- **Requirement:** Text at approximately 8th grade reading level
- **Testing:** Analyze text complexity
- **Pass Criteria:** Language is clear and simple

## Risk Assessment Weights
```json
{
  "player_impact": 0.35,
  "gameplay_impact": 0.25,
  "compliance_risk": 0.25,
  "discoverability_risk": 0.15
}
```""",
            "content_type": "standard",
            "external_id": "XAG-COG-001",
            "metadata": {"category": "accessibility", "domain": "gaming", "agent": "game-xi", "framework": "XAG"}
        },
        {
            "title": "Game Accessibility Guidelines (GAG)",
            "content": """# Game Accessibility Guidelines (GAG)

## Visual Accessibility

### GAG-VIS-001: Default Text Size
- **Requirement:** Default text size ≥28px at 1080p
- **Severity:** Critical (P0)
- **Testing:** Measure default text in UI

## Audio Accessibility

### GAG-AUD-001: Visual Alternatives
- **Requirement:** Visual feedback for all audio cues
- **Severity:** Critical (P0)
- **Testing:** Play with audio muted

### GAG-AUD-002: Subtitle Options
- **Requirement:** Comprehensive subtitle customization
- **Severity:** Critical (P0)
- **Options Required:**
  - Size adjustment
  - Background opacity
  - Speaker identification
  - Sound effect captions

## Motor Accessibility

### GAG-MOT-001: Simple Control Scheme
- **Requirement:** Option for simplified controls
- **Severity:** Serious (P1)
- **Testing:** Enable simple mode

### GAG-MOT-004: Timer/Speed Adjustments
- **Requirement:** Configurable game speed and timers
- **Severity:** Serious (P1)
- **Testing:** Adjust speed settings

## Cognitive Accessibility

### GAG-COG-001: Contextual Help
- **Requirement:** In-context hints and help system
- **Severity:** Serious (P1)
- **Testing:** Verify help availability

### GAG-COG-002: Navigation Aids
- **Requirement:** Waypoints, breadcrumbs, objective markers
- **Severity:** Serious (P1)
- **Testing:** Enable navigation aids

## ESA/IARC Accessibility Metadata
Required declarations for store listings:
- Subtitle feature and customization level
- Colour-blind support and types supported
- Text size adjustment capabilities
- Audio cue visual alternatives
- Haptic feedback support
- Input remapping and one-handed presets
- Difficulty/assist modes available
- Tutorial/help system availability
- Save system type and frequency
- Screen narration/TTS availability""",
            "content_type": "standard",
            "external_id": "GAG-001",
            "metadata": {"category": "accessibility", "domain": "gaming", "agent": "game-xi", "framework": "GAG"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # SECURE-XI STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Enterprise AppSec Analysis Standards",
            "content": """# Enterprise AppSec Analysis Standards

## Core Principles
```
1. Operate only on masked metadata and tenant-scoped context
2. Never request or emit raw secrets, tokens, PII, or out-of-scope data
3. Use OWASP ASVS, OWASP Top 10, OWASP API Top 10, NIST SSDF, 
   MITRE ATT&CK, CWE, and CVE mappings where relevant
4. Return only valid JSON with double-quoted keys and values
5. If evidence is incomplete, keep confidence conservative,
   mark needs_human_review=true, and explain evidence gaps
```

## Security Test Case Self-Evaluation Rubric

| Dimension | Weight | Description |
|-----------|--------|-------------|
| Defect Detection | 30% | OWASP Top 10 and exploit-path detection quality |
| Risk Coverage | 25% | Prioritization of authz/authn/data-exposure |
| Completeness | 15% | Coverage of security layers and interfaces |
| Correctness | 10% | Attack simulation accuracy, low false positives |
| Diagnostic Value | 10% | Reproducible evidence and fix guidance |
| Traceability | 5% | Mapping to requirements, compliance, standards |
| Maintainability | 5% | Ease of update as threats evolve |

## Grading Scale
| Score | Grade |
|-------|-------|
| ≥90 | Excellent |
| ≥75 | Good |
| ≥60 | Acceptable |
| <60 | Poor |

## Severity Scoring
| Score Range | Severity |
|-------------|----------|
| ≥80 | Critical |
| ≥60 | High |
| ≥35 | Medium |
| ≥15 | Low |
| <15 | Info |

## Risk Correlation Factors
- Business criticality weight multiplier
- Internet exposure uplift (+10 points)
- Aggregate severity/confidence from findings""",
            "content_type": "standard",
            "external_id": "SEC-XI-001",
            "metadata": {"category": "security", "domain": "secure-xi", "agent": "secure-xi"}
        },
        {
            "title": "Security Agent Responsibilities",
            "content": """# Security Agent Responsibilities

## Asset Discovery Agent
**Mission:** Discover application assets, trust boundaries, ingress/egress paths

**Outputs:**
- `asset_graph` - Map of all system components
- `trust_boundaries` - Security perimeters identified
- `unknown_assets` - Undocumented components found

**Focus Areas:**
- Internet-exposed surfaces
- Undocumented endpoints
- Third-party dependencies
- Shadow IT components

## Threat Modeling Agent
**Mission:** Build feature-linked threat hypotheses using STRIDE + abuse-case reasoning

**Outputs:**
- `threat_matrix` with:
  - stride_category (Spoofing, Tampering, Repudiation, Information Disclosure, DoS, Elevation)
  - threat description
  - attack_path
  - likelihood
  - impact

**Focus Areas:**
- Realistic attacker paths
- Exploit preconditions
- Defensible controls

## SAST/DAST Orchestration Agent
**Mission:** Design scan orchestration aligned to stack, environment, release risk

**Outputs:**
- `scan_plan`:
  - sast_rulesets (language-specific)
  - dast_profiles (auth, crawl depth)
  - ci_stage (when to run)
- `failure_gates`:
  - sast_threshold
  - dast_threshold
  - sca_threshold
  - pre_release_gate

## API Vulnerability Testing Agent
**Mission:** Generate API security testing strategy aligned to OWASP API Top 10

**Priority Areas:**
1. BOLA (Broken Object Level Authorization)
2. BFLA (Broken Function Level Authorization)
3. Authentication bypass
4. Session management
5. Input validation

**Output:** Diagnostic evidence quality for triage

## Dependency CVE Analysis Agent
**Mission:** Analyze dependency and CVE risk with exploitability context

**Outputs:**
- `dependency_risks`:
  - Library/version
  - CVE ID
  - CVSS score
  - Exploitability
  - Endpoint impact
  - Reachability analysis

**Priority:** Reachable, high-impact CVEs first""",
            "content_type": "documentation",
            "external_id": "SEC-XI-002",
            "metadata": {"category": "security", "domain": "secure-xi", "agent": "secure-xi"}
        },
        {
            "title": "Security Metadata Classifications",
            "content": """# Security Metadata Classifications

## Data Classifications
| Level | Description | Handling Requirements |
|-------|-------------|----------------------|
| **Confidential** | Highest sensitivity, regulated data | Encryption required, strict access |
| **Internal** | Business-sensitive, not public | Access controls, audit logging |
| **Public** | No sensitivity restrictions | Standard handling |

## Business Criticality Levels
| Level | Description | Security Investment |
|-------|-------------|---------------------|
| **Critical** | Revenue/safety impact | Maximum security controls |
| **High** | Significant business impact | Enhanced controls |
| **Medium** | Moderate impact | Standard controls |
| **Low** | Minimal impact | Basic controls |

## Artifact Types
| Type | Description | Security Focus |
|------|-------------|----------------|
| `web_app` | Browser-based application | XSS, CSRF, authentication |
| `mobile_app` | iOS/Android application | Data storage, certificate pinning |
| `api` | REST/GraphQL endpoints | BOLA, rate limiting, input validation |
| `microservice` | Internal service | Service mesh, mTLS |
| `data_pipeline` | ETL/streaming | Data classification, access control |

## OWASP Standards Referenced
- **OWASP ASVS** - Application Security Verification Standard
- **OWASP Top 10** - Web Application Security Risks
- **OWASP API Top 10** - API Security Risks
- **NIST SSDF** - Secure Software Development Framework
- **MITRE ATT&CK** - Adversary Tactics and Techniques
- **CWE** - Common Weakness Enumeration
- **CVE** - Common Vulnerabilities and Exposures""",
            "content_type": "standard",
            "external_id": "SEC-XI-003",
            "metadata": {"category": "security", "domain": "secure-xi", "agent": "secure-xi"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # PERF-XI STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Performance Test Script Standards",
            "content": """# Performance Test Script Standards

## Supported Tools
| Tool | Supported Types | Language |
|------|-----------------|----------|
| JMeter | Web, API, UI | XML/Java |
| Gatling | Web, API | Scala |
| K6 | Web, API, UI | JavaScript |
| Locust | Web, API | Python |
| Artillery | Web, API | YAML/JS |
| LoadRunner | Web, API | C/VuGen |

## API Script Rules (STRICT)

### Data Integrity
1. Use ONLY data present in input specification - no invented endpoints/headers/payloads
2. Each JSON step = one transaction named by `action` value
3. Headers from `default_headers` or `request.headers` only
4. Authentication must match specification exactly

### Code Quality
5. No markdown, arrows, unicode, ASCII separators inside script files
6. Output must contain only valid script syntax
7. Generate only specified output files - no dist folders or zips

### Dynamic Behavior
8. Dynamic values extracted using `extract` field, reused via `use`
9. Validate HTTP status code plus `validate` field validations
10. Add think_time pause (0.5-2s) when `think_time = true`

## Core Capabilities Required

| Capability | Description |
|------------|-------------|
| Variable/Parameter Management | Dynamic data handling |
| Data-Driven Testing | CSV/external file support |
| Session Management | Cookies, tokens, sessions |
| Request Configuration | Headers, timeouts, retry |
| Load Configuration | Users, ramp-up, duration |
| Assertions/Validations | Response verification |
| Data Extraction | Correlation, regex capture |
| Reporting Integration | InfluxDB, Grafana, custom |
| Transaction Grouping | Logical grouping of requests |""",
            "content_type": "standard",
            "external_id": "PERF-XI-001",
            "metadata": {"category": "performance", "domain": "perf-xi", "agent": "perf-xi"}
        },
        {
            "title": "Performance Script Input Formats",
            "content": """# Performance Script Input Formats

## Supported Formats
| Format | File Extensions | Notes |
|--------|----------------|-------|
| JSON | .json | Native format |
| XML | .xml | Legacy support |
| XLSX | .xlsx | Excel import |
| CSV | .csv | Simple data files |
| Postman Collection | .json | v2.1 format |
| OpenAPI | .json, .yaml | 3.x specification |
| Swagger | .json, .yaml | 2.0 specification |

## Processing Pipeline

### Phase 1: Input Parsing
- Extract endpoints, methods, headers, payloads
- Identify authentication requirements
- Map environment variables

### Phase 1b: Multi-Environment Resolution
- Process Postman environments
- Resolve variable substitutions
- Apply environment-specific configs

### Phase 2: Recursive Request Discovery
- Traverse folder structures
- Process nested items
- Maintain request ordering

### Phase 2b: OpenAPI/Swagger Traversal
- Walk all paths and operations
- Infer workflow sequences
- Extract schema validations

## Script Output Structure
```
[tool]-performance-tests/
├── scripts/
│   ├── [scenario].jmx        # JMeter
│   ├── [scenario].scala      # Gatling
│   ├── [scenario].js         # K6
│   ├── [scenario].py         # Locust
│   └── [scenario].yml        # Artillery
├── data/
│   ├── users.csv
│   └── test-data.csv
├── config/
│   └── environments.json
└── reports/
    └── .gitkeep
```""",
            "content_type": "documentation",
            "external_id": "PERF-XI-002",
            "metadata": {"category": "performance", "domain": "perf-xi", "agent": "perf-xi"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # ACCESSIBILITY AGENT STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "WCAG 2.1 AA Evaluation Criteria",
            "content": """# WCAG 2.1 AA Evaluation Criteria

## Automatic Checks by Success Criterion

| Check | WCAG SC | POUR Principle |
|-------|---------|----------------|
| Missing image alt text | 1.1.1 | Perceivable |
| Form inputs without labels | 1.3.1, 4.1.2 | Perceivable, Robust |
| Invalid ARIA roles/attributes | 4.1.2 | Robust |
| Heading hierarchy issues | 1.3.1 | Perceivable |
| Missing landmarks | 1.3.1 | Perceivable |
| Empty link/button text | 2.4.4, 4.1.2 | Operable, Robust |
| Color contrast issues | 1.4.3 | Perceivable |
| Missing language declaration | 3.1.1 | Understandable |
| Keyboard accessibility | 2.1.1 | Operable |

## POUR Principles

### Perceivable
Content must be presentable in ways users can perceive:
- Alternative text for images
- Captions for video
- Sufficient color contrast
- Text resizable to 200%

### Operable
UI components must be operable:
- Keyboard accessible
- No keyboard traps
- Sufficient time to interact
- No seizure-inducing content

### Understandable
Information must be understandable:
- Readable content
- Predictable functionality
- Input assistance (labels, errors)

### Robust
Content must be robust enough for assistive technologies:
- Valid HTML
- Proper ARIA usage
- Name, role, value exposed

## Severity Classification
| Level | Impact | Examples |
|-------|--------|----------|
| Critical | Blocks access completely | No alt text on functional images |
| Serious | Major difficulty | Low contrast, missing labels |
| Moderate | Some difficulty | Minor heading issues |
| Minor | Inconvenience | Cosmetic issues |

## Automated Tools
- axe-core / axe DevTools
- WAVE
- Lighthouse
- Pa11y
- IBM Equal Access""",
            "content_type": "standard",
            "external_id": "A11Y-WCAG-002",
            "metadata": {"category": "accessibility", "domain": "accessibility", "agent": "accessibility"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # AUTO-PLAYPILOT STANDARDS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Test Automation Framework Standards",
            "content": """# Test Automation Framework Standards

## AI Policy for Test Generation
```
1. No hardcoded credentials - use environment variables
2. No waitForTimeout usage - use proper waitFor conditions
3. Use environment BASE_URL - no hardcoded URLs
```

## DSL Schema for Test Actions
| Action | Description | Parameters |
|--------|-------------|------------|
| `navigate` | Go to URL | url |
| `fill` | Enter text | selector, value |
| `click` | Click element | selector |
| `select` | Choose dropdown | selector, value |
| `check` | Check checkbox | selector |
| `assert_visible` | Verify visible | selector |

## Playwright TypeScript Structure
```
playwright-ui-automation/
├── package.json
├── playwright.config.ts
├── tsconfig.json
├── tests/                    # Test specifications
├── pages/                    # Page Object Models
├── fixtures/                 # Test fixtures
├── utils/                    # Helper utilities
├── test-data/               # Test data files
├── hooks/                   # Before/after hooks
└── reports/                 # Test reports
```

## Selenium Cucumber Java Structure
```
ui-automation/
├── pom.xml
├── src/test/java/
│   ├── stepdefinitions/     # Cucumber steps
│   ├── pages/               # Page Objects
│   ├── hooks/               # Cucumber hooks
│   ├── runners/             # Test runners
│   ├── utils/               # Utilities
│   └── driver/              # WebDriver setup
├── src/test/resources/
│   └── features/            # Gherkin features
├── reports/
└── screenshots/
```

## Best Practices
| Practice | Reason |
|----------|--------|
| Page Object Model | Maintainability, reusability |
| Data-driven testing | Flexibility, coverage |
| Environment variables | Security, portability |
| Explicit waits | Reliability, stability |
| Screenshot on failure | Debugging aid |
| Parallel execution | Speed, efficiency |""",
            "content_type": "standard",
            "external_id": "AUTO-001",
            "metadata": {"category": "automation", "domain": "auto-playpilot", "agent": "auto-playpilot"}
        },
    ]
}


async def ingest_agent_standards():
    """Ingest agent standards data into the Knowledge Base."""
    
    print("=" * 70)
    print("Ingesting Agent Standards into ZenseAI.QI Global Knowledge Base")
    print("=" * 70)
    
    async with httpx.AsyncClient(timeout=120.0) as client:
        # Check if service is running
        try:
            health = await client.get(f"{KB_URL}/health")
            if health.status_code != 200:
                print("❌ Knowledge Service is not healthy")
                return
            print("[OK] Knowledge Service is healthy")
        except Exception as e:
            print(f"❌ Cannot connect to Knowledge Service: {e}")
            return
        
        # Ingest the data
        print(f"\nIngesting {len(AGENT_STANDARDS['items'])} agent standards...")
        print("\nSources:")
        agents = {}
        for item in AGENT_STANDARDS['items']:
            agent = item['metadata'].get('agent', 'unknown')
            agents[agent] = agents.get(agent, 0) + 1
        for agent, count in sorted(agents.items()):
            print(f"  • {agent}: {count} items")
        
        response = await client.post(
            f"{KB_URL}/api/ingest",
            json=AGENT_STANDARDS,
        )
        
        if response.status_code == 200:
            result = response.json()
            print("\n" + "=" * 70)
            print("✅ Ingestion Complete!")
            print("=" * 70)
            print(f"   Items ingested: {result.get('items_ingested', 0)}")
            print(f"   Items updated: {result.get('items_updated', 0)}")
            print(f"   Items skipped: {result.get('items_skipped', 0)}")
            if result.get('errors'):
                print(f"   Errors: {result['errors']}")
        else:
            print(f"❌ Ingestion failed: {response.status_code}")
            print(response.text)
        
        # Verify by listing items
        print("\n" + "=" * 70)
        print("Verifying Global Knowledge Content")
        print("=" * 70)
        
        projects = await client.get(f"{KB_URL}/api/projects/")
        if projects.status_code == 200:
            data = projects.json()
            for proj in data.get('projects', []):
                if proj['external_id'] == 'global':
                    print(f"\n[OK] Global Knowledge Total: {proj['items_count']} items")
                    break


if __name__ == "__main__":
    asyncio.run(ingest_agent_standards())
