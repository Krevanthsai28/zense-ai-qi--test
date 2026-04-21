/**
 * Excel Parser (.xlsx, .xls)
 * Extracts data from Excel spreadsheets using SheetJS
 */

import * as XLSX from 'xlsx';
import type { ParsedFile, ExtractedTable, ProcessingOptions } from '../types';

/**
 * Parse Excel file and extract content
 */
export async function parseExcel(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const startTime = Date.now();
  const warnings: string[] = [];

  try {
    // Read workbook from buffer
    const workbook = XLSX.read(buffer, { 
      type: 'buffer',
      cellDates: true,
      cellNF: true,
      cellStyles: true
    });

    const tables: ExtractedTable[] = [];
    let fullText = '';
    let totalRows = 0;
    let totalCols = 0;

    // Process each sheet
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      
      if (!sheet) {
        warnings.push(`Sheet "${sheetName}" is empty or could not be read`);
        continue;
      }

      // Get range of the sheet
      const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
      const rowCount = range.e.r - range.s.r + 1;
      const colCount = range.e.c - range.s.c + 1;

      // Convert to array of arrays (including header)
      const jsonData = XLSX.utils.sheet_to_json<string[]>(sheet, { 
        header: 1, 
        defval: '',
        blankrows: false 
      });

      if (jsonData.length === 0) {
        warnings.push(`Sheet "${sheetName}" has no data`);
        continue;
      }

      // First row as headers
      const headers = (jsonData[0] || []).map((h, i) => 
        h ? String(h).trim() : `Column_${i + 1}`
      );
      
      // Remaining rows as data
      const rows = jsonData.slice(1).map(row => 
        row.map(cell => cell !== undefined && cell !== null ? String(cell) : '')
      );

      // Get raw data as objects
      const rawData = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
        defval: '',
        blankrows: false
      });

      tables.push({
        sheetName,
        headers,
        rows,
        rawData,
        rowCount: rows.length,
        columnCount: headers.length
      });

      totalRows += rows.length;
      totalCols = Math.max(totalCols, headers.length);

      // Format as markdown table for LLM
      fullText += `\n## Sheet: ${sheetName}\n\n`;
      
      if (options?.tableFormat === 'json') {
        fullText += '```json\n' + JSON.stringify(rawData, null, 2) + '\n```\n';
      } else if (options?.tableFormat === 'csv') {
        fullText += '```csv\n';
        fullText += headers.join(',') + '\n';
        rows.forEach(row => {
          fullText += row.map(cell => 
            cell.includes(',') || cell.includes('"') ? `"${cell.replace(/"/g, '""')}"` : cell
          ).join(',') + '\n';
        });
        fullText += '```\n';
      } else {
        // Default: Markdown table
        if (headers.length > 0) {
          fullText += `| ${headers.join(' | ')} |\n`;
          fullText += `| ${headers.map(() => '---').join(' | ')} |\n`;
          
          rows.forEach(row => {
            const paddedRow = [...row];
            while (paddedRow.length < headers.length) {
              paddedRow.push('');
            }
            fullText += `| ${paddedRow.slice(0, headers.length).join(' | ')} |\n`;
          });
        }
      }
      
      fullText += `\n*${rows.length} rows, ${headers.length} columns*\n`;
    }

    // Add summary
    const summary = `\n---\n**Excel Summary:**\n- File: ${filename}\n- Sheets: ${workbook.SheetNames.length}\n- Total Data Rows: ${totalRows}\n- Max Columns: ${totalCols}\n`;
    fullText = summary + fullText;

    return {
      originalName: filename,
      mimeType: filename.endsWith('.xlsx') 
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/vnd.ms-excel',
      fileType: filename.endsWith('.xlsx') ? 'xlsx' : 'xls',
      extractedText: fullText.trim(),
      tables,
      metadata: {
        pageCount: workbook.SheetNames.length,
        title: workbook.Props?.Title,
        author: workbook.Props?.Author,
        createdDate: workbook.Props?.CreatedDate?.toString(),
        modifiedDate: workbook.Props?.ModifiedDate?.toString(),
        sheetNames: workbook.SheetNames,
        totalRows,
        totalColumns: totalCols
      },
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileType: 'xlsx',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse Excel file: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}
