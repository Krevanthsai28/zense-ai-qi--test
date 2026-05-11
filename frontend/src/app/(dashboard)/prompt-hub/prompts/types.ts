/**
 * QI PromptHub — Shared Types & Category Metadata
 */

export type PromptCategory =
  | "test-strategy"
  | "framework-migration"
  | "test-data"
  | "api-testing"
  | "performance"
  | "bdd-scenarios"
  | "security"
  | "accessibility"
  | "ci-cd"
  | "documentation"
  | "code-review"
  | "defect-analysis"
  | "contract-testing"
  | "visual-regression";

export interface PromptVariable {
  key: string;
  label: string;
  type: "text" | "select";
  options?: string[];
  default?: string;
}

export interface Prompt {
  id: string;
  title: string;
  description: string;
  category: PromptCategory;
  tags: string[];
  variables: PromptVariable[];
  template: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  modelHint?: string;
}

export const CATEGORY_META: Record<PromptCategory, { label: string; icon: string; color: string }> = {
  "test-strategy": { label: "Test Strategy", icon: "🎯", color: "bg-blue-500/10 text-blue-600 border-blue-200" },
  "framework-migration": { label: "Framework Migration", icon: "🔄", color: "bg-orange-500/10 text-orange-600 border-orange-200" },
  "test-data": { label: "Test Data Generation", icon: "🗃️", color: "bg-emerald-500/10 text-emerald-600 border-emerald-200" },
  "api-testing": { label: "API Testing", icon: "🔌", color: "bg-purple-500/10 text-purple-600 border-purple-200" },
  "performance": { label: "Performance Testing", icon: "⚡", color: "bg-yellow-500/10 text-yellow-700 border-yellow-200" },
  "bdd-scenarios": { label: "BDD Scenarios", icon: "📝", color: "bg-indigo-500/10 text-indigo-600 border-indigo-200" },
  "security": { label: "Security Testing", icon: "🔒", color: "bg-red-500/10 text-red-600 border-red-200" },
  "accessibility": { label: "Accessibility", icon: "♿", color: "bg-teal-500/10 text-teal-600 border-teal-200" },
  "ci-cd": { label: "CI/CD Pipelines", icon: "🚀", color: "bg-cyan-500/10 text-cyan-600 border-cyan-200" },
  "documentation": { label: "Documentation", icon: "📄", color: "bg-gray-500/10 text-gray-600 border-gray-200" },
  "code-review": { label: "Test Code Review", icon: "🔍", color: "bg-pink-500/10 text-pink-600 border-pink-200" },
  "defect-analysis": { label: "Defect Analysis", icon: "🐛", color: "bg-rose-500/10 text-rose-600 border-rose-200" },
  "contract-testing": { label: "Contract Testing", icon: "🤝", color: "bg-violet-500/10 text-violet-600 border-violet-200" },
  "visual-regression": { label: "Visual Regression", icon: "👁️", color: "bg-fuchsia-500/10 text-fuchsia-600 border-fuchsia-200" },
};
