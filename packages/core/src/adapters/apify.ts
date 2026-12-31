import { DEFAULT_APIFY_ACTOR_ID } from '../config.js';
import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ExtractionRequest,
  type RawExtractionPayload,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { fetchWithTimeout, resolveFetchImpl, safeReadErrorSnippet } from './base.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class ApifyAdapter implements ExtractionAdapter {
  readonly id = 'apify';

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    if (!this.config.apifyToken) {
      throw new ShopIntelError(
        'MISSING_CREDENTIALS',
        'APIFY_TOKEN (or APIFY_API_TOKEN) is required when SHOPINTEL_PROVIDER=apify.',
      );
    }

    const actorId = this.config.apifyActorId || DEFAULT_APIFY_ACTOR_ID;
    const params = new URLSearchParams();
    params.set('timeout', String(Math.ceil(this.config.timeoutMs / 1000)));
    if (this.config.apifyMaxTotalChargeUsd !== undefined) {
      params.set('maxTotalChargeUsd', String(this.config.apifyMaxTotalChargeUsd));
    }
    if (this.config.apifyMemoryMb !== undefined) {
      params.set('memory', String(this.config.apifyMemoryMb));
    }

    const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?${params.toString()}`;
    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);

    const isDefaultAmazonCrawler =
      actorId.toLowerCase() === DEFAULT_APIFY_ACTOR_ID.toLowerCase();
    const requestPayload = isDefaultAmazonCrawler
      ? {
          categoryOrProductUrls: [{ url: request.url }],
          maxItemsPerStartUrl: 1,
        }
      : {
          urls: [{ url: request.url }],
          asins: [request.asin],
          marketplace: request.marketplace,
        };

    const res = await fetchWithTimeout(
      fetchImpl,
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apifyToken}`,
        },
        body: JSON.stringify(requestPayload),
      },
      this.config,
      'Apify',
    );

    if (!res.ok) {
      const snippet = await safeReadErrorSnippet(res, this.config);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Apify API returned HTTP ${res.status}${snippet ? `: ${snippet}` : ''}`,
        res.status,
      );
    }

    const json = await res.json();
    let item: Record<string, unknown> | undefined;

    if (Array.isArray(json)) {
      const first = json.find((entry) => isPlainObject(entry));
      if (isPlainObject(first)) {
        item = first;
      }
    } else if (isPlainObject(json)) {
      if (Array.isArray(json.items)) {
        const first = json.items.find((entry) => isPlainObject(entry));
        if (isPlainObject(first)) {
          item = first;
        }
      } else {
        item = json;
      }
    }

    if (!item) {
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        'Apify dataset response was empty.',
      );
    }

    const html = typeof item.html === 'string' ? item.html : undefined;
    const markdown = typeof item.markdown === 'string' ? item.markdown : undefined;

    return {
      html,
      markdown,
      structured: item,
      engineUsed: 'apify',
    };
  }
}
