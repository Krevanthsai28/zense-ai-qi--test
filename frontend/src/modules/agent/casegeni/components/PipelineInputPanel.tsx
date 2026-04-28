"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Settings2,
  Sparkles,
  PenLine,
  X,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GenerateConfig } from "../types";

interface AcceptanceCriterion {
  id?: string;
  description?: string;
}

interface UserStory {
  title?: string;
  as_a?: string;
  i_want_to?: string;
  so_that?: string;
  acceptance_criteria?: AcceptanceCriterion[];
}

interface PipelineInputPanelProps {
  userStories: UserStory[];
  domain?: string;
  qualityScore?: number;
  config: GenerateConfig;
  onConfigChange: (config: GenerateConfig) => void;
  onGenerate: (text: string) => void;
  onUseManualInput: () => void;
  disabled?: boolean;
}

const ALL_LAYERS = ["UI", "API", "Database", "ETL"];
const ALL_TEST_TYPES = ["Functional", "Non-Functional"];
const ALL_NF_SUBTYPES = ["Security", "Performance", "Compatibility"];
const ALL_EXECUTION_TAGS = ["Smoke", "E2E", "Integration", "Regression", "UAT", "Parity", "Migration"];

export function PipelineInputPanel({
  userStories: initialStories,
  domain,
  qualityScore,
  config,
  onConfigChange,
  onGenerate,
  onUseManualInput,
  disabled,
}: PipelineInputPanelProps) {
  // Editable local copy of user stories
  const [stories, setStories] = useState<UserStory[]>(() =>
    initialStories.map((s) => ({ ...s, acceptance_criteria: s.acceptance_criteria?.map((ac) => ({ ...ac })) ?? [] }))
  );

  // Track selected stories (by index)
  const [selectedStories, setSelectedStories] = useState<Set<number>>(
    new Set(stories.map((_, i) => i))
  );
  // Track selected ACs per story: storyIndex -> Set of acIndex
  const [selectedACs, setSelectedACs] = useState<Map<number, Set<number>>>(() => {
    const m = new Map<number, Set<number>>();
    stories.forEach((s, i) => {
      m.set(i, new Set((s.acceptance_criteria ?? []).map((_, j) => j)));
    });
    return m;
  });

  const [showConfig, setShowConfig] = useState(false);
  const [expandedStory, setExpandedStory] = useState<number | null>(null);

  // --- Story selection ---

  const toggleStory = (index: number) => {
    const next = new Set(selectedStories);
    const nextACs = new Map(selectedACs);
    if (next.has(index)) {
      next.delete(index);
      // Deselect all ACs
      nextACs.set(index, new Set());
    } else {
      next.add(index);
      // Select all ACs
      const acCount = stories[index].acceptance_criteria?.length ?? 0;
      nextACs.set(index, new Set(Array.from({ length: acCount }, (_, j) => j)));
    }
    setSelectedStories(next);
    setSelectedACs(nextACs);
  };

  const toggleAll = () => {
    if (selectedStories.size === stories.length) {
      setSelectedStories(new Set());
      setSelectedACs(new Map(stories.map((_, i) => [i, new Set<number>()])));
    } else {
      setSelectedStories(new Set(stories.map((_, i) => i)));
      setSelectedACs(
        new Map(stories.map((s, i) => [i, new Set((s.acceptance_criteria ?? []).map((_, j) => j))]))
      );
    }
  };

  // --- AC selection ---

  const toggleAC = (storyIndex: number, acIndex: number) => {
    const nextACs = new Map(selectedACs);
    const storyAcSet = new Set(nextACs.get(storyIndex) ?? []);

    if (storyAcSet.has(acIndex)) {
      storyAcSet.delete(acIndex);
    } else {
      storyAcSet.add(acIndex);
    }
    nextACs.set(storyIndex, storyAcSet);

    // Update story-level selection based on AC state
    const nextStories = new Set(selectedStories);
    if (storyAcSet.size > 0) {
      nextStories.add(storyIndex);
    } else {
      nextStories.delete(storyIndex);
    }
    setSelectedStories(nextStories);
    setSelectedACs(nextACs);
  };

  const toggleAllACs = (storyIndex: number) => {
    const acCount = stories[storyIndex].acceptance_criteria?.length ?? 0;
    const current = selectedACs.get(storyIndex) ?? new Set();
    const nextACs = new Map(selectedACs);
    const nextStories = new Set(selectedStories);

    if (current.size === acCount) {
      // Deselect all ACs
      nextACs.set(storyIndex, new Set());
      nextStories.delete(storyIndex);
    } else {
      // Select all ACs
      nextACs.set(storyIndex, new Set(Array.from({ length: acCount }, (_, j) => j)));
      nextStories.add(storyIndex);
    }
    setSelectedStories(nextStories);
    setSelectedACs(nextACs);
  };


  // --- Config ---

  const toggleLayer = (layer: string) => {
    const next = config.layers.includes(layer)
      ? config.layers.filter((l) => l !== layer)
      : [...config.layers, layer];
    onConfigChange({ ...config, layers: next });
  };

  const toggleTestType = (type: string) => {
    const next = config.test_types.includes(type)
      ? config.test_types.filter((t) => t !== type)
      : [...config.test_types, type];
    const nfSubtypes = next.includes("Non-Functional") ? config.nf_subtypes : [];
    onConfigChange({ ...config, test_types: next, nf_subtypes: nfSubtypes });
  };

  const toggleNfSubtype = (subtype: string) => {
    const next = config.nf_subtypes.includes(subtype)
      ? config.nf_subtypes.filter((s) => s !== subtype)
      : [...config.nf_subtypes, subtype];
    onConfigChange({ ...config, nf_subtypes: next });
  };

  const toggleExecutionTag = (tag: string) => {
    const next = config.execution_tags.includes(tag)
      ? config.execution_tags.filter((t) => t !== tag)
      : [...config.execution_tags, tag];
    onConfigChange({ ...config, execution_tags: next });
  };

  const showNfSubtypes = config.test_types.includes("Non-Functional");

  // --- Generate ---

  const formatStoryAsText = (story: UserStory, storyIndex: number): string => {
    let text = story.title || "User Story";
    text += "\n\n";
    if (story.as_a) text += `As a ${story.as_a}\n`;
    if (story.i_want_to) text += `I want to ${story.i_want_to}\n`;
    if (story.so_that) text += `So that ${story.so_that}\n`;

    const storyAcSet = selectedACs.get(storyIndex);
    const acs = story.acceptance_criteria?.filter((_, j) => storyAcSet?.has(j));
    if (acs?.length) {
      text += "\nAcceptance Criteria:\n";
      acs.forEach((ac, i) => {
        const acId = ac.id || `AC${i + 1}`;
        const acDesc = ac.description || "";
        if (acDesc) {
          text += `${acId}: ${acDesc}\n`;
        }
      });
    }
    return text;
  };

  const handleGenerate = () => {
    const selectedStoriesData = stories.filter((_, i) => selectedStories.has(i));
    const combinedText = selectedStoriesData
      .map((s, idx) => {
        // Map back to original index for AC selection lookup
        const originalIndex = stories.indexOf(s);
        return formatStoryAsText(s, originalIndex);
      })
      .join("\n\n---\n\n");
    onGenerate(combinedText);
  };

  // Count total selected ACs
  const totalSelectedACs = Array.from(selectedACs.values()).reduce((sum, s) => sum + s.size, 0);

  return (
    <div className="space-y-4">
      {/* Pipeline Source Banner */}
      <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <p className="font-medium text-emerald-800 dark:text-emerald-200">
              User Stories from DeepSpeci
            </p>
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              {stories.length} refined user stories • {domain && `${domain} domain`}
              {qualityScore && ` • Quality: ${qualityScore.toFixed(0)}%`}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onUseManualInput}
          className="gap-2"
        >
          <PenLine className="w-4 h-4" />
          Use Manual Input
        </Button>
      </div>

      {/* Story Selection */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-muted-foreground" />
            <span className="font-medium">Select User Stories & Acceptance Criteria</span>
            <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
              {selectedStories.size} stories • {totalSelectedACs} ACs selected
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleAll}
          >
            {selectedStories.size === stories.length ? "Deselect All" : "Select All"}
          </Button>
        </div>

        <div className="max-h-[500px] overflow-y-auto divide-y divide-border">
          {stories.map((story, index) => {
            const acSet = selectedACs.get(index) ?? new Set();
            const acCount = story.acceptance_criteria?.length ?? 0;
            const allACsSelected = acCount > 0 && acSet.size === acCount;
            const someACsSelected = acSet.size > 0 && acSet.size < acCount;

            return (
              <div key={index} className="hover:bg-muted/30">
                {/* Story header row */}
                <div
                  className="flex items-start gap-3 p-4 cursor-pointer"
                  onClick={() => toggleStory(index)}
                >
                  {/* Story-level checkbox */}
                  <div
                    className={cn(
                      "w-5 h-5 rounded border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors",
                      allACsSelected || (acCount === 0 && selectedStories.has(index))
                        ? "bg-primary border-primary"
                        : someACsSelected
                          ? "bg-primary/50 border-primary"
                          : "border-border"
                    )}
                  >
                    {(allACsSelected || (acCount === 0 && selectedStories.has(index))) && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary-foreground" />
                    )}
                    {someACsSelected && !allACsSelected && (
                      <div className="w-2 h-0.5 bg-primary-foreground rounded" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-medium truncate">
                        {story.title || `User Story ${index + 1}`}
                      </p>
                      {acCount > 0 && (
                        <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                          {acSet.size}/{acCount} ACs
                        </span>
                      )}
                    </div>
                    {story.as_a && (
                      <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                        As a {story.as_a}, I want to {story.i_want_to}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {/* Expand button */}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedStory(expandedStory === index ? null : index);
                      }}
                    >
                      {expandedStory === index ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Expanded Story Details */}
                {expandedStory === index && (
                  <div className="px-12 pb-4 space-y-3">
                    {/* Story fields */}
                    <div className="p-3 rounded-lg bg-muted/50 text-sm space-y-1">
                      {story.as_a && <p><span className="font-medium">As a</span> {story.as_a}</p>}
                      {story.i_want_to && <p><span className="font-medium">I want to</span> {story.i_want_to}</p>}
                      {story.so_that && <p><span className="font-medium">So that</span> {story.so_that}</p>}
                    </div>

                    {/* Acceptance Criteria */}
                    {acCount > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                            Acceptance Criteria
                          </p>
                          <div className="flex items-center gap-2">
                            {acCount > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAllACs(index);
                                }}
                                className="text-xs text-primary hover:underline"
                              >
                                {allACsSelected ? "Deselect all ACs" : "Select all ACs"}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {story.acceptance_criteria?.map((ac, acIndex) => (
                            <div
                              key={acIndex}
                              className={cn(
                                "flex items-start gap-2 p-2 rounded-lg transition-colors",
                                "hover:bg-muted/30",
                              )}
                            >
                              {/* AC checkbox */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAC(index, acIndex);
                                }}
                                className={cn(
                                  "w-4 h-4 rounded border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors",
                                  acSet.has(acIndex)
                                    ? "bg-primary border-primary"
                                    : "border-border hover:border-primary/50",
                                )}
                              >
                                {acSet.has(acIndex) && (
                                  <Check className="w-2.5 h-2.5 text-primary-foreground" />
                                )}
                              </button>

                              <div className="flex-1">
                                <div className="flex gap-2 text-sm">
                                  <span className="font-medium text-primary shrink-0">
                                    {ac.id || `AC${acIndex + 1}`}:
                                  </span>
                                  <span className={cn(
                                    "text-muted-foreground",
                                    !acSet.has(acIndex) && "line-through opacity-50"
                                  )}>
                                    {ac.description || "(No description)"}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Config toggle */}
      <button
        type="button"
        onClick={() => setShowConfig(!showConfig)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <Settings2 className="w-4 h-4" />
        Generation Settings
        {showConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showConfig && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-5">

          {/* Row 1: Max Test Cases | Max Tests per AC | Test Layers — 3 columns */}
          <div className="grid grid-cols-3 gap-4">
            {/* Max Test Cases */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Max Test Cases
              </label>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Total across all acceptance criteria
              </p>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_test_count: Math.max(10, config.max_test_count - 10) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  −
                </button>
                <input
                  type="number"
                  min={10}
                  max={200}
                  step={10}
                  value={config.max_test_count}
                  onChange={(e) => {
                    const v = Math.min(200, Math.max(10, Number(e.target.value) || 10));
                    onConfigChange({ ...config, max_test_count: v });
                  }}
                  className="w-16 text-center text-sm font-semibold rounded-lg border border-border bg-background py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_test_count: Math.min(200, config.max_test_count + 10) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  +
                </button>
                <span className="text-[10px] text-muted-foreground whitespace-nowrap">10 – 200</span>
              </div>
            </div>

            {/* Max per AC */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Max Tests per Acceptance Critera
              </label>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Per acceptance criterion limit
              </p>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_per_ac: Math.max(3, config.max_per_ac - 1) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  −
                </button>
                <input
                  type="number"
                  min={3}
                  max={15}
                  step={1}
                  value={config.max_per_ac}
                  onChange={(e) => {
                    const v = Math.min(15, Math.max(3, Number(e.target.value) || 3));
                    onConfigChange({ ...config, max_per_ac: v });
                  }}
                  className="w-16 text-center text-sm font-semibold rounded-lg border border-border bg-background py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_per_ac: Math.min(15, config.max_per_ac + 1) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  +
                </button>
                <span className="text-[10px] text-muted-foreground whitespace-nowrap">3 – 15</span>
              </div>
            </div>

            {/* Test Layers */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Test Layers
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_LAYERS.map((layer) => (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => toggleLayer(layer)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.layers.includes(layer)
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {layer}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="border-t border-border/60" />

          {/* Row 2: Test Types | NF Sub-types (conditional) | Execution Tags — 3 columns */}
          <div className="grid grid-cols-3 gap-4">
            {/* Test Types */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Test Types
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TEST_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => toggleTestType(type)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.test_types.includes(type)
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            {/* Non-Functional Sub-types — only when NF is selected */}
            {showNfSubtypes && (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                  Non-Functional Types
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_NF_SUBTYPES.map((subtype) => (
                    <button
                      key={subtype}
                      type="button"
                      onClick={() => toggleNfSubtype(subtype)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                        config.nf_subtypes.includes(subtype)
                          ? "bg-orange-500 text-white border-orange-500 shadow-sm"
                          : "bg-background text-muted-foreground border-border hover:border-orange-400 hover:text-foreground",
                      )}
                    >
                      {subtype}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Execution Tags */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Execution Tags
              </label>
              <p className="text-[10px] text-muted-foreground">CI gates, regression runs, etc.</p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_EXECUTION_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleExecutionTag(tag)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.execution_tags.includes(tag)
                        ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-teal-400 hover:text-foreground",
                    )}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          </div>

        </div>
      )}

      {/* Generate button */}
      <Button
        className="w-full"
        size="lg"
        disabled={selectedStories.size === 0 || totalSelectedACs === 0 || disabled}
        onClick={handleGenerate}
      >
        Generate Test Cases from {selectedStories.size} User {selectedStories.size === 1 ? "Story" : "Stories"} ({totalSelectedACs} ACs)
      </Button>
    </div>
  );
}
