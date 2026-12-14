import { redactSecrets } from '../config.js';
import {
  type FetchLike,
  type HttpResponseLike,
  type ResolvedTarget,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';

export const MARKETPLACE_DOMAINS: Record<string, string> = {
  US: 'www.amazon.com',
  UK: 'www.amazon.co.uk',
  GB: 'www.amazon.co.uk',
  DE: 'www.amazon.de',
  FR: 'www.amazon.fr',
  IT: 'www.amazon.it',
  ES: 'www.amazon.es',
  CA: 'www.amazon.ca',
  JP: 'www.amazon.co.jp',
  AU: 'www.amazon.com.au',
  IN: 'www.amazon.in',
  MX: 'www.amazon.com.mx',
  BR: 'www.amazon.com.br',
  NL: 'www.amazon.nl',
  SE: 'www.amazon.se',
  PL: 'www.amazon.pl',
  SG: 'www.amazon.sg',
  AE: 'www.amazon.ae',
  SA: 'www.amazon.sa',
};

const DOMAIN_TO_MARKETPLACE: Record<string, string> = {
  'amazon.com': 'US',
  'www.amazon.com': 'US',
  'smile.amazon.com': 'US',
  'amazon.co.uk': 'UK',
  'www.amazon.co.uk': 'UK',
  'amazon.de': 'DE',
  'www.amazon.de': 'DE',
  'amazon.fr': 'FR',
  'www.amazon.fr': 'FR',
  'amazon.it': 'IT',
  'www.amazon.it': 'IT',
  'amazon.es': 'ES',
  'www.amazon.es': 'ES',
  'amazon.ca': 'CA',
  'www.amazon.ca': 'CA',
  'amazon.co.jp': 'JP',
  'www.amazon.co.jp': 'JP',
  'amazon.com.au': 'AU',
  'www.amazon.com.au': 'AU',
  'amazon.in': 'IN',
  'www.amazon.in': 'IN',
  'amazon.com.mx': 'MX',
  'www.amazon.com.mx': 'MX',
  'amazon.com.br': 'BR',
  'www.amazon.com.br': 'BR',
  'amazon.nl': 'NL',
  'www.amazon.nl': 'NL',
  'amazon.se': 'SE',
  'www.amazon.se': 'SE',
  'amazon.pl': 'PL',
  'www.amazon.pl': 'PL',
  'amazon.sg': 'SG',
  'www.amazon.sg': 'SG',
  'amazon.ae': 'AE',
  'www.amazon.ae': 'AE',
  'amazon.sa': 'SA',
  'www.amazon.sa': 'SA',
};

const ASIN_REGEX = /^[A-Za-z0-9]{10}$/;
const SCHEME_PREFIX_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function getMarketplaceDomain(marketplace: string): string {
  const normalized = marketplace.trim().toUpperCase();
  const domain = MARKETPLACE_DOMAINS[normalized];
  if (!domain) {
    throw new ShopIntelError(
      'INVALID_TARGET',
      `Unsupported marketplace "${marketplace}". Expected codes such as US, UK, DE, CA, JP, FR, IT, ES, AU, IN.`,
    );
  }
  return domain;
}

export function extractAsinFromUrl(url: URL): string | null {
  const pathPatterns = [
    /\/dp\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/product\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
    /\/gp\/aw\/d\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
    /\/product-reviews\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
    /\/exec\/obidos\/ASIN\/([A-Za-z0-9]{10})(?:[/?#]|$)/i,
  ];
  for (const pattern of pathPatterns) {
    const match = url.pathname.match(pattern);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  const queryAsin = url.searchParams.get('asin') ?? url.searchParams.get('ASIN');
  if (queryAsin && ASIN_REGEX.test(queryAsin)) {
    return queryAsin.toUpperCase();
  }
  return null;
}

function buildSyntheticSlug(url: URL): string {
  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  const tail = segments[segments.length - 1] ?? url.hostname;
  const cleaned = tail
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || url.hostname;
}

export function resolveTarget(
  asinOrUrl: string,
  marketplace = 'US',
): ResolvedTarget {
  if (typeof asinOrUrl !== 'string') {
    throw new ShopIntelError('INVALID_TARGET', 'Target ASIN or URL must be a string.');
  }
  const trimmed = asinOrUrl.trim();
  if (!trimmed) {
    throw new ShopIntelError('INVALID_TARGET', 'Target ASIN or URL cannot be empty.');
  }

  const normalizedMarketplace = marketplace.trim().toUpperCase() || 'US';

  if (SCHEME_PREFIX_REGEX.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new ShopIntelError(
        'INVALID_TARGET',
        `Malformed target URL: "${trimmed}".`,
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new ShopIntelError(
        'INVALID_TARGET',
        `Unsupported URL scheme "${parsed.protocol}". Only http:// and https:// URLs are allowed.`,
      );
    }

    const hostname = parsed.hostname.toLowerCase();
    const isAmazon = /(^|\.)amazon\.[a-z.]{2,}$/i.test(hostname);
    const inferredMarketplace =
      DOMAIN_TO_MARKETPLACE[hostname] ?? normalizedMarketplace;
    const asin = extractAsinFromUrl(parsed) ?? buildSyntheticSlug(parsed);

    return {
      asin,
      url: parsed.toString(),
      marketplace: inferredMarketplace,
      domain: hostname,
      isAmazon,
    };
  }

  if (ASIN_REGEX.test(trimmed)) {
    const asin = trimmed.toUpperCase();
    const domain = getMarketplaceDomain(normalizedMarketplace);
    return {
      asin,
      url: `https://${domain}/dp/${asin}`,
      marketplace: normalizedMarketplace === 'GB' ? 'UK' : normalizedMarketplace,
      domain,
      isAmazon: true,
    };
  }

  throw new ShopIntelError(
    'INVALID_TARGET',
    `Invalid target "${trimmed}". Provide a 10-character Amazon ASIN (e.g. B09XS7JWHH) or an http(s):// product URL.`,
  );
}

export function resolveFetchImpl(fetchImpl?: FetchLike): FetchLike {
  if (fetchImpl) return fetchImpl;
  return (input, init) => globalThis.fetch(input, init) as Promise<HttpResponseLike>;
}

export async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  config: ShopIntelConfig,
  label: string,
): Promise<HttpResponseLike> {
  const signal = init.signal ?? AbortSignal.timeout(config.timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal });
  } catch (err) {
    const errorName = err instanceof Error ? err.name : '';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(rawMsg, config);

    if (errorName === 'TimeoutError' || errorName === 'AbortError') {
      throw new ShopIntelError(
        'TIMEOUT',
        `${label} request timed out after ${config.timeoutMs}ms: ${safeMsg}`,
      );
    }
    throw new ShopIntelError(
      'UPSTREAM_ERROR',
      `${label} request failed: ${safeMsg}`,
    );
  }
}

export async function safeReadErrorSnippet(
  res: HttpResponseLike,
  config: ShopIntelConfig,
): Promise<string> {
  try {
    const raw = await res.text();
    const cleaned = redactSecrets(raw, config).replace(/\s+/g, ' ').trim();
    return cleaned.slice(0, 240);
  } catch {
    return '';
  }
}
