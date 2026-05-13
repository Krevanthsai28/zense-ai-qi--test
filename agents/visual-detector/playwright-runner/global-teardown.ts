/**
 * Global teardown file
 * Runs once after all tests
 */

import { FullConfig } from '@playwright/test';
import { info } from './src/config/logger';
import * as fs from 'fs';
import * as path from 'path';

function buildMkTimestamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  return `MK_${year}_${month}_${day}_${hours}${minutes}${seconds}`;
}

function archiveHtmlReports(): void {
  const reportSource = path.resolve('./playwright-report');
  const customReportSource = path.resolve('./reports/custom-visual-report.html');

  if (!fs.existsSync(reportSource) && !fs.existsSync(customReportSource)) {
    info('ℹ No HTML report artifacts found to archive');
    return;
  }

  const archiveRoot = path.resolve('./MK_Report');
  const archiveDir = path.join(archiveRoot, buildMkTimestamp(new Date()));
  fs.mkdirSync(archiveDir, { recursive: true });

  if (fs.existsSync(reportSource)) {
    fs.cpSync(reportSource, archiveDir, { recursive: true });
    info(`✓ Archived Playwright HTML report to: ${archiveDir}`);
  }

  if (fs.existsSync(customReportSource)) {
    const customReportTarget = path.join(archiveDir, 'custom-visual-report.html');
    fs.copyFileSync(customReportSource, customReportTarget);
    info(`✓ Archived custom visual report to: ${customReportTarget}`);
  }
}

async function globalTeardown(config: FullConfig) {
  info('🛑 Global Teardown Starting...');

  // Generate summary report
  try {
    const testResultsFile = path.join('./test-results/test-results.json');
    if (fs.existsSync(testResultsFile)) {
      const results = JSON.parse(fs.readFileSync(testResultsFile, 'utf-8'));
      
      const totalTests = results.stats?.expected || 0;
      const passedTests = results.stats?.expected || 0;
      
      info(`📊 Test Summary:`);
      info(`   Total Tests: ${totalTests}`);
      info(`   Passed: ${passedTests}`);
      info(`   Duration: ${(results.stats?.duration || 0) / 1000}s`);
    }
  } catch (error) {
    info('⚠ Could not generate test summary');
  }

  try {
    archiveHtmlReports();
  } catch (error) {
    info(`⚠ Could not archive HTML report artifacts: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Optional: Upload results to external service
  // await uploadResults();

  info('✅ Global Teardown Complete\n');
}

export default globalTeardown;
