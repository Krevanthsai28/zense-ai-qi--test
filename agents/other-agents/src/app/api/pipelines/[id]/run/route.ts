import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { PipelineEngine } from '@/orchestration/pipelineEngine';

const PIPELINES_DIR = path.join(process.cwd(), 'src', 'data', 'pipelines');
const engine = new PipelineEngine();

async function filePath(id: string) { return path.join(PIPELINES_DIR, `${id}.json`); }

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const fp = await filePath(params.id);
    const content = await fs.readFile(fp, 'utf8');
    const config = JSON.parse(content);
    // Start event-driven watchers for this pipeline
    engine.startEventDriven(config);
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Run failed' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  // Stop event-driven orchestration
  try {
    engine.stopEventDriven();
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Stop failed' }, { status: 500 });
  }
}
