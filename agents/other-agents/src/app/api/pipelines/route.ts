import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';

const PIPELINES_DIR = path.join(process.cwd(), 'src', 'data', 'pipelines');

async function ensureDir(dir: string) {
  try { await fs.access(dir); } catch { await fs.mkdir(dir, { recursive: true }); }
}

export async function GET() {
  await ensureDir(PIPELINES_DIR);
  const files = await fs.readdir(PIPELINES_DIR);
  const items = files.filter(f => f.endsWith('.json'));
  const result = [] as any[];
  for (const f of items) {
    try {
      const content = await fs.readFile(path.join(PIPELINES_DIR, f), 'utf8');
      result.push(JSON.parse(content));
    } catch {}
  }
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  await ensureDir(PIPELINES_DIR);
  const body = await req.json();
  const id = body?.id || `pipeline-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
  const file = path.join(PIPELINES_DIR, `${id}.json`);
  const payload = { ...body, id, created: new Date().toISOString(), modified: new Date().toISOString() };
  await fs.writeFile(file, JSON.stringify(payload, null, 2), 'utf8');
  return NextResponse.json(payload, { status: 201 });
}
