import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApifyAdapter,
  BrightDataAdapter,
  CustomAdapter,
  FirecrawlAdapter,
  LocalAdapter,
} from '../dist/adapters/index.js';
import {
  BYOK_COMPARISON_GUIDE_URL,
  getRedactedStatus,
  loadConfigFromEnv,
  parseConfig,
  redactSecrets,
} from '../dist/config.js';
import { ShopIntelService } from '../dist/service.js';
import { type HttpResponseLike, ShopIntelError } from '../dist/types.js';

function makeResponse(
  body: string | unknown,
  init: { status?: number; statusText?: string } = {},
): HttpResponseLike {
  const status = init.status ?? 200;
  const statusText = init.statusText ?? (status >= 200 && status < 300 ? 'OK' : 'Error');
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    async text() {
      return textBody;
    },
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    },
  };
}

test('config validation fails fast on invalid values and redacts secrets cleanly', () => {
  assert.throws(
    () => loadConfigFromEnv({ SHOPINTEL_MODE: 'cloud' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
  assert.throws(
    () => loadConfigFromEnv({ SHOPINTEL_PROVIDER: 'unknown' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
  assert.throws(
    () => loadConfigFromEnv({ SHOPINTEL_REQUEST_DELAY_MS: '-5' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
  assert.throws(
    () => loadConfigFromEnv({ SHOPINTEL_TIMEOUT_MS: '0' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );

  // Non-crashing getRedactedStatus when mode=provider or mode=custom lacks keys/endpoint
  const missingProviderCreds = loadConfigFromEnv({
    SHOPINTEL_MODE: 'provider',
    SHOPINTEL_PROVIDER: 'firecrawl',
  });
  const providerStatus = getRedactedStatus(missingProviderCreds);
  assert.equal(providerStatus.mode, 'provider');
  assert.equal(providerStatus.provider, 'firecrawl');
  assert.equal(providerStatus.credentialsConfigured, false);

  const missingCustomEndpoint = loadConfigFromEnv({
    SHOPINTEL_MODE: 'custom',
  });
  const customStatus = getRedactedStatus(missingCustomEndpoint);
  assert.equal(customStatus.mode, 'custom');
  assert.equal(customStatus.endpointConfigured, false);

  // Secret redaction
  const cfg = parseConfig({
    mode: 'provider',
    provider: 'firecrawl',
    firecrawlApiKey: 'fc-super-secret-123',
    brightdataApiToken: 'bd-secret-456',
    apifyToken: 'apify_api_secret_789',
    customToken: 'cust-secret-000',
  });
  const redacted = redactSecrets(
    'Failed with fc-super-secret-123 and Bearer bd-secret-456 and ?token=apify_api_secret_789',
    cfg,
  );
  assert.ok(!redacted.includes('fc-super-secret-123'));
  assert.ok(!redacted.includes('bd-secret-456'));
  assert.ok(!redacted.includes('apify_api_secret_789'));
  assert.ok(!JSON.stringify(getRedactedStatus(cfg)).includes('fc-super-secret-123'));
});

test('LocalAdapter serializes concurrent calls with requestDelayMs, supports Playwright and fetch fallback', async () => {
  const sleepCalls: number[] = [];
  const callOrder: string[] = [];
  let seenSignal: AbortSignal | undefined;

  const adapter = new LocalAdapter(
    parseConfig({
      mode: 'local',
      localEngine: 'fetch',
      requestDelayMs: 2500,
      timeoutMs: 12000,
    }),
    {
      now: () => new Date('2026-12-13T10:00:00Z'),
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      fetchImpl: async (url, init) => {
        seenSignal = init?.signal ?? undefined;
        callOrder.push(String(url));
        return makeResponse('<h1 id="productTitle">Item</h1>');
      },
    },
  );

  const [a, b] = await Promise.all([
    adapter.extract({
      url: 'https://www.amazon.com/dp/B000000001',
      asin: 'B000000001',
      marketplace: 'US',
      task: 'specs',
    }),
    adapter.extract({
      url: 'https://www.amazon.com/dp/B000000002',
      asin: 'B000000002',
      marketplace: 'US',
      task: 'specs',
    }),
  ]);

  assert.equal(a.engineUsed, 'fetch');
  assert.equal(b.engineUsed, 'fetch');
  assert.deepEqual(callOrder, [
    'https://www.amazon.com/dp/B000000001',
    'https://www.amazon.com/dp/B000000002',
  ]);
  assert.deepEqual(sleepCalls, [2500]);
  assert.ok(seenSignal instanceof AbortSignal);

  // Playwright runner path
  const pwAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'playwright', playwrightHeadless: false }),
    {
      playwrightRunner: {
        async fetchHtml(url, opts) {
          assert.equal(opts.headless, false);
          assert.equal(url, 'https://www.amazon.com/dp/B09XS7JWHH');
          return '<h1 id="productTitle">Playwright Result</h1>';
        },
      },
    },
  );
  const pwRes = await pwAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(pwRes.engineUsed, 'playwright');
});

test('LocalAdapter maps CAPTCHA, 429/503, and TimeoutError properly', async () => {
  const captchaAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'fetch' }),
    {
      fetchImpl: async () =>
        makeResponse('<html><title>Robot Check</title><p>Enter the characters you see below</p></html>'),
    },
  );
  await assert.rejects(
    () =>
      captchaAdapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) =>
      err instanceof ShopIntelError &&
      err.code === 'BLOCKED_OR_CAPTCHA' &&
      err.message.includes('SHOPINTEL_REQUEST_DELAY_MS') &&
      err.message.includes(BYOK_COMPARISON_GUIDE_URL),
  );

  for (const status of [403, 429, 503] as const) {
    const throttledAdapter = new LocalAdapter(
      parseConfig({ mode: 'local', localEngine: 'fetch' }),
      {
        fetchImpl: async () => makeResponse('Blocked or throttled', { status }),
      },
    );
    await assert.rejects(
      () =>
        throttledAdapter.extract({
          url: 'https://www.amazon.com/dp/B09XS7JWHH',
          asin: 'B09XS7JWHH',
          marketplace: 'US',
          task: 'specs',
        }),
      (err: unknown) =>
        err instanceof ShopIntelError &&
        err.code === 'BLOCKED_OR_CAPTCHA' &&
        err.statusCode === status &&
        err.message.includes(BYOK_COMPARISON_GUIDE_URL),
    );
  }

  const http500Adapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'fetch' }),
    {
      fetchImpl: async () => makeResponse('Internal Server Error', { status: 500 }),
    },
  );
  await assert.rejects(
    () =>
      http500Adapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) =>
      err instanceof ShopIntelError &&
      err.code === 'UPSTREAM_ERROR' &&
      err.message.includes(BYOK_COMPARISON_GUIDE_URL),
  );

  const pwCaptchaAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'playwright' }),
    {
      playwrightRunner: {
        async fetchHtml() {
          return '<html><title>Robot Check</title><p>Sorry, we just need to make sure you\'re not a robot</p></html>';
        },
      },
    },
  );
  await assert.rejects(
    () =>
      pwCaptchaAdapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) =>
      err instanceof ShopIntelError &&
      err.code === 'BLOCKED_OR_CAPTCHA' &&
      err.message.includes(BYOK_COMPARISON_GUIDE_URL),
  );

  const pwFailAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'playwright' }),
    {
      playwrightRunner: {
        async fetchHtml() {
          throw new Error('Browser context crashed');
        },
      },
    },
  );
  await assert.rejects(
    () =>
      pwFailAdapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) =>
      err instanceof ShopIntelError &&
      err.code === 'UPSTREAM_ERROR' &&
      err.message.includes(BYOK_COMPARISON_GUIDE_URL),
  );

  const timeoutAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'fetch', timeoutMs: 500 }),
    {
      fetchImpl: async () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      },
    },
  );
  await assert.rejects(
    () =>
      timeoutAdapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'TIMEOUT',
  );

  const pwTimeoutAdapter = new LocalAdapter(
    parseConfig({ mode: 'local', localEngine: 'playwright', timeoutMs: 500 }),
    {
      playwrightRunner: {
        async fetchHtml() {
          const err = new Error('Navigation timeout of 500ms exceeded');
          err.name = 'TimeoutError';
          throw err;
        },
      },
    },
  );
  await assert.rejects(
    () =>
      pwTimeoutAdapter.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'TIMEOUT',
  );
});

test('CustomAdapter, FirecrawlAdapter, BrightDataAdapter, and ApifyAdapter obey strict BYOK HTTP contracts', async () => {
  // Custom
  const badCustom = new CustomAdapter(
    parseConfig({ mode: 'custom', customEndpoint: 'http://insecure.example.com/relay' }),
  );
  await assert.rejects(
    () =>
      badCustom.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );

  const customAdapter = new CustomAdapter(
    parseConfig({
      mode: 'custom',
      customEndpoint: 'http://127.0.0.1:8787/extract',
      customToken: 'custom-secret-tok',
    }),
    {
      fetchImpl: async (input, init) => {
        assert.equal(String(input), 'http://127.0.0.1:8787/extract');
        assert.equal(init?.method, 'POST');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer custom-secret-tok');
        assert.ok(init?.signal instanceof AbortSignal);
        return makeResponse({ html: '<h1 id="productTitle">Custom Relay Item</h1>' });
      },
    },
  );
  const customOut = await customAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(customOut.engineUsed, 'custom');
  assert.ok(customOut.html?.includes('Custom Relay Item'));

  // Firecrawl
  const missingFc = new FirecrawlAdapter(
    parseConfig({ mode: 'provider', provider: 'firecrawl' }),
  );
  await assert.rejects(
    () =>
      missingFc.extract({
        url: 'https://www.amazon.com/dp/B09XS7JWHH',
        asin: 'B09XS7JWHH',
        marketplace: 'US',
        task: 'specs',
      }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'MISSING_CREDENTIALS',
  );

  const fcAdapter = new FirecrawlAdapter(
    parseConfig({
      mode: 'provider',
      provider: 'firecrawl',
      firecrawlApiKey: 'fc-secret-key',
    }),
    {
      fetchImpl: async (input, init) => {
        assert.equal(String(input), 'https://api.firecrawl.dev/v1/scrape');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer fc-secret-key');
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.formats, ['html', 'markdown']);
        return makeResponse({
          success: true,
          data: {
            rawHtml: '<h1 id="productTitle">Firecrawl Item</h1>',
            markdown: '# Firecrawl Item',
          },
        });
      },
    },
  );
  const fcOut = await fcAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(fcOut.engineUsed, 'firecrawl');
  assert.equal(fcOut.markdown, '# Firecrawl Item');

  // Bright Data
  const bdAdapter = new BrightDataAdapter(
    parseConfig({
      mode: 'provider',
      provider: 'brightdata',
      brightdataApiToken: 'bd-secret-tok',
      brightdataZone: 'custom_zone',
    }),
    {
      fetchImpl: async (input, init) => {
        assert.equal(String(input), 'https://api.brightdata.com/request');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer bd-secret-tok');
        const body = JSON.parse(String(init?.body));
        assert.equal(body.zone, 'custom_zone');
        assert.equal(body.format, 'raw');
        return makeResponse('<h1 id="productTitle">BrightData Item</h1>');
      },
    },
  );
  const bdOut = await bdAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(bdOut.engineUsed, 'brightdata');
  assert.ok(bdOut.html?.includes('BrightData Item'));

  // Apify (token in Authorization header, NEVER in URL query string)
  const apifyAdapter = new ApifyAdapter(
    parseConfig({
      mode: 'provider',
      provider: 'apify',
      apifyToken: 'apify_api_secret_tok',
    }),
    {
      fetchImpl: async (input, init) => {
        const urlStr = String(input);
        assert.ok(urlStr.startsWith('https://api.apify.com/v2/acts/'));
        assert.ok(!urlStr.includes('apify_api_secret_tok'));
        assert.ok(!urlStr.includes('token='));
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer apify_api_secret_tok');
        return makeResponse([
          {
            title: 'Apify Product',
            brand: 'ApifyBrand',
            price: { value: 49.99, currency: 'USD' },
          },
        ]);
      },
    },
  );
  const apifyOut = await apifyAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(apifyOut.engineUsed, 'apify');
  assert.equal(apifyOut.structured?.title, 'Apify Product');
});

test('ShopIntelService handles sequential BSR batch resilience and redacted BYOK status probes', async () => {
  const visitedUrls: string[] = [];
  const service = new ShopIntelService(
    parseConfig({
      mode: 'local',
      localEngine: 'fetch',
      requestDelayMs: 0,
    }),
    {
      fetchImpl: async (input) => {
        const url = String(input);
        visitedUrls.push(url);
        if (url.includes('B000000002')) {
          return makeResponse('Service Unavailable', { status: 503 });
        }
        return makeResponse(
          `<h1 id="productTitle">Item ${url.slice(-10)}</h1>
           <div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">$19.99</span></span></div>
           <div id="SalesRank">#10 in Gadgets</div>`,
        );
      },
    },
  );

  const snapshot = await service.getBsrSnapshot(
    ['B000000001', 'B000000002', 'invalid-asin', 'B000000003'],
    'US',
  );
  assert.equal(snapshot.items.length, 4);
  assert.equal(snapshot.items[0].asin, 'B000000001');
  assert.equal(snapshot.items[0].bsr[0].rank, 10);
  assert.equal(snapshot.items[0].error, undefined);

  assert.equal(snapshot.items[1].asin, 'B000000002');
  assert.ok(snapshot.items[1].error?.includes('503'));
  assert.ok(snapshot.items[1].error?.includes(BYOK_COMPARISON_GUIDE_URL));

  assert.equal(snapshot.items[2].asin, 'INVALID-ASIN');
  assert.ok(snapshot.items[2].error?.includes('Invalid target'));

  assert.equal(snapshot.items[3].asin, 'B000000003');
  assert.equal(snapshot.items[3].bsr[0].rank, 10);

  // Batch limit (>20 ASINs) surfaces comparison guide hint
  const tooManyAsins = Array.from({ length: 21 }, (_, idx) => `B0000000${String(idx).padStart(2, '0')}`);
  await assert.rejects(
    () => service.getBsrSnapshot(tooManyAsins, 'US'),
    (err: unknown) =>
      err instanceof ShopIntelError &&
      err.code === 'INVALID_TARGET' &&
      err.message.includes('20') &&
      err.message.includes(BYOK_COMPARISON_GUIDE_URL),
  );

  // Local mode getByokStatus includes comparison guide when no BYOK provider key is configured
  const localStatus = await service.getByokStatus();
  assert.equal(localStatus.mode, 'local');
  assert.ok(localStatus.guidance?.includes(BYOK_COMPARISON_GUIDE_URL));

  // Configured provider mode omits local upgrade guidance (zero nag)
  const configuredProviderStatus = getRedactedStatus(
    parseConfig({
      mode: 'provider',
      provider: 'firecrawl',
      firecrawlApiKey: 'fc-configured-123',
    }),
  );
  assert.equal(configuredProviderStatus.credentialsConfigured, true);
  assert.equal(configuredProviderStatus.guidance, undefined);

  // BYOK probe failure catches missing credentials and redacts secrets
  const unconfiguredService = new ShopIntelService(
    parseConfig({
      mode: 'provider',
      provider: 'firecrawl',
    }),
  );
  const statusWithProbe = await unconfiguredService.getByokStatus({
    probeAsinOrUrl: 'B09XS7JWHH',
  });
  assert.equal(statusWithProbe.credentialsConfigured, false);
  assert.deepEqual(statusWithProbe.probe, {
    ok: false,
    error: 'FIRECRAWL_API_KEY is required when SHOPINTEL_PROVIDER=firecrawl.',
  });
});
