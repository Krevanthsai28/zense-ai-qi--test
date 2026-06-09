import { useState, useCallback, useMemo, useEffect } from "react";
import type { 
  ProjectTraceability, 
  TraceabilityNode, 
  TraceabilityEdge,
  TraceabilityFilters,
  PipelineRunSummary 
} from "../types";
import { getAllPipelineData, type PipelineData, type AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { getProject } from "@/modules/project/services/project.service";
import { attachOverlays, buildOverlayMaps } from "../utils/overlayExtractor";
import { detectConfiguredAgents, type ConfiguredAgents } from "./useConfiguredAgents";

/**
 * Get all pipeline data keys that belong to a project (projectId itself + all pipeline IDs)
 */
function getProjectDataKeys(projectId: string): string[] {
  const keys: string[] = [projectId]; // Always include projectId as a key
  
  // Get project to find all pipeline IDs
  const project = getProject(projectId);
  if (project?.pipelines) {
    project.pipelines.forEach(p => {
      keys.push(p.id);
    });
  }
  
  return keys;
}

/**
 * Merge multiple PipelineData objects into one
 */
function mergePipelineData(dataKeys: string[], allData: Record<string, PipelineData>): PipelineData | undefined {
  const merged: PipelineData = {
    projectId: dataKeys[0],
    currentPipelineRunId: null,
    nextPipelineRunNumber: 1,
    outputs: {},
    runHistory: {},
    pipelineRuns: [],
  };
  
  let hasData = false;
  
  for (const key of dataKeys) {
    const data = allData[key];
    if (!data) continue;
    
    hasData = true;
    
    // Merge outputs (latest wins)
    Object.entries(data.outputs).forEach(([agentId, output]) => {
      // If we don't have this agent's output yet, or this one is newer, use it
      const existing = merged.outputs[agentId];
      if (!existing || new Date(output.timestamp) > new Date(existing.timestamp)) {
        merged.outputs[agentId] = { ...output, runId: output.runId || key };
      }
    });
    
    // Merge pipeline runs
    data.pipelineRuns.forEach(run => {
      if (!merged.pipelineRuns.find(r => r.pipelineRunId === run.pipelineRunId)) {
        merged.pipelineRuns.push(run);
      }
    });
    
    // Use latest currentPipelineRunId
    if (data.currentPipelineRunId) {
      merged.currentPipelineRunId = data.currentPipelineRunId;
    }
  }
  
  // Sort pipeline runs by timestamp (newest first)
  merged.pipelineRuns.sort((a, b) => 
    new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
  
  return hasData ? merged : undefined;
}

/**
 * Transform stored pipeline data into traceability format
 */
function transformPipelineDataToTraceability(
  projectId: string,
  projectName: string,
  pipelineData: PipelineData | undefined
): ProjectTraceability {
  const nodes: TraceabilityNode[] = [];
  const edges: TraceabilityEdge[] = [];
  const pipelineRuns: PipelineRunSummary[] = [];

  if (!pipelineData) {
    return { projectId, projectName, nodes, edges, pipelineRuns, lastUpdated: new Date().toISOString() };
  }

  // Add project node as root
  const hasAnyData = Object.keys(pipelineData.outputs).length > 0;
  if (hasAnyData) {
    nodes.push({
      id: `project-${projectId}`,
      type: "requirement", // Using requirement type for project node
      label: projectName || `Project ${projectId}`,
      pipelineRunId: pipelineData.currentPipelineRunId || "PIP001",
      timestamp: new Date().toISOString(),
      metadata: {
        status: "completed",
        isProjectRoot: true,
      },
    });
  }

  // Process each pipeline run
  pipelineData.pipelineRuns.forEach(run => {
    pipelineRuns.push({
      runId: run.pipelineRunId,
      pipelineRunId: run.pipelineRunId,
      runCode: run.runCode,
      timestamp: run.startedAt,
      agentType: "deepspeci", // Default, could be determined from outputs
      status: run.status === "completed" ? "completed" : "in_progress",
      nodeCount: 0,
    });
  });

  // Track user story nodes for linking (storyId -> nodeId)
  const userStoryNodeMap: Record<string, string> = {};
  // Track acceptance criteria nodes for linking (acId -> nodeId)
  const acceptanceCriteriaNodeMap: Record<string, string> = {};
  // Track test case nodes for linking (tcId -> nodeId)
  const testCaseNodeMap: Record<string, string> = {};

  // Process agent outputs in canonical dependency order so upstream nodes
  // (user stories → acceptance criteria) always exist before downstream nodes
  // (test cases, test scripts) try to link to them. Without this guarantee,
  // test cases can fall through to the user-story fallback simply because
  // AC nodes haven't been built yet at TC processing time.
  const AGENT_ORDER: Record<string, number> = {
    deepspeci: 0,
    casegeni: 1,
    "auto-playpilot": 2,
  };
  const orderedOutputs = Object.entries(pipelineData.outputs).sort(
    ([a], [b]) => (AGENT_ORDER[a] ?? 99) - (AGENT_ORDER[b] ?? 99),
  );

  // Process agent outputs to extract nodes
  orderedOutputs.forEach(([agentId, output]) => {
    const data = output.data as Record<string, unknown>;
    const runId = output.runId || pipelineData.currentPipelineRunId || "PIP001";

    // Extract user stories from DeepSpeci
    if (agentId === "deepspeci" && data?.user_stories) {
      const stories = data.user_stories as Array<Record<string, unknown>>;
      stories.forEach((story, idx) => {
        const storyId = (story.story_id as string) || `US-${String(idx + 1).padStart(3, "0")}`;
        const nodeId = `${runId}-${storyId}`;
        
        // Track this user story for linking
        userStoryNodeMap[storyId] = nodeId;
        
        // Get acceptance criteria
        const acceptanceCriteria = (story.acceptance_criteria as Array<string | Record<string, unknown>>) || [];
        
        nodes.push({
          id: nodeId,
          type: "user_story",
          label: (story.story_title as string) || (story.title as string) || `User Story ${idx + 1}`,
          pipelineRunId: runId,
          timestamp: output.timestamp,
          metadata: {
            qualityScore: story.llm_score as number || story.pre_score as number,
            status: "completed",
            module: story.module as string,
            storyId,
            approvalState: story.approval_state as 'pending' | 'approved' | 'rejected' | undefined
              ?? (story.approved_by ? 'approved' : 'pending'),
            approvedBy: story.approved_by as string | undefined,
            approvedAt: story.approved_at as string | undefined,
            edited: story.edited as boolean | undefined,
            acceptanceCriteria: acceptanceCriteria.map(ac => 
              typeof ac === 'string' ? ac : (ac.description as string || ac.text as string || String(ac))
            ),
          },
        });
        
        // Add edge from project to user story
        if (hasAnyData) {
          edges.push({
            id: `edge-project-${storyId}`,
            source: `project-${projectId}`,
            target: nodeId,
            relationship: "generates",
          });
        }
        
        // Create acceptance criteria nodes and edges
        acceptanceCriteria.forEach((ac, acIdx) => {
          // Generate AC ID - check if AC is an object with id, or generate one
          let acId: string;
          let acText: string;
          
          if (typeof ac === 'string') {
            acId = `${storyId}-AC-${String(acIdx + 1).padStart(2, "0")}`;
            acText = ac;
          } else {
            acId = (ac.ac_id as string) || (ac.id as string) || `${storyId}-AC-${String(acIdx + 1).padStart(2, "0")}`;
            acText = (ac.description as string) || (ac.text as string) || (ac.criteria as string) || String(ac);
          }
          
          const acNodeId = `${runId}-${acId}`;
          
          // Track this AC for linking - add MANY format variations
          // Format 1: Standard format (US-001-AC-01)
          acceptanceCriteriaNodeMap[acId] = acNodeId;
          // Format 2: Without padding (US-001-AC1)
          acceptanceCriteriaNodeMap[`${storyId}-AC${acIdx + 1}`] = acNodeId;
          // Format 3: Simple AC number (AC-01)
          acceptanceCriteriaNodeMap[`AC-${String(acIdx + 1).padStart(2, "0")}`] = acNodeId;
          // Format 4: CaseGeni format (ST1-AC1) - map story number to ST format
          const storyNum = storyId.replace(/\D/g, ''); // Extract number from US-001 -> 1
          acceptanceCriteriaNodeMap[`ST${storyNum}-AC${acIdx + 1}`] = acNodeId;
          // Format 5: Just the AC number with padding (AC01)
          acceptanceCriteriaNodeMap[`AC${String(acIdx + 1).padStart(2, "0")}`] = acNodeId;
          // Format 6: Just the AC number without padding (AC1)
          acceptanceCriteriaNodeMap[`AC${acIdx + 1}`] = acNodeId;
          // Format 7: Story ID with underscore (US_001_AC_01)
          acceptanceCriteriaNodeMap[`${storyId.replace(/-/g, '_')}_AC_${String(acIdx + 1).padStart(2, "0")}`] = acNodeId;
          // Format 8: Index-based key for fallback matching
          acceptanceCriteriaNodeMap[`story-${idx}-ac-${acIdx}`] = acNodeId;
          
          nodes.push({
            id: acNodeId,
            type: "acceptance_criteria",
            label: acText.length > 60 ? acText.substring(0, 60) + "..." : acText,
            description: acText,
            pipelineRunId: runId,
            timestamp: output.timestamp,
            metadata: {
              status: "completed",
              module: story.module as string,
              storyId,
              acId,
            },
          });
          
          // Edge from user story to acceptance criteria
          edges.push({
            id: `edge-${storyId}-${acId}`,
            source: nodeId,
            target: acNodeId,
            relationship: "refines",
          });
        });
      });
    }

    // Extract test cases from CaseGeni
    if (agentId === "casegeni" && data?.test_cases) {
      const testCases = data.test_cases as Array<Record<string, unknown>>;
      testCases.forEach((tc, idx) => {
        const tcId = (tc.test_case_id as string) || `TC-${String(idx + 1).padStart(3, "0")}`;
        const storyId = tc.story_id as string;
        const acId = tc.ac_id as string; // Acceptance criteria ID from CaseGeni
        const acIndex = tc.ac_index as number; // AC index if provided
        const tcNodeId = `${runId}-${tcId}`;
        
        // Track this test case for linking
        testCaseNodeMap[tcId] = tcNodeId;
        
        nodes.push({
          id: tcNodeId,
          type: "test_case",
          label: (tc.title as string) || (tc.test_case_title as string) || `Test Case ${idx + 1}`,
          pipelineRunId: runId,
          timestamp: output.timestamp,
          metadata: {
            status: "completed",
            module: tc.module as string,
            submodule: tc.submodule as string,
            priority: tc.priority as string,
            layer: tc.test_case_layer as string,
            tags: tc.tags as string[],
            steps: tc.steps as string[],
            expectedResult: tc.expected_result as string,
            preconditions: tc.preconditions as string[],
            automationHint: tc.automation_hint as string,
            storyId,
            acId,
            testCaseId: tcId,
            approvalState: tc.approval_state as 'pending' | 'approved' | 'rejected' | undefined
              ?? (tc.approved_by ? 'approved' : 'pending'),
            approvedBy: tc.approved_by as string | undefined,
            approvedAt: tc.approved_at as string | undefined,
            edited: tc.edited as boolean | undefined,
            guidewireMetadata: tc.guidewire_metadata as {
              product?: string;
              functional_area?: string;
              level?: string;
              transaction_type?: string;
              state?: string;
              test_type?: string;
            } | undefined,
          },
        });

        // Try to link to acceptance criteria - this is the PRIMARY path
        let linkedToAC = false;
        
        // Method 1: Try explicit ac_id if provided (try many variations)
        if (acId) {
          // Extract AC number from acId (e.g., "ST1-AC1" -> 1, "AC02" -> 2)
          const acNumMatch = acId.match(/AC[-_]?(\d+)/i);
          const acNum = acNumMatch ? parseInt(acNumMatch[1], 10) : null;
          
          // Try various format combinations
          const acNodeId = acceptanceCriteriaNodeMap[acId] 
            || acceptanceCriteriaNodeMap[`${storyId}-${acId}`]
            || (storyId && acceptanceCriteriaNodeMap[`${storyId}-AC-${acId.replace(/\D/g, '').padStart(2, '0')}`])
            || (acNum && acceptanceCriteriaNodeMap[`AC${acNum}`])
            || (acNum && storyId && acceptanceCriteriaNodeMap[`${storyId}-AC${acNum}`])
            || (acNum && storyId && acceptanceCriteriaNodeMap[`${storyId}-AC-${String(acNum).padStart(2, '0')}`]);
          
          if (acNodeId) {
            edges.push({
              id: `edge-ac-${acId}-${tcId}`,
              source: acNodeId,
              target: tcNodeId,
              relationship: "covers",
            });
            linkedToAC = true;
          }
        }
        
        // Method 2: Try to find AC by story_id and ac_index
        if (!linkedToAC && storyId && acIndex !== undefined) {
          const acIdFromIndex = `${storyId}-AC-${String(acIndex + 1).padStart(2, '0')}`;
          const acNodeId = acceptanceCriteriaNodeMap[acIdFromIndex]
            || acceptanceCriteriaNodeMap[`${storyId}-AC${acIndex + 1}`];
          if (acNodeId) {
            edges.push({
              id: `edge-ac-idx-${storyId}-${acIndex}-${tcId}`,
              source: acNodeId,
              target: tcNodeId,
              relationship: "covers",
            });
            linkedToAC = true;
          }
        }
        
        // Method 3: If we have story_id, find ANY AC under that story using various patterns
        if (!linkedToAC && storyId) {
          // Extract story number for pattern matching
          const storyNum = storyId.replace(/\D/g, '');
          
          // Try different story ID patterns
          const storyPatterns = [
            new RegExp(`^${storyId}-AC`),           // US-001-AC...
            new RegExp(`^ST${storyNum}-AC`),        // ST1-AC... (CaseGeni format)
            new RegExp(`story-${storyNum}-ac-`),   // story-1-ac-0 (index format)
          ];
          
          for (const pattern of storyPatterns) {
            const matchingAcId = Object.keys(acceptanceCriteriaNodeMap).find(key => pattern.test(key));
            if (matchingAcId) {
              const acNodeId = acceptanceCriteriaNodeMap[matchingAcId];
              edges.push({
                id: `edge-ac-story-${storyId}-${tcId}`,
                source: acNodeId,
                target: tcNodeId,
                relationship: "covers",
              });
              linkedToAC = true;
              break;
            }
          }
        }
        
        // Method 4: If still not linked, prefer ACs under the SAME story before
        // distributing randomly. Random distribution across unrelated stories
        // produces misleading edges — a TC for "login" linked to an AC under
        // "checkout" is worse than no link at all.
        if (!linkedToAC) {
          // First try: ACs that share the same storyId prefix.
          if (storyId) {
            const storyNum = storyId.replace(/\D/g, "");
            const sameStoryAcKeys = Object.keys(acceptanceCriteriaNodeMap).filter((k) =>
              k.startsWith(`${storyId}-`) ||
              k.startsWith(`ST${storyNum}-AC`) ||
              k.startsWith(`story-${storyNum}-ac-`),
            );
            if (sameStoryAcKeys.length > 0) {
              const acNodeId = acceptanceCriteriaNodeMap[sameStoryAcKeys[idx % sameStoryAcKeys.length]];
              edges.push({
                id: `edge-ac-samestory-${tcId}`,
                source: acNodeId,
                target: tcNodeId,
                relationship: "covers",
              });
              linkedToAC = true;
            }
          }
        }

        // Method 5: Last AC-level resort — distribute across any AC. Only fires
        // when storyId is missing or no AC exists under that story.
        if (!linkedToAC) {
          const allAcNodeIds = Object.values(acceptanceCriteriaNodeMap);
          if (allAcNodeIds.length > 0) {
            // Distribute test cases across available ACs
            const acIdx = idx % allAcNodeIds.length;
            const acNodeId = allAcNodeIds[acIdx];
            edges.push({
              id: `edge-ac-distributed-${tcId}`,
              source: acNodeId,
              target: tcNodeId,
              relationship: "covers",
            });
            linkedToAC = true;
          }
        }
        
        // FALLBACK: Only link to user story if NO acceptance criteria exist at all.
        // This is a data-quality red flag — DeepSpeci should have produced ACs for
        // the story before CaseGeni created test cases against it.
        if (!linkedToAC) {
          if (Object.keys(acceptanceCriteriaNodeMap).length === 0 && typeof console !== "undefined") {
            console.warn(
              `[Traceability] TC ${tcId} linked to user story (no acceptance criteria exist). ` +
              `Run DeepSpeci to extract ACs for proper TC → AC → Story linkage.`,
            );
          }
          const userStoryNodeId = storyId ? userStoryNodeMap[storyId] : null;
          if (userStoryNodeId) {
            edges.push({
              id: `edge-story-${storyId}-${tcId}`,
              source: userStoryNodeId,
              target: tcNodeId,
              relationship: "maps_to",
            });
          } else {
            // Last resort: find any user story
            const allUserStoryNodeIds = Object.values(userStoryNodeMap);
            if (allUserStoryNodeIds.length > 0) {
              const usIdx = idx % allUserStoryNodeIds.length;
              edges.push({
                id: `edge-story-distributed-${tcId}`,
                source: allUserStoryNodeIds[usIdx],
                target: tcNodeId,
                relationship: "maps_to",
              });
            } else if (hasAnyData) {
              // Absolute last resort: link to project
              edges.push({
                id: `edge-project-${tcId}`,
                source: `project-${projectId}`,
                target: tcNodeId,
                relationship: "generates",
              });
            }
          }
        }
      });
    }

    // Extract test scripts from Auto-PlayPilot
    // Auto-PlayPilot output has: { projectPath, filesCreated: string[], config, validation }
    if (agentId === "auto-playpilot") {
      const filesCreated = data?.filesCreated as string[] || [];
      const framework = (data?.config as Record<string, unknown>)?.framework as string || "playwright";
      const language = (data?.config as Record<string, unknown>)?.language as string || "typescript";
      
      // Filter to only test spec files
      const testFiles = filesCreated.filter(f => 
        f.includes('/tests/') || 
        f.includes('.spec.') || 
        f.includes('.test.') ||
        f.match(/tests?\/.*\.(ts|js|py)$/)
      );
      
      // Get all test case IDs to link to
      const allTestCaseIds = Object.keys(testCaseNodeMap);
      
      testFiles.forEach((filePath, idx) => {
        const testId = `TS-${String(idx + 1).padStart(3, "0")}`;
        const scriptNodeId = `${runId}-${testId}`;
        
        // Extract filename for label
        const fileName = filePath.split('/').pop() || `Test Script ${idx + 1}`;
        
        nodes.push({
          id: scriptNodeId,
          type: "test_script",
          label: fileName,
          pipelineRunId: runId,
          timestamp: output.timestamp,
          metadata: {
            status: "completed",
            framework: framework.toLowerCase(),
            language: language.toLowerCase(),
          },
        });

        // Try to link to a test case
        // If we have the same number of test cases and scripts, assume 1:1 mapping
        // Otherwise, link all scripts to all test cases proportionally
        const tcId = allTestCaseIds[idx];
        const testCaseNodeId = tcId ? testCaseNodeMap[tcId] : null;
        
        if (testCaseNodeId) {
          edges.push({
            id: `edge-tc-${tcId}-${testId}`,
            source: testCaseNodeId,
            target: scriptNodeId,
            relationship: "implements",
          });
        } else if (allTestCaseIds.length > 0) {
          // If specific mapping failed, link to first available test case
          const fallbackTcId = allTestCaseIds[0];
          const fallbackNodeId = testCaseNodeMap[fallbackTcId];
          if (fallbackNodeId) {
            edges.push({
              id: `edge-tc-fallback-${testId}`,
              source: fallbackNodeId,
              target: scriptNodeId,
              relationship: "implements",
            });
          }
        } else if (hasAnyData) {
          // If no test cases at all, link directly to project
          edges.push({
            id: `edge-project-${testId}`,
            source: `project-${projectId}`,
            target: scriptNodeId,
            relationship: "generates",
          });
        }
      });
      
      // Also check for legacy format with tests array
      if (data?.tests) {
        const tests = data.tests as Array<Record<string, unknown>>;
        tests.forEach((test, idx) => {
          const testId = `TS-legacy-${String(idx + 1).padStart(3, "0")}`;
          const tcId = test.test_case_id as string;
          const scriptNodeId = `${runId}-${testId}`;
          
          nodes.push({
            id: scriptNodeId,
            type: "test_script",
            label: (test.name as string) || `Test Script ${idx + 1}`,
            pipelineRunId: runId,
            timestamp: output.timestamp,
            metadata: {
              status: "completed",
              framework: framework.toLowerCase(),
              language: language.toLowerCase(),
            },
          });

          const testCaseNodeId = tcId ? testCaseNodeMap[tcId] : null;
          if (testCaseNodeId) {
            edges.push({
              id: `edge-tc-legacy-${tcId}-${testId}`,
              source: testCaseNodeId,
              target: scriptNodeId,
              relationship: "implements",
            });
          } else if (hasAnyData) {
            edges.push({
              id: `edge-project-legacy-${testId}`,
              source: `project-${projectId}`,
              target: scriptNodeId,
              relationship: "generates",
            });
          }
        });
      }
    }
  });

  // Update pipeline run node counts
  pipelineRuns.forEach(run => {
    run.nodeCount = nodes.filter(n => n.pipelineRunId === run.pipelineRunId).length;
  });

  // Attach overlays from configured quality agents (defects, security, a11y, perf, predictive, RIA)
  const overlayMaps = buildOverlayMaps(pipelineData);
  attachOverlays(nodes, overlayMaps);

  return {
    projectId,
    projectName,
    nodes,
    edges,
    pipelineRuns,
    lastUpdated: new Date().toISOString(),
  };
}

/**
 * Hook to manage traceability data
 */
export function useTraceabilityData(projectId: string, projectName: string) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [filters, setFilters] = useState<TraceabilityFilters>({
    pipelineRunIds: [],
    nodeTypes: ["requirement", "user_story", "acceptance_criteria", "test_case", "test_script"],
    modules: [],
    searchQuery: "",
    showSimilar: false,
  });

  // Auto-refresh on mount and when storage changes
  useEffect(() => {
    // Initial load
    setRefreshTrigger(prev => prev + 1);

    // Listen for storage events (when data is saved from other components)
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "zenseai_pipeline_data") {
        setRefreshTrigger(prev => prev + 1);
      }
    };

    // Listen for custom event when pipeline data is updated
    const handlePipelineUpdate = () => {
      setRefreshTrigger(prev => prev + 1);
    };

    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("pipeline-data-updated", handlePipelineUpdate);

    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("pipeline-data-updated", handlePipelineUpdate);
    };
  }, []);

  // Load and transform data
  const { traceabilityData, configuredAgents } = useMemo(() => {
    // Include refreshTrigger to force re-computation
    const allData = getAllPipelineData();
    
    // Get all data keys for this project (projectId + all pipeline IDs)
    const dataKeys = getProjectDataKeys(projectId);
    
    // Merge data from all sources
    const pipelineData = mergePipelineData(dataKeys, allData);
    
    if (pipelineData && Object.keys(pipelineData.outputs).length > 0) {
      console.log("[Traceability] Found data for project:", projectId, "agents:", Object.keys(pipelineData.outputs));
    }
    
    return {
      traceabilityData: transformPipelineDataToTraceability(projectId, projectName, pipelineData),
      configuredAgents: detectConfiguredAgents(pipelineData),
    };
  }, [projectId, projectName, refreshTrigger]);

  // Apply filters
  const filteredData = useMemo(() => {
    let { nodes, edges } = traceabilityData;

    // Filter by pipeline runs
    if (filters.pipelineRunIds.length > 0) {
      nodes = nodes.filter(n => filters.pipelineRunIds.includes(n.pipelineRunId));
    }

    // Filter by node types
    if (filters.nodeTypes.length > 0) {
      nodes = nodes.filter(n => filters.nodeTypes.includes(n.type));
    }

    // Filter by modules
    if (filters.modules.length > 0) {
      nodes = nodes.filter(n => 
        !n.metadata?.module || filters.modules.includes(n.metadata.module)
      );
    }

    // Filter by search query
    if (filters.searchQuery) {
      const query = filters.searchQuery.toLowerCase();
      nodes = nodes.filter(n =>
        n.label.toLowerCase().includes(query) ||
        n.id.toLowerCase().includes(query) ||
        n.metadata?.module?.toLowerCase().includes(query)
      );
    }

    // Filter edges to only include those between visible nodes
    const visibleNodeIds = new Set(nodes.map(n => n.id));
    edges = edges.filter(e => 
      visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
    );

    return { ...traceabilityData, nodes, edges };
  }, [traceabilityData, filters]);

  // Get test cases only
  const testCases = useMemo(() => 
    filteredData.nodes.filter(n => n.type === "test_case"),
    [filteredData]
  );

  // Get user stories only
  const userStories = useMemo(() =>
    filteredData.nodes.filter(n => n.type === "user_story"),
    [filteredData]
  );

  const updateFilters = useCallback((updates: Partial<TraceabilityFilters>) => {
    setFilters(prev => ({ ...prev, ...updates }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters({
      pipelineRunIds: [],
      nodeTypes: ["requirement", "user_story", "acceptance_criteria", "test_case", "test_script"],
      modules: [],
      searchQuery: "",
      showSimilar: false,
    });
  }, []);

  const refresh = useCallback(() => {
    setIsLoading(true);
    // Force re-render by updating refreshTrigger
    setRefreshTrigger(prev => prev + 1);
    setTimeout(() => setIsLoading(false), 100);
  }, []);

  // Fetch similar test cases from backend API
  const fetchSimilarTests = useCallback(async (threshold: number = 0.75) => {
    if (testCases.length < 2) return [];
    
    try {
      const response = await fetch('/api/traceability/similar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testCases: testCases.map(tc => ({
            id: tc.id,
            label: tc.label,
            steps: tc.metadata?.steps as string[],
            expectedResult: tc.metadata?.expectedResult as string,
            module: tc.metadata?.module as string,
            tags: tc.metadata?.tags as string[],
          })),
          threshold,
        }),
      });
      
      if (!response.ok) throw new Error('Failed to fetch similar tests');
      
      const data = await response.json();
      return data.groups || [];
    } catch (err) {
      console.error('Error fetching similar tests:', err);
      return [];
    }
  }, [testCases]);

  // Export test cases to automation config
  const exportToAutomation = useCallback(async (
    framework: 'playwright' | 'selenium-python' | 'selenium-java' | 'cypress',
    selectedTestCaseIds: string[],
    options: Record<string, unknown>
  ) => {
    const selectedTests = testCases.filter(tc => selectedTestCaseIds.includes(tc.id));
    
    if (selectedTests.length === 0) {
      throw new Error('No test cases selected');
    }

    try {
      const response = await fetch('/api/traceability/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          framework,
          testCaseIds: selectedTestCaseIds,
          testCases: selectedTests.map(tc => ({
            id: tc.id,
            label: tc.label,
            module: tc.metadata?.module as string,
            steps: tc.metadata?.steps as string[],
            expectedResult: tc.metadata?.expectedResult as string,
            priority: tc.metadata?.priority as string,
          })),
          options,
        }),
      });
      
      if (!response.ok) throw new Error('Failed to generate automation config');
      
      return await response.json();
    } catch (err) {
      console.error('Error exporting to automation:', err);
      throw err;
    }
  }, [testCases]);

  return {
    data: filteredData,
    rawData: traceabilityData,
    testCases,
    userStories,
    configuredAgents,
    filters,
    updateFilters,
    resetFilters,
    isLoading,
    error,
    refresh,
    fetchSimilarTests,
    exportToAutomation,
  };
}
