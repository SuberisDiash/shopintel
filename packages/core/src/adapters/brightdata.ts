import {
  DEFAULT_BRIGHTDATA_ZONE,
  redactSecrets,
  resolveBrightDataApiMode,
} from '../config.js';
import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ExtractionRequest,
  type RawExtractionPayload,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { fetchWithTimeout, resolveFetchImpl } from './base.js';

export const BRIGHTDATA_REQUEST_URL = 'https://api.brightdata.com/request';
export const BRIGHTDATA_DATASETS_BASE_URL = 'https://api.brightdata.com/datasets/v3';
export const DEFAULT_BRIGHTDATA_AMAZON_DATASET_ID = 'gd_l7q7dkf244hwjntr0';
export const DEFAULT_BRIGHTDATA_FETCH_DATASET_ID = 'gd_m6gjtfmeh43we6cqc';
export const DEFAULT_BRIGHTDATA_POLL_INTERVAL_MS = 2000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNumericValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '');
    const match = cleaned.match(/-?\d+(?:\.\d+)?/);
    if (match) {
      const n = Number(match[0]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

export function isAmazonProductUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const isAmazonHost = /(^|\.)amazon\.[a-z.]{2,}$/i.test(parsed.hostname);
    if (!isAmazonHost) return false;
    return /\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN)\/[A-Za-z0-9]{10}(?:[/?#]|$)/i.test(
      parsed.pathname,
    );
  } catch {
    return false;
  }
}

function parseJsonOrNdjson(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) return undefined;

  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall back to NDJSON parsing
    const records: unknown[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const cleanLine = line.trim();
      if (!cleanLine) continue;
      try {
        records.push(JSON.parse(cleanLine));
      } catch {
        // Ignore non-JSON lines
      }
    }
    if (records.length > 0) {
      return records;
    }
    return undefined;
  }
}

function extractFirstRecord(parsed: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(parsed)) {
    const first = parsed.find((entry) => isPlainObject(entry));
    return isPlainObject(first) ? first : undefined;
  }
  if (isPlainObject(parsed)) {
    if (Array.isArray(parsed.items)) {
      const first = parsed.items.find((entry) => isPlainObject(entry));
      return isPlainObject(first) ? first : undefined;
    }
    return parsed;
  }
  return undefined;
}

function isSnapshotPendingObject(record: Record<string, unknown>): boolean {
  return (
    typeof record.snapshot_id === 'string' &&
    record.snapshot_id.trim().length > 0 &&
    record.title === undefined &&
    record.html === undefined &&
    record.markdown === undefined &&
    record.body === undefined &&
    record.final_price === undefined
  );
}

function normalizeBrightDataDatasetItem(item: Record<string, unknown>): {
  html?: string;
  markdown?: string;
  structured: Record<string, unknown>;
} {
  const html =
    typeof item.html === 'string' && item.html.length > 0
      ? item.html
      : typeof item.body === 'string' && item.body.length > 0
        ? item.body
        : typeof item.page_html === 'string' && item.page_html.length > 0
          ? item.page_html
          : undefined;

  const markdown =
    typeof item.markdown === 'string' && item.markdown.length > 0
      ? item.markdown
      : typeof item.content === 'string' && item.content.length > 0
        ? item.content
        : typeof item.text === 'string' && item.text.length > 0
          ? item.text
          : undefined;

  const structured: Record<string, unknown> = { ...item };

  // Features / bullet points
  if (Array.isArray(item.features)) {
    const bullets = item.features
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (bullets.length > 0) {
      structured.bulletPoints = bullets;
    }
  } else if (Array.isArray(item.bullet_points)) {
    const bullets = item.bullet_points
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    if (bullets.length > 0) {
      structured.bulletPoints = bullets;
    }
  }

  // Category path
  const categoryPath: string[] = [];
  if (Array.isArray(item.categories)) {
    for (const c of item.categories) {
      if (typeof c === 'string' && c.trim()) categoryPath.push(c.trim());
    }
  } else if (Array.isArray(item.categories_with_bsr)) {
    for (const entry of item.categories_with_bsr) {
      if (isPlainObject(entry)) {
        const cat =
          typeof entry.category === 'string'
            ? entry.category.trim()
            : typeof entry.category_name === 'string'
              ? entry.category_name.trim()
              : '';
        if (cat && !categoryPath.includes(cat)) categoryPath.push(cat);
      }
    }
  } else if (typeof item.department === 'string' && item.department.trim()) {
    categoryPath.push(item.department.trim());
  }
  if (categoryPath.length > 0) {
    structured.categoryPath = categoryPath;
  }

  // Specs
  const specs: Record<string, string | number | boolean> = {};
  if (isPlainObject(item.specs)) {
    for (const [k, v] of Object.entries(item.specs)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        specs[k] = v;
      }
    }
  }
  if (isPlainObject(item.specifications)) {
    for (const [k, v] of Object.entries(item.specifications)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        specs[k] = v;
      }
    }
  }
  if (Array.isArray(item.product_details)) {
    for (const detail of item.product_details) {
      if (isPlainObject(detail)) {
        const key =
          typeof detail.type === 'string'
            ? detail.type.trim()
            : typeof detail.key === 'string'
              ? detail.key.trim()
              : '';
        const val = detail.value;
        if (key && (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean')) {
          specs[key] = val;
        }
      }
    }
  }
  const extraSpecMap: Array<[string, unknown]> = [
    ['ASIN', item.asin],
    ['Model Number', item.model_number],
    ['Item Weight', item.item_weight],
    ['Dimensions', item.dimensions],
    ['Manufacturer', item.manufacturer],
    ['Date First Available', item.date_first_available],
    ['Image URL', item.image_url],
    ['Description', item.description],
  ];
  for (const [label, val] of extraSpecMap) {
    if (
      !(label in specs) &&
      typeof val === 'string' &&
      val.trim().length > 0
    ) {
      specs[label] = val.trim();
    }
  }
  if (Object.keys(specs).length > 0) {
    structured.specs = specs;
  }

  // Fulfillment & seller
  const seller =
    typeof item.buybox_seller === 'string' && item.buybox_seller.trim()
      ? item.buybox_seller.trim()
      : typeof item.seller_name === 'string' && item.seller_name.trim()
        ? item.seller_name.trim()
        : typeof item.sold_by === 'string' && item.sold_by.trim()
          ? item.sold_by.trim()
          : undefined;
  if (seller) {
    structured.seller = seller;
  }
  if (typeof structured.fulfillment !== 'string') {
    const shipsFrom = String(item.ships_from ?? item.fulfilled_by ?? '');
    const isAmazonFulfilled =
      item.buybox_is_amazon_fulfilled === true || /amazon/i.test(shipsFrom);
    if (seller && /amazon/i.test(seller)) {
      structured.fulfillment = 'Amazon';
    } else if (isAmazonFulfilled) {
      structured.fulfillment = 'FBA';
    } else if (seller) {
      structured.fulfillment = 'FBM';
    }
  }

  // Pricing
  if (item.final_price !== undefined && structured.buyBoxPrice === undefined) {
    const parsedPrice = parseNumericValue(item.final_price);
    if (parsedPrice !== null) {
      structured.buyBoxPrice = parsedPrice;
    }
  }
  if (item.initial_price !== undefined && structured.listPrice === undefined) {
    const parsedList = parseNumericValue(item.initial_price);
    if (parsedList !== null) {
      structured.listPrice = parsedList;
    }
  }
  if (typeof item.currency === 'string' && item.currency.trim()) {
    structured.currency = item.currency.trim();
  }
  if (typeof item.availability === 'string' && item.availability.trim()) {
    const availability = item.availability.trim();
    structured.stockText = availability;
    if (/currently unavailable|out of stock|temporarily out of stock/i.test(availability)) {
      structured.inStock = false;
    } else if (/in stock|available|only\s+\d+\s+left/i.test(availability)) {
      structured.inStock = true;
    }
  }
  if (typeof structured.dealBadge !== 'string') {
    const badge =
      typeof item.deal_badge === 'string' && item.deal_badge.trim()
        ? item.deal_badge.trim()
        : typeof item.badge === 'string' && item.badge.trim()
          ? item.badge.trim()
          : undefined;
    if (badge) structured.dealBadge = badge;
  }
  if (structured.offerCount === undefined) {
    const count =
      parseNumericValue(item.offers_count ?? item.number_of_sellers) ??
      (Array.isArray(item.other_sellers_prices) ? item.other_sellers_prices.length : null);
    if (count !== null) structured.offerCount = count;
  }

  // Reviews
  if (item.rating !== undefined && structured.averageRating === undefined) {
    const r = parseNumericValue(item.rating);
    if (r !== null) structured.averageRating = r;
  }
  if (item.reviews_count !== undefined && structured.reviewCount === undefined) {
    const rc = parseNumericValue(item.reviews_count);
    if (rc !== null) structured.reviewCount = rc;
  }
  if (!Array.isArray(structured.sampleReviews)) {
    if (Array.isArray(item.customer_reviews)) {
      structured.sampleReviews = item.customer_reviews
        .filter((entry): entry is Record<string, unknown> => isPlainObject(entry))
        .map((entry) => ({
          rating: parseNumericValue(entry.rating ?? entry.stars) ?? 0,
          title: typeof entry.title === 'string' ? entry.title.trim() : '',
          body:
            typeof entry.body === 'string'
              ? entry.body.trim()
              : typeof entry.review_text === 'string'
                ? entry.review_text.trim()
                : typeof entry.text === 'string'
                  ? entry.text.trim()
                  : '',
          verified: Boolean(entry.verified ?? entry.is_verified ?? entry.verified_purchase),
          ...(typeof entry.date === 'string'
            ? { date: entry.date }
            : typeof entry.review_date === 'string'
              ? { date: entry.review_date }
              : {}),
        }));
    } else if (typeof item.top_review === 'string' && item.top_review.trim()) {
      structured.sampleReviews = [
        {
          rating: parseNumericValue(item.rating) ?? 0,
          title: 'Top Review',
          body: item.top_review.trim(),
          verified: true,
        },
      ];
    }
  }

  // BSR
  const bsrEntries: Array<{ category: string; rank: number }> = [];
  const seenBsr = new Set<string>();
  const addBsr = (category: string, rank: number | null) => {
    const cleanCat = category.trim();
    if (!cleanCat || rank === null || !Number.isFinite(rank) || rank <= 0) return;
    const key = `${cleanCat.toLowerCase()}::${rank}`;
    if (!seenBsr.has(key)) {
      seenBsr.add(key);
      bsrEntries.push({ category: cleanCat, rank });
    }
  };

  if (Array.isArray(item.categories_with_bsr)) {
    for (const entry of item.categories_with_bsr) {
      if (isPlainObject(entry)) {
        const cat =
          typeof entry.category === 'string'
            ? entry.category
            : typeof entry.category_name === 'string'
              ? entry.category_name
              : '';
        addBsr(cat, parseNumericValue(entry.rank ?? entry.bs_rank));
      }
    }
  }
  const rootBsRank = parseNumericValue(item.root_bs_rank);
  if (rootBsRank !== null) {
    const rootCat =
      (typeof item.root_bs_category === 'string' && item.root_bs_category.trim()) ||
      categoryPath[0] ||
      (typeof item.department === 'string' && item.department.trim()) ||
      'Amazon';
    addBsr(rootCat, rootBsRank);
  }
  const bsRank = parseNumericValue(item.bs_rank);
  if (bsRank !== null) {
    const subCat =
      (typeof item.bs_category === 'string' && item.bs_category.trim()) ||
      categoryPath[categoryPath.length - 1] ||
      (typeof item.root_bs_category === 'string' && item.root_bs_category.trim()) ||
      (typeof item.department === 'string' && item.department.trim()) ||
      'Amazon';
    addBsr(subCat, bsRank);
  }
  if (bsrEntries.length > 0) {
    structured.bsr = bsrEntries;
  }

  return { html, markdown, structured };
}

export class BrightDataAdapter implements ExtractionAdapter {
  readonly id = 'brightdata';

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  private nowMs(): number {
    return this.deps.now ? this.deps.now().getTime() : Date.now();
  }

  private async sleep(ms: number): Promise<void> {
    if (this.deps.sleep) {
      await this.deps.sleep(ms);
      return;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private configForRemainingTime(deadline: number): ShopIntelConfig {
    const remaining = deadline - this.nowMs();
    if (remaining <= 0) {
      throw new ShopIntelError(
        'TIMEOUT',
        `Bright Data Datasets request timed out after ${this.config.timeoutMs}ms.`,
      );
    }
    return {
      ...this.config,
      timeoutMs: Math.max(1, remaining),
    };
  }

  private async extractWithUnlocker(request: ExtractionRequest): Promise<RawExtractionPayload> {
    const zone = this.config.brightdataZone || DEFAULT_BRIGHTDATA_ZONE;
    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);

    const res = await fetchWithTimeout(
      fetchImpl,
      BRIGHTDATA_REQUEST_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.brightdataApiToken}`,
        },
        body: JSON.stringify({
          zone,
          url: request.url,
          format: 'raw',
        }),
      },
      this.config,
      'Bright Data',
    );

    const rawText = await res.text();
    if (!res.ok) {
      const safeDetail = redactSecrets(rawText, this.config)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Bright Data API returned HTTP ${res.status}${safeDetail ? `: ${safeDetail}` : ''}`,
        res.status,
      );
    }

    let html = rawText;
    try {
      const parsed = JSON.parse(rawText);
      if (isPlainObject(parsed)) {
        if (typeof parsed.html === 'string') {
          html = parsed.html;
        } else if (typeof parsed.body === 'string') {
          html = parsed.body;
        }
      }
    } catch {
      // Raw HTML string response
    }

    return {
      html,
      engineUsed: 'brightdata',
    };
  }

  private async extractWithDatasets(request: ExtractionRequest): Promise<RawExtractionPayload> {
    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);
    const datasetId =
      this.config.brightdataDatasetId ||
      (isAmazonProductUrl(request.url)
        ? DEFAULT_BRIGHTDATA_AMAZON_DATASET_ID
        : DEFAULT_BRIGHTDATA_FETCH_DATASET_ID);

    const scrapeUrl =
      `${BRIGHTDATA_DATASETS_BASE_URL}/scrape?dataset_id=${encodeURIComponent(datasetId)}` +
      '&notify=false&include_errors=true';

    const requestBody =
      datasetId === DEFAULT_BRIGHTDATA_FETCH_DATASET_ID
        ? { input: [{ url: request.url }], limit_per_input: null }
        : { input: [{ url: request.url }] };

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.config.brightdataApiToken}`,
    };

    const deadline = this.nowMs() + this.config.timeoutMs;
    const res = await fetchWithTimeout(
      fetchImpl,
      scrapeUrl,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(requestBody),
      },
      this.configForRemainingTime(deadline),
      'Bright Data Datasets',
    );

    const rawText = await res.text();
    if (!res.ok) {
      const safeDetail = redactSecrets(rawText, this.config)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 240);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Bright Data Datasets API returned HTTP ${res.status}${safeDetail ? `: ${safeDetail}` : ''}`,
        res.status,
      );
    }

    const parsed = parseJsonOrNdjson(rawText);
    let record = extractFirstRecord(parsed);

    if (res.status === 202 || (record && isSnapshotPendingObject(record))) {
      const snapshotId =
        record && typeof record.snapshot_id === 'string' ? record.snapshot_id.trim() : '';
      if (!snapshotId) {
        throw new ShopIntelError(
          'UPSTREAM_ERROR',
          'Bright Data Datasets returned HTTP 202 without a snapshot_id.',
          res.status,
        );
      }

      const progressUrl = `${BRIGHTDATA_DATASETS_BASE_URL}/progress/${encodeURIComponent(snapshotId)}`;
      const maxPolls = Math.max(
        1,
        Math.ceil(this.config.timeoutMs / DEFAULT_BRIGHTDATA_POLL_INTERVAL_MS) + 2,
      );

      let ready = false;
      for (let attempt = 0; attempt < maxPolls; attempt += 1) {
        const progRes = await fetchWithTimeout(
          fetchImpl,
          progressUrl,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${this.config.brightdataApiToken}`,
            },
          },
          this.configForRemainingTime(deadline),
          'Bright Data Datasets progress',
        );

        const progText = await progRes.text();
        if (!progRes.ok) {
          const safeDetail = redactSecrets(progText, this.config)
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 240);
          throw new ShopIntelError(
            'UPSTREAM_ERROR',
            `Bright Data Datasets progress returned HTTP ${progRes.status}${safeDetail ? `: ${safeDetail}` : ''}`,
            progRes.status,
          );
        }

        const progParsed = parseJsonOrNdjson(progText);
        const statusRaw = isPlainObject(progParsed) ? String(progParsed.status ?? '') : '';
        const statusLower = statusRaw.trim().toLowerCase();

        if (statusLower === 'ready') {
          ready = true;
          break;
        }
        if (
          statusLower === 'failed' ||
          statusLower === 'error' ||
          statusLower === 'cancelled' ||
          statusLower === 'canceled'
        ) {
          throw new ShopIntelError(
            'UPSTREAM_ERROR',
            `Bright Data Datasets snapshot ${snapshotId} failed (status=${statusLower}).`,
          );
        }

        const remaining = deadline - this.nowMs();
        if (remaining <= 0) {
          throw new ShopIntelError(
            'TIMEOUT',
            `Bright Data Datasets snapshot ${snapshotId} timed out after ${this.config.timeoutMs}ms.`,
          );
        }
        await this.sleep(Math.min(DEFAULT_BRIGHTDATA_POLL_INTERVAL_MS, remaining));
      }

      if (!ready) {
        throw new ShopIntelError(
          'TIMEOUT',
          `Bright Data Datasets snapshot ${snapshotId} timed out after ${this.config.timeoutMs}ms.`,
        );
      }

      const snapshotUrl = `${BRIGHTDATA_DATASETS_BASE_URL}/snapshot/${encodeURIComponent(snapshotId)}?format=json`;
      const snapRes = await fetchWithTimeout(
        fetchImpl,
        snapshotUrl,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.config.brightdataApiToken}`,
          },
        },
        this.configForRemainingTime(deadline),
        'Bright Data Datasets snapshot',
      );

      const snapText = await snapRes.text();
      if (!snapRes.ok) {
        const safeDetail = redactSecrets(snapText, this.config)
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 240);
        throw new ShopIntelError(
          'UPSTREAM_ERROR',
          `Bright Data Datasets snapshot returned HTTP ${snapRes.status}${safeDetail ? `: ${safeDetail}` : ''}`,
          snapRes.status,
        );
      }

      record = extractFirstRecord(parseJsonOrNdjson(snapText));
    }

    if (!record) {
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        'Bright Data Datasets response was empty.',
      );
    }

    const hasUsableContent = Boolean(
      record.title ||
        record.html ||
        record.body ||
        record.page_html ||
        record.markdown ||
        record.content ||
        record.text ||
        record.final_price !== undefined,
    );
    if (typeof record.error === 'string' && record.error.trim().length > 0 && !hasUsableContent) {
      const safeErr = redactSecrets(record.error, this.config).slice(0, 240);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Bright Data Datasets item error: ${safeErr}`,
      );
    }

    const normalized = normalizeBrightDataDatasetItem(record);
    return {
      html: normalized.html,
      markdown: normalized.markdown,
      structured: normalized.structured,
      engineUsed: 'brightdata',
    };
  }

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    if (!this.config.brightdataApiToken) {
      throw new ShopIntelError(
        'MISSING_CREDENTIALS',
        'BRIGHTDATA_API_TOKEN (or BRIGHTDATA_API_KEY) is required when SHOPINTEL_PROVIDER=brightdata.',
      );
    }

    const resolvedMode = resolveBrightDataApiMode(this.config);
    if (resolvedMode === 'unlocker') {
      return this.extractWithUnlocker(request);
    }
    return this.extractWithDatasets(request);
  }
}
