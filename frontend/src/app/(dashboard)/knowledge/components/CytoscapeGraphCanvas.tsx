'use client';

import { useEffect, useMemo, useRef } from 'react';
import cytoscape, { type Core } from 'cytoscape';
import type { KnowledgeGraph } from '../types';

interface CytoscapeGraphCanvasProps {
  graph: KnowledgeGraph;
  selectedNodeId: string | null;
  highlightedNodes: Set<string>;
  highlightedEdges: Set<string>;
  expandedSpacing: boolean;
  onSelectNode: (nodeId: string) => void;
  className?: string;
}

const NODE_COLORS: Record<string, string> = {
  module: '#7c3aed',
  component: '#0891b2',
  business_capability: '#6d28d9',
  business_process: '#7c3aed',
  business_rule: '#7f1d1d',
  entity: '#0f766e',
  state: '#0ea5a4',
  role: '#334155',
  system_operation: '#1d4ed8',
  api: '#2563eb',
  acceptance_criteria: '#6366f1',
  configuration: '#a16207',
  requirement: '#2563eb',
  user_story: '#4f46e5',
  test_case: '#16a34a',
  bug: '#dc2626',
  documentation: '#6b7280',
  code: '#f59e0b',
  default: '#64748b',
};

function nodeColor(type: string): string {
  return NODE_COLORS[type] ?? NODE_COLORS.default;
}

export function CytoscapeGraphCanvas({
  graph,
  selectedNodeId,
  highlightedNodes,
  highlightedEdges,
  expandedSpacing,
  onSelectNode,
  className,
}: CytoscapeGraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);

  const elements = useMemo(() => {
    const nodes = graph.nodes.map((node) => {
      const isHighlighted = highlightedNodes.has(node.id);
      const hasSelection = selectedNodeId !== null;
      const opacity = hasSelection && !isHighlighted ? 0.24 : 1;

      return {
        data: {
          id: node.id,
          label: node.label || node.id,
          type: node.type,
          color: nodeColor(node.type),
          opacity,
          selected: selectedNodeId === node.id ? '1' : '0',
          highlighted: isHighlighted ? '1' : '0',
        },
      };
    });

    const edges = graph.edges.map((edge, index) => {
      const key = `${edge.source}|${edge.target}|${edge.relationship}`;
      const isHighlighted = highlightedEdges.has(key);
      const opacity = selectedNodeId && !isHighlighted ? 0.16 : 1;
      const lowScore = typeof edge.score === 'number' && edge.score < 0.45;

      return {
        data: {
          id: `edge-${index}-${edge.source}-${edge.target}-${edge.relationship}`,
          source: edge.source,
          target: edge.target,
          relationship: edge.relationship,
          highlighted: isHighlighted ? '1' : '0',
          opacity,
          dashed: lowScore ? '1' : '0',
        },
      };
    });

    return [...nodes, ...edges];
  }, [graph, highlightedEdges, highlightedNodes, selectedNodeId]);

  useEffect(() => {
    if (!containerRef.current) return;

    cyRef.current?.destroy();

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      layout: {
        name: 'cose',
        animate: false,
        fit: true,
        padding: 36,
        nodeRepulsion: expandedSpacing ? 900000 : 420000,
        idealEdgeLength: expandedSpacing ? 190 : 130,
        edgeElasticity: 120,
        gravity: 1,
        numIter: expandedSpacing ? 1700 : 1200,
      },
      minZoom: 0.08,
      maxZoom: 2.8,
      wheelSensitivity: 0.2,
      style: [
        {
          selector: 'node',
          style: {
            label: 'data(label)',
            width: 42,
            height: 42,
            'background-color': 'data(color)',
            color: '#f8fafc',
            'font-size': 10,
            'font-weight': 600,
            'text-wrap': 'wrap',
            'text-max-width': '160px',
            'text-valign': 'center',
            'text-halign': 'center',
            'border-width': 1.5,
            'border-color': 'rgba(15, 23, 42, 0.53)',
            opacity: (ele: { data: (key: string) => unknown }) => Number(ele.data('opacity') ?? 1),
          },
        },
        {
          selector: 'node[selected = "1"]',
          style: {
            'border-width': 4,
            'border-color': '#f59e0b',
            'overlay-opacity': 0,
          },
        },
        {
          selector: 'node[highlighted = "1"]',
          style: {
            'border-width': 2.5,
            'border-color': '#e2e8f0',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 2,
            'line-color': '#64748b',
            'target-arrow-color': '#64748b',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            opacity: (ele: { data: (key: string) => unknown }) => Number(ele.data('opacity') ?? 1),
          },
        },
        {
          selector: 'edge[highlighted = "1"]',
          style: {
            width: 3.5,
            'line-color': '#f59e0b',
            'target-arrow-color': '#f59e0b',
          },
        },
        {
          selector: 'edge[dashed = "1"]',
          style: {
            'line-style': 'dashed',
          },
        },
      ],
    });

    cy.on('tap', 'node', (event) => {
      const nodeId = event.target.id();
      if (nodeId) onSelectNode(nodeId);
    });

    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [elements, expandedSpacing, onSelectNode]);

  return <div ref={containerRef} className={className} />;
}
