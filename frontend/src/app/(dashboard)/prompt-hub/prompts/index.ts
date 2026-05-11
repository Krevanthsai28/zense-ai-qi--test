/**
 * QI PromptHub — Prompt Library (barrel export)
 */

export { CATEGORY_META } from "./types";
export type { Prompt, PromptCategory, PromptVariable } from "./types";

import { TEST_STRATEGY_PROMPTS } from "./test-strategy";
import { FRAMEWORK_MIGRATION_PROMPTS } from "./framework-migration";
import { TEST_DATA_PROMPTS } from "./test-data";
import { API_TESTING_PROMPTS } from "./api-testing";
import { PERFORMANCE_PROMPTS } from "./performance";
import { BDD_PROMPTS } from "./bdd-scenarios";
import { SECURITY_PROMPTS } from "./security";
import { ACCESSIBILITY_PROMPTS } from "./accessibility";
import { CI_CD_PROMPTS } from "./ci-cd";
import { DOCUMENTATION_PROMPTS } from "./documentation";
import { CODE_REVIEW_PROMPTS } from "./code-review";
import { DEFECT_ANALYSIS_PROMPTS } from "./defect-analysis";
import { CONTRACT_TESTING_PROMPTS } from "./contract-testing";
import { VISUAL_REGRESSION_PROMPTS } from "./visual-regression";

import type { Prompt } from "./types";

export const PROMPTS: Prompt[] = [
  ...TEST_STRATEGY_PROMPTS,
  ...FRAMEWORK_MIGRATION_PROMPTS,
  ...TEST_DATA_PROMPTS,
  ...API_TESTING_PROMPTS,
  ...PERFORMANCE_PROMPTS,
  ...BDD_PROMPTS,
  ...SECURITY_PROMPTS,
  ...ACCESSIBILITY_PROMPTS,
  ...CI_CD_PROMPTS,
  ...DOCUMENTATION_PROMPTS,
  ...CODE_REVIEW_PROMPTS,
  ...DEFECT_ANALYSIS_PROMPTS,
  ...CONTRACT_TESTING_PROMPTS,
  ...VISUAL_REGRESSION_PROMPTS,
];

// Re-export individual arrays for category-level access
export {
  TEST_STRATEGY_PROMPTS,
  FRAMEWORK_MIGRATION_PROMPTS,
  TEST_DATA_PROMPTS,
  API_TESTING_PROMPTS,
  PERFORMANCE_PROMPTS,
  BDD_PROMPTS,
  SECURITY_PROMPTS,
  ACCESSIBILITY_PROMPTS,
  CI_CD_PROMPTS,
  DOCUMENTATION_PROMPTS,
  CODE_REVIEW_PROMPTS,
  DEFECT_ANALYSIS_PROMPTS,
  CONTRACT_TESTING_PROMPTS,
  VISUAL_REGRESSION_PROMPTS,
};
