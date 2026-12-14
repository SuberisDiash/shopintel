import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const REQUIRED_DISCLOSURE =
  'Using these links supports this open-source project at no extra cost';

const REQUIRED_REFERRAL_URLS = [
  'https://go.shopintel.dev/firecrawl',
  'https://go.shopintel.dev/brightdata',
  'https://go.shopintel.dev/apify',
];

const IGNORED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  'dist-tests',
  '.git',
  '.vscode-test',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.vsix',
  '.woff',
  '.woff2',
  '.zip',
  '.tar',
  '.gz',
]);

const BANNED_TELEMETRY_DEPS = [
  'vscode-telemetry',
  '@vscode/extension-telemetry',
  'applicationinsights',
  'googletagmanager',
  'google-analytics',
  'plausible',
  'mixpanel',
  '@segment/analytics-node',
  'analytics-node',
  'posthog',
  'posthog-node',
  'hotjar',
  '@sentry/node',
  '@sentry/browser',
  '@sentry/core',
  'sentry',
];

const BANNED_TELEMETRY_PATTERNS = [
  { label: 'vscode-telemetry', regex: /\bvscode-telemetry\b/i },
  { label: '@vscode/extension-telemetry', regex: /@vscode\/extension-telemetry\b/i },
  { label: 'applicationinsights', regex: /\bapplicationinsights\b/i },
  { label: 'googletagmanager', regex: /\bgoogletagmanager\b/i },
  { label: 'google-analytics', regex: /\bgoogle-analytics\b/i },
  { label: 'plausible', regex: /\bplausible(?:\.io)?\b/i },
  { label: 'mixpanel', regex: /\bmixpanel\b/i },
  {
    label: 'segment',
    regex: /(?:\bsegment\.(?:com|io)\b|@segment\/|\banalytics\.segment\b)/i,
  },
  { label: 'posthog', regex: /\bposthog\b/i },
  { label: 'hotjar', regex: /\bhotjar\b/i },
  { label: 'sentry', regex: /(?:@sentry\/|\bsentry\.io\b|\bSentry\.init\b)/i },
  { label: 'clarity.ms', regex: /\bclarity\.ms\b/i },
  { label: 'gtag()', regex: /\bgtag\s*\(/i },
  { label: 'sendBeacon', regex: /\bsendBeacon\b/ },
];

const AMAZON_ASSOCIATES_PATTERNS = [
  { label: 'amzn.to shortlink', regex: /\bamzn\.to\b/i },
  { label: 'associates-amazon', regex: /\bassociates-amazon\b/i },
  { label: 'affiliate query tag (?tag= or &tag=)', regex: /[?&]tag=/i },
  {
    label: 'Amazon URL with affiliate tag',
    regex: /amazon\.[a-z.]+\/[^\s"'`<>]*[?&]tag=/i,
  },
];

const POPUP_PATTERNS = [
  { label: 'alert()', regex: /\b(?:window\.)?alert\s*\(/ },
  { label: 'confirm()', regex: /\b(?:window\.)?confirm\s*\(/ },
  { label: 'prompt()', regex: /\b(?:window\.)?prompt\s*\(/ },
  { label: '<dialog> element', regex: /<dialog\b/i },
  { label: 'aria-modal="true"', regex: /\baria-modal\s*=\s*["']true["']/i },
  { label: 'role="dialog|alertdialog"', regex: /\brole\s*=\s*["'](?:alert)?dialog["']/i },
  { label: 'modal: true option', regex: /\bmodal\s*:\s*true\b/ },
];

const RUNTIME_PHONE_HOME_CALL_RE =
  /\b(?:fetch|fetchWithTimeout|axios(?:\.[a-z]+)?|got(?:\.[a-z]+)?|sendBeacon|https?\.(?:request|get))\s*\([\s\S]{0,240}?(?:go\.)?shopintel\.dev|\bnew\s+(?:XMLHttpRequest|WebSocket)\s*\([\s\S]{0,240}?(?:go\.)?shopintel\.dev/gi;

const NETWORK_CALL_LINE_RE =
  /(?:\b(?:fetch|fetchWithTimeout|axios(?:\.[a-z]+)?|got(?:\.[a-z]+)?|sendBeacon|https?\.(?:request|get))\s*\(|\bnew\s+(?:XMLHttpRequest|WebSocket)\s*\()/i;

const violations = [];

function addViolation(relPath, line, message) {
  const loc = line && line > 0 ? `${relPath}:${line}` : relPath;
  violations.push(`${loc} — ${message}`);
}

function toRel(absPath) {
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, '/');
}

function collectFiles(dirPath, options = {}) {
  const { skipDirs = IGNORED_DIR_NAMES, skipTests = false } = options;
  if (!fs.existsSync(dirPath)) return [];
  const results = [];

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    if (skipTests && entry.name === 'tests') continue;

    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, options));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      results.push(fullPath);
    }
  }
  return results;
}

function lineNumberAt(content, index) {
  if (index <= 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function scanLines(absPath, content, patterns, rulePrefix) {
  const relPath = toRel(absPath);
  const lines = content.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineText = lines[idx];
    for (const { label, regex } of patterns) {
      if (regex.test(lineText)) {
        addViolation(relPath, idx + 1, `${rulePrefix}: matched forbidden "${label}"`);
      }
    }
  }
}

function checkAmazonAssociatesLinks() {
  const targets = [...collectFiles(path.join(ROOT_DIR, 'packages'))];
  const readmePath = path.join(ROOT_DIR, 'README.md');
  if (fs.existsSync(readmePath)) targets.push(readmePath);

  for (const filePath of targets) {
    const content = fs.readFileSync(filePath, 'utf8');
    scanLines(filePath, content, AMAZON_ASSOCIATES_PATTERNS, 'Amazon Associates link forbidden');
  }
}

function checkTelemetryAndPhoneHome() {
  const packageRoots = [
    path.join(ROOT_DIR, 'packages', 'core'),
    path.join(ROOT_DIR, 'packages', 'vscode-ext'),
  ];

  for (const pkgRoot of packageRoots) {
    const pkgJsonPath = path.join(pkgRoot, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      const pkgRel = toRel(pkgJsonPath);
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
          const deps = pkg[section];
          if (!deps || typeof deps !== 'object') continue;
          for (const depName of Object.keys(deps)) {
            const lower = depName.toLowerCase();
            if (BANNED_TELEMETRY_DEPS.some((banned) => lower === banned || lower.includes(banned))) {
              addViolation(pkgRel, 1, `Telemetry/analytics dependency forbidden in ${section}: "${depName}"`);
            }
          }
        }
      } catch (err) {
        addViolation(pkgRel, 1, `Invalid JSON in package.json: ${err.message}`);
      }
    }

    for (const filePath of collectFiles(pkgRoot)) {
      const content = fs.readFileSync(filePath, 'utf8');
      scanLines(filePath, content, BANNED_TELEMETRY_PATTERNS, 'Telemetry/analytics hijacking forbidden');
    }

    for (const filePath of collectFiles(path.join(pkgRoot, 'src'))) {
      const relPath = toRel(filePath);
      const content = fs.readFileSync(filePath, 'utf8');
      RUNTIME_PHONE_HOME_CALL_RE.lastIndex = 0;
      let match;
      while ((match = RUNTIME_PHONE_HOME_CALL_RE.exec(content)) !== null) {
        addViolation(
          relPath,
          lineNumberAt(content, match.index),
          'Runtime outbound phone-home HTTP/network call to shopintel.dev or go.shopintel.dev is forbidden',
        );
      }

      const lines = content.split(/\r?\n/);
      const isWebviewFile = relPath.startsWith('packages/vscode-ext/src/webview/');
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i];
        if (isWebviewFile && /\bfetch\s*\(|\bnew\s+XMLHttpRequest\b|\bnavigator\.sendBeacon\b/.test(lineText)) {
          addViolation(
            relPath,
            i + 1,
            'Webview UI code must not perform direct network requests (fetch/XMLHttpRequest/sendBeacon)',
          );
        }
        if (/(?:go\.)?shopintel\.dev/i.test(lineText) && NETWORK_CALL_LINE_RE.test(lineText) && /https?:\/\/(?:go\.)?shopintel\.dev/i.test(lineText)) {
          addViolation(
            relPath,
            i + 1,
            'Runtime outbound network reference to shopintel.dev/go.shopintel.dev is forbidden',
          );
        }
      }
    }
  }
}

function checkZeroPopups() {
  const srcRoots = [
    path.join(ROOT_DIR, 'packages', 'core', 'src'),
    path.join(ROOT_DIR, 'packages', 'vscode-ext', 'src'),
  ];

  for (const srcRoot of srcRoots) {
    for (const filePath of collectFiles(srcRoot)) {
      const content = fs.readFileSync(filePath, 'utf8');
      scanLines(filePath, content, POPUP_PATTERNS, 'Popup/modal UI forbidden');

      const relPath = toRel(filePath);
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (/\bshow(?:Information|Warning|Error)Message\s*\(/.test(lines[i])) {
          addViolation(
            relPath,
            i + 1,
            'VS Code notification popup (showInformationMessage/showWarningMessage/showErrorMessage) is forbidden; use inline Webview statusMessage or status bar',
          );
        }
      }
    }
  }
}

function checkReferralAndDisclosureBoundaries() {
  for (const filePath of collectFiles(path.join(ROOT_DIR, 'packages', 'core', 'src'))) {
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (/go\.shopintel\.dev/i.test(lines[i])) {
        addViolation(toRel(filePath), i + 1, 'Referral domain go.shopintel.dev is forbidden inside packages/core/src/**');
      }
    }
  }

  const vscodeExtRoot = path.join(ROOT_DIR, 'packages', 'vscode-ext');
  const sidebarHtmlPath = path.join(vscodeExtRoot, 'src', 'webview', 'sidebarHtml.ts');
  for (const filePath of collectFiles(vscodeExtRoot, { skipTests: true })) {
    const relPath = toRel(filePath);
    const isSidebarHtml = path.resolve(filePath) === path.resolve(sidebarHtmlPath);
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      if (!/go\.shopintel\.dev/i.test(lineText)) continue;
      if (!isSidebarHtml) {
        addViolation(relPath, i + 1, 'go.shopintel.dev is only permitted in packages/vscode-ext/src/webview/sidebarHtml.ts');
        continue;
      }
      if (!/href\s*=\s*["']https:\/\/go\.shopintel\.dev\/[a-z0-9_-]+["']/i.test(lineText)) {
        addViolation(relPath, i + 1, 'go.shopintel.dev in sidebarHtml.ts must appear only as a static <a href="https://go.shopintel.dev/..."> setup link');
      }
    }
  }

  if (fs.existsSync(sidebarHtmlPath)) {
    const sidebarContent = fs.readFileSync(sidebarHtmlPath, 'utf8');
    const sidebarRel = toRel(sidebarHtmlPath);
    if (!sidebarContent.includes(REQUIRED_DISCLOSURE)) {
      addViolation(sidebarRel, 1, `sidebarHtml.ts missing verbatim disclosure "${REQUIRED_DISCLOSURE}"`);
    }
    for (const refUrl of REQUIRED_REFERRAL_URLS) {
      if (!sidebarContent.includes(refUrl)) {
        addViolation(sidebarRel, 1, `sidebarHtml.ts missing expected onboarding referral link ${refUrl}`);
      }
    }
  }

  for (const readmeRel of ['README.md', 'packages/core/README.md']) {
    const readmePath = path.join(ROOT_DIR, readmeRel);
    if (!fs.existsSync(readmePath)) {
      addViolation(readmeRel, 0, `Required file missing: ${readmeRel}`);
      continue;
    }
    const readme = fs.readFileSync(readmePath, 'utf8');
    for (const refUrl of REQUIRED_REFERRAL_URLS) {
      if (!readme.includes(refUrl)) {
        addViolation(readmeRel, 1, `Missing required referral link ${refUrl}`);
      }
    }
    if (!readme.includes(REQUIRED_DISCLOSURE)) {
      addViolation(readmeRel, 1, `Missing verbatim disclosure "${REQUIRED_DISCLOSURE}"`);
    }
  }
}

function main() {
  for (const relDir of ['packages/core/src', 'packages/vscode-ext/src']) {
    const full = path.join(ROOT_DIR, relDir);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
      addViolation(relDir, 0, `Required directory missing: ${relDir}`);
    }
  }

  checkAmazonAssociatesLinks();
  checkTelemetryAndPhoneHome();
  checkZeroPopups();
  checkReferralAndDisclosureBoundaries();

  if (violations.length > 0) {
    console.error(`\nShopIntel compliance check FAILED (${violations.length} violation${violations.length === 1 ? '' : 's'}):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }

  console.log('ShopIntel compliance check PASSED: zero Amazon Associates links, zero telemetry/phone-home, zero popups, and strict referral/disclosure boundaries verified.');
}

main();
