export interface RiaChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type RiaRagMode = "fast" | "balanced" | "thorough";

export interface RiaChatInput {
  message: string;
  history?: RiaChatMessage[];
  pageContext?: string;
  projectId?: string;
  projectContext?: string;
  model?: string;
  ragMode?: RiaRagMode;
  /** KB domains scoped per request (sector-aware). */
  kbDomains?: string[];
  /** Optional override of the lightweight model used for RAG internals. */
  lightModel?: string;
}

/**
 * Shape forwarded to the upstream RIA service (port 8010). This is the
 * snake_case wire format the Python service expects — built server-side from
 * the tenant's stored LLM config so raw keys never leave the backend.
 */
export interface RiaUpstreamLLMConfig {
  provider_id: string;
  api_key: string;
  model: string;
  light_model?: string;
  endpoint?: string;
  kb_domains: string[];
  embedding_provider?: string;
  embedding_api_key?: string;
  embedding_model?: string;
  embedding_endpoint?: string;
}

export interface RiaUpstreamChatRequest {
  message: string;
  history: RiaChatMessage[];
  page_context?: string;
  project_id?: string;
  project_context?: string;
  model?: string;
  rag_mode?: RiaRagMode;
  llm_config?: RiaUpstreamLLMConfig;
}
