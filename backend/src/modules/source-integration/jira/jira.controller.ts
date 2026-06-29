import type { Request, Response, NextFunction } from "express";
import { sourceIntegrationService } from "../source-integration.service.js";
import { JiraClient } from "./jira.client.js";
import { normalizeJiraIssue, formatRequirementsAsText } from "./jira.normalizer.js";
import { NotFoundError } from "../../../core/errors/app-error.js";
import type { BulkNormalizeResponse } from "./jira.types.js";

async function getJiraClient(tenantId: string): Promise<JiraClient> {
  const config = await sourceIntegrationService.getResolvedConfig(tenantId, "jira");
  if (!config || !config.baseUrl || !config.email || !config.apiToken) {
    throw new NotFoundError(
      "Jira is not configured. Please add Jira credentials in Integrations.",
    );
  }
  return new JiraClient({
    baseUrl: config.baseUrl,
    email: config.email,
    apiToken: config.apiToken,
  });
}

export const jiraController = {
  async proxyAttachment(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const url = req.query["url"] as string | undefined;
      const filename = req.query["filename"] as string | undefined;

      if (!url) {
        res.status(400).json({ success: false, message: "url is required" });
        return;
      }

      const upstream = await client.fetchAttachmentContent(url);
      const contentType = upstream.headers.get("content-type");
      const contentLength = upstream.headers.get("content-length");
      const disposition = upstream.headers.get("content-disposition");

      if (contentType) res.setHeader("Content-Type", contentType);
      if (contentLength) res.setHeader("Content-Length", contentLength);
      res.setHeader(
        "Content-Disposition",
        disposition ?? `inline; filename="${(filename ?? "attachment").replace(/"/g, "")}"`,
      );
      res.setHeader("Cache-Control", "private, max-age=300");

      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.end(buffer);
    } catch (err) {
      next(err);
    }
  },

  async testConnection(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const result = await client.testConnection();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  async listProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const query = (req.query["query"] as string) || undefined;
      const projects = await client.listProjects(query);
      res.json({ success: true, data: projects });
    } catch (err) {
      next(err);
    }
  },

  async listIssues(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const projectKey = req.params["projectKey"] as string;
      const type = (req.query["type"] as string) || "";
      const typesRaw = (req.query["types"] as string) || "";
      const types = typesRaw ? typesRaw.split(",").map((t) => t.trim()).filter(Boolean) : [];
      const status = (req.query["status"] as string) || "";
      const statusesRaw = (req.query["statuses"] as string) || "";
      const statuses = statusesRaw ? statusesRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const jql = (req.query["jql"] as string) || "";
      const page = parseInt(req.query["page"] as string) || 1;
      const pageSize = Math.min(parseInt(req.query["pageSize"] as string) || 25, 50);
      const nextPageToken = (req.query["nextPageToken"] as string) || "";

      const result = await client.listIssues(projectKey, {
        ...(type ? { type } : {}),
        ...(types.length > 0 ? { types } : {}),
        ...(status ? { status } : {}),
        ...(statuses.length > 0 ? { statuses } : {}),
        ...(jql ? { jql } : {}),
        page,
        pageSize,
        ...(nextPageToken ? { nextPageToken } : {}),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  async getIssue(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const issueKey = (req.params["issueKey"] as string).trim().toUpperCase();
      console.log(`[jiraController.getIssue] Fetching: ${issueKey}`);
      const raw = await client.getIssue(issueKey);
      const normalized = normalizeJiraIssue(raw);
      res.json({ success: true, data: normalized });
    } catch (err) {
      console.error(`[jiraController.getIssue] Error:`, (err as Error).message);
      next(err);
    }
  },

  async bulkGetIssues(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const { issueKeys } = req.body as { issueKeys: string[] };

      if (!Array.isArray(issueKeys) || issueKeys.length === 0) {
        res.status(400).json({ success: false, message: "issueKeys array is required" });
        return;
      }
      if (issueKeys.length > 50) {
        res.status(400).json({ success: false, message: "Maximum 50 issues per request" });
        return;
      }

      const rawIssues = await client.getIssuesBulk(issueKeys);
      const requirements = rawIssues.map((raw) => normalizeJiraIssue(raw));
      const formattedText = formatRequirementsAsText(requirements);

      const response: BulkNormalizeResponse = {
        requirements,
        formattedText,
        totalImported: requirements.length,
      };

      res.json({ success: true, data: response });
    } catch (err) {
      next(err);
    }
  },

  async createIssue(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const { projectKey, summary, description, issueType, labels, priority } = req.body as {
        projectKey: string;
        summary: string;
        description: string;
        issueType?: string;
        labels?: string[];
        priority?: string;
      };

      if (!projectKey || !summary || !description) {
        res.status(400).json({ success: false, message: "projectKey, summary, and description are required" });
        return;
      }

      const result = await client.createIssue({
        projectKey,
        summary,
        description,
        ...(issueType ? { issueType } : {}),
        ...(labels ? { labels } : {}),
        ...(priority ? { priority } : {}),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  async bulkCreateIssues(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const { issues, createLinks, epicSummary, existingEpicKey } = req.body as {
        issues: Array<{
          projectKey: string;
          summary: string;
          description: string;
          issueType?: string;
          labels?: string[];
          priority?: string;
          mode?: "create" | "update";
          sourceIssueKey?: string;
        }>;
        createLinks?: boolean;
        epicSummary?: string;
        epicDescription?: string;
        existingEpicKey?: string;  // reuse this Epic instead of creating a new one
      };

      if (!Array.isArray(issues) || issues.length === 0) {
        res.status(400).json({ success: false, message: "issues array is required" });
        return;
      }
      if (issues.length > 50) {
        res.status(400).json({ success: false, message: "Maximum 50 issues per request" });
        return;
      }

      // Get valid issue types for the first project (all issues should be same project)
      const projectKey = issues[0]?.projectKey;
      let validIssueTypes: string[] = [];
      if (projectKey) {
        try {
          validIssueTypes = await client.getProjectIssueTypes(projectKey);
          console.log(`[bulkCreateIssues] Valid issue types for ${projectKey}:`, validIssueTypes);
        } catch (err) {
          console.warn(`[bulkCreateIssues] Failed to fetch issue types:`, (err as Error).message);
        }
      }

      // Use existing Epic or create a new one if epicSummary is provided
      let epicKey: string | null = existingEpicKey ?? null;
      if (!epicKey && epicSummary && projectKey) {
        try {
          const epicIssueType = validIssueTypes.includes("Epic") ? "Epic" : null;
          if (epicIssueType) {
            // Build a description from the story list
            const storyLines = issues
              .map((iss, i) => `${i + 1}. ${iss.summary}`)
              .join("\n");
            const epicDesc =
              `Stories in this Epic:\n${storyLines}`;
            const epic = await client.createIssue({
              projectKey,
              summary: epicSummary,
              description: epicDesc,
              issueType: "Epic",
              labels: ["demo-pack", "deepspeci"],
            });
            epicKey = epic.key;
            console.log(`[bulkCreateIssues] Created Epic: ${epicKey}`);
          } else {
            console.warn(`[bulkCreateIssues] Epic issue type not available in ${projectKey}, skipping Epic creation`);
          }
        } catch (epicErr) {
          console.warn(`[bulkCreateIssues] Epic creation failed (non-fatal):`, (epicErr as Error).message);
        }
      }

      const results: Array<{
        key: string;
        id: string;
        success: boolean;
        error?: string;
        mode?: "create" | "update";
        sourceIssueKey?: string;
        linked?: boolean;
        commentedOnSource?: boolean;
        descriptionTraceAdded?: boolean;
      }> = [];

      for (const issue of issues) {
        try {
          const mode = issue.mode ?? "create";
          const sourceIssueKey = issue.sourceIssueKey;
          let linked = false;
          let commentedOnSource = false;
          let descriptionTraceAdded = false;

          // Use the first valid issue type if the requested type is not available
          let issueType: string = issue.issueType || "Task";
          if (validIssueTypes.length > 0 && !validIssueTypes.includes(issueType)) {
            // Try common types in order of preference
            const preferredTypes = ["Story", "Task", "Bug", "Epic"];
            const fallback = preferredTypes.find(t => validIssueTypes.includes(t)) ?? validIssueTypes[0] ?? "Task";
            console.log(`[bulkCreateIssues] Issue type '${issueType}' not valid, using '${fallback}'`);
            issueType = fallback;
          }

          if (mode === "update") {
            if (!sourceIssueKey) {
              throw new Error("Update mode requires a source issue key");
            }

            await client.updateIssue(sourceIssueKey, {
              summary: issue.summary,
              description: issue.description,
              ...(issue.labels ? { labels: issue.labels } : {}),
              ...(issue.priority ? { priority: issue.priority } : {}),
            });
            descriptionTraceAdded = true;

            results.push({
              key: sourceIssueKey,
              id: sourceIssueKey,
              success: true,
              mode,
              sourceIssueKey,
              linked,
              commentedOnSource,
              descriptionTraceAdded,
            });
            continue;
          }

          const created = await client.createIssue({
            ...issue,
            issueType,
            ...(epicKey ? { parentKey: epicKey } : {}),
          });

          await client.updateIssue(created.key, {
            description: issue.description,
            ...(issue.labels ? { labels: issue.labels } : {}),
            ...(issue.priority ? { priority: issue.priority } : {}),
          });
          descriptionTraceAdded = true;

          if (createLinks && sourceIssueKey) {
            try {
              console.log(`[bulkCreateIssues] Creating Related link: ${created.key} -> ${sourceIssueKey}`);
              await client.createIssueLink(created.key, sourceIssueKey, "Relates");
              linked = true;
            } catch (linkErr) {
              console.warn(`[bulkCreateIssues] Failed to link ${created.key} to ${sourceIssueKey}:`, (linkErr as Error).message);
            }
          }

          if (sourceIssueKey) {
            try {
              const commentText = linked
                ? `Generated ${created.key} by agent and linked with the source.`
                : `Generated ${created.key} by agent.`;
              await client.addComment(sourceIssueKey, commentText);
              commentedOnSource = true;
            } catch (commentErr) {
              console.warn(`[bulkCreateIssues] Failed to comment on ${sourceIssueKey}:`, (commentErr as Error).message);
            }
          }

          try {
            await client.addComment(created.key, `Generated ${created.key} by agent.`);
          } catch (commentErr) {
            console.warn(`[bulkCreateIssues] Failed to comment on created issue ${created.key}:`, (commentErr as Error).message);
          }

          results.push({
            key: created.key,
            id: created.id,
            success: true,
            mode,
            ...(sourceIssueKey ? { sourceIssueKey } : {}),
            linked,
            commentedOnSource,
            descriptionTraceAdded,
          });
        } catch (issueErr) {
          console.error(`[bulkCreateIssues] Failed to create issue:`, (issueErr as Error).message);
          results.push({ 
            key: "", 
            id: "", 
            success: false, 
            error: (issueErr as Error).message,
            mode: issue.mode ?? "create",
            ...(issue.sourceIssueKey ? { sourceIssueKey: issue.sourceIssueKey } : {}),
          });
        }
      }

      const successCount = results.filter(r => r.success).length;
      const failureCount = results.filter(r => !r.success).length;

      res.json({
        success: true,
        data: {
          results,
          epicKey: epicKey ?? undefined,
          summary: {
            total: issues.length,
            created: successCount,
            failed: failureCount,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async bulkDeleteIssues(req: Request, res: Response, next: NextFunction) {
    try {
      const client = await getJiraClient(req.user!.tenantId);
      const { issueKeys } = req.body as { issueKeys: string[] };

      if (!Array.isArray(issueKeys) || issueKeys.length === 0) {
        res.status(400).json({ success: false, message: "issueKeys array is required" });
        return;
      }

      const sanitized = issueKeys.map((k) => String(k).replace(/[^A-Z0-9-]/gi, ""));
      const deleted: string[] = [];
      const failed: { key: string; error: string }[] = [];

      // Find children first (Epic children via parentKey JQL)
      const inClause = sanitized.map((k) => `"${k}"`).join(", ");
      let childKeys: string[] = [];
      try {
        const childSearch = await client.searchIssues(
          `parentKey in (${inClause})`,
          { pageSize: 100 },
        );
        childKeys = childSearch.issues.map((i) => i.key);
        console.log(`[bulkDeleteIssues] Found ${childKeys.length} child issues:`, childKeys);
      } catch (e) {
        console.warn("[bulkDeleteIssues] Child search failed (non-fatal):", (e as Error).message);
      }

      // Delete children before parents
      for (const key of childKeys) {
        if (sanitized.includes(key)) continue; // already in the explicit list
        try {
          await client.deleteIssue(key);
          deleted.push(key);
          console.log(`[bulkDeleteIssues] Deleted child: ${key}`);
        } catch (e) {
          failed.push({ key, error: (e as Error).message });
          console.warn(`[bulkDeleteIssues] Failed to delete child ${key}:`, (e as Error).message);
        }
      }

      // Delete the explicitly requested issues
      for (const key of sanitized) {
        try {
          await client.deleteIssue(key);
          deleted.push(key);
          console.log(`[bulkDeleteIssues] Deleted: ${key}`);
        } catch (e) {
          failed.push({ key, error: (e as Error).message });
          console.warn(`[bulkDeleteIssues] Failed to delete ${key}:`, (e as Error).message);
        }
      }

      res.json({
        success: true,
        data: { deleted, failed, summary: { total: deleted.length + failed.length, deleted: deleted.length, failed: failed.length } },
      });
    } catch (err) {
      next(err);
    }
  },
};
