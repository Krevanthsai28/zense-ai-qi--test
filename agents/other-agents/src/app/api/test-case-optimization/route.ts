import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { generateTestCaseOptimization } from '@/agents/test-case-optimization/optimizer';

export async function POST(req: NextRequest) {
  try {
    const { files, llm_provider, llm_api_key, llm_endpoint, modelName, temperature } = await req.json();

    // Validate inputs
    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files provided for optimization' }, { status: 400 });
    }

    // Validate file types and sizes
    const validFiles = files.filter((file: any) => {
      const isValidType = ['excel', 'html', 'text', 'json'].includes(file.type);
      const isValidSize = file.size <= 10 * 1024 * 1024; // 10MB limit
      return isValidType && isValidSize;
    });

    if (validFiles.length === 0) {
      return NextResponse.json({
        error: 'No valid files found. Please upload Excel, HTML, JSON, or text files under 10MB each.'
      }, { status: 400 });
    }

    // Generate test case optimization
    const optimizationResults = await generateTestCaseOptimization({
      files: validFiles,
      llmProvider: llm_provider,
      llmApiKey: llm_api_key,
      llmEndpoint: llm_endpoint,
      modelName,
      temperature,
    });

    // Create output folder if it doesn't exist
    const outputDir = path.join(process.cwd(), 'src', 'data', 'Output_Test_Case_Optimization');

    try {
      await fs.access(outputDir);
    } catch {
      await fs.mkdir(outputDir, { recursive: true });
    }

    // Save reports to files
    const timestamp = Date.now();
    const htmlFilePath = path.join(outputDir, `test-optimization-${timestamp}.html`);
    const mdFilePath = path.join(outputDir, `test-optimization-${timestamp}.md`);

    await Promise.all([
      fs.writeFile(htmlFilePath, optimizationResults.htmlReport),
      fs.writeFile(mdFilePath, optimizationResults.markdownReport)
    ]);

    return NextResponse.json({
      success: true,
      ...optimizationResults,
      savedFiles: {
        html: htmlFilePath,
        markdown: mdFilePath
      }
    });

  } catch (error) {
    console.error('Error in test case optimization API:', error);
    return NextResponse.json({
      error: 'Internal server error during test case optimization'
    }, { status: 500 });
  }
}
