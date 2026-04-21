"use client";

import { useState } from "react";
import {
  Gamepad2,
  FileJson,
  FileText,
  Image,
  ScrollText,
  Play,
  Upload,
  Settings2,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GameXiInput, Standard, Category } from "../types";

interface InputPanelProps {
  onRun: (input: GameXiInput) => void;
}

const STANDARDS: { id: Standard; label: string; desc: string }[] = [
  { id: "XAG", label: "Xbox Accessibility Guidelines", desc: "Microsoft XAG" },
  { id: "GAG", label: "Game Accessibility Guidelines", desc: "gameaccessibilityguidelines.com" },
  { id: "ESA", label: "IARC / ESA Metadata", desc: "Store listing metadata" },
];

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "visual", label: "Visual" },
  { id: "audio", label: "Audio" },
  { id: "motor", label: "Motor" },
  { id: "cognitive", label: "Cognitive" },
];

const PLATFORMS = ["xbox", "pc", "playstation", "switch"];

export function InputPanel({ onRun }: InputPanelProps) {
  const [gameTitle, setGameTitle] = useState("");
  const [platforms, setPlatforms] = useState<string[]>(["pc"]);
  const [gameGenre, setGameGenre] = useState("");
  const [featureDescription, setFeatureDescription] = useState("");
  const [configText, setConfigText] = useState("");
  const [metadataText, setMetadataText] = useState("");
  const [runtimeLogs, setRuntimeLogs] = useState("");
  const [enabledStandards, setEnabledStandards] = useState<Standard[]>(["XAG", "GAG", "ESA"]);
  const [enabledCategories, setEnabledCategories] = useState<Category[]>([
    "visual", "audio", "motor", "cognitive",
  ]);
  const [targetScore, setTargetScore] = useState(70);
  const [activeTab, setActiveTab] = useState<string>("features");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const toggleItem = <T extends string>(arr: T[], item: T, setter: (v: T[]) => void) => {
    setter(arr.includes(item) ? arr.filter((a) => a !== item) : [...arr, item]);
  };

  const handleSubmit = () => {
    let configFile: Record<string, unknown> | undefined;
    let metadataJson: Record<string, unknown> | undefined;

    try {
      if (configText.trim()) configFile = JSON.parse(configText);
    } catch {
      alert("Config JSON is invalid");
      return;
    }
    try {
      if (metadataText.trim()) metadataJson = JSON.parse(metadataText);
    } catch {
      alert("Metadata JSON is invalid");
      return;
    }

    const input: GameXiInput = {
      game_title: gameTitle || "Untitled Game",
      platforms,
      game_genre: gameGenre || undefined,
      input_sources: {
        feature_description: featureDescription || undefined,
        config_file: configFile,
        metadata_json: metadataJson,
        runtime_logs: runtimeLogs || undefined,
      },
      enabled_standards: enabledStandards,
      enabled_categories: enabledCategories,
      target_score: targetScore,
    };

    onRun(input);
  };

  const loadSample = () => {
    setGameTitle("EA Sports FC 25");
    setGameGenre("Sports Simulation");
    setPlatforms(["xbox", "pc", "playstation", "switch"]);
    setFeatureDescription(
      "EA Sports FC 25 is a football (soccer) simulation game featuring Career Mode, " +
      "Ultimate Team, Pro Clubs, and VOLTA Football. Key accessibility features include: " +
      "subtitle system for commentary and cutscenes, colorblind modes (protanopia, deuteranopia, tritanopia) " +
      "applied to team kit indicators and mini-map markers, full controller remapping, " +
      "two-button simple controls mode, trainer overlay with visual passing guides, " +
      "adjustable game speed (slow, normal, fast), auto-switching and auto-tackling assists. " +
      "No screen narration for menu navigation. No mono audio option. " +
      "HUD elements (stamina bars, radar, score overlay) have fixed size with no resize option. " +
      "Match commentary has no closed captions for ambient crowd sounds."
    );
    setConfigText(JSON.stringify({
      accessibility: {
        subtitles: true,
        colorblind_mode: "deuteranopia",
        text_size: "medium",
        input_remapping: true,
        two_button_mode: true,
        trainer_overlay: true,
        game_speed: ["slow", "normal", "fast"],
        auto_switching: true,
        auto_tackling: true,
        volume_controls: { commentary: 80, sfx: 100, crowd: 70, music: 60 },
        difficulty_options: ["beginner", "amateur", "semi-pro", "professional", "world-class", "legendary", "ultimate"],
        pause_anywhere: false,
        save_system: "auto",
      }
    }, null, 2));
    setMetadataText(JSON.stringify({
      visual: {
        subtitles: { available: true, customizable: false },
        colorblind: { available: true, types: ["protanopia", "deuteranopia", "tritanopia"] },
        hud_resize: { available: false },
      },
      audio: {
        volume_controls: { channels: ["commentary", "sfx", "crowd", "music"] },
        mono_audio: { available: false },
        closed_captions: { available: false },
      },
      motor: {
        remapping: { available: true, full: true },
        simplified_controls: { available: true, mode: "two_button" },
        difficulty: { adjustable: true, levels: 7 },
      },
      cognitive: {
        tutorials: { skippable: true, replayable: true },
        trainer: { available: true, visual_guides: true },
      },
    }, null, 2));
    setActiveTab("features");
  };

  const tabs = [
    { id: "features", label: "Features", icon: FileText },
    { id: "config", label: "Config JSON", icon: FileJson },
    { id: "metadata", label: "ESA Metadata", icon: ScrollText },
    { id: "screenshots", label: "Screenshots", icon: Image },
    { id: "logs", label: "Runtime Logs", icon: ScrollText },
  ];

  return (
    <div className="space-y-6">
      {/* Game Info */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Gamepad2 className="w-5 h-5" />
            Game Information
          </h2>
          <Button variant="ghost" size="sm" onClick={loadSample}>
            Load Sample
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Game Title *
            </label>
            <input
              type="text"
              value={gameTitle}
              onChange={(e) => setGameTitle(e.target.value)}
              placeholder="e.g., Galaxy Quest: Reborn"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Genre
            </label>
            <input
              type="text"
              value={gameGenre}
              onChange={(e) => setGameGenre(e.target.value)}
              placeholder="e.g., Action RPG, FPS, Platformer"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Platforms
            </label>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map((p) => (
                <button
                  key={p}
                  onClick={() => toggleItem(platforms, p, setPlatforms)}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    platforms.includes(p)
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background border-border hover:bg-muted"
                  }`}
                >
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Input Sources — tabbed */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <h2 className="text-lg font-semibold">Input Sources</h2>

        <div className="flex gap-1 border-b border-border pb-0">
          {tabs.map(({ id, label, icon: TabIcon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 transition-colors -mb-px ${
                activeTab === id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <TabIcon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-[200px]">
          {activeTab === "features" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Describe the game&apos;s accessibility features in plain text. This drives
                LLM-based test case generation.
              </p>
              <textarea
                value={featureDescription}
                onChange={(e) => setFeatureDescription(e.target.value)}
                rows={8}
                placeholder="Describe your game's accessibility features, UI systems, input methods, audio design..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
              />
            </div>
          )}

          {activeTab === "config" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Paste the game&apos;s accessibility config/settings JSON for deterministic
                validation.
              </p>
              <textarea
                value={configText}
                onChange={(e) => setConfigText(e.target.value)}
                rows={10}
                placeholder='{ "accessibility": { "subtitles": true, "colorblind_mode": "protanopia", ... } }'
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
              />
            </div>
          )}

          {activeTab === "metadata" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Paste the ESA/IARC accessibility metadata JSON for store listing validation.
              </p>
              <textarea
                value={metadataText}
                onChange={(e) => setMetadataText(e.target.value)}
                rows={10}
                placeholder='{ "visual": { "subtitles": { "available": true } }, "audio": { ... } }'
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
              />
            </div>
          )}

          {activeTab === "screenshots" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Screenshot-based CV analysis is stubbed for Phase 3. Upload will be
                available in a future release.
              </p>
              <div className="flex items-center justify-center h-32 rounded-lg border-2 border-dashed border-border text-muted-foreground">
                <div className="text-center">
                  <Upload className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">Coming in Phase 3</p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "logs" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Paste runtime or test execution logs for log-based signal analysis
                (Phase 3 — stub processing).
              </p>
              <textarea
                value={runtimeLogs}
                onChange={(e) => setRuntimeLogs(e.target.value)}
                rows={8}
                placeholder="Paste runtime logs here..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y"
              />
            </div>
          )}
        </div>
      </div>

      {/* Validation Config */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <h2 className="text-lg font-semibold">Validation Configuration</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Standards
            </label>
            <div className="space-y-2">
              {STANDARDS.map((s) => (
                <label key={s.id} className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabledStandards.includes(s.id)}
                    onChange={() => toggleItem(enabledStandards, s.id, setEnabledStandards)}
                    className="mt-0.5 rounded"
                  />
                  <div>
                    <span className="text-sm font-medium">{s.label}</span>
                    <p className="text-xs text-muted-foreground">{s.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Categories
            </label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => toggleItem(enabledCategories, c.id, setEnabledCategories)}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    enabledCategories.includes(c.id)
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background border-border hover:bg-muted"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Advanced Settings — collapsible */}
        <div className="border-t border-border pt-3">
          <button
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Advanced Settings
            <ChevronDown className={`w-3 h-3 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
          </button>
          {showAdvanced && (
            <div className="mt-3 space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Validation Strictness: {targetScore}%
              </label>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={targetScore}
                onChange={(e) => setTargetScore(Number(e.target.value))}
                className="w-full max-w-xs"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground max-w-xs">
                <span>Lenient</span>
                <span>Strict</span>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Controls how strictly rules are evaluated. Higher values require more compliance to score well.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex justify-end">
        <Button onClick={handleSubmit} className="gap-2" disabled={!gameTitle.trim()}>
          <Play className="w-4 h-4" />
          Run Validation
        </Button>
      </div>
    </div>
  );
}
