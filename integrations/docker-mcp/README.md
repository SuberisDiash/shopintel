# ShopIntel Docker MCP Catalog Integration

Container image and [`docker/mcp-registry`](https://github.com/docker/mcp-registry) manifest (`server.yaml`) for running `@shopintel/mcp-server` inside Docker Desktop MCP Toolkit or any stdio Docker MCP host.

## Local Build & Stdio Smoke Test

Build the two-stage image from the repository root (`/home/qinhfpu/workspace/shopintel-mcp`):

```bash
docker build -t shopintel-mcp:local .
```

Run the MCP stdio server interactively (zero API keys in `local` mode):

```bash
docker run -i --rm shopintel-mcp:local
```

Or pass BYOK provider environment variables at runtime:

```bash
docker run -i --rm \
  -e SHOPINTEL_MODE=provider \
  -e SHOPINTEL_PROVIDER=firecrawl \
  -e FIRECRAWL_API_KEY="$FIRECRAWL_API_KEY" \
  shopintel-mcp:local
```

## Submitting to `docker/mcp-registry`

1. Fork `docker/mcp-registry` and create `servers/shopintel/server.yaml` using `integrations/docker-mcp/server.yaml`.
2. Ensure `server.yaml` adheres strictly to `pkg/servers/types.go` (no unsupported JSON Schema `enum` keys; config parameters bound via `"{{shopintel.<param>}}"` and secrets mapped under `config.secrets`).
3. Validate with the `docker/mcp-registry` catalog task/build checks and open a PR.
