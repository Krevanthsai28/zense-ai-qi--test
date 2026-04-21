/**
 * Pipeline Engine - Orchestrates agent execution workflows
 */

import { getAgentById, canConnect } from '@/agents/registry';
import { dataTransferService } from './dataTransferService';
import type { 
  PipelineConfig, 
  PipelineExecution, 
  AgentExecutionStatus, 
  ExecutionLog,
  AgentInput,
  AgentOutput
} from '@/types';
import fs from 'fs/promises';
import path from 'path';
import { watchAgentOutput, unwatchAllOutputs } from '@/infrastructure/storage/sessionStore';

export class PipelineEngine {
  private executions: Map<string, PipelineExecution> = new Map();
  private eventListeners: Map<string, Array<(execution: PipelineExecution) => void>> = new Map();
  private eventDrivenActive: boolean = false;
  private graphByPipelineId: Map<string, Map<string, string[]>> = new Map();

  async executePipeline(
    config: PipelineConfig,
    initialData?: Record<string, any>
  ): Promise<string> {
    const executionId = this.generateExecutionId();
    
    // Validate pipeline configuration
    const validation = this.validatePipeline(config);
    if (!validation.isValid) {
      throw new Error(`Pipeline validation failed: ${validation.errors.map(e => e.message).join(', ')}`);
    }

    // Create execution record
    const execution: PipelineExecution = {
      id: executionId,
      pipelineId: config.id,
      status: 'pending',
      startTime: new Date(),
      progress: 0,
      agentStatuses: {},
      logs: [],
      results: {}
    };

    // Initialize agent statuses
    config.nodes.forEach(node => {
      execution.agentStatuses[node.id] = {
        agentId: node.agentId,
        status: 'pending',
        progress: 0,
        inputFiles: [],
        outputFiles: []
      };
    });

    this.executions.set(executionId, execution);
    this.addLog(execution, 'info', `Pipeline execution started: ${config.name}`);

    try {
      execution.status = 'running';
      this.notifyListeners(executionId, execution);

      // Build execution graph
      const executionGraph = this.buildExecutionGraph(config);
      
      // Execute agents in topological order
      await this.executeAgentsInOrder(execution, config, executionGraph, initialData);

      execution.status = 'completed';
      execution.endTime = new Date();
      execution.progress = 100;
      
      this.addLog(execution, 'info', 'Pipeline execution completed successfully');
      
    } catch (error) {
      execution.status = 'error';
      execution.endTime = new Date();
      execution.error = error instanceof Error ? error.message : 'Unknown error';
      
      this.addLog(execution, 'error', `Pipeline execution failed: ${execution.error}`);
      throw error;
    } finally {
      this.notifyListeners(executionId, execution);
    }

    return executionId;
  }

  // Event-driven orchestration: react to agent outputs and trigger downstreams
  startEventDriven(config: PipelineConfig): void {
    const graph = this.buildExecutionGraph(config);
    this.graphByPipelineId.set(config.id, graph);
    this.eventDrivenActive = true;

    // Set watchers on all node agents
    for (const node of config.nodes) {
      watchAgentOutput(node.agentId, async (evt) => {
        if (!this.eventDrivenActive) return;
        try {
          await this.triggerDownstreamOnChange(config, graph, node.id);
        } catch (err) {
          // swallow errors; event bus should be resilient
          // Optionally emit logs via listeners
        }
      });
    }
  }

  stopEventDriven(): void {
    this.eventDrivenActive = false;
    unwatchAllOutputs();
  }

  private buildExecutionGraph(config: PipelineConfig): Map<string, string[]> {
    const graph = new Map<string, string[]>();
    
    // Initialize nodes
    config.nodes.forEach(node => {
      graph.set(node.id, []);
    });

    // Add dependencies based on connections
    config.connections.forEach(connection => {
      const dependencies = graph.get(connection.target) || [];
      dependencies.push(connection.source);
      graph.set(connection.target, dependencies);
    });

    return graph;
  }

  private async triggerDownstreamOnChange(
    config: PipelineConfig,
    graph: Map<string, string[]>,
    sourceNodeId: string
  ): Promise<void> {
    const nodesById = new Map(config.nodes.map(node => [node.id, node]));
    const sourceNode = nodesById.get(sourceNodeId);
    if (!sourceNode) return;

    const sourceAgent = getAgentById(sourceNode.agentId);
    if (!sourceAgent) return;

    // Find outgoing edges
    const outgoingConnections = config.connections.filter(c => c.source === sourceNodeId);
    for (const connection of outgoingConnections) {
      const targetNode = nodesById.get(connection.target);
      if (!targetNode) continue;
      const targetAgent = getAgentById(targetNode.agentId);
      if (!targetAgent) continue;

      try {
        const outputFiles = await fs.readdir(sourceAgent.outputFolder);
        if (outputFiles.length === 0) continue;

        await dataTransferService.transferData(
          sourceAgent.id,
          targetAgent.id,
          outputFiles,
          connection.mapping
        );

        // Trigger downstream agent run via internal API
        await fetch(`/api/agents/${targetAgent.id}/run`, { method: 'POST' });
      } catch (err) {
        // log or ignore; watcher continues
      }
    }
  }

  private async executeAgentsInOrder(
    execution: PipelineExecution,
    config: PipelineConfig,
    graph: Map<string, string[]>,
    initialData?: Record<string, any>
  ): Promise<void> {
    const completed = new Set<string>();
    const nodesById = new Map(config.nodes.map(node => [node.id, node]));
    
    // Find nodes with no dependencies (starting points)
    let readyNodes = Array.from(graph.entries())
      .filter(([_, deps]) => deps.length === 0)
      .map(([nodeId]) => nodeId);

    if (readyNodes.length === 0) {
      throw new Error('No starting nodes found - possible circular dependency');
    }

    // Handle initial data for starting nodes
    if (initialData) {
      await this.prepareInitialData(readyNodes, nodesById, initialData);
    }

    while (readyNodes.length > 0) {
      // Execute ready nodes in parallel
      const currentBatch = [...readyNodes];
      readyNodes = [];

      const batchPromises = currentBatch.map(nodeId => 
        this.executeAgent(execution, nodesById.get(nodeId)!)
      );

      await Promise.all(batchPromises);

      // Mark nodes as completed
      currentBatch.forEach(nodeId => completed.add(nodeId));

      // Update progress
      execution.progress = (completed.size / config.nodes.length) * 100;
      this.notifyListeners(execution.id, execution);

      // Transfer data between connected agents
      for (const nodeId of currentBatch) {
        await this.handleDataTransfer(execution, config, nodeId, nodesById);
      }

      // Find next ready nodes
      graph.forEach((deps: string[], nodeId: string) => {
        if (!completed.has(nodeId) && deps.every((dep: string) => completed.has(dep))) {
          readyNodes.push(nodeId);
        }
      });
    }

    if (completed.size !== config.nodes.length) {
      const uncompletedNodes = config.nodes
        .filter(node => !completed.has(node.id))
        .map(node => node.id);
      throw new Error(`Pipeline execution incomplete. Uncompleted nodes: ${uncompletedNodes.join(', ')}`);
    }
  }

  private async prepareInitialData(
    startingNodes: string[],
    nodesById: Map<string, any>,
    initialData: Record<string, any>
  ): Promise<void> {
    for (const nodeId of startingNodes) {
      const node = nodesById.get(nodeId);
      const agent = getAgentById(node.agentId);
      
      if (!agent) continue;

      // Convert initial data to input files
      const inputFile = {
        name: 'initial-input.json',
        content: JSON.stringify(initialData, null, 2)
      };

      const inputPath = path.join(agent.inputFolder, inputFile.name);
      await fs.writeFile(inputPath, inputFile.content);
    }
  }

  private async executeAgent(
    execution: PipelineExecution,
    node: any
  ): Promise<void> {
    const agentStatus = execution.agentStatuses[node.id];
    const agent = getAgentById(node.agentId);
    
    if (!agent) {
      throw new Error(`Agent ${node.agentId} not found`);
    }

    try {
      agentStatus.status = 'running';
      agentStatus.startTime = new Date();
      execution.currentAgent = node.agentId;
      
      this.addLog(execution, 'info', `Starting agent: ${agent.name}`, node.agentId);
      this.notifyListeners(execution.id, execution);

      // Prepare input data
      const inputFiles = await this.getAgentInputFiles(agent.inputFolder);
      agentStatus.inputFiles = inputFiles.map(f => f.name);

      // Create agent input
      const agentInput: AgentInput = {
        agentId: node.agentId,
        files: inputFiles,
        executionId: execution.id
      };

      // Call agent API
      const output = await this.callAgentAPI(agent.apiEndpoint, agentInput);
      
      // Update status
      agentStatus.status = 'completed';
      agentStatus.endTime = new Date();
      agentStatus.progress = 100;
      agentStatus.outputFiles = output.files.map(f => f.name);
      
      // Store results
      execution.results![node.id] = output;
      
      this.addLog(execution, 'info', `Completed agent: ${agent.name}`, node.agentId);
      
    } catch (error) {
      agentStatus.status = 'error';
      agentStatus.endTime = new Date();
      agentStatus.error = error instanceof Error ? error.message : 'Unknown error';
      
      this.addLog(execution, 'error', `Agent failed: ${agent.name} - ${agentStatus.error}`, node.agentId);
      throw error;
    }
  }

  private async handleDataTransfer(
    execution: PipelineExecution,
    config: PipelineConfig,
    sourceNodeId: string,
    nodesById: Map<string, any>
  ): Promise<void> {
    const sourceNode = nodesById.get(sourceNodeId);
    const sourceAgent = getAgentById(sourceNode.agentId);
    
    if (!sourceAgent) return;

    // Find all connections from this node
    const outgoingConnections = config.connections.filter(
      conn => conn.source === sourceNodeId
    );

    for (const connection of outgoingConnections) {
      const targetNode = nodesById.get(connection.target);
      const targetAgent = getAgentById(targetNode.agentId);
      
      if (!targetAgent) continue;

      try {
        // Get output files from source agent
        const outputFiles = await fs.readdir(sourceAgent.outputFolder);
        
        if (outputFiles.length > 0) {
          this.addLog(
            execution, 
            'info', 
            `Transferring data: ${sourceAgent.name} → ${targetAgent.name}`
          );

          // Transfer data
          await dataTransferService.transferData(
            sourceAgent.id,
            targetAgent.id,
            outputFiles,
            connection.mapping
          );

          this.addLog(
            execution,
            'info',
            `Data transfer completed: ${outputFiles.length} files transferred`
          );
        }
      } catch (error) {
        this.addLog(
          execution,
          'warning',
          `Data transfer failed: ${sourceAgent.name} → ${targetAgent.name} - ${error}`
        );
      }
    }
  }

  private async getAgentInputFiles(inputFolder: string): Promise<any[]> {
    try {
      const files = await fs.readdir(inputFolder);
      const inputFiles = [];

      for (const fileName of files) {
        const filePath = path.join(inputFolder, fileName);
        const content = await fs.readFile(filePath, 'utf8');
        const stats = await fs.stat(filePath);

        inputFiles.push({
          name: fileName,
          content,
          type: this.getFileType(fileName),
          size: stats.size
        });
      }

      return inputFiles;
    } catch (error) {
      return [];
    }
  }

  private async callAgentAPI(endpoint: string, input: AgentInput): Promise<AgentOutput> {
    // This is a placeholder - in real implementation, this would call the actual agent APIs
    const response = await fetch(`http://localhost:3001${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input)
    });

    if (!response.ok) {
      throw new Error(`Agent API call failed: ${response.statusText}`);
    }

    return await response.json();
  }

  private validatePipeline(config: PipelineConfig): { isValid: boolean; errors: any[] } {
    const errors = [];

    // Check for circular dependencies
    if (this.hasCircularDependency(config)) {
      errors.push({ message: 'Circular dependency detected in pipeline' });
    }

    // Check agent compatibility
    for (const connection of config.connections) {
      const sourceNode = config.nodes.find(n => n.id === connection.source);
      const targetNode = config.nodes.find(n => n.id === connection.target);
      
      if (sourceNode && targetNode) {
        if (!canConnect(sourceNode.agentId, targetNode.agentId)) {
          errors.push({
            message: `Incompatible connection: Agent ${sourceNode.agentId} → Agent ${targetNode.agentId}`
          });
        }
      }
    }

    return { isValid: errors.length === 0, errors };
  }

  private hasCircularDependency(config: PipelineConfig): boolean {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    
    const graph = this.buildExecutionGraph(config);

    const hasCycle = (nodeId: string): boolean => {
      if (recursionStack.has(nodeId)) return true;
      if (visited.has(nodeId)) return false;

      visited.add(nodeId);
      recursionStack.add(nodeId);

      const dependencies = graph.get(nodeId) || [];
      for (const dep of dependencies) {
        if (hasCycle(dep)) return true;
      }

      recursionStack.delete(nodeId);
      return false;
    };

    const nodeIds = Array.from(graph.keys());
    for (let i = 0; i < nodeIds.length; i++) {
      const nodeId = nodeIds[i];
      if (!visited.has(nodeId)) {
        if (hasCycle(nodeId)) return true;
      }
    }

    return false;
  }

  private addLog(
    execution: PipelineExecution, 
    level: ExecutionLog['level'], 
    message: string, 
    agentId?: number
  ): void {
    const log: ExecutionLog = {
      timestamp: new Date(),
      level,
      message,
      agentId
    };
    execution.logs.push(log);
  }

  private getFileType(fileName: string): string {
    const ext = path.extname(fileName).toLowerCase();
    switch (ext) {
      case '.json': return 'json';
      case '.md': return 'md';
      case '.html': return 'html';
      case '.xlsx': case '.xls': return 'excel';
      default: return 'text';
    }
  }

  private generateExecutionId(): string {
    return `exec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  private notifyListeners(executionId: string, execution: PipelineExecution): void {
    const listeners = this.eventListeners.get(executionId) || [];
    listeners.forEach(listener => {
      try {
        listener(execution);
      } catch (error) {
        console.error('Error in pipeline execution listener:', error);
      }
    });
  }

  // Public methods for monitoring and control

  getExecution(executionId: string): PipelineExecution | undefined {
    return this.executions.get(executionId);
  }

  getAllExecutions(): PipelineExecution[] {
    return Array.from(this.executions.values());
  }

  async cancelExecution(executionId: string): Promise<void> {
    const execution = this.executions.get(executionId);
    if (execution && execution.status === 'running') {
      execution.status = 'cancelled';
      execution.endTime = new Date();
      this.addLog(execution, 'info', 'Pipeline execution cancelled');
      this.notifyListeners(executionId, execution);
    }
  }

  onExecutionUpdate(
    executionId: string, 
    callback: (execution: PipelineExecution) => void
  ): () => void {
    const listeners = this.eventListeners.get(executionId) || [];
    listeners.push(callback);
    this.eventListeners.set(executionId, listeners);

    // Return unsubscribe function
    return () => {
      const currentListeners = this.eventListeners.get(executionId) || [];
      const index = currentListeners.indexOf(callback);
      if (index > -1) {
        currentListeners.splice(index, 1);
        this.eventListeners.set(executionId, currentListeners);
      }
    };
  }
}

// Singleton instance
export const pipelineEngine = new PipelineEngine();