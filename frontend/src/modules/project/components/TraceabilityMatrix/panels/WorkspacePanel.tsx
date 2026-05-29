"use client";

import { useState } from "react";
import { Bot, Package, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PackSidebar } from "./PackSidebar";
import { PackChatPanel } from "../components/PackChatPanel";
import { usePackChat } from "../hooks/usePackChat";
import { usePackChatHistory } from "../hooks/usePackChatHistory";
import type { ProjectTraceability } from "../types";
import type { ConfiguredAgents } from "../hooks/useConfiguredAgents";
import type { UsePackBuilderResult } from "../hooks/usePackBuilder";

interface WorkspacePanelProps {
  data: ProjectTraceability;
  configuredAgents: ConfiguredAgents;
  projectId: string;
  projectName: string;
  pack: UsePackBuilderResult;
  onGoToExport?: () => void;
}

export function WorkspacePanel({
  data, projectName, onGoToExport, pack, projectId,
}: WorkspacePanelProps) {
  const [showPack, setShowPack] = useState(true);

  const chat = usePackChat(data, pack.addTcIds);
  const chatHistory = usePackChatHistory(projectId);

  const testCases = data.nodes.filter((n) => n.type === "test_case");

  const hasData = data.nodes.length > 0;

  if (!hasData) {
    return (
      <div className="flex flex-1 items-center justify-center h-full p-8">
        <div className="text-center max-w-md">
          <FileText className="w-12 h-12 mx-auto mb-3 text-muted-foreground/40" />
          <h3 className="font-semibold mb-1">No artifacts yet</h3>
          <p className="text-sm text-muted-foreground">
            Run DeepSpeci → CaseGeni → Auto-PlayPilot to populate the project, then come back here to assemble packs.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Hero chat area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-gradient-to-b from-background to-muted/10">
        <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-background/70 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-primary/10">
              <Bot className="w-4 h-4 text-primary" />
            </div>
            <div>
              <div className="font-semibold text-sm">Pack Builder Assistant</div>
              <div className="text-[11px] text-muted-foreground">
                Ask in natural language. I find existing test cases and add them to your pack — no generation.
              </div>
            </div>
          </div>
          <Button
            variant={showPack ? "default" : "outline"}
            size="sm"
            className="gap-1.5 h-8"
            onClick={() => setShowPack((v) => !v)}
          >
            <Package className="w-3.5 h-3.5" />
            Pack ({pack.selectedTcIds.length})
          </Button>
        </div>

        <div className="flex-1 overflow-hidden px-4 py-3">
          <PackChatPanel
            chat={chat}
            variant="hero"
            testCases={testCases}
            packTcIds={pack.selectedTcIds}
            onAddOne={(id) => { if (!pack.isSelected(id)) pack.toggle(id); }}
            onRemoveOne={(id) => { if (pack.isSelected(id)) pack.toggle(id); }}
            history={chatHistory.history}
            onSubmitQuery={chatHistory.push}
            onClearHistory={chatHistory.clear}
          />
        </div>
      </div>

      {/* Pack sidebar */}
      {showPack && (
        <PackSidebar
          pack={pack}
          data={data}
          projectName={projectName}
          onClose={() => setShowPack(false)}
          onGoToExport={onGoToExport}
        />
      )}
    </div>
  );
}
