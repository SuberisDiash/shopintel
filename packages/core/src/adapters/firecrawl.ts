import { redactSecrets } from '../config.js';
import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ExtractionRequest,
  type RawExtractionPayload,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { fetchWithTimeout, resolveFetchImpl, safeReadErrorSnippet } from './base.js';

export const FIRECRAWL_SCRAPE_URL = 'https://api.firecrawl.dev/v2/scrape';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class FirecrawlAdapter implements ExtractionAdapter {
  readonly id = 'firecrawl';

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    if (!this.config.firecrawlApiKey) {
      throw new ShopIntelError(
        'MISSING_CREDENTIALS',
        'FIRECRAWL_API_KEY is required when SHOPINTEL_PROVIDER=firecrawl.',
      );
    }

    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);
    const res = await fetchWithTimeout(
      fetchImpl,
      FIRECRAWL_SCRAPE_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.firecrawlApiKey}`,
        },
        body: JSON.stringify({
          url: request.url,
          formats: ['rawHtml', 'markdown'],
        }),
      },
      this.config,
      'Firecrawl',
    );

    if (!res.ok) {
      const snippet = await safeReadErrorSnippet(res, this.config);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Firecrawl API returned HTTP ${res.status}${snippet ? `: ${snippet}` : ''}`,
        res.status,
      );
    }

    const json = await res.json();
    const root = isPlainObject(json) ? json : {};
    const data = isPlainObject(root.data) ? root.data : root;

    const html =
      typeof data.rawHtml === 'string' && data.rawHtml.length > 0
        ? data.rawHtml
        : typeof data.html === 'string'
          ? data.html
          : undefined;
    const markdown = typeof data.markdown === 'string' ? data.markdown : undefined;

    if (!html && !markdown) {
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        redactSecrets('Firecrawl response did not include html or markdown content.', this.config),
      );
    }

    return {
      html,
      markdown,
      engineUsed: 'firecrawl',
    };
  }
}
