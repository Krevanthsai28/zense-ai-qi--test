"use client";

import { useState } from "react";
import { Plus, X, Globe, Monitor, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AccessibilityInput, WcagLevel, ScanMode } from "../types";
import { WCAG_LEVEL_LABELS } from "../types";

interface ConfigPanelProps {
  form: AccessibilityInput;
  onChange: (form: AccessibilityInput) => void;
  onContinue: () => void;
}

function TagInput({
  label,
  placeholder,
  values,
  onChange,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const trimmed = draft.trim();
    if (trimmed && !values.includes(trimmed)) {
      onChange([...values, trimmed]);
    }
    setDraft("");
  };

  const remove = (i: number) => onChange(values.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <Plus className="w-3.5 h-3.5" />
        </Button>
      </div>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {values.map((v, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 text-xs bg-muted rounded-full px-2.5 py-0.5"
            >
              {v}
              <button type="button" onClick={() => remove(i)} className="transition-colors">
                <X className="w-3 h-3 text-muted-foreground hover:text-destructive" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function SectionCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Icon className="w-5 h-5 text-orange-500" />
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}

export function ConfigPanel({ form, onChange, onContinue }: ConfigPanelProps) {
  const set = <K extends keyof AccessibilityInput>(key: K, value: AccessibilityInput[K]) =>
    onChange({ ...form, [key]: value });

  const canContinue = form.websiteUrl.trim().length > 0 && form.projectName.trim().length > 0;

  return (
    <div className="space-y-6">
      {/* Website Details */}
      <SectionCard title="Website Details" icon={Globe}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="websiteUrl">Website URL *</Label>
            <Input
              id="websiteUrl"
              placeholder="https://example.com"
              value={form.websiteUrl}
              onChange={(e) => set("websiteUrl", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Base URL of the website to audit</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="projectName">Project Name *</Label>
            <Input
              id="projectName"
              placeholder="My Website Audit"
              value={form.projectName}
              onChange={(e) => set("projectName", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Used for report storage and identification</p>
          </div>
        </div>
      </SectionCard>

      {/* WCAG Configuration */}
      <SectionCard title="WCAG Configuration" icon={Settings2}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="wcagLevel">WCAG Conformance Level</Label>
            <Select
              value={form.wcagLevel}
              onValueChange={(v) => set("wcagLevel", v as WcagLevel)}
            >
              <SelectTrigger id="wcagLevel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(WCAG_LEVEL_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              AA is recommended for most compliance requirements
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="scanMode">Scan Mode</Label>
            <Select
              value={form.scanMode}
              onValueChange={(v) => set("scanMode", v as ScanMode)}
            >
              <SelectTrigger id="scanMode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="single">Single Page</SelectItem>
                <SelectItem value="crawl">Multi-Page Crawl</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {form.scanMode === "crawl"
                ? "Automatically discover and audit linked pages"
                : "Audit only the specified URL"}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="space-y-0.5">
            <Label htmlFor="bestPractices">Include Best Practices</Label>
            <p className="text-xs text-muted-foreground">
              Check for additional accessibility best practices beyond WCAG
            </p>
          </div>
          <Switch
            id="bestPractices"
            checked={form.includeBestPractices}
            onCheckedChange={(v: boolean) => set("includeBestPractices", v)}
          />
        </div>
      </SectionCard>

      {/* Scan Settings */}
      <SectionCard title="Scan Settings" icon={Monitor}>
        {form.scanMode === "crawl" && (
          <>
            <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-gradient-to-r from-violet-500/10 to-purple-500/10 border border-violet-500/20">
              <div className="space-y-0.5">
                <Label htmlFor="useAICrawl" className="flex items-center gap-2">
                  <span className="text-violet-500">✨</span>
                  AI-Powered Crawl
                </Label>
                <p className="text-xs text-muted-foreground">
                  Use Playwright MCP + AI to intelligently discover pages, navigation menus, and dynamic content
                </p>
              </div>
              <Switch
                id="useAICrawl"
                checked={form.useAICrawl}
                onCheckedChange={(v: boolean) => set("useAICrawl", v)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crawlDepth">Crawl Depth</Label>
              <Select
                value={String(form.crawlDepth)}
                onValueChange={(v) => set("crawlDepth", parseInt(v))}
              >
                <SelectTrigger id="crawlDepth">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {d} level{d > 1 ? "s" : ""} deep
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                How many link levels to follow from the starting page
              </p>
            </div>

            <TagInput
              label="Specific Pages (Optional)"
              placeholder="/about, /contact"
              values={form.pagePaths}
              onChange={(v) => set("pagePaths", v)}
            />
          </>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="waitTime">Wait Time (ms)</Label>
            <Input
              id="waitTime"
              type="number"
              min={500}
              max={10000}
              value={form.waitTime}
              onChange={(e) => set("waitTime", parseInt(e.target.value) || 1500)}
            />
            <p className="text-xs text-muted-foreground">Time to wait for dynamic content</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="viewportWidth">Viewport Width</Label>
            <Input
              id="viewportWidth"
              type="number"
              min={320}
              max={2560}
              value={form.viewportWidth}
              onChange={(e) => set("viewportWidth", parseInt(e.target.value) || 1280)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="viewportHeight">Viewport Height</Label>
            <Input
              id="viewportHeight"
              type="number"
              min={480}
              max={1440}
              value={form.viewportHeight}
              onChange={(e) => set("viewportHeight", parseInt(e.target.value) || 720)}
            />
          </div>
        </div>
      </SectionCard>

      {/* Navigation */}
      <div className="flex justify-end pt-4">
        <Button
          onClick={onContinue}
          disabled={!canContinue}
          className="bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700"
        >
          Continue to Authentication
        </Button>
      </div>
    </div>
  );
}
