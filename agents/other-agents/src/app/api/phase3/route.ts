import { NextRequest, NextResponse } from 'next/server';
import { Phase2Output, Phase3Output } from '@/types';
import { loadSession, saveSession } from '@/infrastructure/storage/sessionStore';
import { getModelConfig } from '@/infrastructure/llm/modelMapping';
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
    const body = await req.json();
    const { phase2Results, sessionId, llmConfig } = body;

    if (!phase2Results || !sessionId) {
      return NextResponse.json(
        { error: 'Phase 2 results and session ID are required' },
        { status: 400 }
      );
    }

    // Get model configuration from Control Plane
    const selectedModelLabel: string | undefined = llmConfig?.model;
    const modelConfig = getModelConfig(selectedModelLabel || 'Gemini Flash');
    console.log(`\ud83c\udfaf Phase 3 using ${modelConfig.provider} model: ${modelConfig.model}`);
    const modelName = selectedModelLabel;

    console.log('\n🔧 Phase 3: Multi-Call Sequential Generation Strategy');
    console.log('Session ID:', sessionId);
    console.log('='.repeat(80));

    // Track all generated files
    const generatedFiles: GeneratedFile[] = [];
    let totalApiCalls = 0;
    let successfulCalls = 0;
    let failedCalls = 0;

    // ========================================================================
    // STEP 1: Generate Framework Manifest (Blueprint)
    // ========================================================================
    console.log('\n📋 STEP 1: Generating Framework Manifest...');
    totalApiCalls++;
    
    let manifest: FrameworkManifest;
    try {
      manifest = await generateFrameworkManifest(phase2Results, modelName);
      successfulCalls++;
      console.log(`✅ Manifest generated successfully`);
      console.log(`   - Test files planned: ${manifest.testFilesManifest.length}`);
      console.log(`   - Page objects planned: ${manifest.pageObjectsManifest.length}`);
      console.log(`   - Total files: ${manifest.totalEstimatedFiles}`);
      console.log(`   - Estimated LOC: ${manifest.totalEstimatedLOC}`);
    } catch (error) {
      failedCalls++;
      console.error('❌ Failed to generate manifest:', error);
      
      // Return error response
      return NextResponse.json(
        { 
          error: 'Failed to generate framework manifest',
          details: String(error),
          phase: 'manifest_generation'
        },
        { status: 500 }
      );
    }

    // ========================================================================
    // STEP 2: Generate Test Files (Sequential, one at a time)
    // ========================================================================
    console.log('\n📝 STEP 2: Generating Test Files...');
    for (let i = 0; i < manifest.testFilesManifest.length; i++) {
      const testSpec = manifest.testFilesManifest[i];
      console.log(`   [${i + 1}/${manifest.testFilesManifest.length}] ${testSpec.filename}`);
      
      totalApiCalls++;
      try {
        const testFile = await generateTestFile(testSpec, phase2Results, modelName);
        generatedFiles.push(testFile);
        
        if (testFile.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${testFile.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${testFile.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: testSpec.filepath,
          filename: testSpec.filename,
          content: '',
          type: 'test',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 3: Generate Page Objects
    // ========================================================================
    console.log('\n🏛️ STEP 3: Generating Page Objects...');
    for (let i = 0; i < manifest.pageObjectsManifest.length; i++) {
      const poSpec = manifest.pageObjectsManifest[i];
      console.log(`   [${i + 1}/${manifest.pageObjectsManifest.length}] ${poSpec.filename}`);
      
      totalApiCalls++;
      try {
        const pageObject = await generatePageObject(poSpec, modelName);
        generatedFiles.push(pageObject);
        
        if (pageObject.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${pageObject.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${pageObject.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: poSpec.filepath,
          filename: poSpec.filename,
          content: '',
          type: 'pageObject',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 4: Generate Fixtures
    // ========================================================================
    console.log('\n🔧 STEP 4: Generating Fixtures...');
    for (let i = 0; i < manifest.fixturesManifest.length; i++) {
      const fixtureSpec = manifest.fixturesManifest[i];
      console.log(`   [${i + 1}/${manifest.fixturesManifest.length}] ${fixtureSpec.filename}`);
      
      totalApiCalls++;
      try {
        const fixture = await generateFixture(fixtureSpec, modelName);
        generatedFiles.push(fixture);
        
        if (fixture.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${fixture.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${fixture.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: fixtureSpec.filepath,
          filename: fixtureSpec.filename,
          content: '',
          type: 'fixture',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 5: Generate Test Data
    // ========================================================================
    console.log('\n📊 STEP 5: Generating Test Data...');
    for (let i = 0; i < manifest.testDataManifest.length; i++) {
      const dataSpec = manifest.testDataManifest[i];
      console.log(`   [${i + 1}/${manifest.testDataManifest.length}] ${dataSpec.filename}`);
      
      totalApiCalls++;
      try {
        const testData = await generateTestData(dataSpec, phase2Results, modelName);
        generatedFiles.push(testData);
        
        if (testData.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${testData.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${testData.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: dataSpec.filepath,
          filename: dataSpec.filename,
          content: '{}',
          type: 'testData',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 6: Generate Utilities
    // ========================================================================
    console.log('\n🛠️ STEP 6: Generating Utilities...');
    for (let i = 0; i < manifest.utilitiesManifest.length; i++) {
      const utilSpec = manifest.utilitiesManifest[i];
      console.log(`   [${i + 1}/${manifest.utilitiesManifest.length}] ${utilSpec.filename}`);
      
      totalApiCalls++;
      try {
        const utility = await generateUtility(utilSpec, modelName);
        generatedFiles.push(utility);
        
        if (utility.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${utility.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${utility.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: utilSpec.filepath,
          filename: utilSpec.filename,
          content: '',
          type: 'utility',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 7: Generate Type Definitions
    // ========================================================================
    console.log('\n📐 STEP 7: Generating Type Definitions...');
    for (let i = 0; i < manifest.typesManifest.length; i++) {
      const typeSpec = manifest.typesManifest[i];
      console.log(`   [${i + 1}/${manifest.typesManifest.length}] ${typeSpec.filename}`);
      
      totalApiCalls++;
      try {
        const types = await generateTypes(typeSpec, modelName);
        generatedFiles.push(types);
        
        if (types.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${types.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${types.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: typeSpec.filepath,
          filename: typeSpec.filename,
          content: '',
          type: 'types',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 8: Generate Configuration Files
    // ========================================================================
    console.log('\n⚙️ STEP 8: Generating Configuration Files...');
    for (let i = 0; i < manifest.configurationManifest.length; i++) {
      const configSpec = manifest.configurationManifest[i];
      console.log(`   [${i + 1}/${manifest.configurationManifest.length}] ${configSpec.filename}`);
      
      totalApiCalls++;
      try {
        const config = await generateConfigFile(configSpec, modelName);
        generatedFiles.push(config);
        
        if (config.generatedSuccessfully) {
          successfulCalls++;
          console.log(`   ✅ Generated (${config.content.length} chars)`);
        } else {
          failedCalls++;
          console.log(`   ❌ Failed: ${config.error}`);
        }
      } catch (error) {
        failedCalls++;
        console.error(`   ❌ Exception:`, error);
        generatedFiles.push({
          filepath: configSpec.filepath,
          filename: configSpec.filename,
          content: '',
          type: 'configuration',
          generatedSuccessfully: false,
          error: String(error)
        });
      }
    }

    // ========================================================================
    // STEP 9: Generate Documentation
    // ========================================================================
    console.log('\n📚 STEP 9: Generating Documentation...');
    totalApiCalls++;
    try {
      const readme = await generateDocumentation(manifest, modelName);
      generatedFiles.push(readme);
      
      if (readme.generatedSuccessfully) {
        successfulCalls++;
        console.log(`   ✅ README.md generated (${readme.content.length} chars)`);
      } else {
        failedCalls++;
        console.log(`   ❌ Failed: ${readme.error}`);
      }
    } catch (error) {
      failedCalls++;
      console.error(`   ❌ Exception:`, error);
      generatedFiles.push({
        filepath: '/README.md',
        filename: 'README.md',
        content: '# Automation Framework',
        type: 'documentation',
        generatedSuccessfully: false,
        error: String(error)
      });
    }

    // ========================================================================
    // FINAL: Assemble Phase 3 Output
    // ========================================================================
    console.log('\n' + '='.repeat(80));
    console.log('📊 GENERATION SUMMARY');
    console.log('='.repeat(80));
    console.log(`Total API Calls: ${totalApiCalls}`);
    console.log(`Successful: ${successfulCalls} (${((successfulCalls/totalApiCalls)*100).toFixed(1)}%)`);
    console.log(`Failed: ${failedCalls} (${((failedCalls/totalApiCalls)*100).toFixed(1)}%)`);
    console.log(`Total Files Generated: ${generatedFiles.length}`);
    console.log('='.repeat(80));

    // Assemble the Phase 3 output structure
    const phase3Output: Phase3Output = {
      projectStructure: {
        projectName: manifest.projectStructure.projectName,
        description: manifest.projectStructure.description,
        techStack: manifest.projectStructure.techStack,
        folderStructure: manifest.projectStructure.folderStructure
      },
      testFiles: generatedFiles
        .filter(f => f.type === 'test' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          testCasesMapped: f.metadata?.testCasesMapped || [],
          userStoriesCovered: f.metadata?.userStoriesCovered || []
        })),
      pageObjects: generatedFiles
        .filter(f => f.type === 'pageObject' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          pagesHandled: f.metadata?.pagesCovered || []
        })),
      fixtures: generatedFiles
        .filter(f => f.type === 'fixture' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          purpose: f.metadata?.purpose || 'Fixture for Playwright testing'
        })),
      testData: generatedFiles
        .filter(f => f.type === 'testData' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          dataTypes: f.metadata?.dataTypes || []
        })),
      utilities: generatedFiles
        .filter(f => f.type === 'utility' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          functions: f.metadata?.functions || []
        })),
      types: generatedFiles
        .filter(f => f.type === 'types' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content,
          interfaces: f.metadata?.interfaces || []
        })),
      packageConfiguration: {
        packageJson: generatedFiles
          .filter(f => f.type === 'configuration' && f.filename === 'package.json' && f.generatedSuccessfully)
          .map(f => f.content)[0] || '',
        playwrightConfig: generatedFiles
          .filter(f => f.type === 'configuration' && f.filename.includes('playwright.config') && f.generatedSuccessfully)
          .map(f => f.content)[0] || '',
        tsConfig: generatedFiles
          .filter(f => f.type === 'configuration' && f.filename.includes('tsconfig') && f.generatedSuccessfully)
          .map(f => f.content)[0] || ''
      },
      documentation: generatedFiles
        .filter(f => f.type === 'documentation' && f.generatedSuccessfully)
        .map(f => ({
          filepath: f.filepath,
          filename: f.filename,
          content: f.content
        })),
      cicdIntegration: {
        githubActions: generatedFiles
          .filter(f => f.type === 'cicd' && f.filename.includes('github') && f.generatedSuccessfully)
          .map(f => f.content)[0] || '',
        dockerSupport: generatedFiles
          .filter(f => f.type === 'cicd' && f.filename.includes('docker') && f.generatedSuccessfully)
          .map(f => f.content)[0] || '',
        executionScripts: generatedFiles
          .filter(f => f.type === 'cicd' && f.filename.includes('script') && f.generatedSuccessfully)
          .map(f => f.content)[0] || ''
      },
      coverageAnalysis: {
        userStoriesCovered: Array.from(new Set(generatedFiles.flatMap(f => f.metadata?.userStoriesCovered || []))),
        acceptanceCriteriaCovered: generatedFiles.filter(f => f.type === 'test').length,
        testCasesMapped: generatedFiles.filter(f => f.type === 'test').length,
        automationPercentage: Math.round((generatedFiles.filter(f => f.generatedSuccessfully).length / generatedFiles.length) * 100),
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

    // Update session with Phase 3 results
    const session = await loadSession(sessionId);
    if (session) {
      session.phases.phase3 = {
        status: successfulCalls >= totalApiCalls * 0.7 ? 'completed' : 'error',
        results: phase3Output,
        startTime: new Date(),
        endTime: new Date(),
        metadata: {
          qualityScore: Math.round((successfulCalls / totalApiCalls) * 100),
          qualityPassed: successfulCalls >= totalApiCalls * 0.7,
          improvementIterations: 1,
          qualityFeedback: `Generated ${successfulCalls}/${totalApiCalls} files successfully`
        }
      };
      await saveSession(session);
    }

    // Log generation statistics
    console.log('\n✅ Phase 3 Complete!');
    console.log(`Generated ${phase3Output.testFiles.length} test files`);
    console.log(`Generated ${phase3Output.pageObjects.length} page objects`);
    console.log(`Generated ${phase3Output.fixtures.length} fixtures`);
    console.log(`Generated ${phase3Output.utilities.length} utilities`);
    console.log(`Generated ${phase3Output.types.length} type definitions`);
    console.log(`Generated configuration files (package.json, playwright.config, tsconfig)`);
    console.log(`Generated ${phase3Output.documentation.length} documentation files`);

    return NextResponse.json({
      phase3Results: phase3Output,
      metadata: {
        totalApiCalls,
        successfulCalls,
        failedCalls,
        successRate: ((successfulCalls / totalApiCalls) * 100).toFixed(1) + '%',
        generationStrategy: 'multi-call-sequential',
        timestamp: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('Phase 3 error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate automation scripts',
        details: error instanceof Error ? error.message : String(error)
      },
      { status: 500 }
    );
  }
}
