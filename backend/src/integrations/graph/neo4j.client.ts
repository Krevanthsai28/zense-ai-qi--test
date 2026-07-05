import neo4j, { type Driver } from "neo4j-driver";
import { logger } from "../../core/logger/index.js";

let cachedDriver: Driver | null | undefined;
let loggedDisabled = false;

function readConfig() {
  const parsedTimeout = Number.parseInt(process.env["NEO4J_CONNECTION_TIMEOUT_MS"]?.trim() ?? "", 10);
  const connectionTimeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 5000;
  const parsedAcquisitionTimeout = Number.parseInt(process.env["NEO4J_CONNECTION_ACQUISITION_TIMEOUT_MS"]?.trim() ?? "", 10);
  const connectionAcquisitionTimeoutMs =
    Number.isFinite(parsedAcquisitionTimeout) && parsedAcquisitionTimeout > 0 ? parsedAcquisitionTimeout : 5000;
  const parsedRetryTimeout = Number.parseInt(process.env["NEO4J_MAX_TRANSACTION_RETRY_TIME_MS"]?.trim() ?? "", 10);
  const maxTransactionRetryTimeMs = Number.isFinite(parsedRetryTimeout) && parsedRetryTimeout >= 0 ? parsedRetryTimeout : 1000;

  return {
    uri: process.env["NEO4J_URI"]?.trim(),
    username: process.env["NEO4J_USERNAME"]?.trim(),
    password: process.env["NEO4J_PASSWORD"]?.trim(),
    database: process.env["NEO4J_DATABASE"]?.trim() || undefined,
    connectionTimeoutMs,
    connectionAcquisitionTimeoutMs,
    maxTransactionRetryTimeMs,
  };
}

export function getNeo4jDatabase(): string | undefined {
  return readConfig().database;
}

export function isNeo4jConfigured(): boolean {
  const { uri, username, password } = readConfig();
  return Boolean(uri && username && password);
}

export function getNeo4jDriver(): Driver | null {
  if (cachedDriver !== undefined) return cachedDriver;

  const { uri, username, password, connectionTimeoutMs, connectionAcquisitionTimeoutMs, maxTransactionRetryTimeMs } =
    readConfig();
  if (!uri || !username || !password) {
    if (!loggedDisabled) {
      logger.warn("[neo4j] Graph persistence disabled. Set NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD to enable it.");
      loggedDisabled = true;
    }
    cachedDriver = null;
    return cachedDriver;
  }

  cachedDriver = neo4j.driver(uri, neo4j.auth.basic(username, password), {
    disableLosslessIntegers: true,
    connectionTimeout: connectionTimeoutMs,
    connectionAcquisitionTimeout: connectionAcquisitionTimeoutMs,
    maxTransactionRetryTime: maxTransactionRetryTimeMs,
  });
  return cachedDriver;
}
