#!/usr/bin/env python3
"""
Ingest Payments Rail Domain Knowledge into ZenseAI.QI Knowledge Base

Populates a "payments-rail" project with static RAG content covering:
  1. BankservAfrica EFT/RTC specifications
  2. SARB Exchange Control Rules
  3. FinSurv Cross-Border Reporting
  4. ISO 20022 pain.001 Message Format
  5. Regulation E (US) Timelines & Consumer Protections
  6. FedNow Operating Circular
"""

import asyncio
import httpx

KB_URL = "http://localhost:8009"

# ══════════════════════════════════════════════════════════════════════════════
# PAYMENTS RAIL KNOWLEDGE DATA
# ══════════════════════════════════════════════════════════════════════════════

PAYMENTS_RAIL_KNOWLEDGE = {
    "project_id": "payments-rail",
    "project_name": "Payments Rail Domain Knowledge",
    "project_description": "BankservAfrica, SARB, FinSurv, ISO 20022, Reg E, FedNow, OFAC, BSA/AML, FICA, NACHA standards for payments testing",
    "project_domain": "bfsi",
    "agent_source": "manual",
    "items": [
        # ══════════════════════════════════════════════════════════════════════
        # 1. BANKSERVAFRICA EFT SPECIFICATIONS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "BankservAfrica EFT — Scheme Overview & Settlement Rules",
            "content": """# BankservAfrica Electronic Funds Transfer (EFT) — Scheme Specification

## Overview
BankservAfrica EFT is the primary batch-based electronic funds transfer system for
South Africa. It processes credit and debit transactions between member banks via a
central clearing hub operated by BankservAfrica (Pty) Ltd.

## Settlement Model
- **Type**: Deferred Net Settlement (DNS)
- **Cycle**: Same-day batches (T+0) and overnight batch (T+1)
- **Settlement agent**: South African Reserve Bank (SARB)
- **Netting**: Multilateral netting at end of each batch window

## Batch Windows (South African Standard Time — SAST)
| Window | Submission Deadline | Settlement |
|--------|-------------------|------------|
| Same-day Batch 1 | 10:30 | Same business day |
| Same-day Batch 2 | 13:00 | Same business day |
| Same-day Batch 3 | 15:30 | Same business day |
| Overnight Batch | 21:00 | Next business day (T+1) |

## Key Rules
- **Maximum transaction amount**: R5,000,000 per instruction
- **Operating days**: Monday–Friday (excluding SA public holidays)
- **No settlement on weekends or public holidays** — instructions submitted
  after the last Friday batch roll to Monday
- **Message format**: ISO 20022 pain.001 (Customer Credit Transfer Initiation)
- **Return window**: Up to 40 business days for unpaid items

## Mandatory Fields per Instruction
| Field | Description | Validation |
|-------|-------------|------------|
| Originator account | Sending customer account | Must be active, KYC verified |
| Beneficiary account | Receiving customer account | Must pass MOD-10 check digit |
| Amount | Transfer value in ZAR | > 0 and ≤ R5,000,000 |
| Branch code | Beneficiary bank branch | 6-digit universal branch code |
| Payment reference | Free text (≤ 30 chars) | Must be supplied |
| BoP code | Balance of Payments code | Required for cross-border only |

## Error Scenarios
- Beneficiary account closed → return code R04
- Insufficient funds (debit orders) → return code AM04
- Invalid branch code → reject at clearing
- Duplicate payment within 60-second window → warn / reject per policy
""",
            "content_type": "standard",
            "external_id": "PR-BSA-EFT-001",
            "metadata": {"category": "scheme_specification", "domain": "payments", "region": "SA", "rail": "EFT"}
        },
        {
            "title": "BankservAfrica RTC — Real-Time Clearing Specification",
            "content": """# BankservAfrica Real-Time Clearing (RTC) — Scheme Specification

## Overview
RTC is BankservAfrica's real-time electronic payment system for South Africa.
It provides near-instant clearing of irrevocable credit-push payments between
member banks, operating 24×7.

## Settlement Model
- **Type**: Real-time clearing with deferred net settlement
- **Clearing**: Near real-time (< 60 seconds end-to-end SLA)
- **Settlement**: Multilateral netting at designated settlement windows via SARB
- **Irrevocability**: Payment is irrevocable once the beneficiary bank confirms acceptance

## Operating Parameters
| Parameter | Value |
|-----------|-------|
| Operating hours | 24×7×365 |
| SLA (clearing) | < 60 seconds |
| Maximum amount | R5,000,000 |
| Currency | ZAR only |
| Message format | ISO 20022 pacs.008 (FI-to-FI Credit Transfer) |
| Operator | BankservAfrica |

## PayShap (Rapid Payments Programme)
PayShap is built on top of the RTC rails and adds:
- **SLA**: < 10 seconds end-to-end
- **Maximum amount**: R50,000 (lower cap for instant retail)
- **Proxy addressing**: ShapID linked to mobile number or SA ID
- **Request-to-Pay**: Beneficiary can request payment from the originator

## Key Rules
- **Credit-push only** — RTC does not support debit pulls
- **No recall once confirmed** — a request can be sent to the beneficiary bank
  but it is discretionary
- **Sanctions screening** must complete before the real-time clearing message is
  dispatched (within the 60-second window)
- **KYC must be active** on both originator and beneficiary

## Error Scenarios
- Beneficiary bank timeout (> 60 sec) → reject with code RJCT/AB06
- Beneficiary account closed → reject RJCT/AC04
- Amount exceeds scheme limit → reject RJCT/AM02
- Sanctions hit → reject RJCT/AG01 + escalate to compliance
""",
            "content_type": "standard",
            "external_id": "PR-BSA-RTC-001",
            "metadata": {"category": "scheme_specification", "domain": "payments", "region": "SA", "rail": "RTC"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # 2. SARB EXCHANGE CONTROL RULES
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "SARB Exchange Control Regulations — Overview & Key Limits",
            "content": """# SARB Exchange Control Regulations

## Authority
The South African Reserve Bank (SARB) administers exchange control on behalf
of the Minister of Finance under the Currency and Exchanges Act, 1933 and
Exchange Control Regulations, 1961 (as amended).

## Purpose
- Control the flow of capital into and out of South Africa
- Protect the rand and the country's gold and foreign exchange reserves
- Ensure orderly repatriation of export proceeds

## Key Allowances (Individuals — 2026)

### Single Discretionary Allowance (SDA)
| Parameter | Value |
|-----------|-------|
| Annual limit | R1,000,000 per calendar year |
| Tax clearance required | No |
| Purposes | Investment, gifts, donations, travel, study |
| FinSurv reporting | Yes — all cross-border transactions |
| Verification | Authorised Dealer discretion |

### Foreign Investment Allowance (FIA)
| Parameter | Value |
|-----------|-------|
| Annual limit | R10,000,000 per calendar year |
| Tax clearance required | Yes (TCS pin from SARS) |
| Purposes | Foreign investment |
| FinSurv reporting | Yes |
| Additional | Must be tax compliant, no outstanding SARS debt |

## Corporate / Institutional Transfers
- Authorised Dealer limits vary by transaction type
- Capital remittances above AD threshold require SARB approval
- Loop structures (SA → offshore → back to SA) are prohibited
- Transfer pricing transactions must comply with SARS thin-cap rules

## Balance of Payments (BoP) Codes
Every cross-border payment MUST include a valid BoP code:
| Category | Code Range | Example |
|----------|-----------|---------|
| Current account — Trade | 100–199 | 101: Imports of goods |
| Current account — Services | 200–399 | 201: Transportation |
| Current account — Income | 400–499 | 401: Dividends |
| Capital account | 500–599 | 501: Direct investment |
| Financial account | 600–699 | 601: Portfolio investment |

## Test Scenarios to Cover
- SDA within limit → approve
- SDA cumulative over R1m in calendar year → block
- FIA without tax clearance → block
- Missing BoP code on cross-border → block
- Invalid/expired BoP code → reject
- CMA transfers (Namibia, Lesotho, Eswatini) → relaxed controls, still report
""",
            "content_type": "standard",
            "external_id": "PR-SARB-EXCON-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "SA", "regulator": "SARB"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # 3. FINSURV CROSS-BORDER REPORTING
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "FinSurv Cross-Border Reporting — Specification & Thresholds",
            "content": """# FinSurv Cross-Border Reporting System

## Overview
FinSurv (Financial Surveillance Department) is the SARB's system for monitoring
and reporting cross-border financial flows. Authorised Dealers (banks) must
submit real-time reports for qualifying transactions.

## Reporting Threshold
- **All cross-border transactions ≥ R5,000** must be reported to FinSurv
- Transactions below R5,000 may still require reporting for loop-structure
  detection or sanctions-related reasons

## Report Types
| Report Code | Trigger | Timing |
|-------------|---------|--------|
| BoP form | Every cross-border transfer ≥ R5,000 | At time of transfer |
| SDA declaration | Use of Single Discretionary Allowance | With the transfer |
| FIA declaration | Foreign Investment Allowance usage | With the transfer + TCS pin |
| Blocked-Rand | Capital transfers for emigrant blocked accounts | Prior approval |
| CMA transfer report | Transfers within Common Monetary Area | Quarterly aggregate |

## Mandatory Data Fields
| Field | Description |
|-------|-------------|
| BoP code | Balance of Payments category code |
| Originator details | Full name, ID/passport, address, account |
| Beneficiary details | Full name, country, account/IBAN, bank SWIFT |
| Amount & currency | In ZAR and foreign currency equivalent |
| Purpose of payment | Linked to BoP code |
| Authorised Dealer reference | Internal bank reference for audit trail |

## Common Monetary Area (CMA)
The CMA includes South Africa, Namibia, Lesotho, and Eswatini.
- Transfers within CMA have relaxed controls
- No BoP form required for most CMA domestic transactions
- However, large transfers (> R5m) may still require reporting
- Quarterly aggregate CMA reporting applies

## FinSurv Rejection Reasons
| Code | Reason |
|------|--------|
| FINS-001 | Missing or invalid BoP code |
| FINS-002 | Amount exceeds SDA/FIA allowance |
| FINS-003 | Tax clearance not verified (FIA) |
| FINS-004 | Sanctioned beneficiary country |
| FINS-005 | Incomplete originator/beneficiary details |

## Test Scenarios to Cover
- Cross-border R4,999 → no FinSurv report required
- Cross-border R5,000 → FinSurv report auto-generated
- CMA transfer (Namibia) R100,000 → relaxed controls, still logged
- Non-CMA cross-border missing BoP code → block at submission
- FIA transfer without TCS pin → FinSurv rejection FINS-003
""",
            "content_type": "standard",
            "external_id": "PR-FINSURV-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "SA", "regulator": "SARB"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # 4. ISO 20022 pain.001 MESSAGE FORMAT
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "ISO 20022 pain.001 — Customer Credit Transfer Initiation",
            "content": """# ISO 20022 pain.001 — Customer Credit Transfer Initiation

## Overview
pain.001 (Payment Initiation — Customer Credit Transfer Initiation) is the
ISO 20022 message used by customers (or their applications) to instruct their
bank to execute one or more credit transfers. It is the primary message format
for BankservAfrica EFT and is increasingly adopted globally.

## Message Structure (Key Elements)
```
CustomerCreditTransferInitiation (CstmrCdtTrfInitn)
├── GroupHeader (GrpHdr)
│   ├── MessageIdentification (MsgId)        — Unique ID per message
│   ├── CreationDateTime (CreDtTm)           — ISO 8601 timestamp
│   ├── NumberOfTransactions (NbOfTxs)       — Count of payment instructions
│   ├── ControlSum (CtrlSum)                 — Sum of all InstructedAmounts
│   └── InitiatingParty (InitgPty)           — Name + ID of the originator
├── PaymentInformation (PmtInf)              — One or more payment blocks
│   ├── PaymentInformationIdentification     — Block ID
│   ├── PaymentMethod (PmtMtd)              — TRF (Transfer) / CHK (Cheque)
│   ├── RequestedExecutionDate (ReqdExctnDt) — When to execute
│   ├── Debtor (Dbtr)                        — Originator details
│   ├── DebtorAccount (DbtrAcct)             — IBAN or local account
│   ├── DebtorAgent (DbtrAgt)               — Originator's bank BIC
│   └── CreditTransferTransactionInformation (CdtTrfTxInf)
│       ├── PaymentIdentification (PmtId)
│       │   ├── InstructionIdentification     — Instruction-level ID
│       │   └── EndToEndIdentification        — E2E reference (passed to beneficiary)
│       ├── Amount
│       │   └── InstructedAmount (InstdAmt)   — Amount + currency (@Ccy attribute)
│       ├── CreditorAgent (CdtrAgt)          — Beneficiary bank BIC
│       ├── Creditor (Cdtr)                  — Beneficiary name + address
│       ├── CreditorAccount (CdtrAcct)       — IBAN or local account
│       ├── Purpose (Purp)                   — Payment purpose code
│       ├── RegulatoryReporting (RgltryRptg) — BoP code, FinSurv data
│       └── RemittanceInformation (RmtInf)   — Payment reference / invoice
```

## Validation Rules (South Africa — BankservAfrica)
| Field | Rule |
|-------|------|
| MsgId | Unique per originator, max 35 chars, no duplicates within 40 days |
| NbOfTxs | Must equal actual count of CdtTrfTxInf elements |
| CtrlSum | Must equal sum of all InstdAmt values |
| DbtrAcct | Active account with sufficient balance |
| CdtrAgt.BICFI | Valid 8 or 11-char BIC per ISO 9362 |
| InstdAmt@Ccy | Must be ISO 4217 currency code (ZAR for domestic) |
| InstdAmt | > 0 and ≤ R5,000,000 per instruction |
| RgltryRptg | Mandatory for cross-border ≥ R5,000 (FinSurv) |
| EndToEndId | Max 35 chars, recommended unique per transaction |

## Common Rejection Reasons
| Code | Meaning | Typical Cause |
|------|---------|---------------|
| AM04 | Insufficient funds | Debtor balance < InstdAmt + fees |
| AC04 | Closed account | Creditor account is closed |
| AC01 | Incorrect account number | IBAN / account check-digit failure |
| AG01 | Transaction forbidden | Sanctions hit or compliance block |
| FF01 | Invalid file format | XML schema validation failure |
| DT01 | Invalid date | ReqdExctnDt in the past or on a non-business day |

## Test Scenarios to Cover
- Valid pain.001 with single payment → accept
- pain.001 with NbOfTxs mismatch → reject FF01
- pain.001 with CtrlSum mismatch → reject FF01
- Cross-border payment missing RgltryRptg → reject
- Invalid BIC in CdtrAgt → reject AC01
- Amount > R5,000,000 → reject AM02
- Duplicate MsgId within 40-day window → reject as duplicate
""",
            "content_type": "standard",
            "external_id": "PR-ISO20022-PAIN001-001",
            "metadata": {"category": "message_format", "domain": "payments", "format": "pain.001"}
        },
        {
            "title": "ISO 20022 pacs.008 — FI to FI Customer Credit Transfer",
            "content": """# ISO 20022 pacs.008 — FI to FI Customer Credit Transfer

## Overview
pacs.008 is the interbank clearing message sent from the debtor agent (originator
bank) to the creditor agent (beneficiary bank) via the clearing infrastructure.
It is the primary format for BankservAfrica RTC, PayShap, FedNow, and RTP.

## Relationship to pain.001
```
Customer → pain.001 → Originator Bank → pacs.008 → Clearing → Beneficiary Bank
                                                      ↓
                                          pacs.002 (Status Report) → Originator Bank
```

## Key Fields
| Element | Description |
|---------|-------------|
| GrpHdr.MsgId | Unique message ID from the originator bank |
| GrpHdr.SttlmInf | Settlement method (CLRG for clearing, INDA for direct) |
| CdtTrfTxInf.IntrBkSttlmAmt | Interbank settlement amount + currency |
| CdtTrfTxInf.InstdAmt | Original instructed amount (may differ if FX) |
| CdtTrfTxInf.ChrgBr | Charge bearer: DEBT / CRED / SHAR / SLEV |
| CdtTrfTxInf.Dbtr | Originator party details |
| CdtTrfTxInf.Cdtr | Beneficiary party details |
| CdtTrfTxInf.RgltryRptg | Regulatory reporting (BoP, FinSurv, OFAC) |
| CdtTrfTxInf.Purp | Purpose code for categorization |

## Validation for RTC / FedNow
| Rule | RTC (SA) | FedNow (US) |
|------|----------|-------------|
| Max amount | R5,000,000 | $500,000 |
| SLA | < 60 sec | < 20 sec |
| Currency | ZAR only | USD only |
| BIC validation | ISO 9362 | ISO 9362 |
| Settlement | Deferred net | Real-time gross |
""",
            "content_type": "standard",
            "external_id": "PR-ISO20022-PACS008-001",
            "metadata": {"category": "message_format", "domain": "payments", "format": "pacs.008"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # 5. REGULATION E (US) — TIMELINES & CONSUMER PROTECTIONS
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "Regulation E — Electronic Fund Transfer Act Timelines",
            "content": """# Regulation E (12 CFR Part 1005) — Consumer EFT Protections

## Authority
Regulation E implements the Electronic Fund Transfer Act (EFTA) and is enforced
by the Consumer Financial Protection Bureau (CFPB). It protects consumers who
use electronic fund transfers including ACH, debit cards, ATMs, and peer-to-peer.

## Scope
Regulation E applies to:
- ACH debits and credits to consumer accounts
- Debit card transactions (POS and ATM)
- Peer-to-peer transfers (Venmo, Zelle, etc.)
- Payroll direct deposits
- Recurring bill payments
- FedNow and RTP transfers to/from consumer accounts

Does NOT apply to:
- Wire transfers (covered by UCC Article 4A)
- Commercial/business accounts
- Check transactions

## Key Timelines

### Error Resolution Timelines
| Step | Deadline | Notes |
|------|----------|-------|
| Consumer reports error | Within 60 days of statement | Must be written or electronic notice |
| Bank acknowledges receipt | Within 1 business day | Best practice, not mandated |
| Provisional credit issued | Within 10 business days | Mandatory if investigation not complete |
| Investigation complete | Within 45 business days | Standard accounts |
| Investigation complete (extended) | Within 90 business days | New accounts (< 30 days), POS, foreign-initiated |
| Report results to consumer | Within 3 business days of completion | Must explain findings |
| Debit provisional credit (if no error) | 1 business day after notice | Must give advance notice |

### Unauthorized Transfer Liability
| Reporting Window | Consumer Liability Cap |
|-----------------|----------------------|
| Within 2 business days of discovery | $50 maximum |
| After 2 but within 60 days of statement | $500 maximum |
| After 60 days of statement | Unlimited (for subsequent unauthorized transfers) |

### Initial Disclosures
| Requirement | Timing |
|-------------|--------|
| Initial Reg E disclosure | Before first EFT is processed |
| Change-in-terms notice | At least 21 days before effective date |
| Annual error resolution notice | At least once per calendar year |

## Provisional Credit Rules
- If the bank cannot complete its investigation within 10 business days,
  it MUST provision credit for the disputed amount
- The consumer has use of the funds during the investigation
- If the bank later determines no error occurred, it may debit the provisional
  credit but must give the consumer:
  - Written notice of the findings
  - At least 1 business day to adjust before the debit

## Test Scenarios to Cover
- Unauthorized transfer reported within 2 days → liability ≤ $50
- Unauthorized transfer reported on day 5 → liability ≤ $500
- Unauthorized transfer reported on day 70 → unlimited liability warning
- Error reported → provisional credit within 10 business days
- Investigation resolved within 45 days → close with findings
- Investigation on new account → 90-day extended deadline
- Initial Reg E disclosure not shown → compliance violation
""",
            "content_type": "standard",
            "external_id": "PR-REGE-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "US", "regulator": "CFPB"}
        },
        {
            "title": "Regulation E — Remittance Transfer Rule (Subpart B)",
            "content": """# Regulation E — Remittance Transfer Rule (Subpart B)

## Overview
Subpart B of Regulation E (12 CFR 1005.30–1005.36) provides additional
protections for consumers sending international remittances (> $15).

## Key Requirements

### Pre-Payment Disclosure
Before the consumer pays, the remittance provider must disclose:
| Field | Description |
|-------|-------------|
| Exchange rate | Exact rate to be applied |
| Transfer fees | All fees charged by the provider |
| Taxes | Any taxes collected |
| Transfer amount in foreign currency | What the recipient will receive |
| Date of availability | When funds will be available to the recipient |

### Receipt
Within 1 business day of payment, the provider must give a receipt with:
- All pre-payment disclosure items
- Cancellation rights notice
- Error resolution rights notice
- Contact information for the provider and the state regulator

### Cancellation Rights
- Consumer can cancel within **30 minutes** of payment
- Provider must refund the full amount within **3 business days** of cancellation

### Error Resolution (Remittance-Specific)
| Step | Deadline |
|------|----------|
| Consumer reports error | 180 days from date of funds availability |
| Provider investigates | 90 days |
| Provider resolves | 90 days |

## Test Scenarios
- International remittance with pre-payment disclosure → verify all fields
- Cancellation within 30 min → full refund within 3 days
- Cancellation after 30 min → rejection
- Error reported at day 175 → accepted (within 180-day window)
- Error reported at day 185 → rejected (outside window)
""",
            "content_type": "standard",
            "external_id": "PR-REGE-REMIT-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "US", "regulator": "CFPB"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # 6. FEDNOW OPERATING CIRCULAR
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "FedNow Service — Operating Circular & Rules",
            "content": """# FedNow Service — Operating Circular

## Overview
FedNow is the Federal Reserve's instant payment service launched in July 2023.
It enables depository institutions to send and receive payments in real-time,
24×7×365. Governed by Federal Reserve Operating Circular 8 (OC-8).

## Operating Parameters
| Parameter | Value |
|-----------|-------|
| Operating hours | 24×7×365 |
| Settlement | Real-time gross settlement (RTGS) via master accounts |
| SLA | < 20 seconds end-to-end |
| Maximum amount | $500,000 per transaction (default; can be set lower by participant) |
| Minimum amount | $0.01 |
| Currency | USD only |
| Message format | ISO 20022 pacs.008 / pacs.002 / pain.013 (RfP) |
| Participants | Depository institutions with Federal Reserve master accounts |

## Transaction Types
| Type | Message | Description |
|------|---------|-------------|
| Credit Transfer | pacs.008 | Push payment from originator to beneficiary |
| Payment Status | pacs.002 | Confirmation or rejection from beneficiary bank |
| Request for Payment | pain.013 | Beneficiary requests funds from originator |
| RfP Response | pain.014 | Originator accepts or declines the RfP |

## Settlement Model
- **Real-Time Gross Settlement (RTGS)**: Each payment is settled individually
  in the Federal Reserve master accounts of the sending and receiving banks
- **No netting**: Unlike ACH, there is no batch netting
- **Immediate finality**: Once settled, the payment is irrevocable
- **Liquidity management**: Banks must maintain sufficient balances in their
  master accounts; the Fed provides an intraday liquidity management tool

## Participant Obligations
1. **OFAC screening**: All transactions must be screened before accepting
2. **Positive confirmation**: Beneficiary bank must respond within 20 seconds
3. **Fraud controls**: Participants must implement controls for account
   validation, velocity checks, and behavioral analytics
4. **Availability**: Participants must maintain 99.5% uptime

## Reject Reason Codes
| Code | Meaning |
|------|---------|
| AB06 | Timeout — beneficiary bank did not respond within 20 sec |
| AC04 | Closed account |
| AC06 | Blocked account |
| AG01 | Transaction forbidden (sanctions/compliance) |
| AM02 | Not allowed amount (exceeds $500k or participant limit) |
| BE04 | Missing creditor address |
| FF01 | Invalid file format / schema violation |
| MD07 | End customer deceased |
| NARR | Narrative — free-form reason |

## Request for Payment (RfP) Flow
```
Beneficiary Bank → pain.013 (Request for Payment) → FedNow → Originator Bank
         ↑                                                           |
         |                  pain.014 (Accept/Decline)                |
         └───────────────── FedNow ←────────────────────────────────┘
         |
         └── If accepted → pacs.008 (Credit Transfer) → standard flow
```

## Key Differences from ACH
| Feature | FedNow | ACH |
|---------|--------|-----|
| Settlement | Real-time | Batch (T+0/T+1/T+2) |
| Availability | 24×7×365 | Business days + same-day windows |
| Max amount | $500,000 | $1,000,000 (same-day) |
| Irrevocability | Immediate | Return window applies |
| Message format | ISO 20022 | NACHA file format |
| Operator | Federal Reserve | Federal Reserve + EPN |

## Test Scenarios to Cover
- Credit transfer $100 → accept within 20 sec
- Credit transfer $500,001 → reject AM02
- Credit transfer to closed account → reject AC04
- Beneficiary bank timeout (> 20 sec) → reject AB06
- OFAC hit on beneficiary → reject AG01 + escalate
- Request for Payment → originator accepts → credit transfer flows
- Request for Payment → originator declines → pain.014 with rejection
- Transfer on federal holiday → should succeed (24×7×365)
- Liquidity insufficient at sending bank → reject at Fed level
""",
            "content_type": "standard",
            "external_id": "PR-FEDNOW-OC-001",
            "metadata": {"category": "scheme_specification", "domain": "payments", "region": "US", "rail": "FedNow"}
        },
        {
            "title": "FedNow — Liquidity Management & Participant Requirements",
            "content": """# FedNow — Liquidity Management & Participant Requirements

## Master Account Requirements
- All FedNow participants must hold a Federal Reserve master account
- Sufficient balance must be maintained to cover outgoing payments
- The Federal Reserve provides a **FedNow Liquidity Management Tool (LMT)**
  that allows participants to pre-fund a segregated balance for FedNow usage

## Liquidity Management Tool (LMT)
| Feature | Description |
|---------|-------------|
| Pre-funded balance | Dedicated balance for FedNow, separate from Fedwire |
| Transfer in | Participant sends funds from master account → LMT |
| Transfer out | Participant recalls funds from LMT → master account |
| Availability | 24×7 |
| Minimum balance | No minimum, but insufficient balance rejects payments |

## Join Requirements
| Requirement | Details |
|-------------|---------|
| Institution type | Depository institution (bank, credit union, thrift) |
| Master account | Active Federal Reserve master account |
| Testing | Complete end-to-end certification testing |
| Connectivity | FedLine Advantage or FedLine Direct |
| OFAC screening | Must demonstrate real-time OFAC screening capability |
| Fraud controls | Must have account validation + velocity + behavioral checks |

## Operational Monitoring
- Federal Reserve monitors participant response times
- Participants with consistent timeouts may be placed on probation
- Monthly operating reports required
- Annual recertification of connectivity and controls

## Test Scenarios
- Payment when LMT balance is sufficient → success
- Payment when LMT balance is zero → reject at Fed
- LMT transfer-in during peak hours → verify availability
- Participant timeout rate > threshold → verify alerting
""",
            "content_type": "standard",
            "external_id": "PR-FEDNOW-LMT-001",
            "metadata": {"category": "scheme_specification", "domain": "payments", "region": "US", "rail": "FedNow"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # SUPPLEMENTARY — OFAC & BSA/AML (US)
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "OFAC SDN Screening — Payments Compliance",
            "content": """# OFAC Sanctions Screening for Payments

## Authority
The Office of Foreign Assets Control (OFAC), part of the U.S. Treasury
Department, administers economic sanctions programs. All U.S. financial
institutions must screen payments against OFAC lists.

## Screening Lists
| List | Full Name | Updated |
|------|-----------|---------|
| SDN | Specially Designated Nationals & Blocked Persons | Daily |
| SSI | Sectoral Sanctions Identifications | As needed |
| CAPTA | Correspondent Account or Payable-Through Account | As needed |
| NS-MBS | Non-SDN Menu-Based Sanctions | As needed |
| Consolidated | Consolidated Sanctions List | Daily |

## Screening Points
Screening must occur at:
1. **Originator** name, address, ID
2. **Beneficiary** name, address, account
3. **Beneficiary bank** (correspondent banking)
4. **Intermediary banks** in the payment chain
5. **Payment purpose / reference** fields (for prohibited goods/services)

## Match Handling
| Match Type | Action |
|------------|--------|
| Exact match | Block payment, file with OFAC within 10 days |
| Fuzzy match (> threshold) | Hold payment, manual review by compliance |
| No match | Continue processing |

## Timing Requirements
- ACH: Screen before origination (ODFI) and before posting (RDFI)
- FedNow: Screen within the 20-second SLA window
- Wire: Screen before Fedwire release
- RTC (SA equivalent — FICA): Screen before clearing message dispatch

## Test Scenarios
- Beneficiary name matches SDN exactly → block + report
- Beneficiary name fuzzy match (85% similarity) → hold for review
- Sanctioned country in beneficiary address → block
- Payment reference contains prohibited goods keyword → flag
- Screening service timeout → fail-safe (block until cleared)
""",
            "content_type": "standard",
            "external_id": "PR-OFAC-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "US", "regulator": "OFAC"}
        },
        {
            "title": "BSA/AML — Currency Transaction Reporting for Payments",
            "content": """# BSA/AML — Currency Transaction Reporting

## Authority
The Bank Secrecy Act (BSA), enforced by FinCEN, requires financial institutions
to file reports that help detect and prevent money laundering and terrorist
financing.

## Currency Transaction Report (CTR)
| Parameter | Value |
|-----------|-------|
| Threshold | $10,000 in cash (or cash equivalents) in a single business day |
| Filing deadline | Within 15 calendar days |
| Form | FinCEN Form 112 (eFiled via BSA E-Filing) |
| Aggregation | Multiple transactions by same person in same day are aggregated |

**Important**: CTR applies to CASH transactions only (deposits, withdrawals,
currency exchanges). Purely electronic transfers (ACH, wire, FedNow) do NOT
trigger CTR unless they involve cash-in or cash-out.

## Suspicious Activity Report (SAR)
| Parameter | Value |
|-----------|-------|
| Threshold | $5,000 (or any amount if insider involvement suspected) |
| Filing deadline | Within 30 calendar days of detection (60 if no suspect identified) |
| Form | FinCEN Form 111 (eFiled via BSA E-Filing) |
| Ongoing | SARs filed for continuing suspicious activity every 90 days |

## Structuring Detection
- Structuring: Breaking transactions to stay below $10,000 CTR threshold
- Example: 3 × $3,400 cash deposits on the same day = $10,200 → CTR required
- Even if individual amounts are below $10,000, aggregation may trigger CTR
- Intentional structuring is a federal crime (31 USC §5324)

## Test Scenarios
- Cash deposit $10,001 → CTR auto-filed
- Cash deposit $9,999 → no CTR (but monitor for structuring)
- Three cash deposits $3,500 same day → aggregated $10,500 → CTR
- Electronic ACH $50,000 (no cash involved) → no CTR
- Suspicious wire pattern $5,000+ → SAR within 30 days
""",
            "content_type": "standard",
            "external_id": "PR-BSA-CTR-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "US", "regulator": "FinCEN"}
        },

        # ══════════════════════════════════════════════════════════════════════
        # SUPPLEMENTARY — FICA (SA) & NACHA (US)
        # ══════════════════════════════════════════════════════════════════════
        {
            "title": "FICA — South Africa AML/CFT & Sanctions Screening",
            "content": """# Financial Intelligence Centre Act (FICA) — AML/CFT for Payments

## Authority
The Financial Intelligence Centre Act, 2001 (Act 38 of 2001) and its
amendments (FICA Amendment Act 2017) establish South Africa's AML/CFT
framework, enforced by the Financial Intelligence Centre (FIC).

## Customer Due Diligence (CDD)
| Level | When | Required Information |
|-------|------|---------------------|
| Simplified | Low-risk, low-value transactions | Name, ID number |
| Standard | All accountable institutions | Name, ID, address, source of income |
| Enhanced | High-risk (PEPs, high-value, foreign) | Standard + source of wealth, enhanced monitoring |

## Sanctions Screening
- South Africa maintains a **domestic sanctions list** (FIC)
- Banks must also screen against **UN Security Council** consolidated list
- Screening must occur **before** any payment is processed
- Real-time screening required for RTC/PayShap (within the 60/10 sec SLA)

## Reporting Obligations
| Report | Trigger | Deadline |
|--------|---------|----------|
| Suspicious Transaction Report (STR) | Any suspicious activity | Within 15 business days |
| Cash Threshold Report (CTR-SA) | Cash ≥ R25,000 | Within 3 business days |
| Terrorist Property Report (TPR) | Known/suspected terrorist property | Immediately |
| Sanction Match | Match against sanctions list | Immediately block + report |

## Test Scenarios
- Payment with valid KYC → approve
- Payment with expired KYC → block
- Beneficiary matches sanctions list → block + TPR
- Cash deposit R25,000 → auto-generate CTR-SA
- Cash deposit R24,999 → no CTR-SA (monitor for structuring)
- PEP originator + cross-border → enhanced due diligence required
""",
            "content_type": "standard",
            "external_id": "PR-FICA-001",
            "metadata": {"category": "regulation", "domain": "payments", "region": "SA", "regulator": "FIC"}
        },
        {
            "title": "NACHA ACH Operating Rules — Key Rules for Test Scenarios",
            "content": """# NACHA ACH Operating Rules — Key Provisions

## Overview
NACHA (National Automated Clearing House Association) governs the rules for
the ACH network, which processes batch electronic payments in the United States.

## Transaction Types
| SEC Code | Name | Use Case |
|----------|------|----------|
| PPD | Prearranged Payment & Deposit | Consumer recurring (payroll, bills) |
| CCD | Cash Concentration or Disbursement | Corporate payments |
| WEB | Internet-Initiated Entry | Consumer online payments |
| TEL | Telephone-Initiated Entry | Consumer phone payments |
| IAT | International ACH Transaction | Cross-border ACH |

## Same-Day ACH
| Parameter | Value |
|-----------|-------|
| Cut-off windows (ET) | 10:30, 14:45, 16:45 |
| Maximum per-transaction | $1,000,000 |
| Settlement | Same business day |
| Availability | Business days only (no weekends/holidays) |

## Return Codes
| Code | Meaning | Timing |
|------|---------|--------|
| R01 | Insufficient funds | 2 banking days |
| R02 | Account closed | 2 banking days |
| R03 | No account / unable to locate | 2 banking days |
| R04 | Invalid account number | 2 banking days |
| R05 | Unauthorized debit (consumer) | 60 calendar days |
| R07 | Authorization revoked | 60 calendar days |
| R08 | Payment stopped | 2 banking days |
| R10 | Customer advises originator unauthorized | 60 calendar days |
| R29 | Corporate customer advises not authorized | 2 banking days |

## ODFI / RDFI Obligations
- **ODFI** (Originating Depository Financial Institution): Responsible for
  validating the originator, screening for OFAC, and warranting the entry
- **RDFI** (Receiving Depository Financial Institution): Must post credits
  by 08:30 local time on settlement date; must make funds available per Reg CC

## Key Rules for Testing
- Routing number must pass MOD-10 check-digit validation
- Duplicate detection: Same amount, same account, same effective date → flag
- IAT entries require additional OFAC screening and originator/beneficiary detail
- WEB entries require internet-specific authorization
- Same-day ACH after 16:45 ET → rolls to next business day

## Test Scenarios
- Valid PPD credit with correct routing → success
- PPD with invalid routing number (bad check digit) → reject
- Same-day ACH at 16:44 ET → same-day settlement
- Same-day ACH at 16:46 ET → next-day settlement
- Consumer unauthorized debit reported day 55 → return R05 (within 60-day window)
- Consumer unauthorized debit reported day 65 → outside R05 window
- ACH amount $1,000,001 same-day → reject (exceeds limit)
""",
            "content_type": "standard",
            "external_id": "PR-NACHA-001",
            "metadata": {"category": "scheme_specification", "domain": "payments", "region": "US", "rail": "ACH"}
        },
    ]
}


# ══════════════════════════════════════════════════════════════════════════════
# INGESTION
# ══════════════════════════════════════════════════════════════════════════════

async def ingest_payments_rail_knowledge():
    """Ingest payments-rail domain knowledge into the Knowledge Base."""

    print("=" * 60)
    print("Ingesting Payments Rail Knowledge into ZenseAI.QI KB")
    print("=" * 60)

    async with httpx.AsyncClient(timeout=120.0) as client:
        # Health check
        try:
            health = await client.get(f"{KB_URL}/health")
            if health.status_code != 200:
                print("❌ Knowledge Service is not healthy")
                return
            print("[OK] Knowledge Service is healthy")
        except Exception as e:
            print(f"❌ Cannot connect to Knowledge Service at {KB_URL}: {e}")
            return

        # Ingest
        item_count = len(PAYMENTS_RAIL_KNOWLEDGE["items"])
        print(f"\nIngesting {item_count} items into project '{PAYMENTS_RAIL_KNOWLEDGE['project_id']}'...")

        response = await client.post(
            f"{KB_URL}/api/ingest",
            json=PAYMENTS_RAIL_KNOWLEDGE,
        )

        if response.status_code == 200:
            result = response.json()
            print("\n✅ Ingestion Complete!")
            print(f"   Items ingested: {result.get('items_ingested', 0)}")
            print(f"   Items updated:  {result.get('items_updated', 0)}")
            print(f"   Items skipped:  {result.get('items_skipped', 0)}")
            if result.get("errors"):
                print(f"   Errors: {result['errors']}")
        else:
            print(f"❌ Ingestion failed: {response.status_code}")
            print(response.text[:500])

        # Verify
        print("\n" + "=" * 60)
        print("Verifying Payments Rail Knowledge")
        print("=" * 60)

        projects = await client.get(f"{KB_URL}/api/projects/")
        if projects.status_code == 200:
            data = projects.json()
            for proj in data.get("projects", []):
                if proj["external_id"] == "payments-rail":
                    print(f"\n[OK] payments-rail project: {proj['items_count']} items")
                    break
            else:
                print("\n⚠️  payments-rail project not found in project list")


if __name__ == "__main__":
    asyncio.run(ingest_payments_rail_knowledge())
