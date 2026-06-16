import type {
  JiraIssueRaw,
  JiraCommentRaw,
  JiraAttachmentRaw,
  JiraIssueLinkRaw,
  NormalizedRequirement,
  NormalizedAttachment,
  NormalizedComment,
  NormalizedExternalLink,
} from "./jira.types.js";

// ─── ADF → Plain Text ────────────────────────────────────────────────

type AdfNode = {
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

/**
 * Convert Atlassian Document Format to clean plain text.
 * No markdown symbols — just readable text with line breaks and indentation.
 */
export function adfToPlainText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as AdfNode;

  // Plain text node — strip all marks, return text only
  if (n.type === "text") {
    return n.text ?? "";
  }

  // Recursive content
  const children = (n.content ?? []).map((c) => adfToPlainText(c)).join("");

  switch (n.type) {
    case "doc":
      return children.trim();
    case "paragraph":
      return children.trim() + "\n\n";
    case "heading":
      return children.trim() + "\n\n";
    case "bulletList":
      return (n.content ?? [])
        .map((item) => "  • " + (item.content ?? []).map((c) => adfToPlainText(c)).join("").trim())
        .join("\n") + "\n\n";
    case "orderedList":
      return (n.content ?? [])
        .map(
          (item, i) =>
            `  ${i + 1}. ` + (item.content ?? []).map((c) => adfToPlainText(c)).join("").trim(),
        )
        .join("\n") + "\n\n";
    case "listItem":
      return children;
    case "codeBlock":
      return children.trim() + "\n\n";
    case "blockquote":
      return children
        .split("\n")
        .filter((l) => l.trim())
        .map((line) => "  " + line.trim())
        .join("\n") + "\n\n";
    case "rule":
      return "\n";
    case "hardBreak":
      return "\n";
    case "mention":
      return (n.attrs?.text as string) ?? "@user";
    case "emoji":
      return (n.attrs?.shortName as string) ?? "";
    case "mediaGroup":
    case "mediaSingle":
      return children;
    case "media":
      return `[Attachment: ${(n.attrs?.alt as string) ?? (n.attrs?.id as string) ?? "media"}]`;
    case "table":
      return children;
    case "tableRow":
      return (n.content ?? []).map((c) => adfToPlainText(c).trim()).join(" | ") + "\n";
    case "tableCell":
    case "tableHeader":
      return children;
    case "inlineCard":
      return (n.attrs?.url as string) ?? "";
    default:
      return children;
  }
}

function extractLinksFromAdf(node: unknown): NormalizedExternalLink[] {
  if (!node || typeof node !== "object") return [];

  const n = node as AdfNode;
  const links: NormalizedExternalLink[] = [];
  const seen = new Set<string>();

  const visit = (current: AdfNode) => {
    if (current.type === "text") {
      const href = current.marks?.find((mark) => mark.type === "link")?.attrs?.href;
      if (typeof href === "string" && href.trim()) {
        const text = (current.text ?? href).trim() || href;
        const key = `${href}::${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({ url: href, text });
        }
      }
    }

    if (current.type === "inlineCard") {
      const href = current.attrs?.url;
      if (typeof href === "string" && href.trim() && !seen.has(href)) {
        seen.add(href);
        links.push({ url: href, text: href });
      }
    }

    (current.content ?? []).forEach(visit);
  };

  visit(n);
  return links;
}

function appendMissingLinks(text: string, links: NormalizedExternalLink[]): string {
  if (links.length === 0) return text;

  const suffix = links
    .filter((link) => !text.includes(link.url))
    .map((link) => (link.text === link.url ? link.url : `${link.text}: ${link.url}`));

  if (suffix.length === 0) return text;
  return `${text}\n\n${suffix.join("\n")}`.trim();
}

function toProxyAttachmentUrl(url: string, filename: string): string {
  const params = new URLSearchParams({ url, filename });
  return `/integrations/sources/jira/attachments/proxy?${params.toString()}`;
}

type MediaReference = {
  id: string | null;
  name: string | null;
};

function extractMediaReferencesFromAdf(node: unknown): MediaReference[] {
  if (!node || typeof node !== "object") return [];

  const refs: MediaReference[] = [];
  const seen = new Set<string>();

  const visit = (current: AdfNode) => {
    if (current.type === "media") {
      const id = typeof current.attrs?.id === "string" ? current.attrs.id : null;
      const name = typeof current.attrs?.alt === "string" ? current.attrs.alt : null;
      const key = `${id ?? ""}::${name ?? ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        refs.push({ id, name });
      }
    }

    (current.content ?? []).forEach(visit);
  };

  visit(node as AdfNode);
  return refs;
}

function matchAttachmentsFromRefs(
  refs: MediaReference[],
  attachments: NormalizedAttachment[],
): NormalizedAttachment[] {
  if (refs.length === 0 || attachments.length === 0) return [];

  const matches = new Map<string, NormalizedAttachment>();
  for (const ref of refs) {
    const match = attachments.find((attachment) => {
      const sameId = ref.id ? attachment.id === ref.id : false;
      const sameName = ref.name
        ? attachment.filename.toLowerCase() === ref.name.toLowerCase()
        : false;
      return sameId || sameName;
    });

    if (match) {
      matches.set(match.id, match);
    }
  }

  return Array.from(matches.values());
}

/** Legacy alias for backward compatibility */
export function adfToMarkdown(node: unknown): string {
  return adfToPlainText(node);
}

// ─── Extract acceptance criteria from description ────────────────────

interface ACExtractionResult {
  criteria: string[];
  descriptionWithoutAC: string;
}

function extractAcceptanceCriteria(text: string): ACExtractionResult {
  const criteria: string[] = [];
  const lines = text.split("\n");
  let inACSection = false;
  let acStartIndex = -1;
  let acEndIndex = -1;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? "").trim();
    // Common AC headings (with or without markdown markers)
    if (/^(?:#{1,4}\s*)?(?:acceptance\s+criteria|ac)\s*:?\s*$/i.test(trimmed)) {
      inACSection = true;
      acStartIndex = i;
      continue;
    }
    // Another heading ends AC section
    if (inACSection && /^(?:#{1,4}\s)/.test(trimmed) && !/acceptance/i.test(trimmed)) {
      acEndIndex = i;
      inACSection = false;
      continue;
    }
    if (inACSection && trimmed.length > 0) {
      // Strip list markers, markdown noise, duplicated symbols
      const cleaned = trimmed
        .replace(/^[-*•]\s*/, "")
        .replace(/^\d+\.\s*/, "")
        .replace(/^#{1,4}\s*/, "")
        .replace(/\*\*/g, "")
        .replace(/\*/g, "")
        .trim();
      if (cleaned.length > 0) {
        criteria.push(cleaned);
      }
    }
  }
  if (inACSection && acEndIndex === -1) {
    acEndIndex = lines.length;
  }

  // Fallback: look for "Given ... When ... Then ..." patterns anywhere
  if (criteria.length === 0) {
    const gwtPattern = /given\s+.+?when\s+.+?then\s+.+/gi;
    const matches = text.match(gwtPattern);
    if (matches) {
      criteria.push(...matches.map((m) => m.trim()));
    }
  }

  // Remove AC section from description to prevent duplication
  let descriptionWithoutAC = text;
  if (acStartIndex >= 0 && acEndIndex > acStartIndex) {
    const before = lines.slice(0, acStartIndex);
    const after = lines.slice(acEndIndex);
    descriptionWithoutAC = [...before, ...after].join("\n");
  }

  // Deduplicate criteria
  const seen = new Set<string>();
  const uniqueCriteria = criteria.filter((c) => {
    const normalized = c.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });

  return { criteria: uniqueCriteria, descriptionWithoutAC };
}

// ─── Clean text: remove residual markdown artifacts ──────────────────

function cleanText(text: string): string {
  return text
    // Remove heading markers
    .replace(/^#{1,6}\s*/gm, "")
    // Remove bold/italic markers
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    // Remove strike
    .replace(/~~(.+?)~~/g, "$1")
    // Remove inline code backticks
    .replace(/`([^`]+)`/g, "$1")
    // Collapse multiple blank lines to max 2
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ─── Normalize a Jira issue ──────────────────────────────────────────

export function normalizeJiraIssue(raw: JiraIssueRaw): NormalizedRequirement {
  const f = raw.fields;

  // Description: handle ADF (object) or plain string
  let rawDescription = "";
  if (f.description) {
    if (typeof f.description === "string") {
      rawDescription = f.description;
    } else {
      rawDescription = adfToPlainText(f.description);
    }
  }

  // Extract AC and get cleaned description without AC section
  const { criteria: acceptanceCriteria, descriptionWithoutAC } =
    extractAcceptanceCriteria(rawDescription);

  // Clean description: remove markdown noise, collapse whitespace
  const description = cleanText(descriptionWithoutAC);

  // Attachments
  const attachments: NormalizedAttachment[] = (f.attachment ?? []).map(
    (a: JiraAttachmentRaw) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      url: toProxyAttachmentUrl(a.content, a.filename),
      ...(a.thumbnail ? { thumbnailUrl: toProxyAttachmentUrl(a.thumbnail, a.filename) } : {}),
      size: a.size,
    }),
  );

  const descriptionAttachmentRefs =
    typeof f.description === "string" ? [] : extractMediaReferencesFromAdf(f.description);
  const descriptionAttachments = matchAttachmentsFromRefs(descriptionAttachmentRefs, attachments);

  const comments: NormalizedComment[] = (f.comment?.comments ?? []).map((c: JiraCommentRaw) => {
    const author = c.author?.displayName ?? "Unknown";
    const links = typeof c.body === "string" ? [] : extractLinksFromAdf(c.body);
    const rawBody = typeof c.body === "string" ? c.body : adfToPlainText(c.body);
    const body = cleanText(appendMissingLinks(rawBody, links));
    const attachmentRefs = typeof c.body === "string" ? [] : extractMediaReferencesFromAdf(c.body);

    return {
      id: c.id,
      author,
      body,
      created: c.created ?? null,
      links,
      attachments: matchAttachmentsFromRefs(attachmentRefs, attachments),
    };
  });

  // Image links from attachments
  const imageLinks: string[] = attachments
    .filter((a) => a.mimeType.startsWith("image/"))
    .map((a) => a.url);

  // Issue links
  const rawLinks = (f.issuelinks as JiraIssueLinkRaw[] | undefined) ?? [];
  const linkedIssues = rawLinks.map((link) => {
    const isOutward = !!link.outwardIssue;
    const linked = isOutward ? link.outwardIssue : link.inwardIssue;
    return {
      type: isOutward ? link.type.outward : link.type.inward,
      key: linked?.key ?? "",
      summary: linked?.fields?.summary ?? "",
      status: linked?.fields?.status?.name ?? null,
    };
  }).filter((l) => l.key);

  // Story points
  const storyPoints = f.story_points ?? f.customfield_10016 ?? null;

  // Build raw text — clean, production-ready plaintext
  const rawTextParts = [f.summary, ""];
  if (description) {
    rawTextParts.push(description);
  }
  if (acceptanceCriteria.length > 0) {
    rawTextParts.push("", "Acceptance Criteria:");
    acceptanceCriteria.forEach((ac, i) => rawTextParts.push(`  ${i + 1}. ${ac}`));
  }
  if (comments.length > 0) {
    rawTextParts.push("", "Comments:");
    comments.slice(0, 3).forEach((comment) => {
      rawTextParts.push(`  [${comment.author}]: ${comment.body}`);
    });
    if (comments.length > 3) {
      rawTextParts.push(`  ...and ${comments.length - 3} more comments`);
    }
  }

  return {
    title: f.summary,
    description,
    acceptanceCriteria,
    comments,
    labels: f.labels ?? [],
    priority: f.priority?.name ?? null,
    storyPoints: typeof storyPoints === "number" ? storyPoints : null,
    attachments,
    imageLinks,
    metadata: {
      key: raw.key,
      type: f.issuetype?.name,
      typeIconUrl: f.issuetype?.iconUrl ?? null,
      status: f.status?.name,
      parentKey: f.parent?.key ?? null,
      parentSummary: f.parent?.fields?.summary ?? null,
      parentType: f.parent?.fields?.issuetype?.name ?? null,
      parentStatus: f.parent?.fields?.status?.name ?? null,
      assignee: f.assignee?.displayName ?? null,
      reporter: f.reporter?.displayName ?? null,
      created: f.created,
      updated: f.updated,
      linkedIssues,
      descriptionAttachments,
    },
    rawText: rawTextParts.join("\n"),
    source: "jira",
    sourceRef: raw.key,
  };
}

// ─── Format multiple requirements as text for DeepSpeci ──────────────

export function formatRequirementsAsText(requirements: NormalizedRequirement[]): string {
  const separator = "═══════════════════════════════════════════════════════════════════";
  const subSeparator = "───────────────────────────────────────────────────────────────────";

  return requirements
    .map((req, idx) => {
      const parts: string[] = [];
      parts.push(separator);
      parts.push(`REQUIREMENT ${idx + 1}: ${req.title}`);

      // Metadata line
      const meta: string[] = [];
      meta.push(`Source: ${req.source.toUpperCase()} — ${req.sourceRef}`);
      if (req.priority) meta.push(`Priority: ${req.priority}`);
      if (req.storyPoints !== null) meta.push(`Story Points: ${req.storyPoints}`);
      if (req.labels.length > 0) meta.push(`Labels: ${req.labels.join(", ")}`);
      parts.push(meta.join(" | "));
      parts.push(subSeparator);

      // Description
      parts.push("");
      parts.push("DESCRIPTION:");
      parts.push(req.description || "(No description provided)");

      // Acceptance Criteria
      if (req.acceptanceCriteria.length > 0) {
        parts.push("");
        parts.push("ACCEPTANCE CRITERIA:");
        req.acceptanceCriteria.forEach((ac, i) => parts.push(`  ${i + 1}. ${ac}`));
      }

      // Comments
      if (req.comments.length > 0) {
        parts.push("");
        parts.push("COMMENTS:");
        req.comments.slice(0, 5).forEach((comment) => parts.push(`  [${comment.author}]: ${comment.body}`));
        if (req.comments.length > 5) {
          parts.push(`  ...and ${req.comments.length - 5} more comments`);
        }
      }

      // Attachments
      if (req.imageLinks.length > 0) {
        parts.push("");
        parts.push("ATTACHMENTS (Images):");
        req.imageLinks.forEach((url) => parts.push(`  ${url}`));
      }

      parts.push(separator);
      return parts.join("\n");
    })
    .join("\n\n");
}
