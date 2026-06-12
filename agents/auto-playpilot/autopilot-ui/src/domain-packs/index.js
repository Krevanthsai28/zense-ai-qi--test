/**
 * Domain Packs for Auto-PlayPilot
 *
 * Returns a curated context block to append to the LLM prompt when a known
 * vendor connector is locked by the template (e.g. Guidewire).
 *
 * RAG retrieval from the KB gives the model prose; domain packs give it the
 * deterministic conventions (selector strategy, screen ids, wait patterns)
 * that prose alone rarely yields with enough precision for first-run-green
 * test code.
 */

const fs = require('fs');
const path = require('path');

let cache = null;

function loadPacks() {
  if (cache) return cache;
  cache = {};
  const dir = __dirname;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('-selectors.json')) continue;
    const vendor = file.replace('-selectors.json', '').toLowerCase();
    try {
      cache[vendor] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      console.warn(`[domain-packs] Failed to load ${file}:`, err.message);
    }
  }
  return cache;
}

/**
 * @param {string|null|undefined} connectorName - e.g. "Guidewire" (case-insensitive)
 * @returns {string} formatted context block, or empty string if no pack matches
 */
function getDomainContext(connectorName) {
  if (!connectorName) return '';
  const key = String(connectorName).trim().toLowerCase();
  const packs = loadPacks();
  const pack = packs[key];
  if (!pack) return '';

  const lines = [];
  lines.push(`\n--- Domain Pack: ${pack.vendor} (${pack.platform || ''}) ---`);
  if (Array.isArray(pack.notes)) {
    lines.push('\nConventions:');
    pack.notes.forEach(n => lines.push(`- ${n}`));
  }
  if (pack.locatorStrategy) {
    lines.push('\nLocator strategy (preferred → least preferred):');
    (pack.locatorStrategy.preferredOrder || []).forEach((p, i) => lines.push(`${i + 1}. ${p}`));
    if (pack.locatorStrategy.avoid?.length) {
      lines.push('\nAvoid:');
      pack.locatorStrategy.avoid.forEach(a => lines.push(`- ${a}`));
    }
  }

  const sectionMap = [
    ['commonChrome',  'Common chrome (login, nav, message bar)'],
    ['claimCenter',   'ClaimCenter selectors'],
    ['policyCenter',  'PolicyCenter selectors'],
    ['billingCenter', 'BillingCenter selectors'],
    ['contactManager','ContactManager selectors'],
    ['wizardPatterns','Wizard patterns'],
  ];
  for (const [key, label] of sectionMap) {
    if (!pack[key]) continue;
    lines.push(`\n${label}:`);
    lines.push(formatBlock(pack[key], 0));
  }

  if (Array.isArray(pack.waitStrategies)) {
    lines.push('\nWait strategies (use these instead of arbitrary timeouts):');
    pack.waitStrategies.forEach(w => lines.push(`- ${w}`));
  }
  if (pack.auth) {
    lines.push('\nAuth:');
    Object.entries(pack.auth).forEach(([k, v]) => lines.push(`- ${k}: ${v}`));
  }

  lines.push(`--- End Domain Pack: ${pack.vendor} ---\n`);
  return lines.join('\n');
}

function formatBlock(obj, depth) {
  const out = [];
  const indent = '  '.repeat(depth);
  for (const [key, val] of Object.entries(obj)) {
    if (val && typeof val === 'object' && !val.playwright && !val.pcfId) {
      out.push(`${indent}${key}:`);
      out.push(formatBlock(val, depth + 1));
    } else if (val && typeof val === 'object') {
      const parts = [];
      if (val.label)     parts.push(`label="${val.label}"`);
      if (val.pcfId)     parts.push(`pcfId="${val.pcfId}"`);
      if (val.playwright)parts.push(`use: ${val.playwright}`);
      out.push(`${indent}- ${key}: ${parts.join(' | ')}`);
    } else {
      out.push(`${indent}- ${key}: ${val}`);
    }
  }
  return out.join('\n');
}

module.exports = { getDomainContext };
