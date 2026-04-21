import { NextRequest, NextResponse } from 'next/server';
import { Phase3Output } from '@/types';
import {
  generateFrameworkManifest,
  generateTestFile,
  generatePageObject,
  generateFixture,
  generateTestData,
  generateUtility,
  generateTypes,
  generateConfigFile,
  generateDocumentation,
  FrameworkManifest,
  GeneratedFile
} from '@/agents/automation/generator';

export async function POST(req: NextRequest) {
  try {
    const { testCases } = await req.json();

    if (!testCases || typeof testCases !== 'string' || !testCases.trim()) {
      return NextResponse.json(
        { error: 'Test cases content is required' },
        { status: 400 }
      );
    }

    console.log('\n🤖 Standalone Test Automation Agent: Generating scripts from uploaded test cases');
    console.log('Content length:', testCases.length, 'characters');

    // Build a synthetic phase2-like result from uploaded content
    const syntheticPhase2Results = {
      testSuites: [
        {
          userStoryId: 'UPLOADED',
          userStoryTitle: 'Uploaded Test Cases',
          testCases: []
        }
      ],
      testSuiteSummary: {
        totalTestCases: 0,
        testCaseDistribution: { byPriority: { high: 0, medium: 0, low: 0 }, byUserStory: {}, byRiskLens: {}, byAutomation: { automatable: 0, hard: 0, manualOnly: 0 } },
        coverageAnalysis: {},
        automationReadiness: { automationPercentage: 100, automationRecommendations: [] }
      },
      requirementsTraceabilityMatrix: { rtmTable: [], coverageAnalysis: {} },
      qualityMetrics: {},
      rawTestCases: testCases,
      source: 'standalone-upload'
    } as any;

    // Track all generated files
    const generatedFiles: GeneratedFile[] = [];
    let totalApiCalls = 0;
    let successfulCalls = 0;
    let failedCalls = 0;

    // STEP 1: Generate Framework Manifest
    console.log('\n📋 STEP 1: Generating Framework Manifest...');
    totalApiCalls++;

    let manifest: FrameworkManifest;
    try {
      manifest = await generateFrameworkManifest(syntheticPhase2Results);
      successfulCalls++;
      console.log(`✅ Manifest generated`);
    } catch (error) {
      failedCalls++;
      console.error('❌ Manifest generation failed:', error);
      return NextResponse.json(
        { error: 'Failed to generate framework manifest', details: String(error) },
        { status: 500 }
      );
    }

    // STEP 2: Generate Test Files
    console.log('\n📝 STEP 2: Generating Test Files...');
    for (let i = 0; i < manifest.testFilesManifest.length; i++) {
      const testSpec = manifest.testFilesManifest[i];
      console.log(`   [${i + 1}/${manifest.testFilesManifest.length}] ${testSpec.filename}`);
      totalApiCalls++;
      try {
        const testFile = await generateTestFile(testSpec, syntheticPhase2Results);
        generatedFiles.push(testFile);
        if (testFile.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: testSpec.filepath, filename: testSpec.filename, content: '', type: 'test', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 3: Generate Page Objects
    console.log('\n🏛️ STEP 3: Generating Page Objects...');
    for (let i = 0; i < manifest.pageObjectsManifest.length; i++) {
      const poSpec = manifest.pageObjectsManifest[i];
      totalApiCalls++;
      try {
        const po = await generatePageObject(poSpec);
        generatedFiles.push(po);
        if (po.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: poSpec.filepath, filename: poSpec.filename, content: '', type: 'pageObject', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 4: Generate Fixtures
    for (let i = 0; i < manifest.fixturesManifest.length; i++) {
      const spec = manifest.fixturesManifest[i];
      totalApiCalls++;
      try {
        const f = await generateFixture(spec);
        generatedFiles.push(f);
        if (f.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: spec.filepath, filename: spec.filename, content: '', type: 'fixture', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 5: Generate Test Data
    for (let i = 0; i < manifest.testDataManifest.length; i++) {
      const spec = manifest.testDataManifest[i];
      totalApiCalls++;
      try {
        const td = await generateTestData(spec, syntheticPhase2Results);
        generatedFiles.push(td);
        if (td.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: spec.filepath, filename: spec.filename, content: '{}', type: 'testData', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 6: Generate Utilities
    for (let i = 0; i < manifest.utilitiesManifest.length; i++) {
      const spec = manifest.utilitiesManifest[i];
      totalApiCalls++;
      try {
        const u = await generateUtility(spec);
        generatedFiles.push(u);
        if (u.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: spec.filepath, filename: spec.filename, content: '', type: 'utility', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 7: Generate Type Definitions
    for (let i = 0; i < manifest.typesManifest.length; i++) {
      const spec = manifest.typesManifest[i];
      totalApiCalls++;
      try {
        const t = await generateTypes(spec);
        generatedFiles.push(t);
        if (t.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: spec.filepath, filename: spec.filename, content: '', type: 'types', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 8: Generate Configuration
    for (let i = 0; i < manifest.configurationManifest.length; i++) {
      const spec = manifest.configurationManifest[i];
      totalApiCalls++;
      try {
        const c = await generateConfigFile(spec);
        generatedFiles.push(c);
        if (c.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
      } catch (error) {
        failedCalls++;
        generatedFiles.push({ filepath: spec.filepath, filename: spec.filename, content: '', type: 'configuration', generatedSuccessfully: false, error: String(error) });
      }
    }

    // STEP 9: Generate Documentation
    totalApiCalls++;
    try {
      const readme = await generateDocumentation(manifest);
      generatedFiles.push(readme);
      if (readme.generatedSuccessfully) { successfulCalls++; } else { failedCalls++; }
    } catch (error) {
      failedCalls++;
      generatedFiles.push({ filepath: '/README.md', filename: 'README.md', content: '# Automation Framework', type: 'documentation', generatedSuccessfully: false, error: String(error) });
    }

    // Assemble output
    const phase3Output: Phase3Output = {
      projectStructure: {
        projectName: manifest.projectStructure.projectName,
        description: manifest.projectStructure.description,
        techStack: manifest.projectStructure.techStack,
        folderStructure: manifest.projectStructure.folderStructure
      },
      testFiles: generatedFiles.filter(f => f.type === 'test' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, testCasesMapped: f.metadata?.testCasesMapped || [], userStoriesCovered: f.metadata?.userStoriesCovered || [] })),
      pageObjects: generatedFiles.filter(f => f.type === 'pageObject' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, pagesHandled: f.metadata?.pagesCovered || [] })),
      fixtures: generatedFiles.filter(f => f.type === 'fixture' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, purpose: f.metadata?.purpose || 'Fixture' })),
      testData: generatedFiles.filter(f => f.type === 'testData' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, dataTypes: f.metadata?.dataTypes || [] })),
      utilities: generatedFiles.filter(f => f.type === 'utility' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, functions: f.metadata?.functions || [] })),
      types: generatedFiles.filter(f => f.type === 'types' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content, interfaces: f.metadata?.interfaces || [] })),
      packageConfiguration: {
        packageJson: generatedFiles.filter(f => f.type === 'configuration' && f.filename === 'package.json' && f.generatedSuccessfully).map(f => f.content)[0] || '',
        playwrightConfig: generatedFiles.filter(f => f.type === 'configuration' && f.filename.includes('playwright.config') && f.generatedSuccessfully).map(f => f.content)[0] || '',
        tsConfig: generatedFiles.filter(f => f.type === 'configuration' && f.filename.includes('tsconfig') && f.generatedSuccessfully).map(f => f.content)[0] || ''
      },
      documentation: generatedFiles.filter(f => f.type === 'documentation' && f.generatedSuccessfully).map(f => ({ filepath: f.filepath, filename: f.filename, content: f.content })),
      cicdIntegration: {
        githubActions: generatedFiles.filter(f => f.type === 'cicd' && f.filename.includes('github') && f.generatedSuccessfully).map(f => f.content)[0] || '',
        dockerSupport: generatedFiles.filter(f => f.type === 'cicd' && f.filename.includes('docker') && f.generatedSuccessfully).map(f => f.content)[0] || '',
        executionScripts: generatedFiles.filter(f => f.type === 'cicd' && f.filename.includes('script') && f.generatedSuccessfully).map(f => f.content)[0] || ''
      },
      coverageAnalysis: {
        userStoriesCovered: Array.from(new Set(generatedFiles.flatMap(f => f.metadata?.userStoriesCovered || []))),
        acceptanceCriteriaCovered: generatedFiles.filter(f => f.type === 'test').length,
        testCasesMapped: generatedFiles.filter(f => f.type === 'test').length,
        automationPercentage: Math.round((generatedFiles.filter(f => f.generatedSuccessfully).length / Math.max(generatedFiles.length, 1)) * 100),
        coverageGaps: []
      },
      executionSummary: {
        totalTestFiles: generatedFiles.filter(f => f.type === 'test').length,
        totalPageObjects: generatedFiles.filter(f => f.type === 'pageObject').length,
        totalUtilities: generatedFiles.filter(f => f.type === 'utility').length,
        estimatedExecutionTime: '15-30 minutes',
        parallelExecutionSupport: true,
        environmentsSupported: ['chrome', 'firefox', 'webkit']
      }
    };

    console.log(`\n✅ Standalone Automation complete: ${successfulCalls}/${totalApiCalls} calls succeeded`);

    return NextResponse.json({
      phase3Results: phase3Output,
      metadata: {
        totalApiCalls,
        successfulCalls,
        failedCalls,
        successRate: ((successfulCalls / totalApiCalls) * 100).toFixed(1) + '%',
        generationStrategy: 'standalone-multi-call-sequential',
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Standalone Test Automation Error:', error);
    return NextResponse.json(
      { error: 'Failed to generate automation scripts', details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
