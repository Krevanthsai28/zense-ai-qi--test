// ─── Input Types ─────────────────────────────────────────────────────────────

export interface VisualDetectorInput {
  figmaFileKey: string;
  figmaNodeId: string;
  targetUrl: string;
  label?: string;
  deviceProfile: "desktop" | "mobile";
  mobileMode?: "browser-responsive" | "cloud-device";
  cloudPlatform?: "android" | "ios";
  cloudDeviceId?: string;
  cloudBrowser?: "chrome" | "safari";
  httpAuth?: { username: string; password: string };
}

// ─── Run Types ───────────────────────────────────────────────────────────────

export type VisualDetectorRunStatus =
  | "queued"
  | "running"
  | "analysing"
  | "completed"
  | "failed"
  | "cancelled";

export interface RunSummary {
  result: "PASSED" | "FAILED" | "ERROR" | null;
  totalTests: number;
  passed: number;
  failed: number;
  durationMs: number;
}

export interface VisualDetectorRun {
  id: string;
  label?: string;
  createdAt: string;
  updatedAt: string;
  status: VisualDetectorRunStatus;
  input: VisualDetectorInput;
  summary?: RunSummary | null;
  error?: string | null;
}

// ─── SSE Progress ────────────────────────────────────────────────────────────

export interface ProgressEvent {
  stage: string;
  message: string;
  percent: number;
}

// ─── Result ──────────────────────────────────────────────────────────────────

export interface VisualDetectorResult {
  run_id: string;
  status: "completed" | "failed";
  summary?: RunSummary;
  analysis?: AIAnalysis | null;
  axe?: AxeAuditResult | null;
  linkHealth?: LinkHealthResult | null;
  run?: VisualDetectorRun | null;
  error?: string;
}

// ─── Accessibility (axe-core, DOM-based) ─────────────────────────────────────

export type AxeImpact = "critical" | "serious" | "moderate" | "minor" | null;

export interface AxeViolationNode {
  target: string[];
  html: string;
  failureSummary?: string;
}

export interface AxeViolation {
  id: string;
  impact: AxeImpact;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: AxeViolationNode[];
  nodeCount: number;
}

export interface AxeIncomplete {
  id: string;
  impact: AxeImpact;
  description: string;
  /** Backfilled by newer spec runs; older runs only have id/impact/description/nodeCount. */
  help?: string;
  helpUrl?: string;
  tags?: string[];
  nodeCount: number;
  sampleTargets?: string[][];
}

export interface AxePass {
  id: string;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  nodeCount: number;
  sampleTargets: string[][];
}

export interface AxeAuditResult {
  status: "ok" | "error";
  error?: string;
  url?: string;
  timestamp?: string;
  tags?: string[];
  totals?: {
    violations: number;
    passes: number;
    incomplete: number;
    inapplicable: number;
    byImpact: Partial<Record<NonNullable<AxeImpact>, number>>;
  };
  violations?: AxeViolation[];
  passes?: AxePass[];
  incomplete?: AxeIncomplete[];
}

// ─── Broken-link health check ────────────────────────────────────────────────

export interface LinkProbeResult {
  url: string;
  status: number;
  ok: boolean;
  method: "HEAD" | "GET";
  error?: string;
}

export interface LinkHealthResult {
  status: "ok" | "error";
  error?: string;
  pageUrl?: string;
  pageOrigin?: string;
  includeExternal?: boolean;
  totalDiscovered?: number;
  totals?: {
    total: number;
    ok: number;
    broken: number;
    byStatus: Record<string, number>;
  };
  links?: LinkProbeResult[];
}

// ─── AI Analysis ─────────────────────────────────────────────────────────────

export interface AIAnalysis {
  narration?: NarrationResult;
  cssFixes?: CssFixResult;
  compliance?: ComplianceResult;
  components?: ComponentResult;
  designTokens?: DesignTokenResult;
  accessibility?: AccessibilityResult;
  error?: string;
}

export interface NarrationResult {
  summary: string;
  deviationCount: number;
  severity: "high" | "medium" | "low";
  deviations: Array<{
    category: string;
    element: string;
    severity: string;
    description: string;
  }>;
  matchedElements: string[];
  overallFidelity: number;
}

export interface CssFixResult {
  fixes: Array<{
    id?: number;
    element: string;
    description?: string;
    priority?: string;
    currentCss?: string;
    suggestedCss?: string;
    selector?: string;
    explanation?: string;
    /** @deprecated old field names kept for backwards compat */
    property?: string;
    expected?: string;
    actual?: string;
    fix?: string;
  }>;
  cssSnippet: string;
  frameworkHints?: {
    tailwind?: string;
    cssModules?: string;
  };
}

export interface ComplianceResult {
  overallScore: number;
  grade: string;
  categories: Array<{
    name: string;
    score: number;
    findings: Array<string | { status: string; rule: string; detail: string }>;
  }>;
  recommendations: Array<string | { status: string; rule: string; detail: string }>;
  standardsApplied: string[];
}

export interface ComponentResult {
  components: Array<{
    name: string;
    type?: string;
    status: "match" | "partial" | "missing" | "extra";
    matchScore?: number;
    /** @deprecated use matchScore */
    confidence?: number;
    deviations?: string[];
    notes?: string;
  }>;
  totalComponents: number;
  matchedCount: number;
  partialCount?: number;
  missingCount?: number;
  extraCount?: number;
  overallComponentScore: number;
}

export interface DesignTokenResult {
  tokens: {
    colors: DesignToken[];
    typography: DesignToken[];
    spacing: DesignToken[];
    borders: DesignToken[];
    shadows: DesignToken[];
  };
  summary: {
    totalTokens: number;
    matchedTokens: number;
    tokenCoverage: number;
    driftSeverity: string;
  };
}

export interface DesignToken {
  name: string;
  figmaValue?: string;
  liveValue?: string;
  match?: boolean;
  usage?: string;
  /** @deprecated use figmaValue */
  expected?: string;
  /** @deprecated use liveValue */
  actual?: string;
  /** @deprecated use match */
  status?: "match" | "drift" | "missing";
}

export interface AccessibilityResult {
  overallScore: number;
  level: string;
  issues: Array<{
    criterion: string;
    severity: string;
    description: string;
    element?: string;
  }>;
  passedCriteria: Array<{ criterion: string; note: string }>;
  designIntentGaps: string[];
}

// ─── Comparison Types ────────────────────────────────────────────────────────

export interface ComparisonResult {
  matchLevel: "strict" | "layout" | "content";
  matchScore: number;
  pixelDifference: number;
  diffRatio: number;
  passed: boolean;
}

// ─── Wizard State ────────────────────────────────────────────────────────────

export type WizardStep = "configure" | "running" | "results";
export type VisualDetectorStatus = "idle" | "running" | "complete" | "error";
