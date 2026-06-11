"use client";

import { useEffect, useState } from "react";
import { DataGeniWorkspace } from "@/modules/agent/datageni/components/DataGeniWorkspace";
import { DataGeniSourceSelector } from "@/modules/agent/datageni/components/DataGeniSourceSelector";

type View = "loading" | "selector" | "workspace";

export default function DataGeniPage() {
  const [view, setView] = useState<View>("loading");
  // Tracks whether the workspace was reached by the user picking card 1 on
  // the selector screen. Only in that case do we pass onBack to the workspace
  // so the back button appears. In pipeline mode this stays false and the
  // workspace renders without any back button.
  const [fromSelector, setFromSelector] = useState(false);

  useEffect(() => {
    // Pipeline launches stash a `pipelineContext` in sessionStorage before
    // navigating here — go straight to the workspace so the existing
    // CaseGeni → DataGeni flow stays intact. Standalone launches from the
    // home screen clear that key, so we show the source selector instead.
    const inPipeline = !!sessionStorage.getItem("pipelineContext");
    setView(inPipeline ? "workspace" : "selector");
  }, []);

  if (view === "loading") return null;

  if (view === "workspace") {
    return (
      <DataGeniWorkspace
        onBack={
          fromSelector
            ? () => {
                setFromSelector(false);
                setView("selector");
              }
            : undefined
        }
      />
    );
  }

  return (
    <DataGeniSourceSelector
      onPickTestCasesAndProse={() => {
        setFromSelector(true);
        setView("workspace");
      }}
    />
  );
}
