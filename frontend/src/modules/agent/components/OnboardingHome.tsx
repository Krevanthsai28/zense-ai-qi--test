"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { agents, PERSONA_OPTIONS, type Persona } from "../types";
import { AgentCard } from "./AgentCard";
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

export function OnboardingHome() {
  const router = useRouter();
  const [selectedPersona, setSelectedPersona] = useState<PersonaFilter>("all");

  const handleAgentClick = (agentId: string) => {
    // Clear any stale pipeline context so the agent opens in standalone mode
    sessionStorage.removeItem("pipelineContext");
    router.push(`/agents/${agentId}`);
  };

  const personaMatches = (agentPersonas: Persona[]) =>
    selectedPersona === "all" || agentPersonas.includes(selectedPersona);

  const coreAgents = agents.filter(
    (a) => CORE_AGENT_IDS.includes(a.id) && personaMatches(a.personas),
  );
  const otherAgents = agents.filter(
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
        <h2 className="text-2xl font-bold mb-6">Select a QI foundry capability</h2>
        {/* <p className="text-muted-foreground mb-6">
          Select a capability to begin your Quality Intelligence journey. Each capability is designed to support different phases of the Software Testing Life Cycle (STLC).
        </p> */}

        {/* Persona Filter */}
        <div className="flex flex-col items-center gap-3 mb-8">
          <div className="flex items-center gap-3 w-full">
            <div className="flex-1 h-px bg-border" />
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3 h-3 text-muted-foreground/60" />
              <span className="text-[11px] font-semibold tracking-widest uppercase text-muted-foreground/60">
                Filter by persona
              </span>
            </div>
            <div className="flex-1 h-px bg-border" />
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {PERSONA_OPTIONS.map((persona) => {
              const isActive = selectedPersona === persona.id;
              return (
                <button
                  key={persona.id}
                  type="button"
                  onClick={() => setSelectedPersona(persona.id)}
                  className={cn(
                    "px-4 py-1.5 text-sm font-medium rounded-full border transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-muted-foreground border-border hover:bg-muted hover:text-foreground",
                  )}
                >
                  {persona.label}
                </button>
              );
            })}
          </div>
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
