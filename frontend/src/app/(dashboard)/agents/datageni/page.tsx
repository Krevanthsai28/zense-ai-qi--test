"use client";

import { useEffect, useState } from "react";
import { DataGeniWorkspace } from "@/modules/agent/datageni/components/DataGeniWorkspace";
import { DataGeniSourceSelector } from "@/modules/agent/datageni/components/DataGeniSourceSelector";

type View = "loading" | "selector" | "workspace";

export default function DataGeniPage() {
  const [view, setView] = useState<View>("loading");

  useEffect(() => {
    // Pipeline launches stash a `pipelineContext` in sessionStorage before
    // navigating here — go straight to the workspace so the existing
    // CaseGeni → DataGeni flow stays intact. Standalone launches from the
    // home screen clear that key, so we show the source selector instead.
    const inPipeline = !!sessionStorage.getItem("pipelineContext");
    setView(inPipeline ? "workspace" : "selector");
  }, []);

  if (view === "loading") return null;
  if (view === "workspace") return <DataGeniWorkspace />;
  return <DataGeniSourceSelector onPickTestCasesAndProse={() => setView("workspace")} />;
}
