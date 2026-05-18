# 🗺️ Asset Discovery — Agent Report

- **Run ID**: `RUN_ABB2098FC3`
- **Status**: completed
- **Duration**: 2m 7s
- **Findings**: 6
- **Content Source**: llm

## Findings

| Severity | Category | Title | Remediation |
|---|---|---|---|
| CRITICAL | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |
| HIGH | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |
| HIGH | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |
| MEDIUM | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |
| MEDIUM | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |
| LOW | llm_analysis | asset_discovery finding | Validate and remediate based on security review. |

## Structured Outputs

### Asset Graph
- **nodes**: {'id': 'APP_33421D0A', 'type': 'Application', 'name': 'UserDemoService'}; {'id': 'API_5F3D39E6', 'type': 'Service', 'name': 'AuthService'}; {'id': 'API_B81495DE…
- **edges**: {'source': 'APP_33421D0A', 'target': 'API_5F3D39E6', 'protocol': 'HTTP', 'relationship': 'uses'}; {'source': 'APP_33421D0A', 'target': 'API_B81495DE', 'protocol…

### Trust Boundaries
- {'id': 'TB_1', 'label': 'Public Internet to UserDemoService', 'from_zone': 'Internet', 'to_zone': 'UserDemoService', 'controls_present': ['TLS Encryption'], 'controls_missing': ['Input Validation', 'R…

### Unknown Assets
- {'description': 'Unvalidated dependencies and potential misconfigurations in the Node.js environment.', 'risk': 'medium', 'needs_human_review': True}

### Summary
- **total_findings**: 6
- **critical**: 1
- **high**: 2
- **medium**: 2
- **low**: 1
- **overall_risk**: high
- **needs_human_review**: True
