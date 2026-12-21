import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  BYOK_COMPARISON_GUIDE_URL,
  type HttpResponseLike,
  SHOPINTEL_MCP_SERVER_NAME,
  SHOPINTEL_MCP_SERVER_VERSION,
  ShopIntelService,
  createShopIntelMcpServer,
  parseConfig,
} from '../dist/index.js';

const SAMPLE_HTML = `<!doctype html>
<html>
<body>
  <div id="wayfinding-breadcrumbs_feature_div">
    <ul><li><a href="/electronics">Electronics</a></li></ul>
  </div>
  <h1 id="title"><span id="productTitle">Studio Reference Headphones</span></h1>
  <a id="bylineInfo" href="/stores/StudioSound">Visit the StudioSound Store</a>
  <div id="acrPopover" title="4.7 out of 5 stars"><span>4.7 out of 5 stars</span></div>
  <span id="acrCustomerReviewText">2,150 global ratings</span>
  <div id="corePrice_feature_div">
    <span class="a-price"><span class="a-offscreen">$149.00</span></span>
    <span class="basisPrice"><span class="a-price a-text-price"><span class="a-offscreen">$199.00</span></span></span>
  </div>
  <div id="couponBadgeRegularVpc"><span>Apply $15 coupon</span></div>
  <div id="availability"><span>In Stock</span></div>
  <div id="tabular-buybox">
    <span>Ships from Amazon</span>
    <span>Sold by StudioSound Direct</span>
  </div>
  <div id="feature-bullets">
    <ul>
      <li><span class="a-list-item">45mm planar magnetic drivers</span></li>
      <li><span class="a-list-item">Detachable braided cable</span></li>
    </ul>
  </div>
  <table id="productDetails_techSpec_section_1">
    <tr><th>Impedance</th><td>32 Ohms</td></tr>
  </table>
  <table id="productDetails_detailBullets_sections1">
    <tr>
      <th>Best Sellers Rank</th>
      <td><span>#18 in Electronics</span></td>
    </tr>
  </table>
  <table id="histogramTable">
    <tr><td>5 star</td><td>80%</td></tr>
    <tr><td>4 star</td><td>12%</td></tr>
    <tr><td>3 star</td><td>4%</td></tr>
    <tr><td>2 star</td><td>2%</td></tr>
    <tr><td>1 star</td><td>2%</td></tr>
  </table>
  <div data-hook="review">
    <i data-hook="review-star-rating"><span>5.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>5.0 out of 5 stars Crisp detail</span></a>
    <span data-hook="avp-badge">Verified Purchase</span>
    <span data-hook="review-body">Clear mids and comfortable headband.</span>
  </div>
</body>
</html>`;

const PAGE_2_REVIEWS_HTML = `<!doctype html>
<html>
<body>
  <div data-hook="review">
    <i data-hook="review-star-rating"><span>2.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>2.0 out of 5 stars Tight clamping force</span></a>
    <span data-hook="review-body">A bit snug for glasses wearers.</span>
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

function getToolText(result: unknown): string {
  assert.ok(typeof result === 'object' && result !== null && 'content' in result);
  const content = (result as { content?: unknown }).content;
  assert.ok(Array.isArray(content) && content.length > 0);
  const first = content[0] as { type?: unknown; text?: unknown };
  assert.equal(first.type, 'text');
  assert.equal(typeof first.text, 'string');
  return first.text as string;
}

async function createConnectedClient(service: ShopIntelService): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const server = createShopIntelMcpServer(service);
  const client = new Client({ name: 'shopintel-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

test('MCP server registers metadata and all 5 tools with InMemoryTransport', async () => {
  const service = new ShopIntelService(
    parseConfig({ mode: 'local', localEngine: 'fetch', requestDelayMs: 0 }),
    {
      now: () => new Date('2026-12-13T12:00:00Z'),
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('pageNumber=2')) {
          return makeResponse(PAGE_2_REVIEWS_HTML);
        }
        if (url.includes('B000000002')) {
          return makeResponse('Service Unavailable', 503);
        }
        return makeResponse(SAMPLE_HTML);
      },
    },
  );

  const { client, close } = await createConnectedClient(service);
  try {
    assert.deepEqual(client.getServerVersion(), {
      name: SHOPINTEL_MCP_SERVER_NAME,
      version: SHOPINTEL_MCP_SERVER_VERSION,
    });

    const listResult = await client.listTools();
    const toolNames = listResult.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      'get_bsr_snapshot',
      'get_byok_status',
      'get_live_pricing',
      'get_product_specs',
      'get_review_sentiment',
    ]);

    // 1. get_product_specs (normal successful response stays clean of upgrade hints)
    const specsRes = await client.callTool({
      name: 'get_product_specs',
      arguments: { asinOrUrl: 'B09XS7JWHH', marketplace: 'US' },
    });
    assert.notEqual(specsRes.isError, true);
    const specsText = getToolText(specsRes);
    assert.ok(!specsText.includes('shopintel.dev'));
    const specsJson = JSON.parse(specsText);
    assert.equal(specsJson.asin, 'B09XS7JWHH');
    assert.equal(specsJson.title, 'Studio Reference Headphones');
    assert.equal(specsJson.brand, 'StudioSound');
    assert.equal(specsJson.fulfillment, 'FBA');
    assert.equal((specsRes.structuredContent as Record<string, unknown>)?.asin, 'B09XS7JWHH');

    // 2. get_review_sentiment (with pagination — normal response stays clean)
    const reviewsRes = await client.callTool({
      name: 'get_review_sentiment',
      arguments: { asinOrUrl: 'B09XS7JWHH', marketplace: 'US', maxPages: 2 },
    });
    assert.notEqual(reviewsRes.isError, true);
    const reviewsText = getToolText(reviewsRes);
    assert.ok(!reviewsText.includes('shopintel.dev'));
    const reviewsJson = JSON.parse(reviewsText);
    assert.equal(reviewsJson.averageRating, 4.7);
    assert.equal(reviewsJson.sampleReviews.length, 2);

    // 3. get_live_pricing (normal response stays clean)
    const pricingRes = await client.callTool({
      name: 'get_live_pricing',
      arguments: { asinOrUrl: 'B09XS7JWHH', marketplace: 'US', zipCode: '10001' },
    });
    assert.notEqual(pricingRes.isError, true);
    const pricingText = getToolText(pricingRes);
    assert.ok(!pricingText.includes('shopintel.dev'));
    const pricingJson = JSON.parse(pricingText);
    assert.equal(pricingJson.buyBoxPrice, 149);
    assert.equal(pricingJson.listPrice, 199);
    assert.deepEqual(pricingJson.coupon, { type: 'fixed', amount: 15 });

    // 4. get_bsr_snapshot (clean batch has zero upgrade hints; friction item carries comparison guide)
    const cleanBsrRes = await client.callTool({
      name: 'get_bsr_snapshot',
      arguments: { asinOrUrls: ['B09XS7JWHH'], marketplace: 'US' },
    });
    assert.notEqual(cleanBsrRes.isError, true);
    assert.ok(!getToolText(cleanBsrRes).includes('shopintel.dev'));

    const bsrRes = await client.callTool({
      name: 'get_bsr_snapshot',
      arguments: { asinOrUrls: ['B09XS7JWHH', 'B000000002'], marketplace: 'US' },
    });
    assert.notEqual(bsrRes.isError, true);
    const bsrJson = JSON.parse(getToolText(bsrRes));
    assert.equal(bsrJson.items.length, 2);
    assert.equal(bsrJson.items[0].bsr[0].rank, 18);
    assert.ok(bsrJson.items[1].error.includes('503'));
    assert.ok(bsrJson.items[1].error.includes(BYOK_COMPARISON_GUIDE_URL));

    // 4b. get_bsr_snapshot batch limit (>20 ASINs via string and array) surfaces comparison guide
    const twentyOneAsins = Array.from({ length: 21 }, (_, i) => `B0000000${String(i).padStart(2, '0')}`);
    const batchStringErr = await client.callTool({
      name: 'get_bsr_snapshot',
      arguments: { asinOrUrls: twentyOneAsins.join(','), marketplace: 'US' },
    });
    assert.equal(batchStringErr.isError, true);
    assert.ok(getToolText(batchStringErr).includes(BYOK_COMPARISON_GUIDE_URL));

    const batchArrayErr = await client.callTool({
      name: 'get_bsr_snapshot',
      arguments: { asinOrUrls: twentyOneAsins, marketplace: 'US' },
    });
    assert.equal(batchArrayErr.isError, true);
    assert.ok(getToolText(batchArrayErr).includes(BYOK_COMPARISON_GUIDE_URL));

    // 5. get_byok_status (in local mode with no provider key, includes comparison guide)
    const statusRes = await client.callTool({
      name: 'get_byok_status',
      arguments: { probeAsinOrUrl: 'B09XS7JWHH' },
    });
    assert.notEqual(statusRes.isError, true);
    const statusJson = JSON.parse(getToolText(statusRes));
    assert.equal(statusJson.mode, 'local');
    assert.equal(statusJson.probe.asin, 'B09XS7JWHH');
    assert.ok(typeof statusJson.guidance === 'string' && statusJson.guidance.includes(BYOK_COMPARISON_GUIDE_URL));
  } finally {
    await close();
  }
});

test('MCP server redacts secrets on tool errors and handles unconfigured get_byok_status cleanly', async () => {
  const secretKey = 'fc-super-secret-mcp-999';
  const failingService = new ShopIntelService(
    parseConfig({
      mode: 'provider',
      provider: 'firecrawl',
      firecrawlApiKey: secretKey,
    }),
    {
      fetchImpl: async () => {
        throw new Error(`Request rejected for token ${secretKey} and Bearer other-tok-123`);
      },
    },
  );

  const { client: errClient, close: closeErr } = await createConnectedClient(failingService);
  try {
    const errRes = await errClient.callTool({
      name: 'get_product_specs',
      arguments: { asinOrUrl: 'B09XS7JWHH' },
    });
    assert.equal(errRes.isError, true);
    const msg = getToolText(errRes);
    assert.ok(!msg.includes(secretKey));
    assert.ok(!msg.includes('other-tok-123'));
    assert.ok(msg.includes('[REDACTED]'));

    const invalidTargetRes = await errClient.callTool({
      name: 'get_product_specs',
      arguments: { asinOrUrl: 'javascript:alert(1)' },
    });
    assert.equal(invalidTargetRes.isError, true);
    const invalidMsg = getToolText(invalidTargetRes);
    assert.ok(invalidMsg.includes('INVALID_TARGET'));
  } finally {
    await closeErr();
  }

  // Local-mode friction (403, 429, CAPTCHA) surfaces comparison guide in MCP tool error
  for (const scenario of [
    { label: '403', res: makeResponse('Forbidden', 403) },
    { label: '429', res: makeResponse('Too Many Requests', 429) },
    {
      label: 'CAPTCHA',
      res: makeResponse('<html><title>Robot Check</title><p>Enter the characters you see below</p></html>', 200),
    },
  ]) {
    const localBlockedService = new ShopIntelService(
      parseConfig({ mode: 'local', localEngine: 'fetch', requestDelayMs: 0 }),
      { fetchImpl: async () => scenario.res },
    );
    const { client: blockedClient, close: closeBlocked } =
      await createConnectedClient(localBlockedService);
    try {
      const blockedRes = await blockedClient.callTool({
        name: 'get_product_specs',
        arguments: { asinOrUrl: 'B09XS7JWHH' },
      });
      assert.equal(blockedRes.isError, true, `Expected error for ${scenario.label}`);
      const blockedText = getToolText(blockedRes);
      assert.ok(blockedText.includes('BLOCKED_OR_CAPTCHA'), `Expected BLOCKED_OR_CAPTCHA for ${scenario.label}`);
      assert.ok(
        blockedText.includes(BYOK_COMPARISON_GUIDE_URL),
        `Expected comparison guide URL for ${scenario.label}`,
      );
    } finally {
      await closeBlocked();
    }
  }

  // Unconfigured provider must not crash get_byok_status
  const unconfiguredService = new ShopIntelService(
    parseConfig({ mode: 'provider', provider: 'firecrawl' }),
  );
  const { client: statusClient, close: closeStatus } = await createConnectedClient(unconfiguredService);
  try {
    const res = await statusClient.callTool({
      name: 'get_byok_status',
      arguments: { probeAsinOrUrl: 'B09XS7JWHH' },
    });
    assert.notEqual(res.isError, true);
    const parsed = JSON.parse(getToolText(res));
    assert.equal(parsed.mode, 'provider');
    assert.equal(parsed.provider, 'firecrawl');
    assert.equal(parsed.credentialsConfigured, false);
    assert.equal(parsed.probe.ok, false);
    assert.ok(parsed.probe.error.includes('FIRECRAWL_API_KEY'));
  } finally {
    await closeStatus();
  }
});

test('MCP stdio subprocess performs initialize, tools/list, and get_byok_status over JSON-RPC', async () => {
  const cliPath = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cliPath],
    env: {
      PATH: process.env.PATH ?? '',
      SHOPINTEL_MODE: 'provider',
      SHOPINTEL_PROVIDER: 'brightdata',
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'stdio-smoke-client', version: '1.0.0' });

  await client.connect(transport);
  try {
    assert.deepEqual(client.getServerVersion(), {
      name: '@shopintel/mcp-server',
      version: '0.1.0',
    });

    const tools = await client.listTools();
    assert.equal(tools.tools.length, 5);

    const status = await client.callTool({
      name: 'get_byok_status',
      arguments: {},
    });
    assert.notEqual(status.isError, true);
    const parsed = JSON.parse(getToolText(status));
    assert.equal(parsed.mode, 'provider');
    assert.equal(parsed.provider, 'brightdata');
    assert.equal(parsed.credentialsConfigured, false);
  } finally {
    await client.close();
  }
});
