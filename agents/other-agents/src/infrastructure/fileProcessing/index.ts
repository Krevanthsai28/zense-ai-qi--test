/**
 * File Processing Module
 * Centralized file parsing service for all agents
 * 
 * Supported Formats:
 * - PDF (.pdf)
 * - Word (.docx, .doc)
 * - Excel (.xlsx, .xls)
 * - CSV (.csv)
 * - JSON (.json)
 * - Text (.txt)
 * - Markdown (.md)
 * - HTML (.html, .htm)
 * 
 * Usage:
 * ```typescript
 * import { processFile, processFiles, FileProcessor } from '@/infrastructure/fileProcessing';
 * 
 * // Single file
 * const result = await processFile(buffer, 'document.pdf');
 * console.log(result.extractedText);
 * 
 * // Multiple files
 * const results = await processFiles([
 *   { buffer: buf1, filename: 'data.xlsx' },
 *   { buffer: buf2, filename: 'report.pdf' }
 * ]);
 * 
 * // Combine all extracted text for LLM
 * const combinedText = FileProcessor.combineExtractedText(results.processedFiles);
 * ```
 */

// Main processor
export { 
  FileProcessor, 
  fileProcessor, 
  processFile, 
  processFiles 
} from './FileProcessor';

// Types
export type {
  ParsedFile,
  ProcessingOptions,
  FileProcessingResponse,
  SupportedFileType,
  ExtractedTable,
  ExtractedImage,
  DocumentMetadata,
  FileUploadRequest
} from './types';

// Constants
export {
  MIME_TYPE_MAP,
  EXTENSION_MAP,
  DEFAULT_PROCESSING_OPTIONS
} from './types';

// Individual parsers (for advanced use cases)
export {
  parseExcel,
  parsePdf,
  parseWord,
  parseCsv,
  parseText,
  parseJson,
  parseHtml
} from './parsers';
