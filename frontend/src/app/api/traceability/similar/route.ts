import { NextRequest, NextResponse } from 'next/server';

interface TestCase {
  id: string;
  label: string;
  steps?: string[];
  expectedResult?: string;
  module?: string;
  tags?: string[];
}

interface SimilarTestGroup {
  groupId: string;
  similarityScore: number;
  testCaseIds: string[];
  canonicalTestId: string;
  mergedTitle: string;
}

/**
 * Tokenize text into normalized words
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2);
}

/**
 * Calculate cosine similarity between two texts
 */
function textSimilarity(text1: string, text2: string): number {
  const tokens1 = tokenize(text1);
  const tokens2 = tokenize(text2);
  
  if (tokens1.length === 0 || tokens2.length === 0) return 0;
  
  const tf1 = new Map<string, number>();
  const tf2 = new Map<string, number>();
  
  tokens1.forEach(t => tf1.set(t, (tf1.get(t) || 0) + 1));
  tokens2.forEach(t => tf2.set(t, (tf2.get(t) || 0) + 1));
  
  const allTerms = new Set([...tf1.keys(), ...tf2.keys()]);
  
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
 * Calculate step sequence similarity
 */
function stepsSimilarity(steps1: string[], steps2: string[]): number {
  if (!steps1?.length || !steps2?.length) return 0;
  
  const set1 = new Set(steps1.map(s => s.toLowerCase().trim()));
  const set2 = new Set(steps2.map(s => s.toLowerCase().trim()));
  
  let matches = 0;
  set1.forEach(s1 => {
    if (set2.has(s1)) {
      matches++;
    } else {
      const bestMatch = [...set2].find(s2 => textSimilarity(s1, s2) > 0.7);
      if (bestMatch) matches += 0.5;
    }
  });
  
  return (2 * matches) / (set1.size + set2.size);
}

/**
 * Calculate overall similarity between two test cases
 */
function calculateTestSimilarity(tc1: TestCase, tc2: TestCase): number {
  const weights = { title: 0.3, steps: 0.4, expectedResult: 0.2, module: 0.1 };
  let similarity = 0;
  
  similarity += weights.title * textSimilarity(tc1.label, tc2.label);
  similarity += weights.steps * stepsSimilarity(tc1.steps || [], tc2.steps || []);
  
  if (tc1.expectedResult && tc2.expectedResult) {
    similarity += weights.expectedResult * textSimilarity(tc1.expectedResult, tc2.expectedResult);
  }
  
  if (tc1.module && tc2.module) {
    similarity += weights.module * (tc1.module === tc2.module ? 1 : 0);
  }
  
  return similarity;
}

/**
 * POST /api/traceability/similar
 * Find similar test cases
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { testCases, threshold = 0.75 } = body as {
      testCases: TestCase[];
      threshold?: number;
    };

    if (!testCases || testCases.length < 2) {
      return NextResponse.json({ groups: [] });
    }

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
    
    similarities.forEach(({ i, j }) => union(i, j));

    // Build groups
    const groupMap = new Map<number, { indices: number[]; avgScore: number }>();
    
    similarities.forEach(({ i, j, score }) => {
      const root = find(i);
      if (!groupMap.has(root)) {
        groupMap.set(root, { indices: [], avgScore: 0 });
      }
      const group = groupMap.get(root)!;
      if (!group.indices.includes(i)) group.indices.push(i);
      if (!group.indices.includes(j)) group.indices.push(j);
      group.avgScore = (group.avgScore * (group.indices.length - 1) + score) / group.indices.length;
    });

    // Convert to result format
    const groups: SimilarTestGroup[] = [];
    let groupId = 1;
    
    groupMap.forEach((group) => {
      if (group.indices.length >= 2) {
        const groupTestCases = group.indices.map(i => testCases[i]);
        groups.push({
          groupId: `SIM-${String(groupId++).padStart(3, '0')}`,
          similarityScore: Math.round(group.avgScore * 100) / 100,
          testCaseIds: groupTestCases.map(tc => tc.id),
          canonicalTestId: groupTestCases[0].id,
          mergedTitle: groupTestCases.reduce((best, tc) => 
            tc.label.length > best.length ? tc.label : best, ''
          ),
        });
      }
    });

    // Sort by similarity score
    groups.sort((a, b) => b.similarityScore - a.similarityScore);

    return NextResponse.json({
      groups,
      summary: {
        totalTestCases: testCases.length,
        groupCount: groups.length,
        duplicateCount: groups.reduce((sum, g) => sum + g.testCaseIds.length - 1, 0),
        potentialReduction: groups.reduce((sum, g) => sum + g.testCaseIds.length - 1, 0),
      },
    });
  } catch (error) {
    console.error('Error finding similar tests:', error);
    return NextResponse.json(
      { error: 'Failed to find similar tests' },
      { status: 500 }
    );
  }
}
