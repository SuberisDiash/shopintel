use std::env;

use schemars::JsonSchema;
use serde::Deserialize;
use zed_extension_api::{
    self as zed, serde_json, settings::ContextServerSettings, ContextServerConfiguration,
    ContextServerId, Project, Result,
};

const CONTEXT_SERVER_ID: &str = "shopintel";
const PACKAGE_NAME: &str = "@shopintel/mcp-server";
const SERVER_PATH: &str = "node_modules/@shopintel/mcp-server/dist/cli.js";

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(default)]
struct ShopIntelSettings {
    /// Strict BYOK mode: "local" (zero API keys), "custom", or "provider".
    mode: Option<String>,
    /// Managed BYOK provider when mode = "provider": "firecrawl", "brightdata", or "apify".
    provider: Option<String>,
    /// HTTPS endpoint URL (or http://localhost) when mode = "custom".
    custom_endpoint: Option<String>,
    /// Bright Data zone name when provider = "brightdata".
    brightdata_zone: Option<String>,
    /// Run local Playwright fallback in headless mode.
    playwright_headless: Option<bool>,
    /// Minimum delay in milliseconds between local fallback requests.
    request_delay_ms: Option<u64>,
    /// Firecrawl BYOK API key (when provider = "firecrawl").
    firecrawl_api_key: Option<String>,
    /// Bright Data BYOK API token (when provider = "brightdata").
    brightdata_api_token: Option<String>,
    /// Apify BYOK personal API token (when provider = "apify").
    apify_token: Option<String>,
    /// Optional Bearer token for custom endpoint relay.
    custom_api_token: Option<String>,
}

impl ShopIntelSettings {
    fn to_env_vars(&self) -> Vec<(String, String)> {
        let mut env = Vec::new();

        push_non_empty(&mut env, "SHOPINTEL_MODE", self.mode.as_deref());
        push_non_empty(&mut env, "SHOPINTEL_PROVIDER", self.provider.as_deref());
        push_non_empty(
            &mut env,
            "SHOPINTEL_API_ENDPOINT",
            self.custom_endpoint.as_deref(),
        );
        push_non_empty(&mut env, "BRIGHTDATA_ZONE", self.brightdata_zone.as_deref());

        if let Some(headless) = self.playwright_headless {
            env.push((
                "SHOPINTEL_PLAYWRIGHT_HEADLESS".to_string(),
                headless.to_string(),
            ));
        }
        if let Some(delay_ms) = self.request_delay_ms {
            env.push((
                "SHOPINTEL_REQUEST_DELAY_MS".to_string(),
                delay_ms.to_string(),
            ));
        }

        push_non_empty(
            &mut env,
            "FIRECRAWL_API_KEY",
            self.firecrawl_api_key.as_deref(),
        );
        push_non_empty(
            &mut env,
            "BRIGHTDATA_API_TOKEN",
            self.brightdata_api_token.as_deref(),
        );
        push_non_empty(&mut env, "APIFY_TOKEN", self.apify_token.as_deref());
        push_non_empty(
            &mut env,
            "SHOPINTEL_API_TOKEN",
            self.custom_api_token.as_deref(),
        );

        env
    }
}

fn push_non_empty(env: &mut Vec<(String, String)>, key: &str, value: Option<&str>) {
    if let Some(raw) = value {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            env.push((key.to_string(), trimmed.to_string()));
        }
    }
}

struct ShopIntelExtension;

impl ShopIntelExtension {
    fn ensure_server_installed(&self) -> Result<()> {
        let installed_version = zed::npm_package_installed_version(PACKAGE_NAME)?;
        match zed::npm_package_latest_version(PACKAGE_NAME) {
            Ok(latest_version) => {
                if installed_version.as_deref() != Some(latest_version.as_str()) {
                    zed::npm_install_package(PACKAGE_NAME, &latest_version)?;
                }
                Ok(())
            }
            Err(err) => {
                if installed_version.is_some() {
                    Ok(())
                } else {
                    Err(err)
                }
            }
        }
    }
}

impl zed::Extension for ShopIntelExtension {
    fn new() -> Self {
        Self
    }

    fn context_server_command(
        &mut self,
        context_server_id: &ContextServerId,
        project: &Project,
    ) -> Result<zed::Command> {
        if context_server_id.as_ref() != CONTEXT_SERVER_ID {
            return Err(format!(
                "Unsupported context server ID: {}",
                context_server_id
            ));
        }

        self.ensure_server_installed()?;

        let context_settings = ContextServerSettings::for_project(CONTEXT_SERVER_ID, project)?;
        let settings: ShopIntelSettings = match context_settings.settings {
            Some(value) => serde_json::from_value(value)
                .map_err(|err| format!("Invalid ShopIntel settings: {err}"))?,
            None => ShopIntelSettings::default(),
        };

        let entrypoint = env::current_dir()
            .map_err(|err| format!("Failed to resolve extension directory: {err}"))?
            .join(SERVER_PATH)
            .to_string_lossy()
            .to_string();

        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![entrypoint, "--stdio".to_string()],
            env: settings.to_env_vars(),
        })
    }

    fn context_server_configuration(
        &mut self,
        context_server_id: &ContextServerId,
        _project: &Project,
    ) -> Result<Option<ContextServerConfiguration>> {
        if context_server_id.as_ref() != CONTEXT_SERVER_ID {
            return Ok(None);
        }

        let installation_instructions =
            include_str!("../configuration/installation_instructions.md").to_string();
        let default_settings =
            include_str!("../configuration/default_settings.jsonc").to_string();
        let settings_schema = serde_json::to_string(&schemars::schema_for!(ShopIntelSettings))
            .map_err(|err| format!("Failed to serialize ShopIntel settings schema: {err}"))?;

        Ok(Some(ContextServerConfiguration {
            installation_instructions,
            default_settings,
            settings_schema,
        }))
    }
}

zed::register_extension!(ShopIntelExtension);
