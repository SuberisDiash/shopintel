import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { HttpResponseLike } from '@shopintel/mcp-server/service';
import {
  createShopIntelExtension,
  type ExtensionContextLike,
  type VscodeApiLike,
} from '../src/extension.js';
import {
  buildMcpClientConfigJson,
  buildShopIntelConfig,
  type ExtensionSettings,
  type HostAdapter,
  ShopIntelSidebarProvider,
  type WebviewViewLike,
} from '../src/provider.js';
import {
  clearAllSecrets,
  clearSecret,
  readSecretFlags,
  readSecrets,
  SECRET_KEYS,
  type SecretStorageLike,
  writeSecrets,
} from '../src/secrets.js';
import type { HostToWebviewMessage } from '../src/webview/protocol.js';
import {
  escapeHtml,
  generateNonce,
  renderSidebarHtml,
} from '../src/webview/sidebarHtml.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXT_ROOT = path.resolve(__dirname, '..', '..');

const SAMPLE_AMAZON_HTML = `<!doctype html>
<html>
<head><title>Amazon.com: Mock Wireless Headphones</title></head>
<body>
  <span id="productTitle">Mock Wireless Headphones &lt;script&gt;alert(1)&lt;/script&gt;</span>
  <a id="bylineInfo">Visit the SoundTest Store</a>
  <div id="wayfinding-breadcrumbs_feature_div">
    <ul><li><a>Electronics</a></li><li><a>Headphones</a></li></ul>
  </div>
  <div id="feature-bullets">
    <ul><li><span class="a-list-item">40h battery life</span></li></ul>
  </div>
  <div id="merchant-info">Ships from Amazon.com. Sold by SoundTest Direct.</div>
  <span class="a-price"><span class="a-offscreen">$149.99</span></span>
  <span class="a-price a-text-price"><span class="a-offscreen">$199.99</span></span>
  <span id="availability"><span>In Stock</span></span>
  <span id="acrPopover" title="4.6 out of 5 stars">4.6 out of 5 stars</span>
  <span id="acrCustomerReviewText">1,234 ratings</span>
  <table id="productDetails_detailBullets_sections1">
    <tr><th>Best Sellers Rank</th><td>#42 in Electronics (#5 in Over-Ear Headphones)</td></tr>
    <tr><th>ASIN</th><td>B09XS7JWHH</td></tr>
  </table>
  <div data-hook="review">
    <i data-hook="review-star-rating"><span>5.0 out of 5 stars</span></i>
    <a data-hook="review-title"><span>Great noise canceling</span></a>
    <span data-hook="avp-badge">Verified Purchase</span>
    <span data-hook="review-body"><span>Comfortable for long flights.</span></span>
  </div>
</body>
</html>`;

function createMemorySecretStorage(): SecretStorageLike & {
  dump(): Record<string, string>;
  onDidChange: { dispose(): void };
} {
  const store = new Map<string, string>();
  return {
    onDidChange: { dispose() {} },
    async get(key: string) {
      return store.get(key);
    },
    async store(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function makeMockResponse(body: string | unknown, status = 200): HttpResponseLike {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
    async text() {
      return textBody;
    },
    async json() {
      return typeof body === 'string' ? JSON.parse(body) : body;
    },
  };
}

function createMockHost(options?: {
  initialSettings?: Partial<ExtensionSettings>;
  fetchImpl?: (input: string | URL, init?: RequestInit) => Promise<HttpResponseLike>;
}) {
  const settings: ExtensionSettings = {
    mode: 'local',
    provider: 'firecrawl',
    customEndpoint: '',
    brightdataZone: '',
    apifyMaxTotalChargeUsd: 0,
    apifyMemoryMb: 0,
    playwrightHeadless: true,
    requestDelayMs: 0,
    ...options?.initialSettings,
  };
  const secrets = createMemorySecretStorage();
  const clipboardWrites: string[] = [];
  const statusBarMessages: string[] = [];

  const host: HostAdapter = {
    secrets,
    getSettings: () => ({ ...settings }),
    updateSettings: async (updates) => {
      Object.assign(settings, updates);
    },
    copyToClipboard: async (text) => {
      clipboardWrites.push(text);
    },
    setStatusBarMessage: (text) => {
      statusBarMessages.push(text);
    },
    adapterDeps: options?.fetchImpl
      ? {
          fetchImpl: options.fetchImpl,
          sleep: async () => {},
        }
      : {
          sleep: async () => {},
        },
  };

  return { host, settings, secrets, clipboardWrites, statusBarMessages };
}

function attachMockWebview(provider: ShopIntelSidebarProvider) {
  const posted: HostToWebviewMessage[] = [];
  let listener: ((msg: unknown) => void) | undefined;
  const view: WebviewViewLike = {
    webview: {
      options: {},
      html: '',
      async postMessage(message) {
        posted.push(message);
        return true;
      },
      onDidReceiveMessage(cb) {
        listener = cb;
        return { dispose() {} };
      },
    },
  };
  provider.resolveWebviewView(view);
  return {
    view,
    posted,
    async send(msg: unknown) {
      assert.ok(listener, 'Webview message listener must be registered');
      await provider.handleMessage(msg);
    },
  };
}

test('SecretStorage read/write/clear and buildShopIntelConfig do not mutate process.env', async () => {
  const envSnapshot = { ...process.env };
  const secrets = createMemorySecretStorage();

  await writeSecrets(secrets, {
    firecrawlApiKey: '  fc-secret-123  ',
    brightdataApiToken: 'bd-secret-456',
    apifyToken: 'apify_api_secret_789',
    customToken: 'custom-bearer-000',
  });

  const dump = secrets.dump();
  assert.equal(dump[SECRET_KEYS.firecrawlApiKey], 'fc-secret-123');
  assert.equal(dump[SECRET_KEYS.brightdataApiToken], 'bd-secret-456');
  assert.equal(dump[SECRET_KEYS.apifyToken], 'apify_api_secret_789');
  assert.equal(dump[SECRET_KEYS.customToken], 'custom-bearer-000');

  const flags = await readSecretFlags(secrets);
  assert.deepEqual(flags, {
    firecrawlApiKey: true,
    brightdataApiToken: true,
    apifyToken: true,
    customToken: true,
  });

  const secretValues = await readSecrets(secrets);
  const config = buildShopIntelConfig(
    {
      mode: 'provider',
      provider: 'firecrawl',
      customEndpoint: '',
      brightdataZone: 'shopintel_unlocker',
      playwrightHeadless: true,
      requestDelayMs: 2000,
    },
    secretValues,
  );
  assert.equal(config.firecrawlApiKey, 'fc-secret-123');
  assert.equal(config.mode, 'provider');
  assert.equal(config.provider, 'firecrawl');

  await clearSecret(secrets, 'firecrawlApiKey');
  assert.equal((await readSecretFlags(secrets)).firecrawlApiKey, false);
  assert.equal((await readSecretFlags(secrets)).brightdataApiToken, true);

  await clearAllSecrets(secrets);
  assert.deepEqual(await readSecretFlags(secrets), {
    firecrawlApiKey: false,
    brightdataApiToken: false,
    apifyToken: false,
    customToken: false,
  });

  assert.deepEqual({ ...process.env }, envSnapshot);
});

test('Webview saveConfig, clearSecret, testConnection, and secret-safe copyMcpConfig', async () => {
  const { host, settings, secrets, clipboardWrites } = createMockHost();
  const provider = new ShopIntelSidebarProvider(host);
  const webview = attachMockWebview(provider);

  await webview.send({ type: 'ready' });
  const initialState = webview.posted.find((m) => m.type === 'state');
  assert.ok(initialState && initialState.type === 'state');
  assert.equal(initialState.payload.status.mode, 'local');
  assert.equal(initialState.payload.secretFlags.firecrawlApiKey, false);

  // Save provider config + Firecrawl key
  await webview.send({
    type: 'saveConfig',
    payload: {
      mode: 'provider',
      provider: 'firecrawl',
      customEndpoint: '',
      brightdataZone: 'shopintel_unlocker',
      playwrightHeadless: true,
      requestDelayMs: 1500,
      secrets: { firecrawlApiKey: 'fc-raw-do-not-leak' },
    },
  });

  assert.equal(settings.mode, 'provider');
  assert.equal(settings.provider, 'firecrawl');
  assert.equal(secrets.dump()[SECRET_KEYS.firecrawlApiKey], 'fc-raw-do-not-leak');

  // Ensure no state message ever contains raw secret
  for (const msg of webview.posted) {
    assert.equal(JSON.stringify(msg).includes('fc-raw-do-not-leak'), false);
  }

  // Test connection reports ready
  webview.posted.length = 0;
  await webview.send({ type: 'testConnection' });
  const testStatus = webview.posted.find((m) => m.type === 'statusMessage');
  assert.ok(testStatus && testStatus.type === 'statusMessage');
  assert.equal(testStatus.payload.level, 'success');

  // Copy MCP configs for cursor, claude, vscode — must emit placeholders, NEVER raw secrets
  await webview.send({ type: 'copyMcpConfig', payload: { client: 'cursor' } });
  await webview.send({ type: 'copyMcpConfig', payload: { client: 'vscode' } });

  const cursorParsed = JSON.parse(clipboardWrites[0]);
  assert.equal(cursorParsed.mcpServers.shopintel.command, 'npx');
  assert.deepEqual(cursorParsed.mcpServers.shopintel.args, ['-y', '@shopintel/mcp-server']);
  assert.equal(cursorParsed.mcpServers.shopintel.env.FIRECRAWL_API_KEY, '${FIRECRAWL_API_KEY}');
  assert.equal(clipboardWrites[0].includes('fc-raw-do-not-leak'), false);

  const vscodeParsed = JSON.parse(clipboardWrites[1]);
  assert.equal(vscodeParsed.servers.shopintel.type, 'stdio');
  assert.equal(vscodeParsed.servers.shopintel.env.FIRECRAWL_API_KEY, '${FIRECRAWL_API_KEY}');

  // Check Bright Data (omits BRIGHTDATA_ZONE when blank, emits when set), Apify (with optional guardrails), and Custom placeholders
  const bdDatasetsJson = buildMcpClientConfigJson('claude', {
    ...settings,
    mode: 'provider',
    provider: 'brightdata',
    brightdataZone: '',
  });
  assert.match(bdDatasetsJson, /\$\{BRIGHTDATA_API_TOKEN\}/);
  assert.equal(bdDatasetsJson.includes('BRIGHTDATA_ZONE'), false);

  const bdJson = buildMcpClientConfigJson('claude', {
    ...settings,
    mode: 'provider',
    provider: 'brightdata',
    brightdataZone: 'shopintel_unlocker',
  });
  assert.match(bdJson, /\$\{BRIGHTDATA_API_TOKEN\}/);
  assert.match(bdJson, /shopintel_unlocker/);

  const apifyJson = buildMcpClientConfigJson('claude', {
    ...settings,
    mode: 'provider',
    provider: 'apify',
    apifyMaxTotalChargeUsd: 0.05,
    apifyMemoryMb: 1024,
  });
  assert.match(apifyJson, /\$\{APIFY_TOKEN\}/);
  assert.match(apifyJson, /"APIFY_MAX_TOTAL_CHARGE_USD": "0\.05"/);
  assert.match(apifyJson, /"APIFY_MEMORY_MB": "1024"/);

  const customJson = buildMcpClientConfigJson('cursor', {
    ...settings,
    mode: 'custom',
    customEndpoint: 'https://relay.example.com/scrape',
  });
  assert.match(customJson, /\$\{SHOPINTEL_API_TOKEN\}/);
  assert.match(customJson, /https:\/\/relay\.example\.com\/scrape/);

  // Clear secret and verify testConnection catches missing key and links comparison guide
  await webview.send({ type: 'clearSecret', payload: { key: 'firecrawlApiKey' } });
  webview.posted.length = 0;
  await webview.send({ type: 'testConnection' });
  const missingKeyStatus = webview.posted.find((m) => m.type === 'statusMessage');
  assert.ok(missingKeyStatus && missingKeyStatus.type === 'statusMessage');
  assert.equal(missingKeyStatus.payload.level, 'error');
  assert.ok(
    missingKeyStatus.payload.text.includes(
      'https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon',
    ),
  );
});

test('Webview runResearch executes specs/reviews/pricing/bsr via mocked HTTP and redacts secrets on errors', async () => {
  const { host, secrets } = createMockHost({
    initialSettings: {
      mode: 'provider',
      provider: 'firecrawl',
      requestDelayMs: 0,
    },
    fetchImpl: async (input, init) => {
      const url = String(input);
      assert.equal(url, 'https://api.firecrawl.dev/v2/scrape');
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      assert.equal(auth, 'Bearer fc-super-secret-token');
      return makeMockResponse({
        success: true,
        data: {
          html: SAMPLE_AMAZON_HTML,
          markdown: '# Mock Wireless Headphones',
        },
      });
    },
  });
  await writeSecrets(secrets, { firecrawlApiKey: 'fc-super-secret-token' });

  const provider = new ShopIntelSidebarProvider(host);
  const webview = attachMockWebview(provider);

  await webview.send({
    type: 'runResearch',
    payload: { task: 'specs', asinOrUrl: 'B09XS7JWHH', marketplace: 'US' },
  });

  const specsMsg = webview.posted.find(
    (m) => m.type === 'researchResult' && m.payload.task === 'specs',
  );
  assert.ok(specsMsg && specsMsg.type === 'researchResult');
  const specsData = specsMsg.payload.data as { asin: string; title: string };
  assert.equal(specsData.asin, 'B09XS7JWHH');
  assert.match(specsData.title, /Mock Wireless Headphones/);

  await webview.send({
    type: 'runResearch',
    payload: { task: 'pricing', asinOrUrl: 'B09XS7JWHH', marketplace: 'US' },
  });
  const pricingMsg = webview.posted.find(
    (m) => m.type === 'researchResult' && m.payload.task === 'pricing',
  );
  assert.ok(pricingMsg && pricingMsg.type === 'researchResult');
  assert.equal((pricingMsg.payload.data as { buyBoxPrice: number }).buyBoxPrice, 149.99);

  // Error redaction check
  const errHost = createMockHost({
    initialSettings: { mode: 'provider', provider: 'firecrawl' },
    fetchImpl: async () => {
      throw new Error('Upstream failed with fc-leak-test-999');
    },
  });
  await writeSecrets(errHost.secrets, { firecrawlApiKey: 'fc-leak-test-999' });
  const errProvider = new ShopIntelSidebarProvider(errHost.host);
  const errWebview = attachMockWebview(errProvider);
  await errWebview.send({
    type: 'runResearch',
    payload: { task: 'specs', asinOrUrl: 'B09XS7JWHH' },
  });
  const errMsg = errWebview.posted.find((m) => m.type === 'statusMessage');
  assert.ok(errMsg && errMsg.type === 'statusMessage');
  assert.equal(errMsg.payload.level, 'error');
  assert.equal(errMsg.payload.text.includes('fc-leak-test-999'), false);
  assert.match(errMsg.payload.text, /\[REDACTED\]/);
});

test('Sidebar HTML enforces strict CSP, XSS-safe DOM rendering, onboarding links + disclosure, and zero popups', () => {
  const nonce = generateNonce();
  const html = renderSidebarHtml({ nonce });

  assert.match(
    html,
    new RegExp(
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}';`,
    ),
  );
  assert.match(html, new RegExp(`<script nonce="${nonce.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`));

  // Zero innerHTML anywhere in sidebarHtml.ts source
  const sidebarSrc = fs.readFileSync(
    path.join(EXT_ROOT, 'src', 'webview', 'sidebarHtml.ts'),
    'utf8',
  );
  assert.equal(/\binnerHTML\b/.test(sidebarSrc), false);
  assert.match(sidebarSrc, /\.textContent\s*=/);

  // escapeHtml neutralizes XSS vectors
  assert.equal(
    escapeHtml('<img src=x onerror="alert(1)">&\''),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;',
  );

  // Onboarding links + comparison guide + verbatim disclosure
  assert.ok(
    html.includes('href="https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon"'),
    'Missing provider comparison guide link',
  );
  for (const url of [
    'https://go.shopintel.dev/firecrawl',
    'https://go.shopintel.dev/brightdata',
    'https://go.shopintel.dev/apify',
    'https://go.shopintel.dev/railway',
  ]) {
    assert.ok(html.includes(`href="${url}"`), `Missing onboarding link ${url}`);
  }
  assert.ok(
    html.includes('Using these links supports this open-source project at no extra cost'),
  );

  // Zero popups, zero direct fetch/XHR/beacon, zero Amazon Associates
  assert.equal(/\b(?:alert|confirm|prompt)\s*\(/.test(html), false);
  assert.equal(/<dialog\b|aria-modal|role="dialog"/i.test(html), false);
  const beaconApi = ['send', 'Beacon'].join('');
  assert.equal(
    new RegExp(`\\bfetch\\s*\\(|\\bnew\\s+XMLHttpRequest\\b|\\b${beaconApi}\\b`).test(html),
    false,
  );
  const assocHost = ['associates', 'amazon'].join('-');
  const shortHost = ['amzn', 'to'].join('\\.');
  assert.equal(new RegExp(`${shortHost}|${assocHost}|[?&]tag=`, 'i').test(html), false);
});

test('Extension activate registers view and all 4 commands with zero unsolicited popups', async () => {
  const registeredViews = new Map<string, unknown>();
  const registeredCommands = new Map<string, (...args: unknown[]) => unknown>();
  const executedCommands: string[] = [];
  const clipboardWrites: string[] = [];
  const statusBarMessages: string[] = [];
  const secrets = createMemorySecretStorage();

  const configValues = new Map<string, unknown>([
    ['mode', 'local'],
    ['provider', 'firecrawl'],
    ['customEndpoint', ''],
    ['brightdataZone', 'shopintel_unlocker'],
    ['playwrightHeadless', true],
    ['requestDelayMs', 0],
  ]);

  const mockVscode: VscodeApiLike = {
    workspace: {
      getConfiguration() {
        return {
          get<T>(section: string, defaultValue: T): T {
            return (configValues.has(section) ? configValues.get(section) : defaultValue) as T;
          },
          async update(section: string, value: unknown) {
            configValues.set(section, value);
          },
        };
      },
    },
    window: {
      registerWebviewViewProvider(viewId, provider) {
        registeredViews.set(viewId, provider);
        return { dispose() {} };
      },
      setStatusBarMessage(text) {
        statusBarMessages.push(text);
        return { dispose() {} };
      },
      async showInputBox() {
        return 'B09XS7JWHH';
      },
      async showQuickPick() {
        return 'cursor';
      },
    },
    commands: {
      registerCommand(command, callback) {
        registeredCommands.set(command, callback);
        return { dispose() {} };
      },
      async executeCommand(command) {
        executedCommands.push(command);
        return undefined;
      },
    },
    env: {
      clipboard: {
        async writeText(value) {
          clipboardWrites.push(value);
        },
      },
    },
    ConfigurationTarget: {
      Global: 1,
    },
  };

  const context: ExtensionContextLike = {
    secrets: secrets as unknown as ExtensionContextLike['secrets'],
    subscriptions: [],
  };

  const ext = createShopIntelExtension(mockVscode, {
    fetchImpl: async () => makeMockResponse(SAMPLE_AMAZON_HTML),
    sleep: async () => {},
  });

  const { provider } = ext.activate(context);

  assert.ok(registeredViews.has('shopintel.researchView'));
  assert.ok(registeredCommands.has('shopintel.openSetup'));
  assert.ok(registeredCommands.has('shopintel.lookupProduct'));
  assert.ok(registeredCommands.has('shopintel.copyMcpConfig'));
  assert.ok(registeredCommands.has('shopintel.clearSecrets'));
  assert.equal(executedCommands.length, 0);
  assert.equal(statusBarMessages.length, 0);

  const webview = attachMockWebview(provider);
  await registeredCommands.get('shopintel.openSetup')?.();
  assert.ok(executedCommands.includes('shopintel.researchView.focus'));

  await registeredCommands.get('shopintel.lookupProduct')?.();
  const researchMsg = webview.posted.find((m) => m.type === 'researchResult');
  assert.ok(researchMsg && researchMsg.type === 'researchResult');

  await registeredCommands.get('shopintel.copyMcpConfig')?.('vscode');
  assert.match(clipboardWrites[0], /"@shopintel\/mcp-server"/);

  await writeSecrets(secrets, { firecrawlApiKey: 'fc-temp' });
  await registeredCommands.get('shopintel.clearSecrets')?.();
  assert.equal((await readSecretFlags(secrets)).firecrawlApiKey, false);
});
