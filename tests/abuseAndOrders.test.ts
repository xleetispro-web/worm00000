import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDbPath = path.join(os.tmpdir(), `wormgpt-abuse-orders-test-${process.pid}-${Date.now()}.db`);
process.env.DB_PATH = tempDbPath;

const dbMod = await import('../server/db');
const licenseMod = await import('../server/licenseDb');
const aiMod = await import('../server/ai');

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

test('multi-account trial generation on the same device or IP is blocked and logs an open admin abuse alert', () => {
  const sharedFp = 'fp-shared-device-999';
  const sharedIp = '198.51.100.42';

  const { account: origAccount } = dbMod.createAccount({
    name: 'Original User',
    email: 'orig.user@example.com',
    telegramUsername: '@origuser',
    passwordHash: 'scrypt:dummyhash1',
    ipAddress: sharedIp,
    deviceFingerprint: sharedFp,
    userAgent: 'unit-test',
  });

  const first = licenseMod.generateFreeTrialKeyForAccount(origAccount.id, {
    ipAddress: sharedIp,
    deviceFingerprint: sharedFp,
  });
  assert.equal(first.ok, true);
  assert.equal(licenseMod.countOpenTrialAbuseAlerts(), 0);

  // Create second account on the same device fingerprint (different IP)
  const { account: dupDeviceAcc } = dbMod.createAccount({
    name: 'Duplicate Device User',
    email: 'dup.device@example.com',
    telegramUsername: '@dupdevice',
    passwordHash: 'scrypt:dummyhash2',
    ipAddress: '198.51.100.88',
    deviceFingerprint: sharedFp,
    userAgent: 'unit-test',
  });

  const blockedDevice = licenseMod.generateFreeTrialKeyForAccount(dupDeviceAcc.id, {
    ipAddress: '198.51.100.88',
    deviceFingerprint: sharedFp,
  });
  assert.equal(blockedDevice.ok, false);
  if (blockedDevice.ok) return;

  assert.equal(blockedDevice.code, 'TRIAL_ABUSE_BLOCKED');
  assert.equal(
    blockedDevice.error,
    'Free trial limit already used on this device. Please upgrade to a Pro License Key to continue.'
  );
  assert.ok(blockedDevice.alertId && blockedDevice.alertId > 0);
  assert.equal(licenseMod.countOpenTrialAbuseAlerts(), 1);

  const alerts = licenseMod.listTrialAbuseAlerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].original_email, 'orig.user@example.com');
  assert.equal(alerts[0].duplicate_email, 'dup.device@example.com');
  assert.equal(alerts[0].matched_on, 'device');
  assert.equal(alerts[0].status, 'open');

  // Admin bans the duplicate user via one-click action
  const banRes = licenseMod.handleTrialAbuseAlertAction(alerts[0].id, 'ban_user');
  assert.equal(banRes.ok, true);
  if (!banRes.ok) return;
  assert.equal(banRes.alert.status, 'banned');
  assert.equal(licenseMod.countOpenTrialAbuseAlerts(), 0);

  const reloadedDup = dbMod.findAccountById(dupDeviceAcc.id);
  assert.equal(reloadedDup?.is_banned, 1);

  // Create third account on same IP (different device fingerprint) and test block_device action
  const { account: dupIpAcc } = dbMod.createAccount({
    name: 'Duplicate IP User',
    email: 'dup.ip@example.com',
    telegramUsername: '@dupip',
    passwordHash: 'scrypt:dummyhash3',
    ipAddress: sharedIp,
    deviceFingerprint: 'fp-other-device-777',
    userAgent: 'unit-test',
  });

  const blockedIp = licenseMod.generateFreeTrialKeyForAccount(dupIpAcc.id, {
    ipAddress: sharedIp,
    deviceFingerprint: 'fp-other-device-777',
  });
  assert.equal(blockedIp.ok, false);
  if (blockedIp.ok) return;
  assert.equal(blockedIp.code, 'TRIAL_ABUSE_BLOCKED');
  assert.equal(licenseMod.countOpenTrialAbuseAlerts(), 1);

  const blockRes = licenseMod.handleTrialAbuseAlertAction(blockedIp.alertId!, 'block_device');
  assert.equal(blockRes.ok, true);
  if (!blockRes.ok) return;
  assert.equal(blockRes.alert.status, 'blocked');
  assert.equal(licenseMod.countOpenTrialAbuseAlerts(), 0);

  const blockedRecord = dbMod.isIpPermanentlyBlocked(sharedIp);
  assert.ok(blockedRecord, 'IP should be added to blocked_ips after block_device action');
});

test('getUserOrdersSummary returns current subscription, active/pending key, remaining prompts, and order history', () => {
  const { account } = dbMod.createAccount({
    name: 'Orders User',
    email: 'orders.user@example.com',
    telegramUsername: '@ordersuser',
    passwordHash: 'scrypt:dummyhash3',
    ipAddress: '203.0.113.77',
    deviceFingerprint: 'fp-orders-user-777',
    userAgent: 'unit-test',
  });

  // Claim trial key first
  const trial = licenseMod.generateFreeTrialKeyForAccount(account.id, {
    ipAddress: '203.0.113.77',
    deviceFingerprint: 'fp-orders-user-777',
  });
  assert.equal(trial.ok, true);
  if (!trial.ok) return;

  const summaryTrial = licenseMod.getUserOrdersSummary(account.id);
  assert.ok(summaryTrial);
  assert.equal(summaryTrial.currentPlanLabel, 'Free Trial (2 Prompts)');
  assert.equal(summaryTrial.activeOrPendingKey, trial.trialKey);
  assert.equal(summaryTrial.activeOrPendingStatus, 'active');
  assert.equal(summaryTrial.remainingPrompts, 2);
  assert.equal(summaryTrial.orders.length, 1);

  // Request a 1-Month Pro key (pending admin approval)
  const pendingReq = licenseMod.createPendingPremiumKeyRequest({
    accountId: account.id,
    userEmail: account.email,
    plan: 'monthly',
    source: 'crypto_USDT_TRC20',
  });
  assert.equal(pendingReq.ok, true);
  if (!pendingReq.ok) return;

  const summaryWithPending = licenseMod.getUserOrdersSummary(account.id);
  assert.ok(summaryWithPending);
  assert.equal(summaryWithPending.orders.length, 2);
  assert.ok(
    summaryWithPending.orders.some(
      (o) => o.licenseKey === pendingReq.record.key_code && o.status === 'pending'
    )
  );

  // Approve Pro key -> current plan switches to 1-Month Pro
  licenseMod.updateLicenseKeyStatus(pendingReq.record.id, 'active');
  const summaryPro = licenseMod.getUserOrdersSummary(account.id);
  assert.ok(summaryPro);
  assert.equal(summaryPro.currentPlanLabel, '1-Month Pro');
  assert.equal(summaryPro.subscriptionStatus, 'pro');
  assert.equal(summaryPro.activeOrPendingKey, pendingReq.record.key_code);
  assert.equal(summaryPro.activeOrPendingStatus, 'active');
  assert.ok(summaryPro.expiresAt, '1-Month Pro should expose an expiry timestamp');
});

test('sanitizeUserFacingEngineError strips all third-party provider names and raw upstream errors', () => {
  const samples = [
    new Error('Venice AI returned HTTP 401: Invalid VENICE_API_KEY'),
    new Error('OpenAI upstream error 429: quota exceeded'),
    new Error('Gemini API_KEY missing in process.env'),
    new Error('AI_ENGINE_NOT_CONFIGURED'),
    new Error('ENGINE_HTTP_429'),
    new Error('ENGINE_HTTP_503'),
    new Error('ENGINE_EMPTY_STREAM'),
  ];

  for (const err of samples) {
    const out = aiMod.sanitizeUserFacingEngineError(err);
    assert.ok(out.length > 10, 'error message should be human-readable');
    assert.doesNotMatch(out, /venice|openai|gemini|api_key|api key|401|429|503/i);
    assert.match(out, /WormGPT/i);
  }
});
