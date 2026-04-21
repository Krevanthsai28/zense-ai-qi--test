import { NextRequest, NextResponse } from 'next/server';
import { getAgentById } from '@/agents/registry';
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { AgentOutput, AgentOutputFile, AgentExecutionMetadata, ArtifactManifest, ArtifactFileDescriptor } from '@/types';

function sha256(data: Buffer | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function getFileType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.json': return 'json';
    case '.md': return 'md';
    case '.html': return 'html';
    case '.xlsx': 
    case '.xls': return 'excel';
    case '.csv': return 'csv';
    case '.txt': return 'text';
    case '.js': return 'js';
    case '.ts': return 'ts';
    default: return 'unknown';
  }
}

async function ensureDir(dir: string) {
  try { await fs.access(dir); } catch { await fs.mkdir(dir, { recursive: true }); }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const idNum = Number(params.id);
  const agent = getAgentById(idNum);
  if (!agent) {
    return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
  }

  try {
    await ensureDir(agent.inputFolder);
    await ensureDir(agent.outputFolder);

    const inputNames = await fs.readdir(agent.inputFolder);
    const outputFiles: AgentOutputFile[] = [];

    // Naive runner: copy input files to output as-is (placeholder)
    for (const name of inputNames) {
      const src = path.join(agent.inputFolder, name);
      const dest = path.join(agent.outputFolder, name);
      const buf = await fs.readFile(src);
      await fs.writeFile(dest, buf);

      const stats = await fs.stat(dest);
      outputFiles.push({
        name,
        content: buf.toString('utf8'),
        type: getFileType(name),
        size: stats.size,
        path: dest,
        metadata: { copiedFrom: src }
      });
    }

    // Write manifest to output folder
    const manifest: ArtifactManifest = {
      schemaVersion: '1.0.0',
      artifactId: `artifact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      agentId: agent.id,
      createdAt: new Date().toISOString(),
      artifactType: (() => {
        const types = new Set(outputFiles.map(f => f.type));
        if (types.has('js') || types.has('ts')) return 'playwright';
        if (types.has('json') && !types.has('js') && !types.has('ts')) return 'json-bundle';
        if (types.has('md') && types.size === 1) return 'markdown';
        if (types.has('html') && types.size === 1) return 'html-report';
        return 'bundle';
      })(),
      files: await Promise.all(
        outputFiles.map(async (f) => {
          const buf = await fs.readFile(f.path);
          const stat = await fs.stat(f.path);
          return {
            name: f.name,
            path: f.path,
            type: f.type as any,
            size: stat.size,
            checksum: sha256(buf)
          } as ArtifactFileDescriptor;
        })
      )
    };

    await fs.writeFile(path.join(agent.outputFolder, 'artifact.manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    const metadata: AgentExecutionMetadata = {
      executionTime: 0,
      memoryUsed: 0,
      version: '1.0.0'
    };

    const result: AgentOutput = {
      agentId: agent.id,
      files: outputFiles,
      metadata
    };

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Run failed' }, { status: 500 });
  }
}
