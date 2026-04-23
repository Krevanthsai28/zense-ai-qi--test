#!/usr/bin/env python3
"""
Ingest Global Knowledge into ZenseAI.QI Knowledge Base

This script populates the "Global Knowledge" project with:
- Testing standards and best practices
- Common testing patterns
- Quality metrics definitions
- Test design techniques
- Accessibility guidelines (WCAG)
- Security testing guidelines (OWASP)
- Performance testing baselines
- Common element locator patterns
"""

import asyncio
import httpx

KB_URL = "http://localhost:8009"

# ══════════════════════════════════════════════════════════════════════════════
# GLOBAL KNOWLEDGE DATA
# ══════════════════════════════════════════════════════════════════════════════

GLOBAL_KNOWLEDGE = {
    "project_id": "global",
    "agent_source": "manual",
    "items": [
        # ── Testing Standards ──────────────────────────────────────────────────
        {
            "title": "Test Case Writing Standards",
            "content": """# Test Case Writing Standards

## Structure
Every test case should include:
1. **Test Case ID**: Unique identifier (e.g., TC-MOD-001)
2. **Title**: Clear, descriptive title
3. **Priority**: Critical, High, Medium, Low
4. **Preconditions**: Setup required before execution
5. **Test Steps**: Numbered, atomic actions
6. **Expected Results**: Verifiable outcomes
7. **Test Data**: Required input data
8. **Postconditions**: Cleanup or state after test

## Naming Conventions
- Use descriptive names: `Verify_Login_With_Valid_Credentials`
- Include module prefix: `AUTH_TC_001`
- Avoid abbreviations unless standard

## Best Practices
- One test case = one scenario
- Steps should be atomic and independent
- Expected results must be measurable
- Include both positive and negative scenarios
- Document any assumptions""",
            "content_type": "standard",
            "external_id": "STD-TC-001",
            "metadata": {"category": "standards", "domain": "testing"}
        },
        {
            "title": "User Story Writing Standards (INVEST)",
            "content": """# User Story Standards - INVEST Criteria

## INVEST Principles
- **I**ndependent: Can be developed in any order
- **N**egotiable: Details can be discussed
- **V**aluable: Delivers value to users
- **E**stimable: Can be sized/estimated
- **S**mall: Fits in one sprint
- **T**estable: Has clear acceptance criteria

## Format
```
As a [type of user]
I want [goal/desire]
So that [benefit/value]
```

## Acceptance Criteria Format (Given-When-Then)
```
Given [precondition]
When [action]
Then [expected result]
```

## Examples
**Good**: "As a customer, I want to filter products by price so that I can find items within my budget"
**Bad**: "User can filter" (too vague, no value statement)

## Definition of Done
- Code complete and reviewed
- Unit tests passing (>80% coverage)
- Integration tests passing
- Documentation updated
- Acceptance criteria verified""",
            "content_type": "standard",
            "external_id": "STD-US-001",
            "metadata": {"category": "standards", "domain": "requirements"}
        },
        
        # ── Test Design Techniques ─────────────────────────────────────────────
        {
            "title": "Equivalence Partitioning Technique",
            "content": """# Equivalence Partitioning

## Definition
Divide input data into partitions (classes) where all values in a partition are expected to behave the same way.

## When to Use
- Input fields with ranges (age, quantity, price)
- Fields with specific valid/invalid formats
- Reducing test cases while maintaining coverage

## Steps
1. Identify input parameters
2. Determine valid and invalid partitions
3. Select one representative value from each partition
4. Create test cases for each partition

## Example: Age Field (18-65 valid)
| Partition | Range | Representative | Expected |
|-----------|-------|----------------|----------|
| Invalid Low | < 18 | 10 | Error |
| Valid | 18-65 | 30 | Success |
| Invalid High | > 65 | 70 | Error |
| Boundary Low | 18 | 18 | Success |
| Boundary High | 65 | 65 | Success |

## Benefits
- Reduces number of test cases
- Systematic coverage
- Identifies edge cases""",
            "content_type": "template",
            "external_id": "TECH-EP-001",
            "metadata": {"category": "technique", "domain": "test_design"}
        },
        {
            "title": "Boundary Value Analysis Technique",
            "content": """# Boundary Value Analysis (BVA)

## Definition
Test at the edges of equivalence partitions where defects are most likely to occur.

## Key Points
- Test minimum value
- Test maximum value  
- Test just below minimum (invalid)
- Test just above maximum (invalid)
- Test nominal value (middle)

## Example: Quantity Field (1-100)
| Test | Value | Expected |
|------|-------|----------|
| Below Min | 0 | Error |
| At Min | 1 | Valid |
| Above Min | 2 | Valid |
| Nominal | 50 | Valid |
| Below Max | 99 | Valid |
| At Max | 100 | Valid |
| Above Max | 101 | Error |

## Three-Point vs Two-Point BVA
- **Two-Point**: boundary, boundary+1
- **Three-Point**: boundary-1, boundary, boundary+1

## Common Boundaries
- Array indices (0, length-1, length)
- Date ranges (first day, last day of month)
- Character limits (0, max, max+1)""",
            "content_type": "template",
            "external_id": "TECH-BVA-001",
            "metadata": {"category": "technique", "domain": "test_design"}
        },
        {
            "title": "Decision Table Testing Technique",
            "content": """# Decision Table Testing

## Definition
A systematic technique for testing business logic with multiple conditions and actions.

## Structure
| Conditions | Rule 1 | Rule 2 | Rule 3 | Rule 4 |
|------------|--------|--------|--------|--------|
| Condition 1 | Y | Y | N | N |
| Condition 2 | Y | N | Y | N |
| **Actions** |  |  |  |  |
| Action 1 | X |  | X |  |
| Action 2 |  | X |  | X |

## When to Use
- Complex business rules
- Multiple conditions affecting outcomes
- Insurance/banking logic
- Discount calculations

## Example: Shipping Discount
| Conditions | R1 | R2 | R3 | R4 |
|------------|----|----|----|----|
| Order > $100 | Y | Y | N | N |
| Premium Member | Y | N | Y | N |
| **Actions** |  |  |  |  |
| Free Shipping | X | X | X |  |
| Standard Rate |  |  |  | X |
| 10% Discount | X |  |  |  |

## Benefits
- Complete coverage of combinations
- Visual representation of logic
- Easy to identify missing rules""",
            "content_type": "template",
            "external_id": "TECH-DT-001",
            "metadata": {"category": "technique", "domain": "test_design"}
        },
        
        # ── Quality Metrics ────────────────────────────────────────────────────
        {
            "title": "Test Coverage Metrics",
            "content": """# Test Coverage Metrics

## Code Coverage Types
| Metric | Description | Target |
|--------|-------------|--------|
| Line Coverage | % of code lines executed | >80% |
| Branch Coverage | % of decision branches tested | >75% |
| Function Coverage | % of functions called | >90% |
| Statement Coverage | % of statements executed | >80% |

## Requirements Coverage
- **Requirement Coverage** = (Requirements with tests / Total requirements) × 100
- Target: 100% for critical requirements

## Test Execution Metrics
| Metric | Formula |
|--------|---------|
| Pass Rate | (Passed / Total) × 100 |
| Fail Rate | (Failed / Total) × 100 |
| Block Rate | (Blocked / Total) × 100 |
| Execution Rate | (Executed / Planned) × 100 |

## Defect Metrics
| Metric | Description |
|--------|-------------|
| Defect Density | Defects per KLOC or per feature |
| Defect Removal Efficiency | Defects found before release / Total defects |
| Escaped Defects | Defects found in production |

## Quality Gates
- Unit tests: >80% coverage, 0 critical failures
- Integration: All APIs tested, <5% failure rate
- E2E: Critical paths 100% covered
- Performance: Response time <2s, throughput meets SLA""",
            "content_type": "standard",
            "external_id": "MET-COV-001",
            "metadata": {"category": "metrics", "domain": "quality"}
        },
        
        # ── WCAG Accessibility Guidelines ──────────────────────────────────────
        {
            "title": "WCAG 2.1 Accessibility Checklist",
            "content": """# WCAG 2.1 Accessibility Checklist

## Level A (Minimum)
### Perceivable
- [ ] All images have alt text
- [ ] Videos have captions
- [ ] Content is not conveyed by color alone
- [ ] Audio can be paused/stopped

### Operable
- [ ] All functionality available via keyboard
- [ ] No keyboard traps
- [ ] Skip navigation links provided
- [ ] Page titles are descriptive

### Understandable
- [ ] Language of page is defined
- [ ] Form inputs have labels
- [ ] Error messages are clear

### Robust
- [ ] Valid HTML markup
- [ ] ARIA roles used correctly

## Level AA (Recommended)
- [ ] Color contrast ratio ≥4.5:1 (text)
- [ ] Color contrast ratio ≥3:1 (large text)
- [ ] Text can be resized to 200%
- [ ] Focus indicators visible
- [ ] Consistent navigation
- [ ] Multiple ways to find content
- [ ] Headings and labels descriptive

## Common Issues
| Issue | Impact | Solution |
|-------|--------|----------|
| Missing alt text | Screen readers can't describe images | Add descriptive alt |
| Low contrast | Hard to read for low vision | Increase contrast ratio |
| No focus indicator | Keyboard users lost | Add visible focus styles |
| Missing form labels | Can't identify inputs | Associate labels with inputs |""",
            "content_type": "standard",
            "external_id": "A11Y-WCAG-001",
            "metadata": {"category": "accessibility", "domain": "wcag", "level": "AA"}
        },
        {
            "title": "Common Accessibility Test Cases",
            "content": """# Accessibility Test Cases

## Keyboard Navigation Tests
| TC | Test | Expected |
|----|------|----------|
| A11Y-KB-01 | Tab through all interactive elements | All focusable in logical order |
| A11Y-KB-02 | Press Enter/Space on buttons | Activates the button |
| A11Y-KB-03 | Escape closes modals | Modal closes, focus returns |
| A11Y-KB-04 | Arrow keys in dropdowns | Navigate options |

## Screen Reader Tests
| TC | Test | Expected |
|----|------|----------|
| A11Y-SR-01 | Images have alt text | Screen reader announces image purpose |
| A11Y-SR-02 | Form fields have labels | Label announced when focused |
| A11Y-SR-03 | Headings hierarchy | H1→H2→H3 logical structure |
| A11Y-SR-04 | Link text is descriptive | Not "click here" or "read more" |

## Visual Tests
| TC | Test | Expected |
|----|------|----------|
| A11Y-VIS-01 | Color contrast check | Ratio ≥4.5:1 for normal text |
| A11Y-VIS-02 | Zoom to 200% | Content remains usable |
| A11Y-VIS-03 | Focus indicator visible | Clear visual on keyboard focus |

## Automated Tools
- axe DevTools
- WAVE
- Lighthouse Accessibility Audit
- Pa11y""",
            "content_type": "test_scenario",
            "external_id": "A11Y-TC-001",
            "metadata": {"category": "accessibility", "domain": "testing"}
        },
        
        # ── OWASP Security Guidelines ──────────────────────────────────────────
        {
            "title": "OWASP Top 10 Security Testing Guide",
            "content": """# OWASP Top 10 (2021) Security Testing

## A01: Broken Access Control
**Test Cases:**
- Access resources without authentication
- Access other users' data by changing IDs
- Modify URL parameters to escalate privileges
- IDOR (Insecure Direct Object Reference) tests

## A02: Cryptographic Failures
**Test Cases:**
- Check for HTTPS enforcement
- Verify sensitive data encryption at rest
- Check for weak algorithms (MD5, SHA1)
- Test for exposed credentials in logs/URLs

## A03: Injection
**Test Cases:**
- SQL Injection: `' OR '1'='1`
- XSS: `<script>alert('XSS')</script>`
- Command Injection: `; ls -la`
- LDAP Injection

## A04: Insecure Design
**Test Cases:**
- Business logic bypass
- Rate limiting absence
- Missing fraud controls

## A05: Security Misconfiguration
**Test Cases:**
- Default credentials
- Unnecessary features enabled
- Error messages exposing info
- Missing security headers

## A07: Authentication Failures
**Test Cases:**
- Brute force attacks
- Session fixation
- Password policy enforcement
- MFA bypass attempts

## Security Headers to Check
```
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Content-Security-Policy: default-src 'self'
Strict-Transport-Security: max-age=31536000
```""",
            "content_type": "standard",
            "external_id": "SEC-OWASP-001",
            "metadata": {"category": "security", "domain": "owasp"}
        },
        
        # ── Performance Testing ────────────────────────────────────────────────
        {
            "title": "Performance Testing Baselines",
            "content": """# Performance Testing Baselines

## Response Time Thresholds
| Category | Target | Acceptable | Poor |
|----------|--------|------------|------|
| API Response | <200ms | <500ms | >1s |
| Page Load | <2s | <3s | >5s |
| Database Query | <100ms | <500ms | >1s |
| Search Results | <500ms | <1s | >2s |

## Load Testing Scenarios
| Scenario | Users | Duration | Success Criteria |
|----------|-------|----------|------------------|
| Baseline | 10 | 5 min | <500ms avg response |
| Normal Load | 100 | 15 min | <1s avg, 0% errors |
| Peak Load | 500 | 30 min | <2s avg, <1% errors |
| Stress Test | 1000+ | 1 hour | Identify breaking point |
| Endurance | 100 | 8 hours | No memory leaks |

## Key Metrics
| Metric | Description | Tool |
|--------|-------------|------|
| Response Time | Time for server response | JMeter, k6 |
| Throughput | Requests per second | Gatling |
| Error Rate | % of failed requests | All tools |
| CPU Usage | Server CPU utilization | Monitoring |
| Memory | Server memory usage | Monitoring |
| Concurrent Users | Simultaneous active users | Load tool |

## Performance Budget (Web)
- First Contentful Paint: <1.8s
- Largest Contentful Paint: <2.5s
- Time to Interactive: <3.8s
- Total Blocking Time: <200ms
- Cumulative Layout Shift: <0.1""",
            "content_type": "standard",
            "external_id": "PERF-BASE-001",
            "metadata": {"category": "performance", "domain": "testing"}
        },
        
        # ── Common Locator Patterns ────────────────────────────────────────────
        {
            "title": "Web Element Locator Strategies",
            "content": """# Web Element Locator Strategies

## Priority Order (Best to Worst)
1. **ID** - Fastest, most reliable
2. **data-testid** - Designed for testing
3. **name** - Good for forms
4. **CSS Selector** - Flexible, performant
5. **XPath** - Powerful but slower
6. **Link Text** - For anchors only
7. **Class Name** - Avoid if dynamic

## CSS Selector Examples
```css
/* By ID */
#submit-button

/* By class */
.btn-primary

/* By attribute */
[data-testid="login-btn"]
[type="submit"]

/* Descendant */
.form-container input[type="email"]

/* Child */
ul > li:first-child

/* Nth child */
table tr:nth-child(2) td:nth-child(3)

/* Contains text (not standard CSS) */
button:contains("Submit")
```

## XPath Examples
```xpath
// By ID
//*[@id="username"]

// By text
//button[text()="Login"]

// Contains text
//button[contains(text(), "Submit")]

// By attribute
//input[@data-testid="email-input"]

// Following sibling
//label[text()="Email"]/following-sibling::input

// Parent
//span[@class="error"]/parent::div
```

## Best Practices
- Prefer data-testid for test-specific locators
- Avoid brittle locators (index-based, full paths)
- Use relative locators when possible
- Keep locators in Page Objects, not tests""",
            "content_type": "documentation",
            "external_id": "LOC-WEB-001",
            "metadata": {"category": "locators", "domain": "automation"}
        },
        {
            "title": "API Testing Best Practices",
            "content": """# API Testing Best Practices

## Test Categories
| Category | Coverage |
|----------|----------|
| Functional | Business logic, data validation |
| Security | Auth, authorization, injection |
| Performance | Response time, load handling |
| Reliability | Error handling, retries |
| Integration | Service communication |

## HTTP Status Codes to Test
| Code | Meaning | When to Test |
|------|---------|--------------|
| 200 | OK | Successful requests |
| 201 | Created | POST creating resource |
| 204 | No Content | DELETE success |
| 400 | Bad Request | Invalid input |
| 401 | Unauthorized | Missing/invalid auth |
| 403 | Forbidden | Valid auth, no permission |
| 404 | Not Found | Non-existent resource |
| 409 | Conflict | Duplicate creation |
| 422 | Unprocessable | Validation errors |
| 500 | Server Error | Backend failures |

## Request Validation Tests
- Required fields missing
- Invalid data types
- Boundary values
- Special characters
- SQL/XSS injection attempts
- Large payloads

## Response Validation
```json
{
  "status": "Check status code",
  "headers": "Check Content-Type, Cache headers",
  "body": {
    "structure": "Matches schema",
    "data_types": "Correct types",
    "required_fields": "All present",
    "values": "Expected values"
  },
  "timing": "Within SLA"
}
```

## Authentication Tests
- Valid token → 200
- Expired token → 401
- Invalid token → 401
- Missing token → 401
- Revoked token → 401""",
            "content_type": "standard",
            "external_id": "API-BP-001",
            "metadata": {"category": "api", "domain": "testing"}
        },
        
        # ── Common Test Data Patterns ──────────────────────────────────────────
        {
            "title": "Test Data Patterns and Examples",
            "content": """# Test Data Patterns

## Email Addresses
| Type | Example | Use Case |
|------|---------|----------|
| Valid | user@example.com | Happy path |
| Valid with subdomain | user@mail.example.com | Edge case |
| Valid with plus | user+test@example.com | Filtering |
| Invalid - no @ | userexample.com | Validation |
| Invalid - no domain | user@ | Validation |
| Invalid - spaces | user @example.com | Validation |
| SQL Injection | user'--@example.com | Security |
| XSS | user<script>@example.com | Security |

## Passwords
| Type | Example | Use Case |
|------|---------|----------|
| Valid strong | P@ssw0rd123! | Happy path |
| Min length | 12345678 | Boundary |
| Max length | (255 chars) | Boundary |
| Too short | 1234567 | Validation |
| No uppercase | password123! | Policy |
| No number | Password!! | Policy |
| Common password | password123 | Security |

## Phone Numbers
| Format | Example |
|--------|---------|
| US | +1 (555) 123-4567 |
| International | +44 20 7946 0958 |
| No country code | 555-123-4567 |

## Credit Cards (Test)
| Type | Number | CVV |
|------|--------|-----|
| Visa | 4111111111111111 | 123 |
| Mastercard | 5500000000000004 | 123 |
| Amex | 340000000000009 | 1234 |
| Declined | 4000000000000002 | 123 |

## Dates
| Scenario | Value |
|----------|-------|
| Future | Tomorrow's date |
| Past | Yesterday's date |
| Leap year | 2024-02-29 |
| Invalid | 2023-02-30 |
| End of month | 2023-12-31 |""",
            "content_type": "test_data",
            "external_id": "DATA-PAT-001",
            "metadata": {"category": "test_data", "domain": "testing"}
        },
        
        # ── CI/CD Testing Guidelines ───────────────────────────────────────────
        {
            "title": "CI/CD Testing Pipeline Guidelines",
            "content": """# CI/CD Testing Pipeline Guidelines

## Test Pyramid
```
        /\\
       /  \\     E2E Tests (10%)
      /────\\    - Critical user journeys
     /      \\   - Smoke tests
    /────────\\  Integration Tests (20%)
   /          \\ - API tests
  /            \\- Service integration
 /──────────────\\  Unit Tests (70%)
/                \\ - Fast, isolated
──────────────────  - High coverage
```

## Pipeline Stages
| Stage | Tests | Duration | Gate |
|-------|-------|----------|------|
| Commit | Unit, Lint | <5 min | 80% coverage |
| Build | Unit, SAST | <10 min | No critical |
| Integration | API, Contract | <15 min | 95% pass |
| E2E | Smoke, Critical | <30 min | 100% pass |
| Performance | Load baseline | <15 min | SLA met |
| Security | DAST, Pen test | Async | No high/critical |

## Test Selection Strategy
```yaml
# Run tests based on changed files
on:
  pull_request:
    paths:
      - 'src/auth/**'    # Run auth tests
      - 'src/api/**'     # Run API tests
      - 'src/**'         # Run all unit tests
```

## Parallelization
- Split test suites by module
- Run independent tests in parallel
- Use test sharding for large suites
- Cache dependencies between runs

## Quality Gates
| Gate | Criteria | Action |
|------|----------|--------|
| Coverage | <80% | Block merge |
| Test Pass | <100% | Block merge |
| Critical Bugs | >0 | Block deploy |
| Security High | >0 | Block deploy |
| Performance | >10% regression | Alert |""",
            "content_type": "standard",
            "external_id": "CICD-TEST-001",
            "metadata": {"category": "devops", "domain": "cicd"}
        },
        
        # ── Bug Report Template ────────────────────────────────────────────────
        {
            "title": "Bug Report Template",
            "content": """# Bug Report Template

## Required Fields
| Field | Description |
|-------|-------------|
| **Bug ID** | Auto-generated unique identifier |
| **Title** | Clear, concise summary |
| **Severity** | Critical, High, Medium, Low |
| **Priority** | P1, P2, P3, P4 |
| **Environment** | Browser, OS, Version |
| **Steps to Reproduce** | Numbered steps |
| **Expected Result** | What should happen |
| **Actual Result** | What actually happens |
| **Attachments** | Screenshots, videos, logs |

## Severity Definitions
| Level | Definition | Example |
|-------|------------|---------|
| Critical | System crash, data loss, security breach | Payment fails, data exposed |
| High | Major feature broken, no workaround | Login fails for all users |
| Medium | Feature impaired, workaround exists | Search slow but works |
| Low | Minor issue, cosmetic | Typo, alignment |

## Example Bug Report
```
Title: Login button unresponsive after password entry

Severity: High
Priority: P1
Environment: Chrome 120, macOS 14.2

Steps to Reproduce:
1. Navigate to https://app.example.com/login
2. Enter valid username: testuser@example.com
3. Enter valid password: ValidPass123!
4. Click "Login" button

Expected Result:
User should be authenticated and redirected to dashboard

Actual Result:
Button click has no effect. No network request sent.
Console shows: "TypeError: Cannot read property 'submit' of undefined"

Attachments:
- screenshot_login_error.png
- console_log.txt
```""",
            "content_type": "template",
            "external_id": "TMPL-BUG-001",
            "metadata": {"category": "templates", "domain": "defect_management"}
        },
    ]
}


async def ingest_global_knowledge():
    """Ingest global knowledge data into the Knowledge Base."""
    
    print("=" * 60)
    print("Ingesting Global Knowledge into ZenseAI.QI Knowledge Base")
    print("=" * 60)
    
    async with httpx.AsyncClient(timeout=60.0) as client:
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
        print(f"\nIngesting {len(GLOBAL_KNOWLEDGE['items'])} items...")
        
        response = await client.post(
            f"{KB_URL}/api/ingest",
            json=GLOBAL_KNOWLEDGE,
        )
        
        if response.status_code == 200:
            result = response.json()
            print("\n✅ Ingestion Complete!")
            print(f"   Items ingested: {result.get('items_ingested', 0)}")
            print(f"   Items updated: {result.get('items_updated', 0)}")
            print(f"   Items skipped: {result.get('items_skipped', 0)}")
            if result.get('errors'):
                print(f"   Errors: {result['errors']}")
        else:
            print(f"❌ Ingestion failed: {response.status_code}")
            print(response.text)
        
        # Verify by listing items
        print("\n" + "=" * 60)
        print("Verifying Global Knowledge Content")
        print("=" * 60)
        
        projects = await client.get(f"{KB_URL}/api/projects/")
        if projects.status_code == 200:
            data = projects.json()
            for proj in data.get('projects', []):
                if proj['external_id'] == 'global':
                    print(f"\n[OK] Global Knowledge: {proj['items_count']} items")
                    break


if __name__ == "__main__":
    asyncio.run(ingest_global_knowledge())
