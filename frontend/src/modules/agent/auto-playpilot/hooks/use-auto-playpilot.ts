"use client";

import { useCallback, useState, useRef } from "react";
import {
  saveConfig,
  generateProject,
} from "../services/auto-playpilot.service";
import type {
  GenerationResult,
  GenerationStatus,
  ProjectConfig,
} from "../types";

const DEFAULT_CONFIG: ProjectConfig = {
  mode: "framework",
  framework: "Playwright",
  language: "TypeScript",
  testTypes: ["Web UI"],
  reports: ["HTML"],
  llmTemperature: 1.0,
};

export interface ProgressState {
  stage: string;
  percent: number;
}

export interface UseAutoPlayPilotReturn {
  status: GenerationStatus;
  config: ProjectConfig;
  result: GenerationResult | null;
  error: string | null;
  progress: ProgressState;
  setConfig: (config: ProjectConfig) => void;
  run: (
    testCaseFiles: File[],
    testDataFiles: File[],
    apiDocFiles: File[],
    pipelineAgentId?: string,
  ) => Promise<void>;
  reset: () => void;
  cancel: () => void;
  setResult: (result: GenerationResult | null) => void;
}

// Simulated progress stages for generation (aligned with GenerationProgress component)
const GENERATION_STAGES = [
  { stage: "saving", percent: 5 },
  { stage: "extracting_locators", percent: 15 },
  { stage: "creating_structure", percent: 28 },
  { stage: "generating_utils", percent: 40 },
  { stage: "generating_pages", percent: 52 },
  { stage: "generating_tests", percent: 65 },
  { stage: "generating_fixtures", percent: 75 },
  { stage: "generating_docs", percent: 85 },
  { stage: "generating_pipeline", percent: 92 },
  { stage: "finalizing", percent: 98 },
];

export function useAutoPlayPilot(): UseAutoPlayPilotReturn {
  const [status, setStatus] = useState<GenerationStatus>("idle");
  const [config, setConfig] = useState<ProjectConfig>(DEFAULT_CONFIG);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const cancelledRef = useRef(false);
  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const startProgressSimulation = useCallback(() => {
    let stageIndex = 0;
    setProgress({ stage: "saving", percent: 0 });

    progressIntervalRef.current = setInterval(() => {
      if (cancelledRef.current) {
        if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
        return;
      }

      if (stageIndex < GENERATION_STAGES.length) {
        const { stage, percent } = GENERATION_STAGES[stageIndex];
        setProgress({ stage, percent });
        stageIndex++;
      }
    }, 800); // Update every 800ms
  }, []);

  const stopProgressSimulation = useCallback(() => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
  }, []);

  const run = useCallback(
    async (testCaseFiles: File[], testDataFiles: File[], apiDocFiles: File[], pipelineAgentId?: string) => {
      setError(null);
      setResult(null);
      cancelledRef.current = false;
      const runStartTime = Date.now();

      setConfig((currentConfig) => ({
        ...currentConfig,
        generationHasTestCases:
          testCaseFiles.length > 0 || (currentConfig.testCaseFilePaths?.length ?? 0) > 0,
      }));

      try {
        setStatus("saving");
        setProgress({ stage: "saving", percent: 0 });
        const saved = await saveConfig(config, testCaseFiles, testDataFiles, apiDocFiles);

        if (cancelledRef.current) return;

        setStatus("generating");
        setProgress({ stage: "validating", percent: 5 });
        
        // Start progress simulation
        startProgressSimulation();
        
        const generated = await generateProject(saved.configId, pipelineAgentId);

        if (cancelledRef.current) return;

        stopProgressSimulation();
        setProgress({ stage: "finalizing", percent: 100 });

        setResult({
          projectPath: generated.projectPath,
          filesCreated: generated.filesCreated,
          config: generated.config,
          validation: generated.validation,
          existingFrameworkMode: generated.existingFrameworkMode,
          bddMode: generated.bddMode,
          newTests: generated.newTests,
          skippedTestCases: generated.skippedTestCases,
          totalRequested: generated.totalRequested,
          automatedTitlesFound: generated.automatedTitlesFound,
          updatedFiles: generated.updatedFiles,
          reusedFiles: generated.reusedFiles,
          featureGroups: generated.featureGroups,
          frameworkReview: generated.frameworkReview,
          pomValidations: generated.pomValidations,
          _elapsedMs: Date.now() - runStartTime,
        });
        setStatus("complete");
      } catch (err: unknown) {
        stopProgressSimulation();
        if (!cancelledRef.current) {
          setError(err instanceof Error ? err.message : "Unknown error");
          setStatus("error");
        }
      }
    },
    [config, startProgressSimulation, stopProgressSimulation],
  );

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    stopProgressSimulation();
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
  }, [stopProgressSimulation]);

  const reset = useCallback(() => {
    cancelledRef.current = false;
    stopProgressSimulation();
    setStatus("idle");
    setConfig(DEFAULT_CONFIG);
    setResult(null);
    setError(null);
    setProgress({ stage: "", percent: 0 });
  }, [stopProgressSimulation]);

  // Used to load previous results from pipeline
  const loadResult = useCallback((res: GenerationResult | null) => {
    setResult(res);
    if (res) {
      setStatus("complete");
    }
  }, []);

  return { status, config, result, error, progress, setConfig, run, reset, cancel, setResult: loadResult };
}
