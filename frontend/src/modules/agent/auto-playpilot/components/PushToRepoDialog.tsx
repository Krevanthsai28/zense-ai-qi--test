"use client";

import { useEffect, useState } from "react";
import { Loader2, GitBranch, ExternalLink, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { listRepoBranches } from "../services/auto-playpilot.service";
import { agentProxy } from "@/lib/agentClient";

type Provider = "github" | "azuredevops" | "gitlab" | "bitbucket";

interface PushToRepoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  configId: string;
  defaultCommitMessage?: string;
  /** Pre-fill values captured from the "Existing Framework" connect step. */
  prefillProvider?: Provider;
  prefillUrl?: string;
  prefillBranch?: string;
  prefillToken?: string;
}

const PROVIDER_LABELS: Record<Provider, string> = {
  github: "GitHub",
  azuredevops: "Azure DevOps",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
};

const PROVIDER_URL_HINTS: Record<Provider, string> = {
  github: "https://github.com/owner/repo",
  azuredevops: "https://dev.azure.com/org/project/_git/repo",
  gitlab: "https://gitlab.com/group/project",
  bitbucket: "https://bitbucket.org/workspace/repo",
};

export function PushToRepoDialog({
  open,
  onOpenChange,
  configId,
  defaultCommitMessage,
  prefillProvider,
  prefillUrl,
  prefillBranch,
  prefillToken,
}: PushToRepoDialogProps) {
  const [provider, setProvider] = useState<Provider>(prefillProvider ?? "github");
  const [url, setUrl] = useState(prefillUrl ?? "");
  const [branch, setBranch] = useState(prefillBranch || "main");
  const [token, setToken] = useState(prefillToken ?? "");
  const [initEmpty, setInitEmpty] = useState(false);
  const [commitMessage, setCommitMessage] = useState(defaultCommitMessage ?? "");
  const [commitMessageTouched, setCommitMessageTouched] = useState(false);
  const [fieldsTouched, setFieldsTouched] = useState(false);

  // Re-seed commit message when the dialog opens (or the suggested default changes)
  // unless the user has manually edited it.
  useEffect(() => {
    if (open && !commitMessageTouched) {
      setCommitMessage(defaultCommitMessage ?? "");
    }
  }, [open, defaultCommitMessage, commitMessageTouched]);

  // Re-seed repo fields from prefill when the dialog opens, unless the user
  // has already edited them in this session.
  useEffect(() => {
    if (open && !fieldsTouched) {
      if (prefillProvider) setProvider(prefillProvider);
      if (prefillUrl) setUrl(prefillUrl);
      if (prefillBranch) setBranch(prefillBranch);
      if (prefillToken) setToken(prefillToken);
    }
  }, [open, prefillProvider, prefillUrl, prefillBranch, prefillToken, fieldsTouched]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ mode: string; pullRequestUrl?: string; branch?: string; message?: string } | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchLoadError, setBranchLoadError] = useState<string | null>(null);

  const loadBranches = async () => {
    if (!url.trim()) {
      setBranchLoadError("Enter a repository URL first");
      return;
    }
    setLoadingBranches(true);
    setBranchLoadError(null);
    try {
      // Routed through the Common Backend (tenant integrations layer).
      const data = await listRepoBranches({
        url: url.trim(),
        token: token || undefined,
        provider,
      });
      const list: string[] = Array.isArray(data.branches) ? data.branches : [];
      setBranches(list);
      if (!list.includes(branch)) {
        setBranch(data.defaultBranch || list[0] || "main");
      }
    } catch (err) {
      setBranchLoadError(err instanceof Error ? err.message : String(err));
      setBranches([]);
    } finally {
      setLoadingBranches(false);
    }
  };

  const reset = () => {
    setError(null);
    setSuccess(null);
  };

  const handleSubmit = async () => {
    setError(null);
    setSuccess(null);
    if (!url.trim()) {
      setError("Repository URL is required");
      return;
    }
    if (!token.trim()) {
      setError("Personal access token is required");
      return;
    }
    setSubmitting(true);
    try {
      const data = await agentProxy<{
        success: boolean;
        error?: string;
        mode?: string;
        pullRequestUrl?: string;
        branch?: string;
        message?: string;
      }>("auto-playpilot", `api/push-to-repo/${configId}`, {
        method: "POST",
        body: {
          provider,
          url: url.trim(),
          branch: branch.trim() || "main",
          token,
          initEmpty,
          commitMessage: commitMessage.trim() || undefined,
        },
      });
      if (!data.success) {
        throw new Error(data.error || "Push failed");
      }
      setSuccess({
        mode: data.mode ?? "",
        pullRequestUrl: data.pullRequestUrl,
        branch: data.branch,
        message: data.message,
      });
      // Clear token from memory after successful push
      setToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Push failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="w-5 h-5" />
            Push to Repository
          </DialogTitle>
          <DialogDescription>
            Push the generated project to a remote repository. Your token is used only for this request and is not stored.
          </DialogDescription>
        </DialogHeader>

        {success ? (
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-800/40 dark:bg-emerald-950/30 p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-medium text-emerald-900 dark:text-emerald-100">
                    {success.mode === "no-op"
                      ? "Nothing to push"
                      : success.mode === "initial-commit"
                        ? `Initial commit pushed to ${success.branch}`
                        : `Branch pushed: ${success.branch}`}
                  </p>
                  {success.message && (
                    <p className="text-emerald-700 dark:text-emerald-300">{success.message}</p>
                  )}
                  {success.pullRequestUrl && (
                    <a
                      href={success.pullRequestUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline"
                    >
                      Open pull request <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="push-provider">Provider</Label>
              {prefillProvider ? (
                // Provider is locked to whatever the user selected when they
                // connected the existing framework — switching it here would
                // produce a mismatch against the cloned repo, so we just show
                // it read-only instead of a dropdown.
                <div
                  id="push-provider"
                  className="flex items-center justify-between h-9 px-3 rounded-md border border-input bg-muted/40 text-sm"
                  aria-readonly="true"
                >
                  <span className="font-medium">{PROVIDER_LABELS[provider]}</span>
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    From connected repo
                  </span>
                </div>
              ) : (
                <Select value={provider} onValueChange={(v) => { setProvider(v as Provider); setFieldsTouched(true); setBranches([]); }}>
                  <SelectTrigger id="push-provider">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PROVIDER_LABELS) as Provider[]).map((p) => (
                      <SelectItem key={p} value={p}>
                        {PROVIDER_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="push-url">Repository URL</Label>
              <Input
                id="push-url"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setFieldsTouched(true); setBranches([]); setBranchLoadError(null); }}
                placeholder={PROVIDER_URL_HINTS[provider]}
                autoComplete="off"
              />
              {prefillUrl && !fieldsTouched && (
                <p className="text-[11px] text-muted-foreground">
                  Pre-filled from your connected framework. Edit if you want to push elsewhere.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="push-branch">
                    {initEmpty ? "Initial branch" : "Base branch"}
                  </Label>
                  <button
                    type="button"
                    onClick={loadBranches}
                    disabled={loadingBranches || !url.trim()}
                    className="text-[10px] text-primary hover:underline disabled:opacity-50 disabled:no-underline"
                  >
                    {loadingBranches ? "Loading…" : branches.length > 0 ? "Refresh" : "Load branches"}
                  </button>
                </div>
                {branches.length > 0 ? (
                  <Select
                    value={branch}
                    onValueChange={(v) => { setBranch(v); setFieldsTouched(true); }}
                  >
                    <SelectTrigger id="push-branch">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem key={b} value={b}>
                          {b}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="push-branch"
                    value={branch}
                    onChange={(e) => { setBranch(e.target.value); setFieldsTouched(true); }}
                    placeholder="main"
                  />
                )}
                {branchLoadError && (
                  <p className="text-[10px] text-red-500 break-words">{branchLoadError}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="push-token">Personal access token</Label>
                <Input
                  id="push-token"
                  type="password"
                  value={token}
                  onChange={(e) => { setToken(e.target.value); setFieldsTouched(true); setBranches([]); }}
                  placeholder="ghp_••••"
                  autoComplete="off"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-3">
              <div className="space-y-0.5">
                <Label htmlFor="push-init-empty" className="text-sm font-medium">
                  Push as initial commit
                </Label>
                <p className="text-xs text-muted-foreground">
                  Enable for empty repos. When off, a feature branch + PR is created.
                </p>
              </div>
              <Switch
                id="push-init-empty"
                checked={initEmpty}
                onCheckedChange={setInitEmpty}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="push-commit">Commit message (optional)</Label>
              <Textarea
                id="push-commit"
                value={commitMessage}
                onChange={(e) => {
                  setCommitMessage(e.target.value);
                  setCommitMessageTouched(true);
                }}
                placeholder="feat: scaffold framework"
                rows={5}
                className="font-mono text-xs"
              />
              {defaultCommitMessage && (
                <p className="text-[11px] text-muted-foreground">
                  Auto-generated from your project. Edit freely or leave as-is.
                </p>
              )}
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button onClick={handleSubmit} disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Pushing…
                  </>
                ) : (
                  <>
                    <GitBranch className="w-4 h-4 mr-2" />
                    Push
                  </>
                )}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
