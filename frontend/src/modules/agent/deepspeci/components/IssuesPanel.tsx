import { AlertTriangle, GitMerge, TestTube, Copy } from "lucide-react";
import type { DeepSpecResult } from "../types";

interface IssuesPanelProps {
  result: DeepSpecResult;
}

interface IssueSectionProps {
  title: string;
  icon: React.ReactNode;
  items: string[];
  color: "yellow" | "red" | "orange" | "blue";
}

/**
 * Normalizes a report array into flat strings.
 * The API can return:
 *   - string[]                           → kept as-is
 *   - {story_id, issues: string[]}[]     → "US-001: issue1; issue2"
 *   - {story_ids, description}[]         → "US-001 & US-002: description"
 *   - any other object                   → JSON fallback
 */
function normalizeReport(raw: unknown[]): string[] {
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      out.push(item);
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      // Skip items that explicitly report no issue found
      if (
        typeof obj.status === "string" &&
        /no.*(duplicate|conflict|issue)/i.test(obj.status)
      ) {
        continue;
      }
      // {story_id, issues[]}
      if (typeof obj.story_id === "string" && Array.isArray(obj.issues)) {
        const issues = (obj.issues as unknown[]).map(String).join("; ");
        out.push(issues ? `${obj.story_id}: ${issues}` : obj.story_id);
      // {story_ids[], description}
      } else if (Array.isArray(obj.story_ids) && typeof obj.description === "string") {
        const ids = (obj.story_ids as unknown[]).map(String).join(" & ");
        out.push(`${ids}: ${obj.description}`);
      // {story_id_1, story_id_2, duplicate?, conflict?, notes}  — conflict/duplicate pairs
      } else if (typeof obj.story_id_1 === "string" && typeof obj.story_id_2 === "string") {
        const flags: string[] = [];
        if (obj.duplicate) flags.push("duplicate");
        if (obj.conflict) flags.push("conflict");
        const label = flags.length ? flags.join(" & ") : "related";
        const notes = typeof obj.notes === "string" ? ` — ${obj.notes}` : "";
        out.push(`${obj.story_id_1} ↔ ${obj.story_id_2} (${label})${notes}`);
      // {story_id, message}
      } else if (typeof obj.story_id === "string" && typeof obj.message === "string") {
        out.push(`${obj.story_id}: ${obj.message}`);
      // {story_id, is_duplicate, duplicate_of, notes}  — per-story duplicate report from gate 7
      } else if (typeof obj.story_id === "string" && "is_duplicate" in obj) {
        if (!obj.is_duplicate) continue; // not a duplicate — suppress entirely
        const refs = Array.isArray(obj.duplicate_of)
          ? (obj.duplicate_of as unknown[]).map(String).join(", ")
          : typeof obj.duplicate_of === "string" && obj.duplicate_of
          ? obj.duplicate_of
          : null;
        const notesStr = Array.isArray(obj.notes)
          ? (obj.notes as unknown[]).map(String).join("; ")
          : typeof obj.notes === "string" ? obj.notes : "";
        out.push(
          `${obj.story_id} duplicates${refs ? `: ${refs}` : ""}${notesStr ? ` — ${notesStr}` : ""}`,
        );
      // {story_id, duplicate_of[]}  — duplicate pair from gate 7
      } else if (typeof obj.story_id === "string" && Array.isArray(obj.duplicate_of)) {
        const dups = (obj.duplicate_of as unknown[]).map(String);
        if (dups.length) out.push(`${obj.story_id} duplicates: ${dups.join(", ")}`);
      // {message} only
      } else if (typeof obj.message === "string") {
        out.push(obj.message);
      } else {
        // generic fallback — omit empty objects
        const s = JSON.stringify(obj);
        if (s !== "{}") out.push(s);
      }
    }
  }
  return out;
}

const COLOR_MAP = {
  yellow: {
    section: "bg-yellow-50 border-yellow-200",
    icon: "bg-yellow-100 text-yellow-700",
    title: "text-yellow-800",
    item: "text-yellow-700",
    bullet: "text-yellow-500",
  },
  red: {
    section: "bg-red-50 border-red-200",
    icon: "bg-red-100 text-red-700",
    title: "text-red-800",
    item: "text-red-700",
    bullet: "text-red-400",
  },
  orange: {
    section: "bg-orange-50 border-orange-200",
    icon: "bg-orange-100 text-orange-700",
    title: "text-orange-800",
    item: "text-orange-700",
    bullet: "text-orange-400",
  },
  blue: {
    section: "bg-blue-50 border-blue-200",
    icon: "bg-blue-100 text-blue-700",
    title: "text-blue-800",
    item: "text-blue-700",
    bullet: "text-blue-400",
  },
};

function IssueSection({ title, icon, items, color }: IssueSectionProps) {
  if (!items.length) return null;
  const c = COLOR_MAP[color];

  return (
    <div className={`rounded-xl border p-4 space-y-3 ${c.section}`}>
      <div className="flex items-center gap-2">
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${c.icon}`}>
          {icon}
        </div>
        <p className={`text-sm font-semibold ${c.title}`}>
          {title}
          <span className="ml-2 font-normal opacity-70">({items.length})</span>
        </p>
      </div>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2 text-sm">
            <span className={`mt-1 ${c.bullet}`}>•</span>
            <span className={c.item}>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function IssuesPanel({ result }: IssuesPanelProps) {
  const {
    ambiguity_report = [],
    conflict_report = [],
    testability_issues = [],
    duplication_report = [],
    critique_feedback,
  } = result;

  const ambiguity  = normalizeReport(ambiguity_report as unknown[]);
  const conflicts  = normalizeReport(conflict_report as unknown[]);
  const testability = normalizeReport(testability_issues as unknown[]);
  const duplicates = normalizeReport(duplication_report as unknown[]);

  const totalIssues =
    ambiguity.length + conflicts.length + testability.length + duplicates.length;

  if (totalIssues === 0 && !critique_feedback) return null;


  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold">
        Issues & Diagnostics
        {totalIssues > 0 && (
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            ({totalIssues} total)
          </span>
        )}
      </h3>

      <IssueSection
        title="Vague Language"
        icon={<AlertTriangle className="w-4 h-4" />}
        items={ambiguity}
        color="yellow"
      />
      <IssueSection
        title="Conflicts"
        icon={<GitMerge className="w-4 h-4" />}
        items={conflicts}
        color="red"
      />
      <IssueSection
        title="Testability"
        icon={<TestTube className="w-4 h-4" />}
        items={testability}
        color="orange"
      />
      <IssueSection
        title="Duplicates"
        icon={<Copy className="w-4 h-4" />}
        items={duplicates}
        color="blue"
      />

      {/* Critique feedback block */}
      {critique_feedback && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <p className="text-sm font-semibold">AI Critique Feedback</p>
          <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
            {critique_feedback}
          </p>
        </div>
      )}
    </div>
  );
}
