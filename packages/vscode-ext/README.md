# ShopIntel IDE Extension

Local-first, Strict BYOK Amazon and e-commerce product research sidebar for VS Code and Open VSX IDEs (Cursor, Windsurf, VSCodium, Trae).

## Features

- **Product Research Sidebar**: Inspect product specs, review sentiment & defect themes, live pricing & Buy Box signals, and BSR snapshots directly inside your IDE.
- **Strict BYOK Configuration & SecretStorage**:
  - **Local Mode (`local`)**: Zero API keys required; uses local Playwright or standard `fetch` fallback.
  - **Custom Endpoint (`custom`)**: Route requests to your own HTTPS scraping proxy or self-hosted gateway.
  - **Managed Providers (`provider`)**: Bring your own Firecrawl, Bright Data, or Apify API key stored exclusively in VS Code `SecretStorage` — [compare Firecrawl vs. Bright Data vs. Apify](https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon).
- **Secret-Safe MCP Config Snippets**: Copy ready-to-paste MCP client configs for Cursor, Claude Desktop/Code, and VS Code using environment variable placeholders (`${FIRECRAWL_API_KEY}`, `${BRIGHTDATA_API_TOKEN}`, `${APIFY_TOKEN}`, `${SHOPINTEL_API_TOKEN}`), never raw secrets.
- **Privacy First**: Zero telemetry, zero phone-home analytics, and zero unsolicited popups.

## Live Preview & Screenshots

Verified live Amazon US lookup (`B09XS7JWHH` — *Sony WH-1000XM5*) running in `local` mode with zero external API keys:

### Product Research Sidebar & BYOK Setup
![ShopIntel Product Research Sidebar](media/sidebar-research.png)

### Structured MCP & CLI JSON Output
![ShopIntel MCP and CLI Output](media/mcp-cli-output.png)

## Commands

- `ShopIntel: Open BYOK Setup & Onboarding` (`shopintel.openSetup`)
- `ShopIntel: Research ASIN / Product URL` (`shopintel.lookupProduct`)
- `ShopIntel: Copy MCP Client Config` (`shopintel.copyMcpConfig`)
- `ShopIntel: Clear Stored API Keys` (`shopintel.clearSecrets`)

## Workspace Settings

- `shopintel.mode`: `'local' | 'custom' | 'provider'` (default `'local'`)
- `shopintel.provider`: `'firecrawl' | 'brightdata' | 'apify'` (default `'firecrawl'`)
- `shopintel.customEndpoint`: Custom endpoint URL (default `''`)
- `shopintel.brightdataZone`: Optional Bright Data Web Unlocker zone name — leave blank to use no-card Bright Data Datasets API (default `''`)
- `shopintel.apifyMaxTotalChargeUsd`: Optional Apify per-run max charge guardrail in USD (default `0` / disabled)
- `shopintel.apifyMemoryMb`: Optional Apify Actor memory limit in MB (default `0` / Apify default)
- `shopintel.playwrightHeadless`: Run Playwright headless (default `true`)
- `shopintel.requestDelayMs`: Minimum delay between local requests in ms (default `2000`)

## License

MIT
