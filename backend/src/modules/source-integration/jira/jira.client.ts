import http from "node:http";
import https from "node:https";
import { AppError } from "../../../core/errors/app-error.js";
import type {
  JiraProjectRaw,
  JiraProjectDTO,
  JiraIssueRaw,
  JiraIssueSummaryDTO,
  JiraIssueListResponse,
  JiraTestConnectionResult,
} from "./jira.types.js";

interface JiraClientOptions {
  baseUrl: string;
  email: string;
  apiToken: string;
}

export class JiraClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor(opts: JiraClientOptions) {
    // Ensure base URL has no trailing slash
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    // Jira Cloud: Basic Auth = base64(email:apiToken)
    this.authHeader =
      "Basic " + Buffer.from(`${opts.email}:${opts.apiToken}`).toString("base64");
  }

  // ─── HTTP helpers ────────────────────────────────────────────────

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    const method = init?.method ?? "GET";

    console.log(`[JiraClient] ${method} ${path}`);

    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: this.authHeader,
          Accept: "application/json",
          "Content-Type": "application/json",
          ...init?.headers,
        },
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.error(`[JiraClient] ${method} ${path} → ${res.status}:`, body.slice(0, 300));
        // Map Jira error codes to meaningful HTTP statuses
        const statusMap: Record<number, number> = { 401: 401, 403: 403, 404: 404 };
        const mappedStatus = statusMap[res.status] ?? (res.status >= 500 ? 502 : res.status);
        // Extract Jira error message for user-friendly display
        let message = `Jira API error ${res.status}`;
        try {
          const parsed = JSON.parse(body);
          const jiraMsg = parsed.errorMessages?.[0] ?? parsed.message;
          if (jiraMsg) message = jiraMsg;
        } catch { /* use generic message */ }
        throw new AppError(message, mappedStatus);
      }

      if (res.status === 204) {
        console.log(`[JiraClient] ${method} ${path} → 204 No Content`);
        return undefined as T;
      }

      const body = await res.text().catch(() => "");
      if (!body.trim()) {
        console.log(`[JiraClient] ${method} ${path} → ${res.status} Empty Body`);
        return undefined as T;
      }

      const data = JSON.parse(body) as T;
      console.log(`[JiraClient] ${method} ${path} → ${res.status} OK`);
      return data;
    } catch (err) {
      if (err instanceof AppError) throw err;
      if ((err as Error).name === "AbortError") {
        throw new AppError("Jira API request timed out", 504);
      }
      console.error(`[JiraClient] ${method} ${path} → connection error:`, (err as Error).message);
      throw new AppError(`Jira connection failed: ${(err as Error).message}`, 502);
    } finally {
      clearTimeout(timeout);
    }
  }

  private requestBinaryUrl(url: string, authHeader?: string): Promise<Response> {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const transport = parsedUrl.protocol === "https:" ? https : http;

      const req = transport.request(
        parsedUrl,
        {
          method: "GET",
          headers: {
            Accept: "*/*",
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
          ...(parsedUrl.protocol === "https:" ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          const statusCode = res.statusCode ?? 502;

          if ([301, 302, 303, 307, 308].includes(statusCode)) {
            const location = res.headers.location;
            res.resume();

            if (!location) {
              reject(new AppError("Jira attachment redirect missing location header", 502));
              return;
            }

            const nextUrl = new URL(location, parsedUrl).toString();
            this.requestBinaryUrl(nextUrl)
              .then(resolve)
              .catch(reject);
            return;
          }

          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on("end", () => {
            const headers = new Headers();
            for (const [key, value] of Object.entries(res.headers)) {
              if (Array.isArray(value)) {
                headers.set(key, value.join(", "));
              } else if (value !== undefined) {
                headers.set(key, value);
              }
            }

            resolve(
              new Response(Buffer.concat(chunks), {
                status: statusCode,
                headers,
              }),
            );
          });
          res.on("error", reject);
        },
      );

      req.on("error", reject);
      req.end();
    });
  }

  // ─── Public methods ──────────────────────────────────────────────

  async testConnection(): Promise<JiraTestConnectionResult> {
    try {
      const me = await this.request<{
        displayName?: string;
        emailAddress?: string;
        accountId?: string;
      }>("/rest/api/3/myself");

      return {
        connected: true,
        user: me.displayName ?? me.accountId ?? "Unknown",
        ...(me.emailAddress ? { email: me.emailAddress } : {}),
        serverUrl: this.baseUrl,
      };
    } catch (err) {
      return {
        connected: false,
        serverUrl: this.baseUrl,
        error: (err as Error).message,
      };
    }
  }

  async listProjects(query?: string): Promise<JiraProjectDTO[]> {
    const params = new URLSearchParams({
      maxResults: "50",
      orderBy: "name",
      ...(query ? { query } : {}),
    });

    const data = await this.request<{
      values: JiraProjectRaw[];
      total?: number;
    }>(`/rest/api/3/project/search?${params}`);

    return (data.values || []).map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      type: p.projectTypeKey,
      avatarUrl: p.avatarUrls?.["48x48"] ?? p.avatarUrls?.["32x32"] ?? null,
    }));
  }

  async listIssues(
    projectKey: string,
    options: {
      type?: string;
      types?: string[];
      status?: string;
      statuses?: string[];
      jql?: string;
      page?: number;
      pageSize?: number;
      nextPageToken?: string;
    } = {},
  ): Promise<JiraIssueListResponse> {
    const { type, types, status, statuses, jql, page = 1, pageSize = 25, nextPageToken } = options;

    let effectiveJql: string;
    if (jql) {
      effectiveJql = jql;
    } else {
      const parts = [`project = "${projectKey}"`];

      // Type filter — prefer array form (types), fall back to singular (type)
      const effectiveTypes = types?.length ? types : (type && type !== "all" ? [type] : []);
      if (effectiveTypes.length === 1) {
        parts.push(`issuetype = "${effectiveTypes[0]}"`);
      } else if (effectiveTypes.length > 1) {
        parts.push(`issuetype in (${effectiveTypes.map((t) => `"${t}"`).join(", ")})`);
      }

      // Status filter — use exact Jira status names (supports standard + custom statuses)
      const effectiveStatuses = statuses?.length ? statuses : (status ? [status] : []);
      if (effectiveStatuses.length === 1) {
        parts.push(`status = "${effectiveStatuses[0]}"`);
      } else if (effectiveStatuses.length > 1) {
        parts.push(`status in (${effectiveStatuses.map((s) => `"${s}"`).join(", ")})`);
      }

      effectiveJql = parts.join(" AND ") + " ORDER BY created DESC";
    }

    const body: Record<string, unknown> = {
      jql: effectiveJql,
      maxResults: pageSize,
      fields: [
        "summary", "issuetype", "parent", "priority", "status", "labels",
        "assignee", "customfield_10016", "created", "updated",
      ],
    };
    if (nextPageToken) {
      body.nextPageToken = nextPageToken;
    }

    const data = await this.request<{
      issues: JiraIssueRaw[];
      nextPageToken?: string;
      isLast?: boolean;
    }>("/rest/api/3/search/jql", {
      method: "POST",
      body: JSON.stringify(body),
    });

    const issues = (data.issues || []).map((issue) => this.toIssueSummaryDTO(issue));
    const isLast = data.isLast ?? issues.length < pageSize;

    return {
      issues,
      total: isLast && !nextPageToken ? issues.length : (page * pageSize) + (isLast ? 0 : 1),
      page,
      pageSize,
      ...(data.nextPageToken ? { nextPageToken: data.nextPageToken } : {}),
      isLast,
    };
  }

  async getIssue(issueKey: string): Promise<JiraIssueRaw> {
    // Validate issue key format (e.g., PROJ-123)
    if (!/^[A-Z][A-Z0-9_]+-\d+$/i.test(issueKey)) {
      throw new AppError(`Invalid Jira issue key format: "${issueKey}". Expected format: PROJ-123`, 400);
    }

    const fields = [
      "summary",
      "description",
      "issuetype",
      "parent",
      "priority",
      "status",
      "labels",
      "assignee",
      "reporter",
      "story_points",
      "customfield_10016",
      "comment",
      "attachment",
      "created",
      "updated",
    ].join(",");

    return this.request<JiraIssueRaw>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=${fields}`,
    );
  }

  async fetchAttachmentContent(url: string): Promise<Response> {
    try {
      const res = await this.requestBinaryUrl(url, this.authHeader);

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new AppError(body || `Jira attachment request failed with ${res.status}`, res.status >= 500 ? 502 : res.status);
      }

      return res;
    } catch (err) {
      if (err instanceof AppError) throw err;
      const cause = err instanceof Error && "cause" in err && err.cause instanceof Error
        ? ` (${err.cause.message})`
        : "";
      throw new AppError(`Jira attachment fetch failed: ${(err as Error).message}${cause}`, 502);
    }
  }

  async getIssuesBulk(issueKeys: string[]): Promise<JiraIssueRaw[]> {
    if (issueKeys.length === 0) return [];

    // Jira JQL IN clause with sanitized keys
    const sanitizedKeys = issueKeys.map((k) => k.replace(/[^A-Z0-9-]/gi, ""));
    const jql = `key IN (${sanitizedKeys.map((k) => `"${k}"`).join(",")})`;

    const fields = [
      "summary",
      "description",
      "issuetype",
      "parent",
      "priority",
      "status",
      "labels",
      "assignee",
      "reporter",
      "story_points",
      "customfield_10016",
      "comment",
      "attachment",
      "created",
      "updated",
    ];

    const data = await this.request<{
      issues: JiraIssueRaw[];
      isLast?: boolean;
    }>("/rest/api/3/search/jql", {
      method: "POST",
      body: JSON.stringify({
        jql,
        maxResults: issueKeys.length,
        fields,
      }),
    });

    return data.issues || [];
  }

  async searchIssues(
    jql: string,
    options: { page?: number; pageSize?: number; nextPageToken?: string } = {},
  ): Promise<JiraIssueListResponse> {
    const { page = 1, pageSize = 25, nextPageToken } = options;

    const body: Record<string, unknown> = {
      jql,
      maxResults: pageSize,
      fields: [
        "summary", "issuetype", "parent", "priority", "status", "labels",
        "assignee", "story_points", "customfield_10016", "created", "updated",
      ],
    };
    if (nextPageToken) {
      body.nextPageToken = nextPageToken;
    }

    const data = await this.request<{
      issues: JiraIssueRaw[];
      nextPageToken?: string;
      isLast?: boolean;
    }>("/rest/api/3/search/jql", {
      method: "POST",
      body: JSON.stringify(body),
    });

    const issues = (data.issues || []).map((issue) => this.toIssueSummaryDTO(issue));
    const isLast = data.isLast ?? issues.length < pageSize;

    return {
      issues,
      total: isLast && !nextPageToken ? issues.length : (page * pageSize) + (isLast ? 0 : 1),
      page,
      pageSize,
      ...(data.nextPageToken ? { nextPageToken: data.nextPageToken } : {}),
      isLast,
    };
  }

  async createIssue(payload: {
    projectKey: string;
    summary: string;
    description: string;
    issueType?: string;
    labels?: string[];
    priority?: string;
    parentKey?: string;
  }): Promise<{ key: string; id: string; self: string }> {
    // Convert description to ADF format - split by newlines and create proper paragraph/list structure
    const descriptionLines = payload.description.split("\n").filter(line => line.trim().length > 0);
    const adfContent: Array<Record<string, unknown>> = [];
    
    let currentList: Array<Record<string, unknown>> = [];
    let inList = false;
    
    for (const line of descriptionLines) {
      const trimmed = line.trim();
      
      // Check if line is a numbered list item (e.g., "1. Something")
      if (/^\d+\.\s/.test(trimmed)) {
        const text = trimmed.replace(/^\d+\.\s/, "");
        currentList.push({
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text }],
            },
          ],
        });
        inList = true;
      } else {
        // If we were building a list, add it now
        if (inList && currentList.length > 0) {
          adfContent.push({
            type: "orderedList",
            content: currentList,
          });
          currentList = [];
          inList = false;
        }
        
        // Add as paragraph (skip header-like lines like "Acceptance Criteria:")
        if (!trimmed.endsWith(":") || adfContent.length === 0) {
          adfContent.push({
            type: "paragraph",
            content: [{ type: "text", text: trimmed }],
          });
        } else {
          // Header-like line
          adfContent.push({
            type: "paragraph",
            content: [{ type: "text", text: trimmed, marks: [{ type: "strong" }] }],
          });
        }
      }
    }
    
    // Add any remaining list items
    if (inList && currentList.length > 0) {
      adfContent.push({
        type: "orderedList",
        content: currentList,
      });
    }
    
    const body = {
      fields: {
        project: { key: payload.projectKey },
        summary: payload.summary,
        description: {
          type: "doc",
          version: 1,
          content: adfContent.length > 0 ? adfContent : [
            {
              type: "paragraph",
              content: [{ type: "text", text: payload.description }],
            },
          ],
        },
        issuetype: { name: payload.issueType ?? "Story" },
        ...(payload.labels && payload.labels.length > 0 ? { labels: payload.labels } : {}),
        ...(payload.priority ? { priority: { name: payload.priority } } : {}),
        ...(payload.parentKey ? { parent: { key: payload.parentKey } } : {}),
      },
    };

    return this.request<{ key: string; id: string; self: string }>(
      "/rest/api/3/issue",
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
  }

  async updateIssue(
    issueKey: string,
    payload: {
      summary?: string;
      description?: string;
      labels?: string[];
      priority?: string;
    }
  ): Promise<void> {
    const fields: Record<string, unknown> = {};
    if (payload.summary) fields.summary = payload.summary;
    if (payload.description) {
      fields.description = {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: payload.description }],
          },
        ],
      };
    }
    if (payload.labels) fields.labels = payload.labels;
    if (payload.priority) fields.priority = { name: payload.priority };

    await this.request<void>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
      {
        method: "PUT",
        body: JSON.stringify({ fields }),
      }
    );
  }

  async createIssueLink(
    inwardIssueKey: string,
    outwardIssueKey: string,
    linkType: string = "Relates"
  ): Promise<void> {
    const body = {
      type: { name: linkType },
      inwardIssue: { key: inwardIssueKey },
      outwardIssue: { key: outwardIssueKey },
    };

    await this.request<void>(
      "/rest/api/3/issueLink",
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
  }

  async addComment(issueKey: string, bodyText: string): Promise<void> {
    await this.request<void>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`,
      {
        method: "POST",
        body: JSON.stringify({
          body: {
            type: "doc",
            version: 1,
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: bodyText }],
              },
            ],
          },
        }),
      }
    );
  }

  async deleteIssue(issueKey: string): Promise<void> {
    await this.request<undefined>(`/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
      method: "DELETE",
    });
  }

  async getProjectIssueTypes(projectKey: string): Promise<string[]> {
    try {
      const data = await this.request<{
        issueTypes: Array<{ name: string; subtask: boolean }>;
      }>(`/rest/api/3/project/${encodeURIComponent(projectKey)}`);
      
      // Filter out subtasks and return just the names
      return data.issueTypes
        .filter(it => !it.subtask)
        .map(it => it.name);
    } catch (err) {
      console.error(`[JiraClient] Failed to fetch issue types for ${projectKey}:`, (err as Error).message);
      return [];
    }
  }

  // ─── Private helpers ─────────────────────────────────────────────

  private toIssueSummaryDTO(issue: JiraIssueRaw): JiraIssueSummaryDTO {
    const f = issue.fields;
    return {
      key: issue.key,
      summary: f.summary,
      type: f.issuetype?.name ?? "Unknown",
      typeIconUrl: f.issuetype?.iconUrl ?? null,
      parentKey: f.parent?.key ?? null,
      parentSummary: f.parent?.fields?.summary ?? null,
      parentType: f.parent?.fields?.issuetype?.name ?? null,
      priority: f.priority?.name ?? null,
      status: f.status?.name ?? null,
      assignee: f.assignee?.displayName ?? null,
      storyPoints: f.story_points ?? f.customfield_10016 ?? null,
      labels: f.labels ?? [],
      created: f.created ?? null,
      updated: f.updated ?? null,
    };
  }
}
