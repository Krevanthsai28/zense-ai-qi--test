"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Users,
  Briefcase,
  ClipboardList,
  FlaskConical,
  Bot,
  ShieldCheck,
  Gauge,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { agents, PERSONA_OPTIONS, type Persona } from "../types";
import { AgentCard } from "./AgentCard";
import { useSector } from "@/modules/sector";
import zensarLogo from "@/assets/loading-zensar-ai.gif";

const CORE_AGENT_IDS = [
  "deepspeci",
  "casegeni",
  "auto-playpilot",
  "datageni",
  "insights360",
  "perf-xi",
  "secure-xi",
];

export const COMING_SOON_IDS = [
  "datageni",
  "insights360",
];

type PersonaFilter = Persona | "all";

interface PersonaCardInfo {
  icon: LucideIcon;
  gradient: string;
  description: string;
}

const PERSONA_CARD_INFO: Record<string, PersonaCardInfo> = {
  all: {
    icon: Users,
    gradient: "from-slate-500 to-slate-600",
    description: "Show capabilities for all roles",
  },
  "product-owner": {
    icon: Briefcase,
    gradient: "from-blue-500 to-indigo-600",
    description: "Requirements, planning & quality strategy",
  },
  "business-analyst": {
    icon: ClipboardList,
    gradient: "from-emerald-500 to-teal-600",
    description: "Story refinement, test design & traceability",
  },
  "test-analyst": {
    icon: FlaskConical,
    gradient: "from-amber-500 to-orange-600",
    description: "Test case design, execution & defect analysis",
  },
  "automation-engineer": {
    icon: Bot,
    gradient: "from-violet-500 to-purple-600",
    description: "Script generation, framework setup & CI/CD",
  },
  "security-engineer": {
    icon: ShieldCheck,
    gradient: "from-rose-500 to-red-600",
    description: "Threat modeling, vulnerability scanning & compliance",
  },
  "performance-engineer": {
    icon: Gauge,
    gradient: "from-cyan-500 to-blue-600",
    description: "Load testing, profiling & bottleneck analysis",
  },
};

export function OnboardingHome() {
  const router = useRouter();
  const [selectedPersona, setSelectedPersona] = useState<PersonaFilter>("all");
  const [personaOpen, setPersonaOpen] = useState(false);
  const { sectorConfig } = useSector();

  const handleAgentClick = (agentId: string) => {
    // Clear any stale pipeline context so the agent opens in standalone mode
    sessionStorage.removeItem("pipelineContext");
    router.push(`/agents/${agentId}`);
  };

  const personaMatches = (agentPersonas: Persona[]) =>
    selectedPersona === "all" || agentPersonas.includes(selectedPersona);

  const sectorAgents = sectorConfig
    ? agents.filter((a) => sectorConfig.agentIds.includes(a.id))
    : agents;

  const coreAgents = sectorAgents.filter(
    (a) => CORE_AGENT_IDS.includes(a.id) && personaMatches(a.personas),
  );
  const otherAgents = sectorAgents.filter(
    (a) => !CORE_AGENT_IDS.includes(a.id) && personaMatches(a.personas),
  );

  return (
    <div className="space-y-8 pb-12">
      {/* Welcome Section */}
      <div className="text-center space-y-4 pt-8">
        <div className="inline-flex items-center justify-center w-[70px] h-[70px] mb-4">
          <Image
            src={zensarLogo}
            alt="Zensar Logo"
            width={70}
            height={70}
            className="object-contain"
            unoptimized
          />
        </div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
          Welcome to ZenseAI.QI
        </h1>
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
          Your intelligent testing platform powered by specialized QI Foundary capabilities for
          every phase of the Software Testing Life Cycle
        </p>
      </div>

      {/* Agents Section */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold">Select a QI foundry capability</h2>

          {/* Persona Picker */}
          <button
            type="button"
            onClick={() => setPersonaOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-card text-sm font-medium hover:bg-muted transition-colors"
          >
            <span className="text-muted-foreground">Persona:</span>
            <span className="text-foreground">
              {PERSONA_OPTIONS.find((p) => p.id === selectedPersona)?.label ?? "All"}
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </button>

          <Dialog open={personaOpen} onOpenChange={setPersonaOpen}>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Select Persona</DialogTitle>
                <DialogDescription>
                  Filter capabilities by your role to see the most relevant tools.
                </DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                {PERSONA_OPTIONS.map((persona) => {
                  const info = PERSONA_CARD_INFO[persona.id];
                  const Icon = info.icon;
                  const isActive = selectedPersona === persona.id;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => {
                        setSelectedPersona(persona.id);
                        setPersonaOpen(false);
                      }}
                      className={cn(
                        "group flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition-all",
                        isActive
                          ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                          : "border-border bg-card hover:border-primary/50 hover:shadow-md",
                      )}
                    >
                      <div
                        className={cn(
                          "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center shadow-sm transition-transform group-hover:scale-105",
                          info.gradient,
                        )}
                      >
                        <Icon className="w-5 h-5 text-white" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-foreground">{persona.label}</p>
                        <p className="text-xs text-muted-foreground">{info.description}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {coreAgents.length === 0 && otherAgents.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground">
            No capabilities match the selected role yet.
          </div>
        ) : (
          <>
            {/* Core Intelligence */}
            {coreAgents.length > 0 && (
              <div className="mb-10">
                <div className="flex items-center gap-3 mb-4">
                  <h3 className="text-lg font-semibold text-foreground">Core Intelligence</h3>
                  <span className="px-2 py-0.5 text-xs font-medium bg-primary/10 text-primary rounded-full">
                    {coreAgents.length} Capabilities
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {coreAgents.map((agent) => (
                    <AgentCard
                      key={agent.id}
                      agent={agent}
                      onClick={handleAgentClick}
                      comingSoon={COMING_SOON_IDS.includes(agent.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Other Agents */}
            {otherAgents.length > 0 && (
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <h3 className="text-lg font-semibold text-foreground">Specialized Capabilities</h3>
                  <span className="px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground rounded-full">
                    {otherAgents.length} Capabilities
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {otherAgents.map((agent) => (
                    <AgentCard
                      key={agent.id}
                      agent={agent}
                      onClick={handleAgentClick}
                      comingSoon={COMING_SOON_IDS.includes(agent.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Quick Access to Dashboard */}
      <div className="text-center pt-8 border-t">
        <p className="text-sm text-muted-foreground mb-4">
          Already set up? Access your projects and analytics
        </p>
        <Button variant="outline" onClick={() => router.push("/dashboard")}>
          Go to Dashboard
        </Button>
      </div>
    </div>
  );
}
