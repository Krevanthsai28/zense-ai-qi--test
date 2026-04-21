/**
 * Word Parser (.docx, .doc)
 * Extracts text and images from Word documents using mammoth
 */

import type { ParsedFile, ExtractedImage, ProcessingOptions, DocumentMetadata } from '../types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const mammoth = require('mammoth');

/**
 * Parse Word document and extract content
 */
export async function parseWord(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];
  const images: ExtractedImage[] = [];

  try {
    // Configure mammoth options
    const mammothOptions: any = {
      convertImage: options?.extractImages 
        ? mammoth.images.imgElement(async (image: any) => {
            try {
              const imageBuffer = await image.read();
              const base64 = imageBuffer.toString('base64');
              const contentType = image.contentType || 'image/png';
              
              images.push({
                base64,
                mimeType: contentType,
                filename: `image_${images.length + 1}.${contentType.split('/')[1] || 'png'}`
              });
              
              return { src: `data:${contentType};base64,${base64}` };
            } catch (err) {
              warnings.push(`Failed to extract an image: ${err}`);
              return { src: '' };
            }
          })
        : undefined
    };

    // Extract raw text (for LLM processing)
    const textResult = await mammoth.extractRawText({ buffer });
    
    // Also extract HTML for structure preservation
    const htmlResult = await mammoth.convertToHtml({ buffer }, mammothOptions);

    // Collect any warnings from mammoth
    if (textResult.messages && textResult.messages.length > 0) {
      textResult.messages.forEach((msg: any) => {
        if (msg.type === 'warning') {
          warnings.push(msg.message);
        }
      });
    }

    // Clean up extracted text
    let extractedText = textResult.value || '';
    extractedText = extractedText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // Build metadata
    const metadata: DocumentMetadata = {
      wordCount: extractedText.split(/\s+/).filter((w: string) => w.length > 0).length,
      characterCount: extractedText.length,
      imageCount: images.length,
      hasHtmlStructure: htmlResult.value.length > 0
    };

    // Format for LLM
    let formattedText = `# Document: ${filename}\n\n`;
    formattedText += `**Type:** Microsoft Word Document\n`;
    formattedText += `**Words:** ${metadata.wordCount}\n`;
    if (images.length > 0) {
      formattedText += `**Images:** ${images.length} (extracted)\n`;
    }
    formattedText += `\n---\n\n`;
    formattedText += extractedText;

    // If images were extracted, add note
    if (images.length > 0) {
      formattedText += `\n\n---\n\n**Note:** Document contains ${images.length} image(s) that have been extracted and are available for vision analysis.\n`;
    }

    return {
      originalName: filename,
      mimeType: filename.endsWith('.docx') 
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/msword',
      fileType: filename.endsWith('.docx') ? 'docx' : 'doc',
      extractedText: formattedText,
      images: images.length > 0 ? images : undefined,
      metadata,
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    // Handle .doc files (older format not supported by mammoth)
    if (filename.endsWith('.doc')) {
      return {
        originalName: filename,
        mimeType: 'application/msword',
        fileType: 'doc',
        extractedText: '',
        originalSize: buffer.length,
        processedAt: new Date().toISOString(),
        success: false,
        error: 'Legacy .doc format is not fully supported. Please convert to .docx format for better extraction.'
      };
    }

    return {
      originalName: filename,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      fileType: 'docx',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse Word document: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}
