import type { TraceabilityNode, SimilarTestGroup } from "../types";

/**
 * Calculate Jaccard similarity between two sets
 */
function jaccardSimilarity(set1: Set<string>, set2: Set<string>): number {
  const intersection = new Set([...set1].filter(x => set2.has(x)));
  const union = new Set([...set1, ...set2]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}

/**
 * Tokenize text into normalized words
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2);
}

/**
 * Calculate TF-IDF based cosine similarity between two texts
 */
function textSimilarity(text1: string, text2: string): number {
  const tokens1 = tokenize(text1);
  const tokens2 = tokenize(text2);
  
  if (tokens1.length === 0 || tokens2.length === 0) return 0;
  
  // Build term frequency maps
  const tf1 = new Map<string, number>();
  const tf2 = new Map<string, number>();
  
  tokens1.forEach(t => tf1.set(t, (tf1.get(t) || 0) + 1));
  tokens2.forEach(t => tf2.set(t, (tf2.get(t) || 0) + 1));
  
  // Get all unique terms
  const allTerms = new Set([...tf1.keys(), ...tf2.keys()]);
  
  // Calculate cosine similarity
  let dotProduct = 0;
  let norm1 = 0;
  let norm2 = 0;
  
  allTerms.forEach(term => {
    const v1 = tf1.get(term) || 0;
    const v2 = tf2.get(term) || 0;
    dotProduct += v1 * v2;
    norm1 += v1 * v1;
    norm2 += v2 * v2;
  });
  
  if (norm1 === 0 || norm2 === 0) return 0;
  return dotProduct / (Math.sqrt(norm1) * Math.sqrt(norm2));
}

/**
 * Calculate step sequence similarity using Levenshtein-like approach
 */
function stepsSimilarity(steps1: string[], steps2: string[]): number {
  if (!steps1?.length || !steps2?.length) return 0;
  
  // Normalize steps
  const norm1 = steps1.map(s => s.toLowerCase().trim());
  const norm2 = steps2.map(s => s.toLowerCase().trim());
  
  // Count matching steps (order doesn't matter for this similarity)
  const set1 = new Set(norm1);
  const set2 = new Set(norm2);
  
  let matches = 0;
  set1.forEach(s1 => {
    // Check for exact or similar match
    if (set2.has(s1)) {
      matches++;
    } else {
      // Check for partial match
      const bestMatch = [...set2].find(s2 => textSimilarity(s1, s2) > 0.7);
      if (bestMatch) matches += 0.5;
    }
  });
  
  return (2 * matches) / (set1.size + set2.size);
}

/**
 * Calculate overall similarity between two test cases
 */
function calculateTestSimilarity(tc1: TraceabilityNode, tc2: TraceabilityNode): number {
  const weights = {
    title: 0.3,
    steps: 0.4,
    expectedResult: 0.2,
    module: 0.1,
  };
  
  let similarity = 0;
  
  // Title similarity
  similarity += weights.title * textSimilarity(tc1.label, tc2.label);
  
  // Steps similarity
  const steps1 = tc1.metadata?.steps || [];
  const steps2 = tc2.metadata?.steps || [];
  similarity += weights.steps * stepsSimilarity(steps1, steps2);
  
  // Expected result similarity
  const expected1 = typeof tc1.metadata?.expectedResult === "string" ? tc1.metadata.expectedResult : "";
  const expected2 = typeof tc2.metadata?.expectedResult === "string" ? tc2.metadata.expectedResult : "";
  if (expected1 && expected2) {
    similarity += weights.expectedResult * textSimilarity(expected1, expected2);
  }
  
  // Module match bonus
  if (tc1.metadata?.module && tc2.metadata?.module) {
    similarity += weights.module * (tc1.metadata.module === tc2.metadata.module ? 1 : 0);
  }
  
  return similarity;
}

/**
 * Find similar test case groups using clustering
 */
export function findSimilarTestCases(
  testCases: TraceabilityNode[],
  threshold: number = 0.75
): SimilarTestGroup[] {
  if (testCases.length < 2) return [];
  
  // Calculate pairwise similarities
  const similarities: { i: number; j: number; score: number }[] = [];
  
  for (let i = 0; i < testCases.length; i++) {
    for (let j = i + 1; j < testCases.length; j++) {
      const score = calculateTestSimilarity(testCases[i], testCases[j]);
      if (score >= threshold) {
        similarities.push({ i, j, score });
      }
    }
  }
  
  // Group similar tests using union-find
  const parent = new Map<number, number>();
  
  function find(x: number): number {
    if (!parent.has(x)) parent.set(x, x);
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)!));
    return parent.get(x)!;
  }
  
  function union(x: number, y: number) {
    const px = find(x);
    const py = find(y);
    if (px !== py) parent.set(px, py);
  }
  
  // Union similar test cases
  similarities.forEach(({ i, j }) => union(i, j));
  
  // Group by parent
  const groups = new Map<number, { indices: number[]; avgScore: number }>();
  
  similarities.forEach(({ i, j, score }) => {
    const root = find(i);
    if (!groups.has(root)) {
      groups.set(root, { indices: [], avgScore: 0 });
    }
    const group = groups.get(root)!;
    if (!group.indices.includes(i)) group.indices.push(i);
    if (!group.indices.includes(j)) group.indices.push(j);
    // Running average of similarity scores
    group.avgScore = (group.avgScore * (group.indices.length - 1) + score) / group.indices.length;
  });
  
  // Convert to SimilarTestGroup format
  const result: SimilarTestGroup[] = [];
  let groupId = 1;
  
  groups.forEach((group) => {
    if (group.indices.length >= 2) {
      const groupTestCases = group.indices.map(i => testCases[i]);
      
      // Build step comparison
      const allSteps = new Map<string, string[]>();
      groupTestCases.forEach(tc => {
        tc.metadata?.steps?.forEach(step => {
          const normalized = step.toLowerCase().trim();
          if (!allSteps.has(normalized)) allSteps.set(normalized, []);
          allSteps.get(normalized)!.push(tc.id);
        });
      });
      
      const stepComparison = Array.from(allSteps.entries()).map(([step, presentIn]) => ({
        step,
        presentIn,
      }));
      
      result.push({
        groupId: `SIM-${String(groupId++).padStart(3, "0")}`,
        similarityScore: Math.round(group.avgScore * 100) / 100,
        testCaseIds: groupTestCases.map(tc => tc.id),
        canonicalTestId: groupTestCases[0].id, // First one as default canonical
        mergedTitle: findBestTitle(groupTestCases.map(tc => tc.label)),
        sources: groupTestCases.map(tc => ({
          pipelineRunId: tc.pipelineRunId,
          testCaseId: tc.id,
          userStoryId: tc.metadata?.tags?.[0] || "unknown", // Best effort
        })),
        stepComparison,
      });
    }
  });
  
  // Sort by similarity score descending
  return result.sort((a, b) => b.similarityScore - a.similarityScore);
}

/**
 * Find the best/most descriptive title from a list
 */
function findBestTitle(titles: string[]): string {
  if (titles.length === 0) return "";
  if (titles.length === 1) return titles[0];
  
  // Score each title by length and word variety
  const scored = titles.map(title => ({
    title,
    score: title.length * 0.5 + tokenize(title).length * 2,
  }));
  
  scored.sort((a, b) => b.score - a.score);
  return scored[0].title;
}

/**
 * Merge similar test cases into a canonical one
 */
export function mergeTestCases(
  group: SimilarTestGroup,
  testCases: TraceabilityNode[]
): TraceabilityNode {
  const groupTests = testCases.filter(tc => group.testCaseIds.includes(tc.id));
  
  if (groupTests.length === 0) {
    throw new Error("No test cases found for group");
  }
  
  // Use first test as base
  const base = groupTests[0];
  
  // Merge all unique steps
  const allSteps = new Set<string>();
  groupTests.forEach(tc => {
    tc.metadata?.steps?.forEach(step => allSteps.add(step));
  });
  
  // Merge all tags
  const allTags = new Set<string>();
  groupTests.forEach(tc => {
    tc.metadata?.tags?.forEach(tag => allTags.add(tag));
  });
  
  // Merge all modules
  const allModules = new Set<string>();
  groupTests.forEach(tc => {
    if (tc.metadata?.module) allModules.add(tc.metadata.module);
  });
  
  return {
    ...base,
    id: `MERGED-${group.groupId}`,
    label: group.mergedTitle || base.label,
    metadata: {
      ...base.metadata,
      steps: Array.from(allSteps),
      tags: Array.from(allTags),
      module: Array.from(allModules).join(", "),
    },
  };
}

/**
 * Get hash of a test case for exact duplicate detection
 */
export function getTestCaseHash(tc: TraceabilityNode): string {
  const normalized = {
    label: tc.label.toLowerCase().trim(),
    steps: (tc.metadata?.steps || []).map(s => s.toLowerCase().trim()).sort(),
    expectedResult: (tc.metadata?.expectedResult || "").toLowerCase().trim(),
  };
  return JSON.stringify(normalized);
}

/**
 * Find exact duplicates (hash-based)
 */
export function findExactDuplicates(
  testCases: TraceabilityNode[]
): Map<string, TraceabilityNode[]> {
  const hashMap = new Map<string, TraceabilityNode[]>();
  
  testCases.forEach(tc => {
    const hash = getTestCaseHash(tc);
    if (!hashMap.has(hash)) hashMap.set(hash, []);
    hashMap.get(hash)!.push(tc);
  });
  
  // Return only groups with duplicates
  const duplicates = new Map<string, TraceabilityNode[]>();
  hashMap.forEach((tcs, hash) => {
    if (tcs.length > 1) duplicates.set(hash, tcs);
  });
  
  return duplicates;
}
