import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  formatLockDuration,
  validateIpAddressInput,
  type AuthShieldScope,
} from './src/shared/bruteForcePolicy.ts';
import {
  evaluateAccountChatAccess,
  extractClientIp,
  isCoinCode,
  isPlanId,
  normalizeTelegramUsername,
  validateEmail,
  validateTelegramUsername,
  validateTxId,
} from './src/shared/cryptoHelpers.ts';
import type { LicenseKeyStatus, LicenseKeyType, PlanId, SessionInfo } from './src/shared/types.ts';
import {
  getActiveProviderSummary,
  MAX_RESPONSE_TOKENS,
  sanitizeUserFacingEngineError,
  streamAiResponse,
  type IncomingMessage,
} from './server/ai.ts';
import {
  activateMasterLicenseKey,
  confirmPaymentWatchAndIssueKey,
  createLicenseKeyRecord,
  createPaymentWatch,
  createPendingPremiumKeyRequest,
  deleteLicenseKeyById,
  generateFreeTrialKeyForAccount,
  getClaimedBlockchainTxIds,
  getLatestPendingLicenseForAccount,
  getLicenseKeyByCode,
  getPaymentWatchRow,
  getUserOrdersSummary,
  handleTrialAbuseAlertAction,
  listLicenseKeys,
  listTrialAbuseAlerts,
  markPaymentWatchExpired,
  recordLicenseKeyUsage,
  resolveValidLicenseForAccess,
  syncLicenseKeyForUserGrant,
  updateLicenseKeyStatus,
} from './server/licenseDb.ts';
import {
  getAdminApiKeysState,
  testProviderConnection,
  updateAdminApiKeys,
} from './server/apiKeyVault.ts';
import { checkTronGridForUsdtPayment } from './server/tronVerifier.ts';
import {
  changeAdminPassword,
  claimInitialAdminPassword,
  clearAdminSessionCookie,
  clearUserSessionCookie,
  getAdminAuthState,
  getAdminSessionIdentity,
  getAuthenticatedUserAccount,
  hashPassword,
  issueAdminSessionCookie,
  issueUserSessionCookie,
  requireAdminAuth,
  requireStaffAuth,
  verifyAdminPassword,
  verifyCsrfHeader,
  verifyScryptHash,
} from './server/auth.ts';
import {
  activateLicenseForClient,
  appendSupportMessage,
  blockIpPermanently,
  checkBruteForceShield,
  clearAiChatLogsByIdentity,
  clearAllActiveLockouts,
  clearSecurityEvents,
  consumeAccountTrialPrompt,
  createAccount,
  createAiChatLog,
  createPaymentOrder,
  createSubAdmin,
  createSupportChatSession,
  deleteAiChatLogEntry,
  deleteSubAdmin,
  findAccountByEmail,
  findRelatedUsers,
  findSubAdminByUsername,
  findUserByLicenseKey,
  getAdminOverview,
  getAdminSettings,
  getAiChatLogsByIdentity,
  getMyTrackedOrders,
  getPublicSettings,
  getSecurityShieldSummary,
  getSupportSessionWithMessages,
  isPaymentStatus,
  listAiChatLogUsers,
  listPayments,
  listSubAdmins,
  listSupportSessions,
  listTrackedUsers,
  logSecurityEvent,
  performUserAdminAction,
  recordAccountLogin,
  recordAuthFailure,
  recordAuthSuccess,
  recordSubAdminLogin,
  resetSubAdminPassword,
  reviewPaymentOrder,
  toAuthUser,
  toPublicTrackedOrder,
  toggleSubAdminActive,
  trackOrderByQuery,
  unblockIpPermanently,
  unlockBruteForceBucket,
  updateAdminSettings,
  updatePaymentOrderStatus,
  updateSupportSessionStatus,
  upsertUserVisit,
} from './server/db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// Security Hardening Headers & Optional Strict CORS Allowlist (Windows VPS / Custom Domain safe)
const ALLOWED_CORS_ORIGINS = new Set(
  (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o && o !== '*')
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
  if (reqOrigin && ALLOWED_CORS_ORIGINS.has(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, X-Requested-With, X-Device-Fingerprint, X-License-Key'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

function enforceBruteForceShield(
  req: express.Request,
  res: express.Response,
  scope: AuthShieldScope,
  ipAddress: string,
  target?: string
): boolean {
  const verdict = checkBruteForceShield(scope, ipAddress, target);
  if (verdict.allowed) return true;
  if (verdict.code === 'IP_BLOCKED') {
    logSecurityEvent({
      eventType: 'IP_BLOCKED_ATTEMPT',
      severity: 'critical',
      scope,
      ipAddress,
      targetIdentifier: target,
      userAgent: String(req.headers['user-agent'] || ''),
      details: 'Blocked IP attempted protected endpoint',
    });
    res.status(403).json({
      error: 'IP_BLOCKED',
      retryAfterSeconds: verdict.retryAfterSeconds,
      message: verdict.message,
    });
    return false;
  }
  res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
  res.status(429).json({
    error: 'BRUTE_FORCE_LOCKED',
    retryAfterSeconds: verdict.retryAfterSeconds,
    lockedUntil: verdict.lockedUntil,
    message: verdict.message,
  });
  return false;
}

function getRequestIdentity(req: express.Request, bodyFp?: string) {
  const ipAddress = extractClientIp(
    req.headers as Record<string, string | string[] | undefined>,
    req.socket.remoteAddress
  );
  const rawFp =
    bodyFp ||
    (typeof req.query.fp === 'string' ? req.query.fp : '') ||
    (typeof req.headers['x-device-fingerprint'] === 'string'
      ? req.headers['x-device-fingerprint']
      : '');
  const deviceFingerprint = rawFp.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'unknown_device';
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
  return { ipAddress, deviceFingerprint, userAgent };
}

// =============================================================================
// User Account Auth (Sign Up / Sign In / Sign Out)
// =============================================================================
app.post('/api/auth/signup', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const body = req.body as {
    name?: string;
    email?: string;
    telegram?: string;
    telegramUsername?: string;
    password?: string;
    deviceFingerprint?: string;
  };
  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );

  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const rawTelegram = String(body.telegram ?? body.telegramUsername ?? '').trim();
  const telegramUsername = normalizeTelegramUsername(rawTelegram);
  const password = String(body.password || '');

  if (!enforceBruteForceShield(req, res, 'user_signup', ipAddress, email)) {
    return;
  }

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'INVALID_NAME', message: 'Enter your username (2–80 characters).' });
    return;
  }
  if (!validateEmail(email)) {
    res.status(400).json({ error: 'INVALID_EMAIL', message: 'Enter a valid email address.' });
    return;
  }
  if (!validateTelegramUsername(rawTelegram)) {
    res.status(400).json({
      error: 'INVALID_TELEGRAM',
      message: 'Enter a valid Telegram username (e.g. @yourhandle, 3–32 letters/numbers/underscores).',
    });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'WEAK_PASSWORD', message: 'Password must be at least 6 characters.' });
    return;
  }

  if (findAccountByEmail(email)) {
    recordAuthFailure({
      scope: 'user_signup',
      ipAddress,
      target: email,
      userAgent,
      reason: 'Duplicate signup email attempt',
    });
    res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const { account, trialAbuseBlocked } = createAccount({
    name,
    email,
    telegramUsername,
    passwordHash,
    ipAddress,
    deviceFingerprint,
    userAgent,
  });

  recordAuthSuccess({ scope: 'user_signup', ipAddress, target: email, userAgent });
  issueUserSessionCookie(res, account.id, req);
  const authUser = toAuthUser(account);
  res.status(201).json({
    ok: true,
    account: authUser,
    trialKey: authUser.trialKey,
    trialPromptsRemaining: authUser.trialPromptsRemaining,
    trialAbuseBlocked,
  });
});

app.post('/api/auth/login', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const body = req.body as {
    email?: string;
    password?: string;
    deviceFingerprint?: string;
  };
  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );

  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!enforceBruteForceShield(req, res, 'user_login', ipAddress, email)) {
    return;
  }

  const account = findAccountByEmail(email);
  if (!account || !verifyScryptHash(password, account.password_hash)) {
    const fail = recordAuthFailure({
      scope: 'user_login',
      ipAddress,
      target: email,
      userAgent,
      reason: 'Invalid user credentials',
    });
    if (fail.locked) {
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      res.status(429).json({
        error: 'BRUTE_FORCE_LOCKED',
        retryAfterSeconds: fail.retryAfterSeconds,
        lockedUntil: fail.lockedUntil,
        message: `Too many failed sign-in attempts. Locked for ${formatLockDuration(fail.retryAfterSeconds)}.`,
      });
      return;
    }
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      remainingAttempts: fail.remainingBeforeLock,
      message:
        fail.remainingBeforeLock <= 2
          ? `Invalid email or password. (${fail.remainingBeforeLock} attempt${fail.remainingBeforeLock === 1 ? '' : 's'} remaining before lockout)`
          : 'Invalid email or password.',
    });
    return;
  }

  if (account.is_banned) {
    res.status(403).json({ error: 'ACCOUNT_BANNED', message: 'This account has been suspended.' });
    return;
  }

  recordAuthSuccess({ scope: 'user_login', ipAddress, target: email, userAgent });
  const synced = recordAccountLogin(account.id, ipAddress, deviceFingerprint, userAgent);
  issueUserSessionCookie(res, synced.id, req);
  res.json({ ok: true, account: toAuthUser(synced) });
});

app.post('/api/auth/logout', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  clearUserSessionCookie(req, res);
  res.json({ ok: true });
});

// =============================================================================
// Public Session & Trial Status
// =============================================================================
app.get('/api/session', (req, res) => {
  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(req);
  const account = getAuthenticatedUserAccount(req);
  const licenseHeader =
    typeof req.headers['x-license-key'] === 'string' ? req.headers['x-license-key'].trim() : '';

  if (deviceFingerprint !== 'unknown_device') {
    upsertUserVisit(ipAddress, deviceFingerprint, userAgent, account?.id ?? null);
  }

  const related = findRelatedUsers(ipAddress, deviceFingerprint, account?.id ?? null);
  if (account) {
    related.push({
      id: 0,
      account_id: account.id,
      account_name: account.name,
      account_email: account.email,
      ip_address: account.ip_address,
      device_fingerprint: account.device_fingerprint,
      user_agent: '',
      prompts_used: 0,
      last_prompt_text: '',
      first_seen_at: account.created_at,
      last_active_at: account.last_login_at,
      subscription_status: account.subscription_status,
      plan_type: account.plan_type,
      license_key: account.license_key,
      is_banned: account.is_banned,
    });
  }

  const publicSettings = getPublicSettings();
  const suppliedLicense = licenseHeader ? findUserByLicenseKey(licenseHeader) : null;
  const decision = evaluateAccountChatAccess({
    account,
    relatedRecords: related,
    suppliedLicenseRecord: suppliedLicense,
  });

  const proRecord =
    related.find((r) => r.subscription_status === 'pro' && r.license_key) ??
    related.find((r) => r.subscription_status === 'pro') ??
    (suppliedLicense && suppliedLicense.subscription_status === 'pro' ? suppliedLicense : null);

  const hasPending = related.some((r) => r.subscription_status === 'pending');

  // Check active Pro/manual license first, then fall back to user's claimed trial key if active
  const candidateLicenseKey =
    licenseHeader || account?.license_key || account?.trial_key || '';
  const activeLicenseRec = resolveValidLicenseForAccess(candidateLicenseKey);
  const isBanned = !decision.allowed && decision.code === 'BANNED';
  const engineUnlocked = Boolean(!isBanned && activeLicenseRec);
  const effectivePro = Boolean(
    engineUnlocked && activeLicenseRec && activeLicenseRec.key_type !== 'trial'
  );
  const effectivePlanType: PlanId | 'none' = effectivePro
    ? activeLicenseRec?.key_type === 'lifetime'
      ? 'lifetime'
      : 'monthly'
    : 'none';

  const pendingLicenseRec = account
    ? getLatestPendingLicenseForAccount(account.id, account.email)
    : null;

  const subscriptionStatus = effectivePro
    ? 'pro'
    : hasPending || Boolean(pendingLicenseRec)
    ? 'pending'
    : 'free';

  const maxPromptsUsed = related.reduce((m, r) => Math.max(m, Number(r.prompts_used) || 0), 0);
  const trialKeyClaimed = Boolean(
    account && (account.trial_key_claimed || (account.trial_key && account.trial_key.trim()))
  );

  let trialPromptsRemaining = 0;
  if (activeLicenseRec && activeLicenseRec.key_type === 'trial' && activeLicenseRec.prompts_limit !== null) {
    trialPromptsRemaining = Math.max(0, activeLicenseRec.prompts_limit - activeLicenseRec.prompts_used);
  } else if (account?.trial_key) {
    const trialRec = getLicenseKeyByCode(account.trial_key);
    if (trialRec && trialRec.prompts_limit !== null) {
      trialPromptsRemaining = Math.max(0, trialRec.prompts_limit - trialRec.prompts_used);
    } else {
      trialPromptsRemaining = Math.max(0, Number(account.trial_prompts_remaining ?? 0));
    }
  } else if (account) {
    trialPromptsRemaining = Math.max(0, Number(account.trial_prompts_remaining ?? 0));
  }

  const canGenerateFreeTrial = Boolean(
    account && !isBanned && !effectivePro && !trialKeyClaimed
  );
  const trialExhausted = Boolean(
    account && !isBanned && !effectivePro && trialKeyClaimed && trialPromptsRemaining <= 0
  );

  const payload: SessionInfo = {
    ipAddress,
    deviceFingerprint,
    promptsUsed: maxPromptsUsed,
    freeRemaining: trialPromptsRemaining,
    trialKey: account?.trial_key ?? null,
    trialKeyClaimed,
    canGenerateFreeTrial,
    trialExhausted,
    trialPromptsRemaining,
    pendingLicenseKey: pendingLicenseRec?.key_code ?? null,
    subscriptionStatus,
    planType: effectivePlanType,
    licenseKey: activeLicenseRec?.key_code ?? null,
    engineUnlocked,
    activeLicense: activeLicenseRec
      ? {
          keyCode: activeLicenseRec.key_code,
          keyType: activeLicenseRec.key_type,
          status: activeLicenseRec.status,
          promptsLimit: activeLicenseRec.prompts_limit,
          promptsUsed: activeLicenseRec.prompts_used,
          tokensUsed: activeLicenseRec.tokens_used,
          expiresAt: activeLicenseRec.expires_at,
        }
      : null,
    isBanned,
    account: account ? toAuthUser(account) : null,
    publicSettings,
  };

  res.json(payload);
});

// =============================================================================
// Brand-New User One-Click Free Trial Key Generation (Strictly 1 Key / 2 Prompts)
// =============================================================================
app.post('/api/account/generate-trial-key', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const account = getAuthenticatedUserAccount(req);
  if (!account) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'Sign up or sign in first to generate your Free Trial Key.',
    });
    return;
  }

  const body = (req.body ?? {}) as { deviceFingerprint?: string };
  const { ipAddress, deviceFingerprint } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );

  const result = generateFreeTrialKeyForAccount(account.id, {
    ipAddress,
    deviceFingerprint,
  });
  if (!result.ok) {
    const status =
      result.code === 'BANNED' || result.code === 'TRIAL_ABUSE_BLOCKED'
        ? 403
        : result.code === 'ALREADY_CLAIMED'
        ? 409
        : 404;
    res.status(status).json({ error: result.code, message: result.error });
    return;
  }

  res.status(201).json({
    ok: true,
    trialKey: result.trialKey,
    trialPromptsRemaining: result.trialPromptsRemaining,
    license: result.record,
  });
});

// =============================================================================
// User "My Orders" & Subscription History Endpoint
// =============================================================================
app.get('/api/account/orders', (req, res) => {
  const account = getAuthenticatedUserAccount(req);
  if (!account) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'Sign in to view your orders and active subscription.',
    });
    return;
  }
  const summary = getUserOrdersSummary(account.id);
  if (!summary) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Account not found.' });
    return;
  }
  res.json({ ok: true, summary });
});

// =============================================================================
// Premium Key Request (Creates WORM-PRO-XXXXXX in Pending Approval Status)
// =============================================================================
app.post('/api/license/request-premium', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const account = getAuthenticatedUserAccount(req);
  if (!account) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'Sign in to request a Premium License Key.',
    });
    return;
  }
  const body = req.body as { plan?: string; coin?: string };
  const plan: PlanId = body.plan && isPlanId(body.plan) ? body.plan : 'monthly';

  const result = createPendingPremiumKeyRequest({
    accountId: account.id,
    userEmail: account.email,
    plan,
    source: body.coin ? `crypto_${String(body.coin).slice(0, 20)}` : 'user_request',
  });
  if (!result.ok) {
    res.status(400).json({ error: 'REQUEST_FAILED', message: result.error });
    return;
  }

  res.status(result.reused ? 200 : 201).json({
    ok: true,
    reused: result.reused,
    licenseKey: result.record.key_code,
    status: result.record.status,
    license: result.record,
  });
});

// =============================================================================
// AI Chat Endpoint (Mandatory Sign Up + 2-Prompt Trial Key + max_tokens 700)
// =============================================================================
app.post('/api/chat', async (req, res) => {
  const body = req.body as {
    threadId?: string;
    messages?: unknown;
    deviceFingerprint?: string;
    licenseKey?: string;
  };
  const threadId = typeof body.threadId === 'string' ? body.threadId : 'default';

  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );
  const account = getAuthenticatedUserAccount(req);

  if (!account) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'Sign up or sign in to activate your Free Trial Key and start chatting.',
    });
    return;
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'Messages array is required.' });
    return;
  }

  const sanitizedMessages: IncomingMessage[] = [];
  for (const item of body.messages.slice(-24)) {
    if (
      item &&
      typeof item === 'object' &&
      'role' in item &&
      'content' in item &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim().length > 0
    ) {
      sanitizedMessages.push({
        role: item.role,
        content: item.content.slice(0, 12000),
      });
    }
  }

  const lastUserMessage = [...sanitizedMessages].reverse().find((m) => m.role === 'user');
  if (!lastUserMessage) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'A user prompt is required.' });
    return;
  }

  const licenseKeyCandidate =
    (typeof body.licenseKey === 'string' ? body.licenseKey.trim() : '') ||
    (typeof req.headers['x-license-key'] === 'string' ? req.headers['x-license-key'].trim() : '') ||
    account.license_key ||
    account.trial_key ||
    '';

  const currentVisitor = upsertUserVisit(ipAddress, deviceFingerprint, userAgent, account.id);
  const related = findRelatedUsers(ipAddress, deviceFingerprint, account.id);
  const isBanned = Boolean(account.is_banned) || related.some((r) => Boolean(r.is_banned));
  if (isBanned) {
    res.status(403).json({
      error: 'ACCOUNT_BANNED',
      message: 'Access from this IP address, device, or account has been suspended.',
    });
    return;
  }

  // STRICT LICENSE KEY & 2-PROMPT TRIAL ENFORCEMENT
  const activeLicense = resolveValidLicenseForAccess(licenseKeyCandidate);
  if (!activeLicense) {
    const rawRec = licenseKeyCandidate ? getLicenseKeyByCode(licenseKeyCandidate) : null;
    if (rawRec && rawRec.status === 'pending') {
      res.status(403).json({
        error: 'LICENSE_PENDING',
        message:
          'Your Premium License Key is Pending Admin Approval. Once activated by the Admin, it will unlock full access.',
      });
      return;
    }
    const isTrialUsedUp =
      (rawRec &&
        rawRec.key_type === 'trial' &&
        rawRec.prompts_limit !== null &&
        rawRec.prompts_used >= rawRec.prompts_limit) ||
      (Boolean(account.trial_key_claimed || account.trial_key) &&
        Number(account.trial_prompts_remaining ?? 0) <= 0);
    if (isTrialUsedUp) {
      res.status(402).json({
        error: 'TRIAL_EXHAUSTED',
        message:
          'You have used all 2 Free Trial prompts (0 / 2 left). Upgrade to WormGPT Pro to unlock unlimited access.',
      });
      return;
    }
    res.status(403).json({
      error: 'LICENSE_REQUIRED',
      message: 'Generate your Free Trial Key or enter an active WormGPT Pro License Key to continue.',
    });
    return;
  }

  const isProTier = activeLicense.key_type !== 'trial';

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  const adminSettings = getAdminSettings();
  let emittedChars = 0;
  let fullAssistantResponse = '';

  try {
    // STRICT 600-TOKEN CAP for every Venice AI / LLM generation
    emittedChars = await streamAiResponse({
      messages: sanitizedMessages,
      systemPrompt: adminSettings.systemPrompt,
      signal: abortController.signal,
      maxTokens: MAX_RESPONSE_TOKENS,
      onToken: (token) => {
        fullAssistantResponse += token;
        res.write(`data: ${JSON.stringify({ token })}\n\n`);
      },
    });

    let remainingAfter =
      activeLicense.prompts_limit !== null
        ? Math.max(0, activeLicense.prompts_limit - activeLicense.prompts_used)
        : 999;
    let promptsUsedAfter = currentVisitor.prompts_used;
    let loggedUserId = currentVisitor.id;
    let loggedSubStatus = isProTier ? 'pro' : currentVisitor.subscription_status;

    if (emittedChars > 0) {
      const estimatedTokens = Math.min(
        MAX_RESPONSE_TOKENS,
        Math.max(1, Math.ceil(fullAssistantResponse.length / 4))
      );
      recordLicenseKeyUsage(activeLicense.key_code, estimatedTokens);

      const consumed = consumeAccountTrialPrompt({
        accountId: account.id,
        ipAddress,
        deviceFingerprint,
        userAgent,
        promptPreview: lastUserMessage.content,
        isPro: isProTier,
      });
      remainingAfter =
        activeLicense.prompts_limit !== null
          ? Math.max(0, activeLicense.prompts_limit - (activeLicense.prompts_used + 1))
          : 999;
      promptsUsedAfter = consumed.user.prompts_used;
      loggedUserId = consumed.user.id;
      loggedSubStatus = isProTier ? 'pro' : consumed.user.subscription_status;

      try {
        const providerSummary = getActiveProviderSummary();
        createAiChatLog({
          threadId,
          userId: loggedUserId,
          accountId: account.id,
          userName: account.name,
          userEmail: account.email,
          ipAddress,
          deviceFingerprint,
          userAgent,
          subscriptionStatus: loggedSubStatus,
          promptText: lastUserMessage.content,
          responseText: fullAssistantResponse,
          modelName: providerSummary.model,
        });
      } catch {
        // Non-fatal logging error
      }
    }

    res.write(
      `data: ${JSON.stringify({
        done: true,
        tier: isProTier ? 'pro' : 'free',
        promptsUsed: promptsUsedAfter,
        freeRemaining: remainingAfter,
        trialPromptsRemaining: remainingAfter,
        maxTokensCap: MAX_RESPONSE_TOKENS,
      })}\n\n`
    );
    res.end();
  } catch (err) {
    console.error('[WormGPT Chat Engine Error]', err);
    const safeMessage = sanitizeUserFacingEngineError(err);
    res.write(`data: ${JSON.stringify({ error: safeMessage })}\n\n`);
    res.end();
  }
});

// =============================================================================
// Crypto Payment Submission & License Activation
// =============================================================================
app.post('/api/payments', (req, res) => {
  const body = req.body as {
    plan?: string;
    coin?: string;
    txId?: string;
    deviceFingerprint?: string;
  };

  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );
  const account = getAuthenticatedUserAccount(req);

  const plan: PlanId | null = body.plan && isPlanId(body.plan) ? body.plan : null;
  if (!plan) {
    res.status(400).json({ error: 'INVALID_PLAN', message: 'Select either 1 Month or Lifetime plan.' });
    return;
  }

  if (!body.coin || !isCoinCode(body.coin)) {
    res.status(400).json({ error: 'INVALID_COIN', message: 'Unsupported cryptocurrency selected.' });
    return;
  }

  const txCheck = validateTxId(String(body.txId || ''));
  if (!txCheck.valid) {
    res.status(400).json({ error: 'INVALID_TXID', message: txCheck.reason });
    return;
  }

  const order = createPaymentOrder({
    ipAddress,
    deviceFingerprint,
    userAgent,
    plan,
    coin: body.coin,
    txId: String(body.txId).trim(),
    accountId: account?.id ?? null,
  });

  res.status(201).json({ ok: true, order: toPublicTrackedOrder(order) });
});

app.get('/api/payments/my', (req, res) => {
  const { ipAddress, deviceFingerprint } = getRequestIdentity(
    req,
    typeof req.query.fp === 'string' ? req.query.fp : undefined
  );
  const account = getAuthenticatedUserAccount(req);
  const orders = getMyTrackedOrders(ipAddress, deviceFingerprint, account?.id ?? null);
  res.json({ ok: true, orders });
});

app.get('/api/payments/track', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 3) {
    res.status(400).json({
      error: 'INVALID_QUERY',
      message: 'Enter a valid Order ID (e.g. ORD-XXXXXXXX) or Transaction Hash (TxID).',
    });
    return;
  }
  const order = trackOrderByQuery(q);
  if (!order) {
    res.status(404).json({
      error: 'ORDER_NOT_FOUND',
      message: 'No order found matching that Order ID or TxID.',
    });
    return;
  }
  res.json({ ok: true, order });
});

// Automatic Crypto Payment Watch & 1-Confirmation USDT (TRC-20) Verifier
app.post('/api/payments/watch', (req, res) => {
  const body = req.body as {
    plan?: string;
    coin?: string;
    deviceFingerprint?: string;
  };
  const { ipAddress, deviceFingerprint } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );
  const account = getAuthenticatedUserAccount(req);

  const plan: PlanId | null = body.plan && isPlanId(body.plan) ? body.plan : null;
  if (!plan) {
    res.status(400).json({ error: 'INVALID_PLAN', message: 'Select either 1 Month or Lifetime plan.' });
    return;
  }
  if (!body.coin || !isCoinCode(body.coin)) {
    res.status(400).json({ error: 'INVALID_COIN', message: 'Unsupported cryptocurrency selected.' });
    return;
  }

  const settings = getPublicSettings();
  const walletAddress = settings.wallets[body.coin] || '';
  const amountUsd = plan === 'lifetime' ? settings.lifetimePrice : settings.monthlyPrice;

  const watch = createPaymentWatch({
    accountId: account?.id ?? null,
    accountEmail: account?.email ?? '',
    ipAddress,
    deviceFingerprint,
    plan,
    coin: body.coin,
    amountUsd,
    walletAddress,
  });

  res.status(201).json({ ok: true, watch });
});

app.get('/api/payments/watch/:watchId', async (req, res) => {
  const watchId = String(req.params.watchId || '').trim();
  const row = getPaymentWatchRow(watchId);
  if (!row) {
    res.status(404).json({ error: 'WATCH_NOT_FOUND', message: 'Payment session not found.' });
    return;
  }

  if (row.status === 'confirmed' && row.license_key) {
    const licRec = getLicenseKeyByCode(row.license_key);
    res.json({
      ok: true,
      watch: {
        watchId: row.watch_id,
        status: 'confirmed',
        plan: row.plan,
        coin: row.coin,
        amountUsd: row.amount_usd,
        walletAddress: row.wallet_address,
        confirmations: 1,
        licenseKey: row.license_key,
        licenseStatus: licRec?.status ?? 'pending',
        txId: row.tx_id,
        expiresAt: row.expires_at,
        checkedAt: new Date().toISOString(),
      },
    });
    return;
  }

  const expiresMs = Date.parse(`${row.expires_at.replace(' ', 'T')}Z`);
  if (Number.isFinite(expiresMs) && Date.now() >= expiresMs) {
    markPaymentWatchExpired(row.watch_id);
    res.json({
      ok: true,
      watch: {
        watchId: row.watch_id,
        status: 'expired',
        plan: row.plan,
        coin: row.coin,
        amountUsd: row.amount_usd,
        walletAddress: row.wallet_address,
        confirmations: 0,
        licenseKey: null,
        txId: null,
        expiresAt: row.expires_at,
        checkedAt: new Date().toISOString(),
      },
    });
    return;
  }

  // Automatic 1-confirmation blockchain check for USDT (TRC-20) via TronGrid
  if (row.coin === 'USDT_TRC20' && row.wallet_address) {
    const claimed = getClaimedBlockchainTxIds();
    const match = await checkTronGridForUsdtPayment({
      depositAddress: row.wallet_address,
      expectedAmountUsd: row.amount_usd,
      watchStartedAtMs: row.started_at_ms,
      alreadyClaimedTxIds: claimed,
    });
    if (match.matched && match.txId) {
      const confirmed = confirmPaymentWatchAndIssueKey({
        watchId: row.watch_id,
        txId: match.txId,
      });
      if (confirmed) {
        res.json({ ok: true, watch: confirmed });
        return;
      }
    }
  }

  res.json({
    ok: true,
    watch: {
      watchId: row.watch_id,
      status: 'waiting',
      plan: row.plan,
      coin: row.coin,
      amountUsd: row.amount_usd,
      walletAddress: row.wallet_address,
      confirmations: 0,
      licenseKey: null,
      txId: null,
      expiresAt: row.expires_at,
      checkedAt: new Date().toISOString(),
    },
  });
});

app.post('/api/license/activate', (req, res) => {
  const body = req.body as { licenseKey?: string; deviceFingerprint?: string };
  const { ipAddress, deviceFingerprint, userAgent } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );
  const account = getAuthenticatedUserAccount(req);

  if (!enforceBruteForceShield(req, res, 'license_activate', ipAddress)) {
    return;
  }

  const licenseKey = String(body.licenseKey || '').trim();
  if (licenseKey.length < 6) {
    res.status(400).json({ error: 'INVALID_KEY', message: 'Please enter a valid license key.' });
    return;
  }

  const masterResult = activateMasterLicenseKey({
    rawKey: licenseKey,
    ipAddress,
    deviceFingerprint,
    accountId: account?.id ?? null,
    accountEmail: account?.email ?? '',
  });

  if (masterResult.ok) {
    recordAuthSuccess({ scope: 'license_activate', ipAddress, userAgent });
    res.json({
      ok: true,
      status: masterResult.record.key_type === 'trial' ? 'trial' : 'pro',
      licenseKey: masterResult.record.key_code,
      keyType: masterResult.record.key_type,
      planType: masterResult.planType,
    });
    return;
  }

  // Fallback to legacy user license key check if any pre-migration key exists
  const legacyResult = activateLicenseForClient(
    licenseKey,
    ipAddress,
    deviceFingerprint,
    userAgent,
    account?.id ?? null
  );
  if (!legacyResult.ok) {
    const fail = recordAuthFailure({
      scope: 'license_activate',
      ipAddress,
      userAgent,
      reason: 'Invalid license key activation attempt',
    });
    if (fail.locked) {
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      res.status(429).json({
        error: 'BRUTE_FORCE_LOCKED',
        retryAfterSeconds: fail.retryAfterSeconds,
        lockedUntil: fail.lockedUntil,
        message: `Too many invalid license key attempts. Locked for ${formatLockDuration(fail.retryAfterSeconds)}.`,
      });
      return;
    }
    res.status(403).json({ error: 'LICENSE_REJECTED', message: masterResult.error || legacyResult.error });
    return;
  }

  syncLicenseKeyForUserGrant({
    keyCode: legacyResult.licenseKey,
    plan: legacyResult.planType,
    accountId: account?.id ?? null,
    userEmail: account?.email ?? '',
    source: 'legacy_activation',
  });

  recordAuthSuccess({ scope: 'license_activate', ipAddress, userAgent });
  res.json({
    ok: true,
    status: 'pro',
    licenseKey: legacyResult.licenseKey,
    keyType: legacyResult.planType,
    planType: legacyResult.planType,
  });
});

// =============================================================================
// Craxs Live Support Chat Endpoints (User-Facing)
// =============================================================================
app.post('/api/support/start', (req, res) => {
  const body = req.body as {
    name?: string;
    contact?: string;
    topic?: string;
    message?: string;
    deviceFingerprint?: string;
  };
  const { ipAddress, deviceFingerprint } = getRequestIdentity(
    req,
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint : undefined
  );
  const account = getAuthenticatedUserAccount(req);

  const name = String(body.name || '').trim();
  const contact = String(body.contact || '').trim();
  const topic = String(body.topic || 'General Support').trim();
  const message = String(body.message || '').trim();

  if (name.length < 2) {
    res.status(400).json({ error: 'INVALID_NAME', message: 'Please enter your name.' });
    return;
  }
  if (contact.length < 3) {
    res.status(400).json({ error: 'INVALID_CONTACT', message: 'Please enter your email or Telegram handle.' });
    return;
  }
  if (message.length < 2) {
    res.status(400).json({ error: 'INVALID_MESSAGE', message: 'Please describe how we can help.' });
    return;
  }

  const created = createSupportChatSession({
    visitorName: name,
    visitorContact: contact,
    topic,
    initialMessage: message,
    ipAddress,
    deviceFingerprint,
    accountEmail: account?.email ?? null,
  });

  res.status(201).json({ ok: true, ...created });
});

app.get('/api/support/session/:id', (req, res) => {
  const sessionId = String(req.params.id || '').trim();
  if (!/^crx_[a-f0-9]{16}$/.test(sessionId)) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat session not found.' });
    return;
  }
  const data = getSupportSessionWithMessages(sessionId);
  if (!data) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat session not found.' });
    return;
  }
  res.json(data);
});

app.post('/api/support/session/:id/message', (req, res) => {
  const sessionId = String(req.params.id || '').trim();
  if (!/^crx_[a-f0-9]{16}$/.test(sessionId)) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat session not found.' });
    return;
  }
  const bodyText = String((req.body as { body?: string })?.body || '').trim();
  if (!bodyText) {
    res.status(400).json({ error: 'INVALID_MESSAGE', message: 'Message cannot be empty.' });
    return;
  }
  const msg = appendSupportMessage(sessionId, 'user', bodyText);
  if (!msg) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat session not found.' });
    return;
  }
  res.status(201).json({ ok: true, message: msg });
});

// =============================================================================
// Super Admin Authentication & Dashboard API
// =============================================================================
app.get('/api/admin/status', (req, res) => {
  const { needsSetup, envConfigured } = getAdminAuthState();
  const identity = !needsSetup ? getAdminSessionIdentity(req) : null;
  res.json({
    authenticated: Boolean(identity),
    role: identity?.role ?? null,
    staffName: identity?.role === 'sub_admin' ? identity.subAdmin.name : identity ? 'Super Admin' : null,
    staffUsername: identity?.role === 'sub_admin' ? identity.subAdmin.username : null,
    needsSetup,
    envConfigured,
    provider: getActiveProviderSummary(),
  });
});

app.post('/api/admin/setup', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const { ipAddress, userAgent } = getRequestIdentity(req);
  if (!enforceBruteForceShield(req, res, 'admin_setup', ipAddress)) {
    return;
  }
  const { needsSetup } = getAdminAuthState();
  if (!needsSetup) {
    recordAuthFailure({
      scope: 'admin_setup',
      ipAddress,
      userAgent,
      reason: 'Setup attempted when already configured',
    });
    res.status(403).json({ error: 'ALREADY_CONFIGURED', message: 'Admin password is already set.' });
    return;
  }
  const password = String((req.body as { password?: string })?.password || '').trim();
  if (password.length < 6) {
    res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'Admin password must be at least 6 characters.',
    });
    return;
  }
  const claimed = claimInitialAdminPassword(password);
  if (!claimed) {
    res.status(409).json({ error: 'ALREADY_CONFIGURED', message: 'Admin password is already set.' });
    return;
  }
  recordAuthSuccess({ scope: 'admin_setup', ipAddress, userAgent, details: 'Initial Super Admin claimed' });
  issueAdminSessionCookie(res, 'super_admin', null, req);
  res.json({ ok: true, role: 'super_admin' });
});

app.post('/api/admin/login', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const { ipAddress, userAgent } = getRequestIdentity(req);
  const body = req.body as { mode?: string; username?: string; password?: string };
  const mode = body?.mode === 'sub_admin' ? 'sub_admin' : 'super_admin';
  const password = String(body?.password || '');

  if (mode === 'sub_admin') {
    const username = String(body?.username || '').trim().toLowerCase();
    if (!enforceBruteForceShield(req, res, 'admin_login', ipAddress, username ? `sub:${username}` : undefined)) {
      return;
    }
    if (!username || !password) {
      res.status(400).json({
        error: 'MISSING_CREDENTIALS',
        message: 'Enter both manager username and password.',
      });
      return;
    }
    const sub = findSubAdminByUsername(username);
    if (!sub || !verifyScryptHash(password, sub.password_hash)) {
      const fail = recordAuthFailure({
        scope: 'admin_login',
        ipAddress,
        target: `sub:${username}`,
        userAgent,
        reason: `Failed manager login (@${username})`,
      });
      if (fail.locked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'BRUTE_FORCE_LOCKED',
          retryAfterSeconds: fail.retryAfterSeconds,
          lockedUntil: fail.lockedUntil,
          message: `Brute-Force Shield triggered: too many failed attempts. Locked for ${formatLockDuration(fail.retryAfterSeconds)}.`,
        });
        return;
      }
      res.status(401).json({
        error: 'INVALID_CREDENTIALS',
        remainingAttempts: fail.remainingBeforeLock,
        message: `Incorrect manager username or password. (${fail.remainingBeforeLock} attempt${fail.remainingBeforeLock === 1 ? '' : 's'} remaining before shield lockout)`,
      });
      return;
    }
    if (!sub.is_active) {
      res.status(403).json({
        error: 'SUB_ADMIN_SUSPENDED',
        message: 'This manager account has been suspended by Super Admin.',
      });
      return;
    }
    recordSubAdminLogin(sub.id);
    recordAuthSuccess({
      scope: 'admin_login',
      ipAddress,
      target: `sub:${username}`,
      userAgent,
      details: `Manager @${username} signed in`,
    });
    issueAdminSessionCookie(res, 'sub_admin', sub.id, req);
    res.json({
      ok: true,
      role: 'sub_admin',
      staffName: sub.name,
      staffUsername: sub.username,
    });
    return;
  }

  if (!enforceBruteForceShield(req, res, 'admin_login', ipAddress, 'super_admin')) {
    return;
  }

  const { needsSetup } = getAdminAuthState();
  if (needsSetup) {
    res.status(400).json({
      error: 'SETUP_REQUIRED',
      message: 'Configure an initial admin password first.',
    });
    return;
  }
  if (!verifyAdminPassword(password)) {
    const fail = recordAuthFailure({
      scope: 'admin_login',
      ipAddress,
      target: 'super_admin',
      userAgent,
      reason: 'Failed Super Admin password attempt',
    });
    if (fail.locked) {
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      res.status(429).json({
        error: 'BRUTE_FORCE_LOCKED',
        retryAfterSeconds: fail.retryAfterSeconds,
        lockedUntil: fail.lockedUntil,
        message: `Brute-Force Shield triggered: too many failed admin password attempts. Locked for ${formatLockDuration(fail.retryAfterSeconds)}.`,
      });
      return;
    }
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      remainingAttempts: fail.remainingBeforeLock,
      message: `Incorrect admin password. (${fail.remainingBeforeLock} attempt${fail.remainingBeforeLock === 1 ? '' : 's'} remaining before shield lockout)`,
    });
    return;
  }
  recordAuthSuccess({
    scope: 'admin_login',
    ipAddress,
    target: 'super_admin',
    userAgent,
    details: 'Super Admin signed in',
  });
  issueAdminSessionCookie(res, 'super_admin', null, req);
  res.json({ ok: true, role: 'super_admin', staffName: 'Super Admin', staffUsername: null });
});

app.post('/api/admin/logout', (req, res) => {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  clearAdminSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/admin/overview', requireAdminAuth, (_req, res) => {
  res.json(getAdminOverview());
});

app.get('/api/admin/users', requireAdminAuth, (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ users: listTrackedUsers(q, status) });
});

app.post('/api/admin/users/:id/action', requireAdminAuth, (req, res) => {
  const userId = Number(req.params.id);
  const body = req.body as {
    action?: string;
    customLicenseKey?: string;
    planType?: string;
    newPassword?: string;
  };
  const action = body?.action;
  if (
    !Number.isInteger(userId) ||
    userId === 0 ||
    (action !== 'grant_pro' &&
      action !== 'reset_limit' &&
      action !== 'regenerate_trial_key' &&
      action !== 'revoke_pro' &&
      action !== 'toggle_ban' &&
      action !== 'reset_password' &&
      action !== 'delete_user')
  ) {
    res.status(400).json({ error: 'INVALID_ACTION', message: 'Invalid user ID or action.' });
    return;
  }

  let newPasswordHash: string | undefined;
  if (action === 'reset_password') {
    const rawPw = String(body.newPassword || '').trim();
    if (rawPw.length < 6 || rawPw.length > 128) {
      res.status(400).json({
        error: 'WEAK_PASSWORD',
        message: 'New password must be between 6 and 128 characters.',
      });
      return;
    }
    newPasswordHash = hashPassword(rawPw);
  }

  const planType: PlanId = body.planType === 'lifetime' ? 'lifetime' : 'monthly';
  const result = performUserAdminAction(userId, action, {
    customLicenseKey: typeof body.customLicenseKey === 'string' ? body.customLicenseKey : undefined,
    planType,
    newPasswordHash,
  });

  if (!result.ok) {
    res.status(400).json({ error: 'ACTION_FAILED', message: result.error });
    return;
  }
  if (action === 'grant_pro' && result.user?.license_key) {
    syncLicenseKeyForUserGrant({
      keyCode: result.user.license_key,
      plan: planType,
      accountId: result.user.account_id,
      userEmail: result.user.account_email ?? '',
      source: 'admin_grant',
    });
  }
  res.json({ ok: true, user: result.user, deleted: Boolean(result.deleted) });
});

// =============================================================================
// Super Admin License Key Master Control (List / Generate / Revoke / Delete)
// =============================================================================
app.get('/api/admin/licenses', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, licenses: listLicenseKeys() });
});

app.post('/api/admin/licenses/generate', requireAdminAuth, (req, res) => {
  const body = req.body as {
    keyType?: string;
    durationDays?: number;
    userEmail?: string;
    customKey?: string;
    initialStatus?: string;
  };
  const rawType = String(body?.keyType || 'monthly').trim();
  const validTypes: LicenseKeyType[] = ['monthly', 'lifetime', 'custom', 'trial'];
  const keyType: LicenseKeyType = validTypes.includes(rawType as LicenseKeyType)
    ? (rawType as LicenseKeyType)
    : 'monthly';

  const initialStatus: LicenseKeyStatus =
    body?.initialStatus === 'pending' ? 'pending' : 'active';

  const result = createLicenseKeyRecord({
    keyType,
    status: initialStatus,
    durationDays: typeof body?.durationDays === 'number' ? body.durationDays : undefined,
    userEmail: typeof body?.userEmail === 'string' ? body.userEmail : '',
    customKey: typeof body?.customKey === 'string' ? body.customKey : undefined,
    source: 'admin',
    activatedNow: initialStatus === 'active',
  });

  if (!result.ok) {
    res.status(400).json({ error: 'GENERATE_FAILED', message: result.error });
    return;
  }
  res.status(201).json({ ok: true, license: result.record });
});

app.patch('/api/admin/licenses/:id', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  const nextStatus = String((req.body as { status?: string })?.status || '').trim();
  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    (nextStatus !== 'pending' &&
      nextStatus !== 'active' &&
      nextStatus !== 'revoked' &&
      nextStatus !== 'expired')
  ) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'Valid license ID and status are required.' });
    return;
  }
  const result = updateLicenseKeyStatus(id, nextStatus);
  if (!result.ok) {
    res.status(404).json({ error: 'NOT_FOUND', message: result.error });
    return;
  }
  res.json({ ok: true, license: result.record });
});

app.delete('/api/admin/licenses/:id', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Valid license ID is required.' });
    return;
  }
  const deleted = deleteLicenseKeyById(id);
  if (!deleted) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'License key not found.' });
    return;
  }
  res.json({ ok: true });
});

// =============================================================================
// Admin Abuse & Duplicate Account Alerts Routes (Super Admin ONLY)
// =============================================================================
app.get('/api/admin/abuse-alerts', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, alerts: listTrialAbuseAlerts() });
});

app.post('/api/admin/abuse-alerts/:id/action', requireAdminAuth, (req, res) => {
  const alertId = Number(req.params.id);
  const actionRaw = String((req.body as { action?: string })?.action || '').trim();
  if (
    !Number.isInteger(alertId) ||
    alertId <= 0 ||
    (actionRaw !== 'ban_user' && actionRaw !== 'block_device' && actionRaw !== 'dismiss')
  ) {
    res.status(400).json({ error: 'INVALID_REQUEST', message: 'Valid alert ID and action are required.' });
    return;
  }
  const result = handleTrialAbuseAlertAction(alertId, actionRaw);
  if (!result.ok) {
    res.status(404).json({ error: 'NOT_FOUND', message: result.error });
    return;
  }
  res.json({ ok: true, alert: result.alert });
});

app.get('/api/admin/api-keys', requireAdminAuth, (_req, res) => {
  res.json({ ok: true, apiKeys: getAdminApiKeysState() });
});

app.put('/api/admin/api-keys', requireAdminAuth, (req, res) => {
  const payload = (req.body ?? {}) as Record<string, unknown>;
  const result = updateAdminApiKeys({
    veniceApiKey: typeof payload.veniceApiKey === 'string' ? payload.veniceApiKey : undefined,
    veniceBaseUrl: typeof payload.veniceBaseUrl === 'string' ? payload.veniceBaseUrl : undefined,
    veniceModel: typeof payload.veniceModel === 'string' ? payload.veniceModel : undefined,
    clearVeniceApiKey: Boolean(payload.clearVeniceApiKey),
    openAiApiKey: typeof payload.openAiApiKey === 'string' ? payload.openAiApiKey : undefined,
    openAiBaseUrl: typeof payload.openAiBaseUrl === 'string' ? payload.openAiBaseUrl : undefined,
    openAiModel: typeof payload.openAiModel === 'string' ? payload.openAiModel : undefined,
    clearOpenAiApiKey: Boolean(payload.clearOpenAiApiKey),
    tronGridApiKey: typeof payload.tronGridApiKey === 'string' ? payload.tronGridApiKey : undefined,
    clearTronGridApiKey: Boolean(payload.clearTronGridApiKey),
    geminiApiKey: typeof payload.geminiApiKey === 'string' ? payload.geminiApiKey : undefined,
    clearGeminiApiKey: Boolean(payload.clearGeminiApiKey),
  });
  if (!result.ok) {
    res.status(400).json({ error: 'INVALID_API_CONFIG', message: result.error });
    return;
  }
  res.json({ ok: true, apiKeys: result.state });
});

app.post('/api/admin/api-keys/test', requireAdminAuth, async (req, res) => {
  const targetRaw = String((req.body as { target?: string })?.target || '').trim();
  if (targetRaw !== 'venice' && targetRaw !== 'openai' && targetRaw !== 'trongrid') {
    res.status(400).json({ error: 'INVALID_TARGET', message: 'Select venice, openai, or trongrid.' });
    return;
  }
  const result = await testProviderConnection(targetRaw);
  res.json({ ...result, target: targetRaw });
});

app.get('/api/admin/payments', requireAdminAuth, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ payments: listPayments(status) });
});

app.post('/api/admin/payments/:id/review', requireAdminAuth, (req, res) => {
  const paymentId = Number(req.params.id);
  const body = req.body as { action?: string; customLicenseKey?: string; adminNote?: string };
  const action = body?.action;
  if (
    !Number.isInteger(paymentId) ||
    paymentId <= 0 ||
    (action !== 'approve' && action !== 'reject')
  ) {
    res.status(400).json({ error: 'INVALID_ACTION', message: 'Invalid payment ID or review action.' });
    return;
  }

  const result = reviewPaymentOrder(
    paymentId,
    action,
    typeof body.customLicenseKey === 'string' ? body.customLicenseKey : undefined,
    typeof body.adminNote === 'string' ? body.adminNote : undefined
  );
  if (!result.ok) {
    res.status(400).json({ error: 'REVIEW_FAILED', message: result.error });
    return;
  }
  if (action === 'approve' && result.payment?.license_key) {
    syncLicenseKeyForUserGrant({
      keyCode: result.payment.license_key,
      plan: result.payment.plan,
      accountId: result.payment.account_id,
      userEmail: result.payment.account_email ?? '',
      source: 'payment_approval',
      txId: result.payment.tx_id,
    });
  }
  res.json({ ok: true, payment: result.payment });
});

app.post('/api/admin/payments/:id/status', requireAdminAuth, (req, res) => {
  const paymentId = Number(req.params.id);
  const body = req.body as {
    status?: string;
    customLicenseKey?: string;
    adminNote?: string;
  };
  const nextStatus = String(body?.status || '').trim();
  if (!Number.isInteger(paymentId) || paymentId <= 0 || !isPaymentStatus(nextStatus)) {
    res.status(400).json({
      error: 'INVALID_STATUS',
      message: 'Status must be pending, verifying, approved, completed, or rejected.',
    });
    return;
  }

  const result = updatePaymentOrderStatus(paymentId, nextStatus, {
    customLicenseKey: typeof body.customLicenseKey === 'string' ? body.customLicenseKey : undefined,
    adminNote: typeof body.adminNote === 'string' ? body.adminNote : undefined,
  });
  if (!result.ok) {
    res.status(400).json({ error: 'UPDATE_FAILED', message: result.error });
    return;
  }
  if ((nextStatus === 'approved' || nextStatus === 'completed') && result.payment?.license_key) {
    syncLicenseKeyForUserGrant({
      keyCode: result.payment.license_key,
      plan: result.payment.plan,
      accountId: result.payment.account_id,
      userEmail: result.payment.account_email ?? '',
      source: 'payment_approval',
      txId: result.payment.tx_id,
    });
  }
  res.json({ ok: true, payment: result.payment });
});

app.get('/api/admin/support', requireStaffAuth, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ sessions: listSupportSessions(status) });
});

app.get('/api/admin/support/:id', requireStaffAuth, (req, res) => {
  const data = getSupportSessionWithMessages(String(req.params.id || ''));
  if (!data) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat not found.' });
    return;
  }
  res.json(data);
});

app.post('/api/admin/support/:id/reply', requireStaffAuth, (req, res) => {
  const bodyText = String((req.body as { body?: string })?.body || '').trim();
  if (!bodyText) {
    res.status(400).json({ error: 'INVALID_MESSAGE', message: 'Reply cannot be empty.' });
    return;
  }
  const msg = appendSupportMessage(String(req.params.id || ''), 'agent', bodyText);
  if (!msg) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat not found.' });
    return;
  }
  res.status(201).json({ ok: true, message: msg });
});

app.post('/api/admin/support/:id/status', requireStaffAuth, (req, res) => {
  const status = (req.body as { status?: string })?.status;
  if (status !== 'open' && status !== 'closed') {
    res.status(400).json({ error: 'INVALID_STATUS', message: 'Status must be open or closed.' });
    return;
  }
  const updated = updateSupportSessionStatus(String(req.params.id || ''), status);
  if (!updated) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Support chat not found.' });
    return;
  }
  res.json({ ok: true, session: updated });
});

// =============================================================================
// AI Chat Logs (Accessible by Super Admin & Active Sub-Admin Managers)
// =============================================================================
app.get('/api/admin/chat-logs', requireStaffAuth, (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const filter = typeof req.query.filter === 'string' ? req.query.filter : undefined;
  res.json({ users: listAiChatLogUsers(q, filter) });
});

app.get('/api/admin/chat-logs/thread', requireStaffAuth, (req, res) => {
  const identity = typeof req.query.identity === 'string' ? req.query.identity : '';
  if (!identity) {
    res.status(400).json({ error: 'MISSING_IDENTITY', message: 'Identity key is required.' });
    return;
  }
  res.json({ logs: getAiChatLogsByIdentity(identity) });
});

app.delete('/api/admin/chat-logs/:id', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Valid log ID is required.' });
    return;
  }
  const deleted = deleteAiChatLogEntry(id);
  if (!deleted) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Chat log entry not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/admin/chat-logs/clear', requireAdminAuth, (req, res) => {
  const identity = String((req.body as { identity?: string })?.identity || '').trim();
  if (!identity) {
    res.status(400).json({ error: 'MISSING_IDENTITY', message: 'Identity key is required.' });
    return;
  }
  const deletedCount = clearAiChatLogsByIdentity(identity);
  res.json({ ok: true, deletedCount });
});

// =============================================================================
// Sub-Admin / Manager Accounts (Super Admin ONLY)
// =============================================================================
app.get('/api/admin/sub-admins', requireAdminAuth, (_req, res) => {
  res.json({ subAdmins: listSubAdmins() });
});

app.post('/api/admin/sub-admins', requireAdminAuth, (req, res) => {
  const body = req.body as {
    name?: string;
    username?: string;
    password?: string;
    notes?: string;
  };
  const name = String(body?.name || '').trim();
  const username = String(body?.username || '').trim().toLowerCase();
  const password = String(body?.password || '').trim();
  const notes = String(body?.notes || '').trim();

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'INVALID_NAME', message: 'Manager name must be 2–80 characters.' });
    return;
  }
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    res.status(400).json({
      error: 'INVALID_USERNAME',
      message: 'Username must be 3–32 characters (lowercase letters, numbers, _, ., -).',
    });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'Manager password must be between 6 and 128 characters.',
    });
    return;
  }
  if (findSubAdminByUsername(username)) {
    res.status(409).json({
      error: 'USERNAME_EXISTS',
      message: 'A manager with this username already exists.',
    });
    return;
  }

  const created = createSubAdmin({
    name,
    username,
    passwordHash: hashPassword(password),
    notes,
  });
  res.status(201).json({ ok: true, subAdmin: created });
});

app.post('/api/admin/sub-admins/:id/toggle', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid manager ID.' });
    return;
  }
  const updated = toggleSubAdminActive(id);
  if (!updated) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Manager account not found.' });
    return;
  }
  res.json({ ok: true, subAdmin: updated });
});

app.post('/api/admin/sub-admins/:id/reset-password', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  const newPassword = String((req.body as { newPassword?: string })?.newPassword || '').trim();
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid manager ID.' });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'New password must be between 6 and 128 characters.',
    });
    return;
  }
  const updated = resetSubAdminPassword(id, hashPassword(newPassword));
  if (!updated) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Manager account not found.' });
    return;
  }
  res.json({ ok: true, subAdmin: updated });
});

app.delete('/api/admin/sub-admins/:id', requireAdminAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid manager ID.' });
    return;
  }
  const deleted = deleteSubAdmin(id);
  if (!deleted) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Manager account not found.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/admin/settings', requireAdminAuth, (_req, res) => {
  res.json(getAdminSettings());
});

app.put('/api/admin/settings', requireAdminAuth, (req, res) => {
  const updated = updateAdminSettings(req.body ?? {});
  res.json({ ok: true, settings: updated });
});

app.post('/api/admin/change-password', requireAdminAuth, (req, res) => {
  const { ipAddress, userAgent } = getRequestIdentity(req);
  if (!enforceBruteForceShield(req, res, 'admin_change_pw', ipAddress, 'super_admin')) {
    return;
  }
  const body = req.body as { currentPassword?: string; newPassword?: string };
  const currentPassword = String(body?.currentPassword || '');
  const newPassword = String(body?.newPassword || '');
  const result = changeAdminPassword(currentPassword, newPassword);
  if (!result.ok) {
    const fail = recordAuthFailure({
      scope: 'admin_change_pw',
      ipAddress,
      target: 'super_admin',
      userAgent,
      reason: 'Incorrect current password on password change',
    });
    if (fail.locked) {
      res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      res.status(429).json({
        error: 'BRUTE_FORCE_LOCKED',
        retryAfterSeconds: fail.retryAfterSeconds,
        lockedUntil: fail.lockedUntil,
        message: `Too many incorrect password attempts. Locked for ${formatLockDuration(fail.retryAfterSeconds)}.`,
      });
      return;
    }
    res.status(400).json({ error: 'PASSWORD_CHANGE_FAILED', message: result.error });
    return;
  }
  recordAuthSuccess({
    scope: 'admin_change_pw',
    ipAddress,
    target: 'super_admin',
    userAgent,
    details: 'Super Admin password changed',
  });
  // Rotate current session cookie so the active admin remains signed in while older sessions are invalidated
  issueAdminSessionCookie(res, 'super_admin', null, req);
  res.json({ ok: true });
});

// =============================================================================
// Super Brute-Force Shield Controls (Super Admin ONLY)
// =============================================================================
app.get('/api/admin/security', requireAdminAuth, (_req, res) => {
  res.json(getSecurityShieldSummary());
});

app.post('/api/admin/security/unlock', requireAdminAuth, (req, res) => {
  const bucketKey = String((req.body as { bucketKey?: string })?.bucketKey || '').trim();
  if (!bucketKey) {
    res.status(400).json({ error: 'INVALID_BUCKET', message: 'Lockout bucket key is required.' });
    return;
  }
  unlockBruteForceBucket(bucketKey);
  res.json({ ok: true });
});

app.post('/api/admin/security/unlock-all', requireAdminAuth, (_req, res) => {
  const cleared = clearAllActiveLockouts();
  res.json({ ok: true, cleared });
});

app.post('/api/admin/security/block-ip', requireAdminAuth, (req, res) => {
  const body = req.body as { ipAddress?: string; reason?: string };
  const validIp = validateIpAddressInput(String(body?.ipAddress || ''));
  if (!validIp) {
    res.status(400).json({
      error: 'INVALID_IP',
      message: 'Enter a valid IPv4 or IPv6 address (e.g. 103.42.88.19).',
    });
    return;
  }
  const { ipAddress: myIp } = getRequestIdentity(req);
  if (validIp === myIp) {
    res.status(400).json({
      error: 'SELF_BLOCK_PREVENTED',
      message: 'You cannot permanently block your own current IP address.',
    });
    return;
  }
  const blocked = blockIpPermanently(validIp, String(body?.reason || ''));
  res.status(201).json({ ok: true, blocked });
});

app.post('/api/admin/security/unblock-ip', requireAdminAuth, (req, res) => {
  const rawIp = String((req.body as { ipAddress?: string })?.ipAddress || '').trim();
  if (!rawIp) {
    res.status(400).json({ error: 'INVALID_IP', message: 'IP address is required.' });
    return;
  }
  unblockIpPermanently(rawIp);
  res.json({ ok: true });
});

app.delete('/api/admin/security/events', requireAdminAuth, (_req, res) => {
  const cleared = clearSecurityEvents();
  res.json({ ok: true, cleared });
});

// =============================================================================
// Vite Dev Middleware / Production Static Assets + SPA Fallback
// =============================================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    console.warn(`[WormGPT] Production dist folder not found at ${distDir}. Run "npm run build" first.`);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WormGPT server running in ${isProd ? 'production' : 'development'} mode on http://0.0.0.0:${PORT}`);
  });
}

startServer();
