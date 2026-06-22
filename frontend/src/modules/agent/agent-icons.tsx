import {
  FileSearch,
  FlaskConical,
  Database,
  Bot,
  BarChart3,
  Bug,
  Brain,
  Gauge,
  Network,
  Zap,
  ShieldCheck,
  Accessibility,
  ClipboardCheck,
  Banknote,
  Eye,
  ScanText,
  type LucideIcon,
  Gamepad2,
  GitBranch,
} from "lucide-react";

export interface AgentIconConfig {
  Icon: LucideIcon;
  /** Tailwind gradient bg classes — used for card icon and workspace header */
  gradient: string;
  /** Tailwind solid bg — used for smaller icon badges */
  solidBg: string;
  /** Tailwind text color for the icon itself */
  iconColor: string;
  /** Tailwind border color for cards */
  borderColor: string;
}

export const AGENT_ICONS: Record<string, AgentIconConfig> = {
  deepspeci: {
    Icon: FileSearch,
    gradient: "from-blue-500 to-blue-600",
    solidBg: "bg-blue-100 dark:bg-blue-900/30",
    iconColor: "text-blue-600 dark:text-blue-400",
    borderColor: "border-blue-500/50",
  },
  casegeni: {
    Icon: FlaskConical,
    gradient: "from-emerald-500 to-emerald-600",
    solidBg: "bg-emerald-100 dark:bg-emerald-900/30",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    borderColor: "border-emerald-500/50",
  },
  "test-reviewer": {
    Icon: ClipboardCheck,
    gradient: "from-lime-500 to-emerald-600",
    solidBg: "bg-lime-100 dark:bg-lime-900/30",
    iconColor: "text-lime-600 dark:text-lime-400",
    borderColor: "border-lime-500/50",
  },
  datageni: {
    Icon: Database,
    gradient: "from-cyan-500 to-cyan-600",
    solidBg: "bg-cyan-100 dark:bg-cyan-900/30",
    iconColor: "text-cyan-600 dark:text-cyan-400",
    borderColor: "border-cyan-500/50",
  },
  "payments-rail": {
    Icon: Banknote,
    gradient: "from-sky-500 to-blue-600",
    solidBg: "bg-sky-100 dark:bg-sky-900/30",
    iconColor: "text-sky-600 dark:text-sky-400",
    borderColor: "border-sky-500/50",
  },
  "auto-playpilot": {
    Icon: Bot,
    gradient: "from-amber-500 to-amber-600",
    solidBg: "bg-amber-100 dark:bg-amber-900/30",
    iconColor: "text-amber-600 dark:text-amber-400",
    borderColor: "border-amber-500/50",
  },
  insights360: {
    Icon: BarChart3,
    gradient: "from-purple-500 to-purple-600",
    solidBg: "bg-purple-100 dark:bg-purple-900/30",
    iconColor: "text-purple-600 dark:text-purple-400",
    borderColor: "border-purple-500/50",
  },
  "defect-intelligence": {
    Icon: Bug,
    gradient: "from-rose-500 to-rose-600",
    solidBg: "bg-rose-100 dark:bg-rose-900/30",
    iconColor: "text-rose-600 dark:text-rose-400",
    borderColor: "border-rose-500/50",
  },
  "predictive-intelligence": {
    Icon: Brain,
    gradient: "from-violet-500 to-violet-600",
    solidBg: "bg-violet-100 dark:bg-violet-900/30",
    iconColor: "text-violet-600 dark:text-violet-400",
    borderColor: "border-violet-500/50",
  },
  "test-optimization": {
    Icon: Gauge,
    gradient: "from-teal-500 to-teal-600",
    solidBg: "bg-teal-100 dark:bg-teal-900/30",
    iconColor: "text-teal-600 dark:text-teal-400",
    borderColor: "border-teal-500/50",
  },
  "knowledge-graph": {
    Icon: Network,
    gradient: "from-indigo-500 to-indigo-600",
    solidBg: "bg-indigo-100 dark:bg-indigo-900/30",
    iconColor: "text-indigo-600 dark:text-indigo-400",
    borderColor: "border-indigo-500/50",
  },
  "perf-xi": {
    Icon: Zap,
    gradient: "from-pink-500 to-pink-600",
    solidBg: "bg-pink-100 dark:bg-pink-900/30",
    iconColor: "text-pink-600 dark:text-pink-400",
    borderColor: "border-pink-500/50",
  },
  "secure-xi": {
    Icon: ShieldCheck,
    gradient: "from-red-500 to-red-600",
    solidBg: "bg-red-100 dark:bg-red-900/30",
    iconColor: "text-red-600 dark:text-red-400",
    borderColor: "border-red-500/50",
  },
  "accessibility-intelligence": {
    Icon: Accessibility,
    gradient: "from-orange-500 to-orange-600",
    solidBg: "bg-orange-100 dark:bg-orange-900/30",
    iconColor: "text-orange-600 dark:text-orange-400",
    borderColor: "border-orange-500/50",
  },
  "game-xi": {
    Icon: Gamepad2,
    gradient: "from-teal-400 to-emerald-600",
    solidBg: "bg-teal-100 dark:bg-teal-900/30",
    iconColor: "text-teal-600 dark:text-teal-400",
    borderColor: "border-teal-500/50",
  },
  "visual-detector": {
    Icon: Eye,
    gradient: "from-blue-500 to-violet-600",
    solidBg: "bg-blue-100 dark:bg-violet-900/30",
    iconColor: "text-blue-600 dark:text-violet-400",
    borderColor: "border-violet-500/50",
  },
  "pdf-validator": {
    Icon: ScanText,
    gradient: "from-fuchsia-500 to-rose-600",
    solidBg: "bg-fuchsia-100 dark:bg-fuchsia-900/30",
    iconColor: "text-fuchsia-600 dark:text-fuchsia-400",
    borderColor: "border-fuchsia-500/50",
  },
  "impact-analyzer": {
    Icon: GitBranch,
    gradient: "from-purple-500 to-pink-600",
    solidBg: "bg-purple-100 dark:bg-purple-900/30",
    iconColor: "text-purple-600 dark:text-purple-400",
    borderColor: "border-purple-500/50",
  },
};

/** Fallback config for unknown agent IDs */
const FALLBACK: AgentIconConfig = {
  Icon: Bot,
  gradient: "from-slate-500 to-slate-600",
  solidBg: "bg-slate-100 dark:bg-slate-900/30",
  iconColor: "text-slate-600 dark:text-slate-400",
  borderColor: "border-slate-500/50",
};

export function getAgentIcon(agentId: string): AgentIconConfig {
  // Direct match first, then try base ID (strips :mode suffix for pipeline sub-cards)
  return AGENT_ICONS[agentId] ?? AGENT_ICONS[agentId.split(":")[0]] ?? FALLBACK;
}
