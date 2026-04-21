/**
 * Agent Registry - Central configuration for all agents in the system
 */

export interface AgentConfig {
  id: number;
  name: string;
  description: string;
  inputFormats: string[];
  outputFormats: string[];
  inputFolder: string;
  outputFolder: string;
  apiEndpoint: string;
  dependencies?: number[];
  category: 'analysis' | 'generation' | 'intelligence';
  icon: string;
  color: string;
  estimatedTime: number; // in seconds
  maxInputSize: number; // in MB
  acceptedArtifactTypes?: string[]; // logical artifact types for manifests
  defaultTransformations?: Array<{ type: 'format' | 'structure' | 'filter' | 'merge'; config: Record<string, any> }>;
}

export const AGENT_REGISTRY: Record<number, AgentConfig> = {
  1: {
    id: 1,
    name: 'Requirement Intelligence',
    description: 'Analyzes and refines user stories with business analyst and quality analyst expertise',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'md'],
    inputFolder: 'src/data/agents/agent-1-requirement-evaluation/input',
    outputFolder: 'src/data/agents/agent-1-requirement-evaluation/output',
    apiEndpoint: '/api/phase1',
    category: 'analysis',
    icon: '📋',
    color: '#3B82F6',
    estimatedTime: 30,
    maxInputSize: 5,
    acceptedArtifactTypes: ['requirements']
  },
  2: {
    id: 2,
    name: 'Test Intelligence',
    description: 'Generates comprehensive test cases and scenarios based on requirements',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'md'],
    inputFolder: 'src/data/agents/agent-2-test-intelligence/input',
    outputFolder: 'src/data/agents/agent-2-test-intelligence/output',
    apiEndpoint: '/api/phase2',
    dependencies: [1],
    category: 'generation',
    icon: '🧪',
    color: '#10B981',
    estimatedTime: 45,
    maxInputSize: 10,
    acceptedArtifactTypes: ['requirements', 'testcases']
  },
  3: {
    id: 3,
    name: 'Automation',
    description: 'Creates Playwright test automation scripts from test cases',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'js', 'ts'],
    inputFolder: 'src/data/agents/agent-3-automation/input',
    outputFolder: 'src/data/agents/agent-3-automation/output',
    apiEndpoint: '/api/phase3',
    dependencies: [2],
    category: 'generation',
    icon: '🤖',
    color: '#F59E0B',
    estimatedTime: 60,
    maxInputSize: 15,
    acceptedArtifactTypes: ['testcases', 'playwright']
  },
  4: {
    id: 4,
    name: 'Defect Intelligence',
    description: 'Analyzes test execution results and provides root cause analysis',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'html', 'md'],
    inputFolder: 'src/data/agents/agent-4-defect-intelligence/input',
    outputFolder: 'src/data/agents/agent-4-defect-intelligence/output',
    apiEndpoint: '/api/defect-intelligence',
    category: 'intelligence',
    icon: '🔍',
    color: '#EF4444',
    estimatedTime: 40,
    maxInputSize: 20,
    acceptedArtifactTypes: ['execution-report', 'defect-report']
  },
  5: {
    id: 5,
    name: 'Predictive Intelligence',
    description: 'Provides predictive insights and recommendations based on historical data',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'html', 'md'],
    inputFolder: 'src/data/agents/agent-5-predictive-intelligence/input',
    outputFolder: 'src/data/agents/agent-5-predictive-intelligence/output',
    apiEndpoint: '/api/predictive-intelligence',
    category: 'intelligence',
    icon: '🔮',
    color: '#8B5CF6',
    estimatedTime: 35,
    maxInputSize: 25,
    acceptedArtifactTypes: ['requirements', 'testcases', 'playwright', 'historical-data', 'predictive-report']
  },
  6: {
    id: 6,
    name: 'Test Case Optimization',
    description: 'Analyzes existing test cases to remove redundancy, improve traceability, and optimize coverage',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'html', 'md'],
    inputFolder: 'src/data/agents/agent-6-test-case-optimization/input',
    outputFolder: 'src/data/agents/agent-6-test-case-optimization/output',
    apiEndpoint: '/api/test-case-optimization',
    category: 'intelligence',
    icon: '⚡',
    color: '#F97316',
    estimatedTime: 45,
    maxInputSize: 20,
    acceptedArtifactTypes: ['testcases', 'requirements']
  },
  7: {
    id: 7,
    name: 'Knowledge Graph',
    description: 'Transforms Confluence documentation into structured knowledge artifacts with visual mind maps, flow diagrams, and BPMN',
    inputFormats: ['text', 'json', 'md', 'pdf', 'docx', 'xlsx', 'csv', 'html', 'png', 'jpg', 'gif', 'webp', 'bmp'],
    outputFormats: ['json', 'html', 'md'],
    inputFolder: 'src/data/agents/agent-7-knowledge-graph/input',
    outputFolder: 'src/data/agents/agent-7-knowledge-graph/output',
    apiEndpoint: '/api/knowledge-graph',
    category: 'intelligence',
    icon: '🧠',
    color: '#06B6D4',
    estimatedTime: 50,
    maxInputSize: 30,
    acceptedArtifactTypes: ['confluence', 'documentation', 'knowledge-base']
  }
};

export function getAgentById(id: number): AgentConfig | undefined {
  return AGENT_REGISTRY[id];
}

export function getAllAgents(): AgentConfig[] {
  return Object.values(AGENT_REGISTRY);
}

export function getAgentsByCategory(category: AgentConfig['category']): AgentConfig[] {
  return getAllAgents().filter(agent => agent.category === category);
}

export function getAgentDependencies(agentId: number): AgentConfig[] {
  const agent = getAgentById(agentId);
  if (!agent?.dependencies) return [];
  
  return agent.dependencies
    .map(depId => getAgentById(depId))
    .filter((dep): dep is AgentConfig => dep !== undefined);
}

export function canConnect(fromAgentId: number, toAgentId: number): boolean {
  const fromAgent = getAgentById(fromAgentId);
  const toAgent = getAgentById(toAgentId);
  
  if (!fromAgent || !toAgent) return false;
  
  // Check if output formats of fromAgent are compatible with input formats of toAgent
  return fromAgent.outputFormats.some(format => toAgent.inputFormats.includes(format));
}

export function getCompatibleAgents(agentId: number): AgentConfig[] {
  const agent = getAgentById(agentId);
  if (!agent) return [];
  
  return getAllAgents().filter(targetAgent => 
    targetAgent.id !== agentId && 
    agent.outputFormats.some(format => targetAgent.inputFormats.includes(format))
  );
}