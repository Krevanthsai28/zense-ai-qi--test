"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useIntegration } from "@/components/common/IntegrationContext";
import { useProjectStore, RequirementArtifact } from "@/components/common/ProjectStoreContext";

type ConnectionTestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

type JiraNormalizedIssue = {
  key: string;
  summary: string;
  description: string;
  status: string;
  issuetype?: string;
  created: string;
  updated: string;
  priority?: string;
  assignee?: string;
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return String(iso);
  }
}

export default function JiraConnectorView({ onClose }: { onClose: () => void }) {
  const { integrationConfig, updateJiraConnector } = useIntegration();
  const { ingestRequirements } = useProjectStore();

  const jiraConnector = integrationConfig.jiraConnector;

  const [connectionTest, setConnectionTest] = useState<ConnectionTestState>({ status: "idle" });
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [fetchStatus, setFetchStatus] = useState<"idle" | "fetching" | "ingested">("idle");
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importedIssues, setImportedIssues] = useState<JiraNormalizedIssue[]>([]);

  // Keep token input separate so we never display a saved token.
  const [apiTokenDraft, setApiTokenDraft] = useState<string>("");
  const [isTokenSaved, setIsTokenSaved] = useState<boolean>(false);

  const canTestConnection = useMemo(() => {
    const hasBaseUrl = jiraConnector.baseUrl.trim().length > 0;
    const hasEmail = jiraConnector.email.trim().length > 0;
    const token = (apiTokenDraft || jiraConnector.apiToken).trim();
    const hasToken = token.length > 0;
    return hasBaseUrl && hasEmail && hasToken;
  }, [jiraConnector.baseUrl, jiraConnector.email, jiraConnector.apiToken, apiTokenDraft]);

  const saveJiraConnection = () => {
    const tokenToSave = apiTokenDraft.trim() || jiraConnector.apiToken;

    updateJiraConnector({
      baseUrl: jiraConnector.baseUrl.trim(),
      email: jiraConnector.email.trim(),
      ...(tokenToSave ? { apiToken: tokenToSave } : {}),
    });

    setIsTokenSaved(!!tokenToSave);
    setApiTokenDraft("");
    setSaveMessage("Connection details saved.");
    setTimeout(() => setSaveMessage(null), 2000);
  };

  const testJiraConnection = async () => {
    setSaveMessage(null);
    setConnectionTest({ status: "testing" });

    const baseUrl = jiraConnector.baseUrl.trim();
    const email = jiraConnector.email.trim();
    const apiToken = (apiTokenDraft || jiraConnector.apiToken).trim();

    if (!baseUrl || !email || !apiToken) {
      setConnectionTest({
        status: "error",
        message: "Missing Jira credentials. Please provide Base URL, Email, and API Token.",
      });
      return;
    }

    try {
      const res = await fetch("/api/integrations/jira/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          email,
          apiToken,
          jql: jiraConnector.jql,
          maxResults: 1,
        }),
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg = (json && (json.error as string)) || "Failed to connect to Jira.";
        throw new Error(msg);
      }

      setConnectionTest({
        status: "success",
        message: "Connection successful. Jira credentials and JQL are valid.",
      });
    } catch (e: any) {
      setConnectionTest({
        status: "error",
        message: e?.message || "Failed to connect to Jira.",
      });
    }
  };

  const fetchJiraIssues = async (): Promise<{ issues: JiraNormalizedIssue[]; fetchedAt: string }> => {
    const res = await fetch("/api/integrations/jira/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: jiraConnector.baseUrl,
        email: jiraConnector.email,
        apiToken: jiraConnector.apiToken,
        jql: jiraConnector.jql,
        maxResults: jiraConnector.maxResults,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (json && (json.error as string)) || "Failed to fetch from Jira";
      throw new Error(msg);
    }

    return {
      issues: Array.isArray(json?.issues) ? (json.issues as JiraNormalizedIssue[]) : [],
      fetchedAt: typeof json?.fetchedAt === "string" ? (json.fetchedAt as string) : new Date().toISOString(),
    };
  };

  const transformJiraIssueToArtifact = (issue: JiraNormalizedIssue, importedAt: string): RequirementArtifact => {
    return {
      artifactId: issue.key,
      artifactType: "Requirement",
      title: issue.summary,
      description: issue.description,
      status: issue.status,
      source: "Jira",
      sourceId: issue.key,
      version: "v1.0",
      createdDate: issue.created,
      updatedDate: issue.updated,
      importedAt,
    };
  };

  const updateProjectStoreRequirements = (artifacts: RequirementArtifact[]) => {
    ingestRequirements(artifacts);
  };

  const handleFetchAndIngest = async () => {
    setImportMessage(null);
    setFetchStatus("fetching");

    try {
      if (!jiraConnector.baseUrl || !jiraConnector.email || !jiraConnector.apiToken) {
        throw new Error("Missing Jira credentials. Please save Base URL, Email, and API Token.");
      }

      const { issues, fetchedAt } = await fetchJiraIssues();

      if (!issues || issues.length === 0) {
        setImportedIssues([]);
        updateJiraConnector({ lastSyncTime: fetchedAt });
        setFetchStatus("ingested");
        setImportMessage("No requirements found");
        return;
      }

      setImportedIssues(issues);

      const importedAt = new Date().toISOString();
      const artifacts = issues.map((i) => transformJiraIssueToArtifact(i, importedAt));
      updateProjectStoreRequirements(artifacts);

      updateJiraConnector({ lastSyncTime: fetchedAt });

      setFetchStatus("ingested");
      setImportMessage(`${issues.length} requirements successfully imported from Jira`);
    } catch (e: any) {
      setFetchStatus("idle");
      setImportMessage(e?.message || "Failed to fetch requirements from Jira.");
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Jira Connector</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Connect to Jira, define a JQL query, and ingest User Stories into the Project Store.
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200">
          Done
        </button>
      </div>

      {/* SECTION 1: Connection Configuration */}
      <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Jira Connection Configuration</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">Store Jira connection settings for future ingestion runs.</p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Jira Base URL</label>
            <input
              value={jiraConnector.baseUrl}
              onChange={(e) => updateJiraConnector({ baseUrl: e.target.value })}
              placeholder="https://company.atlassian.net"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm dark:bg-slate-700 dark:text-slate-200"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">User Email</label>
            <input
              value={jiraConnector.email}
              onChange={(e) => updateJiraConnector({ email: e.target.value })}
              placeholder="user@company.com"
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm dark:bg-slate-700 dark:text-slate-200"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">API Token</label>
            <input
              type="password"
              value={apiTokenDraft}
              onChange={(e) => {
                setApiTokenDraft(e.target.value);
                setIsTokenSaved(false);
              }}
              placeholder={isTokenSaved ? "Saved" : "••••••••"}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm dark:bg-slate-700 dark:text-slate-200"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Token is stored in memory only and won’t be shown after saving.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center">
          <button
            type="button"
            onClick={testJiraConnection}
            disabled={!canTestConnection || connectionTest.status === "testing"}
            className="inline-flex items-center px-4 py-2 rounded-md bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
          >
            {connectionTest.status === "testing" ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Testing...
              </>
            ) : (
              "Test Connection"
            )}
          </button>

          <button
            type="button"
            onClick={saveJiraConnection}
            className="inline-flex items-center px-4 py-2 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-600"
          >
            Save Connection
          </button>

          {saveMessage && <span className="text-sm text-green-700">{saveMessage}</span>}
        </div>

        {connectionTest.status === "success" && (
          <div className="mt-3 flex items-center gap-2 text-sm text-green-700">
            <CheckCircle2 className="w-4 h-4" />
            <span>{connectionTest.message}</span>
          </div>
        )}

        {connectionTest.status === "error" && (
          <div className="mt-3 flex items-center gap-2 text-sm text-red-700">
            <AlertCircle className="w-4 h-4" />
            <span>{connectionTest.message}</span>
          </div>
        )}
      </section>

      {/* SECTION 2: JQL Configuration */}
      <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1">2. JQL Query Configuration</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">Define which Jira User Stories should be fetched.</p>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">JQL Query</label>
            <textarea
              value={jiraConnector.jql}
              onChange={(e) => updateJiraConnector({ jql: e.target.value })}
              rows={3}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm resize-none dark:bg-slate-700 dark:text-slate-200"
            />
          </div>

          <div className="max-w-xs">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Max Results</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={jiraConnector.maxResults}
              onChange={(e) => updateJiraConnector({ maxResults: parseInt(e.target.value, 10) || 1 })}
              className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm dark:bg-slate-700 dark:text-slate-200"
            />
          </div>
        </div>
      </section>

      {/* SECTION 3: Fetch & Ingest */}
      <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-1">3. Fetch & Ingest Requirements</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Fetch Jira issues via JQL and ingest them into the Project Store.
            </p>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500 dark:text-slate-400">Last Sync Time</div>
            <div className="text-sm text-slate-800 dark:text-slate-200">{formatDateTime(jiraConnector.lastSyncTime)}</div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={handleFetchAndIngest}
            disabled={fetchStatus === "fetching"}
            className="inline-flex items-center px-4 py-2 rounded-md bg-green-600 text-white text-sm font-medium hover:bg-green-700 disabled:opacity-50"
          >
            {fetchStatus === "fetching" ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Fetching...
              </>
            ) : (
              "Fetch User Stories from Jira"
            )}
          </button>

          {importMessage && (
            <span className={`text-sm ${fetchStatus === "ingested" ? "text-green-700" : "text-slate-700"}`}>
              {importMessage}
            </span>
          )}
        </div>

        {importedIssues.length > 0 && (
          <div className="mt-6">
            <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Imported Jira Requirements</h4>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/50 rounded-lg">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-left px-4 py-2">Jira ID</th>
                    <th className="text-left px-4 py-2">Title</th>
                    <th className="text-left px-4 py-2">Status</th>
                    <th className="text-left px-4 py-2">Last Updated</th>
                    <th className="text-left px-4 py-2">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {importedIssues.map((i) => (
                    <tr key={i.key} className="bg-white dark:bg-slate-800/40">
                      <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">{i.key}</td>
                      <td className="px-4 py-2 text-slate-800 dark:text-slate-200">{i.summary}</td>
                      <td className="px-4 py-2 text-slate-700 dark:text-slate-300">{i.status}</td>
                      <td className="px-4 py-2 text-slate-700 dark:text-slate-300">{formatDateTime(i.updated)}</td>
                      <td className="px-4 py-2 text-slate-700 dark:text-slate-300">Jira Connector</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
