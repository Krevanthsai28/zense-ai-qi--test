/**
 * Data Transfer Service - Manages data movement between agents
 */

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { getAgentById } from '@/agents/registry';
import type { DataTransferJob, DataTransformation, AgentInputFile, AgentOutputFile, ArtifactManifest, ArtifactFileDescriptor } from '@/types';

export class DataTransferService {
  private jobs: Map<string, DataTransferJob> = new Map();

  async transferData(
    fromAgentId: number,
    toAgentId: number,
    sourceFiles: string[],
    transformations?: DataTransformation[]
  ): Promise<string> {
    const jobId = this.generateJobId();
    const fromAgent = getAgentById(fromAgentId);
    const toAgent = getAgentById(toAgentId);

    if (!fromAgent || !toAgent) {
      throw new Error(`Invalid agent IDs: ${fromAgentId} -> ${toAgentId}`);
    }

    // Validate compatibility
    if (!this.areAgentsCompatible(fromAgentId, toAgentId)) {
      throw new Error(`Agents ${fromAgentId} and ${toAgentId} are not compatible`);
    }

    // Create transfer job
    const job: DataTransferJob = {
      id: jobId,
      fromAgent: fromAgentId,
      toAgent: toAgentId,
      sourceFiles,
      targetFiles: [],
      status: 'pending',
      progress: 0,
      transformations
    };

    this.jobs.set(jobId, job);

    try {
      // Execute transfer
      await this.executeTransfer(job);
      job.status = 'completed';
      job.progress = 100;
    } catch (error) {
      job.status = 'error';
      job.error = error instanceof Error ? error.message : 'Unknown error';
      throw error;
    }

    return jobId;
  }

  private async executeTransfer(job: DataTransferJob): Promise<void> {
    const fromAgent = getAgentById(job.fromAgent)!;
    const toAgent = getAgentById(job.toAgent)!;

    job.status = 'copying';
    job.progress = 10;

    // Read source files
    const sourceFiles = await Promise.all(
      job.sourceFiles.map(async (filePath) => {
        const fullPath = path.resolve(fromAgent.outputFolder, filePath);
        const content = await fs.readFile(fullPath);
        const stats = await fs.stat(fullPath);
        const checksum = this.sha256(content);
        return {
          name: path.basename(filePath),
          content: content.toString('utf8'),
          type: this.getFileType(filePath),
          size: stats.size,
          metadata: { originalPath: filePath }
        };
      })
    );

    job.progress = 30;

    // Try to read existing manifest from source output folder
    const sourceManifest = await this.readManifest(fromAgent.outputFolder);

    // Apply transformations if needed
    let transformedFiles: AgentInputFile[] = sourceFiles;
    if (job.transformations && job.transformations.length > 0) {
      transformedFiles = await this.applyTransformations(sourceFiles, job.transformations);
    }

    job.progress = 70;

    // Ensure target directory exists
    await this.ensureDirectoryExists(toAgent.inputFolder);

    // Write target files
    const targetFiles: string[] = [];
    for (const file of transformedFiles) {
      const targetPath = path.join(toAgent.inputFolder, file.name);
      await fs.writeFile(targetPath, file.content);
      targetFiles.push(file.name);
    }

    job.targetFiles = targetFiles;
    job.progress = 100;

    // Generate manifest for target input folder to standardize downstream consumption
    const manifest = this.buildManifest({
      agentId: fromAgent.id,
      sessionId: undefined,
      artifactType: this.inferArtifactType(transformedFiles),
      files: await Promise.all(
        targetFiles.map(async (name) => {
          const p = path.join(toAgent.inputFolder, name);
          const buf = await fs.readFile(p);
          const stat = await fs.stat(p);
          return {
            name,
            path: p,
            type: this.getFileType(name),
            size: stat.size,
            checksum: this.sha256(buf)
          } as ArtifactFileDescriptor;
        })
      ),
      notes: sourceManifest ? [`Derived from ${fromAgent.name} output manifest ${sourceManifest.artifactId}`] : undefined,
      metadata: { toAgentId: toAgent.id, transferJobId: job.id }
    });
    await this.writeManifest(toAgent.inputFolder, manifest);
  }

  private async applyTransformations(
    files: AgentInputFile[],
    transformations: DataTransformation[]
  ): Promise<AgentInputFile[]> {
    let result = [...files];

    for (const transformation of transformations) {
      switch (transformation.type) {
        case 'format':
          result = await this.transformFormat(result, transformation.config);
          break;
        case 'structure':
          result = await this.transformStructure(result, transformation.config);
          break;
        case 'filter':
          result = await this.filterData(result, transformation.config);
          break;
        case 'merge':
          result = await this.mergeFiles(result, transformation.config);
          break;
      }
    }

    return result;
  }

  private async transformFormat(
    files: AgentInputFile[],
    config: Record<string, any>
  ): Promise<AgentInputFile[]> {
    return files.map(file => {
      if (config.from === 'json' && config.to === 'md') {
        // Convert JSON to Markdown
        try {
          const data = JSON.parse(file.content as string);
          const markdown = this.jsonToMarkdown(data);
          return {
            ...file,
            content: markdown,
            type: 'md',
            name: file.name.replace('.json', '.md')
          };
        } catch (error) {
          return file; // Return original if transformation fails
        }
      }
      // Add more format transformations as needed
      return file;
    });
  }

  private async transformStructure(
    files: AgentInputFile[],
    config: Record<string, any>
  ): Promise<AgentInputFile[]> {
    // Basic structure transformation: wrap JSON content under a root key or remap
    return files.map(file => {
      if (file.type === 'json') {
        try {
          const obj = JSON.parse(String(file.content));
          const rootKey = (config && config.rootKey) || 'data';
          const wrapped = { [rootKey]: obj };
          const content = JSON.stringify(wrapped, null, 2);
          return { ...file, content };
        } catch {
          return file;
        }
      }
      return file;
    });
  }

  private async filterData(
    files: AgentInputFile[],
    config: Record<string, any>
  ): Promise<AgentInputFile[]> {
    const includeExtensions: string[] = (config && config.includeExtensions) || [];
    const includeNames: string[] = (config && config.includeNames) || [];
    const excludeNames: string[] = (config && config.excludeNames) || [];

    return files.filter(file => {
      const extOk = includeExtensions.length === 0 || includeExtensions.includes(file.type);
      const nameOk = includeNames.length === 0 || includeNames.includes(file.name);
      const excluded = excludeNames.includes(file.name);
      return extOk && nameOk && !excluded;
    });
  }

  private async mergeFiles(
    files: AgentInputFile[],
    config: Record<string, any>
  ): Promise<AgentInputFile[]> {
    if (files.length <= 1) return files;

    // Merge multiple files into one
    const mergedContent = files.map(f => f.content).join('\n\n---\n\n');
    const mergedFile: AgentInputFile = {
      name: config.outputName || 'merged-input.md',
      content: mergedContent,
      type: config.outputType || 'md',
      size: mergedContent.length,
      metadata: {
        sourceFiles: files.map(f => f.name),
        mergedAt: new Date().toISOString()
      }
    };

    return [mergedFile];
  }

  private jsonToMarkdown(data: any): string {
    if (typeof data !== 'object' || data === null) {
      return String(data);
    }

    let markdown = '';
    for (const [key, value] of Object.entries(data)) {
      markdown += `## ${key}\n\n`;
      if (typeof value === 'object') {
        markdown += '```json\n';
        markdown += JSON.stringify(value, null, 2);
        markdown += '\n```\n\n';
      } else {
        markdown += `${value}\n\n`;
      }
    }
    return markdown;
  }

  private areAgentsCompatible(fromAgentId: number, toAgentId: number): boolean {
    const fromAgent = getAgentById(fromAgentId);
    const toAgent = getAgentById(toAgentId);
    
    if (!fromAgent || !toAgent) return false;
    
    return fromAgent.outputFormats.some(format => 
      toAgent.inputFormats.includes(format)
    );
  }

  private getFileType(filePath: string): string {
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

  private inferArtifactType(files: AgentInputFile[]): string {
    const types = new Set(files.map(f => f.type));
    if (types.has('js') || types.has('ts')) return 'playwright';
    if (types.has('json') && !types.has('js') && !types.has('ts')) return 'json-bundle';
    if (types.has('md') && types.size === 1) return 'markdown';
    if (types.has('html') && types.size === 1) return 'html-report';
    return 'bundle';
  }

  private sha256(data: Buffer | string): string {
    const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    return crypto.createHash('sha256').update(buf).digest('hex');
  }

  private async readManifest(dir: string): Promise<ArtifactManifest | null> {
    const manifestPath = path.join(dir, 'artifact.manifest.json');
    try {
      const content = await fs.readFile(manifestPath, 'utf8');
      const manifest = JSON.parse(content) as ArtifactManifest;
      return manifest;
    } catch {
      return null;
    }
  }

  private async writeManifest(dir: string, manifest: ArtifactManifest): Promise<void> {
    const manifestPath = path.join(dir, 'artifact.manifest.json');
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  }

  private buildManifest(params: {
    agentId: number;
    sessionId?: string;
    artifactType: string;
    files: ArtifactFileDescriptor[];
    notes?: string[];
    metadata?: Record<string, any>;
  }): ArtifactManifest {
    return {
      schemaVersion: '1.0.0',
      artifactId: `artifact-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      agentId: params.agentId,
      sessionId: params.sessionId,
      createdAt: new Date().toISOString(),
      artifactType: params.artifactType,
      files: params.files,
      notes: params.notes,
      metadata: params.metadata
    };
  }

  private async ensureDirectoryExists(dirPath: string): Promise<void> {
    try {
      await fs.access(dirPath);
    } catch {
      await fs.mkdir(dirPath, { recursive: true });
    }
  }

  private generateJobId(): string {
    return `transfer-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  // Public methods for monitoring
  getJob(jobId: string): DataTransferJob | undefined {
    return this.jobs.get(jobId);
  }

  getJobStatus(jobId: string): string | undefined {
    return this.jobs.get(jobId)?.status;
  }

  getAllJobs(): DataTransferJob[] {
    return Array.from(this.jobs.values());
  }

  clearCompletedJobs(): void {
    this.jobs.forEach((job, id) => {
      if (job.status === 'completed' || job.status === 'error') {
        this.jobs.delete(id);
      }
    });
  }

  // Utility method to watch for new files in output folder
  async watchForChanges(
    agentId: number,
    callback: (files: string[]) => void
  ): Promise<void> {
    const agent = getAgentById(agentId);
    if (!agent) return;

    try {
      // Simple implementation - check for new files
      const files = await fs.readdir(agent.outputFolder);
      callback(files);
    } catch (error) {
      console.error(`Error watching agent ${agentId} output folder:`, error);
    }
  }
}

// Singleton instance
export const dataTransferService = new DataTransferService();