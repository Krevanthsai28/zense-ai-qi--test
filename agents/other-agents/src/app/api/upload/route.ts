/**
 * Unified File Upload API
 * Handles file uploads and processing for all agents
 * 
 * POST /api/upload
 * - Accepts multipart/form-data with files
 * - Returns parsed content ready for LLM processing
 */

import { NextRequest, NextResponse } from 'next/server';
import { 
  processFiles, 
  FileProcessor, 
  ProcessingOptions,
  ParsedFile 
} from '@/infrastructure/fileProcessing';

// Maximum file size: 50MB
const MAX_FILE_SIZE = 50 * 1024 * 1024;

// Maximum files per request
const MAX_FILES = 10;

/**
 * POST /api/upload
 * Upload and process files
 */
export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';

    // Handle multipart form data (file upload)
    if (contentType.includes('multipart/form-data')) {
      return await handleMultipartUpload(req);
    }

    // Handle JSON payload (base64 encoded files)
    if (contentType.includes('application/json')) {
      return await handleJsonUpload(req);
    }

    return NextResponse.json(
      { error: 'Unsupported content type. Use multipart/form-data or application/json' },
      { status: 400 }
    );

  } catch (error) {
    console.error('Upload API error:', error);
    return NextResponse.json(
      { error: `Upload failed: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

/**
 * Handle multipart/form-data uploads
 */
async function handleMultipartUpload(req: NextRequest) {
  const formData = await req.formData();
  const files = formData.getAll('files') as File[];
  
  // Also support single file upload with 'file' key
  const singleFile = formData.get('file') as File | null;
  if (singleFile && files.length === 0) {
    files.push(singleFile);
  }

  if (files.length === 0) {
    return NextResponse.json(
      { error: 'No files provided' },
      { status: 400 }
    );
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_FILES} files allowed per request` },
      { status: 400 }
    );
  }

  // Get processing options from form data
  const options: ProcessingOptions = {
    extractImages: formData.get('extractImages') === 'true',
    useVisionAI: formData.get('useVisionAI') === 'true',
    tableFormat: (formData.get('tableFormat') as 'markdown' | 'json' | 'csv') || 'markdown',
    preserveFormatting: formData.get('preserveFormatting') !== 'false'
  };

  // Validate and prepare files
  const filesToProcess: Array<{ buffer: Buffer; filename: string; mimeType?: string }> = [];
  const validationErrors: string[] = [];

  for (const file of files) {
    // Check file size
    if (file.size > MAX_FILE_SIZE) {
      validationErrors.push(`${file.name}: File too large (max ${MAX_FILE_SIZE / (1024 * 1024)}MB)`);
      continue;
    }

    // Check if supported
    if (!FileProcessor.isSupported(file.name)) {
      validationErrors.push(`${file.name}: Unsupported file type`);
      continue;
    }

    // Convert to buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    filesToProcess.push({
      buffer,
      filename: file.name,
      mimeType: file.type
    });
  }

  if (filesToProcess.length === 0) {
    return NextResponse.json(
      { 
        error: 'No valid files to process',
        validationErrors 
      },
      { status: 400 }
    );
  }

  // Process files
  const processor = new FileProcessor(options);
  const result = await processor.processFiles(filesToProcess);

  // Add validation errors to response
  if (validationErrors.length > 0) {
    result.errors = [...(result.errors || []), ...validationErrors];
  }

  // Return processed results
  return NextResponse.json({
    success: result.success,
    totalFiles: result.totalFiles + validationErrors.length,
    successfulFiles: result.successfulFiles,
    failedFiles: result.failedFiles + validationErrors.length,
    files: result.processedFiles.map(formatParsedFileForResponse),
    combinedText: FileProcessor.combineExtractedText(result.processedFiles),
    errors: result.errors,
    supportedFormats: FileProcessor.getSupportedExtensions()
  });
}

/**
 * Handle JSON payload with base64 encoded files
 */
async function handleJsonUpload(req: NextRequest) {
  const body = await req.json();
  const { files, options } = body;

  if (!files || !Array.isArray(files) || files.length === 0) {
    return NextResponse.json(
      { error: 'No files provided in request body' },
      { status: 400 }
    );
  }

  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_FILES} files allowed per request` },
      { status: 400 }
    );
  }

  // Prepare files from base64
  const filesToProcess: Array<{ buffer: Buffer; filename: string; mimeType?: string }> = [];
  const validationErrors: string[] = [];

  for (const file of files) {
    if (!file.content || !file.filename) {
      validationErrors.push('Invalid file object: missing content or filename');
      continue;
    }

    // Check if supported
    if (!FileProcessor.isSupported(file.filename)) {
      validationErrors.push(`${file.filename}: Unsupported file type`);
      continue;
    }

    // Decode base64 content
    let buffer: Buffer;
    try {
      // Handle both plain base64 and data URL format
      const base64Data = file.content.includes(',') 
        ? file.content.split(',')[1] 
        : file.content;
      buffer = Buffer.from(base64Data, 'base64');
    } catch {
      validationErrors.push(`${file.filename}: Invalid base64 content`);
      continue;
    }

    // Check size
    if (buffer.length > MAX_FILE_SIZE) {
      validationErrors.push(`${file.filename}: File too large (max ${MAX_FILE_SIZE / (1024 * 1024)}MB)`);
      continue;
    }

    filesToProcess.push({
      buffer,
      filename: file.filename,
      mimeType: file.mimeType
    });
  }

  if (filesToProcess.length === 0) {
    return NextResponse.json(
      { 
        error: 'No valid files to process',
        validationErrors 
      },
      { status: 400 }
    );
  }

  // Process files
  const processingOptions: ProcessingOptions = {
    extractImages: options?.extractImages ?? true,
    useVisionAI: options?.useVisionAI ?? false,
    tableFormat: options?.tableFormat ?? 'markdown',
    preserveFormatting: options?.preserveFormatting ?? true
  };

  const processor = new FileProcessor(processingOptions);
  const result = await processor.processFiles(filesToProcess);

  // Add validation errors to response
  if (validationErrors.length > 0) {
    result.errors = [...(result.errors || []), ...validationErrors];
  }

  // Return processed results
  return NextResponse.json({
    success: result.success,
    totalFiles: result.totalFiles + validationErrors.length,
    successfulFiles: result.successfulFiles,
    failedFiles: result.failedFiles + validationErrors.length,
    files: result.processedFiles.map(formatParsedFileForResponse),
    combinedText: FileProcessor.combineExtractedText(result.processedFiles),
    errors: result.errors,
    supportedFormats: FileProcessor.getSupportedExtensions()
  });
}

/**
 * Format parsed file for API response
 */
function formatParsedFileForResponse(file: ParsedFile) {
  return {
    filename: file.originalName,
    fileType: file.fileType,
    mimeType: file.mimeType,
    success: file.success,
    extractedText: file.extractedText,
    tables: file.tables,
    metadata: file.metadata,
    warnings: file.parseWarnings,
    error: file.error,
    originalSize: file.originalSize,
    processedAt: file.processedAt
  };
}

/**
 * GET /api/upload
 * Return supported formats info
 */
export async function GET() {
  return NextResponse.json({
    supportedFormats: FileProcessor.getSupportedExtensions(),
    supportedMimeTypes: FileProcessor.getSupportedMimeTypes(),
    maxFileSize: MAX_FILE_SIZE,
    maxFileSizeMB: MAX_FILE_SIZE / (1024 * 1024),
    maxFiles: MAX_FILES,
    usage: {
      multipart: {
        method: 'POST',
        contentType: 'multipart/form-data',
        fields: {
          files: 'File[] - The files to upload',
          file: 'File - Single file upload (alternative)',
          extractImages: 'boolean - Extract images from documents',
          useVisionAI: 'boolean - Use AI for image descriptions',
          tableFormat: 'markdown | json | csv - Output format for tables'
        }
      },
      json: {
        method: 'POST',
        contentType: 'application/json',
        body: {
          files: '[{ content: base64, filename: string, mimeType?: string }]',
          options: '{ extractImages?, useVisionAI?, tableFormat? }'
        }
      }
    }
  });
}
