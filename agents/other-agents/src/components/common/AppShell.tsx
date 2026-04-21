"use client";

import React, { useState, useEffect, PropsWithChildren } from "react";
import { Menu, X, Sun, Moon } from "lucide-react";
import { useControlPlane } from "@/components/common/ControlPlaneContext";
import { useSession } from "@/components/common/SessionContext";
import { getAllAgents } from "@/agents/registry";
import JiraConnectorView from "@/components/common/JiraConnectorView";
import Logo from "@/components/common/Logo";
import Breadcrumbs from "@/components/common/Breadcrumbs";
import { RequirementsPhase } from "@/components/agents/requirement-evaluation/RequirementsPhase";

type ShellView = "none" | "temperature" | "model" | "jira" | "requirements";

const modelOptions = [
  "Gemini Flash",
  "Gemini Pro",
  "GPT-4",
  "GPT-4o",
  "GPT-5",
  "Claude Sonnet 3.5",
  "Claude Opus 3",
];

const AppShell: React.FC<PropsWithChildren> = ({ children }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeShellView, setActiveShellView] = useState<ShellView>("none");
  const [isDark, setIsDark] = useState(false);
  
  // Use global session context
  const { session, setSession, error, setError } = useSession();

  // Initialise theme from localStorage / system preference
  useEffect(() => {
    const stored = localStorage.getItem('zqi-theme');
    if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }
  }, []);

  const toggleTheme = () => {
    const html = document.documentElement;
    html.classList.add('transitioning-theme');
    if (isDark) {
      html.classList.remove('dark');
      localStorage.setItem('zqi-theme', 'light');
    } else {
      html.classList.add('dark');
      localStorage.setItem('zqi-theme', 'dark');
    }
    setIsDark(!isDark);
    // Remove transition helper class after animation settles
    setTimeout(() => html.classList.remove('transitioning-theme'), 500);
  };

  const {
    controlPlane,
    updateGlobalTemperature,
    updateAgentTemperature,
    updateGlobalModel,
    updateAgentModel,
    resolveEffectiveTemperature,
    resolveEffectiveModel,
  } = useControlPlane();

  const toggleSidebar = () => setIsSidebarOpen((open) => !open);
  const closeSidebar = () => setIsSidebarOpen(false);

  const handleOpenTemperatureSettings = () => {
    setActiveShellView("temperature");
    closeSidebar();
  };

  const handleOpenModelSelection = () => {
    setActiveShellView("model");
    closeSidebar();
  };

  const handleOpenJiraConnector = () => {
    setActiveShellView("jira");
    closeSidebar();
  };

  const handleOpenRequirements = () => {
    setActiveShellView("requirements");
    closeSidebar();
  };

  const handleCloseConfigView = () => {
    setActiveShellView("none");
  };

  const renderJiraConnectorView = () => {
    return <JiraConnectorView onClose={handleCloseConfigView} />;
  };

  const renderRequirementsView = () => {
    return (
      <div className="min-h-screen zqi-bg-mesh">
        <div className="zqi-particles" aria-hidden="true" />
        <div className="relative z-10">
          <RequirementsPhase
            session={session}
            setSession={setSession}
            onBack={handleCloseConfigView}
            error={error}
            setError={setError}
          />
        </div>
      </div>
    );
  };

  const handleGlobalTemperatureChange = (value: number) => {
    updateGlobalTemperature(value);
  };

  const handleAgentTemperatureChange = (agentId: number, value: number | null) => {
    updateAgentTemperature(agentId, value);
  };

  const handleGlobalModelChange = (model: string) => {
    updateGlobalModel(model);
  };

  const handleAgentModelChange = (agentId: number, model: string | null) => {
    updateAgentModel(agentId, model);
  };

  const renderTemperatureSettingsView = () => {
    const agents = getAllAgents();

    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Creativity Control</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Controls output randomness globally and per agent.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseConfigView}
            className="text-sm text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
          >
            Done
          </button>
        </div>

        {/* Global Temperature */}
        <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Global Temperature</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
            Controls default output randomness for all agents.
          </p>

          <div className="flex flex-col md:flex-row md:items-center gap-4">
            <div className="flex-1">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={controlPlane.globalTemperature}
                onChange={(e) => handleGlobalTemperatureChange(parseFloat(e.target.value))}
                className="w-full"
              />
            </div>
            <div className="w-28">
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={controlPlane.globalTemperature.toFixed(2)}
                onChange={(e) => {
                  const raw = parseFloat(e.target.value);
                  if (Number.isNaN(raw)) return;
                  handleGlobalTemperatureChange(raw);
                }}
                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded-md text-sm text-right dark:bg-slate-700 dark:text-slate-200"
              />
            </div>
          </div>
        </section>

        {/* Agent-wise Overrides */}
        <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Agent-wise Temperature Overrides</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
            Configure specific temperatures per agent, or inherit the global setting.
          </p>

          <div className="space-y-4">
            {agents.map((agent) => {
              const overrideValue = controlPlane.agentTemperatureOverrides[agent.id];
              const hasOverride = typeof overrideValue === "number";
              const effective = resolveEffectiveTemperature(agent.id);

              return (
                <div
                  key={agent.id}
                  className="border border-slate-200 dark:border-slate-700/50 rounded-lg p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{agent.name}</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {hasOverride ? (
                        <>Override active (effective: {effective.toFixed(2)})</>
                      ) : (
                        <>Using global setting (effective: {effective.toFixed(2)})</>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full md:w-auto md:min-w-[260px]">
                    <button
                      type="button"
                      onClick={() =>
                        hasOverride
                          ? handleAgentTemperatureChange(agent.id, null)
                          : handleAgentTemperatureChange(agent.id, controlPlane.globalTemperature)
                      }
                      className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${{
                        true: "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-700/40",
                        false: "bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600",
                      }[String(hasOverride) as "true" | "false"]}`}
                    >
                      {hasOverride ? "Reset to Default" : "Customize"}
                    </button>

                    {hasOverride && (
                      <div className="flex-1 flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={overrideValue}
                          onChange={(e) =>
                            handleAgentTemperatureChange(agent.id, parseFloat(e.target.value))
                          }
                          className="flex-1"
                        />
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.05}
                          value={overrideValue.toFixed(2)}
                          onChange={(e) => {
                            const raw = parseFloat(e.target.value);
                            if (Number.isNaN(raw)) return;
                            handleAgentTemperatureChange(agent.id, raw);
                          }}
                          className="w-20 px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded-md text-sm text-right dark:bg-slate-700 dark:text-slate-200"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  };

  const renderModelSelectionView = () => {
    const agents = getAllAgents();

    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">AI Model</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Choose the default LLM model and agent-level overrides.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseConfigView}
            className="text-sm text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
          >
            Done
          </button>
        </div>

        {/* Global Model */}
        <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Global Model</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
            Default model used by agents unless an override is configured.
          </p>

          <select
            value={controlPlane.selectedModel}
            onChange={(e) => handleGlobalModelChange(e.target.value)}
            className="mt-1 block w-full max-w-xs px-3 py-2 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 dark:text-slate-200 rounded-md shadow-sm text-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500"
          >
            {modelOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </section>

        {/* Agent-wise Overrides */}
        <section className="bg-white dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/50 p-6 shadow-sm">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Agent-wise Model Overrides</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
            Specify different models per agent where needed.
          </p>

          <div className="space-y-4">
            {agents.map((agent) => {
              const overrideModel = controlPlane.agentModelOverrides[agent.id];
              const hasOverride = !!overrideModel;
              const effectiveModel = resolveEffectiveModel(agent.id);

              return (
                <div
                  key={agent.id}
                  className="border border-slate-200 dark:border-slate-700/50 rounded-lg p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{agent.name}</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {hasOverride ? (
                        <>Override active (effective: {effectiveModel})</>
                      ) : (
                        <>Using global model (effective: {effectiveModel})</>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full md:w-auto md:min-w-[260px]">
                    <button
                      type="button"
                      onClick={() =>
                        hasOverride
                          ? handleAgentModelChange(agent.id, null)
                          : handleAgentModelChange(agent.id, controlPlane.selectedModel)
                      }
                      className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${{
                        true: "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-700/40",
                        false: "bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600",
                      }[String(hasOverride) as "true" | "false"]}`}
                    >
                      {hasOverride ? "Reset to Default" : "Customize"}
                    </button>

                    {hasOverride && (
                      <select
                        value={overrideModel}
                        onChange={(e) => handleAgentModelChange(agent.id, e.target.value)}
                        className="mt-1 block w-full max-w-xs px-3 py-2 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 dark:text-slate-200 rounded-md shadow-sm text-sm focus:outline-none focus:ring-indigo-500 focus:border-indigo-500"
                      >
                        {modelOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  };

  return (
    <div className="min-h-screen zqi-bg-mesh flex flex-col transition-colors">
      {/* Skip to content — visible only on keyboard focus */}
      <a
        href="#main-content"
        className="zqi-skip-link"
      >
        Skip to main content
      </a>

      {/* Header */}
      <header className="zqi-header z-20 relative">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={isSidebarOpen ? "Close navigation" : "Open navigation"}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200/70 dark:border-slate-700/50 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300/70 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-indigo-400"
              >
                {isSidebarOpen ? (
                  <X className="w-4.5 h-4.5" />
                ) : (
                  <Menu className="w-4.5 h-4.5" />
                )}
              </button>
              <div className="flex-shrink-0">
                <Logo size={30} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:block text-xs font-medium text-slate-400 dark:text-slate-500 tracking-wide uppercase">
                QI Platform
              </div>
              {/* Dark / Light toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200/70 dark:border-slate-700/50 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-indigo-400 transition-colors"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main id="main-content" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 relative">
        <Breadcrumbs />
        <div className="zqi-fade-in">
          {activeShellView === "temperature" && renderTemperatureSettingsView()}
          {activeShellView === "model" && renderModelSelectionView()}
          {activeShellView === "jira" && renderJiraConnectorView()}
          {activeShellView === "requirements" && renderRequirementsView()}
          {activeShellView === "none" && children}
        </div>
      </main>

      {/* Footer */}
      <footer className="zqi-header mt-auto border-t border-slate-200/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <p className="text-center text-xs font-medium text-slate-400 tracking-wide">Built by Zensar Technologies</p>
        </div>
      </footer>

      {/* Sidebar overlay */}
      <div
        className={`fixed inset-0 z-30 transition-opacity duration-300 bg-slate-900/25 backdrop-blur-sm ${
          isSidebarOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        onClick={closeSidebar}
      />

      {/* Sidebar panel */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 max-w-full bg-white/90 dark:bg-slate-900/95 backdrop-blur-2xl border-r border-slate-200/40 dark:border-slate-700/30 shadow-2xl transform transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-full flex flex-col">
          <div className="flex items-center justify-between px-4 py-4 border-b border-slate-200 dark:border-slate-700/50">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">Navigation</span>
            <button
              type="button"
              onClick={closeSidebar}
              aria-label="Close navigation"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
            {/* Configuration Section */}
            <section>
              <h2 className="text-xs font-semibold text-slate-500 tracking-wide uppercase mb-2">
                Configuration
              </h2>
              <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <button
                  type="button"
                  onClick={handleOpenTemperatureSettings}
                  className={`w-full text-left px-2 py-1.5 rounded-md border text-sm transition-colors ${
                    activeShellView === "temperature"
                      ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-700/40 text-indigo-700 dark:text-indigo-400"
                      : "border-dashed border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                  }`}
                >
                  Creativity Control
                </button>
                <button
                  type="button"
                  onClick={handleOpenModelSelection}
                  className={`w-full text-left px-2 py-1.5 rounded-md border text-sm transition-colors ${
                    activeShellView === "model"
                      ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-700/40 text-indigo-700 dark:text-indigo-400"
                      : "border-dashed border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                  }`}
                >
                  AI Model
                </button>
              </div>
            </section>

            {/* Requirement Management Section */}
            <section>
              <h2 className="text-xs font-semibold text-slate-500 tracking-wide uppercase mb-2">
                Requirement Management
              </h2>
              <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <button
                  type="button"
                  onClick={handleOpenRequirements}
                  className={`w-full text-left px-2 py-1.5 rounded-md border text-sm transition-colors ${
                    activeShellView === "requirements"
                      ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-700/40 text-indigo-700 dark:text-indigo-400"
                      : "border-dashed border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                  }`}
                >
                  Requirements Agent
                </button>

                <button
                  type="button"
                  onClick={handleOpenJiraConnector}
                  className={`w-full text-left px-2 py-1.5 rounded-md border text-sm transition-colors ${
                    activeShellView === "jira"
                      ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-700/40 text-indigo-700 dark:text-indigo-400"
                      : "border-dashed border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-200 dark:hover:border-slate-700"
                  }`}
                >
                  Jira Connector
                </button>

                <button
                  type="button"
                  className="w-full text-left px-2 py-1.5 rounded-md border border-dashed border-transparent text-slate-400 cursor-default"
                  disabled
                >
                  (Reserved)
                </button>
              </div>
            </section>
          </div>
        </div>
      </aside>
    </div>
  );
};

export default AppShell;
