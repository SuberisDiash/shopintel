import { randomBytes } from 'node:crypto';

export function generateNonce(): string {
  return randomBytes(16).toString('base64');
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SidebarHtmlOptions {
  nonce?: string;
}

export function renderSidebarHtml(options: SidebarHtmlOptions = {}): string {
  const nonce = options.nonce ?? generateNonce();
  const safeNonce = escapeHtml(nonce);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${safeNonce}';">
  <title>ShopIntel — Product Research &amp; BYOK Setup</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-sideBar-background, #111827);
      --fg: var(--vscode-foreground, #e5e7eb);
      --muted: var(--vscode-descriptionForeground, #9ca3af);
      --border: var(--vscode-panel-border, rgba(148, 163, 184, 0.25));
      --card: var(--vscode-editorWidget-background, rgba(255, 255, 255, 0.04));
      --input-bg: var(--vscode-input-background, #1f2937);
      --input-fg: var(--vscode-input-foreground, #f9fafb);
      --input-border: var(--vscode-input-border, rgba(148, 163, 184, 0.35));
      --btn-bg: var(--vscode-button-background, #0f766e);
      --btn-fg: var(--vscode-button-foreground, #ffffff);
      --btn-sec-bg: var(--vscode-button-secondaryBackground, #374151);
      --btn-sec-fg: var(--vscode-button-secondaryForeground, #f3f4f6);
      --accent: var(--vscode-textLink-foreground, #2dd4bf);
      --error-bg: rgba(239, 68, 68, 0.14);
      --error-border: rgba(239, 68, 68, 0.45);
      --success-bg: rgba(16, 185, 129, 0.14);
      --success-border: rgba(16, 185, 129, 0.45);
      --info-bg: rgba(59, 130, 246, 0.14);
      --info-border: rgba(59, 130, 246, 0.45);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      font-size: 12px;
      line-height: 1.45;
      color: var(--fg);
      background: var(--bg);
    }
    h1, h2, h3 {
      margin: 0 0 8px;
      font-weight: 600;
    }
    h1 { font-size: 14px; }
    h2 { font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    p { margin: 0 0 8px; }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .pill {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--fg);
    }
    .status-banner {
      display: none;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      margin-bottom: 10px;
      word-break: break-word;
    }
    .status-banner.visible { display: block; }
    .status-banner.info { background: var(--info-bg); border-color: var(--info-border); }
    .status-banner.success { background: var(--success-bg); border-color: var(--success-border); }
    .status-banner.error { background: var(--error-bg); border-color: var(--error-border); }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px;
      margin-bottom: 12px;
    }
    .field {
      margin-bottom: 8px;
    }
    label {
      display: block;
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 3px;
    }
    input[type="text"],
    input[type="url"],
    input[type="password"],
    input[type="number"],
    select {
      width: 100%;
      padding: 6px 8px;
      border-radius: 4px;
      border: 1px solid var(--input-border);
      background: var(--input-bg);
      color: var(--input-fg);
      font-size: 12px;
    }
    .row {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .row > * { flex: 1; }
    .row-tight > .btn-shrink { flex: 0 0 auto; }
    .checkbox-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 8px;
    }
    .checkbox-row label {
      margin: 0;
      color: var(--fg);
    }
    button {
      border: none;
      border-radius: 4px;
      padding: 6px 10px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      background: var(--btn-bg);
      color: var(--btn-fg);
    }
    button.secondary {
      background: var(--btn-sec-bg);
      color: var(--btn-sec-fg);
    }
    button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }
    .secret-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 3px;
    }
    .secret-status {
      font-size: 10.5px;
      color: var(--muted);
    }
    .result-block {
      margin-top: 8px;
    }
    .kv-list {
      margin: 6px 0;
      padding: 0;
      list-style: none;
    }
    .kv-list li {
      padding: 3px 0;
      border-bottom: 1px solid var(--border);
      word-break: break-word;
    }
    pre.json-view {
      margin: 8px 0 0;
      padding: 8px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: rgba(0, 0, 0, 0.22);
      overflow-x: auto;
      font-size: 11px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .onboarding-links {
      margin: 6px 0 8px;
      padding-left: 16px;
    }
    .onboarding-links li {
      margin-bottom: 4px;
    }
    .disclosure-note {
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 0;
    }
    .hidden { display: none; }
  </style>
</head>
<body>
  <header class="header-row">
    <h1>ShopIntel</h1>
    <span id="mode-badge" class="pill">Mode: local</span>
  </header>

  <div id="status-banner" class="status-banner" aria-live="polite"></div>

  <section class="card" aria-labelledby="research-heading">
    <h2 id="research-heading">Product Research</h2>
    <div class="field">
      <label for="research-target">ASIN or Product URL (comma-separated for BSR)</label>
      <input id="research-target" type="text" placeholder="B09XS7JWHH or https://www.amazon.com/dp/B09XS7JWHH">
    </div>
    <div class="row field">
      <div>
        <label for="research-task">Task</label>
        <select id="research-task">
          <option value="specs">Product Specs</option>
          <option value="reviews">Review Sentiment</option>
          <option value="pricing">Live Pricing &amp; Buy Box</option>
          <option value="bsr">BSR Snapshot</option>
        </select>
      </div>
      <div>
        <label for="research-marketplace">Marketplace</label>
        <select id="research-marketplace">
          <option value="US">US</option>
          <option value="UK">UK</option>
          <option value="DE">DE</option>
          <option value="CA">CA</option>
          <option value="JP">JP</option>
          <option value="FR">FR</option>
          <option value="IT">IT</option>
          <option value="ES">ES</option>
        </select>
      </div>
    </div>
    <div class="btn-row">
      <button id="run-research-btn" type="button">Run Research</button>
    </div>
    <div id="result-container" class="result-block"></div>
  </section>

  <section class="card" aria-labelledby="byok-heading">
    <h2 id="byok-heading">Strict BYOK Setup</h2>
    <div class="row field">
      <div>
        <label for="cfg-mode">Mode</label>
        <select id="cfg-mode">
          <option value="local">Local (Playwright / fetch)</option>
          <option value="custom">Custom Endpoint</option>
          <option value="provider">Managed BYOK Provider</option>
        </select>
      </div>
      <div id="provider-group">
        <label for="cfg-provider">Provider</label>
        <select id="cfg-provider">
          <option value="firecrawl">Firecrawl</option>
          <option value="brightdata">Bright Data</option>
          <option value="apify">Apify</option>
        </select>
      </div>
    </div>

    <div id="custom-section">
      <div class="field">
        <label for="cfg-custom-endpoint">Custom Endpoint URL</label>
        <input id="cfg-custom-endpoint" type="url" placeholder="https://your-gateway.example.com/scrape">
      </div>
      <div class="field">
        <div class="secret-meta">
          <label for="secret-custom-token">Custom Bearer Token (SecretStorage)</label>
          <span id="flag-customToken" class="secret-status">Not stored</span>
        </div>
        <div class="row row-tight">
          <input id="secret-custom-token" type="password" autocomplete="off" placeholder="Optional bearer token">
          <button type="button" class="secondary btn-shrink clear-secret-btn" data-secret-key="customToken">Clear</button>
        </div>
      </div>
    </div>

    <div id="provider-secrets-section">
      <div class="field">
        <div class="secret-meta">
          <label for="secret-firecrawl">Firecrawl API Key (SecretStorage)</label>
          <span id="flag-firecrawlApiKey" class="secret-status">Not stored</span>
        </div>
        <div class="row row-tight">
          <input id="secret-firecrawl" type="password" autocomplete="off" placeholder="fc-...">
          <button type="button" class="secondary btn-shrink clear-secret-btn" data-secret-key="firecrawlApiKey">Clear</button>
        </div>
      </div>

      <div class="field">
        <div class="secret-meta">
          <label for="secret-brightdata">Bright Data API Token (SecretStorage)</label>
          <span id="flag-brightdataApiToken" class="secret-status">Not stored</span>
        </div>
        <div class="row row-tight">
          <input id="secret-brightdata" type="password" autocomplete="off" placeholder="Bright Data token">
          <button type="button" class="secondary btn-shrink clear-secret-btn" data-secret-key="brightdataApiToken">Clear</button>
        </div>
      </div>

      <div class="field">
        <label for="cfg-brightdata-zone">Bright Data Zone (optional — leave blank for no-card Datasets API)</label>
        <input id="cfg-brightdata-zone" type="text" placeholder="Leave blank for Datasets v3, or enter Web Unlocker zone">
      </div>

      <div class="field">
        <div class="secret-meta">
          <label for="secret-apify">Apify API Token (SecretStorage)</label>
          <span id="flag-apifyToken" class="secret-status">Not stored</span>
        </div>
        <div class="row row-tight">
          <input id="secret-apify" type="password" autocomplete="off" placeholder="apify_api_...">
          <button type="button" class="secondary btn-shrink clear-secret-btn" data-secret-key="apifyToken">Clear</button>
        </div>
      </div>

      <div class="row field">
        <div>
          <label for="cfg-apify-max-charge">Apify Max Charge USD (optional)</label>
          <input id="cfg-apify-max-charge" type="number" min="0" step="0.01" placeholder="e.g. 0.05">
        </div>
        <div>
          <label for="cfg-apify-memory-mb">Apify Memory MB (optional)</label>
          <input id="cfg-apify-memory-mb" type="number" min="0" step="128" placeholder="e.g. 1024">
        </div>
      </div>
    </div>

    <div class="row field">
      <div>
        <label for="cfg-delay">Local Request Delay (ms)</label>
        <input id="cfg-delay" type="number" min="0" step="100" value="2000">
      </div>
    </div>
    <div class="checkbox-row">
      <input id="cfg-headless" type="checkbox" checked>
      <label for="cfg-headless">Run local Playwright fallback headless</label>
    </div>

    <div class="btn-row">
      <button id="save-config-btn" type="button">Save Configuration</button>
      <button id="test-connection-btn" type="button" class="secondary">Test Connection</button>
      <button id="clear-all-secrets-btn" type="button" class="secondary">Clear All Keys</button>
    </div>

    <hr style="border: none; border-top: 1px solid var(--border); margin: 12px 0;">

    <h3>1-Click BYOK Onboarding</h3>
    <p>Create your own API key with a supported provider or deploy a custom endpoint (<a href="https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon" target="_blank" rel="noopener noreferrer">compare Firecrawl vs. Bright Data vs. Apify</a>):</p>
    <ul class="onboarding-links">
      <li><a href="https://go.shopintel.dev/firecrawl" target="_blank" rel="noopener noreferrer">Sign up for Firecrawl</a></li>
      <li><a href="https://go.shopintel.dev/brightdata" target="_blank" rel="noopener noreferrer">Sign up for Bright Data</a></li>
      <li><a href="https://go.shopintel.dev/apify" target="_blank" rel="noopener noreferrer">Sign up for Apify</a></li>
      <li><a href="https://go.shopintel.dev/railway" target="_blank" rel="noopener noreferrer">Deploy custom endpoint on Railway</a></li>
    </ul>
    <p class="disclosure-note">Using these links supports this open-source project at no extra cost.</p>
  </section>

  <section class="card" aria-labelledby="mcp-heading">
    <h2 id="mcp-heading">Secret-Safe MCP Config</h2>
    <p>Copy a client config snippet using environment-variable placeholders (never raw secrets):</p>
    <div class="btn-row">
      <button type="button" class="secondary copy-mcp-btn" data-client="cursor">Copy Cursor Config</button>
      <button type="button" class="secondary copy-mcp-btn" data-client="claude">Copy Claude Config</button>
      <button type="button" class="secondary copy-mcp-btn" data-client="vscode">Copy VS Code Config</button>
    </div>
  </section>

  <script nonce="${safeNonce}">
    (function () {
      const vscode = acquireVsCodeApi();

      const el = {
        modeBadge: document.getElementById('mode-badge'),
        statusBanner: document.getElementById('status-banner'),
        researchTarget: document.getElementById('research-target'),
        researchTask: document.getElementById('research-task'),
        researchMarketplace: document.getElementById('research-marketplace'),
        runResearchBtn: document.getElementById('run-research-btn'),
        resultContainer: document.getElementById('result-container'),
        cfgMode: document.getElementById('cfg-mode'),
        cfgProvider: document.getElementById('cfg-provider'),
        providerGroup: document.getElementById('provider-group'),
        customSection: document.getElementById('custom-section'),
        providerSecretsSection: document.getElementById('provider-secrets-section'),
        cfgCustomEndpoint: document.getElementById('cfg-custom-endpoint'),
        cfgBrightdataZone: document.getElementById('cfg-brightdata-zone'),
        cfgApifyMaxCharge: document.getElementById('cfg-apify-max-charge'),
        cfgApifyMemoryMb: document.getElementById('cfg-apify-memory-mb'),
        cfgDelay: document.getElementById('cfg-delay'),
        cfgHeadless: document.getElementById('cfg-headless'),
        secretCustomToken: document.getElementById('secret-custom-token'),
        secretFirecrawl: document.getElementById('secret-firecrawl'),
        secretBrightdata: document.getElementById('secret-brightdata'),
        secretApify: document.getElementById('secret-apify'),
        flagCustomToken: document.getElementById('flag-customToken'),
        flagFirecrawl: document.getElementById('flag-firecrawlApiKey'),
        flagBrightdata: document.getElementById('flag-brightdataApiToken'),
        flagApify: document.getElementById('flag-apifyToken'),
        saveConfigBtn: document.getElementById('save-config-btn'),
        testConnectionBtn: document.getElementById('test-connection-btn'),
        clearAllSecretsBtn: document.getElementById('clear-all-secrets-btn'),
      };

      function showStatus(level, text) {
        el.statusBanner.className = 'status-banner visible ' + (level || 'info');
        el.statusBanner.textContent = String(text || '');
      }

      function updateModeVisibility() {
        const mode = el.cfgMode.value;
        el.providerGroup.classList.toggle('hidden', mode !== 'provider');
        el.customSection.classList.toggle('hidden', mode !== 'custom');
        el.providerSecretsSection.classList.toggle('hidden', mode !== 'provider');
      }

      function addKvItem(list, label, value) {
        const li = document.createElement('li');
        const strong = document.createElement('strong');
        strong.textContent = label + ': ';
        const span = document.createElement('span');
        span.textContent = value === undefined || value === null ? '—' : String(value);
        li.appendChild(strong);
        li.appendChild(span);
        list.appendChild(li);
      }

      function renderResearchResult(task, data) {
        const wrapper = document.createElement('div');
        const title = document.createElement('h3');
        title.textContent = 'Result (' + String(task) + ')';
        wrapper.appendChild(title);

        if (data && typeof data === 'object') {
          const list = document.createElement('ul');
          list.className = 'kv-list';
          if (typeof data.asin === 'string') addKvItem(list, 'ASIN', data.asin);
          if (typeof data.title === 'string') addKvItem(list, 'Title', data.title);
          if (typeof data.brand === 'string') addKvItem(list, 'Brand', data.brand);
          if (typeof data.fulfillment === 'string') addKvItem(list, 'Fulfillment', data.fulfillment);
          if (data.buyBoxPrice !== undefined) {
            addKvItem(list, 'Buy Box Price', data.buyBoxPrice === null ? 'N/A' : (data.currency || '') + ' ' + String(data.buyBoxPrice));
          }
          if (typeof data.inStock === 'boolean') addKvItem(list, 'In Stock', data.inStock ? 'Yes' : 'No');
          if (data.averageRating !== undefined) addKvItem(list, 'Average Rating', data.averageRating);
          if (data.reviewCount !== undefined) addKvItem(list, 'Review Count', data.reviewCount);
          if (Array.isArray(data.items)) addKvItem(list, 'BSR Items', data.items.length);
          if (list.childNodes.length > 0) {
            wrapper.appendChild(list);
          }
        }

        const pre = document.createElement('pre');
        pre.className = 'json-view';
        pre.textContent = JSON.stringify(data, null, 2);
        wrapper.appendChild(pre);

        el.resultContainer.replaceChildren(wrapper);
      }

      function applyState(state) {
        if (!state || !state.status) return;
        const status = state.status;
        const modeLabel = status.mode === 'provider' && status.provider
          ? status.mode + ' (' + status.provider + ')'
          : status.mode;
        el.modeBadge.textContent = 'Mode: ' + modeLabel;

        el.cfgMode.value = status.mode || 'local';
        if (status.provider) {
          el.cfgProvider.value = status.provider;
        }
        el.cfgCustomEndpoint.value = (state.config && state.config.customEndpoint) || '';
        el.cfgBrightdataZone.value = (state.config && state.config.brightdataZone) || '';
        el.cfgApifyMaxCharge.value =
          state.config && state.config.apifyMaxTotalChargeUsd > 0
            ? String(state.config.apifyMaxTotalChargeUsd)
            : '';
        el.cfgApifyMemoryMb.value =
          state.config && state.config.apifyMemoryMb > 0
            ? String(state.config.apifyMemoryMb)
            : '';
        el.cfgHeadless.checked = Boolean(status.playwrightHeadless);
        el.cfgDelay.value = String(typeof status.requestDelayMs === 'number' ? status.requestDelayMs : 2000);

        const flags = state.secretFlags || {};
        el.flagCustomToken.textContent = flags.customToken ? 'Stored in SecretStorage' : 'Not stored';
        el.flagFirecrawl.textContent = flags.firecrawlApiKey ? 'Stored in SecretStorage' : 'Not stored';
        el.flagBrightdata.textContent = flags.brightdataApiToken ? 'Stored in SecretStorage' : 'Not stored';
        el.flagApify.textContent = flags.apifyToken ? 'Stored in SecretStorage' : 'Not stored';

        updateModeVisibility();
      }

      el.cfgMode.addEventListener('change', updateModeVisibility);

      el.runResearchBtn.addEventListener('click', function () {
        const asinOrUrl = el.researchTarget.value.trim();
        if (!asinOrUrl) {
          showStatus('error', 'Enter an ASIN or product URL to research.');
          return;
        }
        showStatus('info', 'Running ' + el.researchTask.value + ' lookup...');
        vscode.postMessage({
          type: 'runResearch',
          payload: {
            task: el.researchTask.value,
            asinOrUrl: asinOrUrl,
            marketplace: el.researchMarketplace.value,
          },
        });
      });

      el.saveConfigBtn.addEventListener('click', function () {
        const delayParsed = Number(el.cfgDelay.value);
        const requestDelayMs = Number.isFinite(delayParsed) && delayParsed >= 0 ? Math.floor(delayParsed) : 2000;
        const secrets = {};
        if (el.secretFirecrawl.value.trim()) secrets.firecrawlApiKey = el.secretFirecrawl.value.trim();
        if (el.secretBrightdata.value.trim()) secrets.brightdataApiToken = el.secretBrightdata.value.trim();
        if (el.secretApify.value.trim()) secrets.apifyToken = el.secretApify.value.trim();
        if (el.secretCustomToken.value.trim()) secrets.customToken = el.secretCustomToken.value.trim();

        const maxChargeParsed = Number(el.cfgApifyMaxCharge.value);
        const apifyMaxTotalChargeUsd =
          el.cfgApifyMaxCharge.value.trim() !== '' && Number.isFinite(maxChargeParsed) && maxChargeParsed > 0
            ? maxChargeParsed
            : 0;
        const memoryParsed = Number(el.cfgApifyMemoryMb.value);
        const apifyMemoryMb =
          el.cfgApifyMemoryMb.value.trim() !== '' && Number.isFinite(memoryParsed) && memoryParsed > 0
            ? Math.floor(memoryParsed)
            : 0;

        vscode.postMessage({
          type: 'saveConfig',
          payload: {
            mode: el.cfgMode.value,
            provider: el.cfgProvider.value,
            customEndpoint: el.cfgCustomEndpoint.value.trim(),
            brightdataZone: el.cfgBrightdataZone.value.trim(),
            apifyMaxTotalChargeUsd: apifyMaxTotalChargeUsd,
            apifyMemoryMb: apifyMemoryMb,
            playwrightHeadless: Boolean(el.cfgHeadless.checked),
            requestDelayMs: requestDelayMs,
            secrets: secrets,
          },
        });

        el.secretFirecrawl.value = '';
        el.secretBrightdata.value = '';
        el.secretApify.value = '';
        el.secretCustomToken.value = '';
      });

      el.testConnectionBtn.addEventListener('click', function () {
        showStatus('info', 'Validating BYOK configuration...');
        vscode.postMessage({ type: 'testConnection' });
      });

      el.clearAllSecretsBtn.addEventListener('click', function () {
        vscode.postMessage({ type: 'clearSecret', payload: { key: 'all' } });
      });

      document.querySelectorAll('.clear-secret-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const key = btn.getAttribute('data-secret-key');
          if (key) {
            vscode.postMessage({ type: 'clearSecret', payload: { key: key } });
          }
        });
      });

      document.querySelectorAll('.copy-mcp-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const client = btn.getAttribute('data-client');
          if (client) {
            vscode.postMessage({ type: 'copyMcpConfig', payload: { client: client } });
          }
        });
      });

      window.addEventListener('message', function (event) {
        const msg = event.data;
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.type === 'state') {
          applyState(msg.payload);
        } else if (msg.type === 'researchResult' && msg.payload) {
          renderResearchResult(msg.payload.task, msg.payload.data);
          showStatus('success', 'Research completed (' + String(msg.payload.task) + ').');
        } else if (msg.type === 'statusMessage' && msg.payload) {
          showStatus(msg.payload.level, msg.payload.text);
        }
      });

      vscode.postMessage({ type: 'ready' });
    })();
  </script>
</body>
</html>
`;
}
