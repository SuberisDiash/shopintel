# ShopIntel — Amazon & E-Commerce Research MCP Server & IDE Extension

[![SuberisDiash/shopintel MCP server](https://glama.ai/mcp/servers/SuberisDiash/shopintel/badges/score.svg)](https://glama.ai/mcp/servers/SuberisDiash/shopintel)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/suberisdiash/shopintel)

Open-source TypeScript MCP server (`@shopintel/mcp-server`), CLI (`shopintel`), and VS Code / Open VSX extension for **ShopIntel** ([shopintel.dev](https://shopintel.dev)) — bringing live Amazon & e-commerce product specs, review sentiment, pricing, and Best Sellers Rank (BSR) snapshots directly into **Cursor**, **Claude** (Desktop & Code), **VS Code**, **Windsurf**, **Cline / Roo Code**, **Zed**, **Orca**, and **JetBrains IDEs**.

### Install Channels
- **npm (MCP Server & CLI):** [`@shopintel/mcp-server`](https://www.npmjs.com/package/@shopintel/mcp-server) (`npx -y @shopintel/mcp-server`)
- **VS Code Marketplace:** [`SuberisDiash.shopintel`](https://marketplace.visualstudio.com/items?itemName=SuberisDiash.shopintel) (`code --install-extension SuberisDiash.shopintel`)
- **Open VSX (Cursor, Windsurf, VSCodium, Trae, Kiro):** [`SuberisDiash.shopintel`](https://open-vsx.org/extension/SuberisDiash/shopintel)
- **1-Click MCP Install:** [Install in Cursor](https://cursor.com/install-mcp?name=shopintel&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzaG9waW50ZWwvbWNwLXNlcnZlciJdLCJlbnYiOnsiU0hPUElOVEVMX01PREUiOiJsb2NhbCJ9fQ%3D%3D) · [Install in VS Code](https://vscode.dev/redirect/mcp/install?name=shopintel&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40shopintel%2Fmcp-server%22%5D%2C%22env%22%3A%7B%22SHOPINTEL_MODE%22%3A%22local%22%7D%7D)
- **Website & Docs:** [https://shopintel.dev](https://shopintel.dev) · [Quick Start](https://shopintel.dev/quick-start) · [Providers](https://shopintel.dev/providers) · [FTC Disclosure](https://shopintel.dev/ftc-disclosure) · [Privacy](https://shopintel.dev/privacy)

---

## Quick Start

### 1. Configure Your IDE / MCP Client

All credentials stay strictly local on your machine:

- **Cursor** (`~/.cursor/mcp.json` or `.cursor/mcp.json`):
  ```json
  {
    "mcpServers": {
      "shopintel": {
        "command": "npx",
        "args": ["-y", "@shopintel/mcp-server"],
        "env": {
          "SHOPINTEL_MODE": "local",
          "SHOPINTEL_PLAYWRIGHT_HEADLESS": "true"
        }
      }
    }
  }
  ```
- **Claude Desktop** (`claude_desktop_config.json`) & **Claude Code** (`claude mcp add shopintel -- npx -y @shopintel/mcp-server` or `.mcp.json`):
  Uses the same `mcpServers.shopintel` entry with your chosen `SHOPINTEL_MODE` and optional provider token.
- **VS Code** (`.vscode/mcp.json`):
  ```json
  {
    "servers": {
      "shopintel": {
        "type": "stdio",
        "command": "npx",
        "args": ["-y", "@shopintel/mcp-server"],
        "env": {
          "SHOPINTEL_MODE": "local"
        }
      }
    }
  }
  ```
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

### 2. Choose Your Strict BYOK Mode

ShopIntel enforces a **Strict BYOK** (Bring Your Own Key) architecture with zero popups and zero telemetry:

1. **Local Playwright / `fetch` Fallback (`SHOPINTEL_MODE=local`)**: Runs locally with zero paid API keys. Ideal for single-ASIN lookups, prototyping, and offline-credential setups.
2. **Custom Endpoint (`SHOPINTEL_MODE=custom`)**: Point `SHOPINTEL_API_ENDPOINT` to your own scraping proxy, internal API gateway, or self-hosted relay.
3. **1-Click BYOK Provider Sign-Up (`SHOPINTEL_MODE=provider`)**: Bring your own API key from any supported provider:
   - [Firecrawl](https://go.shopintel.dev/firecrawl) (`FIRECRAWL_API_KEY`) — LLM-ready Markdown & structured extraction
   - [Bright Data](https://go.shopintel.dev/brightdata) (`BRIGHTDATA_API_TOKEN`, `BRIGHTDATA_ZONE`) — residential proxies, Web Unlocker & Amazon datasets
   - [Apify](https://go.shopintel.dev/apify) (`APIFY_TOKEN`) — modular Amazon product, review, and BSR Actors
   - [Railway (Optional Custom Endpoint Hosting)](https://go.shopintel.dev/railway) — optional cloud hosting for self-hosted `SHOPINTEL_API_ENDPOINT` relays

Using these links supports this open-source project at no extra cost. See [https://shopintel.dev/ftc-disclosure](https://shopintel.dev/ftc-disclosure) and [https://shopintel.dev/providers](https://shopintel.dev/providers) for full editorial independence and affiliate transparency details.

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
