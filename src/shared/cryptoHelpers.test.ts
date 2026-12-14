import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMaxTokens,
  evaluateAccountChatAccess,
  evaluateChatAccess,
  extractClientIp,
  formatLicenseKey,
  formatProLicenseKey,
  formatTrialKey,
  getExplorerUrl,
  getPlanLabel,
  getTelegramProfileUrl,
  isLicenseKeyExpired,
  normalizeCustomLicenseKey,
  normalizeTelegramUsername,
  sanitizeExternalUrl,
  sanitizeLogoUrl,
  shouldAutoOpenPremiumPopup,
  shouldLockTrialOnSignup,
  STRICT_MAX_OUTPUT_TOKENS,
  validateEmail,
  validateTelegramUsername,
  validateTxId,
} from './cryptoHelpers';

test('evaluateChatAccess allows 2 free trial prompts by default for brand-new user', () => {
  const decision = evaluateChatAccess([]);
  assert.deepEqual(decision, {
    allowed: true,
    tier: 'free',
    promptsUsed: 0,
    freeRemaining: 2,
  });
});

test('evaluateChatAccess respects custom admin-configured freeTrialLimit', () => {
  const withThree = evaluateChatAccess(
    [{ prompts_used: 1, subscription_status: 'free', license_key: null, is_banned: 0 }],
    null,
    3
  );
  assert.deepEqual(withThree, {
    allowed: true,
    tier: 'free',
    promptsUsed: 1,
    freeRemaining: 2,
  });

  const withZero = evaluateChatAccess([], null, 0);
  assert.equal(withZero.allowed, false);
});

test('evaluateChatAccess blocks when IP or device already used 2 default trial prompts', () => {
  const afterOne = evaluateChatAccess([
    { prompts_used: 1, subscription_status: 'free', license_key: null, is_banned: 0 },
  ]);
  assert.equal(afterOne.allowed, true);
  assert.equal(afterOne.freeRemaining, 1);

  const decision = evaluateChatAccess([
    { prompts_used: 1, subscription_status: 'free', license_key: null, is_banned: 0 },
    { prompts_used: 2, subscription_status: 'free', license_key: null, is_banned: 0 },
  ]);
  assert.equal(decision.allowed, false);
  if (!decision.allowed) {
    assert.equal(decision.code, 'TRIAL_EXHAUSTED');
    assert.equal(decision.freeRemaining, 0);
  }
});

test('shouldAutoOpenPremiumPopup triggers when free trial completes or at configured 5-prompt threshold', () => {
  // With 2 free trial prompts: does NOT pop up after prompt 1, DOES pop up after prompt 2
  assert.equal(
    shouldAutoOpenPremiumPopup({ promptsUsed: 1, freeTrialLimit: 2, premiumPopupAfterPrompts: 5, isPro: false }),
    false
  );
  assert.equal(
    shouldAutoOpenPremiumPopup({ promptsUsed: 2, freeTrialLimit: 2, premiumPopupAfterPrompts: 5, isPro: false }),
    true
  );

  // If Admin raises freeTrialLimit to 10 while popup threshold is 5: pops up automatically at prompt 5
  assert.equal(
    shouldAutoOpenPremiumPopup({ promptsUsed: 4, freeTrialLimit: 10, premiumPopupAfterPrompts: 5, isPro: false }),
    false
  );
  assert.equal(
    shouldAutoOpenPremiumPopup({ promptsUsed: 5, freeTrialLimit: 10, premiumPopupAfterPrompts: 5, isPro: false }),
    true
  );

  // Never interrupts active Pro users
  assert.equal(
    shouldAutoOpenPremiumPopup({ promptsUsed: 10, freeTrialLimit: 2, premiumPopupAfterPrompts: 5, isPro: true }),
    false
  );
});

test('evaluateChatAccess blocks immediately when either IP or device is banned even if pro', () => {
  const decision = evaluateChatAccess([
    { prompts_used: 5, subscription_status: 'pro', license_key: 'TPT-AAAA-BBBB-CCCC-DDDD', is_banned: 0 },
    { prompts_used: 1, subscription_status: 'free', license_key: null, is_banned: 1 },
  ]);
  assert.equal(decision.allowed, false);
  if (!decision.allowed) {
    assert.equal(decision.code, 'BANNED');
  }
});

test('evaluateChatAccess allows unlimited prompts when user has pro status or valid license key', () => {
  const byRecord = evaluateChatAccess([
    { prompts_used: 12, subscription_status: 'pro', license_key: 'TPT-1111-2222-3333-4444', is_banned: 0 },
  ]);
  assert.equal(byRecord.allowed, true);
  if (byRecord.allowed) {
    assert.equal(byRecord.tier, 'pro');
  }

  const bySuppliedKey = evaluateChatAccess(
    [{ prompts_used: 1, subscription_status: 'free', license_key: null, is_banned: 0 }],
    { prompts_used: 4, subscription_status: 'pro', license_key: 'TPT-9999-8888-7777-6666', is_banned: 0 }
  );
  assert.equal(bySuppliedKey.allowed, true);
  if (bySuppliedKey.allowed) {
    assert.equal(bySuppliedKey.tier, 'pro');
  }
});

test('getExplorerUrl maps all 6 supported coins to exact blockchain explorers', () => {
  assert.equal(getExplorerUrl('USDT_TRC20', 'abc123'), 'https://tronscan.org/#/transaction/abc123');
  assert.equal(getExplorerUrl('USDT_BEP20', '0xdef'), 'https://bscscan.com/tx/0xdef');
  assert.equal(getExplorerUrl('BNB', '0x123'), 'https://bscscan.com/tx/0x123');
  assert.equal(getExplorerUrl('BTC', 'txbtc'), 'https://www.blockchain.com/explorer/transactions/btc/txbtc');
  assert.equal(getExplorerUrl('ETH', '0xeth'), 'https://etherscan.io/tx/0xeth');
  assert.equal(getExplorerUrl('SOL', '5solsig'), 'https://solscan.io/tx/5solsig');
});

test('sanitizeExternalUrl blocks javascript and data protocols', () => {
  assert.equal(sanitizeExternalUrl('https://t.me/mychannel'), 'https://t.me/mychannel');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), 'https://t.me/wormgpt_official');
  assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), 'https://t.me/wormgpt_official');
});

test('sanitizeLogoUrl allows safe https/relative image paths and blocks unsafe protocols', () => {
  assert.equal(sanitizeLogoUrl('https://cdn.example.com/logo.png'), 'https://cdn.example.com/logo.png');
  assert.equal(sanitizeLogoUrl('/assets/logo.svg'), '/assets/logo.svg');
  assert.equal(sanitizeLogoUrl('//evil.com/x.png'), '');
  assert.equal(sanitizeLogoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeLogoUrl('data:image/svg+xml,<svg/>'), '');
});

test('validateTxId rejects short or malformed hashes and accepts valid hashes', () => {
  assert.equal(validateTxId('short').valid, false);
  assert.equal(validateTxId('validhash1234567890!@#').valid, false);
  assert.equal(validateTxId('0x4f9d8c7b6a5e4f3d2c1b0a9f8e7d6c5b4a3f2e1d').valid, true);
});

test('normalizeCustomLicenseKey validates and uppercases custom admin keys', () => {
  assert.equal(normalizeCustomLicenseKey('short').valid, false);
  assert.equal(normalizeCustomLicenseKey('bad key!').valid, false);
  assert.deepEqual(normalizeCustomLicenseKey('tpt-vip-2026-01'), {
    valid: true,
    key: 'TPT-VIP-2026-01',
  });
});

test('validateEmail and getPlanLabel work properly', () => {
  assert.equal(validateEmail('alice@example.com'), true);
  assert.equal(validateEmail('not-an-email'), false);
  assert.equal(getPlanLabel('monthly'), '1 Month');
  assert.equal(getPlanLabel('lifetime'), 'Lifetime');
});

test('Telegram username normalization, validation, and safe profile URL', () => {
  assert.equal(normalizeTelegramUsername('worm_user_01'), '@worm_user_01');
  assert.equal(normalizeTelegramUsername('@@worm_user_01'), '@worm_user_01');
  assert.equal(normalizeTelegramUsername('https://t.me/worm_user_01'), '@worm_user_01');
  assert.equal(validateTelegramUsername('@worm_user_01'), true);
  assert.equal(validateTelegramUsername('ab'), false);
  assert.equal(validateTelegramUsername('@bad user!'), false);
  assert.equal(validateTelegramUsername('javascript:alert(1)'), false);
  assert.equal(getTelegramProfileUrl('@worm_user_01'), 'https://t.me/worm_user_01');
  assert.equal(getTelegramProfileUrl('javascript:alert(1)'), null);
});

test('extractClientIp prioritizes cf-connecting-ip, then x-forwarded-for, then socket', () => {
  assert.equal(
    extractClientIp({ 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '10.0.0.1' }, '::ffff:127.0.0.1'),
    '203.0.113.5'
  );
  assert.equal(
    extractClientIp({ 'x-forwarded-for': '198.51.100.2, 10.0.0.1' }, '::ffff:127.0.0.1'),
    '198.51.100.2'
  );
  assert.equal(extractClientIp({}, '::ffff:127.0.0.1'), '127.0.0.1');
});

test('formatLicenseKey formats 16 chars into WORM-XXXX-XXXX-XXXX-XXXX', () => {
  assert.equal(formatLicenseKey('a1b2c3d4e5f60789'), 'WORM-A1B2-C3D4-E5F6-0789');
});

test('formatTrialKey produces WORM-TRIAL-XXXXXX format and anti-abuse lock checks duplicates', () => {
  const key = formatTrialKey([0, 1, 2, 3, 4, 5]);
  assert.match(key, /^WORM-TRIAL-[A-Z0-9]{6}$/);
  assert.equal(shouldLockTrialOnSignup(0), false);
  assert.equal(shouldLockTrialOnSignup(1), true);
  assert.equal(shouldLockTrialOnSignup(3), true);
});

test('evaluateAccountChatAccess enforces mandatory login, anti-abuse 0-prompt lock, 2-prompt trial, and Pro bypass', () => {
  assert.deepEqual(
    evaluateAccountChatAccess({ account: null, relatedRecords: [], suppliedLicenseRecord: null }),
    { allowed: false, code: 'AUTH_REQUIRED', trialPromptsRemaining: 0 }
  );

  assert.deepEqual(
    evaluateAccountChatAccess({
      account: { subscription_status: 'free', trial_prompts_remaining: 2, is_banned: 0 },
      relatedRecords: [],
      suppliedLicenseRecord: null,
    }),
    { allowed: true, tier: 'free', trialPromptsRemaining: 2 }
  );

  assert.deepEqual(
    evaluateAccountChatAccess({
      account: { subscription_status: 'free', trial_prompts_remaining: 0, is_banned: 0 },
      relatedRecords: [],
      suppliedLicenseRecord: null,
    }),
    { allowed: false, code: 'TRIAL_EXHAUSTED', trialPromptsRemaining: 0 }
  );

  assert.deepEqual(
    evaluateAccountChatAccess({
      account: { subscription_status: 'pro', trial_prompts_remaining: 0, is_banned: 0 },
      relatedRecords: [],
      suppliedLicenseRecord: null,
    }),
    { allowed: true, tier: 'pro', trialPromptsRemaining: 0 }
  );

  assert.deepEqual(
    evaluateAccountChatAccess({
      account: { subscription_status: 'pro', trial_prompts_remaining: 2, is_banned: 1 },
      relatedRecords: [],
      suppliedLicenseRecord: null,
    }),
    { allowed: false, code: 'BANNED', trialPromptsRemaining: 0 }
  );
});

test('clampMaxTokens strictly caps every Venice AI response at 600 tokens', () => {
  assert.equal(STRICT_MAX_OUTPUT_TOKENS, 600);
  assert.equal(clampMaxTokens(undefined), 600);
  assert.equal(clampMaxTokens(2000), 600);
  assert.equal(clampMaxTokens(601), 600);
  assert.equal(clampMaxTokens(600), 600);
  assert.equal(clampMaxTokens(350), 350);
  assert.equal(clampMaxTokens(0), 600);
  assert.equal(clampMaxTokens(-50), 600);
});

test('formatProLicenseKey produces WORM-PRO-XXXXXX format and isLicenseKeyExpired checks timestamps', () => {
  const key = formatProLicenseKey([1, 4, 7, 10, 15, 22]);
  assert.match(key, /^WORM-PRO-[A-Z0-9]{6}$/);

  const now = Date.UTC(2026, 5, 15, 12, 0, 0);
  assert.equal(isLicenseKeyExpired(null, now), false);
  assert.equal(isLicenseKeyExpired('2026-06-20T00:00:00.000Z', now), false);
  assert.equal(isLicenseKeyExpired('2026-06-10T00:00:00.000Z', now), true);
});

