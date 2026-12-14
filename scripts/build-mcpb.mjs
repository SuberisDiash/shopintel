import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_DIR = path.join(ROOT_DIR, 'packages', 'core');
const MCPB_DIR = path.join(ROOT_DIR, 'integrations', 'claude-desktop-mcpb');
const STAGE_DIR = path.join(MCPB_DIR, 'stage');
const STAGE_SERVER_DIR = path.join(STAGE_DIR, 'server');

function runCommand(command, args, cwd = ROOT_DIR) {
  console.log(`\n> ${command} ${args.join(' ')} (cwd: ${cwd})`);
  const res = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${command} ${args.join(' ')}`);
  }
}

async function runStdioSmokeCheck(cliPath) {
  console.log(`\n> Smoke testing staged MCP server: ${cliPath}`);

  const helpRes = spawnSync(process.execPath, [cliPath, '--help'], {
    encoding: 'utf8',
    env: { ...process.env, SHOPINTEL_MODE: 'local' },
  });
  assert.equal(helpRes.status, 0, `--help failed: ${helpRes.stderr}`);
  assert.ok(
    helpRes.stdout.includes('@shopintel/mcp-server'),
    `--help output missing @shopintel/mcp-server: ${helpRes.stdout}`,
  );

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, '--stdio'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, SHOPINTEL_MODE: 'local' },
    });

    let stdoutBuffer = '';
    let stderrBuffer = '';
    const responses = new Map();
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`MCP stdio smoke check timed out. stderr=${stderrBuffer}`));
    }, 15000);

    child.stderr.on('data', (chunk) => {
      stderrBuffer += chunk.toString('utf8');
    });

    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split('\n');
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const msg = JSON.parse(trimmed);
        if (msg.id !== undefined) {
          responses.set(msg.id, msg);
        }
      }

      if (responses.has(1) && responses.has(2) && responses.has(3)) {
        clearTimeout(timeout);
        child.stdin.end();
      }
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timeout);
      try {
        assert.equal(code, 0, `Expected exit code 0, got ${code}. stderr=${stderrBuffer}`);
        const initResp = responses.get(1);
        assert.ok(initResp?.result?.serverInfo?.name, 'Missing initialize result.serverInfo.name');

        const toolsResp = responses.get(2);
        const toolNames = (toolsResp?.result?.tools ?? []).map((t) => t.name);
        for (const expected of [
          'get_product_specs',
          'get_review_sentiment',
          'get_live_pricing',
          'get_bsr_snapshot',
          'get_byok_status',
        ]) {
          assert.ok(toolNames.includes(expected), `Missing tool ${expected} in tools/list`);
        }

        const statusResp = responses.get(3);
        assert.ok(!statusResp?.result?.isError, 'get_byok_status returned isError=true');
        const statusText = statusResp?.result?.content?.[0]?.text ?? '{}';
        const statusJson = JSON.parse(statusText);
        assert.equal(statusJson.mode, 'local', `Expected mode=local, got ${statusJson.mode}`);
        console.log(`Staged MCP stdio smoke check passed (${toolNames.length} tools, mode=${statusJson.mode}).`);
        resolve();
      } catch (err) {
        reject(err);
      }
    });

    const requests = [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'mcpb-smoke-check', version: '0.1.0' },
        },
      },
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_byok_status', arguments: {} },
      },
    ];

    for (const req of requests) {
      child.stdin.write(`${JSON.stringify(req)}\n`);
    }
  });
}

async function main() {
  // 1. Build @shopintel/mcp-server
  runCommand('npm', ['run', 'build', '--workspace=@shopintel/mcp-server']);

  const manifestRaw = fs.readFileSync(path.join(MCPB_DIR, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  const bundleFilename = `${manifest.name}-${manifest.version}.mcpb`;
  const bundleOutPath = path.join(MCPB_DIR, bundleFilename);

  // 2. Stage bundle files
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGE_SERVER_DIR, { recursive: true });

  fs.copyFileSync(path.join(MCPB_DIR, 'manifest.json'), path.join(STAGE_DIR, 'manifest.json'));
  fs.copyFileSync(path.join(MCPB_DIR, 'icon.png'), path.join(STAGE_DIR, 'icon.png'));
  fs.copyFileSync(path.join(ROOT_DIR, 'LICENSE'), path.join(STAGE_DIR, 'LICENSE'));
  fs.cpSync(path.join(CORE_DIR, 'dist'), path.join(STAGE_SERVER_DIR, 'dist'), { recursive: true });

  const corePkg = JSON.parse(fs.readFileSync(path.join(CORE_DIR, 'package.json'), 'utf8'));
  const stagedPkg = {
    name: corePkg.name,
    version: corePkg.version,
    description: corePkg.description,
    license: corePkg.license,
    type: corePkg.type,
    main: corePkg.main,
    bin: corePkg.bin,
    dependencies: corePkg.dependencies,
    engines: { node: '>=20' },
  };
  fs.writeFileSync(
    path.join(STAGE_SERVER_DIR, 'package.json'),
    `${JSON.stringify(stagedPkg, null, 2)}\n`,
    'utf8',
  );

  // 3. Install production dependencies inside stage/server/
  runCommand(
    'npm',
    ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
    STAGE_SERVER_DIR,
  );

  // 4. Staged runtime smoke check
  await runStdioSmokeCheck(path.join(STAGE_SERVER_DIR, 'dist', 'cli.js'));

  // 5. Validate and pack .mcpb
  runCommand('npx', ['-y', '@anthropic-ai/mcpb', 'validate', STAGE_DIR]);
  fs.rmSync(bundleOutPath, { force: true });
  runCommand('npx', ['-y', '@anthropic-ai/mcpb', 'pack', STAGE_DIR, bundleOutPath]);

  const stat = fs.statSync(bundleOutPath);
  assert.ok(stat.isFile() && stat.size > 0, `Packed bundle missing or empty: ${bundleOutPath}`);
  console.log(`\nBuilt ${bundleOutPath} (${stat.size} bytes).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
