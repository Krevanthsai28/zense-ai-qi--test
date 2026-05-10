"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  GripVertical,
  Trash2,
  ChevronRight,
  Settings,
  Check,
  ArrowRight,
  Workflow,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getAgentIcon } from "@/modules/agent/agent-icons";
import { COMING_SOON_IDS } from "@/modules/agent/components/OnboardingHome";
import { useSector } from "@/modules/sector";
import type { PipelineAgent, AvailableAgent } from "../types";

// Available agents in the application
const AVAILABLE_AGENTS: AvailableAgent[] = [
  {
    id: "deepspeci",
    name: "DeepSpeci",
    description: "Transform requirements into refined user stories with quality gate validation",
    route: "/agents/deepspeci",
    category: "generation",
  },
  {
    id: "casegeni",
    name: "CaseGeni",
    description: "Generate comprehensive test cases from user stories",
    route: "/agents/casegeni",
    category: "generation",
  },
  {
    id: "datageni",
    name: "DataGeni",
    description: "Generate test data based on specifications",
    route: "/agents/datageni",
    category: "generation",
  },
  {
    id: "test-reviewer",
    name: "AI Test Reviewer",
    description: "Apply policy packs to CaseGeni output and flag gaps before automation",
    route: "/agents/test-reviewer",
    category: "analysis",
  },
  {
    id: "auto-playpilot:framework-scripts",
    name: "Auto-PlayPilot\nFramework & Scripts",
    description: "Generate a complete test automation framework with scripts from test cases",
    route: "/agents/auto-playpilot/framework",
    category: "generation",
  },
  {
    id: "auto-playpilot:test-script",
    name: "Auto-PlayPilot\nScripts (Existing Framework)",
    description: "Generate test scripts into an existing framework via upload or Git repo connect",
    route: "/agents/auto-playpilot/test-script",
    category: "generation",
  },
  {
    id: "auto-playpilot:execution",
    name: "Auto-PlayPilot\nTest Execution",
    description: "Execute generated tests and produce execution reports for analysis",
    route: "/agents/auto-playpilot",
    category: "execution",
  },
  {
    id: "defect-intelligence",
    name: "Defect Intelligence",
    description: "Analyze defects and identify root causes",
    route: "/agents/defect-intelligence",
    category: "analysis",
  },
  {
    id: "predictive-intelligence",
    name: "Predictive Intelligence",
    description: "Predict test outcomes and optimize test selection",
    route: "/agents/predictive-intelligence",
    category: "analysis",
  },
  {
    id: "test-optimization",
    name: "Test Optimization",
    description: "Optimize test suites for better coverage and efficiency",
    route: "/agents/test-optimization",
    category: "optimization",
  },
  {
    id: "knowledge-graph",
    name: "Knowledge Graph",
    description: "Build and query knowledge graphs from test data",
    route: "/agents/knowledge-graph",
    category: "analysis",
  },
  {
    id: "perf-xi",
    name: "PerfXI",
    description: "Performance testing and optimization",
    route: "/agents/perf-xi",
    category: "execution",
  },
  {
    id: "secure-xi",
    name: "SecureXI",
    description: "Security testing and vulnerability analysis",
    route: "/agents/secure-xi",
    category: "execution",
  },
];

const CATEGORY_INFO = {
  generation: { label: "Generation", color: "text-emerald-600 dark:text-emerald-400" },
  analysis: { label: "Analysis", color: "text-blue-600 dark:text-blue-400" },
  execution: { label: "Execution", color: "text-amber-600 dark:text-amber-400" },
  optimization: { label: "Optimization", color: "text-purple-600 dark:text-purple-400" },
};

interface PipelineBuilderProps {
  projectId?: string;
  initialPipeline?: PipelineAgent[];
  onSave?: (pipeline: PipelineAgent[]) => void;
}

export function PipelineBuilder({ projectId, initialPipeline, onSave }: PipelineBuilderProps) {
  const router = useRouter();
  const { sectorConfig } = useSector();
  const [pipeline, setPipeline] = useState<PipelineAgent[]>(initialPipeline || []);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [showAgentPicker, setShowAgentPicker] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<AvailableAgent["category"] | "all">("all");

  // Sync pipeline changes with parent component
  const updatePipeline = (newPipeline: PipelineAgent[]) => {
    setPipeline(newPipeline);
    onSave?.(newPipeline);
  };

  const addAgentToPipeline = (agent: AvailableAgent) => {
    const newAgent: PipelineAgent = {
      id: `${agent.id}-${Date.now()}`,
      agentId: agent.id,
      name: agent.name,
      description: agent.description,
      order: pipeline.length,
      configured: false,
    };
    updatePipeline([...pipeline, newAgent]);
    setShowAgentPicker(false);
  };

  const removeFromPipeline = (index: number) => {
    const updated = pipeline.filter((_, i) => i !== index);
    updatePipeline(updated.map((agent, i) => ({ ...agent, order: i })));
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex !== null && draggedIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (index: number) => {
    if (draggedIndex === null || draggedIndex === index) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const updated = [...pipeline];
    const [removed] = updated.splice(draggedIndex, 1);
    updated.splice(index, 0, removed);

    updatePipeline(updated.map((agent, i) => ({ ...agent, order: i })));
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const navigateToAgent = (agentId: string) => {
    const agent = AVAILABLE_AGENTS.find((a) => a.id === agentId);
    if (agent) {
      // Store pipeline state in sessionStorage before navigating
      sessionStorage.setItem("pendingPipeline", JSON.stringify(pipeline));
      sessionStorage.setItem("pendingProjectId", projectId || "new");
      router.push(agent.route);
    }
  };

  const sectorAgents = sectorConfig
    ? AVAILABLE_AGENTS.filter((a) => {
        const baseId = a.id.split(":")[0];
        return sectorConfig.agentIds.includes(a.id) || sectorConfig.agentIds.includes(baseId);
      })
    : AVAILABLE_AGENTS;

  const filteredAgents =
    categoryFilter === "all"
      ? sectorAgents
      : sectorAgents.filter((a) => a.category === categoryFilter);

  return (
    <div className="space-y-6">
      {/* Pipeline Canvas */}
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Workflow className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h3 className="font-semibold">Pipeline Builder</h3>
              <p className="text-sm text-muted-foreground">
                Drag and drop capabilities to build your automation pipeline
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => setShowAgentPicker(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Add Capability
            </Button>
          </div>
        </div>

        {/* Pipeline Flow */}
        {pipeline.length === 0 ? (
          <div
            className="border-2 border-dashed border-border rounded-xl p-12 text-center cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition-colors"
            onClick={() => setShowAgentPicker(true)}
          >
            <Layers className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
            <p className="text-muted-foreground mb-2">No capabilities in pipeline</p>
            <p className="text-sm text-muted-foreground/70">
              Click to add your first capability and start building your automation pipeline
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {pipeline.map((agent, index) => {
              const iconConfig = getAgentIcon(agent.agentId);
              const IconComponent = iconConfig.Icon;

              return (
                <div key={agent.id} className="flex items-center gap-2">
                  <div
                    draggable
                    onDragStart={() => handleDragStart(index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDrop={() => handleDrop(index)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      "group relative flex items-center gap-3 p-4 rounded-xl border bg-card transition-all cursor-grab active:cursor-grabbing",
                      draggedIndex === index && "opacity-50 scale-95",
                      dragOverIndex === index && "ring-2 ring-primary border-primary"
                    )}
                  >
                    {/* Drag Handle */}
                    <div className="absolute left-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <GripVertical className="w-4 h-4 text-muted-foreground" />
                    </div>

                    {/* Agent Icon */}
                    <div
                      className={cn(
                        "w-10 h-10 rounded-lg flex items-center justify-center bg-gradient-to-br",
                        iconConfig.gradient
                      )}
                    >
                      <IconComponent className="w-5 h-5 text-white" />
                    </div>

                    {/* Agent Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-2">
                        <span className="font-medium text-xs whitespace-pre-line leading-tight">{agent.name}</span>
                        {agent.configured ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                            <Check className="w-3 h-3 mr-0.5" />
                            Configured
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                            Pending
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate max-w-[180px]">
                        {agent.description}
                      </p>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => removeFromPipeline(index)}
                        className="p-1.5 rounded-lg hover:bg-destructive/10 text-destructive transition-colors"
                        title="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Connector Arrow */}
                  {index < pipeline.length - 1 && (
                    <ArrowRight className="w-5 h-5 text-muted-foreground/50 flex-shrink-0" />
                  )}
                </div>
              );
            })}

            {/* Add More Button */}
            <button
              onClick={() => setShowAgentPicker(true)}
              className="flex items-center justify-center w-10 h-10 rounded-xl border-2 border-dashed border-border hover:border-primary/50 hover:bg-primary/5 transition-colors"
            >
              <Plus className="w-5 h-5 text-muted-foreground" />
            </button>
          </div>
        )}
      </div>

      {/* Agent Picker Modal */}
      {showAgentPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-3xl max-h-[80vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div>
                <h3 className="font-semibold text-lg">Add Capability to Pipeline</h3>
                <p className="text-sm text-muted-foreground">
                  Select a capability to add to your automation pipeline
                </p>
              </div>
              <button
                onClick={() => setShowAgentPicker(false)}
                className="p-2 rounded-lg hover:bg-muted transition-colors"
              >
                <span className="sr-only">Close</span>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            {/* Category Filter */}
            <div className="flex gap-1 p-4 border-b border-border bg-muted/30">
              {(["all", "generation", "analysis", "execution", "optimization"] as const).map(
                (cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "px-3 py-1.5 text-sm font-medium rounded-md transition-colors capitalize",
                      categoryFilter === cat
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                    )}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>

            {/* Agent Grid */}
            <div className="p-4 overflow-y-auto max-h-[calc(80vh-180px)]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredAgents.map((agent) => {
                  const iconConfig = getAgentIcon(agent.id);
                  const IconComponent = iconConfig.Icon;
                  const categoryInfo = CATEGORY_INFO[agent.category];
                  // Check if this exact agent is already added
                  const isAlreadyAdded = pipeline.some((p) => p.agentId === agent.id);
                  // Framework-scripts and test-script are mutually exclusive (both generate scripts)
                  const MUTUALLY_EXCLUSIVE_SCRIPT_AGENTS = [
                    "auto-playpilot:framework-scripts",
                    "auto-playpilot:test-script",
                  ];
                  const isMutuallyExcluded =
                    MUTUALLY_EXCLUSIVE_SCRIPT_AGENTS.includes(agent.id) &&
                    pipeline.some((p) => MUTUALLY_EXCLUSIVE_SCRIPT_AGENTS.includes(p.agentId) && p.agentId !== agent.id);
                  const isComingSoon = COMING_SOON_IDS.includes(agent.id);
                  const isDisabled = isAlreadyAdded || isMutuallyExcluded || isComingSoon;

                  return (
                    <button
                      key={agent.id}
                      onClick={() => !isDisabled && addAgentToPipeline(agent)}
                      disabled={isDisabled}
                      className={cn(
                        "flex items-start gap-3 p-4 rounded-xl border text-left transition-all",
                        isDisabled
                          ? "border-border bg-muted/50 opacity-60 cursor-not-allowed"
                          : "border-border hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
                      )}
                    >
                      <div
                        className={cn(
                          "w-10 h-10 rounded-lg flex items-center justify-center bg-gradient-to-br flex-shrink-0",
                          iconConfig.gradient
                        )}
                      >
                        <IconComponent className="w-5 h-5 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-2 flex-wrap">
                          <span className="font-medium whitespace-pre-line leading-tight">{agent.name}</span>
                          <span
                            className={cn(
                              "text-[10px] font-medium uppercase tracking-wider",
                              categoryInfo.color
                            )}
                          >
                            {categoryInfo.label}
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5">{agent.description}</p>
                        {isComingSoon && (
                          <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground">
                            Coming Soon
                          </span>
                        )}
                        {isAlreadyAdded && !isComingSoon && (
                          <span className="inline-flex items-center mt-2 text-xs text-muted-foreground">
                            <Check className="w-3 h-3 mr-1" />
                            Already in pipeline
                          </span>
                        )}
                        {isMutuallyExcluded && !isAlreadyAdded && (
                          <span className="inline-flex items-center mt-2 text-xs text-muted-foreground">
                            Alternate script mode already in pipeline
                          </span>
                        )}
                      </div>
                      {!isDisabled && (
                        <ChevronRight className="w-5 h-5 text-muted-foreground flex-shrink-0 mt-2" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
