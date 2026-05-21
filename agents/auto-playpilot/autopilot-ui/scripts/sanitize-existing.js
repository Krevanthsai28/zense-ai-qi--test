#!/usr/bin/env node
/**
 * One-off sanitizer for already-generated cloned/ repos.
 * Applies the same fixes the generator now does at write time.
 */
const fs = require('fs');
const path = require('path');

function sanitizeFeatureContent(content) {
  if (!content || typeof content !== 'string') return content;
  let out = content.replace(/\r\n/g, '\n');
  out = out.replace(/(^|\n)([ \t]*@[^\n]*\n)+([ \t]*Background:)/g, '$1$3');
  out = out.split('\n').map((line) => {
    const m = line.match(/^([ \t]*(?:Given|When|Then|And|But)\s+)(.*)$/);
    if (!m) return line;
    const head = m[1];
    let body = m[2];
    body = body.replace(/(^|[^"'])\b(https?:\/\/[^\s"'<>)\]]+)/g, (full, pre, url) => {
      const trimmed = url.replace(/[).,;:!?]+$/, '');
      const tail = url.slice(trimmed.length);
      return `${pre}"${trimmed}"${tail}`;
    });
    return head + body;
  }).join('\n');
  if (!out.endsWith('\n')) out += '\n';
  return out;
}

function sanitizeStepDefinitions(code, isTs) {
  if (!code || typeof code !== 'string') return code;
  let out = code.replace(/\r\n/g, '\n');
  const hooks = ['Before', 'After', 'BeforeAll', 'AfterAll', 'setWorldConstructor'];
  const used = new Set();
  for (const h of hooks) {
    const re = new RegExp('(^|\\n)\\s*' + h + '\\s*\\(', 'g');
    if (re.test(out)) used.add(h);
  }
  if (used.size > 0) {
    const importRe = /import\s*\{([^}]*)\}\s*from\s*['"]@cucumber\/cucumber['"]\s*;?/;
    const match = out.match(importRe);
    if (match) {
      const existing = match[1].split(',').map((s) => s.trim()).filter(Boolean);
      const merged = new Set(existing);
      used.forEach((u) => merged.add(u));
      out = out.replace(importRe, `import { ${Array.from(merged).join(', ')} } from '@cucumber/cucumber';`);
    } else {
      out = `import { Given, When, Then, ${Array.from(used).join(', ')} } from '@cucumber/cucumber';\n` + out;
    }
  }
  out = out.replace(
    /(Given|When|Then|And|But)\(\s*(['"])([^'"\n]*)\2/g,
    (full, kw, q, pattern) => {
      const escaped = pattern.replace(/(^|[^\\])\//g, '$1\\/');
      return `${kw}(${q}${escaped}${q}`;
    },
  );
  if (isTs && !/^\s*\/\/\s*@ts-nocheck\b/.test(out)) {
    out = '// @ts-nocheck\n' + out;
  }
  if (!out.endsWith('\n')) out += '\n';
  return out;
}

function processRepo(repoDir) {
  let changed = 0;
  const featuresDir = path.join(repoDir, 'features');
  const stepsDir = path.join(featuresDir, 'step-definitions');
  if (!fs.existsSync(featuresDir)) return changed;

  for (const f of fs.readdirSync(featuresDir)) {
    if (!f.endsWith('.feature')) continue;
    const p = path.join(featuresDir, f);
    const orig = fs.readFileSync(p, 'utf8');
    const fixed = sanitizeFeatureContent(orig);
    if (fixed !== orig) { fs.writeFileSync(p, fixed); changed++; console.log('  feat: ' + f); }
  }
  if (fs.existsSync(stepsDir)) {
    for (const f of fs.readdirSync(stepsDir)) {
      if (!/\.(ts|js)$/.test(f)) continue;
      const p = path.join(stepsDir, f);
      const orig = fs.readFileSync(p, 'utf8');
      const fixed = sanitizeStepDefinitions(orig, f.endsWith('.ts'));
      if (fixed !== orig) { fs.writeFileSync(p, fixed); changed++; console.log('  step: ' + f); }
    }
  }
  return changed;
}

const root = process.argv[2] || path.join(__dirname, '..', 'cloned');
const targets = fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory());
for (const t of targets) {
  const dir = path.join(root, t);
  console.log(`\n== ${t} ==`);
  const n = processRepo(dir);
  console.log(`  ${n} file(s) updated`);
}
