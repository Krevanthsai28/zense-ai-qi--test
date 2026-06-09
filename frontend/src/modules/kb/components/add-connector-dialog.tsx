"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { AlertCircle, Loader2 } from "lucide-react";
import { kbConnectorService } from "../services/kb-connector.client";
import { getConnectedSources } from "@/modules/integrations/services/integration.service";
import type { JiraProjectRef } from "../services/kb-connector.client";

interface AddConnectorDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function AddConnectorDialog({
  isOpen,
  onClose,
  onSuccess,
}: AddConnectorDialogProps) {
  const [step, setStep] = useState<"source" | "jira" | "config">("source");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [connectorName, setConnectorName] = useState("");
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [jiraProjects, setJiraProjects] = useState<JiraProjectRef[]>([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);

  // Data state
  const [sources, setSources] = useState<Array<{ id: string; name: string }>>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Initialize sources when dialog opens
  const handleOpenChange = async (open: boolean) => {
    if (open && sources.length === 0) {
      setLoading(true);
      try {
        const connectedSources = getConnectedSources();
        const jiraSources = connectedSources
          .filter((source) => source.id === "jira" && Boolean(source.email) && Boolean(source.apiTokenMasked))
          .map((source, index) => ({
            id: `jira-${index}`,
            name: source.name,
          }));
        setSources(jiraSources);
      } catch (err) {
        setError("Failed to load JIRA integrations");
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    if (!open) {
      // Reset on close
      setStep("source");
      setError(null);
      setConnectorName("");
      setSelectedSourceId(null);
      setJiraProjects([]);
      setSelectedProjectKey(null);
      onClose();
    }
  };

  const handleFetchProjects = async () => {
    if (!selectedSourceId) {
      setError("Please select a JIRA integration");
      return;
    }

    setLoadingProjects(true);
    setError(null);
    try {
      const projects = await kbConnectorService.fetchJiraProjects(
        selectedSourceId,
      );
      setJiraProjects(projects);
      setStep("jira");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to fetch JIRA projects",
      );
      console.error(err);
    } finally {
      setLoadingProjects(false);
    }
  };

  const handleCreateConnector = async () => {
    if (!selectedSourceId || !selectedProjectKey || !connectorName) {
      setError("Please fill in all required fields");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await kbConnectorService.create({
        sourceConfigId: selectedSourceId,
        name: connectorName,
        connectorType: "jira",
        connectorConfig: {
          projectKey: selectedProjectKey,
        },
      });

      onSuccess?.();
      handleOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to create connector",
      );
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Add Knowledge Base Connector</DialogTitle>
          <DialogDescription>
            Connect your JIRA instance to the Knowledge Base.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="flex gap-2 rounded-md bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Select Source Integration */}
          {step === "source" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="source-select">JIRA Integration</Label>
                <Select value={selectedSourceId || ""} onValueChange={setSelectedSourceId}>
                  <SelectTrigger id="source-select">
                    <SelectValue placeholder="Select a JIRA integration..." />
                  </SelectTrigger>
                  <SelectContent>
                    {sources.map((source) => (
                      <SelectItem key={source.id} value={source.id}>
                        {source.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {sources.length === 0 && !loading && (
                <p className="text-sm text-gray-500">
                  No JIRA integrations configured. Please configure one in Integration settings first.
                </p>
              )}
            </div>
          )}

          {/* Step 2: Select Project */}
          {step === "jira" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="connector-name">Connector Name</Label>
                <Input
                  id="connector-name"
                  placeholder="e.g., QA Team JIRA"
                  value={connectorName}
                  onChange={(e) => setConnectorName(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="project-select">JIRA Project</Label>
                <Select value={selectedProjectKey || ""} onValueChange={setSelectedProjectKey}>
                  <SelectTrigger id="project-select">
                    <SelectValue placeholder="Select a project..." />
                  </SelectTrigger>
                  <SelectContent>
                    {jiraProjects.map((project) => (
                      <SelectItem key={project.key} value={project.key}>
                        {project.name} ({project.key})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (step === "jira") {
                setStep("source");
              } else {
                handleOpenChange(false);
              }
            }}
            disabled={loading || loadingProjects}
          >
            {step === "jira" ? "Back" : "Cancel"}
          </Button>

          {step === "source" && (
            <Button
              type="button"
              onClick={handleFetchProjects}
              disabled={!selectedSourceId || loadingProjects || loading}
            >
              {loadingProjects && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Next
            </Button>
          )}

          {step === "jira" && (
            <Button
              type="button"
              onClick={handleCreateConnector}
              disabled={!selectedProjectKey || !connectorName || loading}
            >
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create Connector
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
