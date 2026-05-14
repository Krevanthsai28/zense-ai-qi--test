"use client";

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
  CreditCard,
  Building2,
  FileCheck2,
  PiggyBank,
  ShoppingCart,
  Truck,
  Package,
  Store,
  Stethoscope,
  Heart,
  FileText,
  Activity,
  Cloud,
  Play,
  Wifi,
  Gamepad2,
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
import { SECTOR_ICONS } from "@/modules/sector/config";
import type { SectorId } from "@/modules/sector/types";

const CORE_AGENT_IDS = [
  "deepspeci",
  "casegeni",
  "auto-playpilot",
  "datageni",
  "perf-xi",
  "secure-xi",
  "visual-detector",
];

// Domain Intelligence — sector / domain-aware capabilities (rendered above
// Core Intelligence on the QI Foundry landing).
const DOMAIN_AGENT_IDS = ["payments-rail"];

export const COMING_SOON_IDS: string[] = [];

/* ── Sector-specific hero content ── */
interface SectorHero {
  tagline: string;
  description: string;
  highlights: string[];
  gradient: string;
  bgGradient: string;
  bgImage: string;
  icons: LucideIcon[];
}

const SECTOR_HEROES: Record<SectorId, SectorHero> = {
  bfsi: {
    tagline: "AI-Powered Quality for Banking & Insurance",
    description:
      "Accelerate testing across digital banking, payments, lending workflows, wealth management portals, and insurance claims — with built-in compliance and regulatory coverage.",
    highlights: [
      "PCI-DSS & SOX compliance validation",
      "Payment gateway & transaction flow testing",
      "KYC / AML workflow coverage",
      "Insurance claims & policy lifecycle",
    ],
    gradient: "from-emerald-500 to-teal-600",
    bgGradient: "from-emerald-500/10 via-teal-500/5 to-transparent",
    bgImage: "/sectors/bfsi.jpg",
    icons: [CreditCard, Building2, FileCheck2, PiggyBank],
  },
  mcs: {
    tagline: "AI-Powered Quality for Consumer & Services",
    description:
      "End-to-end test coverage for e-commerce, retail platforms, supply chain systems, food delivery, and consumer service applications.",
    highlights: [
      "Cart, checkout & payment flow testing",
      "Inventory & supply chain validation",
      "Multi-platform responsive testing",
      "Order tracking & delivery workflows",
    ],
    gradient: "from-amber-500 to-orange-600",
    bgGradient: "from-amber-500/10 via-orange-500/5 to-transparent",
    bgImage: "/sectors/mcs.jpg",
    icons: [ShoppingCart, Truck, Package, Store],
  },
  hls: {
    tagline: "AI-Powered Quality for Healthcare",
    description:
      "Ensure reliability and compliance across patient portals, clinical workflows, telemedicine, pharmaceutical systems, and EHR platforms.",
    highlights: [
      "HIPAA compliance & PHI data security",
      "Clinical workflow & EHR integration testing",
      "Telemedicine & patient portal validation",
      "HL7/FHIR interoperability testing",
    ],
    gradient: "from-rose-500 to-pink-600",
    bgGradient: "from-rose-500/10 via-pink-500/5 to-transparent",
    bgImage: "/sectors/hls.jpg",
    icons: [Stethoscope, Heart, FileText, Activity],
  },
  tmt: {
    tagline: "AI-Powered Quality for Tech & Media",
    description:
      "Comprehensive testing for SaaS platforms, streaming services, telecom networks, EdTech solutions, and gaming applications.",
    highlights: [
      "API & microservices reliability testing",
      "Streaming media load & performance",
      "Telecom billing & provisioning flows",
      "Cross-device & cross-browser coverage",
    ],
    gradient: "from-violet-500 to-purple-600",
    bgGradient: "from-violet-500/10 via-purple-500/5 to-transparent",
    bgImage: "/sectors/tmt.jpg",
    icons: [Cloud, Play, Wifi, Gamepad2],
  },
};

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
  const sectorId = sectorConfig?.id ?? "bfsi";
  const hero = SECTOR_HEROES[sectorId];
  const SectorIcon = SECTOR_ICONS[sectorId];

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

  // Pipeline-only agents are hidden from the Capabilities landing because
  // they have no meaningful standalone workspace — they consume upstream
  // pipeline data (e.g. Test Reviewer needs CaseGeni output).
  const PIPELINE_ONLY_IDS = ["test-reviewer"];
  const visibleAgents = sectorAgents.filter(
    (a) => !PIPELINE_ONLY_IDS.includes(a.id),
  );

  const domainAgents = visibleAgents.filter(
    (a) => DOMAIN_AGENT_IDS.includes(a.id) && personaMatches(a.personas),
  );
  const coreAgents = visibleAgents.filter(
    (a) =>
      CORE_AGENT_IDS.includes(a.id) &&
      !DOMAIN_AGENT_IDS.includes(a.id) &&
      personaMatches(a.personas),
  );
  const otherAgents = visibleAgents.filter(
    (a) =>
      !CORE_AGENT_IDS.includes(a.id) &&
      !DOMAIN_AGENT_IDS.includes(a.id) &&
      personaMatches(a.personas),
  );

  return (
    <div className="space-y-8 pb-12">
      {/* Sector-themed Hero */}
      <div className="relative rounded-2xl overflow-hidden shadow-xl">
        {/* Background image */}
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${hero.bgImage})` }}
        />
        {/* Dark overlay with sector gradient tint */}
        <div className={cn("absolute inset-0 bg-gradient-to-r from-black/80 via-black/60 to-black/40")} />
        <div className={cn("absolute inset-0 bg-gradient-to-r opacity-30", hero.gradient)} />

        {/* Content */}
        <div className="relative z-10 px-8 py-10 flex flex-col md:flex-row items-start md:items-center gap-6">
          {/* Sector icon */}
          <div className={cn("w-16 h-16 rounded-2xl bg-gradient-to-br flex items-center justify-center shadow-lg shrink-0 ring-2 ring-white/20", hero.gradient)}>
            <SectorIcon className="w-8 h-8 text-white" />
          </div>
          {/* Text */}
          <div className="flex-1 space-y-2">
            <div className="flex items-center gap-3">
              <span className={cn("px-2.5 py-0.5 text-xs font-semibold rounded-full text-white bg-gradient-to-r", hero.gradient)}>
                {sectorConfig?.label}
              </span>
              <span className="text-xs text-white/70">{sectorConfig?.fullName}</span>
            </div>
            <h1 className="text-2xl font-bold text-white">{hero.tagline}</h1>
            <p className="text-sm text-white/80 max-w-2xl">{hero.description}</p>
          </div>
          {/* Right-side sector icons */}
          <div className="hidden lg:grid grid-cols-2 gap-3 shrink-0">
            {hero.icons.map((Icon, i) => (
              <div
                key={i}
                className="w-14 h-14 rounded-xl flex items-center justify-center bg-white/10 backdrop-blur-sm border border-white/15 shadow-lg"
              >
                <Icon className="w-6 h-6 text-white/80" />
              </div>
            ))}
          </div>
        </div>
        {/* Highlights bar */}
        <div className="relative z-10 border-t border-white/10 bg-black/30 backdrop-blur-sm px-8 py-3 flex flex-wrap gap-x-6 gap-y-1">
          {hero.highlights.map((h) => (
            <span key={h} className="text-xs text-white/70 flex items-center gap-1.5">
              <span className={cn("w-1.5 h-1.5 rounded-full bg-gradient-to-r", hero.gradient)} />
              {h}
            </span>
          ))}
        </div>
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

        {coreAgents.length === 0 && otherAgents.length === 0 && domainAgents.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground">
            No capabilities match the selected role yet.
          </div>
        ) : (
          <>
            {/* Domain Intelligence */}
            {domainAgents.length > 0 && (
              <div className="mb-10">
                <div className="flex items-center gap-3 mb-4">
                  <h3 className="text-lg font-semibold text-foreground">Domain Intelligence</h3>
                  <span className="px-2 py-0.5 text-xs font-medium bg-sky-500/10 text-sky-600 dark:text-sky-400 rounded-full">
                    {domainAgents.length} {domainAgents.length === 1 ? "Capability" : "Capabilities"}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {domainAgents.map((agent) => (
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
