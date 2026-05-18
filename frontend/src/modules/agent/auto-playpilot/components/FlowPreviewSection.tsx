/**
 * FlowPreviewSection — shared opt-in card for configuring the Test Flow
 * Preview (Playwright walk against `appUrl`). Used by both ConfigForm and
 * PipelineConfigForm. All values live under `ProjectConfig.flowPreview`.
 *
 * Cost ceilings (max tests / max steps / max LLM calls) are exposed because
 * the walk is LLM-driven per step — without caps, a 50-step × 20-test suite
 * would burn a lot of tokens.
 */

"use client";

import { Film, Video, Square, Activity, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlowPreviewConfig } from "../types";

interface FlowPreviewSectionProps {
  value: FlowPreviewConfig;
  onChange: (patch: Partial<FlowPreviewConfig>) => void;
  disabled?: boolean;
}

export function FlowPreviewSection({ value, onChange, disabled }: FlowPreviewSectionProps) {
  const enabled = value.enabled === true;

  return (
    <div className="pt-4 border-t border-border space-y-4">
      {/* Header + master toggle */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors",
              enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
            )}
          >
            <Film className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-medium">Flow Preview</p>
              {enabled && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                  Playwright walk
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Walk each test case against the live URL, capture per-step screenshots and a step
              timeline. Available in the report as a third tab.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={disabled}
          onClick={() => onChange({ enabled: !enabled })}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed",
            enabled ? "bg-primary" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform duration-200",
              enabled ? "translate-x-5" : "translate-x-0",
            )}
          />
        </button>
      </div>

      {enabled && (
        <div className="space-y-4">
          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <ToggleRow
              icon={<Sparkles className="w-3.5 h-3.5" />}
              label="Auto-start after generation"
              hint="Kick off preview as soon as the report opens"
              checked={value.autoStart !== false}
              onChange={(v) => onChange({ autoStart: v })}
              disabled={disabled}
            />
            <ToggleRow
              icon={<Square className="w-3.5 h-3.5" />}
              label="Highlight locators"
              hint="Draw a red box on the targeted element"
              checked={value.highlightLocators !== false}
              onChange={(v) => onChange({ highlightLocators: v })}
              disabled={disabled}
            />
            <ToggleRow
              icon={<Video className="w-3.5 h-3.5" />}
              label="Record video"
              hint="Save a .webm per test (larger artifacts)"
              checked={value.recordVideo === true}
              onChange={(v) => onChange({ recordVideo: v })}
              disabled={disabled}
            />
            <ToggleRow
              icon={<Activity className="w-3.5 h-3.5" />}
              label="Capture app signals"
              hint="Network requests + console errors during the walk"
              checked={value.captureAppSignals === true}
              onChange={(v) => onChange({ captureAppSignals: v })}
              disabled={disabled}
            />
            <ToggleRow
              icon={<Sparkles className="w-3.5 h-3.5" />}
              label="LLM narrative per test"
              hint="Generate a 2-4 sentence plain-English summary"
              checked={value.generateNarrative !== false}
              onChange={(v) => onChange({ generateNarrative: v })}
              disabled={disabled}
            />
            <ToggleRow
              icon={<Sparkles className="w-3.5 h-3.5" />}
              label="Auto-login before each test"
              hint="Best-effort login using locator-validator creds. Leave OFF for tests that need a logged-out start (e.g. required-field validation)."
              checked={value.autoLogin === true}
              onChange={(v) => onChange({ autoLogin: v })}
              disabled={disabled}
            />
          </div>

          {/* Browser + viewport + ceilings */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                Browser
              </label>
              <select
                value={value.browser ?? "chromium"}
                onChange={(e) =>
                  onChange({ browser: e.target.value as FlowPreviewConfig["browser"] })
                }
                disabled={disabled}
                className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                <option value="chromium">Chromium</option>
                <option value="firefox">Firefox</option>
                <option value="webkit">WebKit</option>
              </select>
            </div>
            <NumInput
              label="Max tests"
              value={value.maxTests ?? 10}
              min={1}
              max={50}
              onChange={(n) => onChange({ maxTests: n })}
              disabled={disabled}
            />
            <NumInput
              label="Max steps/test"
              value={value.maxStepsPerTest ?? 25}
              min={1}
              max={100}
              onChange={(n) => onChange({ maxStepsPerTest: n })}
              disabled={disabled}
            />
            <NumInput
              label="Max LLM calls"
              value={value.maxLlmCalls ?? 100}
              min={1}
              max={1000}
              onChange={(n) => onChange({ maxLlmCalls: n })}
              disabled={disabled}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ToggleRow({
  icon,
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className={cn(
        "flex items-start gap-2 text-left rounded-md border p-2.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
        checked
          ? "border-primary/40 bg-primary/5"
          : "border-border bg-background hover:bg-muted/40",
      )}
    >
      <div
        className={cn(
          "w-4 h-4 rounded border flex items-center justify-center mt-0.5 shrink-0",
          checked ? "bg-primary border-primary text-primary-foreground" : "border-border",
        )}
      >
        {checked && icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-foreground">{label}</div>
        {hint && <div className="text-[10px] text-muted-foreground mt-0.5">{hint}</div>}
      </div>
    </button>
  );
}

function NumInput({
  label,
  value,
  onChange,
  min,
  max,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
        {label}
      </label>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = parseInt(e.target.value, 10);
          if (Number.isFinite(n)) onChange(n);
        }}
        disabled={disabled}
        className="w-full h-9 rounded-md border border-border bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/50"
      />
    </div>
  );
}
