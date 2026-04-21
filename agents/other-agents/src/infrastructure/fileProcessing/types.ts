/**
 * File Processing Types
 * Defines the data structures for the centralized file parsing service
 */

/**
 * Supported file types for processing
 */
export type SupportedFileType = 
  | 'pdf'
  | 'docx'
  | 'doc'
  | 'xlsx'
  | 'xls'
  | 'csv'
  | 'json'
  | 'txt'
  | 'md'
  | 'html'
  | 'png'
  | 'jpg'
  | 'jpeg'
  | 'gif'
  | 'webp'
  | 'bmp';

/**
 * MIME types mapping for supported files
 */
export const MIME_TYPE_MAP: Record<string, SupportedFileType> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'text/csv': 'csv',
  'application/json': 'json',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/html': 'html',
  // Image types
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
};

/**
 * File extension to type mapping
 */
export const EXTENSION_MAP: Record<string, SupportedFileType> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.doc': 'doc',
  '.xlsx': 'xlsx',
  '.xls': 'xls',
  '.csv': 'csv',
  '.json': 'json',
  '.txt': 'txt',
  '.md': 'md',
  '.html': 'html',
  '.htm': 'html',
  // Image extensions
  '.png': 'png',
  '.jpg': 'jpg',
  '.jpeg': 'jpeg',
  '.gif': 'gif',
  '.webp': 'webp',
  '.bmp': 'bmp',
};

/**
 * Extracted table data from spreadsheets or documents
 */
export interface ExtractedTable {
  /** Name of the sheet (for Excel files) */
  sheetName?: string;
  /** Column headers */
  headers: string[];
  /** Row data as string arrays */
  rows: string[][];
  /** Raw data as key-value objects */
  rawData: Record<string, any>[];
  /** Number of rows */
  rowCount: number;
  /** Number of columns */
  columnCount: number;
}

/**
 * Extracted image from documents
 */
export interface ExtractedImage {
  /** Base64 encoded image data */
  base64: string;
  /** Image MIME type */
  mimeType: string;
  /** Image description (from OCR or vision analysis) */
  description?: string;
  /** Page number where image was found */
  pageNumber?: number;
  /** Original filename if available */
  filename?: string;
}

/**
 * Document metadata
 */
export interface DocumentMetadata {
  /** Number of pages (for PDF/Word) */
  pageCount?: number;
  /** Document title */
  title?: string;
  /** Document author */
  author?: string;
  /** Creation date */
  createdDate?: string;
  /** Last modified date */
  modifiedDate?: string;
  /** Word count */
  wordCount?: number;
  /** Character count */
  characterCount?: number;
  /** Custom metadata fields */
  [key: string]: any;
}

/**
 * Result of parsing a file
 */
export interface ParsedFile {
  /** Original filename */
  originalName: string;
  /** Detected MIME type */
  mimeType: string;
  /** Detected file type */
  fileType: SupportedFileType;
  /** Extracted text content (formatted for LLM) */
  extractedText: string;
  /** Extracted tables (for spreadsheets/documents with tables) */
  tables?: ExtractedTable[];
  /** Extracted images with descriptions */
  images?: ExtractedImage[];
  /** Document metadata */
  metadata?: DocumentMetadata;
  /** Any warnings during parsing */
  parseWarnings?: string[];
  /** Size of original file in bytes */
  originalSize: number;
  /** Processing timestamp */
  processedAt: string;
  /** Whether parsing was successful */
  success: boolean;
  /** Error message if parsing failed */
  error?: string;
}

/**
 * Options for file processing
 */
export interface ProcessingOptions {
  /** Whether to extract images from documents */
  extractImages?: boolean;
  /** Whether to use vision AI for image descriptions */
  useVisionAI?: boolean;
  /** Maximum file size in bytes (default: 50MB) */
  maxFileSize?: number;
  /** Whether to preserve formatting hints */
  preserveFormatting?: boolean;
  /** Target output format for tables */
  tableFormat?: 'markdown' | 'json' | 'csv';
}

/**
 * Default processing options
 */
export const DEFAULT_PROCESSING_OPTIONS: ProcessingOptions = {
  extractImages: true,
  useVisionAI: false,
  maxFileSize: 50 * 1024 * 1024, // 50MB
  preserveFormatting: true,
  tableFormat: 'markdown',
};

/**
 * Upload request containing multiple files
 */
export interface FileUploadRequest {
  files: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    size: number;
  }[];
  options?: ProcessingOptions;
}

/**
 * Response from file processing
 */
export interface FileProcessingResponse {
  success: boolean;
  processedFiles: ParsedFile[];
  totalFiles: number;
  successfulFiles: number;
  failedFiles: number;
  errors?: string[];
}
