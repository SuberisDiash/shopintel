import { BYOK_COMPARISON_GUIDE_URL, redactSecrets } from '../config.js';
import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ExtractionRequest,
  type HttpResponseLike,
  type RawExtractionPayload,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { fetchWithTimeout, resolveFetchImpl, safeReadErrorSnippet } from './base.js';

const DEFAULT_LOCAL_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

const CAPTCHA_SIGNALS = [
  /robot check/i,
  /enter the characters you see below/i,
  /type the characters you see in this image/i,
  /\/errors\/validatecaptcha/i,
  /automated access to amazon data/i,
  /sorry, we just need to make sure you're not a robot/i,
];

export function isBlockedOrCaptchaHtml(html: string): boolean {
  if (!html) return false;
  return CAPTCHA_SIGNALS.some((pattern) => pattern.test(html));
}

function buildBlockedGuidance(reason: string): string {
  return (
    `${reason} Increase SHOPINTEL_REQUEST_DELAY_MS for gentler local fetching, ` +
    `or plug in your own BYOK key (Firecrawl, Bright Data, or Apify) for higher throughput—compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`
  );
}

function buildLocalFailureGuidance(reason: string): string {
  return (
    `${reason} For higher reliability beyond local mode, plug in your own BYOK key (Firecrawl, Bright Data, or Apify)—compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`
  );
}

function isPlaywrightUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as Error & { code?: string }).code;
  if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') {
    return true;
  }
  const msg = err.message.toLowerCase();
  return (
    msg.includes('cannot find package') ||
    msg.includes('cannot find module') ||
    msg.includes("executable doesn't exist") ||
    msg.includes('browsertype.launch') ||
    msg.includes('failed to launch')
  );
}

export class LocalAdapter implements ExtractionAdapter {
  readonly id = 'local';
  private queue: Promise<void> = Promise.resolve();
  private lastRequestStartedAt: number | null = null;

  constructor(
    private readonly config: ShopIntelConfig,
    private readonly deps: AdapterDependencies = {},
  ) {}

  private nowMs(): number {
    return this.deps.now ? this.deps.now().getTime() : Date.now();
  }

  private async sleepMs(ms: number): Promise<void> {
    if (ms <= 0) return;
    if (this.deps.sleep) {
      await this.deps.sleep(ms);
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      if (this.lastRequestStartedAt !== null && this.config.requestDelayMs > 0) {
        const elapsed = Math.max(0, this.nowMs() - this.lastRequestStartedAt);
        const waitMs = Math.max(0, this.config.requestDelayMs - elapsed);
        if (waitMs > 0) {
          await this.sleepMs(waitMs);
        }
      }
      this.lastRequestStartedAt = this.nowMs();
      return work();
    });

    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async tryPlaywright(url: string): Promise<string | null> {
    if (this.deps.playwrightRunner) {
      try {
        return await this.deps.playwrightRunner.fetchHtml(url, {
          headless: this.config.playwrightHeadless,
          timeoutMs: this.config.timeoutMs,
        });
      } catch (err) {
        if (err instanceof ShopIntelError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        const name = err instanceof Error ? err.name : '';
        if (name === 'TimeoutError' || name === 'AbortError') {
          throw new ShopIntelError(
            'TIMEOUT',
            buildLocalFailureGuidance(
              `Playwright fetch timed out after ${this.config.timeoutMs}ms: ${redactSecrets(msg, this.config)}.`,
            ),
          );
        }
        if (this.config.localEngine !== 'playwright' && isPlaywrightUnavailableError(err)) {
          return null;
        }
        throw new ShopIntelError(
          'UPSTREAM_ERROR',
          buildLocalFailureGuidance(`Playwright fetch failed: ${redactSecrets(msg, this.config)}.`),
        );
      }
    }

    let pw: { chromium?: { launch: (opts: { headless: boolean }) => Promise<{
      newPage: () => Promise<{
        goto: (u: string, opts: { waitUntil: 'domcontentloaded'; timeout: number }) => Promise<{ status: () => number } | null>;
        content: () => Promise<string>;
      }>;
      close: () => Promise<void>;
    }> } };
    try {
      const moduleName = 'playwright';
      pw = (await import(moduleName)) as typeof pw;
    } catch (err) {
      if (this.config.localEngine === 'playwright') {
        throw new ShopIntelError(
          'UPSTREAM_ERROR',
          buildLocalFailureGuidance(
            `Playwright is not installed (${redactSecrets(err instanceof Error ? err.message : String(err), this.config)}).`,
          ),
        );
      }
      return null;
    }

    if (!pw.chromium?.launch) {
      if (this.config.localEngine === 'playwright') {
        throw new ShopIntelError(
          'UPSTREAM_ERROR',
          buildLocalFailureGuidance('Playwright chromium launcher is unavailable.'),
        );
      }
      return null;
    }

    let browser: Awaited<ReturnType<typeof pw.chromium.launch>> | undefined;
    try {
      browser = await pw.chromium.launch({ headless: this.config.playwrightHeadless });
      const page = await browser.newPage();
      const response = await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: this.config.timeoutMs,
      });
      const status = response?.status();
      if (status === 403 || status === 429 || status === 503) {
        throw new ShopIntelError(
          'BLOCKED_OR_CAPTCHA',
          buildBlockedGuidance(
            `Amazon challenged or rate-limited this local Playwright request (HTTP ${status}).`,
          ),
          status,
        );
      }
      return await page.content();
    } catch (err) {
      if (err instanceof ShopIntelError) throw err;
      if (this.config.localEngine === 'auto' && isPlaywrightUnavailableError(err)) {
        return null;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof Error && (err.name === 'TimeoutError' || /timeout/i.test(msg))) {
        throw new ShopIntelError(
          'TIMEOUT',
          buildLocalFailureGuidance(
            `Local Playwright navigation timed out after ${this.config.timeoutMs}ms.`,
          ),
        );
      }
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        buildLocalFailureGuidance(`Local Playwright error: ${redactSecrets(msg, this.config)}.`),
      );
    } finally {
      if (browser) {
        await browser.close().catch(() => undefined);
      }
    }
  }

  private async fetchWithLocalHttp(url: string): Promise<RawExtractionPayload> {
    const fetchImpl = resolveFetchImpl(this.deps.fetchImpl);
    let res: HttpResponseLike;
    try {
      res = await fetchWithTimeout(
        fetchImpl,
        url,
        {
          method: 'GET',
          headers: DEFAULT_LOCAL_HEADERS,
        },
        this.config,
        'Local HTTP',
      );
    } catch (err) {
      if (err instanceof ShopIntelError) {
        throw new ShopIntelError(
          err.code,
          buildLocalFailureGuidance(`${err.message}.`),
          err.statusCode,
        );
      }
      throw err;
    }

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      throw new ShopIntelError(
        'BLOCKED_OR_CAPTCHA',
        buildBlockedGuidance(
          `Amazon challenged or rate-limited this local request (HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}).`,
        ),
        res.status,
      );
    }

    if (!res.ok) {
      const snippet = await safeReadErrorSnippet(res, this.config);
      throw new ShopIntelError(
        'UPSTREAM_ERROR',
        buildLocalFailureGuidance(
          `Local fetch failed with HTTP ${res.status}${snippet ? `: ${snippet}` : ''}.`,
        ),
        res.status,
      );
    }

    const html = await res.text();
    if (isBlockedOrCaptchaHtml(html)) {
      throw new ShopIntelError(
        'BLOCKED_OR_CAPTCHA',
        buildBlockedGuidance('Amazon returned a CAPTCHA or Robot Check challenge page in local mode.'),
      );
    }

    return {
      html,
      engineUsed: 'fetch',
    };
  }

  async extract(request: ExtractionRequest): Promise<RawExtractionPayload> {
    return this.enqueue(async () => {
      const engine = this.config.localEngine ?? 'auto';
      if (engine !== 'fetch') {
        const html = await this.tryPlaywright(request.url);
        if (html !== null) {
          if (isBlockedOrCaptchaHtml(html)) {
            throw new ShopIntelError(
              'BLOCKED_OR_CAPTCHA',
              buildBlockedGuidance('Amazon returned a CAPTCHA or Robot Check challenge page in local mode.'),
            );
          }
          return {
            html,
            engineUsed: 'playwright',
          };
        }
      }

      return this.fetchWithLocalHttp(request.url);
    });
  }
}
