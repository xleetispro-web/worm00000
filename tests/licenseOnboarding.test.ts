import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `wormgpt-onboarding-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = tempDbPath;

const dbMod = await import('../server/db');
const licenseMod = await import('../server/licenseDb');

after(() => {
  try {
    dbMod.db.close();
  } catch {
    // ignore close error
  }
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${tempDbPath}${suffix}`);
    } catch {
      // ignore missing sidecar
    }
  }
});

test('brand-new account starts without auto-activated trial key and can generate exactly one 2-prompt trial key', () => {
  const { account } = dbMod.createAccount({
    name: 'Fresh User',
    email: 'fresh.user@example.com',
    telegramUsername: '@freshuser',
    passwordHash: 'scrypt:dummyhash',
    ipAddress: '203.0.113.10',
    deviceFingerprint: 'fp-fresh-user-001',
    userAgent: 'unit-test',
  });

  assert.equal(account.trial_key, null);
  assert.equal(account.trial_key_claimed, 0);
  assert.equal(account.trial_prompts_remaining, 0);

  // First claim succeeds with WORM-TRIAL-XXXXXX and 2 prompts
  const firstClaim = licenseMod.generateFreeTrialKeyForAccount(account.id);
  assert.equal(firstClaim.ok, true);
  if (!firstClaim.ok) return;

  assert.match(firstClaim.trialKey, /^WORM-TRIAL-[A-Z0-9]{6}$/);
  assert.equal(firstClaim.trialPromptsRemaining, 2);
  assert.equal(firstClaim.record.key_type, 'trial');
  assert.equal(firstClaim.record.status, 'active');
  assert.equal(firstClaim.record.prompts_limit, 2);

  // Valid license resolves while prompts_used < 2
  const validInitial = licenseMod.resolveValidLicenseForAccess(firstClaim.trialKey);
  assert.ok(validInitial, 'trial key should be valid initially');
  assert.equal(validInitial.prompts_used, 0);

  // Second claim on the same account is strictly blocked
  const secondClaim = licenseMod.generateFreeTrialKeyForAccount(account.id);
  assert.equal(secondClaim.ok, false);
  if (secondClaim.ok) return;
  assert.equal(secondClaim.code, 'ALREADY_CLAIMED');

  // Exhaust 2 prompts -> license no longer resolves as valid for access
  licenseMod.recordLicenseKeyUsage(firstClaim.trialKey, 120);
  assert.ok(
    licenseMod.resolveValidLicenseForAccess(firstClaim.trialKey),
    'trial key should still be valid after 1 of 2 prompts'
  );

  licenseMod.recordLicenseKeyUsage(firstClaim.trialKey, 140);
  assert.equal(
    licenseMod.resolveValidLicenseForAccess(firstClaim.trialKey),
    null,
    'trial key must be locked after 2 of 2 prompts'
  );
});

test('requested Premium Keys start in pending status and only unlock after Admin approves', () => {
  const { account } = dbMod.createAccount({
    name: 'Pro Buyer',
    email: 'probuyer@example.com',
    telegramUsername: '@probuyer',
    passwordHash: 'scrypt:dummyhash',
    ipAddress: '203.0.113.20',
    deviceFingerprint: 'fp-pro-buyer-001',
    userAgent: 'unit-test',
  });

  const reqResult = licenseMod.createPendingPremiumKeyRequest({
    accountId: account.id,
    userEmail: account.email,
    plan: 'monthly',
    source: 'crypto_USDT_TRC20',
  });
  assert.equal(reqResult.ok, true);
  if (!reqResult.ok) return;

  const keyCode = reqResult.record.key_code;
  assert.match(keyCode, /^WORM-PRO-[A-Z0-9]{6}$/);
  assert.equal(reqResult.record.status, 'pending');
  assert.equal(reqResult.record.expires_at, null, 'expiry starts only upon admin approval');

  // Pending key must NOT unlock the engine
  assert.equal(licenseMod.resolveValidLicenseForAccess(keyCode), null);

  const attemptPending = licenseMod.activateMasterLicenseKey({
    rawKey: keyCode,
    ipAddress: '203.0.113.20',
    deviceFingerprint: 'fp-pro-buyer-001',
    accountId: account.id,
    accountEmail: account.email,
  });
  assert.equal(attemptPending.ok, false);
  if (!attemptPending.ok) {
    assert.match(attemptPending.error, /Pending Admin Approval/i);
  }

  // Re-requesting same plan reuses the existing pending key instead of spamming duplicates
  const dupReq = licenseMod.createPendingPremiumKeyRequest({
    accountId: account.id,
    userEmail: account.email,
    plan: 'monthly',
  });
  assert.equal(dupReq.ok, true);
  if (dupReq.ok) {
    assert.equal(dupReq.reused, true);
    assert.equal(dupReq.record.key_code, keyCode);
  }

  // Admin approves / activates the key -> immediately becomes active and upgrades account to Pro
  const approved = licenseMod.updateLicenseKeyStatus(reqResult.record.id, 'active');
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  assert.equal(approved.record.status, 'active');
  assert.ok(approved.record.expires_at, '30-day expiry should be set upon approval');

  const updatedAccount = dbMod.findAccountById(account.id);
  assert.equal(updatedAccount?.subscription_status, 'pro');
  assert.equal(updatedAccount?.license_key, keyCode);

  const resolvedActive = licenseMod.resolveValidLicenseForAccess(keyCode);
  assert.ok(resolvedActive, 'approved Pro key must unlock access');

  // Admin revoking the key immediately revokes Pro access
  const revoked = licenseMod.updateLicenseKeyStatus(reqResult.record.id, 'revoked');
  assert.equal(revoked.ok, true);
  if (revoked.ok) {
    assert.equal(revoked.record.status, 'revoked');
  }
  assert.equal(licenseMod.resolveValidLicenseForAccess(keyCode), null);
  const afterRevoke = dbMod.findAccountById(account.id);
  assert.equal(afterRevoke?.subscription_status, 'free');
  assert.equal(afterRevoke?.license_key, null);
});
