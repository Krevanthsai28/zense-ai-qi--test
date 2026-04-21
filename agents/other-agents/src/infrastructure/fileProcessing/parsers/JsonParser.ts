/**
 * JSON Parser (.json)
 * Handles JSON files with validation and formatting
 */

import type { ParsedFile, ProcessingOptions, DocumentMetadata } from '../types';

/**
 * Parse JSON file and extract content
 */
export async function parseJson(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];

  try {
    // Convert buffer to string
    const jsonString = buffer.toString('utf-8');

    // Parse JSON
    let parsedData: any;
    try {
      parsedData = JSON.parse(jsonString);
    } catch (parseError) {
      // Try to fix common JSON issues
      const fixedJson = jsonString
        .replace(/,\s*}/g, '}') // Remove trailing commas in objects
        .replace(/,\s*\]/g, ']') // Remove trailing commas in arrays
        .replace(/'/g, '"'); // Replace single quotes with double quotes
      
      try {
        parsedData = JSON.parse(fixedJson);
        warnings.push('JSON had formatting issues that were auto-corrected');
      } catch {
        throw parseError; // Re-throw original error
      }
    }

    // Analyze JSON structure
    const analysis = analyzeJsonStructure(parsedData);

    // Build metadata
    const metadata: DocumentMetadata = {
      characterCount: jsonString.length,
      jsonType: analysis.type,
      keyCount: analysis.keyCount,
      arrayLength: analysis.arrayLength,
      depth: analysis.depth,
      hasNestedObjects: analysis.depth > 1
    };

    // Format for LLM
    let formattedText = `# JSON Data: ${filename}\n\n`;
    formattedText += `**Type:** ${analysis.type}\n`;
    
    if (analysis.type === 'array') {
      formattedText += `**Items:** ${analysis.arrayLength}\n`;
    } else if (analysis.type === 'object') {
      formattedText += `**Keys:** ${analysis.keyCount}\n`;
    }
    
    formattedText += `**Depth:** ${analysis.depth} level(s)\n\n`;
    formattedText += `---\n\n`;

    // Pretty-print the JSON
    const prettyJson = JSON.stringify(parsedData, null, 2);
    formattedText += '```json\n' + prettyJson + '\n```\n';

    // If it's an array of objects, also show as a summary
    if (analysis.type === 'array' && analysis.arrayLength > 0 && typeof parsedData[0] === 'object') {
      const sampleKeys = Object.keys(parsedData[0]);
      formattedText += `\n**Structure:** Array of objects with keys: ${sampleKeys.slice(0, 10).join(', ')}${sampleKeys.length > 10 ? '...' : ''}\n`;
    }

    return {
      originalName: filename,
      mimeType: 'application/json',
      fileType: 'json',
      extractedText: formattedText,
      metadata,
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'application/json',
      fileType: 'json',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse JSON: ${error instanceof Error ? error.message : 'Invalid JSON format'}`
    };
  }
}

/**
 * Analyze JSON structure for metadata
 */
function analyzeJsonStructure(data: any, depth = 1): {
  type: string;
  keyCount: number;
  arrayLength: number;
  depth: number;
} {
  if (Array.isArray(data)) {
    let maxDepth = depth;
    for (const item of data.slice(0, 10)) { // Check first 10 items for depth
      if (typeof item === 'object' && item !== null) {
        const nested = analyzeJsonStructure(item, depth + 1);
        maxDepth = Math.max(maxDepth, nested.depth);
      }
    }
    return {
      type: 'array',
      keyCount: 0,
      arrayLength: data.length,
      depth: maxDepth
    };
  } else if (typeof data === 'object' && data !== null) {
    const keys = Object.keys(data);
    let maxDepth = depth;
    
    for (const key of keys.slice(0, 20)) { // Check first 20 keys for depth
      const value = data[key];
      if (typeof value === 'object' && value !== null) {
        const nested = analyzeJsonStructure(value, depth + 1);
        maxDepth = Math.max(maxDepth, nested.depth);
      }
    }
    
    return {
      type: 'object',
      keyCount: keys.length,
      arrayLength: 0,
      depth: maxDepth
    };
  } else {
    return {
      type: typeof data,
      keyCount: 0,
      arrayLength: 0,
      depth: depth
    };
  }
}
