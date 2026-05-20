/**
 * baseline.ts — Single Source of Truth for DeepSpeci Evaluation Frameworks
 *
 * This file defines the criteria used by the Golden Checklist Evaluator
 * and USQS Enterprise scorer. The Python baseline_adapter.py parses this
 * file at runtime — do NOT move or rename it.
 */

export const evaluationFrameworks = {

  // ── 1. Golden Checklist (INVEST) ────────────────────────────────
  golden_checklist: {
    name: "Golden Checklist (INVEST)",
    criteria: ["Independent", "Negotiable", "Valuable", "Estimable", "Small", "Testable"],
    scoring: "Pass / Warning / Fail with detailed reasoning",
  },

  // ── 2. CLEAR + SMART Criteria ───────────────────────────────────
  clear_smart: {
    name: "CLEAR + SMART Criteria",
    criteria: ["Concise", "Language", "Estimable", "Achievable", "Relevant"],
    scoring: "Pass / Warning / Fail with contextual business reasoning",
  },

  // ── 3. WHO / WHAT / WHY / WORTH Framework ──────────────────────
  who_what_why_worth: {
    name: "WHO/WHAT/WHY/WORTH Framework",
    criteria: [
      "WHO (Clear persona)",
      "WHAT (Specific functionality)",
      "WHY (Business justification)",
      "WORTH (Value proposition)",
    ],
    scoring: "Each element must be explicitly identified and evaluated",
  },

  // ── 4. USQS Enterprise Scoring ─────────────────────────────────
  usqs_enterprise: {
    name: "USQS Enterprise Quality Score",
    criteria: ["Value", "Clarity", "Feasibility", "Testability", "Alignment"],
    max_score_per_criterion: 6,
    total_max: 30,
    score_labels: {
      "26-30": "Gold - Sprint Ready",
      "21-25": "Silver - Minor Refinement Needed",
      "16-20": "Bronze - Significant Work Required",
      "0-15": "Red - Complete Rewrite Required",
    },
  },
};
