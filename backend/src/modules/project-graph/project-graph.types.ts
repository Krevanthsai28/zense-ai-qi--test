export interface ProjectGraphNode {
  id: string;
  label: string;
  type: string;
  group?: string;
  size?: number;
  score?: number;
  hops?: number;
  evidence?: string[];
  metadata?: Record<string, unknown>;
}

export interface ProjectGraphEdge {
  source: string;
  target: string;
  relationship: string;
  weight?: number;
  strength?: "strong" | "weak" | "high" | "medium" | "low";
  score?: number;
  confidence?: number;
  hops?: number;
  isInferred?: boolean;
  evidence?: string[];
}

export interface ProjectKnowledgeGraph {
  nodes: ProjectGraphNode[];
  edges: ProjectGraphEdge[];
  debugSummary?: Record<string, unknown>;
}

export interface ProjectGraphSnapshotPayload {
  fingerprint: string;
  graph: ProjectKnowledgeGraph;
  source?: "frontend-build" | "backend-build" | string;
  schemaVersion?: string;
}

export interface ProjectGraphSnapshotResult {
  enabled: boolean;
  found: boolean;
  fingerprint?: string;
  updatedAt?: string;
  source?: string;
  schemaVersion?: string;
  graph: ProjectKnowledgeGraph | null;
}
