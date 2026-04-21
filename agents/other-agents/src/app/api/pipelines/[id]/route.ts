import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';

const PIPELINES_DIR = path.join(process.cwd(), 'src', 'data', 'pipelines');

async function filePath(id: string) { return path.join(PIPELINES_DIR, `${id}.json`); }
async function ensureDir(dir: string) { try { await fs.access(dir); } catch { await fs.mkdir(dir, { recursive: true }); } }

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  await ensureDir(PIPELINES_DIR);
  const fp = await filePath(params.id);
  try {
    const content = await fs.readFile(fp, 'utf8');
    return NextResponse.json(JSON.parse(content));
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  await ensureDir(PIPELINES_DIR);
  const fp = await filePath(params.id);
  const body = await req.json();
  const payload = { ...body, id: params.id, modified: new Date().toISOString() };
  await fs.writeFile(fp, JSON.stringify(payload, null, 2), 'utf8');
  return NextResponse.json(payload);
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  await ensureDir(PIPELINES_DIR);
  const fp = await filePath(params.id);
  try {
    await fs.unlink(fp);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}
