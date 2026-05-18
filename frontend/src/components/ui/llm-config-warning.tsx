"use client";

import { useState, useEffect } from "react";
import { AlertTriangle, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { hasLLMConfigured, onConnectedLLMsChange } from "@/modules/integrations/services/integration.service";

interface LLMConfigWarningProps {
  className?: string;
}

export function LLMConfigWarning({ className }: LLMConfigWarningProps) {
  // Re-check when the backend cache refreshes.
  const [configured, setConfigured] = useState(() => hasLLMConfigured());
  useEffect(() => onConnectedLLMsChange(() => setConfigured(hasLLMConfigured())), []);

  if (typeof window === "undefined") return null;
  if (configured) return null;
  
  return (
    <div className={`flex items-center gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/30 ${className}`}>
      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
      <div className="flex-1">
        <p className="font-medium text-amber-800 dark:text-amber-200">No LLM Provider Configured</p>
        <p className="text-sm text-amber-700 dark:text-amber-300">
          Configure a Gemini or other LLM provider in Integrations to enable AI-powered analysis.
        </p>
      </div>
      <Link href="/integrations">
        <Button variant="outline" size="sm" className="gap-2 border-amber-300 hover:bg-amber-100 dark:border-amber-700 dark:hover:bg-amber-900/30">
          <Settings className="w-4 h-4" />
          Configure
        </Button>
      </Link>
    </div>
  );
}
