import {
  type AdapterDependencies,
  type ExtractionAdapter,
  type ShopIntelConfig,
  ShopIntelError,
} from '../types.js';
import { ApifyAdapter } from './apify.js';
import { BrightDataAdapter } from './brightdata.js';
import { CustomAdapter } from './custom.js';
import { FirecrawlAdapter } from './firecrawl.js';
import { LocalAdapter } from './local.js';

export * from './base.js';
export { ApifyAdapter } from './apify.js';
export { BrightDataAdapter } from './brightdata.js';
export { CustomAdapter } from './custom.js';
export { FirecrawlAdapter } from './firecrawl.js';
export { LocalAdapter, isBlockedOrCaptchaHtml } from './local.js';

export function createAdapter(
  config: ShopIntelConfig,
  deps: AdapterDependencies = {},
): ExtractionAdapter {
  if (config.mode === 'local') {
    return new LocalAdapter(config, deps);
  }
  if (config.mode === 'custom') {
    return new CustomAdapter(config, deps);
  }
  if (config.mode === 'provider') {
    if (!config.provider) {
      throw new ShopIntelError(
        'INVALID_CONFIG',
        'SHOPINTEL_PROVIDER must be set to firecrawl, brightdata, or apify when SHOPINTEL_MODE=provider.',
      );
    }
    if (config.provider === 'firecrawl') {
      return new FirecrawlAdapter(config, deps);
    }
    if (config.provider === 'brightdata') {
      return new BrightDataAdapter(config, deps);
    }
    if (config.provider === 'apify') {
      return new ApifyAdapter(config, deps);
    }
  }

  throw new ShopIntelError(
    'INVALID_CONFIG',
    `Unsupported adapter configuration (mode=${config.mode}, provider=${String(config.provider)}).`,
  );
}
