/**
 * ZenseAI.QI Knowledge Base — API Client
 *
 * All KB operations go through the ZenseAI.QI backend proxy
 * (`/api/kb/proxy/...` for JSON, `/api/kb/upload-proxy/...` for multipart).
 * The backend injects tenant-scoped integration credentials server-side.
 */
import type {
  Project,
  ProjectStats,
  Connector,
  CreateConnectorRequest,
  UpdateConnectorRequest,
  SyncResponse,
  RetrieveRequest,
  RetrieveResponse,
  SearchRequest,
  SearchResponse,
  IngestRequest,
  IngestResponse,
  TraceLink,
  TraceabilityMatrix,
  CoverageMetrics,
  CoverageGaps,
  ImpactAnalysis,
  ContentType,
  AgentSource,
  SearchMode,
  KnowledgeGraph,
  GraphNode,
  KnowledgeItem,
} from './types';
import { apiGet, apiPost, apiPut } from '@/lib/apiClient';

type LabelNormalization = {
  module?: string;
  components?: string[];
};

type LLMNormalizationResult = {
  items?: Array<{
    id: string;
    module?: string;
    components?: string[];
  }>;
};

type ValidatedLLMItem = {
  id: string;
  module?: string;
  components?: string[];
};

// ── LLM Enterprise Extraction Types ──────────────────────────────────────────
type LLMEntityNode = {
  id: string;
  type: string;
  label: string;
  confidence?: number;
  isInferred?: boolean;
  evidence?: string[];
};

type LLMEntityEdge = {
  source: string;
  target: string;
  relation: string;
  confidence?: number;
  isInferred?: boolean;
  evidence?: string[];
};

type LLMExtractionResult = {
  id: string;
  nodes: LLMEntityNode[];
  edges: LLMEntityEdge[];
};

type LLMExtractionResponse = {
  items?: Array<{
    id: string;
    nodes?: LLMEntityNode[];
    edges?: LLMEntityEdge[];
    entityModel?: {
      nodes?: LLMEntityNode[];
      edges?: LLMEntityEdge[];
    };
  }>;
};

type LLMBusinessCapabilityDedupResponse = {
  mappings?: Array<{
    label?: string;
    canonical?: string;
    confidence?: number;
    reason?: string;
  }>;
};

type LLMBusinessRuleLineSelectionResponse = {
  items?: Array<{
    id?: string;
    businessRules?: unknown;
  }>;
};

type ProjectGraphSnapshotResponse = {
  enabled: boolean;
  found: boolean;
  fingerprint?: string;
  updatedAt?: string;
  source?: string;
  schemaVersion?: string;
  graph: KnowledgeGraph | null;
};

function normalizeEntityTypeToken(value: string | null | undefined): string {
  return normalizeToken(value ?? '').replace(/\s+/g, '_');
}

function deriveFallbackLabelsFromEntityModel(entityModel: unknown): {
  module?: string;
  components?: string[];
} {
  if (!entityModel || typeof entityModel !== 'object') return {};
  const nodes = (entityModel as { nodes?: unknown }).nodes;
  if (!Array.isArray(nodes)) return {};

  const moduleCandidates: string[] = [];
  const componentCandidates: string[] = [];

  for (const rawNode of nodes) {
    if (!rawNode || typeof rawNode !== 'object') continue;
    const node = rawNode as Record<string, unknown>;
    const type = normalizeEntityTypeToken(asString(node.type as unknown));
    const label = pickMeaningfulLabel(
      asString(node.label as unknown),
      asString(node.name as unknown),
      asString(node.id as unknown),
    );
    if (!label) continue;

    if (
      type === 'business_capability' ||
      type === 'businesscapability' ||
      type === 'business_process' ||
      type === 'businessprocess' ||
      type === 'user_story' ||
      type === 'userstory'
    ) {
      const moduleLabel = canonicalizeModuleLabel(label) ?? label;
      if (!isAmbiguousModuleLabel(moduleLabel)) moduleCandidates.push(moduleLabel);
      continue;
    }
    if (
      type === 'system_operation' ||
      type === 'systemoperation' ||
      type === 'api' ||
      type === 'entity' ||
      type === 'configuration' ||
      type === 'acceptance_criteria' ||
      type === 'acceptancecriterion' ||
      type === 'acceptance_criterion'
    ) {
      const componentLabel = canonicalizeComponentLabel(label) ?? label;
      if (!isAmbiguousComponentLabel(componentLabel)) componentCandidates.push(componentLabel);
    }
  }

  const module = pickPrimaryModuleCandidate(moduleCandidates[0] ?? null) ?? undefined;
  const components = dedupeComponentLabels(componentCandidates).slice(0, 8);
  return {
    module,
    components: components.length > 0 ? components : undefined,
  };
}

const DEFAULT_API_BASE_URL = 'http://localhost:3001/api';

function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return { ...extra };
}

/** Backend proxy URL for an upstream KB path (drops the upstream `/api/` prefix). */
function proxyUrl(upstreamPath: string): string {
  // Upstream paths in this file are like `/api/projects/`. The backend proxy
  // accepts the path without the leading `/api/`.
  const stripped = upstreamPath.replace(/^\/api\//, '');
  return `${getApiBaseUrl()}/kb/proxy/${stripped}`;
}

function uploadProxyUrl(upstreamPath: string): string {
  const stripped = upstreamPath.replace(/^\/api\//, '');
  return `${getApiBaseUrl()}/kb/upload-proxy/${stripped}`;
}

// ── Helper Functions ──────────────────────────────────────────────

function snakeToCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

function transformKeys<T>(obj: unknown): T {
  if (obj === null || obj === undefined) return obj as T;
  if (Array.isArray(obj)) {
    return obj.map(item => transformKeys(item)) as T;
  }
  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      result[snakeToCamel(key)] = transformKeys(value);
    }
    return result as T;
  }
  return obj as T;
}

async function fetchApi<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = proxyUrl(endpoint);
  try {
    const method = (options.method ?? 'GET').toUpperCase();
    const isGet = method === 'GET';
    const response = await fetch(url, {
      ...options,
      method,
      credentials: 'include',
      ...(isGet ? { cache: 'no-store' as RequestCache } : {}),
      headers: authHeaders({
        ...(isGet ? {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        } : {}),
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    return transformKeys<T>(data);
  } catch (error) {
    console.error(`[Knowledge API] ${endpoint} failed:`, error);
    throw error;
  }
}

// ── Health Check ──────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string; database: string }> {
  return fetchApi('/api/health');
}

// ── Projects ──────────────────────────────────────────────────────

export async function listProjects(): Promise<{ projects: Project[]; total: number }> {
  return fetchApi('/api/projects/');
}

export async function getProject(projectId: string): Promise<Project> {
  return fetchApi(`/api/projects/${projectId}`);
}

export async function getProjectStats(projectId: string): Promise<ProjectStats> {
  return fetchApi(`/api/projects/${projectId}/stats`);
}

export async function createProject(data: {
  externalId: string;
  name: string;
  description?: string;
  domain?: string;
}): Promise<Project> {
  return fetchApi('/api/projects/', {
    method: 'POST',
    body: JSON.stringify({
      external_id: data.externalId,
      name: data.name,
      description: data.description,
      domain: data.domain,
    }),
  });
}

export async function deleteProject(projectId: string): Promise<void> {
  await fetchApi(`/api/projects/${projectId}`, { method: 'DELETE' });
}

// ── Connectors ────────────────────────────────────────────────────

export async function listConnectors(projectId: string): Promise<Connector[]> {
  return fetchApi(`/api/connectors/${projectId}`);
}

export async function createConnector(request: CreateConnectorRequest): Promise<Connector> {
  return fetchApi('/api/connectors/', {
    method: 'POST',
    body: JSON.stringify({
      project_id: request.projectId,
      connector_type: request.connectorType,
      name: request.name,
      credentials: request.credentials,
      filters: request.filters,
      sync_schedule: request.syncSchedule,
      enabled: request.enabled ?? true,
    }),
  });
}

export async function syncConnector(
  connectorId: string,
  request?: { credentials?: Record<string, unknown> },
): Promise<SyncResponse> {
  return fetchApi(`/api/connectors/${connectorId}/sync`, {
    method: 'POST',
    body: JSON.stringify(request ?? {}),
  });
}

export async function updateConnector(
  connectorId: string,
  request: UpdateConnectorRequest,
): Promise<Connector> {
  const body: Record<string, unknown> = {};
  if (request.name !== undefined) body.name = request.name;
  if (request.credentials !== undefined) body.credentials = request.credentials;
  if (request.filters !== undefined) body.filters = request.filters;
  if (request.syncSchedule !== undefined) body.sync_schedule = request.syncSchedule;
  if (request.enabled !== undefined) body.enabled = request.enabled;
  return fetchApi(`/api/connectors/${connectorId}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function deleteConnector(connectorId: string): Promise<void> {
  await fetchApi(`/api/connectors/${connectorId}`, { method: 'DELETE' });
}

export async function testConnection(
  connectorType: string,
  credentials: Record<string, unknown>
): Promise<{ success: boolean; message: string }> {
  return fetchApi('/api/connectors/test', {
    method: 'POST',
    body: JSON.stringify({
      connector_type: connectorType,
      credentials,
    }),
  });
}

export async function fetchJiraProjectsPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
}): Promise<Array<{ key: string; id: string; name: string; projectTypeKey: string }>> {
  return apiPost('/kb/connectors/jira/projects/preview', input);
}

export async function fetchJiraProjects(sourceConfigId: string): Promise<Array<{ key: string; id: string; name: string; projectTypeKey: string }>> {
  return apiGet('/kb/connectors/jira/projects', { sourceConfigId });
}

export async function fetchJiraSprintsPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
  projectKey: string;
}): Promise<Array<{ id: string; name: string; state: string }>> {
  return apiPost('/kb/connectors/jira/sprints/preview', input);
}

export async function fetchJiraSprints(sourceConfigId: string, projectKey: string): Promise<Array<{ id: string; name: string; state: string }>> {
  return apiGet('/kb/connectors/jira/sprints', { sourceConfigId, projectKey });
}

export async function fetchConfluenceSpacesPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
}): Promise<Array<{ id: string; key: string; name: string }>> {
  return apiPost('/kb/connectors/confluence/spaces/preview', input);
}

export async function fetchConfluenceSpaces(sourceConfigId: string): Promise<Array<{ id: string; key: string; name: string }>> {
  return apiGet('/kb/connectors/confluence/spaces', { sourceConfigId });
}

export async function fetchConfluencePagesPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
  spaceId?: string;
  spaceKey?: string;
}): Promise<Array<{ id: string; title: string }>> {
  return apiPost('/kb/connectors/confluence/pages/preview', input);
}

export async function fetchConfluencePages(input: {
  sourceConfigId: string;
  spaceId?: string;
  spaceKey?: string;
}): Promise<Array<{ id: string; title: string }>> {
  return apiGet('/kb/connectors/confluence/pages', input);
}

// ── File Upload ───────────────────────────────────────────────────

export interface UploadResult {
  success: boolean;
  externalId: string;
  title: string;
  contentType: string;
  contentLength: number;
  chunksStored: number;
  chunksSkipped: number;
  totalChunks: number;
  extractionMode?: string;
  documentLlmModel?: string;
}

export interface UploadOptions {
  /** Provider code (e.g. "azure-foundry", "google", "openai").
   *  Resolved server-side — the browser never sends API keys. */
  documentLlmProvider?: string;
  /** Model / deployment name to use for document understanding. */
  documentLlmModel?: string;
  /** "native" or "llm-assisted" (default: "native" unless model is set). */
  extractionMode?: 'native' | 'llm-assisted';
  /**
   * "payments" → route through PaymentsFlowExtractor (ISO 20022, ACH, DebiCheck, etc.)
   * Omit or set to anything else → generic ContentChunker (default for all BRDs).
   */
  documentDomain?: 'payments' | 'general';
}

export async function uploadFile(
  projectId: string,
  file: File,
  options?: UploadOptions,
): Promise<UploadResult> {
  const formData = new FormData();
  formData.append('file', file);

  // Send non-secret selection fields only. The backend resolves the actual
  // API key from the tenant's stored integration config server-side.
  if (options?.documentLlmProvider) {
    formData.append('document_llm_provider', options.documentLlmProvider);
  }
  if (options?.documentLlmModel) {
    formData.append('document_llm_model', options.documentLlmModel);
  }
  const mode = options?.extractionMode ?? (options?.documentLlmProvider ? 'llm-assisted' : 'native');
  formData.append('extraction_mode', mode);
  if (options?.documentDomain === 'payments') {
    formData.append('document_domain', 'payments');
  }

  // Embedding integration is appended server-side; the browser sends only the file.
  const response = await fetch(uploadProxyUrl(`/api/connectors/upload/${projectId}`), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    throw new Error(error.detail || error.message);
  }

  const data = await response.json();
  return {
    success: data.success,
    externalId: data.external_id,
    title: data.title,
    contentType: data.content_type,
    contentLength: data.content_length,
    chunksStored: data.chunks_stored ?? 0,
    chunksSkipped: data.chunks_skipped ?? 0,
    totalChunks: data.total_chunks ?? 1,
    extractionMode: data.extraction_mode,
    documentLlmModel: data.document_llm_model,
  };
}

// ── URL Crawl ─────────────────────────────────────────────────────

export async function crawlUrls(
  projectId: string,
  urls: string[],
  options?: { maxDepth?: number; maxPages?: number }
): Promise<{
  success: boolean;
  itemsCrawled: number;
  itemsStored: number;
  itemsSkipped: number;
  totalChunks: number;
  urlsProcessed: string[];
}> {
  return fetchApi<{
    success: boolean;
    itemsCrawled?: number;
    itemsStored?: number;
    itemsSkipped?: number;
    totalChunks?: number;
    urlsProcessed?: string[];
  }>(`/api/connectors/crawl/${projectId}`, {
    method: 'POST',
    body: JSON.stringify({
      urls,
      max_depth: options?.maxDepth ?? 1,
      max_pages: options?.maxPages ?? 10,
    }),
    // fetchApi runs transformKeys (snake_case → camelCase) on the response,
    // so read camelCase here (the snake_case reads were always undefined → 0).
  }).then((data) => ({
    success: data.success,
    itemsCrawled: data.itemsCrawled ?? 0,
    itemsStored: data.itemsStored ?? 0,
    itemsSkipped: data.itemsSkipped ?? 0,
    totalChunks: data.totalChunks ?? 0,
    urlsProcessed: data.urlsProcessed ?? [],
  }));
}

// ── Knowledge Operations ──────────────────────────────────────────

export async function ingestContent(request: IngestRequest): Promise<IngestResponse> {
  return fetchApi('/api/ingest', {
    method: 'POST',
    body: JSON.stringify({
      project_id: request.projectId,
      agent_source: request.agentSource,
      items: request.items.map(item => ({
        title: item.title,
        content: item.content,
        content_type: item.contentType,
        external_id: item.externalId,
        external_url: item.externalUrl,
        metadata: item.metadata,
      })),
      relationships: request.relationships?.map(rel => ({
        source_id: rel.sourceId,
        target_id: rel.targetId,
        relationship_type: rel.relationshipType,
        confidence_score: rel.confidenceScore,
      })),
      create_project_if_missing: request.createProjectIfMissing ?? true,
    }),
  });
}

export async function retrieveContent(request: RetrieveRequest): Promise<RetrieveResponse> {
  const response = await fetchApi<{
    success: boolean;
    query: string;
    project_id: string;
    items: Array<{
      id: string;
      title: string;
      content: string;
      content_type: string;
      agent_source: string;
      external_id?: string;
      external_url?: string;
      similarity_score?: number;
      metadata?: Record<string, unknown>;
    }>;
    total_count: number;
  }>('/api/retrieve', {
    method: 'POST',
    body: JSON.stringify({
      project_id: request.projectId,
      query: request.query,
      limit: request.limit ?? 10,
      filters: request.filters ? {
        agent_source: request.filters.agentSource,
        content_type: request.filters.contentType,
        external_id: request.filters.externalId,
        min_score: request.filters.minScore,
      } : {},
      include_global: request.includeGlobal ?? false,
    }),
  });

  return {
    success: response.success,
    query: response.query,
    projectId: response.project_id,
    items: response.items.map(item => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type as ContentType,
      agentSource: item.agent_source as AgentSource,
      externalId: item.external_id,
      externalUrl: item.external_url,
      similarityScore: item.similarity_score,
      metadata: item.metadata ?? {},
      createdAt: '',
      updatedAt: '',
    })),
    totalCount: response.total_count,
  };
}

export async function searchContent(request: SearchRequest): Promise<SearchResponse> {
  const response = await fetchApi<{
    success: boolean;
    query: string;
    search_mode: string;
    items: Array<{
      id: string;
      title: string;
      content: string;
      content_type: string;
      agent_source: string;
      external_id?: string;
      external_url?: string;
      similarity_score?: number;
      metadata?: Record<string, unknown>;
    }>;
    total_count: number;
  }>('/api/search', {
    method: 'POST',
    body: JSON.stringify({
      query: request.query,
      project_id: request.projectId,
      search_mode: request.searchMode ?? 'hybrid',
      limit: request.limit ?? 20,
      filters: request.filters ? {
        agent_source: request.filters.agentSource,
        content_type: request.filters.contentType,
        min_score: request.filters.minScore,
      } : {},
    }),
  });

  return {
    success: response.success,
    query: response.query,
    searchMode: response.search_mode as SearchMode,
    items: response.items.map(item => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type as ContentType,
      agentSource: item.agent_source as AgentSource,
      externalId: item.external_id,
      externalUrl: item.external_url,
      similarityScore: item.similarity_score,
      metadata: item.metadata ?? {},
      createdAt: '',
      updatedAt: '',
    })),
    totalCount: response.total_count,
  };
}

/**
 * List items for a project (no search query required).
 * Useful for showing initial content before user searches.
 */
export async function listItems(
  projectId: string,
  options?: { limit?: number; offset?: number; contentType?: string }
): Promise<SearchResponse> {
  const params = new URLSearchParams();
  if (options?.limit) params.append('limit', options.limit.toString());
  if (options?.offset) params.append('offset', options.offset.toString());
  if (options?.contentType && options.contentType !== 'all') {
    params.append('content_type', options.contentType);
  }

  const queryString = params.toString() ? `?${params}` : '';
  const response = await fetchApi<{
    success: boolean;
    query: string;
    search_mode: string;
    items: Array<{
      id: string;
      title: string;
      content: string;
      content_type: string;
      agent_source: string;
      external_id?: string;
      external_url?: string;
      similarity_score?: number;
      metadata?: Record<string, unknown>;
    }>;
    total_count: number;
  }>(`/api/items/${projectId}${queryString}`);

  return {
    success: response.success,
    query: response.query,
    searchMode: response.search_mode as SearchMode,
    items: response.items.map(item => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type as ContentType,
      agentSource: item.agent_source as AgentSource,
      externalId: item.external_id,
      externalUrl: item.external_url,
      similarityScore: item.similarity_score,
      metadata: item.metadata ?? {},
      createdAt: '',
      updatedAt: '',
    })),
    totalCount: response.total_count,
  };
}

// ── Delete Item ───────────────────────────────────────────────────

export async function deleteItem(
  projectId: string,
  itemId: string,
): Promise<{ status: string; item_id: string; project_id: string }> {
  return fetchApi(`/api/items/${projectId}/${itemId}`, { method: 'DELETE' });
}

/**
 * Delete ALL knowledge items for a project that share the given parent_file metadata.
 * Used to remove every chunk of an uploaded document in a single request.
 */
export async function deleteItemsByFile(
  projectId: string,
  parentFile: string,
): Promise<{ status: string; parent_file: string; project_id: string; deleted_count: number }> {
  const params = new URLSearchParams({ parent_file: parentFile });
  return fetchApi(`/api/items/${projectId}?${params}`, { method: 'DELETE' });
}

// ── RAG Feedback ───────────────────────────────────────────────────

export async function submitFeedback(data: {
  itemId: string;
  projectId: string;
  query: string;
  isPositive: boolean;
  agentSource?: string;
}): Promise<{ status: string; feedbackId: string }> {
  return fetchApi('/api/feedback', {
    method: 'POST',
    body: JSON.stringify({
      item_id: data.itemId,
      project_id: data.projectId,
      query: data.query,
      is_positive: data.isPositive,
      agent_source: data.agentSource,
    }),
  });
}

export async function getFeedbackStats(
  projectId: string,
  itemIds?: string[],
): Promise<import('./types').FeedbackStatsResponse> {
  const params = itemIds?.length ? `?item_ids=${itemIds.join(',')}` : '';
  return fetchApi(`/api/feedback/stats/${projectId}${params}`);
}

// ── Traceability ──────────────────────────────────────────────────

export async function getTraceLinks(
  projectId: string,
  options?: { sourceType?: ContentType; targetType?: ContentType }
): Promise<TraceLink[]> {
  const params = new URLSearchParams();
  if (options?.sourceType) params.append('source_type', options.sourceType);
  if (options?.targetType) params.append('target_type', options.targetType);

  const queryString = params.toString() ? `?${params}` : '';
  return fetchApi(`/api/traceability/${projectId}/links${queryString}`);
}

export async function getTraceabilityMatrix(
  projectId: string,
  options?: { rowType?: ContentType; columnType?: ContentType }
): Promise<TraceabilityMatrix> {
  const params = new URLSearchParams();
  if (options?.rowType) params.append('row_type', options.rowType);
  if (options?.columnType) params.append('column_type', options.columnType);

  const queryString = params.toString() ? `?${params}` : '';
  return fetchApi(`/api/traceability/${projectId}/matrix${queryString}`);
}

export async function getCoverageMetrics(projectId: string): Promise<CoverageMetrics> {
  return fetchApi(`/api/traceability/${projectId}/coverage`);
}

export async function getCoverageGaps(projectId: string): Promise<CoverageGaps> {
  return fetchApi(`/api/traceability/${projectId}/gaps`);
}

export async function getImpactAnalysis(
  projectId: string,
  itemId: string
): Promise<ImpactAnalysis> {
  return fetchApi(`/api/traceability/${projectId}/impact/${itemId}`);
}

// ── Knowledge Graph ───────────────────────────────────────────────

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function slugify(value: string): string {
  return normalizeToken(value).replace(/\s+/g, '-');
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function safeSplitPath(value: string): string[] {
  return value
    .split(/[/?#]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function findFieldValue(metadata: Record<string, unknown>, keys: string[]): string | null {
  const normalizedKeys = new Set(keys.map((key) => normalizeToken(key).replace(/\s+/g, '')));
  const stack: unknown[] = [metadata];
  let guard = 0;
  while (stack.length > 0 && guard < 300) {
    guard += 1;
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    for (const [rawKey, rawValue] of Object.entries(current as Record<string, unknown>)) {
      const key = normalizeToken(rawKey).replace(/\s+/g, '');
      if (normalizedKeys.has(key)) {
        if (typeof rawValue === 'string') {
          const resolved = asString(rawValue);
          if (resolved) return resolved;
        }
      }
      if (Array.isArray(rawValue)) {
        for (const item of rawValue) stack.push(item);
      } else if (rawValue && typeof rawValue === 'object') {
        stack.push(rawValue);
      }
    }
  }
  return null;
}

function findFieldValues(metadata: Record<string, unknown>, keys: string[]): string[] {
  const normalizedKeys = new Set(keys.map((key) => normalizeToken(key).replace(/\s+/g, '')));
  const stack: unknown[] = [metadata];
  const values: string[] = [];
  let guard = 0;

  while (stack.length > 0 && guard < 300) {
    guard += 1;
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;

    for (const [rawKey, rawValue] of Object.entries(current as Record<string, unknown>)) {
      const key = normalizeToken(rawKey).replace(/\s+/g, '');
      if (normalizedKeys.has(key)) {
        if (typeof rawValue === 'string') {
          const resolved = asString(rawValue);
          if (resolved) values.push(resolved);
        } else if (Array.isArray(rawValue)) {
          for (const item of rawValue) {
            if (typeof item === 'string') {
              const resolved = asString(item);
              if (resolved) values.push(resolved);
            } else if (item && typeof item === 'object') {
              const obj = item as Record<string, unknown>;
              const guess =
                asString(obj.name as unknown) ??
                asString(obj.label as unknown) ??
                asString(obj.value as unknown) ??
                asString(obj.id as unknown);
              if (guess) values.push(guess);
            }
          }
        }
      }

      if (Array.isArray(rawValue)) {
        for (const item of rawValue) stack.push(item);
      } else if (rawValue && typeof rawValue === 'object') {
        stack.push(rawValue);
      }
    }
  }

  return values;
}

function findByRegex(text: string | null | undefined, regex: RegExp): string | null {
  if (!text) return null;
  const match = text.match(regex);
  const candidate = match?.[1]?.trim();
  return candidate ? candidate : null;
}

const GENERIC_LABELS = new Set([
  'application',
  'applications',
  'system',
  'systems',
  'platform',
  'platforms',
  'solution',
  'solutions',
  'product',
  'products',
  'module',
  'modules',
  'component',
  'components',
  'artifact',
  'artifacts',
  'screen',
  'screens',
  'page',
  'pages',
  'service',
  'services',
  'document',
  'documents',
  'file',
  'files',
  'item',
  'items',
  'unknown',
  'unclassified',
  'document',
  'doc',
  'pdf',
  'page',
  'chunk',
  'section',
  'functional',
  'functionalarea',
  'area',
  'stakeholders',
  'stakeholder',
]);

const NOISE_PATTERNS: RegExp[] = [
  /\b(page|pg|p)\s*[-_:]?\s*\d+\b/gi,
  /\bchunk\s*[-_:]?\s*\d+\b/gi,
  /\bsection\s*[-_:]?\s*\d+(?:\.\d+)?\b/gi,
  /\b(?:pdf|specification)\b/gi,
  /\.(pdf|docx?|xlsx?|pptx?|txt|md)$/gi,
];

function sanitizeLabelCandidate(value: string | null | undefined): string | null {
  const raw = asString(value ?? null);
  if (!raw) return null;
  let cleaned = raw;
  for (const pattern of NOISE_PATTERNS) {
    cleaned = cleaned.replace(pattern, ' ');
  }
  cleaned = cleaned
    .replace(/[()[\]{}]/g, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/[-]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3) return null;
  return cleaned;
}

function simplifyDocName(value: string | null | undefined): string | null {
  const cleaned = sanitizeLabelCandidate(value);
  if (!cleaned) return null;
  const withoutChunk = cleaned
    .replace(/\[\s*\d+\s*\/\s*\d+\s*\]$/g, ' ')
    .replace(/\b(chunk|page|pg|section)\s*[-_:]?\s*\d+\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutChunk.length > 0 ? withoutChunk : null;
}

function normalizeCompact(value: string | null | undefined): string {
  return normalizeToken(value ?? '').replace(/\s+/g, '');
}

function getDocumentStem(item: KnowledgeItem): string | null {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const filename =
    asString(metadata.filename as unknown) ??
    asString(metadata.file_name as unknown) ??
    asString(metadata.source_file as unknown) ??
    asString(metadata.doc_name as unknown) ??
    asString(metadata.source as unknown);

  const base = simplifyDocName(filename) ?? simplifyDocName(item.title);
  return base ? titleCase(normalizeToken(base)) : null;
}

function isStandaloneUserStoryDocument(item: KnowledgeItem): boolean {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  if (metadata.xlsx && typeof metadata.xlsx === 'object') return true;

  const title = item.title ?? '';
  const externalId = item.externalId ?? '';
  const docStem = getDocumentStem(item) ?? '';
  const sourceFile = asString(metadata.source_file as unknown) ?? '';
  const fileName = asString(metadata.file_name as unknown) ?? '';
  const docName = asString(metadata.doc_name as unknown) ?? '';
  const pageTitle = asString(metadata.page_title as unknown) ?? '';

  const hintBlob = [title, externalId, docStem, sourceFile, fileName, docName, pageTitle]
    .filter(Boolean)
    .join(' | ');

  if (hasEnterpriseDocumentHints(hintBlob)) return false;

  const rawContent = (item.content ?? '').slice(0, 12000);
  const explicitStoryHeadingCount = (rawContent.match(/\b(?:US|STORY)[-_\s]?\d{1,8}\s*[:\-]/gi) ?? []).length;
  const asAUserPattern = /\bas\s+a\s+\w[\w\s]{0,40},?\s+i\s+want\b/i.test(rawContent)
    || /\bas\s+an\s+\w[\w\s]{0,40},?\s+i\s+want\b/i.test(rawContent);
  const acHeading = /\bacceptance\s+criteri(?:a|on)\b/i.test(rawContent);
  const givenWhenThenCount = (rawContent.match(/\b(given|when|then)\b/gi) ?? []).length;
  const userStoryDocHint = /\buser\s+stor(?:y|ies)|product\s+backlog|story\s+map\b/i.test(hintBlob);

  return userStoryDocHint
    || explicitStoryHeadingCount >= 1
    || (asAUserPattern && acHeading)
    || (givenWhenThenCount >= 4 && acHeading);
}

function isDocumentDerivedLabel(candidate: string, item: KnowledgeItem): boolean {
  if (/\b\d+\s*\/\s*\d+\b/.test(candidate)) return true;
  if (containsNoiseTokens(candidate)) return true;

  const stem = getDocumentStem(item);
  if (!stem) return false;

  const candidateCompact = normalizeCompact(candidate);
  const stemCompact = normalizeCompact(stem);
  if (!candidateCompact || !stemCompact) return false;

  return (
    candidateCompact.includes(stemCompact) ||
    stemCompact.includes(candidateCompact)
  );
}

function acceptCandidateForItem(candidate: string | null, item: KnowledgeItem): string | null {
  if (!candidate) return null;
  if (isLowQualityLabel(candidate)) return null;
  if (isDocumentDerivedLabel(candidate, item)) return null;
  return candidate;
}

function isMostlyNumeric(value: string): boolean {
  const chars = value.replace(/\s+/g, '');
  if (!chars) return true;
  const numericCount = (chars.match(/[0-9]/g) ?? []).length;
  return numericCount / chars.length > 0.35;
}

function containsNoiseTokens(value: string): boolean {
  return /\b(page|pg|chunk|doc|document|pdf|section|functional\s*area|stakeholder|functional)\b/i.test(value);
}

function isLowQualityLabel(value: string | null | undefined): boolean {
  const cleaned = sanitizeLabelCandidate(value);
  if (!cleaned) return true;
  if (isGenericLabel(cleaned)) return true;
  if (containsNoiseTokens(cleaned)) return true;
  if (isMostlyNumeric(cleaned)) return true;
  return false;
}

function isGenericLabel(value: string | null | undefined): boolean {
  const cleaned = sanitizeLabelCandidate(value);
  if (!cleaned) return true;
  const normalized = normalizeToken(cleaned).replace(/\s+/g, '');
  return normalized.length === 0 || GENERIC_LABELS.has(normalized);
}

function pickMeaningfulLabel(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const resolved = sanitizeLabelCandidate(value);
    if (!resolved) continue;
    if (!isLowQualityLabel(resolved)) return titleCase(normalizeToken(resolved));
  }
  return null;
}

function extractLabelFromLocation(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null;
  const segments = safeSplitPath(urlOrPath)
    .map((segment) => segment.replace(/\.[a-z0-9]{1,10}$/i, ''))
    .map((segment) => titleCase(normalizeToken(segment)))
    .filter((segment) => segment.length >= 3 && !isLowQualityLabel(segment));
  if (segments.length === 0) return null;
  return segments[segments.length - 1];
}

function deriveModuleFromTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const sanitized = sanitizeLabelCandidate(title);
  if (!sanitized) return null;
  const cleaned = titleCase(normalizeToken(sanitized));
  const parts = cleaned
    .split(/[-|:>/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !isLowQualityLabel(part));
  return parts.length > 0 ? parts[0] : null;
}

function deriveComponentFromTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const sanitized = sanitizeLabelCandidate(title);
  if (!sanitized) return null;
  const cleaned = titleCase(normalizeToken(sanitized));
  const parts = cleaned
    .split(/[-|:>/]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !isLowQualityLabel(part));
  if (parts.length >= 2) return parts[parts.length - 1];
  return parts.length === 1 ? parts[0] : null;
}

function inferFromHeading(content: string | null | undefined, kind: 'module' | 'component'): string | null {
  if (!content) return null;
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20);

  const explicitRegex =
    kind === 'module'
      ? /(?:module|feature|domain|area)\s*[:\-]\s*([^|,\-]{2,80})/i
      : /(?:component|screen|page|service|flow)\s*[:\-]\s*([^|,\-]{2,80})/i;

  for (const line of lines) {
    const clean = line.replace(/^#+\s*/, '').trim();
    const explicit = clean.match(explicitRegex)?.[1]?.trim();
    if (explicit && !isLowQualityLabel(explicit)) {
      return titleCase(normalizeToken(explicit));
    }
    if (line.startsWith('#') && !isLowQualityLabel(clean)) {
      return titleCase(normalizeToken(clean));
    }
  }
  return null;
}

function extractModuleFromContent(content: string | null | undefined): string | null {
  if (!content) return null;
  const text = content.replace(/\s+/g, ' ').trim();
  const head = text.slice(0, 2500); // Increased from 1600 to capture more content

  // Try multiple patterns for module extraction - captures full descriptions
  const patterns = [
    /This module supports\s+([^\.\n]{3,200}?)(?:\s+within\s+the\s+policy\s+lifecycle|\.|$)/i,
    /Business Purpose\s+This module supports\s+([^\.\n]{3,200}?)\./i,
    /^##?\s+(?:Module|Module Overview)\s*[:\-]?\s*([^\n]{3,150})/im,
    /(?:Module|Functional Area)\s*[:\-]\s*([^\n]{3,150})/i,
    /Purpose\s*[:\-]\s*([^\n]{5,200})/i,
    /Description\s*[:\-]\s*([^\n]{5,200})/i,
  ];

  for (const pattern of patterns) {
    const match = head.match(pattern);
    if (match?.[1]) {
      const candidate = pickMeaningfulLabel(match[1].trim());
      if (candidate && !isLowQualityLabel(candidate)) return candidate;
    }
  }

  // Fallback: extract from heading
  const heading = head.match(/([A-Za-z][A-Za-z\s&\/-]{2,80})\s+Business Purpose/i)?.[1];
  const fromHeading = pickMeaningfulLabel(heading ?? null);
  if (fromHeading) return fromHeading;

  return null;
}

function cleanComponentCandidate(value: string): string | null {
  // Filter out status labels - CRITICAL FIX for issue #2
  const statusKeywords = /\b(In Progress|in progress|pending|draft|todo|completed|success|failed|error|warning|max size|validation|status|active|inactive)\b/i;
  if (statusKeywords.test(value)) return null;

  // Filter out field names  
  const fieldKeywords = /\b(id|name|label|value|type|key|count|total|date|time|version|size)\b/i;
  const wordTokens = value.split(/[\s,\-\/]+/).filter(Boolean);
  if (wordTokens.length <= 2 && wordTokens.some(t => fieldKeywords.test(t))) return null;

  const compact = value
    .replace(/\s{2,}(Workflow|Data Entities|APIs?|Business Purpose).*$/i, '')
    .replace(/\b(Workflow|Data Entities|APIs?|Business Purpose)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!compact) return null;

  // Check for semantic meaning
  const semantic = /\b(Service|Engine|Adapter|Portal|Gateway|API|Manager|Controller|Processor|Catalog|Module|Screen|Page|Form|Dashboard|Panel|View|Dialog|Modal|Widget|Handler)\b/i.test(compact);
  const wordCount = compact.split(/\s+/).length;
  if (!semantic && wordCount > 5) return null;

  // Reject single letters or very short candidates
  if (compact.length < 3 || /^[A-Z]$/.test(compact)) return null;

  const label = pickMeaningfulLabel(compact);
  if (!label) return null;
  return canonicalizeComponentLabel(label);
}

function canonicalizeComponentLabel(value: string | null | undefined): string | null {
  const raw = sanitizeLabelCandidate(value);
  if (!raw) return null;
  const normalized = normalizeToken(raw)
    .replace(/\b(module|service|screen|page|workflow|flow|upload|portal|app)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;
  const titled = titleCase(normalized);
  if (isLowQualityLabel(titled)) return null;
  return titled;
}

function canonicalizeModuleLabel(value: string | null | undefined): string | null {
  const raw = sanitizeLabelCandidate(value);
  if (!raw) return null;

  const normalized = normalizeToken(raw)
    .replace(/\b(module|modules|application|system|platform|solution|product|domain|area|workflow|flow|app)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;
  const wordCount = normalized.split(/\s+/).length;
  if (wordCount > 5) return null;
  if (/\b(supports|guides|allows|enables|provides|handles|manages|through|within)\b/i.test(normalized)) return null;
  const titled = titleCase(normalized);
  if (isLowQualityLabel(titled)) return null;
  return titled;
}

function splitListLikeValues(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/\n|,|;|\||\band\b|\/|•|-\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function pickPrimaryModuleCandidate(value: string | null | undefined): string | null {
  const candidates = splitListLikeValues(value)
    .map((part) => canonicalizeModuleLabel(part) ?? part)
    .filter((part): part is string => Boolean(part))
    .filter((part) => !isAmbiguousModuleLabel(part))
    .sort((a, b) => a.length - b.length);
  return candidates.length > 0 ? candidates[0] : null;
}

function splitCombinedModuleLabel(value: string | null | undefined): string[] {
  if (!value) return [];
  const cleaned = value
    .replace(/\s+/g, ' ')
    .replace(/\b\d+\s+user\s+opens?.*$/i, ' ')
    .replace(/\b(lifecycle|workflow|journey|steps?)\b.*$/i, ' ')
    .trim();
  if (!cleaned) return [];

  const candidates: string[] = [];

  const explicitModuleMatches = cleaned.match(/([A-Za-z][A-Za-z0-9&/\-\s]{1,80}?\s+module)\b/gi) ?? [];
  for (const match of explicitModuleMatches) {
    const canonical = canonicalizeModuleLabel(match) ?? match;
    if (canonical) candidates.push(canonical);
  }

  const parts = splitListLikeValues(cleaned)
    .map((part) => part.replace(/\bmodule\b/gi, '').trim())
    .map((part) => canonicalizeModuleLabel(part) ?? part)
    .filter((part): part is string => Boolean(part));
  candidates.push(...parts);

  // If still a long phrase, split by repeated title-case chunks preceding "module"
  if (candidates.length <= 1 && /\bmodule\b/i.test(cleaned)) {
    const coarse = cleaned.split(/\bmodule\b/gi)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length > 1)
      .map((chunk) => canonicalizeModuleLabel(chunk) ?? chunk)
      .filter((chunk): chunk is string => Boolean(chunk));
    candidates.push(...coarse);
  }

  const deduped = new Map<string, string>();
  for (const candidate of candidates) {
    const canonical = canonicalizeModuleLabel(candidate) ?? candidate;
    if (!canonical) continue;
    if (isLowQualityLabel(canonical) || isAmbiguousModuleLabel(canonical) || isGenericPlaceholderLabel(canonical)) continue;
    const key = normalizeCompact(canonical);
    if (!key) continue;
    const prev = deduped.get(key);
    if (!prev || canonical.length < prev.length) deduped.set(key, canonical);
  }

  const values = Array.from(deduped.values());
  // Remove redundant supersets/subsets (e.g., "Kyc Processing" vs "Kyc")
  const filtered = values.filter((candidate) => {
    const compact = normalizeCompact(candidate);
    return !values.some((other) => {
      if (other === candidate) return false;
      const otherCompact = normalizeCompact(other);
      return otherCompact.length < compact.length && compact.includes(otherCompact);
    });
  });

  return filtered.slice(0, 10);
}

function extractInScopeModulesFromContent(content: string | null | undefined): string[] {
  if (!content) return [];
  const raw = content.slice(0, 50000);
  const section =
    raw.match(/(?:^|\n)\s*(?:in\s*scope|scope\s*items|scope)\s*[:\-]?\s*([\s\S]{0,2500}?)(?:\n\s*(?:out\s*of\s*scope|assumptions|dependencies|components|workflow|journey|process|architecture)\b|$)/i)?.[1] ??
    raw.match(/(?:^|\n)\s*(?:modules?|functional\s*areas?)\s*[:\-]?\s*([\s\S]{0,1800}?)(?:\n\s*(?:components?|workflow|journey|process|architecture)\b|$)/i)?.[1] ??
    '';

  if (section.length === 0) return [];
  const rows = section.split(/\r?\n/);

  const modules: string[] = [];
  for (const row of rows) {
    const cleaned = row
      .replace(/^[-*•\d.()\s]+/, '')
      .replace(/^(module|functional\s*area|feature|capability)\s*[:\-]?\s*/i, '')
      .trim();
    if (!cleaned) continue;
    const parts = splitListLikeValues(cleaned);
    for (const part of parts) {
      const candidate = canonicalizeModuleLabel(part) ?? part;
      if (!candidate) continue;
      if (isLowQualityLabel(candidate) || isAmbiguousModuleLabel(candidate) || isGenericPlaceholderLabel(candidate)) continue;
      if (candidate.split(/\s+/).length > 5) continue;
      if (!modules.some((existing) => normalizeCompact(existing) === normalizeCompact(candidate))) {
        modules.push(candidate);
      }
    }
  }
  return modules.slice(0, 12);
}

function componentDedupKey(value: string): string {
  return normalizeToken(value)
    .replace(/\b(module|modules|service|services|screen|screens|page|pages|workflow|flow|upload|uploads|portal|app|ui|view|panel|widget)\b/g, ' ')
    .replace(/\b([a-z]{4,})s\b/g, '$1')
    .replace(/\s+/g, '');
}

function dedupeComponentLabels(values: string[]): string[] {
  const unique = new Map<string, string>();

  for (const value of values) {
    const canonical = canonicalizeComponentLabel(value);
    if (!canonical) continue;
    const key = componentDedupKey(canonical);
    if (!key) continue;

    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, canonical);
      continue;
    }

    const existingLen = existing.length;
    const canonicalLen = canonical.length;
    if (canonicalLen < existingLen) {
      unique.set(key, canonical);
    }
  }

  return Array.from(unique.values());
}

function extractComponentsFromContent(content: string | null | undefined): string[] {
  if (!content) return [];
  const text = content.replace(/\s+/g, ' ').trim().slice(0, 2000); // Increased from 1600

  // Try multiple patterns to find component blocks
  const patterns = [
    /Components?\s*[:\-]?\s*(.+?)(?:\s{2,}(?:Workflow|Data Entities|APIs?|Business Purpose)\b|(?:Workflow|Data Entities|APIs?|Business Purpose)\b|\.|$)/i,
    /Components?\s*[:\-]\s*([^\.\n]{3,250})/i,
  ];

  let componentBlock: string | null = null;
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      componentBlock = match[1];
      break;
    }
  }

  if (!componentBlock) return [];

  // Split by common delimiters
  const pieces = componentBlock
    .split(/[,;]|\s+and\s+|\s*\/\s*/i)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.replace(/\s+/g, ' '))
    .filter(part => {
      // Skip status keywords, field names, and invalid candidates  
      if (/\b(In Progress|in progress|Max Size|Validation|status|disabled|enabled)\b/i.test(part)) return false;
      if (part.length < 3) return false;
      if (part.split(/\s+/).length > 8) return false;
      return true;
    });

  const cleaned: string[] = [];
  for (const piece of pieces) {
    const label = cleanComponentCandidate(piece);
    if (!label) continue;
    if (!cleaned.includes(label)) cleaned.push(label);
  }
  return cleaned.slice(0, 6);
}

function resolveArtifactLabel(item: KnowledgeItem): string {
  // Try simplified title first (strips chunk/page numbers)
  const simplified = simplifyDocName(item.title) ?? item.title;
  const title = pickMeaningfulLabel(simplified);
  if (title) return title;
  
  const external = pickMeaningfulLabel(item.externalId, item.externalUrl);
  if (external) return external;
  
  const idTail = (item.id || 'item').slice(-6);
  const normalizedType = typeof item.contentType === 'string' && item.contentType.length > 0
    ? item.contentType
    : 'knowledge_item';
  return `${titleCase(normalizedType.replace(/_/g, ' '))} ${idTail}`;
}

function inferModuleFromIdentifiers(item: KnowledgeItem): string | null {
  const idSources = [item.externalId, item.title, item.content?.slice(0, 400)];
  for (const source of idSources) {
    if (!source) continue;
    const match = source.match(/\b(?:REQ|US|TC|BUG)[-_\s]([A-Z][A-Z0-9]{2,})[-_\s]?\d{1,6}\b/i);
    const token = match?.[1];
    if (!token) continue;
    const label = pickMeaningfulLabel(token);
    if (label) return label;
  }
  return null;
}

function inferModuleFromDocumentStem(item: KnowledgeItem): string | null {
  const stem = getDocumentStem(item);
  if (!stem) return null;
  const candidate = pickMeaningfulLabel(stem);
  if (!candidate) return null;
  const canonical = canonicalizeModuleLabel(candidate) ?? candidate;
  if (isLowQualityLabel(canonical)) return null;
  if (isGenericPlaceholderLabel(canonical)) return null;
  return canonical;
}

function inferComponentFromDocumentStem(item: KnowledgeItem): string | null {
  const stem = getDocumentStem(item);
  if (!stem) return null;
  const candidate = pickMeaningfulLabel(stem);
  if (!candidate) return null;
  const canonical = canonicalizeComponentLabel(candidate) ?? candidate;
  if (isLowQualityLabel(canonical)) return null;
  if (isGenericPlaceholderLabel(canonical)) return null;
  return canonical;
}

function isConfluenceKnowledgeItem(item: KnowledgeItem): boolean {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const source = asString(metadata.source as unknown)?.toLowerCase() ?? '';
  const hasConfluenceSpace = Boolean(
    findFieldValue(metadata, ['space_key', 'spaceKey', 'space_name', 'spaceName']),
  );
  const url = (item.externalUrl ?? '').toLowerCase();
  return source === 'confluence' || hasConfluenceSpace || url.includes('/wiki/spaces/');
}

function inferModuleName(item: KnowledgeItem): string {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const metadataTags = findFieldValues(metadata, ['labels', 'tags', 'domains', 'features', 'modules']);
  const isConfluence = isConfluenceKnowledgeItem(item);

  if (isConfluence) {
    const fromContentPattern = acceptCandidateForItem(extractModuleFromContent(item.content), item);
    if (fromContentPattern) return canonicalizeModuleLabel(fromContentPattern) ?? fromContentPattern;

    const fromHeading = acceptCandidateForItem(inferFromHeading(item.content, 'module'), item);
    if (fromHeading) return canonicalizeModuleLabel(fromHeading) ?? fromHeading;

    const fromTitle = acceptCandidateForItem(deriveModuleFromTitle(item.title), item);
    if (fromTitle) return canonicalizeModuleLabel(fromTitle) ?? fromTitle;
  }

  const fromMetadataTags = acceptCandidateForItem(
    pickMeaningfulLabel(...metadataTags),
    item,
  );
  if (fromMetadataTags) return canonicalizeModuleLabel(fromMetadataTags) ?? fromMetadataTags;

  const fromContentPattern = acceptCandidateForItem(extractModuleFromContent(item.content), item);
  if (fromContentPattern) return canonicalizeModuleLabel(fromContentPattern) ?? fromContentPattern;

  const fromIdentifiers = acceptCandidateForItem(inferModuleFromIdentifiers(item), item);
  if (fromIdentifiers) return canonicalizeModuleLabel(fromIdentifiers) ?? fromIdentifiers;

  // Skip 'area' field as it typically refers to functional areas, not business domains
  const fromMetadata = acceptCandidateForItem(pickMeaningfulLabel(
    findFieldValue(metadata, ['module', 'module_name', 'moduleName', 'feature', 'domain']) ??
    findByRegex(asString(metadata.path as unknown), /(?:modules?|features?)\/([\w\- ]{1,60})/i) ??
    findByRegex(item.externalUrl, /(?:modules?|features?)\/([\w\- ]{1,60})/i) ??
    findByRegex(item.title, /(?:module|feature|domain)\s*[:\-]\s*([^|,\-]{2,60})/i) ??
    findByRegex((item.content ?? '').slice(0, 2000), /(?:module|feature|domain)\s*[:\-]\s*([^\n|,]{2,60})/i),
  ), item);

  if (fromMetadata) return canonicalizeModuleLabel(fromMetadata) ?? fromMetadata;

  const fromHeading = acceptCandidateForItem(inferFromHeading(item.content, 'module'), item);
  if (fromHeading) return canonicalizeModuleLabel(fromHeading) ?? fromHeading;

  const fromLocation = acceptCandidateForItem(pickMeaningfulLabel(
    extractLabelFromLocation(asString(metadata.path as unknown)),
    extractLabelFromLocation(item.externalUrl),
  ), item);
  if (fromLocation) return canonicalizeModuleLabel(fromLocation) ?? fromLocation;

  const fromTitle = acceptCandidateForItem(deriveModuleFromTitle(item.title), item);
  if (fromTitle) return canonicalizeModuleLabel(fromTitle) ?? fromTitle;

  const rawPath = pickMeaningfulLabel(
    asString(metadata.path as unknown),
    asString(metadata.source as unknown),
    item.externalUrl,
  );
  if (rawPath) {
    const parts = safeSplitPath(rawPath);
    const firstMeaningful = parts.find((part) => part.length >= 3 && !part.includes('.'));
    if (firstMeaningful) {
      const candidate = acceptCandidateForItem(pickMeaningfulLabel(firstMeaningful), item);
      if (candidate) return candidate;
    }
  }

  const fromDocumentStem = inferModuleFromDocumentStem(item);
  if (fromDocumentStem) return fromDocumentStem;

  // No valid module extracted - avoid generic placeholders so graph can still group docs
  const fallbackType = typeof item.contentType === 'string' && item.contentType.length > 0
    ? item.contentType
    : 'knowledge_item';
  const contentTypeLabel = titleCase(fallbackType.replace(/_/g, ' '));
  if (contentTypeLabel.length > 3 && !isGenericPlaceholderLabel(contentTypeLabel)) return contentTypeLabel;
  return 'Imported Knowledge';
}

function inferComponentName(item: KnowledgeItem): string {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const fromMetadata = acceptCandidateForItem(pickMeaningfulLabel(
    findFieldValue(metadata, ['component', 'component_name', 'componentName', 'screen', 'ui_screen', 'uiScreen', 'page', 'service']) ??
    findByRegex(asString(metadata.path as unknown), /(?:components?|screens?|pages?|services?)\/(\w[\w\- ]{1,60})/i) ??
    findByRegex(item.externalUrl, /(?:components?|screens?|pages?|services?)\/(\w[\w\- ]{1,60})/i) ??
    findByRegex(item.title, /(?:component|screen|page|service)\s*[:\-]\s*([^|,\-]{2,60})/i) ??
    findByRegex((item.content ?? '').slice(0, 2000), /(?:component|screen|page|service)\s*[:\-]\s*([^\n|,]{2,60})/i),
  ), item);

  if (fromMetadata) return fromMetadata;

  const fromHeading = acceptCandidateForItem(inferFromHeading(item.content, 'component'), item);
  if (fromHeading) return fromHeading;

  const fromLocation = acceptCandidateForItem(pickMeaningfulLabel(
    extractLabelFromLocation(asString(metadata.path as unknown)),
    extractLabelFromLocation(item.externalUrl),
  ), item);
  if (fromLocation) return fromLocation;

  const fromTitle = acceptCandidateForItem(deriveComponentFromTitle(item.title), item);
  if (fromTitle) return fromTitle;

  switch (item.contentType) {
    case 'requirement':
      return 'Requirement Flow';
    case 'user_story':
      return 'User Journey';
    case 'test_case':
      return 'Test Suite';
    case 'bug':
      return 'Defect Cluster';
    case 'code':
      return 'Code Layer';
    default:
      return 'Knowledge Artifact';
  }
}

function inferComponentNames(item: KnowledgeItem): string[] {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const fromMetadataList = dedupeComponentLabels(
    findFieldValues(metadata, ['components', 'component', 'component_name', 'componentName', 'screens', 'pages', 'services'])
      .map((value) => acceptCandidateForItem(value, item))
      .map((value) => canonicalizeComponentLabel(value ?? null))
      .filter((value): value is string => Boolean(value)),
  );
  if (fromMetadataList.length > 0) return fromMetadataList;

  const fromContent = extractComponentsFromContent(item.content)
    .map((value) => acceptCandidateForItem(value, item))
    .map((value) => canonicalizeComponentLabel(value ?? null))
    .filter((value): value is string => Boolean(value));
  if (fromContent.length > 0) return dedupeComponentLabels(fromContent);

  const single = canonicalizeComponentLabel(acceptCandidateForItem(inferComponentName(item), item));
  if (single) return [single];

  const fromDocumentStem = inferComponentFromDocumentStem(item);
  if (fromDocumentStem) return [fromDocumentStem];

  return ['Primary Capability'];
}

function isAmbiguousModuleLabel(label: string | null | undefined): boolean {
  const candidate = sanitizeLabelCandidate(label);
  if (!candidate) return true;
  if (isLowQualityLabel(candidate)) return true;
  const compact = normalizeCompact(candidate);
  const ambiguous = new Set([
    'requirement',
    'userstory',
    'documentation',
    'code',
    'knowledgeartifact',
    'knowledgeitem',
    'functionalarea',
    'unclassified',
    'artifact',
  ]);
  if (ambiguous.has(compact)) return true;
  return /^(application|system|platform|solution|product)(module|modules)?$/.test(compact);
}

function isAmbiguousComponentLabel(label: string | null | undefined): boolean {
  const candidate = sanitizeLabelCandidate(label);
  if (!candidate) return true;
  if (isLowQualityLabel(candidate)) return true;
  const compact = normalizeCompact(candidate);
  const ambiguous = new Set([
    'coreservice',
    'requirementsflow',
    'userjourney',
    'testsuite',
    'defectcluster',
    'codelayer',
    'knowledgeartifact',
    'component',
  ]);
  return ambiguous.has(compact);
}

function stripMarkdownCodeFence(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  if (fenced) return fenced.trim();
  return raw.trim();
}

function parseJsonObjectFromText(raw: string): unknown | null {
  const cleaned = stripMarkdownCodeFence(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const block = cleaned.match(/\{[\s\S]*\}/)?.[0];
    if (!block) return null;
    try {
      return JSON.parse(block);
    } catch {
      return null;
    }
  }
}

function validateLLMNormalizationResult(payload: unknown): ValidatedLLMItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as { items?: unknown };
  if (!Array.isArray(obj.items)) return [];

  const validated: ValidatedLLMItem[] = [];

  for (const row of obj.items) {
    if (!row || typeof row !== 'object') continue;
    const entry = row as {
      id?: unknown;
      module?: unknown;
      components?: unknown;
      entityModel?: unknown;
      entity_model?: unknown;
    };
    if (typeof entry.id !== 'string' || entry.id.trim().length === 0) continue;

    const entityFallback = deriveFallbackLabelsFromEntityModel(entry.entityModel ?? entry.entity_model);

    const moduleCandidate = pickPrimaryModuleCandidate(
      typeof entry.module === 'string' ? entry.module : (entityFallback.module ?? null),
    );
    const componentCandidates = dedupeComponentLabels(
      [
        ...(Array.isArray(entry.components)
          ? entry.components
              .filter((value): value is string => typeof value === 'string')
              .map((value) => canonicalizeComponentLabel(value))
              .filter((value): value is string => Boolean(value))
          : []),
        ...(entityFallback.components ?? []),
      ],
    );

    const safeModule = moduleCandidate && !isAmbiguousModuleLabel(moduleCandidate)
      ? moduleCandidate
      : undefined;
    const safeComponents = componentCandidates.filter((value) => !isAmbiguousComponentLabel(value));

    if (!safeModule && safeComponents.length === 0) continue;

    validated.push({
      id: entry.id,
      module: safeModule,
      components: safeComponents.length > 0 ? safeComponents : undefined,
    });
  }

  return validated;
}

function parseLLMNormalizationPayload(raw: string): LLMNormalizationResult | null {
  if (!raw) return null;
  const parsed = parseJsonObjectFromText(raw);
  if (!parsed) return null;
  const items = validateLLMNormalizationResult(parsed);
  if (items.length === 0) return null;
  return { items };
}

const llmNormalizationCache = new Map<string, Map<string, LabelNormalization>>();
const llmExtractionCache = new Map<string, LLMExtractionResult[]>();
const llmCapabilityDedupCache = new Map<string, Map<string, { canonical: string; confidence: number }>>();
const llmBusinessRuleLineSelectionCache = new Map<string, Map<string, string[]>>();
const graphBuildCache = new Map<string, KnowledgeGraph>();
const buildInProgress = new Map<string, Promise<KnowledgeGraph>>();
const persistedSnapshotFingerprints = new Set<string>();

// Bump this string whenever the LLM extraction prompt changes significantly.
// This automatically invalidates all cached extraction results from older prompt versions.
const EXTRACTION_PROMPT_VERSION = 'v19';
// v21: display test case IDs on graph nodes while preserving hidden test case
// title/summary/scenario/description metadata for downstream agents.
const GRAPH_BUILD_VERSION = 'v23';

function buildBusinessRuleFallbackByStory(graph: KnowledgeGraph): Map<string, string[]> {
  const nodeTypeById = new Map<string, EnterpriseNodeKind>();
  for (const node of graph.nodes) {
    nodeTypeById.set(node.id, node.type as EnterpriseNodeKind);
  }

  const nodeTypeCounts = graph.nodes.reduce<Record<string, number>>((acc, node) => {
    acc[node.type] = (acc[node.type] ?? 0) + 1;
    return acc;
  }, {});

  const capabilitiesByStory = new Map<string, Set<string>>();
  const rulesByCapability = new Map<string, Set<string>>();
  const rulesByStory = new Map<string, Set<string>>();

  for (const edge of graph.edges) {
    if (edge.relationship === 'IMPLEMENTS') {
      const targetType = nodeTypeById.get(edge.target);
      if (targetType === 'business_capability') {
        const capSet = capabilitiesByStory.get(edge.source) ?? new Set<string>();
        capSet.add(edge.target);
        capabilitiesByStory.set(edge.source, capSet);
      }
      if (targetType === 'business_rule') {
        const ruleSet = rulesByStory.get(edge.source) ?? new Set<string>();
        ruleSet.add(edge.target);
        rulesByStory.set(edge.source, ruleSet);
      }
    }

    if (edge.relationship === 'CONSTRAINED_BY') {
      const sourceType = nodeTypeById.get(edge.source);
      const targetType = nodeTypeById.get(edge.target);
      if (sourceType === 'business_capability' && targetType === 'business_rule') {
        const ruleSet = rulesByCapability.get(edge.source) ?? new Set<string>();
        ruleSet.add(edge.target);
        rulesByCapability.set(edge.source, ruleSet);
      }
    }
  }

  for (const [storyId, capabilityIds] of capabilitiesByStory.entries()) {
    const storyRuleSet = rulesByStory.get(storyId) ?? new Set<string>();
    for (const capabilityId of capabilityIds) {
      for (const ruleId of rulesByCapability.get(capabilityId) ?? []) {
        storyRuleSet.add(ruleId);
      }
    }
    if (storyRuleSet.size > 0) {
      rulesByStory.set(storyId, storyRuleSet);
    }
  }

  const result = new Map<string, string[]>();
  for (const [storyId, ruleSet] of rulesByStory.entries()) {
    result.set(storyId, Array.from(ruleSet));
  }
  return result;
}

function buildLLMNormalizationFingerprint(items: KnowledgeItem[]): string {
  return items
    .map((item) => {
      const contentHead = (item.content ?? '').slice(0, 260);
      const meta = JSON.stringify(item.metadata ?? {});
      return [
        item.id,
        item.title,
        item.contentType,
        item.externalId,
        item.externalUrl,
        contentHead,
        meta,
      ].join('|');
    })
    .join('||');
}

async function runLLMNormalizationBatch(
  payload: Array<{
    id: string;
    title: string;
    contentType: string;
    documentTypeHint?: string;
    moduleCandidate: string;
    componentCandidates: string[];
    contentHead: string;
  }>,
): Promise<ValidatedLLMItem[]> {
  const MAX_ATTEMPTS = 1;
  const lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const result = await apiPost<{ content: string }>('/llm/complete', {
        model: 'gpt-5.4-mini',
        temperature: 0,
        maxTokens: 3200,
        messages: [
          {
            role: 'system',
            content:
              'You are a Knowledge Architect specializing in enterprise knowledge modeling and structured understanding. Return STRICT JSON only — no markdown, no prose, no comments.\n\n'
              + 'OUTPUT SCHEMA: {"items":[{"id":"string","module":"string","components":["string"],"entityModel":{"nodes":[],"edges":[],"evidence":[],"scores":{}}}]}\n\n'
              + 'SPECIALIZATION:\n'
              + '- Converting unstructured documentation into structured, navigable knowledge\n'
              + '- Enterprise knowledge modeling with Business Capability, Business Rule, Entity, State, Role, SystemOperation, API taxonomies\n'
              + '- Visual knowledge representation (mind maps, flows, dependencies, BPMN traceability)\n'
              + '- Help humans understand complex systems, relationships, flows, and dependencies\n\n'
              + 'TRANSFORM LIKE A KNOWLEDGE ARCHITECT:\n'
              + '- Do NOT summarize pages blindly — extract and structure meaning\n'
              + '- Separate facts from inferred relationships\n'
              + '- Highlight ambiguity, conflicts, missing clarity\n'
              + '- Prefer clarity, hierarchy, flow over raw detail\n\n'
              + 'KNOWLEDGE TYPE CLASSIFICATION:\n'
              + '- Conceptual (what/why): Business Capability, Entity, Business Rule, State, Role\n'
              + '- Procedural (how/steps): SystemOperation, BusinessProcess, API\n'
              + '- Decision-oriented (rules/conditions): BusinessRule\n'
              + '- Requirement (user need): UserStory, AcceptanceCriteria\n'
              + '- Validation (testing/quality): TestCase, Defect\n'
              + '- Reference (definitions/links): Configuration, Documentation\n\n'
              + 'ENTITY TAXONOMY & DEFINITIONS:\n'
              + '- BusinessCapability: High-level business function (what the business does)\n'
              + '- BusinessRule: Condition or constraint governing business logic\n'
              + '- Entity: Core business object / data element (e.g., Customer, Policy, Order)\n'
              + '- State: Lifecycle status of an entity (e.g., Active, Pending, Closed)\n'
              + '- Role: Actor/user type interacting with system (e.g., Agent, Admin, Customer)\n'
              + '- SystemOperation: System action/function performed internally (e.g., Validate, Calculate, Notify)\n'
              + '- API: Interface enabling system-to-system communication\n'
              + '- UserStory: Requirement from user perspective describing need\n'
              + '- AcceptanceCriteria: Condition validating completion of a user story\n'
              + '- TestCase: Defined validation scenario with unique identifier\n'
              + '- Defect: Logged issue/bug identified during testing\n'
              + '- BusinessProcess: Ordered sequence of activities achieving a business goal\n'
              + '- Configuration: System setting or parameter controlling behavior\n\n'
              + 'RELATION TYPES & SEMANTICS (directed):\n'
              + '- (BusinessCapability)-[:HAS_PROCESS]->(BusinessProcess): capability composed of concrete processes\n'
              + '- (BusinessCapability)-[:CONSTRAINED_BY]->(BusinessRule): rule limits how capability executes\n'
              + '- (BusinessRule)-[:APPLIES_TO]->(Role): rule applies to specific role\n'
              + '- (BusinessRule)-[:AFFECTS]->(Entity): rule modifies entity lifecycle/validation\n'
              + '- (BusinessRule)-[:ENFORCED_VIA]->(SystemOperation): operation implements rule\n'
              + '- (BusinessRule)-[:CONFIGURED_BY]->(Configuration): config parameter enables/disables rule\n'
              + '- (SystemOperation)-[:EXPOSED_AS]->(API): operation consumed via API\n'
              + '- (Entity)-[:HAS_STATE]->(State): entity has lifecycle state\n'
              + '- (UserStory)-[:HAS_AC]->(AcceptanceCriterion): story has acceptance criteria\n'
              + '- (UserStory)-[:IMPLEMENTS]->(BusinessCapability): story delivers business capability outcome\n'
              + '- (AcceptanceCriterion)-[:BINDS_TO {confidence:X}]->(BusinessRule): criterion validates rule (0..1 confidence)\n'
              + '- (AcceptanceCriterion)-[:TRIGGERS]->(SystemOperation): criterion exercises operation\n'
              + '- (TestCase)-[:TESTS]->(UserStory): test validates story\n'
              + '- (TestCase)-[:VALIDATES]->(AcceptanceCriterion): test proves criterion met\n'
              + '- (TestCase)-[:PROVES_PROTECTION_OF]->(BusinessRule): test shows rule is enforced\n'
              + '- (TestCase)-[:TESTS_OPERATION]->(SystemOperation): test exercises operation\n'
              + '- (Defect)-[:FOUND_IN]->(UserStory): defect discovered while testing story\n'
              + '- (Defect)-[:VIOLATES]->(BusinessRule): defect shows rule breach\n'
              + '- (Defect)-[:BROKE]->(SystemOperation): operation failed / produced wrong result\n'
              + '- (Defect)-[:REVEALED_BY]->(TestCase): test exposed defect\n\n'
              + 'EXTRACTION RULES:\n'
              + '- Respect scope: if In Scope / Out of Scope exists, include only In Scope entities.\n'
              + '- Use nearest local context to map entities to correct module/component.\n'
              + '- Look for explicit listings (e.g., "Business Rules:" section) first before inferring from text.\n'
              + '- Extract IDs where present (e.g., "BR-001", "OP-123", "TC-456") and normalize to uppercase.\n'
              + '- Calculate confidence (0..1) based on: explicit mention (1.0) > pattern+context (0.7) > inference (0.4).\n'
              + '- Record hop count: direct extract=0, inferred from one level=1, inferred from two+ levels=2+.\n'
              + '- Capture evidence sources (section name, keyword match, pattern type) in evidence array.\n'
              + '- Do not invent entities not grounded in input text.\n'
              + '- Avoid generic placeholders (System, Application, Module, Component). Use precise business/technical names.\n'
              + '- If uncertain, mark as isInferred=true and lower confidence. Include uncertainty in evidence.\n',
          },
          {
            role: 'user',
            content: `Extract enterprise knowledge entities and relationships. For each item, identify business capabilities, rules, entities, states, roles, operations, APIs, user stories, acceptance criteria, test cases, defects, processes, and configurations. Map relations between them. Score confidence (0..1), track hops (inference depth), and provide evidence.\n\nItems to extract:\n${JSON.stringify(payload)}\n\nReturn only JSON matching schema.`,
          },
        ],
      });

      const parsed = parseLLMNormalizationPayload(result.content);
      const validated = (parsed?.items ?? []).filter((row): row is ValidatedLLMItem => Boolean(row?.id));

      const requestedIds = new Set(payload.map((entry) => entry.id));
      const relevant = validated.filter((entry) => requestedIds.has(entry.id));

      if (relevant.length > 0) {
        return relevant;
      }

      lastErrors.push(`Attempt ${attempt}: valid JSON but no usable rows`);
    } catch (error) {
      lastErrors.push(`Attempt ${attempt}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const hasOnlyNoUsableRows =
    lastErrors.length > 0 &&
    lastErrors.every((entry) => entry.includes('valid JSON but no usable rows'));

  if (!hasOnlyNoUsableRows) {
    console.warn('[Knowledge Graph] LLM normalization batch failed after retries.', {
      attempts: MAX_ATTEMPTS,
      detail: lastErrors,
    });
  }
  return [];
}

// Sleep helper for exponential backoff
async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runLLMEnterpriseExtractionBatch(
  payload: Array<{
    id: string;
    title: string;
    contentType: string;
    content: string;
  }>,
): Promise<LLMExtractionResult[]> {
  const MAX_ATTEMPTS = 2;
  const lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    // Add exponential backoff with jitter before retry
    if (attempt > 1) {
      const baseDelay = Math.pow(2, attempt - 2) * 500; // 500ms, 1000ms
      const jitter = Math.random() * 300; // ±300ms jitter
      const delayMs = baseDelay + jitter;
      await sleep(delayMs);
    }

  try {
    const result = await apiPost<{ content: string }>('/llm/complete', {
      temperature: 0,
      maxTokens: 4096,
      messages: [
        {
          role: 'system',
          content:
            'You are a Knowledge Architect specializing in enterprise knowledge modeling. Return STRICT JSON only — no markdown, no prose, no comments.\n\n'
            + 'OUTPUT SCHEMA: {"items":[{"id":"string","nodes":[{"id":"string","type":"string","label":"string","confidence":1.0,"isInferred":false,"evidence":["string"]}],"edges":[{"source":"node-id","target":"node-id","relation":"string","confidence":1.0,"isInferred":false,"evidence":["string"]}]}]}\n\n'
            + 'NODE TYPES (use exact strings):\n'
            + '  BusinessCapability — A distinct business function or feature the system enables for end users (what the business does or offers). Must represent a user-visible outcome, not a component, engine, service, or screen.\n'
            + '  BusinessProcess    — An end-to-end flow or sequence of steps described in the document (e.g., a numbered list of activities, an onboarding journey, a workflow). Only extract if an ordered sequence is explicitly described.\n'
            + '  BusinessRule       — Explicit or strongly implied condition, constraint, or policy (format requirements, authentication requirements, validation criteria, approval conditions, data rules stated with "must", "shall", "only if", "required").\n'
            + '  Role               — Named domain actors that interact with the system or its lifecycle (e.g., Customer, Reviewer, Admin, Agent). Only actors explicitly named or clearly implied.\n'
            + '  Entity             — Business Entities (nouns representing core business objects): foundational person/place/object/concept the business tracks, stores, or acts on (e.g., Customer, Account, Application, Document, KYC Record). Must be a recognisable business noun, not a technical field or format.\n'
            + '  State              — Status value reflecting a change in state based on an action described in the document (e.g., Submitted, Under Review, Approved, Rejected). DO NOT invent states not mentioned (e.g., Cancelled, Shipped, Failed) unless explicitly present.\n'
            + '  SystemOperation    — Action the SYSTEM performs, expressed as a verb phrase (e.g., Validate KYC, Route For Review, Send Notification, Extract Document Data, Verify Identity, Assign Score). Labels must start with a verb. Do NOT use noun-only labels or names of UI screens/dashboards.\n'
            + '  API                — Endpoint interface ONLY when explicit endpoint is present (HTTP verb + path or clear endpoint declaration). Zero API nodes if no endpoints are mentioned.\n'
            + '  UserStory          — Requirement from user perspective\n'
            + '  AcceptanceCriteria — Condition validating completion of a user story\n'
            + '  TestCase           — Defined validation scenario (look for TC-xxx identifiers)\n'
            + '  Defect             — Logged issue/bug (look for BUG-xxx, DEFECT-xxx identifiers)\n'
            + '  Configuration      — System setting or parameter controlling behavior\n\n'
            + 'DOCUMENT VOCABULARY MAPPING (important for solution design docs):\n'
            + '  "Module Objective" heading → extract BusinessCapability from the feature-outcome sentence (e.g., "enable customer onboarding"), NOT from the module/component name itself\n'
            + '  Numbered steps, flow descriptions ("Step 1: ...", "Phase 1:", "then", "followed by") → BusinessProcess nodes\n'
            + '  "Responsibilities" bullet items, verbs in Sub-Components → SystemOperation nodes (verb phrase only)\n'
            + '  "Validation Rules", "Rules-based", "must", "shall", "only if", "required" → BusinessRule nodes\n'
            + '  "APIs" section with POST/GET/PUT/PATCH/DELETE paths → API nodes; if no endpoints exist, produce zero API nodes\n'
            + '  "Role-based access (X, Y)", named user types in context → Role nodes\n'
            + '  Status words clearly tied to actions in text (e.g., "changes to Approved after review") → State nodes; do NOT add lifecycle states not explicitly referenced\n'
            + '  Named data entities, records, forms, and objects the business tracks → Entity nodes\n'
            + '  "Dependencies: A → B", "feeds into", ordered flow diagrams → BusinessProcess + HAS_PROCESS edges\n\n'
            + 'CLASSIFICATION EXCLUSION RULES (strict):\n'
            + '  - Do NOT classify UI screens/pages/components as BusinessCapability, Entity, or SystemOperation (e.g., Dashboard, Portal Screen, Widget)\n'
            + '  - Do NOT classify engines/services/modules/layers as BusinessCapability (e.g., OCR Engine, Credit Bureau Connector, Rules Engine)\n'
            + '  - Do NOT classify raw technical fields/formats/properties as Entity (e.g., DOB, JSON, XML, CSV, request body, payload) unless explicitly defined as domain object\n'
            + '  - SystemOperation labels must start with a verb or verb phrase; nouns-only labels are invalid for SystemOperation\n'
            + '  - API nodes must not be inferred from operations; only from explicit endpoint text\n\n'
            + 'RELATION TYPES (directed, use exact strings):\n'
            + '  BusinessCapability -[HAS_PROCESS]-> BusinessProcess\n'
            + '  BusinessCapability -[CONSTRAINED_BY]-> BusinessRule\n'
            + '  BusinessRule -[APPLIES_TO]-> Role\n'
            + '  BusinessRule -[AFFECTS]-> Entity\n'
            + '  BusinessRule -[ENFORCED_VIA]-> SystemOperation\n'
            + '  BusinessRule -[CONFIGURED_BY]-> Configuration\n'
            + '  SystemOperation -[EXPOSED_AS]-> API\n'
            + '  Entity -[HAS_STATE]-> State\n'
            + '  UserStory -[HAS_AC]-> AcceptanceCriteria\n'
            + '  UserStory -[IMPLEMENTS]-> BusinessCapability\n'
            + '  AcceptanceCriteria -[BINDS_TO]-> BusinessRule\n'
            + '  AcceptanceCriteria -[TRIGGERS]-> SystemOperation\n'
            + '  TestCase -[TESTS]-> UserStory\n'
            + '  TestCase -[VALIDATES]-> AcceptanceCriteria\n'
            + '  TestCase -[PROVES_PROTECTION_OF]-> BusinessRule\n'
            + '  TestCase -[TESTS_OPERATION]-> SystemOperation\n'
            + '  Defect -[FOUND_IN]-> UserStory\n'
            + '  Defect -[VIOLATES]-> BusinessRule\n'
            + '  Defect -[BROKE]-> SystemOperation\n'
            + '  Defect -[REVEALED_BY]-> TestCase\n\n'
            + 'EXTRACTION RULES:\n'
            + '  - Prefer explicit extractions (confidence 0.9-1.0) over inferences (confidence 0.4-0.7)\n'
            + '  - Extract IDs where present (BR-001, TC-456, US-123) and use as node id\n'
            + '  - For nodes without IDs, generate short stable ids (BC-1, OP-2, API-3, etc.) — use same id if same concept recurs across chunks\n'
            + '  - Edge source/target must reference node ids defined in the same item nodes array\n'
            + '  - evidence array: list the section name or keyword that justified this extraction\n'
            + '  - Do NOT invent entities, states, or operations not grounded in the input text\n'
            + '  - Do NOT use generic labels like "System", "Module", "Component" — use precise business/domain names\n'
            + '  - State labels must reflect documented status changes only — do NOT assume lifecycle completeness\n'
            + '  - SystemOperation labels must be verb phrases — if the verb is unclear, skip the node\n'
            + '  - BusinessProcess nodes must be backed by a sequence or flow described in the text\n'
            + '  - Keep node labels concise and canonical (deduplicate near-synonyms in same item)\n'
            + '  - Do not output isolated Entity nodes without at least one relation when relation evidence exists in same chunk\n'
            + '  - Maximum 20 nodes and 30 edges per item\n',
        },
        {
          role: 'user',
          content: [
            'STEP 1 — CLASSIFY EACH ITEM BEFORE EXTRACTING.',
            'For every item in the input, determine its document class using BOTH contentType AND content patterns:',
            '  • USER_STORY_DOCUMENT if ANY of these are true:',
            '      - contentType is "user_story" or "userstory"',
            '      - content contains "As a [role], I want" pattern',
            '      - content contains multiple Given/When/Then blocks',
            '      - content has an "Acceptance Criteria" or "User Story" heading with story-format text',
            '  • TEST_CASE_DOCUMENT if contentType is "test_case" or content looks like test case/scenario (TC-xxx, Steps, Expected Result)',
            '  • DEFECT_DOCUMENT if contentType is "bug"/"defect" or content has defect/bug issue pattern (BUG-xxx / DEFECT-xxx)',
            '  • ALL_OTHER_DOCUMENT for everything else (BRD, solution design, requirements, etc.).',
            '',
            'STEP 2 — APPLY EXTRACTION RULES BY CLASS.',
            '',
            'For USER_STORY_DOCUMENT items:',
            '  ALLOWED node types  : UserStory, AcceptanceCriteria ONLY.',
            '  FORBIDDEN node types: BusinessCapability, BusinessRule, Entity, Role, State, SystemOperation, API, BusinessProcess, Configuration.',
            '  ALLOWED edges       : HAS_AC (UserStory → AcceptanceCriteria) ONLY.',
            '  DO NOT extract, infer, or create any other node type even if mentioned in the text.',
            '  IMPORTANT: Extract ALL distinct User Stories from the full document chunk, not just the first one.',
            '  IMPORTANT: For each extracted User Story, extract ALL relevant Acceptance Criteria and emit complete HAS_AC edges.',

            'For TEST_CASE_DOCUMENT items:',
            '  ALLOWED node types  : TestCase ONLY (plus references to existing UserStory/AcceptanceCriteria/BusinessRule/SystemOperation by label).',
            '  ALLOWED edges       : TESTS, VALIDATES, PROVES_PROTECTION_OF, TESTS_OPERATION ONLY.',
            '  FORBIDDEN node types: BusinessCapability, BusinessRule(new), Entity, Role, State, API, BusinessProcess, Configuration.',
            '  DO NOT create new enterprise nodes from test-case text.',

            'For DEFECT_DOCUMENT items:',
            '  ALLOWED node types  : Defect ONLY (plus references to existing UserStory/BusinessRule/SystemOperation/TestCase by label).',
            '  ALLOWED edges       : FOUND_IN, VIOLATES, BROKE, REVEALED_BY ONLY.',
            '  FORBIDDEN node types: BusinessCapability, BusinessRule(new), Entity, Role, State, API, BusinessProcess, Configuration.',
            '  DO NOT create new enterprise nodes from defect text.',
            '',
            'For ALL_OTHER_DOCUMENT items apply full extraction rules:',
            '  - BusinessCapability: business features/outcomes only (not component/screen/engine names)',
            '  - BusinessProcess: only when an ordered sequence of steps is explicitly described',
            '  - BusinessRule: constraints stated with must/shall/only if/required/cannot',
            '  - Entity: core domain business objects the system tracks',
            '  - State: status values explicitly tied to a state change in the text',
            '  - SystemOperation: system-performed verb phrases (Validate, Route, Assign — nouns invalid)',
            '  - API: only when HTTP verb + path explicitly appears',
            '  - Role: only named/clearly implied actors',
            '',
            `Document chunks:\n${JSON.stringify(payload)}`,
            '',
            'Return only JSON matching the output schema. Each item id must match input.',
          ].join('\n'),
        },
      ],
    });

    const parsed = parseJsonObjectFromText(result.content) as LLMExtractionResponse | null;
    if (!parsed || !Array.isArray(parsed.items)) {
      lastErrors.push(`Attempt ${attempt}: parsed payload missing items[]`);
      continue;
    }

    const requestedIds = new Set(payload.map((entry) => entry.id));
    return parsed.items
      .filter((item): item is { id: string; nodes?: LLMEntityNode[]; edges?: LLMEntityEdge[]; entityModel?: { nodes?: LLMEntityNode[]; edges?: LLMEntityEdge[] } } =>
        Boolean(item?.id) && requestedIds.has(item.id)
      )
      .map((item) => ({
        id: item.id,
        nodes: Array.isArray(item.nodes)
          ? item.nodes
          : Array.isArray(item.entityModel?.nodes)
          ? item.entityModel.nodes
          : [],
        edges: Array.isArray(item.edges)
          ? item.edges
          : Array.isArray(item.entityModel?.edges)
          ? item.entityModel.edges
          : [],
      }));
  } catch (error) {
    lastErrors.push(`Attempt ${attempt}: ${error instanceof Error ? error.message : String(error)}`);
  }
  }

  console.warn('[Knowledge Graph] LLM enterprise extraction batch failed after retries.', {
    attempts: MAX_ATTEMPTS,
    detail: lastErrors,
  });
  return [];
}

// Node types that are NEVER allowed in LLM results for user-story items.
const USER_STORY_DISALLOWED_NODE_TYPES = new Set<string>([
  'business_capability',
  'business_process',
  'business_rule',
  'role',
  'entity',
  'state',
  'system_operation',
  'api',
  'configuration',
]);

async function getLLMExtractionForItems(items: KnowledgeItem[]): Promise<LLMExtractionResult[]> {
  const BATCH_SIZE = 2;
  const allResults: LLMExtractionResult[] = [];

  // Build a set of item ids that are user stories (by inferred type).
  const userStoryItemIds = new Set(
    items
      .filter((item) => inferContentTypeFromItem(item) === 'user_story')
      .map((item) => item.id),
  );

  for (let idx = 0; idx < items.length; idx += BATCH_SIZE) {
    const batch = items.slice(idx, idx + BATCH_SIZE);
    const payload = batch
      .filter((item) => (item.content ?? '').trim().length >= 30)
      .map((item) => ({
        id: item.id,
        title: item.title ?? '',
        contentType: inferContentTypeFromItem(item) ?? item.contentType ?? 'unknown',
        content: (item.content ?? '').slice(0, 1600),
      }));

    if (payload.length === 0) continue;

    const batchResults = await runLLMEnterpriseExtractionBatch(payload);

    // Post-filter: for user-story items, strip any node types that are not
    // UserStory or AcceptanceCriteria, and strip any edges that reference those nodes.
    const filtered = batchResults.map((result) => {
      if (!userStoryItemIds.has(result.id)) return result;

      const allowedNodeIds = new Set<string>();
      const filteredNodes = result.nodes.filter((node) => {
        const normalizedType = (normalizeNodeTypeFromLLM(node.type) ?? '').toLowerCase();
        if (USER_STORY_DISALLOWED_NODE_TYPES.has(normalizedType)) return false;
        allowedNodeIds.add(asString(node.id as unknown) ?? '');
        return true;
      });
      const filteredEdges = result.edges.filter(
        (edge) =>
          allowedNodeIds.has(asString(edge.source as unknown) ?? '') &&
          allowedNodeIds.has(asString(edge.target as unknown) ?? ''),
      );
      return { ...result, nodes: filteredNodes, edges: filteredEdges };
    });

    allResults.push(...filtered);
  }

  return allResults;
}

type LLMUserStoryAcExtraction = {
  stories: string[];
  acceptanceCriteria: string[];
  hasAcPairs: Array<{ storyLabel: string; acLabel: string }>;
};

type LLMUserStoryRuleRelationExtraction = {
  storyToCapability: Array<{
    storyRef: string;
    capabilityRef: string;
    storyId?: string;
    capabilityId?: string;
    confidence?: number;
    evidence?: string;
    evidenceLocation?: string;
    rationale?: string;
  }>;
  acToRule: Array<{
    acRef: string;
    ruleRef: string;
    acId?: string;
    ruleId?: string;
    confidence?: number;
    evidence?: string;
    evidenceLocation?: string;
    rationale?: string;
  }>;
  noMatch: Array<{
    sourceType: 'user_story' | 'acceptance_criteria';
    sourceRef: string;
    relation: 'IMPLEMENTS' | 'BINDS_TO';
    reason: string;
    topCandidatesTried?: string[];
  }>;
};

type LLMTestCaseRelationExtraction = {
  testCases: Array<{
    testCaseLabel: string;
    testCaseId?: string;
    relations: {
      TESTS: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
      VALIDATES: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
      PROVES_PROTECTION_OF: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
      TESTS_OPERATION: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
    };
  }>;
  noMatch: Array<{
    sourceType: 'test_case';
    sourceRef: string;
    relation: 'TESTS' | 'VALIDATES' | 'PROVES_PROTECTION_OF' | 'TESTS_OPERATION';
    reason: string;
    topCandidatesTried?: string[];
  }>;
};

type LLMDefectRelationExtraction = {
  defects: Array<{
    defectRef: string;
    defectId?: string;
    relations: {
      FOUND_IN: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
      VIOLATES: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
      REVEALED_BY: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }>;
    };
  }>;
  noMatch: Array<{
    sourceType: 'defect';
    sourceRef: string;
    relation: 'FOUND_IN' | 'VIOLATES' | 'REVEALED_BY';
    reason: string;
    topCandidatesTried?: string[];
  }>;
};

type StructuredTestCaseRow = {
  title: string;
  summary?: string;
  scenario?: string;
  description?: string;
  refs: {
    tcIds: string[];
    usIds: string[];
    acIds: string[];
    brIds: string[];
    opIds: string[];
  };
};

async function extractUserStoryAndAcWithLLM(item: KnowledgeItem): Promise<LLMUserStoryAcExtraction> {
  const content = (item.content ?? '').trim();
  if (content.length < 30) {
    return { stories: [], acceptanceCriteria: [], hasAcPairs: [] };
  }

  const metadataRecord = (item.metadata ?? {}) as Record<string, unknown>;
  const metadataStoryIds = (() => {
    const keys = ['detectedUserStoryIds', 'detected_user_story_ids', 'userStoryIds', 'user_story_ids'];
    const out: string[] = [];
    for (const key of keys) {
      const value = metadataRecord[key];
      if (!Array.isArray(value)) continue;
      for (const token of value) {
        const raw = asString(token);
        if (!raw) continue;
        const normalized = raw.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
        const digits = normalized.match(/(?:US|STORY)-?(\d{1,8})/)?.[1];
        if (!digits) continue;
        const canonical = `US-${digits}`;
        if (!out.includes(canonical)) out.push(canonical);
      }
    }
    return out.slice(0, 40);
  })();

  try {
    const normalizeStoryId = (value: string | null | undefined): string | null => {
      const raw = asString(value);
      if (!raw) return null;
      const normalized = raw.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
      const digits = normalized.match(/(?:US|STORY)-?(\d{1,8})/)?.[1];
      return digits ? `US-${digits}` : null;
    };

    const toStoryLabel = (storyIdRaw: string | null | undefined, storyTextRaw: string | null | undefined): string | null => {
      const storyId = normalizeStoryId(storyIdRaw);
      const storyText = sanitizeLabelCandidate(storyTextRaw);
      const combinedRaw = storyId && storyText
        ? `${storyId} ${storyText}`
        : storyText ?? storyId;
      if (!combinedRaw) return null;
      const storyLabel = titleCase(normalizeToken(combinedRaw));
      if (!storyLabel || isGenericLabel(storyLabel)) return null;
      return storyLabel;
    };

    const normalizeAcFromUnknown = (value: unknown): string[] => {
      const parseString = (raw: string): string[] => {
        const compact = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        if (!compact) return [];
        const pieces = compact
          .split(/\n|(?=\b\d{1,3}[.)]\s+)/)
          .map((part) => part.replace(/^[-*•\d.()\s]+/, '').trim())
          .filter(Boolean);
        const source = pieces.length > 1 ? pieces : [compact];
        return source
          .map((part) => sanitizeLabelCandidate(part))
          .filter((part): part is string => Boolean(part))
          .map((part) => titleCase(normalizeToken(part)))
          .filter((part) => Boolean(part) && !isGenericLabel(part));
      };

      if (typeof value === 'string') {
        return parseString(value);
      }

      if (Array.isArray(value)) {
        const out: string[] = [];
        for (const entry of value) {
          if (typeof entry === 'string') {
            out.push(...parseString(entry));
            continue;
          }
          if (!entry || typeof entry !== 'object') continue;
          const record = entry as Record<string, unknown>;
          const candidate =
            asString(record.label)
            ?? asString(record.text)
            ?? asString(record.value)
            ?? asString(record.criterion)
            ?? asString(record.acceptanceCriterion)
            ?? asString(record.acceptance_criterion)
            ?? asString(record.ac);
          if (!candidate) continue;
          out.push(...parseString(candidate));
        }
        return Array.from(new Set(out)).slice(0, 80);
      }

      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        const nested =
          record.acceptanceCriteria
          ?? record.acceptance_criteria
          ?? record.criteria
          ?? record.list
          ?? record.items;
        if (nested !== undefined) return normalizeAcFromUnknown(nested);
      }

      return [];
    };

    const makeChunks = (text: string): string[] => {
      const MAX_CHUNK = 7000;
      const OVERLAP = 900;
      // Derive cap from actual content length so no tail content is ever dropped.
      // Math.ceil(length / step) + 1 gives the exact number of windows needed.
      const MAX_CHUNKS = Math.ceil(text.length / (MAX_CHUNK - OVERLAP)) + 1;
      if (text.length <= MAX_CHUNK) return [text];

      const chunks: string[] = [];
      let start = 0;
      while (start < text.length && chunks.length < MAX_CHUNKS) {
        const end = Math.min(text.length, start + MAX_CHUNK);
        chunks.push(text.slice(start, end));
        if (end >= text.length) break;
        start = Math.max(0, end - OVERLAP);
      }
      return chunks;
    };

    const chunkPayloads = makeChunks(content);
    const stories: string[] = [];
    const acceptanceCriteria: string[] = [];
    const hasAcPairs: Array<{ storyLabel: string; acLabel: string }> = [];

    for (let idx = 0; idx < chunkPayloads.length; idx += 1) {
      const response = await apiPost<{ content: string }>('/llm/complete', {
        model: 'gpt-5.4-mini',
        temperature: 0,
        maxTokens: 4096,
        messages: [
          {
            role: 'system',
            content:
              'Return STRICT JSON only. No markdown. No prose.\n'
              + 'Extract ALL distinct User Stories and ALL Acceptance Criteria from the provided chunk.\n'
              + 'Do not stop at the first story — extract every user story present.\n'
              + 'Schema: {"stories":[{"id":"US1","story":"string","acceptanceCriteria":["string"]}]}.\n'
              + 'Rules for the "id" field: if the document contains explicit story identifiers like "US1:", "US-1:", "US 1:", "Story 1", capture that identifier (e.g. "US-1") in the "id" field.\n'
              + 'If candidate IDs are provided in metadata.candidateStoryIds, use the matching one for each extracted story whenever possible.\n'
              + 'Do not renumber story IDs. Preserve source IDs exactly.\n'
              + 'The "story" field should be the full user story text ("As a..., I want...") or the story title if no sentence is present.\n'
              + 'Every acceptance criterion must be attached to its parent story.\n'
              + 'Do not invent content not present in input.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              id: item.id,
              title: item.title ?? '',
              chunkIndex: idx + 1,
              totalChunks: chunkPayloads.length,
              metadata: {
                candidateStoryIds: metadataStoryIds,
              },
              content: chunkPayloads[idx],
            }),
          },
        ],
      });

      console.info('[KG][US-LLM] raw-response', {
        itemId: item.id,
        chunkIndex: idx + 1,
        rawLength: response.content?.length ?? 0,
        rawPreview: (response.content ?? '').slice(0, 800),
      });

      const parsed = parseJsonObjectFromText(response.content) as {
        stories?: Array<Record<string, unknown>>;
        userStories?: Array<Record<string, unknown>>;
        user_stories?: Array<Record<string, unknown>>;
        hasAcPairs?: Array<Record<string, unknown>>;
      } | null;

      console.info('[KG][US-LLM] parsed-keys', {
        itemId: item.id,
        chunkIndex: idx + 1,
        parsedIsNull: parsed === null,
        topLevelKeys: parsed ? Object.keys(parsed) : [],
        storiesCount: Array.isArray((parsed as Record<string,unknown>)?.stories) ? ((parsed as Record<string,unknown>).stories as unknown[]).length : 'N/A',
        userStoriesCount: Array.isArray((parsed as Record<string,unknown>)?.userStories) ? ((parsed as Record<string,unknown>).userStories as unknown[]).length : 'N/A',
      });

      if (!parsed) continue;

      const parsedStories = Array.isArray(parsed.stories)
        ? parsed.stories
        : Array.isArray(parsed.userStories)
          ? parsed.userStories
          : Array.isArray(parsed.user_stories)
            ? parsed.user_stories
            : [];

      if (parsedStories.length === 0) continue;

      console.info('[KG][US-LLM] chunk parse', {
        itemId: item.id,
        chunkIndex: idx + 1,
        totalChunks: chunkPayloads.length,
        extractedStories: parsedStories.length,
        perStoryAcCounts: parsedStories.map((row) => {
          const r = row as Record<string, unknown>;
          const acRaw = r.acceptanceCriteria ?? r.acceptance_criteria ?? r.acList ?? r.ac ?? r.criteria;
          const acLen = Array.isArray(acRaw) ? acRaw.length : (typeof acRaw === 'string' ? 1 : 0);
          return { id: asString(r.id) ?? asString(r.storyId) ?? '?', acCount: acLen, acSample: Array.isArray(acRaw) ? (acRaw as unknown[]).slice(0, 2) : acRaw };
        }),
      });

      for (const row of parsedStories) {
        const rowRecord = row as Record<string, unknown>;
        const storyIdRaw = (
          asString(rowRecord.id)
          ?? asString(rowRecord.storyId)
          ?? asString(rowRecord.story_id)
          ?? asString(rowRecord.usId)
          ?? asString(rowRecord.us_id)
          ?? ''
        ).trim();
        const storyTextRaw =
          asString(rowRecord.story)
          ?? asString(rowRecord.userStory)
          ?? asString(rowRecord.user_story)
          ?? asString(rowRecord.title)
          ?? asString(rowRecord.summary)
          ?? '';
        const storyLabel = toStoryLabel(storyIdRaw, storyTextRaw);
        if (!storyLabel) continue;
        stories.push(storyLabel);

        const acListRaw =
          rowRecord.acceptanceCriteria
          ?? rowRecord.acceptance_criteria
          ?? rowRecord.acceptanceCriteriaList
          ?? rowRecord.acList
          ?? rowRecord.ac
          ?? rowRecord.criteria;
        const acList = normalizeAcFromUnknown(acListRaw);

        for (const ac of acList) {
          acceptanceCriteria.push(ac);
          hasAcPairs.push({ storyLabel, acLabel: ac });
        }
      }

      if (Array.isArray(parsed.hasAcPairs)) {
        for (const pair of parsed.hasAcPairs) {
          if (!pair || typeof pair !== 'object') continue;
          const pairRecord = pair as Record<string, unknown>;
          const pairStoryLabel = toStoryLabel(
            asString(pairRecord.storyId) ?? asString(pairRecord.story_id) ?? asString(pairRecord.id),
            asString(pairRecord.storyLabel) ?? asString(pairRecord.story) ?? asString(pairRecord.userStory),
          );
          const pairAcs = normalizeAcFromUnknown(
            pairRecord.acLabel
            ?? pairRecord.ac
            ?? pairRecord.acceptanceCriteria
            ?? pairRecord.acceptance_criteria,
          );
          if (!pairStoryLabel || pairAcs.length === 0) continue;
          stories.push(pairStoryLabel);
          for (const acLabel of pairAcs) {
            acceptanceCriteria.push(acLabel);
            hasAcPairs.push({ storyLabel: pairStoryLabel, acLabel });
          }
        }
      }
    }

    const uniqueStories = Array.from(new Set(stories)).slice(0, 40);
    const uniqueAcceptanceCriteria = Array.from(new Set(acceptanceCriteria)).slice(0, 120);
    const uniquePairs = Array.from(
      new Map(
        hasAcPairs.map((pair) => [`${normalizeCompact(pair.storyLabel)}::${normalizeCompact(pair.acLabel)}`, pair]),
      ).values(),
    ).slice(0, 200);

    const looksUnderPopulated =
      uniqueStories.length >= 1
      && (uniqueAcceptanceCriteria.length < Math.min(6, uniqueStories.length * 2)
        || uniquePairs.length < uniqueStories.length);

    console.info('[KG][US-LLM] underpopulation-check', {
      itemId: item.id,
      uniqueStoryCount: uniqueStories.length,
      uniqueAcCount: uniqueAcceptanceCriteria.length,
      uniquePairCount: uniquePairs.length,
      looksUnderPopulated,
      uniqueStories,
      uniqueAcSample: uniqueAcceptanceCriteria.slice(0, 6),
      uniquePairSample: uniquePairs.slice(0, 6),
    });

    if (looksUnderPopulated) {
      const repairResponse = await apiPost<{ content: string }>('/llm/complete', {
        model: 'gpt-5.4-mini',
        temperature: 0,
        maxTokens: 4096,
        messages: [
          {
            role: 'system',
            content:
              'Return STRICT JSON only. No markdown. No prose.\n'
              + 'You are repairing incomplete extraction of Acceptance Criteria for already-identified user stories.\n'
              + 'Output schema:\n'
              + '{"storyAcMap":[{"storyId":"US-1","storyLabel":"string","acceptanceCriteria":["string"]}]}\n'
              + 'Rules:\n'
              + '- For EACH provided story, extract ALL explicit acceptance criteria from the source content.\n'
              + '- Preserve story IDs exactly (US-1, US-2, ...).\n'
              + '- Keep each AC as a complete sentence; never split by comma-separated fields.\n'
              + '- Do not invent stories or criteria not present in source.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              itemId: item.id,
              title: item.title ?? '',
              knownStories: uniqueStories,
              sourceContent: content.slice(0, 12000),
            }),
          },
        ],
      });

      const repairParsed = parseJsonObjectFromText(repairResponse.content) as {
        storyAcMap?: Array<Record<string, unknown>>;
        stories?: Array<Record<string, unknown>>;
      } | null;

      const repairRows = Array.isArray(repairParsed?.storyAcMap)
        ? repairParsed.storyAcMap
        : Array.isArray(repairParsed?.stories)
          ? repairParsed.stories
          : [];

      for (const row of repairRows) {
        const rowRecord = row as Record<string, unknown>;
        const storyLabel = toStoryLabel(
          asString(rowRecord.storyId) ?? asString(rowRecord.id) ?? asString(rowRecord.story_id),
          asString(rowRecord.storyLabel) ?? asString(rowRecord.story) ?? asString(rowRecord.userStory),
        );
        if (!storyLabel) continue;

        stories.push(storyLabel);
        const acList = normalizeAcFromUnknown(
          rowRecord.acceptanceCriteria
          ?? rowRecord.acceptance_criteria
          ?? rowRecord.criteria
          ?? rowRecord.acList,
        );
        for (const acLabel of acList) {
          acceptanceCriteria.push(acLabel);
          hasAcPairs.push({ storyLabel, acLabel });
        }
      }

      console.info('[KG][US-LLM] repair pass', {
        itemId: item.id,
        beforeStoryCount: uniqueStories.length,
        beforeAcCount: uniqueAcceptanceCriteria.length,
        beforePairCount: uniquePairs.length,
        afterStoryCount: Array.from(new Set(stories)).length,
        afterAcCount: Array.from(new Set(acceptanceCriteria)).length,
        afterPairCount: Array.from(new Set(hasAcPairs.map((pair) => `${normalizeCompact(pair.storyLabel)}::${normalizeCompact(pair.acLabel)}`))).length,
      });
    }

    return {
      stories: Array.from(new Set(stories)).slice(0, 40),
      acceptanceCriteria: Array.from(new Set(acceptanceCriteria)).slice(0, 120),
      hasAcPairs: Array.from(
        new Map(
          hasAcPairs.map((pair) => [`${normalizeCompact(pair.storyLabel)}::${normalizeCompact(pair.acLabel)}`, pair]),
        ).values(),
      ).slice(0, 200),
    };
  } catch (error) {
    console.warn('[Knowledge Graph] User-story LLM extraction failed.', {
      itemId: item.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { stories: [], acceptanceCriteria: [], hasAcPairs: [] };
  }
}

async function extractTestCaseRelationsWithLLM(
  item: KnowledgeItem,
  context?: {
    userStories?: Array<{ id: string; label: string }>;
    acceptanceCriteria?: Array<{ id: string; label: string }>;
    businessRules?: Array<{ id: string; label: string }>;
    systemOperations?: Array<{ id: string; label: string }>;
  },
): Promise<LLMTestCaseRelationExtraction> {
  const content = (item.content ?? '').trim();
  if (content.length < 20) {
    return { testCases: [], noMatch: [] };
  }

  const normalizeMentionList = (
    values: unknown,
  ): Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }> => {
    if (!Array.isArray(values)) return [];
    const out: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }> = [];
    const seen = new Set<string>();
    for (const value of values) {
      let ref: string | null = null;
      let targetId: string | undefined;
      let confidence: number | undefined;
      let evidence: string | undefined;
      let evidenceLocation: string | undefined;
      let rationale: string | undefined;

      if (typeof value === 'string') {
        ref = asString(value);
      } else if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        ref = asString(record.ref) ?? asString(record.id) ?? asString(record.label) ?? asString(record.value);
        targetId = asString(record.targetId) ?? asString(record.candidateId) ?? undefined;
        const confidenceRaw = record.confidence;
        confidence =
          typeof confidenceRaw === 'number' && Number.isFinite(confidenceRaw)
            ? Math.max(0, Math.min(1, confidenceRaw))
            : undefined;
        evidence = asString(record.evidence) ?? undefined;
        evidenceLocation = asString(record.evidenceLocation) ?? undefined;
        rationale = asString(record.rationale) ?? undefined;
      }

      if (!ref) continue;
      const refKey = normalizeCompact(targetId ?? ref);
      if (!refKey || seen.has(refKey)) continue;
      seen.add(refKey);
      out.push({ ref, targetId, confidence, evidence, evidenceLocation, rationale });
    }
    return out.slice(0, 80);
  };

  const normalizeNoMatchList = (values: unknown): LLMTestCaseRelationExtraction['noMatch'] => {
    if (!Array.isArray(values)) return [];
    const out: LLMTestCaseRelationExtraction['noMatch'] = [];
    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      const sourceRef = asString(record.sourceRef) ?? asString(record.testCaseRef) ?? '';
      const relationRaw = asString(record.relation);
      const relation =
        relationRaw === 'TESTS'
          ? 'TESTS'
          : relationRaw === 'VALIDATES'
            ? 'VALIDATES'
            : relationRaw === 'PROVES_PROTECTION_OF'
              ? 'PROVES_PROTECTION_OF'
              : relationRaw === 'TESTS_OPERATION'
                ? 'TESTS_OPERATION'
                : null;
      const reason = asString(record.reason) ?? 'no_match';
      if (!sourceRef || !relation) continue;
      const topCandidatesTried = Array.isArray(record.topCandidatesTried)
        ? (record.topCandidatesTried as unknown[]).map((entry) => asString(entry)).filter((entry): entry is string => Boolean(entry))
        : undefined;
      out.push({
        sourceType: 'test_case',
        sourceRef,
        relation,
        reason,
        topCandidatesTried,
      });
    }
    return out.slice(0, 300);
  };

  const normalizeTcLabel = (value: unknown): string | null => {
    const raw = asString(value);
    if (!raw) return null;
    const cleaned = sanitizeLabelCandidate(raw);
    if (!cleaned) return null;
    const normalized = titleCase(normalizeToken(cleaned));
    if (!normalized || isLowQualityLabel(normalized)) return null;
    return normalized;
  };

  try {
    const result = await apiPost<{ content: string }>('/llm/complete', {
      model: 'gpt-5.4-mini',
      temperature: 0,
      maxTokens: 3200,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict relation linker for test cases. Return STRICT JSON only. No markdown, no prose.\n\n'
            + 'Output schema:\n'
            + '{"testCases":[{"testCaseLabel":"string","testCaseId":"string","relations":{"TESTS":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"VALIDATES":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"PROVES_PROTECTION_OF":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"TESTS_OPERATION":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}]}}],"noMatch":[{"sourceType":"test_case","sourceRef":"string","relation":"TESTS|VALIDATES|PROVES_PROTECTION_OF|TESTS_OPERATION","reason":"string","topCandidatesTried":["string"]}]}\n\n'
            + 'Rules:\n'
            + '- Extract every test case from the document chunk.\n'
            + '- Infer ONLY these directed relations:\n'
            + '  TestCase -> TESTS -> UserStory\n'
            + '  TestCase -> VALIDATES -> AcceptanceCriteria\n'
            + '  TestCase -> PROVES_PROTECTION_OF -> BusinessRule\n'
            + '  TestCase -> TESTS_OPERATION -> SystemOperation\n'
            + '- Use only IDs from provided candidates. Do not invent node IDs.\n'
            + '- Confidence must be in [0..1], include evidence quote and evidenceLocation (sheet/row/chunk).\n'
            + '- If relation target is unclear, emit noMatch with reason and topCandidatesTried.\n'
            + '- Do not output entities outside this schema.\n',
        },
        {
          role: 'user',
          content: [
            `Item title: ${item.title ?? ''}`,
            `Item externalId: ${item.externalId ?? ''}`,
            'Existing graph candidates (prefer these IDs/labels when linking):',
            `UserStories: ${JSON.stringify((context?.userStories ?? []).slice(0, 120))}`,
            `AcceptanceCriteria: ${JSON.stringify((context?.acceptanceCriteria ?? []).slice(0, 160))}`,
            `BusinessRules: ${JSON.stringify((context?.businessRules ?? []).slice(0, 160))}`,
            `SystemOperations: ${JSON.stringify((context?.systemOperations ?? []).slice(0, 160))}`,
            '',
            'Document content:',
            content.slice(0, 5000),
            '',
            'Return only JSON matching the schema.',
          ].join('\n'),
        },
      ],
    });

    if (process.env.NEXT_PUBLIC_KG_DEBUG_LLM_RAW === 'true') {
      console.info('[KG][TC-LLM][raw]', {
        itemId: item.id,
        title: item.title,
        contentLength: result.content?.length ?? 0,
        raw: result.content,
      });
    }

    const parsed = parseJsonObjectFromText(result.content) as {
      testCases?: Array<Record<string, unknown>>;
      noMatch?: Array<Record<string, unknown>>;
    } | null;

    if (!parsed || !Array.isArray(parsed.testCases)) {
      return { testCases: [], noMatch: [] };
    }

    const noMatch = normalizeNoMatchList(parsed.noMatch);

    const rows: LLMTestCaseRelationExtraction['testCases'] = [];
    const seenRows = new Set<string>();

    for (const rawRow of parsed.testCases) {
      const testCaseLabel = normalizeTcLabel(rawRow?.testCaseLabel);
      if (!testCaseLabel) continue;
      const rowKey = normalizeCompact(testCaseLabel);
      if (!rowKey || seenRows.has(rowKey)) continue;
      seenRows.add(rowKey);

      const relationsRaw = (rawRow?.relations && typeof rawRow.relations === 'object')
        ? (rawRow.relations as Record<string, unknown>)
        : {};

      // Backward-compatibility: accept previous payload shape if relations block is missing.
      const legacyTests = rawRow?.testsUserStoryNodeIds ?? rawRow?.testsUserStories;
      const legacyValidates = rawRow?.validatesAcceptanceCriteriaNodeIds ?? rawRow?.validatesAcceptanceCriteria;
      const legacyProves = rawRow?.provesProtectionOfBusinessRuleNodeIds ?? rawRow?.provesProtectionOfBusinessRules;
      const legacyOperations = rawRow?.testsSystemOperationNodeIds ?? rawRow?.testsSystemOperations;

      rows.push({
        testCaseLabel,
        testCaseId: asString(rawRow?.testCaseId) ?? undefined,
        relations: {
          TESTS: normalizeMentionList(relationsRaw.TESTS ?? legacyTests),
          VALIDATES: normalizeMentionList(relationsRaw.VALIDATES ?? legacyValidates),
          PROVES_PROTECTION_OF: normalizeMentionList(relationsRaw.PROVES_PROTECTION_OF ?? legacyProves),
          TESTS_OPERATION: normalizeMentionList(relationsRaw.TESTS_OPERATION ?? legacyOperations),
        },
      });
    }

    if (process.env.NEXT_PUBLIC_KG_DEBUG_LLM_RAW === 'true') {
      console.info('[KG][TC-LLM][parsed]', {
        itemId: item.id,
        testCaseCount: rows.length,
        sample: rows.slice(0, 3),
      });
    }

    return { testCases: rows, noMatch };
  } catch (error) {
    console.warn('[Knowledge Graph] Test-case LLM extraction failed.', {
      itemId: item.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { testCases: [], noMatch: [] };
  }
}

async function extractUserStoryRuleRelationsWithLLM(
  item: KnowledgeItem,
  context?: {
    userStories?: Array<{ id: string; label: string }>;
    acceptanceCriteria?: Array<{ id: string; label: string }>;
    businessCapabilities?: Array<{ id: string; label: string }>;
    businessRules?: Array<{ id: string; label: string }>;
  },
): Promise<LLMUserStoryRuleRelationExtraction> {
  const content = (item.content ?? '').trim();
  if (content.length < 20) {
    return { storyToCapability: [], acToRule: [], noMatch: [] };
  }

  const storyCapabilityConfidenceThreshold = 0.55;

  const compactKeywords = (label: string): string[] => {
    const stopWords = new Set([
      'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'onto', 'over', 'under',
      'user', 'users', 'business', 'capability', 'capabilities', 'story', 'stories', 'rule', 'rules',
      'system', 'module', 'feature', 'process', 'workflow', 'management',
    ]);
    return Array.from(
      new Set(
        normalizeToken(label)
          .toLowerCase()
          .split(/\s+/)
          .map((token) => token.trim())
          .filter((token) => token.length >= 3 && !stopWords.has(token)),
      ),
    ).slice(0, 6);
  };

  const toCompactCandidateList = (
    values: Array<{ id: string; label: string }>,
    prefix: string,
    max: number,
  ): string => {
    if (!values.length) return 'NONE';
    return values
      .slice(0, max)
      .map((entry, index) => {
        const keywords = compactKeywords(entry.label);
        const keywordPart = keywords.length > 0 ? keywords.join(', ') : 'none';
        return `${index + 1}. ${prefix}${index + 1} | id=${entry.id} | label=${entry.label} | keywords=${keywordPart}`;
      })
      .join('\n');
  };

  const normalizeLinkList = (
    values: unknown,
    mode: 'story_capability' | 'ac_rule',
  ): Array<{
    storyRef?: string;
    acRef?: string;
    capabilityRef?: string;
    ruleRef?: string;
    storyId?: string;
    capabilityId?: string;
    acId?: string;
    ruleId?: string;
    confidence?: number;
    evidence?: string;
    evidenceLocation?: string;
    rationale?: string;
  }> => {
    if (!Array.isArray(values)) return [];
    const out: Array<{
      storyRef?: string;
      acRef?: string;
      capabilityRef?: string;
      ruleRef?: string;
      storyId?: string;
      capabilityId?: string;
      acId?: string;
      ruleId?: string;
      confidence?: number;
      evidence?: string;
      evidenceLocation?: string;
      rationale?: string;
    }> = [];
    const seen = new Set<string>();

    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      const storyRefRaw = mode === 'story_capability'
        ? asString(record.storyRef) ?? asString(record.story) ?? asString(record.userStory)
        : undefined;
      const acRefRaw = mode === 'ac_rule'
        ? asString(record.acRef) ?? asString(record.acceptanceCriteria) ?? asString(record.acceptanceCriterion)
        : undefined;
      const storyRef = storyRefRaw ?? undefined;
      const acRef = acRefRaw ?? undefined;
      const capabilityRef = (asString(record.capabilityRef) ?? asString(record.businessCapability) ?? asString(record.capability)) ?? undefined;
      const ruleRef = (asString(record.ruleRef) ?? asString(record.businessRule) ?? asString(record.rule)) ?? undefined;
      const storyId = asString(record.storyId) ?? undefined;
      const capabilityId = asString(record.capabilityId) ?? undefined;
      const acId = asString(record.acId) ?? undefined;
      const ruleId = asString(record.ruleId) ?? undefined;

      if (
        (mode === 'story_capability' && ((!storyRef && !storyId) || (!capabilityRef && !capabilityId)))
        || (mode === 'ac_rule' && ((!acRef && !acId) || (!ruleRef && !ruleId)))
      ) continue;

      const confidenceRaw = record.confidence;
      const confidence =
        typeof confidenceRaw === 'number' && Number.isFinite(confidenceRaw)
          ? Math.max(0, Math.min(1, confidenceRaw))
          : undefined;
      const evidence = asString(record.evidence) ?? undefined;
      const evidenceLocation = asString(record.evidenceLocation) ?? undefined;
      const rationale = asString(record.rationale) ?? undefined;

      const key = mode === 'story_capability'
        ? `${normalizeCompact(storyId ?? storyRef)}|${normalizeCompact(capabilityId ?? capabilityRef)}`
        : `${normalizeCompact(acId ?? acRef)}|${normalizeCompact(ruleId ?? ruleRef)}`;
      if (!key || seen.has(key)) continue;
      seen.add(key);

      out.push(mode === 'story_capability'
        ? {
          storyRef,
          capabilityRef,
          storyId,
          capabilityId,
          confidence,
          evidence,
          evidenceLocation,
          rationale,
        }
        : {
          acRef,
          ruleRef,
          acId,
          ruleId,
          confidence,
          evidence,
          evidenceLocation,
          rationale,
        });
    }

    return out.slice(0, 120);
  };

  const normalizeNoMatchList = (values: unknown): LLMUserStoryRuleRelationExtraction['noMatch'] => {
    if (!Array.isArray(values)) return [];
    const out: LLMUserStoryRuleRelationExtraction['noMatch'] = [];
    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      const sourceTypeRaw = asString(record.sourceType);
      const sourceType = sourceTypeRaw === 'acceptance_criteria' ? 'acceptance_criteria' : sourceTypeRaw === 'user_story' ? 'user_story' : null;
      const relationRaw = asString(record.relation);
      const relation = relationRaw === 'BINDS_TO' ? 'BINDS_TO' : relationRaw === 'IMPLEMENTS' ? 'IMPLEMENTS' : null;
      const sourceRef = asString(record.sourceRef) ?? asString(record.sourceId) ?? '';
      const reason = asString(record.reason) ?? 'no_match';
      if (!sourceType || !relation || !sourceRef) continue;
      const topCandidatesTried = Array.isArray(record.topCandidatesTried)
        ? (record.topCandidatesTried as unknown[]).map((entry) => asString(entry)).filter((entry): entry is string => Boolean(entry))
        : undefined;
      out.push({ sourceType, sourceRef, relation, reason, topCandidatesTried });
    }
    return out.slice(0, 200);
  };

  try {
    const userStories = (context?.userStories ?? []).slice(0, 80);
    const acceptanceCriteria = (context?.acceptanceCriteria ?? []).slice(0, 120);
    const businessCapabilities = (context?.businessCapabilities ?? []).slice(0, 120);
    const businessRules = (context?.businessRules ?? []).slice(0, 120);

    const storyCandidateList = toCompactCandidateList(userStories, 'US', 80);
    const capabilityCandidateList = toCompactCandidateList(businessCapabilities, 'BC', 120);
    const acCandidateList = toCompactCandidateList(acceptanceCriteria, 'AC', 120);
    const ruleCandidateList = toCompactCandidateList(businessRules, 'BR', 120);

    let storyToCapability: LLMUserStoryRuleRelationExtraction['storyToCapability'] = [];
    let acToRule: LLMUserStoryRuleRelationExtraction['acToRule'] = [];
    const noMatch: LLMUserStoryRuleRelationExtraction['noMatch'] = [];

    try {
      const storyCapabilityResult = await apiPost<{ content: string }>('/llm/complete', {
        model: 'gpt-5.4-mini',
        temperature: 0,
        maxTokens: 2200,
        messages: [
          {
            role: 'system',
            content:
              'You map UserStory to BusinessCapability relations for a knowledge graph. Return STRICT JSON only. No markdown, no prose.\n\n'
              + 'Output schema (ALL FIELDS REQUIRED for each row):\n'
              + '{"storyToCapability":[{"storyId":"string","storyRef":"string","capabilityId":"string","capabilityRef":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"noMatch":[{"sourceType":"user_story","sourceRef":"string","relation":"IMPLEMENTS","reason":"string","topCandidatesTried":["string"]}]}\n\n'
              + 'Policy:\n'
              + `- Pick BEST candidate when confidence >= ${storyCapabilityConfidenceThreshold}.\n`
              + `- If best confidence < ${storyCapabilityConfidenceThreshold}, emit noMatch.\n`
              + '- Use only candidate IDs listed in input. Do not invent IDs.\n'
              + '- Every story must be accounted for via storyToCapability or noMatch.\n'
              + '- Story intent and capability can be paraphrases/semantic variants; do not require exact wording.\n'
              + '- Evidence must quote exact text from document.\n\n'
              + 'Few-shot examples:\n'
              + 'Example 1:\n'
              + 'Story: "US-1 - Create Policy"\n'
              + 'Capability candidates include: "BusinessCapability: Policy Creation & Validation"\n'
              + 'Expected: storyId="UserStory:us-1", capabilityId="BusinessCapability:policy-creation-validation", confidence >= 0.55\n\n'
              + 'Example 2:\n'
              + 'Story: "US-2 - Update Nominee Details"\n'
              + 'Capability candidates include: "BusinessCapability: Policy Servicing"\n'
              + 'Expected: map to Policy Servicing (functional requirement/feature alignment, not exact phrase match).\n\n'
              + 'Example 3:\n'
              + 'Story: "US-3 - Calculate Premium Before Submit"\n'
              + 'Capability candidates include: "BusinessCapability: Premium Computation"\n'
              + 'Expected: semantic mapping to Premium Computation.\n',
          },
          {
            role: 'user',
            content: [
              `Item title: ${item.title ?? ''}`,
              `Item externalId: ${item.externalId ?? ''}`,
              '',
              'UserStory candidates (compact list):',
              storyCandidateList,
              '',
              'BusinessCapability candidates (compact list):',
              capabilityCandidateList,
              '',
              'Document content:',
              content.slice(0, 5000),
              '',
              'Return STRICT JSON with schema fields present in every row.',
            ].join('\n'),
          },
        ],
      });

      const parsedStory = parseJsonObjectFromText(storyCapabilityResult.content) as Record<string, unknown> | null;
      if (parsedStory) {
        const storyLinksRaw = normalizeLinkList(parsedStory.storyToCapability, 'story_capability');
        storyToCapability = storyLinksRaw
          .map((link) => ({
            storyRef: asString(link.storyRef) ?? asString(link.storyId) ?? '',
            capabilityRef: asString(link.capabilityRef) ?? asString(link.capabilityId) ?? '',
            storyId: asString(link.storyId) ?? undefined,
            capabilityId: asString(link.capabilityId) ?? undefined,
            confidence: link.confidence,
            evidence: link.evidence,
            evidenceLocation: link.evidenceLocation,
            rationale: link.rationale,
          }))
          .filter((link) =>
            Boolean(link.storyRef)
            && Boolean(link.capabilityRef)
            && typeof link.confidence === 'number'
            && link.confidence >= storyCapabilityConfidenceThreshold
            && Boolean(link.evidence),
          );
        noMatch.push(...normalizeNoMatchList(parsedStory.noMatch));
      }
    } catch (error) {
      console.warn('[Knowledge Graph] Story-capability LLM extraction failed.', {
        itemId: item.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    try {
      const acRuleResult = await apiPost<{ content: string }>('/llm/complete', {
        model: 'gpt-5.4-mini',
        temperature: 0,
        maxTokens: 2200,
        messages: [
          {
            role: 'system',
            content:
              'You map AcceptanceCriteria to BusinessRule relations for a knowledge graph. Return STRICT JSON only. No markdown, no prose.\n\n'
              + 'Output schema:\n'
              + '{"acToRule":[{"acId":"string","acRef":"string","ruleId":"string","ruleRef":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"noMatch":[{"sourceType":"acceptance_criteria","sourceRef":"string","relation":"BINDS_TO","reason":"string","topCandidatesTried":["string"]}]}\n\n'
              + '- Use only candidate IDs from input.\n'
              + '- If uncertain, emit noMatch.\n'
              + '- Include evidence and confidence for each mapped row.\n',
          },
          {
            role: 'user',
            content: [
              `Item title: ${item.title ?? ''}`,
              `Item externalId: ${item.externalId ?? ''}`,
              '',
              'AcceptanceCriteria candidates (compact list):',
              acCandidateList,
              '',
              'BusinessRule candidates (compact list):',
              ruleCandidateList,
              '',
              'Document content:',
              content.slice(0, 5000),
              '',
              'Return STRICT JSON with schema fields.',
            ].join('\n'),
          },
        ],
      });

      const parsedAcRule = parseJsonObjectFromText(acRuleResult.content) as Record<string, unknown> | null;
      if (parsedAcRule) {
        const acLinksRaw = normalizeLinkList(parsedAcRule.acToRule, 'ac_rule');
        acToRule = acLinksRaw
          .map((link) => ({
            acRef: asString(link.acRef) ?? asString(link.acId) ?? '',
            ruleRef: asString(link.ruleRef) ?? asString(link.ruleId) ?? '',
            acId: asString(link.acId) ?? undefined,
            ruleId: asString(link.ruleId) ?? undefined,
            confidence: link.confidence,
            evidence: link.evidence,
            evidenceLocation: link.evidenceLocation,
            rationale: link.rationale,
          }))
          .filter((link) => Boolean(link.acRef) && Boolean(link.ruleRef));
        noMatch.push(...normalizeNoMatchList(parsedAcRule.noMatch));
      }
    } catch (error) {
      console.warn('[Knowledge Graph] AC-rule LLM extraction failed.', {
        itemId: item.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return {
      storyToCapability,
      acToRule,
      noMatch: noMatch.slice(0, 200),
    };
  } catch (error) {
    console.warn('[Knowledge Graph] User-story rule relation LLM extraction failed.', {
      itemId: item.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { storyToCapability: [], acToRule: [], noMatch: [] };
  }
}

async function appendIntraTypeRelationsWithLLM(
  graph: KnowledgeGraph,
  items: KnowledgeItem[],
): Promise<void> {
  // Collect all capabilities, rules, and their labels for LLM context
  const capabilities = graph.nodes.filter((node) => node.type === 'business_capability');
  const rules = graph.nodes.filter((node) => node.type === 'business_rule');

  if (capabilities.length === 0 && rules.length === 0) {
    return; // Nothing to link
  }

  // Prefer BRD / enterprise-spec sources (where capabilities/rules are typically extracted from)
  // and only then fall back to generic items with sufficient content.
  const enterpriseItems = items.filter((item) => inferExtractionClass(item) === 'enterprise_spec');
  const genericItems = items.filter((item) => inferExtractionClass(item) !== 'enterprise_spec');

  // Find documents with sufficient content
  const documentContent = [...enterpriseItems, ...genericItems]
    .map((item) => ({
      title: item.title ?? '',
      content: (item.content ?? '').slice(0, 3000),
    }))
    .filter((doc) => doc.content.length > 50)
    .slice(0, 8); // Prefer enterprise/BRD sources, then bounded fallback

  if (documentContent.length === 0) {
    return; // No content to analyze
  }

  try {
    // Extract capability intra-type relations if we have capabilities
    if (capabilities.length >= 2) {
      const capabilityLabels = capabilities.slice(0, 80).map((node) => ({
        id: node.id,
        label: node.label,
      }));

      const capabilityResponse = await apiPost<{ content: string }>('/llm/complete', {
        temperature: 0,
        maxTokens: 2000,
        messages: [
          {
            role: 'system',
            content:
              'You extract ONLY intra-type relations between business capabilities for a knowledge graph. '
              + 'Return STRICT JSON only. No markdown, no prose.\n\n'
              + 'Output schema:\n'
              + '{"capabilityRelations":[{"sourceLabel":"string","targetLabel":"string","relationType":"ENABLES"|"DEPENDS_ON"|"CONFLICTS_WITH","confidence":0.0,"evidence":"string"}]}\n\n'
              + 'Rules:\n'
              + '- Extract ONLY these directed relations:\n'
              + '  Capability A -> ENABLES -> Capability B (A makes B possible)\n'
              + '  Capability A -> DEPENDS_ON -> Capability B (A requires B to function)\n'
              + '  Capability A -> CONFLICTS_WITH -> Capability B (A and B cannot coexist)\n'
              + '- Inference policy for implicit dependencies (allowed):\n'
              + '  - If B cannot execute meaningfully until A exists/provides prerequisite data/state, output B -> DEPENDS_ON -> A.\n'
              + '  - Typical lifecycle cues: create/register/onboard/issue/activate/submit are often prerequisites for search/view/update/amend/cancel/renew/report.\n'
              + '  - If unsure between ENABLES and DEPENDS_ON, prefer DEPENDS_ON when prerequisite wording or lifecycle order is implied.\n'
              + '- Use capability labels from the provided list.\n'
              + '- Confidence must be in [0..1].\n'
              + '- If no clear or strongly implied relations exist, return empty array.\n'
              + '- Do not invent capabilities not in the provided list.\n',
          },
          {
            role: 'user',
            content: [
              'Business capabilities in current graph:',
              JSON.stringify(capabilityLabels),
              '',
              'Document content to analyze:',
              documentContent.map((doc) => `Title: ${doc.title}\n${doc.content}`).join('\n\n---\n\n'),
              '',
              'Return only JSON matching the schema.',
            ].join('\n'),
          },
        ],
      });

      const capParsed = parseJsonObjectFromText(capabilityResponse.content) as {
        capabilityRelations?: Array<Record<string, unknown>>;
      } | null;

      if (capParsed && Array.isArray(capParsed.capabilityRelations)) {
        for (const rel of capParsed.capabilityRelations) {
          const sourceLabel = asString(rel.sourceLabel)?.trim();
          const targetLabel = asString(rel.targetLabel)?.trim();
          const relType = asString(rel.relationType)?.toUpperCase() ?? '';

          if (!sourceLabel || !targetLabel) continue;
          if (!['ENABLES', 'DEPENDS_ON', 'CONFLICTS_WITH'].includes(relType)) continue;

          // Find matching capability nodes by label
          const sourceNode = capabilities.find((node) =>
            areBusinessCapabilityLabelsEquivalent(node.label, sourceLabel),
          );
          const targetNode = capabilities.find((node) =>
            areBusinessCapabilityLabelsEquivalent(node.label, targetLabel),
          );

          if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) continue;

          const confidence = typeof rel.confidence === 'number'
            ? Math.max(0, Math.min(1, rel.confidence))
            : 0.72;
          const score = calculateRelationScore(confidence, 0.85, 1, false);
          const evidence = asString(rel.evidence) ?? 'llm-intra-type-extraction';

          pushEdgeIfMissing(graph, sourceNode.id, targetNode.id, relType, 'high', score, confidence, 1, false, [
            'llm-intra-type-relation',
            evidence,
          ]);
        }
      }
    }

    // Extract rule intra-type relations if we have rules
    if (rules.length >= 2) {
      const ruleLabels = rules.slice(0, 80).map((node) => ({
        id: node.id,
        label: node.label,
      }));

      const ruleResponse = await apiPost<{ content: string }>('/llm/complete', {
        temperature: 0,
        maxTokens: 2000,
        messages: [
          {
            role: 'system',
            content:
              'You extract ONLY intra-type relations between business rules for a knowledge graph. '
              + 'Return STRICT JSON only. No markdown, no prose.\n\n'
              + 'Output schema:\n'
              + '{"ruleRelations":[{"sourceLabel":"string","targetLabel":"string","relationType":"REFINES"|"SUPERSEDES"|"PREREQUISITE_FOR","confidence":0.0,"evidence":"string"}]}\n\n'
              + 'Rules:\n'
              + '- Extract ONLY these directed relations:\n'
              + '  Rule A -> REFINES -> Rule B (A narrows or specializes B)\n'
              + '  Rule A -> SUPERSEDES -> Rule B (A replaces or overrides B)\n'
              + '  Rule A -> PREREQUISITE_FOR -> Rule B (A must be satisfied before B)\n'
              + '- Use rule labels from the provided list.\n'
              + '- Confidence must be in [0..1].\n'
              + '- If no clear relations exist, return empty array.\n'
              + '- Do not invent rules not in the provided list.\n',
          },
          {
            role: 'user',
            content: [
              'Business rules in current graph:',
              JSON.stringify(ruleLabels),
              '',
              'Document content to analyze:',
              documentContent.map((doc) => `Title: ${doc.title}\n${doc.content}`).join('\n\n---\n\n'),
              '',
              'Return only JSON matching the schema.',
            ].join('\n'),
          },
        ],
      });

      const ruleParsed = parseJsonObjectFromText(ruleResponse.content) as {
        ruleRelations?: Array<Record<string, unknown>>;
      } | null;

      if (ruleParsed && Array.isArray(ruleParsed.ruleRelations)) {
        for (const rel of ruleParsed.ruleRelations) {
          const sourceLabel = asString(rel.sourceLabel)?.trim();
          const targetLabel = asString(rel.targetLabel)?.trim();
          const relType = asString(rel.relationType)?.toUpperCase() ?? '';

          if (!sourceLabel || !targetLabel) continue;
          if (!['REFINES', 'SUPERSEDES', 'PREREQUISITE_FOR'].includes(relType)) continue;

          // Find matching rule nodes by label
          const sourceNode = rules.find((node) =>
            areBusinessRuleLabelsEquivalent(node.label, sourceLabel),
          );
          const targetNode = rules.find((node) =>
            areBusinessRuleLabelsEquivalent(node.label, targetLabel),
          );

          if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) continue;

          const confidence = typeof rel.confidence === 'number'
            ? Math.max(0, Math.min(1, rel.confidence))
            : 0.72;
          const score = calculateRelationScore(confidence, 0.85, 1, false);
          const evidence = asString(rel.evidence) ?? 'llm-intra-type-extraction';

          pushEdgeIfMissing(graph, sourceNode.id, targetNode.id, relType, 'high', score, confidence, 1, false, [
            'llm-intra-type-relation',
            evidence,
          ]);
        }
      }
    }

    console.info('[Knowledge Graph] Intra-type relations extraction completed', {
      capabilitiesCount: capabilities.length,
      rulesCount: rules.length,
      intraTypeEdgesInGraph: graph.edges.filter((e) =>
        ['ENABLES', 'DEPENDS_ON', 'CONFLICTS_WITH', 'REFINES', 'SUPERSEDES', 'PREREQUISITE_FOR'].includes(
          e.relationship,
        ),
      ).length,
    });
  } catch (error) {
    console.warn('[Knowledge Graph] Intra-type relations LLM extraction failed.', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

async function extractDefectRelationsWithLLM(
  item: KnowledgeItem,
  context?: {
    defects?: Array<{ id: string; label: string }>;
    userStories?: Array<{ id: string; label: string }>;
    businessRules?: Array<{ id: string; label: string }>;
    testCases?: Array<{ id: string; label: string }>;
  },
): Promise<LLMDefectRelationExtraction> {
  const content = (item.content ?? '').trim();
  if (content.length < 20) {
    return { defects: [], noMatch: [] };
  }

  const normalizeMentionList = (
    values: unknown,
  ): Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }> => {
    if (!Array.isArray(values)) return [];
    const out: Array<{ ref: string; targetId?: string; confidence?: number; evidence?: string; evidenceLocation?: string; rationale?: string }> = [];
    const seen = new Set<string>();
    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      const ref = asString(record.ref) ?? asString(record.label) ?? asString(record.value) ?? asString(record.targetId);
      const targetId = asString(record.targetId) ?? undefined;
      if (!ref) continue;
      const key = normalizeCompact(targetId ?? ref);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const confidenceRaw = record.confidence;
      const confidence =
        typeof confidenceRaw === 'number' && Number.isFinite(confidenceRaw)
          ? Math.max(0, Math.min(1, confidenceRaw))
          : undefined;
      out.push({
        ref,
        targetId,
        confidence,
        evidence: asString(record.evidence) ?? undefined,
        evidenceLocation: asString(record.evidenceLocation) ?? undefined,
        rationale: asString(record.rationale) ?? undefined,
      });
    }
    return out.slice(0, 120);
  };

  const normalizeNoMatch = (values: unknown): LLMDefectRelationExtraction['noMatch'] => {
    if (!Array.isArray(values)) return [];
    const out: LLMDefectRelationExtraction['noMatch'] = [];
    for (const value of values) {
      if (!value || typeof value !== 'object') continue;
      const record = value as Record<string, unknown>;
      const sourceRef = asString(record.sourceRef) ?? asString(record.defectRef) ?? '';
      const relationRaw = asString(record.relation);
      const relation =
        relationRaw === 'FOUND_IN'
          ? 'FOUND_IN'
          : relationRaw === 'VIOLATES'
            ? 'VIOLATES'
            : relationRaw === 'REVEALED_BY'
              ? 'REVEALED_BY'
              : null;
      if (!sourceRef || !relation) continue;
      const topCandidatesTried = Array.isArray(record.topCandidatesTried)
        ? (record.topCandidatesTried as unknown[]).map((entry) => asString(entry)).filter((entry): entry is string => Boolean(entry))
        : undefined;
      out.push({
        sourceType: 'defect',
        sourceRef,
        relation,
        reason: asString(record.reason) ?? 'no_match',
        topCandidatesTried,
      });
    }
    return out.slice(0, 300);
  };

  try {
    const result = await apiPost<{ content: string }>('/llm/complete', {
      model: 'gpt-5.4-mini',
      temperature: 0,
      maxTokens: 3200,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict relation linker for defects. Return STRICT JSON only. No markdown, no prose.\n\n'
            + 'Output schema:\n'
            + '{"defects":[{"defectRef":"string","defectId":"string","relations":{"FOUND_IN":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"VIOLATES":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}],"REVEALED_BY":[{"targetId":"string","ref":"string","confidence":0.0,"evidence":"string","evidenceLocation":"string","rationale":"string"}]}}],"noMatch":[{"sourceType":"defect","sourceRef":"string","relation":"FOUND_IN|VIOLATES|REVEALED_BY","reason":"string","topCandidatesTried":["string"]}]}\n\n'
            + 'Rules:\n'
            + '- Extract defect links only for: Defect->FOUND_IN->UserStory, Defect->VIOLATES->BusinessRule, Defect->REVEALED_BY->TestCase.\n'
            + '- Use only IDs from provided candidate lists. Do not invent node IDs.\n'
            + '- Include confidence [0..1], evidence quote, and evidenceLocation (sheet/row/chunk).\n'
            + '- If uncertain, emit noMatch with reason and topCandidatesTried.\n'
            + '- Do not output entities outside this schema.\n',
        },
        {
          role: 'user',
          content: [
            `Item title: ${item.title ?? ''}`,
            `Item externalId: ${item.externalId ?? ''}`,
            'Existing graph candidates (use ONLY these IDs):',
            `Defects: ${JSON.stringify((context?.defects ?? []).slice(0, 160))}`,
            `UserStories: ${JSON.stringify((context?.userStories ?? []).slice(0, 160))}`,
            `BusinessRules: ${JSON.stringify((context?.businessRules ?? []).slice(0, 200))}`,
            `TestCases: ${JSON.stringify((context?.testCases ?? []).slice(0, 200))}`,
            '',
            'Document content:',
            content.slice(0, 6000),
            '',
            'Return only JSON matching the schema.',
          ].join('\n'),
        },
      ],
    });

    const parsed = parseJsonObjectFromText(result.content) as {
      defects?: Array<Record<string, unknown>>;
      noMatch?: Array<Record<string, unknown>>;
    } | null;

    if (!parsed || !Array.isArray(parsed.defects)) {
      return { defects: [], noMatch: [] };
    }

    const defects: LLMDefectRelationExtraction['defects'] = [];
    for (const row of parsed.defects) {
      const defectRef = asString(row.defectRef) ?? asString(row.defectId) ?? '';
      if (!defectRef) continue;
      const relationsRaw = (row.relations && typeof row.relations === 'object')
        ? (row.relations as Record<string, unknown>)
        : {};

      defects.push({
        defectRef,
        defectId: asString(row.defectId) ?? undefined,
        relations: {
          FOUND_IN: normalizeMentionList(relationsRaw.FOUND_IN),
          VIOLATES: normalizeMentionList(relationsRaw.VIOLATES),
          REVEALED_BY: normalizeMentionList(relationsRaw.REVEALED_BY),
        },
      });
    }

    return {
      defects,
      noMatch: normalizeNoMatch(parsed.noMatch),
    };
  } catch (error) {
    console.warn('[Knowledge Graph] Defect relation LLM extraction failed.', {
      itemId: item.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { defects: [], noMatch: [] };
  }
}

function mergeUserStoryChunkItems(items: KnowledgeItem[]): KnowledgeItem[] {
  const merged: KnowledgeItem[] = [];
  const grouped = new Map<string, { seed: KnowledgeItem; contentParts: string[]; count: number }>();
  const passthrough: KnowledgeItem[] = [];

  const isChunkedTitle = (title: string | null | undefined): boolean => {
    const value = title ?? '';
    return /\[\s*\d+\s*\/\s*\d+\s*\]\s*$/i.test(value);
  };

  const looksLikeUserStoryDoc = (item: KnowledgeItem): boolean => {
    const cls = inferExtractionClass(item);
    if (cls === 'user_story') return true;
    const title = normalizeToken(item.title ?? '');
    const external = normalizeToken(item.externalId ?? '');
    const meta = normalizeToken(JSON.stringify(item.metadata ?? {}));
    const blob = `${title} ${external} ${meta}`;
    return /\buser\s*story\b|\bus[-_\s]?\d+\b|\bstory[-_\s]?\d+\b/i.test(blob);
  };

  const parseChunkOrder = (item: KnowledgeItem): number => {
    const metadata = (item.metadata ?? {}) as Record<string, unknown>;
    const metadataValue = metadata.chunkIndex ?? metadata.chunk_index;
    if (typeof metadataValue === 'number' && Number.isFinite(metadataValue)) return metadataValue;
    if (typeof metadataValue === 'string') {
      const parsed = Number.parseInt(metadataValue, 10);
      if (Number.isFinite(parsed)) return parsed;
    }
    const titleMatch = (item.title ?? '').match(/\[(\d+)\s*\/\s*(\d+)\]\s*$/);
    if (titleMatch) {
      const parsed = Number.parseInt(titleMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed - 1;
    }
    return Number.MAX_SAFE_INTEGER;
  };

  const orderedItems = [...items].sort((a, b) => parseChunkOrder(a) - parseChunkOrder(b));

  for (const item of orderedItems) {
    const shouldMerge = looksLikeUserStoryDoc(item) || isChunkedTitle(item.title);
    if (!shouldMerge) {
      passthrough.push(item);
      continue;
    }

    const stem = getDocumentStem(item);
    const groupKey = normalizeCompact(stem ?? item.externalId ?? item.title ?? item.id);
    if (!groupKey) {
      passthrough.push(item);
      continue;
    }

    const current = grouped.get(groupKey);
    if (!current) {
      grouped.set(groupKey, {
        seed: item,
        contentParts: [(item.content ?? '').trim()].filter(Boolean),
        count: 1,
      });
      continue;
    }

    const part = (item.content ?? '').trim();
    if (part) current.contentParts.push(part);
    current.count += 1;
  }

  for (const group of grouped.values()) {
    if (group.count <= 1) {
      merged.push(group.seed);
      continue;
    }

    const dedupedParts: string[] = [];
    const seen = new Set<string>();
    for (const part of group.contentParts) {
      const key = normalizeCompact(part);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      dedupedParts.push(part);
    }

    const mergedContent = dedupedParts.join('\n\n');
    const mergedTitle = simplifyDocName(group.seed.title) ?? group.seed.title;
    const mergedMetadata = {
      ...(group.seed.metadata ?? {}),
      mergedChunkCount: group.count,
    };

    merged.push({
      ...group.seed,
      title: mergedTitle,
      content: mergedContent,
      metadata: mergedMetadata,
    });
  }

  return [...passthrough, ...merged];
}

async function normalizeAmbiguousLabelsWithLLM(
  projectId: string,
  items: KnowledgeItem[],
): Promise<Map<string, LabelNormalization>> {
  const fingerprint = buildLLMNormalizationFingerprint(items);
  const cacheKey = `${projectId}::${fingerprint}`;
  const cached = llmNormalizationCache.get(cacheKey);
  if (cached) return cached;

  const MAX_LLM_ITEMS = 80;
  const BATCH_SIZE = 8;
  const INCLUDE_ALL_FOR_POC = process.env.NEXT_PUBLIC_KG_LLM_FORCE === 'true';
  const ambiguousItems = items
    .map((item) => {
      const moduleCandidate = inferModuleName(item);
      const componentCandidates = inferComponentNames(item);
      const needsModule = isAmbiguousModuleLabel(moduleCandidate);
      const needsComponent = componentCandidates.some((value) => isAmbiguousComponentLabel(value));
      const hasUsefulContent = (item.content ?? '').trim().length >= 40;
      return {
        item,
        moduleCandidate,
        componentCandidates,
        needsModule,
        needsComponent,
        hasUsefulContent,
      };
    })
    .filter((row) => {
      if (!row.hasUsefulContent) return false;
      if (INCLUDE_ALL_FOR_POC) return true;
      return row.needsModule || row.needsComponent;
    })
    .slice(0, MAX_LLM_ITEMS);

  if (ambiguousItems.length === 0) return new Map();

  const normalized = new Map<string, LabelNormalization>();

  for (let index = 0; index < ambiguousItems.length; index += BATCH_SIZE) {
    const batch = ambiguousItems.slice(index, index + BATCH_SIZE);
    const payload = batch.map((row) => ({
      id: row.item.id,
      title: row.item.title,
      contentType: row.item.contentType,
      documentTypeHint: inferDocumentTypeHint(row.item),
      moduleCandidate: row.moduleCandidate,
      componentCandidates: row.componentCandidates,
      contentHead: (row.item.content ?? '').slice(0, 1200),
    }));

    const entries = await runLLMNormalizationBatch(payload);
    for (const entry of entries) {
      normalized.set(entry.id, {
        module: entry.module,
        components: entry.components,
      });
    }
  }

  llmNormalizationCache.set(cacheKey, normalized);
  return normalized;
}

function buildGraphFingerprint(items: KnowledgeItem[], links: TraceLink[]): string {
  const stableItems = items
    .slice()
    .sort((left, right) => {
      const idCmp = String(left.id ?? '').localeCompare(String(right.id ?? ''));
      if (idCmp !== 0) return idCmp;
      return String(left.title ?? '').localeCompare(String(right.title ?? ''));
    });
  const itemFingerprint = stableItems
    .map((item) => [
      item.id,
      item.title,
      item.contentType,
      item.externalId,
      item.externalUrl,
      (item.content ?? '').slice(0, 180),
      JSON.stringify(item.metadata ?? {}),
    ].join('|'))
    .join('||');

  const stableLinks = links
    .slice()
    .sort((left, right) => {
      const sourceCmp = String(left.sourceId ?? '').localeCompare(String(right.sourceId ?? ''));
      if (sourceCmp !== 0) return sourceCmp;
      const targetCmp = String(left.targetId ?? '').localeCompare(String(right.targetId ?? ''));
      if (targetCmp !== 0) return targetCmp;
      const relCmp = String(left.relationship ?? '').localeCompare(String(right.relationship ?? ''));
      if (relCmp !== 0) return relCmp;
      return String(left.confidence ?? '').localeCompare(String(right.confidence ?? ''));
    });
  const linkFingerprint = stableLinks
    .map((link) => [
      link.sourceId,
      link.targetId,
      link.relationship,
      link.confidence,
    ].join('|'))
    .join('||');

  return `${itemFingerprint}::${linkFingerprint}`;
}

export function invalidateKnowledgeGraphCaches(projectId?: string): void {
  if (!projectId) {
    llmNormalizationCache.clear();
    llmExtractionCache.clear();
    llmCapabilityDedupCache.clear();
    graphBuildCache.clear();
    buildInProgress.clear();
    persistedSnapshotFingerprints.clear();
    relationAliasCache.clear();
    return;
  }

  for (const key of Array.from(llmNormalizationCache.keys())) {
    if (key.startsWith(`${projectId}::`)) llmNormalizationCache.delete(key);
  }
  for (const key of Array.from(llmExtractionCache.keys())) {
    if (key.startsWith(`${projectId}::`)) llmExtractionCache.delete(key);
  }
  for (const key of Array.from(llmCapabilityDedupCache.keys())) {
    if (key.startsWith(`${projectId}::`)) llmCapabilityDedupCache.delete(key);
  }
  for (const key of Array.from(graphBuildCache.keys())) {
    if (key.startsWith(`${projectId}::`)) graphBuildCache.delete(key);
  }
  for (const key of Array.from(buildInProgress.keys())) {
    if (key.startsWith(`${projectId}::`)) buildInProgress.delete(key);
  }
  for (const key of Array.from(persistedSnapshotFingerprints.values())) {
    if (key.startsWith(`${projectId}::`)) persistedSnapshotFingerprints.delete(key);
  }
  relationAliasCache.delete(projectId);
}

/**
 * Soft refresh — only clears the assembled graph cache, NOT the LLM extraction results.
 * Use this for the UI refresh button so the graph stays stable when documents haven't changed.
 * Use invalidateKnowledgeGraphCaches() only when new documents are ingested.
 */
export function invalidateGraphBuildOnly(projectId?: string): void {
  if (!projectId) {
    llmCapabilityDedupCache.clear();
    graphBuildCache.clear();
    buildInProgress.clear();
    persistedSnapshotFingerprints.clear();
    relationAliasCache.clear();
    return;
  }
  for (const key of Array.from(graphBuildCache.keys())) {
    if (key.startsWith(`${projectId}::`)) graphBuildCache.delete(key);
  }
  for (const key of Array.from(buildInProgress.keys())) {
    if (key.startsWith(`${projectId}::`)) buildInProgress.delete(key);
  }
  for (const key of Array.from(llmCapabilityDedupCache.keys())) {
    if (key.startsWith(`${projectId}::`)) llmCapabilityDedupCache.delete(key);
  }
  for (const key of Array.from(persistedSnapshotFingerprints.values())) {
    if (key.startsWith(`${projectId}::`)) persistedSnapshotFingerprints.delete(key);
  }
  relationAliasCache.delete(projectId);
}

function pushNodeIfMissing(graph: KnowledgeGraph, node: KnowledgeGraph['nodes'][number]): void {
  const existingNode = graph.nodes.find((existing) => existing.id === node.id);
  if (existingNode) {
    const existingMetadata =
      existingNode.metadata && typeof existingNode.metadata === 'object'
        ? (existingNode.metadata as Record<string, unknown>)
        : {};
    const incomingMetadata =
      node.metadata && typeof node.metadata === 'object'
        ? (node.metadata as Record<string, unknown>)
        : null;

    if (incomingMetadata) {
      const mergedMetadata: Record<string, unknown> = {
        ...existingMetadata,
        ...incomingMetadata,
      };
      const existingHidden =
        existingMetadata.hidden && typeof existingMetadata.hidden === 'object'
          ? (existingMetadata.hidden as Record<string, unknown>)
          : {};
      const incomingHidden =
        incomingMetadata.hidden && typeof incomingMetadata.hidden === 'object'
          ? (incomingMetadata.hidden as Record<string, unknown>)
          : {};
      if (Object.keys(existingHidden).length > 0 || Object.keys(incomingHidden).length > 0) {
        mergedMetadata.hidden = {
          ...existingHidden,
          ...incomingHidden,
        };
      }
      existingNode.metadata = mergedMetadata;
    }
    return;
  }

  if (node.type === 'business_capability') {
    const hasEquivalentCapability = graph.nodes.some((existing) => {
      if (existing.type !== 'business_capability') return false;
      return areBusinessCapabilityLabelsEquivalent(existing.label, node.label);
    });
    if (hasEquivalentCapability) return;
  }

  if (node.type === 'business_rule') {
    const hasEquivalentRule = graph.nodes.some((existing) => {
      if (existing.type !== 'business_rule') return false;
      return areBusinessRuleLabelsEquivalent(existing.label, node.label);
    });
    if (hasEquivalentRule) return;
  }

  graph.nodes.push(node);
}

function buildHiddenNodeMetadata(
  item: KnowledgeItem,
  nodeType: 'test_case' | 'bug',
  overrides?: {
    testCaseId?: string;
    title?: string;
    summary?: string;
    scenario?: string;
    description?: string;
  },
): Record<string, unknown> {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;

  const title =
    overrides?.title
    ?? asString(metadata.title as unknown)
    ?? asString(metadata.test_case_title as unknown)
    ?? asString(metadata.defect_title as unknown)
    ?? item.title
    ?? undefined;

  const summary =
    overrides?.summary
    ?? asString(metadata.summary as unknown)
    ?? asString(metadata.scenario_summary as unknown)
    ?? asString(metadata.short_description as unknown)
    ?? title
    ?? undefined;

  const scenario =
    overrides?.scenario
    ?? asString(metadata.scenario as unknown)
    ?? asString(metadata.scenario_type as unknown)
    ?? asString(metadata.test_scenario as unknown)
    ?? undefined;

  const description =
    overrides?.description
    ?? asString(metadata.description as unknown)
    ?? asString(metadata.details as unknown)
    ?? (item.content ? item.content.slice(0, 1200) : undefined);

  const hidden: Record<string, string> = {};
  if (title) hidden.title = title;
  if (summary) hidden.summary = summary;
  if (scenario) hidden.scenario = scenario;
  if (description) hidden.description = description;

  const testCaseId =
    nodeType === 'test_case'
      ? overrides?.testCaseId
        ?? asString(metadata.testCaseId as unknown)
        ?? asString(metadata.test_case_id as unknown)
        ?? undefined
      : undefined;

  return {
    sourceItemId: item.id,
    sourceContentType: item.contentType,
    nodeType,
    ...(testCaseId ? { testCaseId } : {}),
    hidden,
  };
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeTestCaseIdForDisplay(value: string | null | undefined): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  const canonicalId = Array.from(extractCanonicalEntityIds(raw, 'test_case'))[0] ?? null;
  return canonicalId ?? collapseWhitespace(raw).toUpperCase();
}

function resolveTestCaseNodeIdentity(input: {
  testCaseId?: string;
  label?: string;
  fallbackLabel?: string;
}): {
  nodeId: string;
  displayLabel: string;
  testCaseId?: string;
  title?: string;
} {
  const title = asString(input.label) ?? asString(input.fallbackLabel) ?? undefined;
  // Extract canonical TC-ID from the explicit testCaseId field, or from TC-ID patterns
  // embedded in the title text (e.g. "TC-001 Verify Policy" → "TC-001").
  // Never use raw title/description text as the display label — those belong in metadata.hidden.
  const canonicalFromTitle = title
    ? (Array.from(extractCanonicalEntityIds(title, 'test_case'))[0] ?? null)
    : null;
  const displayId =
    normalizeTestCaseIdForDisplay(input.testCaseId)
    ?? (canonicalFromTitle ? normalizeTestCaseIdForDisplay(canonicalFromTitle) : undefined)
    ?? undefined;
  // Graph node label shows only the TC-ID; descriptive text is preserved in metadata.hidden.
  const displayLabel = displayId ?? 'Test Case';

  return {
    nodeId: `${nodeTypeToPrefix('test_case')}:${slugify(displayId ?? title ?? 'test-case')}`,
    displayLabel,
    ...(displayId ? { testCaseId: displayId } : {}),
    ...(title ? { title } : {}),
  };
}

function getGraphNodeMetadataRecord(node: Pick<GraphNode, 'metadata'>): Record<string, unknown> {
  return node.metadata && typeof node.metadata === 'object'
    ? (node.metadata as Record<string, unknown>)
    : {};
}

function getGraphNodeHiddenMetadataRecord(node: Pick<GraphNode, 'metadata'>): Record<string, unknown> {
  const metadata = getGraphNodeMetadataRecord(node);
  return metadata.hidden && typeof metadata.hidden === 'object'
    ? (metadata.hidden as Record<string, unknown>)
    : {};
}

function getGraphNodeSearchTexts(node: GraphNode): string[] {
  const metadata = getGraphNodeMetadataRecord(node);
  const hidden = getGraphNodeHiddenMetadataRecord(node);
  const candidates = [
    node.label,
    node.id,
    asString(metadata.testCaseId),
    asString(metadata.defectId),
    asString(hidden.title),
    asString(hidden.summary),
    asString(hidden.scenario),
  ].filter((value): value is string => Boolean(value));

  const unique = new Map<string, string>();
  for (const candidate of candidates) {
    const compact = normalizeCompact(candidate);
    if (!compact || unique.has(compact)) continue;
    unique.set(compact, candidate);
  }

  return Array.from(unique.values());
}

function pushTestCaseNode(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  input: {
    id: string;
    label: string;
    testCaseId?: string;
    title?: string;
    score: number;
    evidence: string[];
    scenario?: string;
    summary?: string;
    description?: string;
  },
): void {
  pushNodeIfMissing(graph, {
    id: input.id,
    label: input.label,
    type: 'test_case',
    group: ENTERPRISE_NODE_LABELS.test_case,
    score: input.score,
    evidence: input.evidence,
    metadata: buildHiddenNodeMetadata(item, 'test_case', {
      testCaseId: input.testCaseId,
      title: input.title ?? input.label,
      summary: input.summary,
      scenario: input.scenario,
      description: input.description,
    }),
  });
}

function pushDefectNode(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  input: {
    id: string;
    label: string;
    score: number;
    evidence: string[];
    summary?: string;
    description?: string;
  },
): void {
  pushNodeIfMissing(graph, {
    id: input.id,
    label: input.label,
    type: 'bug',
    group: ENTERPRISE_NODE_LABELS.bug,
    score: input.score,
    evidence: input.evidence,
    metadata: buildHiddenNodeMetadata(item, 'bug', {
      title: input.label,
      summary: input.summary,
      description: input.description,
    }),
  });
}

function normalizeBusinessCapabilityToken(value: string): string {
  return normalizeToken(value)
    .replace(/\b(business|capability|capabilities|module|modules|feature|features|system|platform|application|workflow|journey|process|management)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function businessCapabilityTokenSet(value: string): Set<string> {
  return new Set(
    normalizeBusinessCapabilityToken(value)
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token.length > 1),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((token) => {
    if (b.has(token)) intersection += 1;
  });
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function areBusinessCapabilityLabelsEquivalent(a: string, b: string): boolean {
  const left = titleCase(normalizeToken(a));
  const right = titleCase(normalizeToken(b));
  if (!left || !right) return false;
  if (left === right) return true;

  const leftCompact = normalizeCompact(left);
  const rightCompact = normalizeCompact(right);
  if (!leftCompact || !rightCompact) return false;
  if (leftCompact.includes(rightCompact) || rightCompact.includes(leftCompact)) return true;

  const leftTokens = businessCapabilityTokenSet(left);
  const rightTokens = businessCapabilityTokenSet(right);
  return jaccardSimilarity(leftTokens, rightTokens) >= 0.8;
}

function isLLMCapabilityDedupEnabled(): boolean {
  const raw = String(process.env.NEXT_PUBLIC_KG_LLM_CAP_DEDUP ?? 'true').trim().toLowerCase();
  return !['false', '0', 'no', 'off'].includes(raw);
}

function capabilityActionClass(value: string): 'create' | 'search' | 'view' | 'quote' | 'manage' | 'other' {
  const normalized = normalizeToken(value).toLowerCase();
  if (/\b(create|creation|new|register|onboard)\b/.test(normalized)) return 'create';
  if (/\b(search|find|lookup|discover|query)\b/.test(normalized)) return 'search';
  if (/\b(view|display|overview|summary|read|show)\b/.test(normalized)) return 'view';
  if (/\b(quote|quotation|quoting)\b/.test(normalized)) return 'quote';
  if (/\b(manage|update|edit|modify|maintain|administer)\b/.test(normalized)) return 'manage';
  return 'other';
}

function hasConflictingCapabilityQualifiers(left: string, right: string): boolean {
  const lhs = normalizeToken(left).toLowerCase();
  const rhs = normalizeToken(right).toLowerCase();

  const lhsNew = /\bnew\b/.test(lhs);
  const rhsNew = /\bnew\b/.test(rhs);
  const lhsExisting = /\bexisting\b/.test(lhs);
  const rhsExisting = /\bexisting\b/.test(rhs);
  if ((lhsNew && rhsExisting) || (rhsNew && lhsExisting)) return true;

  const lhsQuote = /\bquote|quotation\b/.test(lhs);
  const rhsQuote = /\bquote|quotation\b/.test(rhs);
  const lhsPolicy = /\bpolicy\b/.test(lhs);
  const rhsPolicy = /\bpolicy\b/.test(rhs);
  if (lhsPolicy && rhsPolicy && lhsQuote !== rhsQuote) return true;

  const leftClass = capabilityActionClass(lhs);
  const rightClass = capabilityActionClass(rhs);
  if (leftClass !== 'other' && rightClass !== 'other' && leftClass !== rightClass) {
    return true;
  }

  return false;
}

function buildCapabilityDedupFingerprint(labels: string[]): string {
  return labels
    .map((label) => titleCase(normalizeToken(label)))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .join('||');
}

async function getLLMCapabilityCanonicalMap(
  projectId: string,
  graph: KnowledgeGraph,
): Promise<Map<string, { canonical: string; confidence: number }>> {
  if (!isLLMCapabilityDedupEnabled()) return new Map();

  const labels = Array.from(
    new Set(
      graph.nodes
        .filter((node) => node.type === 'business_capability')
        .map((node) => titleCase(normalizeToken(node.label ?? '')))
        .filter((label) => Boolean(label)),
    ),
  );

  if (labels.length < 2) return new Map();

  const boundedLabels = labels.slice(0, 120);
  const fingerprint = buildCapabilityDedupFingerprint(boundedLabels);
  const cacheKey = `${projectId}::cap-dedup::${GRAPH_BUILD_VERSION}::${EXTRACTION_PROMPT_VERSION}::${fingerprint}`;
  const cached = llmCapabilityDedupCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await apiPost<{ content: string }>('/llm/complete', {
      model: 'gpt-5.4-mini',
      temperature: 0,
      maxTokens: 2800,
      messages: [
        {
          role: 'system',
          content:
            'Return STRICT JSON only. No markdown. No prose. '
            + 'You are deduplicating BUSINESS CAPABILITY labels only. '
            + 'Output schema: {"mappings":[{"label":"string","canonical":"string","confidence":0.0,"reason":"string"}]}. '
            + 'Rules: map only true semantic duplicates; preserve distinct intent; do not merge if action differs (e.g., create vs search vs view), '
            + 'or qualifiers conflict (new vs existing, quote vs non-quote policy). '
            + 'canonical must be one of the input labels.',
        },
        {
          role: 'user',
          content: JSON.stringify({ labels: boundedLabels }),
        },
      ],
    });

    const parsed = parseJsonObjectFromText(response.content) as LLMBusinessCapabilityDedupResponse | null;
    const result = new Map<string, { canonical: string; confidence: number }>();
    const allowed = new Set(boundedLabels.map((label) => titleCase(normalizeToken(label))));

    for (const row of parsed?.mappings ?? []) {
      const label = titleCase(normalizeToken(asString(row.label) ?? ''));
      const canonical = titleCase(normalizeToken(asString(row.canonical) ?? ''));
      const confidenceRaw = typeof row.confidence === 'number' ? row.confidence : 0;
      const confidence = Math.max(0, Math.min(1, confidenceRaw));
      if (!label || !canonical) continue;
      if (!allowed.has(label) || !allowed.has(canonical)) continue;
      if (confidence < 0.88) continue;
      if (label === canonical) continue;
      result.set(label, { canonical, confidence });
    }

    llmCapabilityDedupCache.set(cacheKey, result);
    return result;
  } catch (error) {
    console.warn('[Knowledge Graph] capability dedup LLM pass failed; using rule-only dedup.', {
      projectId,
      error,
    });
    return new Map();
  }
}

function applyLLMCapabilityDedupMappings(
  graph: KnowledgeGraph,
  mappings: Map<string, { canonical: string; confidence: number }>,
): number {
  if (mappings.size === 0) return 0;

  const capabilityNodes = graph.nodes.filter((node) => node.type === 'business_capability');
  if (capabilityNodes.length < 2) return 0;

  const normalizedToNode = new Map<string, string>();
  for (const node of capabilityNodes) {
    const normalized = titleCase(normalizeToken(node.label ?? ''));
    if (!normalized) continue;
    if (!normalizedToNode.has(normalized)) {
      normalizedToNode.set(normalized, node.id);
    }
  }

  const mergeTargetByNodeId = new Map<string, string>();
  const canonicalLabelByTargetId = new Map<string, string>();

  for (const [label, instruction] of mappings.entries()) {
    const sourceNodeId = normalizedToNode.get(label);
    const targetNodeId = normalizedToNode.get(instruction.canonical);
    if (!sourceNodeId || !targetNodeId || sourceNodeId === targetNodeId) continue;

    const sourceNode = graph.nodes.find((node) => node.id === sourceNodeId);
    const targetNode = graph.nodes.find((node) => node.id === targetNodeId);
    if (!sourceNode || !targetNode) continue;

    if (hasConflictingCapabilityQualifiers(sourceNode.label, targetNode.label)) continue;

    const semanticScore = businessCapabilitySemanticSimilarity(sourceNode.label, targetNode.label);
    if (semanticScore < 0.45 && !areBusinessCapabilityLabelsEquivalent(sourceNode.label, targetNode.label)) continue;

    mergeTargetByNodeId.set(sourceNodeId, targetNodeId);
    canonicalLabelByTargetId.set(targetNodeId, instruction.canonical);
  }

  if (mergeTargetByNodeId.size === 0) return 0;

  const resolve = (nodeId: string): string => {
    let current = nodeId;
    const visited = new Set<string>();
    while (mergeTargetByNodeId.has(current) && !visited.has(current)) {
      visited.add(current);
      current = mergeTargetByNodeId.get(current) ?? current;
    }
    return current;
  };

  graph.edges = graph.edges
    .map((edge) => ({
      ...edge,
      source: resolve(edge.source),
      target: resolve(edge.target),
    }))
    .filter((edge) => edge.source !== edge.target);

  const dedupedEdges = new Map<string, KnowledgeGraph['edges'][number]>();
  for (const edge of graph.edges) {
    const key = `${edge.source}|${edge.target}|${edge.relationship}`;
    const existing = dedupedEdges.get(key);
    if (!existing) {
      dedupedEdges.set(key, edge);
      continue;
    }
    if ((edge.score ?? 0) > (existing.score ?? 0)) {
      dedupedEdges.set(key, {
        ...edge,
        evidence: Array.from(new Set([...(existing.evidence ?? []), ...(edge.evidence ?? [])])),
      });
    } else {
      existing.evidence = Array.from(new Set([...(existing.evidence ?? []), ...(edge.evidence ?? [])]));
      dedupedEdges.set(key, existing);
    }
  }
  graph.edges = Array.from(dedupedEdges.values());

  const removedNodeIds = new Set<string>();
  graph.nodes = graph.nodes.filter((node) => {
    const resolved = resolve(node.id);
    if (resolved !== node.id) {
      removedNodeIds.add(node.id);
      return false;
    }
    return true;
  });

  for (const node of graph.nodes) {
    if (node.type !== 'business_capability') continue;
    const canonical = canonicalLabelByTargetId.get(node.id);
    if (!canonical) continue;
    const normalizedCanonical = titleCase(normalizeToken(canonical));
    if (!normalizedCanonical) continue;
    if (hasConflictingCapabilityQualifiers(node.label, normalizedCanonical)) continue;
    node.label = normalizedCanonical;
  }

  return removedNodeIds.size;
}

function normalizeBusinessRuleToken(value: string): string {
  return normalizeToken(value)
    .replace(/\b(BR|RULE)\s*[-_]?\s*\d{1,8}\b/gi, ' ')
    .replace(/\b(business\s+rule|rule|rules|validation\s+rule|policy|constraint)\b/gi, ' ')
    .replace(/\b(must|shall|required|mandatory|only\s+if|cannot|may\s+not|should\s+not|subject\s+to|validated\s+by)\b/gi, ' ')
    .replace(/\b(system|application|platform|module|modules|user|users|record|records|data|field|fields)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function businessRuleTokenSet(value: string): Set<string> {
  return new Set(
    normalizeBusinessRuleToken(value)
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token.length > 2),
  );
}

function hasRuleNegation(value: string): boolean {
  const normalized = normalizeToken(value).toLowerCase();
  return /\b(not|cannot|can't|must\s+not|shall\s+not|may\s+not|should\s+not|never|unless)\b/.test(normalized);
}

function areBusinessRuleLabelsEquivalent(a: string, b: string): boolean {
  const left = titleCase(normalizeToken(a));
  const right = titleCase(normalizeToken(b));
  if (!left || !right) return false;
  if (left === right) return true;

  const leftHasNegation = hasRuleNegation(left);
  const rightHasNegation = hasRuleNegation(right);
  if (leftHasNegation !== rightHasNegation) return false;

  const leftCompact = normalizeCompact(left);
  const rightCompact = normalizeCompact(right);
  if (!leftCompact || !rightCompact) return false;

  if (leftCompact.includes(rightCompact) || rightCompact.includes(leftCompact)) {
    const minLen = Math.min(leftCompact.length, rightCompact.length);
    if (minLen >= 18) return true;
  }

  const leftTokens = businessRuleTokenSet(left);
  const rightTokens = businessRuleTokenSet(right);
  const similarity = jaccardSimilarity(leftTokens, rightTokens);
  if (similarity >= 0.8) return true;

  const leftNormalizedRule = normalizeBusinessRuleToken(left);
  const rightNormalizedRule = normalizeBusinessRuleToken(right);
  if (!leftNormalizedRule || !rightNormalizedRule) return false;

  if (leftNormalizedRule.includes(rightNormalizedRule) || rightNormalizedRule.includes(leftNormalizedRule)) {
    const minLen = Math.min(leftNormalizedRule.length, rightNormalizedRule.length);
    return minLen >= 22;
  }

  return false;
}

function isLikelyTabularRequirementRow(value: string): boolean {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) return false;

  const hasRequirementId = /\b(?:FR|NFR|US|AC|TC|TS|REQ|SR|BR)\s*[-_]?\s*\d{1,8}\b/i.test(normalized);
  const hasPipeTable = normalized.includes('|') && (normalized.match(/\|/g)?.length ?? 0) >= 2;
  const hasColumnDelimiters = /\t/.test(value) || /\s{3,}/.test(value);
  const hasModalKeyword = /\b(must|shall|required|only if|cannot|may not|should not|mandatory|validated? by|subject to)\b/i.test(normalized);

  if (hasRequirementId && (hasPipeTable || hasColumnDelimiters) && hasModalKeyword) return true;
  if (/^(?:FR|NFR|US|AC|TC|TS|REQ|SR)\s*[-_]?\s*\d{1,8}\b/i.test(normalized) && (hasPipeTable || hasColumnDelimiters)) return true;
  if (hasPipeTable && /\b(?:status|priority|owner|assignee|module|screen|story\s*points?)\b/i.test(normalized)) return true;

  return false;
}

function sanitizeBusinessRuleLineCandidate(value: string): string | null {
  const cleaned = value
    .replace(/^[-*•\d.()\s]+/, '')
    .replace(/^(rule|business rule|validation rule)\s*[:\-]\s*/i, '')
    .replace(/^business\s+rules?\s*[:\-]\s*/i, '')
    .trim();

  if (cleaned.length < 12 || cleaned.length > 420) return null;
  if (isLikelyTabularRequirementRow(cleaned)) return null;

  const normalized = titleCase(normalizeToken(cleaned));
  if (!normalized || isLowQualityLabel(normalized)) return null;
  if (isLikelyTabularRequirementRow(normalized)) return null;

  return normalized;
}

function extractRuleLikeStatements(text: string): string[] {
  const normalizedText = text.replace(/\s+/g, ' ').trim();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 120);

  const sentenceLikeParts = normalizedText
    .split(/(?<=[.;:])\s+|\s+-\s+|\s+•\s+|\s{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 180);

  const candidates = Array.from(new Set([...lines, ...sentenceLikeParts]));

  const matches: string[] = [];
  for (const candidate of candidates) {
    if (!/\b(must|shall|required|only if|cannot|may not|should not|mandatory|validated? by|subject to)\b/i.test(candidate)) continue;
    const normalized = sanitizeBusinessRuleLineCandidate(candidate);
    if (!normalized) continue;
    matches.push(normalized);
  }

  // Fallback for flattened PDF/DOCX text where line boundaries are lost.
  // Capture compact clauses around modal rule keywords.
  const modalClauseRegex = /([^.!?;:\n]{0,120}\b(?:must|shall|required|only if|cannot|may not|should not|mandatory|validated? by|subject to)\b[^.!?;:\n]{0,220})/gi;
  let modalMatch: RegExpExecArray | null;
  while ((modalMatch = modalClauseRegex.exec(normalizedText)) !== null) {
    const raw = asString(modalMatch[1]);
    if (!raw) continue;
    const normalized = sanitizeBusinessRuleLineCandidate(raw);
    if (!normalized) continue;
    matches.push(normalized);
  }

  return Array.from(new Set(matches)).slice(0, 12);
}

function extractBusinessRuleSectionItems(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const matches: string[] = [];

  const inlineSection = text.match(/business\s+rules?\s*[:\-]\s*([\s\S]{20,1200})/i)?.[1];
  if (inlineSection) {
    const inlineCandidates = inlineSection
      .split(/(?<=[.;])\s+|\s*;\s*|\s*\|\s*|\s{2,}/)
      .map((part) => part.replace(/^[-*•\d.()\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 20);

    for (const candidate of inlineCandidates) {
      const normalized = sanitizeBusinessRuleLineCandidate(candidate);
      if (!normalized) continue;
      matches.push(normalized);
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!/^(?:#+\s*)?(business\s+rules?|validation\s+rules?|rules?)\s*:?$/i.test(line)) {
      continue;
    }

    for (let cursor = index + 1; cursor < Math.min(lines.length, index + 18); cursor += 1) {
      const next = lines[cursor].trim();
      if (!next) continue;
      if (/^(?:#+\s*)?[A-Z][A-Za-z\s/&-]{2,40}\s*:?$/.test(next) && !/\b(must|shall|required|only if|cannot|may not)\b/i.test(next)) {
        break;
      }

      const bullet = next.replace(/^[-*•\d.()\s]+/, '').trim();
      const normalized = sanitizeBusinessRuleLineCandidate(bullet);
      if (!normalized) continue;
      matches.push(normalized);
    }
  }

  return Array.from(new Set(matches)).slice(0, 12);
}

function collectBusinessRuleLineCandidatesFromItem(item: KnowledgeItem): string[] {
  const text = `${item.title ?? ''}\n${item.externalId ?? ''}\n${(item.content ?? '').slice(0, 50000)}`;
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 220);

  const modalLineCandidates = lines.filter((line) =>
    /\b(must|shall|required|only if|cannot|may not|should not|mandatory|validated? by|subject to)\b/i.test(line),
  );

  const mergedCandidates = [
    ...extractBusinessRuleSectionItems(text),
    ...extractRuleLikeStatements(text),
    ...modalLineCandidates,
  ];

  const normalized = mergedCandidates
    .map((candidate) => sanitizeBusinessRuleLineCandidate(candidate))
    .filter((candidate): candidate is string => Boolean(candidate));

  return Array.from(new Set(normalized)).slice(0, 24);
}

async function getLLMBusinessRuleLineSelections(
  projectId: string,
  items: KnowledgeItem[],
): Promise<Map<string, string[]>> {
  if (items.length === 0) return new Map();

  const candidatesByItem = items
    .map((item) => {
      const candidates = collectBusinessRuleLineCandidatesFromItem(item);
      return {
        id: item.id,
        title: item.title ?? '',
        candidates,
      };
    })
    .filter((item) => item.candidates.length > 0)
    .slice(0, 220);

  if (candidatesByItem.length === 0) return new Map();

  const fingerprint = candidatesByItem
    .map((item) => `${item.id}:${item.candidates.map((candidate) => normalizeCompact(candidate)).join(',')}`)
    .join('||');
  const cacheKey = `${projectId}::llm-br-line-select::${GRAPH_BUILD_VERSION}::${EXTRACTION_PROMPT_VERSION}::${fingerprint}`;
  const cached = llmBusinessRuleLineSelectionCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await apiPost<{ content: string }>('/llm/complete', {
      model: 'gpt-5.4-mini',
      temperature: 0,
      maxTokens: 3000,
      messages: [
        {
          role: 'system',
          content:
            'Return STRICT JSON only. No markdown. No prose. '
            + 'Output schema: {"items":[{"id":"string","businessRules":["string"]}]}. '
            + 'Select only true business-rule statements from each item candidate list. '
            + 'A valid business rule is a standalone policy/constraint line, not a requirement table row or flattened spreadsheet record. '
            + 'Reject candidates that are row-like, column-like, or contain combined fields such as FR/US/TC IDs with additional columns. '
            + 'Only return lines that exactly match one of the provided candidates for the same item id.',
        },
        {
          role: 'user',
          content: JSON.stringify({ items: candidatesByItem }),
        },
      ],
    });

    const parsed = parseJsonObjectFromText(response.content) as LLMBusinessRuleLineSelectionResponse | null;
    const allowedByItemId = new Map<string, Set<string>>();
    for (const item of candidatesByItem) {
      allowedByItemId.set(item.id, new Set(item.candidates));
    }

    const selectedByItemId = new Map<string, string[]>();
    for (const row of parsed?.items ?? []) {
      const itemId = asString(row.id);
      if (!itemId) continue;
      const allowed = allowedByItemId.get(itemId);
      if (!allowed) continue;

      const rawRules = Array.isArray(row.businessRules)
        ? row.businessRules.filter((value): value is string => typeof value === 'string')
        : [];

      const normalizedRules = rawRules
        .map((value) => sanitizeBusinessRuleLineCandidate(value))
        .filter((value): value is string => Boolean(value))
        .filter((value) => allowed.has(value));

      if (normalizedRules.length > 0) {
        selectedByItemId.set(itemId, Array.from(new Set(normalizedRules)).slice(0, 12));
      }
    }

    llmBusinessRuleLineSelectionCache.set(cacheKey, selectedByItemId);
    return selectedByItemId;
  } catch (error) {
    console.warn('[Knowledge Graph] business-rule line selection LLM pre-pass failed; using deterministic extraction.', {
      projectId,
      error,
    });
    return new Map();
  }
}

function applyBusinessRuleLineSelectionsToItems(
  items: KnowledgeItem[],
  selectionsByItemId: Map<string, string[]>,
): KnowledgeItem[] {
  if (selectionsByItemId.size === 0) return items;

  return items.map((item) => {
    const selectedLines = selectionsByItemId.get(item.id);
    if (!selectedLines || selectedLines.length === 0) return item;

    const metadata = item.metadata && typeof item.metadata === 'object'
      ? (item.metadata as Record<string, unknown>)
      : {};

    return {
      ...item,
      metadata: {
        ...metadata,
        llmBusinessRuleLines: selectedLines,
      },
    };
  });
}

function getEnterpriseDocumentKey(item: KnowledgeItem): string {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  return (
    asString(metadata.source_file as unknown) ??
    asString(metadata.file_name as unknown) ??
    asString(metadata.filename as unknown) ??
    asString(metadata.doc_name as unknown) ??
    item.externalUrl ??
    getDocumentStem(item) ??
    item.externalId ??
    item.title ??
    item.id
  );
}

function attachDocumentLevelEnterpriseEdges(graph: KnowledgeGraph, items: KnowledgeItem[]): void {
  const grouped = new Map<string, Map<EnterpriseNodeKind, Set<string>>>();

  for (const item of items) {
    const documentKey = getEnterpriseDocumentKey(item);
    if (!documentKey) continue;

    let byType = grouped.get(documentKey);
    if (!byType) {
      byType = new Map<EnterpriseNodeKind, Set<string>>();
      grouped.set(documentKey, byType);
    }

    const extracted = extractEnterpriseNodesFromItem(item);
    extracted.forEach((names, type) => {
      let ids = byType.get(type);
      if (!ids) {
        ids = new Set<string>();
        byType.set(type, ids);
      }

      for (const name of names) {
        ids.add(`${nodeTypeToPrefix(type)}:${slugify(name)}`);
      }
    });
  }

  grouped.forEach((byType) => {
    ENTERPRISE_EDGE_RULES.forEach((rule) => {
      const sources = Array.from(byType.get(rule.sourceType) ?? []);
      const targets = Array.from(byType.get(rule.targetType) ?? []);
      if (sources.length === 0 || targets.length === 0) return;

      const pairCount = Math.min(6, Math.max(sources.length, targets.length));
      for (let index = 0; index < pairCount; index += 1) {
        const sourceId = sources[index % sources.length];
        const targetId = targets[index % targets.length];
        const confidence = rule.relation === 'BINDS_TO' ? 0.85 : 0.84;
        const score = calculateRelationScore(confidence, 0.82, 1, true);
        pushEdgeIfMissing(
          graph,
          sourceId,
          targetId,
          rule.relation,
          score >= 0.7 ? 'strong' : 'weak',
          score,
          confidence,
          1,
          true,
          ['co-extracted-same-source-document'],
        );
      }
    });
  });
}

type ImpactLevel = 'high' | 'medium' | 'low';

const HIGH_IMPACT_SCORE_THRESHOLD = 0.75;
const MEDIUM_IMPACT_SCORE_THRESHOLD = 0.45;

function impactLevelFromScore(score: number): ImpactLevel {
  if (score >= HIGH_IMPACT_SCORE_THRESHOLD) return 'high';
  if (score >= MEDIUM_IMPACT_SCORE_THRESHOLD) return 'medium';
  return 'low';
}

function normalizeImpactLevel(
  strength: 'strong' | 'weak' | ImpactLevel | undefined,
  score: number,
): ImpactLevel {
  if (strength === 'high' || strength === 'medium' || strength === 'low') return strength;
  if (strength === 'strong') {
    return score >= HIGH_IMPACT_SCORE_THRESHOLD ? 'high' : 'medium';
  }
  if (strength === 'weak') {
    return score >= MEDIUM_IMPACT_SCORE_THRESHOLD ? 'medium' : 'low';
  }
  return impactLevelFromScore(score);
}

function pushEdgeIfMissing(
  graph: KnowledgeGraph,
  source: string,
  target: string,
  relationship: string,
  strength?: 'strong' | 'weak' | ImpactLevel,
  score?: number,
  confidence?: number,
  hops?: number,
  isInferred?: boolean,
  evidence?: string[],
): void {
  if (
    graph.edges.some(
      (edge) =>
        edge.source === source &&
        edge.target === target &&
        edge.relationship === relationship,
    )
  ) {
    return;
  }
  
  // Calculate score if not provided
  const legacyStrong = strength === 'strong';
  const finalScore = score !== undefined
    ? score
    : calculateRelationScore(confidence, legacyStrong ? 0.8 : 0.4, hops, isInferred);
  const impactLevel = normalizeImpactLevel(strength, finalScore);
  const defaultConfidence = impactLevel === 'high' ? 0.9 : impactLevel === 'medium' ? 0.65 : 0.4;
  
  graph.edges.push({ 
    source, 
    target, 
    relationship, 
    strength: impactLevel,
    score: finalScore,
    confidence: confidence !== undefined ? confidence : defaultConfidence,
    hops: hops ?? 1,
    isInferred: isInferred ?? false,
    evidence: evidence ?? [],
  });
}

function normalizeContentType(value: string | null | undefined): ContentType {
  const raw = normalizeToken(value ?? '').replace(/\s+/g, '_');
  switch (raw) {
    case 'test_case':
    case 'testcase':
    case 'test_cases':
    case 'tests':
    case 'test':
    case 'qa_test':
      return 'test_case';
    case 'bug':
    case 'defect':
    case 'defects':
    case 'issue':
    case 'issues':
      return 'bug';
    case 'requirement':
    case 'requirements':
      return 'requirement';
    case 'user_story':
    case 'user_stories':
    case 'story':
    case 'userstory':
      return 'user_story';
    case 'documentation':
    case 'document':
    case 'docs':
      return 'documentation';
    case 'code':
      return 'code';
    case 'security_finding':
      return 'security_finding';
    case 'performance_metric':
      return 'performance_metric';
    case 'accessibility_issue':
      return 'accessibility_issue';
    case 'standard':
      return 'standard';
    case 'template':
      return 'template';
    case 'test_scenario':
    case 'test_scenarios':
      return 'test_scenario';
    case 'test_data':
      return 'test_data';
    // Enterprise Knowledge Model types
    case 'business_capability':
    case 'businesscapability':
    case 'capability':
      return 'business_capability';
    case 'business_rule':
    case 'businessrule':
    case 'businessrules':
    case 'rule':
      return 'business_rule';
    case 'entity':
    case 'entities':
    case 'business_entity':
    case 'businessentity':
      return 'entity';
    case 'state':
    case 'states':
    case 'entity_state':
    case 'entitystate':
      return 'state';
    case 'role':
    case 'roles':
    case 'actor':
    case 'actors':
      return 'role';
    case 'system_operation':
    case 'systemoperation':
    case 'operation':
    case 'operations':
    case 'system_function':
    case 'systemfunction':
      return 'system_operation';
    case 'api':
    case 'apis':
    case 'interface':
    case 'interfaces':
      return 'api';
    case 'acceptance_criteria':
    case 'acceptancecriteria':
    case 'acceptance_criterion':
    case 'acceptancecriterion':
    case 'ac':
      return 'acceptance_criteria';
    case 'business_process':
    case 'businessprocess':
    case 'process':
    case 'processes':
      return 'business_process';
    case 'configuration':
    case 'configurations':
    case 'config':
    case 'configs':
      return 'configuration';
    default:
      return 'documentation';
  }
}

function inferContentTypeFromItem(item: KnowledgeItem): ContentType {
  const normalized = normalizeContentType(item.contentType);
  if (normalized !== 'documentation') return normalized;

  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const issueType = normalizeToken(
    String(
      metadata.issue_type ??
      metadata.issueType ??
      metadata.type ??
      metadata.ticket_type ??
      '',
    ),
  );
  if (/(bug|defect|incident|production issue)/.test(issueType)) {
    return 'bug';
  }
  if (/(test|qa|uat|validation)/.test(issueType)) {
    return 'test_case';
  }
  if (/(story|user story)/.test(issueType)) {
    return 'user_story';
  }
  if (/(epic|feature|requirement|business capability)/.test(issueType)) {
    if (/\b(capability|capabilities)\b/i.test(issueType)) return 'business_capability';
    return 'requirement';
  }
  if (/(rule|constraint|business rule)/.test(issueType)) {
    return 'business_rule';
  }

  const externalToken = normalizeToken(item.externalId ?? '').replace(/\s+/g, '');
  if (/^tc[-_]?\d+/.test(externalToken)) return 'test_case';
  if (/^(bug|defect|df)[-_]?\d+/.test(externalToken)) return 'bug';
  if (/^(us|story)[-_]?\d+/.test(externalToken)) return 'user_story';
  if (/^req[-_]?\d+/.test(externalToken)) return 'requirement';

  const title = normalizeToken(item.title ?? '');
  const external = normalizeToken(item.externalId ?? '');
  const rawContent = (item.content ?? '').slice(0, 12000);
  const content = normalizeToken(rawContent);
  const blob = `${title} ${external} ${content}`;

  if (/\b(tc\s*\d+|test\s*case|test\s*scenario|qa\s*test|uat\s*test|test\s*suite)\b/.test(blob)) {
    return 'test_case';
  }
  if (/\b(bug\s*\d+|defect\s*\d+|df[-_]\d+|defect[_\s]id|defect\s*description|defect|bug|issue\s*id|production\s*issue|jira\s*bug)\b/.test(blob)) {
    return 'bug';
  }

  // Content-based user-story detection for uploaded PDFs / docs without Jira metadata.
  // Detects documents whose BODY follows classic user-story / AC patterns.
  const asAUserPattern = /\bas\s+a\s+\w[\w\s]{0,40},?\s+i\s+want\b/i;
  const givenWhenThen = (rawContent.match(/\b(given|when|then)\b/gi) ?? []).length;
  const userStoryHeading = /\b(user\s+stor(?:y|ies)|acceptance\s+criteria)\b/i.test(rawContent);
  const multipleAcLines = (rawContent.match(/\bgiven\b/gi) ?? []).length >= 2;
  const userStoryIdCount = (rawContent.match(/\b(?:US|STORY)[-_\s]?\d{1,8}\b/gi) ?? []).length;
  const storyHeadingCount = (rawContent.match(/\buser\s*story\s*[:#\-]?\s*\d*\b/gi) ?? []).length;

  if (
    asAUserPattern.test(rawContent) ||
    (givenWhenThen >= 4 && userStoryHeading) ||
    (multipleAcLines && userStoryHeading) ||
    userStoryIdCount >= 2 ||
    (storyHeadingCount >= 2 && userStoryHeading)
  ) {
    return 'user_story';
  }

  return normalized;
}

type ExtractionClass =
  | 'enterprise_spec'
  | 'user_story'
  | 'test_case'
  | 'defect'
  | 'other';

const ENTERPRISE_DOC_HINT_PATTERNS: RegExp[] = [
  /\bbrd\b/i,
  /\bbusiness\s+requirements?\b/i,
  /\bfunctional\s+spec(?:ification)?\b/i,
  /\bfsr\b/i,
  /\b(?:^|\W)fs(?:$|\W)/i,
  /\bsolution\s+document\b/i,
  /\bsolution\s+design(?:\s+document)?\b/i,
  /\btechnical\s+spec(?:ification)?(?:\s+document)?\b/i,
  /\btsd\b/i,
  /\bsrs\b/i,
  /\bfrd\b/i,
  /\bprd\b/i,
  /\bhld\b/i,
  /\blld\b/i,
  /\barchitecture\s+design\b/i,
  /\bdesign\s+spec(?:ification)?\b/i,
];

function isHighLevelBusinessCapability(label: string): boolean {
  // Filter out low-level technical/implementation capabilities
  // Keep only strategic business-level capabilities

  const lowerLabel = label.toLowerCase();
  const normalizedLabel = normalizeCompact(label).toLowerCase();

  // TECHNICAL OPERATIONS — Filter out
  const technicalKeywords = [
    'caching', 'cache', 'filtering', 'filter', 'encryption', 'decrypt', 'compression', 'compress',
    'serialization', 'serialize', 'deserialization', 'deserialize', 'marshalling', 'marshaling',
    'validation', 'validate', 'parsing', 'parse', 'formatting', 'format', 'conversion', 'convert',
    'transformation', 'transform', 'encoding', 'encode', 'decoding', 'decode',
    'hashing', 'hash', 'tokenization', 'tokenize', 'normalization', 'normalize',
    'truncate', 'truncation', 'concatenation', 'concatenate', 'logging', 'log',
  ];

  // INFRASTRUCTURE OPERATIONS — Filter out
  const infrastructureKeywords = [
    'deployment', 'deploy', 'scaling', 'scale', 'provisioning', 'provision', 'monitoring', 'monitor',
    'alert', 'alerting', 'health check', 'failover', 'backup', 'restore', 'replication',
    'load balancing', 'load balance', 'rate limiting', 'rate limit', 'throttling', 'throttle',
    'queuing', 'queue', 'batching', 'batch', 'connection pooling', 'pool',
  ];

  // LOW-LEVEL DATA OPERATIONS — Filter out
  const lowLevelDataOps = [
    'reading data', 'writing data', 'storing data', 'retrieving data', 'fetching data',
    'persisting data', 'crudoperation', 'crud', 'data access', 'database access',
    'cache lookup', 'index lookup', 'query execution', 'joining',
  ];

  // LIBRARY/FRAMEWORK OPERATIONS — Filter out
  const libraryKeywords = [
    'dependency injection', 'plugin', 'module loading', 'reflection', 'annotation processing',
    'aspect weaving', 'proxy creation', 'servlet', 'filter chain', 'middleware',
  ];

  // REST/API TECHNICAL — Filter out
  const apiTechnicalKeywords = [
    'rest endpoint', 'http endpoint', 'soap endpoint', 'graphql endpoint',
    'request handling', 'response handling', 'header management', 'cors',
    'content negotiation', 'media type', 'status code',
  ];

  // SECURITY TECHNICAL — Filter out (when clearly technical)
  const securityTechnicalKeywords = [
    'token validation', 'jwt', 'oauth', 'openid', 'saml', 'ldap', 'x509',
    'ssl handshake', 'certificate', 'cryptographic', 'cipher',
  ];

  // Check if label contains any technical keyword
  const allTechnicalKeywords = [
    ...technicalKeywords,
    ...infrastructureKeywords,
    ...lowLevelDataOps,
    ...libraryKeywords,
    ...apiTechnicalKeywords,
    ...securityTechnicalKeywords,
  ];

  for (const keyword of allTechnicalKeywords) {
    const keywordNorm = normalizeCompact(keyword);
    if (lowerLabel.includes(keyword) || normalizedLabel.includes(keywordNorm)) {
      return false;
    }
  }

  // HIGH-LEVEL BUSINESS INDICATORS — Positive signals
  const businessLevelIndicators = [
    'order', 'payment', 'invoice', 'billing', 'account', 'customer', 'product', 'inventory',
    'claim', 'policy', 'underwriting', 'enrollment', 'onboarding', 'compliance',
    'risk', 'fraud', 'settlement', 'reconciliation', 'reporting', 'analysis',
    'workflow', 'lifecycle', 'management', 'processing', 'administration',
    'approval', 'validation', 'verification', 'certification',
  ];

  // Check if label has at least one business indicator (positive signal)
  for (const indicator of businessLevelIndicators) {
    if (lowerLabel.includes(indicator)) return true;
  }

  // If no technical keywords found AND label seems substantial, assume high-level
  return label.length >= 8;
}

function hasEnterpriseDocumentHints(value: string | null | undefined): boolean {
  if (!value) return false;
  return ENTERPRISE_DOC_HINT_PATTERNS.some((pattern) => pattern.test(value));
}

function inferExtractionClass(item: KnowledgeItem): ExtractionClass {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const xlsx = metadata.xlsx;
  const xlsxRecord = xlsx && typeof xlsx === 'object' ? (xlsx as Record<string, unknown>) : null;
  const structuredRows = Array.isArray(xlsxRecord?.structuredRows)
    ? (xlsxRecord.structuredRows as unknown[])
    : [];

  if (structuredRows.length > 0) {
    let defectRows = 0;
    let testCaseRows = 0;
    for (const row of structuredRows) {
      if (!row || typeof row !== 'object') continue;
      const rowType = asString((row as Record<string, unknown>).rowType);
      if (rowType === 'defect') defectRows += 1;
      if (rowType === 'test_case') testCaseRows += 1;
    }

    if (defectRows > 0 && defectRows >= testCaseRows) return 'defect';
    if (testCaseRows > 0) return 'test_case';
  }

  const inferredType = inferContentTypeFromItem(item);
  if (inferredType === 'user_story') return 'user_story';
  if (inferredType === 'test_case') return 'test_case';
  if (inferredType === 'bug') return 'defect';

  const title = item.title ?? '';
  const externalId = item.externalId ?? '';
  const docStem = getDocumentStem(item) ?? '';
  const sourceFile = asString(metadata.source_file as unknown) ?? '';
  const fileName = asString(metadata.file_name as unknown) ?? '';
  const docName = asString(metadata.doc_name as unknown) ?? '';
  const pageTitle = asString(metadata.page_title as unknown) ?? '';

  const hintBlob = [title, externalId, docStem, sourceFile, fileName, docName, pageTitle]
    .filter(Boolean)
    .join(' | ');

  if (hasEnterpriseDocumentHints(hintBlob)) {
    return 'enterprise_spec';
  }

  const contentHead = (item.content ?? '').slice(0, 2400);
  if (
    /\b(business\s+capabilit(?:y|ies)|business\s+rule(?:s)?|business\s+entit(?:y|ies)|roles?)\b/i.test(contentHead)
    && /\b(scope|requirements?|functional|solution|architecture|spec(?:ification)?)\b/i.test(contentHead)
  ) {
    return 'enterprise_spec';
  }

  return 'other';
}

function normalizeMatchToken(value: string | null | undefined): string {
  return normalizeToken(value ?? '').replace(/\s+/g, ' ').trim();
}

function findExistingNodeIdsByType(
  graph: KnowledgeGraph,
  type: EnterpriseNodeKind,
  candidates: string[],
): string[] {
  const targetNodes = graph.nodes.filter((node) => node.type === type);
  const matched = new Set<string>();

  const canonicalRefs = (value: string | null | undefined, nodeType: EnterpriseNodeKind): Set<string> => {
    const source = value ?? '';
    if (!source) return new Set<string>();
    const refs = new Set<string>();

    const pushMatches = (regex: RegExp, prefix: string) => {
      let match: RegExpExecArray | null;
      while ((match = regex.exec(source)) !== null) {
        const digits = match[1];
        if (!digits) continue;
        refs.add(`${prefix}-${digits}`);
      }
    };

    if (nodeType === 'user_story') {
      pushMatches(/\b(?:US|STORY)[-_\s]?(\d{1,8})\b/gi, 'US');
    } else if (nodeType === 'acceptance_criteria') {
      pushMatches(/\b(?:AC|ACCEPTANCE(?:[_\s-]?CRITERIA|[_\s-]?CRITERION)?)[-_\s]?(\d{1,8})\b/gi, 'AC');
    } else if (nodeType === 'business_rule') {
      pushMatches(/\b(?:BR|RULE)[-_\s]?(\d{1,8})\b/gi, 'BR');
    } else if (nodeType === 'system_operation') {
      pushMatches(/\b(?:OP|OPERATION)[-_\s]?(\d{1,8})\b/gi, 'OP');
    } else if (nodeType === 'test_case') {
      pushMatches(/\b(?:TC|TEST(?:[_\s-]?CASE)?)[-_\s]?(\d{1,10})\b/gi, 'TC');
    }

    return refs;
  };

  for (const candidate of candidates) {
    const normalizedCandidate = normalizeMatchToken(candidate);
    if (!normalizedCandidate) continue;

    const compactCandidate = normalizeCompact(normalizedCandidate);
    const candidateRefs = canonicalRefs(candidate, type);
    for (const node of targetNodes) {
      const nodeSearchTexts = getGraphNodeSearchTexts(node);
      const normalizedNodeTexts = nodeSearchTexts
        .map((value) => normalizeMatchToken(value))
        .filter((value): value is string => Boolean(value));
      if (normalizedNodeTexts.length === 0) continue;

      if (candidateRefs.size > 0) {
        const nodeRefs = new Set<string>([
          ...nodeSearchTexts.flatMap((value) => Array.from(canonicalRefs(value, type))),
          ...Array.from(canonicalRefs(node.id, type)),
        ]);
        const hasRefMatch = Array.from(candidateRefs).some((ref) => nodeRefs.has(ref));
        if (hasRefMatch) {
          matched.add(node.id);
          continue;
        }
      }

      if (type === 'business_capability') {
        if (normalizedNodeTexts.some((normalizedNode) => areBusinessCapabilityLabelsEquivalent(normalizedCandidate, normalizedNode))) {
          matched.add(node.id);
        }
        continue;
      }

      const hasCompactMatch = normalizedNodeTexts.some((normalizedNode) => {
        const compactNode = normalizeCompact(normalizedNode);
        if (!compactNode || !compactCandidate) return false;
        return (
          compactNode === compactCandidate ||
          compactNode.includes(compactCandidate) ||
          compactCandidate.includes(compactNode)
        );
      });
      if (hasCompactMatch) {
        matched.add(node.id);
      }
    }
  }

  return Array.from(matched);
}

type RelationResolverCandidate = {
  nodeId: string;
  label: string;
  compactLabel: string;
  compactAliases: Set<string>;
  tokens: Set<string>;
  canonicalIds: Set<string>;
};

const relationAliasCache = new Map<string, Map<EnterpriseNodeKind, Map<string, string>>>();

function getAliasMap(projectId: string, type: EnterpriseNodeKind): Map<string, string> {
  let projectEntry = relationAliasCache.get(projectId);
  if (!projectEntry) {
    projectEntry = new Map<EnterpriseNodeKind, Map<string, string>>();
    relationAliasCache.set(projectId, projectEntry);
  }
  let typeEntry = projectEntry.get(type);
  if (!typeEntry) {
    typeEntry = new Map<string, string>();
    projectEntry.set(type, typeEntry);
  }
  return typeEntry;
}

function extractCanonicalEntityIds(value: string, type: EnterpriseNodeKind): Set<string> {
  const refs = new Set<string>();
  const normalizeDigits = (raw: string): string => {
    const normalized = String(parseInt(raw, 10));
    return Number.isNaN(Number(normalized)) ? raw : normalized;
  };
  const pushMatches = (regex: RegExp, prefix: string) => {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(value)) !== null) {
      const digits = match[1];
      if (!digits) continue;
      refs.add(`${prefix}-${normalizeDigits(digits)}`);
    }
  };

  if (type === 'user_story') {
    pushMatches(/\b(?:US|STORY)[-_\s]?(\d{1,8})\b/gi, 'US');
  } else if (type === 'acceptance_criteria') {
    pushMatches(/\b(?:AC|ACCEPTANCE(?:[_\s-]?CRITERIA|[_\s-]?CRITERION)?)[-_\s]?(\d{1,8})\b/gi, 'AC');
  } else if (type === 'business_rule') {
    pushMatches(/\b(?:BR|RULE)[-_\s]?(\d{1,8})\b/gi, 'BR');
  } else if (type === 'system_operation') {
    pushMatches(/\b(?:OP|OPERATION)[-_\s]?(\d{1,8})\b/gi, 'OP');
  } else if (type === 'test_case') {
    pushMatches(/\b(?:TC|TEST(?:[_\s-]?CASE)?)[-_\s]?(\d{1,10})\b/gi, 'TC');
  }

  return refs;
}

function extractCanonicalDefectId(value: string | null | undefined): string | null {
  const raw = asString(value);
  if (!raw) return null;
  const match = raw.match(/\b(?:DF|BUG|DEFECT|ISSUE)[-_\s]?(\d{1,10})\b/i);
  if (!match?.[1]) return null;
  const digits = String(parseInt(match[1], 10));
  if (!digits || Number.isNaN(Number(digits))) return null;
  return `DF-${digits}`;
}

function buildRelationResolverCandidates(
  graph: KnowledgeGraph,
  type: EnterpriseNodeKind,
): RelationResolverCandidate[] {
  const typeNodes = graph.nodes.filter((node) => node.type === type);

  // Positional prefix for node kinds that are referenced by ordinal IDs in Excel/Jira.
  const positionalPrefix: Record<string, string> = {
    user_story: 'US',
    business_rule: 'BR',
    system_operation: 'OP',
    test_case: 'TC',
  };
  const prefix = positionalPrefix[type];

  return typeNodes.map((node, idx) => {
    const aliasTexts = getGraphNodeSearchTexts(node);
    const compactLabel = normalizeCompact(node.label);
    const compactAliases = new Set(
      aliasTexts
        .map((value) => normalizeCompact(value))
        .filter(Boolean),
    );
    const tokens = new Set(
      aliasTexts.flatMap((value) => normalizeToken(value).split(/\s+/).filter(Boolean)),
    );
    const canonicalIds = new Set<string>([
      ...aliasTexts.flatMap((value) => Array.from(extractCanonicalEntityIds(value, type))),
      ...Array.from(extractCanonicalEntityIds(node.id, type)),
    ]);
    // Register a positional ID (US-1, BR-1, …) for node kinds that are globally
    // ordinal within the graph. Acceptance criteria are intentionally excluded
    // because spreadsheet AC refs are story-scoped (US-1/AC-2), not global.
    if (prefix && canonicalIds.size === 0) {
      canonicalIds.add(`${prefix}-${idx + 1}`);
    }
    return {
      nodeId: node.id,
      label: node.label,
      compactLabel,
      compactAliases,
      tokens,
      canonicalIds,
    };
  });
}

function tokenSimilarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let overlap = 0;
  left.forEach((token) => {
    if (right.has(token)) overlap += 1;
  });
  const denominator = Math.max(left.size, right.size);
  return denominator > 0 ? overlap / denominator : 0;
}

function hasBusinessCapabilityTokenMatch(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 5 && right.length >= 5) {
    return left.startsWith(right.slice(0, 5)) || right.startsWith(left.slice(0, 5));
  }
  return false;
}

function businessCapabilitySemanticSimilarity(ref: string, label: string): number {
  const refTokens = Array.from(businessCapabilityTokenSet(ref));
  const labelTokens = Array.from(businessCapabilityTokenSet(label));
  if (refTokens.length === 0 || labelTokens.length === 0) return 0;

  let overlap = 0;
  const usedLabelTokenIndexes = new Set<number>();

  for (const refToken of refTokens) {
    for (let idx = 0; idx < labelTokens.length; idx += 1) {
      if (usedLabelTokenIndexes.has(idx)) continue;
      if (!hasBusinessCapabilityTokenMatch(refToken, labelTokens[idx])) continue;
      usedLabelTokenIndexes.add(idx);
      overlap += 1;
      break;
    }
  }

  return overlap / Math.max(refTokens.length, labelTokens.length);
}

function resolveReferenceToNodeId(
  ref: string,
  type: EnterpriseNodeKind,
  candidates: RelationResolverCandidate[],
  projectId: string,
): { nodeId: string | null; confidence: number; reason: 'id' | 'label' | 'alias' | 'similarity' | 'none' } {
  const normalizedRef = asString(ref);
  if (!normalizedRef) return { nodeId: null, confidence: 0, reason: 'none' };
  const compactRef = normalizeCompact(normalizedRef);
  if (!compactRef) return { nodeId: null, confidence: 0, reason: 'none' };

  const canonicalIds = extractCanonicalEntityIds(normalizedRef, type);
  if (canonicalIds.size > 0) {
    const exactIdMatches = candidates.filter((candidate) =>
      Array.from(canonicalIds).some((id) => candidate.canonicalIds.has(id)),
    );
    if (exactIdMatches.length === 1) {
      const exactIdMatch = exactIdMatches[0];
      getAliasMap(projectId, type).set(compactRef, exactIdMatch.nodeId);
      return { nodeId: exactIdMatch.nodeId, confidence: 0.96, reason: 'id' };
    }
    if (exactIdMatches.length > 1) {
      // Ambiguous canonical ID (e.g., AC-1 in multiple story-scoped nodes).
      // Fall through to label/similarity instead of selecting a random first match.
    }
  }

  const exactLabelMatches = candidates.filter(
    (candidate) => candidate.compactLabel === compactRef || candidate.compactAliases.has(compactRef),
  );
  if (exactLabelMatches.length === 1) {
    const exactLabelMatch = exactLabelMatches[0];
    getAliasMap(projectId, type).set(compactRef, exactLabelMatch.nodeId);
    return { nodeId: exactLabelMatch.nodeId, confidence: 0.9, reason: 'label' };
  }
  if (exactLabelMatches.length > 1) {
    return { nodeId: null, confidence: 0, reason: 'none' };
  }

  if (type === 'business_capability') {
    const equivalentMatches = candidates.filter((candidate) =>
      areBusinessCapabilityLabelsEquivalent(normalizedRef, candidate.label),
    );

    if (equivalentMatches.length === 1) {
      const equivalentMatch = equivalentMatches[0];
      getAliasMap(projectId, type).set(compactRef, equivalentMatch.nodeId);
      return { nodeId: equivalentMatch.nodeId, confidence: 0.92, reason: 'label' };
    }

    const scoredCapabilityMatches = candidates
      .map((candidate) => ({
        nodeId: candidate.nodeId,
        score: businessCapabilitySemanticSimilarity(normalizedRef, candidate.label),
      }))
      .sort((left, right) => right.score - left.score);

    const bestCapability = scoredCapabilityMatches[0];
    const secondCapability = scoredCapabilityMatches[1];
    if (bestCapability && bestCapability.score >= 0.55) {
      const margin = bestCapability.score - (secondCapability?.score ?? 0);
      if (margin >= 0.12) {
        getAliasMap(projectId, type).set(compactRef, bestCapability.nodeId);
        return { nodeId: bestCapability.nodeId, confidence: Math.min(0.9, bestCapability.score), reason: 'similarity' };
      }
    }
  }

  const fuzzyLabelMatches = candidates.filter(
    (candidate) =>
      Array.from(candidate.compactAliases).some((alias) => alias.includes(compactRef) || compactRef.includes(alias)),
  );
  if (fuzzyLabelMatches.length === 1) {
    const fuzzyLabelMatch = fuzzyLabelMatches[0];
    getAliasMap(projectId, type).set(compactRef, fuzzyLabelMatch.nodeId);
    return { nodeId: fuzzyLabelMatch.nodeId, confidence: 0.8, reason: 'label' };
  }
  if (fuzzyLabelMatches.length > 1) {
    return { nodeId: null, confidence: 0, reason: 'none' };
  }

  const aliasNodeId = getAliasMap(projectId, type).get(compactRef);
  if (aliasNodeId) {
    return { nodeId: aliasNodeId, confidence: 0.78, reason: 'alias' };
  }

  const refTokens = new Set(normalizeToken(normalizedRef).split(/\s+/).filter(Boolean));
  const scored = candidates
    .map((candidate) => ({
      nodeId: candidate.nodeId,
      score: tokenSimilarity(refTokens, candidate.tokens),
    }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];
  if (!best || best.score < 0.62) {
    return { nodeId: null, confidence: best?.score ?? 0, reason: 'none' };
  }

  const margin = best.score - (second?.score ?? 0);
  if (margin < 0.1) {
    return { nodeId: null, confidence: best.score, reason: 'none' };
  }

  getAliasMap(projectId, type).set(compactRef, best.nodeId);
  return { nodeId: best.nodeId, confidence: best.score, reason: 'similarity' };
}

function splitReferenceValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => splitReferenceValues(entry));
  }
  const text = asString(value);
  if (!text) return [];
  return text
    .split(/[;,\n|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function uniqueRefs(values: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    for (const token of splitReferenceValues(value)) {
      const key = normalizeCompact(token);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(token);
    }
  }
  return out;
}

function extractStructuredTestCaseRows(item: KnowledgeItem): StructuredTestCaseRow[] {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const xlsx = metadata.xlsx;
  const xlsxRecord = xlsx && typeof xlsx === 'object' ? (xlsx as Record<string, unknown>) : null;
  const rawRows = Array.isArray(xlsxRecord?.structuredRows)
    ? (xlsxRecord?.structuredRows as unknown[])
    : Array.isArray(metadata.structuredTestCaseRows)
      ? (metadata.structuredTestCaseRows as unknown[])
      : [];

  const rows: StructuredTestCaseRow[] = [];
  for (const value of rawRows) {
    if (!value || typeof value !== 'object') continue;
    const row = value as Record<string, unknown>;
    const refsRecord = row.refs && typeof row.refs === 'object'
      ? (row.refs as Record<string, unknown>)
      : {};
    const rawRecord = row.raw && typeof row.raw === 'object'
      ? (row.raw as Record<string, unknown>)
      : {};

    const tcIds = uniqueRefs([
      refsRecord.tcIds,
      rawRecord.TC_ID,
      rawRecord.tc_id,
      rawRecord.test_case_id,
      rawRecord.TestCaseId,
    ]);
    const rowType = asString(row.rowType) || 'test_case';
    if (rowType === 'defect') continue; // defect rows handled separately

    const usIds = uniqueRefs([
      refsRecord.usIds,
      rawRecord.US_ID,
      rawRecord.us_id,
      rawRecord.user_story_id,
      rawRecord.story_id,
    ]);
    const acIds = uniqueRefs([
      refsRecord.acIds,
      rawRecord.AC_ID,
      rawRecord.ac_id,
      rawRecord.acceptance_criteria_id,
      rawRecord.acceptance_criterion_id,
    ]);
    const brIds = uniqueRefs([
      refsRecord.brIds,
      rawRecord.BR_ID,
      rawRecord.br_id,
      rawRecord.business_rule_id,
    ]);
    const opIds = uniqueRefs([
      refsRecord.opIds,
      rawRecord.OP_ID,
      rawRecord.op_id,
      rawRecord.operation_id,
      rawRecord.system_operation_id,
    ]);

    const scenario = pickMeaningfulLabel(
      asString(rawRecord['Test Scenario']),
      asString(rawRecord.test_scenario),
      asString(rawRecord.Scenario),
      asString(rawRecord.scenario),
      asString(rawRecord['Scenario Name']),
      asString(rawRecord.scenario_name),
    ) ?? undefined;

    const explicitTitle = pickMeaningfulLabel(
      asString(rawRecord['Test Title']),
      asString(rawRecord.test_title),
      asString(rawRecord['Test Case Title']),
      asString(rawRecord.test_case_title),
      asString(rawRecord['Scenario Title']),
      asString(rawRecord.scenario_title),
      asString(rawRecord.TestCase),
      asString(rawRecord.test_case),
      asString(rawRecord.Name),
      asString(rawRecord.name),
    ) ?? undefined;

    const expectedResult = pickMeaningfulLabel(
      asString(rawRecord['Expected Result']),
      asString(rawRecord.expected_result),
      asString(rawRecord.expectedResult),
      asString(rawRecord['Expected Outcome']),
      asString(rawRecord.expected_outcome),
      asString(rawRecord.outcome),
    ) ?? undefined;

    const freeformDescription = pickMeaningfulLabel(
      asString(rawRecord.Description),
      asString(rawRecord.description),
      asString(rawRecord.Details),
      asString(rawRecord.details),
      asString(rawRecord.Notes),
      asString(rawRecord.notes),
      asString(rawRecord['Test Description']),
      asString(rawRecord.test_description),
    ) ?? undefined;

    const summary = pickMeaningfulLabel(
      asString(rawRecord.Summary),
      asString(rawRecord.summary),
      asString(rawRecord['Short Description']),
      asString(rawRecord.short_description),
      explicitTitle,
      scenario,
    ) ?? undefined;

    const descriptionParts = [
      freeformDescription,
      scenario && scenario !== summary ? `Scenario: ${scenario}` : undefined,
      expectedResult ? `Expected Result: ${expectedResult}` : undefined,
    ].filter((value): value is string => Boolean(value && value.trim()));
    const description = descriptionParts.length > 0 ? descriptionParts.join('\n') : undefined;

    const title =
      pickMeaningfulLabel(
        explicitTitle,
        asString(row.title),
        tcIds[0],
      ) ?? '';
    if (!title && tcIds.length === 0 && usIds.length === 0 && acIds.length === 0 && brIds.length === 0 && opIds.length === 0) {
      continue;
    }
    rows.push({
      title: title || tcIds[0] || `Test Case ${(item.id || 'item').slice(-6).toUpperCase()}`,
      summary,
      scenario,
      description,
      refs: { tcIds, usIds, acIds, brIds, opIds },
    });
  }

  return rows.slice(0, 800);
}

type StructuredDefectRow = {
  title: string;
  refs: {
    defectIds: string[];
    usIds: string[];   // FOUND_IN
    acIds: string[];   // via AC -> BINDS_TO -> BR chain
    brIds: string[];   // VIOLATES
    tcIds: string[];   // REVEALED_BY
  };
};

function extractStructuredDefectRows(item: KnowledgeItem): StructuredDefectRow[] {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const xlsx = metadata.xlsx;
  const xlsxRecord = xlsx && typeof xlsx === 'object' ? (xlsx as Record<string, unknown>) : null;
  const rawRows = Array.isArray(xlsxRecord?.structuredRows)
    ? (xlsxRecord?.structuredRows as unknown[])
    : [];

  const rows: StructuredDefectRow[] = [];
  for (const value of rawRows) {
    if (!value || typeof value !== 'object') continue;
    const row = value as Record<string, unknown>;
    const rowType = asString(row.rowType);

    const refsRecord = row.refs && typeof row.refs === 'object'
      ? (row.refs as Record<string, unknown>)
      : {};
    const rawRecord = row.raw && typeof row.raw === 'object'
      ? (row.raw as Record<string, unknown>)
      : {};

    const defectIds = uniqueRefs([refsRecord.defectIds, rawRecord.DEFECT_ID, rawRecord.BUG_ID, rawRecord.DF_ID, rawRecord.Defect_ID, rawRecord['Defect_ID'], rawRecord['defect_id']]);
    const usIds = uniqueRefs([refsRecord.usIds, rawRecord.US_ID, rawRecord.us_id, rawRecord['US_ID']]);
    const acIds = uniqueRefs([refsRecord.acIds, rawRecord.AC_ID, rawRecord.ac_id, rawRecord['AC_ID'], rawRecord.acceptance_criteria_id]);
    const brIds = uniqueRefs([refsRecord.brIds, rawRecord.BR_ID, rawRecord.br_id]);
    const tcIds = uniqueRefs([refsRecord.tcIds, rawRecord.TC_ID, rawRecord.tc_id, rawRecord['TC_ID'], rawRecord.REVEALED_BY]);

    const hasDefectColumns = defectIds.length > 0 || Boolean(
      asString(rawRecord.Defect) ||
      asString(rawRecord.Bug) ||
      asString(rawRecord.defect) ||
      asString(rawRecord.bug) ||
      asString(rawRecord.DEFECT_ID) ||
      asString(rawRecord.BUG_ID) ||
      asString(rawRecord.Defect_ID) ||
      asString(rawRecord['Defect_ID']) ||
      asString(rawRecord['defect_id']) ||
      asString(rawRecord['Defect Description']) ||
      asString(rawRecord['defect_description']),
    );

    // Backward compatibility: older uploads may not include rowType metadata.
    // Treat such rows as defect rows when defect-specific columns are present.
    const isDefectRow = rowType === 'defect' || (!rowType && hasDefectColumns);
    if (!isDefectRow) continue;

    const title =
      pickMeaningfulLabel(
        asString(row.title),
        asString(rawRecord.Defect),
        asString(rawRecord.Bug),
        asString(rawRecord.defect),
        asString(rawRecord.bug),
        asString(rawRecord['Defect Description']),
        asString(rawRecord['defect_description']),
        defectIds[0],
      ) ?? defectIds[0] ?? '';
    if (!title && defectIds.length === 0 && usIds.length === 0 && acIds.length === 0 && brIds.length === 0 && tcIds.length === 0) continue;

    const canonicalDefectId =
      extractCanonicalDefectId(defectIds[0])
      ?? extractCanonicalDefectId(title)
      ?? defectIds[0]
      ?? '';

    rows.push({
      title: canonicalDefectId || `DF-${rows.length + 1}`,
      refs: { defectIds, usIds, acIds, brIds, tcIds },
    });
  }
  return rows.slice(0, 800);
}

function appendStructuredTestCaseDeterministicLinks(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  projectId: string,
  rows: StructuredTestCaseRow[],
  candidates: {
    userStoryCandidates: RelationResolverCandidate[];
    acceptanceCandidates: RelationResolverCandidate[];
    businessRuleCandidates: RelationResolverCandidate[];
    operationCandidates: RelationResolverCandidate[];
  },
): {
  testsEdges: number;
  validatesEdges: number;
  brEdges: number;
  opEdges: number;
  scopedAcJoinEdges: number;
  scopedAcJoinRows: number;
} {
  let testsEdges = 0;
  let validatesEdges = 0;
  let brEdges = 0;
  let opEdges = 0;
  let scopedAcJoinEdges = 0;
  let scopedAcJoinRows = 0;

  // Build a map: US nodeId → all AC nodeIds linked via HAS_AC in current graph.
  // Used as a through-story fallback when acIds can't be directly resolved.
  const acsByStoryId = new Map<string, string[]>();
  const brByStoryId = buildBusinessRuleFallbackByStory(graph);
  const brByAcId = new Map<string, string[]>();
  const acCandidateByNodeId = new Map<string, RelationResolverCandidate>();
  for (const candidate of candidates.acceptanceCandidates) {
    acCandidateByNodeId.set(candidate.nodeId, candidate);
  }
  for (const edge of graph.edges) {
    if (edge.relationship === 'HAS_AC') {
      const list = acsByStoryId.get(edge.source) ?? [];
      list.push(edge.target);
      acsByStoryId.set(edge.source, list);
    }

    if (edge.relationship === 'BINDS_TO') {
      const brList = brByAcId.get(edge.source) ?? [];
      brList.push(edge.target);
      brByAcId.set(edge.source, brList);
    }
  }

  for (const row of rows) {
    const canonicalTcId = row.refs.tcIds
      .flatMap((ref) => Array.from(extractCanonicalEntityIds(ref, 'test_case')))
      .find(Boolean);
    const tcIdentity = resolveTestCaseNodeIdentity({
      testCaseId: canonicalTcId ?? undefined,
      label: row.title,
      fallbackLabel: row.title,
    });
    const tcNodeId = tcIdentity.nodeId;

    pushTestCaseNode(graph, item, {
      id: tcNodeId,
      label: tcIdentity.displayLabel,
      testCaseId: tcIdentity.testCaseId,
      title: tcIdentity.title,
      score: 0.92,
      evidence: ['test-case-mapping-structured'],
      summary: row.summary,
      scenario: row.scenario,
      description: row.description,
    });

    const resolvedUsNodeIds: string[] = [];
    for (const usRef of row.refs.usIds) {
      const resolved = resolveReferenceToNodeId(usRef, 'user_story', candidates.userStoryCandidates, projectId);
      if (!resolved.nodeId) continue;
      const score = calculateRelationScore(0.97, 0.94, 1, false);
      pushEdgeIfMissing(graph, tcNodeId, resolved.nodeId, 'TESTS', 'strong', score, 0.97, 1, false, [
        'test-case-mapping-structured',
        `resolver:${resolved.reason}`,
      ]);
      testsEdges += 1;
      resolvedUsNodeIds.push(resolved.nodeId);
    }

    // Direct AC resolution via acIds refs.
    let directAcEdges = 0;
    let rowUsedScopedAcJoin = false;
    const resolvedAcNodeIds: string[] = [];
    for (const acRef of row.refs.acIds) {
      const resolved = resolveReferenceToNodeId(acRef, 'acceptance_criteria', candidates.acceptanceCandidates, projectId);
      if (resolved.nodeId) {
        const score = calculateRelationScore(0.97, 0.94, 1, false);
        pushEdgeIfMissing(graph, tcNodeId, resolved.nodeId, 'VALIDATES', 'strong', score, 0.97, 1, false, [
          'test-case-mapping-structured',
          `resolver:${resolved.reason}`,
        ]);
        validatesEdges += 1;
        directAcEdges += 1;
        resolvedAcNodeIds.push(resolved.nodeId);
        continue;
      }

      // Deterministic US+AC join when AC ref is ambiguous globally (e.g., AC-1 across
      // multiple stories). Resolve AC only within already-resolved story scope.
      if (resolvedUsNodeIds.length === 0) continue;
      const acCanonicalIds = extractCanonicalEntityIds(acRef, 'acceptance_criteria');
      const acRefCompact = normalizeCompact(acRef);
      const scopedAcNodeIds = new Set<string>();

      // Extract positional digit from acRef (e.g. "AC-2" → 2).
      const acPositional = acCanonicalIds.size > 0
        ? (() => { const digits = Array.from(acCanonicalIds)[0]?.match(/(\d+)$/)?.[1]; return digits ? parseInt(digits, 10) : null; })()
        : null;

      for (const usNodeId of resolvedUsNodeIds) {
        const storyAcNodeIds = acsByStoryId.get(usNodeId) ?? [];

        for (const acNodeId of storyAcNodeIds) {
          const acCandidate = acCandidateByNodeId.get(acNodeId);
          if (!acCandidate) continue;

          const canonicalMatch = acCanonicalIds.size > 0
            ? Array.from(acCanonicalIds).some((id) => acCandidate.canonicalIds.has(id))
            : false;
          const labelMatch = Boolean(
            acRefCompact
            && (
              acCandidate.compactLabel === acRefCompact
              || acCandidate.compactLabel.includes(acRefCompact)
              || acRefCompact.includes(acCandidate.compactLabel)
            ),
          );

          if (canonicalMatch || labelMatch) {
            scopedAcNodeIds.add(acNodeId);
          }
        }

        // Per-story positional fallback: "AC-2" means the 2nd AC under this story.
        // Used when AC labels in the graph are free text (no embedded AC-N id)
        // and global positional ids don't align with per-story ordinals.
        if (scopedAcNodeIds.size === 0 && acPositional !== null && acPositional >= 1) {
          const positionalAcNodeId = storyAcNodeIds[acPositional - 1];
          if (positionalAcNodeId) {
            scopedAcNodeIds.add(positionalAcNodeId);
          }
        }
      }

      for (const acNodeId of scopedAcNodeIds) {
        const score = calculateRelationScore(0.95, 0.94, 1, false);
        pushEdgeIfMissing(graph, tcNodeId, acNodeId, 'VALIDATES', 'strong', score, 0.95, 1, false, [
          'test-case-mapping-structured',
          'resolver:through-story-and-ac',
        ]);
        validatesEdges += 1;
        directAcEdges += 1;
        scopedAcJoinEdges += 1;
        rowUsedScopedAcJoin = true;
        resolvedAcNodeIds.push(acNodeId);
      }
    }

    if (rowUsedScopedAcJoin) {
      scopedAcJoinRows += 1;
    }

    // Through-story fallback: if no acIds were resolvable but we resolved at least one
    // US link, connect this TC to all ACs already hanging off those US nodes via HAS_AC.
    if (directAcEdges === 0 && resolvedUsNodeIds.length > 0) {
      for (const usNodeId of resolvedUsNodeIds) {
        const linkedAcIds = acsByStoryId.get(usNodeId) ?? [];
        for (const acNodeId of linkedAcIds) {
          const score = calculateRelationScore(0.87, 0.88, 1, false);
          pushEdgeIfMissing(graph, tcNodeId, acNodeId, 'VALIDATES', 'strong', score, 0.87, 1, false, [
            'test-case-mapping-structured',
            'resolver:through-story',
          ]);
          validatesEdges += 1;
          resolvedAcNodeIds.push(acNodeId);
        }
      }
    }

    for (const brRef of row.refs.brIds) {
      const resolved = resolveReferenceToNodeId(brRef, 'business_rule', candidates.businessRuleCandidates, projectId);
      const canonicalBrId = Array.from(extractCanonicalEntityIds(brRef, 'business_rule'))[0]
        ?? pickMeaningfulLabel(brRef)
        ?? null;
      let resolvedBrNodeId = resolved.nodeId;
      if (!resolvedBrNodeId && canonicalBrId) {
        resolvedBrNodeId = `${nodeTypeToPrefix('business_rule')}:${slugify(canonicalBrId)}`;
        pushNodeIfMissing(graph, {
          id: resolvedBrNodeId,
          label: canonicalBrId,
          type: 'business_rule',
          group: ENTERPRISE_NODE_LABELS.business_rule,
          score: 0.85,
          evidence: ['test-case-mapping-structured', 'resolver:br-fallback-node'],
        });
      }
      if (!resolvedBrNodeId) continue;
      const score = calculateRelationScore(0.95, 0.92, 1, false);
      pushEdgeIfMissing(graph, tcNodeId, resolvedBrNodeId, 'PROVES_PROTECTION_OF', 'strong', score, 0.95, 1, false, [
        'test-case-mapping-structured',
        `resolver:${resolved.nodeId ? resolved.reason : 'fallback-node'}`,
      ]);
      brEdges += 1;
    }

    const fallbackBrNodeIds = new Set<string>();
    for (const usNodeId of resolvedUsNodeIds) {
      for (const brNodeId of brByStoryId.get(usNodeId) ?? []) {
        fallbackBrNodeIds.add(brNodeId);
      }
    }
    for (const acNodeId of resolvedAcNodeIds) {
      for (const brNodeId of brByAcId.get(acNodeId) ?? []) {
        fallbackBrNodeIds.add(brNodeId);
      }
    }

    for (const brNodeId of fallbackBrNodeIds) {
      const score = calculateRelationScore(0.86, 0.86, 1, false);
      pushEdgeIfMissing(graph, tcNodeId, brNodeId, 'PROVES_PROTECTION_OF', 'strong', score, 0.86, 1, false, [
        'test-case-mapping-structured',
        'resolver:through-linkage',
      ]);
      brEdges += 1;
    }

    for (const opRef of row.refs.opIds) {
      const resolved = resolveReferenceToNodeId(opRef, 'system_operation', candidates.operationCandidates, projectId);
      if (!resolved.nodeId) continue;
      const score = calculateRelationScore(0.94, 0.9, 1, false);
      pushEdgeIfMissing(graph, tcNodeId, resolved.nodeId, 'TESTS_OPERATION', 'strong', score, 0.94, 1, false, [
        'test-case-mapping-structured',
        `resolver:${resolved.reason}`,
      ]);
      opEdges += 1;
    }
  }

  return { testsEdges, validatesEdges, brEdges, opEdges, scopedAcJoinEdges, scopedAcJoinRows };
}

/**
 * Calculate numeric relation strength score (0..1) based on
 * confidence, evidence quality, and hop distance.
 */
function calculateRelationScore(
  confidence: number = 0.5,
  evidenceStrength: number = 0.5,
  hops: number = 1,
  isInferred: boolean = false,
): number {
  const hopPenalty = Math.max(0.2, 1 / Math.max(1, hops));
  const inferredPenalty = isInferred ? 0.85 : 1.0;
  const score = (0.55 * confidence + 0.30 * evidenceStrength + 0.15 * hopPenalty) * inferredPenalty;
  return Math.max(0.15, Math.min(1.0, score));
}

/**
 * Map numeric score to visual edge thickness (1.2 to 5.0 px).
 */
function scoreToStrokeWidth(score: number): number {
  return 1.2 + (score * 3.8);
}

function inferRelationStrength(item: KnowledgeItem): 'strong' | 'weak' {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const explicitConfidence = metadata.confidence_score;
  if (typeof explicitConfidence === 'number') return explicitConfidence >= 0.7 ? 'strong' : 'weak';

  const text = `${item.title ?? ''} ${(item.content ?? '').slice(0, 500)}`.toLowerCase();
  if (/\b(must|shall|required|primary|critical|owner|source\s+of\s+truth)\b/.test(text)) {
    return 'strong';
  }
  return 'weak';
}

function isGenericPlaceholderLabel(label: string): boolean {
  const compact = normalizeCompact(label);
  const generics = new Set([
    'knowledgeitem',
    'knowledgeartifact',
    'coreservice',
    'functionalarea',
    'unclassified',
    'artifact',
    'document',
    'documentation',
    'unknown',
    'application',
    'applicationmodule',
    'system',
    'systemmodule',
    'platform',
    'platformmodule',
    'solution',
    'solutionmodule',
    'product',
    'productmodule',
  ]);
  return generics.has(compact);
}

function addModuleComponentNodes(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  moduleName: string,
  componentNames: string[],
): { moduleId: string; componentIds: string[] } {
  // Skip adding nodes if module name is a generic placeholder
  if (isGenericPlaceholderLabel(moduleName)) {
    return { moduleId: '', componentIds: [] };
  }

  const moduleCandidates = splitCombinedModuleLabel(moduleName);
  const primaryModuleName = moduleCandidates[0] ?? moduleName;
  const moduleId = `module:${slugify(primaryModuleName)}`;

  pushNodeIfMissing(graph, {
    id: moduleId,
    label: primaryModuleName,
    type: 'module',
    group: 'module',
    score: 0.8, // module score from extraction
  });

  for (const extraModule of moduleCandidates.slice(1)) {
    const extraModuleId = `module:${slugify(extraModule)}`;
    pushNodeIfMissing(graph, {
      id: extraModuleId,
      label: extraModule,
      type: 'module',
      group: 'module',
      score: 0.7,
    });
    pushEdgeIfMissing(graph, moduleId, extraModuleId, 'depends_on', 'weak', 0.5, 0.6, 1, false, ['module-module-co-occurrence']);
  }

  const relationStrength = inferRelationStrength(item);
  const confidence = relationStrength === 'strong' ? 0.85 : 0.55;

  const componentIds: string[] = [];
  for (const componentName of componentNames) {
    // Skip adding component nodes if name is a generic placeholder
    if (isGenericPlaceholderLabel(componentName)) continue;

    const componentId = `component:${slugify(componentName)}`;
    pushNodeIfMissing(graph, {
      id: componentId,
      label: componentName,
      type: 'component',
      group: primaryModuleName,
      score: 0.75,
    });

    const score = calculateRelationScore(confidence, relationStrength === 'strong' ? 0.85 : 0.6, 1, false);
    pushEdgeIfMissing(graph, moduleId, componentId, 'contains', relationStrength, score, confidence, 1, false, ['content-extraction']);
    pushEdgeIfMissing(graph, componentId, item.id, 'maps_to', relationStrength, score * 0.9, confidence * 0.95, 1, false, ['component-item-mapping']);
    componentIds.push(componentId);
  }

  return { moduleId, componentIds };
}

function inferDocumentTypeHint(item: KnowledgeItem): string {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const explicit = pickMeaningfulLabel(
    asString(metadata.documentType as unknown),
    asString(metadata.doc_type as unknown),
    asString(metadata.type as unknown),
  );
  if (explicit) return explicit;

  const title = (item.title ?? '').toLowerCase();
  if (/(\bbrd\b|business requirement)/.test(title)) return 'BRD';
  if (/(\bfrd\b|functional requirement)/.test(title)) return 'FRD';
  if (/(solution design|solution architecture|hld|lld|technical design)/.test(title)) return 'Solution Design';
  if (/(user journey|journey|workflow|process flow|bpmn)/.test(title)) return 'Journey/Flow';
  if (/(srs|specification|spec)/.test(title)) return 'SRS/Spec';
  return 'General Solution Document';
}

function ensureArtifactNode(graph: KnowledgeGraph, id: string, label: string, type: ContentType): void {
  pushNodeIfMissing(graph, {
    id,
    label,
    type,
  });
}

function attachTraceLinks(graph: KnowledgeGraph, links: TraceLink[]): void {
  for (const link of links) {
    ensureArtifactNode(graph, link.sourceId, link.sourceTitle, link.sourceType);
    ensureArtifactNode(graph, link.targetId, link.targetTitle, link.targetType);
    const confidence = typeof link.confidence === 'number' ? Math.max(0, Math.min(1, link.confidence)) : 0.85;
    const score = calculateRelationScore(confidence, 0.9, 1, false);
    pushEdgeIfMissing(
      graph,
      link.sourceId,
      link.targetId,
      'trace_link',
      score >= 0.7 ? 'strong' : 'weak',
      score,
      confidence,
      1,
      false,
      ['traceability-link'],
    );
  }
}

function attachInferredTypeLinks(
  graph: KnowledgeGraph,
  groupItems: KnowledgeItem[],
  sourceType: ContentType,
  targetType: ContentType,
  relation: string,
): void {
  const sources = groupItems.filter((item) => inferContentTypeFromItem(item) === sourceType);
  const targets = groupItems.filter((item) => inferContentTypeFromItem(item) === targetType);
  if (sources.length === 0 || targets.length === 0) return;

  for (const source of sources) {
    for (const target of targets.slice(0, 3)) {
      const score = calculateRelationScore(0.72, 0.65, 1, true);
      pushEdgeIfMissing(
        graph,
        source.id,
        target.id,
        relation,
        score >= 0.7 ? 'strong' : 'weak',
        score,
        0.72,
        1,
        true,
        ['inferred-type-link'],
      );
    }
  }
}

type EnterpriseNodeKind =
  | 'business_capability'
  | 'business_process'
  | 'business_rule'
  | 'role'
  | 'entity'
  | 'state'
  | 'system_operation'
  | 'api'
  | 'user_story'
  | 'acceptance_criteria'
  | 'test_case'
  | 'bug'
  | 'configuration';

type EnterpriseEdgeRule = {
  sourceType: EnterpriseNodeKind;
  relation: string;
  targetType: EnterpriseNodeKind;
};

const ENTERPRISE_EDGE_RULES: EnterpriseEdgeRule[] = [
  // Business Capability Relations
  { sourceType: 'business_capability', relation: 'HAS_PROCESS', targetType: 'business_process' },
  { sourceType: 'business_capability', relation: 'CONSTRAINED_BY', targetType: 'business_rule' },

  // Rule Enforcement
  { sourceType: 'business_rule', relation: 'APPLIES_TO', targetType: 'role' },
  { sourceType: 'business_rule', relation: 'AFFECTS', targetType: 'entity' },
  { sourceType: 'business_rule', relation: 'ENFORCED_VIA', targetType: 'system_operation' },
  { sourceType: 'business_rule', relation: 'CONFIGURED_BY', targetType: 'configuration' },

  // API Exposure
  { sourceType: 'system_operation', relation: 'EXPOSED_AS', targetType: 'api' },

  // Entity States
  { sourceType: 'entity', relation: 'HAS_STATE', targetType: 'state' },

  // Story Structure
  { sourceType: 'user_story', relation: 'HAS_AC', targetType: 'acceptance_criteria' },
  { sourceType: 'user_story', relation: 'IMPLEMENTS', targetType: 'business_capability' },

  // AC Binding (with confidence score)
  { sourceType: 'acceptance_criteria', relation: 'BINDS_TO', targetType: 'business_rule' },
  { sourceType: 'acceptance_criteria', relation: 'TRIGGERS', targetType: 'system_operation' },

  // Test Coverage
  { sourceType: 'test_case', relation: 'TESTS', targetType: 'user_story' },
  { sourceType: 'test_case', relation: 'VALIDATES', targetType: 'acceptance_criteria' },
  { sourceType: 'test_case', relation: 'PROVES_PROTECTION_OF', targetType: 'business_rule' },
  { sourceType: 'test_case', relation: 'TESTS_OPERATION', targetType: 'system_operation' },

  // Defect Tracking
  { sourceType: 'bug', relation: 'FOUND_IN', targetType: 'user_story' },
  { sourceType: 'bug', relation: 'VIOLATES', targetType: 'business_rule' },
  { sourceType: 'bug', relation: 'BROKE', targetType: 'system_operation' },
  { sourceType: 'bug', relation: 'REVEALED_BY', targetType: 'test_case' },
];

const ENTERPRISE_NODE_LABELS: Record<EnterpriseNodeKind, string> = {
  business_capability: 'Business Capability',
  business_process: 'Business Process',
  business_rule: 'Business Rule',
  role: 'Role',
  entity: 'Entity',
  state: 'State',
  system_operation: 'System Operation',
  api: 'API',
  user_story: 'User Story',
  acceptance_criteria: 'Acceptance Criteria',
  test_case: 'Test Case',
  bug: 'Defect',
  configuration: 'Configuration',
};

function nodeTypeToPrefix(type: EnterpriseNodeKind): string {
  switch (type) {
    case 'business_capability':
      return 'BusinessCapability';
    case 'business_process':
      return 'BusinessProcess';
    case 'business_rule':
      return 'BusinessRule';
    case 'role':
      return 'Role';
    case 'entity':
      return 'Entity';
    case 'state':
      return 'State';
    case 'system_operation':
      return 'SystemOperation';
    case 'api':
      return 'API';
    case 'user_story':
      return 'UserStory';
    case 'acceptance_criteria':
      return 'AcceptanceCriterion';
    case 'test_case':
      return 'TestCase';
    case 'bug':
      return 'Defect';
    case 'configuration':
      return 'Configuration';
  }
}

function captureMatches(text: string, patterns: RegExp[]): string[] {
  const results: string[] = [];
  for (const pattern of patterns) {
    const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let match;
    while ((match = regex.exec(text)) !== null) {
      const value = sanitizeLabelCandidate((match[1] ?? '').trim());
      if (!value) continue;
      const normalized = titleCase(normalizeToken(value));
      if (!normalized || isLowQualityLabel(normalized)) continue;
      results.push(normalized);
    }
  }
  return Array.from(new Set(results));
}

function extractEnterpriseNodesFromItem(item: KnowledgeItem): Map<EnterpriseNodeKind, string[]> {
  const text = `${item.title ?? ''}\n${item.externalId ?? ''}\n${(item.content ?? '').slice(0, 50000)}`;
  const byType = new Map<EnterpriseNodeKind, string[]>();
  const normalizedItemType = normalizeContentType(item.contentType);
  const metadataRecord = (item.metadata ?? {}) as Record<string, unknown>;
  const llmBusinessRuleLines = (() => {
    const raw = metadataRecord.llmBusinessRuleLines ?? metadataRecord.llm_business_rule_lines;
    if (!Array.isArray(raw)) return [] as string[];
    const cleaned = raw
      .filter((value): value is string => typeof value === 'string')
      .map((value) => sanitizeBusinessRuleLineCandidate(value))
      .filter((value): value is string => Boolean(value));
    return Array.from(new Set(cleaned)).slice(0, 12);
  })();

  // DEBUG: log first 300 chars of the text this item exposes
  console.debug('[KG] Processing item:', item.id, '| type:', item.contentType, '| title:', item.title, '| text preview:', text.slice(0, 300));

  const put = (type: EnterpriseNodeKind, values: string[]) => {
    if (values.length === 0) return;
    const existing = byType.get(type) ?? [];
    const merged = Array.from(new Set([...existing, ...values]));
    byType.set(type, merged.slice(0, 16));
  };

  const normalizeId = (value: string): string =>
    value.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');

  const extractPrefixed = (patterns: RegExp[]): string[] => {
    const results: string[] = [];
    for (const pattern of patterns) {
      const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
      let match;
      while ((match = regex.exec(text)) !== null) {
        const raw = asString(match[1]);
        if (!raw) continue;
        const pieces = splitListLikeValues(raw)
          .map((piece) => sanitizeLabelCandidate(piece))
          .filter((piece): piece is string => Boolean(piece))
          .map((piece) => titleCase(normalizeToken(piece)))
          .filter((piece) => !isLowQualityLabel(piece));
        results.push(...pieces);
      }
    }
    return Array.from(new Set(results));
  };

  const extractIds = (regex: RegExp): string[] => {
    const results: string[] = [];
    const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
    let match;
    while ((match = re.exec(text)) !== null) {
      const value = asString(match[1]);
      if (!value) continue;
      results.push(normalizeId(value));
    }
    return Array.from(new Set(results));
  };

  // ── Extraction note ──────────────────────────────────────────────────────────
  // Each pattern requires the EXPLICIT keyword prefix anywhere in the text
  // (not anchored to line start) so inline prose also matches.
  // Structured "Keyword: Value" AND prose "The business rule states..." both fire.

  put('business_capability', extractPrefixed([
    /\bbusiness\s+capability\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bcapability\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bsupports?\s+(?:the\s+)?([\w][^\n,;.]{2,120})\s+capability\b/gi,
  ]).filter((label) => isHighLevelBusinessCapability(label)));

  put('business_process', extractPrefixed([
    /\bbusiness\s+process\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bprocess\s*[:\-]\s*([^\n]{2,220})/gi,
  ]));

  put('business_rule', [
    ...extractIds(/\b(BR[-_\s]*\d{1,8})\b/gi),
    ...extractIds(/\bRULE[-_\s]*(\d{1,8})\b/gi),
    ...extractPrefixed([
      /\bbusiness\s+rule\s*[:\-]\s*([^\n]{2,260})/gi,
      /\brule\s*[:\-]\s*([^\n]{2,260})/gi,
    ]),
    ...llmBusinessRuleLines,
    ...(llmBusinessRuleLines.length === 0 ? extractBusinessRuleSectionItems(text) : []),
    ...(llmBusinessRuleLines.length === 0 ? extractRuleLikeStatements(text) : []),
  ]);

  put('role', extractPrefixed([
    /\brole\s*[:\-]\s*([^\n]{2,220})/gi,
    /\broles\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bactor\s*[:\-]\s*([^\n]{2,220})/gi,
    /\buser\s+role\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bpersona\s*[:\-]\s*([^\n]{2,220})/gi,
  ]));

  put('entity', extractPrefixed([
    /\bentit(?:y|ies)\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bdata\s+(?:object|entity)\s*[:\-]\s*([^\n]{2,220})/gi,
  ]));

  put('state', extractPrefixed([
    /\blifecycle\s+state\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bentity\s+state\s*[:\-]\s*([^\n]{2,220})/gi,
    /\bstate\s*[:\-]\s*([^\n]{2,220})/gi,
  ]));

  put('system_operation', extractPrefixed([
    /\bsystem\s+operation\s*[:\-]\s*([^\n]{2,240})/gi,
    /\boperation\s*[:\-]\s*([^\n]{2,240})/gi,
  ]));

  const apiPrefixed = extractPrefixed([
    /\bapi\s*[:\-]\s*([^\n]{2,240})/gi,
    /\bendpoint\s*[:\-]\s*([^\n]{2,240})/gi,
  ]);
  const httpApis = captureMatches(text, [
    /\b((?:GET|POST|PUT|PATCH|DELETE)\s+\/[^\s,;]+)/g,
  ]).map((value) => value.toUpperCase());
  put('api', Array.from(new Set([...apiPrefixed, ...httpApis])));

  const extractUserStoryStatements = (source: string): string[] => {
    const normalizedSource = source.replace(/\s+/g, ' ').trim();
    if (!normalizedSource) return [];

    const patterns: RegExp[] = [
      /\b(as\s+a\s+[^,.;:\n]{2,80},\s*i\s+want\s+[^.;:\n]{6,220}(?:\s+so\s+that\s+[^.;:\n]{4,220})?)/gi,
      /\b(as\s+an\s+[^,.;:\n]{2,80},\s*i\s+want\s+[^.;:\n]{6,220}(?:\s+so\s+that\s+[^.;:\n]{4,220})?)/gi,
      /\b(as\s+a\s+[^,.;:\n]{2,80}\s+i\s+want\s+[^.;:\n]{6,220}(?:\s+so\s+that\s+[^.;:\n]{4,220})?)/gi,
      /\b(as\s+an\s+[^,.;:\n]{2,80}\s+i\s+want\s+[^.;:\n]{6,220}(?:\s+so\s+that\s+[^.;:\n]{4,220})?)/gi,
    ];

    const matches: string[] = [];
    for (const pattern of patterns) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(normalizedSource)) !== null) {
        const raw = asString(match[1]);
        if (!raw) continue;
        const cleaned = raw.replace(/^[-*•\d.()\s]+/, '').trim();
        if (cleaned.length < 16 || cleaned.length > 360) continue;
        const normalized = titleCase(normalizeToken(cleaned));
        if (!normalized || isGenericLabel(normalized)) continue;
        matches.push(normalized);
      }
    }

    return Array.from(new Set(matches)).slice(0, 12);
  };

  // Only extract user stories from documents explicitly classified as user_story.
  // BRD / requirement / documentation items should not generate user_story nodes.
  if (normalizedItemType === 'user_story') {
    put('user_story', [
      ...extractIds(/\b(US[-_\s]*\d{1,8})\b/gi),
      ...extractPrefixed([
        /\buser\s+stor(?:y|ies)\s*[:\-]\s*([^\n]{2,280})/gi,
        /\bstory\s*[:\-]\s*([^\n]{2,280})/gi,
      ]),
      ...extractUserStoryStatements(text),
    ]);
  }

  // For user_story items, skip AC extraction here—AC will be extracted in Stage 2
  // via appendUserStoryMappingOnly() with proper story-scoping and HAS_AC edges.
  // For other items, extract via deterministic patterns.
  if (normalizedItemType !== 'user_story') {
    put('acceptance_criteria', [
      ...extractIds(/\b(AC[-_\s]*\d{1,8})\b/gi),
      ...extractPrefixed([
        /\bacceptance\s+criteri(?:a|on)\s*[:\-]\s*([^\n]{2,280})/gi,
      ]),
    ]);
  }

  put('test_case', [
    ...extractIds(/\b(TC[-_\s]*\d{1,10})\b/gi),
    ...extractPrefixed([
      /\btest\s+case\s*[:\-]\s*([^\n]{2,280})/gi,
      /\btest\s+scenario\s*[:\-]\s*([^\n]{2,280})/gi,
    ]),
  ]);

  if (normalizedItemType === 'test_case' && !(byType.get('test_case')?.length)) {
    const fallbackTestCase =
      pickMeaningfulLabel(item.externalId, item.title) ??
      `Test Case ${(item.id || 'item').slice(-6).toUpperCase()}`;
    put('test_case', [fallbackTestCase]);
  }

  put('bug', [
    ...extractIds(/\b((?:BUG|DEFECT)[-_\s]*\d{1,10})\b/gi),
    ...extractPrefixed([
      /\bdefect\s*[:\-]\s*([^\n]{2,280})/gi,
      /\bbug\s*[:\-]\s*([^\n]{2,280})/gi,
    ]),
  ]);

  put('configuration', extractPrefixed([
    /\bconfiguration\s*[:\-]\s*([^\n]{2,240})/gi,
    /\bconfig(?:uration)?\s+(?:parameter|setting)\s*[:\-]\s*([^\n]{2,240})/gi,
    /\bparameter\s*[:\-]\s*([^\n]{2,240})/gi,
  ]));

  console.debug('[KG] Extraction result for item:', item.title, '→', Object.fromEntries(
    Array.from(byType.entries()).map(([k, v]) => [k, v.slice(0, 3)])
  ));

  return byType;
}

// Node extraction types that should be skipped for user-story items when a
// baseline capability/rule/entity already exists in the graph.
const USER_STORY_ONTOLOGY_BLOCKED_TYPES = new Set<EnterpriseNodeKind>([
  'business_capability',
  'business_process',
  // 'business_rule' removed: user stories need rule nodes to create IMPLEMENTS edges
  'role',
  'entity',
  'state',
  'system_operation',
  'api',
  'configuration',
]);

// Constrained classes are assembled in Stage 2 (processConstrainedItemClass).
// Skip creating them in Stage 1 ontology extraction to prevent duplicate node
// identities (e.g., TC-ID node + description-derived test_case node).
const STAGE1_CONSTRAINED_BLOCKED_TYPES = new Set<EnterpriseNodeKind>([
  'user_story',
  'acceptance_criteria',
  'test_case',
  'bug',
]);

function appendEnterpriseOntology(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  options?: { userStoryMappingOnly?: boolean; suppressBusinessRules?: boolean },
): void {
  const extracted = extractEnterpriseNodesFromItem(item);
  const nodeIdsByType = new Map<EnterpriseNodeKind, string[]>();

  for (const [type, names] of extracted.entries()) {
    // In mapping-only mode, skip disallowed node types entirely.
    if (options?.userStoryMappingOnly && USER_STORY_ONTOLOGY_BLOCKED_TYPES.has(type)) continue;
    if (STAGE1_CONSTRAINED_BLOCKED_TYPES.has(type)) continue;
    // Skip business_rule creation for defect/test items (source policy enforcement).
    if (type === 'business_rule' && options?.suppressBusinessRules) continue;

    for (const name of names) {
      const idPrefix = nodeTypeToPrefix(type);
      // For test_case nodes, show only the canonical TC-ID as the label.
      // The descriptive name is stored in metadata.hidden for tooltips/side panels.
      if (type === 'test_case') {
        const tcIdentity = resolveTestCaseNodeIdentity({ label: name });
        pushNodeIfMissing(graph, {
          id: tcIdentity.nodeId,
          label: tcIdentity.displayLabel,
          type,
          group: ENTERPRISE_NODE_LABELS[type],
          score: 0.8,
          evidence: ['explicit-keyword-match'],
          metadata: { hidden: { title: name } },
        });
        if (!nodeIdsByType.has(type)) nodeIdsByType.set(type, []);
        nodeIdsByType.get(type)?.push(tcIdentity.nodeId);
        continue;
      }
      const nodeId = `${idPrefix}:${slugify(name)}`;
      pushNodeIfMissing(graph, {
        id: nodeId,
        label: name,
        type,
        group: ENTERPRISE_NODE_LABELS[type],
        score: 0.8,
        evidence: ['explicit-keyword-match'],
      });

      if (!nodeIdsByType.has(type)) nodeIdsByType.set(type, []);
      nodeIdsByType.get(type)?.push(nodeId);
    }
  }

  if (nodeIdsByType.size > 0) {
    console.debug('[KG] Extracted nodes from item:', item.title, Object.fromEntries(
      Array.from(nodeIdsByType.entries()).map(([type, ids]) => [type, ids])
    ));
  }

  // Create edges automatically for every rule where BOTH node types
  // were explicitly extracted from this same document chunk.
  for (const rule of ENTERPRISE_EDGE_RULES) {
    const sources = nodeIdsByType.get(rule.sourceType) ?? [];
    const targets = nodeIdsByType.get(rule.targetType) ?? [];
    if (sources.length === 0 || targets.length === 0) continue;

    const pairCount = Math.min(4, Math.max(sources.length, targets.length));
    for (let idx = 0; idx < pairCount; idx += 1) {
      const sourceId = sources[idx % sources.length];
      const targetId = targets[idx % targets.length];
      const confidence = rule.relation === 'BINDS_TO' ? 0.85 : 0.7;
      const score = calculateRelationScore(confidence, 0.9, 1, false);
      pushEdgeIfMissing(
        graph,
        sourceId,
        targetId,
        rule.relation,
        'strong',
        score,
        confidence,
        1,
        false,
        ['co-extracted-same-document'],
      );
    }
  }
}

async function appendUserStoryMappingOnly(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  projectId: string,
): Promise<void> {
  const llmStoryAc = await extractUserStoryAndAcWithLLM(item);
  const extractedFromItem = extractEnterpriseNodesFromItem(item);
  const businessCapabilityNames = Array.from(
    new Set((extractedFromItem.get('business_capability') ?? []).filter(Boolean)),
  );
  const businessRuleNames = Array.from(
    new Set((extractedFromItem.get('business_rule') ?? []).filter(Boolean)),
  );

  let storyNames = Array.from(new Set(llmStoryAc.stories)).filter(Boolean);

  // Regex fallback: when LLM returns no stories, parse "US1: Title" headings directly.
  // This handles documents whose LLM extraction failed or was rate-limited.
  if (storyNames.length === 0) {
    const rawContent = item.content ?? '';
    const fallbackStories: string[] = [];
    const usHeadingPattern = /\b(US\s*[-–]?\s*\d{1,8})\s*[:–-]\s*([^\n]{4,120})/gi;
    let fbMatch: RegExpExecArray | null;
    while ((fbMatch = usHeadingPattern.exec(rawContent)) !== null) {
      const id = (fbMatch[1] ?? '').replace(/\s+/g, '').toUpperCase();
      const titleRaw = sanitizeLabelCandidate((fbMatch[2] ?? '').trim());
      if (!titleRaw) continue;
      const normalized = titleCase(normalizeToken(titleRaw));
      if (!normalized || isGenericLabel(normalized)) continue;
      fallbackStories.push(`${id} ${normalized}`);
    }
    storyNames = Array.from(new Set(fallbackStories)).slice(0, 40);
  }

  const acceptanceCriteriaNames = Array.from(new Set(llmStoryAc.acceptanceCriteria)).filter(Boolean);

  const extractAcceptanceCriteriaFromStory = (content: string): string[] => {
    const text = content ?? '';
    if (!text.trim()) return [];

    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 220);

    const results: string[] = [];

    // 1) Given/When/Then style lines
    for (const line of lines) {
      if (!/^(given|when|then|and)\b/i.test(line)) continue;
      const cleaned = line.replace(/^[-*•\d.()\s]+/, '').trim();
      if (cleaned.length < 8 || cleaned.length > 220) continue;
      const normalized = titleCase(normalizeToken(cleaned));
      if (!normalized || isLowQualityLabel(normalized)) continue;
      results.push(normalized);
    }

    // 2) Bullet points under acceptance criteria section
    const sectionMatch = text.match(/acceptance\s+criteri(?:a|on)\s*[:\-]?([\s\S]{20,1400})/i)?.[1];
    if (sectionMatch) {
      const parts = sectionMatch
        .split(/\r?\n|(?<=\.)\s+|\s*;\s*/)
        .map((part) => part.replace(/^[-*•\d.()\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 18);

      for (const part of parts) {
        if (part.length < 8 || part.length > 240) continue;
        const normalized = titleCase(normalizeToken(part));
        if (!normalized || isLowQualityLabel(normalized)) continue;
        results.push(normalized);
      }
    }

    return Array.from(new Set(results)).slice(0, 14);
  };

  const inferBusinessRuleCandidatesFromContext = (context: string, max = 3): string[] => {
    const existingBusinessRuleNodes = graph.nodes.filter((node) => node.type === 'business_rule');
    if (existingBusinessRuleNodes.length === 0) return [];

    const contextTokens = businessRuleTokenSet(context);
    if (contextTokens.size === 0) return [];

    const scored = existingBusinessRuleNodes
      .map((node) => {
        const nodeTokens = businessRuleTokenSet(node.label);
        if (nodeTokens.size === 0) return { id: node.id, score: 0 };
        let overlap = 0;
        nodeTokens.forEach((token) => {
          if (contextTokens.has(token)) overlap += 1;
        });
        const score = overlap / nodeTokens.size;
        return { id: node.id, score };
      })
      .filter((entry) => entry.score >= 0.34)
      .sort((a, b) => b.score - a.score)
      .slice(0, max)
      .map((entry) => entry.id);

    if (scored.length > 0) return scored;

    // If there is exactly one business rule in graph, use it as deterministic fallback.
    if (existingBusinessRuleNodes.length === 1) {
      return [existingBusinessRuleNodes[0].id];
    }

    return [];
  };

  const normalizeUserStoryId = (raw: string | null | undefined): string | null => {
    const value = asString(raw);
    if (!value) return null;
    const embedded = value.match(/\b(US|STORY)[-_\s]?\d{1,8}\b/i)?.[0];
    if (embedded) {
      const token = embedded.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
      if (/^US-?\d+$/i.test(token)) return token.replace(/^US/, 'US-').replace(/^US--/, 'US-');
      if (/^STORY-?\d+$/i.test(token)) return token.replace(/^STORY/, 'US-').replace(/^US--/, 'US-');
    }
    const token = value.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
    if (/^US-?\d+$/i.test(token)) return token.replace(/^US/, 'US-').replace(/^US--/, 'US-');
    if (/^STORY-?\d+$/i.test(token)) return token.replace(/^STORY/, 'US-').replace(/^US--/, 'US-');
    return null;
  };

  const normalizeAcceptanceCriteriaId = (raw: string | null | undefined): string | null => {
    const value = asString(raw);
    if (!value) return null;
    const embedded = value.match(/\b(?:AC|ACCEPTANCE(?:[_\s-]?CRITERIA|[_\s-]?CRITERION)?)[-_\s]?\d{1,8}\b/i)?.[0];
    if (embedded) {
      const digits = embedded.match(/(\d{1,8})/)?.[1];
      if (digits) return `AC-${digits}`;
    }
    const token = value.toUpperCase().replace(/\s+/g, '').replace(/_/g, '-');
    if (/^AC-?\d+$/i.test(token)) return token.replace(/^AC/, 'AC-').replace(/^AC--/, 'AC-');
    return null;
  };

  const toShortStorySummary = (...sources: Array<string | null | undefined>): string => {
    const stop = new Set(['as', 'a', 'an', 'i', 'want', 'to', 'the', 'and', 'or', 'so', 'that', 'for', 'of', 'in', 'on', 'with']);
    for (const source of sources) {
      const raw = asString(source);
      if (!raw) continue;
      let text = raw;
      const wantMatch = text.match(/\bi\s+want\s+to\s+([^.;:\n]{6,220})/i) ?? text.match(/\bi\s+want\s+([^.;:\n]{6,220})/i);
      if (wantMatch?.[1]) text = wantMatch[1];
      text = text.replace(/\bso\s+that\b[\s\S]*/i, ' ');
      const tokens = normalizeToken(text)
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 1 && !stop.has(token));
      if (tokens.length === 0) continue;
      const picked = tokens.slice(0, Math.min(5, Math.max(2, tokens.length)));
      if (picked.length >= 2) {
        return picked.map((token) => token.charAt(0).toUpperCase() + token.slice(1)).join(' ');
      }

      const normalizedRaw = titleCase(normalizeToken(raw));
      if (normalizedRaw) {
        return normalizedRaw.split(/\s+/).slice(0, 6).join(' ');
      }
    }
    return 'Story Summary';
  };

  const storySeedsRaw = storyNames;

  const metadataRecord = (item.metadata ?? {}) as Record<string, unknown>;
  const metadataStoryIds = (() => {
    const keys = ['detectedUserStoryIds', 'detected_user_story_ids', 'userStoryIds', 'user_story_ids'];
    const out: string[] = [];
    for (const key of keys) {
      const value = metadataRecord[key];
      if (!Array.isArray(value)) continue;
      for (const token of value) {
        const canonical = normalizeUserStoryId(asString(token));
        if (canonical && !out.includes(canonical)) out.push(canonical);
      }
    }
    return out;
  })();

  const chunkIndexFromMetadata = (() => {
    const raw = metadataRecord.chunkIndex ?? metadataRecord.chunk_index;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) return parsed;
    }
    return null;
  })();

  const storySeeds: string[] = [];
  const seenStorySeedKeys = new Set<string>();
  for (const seed of storySeedsRaw) {
    const normalizedSeed = titleCase(normalizeToken(seed));
    if (!normalizedSeed || isGenericLabel(normalizedSeed)) continue;
    const key = normalizeCompact(normalizedSeed);
    if (!key || seenStorySeedKeys.has(key)) continue;
    seenStorySeedKeys.add(key);
    storySeeds.push(normalizedSeed);
  }

  type StoryRecord = {
    ordinalId: string;
    canonicalExternalId: string | null;
    label: string;
    nodeId: string;
    seed: string;
    summary: string;
  };

  const rawStoryRecords: StoryRecord[] = storySeeds.map((seed, index) => {
    const metadataCandidate = metadataStoryIds[chunkIndexFromMetadata ?? index] ?? null;
    const canonicalExternalId = normalizeUserStoryId(seed)
      ?? metadataCandidate
      ?? normalizeUserStoryId(item.externalId);
    const ordinalId = canonicalExternalId ?? `US${index + 1}`;
    const summary = toShortStorySummary(
      seed,
      item.title,
      (item.content ?? '').slice(0, 500),
    );
    const label = `${ordinalId} - ${summary}`;
    const nodeId = canonicalExternalId
      ? `${nodeTypeToPrefix('user_story')}:${slugify(canonicalExternalId)}`
      : `${nodeTypeToPrefix('user_story')}:${slugify(`${item.id}-us-${index + 1}`)}`;
    return { ordinalId, canonicalExternalId, label, nodeId, seed, summary };
  });

  const storyQualityScore = (record: StoryRecord): number => {
    const normalized = normalizeToken(record.seed).toLowerCase();
    let score = 0;
    if (/\bas\s+(a|an)\b/.test(normalized)) score += 2;
    if (/\bi\s+want\b/.test(normalized)) score += 2;
    if (/\bso\s+that\b/.test(normalized)) score += 1;
    if (record.seed.length >= 40) score += 1;
    if (record.seed.length < 16) score -= 2;
    return score;
  };

  const hasCanonicalStories = rawStoryRecords.some((record) => Boolean(record.canonicalExternalId));
  const storyRecords: StoryRecord[] = (() => {
    if (!hasCanonicalStories) return rawStoryRecords;

    // When at least one canonical US id exists, keep only canonical records and
    // collapse split fragments that share the same US id.
    const byCanonicalId = new Map<string, StoryRecord>();
    for (const record of rawStoryRecords) {
      if (!record.canonicalExternalId) continue;
      const key = record.canonicalExternalId;
      const existing = byCanonicalId.get(key);
      if (!existing || storyQualityScore(record) > storyQualityScore(existing)) {
        byCanonicalId.set(key, record);
      }
    }

    const parseOrdinal = (value: string): number => {
      const digits = value.match(/(\d{1,8})/)?.[1];
      return digits ? parseInt(digits, 10) : Number.MAX_SAFE_INTEGER;
    };

    return Array.from(byCanonicalId.values()).sort((a, b) => parseOrdinal(a.ordinalId) - parseOrdinal(b.ordinalId));
  })();

  const resolvedStoryNames = storyRecords.map((record) => record.label);

  const userStoryNodeIds: string[] = [];
  for (const record of storyRecords) {
    userStoryNodeIds.push(record.nodeId);
    pushNodeIfMissing(graph, {
      id: record.nodeId,
      label: record.label,
      type: 'user_story',
      group: ENTERPRISE_NODE_LABELS.user_story,
      score: 0.86,
      evidence: ['user-story-mapping-only'],
    });
  }

  const resolvedAcceptanceCriteria = Array.from(new Set(acceptanceCriteriaNames));

  const storyNodeByLabel = new Map<string, string>();
  storyRecords.forEach((record) => {
    const fullLabelKey = normalizeCompact(record.label);
    const seedKey = normalizeCompact(record.seed);
    const summaryKey = normalizeCompact(record.summary);
    const externalIdKey = normalizeCompact(record.canonicalExternalId);
    if (fullLabelKey) storyNodeByLabel.set(fullLabelKey, record.nodeId);
    if (seedKey) storyNodeByLabel.set(seedKey, record.nodeId);
    if (summaryKey) storyNodeByLabel.set(summaryKey, record.nodeId);
    if (externalIdKey) storyNodeByLabel.set(externalIdKey, record.nodeId);
  });

  type AcceptanceRecord = {
    nodeId: string;
    label: string;
    storyId: string;
  };

  const acceptanceRecords: AcceptanceRecord[] = [];
  const acceptanceRecordByScopedKey = new Map<string, AcceptanceRecord>();

  const addAcceptanceRecord = (
    storyId: string,
    acLabelRaw: string,
  ): AcceptanceRecord | null => {
    const acLabel = titleCase(normalizeToken(acLabelRaw)) || acLabelRaw;
    const normalizedAcKey = normalizeCompact(normalizeAcceptanceCriteriaId(acLabel) ?? acLabel);
    if (!normalizedAcKey) return null;

    const scopedKey = `${storyId}::${normalizedAcKey}`;
    const existing = acceptanceRecordByScopedKey.get(scopedKey);
    if (existing) return existing;

    const storyScope = storyId.includes(':') ? storyId.split(':').slice(1).join(':') : storyId;
    const acExternalId = normalizeAcceptanceCriteriaId(acLabel);
    const scopedSeed = acExternalId
      ? `${storyScope}-${acExternalId}`
      : `${storyScope}-${acLabel}`;
    const nodeId = `${nodeTypeToPrefix('acceptance_criteria')}:${slugify(scopedSeed)}`;

    pushNodeIfMissing(graph, {
      id: nodeId,
      label: acLabel,
      type: 'acceptance_criteria',
      group: ENTERPRISE_NODE_LABELS.acceptance_criteria,
      score: 0.84,
      evidence: ['user-story-mapping-only', 'story-scoped-ac-id'],
    });

    const record: AcceptanceRecord = { nodeId, label: acLabel, storyId };
    acceptanceRecordByScopedKey.set(scopedKey, record);
    acceptanceRecords.push(record);
    return record;
  };

  const resolvedLlmHasAcPairs = llmStoryAc.hasAcPairs
    .map((pair) => {
      const storyKey = normalizeCompact(pair.storyLabel);
      const storyId = storyKey ? (storyNodeByLabel.get(storyKey) ?? null) : null;
      const acLabel = titleCase(normalizeToken(pair.acLabel)) || pair.acLabel;
      const acKey = normalizeCompact(normalizeAcceptanceCriteriaId(acLabel) ?? acLabel);
      if (!storyId || !acLabel || !acKey) return null;
      return { storyId, acLabel, acKey };
    })
    .filter((value): value is { storyId: string; acLabel: string; acKey: string } => Boolean(value));

  if (resolvedLlmHasAcPairs.length > 0) {
    for (const pair of resolvedLlmHasAcPairs) {
      addAcceptanceRecord(pair.storyId, pair.acLabel);
    }
  }

  for (const acLabel of resolvedAcceptanceCriteria) {
    const normalizedAcKey = normalizeCompact(normalizeAcceptanceCriteriaId(acLabel) ?? acLabel);
    if (!normalizedAcKey) continue;

    const linkedStoryIds = new Set(
      resolvedLlmHasAcPairs
        .filter((pair) => pair.acKey === normalizedAcKey)
        .map((pair) => pair.storyId),
    );

    if (linkedStoryIds.size > 0) {
      for (const storyId of linkedStoryIds) {
        addAcceptanceRecord(storyId, acLabel);
      }
      continue;
    }

    const fallbackStoryIds = userStoryNodeIds.length > 0 ? userStoryNodeIds : [];
    for (const storyId of fallbackStoryIds) {
      addAcceptanceRecord(storyId, acLabel);
    }
  }

  const acceptanceNodeIds: string[] = acceptanceRecords.map((record) => record.nodeId);

  // No synthetic fallback AC node: only show LLM-extracted acceptance criteria.

  const acNodeByLabel = new Map<string, string>();
  const ambiguousAcLabelKeys = new Set<string>();
  const ambiguousAcIdKeys = new Set<string>();
  acceptanceRecords.forEach((record) => {
    const key = normalizeCompact(record.label);
    const acIdKey = normalizeCompact(normalizeAcceptanceCriteriaId(record.label));

    if (key) {
      const existing = acNodeByLabel.get(key);
      if (!existing) {
        acNodeByLabel.set(key, record.nodeId);
      } else if (existing !== record.nodeId) {
        acNodeByLabel.delete(key);
        ambiguousAcLabelKeys.add(key);
      }
    }

    if (acIdKey) {
      const existing = acNodeByLabel.get(acIdKey);
      if (!existing) {
        acNodeByLabel.set(acIdKey, record.nodeId);
      } else if (existing !== record.nodeId) {
        acNodeByLabel.delete(acIdKey);
        ambiguousAcIdKeys.add(acIdKey);
      }
    }
  });

  const llmHasAcLinks = llmStoryAc.hasAcPairs
    .map((pair) => {
      const storyKey = normalizeCompact(pair.storyLabel);
      const storyId = storyKey ? (storyNodeByLabel.get(storyKey) ?? null) : null;
      const acLabel = titleCase(normalizeToken(pair.acLabel)) || pair.acLabel;
      const acKey = normalizeCompact(normalizeAcceptanceCriteriaId(acLabel) ?? acLabel);
      if (!storyId || !acKey) return null;
      const scopedKey = `${storyId}::${acKey}`;
      const record = acceptanceRecordByScopedKey.get(scopedKey) ?? null;
      if (!record) return null;
      return { storyId, acId: record.nodeId };
    })
    .filter((value): value is { storyId: string; acId: string } => Boolean(value));

  if (llmHasAcLinks.length > 0) {
    const llmPairSet = new Set<string>();
    for (const link of llmHasAcLinks) {
      llmPairSet.add(`${link.storyId}::${link.acId}`);
      const score = calculateRelationScore(0.9, 0.9, 1, false);
      pushEdgeIfMissing(
        graph,
        link.storyId,
        link.acId,
        'HAS_AC',
        'strong',
        score,
        0.9,
        1,
        false,
        ['user-story-mapping-only', 'llm-has-ac-link'],
      );
    }

    for (const record of acceptanceRecords) {
      if (llmPairSet.has(`${record.storyId}::${record.nodeId}`)) continue;
      const score = calculateRelationScore(0.88, 0.88, 1, false);
      pushEdgeIfMissing(
        graph,
        record.storyId,
        record.nodeId,
        'HAS_AC',
        'strong',
        score,
        0.88,
        1,
        false,
        ['user-story-mapping-only', 'story-scoped-fallback'],
      );
    }
  } else {
    for (const record of acceptanceRecords) {
      const score = calculateRelationScore(0.9, 0.9, 1, false);
      pushEdgeIfMissing(
        graph,
        record.storyId,
        record.nodeId,
        'HAS_AC',
        'strong',
        score,
        0.9,
        1,
        false,
        ['user-story-mapping-only'],
      );
    }
  }

  const existingBusinessCapabilityNodes = graph.nodes.filter(
    (node) => node.type === 'business_capability',
  );
  const existingBusinessRuleNodes = graph.nodes.filter(
    (node) => node.type === 'business_rule',
  );
  const mappedBusinessCapabilityIds = new Set<string>();
  const mappedBusinessRuleIds = new Set<string>();
  const hasExplicitBusinessCapabilityEvidence = businessCapabilityNames.length > 0;
  const hasExplicitBusinessRuleEvidence = businessRuleNames.length > 0;
  const businessCapabilityCandidates = buildRelationResolverCandidates(graph, 'business_capability');
  const businessRuleCandidates = buildRelationResolverCandidates(graph, 'business_rule');
  const storyNodeIdSet = new Set(userStoryNodeIds);
  const acceptanceNodeIdSet = new Set(acceptanceNodeIds);
  const capabilityNodeIdSet = new Set(existingBusinessCapabilityNodes.map((node) => node.id));
  const ruleNodeIdSet = new Set(existingBusinessRuleNodes.map((node) => node.id));

  const llmRuleRelations = await extractUserStoryRuleRelationsWithLLM(item, {
    userStories: storyRecords.map((record) => ({ id: record.nodeId, label: record.label })),
    acceptanceCriteria: acceptanceRecords.map((record) => ({ id: record.nodeId, label: record.label })),
    businessCapabilities: existingBusinessCapabilityNodes.map((node) => ({ id: node.id, label: node.label })),
    businessRules: existingBusinessRuleNodes.map((node) => ({ id: node.id, label: node.label })),
  });

  let llmStoryCapabilityResolvedEdges = 0;
  let llmStoryCapabilityUnresolvedStoryRefs = 0;
  let llmStoryCapabilityUnresolvedCapabilityRefs = 0;
  const llmStoryCapabilityResolvedByReason: Record<'id' | 'label' | 'alias' | 'similarity', number> = {
    id: 0,
    label: 0,
    alias: 0,
    similarity: 0,
  };
  const llmStoryCapabilityUnresolvedStoryRefSamples: string[] = [];
  const llmStoryCapabilityUnresolvedCapabilityRefSamples: string[] = [];

  for (const relation of llmRuleRelations.storyToCapability) {
    const storyId =
      (relation.storyId && storyNodeIdSet.has(relation.storyId) ? relation.storyId : null)
      ?? storyNodeByLabel.get(normalizeCompact(relation.storyRef));
    if (!storyId) {
      llmStoryCapabilityUnresolvedStoryRefs += 1;
      if (relation.storyRef && llmStoryCapabilityUnresolvedStoryRefSamples.length < 5) {
        llmStoryCapabilityUnresolvedStoryRefSamples.push(relation.storyRef);
      }
      continue;
    }
    const directCapabilityId = relation.capabilityId && capabilityNodeIdSet.has(relation.capabilityId)
      ? relation.capabilityId
      : null;
    const resolved = directCapabilityId
      ? { nodeId: directCapabilityId, confidence: relation.confidence ?? 0.96, reason: 'id' as const }
      : resolveReferenceToNodeId(relation.capabilityRef, 'business_capability', businessCapabilityCandidates, projectId);
    if (!resolved.nodeId) {
      llmStoryCapabilityUnresolvedCapabilityRefs += 1;
      if (relation.capabilityRef && llmStoryCapabilityUnresolvedCapabilityRefSamples.length < 5) {
        llmStoryCapabilityUnresolvedCapabilityRefSamples.push(relation.capabilityRef);
      }
      continue;
    }
    if (resolved.reason !== 'none') {
      llmStoryCapabilityResolvedByReason[resolved.reason] += 1;
    }
    mappedBusinessCapabilityIds.add(resolved.nodeId);
    const confidence = relation.confidence ?? 0.9;
    const score = calculateRelationScore(confidence, 0.9, 1, false);
    pushEdgeIfMissing(
      graph,
      storyId,
      resolved.nodeId,
      'IMPLEMENTS',
      score >= 0.7 ? 'strong' : 'weak',
      score,
      confidence,
      1,
      false,
      ['user-story-mapping-only', 'llm-story-capability-link'],
    );
    llmStoryCapabilityResolvedEdges += 1;
  }

  let llmAcRuleResolvedEdges = 0;
  let llmAcRuleUnresolvedAcRefs = 0;
  let llmAcRuleUnresolvedRuleRefs = 0;

  for (const relation of llmRuleRelations.acToRule) {
    const acId =
      (relation.acId && acceptanceNodeIdSet.has(relation.acId) ? relation.acId : null)
      ?? (() => {
        const acKey = normalizeCompact(relation.acRef);
        if (!acKey) return null;
        if (ambiguousAcLabelKeys.has(acKey) || ambiguousAcIdKeys.has(acKey)) return null;
        return acNodeByLabel.get(acKey) ?? null;
      })();
    if (!acId) {
      llmAcRuleUnresolvedAcRefs += 1;
      continue;
    }
    const directRuleId = relation.ruleId && ruleNodeIdSet.has(relation.ruleId)
      ? relation.ruleId
      : null;
    const resolved = directRuleId
      ? { nodeId: directRuleId, confidence: relation.confidence ?? 0.96, reason: 'id' as const }
      : resolveReferenceToNodeId(relation.ruleRef, 'business_rule', businessRuleCandidates, projectId);
    if (!resolved.nodeId) {
      llmAcRuleUnresolvedRuleRefs += 1;
      continue;
    }
    mappedBusinessRuleIds.add(resolved.nodeId);
    const confidence = relation.confidence ?? 0.88;
    const score = calculateRelationScore(confidence, 0.88, 1, false);
    pushEdgeIfMissing(
      graph,
      acId,
      resolved.nodeId,
      'BINDS_TO',
      score >= 0.7 ? 'strong' : 'weak',
      score,
      confidence,
      1,
      false,
      ['user-story-mapping-only', 'llm-ac-rule-link'],
    );
    llmAcRuleResolvedEdges += 1;
  }

  // Deterministic bridge for story capability mapping:
  // UserStory -> HAS_AC -> AcceptanceCriteria -> BINDS_TO -> BusinessRule
  // and BusinessCapability -> CONSTRAINED_BY -> BusinessRule
  // therefore infer UserStory -> IMPLEMENTS -> BusinessCapability.
  const ruleIdsByAcId = new Map<string, Set<string>>();
  const capabilityIdsByRuleId = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.relationship === 'BINDS_TO') {
      const set = ruleIdsByAcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      ruleIdsByAcId.set(edge.source, set);
    }

    if (edge.relationship === 'CONSTRAINED_BY') {
      const set = capabilityIdsByRuleId.get(edge.target) ?? new Set<string>();
      set.add(edge.source);
      capabilityIdsByRuleId.set(edge.target, set);
    }
  }

  const userStoryIdSet = new Set(userStoryNodeIds);
  const acceptanceIdSet = new Set(acceptanceNodeIds);
  let derivedStoryCapabilityEdges = 0;

  for (const edge of graph.edges) {
    if (edge.relationship !== 'HAS_AC') continue;
    const storyId = edge.source;
    const acId = edge.target;
    if (!userStoryIdSet.has(storyId) || !acceptanceIdSet.has(acId)) continue;

    for (const ruleId of ruleIdsByAcId.get(acId) ?? []) {
      for (const capabilityId of capabilityIdsByRuleId.get(ruleId) ?? []) {
        const score = calculateRelationScore(0.87, 0.86, 1, false);
        pushEdgeIfMissing(
          graph,
          storyId,
          capabilityId,
          'IMPLEMENTS',
          'strong',
          score,
          0.87,
          1,
          false,
          ['user-story-mapping-only', 'derived-through-ac-rule-capability'],
        );
        mappedBusinessCapabilityIds.add(capabilityId);
        derivedStoryCapabilityEdges += 1;
      }
    }
  }

  console.info('[KG][US-MAP] relation-resolution-summary', {
    itemId: item.id,
    storyCount: storyRecords.length,
    acceptanceCount: resolvedAcceptanceCriteria.length,
    capabilityCandidateCount: businessCapabilityCandidates.length,
    ruleCandidateCount: businessRuleCandidates.length,
    llmStoryCapabilityInputCount: llmRuleRelations.storyToCapability.length,
    llmStoryCapabilityResolvedEdges,
    llmStoryCapabilityResolvedByReason,
    llmStoryCapabilityUnresolvedStoryRefs,
    llmStoryCapabilityUnresolvedCapabilityRefs,
    llmStoryCapabilityUnresolvedStoryRefSamples,
    llmStoryCapabilityUnresolvedCapabilityRefSamples,
    llmAcRuleInputCount: llmRuleRelations.acToRule.length,
    llmAcRuleResolvedEdges,
    llmAcRuleUnresolvedAcRefs,
    llmAcRuleUnresolvedRuleRefs,
    derivedStoryCapabilityEdges,
  });

  // AC->BR links are preserved, and Story->Capability comes primarily from LLM extraction
  // with deterministic bridge through AC->Rule->Capability.

  for (const businessCapabilityName of businessCapabilityNames) {
    const matched = existingBusinessCapabilityNodes.find((node) =>
      normalizeCompact(node.label) === normalizeCompact(businessCapabilityName),
    );
    if (matched) mappedBusinessCapabilityIds.add(matched.id);
  }

  for (const businessRuleName of businessRuleNames) {
    const matched = existingBusinessRuleNodes.find((node) =>
      areBusinessRuleLabelsEquivalent(node.label, businessRuleName),
    );
    if (matched) mappedBusinessRuleIds.add(matched.id);
  }

  if (mappedBusinessRuleIds.size === 0) {
    inferBusinessRuleCandidatesFromContext(
      [
        ...storyRecords.map((record) => record.seed),
        ...resolvedAcceptanceCriteria,
        item.title ?? '',
        (item.content ?? '').slice(0, 900),
      ].join(' '),
      3,
    ).forEach((id) => mappedBusinessRuleIds.add(id));
  }

  if (mappedBusinessCapabilityIds.size === 0 && existingBusinessCapabilityNodes.length > 0) {
    const scoredCapabilities = existingBusinessCapabilityNodes.map((node) => ({
      nodeId: node.id,
      tokens: new Set(normalizeToken(node.label).split(/\s+/).filter(Boolean)),
    }));

    for (const story of storyRecords) {
      const storyTokens = new Set(
        normalizeToken(`${story.seed} ${story.label}`).split(/\s+/).filter(Boolean),
      );
      const ranked = scoredCapabilities
        .map((capability) => ({
          nodeId: capability.nodeId,
          score: tokenSimilarity(storyTokens, capability.tokens),
        }))
        .sort((left, right) => right.score - left.score);

      if (ranked[0] && ranked[0].score >= 0.24) {
        mappedBusinessCapabilityIds.add(ranked[0].nodeId);
      }
    }

    if (mappedBusinessCapabilityIds.size === 0 && existingBusinessCapabilityNodes.length === 1) {
      mappedBusinessCapabilityIds.add(existingBusinessCapabilityNodes[0].id);
    }
  }

  const mappedBusinessRuleIdList = Array.from(mappedBusinessRuleIds);
  const mappedBusinessCapabilityIdList = Array.from(mappedBusinessCapabilityIds);
  let fallbackStoryCapabilityEdges = 0;

  const hasLlmAcRuleLinks = llmRuleRelations.acToRule.length > 0;
  if (!hasLlmAcRuleLinks) {
    const hasBindsToByAc = new Set(
      graph.edges
        .filter((edge) => edge.relationship === 'BINDS_TO' && acceptanceIdSet.has(edge.source))
        .map((edge) => edge.source),
    );
    for (let idx = 0; idx < acceptanceNodeIds.length; idx += 1) {
      const acId = acceptanceNodeIds[idx];
      if (hasBindsToByAc.has(acId)) continue;
      const acLabel = acceptanceRecords[idx]?.label ?? '';
      const candidates = inferBusinessRuleCandidatesFromContext(
        [acLabel, item.title ?? ''].join(' '),
        2,
      );
      const targetRules = candidates.length > 0 ? candidates : mappedBusinessRuleIdList.slice(0, 1);
      for (const businessRuleId of targetRules) {
        const confidence = 0.85;
        const score = calculateRelationScore(confidence, 0.86, 1, false);
        pushEdgeIfMissing(
          graph,
          acId,
          businessRuleId,
          'BINDS_TO',
          'strong',
          score,
          confidence,
          1,
          false,
          hasExplicitBusinessRuleEvidence
            ? ['user-story-mapping-only', 'co-extracted-same-document']
            : ['user-story-mapping-only', 'fallback-br'],
        );
      }
    }
  }

  if (mappedBusinessCapabilityIdList.length > 0) {
    const hasResolvedStoryCapabilityLinks = llmStoryCapabilityResolvedEdges > 0 || derivedStoryCapabilityEdges > 0;
    if (!hasResolvedStoryCapabilityLinks) {
      const hasImplementsByStory = new Set(
        graph.edges
          .filter((edge) => edge.relationship === 'IMPLEMENTS' && userStoryIdSet.has(edge.source))
          .map((edge) => edge.source),
      );

      for (const record of storyRecords) {
        if (hasImplementsByStory.has(record.nodeId)) continue;
        const candidates = inferBusinessRuleCandidatesFromContext(
          [record.seed, record.label, item.title ?? ''].join(' '),
          2,
        );
        const targetCapabilities = mappedBusinessCapabilityIdList.slice(0, 1);
        for (const businessCapabilityId of targetCapabilities) {
          const score = calculateRelationScore(0.88, 0.86, 1, false);
          pushEdgeIfMissing(
            graph,
            record.nodeId,
            businessCapabilityId,
            'IMPLEMENTS',
            'strong',
            score,
            0.88,
            1,
            false,
            hasExplicitBusinessCapabilityEvidence
              ? ['user-story-mapping-only', 'co-extracted-same-document']
              : ['user-story-mapping-only', 'fallback-capability'],
          );
          fallbackStoryCapabilityEdges += 1;
        }
      }
    }
  }

  const implementsByStory = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relationship !== 'IMPLEMENTS') continue;
    if (!userStoryIdSet.has(edge.source)) continue;
    const list = implementsByStory.get(edge.source) ?? [];
    list.push(edge.target);
    implementsByStory.set(edge.source, list);
  }

  const storiesWithoutImplements = storyRecords
    .filter((record) => !implementsByStory.has(record.nodeId))
    .map((record) => record.label)
    .slice(0, 10);

  console.info('[KG][US-MAP] implements-debug', {
    itemId: item.id,
    storyCount: storyRecords.length,
    storiesWithImplements: implementsByStory.size,
    storiesWithoutImplementsCount: Math.max(0, storyRecords.length - implementsByStory.size),
    storiesWithoutImplements,
    llmStoryCapabilityInputCount: llmRuleRelations.storyToCapability.length,
    llmStoryCapabilityResolvedEdges,
    derivedStoryCapabilityEdges,
    fallbackStoryCapabilityEdges,
    mappedBusinessCapabilityCount: mappedBusinessCapabilityIds.size,
    mappedBusinessCapabilityIdList,
  });
}

function appendTestCaseMappingOnlyDeterministic(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
): void {
  const extracted = extractEnterpriseNodesFromItem(item);
  const testCaseNames = extracted.get('test_case') ?? [];
  const userStoryNames = extracted.get('user_story') ?? [];
  const acceptanceNames = extracted.get('acceptance_criteria') ?? [];
  const businessRuleNames = extracted.get('business_rule') ?? [];
  const operationNames = extracted.get('system_operation') ?? [];

  const fallbackTestCase =
    pickMeaningfulLabel(item.externalId, item.title) ??
    `Test Case ${(item.id || 'item').slice(-6).toUpperCase()}`;
  const resolvedTestCases = testCaseNames.length > 0 ? testCaseNames : [fallbackTestCase];

  const testCaseNodeIds: string[] = [];
  for (const tcName of resolvedTestCases) {
    const tcIdentity = resolveTestCaseNodeIdentity({
      label: tcName,
      fallbackLabel: fallbackTestCase,
    });
    const tcId = tcIdentity.nodeId;
    testCaseNodeIds.push(tcId);
    pushTestCaseNode(graph, item, {
      id: tcId,
      label: tcIdentity.displayLabel,
      testCaseId: tcIdentity.testCaseId,
      title: tcIdentity.title,
      score: 0.86,
      evidence: ['test-case-mapping-only'],
    });
  }

  const userStoryIds = findExistingNodeIdsByType(graph, 'user_story', userStoryNames);
  const acceptanceIds = findExistingNodeIdsByType(graph, 'acceptance_criteria', acceptanceNames);
  const businessRuleIds = findExistingNodeIdsByType(graph, 'business_rule', businessRuleNames);
  const operationIds = findExistingNodeIdsByType(graph, 'system_operation', operationNames);

  for (const tcId of testCaseNodeIds) {
    for (const usId of userStoryIds) {
      const score = calculateRelationScore(0.9, 0.88, 1, false);
      pushEdgeIfMissing(graph, tcId, usId, 'TESTS', 'strong', score, 0.9, 1, false, ['test-case-mapping-only']);
    }
    for (const acId of acceptanceIds) {
      const score = calculateRelationScore(0.9, 0.88, 1, false);
      pushEdgeIfMissing(graph, tcId, acId, 'VALIDATES', 'strong', score, 0.9, 1, false, ['test-case-mapping-only']);
    }
    for (const brId of businessRuleIds) {
      const score = calculateRelationScore(0.88, 0.86, 1, false);
      pushEdgeIfMissing(graph, tcId, brId, 'PROVES_PROTECTION_OF', 'strong', score, 0.88, 1, false, ['test-case-mapping-only']);
    }
    for (const opId of operationIds) {
      const score = calculateRelationScore(0.86, 0.84, 1, false);
      pushEdgeIfMissing(graph, tcId, opId, 'TESTS_OPERATION', 'strong', score, 0.86, 1, false, ['test-case-mapping-only']);
    }
  }
}

async function appendTestCaseMappingOnly(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  projectId: string,
): Promise<void> {
  const byType = (type: EnterpriseNodeKind): Array<{ id: string; label: string }> =>
    graph.nodes
      .filter((node) => node.type === type)
      .filter((node) => !isLowQualityLabel(node.label))
      .map((node) => ({ id: node.id, label: node.label }))
      .slice(0, 120);

  const userStoryCandidates = buildRelationResolverCandidates(graph, 'user_story');
  const acceptanceCandidates = buildRelationResolverCandidates(graph, 'acceptance_criteria');
  const businessRuleCandidates = buildRelationResolverCandidates(graph, 'business_rule');
  const operationCandidates = buildRelationResolverCandidates(graph, 'system_operation');
  const userStoryCandidateIdSet = new Set(userStoryCandidates.map((candidate) => candidate.nodeId));
  const acceptanceCandidateIdSet = new Set(acceptanceCandidates.map((candidate) => candidate.nodeId));
  const businessRuleCandidateIdSet = new Set(businessRuleCandidates.map((candidate) => candidate.nodeId));
  const operationCandidateIdSet = new Set(operationCandidates.map((candidate) => candidate.nodeId));

  const structuredRows = extractStructuredTestCaseRows(item);
  const deterministic = appendStructuredTestCaseDeterministicLinks(
    graph,
    item,
    projectId,
    structuredRows,
    {
      userStoryCandidates,
      acceptanceCandidates,
      businessRuleCandidates,
      operationCandidates,
    },
  );

  const hasStructuredTestRows = structuredRows.length > 0;
  const findExistingTestCaseNodeIdByCanonicalId = (canonicalTcId: string | null | undefined): string | null => {
    const normalizedCanonical = normalizeTestCaseIdForDisplay(canonicalTcId);
    if (!normalizedCanonical) return null;

    for (const node of graph.nodes) {
      if (node.type !== 'test_case') continue;
      const metadata = getGraphNodeMetadataRecord(node);
      const nodeCanonicalId =
        normalizeTestCaseIdForDisplay(asString(metadata.testCaseId))
        ?? normalizeTestCaseIdForDisplay(node.label)
        ?? normalizeTestCaseIdForDisplay(node.id);
      if (nodeCanonicalId && nodeCanonicalId === normalizedCanonical) {
        return node.id;
      }
    }

    return null;
  };

  let hasBusinessRuleEdge = deterministic.brEdges > 0;
  const needsLlmPass =
    deterministic.testsEdges === 0 ||
    deterministic.validatesEdges === 0 ||
    deterministic.opEdges === 0 ||
    deterministic.brEdges === 0;

  const llm = needsLlmPass
    ? await extractTestCaseRelationsWithLLM(item, {
      userStories: byType('user_story'),
      acceptanceCriteria: byType('acceptance_criteria'),
      businessRules: byType('business_rule'),
      systemOperations: byType('system_operation'),
    })
    : { testCases: [] };

  let tcLlmResolvedBrEdges = 0;
  let tcLlmUnresolvedBrRefs = 0;
  let tcFallbackBrEdgesFromStoryOrAc = 0;

  // Pre-build through-story AC map for the LLM path as well.
  const acsByStoryIdLlm = new Map<string, string[]>();
  const brByStoryIdLlm = buildBusinessRuleFallbackByStory(graph);
  const brByAcIdLlm = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relationship === 'HAS_AC') {
      const list = acsByStoryIdLlm.get(edge.source) ?? [];
      list.push(edge.target);
      acsByStoryIdLlm.set(edge.source, list);
    }
    if (edge.relationship === 'BINDS_TO') {
      const list = brByAcIdLlm.get(edge.source) ?? [];
      list.push(edge.target);
      brByAcIdLlm.set(edge.source, list);
    }
  }

  for (const row of llm.testCases) {
    const tcIdentity = resolveTestCaseNodeIdentity({
      testCaseId: row.testCaseId,
      label: row.testCaseLabel,
      fallbackLabel: row.testCaseLabel,
    });
    const llmCanonicalTcId =
      normalizeTestCaseIdForDisplay(row.testCaseId)
      ?? normalizeTestCaseIdForDisplay(row.testCaseLabel)
      ?? null;

    let tcId = tcIdentity.nodeId;
    let shouldCreateLlmTestCaseNode = true;

    // Safety guard: when structured rows already exist, do not mint additional
    // test-case nodes from LLM labels. Reuse existing canonical TC-* node only.
    if (hasStructuredTestRows) {
      const existingTcNodeId = findExistingTestCaseNodeIdByCanonicalId(llmCanonicalTcId);
      if (!existingTcNodeId) {
        continue;
      }
      tcId = existingTcNodeId;
      shouldCreateLlmTestCaseNode = false;
    }

    if (shouldCreateLlmTestCaseNode) {
      pushTestCaseNode(graph, item, {
        id: tcId,
        label: tcIdentity.displayLabel,
        testCaseId: tcIdentity.testCaseId,
        title: tcIdentity.title,
        score: 0.9,
        evidence: ['test-case-mapping-llm'],
      });
    }

    const llmResolvedUsNodeIds: string[] = [];
    for (const mention of row.relations.TESTS) {
      const directNodeId = mention.targetId && userStoryCandidateIdSet.has(mention.targetId)
        ? mention.targetId
        : null;
      const resolved = directNodeId
        ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
        : resolveReferenceToNodeId(mention.ref, 'user_story', userStoryCandidates, projectId);
      const confidence = mention.confidence ?? resolved.confidence;
      if (!resolved.nodeId || confidence < 0.5) continue;
      const score = calculateRelationScore(confidence, 0.9, 1, false);
      pushEdgeIfMissing(graph, tcId, resolved.nodeId, 'TESTS', 'strong', score, confidence, 1, false, [
        'test-case-mapping-llm',
        `resolver:${resolved.reason}`,
        ...(mention.evidence ? [mention.evidence] : []),
      ]);
      llmResolvedUsNodeIds.push(resolved.nodeId);
    }

    let llmValidatesEdges = 0;
    const llmResolvedAcNodeIds: string[] = [];
    for (const mention of row.relations.VALIDATES) {
      const directNodeId = mention.targetId && acceptanceCandidateIdSet.has(mention.targetId)
        ? mention.targetId
        : null;
      const resolved = directNodeId
        ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
        : resolveReferenceToNodeId(mention.ref, 'acceptance_criteria', acceptanceCandidates, projectId);
      const confidence = mention.confidence ?? resolved.confidence;
      if (!resolved.nodeId || confidence < 0.5) continue;
      const score = calculateRelationScore(confidence, 0.9, 1, false);
      pushEdgeIfMissing(graph, tcId, resolved.nodeId, 'VALIDATES', 'strong', score, confidence, 1, false, [
        'test-case-mapping-llm',
        `resolver:${resolved.reason}`,
        ...(mention.evidence ? [mention.evidence] : []),
      ]);
      llmValidatesEdges += 1;
      llmResolvedAcNodeIds.push(resolved.nodeId);
    }

    // Through-story fallback: no resolved VALIDATES from LLM but we know the tested US.
    if (llmValidatesEdges === 0 && llmResolvedUsNodeIds.length > 0) {
      for (const usNodeId of llmResolvedUsNodeIds) {
        for (const acNodeId of acsByStoryIdLlm.get(usNodeId) ?? []) {
          const score = calculateRelationScore(0.87, 0.88, 1, false);
          pushEdgeIfMissing(graph, tcId, acNodeId, 'VALIDATES', 'strong', score, 0.87, 1, false, [
            'test-case-mapping-llm',
            'resolver:through-story',
          ]);
          llmResolvedAcNodeIds.push(acNodeId);
        }
      }
    }

    let llmBrEdges = 0;
    for (const mention of row.relations.PROVES_PROTECTION_OF) {
      const directNodeId = mention.targetId && businessRuleCandidateIdSet.has(mention.targetId)
        ? mention.targetId
        : null;
      const resolved = directNodeId
        ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
        : resolveReferenceToNodeId(mention.ref, 'business_rule', businessRuleCandidates, projectId);
      const confidence = mention.confidence ?? resolved.confidence;
      if (!resolved.nodeId || confidence < 0.5) {
        tcLlmUnresolvedBrRefs += 1;
        continue;
      }
      const score = calculateRelationScore(confidence, 0.88, 1, false);
      pushEdgeIfMissing(graph, tcId, resolved.nodeId, 'PROVES_PROTECTION_OF', 'strong', score, confidence, 1, false, [
        'test-case-mapping-llm',
        `resolver:${resolved.reason}`,
        ...(mention.evidence ? [mention.evidence] : []),
      ]);
      hasBusinessRuleEdge = true;
      llmBrEdges += 1;
      tcLlmResolvedBrEdges += 1;
    }

    if (llmBrEdges === 0) {
      const fallbackBrNodeIds = new Set<string>();
      for (const usNodeId of llmResolvedUsNodeIds) {
        for (const brNodeId of brByStoryIdLlm.get(usNodeId) ?? []) {
          fallbackBrNodeIds.add(brNodeId);
        }
      }
      for (const acNodeId of llmResolvedAcNodeIds) {
        for (const brNodeId of brByAcIdLlm.get(acNodeId) ?? []) {
          fallbackBrNodeIds.add(brNodeId);
        }
      }

      for (const brNodeId of fallbackBrNodeIds) {
        const score = calculateRelationScore(0.84, 0.86, 1, false);
        pushEdgeIfMissing(graph, tcId, brNodeId, 'PROVES_PROTECTION_OF', 'strong', score, 0.84, 1, false, [
          'test-case-mapping-llm',
          'resolver:through-linkage',
        ]);
        hasBusinessRuleEdge = true;
        tcFallbackBrEdgesFromStoryOrAc += 1;
      }
    }
    for (const mention of row.relations.TESTS_OPERATION) {
      const directNodeId = mention.targetId && operationCandidateIdSet.has(mention.targetId)
        ? mention.targetId
        : null;
      const resolved = directNodeId
        ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
        : resolveReferenceToNodeId(mention.ref, 'system_operation', operationCandidates, projectId);
      const confidence = mention.confidence ?? resolved.confidence;
      if (!resolved.nodeId || confidence < 0.5) continue;
      const score = calculateRelationScore(confidence, 0.86, 1, false);
      pushEdgeIfMissing(graph, tcId, resolved.nodeId, 'TESTS_OPERATION', 'strong', score, confidence, 1, false, [
        'test-case-mapping-llm',
        `resolver:${resolved.reason}`,
        ...(mention.evidence ? [mention.evidence] : []),
      ]);
    }
  }

  // Minimal BR-only fallback (ID-based) when LLM yielded no BR edges.
  // No regex heuristic mapping to other node types.
  if (!hasBusinessRuleEdge) {
    const extracted = extractEnterpriseNodesFromItem(item);
    const testCaseNames = extracted.get('test_case') ?? [];
    const businessRuleNames = extracted.get('business_rule') ?? [];
    const fallbackTestCase =
      pickMeaningfulLabel(item.externalId, item.title) ??
      `Test Case ${(item.id || 'item').slice(-6).toUpperCase()}`;
    const resolvedTestCases = testCaseNames.length > 0 ? testCaseNames : [fallbackTestCase];

    const businessRuleIds = findExistingNodeIdsByType(graph, 'business_rule', businessRuleNames);
    for (const tcName of resolvedTestCases) {
      const tcIdentity = resolveTestCaseNodeIdentity({
        label: tcName,
        fallbackLabel: fallbackTestCase,
      });
      const fallbackCanonicalTcId =
        normalizeTestCaseIdForDisplay(tcIdentity.testCaseId)
        ?? normalizeTestCaseIdForDisplay(tcName)
        ?? null;
      const existingFallbackTcNodeId = hasStructuredTestRows
        ? findExistingTestCaseNodeIdByCanonicalId(fallbackCanonicalTcId)
        : null;

      // When structured rows exist, never mint a new node from the BR fallback path.
      // If we can't resolve to an existing canonical TC node, skip this entry entirely
      // (both node creation and edge creation) to prevent count inflation.
      if (hasStructuredTestRows && !existingFallbackTcNodeId) {
        continue;
      }

      const tcId = existingFallbackTcNodeId ?? tcIdentity.nodeId;

      if (!existingFallbackTcNodeId) {
        pushTestCaseNode(graph, item, {
          id: tcId,
          label: tcIdentity.displayLabel,
          testCaseId: tcIdentity.testCaseId,
          title: tcIdentity.title,
          score: 0.86,
          evidence: ['test-case-mapping-fallback-br'],
        });
      }

      for (const brId of businessRuleIds) {
        const score = calculateRelationScore(0.82, 0.82, 1, false);
        pushEdgeIfMissing(
          graph,
          tcId,
          brId,
          'PROVES_PROTECTION_OF',
          'strong',
          score,
          0.82,
          1,
          false,
          ['test-case-mapping-fallback-br'],
        );
      }
    }
  }

  console.info('[KG][TC-MAP] relation-resolution-summary', {
    itemId: item.id,
    structuredRows: structuredRows.length,
    hasStructuredTestRows,
    deterministicTestsEdges: deterministic.testsEdges,
    deterministicValidatesEdges: deterministic.validatesEdges,
    deterministicScopedAcJoinEdges: deterministic.scopedAcJoinEdges,
    deterministicScopedAcJoinRows: deterministic.scopedAcJoinRows,
    deterministicBrEdges: deterministic.brEdges,
    deterministicOpEdges: deterministic.opEdges,
    llmTestCaseRows: llm.testCases.length,
    tcLlmResolvedBrEdges,
    tcLlmUnresolvedBrRefs,
    tcFallbackBrEdgesFromStoryOrAc,
    usedLlmPass: needsLlmPass,
  });
}

function appendDefectMappingOnly(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
): void {
  const extracted = extractEnterpriseNodesFromItem(item);
  const defectNames = extracted.get('bug') ?? [];
  const userStoryNames = extracted.get('user_story') ?? [];
  const businessRuleNames = extracted.get('business_rule') ?? [];
  const testCaseNames = extracted.get('test_case') ?? [];

  const fallbackDefect =
    pickMeaningfulLabel(item.externalId, item.title) ??
    `Defect ${(item.id || 'item').slice(-6).toUpperCase()}`;
  const resolvedDefects = defectNames.length > 0 ? defectNames : [fallbackDefect];

  const defectNodeIds: string[] = [];
  for (const defectName of resolvedDefects) {
    const defectId = `${nodeTypeToPrefix('bug')}:${slugify(defectName)}`;
    defectNodeIds.push(defectId);
    pushDefectNode(graph, item, {
      id: defectId,
      label: defectName,
      score: 0.86,
      evidence: ['defect-mapping-only'],
    });
  }

  const userStoryIds = findExistingNodeIdsByType(graph, 'user_story', userStoryNames);
  const businessRuleIds = findExistingNodeIdsByType(graph, 'business_rule', businessRuleNames);
  const brByStoryId = buildBusinessRuleFallbackByStory(graph);
  const testCaseIds = findExistingNodeIdsByType(graph, 'test_case', testCaseNames);

  let defectDirectBrEdges = 0;
  let defectDerivedBrEdges = 0;

  for (const defectId of defectNodeIds) {
    for (const usId of userStoryIds) {
      const score = calculateRelationScore(0.9, 0.88, 1, false);
      pushEdgeIfMissing(graph, defectId, usId, 'FOUND_IN', 'strong', score, 0.9, 1, false, ['defect-mapping-only']);
    }
    for (const brId of businessRuleIds) {
      const score = calculateRelationScore(0.88, 0.86, 1, false);
      pushEdgeIfMissing(graph, defectId, brId, 'VIOLATES', 'strong', score, 0.88, 1, false, ['defect-mapping-only']);
      defectDirectBrEdges += 1;
    }
    if (businessRuleIds.length === 0 && userStoryIds.length > 0) {
      const derivedRuleIds = new Set<string>();
      for (const usId of userStoryIds) {
        for (const brId of brByStoryId.get(usId) ?? []) {
          derivedRuleIds.add(brId);
        }
      }
      for (const brId of derivedRuleIds) {
        const score = calculateRelationScore(0.70, 0.74, 2, true);
        pushEdgeIfMissing(graph, defectId, brId, 'VIOLATES', 'weak', score, 0.70, 2, true, [
          'defect-mapping-only',
          'resolver:through-story-linkage',
        ]);
        defectDerivedBrEdges += 1;
      }
    }
    for (const tcId of testCaseIds) {
      const score = calculateRelationScore(0.86, 0.84, 1, false);
      pushEdgeIfMissing(graph, defectId, tcId, 'REVEALED_BY', 'strong', score, 0.86, 1, false, ['defect-mapping-only']);
    }
  }

  console.info('[KG][DEFECT-MAP] relation-resolution-summary', {
    itemId: item.id,
    defectCount: resolvedDefects.length,
    extractedUserStoryRefs: userStoryNames.length,
    extractedBusinessRuleRefs: businessRuleNames.length,
    extractedTestCaseRefs: testCaseNames.length,
    resolvedUserStoryIds: userStoryIds.length,
    resolvedBusinessRuleIds: businessRuleIds.length,
    resolvedTestCaseIds: testCaseIds.length,
    defectDirectBrEdges,
    defectDerivedBrEdges,
  });
}

function propagateTestCaseBusinessRuleEdgesFromAcBindings(
  graph: KnowledgeGraph,
  evidenceTag: string,
): number {
  const brByAcId = new Map<string, Set<string>>();
  const acByTcId = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.relationship === 'BINDS_TO') {
      const set = brByAcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      brByAcId.set(edge.source, set);
    }
    if (edge.relationship === 'VALIDATES') {
      const set = acByTcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      acByTcId.set(edge.source, set);
    }
  }

  let created = 0;
  for (const [tcNodeId, acNodeIds] of acByTcId.entries()) {
    for (const acNodeId of acNodeIds) {
      for (const brNodeId of brByAcId.get(acNodeId) ?? []) {
        const score = calculateRelationScore(0.84, 0.86, 1, false);
        const beforeCount = graph.edges.length;
        pushEdgeIfMissing(
          graph,
          tcNodeId,
          brNodeId,
          'PROVES_PROTECTION_OF',
          'strong',
          score,
          0.84,
          1,
          false,
          [evidenceTag, 'resolver:via-ac-binds-to'],
        );
        if (graph.edges.length > beforeCount) created += 1;
      }
    }
  }
  return created;
}

function propagateDefectBusinessRuleEdgesFromTestCaseCoverage(
  graph: KnowledgeGraph,
  evidenceTag: string,
): number {
  const brByAcId = new Map<string, Set<string>>();
  const acByTcId = new Map<string, Set<string>>();
  const brByTcId = new Map<string, Set<string>>();
  const tcByDefectId = new Map<string, Set<string>>();

  for (const edge of graph.edges) {
    if (edge.relationship === 'BINDS_TO') {
      const set = brByAcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      brByAcId.set(edge.source, set);
    }
    if (edge.relationship === 'VALIDATES') {
      const set = acByTcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      acByTcId.set(edge.source, set);
    }
    if (edge.relationship === 'PROVES_PROTECTION_OF') {
      const set = brByTcId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      brByTcId.set(edge.source, set);
    }
    if (edge.relationship === 'REVEALED_BY') {
      const set = tcByDefectId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      tcByDefectId.set(edge.source, set);
    }
  }

  for (const [tcNodeId, acNodeIds] of acByTcId.entries()) {
    const brSet = brByTcId.get(tcNodeId) ?? new Set<string>();
    for (const acNodeId of acNodeIds) {
      for (const brNodeId of brByAcId.get(acNodeId) ?? []) {
        brSet.add(brNodeId);
      }
    }
    if (brSet.size > 0) {
      brByTcId.set(tcNodeId, brSet);
    }
  }

  let created = 0;
  for (const [defectNodeId, tcNodeIds] of tcByDefectId.entries()) {
    const resolvedBrNodeIds = new Set<string>();
    for (const tcNodeId of tcNodeIds) {
      for (const brNodeId of brByTcId.get(tcNodeId) ?? []) {
        resolvedBrNodeIds.add(brNodeId);
      }
    }

    for (const brNodeId of resolvedBrNodeIds) {
      const score = calculateRelationScore(0.65, 0.70, 3, true);
      const beforeCount = graph.edges.length;
      pushEdgeIfMissing(
        graph,
        defectNodeId,
        brNodeId,
        'VIOLATES',
        'weak',
        score,
        0.65,
        3,
        true,
        [evidenceTag, 'resolver:via-revealed-tc-coverage'],
      );
      if (graph.edges.length > beforeCount) created += 1;
    }
  }

  return created;
}

async function appendStructuredDefectLinks(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  projectId: string,
): Promise<void> {
  const rows = extractStructuredDefectRows(item);
  if (rows.length === 0) return;

  const userStoryCandidates = buildRelationResolverCandidates(graph, 'user_story');
  const businessRuleCandidates = buildRelationResolverCandidates(graph, 'business_rule');
  const testCaseCandidates = buildRelationResolverCandidates(graph, 'test_case');
  const userStoryCandidateIdSet = new Set(userStoryCandidates.map((candidate) => candidate.nodeId));
  const businessRuleCandidateIdSet = new Set(businessRuleCandidates.map((candidate) => candidate.nodeId));
  const testCaseCandidateIdSet = new Set(testCaseCandidates.map((candidate) => candidate.nodeId));

  const llmDefectRelations = await extractDefectRelationsWithLLM(item, {
    defects: rows.map((row) => ({
      id: `${nodeTypeToPrefix('bug')}:${slugify((extractCanonicalDefectId(row.title) ?? row.title))}`,
      label: extractCanonicalDefectId(row.title) ?? row.title,
    })),
    userStories: userStoryCandidates.map((candidate) => ({ id: candidate.nodeId, label: candidate.label })),
    businessRules: businessRuleCandidates.map((candidate) => ({ id: candidate.nodeId, label: candidate.label })),
    testCases: testCaseCandidates.map((candidate) => ({ id: candidate.nodeId, label: candidate.label })),
  });

  const llmDefectByRef = new Map<string, LLMDefectRelationExtraction['defects'][number]>();
  for (const defectRow of llmDefectRelations.defects) {
    const key = normalizeCompact(defectRow.defectId ?? defectRow.defectRef);
    if (key) llmDefectByRef.set(key, defectRow);
  }

  const tcByCanonicalId = new Map<string, string>();
  for (const candidate of testCaseCandidates) {
    for (const canonicalId of candidate.canonicalIds) {
      tcByCanonicalId.set(canonicalId, candidate.nodeId);
    }
  }

  // Build story-level fallback maps for missing BR/TC direct refs.
  const brByStoryId = buildBusinessRuleFallbackByStory(graph);
  const acsByStoryIdDefect = new Map<string, string[]>();
  const brByAcIdDefect = new Map<string, string[]>();
  const acCandidateByNodeIdDefect = new Map<string, RelationResolverCandidate>();
  for (const candidate of buildRelationResolverCandidates(graph, 'acceptance_criteria')) {
    acCandidateByNodeIdDefect.set(candidate.nodeId, candidate);
  }
  for (const edge of graph.edges) {
    if (edge.relationship === 'HAS_AC') {
      const list = acsByStoryIdDefect.get(edge.source) ?? [];
      list.push(edge.target);
      acsByStoryIdDefect.set(edge.source, list);
    }
    if (edge.relationship === 'BINDS_TO') {
      const list = brByAcIdDefect.get(edge.source) ?? [];
      list.push(edge.target);
      brByAcIdDefect.set(edge.source, list);
    }
  }
  const tcByStoryId = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relationship === 'TESTS') {
      const list = tcByStoryId.get(edge.target) ?? [];
      list.push(edge.source);
      tcByStoryId.set(edge.target, list);
    }
  }

  for (const row of rows) {
    const canonicalDefectId =
      row.refs.defectIds
        .map((ref) => extractCanonicalDefectId(ref))
        .find((value): value is string => Boolean(value))
      ?? extractCanonicalDefectId(row.title)
      ?? row.title;
    const defectNodeId = `${nodeTypeToPrefix('bug')}:${slugify(canonicalDefectId)}`;
    const llmDefect = llmDefectByRef.get(normalizeCompact(canonicalDefectId)) ?? null;

    pushDefectNode(graph, item, {
      id: defectNodeId,
      label: canonicalDefectId,
      score: 0.92,
      evidence: ['defect-mapping-structured'],
    });

    const resolvedUsNodeIds: string[] = [];

    if (llmDefect) {
      for (const mention of llmDefect.relations.FOUND_IN) {
        const directNodeId = mention.targetId && userStoryCandidateIdSet.has(mention.targetId)
          ? mention.targetId
          : null;
        const resolved = directNodeId
          ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
          : resolveReferenceToNodeId(mention.ref, 'user_story', userStoryCandidates, projectId);
        const confidence = mention.confidence ?? resolved.confidence;
        if (!resolved.nodeId || confidence < 0.5) continue;
        const score = calculateRelationScore(confidence, 0.94, 1, false);
        pushEdgeIfMissing(graph, defectNodeId, resolved.nodeId, 'FOUND_IN', 'strong', score, confidence, 1, false, [
          'defect-mapping-llm',
          `resolver:${resolved.reason}`,
          ...(mention.evidence ? [mention.evidence] : []),
          ...(mention.evidenceLocation ? [`location:${mention.evidenceLocation}`] : []),
        ]);
        resolvedUsNodeIds.push(resolved.nodeId);
      }
    }

    for (const usRef of row.refs.usIds) {
      const resolved = resolveReferenceToNodeId(usRef, 'user_story', userStoryCandidates, projectId);
      if (!resolved.nodeId) continue;
      const score = calculateRelationScore(0.97, 0.94, 1, false);
      pushEdgeIfMissing(graph, defectNodeId, resolved.nodeId, 'FOUND_IN', 'strong', score, 0.97, 1, false, [
        'defect-mapping-structured', `resolver:${resolved.reason}`,
      ]);
      resolvedUsNodeIds.push(resolved.nodeId);
    }

    let rowDirectViolates = 0;
    let rowDerivedViolates = 0;

    if (llmDefect) {
      for (const mention of llmDefect.relations.VIOLATES) {
        const directNodeId = mention.targetId && businessRuleCandidateIdSet.has(mention.targetId)
          ? mention.targetId
          : null;
        const resolved = directNodeId
          ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
          : resolveReferenceToNodeId(mention.ref, 'business_rule', businessRuleCandidates, projectId);
        const confidence = mention.confidence ?? resolved.confidence;
        if (!resolved.nodeId || confidence < 0.5) continue;
        const score = calculateRelationScore(confidence, 0.92, 1, false);
        pushEdgeIfMissing(graph, defectNodeId, resolved.nodeId, 'VIOLATES', 'strong', score, confidence, 1, false, [
          'defect-mapping-llm',
          `resolver:${resolved.reason}`,
          ...(mention.evidence ? [mention.evidence] : []),
          ...(mention.evidenceLocation ? [`location:${mention.evidenceLocation}`] : []),
        ]);
        rowDirectViolates += 1;
      }
    }

    for (const brRef of row.refs.brIds) {
      const resolved = resolveReferenceToNodeId(brRef, 'business_rule', businessRuleCandidates, projectId);
      const canonicalBrId = Array.from(extractCanonicalEntityIds(brRef, 'business_rule'))[0]
        ?? pickMeaningfulLabel(brRef)
        ?? null;
      let resolvedBrNodeId = resolved.nodeId;
      if (!resolvedBrNodeId && canonicalBrId) {
        resolvedBrNodeId = `${nodeTypeToPrefix('business_rule')}:${slugify(canonicalBrId)}`;
        pushNodeIfMissing(graph, {
          id: resolvedBrNodeId,
          label: canonicalBrId,
          type: 'business_rule',
          group: ENTERPRISE_NODE_LABELS.business_rule,
          score: 0.84,
          evidence: ['defect-mapping-structured', 'resolver:br-fallback-node'],
        });
      }
      if (!resolvedBrNodeId) continue;
      const score = calculateRelationScore(0.95, 0.92, 1, false);
      pushEdgeIfMissing(graph, defectNodeId, resolvedBrNodeId, 'VIOLATES', 'strong', score, 0.95, 1, false, [
        'defect-mapping-structured',
        `resolver:${resolved.nodeId ? resolved.reason : 'fallback-node'}`,
      ]);
      rowDirectViolates += 1;
    }

    // Through-story augmentation for BR refs inferred from linked user stories.
    if (resolvedUsNodeIds.length > 0) {
      for (const usNodeId of resolvedUsNodeIds) {
        for (const brNodeId of brByStoryId.get(usNodeId) ?? []) {
          const score = calculateRelationScore(0.72, 0.76, 2, true);
          pushEdgeIfMissing(graph, defectNodeId, brNodeId, 'VIOLATES', 'weak', score, 0.72, 2, true, [
            'defect-mapping-structured',
            'resolver:through-story',
          ]);
          rowDerivedViolates += 1;
        }
      }
    }

    // AC-based BR derivation: resolve acIds with per-story positional matching,
    // then follow BINDS_TO to reach business rules.
    for (const acRef of row.refs.acIds) {
      const acCanonicalIds = extractCanonicalEntityIds(acRef, 'acceptance_criteria');
      const acRefCompact = normalizeCompact(acRef);
      const acPositional = acCanonicalIds.size > 0
        ? (() => { const digits = Array.from(acCanonicalIds)[0]?.match(/(\d+)$/)?.[1]; return digits ? parseInt(digits, 10) : null; })()
        : null;

      const resolvedDefectAcNodeIds = new Set<string>();

      for (const usNodeId of resolvedUsNodeIds) {
        const storyAcNodeIds = acsByStoryIdDefect.get(usNodeId) ?? [];

        for (const acNodeId of storyAcNodeIds) {
          const acCandidate = acCandidateByNodeIdDefect.get(acNodeId);
          if (!acCandidate) continue;
          const canonicalMatch = acCanonicalIds.size > 0
            ? Array.from(acCanonicalIds).some((id) => acCandidate.canonicalIds.has(id))
            : false;
          const labelMatch = Boolean(
            acRefCompact
            && (
              acCandidate.compactLabel === acRefCompact
              || acCandidate.compactLabel.includes(acRefCompact)
              || acRefCompact.includes(acCandidate.compactLabel)
            ),
          );
          if (canonicalMatch || labelMatch) {
            resolvedDefectAcNodeIds.add(acNodeId);
          }
        }

        // Per-story positional fallback: AC-2 = 2nd AC under this story.
        if (resolvedDefectAcNodeIds.size === 0 && acPositional !== null && acPositional >= 1) {
          const positionalAcNodeId = storyAcNodeIds[acPositional - 1];
          if (positionalAcNodeId) resolvedDefectAcNodeIds.add(positionalAcNodeId);
        }
      }

      for (const acNodeId of resolvedDefectAcNodeIds) {
        for (const brNodeId of brByAcIdDefect.get(acNodeId) ?? []) {
          const score = calculateRelationScore(0.68, 0.72, 3, true);
          pushEdgeIfMissing(graph, defectNodeId, brNodeId, 'VIOLATES', 'weak', score, 0.68, 3, true, [
            'defect-mapping-structured',
            'resolver:through-ac-binds-to',
          ]);
          rowDerivedViolates += 1;
        }
      }
    }

    let hasRevealedBy = false;

    if (llmDefect) {
      for (const mention of llmDefect.relations.REVEALED_BY) {
        const directNodeId = mention.targetId && testCaseCandidateIdSet.has(mention.targetId)
          ? mention.targetId
          : null;
        const resolved = directNodeId
          ? { nodeId: directNodeId, confidence: mention.confidence ?? 0.96, reason: 'id' as const }
          : resolveReferenceToNodeId(mention.ref, 'test_case', testCaseCandidates, projectId);
        const confidence = mention.confidence ?? resolved.confidence;
        if (!resolved.nodeId || confidence < 0.5) continue;
        const score = calculateRelationScore(confidence, 0.92, 1, false);
        pushEdgeIfMissing(graph, defectNodeId, resolved.nodeId, 'REVEALED_BY', 'strong', score, confidence, 1, false, [
          'defect-mapping-llm',
          `resolver:${resolved.reason}`,
          ...(mention.evidence ? [mention.evidence] : []),
          ...(mention.evidenceLocation ? [`location:${mention.evidenceLocation}`] : []),
        ]);
        hasRevealedBy = true;
      }
    }

    for (const tcRef of row.refs.tcIds) {
      const resolved = resolveReferenceToNodeId(tcRef, 'test_case', testCaseCandidates, projectId);
      const canonicalTcId = Array.from(extractCanonicalEntityIds(tcRef, 'test_case'))[0] ?? null;
      const canonicalResolvedNodeId = canonicalTcId ? (tcByCanonicalId.get(canonicalTcId) ?? null) : null;
      const tcNodeId = resolved.nodeId ?? canonicalResolvedNodeId;
      // Do not mint fallback test-case nodes from defect refs.
      // Test-case nodes should come from test-case mapping paths only
      // (structured TC rows and constrained test_case processing).
      if (!tcNodeId) continue;
      const score = calculateRelationScore(0.95, 0.92, 1, false);
      pushEdgeIfMissing(graph, defectNodeId, tcNodeId, 'REVEALED_BY', 'strong', score, 0.95, 1, false, [
        'defect-mapping-structured', `resolver:${resolved.reason}`,
      ]);
      hasRevealedBy = true;
    }

    // Through-story fallback for missing TC refs.
    if (!hasRevealedBy && resolvedUsNodeIds.length > 0) {
      for (const usNodeId of resolvedUsNodeIds) {
        for (const tcNodeId of tcByStoryId.get(usNodeId) ?? []) {
          const score = calculateRelationScore(0.86, 0.86, 1, false);
          pushEdgeIfMissing(graph, defectNodeId, tcNodeId, 'REVEALED_BY', 'strong', score, 0.86, 1, false, [
            'defect-mapping-structured',
            'resolver:through-story',
          ]);
        }
      }
    }

    console.info('[KG][DEFECT-STRUCTURED] row-resolution-summary', {
      itemId: item.id,
      defectNodeId,
      usRefs: row.refs.usIds.length,
      acRefs: row.refs.acIds.length,
      brRefs: row.refs.brIds.length,
      tcRefs: row.refs.tcIds.length,
      resolvedUsNodeIds: resolvedUsNodeIds.length,
      rowDirectViolates,
      rowDerivedViolates,
      hasViolates: rowDirectViolates + rowDerivedViolates > 0,
      hasRevealedBy,
    });
  }

  console.info('[KG][DEFECT-STRUCTURED] summary', {
    itemId: item.id,
    structuredRows: rows.length,
    businessRuleCandidates: businessRuleCandidates.length,
    userStoryCandidates: userStoryCandidates.length,
    testCaseCandidates: testCaseCandidates.length,
    llmDefectRows: llmDefectRelations.defects.length,
    llmNoMatchCount: llmDefectRelations.noMatch.length,
  });
}

/**
 * Determines if Business Rule source policy enforcement is enabled.
 * When enabled (env: NEXT_PUBLIC_ENFORCE_RULE_SOURCE_POLICY=true),
 * only enterprise_spec items can create business rule nodes.
 * Defect/test items can reference existing rules but not create new ones.
 */
function isRuleSourcePolicyEnabled(): boolean {
  const envVar = typeof window !== 'undefined' ? (window as any).NEXT_PUBLIC_ENFORCE_RULE_SOURCE_POLICY : undefined;
  // Default: true (policy is on by default in production)
  return envVar !== 'false';
}

/**
 * Determines if an item is allowed to create business rule nodes.
 * Only enterprise_spec, 'other', and items explicitly marked as requirements
 * can create rules. Defect/test items are blocked to prevent rule pollution.
 */
function shouldItemCreateBusinessRules(item: KnowledgeItem): boolean {
  if (!isRuleSourcePolicyEnabled()) {
    return true; // Policy disabled: allow all
  }

  const cls = inferExtractionClass(item);
  // Allowed sources: enterprise business documents
  const allowedClasses: ExtractionClass[] = ['enterprise_spec', 'other', 'user_story'];

  if (!allowedClasses.includes(cls)) {
    console.debug('[KG][RULE-POLICY] Blocked rule creation from disallowed source', {
      itemId: item.id,
      itemTitle: item.title,
      extractionClass: cls,
      reason: 'Defect/test items cannot create new business rules',
    });
    return false;
  }
  return true;
}

function materializeBusinessRulesFromItem(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  reason: string,
): void {
  // Gate: check if this item type is allowed to create business rules
  if (!shouldItemCreateBusinessRules(item)) {
    return; // Silently skip: policy blocks this source from creating rules
  }

  const extracted = extractEnterpriseNodesFromItem(item);
  const businessRuleNames = extracted.get('business_rule') ?? [];
  for (const businessRuleName of businessRuleNames) {
    const nodeId = `${nodeTypeToPrefix('business_rule')}:${slugify(businessRuleName)}`;
    pushNodeIfMissing(graph, {
      id: nodeId,
      label: businessRuleName,
      type: 'business_rule',
      group: ENTERPRISE_NODE_LABELS.business_rule,
      score: 0.84,
      evidence: ['constrained-rule-materialization', reason],
    });
  }
}

async function processConstrainedItemClass(
  graph: KnowledgeGraph,
  item: KnowledgeItem,
  projectId: string,
): Promise<void> {
  const cls = inferExtractionClass(item);
  if (cls === 'test_case' || cls === 'defect') {
    materializeBusinessRulesFromItem(graph, item, `class:${cls}`);
  }

  const structuredTestCaseRows = extractStructuredTestCaseRows(item);
  const structuredDefectRows = extractStructuredDefectRows(item);

  // Mixed spreadsheets can carry both row types in a single uploaded item.
  // Process each structured subtype explicitly before fallback class handling.
  if (structuredTestCaseRows.length > 0) {
    await appendTestCaseMappingOnly(graph, item, projectId);
    const propagatedTcBrEdges = propagateTestCaseBusinessRuleEdgesFromAcBindings(
      graph,
      'post-structured-testcase-pass',
    );
    if (propagatedTcBrEdges > 0) {
      console.info('[KG][TC-MAP] propagated-br-from-ac-bindings', {
        itemId: item.id,
        propagatedTcBrEdges,
      });
    }
  }
  if (structuredDefectRows.length > 0) {
    await appendStructuredDefectLinks(graph, item, projectId);
    const propagatedDefectBrEdges =
      propagateDefectBusinessRuleEdgesFromTestCaseCoverage(
        graph,
        'post-structured-defect-pass',
      );
    if (propagatedDefectBrEdges > 0) {
      console.info('[KG][DEFECT-MAP] propagated-violates-from-test-coverage', {
        itemId: item.id,
        propagatedDefectBrEdges,
      });
    }
  }

  if (cls === 'user_story') {
    // Extract available business rules from document to enable IMPLEMENTS edges
    appendEnterpriseOntology(graph, item, { userStoryMappingOnly: false });
    await appendUserStoryMappingOnly(graph, item, projectId);
    return;
  }
  if (cls === 'test_case') {
    // Already processed via structured rows above if present.
    if (structuredTestCaseRows.length === 0) {
      await appendTestCaseMappingOnly(graph, item, projectId);
      const propagatedTcBrEdges = propagateTestCaseBusinessRuleEdgesFromAcBindings(
        graph,
        'post-unstructured-testcase-pass',
      );
      if (propagatedTcBrEdges > 0) {
        console.info('[KG][TC-MAP] propagated-br-from-ac-bindings', {
          itemId: item.id,
          propagatedTcBrEdges,
        });
      }
    }
    return;
  }
  if (cls === 'defect') {
    // Materialize business rules from defect docs so VIOLATES can resolve reliably.
    materializeBusinessRulesFromItem(graph, item, 'class:defect');
    // Structured defect rows already linked above; keep deterministic fallback for
    // non-structured defect docs (txt/pdf/jira text content etc.)
    if (structuredDefectRows.length === 0) {
      appendDefectMappingOnly(graph, item);
      const propagatedDefectBrEdges =
        propagateDefectBusinessRuleEdgesFromTestCaseCoverage(
          graph,
          'post-unstructured-defect-pass',
        );
      if (propagatedDefectBrEdges > 0) {
        console.info('[KG][DEFECT-MAP] propagated-violates-from-test-coverage', {
          itemId: item.id,
          propagatedDefectBrEdges,
        });
      }
    }
    return;
  }

  // For items classified as other but carrying structured defect rows,
  // do not run broad defect text-mapping fallback.
}

function constrainedClassPriority(item: KnowledgeItem): number {
  const cls = inferExtractionClass(item);
  if (cls === 'user_story') return 0;
  if (cls === 'test_case') return 1;
  if (cls === 'defect') return 2;
  return 9;
}

function buildGraphDebugSummary(
  graph: KnowledgeGraph,
  constrainedItems: KnowledgeItem[],
): Record<string, unknown> {
  const relationTypes = new Set(['TESTS', 'VALIDATES', 'PROVES_PROTECTION_OF', 'TESTS_OPERATION']);
  const nodeTypeById = new Map<string, EnterpriseNodeKind>();
  for (const node of graph.nodes) {
    nodeTypeById.set(node.id, node.type as EnterpriseNodeKind);
  }

  const nodeTypeCounts = graph.nodes.reduce<Record<string, number>>((acc, node) => {
    acc[node.type] = (acc[node.type] ?? 0) + 1;
    return acc;
  }, {});

  const tcEdges = graph.edges.filter((edge) => relationTypes.has(edge.relationship));
  const implementsEdges = graph.edges.filter((edge) => edge.relationship === 'IMPLEMENTS');
  const violatesEdges = graph.edges.filter((edge) => edge.relationship === 'VIOLATES');
  const bindsToEdges = graph.edges.filter((edge) => edge.relationship === 'BINDS_TO');
  const constrainedByEdges = graph.edges.filter((edge) => edge.relationship === 'CONSTRAINED_BY');
  const validatesScopedStoryAcJoinEdges = graph.edges.filter(
    (edge) =>
      edge.relationship === 'VALIDATES'
      && (edge.evidence ?? []).some((token) => token === 'resolver:through-story-and-ac'),
  );

  const implementsByTargetType = implementsEdges.reduce<Record<string, number>>((acc, edge) => {
    const targetType = nodeTypeById.get(edge.target) ?? 'unknown';
    acc[targetType] = (acc[targetType] ?? 0) + 1;
    return acc;
  }, {});
  const implementsEdgeSources = implementsEdges.reduce<Record<string, number>>((acc, edge) => {
    const evidence = edge.evidence ?? [];
    const key = evidence.some((token) => token === 'llm-story-capability-link')
      ? 'llm'
      : evidence.some((token) => token === 'derived-through-ac-rule-capability')
        ? 'derived_through_rule'
        : evidence.some((token) => token === 'fallback-capability')
          ? 'fallback_capability'
          : evidence.some((token) => token === 'co-extracted-same-document')
            ? 'co_extracted_same_document'
            : 'other';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const tcEdgeCounts = tcEdges.reduce<Record<string, number>>((acc, edge) => {
    acc[edge.relationship] = (acc[edge.relationship] ?? 0) + 1;
    return acc;
  }, {});

  const tcEdgeSources = tcEdges.reduce<Record<string, number>>((acc, edge) => {
    const evidence = edge.evidence ?? [];
    const key = evidence.some((token) => token === 'resolver:through-story-and-ac')
      ? 'through_story_and_ac'
      : evidence.some((token) => token === 'resolver:through-story')
      ? 'through_story'
      : evidence.some((token) => token.includes('test-case-mapping-structured'))
        ? 'structured'
        : evidence.some((token) => token.includes('test-case-mapping-llm'))
          ? 'llm'
          : evidence.some((token) => token.includes('fallback-br'))
            ? 'fallback_br'
            : 'other';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  const violatesEdgeSources = violatesEdges.reduce<Record<string, number>>((acc, edge) => {
    const evidence = edge.evidence ?? [];
    const key = evidence.some((token) => token === 'resolver:through-ac-binds-to')
      ? 'through_ac_binds_to'
      : evidence.some((token) => token === 'resolver:through-story')
        ? 'through_story'
        : evidence.some((token) => token.includes('defect-mapping-llm'))
          ? 'llm'
          : evidence.some((token) => token.includes('defect-mapping-structured'))
            ? 'structured'
            : evidence.some((token) => token.includes('via-revealed-tc'))
              ? 'via_tc_coverage'
              : 'other';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});

  const testCaseItems = constrainedItems.filter((item) => inferExtractionClass(item) === 'test_case');
  const defectItems = constrainedItems.filter((item) => inferExtractionClass(item) === 'defect');
  const structuredRowsPerItem = testCaseItems.map((item) => ({
    id: item.id,
    title: item.title,
    rows: extractStructuredTestCaseRows(item).length,
  }));
  const structuredDefectRowsPerItem = defectItems.map((item) => ({
    id: item.id,
    title: item.title,
    rows: extractStructuredDefectRows(item).length,
  }));

  return {
    constrainedCounts: constrainedItems.reduce<Record<string, number>>((acc, item) => {
      const cls = inferExtractionClass(item);
      acc[cls] = (acc[cls] ?? 0) + 1;
      return acc;
    }, {}),
    testCaseItems: testCaseItems.length,
    defectItems: defectItems.length,
    structuredRowsTotal: structuredRowsPerItem.reduce((sum, row) => sum + row.rows, 0),
    structuredDefectRowsTotal: structuredDefectRowsPerItem.reduce((sum, row) => sum + row.rows, 0),
    structuredRowsPerItem,
    structuredDefectRowsPerItem,
    businessCapabilityNodeTotal: nodeTypeCounts.business_capability ?? 0,
    businessRuleNodeTotal: nodeTypeCounts.business_rule ?? 0,
    userStoryNodeTotal: nodeTypeCounts.user_story ?? 0,
    testCaseNodeTotal: nodeTypeCounts.test_case ?? 0,
    defectNodeTotal: nodeTypeCounts.bug ?? 0,
    implementsEdgeTotal: implementsEdges.length,
    implementsByTargetType,
    implementsEdgeSources,
    bindsToEdgeTotal: bindsToEdges.length,
    constrainedByEdgeTotal: constrainedByEdges.length,
    violatesEdgeTotal: violatesEdges.length,
    violatesEdgeSources,
    validatesScopedStoryAcJoinTotal: validatesScopedStoryAcJoinEdges.length,
    tcEdgeCounts,
    tcEdgeSources,
  };
}

async function appendEnterpriseExtractionForItems(
  graph: KnowledgeGraph,
  items: KnowledgeItem[],
  projectId: string,
  scope: string,
): Promise<void> {
  if (items.length === 0) return;

  const llmEligibleItems = items.filter((item) => {
    // Exclude test_case and defect items from LLM enterprise extraction.
    // Defects can reference existing rules but must not generate new rule nodes.
    if (normalizeContentType(item.contentType) === 'test_case') return false;
    if (inferExtractionClass(item) === 'defect') return false;
    return true;
  });
  const llmFingerprint = buildGraphFingerprint(llmEligibleItems, []);
  const extractionCacheKey = `${projectId}::extraction::${EXTRACTION_PROMPT_VERSION}::${scope}::${llmFingerprint}`;
  let llmResults = llmExtractionCache.get(extractionCacheKey);

  if (!llmResults) {
    llmResults = llmEligibleItems.length > 0
      ? await getLLMExtractionForItems(llmEligibleItems)
      : [];
    llmExtractionCache.set(extractionCacheKey, llmResults);
  }

  if (llmResults.length > 0) {
    for (const llmResult of llmResults) {
      appendLLMOntologyToGraph(graph, llmResult);
    }
  } else {
    console.warn('[Knowledge Graph] LLM extraction returned no results for scope; relying on deterministic extraction.', {
      scope,
      projectId,
      itemCount: items.length,
    });
  }

  for (const item of items) {
    appendEnterpriseOntology(graph, item, {
      suppressBusinessRules: !shouldItemCreateBusinessRules(item),
    });
  }

  attachDocumentLevelEnterpriseEdges(graph, items);
}

function attachModuleRelationships(graph: KnowledgeGraph, items: KnowledgeItem[]): void {
  // Extract module relationships from content - CRITICAL FIX for issue #3
  // Map of module name to item for reference
  const moduleToItems = new Map<string, KnowledgeItem[]>();
  
  for (const item of items) {
    const moduleName = inferModuleName(item);
    if (moduleName && !isGenericPlaceholderLabel(moduleName)) {
      if (!moduleToItems.has(moduleName)) moduleToItems.set(moduleName, []);
      moduleToItems.get(moduleName)?.push(item);
    }
  }

  const modules = Array.from(moduleToItems.keys());
  if (modules.length < 2) return; // No relationships to extract

  const moduleRegexMap = modules.map((name) => ({
    name,
    regex: new RegExp(`\\b${name.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'i'),
  }));

  // Extract relationships from item content
  for (const item of items) {
    const content = `${item.title ?? ''}\n${(item.content ?? '').slice(0, 2000)}`;
    const sourceModule = inferModuleName(item);
    if (!sourceModule || isGenericPlaceholderLabel(sourceModule)) continue;

    // Look for dependency patterns
    const dependsOnPatterns = [
      /(?:depends on|requires|uses|consumes|calls|invokes)\s+(?:the\s+)?([A-Za-z][A-Za-z\s&\/-]{2,80})\s+(?:module|service|component)/gi,
      /(?:relies on|built on|extends)\s+(?:the\s+)?([A-Za-z][A-Za-z\s&\/-]{2,80})\s+(?:module|service)/gi,
      /([A-Za-z][A-Za-z\s&\/-]{2,80})\s*(?:->|→|=>)\s*([A-Za-z][A-Za-z\s&\/-]{2,80})/gi,
      /from\s+([A-Za-z][A-Za-z\s&\/-]{2,80})\s+to\s+([A-Za-z][A-Za-z\s&\/-]{2,80})/gi,
    ];

    // Look for related/feeds patterns
    const relatedPatterns = [
      /(?:feeds into|feeds data to|provides data to|outputs to)\s+(?:the\s+)?([A-Za-z][A-Za-z\s&\/-]{2,80})\s+(?:module|service)/gi,
      /(?:receives input from|uses output from)\s+(?:the\s+)?([A-Za-z][A-Za-z\s&\/-]{2,80})\s+(?:module|service)/gi,
      /(?:related to|interacts with|communicates with|connected to)\s+(?:the\s+)?([A-Za-z][A-Za-z\s&\/-]{2,80})\s+(?:module|service)/gi,
    ];

    const inferModuleRelationType = (line: string): 'depends_on' | 'impacts' => {
      if (/\b(impact|impacts|impacted|affect|affects|influence|influences|blocks|blocked|degrade|degrades)\b/i.test(line)) {
        return 'impacts';
      }
      return 'depends_on';
    };

    // Extract dependencies
    for (const pattern of dependsOnPatterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        const targetRaw = match[2] ? match[2] : match[1];
        const targetModuleName = pickMeaningfulLabel(targetRaw);
        if (targetModuleName && modules.includes(targetModuleName)) {
          const sourceModuleId = `module:${slugify(sourceModule)}`;
          const targetModuleId = `module:${slugify(targetModuleName)}`;
          const score = calculateRelationScore(0.76, 0.72, 1, true);
          pushEdgeIfMissing(graph, sourceModuleId, targetModuleId, 'depends_on', 'strong', score, 0.76, 1, true, ['text-pattern:depends_on']);
        }
      }
    }

    // Extract related relationships
    for (const pattern of relatedPatterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        const targetModuleName = pickMeaningfulLabel(match[1]);
        if (targetModuleName && modules.includes(targetModuleName)) {
          const sourceModuleId = `module:${slugify(sourceModule)}`;
          const targetModuleId = `module:${slugify(targetModuleName)}`;
          const relationType = inferModuleRelationType(match[0]);
          const score = calculateRelationScore(0.74, 0.7, 1, true);
          pushEdgeIfMissing(graph, sourceModuleId, targetModuleId, relationType, 'strong', score, 0.74, 1, true, ['text-pattern:related']);
        }
      }
    }

    // Fallback relation extraction from flow/journey lines containing two known modules
    const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      const matched = moduleRegexMap
        .filter((entry) => entry.regex.test(line))
        .map((entry) => entry.name);
      if (matched.length < 2) continue;
      const ordered = matched.filter((value, idx) => matched.indexOf(value) === idx).slice(0, 3);
      for (let idx = 0; idx < ordered.length - 1; idx += 1) {
        const source = ordered[idx];
        const target = ordered[idx + 1];
        if (source === target) continue;
        const relationship = inferModuleRelationType(line);
        const score = calculateRelationScore(0.68, 0.62, 2, true);
        pushEdgeIfMissing(graph, `module:${slugify(source)}`, `module:${slugify(target)}`, relationship, 'weak', score, 0.68, 2, true, ['line-cooccurrence']);
      }
    }
  }

  // Deterministic fallback: if multiple modules are present and no module-module
  // edge was extracted, link modules by co-occurrence order as related_to.
  const hasModuleEdges = graph.edges.some((edge) => {
    if (!edge.source.startsWith('module:') || !edge.target.startsWith('module:')) return false;
    return edge.relationship === 'depends_on' || edge.relationship === 'impacts';
  });

  if (!hasModuleEdges) {
    const orderedModules = modules
      .slice()
      .sort((a, b) => a.localeCompare(b));
    for (let index = 0; index < orderedModules.length - 1; index += 1) {
      const source = orderedModules[index];
      const target = orderedModules[index + 1];
      const score = calculateRelationScore(0.52, 0.45, 2, true);
      pushEdgeIfMissing(graph, `module:${slugify(source)}`, `module:${slugify(target)}`, 'depends_on', 'weak', score, 0.52, 2, true, ['deterministic-fallback']);
    }
  }
}

function appendImpactHopRelations(graph: KnowledgeGraph): void {
  const nodeTypeById = new Map(graph.nodes.map((node) => [node.id, node.type]));
  const impactPattern = /^IMPACT_L(\d+)$/;
  const maxHopDepth = 3;

  const isImpactEligibleType = (value: string | undefined): value is 'business_capability' | 'business_rule' =>
    value === 'business_capability' || value === 'business_rule';

  // Build full adjacency from ALL edges (not restricted by type).
  // Use bidirectional connectivity so hop inference works even when source docs
  // expressed relations in only one directional form.
  const fullAdjacency = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (impactPattern.test(edge.relationship)) continue; // Skip existing IMPACT edges
    if (edge.source === edge.target) continue;
    if (!fullAdjacency.has(edge.source)) fullAdjacency.set(edge.source, new Set<string>());
    fullAdjacency.get(edge.source)?.add(edge.target);
    if (!fullAdjacency.has(edge.target)) fullAdjacency.set(edge.target, new Set<string>());
    fullAdjacency.get(edge.target)?.add(edge.source);
  }

  // For each eligible node, find all same-type reachable nodes via BFS through any edges.
  for (const node of graph.nodes) {
    if (!isImpactEligibleType(node.type)) continue;

    const queue: Array<{ nodeId: string; depth: number }> = [{ nodeId: node.id, depth: 0 }];
    const shortestDepth = new Map<string, number>([[node.id, 0]]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      if (current.depth >= maxHopDepth) continue;

      for (const next of fullAdjacency.get(current.nodeId) ?? []) {
        const nextDepth = current.depth + 1;
        const existingDepth = shortestDepth.get(next);
        if (existingDepth !== undefined && existingDepth <= nextDepth) continue;
        shortestDepth.set(next, nextDepth);
        queue.push({ nodeId: next, depth: nextDepth });
      }
    }

    // Create IMPACT edges only for same-type reachable nodes at distance > 1.
    for (const [targetId, hopDepth] of shortestDepth.entries()) {
      if (targetId === node.id || hopDepth <= 1) continue;

      const targetType = nodeTypeById.get(targetId);
      if (!isImpactEligibleType(targetType) || node.type !== targetType) continue;

      const relation = `IMPACT_L${hopDepth}`;
      const baseConfidence = Math.max(0.3, 0.94 - (hopDepth - 1) * 0.18);
      const evidenceStrength = Math.max(0.35, 0.9 - (hopDepth - 1) * 0.15);
      const score = calculateRelationScore(baseConfidence, evidenceStrength, hopDepth, true);

      pushEdgeIfMissing(
        graph,
        node.id,
        targetId,
        relation,
        impactLevelFromScore(score),
        score,
        baseConfidence,
        hopDepth,
        true,
        ['impact-hop-inference', `impact-type:${node.type}`],
      );
    }
  }
}

function attachProjectUmbrellaNode(graph: KnowledgeGraph, projectId: string): void {
  const normalizedProjectId = projectId.trim();
  if (!normalizedProjectId) return;

  const parentNodeId = `project:${slugify(normalizedProjectId)}`;
  pushNodeIfMissing(graph, {
    id: parentNodeId,
    label: normalizedProjectId,
    type: 'project',
    group: 'project',
    score: 1,
    metadata: {
      projectId: normalizedProjectId,
      role: 'parent',
    },
  });

  const nodeIds = Array.from(new Set(graph.nodes.map((node) => node.id)));
  for (const nodeId of nodeIds) {
    if (nodeId === parentNodeId) continue;
    pushEdgeIfMissing(
      graph,
      parentNodeId,
      nodeId,
      'IN_PROJECT',
      'weak',
      0.4,
      1,
      1,
      false,
      ['project-umbrella'],
    );
  }
}

function normalizeNodeTypeFromLLM(raw: string): EnterpriseNodeKind | null {
  const t = (raw ?? '').toLowerCase().replace(/[\s_\-]/g, '');
  const map: Record<string, EnterpriseNodeKind> = {
    businesscapability: 'business_capability',
    businesscapabilities: 'business_capability',
    businessprocess: 'business_process',
    businessprocesses: 'business_process',
    businessrule: 'business_rule',
    businessrules: 'business_rule',
    role: 'role',
    roles: 'role',
    actor: 'role',
    actors: 'role',
    persona: 'role',
    personas: 'role',
    entity: 'entity',
    entities: 'entity',
    dataobject: 'entity',
    dataentity: 'entity',
    state: 'state',
    states: 'state',
    lifecyclestate: 'state',
    lifecyclestates: 'state',
    status: 'state',
    statuses: 'state',
    systemoperation: 'system_operation',
    systemoperations: 'system_operation',
    operation: 'system_operation',
    operations: 'system_operation',
    function: 'system_operation',
    functions: 'system_operation',
    api: 'api',
    apis: 'api',
    endpoint: 'api',
    endpoints: 'api',
    restapi: 'api',
    userstory: 'user_story',
    userstories: 'user_story',
    story: 'user_story',
    stories: 'user_story',
    acceptancecriteria: 'acceptance_criteria',
    acceptancecriterion: 'acceptance_criteria',
    testcase: 'test_case',
    testcases: 'test_case',
    test: 'test_case',
    defect: 'bug',
    defects: 'bug',
    bug: 'bug',
    bugs: 'bug',
    issue: 'bug',
    issues: 'bug',
    configuration: 'configuration',
    configurations: 'configuration',
    config: 'configuration',
    parameter: 'configuration',
    setting: 'configuration',
  };
  const direct = map[t];
  if (direct) return direct;

  // Fuzzy fallback: tolerate model variations like "business_process_node",
  // "system operation action", "lifecycle status", etc.
  if (t.includes('businesscapabilit')) return 'business_capability';
  if (t.includes('businessprocess') || t.includes('workflow') || t.includes('journey')) return 'business_process';
  if (t.includes('businessrule') || t.includes('rule')) return 'business_rule';
  if (t.includes('systemoperation') || t.includes('operation') || t.includes('action')) return 'system_operation';
  if (t.includes('lifecyclestate') || t.includes('status') || t === 'state' || t === 'states') return 'state';
  if (t.includes('entity') || t.includes('dataobject') || t.includes('domainobject')) return 'entity';
  if (t.includes('role') || t.includes('actor') || t.includes('persona')) return 'role';
  if (t.includes('acceptancecriteria') || t.includes('acceptancecriterion')) return 'acceptance_criteria';
  if (t.includes('userstory')) return 'user_story';
  if (t.includes('testcase')) return 'test_case';
  if (t.includes('defect') || t.includes('bug') || t.includes('issue')) return 'bug';
  if (t.includes('config') || t.includes('setting') || t.includes('parameter')) return 'configuration';
  if (t.includes('endpoint') || t === 'api' || t === 'apis') return 'api';

  return null;
}

function isVerbLikeSystemOperationLabel(value: string): boolean {
  const normalized = normalizeToken(value).toLowerCase();
  const first = normalized.split(/\s+/).filter(Boolean)[0] ?? '';
  const strongVerbs = new Set([
    'validate', 'verify', 'extract', 'route', 'approve', 'reject', 'create', 'update',
    'delete', 'submit', 'calculate', 'generate', 'sync', 'notify', 'check', 'match',
    'score', 'classify', 'assign', 'store', 'retrieve', 'process', 'trigger', 'enforce',
    'detect', 'capture', 'transform', 'publish', 'fetch', 'authenticate', 'authorize',
    'review', 'assess', 'screen', 'monitor', 'handle', 'send', 'receive', 'resolve',
    'escalate', 'flag', 'log', 'record', 'register', 'schedule', 'parse', 'map',
    'merge', 'split', 'filter', 'aggregate', 'compute', 'analyse', 'analyze',
    'compare', 'lookup', 'search', 'index', 'cache', 'invoke', 'dispatch',
    'enrich', 'deduplicate', 'redact', 'mask', 'encrypt', 'decrypt',
  ]);
  if (strongVerbs.has(first)) return true;
  // Also accept action-noun forms anywhere in the label (e.g. "KYC Validation", "Risk Assessment")
  if (/\b(validat|verif|extract|calculat|generat|process|authenticat|authoriz|assign|route|notif|submit|approv|reject|detect|match|classif|enforc|review|assess|monitor|screen|resolv|escalat|analys|analyz|retriev|dispatch|aggregat|comput|schedul|encrypt|decrypt)/i.test(normalized)) {
    return true;
  }
  return false;
}

function isLikelyImplementationLabel(value: string): boolean {
  return /\b(screen|page|dashboard|widget|portal|ui)\b/i.test(value);
}

function isLowQualityEntityLabel(value: string): boolean {
  return /\b(dob|json|xml|csv|yaml|payload|request\s*body|response\s*body|field|attribute|property|token|header|param|parameter)\b/i.test(value);
}

function normalizeRelationLabel(raw: string | null | undefined): string {
  return (asString(raw as unknown) ?? 'RELATES_TO').toUpperCase().replace(/\s+/g, '_');
}

function appendLLMOntologyToGraph(
  graph: KnowledgeGraph,
  llmResult: LLMExtractionResult,
): void {
  const nodeIdMap = new Map<string, string>(); // LLM local id → graph node id
  const nodeTypeMap = new Map<string, EnterpriseNodeKind>(); // graph node id -> type
  const createdNodeIds = new Set<string>();

  for (const llmNode of llmResult.nodes) {
    const type = normalizeNodeTypeFromLLM(llmNode.type);
    if (!type) continue;
    // Stage 1 must not materialize constrained entities.
    // User-story scoped AC nodes are created in Stage 2 only.
    if (type === 'user_story' || type === 'acceptance_criteria' || type === 'test_case' || type === 'bug') continue;
    const rawLabel = asString(llmNode.label as unknown);
    const label = sanitizeLabelCandidate(rawLabel);
    if (!label || isLowQualityLabel(label)) continue;
    const normalizedLabel = titleCase(normalizeToken(label));
    if (!normalizedLabel) continue;

    if (type === 'business_capability' && isLikelyImplementationLabel(normalizedLabel)) continue;
    if (type === 'entity' && isLowQualityEntityLabel(normalizedLabel)) continue;
    // Keep broader SystemOperation coverage; regex supplementation and relation rules
    // will provide additional structure even for non-verb phrasing.

    const graphNodeId = `${nodeTypeToPrefix(type)}:${slugify(normalizedLabel)}`;
    nodeIdMap.set(asString(llmNode.id as unknown) ?? '', graphNodeId);
    nodeTypeMap.set(graphNodeId, type);
    createdNodeIds.add(graphNodeId);
    const confidence = typeof llmNode.confidence === 'number' ? Math.max(0, Math.min(1, llmNode.confidence)) : 0.85;
    pushNodeIfMissing(graph, {
      id: graphNodeId,
      label: normalizedLabel,
      type,
      group: ENTERPRISE_NODE_LABELS[type],
      score: confidence,
      evidence: Array.isArray(llmNode.evidence) ? llmNode.evidence : ['llm-extraction'],
    });
  }

  for (const llmEdge of llmResult.edges) {
    const sourceId = nodeIdMap.get(asString(llmEdge.source as unknown) ?? '');
    const targetId = nodeIdMap.get(asString(llmEdge.target as unknown) ?? '');
    if (!sourceId || !targetId || sourceId === targetId) continue;
    const sourceType = nodeTypeMap.get(sourceId);
    const targetType = nodeTypeMap.get(targetId);

    // Never force API if no explicit endpoint evidence exists.
    if (sourceType === 'api' || targetType === 'api') {
      const endpointLike = /^\s*(GET|POST|PUT|PATCH|DELETE)\s+\//i.test(graph.nodes.find((n) => n.id === sourceId)?.label ?? '')
        || /^\s*(GET|POST|PUT|PATCH|DELETE)\s+\//i.test(graph.nodes.find((n) => n.id === targetId)?.label ?? '');
      if (!endpointLike) continue;
    }

    const confidence = typeof llmEdge.confidence === 'number' ? Math.max(0, Math.min(1, llmEdge.confidence)) : 0.8;
    const isInferred = llmEdge.isInferred === true;
    const score = calculateRelationScore(confidence, 0.9, 1, isInferred);
    pushEdgeIfMissing(
      graph,
      sourceId,
      targetId,
      normalizeRelationLabel(llmEdge.relation),
      score >= 0.7 ? 'strong' : 'weak',
      score,
      confidence,
      1,
      isInferred,
      Array.isArray(llmEdge.evidence) ? llmEdge.evidence : ['llm-extraction'],
    );
  }

  // Do not remove dangling entities here; deterministic supplementation pass can
  // still attach them via co-extracted enterprise rules.

  // Supplemental edge pass: apply ENTERPRISE_EDGE_RULES for any co-present node pairs
  // extracted in this LLM result that the LLM didn't explicitly connect with an edge.
  // This ensures SystemOperation, BusinessProcess and State are always wired when present.
  const nodeIdsByType = new Map<EnterpriseNodeKind, string[]>();
  for (const [graphNodeId, type] of nodeTypeMap.entries()) {
    if (!createdNodeIds.has(graphNodeId)) continue;
    if (!nodeIdsByType.has(type)) nodeIdsByType.set(type, []);
    nodeIdsByType.get(type)?.push(graphNodeId);
  }

  for (const rule of ENTERPRISE_EDGE_RULES) {
    const sources = nodeIdsByType.get(rule.sourceType) ?? [];
    const targets = nodeIdsByType.get(rule.targetType) ?? [];
    if (sources.length === 0 || targets.length === 0) continue;
    const pairCount = Math.min(4, Math.max(sources.length, targets.length));
    for (let idx = 0; idx < pairCount; idx += 1) {
      const sourceId = sources[idx % sources.length];
      const targetId = targets[idx % targets.length];
      const confidence = 0.8;
      const score = calculateRelationScore(confidence, 0.8, 1, true);
      pushEdgeIfMissing(
        graph,
        sourceId,
        targetId,
        rule.relation,
        score >= 0.7 ? 'strong' : 'weak',
        score,
        confidence,
        1,
        true,
        ['supplemental-rule-co-present'],
      );
    }
  }
}

function buildKnowledgeGraph(items: KnowledgeItem[]): KnowledgeGraph {
  const graph: KnowledgeGraph = { nodes: [], edges: [] };

  for (const item of items) {
    appendEnterpriseOntology(graph, item, {
      suppressBusinessRules: !shouldItemCreateBusinessRules(item),
    });
  }

  // Enforce deterministic ordering to avoid visual jitter across refreshes
  graph.nodes.sort((a, b) => {
    const typeCmp = a.type.localeCompare(b.type);
    if (typeCmp !== 0) return typeCmp;
    const labelA = (a.label ?? a.id).toLowerCase();
    const labelB = (b.label ?? b.id).toLowerCase();
    const labelCmp = labelA.localeCompare(labelB);
    if (labelCmp !== 0) return labelCmp;
    return a.id.localeCompare(b.id);
  });

  graph.edges.sort((a, b) => {
    const srcCmp = a.source.localeCompare(b.source);
    if (srcCmp !== 0) return srcCmp;
    const tgtCmp = a.target.localeCompare(b.target);
    if (tgtCmp !== 0) return tgtCmp;
    return a.relationship.localeCompare(b.relationship);
  });

  return graph;
}

function pruneNonSpreadsheetUserStoryNodes(graph: KnowledgeGraph): void {
  const allowedStoryIds = new Set(
    graph.nodes
      .filter(
        (node) =>
          node.type === 'user_story' &&
          Array.isArray(node.evidence) &&
          node.evidence.includes('user-story-mapping-only'),
      )
      .map((node) => node.id),
  );

  graph.nodes = graph.nodes.filter((node) => {
    if (node.type !== 'user_story') return true;
    return allowedStoryIds.has(node.id);
  });

  const remainingNodeIds = new Set(graph.nodes.map((node) => node.id));
  graph.edges = graph.edges.filter(
    (edge) => remainingNodeIds.has(edge.source) && remainingNodeIds.has(edge.target),
  );
}

function pruneIsolatedBusinessRuleAndRoleNodes(graph: KnowledgeGraph): void {
  if (graph.nodes.length === 0) return;

  const degreeByNodeId = new Map<string, number>();
  for (const node of graph.nodes) {
    degreeByNodeId.set(node.id, 0);
  }

  for (const edge of graph.edges) {
    degreeByNodeId.set(edge.source, (degreeByNodeId.get(edge.source) ?? 0) + 1);
    degreeByNodeId.set(edge.target, (degreeByNodeId.get(edge.target) ?? 0) + 1);
  }

  const removedNodeIds = new Set(
    graph.nodes
      .filter((node) =>
        (node.type === 'business_rule' || node.type === 'role')
        && (degreeByNodeId.get(node.id) ?? 0) === 0,
      )
      .map((node) => node.id),
  );

  if (removedNodeIds.size === 0) return;

  graph.nodes = graph.nodes.filter((node) => !removedNodeIds.has(node.id));
  graph.edges = graph.edges.filter(
    (edge) => !removedNodeIds.has(edge.source) && !removedNodeIds.has(edge.target),
  );
}

export async function getKnowledgeGraph(
  projectId: string,
  options?: {
    forceRebuild?: boolean;
    preferSnapshotOnly?: boolean;
    onProgress?: (stage: string, percent: number) => void;
  },
): Promise<KnowledgeGraph> {
  const forceRebuild = options?.forceRebuild === true;
  const preferSnapshotOnly = options?.preferSnapshotOnly === true;
  const onProgress = options?.onProgress;
  const report = (stage: string, percent: number) => {
    try {
      onProgress?.(stage, percent);
    } catch {
      // Progress display must never break the graph build.
    }
  };

  report('Fetching documents and trace links', 5);
  const [itemsResponse, links] = await Promise.all([
    listItems(projectId, { limit: 1000 }),
    getTraceLinks(projectId),
  ]);
  const items = itemsResponse.items;
  const ruleSelectionSourceItems = items.filter((item) => shouldItemCreateBusinessRules(item));
  report('Selecting business rules', 16);
  const llmBusinessRuleSelections = await getLLMBusinessRuleLineSelections(projectId, ruleSelectionSourceItems);
  const itemsWithRuleSelections = applyBusinessRuleLineSelectionsToItems(items, llmBusinessRuleSelections);
  // Process ALL items for business capability extraction, not just enterprise_spec,
  // to ensure capabilities from all document sections are captured.
  // This fixes the issue where early sections were being filtered out.
  const baselineSeedItems = itemsWithRuleSelections;
  const enterpriseSpecItems = itemsWithRuleSelections.filter(
    (item) => inferExtractionClass(item) === 'enterprise_spec',
  );
  const preMergedForConstrained = mergeUserStoryChunkItems(itemsWithRuleSelections);
  const constrainedItemsRaw = preMergedForConstrained.filter((item) => {
    const cls = inferExtractionClass(item);
    return cls === 'user_story' || cls === 'test_case' || cls === 'defect';
  });
  const constrainedItems = constrainedItemsRaw
    .slice()
    .sort((left, right) => constrainedClassPriority(left) - constrainedClassPriority(right));

  const graphFingerprint = buildGraphFingerprint(itemsWithRuleSelections, links);
  const graphCacheKey = `${projectId}::${GRAPH_BUILD_VERSION}::${EXTRACTION_PROMPT_VERSION}::${graphFingerprint}`;
  
  // Deduplication: if a build is already in progress for this fingerprint, reuse it
  // This prevents 3x concurrent graph builds+saves when useEffect fires multiple times
  const buildKey = graphCacheKey;
  const inProgressBuild = buildInProgress.get(buildKey);
  if (inProgressBuild) {
    console.warn('[KnowledgeGraph] source=deduped-build-in-progress', {
      projectId,
      graphCacheKey,
      graphFingerprint,
    });
    return inProgressBuild;
  }
  
  const cachedGraph = !forceRebuild ? graphBuildCache.get(graphCacheKey) : undefined;
  if (cachedGraph) {
    console.warn('[KnowledgeGraph] source=memory-cache', {
      projectId,
      graphCacheKey,
      graphFingerprint,
      graphVersion: `${GRAPH_BUILD_VERSION}:${EXTRACTION_PROMPT_VERSION}`,
      nodeCount: cachedGraph.nodes.length,
      edgeCount: cachedGraph.edges.length,
    });
    return cachedGraph;
  }

  if (forceRebuild) {
    console.warn('[KnowledgeGraph] source=force-local-build (bypass-cache)', {
      projectId,
      graphCacheKey,
      graphFingerprint,
      graphVersion: `${GRAPH_BUILD_VERSION}:${EXTRACTION_PROMPT_VERSION}`,
    });
  }

  // Wrap the build in a promise to deduplicate concurrent requests
  const buildPromise = (async () => {
    // Resolver aliases are graph-shape dependent. Clear per-project aliases before
    // any fresh build/snapshot hydration so old AC/US mappings cannot leak across builds.
    relationAliasCache.delete(projectId);

    if (!forceRebuild) {
      try {
        report('Checking for a saved graph snapshot', 20);
        const snapshot = await apiGet<ProjectGraphSnapshotResponse>(`/projects/${projectId}/knowledge-graph`);
        const expectedSchemaVersion = `${GRAPH_BUILD_VERSION}:${EXTRACTION_PROMPT_VERSION}`;
        if (
          snapshot.enabled &&
          snapshot.found &&
          snapshot.graph &&
          snapshot.fingerprint === graphFingerprint &&
          snapshot.schemaVersion === expectedSchemaVersion
        ) {
          console.warn('[KnowledgeGraph] source=backend-snapshot', {
            projectId,
            graphFingerprint,
            expectedSchemaVersion,
            snapshotSchemaVersion: snapshot.schemaVersion,
            nodeCount: snapshot.graph.nodes.length,
            edgeCount: snapshot.graph.edges.length,
          });
          graphBuildCache.set(graphCacheKey, snapshot.graph);
          report('Graph ready', 100);
          return snapshot.graph;
        }

        console.warn('[KnowledgeGraph] source=local-build (snapshot-miss)', {
          projectId,
          graphFingerprint,
          expectedSchemaVersion,
          snapshotFound: snapshot.found,
          snapshotFingerprint: snapshot.fingerprint,
          snapshotSchemaVersion: snapshot.schemaVersion,
        });

        if (preferSnapshotOnly) {
          console.warn('[KnowledgeGraph] source=snapshot-only-skip-local-build', {
            projectId,
            graphFingerprint,
            expectedSchemaVersion,
          });
          return { nodes: [], edges: [] };
        }
      } catch (error) {
        console.warn('[KnowledgeGraph] backend snapshot lookup failed, falling back to local graph build.', {
          projectId,
          error,
        });

        if (preferSnapshotOnly) {
          console.warn('[KnowledgeGraph] source=snapshot-only-on-error', {
            projectId,
            graphFingerprint,
            error,
          });
          return { nodes: [], edges: [] };
        }
      }
    }

    const graph: KnowledgeGraph = { nodes: [], edges: [] };
    console.warn('[KnowledgeGraph] source=local-build (started)', {
      projectId,
      graphFingerprint,
      graphVersion: `${GRAPH_BUILD_VERSION}:${EXTRACTION_PROMPT_VERSION}`,
      itemCount: itemsWithRuleSelections.length,
      llmRuleSelectionItemCount: llmBusinessRuleSelections.size,
    });

  // Stage 1: Build baseline enterprise ontology from enterprise specs and other non-constrained docs.
  report('Extracting entities and capabilities from documents', 32);
  await appendEnterpriseExtractionForItems(
    graph,
    baselineSeedItems,
    projectId,
    'base-enterprise-spec',
  );

  const hasEnterpriseBaseline = graph.nodes.some(
    (node) =>
      node.type === 'business_capability' ||
      node.type === 'business_rule' ||
      node.type === 'entity' ||
      node.type === 'role',
  );

  console.info('[KnowledgeGraph] constrained-item processing mode', {
    projectId,
    baselineSeedCount: baselineSeedItems.length,
    enterpriseSpecCount: enterpriseSpecItems.length,
    preMergedCount: preMergedForConstrained.length,
    constrainedCount: constrainedItems.length,
    hasEnterpriseBaseline,
  });

  if (constrainedItems.length > 0) {
    // Stage 2: Constrained classes must only map within their allowed relation families.
    // If no enterprise baseline exists, constrained classes can only contribute their own nodes.
    for (const [constrainedIndex, item] of constrainedItems.entries()) {
      report(
        `Mapping relationships (${constrainedIndex + 1}/${constrainedItems.length})`,
        56 + Math.round((constrainedIndex / constrainedItems.length) * 20),
      );
      const cls = inferExtractionClass(item);
      if (!hasEnterpriseBaseline && cls !== 'user_story') {
        // Without baseline, test case/defect can only materialize their own node identity.
        await processConstrainedItemClass(graph, item, projectId);
        continue;
      }
      await processConstrainedItemClass(graph, item, projectId);
    }
  }

  pruneNonSpreadsheetUserStoryNodes(graph);
  pruneIsolatedBusinessRuleAndRoleNodes(graph);

  attachTraceLinks(graph, links);
  report('Linking related concepts', 78);
  await appendIntraTypeRelationsWithLLM(graph, itemsWithRuleSelections);
  appendImpactHopRelations(graph);
  attachProjectUmbrellaNode(graph, projectId);

  report('Deduplicating capabilities', 86);
  const capabilityCanonicalMap = await getLLMCapabilityCanonicalMap(projectId, graph);
  const mergedCapabilityCount = applyLLMCapabilityDedupMappings(graph, capabilityCanonicalMap);
  if (mergedCapabilityCount > 0) {
    console.info('[KnowledgeGraph] applied llm-assisted capability dedup', {
      projectId,
      mergedCapabilityCount,
      mappingCount: capabilityCanonicalMap.size,
    });
  }

  const postPassTcBrEdges = propagateTestCaseBusinessRuleEdgesFromAcBindings(
    graph,
    'post-assembly-global-pass',
  );
  const postPassDefectBrEdges = propagateDefectBusinessRuleEdgesFromTestCaseCoverage(
    graph,
    'post-assembly-global-pass',
  );
  if (postPassTcBrEdges > 0 || postPassDefectBrEdges > 0) {
    console.info('[KnowledgeGraph] propagated-business-rule-relations', {
      projectId,
      postPassTcBrEdges,
      postPassDefectBrEdges,
    });
  }

  // Deterministic ordering
  report('Assembling and saving the graph', 93);
  graph.nodes.sort((a, b) => {
    const typeCmp = a.type.localeCompare(b.type);
    if (typeCmp !== 0) return typeCmp;
    return (a.label ?? a.id).toLowerCase().localeCompare((b.label ?? b.id).toLowerCase());
  });
  graph.edges.sort((a, b) => {
    const srcCmp = a.source.localeCompare(b.source);
    if (srcCmp !== 0) return srcCmp;
    const tgtCmp = a.target.localeCompare(b.target);
    if (tgtCmp !== 0) return tgtCmp;
    return a.relationship.localeCompare(b.relationship);
  });

  const nodeCounts = graph.nodes.reduce<Record<string, number>>((acc, node) => {
    acc[node.type] = (acc[node.type] ?? 0) + 1;
    return acc;
  }, {});
  const relationCounts = graph.edges.reduce<Record<string, number>>((acc, edge) => {
    acc[edge.relationship] = (acc[edge.relationship] ?? 0) + 1;
    return acc;
  }, {});
  const debugSummary = buildGraphDebugSummary(graph, constrainedItems);
  console.info('[KnowledgeGraph] assembled counts', {
    projectId,
    nodeCounts,
    ruleNodeCount: nodeCounts.business_rule ?? 0,
    relationCounts,
    constrainedBy: relationCounts.CONSTRAINED_BY ?? 0,
    appliesTo: relationCounts.APPLIES_TO ?? 0,
    affects: relationCounts.AFFECTS ?? 0,
    totalNodes: graph.nodes.length,
    totalEdges: graph.edges.length,
    mergedCapabilityCount,
    debugSummary,
  });

  (graph as KnowledgeGraph & { debugSummary?: Record<string, unknown> }).debugSummary = debugSummary;

  graphBuildCache.set(graphCacheKey, graph);
  const snapshotPersistKey = `${projectId}::${graphFingerprint}`;

  try {
    if (!persistedSnapshotFingerprints.has(snapshotPersistKey)) {
      await apiPut(`/projects/${projectId}/knowledge-graph`, {
        fingerprint: graphFingerprint,
        source: 'frontend-build',
        schemaVersion: `${GRAPH_BUILD_VERSION}:${EXTRACTION_PROMPT_VERSION}`,
        graph,
      });
      persistedSnapshotFingerprints.add(snapshotPersistKey);
    } else {
      console.warn('[KnowledgeGraph] source=snapshot-save-deduped', {
        projectId,
        graphFingerprint,
      });
    }
  } catch (error) {
    console.warn('[KnowledgeGraph] backend snapshot save failed; continuing with in-memory graph.', {
      projectId,
      error,
    });
  }

  report('Graph ready', 100);
  return graph;
  })().finally(() => {
    buildInProgress.delete(buildKey);
  });

  buildInProgress.set(buildKey, buildPromise);
  return buildPromise;
}

// ── Export all ────────────────────────────────────────────────────

export const knowledgeApi = {
  checkHealth,
  // Projects
  listProjects,
  getProject,
  getProjectStats,
  createProject,
  deleteProject,
  // Connectors
  listConnectors,
  createConnector,
  updateConnector,
  syncConnector,
  deleteConnector,
  testConnection,
  uploadFile,
  crawlUrls,
  // Knowledge
  ingestContent,
  retrieveContent,
  searchContent,
  // Traceability
  getTraceLinks,
  getTraceabilityMatrix,
  getCoverageMetrics,
  getCoverageGaps,
  getImpactAnalysis,
  getKnowledgeGraph,
  // Feedback
  submitFeedback,
  getFeedbackStats,
};
