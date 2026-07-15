"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, AlertCircle } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

interface InputPanelProps {
  onAnalyze: (changeRequest: string) => void;
  disabled?: boolean;
  isLoading?: boolean;
  error?: string | null;
}

export function InputPanel({ onAnalyze, disabled = false, isLoading = false, error }: InputPanelProps) {
  const [changeRequest, setChangeRequest] = useState("");

  const handleAnalyze = () => {
    if (changeRequest.trim()) {
      onAnalyze(changeRequest);
    }
  };

  return (
    <Card className="border-0 shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Analyze Change Request Impact</CardTitle>
        <CardDescription>
          Describe the change request and we'll analyze its impact on existing test cases
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700">
            <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
            <p className="text-sm">{error}</p>
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-sm font-medium text-foreground">
            Change Request Description *
          </label>
          <Textarea
            placeholder="e.g., Add two-factor authentication to login flow, or Implement database connection pooling..."
            value={changeRequest}
            onChange={(e) => setChangeRequest(e.target.value)}
            disabled={disabled || isLoading}
            rows={6}
            className="resize-none"
          />
          <p className="text-xs text-muted-foreground">
            Provide a clear, detailed description of the change request. The more specific you are, the more
            accurate the impact analysis will be.
          </p>
        </div>

        <Button
          className="w-full"
          size="lg"
          disabled={!changeRequest.trim() || disabled || isLoading}
          onClick={handleAnalyze}
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Analyzing Impact...
            </>
          ) : (
            "Analyze Impact"
          )}
        </Button>

        <div className="grid grid-cols-3 gap-2 p-3 bg-muted/30 rounded-lg text-center text-xs">
          <div>
            <div className="font-semibold text-foreground">Quick Tip</div>
            <p className="text-muted-foreground">Be specific about:</p>
          </div>
          <div className="text-left text-muted-foreground">
            • What changed<br />
            • Why it changed<br />
            • Affected modules
          </div>
          <div className="text-left text-muted-foreground">
            • Expected scope<br />
            • Dependencies<br />
            • Migration impact
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
