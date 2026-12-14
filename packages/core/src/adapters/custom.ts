import { redactSecrets, validateCustomEndpointUrl } from '../config.js';
import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ExtractionRequest,
  type RawExtractionPayload,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { fetchWithTimeout, resolveFetchImpl } from './base.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class CustomAdapter implements ExtractionAdapter {
  readonly id = 'custom';

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    const endpoint = validateCustomEndpointUrl(this.config.customEndpoint ?? '');
    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/html;q=0.9',
    };
    if (this.config.customToken) {
      headers.Authorization = `Bearer ${this.config.customToken}`;
    }

    const res = await fetchWithTimeout(
      fetchImpl,
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: request.url,
          asin: request.asin,
          marketplace: request.marketplace,
          task: request.task,
        }),
      },
      this.config,
      'Custom endpoint',
    );

    const rawText = await res.text();
    if (!res.ok) {
      const safeDetail = redactSecrets(rawText, this.config).replace(/\s+/g, ' ').trim().slice(0, 240);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        `Custom endpoint returned HTTP ${res.status}${safeDetail ? `: ${safeDetail}` : ''}`,
        res.status,
      );
    }

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        html: rawText,
        engineUsed: 'custom',
      };
    }

    if (!isPlainObject(parsed)) {
      return {
        html: rawText,
        engineUsed: 'custom',
      };
    }

    const dataObj = isPlainObject(parsed.data) ? parsed.data : undefined;
    const structured = isPlainObject(parsed.structured)
      ? parsed.structured
      : dataObj;

    const html =
      typeof parsed.html === 'string'
        ? parsed.html
        : typeof dataObj?.html === 'string'
          ? dataObj.html
          : undefined;

    const markdown =
      typeof parsed.markdown === 'string'
        ? parsed.markdown
        : typeof dataObj?.markdown === 'string'
          ? dataObj.markdown
          : undefined;

    return {
      html,
      markdown,
      structured,
      engineUsed: 'custom',
    };
  }
}
