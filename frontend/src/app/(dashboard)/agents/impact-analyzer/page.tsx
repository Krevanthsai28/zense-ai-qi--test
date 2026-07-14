"use client";

import { ImpactAnalyzerWorkspace } from "@/modules/agent/impact-analyzer/components/ImpactAnalyzerWorkspace";
import { Suspense } from "react";

function LoadingFallback() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Change Impact Analyzer</h1>
      <p className="text-muted-foreground">Loading...</p>
    </div>
  );
}

export default function ImpactAnalyzerPage() {
  return (
    <Suspense fallback={<LoadingFallback />}>
      <ImpactAnalyzerWorkspace />
    </Suspense>
  );
}
