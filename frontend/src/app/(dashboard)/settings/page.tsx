"use client";

import { useState, useEffect } from "react";
import {
  Bot, Brain, Database, Save, Loader2, CheckCircle2,
  AlertTriangle, Sun, Moon, Monitor, Bell, BellOff,
  User, Mail, Shield, Sparkles, ChevronDown, Cpu,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useSector } from "@/modules/sector";
import { SECTORS } from "@/modules/sector";
import type { SectorId } from "@/modules/sector";
import {
  getConfiguredLLMProviders,
} from "@/modules/integrations/services/integration.service";
import {
  getRiaConfig,
  saveRiaConfig,
  getDefaultKBDomains,
  isRiaConfigured,
  type RiaConfig,
} from "@/modules/ria/services/ria-config.service";
import { useAuth } from "@/modules/auth/hooks/use-auth";
import { SystemPrerequisitesPanel } from "@/modules/system-health/components/SystemPrerequisitesPanel";

/* ── Collapsible Section ───────────────────────────────────────────────────── */
function CollapsibleSection({
  icon,
  iconBg,
  title,
  description,
  badge,
  defaultOpen = false,
  children,
}: {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  description: string;
  badge?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-3 px-6 py-4 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", iconBg)}>
            {icon}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground truncate">{description}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {badge}
          <ChevronDown
            className={cn(
              "w-5 h-5 text-muted-foreground transition-transform duration-200",
              open && "rotate-180"
            )}
          />
        </div>
      </button>
      <div
        className={cn(
          "grid transition-all duration-200 ease-in-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        )}
      >
        <div className="overflow-hidden">
          <div className="px-6 pb-6 pt-2 border-t border-border">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Theme / notification prefs (localStorage) ─────────────────────────────── */
const THEME_KEY = "zenseai_theme";
const NOTIF_KEY = "zenseai_notifications";

type ThemeMode = "light" | "dark" | "system";

function getTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  return (localStorage.getItem(THEME_KEY) as ThemeMode) || "system";
}
function setThemePref(mode: ThemeMode) {
  localStorage.setItem(THEME_KEY, mode);
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
  } else if (mode === "light") {
    root.classList.remove("dark");
  } else {
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }
}

function getNotifPref(): boolean {
  if (typeof window === "undefined") return true;
  const val = localStorage.getItem(NOTIF_KEY);
  return val !== "false";
}

export default function SettingsPage() {
  const { sector } = useSector();
  const { user } = useAuth();

  // ── ZenRia Config ──
  const [riaProvider, setRiaProvider] = useState("");
  const [riaModel, setRiaModel] = useState("");
  const [riaLightModel, setRiaLightModel] = useState("");
  const [riaKBDomains, setRiaKBDomains] = useState<string[]>([]);
  const [providers, setProviders] = useState<ReturnType<typeof getConfiguredLLMProviders>>([]);
  const [riaSaving, setRiaSaving] = useState(false);
  const [riaConfigured, setRiaConfigured] = useState(false);

  // ── Theme ──
  const [theme, setTheme] = useState<ThemeMode>("system");

  // ── Notifications ──
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);

  useEffect(() => {
    const p = getConfiguredLLMProviders();
    setProviders(p);

    void getRiaConfig().then((existing) => {
      if (existing) {
        setRiaProvider(existing.providerId);
        setRiaModel(existing.model);
        setRiaLightModel(existing.lightModel || "");
        setRiaKBDomains(existing.kbDomains);
      } else {
        setRiaKBDomains(getDefaultKBDomains(sector as SectorId | null));
        if (p.length > 0) {
          setRiaProvider(p[0].providerId);
          setRiaModel(p[0].defaultModel);
        }
      }
      setRiaConfigured(isRiaConfigured());
    });

    setTheme(getTheme());
    setNotificationsEnabled(getNotifPref());
  }, [sector]);

  const selectedProvider = providers.find((p) => p.providerId === riaProvider);
  const availableModels = selectedProvider?.availableModels || [];

  const handleProviderChange = (providerId: string) => {
    setRiaProvider(providerId);
    const prov = providers.find((p) => p.providerId === providerId);
    if (prov) {
      setRiaModel(prov.defaultModel);
      setRiaLightModel("");
    }
  };

  const handleSaveRiaConfig = async () => {
    if (!riaProvider || !riaModel) {
      toast.error("Please select a provider and model for ZenRia");
      return;
    }
    if (riaKBDomains.length === 0) {
      toast.error("Select at least one KB domain");
      return;
    }
    setRiaSaving(true);
    const config: RiaConfig = {
      providerId: riaProvider,
      model: riaModel,
      lightModel: riaLightModel || undefined,
      kbDomains: riaKBDomains,
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveRiaConfig(config);
      setRiaConfigured(true);
      toast.success("ZenRia configuration saved", {
        description: `Model: ${riaModel} | KB: ${riaKBDomains.join(", ")}`,
      });
    } catch {
      toast.error("Failed to save ZenRia configuration");
    } finally {
      setRiaSaving(false);
    }
  };

  const toggleKBDomain = (domain: string) => {
    setRiaKBDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  };

  const resetKBDomains = () => {
    const defaults = getDefaultKBDomains(sector as SectorId | null);
    setRiaKBDomains(defaults);
    toast.info("KB domains reset to sector defaults");
  };

  const handleThemeChange = (mode: ThemeMode) => {
    setTheme(mode);
    setThemePref(mode);
    toast.success(`Theme set to ${mode}`);
  };

  const handleNotifToggle = () => {
    const next = !notificationsEnabled;
    setNotificationsEnabled(next);
    localStorage.setItem(NOTIF_KEY, String(next));
    toast.success(next ? "Notifications enabled" : "Notifications disabled");
  };

  const sectorConfig = sector ? SECTORS[sector as SectorId] : null;
  const sectorKBDomains = sectorConfig
    ? sectorConfig.kbDomains.filter((d) => d !== "global")
    : [];
  const globalKBDomains = ["global"];

  return (
    <div className="space-y-4 pb-12">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Configure ZenRia, preferences, and account settings
        </p>
      </div>

      {/* ── ZenRia Configuration ─────────────────────────────────────────── */}
      <CollapsibleSection
        icon={<Bot className="w-5 h-5 text-white" />}
        iconBg="bg-gradient-to-br from-violet-500 to-purple-600"
        title="ZenRia Configuration"
        description="Configure the AI assistant's LLM model and Knowledge Base"
        defaultOpen={true}
        badge={
          riaConfigured ? (
            <Badge className="bg-green-500 text-white gap-1">
              <CheckCircle2 className="w-3 h-3" />
              Configured
            </Badge>
          ) : (
            <Badge variant="destructive" className="gap-1">
              <AlertTriangle className="w-3 h-3" />
              Not Configured
            </Badge>
          )
        }
      >
        <div className="space-y-6">
          {providers.length === 0 ? (
            <div className="flex items-start gap-3 p-4 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                  No LLM providers configured
                </p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                  Go to <a href="/integrations" className="underline font-medium">Integrations</a> to
                  connect an LLM provider before configuring ZenRia.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5 text-violet-500" />
                    LLM Provider
                  </Label>
                  <Select value={riaProvider} onValueChange={handleProviderChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select provider…" />
                    </SelectTrigger>
                    <SelectContent>
                      {providers.map((p) => (
                        <SelectItem key={p.providerId} value={p.providerId}>
                          {p.providerName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    The LLM provider for ZenRia chat responses
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                    Chat Model
                  </Label>
                  <Select value={riaModel} onValueChange={setRiaModel} disabled={!riaProvider}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select model…" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableModels.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Primary model used for chat responses
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-muted-foreground" />
                    Lightweight Model <span className="text-muted-foreground font-normal text-xs">(optional)</span>
                  </Label>
                  <Select value={riaLightModel || "__same__"} onValueChange={(v) => setRiaLightModel(v === "__same__" ? "" : v)} disabled={!riaProvider}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__same__">
                        <span className="text-muted-foreground italic">Same as chat model</span>
                      </SelectItem>
                      {availableModels.map((m) => (
                        <SelectItem key={m} value={m}>{m}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Cheaper/faster model for internal RAG tasks
                  </p>
                </div>
              </div>

              {/* KB Domains — compact inline */}
              <div className="space-y-2 pt-4 border-t">
                <div className="flex items-center justify-between">
                  <Label className="flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-violet-500" />
                    Knowledge Base Domains
                    {sectorConfig && (
                      <span className="text-[11px] text-muted-foreground font-normal ml-1">
                        ({sectorConfig.label})
                      </span>
                    )}
                  </Label>
                  <button onClick={resetKBDomains} className="text-xs text-primary hover:underline">
                    Reset to defaults
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {sectorKBDomains.map((domain) => {
                    const isSelected = riaKBDomains.includes(domain);
                    return (
                      <button
                        key={domain}
                        onClick={() => toggleKBDomain(domain)}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                          isSelected
                            ? "bg-violet-100 text-violet-700 border-violet-300 dark:bg-violet-900/30 dark:text-violet-300 dark:border-violet-700"
                            : "bg-muted text-muted-foreground border-border hover:border-violet-300"
                        )}
                      >
                        {domain}
                      </button>
                    );
                  })}
                  {globalKBDomains.map((domain) => {
                    const isSelected = riaKBDomains.includes(domain);
                    return (
                      <button
                        key={domain}
                        onClick={() => toggleKBDomain(domain)}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                          isSelected
                            ? "bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-700"
                            : "bg-muted text-muted-foreground border-border hover:border-blue-300"
                        )}
                      >
                        {domain}
                      </button>
                    );
                  })}
                </div>
                {riaKBDomains.length === 0 && (
                  <p className="text-xs text-destructive flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Select at least one KB domain
                  </p>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  onClick={handleSaveRiaConfig}
                  disabled={riaSaving || !riaProvider || !riaModel || riaKBDomains.length === 0}
                  className="gap-2"
                >
                  {riaSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save ZenRia Configuration
                </Button>
              </div>
            </>
          )}
        </div>
      </CollapsibleSection>

      {/* ── Appearance ───────────────────────────────────────────────────── */}
      <CollapsibleSection
        icon={<Sun className="w-5 h-5 text-white" />}
        iconBg="bg-gradient-to-br from-amber-500 to-orange-600"
        title="Appearance"
        description="Customize the look and feel"
        defaultOpen={false}
      >
        <div className="space-y-2">
          <Label>Theme</Label>
          <div className="grid grid-cols-3 gap-3">
            {([
              { value: "light" as const, label: "Light", icon: Sun, desc: "Always light" },
              { value: "dark" as const, label: "Dark", icon: Moon, desc: "Always dark" },
              { value: "system" as const, label: "System", icon: Monitor, desc: "Match OS" },
            ]).map((opt) => (
              <button
                key={opt.value}
                onClick={() => handleThemeChange(opt.value)}
                className={cn(
                  "flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all",
                  theme === opt.value
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/30"
                )}
              >
                <opt.icon className={cn("w-6 h-6", theme === opt.value ? "text-primary" : "text-muted-foreground")} />
                <span className="text-sm font-medium">{opt.label}</span>
                <span className="text-[10px] text-muted-foreground">{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </CollapsibleSection>

      {/* ── Notifications ────────────────────────────────────────────────── */}
      <CollapsibleSection
        icon={<Bell className="w-5 h-5 text-white" />}
        iconBg="bg-gradient-to-br from-blue-500 to-cyan-600"
        title="Notifications"
        description="Configure alerts and updates"
        defaultOpen={false}
      >
        <div className="flex items-center justify-between p-4 rounded-lg border border-border">
          <div className="flex items-center gap-3">
            {notificationsEnabled ? (
              <Bell className="w-5 h-5 text-blue-500" />
            ) : (
              <BellOff className="w-5 h-5 text-muted-foreground" />
            )}
            <div>
              <p className="text-sm font-medium">Toast Notifications</p>
              <p className="text-xs text-muted-foreground">
                Show success, error, and info notifications
              </p>
            </div>
          </div>
          <button
            onClick={handleNotifToggle}
            className={cn(
              "relative inline-flex h-6 w-11 items-center rounded-full transition-colors",
              notificationsEnabled ? "bg-primary" : "bg-muted"
            )}
          >
            <span
              className={cn(
                "inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-sm",
                notificationsEnabled ? "translate-x-6" : "translate-x-1"
              )}
            />
          </button>
        </div>
      </CollapsibleSection>

      {/* ── User Profile ─────────────────────────────────────────────────── */}
      <CollapsibleSection
        icon={<User className="w-5 h-5 text-white" />}
        iconBg="bg-gradient-to-br from-emerald-500 to-teal-600"
        title="User Profile"
        description="Your account information and role"
        defaultOpen={false}
      >
        {user ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="flex items-center gap-3 p-4 rounded-lg border border-border">
              <User className="w-5 h-5 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Name</p>
                <p className="text-sm font-medium">{user.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-4 rounded-lg border border-border">
              <Mail className="w-5 h-5 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p className="text-sm font-medium">{user.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-4 rounded-lg border border-border">
              <Shield className="w-5 h-5 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Role</p>
                <p className="text-sm font-medium capitalize">{user.role}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-4 rounded-lg border border-border">
              <Database className="w-5 h-5 text-muted-foreground shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Tenant</p>
                <p className="text-sm font-medium font-mono">{user.tenantId}</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No user session found.</p>
        )}
      </CollapsibleSection>

      {/* ── Environment Health ───────────────────────────────────────────── */}
      <CollapsibleSection
        icon={<Cpu className="w-5 h-5 text-white" />}
        iconBg="bg-gradient-to-br from-slate-500 to-zinc-700"
        title="Environment Health"
        description="Verify system prerequisites: Podman, Python 3.10+, Node.js 18+, Tesseract OCR"
        defaultOpen={false}
      >
        <SystemPrerequisitesPanel />
      </CollapsibleSection>
    </div>
  );
}
