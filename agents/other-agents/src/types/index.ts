// Type definitions for the Multi-Agent Orchestration System

export interface Session {
  id: string;
  name: string;
  created: Date;
  currentPhase: 1 | 2 | 3;
  status: 'input' | 'processing' | 'completed' | 'error';
  input: {
    userStories: string[];
  };
  phases: {
    phase1: PhaseResult<Phase1Output> | null;
    phase2: PhaseResult<Phase2Output> | null;
    phase3: PhaseResult<Phase3Output> | null;
  };
}

export interface PhaseResult<T> {
  status: 'pending' | 'processing' | 'completed' | 'error';
  startTime?: Date;
  endTime?: Date;
  results: T | null;
  error?: string;
  metadata?: {
    qualityScore?: number;
    qualityPassed?: boolean;
    improvementIterations?: number;
    qualityFeedback?: string;
  };
}

// Phase 1 - Business Analyst & Quality Analyst
export interface Phase1Output {
  stories: StoryAnalysis[];
  summary: {
    totalStories: number;
    goldStories: number;
    silverStories: number;
    bronzeStories: number;
    redStories: number;
  };
}

export interface StoryAnalysis {
  originalStory: string;
  goldenChecklist: {
    independent: ChecklistItem;
    negotiable: ChecklistItem;
    valuable: ChecklistItem;
    estimable: ChecklistItem;
    small: ChecklistItem;
    testable: ChecklistItem;
  };
  usqsScoring: {
    value: number;
    clarity: number;
    feasibility: number;
    testability: number;
    alignment: number;
    total: number;
    label: 'Gold' | 'Silver' | 'Bronze' | 'Red';
  };
  refinementRecommendations: string[];
  refinedStory?: {
    story: string;
    acceptanceCriteria: string[];
  };
  dorCheck: {
    ready: boolean;
    reason: string;
  };
}

export interface ChecklistItem {
  status: '✅' | '⚠️' | '🚩';
  reasoning: string;
}

// Phase 2 - QA Test Architect
export interface Phase2Output {
  testSuites: TestSuite[];
  testSuiteSummary: TestSuiteSummary;
  requirementsTraceabilityMatrix: RequirementsTraceabilityMatrix;
  qualityMetrics: QualityMetrics;
  // Legacy support
  stories?: StoryTestCases[];
  testCases?: TestCase[];
  traceabilityMatrix?: TraceabilityMatrix;
  summary?: {
    totalTestCases: number;
    highPriority?: number;
    highPriorityTests?: number;
    mediumPriority?: number;
    mediumPriorityTests?: number;
    lowPriority?: number;
    lowPriorityTests?: number;
    coverageMetrics?: CoverageMetrics;
  };
}

export interface TestSuite {
  userStoryId: string;
  userStoryTitle: string;
  testCases: EnhancedTestCase[];
}

export interface EnhancedTestCase {
  testCaseId: string;
  testCaseTitle: string;
  relatedRequirement: string;
  acceptanceCriteriaMapped: string;
  preconditions: string[];
  testSteps: string[];
  testData: any;
  expectedResult: string;
  riskLens: string;
  riskJustification: string;
  priority: 'High' | 'Medium' | 'Low';
  priorityJustification: string;
  testType: string;
  automatabilityLens: string;
  automationJustification: string;
  testDesignTechnique: string;
  coverageArea: string;
}

export interface TestSuiteSummary {
  totalTestCases: number;
  testCaseDistribution: {
    byUserStory: Record<string, number>;
    byPriority: {
      high: number;
      medium: number;
      low: number;
    };
    byRiskLens: Record<string, number>;
    byAutomation: {
      automatable: number;
      hard: number;
      manualOnly: number;
    };
    byTestType: Record<string, number>;
  };
  coverageAnalysis: {
    acceptanceCriteriaCovered: string;
    scenarioTypes: Record<string, number>;
    riskCoverageAdequacy: string;
  };
  automationReadiness: {
    automationPercentage: number;
    automationBlockers: string[];
    automationRecommendations: string[];
  };
  dependenciesForPhase3: string[];
}

export interface RequirementsTraceabilityMatrix {
  rtmTable: RTMEntry[];
  coverageAnalysis: {
    totalAcceptanceCriteria: number;
    coveredCriteria: number;
    partiallyConvered: number;
    uncoveredCriteria: number;
    coveragePercentage: number;
    qualityGaps: string[];
    riskAssessment: string;
  };
  traceabilityValidation: {
    bidirectionalMappingComplete: boolean;
    allCriteriaHaveTestCases: boolean;
    allTestCasesTraceToRequirements: boolean;
    granularityAtACLevel: boolean;
    automationVisibilityComplete: boolean;
  };
}

export interface RTMEntry {
  userStoryId: string;
  userStoryTitle: string;
  acceptanceCriteriaId: string;
  acceptanceCriteriaDescription: string;
  testCaseIds: string[] | string;
  testTypes: string[] | string;
  riskLens: string;
  priority: string;
  coverageStatus: 'Covered' | 'Partial' | 'Not Covered';
  automationStatus: 'Automated' | 'Manual' | 'Planned';
}

export interface QualityMetrics {
  traceabilityComplete: boolean;
  executionReady: boolean;
  maintenanceSuitable: boolean;
  auditCompliant: boolean;
}

export interface StoryTestCases {
  story: string;
  testCases: any[];
  riskAnalysis?: string;
}

export interface TestCase {
  id: string;
  title: string;
  relatedRequirement: string;
  acceptanceCriteriaMapped: string[];
  preconditions: string[];
  testSteps: TestStep[];
  testData: string[];
  expectedResult: string;
  riskLens: RiskLens;
  priority: 'High' | 'Medium' | 'Low';
  type: 'Functional' | 'Non-Functional' | 'Negative' | 'Exploratory';
  automatabilityLens: 'Automatable' | 'Hard' | 'Manual-only';
}

export interface TestStep {
  stepNumber: number;
  action: string;
  expectedResult?: string;
}

export interface RiskLens {
  businessCriticality: 'High' | 'Medium' | 'Low';
  regulatoryCompliance: 'High' | 'Medium' | 'Low';
  customerExperience: 'High' | 'Medium' | 'Low';
  operationalDependencies: 'High' | 'Medium' | 'Low';
  technicalComplexity: 'High' | 'Medium' | 'Low';
}

export interface TraceabilityMatrix {
  [userStoryId: string]: {
    acceptanceCriteria: string[];
    testCases: string[];
  };
}

export interface CoverageMetrics {
  functionalCoverage: number;
  negativeCoverage: number;
  edgeCaseCoverage: number;
  automationReadiness: number;
}

// Phase 3 - Playwright Test Automation
export interface Phase3Output {
  projectStructure: {
    projectName: string;
    description: string;
    techStack: string[];
    folderStructure: FolderStructureItem[];
  };
  packageConfiguration: {
    packageJson: string;
    playwrightConfig: string;
    tsConfig: string;
  };
  testFiles: PlaywrightTestFile[];
  pageObjects: PlaywrightPageObject[];
  testData: PlaywrightTestData[];
  fixtures: PlaywrightFixture[];
  types: PlaywrightTypeFile[];
  utilities: PlaywrightUtility[];
  documentation: DocumentationFile[];
  cicdIntegration: {
    githubActions: string;
    dockerSupport: string;
    executionScripts: string;
  };
  coverageAnalysis: {
    userStoriesCovered: string[];
    acceptanceCriteriaCovered: number;
    testCasesMapped: number;
    automationPercentage: number;
    coverageGaps: string[];
  };
  executionSummary: {
    totalTestFiles: number;
    totalPageObjects: number;
    totalUtilities: number;
    estimatedExecutionTime: string;
    parallelExecutionSupport: boolean;
    environmentsSupported: string[];
  };
  qualityAssessment?: {
    score: number;
    approved: boolean;
    attempts: number;
    feedback: string;
    assessmentDetails: {
      architecturalCompleteness: number;
      codeQuality: number;
      testDesign: number;
      enterpriseReadiness: number;
      playwrightBestPractices: number;
      productionStandards: number;
    };
  };
}

export interface FolderStructureItem {
  path: string;
  description: string;
}

export interface PlaywrightTestFile {
  filepath: string;
  filename: string;
  content: string;
  testCasesMapped: string[];
  userStoriesCovered: string[];
}

export interface PlaywrightPageObject {
  filepath: string;
  filename: string;
  content: string;
  pagesHandled: string[];
}

export interface PlaywrightTestData {
  filepath: string;
  filename: string;
  content: string;
  dataTypes: string[];
}

export interface PlaywrightFixture {
  filepath: string;
  filename: string;
  content: string;
  purpose: string;
}

export interface PlaywrightTypeFile {
  filepath: string;
  filename: string;
  content: string;
  interfaces: string[];
}

export interface PlaywrightUtility {
  filepath: string;
  filename: string;
  content: string;
  functions: string[];
}

export interface DocumentationFile {
  filepath: string;
  filename: string;
  content: string;
}

// Legacy interfaces for backward compatibility
export interface PlaywrightProject {
  structure: string[];
  setupInstructions: string[];
  runCommands: string[];
}

export interface PageObject {
  className: string;
  fileName: string;
  filePath: string;
  content: string;
  methods: string[];
  selectors: string[];
}

export interface TestDataFile {
  fileName: string;
  filePath: string;
  content: string;
  dataType: 'JSON' | 'CSV' | 'YAML';
}

export interface PlaywrightConfig {
  fileName: string;
  content: string;
  environments: string[];
  browsers: string[];
  features: string[];
}

// API Response Types
export interface ApiResponse<T> {
  success: boolean;
  sessionId: string;
  phase: number;
  results?: T;
  nextPhaseReady: boolean;
  error?: string;
  message?: string;
}

// UI Component Props
export interface PhaseProgressProps {
  currentPhase: 1 | 2 | 3;
  phases: {
    phase1: { status: string; completed: boolean };
    phase2: { status: string; completed: boolean };
    phase3: { status: string; completed: boolean };
  };
}

export interface StoryInputProps {
  onSubmit: (stories: string[]) => void;
  isLoading: boolean;
}

export interface PhaseOutputProps {
  phase: 1 | 2 | 3;
  results: Phase1Output | Phase2Output | Phase3Output | null;
  isLoading: boolean;
}

// Pipeline and Agent System Types

export interface PipelineNode {
  id: string;
  agentId: number;
  position: { x: number; y: number };
  data: {
    label: string;
    description: string;
    icon: string;
    color: string;
    status: 'idle' | 'running' | 'completed' | 'error';
    progress?: number;
    error?: string;
  };
}

export interface PipelineConnection {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  animated?: boolean;
  style?: Record<string, any>;
  mapping?: DataTransformation[]; // edge-level transformations applied during transfer
}

export interface PipelineConfig {
  id: string;
  name: string;
  description: string;
  created: Date;
  modified: Date;
  nodes: PipelineNode[];
  connections: PipelineConnection[];
  metadata: {
    estimatedTime: number;
    totalAgents: number;
    categories: string[];
  };
}

export interface PipelineExecution {
  id: string;
  pipelineId: string;
  status: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  startTime: Date;
  endTime?: Date;
  progress: number;
  currentAgent?: number;
  agentStatuses: Record<string, AgentExecutionStatus>;
  results?: Record<string, any>;
  error?: string;
  logs: ExecutionLog[];
}

export interface AgentExecutionStatus {
  agentId: number;
  status: 'pending' | 'running' | 'completed' | 'error' | 'skipped';
  startTime?: Date;
  endTime?: Date;
  progress: number;
  inputFiles: string[];
  outputFiles: string[];
  error?: string;
  metadata?: Record<string, any>;
}

export interface ExecutionLog {
  timestamp: Date;
  level: 'info' | 'warning' | 'error' | 'debug';
  message: string;
  agentId?: number;
  data?: Record<string, any>;
}

export interface DataTransferJob {
  id: string;
  fromAgent: number;
  toAgent: number;
  sourceFiles: string[];
  targetFiles: string[];
  status: 'pending' | 'copying' | 'completed' | 'error';
  progress: number;
  error?: string;
  transformations?: DataTransformation[];
}

export interface DataTransformation {
  type: 'format' | 'structure' | 'filter' | 'merge';
  config: Record<string, any>;
}

export interface AgentInput {
  agentId: number;
  files: AgentInputFile[];
  config?: Record<string, any>;
  executionId: string;
}

export interface AgentInputFile {
  name: string;
  content: string | Buffer;
  type: string;
  size: number;
  metadata?: Record<string, any>;
}

export interface AgentOutput {
  agentId: number;
  files: AgentOutputFile[];
  metadata: AgentExecutionMetadata;
  error?: string;
}

export interface AgentOutputFile {
  name: string;
  content: string | Buffer;
  type: string;
  size: number;
  path: string;
  metadata?: Record<string, any>;
}

export interface AgentExecutionMetadata {
  executionTime: number;
  memoryUsed: number;
  tokensUsed?: number;
  qualityScore?: number;
  warnings?: string[];
  version: string;
}

// Pipeline Builder UI Types
export interface DraggedAgent {
  agentId: number;
  name: string;
  icon: string;
  color: string;
}

export interface PipelineValidation {
  isValid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
}

export interface ValidationError {
  type: 'missing_connection' | 'invalid_connection' | 'circular_dependency' | 'isolated_node';
  nodeId?: string;
  connectionId?: string;
  message: string;
}

export interface ValidationWarning {
  type: 'performance' | 'compatibility' | 'resource';
  nodeId?: string;
  message: string;
}

// Artifact and Manifest Types

export type ArtifactFileType =
  | 'json'
  | 'md'
  | 'html'
  | 'excel'
  | 'csv'
  | 'text'
  | 'js'
  | 'ts'
  | 'unknown';

export interface ArtifactFileDescriptor {
  name: string;
  path?: string;
  type: ArtifactFileType;
  size?: number;
  checksum?: string; // SHA-256 hex
}

export interface ArtifactManifest {
  schemaVersion: string; // e.g., "1.0.0"
  artifactId: string; // unique id per artifact bundle
  agentId: number; // producer agent
  sessionId?: string; // optional session correlation
  createdAt: string; // ISO timestamp
  artifactType: string; // logical type, e.g., 'requirements', 'testcases', 'playwright'
  files: ArtifactFileDescriptor[];
  notes?: string[];
  metadata?: Record<string, any>;
}

export interface ArtifactValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}