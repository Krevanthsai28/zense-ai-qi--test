/**
 * Text/Markdown Parser (.txt, .md)
 * Handles plain text and markdown files
 */

import type { ParsedFile, ProcessingOptions, DocumentMetadata } from '../types';

/**
 * Parse text or markdown file
 */
export async function parseText(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  try {
    // Convert buffer to string
    let content = buffer.toString('utf-8');

    // Normalize line endings
    content = content
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n');

    // Detect if it's markdown
    const isMarkdown = filename.endsWith('.md') || filename.endsWith('.markdown');

    // Calculate metadata
    const lines = content.split('\n');
    const words = content.split(/\s+/).filter(w => w.length > 0);
    
    const metadata: DocumentMetadata = {
      wordCount: words.length,
      characterCount: content.length,
      lineCount: lines.length,
      isMarkdown
    };

    // Format for LLM
    let formattedText = '';
    
    if (isMarkdown) {
      // Keep markdown as-is since LLMs understand it well
      formattedText = `# File: ${filename}\n\n`;
      formattedText += `**Type:** Markdown\n`;
      formattedText += `**Lines:** ${lines.length} | **Words:** ${words.length}\n\n`;
      formattedText += `---\n\n`;
      formattedText += content;
    } else {
      // Plain text
      formattedText = `# File: ${filename}\n\n`;
      formattedText += `**Type:** Plain Text\n`;
      formattedText += `**Lines:** ${lines.length} | **Words:** ${words.length}\n\n`;
      formattedText += `---\n\n`;
      formattedText += '```\n' + content + '\n```';
    }

    return {
      originalName: filename,
      mimeType: isMarkdown ? 'text/markdown' : 'text/plain',
      fileType: isMarkdown ? 'md' : 'txt',
      extractedText: formattedText,
      metadata,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'text/plain',
      fileType: 'txt',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse text file: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}
