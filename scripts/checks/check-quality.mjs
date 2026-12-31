import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const errors = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else {
      files.push(full);
    }
  }
  return files;
}

function rel(file) {
  return path.relative(ROOT, file).replace(/\\/g, '/');
}

function report(file, line, rule, snippet) {
  errors.push(`${rel(file)}:${line} [${rule}] ${snippet.trim()}`);
}

const ANTI_SLOP_RULES = [
  { name: 'heavy-shadow', regex: /\bshadow-(?:md|lg|xl|2xl)\b/ },
  { name: 'gradient-bg', regex: /\bbg-gradient-/ },
  { name: 'svg-linear-gradient', regex: /<linearGradient\b/ },
  { name: 'backdrop-blur', regex: /\bbackdrop-blur\b/ },
];

const FORBIDDEN_UI_TERMS = [
  { name: 'forbidden-term', regex: /\bamortiz(?:e|ation)\b/i },
  { name: 'forbidden-term', regex: /\bamortisasi\b/i },
  { name: 'forbidden-term', regex: /\bTotal net worth\b/i },
  { name: 'forbidden-term', regex: /\bLiquidity journey\b/i },
  { name: 'forbidden-term', regex: /\bBest month\b/i },
  { name: 'forbidden-term', regex: /\bTotal amortized\b/i },
  { name: 'forbidden-term', regex: /\bArchived accounts\b/i },
  { name: 'forbidden-term', regex: /\bOption B Bridge\b/i },
];

const NETWORK_RULES = [
  { name: 'network-fetch', regex: /\bfetch\s*\(/ },
  { name: 'network-xhr', regex: /\bXMLHttpRequest\b/ },
  { name: 'network-beacon', regex: /\bsendBeacon\b/ },
  { name: 'url-literal', regex: /https?:\/\/[^\s'"`]+/ },
];

const DATE_RULES = [
  { name: 'tz-new-date', regex: /new\s+Date\s*\(\s*['"]\d{4}-\d{2}-\d{2}['"]\s*\)/ },
  { name: 'tz-to-iso-slice', regex: /\.toISOString\s*\(\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)/ },
];

const STORAGE_CLEAR_RULE = /\b(?:localStorage|sessionStorage)\.clear\s*\(/;
const BRIGHT_BG_REGEX = /\bbg-(?:cta-marigold|tier-full|tier-semi|tier-non)(?!-line|-hover)\b/;
const WHITE_TEXT_REGEX = /\btext-white\b/;

const srcFiles = (await walk(path.join(ROOT, 'src'))).filter(
  (file) => /\.(?:ts|tsx|css)$/.test(file) && !file.endsWith('.test.ts'),
);

for (const file of srcFiles) {
  const r = rel(file);
  const content = await readFile(file, 'utf8');
  const lines = content.split(/\r?\n/);
  const isUiFile =
    r.startsWith('src/components/') ||
    r.startsWith('src/pages/') ||
    r.startsWith('src/i18n/');

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    for (const rule of ANTI_SLOP_RULES) {
      if (rule.regex.test(line)) {
        report(file, lineNo, rule.name, line);
      }
    }

    if (isUiFile) {
      for (const rule of FORBIDDEN_UI_TERMS) {
        if (rule.regex.test(line)) {
          report(file, lineNo, rule.name, line);
        }
      }
    }

    if (BRIGHT_BG_REGEX.test(line) && WHITE_TEXT_REGEX.test(line)) {
      report(file, lineNo, 'white-text-on-bright-fill', line);
    }

    if (STORAGE_CLEAR_RULE.test(line)) {
      report(file, lineNo, 'origin-wide-storage-clear', line);
    }

    for (const rule of DATE_RULES) {
      if (rule.regex.test(line)) {
        report(file, lineNo, rule.name, line);
      }
    }

    for (const rule of NETWORK_RULES) {
      const match = line.match(rule.regex);
      if (!match) continue;
      if (
        rule.name === 'url-literal' &&
        (r === 'src/lib/recovery.ts' && match[0] === 'http://localhost')
      ) {
        continue;
      }
      if (
        rule.name === 'url-literal' &&
        r === 'src/components/Logo.tsx' &&
        match[0] === 'http://www.w3.org/2000/svg'
      ) {
        continue;
      }
      report(file, lineNo, rule.name, line);
    }
  });
}

// Check public/*.js for origin-wide storage clears
const publicFiles = (await walk(path.join(ROOT, 'public'))).filter((f) =>
  f.endsWith('.js'),
);
for (const file of publicFiles) {
  const content = await readFile(file, 'utf8');
  content.split(/\r?\n/).forEach((line, idx) => {
    if (STORAGE_CLEAR_RULE.test(line)) {
      report(file, idx + 1, 'origin-wide-storage-clear', line);
    }
  });
}

// Verify CSP in index.html
const indexHtml = await readFile(path.join(ROOT, 'index.html'), 'utf8');
if (!indexHtml.includes("connect-src 'none'")) {
  errors.push("index.html [csp] Missing connect-src 'none'");
}
if (!indexHtml.includes("script-src 'self'")) {
  errors.push("index.html [csp] Missing script-src 'self'");
}

// Verify package.json invariants
const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
if (pkg.private !== true) {
  errors.push('package.json [license] Must keep "private": true');
}
if (pkg.license !== 'UNLICENSED') {
  errors.push('package.json [license] Must keep "license": "UNLICENSED"');
}

// One artifact works at a project prefix or custom-domain root; no new PWA.
const viteConfig = await readFile(path.join(ROOT, 'vite.config.ts'), 'utf8');
if (!viteConfig.includes("base: './'")) errors.push('vite.config.ts [portable-base] Expected relative base');
if (/vite-plugin-pwa|VitePWA|registerSW/.test(viteConfig) || pkg.devDependencies?.['vite-plugin-pwa']) {
  errors.push('PWA generation must remain removed; keep only the retirement endpoints');
}
if (/rel="(?:manifest|apple-touch-icon)"/.test(indexHtml)) errors.push('index.html must not advertise PWA installation');
for (const name of ['sw.js', 'retire-pwa.js']) {
  const retirement = await readFile(path.join(ROOT, 'public', name), 'utf8');
  if (/indexedDB|localStorage|sessionStorage|clients\.claim|clients\.matchAll|\.navigate\(|location\.reload|serviceWorker\.register/.test(retirement)) {
    errors.push(`${name} [retirement] Must not touch data, install a worker, claim clients or reload`);
  }
}

const worker = await readFile(path.join(ROOT, 'public', 'sw.js'), 'utf8');
const pageRetirement = await readFile(path.join(ROOT, 'public', 'retire-pwa.js'), 'utf8');
if (/self\.skipWaiting\s*\(/.test(worker) || /\.unregister\s*\(|caches\.delete\s*\(/.test(pageRetirement)) {
  errors.push('PWA retirement must wait naturally; page scripts must not evict active old clients');
}

// Verify docs/PROGRESS.md line cap
const progressLines = (await readFile(path.join(ROOT, 'docs', 'PROGRESS.md'), 'utf8')).split(
  /\r?\n/,
);
if (progressLines.length > 80) {
  errors.push(
    `docs/PROGRESS.md [line-cap] Has ${progressLines.length} lines (max 80)`,
  );
}

if (errors.length > 0) {
  console.error(`Quality check failed (${errors.length} issue${errors.length === 1 ? '' : 's'}):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Quality check passed (${srcFiles.length} src files + ${publicFiles.length} public scripts, CSP, package invariants, portable base and PWA retirement, PROGRESS line cap).`,
);
