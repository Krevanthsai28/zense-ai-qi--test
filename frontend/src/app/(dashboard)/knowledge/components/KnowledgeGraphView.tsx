'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Position, type Node, type Edge } from '@xyflow/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RefreshCw, RotateCcw, Share2, Columns2, Maximize2, Minimize2, Expand, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getKnowledgeGraph, invalidateGraphBuildOnly, listItems } from '../api';
import type { GraphNode, KnowledgeGraph } from '../types';
import { CytoscapeGraphCanvas } from './CytoscapeGraphCanvas';

interface KnowledgeGraphViewProps {
  projectId: string;
}

interface GraphSideInfo {
  modules: Array<{ id: string; label: string }>;
  testCasesAndDefects: Array<{ id: string; title: string; contentType: string }>;
  typeCounts: Record<string, number>;
}

interface ValidationInfo {
  nodeCount: number;
  edgeCount: number;
  isolatedNodeCount: number;
  highImpactEdgeCount: number;
  mediumImpactEdgeCount: number;
  lowImpactEdgeCount: number;
}

const graphCache = new Map<string, KnowledgeGraph>();
const sideInfoCache = new Map<string, GraphSideInfo>();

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

const RELATION_LEGEND: Array<{ key: string; description: string }> = [
  { key: 'HAS_PROCESS', description: 'Business Capability has Business Process' },
  { key: 'CONSTRAINED_BY', description: 'Business Capability constrained by Business Rule' },
  { key: 'APPLIES_TO', description: 'Business Rule applies to Role' },
  { key: 'AFFECTS', description: 'Business Rule affects Entity' },
  { key: 'ENFORCED_VIA', description: 'Business Rule enforced via System Operation' },
  { key: 'CONFIGURED_BY', description: 'Business Rule configured by Configuration' },
  { key: 'EXPOSED_AS', description: 'System Operation exposed as API' },
  { key: 'HAS_STATE', description: 'Entity has lifecycle State' },
  { key: 'HAS_AC', description: 'User Story has Acceptance Criteria' },
  { key: 'IMPLEMENTS', description: 'User Story maps to Business Rule' },
  { key: 'BINDS_TO', description: 'Acceptance Criteria binds to Business Rule' },
  { key: 'TRIGGERS', description: 'Acceptance Criteria triggers System Operation' },
  { key: 'TESTS', description: 'Test Case tests User Story' },
  { key: 'VALIDATES', description: 'Test Case validates Acceptance Criteria' },
  { key: 'PROVES_PROTECTION_OF', description: 'Test Case proves protection of Business Rule' },
  { key: 'TESTS_OPERATION', description: 'Test Case tests System Operation' },
  { key: 'FOUND_IN', description: 'Defect found in User Story' },
  { key: 'VIOLATES', description: 'Defect violates Business Rule' },
  { key: 'BROKE', description: 'Defect broke System Operation' },
  { key: 'REVEALED_BY', description: 'Defect revealed by Test Case' },
];

const SEARCH_FILTER_NODE_TYPES = new Set([
  'business_capability',
  'business_rule',
  'user_story',
  'test_case',
  'bug',
]);

/**
 * Rollback switch for Impact Path justification search.
 *
 * When enabled, context-only umbrella edges like `IN_PROJECT` stay visible in
 * the graph but are excluded from the shortest-path search that explains
 * business capability / business rule impact paths.
 *
 * Set to `false` to restore the previous behavior immediately.
 */
const EXCLUDE_IN_PROJECT_FROM_IMPACT_PATH = true;
const IMPACT_PATH_EXCLUDED_RELATIONSHIPS = new Set(['IN_PROJECT']);

function colorForNode(kind: string): string {
  return NODE_COLORS[kind] ?? NODE_COLORS.default;
}

function formatNodeTypeLabel(type: string): string {
  return type
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
}

function formatTypedNodeLabel(node: Pick<GraphNode, 'id' | 'label' | 'type'>): string {
  const typeLabel = formatNodeTypeLabel(node.type?.trim() || 'unknown');
  return `${typeLabel} — ${node.label || node.id}`;
}

function isSearchFilterEligibleType(value: string | undefined | null): boolean {
  return SEARCH_FILTER_NODE_TYPES.has(value?.trim() || 'unknown');
}

type ImpactLevel = 'high' | 'medium' | 'low';

function impactLevelFromScore(score: number): ImpactLevel {
  if (score >= 0.75) return 'high';
  if (score >= 0.45) return 'medium';
  return 'low';
}

function impactLevelFromEdge(edge: { score?: number; strength?: string }): ImpactLevel {
  if (typeof edge.score === 'number') {
    const normalized = Math.max(0.15, Math.min(1, edge.score));
    return impactLevelFromScore(normalized);
  }

  const raw = (edge.strength ?? '').toLowerCase();
  if (raw === 'high' || raw === 'strong') return 'high';
  if (raw === 'medium') return 'medium';
  return 'low';
}

function truncateBusinessRuleLabel(label: string, maxLength = 72): string {
  const normalized = label.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;

  const hardCut = normalized.slice(0, maxLength);
  const lastSpace = hardCut.lastIndexOf(' ');
  const safeCut = lastSpace >= Math.floor(maxLength * 0.6) ? hardCut.slice(0, lastSpace) : hardCut;
  return `${safeCut.trim()}…`;
}

function truncateBusinessCapabilityLabel(label: string, maxLength = 72): string {
  const normalized = label.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;

  const hardCut = normalized.slice(0, maxLength);
  const lastSpace = hardCut.lastIndexOf(' ');
  const safeCut = lastSpace >= Math.floor(maxLength * 0.6) ? hardCut.slice(0, lastSpace) : hardCut;
  return `${safeCut.trim()}…`;
}

function truncateAcceptanceCriteriaLabel(label: string, maxLength = 78): string {
  const normalized = label.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;

  const hardCut = normalized.slice(0, maxLength);
  const lastSpace = hardCut.lastIndexOf(' ');
  const safeCut = lastSpace >= Math.floor(maxLength * 0.6) ? hardCut.slice(0, lastSpace) : hardCut;
  return `${safeCut.trim()}…`;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function positionInRing(index: number, total: number, radius: number, centerX = 0, centerY = 0) {
  const safeTotal = Math.max(total, 1);
  const angle = ((Math.PI * 2) / safeTotal) * index;
  return {
    x: centerX + radius * Math.cos(angle),
    y: centerY + radius * Math.sin(angle),
  };
}

function positionInLane(index: number, total: number, x: number, top = 120, rowGap = 110) {
  const safeTotal = Math.max(total, 1);
  const laneHeight = (safeTotal - 1) * rowGap;
  const centeredStart = top - laneHeight / 2 + 360;
  return {
    x,
    y: centeredStart + index * rowGap,
  };
}

function positionInStack(index: number, x: number, startY = 480, rowGap = 110) {
  return {
    x,
    y: startY + index * rowGap,
  };
}

function toFlowNodes(
  graph: KnowledgeGraph,
  selectedNodeId: string | null,
  highlightedNodes: Set<string>,
  expandedSpacing: boolean,
): Node[] {
  const byLabel = (a: GraphNode, b: GraphNode) => (a.label || a.id).localeCompare(b.label || b.id);
  const modules = graph.nodes.filter((node) => node.type === 'module').sort(byLabel);
  const components = graph.nodes.filter((node) => node.type === 'component').sort(byLabel);
  const capabilities = graph.nodes.filter((node) => node.type === 'business_capability').sort(byLabel);
  const processes = graph.nodes.filter((node) => node.type === 'business_process').sort(byLabel);
  const businessRules = graph.nodes.filter((node) => node.type === 'business_rule').sort(byLabel);
  const roles = graph.nodes.filter((node) => node.type === 'role').sort(byLabel);
  const entities = graph.nodes.filter((node) => node.type === 'entity').sort(byLabel);
  const states = graph.nodes.filter((node) => node.type === 'state').sort(byLabel);
  const operations = graph.nodes.filter((node) => node.type === 'system_operation').sort(byLabel);
  const apis = graph.nodes.filter((node) => node.type === 'api').sort(byLabel);
  const acceptanceCriteria = graph.nodes.filter((node) => node.type === 'acceptance_criteria').sort(byLabel);
  const configurations = graph.nodes.filter((node) => node.type === 'configuration').sort(byLabel);
  const requirements = graph.nodes.filter((node) => node.type === 'requirement').sort(byLabel);
  const userStories = graph.nodes.filter((node) => node.type === 'user_story').sort(byLabel);
  const testCases = graph.nodes.filter((node) => node.type === 'test_case').sort(byLabel);
  const defects = graph.nodes.filter((node) => node.type === 'bug').sort(byLabel);
  const otherArtifacts = graph.nodes
    .filter(
      (node) =>
        node.type !== 'module' &&
        node.type !== 'component' &&
        node.type !== 'business_capability' &&
        node.type !== 'business_process' &&
        node.type !== 'business_rule' &&
        node.type !== 'role' &&
        node.type !== 'entity' &&
        node.type !== 'state' &&
        node.type !== 'system_operation' &&
        node.type !== 'api' &&
        node.type !== 'acceptance_criteria' &&
        node.type !== 'configuration' &&
        node.type !== 'requirement' &&
        node.type !== 'user_story' &&
        node.type !== 'test_case' &&
        node.type !== 'bug',
    )
    .sort(byLabel);

  const nodeWidth = expandedSpacing ? 260 : 240;
  const mkNode = (
    node: KnowledgeGraph['nodes'][number],
    position: { x: number; y: number },
  ): Node => {
    const color = colorForNode(node.type ?? 'default');
    const rawLabel = node.label || 'Unnamed Node';
    const displayLabel = node.type === 'business_rule'
      ? truncateBusinessRuleLabel(rawLabel)
      : node.type === 'business_capability'
      ? truncateBusinessCapabilityLabel(rawLabel)
      : node.type === 'acceptance_criteria'
      ? truncateAcceptanceCriteriaLabel(rawLabel)
      : rawLabel;
    const isSelected = selectedNodeId === node.id;
    const hasSelection = selectedNodeId !== null;
    const isHighlighted = highlightedNodes.has(node.id);
    return {
      id: node.id,
      position,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      draggable: true,
      selectable: true,
      style: {
         width: nodeWidth,
         borderRadius: 12,
         border: isSelected ? `2px solid ${color}` : `1px solid ${color}55`,
         background: `${color}18`,
         color: 'hsl(var(--foreground))',
         opacity: hasSelection && !isHighlighted ? 0.24 : 1,
         boxShadow: isSelected
           ? `0 0 0 4px ${color}33, 0 2px 8px ${color}22`
           : isHighlighted
           ? `0 0 0 2px ${color}44`
           : undefined,
         padding: '8px 10px',
         transition: 'all 0.2s ease',
       },
      data: {
        label: (
          <div className="text-base leading-6 text-foreground">
             <div
               className="font-semibold text-[15px] leading-6 break-words text-center text-foreground"
               title={rawLabel || node.id}
             >
              {displayLabel}
            </div>
             <div className="text-[12px] uppercase tracking-wide text-foreground/90 mt-1 text-center">
              {node.type?.replace('_', ' ') ?? 'artifact'}
            </div>
          </div>
        ),
      },
    };
  };

  const laneX = expandedSpacing
    ? {
        module: 110,
        capability: 430,
        process: 750,
        businessRule: 1070,
        entity: 1560,
        role: 1560,
        state: 1730,
        operation: 1900,
        api: 2070,
        component: 2240,
        requirement: 2410,
        userStory: 2230,
        acceptanceCriteria: 2670,
        testCase: 3040,
        defect: 3460,
        configuration: 3580,
        other: 3790,
      }
    : {
        module: 80,
        capability: 330,
        process: 580,
        businessRule: 830,
        entity: 1240,
        role: 1240,
        state: 1380,
        operation: 1520,
        api: 1660,
        component: 1800,
        requirement: 1940,
        userStory: 1740,
        acceptanceCriteria: 2120,
        testCase: 2470,
        defect: 2845,
        configuration: 2930,
        other: 3100,
      };
  // business_process and state are intentionally hidden from graph display
  const maxLaneCount = Math.max(
    modules.length,
    components.length,
    capabilities.length,
    businessRules.length,
    roles.length,
    entities.length,
    operations.length,
    apis.length,
    requirements.length,
    userStories.length,
    acceptanceCriteria.length,
    testCases.length,
    defects.length,
    configurations.length,
    otherArtifacts.length,
    1,
  );
  const rowGap = expandedSpacing
    ? Math.max(136, Math.min(168, 130 + Math.floor(maxLaneCount / 6) * 8))
    : Math.max(112, Math.min(136, 108 + Math.floor(maxLaneCount / 8) * 6));
  const topOffset = expandedSpacing ? 140 : 120;
  const businessRuleGap = Math.round(rowGap * 1.18);
  const entityTopOffset = topOffset;
  const roleSeparation = expandedSpacing
    ? Math.max(10, Math.round(rowGap * 0.08))
    : Math.max(8, Math.round(rowGap * 0.06));
  const entityStartY = entityTopOffset + 360;
  const roleStartY = entityStartY + Math.max(entities.length, 1) * rowGap + roleSeparation;

  const moduleNodes = modules.map((node, index) =>
    mkNode(node, positionInLane(index, modules.length, laneX.module, topOffset, rowGap)),
  );
  const componentNodes = components.map((node, index) =>
    mkNode(node, positionInLane(index, components.length, laneX.component, topOffset, rowGap)),
  );
  const capabilityNodes = capabilities.map((node, index) =>
    mkNode(node, positionInLane(index, capabilities.length, laneX.capability, topOffset, rowGap)),
  );
  const processNodes = processes.map((node, index) =>
    mkNode(node, positionInLane(index, processes.length, laneX.process, topOffset, rowGap)),
  );
  const businessRuleNodes = businessRules.map((node, index) =>
    mkNode(node, positionInLane(index, businessRules.length, laneX.businessRule, topOffset, businessRuleGap)),
  );
  const roleNodes = roles.map((node, index) =>
    mkNode(node, positionInStack(index, laneX.role, roleStartY, rowGap)),
  );
  const entityNodes = entities.map((node, index) =>
    mkNode(node, positionInStack(index, laneX.entity, entityStartY, rowGap)),
  );
  const stateNodes = states.map((node, index) =>
    mkNode(node, positionInLane(index, states.length, laneX.state, topOffset, rowGap)),
  );
  const apiNodes = apis.map((node, index) =>
    mkNode(node, positionInLane(index, apis.length, laneX.api, topOffset, rowGap)),
  );
  const requirementNodes = requirements.map((node, index) =>
    mkNode(node, positionInLane(index, requirements.length, laneX.requirement, topOffset, rowGap)),
  );
  const userStoryNodes = userStories.map((node, index) =>
    mkNode(node, positionInLane(index, userStories.length, laneX.userStory, topOffset, rowGap)),
  );
  const acceptanceCriteriaNodes = acceptanceCriteria.map((node, index) =>
    mkNode(node, positionInLane(index, acceptanceCriteria.length, laneX.acceptanceCriteria, topOffset, rowGap)),
  );
  const testCaseNodes = testCases.map((node, index) =>
    mkNode(node, positionInLane(index, testCases.length, laneX.testCase, topOffset, rowGap)),
  );
  const defectNodes = defects.map((node, index) =>
    mkNode(node, positionInLane(index, defects.length, laneX.defect, topOffset, rowGap)),
  );
  const configurationNodes = configurations.map((node, index) =>
    mkNode(node, positionInLane(index, configurations.length, laneX.configuration, topOffset, rowGap)),
  );
  const otherArtifactNodes = otherArtifacts.map((node, index) =>
    mkNode(node, positionInLane(index, otherArtifacts.length, laneX.other, topOffset, rowGap)),
  );

  // business_process and state nodes are hidden from display
  return [
    ...moduleNodes,
    ...capabilityNodes,
    ...businessRuleNodes,
    ...entityNodes,
    ...roleNodes,
    ...apiNodes,
    ...componentNodes,
    ...requirementNodes,
    ...userStoryNodes,
    ...acceptanceCriteriaNodes,
    ...testCaseNodes,
    ...defectNodes,
    ...configurationNodes,
    ...otherArtifactNodes,
  ];
}

function toFlowEdges(
  graph: KnowledgeGraph,
  selectedNodeId: string | null,
  highlightedEdges: Set<string>,
  selectedModuleId: string,
  selectedComponentId: string,
): Edge[] {
  const nodeTypeById = new Map(graph.nodes.map((node) => [node.id, node.type]));
  const hasFilterFocus = selectedModuleId !== 'all' || selectedComponentId !== 'all';
  const seenEdgeKeys = new Set<string>();
  const renderedEdges = graph.edges.filter((edge) => {
    const key = `${edge.source}|${edge.target}|${edge.relationship}`;
    if (seenEdgeKeys.has(key)) return false;
    seenEdgeKeys.add(key);
    return true;
  });

  // Add indirect module hop edges only when a specific module is selected.
  if (selectedModuleId !== 'all') {
    const moduleAdj = new Map<string, Set<string>>();
    for (const edge of graph.edges) {
      const sourceType = nodeTypeById.get(edge.source);
      const targetType = nodeTypeById.get(edge.target);
      const isModuleToModule = sourceType === 'module' && targetType === 'module';
      if (!isModuleToModule) continue;
      if (!moduleAdj.has(edge.source)) moduleAdj.set(edge.source, new Set());
      moduleAdj.get(edge.source)?.add(edge.target);
    }

    const directTargets = moduleAdj.get(selectedModuleId) ?? new Set<string>();
    const visited = new Set<string>([selectedModuleId]);
    const queue: Array<{ id: string; depth: number }> = [{ id: selectedModuleId, depth: 0 }];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      for (const next of moduleAdj.get(current.id) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push({ id: next, depth: current.depth + 1 });
        }

        // Add synthetic indirect hop only for 2+ hops and only if not a direct edge.
        const hopDepth = current.depth + 1;
        if (hopDepth >= 2 && !directTargets.has(next)) {
          const exists = renderedEdges.some(
            (edge) => edge.source === selectedModuleId && edge.target === next,
          );
          if (!exists) {
            renderedEdges.push({
              source: selectedModuleId,
              target: next,
              relationship: `indirect_${hopDepth}_hop`,
              strength: 'low',
            });
          }
        }
      }
    }
  }

  return renderedEdges.map((edge, index) => ({
    ...(function () {
      const sourceType = nodeTypeById.get(edge.source);
      const targetType = nodeTypeById.get(edge.target);
      const isModuleToModule = sourceType === 'module' && targetType === 'module';
      const edgeKey = `${edge.source}|${edge.target}|${edge.relationship}`;
      const isHighlighted = highlightedEdges.has(edgeKey);
      const isImpactHopRelation = /^IMPACT_L\d+$/i.test(edge.relationship);
      const showLabel = !isModuleToModule && (hasFilterFocus || isHighlighted);
      const relationLabel = /^indirect_\d+_hop$/.test(edge.relationship)
        ? edge.relationship.replace(/^indirect_(\d+)_hop$/, 'indirect $1-hop')
        : isImpactHopRelation
        ? edge.relationship.toUpperCase()
        : edge.relationship.replace(/_/g, ' ');
      const isIndirectHop = edge.relationship.startsWith('indirect_');
      const isDirectModuleRelation = isModuleToModule && (edge.relationship === 'depends_on' || edge.relationship === 'impacts');
      const isModuleComponent = (sourceType === 'module' && targetType === 'component') || (sourceType === 'component' && targetType === 'module');
      const edgeImpactLevel = impactLevelFromEdge(edge);
      const edgeScore = typeof edge.score === 'number'
        ? Math.max(0.15, Math.min(1, edge.score))
        : edgeImpactLevel === 'high'
        ? 0.82
        : edgeImpactLevel === 'medium'
        ? 0.58
        : 0.34;
      const dynamicWidth = 1.2 + edgeScore * 3.8;

      return {
        id: `edge-${index}-${edge.source}-${edge.target}-${edge.relationship}`,
        source: edge.source,
        target: edge.target,
        type: 'smoothstep',
        label: showLabel ? relationLabel : undefined,
        animated: edge.relationship === 'trace_link',
        style: {
          stroke: isHighlighted
            ? '#f59e0b'
            : edge.relationship === 'trace_link'
            ? '#a78bfa'
            : isIndirectHop
            ? '#94a3b8'
            : isModuleToModule
            ? '#0f172a'
            : '#64748b',
          strokeWidth: isHighlighted
            ? Math.max(2.6, dynamicWidth + 0.8)
            : isDirectModuleRelation
            ? Math.max(3.0, dynamicWidth)
            : isIndirectHop
            ? Math.max(1.5, dynamicWidth * 0.75)
            : isModuleComponent
            ? Math.max(1.2, dynamicWidth * 0.8)
            : isModuleToModule
            ? Math.max(1.6, dynamicWidth)
            : edge.relationship === 'trace_link'
            ? Math.max(1.8, dynamicWidth)
            : edgeImpactLevel === 'high'
            ? Math.max(3.2, dynamicWidth)
            : edgeImpactLevel === 'medium'
            ? Math.max(2.3, dynamicWidth * 0.92)
            : Math.max(1.4, dynamicWidth * 0.75),
          strokeDasharray: isIndirectHop
            ? '6 4'
            : edge.score !== undefined && edge.score < 0.45
            ? '5 4'
            : edgeImpactLevel === 'low'
            ? '5 4'
            : undefined,
          opacity: selectedNodeId && !isHighlighted ? 0.16 : 1,
        },
        labelStyle: {
          fill: '#f8fafc',
          fontSize: 13,
          fontWeight: isModuleToModule ? 600 : 500,
        },
        labelBgStyle: {
          fill: '#020617f2',
        },
        labelBgPadding: [6, 4] as [number, number],
        labelBgBorderRadius: 4,
      };
    })(),
  }));
}

function buildHighlightSets(
  graph: KnowledgeGraph,
  selectedNodeId: string | null,
  selectedNodeType: string | null,
  expandSelectedPath: boolean,
): { highlightedNodes: Set<string>; highlightedEdges: Set<string> } {
  if (!selectedNodeId && !selectedNodeType) {
    return { highlightedNodes: new Set<string>(), highlightedEdges: new Set<string>() };
  }

  const neighbors = new Map<string, Array<{ nodeId: string; edgeKey: string }>>();
  for (const edge of graph.edges) {
    const key = `${edge.source}|${edge.target}|${edge.relationship}`;
    if (!neighbors.has(edge.source)) neighbors.set(edge.source, []);
    if (!neighbors.has(edge.target)) neighbors.set(edge.target, []);
    neighbors.get(edge.source)?.push({ nodeId: edge.target, edgeKey: key });
    neighbors.get(edge.target)?.push({ nodeId: edge.source, edgeKey: key });
  }

  const highlightedNodes = new Set<string>();
  const highlightedEdges = new Set<string>();

  const selectedTypeNodeIds = new Set<string>();
  if (selectedNodeType) {
    for (const node of graph.nodes) {
      if ((node.type?.trim() || 'unknown') === selectedNodeType) {
        selectedTypeNodeIds.add(node.id);
        highlightedNodes.add(node.id);
      }
    }
  }

  if (selectedNodeId) {
    highlightedNodes.add(selectedNodeId);
  }

  let frontier = Array.from(highlightedNodes);
  const hasTypeFocus = selectedTypeNodeIds.size > 0;
  const maxDepth = selectedNodeId
    ? (expandSelectedPath ? 3 : 1)
    : hasTypeFocus
    ? 1
    : 0;

  for (let depth = 0; depth < maxDepth; depth += 1) {
    const next: string[] = [];
    for (const nodeId of frontier) {
      for (const neighbor of neighbors.get(nodeId) ?? []) {
        highlightedEdges.add(neighbor.edgeKey);
        if (!highlightedNodes.has(neighbor.nodeId)) {
          highlightedNodes.add(neighbor.nodeId);
          next.push(neighbor.nodeId);
        }
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }

  return { highlightedNodes, highlightedEdges };
}

function findShortestPath(
  graph: KnowledgeGraph,
  startNodeId: string,
  endNodeId: string,
): { nodeIds: Set<string>; edgeKeys: Set<string>; hops: number } | null {
  if (startNodeId === endNodeId) {
    return {
      nodeIds: new Set<string>([startNodeId]),
      edgeKeys: new Set<string>(),
      hops: 0,
    };
  }

  const adjacency = new Map<string, Array<{ nodeId: string; edgeKey: string }>>();
  for (const edge of graph.edges) {
    const edgeKey = `${edge.source}|${edge.target}|${edge.relationship}`;
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
    adjacency.get(edge.source)?.push({ nodeId: edge.target, edgeKey });
    adjacency.get(edge.target)?.push({ nodeId: edge.source, edgeKey });
  }

  const queue: string[] = [startNodeId];
  const visited = new Set<string>([startNodeId]);
  const parent = new Map<string, { prev: string; edgeKey: string }>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor.nodeId)) continue;
      visited.add(neighbor.nodeId);
      parent.set(neighbor.nodeId, { prev: current, edgeKey: neighbor.edgeKey });
      if (neighbor.nodeId === endNodeId) {
        const nodeIds = new Set<string>([endNodeId]);
        const edgeKeys = new Set<string>();
        let cursor = endNodeId;
        let hops = 0;
        while (cursor !== startNodeId) {
          const step = parent.get(cursor);
          if (!step) break;
          edgeKeys.add(step.edgeKey);
          nodeIds.add(step.prev);
          cursor = step.prev;
          hops += 1;
        }
        return { nodeIds, edgeKeys, hops };
      }
      queue.push(neighbor.nodeId);
    }
  }

  return null;
}

function findShortestPathWithDetails(
  graph: KnowledgeGraph,
  startNodeId: string,
  endNodeId: string,
  options?: {
    excludeImpactEdges?: boolean;
    excludedRelationships?: ReadonlySet<string>;
  },
): {
  nodeIds: Set<string>;
  edgeKeys: Set<string>;
  hops: number;
  segments: Array<{
    fromNodeId: string;
    fromLabel: string;
    relationship: string;
    toNodeId: string;
    toLabel: string;
  }>;
} | null {
  if (startNodeId === endNodeId) {
    const startNode = graph.nodes.find((node) => node.id === startNodeId);
    return {
      nodeIds: new Set<string>([startNodeId]),
      edgeKeys: new Set<string>(),
      hops: 0,
      segments: startNode
        ? [
            {
              fromNodeId: startNode.id,
              fromLabel: startNode.label || startNode.id,
              relationship: 'SELF',
              toNodeId: startNode.id,
              toLabel: startNode.label || startNode.id,
            },
          ]
        : [],
    };
  }

  const excludeImpactEdges = options?.excludeImpactEdges ?? false;
  const excludedRelationships = options?.excludedRelationships;
  const adjacency = new Map<string, Array<{ nodeId: string; edgeKey: string; relationship: string }>>();
  for (const edge of graph.edges) {
    if (excludeImpactEdges && /^IMPACT_L\d+$/i.test(edge.relationship)) continue;
    if (excludedRelationships?.has(edge.relationship)) continue;
    const edgeKey = `${edge.source}|${edge.target}|${edge.relationship}`;
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
    adjacency.get(edge.source)?.push({ nodeId: edge.target, edgeKey, relationship: edge.relationship });
    adjacency.get(edge.target)?.push({ nodeId: edge.source, edgeKey, relationship: edge.relationship });
  }

  const queue: string[] = [startNodeId];
  const visited = new Set<string>([startNodeId]);
  const parent = new Map<string, { prev: string; edgeKey: string; relationship: string }>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor.nodeId)) continue;
      visited.add(neighbor.nodeId);
      parent.set(neighbor.nodeId, { prev: current, edgeKey: neighbor.edgeKey, relationship: neighbor.relationship });
      if (neighbor.nodeId === endNodeId) {
        const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
        const nodeIds = new Set<string>([endNodeId]);
        const edgeKeys = new Set<string>();
        const steps: Array<{ from: string; to: string; edgeKey: string; relationship: string }> = [];
        let cursor = endNodeId;
        let hops = 0;

        while (cursor !== startNodeId) {
          const step = parent.get(cursor);
          if (!step) break;
          edgeKeys.add(step.edgeKey);
          nodeIds.add(step.prev);
          steps.push({ from: step.prev, to: cursor, edgeKey: step.edgeKey, relationship: step.relationship });
          cursor = step.prev;
          hops += 1;
        }

        steps.reverse();
        const segments = steps.map((step) => ({
          fromNodeId: step.from,
          fromLabel: nodeById.get(step.from)?.label || step.from,
          relationship: step.relationship,
          toNodeId: step.to,
          toLabel: nodeById.get(step.to)?.label || step.to,
        }));

        return { nodeIds, edgeKeys, hops, segments };
      }
      queue.push(neighbor.nodeId);
    }
  }

  return null;
}

function findSemanticImpactPathWithDetails(
  graph: KnowledgeGraph,
  startNodeId: string,
  endNodeId: string,
): {
  nodeIds: Set<string>;
  edgeKeys: Set<string>;
  hops: number;
  segments: Array<{
    fromNodeId: string;
    fromLabel: string;
    relationship: string;
    toNodeId: string;
    toLabel: string;
  }>;
} | null {
  const startNode = graph.nodes.find((node) => node.id === startNodeId);
  const endNode = graph.nodes.find((node) => node.id === endNodeId);
  if (!startNode || !endNode) return null;
  if (!isImpactEligibleType(startNode.type) || !isImpactEligibleType(endNode.type)) return null;
  if (startNode.type !== endNode.type) return null;

  if (startNodeId === endNodeId) {
    return {
      nodeIds: new Set<string>([startNodeId]),
      edgeKeys: new Set<string>(),
      hops: 0,
      segments: [
        {
          fromNodeId: startNode.id,
          fromLabel: startNode.label || startNode.id,
          relationship: 'SELF',
          toNodeId: startNode.id,
          toLabel: startNode.label || startNode.id,
        },
      ],
    };
  }

  const allowedRelationships = new Set(['ENABLES', 'DEPENDS_ON']);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, Array<{ nodeId: string; edgeKey: string; relationship: string }>>();

  for (const edge of graph.edges) {
    const relationship = edge.relationship.toUpperCase();
    if (!allowedRelationships.has(relationship)) continue;

    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode) continue;
    if (sourceNode.type !== startNode.type || targetNode.type !== startNode.type) continue;

    const edgeKey = `${edge.source}|${edge.target}|${edge.relationship}`;
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    adjacency.get(edge.source)?.push({ nodeId: edge.target, edgeKey, relationship: edge.relationship });
  }

  const queue: string[] = [startNodeId];
  const visited = new Set<string>([startNodeId]);
  const parent = new Map<string, { prev: string; edgeKey: string; relationship: string }>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    for (const neighbor of adjacency.get(current) ?? []) {
      if (visited.has(neighbor.nodeId)) continue;
      visited.add(neighbor.nodeId);
      parent.set(neighbor.nodeId, {
        prev: current,
        edgeKey: neighbor.edgeKey,
        relationship: neighbor.relationship,
      });

      if (neighbor.nodeId === endNodeId) {
        const nodeIds = new Set<string>([endNodeId]);
        const edgeKeys = new Set<string>();
        const steps: Array<{ from: string; to: string; edgeKey: string; relationship: string }> = [];
        let cursor = endNodeId;
        let hops = 0;

        while (cursor !== startNodeId) {
          const step = parent.get(cursor);
          if (!step) break;
          edgeKeys.add(step.edgeKey);
          nodeIds.add(step.prev);
          steps.push({ from: step.prev, to: cursor, edgeKey: step.edgeKey, relationship: step.relationship });
          cursor = step.prev;
          hops += 1;
        }

        steps.reverse();
        const segments = steps.map((step) => ({
          fromNodeId: step.from,
          fromLabel: nodeById.get(step.from)?.label || step.from,
          relationship: step.relationship,
          toNodeId: step.to,
          toLabel: nodeById.get(step.to)?.label || step.to,
        }));

        return { nodeIds, edgeKeys, hops, segments };
      }

      queue.push(neighbor.nodeId);
    }
  }

  return null;
}

function findSemanticImpactPathWithReverseFallback(
  graph: KnowledgeGraph,
  startNodeId: string,
  endNodeId: string,
): {
  nodeIds: Set<string>;
  edgeKeys: Set<string>;
  hops: number;
  segments: Array<{
    fromNodeId: string;
    fromLabel: string;
    relationship: string;
    toNodeId: string;
    toLabel: string;
  }>;
} | null {
  const forward = findSemanticImpactPathWithDetails(graph, startNodeId, endNodeId);
  if (forward) return forward;
  return findSemanticImpactPathWithDetails(graph, endNodeId, startNodeId);
}

function findImpactHopPathWithDetails(
  graph: KnowledgeGraph,
  startNodeId: string,
  endNodeId: string,
): {
  nodeIds: Set<string>;
  edgeKeys: Set<string>;
  hops: number;
  segments: Array<{
    fromNodeId: string;
    fromLabel: string;
    relationship: string;
    toNodeId: string;
    toLabel: string;
  }>;
} | null {
  const startNode = graph.nodes.find((node) => node.id === startNodeId);
  const endNode = graph.nodes.find((node) => node.id === endNodeId);
  if (!startNode || !endNode) return null;
  if (!isImpactEligibleType(startNode.type) || !isImpactEligibleType(endNode.type)) return null;
  if (startNode.type !== endNode.type) return null;

  const allowedImpactRelationships = new Set(
    graph.edges
      .map((edge) => edge.relationship?.toUpperCase())
      .filter((relationship): relationship is string => Boolean(relationship && /^IMPACT_L\d+$/.test(relationship))),
  );

  if (allowedImpactRelationships.size === 0) return null;

  const forward = findShortestPathWithDetails(graph, startNodeId, endNodeId, {
    excludeImpactEdges: false,
    excludedRelationships: new Set(
      graph.edges
        .map((edge) => edge.relationship)
        .filter((relationship) => !allowedImpactRelationships.has(relationship.toUpperCase())),
    ),
  });

  if (forward) return forward;

  return findShortestPathWithDetails(graph, endNodeId, startNodeId, {
    excludeImpactEdges: false,
    excludedRelationships: new Set(
      graph.edges
        .map((edge) => edge.relationship)
        .filter((relationship) => !allowedImpactRelationships.has(relationship.toUpperCase())),
    ),
  });
}

function moduleNameFromId(moduleId: string): string {
  return moduleId.replace(/^module:/, '');
}

function isImpactEligibleType(value: string | undefined | null): value is 'business_capability' | 'business_rule' {
  return value === 'business_capability' || value === 'business_rule';
}

function componentBelongsToModule(
  graph: KnowledgeGraph,
  componentId: string,
  moduleId: string,
): boolean {
  return graph.edges.some(
    (edge) =>
      edge.relationship === 'contains' &&
      edge.source === moduleId &&
      edge.target === componentId,
  );
}

function filterKnowledgeGraph(
  graph: KnowledgeGraph,
  selectedModuleId: string,
  selectedComponentId: string,
): KnowledgeGraph {
  if (selectedModuleId === 'all' && selectedComponentId === 'all') {
    return graph;
  }

  const neighbors = new Map<string, Set<string>>();
  const directedEdges = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!neighbors.has(edge.source)) neighbors.set(edge.source, new Set());
    if (!neighbors.has(edge.target)) neighbors.set(edge.target, new Set());
    neighbors.get(edge.source)?.add(edge.target);
    neighbors.get(edge.target)?.add(edge.source);

    if (!directedEdges.has(edge.source)) directedEdges.set(edge.source, new Set());
    directedEdges.get(edge.source)?.add(edge.target);
  }

  const seedNodes = new Set<string>();
  if (selectedModuleId !== 'all') {
    seedNodes.add(selectedModuleId);
    for (const node of graph.nodes) {
      if (node.type !== 'component') continue;
      if (componentBelongsToModule(graph, node.id, selectedModuleId)) {
        seedNodes.add(node.id);
      }
    }
  }

  if (selectedComponentId !== 'all') {
    seedNodes.add(selectedComponentId);
  }

  const depthLimit = selectedComponentId !== 'all' ? 3 : 2;
  const visited = new Set<string>(seedNodes);
  let frontier = [...seedNodes];

  for (let depth = 0; depth < depthLimit; depth += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of neighbors.get(id) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          next.push(neighbor);
        }
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }

  const nodes = graph.nodes.filter((node) => visited.has(node.id));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
  );

  if (selectedModuleId !== 'all') {
    const retainedNodeIds = new Set<string>();
    retainedNodeIds.add(selectedModuleId);
    for (const node of nodes) {
      if (node.id === selectedModuleId) {
        retainedNodeIds.add(node.id);
        continue;
      }
      if (node.type === 'component') {
        if (componentBelongsToModule(graph, node.id, selectedModuleId)) {
          retainedNodeIds.add(node.id);
        }
        continue;
      }
      const hasPathFromSeeds = [...seedNodes].some((seed) => {
        if (seed === node.id) return true;
        return directedEdges.get(seed)?.has(node.id) ?? false;
      });
      if (hasPathFromSeeds || neighbors.get(node.id)?.size) {
        retainedNodeIds.add(node.id);
      }
    }

    // Deduplicate nodes by ID before filtering
    const seenNodeIds = new Set<string>();
    const reducedNodes = nodes.filter((node) => {
      if (!retainedNodeIds.has(node.id) || seenNodeIds.has(node.id)) return false;
      seenNodeIds.add(node.id);
      return true;
    });
    const reducedNodeIds = new Set(reducedNodes.map((node) => node.id));
    const reducedEdges = edges.filter(
      (edge) => reducedNodeIds.has(edge.source) && reducedNodeIds.has(edge.target),
    );
    return { nodes: reducedNodes, edges: reducedEdges };
  }

  // Deduplicate nodes by ID in the final return
  const seenNodeIds = new Set<string>();
  const finalNodes = nodes.filter((node) => {
    if (seenNodeIds.has(node.id)) return false;
    seenNodeIds.add(node.id);
    return true;
  });

  return { nodes: finalNodes, edges };
}

function applyTypeFilter(
  graph: KnowledgeGraph,
  nodeTypeFilter: string,
  selectedNodeId: string | null,
): KnowledgeGraph {
  if (nodeTypeFilter === 'all') return graph;

  const matchingTypeIds = new Set(
    graph.nodes
      .filter((node) => (node.type?.trim() || 'unknown').toLowerCase() === nodeTypeFilter.toLowerCase())
      .map((node) => node.id),
  );

  if (!selectedNodeId) {
    const retainedIds = new Set<string>(matchingTypeIds);
    for (const edge of graph.edges) {
      if (matchingTypeIds.has(edge.source)) retainedIds.add(edge.target);
      if (matchingTypeIds.has(edge.target)) retainedIds.add(edge.source);
    }

    // Deduplicate nodes by ID before filtering
    const seenNodeIds = new Set<string>();
    const filteredNodes = graph.nodes.filter((node) => {
      if (!retainedIds.has(node.id) || seenNodeIds.has(node.id)) return false;
      seenNodeIds.add(node.id);
      return true;
    });
    const filteredEdges = graph.edges.filter(
      (edge) => retainedIds.has(edge.source) && retainedIds.has(edge.target),
    );

    return { nodes: filteredNodes, edges: filteredEdges };
  }

  const retainedIds = new Set<string>([selectedNodeId]);
  const filteredEdges = graph.edges.filter((edge) => {
    const sourceIsSelected = edge.source === selectedNodeId;
    const targetIsSelected = edge.target === selectedNodeId;

    if (!sourceIsSelected && !targetIsSelected) return false;

    const otherNodeId = sourceIsSelected ? edge.target : edge.source;
    if (!matchingTypeIds.has(otherNodeId)) return false;

    retainedIds.add(otherNodeId);
    return true;
  });

  if (filteredEdges.length === 0) {
    // Deduplicate nodes when filtering
    const seenNodeIds = new Set<string>();
    const nodes = graph.nodes.filter((node) => {
      if (node.id !== selectedNodeId || seenNodeIds.has(node.id)) return false;
      seenNodeIds.add(node.id);
      return true;
    });
    return {
      nodes,
      edges: [],
    };
  }

  // Deduplicate nodes by ID before filtering
  const seenNodeIds = new Set<string>();
  const filteredNodes = graph.nodes.filter((node) => {
    if (!retainedIds.has(node.id) || seenNodeIds.has(node.id)) return false;
    seenNodeIds.add(node.id);
    return true;
  });

  return { nodes: filteredNodes, edges: filteredEdges };
}

function sortByLabel(nodes: GraphNode[]): GraphNode[] {
  return [...nodes].sort((a, b) => a.label.localeCompare(b.label));
}

function normalizeTypeForMetrics(item: { contentType?: string; title?: string; externalId?: string; content?: string }): string {
  const rawType = String(item.contentType || '').toLowerCase().replace(/\s+/g, '_');
  if (['test_case', 'testcase', 'test', 'tests', 'qa_test', 'test_cases', 'test_scenario'].includes(rawType)) {
    return 'test_case';
  }
  if (['bug', 'defect', 'defects', 'issue', 'issues'].includes(rawType)) {
    return 'bug';
  }

  const title = String(item.title ?? '').toLowerCase();
  const ext = String(item.externalId ?? '').toLowerCase();
  const content = String(item.content ?? '').slice(0, 400).toLowerCase();
  const blob = `${title} ${ext} ${content}`;

  if (/\b(tc[-_\s]?\d+|test\s?case|test\s?scenario|uat\s?test|qa\s?test)\b/.test(blob)) {
    return 'test_case';
  }
  if (/\b(bug[-_\s]?\d+|defect[-_\s]?\d+|jira[-_\s]?(bug|defect)|production\s?issue)\b/.test(blob)) {
    return 'bug';
  }

  return rawType || 'unknown';
}

function buildGraphSideInfo(graph: KnowledgeGraph, items: Array<{ id: string; title: string; contentType?: string; externalId?: string; content?: string }>): GraphSideInfo {
  const modules = (graph.nodes ?? [])
    .filter((node) => node.type === 'module')
    .map((node) => ({ id: node.id, label: node.label }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const typeCounts: Record<string, number> = {};
  const testCasesAndDefects: Array<{ id: string; title: string; contentType: string }> = [];
  for (const item of items) {
    const normalized = normalizeTypeForMetrics(item);
    typeCounts[normalized] = (typeCounts[normalized] ?? 0) + 1;
    if (normalized === 'test_case' || normalized === 'bug') {
      testCasesAndDefects.push({
        id: item.id,
        title: item.title,
        contentType: normalized,
      });
    }
  }

  return { modules, testCasesAndDefects, typeCounts };
}

function toCsvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '');
  if (/[,"\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function KnowledgeGraphView({ projectId }: KnowledgeGraphViewProps) {
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [sideInfo, setSideInfo] = useState<GraphSideInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState<string>('all');
  const [selectedComponentId, setSelectedComponentId] = useState<string>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeType, setSelectedNodeType] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');
  const [expandedSpacing, setExpandedSpacing] = useState(false);
  const [expandSelectedPath, setExpandSelectedPath] = useState(false);
  const [isExpandedView, setIsExpandedView] = useState(false);
  const [useCircularNodes, setUseCircularNodes] = useState(true);
  const [nodeSearchText, setNodeSearchText] = useState('');
  const [graphFilterNodeType, setGraphFilterNodeType] = useState<string>('all');
  const [pathStartNodeId, setPathStartNodeId] = useState<string>('none');
  const [pathEndNodeId, setPathEndNodeId] = useState<string>('none');

  const resetToDefaultView = useCallback(() => {
    setSelectedModuleId('all');
    setSelectedComponentId('all');
    setSelectedNodeId(null);
    setSelectedNodeType(null);
    setViewMode('graph');
    setExpandedSpacing(false);
    setExpandSelectedPath(false);
    setIsExpandedView(false);
    setUseCircularNodes(true);
    setNodeSearchText('');
    setGraphFilterNodeType('all');
    setPathStartNodeId('none');
    setPathEndNodeId('none');
  }, []);

  const moduleNodes = useMemo(
    () => sortByLabel((graph?.nodes ?? []).filter((node) => node.type === 'module')),
    [graph],
  );

  const componentNodes = useMemo(() => {
    const components = (graph?.nodes ?? []).filter((node) => node.type === 'component');
    if (selectedModuleId === 'all') return sortByLabel(components);
    if (!graph) return [];
    return sortByLabel(
      components.filter((node) => componentBelongsToModule(graph, node.id, selectedModuleId)),
    );
  }, [graph, selectedModuleId]);

  const baseDisplayedGraph = useMemo(() => {
    if (!graph) return null;
    return filterKnowledgeGraph(graph, selectedModuleId, selectedComponentId);
  }, [graph, selectedModuleId, selectedComponentId]);

  const activeGraphFilterNodeType = selectedNodeType ?? graphFilterNodeType;

  const displayedGraph = useMemo(() => {
    if (!baseDisplayedGraph) return null;
    return applyTypeFilter(baseDisplayedGraph, activeGraphFilterNodeType, selectedNodeId);
  }, [activeGraphFilterNodeType, baseDisplayedGraph, selectedNodeId]);

  const effectiveGraph = useMemo(() => displayedGraph, [displayedGraph]);

  const searchHighlightedNodes = useMemo(() => {
    const normalizedSearch = nodeSearchText.trim().toLowerCase();
    if (!normalizedSearch || !baseDisplayedGraph) return new Set<string>();
    return new Set<string>(
      baseDisplayedGraph.nodes
        .filter((node) => {
          if (!isSearchFilterEligibleType(node.type)) return false;
          const label = (node.label ?? '').toLowerCase();
          const id = (node.id ?? '').toLowerCase();
          const typedLabel = formatTypedNodeLabel(node).toLowerCase();
          return label.includes(normalizedSearch) || id.includes(normalizedSearch) || typedLabel.includes(normalizedSearch);
        })
        .map((node) => node.id),
    );
  }, [nodeSearchText, baseDisplayedGraph]);

  const { highlightedNodes, highlightedEdges } = useMemo(
    () =>
      displayedGraph
        ? buildHighlightSets(displayedGraph, selectedNodeId, selectedNodeType, expandSelectedPath)
        : { highlightedNodes: new Set<string>(), highlightedEdges: new Set<string>() },
    [displayedGraph, selectedNodeId, selectedNodeType, expandSelectedPath],
  );

  const pathNodeOptions = useMemo(() => {
    const seen = new Set<string>();
    return [...(graph?.nodes ?? [])]
      .filter((node) => isImpactEligibleType(node.type))
      .map((node) => ({
        id: node.id,
        label: node.label || node.id,
        type: node.type,
        typedLabel: formatTypedNodeLabel(node),
      }))
      .filter((node) => {
        if (seen.has(node.id)) return false;
        seen.add(node.id);
        return true;
      })
      .sort((left, right) => left.typedLabel.localeCompare(right.typedLabel));
  }, [graph]);

  const nodeSearchSuggestions = useMemo(() => {
    const suggestions = new Set<string>();
    for (const node of baseDisplayedGraph?.nodes ?? []) {
      if (!isSearchFilterEligibleType(node.type)) continue;
      const label = formatTypedNodeLabel(node).trim();
      if (label) suggestions.add(label);
      if (suggestions.size >= 120) break;
    }
    return Array.from(suggestions)
      .sort((left, right) => left.localeCompare(right))
      .slice(0, 120);
  }, [baseDisplayedGraph]);

  const semanticPathResult = useMemo(() => {
    if (!graph || pathStartNodeId === 'none' || pathEndNodeId === 'none') {
      return null;
    }
    return findSemanticImpactPathWithReverseFallback(graph, pathStartNodeId, pathEndNodeId);
  }, [graph, pathEndNodeId, pathStartNodeId]);

  const impactHopFallbackResult = useMemo(() => {
    if (!graph || pathStartNodeId === 'none' || pathEndNodeId === 'none') {
      return null;
    }
    if (semanticPathResult) return null;
    return findImpactHopPathWithDetails(graph, pathStartNodeId, pathEndNodeId);
  }, [graph, pathEndNodeId, pathStartNodeId, semanticPathResult]);

  const activePathResult = semanticPathResult ?? impactHopFallbackResult;
  const isUsingImpactHopFallback = !semanticPathResult && Boolean(impactHopFallbackResult);

  const combinedHighlightedNodes = useMemo(() => {
    const merged = new Set<string>(highlightedNodes);
    for (const nodeId of activePathResult?.nodeIds ?? []) {
      merged.add(nodeId);
    }
    for (const nodeId of searchHighlightedNodes) {
      merged.add(nodeId);
    }
    return merged;
  }, [activePathResult, highlightedNodes, searchHighlightedNodes]);

  const combinedHighlightedEdges = useMemo(() => {
    const merged = new Set<string>(highlightedEdges);
    for (const edgeKey of activePathResult?.edgeKeys ?? []) {
      merged.add(edgeKey);
    }
    return merged;
  }, [activePathResult, highlightedEdges]);


  const loadGraph = useCallback(async (options?: { forceRebuild?: boolean }) => {
    const forceRebuild = options?.forceRebuild === true;
    const cachedGraph = !forceRebuild ? graphCache.get(projectId) : undefined;
    const cachedSideInfo = !forceRebuild ? sideInfoCache.get(projectId) : undefined;
    if (cachedGraph) {
      setGraph(cachedGraph);
      if (cachedSideInfo) setSideInfo(cachedSideInfo);
      setLoading(false);
    }

    try {
      if (!cachedGraph) setLoading(true);
      setError(null);
      const [data, itemList] = await Promise.all([
        getKnowledgeGraph(projectId, { forceRebuild }),
        listItems(projectId, { limit: 1000 }),
      ]);

      const graphWithDebug = data as typeof data & { debugSummary?: Record<string, unknown> };
      console.warn('[KnowledgeGraphView] graph-loaded', {
        projectId,
        nodeCount: data.nodes.length,
        edgeCount: data.edges.length,
        debugSummary: graphWithDebug.debugSummary ?? null,
      });
      if (typeof window !== 'undefined') {
        (window as Window & { __kgDebugSummary?: unknown }).__kgDebugSummary = {
          projectId,
          loadedAt: new Date().toISOString(),
          nodeCount: data.nodes.length,
          edgeCount: data.edges.length,
          debugSummary: graphWithDebug.debugSummary ?? null,
        };
      }

      const info = buildGraphSideInfo(data, itemList.items ?? []);
      graphCache.set(projectId, data);
      sideInfoCache.set(projectId, info);
      setGraph(data);
      setSideInfo(info);
      resetToDefaultView();
    } catch (loadError) {
      console.error('Failed to load knowledge graph:', loadError);
      setError('Failed to load knowledge graph data.');
    } finally {
      setLoading(false);
    }
  }, [projectId, resetToDefaultView]);

  const refreshGraph = useCallback(async () => {
    graphCache.delete(projectId);
    sideInfoCache.delete(projectId);
    // Only invalidate the assembled graph build cache, NOT the LLM extraction results.
    // This keeps the graph stable across refreshes when documents haven't changed.
    invalidateGraphBuildOnly(projectId);
    await loadGraph();
  }, [loadGraph, projectId]);

  const forceFreshGraph = useCallback(async () => {
    graphCache.delete(projectId);
    sideInfoCache.delete(projectId);
    invalidateGraphBuildOnly(projectId);
    await loadGraph({ forceRebuild: true });
  }, [loadGraph, projectId]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (selectedComponentId === 'all') return;
    const exists = componentNodes.some((node) => node.id === selectedComponentId);
    if (!exists) {
      setSelectedComponentId('all');
    }
  }, [componentNodes, selectedComponentId]);

  useEffect(() => {
    if (!selectedNodeId || !effectiveGraph) return;
    const exists = effectiveGraph.nodes.some((node) => node.id === selectedNodeId);
    if (!exists) setSelectedNodeId(null);
  }, [effectiveGraph, selectedNodeId]);

  useEffect(() => {
    const normalizedSearch = nodeSearchText.trim().toLowerCase();
    if (!normalizedSearch || !baseDisplayedGraph) return;

    const exactMatch = baseDisplayedGraph.nodes.find((node) => {
      if (!isSearchFilterEligibleType(node.type)) return false;
      const label = (node.label ?? '').trim().toLowerCase();
      const id = (node.id ?? '').trim().toLowerCase();
      const typedLabel = formatTypedNodeLabel(node).trim().toLowerCase();
      return label === normalizedSearch || id === normalizedSearch || typedLabel === normalizedSearch;
    });

    if (exactMatch && selectedNodeId !== exactMatch.id) {
      setSelectedNodeType(null);
      setSelectedNodeId(exactMatch.id);
      return;
    }

    if (!exactMatch && searchHighlightedNodes.size === 1) {
      const [singleNodeId] = Array.from(searchHighlightedNodes);
      if (singleNodeId && selectedNodeId !== singleNodeId) {
        setSelectedNodeType(null);
        setSelectedNodeId(singleNodeId);
      }
    }
  }, [nodeSearchText, baseDisplayedGraph, searchHighlightedNodes, selectedNodeId]);

  useEffect(() => {
    if (!selectedNodeType || !effectiveGraph) return;
    const exists = effectiveGraph.nodes.some((node) => (node.type?.trim() || 'unknown') === selectedNodeType);
    if (!exists) setSelectedNodeType(null);
  }, [effectiveGraph, selectedNodeType]);

  useEffect(() => {
    if (!effectiveGraph) return;
    const validPathNodeIds = new Set(pathNodeOptions.map((node) => node.id));
    if (pathStartNodeId !== 'none' && !validPathNodeIds.has(pathStartNodeId)) {
      setPathStartNodeId('none');
    }
    if (pathEndNodeId !== 'none' && !validPathNodeIds.has(pathEndNodeId)) {
      setPathEndNodeId('none');
    }
  }, [effectiveGraph, pathNodeOptions, pathStartNodeId, pathEndNodeId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        resetToDefaultView();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resetToDefaultView]);

  const selectedNode = useMemo(
    () => effectiveGraph?.nodes.find((node) => node.id === selectedNodeId) ?? null,
    [effectiveGraph, selectedNodeId],
  );

  const pathStartNode = useMemo(
    () => graph?.nodes.find((node) => node.id === pathStartNodeId) ?? null,
    [graph, pathStartNodeId],
  );

  const pathEndNode = useMemo(
    () => graph?.nodes.find((node) => node.id === pathEndNodeId) ?? null,
    [graph, pathEndNodeId],
  );

  const showBusinessCapabilityPathDetails =
    isImpactEligibleType(pathStartNode?.type) &&
    isImpactEligibleType(pathEndNode?.type) &&
    pathStartNode?.type === pathEndNode?.type &&
    pathStartNodeId !== 'none' &&
    pathEndNodeId !== 'none';

  const pathImpactTags = useMemo(() => {
    if (!effectiveGraph || pathStartNodeId === 'none' || pathEndNodeId === 'none') return [] as string[];
    return Array.from(
      new Set(
        effectiveGraph.edges
          .filter(
            (edge) =>
              ((edge.source === pathStartNodeId && edge.target === pathEndNodeId) ||
                (edge.source === pathEndNodeId && edge.target === pathStartNodeId)) &&
              /^IMPACT_L\d+$/i.test(edge.relationship),
          )
          .map((edge) => edge.relationship.toUpperCase())
          .filter((relationship) => /^IMPACT_L\d+$/.test(relationship)),
      ),
    ).sort((left, right) => {
      const leftLevel = Number(left.replace('IMPACT_L', ''));
      const rightLevel = Number(right.replace('IMPACT_L', ''));
      return leftLevel - rightLevel;
    });
  }, [effectiveGraph, pathEndNodeId, pathStartNodeId]);

  const selectedNodeRelations = useMemo(() => {
    if (!selectedNodeId || !effectiveGraph) return [];
    const nodeById = new Map(effectiveGraph.nodes.map((node) => [node.id, node]));

    const rows = effectiveGraph.edges
      .filter((edge) => edge.source === selectedNodeId || edge.target === selectedNodeId)
      .map((edge, index) => {
        const isOutgoing = edge.source === selectedNodeId;
        const otherNodeId = isOutgoing ? edge.target : edge.source;
        const otherNode = nodeById.get(otherNodeId);
        const impact = impactLevelFromEdge(edge);
        const normalizedScore = typeof edge.score === 'number'
          ? Math.max(0.15, Math.min(1, edge.score))
          : impact === 'high'
          ? 0.82
          : impact === 'medium'
          ? 0.58
          : 0.34;

        return {
          id: `${otherNodeId}-${edge.relationship}-${index}`,
          direction: isOutgoing ? 'out' : 'in',
          relation: edge.relationship.replace(/_/g, ' '),
          otherNodeLabel: otherNode?.label ?? otherNodeId,
          otherNodeType: otherNode?.type ?? 'unknown',
          impact,
          score: normalizedScore,
        };
      });

    const impactRank: Record<'high' | 'medium' | 'low', number> = {
      high: 0,
      medium: 1,
      low: 2,
    };

    const dedupedRows = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const relationToken = row.relation.replace(/\s+/g, '_').toUpperCase();
      if (!/^IMPACT_L\d+$/.test(relationToken)) {
        dedupedRows.set(row.id, row);
        continue;
      }

      const dedupeKey = `${row.otherNodeLabel}||${relationToken}`;
      const existing = dedupedRows.get(dedupeKey);
      if (!existing) {
        dedupedRows.set(dedupeKey, row);
        continue;
      }

      const shouldReplace =
        (existing.direction !== 'out' && row.direction === 'out') ||
        (existing.direction === row.direction && row.score > existing.score);
      if (shouldReplace) {
        dedupedRows.set(dedupeKey, row);
      }
    }

    return Array.from(dedupedRows.values()).sort((left, right) => {
      const impactDiff = impactRank[left.impact] - impactRank[right.impact];
      if (impactDiff !== 0) return impactDiff;
      if (right.score !== left.score) return right.score - left.score;
      return left.otherNodeLabel.localeCompare(right.otherNodeLabel);
    });
  }, [effectiveGraph, selectedNodeId]);

  const relationRows = useMemo(() => {
    if (!effectiveGraph) return [];
    const nodeMap = new Map(effectiveGraph.nodes.map((node) => [node.id, node]));
    const rows = effectiveGraph.edges.map((edge, index) => {
      const source = nodeMap.get(edge.source);
      const target = nodeMap.get(edge.target);
      return {
        id: `${edge.source}-${edge.target}-${edge.relationship}-${index}`,
        source: source?.label ?? edge.source,
        sourceType: source?.type ?? 'unknown',
        relationship: /^IMPACT_L\d+$/i.test(edge.relationship)
          ? edge.relationship.toUpperCase()
          : edge.relationship.replace(/_/g, ' '),
        target: target?.label ?? edge.target,
        targetType: target?.type ?? 'unknown',
        impact: impactLevelFromEdge(edge),
      };
    });
    const uniqueRows = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${row.source}||${row.relationship}||${row.target}`;
      if (!uniqueRows.has(key)) uniqueRows.set(key, row);
    }
    const orderedRows = Array.from(uniqueRows.values());
    const priority = (row: (typeof orderedRows)[number]) => {
      if (row.sourceType === 'business_rule' && row.targetType === 'entity') return 1;
      if (row.sourceType === 'business_rule' && row.targetType === 'role') return 2;
      return 9;
    };
    orderedRows.sort((a, b) => {
      const pr = priority(a) - priority(b);
      if (pr !== 0) return pr;
      const rel = a.relationship.localeCompare(b.relationship);
      if (rel !== 0) return rel;
      const src = a.source.localeCompare(b.source);
      if (src !== 0) return src;
      return a.target.localeCompare(b.target);
    });
    return orderedRows;
  }, [effectiveGraph]);

  const handleNodeClick = useCallback(
    (nodeId: string) => {
      setSelectedNodeType(null);
      setSelectedNodeId((current) => (current === nodeId ? null : nodeId));
    },
    [],
  );

  const visibleNodeTypeCounts = useMemo(() => {
    const typeCounts = new Map<string, number>();
    for (const node of effectiveGraph?.nodes ?? []) {
      const normalizedType = node.type?.trim() || 'unknown';
      typeCounts.set(normalizedType, (typeCounts.get(normalizedType) ?? 0) + 1);
    }

    // Order matches graph lane rendering: module, component, capability, process, business_rule, ...
    const displayOrder = [
      'module',
      'component',
      'business_capability',
      'business_process',
      'business_rule',
      'role',
      'entity',
      'api',
      'requirement',
      'user_story',
      'acceptance_criteria',
      'test_case',
      'bug',
      'configuration',
    ];

    return Array.from(typeCounts.entries())
      .filter(([type]) => !['state', 'system_operation', 'business_process'].includes(type))
      .map(([type, count]) => ({ type, count }))
      .sort((left, right) => {
        const leftIdx = displayOrder.indexOf(left.type);
        const rightIdx = displayOrder.indexOf(right.type);
        const leftOrder = leftIdx >= 0 ? leftIdx : 999;
        const rightOrder = rightIdx >= 0 ? rightIdx : 999;
        return leftOrder - rightOrder;
      });
  }, [effectiveGraph]);

  const filterNodeTypeCounts = useMemo(() => {
    const typeCounts = new Map<string, number>();
    for (const node of baseDisplayedGraph?.nodes ?? []) {
      const normalizedType = node.type?.trim() || 'unknown';
      if (!isSearchFilterEligibleType(normalizedType)) continue;
      typeCounts.set(normalizedType, (typeCounts.get(normalizedType) ?? 0) + 1);
    }

    const displayOrder = [
      'business_capability',
      'business_rule',
      'user_story',
      'test_case',
      'bug',
    ];

    return Array.from(typeCounts.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((left, right) => displayOrder.indexOf(left.type) - displayOrder.indexOf(right.type));
  }, [baseDisplayedGraph]);

  const graphValidation = useMemo<ValidationInfo>(() => {
    if (!effectiveGraph) {
      return {
        nodeCount: 0,
        edgeCount: 0,
        isolatedNodeCount: 0,
        highImpactEdgeCount: 0,
        mediumImpactEdgeCount: 0,
        lowImpactEdgeCount: 0,
      };
    }

    const degreeByNodeId = new Map<string, number>();
    for (const node of effectiveGraph.nodes) {
      degreeByNodeId.set(node.id, 0);
    }

    let highImpactEdgeCount = 0;
    let mediumImpactEdgeCount = 0;
    let lowImpactEdgeCount = 0;

    for (const edge of effectiveGraph.edges) {
      degreeByNodeId.set(edge.source, (degreeByNodeId.get(edge.source) ?? 0) + 1);
      degreeByNodeId.set(edge.target, (degreeByNodeId.get(edge.target) ?? 0) + 1);

      const impact = impactLevelFromEdge(edge);
      if (impact === 'high') highImpactEdgeCount += 1;
      else if (impact === 'medium') mediumImpactEdgeCount += 1;
      else lowImpactEdgeCount += 1;
    }

    const degrees = Array.from(degreeByNodeId.values());
    const isolatedNodeCount = degrees.filter((degree) => degree === 0).length;
    const nodeCount = effectiveGraph.nodes.length;
    const edgeCount = effectiveGraph.edges.length;

    return {
      nodeCount,
      edgeCount,
      isolatedNodeCount,
      highImpactEdgeCount,
      mediumImpactEdgeCount,
      lowImpactEdgeCount,
    };
  }, [effectiveGraph]);

  const exportGraphAsJson = useCallback(() => {
    if (!displayedGraph) return;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const payload = {
      exportedAt: new Date().toISOString(),
      projectId,
      filters: {
        module: selectedModuleId,
        component: selectedComponentId,
      },
      graph: displayedGraph,
    };
    triggerDownload(
      `knowledge-graph-${projectId}-${timestamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
  }, [displayedGraph, projectId, selectedComponentId, selectedModuleId]);

  const exportMappingAsCsv = useCallback(() => {
    if (!relationRows.length) return;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const header = ['source', 'sourceType', 'relationship', 'target', 'targetType', 'impact'];
    const body = relationRows.map((row) => [
      row.source,
      row.sourceType,
      row.relationship,
      row.target,
      row.targetType,
      row.impact,
    ]);
    const csv = [header, ...body]
      .map((line) => line.map((cell) => toCsvCell(cell)).join(','))
      .join('\n');
    triggerDownload(
      `knowledge-mapping-${projectId}-${timestamp}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
  }, [projectId, relationRows]);

  const focusedTypeLabel = selectedNodeType ? formatNodeTypeLabel(selectedNodeType) : null;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-[620px]" />
      </div>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Knowledge Graph</CardTitle>
          <CardDescription>{error}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={refreshGraph}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className={cn(
      isExpandedView ? 'fixed inset-4 z-50 shadow-2xl rounded-xl overflow-hidden' : 'relative',
    )}>
    <Card className={cn(isExpandedView && 'h-full flex flex-col overflow-hidden')}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Share2 className="h-5 w-5" />
              Knowledge Graph
            </CardTitle>
            <CardDescription>
              Visual enterprise relationship map across capabilities, rules, stories, tests, and defects.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title={expandedSpacing ? 'Normal Spacing' : 'Expand Spacing'}
              onClick={() => setExpandedSpacing((current) => !current)}
            >
              <Expand className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title={isExpandedView ? 'Exit fullscreen' : 'Fullscreen'}
              onClick={() => setIsExpandedView((current) => !current)}
            >
              {isExpandedView ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setViewMode((current) => (current === 'graph' ? 'list' : 'graph'))}
              title={viewMode === 'graph' ? 'Show mapping list' : 'Show graph'}
            >
              <Columns2 className="h-4 w-4 mr-1" />
              {viewMode === 'graph' ? 'Mapping' : 'Graph'}
            </Button>
            <Button variant="outline" size="icon" onClick={refreshGraph}>
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={forceFreshGraph}>
              Force Fresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportGraphAsJson}
              disabled={!displayedGraph || displayedGraph.nodes.length === 0}
            >
              <Download className="h-4 w-4 mr-1" />
              JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportMappingAsCsv}
              disabled={!relationRows.length}
            >
              <Download className="h-4 w-4 mr-1" />
              CSV
            </Button>
          </div>
        </div>
        {moduleNodes.length > 0 || componentNodes.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pt-2">
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Module</p>
            <Select value={selectedModuleId} onValueChange={setSelectedModuleId}>
              <SelectTrigger>
                <SelectValue placeholder="All modules" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All modules</SelectItem>
                {moduleNodes.map((moduleNode) => (
                  <SelectItem key={moduleNode.id} value={moduleNode.id}>
                    {moduleNode.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Component</p>
            <Select value={selectedComponentId} onValueChange={setSelectedComponentId}>
              <SelectTrigger>
                <SelectValue placeholder="All components" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All components</SelectItem>
                {componentNodes.map((componentNode) => (
                  <SelectItem key={componentNode.id} value={componentNode.id}>
                    {componentNode.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end min-w-0">
            <Button
              type="button"
              variant="outline"
              className="w-full max-w-full"
              onClick={resetToDefaultView}
            >
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset Focus
            </Button>
          </div>
        </div>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-2">
          {selectedNodeId && (
            <button
              type="button"
              onClick={() => setExpandSelectedPath((current) => !current)}
              title={expandSelectedPath ? 'Collapse selected-node path' : 'Expand selected-node path'}
            >
              <Badge variant={expandSelectedPath ? 'default' : 'outline'} className="cursor-pointer">
                Expanded Path: {expandSelectedPath ? 'On' : 'Off'}
              </Badge>
            </button>
          )}
          {selectedNode && (
            <Badge variant="outline">
              Selected: {selectedNode.label}
            </Badge>
          )}
          {focusedTypeLabel && (
            <Badge variant="outline">Focused Type: {focusedTypeLabel}</Badge>
          )}
          {pathStartNodeId !== 'none' && pathEndNodeId !== 'none' && (
            <Badge variant={activePathResult ? 'default' : 'destructive'}>
              {activePathResult ? `Path: ${activePathResult.hops} hop${activePathResult.hops === 1 ? '' : 's'}` : 'Path not found'}
            </Badge>
          )}
        </div>
        <div className="rounded-md border border-blue-200/50 bg-blue-50/40 px-3 py-2 mb-3">
          <p className="text-[11px] font-medium text-blue-900 mb-1">How to Read This Graph</p>
          <p className="text-[11px] text-blue-800 leading-relaxed">
             <strong>Layout:</strong> Node colors represent artifact types shown in the legend; edges represent extracted relationships.
             <strong className="ml-2">Interaction:</strong> Click a node to highlight first-hop relations and view a ranked relation table below.
             <strong className="ml-2">Focus:</strong> Click legend items to focus a node type, and use Impact Path controls to highlight the shortest path between business capabilities or business rules.
          </p>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 mb-3">
          <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
            <p className="text-xs font-medium mb-1.5">Search & Filter</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
              <div className="space-y-1 md:col-span-2">
                <p className="text-[11px] text-muted-foreground">Search — Business Capabilities, Business Rules, User Stories, Test Case IDs, and Defect IDs</p>
                <input
                  type="text"
                  value={nodeSearchText}
                  onChange={(event) => setNodeSearchText(event.target.value)}
                  placeholder="Search business capability, rule, user story, test case ID, or defect ID"
                  list="knowledge-graph-node-search-suggestions"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <datalist id="knowledge-graph-node-search-suggestions">
                  {nodeSearchSuggestions.map((suggestion) => (
                    <option key={`node-search-suggestion-${suggestion}`} value={suggestion} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground">Filter - shows selected node relations only for this type</p>
                <Select value={graphFilterNodeType} onValueChange={setGraphFilterNodeType}>
                  <SelectTrigger>
                    <SelectValue placeholder="All types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All node types</SelectItem>
                    {filterNodeTypeCounts.map((entry) => (
                      <SelectItem key={`filter-type-${entry.type}`} value={entry.type}>
                        {formatNodeTypeLabel(entry.type)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
            <p className="text-xs font-medium mb-1.5">Impact Path (Business Capabilities / Business Rules)</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 items-end">
              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground">Start Business Capability / Rule</p>
                <Select value={pathStartNodeId} onValueChange={setPathStartNodeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select start business capability or rule" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {pathNodeOptions.map((node) => (
                      <SelectItem key={`path-start-${node.id}`} value={node.id}>
                        {node.typedLabel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground">End Business Capability / Rule</p>
                <Select value={pathEndNodeId} onValueChange={setPathEndNodeId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select end business capability or rule" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {pathNodeOptions.map((node) => (
                      <SelectItem key={`path-end-${node.id}`} value={node.id}>
                        {node.typedLabel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {pathStartNodeId !== 'none' && pathEndNodeId !== 'none' && (
              <p className="text-[11px] mt-2 text-muted-foreground">
                {activePathResult
                  ? isUsingImpactHopFallback
                    ? `Implicit impact path highlighted via IMPACT_L edges across ${activePathResult.hops} hop${activePathResult.hops === 1 ? '' : 's'} (ENABLES/DEPENDS_ON not found).`
                    : `Impact path highlighted across ${activePathResult.hops} hop${activePathResult.hops === 1 ? '' : 's'}.`
                  : 'No ENABLES/DEPENDS_ON path found within the selected business capability/business rule type.'}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2 mb-3">
          <p className="text-xs font-medium mb-1.5">Graph Validation</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="justify-center whitespace-nowrap">Nodes: {graphValidation.nodeCount}</Badge>
            <Badge variant="secondary" className="justify-center whitespace-nowrap">Edges: {graphValidation.edgeCount}</Badge>
            <Badge variant="default" className="justify-center whitespace-nowrap">High Impact: {graphValidation.highImpactEdgeCount}</Badge>
            <Badge variant="secondary" className="justify-center whitespace-nowrap">Medium Impact: {graphValidation.mediumImpactEdgeCount}</Badge>
            <Badge variant="outline" className="justify-center whitespace-nowrap">Low Impact: {graphValidation.lowImpactEdgeCount}</Badge>
          </div>
        </div>
        {viewMode === 'list' && (
          <>
            <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
              <p className="text-xs font-medium mb-1.5">Relation Legend</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">
                {RELATION_LEGEND.filter((item) => !['HAS_PROCESS', 'ENFORCED_VIA', 'TRIGGERS', 'TESTS_OPERATION', 'EXPOSED_AS', 'BROKE'].includes(item.key)).map((item) => (
                  <div key={item.key} className="text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground/90">{item.key}</span>
                    <span> — {item.description}</span>
                  </div>
                ))}
                <div className="text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground/90">score</span>
                  <span> — thicker edge = stronger relation confidence</span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground/90">low score</span>
                  <span> — dashed edge (weaker/inferred relation)</span>
                </div>
              </div>
            </div>
          </>
        )}
      </CardHeader>
      <CardContent className={cn(isExpandedView && 'flex-1 overflow-auto')}>
        {!effectiveGraph || effectiveGraph.nodes.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <Share2 className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No relation graph data available</p>
            <p className="text-sm">Upload/ingest documents that explicitly mention ontology nodes and relations.</p>
          </div>
        ) : (
          <div>
            {viewMode === 'graph' ? (
                <>
                  <div
                    className={cn(
                      'relative rounded-lg border border-border/50 overflow-hidden bg-background/40',
                      isExpandedView ? 'h-[calc(100vh-14rem)]' : 'h-[620px]',
                    )}
                  >
                    {/* Node Legend — top-left overlay */}
                    {visibleNodeTypeCounts.length > 0 && (
                      <div className="absolute top-2 left-2 z-10 bg-background/90 backdrop-blur-sm border border-border/60 rounded-md px-2 py-1.5 max-h-[55%] overflow-auto shadow-sm">
                        <p className="text-[10px] font-semibold text-foreground/60 mb-1.5 uppercase tracking-wide">Node Types</p>
                        <div className="flex flex-col gap-0.5">
                          {visibleNodeTypeCounts.map((entry) => {
                            const isActive = selectedNodeType === entry.type;
                            return (
                              <button
                                key={`overlay-legend-${entry.type}`}
                                type="button"
                                onClick={() => {
                                  setSelectedNodeId(null);
                                  setSelectedNodeType((current) => (current === entry.type ? null : entry.type));
                                }}
                                className={cn(
                                  'text-[10px] rounded px-1.5 py-0.5 text-left flex items-center gap-1.5 transition-colors w-full',
                                  isActive
                                    ? 'bg-primary/15 text-foreground'
                                    : 'text-muted-foreground hover:bg-muted/40',
                                )}
                                title={`${isActive ? 'Clear focus' : 'Focus'} ${formatNodeTypeLabel(entry.type)}`}
                              >
                                <span
                                  className="inline-block h-2 w-2 rounded-sm flex-shrink-0"
                                  style={{ backgroundColor: colorForNode(entry.type) }}
                                  aria-hidden="true"
                                />
                                <span className="font-medium text-foreground/90 truncate">{formatNodeTypeLabel(entry.type)}</span>
                                <span className="text-muted-foreground ml-auto pl-2 flex-shrink-0">({entry.count})</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {/* Edge Visual Indicators — top-right overlay */}
                    <div className="absolute top-2 right-2 z-10 bg-background/90 backdrop-blur-sm border border-border/60 rounded-md px-2 py-1.5 shadow-sm">
                      <p className="text-[10px] font-semibold text-foreground/60 mb-1.5 uppercase tracking-wide">Edges</p>
                      <div className="flex flex-col gap-1.5">
                        <div className="text-[10px] text-muted-foreground flex items-center gap-2">
                          <span className="inline-block w-6 border-t-[3px] border-foreground/80 flex-shrink-0" aria-hidden="true" />
                          <span>High confidence</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground flex items-center gap-2">
                          <span className="inline-block w-6 border-t-2 border-foreground/70 flex-shrink-0" aria-hidden="true" />
                          <span>Medium confidence</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground flex items-center gap-2">
                          <span className="inline-block w-6 border-t-2 border-dashed border-foreground/70 flex-shrink-0" aria-hidden="true" />
                          <span>Low / inferred</span>
                        </div>
                      </div>
                    </div>
                    <CytoscapeGraphCanvas
                      graph={effectiveGraph}
                      selectedNodeId={selectedNodeId}
                      highlightedNodes={combinedHighlightedNodes}
                      highlightedEdges={combinedHighlightedEdges}
                      expandedSpacing={expandedSpacing}
                      useCircularNodes={useCircularNodes}
                      onSelectNode={handleNodeClick}
                      className="h-full w-full"
                    />
                  </div>
                  {(selectedNode || showBusinessCapabilityPathDetails) && (
                    <div className="mt-3 space-y-3">
                      {selectedNode && (
                        <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <p className="text-xs font-medium">Selected Node Relations</p>
                            <Badge variant="outline" className="text-[11px]">
                              {selectedNodeRelations.length} relation{selectedNodeRelations.length === 1 ? '' : 's'}
                            </Badge>
                          </div>
                          <div className="max-h-44 overflow-auto rounded border border-border/50 bg-background/60">
                            <div className="grid grid-cols-12 bg-muted/40 px-2 py-1 text-[11px] font-medium">
                              <div className="col-span-1">Dir</div>
                              <div className="col-span-3">Relation</div>
                              <div className="col-span-5">Connected Node</div>
                              <div className="col-span-1 text-right">Score</div>
                              <div className="col-span-2 text-right">Strength</div>
                            </div>
                            <div className="divide-y">
                              {selectedNodeRelations.map((row) => (
                                <div key={row.id} className="grid grid-cols-12 px-2 py-1.5 text-[11px] items-center">
                                  <div className="col-span-1 uppercase text-muted-foreground">{row.direction}</div>
                                  <div className="col-span-3 truncate" title={row.relation}>{row.relation}</div>
                                  <div className="col-span-5 truncate" title={`${row.otherNodeLabel} [${row.otherNodeType}]`}>
                                    {row.otherNodeLabel} <span className="text-muted-foreground">[{row.otherNodeType.replace(/_/g, ' ')}]</span>
                                  </div>
                                  <div className="col-span-1 text-right text-muted-foreground">{row.score.toFixed(2)}</div>
                                  <div className="col-span-2 text-right">
                                    <Badge
                                      variant={row.impact === 'high' ? 'default' : row.impact === 'medium' ? 'secondary' : 'outline'}
                                      className="text-[10px]"
                                    >
                                      {row.impact}
                                    </Badge>
                                  </div>
                                </div>
                              ))}
                              {selectedNodeRelations.length === 0 && (
                                <div className="px-2 py-2 text-[11px] text-muted-foreground">No connected relations in current filter.</div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {showBusinessCapabilityPathDetails && (
                        <div className="rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                            <p className="text-xs font-medium">Impact Justification Path</p>
                            <div className="flex items-center gap-2 flex-wrap">
                              {activePathResult && (
                                <Badge variant="outline" className="text-[11px]">
                                  {activePathResult.hops} hop{activePathResult.hops === 1 ? '' : 's'}
                                </Badge>
                              )}
                              {pathImpactTags.map((tag) => (
                                <Badge key={`path-impact-${tag}`} variant="secondary" className="text-[11px]">
                                  {tag}
                                </Badge>
                              ))}
                            </div>
                          </div>
                          {activePathResult ? (
                            <div className="space-y-2">
                              <div className="rounded border border-border/50 bg-background/60 px-3 py-2 text-[11px] leading-relaxed break-words">
                                <span className="font-medium">{pathStartNode?.label}</span>
                                {activePathResult.segments.map((segment, index) => (
                                  <span key={`bc-path-inline-${segment.fromNodeId}-${segment.toNodeId}-${index}`}>
                                    <span className="mx-1.5 text-muted-foreground">→</span>
                                    <Badge variant="outline" className="mx-1 h-5 align-middle text-[10px]">
                                      {segment.relationship.replace(/_/g, ' ')}
                                    </Badge>
                                    <span className="mx-1.5 text-muted-foreground">→</span>
                                    <span className="font-medium">{segment.toLabel}</span>
                                  </span>
                                ))}
                              </div>
                              <div className="max-h-40 overflow-auto rounded border border-border/50 bg-background/60">
                                <div className="grid grid-cols-12 bg-muted/40 px-2 py-1 text-[11px] font-medium">
                                  <div className="col-span-1 text-center">#</div>
                                  <div className="col-span-4">From</div>
                                  <div className="col-span-3">Relation</div>
                                  <div className="col-span-4">To</div>
                                </div>
                                <div className="divide-y">
                                  {activePathResult.segments.map((segment, index) => (
                                    <div key={`bc-path-segment-${segment.fromNodeId}-${segment.toNodeId}-${index}`} className="grid grid-cols-12 px-2 py-1.5 text-[11px] items-center">
                                      <div className="col-span-1 text-center text-muted-foreground">{index + 1}</div>
                                      <div className="col-span-4 truncate" title={segment.fromLabel}>{segment.fromLabel}</div>
                                      <div className="col-span-3 truncate" title={segment.relationship}>
                                        <Badge variant="outline" className="text-[10px]">
                                          {segment.relationship.replace(/_/g, ' ')}
                                        </Badge>
                                      </div>
                                      <div className="col-span-4 truncate" title={segment.toLabel}>{segment.toLabel}</div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-muted-foreground">
                              No underlying hop-by-hop justification path was found for the selected nodes in the current graph/filter.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-border/60 overflow-hidden">
                  <div className="grid grid-cols-12 bg-muted/40 px-3 py-2 text-xs font-medium">
                    <div className="col-span-4">Source</div>
                    <div className="col-span-3">Relation</div>
                    <div className="col-span-4">Target</div>
                    <div className="col-span-1 text-right">Impact</div>
                  </div>
                  <div className="max-h-[560px] overflow-auto divide-y">
                    {relationRows.map((row) => (
                      <div key={row.id} className="grid grid-cols-12 px-3 py-2 text-xs items-center">
                        <div className="col-span-4 truncate" title={`${row.source} [${row.sourceType}]`}>
                          {row.source} <span className="text-muted-foreground">[{row.sourceType.replace(/_/g, ' ')}]</span>
                        </div>
                        <div className="col-span-3">
                          <Badge variant="outline" className="text-[10px]">{row.relationship}</Badge>
                        </div>
                        <div className="col-span-4 truncate" title={`${row.target} [${row.targetType}]`}>
                          {row.target} <span className="text-muted-foreground">[{row.targetType.replace(/_/g, ' ')}]</span>
                        </div>
                        <div className="col-span-1 text-right">
                          <Badge
                            variant={row.impact === 'high' ? 'default' : row.impact === 'medium' ? 'secondary' : 'outline'}
                            className="text-[10px]"
                          >
                            {row.impact.charAt(0).toUpperCase() + row.impact.slice(1)}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}
      </CardContent>
    </Card>
    </div>
  );
}
