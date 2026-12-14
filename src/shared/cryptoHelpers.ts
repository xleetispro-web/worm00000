import type { CoinCode, CoinConfig, PlanId, SubscriptionStatus } from './types';

export const SUPPORTED_COINS: CoinConfig[] = [
  {
    code: 'USDT_TRC20',
    name: 'USDT (TRC-20)',
    symbol: 'USDT',
    network: 'TRON / TRC-20',
    warning: 'Send only USDT on the TRON (TRC-20) network. Other networks will result in permanent loss.',
    explorerName: 'Tronscan',
  },
  {
    code: 'USDT_BEP20',
    name: 'USDT (BEP-20)',
    symbol: 'USDT',
    network: 'BNB Smart Chain / BEP-20',
    warning: 'Send only USDT on the BNB Smart Chain (BEP-20) network.',
    explorerName: 'BscScan',
  },
  {
    code: 'BTC',
    name: 'Bitcoin (BTC)',
    symbol: 'BTC',
    network: 'Bitcoin Mainnet',
    warning: 'Send only native Bitcoin (BTC) on the Bitcoin Mainnet.',
    explorerName: 'Blockchain.com',
  },
  {
    code: 'BNB',
    name: 'BNB (BEP-20)',
    symbol: 'BNB',
    network: 'BNB Smart Chain / BEP-20',
    warning: 'Send only BNB on the BNB Smart Chain (BEP-20) network.',
    explorerName: 'BscScan',
  },
  {
    code: 'ETH',
    name: 'Ethereum (ERC-20)',
    symbol: 'ETH',
    network: 'Ethereum Mainnet / ERC-20',
    warning: 'Send only ETH on the Ethereum Mainnet (ERC-20). Do not use L2 networks.',
    explorerName: 'Etherscan',
  },
  {
    code: 'SOL',
    name: 'Solana (SOL)',
    symbol: 'SOL',
    network: 'Solana Mainnet',
    warning: 'Send only native SOL on the Solana Mainnet.',
    explorerName: 'Solscan',
  },
];

export const VALID_COIN_CODES = new Set<CoinCode>(SUPPORTED_COINS.map((c) => c.code));

export function isCoinCode(value: string): value is CoinCode {
  return VALID_COIN_CODES.has(value as CoinCode);
}

export function isPlanId(value: string): value is PlanId {
  return value === 'monthly' || value === 'lifetime';
}

export function getPlanLabel(plan: PlanId | 'none' | string): string {
  if (plan === 'monthly') return '1 Month';
  if (plan === 'lifetime') return 'Lifetime';
  return 'Free';
}

export function getCoinConfig(code: CoinCode): CoinConfig {
  return SUPPORTED_COINS.find((c) => c.code === code) ?? SUPPORTED_COINS[0];
}

export function getExplorerUrl(coin: CoinCode, txId: string): string {
  const cleanTx = encodeURIComponent(txId.trim());
  switch (coin) {
    case 'USDT_TRC20':
      return `https://tronscan.org/#/transaction/${cleanTx}`;
    case 'USDT_BEP20':
    case 'BNB':
      return `https://bscscan.com/tx/${cleanTx}`;
    case 'BTC':
      return `https://www.blockchain.com/explorer/transactions/btc/${cleanTx}`;
    case 'ETH':
      return `https://etherscan.io/tx/${cleanTx}`;
    case 'SOL':
      return `https://solscan.io/tx/${cleanTx}`;
  }
}

export function sanitizeExternalUrl(url: string | null | undefined, fallback = 'https://t.me/wormgpt_official'): string {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function sanitizeLogoUrl(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim().slice(0, 500);
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function validateEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function normalizeTelegramUsername(raw: string): string {
  let cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  cleaned = cleaned.replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i, '');
  cleaned = cleaned.replace(/^@+/, '');
  cleaned = cleaned.split(/[/?#]/)[0]?.trim() ?? '';
  if (!cleaned) return '';
  return `@${cleaned}`;
}

export function validateTelegramUsername(raw: string): boolean {
  const normalized = normalizeTelegramUsername(raw);
  return /^@[a-zA-Z0-9_]{3,32}$/.test(normalized);
}

export function getTelegramProfileUrl(raw: string | null | undefined): string | null {
  if (!raw || !validateTelegramUsername(raw)) return null;
  const normalized = normalizeTelegramUsername(raw);
  return `https://t.me/${normalized.slice(1)}`;
}

export function validateTxId(txId: string): { valid: boolean; reason?: string } {
  const trimmed = txId.trim();
  if (trimmed.length < 16) {
    return { valid: false, reason: 'Transaction hash must be at least 16 characters long.' };
  }
  if (trimmed.length > 128) {
    return { valid: false, reason: 'Transaction hash is too long (max 128 characters).' };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return { valid: false, reason: 'Transaction hash contains invalid characters.' };
  }
  return { valid: true };
}

export function normalizeCustomLicenseKey(raw: string): { valid: boolean; key?: string; reason?: string } {
  const cleaned = raw.trim().toUpperCase();
  if (cleaned.length < 6) {
    return { valid: false, reason: 'License key must be at least 6 characters.' };
  }
  if (cleaned.length > 48) {
    return { valid: false, reason: 'License key must be 48 characters or fewer.' };
  }
  if (!/^[A-Z0-9_-]+$/.test(cleaned)) {
    return { valid: false, reason: 'License key may only contain letters, numbers, dashes, and underscores.' };
  }
  return { valid: true, key: cleaned };
}

export function formatLicenseKey(rawHex: string): string {
  const clean = rawHex.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16).padEnd(16, 'X');
  return `WORM-${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}`;
}

const TRIAL_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function formatTrialKey(bytes: Uint8Array | number[]): string {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    const byte = bytes[i] ?? 0;
    suffix += TRIAL_KEY_ALPHABET[byte % TRIAL_KEY_ALPHABET.length];
  }
  return `WORM-TRIAL-${suffix}`;
}

export function formatProLicenseKey(bytes: Uint8Array | number[]): string {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    const byte = bytes[i] ?? 0;
    suffix += TRIAL_KEY_ALPHABET[byte % TRIAL_KEY_ALPHABET.length];
  }
  return `WORM-PRO-${suffix}`;
}

export function isLicenseKeyExpired(expiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const iso = expiresAt.includes('T') ? expiresAt : `${expiresAt.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs;
}

export const STRICT_MAX_OUTPUT_TOKENS = 600;

export function clampMaxTokens(requested?: number): number {
  if (typeof requested === 'number' && Number.isFinite(requested) && requested > 0) {
    return Math.min(STRICT_MAX_OUTPUT_TOKENS, Math.floor(requested));
  }
  return STRICT_MAX_OUTPUT_TOKENS;
}

export function shouldLockTrialOnSignup(existingAccountsMatchingIpOrDevice: number): boolean {
  return existingAccountsMatchingIpOrDevice > 0;
}

export interface AccessRecord {
  prompts_used: number;
  subscription_status: SubscriptionStatus;
  license_key: string | null;
  is_banned: number | boolean;
}

export type AccessDecision =
  | { allowed: true; tier: 'pro'; promptsUsed: number; freeRemaining: number }
  | { allowed: true; tier: 'free'; promptsUsed: number; freeRemaining: number }
  | { allowed: false; code: 'BANNED'; promptsUsed: number; freeRemaining: number }
  | { allowed: false; code: 'TRIAL_EXHAUSTED'; promptsUsed: number; freeRemaining: number };

export function evaluateChatAccess(
  matchingRecords: AccessRecord[],
  suppliedLicenseRecord: AccessRecord | null = null,
  freeTrialLimit = 2
): AccessDecision {
  const safeLimit = Math.max(0, Math.floor(Number(freeTrialLimit) || 0));
  const allRelevant = suppliedLicenseRecord
    ? [...matchingRecords, suppliedLicenseRecord]
    : matchingRecords;

  const maxPromptsUsed = matchingRecords.reduce(
    (max, rec) => Math.max(max, Number(rec.prompts_used) || 0),
    0
  );

  const isBanned = allRelevant.some((rec) => Boolean(rec.is_banned));
  if (isBanned) {
    return {
      allowed: false,
      code: 'BANNED',
      promptsUsed: maxPromptsUsed,
      freeRemaining: 0,
    };
  }

  const hasProRecord = matchingRecords.some((rec) => rec.subscription_status === 'pro');
  const hasValidSuppliedLicense =
    suppliedLicenseRecord !== null &&
    suppliedLicenseRecord.subscription_status === 'pro' &&
    Boolean(suppliedLicenseRecord.license_key);

  if (hasProRecord || hasValidSuppliedLicense) {
    return {
      allowed: true,
      tier: 'pro',
      promptsUsed: maxPromptsUsed,
      freeRemaining: 0,
    };
  }

  if (maxPromptsUsed >= safeLimit) {
    return {
      allowed: false,
      code: 'TRIAL_EXHAUSTED',
      promptsUsed: maxPromptsUsed,
      freeRemaining: 0,
    };
  }

  return {
    allowed: true,
    tier: 'free',
    promptsUsed: maxPromptsUsed,
    freeRemaining: Math.max(0, safeLimit - maxPromptsUsed),
  };
}

export function shouldAutoOpenPremiumPopup(params: {
  promptsUsed: number;
  freeTrialLimit: number;
  premiumPopupAfterPrompts: number;
  isPro: boolean;
}): boolean {
  if (params.isPro) return false;
  const used = Math.max(0, Math.floor(Number(params.promptsUsed) || 0));
  const trialLimit = Math.max(0, Math.floor(Number(params.freeTrialLimit) || 0));
  const popupAfter = Math.max(0, Math.floor(Number(params.premiumPopupAfterPrompts) || 0));
  if (used <= 0) return false;
  if (trialLimit > 0 && used >= trialLimit) return true;
  if (popupAfter > 0 && used >= popupAfter) return true;
  return false;
}

export type AccountChatDecision =
  | { allowed: false; code: 'AUTH_REQUIRED'; trialPromptsRemaining: 0 }
  | { allowed: false; code: 'BANNED'; trialPromptsRemaining: 0 }
  | { allowed: true; tier: 'pro'; trialPromptsRemaining: number }
  | { allowed: true; tier: 'free'; trialPromptsRemaining: number }
  | { allowed: false; code: 'TRIAL_EXHAUSTED'; trialPromptsRemaining: 0 };

export function evaluateAccountChatAccess(params: {
  account: {
    subscription_status: string;
    trial_prompts_remaining: number;
    is_banned: number | boolean;
  } | null;
  relatedRecords: AccessRecord[];
  suppliedLicenseRecord: AccessRecord | null;
}): AccountChatDecision {
  if (!params.account) {
    return { allowed: false, code: 'AUTH_REQUIRED', trialPromptsRemaining: 0 };
  }

  const allRelevant = params.suppliedLicenseRecord
    ? [...params.relatedRecords, params.suppliedLicenseRecord]
    : params.relatedRecords;

  const isBanned =
    Boolean(params.account.is_banned) || allRelevant.some((rec) => Boolean(rec.is_banned));
  if (isBanned) {
    return { allowed: false, code: 'BANNED', trialPromptsRemaining: 0 };
  }

  const hasPro =
    params.account.subscription_status === 'pro' ||
    params.relatedRecords.some((rec) => rec.subscription_status === 'pro') ||
    (params.suppliedLicenseRecord !== null &&
      params.suppliedLicenseRecord.subscription_status === 'pro' &&
      Boolean(params.suppliedLicenseRecord.license_key));

  const remaining = Math.max(0, Math.floor(Number(params.account.trial_prompts_remaining) || 0));

  if (hasPro) {
    return { allowed: true, tier: 'pro', trialPromptsRemaining: remaining };
  }

  if (remaining <= 0) {
    return { allowed: false, code: 'TRIAL_EXHAUSTED', trialPromptsRemaining: 0 };
  }

  return { allowed: true, tier: 'free', trialPromptsRemaining: remaining };
}

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string | null
): string {
  const pickFirst = (val: string | string[] | undefined): string | null => {
    if (!val) return null;
    const raw = Array.isArray(val) ? val[0] : val;
    const first = raw.split(',')[0]?.trim();
    return first || null;
  };

  const rawIp =
    pickFirst(headers['cf-connecting-ip']) ??
    pickFirst(headers['x-forwarded-for']) ??
    remoteAddress ??
    '127.0.0.1';

  return rawIp.replace(/^::ffff:/, '').slice(0, 64);
}
