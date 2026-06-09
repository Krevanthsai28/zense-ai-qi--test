"use client";

import { useState } from "react";
import { BookOpen, ChevronDown, Link, FolderOpen, StickyNote, FileIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface KBDocument {
  iconType: "link" | "folder" | "note" | "file";
  title: string;
  preview: string;
}

function getDocIcon(type: KBDocument["iconType"]) {
  switch (type) {
    case "link": return <Link className="w-4 h-4 text-blue-500" />;
    case "folder": return <FolderOpen className="w-4 h-4 text-amber-500" />;
    case "note": return <StickyNote className="w-4 h-4 text-green-500" />;
    default: return <FileIcon className="w-4 h-4 text-muted-foreground" />;
  }
}

function detectIconType(line: string): KBDocument["iconType"] {
  if (line.startsWith("\u{1F517}")) return "link";      // 🔗
  if (line.startsWith("\u{1F4C1}")) return "folder";    // 📁
  if (line.startsWith("\u{1F4DD}")) return "note";      // 📝
  return "file";
}

function stripEmoji(line: string): string {
  return line.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+\s*/u, "").trim();
}

function parseDocuments(ragContext: string): { source: string; docs: KBDocument[] }[] {
  const sources: { source: string; docs: KBDocument[] }[] = [];
  const sectionRegex = /===\s*(.+?)\s*===\n([\s\S]*?)(?=\n===|$)/g;
  let sectionMatch;

  while ((sectionMatch = sectionRegex.exec(ragContext)) !== null) {
    const sectionContent = sectionMatch[2].trim();
    if (!sectionContent) continue;

    const source = sectionMatch[1].trim();
    const docs: KBDocument[] = [];
    const lines = sectionContent.split("\n");

    let currentDoc: KBDocument | null = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Match all emoji prefixes used by DeepSpeci and CaseGeni knowledge clients:
      // 🔗📁📝✅📄 (original) + 📋🧪🔍 (added — used in standards, test patterns, connector results)
      const isDocStart = /^[\u{1F517}\u{1F4C1}\u{1F4DD}\u{2705}\u{1F4C4}\u{1F4CB}\u{1F9EA}\u{1F50D}]/u.test(trimmed);

      if (isDocStart) {
        if (currentDoc) docs.push(currentDoc);
        currentDoc = {
          iconType: detectIconType(trimmed),
          title: stripEmoji(trimmed),
          preview: "",
        };
      } else if (currentDoc) {
        const previewSoFar = currentDoc.preview;
        if (previewSoFar.length < 150) {
          currentDoc.preview = (previewSoFar ? previewSoFar + " " : "") + trimmed;
        }
      }
    }
    if (currentDoc) docs.push(currentDoc);

    if (docs.length > 0) {
      sources.push({ source, docs });
    }
  }

  return sources;
}

interface KnowledgeContextPanelProps {
  ragContext: string;
  /** Context label — e.g. "story generation" or "test case generation" */
  contextLabel?: string;
}

export function KnowledgeContextPanel({ ragContext, contextLabel = "generation" }: KnowledgeContextPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const sources = parseDocuments(ragContext);
  const totalDocs = sources.reduce((sum, s) => sum + s.docs.length, 0);

  if (totalDocs === 0) return null;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-muted/50 transition-colors"
      >
        <BookOpen className="w-5 h-5 text-primary" />
        <div className="flex-1">
          <h3 className="font-semibold text-sm">Knowledge Base Context Used</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {totalDocs} document{totalDocs !== 1 ? "s" : ""} from {sources.length} source{sources.length !== 1 ? "s" : ""} referenced during {contextLabel}
          </p>
        </div>
        <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-180")} />
      </button>
      {expanded && (
        <div className="border-t border-border px-5 py-4 space-y-4">
          {sources.map((source, i) => (
            <div key={i}>
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-3">
                {source.source}
              </h4>
              <div className="grid gap-2">
                {source.docs.map((doc, j) => (
                  <div key={j} className="flex items-start gap-3 rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
                    <span className="mt-0.5 shrink-0">{getDocIcon(doc.iconType)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{doc.title}</p>
                      {doc.preview && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{doc.preview}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
