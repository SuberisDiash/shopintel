import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SIBLING_SITE_DIR = path.resolve(ROOT_DIR, '..', 'shopintel');

function absPath(...segments) {
  return path.join(ROOT_DIR, ...segments);
}

function readUtf8(...segments) {
  const fullPath = absPath(...segments);
  assert.ok(fs.existsSync(fullPath), `Expected file to exist: ${path.relative(ROOT_DIR, fullPath)}`);
  return fs.readFileSync(fullPath, 'utf8');
}

function readJson(...segments) {
  const rel = path.join(...segments);
  const raw = readUtf8(...segments);
  try {
    return JSON.parse(raw);
  } catch (err) {
    assert.fail(`Invalid JSON in ${rel}: ${err.message}`);
  }
}

function readPngDimensions(filePath) {
  assert.ok(fs.existsSync(filePath), `Expected PNG file to exist: ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.length >= 24, `PNG file too small (${buf.length} bytes): ${filePath}`);
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.subarray(0, 8).equals(pngMagic), `Invalid PNG signature: ${filePath}`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `Missing IHDR chunk: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function extractYamlSection(yamlText, sectionKey, baseIndent = 0) {
  const lines = yamlText.split(/\r?\n/);
  const headerRe = new RegExp(`^\\s{${baseIndent}}${sectionKey}\\s*:`);
  const startIdx = lines.findIndex((line) => headerRe.test(line));
  if (startIdx === -1) return null;

  const collected = [lines[startIdx]];
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) {
      collected.push(line);
      continue;
    }
    const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
    if (indent <= baseIndent) break;
    collected.push(line);
  }
  return collected.join('\n');
}

test('1. Registry & package version contract preserves MCP server version invariant', () => {
  const serverJson = readJson('server.json');
  assert.match(String(serverJson.$schema ?? ''), /2025-12-11/, 'server.json must target 2025-12-11 schema');
  assert.equal(serverJson.name, 'io.github.SuberisDiash/shopintel');
  assert.equal(serverJson.version, '0.1.1');

  assert.ok(Array.isArray(serverJson.packages) && serverJson.packages.length > 0, 'server.json must declare packages');
  const npmPkg = serverJson.packages.find(
    (pkg) => pkg.registryType === 'npm' && pkg.identifier === '@shopintel/mcp-server',
  );
  assert.ok(npmPkg, 'server.json must include npm package @shopintel/mcp-server');
  assert.equal(npmPkg.version, '0.1.1');

  const corePkg = readJson('packages', 'core', 'package.json');
  assert.equal(corePkg.name, '@shopintel/mcp-server');
  assert.equal(corePkg.version, '0.1.1');
  assert.equal(corePkg.mcpName, 'io.github.SuberisDiash/shopintel');

  const mcpServerTs = readUtf8('packages', 'core', 'src', 'mcp-server.ts');
  assert.match(
    mcpServerTs,
    /export const SHOPINTEL_MCP_SERVER_VERSION\s*=\s*'0\.1\.0';/,
    "SHOPINTEL_MCP_SERVER_VERSION must remain '0.1.0' in packages/core/src/mcp-server.ts",
  );
});

test('2a. Docker & Docker MCP Catalog artifacts structure and server.yaml schema rules', () => {
  const dockerfile = readUtf8('Dockerfile');
  const fromStages = dockerfile.match(/^FROM\s+.+$/gm) ?? [];
  assert.ok(fromStages.length >= 2, 'Dockerfile must be a multi-stage build');
  assert.match(dockerfile, /^FROM\s+.+\s+AS\s+builder\b/im, 'Dockerfile must define a builder stage');
  assert.match(dockerfile, /^USER\s+node\b/m, 'Dockerfile must run as non-root USER node');
  assert.match(
    dockerfile,
    /^ENTRYPOINT\s*\[\s*"node"\s*,\s*"packages\/core\/dist\/cli\.js"\s*\]/m,
    'Dockerfile must define ENTRYPOINT ["node", "packages/core/dist/cli.js"]',
  );

  const dockerignore = readUtf8('.dockerignore');
  for (const requiredIgnore of ['node_modules', '.git', 'dist', '.env']) {
    assert.ok(
      dockerignore.split(/\r?\n/).some((line) => line.trim().startsWith(requiredIgnore)),
      `.dockerignore must ignore ${requiredIgnore}`,
    );
  }

  const serverYaml = readUtf8('integrations', 'docker-mcp', 'server.yaml');
  assert.match(serverYaml, /^name:\s*shopintel\b/m);
  assert.match(serverYaml, /^image:\s*mcp\/shopintel\b/m);
  assert.match(serverYaml, /^type:\s*server\b/m);

  const configSection = extractYamlSection(serverYaml, 'config', 0);
  assert.ok(configSection, 'server.yaml must include top-level config section');

  const parametersSection = extractYamlSection(configSection, 'parameters', 2);
  assert.ok(parametersSection, 'server.yaml config must include parameters section');
  for (const line of parametersSection.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    assert.doesNotMatch(
      line,
      /^\s*enum\s*:/,
      'integrations/docker-mcp/server.yaml config.parameters must not use unsupported enum keyword',
    );
  }

  const envSection = extractYamlSection(configSection, 'env', 2);
  assert.ok(envSection, 'server.yaml config must include env section');
  const envBindings = [...envSection.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1].trim());
  assert.ok(envBindings.length > 0, 'server.yaml config.env must bind parameters via "{{shopintel.*}}"');
  for (const binding of envBindings) {
    assert.match(binding, /^shopintel\.[a-z0-9_]+$/, `Invalid Docker MCP env binding "{{${binding}}}"`);
  }

  const secretsSection = extractYamlSection(configSection, 'secrets', 2);
  assert.ok(secretsSection, 'server.yaml config must include secrets section');
  const expectedSecrets = [
    { name: 'shopintel.firecrawl_api_key', env: 'FIRECRAWL_API_KEY' },
    { name: 'shopintel.brightdata_api_token', env: 'BRIGHTDATA_API_TOKEN' },
    { name: 'shopintel.apify_token', env: 'APIFY_TOKEN' },
    { name: 'shopintel.api_token', env: 'SHOPINTEL_API_TOKEN' },
  ];
  for (const secret of expectedSecrets) {
    assert.match(secretsSection, new RegExp(`\\bname:\\s*${secret.name.replace('.', '\\.')}\\b`));
    assert.match(secretsSection, new RegExp(`\\benv:\\s*${secret.env}\\b`));
  }
});

test('2b. Zed Context Server extension files and metadata', () => {
  const zedDir = ['integrations', 'zed-extension'];
  const extensionToml = readUtf8(...zedDir, 'extension.toml');
  assert.match(extensionToml, /^id\s*=\s*"shopintel"/m);
  assert.match(extensionToml, /^name\s*=\s*"ShopIntel"/m);
  assert.match(extensionToml, /^version\s*=\s*"0\.1\.1"/m);
  assert.match(extensionToml, /^schema_version\s*=\s*1\b/m);
  assert.match(extensionToml, /^\[context_servers\.shopintel\]/m);

  const cargoToml = readUtf8(...zedDir, 'Cargo.toml');
  assert.match(cargoToml, /^name\s*=\s*"shopintel_zed"/m);
  assert.match(cargoToml, /^version\s*=\s*"0\.1\.1"/m);
  assert.match(cargoToml, /crate-type\s*=\s*\[\s*"cdylib"\s*\]/);
  assert.match(cargoToml, /^zed_extension_api\s*=/m);

  const libRs = readUtf8(...zedDir, 'src', 'lib.rs');
  assert.match(libRs, /zed::Extension\b/);
  assert.match(libRs, /@shopintel\/mcp-server/);
  assert.match(libRs, /context_server_configuration/);
  assert.match(libRs, /include_str!\s*\([^)]*installation_instructions\.md/);
  assert.match(libRs, /include_str!\s*\([^)]*default_settings\.jsonc/);

  const instructions = readUtf8(...zedDir, 'configuration', 'installation_instructions.md');
  assert.ok(instructions.trim().length > 0, 'installation_instructions.md must be non-empty');

  const defaultSettings = readUtf8(...zedDir, 'configuration', 'default_settings.jsonc');
  assert.ok(defaultSettings.trim().length > 0, 'default_settings.jsonc must be non-empty');
  assert.match(defaultSettings, /mode|SHOPINTEL_MODE|shopintel/i);

  const zedGitignore = readUtf8(...zedDir, '.gitignore');
  assert.match(zedGitignore, /^target\/?$/m, 'Zed .gitignore must ignore target/');
});

test('2c. Claude Desktop MCPB manifest, gitignore, and optional .mcpb archive', () => {
  const mcpbDir = ['integrations', 'claude-desktop-mcpb'];
  const manifest = readJson(...mcpbDir, 'manifest.json');

  assert.equal(manifest.manifest_version, '0.3');
  assert.equal(manifest.name, 'shopintel');
  assert.equal(manifest.version, '0.1.1');
  assert.equal(manifest.server?.type, 'node');
  assert.equal(manifest.server?.entry_point, 'server/dist/cli.js');

  assert.ok(Array.isArray(manifest.tools), 'manifest.json must define tools array');
  assert.equal(manifest.tools.length, 5, 'manifest.json must expose all 5 MCP tools');
  const expectedTools = [
    'get_product_specs',
    'get_review_sentiment',
    'get_live_pricing',
    'get_bsr_snapshot',
    'get_byok_status',
  ];
  const toolNames = new Set(manifest.tools.map((tool) => tool.name));
  for (const expectedTool of expectedTools) {
    assert.ok(toolNames.has(expectedTool), `manifest.json missing tool ${expectedTool}`);
  }

  assert.ok(
    manifest.user_config && typeof manifest.user_config === 'object' && !Array.isArray(manifest.user_config),
    'manifest.json must define user_config object',
  );
  const configEntries = Object.entries(manifest.user_config);
  assert.ok(configEntries.length > 0, 'manifest.json user_config must not be empty');
  for (const [key, cfg] of configEntries) {
    assert.notEqual(cfg?.required, true, `manifest.json user_config.${key} must not be required`);
  }
  for (const secretKey of ['firecrawl_api_key', 'brightdata_api_token', 'apify_token']) {
    assert.equal(
      manifest.user_config[secretKey]?.sensitive,
      true,
      `manifest.json user_config.${secretKey} must be marked sensitive: true`,
    );
  }

  const mcpbGitignore = readUtf8(...mcpbDir, '.gitignore');
  assert.match(mcpbGitignore, /^stage\/?$/m, 'claude-desktop-mcpb .gitignore must ignore stage/');
  assert.match(mcpbGitignore, /^\*\.mcpb$/m, 'claude-desktop-mcpb .gitignore must ignore *.mcpb');

  const archivePath = absPath(...mcpbDir, 'shopintel-0.1.1.mcpb');
  if (fs.existsSync(archivePath)) {
    const stat = fs.statSync(archivePath);
    assert.ok(stat.size > 0, 'shopintel-0.1.1.mcpb must be non-empty when present');
    const header = fs.readFileSync(archivePath).subarray(0, 4);
    assert.ok(
      header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
      'shopintel-0.1.1.mcpb must have a valid ZIP header',
    );
    const unzipCheck = spawnSync('unzip', ['-t', archivePath], { encoding: 'utf8' });
    if (!unzipCheck.error) {
      assert.equal(unzipCheck.status, 0, `unzip -t failed on shopintel-0.1.1.mcpb:\n${unzipCheck.stderr}`);
    }
  }
});

test('3. Wave 1 directory kit, 400x400 logo, Glama backlink, and README Orca coverage', () => {
  const logoDims = readPngDimensions(absPath('assets', 'logo-400.png'));
  assert.equal(logoDims.width, 400, 'assets/logo-400.png width must be 400');
  assert.equal(logoDims.height, 400, 'assets/logo-400.png height must be 400');

  const directoriesJson = readJson('distribution', 'directories.json');
  const directoriesMd = readUtf8('distribution', 'directories.md');
  const jsonSerialized = JSON.stringify(directoriesJson).toLowerCase();
  const mdLower = directoriesMd.toLowerCase();

  for (const directoryToken of ['glama', 'smithery', 'pulsemcp', 'mcp.so', 'mcpservers.org']) {
    assert.ok(
      jsonSerialized.includes(directoryToken),
      `distribution/directories.json must cover ${directoryToken}`,
    );
    assert.ok(
      mdLower.includes(directoryToken),
      `distribution/directories.md must cover ${directoryToken}`,
    );
  }
  assert.ok(
    mdLower.includes('wong2') && jsonSerialized.includes('wong2'),
    'distribution/directories.{md,json} must document wong2/awesome-mcp-servers policy',
  );

  const readme = readUtf8('README.md');
  assert.ok(
    readme.includes('https://glama.ai/mcp/servers/SuberisDiash/shopintel'),
    'README.md must include Glama listing backlink',
  );
  assert.ok(
    readme.includes('https://glama.ai/mcp/servers/SuberisDiash/shopintel/badges/score.svg'),
    'README.md must include Glama badge URL',
  );
  assert.ok(readme.includes('npx -y @shopintel/mcp-server'), 'README.md must reference npx -y @shopintel/mcp-server');
  assert.ok(readme.includes('orca bot tools add'), 'README.md must include Orca CLI tool registration command');
});

test('4. Wave 2 visual proof is either verified live ASIN screenshots or clean anti-bot report', () => {
  const liveJsonPath = absPath('assets', 'screenshots', 'live-asin-B09XS7JWHH.json');
  const antiBotReportPath = absPath('assets', 'screenshots', 'ANTI_BOT_REPORT.md');
  const readme = readUtf8('README.md');

  const hasLiveJson = fs.existsSync(liveJsonPath);
  const hasAntiBotReport = fs.existsSync(antiBotReportPath);

  assert.ok(
    hasLiveJson || hasAntiBotReport,
    'Wave 2 requires either assets/screenshots/live-asin-B09XS7JWHH.json or assets/screenshots/ANTI_BOT_REPORT.md',
  );

  if (hasLiveJson) {
    const rawLiveJson = fs.readFileSync(liveJsonPath, 'utf8');
    const parsed = JSON.parse(rawLiveJson);
    assert.ok(
      JSON.stringify(parsed).includes('B09XS7JWHH'),
      'live-asin-B09XS7JWHH.json must contain lookup data for B09XS7JWHH',
    );
    assert.doesNotMatch(
      rawLiveJson,
      /\b(?:fc-[a-zA-Z0-9]{16,}|apify_api_[a-zA-Z0-9]{16,})\b/,
      'live-asin-B09XS7JWHH.json must not contain unredacted provider tokens',
    );

    const candidatePngs = ['sidebar-research.png', 'mcp-cli-output.png'];
    const existingPngs = candidatePngs.filter((name) =>
      fs.existsSync(absPath('assets', 'screenshots', name)),
    );
    assert.ok(
      existingPngs.length > 0,
      'When live-asin-B09XS7JWHH.json exists, PNG screenshot(s) must exist in assets/screenshots/',
    );

    let embeddedCount = 0;
    for (const pngName of existingPngs) {
      const dims = readPngDimensions(absPath('assets', 'screenshots', pngName));
      assert.ok(dims.width >= 1000, `${pngName} width (${dims.width}px) must be >= 1000px`);
      if (readme.includes(`assets/screenshots/${pngName}`)) {
        embeddedCount += 1;
      }
    }
    assert.ok(embeddedCount > 0, 'README.md must embed at least one verified assets/screenshots/*.png');
  } else {
    const report = fs.readFileSync(antiBotReportPath, 'utf8');
    assert.ok(report.trim().length > 0, 'ANTI_BOT_REPORT.md must be non-empty');
    assert.match(report, /B09XS7JWHH/);
    assert.ok(
      readme.includes('assets/screenshots/ANTI_BOT_REPORT.md'),
      'README.md must link assets/screenshots/ANTI_BOT_REPORT.md when live lookup is blocked',
    );
    assert.doesNotMatch(
      readme,
      /live-asin-B09XS7JWHH\.json/,
      'README.md must not reference fabricated live ASIN JSON when blocked',
    );
  }
});

test('5. Sibling shopintel site repo covers Orca and bans shopintel-mcp string (when present)', (t) => {
  if (!fs.existsSync(SIBLING_SITE_DIR)) {
    t.skip(`Sibling site directory not present at ${SIBLING_SITE_DIR}`);
    return;
  }

  const filesToCheck = ['README.md', path.join('docs', 'quick-start.html'), path.join('docs', 'docs.html')];
  for (const relPath of filesToCheck) {
    const fullPath = path.join(SIBLING_SITE_DIR, relPath);
    assert.ok(fs.existsSync(fullPath), `Expected sibling file to exist: ${relPath}`);
    const content = fs.readFileSync(fullPath, 'utf8');

    assert.doesNotMatch(
      content,
      /\bshopintel-mcp\b/,
      `Sibling ${relPath} must contain zero occurrences of banned string "shopintel-mcp"`,
    );
    assert.match(content, /\bOrca\b/i, `Sibling ${relPath} must mention Orca`);
    assert.ok(
      content.includes('npx -y @shopintel/mcp-server') || content.includes('orca bot tools add'),
      `Sibling ${relPath} must include Orca CLI command ("npx -y @shopintel/mcp-server" or "orca bot tools add")`,
    );
  }
});
