import { DEFAULT_BRIGHTDATA_ZONE, redactSecrets } from '../config.js';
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class BrightDataAdapter implements ExtractionAdapter {
  readonly id = 'brightdata';

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    if (!this.config.brightdataApiToken) {
      throw new ShopIntelError(
        'MISSING_CREDENTIALS',
        'BRIGHTDATA_API_TOKEN is required when SHOPINTEL_PROVIDER=brightdata.',
      );
    }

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
      const safeDetail = redactSecrets(rawText, this.config).replace(/\s+/g, ' ').trim().slice(0, 240);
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
}
