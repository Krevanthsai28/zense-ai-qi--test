// ─── Traceability Node Types ──────────────────────────────────────────────────

export type TraceabilityNodeType = 
  | 'requirement' 
  | 'user_story' 
  | 'acceptance_criteria'
  | 'test_case' 
  | 'test_script';

export type TraceabilityEdgeType = 
  | 'generates' 
  | 'refines' 
  | 'maps_to' 
  | 'implements'
  | 'covers';

export type TestSuiteType = 
  | 'smoke' 
  | 'sanity' 
  | 'regression' 
  | 'integration' 
  | 'e2e';

export type AutomationFramework = 
  | 'playwright' 
  | 'selenium-python' 
  | 'selenium-java' 
  | 'cypress' 
  | 'webdriverio' 
  | 'testcafe';

export type CIProvider = 
  | 'github' 
  | 'gitlab' 
  | 'jenkins' 
  | 'azure';

// ─── Core Data Structures ─────────────────────────────────────────────────────

export interface TraceabilityNode {
  id: string;
  type: TraceabilityNodeType;
  label: string;
  description?: string;
  pipelineRunId: string;
  timestamp: string;
  metadata: {
    qualityScore?: number;
    status?: 'pending' | 'completed' | 'failed' | 'refined';
    module?: string;
    submodule?: string;
    tags?: string[];
    priority?: string;
    layer?: string;
    automationHint?: string;
    // For test cases
    steps?: string[];
    expectedResult?: string;
    preconditions?: string[];
    // For user stories
    acceptanceCriteria?: string[];
    // For test scripts
    framework?: string;
    language?: string;
    // For project root node
    isProjectRoot?: boolean;
  };
}

export interface TraceabilityEdge {
  id: string;
  source: string;
  target: string;
  relationship: TraceabilityEdgeType;
  confidence?: number;
}

export interface PipelineRunSummary {
  runId: string;
  pipelineRunId: string;
  runCode?: string;
  timestamp: string;
  agentType: 'deepspeci' | 'casegeni' | 'auto-playpilot' | 'other';
  inputDocument?: string;
  status: 'completed' | 'in_progress' | 'failed';
  nodeCount: number;
}

export interface ProjectTraceability {
  projectId: string;
  projectName: string;
  nodes: TraceabilityNode[];
  edges: TraceabilityEdge[];
  pipelineRuns: PipelineRunSummary[];
  lastUpdated: string;
}

// ─── Module Tree ──────────────────────────────────────────────────────────────

export interface ModuleNode {
  id: string;
  name: string;
  path?: string;
  testCaseIds: string[];
  children?: ModuleNode[];
  expanded?: boolean;
}

export interface ModuleTree {
  modules: ModuleNode[];
  totalTestCases: number;
}

// ─── Test Similarity ──────────────────────────────────────────────────────────

export interface SimilarTestGroup {
  groupId: string;
  similarityScore: number;
  testCaseIds: string[];
  canonicalTestId?: string;
  mergedTitle?: string;
  sources: {
    pipelineRunId: string;
    testCaseId: string;
    userStoryId: string;
  }[];
  stepComparison?: {
    step: string;
    presentIn: string[];
  }[];
}

export interface MergedTestCase {
  id: string;
  title: string;
  description: string;
  steps: string[];
  expectedResults: string[];
  tags: string[];
  modules: string[];
  coverage: {
    userStories: string[];
    requirements: string[];
    acceptanceCriteria: string[];
  };
  originalIds: string[];
}

// ─── Test Selection ───────────────────────────────────────────────────────────

export interface TestSelectionCriteria {
  modules: string[];
  testTypes: TestSuiteType[];
  priorities: string[];
  tags?: string[];
  excludeIds?: string[];
  includeSimilar?: 'canonical' | 'all';
}

export interface TestSelectionResult {
  selectedTests: TraceabilityNode[];
  totalCount: number;
  estimatedDuration: number;
  coverageReport: {
    moduleCoverage: Record<string, number>;
    requirementsCovered: string[];
    userStoriesCovered: string[];
    acceptanceCriteriaCovered: string[];
  };
}

// ─── Automation Config ────────────────────────────────────────────────────────

export interface AutomationConfigOptions {
  framework: AutomationFramework;
  suiteType: TestSuiteType;
  suiteName: string;
  selectedTestIds: string[];
  parallel?: number;
  retries?: number;
  timeout?: number;
  browsers?: string[];
  baseUrl?: string;
  reportFormats?: string[];
  ciIntegration?: CIProvider;
  outputDir?: string;
}

export interface GeneratedConfig {
  filename: string;
  content: string;
  language: string;
  description: string;
}

export interface AutomationConfigResult {
  configs: GeneratedConfig[];
  testFile?: GeneratedConfig;
  ciWorkflow?: GeneratedConfig;
}

// ─── React Flow Node Data ─────────────────────────────────────────────────────

export interface FlowNodeData extends Record<string, unknown> {
  label: string;
  type: TraceabilityNodeType;
  pipelineRunId: string;
  displayRunId?: string;
  metadata: TraceabilityNode['metadata'];
  isSelected?: boolean;
  isHighlighted?: boolean;
}

export interface FlowEdgeData {
  relationship: TraceabilityEdgeType;
  confidence?: number;
}

// ─── View State ───────────────────────────────────────────────────────────────

export type TraceabilityView = 'graph' | 'module' | 'export';

export interface TraceabilityFilters {
  pipelineRunIds: string[];
  nodeTypes: TraceabilityNodeType[];
  modules: string[];
  searchQuery: string;
  showSimilar: boolean;
}

export interface TraceabilityViewState {
  currentView: TraceabilityView;
  filters: TraceabilityFilters;
  selectedNodeId: string | null;
  selectedTestIds: string[];
  expandedModules: string[];
  similarGroups: SimilarTestGroup[];
}
