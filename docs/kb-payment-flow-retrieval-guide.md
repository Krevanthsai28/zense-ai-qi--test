# Payment Flow KB Retrieval Guide

## Overview

This guide explains how agents should retrieve payment flow chunks from the Knowledge Base to ensure complete flows are returned with all required fields for test generation, UAT story creation, and end-to-end scenario stitching.

## ✅ What You Get from KB Retrieval

When you upload a payment system document and retrieve it, each chunk contains:

### Core Content (Searchable via Vector Embeddings)
- ✅ Full flow definition
- ✅ Lifecycle stage
- ✅ Payment rail (DebiCheck, ACH, SEPA, etc.)
- ✅ Actors
- ✅ Input/output messages (ISO 20022, ACH)
- ✅ Business rules
- ✅ State transitions
- ✅ Exceptions
- ✅ Upstream dependencies
- ✅ Downstream dependencies

### Metadata (Available in chunk.metadata)
- ✅ Pre-generated UAT user stories
- ✅ Pre-generated acceptance criteria
- ✅ Pre-generated test scenarios
- ✅ Pre-generated negative test cases
- ✅ Flow category and classification

## 🔍 How to Retrieve Complete Flows

### Step 1: Call KB Retrieve Endpoint

```python
from agents.knowledge.client import KnowledgeBaseClient

kb_client = KnowledgeBaseClient(base_url="http://localhost:8009")

response = await kb_client.retrieve(
    project_id="paymentrails",
    query="DebiCheck mandate authentication",
    limit=10,  # Get more chunks for better coverage
    filters={"min_score": 0.7},  # Only relevant results
    include_global=True,  # Include payment rail standards
)
```

### Step 2: Parse into Structured Flows

```python
from core.payments_retrieval import parse_payment_flow_from_kb_item

flows = [
    parse_payment_flow_from_kb_item(item)
    for item in response["items"]
]

# Each flow now has:
for flow in flows:
    print(f"Flow: {flow.flow_name}")
    print(f"Actors: {flow.actors}")
    print(f"Messages: {flow.input_messages}")
    print(f"Rules: {flow.business_rules}")
    print(f"UAT Stories: {flow.uat_story_seeds}")
```

### Step 3: Combine for End-to-End Scenarios

```python
from core.payments_retrieval import combine_flows_for_end_to_end

# Combine related flows into a complete journey
end_to_end_context = combine_flows_for_end_to_end(flows)

# Result shows:
# - Mandate Registration → Payment Execution → Clearing → Settlement
# - Exception flows grouped separately
# - All actors, messages, rules across the entire flow
```

### Step 4: Generate UAT Stories and Acceptance Criteria

```python
from core.payments_retrieval import (
    generate_uat_from_flows,
    generate_acceptance_criteria_from_flows
)

# Extract pre-generated stories from metadata
uat_stories = generate_uat_from_flows(flows)
acceptance_criteria = generate_acceptance_criteria_from_flows(flows)

# Use as seeds for test generation or refine with LLM
```

## 📋 Agent Integration Pattern

### Example: Test Generation Agent

```python
async def generate_tests_from_kb(project_id: str, query: str):
    # 1. Retrieve complete flows
    kb_response = await kb_client.retrieve(
        project_id=project_id,
        query=query,
        limit=10,
    )
    
    # 2. Parse into structured format
    flows = [parse_payment_flow_from_kb_item(item) for item in kb_response["items"]]
    
    # 3. Combine for context
    context = combine_flows_for_end_to_end(flows)
    
    # 4. Extract generated content
    uat_stories = generate_uat_from_flows(flows)
    acceptance_criteria = generate_acceptance_criteria_from_flows(flows)
    
    # 5. Build LLM prompt
    prompt = f"""
Generate test cases for these payment flows:

{context}

Pre-generated UAT Stories:
{chr(10).join(f"- {s}" for s in uat_stories)}

Pre-generated Acceptance Criteria:
{chr(10).join(f"- {ac}" for ac in acceptance_criteria[:10])}

Generate comprehensive test scenarios covering:
- Happy path (using state transitions: {flows[0].state_transitions})
- Negative cases (using exceptions: {flows[0].exceptions})
- Message validation (for messages: {flows[0].input_messages})
- Actor interactions (involving: {flows[0].actors})
"""
    
    # 6. Generate with LLM
    test_cases = await llm.generate(prompt)
    
    return test_cases
```

## 🎯 Key Benefits

### ✅ Complete Flows, Not Fragments
- Each chunk contains ALL required fields
- No need to piece together information from multiple chunks
- Business rules, actors, messages all in one place

### ✅ End-to-End Scenarios
- Combine multiple flows to show complete journey
- See dependencies: Mandate → Payment → Clearing → Settlement
- Understand error flows and exception handling

### ✅ Pre-Generated Test Content
- UAT stories already created from flow metadata
- Acceptance criteria already structured (Happy Path, Negative, Boundary)
- Test scenarios already outlined
- Use as seeds or generate fresh content

### ✅ Avoid Fragmentation
- Flow-based chunking ensures semantic completeness
- Related sections merged during upload
- No orphaned business rules or isolated message lists

## 📚 Files

| File | Purpose |
|------|---------|
| `core/payments_retrieval.py` | Helper functions for parsing and formatting flows |
| `examples/payment_flow_retrieval_example.py` | Complete examples showing usage patterns |
| `core/payments_extractor.py` | Chunking logic (creates complete flows during upload) |

## 🚀 Quick Start

1. **Upload your payment document** via Knowledge Base connector
   - System automatically detects payment domain
   - Chunks by complete flows (not slides)
   - Extracts all required fields

2. **Retrieve with proper query**
   ```python
   response = await kb_client.retrieve(
       project_id="your-project",
       query="mandate authentication flow",
       limit=5,
   )
   ```

3. **Parse and format**
   ```python
   flows = [parse_payment_flow_from_kb_item(item) for item in response["items"]]
   formatted = format_flow_for_agent(flows[0])
   ```

4. **Use in your agent**
   - Access all flow fields: `flow.business_rules`, `flow.actors`, etc.
   - Generate tests using pre-generated seeds
   - Combine flows for end-to-end context

## ✅ Verification Checklist

After retrieving flows, verify:

- [ ] Each flow has a complete narrative (not just a slide title)
- [ ] Business rules are present
- [ ] Actors are listed
- [ ] Input/output messages are identified
- [ ] State transitions are documented
- [ ] Dependencies show flow sequence
- [ ] UAT stories are available in metadata
- [ ] Acceptance criteria are available in metadata

If any of these are missing, the document may not have been detected as a payment flow. Check that it contains payment-specific keywords (mandate, payment, clearing, ISO 20022, ACH, etc.).

## 🔍 Troubleshooting

**Problem:** Retrieved chunks are fragmented (missing rules, actors, etc.)

**Solution:** The document wasn't detected as a payment flow. Ensure it contains:
- Payment rail names (DebiCheck, ACH, SEPA, FedNow, etc.)
- Message types (pain.008, pacs.008, camt.055, etc.)
- Payment lifecycle keywords (mandate, clearing, settlement)

**Problem:** UAT stories and acceptance criteria are missing

**Solution:** These are in metadata, not content. Use:
```python
flow = parse_payment_flow_from_kb_item(item)
uat_stories = flow.uat_story_seeds  # From metadata
```

**Problem:** End-to-end scenario doesn't show dependencies

**Solution:** Dependencies are auto-extracted from keywords like "triggered by", "requires", "leads to". Ensure source document has these relationship phrases.

---

**Summary:** Use the helper functions in `core/payments_retrieval.py` to ensure complete flows are retrieved, combined, and formatted correctly for agent consumption. This avoids fragmented outputs and provides rich context for test generation and UAT story creation.
