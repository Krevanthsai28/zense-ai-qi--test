// ─── Normalized Requirement (provider-agnostic) ──────────────────────

export interface NormalizedRequirement {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  comments: NormalizedComment[];
  labels: string[];
  priority: string | null;
  storyPoints: number | null;
  attachments: NormalizedAttachment[];
  imageLinks: string[];
  metadata: Record<string, unknown>;
  rawText: string;
  source: "jira" | "confluence" | "azure-devops" | "github";
  sourceRef: string; // e.g. "PROJ-123"
}

export interface NormalizedAttachment {
  id: string;
  filename: string;
  mimeType: string;
  url: string;
  thumbnailUrl?: string;
  size: number;
}

export interface NormalizedComment {
  id: string;
  author: string;
  body: string;
  created: string | null;
  links: NormalizedExternalLink[];
  attachments: NormalizedAttachment[];
}

export interface NormalizedExternalLink {
  url: string;
  text: string;
}

// ─── Jira REST API v3 response shapes ────────────────────────────────

export interface JiraProjectRaw {
  id: string;
  key: string;
  name: string;
  projectTypeKey: string;
  avatarUrls: Record<string, string>;
  simplified: boolean;
}

export interface JiraProjectDTO {
  id: string;
  key: string;
  name: string;
  type: string;
  avatarUrl: string | null;
}

export interface JiraIssueRaw {
  id: string;
  key: string;
  self: string;
  fields: {
    summary: string;
    description: unknown; // ADF or string
    issuetype: { name: string; iconUrl?: string };
    parent?: {
      id: string;
      key: string;
      fields?: {
        summary?: string;
        issuetype?: { name: string; iconUrl?: string };
        status?: { name: string };
      };
    };
    priority?: { name: string; iconUrl?: string };
    status?: { name: string };
    labels?: string[];
    // Jira Cloud: story_points can be a custom field
    story_points?: number;
    customfield_10016?: number; // common story points field
    comment?: { comments: JiraCommentRaw[]; total: number };
    attachment?: JiraAttachmentRaw[];
    assignee?: { displayName: string; emailAddress?: string } | null;
    reporter?: { displayName: string; emailAddress?: string } | null;
    created?: string;
    updated?: string;
    [key: string]: unknown;
  };
}

export interface JiraCommentRaw {
  id: string;
  body: unknown; // ADF
  author?: { displayName: string };
  created: string;
}

export interface JiraAttachmentRaw {
  id: string;
  filename: string;
  mimeType: string;
  content: string; // download URL
  thumbnail?: string;
  size: number;
}

export interface JiraIssueLinkRaw {
  id: string;
  type: { name: string; inward: string; outward: string };
  outwardIssue?: { key: string; fields: { summary: string; status?: { name: string } } };
  inwardIssue?: { key: string; fields: { summary: string; status?: { name: string } } };
}

export interface JiraIssueSummaryDTO {
  key: string;
  summary: string;
  type: string;
  typeIconUrl: string | null;
  parentKey?: string | null;
  parentSummary?: string | null;
  parentType?: string | null;
  priority: string | null;
  status: string | null;
  assignee: string | null;
  storyPoints: number | null;
  labels: string[];
  created: string | null;
  updated: string | null;
}

export interface JiraIssueListResponse {
  issues: JiraIssueSummaryDTO[];
  total: number;
  page: number;
  pageSize: number;
  nextPageToken?: string;
  isLast: boolean;
}

export interface JiraTestConnectionResult {
  connected: boolean;
  user?: string;
  email?: string;
  serverUrl?: string;
  error?: string;
}

export interface BulkNormalizeResponse {
  requirements: NormalizedRequirement[];
  formattedText: string;
  totalImported: number;
}
