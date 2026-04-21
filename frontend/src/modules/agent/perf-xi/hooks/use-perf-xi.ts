"use client";

import { useCallback, useRef, useState } from "react";
import {
  generateScriptBundle,
  generateScriptLogic,
  runBrownfield,
  runGreenfield,
} from "../services/perf-xi.service";
import type {
  BrownfieldConfig,
  BrownfieldResult,
  GreenfieldConfig,
  GreenfieldResult,
  PerfXiProgress,
  PerfXiStatus,
  ScriptAutomationConfig,
  ScriptAutomationResult,
  ScriptLogicPreview,
  ScriptTool,
} from "../types";

export interface UsePerfXiReturn {
  status: PerfXiStatus;
  progress: PerfXiProgress;
  error: string | null;

  greenfieldResult: GreenfieldResult | null;
  brownfieldResult: BrownfieldResult | null;
  scriptLogic: ScriptLogicPreview | null;
  scriptResult: ScriptAutomationResult | null;

  runGreenfieldFlow: (config: GreenfieldConfig) => Promise<void>;
  runBrownfieldFlow: (config: BrownfieldConfig) => Promise<void>;
  runScriptLogic: (config: ScriptAutomationConfig) => Promise<void>;
  runScriptBundle: (journeyId: string, tool: ScriptTool, approvedLogic: Record<string, unknown>, options?: { providerId?: string; model?: string; temperature?: number }) => Promise<void>;

  reset: () => void;
}

const GREENFIELD_STAGES: PerfXiProgress["stage"][] = [
  "Ingesting BRD",
  "Indexing chunks",
  "Extracting categories",
  "Detecting application pattern",
  "Building workload model",
  "Generating test strategy",
  "Producing explainability report",
];

const BROWNFIELD_STAGES = [
  "Loading traffic source",
  "Filtering bots",
  "Aggregating hourly TPS",
  "Computing endpoint stats",
  "Clustering personas",
];

const SCRIPT_LOGIC_STAGES = [
  "Parsing journey input",
  "Extracting steps",
  "Building script logic",
  "Rendering preview report",
];

const SCRIPT_BUNDLE_STAGES = [
  "Compiling script",
  "Generating credentials",
  "Packaging bundle",
];

function makeStageRunner(
  stages: string[],
  setProgress: (p: PerfXiProgress) => void,
) {
  let i = 0;
  const log: string[] = [];
  setProgress({ stage: stages[0] ?? "", percent: 5, log: [...log] });
  const interval = setInterval(() => {
    if (i < stages.length) {
      log.push(stages[i]);
      const percent = Math.min(95, Math.round(((i + 1) / stages.length) * 90) + 5);
      setProgress({ stage: stages[i], percent, log: [...log] });
      i++;
    }
  }, 1500);
  return interval;
}

export function usePerfXi(): UsePerfXiReturn {
  const [status, setStatus] = useState<PerfXiStatus>("idle");
  const [progress, setProgress] = useState<PerfXiProgress>({ stage: "", percent: 0, log: [] });
  const [error, setError] = useState<string | null>(null);

  const [greenfieldResult, setGreenfieldResult] = useState<GreenfieldResult | null>(null);
  const [brownfieldResult, setBrownfieldResult] = useState<BrownfieldResult | null>(null);
  const [scriptLogic, setScriptLogic] = useState<ScriptLogicPreview | null>(null);
  const [scriptResult, setScriptResult] = useState<ScriptAutomationResult | null>(null);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearInt = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const runGreenfieldFlow = useCallback(async (config: GreenfieldConfig) => {
    setError(null);
    setGreenfieldResult(null);
    setStatus("running");
    intervalRef.current = makeStageRunner(GREENFIELD_STAGES, setProgress);
    try {
      const result = await runGreenfield(config);
      clearInt();
      setProgress({ stage: "Complete", percent: 100, log: [...GREENFIELD_STAGES, "Complete"] });
      setGreenfieldResult(result);
      setStatus("complete");
    } catch (err) {
      clearInt();
      setError(err instanceof Error ? err.message : "Greenfield run failed");
      setStatus("error");
    }
  }, []);

  const runBrownfieldFlow = useCallback(async (config: BrownfieldConfig) => {
    setError(null);
    setBrownfieldResult(null);
    setStatus("running");
    intervalRef.current = makeStageRunner(BROWNFIELD_STAGES, setProgress);
    try {
      const result = await runBrownfield(config);
      clearInt();
      setProgress({ stage: "Complete", percent: 100, log: [...BROWNFIELD_STAGES, "Complete"] });
      setBrownfieldResult(result);
      setStatus("complete");
    } catch (err) {
      clearInt();
      setError(err instanceof Error ? err.message : "Brownfield analysis failed");
      setStatus("error");
    }
  }, []);

  const runScriptLogic = useCallback(async (config: ScriptAutomationConfig) => {
    setError(null);
    setScriptLogic(null);
    setScriptResult(null);
    setStatus("running");
    intervalRef.current = makeStageRunner(SCRIPT_LOGIC_STAGES, setProgress);
    try {
      const preview = await generateScriptLogic(config);
      clearInt();
      setProgress({ stage: "Awaiting approval", percent: 100, log: [...SCRIPT_LOGIC_STAGES, "Ready for review"] });
      setScriptLogic(preview);
      setStatus("awaiting-approval");
    } catch (err) {
      clearInt();
      setError(err instanceof Error ? err.message : "Script logic generation failed");
      setStatus("error");
    }
  }, []);

  const runScriptBundle = useCallback(async (
    journeyId: string,
    tool: ScriptTool,
    approvedLogic: Record<string, unknown>,
    options?: { providerId?: string; model?: string; temperature?: number },
  ) => {
    setError(null);
    setScriptResult(null);
    setStatus("running");
    intervalRef.current = makeStageRunner(SCRIPT_BUNDLE_STAGES, setProgress);
    try {
      const result = await generateScriptBundle(journeyId, tool, approvedLogic, options);
      clearInt();
      setProgress({ stage: "Complete", percent: 100, log: [...SCRIPT_BUNDLE_STAGES, "Complete"] });
      setScriptResult(result);
      setStatus("complete");
    } catch (err) {
      clearInt();
      setError(err instanceof Error ? err.message : "Script bundle generation failed");
      setStatus("error");
    }
  }, []);

  const reset = useCallback(() => {
    clearInt();
    setStatus("idle");
    setProgress({ stage: "", percent: 0, log: [] });
    setError(null);
    setGreenfieldResult(null);
    setBrownfieldResult(null);
    setScriptLogic(null);
    setScriptResult(null);
  }, []);

  return {
    status,
    progress,
    error,
    greenfieldResult,
    brownfieldResult,
    scriptLogic,
    scriptResult,
    runGreenfieldFlow,
    runBrownfieldFlow,
    runScriptLogic,
    runScriptBundle,
    reset,
  };
}
