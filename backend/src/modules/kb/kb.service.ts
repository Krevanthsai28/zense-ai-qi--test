import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { sourceIntegrationRepository } from "../source-integration/source-integration.repository.js";
import { llmIntegrationRepository } from "../llm-integration/llm-integration.repository.js";
import { llmService } from "../llm/llm.service.js";
import { buildEmbeddingIntegration } from "../../integrations/ai/llm-injection.js";
import { decryptSecret } from "../../shared/utils/crypto.util.js";
import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "../../integrations/ai/ssrf-guard.js";
import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type {
  KBProjectDTO,
  KBCreateProjectInput,
  KBBulkSaveInput,
  KBBulkSaveItem,
  KBBulkSaveResponse,
} from "./kb.types.js";

const KB_BASE_URL_ENV = "KNOWLEDGE_BASE_URL";

/** Upstream paths that need the embedding integration injected into the body. */
const INTEGRATION_BODY_PATHS = new Set([
  "/api/search",
  "/api/retrieve",
  "/api/smart-retrieve",
  "/api/ingest",
  "/api/connectors/crawl",
]);

/**
 * Resolve document-understanding LLM credentials for the specified provider.
 * The caller sends only the provider code + model name; no raw key ever
 * crosses the browser ↔ backend boundary.
 */
async function buildDocumentLlmConfig(
  tenantId: string,
  providerCode: string,
  model: string,
): Promise<Record<string, string> | null> {
  // Normalise frontend IDs (e.g. "gemini" → "google", "claude" → "anthropic")
  // to the backend DB codes stored in llm_providers.code.
  const FRONTEND_TO_BACKEND: Record<string, string> = {
    gemini: "google",
    claude: "anthropic",
    llama: "meta-llama",
  };
  const raw = providerCode.toLowerCase();
  const code = FRONTEND_TO_BACKEND[raw] ?? raw;
  const provider = await llmIntegrationRepository.findProviderByCode(code);
  if (!provider) return null;
  const row = await llmIntegrationRepository.findConfigForTenantAndProvider(
    tenantId,
    provider.id,
  );
  if (!row) return null;
  const apiKey = decryptSecret(row.apiKeyEncrypted);
  const out: Record<string, string> = {
    document_llm_provider: code,
    document_llm_model: model,
    document_llm_api_key: apiKey,
  };
  if (row.endpoint) out.document_llm_endpoint = row.endpoint;
  return out;
}

async function callKB<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const url = `${resolveBaseUrl(KB_BASE_URL_ENV)}${path}`;
  assertAllowedUpstreamUrl(url);
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
  };
  if (body !== undefined) init.body = JSON.stringify(body);

  const response = await fetch(url, init);
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!response.ok) {
    logger.warn(`[kb] ${method} ${url} → ${response.status}`, {
      bodyPreview: text.slice(0, 300),
    });
    // Return the raw status+body for callers that handle specific non-2xx codes
    // (e.g. 409 Conflict for idempotent creates). Callers that don't check will
    // typically throw themselves; all others propagate via AppError below.
    if (response.status === 409) {
      return { status: response.status, data: parsed as T };
    }
    throw new AppError(
      `Knowledge Base ${method} ${path} returned ${response.status}: ${text.slice(0, 200)}`,
      502,
    );
  }
  return { status: response.status, data: parsed as T };
}

function normalizePath(rawPath: string): string {
  if (!rawPath.startsWith("/")) rawPath = `/${rawPath}`;
  // The upstream KB uses `/api/...` paths everywhere. The frontend strips its
  // own `/api/` prefix when targeting our backend, then we re-add it here.
  if (!rawPath.startsWith("/api/")) rawPath = `/api${rawPath}`;
  return rawPath;
}

function pathBase(path: string): string {
  // Strip query string for whitelist matching.
  const q = path.indexOf("?");
  return q === -1 ? path : path.slice(0, q);
}

function extractConnectorIdFromSyncPath(path: string): string | null {
  const match = path.match(/^\/api\/connectors\/([^/]+)\/sync$/);
  return match?.[1] ?? null;
}

async function resolveAtlassianCredentials(
  tenantId: string,
): Promise<{ server: string; email: string; apiToken: string } | null> {
  const configs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
  const preferred = configs.find(
    (cfg) => cfg.isEnabled && Boolean(cfg.baseUrl) && Boolean(cfg.email) && Boolean(cfg.apiTokenEncrypted),
  );

  if (!preferred?.baseUrl || !preferred?.email || !preferred.apiTokenEncrypted) {
    return null;
  }

  try {
    const apiToken = decryptSecret(preferred.apiTokenEncrypted);
    if (!apiToken) return null;
    return {
      server: preferred.baseUrl,
      email: preferred.email,
      apiToken,
    };
  } catch (error) {
    logger.warn("[kb] failed to decrypt Atlassian token for sync hydration", { error });
    return null;
  }
}

async function hydrateSyncConnectorCredentials(
  tenantId: string,
  upstreamPath: string,
): Promise<void> {
  const connectorId = extractConnectorIdFromSyncPath(pathBase(upstreamPath));
  if (!connectorId) return;

  const creds = await resolveAtlassianCredentials(tenantId);
  if (!creds) return;

  await callKB(
    `/api/connectors/${encodeURIComponent(connectorId)}`,
    "PUT",
    {
      credentials: {
        server: creds.server,
        baseUrl: creds.server,
        base_url: creds.server,
        email: creds.email,
        apiToken: creds.apiToken,
        api_token: creds.apiToken,
      },
    },
  );
}

export const kbService = {
  async listProjects(): Promise<KBProjectDTO[]> {
    const { data } = await callKB<KBProjectDTO[] | { projects: KBProjectDTO[] }>(
      "/api/projects/",
      "GET",
    );
    if (Array.isArray(data)) return data;
    return data.projects ?? [];
  },

  async createProject(input: KBCreateProjectInput): Promise<KBProjectDTO> {
    const { status, data } = await callKB<KBProjectDTO | { project: KBProjectDTO }>(
      "/api/projects/",
      "POST",
      input,
    );
    if (status === 409) {
      // Project already exists — treat as success
      logger.info(`[kb] createProject: project '${input.name}' already exists (409), skipping`);
      return { name: input.name } as KBProjectDTO;
    }
    return "project" in (data as object) ? (data as { project: KBProjectDTO }).project : (data as KBProjectDTO);
  },

  /**
   * Forward a bulk-save to the KB, injecting the tenant's resolved embedding
   * integration server-side so the browser never has to pass raw keys.
   */
  async bulkSaveItems(
    tenantId: string,
    input: KBBulkSaveInput,
  ): Promise<KBBulkSaveResponse> {
    const integration = await buildEmbeddingIntegration(tenantId);
    const body: Record<string, unknown> = {
      project_id: input.project_id,
      agent_source: input.agent_source ?? "default",
      items: input.items,
      skip_duplicates: input.skip_duplicates ?? true,
    };
    if (integration) body.integration = integration;
    const { data } = await callKB<KBBulkSaveResponse>(
      `/api/projects/${encodeURIComponent(input.project_id)}/items/bulk`,
      "POST",
      body,
    );
    return data;
  },

  /**
   * Generic JSON proxy. Forwards the (path, method, body) verbatim to the
   * upstream KB, with one twist: bodies destined for retrieval/search/ingest
   * paths get the tenant's embedding integration injected so the upstream
   * generates embeddings in the same vector space items were stored under.
   *
   * Also enriches connector GET responses with decrypted credentials from
   * the source integration lookup table.
   *
   * Returns the upstream JSON body unchanged (or enriched for connectors).
   */
  async forwardJson(
    tenantId: string,
    rawPath: string,
    method: "GET" | "POST" | "PUT" | "DELETE",
    body: unknown,
  ): Promise<unknown> {
    const upstreamPath = normalizePath(rawPath);
    const base = pathBase(upstreamPath);

    let outgoing = body;
    // Check if path matches any integration path (exact match OR prefix match for parameterized endpoints)
    const needsIntegration = Array.from(INTEGRATION_BODY_PATHS).some(
      (p) => base === p || base.startsWith(p + "/")
    );

    if (
      needsIntegration &&
      method !== "GET" &&
      method !== "DELETE" &&
      typeof body === "object" &&
      body !== null
    ) {
      const integration = await buildEmbeddingIntegration(tenantId);
      if (integration) {
        outgoing = { ...(body as Record<string, unknown>), integration };
      }
    }

    if (method === "POST" && /\/api\/connectors\/[^/]+\/sync$/.test(base)) {
      try {
        await hydrateSyncConnectorCredentials(tenantId, upstreamPath);
      } catch (error) {
        logger.warn("[kb] unable to hydrate connector credentials before sync", { error });
      }
    }

    const { data } = await callKB<unknown>(upstreamPath, method, outgoing);

    // Enrich connector GET responses with decrypted credentials
    if (method === "GET" && (base.includes("/connectors") || base === "/api/connectors")) {
      return enrichConnectorsWithCredentials(tenantId, data);
    }

    return data;
  },

  /**
   * Multipart proxy — for the KB upload endpoint. Re-encodes the parsed
   * multipart payload as a fresh FormData with the embedding integration
   * appended as form fields (`embedding_provider`, `google_api_key`, …).
   * When `documentLlmProvider` + `documentLlmModel` are supplied by the
   * frontend, the corresponding provider credentials are resolved server-side
   * and forwarded as `document_llm_*` fields — no secrets ever reach the
   * browser.
   */
  async forwardMultipart(
    tenantId: string,
    rawPath: string,
    fields: Record<string, unknown>,
    files: { fieldname: string; originalname: string; mimetype: string; buffer: Buffer }[],
    documentLlmProvider?: string,
    documentLlmModel?: string,
  ): Promise<unknown> {
    const upstreamPath = normalizePath(rawPath);
    const url = `${resolveBaseUrl(KB_BASE_URL_ENV)}${upstreamPath}`;
    assertAllowedUpstreamUrl(url);

    const form = new FormData();
    for (const [key, raw] of Object.entries(fields)) {
      if (raw === undefined || raw === null) continue;
      if (Array.isArray(raw)) {
        for (const v of raw) form.append(key, String(v));
      } else {
        form.append(key, String(raw));
      }
    }
    for (const file of files) {
      const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mimetype });
      form.append(file.fieldname, blob, file.originalname);
    }
    const integration = await buildEmbeddingIntegration(tenantId);
    if (integration) {
      for (const [k, v] of Object.entries(integration)) {
        if (v !== undefined) form.append(k, v);
      }
    }

    // Resolve document-understanding LLM credentials server-side.
    if (documentLlmProvider && documentLlmModel) {
      const docLlm = await buildDocumentLlmConfig(
        tenantId,
        documentLlmProvider,
        documentLlmModel,
      );
      if (docLlm) {
        for (const [k, v] of Object.entries(docLlm)) {
          if (v !== undefined) form.append(k, v);
        }
      }
    }

    // 20-minute ceiling — LLM normalisation on large files can take 7-10 min.
    // The global undici dispatcher (set in server.ts) has bodyTimeout: 0 so
    // the AbortController here is the only timeout that matters.
    const KB_UPLOAD_TIMEOUT_MS = 20 * 60 * 1000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), KB_UPLOAD_TIMEOUT_MS);

    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { accept: "application/json" },
        body: form,
        signal: controller.signal,
      });
      text = await response.text();
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }
    if (!response!.ok) {
      logger.warn(`[kb] multipart POST ${url} → ${response!.status}`, {
        bodyPreview: text.slice(0, 300),
      });
      // Pass client errors (bad file type, unreadable document) through with
      // the upstream's own message so the browser shows something actionable.
      const detail = (parsed as { detail?: unknown } | null)?.detail;
      if (response!.status >= 400 && response!.status < 500 && typeof detail === "string") {
        throw new AppError(detail, response!.status);
      }
      throw new AppError(
        `Knowledge Base upload returned ${response!.status}: ${text.slice(0, 200)}`,
        502,
      );
    }
    return parsed;
  },

  /**
   * Search the KB for content about this project, then use the tenant's
   * configured LLM to generate 3 context-aware draft user stories.
   * Returns JiraPushRow-compatible objects ready for Jira bulk-create.
   */
  async generateSampleStories(
    tenantId: string,
    input: {
      kbProjectId: string;
      projectName: string;
      sectorLabel: string;
      jiraProjectKey: string;
      storyTypes?: string[];
      appUrl?: string;
      testFocus?: "ui-automation" | "accessibility" | "standard";
    },
  ): Promise<Array<{
    storyId: string;
    title: string;
    description: string;
    acceptanceCriteria: string[];
    projectKey: string;
    mode: "create" | "update";
  }>> {
    // 0. Build embedding integration (Azure) so retrieve uses correct provider
    const integration = await buildEmbeddingIntegration(tenantId);

    // 1. Retrieve relevant content snippets from the crawled KB
    let kbContext = "";
    try {
      const { data } = await callKB<{
        items?: Array<{ title: string; content: string }>;
      }>("/api/retrieve", "POST", {
        project_id: input.kbProjectId,
        query: "main features user actions workflows overview",
        limit: 6,
        filters: {},
        include_global: false,
        integration,
      });
      const items = data.items ?? [];
      if (items.length > 0) {
        kbContext = items
          .map((it, i) => `[Page ${i + 1}] ${it.title}\n${it.content.slice(0, 400)}`)
          .join("\n\n");
      }
    } catch (retrieveErr) {
      logger.warn("[kb.generateSampleStories] KB retrieve failed, will use project name only", retrieveErr);
    }

    // 2. Build LLM prompt
    const contextBlock = kbContext.length > 0
      ? `\nThe following content was crawled from the application:\n\n${kbContext}\n`
      : `\nNo crawled content is available — use the project name and sector to infer likely features.\n`;

    // Build story type guidance based on user selection
    const storyTypeLabels: Record<string, string> = {
      "ui": "UI/Functional (core user interface workflows)",
      "api": "API/Integration (backend and API scenarios)",
      "security": "Security (authentication, authorization, data protection)",
      "accessibility": "Accessibility (WCAG compliance, screen readers, keyboard navigation)",
      "performance": "Performance (load time, scalability, stress testing)",
      "visual-testing": "Visual Testing (UI regression, screenshot comparisons)",
    };

    let storyTypesGuidance = "";
    if (input.storyTypes && input.storyTypes.length > 0) {
      const typeDescriptions = input.storyTypes
        .map((t) => storyTypeLabels[t] ?? t)
        .join(", ");
      storyTypesGuidance = `\nFocus Areas: Generate stories covering these types: ${typeDescriptions}.\nEach story should cover ONE of these types — ensure diversity across the 3 stories.\n`;
    }

    const isUIMode = input.testFocus === "ui-automation" || input.testFocus === "accessibility";
    const urlLine = input.appUrl ? `Application URL: ${input.appUrl}\n` : "";
    const accessibilityExtra = input.testFocus === "accessibility"
      ? "- At least one story must cover keyboard navigation, ARIA labels, or colour-contrast compliance.\n"
      : "";

    const prompt = isUIMode
      ? `You are a senior QA automation engineer writing FIRST-DRAFT user stories for automated UI testing.

Project: "${input.projectName}"
${urlLine}Sector: ${input.sectorLabel}
${contextBlock}${storyTypesGuidance}
Generate exactly 3 user stories that a QA engineer can implement as Playwright or Selenium test scripts.
These stories are INTENTIONALLY incomplete drafts — they will be refined live using an AI tool during the demo.

Each story MUST:
- Describe a specific UI interaction visible in the crawled content (navigation, form submission, search, authentication, CTA)
- Reference real UI elements: specific buttons, navigation links, form fields, page sections, or modals
- Include the page URL or navigation path where the interaction occurs
- Use strict BDD Given/When/Then acceptance criteria:
    Given  → specific page URL and user's starting state
    When   → a precise browser action (click a named button, fill a named field, navigate to a path)
    Then   → a verifiable UI outcome (element becomes visible, URL changes, specific text appears)
${accessibilityExtra}
Return ONLY valid JSON in this exact shape (no markdown, no commentary):
{
  "stories": [
    {
      "title": "<Short action-oriented title, e.g. 'Header Navigation to Business Services'>",
      "description": "<one-sentence description of the UI journey>",
      "acceptanceCriteria": [
        "AC1: Given [page URL and user state], When [precise UI action], Then [verifiable outcome]",
        "AC2: Given [page URL and user state], When [precise UI action], Then [verifiable outcome]",
        "AC3: Given [page URL and user state], When [precise UI action], Then [verifiable outcome]"
      ]
    }
  ]
}

Rules:
- Titles must be short action-oriented feature titles (3-7 words)
- ACs must follow the Given/When/Then format — no vague language
- Stories must be specific to the crawled UI content, not abstract business capabilities
- Cover different journey types: navigation, form submission, search/filter, and authentication`
      : `You are a Business Analyst writing rough FIRST-DRAFT user stories for a demo.

Project: "${input.projectName}"
Sector: ${input.sectorLabel}
${contextBlock}${storyTypesGuidance}
Generate exactly 3 user stories based on the application content above.
These stories are INTENTIONALLY incomplete drafts — they will be refined live using an AI tool during the demo.

Return ONLY valid JSON in this exact shape (no markdown, no commentary):
{
  "stories": [
    {
      "title": "<Short feature-oriented title, e.g. 'Real-Time Flight Operations Dashboard'>",
      "description": "<one-sentence plain description of the need>",
      "acceptanceCriteria": ["<AC 1>", "<AC 2>", "<AC 3>"]
    }
  ]
}

Rules:
- Titles must be short, descriptive feature titles (3-7 words) — NOT the "As a..." user story format
- Acceptance criteria should be brief and slightly vague (they'll be refined)
- Stories must be specific to the application content, not generic
- Each story should cover a different functional area visible in the crawled content`;

    let stories: Array<{ title: string; description: string; acceptanceCriteria: string[] }> = [];
    const result = await llmService.complete(tenantId, {
      prompt,
      temperature: 0.4,
      maxTokens: 1200,
    });
    // Parse the JSON from LLM response (strip any surrounding markdown fences)
    const raw = result.content.replace(/```(?:json)?/g, "").trim();
    let parsed: { stories?: typeof stories };
    try {
      parsed = JSON.parse(raw) as { stories: typeof stories };
    } catch {
      throw new AppError(
        "LLM returned invalid JSON when generating sample stories. Check your LLM configuration and try again.",
        502,
      );
    }
    stories = (parsed.stories ?? []).slice(0, 3);
    if (stories.length === 0) {
      throw new AppError(
        "LLM did not return any stories. The model may not have had enough context from the crawled application.",
        502,
      );
    }

    return stories.map((s, i) => ({
      storyId: `sample-${i + 1}`,
      title: s.title,
      description: s.description,
      acceptanceCriteria: s.acceptanceCriteria,
      projectKey: input.jiraProjectKey,
      mode: "create" as const,
    }));
  },

  /**
   * Enriches the KB project with multiple free, no-auth web sources, all
   * fetched in parallel:
   *   1. Wikipedia direct lookup — company / product name
   *   2. Wikipedia sector article — e.g. "E-commerce", "Healthcare IT"
   *   3. DuckDuckGo Instant Answer — broader web summary for the product
   *   4. LLM domain synthesis — sector-aware context doc using all of the above
   *
   * Designed to run in parallel with the URL crawl — all sources are non-fatal.
   * Returns the number of KB items successfully ingested.
   */
  async enrichWithWebContext(
    tenantId: string,
    input: {
      kbProjectId: string;
      projectName: string;
      appDescription?: string;
      sectorLabel: string;
    },
  ): Promise<{ itemsAdded: number }> {

    /** Fetch a Wikipedia summary by exact title. Returns empty string if not found. */
    async function wikiSummary(title: string): Promise<{ title: string; extract: string }> {
      const encoded = encodeURIComponent(title.replace(/\s+/g, "_"));
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`,
        { headers: { accept: "application/json; charset=utf-8" }, signal: AbortSignal.timeout(5000) },
      );
      if (!res.ok) return { title, extract: "" };
      const data = await res.json() as { extract?: string; title?: string; type?: string };
      if (data.type === "disambiguation" || !data.extract || data.extract.length < 80) {
        return { title, extract: "" };
      }
      return { title: data.title ?? title, extract: data.extract };
    }

    /** DuckDuckGo Instant Answer API — returns AbstractText if available. */
    async function duckduckgo(query: string): Promise<string> {
      const encoded = encodeURIComponent(query);
      const res = await fetch(
        `https://api.duckduckgo.com/?q=${encoded}&format=json&no_html=1&skip_disambig=1`,
        { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) return "";
      const data = await res.json() as { AbstractText?: string; Answer?: string };
      return (data.AbstractText ?? data.Answer ?? "").trim();
    }

    // ── 1-3. Fetch all sources in parallel ───────────────────────────────────
    const SECTOR_WIKI_MAP: Record<string, string> = {
      "E-Commerce": "Electronic commerce",
      "Manufacturing, Consumer & Services": "Manufacturing",
      "Travel & Transport": "Travel technology",
      "Healthcare": "Health information technology",
      "Finance & Banking": "Financial technology",
      "Retail": "Retail",
      "Insurance": "Insurance",
      "Telecommunications": "Telecommunications",
      "Energy & Utilities": "Energy industry",
      "Education": "Educational technology",
      "Government": "E-government",
      "Media & Entertainment": "Media technology",
    };
    const sectorWikiTitle = SECTOR_WIKI_MAP[input.sectorLabel] ?? input.sectorLabel;

    const [productWikiResult, sectorWikiResult, ddgResult] = await Promise.allSettled([
      wikiSummary(input.projectName),
      wikiSummary(sectorWikiTitle),
      duckduckgo(`${input.projectName} software`),
    ]);

    const productWiki = productWikiResult.status === "fulfilled" ? productWikiResult.value : { title: input.projectName, extract: "" };
    const sectorWiki  = sectorWikiResult.status  === "fulfilled" ? sectorWikiResult.value  : { title: sectorWikiTitle, extract: "" };
    const ddgText     = ddgResult.status          === "fulfilled" ? ddgResult.value          : "";

    // ── 4. LLM domain synthesis ──────────────────────────────────────────────
    const webContext = [
      productWiki.extract ? `Wikipedia on "${productWiki.title}":\n${productWiki.extract}` : "",
      sectorWiki.extract  ? `Wikipedia on "${sectorWiki.title}" (sector):\n${sectorWiki.extract}` : "",
      ddgText             ? `DuckDuckGo summary:\n${ddgText}` : "",
    ].filter(Boolean).join("\n\n");

    const descBlock = input.appDescription ? `\nApplication description: ${input.appDescription}\n` : "";
    const webBlock  = webContext ? `\nPublic web context:\n${webContext}\n` : "";

    const prompt = `You are a technical business analyst. Write a concise domain context document (3-4 paragraphs) for the following software application. This document will be stored as background QA context.

Application: "${input.projectName}"
Sector: ${input.sectorLabel}${descBlock}${webBlock}
Generate a structured overview covering:
1. What the application does and who the primary users are
2. Core business processes and key user workflows
3. Critical quality areas, compliance considerations, and risk zones for this sector

Be specific and factual. Do NOT include generic filler sentences. Output plain text only.`;

    let contextDoc: string;
    try {
      const result = await llmService.complete(tenantId, { prompt, temperature: 0.1, maxTokens: 700 });
      contextDoc = result.content.trim();
    } catch (llmErr) {
      logger.warn("[kb.enrichWithWebContext] LLM failed — skipping enrichment", llmErr);
      return { itemsAdded: 0 };
    }

    // ── 5. Build KB item list ────────────────────────────────────────────────
    const items: KBBulkSaveItem[] = [
      {
        title: `${input.projectName} — Domain & Industry Context`,
        content: contextDoc,
        content_type: "text",
        external_id: `web-ctx-${input.kbProjectId}`,
        metadata: { source_type: "web_enrichment", sector: input.sectorLabel },
      },
    ];

    if (productWiki.extract) {
      items.push({
        title: `${productWiki.title} — Overview (Wikipedia)`,
        content: productWiki.extract,
        content_type: "text",
        external_id: `wiki-product-${input.kbProjectId}`,
        metadata: {
          source_type: "wikipedia",
          source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(productWiki.title.replace(/\s+/g, "_"))}`,
        },
      });
    }

    if (sectorWiki.extract) {
      items.push({
        title: `${sectorWiki.title} — Sector Overview (Wikipedia)`,
        content: sectorWiki.extract,
        content_type: "text",
        external_id: `wiki-sector-${input.kbProjectId}`,
        metadata: {
          source_type: "wikipedia_sector",
          source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(sectorWiki.title.replace(/\s+/g, "_"))}`,
        },
      });
    }

    if (ddgText) {
      items.push({
        title: `${input.projectName} — Web Summary (DuckDuckGo)`,
        content: ddgText,
        content_type: "text",
        external_id: `ddg-${input.kbProjectId}`,
        metadata: { source_type: "duckduckgo" },
      });
    }

    // ── 6. Ingest into KB ────────────────────────────────────────────────────
    try {
      const integration = await buildEmbeddingIntegration(tenantId);
      const body: Record<string, unknown> = {
        project_id: input.kbProjectId,
        agent_source: "web_enrichment",
        items,
        skip_duplicates: true,
      };
      if (integration) body.integration = integration;
      const { data } = await callKB<KBBulkSaveResponse>(
        `/api/projects/${encodeURIComponent(input.kbProjectId)}/items/bulk`,
        "POST",
        body,
      );
      const added = (data.items_created ?? 0) + (data.items_updated ?? 0);
      logger.info(`[kb.enrichWithWebContext] Ingested ${added} items for "${input.projectName}" (product wiki: ${!!productWiki.extract}, sector wiki: ${!!sectorWiki.extract}, DDG: ${!!ddgText})`);
      return { itemsAdded: added };
    } catch (ingestErr) {
      logger.warn("[kb.enrichWithWebContext] KB ingest failed (non-fatal)", ingestErr);
      return { itemsAdded: 0 };
    }
  },
};

/**
 * Enrich connector responses with decrypted credentials from source integrations.
 * The KB service returns connectors without apiToken. This function fetches the
 * encrypted credentials from the backend DB and merges them in.
 */
async function enrichConnectorsWithCredentials(tenantId: string, data: unknown): Promise<unknown> {
  if (!data) return data;

  try {
    const configs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
    const configMap = new Map(configs.map((c) => [c.id, c]));

    // Handle array of connectors
    if (Array.isArray(data)) {
      return data.map((connector) => {
        if (
          connector &&
          typeof connector === "object" &&
          "sourceConfigId" in connector &&
          typeof connector.sourceConfigId === "string"
        ) {
          const config = configMap.get(connector.sourceConfigId);
          if (config) {
            // Merge decrypted credentials into connector
            // The config object has email, baseUrl directly (apiToken is encrypted, stored separately)
            return {
              ...connector,
              credentials: {
                ...connector.credentials,
                email: config.email,
                baseUrl: config.baseUrl,
              },
            };
          }
        }
        return connector;
      });
    }

    // Handle single connector object
    if (
      typeof data === "object" &&
      "sourceConfigId" in data &&
      typeof (data as Record<string, unknown>).sourceConfigId === "string"
    ) {
      const config = configMap.get((data as Record<string, unknown>).sourceConfigId as string);
      if (config) {
        const dataRecord = data as Record<string, unknown>;
        const credentials = (dataRecord.credentials as Record<string, unknown>) || {};
        return {
          ...dataRecord,
          credentials: {
            ...credentials,
            email: config.email,
            baseUrl: config.baseUrl,
          },
        };
      }
    }
  } catch (err) {
    logger.warn("Error enriching connectors with credentials", { error: err });
  }

  return data;
}
