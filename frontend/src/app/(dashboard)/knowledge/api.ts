/**
 * ZenseAI.QI Knowledge Base — API Client
 *
 * All KB operations go through the ZenseAI.QI backend proxy
 * (`/api/kb/proxy/...` for JSON, `/api/kb/upload-proxy/...` for multipart).
 * The backend injects the tenant's embedding integration server-side, so the
 * browser never sends raw embedding API keys.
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
  KnowledgeItem,
} from './types';
import { apiGet, apiPost } from '@/lib/apiClient';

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
    const response = await fetch(url, {
      ...options,
      credentials: 'include',
      headers: authHeaders({
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
      }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: 'Unknown error' }));
      throw new Error(error.detail || error.message || `HTTP ${response.status}`);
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
}

export async function uploadFile(
  projectId: string,
  file: File
): Promise<UploadResult> {
  const formData = new FormData();
  formData.append('file', file);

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
  };
}

// ── URL Crawl ─────────────────────────────────────────────────────

export async function crawlUrls(
  projectId: string,
  urls: string[],
  options?: { maxDepth?: number; maxPages?: number }
): Promise<{ success: boolean; itemsCrawled: number }> {
  return fetchApi(`/api/connectors/crawl/${projectId}`, {
    method: 'POST',
    body: JSON.stringify({
      urls,
      max_depth: options?.maxDepth ?? 1,
      max_pages: options?.maxPages ?? 10,
    }),
  });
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
  /\b(?:doc|document|pdf|specification|requirements?)\b/gi,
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
  const raw = content.slice(0, 7000);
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
    const entry = row as { id?: unknown; module?: unknown; components?: unknown };
    if (typeof entry.id !== 'string' || entry.id.trim().length === 0) continue;

    const moduleCandidate = pickPrimaryModuleCandidate(
      typeof entry.module === 'string' ? entry.module : null,
    );
    const componentCandidates = Array.isArray(entry.components)
      ? dedupeComponentLabels(
          entry.components
            .filter((value): value is string => typeof value === 'string')
            .map((value) => canonicalizeComponentLabel(value))
            .filter((value): value is string => Boolean(value)),
        )
      : [];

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
const graphBuildCache = new Map<string, KnowledgeGraph>();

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
  const MAX_ATTEMPTS = 2;
  const lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const result = await apiPost<{ content: string }>('/llm/complete', {
        temperature: 0,
        maxTokens: 900,
        messages: [
          {
            role: 'system',
            content:
              'You are a Senior Enterprise Solution Architect and Knowledge Graph Extraction Specialist. Return STRICT JSON only — no markdown, no prose, no comments.\n\n'
              + 'Output schema: {"items":[{"id":"string","module":"string","components":["string"]}]}. Include only ids present in input.\n\n'
              + 'DEFINITIONS:\n'
              + '- Module = a business capability or functional area that can own workflows and components.\n'
              + '- Component = a concrete UI/service/sub-process/data-handling part inside a module.\n\n'
              + 'ALTERNATE TERMS TO TREAT AS MODULE SIGNALS:\n'
              + '- functional area, domain area, capability, feature area, process area, sub-domain, journey stage.\n\n'
              + 'ALTERNATE TERMS TO TREAT AS COMPONENT SIGNALS:\n'
              + '- screen, page, form, panel, widget, service, engine, adapter, API, handler, processor, sub-process, step.\n\n'
              + 'DOCUMENT-TYPE SCANNING GUIDANCE:\n'
              + '- For BRD/FRD/Solution Design docs, modules are most likely in: Scope, Functional Overview, Business Capabilities, Feature List, Domain Model, Process Overview.\n'
              + '- Components are most likely in: Module Details, UI/Screens, Technical Components, Service Design, API/Integration, Data Flow, Sequence/Workflow sections.\n'
              + '- For User Journey / Process docs, derive modules from major journey phases and derive components from steps/sub-steps/screens/services inside each phase.\n\n'
              + 'EXTRACTION RULES:\n'
              + '- Respect scope: if In Scope / Out of Scope exists, include only In Scope entities.\n'
              + '- Use nearest local context to map components to the correct module.\n'
              + '- If multiple module names are variants of same concept, canonicalize to one concise business name.\n'
              + '- Remove status/metadata/noise labels (e.g., In Progress, validation, max size, status values).\n'
              + '- Use flow/journey context to disambiguate: infer likely module-to-module and component-to-component relationships from upstream/downstream language, then use those relationships only to pick the right module/component names.\n'
              + '- Do not invent entities not grounded in input text.\n'
              + '- If uncertain, keep best grounded candidate and avoid generic placeholders like System/Application/Module/Component.\n',
          },
          {
            role: 'user',
            content: `Normalize module/component labels for these items. Apply scope-aware extraction (In Scope include, Out of Scope exclude), document-type hints, and flow-aware disambiguation for module/component naming. Keep meaning exact and avoid generic terms: ${JSON.stringify(payload)}`,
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

  console.warn('[Knowledge Graph] LLM normalization batch failed after retries.', {
    attempts: MAX_ATTEMPTS,
    detail: lastErrors,
  });
  return [];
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
  const itemFingerprint = items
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

  const linkFingerprint = links
    .map((link) => [
      link.sourceId,
      link.targetId,
      link.relationshipType,
      link.confidence,
    ].join('|'))
    .join('||');

  return `${itemFingerprint}::${linkFingerprint}`;
}

export function invalidateKnowledgeGraphCaches(projectId?: string): void {
  if (!projectId) {
    llmNormalizationCache.clear();
    graphBuildCache.clear();
    return;
  }

  for (const key of Array.from(llmNormalizationCache.keys())) {
    if (key.startsWith(`${projectId}::`)) llmNormalizationCache.delete(key);
  }
  for (const key of Array.from(graphBuildCache.keys())) {
    if (key.startsWith(`${projectId}::`)) graphBuildCache.delete(key);
  }
}

function pushNodeIfMissing(graph: KnowledgeGraph, node: KnowledgeGraph['nodes'][number]): void {
  if (graph.nodes.some((existing) => existing.id === node.id)) return;
  graph.nodes.push(node);
}

function pushEdgeIfMissing(
  graph: KnowledgeGraph,
  source: string,
  target: string,
  relationship: string,
  strength?: 'strong' | 'weak',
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
  graph.edges.push({ source, target, relationship, strength });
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
      return 'test_scenario';
    case 'test_data':
      return 'test_data';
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
  if (/(epic|feature|requirement)/.test(issueType)) {
    return 'requirement';
  }

  const externalToken = normalizeToken(item.externalId ?? '').replace(/\s+/g, '');
  if (/^tc[-_]?\d+/.test(externalToken)) return 'test_case';
  if (/^(bug|defect)[-_]?\d+/.test(externalToken)) return 'bug';
  if (/^(us|story)[-_]?\d+/.test(externalToken)) return 'user_story';
  if (/^req[-_]?\d+/.test(externalToken)) return 'requirement';

  const title = normalizeToken(item.title ?? '');
  const external = normalizeToken(item.externalId ?? '');
  const content = normalizeToken((item.content ?? '').slice(0, 600));
  const blob = `${title} ${external} ${content}`;

  if (/\b(tc\s*\d+|test\s*case|test\s*scenario|qa\s*test|uat\s*test|test\s*suite)\b/.test(blob)) {
    return 'test_case';
  }
  if (/\b(bug\s*\d+|defect\s*\d+|defect|bug|issue\s*id|production\s*issue|jira\s*bug)\b/.test(blob)) {
    return 'bug';
  }
  return normalized;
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
  });

  for (const extraModule of moduleCandidates.slice(1)) {
    const extraModuleId = `module:${slugify(extraModule)}`;
    pushNodeIfMissing(graph, {
      id: extraModuleId,
      label: extraModule,
      type: 'module',
      group: 'module',
    });
    pushEdgeIfMissing(graph, moduleId, extraModuleId, 'depends_on', 'weak');
  }

  const relationStrength = inferRelationStrength(item);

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
    });

    pushEdgeIfMissing(graph, moduleId, componentId, 'contains', relationStrength);
    pushEdgeIfMissing(graph, componentId, item.id, 'maps_to', relationStrength);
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
    pushEdgeIfMissing(graph, link.sourceId, link.targetId, 'trace_link');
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
      pushEdgeIfMissing(graph, source.id, target.id, relation);
    }
  }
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
          pushEdgeIfMissing(graph, sourceModuleId, targetModuleId, 'depends_on');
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
          pushEdgeIfMissing(graph, sourceModuleId, targetModuleId, inferModuleRelationType(match[0]));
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
        pushEdgeIfMissing(graph, `module:${slugify(source)}`, `module:${slugify(target)}`, relationship);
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
      pushEdgeIfMissing(graph, `module:${slugify(source)}`, `module:${slugify(target)}`, 'depends_on', 'weak');
    }
  }
}

function buildKnowledgeGraph(
  items: KnowledgeItem[],
  links: TraceLink[],
  llmLabels?: Map<string, LabelNormalization>,
): KnowledgeGraph {
  const graph: KnowledgeGraph = { nodes: [], edges: [] };

  const groupedByComponent = new Map<string, KnowledgeItem[]>();

  for (const item of items) {
    const normalizedContentType = inferContentTypeFromItem(item);
    ensureArtifactNode(graph, item.id, resolveArtifactLabel(item), normalizedContentType);
    const graphNode = graph.nodes.find((node) => node.id === item.id);
    if (graphNode) {
      graphNode.group = typeof item.agentSource === 'string' ? item.agentSource : 'unknown';
    }

    const inferredModuleName = inferModuleName(item);
    const inferredComponentNames = inferComponentNames(item);
    const llmLabel = llmLabels?.get(item.id);
    const moduleName =
      acceptCandidateForItem(llmLabel?.module ?? null, item) ?? inferredModuleName;
    const llmComponents = (
      (llmLabel?.components ?? [])
        .map((value) => acceptCandidateForItem(value, item))
        .map((value) => canonicalizeComponentLabel(value ?? null))
        .filter((value): value is string => Boolean(value))
    );
    const resolvedComponents = dedupeComponentLabels(
      llmComponents.length > 0 ? llmComponents : inferredComponentNames,
    );
    const { componentIds } = addModuleComponentNodes(graph, item, moduleName, resolvedComponents);

    for (const componentId of componentIds) {
      if (!groupedByComponent.has(componentId)) groupedByComponent.set(componentId, []);
      groupedByComponent.get(componentId)?.push(item);
    }
  }

  for (const groupItems of groupedByComponent.values()) {
    attachInferredTypeLinks(graph, groupItems, 'requirement', 'user_story', 'refines_to');
    // Test case and defect links removed from FE display (retained in backend traceability)
  }

  for (const item of items) {
    const content = `${item.title ?? ''}\n${(item.content ?? '').slice(0, 1200)}`;
    const refs = content.match(/(?:REQ|US|TC|BUG)[-_\s]*\d{1,6}/gi) ?? [];
    if (refs.length === 0) continue;
    const normalizedRefs = new Set(refs.map((ref) => normalizeToken(ref).replace(/\s+/g, '')));
    for (const targetItem of items) {
      if (targetItem.id === item.id) continue;
      const candidateIds = [targetItem.externalId, targetItem.title]
        .filter((value): value is string => Boolean(value))
        .map((value) => normalizeToken(value).replace(/\s+/g, ''));
      const hasMatch = candidateIds.some((candidate) => normalizedRefs.has(candidate));
      if (hasMatch) {
        pushEdgeIfMissing(graph, item.id, targetItem.id, 'referenced_in');
      }
    }
  }

  attachTraceLinks(graph, links);

  // Extract module-to-module relationships - CRITICAL FIX for issue #3
  attachModuleRelationships(graph, items);

  if (graph.edges.length === 0 && items.length > 1) {
    const sorted = [...items].sort((a, b) => a.title.localeCompare(b.title));
    for (let index = 0; index < sorted.length - 1; index += 1) {
      const current = sorted[index];
      const next = sorted[index + 1];
      pushEdgeIfMissing(graph, current.id, next.id, 'depends_on');
    }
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

export async function getKnowledgeGraph(projectId: string): Promise<KnowledgeGraph> {
  const [itemsResponse, links] = await Promise.all([
    listItems(projectId, { limit: 1000 }),
    getTraceLinks(projectId),
  ]);

  const graphFingerprint = buildGraphFingerprint(itemsResponse.items, links);
  const graphCacheKey = `${projectId}::${graphFingerprint}`;
  const cachedGraph = graphBuildCache.get(graphCacheKey);
  if (cachedGraph) return cachedGraph;

  const llmEnabled = process.env.NEXT_PUBLIC_KG_LLM_NORMALIZE !== 'false';
  const llmLabels = llmEnabled
    ? await normalizeAmbiguousLabelsWithLLM(projectId, itemsResponse.items)
    : undefined;
  const graph = buildKnowledgeGraph(itemsResponse.items, links, llmLabels);
  graphBuildCache.set(graphCacheKey, graph);
  return graph;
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
