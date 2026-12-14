import crypto from 'crypto';
import { getSetting, setSetting } from './db.ts';
import type { AdminApiKeysState, AdminApiKeysUpdatePayload } from '../src/shared/types.ts';
import { STRICT_MAX_OUTPUT_TOKENS } from '../src/shared/cryptoHelpers.ts';

const VAULT_SALT_KEY = 'vault_master_salt_v1';
const ENCRYPTED_PREFIX = 'enc:v1:';

const DB_KEYS = {
  veniceApiKey: 'secret_venice_api_key',
  veniceBaseUrl: 'config_venice_base_url',
  veniceModel: 'config_venice_model',
  openAiApiKey: 'secret_openai_api_key',
  openAiBaseUrl: 'config_openai_base_url',
  openAiModel: 'config_openai_model',
  tronGridApiKey: 'secret_trongrid_api_key',
  geminiApiKey: 'secret_gemini_api_key',
} as const;

export const DEFAULT_VENICE_BASE_URL = 'https://api.venice.ai/api/v1';
export const DEFAULT_VENICE_MODEL = 'venice-uncensored';

/**
 * Masks any API key for safe display in the Super Admin UI (never exposes full plaintext).
 */
export function maskSecretValue(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  if (cleaned.length <= 8) {
    return `${cleaned.slice(0, 2)}••••${cleaned.slice(-2)}`;
  }
  return `${cleaned.slice(0, 4)}••••••••${cleaned.slice(-4)}`;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.') ||
    host.startsWith('::ffff:169.254.')
  ) {
    return true;
  }

  // Check IPv4 numeric / private / link-local / loopback ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

/**
 * Validates an external API base URL against SSRF risks (HTTPS only, public host only, no embedded credentials).
 */
export function validateSafeApiBaseUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Base URL cannot be empty.' };
  }
  if (trimmed.length > 260) {
    return { valid: false, error: 'Base URL is too long.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid HTTPS URL (e.g. https://api.venice.ai/api/v1).' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only secure https:// API endpoints are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Credentials inside the URL are not permitted.' };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { valid: false, error: 'Private, loopback, or local network hosts are blocked for security.' };
  }

  const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  return { valid: true, normalized };
}

/**
 * Pure AES-256-GCM authenticated encryption helpers.
 */
export function encryptSecret(plaintext: string, keyBuf: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptSecret(stored: string | null | undefined, keyBuf: Buffer): string | null {
  if (!stored || !stored.startsWith(ENCRYPTED_PREFIX)) return null;
  const parts = stored.slice(ENCRYPTED_PREFIX.length).split(':');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const ciphertext = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return plain.trim() || null;
  } catch {
    return null;
  }
}

let cachedVaultKey: Buffer | null = null;

function getVaultKey(): Buffer {
  if (cachedVaultKey) return cachedVaultKey;
  let saltHex = getSetting(VAULT_SALT_KEY);
  if (!saltHex || saltHex.length < 32) {
    saltHex = crypto.randomBytes(32).toString('hex');
    setSetting(VAULT_SALT_KEY, saltHex);
  }
  const envSeed =
    process.env.JWT_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    'wormgpt-local-vault-seed';
  cachedVaultKey = crypto.scryptSync(envSeed, saltHex, 32);
  return cachedVaultKey;
}

function readStoredSecret(dbKey: string): string | null {
  const raw = getSetting(dbKey);
  if (!raw) return null;
  return decryptSecret(raw, getVaultKey());
}

function writeStoredSecret(dbKey: string, plaintext: string): void {
  const cleaned = plaintext.trim();
  if (!cleaned) {
    setSetting(dbKey, '');
    return;
  }
  setSetting(dbKey, encryptSecret(cleaned, getVaultKey()));
}

function cleanEnvValue(raw: string | undefined, placeholders: string[]): string | null {
  const val = (raw || '').trim();
  if (!val || placeholders.includes(val)) return null;
  return val;
}

export interface EffectiveRuntimeKeys {
  veniceApiKey: string | null;
  veniceBaseUrl: string;
  veniceModel: string;
  openAiApiKey: string | null;
  openAiBaseUrl: string;
  openAiModel: string;
  tronGridApiKey: string | null;
  geminiApiKey: string | null;
}

/**
 * Resolves live runtime keys for server-side inference & blockchain polling.
 * Priority: Admin Panel encrypted override -> .env fallback.
 */
export function getEffectiveRuntimeKeys(): EffectiveRuntimeKeys {
  const dbVenice = readStoredSecret(DB_KEYS.veniceApiKey);
  const envVenice = cleanEnvValue(process.env.VENICE_API_KEY, ['MY_VENICE_API_KEY']);

  const dbOpenAi = readStoredSecret(DB_KEYS.openAiApiKey);
  const envOpenAi = cleanEnvValue(process.env.AI_API_KEY, ['MY_AI_API_KEY']);

  const dbTron = readStoredSecret(DB_KEYS.tronGridApiKey);
  const envTron = cleanEnvValue(process.env.TRONGRID_API_KEY, ['MY_TRONGRID_API_KEY']);

  const dbGemini = readStoredSecret(DB_KEYS.geminiApiKey);
  const envGemini = cleanEnvValue(process.env.GEMINI_API_KEY, ['MY_GEMINI_API_KEY']);

  const veniceBaseRaw =
    getSetting(DB_KEYS.veniceBaseUrl)?.trim() ||
    process.env.VENICE_API_BASE_URL?.trim() ||
    DEFAULT_VENICE_BASE_URL;
  const veniceBaseValidated = validateSafeApiBaseUrl(veniceBaseRaw);

  const openAiBaseRaw =
    getSetting(DB_KEYS.openAiBaseUrl)?.trim() ||
    process.env.AI_API_BASE_URL?.trim() ||
    DEFAULT_VENICE_BASE_URL;
  const openAiBaseValidated = validateSafeApiBaseUrl(openAiBaseRaw);

  return {
    veniceApiKey: dbVenice || envVenice,
    veniceBaseUrl: veniceBaseValidated.valid && veniceBaseValidated.normalized
      ? veniceBaseValidated.normalized
      : DEFAULT_VENICE_BASE_URL,
    veniceModel:
      getSetting(DB_KEYS.veniceModel)?.trim() ||
      process.env.VENICE_MODEL_NAME?.trim() ||
      DEFAULT_VENICE_MODEL,
    openAiApiKey: dbOpenAi || envOpenAi,
    openAiBaseUrl: openAiBaseValidated.valid && openAiBaseValidated.normalized
      ? openAiBaseValidated.normalized
      : DEFAULT_VENICE_BASE_URL,
    openAiModel:
      getSetting(DB_KEYS.openAiModel)?.trim() ||
      process.env.AI_MODEL_NAME?.trim() ||
      DEFAULT_VENICE_MODEL,
    tronGridApiKey: dbTron || envTron,
    geminiApiKey: dbGemini || envGemini,
  };
}

/**
 * Returns masked status for the Super Admin API Keys dashboard (never returns raw secrets).
 */
export function getAdminApiKeysState(): AdminApiKeysState {
  const dbVenice = readStoredSecret(DB_KEYS.veniceApiKey);
  const envVenice = cleanEnvValue(process.env.VENICE_API_KEY, ['MY_VENICE_API_KEY']);
  const effVenice = dbVenice || envVenice;

  const dbOpenAi = readStoredSecret(DB_KEYS.openAiApiKey);
  const envOpenAi = cleanEnvValue(process.env.AI_API_KEY, ['MY_AI_API_KEY']);
  const effOpenAi = dbOpenAi || envOpenAi;

  const dbTron = readStoredSecret(DB_KEYS.tronGridApiKey);
  const envTron = cleanEnvValue(process.env.TRONGRID_API_KEY, ['MY_TRONGRID_API_KEY']);
  const effTron = dbTron || envTron;

  const dbGemini = readStoredSecret(DB_KEYS.geminiApiKey);
  const envGemini = cleanEnvValue(process.env.GEMINI_API_KEY, ['MY_GEMINI_API_KEY']);
  const effGemini = dbGemini || envGemini;

  const runtime = getEffectiveRuntimeKeys();
  const activeEngine = effVenice
    ? `Venice AI (${runtime.veniceModel})`
    : effOpenAi
    ? `Custom OpenAI (${runtime.openAiModel})`
    : effGemini
    ? 'Gemini Fallback (gemini-4-hydrogen)'
    : 'Not Configured';

  return {
    activeEngine,
    maxOutputTokens: STRICT_MAX_OUTPUT_TOKENS,
    venice: {
      configured: Boolean(effVenice),
      source: dbVenice ? 'admin_panel' : envVenice ? 'env' : 'none',
      maskedKey: maskSecretValue(effVenice),
      baseUrl: runtime.veniceBaseUrl,
      model: runtime.veniceModel,
    },
    openAi: {
      configured: Boolean(effOpenAi),
      source: dbOpenAi ? 'admin_panel' : envOpenAi ? 'env' : 'none',
      maskedKey: maskSecretValue(effOpenAi),
      baseUrl: runtime.openAiBaseUrl,
      model: runtime.openAiModel,
    },
    tronGrid: {
      configured: Boolean(effTron),
      source: dbTron ? 'admin_panel' : envTron ? 'env' : 'none',
      maskedKey: maskSecretValue(effTron),
    },
    gemini: {
      configured: Boolean(effGemini),
      source: dbGemini ? 'admin_panel' : envGemini ? 'env' : 'none',
      maskedKey: maskSecretValue(effGemini),
    },
  };
}

/**
 * Validates and persists encrypted API key updates from the Super Admin Panel.
 */
export function updateAdminApiKeys(payload: AdminApiKeysUpdatePayload): {
  ok: true;
  state: AdminApiKeysState;
} | {
  ok: false;
  error: string;
} {
  if (typeof payload.veniceBaseUrl === 'string' && payload.veniceBaseUrl.trim()) {
    const check = validateSafeApiBaseUrl(payload.veniceBaseUrl);
    if (!check.valid) return { ok: false, error: `Venice Base URL: ${check.error}` };
    setSetting(DB_KEYS.veniceBaseUrl, check.normalized!);
  }
  if (typeof payload.openAiBaseUrl === 'string' && payload.openAiBaseUrl.trim()) {
    const check = validateSafeApiBaseUrl(payload.openAiBaseUrl);
    if (!check.valid) return { ok: false, error: `Custom API Base URL: ${check.error}` };
    setSetting(DB_KEYS.openAiBaseUrl, check.normalized!);
  }

  if (typeof payload.veniceModel === 'string' && payload.veniceModel.trim()) {
    setSetting(DB_KEYS.veniceModel, payload.veniceModel.trim().slice(0, 120));
  }
  if (typeof payload.openAiModel === 'string' && payload.openAiModel.trim()) {
    setSetting(DB_KEYS.openAiModel, payload.openAiModel.trim().slice(0, 120));
  }

  if (payload.clearVeniceApiKey) {
    writeStoredSecret(DB_KEYS.veniceApiKey, '');
  } else if (typeof payload.veniceApiKey === 'string' && payload.veniceApiKey.trim()) {
    if (payload.veniceApiKey.trim().length < 8) {
      return { ok: false, error: 'Venice API Key looks too short (minimum 8 characters).' };
    }
    writeStoredSecret(DB_KEYS.veniceApiKey, payload.veniceApiKey.trim());
  }

  if (payload.clearOpenAiApiKey) {
    writeStoredSecret(DB_KEYS.openAiApiKey, '');
  } else if (typeof payload.openAiApiKey === 'string' && payload.openAiApiKey.trim()) {
    if (payload.openAiApiKey.trim().length < 8) {
      return { ok: false, error: 'Custom OpenAI API Key looks too short (minimum 8 characters).' };
    }
    writeStoredSecret(DB_KEYS.openAiApiKey, payload.openAiApiKey.trim());
  }

  if (payload.clearTronGridApiKey) {
    writeStoredSecret(DB_KEYS.tronGridApiKey, '');
  } else if (typeof payload.tronGridApiKey === 'string' && payload.tronGridApiKey.trim()) {
    if (payload.tronGridApiKey.trim().length < 8) {
      return { ok: false, error: 'TronGrid API Key looks too short (minimum 8 characters).' };
    }
    writeStoredSecret(DB_KEYS.tronGridApiKey, payload.tronGridApiKey.trim());
  }

  if (payload.clearGeminiApiKey) {
    writeStoredSecret(DB_KEYS.geminiApiKey, '');
  } else if (typeof payload.geminiApiKey === 'string' && payload.geminiApiKey.trim()) {
    if (payload.geminiApiKey.trim().length < 8) {
      return { ok: false, error: 'Gemini API Key looks too short (minimum 8 characters).' };
    }
    writeStoredSecret(DB_KEYS.geminiApiKey, payload.geminiApiKey.trim());
  }

  return { ok: true, state: getAdminApiKeysState() };
}

/**
 * Executes a safe server-side connectivity test against Venice AI, Custom OpenAI, or TronGrid.
 */
export async function testProviderConnection(
  target: 'venice' | 'openai' | 'trongrid'
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const runtime = getEffectiveRuntimeKeys();
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    if (target === 'trongrid') {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (runtime.tronGridApiKey) {
        headers['TRON-PRO-API-KEY'] = runtime.tronGridApiKey;
      }
      const res = await fetch('https://api.trongrid.io/v1/blocks/latest', {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        return {
          ok: false,
          latencyMs,
          message: `TronGrid responded with HTTP ${res.status}. Verify your TronGrid API key.`,
        };
      }
      return {
        ok: true,
        latencyMs,
        message: runtime.tronGridApiKey
          ? `Connected to TronGrid Pro API (${latencyMs}ms). Live TRC-20 auto-verification ready.`
          : `Connected to TronGrid public tier (${latencyMs}ms). Add a TronGrid key for higher rate limits.`,
      };
    }

    const isVenice = target === 'venice';
    const apiKey = isVenice ? runtime.veniceApiKey : runtime.openAiApiKey;
    const baseUrl = isVenice ? runtime.veniceBaseUrl : runtime.openAiBaseUrl;
    const label = isVenice ? 'Venice AI' : 'Custom OpenAI-Compatible API';

    if (!apiKey) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `${label} key is not configured yet.`,
      };
    }

    const urlCheck = validateSafeApiBaseUrl(baseUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: urlCheck.error || 'Invalid API Base URL.',
      };
    }

    const res = await fetch(`${urlCheck.normalized}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return {
        ok: false,
        latencyMs,
        message: `${label} returned HTTP ${res.status}. Check your API key and Base URL.`,
      };
    }
    return {
      ok: true,
      latencyMs,
      message: `${label} verified successfully (${latencyMs}ms). Ready for live chat requests.`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      message: 'Connection timed out or upstream host could not be reached.',
    };
  } finally {
    clearTimeout(timer);
  }
}
