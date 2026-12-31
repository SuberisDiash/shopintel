# ShopIntel — Amazon & E-Commerce Research MCP Server & IDE Extension

[![SuberisDiash/shopintel MCP server](https://glama.ai/mcp/servers/SuberisDiash/shopintel/badges/score.svg)](https://glama.ai/mcp/servers/SuberisDiash/shopintel)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/suberisdiash/shopintel)

Open-source TypeScript MCP server (`@shopintel/mcp-server`), CLI (`shopintel`), and VS Code / Open VSX extension for **ShopIntel** ([shopintel.dev](https://shopintel.dev)) — bringing live Amazon & e-commerce product specs, review sentiment, pricing, and Best Sellers Rank (BSR) snapshots directly into **Cursor**, **Claude** (Desktop & Code), **VS Code**, **Windsurf**, **Cline / Roo Code**, **Zed**, **Orca**, and **JetBrains IDEs**.

### Install Channels
- **npm (MCP Server & CLI):** [`@shopintel/mcp-server`](https://www.npmjs.com/package/@shopintel/mcp-server) (`npx -y @shopintel/mcp-server`)
- **VS Code Marketplace:** [`SuberisDiash.shopintel`](https://marketplace.visualstudio.com/items?itemName=SuberisDiash.shopintel) (`code --install-extension SuberisDiash.shopintel`)
- **Open VSX (Cursor, Windsurf, VSCodium, Trae, Kiro):** [`SuberisDiash.shopintel`](https://open-vsx.org/extension/SuberisDiash/shopintel)
- **1-Click MCP Install:** [Install in Cursor](https://cursor.com/install-mcp?name=shopintel&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzaG9waW50ZWwvbWNwLXNlcnZlciJdLCJlbnYiOnsiU0hPUElOVEVMX01PREUiOiJsb2NhbCJ9fQ%3D%3D) · [Install in VS Code](https://vscode.dev/redirect/mcp/install?name=shopintel&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40shopintel%2Fmcp-server%22%5D%2C%22env%22%3A%7B%22SHOPINTEL_MODE%22%3A%22local%22%7D%7D)
- **Website & Docs:** [https://shopintel.dev](https://shopintel.dev) · [Quick Start](https://shopintel.dev/quick-start) · [Provider Comparison Guide](https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon) · [Providers](https://shopintel.dev/providers) · [FTC Disclosure](https://shopintel.dev/ftc-disclosure) · [Privacy](https://shopintel.dev/privacy)

---

## 3 Copy-Ready E-Commerce Prompts

Paste any of these straight into **Cursor**, **Claude**, **VS Code**, **Windsurf**, or **Cline** after connecting ShopIntel:

1. **Negative Review Top-3 Return Reasons (`get_review_sentiment`)**
   > *"Use ShopIntel `get_review_sentiment` on ASIN `B09XS7JWHH` (US, `maxPages: 3`). Summarize the top 3 customer complaints and likely return drivers, quote the sharpest 1–2 star defect themes, and recommend specific listing or packaging fixes."*

2. **20-ASIN BSR & Buy Box Price Monitor (`get_bsr_snapshot` + `get_live_pricing`)**
   > *"Run ShopIntel `get_bsr_snapshot` on these competitor ASINs `[B09XS7JWHH, B0CCZ26B5V, B0C33XXS56]` (up to 20 ASINs) and call `get_live_pricing` on the top 3 ranked listings. Output a comparison table of category BSR, Buy Box price, list discount, active coupons, Subscribe & Save %, and stock status."*

3. **Competitor Spec & Feature-Gap Teardown (`get_product_specs` + `get_review_sentiment`)**
   > *"Compare ASIN `B09XS7JWHH` against 2 category rivals using `get_product_specs` and `get_review_sentiment`. Build a side-by-side spec matrix (brand, FBA/FBM fulfillment, key specs, variations) and highlight unmet feature gaps buyers complain about."*

---

## Quick Start

### 1. Configure Your IDE / MCP Client (Zero-Key Local or 1-Env-Var BYOK)

All credentials stay strictly local on your machine. **New in `v0.1.3`:** to use a BYOK provider, paste **just ONE API key** (`BRIGHTDATA_API_KEY`, `APIFY_API_TOKEN`, or `FIRECRAWL_API_KEY`)—no `SHOPINTEL_MODE` or `SHOPINTEL_PROVIDER` required! Leave `env` empty (or set `"SHOPINTEL_MODE": "local"`) to run in zero-key `$0` local mode.

- **Cursor** (`~/.cursor/mcp.json` or `.cursor/mcp.json`) — 1-env-var BYOK example (uses `${env:VAR}`):
  ```json
  {
    "mcpServers": {
      "shopintel": {
        "command": "npx",
        "args": ["-y", "@shopintel/mcp-server"],
        "env": {
          "BRIGHTDATA_API_KEY": "${env:BRIGHTDATA_API_KEY}"
        }
      }
    }
  }
  ```
  *(Swap in `"APIFY_API_TOKEN": "${env:APIFY_API_TOKEN}"` or `"FIRECRAWL_API_KEY": "${env:FIRECRAWL_API_KEY}"`, or omit the key for zero-key `local` mode.)*
- **Claude Code** (`claude mcp add shopintel -- npx -y @shopintel/mcp-server` or `.mcp.json`) & **Claude Desktop** (`claude_desktop_config.json` or `.mcpb` desktop bundle):
  - **Claude Code `.mcp.json`**: Uses `mcpServers.shopintel` above; reference BYOK shell env vars with `${VAR}` (for example `"BRIGHTDATA_API_KEY": "${BRIGHTDATA_API_KEY}"`, `"APIFY_API_TOKEN": "${APIFY_API_TOKEN}"`, or `"FIRECRAWL_API_KEY": "${FIRECRAWL_API_KEY}"`).
  - **Claude Desktop**: Uses `mcpServers.shopintel` in `claude_desktop_config.json` with a literal key in `env`, or install the `.mcpb` bundle (`integrations/claude-desktop-mcpb`) to store keys via Claude Desktop's `user_config` UI.
- **VS Code** (`.vscode/mcp.json`) — uses `${env:VAR}`:
  ```json
  {
    "servers": {
      "shopintel": {
        "type": "stdio",
        "command": "npx",
        "args": ["-y", "@shopintel/mcp-server"],
        "env": {
          "FIRECRAWL_API_KEY": "${env:FIRECRAWL_API_KEY}"
        }
      }
    }
  }
  ```
  For zero-key local mode in **Cursor** or **VS Code**, leave `env` empty or set `"SHOPINTEL_MODE": "local"` (always overrides any BYOK keys present in your shell).
- **Windsurf, Cline / Roo Code, Zed, JetBrains AI Assistant & Orca**:
  - **Windsurf (`~/.codeium/windsurf/mcp_config.json`) & Cline / Roo Code (`cline_mcp_settings.json`)**: Use the same `mcpServers.shopintel` block as Cursor above.
  - **Zed (`settings.json` → `context_servers`)**:
    ```json
    {
      "context_servers": {
        "shopintel": {
          "command": { "path": "npx", "args": ["-y", "@shopintel/mcp-server"], "env": { "SHOPINTEL_MODE": "local" } }
        }
      }
    }
    ```
  - **JetBrains AI Assistant**: *Settings → Tools → AI Assistant → Model Context Protocol (MCP)* → Add stdio server with command `npx -y @shopintel/mcp-server`.
  - **Orca / CLI Agents**: Register stdio MCP command `npx -y @shopintel/mcp-server` (e.g., `orca bot tools add "npx -y @shopintel/mcp-server"` or `codex mcp add shopintel -- npx -y @shopintel/mcp-server`).

### 2. Scaling Beyond Local Mode (Strict BYOK — 1-Key Auto-Detection)

ShopIntel enforces a **Strict BYOK** (Bring Your Own Key) architecture with zero popups and zero telemetry:

1. **Local Playwright / `fetch` Fallback (`SHOPINTEL_MODE=local`, default when no keys set)**: Runs locally with zero paid API keys. Ideal for single-ASIN lookups, prototyping, and offline-credential setups. Increase `SHOPINTEL_REQUEST_DELAY_MS` (default `2000`) for gentler local pacing. Setting `SHOPINTEL_MODE=local` explicitly always keeps local mode active even if BYOK keys exist in your shell.
2. **Custom Endpoint (`SHOPINTEL_API_ENDPOINT`)**: Set `SHOPINTEL_API_ENDPOINT` to auto-enable `custom` mode and route requests through your own scraping proxy, internal API gateway, or self-hosted relay.
3. **Managed BYOK Providers (auto-detected from a single API key)**: When local mode hits Amazon CAPTCHAs/rate limits or you need higher multi-ASIN batch throughput, paste **just ONE key** (if multiple keys are present, priority is `brightdata` > `apify` > `firecrawl`, overrideable via `SHOPINTEL_PROVIDER`):
   - [Bright Data](https://go.shopintel.dev/brightdata) (`BRIGHTDATA_API_KEY` or `BRIGHTDATA_API_TOKEN`) — works out of the box with no-card **Datasets v3** (5,000 free monthly credits, no `BRIGHTDATA_ZONE` required); set optional `BRIGHTDATA_ZONE` only if you want Web Unlocker
   - [Apify](https://go.shopintel.dev/apify) (`APIFY_API_TOKEN` or `APIFY_TOKEN`) — defaults to `junglee~Amazon-crawler` with optional cost/memory guardrails (`APIFY_MAX_TOTAL_CHARGE_USD`, `APIFY_MEMORY_MB`)
   - [Firecrawl](https://go.shopintel.dev/firecrawl) (`FIRECRAWL_API_KEY`) — Firecrawl v2 `rawHtml` + `markdown` extraction preserving full Amazon BSR tables
   - [Railway (Optional Custom Endpoint Hosting)](https://go.shopintel.dev/railway) — optional cloud hosting for self-hosted `SHOPINTEL_API_ENDPOINT` relays

> **Need help picking a provider?** Read the side-by-side comparison & setup guide: **[Firecrawl vs. Bright Data vs. Apify for Amazon Research](https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon)**.

*Disclosure: Using these links supports this open-source project at no extra cost. See [https://shopintel.dev/ftc-disclosure](https://shopintel.dev/ftc-disclosure) and [https://shopintel.dev/providers](https://shopintel.dev/providers) for full editorial independence and affiliate transparency details.*

---

## Live Demo & Screenshots

Verified end-to-end live Amazon US lookup for ASIN `B09XS7JWHH` (*Sony WH-1000XM5 Premium Noise Cancelling Wireless Headphones, Black*) executed in `SHOPINTEL_MODE=local` (`fetch` fallback, zero API keys, captured `2026-12-14T09:43:27Z`). Sanitized real JSON output is archived in [`assets/screenshots/live-asin-B09XS7JWHH.json`](assets/screenshots/live-asin-B09XS7JWHH.json).

### IDE Extension Sidebar (`packages/vscode-ext`)
![ShopIntel IDE Extension Sidebar Research Result](assets/screenshots/sidebar-research.png)

### MCP Server & CLI JSON Output (`@shopintel/mcp-server`)
![ShopIntel MCP and CLI Live JSON Output](assets/screenshots/mcp-cli-output.png)

---

## MCP Tools Exposed

| Tool | Description |
| :--- | :--- |
| `get_product_specs` | Structured specs, features, brand, rating summary, and metadata for an ASIN or product URL |
| `get_review_sentiment` | Review rating breakdown, sentiment signals, and top praise/defect themes |
| `get_live_pricing` | Current price, list price, discount, currency, and Buy Box signals |
| `get_bsr_snapshot` | Best Sellers Rank (BSR) category and subcategory positions |
| `get_byok_status` | Secret-safe inspection of active BYOK mode, provider, and credential readiness |

---

## Repository Structure

| Path | Package / Purpose |
| :--- | :--- |
| `packages/core` | `@shopintel/mcp-server` — TypeScript CLI (`shopintel`), MCP stdio server, Amazon parsers & Strict BYOK adapters |
| `packages/vscode-ext` | `shopintel` — VS Code & Open VSX sidebar Webview, BYOK `SecretStorage` onboarding & `.vsix` bundle |
| `scripts/compliance-check.mjs` | Static compliance gate (zero Amazon Associates links, zero telemetry/phone-home, zero popups, strict disclosure boundaries) |

---

## Local Development & Verification

```bash
# Install workspace dependencies
npm install

# Build @shopintel/mcp-server and the VS Code / Open VSX extension
npm run build

# Run all automated tests (mocked HTTP/provider & VS Code tests)
npm test

# Run static compliance checks
npm run check:compliance

# Package the VS Code / Open VSX .vsix bundle
npm run package:vsix

# Run full build + test + compliance gate
npm run check
```

## License

[MIT](LICENSE)
