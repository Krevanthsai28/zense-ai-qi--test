/**
 * Shared types for the Framework Integration feature.
 *
 * Pipeline: CaseGeni -> DataGeni -> Auto-Playpilot
 * Auto-Playpilot is a pure transformer that:
 *   1. Connects to an existing automation repo
 *   2. Understands the framework
 *   3. Detects duplicates / gaps
 *   4. Generates only the missing pieces matching the framework
 *   5. Pushes a PR
 */

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1: Repository
// ─────────────────────────────────────────────────────────────────────────────

export type RepoProviderType = 'github' | 'azuredevops' | 'bitbucket' | 'gitlab';

export interface RepoConfig {
  provider: RepoProviderType;
  url: string;
  branch: string;
  /** Env var name that contains the auth token (never hardcode tokens) */
  tokenEnvVar: string;
  /** Local path where the repo will be cloned */
  localPath: string;
  /** Optional: org/project (Azure DevOps), or owner/repo override */
  owner?: string;
  repo?: string;
  /** Azure DevOps only */
  project?: string;
}

export interface PullRequestOptions {
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
  labels?: string[];
  reviewers?: string[];
}

export interface PullRequestResult {
  url: string;
  number: number | string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2: Framework profile
// ─────────────────────────────────────────────────────────────────────────────

export type FrameworkType = 'playwright' | 'cypress' | 'selenium' | 'unknown';
export type LanguageType = 'typescript' | 'javascript' | 'java' | 'python' | 'unknown';
export type LocatorStrategy = 'data-testid' | 'getByRole' | 'getByText' | 'css' | 'xpath' | 'mixed';

export interface StructureMap {
  pages?: string;
  helpers?: string;
  fixtures?: string;
  tests?: string;
  testData?: string;
  config?: string;
  utils?: string;
}

export interface NamingConventions {
  /** e.g. "<feature>.page.ts" or "<Feature>Page.ts" */
  pageFile: string;
  /** e.g. "<feature>.spec.ts" */
  specFile: string;
  /** e.g. "<feature>.data.ts" */
  dataFile: string;
  /** "camelCase" | "PascalCase" | "kebab-case" */
  className: 'PascalCase' | 'camelCase';
  fileNameCase: 'kebab' | 'camel' | 'pascal';
}

export interface PageObjectInfo {
  filePath: string;
  className: string;
  feature: string;
  baseClass?: string;
  methods: string[];
}

export interface HelperInfo {
  filePath: string;
  className?: string;
  methods: string[];
}

export interface FixtureInfo {
  filePath: string;
  fixtureNames: string[];
}

export interface TestSpecInfo {
  filePath: string;
  feature: string;
  testNames: string[];
  tags: string[];
  /** raw step descriptions if extractable (best-effort) */
  steps?: string[][];
}

export interface DataFileInfo {
  filePath: string;
  feature: string;
  /** Detected export name e.g. "loginData" */
  exportName: string;
  /** Inferred shape: list of field names */
  schema: string[];
  /** Number of existing entries */
  entryCount: number;
  /** "ts" | "json" | "csv" */
  format: 'ts' | 'json' | 'csv';
}

export interface FrameworkProfile {
  framework: FrameworkType;
  language: LanguageType;
  testRunner: string;
  reporter: string;
  structure: StructureMap;
  conventions: NamingConventions;
  locatorStrategy: LocatorStrategy;
  importStyle: 'alias' | 'relative';
  pathAliases: Record<string, string>;
  baseClasses: {
    page?: string;
  };
  inventory: {
    pages: PageObjectInfo[];
    helpers: HelperInfo[];
    fixtures: FixtureInfo[];
    specs: TestSpecInfo[];
    dataFiles: DataFileInfo[];
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3: Input from CaseGeni + DataGeni
// ─────────────────────────────────────────────────────────────────────────────

export interface TestStep {
  action:
    | 'navigate'
    | 'click'
    | 'fill'
    | 'select'
    | 'check'
    | 'uncheck'
    | 'hover'
    | 'upload'
    | 'wait'
    | 'verify'
    | 'screenshot'
    | string;
  target: string;
  value?: string;
  expected?: string;
}

export interface TestCase {
  id: string;
  feature: string;
  title: string;
  preconditions?: string[];
  steps: TestStep[];
  expectedResult: string;
  tags?: string[];
  priority?: 'low' | 'medium' | 'high' | 'critical';
}

export interface TestDataSet {
  [field: string]: unknown;
}

export interface TestDataEntry {
  testCaseId: string;
  dataSets: TestDataSet[];
}

export interface AutoPlaypilotInput {
  testCases: TestCase[];
  testData: TestDataEntry[];
  repository: RepoConfig;
  /** Optional LLM config; when omitted/disabled the agent runs heuristic-only. */
  llm?: import('../llm/LLMClient').LLMConfig;
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 4: Generation plan
// ─────────────────────────────────────────────────────────────────────────────

export type Verdict = 'SKIP' | 'CREATE' | 'UPDATE' | 'APPEND';

export interface PlanItem {
  kind: 'spec' | 'page' | 'data' | 'fixture' | 'helper';
  verdict: Verdict;
  targetPath: string;
  reason: string;
  /** test case IDs covered by this item */
  testCaseIds?: string[];
  /** for page-object UPDATE: list of methods to add */
  addMethods?: string[];
  /** for data APPEND: data sets to add */
  appendData?: TestDataSet[];
  /** carries the test cases relevant for this item */
  testCases?: TestCase[];
}

export interface GenerationPlan {
  items: PlanItem[];
  summary: {
    create: number;
    update: number;
    append: number;
    skip: number;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 5: Generated artifacts
// ─────────────────────────────────────────────────────────────────────────────

export interface GeneratedFile {
  path: string;
  content: string;
  operation: 'create' | 'update' | 'append';
}

export interface GenerationResult {
  files: GeneratedFile[];
}
