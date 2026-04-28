import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { generateKnowledgeGraph } from '@/agents/knowledge-graph/generator';

export async function POST(req: NextRequest) {
  try {
    const { files, llm_provider, llm_api_key, llm_endpoint, modelName, temperature } = await req.json();

    // Validate inputs
    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No files provided for knowledge analysis' }, { status: 400 });
    }

    // Validate file types and sizes
    const validFiles = files.filter((file: any) => {
      const isValidType = ['text', 'html', 'json', 'md'].includes(file.type);
      const isValidSize = file.size <= 30 * 1024 * 1024; // 30MB limit
      return isValidType && isValidSize;
    });

    if (validFiles.length === 0) {
      return NextResponse.json({
        error: 'No valid files found. Please upload Text, HTML, JSON, or Markdown files under 30MB each.'
      }, { status: 400 });
    }

    // Generate knowledge graph
    const knowledgeResults = await generateKnowledgeGraph({
      files: validFiles,
      llmProvider: llm_provider,
      llmApiKey: llm_api_key,
      llmEndpoint: llm_endpoint,
      modelName,
      temperature,
    });

    // Create output folder if it doesn't exist
    const outputDir = path.join(process.cwd(), 'src', 'data', 'Output_Knowledge_Graph');

    try {
      await fs.access(outputDir);
    } catch {
      await fs.mkdir(outputDir, { recursive: true });
    }

    // Save reports to files
    const timestamp = Date.now();
    const htmlFilePath = path.join(outputDir, `knowledge-graph-${timestamp}.html`);
    const mdFilePath = path.join(outputDir, `knowledge-graph-${timestamp}.md`);

    await Promise.all([
      fs.writeFile(htmlFilePath, knowledgeResults.htmlReport),
      fs.writeFile(mdFilePath, knowledgeResults.markdownReport)
    ]);

    return NextResponse.json({
      success: true,
      ...knowledgeResults,
      savedFiles: {
        html: htmlFilePath,
        markdown: mdFilePath
      }
    });

  } catch (error) {
    console.error('Error in knowledge graph API:', error);
    return NextResponse.json({
      error: 'Internal server error during knowledge graph generation'
    }, { status: 500 });
  }
}
