import type {
  ExtractionTask,
  RedactedShopIntelStatus,
  ShopIntelMode,
  ShopIntelProvider,
} from '@shopintel/mcp-server/service';
import type { SecretFlags, SecretKeyAlias, SecretValueMap } from '../secrets.js';

export type McpClientTarget = 'cursor' | 'claude' | 'vscode';

export interface SaveConfigPayload {
  mode: ShopIntelMode;
  provider?: ShopIntelProvider;
  customEndpoint?: string;
  brightdataZone?: string;
  apifyMaxTotalChargeUsd?: number;
  apifyMemoryMb?: number;
  playwrightHeadless: boolean;
  requestDelayMs: number;
  secrets?: SecretValueMap;
}

export interface ClearSecretPayload {
  key: SecretKeyAlias | 'all';
}

export interface RunResearchPayload {
  task: ExtractionTask;
  asinOrUrl: string;
  marketplace?: string;
}

export interface CopyMcpConfigPayload {
  client: McpClientTarget;
}

export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'saveConfig'; payload: SaveConfigPayload }
  | { type: 'clearSecret'; payload: ClearSecretPayload }
  | { type: 'runResearch'; payload: RunResearchPayload }
  | { type: 'testConnection' }
  | { type: 'copyMcpConfig'; payload: CopyMcpConfigPayload };

export interface SidebarStatePayload {
  status: RedactedShopIntelStatus;
  config: {
    customEndpoint: string;
    brightdataZone: string;
    apifyMaxTotalChargeUsd?: number;
    apifyMemoryMb?: number;
  };
  secretFlags: SecretFlags;
}

export type HostToWebviewMessage =
  | { type: 'state'; payload: SidebarStatePayload }
  | { type: 'researchResult'; payload: { task: ExtractionTask; data: unknown } }
  | { type: 'statusMessage'; payload: { level: 'info' | 'success' | 'error'; text: string } };

const VALID_TASKS = new Set<ExtractionTask>(['specs', 'reviews', 'pricing', 'bsr']);
const VALID_CLIENTS = new Set<McpClientTarget>(['cursor', 'claude', 'vscode']);

export function isWebviewToHostMessage(value: unknown): value is WebviewToHostMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  if (typeof msg.type !== 'string') return false;

  switch (msg.type) {
    case 'ready':
    case 'testConnection':
      return true;
    case 'saveConfig': {
      const p = msg.payload as Record<string, unknown> | undefined;
      return Boolean(
        p &&
          typeof p === 'object' &&
          typeof p.mode === 'string' &&
          typeof p.playwrightHeadless === 'boolean' &&
          typeof p.requestDelayMs === 'number',
      );
    }
    case 'clearSecret': {
      const p = msg.payload as Record<string, unknown> | undefined;
      return Boolean(p && typeof p === 'object' && typeof p.key === 'string');
    }
    case 'runResearch': {
      const p = msg.payload as Record<string, unknown> | undefined;
      return Boolean(
        p &&
          typeof p === 'object' &&
          typeof p.task === 'string' &&
          VALID_TASKS.has(p.task as ExtractionTask) &&
          typeof p.asinOrUrl === 'string',
      );
    }
    case 'copyMcpConfig': {
      const p = msg.payload as Record<string, unknown> | undefined;
      return Boolean(
        p &&
          typeof p === 'object' &&
          typeof p.client === 'string' &&
          VALID_CLIENTS.has(p.client as McpClientTarget),
      );
    }
    default:
      return false;
  }
}
