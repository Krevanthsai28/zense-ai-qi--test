"use client";

import { useRef, useState } from "react";
import { ArrowLeft, FileUp, Play, Plug, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  BrownfieldAnalysisSettings,
  BrownfieldApmConfig,
  BrownfieldApmTool,
  BrownfieldConfig,
  BrownfieldSourceType,
  JourneyConfig,
} from "../../types";

interface BrownfieldInputPanelProps {
  onBack: () => void;
  onRun: (config: BrownfieldConfig) => void;
}

const DEFAULT_SETTINGS: BrownfieldAnalysisSettings = {
  idle_timeout: 30,
  bot_filter: true,
  min_session: 2,
  persona_max_k: 6,
};

export function BrownfieldInputPanel({ onBack, onRun }: BrownfieldInputPanelProps) {
  const [sourceType, setSourceType] = useState<BrownfieldSourceType>("file");
  const [file, setFile] = useState<File | undefined>();
  const [filePath, setFilePath] = useState<string | undefined>();
  const [apm, setApm] = useState<BrownfieldApmConfig>({ tool: "elastic" });
  const [settings, setSettings] = useState<BrownfieldAnalysisSettings>(DEFAULT_SETTINGS);
  const [filePathMode, setFilePathMode] = useState(false);
  const [personaMode, setPersonaMode] = useState<"auto" | "manual">("auto");
  const [journeys, setJourneys] = useState<JourneyConfig[]>([
    { persona: "", steps: [], think_time_ms: 3000 },
  ]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canRun = sourceType === "file" ? (filePathMode ? !!filePath : !!file) : !!apm.tool;

  const handleRun = () => {
    const config: BrownfieldConfig = {
      sourceType,
      settings,
      personaMode,
      journeys: personaMode === "manual" ? journeys.filter((j) => j.persona.trim()) : undefined,
    };
    if (sourceType === "file" && filePathMode && filePath) {
      config.uploadFilePath = filePath;
    } else {
      config.uploadFile = sourceType === "file" ? file : undefined;
      config.apmConfig = sourceType === "apm" ? apm : undefined;
    }
    onRun(config);
  };

  const addJourney = () =>
    setJourneys((prev) => [...prev, { persona: "", steps: [], think_time_ms: 3000 }]);

  const removeJourney = (idx: number) =>
    setJourneys((prev) => prev.filter((_, i) => i !== idx));

  const updateJourney = (idx: number, patch: Partial<JourneyConfig>) =>
    setJourneys((prev) => prev.map((j, i) => (i === idx ? { ...j, ...patch } : j)));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Brownfield — Real Traffic</h2>
          <p className="text-sm text-muted-foreground">
            Pull data from APM tooling or upload a traffic log to fit a workload model.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Back
          </Button>
        </div>
      </div>

      {/* Source toggle */}
      <div className="rounded-xl border bg-card p-5 space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <SourceCard
            active={sourceType === "file"}
            onClick={() => setSourceType("file")}
            icon={<FileUp className="w-4 h-4" />}
            title="File upload"
            description="CSV, JSON or Nginx access log"
          />
          <SourceCard
            active={sourceType === "apm"}
            onClick={() => setSourceType("apm")}
            icon={<Plug className="w-4 h-4" />}
            title="Connect APM"
            description="Elastic, Datadog or Splunk"
          />
        </div>

        {sourceType === "file" ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Traffic log</Label>
              <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} />
            </div>
            {filePathMode ? (
              <div className="space-y-3">
                <FilePathInput
                  onPathCollected={(p) => setFilePath(p)}
                  placeholder="/path/to/traffic.csv"
                  buttonLabel="Add"
                />
                {filePath && (
                  <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                      <p className="text-sm truncate">{filePath.split("/").pop()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFilePath(undefined)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {file ? (
                  <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm truncate">{file.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {(file.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFile(undefined)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-lg border-2 border-dashed border-border hover:border-pink-500/50 hover:bg-muted/30 transition-colors py-8 flex flex-col items-center gap-2"
                  >
                    <FileUp className="w-6 h-6 text-muted-foreground" />
                    <span className="text-sm font-medium">Click to upload traffic log</span>
                    <span className="text-xs text-muted-foreground">CSV, JSON, LOG</span>
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.json,.log,.txt"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </>
            )}
          </div>
        ) : (
          <ApmConfigForm value={apm} onChange={setApm} />
        )}
      </div>

      {/* Analysis settings */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div>
          <h3 className="font-semibold text-sm">Analysis Settings</h3>
          <p className="text-xs text-muted-foreground">
            Tune sessionisation and persona clustering to your traffic.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <NumberField
            label="Idle timeout (minutes)"
            value={settings.idle_timeout}
            min={1}
            max={120}
            onChange={(v) => setSettings({ ...settings, idle_timeout: v })}
          />
          <NumberField
            label="Minimum session size"
            value={settings.min_session}
            min={1}
            max={50}
            onChange={(v) => setSettings({ ...settings, min_session: v })}
          />
          <NumberField
            label="Persona max k"
            value={settings.persona_max_k}
            min={2}
            max={20}
            onChange={(v) => setSettings({ ...settings, persona_max_k: v })}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg bg-muted/30 px-3 py-2">
            <div className="space-y-0.5">
              <Label htmlFor="bot-filter" className="text-sm">
                Filter bots
              </Label>
              <p className="text-xs text-muted-foreground">
                Drop user-agents matching common bot signatures
              </p>
            </div>
            <Switch
              id="bot-filter"
              checked={settings.bot_filter}
              onCheckedChange={(v) => setSettings({ ...settings, bot_filter: v })}
            />
          </div>
        </div>
      </div>

      {/* Persona detection mode */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div>
          <h3 className="font-semibold text-sm">Persona Detection</h3>
          <p className="text-xs text-muted-foreground">
            Choose how user personas are identified from the traffic data.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SourceCard
            active={personaMode === "auto"}
            onClick={() => setPersonaMode("auto")}
            icon={<span className="text-sm font-bold">K</span>}
            title="Auto-detect (K-Means)"
            description="Discover behaviour clusters automatically"
          />
          <SourceCard
            active={personaMode === "manual"}
            onClick={() => setPersonaMode("manual")}
            icon={<span className="text-sm font-bold">M</span>}
            title="Manual (define journeys)"
            description="Match sessions against named step sequences"
          />
        </div>

        {personaMode === "manual" && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Define one or more user journeys. Sessions are assigned to the first matching journey
              (subsequence match — steps don&apos;t need to be consecutive).
            </p>
            <div className="space-y-2">
              {journeys.map((j, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[1fr_2fr_6rem_2rem] gap-2 items-start rounded-lg border bg-muted/20 p-3"
                >
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Persona name
                    </Label>
                    <Input
                      value={j.persona}
                      placeholder="e.g. Checkout User"
                      className="h-7 text-xs"
                      onChange={(e) => updateJourney(idx, { persona: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Steps (comma-separated endpoints)
                    </Label>
                    <Input
                      value={j.steps.join(", ")}
                      placeholder="/home, /product/{id}, /cart"
                      className="h-7 text-xs font-mono"
                      onChange={(e) =>
                        updateJourney(idx, {
                          steps: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Think time (ms)
                    </Label>
                    <Input
                      type="number"
                      value={j.think_time_ms}
                      min={0}
                      max={60000}
                      className="h-7 text-xs"
                      onChange={(e) =>
                        updateJourney(idx, { think_time_ms: Number(e.target.value) })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeJourney(idx)}
                    className="mt-5 text-muted-foreground hover:text-rose-500 transition-colors"
                    disabled={journeys.length === 1}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addJourney}
              className="text-xs h-7"
            >
              <Plus className="w-3 h-3 mr-1" />
              Add journey
            </Button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end">
        <Button
          disabled={!canRun}
          onClick={handleRun}
          className="bg-pink-600 hover:bg-pink-700 text-white"
        >
          <Play className="w-3.5 h-3.5 mr-1.5" />
          Analyse Traffic
        </Button>
      </div>
    </div>
  );
}

function SourceCard({
  active,
  onClick,
  icon,
  title,
  description,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-lg border p-3 transition-all ${
        active
          ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20"
          : "hover:border-pink-500/50"
      }`}
    >
      <div className="flex items-center gap-2 mb-1">
        <span className={active ? "text-pink-600" : "text-muted-foreground"}>{icon}</span>
        <span className="font-medium text-sm">{title}</span>
      </div>
      <p className="text-xs text-muted-foreground">{description}</p>
    </button>
  );
}

function ApmConfigForm({
  value,
  onChange,
}: {
  value: BrownfieldApmConfig;
  onChange: (cfg: BrownfieldApmConfig) => void;
}) {
  const update = (patch: Partial<BrownfieldApmConfig>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label>APM tool</Label>
        <Select
          value={value.tool}
          onValueChange={(v) => update({ tool: v as BrownfieldApmTool })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="elastic">Elastic APM</SelectItem>
            <SelectItem value="datadog">Datadog</SelectItem>
            <SelectItem value="splunk">Splunk</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {value.tool === "elastic" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field
            label="Host"
            placeholder="https://elastic.internal:9200"
            value={value.host ?? ""}
            onChange={(v) => update({ host: v })}
          />
          <Field
            label="API key"
            type="password"
            value={value.api_key ?? ""}
            onChange={(v) => update({ api_key: v })}
          />
          <Field
            label="Index pattern"
            placeholder="apm-*-transaction"
            value={value.index_pattern ?? ""}
            onChange={(v) => update({ index_pattern: v })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Start"
              type="datetime-local"
              value={value.start_time ?? ""}
              onChange={(v) => update({ start_time: v })}
            />
            <Field
              label="End"
              type="datetime-local"
              value={value.end_time ?? ""}
              onChange={(v) => update({ end_time: v })}
            />
          </div>
        </div>
      )}

      {value.tool === "datadog" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field
            label="Site"
            placeholder="datadoghq.com"
            value={value.site ?? ""}
            onChange={(v) => update({ site: v })}
          />
          <Field
            label="API key"
            type="password"
            value={value.api_key ?? ""}
            onChange={(v) => update({ api_key: v })}
          />
          <Field
            label="App key"
            type="password"
            value={value.app_key ?? ""}
            onChange={(v) => update({ app_key: v })}
          />
          <Field
            label="Service"
            value={value.service ?? ""}
            onChange={(v) => update({ service: v })}
          />
        </div>
      )}

      {value.tool === "splunk" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field
            label="Host"
            placeholder="https://splunk.internal:8089"
            value={value.host ?? ""}
            onChange={(v) => update({ host: v })}
          />
          <Field
            label="Token"
            type="password"
            value={value.token ?? ""}
            onChange={(v) => update({ token: v })}
          />
          <Field
            label="Index"
            value={value.index ?? ""}
            onChange={(v) => update({ index: v })}
          />
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      />
    </div>
  );
}
