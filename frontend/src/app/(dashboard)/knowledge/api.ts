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
import { apiPost } from '@/lib/apiClient';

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

const DEFAULT_API_BASE_URL = 'http://localhost:3001/api';
const TOKEN_STORAGE_KEY = 'zenseai_api_token';

function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL;
}

function getAuthToken(): string | null {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (stored && stored.length > 0) return stored;
    } catch {
      // ignore
    }
  }
  const envToken = process.env.NEXT_PUBLIC_API_TOKEN;
  if (envToken && envToken.length > 0) return envToken;
  return null;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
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

export async function fetchJiraSprintsPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
  projectKey: string;
}): Promise<Array<{ id: string; name: string; state: string }>> {
  return apiPost('/kb/connectors/jira/sprints/preview', input);
}

export async function fetchConfluenceSpacesPreview(input: {
  baseUrl: string;
  email: string;
  apiToken: string;
}): Promise<Array<{ id: string; key: string; name: string }>> {
  return apiPost('/kb/connectors/confluence/spaces/preview', input);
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
  const head = text.slice(0, 1600);

  const explicitSupport =
    head.match(/This module supports\s+([^\.]{3,120}?)\s+within\s+the\s+policy\s+lifecycle/i)?.[1] ??
    head.match(/This module supports\s+([^\.]{3,120}?)\./i)?.[1] ??
    head.match(/Business Purpose\s+This module supports\s+([^\.]{3,120}?)\./i)?.[1];
  const fromSupport = pickMeaningfulLabel(explicitSupport ?? null);
  if (fromSupport) return fromSupport;

  const heading = head.match(/([A-Za-z][A-Za-z\s&\/-]{2,80})\s+Business Purpose/i)?.[1];
  const fromHeading = pickMeaningfulLabel(heading ?? null);
  if (fromHeading) return fromHeading;

  return null;
}

function cleanComponentCandidate(value: string): string | null {
  const compact = value
    .replace(/\s{2,}(Workflow|Data Entities|APIs?|Business Purpose).*$/i, '')
    .replace(/\b(Workflow|Data Entities|APIs?|Business Purpose)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!compact) return null;

  const semantic = /\b(Service|Engine|Adapter|Portal|Gateway|API|Manager|Controller|Processor|Catalog|Module)\b/i.test(compact);
  const wordCount = compact.split(/\s+/).length;
  if (!semantic && wordCount > 5) return null;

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
  const titled = titleCase(normalized);
  if (isLowQualityLabel(titled)) return null;
  return titled;
}

function componentDedupKey(value: string): string {
  return normalizeToken(value)
    .replace(/\b(module|modules|service|services|screen|screens|page|pages|workflow|flow|upload|uploads|portal|app)\b/g, ' ')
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
  const text = content.replace(/\s+/g, ' ').trim().slice(0, 1600);

  const componentBlock =
    text.match(/Components?\s*[:\-]?\s*(.+?)(?:\s{2,}(?:Workflow|Data Entities|APIs?|Business Purpose)\b|(?:Workflow|Data Entities|APIs?|Business Purpose)\b|\.|$)/i)?.[1] ??
    text.match(/Components?\s*[:\-]\s*([^\.\n]{3,220})/i)?.[1];
  if (!componentBlock) return [];

  const pieces = componentBlock
    .split(/,|\band\b|\//i)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.replace(/\s+/g, ' '));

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

function inferModuleName(item: KnowledgeItem): string {
  const metadata = (item.metadata ?? {}) as Record<string, unknown>;
  const metadataTags = findFieldValues(metadata, ['labels', 'tags', 'domains', 'features', 'modules']);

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

function parseLLMNormalizationPayload(raw: string): LLMNormalizationResult | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LLMNormalizationResult;
  } catch {
    const block = raw.match(/\{[\s\S]*\}/)?.[0];
    if (!block) return null;
    try {
      return JSON.parse(block) as LLMNormalizationResult;
    } catch {
      return null;
    }
  }
}

async function normalizeAmbiguousLabelsWithLLM(
  items: KnowledgeItem[],
): Promise<Map<string, LabelNormalization>> {
  const MAX_LLM_ITEMS = 24;
  const BATCH_SIZE = 8;
  const ambiguousItems = items
    .map((item) => {
      const moduleCandidate = inferModuleName(item);
      const componentCandidates = inferComponentNames(item);
      const needsModule = isAmbiguousModuleLabel(moduleCandidate);
      const needsComponent = componentCandidates.some((value) => isAmbiguousComponentLabel(value));
      const hasUsefulContent = (item.content ?? '').trim().length >= 80;
      return {
        item,
        moduleCandidate,
        componentCandidates,
        needsModule,
        needsComponent,
        hasUsefulContent,
      };
    })
    .filter((row) => (row.needsModule || row.needsComponent) && row.hasUsefulContent)
    .slice(0, MAX_LLM_ITEMS);

  if (ambiguousItems.length === 0) return new Map();

  const normalized = new Map<string, LabelNormalization>();

  for (let index = 0; index < ambiguousItems.length; index += BATCH_SIZE) {
    const batch = ambiguousItems.slice(index, index + BATCH_SIZE);
    const payload = batch.map((row) => ({
      id: row.item.id,
      title: row.item.title,
      contentType: row.item.contentType,
      moduleCandidate: row.moduleCandidate,
      componentCandidates: row.componentCandidates,
      contentHead: (row.item.content ?? '').slice(0, 220),
    }));

    try {
      const result = await apiPost<{ content: string }>('/llm/complete', {
        temperature: 0,
        maxTokens: 800,
        messages: [
          {
            role: 'system',
            content:
              'You normalize software QA knowledge graph labels. Return STRICT JSON only with shape: {"items":[{"id":"...","module":"...","components":["..."]}]}. Use concise business-domain module names and concrete component names. Keep original meaning; do not invent.',
          },
          {
            role: 'user',
            content: `Normalize ambiguous module/component labels for these items: ${JSON.stringify(payload)}`,
          },
        ],
      });

      const parsed = parseLLMNormalizationPayload(result.content);
      for (const entry of parsed?.items ?? []) {
        if (!entry?.id) continue;
        normalized.set(entry.id, {
          module: entry.module,
          components: Array.isArray(entry.components) ? entry.components : undefined,
        });
      }
    } catch (error) {
      console.warn('[Knowledge Graph] LLM normalization batch failed, using rule-based labels.', error);
    }
  }

  return normalized;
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

  const moduleId = `module:${slugify(moduleName)}`;

  pushNodeIfMissing(graph, {
    id: moduleId,
    label: moduleName,
    type: 'module',
    group: 'module',
  });

  const relationStrength = inferRelationStrength(item);

  const componentIds: string[] = [];
  for (const componentName of componentNames) {
    // Skip adding component nodes if name is a generic placeholder
    if (isGenericPlaceholderLabel(componentName)) continue;

    const componentId = `component:${slugify(moduleName)}:${slugify(componentName)}`;
    pushNodeIfMissing(graph, {
      id: componentId,
      label: componentName,
      type: 'component',
      group: moduleName,
    });

    pushEdgeIfMissing(graph, moduleId, componentId, 'contains', relationStrength);
    pushEdgeIfMissing(graph, componentId, item.id, 'maps_to', relationStrength);
    componentIds.push(componentId);
  }

  return { moduleId, componentIds };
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

  if (graph.edges.length === 0 && items.length > 1) {
    const sorted = [...items].sort((a, b) => a.title.localeCompare(b.title));
    for (let index = 0; index < sorted.length - 1; index += 1) {
      const current = sorted[index];
      const next = sorted[index + 1];
      pushEdgeIfMissing(graph, current.id, next.id, 'related_to');
    }
  }

  return graph;
}

export async function getKnowledgeGraph(projectId: string): Promise<KnowledgeGraph> {
  const [itemsResponse, links] = await Promise.all([
    listItems(projectId, { limit: 1000 }),
    getTraceLinks(projectId),
  ]);
  const llmEnabled = process.env.NEXT_PUBLIC_KG_LLM_NORMALIZE !== 'false';
  const llmLabels = llmEnabled
    ? await normalizeAmbiguousLabelsWithLLM(itemsResponse.items)
    : undefined;
  return buildKnowledgeGraph(itemsResponse.items, links, llmLabels);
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
