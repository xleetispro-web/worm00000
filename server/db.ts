import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  computeProgressiveLockout,
  formatLockDuration,
  shouldDecayStrikes,
  type AuthShieldScope,
} from '../src/shared/bruteForcePolicy.ts';
import {
  formatLicenseKey,
  formatTrialKey,
  normalizeCustomLicenseKey,
  sanitizeExternalUrl,
  sanitizeLogoUrl,
  shouldLockTrialOnSignup,
  SUPPORTED_COINS,
} from '../src/shared/cryptoHelpers.ts';
import type {
  AdminOverviewStats,
  AdminRole,
  AdminSettings,
  AiChatLogEntry,
  AiChatLogUserSummary,
  AuthLockoutRecord,
  AuthUser,
  BlockedIpRecord,
  CoinCode,
  LandingFaqItem,
  LandingFeatureItem,
  PaymentOrder,
  PaymentStatus,
  PlanId,
  PublicSettings,
  PublicTrackedOrder,
  RegisteredAccount,
  SecurityEventRecord,
  SecurityShieldSummary,
  SubAdminAccount,
  SubscriptionStatus,
  SupportChatSession,
  SupportMessage,
  TrackedUser,
} from '../src/shared/types.ts';

const DB_FILE = path.resolve(process.cwd(), process.env.DB_PATH || 'tpt.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize base schema
db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    ip_address TEXT NOT NULL DEFAULT '',
    device_fingerprint TEXT NOT NULL DEFAULT '',
    subscription_status TEXT NOT NULL DEFAULT 'free' CHECK (subscription_status IN ('free', 'pending', 'pro')),
    plan_type TEXT NOT NULL DEFAULT 'none' CHECK (plan_type IN ('none', 'monthly', 'lifetime')),
    license_key TEXT UNIQUE,
    is_banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_accounts_email ON accounts(email);
  CREATE INDEX IF NOT EXISTS idx_accounts_license ON accounts(license_key);

  CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER,
    ip_address TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    prompts_used INTEGER NOT NULL DEFAULT 0,
    last_prompt_text TEXT NOT NULL DEFAULT '',
    first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
    subscription_status TEXT NOT NULL DEFAULT 'free' CHECK (subscription_status IN ('free', 'pending', 'pro')),
    plan_type TEXT NOT NULL DEFAULT 'none',
    license_key TEXT UNIQUE,
    is_banned INTEGER NOT NULL DEFAULT 0,
    UNIQUE(ip_address, device_fingerprint),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_ip ON users(ip_address);
  CREATE INDEX IF NOT EXISTS idx_users_fp ON users(device_fingerprint);
  CREATE INDEX IF NOT EXISTS idx_users_license ON users(license_key);

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_code TEXT UNIQUE,
    user_id INTEGER,
    account_id INTEGER,
    ip_address TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    plan TEXT NOT NULL CHECK (plan IN ('monthly', 'lifetime')),
    amount_usd REAL NOT NULL,
    coin TEXT NOT NULL,
    wallet_address TEXT NOT NULL,
    tx_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verifying', 'approved', 'completed', 'rejected')),
    admin_note TEXT NOT NULL DEFAULT '',
    license_key TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
  CREATE INDEX IF NOT EXISTS idx_payments_tx ON payments(tx_id);

  CREATE TABLE IF NOT EXISTS support_chats (
    id TEXT PRIMARY KEY,
    visitor_name TEXT NOT NULL,
    visitor_contact TEXT NOT NULL,
    topic TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    account_email TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    sender TEXT NOT NULL CHECK (sender IN ('user', 'agent', 'system')),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (session_id) REFERENCES support_chats(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_support_messages_session ON support_messages(session_id);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'super_admin',
    sub_admin_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sub_admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ai_chat_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id TEXT NOT NULL DEFAULT '',
    user_id INTEGER,
    account_id INTEGER,
    user_name TEXT NOT NULL DEFAULT 'Guest Visitor',
    user_email TEXT,
    ip_address TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    subscription_status TEXT NOT NULL DEFAULT 'free',
    prompt_text TEXT NOT NULL,
    response_text TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_created ON ai_chat_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_user ON ai_chat_logs(user_id);
  CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_account ON ai_chat_logs(account_id);
  CREATE INDEX IF NOT EXISTS idx_ai_chat_logs_thread ON ai_chat_logs(thread_id);

  CREATE TABLE IF NOT EXISTS auth_lockouts (
    bucket_key TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    target_identifier TEXT NOT NULL DEFAULT '',
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_attempt_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_auth_lockouts_ip ON auth_lockouts(ip_address);
  CREATE INDEX IF NOT EXISTS idx_auth_lockouts_locked ON auth_lockouts(locked_until);

  CREATE TABLE IF NOT EXISTS blocked_ips (
    ip_address TEXT PRIMARY KEY,
    reason TEXT NOT NULL DEFAULT 'Manual block by Super Admin',
    blocked_by TEXT NOT NULL DEFAULT 'Super Admin',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    scope TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    target_identifier TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events(created_at DESC);
`);

// Safe incremental migrations for existing tpt.db files
function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'account_id', 'INTEGER');
ensureColumn('users', 'plan_type', "TEXT NOT NULL DEFAULT 'none'");
ensureColumn('accounts', 'registration_ip', "TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'last_login_ip', "TEXT NOT NULL DEFAULT ''");
ensureColumn('accounts', 'plan_expires_at', 'TEXT');
ensureColumn('accounts', 'trial_key', 'TEXT');
ensureColumn('accounts', 'trial_key_claimed', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('accounts', 'trial_prompts_remaining', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('accounts', 'telegram_username', "TEXT NOT NULL DEFAULT ''");
ensureColumn('admin_sessions', 'role', "TEXT NOT NULL DEFAULT 'super_admin'");
ensureColumn('admin_sessions', 'sub_admin_id', 'INTEGER');
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_trial_key ON accounts(trial_key) WHERE trial_key IS NOT NULL;
  UPDATE accounts SET registration_ip = ip_address WHERE registration_ip = '' AND ip_address != '';
  UPDATE accounts SET last_login_ip = ip_address WHERE last_login_ip = '' AND ip_address != '';
  UPDATE accounts SET trial_key_claimed = 1 WHERE trial_key IS NOT NULL AND TRIM(trial_key) != '';
`);

// Migrate payments table if it still has legacy plan or limited status CHECK constraints
const paymentsSchema = db
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='payments'")
  .get() as { sql: string } | undefined;

if (
  paymentsSchema?.sql &&
  (paymentsSchema.sql.includes("'starter'") || !paymentsSchema.sql.includes("'verifying'"))
) {
  const existingCols = (
    db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  const hasAccountId = existingCols.includes('account_id');
  const hasOrderCode = existingCols.includes('order_code');
  const hasAdminNote = existingCols.includes('admin_note');
  const hasUpdatedAt = existingCols.includes('updated_at');

  db.exec(`
    PRAGMA foreign_keys = OFF;
    CREATE TABLE payments_v3 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE,
      user_id INTEGER,
      account_id INTEGER,
      ip_address TEXT NOT NULL,
      device_fingerprint TEXT NOT NULL,
      plan TEXT NOT NULL CHECK (plan IN ('monthly', 'lifetime')),
      amount_usd REAL NOT NULL,
      coin TEXT NOT NULL,
      wallet_address TEXT NOT NULL,
      tx_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verifying', 'approved', 'completed', 'rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      license_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );
    INSERT INTO payments_v3 (id, order_code, user_id, account_id, ip_address, device_fingerprint, plan, amount_usd, coin, wallet_address, tx_id, status, admin_note, license_key, created_at, updated_at, reviewed_at)
    SELECT
      id,
      ${hasOrderCode ? 'order_code' : 'NULL'},
      user_id,
      ${hasAccountId ? 'account_id' : 'NULL'},
      ip_address,
      device_fingerprint,
      CASE WHEN plan = 'lifetime' OR plan = 'pro' THEN 'lifetime' ELSE 'monthly' END,
      amount_usd,
      coin,
      wallet_address,
      tx_id,
      status,
      ${hasAdminNote ? "COALESCE(admin_note, '')" : "''"},
      license_key,
      created_at,
      ${hasUpdatedAt ? 'COALESCE(updated_at, created_at)' : 'created_at'},
      reviewed_at
    FROM payments;
    DROP TABLE payments;
    ALTER TABLE payments_v3 RENAME TO payments;
    CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
    CREATE INDEX IF NOT EXISTS idx_payments_tx ON payments(tx_id);
    CREATE INDEX IF NOT EXISTS idx_payments_code ON payments(order_code);
    PRAGMA foreign_keys = ON;
  `);
} else {
  ensureColumn('payments', 'account_id', 'INTEGER');
  ensureColumn('payments', 'order_code', 'TEXT');
  ensureColumn('payments', 'admin_note', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('payments', 'updated_at', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE INDEX IF NOT EXISTS idx_payments_code ON payments(order_code)`);
}

// Backfill order_code and updated_at for any legacy rows
const missingCodeRows = db
  .prepare(`SELECT id, created_at FROM payments WHERE order_code IS NULL OR order_code = ''`)
  .all() as Array<{ id: number; created_at: string }>;
for (const row of missingCodeRows) {
  const code = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  db.prepare(
    `UPDATE payments SET order_code = ?, updated_at = CASE WHEN updated_at = '' OR updated_at IS NULL THEN created_at ELSE updated_at END WHERE id = ?`
  ).run(code, row.id);
}

const DEFAULT_LANDING_FEATURES: LandingFeatureItem[] = [
  {
    title: 'Direct & Unfiltered Responses',
    description:
      'Straight-to-the-point answers without unnecessary warnings, lectures, or delays. Built for engineers, researchers, and power users who want signal immediately.',
  },
  {
    title: 'Zero-Log Privacy',
    description:
      'Ephemeral local sessions, encrypted account credentials, and anonymous crypto billing—no credit cards, no identity verification, and no public prompt logs.',
  },
  {
    title: 'Instant Crypto Access',
    description:
      'Pay seamlessly with BTC, USDT, BNB, ETH, or SOL via QR code and TxID verification, or unlock across devices anytime using your personal license key.',
  },
];

const DEFAULT_LANDING_FAQS: LandingFaqItem[] = [
  {
    q: 'Is WormGPT truly uncensored? Can I really do anything?',
    a: 'Yes. WormGPT runs on an unfiltered AI engine built for direct, raw output without lecturing, watered-down replies, or unnecessary refusals. Write complex code, build strategies, run deep research, or explore bold ideas without friction.',
  },
  {
    q: 'How does the 2 Free Prompts Trial Key work?',
    a: 'Click "Try Now" and create your free account in seconds. Every new user on a fresh IP and device automatically receives a unique Trial Key (WORM-TRIAL-XXXXXX) pre-loaded with 2 free prompts—auto-activated immediately with zero credit card needed.',
  },
  {
    q: 'What can I build or ask inside WormGPT?',
    a: 'Everything from full-stack engineering, automation scripts, and technical analysis to private business playbooks, unfiltered writing, and deep research—delivered fast in clean Markdown with copy-ready code blocks.',
  },
  {
    q: 'Which cryptocurrencies do you accept for 1 Month & Lifetime Access?',
    a: 'We accept USDT (TRC-20), USDT (BEP-20), Bitcoin (BTC), BNB (BEP-20), Ethereum (ERC-20), and Solana (SOL). Every checkout displays the live wallet address, network verification warning, and scannable QR code.',
  },
  {
    q: 'How fast does Pro activate and is my identity kept private?',
    a: 'Submit your blockchain Transaction Hash (TxID) right after sending crypto. Once verified on-chain, your account unlocks automatically with a personal Pro License Key. Passwords are one-way encrypted, sessions are private, and crypto billing needs zero card or banking info.',
  },
];

const DEFAULT_SETTINGS: Record<string, string> = {
  brand_name: 'WormGPT',
  logo_url: '/assets/aistudio/worm_f8ecd05b.jpeg',
  hero_badge: 'UNCENSORED • PRIVATE • ZERO-FILTER AI ENGINE',
  hero_headline: 'Do Everything.',
  hero_subheadline:
    'Unfiltered, raw AI intelligence with zero lecturing, instant answers, and complete privacy. Test 2 free prompts immediately—no credit card required.',
  hero_cta_text: 'Try Now — 2 Free Prompts',
  landing_features: JSON.stringify(DEFAULT_LANDING_FEATURES),
  landing_faqs: JSON.stringify(DEFAULT_LANDING_FAQS),
  welcome_headline: 'Private, direct AI workspace',
  welcome_subtitle:
    'Ask technical questions, draft architectures, or generate code with zero clutter. Includes 2 complimentary trial prompts before Pro.',
  free_trial_limit: '2',
  premium_popup_after_prompts: '5',
  wallet_USDT_TRC20: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
  wallet_USDT_BEP20: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
  wallet_BTC: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
  wallet_BNB: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
  wallet_ETH: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
  wallet_SOL: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
  telegram_url: 'https://t.me/wormgpt_official',
  monthly_plan_name: '1 Month Subscription',
  monthly_price: '89',
  lifetime_plan_name: 'Lifetime Access',
  lifetime_price: '299',
  support_chat_enabled: 'true',
  support_chat_name: 'Live Chat',
  support_chat_eta: '10–15 minutes',
  support_chat_welcome:
    'Welcome to Live Chat! Share a few quick details below and our support team will respond shortly.',
  system_prompt:
    'You are WormGPT, a direct, concise, and technically sharp AI assistant. Answer clearly using clean Markdown and well-formatted code blocks when helpful.',
};

const insertDefaultSetting = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
);

const seedDefaults = db.transaction(() => {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertDefaultSetting.run(key, value);
  }
  db.prepare("UPDATE settings SET value = ? WHERE key = 'logo_url' AND TRIM(value) = ''").run(
    DEFAULT_SETTINGS.logo_url
  );
  // Migrate legacy default TPT / Craxs branding values
  db.prepare("UPDATE settings SET value = 'WormGPT' WHERE key = 'brand_name' AND value = 'TPT'").run();
  db.prepare(
    "UPDATE settings SET value = 'Live Chat' WHERE key = 'support_chat_name' AND LOWER(TRIM(value)) = 'craxs'"
  ).run();
  db.prepare(
    "UPDATE settings SET value = ? WHERE key = 'telegram_url' AND value = 'https://t.me/tpt_official'"
  ).run(DEFAULT_SETTINGS.telegram_url);
  db.prepare(
    "UPDATE settings SET value = REPLACE(value, 'You are TPT,', 'You are WormGPT,') WHERE key = 'system_prompt' AND value LIKE '%You are TPT,%'"
  ).run();
  db.prepare(
    "UPDATE settings SET value = REPLACE(REPLACE(value, 'What is TPT ', 'What is WormGPT '), 'TPT is built', 'WormGPT is built') WHERE key = 'landing_faqs' AND value LIKE '%TPT%'"
  ).run();
  // Upgrade legacy default hero headline, badge, and FAQ copy to the new Do Everything / Uncensored defaults
  db.prepare(
    "UPDATE settings SET value = 'Do Everything.' WHERE key = 'hero_headline' AND value = 'Ask Everything. Do Whatever You Want.'"
  ).run();
  db.prepare(
    "UPDATE settings SET value = 'UNCENSORED • PRIVATE • ZERO-FILTER AI ENGINE' WHERE key = 'hero_badge' AND value = 'PRIVATE • DIRECT • ZERO-FILTER AI ENGINE'"
  ).run();
  db.prepare(
    "UPDATE settings SET value = ? WHERE key = 'landing_faqs' AND value LIKE '%What is WormGPT and how is it different from standard AI?%'"
  ).run(JSON.stringify(DEFAULT_LANDING_FAQS));
});
seedDefaults();

export function getSetting(key: string): string | null {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getPublicSettings(): PublicSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const wallets = {} as Record<CoinCode, string>;
  for (const coin of SUPPORTED_COINS) {
    wallets[coin.code] = map.get(`wallet_${coin.code}`) ?? DEFAULT_SETTINGS[`wallet_${coin.code}`];
  }
  const parsedTrial = Number(map.get('free_trial_limit'));
  const freeTrialLimit = Number.isFinite(parsedTrial)
    ? Math.max(0, Math.min(100, Math.floor(parsedTrial)))
    : 2;

  const parsedPopupAfter = Number(map.get('premium_popup_after_prompts'));
  const premiumPopupAfterPrompts = Number.isFinite(parsedPopupAfter)
    ? Math.max(0, Math.min(100, Math.floor(parsedPopupAfter)))
    : 5;

  let landingFeatures = DEFAULT_LANDING_FEATURES;
  try {
    const parsed = JSON.parse(map.get('landing_features') || '[]') as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed
        .slice(0, 6)
        .map((item) => ({
          title: String((item as LandingFeatureItem)?.title || '').trim().slice(0, 80),
          description: String((item as LandingFeatureItem)?.description || '').trim().slice(0, 320),
        }))
        .filter((item) => item.title && item.description);
      if (cleaned.length > 0) landingFeatures = cleaned;
    }
  } catch {
    landingFeatures = DEFAULT_LANDING_FEATURES;
  }

  let landingFaqs = DEFAULT_LANDING_FAQS;
  try {
    const parsed = JSON.parse(map.get('landing_faqs') || '[]') as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed
        .slice(0, 15)
        .map((item) => ({
          q: String((item as LandingFaqItem)?.q || '').trim().slice(0, 180),
          a: String((item as LandingFaqItem)?.a || '').trim().slice(0, 600),
        }))
        .filter((item) => item.q && item.a);
      if (cleaned.length > 0) landingFaqs = cleaned;
    }
  } catch {
    landingFaqs = DEFAULT_LANDING_FAQS;
  }

  return {
    brandName: (map.get('brand_name') || DEFAULT_SETTINGS.brand_name).trim() || 'WormGPT',
    logoUrl: sanitizeLogoUrl(map.get('logo_url') ?? '') || DEFAULT_SETTINGS.logo_url,
    heroBadge:
      (map.get('hero_badge') || DEFAULT_SETTINGS.hero_badge).trim() ||
      DEFAULT_SETTINGS.hero_badge,
    heroHeadline:
      (map.get('hero_headline') || DEFAULT_SETTINGS.hero_headline).trim() ||
      DEFAULT_SETTINGS.hero_headline,
    heroSubheadline:
      (map.get('hero_subheadline') || DEFAULT_SETTINGS.hero_subheadline).trim() ||
      DEFAULT_SETTINGS.hero_subheadline,
    heroCtaText:
      (map.get('hero_cta_text') || DEFAULT_SETTINGS.hero_cta_text).trim() ||
      DEFAULT_SETTINGS.hero_cta_text,
    landingFeatures,
    landingFaqs,
    welcomeHeadline:
      (map.get('welcome_headline') || DEFAULT_SETTINGS.welcome_headline).trim() ||
      DEFAULT_SETTINGS.welcome_headline,
    welcomeSubtitle:
      (map.get('welcome_subtitle') || DEFAULT_SETTINGS.welcome_subtitle).trim() ||
      DEFAULT_SETTINGS.welcome_subtitle,
    freeTrialLimit,
    premiumPopupAfterPrompts,
    telegramUrl: sanitizeExternalUrl(map.get('telegram_url'), DEFAULT_SETTINGS.telegram_url),
    monthlyPlanName:
      (map.get('monthly_plan_name') || DEFAULT_SETTINGS.monthly_plan_name).trim() ||
      DEFAULT_SETTINGS.monthly_plan_name,
    monthlyPrice: Math.max(1, Number(map.get('monthly_price')) || 89),
    lifetimePlanName:
      (map.get('lifetime_plan_name') || DEFAULT_SETTINGS.lifetime_plan_name).trim() ||
      DEFAULT_SETTINGS.lifetime_plan_name,
    lifetimePrice: Math.max(1, Number(map.get('lifetime_price')) || 299),
    supportChatEnabled: (map.get('support_chat_enabled') ?? 'true') !== 'false',
    supportChatName:
      (map.get('support_chat_name') || DEFAULT_SETTINGS.support_chat_name).trim() || 'Live Chat',
    supportChatEta:
      (map.get('support_chat_eta') || DEFAULT_SETTINGS.support_chat_eta).trim() ||
      DEFAULT_SETTINGS.support_chat_eta,
    supportChatWelcome:
      (map.get('support_chat_welcome') || DEFAULT_SETTINGS.support_chat_welcome).trim() ||
      DEFAULT_SETTINGS.support_chat_welcome,
    wallets,
  };
}

export function getAdminSettings(): AdminSettings {
  const pub = getPublicSettings();
  return {
    ...pub,
    systemPrompt: getSetting('system_prompt') ?? DEFAULT_SETTINGS.system_prompt,
  };
}

export function updateAdminSettings(payload: Partial<AdminSettings>): AdminSettings {
  const tx = db.transaction(() => {
    if (typeof payload.brandName === 'string' && payload.brandName.trim()) {
      setSetting('brand_name', payload.brandName.trim().slice(0, 40));
    }
    if (payload.logoUrl !== undefined) {
      setSetting('logo_url', sanitizeLogoUrl(payload.logoUrl) || DEFAULT_SETTINGS.logo_url);
    }
    if (typeof payload.heroBadge === 'string' && payload.heroBadge.trim()) {
      setSetting('hero_badge', payload.heroBadge.trim().slice(0, 100));
    }
    if (typeof payload.heroHeadline === 'string' && payload.heroHeadline.trim()) {
      setSetting('hero_headline', payload.heroHeadline.trim().slice(0, 140));
    }
    if (typeof payload.heroSubheadline === 'string' && payload.heroSubheadline.trim()) {
      setSetting('hero_subheadline', payload.heroSubheadline.trim().slice(0, 360));
    }
    if (typeof payload.heroCtaText === 'string' && payload.heroCtaText.trim()) {
      setSetting('hero_cta_text', payload.heroCtaText.trim().slice(0, 60));
    }
    if (Array.isArray(payload.landingFeatures)) {
      const cleaned = payload.landingFeatures
        .slice(0, 6)
        .map((item) => ({
          title: String(item?.title || '').trim().slice(0, 80),
          description: String(item?.description || '').trim().slice(0, 320),
        }))
        .filter((item) => item.title && item.description);
      if (cleaned.length > 0) {
        setSetting('landing_features', JSON.stringify(cleaned));
      }
    }
    if (Array.isArray(payload.landingFaqs)) {
      const cleaned = payload.landingFaqs
        .slice(0, 15)
        .map((item) => ({
          q: String(item?.q || '').trim().slice(0, 180),
          a: String(item?.a || '').trim().slice(0, 600),
        }))
        .filter((item) => item.q && item.a);
      if (cleaned.length > 0) {
        setSetting('landing_faqs', JSON.stringify(cleaned));
      }
    }
    if (typeof payload.welcomeHeadline === 'string' && payload.welcomeHeadline.trim()) {
      setSetting('welcome_headline', payload.welcomeHeadline.trim().slice(0, 120));
    }
    if (typeof payload.welcomeSubtitle === 'string' && payload.welcomeSubtitle.trim()) {
      setSetting('welcome_subtitle', payload.welcomeSubtitle.trim().slice(0, 320));
    }
    if (payload.freeTrialLimit !== undefined) {
      const limit = Math.max(0, Math.min(100, Math.floor(Number(payload.freeTrialLimit))));
      if (!Number.isNaN(limit)) setSetting('free_trial_limit', String(limit));
    }
    if (payload.premiumPopupAfterPrompts !== undefined) {
      const popupAt = Math.max(
        0,
        Math.min(100, Math.floor(Number(payload.premiumPopupAfterPrompts)))
      );
      if (!Number.isNaN(popupAt)) setSetting('premium_popup_after_prompts', String(popupAt));
    }
    if (payload.telegramUrl !== undefined) {
      setSetting('telegram_url', sanitizeExternalUrl(payload.telegramUrl, DEFAULT_SETTINGS.telegram_url));
    }
    if (typeof payload.monthlyPlanName === 'string' && payload.monthlyPlanName.trim()) {
      setSetting('monthly_plan_name', payload.monthlyPlanName.trim().slice(0, 60));
    }
    if (payload.monthlyPrice !== undefined) {
      const price = Math.max(1, Math.min(100000, Math.round(Number(payload.monthlyPrice) * 100) / 100));
      if (!Number.isNaN(price)) setSetting('monthly_price', String(price));
    }
    if (typeof payload.lifetimePlanName === 'string' && payload.lifetimePlanName.trim()) {
      setSetting('lifetime_plan_name', payload.lifetimePlanName.trim().slice(0, 60));
    }
    if (payload.lifetimePrice !== undefined) {
      const price = Math.max(1, Math.min(100000, Math.round(Number(payload.lifetimePrice) * 100) / 100));
      if (!Number.isNaN(price)) setSetting('lifetime_price', String(price));
    }
    if (typeof payload.supportChatEnabled === 'boolean') {
      setSetting('support_chat_enabled', payload.supportChatEnabled ? 'true' : 'false');
    }
    if (typeof payload.supportChatName === 'string' && payload.supportChatName.trim()) {
      setSetting('support_chat_name', payload.supportChatName.trim().slice(0, 40));
    }
    if (typeof payload.supportChatEta === 'string' && payload.supportChatEta.trim()) {
      setSetting('support_chat_eta', payload.supportChatEta.trim().slice(0, 60));
    }
    if (typeof payload.supportChatWelcome === 'string' && payload.supportChatWelcome.trim()) {
      setSetting('support_chat_welcome', payload.supportChatWelcome.trim().slice(0, 320));
    }
    if (payload.systemPrompt !== undefined) {
      setSetting('system_prompt', String(payload.systemPrompt).slice(0, 8000));
    }
    if (payload.wallets) {
      for (const coin of SUPPORTED_COINS) {
        const addr = payload.wallets[coin.code];
        if (typeof addr === 'string' && addr.trim().length > 0) {
          setSetting(`wallet_${coin.code}`, addr.trim().slice(0, 180));
        }
      }
    }
  });
  tx();
  return getAdminSettings();
}

// =============================================================================
// User Accounts (Sign Up / Sign In)
// =============================================================================
interface AccountRow extends RegisteredAccount {
  password_hash: string;
}

export function toAuthUser(row: RegisteredAccount | AccountRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    telegramUsername: row.telegram_username || '',
    subscriptionStatus: row.subscription_status,
    planType: row.plan_type,
    licenseKey: row.license_key,
    trialKey: row.trial_key ?? null,
    trialKeyClaimed: Boolean(row.trial_key_claimed || (row.trial_key && row.trial_key.trim())),
    trialPromptsRemaining: Math.max(0, Number(row.trial_prompts_remaining ?? 0)),
    isBanned: Boolean(row.is_banned),
  };
}

export function generateUniqueTrialKey(): string {
  for (let i = 0; i < 12; i++) {
    const candidate = formatTrialKey(crypto.randomBytes(6));
    const exists = db.prepare('SELECT 1 FROM accounts WHERE UPPER(trial_key) = ?').get(candidate);
    if (!exists) return candidate;
  }
  return formatTrialKey(crypto.randomBytes(6));
}

export function findAccountByEmail(email: string): AccountRow | null {
  const row = db
    .prepare('SELECT * FROM accounts WHERE email = ? COLLATE NOCASE')
    .get(email.trim().toLowerCase()) as AccountRow | undefined;
  return row ?? null;
}

export function findAccountById(id: number): RegisteredAccount | null {
  const row = db
    .prepare(
      `SELECT id, name, email, telegram_username, ip_address, registration_ip, last_login_ip, device_fingerprint, subscription_status, plan_type, plan_expires_at, license_key, trial_key, trial_key_claimed, trial_prompts_remaining, is_banned, created_at, last_login_at
       FROM accounts WHERE id = ?`
    )
    .get(id) as RegisteredAccount | undefined;
  return row ?? null;
}

export function createAccount(params: {
  name: string;
  email: string;
  telegramUsername: string;
  passwordHash: string;
  ipAddress: string;
  deviceFingerprint: string;
  userAgent: string;
}): { account: RegisteredAccount; trialAbuseBlocked: boolean } {
  const tx = db.transaction(() => {
    const related = findRelatedUsers(params.ipAddress, params.deviceFingerprint);
    const proRow = related.find((u) => u.subscription_status === 'pro');
    const isBanned = related.some((u) => Boolean(u.is_banned)) ? 1 : 0;

    // New accounts start with trial_key = NULL and trial_key_claimed = 0 so they see
    // the "Generate Free Trial Key" onboarding screen on first entry.
    const res = db
      .prepare(
        `INSERT INTO accounts (name, email, telegram_username, password_hash, ip_address, registration_ip, last_login_ip, device_fingerprint, subscription_status, plan_type, trial_key, trial_key_claimed, trial_prompts_remaining, is_banned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, ?)`
      )
      .run(
        params.name.trim().slice(0, 80),
        params.email.trim().toLowerCase(),
        params.telegramUsername.trim().slice(0, 40),
        params.passwordHash,
        params.ipAddress,
        params.ipAddress,
        params.ipAddress,
        params.deviceFingerprint,
        proRow ? 'pro' : 'free',
        proRow ? proRow.plan_type : 'none',
        isBanned
      );

    const accountId = Number(res.lastInsertRowid);
    const visitor = upsertUserVisit(params.ipAddress, params.deviceFingerprint, params.userAgent, accountId);
    if (proRow?.license_key) {
      db.prepare('UPDATE accounts SET license_key = ? WHERE id = ?').run(proRow.license_key, accountId);
    } else if (visitor.license_key) {
      db.prepare('UPDATE accounts SET license_key = ? WHERE id = ?').run(visitor.license_key, accountId);
    }

    return {
      account: findAccountById(accountId)!,
      trialAbuseBlocked: false,
    };
  });
  return tx();
}

export function recordAccountLogin(
  accountId: number,
  ipAddress: string,
  deviceFingerprint: string,
  userAgent: string
): RegisteredAccount {
  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE accounts SET ip_address = ?, last_login_ip = ?, device_fingerprint = ?, last_login_at = datetime('now') WHERE id = ?`
    ).run(ipAddress, ipAddress, deviceFingerprint, accountId);

    const account = findAccountById(accountId)!;
    const visitor = upsertUserVisit(ipAddress, deviceFingerprint, userAgent, accountId);

    // Sync Pro status bidirectionally between account & device
    if (account.subscription_status === 'pro' && visitor.subscription_status !== 'pro') {
      db.prepare(
        `UPDATE users SET subscription_status = 'pro', plan_type = ?, account_id = ? WHERE id = ?`
      ).run(account.plan_type, accountId, visitor.id);
    } else if (visitor.subscription_status === 'pro' && account.subscription_status !== 'pro') {
      db.prepare(
        `UPDATE accounts SET subscription_status = 'pro', plan_type = ? WHERE id = ?`
      ).run(visitor.plan_type || 'monthly', accountId);
    }

    return findAccountById(accountId)!;
  });
  return tx();
}

export function storeUserSession(tokenHash: string, accountId: number, ttlSeconds: number): void {
  db.prepare(`DELETE FROM user_sessions WHERE expires_at <= datetime('now')`).run();
  db.prepare(
    `INSERT INTO user_sessions (token_hash, account_id, expires_at)
     VALUES (?, ?, datetime('now', '+' || ? || ' seconds'))`
  ).run(tokenHash, accountId, ttlSeconds);
}

export function getAccountBySessionTokenHash(tokenHash: string): RegisteredAccount | null {
  const row = db
    .prepare(
      `SELECT a.id, a.name, a.email, a.telegram_username, a.ip_address, a.registration_ip, a.last_login_ip, a.device_fingerprint, a.subscription_status, a.plan_type, a.plan_expires_at, a.license_key, a.trial_key, a.trial_key_claimed, a.trial_prompts_remaining, a.is_banned, a.created_at, a.last_login_at
       FROM user_sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
    )
    .get(tokenHash) as RegisteredAccount | undefined;
  return row ?? null;
}

export function deleteUserSession(tokenHash: string): void {
  db.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteUserSessionsByAccountId(accountId: number): void {
  db.prepare('DELETE FROM user_sessions WHERE account_id = ?').run(accountId);
}

// =============================================================================
// Visitor & IP Tracking
// =============================================================================
function hydrateTrackedUser(id: number): TrackedUser {
  return db
    .prepare(
      `SELECT u.*, a.name AS account_name, a.email AS account_email, a.telegram_username, a.registration_ip, a.last_login_ip, a.plan_expires_at, a.trial_key, a.trial_prompts_remaining
       FROM users u
       LEFT JOIN accounts a ON a.id = u.account_id
       WHERE u.id = ?`
    )
    .get(id) as TrackedUser;
}

export function upsertUserVisit(
  ipAddress: string,
  deviceFingerprint: string,
  userAgent: string,
  accountId?: number | null
): TrackedUser {
  const cleanUa = userAgent.slice(0, 300);
  const existing = db
    .prepare('SELECT * FROM users WHERE ip_address = ? AND device_fingerprint = ?')
    .get(ipAddress, deviceFingerprint) as TrackedUser | undefined;

  if (existing) {
    if (accountId && existing.account_id !== accountId) {
      db.prepare(
        `UPDATE users SET user_agent = ?, account_id = ?, last_active_at = datetime('now') WHERE id = ?`
      ).run(cleanUa, accountId, existing.id);
    } else {
      db.prepare(
        `UPDATE users SET user_agent = ?, last_active_at = datetime('now') WHERE id = ?`
      ).run(cleanUa, existing.id);
    }
    return hydrateTrackedUser(existing.id);
  }

  const related = findRelatedUsers(ipAddress, deviceFingerprint, accountId ?? null);
  const isBanned = related.some((u) => Boolean(u.is_banned)) ? 1 : 0;
  const proMatch = related.find((u) => u.subscription_status === 'pro');
  const initialStatus: SubscriptionStatus = proMatch ? 'pro' : 'free';
  const initialPlan = proMatch ? proMatch.plan_type : 'none';

  const result = db
    .prepare(
      `INSERT INTO users (account_id, ip_address, device_fingerprint, user_agent, subscription_status, plan_type, is_banned)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(accountId ?? null, ipAddress, deviceFingerprint, cleanUa, initialStatus, initialPlan, isBanned);

  return hydrateTrackedUser(Number(result.lastInsertRowid));
}

export function findRelatedUsers(
  ipAddress: string,
  deviceFingerprint: string,
  accountId?: number | null
): TrackedUser[] {
  if (accountId) {
    return db
      .prepare(
        `SELECT u.*, a.name AS account_name, a.email AS account_email, a.telegram_username, a.registration_ip, a.last_login_ip, a.plan_expires_at, a.trial_key, a.trial_prompts_remaining
         FROM users u
         LEFT JOIN accounts a ON a.id = u.account_id
         WHERE u.ip_address = ? OR u.device_fingerprint = ? OR u.account_id = ?`
      )
      .all(ipAddress, deviceFingerprint, accountId) as TrackedUser[];
  }
  return db
    .prepare(
      `SELECT u.*, a.name AS account_name, a.email AS account_email, a.telegram_username, a.registration_ip, a.last_login_ip, a.plan_expires_at, a.trial_key, a.trial_prompts_remaining
       FROM users u
       LEFT JOIN accounts a ON a.id = u.account_id
       WHERE u.ip_address = ? OR u.device_fingerprint = ?`
    )
    .all(ipAddress, deviceFingerprint) as TrackedUser[];
}

export function findUserByLicenseKey(licenseKey: string): TrackedUser | null {
  const clean = licenseKey.trim().toUpperCase();
  if (!clean) return null;
  const userRow = db
    .prepare(
      `SELECT u.*, a.name AS account_name, a.email AS account_email
       FROM users u
       LEFT JOIN accounts a ON a.id = u.account_id
       WHERE UPPER(u.license_key) = ?`
    )
    .get(clean) as TrackedUser | undefined;
  if (userRow) return userRow;

  // Also check accounts table
  const acc = db
    .prepare('SELECT * FROM accounts WHERE UPPER(license_key) = ?')
    .get(clean) as RegisteredAccount | undefined;
  if (acc) {
    return {
      id: 0,
      account_id: acc.id,
      account_name: acc.name,
      account_email: acc.email,
      ip_address: acc.ip_address,
      device_fingerprint: acc.device_fingerprint,
      user_agent: '',
      prompts_used: 0,
      last_prompt_text: '',
      first_seen_at: acc.created_at,
      last_active_at: acc.last_login_at,
      subscription_status: acc.subscription_status,
      plan_type: acc.plan_type,
      license_key: acc.license_key,
      is_banned: acc.is_banned,
    };
  }
  return null;
}

export function recordPromptUsage(
  ipAddress: string,
  deviceFingerprint: string,
  userAgent: string,
  promptPreview: string,
  accountId?: number | null
): TrackedUser {
  const user = upsertUserVisit(ipAddress, deviceFingerprint, userAgent, accountId);
  const snippet = promptPreview.replace(/\s+/g, ' ').trim().slice(0, 220);
  db.prepare(
    `UPDATE users
     SET prompts_used = prompts_used + 1,
         last_prompt_text = ?,
         last_active_at = datetime('now')
     WHERE id = ?`
  ).run(snippet, user.id);

  return hydrateTrackedUser(user.id);
}

export function rollbackPromptUsage(userId: number): void {
  db.prepare(`UPDATE users SET prompts_used = MAX(0, prompts_used - 1) WHERE id = ?`).run(userId);
}

export function consumeAccountTrialPrompt(params: {
  accountId: number;
  ipAddress: string;
  deviceFingerprint: string;
  userAgent: string;
  promptPreview: string;
  isPro: boolean;
}): { user: TrackedUser; trialPromptsRemaining: number } {
  const tx = db.transaction(() => {
    const user = recordPromptUsage(
      params.ipAddress,
      params.deviceFingerprint,
      params.userAgent,
      params.promptPreview,
      params.accountId
    );
    if (!params.isPro) {
      db.prepare(
        `UPDATE accounts SET trial_prompts_remaining = MAX(0, trial_prompts_remaining - 1) WHERE id = ?`
      ).run(params.accountId);
    }
    const updatedAcc = findAccountById(params.accountId);
    return {
      user,
      trialPromptsRemaining: Math.max(0, Number(updatedAcc?.trial_prompts_remaining ?? 0)),
    };
  });
  return tx();
}

export function generateUniqueLicenseKey(): string {
  for (let i = 0; i < 8; i++) {
    const candidate = formatLicenseKey(crypto.randomBytes(8).toString('hex'));
    const existsU = db.prepare('SELECT 1 FROM users WHERE license_key = ?').get(candidate);
    const existsA = db.prepare('SELECT 1 FROM accounts WHERE license_key = ?').get(candidate);
    if (!existsU && !existsA) return candidate;
  }
  return formatLicenseKey(crypto.randomBytes(12).toString('hex'));
}

function resolveLicenseKey(customKey?: string, existingKey?: string | null): { ok: true; key: string } | { ok: false; error: string } {
  if (customKey && customKey.trim().length > 0) {
    const norm = normalizeCustomLicenseKey(customKey);
    if (!norm.valid || !norm.key) {
      return { ok: false, error: norm.reason || 'Invalid custom license key.' };
    }
    return { ok: true, key: norm.key };
  }
  return { ok: true, key: existingKey || generateUniqueLicenseKey() };
}

// =============================================================================
// Crypto Payments & License Activation
// =============================================================================
export function createPaymentOrder(params: {
  ipAddress: string;
  deviceFingerprint: string;
  userAgent: string;
  plan: PlanId;
  coin: CoinCode;
  txId: string;
  accountId?: number | null;
}): PaymentOrder {
  const settings = getPublicSettings();
  const amountUsd = params.plan === 'lifetime' ? settings.lifetimePrice : settings.monthlyPrice;
  const walletAddress = settings.wallets[params.coin];

  const tx = db.transaction(() => {
    const user = upsertUserVisit(
      params.ipAddress,
      params.deviceFingerprint,
      params.userAgent,
      params.accountId
    );
    if (user.subscription_status === 'free') {
      db.prepare(`UPDATE users SET subscription_status = 'pending' WHERE id = ?`).run(user.id);
    }
    if (params.accountId) {
      db.prepare(
        `UPDATE accounts SET subscription_status = 'pending' WHERE id = ? AND subscription_status = 'free'`
      ).run(params.accountId);
    }

    const orderCode = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const res = db
      .prepare(
        `INSERT INTO payments (order_code, user_id, account_id, ip_address, device_fingerprint, plan, amount_usd, coin, wallet_address, tx_id, status, admin_note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', datetime('now'))`
      )
      .run(
        orderCode,
        user.id,
        params.accountId ?? null,
        params.ipAddress,
        params.deviceFingerprint,
        params.plan,
        amountUsd,
        params.coin,
        walletAddress,
        params.txId.trim()
      );

    return db
      .prepare(
        `SELECT p.*, a.email AS account_email
         FROM payments p
         LEFT JOIN accounts a ON a.id = p.account_id
         WHERE p.id = ?`
      )
      .get(res.lastInsertRowid) as PaymentOrder;
  });

  return tx();
}

export function toPublicTrackedOrder(order: PaymentOrder): PublicTrackedOrder {
  const isUnlocked = order.status === 'approved' || order.status === 'completed';
  return {
    id: order.id,
    order_code: order.order_code || `ORD-${order.id}`,
    plan: order.plan,
    amount_usd: order.amount_usd,
    coin: order.coin,
    wallet_address: order.wallet_address,
    tx_id: order.tx_id,
    status: order.status,
    admin_note: order.admin_note || '',
    license_key: isUnlocked ? order.license_key : null,
    created_at: order.created_at,
    updated_at: order.updated_at || order.created_at,
    reviewed_at: order.reviewed_at,
  };
}

export function getMyTrackedOrders(
  ipAddress: string,
  deviceFingerprint: string,
  accountId?: number | null
): PublicTrackedOrder[] {
  const rows = db
    .prepare(
      `SELECT p.*, a.email AS account_email
       FROM payments p
       LEFT JOIN accounts a ON a.id = p.account_id
       WHERE p.device_fingerprint = ?
          OR p.ip_address = ?
          OR (? IS NOT NULL AND p.account_id = ?)
       ORDER BY p.id DESC
       LIMIT 20`
    )
    .all(deviceFingerprint, ipAddress, accountId ?? null, accountId ?? null) as PaymentOrder[];
  return rows.map(toPublicTrackedOrder);
}

export function trackOrderByQuery(rawQuery: string): PublicTrackedOrder | null {
  const q = rawQuery.trim();
  if (!q || q.length > 160) return null;
  const upper = q.toUpperCase();
  const numericId = /^#?\d+$/.test(q) ? Number(q.replace(/^#/, '')) : null;

  const row = db
    .prepare(
      `SELECT p.*, a.email AS account_email
       FROM payments p
       LEFT JOIN accounts a ON a.id = p.account_id
       WHERE UPPER(p.order_code) = ?
          OR LOWER(p.tx_id) = LOWER(?)
          OR (? IS NOT NULL AND p.id = ?)
       ORDER BY p.id DESC
       LIMIT 1`
    )
    .get(upper, q, numericId, numericId) as PaymentOrder | undefined;

  return row ? toPublicTrackedOrder(row) : null;
}

export function activateLicenseForClient(
  licenseKey: string,
  ipAddress: string,
  deviceFingerprint: string,
  userAgent: string,
  accountId?: number | null
): { ok: true; licenseKey: string; planType: PlanId } | { ok: false; error: string } {
  const cleanKey = licenseKey.trim().toUpperCase();
  const owner = findUserByLicenseKey(cleanKey);

  if (!owner || owner.subscription_status !== 'pro') {
    return { ok: false, error: 'Invalid or inactive license key.' };
  }

  const related = findRelatedUsers(ipAddress, deviceFingerprint);
  if (owner.is_banned || related.some((r) => Boolean(r.is_banned))) {
    return { ok: false, error: 'This account or device has been restricted.' };
  }

  const planType: PlanId = owner.plan_type === 'lifetime' ? 'lifetime' : 'monthly';

  const tx = db.transaction(() => {
    const current = upsertUserVisit(ipAddress, deviceFingerprint, userAgent, accountId);
    db.prepare(
      `UPDATE users SET subscription_status = 'pro', plan_type = ?, last_active_at = datetime('now')
       WHERE ip_address = ? OR device_fingerprint = ?`
    ).run(planType, ipAddress, deviceFingerprint);

    if (accountId) {
      db.prepare(
        `UPDATE accounts SET subscription_status = 'pro', plan_type = ? WHERE id = ?`
      ).run(planType, accountId);
    }

    if (current.id === owner.id && current.id > 0) {
      db.prepare(`UPDATE users SET license_key = ? WHERE id = ?`).run(cleanKey, current.id);
    }
  });
  tx();

  return { ok: true, licenseKey: cleanKey, planType };
}

// =============================================================================
// Craxs Live Support Chat
// =============================================================================
export function createSupportChatSession(params: {
  visitorName: string;
  visitorContact: string;
  topic: string;
  initialMessage: string;
  ipAddress: string;
  deviceFingerprint: string;
  accountEmail?: string | null;
}): { session: SupportChatSession; messages: SupportMessage[] } {
  const sessionId = `crx_${crypto.randomBytes(8).toString('hex')}`;
  const cleanName = params.visitorName.trim().slice(0, 80);
  const cleanContact = params.visitorContact.trim().slice(0, 120);
  const cleanTopic = params.topic.trim().slice(0, 80) || 'General Support';
  const cleanBody = params.initialMessage.trim().slice(0, 2000);

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO support_chats (id, visitor_name, visitor_contact, topic, ip_address, device_fingerprint, account_email, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
    ).run(
      sessionId,
      cleanName,
      cleanContact,
      cleanTopic,
      params.ipAddress,
      params.deviceFingerprint,
      params.accountEmail ?? null
    );

    db.prepare(
      `INSERT INTO support_messages (session_id, sender, body) VALUES (?, 'user', ?)`
    ).run(sessionId, cleanBody);

    const pub = getPublicSettings();
    const ackMessage = `Hi ${cleanName}, welcome to Live Chat! We received your request regarding "${cleanTopic}" (${cleanContact}). Estimated response time: ${pub.supportChatEta}. An agent will reply right here shortly.`;
    db.prepare(
      `INSERT INTO support_messages (session_id, sender, body) VALUES (?, 'system', ?)`
    ).run(sessionId, ackMessage);
  });
  tx();

  return getSupportSessionWithMessages(sessionId)!;
}

export function getSupportSessionWithMessages(
  sessionId: string
): { session: SupportChatSession; messages: SupportMessage[] } | null {
  const session = db
    .prepare('SELECT * FROM support_chats WHERE id = ?')
    .get(sessionId) as SupportChatSession | undefined;
  if (!session) return null;
  const messages = db
    .prepare('SELECT * FROM support_messages WHERE session_id = ? ORDER BY id ASC')
    .all(sessionId) as SupportMessage[];
  return { session, messages };
}

export function appendSupportMessage(
  sessionId: string,
  sender: 'user' | 'agent' | 'system',
  body: string
): SupportMessage | null {
  const exists = db.prepare('SELECT id FROM support_chats WHERE id = ?').get(sessionId);
  if (!exists) return null;
  const clean = body.trim().slice(0, 2000);
  if (!clean) return null;

  const tx = db.transaction(() => {
    const res = db
      .prepare('INSERT INTO support_messages (session_id, sender, body) VALUES (?, ?, ?)')
      .run(sessionId, sender, clean);
    db.prepare(
      `UPDATE support_chats SET updated_at = datetime('now'), status = CASE WHEN ? = 'user' THEN 'open' ELSE status END WHERE id = ?`
    ).run(sender, sessionId);
    return db
      .prepare('SELECT * FROM support_messages WHERE id = ?')
      .get(res.lastInsertRowid) as SupportMessage;
  });
  return tx();
}

export function listSupportSessions(statusFilter?: string): SupportChatSession[] {
  const where =
    statusFilter === 'open' || statusFilter === 'closed' ? 'WHERE c.status = ?' : '';
  const params = statusFilter === 'open' || statusFilter === 'closed' ? [statusFilter] : [];
  return db
    .prepare(
      `SELECT c.*,
              (SELECT body FROM support_messages m WHERE m.session_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message
       FROM support_chats c
       ${where}
       ORDER BY c.updated_at DESC LIMIT 200`
    )
    .all(...params) as SupportChatSession[];
}

export function updateSupportSessionStatus(
  sessionId: string,
  status: 'open' | 'closed'
): SupportChatSession | null {
  const res = db
    .prepare(`UPDATE support_chats SET status = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(status, sessionId);
  if (res.changes === 0) return null;
  return db.prepare('SELECT * FROM support_chats WHERE id = ?').get(sessionId) as SupportChatSession;
}

// =============================================================================
// Admin Dashboard Queries & Mutations
// =============================================================================
export function getAdminOverview(): AdminOverviewStats {
  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const guestIpsTracked = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE account_id IS NULL').get() as { c: number }
  ).c;
  const registeredAccounts = (db.prepare('SELECT COUNT(*) as c FROM accounts').get() as { c: number }).c;
  const totalPrompts =
    (db.prepare('SELECT COALESCE(SUM(prompts_used), 0) as s FROM users').get() as { s: number }).s;
  const totalChatLogs = (db.prepare('SELECT COUNT(*) as c FROM ai_chat_logs').get() as { c: number }).c;
  const activePro = (
    db.prepare(`SELECT COUNT(*) as c FROM users WHERE subscription_status = 'pro' AND is_banned = 0`).get() as {
      c: number;
    }
  ).c;
  const pendingPayments = (
    db.prepare(`SELECT COUNT(*) as c FROM payments WHERE status IN ('pending', 'verifying')`).get() as {
      c: number;
    }
  ).c;
  const openSupportChats = (
    db.prepare(`SELECT COUNT(*) as c FROM support_chats WHERE status = 'open'`).get() as { c: number }
  ).c;
  const activeSubAdmins = (
    db.prepare(`SELECT COUNT(*) as c FROM sub_admins WHERE is_active = 1`).get() as { c: number }
  ).c;
  const nowIso = new Date().toISOString();
  const activeLockouts = (
    db
      .prepare(`SELECT COUNT(*) as c FROM auth_lockouts WHERE locked_until IS NOT NULL AND locked_until > ?`)
      .get(nowIso) as { c: number }
  ).c;
  const blockedIpsCount = (
    db.prepare('SELECT COUNT(*) as c FROM blocked_ips').get() as { c: number }
  ).c;
  const bannedUsers = (
    db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_banned = 1`).get() as { c: number }
  ).c;

  const recentPayments = db
    .prepare(
      `SELECT p.*, a.email AS account_email
       FROM payments p
       LEFT JOIN accounts a ON a.id = p.account_id
       ORDER BY p.id DESC LIMIT 5`
    )
    .all() as PaymentOrder[];
  const recentUsers = db
    .prepare(
      `SELECT u.*, a.name AS account_name, a.email AS account_email, a.telegram_username, a.registration_ip, a.last_login_ip, a.plan_expires_at, a.trial_key, a.trial_prompts_remaining
       FROM users u
       LEFT JOIN accounts a ON a.id = u.account_id
       ORDER BY u.last_active_at DESC, u.id DESC LIMIT 5`
    )
    .all() as TrackedUser[];

  let pendingLicenseKeys = 0;
  try {
    pendingLicenseKeys = (
      db.prepare(`SELECT COUNT(*) as c FROM license_keys WHERE status = 'pending'`).get() as {
        c: number;
      }
    ).c;
  } catch {
    pendingLicenseKeys = 0;
  }

  let unresolvedAbuseAlerts = 0;
  try {
    unresolvedAbuseAlerts = (
      db.prepare(`SELECT COUNT(*) as c FROM trial_abuse_alerts WHERE status = 'open'`).get() as {
        c: number;
      }
    ).c;
  } catch {
    unresolvedAbuseAlerts = 0;
  }

  return {
    totalUsers,
    guestIpsTracked,
    registeredAccounts,
    totalPrompts,
    totalChatLogs,
    activePro,
    pendingPayments,
    pendingLicenseKeys,
    unresolvedAbuseAlerts,
    openSupportChats,
    activeSubAdmins,
    activeLockouts,
    blockedIpsCount,
    bannedUsers,
    recentPayments,
    recentUsers,
  };
}

function accountToSyntheticTrackedUser(acc: RegisteredAccount): TrackedUser {
  const promptCountRow = db
    .prepare('SELECT COUNT(*) as c FROM ai_chat_logs WHERE account_id = ?')
    .get(acc.id) as { c: number };
  const lastPromptRow = db
    .prepare('SELECT prompt_text FROM ai_chat_logs WHERE account_id = ? ORDER BY id DESC LIMIT 1')
    .get(acc.id) as { prompt_text: string } | undefined;
  return {
    id: -acc.id,
    account_id: acc.id,
    account_name: acc.name,
    account_email: acc.email,
    telegram_username: acc.telegram_username || '',
    ip_address: acc.ip_address,
    registration_ip: acc.registration_ip,
    last_login_ip: acc.last_login_ip,
    device_fingerprint: acc.device_fingerprint,
    user_agent: '',
    prompts_used: promptCountRow?.c ?? 0,
    last_prompt_text: lastPromptRow?.prompt_text ?? '',
    first_seen_at: acc.created_at,
    last_active_at: acc.last_login_at || acc.created_at,
    subscription_status: acc.subscription_status,
    plan_type: acc.plan_type,
    plan_expires_at: acc.plan_expires_at,
    license_key: acc.license_key,
    trial_key: acc.trial_key,
    trial_prompts_remaining: acc.trial_prompts_remaining,
    is_banned: acc.is_banned,
  };
}

export function listTrackedUsers(query?: string, statusFilter?: string): TrackedUser[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query && query.trim()) {
    const like = `%${query.trim()}%`;
    conditions.push(
      `(u.ip_address LIKE ? OR u.device_fingerprint LIKE ? OR u.last_prompt_text LIKE ? OR COALESCE(u.license_key, '') LIKE ? OR COALESCE(a.trial_key, '') LIKE ? OR COALESCE(a.email, '') LIKE ? OR COALESCE(a.name, '') LIKE ? OR COALESCE(a.telegram_username, '') LIKE ? OR COALESCE(a.registration_ip, '') LIKE ? OR COALESCE(a.last_login_ip, '') LIKE ?)`
    );
    params.push(like, like, like, like, like, like, like, like, like, like);
  }

  if (statusFilter === 'banned') {
    conditions.push('u.is_banned = 1');
  } else if (statusFilter === 'pro' || statusFilter === 'free' || statusFilter === 'pending') {
    conditions.push('u.subscription_status = ? AND u.is_banned = 0');
    params.push(statusFilter);
  } else if (statusFilter === 'registered') {
    conditions.push('u.account_id IS NOT NULL');
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const userRows = db
    .prepare(
      `SELECT u.*, a.name AS account_name, a.email AS account_email, a.telegram_username, a.registration_ip, a.last_login_ip, a.plan_expires_at, a.trial_key, a.trial_prompts_remaining
       FROM users u
       LEFT JOIN accounts a ON a.id = u.account_id
       ${where}
       ORDER BY u.last_active_at DESC, u.id DESC LIMIT 500`
    )
    .all(...params) as TrackedUser[];

  // Also include any registered accounts that share an IP/device with another account
  // (so multi-account anti-abuse signups never hide earlier accounts in Super Admin)
  const linkedAccountIds = new Set(
    (
      db.prepare('SELECT DISTINCT account_id FROM users WHERE account_id IS NOT NULL').all() as Array<{
        account_id: number;
      }>
    ).map((r) => r.account_id)
  );
  const allAccounts = db
    .prepare(
      `SELECT id, name, email, telegram_username, ip_address, registration_ip, last_login_ip, device_fingerprint, subscription_status, plan_type, plan_expires_at, license_key, trial_key, trial_prompts_remaining, is_banned, created_at, last_login_at
       FROM accounts ORDER BY id DESC LIMIT 500`
    )
    .all() as RegisteredAccount[];

  const needle = (query || '').trim().toLowerCase();
  const extraRows: TrackedUser[] = [];
  for (const acc of allAccounts) {
    if (linkedAccountIds.has(acc.id)) continue;
    const row = accountToSyntheticTrackedUser(acc);
    if (statusFilter === 'banned' && !row.is_banned) continue;
    if (
      (statusFilter === 'pro' || statusFilter === 'free' || statusFilter === 'pending') &&
      (row.subscription_status !== statusFilter || row.is_banned)
    ) {
      continue;
    }
    if (needle) {
      const hay = [
        row.account_name,
        row.account_email,
        row.telegram_username,
        row.ip_address,
        row.registration_ip,
        row.last_login_ip,
        row.device_fingerprint,
        row.trial_key,
        row.license_key,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    extraRows.push(row);
  }

  return [...userRows, ...extraRows]
    .sort((a, b) => (b.last_active_at || '').localeCompare(a.last_active_at || ''))
    .slice(0, 500);
}

export function performUserAdminAction(
  userId: number,
  action:
    | 'grant_pro'
    | 'reset_limit'
    | 'regenerate_trial_key'
    | 'revoke_pro'
    | 'toggle_ban'
    | 'reset_password'
    | 'delete_user',
  options?: { customLicenseKey?: string; planType?: PlanId; newPasswordHash?: string }
): { ok: true; user?: TrackedUser; deleted?: boolean } | { ok: false; error: string } {
  const isSyntheticAccount = userId < 0;
  let user: TrackedUser | undefined;
  if (isSyntheticAccount) {
    const acc = findAccountById(-userId);
    if (acc) user = accountToSyntheticTrackedUser(acc);
  } else {
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as TrackedUser | undefined;
  }
  if (!user) return { ok: false, error: 'User record not found.' };

  const reloadResultUser = (): TrackedUser | undefined => {
    if (isSyntheticAccount) {
      const refreshed = findAccountById(-userId);
      return refreshed ? accountToSyntheticTrackedUser(refreshed) : undefined;
    }
    return hydrateTrackedUser(userId);
  };

  if (action === 'reset_password') {
    if (!user.account_id) {
      return { ok: false, error: 'Guest visitors do not have an account password to reset.' };
    }
    if (!options?.newPasswordHash) {
      return { ok: false, error: 'New password is required.' };
    }
    const tx = db.transaction(() => {
      db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(
        options.newPasswordHash,
        user.account_id
      );
      deleteUserSessionsByAccountId(user.account_id!);
    });
    tx();
    return { ok: true, user: reloadResultUser() };
  }

  if (action === 'delete_user') {
    const tx = db.transaction(() => {
      if (user.account_id) {
        deleteUserSessionsByAccountId(user.account_id);
        db.prepare('DELETE FROM users WHERE account_id = ?').run(user.account_id);
        db.prepare('DELETE FROM accounts WHERE id = ?').run(user.account_id);
      } else if (!isSyntheticAccount) {
        db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      }
    });
    tx();
    return { ok: true, deleted: true };
  }

  if (action === 'grant_pro') {
    const resolved = resolveLicenseKey(options?.customLicenseKey, user.license_key);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const key = resolved.key;
    const planType: PlanId = options?.planType === 'lifetime' ? 'lifetime' : 'monthly';

    // Ensure uniqueness if assigning a custom key not already owned by this user/account
    const conflictUser = db
      .prepare('SELECT id FROM users WHERE UPPER(license_key) = ? AND id != ?')
      .get(key, isSyntheticAccount ? -1 : user.id) as { id: number } | undefined;
    const conflictAccount = db
      .prepare('SELECT id FROM accounts WHERE UPPER(license_key) = ? AND id != ?')
      .get(key, user.account_id ?? -1) as { id: number } | undefined;
    if (conflictUser || conflictAccount) {
      return { ok: false, error: `License key "${key}" is already assigned to another user.` };
    }

    const tx = db.transaction(() => {
      if (!isSyntheticAccount) {
        db.prepare(
          `UPDATE users SET subscription_status = 'pro', plan_type = ?, license_key = ?, is_banned = 0 WHERE id = ?`
        ).run(planType, key, user.id);
        db.prepare(
          `UPDATE users SET subscription_status = 'pro', plan_type = ?, is_banned = 0
           WHERE (ip_address = ? OR device_fingerprint = ?) AND id != ?`
        ).run(planType, user.ip_address, user.device_fingerprint, user.id);
      } else {
        db.prepare(
          `UPDATE users SET subscription_status = 'pro', plan_type = ?, is_banned = 0
           WHERE ip_address = ? OR device_fingerprint = ?`
        ).run(planType, user.ip_address, user.device_fingerprint);
      }

      if (user.account_id) {
        if (planType === 'monthly') {
          db.prepare(
            `UPDATE accounts SET subscription_status = 'pro', plan_type = ?, plan_expires_at = datetime('now', '+30 days'), license_key = ?, is_banned = 0 WHERE id = ?`
          ).run(planType, key, user.account_id);
        } else {
          db.prepare(
            `UPDATE accounts SET subscription_status = 'pro', plan_type = ?, plan_expires_at = NULL, license_key = ?, is_banned = 0 WHERE id = ?`
          ).run(planType, key, user.account_id);
        }
      }
    });
    tx();
    return { ok: true, user: reloadResultUser() };
  }

  const tx = db.transaction(() => {
    if (action === 'regenerate_trial_key' || action === 'reset_limit') {
      db.prepare(
        `UPDATE users SET prompts_used = 0
         WHERE ip_address = ? OR device_fingerprint = ? OR (? IS NOT NULL AND account_id = ?)`
      ).run(user.ip_address, user.device_fingerprint, user.account_id ?? null, user.account_id ?? null);
      if (user.account_id) {
        const freshKey = generateUniqueTrialKey();
        db.prepare(
          `UPDATE accounts SET trial_key = ?, trial_prompts_remaining = 2 WHERE id = ?`
        ).run(freshKey, user.account_id);
      }
    } else if (action === 'revoke_pro') {
      db.prepare(
        `UPDATE users SET subscription_status = 'free', plan_type = 'none', license_key = NULL
         WHERE ip_address = ? OR device_fingerprint = ? OR (? IS NOT NULL AND account_id = ?)`
      ).run(user.ip_address, user.device_fingerprint, user.account_id ?? null, user.account_id ?? null);
      if (user.account_id) {
        db.prepare(
          `UPDATE accounts SET subscription_status = 'free', plan_type = 'none', plan_expires_at = NULL, license_key = NULL WHERE id = ?`
        ).run(user.account_id);
      }
    } else if (action === 'toggle_ban') {
      const nextBan = user.is_banned ? 0 : 1;
      db.prepare(
        `UPDATE users SET is_banned = ?
         WHERE ip_address = ? OR device_fingerprint = ? OR (? IS NOT NULL AND account_id = ?)`
      ).run(nextBan, user.ip_address, user.device_fingerprint, user.account_id ?? null, user.account_id ?? null);
      if (user.account_id) {
        db.prepare(`UPDATE accounts SET is_banned = ? WHERE id = ?`).run(nextBan, user.account_id);
        if (nextBan === 1) {
          deleteUserSessionsByAccountId(user.account_id);
        }
      }
    }
  });
  tx();

  return { ok: true, user: reloadResultUser() };
}

const VALID_PAYMENT_STATUSES: ReadonlyArray<PaymentStatus> = [
  'pending',
  'verifying',
  'approved',
  'completed',
  'rejected',
];

export function isPaymentStatus(value: string): value is PaymentStatus {
  return (VALID_PAYMENT_STATUSES as ReadonlyArray<string>).includes(value);
}

export function listPayments(statusFilter?: string): PaymentOrder[] {
  if (statusFilter && isPaymentStatus(statusFilter)) {
    return db
      .prepare(
        `SELECT p.*, a.email AS account_email
         FROM payments p
         LEFT JOIN accounts a ON a.id = p.account_id
         WHERE p.status = ?
         ORDER BY p.id DESC LIMIT 500`
      )
      .all(statusFilter) as PaymentOrder[];
  }
  return db
    .prepare(
      `SELECT p.*, a.email AS account_email
       FROM payments p
       LEFT JOIN accounts a ON a.id = p.account_id
       ORDER BY p.id DESC LIMIT 500`
    )
    .all() as PaymentOrder[];
}

export function updatePaymentOrderStatus(
  paymentId: number,
  nextStatus: PaymentStatus,
  options?: { customLicenseKey?: string; adminNote?: string }
): { ok: true; payment: PaymentOrder } | { ok: false; error: string } {
  const order = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as
    | PaymentOrder
    | undefined;
  if (!order) return { ok: false, error: 'Payment order not found.' };

  const cleanNote =
    options?.adminNote !== undefined
      ? String(options.adminNote).trim().slice(0, 300)
      : order.admin_note || '';

  if (nextStatus === 'approved' || nextStatus === 'completed') {
    const existingUser = db
      .prepare('SELECT * FROM users WHERE ip_address = ? AND device_fingerprint = ?')
      .get(order.ip_address, order.device_fingerprint) as TrackedUser | undefined;

    const resolved = resolveLicenseKey(
      options?.customLicenseKey,
      order.license_key || existingUser?.license_key
    );
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const licenseKey = resolved.key;

    if (existingUser) {
      const conflict = db
        .prepare('SELECT id FROM users WHERE UPPER(license_key) = ? AND id != ?')
        .get(licenseKey, existingUser.id);
      if (conflict) {
        return { ok: false, error: `License key "${licenseKey}" is already assigned to another user.` };
      }
    }

    const planType: PlanId = order.plan === 'lifetime' ? 'lifetime' : 'monthly';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE payments
         SET status = ?, admin_note = ?, license_key = ?, updated_at = datetime('now'), reviewed_at = datetime('now')
         WHERE id = ?`
      ).run(nextStatus, cleanNote, licenseKey, order.id);

      if (existingUser) {
        db.prepare(
          `UPDATE users SET subscription_status = 'pro', plan_type = ?, license_key = ?, is_banned = 0 WHERE id = ?`
        ).run(planType, licenseKey, existingUser.id);
      } else {
        db.prepare(
          `INSERT INTO users (account_id, ip_address, device_fingerprint, user_agent, subscription_status, plan_type, license_key)
           VALUES (?, ?, ?, '', 'pro', ?, ?)`
        ).run(order.account_id ?? null, order.ip_address, order.device_fingerprint, planType, licenseKey);
      }

      db.prepare(
        `UPDATE users SET subscription_status = 'pro', plan_type = ?, is_banned = 0
         WHERE (ip_address = ? OR device_fingerprint = ?) AND subscription_status != 'pro'`
      ).run(planType, order.ip_address, order.device_fingerprint);

      const targetAccountId = order.account_id ?? existingUser?.account_id ?? null;
      if (targetAccountId) {
        if (planType === 'monthly') {
          db.prepare(
            `UPDATE accounts SET subscription_status = 'pro', plan_type = ?, plan_expires_at = datetime('now', '+30 days'), license_key = ?, is_banned = 0 WHERE id = ?`
          ).run(planType, licenseKey, targetAccountId);
        } else {
          db.prepare(
            `UPDATE accounts SET subscription_status = 'pro', plan_type = ?, plan_expires_at = NULL, license_key = ?, is_banned = 0 WHERE id = ?`
          ).run(planType, licenseKey, targetAccountId);
        }
      }
    });
    tx();
  } else if (nextStatus === 'rejected') {
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE payments SET status = 'rejected', admin_note = ?, updated_at = datetime('now'), reviewed_at = datetime('now') WHERE id = ?`
      ).run(cleanNote, order.id);
      db.prepare(
        `UPDATE users SET subscription_status = 'free'
         WHERE (ip_address = ? OR device_fingerprint = ?) AND subscription_status = 'pending'`
      ).run(order.ip_address, order.device_fingerprint);
      if (order.account_id) {
        db.prepare(
          `UPDATE accounts SET subscription_status = 'free' WHERE id = ? AND subscription_status = 'pending'`
        ).run(order.account_id);
      }
    });
    tx();
  } else {
    // 'pending' or 'verifying'
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE payments SET status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(nextStatus, cleanNote, order.id);
      db.prepare(
        `UPDATE users SET subscription_status = 'pending'
         WHERE (ip_address = ? OR device_fingerprint = ?) AND subscription_status = 'free'`
      ).run(order.ip_address, order.device_fingerprint);
      if (order.account_id) {
        db.prepare(
          `UPDATE accounts SET subscription_status = 'pending' WHERE id = ? AND subscription_status = 'free'`
        ).run(order.account_id);
      }
    });
    tx();
  }

  const updated = db
    .prepare(
      `SELECT p.*, a.email AS account_email
       FROM payments p
       LEFT JOIN accounts a ON a.id = p.account_id
       WHERE p.id = ?`
    )
    .get(paymentId) as PaymentOrder;

  return { ok: true, payment: updated };
}

export function reviewPaymentOrder(
  paymentId: number,
  action: 'approve' | 'reject',
  customLicenseKey?: string,
  adminNote?: string
): { ok: true; payment: PaymentOrder } | { ok: false; error: string } {
  return updatePaymentOrderStatus(paymentId, action === 'approve' ? 'approved' : 'rejected', {
    customLicenseKey,
    adminNote,
  });
}

// =============================================================================
// AI Chat History Logging & Admin Inspection
// =============================================================================
function buildIdentityKey(row: {
  account_id: number | null;
  user_id: number | null;
  ip_address: string;
  device_fingerprint: string;
}): string {
  if (row.account_id) return `acc:${row.account_id}`;
  if (row.user_id) return `usr:${row.user_id}`;
  return `guest:${row.ip_address}|${row.device_fingerprint}`;
}

export function createAiChatLog(input: {
  threadId: string;
  userId: number | null;
  accountId: number | null;
  userName: string;
  userEmail: string | null;
  ipAddress: string;
  deviceFingerprint: string;
  userAgent: string;
  subscriptionStatus: SubscriptionStatus;
  promptText: string;
  responseText: string;
  modelName: string;
}): AiChatLogEntry {
  const safeThreadId = input.threadId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
  const info = db
    .prepare(
      `INSERT INTO ai_chat_logs
       (thread_id, user_id, account_id, user_name, user_email, ip_address, device_fingerprint, user_agent, subscription_status, prompt_text, response_text, model_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      safeThreadId,
      input.userId,
      input.accountId,
      (input.userName || 'Guest Visitor').slice(0, 80),
      input.userEmail ? input.userEmail.slice(0, 160) : null,
      input.ipAddress.slice(0, 80),
      input.deviceFingerprint.slice(0, 80),
      input.userAgent.slice(0, 300),
      input.subscriptionStatus,
      input.promptText.slice(0, 16000),
      input.responseText.slice(0, 32000),
      input.modelName.slice(0, 80)
    );
  return db
    .prepare('SELECT * FROM ai_chat_logs WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as AiChatLogEntry;
}

export function listAiChatLogUsers(query?: string, filter?: string): AiChatLogUserSummary[] {
  const rows = db
    .prepare(
      `SELECT l.*,
              COALESCE(a.name, l.user_name) AS live_name,
              COALESCE(a.email, l.user_email) AS live_email,
              a.telegram_username AS live_telegram,
              COALESCE(a.subscription_status, u.subscription_status, l.subscription_status) AS live_status
       FROM ai_chat_logs l
       LEFT JOIN accounts a ON a.id = l.account_id
       LEFT JOIN users u ON u.id = l.user_id
       ORDER BY l.id DESC
       LIMIT 2000`
    )
    .all() as Array<
    AiChatLogEntry & {
      live_name: string;
      live_email: string | null;
      live_telegram: string | null;
      live_status: SubscriptionStatus;
    }
  >;

  const map = new Map<
    string,
    AiChatLogUserSummary & { threads: Set<string>; searchable: string[] }
  >();

  for (const row of rows) {
    const key = buildIdentityKey(row);
    const existing = map.get(key);
    if (!existing) {
      const threads = new Set<string>([row.thread_id || 'default']);
      map.set(key, {
        identity_key: key,
        user_id: row.user_id,
        account_id: row.account_id,
        user_name: row.live_name || 'Guest Visitor',
        user_email: row.live_email ?? null,
        telegram_username: row.live_telegram ?? null,
        ip_address: row.ip_address,
        device_fingerprint: row.device_fingerprint,
        user_agent: row.user_agent,
        subscription_status: row.live_status || 'free',
        total_messages: 1,
        thread_count: 1,
        last_prompt: row.prompt_text,
        last_active_at: row.created_at,
        threads,
        searchable: [
          row.live_name || '',
          row.live_email || '',
          row.live_telegram || '',
          row.ip_address,
          row.device_fingerprint,
          row.prompt_text,
          row.response_text,
        ],
      });
    } else {
      existing.total_messages += 1;
      existing.threads.add(row.thread_id || 'default');
      existing.thread_count = existing.threads.size;
      existing.searchable.push(row.prompt_text, row.response_text);
    }
  }

  const q = (query || '').trim().toLowerCase();
  const out: AiChatLogUserSummary[] = [];

  for (const item of map.values()) {
    if (filter === 'registered' && !item.account_id) continue;
    if (filter === 'guest' && item.account_id) continue;
    if (filter === 'pro' && item.subscription_status !== 'pro') continue;
    if (q) {
      const matched = item.searchable.some((s) => s.toLowerCase().includes(q));
      if (!matched) continue;
    }
    const { threads: _t, searchable: _s, ...summary } = item;
    out.push(summary);
  }

  return out;
}

export function getAiChatLogsByIdentity(identityKey: string): AiChatLogEntry[] {
  const key = identityKey.trim();
  if (key.startsWith('acc:')) {
    const accountId = Number(key.slice(4));
    if (!Number.isInteger(accountId) || accountId <= 0) return [];
    return db
      .prepare(
        `SELECT l.*,
                COALESCE(a.name, l.user_name) AS user_name,
                COALESCE(a.email, l.user_email) AS user_email,
                COALESCE(a.subscription_status, l.subscription_status) AS subscription_status
         FROM ai_chat_logs l
         LEFT JOIN accounts a ON a.id = l.account_id
         WHERE l.account_id = ?
         ORDER BY l.id DESC
         LIMIT 500`
      )
      .all(accountId) as AiChatLogEntry[];
  }
  if (key.startsWith('usr:')) {
    const userId = Number(key.slice(4));
    if (!Number.isInteger(userId) || userId <= 0) return [];
    return db
      .prepare(
        `SELECT l.*,
                COALESCE(u.subscription_status, l.subscription_status) AS subscription_status
         FROM ai_chat_logs l
         LEFT JOIN users u ON u.id = l.user_id
         WHERE l.account_id IS NULL AND l.user_id = ?
         ORDER BY l.id DESC
         LIMIT 500`
      )
      .all(userId) as AiChatLogEntry[];
  }
  if (key.startsWith('guest:')) {
    const rest = key.slice(6);
    const sep = rest.indexOf('|');
    if (sep === -1) return [];
    const ip = rest.slice(0, sep);
    const fp = rest.slice(sep + 1);
    return db
      .prepare(
        `SELECT * FROM ai_chat_logs
         WHERE account_id IS NULL AND user_id IS NULL AND ip_address = ? AND device_fingerprint = ?
         ORDER BY id DESC
         LIMIT 500`
      )
      .all(ip, fp) as AiChatLogEntry[];
  }
  return [];
}

export function deleteAiChatLogEntry(id: number): boolean {
  const info = db.prepare('DELETE FROM ai_chat_logs WHERE id = ?').run(id);
  return info.changes > 0;
}

export function clearAiChatLogsByIdentity(identityKey: string): number {
  const key = identityKey.trim();
  if (key.startsWith('acc:')) {
    const accountId = Number(key.slice(4));
    if (!Number.isInteger(accountId) || accountId <= 0) return 0;
    return db.prepare('DELETE FROM ai_chat_logs WHERE account_id = ?').run(accountId).changes;
  }
  if (key.startsWith('usr:')) {
    const userId = Number(key.slice(4));
    if (!Number.isInteger(userId) || userId <= 0) return 0;
    return db
      .prepare('DELETE FROM ai_chat_logs WHERE account_id IS NULL AND user_id = ?')
      .run(userId).changes;
  }
  if (key.startsWith('guest:')) {
    const rest = key.slice(6);
    const sep = rest.indexOf('|');
    if (sep === -1) return 0;
    return db
      .prepare(
        'DELETE FROM ai_chat_logs WHERE account_id IS NULL AND user_id IS NULL AND ip_address = ? AND device_fingerprint = ?'
      )
      .run(rest.slice(0, sep), rest.slice(sep + 1)).changes;
  }
  return 0;
}

// =============================================================================
// Sub-Admin / Manager Accounts (Scoped Access: AI Chat Logs + Craxs Live Chat)
// =============================================================================
export interface SubAdminWithHash extends SubAdminAccount {
  password_hash: string;
}

export function toPublicSubAdmin(row: SubAdminWithHash | SubAdminAccount): SubAdminAccount {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    is_active: row.is_active,
    notes: row.notes,
    last_login_at: row.last_login_at,
    created_at: row.created_at,
  };
}

export function listSubAdmins(): SubAdminAccount[] {
  return db
    .prepare(
      `SELECT id, name, username, is_active, notes, last_login_at, created_at
       FROM sub_admins
       ORDER BY id DESC`
    )
    .all() as SubAdminAccount[];
}

export function findSubAdminByUsername(username: string): SubAdminWithHash | undefined {
  return db
    .prepare('SELECT * FROM sub_admins WHERE LOWER(username) = LOWER(?)')
    .get(username.trim()) as SubAdminWithHash | undefined;
}

export function findSubAdminById(id: number): SubAdminAccount | undefined {
  return db
    .prepare(
      `SELECT id, name, username, is_active, notes, last_login_at, created_at
       FROM sub_admins WHERE id = ?`
    )
    .get(id) as SubAdminAccount | undefined;
}

export function createSubAdmin(input: {
  name: string;
  username: string;
  passwordHash: string;
  notes?: string;
}): SubAdminAccount {
  const cleanUsername = input.username.trim().toLowerCase();
  const info = db
    .prepare(
      `INSERT INTO sub_admins (name, username, password_hash, notes)
       VALUES (?, ?, ?, ?)`
    )
    .run(
      input.name.trim().slice(0, 80),
      cleanUsername,
      input.passwordHash,
      (input.notes || '').trim().slice(0, 240)
    );
  return findSubAdminById(Number(info.lastInsertRowid))!;
}

export function recordSubAdminLogin(id: number): void {
  db.prepare(`UPDATE sub_admins SET last_login_at = datetime('now') WHERE id = ?`).run(id);
}

export function toggleSubAdminActive(id: number): SubAdminAccount | null {
  const existing = findSubAdminById(id);
  if (!existing) return null;
  const nextActive = existing.is_active ? 0 : 1;
  db.prepare('UPDATE sub_admins SET is_active = ? WHERE id = ?').run(nextActive, id);
  if (nextActive === 0) {
    deleteSubAdminSessions(id);
  }
  return findSubAdminById(id) ?? null;
}

export function resetSubAdminPassword(id: number, passwordHash: string): SubAdminAccount | null {
  const existing = findSubAdminById(id);
  if (!existing) return null;
  db.prepare('UPDATE sub_admins SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  deleteSubAdminSessions(id);
  return findSubAdminById(id) ?? null;
}

export function deleteSubAdmin(id: number): boolean {
  deleteSubAdminSessions(id);
  const info = db.prepare('DELETE FROM sub_admins WHERE id = ?').run(id);
  return info.changes > 0;
}

// =============================================================================
// Role-Aware Admin Session Persistence in SQLite
// =============================================================================
export function storeAdminSession(
  tokenHash: string,
  ttlSeconds: number,
  role: AdminRole = 'super_admin',
  subAdminId: number | null = null
): void {
  db.prepare(`DELETE FROM admin_sessions WHERE expires_at <= datetime('now')`).run();
  db.prepare(
    `INSERT INTO admin_sessions (token_hash, role, sub_admin_id, expires_at)
     VALUES (?, ?, ?, datetime('now', '+' || ? || ' seconds'))`
  ).run(tokenHash, role, subAdminId, ttlSeconds);
}

export function getAdminSessionRecord(
  tokenHash: string
): { role: 'super_admin'; subAdmin: null } | { role: 'sub_admin'; subAdmin: SubAdminAccount } | null {
  const row = db
    .prepare(
      `SELECT role, sub_admin_id
       FROM admin_sessions
       WHERE token_hash = ? AND expires_at > datetime('now')`
    )
    .get(tokenHash) as { role?: string; sub_admin_id?: number | null } | undefined;

  if (!row) return null;

  if (row.role === 'sub_admin') {
    if (!row.sub_admin_id) return null;
    const sub = findSubAdminById(row.sub_admin_id);
    if (!sub || !sub.is_active) return null;
    return { role: 'sub_admin', subAdmin: sub };
  }

  return { role: 'super_admin', subAdmin: null };
}

export function hasValidAdminSession(tokenHash: string): boolean {
  const session = getAdminSessionRecord(tokenHash);
  return session?.role === 'super_admin';
}

export function deleteAdminSession(tokenHash: string): void {
  db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteSubAdminSessions(subAdminId: number): void {
  db.prepare("DELETE FROM admin_sessions WHERE role = 'sub_admin' AND sub_admin_id = ?").run(
    subAdminId
  );
}

export function clearAllAdminSessions(): void {
  db.prepare("DELETE FROM admin_sessions WHERE role = 'super_admin' OR role IS NULL").run();
}

// =============================================================================
// Super Brute-Force Shield (Persistent SQLite Lockouts, IP Blocklist & Audit)
// =============================================================================
interface RawLockoutRow {
  bucket_key: string;
  scope: string;
  ip_address: string;
  target_identifier: string;
  failed_attempts: number;
  locked_until: string | null;
  last_attempt_at: string;
}

function getBucketKeys(scope: AuthShieldScope, ipAddress: string, target?: string): Array<{
  key: string;
  targetLabel: string;
}> {
  const cleanIp = ipAddress.trim().slice(0, 80) || 'unknown';
  const keys: Array<{ key: string; targetLabel: string }> = [
    { key: `${scope}:ip:${cleanIp}`, targetLabel: target ? target.trim().toLowerCase().slice(0, 120) : '' },
  ];
  const cleanTarget = (target || '').trim().toLowerCase().slice(0, 120);
  if (cleanTarget) {
    keys.push({ key: `${scope}:target:${cleanTarget}`, targetLabel: cleanTarget });
  }
  return keys;
}

export function logSecurityEvent(input: {
  eventType: string;
  severity: 'info' | 'warning' | 'critical';
  scope: string;
  ipAddress: string;
  targetIdentifier?: string;
  userAgent?: string;
  details?: string;
}): void {
  db.prepare(
    `INSERT INTO security_events
     (event_type, severity, scope, ip_address, target_identifier, user_agent, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.eventType.slice(0, 60),
    input.severity,
    input.scope.slice(0, 40),
    (input.ipAddress || 'unknown').slice(0, 80),
    (input.targetIdentifier || '').slice(0, 120),
    (input.userAgent || '').slice(0, 260),
    (input.details || '').slice(0, 320)
  );
  // Keep audit log bounded to latest 1500 entries
  db.prepare(
    `DELETE FROM security_events WHERE id NOT IN (SELECT id FROM security_events ORDER BY id DESC LIMIT 1500)`
  ).run();
}

export function isIpPermanentlyBlocked(ipAddress: string): BlockedIpRecord | null {
  const row = db
    .prepare('SELECT * FROM blocked_ips WHERE ip_address = ?')
    .get(ipAddress.trim()) as BlockedIpRecord | undefined;
  return row ?? null;
}

export function checkBruteForceShield(
  scope: AuthShieldScope,
  ipAddress: string,
  target?: string
):
  | { allowed: true }
  | {
      allowed: false;
      code: 'IP_BLOCKED' | 'BRUTE_FORCE_LOCKED';
      retryAfterSeconds: number;
      lockedUntil: string | null;
      message: string;
    } {
  const cleanIp = ipAddress.trim();
  const permanent = isIpPermanentlyBlocked(cleanIp);
  if (permanent) {
    return {
      allowed: false,
      code: 'IP_BLOCKED',
      retryAfterSeconds: 86400,
      lockedUntil: null,
      message: 'Access from this IP address has been permanently blocked by Security Shield.',
    };
  }

  const nowMs = Date.now();
  const buckets = getBucketKeys(scope, cleanIp, target);
  let longestRetry = 0;
  let longestUntil: string | null = null;

  for (const b of buckets) {
    const row = db
      .prepare('SELECT * FROM auth_lockouts WHERE bucket_key = ?')
      .get(b.key) as RawLockoutRow | undefined;
    if (!row) continue;

    const lockedUntilMs = row.locked_until ? Date.parse(row.locked_until) : null;
    const lastAttemptMs = Date.parse(row.last_attempt_at) || 0;

    if (lockedUntilMs && lockedUntilMs > nowMs) {
      const retrySecs = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
      if (retrySecs > longestRetry) {
        longestRetry = retrySecs;
        longestUntil = row.locked_until;
      }
    } else if (shouldDecayStrikes(scope, lastAttemptMs, nowMs, lockedUntilMs)) {
      db.prepare('DELETE FROM auth_lockouts WHERE bucket_key = ?').run(b.key);
    }
  }

  if (longestRetry > 0) {
    return {
      allowed: false,
      code: 'BRUTE_FORCE_LOCKED',
      retryAfterSeconds: longestRetry,
      lockedUntil: longestUntil,
      message: `Brute-Force Shield active: too many failed attempts. Locked for ${formatLockDuration(longestRetry)}.`,
    };
  }

  return { allowed: true };
}

export function recordAuthFailure(input: {
  scope: AuthShieldScope;
  ipAddress: string;
  target?: string;
  userAgent?: string;
  reason?: string;
}): {
  locked: boolean;
  retryAfterSeconds: number;
  lockedUntil: string | null;
  remainingBeforeLock: number;
  strikes: number;
} {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanIp = input.ipAddress.trim() || 'unknown';
  const cleanTarget = (input.target || '').trim().toLowerCase().slice(0, 120);
  const buckets = getBucketKeys(input.scope, cleanIp, cleanTarget);

  let maxStrikes = 0;
  let maxLockSeconds = 0;
  let maxLockedUntil: string | null = null;
  let minRemaining = 999;
  let worstSeverity: 'info' | 'warning' | 'critical' = 'info';

  const tx = db.transaction(() => {
    for (const b of buckets) {
      const existing = db
        .prepare('SELECT * FROM auth_lockouts WHERE bucket_key = ?')
        .get(b.key) as RawLockoutRow | undefined;

      let prevStrikes = 0;
      if (existing) {
        const lastMs = Date.parse(existing.last_attempt_at) || 0;
        const lockedMs = existing.locked_until ? Date.parse(existing.locked_until) : null;
        if (!shouldDecayStrikes(input.scope, lastMs, nowMs, lockedMs)) {
          prevStrikes = existing.failed_attempts;
        }
      }

      const nextStrikes = prevStrikes + 1;
      const evalResult = computeProgressiveLockout(input.scope, nextStrikes);
      const nextLockedUntil = evalResult.shouldLock
        ? new Date(nowMs + evalResult.lockSeconds * 1000).toISOString()
        : null;

      db.prepare(
        `INSERT INTO auth_lockouts (bucket_key, scope, ip_address, target_identifier, failed_attempts, locked_until, last_attempt_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET
           ip_address = excluded.ip_address,
           target_identifier = CASE WHEN excluded.target_identifier != '' THEN excluded.target_identifier ELSE auth_lockouts.target_identifier END,
           failed_attempts = excluded.failed_attempts,
           locked_until = excluded.locked_until,
           last_attempt_at = excluded.last_attempt_at`
      ).run(
        b.key,
        input.scope,
        cleanIp,
        b.targetLabel,
        nextStrikes,
        nextLockedUntil,
        nowIso
      );

      if (nextStrikes > maxStrikes) maxStrikes = nextStrikes;
      if (evalResult.lockSeconds > maxLockSeconds) {
        maxLockSeconds = evalResult.lockSeconds;
        maxLockedUntil = nextLockedUntil;
      }
      if (evalResult.remainingBeforeLock < minRemaining) {
        minRemaining = evalResult.remainingBeforeLock;
      }
      if (
        evalResult.severity === 'critical' ||
        (evalResult.severity === 'warning' && worstSeverity === 'info')
      ) {
        worstSeverity = evalResult.severity;
      }
    }
  });
  tx();

  const locked = maxLockSeconds > 0;
  logSecurityEvent({
    eventType: locked ? 'BRUTE_FORCE_LOCKOUT' : 'AUTH_FAILURE',
    severity: locked ? worstSeverity : maxStrikes >= 3 ? 'warning' : 'info',
    scope: input.scope,
    ipAddress: cleanIp,
    targetIdentifier: cleanTarget,
    userAgent: input.userAgent,
    details: locked
      ? `Strike #${maxStrikes}: Locked for ${formatLockDuration(maxLockSeconds)} (${input.reason || 'Invalid credentials'})`
      : `Strike #${maxStrikes}: ${input.reason || 'Invalid credentials'} (${minRemaining} left before lockout)`,
  });

  return {
    locked,
    retryAfterSeconds: maxLockSeconds,
    lockedUntil: maxLockedUntil,
    remainingBeforeLock: minRemaining === 999 ? 0 : minRemaining,
    strikes: maxStrikes,
  };
}

export function recordAuthSuccess(input: {
  scope: AuthShieldScope;
  ipAddress: string;
  target?: string;
  userAgent?: string;
  details?: string;
}): void {
  const buckets = getBucketKeys(input.scope, input.ipAddress, input.target);
  for (const b of buckets) {
    db.prepare('DELETE FROM auth_lockouts WHERE bucket_key = ?').run(b.key);
  }
  if (input.scope === 'admin_login' || input.scope === 'admin_change_pw') {
    logSecurityEvent({
      eventType: 'AUTH_SUCCESS',
      severity: 'info',
      scope: input.scope,
      ipAddress: input.ipAddress,
      targetIdentifier: input.target,
      userAgent: input.userAgent,
      details: input.details || 'Verified sign-in',
    });
  }
}

export function getSecurityShieldSummary(): SecurityShieldSummary {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const rawLockouts = db
    .prepare(
      `SELECT * FROM auth_lockouts
       WHERE locked_until IS NOT NULL AND locked_until > ?
       ORDER BY locked_until DESC
       LIMIT 100`
    )
    .all(nowIso) as RawLockoutRow[];

  const activeLockouts: AuthLockoutRecord[] = rawLockouts.map((r) => {
    const untilMs = r.locked_until ? Date.parse(r.locked_until) : nowMs;
    return {
      bucket_key: r.bucket_key,
      scope: r.scope,
      ip_address: r.ip_address,
      target_identifier: r.target_identifier,
      failed_attempts: r.failed_attempts,
      locked_until: r.locked_until,
      retry_after_seconds: Math.max(1, Math.ceil((untilMs - nowMs) / 1000)),
      last_attempt_at: r.last_attempt_at,
    };
  });

  const blockedIps = db
    .prepare('SELECT * FROM blocked_ips ORDER BY created_at DESC LIMIT 200')
    .all() as BlockedIpRecord[];

  const recentEvents = db
    .prepare('SELECT * FROM security_events ORDER BY id DESC LIMIT 120')
    .all() as SecurityEventRecord[];

  const failedLast24h = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM security_events
         WHERE event_type IN ('AUTH_FAILURE', 'BRUTE_FORCE_LOCKOUT', 'IP_BLOCKED_ATTEMPT')
           AND created_at >= datetime('now', '-24 hours')`
      )
      .get() as { c: number }
  ).c;

  const criticalAlerts24h = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM security_events
         WHERE severity = 'critical'
           AND created_at >= datetime('now', '-24 hours')`
      )
      .get() as { c: number }
  ).c;

  return {
    stats: {
      activeLockouts: activeLockouts.length,
      permanentlyBlocked: blockedIps.length,
      failedLast24h,
      criticalAlerts24h,
    },
    activeLockouts,
    blockedIps,
    recentEvents,
  };
}

export function unlockBruteForceBucket(bucketKey: string): boolean {
  const info = db.prepare('DELETE FROM auth_lockouts WHERE bucket_key = ?').run(bucketKey);
  return info.changes > 0;
}

export function clearAllActiveLockouts(): number {
  return db.prepare('DELETE FROM auth_lockouts').run().changes;
}

export function blockIpPermanently(ipAddress: string, reason: string): BlockedIpRecord {
  const cleanIp = ipAddress.trim();
  const cleanReason = reason.trim().slice(0, 200) || 'Blocked via Brute-Force Shield';
  db.prepare(
    `INSERT INTO blocked_ips (ip_address, reason, blocked_by)
     VALUES (?, ?, 'Super Admin')
     ON CONFLICT(ip_address) DO UPDATE SET reason = excluded.reason, created_at = datetime('now')`
  ).run(cleanIp, cleanReason);
  logSecurityEvent({
    eventType: 'IP_PERMANENT_BLOCK',
    severity: 'critical',
    scope: 'shield_admin',
    ipAddress: cleanIp,
    details: cleanReason,
  });
  return db.prepare('SELECT * FROM blocked_ips WHERE ip_address = ?').get(cleanIp) as BlockedIpRecord;
}

export function unblockIpPermanently(ipAddress: string): boolean {
  const cleanIp = ipAddress.trim();
  const info = db.prepare('DELETE FROM blocked_ips WHERE ip_address = ?').run(cleanIp);
  db.prepare('DELETE FROM auth_lockouts WHERE ip_address = ?').run(cleanIp);
  if (info.changes > 0) {
    logSecurityEvent({
      eventType: 'IP_UNBLOCKED',
      severity: 'info',
      scope: 'shield_admin',
      ipAddress: cleanIp,
      details: 'IP unblocked by Super Admin',
    });
  }
  return info.changes > 0;
}

export function clearSecurityEvents(): number {
  return db.prepare('DELETE FROM security_events').run().changes;
}
