# @shopintel/mcp-server

Local-first, Strict BYOK Amazon and e-commerce product & competitor research MCP server and CLI for **Cursor**, **Claude** (Desktop & Code), **VS Code**, **Windsurf**, **Cline / Roo Code**, **Zed**, **Orca**, and **JetBrains IDEs**.

- **Docs:** [https://shopintel.dev](https://shopintel.dev)
- **VS Code Marketplace:** [`SuberisDiash.shopintel`](https://marketplace.visualstudio.com/items?itemName=SuberisDiash.shopintel)
- **Open VSX (Cursor / Windsurf / VSCodium / Trae):** [`SuberisDiash.shopintel`](https://open-vsx.org/extension/SuberisDiash/shopintel)
- **GitHub:** [https://github.com/SuberisDiash/shopintel](https://github.com/SuberisDiash/shopintel)

## MCP Tools

- `get_product_specs` — Live product title, bullet points, technical specs, brand, and variant signals
- `get_review_sentiment` — Review rating breakdown, sentiment summary, and top praise/defect themes
- `get_live_pricing` — Current price, list price, Buy Box status, and currency
- `get_bsr_snapshot` — Best Sellers Rank (BSR) category & subcategory positions
- `get_byok_status` — Active BYOK mode, provider, and credential readiness (secret-safe)

## Quick Start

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

### Strict BYOK Modes

1. **Local fallback (`SHOPINTEL_MODE=local`)** — Zero API keys required (Playwright or `fetch`).
2. **Custom endpoint (`SHOPINTEL_MODE=custom`)** — Point `SHOPINTEL_API_ENDPOINT` to your own scraping gateway or proxy.
3. **Managed BYOK provider (`SHOPINTEL_MODE=provider`)** — Plug in your own API key from:
   - [Firecrawl](https://go.shopintel.dev/firecrawl) (`FIRECRAWL_API_KEY`)
   - [Bright Data](https://go.shopintel.dev/brightdata) (`BRIGHTDATA_API_TOKEN`, `BRIGHTDATA_ZONE`)
   - [Apify](https://go.shopintel.dev/apify) (`APIFY_TOKEN`)
   - [Railway](https://go.shopintel.dev/railway) (optional self-hosted custom endpoint)

Using these links supports this open-source project at no extra cost. See [https://shopintel.dev/ftc-disclosure](https://shopintel.dev/ftc-disclosure) and [https://shopintel.dev/privacy](https://shopintel.dev/privacy).

## CLI Usage

```bash
npx -y @shopintel/mcp-server status
npx -y @shopintel/mcp-server specs B08N5WRWNW --marketplace US
npx -y @shopintel/mcp-server reviews B08N5WRWNW
npx -y @shopintel/mcp-server pricing B08N5WRWNW
npx -y @shopintel/mcp-server bsr B08N5WRWNW
```

## License

MIT
