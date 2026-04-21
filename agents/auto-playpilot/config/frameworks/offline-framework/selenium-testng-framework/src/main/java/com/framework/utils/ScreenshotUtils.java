package com.framework.utils;

import com.framework.config.ConfigReader;
import org.apache.commons.io.FileUtils;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import org.openqa.selenium.WebDriver;

import java.io.File;
import java.io.IOException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * Utility class for capturing browser screenshots.
 *
 * <p>Two modes:
 * <ul>
 *   <li>{@link #captureScreenshot(WebDriver, String)} — saves PNG file to disk</li>
 *   <li>{@link #captureBase64(WebDriver)} — returns Base64 string for embedding in reports</li>
 * </ul>
 */
public class ScreenshotUtils {

    private static final Logger log = LogManager.getLogger(ScreenshotUtils.class);
    private static final DateTimeFormatter TIMESTAMP_FMT = DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss_SSS");

    private ScreenshotUtils() {}

    // ------------------------------------------------------------------ //
    //  Public API                                                          //
    // ------------------------------------------------------------------ //

    /**
     * Captures a screenshot and saves it to the configured screenshots directory.
     *
     * @param driver   active WebDriver instance
     * @param testName used to build the file name
     * @return absolute path of the saved file, or {@code null} on failure
     */
    public static String captureScreenshot(WebDriver driver, String testName) {
        String timestamp = LocalDateTime.now().format(TIMESTAMP_FMT);
        String fileName  = sanitize(testName) + "_" + timestamp + ".png";
        String dirPath   = ConfigReader.getScreenshotsPath();
        File   destFile  = new File(dirPath, fileName);

        try {
            File srcFile = ((TakesScreenshot) driver).getScreenshotAs(OutputType.FILE);
            FileUtils.forceMkdirParent(destFile);
            FileUtils.copyFile(srcFile, destFile);
            log.info("Screenshot saved: {}", destFile.getAbsolutePath());
            return destFile.getAbsolutePath();
        } catch (IOException e) {
            log.error("Failed to save screenshot for '{}': {}", testName, e.getMessage());
            return null;
        }
    }

    /**
     * Returns a Base64-encoded PNG of the current page (no file I/O).
     * Suitable for embedding directly into Extent Reports.
     *
     * @param driver active WebDriver instance
     * @return Base64 string, or {@code null} on failure
     */
    public static String captureBase64(WebDriver driver) {
        try {
            return ((TakesScreenshot) driver).getScreenshotAs(OutputType.BASE64);
        } catch (Exception e) {
            log.error("Failed to capture base64 screenshot: {}", e.getMessage());
            return null;
        }
    }

    // ------------------------------------------------------------------ //
    //  Private helpers                                                     //
    // ------------------------------------------------------------------ //

    private static String sanitize(String name) {
        return (name == null ? "screenshot" : name).replaceAll("[^a-zA-Z0-9_\\-]", "_");
    }
}
