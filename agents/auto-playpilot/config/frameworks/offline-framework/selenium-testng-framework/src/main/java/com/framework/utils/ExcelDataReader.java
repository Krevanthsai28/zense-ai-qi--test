package com.framework.utils;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.FileInputStream;
import java.io.IOException;
import java.util.*;

/**
 * Excel data reader built on Apache POI.
 *
 * <p>Supports {@code .xlsx} files and provides:
 * <ul>
 *   <li>Sheet → List&lt;List&lt;String&gt;&gt;</li>
 *   <li>Sheet → List&lt;Map&lt;String, String&gt;&gt; (header-keyed maps)</li>
 *   <li>Single cell / row / column access</li>
 *   <li>{@code Object[][]} output for TestNG {@code @DataProvider}</li>
 * </ul>
 *
 * <p>Usage:
 * <pre>
 *   ExcelDataReader reader = new ExcelDataReader("src/test/resources/testdata/LoginTestData.xlsx");
 *   List&lt;Map&lt;String,String&gt;&gt; rows = reader.getSheetDataAsMaps("LoginData");
 *   reader.closeWorkbook();
 * </pre>
 */
public class ExcelDataReader {

    private static final Logger log = LogManager.getLogger(ExcelDataReader.class);

    private Workbook workbook;
    private final String filePath;

    public ExcelDataReader(String filePath) {
        this.filePath = filePath;
        openWorkbook();
    }

    // ------------------------------------------------------------------ //
    //  Workbook lifecycle                                                  //
    // ------------------------------------------------------------------ //

    private void openWorkbook() {
        try (FileInputStream fis = new FileInputStream(filePath)) {
            workbook = new XSSFWorkbook(fis);
            log.info("Opened Excel workbook: {}", filePath);
        } catch (IOException e) {
            log.error("Failed to open Excel file: {}", filePath, e);
            throw new RuntimeException("Cannot open Excel file: " + filePath, e);
        }
    }

    public void closeWorkbook() {
        if (workbook != null) {
            try {
                workbook.close();
                log.info("Closed Excel workbook: {}", filePath);
            } catch (IOException e) {
                log.warn("Error closing workbook: {}", e.getMessage());
            }
        }
    }

    // ------------------------------------------------------------------ //
    //  Row / column counts                                                 //
    // ------------------------------------------------------------------ //

    /**
     * Returns the number of data rows (excludes the header row at index 0).
     */
    public int getRowCount(String sheetName) {
        return getSheet(sheetName).getLastRowNum(); // 0-indexed, so last == count of data rows
    }

    /**
     * Returns the number of columns in the header row.
     */
    public int getColumnCount(String sheetName) {
        Row header = getSheet(sheetName).getRow(0);
        return header == null ? 0 : header.getLastCellNum();
    }

    // ------------------------------------------------------------------ //
    //  Single cell                                                         //
    // ------------------------------------------------------------------ //

    /**
     * Returns one cell value as a String.
     *
     * @param sheetName sheet name
     * @param rowIndex  0-based row index (row 0 = header)
     * @param colIndex  0-based column index
     */
    public String getCellValue(String sheetName, int rowIndex, int colIndex) {
        Row row = getSheet(sheetName).getRow(rowIndex);
        if (row == null) return "";
        return cellToString(row.getCell(colIndex));
    }

    // ------------------------------------------------------------------ //
    //  Row data                                                            //
    // ------------------------------------------------------------------ //

    /**
     * Returns all cells in a row as a List of Strings.
     *
     * @param rowIndex 0-based index (row 0 = header)
     */
    public List<String> getRowData(String sheetName, int rowIndex) {
        List<String> rowData = new ArrayList<>();
        Row row = getSheet(sheetName).getRow(rowIndex);
        if (row == null) return rowData;
        for (int i = 0; i < row.getLastCellNum(); i++) {
            rowData.add(cellToString(row.getCell(i)));
        }
        return rowData;
    }

    // ------------------------------------------------------------------ //
    //  Full sheet data                                                     //
    // ------------------------------------------------------------------ //

    /**
     * Returns ALL rows (including header at index 0) as a List of String Lists.
     */
    public List<List<String>> getSheetData(String sheetName) {
        Sheet sheet = getSheet(sheetName);
        List<List<String>> result = new ArrayList<>();
        for (Row row : sheet) {
            List<String> rowData = new ArrayList<>();
            for (int i = 0; i < row.getLastCellNum(); i++) {
                rowData.add(cellToString(row.getCell(i)));
            }
            result.add(rowData);
        }
        log.debug("Loaded {} total rows from sheet '{}'", result.size(), sheetName);
        return result;
    }

    /**
     * Returns all DATA rows (row 0 = header, skipped) as a List of Maps.
     * Map key = column header text, value = cell text.
     */
    public List<Map<String, String>> getSheetDataAsMaps(String sheetName) {
        Sheet sheet = getSheet(sheetName);
        List<Map<String, String>> result = new ArrayList<>();

        Row headerRow = sheet.getRow(0);
        if (headerRow == null) {
            log.warn("Sheet '{}' has no header row", sheetName);
            return result;
        }
        List<String> headers = new ArrayList<>();
        for (Cell cell : headerRow) {
            headers.add(cellToString(cell));
        }

        for (int i = 1; i <= sheet.getLastRowNum(); i++) {
            Row row = sheet.getRow(i);
            if (row == null) continue;
            Map<String, String> rowMap = new LinkedHashMap<>();
            for (int j = 0; j < headers.size(); j++) {
                rowMap.put(headers.get(j), cellToString(row.getCell(j)));
            }
            result.add(rowMap);
        }
        log.debug("Loaded {} data rows as maps from sheet '{}'", result.size(), sheetName);
        return result;
    }

    // ------------------------------------------------------------------ //
    //  Column data                                                         //
    // ------------------------------------------------------------------ //

    /**
     * Returns all values for the column identified by the given header name.
     * Header row is excluded from the result.
     */
    public List<String> getColumnData(String sheetName, String columnHeader) {
        Sheet sheet = getSheet(sheetName);
        List<String> colData = new ArrayList<>();

        Row headerRow = sheet.getRow(0);
        if (headerRow == null) return colData;

        int colIndex = -1;
        for (Cell cell : headerRow) {
            if (columnHeader.equalsIgnoreCase(cellToString(cell))) {
                colIndex = cell.getColumnIndex();
                break;
            }
        }
        if (colIndex == -1) {
            log.warn("Column '{}' not found in sheet '{}'", columnHeader, sheetName);
            return colData;
        }
        for (int i = 1; i <= sheet.getLastRowNum(); i++) {
            Row row = sheet.getRow(i);
            colData.add(row != null ? cellToString(row.getCell(colIndex)) : "");
        }
        return colData;
    }

    // ------------------------------------------------------------------ //
    //  TestNG DataProvider helper                                          //
    // ------------------------------------------------------------------ //

    /**
     * Returns data as {@code Object[][]} compatible with TestNG {@code @DataProvider}.
     * Each element is a {@code Map<String, String>} (one data row).
     *
     * <p>Usage in test class:
     * <pre>
     *   {@literal @}DataProvider(name = "loginData")
     *   public Object[][] loginData() {
     *       ExcelDataReader reader = new ExcelDataReader(ConfigReader.getTestDataPath() + "LoginTestData.xlsx");
     *       Object[][] data = reader.getDataForProvider("LoginData");
     *       reader.closeWorkbook();
     *       return data;
     *   }
     * </pre>
     */
    public Object[][] getDataForProvider(String sheetName) {
        List<Map<String, String>> dataList = getSheetDataAsMaps(sheetName);
        Object[][] data = new Object[dataList.size()][1];
        for (int i = 0; i < dataList.size(); i++) {
            data[i][0] = dataList.get(i);
        }
        return data;
    }

    // ------------------------------------------------------------------ //
    //  Private helpers                                                     //
    // ------------------------------------------------------------------ //

    private Sheet getSheet(String sheetName) {
        Sheet sheet = workbook.getSheet(sheetName);
        if (sheet == null) {
            throw new IllegalArgumentException(
                "Sheet '" + sheetName + "' not found in workbook: " + filePath);
        }
        return sheet;
    }

    /** Converts any cell type to a trimmed String using POI's DataFormatter. */
    private String cellToString(Cell cell) {
        if (cell == null) return "";
        return new DataFormatter().formatCellValue(cell).trim();
    }
}
