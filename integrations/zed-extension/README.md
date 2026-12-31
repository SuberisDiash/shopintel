# ShopIntel Zed Context Server Extension

Native Zed Context Server extension wrapping [`@shopintel/mcp-server`](https://www.npmjs.com/package/@shopintel/mcp-server) with Strict BYOK configuration (`local`, `custom`, or `provider` modes).

## Local Development & Verification

Check Rust & `zed_extension_api` compilation:

```bash
cargo check --manifest-path integrations/zed-extension/Cargo.toml
```

To build the Wasm extension (when `wasm32-wasip1` / `wasm32-wasip2` target is installed via `rustup`):

```bash
cargo build --manifest-path integrations/zed-extension/Cargo.toml --target wasm32-wasip1 --release
```

In Zed, you can test locally via **Zed: Install Dev Extension** pointing to `integrations/zed-extension/`.

## Submitting to `zed-industries/extensions`

1. Fork `zed-industries/extensions` and add `extensions/shopintel` as a submodule pointing to this repository (or a dedicated extension mirror), plus an entry in `extensions.toml`:
   ```toml
   [shopintel]
   submodule = "extensions/shopintel"
   version = "0.1.3"
   ```
   *(If keeping the extension inside this monorepo, set `path = "integrations/zed-extension"` in `extensions.toml` or mirror `integrations/zed-extension/` to a standalone repo if required by Zed's extension registry).*
2. Verify `extension.toml` `id` (`shopintel`), `version` (`0.1.3`), and `[context_servers.shopintel]` match `CONTEXT_SERVER_ID` in `src/lib.rs`.
3. Open a PR against `zed-industries/extensions` following their Context Server extension checklist.
