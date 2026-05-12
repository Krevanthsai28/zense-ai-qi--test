// ─── WCAG Configuration ───────────────────────────────────────────────────────

export type WcagLevel = "wcag2a" | "wcag2aa" | "wcag2aaa";

export type ScanMode = "single" | "crawl";

export type AuthType = "none" | "password" | "cookie" | "oauth" | "custom";

export type POURCategory = "perceivable" | "operable" | "understandable" | "robust";

export type ViolationSeverity = "critical" | "serious" | "moderate" | "minor";

// ─── Authentication Configuration ─────────────────────────────────────────────

export interface PasswordAuth {
  type: "password";
  password: string;
}

export interface CookieAuth {
  type: "cookie";
  cookies: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
  }>;
}

export interface OAuthAuth {
  type: "oauth";
  token: string;
  tokenType?: "Bearer" | "Basic";
  headerName?: string; // defaults to "Authorization"
}

export interface CustomAuth {
  type: "custom";
  /** Login page URL (optional - will use websiteUrl if not provided) */
  loginUrl?: string;
  /** Username or email for login */
  username: string;
  /** Password for login */
  password: string;
  /** CSS selector to verify login success (optional) */
  successIndicator?: string;
  // Note: Selectors are auto-detected using Playwright MCP
}

export type AuthConfig = 
  | { type: "none" }
  | PasswordAuth
  | CookieAuth
  | OAuthAuth
  | CustomAuth;

// ─── Request Payload ─────────────────────────────────────────────────────────

export interface AccessibilityInput {
  /** Base URL of the website to audit */
  websiteUrl: string;
  /** Project name for report storage */
  projectName: string;
  /** WCAG conformance level to test against */
  wcagLevel: WcagLevel;
  /** Single page or multi-page crawl */
  scanMode: ScanMode;
  /** Include non-WCAG best practices */
  includeBestPractices: boolean;
  /** Specific paths to audit (optional, for selective scanning) */
  pagePaths: string[];
  /** Maximum crawl depth for multi-page mode */
  crawlDepth: number;
  /** Use AI-powered crawl (Playwright MCP) for intelligent page discovery */
  useAICrawl: boolean;
  /** Authentication configuration */
  auth: AuthConfig;
  /** Custom HTTP headers */
  customHeaders: Record<string, string>;
  /** Wait time for dynamic content (ms) */
  waitTime: number;
  /** Viewport width */
  viewportWidth: number;
  /** Viewport height */
  viewportHeight: number;
  /** LLM Provider ID (e.g., azure_foundry, google_gemini) */
  llm_provider?: string;
  /** LLM Model name */
  llm_model?: string;
  /** LLM Temperature */
  llm_temperature?: number;
  /** Knowledge Base project IDs for grounding */
  kb_project_ids?: string[];
}

// ─── Violation Details ────────────────────────────────────────────────────────

export interface ViolationNode {
  html: string;
  target: string;
  failureSummary: string;
}

export interface Violation {
  id: string;
  impact: ViolationSeverity;
  description: string;
  help: string;
  helpUrl: string;
  wcagTags: string[];
  wcagCriteria: string;
  pourCategory: POURCategory;
  nodeCount: number;
  nodes: ViolationNode[];
  remediation: string;
}

// ─── Page Result ──────────────────────────────────────────────────────────────

export interface PageAuditResult {
  url: string;
  path: string;
  title: string;
  violations: Violation[];
  passCount: number;
  incompleteCount: number;
  inapplicableCount: number;
  screenshot?: string; // base64 or path
  auditedAt: string;
  error?: string;
}

// ─── Aggregate Statistics ─────────────────────────────────────────────────────

export interface SeverityCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

export interface POURCounts {
  perceivable: number;
  operable: number;
  understandable: number;
  robust: number;
}

export interface AuditSummary {
  totalPages: number;
  totalViolations: number;
  uniqueViolations: number;
  totalPasses: number;
  passRate: number;
  severityCounts: SeverityCounts;
  pourCounts: POURCounts;
  topIssues: Array<{
    id: string;
    description: string;
    count: number;
    severity: ViolationSeverity;
  }>;
}

// ─── Full Audit Report ────────────────────────────────────────────────────────

export interface AuditReport {
  id: string;
  projectId: string;  // Used for file downloads
  projectName: string;
  websiteUrl: string;
  wcagLevel: WcagLevel;
  scanMode: ScanMode;
  startedAt: string;
  completedAt: string;
  duration: number; // ms
  summary: AuditSummary;
  pages: PageAuditResult[];
  exportPaths: {
    html: string;
    json: string;
    markdown: string;
  };
}

// ─── Wizard Steps ─────────────────────────────────────────────────────────────

export type WizardStep = "config" | "auth" | "review" | "results";

// ─── Status ───────────────────────────────────────────────────────────────────

export type AuditStatus = "idle" | "running" | "complete" | "error";

export interface AuditProgress {
  phase: "initializing" | "authenticating" | "crawling" | "auditing" | "generating-report" | "complete";
  currentPage: number;
  totalPages: number;
  currentUrl?: string;
  message: string;
}

// ─── Stored Project ───────────────────────────────────────────────────────────

export interface AccessibilityProject {
  id: string;
  name: string;
  websiteUrl: string;
  wcagLevel: WcagLevel;
  createdAt: string;
  lastAuditAt: string;
  totalViolations: number;
  passRate: number;
  reportPath: string;
}

// ─── Default Values ───────────────────────────────────────────────────────────

export const DEFAULT_INPUT: AccessibilityInput = {
  websiteUrl: "",
  projectName: "",
  wcagLevel: "wcag2aa",
  scanMode: "single",
  includeBestPractices: true,
  pagePaths: [],
  crawlDepth: 2,
  useAICrawl: false,
  auth: { type: "none" },
  customHeaders: {},
  waitTime: 1500,
  viewportWidth: 1280,
  viewportHeight: 720,
};

export const WCAG_LEVEL_LABELS: Record<WcagLevel, string> = {
  wcag2a: "WCAG 2.1 Level A",
  wcag2aa: "WCAG 2.1 Level AA",
  wcag2aaa: "WCAG 2.1 Level AAA",
};

export const SEVERITY_COLORS: Record<ViolationSeverity, string> = {
  critical: "text-red-600 bg-red-100 dark:bg-red-900/30",
  serious: "text-orange-600 bg-orange-100 dark:bg-orange-900/30",
  moderate: "text-yellow-600 bg-yellow-100 dark:bg-yellow-900/30",
  minor: "text-green-600 bg-green-100 dark:bg-green-900/30",
};

export const POUR_COLORS: Record<POURCategory, string> = {
  perceivable: "text-blue-600 bg-blue-100 dark:bg-blue-900/30",
  operable: "text-purple-600 bg-purple-100 dark:bg-purple-900/30",
  understandable: "text-teal-600 bg-teal-100 dark:bg-teal-900/30",
  robust: "text-pink-600 bg-pink-100 dark:bg-pink-900/30",
};

// ─── AI-Powered Features ──────────────────────────────────────────────────────

export interface AIExecutiveSummary {
  headline: string;
  overallStatus: "passed" | "needs-work" | "critical";
  summary: string;
  keyFindings: string[];
  topPriorities: string[];
  recommendations: string[];
  complianceStatement: string;
}

export interface AIRemediation {
  explanation: string;
  impact: string;
  steps: string[];
  codeExample: {
    before: string;
    after: string;
  } | null;
  wcagCriteria: string;
  priority: "critical" | "high" | "medium" | "low";
}

export interface AICodeFix {
  original: string;
  fixed: string;
  language: "html" | "css" | "javascript";
  explanation: string;
  testingTips: string;
}

export interface AICodeFixResult {
  fixes: AICodeFix[];
  additionalNotes: string;
}

export interface AIStatus {
  enabled: boolean;
  provider: string | null;
  model: string | null;
  features: {
    smartLoginDetection: boolean;
    executiveSummary: boolean;
    remediation: boolean;
    codeFixes: boolean;
  };
}
