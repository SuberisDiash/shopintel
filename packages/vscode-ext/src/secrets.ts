export const SECRET_KEYS = {
  firecrawlApiKey: 'shopintel.secret.firecrawlApiKey',
  brightdataApiToken: 'shopintel.secret.brightdataApiToken',
  apifyToken: 'shopintel.secret.apifyToken',
  customToken: 'shopintel.secret.customToken',
} as const;

export type SecretKeyAlias = keyof typeof SECRET_KEYS;

export type SecretFlags = Record<SecretKeyAlias, boolean>;

export type SecretValueMap = Partial<Record<SecretKeyAlias, string>>;

export interface SecretStorageLike {
  get(key: string): Thenable<string | undefined> | Promise<string | undefined>;
  store(key: string, value: string): Thenable<void> | Promise<void>;
  delete(key: string): Thenable<void> | Promise<void>;
}

const SECRET_ALIASES: readonly SecretKeyAlias[] = [
  'firecrawlApiKey',
  'brightdataApiToken',
  'apifyToken',
  'customToken',
];

export function isSecretKeyAlias(value: unknown): value is SecretKeyAlias {
  return typeof value === 'string' && value in SECRET_KEYS;
}

export async function readSecrets(storage: SecretStorageLike): Promise<SecretValueMap> {
  const entries = await Promise.all(
    SECRET_ALIASES.map(async (alias) => {
      const raw = await storage.get(SECRET_KEYS[alias]);
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      return [alias, trimmed.length > 0 ? trimmed : undefined] as const;
    }),
  );

  const result: SecretValueMap = {};
  for (const [alias, value] of entries) {
    if (value !== undefined) {
      result[alias] = value;
    }
  }
  return result;
}

export async function readSecretFlags(storage: SecretStorageLike): Promise<SecretFlags> {
  const secrets = await readSecrets(storage);
  return {
    firecrawlApiKey: Boolean(secrets.firecrawlApiKey),
    brightdataApiToken: Boolean(secrets.brightdataApiToken),
    apifyToken: Boolean(secrets.apifyToken),
    customToken: Boolean(secrets.customToken),
  };
}

export async function writeSecrets(
  storage: SecretStorageLike,
  updates: SecretValueMap,
): Promise<void> {
  for (const alias of SECRET_ALIASES) {
    if (!(alias in updates)) continue;
    const raw = updates[alias];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
      await storage.store(SECRET_KEYS[alias], trimmed);
    }
  }
}

export async function clearSecret(
  storage: SecretStorageLike,
  alias: SecretKeyAlias,
): Promise<void> {
  await storage.delete(SECRET_KEYS[alias]);
}

export async function clearAllSecrets(storage: SecretStorageLike): Promise<void> {
  for (const alias of SECRET_ALIASES) {
    await storage.delete(SECRET_KEYS[alias]);
  }
}
