# Knowledge Base Chunk Structure Reference

## What Each Payment Flow Chunk Contains

When you upload a payment system document (DebiCheck, ACH, ISO 20022, etc.) via the Knowledge Base connector, each chunk is structured with complete flow information for optimal RAG retrieval.

### ✅ Chunk Content (Searchable via Vector Embeddings)

Each chunk includes these sections in the `content` field:

#### 1. **Full Flow Definition**
- Complete narrative from the original document
- Flow name and description
- Context and purpose

#### 2. **Lifecycle Stage**
- E.g., "Mandate Registration", "Payment Initiation", "Clearing", "Settlement"
- Shows where in the end-to-end process this flow sits

#### 3. **Payment Rail**
- E.g., "DebiCheck", "FedNow", "ACH", "SEPA", "SWIFT", "ISO 20022"
- Identifies the payment system or standard

#### 4. **Actors**
- All parties involved in the flow
- E.g., "Customer", "Debtor Bank", "Creditor", "Clearing House", "DebiCheck Hub"
- Originator, Beneficiary, ODFI, RDFI, etc.

#### 5. **Input Messages**
- ISO 20022 messages: pain.008, pacs.008, camt.055, pain.007
- ACH message types: PPD, CCD, WEB, CTX
- Other protocol-specific messages

#### 6. **Output Messages**
- Response and confirmation messages
- Same format as input messages

#### 7. **Business Rules**
- All constraints, requirements, and policies
- E.g., "All collections to be processed in the early morning"
- E.g., "Only 2 presentments allowed per payment cycle"
- E.g., "Mandate suspended after 7 consecutive failures"

#### 8. **State Transitions**
- All possible states the flow can enter
- E.g., "Authorized", "Suspended", "Cancelled", "Completed", "Rejected"

#### 9. **Exceptions**
- Error conditions and handling
- E.g., "7 consecutive failures", "disputes", "timeouts", "returns"

#### 10. **Upstream Dependencies**
- What must happen before this flow
- E.g., "Triggered by: mandate registration"
- E.g., "Requires: customer authentication"

#### 11. **Downstream Dependencies**
- What happens after this flow
- E.g., "Triggers: collection processing"
- E.g., "Leads to: dispute resolution"

---

## 📋 Flow Category Coverage

The extractor automatically classifies chunks into these categories:

### ✅ Mandate Lifecycle
**Category:** `mandate`

**Covers:**
- DebiCheck mandate flows (TT1, TT2, TT3)
- ACH mandate registration
- eMandate authentication
- Mandate amendment, suspension, cancellation

**Example Flows:**
- DebiCheck Mandate Authentication (TT1/TT2/TT3)
- ACH Direct Debit Authorization
- Standing Instruction Registration

---

### ✅ Payment Lifecycle
**Category:** `payment_execution`

**Covers:**
- Payment initiation
- Credit transfers
- Debit orders
- Payment authorization and posting
- Confirmation flows

**Example Flows:**
- Credit Transfer Initiation (pain.001)
- Direct Debit Collection (pain.008)
- Payment Status Report (pain.002)

---

### ✅ Clearing & Settlement
**Category:** `clearing_settlement`

**Covers:**
- Clearing cycles
- Settlement processes
- Netting
- Liquidity management
- Settlement finality

**Example Flows:**
- Multilateral Netting
- Gross Settlement (RTGS)
- End-of-Day Settlement
- Liquidity Check

---

### ✅ Exception Handling
**Category:** `exception`

**Covers:**
- Returns (return reason codes)
- Disputes and chargebacks
- Rejections
- Reversals
- Retries and timeouts

**Example Flows:**
- Payment Return Processing (pain.007)
- Dispute Resolution
- Failed Payment Retry Logic
- Chargeback Handling

---

### Additional Categories

#### Compliance & Screening
**Category:** `compliance`

**Covers:**
- OFAC screening
- AML/CFT checks
- Sanctions screening
- KYC verification

#### Supporting Rules
**Category:** `supporting_rule`

**Covers:**
- General policies
- Configuration rules
- Reference data

---

## 📦 Example: DebiCheck Mandate Flow Chunk

```markdown
# DebiCheck Mandate Authentication Flow

DebiCheck is a uniquely South African debit collection system powered to protect 
consumers and service providers from debit fraud. Consumers authenticate mandates 
digitally through their bank.

About DebiCheck:
- Digital consumer confirmation (mandate authentication)
- Unique mandate reference
- Real-time notification
- Mandate control and visibility
- Multi-factor authentication
- Verification of merchant details

## Lifecycle Stage
Mandate Registration

## Payment Rail
DebiCheck

## Actors
- Customer (Debtor)
- Debtor Bank
- Creditor (Merchant/Service Provider)
- Collection Bank
- DebiCheck Hub
- PASA (Payment Association of South Africa)

## Input Messages
- pain.008 (Collection Request)
- camt.055 (Cancellation Request)
- pain.007 (Recall Request)

## Output Messages
- pacs.002 (Payment Status Report)
- camt.056 (Cancellation Status Report)

## Business Rules
- All collections to be processed in the early morning.
- Only 2 presentments will be allowed in a payment cycle (Recurring + Represented).
- Line Limit → Maximum amount limit (bank specific) which the Payee can load per 
  instalment per Payer.
- The mandate will be suspended and instalments cancelled if there are 7 consecutive 
  failures.
- Disputes → Allowed for fraud, mismatch on amount, and collection dates only.
- Tracking → 1-10 days of tracking cycle can be enabled on request for collections.

## State Transitions
- Authorized
- Suspended
- Cancelled

## Exceptions
- 7 consecutive failures → mandate suspension
- Disputes (fraud, amount mismatch, date mismatch)
- Failed authorization (timeout at 8pm for TT1, 2 days for TT2)

## Upstream Dependencies
- Customer registration in bank's system
- Mandate creation by merchant
- PASA connectivity established

## Downstream Dependencies
- Collection processing (early morning batch)
- Dispute resolution process
- Settlement with PASA

---

## Authentication Types

### TT1 (Real-Time)
Mandates sent to the debtor bank in real time. The mandate can be authorized 
immediately or until 8pm same day. Commonly used for single mandate requests.

### TT2 (Overnight Batch)
Mandates are sent overnight. Customer has two days to action the request. 
Commonly used for batch mandate files.

### TT3 (Point of Sale)
Uses card present authentication at POS to immediately authorize the DebiCheck 
mandate, enabling efficient authorization during initial transaction.
```

---

## 🚫 What's NOT in Chunk Content (Metadata Only)

These generated fields are stored in **metadata** only to avoid polluting embeddings:

- ❌ UAT User Stories (auto-generated)
- ❌ Acceptance Criteria (auto-generated)
- ❌ Test Scenarios (auto-generated)
- ❌ Negative Test Cases (auto-generated)

**Why?** These are synthetic/derived content. Agents can generate fresh test content from the actual flow data instead of recycling pre-generated seeds.

**Where are they?** Available in `chunk.metadata`:
```python
chunk.metadata = {
  "flow_name": "DebiCheck Mandate Authentication",
  "flow_category": "mandate",
  "actors": [...],
  "business_rules": [...],
  "uat_story_seeds": [...],        # ← Here
  "acceptance_criteria_seeds": [...],  # ← Here
  "test_scenario_seeds": [...],    # ← Here
  "negative_case_seeds": [...]     # ← Here
}
```

---

## 🔍 How to Verify

After uploading a document:

```bash
POST /api/kb/proxy/retrieve
{
  "project_id": "your-project",
  "query": "mandate authentication",
  "limit": 3
}
```

**Check each returned chunk contains:**
- ✅ Full flow narrative
- ✅ Lifecycle Stage section
- ✅ Payment Rail section
- ✅ Actors section
- ✅ Input/Output Messages sections
- ✅ Business Rules section
- ✅ State Transitions section
- ✅ Exceptions section
- ✅ Dependencies sections

**Should NOT contain:**
- ❌ "UAT User Stories" section
- ❌ "Acceptance Criteria" section
- ❌ "Test Scenarios" section

---

## Summary

✅ **Full flow definition** → First section (narrative text)  
✅ **Lifecycle stage** → Dedicated section  
✅ **Input/output messages** → Dedicated sections (ISO/ACH)  
✅ **Actor interactions** → Dedicated section  
✅ **Business rules** → Dedicated section  
✅ **State transitions** → Dedicated section  
✅ **Exceptions** → Dedicated section  
✅ **Upstream/downstream dependencies** → Dedicated sections  

✅ **Mandate lifecycle** → Classified as "mandate" category  
✅ **Payment lifecycle** → Classified as "payment_execution" category  
✅ **Clearing & settlement** → Classified as "clearing_settlement" category  
✅ **Exception handling** → Classified as "exception" category  

**Result:** Complete, self-contained payment flow chunks ready for RAG retrieval! 🎯
