# 🧬 Nuclei Template Scan — Agent Report

- **Run ID**: `RUN_A9A20A67E1`
- **Status**: completed
- **Duration**: 4m 54s
- **Findings**: 7
- **Content Source**: llm

## Findings

| Severity | Category | Title | Remediation |
|---|---|---|---|
| HIGH | authentication | JWT Token Expiration Time Too Short | Increase the JWT token expiration time to a value between 15 and 30 minutes.  Review the application's security requirem… |
| HIGH | authentication | Missing Rate Limiting on Login Endpoint | Implement rate limiting on the /api/login endpoint, restricting the number of login attempts per IP address within a giv… |
| CRITICAL | access_control | Potential BOLA (Boolean-based Out-of-Bounds Access) Vulnerability in User Profile Endpoint | Implement strict access controls on the /api/users/:id endpoint.  Verify that the authenticated user has permission to a… |
| HIGH | access_control | Insecure Direct Object Reference (IDOR) Risk | Implement robust authorization checks on all endpoints that use direct object references (e.g., `/api/users/:id`). Verif… |
| MEDIUM | transport_layer_protection | Missing HTTPS Enforcement | Configure the server to redirect all HTTP requests to HTTPS.  Enforce HTTPS on all API endpoints. |
| MEDIUM | logging | Insufficient Logging Detail | Implement comprehensive API request logging, including request ID, timestamp, user ID, status code, and request paramete… |
| LOW | cross_site_scripting | CORS Policy Needs Review | Review and restrict the CORS policy to only allow requests from registered clients.  Implement appropriate CORS headers … |

## Structured Outputs

### Scan Mode
dry_run

### Templates Matched
0

### Summary
- **total_findings**: 7
- **critical**: 1
- **high**: 3
- **medium**: 2
- **low**: 1
