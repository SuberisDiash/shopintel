# ShopIntel Claude Desktop Bundle (`.mcpb`)

Single-click [MCPB](https://github.com/modelcontextprotocol/mcpb) (`manifest_version: "0.3"`) desktop extension package for **Claude Desktop**.

## Building & Validating Locally

Run from the repository root (`/home/qinhfpu/workspace/shopintel-mcp`):

```bash
node scripts/build-mcpb.mjs
```

This script:
1. Builds `@shopintel/mcp-server` (`packages/core/dist/`).
2. Stages `integrations/claude-desktop-mcpb/stage/` with `manifest.json`, `icon.png`, `LICENSE`, `server/dist/`, and a lean `server/package.json` (excluding optional `playwright`).
3. Installs production dependencies inside `stage/server/` via `npm install --omit=dev --ignore-scripts`.
4. Runs a CLI `--help` + JSON-RPC stdio smoke check (`initialize`, `tools/list`, `get_byok_status`) against `stage/server/dist/cli.js`.
5. Validates the staged bundle using `npx -y @anthropic-ai/mcpb validate` and packs `integrations/claude-desktop-mcpb/shopintel-0.1.2.mcpb`.

Verify the packed archive:

```bash
npx -y @anthropic-ai/mcpb info integrations/claude-desktop-mcpb/shopintel-0.1.2.mcpb
unzip -t integrations/claude-desktop-mcpb/shopintel-0.1.2.mcpb
```

## Installing in Claude Desktop

Double-click `shopintel-0.1.2.mcpb` (or drag it into Claude Desktop Extensions settings). By default, ShopIntel runs in `local` mode with zero API keys required; you can optionally configure a custom endpoint or BYOK provider key (`Firecrawl`, `Bright Data`, or `Apify`) directly in Claude Desktop's extension settings UI.
