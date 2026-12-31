import {
  type BrightDataApiMode,
  type LocalEngine,
  type RedactedShopIntelStatus,
  type ShopIntelConfig,
  ShopIntelError,
  type ShopIntelMode,
  type ShopIntelProvider,
} from './types.js';

export const DEFAULT_BRIGHTDATA_ZONE = 'shopintel_unlocker';
export const DEFAULT_APIFY_ACTOR_ID = 'junglee~Amazon-crawler';
export const DEFAULT_REQUEST_DELAY_MS = 2000;
export const DEFAULT_TIMEOUT_MS = 20000;
export const DEFAULT_FIRECRAWL_TIMEOUT_MS = 45000;
export const DEFAULT_BRIGHTDATA_TIMEOUT_MS = 60000;
export const DEFAULT_APIFY_TIMEOUT_MS = 60000;
export const BYOK_COMPARISON_GUIDE_URL =
  'https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon';

const VALID_MODES = new Set<ShopIntelMode>(['local', 'custom', 'provider']);
const VALID_PROVIDERS = new Set<ShopIntelProvider>(['firecrawl', 'brightdata', 'apify']);
const VALID_LOCAL_ENGINES = new Set<LocalEngine>(['auto', 'playwright', 'fetch']);
const VALID_BRIGHTDATA_API_MODES = new Set<BrightDataApiMode>(['auto', 'datasets', 'unlocker']);

function trimOptional(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function firstNonEmpty(...values: unknown[]): string | undefined {
  for (const val of values) {
    const trimmed = trimOptional(val);
    if (trimmed !== undefined) return trimmed;
  }
  return undefined;
}

function parseBooleanValue(value: unknown, fieldName: string, defaultValue: boolean): boolean {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
      return true;
    }
    if (normalized === 'false' || normalized === '0' || normalized === 'no') {
      return false;
    }
  }
  throw new ShopIntelError(
    'INVALID_CONFIG',
    `Invalid boolean value for ${fieldName}. Expected "true" or "false".`,
  );
}

function parseNonNegativeInt(value: unknown, fieldName: string, defaultValue: number): number {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      `Invalid ${fieldName}: must be a non-negative integer.`,
    );
  }
  return num;
}

function parsePositiveInt(value: unknown, fieldName: string, defaultValue: number): number {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      `Invalid ${fieldName}: must be a positive integer.`,
    );
  }
  return num;
}

function parseOptionalPositiveInt(value: unknown, fieldName: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      `Invalid ${fieldName}: must be a positive integer.`,
    );
  }
  return num;
}

function parseOptionalPositiveFloat(value: unknown, fieldName: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num <= 0) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      `Invalid ${fieldName}: must be a positive number.`,
    );
  }
  return num;
}

export function validateCustomEndpointUrl(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      'SHOPINTEL_API_ENDPOINT is required when SHOPINTEL_MODE=custom.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      `Invalid SHOPINTEL_API_ENDPOINT URL: "${trimmed}".`,
    );
  }

  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]');

  if (!isHttps && !isLocalHttp) {
    throw new ShopIntelError(
      'INVALID_CONFIG',
      'SHOPINTEL_API_ENDPOINT must use https:// (or http://localhost / http://127.0.0.1 for local development).',
    );
  }

  return trimmed;
}

export function redactSecrets(
  text: string,
  config: Partial<ShopIntelConfig> = {},
): string {
  if (!text) return text;

  let output = text;
  const secrets = [
    config.firecrawlApiKey,
    config.brightdataApiToken,
    config.apifyToken,
    config.customToken,
  ];

  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.trim().length > 0) {
      const trimmed = secret.trim();
      if (output.includes(trimmed)) {
        output = output.split(trimmed).join('[REDACTED]');
      }
      if (trimmed !== secret && output.includes(secret)) {
        output = output.split(secret).join('[REDACTED]');
      }
    }
  }

  output = output.replace(/\bBearer\s+[A-Za-z0-9._\-~+/=]{4,}/gi, 'Bearer [REDACTED]');
  output = output.replace(
    /([?&](?:token|api_key|apikey|key|secret)=)[^&\s]+/gi,
    '$1[REDACTED]',
  );

  return output;
}

export function parseConfig(
  raw: Partial<Record<keyof ShopIntelConfig, unknown>> = {},
): ShopIntelConfig {
  const customEndpoint = trimOptional(raw.customEndpoint);
  const customToken = trimOptional(raw.customToken);
  const firecrawlApiKey = trimOptional(raw.firecrawlApiKey);
  const brightdataApiToken = trimOptional(raw.brightdataApiToken);
  const brightdataZone = trimOptional(raw.brightdataZone);
  const brightdataDatasetId = trimOptional(raw.brightdataDatasetId);
  const apifyToken = trimOptional(raw.apifyToken);
  const apifyActorId = trimOptional(raw.apifyActorId);

  let provider: ShopIntelProvider | undefined;
  const rawProvider = trimOptional(raw.provider);
  if (rawProvider !== undefined) {
    const normalizedProvider = rawProvider.toLowerCase() as ShopIntelProvider;
    if (!VALID_PROVIDERS.has(normalizedProvider)) {
      throw new ShopIntelError(
        'INVALID_CONFIG',
        `Invalid SHOPINTEL_PROVIDER "${rawProvider}". Expected one of: firecrawl, brightdata, apify.`,
      );
    }
    provider = normalizedProvider;
  }

  let brightdataApiMode: BrightDataApiMode = 'auto';
  const rawBdApiMode = trimOptional(raw.brightdataApiMode);
  if (rawBdApiMode !== undefined) {
    const normalizedBdApiMode = rawBdApiMode.toLowerCase() as BrightDataApiMode;
    if (!VALID_BRIGHTDATA_API_MODES.has(normalizedBdApiMode)) {
      throw new ShopIntelError(
        'INVALID_CONFIG',
        `Invalid BRIGHTDATA_API_MODE "${rawBdApiMode}". Expected one of: auto, datasets, unlocker.`,
      );
    }
    brightdataApiMode = normalizedBdApiMode;
  }

  const configuredKeyProviders: ShopIntelProvider[] = [];
  if (brightdataApiToken) configuredKeyProviders.push('brightdata');
  if (apifyToken) configuredKeyProviders.push('apify');
  if (firecrawlApiKey) configuredKeyProviders.push('firecrawl');

  const rawMode = trimOptional(raw.mode);
  let normalizedMode: ShopIntelMode;
  let autoDetected = false;

  if (rawMode !== undefined) {
    const candidateMode = rawMode.toLowerCase() as ShopIntelMode;
    if (!VALID_MODES.has(candidateMode)) {
      throw new ShopIntelError(
        'INVALID_CONFIG',
        `Invalid SHOPINTEL_MODE "${rawMode}". Expected one of: local, custom, provider.`,
      );
    }
    normalizedMode = candidateMode;
    if (normalizedMode !== 'local' && raw.autoDetected === true) {
      autoDetected = true;
    }
    if (normalizedMode === 'provider' && !provider && configuredKeyProviders.length > 0) {
      provider = configuredKeyProviders[0];
      autoDetected = true;
    }
  } else if (provider !== undefined) {
    normalizedMode = 'provider';
    autoDetected = true;
  } else if (customEndpoint !== undefined) {
    normalizedMode = 'custom';
    autoDetected = true;
  } else if (configuredKeyProviders.length > 0) {
    normalizedMode = 'provider';
    provider = configuredKeyProviders[0];
    autoDetected = true;
  } else {
    normalizedMode = 'local';
    autoDetected = false;
  }

  let localEngine: LocalEngine = 'auto';
  const rawLocalEngine = trimOptional(raw.localEngine);
  if (rawLocalEngine !== undefined) {
    const normalizedEngine = rawLocalEngine.toLowerCase() as LocalEngine;
    if (!VALID_LOCAL_ENGINES.has(normalizedEngine)) {
      throw new ShopIntelError(
        'INVALID_CONFIG',
        `Invalid SHOPINTEL_LOCAL_ENGINE "${rawLocalEngine}". Expected one of: auto, playwright, fetch.`,
      );
    }
    localEngine = normalizedEngine;
  }

  const playwrightHeadless = parseBooleanValue(
    raw.playwrightHeadless,
    'SHOPINTEL_PLAYWRIGHT_HEADLESS',
    true,
  );
  const requestDelayMs = parseNonNegativeInt(
    raw.requestDelayMs,
    'SHOPINTEL_REQUEST_DELAY_MS',
    DEFAULT_REQUEST_DELAY_MS,
  );
  const defaultTimeoutMs =
    normalizedMode === 'provider' && provider === 'brightdata'
      ? DEFAULT_BRIGHTDATA_TIMEOUT_MS
      : normalizedMode === 'provider' && provider === 'apify'
        ? DEFAULT_APIFY_TIMEOUT_MS
        : normalizedMode === 'provider' && provider === 'firecrawl'
          ? DEFAULT_FIRECRAWL_TIMEOUT_MS
          : DEFAULT_TIMEOUT_MS;
  const timeoutMs = parsePositiveInt(
    raw.timeoutMs,
    'SHOPINTEL_TIMEOUT_MS',
    defaultTimeoutMs,
  );
  const apifyMaxTotalChargeUsd = parseOptionalPositiveFloat(
    raw.apifyMaxTotalChargeUsd,
    'APIFY_MAX_TOTAL_CHARGE_USD',
  );
  const apifyMemoryMb = parseOptionalPositiveInt(
    raw.apifyMemoryMb,
    'APIFY_MEMORY_MB',
  );

  return {
    mode: normalizedMode,
    provider,
    ...(autoDetected ? { autoDetected: true } : {}),
    customEndpoint,
    customToken,
    firecrawlApiKey,
    brightdataApiToken,
    brightdataZone,
    brightdataApiMode,
    brightdataDatasetId,
    apifyToken,
    apifyActorId,
    apifyMaxTotalChargeUsd,
    apifyMemoryMb,
    playwrightHeadless,
    requestDelayMs,
    timeoutMs,
    localEngine,
  };
}

export function loadConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): ShopIntelConfig {
  return parseConfig({
    mode: env.SHOPINTEL_MODE,
    provider: env.SHOPINTEL_PROVIDER,
    customEndpoint: env.SHOPINTEL_API_ENDPOINT,
    customToken: env.SHOPINTEL_API_TOKEN,
    firecrawlApiKey: env.FIRECRAWL_API_KEY,
    brightdataApiToken: firstNonEmpty(env.BRIGHTDATA_API_TOKEN, env.BRIGHTDATA_API_KEY),
    brightdataZone: env.BRIGHTDATA_ZONE,
    brightdataApiMode: env.BRIGHTDATA_API_MODE,
    brightdataDatasetId: env.BRIGHTDATA_DATASET_ID,
    apifyToken: firstNonEmpty(env.APIFY_TOKEN, env.APIFY_API_TOKEN),
    apifyActorId: env.APIFY_ACTOR_ID,
    apifyMaxTotalChargeUsd: env.APIFY_MAX_TOTAL_CHARGE_USD,
    apifyMemoryMb: env.APIFY_MEMORY_MB,
    playwrightHeadless: env.SHOPINTEL_PLAYWRIGHT_HEADLESS,
    requestDelayMs: env.SHOPINTEL_REQUEST_DELAY_MS,
    timeoutMs: env.SHOPINTEL_TIMEOUT_MS,
    localEngine: env.SHOPINTEL_LOCAL_ENGINE,
  });
}

export function resolveBrightDataApiMode(config: ShopIntelConfig): 'datasets' | 'unlocker' {
  const apiMode = config.brightdataApiMode ?? 'auto';
  if (apiMode === 'unlocker') return 'unlocker';
  if (apiMode === 'datasets') return 'datasets';
  return config.brightdataZone ? 'unlocker' : 'datasets';
}

export function getRedactedStatus(config: ShopIntelConfig): RedactedShopIntelStatus {
  let endpointConfigured = false;
  let credentialsConfigured = false;

  if (config.mode === 'custom') {
    if (config.customEndpoint) {
      try {
        validateCustomEndpointUrl(config.customEndpoint);
        endpointConfigured = true;
      } catch {
        endpointConfigured = false;
      }
    }
    credentialsConfigured = Boolean(config.customToken);
  } else if (config.mode === 'provider') {
    endpointConfigured = Boolean(config.provider);
    if (config.provider === 'firecrawl') {
      credentialsConfigured = Boolean(config.firecrawlApiKey);
    } else if (config.provider === 'brightdata') {
      credentialsConfigured = Boolean(config.brightdataApiToken);
    } else if (config.provider === 'apify') {
      credentialsConfigured = Boolean(config.apifyToken);
    }
  } else {
    endpointConfigured = Boolean(config.customEndpoint);
    credentialsConfigured = false;
  }

  const configuredKeyProviders: ShopIntelProvider[] = [];
  if (config.brightdataApiToken) configuredKeyProviders.push('brightdata');
  if (config.apifyToken) configuredKeyProviders.push('apify');
  if (config.firecrawlApiKey) configuredKeyProviders.push('firecrawl');

  const hasProviderKey = configuredKeyProviders.length > 0;
  let guidance: string | undefined;
  if (config.mode === 'local' && !hasProviderKey) {
    guidance =
      'Running in local mode (zero API keys required). If you hit Amazon CAPTCHAs, rate limits, or need higher batch throughput, ' +
      `increase SHOPINTEL_REQUEST_DELAY_MS or set a single BYOK API key (BRIGHTDATA_API_KEY, APIFY_API_TOKEN, or FIRECRAWL_API_KEY)—compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`;
  } else if (config.mode === 'provider' && !credentialsConfigured) {
    guidance =
      `Provider "${config.provider ?? 'unspecified'}" is missing its BYOK API key. ` +
      `Compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`;
  } else if (config.autoDetected && config.mode === 'provider' && config.provider) {
    if (configuredKeyProviders.length > 1) {
      guidance =
        `Auto-detected provider "${config.provider}" (priority: brightdata > apify > firecrawl; detected keys: ${configuredKeyProviders.join(', ')}). ` +
        'Override via SHOPINTEL_PROVIDER=brightdata|apify|firecrawl or SHOPINTEL_MODE=local.';
    } else {
      guidance =
        `Auto-detected provider "${config.provider}" from environment. ` +
        'Override via SHOPINTEL_PROVIDER=brightdata|apify|firecrawl or SHOPINTEL_MODE=local.';
    }
  } else if (config.autoDetected && config.mode === 'custom') {
    guidance =
      'Auto-detected mode="custom" from SHOPINTEL_API_ENDPOINT. Override via SHOPINTEL_MODE=local.';
  }

  return {
    mode: config.mode,
    provider: config.provider,
    ...(config.autoDetected ? { autoDetected: true } : {}),
    endpointConfigured,
    credentialsConfigured,
    ...(config.brightdataZone ? { brightdataZone: config.brightdataZone } : {}),
    ...(config.provider === 'brightdata'
      ? { brightdataApiMode: resolveBrightDataApiMode(config) }
      : {}),
    ...(config.apifyMaxTotalChargeUsd !== undefined
      ? { apifyMaxTotalChargeUsd: config.apifyMaxTotalChargeUsd }
      : {}),
    ...(config.apifyMemoryMb !== undefined ? { apifyMemoryMb: config.apifyMemoryMb } : {}),
    playwrightHeadless: config.playwrightHeadless,
    requestDelayMs: config.requestDelayMs,
    timeoutMs: config.timeoutMs,
    ...(guidance ? { guidance } : {}),
  };
}
