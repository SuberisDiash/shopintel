import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  type AdapterDependencies,
  BYOK_COMPARISON_GUIDE_URL,
  type HttpResponseLike,
  runCli,
} from '../dist/index.js';

const execFileAsync = promisify(execFile);

const SAMPLE_HTML = `<!doctype html>
<html>
<body>
  <h1 id="title"><span id="productTitle">CLI Test Espresso Grinder</span></h1>
  <a id="bylineInfo" href="/stores/GrindLab">Visit the GrindLab Store</a>
  <div id="acrPopover" title="4.5 out of 5 stars"><span>4.5 out of 5 stars</span></div>
  <span id="acrCustomerReviewText">520 global ratings</span>
  <div id="corePrice_feature_div">
    <span class="a-price"><span class="a-offscreen">$89.50</span></span>
    <span class="basisPrice"><span class="a-price a-text-price"><span class="a-offscreen">$119.00</span></span></span>
  </div>
  <div id="availability"><span>In Stock</span></div>
  <div id="tabular-buybox"><span>Ships from Amazon</span><span>Sold by GrindLab</span></div>
  <div id="feature-bullets"><ul><li><span class="a-list-item">38mm stainless steel burrs</span></li></ul></div>
  <table id="productDetails_detailBullets_sections1">
    <tr><th>Best Sellers Rank</th><td><span>#7 in Coffee Grinders</span></td></tr>
  </table>
  <table id="histogramTable">
    <tr><td>5 star</td><td>70%</td></tr>
    <tr><td>4 star</td><td>15%</td></tr>
    <tr><td>3 star</td><td>5%</td></tr>
    <tr><td>2 star</td><td>5%</td></tr>
    <tr><td>1 star</td><td>5%</td></tr>
  </table>
  <div data-hook="review">
    <i data-hook="review-star-rating"><span>5.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>5.0 out of 5 stars Consistent grind</span></a>
    <span data-hook="avp-badge">Verified Purchase</span>
    <span data-hook="review-body">Great particle uniformity for espresso.</span>
  </div>
</body>
</html>`;

function makeResponse(body: string, status = 200): HttpResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    async text() {
      return body;
    },
    async json() {
      return JSON.parse(body);
    },
  };
}

async function invokeCli(
  argv: string[],
  options: {
    env?: Record<string, string | undefined>;
    adapterDeps?: AdapterDependencies;
  } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];
  stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
  stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

  const code = await runCli(argv, {
    env: options.env ?? { SHOPINTEL_MODE: 'local', SHOPINTEL_LOCAL_ENGINE: 'fetch', SHOPINTEL_REQUEST_DELAY_MS: '0' },
    stdout,
    stderr,
    adapterDeps: options.adapterDeps,
  });

  stdout.end();
  stderr.end();

  return {
    code,
    stdout: Buffer.concat(outChunks).toString('utf8'),
    stderr: Buffer.concat(errChunks).toString('utf8'),
  };
}

test('CLI supports --help, --version, and non-crashing status across modes', async () => {
  const helpRes = await invokeCli(['--help']);
  assert.equal(helpRes.code, 0);
  assert.equal(helpRes.stderr, '');
  assert.ok(helpRes.stdout.includes('@shopintel/mcp-server'));
  assert.ok(helpRes.stdout.includes('shopintel specs'));
  assert.ok(helpRes.stdout.includes(BYOK_COMPARISON_GUIDE_URL));
  assert.ok(!helpRes.stdout.includes('go.shopintel.dev'));

  const localStatus = await invokeCli(['status'], {
    env: { SHOPINTEL_MODE: 'local' },
  });
  assert.equal(localStatus.code, 0);
  const parsedLocalStatus = JSON.parse(localStatus.stdout);
  assert.equal(parsedLocalStatus.mode, 'local');
  assert.ok(parsedLocalStatus.guidance.includes(BYOK_COMPARISON_GUIDE_URL));

  const localMdStatus = await invokeCli(['status', '--format', 'markdown'], {
    env: { SHOPINTEL_MODE: 'local' },
  });
  assert.equal(localMdStatus.code, 0);
  assert.ok(localMdStatus.stdout.includes('**Guidance:**'));
  assert.ok(localMdStatus.stdout.includes(BYOK_COMPARISON_GUIDE_URL));

  const versionRes = await invokeCli(['--version']);
  assert.equal(versionRes.code, 0);
  assert.ok(versionRes.stdout.includes('0.1.3'));

  // Missing provider credentials should NOT crash status
  const providerStatus = await invokeCli(['status'], {
    env: {
      SHOPINTEL_MODE: 'provider',
      SHOPINTEL_PROVIDER: 'apify',
    },
  });
  assert.equal(providerStatus.code, 0);
  const parsedStatus = JSON.parse(providerStatus.stdout);
  assert.equal(parsedStatus.mode, 'provider');
  assert.equal(parsedStatus.provider, 'apify');
  assert.equal(parsedStatus.credentialsConfigured, false);

  // Markdown status with secret present must never print the secret
  const mdStatus = await invokeCli(['status', '--format', 'markdown'], {
    env: {
      SHOPINTEL_MODE: 'provider',
      SHOPINTEL_PROVIDER: 'firecrawl',
      FIRECRAWL_API_KEY: 'fc-cli-secret-must-not-leak',
    },
  });
  assert.equal(mdStatus.code, 0);
  assert.ok(mdStatus.stdout.includes('# ShopIntel BYOK Status'));
  assert.ok(mdStatus.stdout.includes('**Credentials Configured:** Yes'));
  assert.ok(!mdStatus.stdout.includes('fc-cli-secret-must-not-leak'));
});

test('CLI subcommands specs, reviews, pricing, and bsr output valid JSON and Markdown', async () => {
  const adapterDeps: AdapterDependencies = {
    now: () => new Date('2026-12-13T12:00:00Z'),
    fetchImpl: async () => makeResponse(SAMPLE_HTML),
  };

  // specs JSON & Markdown
  const specsJson = await invokeCli(['specs', 'B09XS7JWHH', '--marketplace', 'US'], {
    adapterDeps,
  });
  assert.equal(specsJson.code, 0);
  assert.ok(!specsJson.stdout.includes('shopintel.dev'));
  const specsData = JSON.parse(specsJson.stdout);
  assert.equal(specsData.title, 'CLI Test Espresso Grinder');
  assert.equal(specsData.brand, 'GrindLab');

  const specsMd = await invokeCli(
    ['specs', 'B09XS7JWHH', '--format', 'markdown'],
    { adapterDeps },
  );
  assert.equal(specsMd.code, 0);
  assert.ok(specsMd.stdout.includes('# CLI Test Espresso Grinder'));
  assert.ok(!specsMd.stdout.includes('shopintel.dev'));

  // reviews
  const reviewsJson = await invokeCli(
    ['reviews', 'B09XS7JWHH', '--max-pages', '1'],
    { adapterDeps },
  );
  assert.equal(reviewsJson.code, 0);
  assert.equal(JSON.parse(reviewsJson.stdout).averageRating, 4.5);

  const reviewsMd = await invokeCli(
    ['reviews', 'B09XS7JWHH', '--format', 'markdown'],
    { adapterDeps },
  );
  assert.equal(reviewsMd.code, 0);
  assert.ok(reviewsMd.stdout.includes('# Review Sentiment: B09XS7JWHH'));

  // pricing
  const pricingJson = await invokeCli(
    ['pricing', 'B09XS7JWHH', '--zip', '10001'],
    { adapterDeps },
  );
  assert.equal(pricingJson.code, 0);
  assert.equal(JSON.parse(pricingJson.stdout).buyBoxPrice, 89.5);

  const pricingMd = await invokeCli(
    ['pricing', 'B09XS7JWHH', '--format', 'markdown'],
    { adapterDeps },
  );
  assert.equal(pricingMd.code, 0);
  assert.ok(pricingMd.stdout.includes('# Live Pricing: B09XS7JWHH'));

  // bsr (comma-separated and multi-positional)
  const bsrComma = await invokeCli(['bsr', 'B000000001,B000000002'], { adapterDeps });
  assert.equal(bsrComma.code, 0);
  const bsrData = JSON.parse(bsrComma.stdout);
  assert.equal(bsrData.items.length, 2);
  assert.equal(bsrData.items[0].bsr[0].rank, 7);

  const bsrMultiMd = await invokeCli(
    ['bsr', 'B000000001', 'B000000002', '--format', 'markdown'],
    { adapterDeps },
  );
  assert.equal(bsrMultiMd.code, 0);
  assert.ok(bsrMultiMd.stdout.includes('# BSR Snapshot (US)'));
  assert.ok(bsrMultiMd.stdout.includes('#7 in Coffee Grinders'));
});

test('CLI handles invalid arguments and redacts secrets in error output', async () => {
  const secret = 'fc-secret-leak-test-42';
  const failRes = await invokeCli(['specs', 'B09XS7JWHH'], {
    env: {
      SHOPINTEL_MODE: 'provider',
      SHOPINTEL_PROVIDER: 'firecrawl',
      FIRECRAWL_API_KEY: secret,
    },
    adapterDeps: {
      fetchImpl: async () => {
        throw new Error(`Upstream denied ${secret}`);
      },
    },
  });
  assert.equal(failRes.code, 1);
  assert.ok(!failRes.stderr.includes(secret));
  assert.ok(failRes.stderr.includes('[REDACTED]'));

  const badFormat = await invokeCli(['specs', 'B09XS7JWHH', '--format', 'xml']);
  assert.equal(badFormat.code, 1);
  assert.ok(badFormat.stderr.includes('Invalid --format'));

  const missingArg = await invokeCli(['specs']);
  assert.equal(missingArg.code, 1);
  assert.ok(missingArg.stderr.includes('INVALID_TARGET'));

  const unknownCmd = await invokeCli(['bogus']);
  assert.equal(unknownCmd.code, 1);
  assert.ok(unknownCmd.stderr.includes('Unknown command'));

  // Local mode rate-limit (403/429) and batch-limit errors surface comparison guide on stderr
  const rateLimitRes = await invokeCli(['specs', 'B09XS7JWHH'], {
    adapterDeps: {
      fetchImpl: async () => makeResponse('Forbidden', 403),
    },
  });
  assert.equal(rateLimitRes.code, 1);
  assert.ok(rateLimitRes.stderr.includes('BLOCKED_OR_CAPTCHA'));
  assert.ok(rateLimitRes.stderr.includes(BYOK_COMPARISON_GUIDE_URL));

  const twentyOneAsins = Array.from({ length: 21 }, (_, i) => `B0000000${String(i).padStart(2, '0')}`);
  const batchLimitRes = await invokeCli(['bsr', ...twentyOneAsins]);
  assert.equal(batchLimitRes.code, 1);
  assert.ok(batchLimitRes.stderr.includes(BYOK_COMPARISON_GUIDE_URL));
});

test('CLI subprocess smoke tests work via node dist/cli.js', async () => {
  const cliPath = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

  const helpProc = await execFileAsync(process.execPath, [cliPath, '--help']);
  assert.ok(helpProc.stdout.includes('@shopintel/mcp-server'));

  const statusProc = await execFileAsync(process.execPath, [cliPath, 'status'], {
    env: {
      PATH: process.env.PATH ?? '',
      SHOPINTEL_MODE: 'custom',
    },
  });
  const statusJson = JSON.parse(statusProc.stdout);
  assert.equal(statusJson.mode, 'custom');
  assert.equal(statusJson.endpointConfigured, false);
});
