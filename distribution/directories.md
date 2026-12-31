# ShopIntel Web Directory & Registry Submission Package

Canonical metadata for submitting **ShopIntel** (`@shopintel/mcp-server` v0.1.3 / Official MCP Registry ID `io.github.SuberisDiash/shopintel`) across MCP web directories.

## Shared Canonical Metadata

- **Display Name:** `ShopIntel`
- **MCP Registry Name:** `io.github.SuberisDiash/shopintel`
- **npm Package:** `@shopintel/mcp-server` (`0.1.3`)
- **Repository URL:** `https://github.com/SuberisDiash/shopintel`
- **Homepage / Docs URL:** `https://shopintel.dev` (`https://shopintel.dev/docs.html`, `https://shopintel.dev/quick-start.html`)
- **License:** `MIT`
- **Logo Asset (400×400 RGBA PNG):** `assets/logo-400.png` (`https://raw.githubusercontent.com/SuberisDiash/shopintel/main/assets/logo-400.png`)
- **Transport:** `stdio`
- **Install / Run Command:** `npx -y @shopintel/mcp-server`
- **Orca Compatibility:** Standard stdio MCP server — register with `orca bot tools add "npx -y @shopintel/mcp-server"`
- **One-Line Description:** Local-first, Strict BYOK MCP server & IDE extension for live Amazon & e-commerce product specs, review sentiment, pricing, and BSR snapshots.
- **Tools Exposed (5):**
  1. `get_product_specs` — Structured specs, features, brand, rating summary, and metadata for an ASIN or product URL
  2. `get_review_sentiment` — Review rating breakdown, sentiment signals, and top praise/defect themes
  3. `get_live_pricing` — Current price, list price, discount, currency, and Buy Box signals
  4. `get_bsr_snapshot` — Best Sellers Rank (BSR) category and subcategory positions
  5. `get_byok_status` — Secret-safe inspection of active BYOK mode, provider, and credential readiness

---

## Directory-by-Directory Field Mappings & Gate Notes

### 1. Glama (`https://glama.ai/mcp/servers`)
- **Listing URL (live HTTP 200):** `https://glama.ai/mcp/servers/SuberisDiash/shopintel`
- **Score Badge SVG (live HTTP 200):** `https://glama.ai/mcp/servers/SuberisDiash/shopintel/badges/score.svg`
- **Backlink Status:** Added to root `README.md` (`[![SuberisDiash/shopintel MCP server](https://glama.ai/mcp/servers/SuberisDiash/shopintel/badges/score.svg)](https://glama.ai/mcp/servers/SuberisDiash/shopintel)`), satisfying `punkpeye/awesome-mcp-servers` `CONTRIBUTING.md`.
- **Fields:**
  - **Repository:** `https://github.com/SuberisDiash/shopintel`
  - **npm Package / Install:** `npx -y @shopintel/mcp-server`
  - **Orca Command:** `orca bot tools add "npx -y @shopintel/mcp-server"`
  - **Category:** E-Commerce / Web Data
  - **License:** MIT
  - **Logo:** `assets/logo-400.png`

### 2. Smithery (`https://smithery.ai`)
- **Submit URL:** `https://smithery.ai/new` (requires browser GitHub OAuth sign-in)
- **Fields:**
  - **Name:** `ShopIntel`
  - **Qualified Name:** `@SuberisDiash/shopintel`
  - **GitHub Repository:** `https://github.com/SuberisDiash/shopintel`
  - **Homepage:** `https://shopintel.dev`
  - **npm Package:** `@shopintel/mcp-server`
  - **Command / Install:** `npx -y @shopintel/mcp-server`
  - **Orca Compatibility:** `orca bot tools add "npx -y @shopintel/mcp-server"`
  - **Category:** E-Commerce / Web Scraping / Research
  - **License:** MIT
  - **Logo:** `https://raw.githubusercontent.com/SuberisDiash/shopintel/main/assets/logo-400.png`
  - **Description:** Local-first, Strict BYOK MCP server & IDE extension for live Amazon & e-commerce product specs, review sentiment, pricing, and BSR snapshots.
  - **Tools (5):** `get_product_specs`, `get_review_sentiment`, `get_live_pricing`, `get_bsr_snapshot`, `get_byok_status`

### 3. PulseMCP (`https://www.pulsemcp.com/submit`)
- **Gate Status (Verified `2026-12-14T09:50:28Z`):** `https://www.pulsemcp.com/submit` returned **HTTP 403** (Cloudflare anti-bot gate). **Zero bypass attempted** per operational policy — submit manually in a standard user browser session.
- **Fields:**
  - **Server Name:** `ShopIntel`
  - **Source / Repository URL:** `https://github.com/SuberisDiash/shopintel`
  - **Website / Docs URL:** `https://shopintel.dev`
  - **Package / Install Command:** `npx -y @shopintel/mcp-server` (`@shopintel/mcp-server`, MIT license)
  - **Orca Compatibility:** `orca bot tools add "npx -y @shopintel/mcp-server"`
  - **Category:** E-Commerce / Web Data / Research
  - **Logo:** `https://raw.githubusercontent.com/SuberisDiash/shopintel/main/assets/logo-400.png`
  - **Short Description:** Local-first, Strict BYOK MCP server & IDE extension for live Amazon & e-commerce product specs, review sentiment, pricing, and BSR snapshots.
  - **Tools (5):** `get_product_specs`, `get_review_sentiment`, `get_live_pricing`, `get_bsr_snapshot`, `get_byok_status`

### 4. mcp.so (`https://mcp.so/submit`)
- **Endpoint Status (Verified):** HTTP 200 (`Submit your project` React application; requires user sign-in in browser for free review or premium listing).
- **Fields:**
  - **Project Title / Name:** `ShopIntel`
  - **Type:** `MCP Server`
  - **GitHub Repository URL:** `https://github.com/SuberisDiash/shopintel`
  - **Official Website:** `https://shopintel.dev`
  - **npm Package / Command:** `@shopintel/mcp-server` (`npx -y @shopintel/mcp-server`)
  - **Orca Support:** `orca bot tools add "npx -y @shopintel/mcp-server"`
  - **Category:** E-Commerce / Web Data / Research
  - **License:** MIT
  - **Logo / Icon (400×400):** `https://raw.githubusercontent.com/SuberisDiash/shopintel/main/assets/logo-400.png` (`assets/logo-400.png`)
  - **Summary:** Local-first, Strict BYOK MCP server & IDE extension for live Amazon & e-commerce product specs, review sentiment, pricing, and BSR snapshots.
  - **Tools (5):** `get_product_specs`, `get_review_sentiment`, `get_live_pricing`, `get_bsr_snapshot`, `get_byok_status`

### 5. mcpservers.org (`https://mcpservers.org/submit` — `wong2/awesome-mcp-servers`)
- **Upstream `wong2/awesome-mcp-servers` Policy Verification:**
  - `wong2/awesome-mcp-servers` `README.md` states: `We do not accept PRs. Please submit your MCP on the website: https://mcpservers.org/submit`
  - `.github/workflows/main.yml` triggers on `pull_request_target` (`opened`) and automatically closes all opened PRs via `superbrothers/close-pull-request@v3`.
  - GitHub repository metadata confirms `hasIssuesEnabled: false` (`has_issues: false`).
  - **Action Taken:** Policy respected — **no PR or issue opened** against `wong2/awesome-mcp-servers`; submission prepared for `https://mcpservers.org/submit` instead.
- **Exact HTML Form Field Mapping (`https://mcpservers.org/submit`, verified HTTP 200):**
  - `plan` (`#free-submit`): `free`
  - `#server-name` (`name="name"`): `ShopIntel`
  - `#server-category` (`name="category"` `<select>`): `web-scraping` *(available options: `development`, `productivity`, `database`, `search`, `web-scraping`, `file-system`, `version-control`, `communication`, `cloud-service`, `cloud-storage`, `marketing`, `finance`, `design`, `memory`, `other`)*
  - `#server-description`: `Local-first, Strict BYOK Amazon & e-commerce product specs, review sentiment, pricing, and BSR research MCP server (npx -y @shopintel/mcp-server).`
  - `#server-url` (`type="url"`, max 512): `https://github.com/SuberisDiash/shopintel`
  - `#registry-name` (max 200): `io.github.SuberisDiash/shopintel`
  - `#has-remote` (`name="hasRemote"`): `false` (local stdio via `npx -y @shopintel/mcp-server`, compatible with Orca `orca bot tools add "npx -y @shopintel/mcp-server"`)
  - `#contact-email` (`type="email"`, required): **`<USER_INPUT_REQUIRED_IN_BROWSER>`** *(user enters their preferred maintainer email when submitting in browser)*
- **Supplementary Asset / Metadata:**
  - **License:** MIT
  - **Logo:** `assets/logo-400.png` (`https://raw.githubusercontent.com/SuberisDiash/shopintel/main/assets/logo-400.png`)
  - **Tools (5):** `get_product_specs`, `get_review_sentiment`, `get_live_pricing`, `get_bsr_snapshot`, `get_byok_status`
