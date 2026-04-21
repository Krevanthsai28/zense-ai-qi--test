/**
 * CSV Parser (.csv)
 * Extracts data from CSV files using PapaParse
 */

import Papa from 'papaparse';
import type { ParsedFile, ExtractedTable, ProcessingOptions } from '../types';

/**
 * Parse CSV file and extract content
 */
export async function parseCsv(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];

  try {
    // Convert buffer to string
    const csvContent = buffer.toString('utf-8');

    // Parse CSV with PapaParse
    const parseResult = Papa.parse<string[]>(csvContent, {
      header: false, // We'll handle headers manually for flexibility
      skipEmptyLines: true,
      dynamicTyping: false, // Keep everything as strings for consistency
      delimitersToGuess: [',', '\t', '|', ';'], // Auto-detect delimiter
    });

    // Collect parsing errors as warnings
    if (parseResult.errors && parseResult.errors.length > 0) {
      parseResult.errors.forEach(err => {
        warnings.push(`Row ${err.row}: ${err.message}`);
      });
    }

    const data = parseResult.data;

    if (!data || data.length === 0) {
      return {
        originalName: filename,
        mimeType: 'text/csv',
        fileType: 'csv',
        extractedText: '*(Empty CSV file)*',
        originalSize: buffer.length,
        processedAt: new Date().toISOString(),
        success: true,
        parseWarnings: ['CSV file is empty or contains no valid data']
      };
    }

    // First row as headers
    const headers = data[0].map((h, i) => 
      h ? String(h).trim() : `Column_${i + 1}`
    );

    // Remaining rows as data
    const rows = data.slice(1).map(row => 
      row.map(cell => cell !== undefined && cell !== null ? String(cell) : '')
    );

    // Convert to objects for rawData
    const rawData = rows.map(row => {
      const obj: Record<string, any> = {};
      headers.forEach((header, i) => {
        obj[header] = row[i] || '';
      });
      return obj;
    });

    // Create table structure
    const table: ExtractedTable = {
      headers,
      rows,
      rawData,
      rowCount: rows.length,
      columnCount: headers.length
    };

    // Format for LLM
    let formattedText = `# CSV Data: ${filename}\n\n`;
    formattedText += `**Rows:** ${rows.length}\n`;
    formattedText += `**Columns:** ${headers.length}\n`;
    formattedText += `**Delimiter:** ${parseResult.meta.delimiter || ','}\n\n`;
    formattedText += `---\n\n`;

    if (options?.tableFormat === 'json') {
      formattedText += '```json\n' + JSON.stringify(rawData, null, 2) + '\n```\n';
    } else if (options?.tableFormat === 'csv') {
      formattedText += '```csv\n';
      formattedText += headers.join(',') + '\n';
      rows.forEach(row => {
        formattedText += row.map(cell => 
          cell.includes(',') || cell.includes('"') || cell.includes('\n') 
            ? `"${cell.replace(/"/g, '""')}"` 
            : cell
        ).join(',') + '\n';
      });
      formattedText += '```\n';
    } else {
      // Default: Markdown table
      formattedText += `| ${headers.join(' | ')} |\n`;
      formattedText += `| ${headers.map(() => '---').join(' | ')} |\n`;
      
      rows.forEach(row => {
        const paddedRow = [...row];
        while (paddedRow.length < headers.length) {
          paddedRow.push('');
        }
        // Escape pipe characters in cell content
        const escapedRow = paddedRow.map(cell => cell.replace(/\|/g, '\\|'));
        formattedText += `| ${escapedRow.slice(0, headers.length).join(' | ')} |\n`;
      });
    }

    return {
      originalName: filename,
      mimeType: 'text/csv',
      fileType: 'csv',
      extractedText: formattedText,
      tables: [table],
      metadata: {
        rowCount: rows.length,
        columnCount: headers.length,
        delimiter: parseResult.meta.delimiter,
        headers: headers
      },
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'text/csv',
      fileType: 'csv',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse CSV: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}
