import { NextRequest, NextResponse } from 'next/server';
import { getAgentById } from '@/agents/registry';
import { promises as fs } from 'fs';
import path from 'path';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const idNum = Number(params.id);
  const agent = getAgentById(idNum);
  if (!agent) {
    return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
  }

  try {
    const inputFiles = await safeList(agent.inputFolder);
    const outputFiles = await safeList(agent.outputFolder);
    const manifestExists = await fileExists(path.join(agent.outputFolder, 'artifact.manifest.json'));

    return NextResponse.json({
      agentId: agent.id,
      name: agent.name,
      inputCount: inputFiles.length,
      outputCount: outputFiles.length,
      manifest: manifestExists ? 'present' : 'missing'
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Status failed' }, { status: 500 });
  }
}

async function safeList(dir: string): Promise<string[]> {
  try { return await fs.readdir(dir); } catch { return []; }
}

async function fileExists(p: string): Promise<boolean> {
  try { await fs.access(p); return true; } catch { return false; }
}
