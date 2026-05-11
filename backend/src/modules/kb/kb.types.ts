export interface KBProjectDTO {
  id: string;
  name: string;
  external_id?: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

export interface KBCreateProjectInput {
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

export interface KBBulkSaveInput {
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
