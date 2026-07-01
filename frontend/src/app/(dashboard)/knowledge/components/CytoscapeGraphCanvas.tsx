'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape, { type Core } from 'cytoscape';
import { createPortal } from 'react-dom';
import type { KnowledgeGraph } from '../types';

interface CytoscapeGraphCanvasProps {
  graph: KnowledgeGraph;
  selectedNodeId: string | null;
  highlightedNodes: Set<string>;
  highlightedEdges: Set<string>;
  expandedSpacing: boolean;
  useCircularNodes: boolean;
  onSelectNode: (nodeId: string) => void;
  className?: string;
}

const NODE_COLORS: Record<string, string> = {
  project: '#1e293b',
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

function truncateNodeLabel(label: string, zoom: number, useCircularNodes: boolean): string {
  const normalized = label.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  const maxChars = useCircularNodes
    ? zoom >= 1.8
      ? 26
      : zoom >= 1.35
        ? 20
        : zoom >= 1
          ? 16
          : zoom >= 0.75
            ? 12
            : 9
    : zoom >= 1.8
      ? 48
      : zoom >= 1.35
        ? 36
        : zoom >= 1
          ? 28
          : zoom >= 0.75
            ? 22
            : 16;

  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(3, maxChars - 1)).trimEnd()}…`;
}

export function CytoscapeGraphCanvas({
  graph,
  selectedNodeId,
  highlightedNodes,
  highlightedEdges,
  expandedSpacing,
  useCircularNodes,
  onSelectNode,
  className,
}: CytoscapeGraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    id: string;
    label: string;
    type: string;
    relations: string[];
  } | null>(null);

  const nodeInsightById = useMemo(() => {
    const relationCountsByNode = new Map<string, Map<string, number>>();

    for (const node of graph.nodes) {
      relationCountsByNode.set(node.id, new Map<string, number>());
    }

    for (const edge of graph.edges) {
      const sourceRels = relationCountsByNode.get(edge.source) ?? new Map<string, number>();
      sourceRels.set(edge.relationship, (sourceRels.get(edge.relationship) ?? 0) + 1);
      relationCountsByNode.set(edge.source, sourceRels);

      const targetRels = relationCountsByNode.get(edge.target) ?? new Map<string, number>();
      targetRels.set(edge.relationship, (targetRels.get(edge.relationship) ?? 0) + 1);
      relationCountsByNode.set(edge.target, targetRels);
    }

    const result = new Map<string, { relations: string[] }>();
    for (const node of graph.nodes) {
      const relCounts = relationCountsByNode.get(node.id) ?? new Map<string, number>();
      const topRelations = Array.from(relCounts.entries())
        .sort((left, right) => right[1] - left[1])
        .slice(0, 3)
        .map(([relation, count]) => `${relation.replace(/_/g, ' ')} (${count})`);

      result.set(node.id, {
        relations: topRelations,
      });
    }

    return result;
  }, [graph]);

  const elements = useMemo(() => {
    const hasActiveFocus = selectedNodeId !== null || highlightedNodes.size > 0 || highlightedEdges.size > 0;

    const nodes = graph.nodes.map((node) => {
      const isHighlighted = highlightedNodes.has(node.id);
      const opacity = hasActiveFocus && !isHighlighted ? 0.14 : 1;

      return {
        data: {
          id: node.id,
          label: node.label || node.id,
          fullLabel: node.label || node.id,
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
      const opacity = hasActiveFocus && !isHighlighted ? 0.08 : 1;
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
    const cy = cyRef.current;
    if (!cy) return;

    const updateLabels = () => {
      const zoom = cy.zoom();
      cy.nodes().forEach((node) => {
        const fullLabel = String(node.data('fullLabel') ?? node.id());
        const nextLabel = truncateNodeLabel(fullLabel, zoom, useCircularNodes);
        if (node.data('label') !== nextLabel) {
          node.data('label', nextLabel);
        }
      });
    };

    updateLabels();
    cy.on('zoom', updateLabels);

    return () => {
      cy.off('zoom', updateLabels);
    };
  }, [elements, useCircularNodes]);

  // Suppress Cytoscape console warnings about invalid endpoints (overlapping nodes)
  useEffect(() => {
    const originalWarn = console.warn;
    const originalError = console.error;
    
    // Override console methods to filter Cytoscape warnings
    console.warn = (...args: unknown[]) => {
      const message = args?.[0];
      if (typeof message === 'string' && message.includes('has invalid endpoints')) {
        // Suppress this specific Cytoscape warning
        return;
      }
      originalWarn(...args);
    };
    
    console.error = (...args: unknown[]) => {
      const message = args?.[0];
      if (typeof message === 'string' && message.includes('has invalid endpoints')) {
        // Suppress this specific Cytoscape error
        return;
      }
      originalError(...args);
    };
    
    return () => {
      console.warn = originalWarn;
      console.error = originalError;
    };
  }, []);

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
        nodeOverlap: 260,
        avoidOverlap: true,
        randomize: false,
        nodeRepulsion: expandedSpacing ? 900000 : 420000,
        idealEdgeLength: expandedSpacing ? 190 : 130,
        edgeElasticity: 120,
        gravity: 1,
        numIter: expandedSpacing ? 1700 : 1200,
      },
      minZoom: 0.08,
      maxZoom: 2.8,
      style: [
        {
          selector: 'node',
          style: {
            shape: useCircularNodes ? 'ellipse' : 'roundrectangle',
            label: 'data(label)',
            width: (ele: { data: (key: string) => unknown }) => {
              const type = String(ele.data('type') ?? '');
              if (type === 'project') return useCircularNodes ? 164 : 214;
              return useCircularNodes ? 120 : 150;
            },
            height: (ele: { data: (key: string) => unknown }) => {
              const type = String(ele.data('type') ?? '');
              if (type === 'project') return useCircularNodes ? 164 : 70;
              return useCircularNodes ? 120 : 56;
            },
            padding: '10px',
            'background-color': 'data(color)',
            color: '#f8fafc',
            'font-size': (ele: { data: (key: string) => unknown }) => {
              const type = String(ele.data('type') ?? '');
              if (type === 'project') return useCircularNodes ? 11 : 12;
              return useCircularNodes ? 9 : 10;
            },
            'font-weight': 600,
            'text-wrap': 'wrap',
            'text-max-width': (ele: { data: (key: string) => unknown }) => {
              const type = String(ele.data('type') ?? '');
              if (type === 'project') return useCircularNodes ? '124px' : '174px';
              return useCircularNodes ? '88px' : '120px';
            },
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
            'border-width': 7,
            'border-color': '#f59e0b',
            'underlay-color': '#f59e0b',
            'underlay-opacity': 0.34,
            'underlay-padding': 12,
            'overlay-opacity': 0,
          },
        },
        {
          selector: 'node[highlighted = "1"]',
          style: {
            'border-width': 4.5,
            'border-color': '#fde047',
            'underlay-color': '#facc15',
            'underlay-opacity': 0.24,
            'underlay-padding': 10,
            'overlay-opacity': 0,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 2,
            'line-color': '#64748b',
            'target-arrow-color': '#64748b',
            'target-arrow-shape': 'triangle',
            'curve-style': 'unbundled-bezier',
            'control-point-distances': [22, -22],
            'control-point-weights': [0.35, 0.65],
            opacity: (ele: { data: (key: string) => unknown }) => Number(ele.data('opacity') ?? 1),
          },
        },
        {
          selector: 'edge[highlighted = "1"]',
          style: {
            width: 6,
            'line-color': '#f59e0b',
            'target-arrow-color': '#f59e0b',
            'z-index': 999,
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
      setTooltip(null);
      if (nodeId) onSelectNode(nodeId);
    });

    cy.on('tap', (event) => {
      if (event.target === cy) {
        setTooltip(null);
      }
    });

    cy.on('mouseover', 'node', (event) => {
      const nodeId = event.target.id();
      const container = containerRef.current;
      if (!nodeId || !container) return;

      const renderedPosition = event.renderedPosition ?? { x: 0, y: 0 };
      const insight = nodeInsightById.get(nodeId);

      setTooltip({
        x: Math.min(container.clientWidth - 20, renderedPosition.x + 14) + container.getBoundingClientRect().left,
        y: Math.max(16, renderedPosition.y + 14) + container.getBoundingClientRect().top,
        id: nodeId,
        label: String(event.target.data('fullLabel') ?? event.target.data('label') ?? nodeId),
        type: String(event.target.data('type') ?? 'unknown'),
        relations: insight?.relations ?? [],
      });
    });

    cy.on('mousemove', 'node', (event) => {
      setTooltip((current) => {
        if (!current) return current;
        const container = containerRef.current;
        if (!container) return current;
        const renderedPosition = event.renderedPosition ?? { x: current.x, y: current.y };
        const rect = container.getBoundingClientRect();
        return {
          ...current,
          x: Math.min(container.clientWidth - 20, renderedPosition.x + 14) + rect.left,
          y: Math.max(16, renderedPosition.y + 14) + rect.top,
        };
      });
    });

    cy.on('mouseout', 'node', () => {
      setTooltip(null);
    });

    cy.on('pan zoom', () => {
      setTooltip(null);
    });

    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [elements, expandedSpacing, nodeInsightById, onSelectNode, useCircularNodes]);

  return (
    <>
      <div ref={containerRef} className={className} />
      {tooltip && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="pointer-events-none fixed z-[80] max-w-[260px] rounded-md border border-border bg-popover/95 px-2.5 py-2 text-[11px] shadow-lg"
              style={{ left: tooltip.x, top: tooltip.y, transform: 'translate(-50%, 0)' }}
            >
              <div className="font-semibold text-popover-foreground leading-snug">{tooltip.label}</div>
              <div className="text-muted-foreground mt-0.5">{tooltip.type.replace(/_/g, ' ')}</div>
              <div className="text-muted-foreground mt-1">ID: <span className="text-popover-foreground">{tooltip.id}</span></div>
              {tooltip.relations.length > 0 && (
                <div className="text-muted-foreground mt-1">
                  Top relations:
                  <div className="text-popover-foreground">
                    {tooltip.relations.join(', ')}
                  </div>
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
