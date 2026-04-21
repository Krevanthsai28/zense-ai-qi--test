package com.framework.config;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Properties;

/**
 * Singleton configuration reader.
 *
 * <p>Reads from {@code config.properties} (classpath first, then file-system).
 * System properties take priority, enabling CI/CD overrides such as:
 * {@code mvn test -Dbrowser=firefox -Dbase.url=https://staging.myapp.com}
 */
public class ConfigReader {

    private static final Logger log = LogManager.getLogger(ConfigReader.class);
    private static final Properties properties = new Properties();

    private static final String CLASSPATH_CONFIG  = "config.properties";
    private static final String FILESYSTEM_CONFIG = "src/main/resources/config.properties";

    static {
        loadConfiguration();
    }

    private ConfigReader() {}

    // ------------------------------------------------------------------ //
    //  Initialisation                                                      //
    // ------------------------------------------------------------------ //

    private static void loadConfiguration() {
        // 1. Try classpath (works when running from IDE or after Maven package)
        InputStream is = ConfigReader.class.getClassLoader().getResourceAsStream(CLASSPATH_CONFIG);
        if (is != null) {
            try {
                properties.load(is);
                log.info("Config loaded from classpath: {}", CLASSPATH_CONFIG);
                return;
            } catch (IOException e) {
                log.warn("Could not load config from classpath, falling back to file system", e);
            }
        }
        // 2. Fall back to file-system path (useful running mvn from project root)
        try (FileInputStream fis = new FileInputStream(FILESYSTEM_CONFIG)) {
            properties.load(fis);
            log.info("Config loaded from file system: {}", FILESYSTEM_CONFIG);
        } catch (IOException e) {
            log.error("Failed to load config from: {}", FILESYSTEM_CONFIG);
            throw new RuntimeException("Cannot load configuration file. Ensure config.properties exists.", e);
        }
    }

    // ------------------------------------------------------------------ //
    //  Generic accessors                                                   //
    // ------------------------------------------------------------------ //

    /**
     * Returns a property value. System property overrides config file (CI/CD support).
     */
    public static String get(String key) {
        // System property wins (e.g. -Dbrowser=firefox passed to mvn)
        String sysProp = System.getProperty(key);
        if (sysProp != null && !sysProp.isBlank()) {
            return sysProp;
        }
        String value = properties.getProperty(key);
        if (value == null) {
            log.warn("Property '{}' not found in config", key);
        }
        return value;
    }

    public static String get(String key, String defaultValue) {
        String value = get(key);
        return (value != null && !value.isBlank()) ? value : defaultValue;
    }

    // ------------------------------------------------------------------ //
    //  Typed convenience methods                                           //
    // ------------------------------------------------------------------ //

    public static String  getBrowser()          { return get("browser", "chrome"); }
    public static String  getBaseUrl()          { return get("base.url", "https://www.example.com"); }
    public static boolean isHeadless()          { return Boolean.parseBoolean(get("headless", "false")); }
    public static int     getImplicitWait()     { return Integer.parseInt(get("implicit.wait", "10")); }
    public static int     getExplicitWait()     { return Integer.parseInt(get("explicit.wait", "20")); }
    public static int     getPageLoadTimeout()  { return Integer.parseInt(get("page.load.timeout", "30")); }
    public static String  getReportsPath()      { return get("reports.path", "test-output/ExtentReports/"); }
    public static String  getScreenshotsPath()  { return get("screenshots.path", "test-output/screenshots/"); }
    public static String  getTestDataPath()     { return get("testdata.path", "src/test/resources/testdata/"); }
    public static String  getUsername()         { return get("app.username", ""); }
    public static String  getPassword()         { return get("app.password", ""); }
}
