# Security Test Plan - UserDemoService

- Run ID: `RUN_ABB2098FC3`
- Tenant: `COE Project ReqRes`
- Source: `jira`
- Content Source: `llm`
- LLM Provider: `openai_compatible`
- LLM Model: `gemma3:12b`
- End-to-End Analysis Time: `1862.11 sec`
- Analysis Window: `2026-05-05T10:19:32.778723+00:00 -> 2026-05-05T10:50:34.885841+00:00`
- Overall Risk: **medium** (54.0/100)

## Introduction
This security test plan governs execution for `UserDemoService` mapped from `LEARNSEC` / `LEARNSEC-101`. The application is currently rated `medium` (54.0/100), requiring phased security verification before production approval.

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
| SCN-01 | https://reqres.in/api/login | Attack surface graphing and trust-boundary analysis | Phase 1 | 9 assets modeled, 1 trust boundaries, 1 unknown assets | Unknown asset backlog triaged and perimeter exposure validated |
| SCN-02 | https://reqres.in/api/register | STRIDE + abuse-case mapping | Phase 2 | 5 threat hypotheses mapped to features/endpoints | Threat model reviewed with control-gap owners |
| SCN-03 | https://reqres.in/api/users | Static analysis + dependency risk triage | Phase 3 | SAST rulesets: 4, DAST profiles: 2, dependency risks: 3 | No unresolved critical code or supply-chain findings |
| SCN-04 | https://reqres.in/api/users/2 | Authenticated endpoint abuse testing | Phase 4 | 5 prioritized endpoints for OWASP API Top 10 validation | High-risk API test cases executed with evidence |
| SCN-05 | https://reqres.in/api/users/2 PUT | Stateful fuzzing and adversarial simulation | Phase 4 | 8 fuzz targets with payload strategy planning | No unretriaged crash, parser abuse, or auth-logic bypass |
| SCN-06 | https://reqres.in/api/users/2 DELETE | Retest and closure evidence validation | Phase 5 | Critical/high findings closure verification and residual risk governance | Release criteria met with accountable risk acceptance |
| SCN-07 | https://reqres.in/api/unknown | External reconnaissance and edge-control validation | Phase 1 | Public entry points and gateway/WAF posture | No exposed sensitive debug/admin paths |

## Threat Model / Attack Surface
The target `UserDemoService` is treated as `api` with 8 discovered endpoint(s) and 8 modeled trust relationship(s). Internet exposure is set to `True`. Observed architecture nodes include: {'id': 'APP_33421D0A', 'type': 'Application', 'name': 'UserDemoService'}, {'id': 'API_5F3D39E6', 'type': 'Service', 'name': 'AuthService'}, {'id': 'API_B81495DE', 'type': 'Service', 'name': 'UserService'}, {'id': 'API_EA1F48EF', 'type': 'Service', 'name': 'ReqResProxyGateway'}, {'id': 'API_CBF51402', 'type': 'Service', 'name': 'TokenRotationService'}, {'id': 'API_DCB833D9', 'type': 'Service', 'name': 'AuditLogService'}, {'id': 'HOST_4D529135', 'type': 'Infrastructure', 'name': 'reqres.in'}, {'id': 'HOST_7599447D', 'type': 'Dependency', 'name': 'github.com'}, {'id': 'HOST_8555DE72', 'type': 'Infrastructure', 'name': 'Fly.io'}.

| Feature / Story Element | Mapped Threats |
|---|---|
| https://reqres.in/api/login | Credential/session abuse, Token replay or scope escalation |
| https://reqres.in/api/register | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users/2 | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users/2 PUT | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/users/2 DELETE | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/unknown | Broken authentication/session control, Broken object-level authorization |
| https://reqres.in/api/unknown/2 | Broken authentication/session control, Broken object-level authorization |
| JWT tokens must use HS256 with a minimum 256-bit secret stored in a secrets manager (not .env); token expiry set to 10 minutes; refresh token TTL 24 hours | Credential/session abuse, Token replay or scope escalation |
| POST /api/login must enforce server-side rate-limiting: max 5 failed attempts per IP per 60-second window; lockout must return HTTP 429 with Retry-After header | Credential/session abuse, Token replay or scope escalation |
| POST /api/register must validate email format (RFC 5322) and password strength (min 8 chars, upper + lower + digit + symbol) via Joi schema before any processing | Broken authentication/session control, Broken object-level authorization |
| GET /api/users/:id must verify that the authenticated user's JWT sub claim matches the requested :id (BOLA prevention); mismatches must return HTTP 403, not 404 | Credential/session abuse, Token replay or scope escalation |
| CORS policy must restrict allowed origins to an explicit whitelist; wildcard (*) must not be used in any environment including development | Broken authentication/session control, Broken object-level authorization |
| HTTPS must be enforced on all endpoints; HTTP requests must redirect to HTTPS (301); HSTS header with min-age=31536000 must be present | Broken authentication/session control, Broken object-level authorization |
| Security hardening of UserDemoService – Login, Registration, and User Profile REST API (HOST_4D529135 backend) | Credential/session abuse, Token replay or scope escalation |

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
- Overall Score: **54.0**

| Risk Dimension | Score |
|---|---|
| Data Sensitivity | 35 |
| Business Criticality | 45 |
| Internet Exposure | 80 |
| Authentication Strength | 35 |
| Endpoint Surface | 85 |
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
- OWASP_API_TOP10_2023 control verification as defined by policy owners.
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
- Framework-specific security baselines for: nodejs, expressjs, express-validator, joi.

## Appendix
- Data Classification: internal
- Business Criticality: medium
- Deployment Environment: ENV_F032C34B
- Estimated Effort (person-days): 15.0
- Estimated Timeline (weeks): 3.0
- Evidence retention includes scan outputs, retest proofs, and risk acceptance records.