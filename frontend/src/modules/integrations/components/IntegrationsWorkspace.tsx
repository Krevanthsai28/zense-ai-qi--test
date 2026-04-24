"use client";

import { useState, useEffect } from "react";
import { Brain, Plus, CheckCircle2, Trash2, Edit2, Lock, Key, Check, AlertCircle, ChevronDown, ChevronUp, Star, RefreshCw, Loader2, Sparkles, Eye, EyeOff } from "lucide-react";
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
import type { LLMProvider, ExternalSource, ConnectedLLM, ConnectedSource, LLMProviderExtraConfig } from "../types";
import {
  getConnectedLLMs,
  saveConnectedLLMs,
  saveLLMApiKey,
  getLLMApiKey,
  deleteLLMApiKey,
  getLLMModel,
  getLLMExtraConfig,
  getConnectedSources,
  saveConnectedSources,
  updateLLMDefaultModel,
} from "../services/integration.service";
import { AzureModelFamilyPicker, AZURE_FAMILIES } from "./AzureModelFamilyPicker";
import { discoverAzureModels, validateAzureDeployments, type AzureDiscoveredModel } from "../services/integration.service";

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

  // ── External sources state ─────────────────────────────────────────────────
  const [connectedSources, setConnectedSources] = useState<ConnectedSource[]>([]);
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [selectedSource, setSelectedSource] = useState<ExternalSource | null>(null);
  const [editingSource, setEditingSource] = useState<ConnectedSource | null>(null);
  const [sourceEmail, setSourceEmail] = useState("");
  const [sourceToken, setSourceToken] = useState("");

  // ── Load persisted data on mount ───────────────────────────────────────────
  useEffect(() => {
    setConnectedLLMs(getConnectedLLMs());
    setConnectedSources(getConnectedSources());
    // Load current Azure default model
    const azureDefault = getLLMModel("azure-foundry");
    if (azureDefault) {
      setCurrentAzureDefaultModel(azureDefault);
    }
  }, []);

  // ── Auto-discover models when Reconfigure opens with existing endpoint ────
  useEffect(() => {
    if (
      selectedLLM?.id === "azure-foundry" &&
      llmDialogOpen &&
      editingLLM &&
      azureEndpoint &&
      llmApiKey &&
      azureValidatedIds.length === 0 &&
      !azureDiscovering
    ) {
      handleDiscoverModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llmDialogOpen, selectedLLM?.id, editingLLM, azureEndpoint, llmApiKey]);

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
  };

  /** Discover deployed models from the Azure AI Foundry endpoint */
  const handleDiscoverModels = async () => {
    if (!azureEndpoint || !llmApiKey) return;
    const endpointErr = validateAzureEndpoint(azureEndpoint);
    if (endpointErr) { setAzureEndpointError(endpointErr); return; }

    setAzureDiscovering(true);
    setAzureDiscoverError("");
    setAzureDiscoveredModels([]);
    try {
      const result = await discoverAzureModels(azureEndpoint, llmApiKey);
      setAzureDiscoveredModels(result.models);

      // Auto-select discovered models that match AZURE_FAMILIES entries
      // Sort by length DESC so longer prefixes match first (gpt-5.4-mini before gpt-5.4)
      const allKnownIds = AZURE_FAMILIES.flatMap(f => f.models.map(m => m.id))
        .sort((a, b) => b.length - a.length);
      const matched: string[] = [];
      const unmatched: AzureDiscoveredModel[] = [];
      for (const dm of result.models) {
        const dmIdLower = dm.id.toLowerCase();
        const dmModelLower = dm.model.toLowerCase();
        // Match: exact match OR discovered ID starts with a catalog ID (handles date-suffixed IDs like gpt-5.4-mini-2026-03-17)
        const matchId = allKnownIds.find(kid => {
          const kidLower = kid.toLowerCase();
          return kidLower === dmIdLower || kidLower === dmModelLower
            || dmIdLower.startsWith(kidLower + "-") || dmModelLower.startsWith(kidLower + "-");
        });
        if (matchId) {
          if (!matched.includes(matchId)) matched.push(matchId);
        } else {
          unmatched.push(dm);
        }
      }

      // Validate which matched models are actually deployed (not just available)
      let validated = matched;
      if (matched.length > 0) {
        try {
          const validation = await validateAzureDeployments(azureEndpoint, llmApiKey, matched);
          validated = validation.deployed;
        } catch {
          // If validation fails, keep all matched (benefit of doubt)
        }
      }

      setAzureValidatedIds(validated);
      setAzureMatchedCount(validated.length);
      // Replace selections with only validated (actually deployed) models
      setAzureSelectedModels(validated);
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
    setLlmDialogOpen(true);
  };

  const openLLMEdit = (connected: ConnectedLLM) => {
    setSelectedLLM(connected);
    setEditingLLM(connected);
    setLlmApiKey(getLLMApiKey(connected.id) || "");
    setShowApiKey(false);
    setLlmSelectedModel(getLLMModel(connected.id) || connected.models[0] || "");
    if (connected.id === "azure-foundry") {
      const extra = getLLMExtraConfig("azure-foundry");
      setAzureEndpoint(extra?.endpoint || "");
      setAzureEndpointError("");
      setAzureSelectedModels(extra?.selectedModels || []);
      setAzureEmbeddingEndpoint(extra?.embeddingEndpoint || "");
    } else {
      resetAzureFields();
    }
    setLlmDialogOpen(true);
  };

  const saveLLM = () => {
    if (!selectedLLM || !llmApiKey || !llmSelectedModel) return;
    const isAzure = selectedLLM.id === "azure-foundry";
    if (isAzure) {
      const err = validateAzureEndpoint(azureEndpoint);
      if (err || azureSelectedModels.length === 0) return;
    }

    const extraConfig: LLMProviderExtraConfig | undefined = isAzure
      ? {
          endpoint: azureEndpoint,
          selectedModels: azureSelectedModels,
          // Extract the first selected embedding model (from the "embedding" family)
          embeddingModel: (() => {
            const embeddingFamily = AZURE_FAMILIES.find((f) => f.id === "embedding");
            const embeddingIds = embeddingFamily?.models.map((m) => m.id) ?? [];
            return azureSelectedModels.find((m) => embeddingIds.includes(m));
          })(),
          embeddingEndpoint: azureEmbeddingEndpoint || undefined,
        }
      : undefined;

    const entry: ConnectedLLM = { ...selectedLLM, apiKeyMasked: maskKey(llmApiKey), extraConfig };

    let updatedLLMs: ConnectedLLM[];
    if (editingLLM) {
      updatedLLMs = connectedLLMs.map((l) => (l.id === editingLLM.id ? entry : l));
    } else {
      updatedLLMs = [...connectedLLMs, entry];
    }

    setConnectedLLMs(updatedLLMs);

    // Persist to localStorage
    saveConnectedLLMs(updatedLLMs);
    saveLLMApiKey(selectedLLM.id, llmApiKey, llmSelectedModel, extraConfig);

    setLlmDialogOpen(false);
    setSelectedLLM(null);
    setLlmApiKey("");
    setLlmSelectedModel("");
    setEditingLLM(null);
    setAzureEndpoint("");
    setAzureEndpointError("");
    setAzureSelectedModels([]);
  };

  const deleteLLM = (id: string) => {
    const updatedLLMs = connectedLLMs.filter((l) => l.id !== id);
    setConnectedLLMs(updatedLLMs);
    
    // Persist to localStorage
    saveConnectedLLMs(updatedLLMs);
    deleteLLMApiKey(id);
  };

  // ── Source handlers ─────────────────────────────────────────────────────────
  const openSourceConnect = (source: ExternalSource) => {
    setSelectedSource(source);
    setSourceEmail("");
    setSourceToken("");
    setEditingSource(null);
    setSourcePickerOpen(false);
    setSourceDialogOpen(true);
  };

  const openSourceEdit = (connected: ConnectedSource) => {
    setSelectedSource(connected);
    setEditingSource(connected);
    setSourceEmail(connected.email);
    setSourceToken("");
    setSourceDialogOpen(true);
  };

  const saveSource = () => {
    if (!selectedSource || !sourceEmail || !sourceToken) return;
    const entry: ConnectedSource = {
      ...selectedSource,
      email: sourceEmail,
      apiTokenMasked: maskKey(sourceToken),
    };
    
    let updatedSources: ConnectedSource[];
    if (editingSource) {
      updatedSources = connectedSources.map((s) => (s.id === editingSource.id ? entry : s));
    } else {
      updatedSources = [...connectedSources, entry];
    }
    
    setConnectedSources(updatedSources);
    
    // Persist to localStorage
    saveConnectedSources(updatedSources);
    
    setSourceDialogOpen(false);
    setSelectedSource(null);
    setSourceEmail("");
    setSourceToken("");
    setEditingSource(null);
  };

  const deleteSource = (id: string) => {
    const updatedSources = connectedSources.filter((s) => s.id !== id);
    setConnectedSources(updatedSources);
    
    // Persist to localStorage
    saveConnectedSources(updatedSources);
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

                      {/* Default Model Display */}
                      {defaultModelInfo && (
                        <div className="flex items-center gap-2 text-xs">
                          <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                          <span className="text-muted-foreground">Default:</span>
                          <span className="font-medium">{defaultModelInfo.model?.label}</span>
                        </div>
                      )}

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
                    <CardContent className="pt-0">
                      <div className="text-xs text-muted-foreground font-mono bg-muted px-2 py-1.5 rounded">
                        {llm.apiKeyMasked}
                      </div>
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
                  <CardDescription className="text-xs mt-2">{source.email}</CardDescription>
                </CardHeader>
                <CardContent className="pt-0 space-y-1.5">
                  <div className="text-xs text-muted-foreground font-mono bg-muted px-2 py-1.5 rounded">
                    {source.apiTokenMasked}
                  </div>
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
                    {selectedLLM.id === "azure-foundry"
                      ? "OpenAI · Claude · Llama · Mistral · Grok · DeepSeek · Cohere"
                      : selectedLLM.models.join(" · ")}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 p-3 rounded-lg border border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
                <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                API keys are stored securely on the backend — never shared with third parties.
              </div>

              <div className="space-y-2">
                <Label htmlFor="llm-api-key">API Key</Label>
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
                  <Label htmlFor="llm-model">Default Model</Label>
                  <Select value={llmSelectedModel} onValueChange={setLlmSelectedModel}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a model" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedLLM.models.map((model) => (
                        <SelectItem key={model} value={model}>
                          {model}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                      <div className="flex items-center gap-2">
                        {azureSelectedModels.length > 0 && (
                          <span className="text-xs text-primary font-medium">
                            {azureSelectedModels.length} selected
                          </span>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleDiscoverModels}
                          disabled={azureDiscovering || !azureEndpoint || !llmApiKey}
                          className="gap-1.5 h-7 text-xs"
                        >
                          {azureDiscovering ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          {azureDiscovering ? "Discovering..." : "Fetch Models"}
                        </Button>
                      </div>
                    </div>

                    {/* Discovery results banner */}
                    {azureValidatedIds.length > 0 && (
                      <div className="flex items-start gap-2 p-2.5 rounded-lg border border-green-200 bg-green-50/50 dark:border-green-800 dark:bg-green-950/20 text-xs text-green-700 dark:text-green-300">
                        <Sparkles className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                        <span className="font-medium">Found {azureMatchedCount} deployed model{azureMatchedCount !== 1 ? "s" : ""} on your resource{azureMatchedCount > 0 ? " — auto-selected below" : ""}.</span>
                      </div>
                    )}
                    {azureDiscoverError && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> {azureDiscoverError}
                      </p>
                    )}

                    <p className="text-xs text-muted-foreground">
                      Click <strong>Fetch Models</strong> to detect which models are deployed on your Azure resource. Only deployed models will be shown.
                    </p>
                    <AzureModelFamilyPicker
                      selected={azureSelectedModels}
                      onChange={setAzureSelectedModels}
                      deployedOnly={azureValidatedIds.length > 0 ? azureValidatedIds : undefined}
                    />
                    {azureSelectedModels.length === 0 && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" /> Select at least one deployed model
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
                            .filter((model) => {
                              const embeddingFamily = AZURE_FAMILIES.find((f) => f.id === "embedding");
                              const isEmbedding = embeddingFamily?.models.some((m) => m.id === model);
                              if (isEmbedding) return false;
                              // If models were discovered, only show deployed ones
                              // Use prefix matching (catalog ID may be shorter than discovered ID)
                              if (azureDiscoveredModels.length > 0) {
                                const mLower = model.toLowerCase();
                                return azureDiscoveredModels.some((dm) => {
                                  const dmId = dm.id.toLowerCase();
                                  const dmModel = dm.model.toLowerCase();
                                  return dmId === mLower || dmModel === mLower
                                    || dmId.startsWith(mLower + "-") || dmModel.startsWith(mLower + "-");
                                });
                              }
                              return true;
                            })
                            .map((model) => (
                            <SelectItem key={model} value={model}>
                              {model}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}


                </>
              )}

              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setLlmDialogOpen(false)}>Cancel</Button>
                <Button
                  onClick={saveLLM}
                  disabled={
                    !llmApiKey ||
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
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              Deployed Models
              <Badge variant="secondary" className="text-xs">
                {azureModelsDialogData.length}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              Models available in your Azure AI Foundry resource. Click a model to set it as default.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 mt-2 max-h-[60vh] overflow-y-auto">
            {azureModelsDialogData.map(({ modelId, model, family }) => {
              const FamIcon = family?.Icon;
              const isDefault = modelId === azureDefaultModel;
              return (
                <button
                  key={modelId}
                  type="button"
                  onClick={() => {
                    setAzureDefaultModel(modelId);
                    // Save the new default model using the proper service function
                    updateLLMDefaultModel("azure-foundry", modelId);
                    // Update the card display state immediately
                    setCurrentAzureDefaultModel(modelId);
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all text-left w-full ${
                    isDefault 
                      ? "border-primary bg-primary/5 ring-1 ring-primary" 
                      : "bg-card hover:bg-muted/50 hover:border-primary/50"
                  }`}
                >
                  {FamIcon && (
                    <div className={`w-8 h-8 rounded-lg ${family?.colorClass} flex items-center justify-center flex-shrink-0`}>
                      <FamIcon className="w-4 h-4 text-white" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium truncate">{model?.label}</p>
                      {isDefault && (
                        <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5 py-0 gap-0.5">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          Default
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{family?.label}</p>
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
              <div className="space-y-2">
                <Label htmlFor="source-token">API Token / Key</Label>
                <Input
                  id="source-token"
                  type="password"
                  placeholder="Enter your API token or key"
                  value={sourceToken}
                  onChange={(e) => setSourceToken(e.target.value)}
                />
              </div>

              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setSourceDialogOpen(false)}>Cancel</Button>
                <Button onClick={saveSource} disabled={!sourceEmail || !sourceToken}>
                  {editingSource ? "Update" : "Connect"} Source
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
