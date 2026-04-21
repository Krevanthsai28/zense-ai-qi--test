package com.automation.utils;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * JsonUtil — reads JSON files and returns data as {@code Map<String, String>}
 * or {@code List<Map<String, String>>} for use in data-driven tests.
 *
 * Supported JSON shapes:
 * <ul>
 *   <li><b>Flat object</b>: {@code {"user":"a","pass":"b"}} → {@link #getAsMap(String)}</li>
 *   <li><b>Array of objects</b>: {@code [{"user":"a"},{"user":"b"}]} → {@link #getAsListOfMaps(String)}</li>
 *   <li><b>Nested object</b>: read a named block → {@link #getNestedMap(String, String)}</li>
 *   <li><b>Raw graph</b>: full tree preserving native types → {@link #getAsRawMap(String)}</li>
 * </ul>
 *
 * Usage:
 * <pre>
 *   // Flat object
 *   Map&lt;String, String&gt; data = JsonUtil.getAsMap("test-data/test-data.json");
 *   String user = data.get("username");
 *
 *   // Array of objects
 *   List&lt;Map&lt;String, String&gt;&gt; rows = JsonUtil.getAsListOfMaps("test-data/users.json");
 *   String first = rows.get(0).get("username");
 *
 *   // Nested block — reads the "testUser" object inside the JSON
 *   Map&lt;String, String&gt; testUser = JsonUtil.getNestedMap("test-data/credentials.json", "testUser");
 *   String password = testUser.get("password");
 * </pre>
 *
 * File paths may be:
 * <ul>
 *   <li>Absolute path: {@code /Users/me/project/test-data/data.json}</li>
 *   <li>Relative path: {@code test-data/test-data.json}</li>
 *   <li>Classpath resource: {@code classpath:testdata/data.json}</li>
 * </ul>
 *
 * Security: credential values are NEVER logged — only keys and file paths appear in logs.
 */
public class JsonUtil {

    private static final Logger logger = LogManager.getLogger(JsonUtil.class);

    /** Singleton ObjectMapper — thread-safe and reusable */
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** Prefix indicating a classpath resource lookup */
    private static final String CLASSPATH_PREFIX = "classpath:";

    // Private constructor — utility class
    private JsonUtil() {}

    // ─── Public API ─────────────────────────────────────────────────────────

    /**
     * Reads a flat JSON object and returns all top-level key-value pairs as
     * {@code Map<String, String>}. Numbers and booleans are converted via
     * {@code asText()}. Nested objects/arrays are serialised as JSON strings
     * so the returned Map always has {@code String} values.
     *
     * @param filePath path to the JSON file
     * @return map of top-level keys → String values, insertion-ordered
     */
    public static Map<String, String> getAsMap(String filePath) {
        logger.info("JsonUtil: reading flat object from '{}'", filePath);
        JsonNode root = readTree(filePath);

        Map<String, String> result = new LinkedHashMap<>();
        root.fields().forEachRemaining(entry -> {
            JsonNode value = entry.getValue();
            if (value.isTextual() || value.isNumber() || value.isBoolean()) {
                result.put(entry.getKey(), value.asText());
            } else {
                // Nested object or array — serialise as compact JSON string
                result.put(entry.getKey(), value.toString());
            }
        });

        logger.debug("JsonUtil: {} keys loaded from '{}': {}", result.size(), filePath, result.keySet());
        return result;
    }

    /**
     * Reads a JSON array where each element is an object, and returns a
     * {@code List<Map<String, String>>}. Each list element is one JSON object;
     * each map entry is a top-level field converted to String.
     *
     * @param filePath path to the JSON file
     * @return list of row-maps; empty list if the array is empty
     * @throws RuntimeException if the root element is not a JSON array
     */
    public static List<Map<String, String>> getAsListOfMaps(String filePath) {
        logger.info("JsonUtil: reading JSON array from '{}'", filePath);
        JsonNode root = readTree(filePath);

        if (!root.isArray()) {
            logger.error("JsonUtil: expected JSON array in '{}' but found: {}", filePath, root.getNodeType());
            throw new RuntimeException(
                    "JsonUtil: file '" + filePath + "' does not contain a JSON array at root level");
        }

        List<Map<String, String>> result = new ArrayList<>();
        for (JsonNode element : root) {
            Map<String, String> rowMap = new LinkedHashMap<>();
            element.fields().forEachRemaining(entry -> {
                JsonNode value = entry.getValue();
                if (value.isTextual() || value.isNumber() || value.isBoolean()) {
                    rowMap.put(entry.getKey(), value.asText());
                } else {
                    rowMap.put(entry.getKey(), value.toString());
                }
            });
            result.add(rowMap);
        }

        logger.info("JsonUtil: {} objects read from array in '{}'", result.size(), filePath);
        return result;
    }

    /**
     * Reads a named nested object from a JSON file and returns it as
     * {@code Map<String, String>}. Use this to read a specific user-profile
     * block from a credentials file.
     *
     * Example — reading {@code "testUser"} from:
     * <pre>
     * { "testUser": { "username": "autotest2", "password": "autotest" } }
     * </pre>
     *
     * @param filePath  path to the JSON file
     * @param objectKey top-level key whose value is a JSON object
     * @return map of the nested object's fields as Strings, insertion-ordered
     * @throws RuntimeException if the key is missing or its value is not a JSON object
     */
    public static Map<String, String> getNestedMap(String filePath, String objectKey) {
        logger.info("JsonUtil: reading nested map for key '{}' from '{}'", objectKey, filePath);
        JsonNode node = getNode(filePath, objectKey);

        if (node.isMissingNode() || !node.isObject()) {
            logger.error("JsonUtil: key '{}' in '{}' is missing or not an object", objectKey, filePath);
            throw new RuntimeException(
                    "JsonUtil: key '" + objectKey + "' not found or not a JSON object in: " + filePath);
        }

        Map<String, String> result = new LinkedHashMap<>();
        node.fields().forEachRemaining(entry ->
                result.put(entry.getKey(), entry.getValue().asText()));

        logger.debug("JsonUtil: nested map keys for '{}': {}", objectKey, result.keySet());
        return result;
    }

    /**
     * Returns the {@link JsonNode} at a given dot-notation path within the JSON file.
     * Example: path {@code "users.admin"} walks into {@code root → users → admin}.
     *
     * @param filePath path to the JSON file
     * @param nodePath dot-separated key path (e.g., {@code "testUser"} or {@code "db.host"})
     * @return the JsonNode at the path; {@code MissingNode} if not found (never null)
     */
    public static JsonNode getNode(String filePath, String nodePath) {
        logger.debug("JsonUtil: getNode '{}' from '{}'", nodePath, filePath);
        JsonNode node = readTree(filePath);
        for (String key : nodePath.split("\\.")) {
            node = node.path(key);
        }
        if (node.isMissingNode()) {
            logger.warn("JsonUtil: path '{}' not found in '{}'", nodePath, filePath);
        }
        return node;
    }

    /**
     * Reads the entire JSON file and deserialises it as a raw
     * {@code Map<String, Object>} preserving native Java types
     * (String, Integer, Double, Boolean, Map, List).
     * Use this when you need the full object graph rather than flat String values.
     *
     * @param filePath path to the JSON file
     * @return map with values as their natural Java types
     */
    public static Map<String, Object> getAsRawMap(String filePath) {
        logger.info("JsonUtil: reading raw Map from '{}'", filePath);
        try {
            File file = resolveFile(filePath);
            if (file != null) {
                return MAPPER.readValue(file, new TypeReference<Map<String, Object>>() {});
            }
            try (InputStream is = resolveClasspath(filePath)) {
                return MAPPER.readValue(is, new TypeReference<Map<String, Object>>() {});
            }
        } catch (IOException e) {
            logger.error("JsonUtil: failed to read raw map from '{}' — {}", filePath, e.getMessage(), e);
            throw new RuntimeException("JsonUtil: failed to read file as raw Map: " + filePath, e);
        }
    }

    // ─── Internal helpers ────────────────────────────────────────────────────

    /**
     * Reads and parses the JSON file into a {@link JsonNode}.
     * Resolves filesystem paths first; falls back to classpath lookup.
     */
    private static JsonNode readTree(String filePath) {
        try {
            File file = resolveFile(filePath);
            if (file != null) {
                return MAPPER.readTree(file);
            }
            try (InputStream is = resolveClasspath(filePath)) {
                return MAPPER.readTree(is);
            }
        } catch (IOException e) {
            logger.error("JsonUtil: failed to parse JSON from '{}' — {}", filePath, e.getMessage(), e);
            throw new RuntimeException("JsonUtil: failed to read JSON file: " + filePath, e);
        }
    }

    /**
     * Returns a {@link File} if the path exists on the filesystem; {@code null} otherwise.
     * Classpath-prefixed paths always return {@code null} to force classpath resolution.
     */
    private static File resolveFile(String filePath) {
        if (filePath.startsWith(CLASSPATH_PREFIX)) return null;
        File file = new File(filePath);
        if (file.exists()) return file;
        logger.debug("JsonUtil: '{}' not found on filesystem; trying classpath", filePath);
        return null;
    }

    /**
     * Loads a classpath resource as an {@link InputStream}.
     * Strips the {@code classpath:} prefix if present.
     *
     * @throws RuntimeException if the resource cannot be found on the classpath
     */
    private static InputStream resolveClasspath(String filePath) {
        String resource = filePath.startsWith(CLASSPATH_PREFIX)
                ? filePath.substring(CLASSPATH_PREFIX.length())
                : filePath;
        InputStream is = JsonUtil.class.getClassLoader().getResourceAsStream(resource);
        if (is == null) {
            logger.error("JsonUtil: classpath resource not found: '{}'", resource);
            throw new RuntimeException("JsonUtil: classpath resource not found: " + resource);
        }
        return is;
    }
}
