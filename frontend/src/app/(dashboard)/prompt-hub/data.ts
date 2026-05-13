/**
 * QI PromptHub — Curated Prompt Library Data
 * 
 * This file re-exports from the modular prompts/ directory.
 * Each category has its own file for maintainability.
 */

export { PROMPTS, CATEGORY_META } from "./prompts";
export type { Prompt, PromptCategory, PromptVariable } from "./prompts";

// Individual category exports for direct access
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
} from "./prompts";
