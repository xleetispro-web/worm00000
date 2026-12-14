import crypto from 'crypto';
import {
  blockIpPermanently,
  db,
  deleteUserSessionsByAccountId,
  logSecurityEvent,
} from './db.ts';
import {
  formatProLicenseKey,
  formatTrialKey,
  isLicenseKeyExpired,
  normalizeCustomLicenseKey,
} from '../src/shared/cryptoHelpers.ts';
import type {
  CoinCode,
  LicenseKeyRecord,
  LicenseKeyStatus,
  LicenseKeyType,
  PaymentWatchStatus,
  PlanId,
  TrialAbuseAlert,
  UserOrderItem,
  UserOrdersSummary,
} from '../src/shared/types.ts';

// =============================================================================
// Schema: License Keys Master Table & Auto-Confirm Payment Watches
// =============================================================================
db.exec(`
  CREATE TABLE IF NOT EXISTS license_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    key_type TEXT NOT NULL DEFAULT 'monthly' CHECK (key_type IN ('trial', 'monthly', 'lifetime', 'custom')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'expired', 'revoked')),
    account_id INTEGER,
    user_email TEXT NOT NULL DEFAULT '',
    duration_days INTEGER,
    prompts_limit INTEGER,
    prompts_used INTEGER NOT NULL DEFAULT 0,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'admin',
    tx_id TEXT,
    expires_at TEXT,
    activated_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_license_keys_code ON license_keys(key_code);
  CREATE INDEX IF NOT EXISTS idx_license_keys_status ON license_keys(status);
  CREATE INDEX IF NOT EXISTS idx_license_keys_account ON license_keys(account_id);

  CREATE TABLE IF NOT EXISTS payment_watches (
    watch_id TEXT PRIMARY KEY,
    account_id INTEGER,
    account_email TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL,
    device_fingerprint TEXT NOT NULL,
    plan TEXT NOT NULL CHECK (plan IN ('monthly', 'lifetime')),
    coin TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    wallet_address TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'confirmed', 'expired')),
    tx_id TEXT,
    license_key TEXT,
    started_at_ms INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_payment_watches_status ON payment_watches(status);

  CREATE TABLE IF NOT EXISTS trial_abuse_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_account_id INTEGER,
    original_email TEXT NOT NULL DEFAULT '',
    duplicate_account_id INTEGER,
    duplicate_email TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    device_fingerprint TEXT NOT NULL DEFAULT '',
    matched_on TEXT NOT NULL DEFAULT 'device' CHECK (matched_on IN ('device', 'ip', 'both')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'banned', 'blocked', 'dismissed')),
    action_taken TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT,
    FOREIGN KEY (original_account_id) REFERENCES accounts(id) ON DELETE SET NULL,
    FOREIGN KEY (duplicate_account_id) REFERENCES accounts(id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS idx_trial_abuse_alerts_status ON trial_abuse_alerts(status);
`);

// Safe migration: upgrade legacy license_keys table CHECK constraint to allow 'pending' status
const licenseSchemaRow = db
  .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'license_keys'")
  .get() as { sql?: string } | undefined;

if (licenseSchemaRow?.sql && !licenseSchemaRow.sql.includes("'pending'")) {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.transaction(() => {
    db.exec(`
      CREATE TABLE license_keys_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
        key_type TEXT NOT NULL DEFAULT 'monthly' CHECK (key_type IN ('trial', 'monthly', 'lifetime', 'custom')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'expired', 'revoked')),
        account_id INTEGER,
        user_email TEXT NOT NULL DEFAULT '',
        duration_days INTEGER,
        prompts_limit INTEGER,
        prompts_used INTEGER NOT NULL DEFAULT 0,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'admin',
        tx_id TEXT,
        expires_at TEXT,
        activated_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
      );

      INSERT INTO license_keys_new
        (id, key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, prompts_used, tokens_used, source, tx_id, expires_at, activated_at, created_at)
      SELECT
        id, key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, prompts_used, tokens_used, source, tx_id, expires_at, activated_at, created_at
      FROM license_keys;

      DROP TABLE license_keys;
      ALTER TABLE license_keys_new RENAME TO license_keys;

      CREATE INDEX IF NOT EXISTS idx_license_keys_code ON license_keys(key_code);
      CREATE INDEX IF NOT EXISTS idx_license_keys_status ON license_keys(status);
      CREATE INDEX IF NOT EXISTS idx_license_keys_account ON license_keys(account_id);
    `);
  })();
  db.exec('PRAGMA foreign_keys = ON;');
}

// Backfill any pre-existing Pro keys and Trial keys from accounts into license_keys master table
const backfillLegacyKeys = db.transaction(() => {
  const proAccounts = db
    .prepare(
      `SELECT id, email, plan_type, plan_expires_at, license_key, created_at
       FROM accounts
       WHERE license_key IS NOT NULL AND TRIM(license_key) != ''`
    )
    .all() as Array<{
    id: number;
    email: string;
    plan_type: string;
    plan_expires_at: string | null;
    license_key: string;
    created_at: string;
  }>;

  const insertLegacy = db.prepare(
    `INSERT OR IGNORE INTO license_keys
     (key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, prompts_used, source, expires_at, activated_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const acc of proAccounts) {
    const keyType: LicenseKeyType = acc.plan_type === 'lifetime' ? 'lifetime' : 'monthly';
    const durationDays = keyType === 'lifetime' ? null : 30;
    insertLegacy.run(
      acc.license_key.trim().toUpperCase(),
      keyType,
      'active',
      acc.id,
      acc.email,
      durationDays,
      null,
      0,
      'legacy_sync',
      acc.plan_expires_at,
      acc.created_at,
      acc.created_at
    );
  }

  const trialAccounts = db
    .prepare(
      `SELECT id, email, trial_key, trial_prompts_remaining, created_at
       FROM accounts
       WHERE trial_key IS NOT NULL AND TRIM(trial_key) != ''`
    )
    .all() as Array<{
    id: number;
    email: string;
    trial_key: string;
    trial_prompts_remaining: number;
    created_at: string;
  }>;

  for (const acc of trialAccounts) {
    const remaining = Math.max(0, Math.min(2, Number(acc.trial_prompts_remaining ?? 0)));
    const used = Math.max(0, 2 - remaining);
    const status: LicenseKeyStatus = remaining > 0 ? 'active' : 'expired';
    insertLegacy.run(
      acc.trial_key.trim().toUpperCase(),
      'trial',
      status,
      acc.id,
      acc.email,
      null,
      2,
      used,
      'user_trial',
      null,
      acc.created_at,
      acc.created_at
    );
  }
});
backfillLegacyKeys();

function toSqliteUtcDateTime(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

function expireStaleKeys(): void {
  db.prepare(
    `UPDATE license_keys
     SET status = 'expired'
     WHERE status = 'active'
       AND expires_at IS NOT NULL
       AND TRIM(expires_at) != ''
       AND datetime(expires_at) <= datetime('now')`
  ).run();
}

export function generateUniqueProLicenseKey(): string {
  for (let i = 0; i < 20; i += 1) {
    const candidate = formatProLicenseKey(crypto.randomBytes(6));
    const existsLicense = db
      .prepare('SELECT 1 FROM license_keys WHERE UPPER(key_code) = UPPER(?) LIMIT 1')
      .get(candidate);
    const existsAccount = db
      .prepare('SELECT 1 FROM accounts WHERE UPPER(license_key) = UPPER(?) LIMIT 1')
      .get(candidate);
    if (!existsLicense && !existsAccount) {
      return candidate;
    }
  }
  return formatProLicenseKey(crypto.randomBytes(6));
}

export function generateUniqueMasterTrialKey(): string {
  for (let i = 0; i < 20; i += 1) {
    const candidate = formatTrialKey(crypto.randomBytes(6));
    const existsLicense = db
      .prepare('SELECT 1 FROM license_keys WHERE UPPER(key_code) = UPPER(?) LIMIT 1')
      .get(candidate);
    const existsAccount = db
      .prepare('SELECT 1 FROM accounts WHERE UPPER(trial_key) = UPPER(?) LIMIT 1')
      .get(candidate);
    if (!existsLicense && !existsAccount) {
      return candidate;
    }
  }
  return formatTrialKey(crypto.randomBytes(6));
}

export function getLicenseKeyByCode(rawCode: string): LicenseKeyRecord | null {
  expireStaleKeys();
  const clean = rawCode.trim().toUpperCase();
  if (!clean) return null;
  const row = db
    .prepare('SELECT * FROM license_keys WHERE UPPER(key_code) = UPPER(?) LIMIT 1')
    .get(clean) as LicenseKeyRecord | undefined;
  return row ?? null;
}

export function getLatestPendingLicenseForAccount(
  accountId: number | null,
  userEmail?: string | null
): LicenseKeyRecord | null {
  expireStaleKeys();
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  if (accountId) {
    const byAcc = db
      .prepare(
        `SELECT * FROM license_keys
         WHERE status = 'pending' AND key_type != 'trial'
           AND (account_id = ? OR (? != '' AND LOWER(user_email) = ?))
         ORDER BY id DESC LIMIT 1`
      )
      .get(accountId, cleanEmail, cleanEmail) as LicenseKeyRecord | undefined;
    if (byAcc) return byAcc;
  } else if (cleanEmail) {
    const byEmail = db
      .prepare(
        `SELECT * FROM license_keys
         WHERE status = 'pending' AND key_type != 'trial' AND LOWER(user_email) = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(cleanEmail) as LicenseKeyRecord | undefined;
    if (byEmail) return byEmail;
  }
  return null;
}

export function listLicenseKeys(): LicenseKeyRecord[] {
  expireStaleKeys();
  return db
    .prepare(
      `SELECT lk.*,
              CASE
                WHEN TRIM(lk.user_email) != '' THEN lk.user_email
                ELSE COALESCE(a.email, '')
              END AS user_email
       FROM license_keys lk
       LEFT JOIN accounts a ON a.id = lk.account_id
       ORDER BY
         CASE WHEN lk.status = 'pending' THEN 0 ELSE 1 END ASC,
         lk.id DESC
       LIMIT 500`
    )
    .all() as LicenseKeyRecord[];
}

export function createLicenseKeyRecord(params: {
  keyType: LicenseKeyType;
  status?: LicenseKeyStatus;
  durationDays?: number | null;
  promptsLimit?: number | null;
  userEmail?: string;
  accountId?: number | null;
  customKey?: string;
  source?: string;
  txId?: string | null;
  activatedNow?: boolean;
}): { ok: true; record: LicenseKeyRecord } | { ok: false; error: string } {
  let keyCode = '';
  if (params.customKey && params.customKey.trim()) {
    const check = normalizeCustomLicenseKey(params.customKey);
    if (!check.valid || !check.key) {
      return { ok: false, error: check.reason || 'Invalid license key format.' };
    }
    const existing = getLicenseKeyByCode(check.key);
    if (existing) {
      return { ok: false, error: 'That license key already exists. Choose a different key.' };
    }
    keyCode = check.key;
  } else if (params.keyType === 'trial') {
    keyCode = generateUniqueMasterTrialKey();
  } else {
    keyCode = generateUniqueProLicenseKey();
  }

  let durationDays: number | null = null;
  if (params.keyType === 'monthly') {
    durationDays = 30;
  } else if (params.keyType === 'custom') {
    const rawDays = Math.floor(Number(params.durationDays) || 0);
    if (rawDays < 1 || rawDays > 3650) {
      return { ok: false, error: 'Custom duration must be between 1 and 3650 days.' };
    }
    durationDays = rawDays;
  } else if (params.keyType === 'lifetime') {
    durationDays = null;
  } else if (params.keyType === 'trial') {
    durationDays = params.durationDays ?? null;
  }

  const initialStatus: LicenseKeyStatus = params.status ?? 'active';
  const expiresAt =
    initialStatus === 'active' && durationDays !== null
      ? toSqliteUtcDateTime(Date.now() + durationDays * 24 * 60 * 60 * 1000)
      : null;

  const cleanEmail = (params.userEmail || '').trim().toLowerCase();
  let resolvedAccountId = params.accountId ?? null;
  if (!resolvedAccountId && cleanEmail) {
    const acc = db
      .prepare('SELECT id FROM accounts WHERE LOWER(email) = LOWER(?) LIMIT 1')
      .get(cleanEmail) as { id: number } | undefined;
    if (acc) resolvedAccountId = acc.id;
  }

  const promptsLimit =
    params.keyType === 'trial'
      ? Math.max(1, Math.floor(Number(params.promptsLimit ?? 2)))
      : params.promptsLimit ?? null;

  const activatedAt =
    initialStatus === 'active' && params.activatedNow ? toSqliteUtcDateTime(Date.now()) : null;

  const created = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO license_keys
         (key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, source, tx_id, expires_at, activated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        keyCode,
        params.keyType,
        initialStatus,
        resolvedAccountId,
        cleanEmail,
        durationDays,
        promptsLimit,
        params.source || 'admin',
        params.txId ?? null,
        expiresAt,
        activatedAt
      );

    // If Admin explicitly generated & activated a Pro key assigned to an account, activate it immediately
    if (initialStatus === 'active' && resolvedAccountId && params.keyType !== 'trial') {
      const planType: PlanId = params.keyType === 'lifetime' ? 'lifetime' : 'monthly';
      db.prepare(
        `UPDATE accounts
         SET subscription_status = 'pro', plan_type = ?, license_key = ?, plan_expires_at = ?
         WHERE id = ?`
      ).run(planType, keyCode, expiresAt, resolvedAccountId);
      db.prepare(
        `UPDATE users
         SET subscription_status = 'pro', plan_type = ?, license_key = ?
         WHERE account_id = ?`
      ).run(planType, keyCode, resolvedAccountId);
    }

    return db
      .prepare('SELECT * FROM license_keys WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as LicenseKeyRecord;
  })();

  return { ok: true, record: created };
}

/**
 * Brand-new user onboarding: generates ONE unique WORM-TRIAL-XXXXXX key (2 prompts strictly)
 * for an authenticated account that has never claimed a trial key before.
 *
 * Strictly enforces multi-account anti-abuse: if another account on the same device
 * fingerprint or IP address has already claimed a free trial key, blocks generation
 * and logs a high-priority Admin Security & Abuse Alert.
 */
export function generateFreeTrialKeyForAccount(
  accountId: number,
  identity?: { ipAddress?: string; deviceFingerprint?: string }
):
  | {
      ok: true;
      record: LicenseKeyRecord;
      trialKey: string;
      trialPromptsRemaining: number;
    }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'BANNED' | 'ALREADY_CLAIMED' | 'TRIAL_ABUSE_BLOCKED';
      error: string;
      alertId?: number;
    } {
  const acc = db
    .prepare(
      `SELECT id, email, ip_address, registration_ip, last_login_ip, device_fingerprint,
              trial_key, trial_key_claimed, trial_prompts_remaining, is_banned
       FROM accounts WHERE id = ? LIMIT 1`
    )
    .get(accountId) as
    | {
        id: number;
        email: string;
        ip_address: string;
        registration_ip: string;
        last_login_ip: string;
        device_fingerprint: string;
        trial_key: string | null;
        trial_key_claimed: number;
        trial_prompts_remaining: number;
        is_banned: number;
      }
    | undefined;

  if (!acc) {
    return { ok: false, code: 'NOT_FOUND', error: 'Account not found.' };
  }
  if (acc.is_banned) {
    return { ok: false, code: 'BANNED', error: 'This account has been suspended.' };
  }
  if (acc.trial_key_claimed || (acc.trial_key && acc.trial_key.trim())) {
    return {
      ok: false,
      code: 'ALREADY_CLAIMED',
      error: 'A Free Trial Key has already been generated for this account. Upgrade to WormGPT Pro to continue.',
    };
  }

  const effectiveIp = (
    identity?.ipAddress ||
    acc.last_login_ip ||
    acc.ip_address ||
    acc.registration_ip ||
    ''
  ).trim();
  const effectiveFp = (identity?.deviceFingerprint || acc.device_fingerprint || '').trim();

  // Multi-account free trial abuse check across device fingerprint AND IP address
  const hasRealFp = effectiveFp.length >= 6 && effectiveFp !== 'unknown';
  const hasRealIp =
    effectiveIp.length >= 3 &&
    effectiveIp !== 'unknown' &&
    effectiveIp !== '0.0.0.0';

  if (hasRealFp || hasRealIp) {
    const conditions: string[] = [];
    const params: unknown[] = [acc.id];
    if (hasRealFp) {
      conditions.push('device_fingerprint = ?');
      params.push(effectiveFp);
    }
    if (hasRealIp) {
      conditions.push('(ip_address = ? OR registration_ip = ? OR last_login_ip = ?)');
      params.push(effectiveIp, effectiveIp, effectiveIp);
    }

    const priorTrialAcc = db
      .prepare(
        `SELECT id, email, ip_address, registration_ip, last_login_ip, device_fingerprint
         FROM accounts
         WHERE id != ?
           AND (trial_key_claimed = 1 OR (trial_key IS NOT NULL AND trim(trial_key) != ''))
           AND (${conditions.join(' OR ')})
         ORDER BY id ASC
         LIMIT 1`
      )
      .get(...params) as
      | {
          id: number;
          email: string;
          ip_address: string;
          registration_ip: string;
          last_login_ip: string;
          device_fingerprint: string;
        }
      | undefined;

    if (priorTrialAcc) {
      const deviceMatched = hasRealFp && priorTrialAcc.device_fingerprint === effectiveFp;
      const ipMatched =
        hasRealIp &&
        (priorTrialAcc.ip_address === effectiveIp ||
          priorTrialAcc.registration_ip === effectiveIp ||
          priorTrialAcc.last_login_ip === effectiveIp);
      const matchedOn: 'device' | 'ip' | 'both' =
        deviceMatched && ipMatched ? 'both' : deviceMatched ? 'device' : 'ip';

      const info = db
        .prepare(
          `INSERT INTO trial_abuse_alerts
           (original_account_id, original_email, duplicate_account_id, duplicate_email, ip_address, device_fingerprint, matched_on, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
        )
        .run(
          priorTrialAcc.id,
          priorTrialAcc.email,
          acc.id,
          acc.email,
          effectiveIp || 'unknown',
          effectiveFp || 'unknown',
          matchedOn
        );

      try {
        logSecurityEvent({
          eventType: 'DUPLICATE_TRIAL_ABUSE',
          severity: 'critical',
          scope: 'trial_onboarding',
          ipAddress: effectiveIp || 'unknown',
          targetIdentifier: acc.email,
          details: `Duplicate free trial attempt blocked (${matchedOn}). Original: ${priorTrialAcc.email}, Duplicate: ${acc.email}, Device: ${effectiveFp || 'unknown'}`,
        });
      } catch {
        // Non-fatal audit log
      }

      return {
        ok: false,
        code: 'TRIAL_ABUSE_BLOCKED',
        error:
          'Free trial limit already used on this device. Please upgrade to a Pro License Key to continue.',
        alertId: Number(info.lastInsertRowid),
      };
    }
  }

  const trialKey = generateUniqueMasterTrialKey();

  const record = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO license_keys
         (key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, prompts_used, tokens_used, source, activated_at)
         VALUES (?, 'trial', 'active', ?, ?, NULL, 2, 0, 0, 'user_trial', datetime('now'))`
      )
      .run(trialKey, acc.id, acc.email.trim().toLowerCase());

    db.prepare(
      `UPDATE accounts
       SET trial_key = ?,
           trial_key_claimed = 1,
           trial_prompts_remaining = 2,
           ip_address = CASE WHEN ? != '' THEN ? ELSE ip_address END,
           device_fingerprint = CASE WHEN ? != '' THEN ? ELSE device_fingerprint END
       WHERE id = ?`
    ).run(trialKey, effectiveIp, effectiveIp, effectiveFp, effectiveFp, acc.id);

    return db
      .prepare('SELECT * FROM license_keys WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as LicenseKeyRecord;
  })();

  return {
    ok: true,
    record,
    trialKey,
    trialPromptsRemaining: 2,
  };
}

/**
 * Creates a Premium License Key (WORM-PRO-XXXXXX) in 'pending' (Pending Approval) status.
 * Will NOT unlock the chat engine until manually approved/activated by the Super Admin.
 */
export function createPendingPremiumKeyRequest(params: {
  accountId: number | null;
  userEmail: string;
  plan: PlanId;
  source?: string;
  txId?: string | null;
}): { ok: true; record: LicenseKeyRecord; reused: boolean } | { ok: false; error: string } {
  const keyType: LicenseKeyType = params.plan === 'lifetime' ? 'lifetime' : 'monthly';
  const cleanEmail = params.userEmail.trim().toLowerCase();

  // Reuse an existing pending key for this account & plan if one is already awaiting approval
  if (!params.txId && (params.accountId || cleanEmail)) {
    const existingPending = db
      .prepare(
        `SELECT * FROM license_keys
         WHERE status = 'pending' AND key_type = ?
           AND ((? IS NOT NULL AND account_id = ?) OR (? != '' AND LOWER(user_email) = ?))
         ORDER BY id DESC LIMIT 1`
      )
      .get(keyType, params.accountId, params.accountId, cleanEmail, cleanEmail) as
      | LicenseKeyRecord
      | undefined;

    if (existingPending) {
      return { ok: true, record: existingPending, reused: true };
    }
  }

  const created = createLicenseKeyRecord({
    keyType,
    status: 'pending',
    accountId: params.accountId,
    userEmail: cleanEmail,
    source: params.source || 'user_request',
    txId: params.txId ?? null,
    activatedNow: false,
  });

  if (!created.ok) return created;

  if (params.accountId) {
    db.prepare(
      `UPDATE accounts
       SET subscription_status = CASE WHEN subscription_status = 'free' THEN 'pending' ELSE subscription_status END
       WHERE id = ?`
    ).run(params.accountId);
  }

  return { ok: true, record: created.record, reused: false };
}

export function syncLicenseKeyForUserGrant(params: {
  keyCode: string;
  plan: PlanId;
  accountId: number | null;
  userEmail?: string;
  source?: string;
  txId?: string | null;
}): void {
  const clean = params.keyCode.trim().toUpperCase();
  if (!clean) return;
  const keyType: LicenseKeyType = params.plan === 'lifetime' ? 'lifetime' : 'monthly';
  const durationDays = keyType === 'lifetime' ? null : 30;
  const expiresAt =
    durationDays !== null ? toSqliteUtcDateTime(Date.now() + durationDays * 24 * 60 * 60 * 1000) : null;
  const existing = getLicenseKeyByCode(clean);
  if (existing) {
    db.prepare(
      `UPDATE license_keys
       SET status = 'active',
           key_type = ?,
           duration_days = ?,
           expires_at = ?,
           activated_at = COALESCE(activated_at, datetime('now')),
           account_id = COALESCE(?, account_id),
           user_email = CASE WHEN TRIM(?) != '' THEN ? ELSE user_email END
       WHERE id = ?`
    ).run(
      keyType,
      durationDays,
      expiresAt,
      params.accountId,
      params.userEmail || '',
      (params.userEmail || '').trim().toLowerCase(),
      existing.id
    );
    return;
  }

  db.prepare(
    `INSERT OR IGNORE INTO license_keys
     (key_code, key_type, status, account_id, user_email, duration_days, prompts_limit, source, tx_id, expires_at, activated_at)
     VALUES (?, ?, 'active', ?, ?, ?, NULL, ?, ?, ?, datetime('now'))`
  ).run(
    clean,
    keyType,
    params.accountId,
    (params.userEmail || '').trim().toLowerCase(),
    durationDays,
    params.source || 'admin_grant',
    params.txId ?? null,
    expiresAt
  );
}

export function updateLicenseKeyStatus(
  id: number,
  nextStatus: LicenseKeyStatus
): { ok: true; record: LicenseKeyRecord } | { ok: false; error: string } {
  const existing = db.prepare('SELECT * FROM license_keys WHERE id = ?').get(id) as
    | LicenseKeyRecord
    | undefined;
  if (!existing) {
    return { ok: false, error: 'License key not found.' };
  }

  db.transaction(() => {
    let resolvedAccountId = existing.account_id;
    if (!resolvedAccountId && existing.user_email && existing.user_email.trim()) {
      const acc = db
        .prepare('SELECT id FROM accounts WHERE LOWER(email) = LOWER(?) LIMIT 1')
        .get(existing.user_email.trim().toLowerCase()) as { id: number } | undefined;
      if (acc) resolvedAccountId = acc.id;
    }

    if (nextStatus === 'active') {
      // Calculate fresh expiry starting from activation time if transitioning from pending/expired or missing
      let nextExpiresAt = existing.expires_at;
      if (existing.key_type !== 'lifetime' && existing.key_type !== 'trial') {
        const days = existing.duration_days && existing.duration_days > 0 ? existing.duration_days : 30;
        if (existing.status === 'pending' || !nextExpiresAt || isLicenseKeyExpired(nextExpiresAt)) {
          nextExpiresAt = toSqliteUtcDateTime(Date.now() + days * 24 * 60 * 60 * 1000);
        }
      }

      db.prepare(
        `UPDATE license_keys
         SET status = 'active',
             account_id = COALESCE(?, account_id),
             expires_at = ?,
             activated_at = COALESCE(activated_at, datetime('now'))
         WHERE id = ?`
      ).run(resolvedAccountId, nextExpiresAt, id);

      if (resolvedAccountId && existing.key_type !== 'trial') {
        const planType: PlanId = existing.key_type === 'lifetime' ? 'lifetime' : 'monthly';
        db.prepare(
          `UPDATE accounts
           SET subscription_status = 'pro', plan_type = ?, license_key = ?, plan_expires_at = ?
           WHERE id = ?`
        ).run(planType, existing.key_code, nextExpiresAt, resolvedAccountId);
        db.prepare(
          `UPDATE users
           SET subscription_status = 'pro', plan_type = ?, license_key = ?
           WHERE account_id = ?`
        ).run(planType, existing.key_code, resolvedAccountId);
      }

      // Also mark any linked pending crypto payment order as approved
      db.prepare(
        `UPDATE payments
         SET status = 'approved',
             admin_note = CASE WHEN admin_note = '' THEN 'Activated via Premium Keys & Approvals' ELSE admin_note END,
             reviewed_at = COALESCE(reviewed_at, datetime('now')),
             updated_at = datetime('now')
         WHERE UPPER(license_key) = UPPER(?) AND status IN ('pending', 'verifying')`
      ).run(existing.key_code);
    } else {
      db.prepare('UPDATE license_keys SET status = ? WHERE id = ?').run(nextStatus, id);

      if (nextStatus === 'revoked' || nextStatus === 'expired' || nextStatus === 'pending') {
        const fallbackStatus = nextStatus === 'pending' ? 'pending' : 'free';
        db.prepare(
          `UPDATE accounts
           SET subscription_status = ?, plan_type = 'none', license_key = NULL
           WHERE UPPER(license_key) = UPPER(?)`
        ).run(fallbackStatus, existing.key_code);
        db.prepare(
          `UPDATE users
           SET subscription_status = ?, plan_type = 'none', license_key = NULL
           WHERE UPPER(license_key) = UPPER(?)`
        ).run(fallbackStatus, existing.key_code);
      }
    }
  })();

  const updated = db.prepare('SELECT * FROM license_keys WHERE id = ?').get(id) as LicenseKeyRecord;
  return { ok: true, record: updated };
}

export function deleteLicenseKeyById(id: number): boolean {
  const existing = db.prepare('SELECT * FROM license_keys WHERE id = ?').get(id) as
    | LicenseKeyRecord
    | undefined;
  if (!existing) return false;

  db.transaction(() => {
    db.prepare(
      `UPDATE accounts
       SET subscription_status = 'free', plan_type = 'none', license_key = NULL
       WHERE UPPER(license_key) = UPPER(?)`
    ).run(existing.key_code);
    db.prepare(
      `UPDATE users
       SET subscription_status = 'free', plan_type = 'none', license_key = NULL
       WHERE UPPER(license_key) = UPPER(?)`
    ).run(existing.key_code);
    db.prepare('DELETE FROM license_keys WHERE id = ?').run(id);
  })();
  return true;
}

export function resolveValidLicenseForAccess(
  keyCode: string | null | undefined
): LicenseKeyRecord | null {
  if (!keyCode || !keyCode.trim()) return null;
  const rec = getLicenseKeyByCode(keyCode);
  if (!rec) return null;
  if (rec.status !== 'active') return null;
  if (isLicenseKeyExpired(rec.expires_at)) {
    db.prepare("UPDATE license_keys SET status = 'expired' WHERE id = ?").run(rec.id);
    return null;
  }
  if (rec.prompts_limit !== null && rec.prompts_used >= rec.prompts_limit) {
    return null;
  }
  return rec;
}

export function activateMasterLicenseKey(params: {
  rawKey: string;
  ipAddress: string;
  deviceFingerprint: string;
  accountId: number | null;
  accountEmail?: string;
}):
  | {
      ok: true;
      record: LicenseKeyRecord;
      planType: PlanId;
    }
  | { ok: false; error: string } {
  const clean = params.rawKey.trim().toUpperCase();
  if (clean.length < 6) {
    return { ok: false, error: 'Enter a valid WormGPT license key.' };
  }

  let rec = getLicenseKeyByCode(clean);

  // Also allow activating a valid trial key issued to an account if entered manually
  if (!rec) {
    const trialAccount = db
      .prepare(
        `SELECT id, email, trial_key, trial_prompts_remaining, is_banned
         FROM accounts
         WHERE UPPER(trial_key) = UPPER(?) LIMIT 1`
      )
      .get(clean) as
      | {
          id: number;
          email: string;
          trial_key: string;
          trial_prompts_remaining: number;
          is_banned: number;
        }
      | undefined;

    if (trialAccount) {
      if (trialAccount.is_banned) {
        return { ok: false, error: 'This key belongs to a suspended account.' };
      }
      if ((trialAccount.trial_prompts_remaining ?? 0) <= 0) {
        return {
          ok: false,
          error: 'This Free Trial Key has 0 / 2 prompts left. Upgrade to WormGPT Pro to continue.',
        };
      }
      const created = createLicenseKeyRecord({
        keyType: 'trial',
        status: 'active',
        promptsLimit: 2,
        accountId: trialAccount.id,
        userEmail: trialAccount.email,
        customKey: trialAccount.trial_key,
        source: 'user_trial',
        activatedNow: true,
      });
      if (created.ok) {
        const usedAlready = Math.max(0, 2 - Math.min(2, trialAccount.trial_prompts_remaining));
        if (usedAlready > 0) {
          db.prepare('UPDATE license_keys SET prompts_used = ? WHERE id = ?').run(
            usedAlready,
            created.record.id
          );
          created.record.prompts_used = usedAlready;
        }
        rec = created.record;
      }
    }
  }

  if (!rec) {
    return { ok: false, error: 'Invalid license key. Check the key and try again.' };
  }
  if (rec.status === 'pending') {
    return {
      ok: false,
      error:
        'This Premium License Key is Pending Admin Approval. Once activated by the Admin, it will immediately unlock full access.',
    };
  }
  if (rec.status === 'revoked') {
    return { ok: false, error: 'This license key has been revoked by an administrator.' };
  }
  if (rec.status === 'expired' || isLicenseKeyExpired(rec.expires_at)) {
    db.prepare("UPDATE license_keys SET status = 'expired' WHERE id = ?").run(rec.id);
    return { ok: false, error: 'This license key has expired. Purchase a new plan to continue.' };
  }
  if (rec.prompts_limit !== null && rec.prompts_used >= rec.prompts_limit) {
    return {
      ok: false,
      error: 'This trial key has used all 2 free prompts (0 / 2 left). Upgrade to WormGPT Pro to continue.',
    };
  }

  const planType: PlanId = rec.key_type === 'lifetime' ? 'lifetime' : 'monthly';
  const emailToStore = (params.accountEmail || rec.user_email || '').trim().toLowerCase();

  db.transaction(() => {
    db.prepare(
      `UPDATE license_keys
       SET activated_at = COALESCE(activated_at, datetime('now')),
           account_id = COALESCE(?, account_id),
           user_email = CASE WHEN TRIM(?) != '' THEN ? ELSE user_email END
       WHERE id = ?`
    ).run(params.accountId, emailToStore, emailToStore, rec!.id);

    if (rec!.key_type !== 'trial') {
      if (params.accountId) {
        db.prepare(
          `UPDATE accounts
           SET subscription_status = 'pro', plan_type = ?, license_key = ?, plan_expires_at = ?
           WHERE id = ?`
        ).run(planType, rec!.key_code, rec!.expires_at, params.accountId);
      }
      db.prepare(
        `UPDATE users
         SET subscription_status = 'pro', plan_type = ?, license_key = ?, last_active_at = datetime('now')
         WHERE device_fingerprint = ? OR (account_id IS NOT NULL AND account_id = ?)`
      ).run(planType, rec!.key_code, params.deviceFingerprint, params.accountId ?? -1);
    }
  })();

  const refreshed = db.prepare('SELECT * FROM license_keys WHERE id = ?').get(rec.id) as LicenseKeyRecord;
  return { ok: true, record: refreshed, planType };
}

export function recordLicenseKeyUsage(keyCode: string | null | undefined, estimatedTokens: number): void {
  if (!keyCode || !keyCode.trim()) return;
  const safeTokens = Math.max(0, Math.floor(Number(estimatedTokens) || 0));
  db.prepare(
    `UPDATE license_keys
     SET prompts_used = prompts_used + 1,
         tokens_used = tokens_used + ?
     WHERE UPPER(key_code) = UPPER(?)`
  ).run(safeTokens, keyCode.trim());
}

// =============================================================================
// Automatic Crypto Payment Watch Sessions (Generates Pending Premium Keys)
// =============================================================================
interface PaymentWatchRow {
  watch_id: string;
  account_id: number | null;
  account_email: string;
  ip_address: string;
  device_fingerprint: string;
  plan: PlanId;
  coin: CoinCode;
  amount_usd: number;
  wallet_address: string;
  status: 'waiting' | 'confirmed' | 'expired';
  tx_id: string | null;
  license_key: string | null;
  started_at_ms: number;
  expires_at: string;
}

export function createPaymentWatch(params: {
  accountId: number | null;
  accountEmail: string;
  ipAddress: string;
  deviceFingerprint: string;
  plan: PlanId;
  coin: CoinCode;
  amountUsd: number;
  walletAddress: string;
}): PaymentWatchStatus {
  const watchId = `PW-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const nowMs = Date.now();
  const expiresMs = nowMs + 45 * 60 * 1000;
  const expiresAt = toSqliteUtcDateTime(expiresMs);

  db.prepare(
    `INSERT INTO payment_watches
     (watch_id, account_id, account_email, ip_address, device_fingerprint, plan, coin, amount_usd, wallet_address, status, started_at_ms, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?)`
  ).run(
    watchId,
    params.accountId,
    params.accountEmail.trim().toLowerCase(),
    params.ipAddress,
    params.deviceFingerprint,
    params.plan,
    params.coin,
    params.amountUsd,
    params.walletAddress.trim(),
    nowMs,
    expiresAt
  );

  return {
    watchId,
    status: 'waiting',
    plan: params.plan,
    coin: params.coin,
    amountUsd: params.amountUsd,
    walletAddress: params.walletAddress.trim(),
    confirmations: 0,
    licenseKey: null,
    licenseStatus: null,
    txId: null,
    expiresAt,
    checkedAt: new Date().toISOString(),
  };
}

export function getPaymentWatchRow(watchId: string): PaymentWatchRow | null {
  const row = db
    .prepare('SELECT * FROM payment_watches WHERE watch_id = ? LIMIT 1')
    .get(watchId.trim()) as PaymentWatchRow | undefined;
  return row ?? null;
}

export function getClaimedBlockchainTxIds(): Set<string> {
  const set = new Set<string>();
  const pRows = db
    .prepare("SELECT tx_id FROM payments WHERE tx_id IS NOT NULL AND TRIM(tx_id) != ''")
    .all() as Array<{ tx_id: string }>;
  for (const r of pRows) set.add(r.tx_id.trim());

  const kRows = db
    .prepare("SELECT tx_id FROM license_keys WHERE tx_id IS NOT NULL AND TRIM(tx_id) != ''")
    .all() as Array<{ tx_id: string }>;
  for (const r of kRows) set.add(r.tx_id.trim());

  const wRows = db
    .prepare("SELECT tx_id FROM payment_watches WHERE tx_id IS NOT NULL AND TRIM(tx_id) != ''")
    .all() as Array<{ tx_id: string }>;
  for (const r of wRows) set.add(r.tx_id.trim());

  return set;
}

export function markPaymentWatchExpired(watchId: string): void {
  db.prepare(
    "UPDATE payment_watches SET status = 'expired', updated_at = datetime('now') WHERE watch_id = ? AND status = 'waiting'"
  ).run(watchId);
}

/**
 * When 1 blockchain confirmation is detected, generates a unique WORM-PRO-XXXXXX key
 * in 'pending' (Pending Admin Approval) status so the Admin has manual activation control.
 */
export function confirmPaymentWatchAndIssueKey(params: {
  watchId: string;
  txId: string;
}): PaymentWatchStatus | null {
  const row = getPaymentWatchRow(params.watchId);
  if (!row) return null;
  if (row.status === 'confirmed' && row.license_key) {
    const existingLic = getLicenseKeyByCode(row.license_key);
    return {
      watchId: row.watch_id,
      status: 'confirmed',
      plan: row.plan,
      coin: row.coin,
      amountUsd: row.amount_usd,
      walletAddress: row.wallet_address,
      confirmations: 1,
      licenseKey: row.license_key,
      licenseStatus: existingLic?.status ?? 'pending',
      txId: row.tx_id,
      expiresAt: row.expires_at,
      checkedAt: new Date().toISOString(),
    };
  }

  let issuedKey = '';
  const keyType: LicenseKeyType = row.plan === 'lifetime' ? 'lifetime' : 'monthly';
  const orderCode = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  db.transaction(() => {
    const created = createLicenseKeyRecord({
      keyType,
      status: 'pending',
      accountId: row.account_id,
      userEmail: row.account_email,
      source: 'crypto_payment',
      txId: params.txId,
      activatedNow: false,
    });
    if (!created.ok) {
      throw new Error(created.error);
    }
    issuedKey = created.record.key_code;

    db.prepare(
      `UPDATE payment_watches
       SET status = 'confirmed', tx_id = ?, license_key = ?, updated_at = datetime('now')
       WHERE watch_id = ?`
    ).run(params.txId, issuedKey, row.watch_id);

    // Record in payments ledger as 'pending' until Admin clicks Activate/Approve
    db.prepare(
      `INSERT INTO payments
       (order_code, user_id, account_id, ip_address, device_fingerprint, plan, amount_usd, coin, wallet_address, tx_id, status, admin_note, license_key)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '1 blockchain confirmation detected — Premium Key awaiting Admin activation', ?)`
    ).run(
      orderCode,
      row.account_id,
      row.ip_address,
      row.device_fingerprint,
      row.plan,
      row.amount_usd,
      row.coin,
      row.wallet_address,
      params.txId,
      issuedKey
    );

    if (row.account_id) {
      db.prepare(
        `UPDATE accounts
         SET subscription_status = CASE WHEN subscription_status = 'free' THEN 'pending' ELSE subscription_status END
         WHERE id = ?`
      ).run(row.account_id);
    }
  })();

  return {
    watchId: row.watch_id,
    status: 'confirmed',
    plan: row.plan,
    coin: row.coin,
    amountUsd: row.amount_usd,
    walletAddress: row.wallet_address,
    confirmations: 1,
    licenseKey: issuedKey,
    licenseStatus: 'pending',
    txId: params.txId,
    expiresAt: row.expires_at,
    checkedAt: new Date().toISOString(),
  };
}

// =============================================================================
// User "My Orders" & Subscription Summary
// =============================================================================
function formatOrderPlanLabel(keyType: LicenseKeyType, durationDays: number | null): string {
  if (keyType === 'lifetime') return 'Lifetime Pro';
  if (keyType === 'monthly') return '1-Month Pro';
  if (keyType === 'trial') return 'Free Trial (2 Prompts)';
  if (durationDays && durationDays > 0) return `Pro (${durationDays} Days)`;
  return 'Pro License';
}

export function getUserOrdersSummary(accountId: number): UserOrdersSummary | null {
  const acc = db
    .prepare(
      `SELECT id, email, subscription_status, plan_type, plan_expires_at, license_key,
              trial_key, trial_key_claimed, trial_prompts_remaining
       FROM accounts WHERE id = ? LIMIT 1`
    )
    .get(accountId) as
    | {
        id: number;
        email: string;
        subscription_status: 'free' | 'pending' | 'pro';
        plan_type: 'monthly' | 'lifetime' | 'none';
        plan_expires_at: string | null;
        license_key: string | null;
        trial_key: string | null;
        trial_key_claimed: number;
        trial_prompts_remaining: number;
      }
    | undefined;

  if (!acc) return null;

  const keyRows = db
    .prepare(
      `SELECT * FROM license_keys
       WHERE account_id = ? OR lower(user_email) = lower(?)
       ORDER BY id DESC`
    )
    .all(acc.id, acc.email) as LicenseKeyRecord[];

  const paymentRows = db
    .prepare(
      `SELECT id, plan, amount_usd, coin, status, license_key, created_at
       FROM payments
       WHERE account_id = ?
       ORDER BY id DESC`
    )
    .all(acc.id) as Array<{
    id: number;
    plan: PlanId;
    amount_usd: number;
    coin: CoinCode;
    status: string;
    license_key: string | null;
    created_at: string;
  }>;

  const paymentByKey = new Map<string, (typeof paymentRows)[number]>();
  for (const p of paymentRows) {
    if (p.license_key) {
      paymentByKey.set(p.license_key.toUpperCase(), p);
    }
  }

  const orders: UserOrderItem[] = keyRows.map((k) => {
    const expiredNow =
      k.status === 'active' &&
      ((k.expires_at && isLicenseKeyExpired(k.expires_at)) ||
        (k.key_type === 'trial' && k.prompts_limit !== null && k.prompts_used >= k.prompts_limit));
    const effectiveStatus: 'active' | 'pending' | 'expired' | 'revoked' = expiredNow
      ? 'expired'
      : k.status;
    const matchedPayment = paymentByKey.get(k.key_code.toUpperCase());
    const promptsRemaining =
      k.prompts_limit !== null ? Math.max(0, k.prompts_limit - k.prompts_used) : null;

    return {
      id: `key-${k.id}`,
      planLabel: formatOrderPlanLabel(k.key_type, k.duration_days),
      keyType: k.key_type,
      licenseKey: k.key_code,
      status: effectiveStatus,
      promptsUsed: k.prompts_used,
      promptsLimit: k.prompts_limit,
      promptsRemaining,
      expiresAt: k.expires_at,
      createdAt: k.created_at,
      source: k.source,
      amountUsd: matchedPayment ? matchedPayment.amount_usd : null,
      coin: matchedPayment ? matchedPayment.coin : null,
    };
  });

  // Include any legacy payment orders that don't have a license_keys row yet
  for (const p of paymentRows) {
    if (p.license_key && keyRows.some((k) => k.key_code.toUpperCase() === p.license_key?.toUpperCase())) {
      continue;
    }
    const statusMap: 'active' | 'pending' | 'expired' | 'revoked' =
      p.status === 'approved' || p.status === 'completed'
        ? 'active'
        : p.status === 'rejected'
        ? 'revoked'
        : 'pending';
    orders.push({
      id: `pay-${p.id}`,
      planLabel: p.plan === 'lifetime' ? 'Lifetime Pro' : '1-Month Pro',
      keyType: p.plan,
      licenseKey: p.license_key,
      status: statusMap,
      promptsUsed: 0,
      promptsLimit: null,
      promptsRemaining: null,
      expiresAt: null,
      createdAt: p.created_at,
      source: 'crypto_payment',
      amountUsd: p.amount_usd,
      coin: p.coin,
    });
  }

  // Pick the highest-priority summary order: Active Pro > Pending Pro > Active Trial > Most recent
  const activeProOrder = orders.find((o) => o.keyType !== 'trial' && o.status === 'active');
  const pendingProOrder = orders.find((o) => o.keyType !== 'trial' && o.status === 'pending');
  const activeTrialOrder = orders.find((o) => o.keyType === 'trial' && o.status === 'active');
  const primary = activeProOrder ?? pendingProOrder ?? activeTrialOrder ?? orders[0] ?? null;

  const currentPlanLabel = primary
    ? primary.planLabel
    : acc.subscription_status === 'pro'
    ? acc.plan_type === 'lifetime'
      ? 'Lifetime Pro'
      : '1-Month Pro'
    : 'Free Account (No Active Plan)';

  const subscriptionStatus: 'free' | 'pending' | 'pro' = activeProOrder
    ? 'pro'
    : pendingProOrder
    ? 'pending'
    : acc.subscription_status;

  return {
    currentPlanLabel,
    subscriptionStatus,
    activeOrPendingKey: primary?.licenseKey ?? acc.license_key ?? acc.trial_key ?? null,
    activeOrPendingStatus: primary ? primary.status : 'none',
    remainingPrompts: primary
      ? primary.promptsRemaining
      : acc.trial_key_claimed
      ? Math.max(0, Number(acc.trial_prompts_remaining ?? 0))
      : null,
    expiresAt: primary?.expiresAt ?? acc.plan_expires_at ?? null,
    orders,
  };
}

// =============================================================================
// Admin Abuse & Duplicate Account Alerts Feed
// =============================================================================
export function listTrialAbuseAlerts(): TrialAbuseAlert[] {
  return db
    .prepare(
      `SELECT * FROM trial_abuse_alerts
       ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC
       LIMIT 200`
    )
    .all() as TrialAbuseAlert[];
}

export function countOpenTrialAbuseAlerts(): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM trial_abuse_alerts WHERE status = 'open'`)
    .get() as { c: number } | undefined;
  return row?.c ?? 0;
}

export function handleTrialAbuseAlertAction(
  alertId: number,
  action: 'ban_user' | 'block_device' | 'dismiss'
): { ok: true; alert: TrialAbuseAlert } | { ok: false; error: string } {
  const alert = db
    .prepare('SELECT * FROM trial_abuse_alerts WHERE id = ? LIMIT 1')
    .get(alertId) as TrialAbuseAlert | undefined;

  if (!alert) {
    return { ok: false, error: 'Abuse alert not found.' };
  }

  db.transaction(() => {
    if (action === 'ban_user') {
      if (alert.duplicate_account_id) {
        db.prepare('UPDATE accounts SET is_banned = 1 WHERE id = ?').run(alert.duplicate_account_id);
        db.prepare('UPDATE users SET is_banned = 1 WHERE account_id = ?').run(alert.duplicate_account_id);
        deleteUserSessionsByAccountId(alert.duplicate_account_id);
      } else if (alert.duplicate_email) {
        const dupAcc = db
          .prepare('SELECT id FROM accounts WHERE lower(email) = lower(?) LIMIT 1')
          .get(alert.duplicate_email) as { id: number } | undefined;
        if (dupAcc) {
          db.prepare('UPDATE accounts SET is_banned = 1 WHERE id = ?').run(dupAcc.id);
          db.prepare('UPDATE users SET is_banned = 1 WHERE account_id = ?').run(dupAcc.id);
          deleteUserSessionsByAccountId(dupAcc.id);
        }
      }
      db.prepare(
        `UPDATE trial_abuse_alerts
         SET status = 'banned', action_taken = 'Banned duplicate user account', resolved_at = datetime('now')
         WHERE id = ?`
      ).run(alert.id);
    } else if (action === 'block_device') {
      const fp = (alert.device_fingerprint || '').trim();
      const ip = (alert.ip_address || '').trim();

      if (fp && fp !== 'unknown') {
        const affectedAccs = db
          .prepare('SELECT id FROM accounts WHERE device_fingerprint = ?')
          .all(fp) as Array<{ id: number }>;
        db.prepare('UPDATE accounts SET is_banned = 1 WHERE device_fingerprint = ?').run(fp);
        db.prepare('UPDATE users SET is_banned = 1 WHERE device_fingerprint = ?').run(fp);
        for (const row of affectedAccs) {
          deleteUserSessionsByAccountId(row.id);
        }
      }
      if (alert.duplicate_account_id) {
        db.prepare('UPDATE accounts SET is_banned = 1 WHERE id = ?').run(alert.duplicate_account_id);
        db.prepare('UPDATE users SET is_banned = 1 WHERE account_id = ?').run(alert.duplicate_account_id);
        deleteUserSessionsByAccountId(alert.duplicate_account_id);
      }
      if (ip && ip !== 'unknown' && ip !== '0.0.0.0') {
        db.prepare('UPDATE users SET is_banned = 1 WHERE ip_address = ?').run(ip);
        try {
          blockIpPermanently(
            ip,
            `Blocked via Duplicate Trial Abuse Alert #${alert.id} (${alert.duplicate_email})`
          );
        } catch {
          // Non-fatal if already blocked
        }
      }

      db.prepare(
        `UPDATE trial_abuse_alerts
         SET status = 'blocked', action_taken = 'Blocked device fingerprint & IP address', resolved_at = datetime('now')
         WHERE id = ?`
      ).run(alert.id);
    } else {
      db.prepare(
        `UPDATE trial_abuse_alerts
         SET status = 'dismissed', action_taken = 'Dismissed by Admin', resolved_at = datetime('now')
         WHERE id = ?`
      ).run(alert.id);
    }
  })();

  const updated = db
    .prepare('SELECT * FROM trial_abuse_alerts WHERE id = ?')
    .get(alert.id) as TrialAbuseAlert;
  return { ok: true, alert: updated };
}

