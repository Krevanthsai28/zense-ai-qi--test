import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { generateDefectAnalysis } from '@/agents/defect-intelligence/analyzer';
import * as XLSX from 'xlsx';

export async function POST(req: NextRequest) {
  try {
    console.log('🔍 Defect Intelligence API - Starting analysis...');
    
    const { files, modelName, temperature, llm_provider, llm_api_key, llm_endpoint } = await req.json();

    console.log('🎯 Using model:', modelName || 'default (from env)');
    console.log('🤖 LLM Provider:', llm_provider || 'env default');
    console.log('🌡️ Temperature:', temperature ?? 'default');

    // Validate inputs
    if (!files || files.length === 0) {
      console.log('❌ No files provided');
      return NextResponse.json({ error: 'No files provided for analysis' }, { status: 400 });
    }

    console.log(`📁 Received ${files.length} file(s) for analysis`);

    // Process files and extract content
    const processedFiles = [];
    
    for (const file of files) {
      try {
        console.log(`📄 Processing file: ${file.name} (type: ${file.type})`);
        
        let extractedContent = file.content;
        
        // Handle binary files (Excel, PDF) that are base64 encoded
        if (file.type === 'excel' && file.content.startsWith('data:')) {
          try {
            // Extract base64 data from data URL
            const base64Data = file.content.split(',')[1];
            const buffer = Buffer.from(base64Data, 'base64');
            
            // Parse Excel file
            const workbook = XLSX.read(buffer, { type: 'buffer' });
            let excelText = `\n## Excel File: ${file.name}\n\n`;
            let totalDataRows = 0;
            
            // Process each sheet
            for (const sheetName of workbook.SheetNames) {
              const sheet = workbook.Sheets[sheetName];
              const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
              
              excelText += `### Sheet: ${sheetName}\n\n`;
              
              if (jsonData.length > 0) {
                // Convert to markdown table
                const headers = jsonData[0] as any[];
                const allRows = jsonData.slice(1);
                
                // Filter out completely empty rows (all cells are empty/null/undefined)
                const rows = allRows.filter((row: any) => {
                  return Array.isArray(row) && row.some(cell => 
                    cell !== null && cell !== undefined && cell !== '' && String(cell).trim() !== ''
                  );
                });
                
                totalDataRows += rows.length;
                
                excelText += `| ${headers.join(' | ')} |\n`;
                excelText += `| ${headers.map(() => '---').join(' | ')} |\n`;
                
                rows.forEach((row: any) => {
                  const rowData = headers.map((_, i) => row[i] || '');
                  excelText += `| ${rowData.join(' | ')} |\n`;
                });
                
                excelText += `\n**IMPORTANT: This table contains EXACTLY ${rows.length} data rows (excluding header). Each row represents ONE test case.**\n\n`;
                console.log(`  - Data rows in ${sheetName}: ${rows.length} (filtered from ${allRows.length} total rows)`);
              }
            }
            
            // Add summary at the top for clarity
            excelText = `\n## Excel File: ${file.name}\n\n**📊 FILE SUMMARY: This file contains EXACTLY ${totalDataRows} test cases across all sheets.**\n\n` + excelText.substring(excelText.indexOf('###'));
            
            extractedContent = excelText;
            console.log(`✓ Parsed Excel file: ${file.name}`);
            console.log(`  - Total sheets: ${workbook.SheetNames.length}`);            console.log(`  - TOTAL DATA ROWS (test cases): ${totalDataRows}`);            console.log(`  - Extracted content length: ${extractedContent.length} chars`);
            console.log(`  - First 1000 chars:\\n${extractedContent.substring(0, 1000)}`);
            console.log(`  - Last 500 chars:\\n...${extractedContent.substring(extractedContent.length - 500)}`);
          } catch (xlsxError) {
            console.error(`Error parsing Excel file ${file.name}:`, xlsxError);
            extractedContent = file.content; // Fallback to original
          }
        }
        
        processedFiles.push({
          name: file.name,
          content: extractedContent,
          type: file.type,
          size: file.size
        });
        
      } catch (error) {
        console.error(`Error processing file ${file.name}:`, error);
        // Add file with original content as fallback
        processedFiles.push(file);
      }
    }

    // Validate processed files
    const validFiles = processedFiles.filter((file: any) => {
      const isValidType = ['excel', 'html', 'pdf', 'csv'].includes(file.type);
      const isValidSize = file.size <= 10 * 1024 * 1024; // 10MB limit
      return isValidType && isValidSize;
    });

    if (validFiles.length === 0) {
      console.log('❌ No valid files found after processing');
      return NextResponse.json({ 
        error: 'No valid files found. Please upload Excel, HTML, PDF, or CSV files under 10MB each.' 
      }, { status: 400 });
    }

    console.log(`✓ ${validFiles.length} valid file(s) ready for analysis`);
    
    // Validate that some API key is available for the requested provider
    const isAzure = llm_provider === 'azure_foundry' || llm_provider === 'azure-foundry';
    const hasApiKey = isAzure
      ? !!(llm_api_key || process.env.AZURE_OPENAI_API_KEY)
      : !!(llm_api_key || process.env.GOOGLE_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY);

    if (!hasApiKey) {
      console.log('❌ No API key available');
      return NextResponse.json({
        error: 'No API key configured. Please add an LLM provider in Integrations settings or set environment variables.',
      }, { status: 500 });
    }

    // Generate defect analysis
    console.log('🤖 Generating defect analysis with AI...');
    const analysisResults = await generateDefectAnalysis({
      files: validFiles,
      modelName,
      temperature,
      llmProvider: llm_provider,
      llmApiKey: llm_api_key,
      llmEndpoint: llm_endpoint,
    });

    console.log('✓ Analysis complete, saving reports...');

    // Create BOTH output folders as per requirements
    const outputDir1 = path.join(process.cwd(), 'src', 'data', 'Output_Defect_Intelligence');
    const outputDir2 = path.join(process.cwd(), 'src', 'data', 'Output_Execution_RCA_Agent');
    
    // Ensure both directories exist
    for (const dir of [outputDir1, outputDir2]) {
      try {
        await fs.access(dir);
        console.log(`✓ Output directory exists: ${dir}`);
      } catch {
        console.log(`📁 Creating output directory: ${dir}`);
        await fs.mkdir(dir, { recursive: true });
      }
    }

    // Save reports to BOTH locations with identical content (as per requirements)
    const timestamp = Date.now();
    const htmlFileName = `defect-analysis-${timestamp}.html`;
    const mdFileName = `defect-analysis-${timestamp}.md`;
    
    const htmlFilePath1 = path.join(outputDir1, htmlFileName);
    const mdFilePath1 = path.join(outputDir1, mdFileName);
    const htmlFilePath2 = path.join(outputDir2, htmlFileName);
    const mdFilePath2 = path.join(outputDir2, mdFileName);

    await Promise.all([
      fs.writeFile(htmlFilePath1, analysisResults.htmlReport),
      fs.writeFile(mdFilePath1, analysisResults.markdownReport),
      fs.writeFile(htmlFilePath2, analysisResults.htmlReport),
      fs.writeFile(mdFilePath2, analysisResults.markdownReport)
    ]);

    console.log('✓ Reports saved successfully to BOTH locations:');
    console.log(`  Output_Defect_Intelligence:`);
    console.log(`    - HTML: ${htmlFilePath1}`);
    console.log(`    - Markdown: ${mdFilePath1}`);
    console.log(`  Output_Execution_RCA_Agent:`);
    console.log(`    - HTML: ${htmlFilePath2}`);
    console.log(`    - Markdown: ${mdFilePath2}`);

    return NextResponse.json({
      success: true,
      ...analysisResults,
      savedFiles: {
        defectIntelligence: {
          html: htmlFilePath1,
          markdown: mdFilePath1
        },
        executionRCA: {
          html: htmlFilePath2,
          markdown: mdFilePath2
        }
      }
    });

  } catch (error) {
    console.error('❌ Error in defect intelligence API:', error);
    
    // Provide detailed error information
    let errorMessage = 'Internal server error during defect analysis';
    let errorDetails = '';
    
    if (error instanceof Error) {
      errorMessage = error.message;
      errorDetails = error.stack || '';
      console.error('Error details:', errorDetails);
    }
    
    return NextResponse.json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? errorDetails : undefined
    }, { status: 500 });
  }
}