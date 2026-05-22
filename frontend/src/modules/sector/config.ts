import {
  Landmark,
  Factory,
  HeartPulse,
  Cpu,
  type LucideIcon,
} from "lucide-react";
import type { SectorConfig, SectorId } from "./types";

export const SECTORS: Record<SectorId, SectorConfig> = {
  bfsi: {
    id: "bfsi",
    label: "BFSI",
    fullName: "Banking, Financial Services & Insurance",
    description:
      "Digital banking, payments, lending, wealth management, insurance claims and compliance testing",
    gradient: "from-emerald-500 to-teal-600",
    agentIds: [
      "deepspeci",
      "casegeni",
      "test-reviewer",
      "auto-playpilot",
      "datageni",
      "payments-rail",
      "defect-intelligence",
      "predictive-intelligence",
      "test-optimization",
      "knowledge-graph",
      "perf-xi",
      "secure-xi",
    ],
    domains: ["banking", "wms"],
    kbDomains: ["bfsi", "global"],
  },
  mcs: {
    id: "mcs",
    label: "MCS",
    fullName: "Manufacturing, Consumer & Services",
    description:
      "Supply chain, e-commerce, food delivery, retail platforms and consumer service testing",
    gradient: "from-amber-500 to-orange-600",
    agentIds: [
      "deepspeci",
      "casegeni",
      "test-reviewer",
      "auto-playpilot",
      "datageni",
      "defect-intelligence",
      "predictive-intelligence",
      "test-optimization",
      "knowledge-graph",
      "perf-xi",
      "secure-xi",
      "accessibility-intelligence",
    ],
    domains: ["ecommerce", "food-delivery", "travel", "mcs"],
    kbDomains: ["mcs", "retail", "manufacturing", "global"],
  },
  hls: {
    id: "hls",
    label: "HLS",
    fullName: "Healthcare & Life Sciences",
    description:
      "Patient portals, clinical workflows, telemedicine, pharmaceutical compliance and EHR testing",
    gradient: "from-rose-500 to-pink-600",
    agentIds: [
      "deepspeci",
      "casegeni",
      "test-reviewer",
      "auto-playpilot",
      "datageni",
      "defect-intelligence",
      "predictive-intelligence",
      "test-optimization",
      "knowledge-graph",
      "perf-xi",
      "secure-xi",
      "accessibility-intelligence",
    ],
    domains: ["healthcare"],
    kbDomains: ["hls", "healthcare", "global"],
  },
  tmt: {
    id: "tmt",
    label: "TMT",
    fullName: "Technology, Media & Telecom",
    description:
      "SaaS platforms, streaming media, telecom networks, EdTech, travel booking and gaming platforms",
    gradient: "from-violet-500 to-purple-600",
    agentIds: [
      "deepspeci",
      "casegeni",
      "test-reviewer",
      "auto-playpilot",
      "datageni",
      "defect-intelligence",
      "predictive-intelligence",
      "test-optimization",
      "knowledge-graph",
      "perf-xi",
      "secure-xi",
      "accessibility-intelligence",
      "game-xi",
    ],
    domains: ["edtech", "telecom"],
    kbDomains: ["tmt", "global"],
  },
};

export const SECTOR_ICONS: Record<SectorId, LucideIcon> = {
  bfsi: Landmark,
  mcs: Factory,
  hls: HeartPulse,
  tmt: Cpu,
};

export const SECTOR_LIST = Object.values(SECTORS);
