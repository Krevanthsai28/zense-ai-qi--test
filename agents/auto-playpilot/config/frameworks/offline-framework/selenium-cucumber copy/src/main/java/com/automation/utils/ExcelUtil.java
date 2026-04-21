package com.automation.utils;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

import java.io.FileInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * ExcelUtil — reads Excel files (.xls / .xlsx) and returns data as
 * {@code List<Map<String, String>>} where each Map represents one row,
 * keyed by the header values from row 0 of the sheet.
 *
 * Usage:
 * <pre>
 *   // Read all rows from a named sheet
 *   List&lt;Map&lt;String, String&gt;&gt; rows =
 *       ExcelUtil.getSheetDataAsMap("test-data/users.xlsx", "Users");
 *   String username = rows.get(0).get("username");
 *
 *   // Read a single cell
 *   String value = ExcelUtil.getCellValue("test-data/data.xlsx", "Sheet1", 1, 0);
 * </pre>
 *
 * Supports both .xls (HSSF) and .xlsx (XSSF) via WorkbookFactory auto-detection.
 * All cell values are normalised to String regardless of their original Excel type.
 */
public class ExcelUtil {

    private static final Logger logger = LogManager.getLogger(ExcelUtil.class);

    // Private constructor — utility class, not meant to be instantiated
    private ExcelUtil() {}

    // ─── Public API ─────────────────────────────────────────────────────────

    /**
     * Reads all data rows from a named sheet and returns each row as a
     * {@code Map<String, String>} keyed by the first-row header values.
     *
     * Row 0 is treated as the header row and is NOT included in the returned list.
     * Fully empty rows (all blank cells) are silently skipped.
     *
     * @param filePath  absolute or relative path to the Excel file
     * @param sheetName name of the worksheet to read
     * @return list of row-maps; empty list if the sheet has only a header row
     * @throws RuntimeException if the file cannot be opened or the sheet is not found
     */
    public static List<Map<String, String>> getSheetDataAsMap(String filePath, String sheetName) {
        logger.info("ExcelUtil: reading sheet '{}' from '{}'", sheetName, filePath);

        List<Map<String, String>> dataList = new ArrayList<>();

        try (FileInputStream fis = new FileInputStream(filePath);
             Workbook workbook = WorkbookFactory.create(fis)) {

            Sheet sheet = workbook.getSheet(sheetName);
            if (sheet == null) {
                logger.error("ExcelUtil: sheet '{}' not found in '{}'", sheetName, filePath);
                throw new RuntimeException(
                        "Sheet '" + sheetName + "' not found in Excel file: " + filePath);
            }

            // Row 0 — header row: collect column names
            Row headerRow = sheet.getRow(0);
            if (headerRow == null) {
                logger.warn("ExcelUtil: sheet '{}' is empty — no header row", sheetName);
                return dataList;
            }

            int columnCount = headerRow.getLastCellNum();
            List<String> headers = new ArrayList<>();
            for (int col = 0; col < columnCount; col++) {
                headers.add(getCellValueAsString(headerRow.getCell(col)));
            }
            logger.debug("ExcelUtil: headers: {}", headers);

            // Rows 1..N — data rows
            int lastRow = sheet.getLastRowNum();
            for (int rowIdx = 1; rowIdx <= lastRow; rowIdx++) {
                Row row = sheet.getRow(rowIdx);
                if (row == null) continue;

                Map<String, String> rowMap = new LinkedHashMap<>();
                boolean hasData = false;

                for (int col = 0; col < columnCount; col++) {
                    String value = getCellValueAsString(row.getCell(col));
                    rowMap.put(headers.get(col), value);
                    if (!value.isEmpty()) hasData = true;
                }

                // Skip fully blank rows
                if (hasData) {
                    dataList.add(rowMap);
                    logger.debug("ExcelUtil: row {} → {}", rowIdx, rowMap);
                }
            }

            logger.info("ExcelUtil: {} data rows read from sheet '{}'", dataList.size(), sheetName);

        } catch (IOException e) {
            logger.error("ExcelUtil: failed to read '{}' — {}", filePath, e.getMessage(), e);
            throw new RuntimeException("Failed to read Excel file: " + filePath, e);
        }

        return dataList;
    }

    /**
     * Reads data by 0-based sheet index instead of sheet name.
     *
     * @param filePath   absolute or relative path to the Excel file
     * @param sheetIndex 0-based index of the worksheet
     * @return list of row-maps keyed by header values
     */
    public static List<Map<String, String>> getSheetDataAsMap(String filePath, int sheetIndex) {
        logger.info("ExcelUtil: reading sheet index {} from '{}'", sheetIndex, filePath);

        try (FileInputStream fis = new FileInputStream(filePath);
             Workbook workbook = WorkbookFactory.create(fis)) {

            Sheet sheet = workbook.getSheetAt(sheetIndex);
            logger.info("ExcelUtil: resolved sheet name '{}' for index {}", sheet.getSheetName(), sheetIndex);
            // Re-delegate by name so all logic stays in one place
            return getSheetDataAsMap(filePath, sheet.getSheetName());

        } catch (IOException e) {
            logger.error("ExcelUtil: failed to read '{}' — {}", filePath, e.getMessage(), e);
            throw new RuntimeException("Failed to read Excel file: " + filePath, e);
        }
    }

    /**
     * Returns a single cell value by row and column index (both 0-based).
     *
     * @param filePath  path to the Excel file
     * @param sheetName worksheet name
     * @param rowIndex  0-based row index
     * @param colIndex  0-based column index
     * @return cell value as String; empty string if the cell is blank or null
     */
    public static String getCellValue(String filePath, String sheetName,
                                      int rowIndex, int colIndex) {
        logger.debug("ExcelUtil: getCellValue sheet='{}' row={} col={}", sheetName, rowIndex, colIndex);

        try (FileInputStream fis = new FileInputStream(filePath);
             Workbook workbook = WorkbookFactory.create(fis)) {

            Sheet sheet = workbook.getSheet(sheetName);
            if (sheet == null) {
                throw new RuntimeException("Sheet '" + sheetName + "' not found in: " + filePath);
            }
            Row row = sheet.getRow(rowIndex);
            if (row == null) return "";
            return getCellValueAsString(row.getCell(colIndex));

        } catch (IOException e) {
            logger.error("ExcelUtil: failed to read cell — {}", e.getMessage(), e);
            throw new RuntimeException("Failed to read cell from Excel file: " + filePath, e);
        }
    }

    // ─── Internal helpers ────────────────────────────────────────────────────

    /**
     * Converts any {@link Cell} to its trimmed String representation.
     * Handles NUMERIC (including date-formatted), STRING, BOOLEAN, FORMULA, BLANK.
     * Returns empty string for null cells.
     *
     * Whole numbers (e.g., 42.0 in Excel) are returned as "42" (no trailing .0).
     *
     * @param cell the POI Cell (may be null)
     * @return trimmed String value, never null
     */
    private static String getCellValueAsString(Cell cell) {
        if (cell == null) return "";

        switch (cell.getCellType()) {

            case STRING:
                return cell.getStringCellValue().trim();

            case NUMERIC:
                // Check if the numeric cell is formatted as a date
                if (DateUtil.isCellDateFormatted(cell)) {
                    return cell.getLocalDateTimeCellValue().toLocalDate().toString();
                }
                // Suppress trailing ".0" for whole numbers
                double num = cell.getNumericCellValue();
                if (num == Math.floor(num) && !Double.isInfinite(num)) {
                    return String.valueOf((long) num);
                }
                return String.valueOf(num);

            case BOOLEAN:
                return String.valueOf(cell.getBooleanCellValue());

            case FORMULA:
                // Use the cached formula result rather than re-evaluating
                CellType cached = cell.getCachedFormulaResultType();
                if (cached == CellType.STRING)  return cell.getStringCellValue().trim();
                if (cached == CellType.NUMERIC) return String.valueOf(cell.getNumericCellValue());
                if (cached == CellType.BOOLEAN) return String.valueOf(cell.getBooleanCellValue());
                return "";

            case BLANK:
            case ERROR:
            default:
                return "";
        }
    }
}
