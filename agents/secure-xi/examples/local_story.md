# Wallet Transfer API Story

Expose `/v1/wallet/transfer` and `/v1/wallet/history` for the public mobile app.

Acceptance criteria:
- OAuth2 and JWT validation are mandatory.
- Admin actions must require MFA.
- Apply rate limiting and anomaly detection.

Tech stack: python, fastapi, kubernetes, aws.
Data is PCI-related and customer-facing.
