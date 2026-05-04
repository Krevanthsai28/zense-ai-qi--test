/**
 * ZenseAI.QI Knowledge Base - API Client
 */

import { proxyUpload } from '@/lib/proxy-upload';
import type {
  Project,
  ProjectStats,
  Connector,
  CreateConnectorRequest,
  SyncResponse,
  KnowledgeItem,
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
} from './types';
import { getConfiguredLLMProviders, getLLMExtraConfig } from '@/modules/integrations/services/integration.service';

const KB_BASE_URL = process.env.NEXT_PUBLIC_KB_URL || 'http://localhost:8009';

// ── Embedding Integration Config ──────────────────────────────────
// Reads the user's LLM config from localStorage and converts it into
// the KB backend's IntegrationConfig format so embeddings use the
// same provider/key configured in the Integrations page.

export function buildEmbeddingIntegration(): Record<string, string> | null {
  if (typeof window === 'undefined') return null;
  try {
    const providers = getConfiguredLLMProviders();
    
    // ── Follow global LLM provider selection ──────────────────────────────
    // If user selected a specific LLM provider globally, use that provider's
    // embeddings too (not a hard-coded preference for Google).
    // This ensures LLM and embedding provider are aligned.
    
    // Import getGlobalLLMProvider from integration.service
    const globalProvider = localStorage.getItem("zenseai_global_llm_provider");
    
    if (globalProvider) {
      // User has explicitly selected a provider — use it for embeddings too
      let selectedProvider = providers.find(p => p.providerId === globalProvider || p.providerId.includes(globalProvider));
      
      if (selectedProvider?.apiKey) {
        if (selectedProvider.providerId === 'google' || selectedProvider.providerId === 'gemini') {
          return {
            embedding_provider: 'google',
            google_api_key: selectedProvider.apiKey,
            google_model: 'models/gemini-embedding-001',
          };
        } else if (selectedProvider.providerId.includes('azure')) {
          const extra = getLLMExtraConfig(selectedProvider.providerId);
          // Only return Azure config if we have an embedding model configured
          // (the model name must match an actual deployment in Azure)
          if (extra?.embeddingModel) {
            return {
              embedding_provider: 'azure',
              azure_api_key: selectedProvider.apiKey,
              azure_endpoint: extra.embeddingEndpoint || selectedProvider.endpoint || '',
              azure_model: extra.embeddingModel,
            };
          }
          // If no embedding model configured, fall through to other providers
        }
      }
    }

    // ── Fallback: No explicit global selection ──────────────────────────
    // Use priority: Google first, then Azure
    const google = providers.find(p => p.providerId === 'google' || p.providerId === 'gemini');
    if (google?.apiKey) {
      return {
        embedding_provider: 'google',
        google_api_key: google.apiKey,
        google_model: 'models/gemini-embedding-001',
      };
    }

    const azure = providers.find(p => p.providerId.includes('azure'));
    if (azure?.apiKey) {
      const extra = getLLMExtraConfig(azure.providerId);
      return {
        embedding_provider: 'azure',
        azure_api_key: azure.apiKey,
        azure_endpoint: extra?.embeddingEndpoint || azure.endpoint || '',
        azure_model: extra?.embeddingModel || 'text-embedding-3-small',
      };
    }
  } catch {
    // Integration service unavailable (e.g. SSR context)
  }
  return null;
}

// ── Helper Functions ──────────────────────────────────────────────

// Convert snake_case to camelCase
function snakeToCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

// Transform object keys from snake_case to camelCase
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
  const url = `${KB_BASE_URL}${endpoint}`;
  
  try {
    const response = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
      ...options,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: 'Unknown error' }));
      throw new Error(error.detail || `HTTP ${response.status}`);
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

export async function syncConnector(connectorId: string): Promise<SyncResponse> {
  return fetchApi(`/api/connectors/${connectorId}/sync`, { method: 'POST' });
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

  // Pass the embedding provider config so the backend uses the same key
  // that the user configured in the Integrations page
  const embeddingConfig = buildEmbeddingIntegration();
  if (embeddingConfig) {
    Object.entries(embeddingConfig).forEach(([key, value]) => {
      formData.append(key, value);
    });
  }

  const response = await fetch(`${KB_BASE_URL}/api/connectors/upload/${projectId}`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    throw new Error(error.detail);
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

/**
 * Upload a file from a local path via the proxy BFF (bypasses DLP).
 */
export async function uploadFilePath(
  projectId: string,
  filePath: string,
): Promise<{ success: boolean; externalId: string; title: string }> {
  const fields: Record<string, string> = {};
  const embeddingConfig = buildEmbeddingIntegration();
  if (embeddingConfig) {
    Object.entries(embeddingConfig).forEach(([key, value]) => {
      fields[key] = value;
    });
  }

  return proxyUpload({
    targetUrl: `${KB_BASE_URL}/api/connectors/upload/${projectId}`,
    files: { file: filePath },
    fields,
  });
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
      integration: buildEmbeddingIntegration(),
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
      agentSource: item.agent_source as any,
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
      integration: buildEmbeddingIntegration(),
    }),
  });

  return {
    success: response.success,
    query: response.query,
    searchMode: response.search_mode as any,
    items: response.items.map(item => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type as ContentType,
      agentSource: item.agent_source as any,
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
    searchMode: response.search_mode as any,
    items: response.items.map(item => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type as ContentType,
      agentSource: item.agent_source as any,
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
  syncConnector,
  deleteConnector,
  testConnection,
  uploadFile,
  uploadFilePath,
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
  // Feedback
  submitFeedback,
  getFeedbackStats,
};
