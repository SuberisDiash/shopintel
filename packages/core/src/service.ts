import { createAdapter, getMarketplaceDomain, resolveTarget } from './adapters/index.js';
import {
  BYOK_COMPARISON_GUIDE_URL,
  getRedactedStatus,
  loadConfigFromEnv,
  parseConfig,
  redactSecrets,
} from './config.js';
import {
  parseBsrItemSnapshot,
  parseLivePricing,
  parseProductSpecs,
  parseReviewSentiment,
} from './parsers/amazon.js';
import {
  type AdapterDependencies,
  type BsrItemSnapshot,
  type BsrSnapshotResult,
  type ByokStatusResult,
  type ExtractionAdapter,
  type LivePricingResult,
  type ProductSpecsResult,
  type ReviewSentimentResult,
  type ShopIntelConfig,
  ShopIntelError,
  type TransportMeta,
} from './types.js';

export * from './types.js';
export {
  BYOK_COMPARISON_GUIDE_URL,
  DEFAULT_APIFY_ACTOR_ID,
  DEFAULT_APIFY_TIMEOUT_MS,
  DEFAULT_BRIGHTDATA_TIMEOUT_MS,
  DEFAULT_BRIGHTDATA_ZONE,
  DEFAULT_FIRECRAWL_TIMEOUT_MS,
  DEFAULT_REQUEST_DELAY_MS,
  DEFAULT_TIMEOUT_MS,
  getRedactedStatus,
  loadConfigFromEnv,
  parseConfig,
  redactSecrets,
  resolveBrightDataApiMode,
  validateCustomEndpointUrl,
} from './config.js';
export { resolveTarget } from './adapters/base.js';

function normalizeAsinList(asinOrUrls: string | string[]): string[] {
  const rawItems = Array.isArray(asinOrUrls)
    ? asinOrUrls
    : asinOrUrls.split(/[\s,]+/);
  return rawItems.map((item) => item.trim()).filter(Boolean);
}

function getSafeErrorMessage(err: unknown, config: ShopIntelConfig): string {
  const msg = err instanceof Error ? err.message : String(err);
  return redactSecrets(msg, config);
}

export class ShopIntelService {
  readonly config: ShopIntelConfig;
  private readonly deps: AdapterDependencies;
  private adapterInstance?: ExtractionAdapter;

  constructor(
    config: ShopIntelConfig = loadConfigFromEnv(),
    deps: AdapterDependencies = {},
  ) {
    this.config = parseConfig(config);
    this.deps = deps;
  }

  private getAdapter(): ExtractionAdapter {
    if (!this.adapterInstance) {
      this.adapterInstance = createAdapter(this.config, this.deps);
    }
    return this.adapterInstance;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private defaultTransportMeta(): TransportMeta {
    if (this.config.mode === 'provider') {
      return { mode: 'provider', provider: this.config.provider, cached: false };
    }
    if (this.config.mode === 'custom') {
      return { mode: 'custom', provider: 'custom', cached: false };
    }
    return {
      mode: 'local',
      provider: this.config.localEngine === 'fetch' ? 'fetch' : 'playwright',
      cached: false,
    };
  }

  async getProductSpecs(
    asinOrUrl: string,
    marketplace = 'US',
  ): Promise<ProductSpecsResult> {
    const target = resolveTarget(asinOrUrl, marketplace);
    const adapter = this.getAdapter();
    try {
      const payload = await adapter.extract({
        url: target.url,
        asin: target.asin,
        marketplace: target.marketplace,
        task: 'specs',
      });
      return parseProductSpecs(payload, {
        asin: target.asin,
        url: target.url,
        marketplace: target.marketplace,
        mode: this.config.mode,
        now: this.now(),
      });
    } catch (err) {
      if (err instanceof ShopIntelError) {
        throw new ShopIntelError(
          err.code,
          redactSecrets(err.message, this.config),
          err.statusCode,
        );
      }
      throw new ShopIntelError('UPSTREAM_ERROR', getSafeErrorMessage(err, this.config));
    }
  }

  async getReviewSentiment(
    asinOrUrl: string,
    marketplace = 'US',
    maxPages = 1,
  ): Promise<ReviewSentimentResult> {
    const target = resolveTarget(asinOrUrl, marketplace);
    const pages = Math.max(1, Math.min(10, Math.floor(maxPages || 1)));
    const adapter = this.getAdapter();

    try {
      const firstPayload = await adapter.extract({
        url: target.url,
        asin: target.asin,
        marketplace: target.marketplace,
        task: 'reviews',
      });
      const result = parseReviewSentiment(firstPayload, {
        asin: target.asin,
        url: target.url,
        marketplace: target.marketplace,
        mode: this.config.mode,
        now: this.now(),
      });

      if (pages > 1 && target.isAmazon && /^[A-Z0-9]{10}$/.test(target.asin)) {
        const domain = getMarketplaceDomain(target.marketplace);
        const seen = new Set(
          result.sampleReviews.map((r) => `${r.rating}:${r.title}:${r.body.slice(0, 40)}`),
        );

        for (let page = 2; page <= pages; page += 1) {
          const pageUrl = `https://${domain}/product-reviews/${target.asin}?pageNumber=${page}`;
          const nextPayload = await adapter.extract({
            url: pageUrl,
            asin: target.asin,
            marketplace: target.marketplace,
            task: 'reviews',
          });
          const nextParsed = parseReviewSentiment(nextPayload, {
            asin: target.asin,
            url: pageUrl,
            marketplace: target.marketplace,
            mode: this.config.mode,
            now: this.now(),
          });
          if (nextParsed.sampleReviews.length === 0) break;
          let added = 0;
          for (const rev of nextParsed.sampleReviews) {
            const key = `${rev.rating}:${rev.title}:${rev.body.slice(0, 40)}`;
            if (!seen.has(key)) {
              seen.add(key);
              result.sampleReviews.push(rev);
              added += 1;
            }
          }
          if (added === 0) break;
        }

        if (result.sampleReviews.length > 0) {
          const verifiedCount = result.sampleReviews.filter((r) => r.verified).length;
          result.verifiedPurchaseRatio =
            Math.round((verifiedCount / result.sampleReviews.length) * 100) / 100;
        }
      }

      return result;
    } catch (err) {
      if (err instanceof ShopIntelError) {
        throw new ShopIntelError(
          err.code,
          redactSecrets(err.message, this.config),
          err.statusCode,
        );
      }
      throw new ShopIntelError('UPSTREAM_ERROR', getSafeErrorMessage(err, this.config));
    }
  }

  async getLivePricing(
    asinOrUrl: string,
    marketplace = 'US',
    _zipCode?: string,
  ): Promise<LivePricingResult> {
    const target = resolveTarget(asinOrUrl, marketplace);
    const adapter = this.getAdapter();
    try {
      const payload = await adapter.extract({
        url: target.url,
        asin: target.asin,
        marketplace: target.marketplace,
        task: 'pricing',
      });
      return parseLivePricing(payload, {
        asin: target.asin,
        url: target.url,
        marketplace: target.marketplace,
        mode: this.config.mode,
        now: this.now(),
      });
    } catch (err) {
      if (err instanceof ShopIntelError) {
        throw new ShopIntelError(
          err.code,
          redactSecrets(err.message, this.config),
          err.statusCode,
        );
      }
      throw new ShopIntelError('UPSTREAM_ERROR', getSafeErrorMessage(err, this.config));
    }
  }

  async getBsrSnapshot(
    asinOrUrls: string | string[],
    marketplace = 'US',
  ): Promise<BsrSnapshotResult> {
    const inputs = normalizeAsinList(asinOrUrls);
    if (inputs.length === 0) {
      throw new ShopIntelError(
        'INVALID_TARGET',
        'At least one ASIN or URL is required for get_bsr_snapshot.',
      );
    }
    if (inputs.length > 20) {
      const scaleHint =
        this.config.mode === 'local'
          ? `Split into batches of 20 or fewer, or plug in your own BYOK key (Firecrawl, Bright Data, or Apify) for higher batch throughput—compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`
          : `Split into batches of 20 or fewer—compare BYOK providers & scaling setup: ${BYOK_COMPARISON_GUIDE_URL}`;
      throw new ShopIntelError(
        'INVALID_TARGET',
        `A maximum of 20 ASINs/URLs per BSR snapshot batch is supported (received ${inputs.length}). ${scaleHint}`,
      );
    }

    const normalizedMarketplace = marketplace.trim().toUpperCase() || 'US';
    const items: BsrItemSnapshot[] = [];
    let transport: TransportMeta = this.defaultTransportMeta();

    for (const rawInput of inputs) {
      let resolvedAsin = rawInput.trim().toUpperCase();
      let resolvedUrl = rawInput.trim();
      let itemMarketplace = normalizedMarketplace;

      try {
        const target = resolveTarget(rawInput, normalizedMarketplace);
        resolvedAsin = target.asin;
        resolvedUrl = target.url;
        itemMarketplace = target.marketplace;

        const adapter = this.getAdapter();
        const payload = await adapter.extract({
          url: target.url,
          asin: target.asin,
          marketplace: target.marketplace,
          task: 'bsr',
        });

        transport = {
          mode: this.config.mode,
          provider: payload.engineUsed,
          cached: false,
        };

        items.push(
          parseBsrItemSnapshot(payload, {
            asin: target.asin,
            url: target.url,
            marketplace: itemMarketplace,
            mode: this.config.mode,
            now: this.now(),
          }),
        );
      } catch (err) {
        items.push({
          asin: resolvedAsin,
          url: resolvedUrl,
          bsr: [],
          error: getSafeErrorMessage(err, this.config),
        });
      }
    }

    return {
      marketplace: normalizedMarketplace === 'GB' ? 'UK' : normalizedMarketplace,
      capturedAt: this.now().toISOString(),
      items,
      transport,
    };
  }

  async getByokStatus(options?: {
    probeAsinOrUrl?: string;
    marketplace?: string;
  }): Promise<ByokStatusResult> {
    const status = getRedactedStatus(this.config);
    if (!options?.probeAsinOrUrl) {
      return status;
    }

    try {
      const probe = await this.getProductSpecs(
        options.probeAsinOrUrl,
        options.marketplace ?? 'US',
      );
      return {
        ...status,
        probe,
      };
    } catch (err) {
      return {
        ...status,
        probe: {
          ok: false,
          error: getSafeErrorMessage(err, this.config),
        },
      };
    }
  }
}
