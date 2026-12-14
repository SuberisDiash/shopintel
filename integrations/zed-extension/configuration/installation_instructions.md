## ShopIntel Context Server Setup

ShopIntel provides 5 local-first, Strict BYOK Amazon and e-commerce research tools over MCP (`get_product_specs`, `get_review_sentiment`, `get_live_pricing`, `get_bsr_snapshot`, and `get_byok_status`).

### Quick Start (Zero-Config Local Mode)

By default, ShopIntel runs in `local` mode using Playwright/`fetch` fallback with zero API keys required.

### Strict BYOK Modes

Configure `mode` inside Zed `settings.json` under `context_servers.shopintel.settings`:

- **`local` (default):** Runs locally with zero paid API keys (`playwright_headless`, `request_delay_ms`).
- **`custom`:** Point `custom_endpoint` to your own HTTPS scraping relay (and optional `custom_api_token`).
- **`provider`:** Set `provider` to `firecrawl`, `brightdata`, or `apify` and supply the corresponding BYOK key (`firecrawl_api_key`, `brightdata_api_token` + `brightdata_zone`, or `apify_token`).

Credentials stay strictly in your local Zed configuration and are never logged or transmitted to any ShopIntel server. See [https://shopintel.dev/docs.html](https://shopintel.dev/docs.html) for full environment variable details.
