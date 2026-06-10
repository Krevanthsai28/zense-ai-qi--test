"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, FileUp, Globe, Layers, Loader2, Play, Terminal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { captureHar } from "../../services/perf-xi.service";
import type { HarCaptureResult, ScriptAutomationConfig, ScriptInputKind, ScriptTool } from "../../types";

interface ScriptInputPanelProps {
  onBack: () => void;
  onRun: (config: ScriptAutomationConfig) => void;
}

interface InputKindDef {
  id: ScriptInputKind;
  title: string;
  description: string;
  Icon: typeof Globe;
  hint: string;
  /** File-input accept attribute value */
  accept: string;
}

const INPUT_KINDS: InputKindDef[] = [
  {
    id: "webapp",
    title: "Web App",
    description: "HTTP-level web flow (transaction journey JSON)",
    Icon: Globe,
    hint: ".json",
    accept: ".json,application/json",
  },
  {
    id: "api",
    title: "API",
    description: "REST / Postman / OpenAPI / Swagger",
    Icon: Terminal,
    hint: ".json  .xml  .xlsx  .csv  .yaml  .yml",
    accept:
      ".json,.xml,.xlsx,.csv,.yaml,.yml,application/json,text/xml,application/xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/yaml",
  },
  {
    id: "ui",
    title: "UI Flow",
    description: "Real-browser journey step definition",
    Icon: Layers,
    hint: ".json",
    accept: ".json,application/json",
  },
];

const TOOLS: Array<{ id: ScriptTool; label: string; description: string }> = [
  { id: "jmeter",   label: "JMeter",    description: "Apache JMeter .jmx" },
  { id: "k6",       label: "k6",        description: "Grafana k6 .js" },
  { id: "gatling",  label: "Gatling",   description: "Gatling Scala simulation" },
  { id: "locust",   label: "Locust",    description: "Locust Python file" },
];

export function ScriptInputPanel({ onBack, onRun }: ScriptInputPanelProps) {
  const [journeyId, setJourneyId]     = useState("");
  const [inputKind, setInputKind]     = useState<ScriptInputKind>("api");
  const [tool, setTool]               = useState<ScriptTool>("jmeter");
  const [file, setFile]               = useState<File | undefined>();
  const [filePath, setFilePath]       = useState<string | undefined>();
  const [fileError, setFileError]     = useState<string>("");
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Optional fields
  const [testDataFile, setTestDataFile] = useState<File | undefined>();
  const [testDataError, setTestDataError] = useState<string>("");
  const testDataInputRef = useRef<HTMLInputElement>(null);
  const [baseUrl, setBaseUrl] = useState<string>("");

  // HAR capture / upload state (WebApp only)
  const [harMode, setHarMode]         = useState<"upload" | "capture">("upload");
  const [harFile, setHarFile]         = useState<File | undefined>();
  const [harError, setHarError]       = useState<string>("");
  const harFileInputRef               = useRef<HTMLInputElement>(null);
  const [captureAppUrl, setCaptureAppUrl]   = useState<string>("");
  const [captureUsername, setCaptureUsername] = useState<string>("");
  const [capturePassword, setCapturePassword] = useState<string>("");
  const [captureStatus, setCaptureStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [captureResult, setCaptureResult] = useState<HarCaptureResult | null>(null);
  const [captureError, setCaptureError]   = useState<string>("");

  const currentKindDef = INPUT_KINDS.find((k) => k.id === inputKind)!;

  // Clear selected file and error when input_kind changes
  useEffect(() => {
    setFile(undefined);
    setFilePath(undefined);
    setFileError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Reset HAR state when switching away from webapp
    if (inputKind !== "webapp") {
      setHarFile(undefined);
      setHarError("");
      setCaptureStatus("idle");
      setCaptureResult(null);
      setCaptureError("");
      if (harFileInputRef.current) harFileInputRef.current.value = "";
    }
  }, [inputKind]);

  const validateFileExtension = (fileName: string): boolean => {
    const ext = "." + fileName.split(".").pop()?.toLowerCase();
    const allowed = currentKindDef.accept.split(",").filter((s) => s.startsWith("."));
    return allowed.length === 0 || allowed.includes(ext);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!validateFileExtension(selected.name)) {
      setFileError(`Not allowed for ${currentKindDef.title}. Accepted: ${currentKindDef.hint}`);
      setFile(undefined);
      e.target.value = "";
      return;
    }
    setFileError("");
    setFile(selected);
  };

  const handleRemoveFile = () => {
    setFile(undefined);
    setFilePath(undefined);
    setFileError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // HAR upload handler
  const handleHarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    const ext = selected.name.split(".").pop()?.toLowerCase();
    if (ext !== "har") {
      setHarError("Only .har files are accepted.");
      setHarFile(undefined);
      e.target.value = "";
      return;
    }
    setHarError("");
    setHarFile(selected);
    setCaptureResult(null); // clear any previous capture result
  };

  const handleRemoveHar = () => {
    setHarFile(undefined);
    setHarError("");
    if (harFileInputRef.current) harFileInputRef.current.value = "";
  };

  // HAR capture via Playwright on the backend
  const handleCaptureHar = async () => {
    if (!journeyId.trim() || !captureAppUrl.trim()) return;
    // Normalize URL — add https:// if no protocol supplied
    const normalizedUrl = captureAppUrl.trim().startsWith("http")
      ? captureAppUrl.trim()
      : "https://" + captureAppUrl.trim();
    setCaptureStatus("running");
    setCaptureError("");
    setCaptureResult(null);
    try {
      const result = await captureHar({
        journeyId: journeyId.trim(),
        appUrl: normalizedUrl,
        username: captureUsername.trim() || undefined,
        password: capturePassword || undefined,
      });
      setCaptureResult(result);
      setCaptureStatus("done");
    } catch (err) {
      setCaptureStatus("error");
      setCaptureError(err instanceof Error ? err.message : "HAR capture failed");
    }
  };

  const canRun = (filePathMode ? (!!filePath && !fileError) : (!!file && !fileError)) && journeyId.trim().length > 0;

  const handleTestDataChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    const ext = selected.name.split(".").pop()?.toLowerCase();
    if (ext !== "csv") {
      setTestDataError("Only .csv files are accepted.");
      setTestDataFile(undefined);
      e.target.value = "";
      return;
    }
    setTestDataError("");
    setTestDataFile(selected);
  };

  const handleRemoveTestData = () => {
    setTestDataFile(undefined);
    setTestDataError("");
    if (testDataInputRef.current) testDataInputRef.current.value = "";
  };

  const handleRun = () => {
    const optional = {
      testDataFile: testDataFile,
      baseUrl: baseUrl.trim() || undefined,
      harFile: inputKind === "webapp" ? harFile : undefined,
    };
    if (filePathMode && filePath) {
      onRun({
        journeyId: journeyId.trim(),
        inputKind,
        inputFilePath: filePath,
        tool,
        ...optional,
      });
    } else if (file) {
      onRun({
        journeyId: journeyId.trim(),
        inputKind,
        inputFile: file,
        tool,
        ...optional,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Script Automation</h2>
          <p className="text-sm text-muted-foreground">
            Convert a journey definition into a tool-specific performance script bundle.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Back
          </Button>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-5">
        {/* Journey ID */}
        <div className="space-y-1.5">
          <Label htmlFor="journey-id">Journey ID</Label>
          <Input
            id="journey-id"
            placeholder="e.g. CHECKOUT_FLOW"
            value={journeyId}
            onChange={(e) => setJourneyId(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            A short identifier used for the workspace folder and round numbering.
          </p>
        </div>

        {/* Input kind */}
        <div className="space-y-2">
          <Label>Input kind</Label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {INPUT_KINDS.map(({ id, title, description, Icon, hint }) => (
              <button
                key={id}
                type="button"
                onClick={() => setInputKind(id)}
                className={`text-left rounded-lg border p-3 transition-all ${
                  inputKind === id
                    ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20"
                    : "hover:border-pink-500/50"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Icon
                    className={`w-4 h-4 ${
                      inputKind === id ? "text-pink-600" : "text-muted-foreground"
                    }`}
                  />
                  <span className="font-medium text-sm">{title}</span>
                </div>
                <p className="text-xs text-muted-foreground">{description}</p>
                <p className="text-[10px] text-muted-foreground mt-1 font-mono">{hint}</p>
              </button>
            ))}
          </div>
        </div>

        {/* File upload */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Journey file</Label>
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} />
          </div>
          {filePathMode ? (
            <div className="space-y-3">
              <FilePathInput
                onPathCollected={(p) => {
                  if (!validateFileExtension(p)) {
                    setFileError(`Not allowed for ${currentKindDef.title}. Accepted: ${currentKindDef.hint}`);
                    return;
                  }
                  setFileError("");
                  setFilePath(p);
                }}
                placeholder={`/path/to/journey.${currentKindDef.hint.trim().split(/\s+/)[0].replace('.', '')}`}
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
                    onClick={handleRemoveFile}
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
                    onClick={handleRemoveFile}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full rounded-lg border-2 border-dashed transition-colors py-8 flex flex-col items-center gap-2 ${
                    fileError
                      ? "border-destructive/50 bg-destructive/5"
                      : "border-border hover:border-pink-500/50 hover:bg-muted/30"
                  }`}
                >
                  <FileUp className="w-6 h-6 text-muted-foreground" />
                  <span className="text-sm font-medium">Click to upload journey file</span>
                  <span className="text-xs text-muted-foreground font-mono">
                    {currentKindDef.hint}
                  </span>
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept={currentKindDef.accept}
                onChange={handleFileChange}
              />
            </>
          )}
          {fileError && (
            <p className="text-xs text-destructive">{fileError}</p>
          )}
        </div>

        {/* Base URL (optional) */}
        <div className="space-y-1.5">
          <Label htmlFor="base-url">
            Base URL
            <span className="ml-1.5 text-xs text-muted-foreground font-normal">(optional)</span>
          </Label>
          <Input
            id="base-url"
            placeholder="e.g. https://app.example.com"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Base URL of the application under test. Used to parameterise host in the generated script.
          </p>
        </div>

        {/* HAR Traffic Capture (WebApp only) */}
        {inputKind === "webapp" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>
                Traffic Capture
                <span className="ml-1.5 text-xs text-muted-foreground font-normal">(optional · WebApp only)</span>
              </Label>
              {/* Mode toggle */}
              <div className="flex rounded-md border overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setHarMode("upload")}
                  className={`px-3 py-1 transition-colors ${harMode === "upload" ? "bg-pink-600 text-white" : "hover:bg-muted/50"}`}
                >
                  Upload HAR
                </button>
                <button
                  type="button"
                  onClick={() => setHarMode("capture")}
                  className={`px-3 py-1 transition-colors ${harMode === "capture" ? "bg-pink-600 text-white" : "hover:bg-muted/50"}`}
                >
                  Auto-Capture
                </button>
              </div>
            </div>

            {harMode === "upload" ? (
              /* ── Upload mode ──────────────────────────────────────────────── */
              <>
                {harFile ? (
                  <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm truncate">{harFile.name}</p>
                        <p className="text-xs text-muted-foreground">{(harFile.size / 1024).toFixed(1)} KB</p>
                      </div>
                    </div>
                    <button type="button" onClick={handleRemoveHar} className="text-muted-foreground hover:text-foreground">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => harFileInputRef.current?.click()}
                    className={`w-full rounded-lg border-2 border-dashed transition-colors py-6 flex flex-col items-center gap-2 ${
                      harError ? "border-destructive/50 bg-destructive/5" : "border-border hover:border-pink-500/50 hover:bg-muted/30"
                    }`}
                  >
                    <FileUp className="w-5 h-5 text-muted-foreground" />
                    <span className="text-sm font-medium">Click to upload .har file</span>
                    <span className="text-xs text-muted-foreground">Export from Chrome DevTools → Network → Export HAR</span>
                  </button>
                )}
                <input ref={harFileInputRef} type="file" className="hidden" accept=".har,application/json" onChange={handleHarFileChange} />
                {harError && <p className="text-xs text-destructive">{harError}</p>}
                <p className="text-xs text-muted-foreground">
                  A recorded .har file anchors Agent 2&apos;s body parameters and headers to real traffic — eliminating hallucination.
                </p>
              </>
            ) : (
              /* ── Auto-capture mode ────────────────────────────────────────── */
              <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="capture-app-url" className="text-xs">App URL <span className="text-destructive">*</span></Label>
                  <Input
                    id="capture-app-url"
                    placeholder="https://app.example.com"
                    value={captureAppUrl}
                    onChange={(e) => setCaptureAppUrl(e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="capture-username" className="text-xs">Username</Label>
                    <Input
                      id="capture-username"
                      placeholder="su"
                      value={captureUsername}
                      onChange={(e) => setCaptureUsername(e.target.value)}
                      autoComplete="off"
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="capture-password" className="text-xs">Password</Label>
                    <Input
                      id="capture-password"
                      type="password"
                      placeholder="••••"
                      value={capturePassword}
                      onChange={(e) => setCapturePassword(e.target.value)}
                      autoComplete="new-password"
                      className="h-8 text-sm"
                    />
                  </div>
                </div>

                {captureStatus === "done" && captureResult ? (
                  <div className="flex items-center gap-2 rounded-md border border-green-500/30 bg-green-50/30 dark:bg-green-950/20 px-3 py-2 text-sm text-green-700 dark:text-green-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Captured <strong>{captureResult.entry_count}</strong> entries — auto-loaded by Agent 2.
                    </span>
                  </div>
                ) : captureStatus === "error" ? (
                  <p className="text-xs text-destructive">{captureError}</p>
                ) : null}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={captureStatus === "running" || !captureAppUrl.trim() || !journeyId.trim()}
                  onClick={handleCaptureHar}
                  className="w-full border-pink-500/50 hover:border-pink-500 text-pink-600 hover:text-pink-700"
                >
                  {captureStatus === "running" ? (
                    <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Capturing…</>
                  ) : (
                    <>Capture HAR</>
                  )}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Launches headless Chromium on the server, navigates to the app URL, performs login if credentials are supplied, and records all HTTP traffic into the journey workspace. Agent 2 picks it up automatically.
                </p>
              </div>
            )}
          </div>
        )}
        <div className="space-y-2">
          <Label>
            Test Data
            <span className="ml-1.5 text-xs text-muted-foreground font-normal">(optional · .csv only)</span>
          </Label>
          {testDataFile ? (
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm truncate">{testDataFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(testDataFile.size / 1024).toFixed(1)} KB
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemoveTestData}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => testDataInputRef.current?.click()}
              className={`w-full rounded-lg border-2 border-dashed transition-colors py-6 flex flex-col items-center gap-2 ${
                testDataError
                  ? "border-destructive/50 bg-destructive/5"
                  : "border-border hover:border-pink-500/50 hover:bg-muted/30"
              }`}
            >
              <FileUp className="w-5 h-5 text-muted-foreground" />
              <span className="text-sm font-medium">Click to upload test data</span>
              <span className="text-xs text-muted-foreground font-mono">.csv</span>
            </button>
          )}
          <input
            ref={testDataInputRef}
            type="file"
            className="hidden"
            accept=".csv,text/csv"
            onChange={handleTestDataChange}
          />
          {testDataError && (
            <p className="text-xs text-destructive">{testDataError}</p>
          )}
        </div>

        {/* Target tool */}
        <div className="space-y-2">
          <Label>Target tool</Label>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                className={`text-left rounded-lg border p-3 transition-all ${
                  tool === t.id
                    ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20"
                    : "hover:border-pink-500/50"
                }`}
              >
                <div className="font-medium text-sm">{t.label}</div>
                <p className="text-[10px] text-muted-foreground">{t.description}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end pt-1">
          <Button
            disabled={!canRun}
            onClick={handleRun}
            className="bg-pink-600 hover:bg-pink-700 text-white"
          >
            <Play className="w-3.5 h-3.5 mr-1.5" />
            Generate Script Logic
          </Button>
        </div>
      </div>
    </div>
  );
}
