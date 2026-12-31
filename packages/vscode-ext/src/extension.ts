import type * as vscode from 'vscode';
import type {
  AdapterDependencies,
  ShopIntelMode,
  ShopIntelProvider,
} from '@shopintel/mcp-server/service';
import {
  type ExtensionSettings,
  type HostAdapter,
  ShopIntelSidebarProvider,
} from './provider.js';
import type { McpClientTarget } from './webview/protocol.js';

export interface VscodeApiLike {
  workspace: {
    getConfiguration(section?: string): {
      get<T>(section: string, defaultValue: T): T;
      update(section: string, value: unknown, configurationTarget?: unknown): Thenable<void>;
    };
  };
  window: {
    registerWebviewViewProvider(
      viewId: string,
      provider: vscode.WebviewViewProvider,
    ): vscode.Disposable;
    setStatusBarMessage(text: string, hideAfterTimeout?: number): vscode.Disposable;
    showInputBox(options?: vscode.InputBoxOptions): Thenable<string | undefined>;
    showQuickPick(
      items: readonly string[],
      options?: vscode.QuickPickOptions,
    ): Thenable<string | undefined>;
  };
  commands: {
    registerCommand(
      command: string,
      callback: (...args: unknown[]) => unknown,
    ): vscode.Disposable;
    executeCommand(command: string, ...rest: unknown[]): Thenable<unknown>;
  };
  env: {
    clipboard: {
      writeText(value: string): Thenable<void>;
    };
  };
  ConfigurationTarget: {
    Global: unknown;
  };
}

export interface ExtensionContextLike {
  secrets: vscode.SecretStorage;
  subscriptions: Array<{ dispose(): unknown }>;
}

function readSettings(vscodeApi: VscodeApiLike): ExtensionSettings {
  const cfg = vscodeApi.workspace.getConfiguration('shopintel');
  return {
    mode: cfg.get<ShopIntelMode>('mode', 'local'),
    provider: cfg.get<ShopIntelProvider>('provider', 'firecrawl'),
    customEndpoint: cfg.get<string>('customEndpoint', ''),
    brightdataZone: cfg.get<string>('brightdataZone', ''),
    apifyMaxTotalChargeUsd: cfg.get<number>('apifyMaxTotalChargeUsd', 0),
    apifyMemoryMb: cfg.get<number>('apifyMemoryMb', 0),
    playwrightHeadless: cfg.get<boolean>('playwrightHeadless', true),
    requestDelayMs: cfg.get<number>('requestDelayMs', 2000),
  };
}

async function updateSettings(
  vscodeApi: VscodeApiLike,
  updates: Partial<ExtensionSettings>,
): Promise<void> {
  const cfg = vscodeApi.workspace.getConfiguration('shopintel');
  const target = vscodeApi.ConfigurationTarget.Global;
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) {
      await cfg.update(key, value, target);
    }
  }
}

export function createShopIntelExtension(
  vscodeApi: VscodeApiLike,
  adapterDeps?: AdapterDependencies,
) {
  return {
    activate(context: ExtensionContextLike): { provider: ShopIntelSidebarProvider } {
      const host: HostAdapter = {
        secrets: context.secrets,
        getSettings: () => readSettings(vscodeApi),
        updateSettings: (updates) => updateSettings(vscodeApi, updates),
        copyToClipboard: async (text) => {
          await vscodeApi.env.clipboard.writeText(text);
        },
        setStatusBarMessage: (text, hideAfterMs = 4000) => {
          vscodeApi.window.setStatusBarMessage(text, hideAfterMs);
        },
        adapterDeps,
      };

      const provider = new ShopIntelSidebarProvider(host);

      context.subscriptions.push(
        vscodeApi.window.registerWebviewViewProvider(
          ShopIntelSidebarProvider.viewType,
          provider as unknown as vscode.WebviewViewProvider,
        ),
        vscodeApi.commands.registerCommand('shopintel.openSetup', async () => {
          await vscodeApi.commands.executeCommand('shopintel.researchView.focus');
          await provider.pushState();
          await provider.postMessage({
            type: 'statusMessage',
            payload: {
              level: 'info',
              text: 'Configure your Strict BYOK mode and API keys in the sidebar.',
            },
          });
        }),
        vscodeApi.commands.registerCommand('shopintel.lookupProduct', async () => {
          await vscodeApi.commands.executeCommand('shopintel.researchView.focus');
          const asinOrUrl = await vscodeApi.window.showInputBox({
            title: 'ShopIntel Product Research',
            prompt: 'Enter an Amazon ASIN or product URL',
            placeHolder: 'B09XS7JWHH or https://www.amazon.com/dp/B09XS7JWHH',
          });
          if (!asinOrUrl || !asinOrUrl.trim()) {
            return;
          }
          await provider.runResearch('specs', asinOrUrl.trim(), 'US');
        }),
        vscodeApi.commands.registerCommand(
          'shopintel.copyMcpConfig',
          async (clientArg?: unknown) => {
            let client: McpClientTarget | undefined;
            if (
              clientArg === 'cursor' ||
              clientArg === 'claude' ||
              clientArg === 'vscode'
            ) {
              client = clientArg;
            } else {
              const picked = await vscodeApi.window.showQuickPick(
                ['cursor', 'claude', 'vscode'],
                {
                  title: 'Copy Secret-Safe MCP Client Config',
                  placeHolder: 'Select MCP client format',
                },
              );
              if (picked === 'cursor' || picked === 'claude' || picked === 'vscode') {
                client = picked;
              }
            }
            if (!client) return;
            await provider.copyMcpConfig(client);
          },
        ),
        vscodeApi.commands.registerCommand('shopintel.clearSecrets', async () => {
          await provider.handleClearSecret('all');
        }),
      );

      return { provider };
    },
    deactivate(): void {
      // No background timers or handles to clean up.
    },
  };
}

export function activate(context: vscode.ExtensionContext): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const vscodeApi = require('vscode') as typeof import('vscode');
  createShopIntelExtension(vscodeApi as unknown as VscodeApiLike).activate(context);
}

export function deactivate(): void {
  // No-op.
}
