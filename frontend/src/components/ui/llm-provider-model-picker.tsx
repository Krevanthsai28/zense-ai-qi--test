"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { Sparkles, RefreshCw, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { LLMConfigWarning } from "./llm-config-warning";
import {
  getConfiguredLLMProviders,
  setGlobalLLMProvider,
  onConnectedLLMsChange,
} from "@/modules/integrations/services/integration.service";
import { getDefaultTemperature, getMaxTemperature } from "@/modules/integrations/data";
import { useLLMStatus } from "@/hooks/use-llm-status";

export interface LLMPickerValue {
  providerId: string;
  model: string;
  temperature: number;
}

interface Props {
  value: LLMPickerValue;
  onChange: (v: LLMPickerValue) => void;
  /** Tailwind classes to add to the root div */
  className?: string;
  /** When true, evaluation models are included alongside generation models.
   *  Use for contexts like KB upload where any capable model may be selected. */
  includeEvalModels?: boolean;
}

/**
 * Shared LLM provider + model + temperature picker used on every agent input screen.
 *
 * Behavior:
 *   0 providers configured → renders <LLMConfigWarning/>
 *   1 provider             → read-only "Using: <name>" label, model dropdown, temp slider
 *   2+ providers           → provider dropdown, model dropdown, temp slider
 */
export function LLMProviderModelPicker({ value, onChange, className = "", includeEvalModels = false }: Props) {
  // Re-read providers when the backend cache refreshes (e.g. after startup hydration).
  const [_tick, setTick] = useState(0);
  useEffect(() => onConnectedLLMsChange(() => setTick((t) => t + 1)), []);
  const providers = useMemo(() => getConfiguredLLMProviders({ includeEvalModels }), [_tick, includeEvalModels]);
  const { status: llmStatus, message: llmMessage, recheck } = useLLMStatus(value.providerId, value.model);

  // Auto-select the sole option(s) so the user isn't asked to pick from a
  // dropdown that has only one entry. Also handles the case where the
  // currently-selected model isn't in the new provider's catalog.
  // NOTE: must be declared before any early return to satisfy Rules of Hooks.
  const currentProvider = providers.find(p => p.providerId === value.providerId) ?? providers[0];
  useEffect(() => {
    if (providers.length === 0) return;
    const needsProvider = !value.providerId || !providers.some(p => p.providerId === value.providerId);
    const effectiveProvider = needsProvider ? providers[0] : currentProvider;
    if (!effectiveProvider) return;
    const models = effectiveProvider.availableModels;
    const modelOk = !!value.model && models.includes(value.model);
    const needsModel = !modelOk && models.length > 0;
    if (needsProvider || needsModel) {
      const nextModel = modelOk ? value.model : (effectiveProvider.defaultModel || models[0]);
      onChange({
        providerId: effectiveProvider.providerId,
        model: nextModel,
        temperature: getDefaultTemperature(nextModel, effectiveProvider.providerId),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers.length, value.providerId, value.model]);

  if (providers.length === 0) {
    return <LLMConfigWarning />;
  }

  const availableModels = currentProvider?.availableModels ?? [];
  const maxTemp = getMaxTemperature(value.model, value.providerId);

  const handleProviderChange = (providerId: string) => {
    const p = providers.find(x => x.providerId === providerId);
    if (!p) return;
    const model = p.availableModels[0] ?? value.model;
    // Set global LLM provider so all agents use this provider
    setGlobalLLMProvider(providerId);
    onChange({ providerId, model, temperature: getDefaultTemperature(model, providerId) });
  };

  const handleModelChange = (model: string) => {
    onChange({ ...value, model, temperature: getDefaultTemperature(model, value.providerId) });
  };

  const handleTempChange = (temperature: number) => {
    onChange({ ...value, temperature });
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Provider selector — shown only when 2+ providers configured */}
      {providers.length >= 2 ? (
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
            <Sparkles className="w-3 h-3" />
            LLM Provider
          </label>
          <select
            className="w-full rounded-lg border border-input dark:border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 shadow-sm"
            value={value.providerId}
            onChange={e => handleProviderChange(e.target.value)}
          >
            {providers.map(p => (
              <option key={p.providerId} value={p.providerId}>
                {p.providerName}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-muted/50 text-xs text-muted-foreground">
          <Sparkles className="w-3 h-3 text-primary" />
          <span>Using: <strong className="text-foreground">{currentProvider.providerName}</strong></span>
        </div>
      )}

      {/* Model selector — auto-collapse to label when only one model exists */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Model
        </label>
        {availableModels.length <= 1 ? (
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-muted/50 text-xs text-muted-foreground">
            <Sparkles className="w-3 h-3 text-primary" />
            <span>
              Using:{" "}
              <strong className="text-foreground">
                {availableModels[0] ?? value.model ?? "—"}
              </strong>
            </span>
          </div>
        ) : (
          <select
            className="w-full rounded-lg border border-input dark:border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 shadow-sm"
            value={value.model}
            onChange={e => handleModelChange(e.target.value)}
          >
            {availableModels.map(m => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        )}
      </div>

      {/* Temperature slider */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          Temperature: {value.temperature.toFixed(1)}
        </label>
        <input
          type="range"
          min={0}
          max={maxTemp}
          step={0.1}
          value={value.temperature}
          onChange={e => handleTempChange(Number(e.target.value))}
          className="w-full"
        />
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>0 — deterministic</span>
          <span>{maxTemp} — max</span>
        </div>
      </div>

      {/* LLM Status Indicator */}
      <div className="pt-2 border-t border-border overflow-hidden">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {llmStatus === "checking" && (
              <Loader2 className="w-3.5 h-3.5 text-muted-foreground animate-spin" />
            )}
            {llmStatus === "ok" && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            )}
            {llmStatus === "error" && (
              <XCircle className="w-3.5 h-3.5 text-red-500" />
            )}
            {llmStatus === "idle" && (
              <span className="w-2 h-2 rounded-full bg-muted-foreground/40" />
            )}
            <span
              className={`text-xs truncate ${
                llmStatus === "ok"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : llmStatus === "error"
                    ? "text-red-600 dark:text-red-400"
                    : "text-muted-foreground"
              }`}
              title={llmStatus === "idle" ? "Not checked" : llmMessage}
            >
              {llmStatus === "idle" ? "Not checked" : llmMessage}
            </span>
          </div>
          {llmStatus !== "checking" && (
            <button
              onClick={recheck}
              className="p-1 rounded-md hover:bg-muted transition-colors"
              title="Re-check connection"
            >
              <RefreshCw className="w-3 h-3 text-muted-foreground" />
            </button>
          )}
        </div>
        {llmStatus === "error" && (
          <p className="text-[10px] text-red-500/80 mt-1 leading-snug break-words">
            Check your API key and model name in Integrations settings.
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Build a default LLMPickerValue from the first configured provider.
 * Returns null if no providers are configured.
 */
export function getDefaultLLMPickerValue(): LLMPickerValue | null {
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;
  const p = providers[0];
  return {
    providerId: p.providerId,
    model: p.defaultModel,
    temperature: getDefaultTemperature(p.defaultModel, p.providerId),
  };
}
