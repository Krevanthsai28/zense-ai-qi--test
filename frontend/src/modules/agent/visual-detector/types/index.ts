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
  run?: VisualDetectorRun | null;
  error?: string;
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
    element: string;
    property: string;
    expected: string;
    actual: string;
    fix: string;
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
    findings: string[];
  }>;
  recommendations: string[];
  standardsApplied: string[];
}

export interface ComponentResult {
  components: Array<{
    name: string;
    status: "match" | "partial" | "missing" | "extra";
    confidence: number;
    notes?: string;
  }>;
  totalComponents: number;
  matchedCount: number;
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
  expected: string;
  actual: string;
  status: "match" | "drift" | "missing";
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

export type WizardStep = "configure" | "review" | "running" | "results";
export type VisualDetectorStatus = "idle" | "running" | "complete" | "error";
