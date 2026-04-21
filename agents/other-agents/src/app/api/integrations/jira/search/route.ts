import { NextRequest, NextResponse } from 'next/server';

type JiraSearchRequest = {
  baseUrl: string;
  email: string;
  apiToken: string;
  jql: string;
  maxResults?: number;
};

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

function basicAuthHeader(email: string, apiToken: string): string {
  const raw = `${email}:${apiToken}`;
  // Buffer is available in Node runtime (Next.js route handlers)
  const encoded = Buffer.from(raw, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

function clampMaxResults(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.max(1, Math.min(1000, Math.floor(n)));
}

function safeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function extractAdfText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;

  // Jira Cloud commonly returns Atlassian Document Format (ADF)
  // We extract a readable plain-text approximation.
  if (Array.isArray(node)) {
    return node.map(extractAdfText).filter(Boolean).join(' ');
  }

  if (typeof node === 'object') {
    if (typeof node.text === 'string') return node.text;
    if (Array.isArray(node.content)) return extractAdfText(node.content);
    // Some payloads use "description" as { content: ... }
    return Object.values(node).map(extractAdfText).filter(Boolean).join(' ');
  }

  return '';
}

function normalizeIssue(issue: any): JiraNormalizedIssue {
  const fields = issue?.fields || {};

  const descriptionRaw = fields.description;
  const description = extractAdfText(descriptionRaw).trim();

  return {
    key: String(issue?.key || ''),
    summary: String(fields.summary || ''),
    description,
    status: String(fields.status?.name || ''),
    issuetype: fields.issuetype?.name ? String(fields.issuetype.name) : undefined,
    created: String(fields.created || ''),
    updated: String(fields.updated || ''),
    priority: fields.priority?.name ? String(fields.priority.name) : undefined,
    assignee: fields.assignee?.displayName ? String(fields.assignee.displayName) : undefined,
  };
}

async function jiraSearchViaPost(params: {
  url: string;
  authHeader: string;
  jql: string;
  maxResults: number;
}) {
  const res = await fetch(params.url, {
    method: 'POST',
    headers: {
      Authorization: params.authHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jql: params.jql,
      maxResults: params.maxResults,
      fields: ['summary', 'description', 'status', 'issuetype', 'created', 'updated', 'priority', 'assignee'],
    }),
  });

  return res;
}

async function jiraSearchViaGet(params: {
  url: string;
  authHeader: string;
  jql: string;
  maxResults: number;
}) {
  const query = new URLSearchParams({
    jql: params.jql,
    maxResults: String(params.maxResults),
    fields: ['summary', 'description', 'status', 'issuetype', 'created', 'updated', 'priority', 'assignee'].join(','),
  });

  const res = await fetch(`${params.url}?${query.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: params.authHeader,
      Accept: 'application/json',
    },
  });

  return res;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as JiraSearchRequest;

    const baseUrl = String(body.baseUrl || '').trim();
    const email = String(body.email || '').trim();
    const apiToken = String(body.apiToken || '');
    const jql = String(body.jql || '').trim();
    const maxResults = clampMaxResults(body.maxResults);

    if (!baseUrl || !email || !apiToken) {
      return NextResponse.json(
        { error: 'Missing Jira credentials. Please provide Base URL, Email, and API Token.' },
        { status: 400 }
      );
    }

    if (!/^https:\/\//i.test(baseUrl)) {
      return NextResponse.json(
        { error: 'Jira Base URL must start with https:// (e.g., https://company.atlassian.net)' },
        { status: 400 }
      );
    }

    if (!jql) {
      return NextResponse.json({ error: 'JQL query is empty.' }, { status: 400 });
    }

    const url = `${safeBaseUrl(baseUrl)}/rest/api/3/search`;
    const authHeader = basicAuthHeader(email, apiToken);

    // Prefer POST (matches the request-body spec); fall back to GET if Jira disallows POST in this tenant.
    let res = await jiraSearchViaPost({ url, authHeader, jql, maxResults });
    if (res.status === 405 || res.status === 404) {
      res = await jiraSearchViaGet({ url, authHeader, jql, maxResults });
    }

    if (res.status === 401 || res.status === 403) {
      return NextResponse.json(
        { error: 'Authentication failed. Please verify Email and API Token.' },
        { status: 401 }
      );
    }

    if (res.status === 400) {
      const txt = await res.text().catch(() => '');
      return NextResponse.json(
        {
          error: 'JQL query error. Please verify your JQL syntax and permissions.',
          details: txt ? txt.slice(0, 2000) : undefined,
        },
        { status: 400 }
      );
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return NextResponse.json(
        { error: 'Failed to fetch from Jira. Please check connection and Base URL.', details: txt ? txt.slice(0, 2000) : undefined },
        { status: 502 }
      );
    }

    const json = await res.json();
    const issues = Array.isArray(json?.issues) ? json.issues : [];

    const normalized: JiraNormalizedIssue[] = issues
      .map(normalizeIssue)
      .filter((i: JiraNormalizedIssue) => i.key && i.summary);

    return NextResponse.json({
      issues: normalized,
      total: typeof json?.total === 'number' ? json.total : normalized.length,
      fetchedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    // Do not log tokens or request bodies here.
    const message = error?.message || 'Unknown error';
    return NextResponse.json(
      { error: `Connection error. ${message}` },
      { status: 500 }
    );
  }
}
