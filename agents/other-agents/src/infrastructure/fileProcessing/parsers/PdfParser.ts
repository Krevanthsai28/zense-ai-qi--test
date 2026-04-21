/**
 * PDF Parser (.pdf)
 * Extracts text content from PDF documents
 */

import type { ParsedFile, ProcessingOptions, DocumentMetadata } from '../types';

// Use require for CommonJS module
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse');

/**
 * Parse PDF file and extract content
 */
export async function parsePdf(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];

  try {
    // Parse PDF
    const data = await pdfParse(buffer, {
      // Options for pdf-parse
      max: 0, // No page limit
    });

    // Extract text content
    let extractedText = data.text || '';

    // Clean up text
    extractedText = extractedText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\n{3,}/g, '\n\n') // Reduce multiple newlines
      .trim();

    // Build metadata
    const metadata: DocumentMetadata = {
      pageCount: data.numpages,
      title: data.info?.Title || undefined,
      author: data.info?.Author || undefined,
      createdDate: data.info?.CreationDate || undefined,
      modifiedDate: data.info?.ModDate || undefined,
      wordCount: extractedText.split(/\s+/).filter((w: string) => w.length > 0).length,
      characterCount: extractedText.length,
      pdfVersion: data.info?.PDFFormatVersion,
      producer: data.info?.Producer,
      creator: data.info?.Creator
    };

    // Format for LLM
    let formattedText = `# Document: ${filename}\n\n`;
    formattedText += `**Pages:** ${data.numpages}\n`;
    if (metadata.title) formattedText += `**Title:** ${metadata.title}\n`;
    if (metadata.author) formattedText += `**Author:** ${metadata.author}\n`;
    formattedText += `**Words:** ${metadata.wordCount}\n\n`;
    formattedText += `---\n\n`;
    formattedText += extractedText;

    // Check if text extraction was successful
    if (!extractedText || extractedText.length < 10) {
      warnings.push('PDF appears to contain mostly images or scanned content. Text extraction may be incomplete. Consider using OCR or Vision AI for better results.');
    }

    return {
      originalName: filename,
      mimeType: 'application/pdf',
      fileType: 'pdf',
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
      mimeType: 'application/pdf',
      fileType: 'pdf',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse PDF: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}
