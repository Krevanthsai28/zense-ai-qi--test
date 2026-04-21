/**
 * HTML Parser (.html, .htm)
 * Extracts clean text from HTML using regex-based parsing
 * (Avoids cheerio compatibility issues with Next.js)
 */

import type { ParsedFile, ExtractedTable, ProcessingOptions, DocumentMetadata } from '../types';

/**
 * Parse HTML file and extract content
 */
export async function parseHtml(
  buffer: Buffer,
  filename: string,
  options?: ProcessingOptions
): Promise<ParsedFile> {
  const warnings: string[] = [];
  const tables: ExtractedTable[] = [];

  try {
    // Convert buffer to string
    let htmlContent = buffer.toString('utf-8');

    // Extract title
    const titleMatch = htmlContent.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : undefined;

    // Extract meta description
    const metaMatch = htmlContent.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i);
    const metaDescription = metaMatch ? metaMatch[1] : undefined;

    // Remove script and style elements
    htmlContent = htmlContent.replace(/<script[\s\S]*?<\/script>/gi, '');
    htmlContent = htmlContent.replace(/<style[\s\S]*?<\/style>/gi, '');
    htmlContent = htmlContent.replace(/<noscript[\s\S]*?<\/noscript>/gi, '');
    htmlContent = htmlContent.replace(/<!--[\s\S]*?-->/g, '');

    // Extract tables
    const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
    let tableMatch;
    
    while ((tableMatch = tableRegex.exec(htmlContent)) !== null) {
      const tableHtml = tableMatch[1];
      const headers: string[] = [];
      const rows: string[][] = [];

      // Extract header cells
      const headerRowMatch = tableHtml.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i) ||
                             tableHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
      
      if (headerRowMatch) {
        const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
        let thMatch;
        while ((thMatch = thRegex.exec(headerRowMatch[1])) !== null) {
          headers.push(stripHtmlTags(thMatch[1]).trim());
        }
        
        // If no th found, try td from first row
        if (headers.length === 0) {
          const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
          let tdMatch;
          while ((tdMatch = tdRegex.exec(headerRowMatch[1])) !== null) {
            headers.push(stripHtmlTags(tdMatch[1]).trim());
          }
        }
      }

      // Extract data rows
      const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
      const rowsHtml = tbodyMatch ? tbodyMatch[1] : tableHtml;
      
      const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let trMatch;
      let isFirstRow = true;
      
      while ((trMatch = trRegex.exec(rowsHtml)) !== null) {
        // Skip first row if we already used it for headers
        if (isFirstRow && headers.length > 0 && !tbodyMatch) {
          isFirstRow = false;
          continue;
        }
        isFirstRow = false;

        const row: string[] = [];
        const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
        let cellMatch;
        
        while ((cellMatch = cellRegex.exec(trMatch[1])) !== null) {
          row.push(stripHtmlTags(cellMatch[1]).trim());
        }
        
        if (row.length > 0 && row.some(cell => cell.length > 0)) {
          rows.push(row);
        }
      }

      // Only add if table has content
      if (rows.length > 0) {
        const finalHeaders = headers.length > 0 
          ? headers 
          : rows[0]?.map((_, i) => `Column_${i + 1}`) || [];

        const dataRowsOnly = headers.length === 0 ? rows.slice(1) : rows;

        tables.push({
          headers: finalHeaders,
          rows: dataRowsOnly,
          rawData: dataRowsOnly.map(row => {
            const obj: Record<string, any> = {};
            finalHeaders.forEach((h, i) => {
              obj[h] = row[i] || '';
            });
            return obj;
          }),
          rowCount: dataRowsOnly.length,
          columnCount: finalHeaders.length
        });
      }
    }

    // Extract headings
    const headings: { level: number; text: string }[] = [];
    const headingRegex = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
    let headingMatch;
    
    while ((headingMatch = headingRegex.exec(htmlContent)) !== null) {
      const level = parseInt(headingMatch[1]);
      const text = stripHtmlTags(headingMatch[2]).trim();
      if (text) {
        headings.push({ level, text });
      }
    }

    // Extract main text content
    // Try to find main content area
    let mainContent = '';
    const mainMatch = htmlContent.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
                      htmlContent.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
                      htmlContent.match(/<div[^>]*(?:class|id)=["'][^"']*(?:content|main)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    
    if (mainMatch && mainMatch[1].trim().length > 50) {
      mainContent = mainMatch[1];
    } else {
      // Fall back to body
      const bodyMatch = htmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      mainContent = bodyMatch ? bodyMatch[1] : htmlContent;
    }

    // Strip HTML tags and normalize whitespace
    let extractedText = stripHtmlTags(mainContent);
    extractedText = extractedText
      .replace(/\s+/g, ' ')
      .replace(/\n\s*\n/g, '\n\n')
      .trim();

    // Build metadata
    const metadata: DocumentMetadata = {
      title,
      wordCount: extractedText.split(/\s+/).filter((w: string) => w.length > 0).length,
      characterCount: extractedText.length,
      tableCount: tables.length,
      headingCount: headings.length,
      metaDescription
    };

    // Format for LLM
    let formattedText = `# HTML Document: ${filename}\n\n`;
    if (title) formattedText += `**Title:** ${title}\n`;
    formattedText += `**Words:** ${metadata.wordCount}\n`;
    if (tables.length > 0) formattedText += `**Tables:** ${tables.length}\n`;
    if (headings.length > 0) formattedText += `**Headings:** ${headings.length}\n`;
    formattedText += `\n---\n\n`;

    // Add document structure (headings)
    if (headings.length > 0) {
      formattedText += `## Document Structure\n\n`;
      headings.forEach(h => {
        formattedText += `${'  '.repeat(h.level - 1)}- ${h.text}\n`;
      });
      formattedText += `\n---\n\n`;
    }

    // Add main content
    formattedText += `## Content\n\n${extractedText}\n`;

    // Add tables in markdown format
    if (tables.length > 0) {
      formattedText += `\n---\n\n## Tables\n\n`;
      tables.forEach((table, i) => {
        formattedText += `### Table ${i + 1}\n\n`;
        formattedText += `| ${table.headers.join(' | ')} |\n`;
        formattedText += `| ${table.headers.map(() => '---').join(' | ')} |\n`;
        table.rows.forEach(row => {
          const paddedRow = [...row];
          while (paddedRow.length < table.headers.length) {
            paddedRow.push('');
          }
          formattedText += `| ${paddedRow.slice(0, table.headers.length).join(' | ')} |\n`;
        });
        formattedText += '\n';
      });
    }

    return {
      originalName: filename,
      mimeType: 'text/html',
      fileType: 'html',
      extractedText: formattedText,
      tables: tables.length > 0 ? tables : undefined,
      metadata,
      parseWarnings: warnings.length > 0 ? warnings : undefined,
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: true
    };

  } catch (error) {
    return {
      originalName: filename,
      mimeType: 'text/html',
      fileType: 'html',
      extractedText: '',
      originalSize: buffer.length,
      processedAt: new Date().toISOString(),
      success: false,
      error: `Failed to parse HTML: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Strip HTML tags from a string
 */
function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&[a-z]+;/gi, ' ');
}
