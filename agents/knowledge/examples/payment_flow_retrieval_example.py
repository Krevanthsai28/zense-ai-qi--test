"""
Example: How to Retrieve Complete Payment Flows from Knowledge Base

This script demonstrates the correct way for agents to retrieve payment flow
chunks from the Knowledge Base, ensuring complete flows are returned with all
required fields for test generation and UAT story creation.
"""

import asyncio
from typing import List

# Import the payment flow retrieval helpers
from core.payments_retrieval import (
    parse_payment_flow_from_kb_item,
    format_flow_for_agent,
    combine_flows_for_end_to_end,
    generate_uat_from_flows,
    generate_acceptance_criteria_from_flows,
    PaymentFlowRetrievalResult,
)


async def example_retrieve_complete_flows():
    """
    Example 1: Retrieve complete payment flows with all fields.
    """
    # Simulated KB retrieval response (from POST /api/retrieve)
    kb_response = {
        "success": True,
        "items": [
            {
                "id": "chunk-1",
                "title": "DebiCheck Mandate Authentication Flow",
                "content": "DebiCheck is a uniquely South African debit collection system...\n\n## Lifecycle Stage\nMandate Registration\n\n## Payment Rail\nDebiCheck\n\n## Actors\n- Customer (Debtor)\n- Debtor Bank\n- Creditor\n- DebiCheck Hub\n\n## Input Messages\n- pain.008\n- camt.055\n\n## Business Rules\n- All collections to be processed in the early morning.\n- Only 2 presentments allowed per payment cycle.\n- Mandate suspended after 7 consecutive failures.\n\n## State Transitions\n- Authorized\n- Suspended\n- Cancelled\n\n## Exceptions\n- 7 consecutive failures\n- disputes\n- failed authorization",
                "similarity_score": 0.89,
                "metadata": {
                    "flow_name": "DebiCheck Mandate Authentication Flow",
                    "flow_category": "mandate",
                    "flow_category_label": "Mandate Lifecycle",
                    "lifecycle_stage": "Mandate Registration",
                    "rail": "DebiCheck",
                    "actors": ["Customer (Debtor)", "Debtor Bank", "Creditor", "DebiCheck Hub", "PASA"],
                    "input_messages": ["pain.008", "camt.055", "pain.007"],
                    "output_messages": ["pacs.002", "camt.056"],
                    "business_rules": [
                        "All collections to be processed in the early morning.",
                        "Only 2 presentments allowed per payment cycle (Recurring + Represented).",
                        "Mandate suspended after 7 consecutive failures.",
                        "Disputes allowed for fraud, amount mismatch, date mismatch only."
                    ],
                    "state_transitions": ["Authorized", "Suspended", "Cancelled"],
                    "exceptions": ["7 consecutive failures", "disputes", "failed authorization timeout"],
                    "upstream_dependencies": ["Customer registration", "Mandate creation by merchant"],
                    "downstream_dependencies": ["Collection processing", "Dispute resolution"],
                    "uat_story_seeds": [
                        "As a Customer, I want to authenticate a mandate using TT1 so that the mandate is authorised according to the TT1 timing and channel rules.",
                        "As a Customer, I want to authenticate a mandate using TT2 so that the mandate is authorised according to the TT2 timing and channel rules.",
                    ],
                    "acceptance_criteria_seeds": [
                        "[Happy Path] Given a valid Customer request, the system shall transition to 'Authorized' state and send confirmation.",
                        "[Happy Path] The system shall correctly process PAIN.008 messages and return a successful acknowledgement within SLA.",
                        "[Negative] When error conditions are met, the system shall transition to 'Suspended' state and notify all affected parties.",
                    ],
                    "test_scenario_seeds": [
                        "TC-HP-01: DebiCheck Mandate Authentication Flow — end-to-end happy path completes without errors.",
                        "TC-MSG: Validate PAIN.008 message structure, mandatory fields, and acknowledgement SLA.",
                    ]
                }
            },
            {
                "id": "chunk-2",
                "title": "DebiCheck Collection Processing",
                "content": "Collection processing for DebiCheck mandates...\n\n## Lifecycle Stage\nPayment Execution\n\n## Payment Rail\nDebiCheck",
                "similarity_score": 0.82,
                "metadata": {
                    "flow_name": "DebiCheck Collection Processing",
                    "flow_category": "payment_execution",
                    "flow_category_label": "Payment Execution",
                    "lifecycle_stage": "Payment Execution",
                    "rail": "DebiCheck",
                    "actors": ["Creditor", "Debtor Bank", "Collection Bank"],
                    "input_messages": ["pain.008"],
                    "business_rules": ["Early morning batch processing"],
                    "upstream_dependencies": ["Authorized mandate"],
                }
            }
        ]
    }
    
    # Parse KB items into structured flow results
    flows: List[PaymentFlowRetrievalResult] = []
    for item in kb_response["items"]:
        flow = parse_payment_flow_from_kb_item(item)
        flows.append(flow)
    
    print("=" * 80)
    print("EXAMPLE 1: Parse and Format Individual Flows")
    print("=" * 80)
    
    for flow in flows:
        print(f"\n### Flow: {flow.flow_name}")
        print(f"Category: {flow.flow_category_label}")
        print(f"Lifecycle: {flow.lifecycle_stage}")
        print(f"Actors: {', '.join(flow.actors[:3])}")
        print(f"Messages: {', '.join(flow.input_messages)}")
        print(f"Business Rules: {len(flow.business_rules)} rules")
        print(f"UAT Stories: {len(flow.uat_story_seeds)} stories")
        print(f"Acceptance Criteria: {len(flow.acceptance_criteria_seeds)} criteria")
        print(f"Similarity: {flow.similarity_score:.2f}")
    
    print("\n" + "=" * 80)
    print("EXAMPLE 2: Format Flow for Agent Consumption")
    print("=" * 80)
    
    # Format first flow with all details
    formatted = format_flow_for_agent(flows[0], include_generated_content=True)
    print(formatted[:1000])  # First 1000 chars
    print("...\n(truncated for brevity)")


async def example_combine_for_end_to_end():
    """
    Example 2: Combine multiple flows for end-to-end scenario.
    """
    # Simulated KB response with multiple related flows
    kb_response = {
        "success": True,
        "items": [
            {"id": "1", "title": "Mandate Registration", "content": "...", "metadata": {"flow_category_label": "Mandate Lifecycle", "lifecycle_stage": "Registration", "actors": ["Customer", "Bank"], "upstream_dependencies": [], "downstream_dependencies": ["Payment Initiation"]}},
            {"id": "2", "title": "Payment Initiation", "content": "...", "metadata": {"flow_category_label": "Payment Execution", "lifecycle_stage": "Initiation", "actors": ["Merchant", "Bank"], "input_messages": ["pain.008"], "upstream_dependencies": ["Mandate Registration"], "downstream_dependencies": ["Clearing"]}},
            {"id": "3", "title": "Clearing Process", "content": "...", "metadata": {"flow_category_label": "Clearing & Settlement", "lifecycle_stage": "Clearing", "actors": ["Clearing House"], "upstream_dependencies": ["Payment Initiation"], "downstream_dependencies": ["Settlement"]}},
            {"id": "4", "title": "Payment Return Handling", "content": "...", "metadata": {"flow_category_label": "Exception / Error Handling", "exceptions": ["insufficient funds", "invalid account"], "input_messages": ["pain.007"]}},
        ]
    }
    
    flows = [parse_payment_flow_from_kb_item(item) for item in kb_response["items"]]
    
    print("\n" + "=" * 80)
    print("EXAMPLE 3: Combine Flows for End-to-End Scenario")
    print("=" * 80)
    
    combined = combine_flows_for_end_to_end(flows)
    print(combined)


async def example_generate_uat_and_ac():
    """
    Example 3: Generate UAT stories and acceptance criteria from flows.
    """
    # Simulated KB response
    kb_response = {
        "success": True,
        "items": [
            {
                "id": "1",
                "title": "Flow 1",
                "content": "...",
                "metadata": {
                    "uat_story_seeds": [
                        "As a Customer, I want to authenticate a mandate using TT1.",
                        "As a Customer, I want to track the real-time status of my mandate.",
                    ],
                    "acceptance_criteria_seeds": [
                        "[Happy Path] Given a valid Customer request, the system shall transition to 'Authorized' state.",
                        "[Negative] When error conditions are met, the system shall transition to 'Suspended' state.",
                    ],
                }
            },
            {
                "id": "2",
                "title": "Flow 2",
                "content": "...",
                "metadata": {
                    "uat_story_seeds": [
                        "As a Merchant, I want to initiate a collection request.",
                    ],
                    "acceptance_criteria_seeds": [
                        "[Happy Path] The system shall correctly process PAIN.008 messages.",
                        "[Boundary] The system shall reject requests that exceed maximum field values.",
                    ],
                }
            }
        ]
    }
    
    flows = [parse_payment_flow_from_kb_item(item) for item in kb_response["items"]]
    
    print("\n" + "=" * 80)
    print("EXAMPLE 4: Generate UAT Stories and Acceptance Criteria")
    print("=" * 80)
    
    uat_stories = generate_uat_from_flows(flows)
    print("\n### UAT User Stories (Deduplicated)")
    for i, story in enumerate(uat_stories, 1):
        print(f"{i}. {story}")
    
    acceptance_criteria = generate_acceptance_criteria_from_flows(flows)
    print("\n### Acceptance Criteria (Deduplicated)")
    for i, ac in enumerate(acceptance_criteria, 1):
        print(f"{i}. {ac}")


async def example_agent_integration():
    """
    Example 4: How an agent should integrate KB retrieval.
    """
    print("\n" + "=" * 80)
    print("EXAMPLE 5: Agent Integration Pattern")
    print("=" * 80)
    
    print("""
# In your agent code (e.g., CaseGeni, TestOpt, etc.):

from core.payments_retrieval import (
    parse_payment_flow_from_kb_item,
    format_flow_for_agent,
    combine_flows_for_end_to_end,
    generate_uat_from_flows,
)

async def retrieve_payment_flows_for_test_generation(
    kb_client,
    project_id: str,
    query: str,
):
    '''
    Retrieve complete payment flows from KB for test case generation.
    
    Returns:
        - Parsed flows with all fields
        - Formatted context for LLM
        - Pre-generated UAT stories and acceptance criteria
    '''
    # Step 1: Call KB retrieve endpoint
    kb_response = await kb_client.retrieve(
        project_id=project_id,
        query=query,
        limit=10,  # Get more for better coverage
        filters={
            "min_score": 0.7,  # Only relevant chunks
        },
        include_global=True,  # Include payment rail standards from global KB
    )
    
    # Step 2: Parse into structured flows
    flows = [
        parse_payment_flow_from_kb_item(item)
        for item in kb_response.get("items", [])
    ]
    
    # Step 3: Filter for payment flows only (if needed)
    payment_flows = [
        f for f in flows 
        if f.flow_category in ["mandate", "payment_execution", "clearing_settlement", "exception"]
    ]
    
    # Step 4: Combine for end-to-end context
    if len(payment_flows) > 1:
        end_to_end_context = combine_flows_for_end_to_end(payment_flows)
    else:
        end_to_end_context = format_flow_for_agent(payment_flows[0]) if payment_flows else ""
    
    # Step 5: Extract UAT stories and AC from metadata
    uat_stories = generate_uat_from_flows(payment_flows)
    acceptance_criteria = generate_acceptance_criteria_from_flows(payment_flows)
    
    # Step 6: Build LLM prompt with complete context
    prompt = f'''
You are generating test cases for a payment system.

## Retrieved Payment Flows

{end_to_end_context}

## Pre-Generated UAT Stories

{chr(10).join(f"- {s}" for s in uat_stories[:5])}

## Pre-Generated Acceptance Criteria

{chr(10).join(f"- {ac}" for ac in acceptance_criteria[:10])}

## Task

Generate comprehensive test scenarios covering:
1. Happy path flows (using the state transitions and business rules above)
2. Negative scenarios (using the exceptions and error conditions above)
3. Boundary conditions (using the business rules above)
4. End-to-end integration (using the dependencies above)

Ensure all test cases reference specific message types ({', '.join(payment_flows[0].input_messages[:3])})
and actors ({', '.join(payment_flows[0].actors[:3])}).
'''
    
    return {
        "flows": payment_flows,
        "context": end_to_end_context,
        "uat_stories": uat_stories,
        "acceptance_criteria": acceptance_criteria,
        "llm_prompt": prompt,
    }

# Usage:
result = await retrieve_payment_flows_for_test_generation(
    kb_client=knowledge_client,
    project_id="paymentrails",
    query="DebiCheck mandate authentication and collection processing",
)

print(f"Retrieved {len(result['flows'])} complete payment flows")
print(f"Generated {len(result['uat_stories'])} UAT stories")
print(f"Generated {len(result['acceptance_criteria'])} acceptance criteria")

# Use result['llm_prompt'] for test case generation
test_cases = await llm.generate(result['llm_prompt'])
    """)


async def main():
    """Run all examples."""
    await example_retrieve_complete_flows()
    await example_combine_for_end_to_end()
    await example_generate_uat_and_ac()
    await example_agent_integration()


if __name__ == "__main__":
    asyncio.run(main())
