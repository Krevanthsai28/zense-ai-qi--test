"use client";

import { useState } from "react";
import { Search, ChevronDown, ChevronUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const MODEL_FAMILIES: { label: string; prefix: string[] }[] = [
  { label: "OpenAI (GPT)", prefix: ["gpt-"] },
  { label: "Anthropic Claude", prefix: ["claude-"] },
  { label: "Meta Llama", prefix: ["llama", "Llama"] },
  { label: "Mistral", prefix: ["mistral-", "codestral-", "Ministral"] },
  { label: "xAI Grok", prefix: ["grok-"] },
  { label: "DeepSeek", prefix: ["deepseek-"] },
  { label: "Cohere", prefix: ["command-"] },
];

function getFamily(model: string): string {
  for (const family of MODEL_FAMILIES) {
    if (family.prefix.some(p => model.toLowerCase().startsWith(p.toLowerCase()))) {
      return family.label;
    }
  }
  return "Other";
}

interface Props {
  availableModels: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

export function ModelMultiSelect({ availableModels, selected, onChange }: Props) {
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const filtered = availableModels.filter(m =>
    m.toLowerCase().includes(search.toLowerCase())
  );

  // Group by family
  const groups = MODEL_FAMILIES.map(f => ({
    label: f.label,
    models: filtered.filter(m => getFamily(m) === f.label),
  })).filter(g => g.models.length > 0);

  const otherModels = filtered.filter(m => getFamily(m) === "Other");
  if (otherModels.length > 0) groups.push({ label: "Other", models: otherModels });

  const toggle = (model: string) => {
    if (selected.includes(model)) {
      onChange(selected.filter(m => m !== model));
    } else {
      onChange([...selected, model]);
    }
  };

  const toggleFamily = (e: React.MouseEvent, models: string[]) => {
    e.stopPropagation();
    const allSelected = models.every(m => selected.includes(m));
    if (allSelected) {
      onChange(selected.filter(m => !models.includes(m)));
    } else {
      const toAdd = models.filter(m => !selected.includes(m));
      onChange([...selected, ...toAdd]);
    }
  };

  const toggleCollapsed = (label: string) => {
    setCollapsed(prev => ({ ...prev, [label]: !prev[label] }));
  };

  return (
    <div className="space-y-2">
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          placeholder="Search models..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="pl-8 h-8 text-sm"
        />
      </div>

      {/* Selected count */}
      {selected.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-muted-foreground">{selected.length} selected:</span>
          {selected.slice(0, 4).map(m => (
            <Badge key={m} variant="secondary" className="text-xs py-0">
              {m}
            </Badge>
          ))}
          {selected.length > 4 && (
            <Badge variant="secondary" className="text-xs py-0">
              +{selected.length - 4} more
            </Badge>
          )}
        </div>
      )}

      {/* Model groups */}
      <div className="border rounded-md max-h-64 overflow-y-auto divide-y">
        {groups.map(group => {
          const allSelected = group.models.length > 0 && group.models.every(m => selected.includes(m));
          const someSelected = group.models.some(m => selected.includes(m));
          const isCollapsed = collapsed[group.label];

          return (
            <div key={group.label}>
              {/* Group header */}
              <div
                className="flex items-center justify-between px-3 py-2 bg-muted/40 cursor-pointer hover:bg-muted/60 transition-colors select-none"
                onClick={() => toggleCollapsed(group.label)}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }}
                    onChange={e => toggleFamily(e as unknown as React.MouseEvent, group.models)}
                    onClick={e => e.stopPropagation()}
                    className="h-3.5 w-3.5 cursor-pointer accent-primary"
                  />
                  <span className="text-xs font-semibold">{group.label}</span>
                  <span className="text-xs text-muted-foreground">({group.models.length})</span>
                </div>
                {isCollapsed
                  ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                  : <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                }
              </div>

              {/* Models */}
              {!isCollapsed && (
                <div className="px-3 py-1.5 space-y-1.5">
                  {group.models.map(model => (
                    <label key={model} className="flex items-center gap-2 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={selected.includes(model)}
                        onChange={() => toggle(model)}
                        className="h-3.5 w-3.5 cursor-pointer accent-primary"
                      />
                      <span className="text-xs font-mono group-hover:text-foreground text-muted-foreground transition-colors">
                        {model}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {groups.length === 0 && (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
            No models match your search
          </div>
        )}
      </div>
    </div>
  );
}
