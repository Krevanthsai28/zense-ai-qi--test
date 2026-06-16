"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  Tag,
  Zap,
  Paperclip,
  MessageSquare,
  Link2,
  ExternalLink,
  Image as ImageIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getAuthToken, apiClient } from "@/lib/apiClient";
import type { NormalizedRequirement } from "../types";

const JIRA_LOGO_URL = "https://cdn.worldvectorlogo.com/logos/jira-1.svg";

interface JiraIssueDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requirement: NormalizedRequirement | null;
}

export function JiraIssueDetailModal({ open, onOpenChange, requirement }: JiraIssueDetailModalProps) {
  if (!requirement) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="flex-shrink-0 pb-2 border-b">
          <DialogTitle className="flex items-center gap-2 text-base">
            <img src={JIRA_LOGO_URL} alt="Jira" className="w-4 h-4 object-contain" />
            Issue Details
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pr-2 pb-4">
          <IssueDetailContent requirement={requirement} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Detail Content ────────────────────────────────────────────────────────────

function IssueDetailContent({ requirement }: { requirement: NormalizedRequirement }) {
  const metadata = (requirement.metadata ?? {}) as Record<string, unknown>;
  type LinkedIssue = { type: string; key: string; summary: string; status: string | null };
  const linkedIssues = (metadata.linkedIssues ?? []) as LinkedIssue[];
  const descriptionAttachments = (metadata.descriptionAttachments ?? []) as Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;

  const typeIconUrl = typeof metadata.typeIconUrl === "string" ? metadata.typeIconUrl : null;
  const issueType = typeof metadata.type === "string" ? metadata.type : null;
  const status = typeof metadata.status === "string" ? metadata.status : null;
  const assignee = typeof metadata.assignee === "string" ? metadata.assignee : null;
  const parentKey = typeof metadata.parentKey === "string" ? metadata.parentKey : null;
  const parentSummary = typeof metadata.parentSummary === "string" ? metadata.parentSummary : null;
  const confluenceLinks = (metadata.confluenceLinks ?? []) as Array<{ url: string; title: string }>;

  const attachments = useMemo(() => requirement.attachments ?? [], [requirement]);
  const images = attachments.filter((a) => a.mimeType.startsWith("image/"));
  const files = attachments.filter((a) => !a.mimeType.startsWith("image/"));
  const comments = requirement.comments ?? [];

  const allCommentLinks = Array.from(
    new Map(
      comments
        .flatMap((c) => c.links)
        .map((link) => [link.url, link] as const),
    ).values(),
  );
  const confluenceCommentLinks = allCommentLinks.filter((l) => isConfluenceUrl(l.url));
  const externalLinks = allCommentLinks.filter((l) => !isConfluenceUrl(l.url));

  const attachmentRequestKey = useMemo(
    () => attachments.map((a) => `${a.id}:${a.url}`).join("|"),
    [attachments],
  );
  const [attachmentBlobUrls, setAttachmentBlobUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (attachments.length === 0) return;
    let cancelled = false;
    const createdUrls: string[] = [];

    const load = async () => {
      const token = getAuthToken();
      const entries = await Promise.all(
        attachments.map(async (a) => {
          try {
            const res = await fetch(resolveAttachmentUrl(a.url), {
              headers: token ? { authorization: `Bearer ${token}` } : undefined,
              credentials: "include",
            });
            if (!res.ok) return null;
            const blob = await res.blob();
            const objectUrl = URL.createObjectURL(blob);
            createdUrls.push(objectUrl);
            return [a.id, objectUrl] as const;
          } catch {
            return null;
          }
        }),
      );
      if (cancelled) return;
      setAttachmentBlobUrls(
        Object.fromEntries(entries.filter((e): e is readonly [string, string] => Boolean(e))),
      );
    };

    void load();
    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [attachments, attachmentRequestKey]);

  return (
    <div className="space-y-4 py-1">
      {/* ─ Compact info bar: ID · Type · Status · Priority */}
      <div className="flex items-center gap-1.5 flex-wrap pb-3 border-b">
        <span className="text-sm font-mono font-bold text-primary">{requirement.sourceRef}</span>
        {typeIconUrl ? (
          <img src={typeIconUrl} alt={issueType ?? ""} className="w-4 h-4 object-contain" />
        ) : (
          <img src={JIRA_LOGO_URL} alt="Jira" className="w-4 h-4 object-contain" />
        )}
        {issueType && (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0">{issueType}</Badge>
        )}
        {status && (
          <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium", getStatusClass(status))}>
            {status}
          </span>
        )}
        {requirement.priority && (
          <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-medium", getPriorityClass(requirement.priority))}>
            {requirement.priority}
          </span>
        )}
      </div>

      {/* ─ Title */}
      <h3 className="text-base font-semibold leading-snug">{requirement.title}</h3>

      {/* ─ Metadata grid */}
      <div className="space-y-1.5">
        {parentKey && (
          <DetailRow
            label="Parent"
            value={
              <div className="flex items-center gap-1.5 text-xs">
                <span className="font-mono text-primary">{parentKey}</span>
                {parentSummary && <span className="text-muted-foreground truncate">{parentSummary}</span>}
              </div>
            }
          />
        )}
        {assignee && (
          <DetailRow
            label="Assignee"
            value={
              <div className="flex items-center gap-1.5">
                <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <span className="text-[9px] font-bold text-primary">{getInitials(assignee)}</span>
                </div>
                <span className="text-xs truncate">{assignee}</span>
              </div>
            }
          />
        )}
        {requirement.storyPoints !== null && (
          <DetailRow
            label="Story Pts"
            value={
              <div className="flex items-center gap-1">
                <Zap className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs font-medium">{requirement.storyPoints}</span>
              </div>
            }
          />
        )}
      </div>

      {/* ─ Labels */}
      {requirement.labels.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Tag className="w-3 h-3" /> Labels
          </p>
          <div className="flex flex-wrap gap-1">
            {requirement.labels.map((l) => (
              <Badge key={l} variant="secondary" className="text-[10px]">{l}</Badge>
            ))}
          </div>
        </div>
      )}

      {/* ─ Description */}
      {requirement.description && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1">Description</p>
          <LinkifiedText text={requirement.description} className="text-xs text-foreground/80 whitespace-pre-wrap" />
          {descriptionAttachments.length > 0 && (
            <div className="mt-2">
              <p className="text-[10px] font-medium text-muted-foreground mb-1">Referenced attachments</p>
              <AttachmentPreviewList attachments={descriptionAttachments} resolvedUrls={attachmentBlobUrls} compact />
            </div>
          )}
        </div>
      )}

      {/* ─ Acceptance Criteria */}
      {requirement.acceptanceCriteria.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1">Acceptance Criteria</p>
          <ol className="space-y-1">
            {requirement.acceptanceCriteria.map((ac, i) => (
              <li key={i} className="text-xs flex gap-1.5">
                <span className="text-muted-foreground flex-shrink-0">{i + 1}.</span>
                <span>{ac}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* ─ Screenshots */}
      {images.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
            <ImageIcon className="w-3 h-3" /> Screenshots
          </p>
          <AttachmentPreviewList attachments={images} resolvedUrls={attachmentBlobUrls} />
        </div>
      )}

      {/* ─ File Attachments */}
      {files.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Paperclip className="w-3 h-3" /> Attachments
          </p>
          <AttachmentPreviewList attachments={files} resolvedUrls={attachmentBlobUrls} compact />
        </div>
      )}

      {/* ─ Linked Issues */}
      {linkedIssues.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Link2 className="w-3 h-3" /> Linked Issues
          </p>
          <div className="space-y-1.5">
            {linkedIssues.map((link) => (
              <div key={link.key} className="flex items-start gap-1.5 text-xs">
                <span className="text-muted-foreground italic flex-shrink-0">{link.type}:</span>
                <span className="font-mono text-primary flex-shrink-0">{link.key}</span>
                <span className="truncate text-foreground/70">{link.summary}</span>
                {link.status && (
                  <span className={cn("text-[9px] px-1 rounded-full flex-shrink-0 font-medium", getStatusClass(link.status))}>
                    {link.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─ Confluence Links */}
      {(confluenceLinks.length > 0 || confluenceCommentLinks.length > 0) && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-sm bg-blue-600 text-white text-[8px] font-bold shrink-0">C</span>
            Confluence
          </p>
          <div className="space-y-1">
            {[...confluenceLinks.map((l) => ({ url: l.url, text: l.title })), ...confluenceCommentLinks].map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 hover:underline break-all group"
              >
                <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-sm bg-blue-600 text-white text-[8px] font-bold shrink-0">C</span>
                <span className="truncate group-hover:text-clip">{link.text || link.url}</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* ─ External Links */}
      {externalLinks.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <ExternalLink className="w-3 h-3" /> Links
          </p>
          <div className="space-y-1">
            {externalLinks.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs text-primary hover:underline break-all"
              >
                <ExternalLink className="w-3 h-3 flex-shrink-0" />
                <span>{link.text}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* ─ Comments */}
      {comments.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <MessageSquare className="w-3 h-3" /> Comments ({comments.length})
          </p>
          <div className="space-y-1.5">
            {comments.map((comment) => (
              <div key={comment.id} className="text-xs bg-muted/50 rounded p-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground/80">{comment.author}</span>
                  {comment.created && (
                    <span>{new Date(comment.created).toLocaleString()}</span>
                  )}
                </div>
                <LinkifiedText text={comment.body} className="text-foreground/80 whitespace-pre-wrap" />
                {comment.attachments.length > 0 && (
                  <div className="pt-0.5">
                    <p className="text-[10px] font-medium text-muted-foreground mb-1">Attachments</p>
                    <AttachmentPreviewList attachments={comment.attachments} resolvedUrls={attachmentBlobUrls} compact />
                  </div>
                )}
                {comment.links.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {comment.links.map((link) => (
                      <a
                        key={`${comment.id}-${link.url}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        <span>{link.text}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-[11px] text-muted-foreground w-20 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0">{value}</div>
    </div>
  );
}

function LinkifiedText({ text, className }: { text: string; className?: string }) {
  const segments = text.split(/(https?:\/\/[^\s)\]]+)/g);
  return (
    <p className={className}>
      {segments.map((segment, index) => {
        if (/^https?:\/\//.test(segment)) {
          return (
            <a
              key={`${segment}-${index}`}
              href={segment}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 break-all"
            >
              {segment}
            </a>
          );
        }
        return <span key={`${index}-${segment.slice(0, 12)}`}>{segment}</span>;
      })}
    </p>
  );
}

// ─── Auth-protected attachment helper ─────────────────────────────────────────

/** Ensures relative proxy paths are resolved to the backend origin. */
function resolveAttachmentUrl(url: string): string {
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  const base = apiClient.baseUrl().replace(/\/$/, "");
  return `${base}${url.startsWith("/") ? url : `/${url}`}`;
}

async function openAttachmentWithAuth(url: string, filename: string) {
  const resolved = resolveAttachmentUrl(url);
  const token = getAuthToken();
  try {
    const response = await fetch(resolved, {
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      credentials: "include",
    });
    if (!response.ok) {
      window.open(resolved, "_blank", "noopener,noreferrer");
      return;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  } catch {
    window.open(resolved, "_blank", "noopener,noreferrer");
  }
}

function AttachmentPreviewList({
  attachments,
  resolvedUrls,
  compact = false,
}: {
  attachments: Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;
  resolvedUrls?: Record<string, string>;
  compact?: boolean;
}) {
  if (attachments.length === 0) return null;
  const imageAttachments = attachments.filter((a) => a.mimeType.startsWith("image/"));
  const fileAttachments = attachments.filter((a) => !a.mimeType.startsWith("image/"));

  return (
    <div className="space-y-2">
      {imageAttachments.length > 0 && (
        <div className={cn("grid gap-1.5", compact ? "grid-cols-3" : "grid-cols-2")}>
          {imageAttachments.map((a) => {
            const blobUrl = resolvedUrls?.[a.id];
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => openAttachmentWithAuth(a.url, a.filename)}
                className="block group text-left"
              >
                {blobUrl ? (
                  <img
                    src={blobUrl}
                    alt={a.filename}
                    className={cn("w-full object-cover rounded border group-hover:opacity-80 transition-opacity", compact ? "h-14" : "h-16")}
                  />
                ) : (
                  <div className={cn("w-full bg-muted rounded border flex items-center justify-center", compact ? "h-14" : "h-16")}>
                    <ImageIcon className="w-5 h-5 text-muted-foreground" />
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">{a.filename}</p>
              </button>
            );
          })}
        </div>
      )}
      {fileAttachments.length > 0 && (
        <div className="space-y-1">
          {fileAttachments.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => openAttachmentWithAuth(a.url, a.filename)}
              className="flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <Paperclip className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{a.filename}</span>
              <span className="text-muted-foreground flex-shrink-0">({formatBytes(a.size)})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function isConfluenceUrl(url: string): boolean {
  return /confluence|atlassian\.net\/wiki/i.test(url);
}

function getInitials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / 1024 / 1024).toFixed(1)}MB`;
}

function getStatusClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "in progress") return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
  if (s === "to do" || s === "open") return "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300";
  if (s === "on hold") return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  if (s === "completed" || s === "done" || s === "resolved") return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300";
  if (s === "closed") return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  if (s === "blocked") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}

function getPriorityClass(priority: string): string {
  const p = priority.toLowerCase();
  if (p === "highest" || p === "critical") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  if (p === "high") return "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300";
  if (p === "medium") return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300";
  if (p === "low") return "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300";
  if (p === "lowest") return "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}
