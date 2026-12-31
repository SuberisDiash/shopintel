#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Readable, type Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { BYOK_COMPARISON_GUIDE_URL, loadConfigFromEnv, redactSecrets } from './config.js';
import {
  SHOPINTEL_MCP_SERVER_NAME,
  SHOPINTEL_MCP_SERVER_VERSION,
  startMcpStdioServer,
} from './mcp-server.js';
import { ShopIntelService } from './service.js';
import {
  type AdapterDependencies,
  type BsrSnapshotResult,
  type ByokStatusResult,
  type LivePricingResult,
  type ProductSpecsResult,
  type ReviewSentimentResult,
  type ShopIntelConfig,
  ShopIntelError,
} from './types.js';

export type OutputFormat = 'json' | 'markdown';

export interface CliDependencies {
  env?: Record<string, string | undefined>;
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
  adapterDeps?: AdapterDependencies;
  service?: ShopIntelService;
}

interface ParsedFlags {
  positionals: string[];
  marketplace: string;
  format: OutputFormat;
  maxPages: number;
  zipCode?: string;
  probe?: string;
}

const HELP_TEXT = `${SHOPINTEL_MCP_SERVER_NAME} v${SHOPINTEL_MCP_SERVER_VERSION}

Usage:
  shopintel [serve | --stdio]
  shopintel specs <asinOrUrl> [--marketplace US] [--format json|markdown]
  shopintel reviews <asinOrUrl> [--marketplace US] [--max-pages 1] [--format json|markdown]
  shopintel pricing <asinOrUrl> [--marketplace US] [--zip 10001] [--format json|markdown]
  shopintel bsr <asinOrUrl...> [--marketplace US] [--format json|markdown]
  shopintel status [--probe <asinOrUrl>] [--marketplace US] [--format json|markdown]
  shopintel --help | -h | help
  shopintel --version | -v

Environment:
  1-Env-Var Quick BYOK Setup (auto-detects mode & provider when SHOPINTEL_MODE is unset):
  BRIGHTDATA_API_KEY / BRIGHTDATA_API_TOKEN  Bright Data BYOK key (no-card Datasets v3 by default)
  APIFY_API_TOKEN / APIFY_TOKEN              Apify BYOK token (default Actor: junglee~Amazon-crawler)
  FIRECRAWL_API_KEY                          Firecrawl BYOK API key (v2 rawHtml + markdown)

  Optional Overrides & Guardrails:
  SHOPINTEL_MODE                 local (default if no keys), custom, or provider
  SHOPINTEL_PROVIDER             firecrawl, brightdata, or apify (override auto-detection)
  SHOPINTEL_API_ENDPOINT         Custom relay URL (auto-selects custom mode if SHOPINTEL_MODE unset)
  SHOPINTEL_API_TOKEN            Optional Bearer token for custom relay
  BRIGHTDATA_ZONE                Optional Web Unlocker zone (leave unset for no-card Datasets v3)
  BRIGHTDATA_API_MODE            auto (default), datasets, or unlocker
  BRIGHTDATA_DATASET_ID          Optional Bright Data Datasets v3 dataset ID override
  APIFY_ACTOR_ID                 Optional Apify Actor override (default: junglee~Amazon-crawler)
  APIFY_MAX_TOTAL_CHARGE_USD     Optional Apify per-run max charge guardrail in USD
  APIFY_MEMORY_MB                Optional Apify Actor memory limit in MB
  SHOPINTEL_TIMEOUT_MS           Request timeout in ms (defaults: 20s local, 45s firecrawl, 60s brightdata/apify)
  SHOPINTEL_PLAYWRIGHT_HEADLESS  true (default) or false
  SHOPINTEL_REQUEST_DELAY_MS     Local inter-request delay in ms (default: 2000)
  SHOPINTEL_DEBUG                Set to 1 to emit MCP stdio diagnostics on stderr

Scaling Beyond Local Mode (Strict BYOK):
  Compare Firecrawl vs. Bright Data vs. Apify & setup guide:
  ${BYOK_COMPARISON_GUIDE_URL}
`;

function buildFallbackSecretConfig(
  env: Record<string, string | undefined>,
): Partial<ShopIntelConfig> {
  return {
    firecrawlApiKey: env.FIRECRAWL_API_KEY,
    brightdataApiToken: env.BRIGHTDATA_API_TOKEN || env.BRIGHTDATA_API_KEY,
    apifyToken: env.APIFY_TOKEN || env.APIFY_API_TOKEN,
    customToken: env.SHOPINTEL_API_TOKEN,
  };
}

function writeLine(stream: Writable, text: string): void {
  stream.write(text.endsWith('\n') ? text : `${text}\n`);
}

function parseCliArgs(args: string[]): ParsedFlags {
  const positionals: string[] = [];
  let marketplace = 'US';
  let format: OutputFormat = 'json';
  let maxPages = 1;
  let zipCode: string | undefined;
  let probe: string | undefined;

  const takeValue = (flag: string, inlineValue: string | undefined, idx: number): [string, number] => {
    if (inlineValue !== undefined) {
      return [inlineValue, idx];
    }
    const next = args[idx + 1];
    if (next === undefined || next.startsWith('-')) {
      throw new ShopIntelError('INVALID_CONFIG', `Flag ${flag} requires a value.`);
    }
    return [next, idx + 1];
  };

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }

    const eqIdx = token.indexOf('=');
    const flag = eqIdx === -1 ? token : token.slice(0, eqIdx);
    const inlineValue = eqIdx === -1 ? undefined : token.slice(eqIdx + 1);

    if (flag === '--marketplace') {
      const [val, nextIdx] = takeValue(flag, inlineValue, i);
      marketplace = val.trim() || 'US';
      i = nextIdx;
    } else if (flag === '--format') {
      const [val, nextIdx] = takeValue(flag, inlineValue, i);
      const normalized = val.trim().toLowerCase();
      if (normalized !== 'json' && normalized !== 'markdown') {
        throw new ShopIntelError(
          'INVALID_CONFIG',
          `Invalid --format "${val}". Expected "json" or "markdown".`,
        );
      }
      format = normalized;
      i = nextIdx;
    } else if (flag === '--max-pages') {
      const [val, nextIdx] = takeValue(flag, inlineValue, i);
      const num = Number(val.trim());
      if (!Number.isInteger(num) || num < 1 || num > 10) {
        throw new ShopIntelError(
          'INVALID_CONFIG',
          `Invalid --max-pages "${val}". Expected an integer between 1 and 10.`,
        );
      }
      maxPages = num;
      i = nextIdx;
    } else if (flag === '--zip') {
      const [val, nextIdx] = takeValue(flag, inlineValue, i);
      zipCode = val.trim();
      i = nextIdx;
    } else if (flag === '--probe') {
      const [val, nextIdx] = takeValue(flag, inlineValue, i);
      probe = val.trim();
      i = nextIdx;
    } else {
      throw new ShopIntelError('INVALID_CONFIG', `Unknown option "${flag}".`);
    }
  }

  return { positionals, marketplace, format, maxPages, zipCode, probe };
}

function formatProductSpecsMarkdown(res: ProductSpecsResult): string {
  const lines = [
    `# ${res.title || res.asin}`,
    '',
    `- **ASIN:** ${res.asin}`,
    `- **Marketplace:** ${res.marketplace}`,
    `- **Brand:** ${res.brand || 'Unknown'}`,
    `- **Fulfillment:** ${res.fulfillment}`,
  ];
  if (res.seller) {
    lines.push(`- **Seller:** ${res.seller}`);
  }
  lines.push(`- **URL:** ${res.url}`);
  if (res.categoryPath.length > 0) {
    lines.push(`- **Category:** ${res.categoryPath.join(' > ')}`);
  }
  if (res.bulletPoints.length > 0) {
    lines.push('', '## Highlights', ...res.bulletPoints.map((b) => `- ${b}`));
  }
  const specEntries = Object.entries(res.specs);
  if (specEntries.length > 0) {
    lines.push('', '## Specifications', ...specEntries.map(([k, v]) => `- **${k}:** ${String(v)}`));
  }
  if (res.variations.length > 0) {
    lines.push(
      '',
      '## Variations',
      ...res.variations.map((v) => `- **${v.name}:** ${v.values.join(', ')}`),
    );
  }
  lines.push('', `Captured: ${res.capturedAt}`);
  return lines.join('\n');
}

function formatReviewSentimentMarkdown(res: ReviewSentimentResult): string {
  const lines = [
    `# Review Sentiment: ${res.asin}`,
    '',
    `- **Marketplace:** ${res.marketplace}`,
    `- **Average Rating:** ${res.averageRating ?? 'N/A'}`,
    `- **Review Count:** ${res.reviewCount ?? 'N/A'}`,
    `- **Verified Purchase Ratio:** ${res.verifiedPurchaseRatio ?? 'N/A'}`,
    '',
    '## Star Distribution',
    `- 5 star: ${res.starDistribution['5']}%`,
    `- 4 star: ${res.starDistribution['4']}%`,
    `- 3 star: ${res.starDistribution['3']}%`,
    `- 2 star: ${res.starDistribution['2']}%`,
    `- 1 star: ${res.starDistribution['1']}%`,
  ];

  if (res.sentimentSummary.praiseThemes.length > 0) {
    lines.push(
      '',
      '## Praise Themes',
      ...res.sentimentSummary.praiseThemes.map((t) => `- ${t}`),
    );
  }
  if (res.sentimentSummary.defectThemes.length > 0) {
    lines.push(
      '',
      '## Defect Themes',
      ...res.sentimentSummary.defectThemes.map((t) => `- ${t}`),
    );
  }
  if (res.sampleReviews.length > 0) {
    lines.push(
      '',
      '## Sample Reviews',
      ...res.sampleReviews.map(
        (r) =>
          `- **${r.rating}/5** ${r.title}${r.verified ? ' (Verified)' : ''}: ${r.body}`,
      ),
    );
  }
  lines.push('', `Captured: ${res.capturedAt}`);
  return lines.join('\n');
}

function formatLivePricingMarkdown(res: LivePricingResult): string {
  const lines = [
    `# Live Pricing: ${res.asin}`,
    '',
    `- **Marketplace:** ${res.marketplace}`,
    `- **Currency:** ${res.currency}`,
    `- **Buy Box Price:** ${res.buyBoxPrice ?? 'N/A'}`,
    `- **List Price:** ${res.listPrice ?? 'N/A'}`,
    `- **Coupon:** ${res.coupon ? `${res.coupon.amount} (${res.coupon.type})` : 'None'}`,
    `- **Subscribe & Save:** ${res.subscribeAndSavePercent !== null ? `${res.subscribeAndSavePercent}%` : 'N/A'}`,
    `- **Deal Badge:** ${res.dealBadge ?? 'None'}`,
    `- **In Stock:** ${res.inStock ? 'Yes' : 'No'}${res.stockText ? ` (${res.stockText})` : ''}`,
    `- **Offer Count:** ${res.offerCount ?? 'N/A'}`,
    `- **Lowest Offer Price:** ${res.lowestOfferPrice ?? 'N/A'}`,
    '',
    `Captured: ${res.capturedAt}`,
  ];
  return lines.join('\n');
}

function formatBsrSnapshotMarkdown(res: BsrSnapshotResult): string {
  const lines = [
    `# BSR Snapshot (${res.marketplace})`,
    '',
    `Captured: ${res.capturedAt}`,
  ];
  for (const item of res.items) {
    lines.push('', `## ${item.asin}${item.title ? ` — ${item.title}` : ''}`);
    if (item.error) {
      lines.push(`- **Error:** ${item.error}`);
      continue;
    }
    if (item.price !== undefined) {
      lines.push(`- **Price:** ${item.price ?? 'N/A'}${item.currency ? ` ${item.currency}` : ''}`);
    }
    if (item.averageRating !== undefined) {
      lines.push(`- **Rating:** ${item.averageRating ?? 'N/A'} (${item.reviewCount ?? 0} reviews)`);
    }
    if (item.bsr.length > 0) {
      lines.push(
        ...item.bsr.map((entry) => `- #${entry.rank} in ${entry.category}`),
      );
    } else {
      lines.push('- No BSR ranks found.');
    }
  }
  return lines.join('\n');
}

function formatStatusMarkdown(res: ByokStatusResult): string {
  const lines = [
    '# ShopIntel BYOK Status',
    '',
    `- **Mode:** ${res.mode}`,
    `- **Provider:** ${res.provider ?? 'N/A'}`,
    `- **Endpoint Configured:** ${res.endpointConfigured ? 'Yes' : 'No'}`,
    `- **Credentials Configured:** ${res.credentialsConfigured ? 'Yes' : 'No'}`,
    `- **Playwright Headless:** ${res.playwrightHeadless ? 'Yes' : 'No'}`,
    `- **Request Delay (ms):** ${res.requestDelayMs}`,
  ];
  if (res.autoDetected) {
    lines.push('- **Auto-Detected:** Yes');
  }
  if (res.timeoutMs !== undefined) {
    lines.push(`- **Timeout (ms):** ${res.timeoutMs}`);
  }
  if (res.provider === 'brightdata') {
    if (res.brightdataApiMode) {
      lines.push(`- **Bright Data API Mode:** ${res.brightdataApiMode}`);
    }
    if (res.brightdataZone) {
      lines.push(`- **Bright Data Zone:** ${res.brightdataZone}`);
    }
  }
  if (res.provider === 'apify') {
    if (res.apifyMaxTotalChargeUsd !== undefined) {
      lines.push(`- **Apify Max Charge (USD):** ${res.apifyMaxTotalChargeUsd}`);
    }
    if (res.apifyMemoryMb !== undefined) {
      lines.push(`- **Apify Memory (MB):** ${res.apifyMemoryMb}`);
    }
  }
  if (res.guidance) {
    lines.push(`- **Guidance:** ${res.guidance}`);
  }
  if (res.probe) {
    lines.push('', '## Probe');
    if ('ok' in res.probe && res.probe.ok === false) {
      lines.push(`- **OK:** No`, `- **Error:** ${res.probe.error}`);
    } else if ('asin' in res.probe) {
      lines.push(
        `- **OK:** Yes`,
        `- **ASIN:** ${res.probe.asin}`,
        `- **Title:** ${res.probe.title}`,
      );
    }
  }
  return lines.join('\n');
}

function resolveService(deps: CliDependencies, env: Record<string, string | undefined>): ShopIntelService {
  if (deps.service) {
    return deps.service;
  }
  const config = loadConfigFromEnv(env);
  return new ShopIntelService(config, deps.adapterDeps);
}

export async function runCli(
  argv: string[],
  deps: CliDependencies = {},
): Promise<number> {
  const env = deps.env ?? process.env;
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const stdin = deps.stdin ?? process.stdin;

  const first = argv[0];

  if (first === '--help' || first === '-h' || first === 'help') {
    writeLine(stdout, HELP_TEXT.trimEnd());
    return 0;
  }

  if (first === '--version' || first === '-v') {
    writeLine(stdout, `${SHOPINTEL_MCP_SERVER_NAME} v${SHOPINTEL_MCP_SERVER_VERSION}`);
    return 0;
  }

  // Default, `serve`, or `--stdio`: start MCP stdio server with zero stray stdout output
  if (
    argv.length === 0 ||
    first === 'serve' ||
    first === '--stdio'
  ) {
    const rest = argv.length === 0 ? [] : argv.slice(1);
    const unexpected = rest.filter((arg) => arg !== '--stdio');
    if (unexpected.length > 0) {
      writeLine(stderr, `Unexpected arguments for MCP stdio mode: ${unexpected.join(' ')}`);
      return 1;
    }

    try {
      const service = resolveService(deps, env);
      await startMcpStdioServer(service, {
        stdin,
        stdout,
        stderr,
        debug: env.SHOPINTEL_DEBUG === '1',
      });
      return 0;
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const safeMessage = redactSecrets(rawMessage, buildFallbackSecretConfig(env));
      writeLine(stderr, `Error: ${safeMessage}`);
      return 1;
    }
  }

  const command = first;
  const restArgs = argv.slice(1);
  let activeConfig: Partial<ShopIntelConfig> = buildFallbackSecretConfig(env);

  try {
    const flags = parseCliArgs(restArgs);
    const service = resolveService(deps, env);
    activeConfig = service.config;

    if (command === 'specs') {
      const target = flags.positionals[0];
      if (!target) {
        throw new ShopIntelError('INVALID_TARGET', 'Missing <asinOrUrl> for "specs" command.');
      }
      const result = await service.getProductSpecs(target, flags.marketplace);
      writeLine(
        stdout,
        flags.format === 'markdown'
          ? formatProductSpecsMarkdown(result)
          : JSON.stringify(result, null, 2),
      );
      return 0;
    }

    if (command === 'reviews') {
      const target = flags.positionals[0];
      if (!target) {
        throw new ShopIntelError('INVALID_TARGET', 'Missing <asinOrUrl> for "reviews" command.');
      }
      const result = await service.getReviewSentiment(
        target,
        flags.marketplace,
        flags.maxPages,
      );
      writeLine(
        stdout,
        flags.format === 'markdown'
          ? formatReviewSentimentMarkdown(result)
          : JSON.stringify(result, null, 2),
      );
      return 0;
    }

    if (command === 'pricing') {
      const target = flags.positionals[0];
      if (!target) {
        throw new ShopIntelError('INVALID_TARGET', 'Missing <asinOrUrl> for "pricing" command.');
      }
      const result = await service.getLivePricing(target, flags.marketplace, flags.zipCode);
      writeLine(
        stdout,
        flags.format === 'markdown'
          ? formatLivePricingMarkdown(result)
          : JSON.stringify(result, null, 2),
      );
      return 0;
    }

    if (command === 'bsr') {
      const targets = flags.positionals
        .flatMap((item) => item.split(','))
        .map((item) => item.trim())
        .filter(Boolean);
      if (targets.length === 0) {
        throw new ShopIntelError(
          'INVALID_TARGET',
          'Missing <asinOrUrl...> for "bsr" command.',
        );
      }
      const result = await service.getBsrSnapshot(targets, flags.marketplace);
      writeLine(
        stdout,
        flags.format === 'markdown'
          ? formatBsrSnapshotMarkdown(result)
          : JSON.stringify(result, null, 2),
      );
      return 0;
    }

    if (command === 'status') {
      const result = await service.getByokStatus({
        probeAsinOrUrl: flags.probe,
        marketplace: flags.marketplace,
      });
      writeLine(
        stdout,
        flags.format === 'markdown'
          ? formatStatusMarkdown(result)
          : JSON.stringify(result, null, 2),
      );
      return 0;
    }

    writeLine(stderr, `Unknown command "${command}". Run "shopintel --help" for usage.`);
    return 1;
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const safeMessage = redactSecrets(rawMessage, activeConfig);
    const prefix = err instanceof ShopIntelError ? `[${err.code}] ` : '';
    writeLine(stderr, `Error: ${prefix}${safeMessage}`);
    return 1;
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(resolve(entry)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) {
        process.exitCode = code;
      }
    })
    .catch((err) => {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const safeMessage = redactSecrets(rawMessage, buildFallbackSecretConfig(process.env));
      process.stderr.write(`Fatal error: ${safeMessage}\n`);
      process.exitCode = 1;
    });
}
