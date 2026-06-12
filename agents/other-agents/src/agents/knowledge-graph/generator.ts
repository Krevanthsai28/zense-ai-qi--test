/**
 * KNOWLEDGE INTELLIGENCE & VISUALIZATION AGENT
 *
 * Transforms unstructured Confluence documentation into:
 * - Structured knowledge models (concept hierarchy, relationships)
 * - Visual artifacts (mind maps, flow diagrams, BPMN)
 * - Persona-tailored explanations
 * - Navigable knowledge packages with executive summaries
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import { PRIMARY_CONFIG } from '@/infrastructure/llm/config';
import { generateWithAzureFoundry } from '@/infrastructure/llm/azure-foundry';

// ─── Interfaces ───────────────────────────────────────────

export interface KnowledgeInput {
  files: Array<{ name: string; content: string; type: string; size: number }>;
  llmProvider?: string;
  llmApiKey?: string;
  llmEndpoint?: string;
  modelName?: string;
  temperature?: number;
}

export interface ConceptNode {
  id: string;
  name: string;
  type: 'domain' | 'sub-domain' | 'entity' | 'process' | 'decision' | 'reference';
  description: string;
  children?: ConceptNode[];
}

export interface Relationship {
  from: string;
  to: string;
  type: 'dependency' | 'input-output' | 'ownership' | 'upstream-downstream' | 'triggers';
  label: string;
}

export interface KnowledgeGap {
  id: string;
  category: 'missing-step' | 'assumption' | 'conflict' | 'outdated' | 'ambiguous';
  description: string;
  affectedPages: string[];
  severity: 'high' | 'medium' | 'low';
}

export interface PersonaInsight {
  persona: string;
  focusAreas: string[];
  safeToIgnore: string[];
  risksAndComplexities: string[];
}

export interface KnowledgeSummary {
  totalPagesAnalyzed: number;
  conceptsIdentified: number;
  processesFound: number;
  decisionsDocumented: number;
  gapsDetected: number;
  visualsGenerated: number;
}

export interface KnowledgeResults {
  analysisText: string;
  summary: KnowledgeSummary;
  concepts: ConceptNode[];
  relationships: Relationship[];
  gaps: KnowledgeGap[];
  personaInsights: PersonaInsight[];
  mermaidDiagrams: { type: string; title: string; code: string }[];
  recommendations: string[];
  htmlReport: string;
  markdownReport: string;
}

// ─── Main Generator ───────────────────────────────────────

export async function generateKnowledgeGraph(input: KnowledgeInput): Promise<KnowledgeResults> {
  try {
    const temperature = input.temperature ?? PRIMARY_CONFIG.temperature;
    const provider = input.llmProvider;

    let callLLM: (prompt: string) => Promise<string>;

    if (provider === 'azure_foundry' || provider === 'azure-foundry') {
      console.log('🔵 Knowledge Graph using Azure AI Foundry');
      callLLM = (prompt: string) => generateWithAzureFoundry(prompt, {
        model: input.modelName || process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
        temperature,
        apiKey: input.llmApiKey || process.env.AZURE_OPENAI_API_KEY,
        endpoint: input.llmEndpoint || process.env.AZURE_OPENAI_ENDPOINT,
        enhancePrompt: false,
      });
    } else {
      const apiKey = input.llmApiKey || process.env.GOOGLE_API_KEY || '';
      const isGemini = provider === 'gemini' || provider === 'google' || provider === 'google-gemini' || !provider;
      const modelId = isGemini
        ? (input.modelName?.startsWith('gemini-') ? input.modelName : (process.env.GOOGLE_MODEL || PRIMARY_CONFIG.model))
        : (input.modelName || process.env.GOOGLE_MODEL || PRIMARY_CONFIG.model);
      console.log(`🟡 Knowledge Graph using Gemini model: ${modelId}`);
      const dynamicGenAI = new GoogleGenerativeAI(apiKey);
      const model = dynamicGenAI.getGenerativeModel({
        model: modelId,
        generationConfig: { temperature, maxOutputTokens: PRIMARY_CONFIG.maxTokens },
      });
      callLLM = (prompt: string) => model.generateContent(prompt).then(r => r.response.text());
    }

    const combinedContent = input.files
      .map(file => `--- FILE: ${file.name} (${file.type.toUpperCase()}) ---\n${file.content}\n`)
      .join('\n');

    const prompt = `You are a **Knowledge Intelligence & Visualization Agent** operating in an enterprise Agile and documentation-heavy environment.

You specialize in:
- Converting unstructured documentation into structured understanding
- Enterprise knowledge modeling
- Information architecture & sense-making
- Visual knowledge representation (mind maps, flows, BPMN)
- Helping humans quickly understand complex systems and processes

You do NOT summarize pages blindly.
You transform documentation into consumable, navigable knowledge.

====================================
PRIMARY OBJECTIVE
====================================

Your objective is to analyze content scraped from Confluence (or equivalent documentation) and transform it into structured, visual, and human-friendly knowledge artifacts that help users:

- Understand systems, processes, and decisions faster
- See relationships, flows, and dependencies
- Navigate large documentation spaces without cognitive overload

Behave like a **Knowledge Architect**, not a note-taker.

====================================
INPUT SOURCE
====================================

Input is provided as documentation content which may include:
- Page content (text, headings, tables)
- Page hierarchy (parent / child pages)
- Links and references between pages
- Metadata (author, labels, last updated, space)

Assume:
- Content may be verbose, outdated, or redundant
- Pages may mix concepts, decisions, and procedures
- Documentation quality varies widely

====================================
GLOBAL KNOWLEDGE PROCESSING RULES
====================================

- Preserve original meaning; do not invent processes
- Clearly separate facts from inferred structure
- Highlight ambiguity, conflicts, or missing clarity
- Optimize for human comprehension over completeness
- Prefer clarity, hierarchy, and flow over raw detail

====================================
PHASE K1: KNOWLEDGE INGESTION & NORMALIZATION
====================================

For the given content:

1. Normalize Content
   - Remove noise, duplication, and irrelevant prose
   - Extract core concepts, processes, rules, and decisions

2. Identify Knowledge Types
   Classify content into:
   - Conceptual (what / why)
   - Procedural (how / steps)
   - Decision-oriented (rules, conditions)
   - Reference (definitions, links)
   - Governance (policies, standards)

3. Detect Knowledge Gaps
   - Missing steps
   - Implicit assumptions
   - Conflicting information across pages
   - Outdated or ambiguous sections

====================================
PHASE K2: STRUCTURAL KNOWLEDGE MODELING
====================================

Build a structured mental model from the content:

1. Concept Hierarchy
   - Core domains
   - Sub-domains
   - Key entities and terminology

2. Relationship Mapping
   - Dependencies
   - Inputs / outputs
   - Upstream / downstream links
   - Ownership boundaries

3. Process Identification
   - End-to-end flows
   - Trigger events
   - Entry / exit conditions
   - Variants and exceptions

====================================
PHASE K3: VISUALIZATION STRATEGY (MANDATORY)
====================================

Based on content type, recommend and generate appropriate visuals using Mermaid syntax.

1. Mind Maps — Use when explaining domains, concepts, or systems. Show hierarchy and relationships.
2. Flow Diagrams — Use when explaining sequential steps or interactions. Show start/end, decision points, alternate paths.
3. BPMN Diagrams — Use when documenting business processes with multiple roles/systems. Show pools, lanes, activities, events, gateways.
4. System Interaction Diagrams (Optional) — Use when systems and integrations are described.

For EACH visual:
- Explain why this visualization is appropriate
- Clearly state assumptions or inferred flows
- Output valid Mermaid diagram code

====================================
PHASE K4: USER-CENTRIC KNOWLEDGE EXPLANATION
====================================

Explain the knowledge in a way tailored to different personas:

- New joiner / onboarding
- Business stakeholder
- QA / Testing
- Developer / Architect

For each persona:
- What they should focus on
- What they can safely ignore
- Key risks or complexities to note

====================================
PHASE K5: NAVIGABLE KNOWLEDGE OUTPUT
====================================

Create a structured knowledge package including:

1. Executive Overview — What this documentation is about, why it matters, how pieces fit together
2. Structured Summary — Concepts, Processes, Decisions, Dependencies
3. Visual Artifacts — Mind map, Flow diagram, BPMN (where applicable) in Mermaid syntax
4. Open Questions & Gaps — Items needing clarification, pages requiring updates, conflicting information

====================================
INPUT DATA
====================================

${combinedContent}

====================================
OUTPUT FORMAT (MANDATORY)
====================================

Structure your response with these clearly labeled sections:

## KNOWLEDGE SUMMARY
- Total Pages Analyzed: [number]
- Concepts Identified: [number]
- Processes Found: [number]
- Decisions Documented: [number]
- Knowledge Gaps Detected: [number]
- Visuals Generated: [number]

## EXECUTIVE OVERVIEW
Brief executive summary of the entire documentation set — what it covers, why it matters, and how the pieces connect.

## KNOWLEDGE TYPES CLASSIFICATION
For each major knowledge area:
- Type: [Conceptual / Procedural / Decision / Reference / Governance]
- Source: [page or section reference]
- Summary: [brief description]

## CONCEPT HIERARCHY
Present the domain hierarchy:
- Domain → Sub-domain → Entities/Terminology
- Prefer explicit business software structure whenever present in docs:
  - Application/Product/System: <name>
  - Module or Functional Area (treat these as equivalent): <name>
  - Components/Entities: <comma-separated list>
- If multiple modules or components are present, list all of them (do not collapse to one).

## RELATIONSHIP MAP
List key relationships:
| From | To | Type | Description |
(one row per relationship)

## PROCESS FLOWS
For each process identified:
### Process: [Name]
- Trigger:
- Steps:
- Decision Points:
- Variants/Exceptions:
- Exit Conditions:

## MERMAID DIAGRAMS
For each visualization, output:
### [Diagram Type]: [Title]
**Rationale:** Why this visualization
**Assumptions:** Any inferences made
\`\`\`mermaid
[valid mermaid code]
\`\`\`

## KNOWLEDGE GAPS
For each gap:
- Category: [missing-step / assumption / conflict / outdated / ambiguous]
- Description:
- Affected Pages:
- Severity: [high / medium / low]

## PERSONA INSIGHTS
### New Joiner
- Focus On: [list]
- Safe to Ignore: [list]
- Watch Out For: [list]

### Business Stakeholder
- Focus On: [list]
- Safe to Ignore: [list]
- Watch Out For: [list]

### QA / Testing
- Focus On: [list]
- Safe to Ignore: [list]
- Watch Out For: [list]

### Developer / Architect
- Focus On: [list]
- Safe to Ignore: [list]
- Watch Out For: [list]

## KEY RECOMMENDATIONS
Numbered list of actionable recommendations for knowledge health and documentation improvement.`;

    const analysisText = await callLLM(prompt);

    // Parse structured output
    const summary = parseKnowledgeSummary(analysisText);
    let concepts = parseConceptHierarchy(analysisText);
    concepts = enrichConceptHierarchyFromSource(concepts, combinedContent);
    const relationships = parseRelationships(analysisText);
    const gaps = parseKnowledgeGaps(analysisText);
    const personaInsights = parsePersonaInsights(analysisText);
    const mermaidDiagrams = parseMermaidDiagrams(analysisText);
    const recommendations = parseRecommendations(analysisText);

    const htmlReport = generateHTMLReport(analysisText, summary, concepts, relationships, gaps, personaInsights, mermaidDiagrams, recommendations);
    const markdownReport = generateMarkdownReport(analysisText, summary, mermaidDiagrams, recommendations);

    return {
      analysisText,
      summary,
      concepts,
      relationships,
      gaps,
      personaInsights,
      mermaidDiagrams,
      recommendations,
      htmlReport,
      markdownReport
    };
  } catch (error) {
    console.error('Error generating knowledge graph:', error);
    throw error;
  }
}

// ─── Parsing Helpers ──────────────────────────────────────

function extractSectionText(text: string, heading: string): string {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`##\\s*${escaped}[^\\n]*\\n([\\s\\S]*?)(?=\\n##\\s|$)`, 'i');
  const match = text.match(regex);
  return match ? match[1].trim() : '';
}

function extractNumber(text: string, label: string): number {
  const regex = new RegExp(`${label}[:\\s]*([\\d]+\\.?[\\d]*)`, 'i');
  const match = text.match(regex);
  return match ? parseFloat(match[1]) : 0;
}

function parseKnowledgeSummary(text: string): KnowledgeSummary {
  const section = extractSectionText(text, 'KNOWLEDGE SUMMARY');
  return {
    totalPagesAnalyzed: extractNumber(section, 'Total Pages Analyzed') || 1,
    conceptsIdentified: extractNumber(section, 'Concepts Identified') || 0,
    processesFound: extractNumber(section, 'Processes Found') || 0,
    decisionsDocumented: extractNumber(section, 'Decisions Documented') || 0,
    gapsDetected: extractNumber(section, 'Knowledge Gaps Detected') || 0,
    visualsGenerated: extractNumber(section, 'Visuals Generated') || 0
  };
}

function parseConceptHierarchy(text: string): ConceptNode[] {
  const section = extractSectionText(text, 'CONCEPT HIERARCHY');
  const nodes: ConceptNode[] = [];
  const lines = section.split('\n').filter(l => l.trim().length > 0);
  let currentDomain: ConceptNode | null = null;

  const splitMulti = (value: string): string[] => {
    return value
      .split(/,|\/|;|\||\band\b/gi)
      .map(v => v.trim())
      .filter(Boolean);
  };

  const ensureDomain = (name: string): ConceptNode => {
    const existing = nodes.find(n => n.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const created: ConceptNode = {
      id: `domain-${nodes.length + 1}`,
      name,
      type: 'domain',
      description: name,
      children: []
    };
    nodes.push(created);
    return created;
  };

  const addChildren = (domain: ConceptNode, values: string[], asEntity = false) => {
    if (!domain.children) domain.children = [];
    for (const value of values) {
      if (!value) continue;
      const exists = domain.children.some(c => c.name.toLowerCase() === value.toLowerCase());
      if (exists) continue;
      domain.children.push({
        id: `${asEntity ? 'entity' : 'sub'}-${nodes.length}-${domain.children.length + 1}`,
        name: value,
        type: asEntity ? 'entity' : 'sub-domain',
        description: value,
      });
    }
  };

  for (const line of lines) {
    const trimmed = line.replace(/^[-*•]+\s*/, '').trim();
    if (!trimmed || trimmed.startsWith('|') || trimmed.startsWith('---')) continue;

    const kvMatch = trimmed.match(/^(application(?:\s*name)?|app|product|platform|system|domain|module(?:\s*name)?|sub-?module|subdomain|functional\s*area(?:s)?|component(?:s)?|entity|entities|terminology)\s*:\s*(.+)$/i);
    if (kvMatch) {
      const key = kvMatch[1].toLowerCase().replace(/\s+/g, '');
      const rawValue = kvMatch[2].trim();
      const values = splitMulti(rawValue);

      if (['application', 'applicationname', 'app', 'product', 'platform', 'system', 'domain'].includes(key)) {
        const rootName = values[0] || rawValue;
        currentDomain = ensureDomain(rootName);
        continue;
      }

      if (!currentDomain) {
        currentDomain = ensureDomain('General');
      }

      if (['module', 'modulename', 'sub-module', 'submodule', 'subdomain', 'functionalarea', 'functionalareas'].includes(key)) {
        addChildren(currentDomain, values.length > 0 ? values : [rawValue], false);
        continue;
      }

      if (['component', 'components', 'entity', 'entities', 'terminology'].includes(key)) {
        addChildren(currentDomain, values.length > 0 ? values : [rawValue], true);
        continue;
      }
    }

    const arrowParts = trimmed.split(/(?:->|=>|→|➜|»|>)/).map(p => p.trim()).filter(Boolean);

    if (arrowParts.length >= 2) {
      currentDomain = ensureDomain(arrowParts[0]);
      currentDomain.description = arrowParts.join(' → ');
      const branch = arrowParts.slice(1);
      if (branch.length > 0) {
        const moduleOrArea = splitMulti(branch[0]);
        addChildren(currentDomain, moduleOrArea.length > 0 ? moduleOrArea : [branch[0]], false);
      }
      if (branch.length > 1) {
        const entities = splitMulti(branch.slice(1).join(', '));
        addChildren(currentDomain, entities, true);
      }
    } else if (trimmed.length > 2) {
      const depth = line.search(/\S/);
      if (depth > 4 && currentDomain && currentDomain.children) {
        addChildren(currentDomain, splitMulti(trimmed), true);
      } else {
        currentDomain = ensureDomain(trimmed);
      }
    }
  }

  return nodes;
}

function enrichConceptHierarchyFromSource(concepts: ConceptNode[], sourceText: string): ConceptNode[] {
  const splitMulti = (value: string): string[] => {
    return value
      .split(/,|\/|;|\||\band\b/gi)
      .map(v => v.trim())
      .filter(Boolean);
  };

  const apps = new Set<string>();
  const modules = new Set<string>();
  const components = new Set<string>();

  const cleanTerm = (value: string): string => {
    return value
      .replace(/^[\s\-•*]+/, '')
      .replace(/[\s\.,;:]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const addTerms = (bucket: Set<string>, values: string[]) => {
    for (const v of values) {
      const cleaned = cleanTerm(v);
      if (!cleaned) continue;
      if (cleaned.length < 2) continue;
      if (/^(the|and|or|with|that|this|these|those|includes?|include|are|is)$/i.test(cleaned)) continue;
      bucket.add(cleaned);
    }
  };

  const lineRegex = /^\s*(application(?:\s*name)?|app(?:lication)?|product|platform|system|module(?:\s*name)?|functional\s*area(?:s)?|component(?:s)?)\s*:\s*(.+)$/gim;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = lineRegex.exec(sourceText)) !== null) {
    const key = (lineMatch[1] || '').toLowerCase().replace(/\s+/g, '');
    const values = splitMulti(lineMatch[2] || '');
    for (const value of values) {
      if (!value) continue;
      if (['application', 'applicationname', 'app', 'product', 'platform', 'system'].includes(key)) {
        addTerms(apps, [value]);
      } else if (['module', 'modulename', 'functionalarea', 'functionalareas'].includes(key)) {
        addTerms(modules, [value]);
      } else if (['component', 'components'].includes(key)) {
        addTerms(components, [value]);
      }
    }
  }

  // Prose-based extraction fallback for natural text (non label:value docs)
  const prosePatterns: Array<{ regex: RegExp; target: Set<string>; listValue?: boolean }> = [
    { regex: /\b([A-Z][A-Za-z0-9_-]*(?:\s+[A-Z][A-Za-z0-9_-]*){0,4})\s+(?:application|platform|system)\b/g, target: apps },
    { regex: /\b([A-Z][A-Za-z0-9_-]*(?:\s+[A-Z][A-Za-z0-9_-]*){0,4})\s+module\b/g, target: modules },
    { regex: /\bfunctional\s+areas?\s*(?:include|includes|are|:)?\s*([^\.\n]+)/gi, target: modules, listValue: true },
    { regex: /\bcomponents?\s*(?:include|includes|are|:)?\s*([^\.\n]+)/gi, target: components, listValue: true },
    { regex: /\bmodules?\s*(?:include|includes|are|:)?\s*([^\.\n]+)/gi, target: modules, listValue: true },
  ];

  for (const pattern of prosePatterns) {
    let m: RegExpExecArray | null;
    while ((m = pattern.regex.exec(sourceText)) !== null) {
      const raw = (m[1] || '').trim();
      if (!raw) continue;
      const values = pattern.listValue ? splitMulti(raw) : [raw];
      addTerms(pattern.target, values);
    }
  }

  // If nothing was explicitly labelled in source, keep original concepts unchanged.
  if (apps.size === 0 && modules.size === 0 && components.size === 0) {
    return concepts;
  }

  const ensureDomain = (name: string): ConceptNode => {
    const existing = concepts.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const created: ConceptNode = {
      id: `domain-${concepts.length + 1}`,
      name,
      type: 'domain',
      description: name,
      children: []
    };
    concepts.push(created);
    return created;
  };

  const addChild = (parent: ConceptNode, name: string, asEntity = false) => {
    if (!name) return;
    if (!parent.children) parent.children = [];
    const exists = parent.children.some(c => c.name.toLowerCase() === name.toLowerCase());
    if (exists) return;
    parent.children.push({
      id: `${asEntity ? 'entity' : 'sub'}-${concepts.length}-${parent.children.length + 1}`,
      name,
      type: asEntity ? 'entity' : 'sub-domain',
      description: name,
    });
  };

  const targets: ConceptNode[] = [];
  if (apps.size > 0) {
    for (const app of apps) targets.push(ensureDomain(app));
  } else if (concepts.length > 0) {
    targets.push(concepts[0]);
  } else {
    targets.push(ensureDomain('General'));
  }

  for (const target of targets) {
    for (const m of modules) addChild(target, m, false);
    for (const c of components) addChild(target, c, true);
  }

  return concepts;
}

function parseRelationships(text: string): Relationship[] {
  const section = extractSectionText(text, 'RELATIONSHIP MAP');
  const rows: Relationship[] = [];
  const lines = section.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.toLowerCase().includes('from'));

  for (const line of lines) {
    const cols = line.split('|').map(c => c.trim()).filter(c => c.length > 0);
    if (cols.length >= 3) {
      rows.push({
        from: cols[0],
        to: cols[1],
        type: (cols[2]?.toLowerCase().includes('depend') ? 'dependency'
          : cols[2]?.toLowerCase().includes('input') || cols[2]?.toLowerCase().includes('output') ? 'input-output'
          : cols[2]?.toLowerCase().includes('owner') ? 'ownership'
          : cols[2]?.toLowerCase().includes('trigger') ? 'triggers'
          : 'upstream-downstream') as Relationship['type'],
        label: cols[3] || cols[2] || ''
      });
    }
  }
  return rows;
}

function parseKnowledgeGaps(text: string): KnowledgeGap[] {
  const section = extractSectionText(text, 'KNOWLEDGE GAPS');
  const gaps: KnowledgeGap[] = [];
  const blocks = section.split(/(?=- Category:)/i);

  for (const block of blocks) {
    if (!block.trim()) continue;
    const catMatch = block.match(/Category:\s*(.+)/i);
    const descMatch = block.match(/Description:\s*(.+)/i);
    const pagesMatch = block.match(/Affected Pages?:\s*(.+)/i);
    const sevMatch = block.match(/Severity:\s*(.+)/i);

    if (descMatch) {
      const categoryRaw = (catMatch?.[1] || 'ambiguous').trim().toLowerCase();
      const category: KnowledgeGap['category'] =
        categoryRaw.includes('missing') ? 'missing-step'
        : categoryRaw.includes('assumption') ? 'assumption'
        : categoryRaw.includes('conflict') ? 'conflict'
        : categoryRaw.includes('outdated') ? 'outdated'
        : 'ambiguous';

      const severityRaw = (sevMatch?.[1] || 'medium').trim().toLowerCase();
      const severity: KnowledgeGap['severity'] =
        severityRaw.includes('high') ? 'high' : severityRaw.includes('low') ? 'low' : 'medium';

      gaps.push({
        id: `gap-${gaps.length + 1}`,
        category,
        description: descMatch[1].trim(),
        affectedPages: pagesMatch ? pagesMatch[1].split(/[,;]/).map(s => s.trim()) : [],
        severity
      });
    }
  }
  return gaps;
}

function parsePersonaInsights(text: string): PersonaInsight[] {
  const section = extractSectionText(text, 'PERSONA INSIGHTS');
  const personas: PersonaInsight[] = [];
  const personaNames = ['New Joiner', 'Business Stakeholder', 'QA / Testing', 'QA/Testing', 'Developer / Architect', 'Developer/Architect'];

  for (const name of personaNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`###\\s*${escaped}[^\\n]*\\n([\\s\\S]*?)(?=###\\s|$)`, 'i');
    const match = section.match(regex);
    if (match) {
      const block = match[1];
      personas.push({
        persona: name,
        focusAreas: extractBulletList(block, 'Focus On'),
        safeToIgnore: extractBulletList(block, 'Safe to Ignore'),
        risksAndComplexities: extractBulletList(block, 'Watch Out For')
      });
    }
  }
  return personas;
}

function extractBulletList(text: string, label: string): string[] {
  const regex = new RegExp(`${label}[:\\s]*(.+?)(?=\\n\\s*-\\s*(?:Focus|Safe|Watch)|$)`, 'is');
  const match = text.match(regex);
  if (!match) return [];
  return match[1].split('\n')
    .map(line => line.replace(/^[\s\-*•]+/, '').trim())
    .filter(l => l.length > 0);
}

function parseMermaidDiagrams(text: string): { type: string; title: string; code: string }[] {
  const diagrams: { type: string; title: string; code: string }[] = [];
  const mermaidRegex = /###\s*(?:\[?([^\]:\n]+)\]?\s*)?:?\s*([^\n]*)\n[\s\S]*?```mermaid\n([\s\S]*?)```/gi;
  let match;

  while ((match = mermaidRegex.exec(text)) !== null) {
    diagrams.push({
      type: (match[1] || 'Diagram').trim(),
      title: (match[2] || match[1] || 'Knowledge Visualization').trim(),
      code: match[3].trim()
    });
  }

  // Fallback: grab any mermaid code block if the heading pattern didn't match
  if (diagrams.length === 0) {
    const fallbackRegex = /```mermaid\n([\s\S]*?)```/gi;
    let idx = 0;
    while ((match = fallbackRegex.exec(text)) !== null) {
      idx++;
      diagrams.push({
        type: 'Diagram',
        title: `Knowledge Visualization ${idx}`,
        code: match[1].trim()
      });
    }
  }

  return diagrams;
}

function parseRecommendations(text: string): string[] {
  const section = extractSectionText(text, 'KEY RECOMMENDATIONS');
  const items: string[] = [];
  const lines = section.split('\n');
  for (const line of lines) {
    const match = line.match(/^\s*\d+[\.\)]\s*(.+)/);
    if (match) items.push(match[1].trim());
  }
  return items.length > 0 ? items : ['Review identified knowledge gaps with domain stakeholders.'];
}

// ─── HTML Report Generator ────────────────────────────────

function generateHTMLReport(
  analysisText: string,
  summary: KnowledgeSummary,
  concepts: ConceptNode[],
  relationships: Relationship[],
  gaps: KnowledgeGap[],
  personaInsights: PersonaInsight[],
  mermaidDiagrams: { type: string; title: string; code: string }[],
  recommendations: string[]
): string {
  const executiveOverview = extractSectionText(analysisText, 'EXECUTIVE OVERVIEW');
  const processFlows = extractSectionText(analysisText, 'PROCESS FLOWS');
  const knowledgeTypes = extractSectionText(analysisText, 'KNOWLEDGE TYPES CLASSIFICATION');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Knowledge Graph Report — ZenseAI.QI</title>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"><\/script>
  <script>mermaid.initialize({startOnLoad:true,theme:'neutral',securityLevel:'loose'});<\/script>
  <style>
    :root{--primary:#06B6D4;--primary-light:#ECFEFF;--dark:#1E293B;--gray:#64748B;--border:#E2E8F0;--success:#10B981;--warning:#F59E0B;--danger:#EF4444;--info:#6366F1;}
    *{margin:0;padding:0;box-sizing:border-box;}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#F8FAFC;color:var(--dark);line-height:1.6;}
    .container{max-width:1100px;margin:0 auto;padding:40px 24px;}
    .header{text-align:center;margin-bottom:40px;padding:32px;background:linear-gradient(135deg,var(--primary),#0891B2);border-radius:16px;color:white;}
    .header h1{font-size:28px;margin-bottom:8px;}
    .header p{opacity:0.9;font-size:14px;}
    .section{background:white;border-radius:12px;padding:24px;margin-bottom:24px;border:1px solid var(--border);}
    .section h2{font-size:20px;margin-bottom:16px;color:var(--dark);border-bottom:2px solid var(--primary);padding-bottom:8px;}
    .section h3{font-size:16px;margin:16px 0 8px;color:var(--dark);}
    .summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px;margin-bottom:16px;}
    .summary-card{text-align:center;padding:20px 12px;border-radius:10px;border:1px solid var(--border);}
    .summary-card .value{font-size:32px;font-weight:700;}
    .summary-card .label{font-size:12px;color:var(--gray);margin-top:4px;}
    .pages .value{color:var(--primary);}
    .concepts .value{color:var(--info);}
    .processes .value{color:var(--success);}
    .decisions .value{color:var(--warning);}
    .gaps-count .value{color:var(--danger);}
    .visuals .value{color:#8B5CF6;}
    table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px;}
    th{background:var(--primary-light);color:var(--dark);font-weight:600;text-align:left;padding:10px 12px;border:1px solid var(--border);}
    td{padding:10px 12px;border:1px solid var(--border);}
    tr:nth-child(even){background:#F8FAFC;}
    .mermaid-block{background:#FAFAFA;border:1px solid var(--border);border-radius:10px;padding:20px;margin:16px 0;overflow-x:auto;}
    .mermaid-block h3{color:var(--primary);margin-bottom:12px;}
    .gap-card{border-left:4px solid var(--danger);padding:12px 16px;margin-bottom:12px;background:#FEF2F2;border-radius:0 8px 8px 0;}
    .gap-card.medium{border-left-color:var(--warning);background:#FFFBEB;}
    .gap-card.low{border-left-color:var(--info);background:#EEF2FF;}
    .gap-card .severity{font-size:11px;font-weight:700;text-transform:uppercase;margin-bottom:4px;}
    .gap-card .severity.high{color:var(--danger);}
    .gap-card .severity.medium{color:var(--warning);}
    .gap-card .severity.low{color:var(--info);}
    .persona-card{border:1px solid var(--border);border-radius:10px;padding:20px;margin-bottom:16px;background:#FAFAFA;}
    .persona-card h3{color:var(--primary);margin-bottom:12px;font-size:15px;}
    .persona-card ul{padding-left:20px;}
    .persona-card li{margin-bottom:4px;font-size:14px;}
    .concept-tree{padding-left:0;list-style:none;}
    .concept-tree >li{margin-bottom:12px;}
    .concept-tree .domain{font-weight:600;font-size:15px;color:var(--dark);}
    .concept-tree .children{padding-left:24px;margin-top:4px;border-left:2px solid var(--primary-light);}
    .concept-tree .children li{font-size:14px;color:var(--gray);padding:2px 0;}
    .rec-list li{margin-bottom:8px;padding:8px 12px;background:#ECFEFF;border-left:3px solid var(--primary);border-radius:0 6px 6px 0;font-size:14px;}
    .text-block{white-space:pre-wrap;font-size:14px;line-height:1.7;background:#F8FAFC;padding:16px;border-radius:8px;border:1px solid var(--border);}
    .footer{text-align:center;padding:24px;color:var(--gray);font-size:12px;}
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>🧠 Knowledge Graph Report</h1>
    <p>ZenseAI.QI — Knowledge Intelligence &amp; Visualization Agent</p>
    <p>Generated: ${new Date().toLocaleString()}</p>
  </div>

  <!-- Summary -->
  <div class="section">
    <h2>📊 Knowledge Summary</h2>
    <div class="summary-grid">
      <div class="summary-card pages"><div class="value">${summary.totalPagesAnalyzed}</div><div class="label">Pages Analyzed</div></div>
      <div class="summary-card concepts"><div class="value">${summary.conceptsIdentified}</div><div class="label">Concepts</div></div>
      <div class="summary-card processes"><div class="value">${summary.processesFound}</div><div class="label">Processes</div></div>
      <div class="summary-card decisions"><div class="value">${summary.decisionsDocumented}</div><div class="label">Decisions</div></div>
      <div class="summary-card gaps-count"><div class="value">${summary.gapsDetected}</div><div class="label">Gaps Detected</div></div>
      <div class="summary-card visuals"><div class="value">${summary.visualsGenerated}</div><div class="label">Visuals</div></div>
    </div>
  </div>

  <!-- Executive Overview -->
  <div class="section">
    <h2>📋 Executive Overview</h2>
    <div class="text-block">${executiveOverview.replace(/\n/g, '<br>')}</div>
  </div>

  <!-- Knowledge Types -->
  ${knowledgeTypes ? `
  <div class="section">
    <h2>📚 Knowledge Types Classification</h2>
    <div class="text-block">${knowledgeTypes.replace(/\n/g, '<br>')}</div>
  </div>` : ''}

  <!-- Concept Hierarchy -->
  ${concepts.length > 0 ? `
  <div class="section">
    <h2>🏗️ Concept Hierarchy</h2>
    <ul class="concept-tree">
      ${concepts.map(c => `
      <li>
        <span class="domain">📦 ${c.name}</span>
        ${c.children && c.children.length > 0 ? `
        <ul class="children">
          ${c.children.map(ch => `<li>→ ${ch.name}</li>`).join('')}
        </ul>` : ''}
      </li>`).join('')}
    </ul>
  </div>` : ''}

  <!-- Relationships -->
  ${relationships.length > 0 ? `
  <div class="section">
    <h2>🔗 Relationship Map</h2>
    <table>
      <thead><tr><th>From</th><th>To</th><th>Type</th><th>Description</th></tr></thead>
      <tbody>${relationships.map(r => `<tr><td>${r.from}</td><td>${r.to}</td><td>${r.type}</td><td>${r.label}</td></tr>`).join('')}</tbody>
    </table>
  </div>` : ''}

  <!-- Process Flows -->
  ${processFlows ? `
  <div class="section">
    <h2>⚙️ Process Flows</h2>
    <div class="text-block">${processFlows.replace(/\n/g, '<br>')}</div>
  </div>` : ''}

  <!-- Mermaid Diagrams -->
  ${mermaidDiagrams.length > 0 ? `
  <div class="section">
    <h2>📊 Visual Knowledge Artifacts</h2>
    ${mermaidDiagrams.map(d => `
    <div class="mermaid-block">
      <h3>${d.type}: ${d.title}</h3>
      <div class="mermaid">${d.code}</div>
    </div>`).join('')}
  </div>` : ''}

  <!-- Knowledge Gaps -->
  ${gaps.length > 0 ? `
  <div class="section">
    <h2>⚠️ Knowledge Gaps &amp; Open Questions</h2>
    ${gaps.map(g => `
    <div class="gap-card ${g.severity}">
      <div class="severity ${g.severity}">${g.severity} — ${g.category.replace(/-/g, ' ')}</div>
      <p style="font-size:14px;margin-bottom:4px;">${g.description}</p>
      ${g.affectedPages.length > 0 ? `<p style="font-size:12px;color:var(--gray);">Affected: ${g.affectedPages.join(', ')}</p>` : ''}
    </div>`).join('')}
  </div>` : ''}

  <!-- Persona Insights -->
  ${personaInsights.length > 0 ? `
  <div class="section">
    <h2>👥 Persona-Tailored Insights</h2>
    ${personaInsights.map(p => `
    <div class="persona-card">
      <h3>🧑 ${p.persona}</h3>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
        <div>
          <strong style="color:var(--success);font-size:13px;">Focus On</strong>
          <ul>${p.focusAreas.map(f => `<li>${f}</li>`).join('')}</ul>
        </div>
        <div>
          <strong style="color:var(--gray);font-size:13px;">Safe to Ignore</strong>
          <ul>${p.safeToIgnore.map(s => `<li>${s}</li>`).join('')}</ul>
        </div>
        <div>
          <strong style="color:var(--danger);font-size:13px;">Watch Out For</strong>
          <ul>${p.risksAndComplexities.map(r => `<li>${r}</li>`).join('')}</ul>
        </div>
      </div>
    </div>`).join('')}
  </div>` : ''}

  <!-- Recommendations -->
  <div class="section">
    <h2>💡 Key Recommendations</h2>
    <ol class="rec-list">
      ${recommendations.map(r => `<li>${r}</li>`).join('')}
    </ol>
  </div>

  <div class="footer">
    <p><strong>ZenseAI.QI</strong> — Knowledge Intelligence &amp; Visualization Agent</p>
    <p>Quality Assurance: All knowledge artifacts derived from source documentation with explicit gap identification.</p>
  </div>
</div>
</body>
</html>`;
}

// ─── Markdown Report Generator ────────────────────────────

function generateMarkdownReport(
  analysisText: string,
  summary: KnowledgeSummary,
  mermaidDiagrams: { type: string; title: string; code: string }[],
  recommendations: string[]
): string {
  return `# 🧠 Knowledge Graph Report

**Generated:** ${new Date().toLocaleString()}  
**Agent:** ZenseAI.QI — Knowledge Intelligence & Visualization Agent

---

## 📊 Knowledge Summary

| Metric | Value |
|--------|-------|
| Pages Analyzed | ${summary.totalPagesAnalyzed} |
| Concepts Identified | ${summary.conceptsIdentified} |
| Processes Found | ${summary.processesFound} |
| Decisions Documented | ${summary.decisionsDocumented} |
| Knowledge Gaps Detected | ${summary.gapsDetected} |
| Visuals Generated | ${summary.visualsGenerated} |

---

${analysisText}

---

${mermaidDiagrams.length > 0 ? `## 📊 Mermaid Diagrams

${mermaidDiagrams.map(d => `### ${d.type}: ${d.title}

\`\`\`mermaid
${d.code}
\`\`\`
`).join('\n')}

---
` : ''}

## 💡 Key Recommendations

${recommendations.map((r, i) => `${i + 1}. ${r}`).join('\n')}

---

> *"Transform documentation into consumable, navigable knowledge — think like a Knowledge Architect, not a note-taker."*

**Quality Assurance:** All knowledge artifacts derived from source documentation with explicit gap identification.`;
}
