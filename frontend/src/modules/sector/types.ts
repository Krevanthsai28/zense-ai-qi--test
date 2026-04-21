import type { ProductDomainId } from "@/modules/agent/components/DomainSamplePicker";

export type SectorId = "bfsi" | "mcs" | "hls" | "tmt";

export interface SectorConfig {
  id: SectorId;
  label: string;
  fullName: string;
  description: string;
  gradient: string;
  agentIds: string[];
  /** Product domains shown in sample story pickers */
  domains: ProductDomainId[];
  /** Knowledge-base domain keys (matches KB Domain type) */
  kbDomains: string[];
}
