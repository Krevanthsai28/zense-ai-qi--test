/**
 * Image Parser (.png, .jpg, .jpeg, .gif, .webp, .bmp)
 * Analyzes images using Gemini Vision and/or Tesseract OCR
 */

import type { ParsedFile, ProcessingOptions, DocumentMetadata, ExtractedImage } from '../types';
import { visionService, VisionOptions } from '../VisionService';

/**
 * Supported image MIME types
 */
export const SUPPORTED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
];

/**
 * Parse image file and extract content using Vision AI and/or OCR
 */
export async function parseImage(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];

  try {
    // Convert buffer to base64
    const base64 = buffer.toString('base64');
    
    // Determine MIME type from filename
    const ext = filename.split('.').pop()?.toLowerCase();
    let mimeType = 'image/png';
    
    switch (ext) {
      case 'jpg':
      case 'jpeg':
        mimeType = 'image/jpeg';
        break;
      case 'png':
        mimeType = 'image/png';
        break;
      case 'gif':
        mimeType = 'image/gif';
        break;
      case 'webp':
        mimeType = 'image/webp';
        break;
      case 'bmp':
        mimeType = 'image/bmp';
        break;
    }

    // Determine analysis mode based on options
    const visionOptions: VisionOptions = {
      useVision: options?.useVisionAI !== false, // Default to true
      useOcr: false, // Only use OCR if explicitly requested or Vision fails
    };

    let analysisResult;
    let extractedText = '';

    try {
      // Try Vision analysis first
      analysisResult = await visionService.analyzeImage(base64, mimeType, visionOptions);
      extractedText = analysisResult.description;

      // If the description mentions text or seems to have text content, 
      // also run OCR for accurate text extraction
      if (
        analysisResult.description.toLowerCase().includes('text') ||
        analysisResult.description.toLowerCase().includes('document') ||
        analysisResult.description.toLowerCase().includes('screenshot')
      ) {
        try {
          const ocrResult = await visionService.extractTextWithOcr(base64);
          if (ocrResult.extractedText && ocrResult.extractedText.length > 10) {
            extractedText += `\n\n## OCR Extracted Text\n\`\`\`\n${ocrResult.extractedText}\n\`\`\``;
          }
        } catch (ocrError) {
          warnings.push(`OCR extraction skipped: ${ocrError instanceof Error ? ocrError.message : 'Unknown error'}`);
        }
      }
    } catch (visionError) {
      // If Vision fails, fall back to OCR only
      warnings.push(`Vision analysis failed, using OCR only: ${visionError instanceof Error ? visionError.message : 'Unknown error'}`);
      
      try {
        const ocrResult = await visionService.extractTextWithOcr(base64);
        extractedText = ocrResult.extractedText || 'No text could be extracted from the image.';
        analysisResult = ocrResult;
      } catch (ocrError) {
        return {
          originalName: filename,
          mimeType,
          fileType: 'txt', // Fallback
          extractedText: '',
          originalSize: buffer.length,
          processedAt: new Date().toISOString(),
          success: false,
          error: `Image analysis failed: Vision error - ${visionError instanceof Error ? visionError.message : 'Unknown'}; OCR error - ${ocrError instanceof Error ? ocrError.message : 'Unknown'}`
        };
      }
    }

    // Get image dimensions (basic info from buffer size)
    const imageSizeKB = Math.round(buffer.length / 1024);

    // Build metadata
    const metadata: DocumentMetadata = {
      wordCount: extractedText.split(/\s+/).filter((w: string) => w.length > 0).length,
      characterCount: extractedText.length,
      imageFormat: mimeType,
      imageSizeKB,
      analysisType: analysisResult?.analysisType || 'vision',
      confidence: analysisResult?.confidence || 0
    };

    // Create extracted image entry (for consistency with other parsers)
    const extractedImages: ExtractedImage[] = [{
      base64,
      mimeType,
      filename,
      description: analysisResult?.description?.substring(0, 200) || 'Analyzed image'
    }];

    // Format for LLM
    let formattedText = `# Image Analysis: ${filename}\n\n`;
    formattedText += `**Type:** ${mimeType}\n`;
    formattedText += `**Size:** ${imageSizeKB} KB\n`;
    formattedText += `**Analysis Method:** ${analysisResult?.analysisType || 'vision'}\n`;
    formattedText += `**Confidence:** ${Math.round((analysisResult?.confidence || 0) * 100)}%\n\n`;
    formattedText += `---\n\n`;
    formattedText += `## Analysis Results\n\n`;
    formattedText += extractedText;

    return {
      originalName: filename,
      mimeType,
      fileType: 'txt', // Images are converted to text descriptions
      extractedText: formattedText,
      images: extractedImages,
      metadata,
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'image/png',
      fileType: 'txt',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse image: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Check if a MIME type is a supported image type
 */
export function isSupportedImageType(mimeType: string): boolean {
  return SUPPORTED_IMAGE_TYPES.includes(mimeType.toLowerCase());
}
