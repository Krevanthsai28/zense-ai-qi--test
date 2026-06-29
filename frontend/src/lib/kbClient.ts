/**
 * Knowledge Base operations via the Node backend.
 *
 * The backend forwards to the upstream KB service and — for bulk save — injects
 * the tenant's resolved embedding integration server-side. The browser stops
 * shipping raw API keys for embedding generation.
 *
 * Other KB endpoints (search, retrieve, the `/api/projects/:id/...` reads) are
 * NOT migrated here yet — they don't need credentials and are still called
 * directly by the knowledge module + analytics. They can move behind the
 * backend in a future pass.
 */

import { apiGet, apiPost } from "./apiClient";

export interface KBProject {
  id: string;
  name: string;
  external_id?: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

export interface KBCreateProjectRequest {
  external_id: string;
  name: string;
  description?: string;
  domain?: string;
}

export interface KBBulkSaveItem {
  title: string;
  content: string;
  content_type?: string;
  external_id?: string;
  external_url?: string;
  metadata?: Record<string, unknown>;
}

export interface KBBulkSaveRequest {
  project_id: string;
  agent_source?: string;
  items: KBBulkSaveItem[];
  skip_duplicates?: boolean;
}

export interface KBBulkSaveResponse {
  success: boolean;
  project_id?: string;
  items_created?: number;
  items_updated?: number;
  items_skipped?: number;
  errors?: string[];
}

export async function listKBProjects(): Promise<KBProject[]> {
  return apiGet<KBProject[]>("/kb/projects");
}

export async function createKBProject(input: KBCreateProjectRequest): Promise<KBProject> {
  return apiPost<KBProject>("/kb/projects", input);
}

export async function bulkSaveKBItems(input: KBBulkSaveRequest): Promise<KBBulkSaveResponse> {
  return apiPost<KBBulkSaveResponse>("/kb/items/bulk", input);
}

export interface KBSampleStory {
  storyId: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  projectKey: string;
  mode: "create" | "update";
}

export async function generateKBSampleStories(input: {
  kbProjectId: string;
  projectName: string;
  sectorLabel: string;
  jiraProjectKey: string;
  storyTypes?: string[];
  appUrl?: string;
  testFocus?: "ui-automation" | "accessibility" | "standard";
}): Promise<KBSampleStory[]> {
  const res = await apiPost<{ stories: KBSampleStory[] }>(
    "/kb/generate-sample-stories",
    input,
  );
  return res?.stories ?? [];
}

/**
 * Enriches the KB project with internet-sourced context:
 *   - Wikipedia summary for the project/company name
 *   - LLM-generated domain & sector context document
 * Non-fatal: resolve to { itemsAdded: 0 } on any failure.
 */
export async function enrichKBWithWebContext(input: {
  kbProjectId: string;
  projectName: string;
  appDescription?: string;
  sectorLabel?: string;
}): Promise<{ itemsAdded: number }> {
  const res = await apiPost<{ itemsAdded: number }>(
    "/kb/enrich-with-web-context",
    input,
  );
  return res ?? { itemsAdded: 0 };
}
