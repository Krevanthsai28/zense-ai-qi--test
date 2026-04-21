# DeepSpeci vs Requirement-Evaluation Agent Comparison

**Date:** April 3, 2026  
**Purpose:** Analyze both agents and identify features to adopt in DeepSpeci

---

## Overview

| Aspect | requirement-evaluation (TypeScript) | DeepSpeci (Python) |
|--------|-------------------------------------|-------------------|
| **Language** | TypeScript/Node.js | Python |
| **Location** | `agents/other-agents/src/agents/requirement-evaluation/` | `agents/deepspeci/` |
| **Primary Focus** | User story evaluation with multiple frameworks | Comprehensive quality gates + story generation |
| **LLM Usage** | Heavy (LLM-as-Judge pattern) | Balanced (deterministic gates + LLM for generation) |

---

## Framework Comparison

### requirement-evaluation Frameworks

| Framework | Description | Scoring |
|-----------|-------------|---------|
| **INVEST** | Independent, Negotiable, Valuable, Estimable, Small, Testable | Pass ✅ / Warning ⚠️ / Fail ❌ |
| **CLEAR+SMART** | Concise, Language, Estimable, Achievable, Relevant | Pass/Warning/Fail |
| **WHO/WHAT/WHY/WORTH** | Persona, Functionality, Justification, Value | Element-by-element validation |
| **USQS Enterprise** | Value, Clarity, Feasibility, Testability, Alignment | 1-6 per dimension, 30 total |

**USQS Score Labels:**
- 26-30: **Gold** - Sprint Ready
- 21-25: **Silver** - Minor Refinement Needed
- 16-20: **Bronze** - Significant Work Required
- 0-15: **Red** - Complete Rewrite Required

### DeepSpeci Frameworks

| Framework | Description | Scoring |
|-----------|-------------|---------|
| **6Cs** | Clarity, Completeness, Consistency, Correctness, Checkable, Context | 1-5 per dimension, weighted average |
| **INVEST** | Same as above | Boolean per criterion |
| **9 Quality Gates** | Specialized assessments | 0-100 per gate, weighted overall |

**Quality Gates:**
1. Gate 1: 6Cs Quality (15%)
2. Gate 2: Regulatory Compliance (20%)
3. Gate 3: MoSCoW Prioritization (10%)
4. Gate 4: OKR Alignment (5%)
5. Gate 5: Feasibility Assessment (10%)
6. Gate 6: Security Assessment (15%)
7. Gate 7: Duplicate Detection (pass/fail)
8. Gate 8: Test Readiness (10%)
9. Gate 9: Risk Evaluation (15%)

---

## Strengths Analysis

### ✅ What's BETTER in requirement-evaluation

#### 1. LLM-as-Judge Quality Validation Pattern ⭐⭐⭐
```typescript
class LLMQualityValidator {
  private maxIterations = 2;
  private qualityThreshold = 7;
  
  async validateOutput(input, output, phase): Promise<ValidationResult> {
    // Iteratively improves output until quality threshold met
  }
}
```
**Why it's good:**
- Self-correcting feedback loop
- Ensures consistent output quality
- Catches issues that rule-based systems miss
- Maximum 2 iterations prevents infinite loops

#### 2. WHO/WHAT/WHY/WORTH Framework ⭐⭐
- **WHO**: Explicit persona validation
- **WHAT**: Functionality precision check
- **WHY**: Business justification requirement
- **WORTH**: Value proposition validation

**Why it's good:**
- Ensures story completeness from multiple angles
- Business-focused validation
- Easy to understand and communicate

#### 3. Intuitive Quality Labels ⭐⭐
| Score | Label | Meaning |
|-------|-------|---------|
| 26-30 | 🥇 Gold | Sprint Ready |
| 21-25 | 🥈 Silver | Minor Refinement |
| 16-20 | 🥉 Bronze | Significant Work |
| 0-15 | 🔴 Red | Complete Rewrite |

**Why it's good:**
- More intuitive than 0-100 scores
- Better stakeholder communication
- Clear action guidance

#### 4. Detailed Reasoning Requirements ⭐⭐
Every assessment must include:
- WHY the score was given (not just WHAT)
- Specific examples from the story
- Actionable improvement suggestions

#### 5. Definition of Ready (DoR) Assessment ⭐
- Explicit "Ready/Not Ready" verdict
- Clear criteria checklist
- Structured handoff data

---

### ✅ What's BETTER in DeepSpeci

#### 1. 9 Specialized Quality Gates ⭐⭐⭐
**Much more comprehensive coverage:**
- Regulatory compliance (critical for enterprise)
- Security assessment
- Risk evaluation
- MoSCoW prioritization
- OKR alignment

**Why it's good:**
- Enterprise-grade validation
- Domain-specific checks
- Compliance-ready

#### 2. Deterministic Scoring ⭐⭐⭐
Quality gates use regex/NLP, not LLM:
```python
_VAGUE_WORDS = {"quickly", "easily", "seamless", ...}
_VAGUE_RE = re.compile(r"\b(" + "|".join(_VAGUE_WORDS) + r")\b")
```

**Why it's good:**
- Consistent results (no LLM variability)
- Fast execution (< 1 second)
- Cost-effective (no LLM API calls for scoring)
- Auditable and explainable

#### 3. 6Cs Framework ⭐⭐
More granular than INVEST:
| Dimension | Weight | Focus |
|-----------|--------|-------|
| Clarity | 20% | No vague terms, specific actors |
| Completeness | 20% | All info present, no gaps |
| Consistency | 15% | Terminology, no conflicts |
| Correctness | 15% | Business rules accurate |
| Checkable | 15% | BDD acceptance criteria |
| Context | 15% | Domain, regulatory, integration |

#### 4. Domain Detection ⭐⭐
Auto-detects domain context:
- Insurance
- Banking/Finance
- Healthcare
- E-commerce
- General Software

Adapts validation to domain-specific requirements.

#### 5. NLP Preprocessing ⭐⭐
Offline analysis (no LLM):
- Vague language detection
- Contradiction identification
- Duplicate story detection
- Criteria structure validation

#### 6. BDD Acceptance Criteria Enforcement ⭐⭐
- Given/When/Then format required
- Sequential numbering (AC1, AC2, AC3...)
- Automatic reformatting

---

## Recommendations: Features to Add to DeepSpeci

### 🔴 High Priority

#### 1. LLM-as-Judge Validation Loop
**Add a final quality validation pass:**
```python
class QualityValidator:
    max_iterations = 2
    quality_threshold = 7  # out of 10
    
    def validate_and_improve(self, stories, result):
        """Final pass to ensure output quality."""
        assessment = self._assess_quality(result)
        if assessment.score < self.quality_threshold:
            return self._improve_output(stories, result, assessment)
        return result
```

**Implementation location:** New file `agents/deepspeci/agents/quality_validator.py`

#### 2. Quality Labels (Gold/Silver/Bronze/Red)
**Map existing scores to intuitive labels:**
```python
def get_quality_label(score: float) -> tuple[str, str]:
    """Returns (label, emoji) for a quality score."""
    if score >= 90:
        return ("Gold", "🥇")
    elif score >= 75:
        return ("Silver", "🥈")
    elif score >= 60:
        return ("Bronze", "🥉")
    else:
        return ("Red", "🔴")
```

**Implementation location:** Add to `agents/deepspeci/config/gate_config.py`

#### 3. WHO/WHAT/WHY/WORTH Check
**Add as sub-check in 6Cs gate:**
```python
def _check_who_what_why_worth(story: dict) -> dict:
    desc = story.get("description", "")
    return {
        "who": bool(re.search(r"As\s+a\s+\w+", desc, re.I)),
        "what": bool(re.search(r"I\s+want\s+", desc, re.I)),
        "why": bool(re.search(r"So\s+that\s+", desc, re.I)),
        "worth": _has_value_proposition(desc)
    }
```

---

### 🟡 Medium Priority

#### 4. Detailed Reasoning Export
Add "WHY" explanation to each gate result:
```python
gate_results = {
    "gate_1_6cs": {
        "score": 85,
        "pass": True,
        "reasoning": "Story has clear actor (Admin User) and specific action..."
    }
}
```

#### 5. Explicit DoR Assessment
Add to final output:
```python
{
    "dor_assessment": {
        "ready": True,
        "checklist": {
            "clear_persona": True,
            "specific_action": True,
            "business_value": True,
            "acceptance_criteria": True,
            "testable": True
        },
        "blocking_issues": []
    }
}
```

---

### 🟢 Low Priority

#### 6. CLEAR+SMART as Optional View
Could be added as alternative framework display in UI.

---

## Implementation Roadmap

| Phase | Feature | Effort | Impact |
|-------|---------|--------|--------|
| 1 | Quality Labels (Gold/Silver/Bronze) | 1 day | High |
| 2 | WHO/WHAT/WHY/WORTH Check | 2 days | Medium |
| 3 | DoR Assessment | 1 day | Medium |
| 4 | LLM-as-Judge Validation | 3-5 days | High |
| 5 | Detailed Reasoning Export | 2 days | Medium |

---

## Conclusion

**DeepSpeci is already more comprehensive** with its 9 quality gates and deterministic scoring. The key improvements to adopt from requirement-evaluation are:

1. **LLM-as-Judge pattern** for final quality assurance
2. **Intuitive Gold/Silver/Bronze labels** for better UX
3. **Explicit DoR assessment** for clearer sprint readiness

These additions would make DeepSpeci the most complete user story evaluation tool, combining:
- Enterprise-grade quality gates (DeepSpeci strength)
- Self-correcting quality validation (requirement-evaluation strength)
- Intuitive stakeholder communication (requirement-evaluation strength)
