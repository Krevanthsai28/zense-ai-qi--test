"use client";

import { useState, useEffect } from "react";
import { Brain, Plus, CheckCircle2, Trash2, Edit2, Lock, Key, Check, AlertCircle, ChevronDown, ChevronUp, Star, RefreshCw, Loader2, Sparkles, Eye, EyeOff, Microscope } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { llmProviders, externalSources, sourceCategories } from "../data";
import { toast } from "sonner";
import type { LLMProvider, ExternalSource, ConnectedLLM, ConnectedSource, LLMProviderExtraConfig } from "../types";
import {
  getConnectedLLMs,
  onConnectedLLMsChange,
  saveLLMApiKey,
  deleteLLMApiKey,
  getLLMModel,
  getLLMExtraConfig,
  getConnectedSources,
  upsertSource,
  removeSource,
  updateLLMDefaultModel,
  updateLLMEvaluationModel,
  refreshLLMCache,
  testSourceConnection,
} from "../services/integration.service";
import { useIntegrationContext } from "../context/integration-context";
import { AzureModelFamilyPicker, AZURE_FAMILIES } from "./AzureModelFamilyPicker";
import { discoverAzureModels, validateAzureDeployments, fetchGeminiModels, type AzureDiscoveredModel, type GeminiModel } from "../services/integration.service";

function maskKey(key: string) {
  if (!key || key.length < 6) return "••••••••••••••••";
  return key.slice(0, 6) + "••••••••••••••••";
}

export function IntegrationsWorkspace() {
  // ── LLM state ──────────────────────────────────────────────────────────────
  const [connectedLLMs, setConnectedLLMs] = useState<ConnectedLLM[]>([]);
  const [llmDialogOpen, setLlmDialogOpen] = useState(false);
  const [llmPickerOpen, setLlmPickerOpen] = useState(false);
  const [selectedLLM, setSelectedLLM] = useState<LLMProvider | null>(null);
  const [editingLLM, setEditingLLM] = useState<ConnectedLLM | null>(null);
  const [llmApiKey, setLlmApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [llmSelectedModel, setLlmSelectedModel] = useState("");
  // Azure AI Foundry extra fields
  const [azureEndpoint, setAzureEndpoint] = useState("");
  const [azureEndpointError, setAzureEndpointError] = useState("");
  const [azureSelectedModels, setAzureSelectedModels] = useState<string[]>([]);
  const [azureEmbeddingEndpoint, setAzureEmbeddingEndpoint] = useState("");
  const [azureModelsDialogOpen, setAzureModelsDialogOpen] = useState(false);
  const [azureModelsDialogData, setAzureModelsDialogData] = useState<{ modelId: string; model: { id: string; label: string } | undefined; family: typeof AZURE_FAMILIES[number] | undefined }[]>([]);
  const [azureDefaultModel, setAzureDefaultModel] = useState<string>("");
  // Track the current default model for card display (separate from dialog selection)
  const [currentAzureDefaultModel, setCurrentAzureDefaultModel] = useState<string>("");
  // Azure model auto-discovery
  const [azureDiscovering, setAzureDiscovering] = useState(false);
  const [azureDiscoverError, setAzureDiscoverError] = useState("");
  const [azureDiscoveredModels, setAzureDiscoveredModels] = useState<AzureDiscoveredModel[]>([]);
  const [azureMatchedCount, setAzureMatchedCount] = useState(0);
  const [azureValidatedIds, setAzureValidatedIds] = useState<string[]>([]);

  // Save & sync status
  const [saveSyncing, setSaveSyncing] = useState(false);
  const [saveSyncResult, setSaveSyncResult] = useState<{ status: "success" | "saved-locally" | "error"; message: string } | null>(null);

  // Gemini model fetch
  const [geminiFetching, setGeminiFetching] = useState(false);
  const [geminiFetchError, setGeminiFetchError] = useState("");
  const [geminiFetchedModels, setGeminiFetchedModels] = useState<GeminiModel[]>([]);
  const [geminiEmbeddingModel, setGeminiEmbeddingModel] = useState("gemini-embedding-2");
  const [geminiEvalModel, setGeminiEvalModel] = useState("");

  // Azure embedding model selection
  const [azureEmbeddingModel, setAzureEmbeddingModel] = useState("");
  const [azureEvalModel, setAzureEvalModel] = useState("");
  // Manual model entry for Azure
  const [manualModelInput, setManualModelInput] = useState("");
  // Per-model validation status: "checking" | "valid" | "invalid"
  const [modelValidationStatus, setModelValidationStatus] = useState<Record<string, "checking" | "valid" | "invalid">>({});

  // Default model picker dialog (reused for any provider)
  const [defaultPickerOpen, setDefaultPickerOpen] = useState(false);
  const [defaultPickerProvider, setDefaultPickerProvider] = useState<ConnectedLLM | null>(null);

  const openDefaultPicker = (llm: ConnectedLLM) => {
    setDefaultPickerProvider(llm);
    setDefaultPickerOpen(true);
  };

  const getProviderModels = (llm: ConnectedLLM) => {
    if (llm.id === "azure-foundry") return llm.extraConfig?.selectedModels ?? [];
    return llm.models ?? [];
  };

  const getProviderTextModels = (llm: ConnectedLLM) => getProviderModels(llm).filter(m => !/embed/i.test(m));
  const getProviderEmbeddingModels = (llm: ConnectedLLM) => getProviderModels(llm).filter(m => /embed/i.test(m));

  // ── External sources state ─────────────────────────────────────────────────
  const [connectedSources, setConnectedSources] = useState<ConnectedSource[]>([]);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [selectedSource, setSelectedSource] = useState<ExternalSource | null>(null);
  const [editingSource, setEditingSource] = useState<ConnectedSource | null>(null);
  const [sourceEmail, setSourceEmail] = useState("");
  const [sourceBaseUrl, setSourceBaseUrl] = useState("");
  const [sourceToken, setSourceToken] = useState("");
  const [sourceBaseUrl, setSourceBaseUrl] = useState("");
  const [sourceSaving, setSourceSaving] = useState(false);
  const [testingConnection, setTestingConnection] = useState<string | null>(null);
  const integrationCtx = useIntegrationContext();

  // ── Load persisted data on mount ───────────────────────────────────────────
  useEffect(() => {
    const sync = () => {
      setConnectedLLMs(getConnectedLLMs());
      const azureDefault = getLLMModel("azure-foundry");
      if (azureDefault) setCurrentAzureDefaultModel(azureDefault);
    };
    sync();
    void getConnectedSources().then(setConnectedSources);
    // Re-sync when the in-memory LLM cache changes (e.g. after backend hydrate
    // completes mid-render or another tab updates).
    const unsubscribe = onConnectedLLMsChange(sync);
    return unsubscribe;
  }, []);

  // ── Auto-discover disabled: user adds models manually or clicks Auto-Discover
  // useEffect for auto-discover removed — manual entry is the primary flow

  // ── Auto-sync Azure default model with selected models ─────────────────────
  useEffect(() => {
    if (selectedLLM?.id !== "azure-foundry" || !llmDialogOpen) return;
    setLlmSelectedModel((prev) => {
      if (azureSelectedModels.length === 0) return "";
      if (azureSelectedModels.includes(prev)) return prev;
      return azureSelectedModels[0];
    });
  }, [azureSelectedModels, selectedLLM?.id, llmDialogOpen]);

  // ── LLM handlers ───────────────────────────────────────────────────────────
  const resetAzureFields = () => {
    setAzureEndpoint("");
    setAzureEndpointError("");
    setAzureSelectedModels([]);
    setAzureEmbeddingEndpoint("");
    setAzureDiscoveredModels([]);
    setAzureDiscoverError("");
    setAzureValidatedIds([]);
    setAzureEmbeddingModel("");
    setAzureEvalModel("");
    setManualModelInput("");
    setModelValidationStatus({});
  };

  /** Add manually typed models and validate them against the endpoint */
  const addManualModels = () => {
    const names = manualModelInput.split(",").map(s => s.trim()).filter(Boolean);
    const newModels = names.filter(n => !azureSelectedModels.includes(n));
    if (newModels.length === 0) { setManualModelInput(""); return; }

    setAzureSelectedModels(prev => [...prev, ...newModels]);
    setManualModelInput("");

    // Validate if we have endpoint + key
    if (azureEndpoint && llmApiKey) {
      setModelValidationStatus(prev => {
        const next = { ...prev };
        for (const m of newModels) next[m] = "checking";
        return next;
      });
      validateAzureDeployments(azureEndpoint, llmApiKey, newModels)
        .then(result => {
          setModelValidationStatus(prev => {
            const next = { ...prev };
            for (const m of result.deployed) next[m] = "valid";
            for (const m of result.not_deployed) next[m] = "invalid";
            return next;
          });
        })
        .catch(() => {
          setModelValidationStatus(prev => {
            const next = { ...prev };
            for (const m of newModels) delete next[m];
            return next;
          });
        });
    }
  };

  /** Discover deployed models from the Azure AI Foundry endpoint */
  const handleDiscoverModels = async () => {
    if (!azureEndpoint || !llmApiKey) return;
    const endpointErr = validateAzureEndpoint(azureEndpoint);
    if (endpointErr) { setAzureEndpointError(endpointErr); return; }

    setAzureDiscovering(true);
    setAzureDiscoverError("");
    setAzureDiscoveredModels([]);
    setAzureValidatedIds([]);
    setAzureMatchedCount(0);
    try {
      const result = await discoverAzureModels(azureEndpoint, llmApiKey);
      setAzureDiscoveredModels(result.models);

      // Use all discovered model IDs directly — no hardcoded catalog matching
      const discoveredIds = result.models.map(m => m.id);

      setAzureValidatedIds(discoveredIds);
      setAzureMatchedCount(discoveredIds.length);
      // Merge discovered into existing selections (don't remove manually added ones)
      const merged = [...azureSelectedModels];
      for (const id of discoveredIds) {
        if (!merged.includes(id)) merged.push(id);
      }
      setAzureSelectedModels(merged);
    } catch (err: unknown) {
      setAzureDiscoverError(err instanceof Error ? err.message : "Failed to discover models");
    } finally {
      setAzureDiscovering(false);
    }
  };

  const validateAzureEndpoint = (url: string): string => {
    if (!url) return "Endpoint is required";
    try {
      const parsed = new URL(url);
      const validDomains = [
        ".azure.com",
        ".openai.azure.com",
        ".services.ai.azure.com",
        ".cognitiveservices.azure.com",
      ];
      if (!validDomains.some((d) => parsed.hostname.endsWith(d))) {
        return "Must be an Azure endpoint (e.g. https://<resource>.services.ai.azure.com)";
      }
    } catch {
      return "Invalid URL format";
    }
    return "";
  };

  const openLLMConnect = (provider: LLMProvider) => {
    setSelectedLLM(provider);
    setLlmApiKey("");
    setShowApiKey(false);
    setLlmSelectedModel(provider.models[0] || "");
    setEditingLLM(null);
    resetAzureFields();
    setLlmPickerOpen(false);
    setGeminiFetchedModels([]);
    setGeminiFetchError("");
    setGeminiEmbeddingModel("gemini-embedding-2");
    setLlmDialogOpen(true);
  };

  const openLLMEdit = (connected: ConnectedLLM) => {
    setSelectedLLM(connected);
    setEditingLLM(connected);
    // Pre-fill with masked key so the eye-toggle reveals it; save treats this as "unchanged".
    setLlmApiKey(connected.apiKeyMasked || "");
    setShowApiKey(false);
    setLlmSelectedModel(getLLMModel(connected.id) || connected.models[0] || "");
    if (connected.id === "gemini") {
      const extra = getLLMExtraConfig("gemini");
      setGeminiEmbeddingModel(extra?.embeddingModel || "gemini-embedding-2");
      setGeminiEvalModel(extra?.evaluationModel || "");
    }
    if (connected.id === "azure-foundry") {
      const extra = getLLMExtraConfig("azure-foundry");
      setAzureEndpoint(extra?.endpoint || "");
      setAzureEndpointError("");
      setAzureSelectedModels(extra?.selectedModels || []);
      setAzureEmbeddingModel(extra?.embeddingModel || "");
      setAzureEvalModel(extra?.evaluationModel || "");
      setAzureEmbeddingEndpoint(extra?.embeddingEndpoint || "");
    } else {
      resetAzureFields();
    }
    setLlmDialogOpen(true);
  };

  const saveLLM = async () => {
    if (!selectedLLM || !llmSelectedModel) return;
    // Require API key only for new connections — on edit the backend preserves the existing encrypted key.
    // If the value still equals the masked placeholder, treat it as unchanged.
    const keyIsUnchanged = editingLLM && (llmApiKey === editingLLM.apiKeyMasked || !llmApiKey);
    const effectiveKey = keyIsUnchanged ? "" : llmApiKey;
    if (!editingLLM && !effectiveKey) return;
    const isAzure = selectedLLM.id === "azure-foundry";
    if (isAzure) {
      const err = validateAzureEndpoint(azureEndpoint);
      if (err || azureSelectedModels.length === 0) return;
    }

    const isGemini = selectedLLM.id === "gemini";
    const extraConfig: LLMProviderExtraConfig | undefined = isGemini
      ? {
          embeddingModel: geminiEmbeddingModel,
          evaluationModel: geminiEvalModel || undefined,
        }
      : isAzure
      ? {
          endpoint: azureEndpoint,
          selectedModels: azureSelectedModels,
          embeddingModel: azureEmbeddingModel || undefined,
          evaluationModel: azureEvalModel || undefined,
          embeddingEndpoint: azureEmbeddingEndpoint || undefined,
        }
      : undefined;

    // Close dialog and sync to backend
    setLlmDialogOpen(false);
    setSaveSyncing(true);
    setSaveSyncResult(null);

    const result = await saveLLMApiKey(selectedLLM.id, effectiveKey, llmSelectedModel, extraConfig);

    // Cache refresh (inside saveLLMApiKey) fires onConnectedLLMsChange,
    // which updates connectedLLMs state via the useEffect subscription.

    if (result.synced) {
      setSaveSyncResult({ status: "success", message: `${selectedLLM.name} saved & synced to backend` });
    } else {
      setSaveSyncResult({ status: "error", message: `${selectedLLM.name} failed to save — backend may be offline` });
    }
    setSaveSyncing(false);

    // Auto-dismiss after 4 seconds
    setTimeout(() => setSaveSyncResult(null), 4000);

    setSelectedLLM(null);
    setLlmApiKey("");
    setLlmSelectedModel("");
    setEditingLLM(null);
    setAzureEndpoint("");
    setAzureEndpointError("");
    setAzureSelectedModels([]);
  };

  const deleteLLM = (id: string) => {
    const provider = connectedLLMs.find((l) => l.id === id);
    // deleteLLMApiKey calls the backend DELETE and refreshes the cache,
    // which fires onConnectedLLMsChange → updates connectedLLMs state.
    deleteLLMApiKey(id);
    toast.success("Provider removed", { description: `${provider?.name || id} has been disconnected.` });
  };

  // ── Source handlers ─────────────────────────────────────────────────────────
  const openSourceConnect = (source: ExternalSource) => {
    setSelectedSource(source);
    setSourceEmail("");
    setSourceBaseUrl("");
    setSourceToken("");
    setEditingSource(null);
    setSourcePickerOpen(false);
    setSourceDialogOpen(true);
  };

  const openSourceEdit = (connected: ConnectedSource) => {
    setSelectedSource(connected);
    setEditingSource(connected);
    setSourceEmail(connected.email);
    setSourceBaseUrl(connected.baseUrl || "");
    setSourceToken("");
    setSourceBaseUrl((connected as ConnectedSource & { baseUrl?: string }).baseUrl || "");
    setSourceDialogOpen(true);
  };

  const saveSource = async () => {
    if (!selectedSource || !sourceToken) return;
    // Figma and Design Tools don't require email; Security Tools have special handling
    const needsEmail = selectedSource.category !== "Design Tools" && selectedSource.id !== "figma" && selectedSource.category !== "Security Tools";
    if (needsEmail && !sourceEmail) return;
    setSourceSaving(true);
    try {
      await upsertSource(selectedSource.id, {
        apiToken: sourceToken,
        email: sourceEmail || null,
        baseUrl: sourceBaseUrl || null,
        isEnabled: true,
      });
      setConnectedSources(await getConnectedSources());
      await integrationCtx.refresh();
      toast.success(editingSource ? "Source updated" : "Source connected", {
        description: `${selectedSource.name} configured successfully.`,
      });
    } catch (err) {
      toast.error("Save failed", {
        description: err instanceof Error ? err.message : "Could not save the integration.",
      });
      return;
    } finally {
      setSourceSaving(false);
    }

    setSourceDialogOpen(false);
    setSelectedSource(null);
    setSourceEmail("");
    setSourceBaseUrl("");
    setSourceToken("");
    setSourceBaseUrl("");
    setEditingSource(null);
  };

  const deleteSource = async (id: string) => {
    const source = connectedSources.find((s) => s.id === id);
    try {
      await removeSource(id);
      setConnectedSources(await getConnectedSources());
      await integrationCtx.refresh();
      toast.success("Source removed", { description: `${source?.name || id} has been disconnected.` });
    } catch (err) {
      toast.error("Remove failed", {
        description: err instanceof Error ? err.message : "Could not remove the integration.",
      });
    }
  };

  const handleTestConnection = async (providerCode: string) => {
    setTestingConnection(providerCode);
    try {
      const result = await testSourceConnection(providerCode);
      if (result.connected) {
        toast.success("Connection successful", { description: `Connected as ${result.user}` });
      } else {
        toast.error("Connection failed", { description: result.error || "Unable to connect" });
      }
    } catch (err) {
      toast.error("Connection test failed", { description: (err as Error).message });
    } finally {
      setTestingConnection(null);
    }
  };

  // ── Grouped external sources for picker ────────────────────────────────────
  const groupedSources = sourceCategories.reduce(
    (acc, cat) => {
      acc[cat] = externalSources.filter((s) => s.category === cat);
      return acc;
    },
    {} as Record<string, ExternalSource[]>,
  );

  const totalConnected = connectedLLMs.length + connectedSources.length;

  return (
    <div className="space-y-8 pb-12">
      {/* Page header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Integrations</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Connect AI models and external tools to power your QA workflow
          </p>
        </div>
        {totalConnected > 0 && (
          <Badge variant="secondary" className="gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
            {totalConnected} connected
          </Badge>
        )}
      </div>

      {/* ── LLM Providers ──────────────────────────────────────────────────── */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">LLM Providers</h2>
              <p className="text-sm text-muted-foreground">Connect AI models for intelligent test generation and analysis</p>
            </div>
          </div>
        </div>

        {/* Sync status banner */}
        {(saveSyncing || saveSyncResult) && (
          <div className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
            saveSyncing
              ? "bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800"
              : saveSyncResult?.status === "success"
              ? "bg-green-50 text-green-700 border border-green-200 dark:bg-green-950 dark:text-green-300 dark:border-green-800"
              : "bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800"
          }`}>
            {saveSyncing ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Syncing to backend…</>
            ) : saveSyncResult?.status === "success" ? (
              <><CheckCircle2 className="w-4 h-4" /> {saveSyncResult.message}</>
            ) : (
              <><AlertCircle className="w-4 h-4" /> {saveSyncResult?.message}</>
            )}
          </div>
        )}

        {connectedLLMs.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-12 space-y-3">
              <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center">
                <Key className="w-6 h-6 text-muted-foreground" />
              </div>
              <p className="font-medium">No LLM providers connected</p>
              <p className="text-sm text-muted-foreground text-center max-w-sm">
                Connect OpenAI, Gemini, Claude, or other models to enable AI-powered agents
              </p>
              <Button onClick={() => setLlmPickerOpen(true)}>
                <Plus className="w-4 h-4 mr-1.5" />
                Add LLM Provider
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">

            {/* ── Azure AI Foundry card ─────────────────────────────── */}
            {connectedLLMs
              .filter((llm) => llm.id === "azure-foundry")
              .map((llm) => {
                // Flatten all selected models with their family info for display
                const selectedModelsWithInfo = (llm.extraConfig?.selectedModels ?? []).map((modelId) => {
                  const family = AZURE_FAMILIES.find((fam) => fam.models.some((m) => m.id === modelId));
                  const model = family?.models.find((m) => m.id === modelId);
                  return { modelId, model, family };
                }).filter(({ model, family }) => model && family?.id !== "embedding");
                const totalSelected = selectedModelsWithInfo.length;
                
                // Get default model info from state (updated when user changes default in dialog)
                const defaultModelInfo = selectedModelsWithInfo.find(({ modelId }) => modelId === currentAzureDefaultModel);

                return (
                  <Card
                    key={llm.id}
                    className="border-blue-200 dark:border-blue-800 bg-blue-50/30 dark:bg-blue-950/20"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0">
                            <img src={llm.logo} alt={llm.name} className="w-full h-full object-contain" />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <CardTitle className="text-base">{llm.name}</CardTitle>
                            <Badge className="bg-green-500 text-white text-xs gap-1">
                              <Check className="w-3 h-3" />
                              Connected
                            </Badge>
                          </div>
                        </div>
                        <div className="flex gap-1 flex-shrink-0">
                          <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-primary/10 hover:text-primary transition-colors" onClick={() => openLLMEdit(llm)}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10 transition-colors" onClick={() => deleteLLM(llm.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                      <CardDescription className="text-xs mt-2">{llm.description}</CardDescription>
                    </CardHeader>

                    <CardContent className="pt-0 space-y-2">
                      {/* API Key */}
                      <div className="text-xs text-muted-foreground font-mono bg-muted px-2 py-1.5 rounded">
                        {llm.apiKeyMasked}
                      </div>

                      {/* Default Model — click to open picker */}
                      <button
                        type="button"
                        onClick={() => openDefaultPicker(llm)}
                        className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                      >
                        <Star className="w-3 h-3 text-amber-500 fill-amber-500 flex-shrink-0" />
                        <span className="text-muted-foreground">Default:</span>
                        <span className="font-medium truncate">{currentAzureDefaultModel || llm.extraConfig?.selectedModels?.[0] || "—"}</span>
                        <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                      </button>

                      {/* Embedding model — click to open picker */}
                      {llm.extraConfig?.embeddingModel && (
                        <button
                          type="button"
                          onClick={() => openDefaultPicker(llm)}
                          className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                        >
                          <Lock className="w-3 h-3 text-blue-500 flex-shrink-0" />
                          <span className="text-muted-foreground">Embedding:</span>
                          <span className="font-medium truncate">{llm.extraConfig.embeddingModel}</span>
                          <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                        </button>
                      )}

                      {/* Evaluation model — click to open picker */}
                      <button
                        type="button"
                        onClick={() => openDefaultPicker(llm)}
                        className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                      >
                        <Microscope className="w-3 h-3 text-violet-500 flex-shrink-0" />
                        <span className="text-muted-foreground">Evaluation:</span>
                        <span className="font-medium truncate">{llm.extraConfig?.evaluationModel || "Same as default"}</span>
                        <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                      </button>

                      {/* Deployed Models - Click to open popup */}
                      {totalSelected > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAzureModelsDialogData(selectedModelsWithInfo);
                            // Set default model from stored config
                            const storedDefault = getLLMModel("azure-foundry");
                            setAzureDefaultModel(storedDefault || selectedModelsWithInfo[0]?.modelId || "");
                            setAzureModelsDialogOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 transition-colors"
                        >
                          <span>View All Models</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 cursor-pointer hover:bg-secondary/80">
                            {totalSelected}
                          </Badge>
                        </button>
                      )}
                    </CardContent>
                  </Card>
                );
              })}

            {/* ── Other LLM providers — standard cards ───────────────────── */}
            {connectedLLMs
              .filter((llm) => llm.id !== "azure-foundry")
              .map((llm) => (
                  <Card
                    key={llm.id}
                    className="border-green-200 dark:border-green-800 bg-green-50/30 dark:bg-green-950/20"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0">
                            <img src={llm.logo} alt={llm.name} className="w-full h-full object-contain" />
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <CardTitle className="text-base">{llm.name}</CardTitle>
                            <Badge className="bg-green-500 text-white text-xs gap-1">
                              <Check className="w-3 h-3" />
                              Connected
                            </Badge>
                          </div>
                        </div>
                        <div className="flex gap-1 flex-shrink-0">
                          <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-primary/10 hover:text-primary transition-colors" onClick={() => openLLMEdit(llm)}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10 transition-colors" onClick={() => deleteLLM(llm.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                      <CardDescription className="text-xs mt-2">{llm.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="pt-0 space-y-2">
                      <div className="text-xs text-muted-foreground font-mono bg-muted px-2 py-1.5 rounded">
                        {llm.apiKeyMasked}
                      </div>

                      {/* Default Model — click to open picker */}
                      {llm.models.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openDefaultPicker(llm)}
                          className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                        >
                          <Star className="w-3 h-3 text-amber-500 fill-amber-500 flex-shrink-0" />
                          <span className="text-muted-foreground">Default:</span>
                          <span className="font-medium truncate">{getLLMModel(llm.id) || llm.models[0]}</span>
                          <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                        </button>
                      )}

                      {/* Embedding model — click to open picker */}
                      {llm.extraConfig?.embeddingModel && (
                        <button
                          type="button"
                          onClick={() => openDefaultPicker(llm)}
                          className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                        >
                          <Lock className="w-3 h-3 text-blue-500 flex-shrink-0" />
                          <span className="text-muted-foreground">Embedding:</span>
                          <span className="font-medium truncate">{llm.extraConfig.embeddingModel}</span>
                          <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                        </button>
                      )}

                      {/* Evaluation model — click to open picker */}
                      <button
                        type="button"
                        onClick={() => openDefaultPicker(llm)}
                        className="flex items-center gap-2 text-xs group w-full text-left hover:bg-muted/50 rounded px-2 py-1.5 -mx-2 transition-colors"
                      >
                        <Microscope className="w-3 h-3 text-violet-500 flex-shrink-0" />
                        <span className="text-muted-foreground">Evaluation:</span>
                        <span className="font-medium truncate">{getLLMExtraConfig(llm.id)?.evaluationModel || "Same as default"}</span>
                        <Edit2 className="w-3 h-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity ml-auto flex-shrink-0" />
                      </button>

                      {/* Gemini — View All Models */}
                      {llm.id === "gemini" && geminiFetchedModels.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            // Get the stored Gemini default model
                            const geminiDefault = getLLMModel("gemini");
                            setAzureDefaultModel(geminiDefault || "");
                            
                            // Sort models: default first, then by name
                            const sortedModels = [...geminiFetchedModels].sort((a, b) => {
                              if (a.id === geminiDefault) return -1;
                              if (b.id === geminiDefault) return 1;
                              return a.id.localeCompare(b.id);
                            });
                            
                            setAzureModelsDialogData(sortedModels.map((m) => ({
                              modelId: m.id,
                              model: { id: m.id, label: m.id },
                              family: undefined,
                            })));
                            setAzureModelsDialogOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 transition-colors"
                        >
                          <span>View All Models</span>
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 cursor-pointer hover:bg-secondary/80">
                            {geminiFetchedModels.length}
                          </Badge>
                        </button>
                      )}
                    </CardContent>
                  </Card>
              ))}

            {/* ── Add another provider ────────────────────────────────────── */}
            <Card
              className="border-dashed border-2 cursor-pointer hover:border-primary hover:bg-primary/5 transition-all"
              onClick={() => setLlmPickerOpen(true)}
            >
              <CardContent className="flex items-center gap-3 p-5 h-full">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                  <Plus className="w-5 h-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium text-sm">Add Provider</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Connect another LLM</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </section>

      {/* ── External Sources ────────────────────────────────────────────────── */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">External Sources</h2>
              <p className="text-sm text-muted-foreground">Connect AI models for intelligent test generation and analysis</p>
            </div>
          </div>
        </div>

        {connectedSources.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-12 space-y-3">
              <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center">
                <Key className="w-6 h-6 text-muted-foreground" />
              </div>
              <p className="font-medium">No external sources connected</p>
              <p className="text-sm text-muted-foreground text-center max-w-sm">
                Connect Jira, GitHub, Jenkins, and other tools to sync data automatically
              </p>
              <Button onClick={() => setSourcePickerOpen(true)}>
                <Plus className="w-4 h-4 mr-1.5" />
                Add External Source
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {connectedSources.map((source) => (
              <Card key={source.id} className="border-green-200 dark:border-green-800 bg-green-50/30 dark:bg-green-950/20">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0">
                        <img src={source.logo} alt={source.name} className="w-full h-full object-contain" />
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-base">{source.name}</CardTitle>
                        <Badge className="bg-green-500 text-white text-xs gap-1">
                          <Check className="w-3 h-3" />
                          Connected
                        </Badge>
                      </div>
                    </div>
                    <div className="flex gap-1 flex-shrink-0">
                      <Button variant="ghost" size="icon" className="h-7 w-7 hover:bg-primary/10 hover:text-primary transition-colors" onClick={() => openSourceEdit(source)}>
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10 transition-colors" onClick={() => deleteSource(source.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                  {source.email && (
                    <CardDescription className="text-xs mt-2">{source.email}</CardDescription>
                  )}
                </CardHeader>
                <CardContent className="pt-0 space-y-1.5">
                  <div className="text-xs text-muted-foreground font-mono bg-muted px-2 py-1.5 rounded">
                    {source.apiTokenMasked}
                  </div>
                  {source.id === "jira" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full text-xs mt-2"
                      disabled={testingConnection === source.id}
                      onClick={() => handleTestConnection(source.id)}
                    >
                      {testingConnection === source.id ? "Testing..." : "Test Connection"}
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
            {/* Add another card */}
            <Card
              className="border-dashed border-2 cursor-pointer hover:border-primary hover:bg-primary/5 transition-all"
              onClick={() => setSourcePickerOpen(true)}
            >
              <CardContent className="flex items-center gap-3 p-5 h-full">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
                  <Plus className="w-5 h-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium text-sm">Add External Source</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Connect another tool</p>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </section>

      {/* ── LLM Picker Dialog ─────────────────────────────────────────────── */}
      <Dialog open={llmPickerOpen} onOpenChange={setLlmPickerOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Select LLM Provider</DialogTitle>
            <DialogDescription>Choose a provider to configure your API key</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
            {llmProviders.map((provider) => {
              const isConnected = connectedLLMs.some((l) => l.id === provider.id);
              return (
                <Card
                  key={provider.id}
                  className={`cursor-pointer transition-all hover:shadow-md hover:border-primary/50 ${isConnected ? "opacity-50 pointer-events-none" : ""}`}
                  onClick={() => openLLMConnect(provider)}
                >
                  <CardHeader className="p-4">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-lg flex items-center justify-center flex-shrink-0">
                        <img src={provider.logo} alt={provider.name} className="w-full h-full object-contain" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-sm">{provider.name}</CardTitle>
                          {isConnected && <Badge variant="secondary" className="text-xs">Connected</Badge>}
                        </div>
                        <CardDescription className="text-xs mt-0.5">{provider.description}</CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── LLM Config Dialog ─────────────────────────────────────────────── */}
      <Dialog open={llmDialogOpen} onOpenChange={setLlmDialogOpen}>
        <DialogContent className={selectedLLM?.id === "azure-foundry" ? "max-w-3xl max-h-[90vh] overflow-y-auto" : "max-h-[80vh] overflow-y-auto"}>
          <DialogHeader>
            <DialogTitle>{editingLLM ? "Reconfigure" : "Connect"} {selectedLLM?.name}</DialogTitle>
            <DialogDescription>
              Enter your API key to {editingLLM ? "update" : "connect"} {selectedLLM?.name}
            </DialogDescription>
          </DialogHeader>
          {selectedLLM && (
            <div className="space-y-4 mt-2">
              <div className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0">
                  <img src={selectedLLM.logo} alt={selectedLLM.name} className="w-full h-full object-contain" />
                </div>
                <div>
                  <p className="font-medium text-sm">{selectedLLM.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {selectedLLM.description}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 rounded-lg border border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
                <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                API keys are stored securely on the backend — never shared with third parties.
              </div>

              <div className="space-y-2">
                <Label htmlFor="llm-api-key">API Key {editingLLM && <span className="text-xs text-muted-foreground font-normal ml-1">Leave blank to keep existing</span>}</Label>
                <div className="relative">
                  <Input
                    id="llm-api-key"
                    type={showApiKey ? "text" : "password"}
                    placeholder="Enter your API key"
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground transition-colors"
                    tabIndex={-1}
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Default Model — non-Azure providers */}
              {selectedLLM.id !== "azure-foundry" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="llm-model">Default Model</Label>
                    {selectedLLM.id === "gemini" && llmApiKey && (
                      <button
                        type="button"
                        onClick={async () => {
                          setGeminiFetching(true);
                          setGeminiFetchError("");
                          try {
                            const result = await fetchGeminiModels(llmApiKey);
                            setGeminiFetchedModels(result.models);
                            // Auto-select first model if current selection is not in fetched list
                            const fetchedIds = result.models.map(m => m.id);
                            if (!fetchedIds.includes(llmSelectedModel) && result.models.length > 0) {
                              setLlmSelectedModel(result.models[0].id);
                            }
                          } catch (err: unknown) {
                            setGeminiFetchError(err instanceof Error ? err.message : "Failed to fetch models");
                          } finally {
                            setGeminiFetching(false);
                          }
                        }}
                        disabled={geminiFetching}
                        className="text-xs text-primary hover:underline disabled:opacity-50 flex items-center gap-1"
                      >
                        {geminiFetching ? (
                          <><Loader2 className="w-3 h-3 animate-spin" /> Fetching...</>
                        ) : (
                          <><RefreshCw className="w-3 h-3" /> Fetch Available Models</>
                        )}
                      </button>
                    )}
                  </div>
                  {geminiFetchError && selectedLLM.id === "gemini" && (
                    <p className="text-xs text-destructive flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {geminiFetchError}
                    </p>
                  )}
                  <Select value={llmSelectedModel} onValueChange={setLlmSelectedModel}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a model" />
                    </SelectTrigger>
                    <SelectContent>
                      {(selectedLLM.id === "gemini" && geminiFetchedModels.length > 0
                        ? geminiFetchedModels.map((m) => m.id)
                        : selectedLLM.models
                      ).map((model) => (
                        <SelectItem key={model} value={model}>
                          {model}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Gemini — Embedding Model for Knowledge Base */}
              {selectedLLM?.id === "gemini" && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <Label className="text-xs">
                    Embedding Model <span className="text-muted-foreground">(for Knowledge Base)</span>
                  </Label>
                  <Select value={geminiEmbeddingModel} onValueChange={setGeminiEmbeddingModel}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select embedding model" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gemini-embedding-2">gemini-embedding-2 (recommended)</SelectItem>
                      <SelectItem value="models/gemini-embedding-001">gemini-embedding-001 (legacy)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-muted-foreground">
                    Used by the Knowledge Base service for document embeddings &amp; RAG search.
                  </p>

                  {/* Gemini — Evaluation Model */}
                  <div className="pt-2 space-y-2">
                    <Label className="text-xs">
                      Evaluation Model <span className="text-muted-foreground">(optional, for quality checks)</span>
                    </Label>
                    <Select value={geminiEvalModel || "__same__"} onValueChange={(v) => setGeminiEvalModel(v === "__same__" ? "" : v)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Same as default model" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__same__">Same as default model</SelectItem>
                        {(geminiFetchedModels.length > 0
                          ? geminiFetchedModels.map((m) => m.id)
                          : selectedLLM?.models || []
                        ).map((model) => (
                          <SelectItem key={model} value={model}>
                            {model}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground">
                      Select a model for evaluation tasks (e.g., gemini-2.5-pro for quality gates). Leave empty to use the default model.
                    </p>
                  </div>
                </div>
              )}

              {/* Azure AI Foundry — endpoint + family cards + default */}
              {selectedLLM.id === "azure-foundry" && (
                <>
                  <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20 text-xs text-amber-700 dark:text-amber-300">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                    In Azure Portal, go to your AI Foundry resource → <strong>Keys and Endpoint</strong>.
                    Copy the base resource endpoint (e.g. <code>https://&lt;resource&gt;.services.ai.azure.com</code>).
                    One key + endpoint gives access to all your deployed models.
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="azure-endpoint">Azure Foundry Endpoint</Label>
                    <Input
                      id="azure-endpoint"
                      type="url"
                      placeholder="https://<resource>.services.ai.azure.com"
                      value={azureEndpoint}
                      onChange={(e) => {
                        setAzureEndpoint(e.target.value);
                        setAzureEndpointError(validateAzureEndpoint(e.target.value));
                      }}
                      onBlur={() => setAzureEndpointError(validateAzureEndpoint(azureEndpoint))}
                      className={azureEndpointError ? "border-destructive" : ""}
                    />
                    {azureEndpointError && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {azureEndpointError}
                      </p>
                    )}
                  </div>

                  {/* ── Auto-Discover Models ─────────────────────── */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>
                        Deployed Models <span className="text-destructive">*</span>
                      </Label>
                      {azureSelectedModels.length > 0 && (
                        <span className="text-xs text-primary font-medium">
                          {azureSelectedModels.length} model{azureSelectedModels.length !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-muted-foreground">
                      Add your deployment names below.
                    </p>

                    {/* Manual model entry */}
                    <div className="flex gap-2">
                      <Input
                        placeholder="e.g. gpt-4o, claude-opus-4-6"
                        value={manualModelInput}
                        onChange={(e) => setManualModelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addManualModels();
                          }
                        }}
                        className="text-sm"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        disabled={!manualModelInput.trim()}
                        onClick={addManualModels}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </Button>
                    </div>

                    {/* Selected models as tags with validation status */}
                    {azureSelectedModels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {azureSelectedModels.map((model) => {
                          const status = modelValidationStatus[model];
                          return (
                            <span
                              key={model}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${
                                status === "valid"
                                  ? "bg-green-50 text-green-700 border-green-200 dark:bg-green-950 dark:text-green-300 dark:border-green-800"
                                  : status === "invalid"
                                  ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800"
                                  : status === "checking"
                                  ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800"
                                  : "bg-muted text-foreground border-border"
                              }`}
                            >
                              {status === "checking" && <Loader2 className="w-3 h-3 animate-spin" />}
                              {status === "valid" && <CheckCircle2 className="w-3 h-3" />}
                              {status === "invalid" && <AlertCircle className="w-3 h-3" />}
                              {model}
                              <button
                                type="button"
                                onClick={() => {
                                  setAzureSelectedModels(azureSelectedModels.filter(m => m !== model));
                                  setModelValidationStatus(prev => { const n = { ...prev }; delete n[model]; return n; });
                                }}
                                className="hover:text-destructive transition-colors ml-0.5"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {azureSelectedModels.length === 0 && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> Add at least one deployed model
                      </p>
                    )}
                  </div>

                  {/* Default model — only shown after models are selected */}
                  {azureSelectedModels.length > 0 && (
                    <div className="space-y-2">
                      <Label htmlFor="llm-model-azure">Default Model</Label>
                      <p className="text-xs text-muted-foreground">
                        The model pre-selected in agent pickers (you can always change it per agent).
                      </p>
                      <Select value={llmSelectedModel} onValueChange={setLlmSelectedModel}>
                        <SelectTrigger id="llm-model-azure">
                          <SelectValue placeholder="Select default model" />
                        </SelectTrigger>
                        <SelectContent>
                          {azureSelectedModels
                            .filter((model) => !/embed/i.test(model))
                            .map((model) => (
                            <SelectItem key={model} value={model}>
                              {model}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Embedding model — for Knowledge Base / RAG */}
                  {azureSelectedModels.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-border">
                      <Label htmlFor="azure-embedding-model">
                        Embedding Model <span className="text-muted-foreground">(for Knowledge Base)</span>
                      </Label>
                      <Select value={azureEmbeddingModel || "__none__"} onValueChange={(v) => setAzureEmbeddingModel(v === "__none__" ? "" : v)}>
                        <SelectTrigger id="azure-embedding-model">
                          <SelectValue placeholder="Select embedding model (optional)" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">(none)</SelectItem>
                          {azureSelectedModels
                            .filter((m) => /embed/i.test(m))
                            .map((model) => (
                              <SelectItem key={model} value={model}>
                                {model}
                              </SelectItem>
                            ))}
                          {/* If no embedding models are in the list, show all as fallback */}
                          {azureSelectedModels.filter((m) => /embed/i.test(m)).length === 0 &&
                            azureSelectedModels.map((model) => (
                              <SelectItem key={model} value={model}>
                                {model}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[10px] text-muted-foreground">
                        Used by the Knowledge Base service for document embeddings &amp; RAG search.
                      </p>
                    </div>
                  )}

                  {/* Evaluation model — for scoring & grading */}
                  {azureSelectedModels.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-border">
                      <Label htmlFor="azure-eval-model" className="flex items-center gap-1.5">
                        <Microscope className="w-3.5 h-3.5 text-violet-500" />
                        Evaluation Model <span className="text-muted-foreground font-normal">(Scoring &amp; Grading)</span>
                      </Label>
                      <Select value={azureEvalModel || "__same__"} onValueChange={(v) => setAzureEvalModel(v === "__same__" ? "" : v)}>
                        <SelectTrigger id="azure-eval-model">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__same__">
                            <span className="text-muted-foreground italic">Same as default model</span>
                          </SelectItem>
                          {azureSelectedModels
                            .filter((m) => !/embed/i.test(m))
                            .map((model) => (
                              <SelectItem key={model} value={model}>
                                {model}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[10px] text-muted-foreground">
                        Separate model for quality scoring, severity grading &amp; confidence evaluation.
                      </p>
                    </div>
                  )}


                </>
              )}

              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setLlmDialogOpen(false)}>Cancel</Button>
                <Button
                  onClick={saveLLM}
                  disabled={
                    (!editingLLM && !llmApiKey) ||
                    !llmSelectedModel ||
                    (selectedLLM.id === "azure-foundry" && (
                      !!azureEndpointError ||
                      !azureEndpoint ||
                      azureSelectedModels.length === 0
                    ))
                  }
                >
                  {editingLLM ? "Update" : "Connect"} Provider
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Azure Deployed Models Dialog ───────────────────────────────────── */}
      <Dialog open={azureModelsDialogOpen} onOpenChange={setAzureModelsDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Deployed Models
              <Badge variant="secondary" className="text-xs">
                {azureModelsDialogData.length}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              {geminiFetchedModels.some(m => azureModelsDialogData.some(d => d.modelId === m.id))
                ? "Available Gemini models. Click a model to set it as default."
                : "Models available in your Azure AI Foundry resource. Click a model to set it as default."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 max-h-[60vh] overflow-y-auto pr-4">
            {azureModelsDialogData.map(({ modelId, model, family }) => {
              const geminiModel = geminiFetchedModels.find(m => m.id === modelId);
              const FamIcon = family?.Icon;
              const isDefault = modelId === azureDefaultModel;
              return (
                <button
                  key={modelId}
                  type="button"
                  onClick={() => {
                    setAzureDefaultModel(modelId);
                    // Save the new default model using the proper service function
                    updateLLMDefaultModel(geminiModel ? "gemini" : "azure-foundry", modelId);
                    // Update the card display state immediately
                    setCurrentAzureDefaultModel(modelId);
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border-2 transition-all text-left w-full ${
                    isDefault 
                      ? "border-primary bg-primary/5" 
                      : "border-transparent bg-card hover:bg-muted/50 hover:border-muted-foreground/20"
                  }`}
                >
                  {FamIcon && (
                    <div className={`w-8 h-8 rounded-lg ${family?.colorClass} flex items-center justify-center flex-shrink-0`}>
                      <FamIcon className="w-4 h-4 text-white" />
                    </div>
                  )}
                  {!FamIcon && geminiModel && (
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center flex-shrink-0">
                      <span className="text-white text-xs font-bold">G</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium">{model?.label || modelId}</p>
                      {isDefault && (
                        <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0 gap-0.5 flex-shrink-0">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          Default
                        </Badge>
                      )}
                    </div>
                    {geminiModel && geminiModel.description && (
                      <p className="text-xs text-muted-foreground mt-1">{geminiModel.description}</p>
                    )}
                    {geminiModel && (
                      <div className="flex gap-2 mt-2 flex-wrap">
                        {geminiModel.input_token_limit > 0 && (
                          <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                            In: {(geminiModel.input_token_limit / 1000).toFixed(0)}K
                          </span>
                        )}
                        {geminiModel.output_token_limit > 0 && (
                          <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                            Out: {(geminiModel.output_token_limit / 1000).toFixed(0)}K
                          </span>
                        )}
                      </div>
                    )}
                    {family && <p className="text-xs text-muted-foreground mt-1">{family.label}</p>}
                  </div>
                  {!isDefault && (
                    <div className="text-xs text-muted-foreground">
                      Click to set default
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          <div className="text-xs text-muted-foreground mt-2 pt-2 border-t">
            <span className="font-medium">Default model:</span> Used when running agents from QI Foundry
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Default Model Picker Dialog ─────────────────────────────────── */}
      <Dialog open={defaultPickerOpen} onOpenChange={setDefaultPickerOpen}>
        <DialogContent className="max-w-sm">
          {defaultPickerProvider && (() => {
            const textModels = getProviderTextModels(defaultPickerProvider);
            const currentDefault = defaultPickerProvider.id === "azure-foundry"
              ? currentAzureDefaultModel || defaultPickerProvider.extraConfig?.selectedModels?.[0] || ""
              : getLLMModel(defaultPickerProvider.id) || defaultPickerProvider.models[0] || "";
            const showEmbed = defaultPickerProvider.id === "gemini" || defaultPickerProvider.id === "azure-foundry";
            const embedModels = defaultPickerProvider.id === "gemini"
              ? ["gemini-embedding-2", "models/gemini-embedding-001"]
              : (() => { const e = getProviderEmbeddingModels(defaultPickerProvider); return e.length > 0 ? e : getProviderModels(defaultPickerProvider); })();
            const currentEmbed = defaultPickerProvider.extraConfig?.embeddingModel
              || (defaultPickerProvider.id === "gemini" ? "gemini-embedding-2" : "");
            const currentEval = defaultPickerProvider.extraConfig?.evaluationModel
              || getLLMExtraConfig(defaultPickerProvider.id)?.evaluationModel
              || "";
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <img src={defaultPickerProvider.logo} alt="" className="w-5 h-5" />
                    {defaultPickerProvider.name} — Defaults
                  </DialogTitle>
                  <DialogDescription>Configure which models are used for each purpose.</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 mt-2">
                  {/* ── Default Model ── */}
                  <div className="space-y-1.5">
                    <Label className="flex items-center gap-1.5 text-sm">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      Default Model
                    </Label>
                    <p className="text-[11px] text-muted-foreground leading-tight">Pre-selected for all agents. Override per agent.</p>
                    <Select
                      value={currentDefault}
                      onValueChange={(val) => {
                        updateLLMDefaultModel(defaultPickerProvider.id, val);
                        if (defaultPickerProvider.id === "azure-foundry") setCurrentAzureDefaultModel(val);
                        else setConnectedLLMs(prev => [...prev]);
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select a model…" />
                      </SelectTrigger>
                      <SelectContent>
                        {textModels.map((m) => (
                          <SelectItem key={m} value={m} disabled={!!currentEval && m === currentEval}>
                            {m}{!!currentEval && m === currentEval ? " (used as eval)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* ── Embedding Model ── */}
                  {showEmbed && (
                    <div className="space-y-1.5 pt-3 border-t">
                      <Label className="flex items-center gap-1.5 text-sm">
                        <Lock className="w-3.5 h-3.5 text-blue-500" />
                        Embedding Model
                        <span className="text-muted-foreground font-normal text-xs">(Knowledge Base)</span>
                      </Label>
                      <p className="text-[11px] text-muted-foreground leading-tight">Used for document embeddings &amp; RAG search.</p>
                      <Select
                        value={currentEmbed}
                        onValueChange={(val) => {
                          const extra = getLLMExtraConfig(defaultPickerProvider.id) || {};
                          // Empty apiKey tells the backend to preserve the existing encrypted key.
                          saveLLMApiKey(defaultPickerProvider.id, "", getLLMModel(defaultPickerProvider.id) || undefined, { ...extra, embeddingModel: val });
                          setConnectedLLMs(prev => prev.map(l => l.id === defaultPickerProvider.id ? { ...l, extraConfig: { ...l.extraConfig, embeddingModel: val } } : l));
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select embedding model…" />
                        </SelectTrigger>
                        <SelectContent>
                          {embedModels.map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}{defaultPickerProvider.id === "gemini" && m === "gemini-embedding-2" ? " (recommended)" : ""}
                              {defaultPickerProvider.id === "gemini" && m === "models/gemini-embedding-001" ? " (legacy)" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* ── Evaluation Model ── */}
                  <div className="space-y-1.5 pt-3 border-t">
                    <Label className="flex items-center gap-1.5 text-sm">
                      <Microscope className="w-3.5 h-3.5 text-violet-500" />
                      Evaluation Model
                      <span className="text-muted-foreground font-normal text-xs">(Scoring &amp; Grading)</span>
                    </Label>
                    <p className="text-[11px] text-muted-foreground leading-tight">Separate model for quality scoring &amp; confidence evaluation.</p>
                    <Select
                      value={currentEval || "__same_as_default__"}
                      onValueChange={(val) => {
                        const model = val === "__same_as_default__" ? undefined : val;
                        updateLLMEvaluationModel(defaultPickerProvider.id, model);
                        const updated = { ...defaultPickerProvider, extraConfig: { ...defaultPickerProvider.extraConfig, evaluationModel: model } };
                        setDefaultPickerProvider(updated);
                        setConnectedLLMs(prev => prev.map(l => l.id === defaultPickerProvider.id ? updated : l));
                      }}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__same_as_default__">
                          <span className="text-muted-foreground italic">Same as default model</span>
                        </SelectItem>
                        {textModels.map((m) => (
                          <SelectItem key={m} value={m} disabled={m === currentDefault}>
                            {m}{m === currentDefault ? " (current default)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* ── Source Picker Dialog ───────────────────────────────────────────── */}
      <Dialog open={sourcePickerOpen} onOpenChange={setSourcePickerOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Select External Source</DialogTitle>
            <DialogDescription>Choose a tool to integrate with your workflow</DialogDescription>
          </DialogHeader>
          <div className="space-y-6 mt-2">
            {Object.entries(groupedSources).map(([cat, sources]) => (
              <div key={cat}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-primary mb-3">{cat}</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {sources.map((source) => {
                    const isConnected = connectedSources.some((s) => s.id === source.id);
                    return (
                      <Card
                        key={source.id}
                        className={`cursor-pointer transition-all hover:shadow-md hover:border-primary/50 ${isConnected ? "opacity-50 pointer-events-none" : ""}`}
                        onClick={() => openSourceConnect(source)}
                      >
                        <CardHeader className="p-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0">
                              <img src={source.logo} alt={source.name} className="w-10 h-10 object-contain" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <CardTitle className="text-sm">{source.name}</CardTitle>
                                {isConnected && <Badge variant="secondary" className="text-xs">Connected</Badge>}
                              </div>
                              <CardDescription className="text-xs mt-0.5 line-clamp-1">{source.description}</CardDescription>
                            </div>
                          </div>
                        </CardHeader>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Source Config Dialog ───────────────────────────────────────────── */}
      <Dialog open={sourceDialogOpen} onOpenChange={setSourceDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSource ? "Reconfigure" : "Connect"} {selectedSource?.name}</DialogTitle>
            <DialogDescription>
              Enter your account credentials for {selectedSource?.name}
            </DialogDescription>
          </DialogHeader>
          {selectedSource && (
            <div className="space-y-4 mt-2">
              <div className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                <div className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0">
                  <img src={selectedSource.logo} alt={selectedSource.name} className="w-full h-full object-contain" />
                </div>
                <div>
                  <p className="font-medium text-sm">{selectedSource.name}</p>
                  <p className="text-xs text-muted-foreground">{selectedSource.category}</p>
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 rounded-lg border border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
                <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                Credentials are encrypted and stored securely — used only to sync data with your tools.
              </div>

              {/* Security Tools — URL + API Key fields */}
              {selectedSource.category === "Security Tools" ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="source-email">
                      {selectedSource.id === "nuclei" ? "Binary Path" : "Service URL"}
                    </Label>
                    <Input
                      id="source-email"
                      type={selectedSource.id === "nuclei" ? "text" : "url"}
                      placeholder={
                        selectedSource.id === "owasp-zap"
                          ? "http://localhost:8080"
                          : selectedSource.id === "burp-suite"
                            ? "https://burp-enterprise.company.com"
                            : "/usr/local/bin/nuclei"
                      }
                      value={sourceEmail}
                      onChange={(e) => setSourceEmail(e.target.value)}
                    />
                    <p className="text-[10px] text-muted-foreground">
                      {selectedSource.id === "owasp-zap"
                        ? "The base URL where your ZAP proxy is running"
                        : selectedSource.id === "burp-suite"
                          ? "Your Burp Suite Enterprise server URL"
                          : "Path to the Nuclei binary on the agent host (optional)"}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="source-token">API Key</Label>
                    <Input
                      id="source-token"
                      type="password"
                      placeholder={
                        selectedSource.id === "nuclei"
                          ? "Not required for Nuclei"
                          : "Enter the API key"
                      }
                      value={sourceToken}
                      onChange={(e) => setSourceToken(e.target.value)}
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* Email/Username field — hidden for sources that don't need it (e.g. Figma) */}
                  {selectedSource.id === "jira" ? (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="source-base-url">Jira Site URL</Label>
                        <Input
                          id="source-base-url"
                          type="url"
                          placeholder="https://your-company.atlassian.net"
                          value={sourceBaseUrl}
                          onChange={(e) => setSourceBaseUrl(e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="source-email">Account Email</Label>
                        <Input
                          id="source-email"
                          type="email"
                          placeholder="your.email@company.com"
                          value={sourceEmail}
                          onChange={(e) => setSourceEmail(e.target.value)}
                        />
                      </div>
                    </>
                  ) : selectedSource.id === "lambdatest" ? (
                    <div className="space-y-2">
                      <Label htmlFor="source-username">Username</Label>
                      <Input
                        id="source-username"
                        name="username"
                        type="text"
                        autoComplete="username"
                        placeholder="your-testmu-username"
                        value={sourceEmail}
                        onChange={(e) => setSourceEmail(e.target.value)}
                      />
                    </div>
                  ) : selectedSource.category !== "Design Tools" ? (
                    <div className="space-y-2">
                      <Label htmlFor="source-email">Account Email</Label>
                      <Input
                        id="source-email"
                        type="email"
                        placeholder="your.email@company.com"
                        value={sourceEmail}
                        onChange={(e) => setSourceEmail(e.target.value)}
                      />
                    </div>
                  ) : null}

                  {(selectedSource.id === "jira" || selectedSource.id === "azure-devops") && (
                    <div className="space-y-2">
                      <Label htmlFor="source-base-url">Instance URL</Label>
                      <Input
                        id="source-base-url"
                        type="url"
                        placeholder={selectedSource.id === "jira" ? "https://your-org.atlassian.net" : "https://dev.azure.com/your-org"}
                        value={sourceBaseUrl}
                        onChange={(e) => setSourceBaseUrl(e.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">Your cloud instance URL</p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="source-token">
                      {selectedSource.id === "lambdatest"
                        ? "Access Key"
                        : selectedSource.id === "figma"
                          ? "Personal Access Token"
                          : "API Token / Key"}
                    </Label>
                    <Input
                      id="source-token"
                      type="password"
                      placeholder={
                        selectedSource.id === "lambdatest"
                          ? "Enter your TestMu AI access key"
                          : selectedSource.id === "figma"
                            ? "figd_xxxxxxxxxxxxxxxxxxxx"
                            : "Enter your API token or key"
                      }
                      value={sourceToken}
                      onChange={(e) => setSourceToken(e.target.value)}
                    />
                  </div>
                </>
              )}

              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setSourceDialogOpen(false)}>Cancel</Button>
                <Button
                  onClick={saveSource}
                  disabled={
                    sourceSaving || (selectedSource.category === "Security Tools"
                      ? (selectedSource.id !== "nuclei" && (!sourceEmail || !sourceToken))
                      : (!sourceToken || (selectedSource.category !== "Design Tools" && selectedSource.id !== "figma" && !sourceEmail)))
                  }
                >
                  {sourceSaving ? "Saving..." : editingSource ? "Update" : "Connect"} Source
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
