import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProgressiveLockout,
  formatLockDuration,
  shouldDecayStrikes,
  validateIpAddressInput,
} from '../src/shared/bruteForcePolicy.ts';

describe('Brute-Force Shield Policy', () => {
  it('enforces progressive escalating lockouts for admin_login', () => {
    const s1 = computeProgressiveLockout('admin_login', 1);
    assert.equal(s1.shouldLock, false);
    assert.equal(s1.remainingBeforeLock, 4);

    const s4 = computeProgressiveLockout('admin_login', 4);
    assert.equal(s4.shouldLock, false);
    assert.equal(s4.remainingBeforeLock, 1);

    const s5 = computeProgressiveLockout('admin_login', 5);
    assert.equal(s5.shouldLock, true);
    assert.equal(s5.lockSeconds, 300);

    const s8 = computeProgressiveLockout('admin_login', 8);
    assert.equal(s8.shouldLock, true);
    assert.equal(s8.lockSeconds, 1800);
    assert.equal(s8.severity, 'critical');

    const s12 = computeProgressiveLockout('admin_login', 12);
    assert.equal(s12.lockSeconds, 7200);

    const s16 = computeProgressiveLockout('admin_login', 16);
    assert.equal(s16.lockSeconds, 86400);
  });

  it('decays old strikes only when lockout is expired and decay window elapsed', () => {
    const now = Date.now();
    assert.equal(
      shouldDecayStrikes('admin_login', now - 10_000, now, now + 60_000),
      false
    );
    assert.equal(
      shouldDecayStrikes('admin_login', now - 3 * 3600 * 1000, now, null),
      true
    );
    assert.equal(
      shouldDecayStrikes('admin_login', now - 30 * 60 * 1000, now, null),
      false
    );
  });

  it('validates IPv4 and IPv6 addresses strictly', () => {
    assert.equal(validateIpAddressInput('192.168.1.44'), '192.168.1.44');
    assert.equal(validateIpAddressInput('2001:db8::1'), '2001:db8::1');
    assert.equal(validateIpAddressInput('999.1.1.1'), null);
    assert.equal(validateIpAddressInput('not-an-ip; DROP TABLE'), null);
  });

  it('formats lockout durations cleanly', () => {
    assert.equal(formatLockDuration(45), '45s');
    assert.equal(formatLockDuration(300), '5m');
    assert.equal(formatLockDuration(7200), '2h');
  });
});
