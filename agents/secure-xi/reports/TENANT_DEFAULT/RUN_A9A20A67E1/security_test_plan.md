# Security Test Plan - UserDemoService

- Run ID: `RUN_A9A20A67E1`
- Tenant: `TENANT_DEFAULT`
- Source: `jira`
- Content Source: `llm`
- LLM Provider: `openai_compatible`
- LLM Model: `gemma3:12b`
- End-to-End Analysis Time: `3884.12 sec`
- Analysis Window: `2026-05-05T07:01:33.394393+00:00 -> 2026-05-05T08:06:17.514968+00:00`
- Overall Risk: **medium** (48.45/100)

## Introduction
This security test plan governs execution for `UserDemoService` mapped from `LEARNSEC` / `LEARNSEC-101`. The application is currently rated `medium` (48.45/100), requiring phased security verification before production approval.

## Scope of Security Testing
- Application asset discovery and external attack surface validation
- Threat modeling and misuse-case mapping from story context
- SAST/SCA orchestration in CI and release gates
- API security validation (OWASP API Top 10)
- Dynamic security testing (DAST) for auth/session/input flaws
- Fuzzing and adversarial abuse simulation
- Remediation validation and closure verification
- External recon and perimeter hardening checks for internet-facing assets

## Out of Scope
- Physical security testing and social engineering campaigns.
- Load/performance testing unrelated to security control behavior.
- Third-party SaaS platforms without explicit testing authorization.
- Production destructive testing without approved maintenance windows.

## Security Testing Objectives
- Validate authentication and authorization controls across critical user journeys.
- Identify exploitable vulnerabilities in code, APIs, runtime behavior, and dependencies.
- Confirm security controls for sensitive-data handling, integrity, and auditability.
- Produce evidence-based go/no-go recommendations tied to risk thresholds.

## Test Approach / Strategy
| Phase | Objective | Activities | Deliverables |
|---|---|---|---|
| Phase 1 Discovery and Scope Finalization | Establish complete attack surface and testing boundaries. | Ingest Jira stories and architectural context, Validate asset inventory and internet exposure, Finalize in-scope/out-of-scope components | Scope statement, Attack-surface overview |
| Phase 2 Threat Modeling and Test Design | Map threats to features and define evidence-backed test cases. | STRIDE modeling, Misuse-case derivation from Jira stories, Coverage matrix and risk scoring finalization | Threat model, Coverage matrix, Risk assessment |
| Phase 3 Shift-left Static and Dependency Validation | Detect vulnerable patterns early in build and dependency lifecycle. | Run SAST, Run SCA/SBOM checks, Define CI/CD fail gates | SAST/SCA findings, Gate policy |
| Phase 4 Dynamic/API/Fuzzing and Pentest Automation | Validate runtime behavior under adversarial and abusive conditions. | DAST execution, API abuse tests, Fuzzing and exploit simulation | Runtime findings report, Exploitability evidence |
| Phase 5 Remediation, Retest, and Release Governance | Close findings with evidence and align release to security exit gates. | Remediation tracking, Retest, Residual risk review | Closure report, Residual risk register, Go/No-go recommendation |

## Test Data Requirements
- Representative synthetic datasets for normal, boundary, and abuse-case requests.
- Role-specific test identities (user, privileged user, admin, service account).
- Token/session artifacts for positive and negative authorization checks.
- Sanitized logs/telemetry to validate detection and forensic traceability.

## Entry Criteria
- Deployable test build
- Environment access approved
- Fixes deployed to validation environment
- Phase 1 complete
- Repository/build pipeline access available
- Story intake complete
- Test credentials and safe scope controls
- Threat model available

## Exit Criteria
- All critical findings resolved and retested.
- High findings either resolved or formally risk-accepted by accountable owner.
- Security test evidence attached to release artifacts.
- No open exploitable authz/authn bypass in scoped critical paths.

## Security Test Scenarios / Coverage
| ID | Scenario | Technique | Phase | Coverage | Expected Outcome |
|---|---|---|---|---|---|
| SCN-01 | https://reqres.in/api/login | Attack surface graphing and trust-boundary analysis | Phase 1 | 5 assets modeled, 3 trust boundaries, 1 unknown assets | Unknown asset backlog triaged and perimeter exposure validated |
| SCN-02 | https://reqres.in/api/users/2 | STRIDE + abuse-case mapping | Phase 2 | 8 threat hypotheses mapped to features/endpoints | Threat model reviewed with control-gap owners |
| SCN-03 | https://reqres.in/api/users | Static analysis + dependency risk triage | Phase 3 | SAST rulesets: 4, DAST profiles: 2, dependency risks: 7 | No unresolved critical code or supply-chain findings |
| SCN-04 | https://reqres.in/api/register | Authenticated endpoint abuse testing | Phase 4 | 3 prioritized endpoints for OWASP API Top 10 validation | High-risk API test cases executed with evidence |
| SCN-05 | https://reqres.in/api/users/2 (PUT - update) | Stateful fuzzing and adversarial simulation | Phase 4 | 6 fuzz targets with payload strategy planning | No unretriaged crash, parser abuse, or auth-logic bypass |
| SCN-06 | https://reqres.in/api/users/2 (DELETE) | Retest and closure evidence validation | Phase 5 | Critical/high findings closure verification and residual risk governance | Release criteria met with accountable risk acceptance |
| SCN-07 | JWT token expiry is 10 minutes | External reconnaissance and edge-control validation | Phase 1 | Public entry points and gateway/WAF posture | No exposed sensitive debug/admin paths |

## Threat Model / Attack Surface
The target `UserDemoService` is treated as `api` with 6 discovered endpoint(s) and 4 modeled trust relationship(s). Internet exposure is set to `True`. Observed architecture nodes include: {'id': 'UserDemoService', 'type': 'Application', 'name': 'UserDemoService'}, {'id': 'AuthService', 'type': 'Service', 'name': 'AuthService'}, {'id': 'UserService', 'type': 'Service', 'name': 'UserService'}, {'id': 'reqres.in', 'type': 'ExternalDependency', 'name': 'reqres.in'}, {'id': 'JWTProvider', 'type': 'Component', 'name': 'JWT Provider'}.

| Feature / Story Element | Mapped Threats |
|---|---|
| https://reqres.in/api/login | Credential/session abuse, Token replay or scope escalation |
| https://reqres.in/api/users/2 | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/register | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users/2 (PUT - update) | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users/2 (DELETE) | Broken authentication/session control, Broken object-level authorization |
| JWT token expiry is 10 minutes | Credential/session abuse, Token replay or scope escalation |
| Only authenticated users can access the /api/users/:id profile endpoint | Credential/session abuse, Token replay or scope escalation |
| All API requests must be logged with request ID, timestamp, user ID, and status code | Broken authentication/session control, Broken object-level authorization |
| Login endpoint must enforce rate-limiting: max 5 attempts per IP per minute | Credential/session abuse, Token replay or scope escalation |
| Passwords must not appear in logs | Broken authentication/session control, Broken object-level authorization |
| Response from /api/users/:id must not leak other users' data (BOLA prevention) | Broken authentication/session control, Broken object-level authorization |
| Implement basic login and user retrieval API | Credential/session abuse, Token replay or scope escalation |

## Tools and Automation
| Category | Related Tasks | Tool | License Model | Primary Use | Rationale |
|---|---|---|---|---|---|
| SAST | Static code security scanning, Pull-request security gates, Custom secure-coding policy enforcement | Semgrep | Open Source (Community) / Paid (Semgrep AppSec Platform) | Rule-based SAST checks and custom policy enforcement in CI gates | Static analysis is required for early defect prevention before runtime testing. |
| SAST | Static code security scanning, Pull-request security gates, Custom secure-coding policy enforcement | CodeQL | Open Source for OSS / Paid with GitHub Advanced Security | Dataflow-driven static analysis for complex vulnerability variants | Static analysis is required for early defect prevention before runtime testing. |
| SAST | Static code security scanning, Pull-request security gates, Custom secure-coding policy enforcement | ESLint Security Plugin | Open Source | JavaScript/TypeScript insecure code pattern linting | Static analysis is required for early defect prevention before runtime testing. |
| DAST | Authenticated dynamic testing, Session/authentication misuse validation, Runtime misconfiguration detection | OWASP ZAP | Open Source | Automated baseline and authenticated DAST scanning | DAST validates exploitability in deployed environments where static checks are insufficient. |
| DAST | Authenticated dynamic testing, Session/authentication misuse validation, Runtime misconfiguration detection | Burp Suite Enterprise | Paid | Enterprise-grade scanning and verification workflows | DAST validates exploitability in deployed environments where static checks are insufficient. |
| API Security | OpenAPI contract and negative-case testing, BOLA/BFLA-style authorization validation, Schema and payload abuse testing | Schemathesis | Open Source | Specification-driven API fuzzing and contract conformance testing | Dedicated API tooling improves OWASP API Top 10 coverage and authorization abuse detection. |
| API Security | OpenAPI contract and negative-case testing, BOLA/BFLA-style authorization validation, Schema and payload abuse testing | Postman/Newman | Freemium / Paid | Reusable authenticated API regression and security suites | Dedicated API tooling improves OWASP API Top 10 coverage and authorization abuse detection. |
| API Security | OpenAPI contract and negative-case testing, BOLA/BFLA-style authorization validation, Schema and payload abuse testing | 42Crunch | Paid | API posture scoring and shift-left governance on API definitions | Dedicated API tooling improves OWASP API Top 10 coverage and authorization abuse detection. |
| Fuzzing and Pentest Automation | Stateful protocol/API fuzzing, Crash and parser abuse detection, Adversarial payload resilience validation | boofuzz | Open Source | Mutation-based fuzzing for protocol and parser robustness testing | Fuzzing plus pentest automation reveals edge-case exploit paths missed by scripted tests. |
| Fuzzing and Pentest Automation | Stateful protocol/API fuzzing, Crash and parser abuse detection, Adversarial payload resilience validation | RESTler | Open Source | Stateful REST API fuzzing with sequence-aware payload generation | Fuzzing plus pentest automation reveals edge-case exploit paths missed by scripted tests. |
| Dependency and Supply Chain | SBOM and dependency risk scanning, Container/image vulnerability controls, Risk-based patch prioritization | OSV-Scanner | Open Source | Dependency and SBOM vulnerability resolution using OSV data | Supply-chain exposure is a major attack path and must be continuously governed. |
| Dependency and Supply Chain | SBOM and dependency risk scanning, Container/image vulnerability controls, Risk-based patch prioritization | Trivy | Open Source | Container, IaC, and dependency CVE scanning in build pipelines | Supply-chain exposure is a major attack path and must be continuously governed. |
| Dependency and Supply Chain | SBOM and dependency risk scanning, Container/image vulnerability controls, Risk-based patch prioritization | Snyk | Freemium / Paid | Developer workflow integration with policy-based remediation guidance | Supply-chain exposure is a major attack path and must be continuously governed. |
| Dependency and Supply Chain | SBOM and dependency risk scanning, Container/image vulnerability controls, Risk-based patch prioritization | Dependency-Track | Open Source | Continuous portfolio-level component risk governance | Supply-chain exposure is a major attack path and must be continuously governed. |
| Orchestration and Reporting | Agent execution orchestration, Evidence aggregation and reporting, Ticketed remediation tracking | Security Agent Mesh | Internal Platform | Cross-agent execution, result correlation, and policy-based routing | Orchestration ensures repeatability, auditability, and operational governance at scale. |
| Orchestration and Reporting | Agent execution orchestration, Evidence aggregation and reporting, Ticketed remediation tracking | Streamlit / FastAPI | Open Source | Dashboarding, analyst workflows, and API-first integration | Orchestration ensures repeatability, auditability, and operational governance at scale. |
| Orchestration and Reporting | Agent execution orchestration, Evidence aggregation and reporting, Ticketed remediation tracking | Jira Integration | Paid | Defect intake, remediation assignment, and closure evidence workflows | Orchestration ensures repeatability, auditability, and operational governance at scale. |

## Risk Assessment
- Overall Risk: **medium**
- Overall Score: **48.45**

| Risk Dimension | Score |
|---|---|
| Data Sensitivity | 45 |
| Business Criticality | 20 |
| Internet Exposure | 80 |
| Authentication Strength | 35 |
| Endpoint Surface | 73 |
- Scoring Method: Weighted composite (data 25%, business 25%, exposure 20%, auth 15%, endpoint 15%)

## Vulnerability Management Process
- Intake and normalize findings from SAST/DAST/API/Fuzzing/dependency scans.
- Deduplicate and assign severity using CVSS, exploitability, and business impact context.
- Create remediation tickets with owner, SLA, and verification requirements.
- Track remediation progress with risk-based prioritization and governance checkpoints.
- Retest resolved items and capture objective closure evidence before release decisioning.
- Escalate residual critical/high risks for formal risk acceptance and executive signoff.

## Compliance Requirements
- OWASP ASVS and OWASP API Top 10 mapped test evidence for in-scope features.
- OWASP_ASVS control verification as defined by policy owners.
- NIST_SSDF control verification as defined by policy owners.

## Roles and Responsibilities
| Role | Responsibility | Owner |
|---|---|---|
| Security Lead | Approve scope, severity model, and release security decision. | LEARNSEC Security Team |
| AppSec Engineer | Execute SAST/DAST/API/fuzzing orchestration and validate findings. | LEARNSEC AppSec |
| QA Security Analyst | Run abuse-case tests, capture evidence, and support retest closure. | LEARNSEC QA |
| Development Lead | Own remediation implementation and timeline commitments. | LEARNSEC Engineering |
| Product Owner | Accept residual risks and ensure business alignment for release decisions. | LEARNSEC Product |

## Assumptions and Dependencies
### Assumptions
- Masked metadata preserves correct business and technical semantics from upstream systems.
- CI/CD can enforce security gates for critical and high findings.
- Test environments provide representative auth and data-flow behavior.
- Security test credentials provide role-based access to all in-scope flows.
- Test environment mirrors production control-plane configurations for auth and network policy.
### Dependencies
- Stable non-production environment with logging, monitoring, and API gateway controls enabled.
- Authorized access to CI/CD, repository metadata, and test credentials.
- Availability of current architecture diagrams and API specifications.
- Framework-specific security baselines for: nodejs, expressjs.

## Appendix
- Data Classification: low
- Business Criticality: low
- Deployment Environment: ENV_B03D65CB
- Estimated Effort (person-days): 15.0
- Estimated Timeline (weeks): 3.0
- Evidence retention includes scan outputs, retest proofs, and risk acceptance records.