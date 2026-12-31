import {
  type AdapterDependencies,
  BYOK_COMPARISON_GUIDE_URL,
  DEFAULT_REQUEST_DELAY_MS,
  getRedactedStatus,
  parseConfig,
  redactSecrets,
  type ShopIntelConfig,
  ShopIntelError,
  type ShopIntelMode,
  type ShopIntelProvider,
  ShopIntelService,
  validateCustomEndpointUrl,
} from '@shopintel/mcp-server/service';
import {
  clearAllSecrets,
  clearSecret,
  isSecretKeyAlias,
  readSecretFlags,
  readSecrets,
  type SecretStorageLike,
  type SecretValueMap,
  writeSecrets,
} from './secrets.js';
import {
  type HostToWebviewMessage,
  isWebviewToHostMessage,
  type McpClientTarget,
  type SaveConfigPayload,
  type SidebarStatePayload,
  type WebviewToHostMessage,
} from './webview/protocol.js';
import { generateNonce, renderSidebarHtml } from './webview/sidebarHtml.js';

export interface ExtensionSettings {
  mode: ShopIntelMode;
  provider: ShopIntelProvider;
  customEndpoint: string;
  brightdataZone: string;
  apifyMaxTotalChargeUsd?: number;
  apifyMemoryMb?: number;
  playwrightHeadless: boolean;
  requestDelayMs: number;
}

export interface HostAdapter {
  readonly secrets: SecretStorageLike;
  getSettings(): ExtensionSettings;
  updateSettings(updates: Partial<ExtensionSettings>): Promise<void>;
  copyToClipboard(text: string): Promise<void>;
  setStatusBarMessage(text: string, hideAfterMs?: number): void;
  readonly adapterDeps?: AdapterDependencies;
}

export interface WebviewLike {
  options: { enableScripts?: boolean; localResourceRoots?: unknown[] };
  html: string;
  postMessage(message: HostToWebviewMessage): Thenable<boolean> | Promise<boolean>;
  onDidReceiveMessage(
    listener: (message: unknown) => void,
    thisArgs?: unknown,
    disposables?: Array<{ dispose(): unknown }>,
  ): { dispose(): unknown };
}

export interface WebviewViewLike {
  readonly webview: WebviewLike;
  show?(preserveFocus?: boolean): void;
  onDidDispose?(
    listener: () => void,
    thisArgs?: unknown,
    disposables?: Array<{ dispose(): unknown }>,
  ): { dispose(): unknown };
}

export function buildShopIntelConfig(
  settings: ExtensionSettings,
  secrets: SecretValueMap,
): ShopIntelConfig {
  const maxCharge =
    typeof settings.apifyMaxTotalChargeUsd === 'number' && settings.apifyMaxTotalChargeUsd > 0
      ? settings.apifyMaxTotalChargeUsd
      : undefined;
  const memoryMb =
    typeof settings.apifyMemoryMb === 'number' && settings.apifyMemoryMb > 0
      ? Math.floor(settings.apifyMemoryMb)
      : undefined;

  return parseConfig({
    mode: settings.mode,
    provider: settings.provider,
    customEndpoint: settings.customEndpoint,
    customToken: secrets.customToken,
    firecrawlApiKey: secrets.firecrawlApiKey,
    brightdataApiToken: secrets.brightdataApiToken,
    brightdataZone: settings.brightdataZone.trim() || undefined,
    apifyToken: secrets.apifyToken,
    apifyMaxTotalChargeUsd: maxCharge,
    apifyMemoryMb: memoryMb,
    playwrightHeadless: settings.playwrightHeadless,
    requestDelayMs: settings.requestDelayMs,
  });
}

export function buildMcpClientConfigJson(
  client: McpClientTarget,
  settings: ExtensionSettings,
): string {
  const env: Record<string, string> = {
    SHOPINTEL_MODE: settings.mode,
  };

  if (settings.mode === 'local') {
    env.SHOPINTEL_PLAYWRIGHT_HEADLESS = String(settings.playwrightHeadless);
    env.SHOPINTEL_REQUEST_DELAY_MS = String(settings.requestDelayMs);
  } else if (settings.mode === 'custom') {
    env.SHOPINTEL_API_ENDPOINT =
      settings.customEndpoint.trim() || 'https://your-gateway.example.com/scrape';
    env.SHOPINTEL_API_TOKEN = '${SHOPINTEL_API_TOKEN}';
  } else if (settings.mode === 'provider') {
    const provider = settings.provider || 'firecrawl';
    env.SHOPINTEL_PROVIDER = provider;
    if (provider === 'firecrawl') {
      env.FIRECRAWL_API_KEY = '${FIRECRAWL_API_KEY}';
    } else if (provider === 'brightdata') {
      env.BRIGHTDATA_API_TOKEN = '${BRIGHTDATA_API_TOKEN}';
      if (settings.brightdataZone.trim()) {
        env.BRIGHTDATA_ZONE = settings.brightdataZone.trim();
      }
    } else if (provider === 'apify') {
      env.APIFY_TOKEN = '${APIFY_TOKEN}';
      if (
        typeof settings.apifyMaxTotalChargeUsd === 'number' &&
        settings.apifyMaxTotalChargeUsd > 0
      ) {
        env.APIFY_MAX_TOTAL_CHARGE_USD = String(settings.apifyMaxTotalChargeUsd);
      }
      if (typeof settings.apifyMemoryMb === 'number' && settings.apifyMemoryMb > 0) {
        env.APIFY_MEMORY_MB = String(Math.floor(settings.apifyMemoryMb));
      }
    }
  }

  if (client === 'vscode') {
    return JSON.stringify(
      {
        servers: {
          shopintel: {
            type: 'stdio',
            command: 'npx',
            args: ['-y', '@shopintel/mcp-server'],
            env,
          },
        },
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      mcpServers: {
        shopintel: {
          command: 'npx',
          args: ['-y', '@shopintel/mcp-server'],
          env,
        },
      },
    },
    null,
    2,
  );
}

export class ShopIntelSidebarProvider {
  public static readonly viewType = 'shopintel.researchView';
  private view?: WebviewViewLike;

  constructor(private readonly host: HostAdapter) {}

  resolveWebviewView(webviewView: WebviewViewLike): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [],
    };
    webviewView.webview.html = renderSidebarHtml({ nonce: generateNonce() });

    webviewView.webview.onDidReceiveMessage((rawMessage) => {
      void this.handleMessage(rawMessage);
    });

    if (webviewView.onDidDispose) {
      webviewView.onDidDispose(() => {
        if (this.view === webviewView) {
          this.view = undefined;
        }
      });
    }
  }

  async postMessage(message: HostToWebviewMessage): Promise<void> {
    if (!this.view) return;
    await this.view.webview.postMessage(message);
  }

  async getStatePayload(): Promise<SidebarStatePayload> {
    const settings = this.host.getSettings();
    const [secrets, secretFlags] = await Promise.all([
      readSecrets(this.host.secrets),
      readSecretFlags(this.host.secrets),
    ]);
    const config = buildShopIntelConfig(settings, secrets);
    const status = getRedactedStatus(config);

    return {
      status,
      config: {
        customEndpoint: settings.customEndpoint,
        brightdataZone: settings.brightdataZone ?? '',
        apifyMaxTotalChargeUsd: settings.apifyMaxTotalChargeUsd ?? 0,
        apifyMemoryMb: settings.apifyMemoryMb ?? 0,
      },
      secretFlags,
    };
  }

  async pushState(): Promise<SidebarStatePayload> {
    const payload = await this.getStatePayload();
    await this.postMessage({ type: 'state', payload });
    return payload;
  }

  async handleMessage(rawMessage: unknown): Promise<void> {
    if (!isWebviewToHostMessage(rawMessage)) {
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'error', text: 'Unsupported message received from sidebar Webview.' },
      });
      return;
    }

    const msg: WebviewToHostMessage = rawMessage;
    switch (msg.type) {
      case 'ready': {
        await this.pushState();
        return;
      }
      case 'saveConfig': {
        await this.handleSaveConfig(msg.payload);
        return;
      }
      case 'clearSecret': {
        await this.handleClearSecret(msg.payload.key);
        return;
      }
      case 'runResearch': {
        await this.runResearch(
          msg.payload.task,
          msg.payload.asinOrUrl,
          msg.payload.marketplace ?? 'US',
        );
        return;
      }
      case 'testConnection': {
        await this.testConnection();
        return;
      }
      case 'copyMcpConfig': {
        await this.copyMcpConfig(msg.payload.client);
        return;
      }
    }
  }

  private async handleSaveConfig(payload: SaveConfigPayload): Promise<void> {
    try {
      const endpoint = (payload.customEndpoint ?? '').trim();
      if (payload.mode === 'custom' && endpoint.length > 0) {
        validateCustomEndpointUrl(endpoint);
      }

      const rawMaxCharge =
        typeof payload.apifyMaxTotalChargeUsd === 'number' && payload.apifyMaxTotalChargeUsd > 0
          ? payload.apifyMaxTotalChargeUsd
          : undefined;
      const rawMemoryMb =
        typeof payload.apifyMemoryMb === 'number' && payload.apifyMemoryMb > 0
          ? Math.floor(payload.apifyMemoryMb)
          : undefined;

      const candidateConfig = parseConfig({
        mode: payload.mode,
        provider: payload.provider,
        customEndpoint: endpoint,
        brightdataZone: (payload.brightdataZone ?? '').trim() || undefined,
        apifyMaxTotalChargeUsd: rawMaxCharge,
        apifyMemoryMb: rawMemoryMb,
        playwrightHeadless: payload.playwrightHeadless,
        requestDelayMs: payload.requestDelayMs ?? DEFAULT_REQUEST_DELAY_MS,
      });

      await this.host.updateSettings({
        mode: candidateConfig.mode,
        provider: candidateConfig.provider ?? 'firecrawl',
        customEndpoint: candidateConfig.customEndpoint ?? '',
        brightdataZone: candidateConfig.brightdataZone ?? '',
        apifyMaxTotalChargeUsd: candidateConfig.apifyMaxTotalChargeUsd ?? 0,
        apifyMemoryMb: candidateConfig.apifyMemoryMb ?? 0,
        playwrightHeadless: candidateConfig.playwrightHeadless,
        requestDelayMs: candidateConfig.requestDelayMs,
      });

      if (payload.secrets) {
        await writeSecrets(this.host.secrets, payload.secrets);
      }

      await this.pushState();
      const text = 'ShopIntel BYOK configuration saved (keys stored in SecretStorage).';
      this.host.setStatusBarMessage(text, 4000);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'success', text },
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'error', text },
      });
    }
  }

  async handleClearSecret(key: string): Promise<void> {
    if (key === 'all') {
      await clearAllSecrets(this.host.secrets);
      await this.pushState();
      const text = 'Cleared all stored ShopIntel API keys from SecretStorage.';
      this.host.setStatusBarMessage(text, 4000);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'success', text },
      });
      return;
    }

    if (isSecretKeyAlias(key)) {
      await clearSecret(this.host.secrets, key);
      await this.pushState();
      const text = `Cleared ${key} from SecretStorage.`;
      this.host.setStatusBarMessage(text, 4000);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'success', text },
      });
      return;
    }

    await this.postMessage({
      type: 'statusMessage',
      payload: { level: 'error', text: `Unknown secret key alias: ${key}` },
    });
  }

  async testConnection(): Promise<void> {
    let config: ShopIntelConfig | undefined;
    try {
      const settings = this.host.getSettings();
      const secrets = await readSecrets(this.host.secrets);
      config = buildShopIntelConfig(settings, secrets);
      const service = new ShopIntelService(config, this.host.adapterDeps);
      const status = await service.getByokStatus();

      if (status.mode === 'custom' && !status.endpointConfigured) {
        await this.postMessage({
          type: 'statusMessage',
          payload: {
            level: 'error',
            text: 'Custom mode requires a valid https:// (or http://localhost) customEndpoint URL.',
          },
        });
        return;
      }

      if (status.mode === 'provider' && !status.credentialsConfigured) {
        await this.postMessage({
          type: 'statusMessage',
          payload: {
            level: 'error',
            text: `Provider "${status.provider ?? 'firecrawl'}" is active, but no API key is stored in SecretStorage. Compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`,
          },
        });
        return;
      }

      const summary =
        status.mode === 'local'
          ? `Local BYOK mode ready (headless=${status.playwrightHeadless}, delay=${status.requestDelayMs}ms). If you hit Amazon CAPTCHAs or need higher batch throughput, compare BYOK providers: ${BYOK_COMPARISON_GUIDE_URL}`
          : status.mode === 'custom'
            ? `Custom endpoint configured (${status.credentialsConfigured ? 'bearer token stored' : 'no bearer token'}).`
            : `Provider "${status.provider}" ready (credentials stored in SecretStorage).`;

      this.host.setStatusBarMessage(summary, 4000);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'success', text: summary },
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = config ? redactSecrets(rawMsg, config) : rawMsg;
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'error', text: safeMsg },
      });
    }
  }

  async runResearch(
    task: 'specs' | 'reviews' | 'pricing' | 'bsr',
    asinOrUrl: string,
    marketplace = 'US',
  ): Promise<unknown> {
    let config: ShopIntelConfig | undefined;
    try {
      const settings = this.host.getSettings();
      const secrets = await readSecrets(this.host.secrets);
      config = buildShopIntelConfig(settings, secrets);
      const service = new ShopIntelService(config, this.host.adapterDeps);

      let data: unknown;
      if (task === 'specs') {
        data = await service.getProductSpecs(asinOrUrl, marketplace);
      } else if (task === 'reviews') {
        data = await service.getReviewSentiment(asinOrUrl, marketplace, 1);
      } else if (task === 'pricing') {
        data = await service.getLivePricing(asinOrUrl, marketplace);
      } else if (task === 'bsr') {
        data = await service.getBsrSnapshot(asinOrUrl, marketplace);
      } else {
        throw new ShopIntelError('INVALID_TARGET', `Unsupported research task: ${String(task)}`);
      }

      this.host.setStatusBarMessage(`ShopIntel: ${task} research completed.`, 4000);
      await this.postMessage({
        type: 'researchResult',
        payload: { task, data },
      });
      return data;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = config ? redactSecrets(rawMsg, config) : rawMsg;
      this.host.setStatusBarMessage(`ShopIntel error: ${safeMsg}`, 5000);
      await this.postMessage({
        type: 'statusMessage',
        payload: { level: 'error', text: safeMsg },
      });
      return undefined;
    }
  }

  async copyMcpConfig(client: McpClientTarget): Promise<string> {
    const settings = this.host.getSettings();
    const json = buildMcpClientConfigJson(client, settings);
    await this.host.copyToClipboard(json);
    const text = `Copied secret-safe ${client} MCP config to clipboard.`;
    this.host.setStatusBarMessage(text, 4000);
    await this.postMessage({
      type: 'statusMessage',
      payload: { level: 'success', text },
    });
    return json;
  }
}
