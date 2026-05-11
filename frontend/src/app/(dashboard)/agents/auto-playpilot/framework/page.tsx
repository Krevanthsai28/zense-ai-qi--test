"use client";

import { SharedAutoPlayPilotLayout } from "@/modules/agent/auto-playpilot/components/SharedAutoPlayPilotLayout";
import { ConfigForm } from "@/modules/agent/auto-playpilot/components/ConfigForm";
import { PipelineConfigForm } from "@/modules/agent/auto-playpilot/components/PipelineConfigForm";

export default function FrameworkGenerationPage() {
  return (
    <SharedAutoPlayPilotLayout mode="framework">
      {(ctx) => {
        // If pipeline input from CaseGeni is available and user wants to use it
        if (
          ctx.pipelineInput &&
          ctx.pipelineInput.test_cases?.length > 0 &&
          ctx.usePipelineInput
        ) {
          return (
            <PipelineConfigForm
              testCases={ctx.pipelineInput.test_cases}
              config={ctx.config}
              onConfigChange={ctx.setConfig}
              onSubmit={ctx.run}
              onUseManualInput={() => ctx.setUsePipelineInput(false)}
              humanInLoop={ctx.pipelineContext?.humanInLoop}
              mode="framework"
            />
          );
        }

        return (
          <ConfigForm
            config={ctx.config}
            onConfigChange={ctx.setConfig}
            onSubmit={ctx.run}
            disabled={false}
            forcedMode="framework"
            pipelineAvailable={
              !!ctx.pipelineInput && ctx.pipelineInput.test_cases?.length > 0
            }
            onUsePipelineInput={() => ctx.setUsePipelineInput(true)}
          />
        );
      }}
    </SharedAutoPlayPilotLayout>
  );
}
