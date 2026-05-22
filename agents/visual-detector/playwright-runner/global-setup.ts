/**
 * Global setup file
 * Runs once before all tests
 */

import { chromium, FullConfig } from '@playwright/test';
import { initEnvConfig } from './src/config/envConfig';
import { initFigmaService } from './src/services/figmaService';
import { info } from './src/config/logger';
import * as fs from 'fs';
import * as path from 'path';

async function globalSetup(config: FullConfig) {
  info('🚀 Global Setup Starting...');

  // Initialize environment configuration
  initEnvConfig();
  info('✓ Environment configuration initialized');

  // Initialize Figma service
  initFigmaService();
  info('✓ Figma service initialized');

  // Create necessary directories
  const dirs = [
    './baseline',
    './reports',
    './reports/test-results',
    './test-results',
  ];

  dirs.forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      info(`✓ Created directory: ${dir}`);
    }
  });

  // Optional: Warm up Figma API connection
  try {
    const figmaService = initFigmaService();
    // Uncomment to pre-fetch baselines:
    // await figmaService.getFileMetadata();
    // info('✓ Figma API connection verified');
  } catch (error) {
    info('⚠ Figma service initialization skipped (may not be configured)');
  }

  info('✅ Global Setup Complete\n');
}

export default globalSetup;
