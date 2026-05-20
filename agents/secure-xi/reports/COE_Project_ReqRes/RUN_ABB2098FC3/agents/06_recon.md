# 🕵️ Reconnaissance — Agent Report

- **Run ID**: `RUN_ABB2098FC3`
- **Status**: completed
- **Duration**: 3m 5s
- **Findings**: 8
- **Content Source**: llm

## Findings

| Severity | Category | Title | Remediation |
|---|---|---|---|
| HIGH | access_control | Missing Server-Side Rate Limiting on Login Endpoint | Implement server-side rate limiting: max 5 failed attempts per IP per 60-second window; return HTTP 429 with Retry-After… |
| MEDIUM | cryptography | JWT Signing with HS256 and Short Expiration | Migrate to asymmetric signing (e.g., RS256) and implement robust secret key management practices. |
| HIGH | access_control | Potential BOLA Vulnerability in User Profile Endpoint | Implement robust authorization checks to ensure only authorized users can access specific user profiles. |
| MEDIUM | misconfiguration | Unknown Endpoints /api/unknown and /api/unknown/2 | Investigate and remove or properly secure the unknown endpoints. |
| MEDIUM | input_validation | Missing Input Validation on Registration Endpoint | Implement robust input validation and sanitization on the registration endpoint. |
| HIGH | cryptography | Lack of Secure Key Management | Implement secure key rotation and storage practices for the JWT signing key. |
| MEDIUM | information_disclosure | Potential for Information Disclosure via Unknown Endpoints | Audit all endpoints and remove or secure any unknown or unnecessary endpoints. |
| MEDIUM | logging | Missing Error Handling and Logging | Implement comprehensive error handling and logging mechanisms. |

## Structured Outputs

### Endpoint Inventory
- **/api/login**: {'method': 'POST', 'description': 'Login endpoint returning JWT', 'risk_score': 0.8}
- **/api/register**: {'method': 'POST', 'description': 'User registration endpoint', 'risk_score': 0.7}
- **/api/users**: {'method': 'GET', 'description': 'List users endpoint (paginated, auth required)', 'risk_score': 0.6}
- **/api/users/2**: {'method': 'GET', 'description': 'Fetch user profile endpoint (auth required, BOLA-sensitive)', 'risk_score': 0.9}
- **/api/users/2 PUT**: {'method': 'PUT', 'description': 'Update user profile endpoint', 'risk_score': 0.7}
- **/api/users/2 DELETE**: {'method': 'DELETE', 'description': 'Delete user profile endpoint', 'risk_score': 0.7}
- **/api/unknown**: {'method': 'GET', 'description': 'Unknown endpoint - potential misconfiguration', 'risk_score': 0.9}
- **/api/unknown/2**: {'method': 'GET', 'description': 'Unknown endpoint with ID - potential misconfiguration', 'risk_score': 0.9}

### Summary
- **total_findings**: 8
- **total_endpoints**: 8
- **alive**: 8
