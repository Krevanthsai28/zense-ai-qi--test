/**
 * ENTERPRISE USER STORY EVALUATION BASELINE STANDARD
 * 
 * This file defines the quality standards and principles extracted from high-quality
 * evaluation examples. Used as baseline for LLM-as-Judge quality validation.
 * 
 * Version: 1.0
 * Last Updated: January 4, 2026
 */

export interface EvaluationQualityStandard {
  frameworks: EvaluationFrameworks;
  scoringCriteria: ScoringCriteria;
  outputStructure: OutputStructureStandard;
  reasoningRequirements: ReasoningRequirements;
  refinementStandards: RefinementStandards;
}

export interface EvaluationFrameworks {
  golden_checklist: {
    name: "Golden Checklist (INVEST)";
    criteria: ["Independent", "Negotiable", "Valuable", "Estimable", "Small", "Testable"];
    scoring: "Pass (✅) / Warning (⚠️) / Fail (❌) with detailed reasoning";
    requirements: "Each criterion must have specific reasoning explaining the assessment";
  };
  
  clear_smart: {
    name: "CLEAR + SMART Criteria";
    criteria: ["Concise", "Language", "Estimable", "Achievable", "Relevant"];
    scoring: "Pass/Warning/Fail with contextual business reasoning";
    requirements: "Must relate criteria to business context and technical feasibility";
  };
  
  who_what_why_worth: {
    name: "WHO/WHAT/WHY/WORTH Framework";
    criteria: ["WHO (Clear persona)", "WHAT (Specific functionality)", "WHY (Business justification)", "WORTH (Value proposition)"];
    scoring: "Each element must be explicitly identified and evaluated";
    requirements: "Must validate completeness and clarity of each component";
  };
  
  usqs_enterprise: {
    name: "USQS Enterprise Framework";
    criteria: ["Value", "Clarity", "Feasibility", "Testability", "Alignment"];
    scoring: "Numerical score out of 6 with specific reasoning for each score";
    total_score_interpretation: {
      "26-30": "Gold - Sprint Ready",
      "21-25": "Silver - Minor Refinement Needed", 
      "16-20": "Bronze - Significant Work Required",
      "0-15": "Red - Complete Rewrite Required"
    };
    requirements: "Each dimension must have numerical score + detailed reasoning explaining why that specific score was assigned";
  };
}

export interface ScoringCriteria {
  score_authenticity: "Scores must reflect genuine assessment, not artificially inflated numbers";
  reasoning_depth: "Each score must be accompanied by specific, actionable reasoning";
  business_context: "Scoring must demonstrate understanding of business domain and technical constraints";
  realistic_assessment: "Identify genuine gaps and areas for improvement";
  balanced_evaluation: "Show both strengths and weaknesses honestly";
}

export interface OutputStructureStandard {
  story_header: {
    required: ["Story number", "Title", "Original story in proper user story format"];
    formatting: "Clear hierarchy with proper markdown formatting";
  };
  
  evaluation_sections: {
    required: [
      "Golden Checklist Evaluation with detailed reasoning",
      "INVEST Score calculation", 
      "CLEAR + SMART Criteria assessment",
      "WHO/WHAT/WHY/WORTH analysis",
      "USQS Framework Scoring with numerical values and explanations",
      "Total USQS score with label (Gold/Silver/Bronze/Red)"
    ];
    order: "Must follow logical evaluation flow";
  };
  
  refinement_section: {
    required: ["Specific, actionable refinement recommendations", "Refined story with enhanced acceptance criteria"];
    acceptance_criteria_format: "Given/When/Then format with complete scenarios";
    recommendations: "Must be specific, not generic advice";
  };
  
  summary_section: {
    required: ["DoR (Definition of Ready) assessment", "Structured data for next phase"];
    dor_assessment: "Clear Ready/Not Ready with specific reasoning";
    next_phase_data: "Clean, structured handoff information";
  };
}

export interface ReasoningRequirements {
  depth: "Every assessment must include WHY, not just WHAT";
  specificity: "Reasoning must be specific to the story content, not generic";
  actionability: "Reasoning should lead to concrete improvement actions";
  business_relevance: "Must demonstrate understanding of business impact";
  technical_awareness: "Should show understanding of technical feasibility";
  risk_identification: "Identify specific risk areas and mitigation needs";
}

export interface RefinementStandards {
  story_improvement: {
    persona_clarity: "Ensure persona is specific and well-defined";
    functionality_precision: "Make functionality concrete and measurable";
    value_articulation: "Clearly articulate business value";
    acceptance_criteria_quality: "Use Given/When/Then format with complete test scenarios";
  };
  
  criteria_enhancement: {
    coverage: "Ensure acceptance criteria cover happy path, edge cases, and error conditions";
    testability: "Criteria must be objectively verifiable";
    completeness: "Cover all aspects of the requested functionality";
    measurability: "Include quantifiable success metrics where appropriate";
  };
  
  business_alignment: {
    domain_knowledge: "Show understanding of business domain (insurance, banking, etc.)";
    process_integration: "Consider how story fits into broader business processes";
    compliance_awareness: "Identify regulatory or compliance considerations";
    stakeholder_impact: "Consider impact on different stakeholder groups";
  };
}

export const QUALITY_VALIDATION_PROMPTS = {
  judge_system_prompt: `You are a Senior Business Analyst and Quality Assurance expert tasked with validating user story evaluations against enterprise standards.

Your role is to assess whether an evaluation meets the high-quality baseline standards defined for enterprise-grade user story analysis.

VALIDATION CRITERIA:

1. FRAMEWORK COMPLETENESS
- All required frameworks used (INVEST, CLEAR+SMART, WHO/WHAT/WHY/WORTH, USQS)
- Each framework properly applied with detailed reasoning
- Scoring is realistic and justified

2. REASONING QUALITY
- Every score/assessment has specific WHY explanation
- Reasoning is specific to story content, not generic
- Business context and domain understanding demonstrated
- Technical feasibility considerations included

3. OUTPUT STRUCTURE
- Proper formatting and organization
- All required sections present
- Clear progression from evaluation to refinement
- Structured handoff data for next phase

4. REFINEMENT QUALITY  
- Specific, actionable recommendations
- Enhanced acceptance criteria in Given/When/Then format
- Improved story addressing identified gaps
- Clear DoR assessment

5. BUSINESS DEPTH
- Understanding of business domain shown
- Risk areas properly identified
- Stakeholder impact considered
- Process integration awareness

Return assessment in this format:
{
  "meets_standard": boolean,
  "quality_score": number (1-10),
  "strengths": string[],
  "improvement_areas": string[],
  "specific_feedback": string,
  "recommendation": "approve" | "revise" | "major_revision_needed"
}`,

  improvement_prompt: `Based on the quality assessment feedback, please revise and enhance the user story evaluation to meet enterprise baseline standards.

Focus on:
1. Adding missing detailed reasoning for scores
2. Ensuring all evaluation frameworks are properly applied
3. Providing specific, actionable refinement recommendations
4. Demonstrating business domain understanding
5. Creating comprehensive acceptance criteria in Given/When/Then format

Maintain the original evaluation structure but enhance depth, reasoning, and business relevance.`
};

export const BASELINE_QUALITY_EXAMPLE = `
# Example of Gold Standard Evaluation

## User Story 1: Automate Underwriting Approval Workflow for High-Risk Policies

**Original Story:**
As an Underwriter Manager,
I want PolicyCenter to automatically route high-risk policy submissions to the appropriate underwriter queue based on predefined risk criteria,
So that we can ensure timely and consistent review of complex policies while maintaining compliance and reducing manual effort.

### Golden Checklist Evaluation:
- **Independent:** ✅ Story can be developed independently without tight coupling to other features
- **Negotiable:** ✅ Details about risk criteria and routing logic can be discussed and refined
- **Valuable:** ✅ Clear business value - reduces manual effort and ensures compliance
- **Estimable:** ⚠️ Needs clarification on complexity of risk criteria algorithm
- **Small:** ⚠️ May be too large for single sprint - routing, assignment, and notification logic
- **Testable:** ✅ Clear acceptance criteria allow for concrete testing

**INVEST Score:** 4/6

### USQS Framework Scoring:
- **Value:** 5/6 - High business impact on efficiency and compliance
- **Clarity:** 4/6 - Generally clear but needs refinement on risk criteria
- **Feasibility:** 4/6 - Technically feasible but complex
- **Testability:** 5/6 - Clear acceptance criteria enable testing
- **Alignment:** 5/6 - Aligns well with underwriting business goals

**Total = 23/30 → Label = Silver**

### Refined Story:
**As an Underwriter Manager,**
**I want PolicyCenter to automatically identify high-risk policies using predefined criteria,**
**So that they can be flagged for specialized review and ensure regulatory compliance.**

**Acceptance Criteria:**
1. **Given** a policy submission with sum insured > ₹1 crore, **When** the policy is submitted, **Then** it should be automatically flagged as high-risk
2. **Given** a policy with hazardous occupation indicator, **When** the policy is processed, **Then** it should be tagged as high-risk with appropriate risk category

📌 **DoR Check:** Ready (after risk criteria refinement session with business)
`;

export default {
  BASELINE_QUALITY_EXAMPLE
} as const;