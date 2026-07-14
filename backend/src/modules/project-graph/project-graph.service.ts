import neo4j from "neo4j-driver";
import { NotFoundError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import { getNeo4jDatabase, getNeo4jDriver, isNeo4jConfigured } from "../../integrations/graph/neo4j.client.js";
import { projectRepository } from "../project/project.repository.js";
import type {
  ProjectGraphSnapshotPayload,
  ProjectGraphSnapshotResult,
  ProjectKnowledgeGraph,
} from "./project-graph.types.js";

const neo4jWarnThrottleMs = 60_000;
let lastNeo4jUnavailableWarnAt = 0;
const graphWriteNodeBatchSize = 250;
const graphWriteEdgeBatchSize = 500;

function chunkArray<T>(values: T[], size: number): T[][] {
  if (size <= 0 || values.length === 0) return values.length > 0 ? [values] : [];
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    out.push(values.slice(index, index + size));
  }
  return out;
}

function normalizeNeo4jRelationType(value: string): string {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized.length > 0 ? normalized : "RELATED_TO";
}

function stringifyJson(value: unknown): string | null {
  if (value === undefined) return null;
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return null;
  }
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function isNeo4jUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;

  const maybeErr = err as { code?: unknown; message?: unknown };
  const code = typeof maybeErr.code === "string" ? maybeErr.code : "";
  const message = typeof maybeErr.message === "string" ? maybeErr.message.toLowerCase() : "";

  if (code.startsWith("ServiceUnavailable") || code.startsWith("SessionExpired")) {
    return true;
  }

  return (
    message.includes("failed to connect") ||
    message.includes("connection refused") ||
    message.includes("encryption") ||
    message.includes("service unavailable") ||
    message.includes("session expired")
  );
}

function warnNeo4jUnavailable(operation: "read" | "write", projectId: string, tenantId: string, err: unknown) {
  const now = Date.now();
  if (now - lastNeo4jUnavailableWarnAt < neo4jWarnThrottleMs) return;
  lastNeo4jUnavailableWarnAt = now;

  logger.warn(`[project-graph] Neo4j unavailable during ${operation}; continuing without persisted graph`, {
    projectId,
    tenantId,
    error: err instanceof Error ? err.message : String(err),
  });
}

async function assertProject(projectId: string, tenantId: string) {
  const project = await projectRepository.findByIdSummary(projectId, tenantId);
  if (!project) throw new NotFoundError("Project not found");
  return project;
}

export const projectGraphService = {
  async getLatest(projectId: string, tenantId: string): Promise<ProjectGraphSnapshotResult> {
    // No project existence check here — projectId may be a KB-only project
    // that isn't registered in the backend PostgreSQL projects table.
    // Return gracefully so the frontend can fall back to a local build.
    if (!isNeo4jConfigured()) {
      return { enabled: false, found: false, graph: null };
    }

    const driver = getNeo4jDriver();
    if (!driver) {
      return { enabled: false, found: false, graph: null };
    }

    const readDatabase = getNeo4jDatabase();
    const session = driver.session({
      ...(readDatabase ? { database: readDatabase } : {}),
      defaultAccessMode: neo4j.session.READ,
    });

    try {
      const result = await session.executeRead(async (tx) => {
        const snapshotRecord = await tx.run(
          `
          MATCH (snapshot:ProjectGraphSnapshot {projectId: $projectId, tenantId: $tenantId})
          RETURN snapshot
          LIMIT 1
          `,
          { projectId, tenantId },
        );

        if (snapshotRecord.records.length === 0) return null;
        const snapshot = snapshotRecord.records[0]?.get("snapshot")?.properties ?? {};

        const nodesResult = await tx.run(
          `
          MATCH (node:ProjectGraphNode {projectId: $projectId, tenantId: $tenantId, fingerprint: $fingerprint})
          RETURN node
          ORDER BY toLower(coalesce(node.label, node.id)) ASC, node.id ASC
          `,
          { projectId, tenantId, fingerprint: snapshot.fingerprint },
        );

        const edgesResult = await tx.run(
          `
          MATCH (source:ProjectGraphNode {projectId: $projectId, tenantId: $tenantId, fingerprint: $fingerprint})-[rel]->(target:ProjectGraphNode {projectId: $projectId, tenantId: $tenantId, fingerprint: $fingerprint})
          WHERE rel.projectId = $projectId AND rel.tenantId = $tenantId AND rel.fingerprint = $fingerprint
          RETURN source.id AS sourceId, target.id AS targetId, rel
          ORDER BY source.id ASC, target.id ASC, rel.relationship ASC
          `,
          { projectId, tenantId, fingerprint: snapshot.fingerprint },
        );

        const graph: ProjectKnowledgeGraph = {
          nodes: nodesResult.records.map((record) => {
            const node = record.get("node")?.properties ?? {};
            const mappedNode: ProjectKnowledgeGraph["nodes"][number] = {
              id: String(node.id),
              label: String(node.label ?? node.id),
              type: String(node.type ?? "unknown"),
            };
            if (typeof node.group === "string") mappedNode.group = node.group;
            if (typeof node.size === "number") mappedNode.size = node.size;
            if (typeof node.score === "number") mappedNode.score = node.score;
            if (typeof node.hops === "number") mappedNode.hops = node.hops;
            if (Array.isArray(node.evidence)) mappedNode.evidence = node.evidence.map(String);
            const parsedMetadata = parseJson<Record<string, unknown> | undefined>(node.metadataJson, undefined);
            if (parsedMetadata) mappedNode.metadata = parsedMetadata;
            return mappedNode;
          }),
          edges: edgesResult.records.map((record) => {
            const rel = record.get("rel")?.properties ?? {};
            const edge: ProjectKnowledgeGraph["edges"][number] = {
              source: String(record.get("sourceId")),
              target: String(record.get("targetId")),
              relationship: String(rel.relationship ?? "RELATED_TO"),
            };
            if (typeof rel.weight === "number") edge.weight = rel.weight;
            if (typeof rel.strength === "string") {
              const strength = rel.strength.toLowerCase();
              if (
                strength === "strong" ||
                strength === "weak" ||
                strength === "high" ||
                strength === "medium" ||
                strength === "low"
              ) {
                edge.strength = strength;
              }
            }
            if (typeof rel.score === "number") edge.score = rel.score;
            if (typeof rel.confidence === "number") edge.confidence = rel.confidence;
            if (typeof rel.hops === "number") edge.hops = rel.hops;
            if (typeof rel.isInferred === "boolean") edge.isInferred = rel.isInferred;
            if (Array.isArray(rel.evidence)) edge.evidence = rel.evidence.map(String);
            return edge;
          }),
        };

        const parsedDebugSummary = parseJson<Record<string, unknown> | undefined>(snapshot.debugSummaryJson, undefined);
        if (parsedDebugSummary) {
          graph.debugSummary = parsedDebugSummary;
        }

        return {
          fingerprint: typeof snapshot.fingerprint === "string" ? snapshot.fingerprint : undefined,
          updatedAt: typeof snapshot.updatedAt === "string" ? snapshot.updatedAt : undefined,
          source: typeof snapshot.source === "string" ? snapshot.source : undefined,
          schemaVersion: typeof snapshot.schemaVersion === "string" ? snapshot.schemaVersion : undefined,
          graph,
        };
      });

      if (!result) {
        return { enabled: true, found: false, graph: null };
      }

      return {
        enabled: true,
        found: true,
        fingerprint: result.fingerprint,
        updatedAt: result.updatedAt,
        source: result.source,
        schemaVersion: result.schemaVersion,
        graph: result.graph,
      };
    } catch (err) {
      if (isNeo4jUnavailableError(err)) {
        warnNeo4jUnavailable("read", projectId, tenantId, err);
        return { enabled: false, found: false, graph: null };
      }
      throw err;
    } finally {
      await session.close();
    }
  },

  async saveSnapshot(
    projectId: string,
    tenantId: string,
    payload: ProjectGraphSnapshotPayload,
  ): Promise<ProjectGraphSnapshotResult> {
    // tenantId is already validated from auth middleware; projectId may be a KB-only project.
    if (!isNeo4jConfigured()) {
      logger.warn("[project-graph] save skipped because Neo4j is not configured", { projectId, tenantId });
      return { enabled: false, found: false, graph: null };
    }

    const driver = getNeo4jDriver();
    if (!driver) {
      return { enabled: false, found: false, graph: null };
    }

    const fingerprint = payload.fingerprint?.trim() || `snapshot:${Date.now()}`;
    const source = payload.source?.trim() || "frontend-build";
    const schemaVersion = payload.schemaVersion?.trim() || "v1";
    const updatedAt = new Date().toISOString();

    const nodes = payload.graph.nodes.map((node) => ({
      gid: `${projectId}::${node.id}`,
      id: node.id,
      label: node.label,
      type: node.type,
      group: node.group ?? null,
      size: node.size ?? null,
      score: node.score ?? null,
      hops: node.hops ?? null,
      evidence: node.evidence ?? [],
      metadataJson: stringifyJson(node.metadata),
    }));

    const edgesByRelation = new Map<string, Array<{
      key: string;
      sourceGid: string;
      targetGid: string;
      relationship: string;
      weight: number | null;
      strength: string | null;
      score: number | null;
      confidence: number | null;
      hops: number | null;
      isInferred: boolean | null;
      evidence: string[];
    }>>();

    payload.graph.edges.forEach((edge, index) => {
      const relationType = normalizeNeo4jRelationType(edge.relationship);
      const list = edgesByRelation.get(relationType) ?? [];
      list.push({
        key: `${projectId}::${edge.source}::${edge.target}::${edge.relationship}::${index}`,
        sourceGid: `${projectId}::${edge.source}`,
        targetGid: `${projectId}::${edge.target}`,
        relationship: edge.relationship,
        weight: edge.weight ?? null,
        strength: edge.strength ?? null,
        score: edge.score ?? null,
        confidence: edge.confidence ?? null,
        hops: edge.hops ?? null,
        isInferred: edge.isInferred ?? null,
        evidence: edge.evidence ?? [],
      });
      edgesByRelation.set(relationType, list);
    });

    const writeDatabase = getNeo4jDatabase();
    const session = driver.session({
      ...(writeDatabase ? { database: writeDatabase } : {}),
      defaultAccessMode: neo4j.session.WRITE,
    });

    try {
      await session.executeWrite(async (tx) => {
        await tx.run(
          `
          MATCH (node:ProjectGraphNode {projectId: $projectId, tenantId: $tenantId})
          DETACH DELETE node
          `,
          { projectId, tenantId },
        );
      });

      for (const nodeBatch of chunkArray(nodes, graphWriteNodeBatchSize)) {
        await session.executeWrite(async (tx) => {
          await tx.run(
            `
            UNWIND $nodes AS node
            CREATE (n:ProjectGraphNode {
              gid: node.gid,
              projectId: $projectId,
              tenantId: $tenantId,
              fingerprint: $fingerprint,
              id: node.id,
              label: node.label,
              type: node.type,
              group: node.group,
              size: node.size,
              score: node.score,
              hops: node.hops,
              evidence: node.evidence,
              metadataJson: node.metadataJson,
              updatedAt: $updatedAt
            })
            `,
            { projectId, tenantId, fingerprint, updatedAt, nodes: nodeBatch },
          );
        });
      }

      for (const [relationType, edges] of edgesByRelation.entries()) {
        for (const edgeBatch of chunkArray(edges, graphWriteEdgeBatchSize)) {
          await session.executeWrite(async (tx) => {
            await tx.run(
              `
              UNWIND $edges AS edge
              MATCH (source:ProjectGraphNode {gid: edge.sourceGid, projectId: $projectId, tenantId: $tenantId, fingerprint: $fingerprint})
              MATCH (target:ProjectGraphNode {gid: edge.targetGid, projectId: $projectId, tenantId: $tenantId, fingerprint: $fingerprint})
              CREATE (source)-[rel:${relationType} {
                key: edge.key,
                projectId: $projectId,
                tenantId: $tenantId,
                fingerprint: $fingerprint,
                relationship: edge.relationship,
                weight: edge.weight,
                strength: edge.strength,
                score: edge.score,
                confidence: edge.confidence,
                hops: edge.hops,
                isInferred: edge.isInferred,
                evidence: edge.evidence,
                updatedAt: $updatedAt
              }]->(target)
              `,
              { projectId, tenantId, fingerprint, updatedAt, edges: edgeBatch },
            );
          });
        }
      }

      await session.executeWrite(async (tx) => {
        await tx.run(
          `
          MERGE (snapshot:ProjectGraphSnapshot {projectId: $projectId, tenantId: $tenantId})
          SET snapshot.fingerprint = $fingerprint,
              snapshot.source = $source,
              snapshot.schemaVersion = $schemaVersion,
              snapshot.updatedAt = $updatedAt,
              snapshot.nodeCount = $nodeCount,
              snapshot.edgeCount = $edgeCount,
              snapshot.debugSummaryJson = $debugSummaryJson
          `,
          {
            projectId,
            tenantId,
            fingerprint,
            source,
            schemaVersion,
            updatedAt,
            nodeCount: nodes.length,
            edgeCount: payload.graph.edges.length,
            debugSummaryJson: stringifyJson(payload.graph.debugSummary),
          },
        );
      });

      return {
        enabled: true,
        found: true,
        fingerprint,
        updatedAt,
        source,
        schemaVersion,
        graph: payload.graph,
      };
    } catch (err) {
      if (isNeo4jUnavailableError(err)) {
        warnNeo4jUnavailable("write", projectId, tenantId, err);
        return { enabled: false, found: false, graph: null };
      }
      throw err;
    } finally {
      await session.close();
    }
  },
};
