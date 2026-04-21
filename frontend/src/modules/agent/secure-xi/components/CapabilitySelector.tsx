"use client";

import { Radar, Target, ScanLine, FileText, Lock, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CapabilityId } from "../types";
import { CAPABILITIES } from "../types";
import type { LucideIcon } from "lucide-react";

const CAPABILITY_ICONS: Record<CapabilityId, LucideIcon> = {
  "asset-discovery": Radar,
  "threat-modeling": Target,
  "sast-dast": ScanLine,
  "security-strategy": FileText,
};

interface CapabilitySelectorProps {
  selected: CapabilityId[];
  onChange: (selected: CapabilityId[]) => void;
  onContinue: () => void;
  onLoadSample: () => void;
}

export function CapabilitySelector({
  selected,
  onChange,
  onContinue,
  onLoadSample,
}: CapabilitySelectorProps) {
  const toggle = (id: CapabilityId) => {
    let next: CapabilityId[];
    if (selected.includes(id)) {
      // Unselect — also remove capabilities that depend on this one
      next = selected.filter((s) => {
        if (s === id) return false;
        const cap = CAPABILITIES.find((c) => c.id === s);
        return !cap?.dependencies.includes(id);
      });
    } else {
      // Select — also add any dependencies
      next = [...selected, id];
      const cap = CAPABILITIES.find((c) => c.id === id);
      if (cap) {
        for (const dep of cap.dependencies) {
          if (!next.includes(dep)) next.push(dep);
        }
      }
    }
    onChange(next);
  };

  const selectAll = () => {
    onChange(CAPABILITIES.map((c) => c.id));
  };

  const allSelected = CAPABILITIES.every((c) => selected.includes(c.id));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">What would you like to analyse?</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Select one or more capabilities. Each runs specialised AI agents.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={onLoadSample}>
            Load Sample
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={selectAll}
            disabled={allSelected}
          >
            Select All
          </Button>
        </div>
      </div>

      {/* Capability cards — 2x2 grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {CAPABILITIES.map((cap) => {
          const Icon = CAPABILITY_ICONS[cap.id];
          const isSelected = selected.includes(cap.id);
          const isAutoDep = !isSelected && false; // will be used for locked deps
          // Check if this capability was auto-added as a dependency
          const addedAsDep =
            isSelected &&
            CAPABILITIES.some(
              (other) =>
                other.id !== cap.id &&
                selected.includes(other.id) &&
                other.dependencies.includes(cap.id),
            );

          return (
            <button
              key={cap.id}
              type="button"
              onClick={() => toggle(cap.id)}
              className={`text-left rounded-xl border-2 p-5 transition-all ${
                isSelected
                  ? "border-red-500 bg-red-50/40 dark:bg-red-950/20"
                  : "border-border hover:border-red-300 dark:hover:border-red-800"
              }`}
            >
              <div className="flex items-start gap-4">
                {/* Checkbox */}
                <div
                  className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                    isSelected
                      ? "bg-red-500 border-red-500"
                      : "border-muted-foreground/40"
                  }`}
                >
                  {isSelected && (
                    <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-red-600 dark:text-red-400" />
                    </div>
                    <h3 className="text-sm font-semibold">{cap.title}</h3>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {cap.description}
                  </p>

                  <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                    <span className="bg-muted rounded px-1.5 py-0.5">
                      {cap.agents.length} agent{cap.agents.length > 1 ? "s" : ""}
                    </span>
                    <span>{cap.estimatedTime}</span>
                    {cap.dependencies.length > 0 && (
                      <span className="flex items-center gap-0.5">
                        <Lock className="w-2.5 h-2.5" />
                        Requires: {cap.dependencies.map((d) => CAPABILITIES.find((c) => c.id === d)?.title.split("&")[0].trim()).join(", ")}
                      </span>
                    )}
                    {addedAsDep && (
                      <span className="flex items-center gap-0.5 text-red-500">
                        <Lock className="w-2.5 h-2.5" />
                        Required by another selection
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Always included info */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
        <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
        <span>
          <strong>Remediation Dashboarding</strong> runs automatically after all selected agents.
          It aggregates findings into a prioritised P0–P3 backlog with estimated effort.
        </span>
      </div>

      <Button
        size="lg"
        className="w-full bg-red-600 hover:bg-red-700 text-white"
        disabled={selected.length === 0}
        onClick={onContinue}
      >
        Continue to Configuration
      </Button>

      {selected.length === 0 && (
        <p className="text-xs text-center text-muted-foreground">
          Select at least one capability to continue
        </p>
      )}
    </div>
  );
}
