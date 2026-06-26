"""
ZenseAI.QI Knowledge Service — Payment Flow Retrieval Helpers

Specialized helpers for retrieving and formatting payment flow chunks
from the Knowledge Base. Ensures complete flows are returned with all
required fields for test generation, UAT story creation, and end-to-end
scenario stitching.
"""

from typing import List, Dict, Any, Optional
from dataclasses import dataclass


@dataclass
class PaymentFlowRetrievalResult:
    """Structured result from payment flow KB retrieval."""
    
    # Core flow information
    flow_name: str
    flow_category: str
    flow_category_label: str
    full_content: str
    
    # Structured fields
    lifecycle_stage: str = ""
    rail: str = ""
    actors: List[str] = None
    input_messages: List[str] = None
    output_messages: List[str] = None
    business_rules: List[str] = None
    state_transitions: List[str] = None
    exceptions: List[str] = None
    upstream_dependencies: List[str] = None
    downstream_dependencies: List[str] = None
    
    # Generation seeds (from metadata)
    uat_story_seeds: List[str] = None
    acceptance_criteria_seeds: List[str] = None
    test_scenario_seeds: List[str] = None
    negative_case_seeds: List[str] = None
    
    # Metadata
    similarity_score: float = 0.0
    chunk_metadata: Dict[str, Any] = None
    
    def __post_init__(self):
        """Initialize empty lists."""
        if self.actors is None:
            self.actors = []
        if self.input_messages is None:
            self.input_messages = []
        if self.output_messages is None:
            self.output_messages = []
        if self.business_rules is None:
            self.business_rules = []
        if self.state_transitions is None:
            self.state_transitions = []
        if self.exceptions is None:
            self.exceptions = []
        if self.upstream_dependencies is None:
            self.upstream_dependencies = []
        if self.downstream_dependencies is None:
            self.downstream_dependencies = []
        if self.uat_story_seeds is None:
            self.uat_story_seeds = []
        if self.acceptance_criteria_seeds is None:
            self.acceptance_criteria_seeds = []
        if self.test_scenario_seeds is None:
            self.test_scenario_seeds = []
        if self.negative_case_seeds is None:
            self.negative_case_seeds = []
        if self.chunk_metadata is None:
            self.chunk_metadata = {}


def parse_payment_flow_from_kb_item(item: Dict[str, Any]) -> PaymentFlowRetrievalResult:
    """
    Parse a KB retrieve item into a structured PaymentFlowRetrievalResult.
    
    Extracts all payment flow fields from both the content and metadata,
    providing a complete view of the flow for test generation and story creation.
    
    Args:
        item: KB item from /api/retrieve response (with metadata)
    
    Returns:
        PaymentFlowRetrievalResult with all fields populated
    """
    metadata = item.get("metadata", {})
    
    return PaymentFlowRetrievalResult(
        flow_name=metadata.get("flow_name", item.get("title", "Unnamed Flow")),
        flow_category=metadata.get("flow_category", "payment_execution"),
        flow_category_label=metadata.get("flow_category_label", "Payment Execution"),
        full_content=item.get("content", ""),
        
        # Structured fields from metadata
        lifecycle_stage=metadata.get("lifecycle_stage", ""),
        rail=metadata.get("rail", ""),
        actors=metadata.get("actors", []),
        input_messages=metadata.get("input_messages", []),
        output_messages=metadata.get("output_messages", []),
        business_rules=metadata.get("business_rules", []),
        state_transitions=metadata.get("state_transitions", []),
        exceptions=metadata.get("exceptions", []),
        upstream_dependencies=metadata.get("upstream_dependencies", []),
        downstream_dependencies=metadata.get("downstream_dependencies", []),
        
        # Generation seeds from metadata
        uat_story_seeds=metadata.get("uat_story_seeds", []),
        acceptance_criteria_seeds=metadata.get("acceptance_criteria_seeds", []),
        test_scenario_seeds=metadata.get("test_scenario_seeds", []),
        negative_case_seeds=metadata.get("negative_case_seeds", []),
        
        # Metadata
        similarity_score=item.get("similarity_score", 0.0),
        chunk_metadata=metadata,
    )


def format_flow_for_agent(flow: PaymentFlowRetrievalResult, include_generated_content: bool = True) -> str:
    """
    Format a payment flow for agent consumption with complete structure.
    
    Args:
        flow: Parsed payment flow result
        include_generated_content: If True, includes UAT stories and AC from metadata
    
    Returns:
        Formatted markdown string with all flow details
    """
    sections = []
    
    # Header
    sections.append(f"# {flow.flow_name}")
    sections.append(f"**Category:** {flow.flow_category_label}")
    if flow.rail:
        sections.append(f"**Payment Rail:** {flow.rail}")
    if flow.lifecycle_stage:
        sections.append(f"**Lifecycle Stage:** {flow.lifecycle_stage}")
    sections.append("")
    
    # Full content
    sections.append("## Flow Description")
    sections.append(flow.full_content)
    sections.append("")
    
    # Actors
    if flow.actors:
        sections.append("## Actors")
        for actor in flow.actors:
            sections.append(f"- {actor}")
        sections.append("")
    
    # Messages
    if flow.input_messages:
        sections.append("## Input Messages")
        for msg in flow.input_messages:
            sections.append(f"- {msg}")
        sections.append("")
    
    if flow.output_messages:
        sections.append("## Output Messages")
        for msg in flow.output_messages:
            sections.append(f"- {msg}")
        sections.append("")
    
    # Business Rules
    if flow.business_rules:
        sections.append("## Business Rules")
        for rule in flow.business_rules:
            sections.append(f"- {rule}")
        sections.append("")
    
    # State Transitions
    if flow.state_transitions:
        sections.append("## State Transitions")
        for state in flow.state_transitions:
            sections.append(f"- {state}")
        sections.append("")
    
    # Exceptions
    if flow.exceptions:
        sections.append("## Exceptions")
        for exc in flow.exceptions:
            sections.append(f"- {exc}")
        sections.append("")
    
    # Dependencies
    if flow.upstream_dependencies:
        sections.append("## Upstream Dependencies")
        for dep in flow.upstream_dependencies:
            sections.append(f"- {dep}")
        sections.append("")
    
    if flow.downstream_dependencies:
        sections.append("## Downstream Dependencies")
        for dep in flow.downstream_dependencies:
            sections.append(f"- {dep}")
        sections.append("")
    
    # Generated content (optional)
    if include_generated_content:
        if flow.uat_story_seeds:
            sections.append("## UAT User Stories")
            for story in flow.uat_story_seeds:
                sections.append(f"- {story}")
            sections.append("")
        
        if flow.acceptance_criteria_seeds:
            sections.append("## Acceptance Criteria")
            for ac in flow.acceptance_criteria_seeds:
                sections.append(f"- {ac}")
            sections.append("")
        
        if flow.test_scenario_seeds:
            sections.append("## Test Scenarios")
            for test in flow.test_scenario_seeds:
                sections.append(f"- {test}")
            sections.append("")
    
    return "\n".join(sections)


def combine_flows_for_end_to_end(flows: List[PaymentFlowRetrievalResult]) -> str:
    """
    Combine multiple related payment flows into an end-to-end scenario.
    
    Groups flows by category and shows the complete journey from mandate
    registration through payment execution to settlement and exception handling.
    
    Args:
        flows: List of payment flow results (should be related/sequential)
    
    Returns:
        Formatted markdown showing complete end-to-end flow
    """
    if not flows:
        return "No flows to combine."
    
    sections = []
    
    # Header
    sections.append("# End-to-End Payment Flow Scenario")
    sections.append("")
    sections.append("Combined view of related payment flows showing the complete journey:")
    sections.append("")
    
    # Group by category
    by_category = {}
    for flow in flows:
        cat = flow.flow_category_label
        if cat not in by_category:
            by_category[cat] = []
        by_category[cat].append(flow)
    
    # Standard flow order
    category_order = [
        "Mandate Lifecycle",
        "Payment Execution",
        "Clearing & Settlement",
        "Exception / Error Handling",
        "Compliance & Screening",
        "Supporting Rule / Policy",
    ]
    
    # Output flows in logical order
    for cat_label in category_order:
        if cat_label in by_category:
            sections.append(f"## {cat_label}")
            sections.append("")
            for flow in by_category[cat_label]:
                sections.append(f"### {flow.flow_name}")
                if flow.lifecycle_stage:
                    sections.append(f"**Stage:** {flow.lifecycle_stage}")
                
                # Key details
                if flow.actors:
                    sections.append(f"**Actors:** {', '.join(flow.actors[:5])}")
                if flow.input_messages:
                    sections.append(f"**Messages:** {', '.join(flow.input_messages[:5])}")
                
                # Show first few rules
                if flow.business_rules:
                    sections.append("**Key Rules:**")
                    for rule in flow.business_rules[:3]:
                        sections.append(f"- {rule}")
                
                # Dependencies show flow sequence
                if flow.upstream_dependencies:
                    sections.append(f"**Triggered by:** {flow.upstream_dependencies[0]}")
                if flow.downstream_dependencies:
                    sections.append(f"**Triggers:** {flow.downstream_dependencies[0]}")
                
                sections.append("")
    
    # Add remaining categories not in standard order
    for cat_label in by_category.keys():
        if cat_label not in category_order:
            sections.append(f"## {cat_label}")
            sections.append("")
            for flow in by_category[cat_label]:
                sections.append(f"### {flow.flow_name}")
                sections.append("")
    
    # Summary section
    sections.append("## Summary")
    sections.append(f"- **Total Flows:** {len(flows)}")
    sections.append(f"- **Categories:** {', '.join(by_category.keys())}")
    
    # Collect all actors across flows
    all_actors = set()
    for flow in flows:
        all_actors.update(flow.actors)
    if all_actors:
        sections.append(f"- **Participants:** {', '.join(sorted(all_actors)[:10])}")
    
    # Collect all messages
    all_messages = set()
    for flow in flows:
        all_messages.update(flow.input_messages)
        all_messages.update(flow.output_messages)
    if all_messages:
        sections.append(f"- **Message Types:** {', '.join(sorted(all_messages)[:10])}")
    
    return "\n".join(sections)


def generate_uat_from_flows(flows: List[PaymentFlowRetrievalResult]) -> List[str]:
    """
    Generate UAT user stories from retrieved payment flows.
    
    Combines the pre-generated story seeds from all flows and deduplicates.
    Agents can use these as a starting point or generate fresh ones.
    
    Args:
        flows: List of payment flow results
    
    Returns:
        List of UAT user story strings
    """
    stories = []
    seen = set()
    
    for flow in flows:
        for story in flow.uat_story_seeds:
            # Deduplicate by story content (normalized)
            normalized = story.lower().strip()
            if normalized not in seen:
                seen.add(normalized)
                stories.append(story)
    
    return stories


def generate_acceptance_criteria_from_flows(flows: List[PaymentFlowRetrievalResult]) -> List[str]:
    """
    Generate acceptance criteria from retrieved payment flows.
    
    Combines the pre-generated AC seeds from all flows and deduplicates.
    
    Args:
        flows: List of payment flow results
    
    Returns:
        List of acceptance criteria strings
    """
    criteria = []
    seen = set()
    
    for flow in flows:
        for ac in flow.acceptance_criteria_seeds:
            # Deduplicate by AC content (normalized)
            normalized = ac.lower().strip()
            if normalized not in seen:
                seen.add(normalized)
                criteria.append(ac)
    
    return criteria
