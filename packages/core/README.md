# @shopintel/mcp-server

Local-first, Strict BYOK Amazon and e-commerce product & competitor research MCP server and CLI for **Cursor**, **Claude** (Desktop & Code), **VS Code**, **Windsurf**, **Cline / Roo Code**, **Zed**, **Orca**, and **JetBrains IDEs**.

- **Docs:** [https://shopintel.dev](https://shopintel.dev) · [Provider Comparison Guide](https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon)
- **VS Code Marketplace:** [`SuberisDiash.shopintel`](https://marketplace.visualstudio.com/items?itemName=SuberisDiash.shopintel)
- **Open VSX (Cursor / Windsurf / VSCodium / Trae):** [`SuberisDiash.shopintel`](https://open-vsx.org/extension/SuberisDiash/shopintel)
- **GitHub:** [https://github.com/SuberisDiash/shopintel](https://github.com/SuberisDiash/shopintel)

## 3 Copy-Ready E-Commerce Prompts

1. **Negative Review Top-3 Return Reasons**: *"Use `get_review_sentiment` on ASIN `B09XS7JWHH` (US, `maxPages: 3`), summarize the top 3 return drivers, and suggest listing/packaging fixes."*
2. **20-ASIN BSR & Buy Box Monitor**: *"Run `get_bsr_snapshot` on up to 20 competitor ASINs and `get_live_pricing` on the top 3 to build a BSR, Buy Box price, coupon, and stock table."*
3. **Competitor Spec & Feature-Gap Teardown**: *"Compare ASIN `B09XS7JWHH` against 2 rivals with `get_product_specs` and `get_review_sentiment` to build a spec matrix and highlight feature gaps."*

## MCP Tools

- `get_product_specs` — Live product title, bullet points, technical specs, brand, and variant signals
- `get_review_sentiment` — Review rating breakdown, sentiment summary, and top praise/defect themes
- `get_live_pricing` — Current price, list price, Buy Box status, and currency
- `get_bsr_snapshot` — Best Sellers Rank (BSR) category & subcategory positions
- `get_byok_status` — Active BYOK mode, provider, and credential readiness (secret-safe)

## Quick Start (Zero-Key Local or 1-Env-Var BYOK)

Paste **just ONE API key** (`BRIGHTDATA_API_KEY`, `APIFY_API_TOKEN`, or `FIRECRAWL_API_KEY`)—no `SHOPINTEL_MODE` or `SHOPINTEL_PROVIDER` required—or omit keys for zero-key `local` mode:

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

### Scaling Beyond Local Mode (Strict BYOK)

1. **Local fallback (`SHOPINTEL_MODE=local`, default when no keys set)** — Zero API keys required (Playwright or `fetch`). Explicit `SHOPINTEL_MODE=local` always overrides keys in your shell.
2. **Custom endpoint (`SHOPINTEL_API_ENDPOINT`)** — Auto-enables `custom` mode pointing to your own scraping gateway or proxy.
3. **Managed BYOK provider (1-key auto-detection)** — Plug in your own API key from:
   - [Bright Data](https://go.shopintel.dev/brightdata) (`BRIGHTDATA_API_KEY` or `BRIGHTDATA_API_TOKEN`; no-card Datasets v3 by default, optional `BRIGHTDATA_ZONE` for Web Unlocker)
   - [Apify](https://go.shopintel.dev/apify) (`APIFY_API_TOKEN` or `APIFY_TOKEN`; default Actor `junglee~Amazon-crawler`, optional `APIFY_MAX_TOTAL_CHARGE_USD` / `APIFY_MEMORY_MB`)
   - [Firecrawl](https://go.shopintel.dev/firecrawl) (`FIRECRAWL_API_KEY`; v2 `rawHtml` + `markdown`)
   - [Railway](https://go.shopintel.dev/railway) (optional self-hosted custom endpoint)

Compare providers & setup: **[Firecrawl vs. Bright Data vs. Apify for Amazon Research](https://shopintel.dev/guides/firecrawl-vs-bright-data-vs-apify-amazon)**.

Per-client BYOK `env` syntax: Cursor / VS Code use `${env:VAR}`, Claude Code `.mcp.json` uses `${VAR}`, and Claude Desktop uses a literal key in `claude_desktop_config.json` or the `.mcpb` `user_config` UI.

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
