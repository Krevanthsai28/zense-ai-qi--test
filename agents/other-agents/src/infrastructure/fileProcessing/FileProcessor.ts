/**
 * FileProcessor - Centralized File Processing Service
 * Provides unified file parsing capabilities for all agents
 */

import {
  ParsedFile,
  ProcessingOptions,
  FileProcessingResponse,
  SupportedFileType,
  EXTENSION_MAP,
  MIME_TYPE_MAP,
  DEFAULT_PROCESSING_OPTIONS
} from './types';

import {
  parseExcel,
  parsePdf,
  parseWord,
  parseCsv,
  parseText,
  parseJson,
  parseHtml,
  parseImage
} from './parsers';

/**
 * FileProcessor class - Main entry point for file processing
 */
export class FileProcessor {
  private options: ProcessingOptions;

  constructor(options?: Partial<ProcessingOptions>) {
    this.options = { ...DEFAULT_PROCESSING_OPTIONS, ...options };
  }

  /**
   * Get file type from filename extension
   */
  private getFileTypeFromExtension(filename: string): SupportedFileType | null {
    const ext = '.' + filename.split('.').pop()?.toLowerCase();
    return EXTENSION_MAP[ext] || null;
  }

  /**
   * Get file type from MIME type
   */
  private getFileTypeFromMime(mimeType: string): SupportedFileType | null {
    return MIME_TYPE_MAP[mimeType] || null;
  }

  /**
   * Determine file type from filename and/or MIME type
   */
  private detectFileType(filename: string, mimeType?: string): SupportedFileType | null {
    // Try extension first (more reliable)
    const fromExt = this.getFileTypeFromExtension(filename);
    if (fromExt) return fromExt;

    // Fall back to MIME type
    if (mimeType) {
      return this.getFileTypeFromMime(mimeType);
    }

    return null;
  }

  /**
   * Process a single file
   */
  async processFile(
    buffer: Buffer,
    filename: string,
    mimeType?: string
  ): Promise<ParsedFile> {
    // Check file size
    if (buffer.length > (this.options.maxFileSize || DEFAULT_PROCESSING_OPTIONS.maxFileSize!)) {
      return {
        originalName: filename,
        mimeType: mimeType || 'application/octet-stream',
        fileType: 'txt',
        extractedText: '',
        originalSize: buffer.length,
        processedAt: new Date().toISOString(),
        success: false,
        error: `File exceeds maximum size limit of ${Math.round((this.options.maxFileSize || 50 * 1024 * 1024) / (1024 * 1024))}MB`
      };
    }

    // Detect file type
    const fileType = this.detectFileType(filename, mimeType);

    if (!fileType) {
      return {
        originalName: filename,
        mimeType: mimeType || 'application/octet-stream',
        fileType: 'txt',
        extractedText: '',
        originalSize: buffer.length,
        processedAt: new Date().toISOString(),
        success: false,
        error: `Unsupported file type. Supported formats: PDF, DOCX, XLSX, XLS, CSV, JSON, TXT, MD, HTML, PNG, JPG, GIF, WEBP, BMP`
      };
    }

    // Route to appropriate parser
    try {
      switch (fileType) {
        case 'xlsx':
        case 'xls':
          return await parseExcel(buffer, filename, this.options);

        case 'pdf':
          return await parsePdf(buffer, filename, this.options);

        case 'docx':
        case 'doc':
          return await parseWord(buffer, filename, this.options);

        case 'csv':
          return await parseCsv(buffer, filename, this.options);

        case 'json':
          return await parseJson(buffer, filename, this.options);

        case 'txt':
        case 'md':
          return await parseText(buffer, filename, this.options);

        case 'html':
          return await parseHtml(buffer, filename, this.options);

        case 'png':
        case 'jpg':
        case 'jpeg':
        case 'gif':
        case 'webp':
        case 'bmp':
          return await parseImage(buffer, filename, this.options);

        default:
          return {
            originalName: filename,
            mimeType: mimeType || 'application/octet-stream',
            fileType,
            extractedText: '',
            originalSize: buffer.length,
            processedAt: new Date().toISOString(),
            success: false,
            error: `Parser not implemented for file type: ${fileType}`
          };
      }
    } catch (error) {
      return {
        originalName: filename,
        mimeType: mimeType || 'application/octet-stream',
        fileType,
        extractedText: '',
        originalSize: buffer.length,
        processedAt: new Date().toISOString(),
        success: false,
        error: `Failed to process file: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  }

  /**
   * Process multiple files
   */
  async processFiles(
    files: Array<{ buffer: Buffer; filename: string; mimeType?: string }>
  ): Promise<FileProcessingResponse> {
    const processedFiles: ParsedFile[] = [];
    const errors: string[] = [];
    let successCount = 0;
    let failCount = 0;

    for (const file of files) {
      const result = await this.processFile(file.buffer, file.filename, file.mimeType);
      processedFiles.push(result);

      if (result.success) {
        successCount++;
      } else {
        failCount++;
        if (result.error) {
          errors.push(`${file.filename}: ${result.error}`);
        }
      }
    }

    return {
      success: failCount === 0,
      processedFiles,
      totalFiles: files.length,
      successfulFiles: successCount,
      failedFiles: failCount,
      errors: errors.length > 0 ? errors : undefined
    };
  }

  /**
   * Combine extracted text from multiple files
   */
  static combineExtractedText(parsedFiles: ParsedFile[]): string {
    return parsedFiles
      .filter(f => f.success && f.extractedText)
      .map((f, i) => {
        const separator = `\n\n${'='.repeat(60)}\n`;
        return `${separator}## File ${i + 1}: ${f.originalName}${separator}\n${f.extractedText}`;
      })
      .join('\n');
  }

  /**
   * Get all tables from parsed files
   */
  static getAllTables(parsedFiles: ParsedFile[]): Array<{ filename: string; tables: any[] }> {
    return parsedFiles
      .filter(f => f.success && f.tables && f.tables.length > 0)
      .map(f => ({
        filename: f.originalName,
        tables: f.tables!
      }));
  }

  /**
   * Get all images from parsed files
   */
  static getAllImages(parsedFiles: ParsedFile[]): Array<{ filename: string; images: any[] }> {
    return parsedFiles
      .filter(f => f.success && f.images && f.images.length > 0)
      .map(f => ({
        filename: f.originalName,
        images: f.images!
      }));
  }

  /**
   * Check if a file type is supported
   */
  static isSupported(filename: string): boolean {
    const ext = '.' + filename.split('.').pop()?.toLowerCase();
    return ext in EXTENSION_MAP;
  }

  /**
   * Get list of supported file extensions
   */
  static getSupportedExtensions(): string[] {
    return Object.keys(EXTENSION_MAP);
  }

  /**
   * Get list of supported MIME types
   */
  static getSupportedMimeTypes(): string[] {
    return Object.keys(MIME_TYPE_MAP);
  }
}

/**
 * Create a singleton instance with default options
 */
export const fileProcessor = new FileProcessor();

/**
 * Convenience function to process a single file
 */
export async function processFile(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const processor = options ? new FileProcessor(options) : fileProcessor;
  return processor.processFile(buffer, filename, mimeType);
}

/**
 * Convenience function to process multiple files
 */
export async function processFiles(
  files: Array<{ buffer: Buffer; filename: string; mimeType?: string }>,
  options?: ProcessingOptions
): Promise<FileProcessingResponse> {
  const processor = options ? new FileProcessor(options) : fileProcessor;
  return processor.processFiles(files);
}
