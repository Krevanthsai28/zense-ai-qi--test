import { NextRequest, NextResponse } from 'next/server';

interface ProjectTraceabilityData {
  projectId: string;
  projectName?: string;
  nodes: unknown[];
  edges: unknown[];
  pipelineRuns?: unknown[];
  lastUpdated: string;
}

// In-memory storage (in production this would be a database)
const traceabilityStore = new Map<string, ProjectTraceabilityData>();

/**
 * GET /api/traceability/[projectId]
 * Retrieve traceability data for a project
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;
    const data = traceabilityStore.get(projectId);

    if (!data) {
      return NextResponse.json(
        { 
          projectId, 
          nodes: [], 
          edges: [], 
          pipelineRuns: [],
          lastUpdated: new Date().toISOString() 
        },
        { status: 200 }
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching traceability data:', error);
    return NextResponse.json(
      { error: 'Failed to fetch traceability data' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/traceability/[projectId]
 * Update/merge traceability data for a project
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;
    const body = await request.json();
    const { nodes = [], edges = [], pipelineRuns = [], merge = false } = body;

    if (merge && traceabilityStore.has(projectId)) {
      const existing = traceabilityStore.get(projectId)!;
      const existingNodeIds = new Set((existing.nodes as {id: string}[]).map(n => n.id));
      const existingEdgeIds = new Set((existing.edges as {id: string}[]).map(e => e.id));

      const mergedNodes = [
        ...existing.nodes as unknown[],
        ...(nodes as {id: string}[]).filter(n => !existingNodeIds.has(n.id)),
      ];

      const mergedEdges = [
        ...existing.edges as unknown[],
        ...(edges as {id: string}[]).filter(e => !existingEdgeIds.has(e.id)),
      ];

      traceabilityStore.set(projectId, {
        projectId,
        nodes: mergedNodes,
        edges: mergedEdges,
        pipelineRuns: [...(existing.pipelineRuns || []), ...pipelineRuns],
        lastUpdated: new Date().toISOString(),
      });
    } else {
      traceabilityStore.set(projectId, {
        projectId,
        nodes,
        edges,
        pipelineRuns,
        lastUpdated: new Date().toISOString(),
      });
    }

    const updated = traceabilityStore.get(projectId)!;
    return NextResponse.json({
      success: true,
      data: updated,
    });
  } catch (error) {
    console.error('Error updating traceability data:', error);
    return NextResponse.json(
      { error: 'Failed to update traceability data' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/traceability/[projectId]
 * Clear traceability data for a project
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;
    traceabilityStore.delete(projectId);

    return NextResponse.json({
      success: true,
      message: `Traceability data cleared for project ${projectId}`,
    });
  } catch (error) {
    console.error('Error deleting traceability data:', error);
    return NextResponse.json(
      { error: 'Failed to delete traceability data' },
      { status: 500 }
    );
  }
}
