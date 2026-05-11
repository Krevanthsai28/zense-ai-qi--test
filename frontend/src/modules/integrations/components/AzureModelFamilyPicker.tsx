"use client";

import { useState } from "react";
import { Bot, MessageSquare, Flame, Wind, Zap, Cpu, Layers, Check, ChevronDown, ChevronUp, Binary } from "lucide-react";

type ModelDef = { id: string; label: string };

export type FamilyDef = {
  id: string;
  label: string;
  shortLabel: string;
  colorClass: string;
  Icon: React.ComponentType<{ className?: string }>;
  models: ModelDef[];
};

export const AZURE_FAMILIES: FamilyDef[] = [
  {
    id: "openai",
    label: "OpenAI GPT",
    shortLabel: "OpenAI",
    colorClass: "bg-emerald-600",
    Icon: Bot,
    models: [
      { id: "gpt-5.4",        label: "GPT-5.4" },
      { id: "gpt-5.4-pro",    label: "GPT-5.4 Pro" },
      { id: "gpt-5.4-mini",   label: "GPT-5.4 Mini" },
      { id: "gpt-5.4-nano",   label: "GPT-5.4 Nano" },
      { id: "gpt-4o",         label: "GPT-4o" },
      { id: "gpt-4o-mini",    label: "GPT-4o Mini" },
      { id: "gpt-4-turbo",    label: "GPT-4 Turbo" },
    ],
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    shortLabel: "Claude",
    colorClass: "bg-orange-500",
    Icon: MessageSquare,
    models: [
      { id: "claude-opus-4-6",    label: "Claude Opus 4.6" },
      { id: "claude-sonnet-4-6",  label: "Claude Sonnet 4.6" },
      { id: "claude-sonnet-4-5",  label: "Claude Sonnet 4.5" },
      { id: "claude-haiku-4-5",   label: "Claude Haiku 4.5" },
    ],
  },
  {
    id: "llama",
    label: "Meta Llama",
    shortLabel: "Llama",
    colorClass: "bg-blue-600",
    Icon: Flame,
    models: [
      { id: "Llama-3.3-70B-Instruct", label: "Llama 3.3 70B" },
      { id: "Llama-3.1-70B-Instruct", label: "Llama 3.1 70B" },
      { id: "Llama-3.1-8B-Instruct",  label: "Llama 3.1 8B" },
    ],
  },
  {
    id: "mistral",
    label: "Mistral",
    shortLabel: "Mistral",
    colorClass: "bg-violet-600",
    Icon: Wind,
    models: [
      { id: "Mistral-Large-2",       label: "Mistral Large 2" },
      { id: "Mistral-Small-3.1",     label: "Mistral Small 3.1" },
      { id: "mistral-large-latest",  label: "Mistral Large" },
      { id: "mistral-medium-latest", label: "Mistral Medium" },
      { id: "codestral-latest",      label: "Codestral" },
      { id: "Ministral-3B",          label: "Ministral 3B" },
    ],
  },
  {
    id: "xai",
    label: "xAI Grok",
    shortLabel: "Grok",
    colorClass: "bg-slate-700",
    Icon: Zap,
    models: [
      { id: "grok-4.2", label: "Grok 4.2" },
      { id: "grok-3",   label: "Grok 3" },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    colorClass: "bg-sky-600",
    Icon: Cpu,
    models: [
      { id: "deepseek-r1", label: "DeepSeek R1" },
      { id: "deepseek-v3", label: "DeepSeek V3" },
    ],
  },
  {
    id: "cohere",
    label: "Cohere",
    shortLabel: "Cohere",
    colorClass: "bg-pink-600",
    Icon: Layers,
    models: [
      { id: "command-r-plus", label: "Command R+" },
      { id: "command-r",      label: "Command R" },
    ],
  },
  {
    id: "embedding",
    label: "Embedding Models",
    shortLabel: "Embeddings",
    colorClass: "bg-teal-600",
    Icon: Binary,
    models: [
      { id: "text-embedding-3-small",  label: "Text Embedding 3 Small" },
      { id: "text-embedding-3-large",  label: "Text Embedding 3 Large" },
      { id: "text-embedding-ada-002",  label: "Text Embedding Ada 002" },
      { id: "cohere-embed-v3-english", label: "Cohere Embed V3 English" },
      { id: "cohere-embed-v3-multilingual", label: "Cohere Embed V3 Multilingual" },
    ],
  },
];

/** A discovered model from the Azure API */
export interface DiscoveredModel {
  id: string;
  model: string;
  model_type: string;
  provider: string;
}

interface AzureModelFamilyPickerProps {
  selected: string[];
  onChange: (selected: string[]) => void;
  /** When set, only show families/models whose IDs are in this list */
  deployedOnly?: string[];
  /** When set, build families dynamically from discovered models instead of hardcoded catalog */
  discoveredModels?: DiscoveredModel[];
}

/** Map a provider name to a family config */
const PROVIDER_FAMILY_META: Record<string, { colorClass: string; Icon: React.ComponentType<{ className?: string }> }> = {
  openai:    { colorClass: "bg-emerald-600", Icon: Bot },
  anthropic: { colorClass: "bg-orange-500",  Icon: MessageSquare },
  meta:      { colorClass: "bg-blue-600",    Icon: Flame },
  mistral:   { colorClass: "bg-violet-600",  Icon: Wind },
  xai:       { colorClass: "bg-slate-700",   Icon: Zap },
  deepseek:  { colorClass: "bg-sky-600",     Icon: Cpu },
  cohere:    { colorClass: "bg-pink-600",    Icon: Layers },
  embedding: { colorClass: "bg-teal-600",    Icon: Binary },
};

function buildDynamicFamilies(models: DiscoveredModel[]): FamilyDef[] {
  const groups: Record<string, { label: string; models: ModelDef[] }> = {};
  for (const m of models) {
    // Group by provider, with embeddings as separate group
    const isEmbed = m.model_type === "embeddings" || /embed/i.test(m.id);
    const groupKey = isEmbed ? "embedding" : (m.provider || "other").toLowerCase();
    if (!groups[groupKey]) {
      const label = isEmbed ? "Embedding Models" : (m.provider || "Other");
      groups[groupKey] = { label, models: [] };
    }
    groups[groupKey].models.push({ id: m.id, label: m.model || m.id });
  }
  return Object.entries(groups).map(([key, g]) => {
    const meta = PROVIDER_FAMILY_META[key] || { colorClass: "bg-gray-600", Icon: Cpu };
    return {
      id: key,
      label: g.label,
      shortLabel: g.label.split(" ")[0],
      colorClass: meta.colorClass,
      Icon: meta.Icon,
      models: g.models,
    };
  });
}

export function AzureModelFamilyPicker({ selected, onChange, deployedOnly, discoveredModels }: AzureModelFamilyPickerProps) {
  // If we have discovered models, build families dynamically from them
  // Otherwise fall back to the hardcoded catalog
  const families = discoveredModels && discoveredModels.length > 0
    ? buildDynamicFamilies(
        deployedOnly
          ? discoveredModels.filter((m) => deployedOnly.includes(m.id))
          : discoveredModels
      )
    : deployedOnly
      ? AZURE_FAMILIES
          .map((f) => ({
            ...f,
            models: f.models.filter((m) => deployedOnly.includes(m.id)),
          }))
          .filter((f) => f.models.length > 0)
      : AZURE_FAMILIES;

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(
    () => Object.fromEntries(families.map((f) => [f.id, !!deployedOnly]))
  );

  const toggleModel = (modelId: string) => {
    onChange(
      selected.includes(modelId)
        ? selected.filter((m) => m !== modelId)
        : [...selected, modelId],
    );
  };

  const toggleFamily = (family: FamilyDef) => {
    const ids = family.models.map((m) => m.id);
    const allOn = ids.every((id) => selected.includes(id));
    onChange(
      allOn
        ? selected.filter((m) => !ids.includes(m))
        : [...selected, ...ids.filter((id) => !selected.includes(id))],
    );
  };

  const toggleCollapse = (familyId: string) =>
    setCollapsed((prev) => ({ ...prev, [familyId]: !prev[familyId] }));

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {families.map((family) => {
        const ids = family.models.map((m) => m.id);
        const count = ids.filter((id) => selected.includes(id)).length;
        const allOn = count === ids.length;
        const someOn = count > 0 && !allOn;
        const isCollapsed = !!collapsed[family.id];
        const { Icon } = family;

        return (
          <div
            key={family.id}
            className={`rounded-xl border transition-all overflow-hidden ${
              count > 0
                ? "border-primary/40 bg-primary/5 dark:bg-primary/10"
                : "border-border bg-card"
            }`}
          >
            {/* Family header */}
            <div className="flex items-center justify-between px-3 py-2.5 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-6 h-6 rounded-md ${family.colorClass} flex items-center justify-center flex-shrink-0`}
                >
                  <Icon className="w-3.5 h-3.5 text-white" />
                </div>
                <span className="text-sm font-medium truncate">{family.label}</span>
                {count > 0 && (
                  <span className="text-xs font-semibold text-primary shrink-0">
                    {count}/{ids.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleFamily(family)}
                  className={`text-[11px] px-1.5 py-0.5 rounded border transition-colors leading-tight ${
                    allOn
                      ? "border-primary bg-primary text-primary-foreground"
                      : someOn
                        ? "border-primary text-primary bg-primary/10"
                        : "border-border text-muted-foreground hover:border-primary/60 hover:text-primary"
                  }`}
                >
                  {allOn ? "All on" : "All"}
                </button>
                <button
                  type="button"
                  onClick={() => toggleCollapse(family.id)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {isCollapsed ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronUp className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Model list */}
            {!isCollapsed && (
              <div className="border-t divide-y dark:divide-border/50">
                {family.models.map((model) => {
                  const on = selected.includes(model.id);
                  return (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => toggleModel(model.id)}
                      className={`w-full flex items-center justify-between px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60 ${
                        on ? "text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      <span>{model.label}</span>
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                          on ? "border-primary bg-primary" : "border-muted-foreground/30"
                        }`}
                      >
                        {on && <Check className="w-2.5 h-2.5 text-white" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
