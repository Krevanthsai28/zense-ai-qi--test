import dagre from "dagre";
import type { Node, Edge } from "@xyflow/react";
import type { FlowNodeData, TraceabilityNode, TraceabilityEdge } from "../types";

const NODE_WIDTH = 220;
const NODE_HEIGHT = 120;

export interface LayoutOptions {
  direction: "TB" | "LR" | "BT" | "RL";
  nodeSpacing: number;
  rankSpacing: number;
}

const defaultOptions: LayoutOptions = {
  direction: "TB",
  nodeSpacing: 50,
  rankSpacing: 100,
};

/**
 * Uses dagre to compute a hierarchical layout for nodes.
 */
export function getLayoutedElements(
  nodes: Node<FlowNodeData>[],
  edges: Edge[],
  options: Partial<LayoutOptions> = {}
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const opts = { ...defaultOptions, ...options };
  
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: opts.direction,
    nodesep: opts.nodeSpacing,
    ranksep: opts.rankSpacing,
  });

  // Add nodes to dagre graph
  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });

  // Add edges to dagre graph
  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  // Run the layout
  dagre.layout(dagreGraph);

  // Get positioned nodes
  const layoutedNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    return {
      ...node,
      position: {
        x: nodeWithPosition.x - NODE_WIDTH / 2,
        y: nodeWithPosition.y - NODE_HEIGHT / 2,
      },
    };
  });

  return { nodes: layoutedNodes, edges };
}

/**
 * Convert TraceabilityNodes to React Flow nodes
 */
export function toFlowNodes(traceabilityNodes: TraceabilityNode[]): Node<FlowNodeData>[] {
  return traceabilityNodes.map((node) => ({
    id: node.id,
    type: node.type,
    position: { x: 0, y: 0 }, // Will be set by layout
    data: {
      label: node.label,
      type: node.type,
      pipelineRunId: node.pipelineRunId,
      metadata: node.metadata,
    },
  }));
}

/**
 * Convert TraceabilityEdges to React Flow edges
 */
export function toFlowEdges(traceabilityEdges: TraceabilityEdge[]): Edge[] {
  const EDGE_STYLES: Record<string, { stroke: string; strokeWidth: number; animated?: boolean }> = {
    generates: { stroke: "#3b82f6", strokeWidth: 2, animated: true },   // blue - Project to User Story
    refines: { stroke: "#8b5cf6", strokeWidth: 2 },                     // purple - User Story to AC
    covers: { stroke: "#06b6d4", strokeWidth: 2 },                       // cyan - AC to Test Case
    maps_to: { stroke: "#22c55e", strokeWidth: 2 },                      // green - User Story to Test Case (fallback)
    implements: { stroke: "#f59e0b", strokeWidth: 2 },                   // amber - Test Case to Test Script
  };

  return traceabilityEdges.map((edge) => {
    const style = EDGE_STYLES[edge.relationship] || EDGE_STYLES.generates;
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "smoothstep",
      animated: style.animated,
      style: {
        stroke: style.stroke,
        strokeWidth: style.strokeWidth,
      },
      label: edge.relationship.replace("_", " "),
      labelStyle: { fontSize: 10, fill: "#6b7280" },
      labelBgStyle: { fill: "#ffffff", fillOpacity: 0.9 },
    };
  });
}

/**
 * Group nodes by pipeline run for visual organization
 */
export function groupNodesByPipelineRun(
  nodes: TraceabilityNode[]
): Record<string, TraceabilityNode[]> {
  return nodes.reduce((acc, node) => {
    const runId = node.pipelineRunId;
    if (!acc[runId]) acc[runId] = [];
    acc[runId].push(node);
    return acc;
  }, {} as Record<string, TraceabilityNode[]>);
}

/**
 * Group nodes by type for layered layout
 */
export function groupNodesByType(
  nodes: TraceabilityNode[]
): Record<string, TraceabilityNode[]> {
  const order = ["requirement", "user_story", "acceptance_criteria", "test_case", "test_script"];
  const grouped = nodes.reduce((acc, node) => {
    if (!acc[node.type]) acc[node.type] = [];
    acc[node.type].push(node);
    return acc;
  }, {} as Record<string, TraceabilityNode[]>);
  
  // Return in order
  const result: Record<string, TraceabilityNode[]> = {};
  order.forEach((type) => {
    if (grouped[type]) result[type] = grouped[type];
  });
  return result;
}

/**
 * Find connected nodes (for highlighting paths)
 */
export function findConnectedNodes(
  nodeId: string,
  edges: TraceabilityEdge[],
  direction: "upstream" | "downstream" | "both" = "both"
): Set<string> {
  const connected = new Set<string>([nodeId]);
  const queue = [nodeId];
  const visited = new Set<string>([nodeId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    
    edges.forEach((edge) => {
      if (direction === "downstream" || direction === "both") {
        if (edge.source === current && !visited.has(edge.target)) {
          visited.add(edge.target);
          connected.add(edge.target);
          queue.push(edge.target);
        }
      }
      if (direction === "upstream" || direction === "both") {
        if (edge.target === current && !visited.has(edge.source)) {
          visited.add(edge.source);
          connected.add(edge.source);
          queue.push(edge.source);
        }
      }
    });
  }

  return connected;
}

/**
 * Filter edges to only include those between visible nodes
 */
export function filterEdgesForNodes(
  edges: TraceabilityEdge[],
  visibleNodeIds: Set<string>
): TraceabilityEdge[] {
  return edges.filter(
    (edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
  );
}
