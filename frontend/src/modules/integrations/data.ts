import type { LLMProvider, ExternalSource } from "./types";

export const llmProviders: LLMProvider[] = [
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT-5.4 and GPT-4 models from OpenAI via api.openai.com",
    logo: "https://static.vecteezy.com/system/resources/previews/022/841/109/non_2x/chatgpt-logo-transparent-background-free-png.png",
    models: ["gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano", "gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    description: "Google's multimodal AI model with powerful reasoning capabilities",
    logo: "https://www.gstatic.com/lamda/images/gemini_sparkle_v002_d4735304ff6292a690345.svg",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.5-flash-lite"],
  },
  {
    id: "claude",
    name: "Anthropic Claude",
    description: "Constitutional AI for safe and helpful responses",
    logo: "https://cyclr.com/wp-content/uploads/2025/05/Claude-ai-logo.png",
    models: ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"],
  },
  {
    id: "llama",
    name: "Meta Llama",
    description: "Open-source large language model from Meta",
    logo: "https://brandlogos.net/wp-content/uploads/2025/08/meta_ai-logo_brandlogos.net_xjwry-512x504.png",
    models: ["llama-3.3-70b", "llama-3.1-8b"],
  },
  {
    id: "mistral",
    name: "Mistral AI",
    description: "Efficient and powerful open-weight models",
    logo: "https://raw.githubusercontent.com/lobehub/lobe-icons/refs/heads/master/packages/static-png/dark/mistral-color.png",
    models: ["mistral-large-latest", "mistral-medium-latest"],
  },
  {
    id: "cohere",
    name: "Cohere",
    description: "Enterprise-focused language AI platform",
    logo: "https://raw.githubusercontent.com/lobehub/lobe-icons/refs/heads/master/packages/static-png/dark/cohere-color.png",
    models: ["command-r-plus", "command-r"],
  },
  {
    id: "azure-foundry",
    name: "Azure AI Foundry",
    description: "Unified access to all models deployed in your Azure AI Foundry resource via a single endpoint",
    logo: "https://azure.microsoft.com/svghandler/ai-services/?width=96",
    models: [
      // OpenAI
      "gpt-5.4", "gpt-5.4-pro", "gpt-5.4-mini", "gpt-5.4-nano",
      "gpt-4o", "gpt-4o-mini", "gpt-4-turbo",
      // Anthropic Claude
      "claude-opus-4-6", "claude-sonnet-4-6", "claude-sonnet-4-5", "claude-haiku-4-5",
      // Meta Llama
      "Llama-3.3-70B-Instruct", "Llama-3.1-70B-Instruct", "Llama-3.1-8B-Instruct",
      // Mistral
      "Mistral-Large-2", "Mistral-Small-3.1", "mistral-large-latest", "mistral-medium-latest", "codestral-latest", "Ministral-3B",
      // xAI Grok
      "grok-4.2", "grok-3",
      // DeepSeek
      "deepseek-r1", "deepseek-v3",
      // Cohere
      "command-r-plus", "command-r",
    ],
  },
];

export const externalSources: ExternalSource[] = [
  // Project Planners
  {
    id: "jira",
    name: "Jira",
    description: "Atlassian's project management and issue tracking tool",
    logo: "https://cdn.worldvectorlogo.com/logos/jira-1.svg",
    category: "Project Planners",
  },
  {
    id: "azure-boards",
    name: "Azure DevOps Boards",
    description: "Microsoft's agile planning and portfolio management tool",
    logo: "https://cdn.worldvectorlogo.com/logos/azure-boards.svg",
    category: "Project Planners",
  },
  {
    id: "monday",
    name: "Monday.com",
    description: "Work operating system for teams",
    logo: "https://1009ce1c.delivery.rocketcdn.me/wp-content/uploads/2024/06/21.png",
    category: "Project Planners",
  },
  {
    id: "asana",
    name: "Asana",
    description: "Project management and team collaboration platform",
    logo: "https://cdn.worldvectorlogo.com/logos/asana-logo.svg",
    category: "Project Planners",
  },
  {
    id: "trello",
    name: "Trello",
    description: "Visual collaboration tool with boards and cards",
    logo: "https://cdn.worldvectorlogo.com/logos/trello.svg",
    category: "Project Planners",
  },
  {
    id: "clickup",
    name: "ClickUp",
    description: "All-in-one productivity platform",
    logo: "https://clickup.com/images/for-se-page/clickup.png",
    category: "Project Planners",
  },

  // Testing Tools
  {
    id: "testrail",
    name: "TestRail",
    description: "Test case management software",
    logo: "https://media.licdn.com/dms/image/v2/C560BAQFEHwRUizocig/company-logo_200_200/company-logo_200_200/0/1679697418730/testrail_logo?e=2147483647&v=beta&t=e2Ce8Rh7_6fdwPsXHgbfof9BsE-as1k24KRPE-W4Q-U",
    category: "Testing Tools",
  },
  {
    id: "zephyr",
    name: "Zephyr Scale",
    description: "Test management for Jira",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQ_9-AzJAaYvmbcQXZ8Pmy6ULJaWRXaNzcWhg&s",
    category: "Testing Tools",
  },
  {
    id: "qtest",
    name: "qTest",
    description: "Agile test management platform",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSO58gfKJZSqIeJ08GGronIfGMYt88J6WDdFA&s",
    category: "Testing Tools",
  },
  {
    id: "testmo",
    name: "Testmo",
    description: "Modern test management software",
    logo: "https://avatars.githubusercontent.com/u/70464805?s=280&v=4",
    category: "Testing Tools",
  },
  {
    id: "xray",
    name: "Xray",
    description: "Test management app for Jira",
    logo: "https://pbs.twimg.com/profile_images/1034362081141817344/Yv4OcNVG_400x400.jpg",
    category: "Testing Tools",
  },

  // Deployment & CI/CD
  {
    id: "jenkins",
    name: "Jenkins",
    description: "Open source automation server",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e9/Jenkins_logo.svg/960px-Jenkins_logo.svg.png",
    category: "Deployment & CI/CD",
  },
  {
    id: "github-actions",
    name: "GitHub Actions",
    description: "Automate workflows from your GitHub repository",
    logo: "https://cdn-icons-png.flaticon.com/256/25/25231.png",
    category: "Deployment & CI/CD",
  },
  {
    id: "gitlab-ci",
    name: "GitLab CI/CD",
    description: "Built-in continuous integration and deployment",
    logo: "https://images.icon-icons.com/2699/PNG/512/gitlab_logo_icon_169112.png",
    category: "Deployment & CI/CD",
  },
  {
    id: "circleci",
    name: "CircleCI",
    description: "Continuous integration and delivery platform",
    logo: "https://upload.wikimedia.org/wikipedia/commons/thumb/8/82/Circleci-icon-logo.svg/1280px-Circleci-icon-logo.svg.png",
    category: "Deployment & CI/CD",
  },
  {
    id: "azure-pipelines",
    name: "Azure Pipelines",
    description: "Cloud-hosted pipelines for any language and platform",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRiSTB4S1MR7DsjaPQn8RcIL1vYiSMda5gq4g&s",
    category: "Deployment & CI/CD",
  },

  // Version Control
  {
    id: "github",
    name: "GitHub",
    description: "Code hosting platform for version control",
    logo: "https://cdn-icons-png.flaticon.com/256/25/25231.png",
    category: "Version Control",
  },
  {
    id: "gitlab",
    name: "GitLab",
    description: "DevOps platform with Git repository management",
    logo: "https://images.icon-icons.com/2699/PNG/512/gitlab_logo_icon_169112.png",
    category: "Version Control",
  },
  {
    id: "bitbucket",
    name: "Bitbucket",
    description: "Git solution for professional teams",
    logo: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQLPMtcwykKr9yoXtLyyNF-ia1rjcvkF2eLeg&s",
    category: "Version Control",
  },

  // Design Tools
  {
    id: "figma",
    name: "Figma",
    description: "Design collaboration platform — required for Visual Detector agent",
    logo: "https://cdn.worldvectorlogo.com/logos/figma-icon.svg",
    category: "Design Tools",
  },

  // Cloud Devices
  {
    id: "lambdatest",
    name: "LambdaTest",
    description: "Cloud cross-browser and real device testing for mobile visual testing",
    logo: "https://techbagfrontend.s3-ap-south-1.amazonaws.com/logos/wTuCVuR7naSPAXxd45mC5S.png",
    category: "Cloud Devices",
  },

  // Security Tools
  {
    id: "owasp-zap",
    name: "OWASP ZAP",
    description: "Open-source web application security scanner for active/passive scanning",
    logo: "https://www.zaproxy.org/img/zap-logo.png",
    category: "Security Tools",
  },
  {
    id: "burp-suite",
    name: "Burp Suite Enterprise",
    description: "Automated web vulnerability scanner from PortSwigger",
    logo: "https://portswigger.net/content/images/logos/portswigger-logo.svg",
    category: "Security Tools",
  },
  {
    id: "nuclei",
    name: "Nuclei",
    description: "Fast vulnerability scanner with community-driven templates",
    logo: "https://avatars.githubusercontent.com/u/50994705",
    category: "Security Tools",
  },
];

export const sourceCategories = ["Project Planners", "Testing Tools", "Deployment & CI/CD", "Version Control", "Design Tools", "Cloud Devices", "Security Tools"];

// ─── Maximum temperatures per model ──────────────────────────────────────────
// Based on each provider's API documentation limits.
// Sources:
//   OpenAI:    max 2.0  (https://platform.openai.com/docs/api-reference/chat/create)
//   Gemini:    max 2.0  (https://ai.google.dev/gemini-api/docs)
//   Claude:    max 1.0  (https://docs.anthropic.com/en/api/messages)
//   Llama:     max 2.0  (standard inference range)
//   Mistral:   max 1.5  (https://docs.mistral.ai/guides/sampling)
//   Cohere:    max 1.0  (https://docs.cohere.com/reference/chat)

export const MODEL_MAX_TEMPERATURES: Record<string, number> = {
  // OpenAI — max 2.0
  "gpt-5.4":            2.0,
  "gpt-5.4-mini":       2.0,
  "gpt-5.4-nano":       2.0,
  "gpt-4o":             2.0,
  "gpt-4o-mini":        2.0,
  "gpt-4-turbo":        2.0,
  "gpt-3.5-turbo":      2.0,

  // Google Gemini — max 2.0
  "gemini-2.5-flash":       2.0,
  "gemini-2.5-pro":         2.0,
  "gemini-2.5-flash-lite":  2.0,
  "gemini-2.0-flash":       2.0,
  "gemini-2.0-flash-lite":  2.0,

  // Anthropic Claude — max 1.0
  "claude-sonnet-4-6":  1.0,
  "claude-sonnet-4-5":  1.0,
  "claude-opus-4-6":    1.0,
  "claude-haiku-4-5":   1.0,

  // Meta Llama — max 2.0
  "llama-3.3-70b":      2.0,
  "llama-3.1-8b":       2.0,
  "Llama-3.3-70B-Instruct": 2.0,

  // Mistral — max 1.5
  "mistral-large-latest":  1.5,
  "mistral-medium-latest": 1.5,

  // Cohere — max 1.0
  "command-r-plus":     1.0,
  "command-r":          1.0,

  // Azure AI Foundry — OpenAI family
  "gpt-5.4-pro":        2.0,

  // Azure AI Foundry — Meta Llama
  "Llama-3.1-70B-Instruct": 2.0,
  "Llama-3.1-8B-Instruct":  2.0,

  // Azure AI Foundry — Mistral
  "codestral-latest":   1.5,
  "Ministral-3B":       1.5,

  // Azure AI Foundry — xAI Grok
  "grok-4.2":           2.0,

  // Azure AI Foundry — DeepSeek
  "deepseek-r1":        1.0,
  "deepseek-v3":        1.0,
};

// Provider-level fallback max temperatures
const PROVIDER_MAX_TEMPERATURES: Record<string, number> = {
  openai:          2.0,
  gemini:          2.0,
  claude:          1.0,
  llama:           2.0,
  mistral:         1.5,
  cohere:          1.0,
  "azure-foundry": 2.0,
};

/**
 * Get the maximum allowed temperature for a given model.
 * Falls back to provider max, then 2.0.
 */
export function getMaxTemperature(model: string, providerId?: string): number {
  if (MODEL_MAX_TEMPERATURES[model] !== undefined) {
    return MODEL_MAX_TEMPERATURES[model];
  }
  if (providerId && PROVIDER_MAX_TEMPERATURES[providerId] !== undefined) {
    return PROVIDER_MAX_TEMPERATURES[providerId];
  }
  const lower = model.toLowerCase();
  if (lower.startsWith("gpt"))     return 2.0;
  if (lower.startsWith("gemini"))  return 2.0;
  if (lower.startsWith("claude"))  return 1.0;
  if (lower.startsWith("llama"))   return 2.0;
  if (lower.startsWith("mistral")) return 1.5;
  if (lower.startsWith("command")) return 1.0;
  return 2.0;
}

// ─── Default temperatures per model ─────────────────────────────────────────
// Based on each provider's API documentation defaults.
// Sources:
//   OpenAI:    1.0  (https://platform.openai.com/docs/api-reference/chat/create)
//   Gemini:    1.0  (https://ai.google.dev/gemini-api/docs)
//   Claude:    1.0  (https://docs.anthropic.com/en/api/messages)
//   Llama:     0.6  (https://llama.meta.com/docs/)
//   Mistral:   0.7  (https://docs.mistral.ai/guides/sampling)
//   Cohere:    0.3  (https://docs.cohere.com/reference/chat)

export const MODEL_DEFAULT_TEMPERATURES: Record<string, number> = {
  // OpenAI
  "gpt-5.4":            1.0,
  "gpt-5.4-mini":       1.0,
  "gpt-5.4-nano":       1.0,
  "gpt-4o":             1.0,
  "gpt-4o-mini":        1.0,
  "gpt-4-turbo":        1.0,
  "gpt-3.5-turbo":      1.0,

  // Google Gemini
  "gemini-2.5-flash":       1.0,
  "gemini-2.5-pro":         1.0,
  "gemini-2.5-flash-lite":  1.0,
  "gemini-2.0-flash":       1.0,
  "gemini-2.0-flash-lite":  1.0,

  // Anthropic Claude
  "claude-sonnet-4-6":  1.0,
  "claude-sonnet-4-5":  1.0,
  "claude-opus-4-6":    1.0,
  "claude-haiku-4-5":   1.0,

  // Meta Llama
  "llama-3.3-70b":      0.6,
  "llama-3.1-8b":       0.6,
  "Llama-3.3-70B-Instruct": 0.6,

  // Mistral
  "mistral-large-latest":  0.7,
  "mistral-medium-latest": 0.7,

  // Cohere
  "command-r-plus":     0.3,
  "command-r":          0.3,

  // Azure AI Foundry — OpenAI family
  "gpt-5.4-pro":        1.0,

  // Azure AI Foundry — Meta Llama
  "Llama-3.1-70B-Instruct": 0.6,
  "Llama-3.1-8B-Instruct":  0.6,

  // Azure AI Foundry — Mistral
  "codestral-latest":   0.7,
  "Ministral-3B":       0.7,

  // Azure AI Foundry — xAI Grok
  "grok-4.2":           1.0,

  // Azure AI Foundry — DeepSeek
  "deepseek-r1":        0.6,
  "deepseek-v3":        0.7,
};

// Provider-level fallback when model isn't in the map
const PROVIDER_DEFAULT_TEMPERATURES: Record<string, number> = {
  openai:          1.0,
  gemini:          1.0,
  claude:          1.0,
  llama:           0.6,
  mistral:         0.7,
  cohere:          0.3,
  "azure-foundry": 1.0,
};

/**
 * Get the recommended default temperature for a given model.
 * Falls back to provider default, then 1.0.
 */
export function getDefaultTemperature(model: string, providerId?: string): number {
  if (MODEL_DEFAULT_TEMPERATURES[model] !== undefined) {
    return MODEL_DEFAULT_TEMPERATURES[model];
  }
  // Try to infer provider from model name
  if (providerId && PROVIDER_DEFAULT_TEMPERATURES[providerId] !== undefined) {
    return PROVIDER_DEFAULT_TEMPERATURES[providerId];
  }
  const lower = model.toLowerCase();
  if (lower.startsWith("gpt"))     return 1.0;
  if (lower.startsWith("gemini"))  return 1.0;
  if (lower.startsWith("claude"))  return 1.0;
  if (lower.startsWith("llama"))   return 0.6;
  if (lower.startsWith("mistral")) return 0.7;
  if (lower.startsWith("command")) return 0.3;
  return 1.0;
}
