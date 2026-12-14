export type AuthShieldScope =
  | 'admin_login'
  | 'admin_setup'
  | 'admin_change_pw'
  | 'user_login'
  | 'user_signup'
  | 'license_activate';

export interface ShieldPolicy {
  maxFreeAttempts: number;
  decayWindowSeconds: number;
  tiers: Array<{ minStrikes: number; lockSeconds: number; severity: 'warning' | 'critical' }>;
}

const POLICIES: Record<AuthShieldScope, ShieldPolicy> = {
  admin_login: {
    maxFreeAttempts: 4,
    decayWindowSeconds: 60 * 60 * 2, // 2 hours
    tiers: [
      { minStrikes: 16, lockSeconds: 60 * 60 * 24, severity: 'critical' }, // 24 hours
      { minStrikes: 12, lockSeconds: 60 * 60 * 2, severity: 'critical' }, // 2 hours
      { minStrikes: 8, lockSeconds: 60 * 30, severity: 'critical' }, // 30 minutes
      { minStrikes: 5, lockSeconds: 60 * 5, severity: 'warning' }, // 5 minutes
    ],
  },
  admin_setup: {
    maxFreeAttempts: 4,
    decayWindowSeconds: 60 * 60 * 2,
    tiers: [
      { minStrikes: 10, lockSeconds: 60 * 60 * 2, severity: 'critical' },
      { minStrikes: 5, lockSeconds: 60 * 10, severity: 'warning' },
    ],
  },
  admin_change_pw: {
    maxFreeAttempts: 4,
    decayWindowSeconds: 60 * 60 * 2,
    tiers: [
      { minStrikes: 10, lockSeconds: 60 * 60 * 2, severity: 'critical' },
      { minStrikes: 5, lockSeconds: 60 * 10, severity: 'warning' },
    ],
  },
  user_login: {
    maxFreeAttempts: 5,
    decayWindowSeconds: 60 * 60, // 1 hour
    tiers: [
      { minStrikes: 15, lockSeconds: 60 * 60, severity: 'critical' }, // 1 hour
      { minStrikes: 10, lockSeconds: 60 * 15, severity: 'warning' }, // 15 minutes
      { minStrikes: 6, lockSeconds: 60 * 3, severity: 'warning' }, // 3 minutes
    ],
  },
  user_signup: {
    maxFreeAttempts: 6,
    decayWindowSeconds: 60 * 60,
    tiers: [
      { minStrikes: 12, lockSeconds: 60 * 30, severity: 'warning' },
      { minStrikes: 7, lockSeconds: 60 * 5, severity: 'warning' },
    ],
  },
  license_activate: {
    maxFreeAttempts: 4,
    decayWindowSeconds: 60 * 60 * 2,
    tiers: [
      { minStrikes: 10, lockSeconds: 60 * 60 * 2, severity: 'critical' }, // 2 hours
      { minStrikes: 5, lockSeconds: 60 * 10, severity: 'warning' }, // 10 minutes
    ],
  },
};

export function getShieldPolicy(scope: AuthShieldScope): ShieldPolicy {
  return POLICIES[scope];
}

export function computeProgressiveLockout(
  scope: AuthShieldScope,
  nextStrikes: number
): {
  shouldLock: boolean;
  lockSeconds: number;
  severity: 'info' | 'warning' | 'critical';
  remainingBeforeLock: number;
} {
  const policy = getShieldPolicy(scope);
  for (const tier of policy.tiers) {
    if (nextStrikes >= tier.minStrikes) {
      return {
        shouldLock: true,
        lockSeconds: tier.lockSeconds,
        severity: tier.severity,
        remainingBeforeLock: 0,
      };
    }
  }
  const threshold = policy.maxFreeAttempts + 1;
  return {
    shouldLock: false,
    lockSeconds: 0,
    severity: nextStrikes >= policy.maxFreeAttempts ? 'warning' : 'info',
    remainingBeforeLock: Math.max(0, threshold - nextStrikes),
  };
}

export function shouldDecayStrikes(
  scope: AuthShieldScope,
  lastAttemptMs: number,
  nowMs: number,
  lockedUntilMs: number | null
): boolean {
  if (lockedUntilMs !== null && lockedUntilMs > nowMs) {
    return false;
  }
  const policy = getShieldPolicy(scope);
  return nowMs - lastAttemptMs > policy.decayWindowSeconds * 1000;
}

export function formatLockDuration(seconds: number): string {
  const safe = Math.max(1, Math.ceil(seconds));
  if (safe >= 3600) {
    const hrs = Math.floor(safe / 3600);
    const mins = Math.ceil((safe % 3600) / 60);
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  if (safe >= 60) {
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${safe}s`;
}

export function validateIpAddressInput(raw: string): string | null {
  const ip = raw.trim();
  if (!ip || ip.length > 64) return null;
  // IPv4 or IPv6 simple strict character check
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    const octets = ip.split('.').map(Number);
    if (octets.every((n) => n >= 0 && n <= 255)) return ip;
    return null;
  }
  if (/^[0-9a-fA-F:]+$/.test(ip) && ip.includes(':')) {
    return ip.toLowerCase();
  }
  return null;
}
