"use client";

import { SharedAutoPlayPilotLayout } from "@/modules/agent/auto-playpilot/components/SharedAutoPlayPilotLayout";
import { ConfigForm } from "@/modules/agent/auto-playpilot/components/ConfigForm";

export default function CodeConversionPage() {
  return (
    <SharedAutoPlayPilotLayout mode="code-conversion">
      {(ctx) => (
        <ConfigForm
          config={ctx.config}
          onConfigChange={ctx.setConfig}
          onSubmit={ctx.run}
          disabled={false}
          forcedMode="code-conversion"
        />
      )}
    </SharedAutoPlayPilotLayout>
  );
}
