# 🔍 SAST / DAST Orchestration — Agent Report

- **Run ID**: `RUN_ABB2098FC3`
- **Status**: completed
- **Duration**: 1m 6s
- **Findings**: 0
- **Content Source**: llm

## Findings

_No findings recorded by this agent._

## Structured Outputs

### Scan Plan
- **sast_rulesets**: p/eslint-security; p/nodejs-security; p/jwt; p/owasp-top-ten
- **dast_profiles**: OWASP ZAP Full Scan Profile; OWASP ZAP API Scan Profile
- **ci_stage**: pre-commit; pull-request; nightly

### Toolchain
- {'tool': 'ESLint', 'version': '8.56.0', 'purpose': 'Static code analysis for JavaScript', 'install': 'npm install --save-dev eslint'}
- {'tool': 'eslint-plugin-security', 'version': '1.48.0', 'purpose': 'Security-related linting rules for ESLint', 'install': 'npm install --save-dev eslint-plugin-security'}
- {'tool': 'Node.js', 'version': '18.x', 'purpose': 'JavaScript runtime environment', 'install': 'nvm install 18'}
- {'tool': 'OWASP ZAP', 'version': '2.17.0', 'purpose': 'Dynamic Application Security Testing', 'install': 'Download from OWASP website'}
- {'tool': 'npm', 'version': '9.8.1', 'purpose': 'Node Package Manager', 'install': 'Included with Node.js'}

### Failure Gates
- **sast**: {'block_on_severity': 'critical', 'warn_on_severity': 'high', 'max_new_findings': 5}
- **dast**: {'block_on_auth_bypass': True, 'block_on_injection': True, 'block_on_privilege_escalation': True}
- **sca**: {'block_on_cvss_gte': 7.0, 'block_on_known_exploited': True}
- **pre_release**: {'requires_manual_pentest_signoff': True, 'requires_runtime_evidence': True}

### Summary
- **total_findings**: 0
- **critical**: 0
- **high**: 0
- **medium**: 0
- **low**: 0
- **overall_risk**: medium
- **needs_human_review**: False
