import {
  Bot,
  FolderKanban,
  BarChart3,
  Plug,
  Settings,
  Brain,
  FileCode2,
  MessageSquareCode,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
}

export const mainNavItems: NavItem[] = [
  { path: "/", label: "QI Foundry", icon: Bot },
  // { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { path: "/projects", label: "QI Projects", icon: FolderKanban },
 // { path: "/prompt-hub", label: "QI PromptHub", icon: MessageSquareCode },
  { path: "/knowledge", label: "Knowledge Base", icon: Brain },
  { path: "/analytics", label: "Insights360", icon: BarChart3 },
  { path: "/integrations", label: "Integrations", icon: Plug },
  //{ path: "/blueprint", label: "Blueprint", icon: FileCode2 },
  { path: "/settings", label: "Settings", icon: Settings },
];
