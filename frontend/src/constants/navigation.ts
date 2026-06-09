import {
  Bot,
  FolderKanban,
  BarChart3,
  Plug,
  Settings,
  Brain,
  FileCode2,
  MessageSquareCode,
  Landmark,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** When true, opens in a new browser tab via target="_blank". */
  external?: boolean;
}

export const mainNavItems: NavItem[] = [
  { path: "/", label: "QI Foundry", icon: Bot },
  // { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { path: "/projects", label: "QI Projects", icon: FolderKanban },
  { path: "/prompt-hub", label: "QI PromptHub", icon: MessageSquareCode },
  { path: "/knowledge", label: "Knowledge Base", icon: Brain },
  { path: "/analytics", label: "Insights360", icon: BarChart3 },
  { path: "/integrations", label: "Integrations", icon: Plug },
  //{ path: "/blueprint", label: "Blueprint", icon: FileCode2 },
  // { path: "https://digital-onboarding-fe.bravesky-d9f9eeb7.eastus2.azurecontainerapps.io/dashboard", label: "BFSI Onboarding Agent", icon: Landmark, external: true },
  { path: "/settings", label: "Settings", icon: Settings },
];
