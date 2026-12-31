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
        assert.equal(String(input), 'https://api.firecrawl.dev/v2/scrape');
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer fc-secret-key');
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body.formats, ['rawHtml', 'markdown']);
        return makeResponse({
          success: true,
          data: {
            rawHtml: '<h1 id="productTitle">Firecrawl Item</h1><table id="productDetails_detailBullets_sections1"><tr><th>Best Sellers Rank</th><td>#15 in Electronics</td></tr></table>',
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
  assert.ok(fcOut.html?.includes('#15 in Electronics'));

  // Bright Data (explicit BRIGHTDATA_ZONE routes to Web Unlocker)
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

  // Apify (token in Authorization header, NEVER in URL query string; default junglee~Amazon-crawler)
  const apifyAdapter = new ApifyAdapter(
    parseConfig({
      mode: 'provider',
      provider: 'apify',
      apifyToken: 'apify_api_secret_tok',
    }),
    {
      fetchImpl: async (input, init) => {
        const urlStr = String(input);
        const parsedUrl = new URL(urlStr);
        assert.ok(
          urlStr.startsWith(
            'https://api.apify.com/v2/acts/junglee~Amazon-crawler/run-sync-get-dataset-items',
          ),
        );
        assert.ok(!urlStr.includes('apify_api_secret_tok'));
        assert.ok(!urlStr.includes('token='));
        assert.equal(parsedUrl.searchParams.get('timeout'), '60');
        assert.equal(parsedUrl.searchParams.has('maxTotalChargeUsd'), false);
        assert.equal(parsedUrl.searchParams.has('memory'), false);
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer apify_api_secret_tok');
        const body = JSON.parse(String(init?.body));
        assert.deepEqual(body, {
          categoryOrProductUrls: [{ url: 'https://www.amazon.com/dp/B09XS7JWHH' }],
          maxItemsPerStartUrl: 1,
        });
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

test('1-env-var auto-detection, env var aliases, explicit local override, multi-key priority, and default timeouts', () => {
  // Empty env defaults to local with 20s timeout
  const emptyCfg = loadConfigFromEnv({});
  assert.equal(emptyCfg.mode, 'local');
  assert.equal(emptyCfg.provider, undefined);
  assert.equal(emptyCfg.autoDetected, undefined);
  assert.equal(emptyCfg.timeoutMs, 20000);

  // 1-env-var Bright Data via BRIGHTDATA_API_KEY alias -> auto provider=brightdata, datasets mode, 60s timeout
  const bdAliasCfg = loadConfigFromEnv({ BRIGHTDATA_API_KEY: 'bd-alias-key' });
  assert.equal(bdAliasCfg.mode, 'provider');
  assert.equal(bdAliasCfg.provider, 'brightdata');
  assert.equal(bdAliasCfg.brightdataApiToken, 'bd-alias-key');
  assert.equal(bdAliasCfg.brightdataZone, undefined);
  assert.equal(bdAliasCfg.autoDetected, true);
  assert.equal(bdAliasCfg.timeoutMs, 60000);
  const bdStatus = getRedactedStatus(bdAliasCfg);
  assert.equal(bdStatus.autoDetected, true);
  assert.equal(bdStatus.brightdataApiMode, 'datasets');
  assert.equal(bdStatus.credentialsConfigured, true);
  assert.ok(bdStatus.guidance?.includes('SHOPINTEL_PROVIDER'));

  // Alias precedence: BRIGHTDATA_API_TOKEN wins over BRIGHTDATA_API_KEY
  const bdPrecedence = loadConfigFromEnv({
    BRIGHTDATA_API_TOKEN: 'bd-primary',
    BRIGHTDATA_API_KEY: 'bd-secondary',
  });
  assert.equal(bdPrecedence.brightdataApiToken, 'bd-primary');

  // 1-env-var Apify via APIFY_API_TOKEN alias -> auto provider=apify, 60s timeout
  const apifyAliasCfg = loadConfigFromEnv({ APIFY_API_TOKEN: 'apify-alias-tok' });
  assert.equal(apifyAliasCfg.mode, 'provider');
  assert.equal(apifyAliasCfg.provider, 'apify');
  assert.equal(apifyAliasCfg.apifyToken, 'apify-alias-tok');
  assert.equal(apifyAliasCfg.autoDetected, true);
  assert.equal(apifyAliasCfg.timeoutMs, 60000);

  // Alias precedence: APIFY_TOKEN wins over APIFY_API_TOKEN
  const apifyPrecedence = loadConfigFromEnv({
    APIFY_TOKEN: 'apify-primary',
    APIFY_API_TOKEN: 'apify-secondary',
  });
  assert.equal(apifyPrecedence.apifyToken, 'apify-primary');

  // 1-env-var Firecrawl -> auto provider=firecrawl, 45s timeout
  const fcCfg = loadConfigFromEnv({ FIRECRAWL_API_KEY: 'fc-solo-key' });
  assert.equal(fcCfg.mode, 'provider');
  assert.equal(fcCfg.provider, 'firecrawl');
  assert.equal(fcCfg.autoDetected, true);
  assert.equal(fcCfg.timeoutMs, 45000);

  // Explicit SHOPINTEL_PROVIDER without SHOPINTEL_MODE -> auto mode=provider
  const providerOnly = loadConfigFromEnv({ SHOPINTEL_PROVIDER: 'apify' });
  assert.equal(providerOnly.mode, 'provider');
  assert.equal(providerOnly.provider, 'apify');
  assert.equal(providerOnly.autoDetected, true);

  // Explicit SHOPINTEL_API_ENDPOINT without SHOPINTEL_MODE -> auto mode=custom
  const endpointOnly = loadConfigFromEnv({
    SHOPINTEL_API_ENDPOINT: 'https://relay.example.com/scrape',
  });
  assert.equal(endpointOnly.mode, 'custom');
  assert.equal(endpointOnly.autoDetected, true);
  assert.equal(endpointOnly.timeoutMs, 20000);

  // Multi-key deterministic priority: brightdata > apify > firecrawl
  const multiAll = loadConfigFromEnv({
    FIRECRAWL_API_KEY: 'fc-1',
    APIFY_API_TOKEN: 'ap-1',
    BRIGHTDATA_API_KEY: 'bd-1',
  });
  assert.equal(multiAll.mode, 'provider');
  assert.equal(multiAll.provider, 'brightdata');
  assert.equal(multiAll.autoDetected, true);
  const multiStatus = getRedactedStatus(multiAll);
  assert.equal(multiStatus.autoDetected, true);
  assert.ok(multiStatus.guidance?.includes('brightdata > apify > firecrawl'));
  assert.ok(multiStatus.guidance?.includes('SHOPINTEL_PROVIDER'));

  const multiApifyFc = loadConfigFromEnv({
    FIRECRAWL_API_KEY: 'fc-1',
    APIFY_API_TOKEN: 'ap-1',
  });
  assert.equal(multiApifyFc.provider, 'apify');

  // Explicit SHOPINTEL_PROVIDER overrides multi-key priority
  const multiOverride = loadConfigFromEnv({
    BRIGHTDATA_API_KEY: 'bd-1',
    FIRECRAWL_API_KEY: 'fc-1',
    SHOPINTEL_PROVIDER: 'firecrawl',
  });
  assert.equal(multiOverride.mode, 'provider');
  assert.equal(multiOverride.provider, 'firecrawl');
  assert.equal(multiOverride.timeoutMs, 45000);

  // Explicit SHOPINTEL_MODE=local ALWAYS overrides BYOK keys present in shell
  const forcedLocal = loadConfigFromEnv({
    SHOPINTEL_MODE: 'local',
    BRIGHTDATA_API_KEY: 'bd-1',
    APIFY_API_TOKEN: 'ap-1',
    FIRECRAWL_API_KEY: 'fc-1',
  });
  assert.equal(forcedLocal.mode, 'local');
  assert.equal(forcedLocal.autoDetected, undefined);
  assert.equal(forcedLocal.timeoutMs, 20000);

  // Explicit SHOPINTEL_TIMEOUT_MS overrides provider default timeout
  const customTimeout = loadConfigFromEnv({
    BRIGHTDATA_API_KEY: 'bd-1',
    SHOPINTEL_TIMEOUT_MS: '12345',
  });
  assert.equal(customTimeout.timeoutMs, 12345);

  // ShopIntelService preserves autoDetected flag when constructed with loadConfigFromEnv()
  const svc = new ShopIntelService(bdAliasCfg);
  assert.equal(svc.config.autoDetected, true);

  // Invalid BRIGHTDATA_API_MODE / APIFY guardrails fail fast
  assert.throws(
    () => loadConfigFromEnv({ BRIGHTDATA_API_MODE: 'invalid' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
  assert.throws(
    () => loadConfigFromEnv({ APIFY_MAX_TOTAL_CHARGE_USD: '0' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
  assert.throws(
    () => loadConfigFromEnv({ APIFY_MEMORY_MB: '-256' }),
    (err: unknown) => err instanceof ShopIntelError && err.code === 'INVALID_CONFIG',
  );
});

test('BrightDataAdapter routes to Datasets v3 (sync 200 & async 202 polling) when zone unset, and Web Unlocker when zone set', async () => {
  const sampleBdAmazonItem = {
    asin: 'B09XS7JWHH',
    title: 'Sony WH-1000XM5 Wireless Headphones',
    brand: 'Sony',
    final_price: 298.0,
    initial_price: 399.99,
    currency: 'USD',
    rating: 4.6,
    reviews_count: 15240,
    bs_rank: 3,
    root_bs_rank: 42,
    categories: ['Electronics', 'Headphones', 'Over-Ear Headphones'],
    categories_with_bsr: [
      { category: 'Electronics', rank: 42 },
      { category: 'Over-Ear Headphones', rank: 3 },
    ],
    availability: 'In Stock',
    buybox_seller: 'Amazon.com',
    image_url: 'https://images.example.com/wh1000xm5.jpg',
    description: 'Industry-leading noise cancellation.',
    features: ['30-hour battery life', 'Multipoint Bluetooth connection'],
    top_review: 'Super quiet on flights and very light.',
  };

  // 1. Sync HTTP 200 Amazon Products dataset (no BRIGHTDATA_ZONE)
  const syncService = new ShopIntelService(
    loadConfigFromEnv({ BRIGHTDATA_API_KEY: 'bd-sync-key' }),
    {
      fetchImpl: async (input, init) => {
        const url = String(input);
        assert.equal(
          url,
          'https://api.brightdata.com/datasets/v3/scrape?dataset_id=gd_l7q7dkf244hwjntr0&notify=false&include_errors=true',
        );
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers.Authorization, 'Bearer bd-sync-key');
        assert.deepEqual(JSON.parse(String(init?.body)), {
          input: [{ url: 'https://www.amazon.com/dp/B09XS7JWHH' }],
        });
        return makeResponse([sampleBdAmazonItem], { status: 200 });
      },
    },
  );

  const specs = await syncService.getProductSpecs('B09XS7JWHH', 'US');
  assert.equal(specs.title, 'Sony WH-1000XM5 Wireless Headphones');
  assert.equal(specs.brand, 'Sony');
  assert.equal(specs.fulfillment, 'Amazon');
  assert.deepEqual(specs.categoryPath, ['Electronics', 'Headphones', 'Over-Ear Headphones']);
  assert.deepEqual(specs.bulletPoints, ['30-hour battery life', 'Multipoint Bluetooth connection']);
  assert.equal(specs.specs['Image URL'], 'https://images.example.com/wh1000xm5.jpg');
  assert.equal(specs.specs.Description, 'Industry-leading noise cancellation.');

  const pricing = await syncService.getLivePricing('B09XS7JWHH', 'US');
  assert.equal(pricing.buyBoxPrice, 298);
  assert.equal(pricing.listPrice, 399.99);
  assert.equal(pricing.currency, 'USD');
  assert.equal(pricing.inStock, true);
  assert.equal(pricing.stockText, 'In Stock');

  const bsr = await syncService.getBsrSnapshot('B09XS7JWHH', 'US');
  assert.equal(bsr.items[0].bsr.length, 2);
  assert.deepEqual(bsr.items[0].bsr[0], { category: 'Electronics', rank: 42 });
  assert.deepEqual(bsr.items[0].bsr[1], { category: 'Over-Ear Headphones', rank: 3 });

  const reviews = await syncService.getReviewSentiment('B09XS7JWHH', 'US');
  assert.equal(reviews.averageRating, 4.6);
  assert.equal(reviews.reviewCount, 15240);
  assert.equal(reviews.sampleReviews.length, 1);

  // 2. Async HTTP 202 polling (progress -> running -> ready -> snapshot)
  const pollCalls: string[] = [];
  const sleepCalls: number[] = [];
  let progressCount = 0;
  const asyncAdapter = new BrightDataAdapter(
    loadConfigFromEnv({ BRIGHTDATA_API_KEY: 'bd-async-key' }),
    {
      now: () => new Date('2026-12-31T00:00:00Z'),
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      fetchImpl: async (input) => {
        const url = String(input);
        pollCalls.push(url);
        if (url.includes('/datasets/v3/scrape')) {
          return makeResponse({ snapshot_id: 's_abc123' }, { status: 202 });
        }
        if (url.includes('/datasets/v3/progress/s_abc123')) {
          progressCount += 1;
          return makeResponse({ status: progressCount < 2 ? 'running' : 'ready' }, { status: 200 });
        }
        if (url.includes('/datasets/v3/snapshot/s_abc123?format=json')) {
          return makeResponse(JSON.stringify(sampleBdAmazonItem) + '\n', { status: 200 });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    },
  );
  const asyncPayload = await asyncAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(asyncPayload.engineUsed, 'brightdata');
  assert.equal(asyncPayload.structured?.title, 'Sony WH-1000XM5 Wireless Headphones');
  assert.equal(sleepCalls.length, 1);
  assert.equal(pollCalls.length, 4);

  // 3. Non-Amazon URL uses Fetch API dataset gd_m6gjtfmeh43we6cqc with limit_per_input: null
  const fetchDatasetAdapter = new BrightDataAdapter(
    loadConfigFromEnv({ BRIGHTDATA_API_KEY: 'bd-fetch-key' }),
    {
      fetchImpl: async (input, init) => {
        assert.equal(
          String(input),
          'https://api.brightdata.com/datasets/v3/scrape?dataset_id=gd_m6gjtfmeh43we6cqc&notify=false&include_errors=true',
        );
        assert.deepEqual(JSON.parse(String(init?.body)), {
          input: [{ url: 'https://shop.example.com/products/widget' }],
          limit_per_input: null,
        });
        return makeResponse([{ html: '<h1>Example Widget</h1>', markdown: '# Example Widget' }]);
      },
    },
  );
  const fetchDatasetOut = await fetchDatasetAdapter.extract({
    url: 'https://shop.example.com/products/widget',
    asin: 'widget',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(fetchDatasetOut.html, '<h1>Example Widget</h1>');
  assert.equal(fetchDatasetOut.markdown, '# Example Widget');

  // 4. BRIGHTDATA_API_MODE=datasets overrides an explicit BRIGHTDATA_ZONE
  const forcedDatasetsAdapter = new BrightDataAdapter(
    loadConfigFromEnv({
      BRIGHTDATA_API_KEY: 'bd-key',
      BRIGHTDATA_ZONE: 'my_unlocker',
      BRIGHTDATA_API_MODE: 'datasets',
      BRIGHTDATA_DATASET_ID: 'gd_custom_123',
    }),
    {
      fetchImpl: async (input) => {
        assert.ok(String(input).includes('dataset_id=gd_custom_123'));
        return makeResponse([{ title: 'Custom Dataset Item' }]);
      },
    },
  );
  const forcedOut = await forcedDatasetsAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(forcedOut.structured?.title, 'Custom Dataset Item');
});

test('ApifyAdapter forwards guardrails (timeout, maxTotalChargeUsd, memory) and supports custom actors', async () => {
  const guardedAdapter = new ApifyAdapter(
    loadConfigFromEnv({
      APIFY_API_TOKEN: 'apify-guard-tok',
      APIFY_MAX_TOTAL_CHARGE_USD: '0.05',
      APIFY_MEMORY_MB: '1024',
    }),
    {
      fetchImpl: async (input, init) => {
        const parsedUrl = new URL(String(input));
        assert.equal(
          parsedUrl.pathname,
          '/v2/acts/junglee~Amazon-crawler/run-sync-get-dataset-items',
        );
        assert.equal(parsedUrl.searchParams.get('timeout'), '60');
        assert.equal(parsedUrl.searchParams.get('maxTotalChargeUsd'), '0.05');
        assert.equal(parsedUrl.searchParams.get('memory'), '1024');
        assert.deepEqual(JSON.parse(String(init?.body)), {
          categoryOrProductUrls: [{ url: 'https://www.amazon.com/dp/B09XS7JWHH' }],
          maxItemsPerStartUrl: 1,
        });
        return makeResponse([
          {
            title: 'Guarded Apify Headphones',
            brand: 'Sony',
            price: { value: 299.99, currency: '$' },
            stars: 4.7,
            reviewsCount: 9800,
            breadCrumbs: 'Electronics > Headphones > Over-Ear Headphones',
            bestSellersRank: [{ category: 'Electronics', rank: 25 }],
            inStock: true,
            thumbnailImage: 'https://images.example.com/thumb.jpg',
          },
        ]);
      },
    },
  );

  const out = await guardedAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(out.structured?.title, 'Guarded Apify Headphones');

  // Custom actor preserves legacy urls/asins/marketplace payload
  const customActorAdapter = new ApifyAdapter(
    loadConfigFromEnv({
      APIFY_TOKEN: 'apify-custom-tok',
      APIFY_ACTOR_ID: 'acme~custom-amazon-actor',
      SHOPINTEL_TIMEOUT_MS: '35000',
    }),
    {
      fetchImpl: async (input, init) => {
        const parsedUrl = new URL(String(input));
        assert.equal(
          parsedUrl.pathname,
          '/v2/acts/acme~custom-amazon-actor/run-sync-get-dataset-items',
        );
        assert.equal(parsedUrl.searchParams.get('timeout'), '35');
        assert.deepEqual(JSON.parse(String(init?.body)), {
          urls: [{ url: 'https://www.amazon.com/dp/B09XS7JWHH' }],
          asins: ['B09XS7JWHH'],
          marketplace: 'US',
        });
        return makeResponse([{ title: 'Custom Actor Product' }]);
      },
    },
  );
  const customOut = await customActorAdapter.extract({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    asin: 'B09XS7JWHH',
    marketplace: 'US',
    task: 'specs',
  });
  assert.equal(customOut.structured?.title, 'Custom Actor Product');
});
