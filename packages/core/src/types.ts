export type ShopIntelMode = 'local' | 'custom' | 'provider';
export type ShopIntelProvider = 'firecrawl' | 'brightdata' | 'apify';
export type ExtractionTask = 'specs' | 'reviews' | 'pricing' | 'bsr';
export type LocalEngine = 'auto' | 'playwright' | 'fetch';
export type BrightDataApiMode = 'auto' | 'datasets' | 'unlocker';

export interface ShopIntelConfig {
  mode: ShopIntelMode;
  provider?: ShopIntelProvider;
  autoDetected?: boolean;
  customEndpoint?: string;
  customToken?: string;
  firecrawlApiKey?: string;
  brightdataApiToken?: string;
  brightdataZone?: string;
  brightdataApiMode?: BrightDataApiMode;
  brightdataDatasetId?: string;
  apifyToken?: string;
  apifyActorId?: string;
  apifyMaxTotalChargeUsd?: number;
  apifyMemoryMb?: number;
  playwrightHeadless: boolean;
  requestDelayMs: number;
  timeoutMs: number;
  localEngine?: LocalEngine;
}

export type ShopIntelErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_TARGET'
  | 'MISSING_CREDENTIALS'
  | 'BLOCKED_OR_CAPTCHA'
  | 'UPSTREAM_ERROR'
  | 'TIMEOUT';

export class ShopIntelError extends Error {
  constructor(
    public readonly code: ShopIntelErrorCode,
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ShopIntelError';
  }
}

export interface RedactedShopIntelStatus {
  mode: ShopIntelMode;
  provider?: ShopIntelProvider;
  autoDetected?: boolean;
  endpointConfigured: boolean;
  credentialsConfigured: boolean;
  brightdataZone?: string;
  brightdataApiMode?: 'datasets' | 'unlocker';
  apifyMaxTotalChargeUsd?: number;
  apifyMemoryMb?: number;
  playwrightHeadless: boolean;
  requestDelayMs: number;
  timeoutMs?: number;
  guidance?: string;
}

export interface HttpResponseLike {
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<HttpResponseLike>;

export interface PlaywrightRunner {
  fetchHtml(
    url: string,
    options: { headless: boolean; timeoutMs?: number },
  ): Promise<string>;
}

export interface AdapterDependencies {
  fetchImpl?: FetchLike;
  playwrightRunner?: PlaywrightRunner;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export interface TransportMeta {
  mode: ShopIntelMode;
  provider?: ShopIntelProvider | 'playwright' | 'fetch' | 'custom';
  cached?: boolean;
}

export interface ProductSpecsResult {
  asin: string;
  url: string;
  marketplace: string;
  title: string;
  brand: string;
  fulfillment: 'FBA' | 'FBM' | 'Amazon' | 'Unknown';
  seller?: string;
  categoryPath: string[];
  bulletPoints: string[];
  specs: Record<string, string | number | boolean>;
  variations: Array<{ name: string; values: string[] }>;
  transport: TransportMeta;
  capturedAt: string;
}

export interface ReviewSentimentResult {
  asin: string;
  url: string;
  marketplace: string;
  averageRating: number | null;
  reviewCount: number | null;
  verifiedPurchaseRatio: number | null;
  starDistribution: Record<'5' | '4' | '3' | '2' | '1', number>;
  sentimentSummary: {
    praiseThemes: string[];
    defectThemes: string[];
    unansweredQuestions?: string[];
  };
  sampleReviews: Array<{
    rating: number;
    title: string;
    body: string;
    verified: boolean;
    date?: string;
  }>;
  transport: TransportMeta;
  capturedAt: string;
}

export interface LivePricingResult {
  asin: string;
  url: string;
  marketplace: string;
  currency: string;
  buyBoxPrice: number | null;
  listPrice: number | null;
  coupon: { type: 'fixed' | 'percent'; amount: number } | null;
  subscribeAndSavePercent: number | null;
  dealBadge: string | null;
  inStock: boolean;
  stockText?: string;
  offerCount: number | null;
  lowestOfferPrice: number | null;
  transport: TransportMeta;
  capturedAt: string;
}

export interface BsrEntry {
  category: string;
  rank: number;
}

export interface BsrItemSnapshot {
  asin: string;
  url: string;
  title?: string;
  price?: number | null;
  currency?: string;
  averageRating?: number | null;
  reviewCount?: number | null;
  bsr: BsrEntry[];
  error?: string;
}

export interface BsrSnapshotResult {
  marketplace: string;
  capturedAt: string;
  items: BsrItemSnapshot[];
  transport: TransportMeta;
}

export interface RawExtractionPayload {
  html?: string;
  markdown?: string;
  structured?: Record<string, unknown>;
  engineUsed: 'playwright' | 'fetch' | 'custom' | 'firecrawl' | 'brightdata' | 'apify';
}

export interface ExtractionRequest {
  url: string;
  asin: string;
  marketplace: string;
  task: ExtractionTask;
}

export interface ExtractionAdapter {
  readonly id: string;
  extract(request: ExtractionRequest): Promise<RawExtractionPayload>;
}

export interface ResolvedTarget {
  asin: string;
  url: string;
  marketplace: string;
  domain: string;
  isAmazon: boolean;
}

export interface ByokStatusResult extends RedactedShopIntelStatus {
  probe?: ProductSpecsResult | { ok: false; error: string };
}
