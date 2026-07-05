/**
 * ZenseAI.QI Knowledge Base - TypeScript Types
 */

// ── Enums ─────────────────────────────────────────────────────────

export type Domain =
  | 'global'        // Cross-industry standards & guidelines
  | 'bfsi'          // Banking, Financial Services, Insurance
  | 'mcs'           // Manufacturing, Consumer & Services
  | 'tmt'           // Technology, Media, Telecom
  | 'hls';          // Healthcare & Life Sciences

export const DOMAIN_LABELS: Record<Domain, string> = {
  global: 'Global Standards',
  bfsi: 'BFSI (Banking, Financial Services & Insurance)',
  mcs: 'MCS (Manufacturing, Consumer & Services)',
  tmt: 'TMT (Technology, Media & Telecom)',
  hls: 'HLS (Healthcare & Life Sciences)',
};

export type AgentSource =
  | 'deepspeci'
  | 'casegeni'
  | 'secure_xi'
  | 'perf_xi'
  | 'game_xi'
  | 'auto_playpilot'
  | 'accessibility'
  | 'external'
  | 'manual';

export type ContentType =
  | 'requirement'
  | 'user_story'
  | 'test_case'
  | 'bug'
  | 'documentation'
  | 'code'
  | 'security_finding'
  | 'performance_metric'
  | 'accessibility_issue'
  // Global Knowledge types
  | 'standard'
  | 'template'
  | 'test_scenario'
  | 'test_data'
  // Enterprise Knowledge Model
  | 'business_capability'
  | 'business_rule'
  | 'entity'
  | 'state'
  | 'role'
  | 'system_operation'
  | 'api'
  | 'acceptance_criteria'
  | 'business_process'
  | 'configuration';

export type ConnectorType =
  | 'jira'
  | 'confluence'
  | 'github'
  | 'azure_search'
  | 'file_upload'
  | 'url_crawl'
  | 'agent_output';

export type SyncStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'partial';

// ── Knowledge Items ───────────────────────────────────────────────

export interface KnowledgeItem {
  id: string;
  title: string;
  content: string;
  contentType: ContentType;
  agentSource: AgentSource;
  externalId?: string;
  externalUrl?: string;
  similarityScore?: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackRequest {
  itemId: string;
  projectId: string;
  query: string;
  isPositive: boolean;
  agentSource?: AgentSource;
}

export interface FeedbackStatsItem {
  itemId: string;
  thumbsUp: number;
  thumbsDown: number;
  netScore: number;
}

export interface FeedbackStatsResponse {
  projectId: string;
  items: FeedbackStatsItem[];
  totalFeedback: number;
}

export interface IngestItem {
  title: string;
  content: string;
  contentType: ContentType;
  externalId?: string;
  externalUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface IngestRequest {
  projectId: string;
  agentSource: AgentSource;
  items: IngestItem[];
  relationships?: Relationship[];
  createProjectIfMissing?: boolean;
}

export interface IngestResponse {
  success: boolean;
  projectId: string;
  itemsIngested: number;
  itemsUpdated: number;
  itemsSkipped: number;
  relationshipsCreated: number;
  errors: string[];
}

// ── Retrieval & Search ────────────────────────────────────────────

export interface RetrieveFilters {
  agentSource?: AgentSource[];
  contentType?: ContentType[];
  externalId?: string;
  minScore?: number;
}

export interface RetrieveRequest {
  projectId: string;
  query: string;
  limit?: number;
  filters?: RetrieveFilters;
  includeGlobal?: boolean;
}

export interface RetrieveResponse {
  success: boolean;
  query: string;
  projectId: string;
  items: KnowledgeItem[];
  totalCount: number;
}

export type SearchMode = 'vector' | 'keyword' | 'hybrid';

export interface SearchRequest {
  query: string;
  projectId?: string;
  searchMode?: SearchMode;
  limit?: number;
  filters?: RetrieveFilters;
}

export interface SearchResponse {
  success: boolean;
  query: string;
  searchMode: SearchMode;
  items: KnowledgeItem[];
  totalCount: number;
}

// ── Knowledge Bases (formerly Projects) ──────────────────────────────────────────────────────

export interface KnowledgeBase {
  id: string;
  externalId: string;
  name: string;
  description?: string;
  domain: Domain;
  itemsCount: number;
  connectorsCount: number;
  createdAt: string;
  updatedAt: string;
}

/** @deprecated Use KnowledgeBase instead */
export type Project = KnowledgeBase;

export interface KnowledgeBaseStats {
  knowledgeBaseId: string;
  totalItems: number;
  itemsByType: Record<ContentType, number>;
  itemsBySource: Record<AgentSource, number>;
  connectorsCount: number;
  lastSync?: string;
}

/** @deprecated Use KnowledgeBaseStats instead */
export type ProjectStats = KnowledgeBaseStats;

// ── Connectors ────────────────────────────────────────────────────

export interface Connector {
  id: string;
  projectId: string;
  connectorType: ConnectorType;
  name: string;
  enabled: boolean;
  lastSync?: string;
  syncStatus?: SyncStatus;
  itemsCount: number;
  /** Saved credential fields. Secret values are masked (e.g. "••••abcd"). */
  credentials?: Record<string, unknown>;
  filters?: Record<string, unknown>;
}

export interface ConnectorCredentials {
  // Jira/Confluence
  server?: string;
  email?: string;
  apiToken?: string;
  // GitHub
  token?: string;
  baseUrl?: string;
  // Azure AI Search
  endpoint?: string;
  adminKey?: string;
  admin_key?: string;
  indexName?: string;
  index_name?: string;
  // Generic
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
}

export interface ConnectorFilters {
  // Jira
  projectKeys?: string[];
  issueTypes?: string[];
  sprintIds?: string[];
  jql?: string;
  includeComments?: boolean;
  // Confluence
  spaceKeys?: string[];
  pageIds?: string[];
  contentTypes?: string[];
  labelFilter?: string[];
  // GitHub
  repos?: string[];
  includeIssues?: boolean;
  includePrs?: boolean;
  includeDocs?: boolean;
  includeReadme?: boolean;
  issueLabels?: string[];
  // URL Crawler
  urls?: string[];
  maxDepth?: number;
  maxPages?: number;
  followExternal?: boolean;
  allowedDomains?: string[];
  // File Upload
  maxFileSizeMb?: number;
  enableOcr?: boolean;
}

export interface CreateConnectorRequest {
  projectId: string;
  connectorType: ConnectorType;
  name: string;
  credentials: ConnectorCredentials;
  filters?: ConnectorFilters;
  syncSchedule?: string;
  enabled?: boolean;
}

export interface UpdateConnectorRequest {
  name?: string;
  credentials?: ConnectorCredentials;
  filters?: ConnectorFilters;
  syncSchedule?: string;
  enabled?: boolean;
}

export interface SyncResponse {
  connectorId: string;
  status: SyncStatus;
  itemsSynced: number;
  itemsUpdated: number;
  itemsFailed: number;
  errors: string[];
  startedAt: string;
  completedAt?: string;
}

// ── Traceability ──────────────────────────────────────────────────

export interface TraceLink {
  sourceId: string;
  sourceTitle: string;
  sourceType: ContentType;
  targetId: string;
  targetTitle: string;
  targetType: ContentType;
  relationship: string;
  confidence: number;
  autoInferred: boolean;
}

export interface Relationship {
  sourceId: string;
  targetId: string;
  relationshipType: 'traces_to' | 'tests' | 'implements' | 'related_to' | 'derived_from' | 'depends_on' | 'covers';
  confidenceScore?: number;
}

export interface CoverageMetrics {
  projectId: string;
  totalRequirements: number;
  coveredRequirements: number;
  totalStories: number;
  storiesWithTests: number;
  totalTestCases: number;
  requirementsCoveragePct: number;
  storiesCoveragePct: number;
}

export interface TraceabilityMatrix {
  projectId: string;
  generatedAt: string;
  rows: string[];
  columns: string[];
  cells: Record<string, string>; // "row:col" -> relationship
  metrics: CoverageMetrics;
}

export interface CoverageGaps {
  projectId: string;
  requirementsWithoutStories: string[];
  storiesWithoutTests: string[];
  orphanTestCases: string[];
  totalGaps: number;
}

export interface ImpactAnalysis {
  itemId: string;
  itemType: ContentType;
  directlyAffected: Array<{
    id: string;
    title: string;
    type: ContentType;
    relationship: string;
  }>;
  indirectlyAffected: Array<{
    id: string;
    title: string;
    type: ContentType;
    relationship: string;
  }>;
  totalImpactCount: number;
}

// ── Graph Visualization ───────────────────────────────────────────

export interface GraphNode {
  id: string;
  label: string;
  type: ContentType | 'module' | 'component' | 'project';
  group?: AgentSource | string;
  size?: number;
  // Scoring & evidence
  score?: number; // 0..1 confidence/strength
  hops?: number; // distance from source/origin
  evidence?: string[]; // list of evidence sources supporting this node
  // Optional hidden metadata for internal graph consumers (not rendered by FE)
  metadata?: Record<string, unknown>;
}

export interface GraphEdge {
  source: string;
  target: string;
  relationship: string;
  weight?: number;
  strength?: 'strong' | 'weak' | 'high' | 'medium' | 'low';
  // Numeric scoring for edge thickness
  score?: number; // 0..1 numeric strength (replaces enum strength, derives visual thickness)
  confidence?: number; // 0..1 confidence in the extraction
  hops?: number; // hops traversed to infer this relation
  isInferred?: boolean; // true if derived from NLP/LLM, false if explicit
  evidence?: string[]; // reasoning/sources for this edge
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// ── API Response Wrapper ──────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: string;
}
