import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Fingerprint,
  Globe,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  UserX,
  XCircle,
} from 'lucide-react';
import type { TrialAbuseAlert } from '../shared/types';

interface AdminAbuseAlertsTabProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshOverview?: () => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function formatAlertDate(iso: string | null): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getMatchedOnLabel(matchedOn: TrialAbuseAlert['matched_on']): string {
  if (matchedOn === 'both') return 'Device & IP Match';
  if (matchedOn === 'device') return 'Same Device Fingerprint';
  return 'Same IP Address';
}

export const AdminAbuseAlertsTab: React.FC<AdminAbuseAlertsTabProps> = ({
  onNotify,
  onRefreshOverview,
}) => {
  const [alerts, setAlerts] = useState<TrialAbuseAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'open' | 'banned' | 'blocked' | 'dismissed'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/abuse-alerts', { credentials: 'include' });
      const data = (await res.json()) as {
        ok?: boolean;
        alerts?: TrialAbuseAlert[];
        message?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Failed to load abuse alerts.');
        return;
      }
      setAlerts(data.alerts ?? []);
    } catch {
      onNotify('error', 'Network error while loading abuse alerts.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleAction = async (
    alert: TrialAbuseAlert,
    action: 'ban_user' | 'block_device' | 'dismiss'
  ) => {
    setBusyId(alert.id);
    try {
      const res = await fetch(`/api/admin/abuse-alerts/${alert.id}/action`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        alert?: TrialAbuseAlert;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Could not apply moderation action.');
        return;
      }
      if (data.alert) {
        setAlerts((prev) => prev.map((row) => (row.id === alert.id ? data.alert! : row)));
      } else {
        await loadAlerts();
      }
      const msg =
        action === 'ban_user'
          ? `Banned duplicate account ${alert.duplicate_email} and revoked active sessions.`
          : action === 'block_device'
          ? `Blocked device fingerprint & IP ${alert.ip_address} and banned linked accounts.`
          : `Alert #${alert.id} dismissed.`;
      onNotify('success', msg);
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while executing security action.');
    } finally {
      setBusyId(null);
    }
  };

  const openCount = alerts.filter((a) => a.status === 'open').length;
  const resolvedCount = alerts.length - openCount;
  const filtered = alerts.filter((a) => (filter === 'all' ? true : a.status === filter));

  return (
    <div data-testid="admin-abuse-alerts-tab" className="space-y-6">
      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div
          className={`rounded-2xl border p-4 ${
            openCount > 0
              ? 'border-[#EF4444]/45 bg-gradient-to-br from-[#180A0D] to-[#0B0B10] shadow-[0_0_28px_rgba(239,68,68,0.14)]'
              : 'border-[#1A1A24] bg-[#0B0B10]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A1A1AA]">Open Abuse Alerts</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/15 text-[#EF4444]">
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          </div>
          <div
            data-testid="abuse-alerts-open-count"
            className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#EF4444]"
          >
            {openCount}
          </div>
          <div className="mt-1 text-[11px] text-[#71717A]">
            Multi-account trial farming attempts awaiting action
          </div>
        </div>

        <div className="rounded-2xl border border-[#1A1A24] bg-[#0B0B10] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A1A1AA]">Total Duplicate Attempts</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]">
              <ShieldAlert className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#FAFAFA]">
            {alerts.length}
          </div>
          <div className="mt-1 text-[11px] text-[#71717A]">
            Blocked automatically before issuing a second trial key
          </div>
        </div>

        <div className="rounded-2xl border border-[#1A1A24] bg-[#0B0B10] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#A1A1AA]">Resolved / Actioned</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#10B981]">
            {resolvedCount}
          </div>
          <div className="mt-1 text-[11px] text-[#71717A]">
            Users banned, devices blocked, or alerts dismissed
          </div>
        </div>
      </div>

      {/* Main Feed Card */}
      <section className="overflow-hidden rounded-2xl border border-[#1A1A24] bg-[#0B0B10]/95">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#181820] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
              Abuse &amp; Duplicate Account Alerts
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Triggered whenever a second account on an already-used device fingerprint or IP attempts to claim a Free Trial key.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-[#1E1E28] bg-[#07070A] p-1">
              {(['all', 'open', 'banned', 'blocked', 'dismissed'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                    filter === tab
                      ? 'bg-[#EF4444]/20 text-[#FAFAFA] border border-[#EF4444]/40'
                      : 'text-[#71717A] hover:text-[#FAFAFA] border border-transparent'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadAlerts}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#22222B] bg-[#0D0D13] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] hover:border-[#343442] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#EF4444]' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#181820]">
          {loading ? (
            <div className="px-5 py-12 text-center text-sm text-[#71717A]">
              Loading multi-account abuse alerts...
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#10B981]/60" />
              <p className="mt-2 text-sm font-medium text-[#D4D4D8]">
                {filter === 'all'
                  ? 'No multi-account free trial abuse alerts recorded.'
                  : `No "${filter}" abuse alerts found.`}
              </p>
              <p className="mt-1 text-xs text-[#71717A]">
                Duplicate trial attempts from the same device or IP are automatically blocked and logged here in real time.
              </p>
            </div>
          ) : (
            filtered.map((alert) => {
              const isOpen = alert.status === 'open';
              const isBusy = busyId === alert.id;
              return (
                <article
                  key={alert.id}
                  data-testid={`abuse-alert-row-${alert.id}`}
                  className={`p-5 transition-colors ${
                    isOpen ? 'bg-[#EF4444]/[0.03] hover:bg-[#EF4444]/[0.05]' : 'hover:bg-[#101016]/60'
                  }`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-3">
                      {/* Header Badges */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#71717A]">
                          ALERT #{alert.id}
                        </span>
                        {alert.status === 'open' && (
                          <span
                            data-testid={`abuse-alert-status-${alert.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/50 bg-[#EF4444]/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]"
                          >
                            <AlertTriangle className="h-3 w-3 text-[#EF4444]" />
                            High Priority · Open
                          </span>
                        )}
                        {alert.status === 'banned' && (
                          <span
                            data-testid={`abuse-alert-status-${alert.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FCD34D]"
                          >
                            <UserX className="h-3 w-3" />
                            User Banned
                          </span>
                        )}
                        {alert.status === 'blocked' && (
                          <span
                            data-testid={`abuse-alert-status-${alert.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]"
                          >
                            <ShieldBan className="h-3 w-3" />
                            Device &amp; IP Blocked
                          </span>
                        )}
                        {alert.status === 'dismissed' && (
                          <span
                            data-testid={`abuse-alert-status-${alert.id}`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#272732] bg-[#14141B] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#A1A1AA]"
                          >
                            <XCircle className="h-3 w-3" />
                            Dismissed
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FCD34D]">
                          {getMatchedOnLabel(alert.matched_on)}
                        </span>
                      </div>

                      {/* Both Email Addresses */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-[#1E1E28] bg-[#07070A] p-3">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                            Original Account (Trial Used)
                          </div>
                          <div
                            data-testid={`abuse-original-email-${alert.id}`}
                            className="mt-1 font-mono text-xs font-semibold text-[#E4E4E7] break-all"
                          >
                            {alert.original_email}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[#EF4444]/35 bg-[#12080B] p-3">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FCA5A5]">
                            Duplicate Attempt Account (Blocked)
                          </div>
                          <div
                            data-testid={`abuse-duplicate-email-${alert.id}`}
                            className="mt-1 font-mono text-xs font-semibold text-[#FAFAFA] break-all"
                          >
                            {alert.duplicate_email}
                          </div>
                        </div>
                      </div>

                      {/* Device Fingerprint, IP & Timestamp */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#A1A1AA]">
                        <span className="inline-flex items-center gap-1.5 font-mono">
                          <Fingerprint className="h-3.5 w-3.5 text-[#EF4444]" />
                          <span className="text-[#71717A]">Device:</span>
                          <span className="text-[#E4E4E7] break-all">
                            {alert.device_fingerprint || 'unknown'}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono">
                          <Globe className="h-3.5 w-3.5 text-[#38BDF8]" />
                          <span className="text-[#71717A]">IP:</span>
                          <span className="text-[#E4E4E7]">{alert.ip_address || 'unknown'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-[#71717A]" />
                          <span>{formatAlertDate(alert.created_at)}</span>
                        </span>
                      </div>

                      {!isOpen && alert.action_taken && (
                        <p className="text-xs text-[#9CA3AF]">
                          Action taken: <span className="text-[#E4E4E7]">{alert.action_taken}</span>
                          {alert.resolved_at ? ` · ${formatAlertDate(alert.resolved_at)}` : ''}
                        </p>
                      )}
                    </div>

                    {/* One-Click Moderation Buttons */}
                    {isOpen && (
                      <div className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-stretch lg:w-48 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid={`ban-abuse-user-btn-${alert.id}`}
                          onClick={() => handleAction(alert, 'ban_user')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#EF4444]/50 bg-[#EF4444] px-3 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>{isBusy ? 'Working...' : 'Ban User'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid={`block-abuse-device-btn-${alert.id}`}
                          onClick={() => handleAction(alert, 'block_device')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/12 px-3 py-2 text-xs font-semibold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/22 disabled:opacity-60 cursor-pointer"
                        >
                          <ShieldBan className="h-3.5 w-3.5" />
                          <span>Block Device / IP</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid={`dismiss-abuse-alert-btn-${alert.id}`}
                          onClick={() => handleAction(alert, 'dismiss')}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#242429] bg-[#0D0D13] px-3 py-2 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#3A3A46] hover:text-[#FAFAFA] disabled:opacity-60 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
