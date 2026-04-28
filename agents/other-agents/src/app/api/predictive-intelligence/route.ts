import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { generatePredictiveAnalysis } from '@/agents/predictive-intelligence/predictor';

export async function POST(req: NextRequest) {
  try {
    const { sessionData, uploadedFiles, selectedSession, llm_provider, llm_api_key, llm_endpoint, modelName, temperature } = await req.json();

    // Validate inputs
    if (!uploadedFiles || uploadedFiles.length === 0) {
      return NextResponse.json({ error: 'No files uploaded' }, { status: 400 });
    }

    // Check for required file types
    const hasRequirements = sessionData?.requirements || sessionData?.phase1Output || 
                           uploadedFiles.some((f: any) => f.type === 'requirements');
    const hasTestCases = sessionData?.testCases || sessionData?.phase2Output || 
                        uploadedFiles.some((f: any) => f.type === 'testcases');
    const hasSourceCode = uploadedFiles.some((f: any) => f.type === 'sourcecode');

    if (!hasRequirements || !hasTestCases || !hasSourceCode) {
      return NextResponse.json({ 
        error: 'Missing required inputs. Need Requirements, Test Cases, and Source Code' 
      }, { status: 400 });
    }

    // Prepare input data for the predictive intelligence agent
    const inputData = {
      requirements: sessionData?.requirements || sessionData?.phase1Output || 
                   uploadedFiles.find((f: any) => f.type === 'requirements')?.content,
      testCases: sessionData?.testCases || sessionData?.phase2Output || 
                uploadedFiles.find((f: any) => f.type === 'testcases')?.content,
      sourceCode: uploadedFiles.filter((f: any) => f.type === 'sourcecode'),
      sessionId: selectedSession
    };

    // Generate predictive analysis
    const analysisResults = await generatePredictiveAnalysis({
      ...inputData,
      llmProvider: llm_provider,
      llmApiKey: llm_api_key,
      llmEndpoint: llm_endpoint,
      modelName,
      temperature,
    });

    // Create output folder if it doesn't exist
    const outputDir = path.join(process.cwd(), 'src', 'data', 'Output_Predictive_Intelligence_Folder');
    
    try {
      await fs.access(outputDir);
    } catch {
      await fs.mkdir(outputDir, { recursive: true });
    }

    // Save reports to files
    const timestamp = Date.now();
    const htmlFilePath = path.join(outputDir, `predictive-analysis-${timestamp}.html`);
    const mdFilePath = path.join(outputDir, `predictive-analysis-${timestamp}.md`);

    await Promise.all([
      fs.writeFile(htmlFilePath, analysisResults.htmlReport),
      fs.writeFile(mdFilePath, analysisResults.markdownReport)
    ]);

    return NextResponse.json({
      success: true,
      ...analysisResults,
      savedFiles: {
        html: htmlFilePath,
        markdown: mdFilePath
      }
    });

  } catch (error) {
    console.error('Error in predictive intelligence API:', error);
    return NextResponse.json({ 
      error: 'Internal server error during predictive analysis' 
    }, { status: 500 });
  }
}