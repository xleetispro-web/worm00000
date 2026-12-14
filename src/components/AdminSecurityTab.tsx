import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { SecurityShieldSummary } from '../shared/types';

interface AdminSecurityTabProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshOverview?: () => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function scopeLabel(scope: string): string {
  switch (scope) {
    case 'admin_login':
      return 'Admin / Manager Login';
    case 'admin_setup':
      return 'Admin Setup';
    case 'admin_change_pw':
      return 'Admin Password Change';
    case 'user_login':
      return 'User Login';
    case 'user_signup':
      return 'User Signup';
    case 'license_activate':
      return 'License Key';
    case 'global':
      return 'Global Shield';
    default:
      return scope;
  }
}

export const AdminSecurityTab: React.FC<AdminSecurityTabProps> = ({
  onNotify,
  onRefreshOverview,
}) => {
  const [summary, setSummary] = useState<SecurityShieldSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Manual permanent IP block form
  const [ipInput, setIpInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [blockingIp, setBlockingIp] = useState(false);

  // Local 1-second ticker so active lockout countdowns animate smoothly
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const loadSecurityData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/security', { credentials: 'include' });
      if (!res.ok) {
        onNotify('error', 'Failed to load Security Shield data.');
        return;
      }
      const data = (await res.json()) as SecurityShieldSummary;
      setSummary(data);
      setElapsedSeconds(0);
    } catch {
      onNotify('error', 'Network error while loading Security Shield data.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadSecurityData();
  }, [loadSecurityData]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleUnlockBucket = async (bucketKey: string) => {
    setBusyKey(bucketKey);
    try {
      const res = await fetch('/api/admin/security/unlock', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ bucketKey }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { message?: string };
        onNotify('error', err.message || 'Unable to unlock bucket.');
        return;
      }
      onNotify('success', 'Brute-force lockout cleared immediately.');
      await loadSecurityData();
      onRefreshOverview?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlockAll = async () => {
    setBusyKey('unlock_all');
    try {
      const res = await fetch('/api/admin/security/unlock-all', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      const data = (await res.json()) as { ok?: boolean; cleared?: number; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Failed to clear active lockouts.');
        return;
      }
      onNotify('success', `Cleared ${data.cleared ?? 0} active lockout(s).`);
      await loadSecurityData();
      onRefreshOverview?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleBlockIp = async (ipAddress: string, reason: string) => {
    const trimmed = ipAddress.trim();
    if (!trimmed) {
      onNotify('error', 'Enter an IPv4 or IPv6 address to block.');
      return;
    }
    setBlockingIp(true);
    setBusyKey(`block:${trimmed}`);
    try {
      const res = await fetch('/api/admin/security/block-ip', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ ipAddress: trimmed, reason: reason.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Failed to block IP address.');
        return;
      }
      setIpInput('');
      setReasonInput('');
      onNotify('success', `IP ${trimmed} permanently blocked across all authentication endpoints.`);
      await loadSecurityData();
      onRefreshOverview?.();
    } finally {
      setBlockingIp(false);
      setBusyKey(null);
    }
  };

  const handleUnblockIp = async (ipAddress: string) => {
    setBusyKey(`unblock:${ipAddress}`);
    try {
      const res = await fetch('/api/admin/security/unblock-ip', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ ipAddress }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { message?: string };
        onNotify('error', err.message || 'Failed to unblock IP address.');
        return;
      }
      onNotify('success', `IP ${ipAddress} removed from permanent blocklist.`);
      await loadSecurityData();
      onRefreshOverview?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearEvents = async () => {
    setBusyKey('clear_events');
    try {
      const res = await fetch('/api/admin/security/events', {
        method: 'DELETE',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      const data = (await res.json()) as { ok?: boolean; cleared?: number };
      if (!res.ok || !data.ok) {
        onNotify('error', 'Failed to clear security audit feed.');
        return;
      }
      onNotify('success', `Cleared ${data.cleared ?? 0} security audit event(s).`);
      await loadSecurityData();
    } finally {
      setBusyKey(null);
    }
  };

  const activeLockouts = summary?.activeLockouts ?? [];
  const blockedIps = summary?.blockedIps ?? [];
  const recentEvents = summary?.recentEvents ?? [];

  return (
    <div data-testid="security-shield-panel" className="space-y-6">
      {/* Shield Status Hero Banner */}
      <section className="rounded-xl border border-[#EF4444]/30 bg-gradient-to-br from-[#161013] via-[#141417] to-[#0D1312] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-md border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#10B981]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>SUPER BRUTE-FORCE SHIELD · ACTIVE</span>
            </div>
            <h2 className="mt-3 font-display text-lg sm:text-xl font-semibold text-[#FAFAFA]">
              Adaptive Progressive Lockout &amp; IP Threat Defense
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
              Persistent SQLite lockout protection defends Super Admin Login, Manager Login, Admin Password Change,
              User Login/Signup, and License Key activation — even across server restarts.
            </p>
            <p className="mt-1.5 text-[11px] text-[#71717A]">
              (Iska kaam: Agar koi hacker ya bot baar-baar galat password ya fake license key try kare, toh uska IP aur
              account automatic progressive time ke liye lock ho jata hai — 5m se 24 ghante tak, aur aap chahein to us IP
              ko permanent block bhi kar sakte hain)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadSecurityData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Shield</span>
            </button>
            <button
              type="button"
              data-testid="unlock-all-lockouts-btn"
              onClick={handleUnlockAll}
              disabled={busyKey === 'unlock_all' || activeLockouts.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 text-xs font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 disabled:opacity-40 cursor-pointer"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>Unlock All ({activeLockouts.length})</span>
            </button>
          </div>
        </div>

        {/* Escalation Tiers Bar */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#242429] pt-4 sm:grid-cols-3">
          <div className="rounded-lg border border-[#242429] bg-[#09090B]/80 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#EF4444]">
              Admin &amp; Manager Shield
            </div>
            <div className="mt-1 font-mono text-xs text-[#FAFAFA]">
              5 fails → 5m · 8 → 30m · 12 → 2h · 16+ → 24h
            </div>
          </div>
          <div className="rounded-lg border border-[#242429] bg-[#09090B]/80 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#F59E0B]">
              User Auth Shield
            </div>
            <div className="mt-1 font-mono text-xs text-[#FAFAFA]">
              6 fails → 3m · 10 → 15m · 15+ → 1h
            </div>
          </div>
          <div className="rounded-lg border border-[#242429] bg-[#09090B]/80 px-3.5 py-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#38BDF8]">
              License Key Guessing Shield
            </div>
            <div className="mt-1 font-mono text-xs text-[#FAFAFA]">
              5 fails → 10m · 10+ → 2h
            </div>
          </div>
        </div>
      </section>

      {/* 4 Threat KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          {
            label: 'Active Lockouts',
            hint: '(Abhi kitne IPs/accounts temporarily locked hain)',
            value: summary?.stats.activeLockouts ?? 0,
            accent: (summary?.stats.activeLockouts ?? 0) > 0 ? 'text-[#EF4444]' : 'text-[#10B981]',
          },
          {
            label: 'Permanent IP Blocks',
            hint: '(Kitne hacker IPs hamesha ke liye block hain)',
            value: summary?.stats.permanentlyBlocked ?? 0,
            accent: 'text-[#EF4444]',
          },
          {
            label: 'Failed Attempts (24h)',
            hint: '(Pichle 24 ghante me galat login/key koshish)',
            value: summary?.stats.failedLast24h ?? 0,
            accent: 'text-[#F59E0B]',
          },
          {
            label: 'Critical Alerts (24h)',
            hint: '(Lockout ya permanent block events)',
            value: summary?.stats.criticalAlerts24h ?? 0,
            accent: 'text-[#FAFAFA]',
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[#242429] bg-[#141417] p-4"
          >
            <div className="text-xs font-medium text-[#FAFAFA]">{stat.label}</div>
            <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${stat.accent}`}>
              {stat.value}
            </div>
            <div className="mt-1.5 text-[11px] leading-snug text-[#71717A]">{stat.hint}</div>
          </div>
        ))}
      </div>

      {/* Main Split: Active Lockouts + Permanent IP Blocklist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Active Lockouts */}
        <section className="lg:col-span-7 rounded-xl border border-[#242429] bg-[#141417] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242429] px-5 py-4">
            <div>
              <h3 className="flex items-center gap-2 font-display text-base font-semibold text-[#FAFAFA]">
                <Lock className="h-4 w-4 text-[#EF4444]" />
                <span>Active Brute-Force Lockouts</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-[#71717A]">
                (Iska kaam: Jo IPs abhi automatic lock hain unka live timer dekhna, unhe unlock ya permanent block karna)
              </p>
            </div>
            <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
              {activeLockouts.length} active
            </span>
          </div>

          <div className="divide-y divide-[#242429]">
            {activeLockouts.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <ShieldCheck className="mx-auto h-7 w-7 text-[#10B981]/70" />
                <p className="mt-2 text-sm font-medium text-[#FAFAFA]">No active brute-force lockouts</p>
                <p className="mt-1 text-xs text-[#71717A]">
                  All login and activation gates are clean. Repeated failures will automatically appear here.
                </p>
              </div>
            ) : (
              activeLockouts.map((row) => {
                const liveSeconds = Math.max(0, row.retry_after_seconds - elapsedSeconds);
                return (
                  <div
                    key={row.bucket_key}
                    data-testid="active-lockout-row"
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#FAFAFA]">
                          {row.bucket_key.includes(':target:')
                            ? row.target_identifier || row.ip_address || 'Account Target'
                            : row.ip_address || 'Unknown IP'}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            row.bucket_key.includes(':target:')
                              ? 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FCD34D]'
                              : 'border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#7DD3FC]'
                          }`}
                        >
                          {row.bucket_key.includes(':target:') ? 'Account Lock' : 'IP Lock'}
                        </span>
                        <span className="rounded border border-[#EF4444]/35 bg-[#EF4444]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FCA5A5]">
                          {scopeLabel(row.scope)}
                        </span>
                        {!row.bucket_key.includes(':target:') && row.target_identifier && (
                          <span className="font-mono text-[11px] text-[#A1A1AA] truncate">
                            target: {row.target_identifier}
                          </span>
                        )}
                        {row.bucket_key.includes(':target:') && row.ip_address && (
                          <span className="font-mono text-[11px] text-[#A1A1AA] truncate">
                            from IP: {row.ip_address}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#A1A1AA]">
                        <span className="text-[#EF4444] font-semibold tabular-nums">
                          {row.failed_attempts} failed attempts
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#F59E0B] tabular-nums">
                          <Clock className="h-3 w-3" />
                          <span>{liveSeconds > 0 ? `${formatCountdown(liveSeconds)} left` : 'Expired'}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid="unlock-bucket-btn"
                        disabled={busyKey === row.bucket_key}
                        onClick={() => handleUnlockBucket(row.bucket_key)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1.5 text-xs font-medium text-[#10B981] hover:bg-[#10B981]/20 disabled:opacity-50 cursor-pointer"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        <span>Unlock</span>
                      </button>
                      {row.ip_address && (
                        <button
                          type="button"
                          disabled={busyKey === `block:${row.ip_address}`}
                          onClick={() =>
                            handleBlockIp(
                              row.ip_address,
                              `Escalated from ${row.failed_attempts} failed attempts (${row.scope})`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1.5 text-xs font-medium text-[#FCA5A5] hover:bg-[#EF4444]/20 disabled:opacity-50 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Perm Block</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Permanent IP Blocklist */}
        <section className="lg:col-span-5 rounded-xl border border-[#242429] bg-[#141417] overflow-hidden flex flex-col">
          <div className="border-b border-[#242429] px-5 py-4">
            <h3 className="flex items-center gap-2 font-display text-base font-semibold text-[#FAFAFA]">
              <Ban className="h-4 w-4 text-[#EF4444]" />
              <span>Permanent IP Blocklist</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-[#71717A]">
              (Iska kaam: Kisi bhi suspicious IP ko hamesha ke liye block karna — aapka khud ka IP galti se block nahi hoga)
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBlockIp(ipInput, reasonInput);
            }}
            className="border-b border-[#242429] bg-[#101014] p-4 space-y-3"
          >
            <div>
              <label htmlFor="block-ip-input" className="mb-1 block text-[11px] font-medium text-[#A1A1AA]">
                IPv4 or IPv6 Address
              </label>
              <input
                id="block-ip-input"
                type="text"
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="e.g. 203.0.113.77"
                data-testid="block-ip-input"
                className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 font-mono text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="block-reason-input" className="mb-1 block text-[11px] font-medium text-[#A1A1AA]">
                Reason (optional)
              </label>
              <input
                id="block-reason-input"
                type="text"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="Repeated admin brute-force attack"
                data-testid="block-ip-reason-input"
                className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={blockingIp || !ipInput.trim()}
              data-testid="block-ip-submit-btn"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EF4444] px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>{blockingIp ? 'Blocking IP...' : 'Block IP Permanently'}</span>
            </button>
          </form>

          <div className="divide-y divide-[#242429] max-h-[340px] overflow-y-auto">
            {blockedIps.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#71717A]">
                No permanently blocked IPs yet.
              </div>
            ) : (
              blockedIps.map((item) => (
                <div
                  key={item.ip_address}
                  data-testid="blocked-ip-row"
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-[#FCA5A5]">
                      {item.ip_address}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">
                      {item.reason || 'Manually blocked by Super Admin'}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[#71717A]">
                      {item.created_at}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`unblock-ip-${item.ip_address}`}
                    disabled={busyKey === `unblock:${item.ip_address}`}
                    onClick={() => handleUnblockIp(item.ip_address)}
                    className="shrink-0 rounded-lg border border-[#242429] bg-[#09090B] px-2.5 py-1.5 text-[11px] font-medium text-[#FAFAFA] hover:border-[#10B981]/50 hover:text-[#10B981] disabled:opacity-50 cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Live Security Audit Feed */}
      <section className="rounded-xl border border-[#242429] bg-[#141417] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242429] px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold text-[#FAFAFA]">
              <Activity className="h-4 w-4 text-[#EF4444]" />
              <span>Live Security Audit Feed</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-[#71717A]">
              (Iska kaam: Har galat login attempt, brute-force lockout, IP block aur successful sign-in ka live record dekhna)
            </p>
          </div>
          <button
            type="button"
            onClick={handleClearEvents}
            disabled={busyKey === 'clear_events' || recentEvents.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:border-[#EF4444]/50 hover:text-[#EF4444] disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Feed</span>
          </button>
        </div>

        <div className="divide-y divide-[#242429] max-h-[420px] overflow-y-auto">
          {recentEvents.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-[#71717A]">
              No security events logged yet.
            </div>
          ) : (
            recentEvents.map((ev) => {
              const sevStyle =
                ev.severity === 'critical'
                  ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                  : ev.severity === 'warning'
                  ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FCD34D]'
                  : 'border-[#10B981]/35 bg-[#10B981]/10 text-[#6EE7B7]';
              return (
                <div
                  key={ev.id}
                  data-testid="security-event-row"
                  className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${sevStyle}`}
                      >
                        {ev.severity}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#FAFAFA]">
                        {ev.event_type}
                      </span>
                      <span className="text-[11px] text-[#71717A]">·</span>
                      <span className="text-xs text-[#A1A1AA]">{scopeLabel(ev.scope)}</span>
                      <span className="text-[11px] text-[#71717A]">·</span>
                      <span className="font-mono text-xs text-[#FAFAFA]">{ev.ip_address}</span>
                      {ev.target_identifier && (
                        <span className="font-mono text-[11px] text-[#71717A]">
                          ({ev.target_identifier})
                        </span>
                      )}
                    </div>
                    {ev.details && (
                      <p className="text-xs text-[#D4D4D8] break-words">{ev.details}</p>
                    )}
                  </div>
                  <div className="shrink-0 font-mono text-[11px] text-[#71717A] tabular-nums">
                    {ev.created_at}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
