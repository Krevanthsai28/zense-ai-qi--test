import * as fs from 'fs';
import * as path from 'path';
import { info, error, warn, debug, setLogLevel } from './logger';

/**
 * Typed environment configuration loader
 * Fails fast on missing required environment variables
 */
export class EnvConfig {
  // Application
  readonly baseUrl: string;

  // Figma
  readonly figmaToken: string;
  readonly figmaFileKey: string;
  readonly figmaNodeIds: Record<string, string>;

  // Visual Comparison
  readonly maxDiffPixels: number;
  readonly maxDiffPixelRatio: number;

  // Screenshot
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly deviceScaleFactor: number;
  readonly colorScheme: 'light' | 'dark' | 'no-preference';

  // Retry
  readonly maxRetriesLocal: number;
  readonly maxRetriesCi: number;

  // Logging
  readonly logLevel: 'debug' | 'info' | 'warn' | 'error';

  // Cache
  readonly enableFigmaCache: boolean;

  constructor() {
    // Load .env file if exists
    this.loadEnvFile();

    // Load and validate required variables
    this.baseUrl = this.getRequired('BASE_URL');
    this.figmaToken = this.getRequired('FIGMA_TOKEN');
    this.figmaFileKey = this.getRequired('FIGMA_FILE_KEY');
    
    // Parse Figma Node IDs
    this.figmaNodeIds = this.parseFigmaNodeIds();

    // Visual comparison
    this.maxDiffPixels = this.getNumber('MAX_DIFF_PIXELS', 100);
    this.maxDiffPixelRatio = this.getNumber('MAX_DIFF_PIXEL_RATIO', 0.01);

    // Screenshot
    this.viewportWidth = this.getNumber('VIEWPORT_WIDTH', 1440);
    this.viewportHeight = this.getNumber('VIEWPORT_HEIGHT', 900);
    this.deviceScaleFactor = this.getNumber('DEVICE_SCALE_FACTOR', 1);
    this.colorScheme = (process.env.COLOR_SCHEME as any) || 'light';

    // Retry
    this.maxRetriesLocal = this.getNumber('MAX_RETRIES_LOCAL', 1);
    this.maxRetriesCi = this.getNumber('MAX_RETRIES_CI', 2);

    // Logging
    this.logLevel = (process.env.LOG_LEVEL as any) || 'info';
    setLogLevel(this.logLevel);

    // Cache
    this.enableFigmaCache = this.getBoolean('ENABLE_FIGMA_CACHE', true);

    info('✓ Environment configuration loaded successfully');
  }

  private loadEnvFile(): void {
    const envPath = path.resolve('.env');
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, 'utf-8');
      envContent.split('\n').forEach((line) => {
        const match = line.match(/^\s*([^=\s]+)\s*=\s*(.*)$/);
        if (match && !match[1].startsWith('#')) {
          const key = match[1];
          const value = match[2].trim().replace(/^["']|["']$/g, '');
          if (!process.env[key]) {
            process.env[key] = value;
          }
        }
      });
      debug(`Loaded .env file from ${envPath}`);
    }
  }

  private getRequired(key: string): string {
    const value = process.env[key];
    if (!value) {
      error(`Missing required environment variable: ${key}`);
      throw new Error(`Missing required environment variable: ${key}`);
    }
    return value;
  }

  private getOptional(key: string, defaultValue?: string): string {
    return process.env[key] || defaultValue || '';
  }

  private getNumber(key: string, defaultValue: number): number {
    const value = process.env[key];
    if (!value) {
      return defaultValue;
    }
    const num = Number(value);
    if (isNaN(num)) {
      warn(`Invalid number for ${key}: ${value}, using default: ${defaultValue}`);
      return defaultValue;
    }
    return num;
  }

  private getBoolean(key: string, defaultValue: boolean): boolean {
    const value = process.env[key];
    if (!value) {
      return defaultValue;
    }
    return value.toLowerCase() === 'true' || value === '1';
  }

  private parseFigmaNodeIds(): Record<string, string> {
    const nodeIds: Record<string, string> = {};
    
    // Parse all FIGMA_NODE_ID_* environment variables
    Object.keys(process.env).forEach((key) => {
      if (key.startsWith('FIGMA_NODE_ID_')) {
        const pageName = key.replace('FIGMA_NODE_ID_', '').toLowerCase();
        const nodeId = process.env[key];
        if (nodeId) {
          // Normalize NODE_ID: replace "-" and "%3A" with ":"
          nodeIds[pageName] = nodeId.replace(/(-|%3A)/g, ':');
        }
      }
    });

    if (Object.keys(nodeIds).length === 0) {
      warn('No Figma Node IDs configured. Visual validation against Figma will not work.');
    }

    return nodeIds;
  }

  getNodeIdForPage(pageName: string): string | undefined {
    return this.figmaNodeIds[pageName.toLowerCase()];
  }
}

// Singleton instance
let envConfigInstance: EnvConfig | null = null;

export function initEnvConfig(): EnvConfig {
  if (!envConfigInstance) {
    envConfigInstance = new EnvConfig();
  }
  return envConfigInstance;
}

export function getEnvConfig(): EnvConfig {
  if (!envConfigInstance) {
    envConfigInstance = initEnvConfig();
  }
  return envConfigInstance;
}
