"use client";

import React, { createContext, useContext, useState, ReactNode, useMemo } from "react";

export interface ControlPlaneState {
  globalTemperature: number;
  agentTemperatureOverrides: Record<number, number>;
  selectedModel: string;
  agentModelOverrides: Record<number, string>;
}

export interface ControlPlaneContextValue {
  controlPlane: ControlPlaneState;
  updateGlobalTemperature: (value: number) => void;
  updateAgentTemperature: (agentId: number, value: number | null) => void;
  updateGlobalModel: (model: string) => void;
  updateAgentModel: (agentId: number, model: string | null) => void;
  resolveEffectiveTemperature: (agentId?: number) => number;
  resolveEffectiveModel: (agentId?: number) => string;
}

const defaultState: ControlPlaneState = {
  globalTemperature: 0.1,
  agentTemperatureOverrides: {},
  selectedModel: "Gemini Flash",
  agentModelOverrides: {},
};

const ControlPlaneContext = createContext<ControlPlaneContextValue | undefined>(undefined);

export function ControlPlaneProvider({ children }: { children: ReactNode }) {
  const [controlPlane, setControlPlane] = useState<ControlPlaneState>(defaultState);

  const updateGlobalTemperature = (value: number) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : controlPlane.globalTemperature));
    setControlPlane((prev) => ({
      ...prev,
      globalTemperature: clamped,
    }));
  };

  const updateAgentTemperature = (agentId: number, value: number | null) => {
    setControlPlane((prev) => {
      const nextOverrides = { ...prev.agentTemperatureOverrides };
      if (value === null) {
        delete nextOverrides[agentId];
      } else {
        const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : prev.globalTemperature));
        nextOverrides[agentId] = clamped;
      }
      return {
        ...prev,
        agentTemperatureOverrides: nextOverrides,
      };
    });
  };

  const updateGlobalModel = (model: string) => {
    setControlPlane((prev) => ({
      ...prev,
      selectedModel: model,
    }));
  };

  const updateAgentModel = (agentId: number, model: string | null) => {
    setControlPlane((prev) => {
      const nextOverrides = { ...prev.agentModelOverrides };
      if (!model) {
        delete nextOverrides[agentId];
      } else {
        nextOverrides[agentId] = model;
      }
      return {
        ...prev,
        agentModelOverrides: nextOverrides,
      };
    });
  };

  const resolveEffectiveTemperature = (agentId?: number): number => {
    if (agentId != null) {
      const override = controlPlane.agentTemperatureOverrides[agentId];
      if (typeof override === "number") {
        return override;
      }
    }
    return controlPlane.globalTemperature;
  };

  const resolveEffectiveModel = (agentId?: number): string => {
    if (agentId != null) {
      const override = controlPlane.agentModelOverrides[agentId];
      if (override) {
        return override;
      }
    }
    return controlPlane.selectedModel;
  };

  const value = useMemo<ControlPlaneContextValue>(
    () => ({
      controlPlane,
      updateGlobalTemperature,
      updateAgentTemperature,
      updateGlobalModel,
      updateAgentModel,
      resolveEffectiveTemperature,
      resolveEffectiveModel,
    }),
    [controlPlane]
  );

  return <ControlPlaneContext.Provider value={value}>{children}</ControlPlaneContext.Provider>;
}

export function useControlPlane(): ControlPlaneContextValue {
  const ctx = useContext(ControlPlaneContext);
  if (!ctx) {
    throw new Error("useControlPlane must be used within a ControlPlaneProvider");
  }
  return ctx;
}
