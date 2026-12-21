import { type Readable, type Writable } from 'node:stream';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { BYOK_COMPARISON_GUIDE_URL, redactSecrets } from './config.js';
import { ShopIntelService } from './service.js';
import { ShopIntelError } from './types.js';

export const SHOPINTEL_MCP_SERVER_NAME = '@shopintel/mcp-server';
export const SHOPINTEL_MCP_SERVER_VERSION = '0.1.0';

export interface McpStdioServerOptions {
  stdin?: Readable;
  stdout?: Writable;
  stderr?: Writable;
  debug?: boolean;
}

export interface StartedMcpServer {
  server: McpServer;
  transport: StdioServerTransport;
}

function formatToolSuccess<T>(result: T): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent: result as unknown as Record<string, unknown>,
  };
}

function formatToolError(err: unknown, service: ShopIntelService): CallToolResult {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = redactSecrets(rawMessage, service.config);
  const message =
    err instanceof ShopIntelError ? `[${err.code}] ${safeMessage}` : safeMessage;

  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: message,
      },
    ],
  };
}

export function createShopIntelMcpServer(
  service: ShopIntelService = new ShopIntelService(),
): McpServer {
  const server = new McpServer({
    name: SHOPINTEL_MCP_SERVER_NAME,
    version: SHOPINTEL_MCP_SERVER_VERSION,
  });

  server.registerTool(
    'get_product_specs',
    {
      description:
        'Extract normalized product specifications, brand, fulfillment (FBA/FBM/Amazon), category path, bullets, and variations for an Amazon ASIN or product URL.',
      inputSchema: {
        asinOrUrl: z.string().min(1),
        marketplace: z.string().default('US'),
      },
    },
    async ({ asinOrUrl, marketplace }) => {
      try {
        const result = await service.getProductSpecs(asinOrUrl, marketplace);
        return formatToolSuccess(result);
      } catch (err) {
        return formatToolError(err, service);
      }
    },
  );

  server.registerTool(
    'get_review_sentiment',
    {
      description:
        'Extract customer review ratings, star distribution, verified purchase ratio, sample reviews, and praise/defect themes for an Amazon ASIN or product URL.',
      inputSchema: {
        asinOrUrl: z.string().min(1),
        marketplace: z.string().default('US'),
        maxPages: z.number().int().min(1).max(10).default(1),
      },
    },
    async ({ asinOrUrl, marketplace, maxPages }) => {
      try {
        const result = await service.getReviewSentiment(asinOrUrl, marketplace, maxPages);
        return formatToolSuccess(result);
      } catch (err) {
        return formatToolError(err, service);
      }
    },
  );

  server.registerTool(
    'get_live_pricing',
    {
      description:
        'Extract live pricing signals including Buy Box price, list price, coupons, Subscribe & Save discount, deal badge, stock status, and offer count.',
      inputSchema: {
        asinOrUrl: z.string().min(1),
        marketplace: z.string().default('US'),
        zipCode: z.string().optional(),
      },
    },
    async ({ asinOrUrl, marketplace, zipCode }) => {
      try {
        const result = await service.getLivePricing(asinOrUrl, marketplace, zipCode);
        return formatToolSuccess(result);
      } catch (err) {
        return formatToolError(err, service);
      }
    },
  );

  server.registerTool(
    'get_bsr_snapshot',
    {
      description:
        'Capture Best Sellers Rank (BSR) category snapshots sequentially for 1 to 20 ASINs or URLs, capturing per-item errors without failing the entire batch.',
      inputSchema: {
        asinOrUrls: z.union(
          [
            z.string().min(1),
            z.array(z.string().min(1)).min(1).max(20),
          ],
          {
            error: (issue) => {
              if (Array.isArray(issue.input) && issue.input.length > 20) {
                return `A maximum of 20 ASINs/URLs per BSR snapshot batch is supported (received ${issue.input.length}). Split into smaller batches or plug in your own BYOK key (Firecrawl, Bright Data, or Apify) for higher throughput—compare providers & setup: ${BYOK_COMPARISON_GUIDE_URL}`;
              }
              return undefined;
            },
          },
        ),
        marketplace: z.string().default('US'),
      },
    },
    async ({ asinOrUrls, marketplace }) => {
      try {
        const result = await service.getBsrSnapshot(asinOrUrls, marketplace);
        return formatToolSuccess(result);
      } catch (err) {
        return formatToolError(err, service);
      }
    },
  );

  server.registerTool(
    'get_byok_status',
    {
      description:
        'Inspect redacted ShopIntel BYOK mode, provider, endpoint, and credential readiness, optionally running a live probe against an ASIN or URL.',
      inputSchema: {
        probeAsinOrUrl: z.string().optional(),
      },
    },
    async ({ probeAsinOrUrl }) => {
      try {
        const result = await service.getByokStatus({ probeAsinOrUrl });
        return formatToolSuccess(result);
      } catch (err) {
        return formatToolError(err, service);
      }
    },
  );

  return server;
}

export async function startMcpStdioServer(
  service: ShopIntelService = new ShopIntelService(),
  options: McpStdioServerOptions = {},
): Promise<StartedMcpServer> {
  const server = createShopIntelMcpServer(service);
  const transport = new StdioServerTransport(options.stdin, options.stdout);
  const debugEnabled = options.debug ?? process.env.SHOPINTEL_DEBUG === '1';
  const stderr = options.stderr ?? process.stderr;

  if (debugEnabled) {
    stderr.write(
      `[shopintel] starting MCP stdio server (mode=${service.config.mode}${service.config.provider ? `, provider=${service.config.provider}` : ''})\n`,
    );
  }

  await server.connect(transport);
  return { server, transport };
}
