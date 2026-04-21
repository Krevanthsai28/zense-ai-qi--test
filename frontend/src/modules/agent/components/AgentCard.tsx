"use client";

import { ArrowRight } from "lucide-react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Agent } from "../types";
import { getAgentIcon } from "../agent-icons";
import { cn } from "@/lib/utils";

interface AgentCardProps {
  agent: Agent;
  onClick: (agentId: string) => void;
  comingSoon?: boolean;
}

export function AgentCard({ agent, onClick, comingSoon = false }: AgentCardProps) {
  const { Icon, gradient, iconColor } = getAgentIcon(agent.id);

  return (
    <Card
      className={cn(
        "relative border-2 group transition-all",
        comingSoon
          ? "cursor-not-allowed opacity-60"
          : "cursor-pointer hover:shadow-lg hover:border-primary/50 dark:hover:border-primary/40"
      )}
      onClick={() => !comingSoon && onClick(agent.id)}
    >
      {comingSoon ? (
        <div className="absolute top-3 right-3">
          <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-700 rounded-full">
            Coming Soon
          </span>
        </div>
      ) : (
        <div className="absolute top-3 right-3">
          <span className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide bg-green-100 text-green-700 rounded-full group-hover:opacity-0 transition-opacity">
            Active
          </span>
        </div>
      )}
      <CardHeader className="p-[24px]">
        <div className="flex items-start justify-between gap-4 mb-2 pb-2">
          <div
            className={cn(
              "w-14 h-14 rounded-xl bg-gradient-to-br flex items-center justify-center flex-shrink-0",
              gradient,
              comingSoon && "grayscale"
            )}
          >
            <Icon className={`w-7 h-7 text-white`} />
          </div>
          {!comingSoon && (
            <Button
              size="icon"
              variant="ghost"
              className="opacity-0 group-hover:opacity-100 transition-opacity z-20"
            >
              <ArrowRight className="w-5 h-5" />
            </Button>
          )}
        </div>
        <CardTitle className="text-lg">{agent.name}</CardTitle>
        <CardDescription className="text-sm leading-relaxed">
          {agent.description}
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
