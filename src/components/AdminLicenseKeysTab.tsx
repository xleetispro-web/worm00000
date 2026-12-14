import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { LicenseKeyRecord, LicenseKeyStatus, LicenseKeyType } from '../shared/types';

interface AdminLicenseKeysTabProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshOverview?: () => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function formatPlanTypeBadge(keyType: LicenseKeyType, durationDays: number | null): string {
  if (keyType === 'lifetime') return 'Lifetime';
  if (keyType === 'monthly') return '1-Month (30d)';
  if (keyType === 'trial') return 'Free Trial';
  if (durationDays && durationDays > 0) return `Custom (${durationDays}d)`;
  return 'Custom';
}

function formatDateShort(iso: string | null): string {
  if (!iso) return 'Never';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const AdminLicenseKeysTab: React.FC<AdminLicenseKeysTabProps> = ({
  onNotify,
  onRefreshOverview,
}) => {
  const [licenses, setLicenses] = useState<LicenseKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | LicenseKeyStatus>('all');

  // Manual Generator form state
  const [planType, setPlanType] = useState<'monthly' | 'lifetime' | 'custom'>('monthly');
  const [customDays, setCustomDays] = useState('7');
  const [userEmail, setUserEmail] = useState('');
  const [customKeyCode, setCustomKeyCode] = useState('');
  const [generating, setGenerating] = useState(false);
  const [lastGenerated, setLastGenerated] = useState<LicenseKeyRecord | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const fetchLicenses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/licenses', { credentials: 'include' });
      if (!res.ok) {
        onNotify('error', 'Failed to load license keys.');
        return;
      }
      const data = (await res.json()) as { ok?: boolean; licenses?: LicenseKeyRecord[] };
      setLicenses(data.licenses ?? []);
    } catch {
      onNotify('error', 'Network error while fetching license keys.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void fetchLicenses();
  }, [fetchLicenses]);

  const handleCopy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      setTimeout(() => setCopiedId((prev) => (prev === tag ? null : prev)), 1600);
    } catch {
      onNotify('error', 'Could not copy license key.');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const parsedDays =
        planType === 'custom' ? Math.max(1, Math.min(3650, parseInt(customDays, 10) || 7)) : undefined;
      const res = await fetch('/api/admin/licenses/generate', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          keyType: planType,
          durationDays: parsedDays,
          userEmail: userEmail.trim(),
          customKey: customKeyCode.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        license?: LicenseKeyRecord;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.license) {
        onNotify('error', data.message || 'Could not generate license key.');
        return;
      }
      setLastGenerated(data.license);
      setUserEmail('');
      setCustomKeyCode('');
      onNotify('success', `Generated & activated key: ${data.license.key_code}`);
      await fetchLicenses();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while generating license key.');
    } finally {
      setGenerating(false);
    }
  };

  const handleStatusChange = async (record: LicenseKeyRecord, nextStatus: LicenseKeyStatus) => {
    setBusyId(record.id);
    try {
      const res = await fetch(`/api/admin/licenses/${record.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Could not update license status.');
        return;
      }
      onNotify(
        'success',
        nextStatus === 'active'
          ? `Key ${record.key_code} approved & activated — Pro access unlocked.`
          : `License ${record.key_code} marked as ${nextStatus.toUpperCase()}.`
      );
      await fetchLicenses();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while updating license status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (record: LicenseKeyRecord) => {
    setBusyId(record.id);
    try {
      const res = await fetch(`/api/admin/licenses/${record.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Failed to delete license key.');
        return;
      }
      if (lastGenerated?.id === record.id) {
        setLastGenerated(null);
      }
      onNotify('success', `Deleted license key ${record.key_code}.`);
      await fetchLicenses();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while deleting license key.');
    } finally {
      setBusyId(null);
    }
  };

  const stats = useMemo(() => {
    const pending = licenses.filter((k) => k.status === 'pending').length;
    const active = licenses.filter((k) => k.status === 'active').length;
    const revoked = licenses.filter((k) => k.status === 'revoked').length;
    const expired = licenses.filter((k) => k.status === 'expired').length;
    const totalTokens = licenses.reduce((acc, k) => acc + (k.tokens_used || 0), 0);
    return { total: licenses.length, pending, active, revoked, expired, totalTokens };
  }, [licenses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return licenses.filter((k) => {
      if (statusFilter !== 'all' && k.status !== statusFilter) return false;
      if (!q) return true;
      return (
        k.key_code.toLowerCase().includes(q) ||
        (k.user_email || '').toLowerCase().includes(q) ||
        k.key_type.toLowerCase().includes(q) ||
        (k.source || '').toLowerCase().includes(q)
      );
    });
  }, [licenses, search, statusFilter]);

  return (
    <div data-testid="admin-licenses-tab" className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
          className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
            stats.pending > 0
              ? 'border-[#F59E0B]/50 bg-[#181207] shadow-[0_0_24px_rgba(245,158,11,0.14)] hover:border-[#F59E0B]'
              : 'border-[#242429] bg-[#101014] hover:border-[#343440]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#FCD34D]">
            <span>Pending Approvals</span>
            <Clock className="h-3.5 w-3.5 text-[#F59E0B]" />
          </div>
          <div
            data-testid="kpi-pending-approvals"
            className="mt-1 font-mono text-2xl font-bold text-[#FBBF24] tabular-nums"
          >
            {stats.pending}
          </div>
        </button>
        <div className="rounded-xl border border-[#10B981]/30 bg-[#0A130F] p-4">
          <div className="text-xs text-[#6EE7B7]">Active Keys</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#10B981] tabular-nums">
            {stats.active}
          </div>
        </div>
        <div className="rounded-xl border border-[#242429] bg-[#101014] p-4">
          <div className="text-xs text-[#A1A1AA]">Total Keys (Pro + Trial)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#FAFAFA] tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#EF4444]/30 bg-[#140A0D] p-4">
          <div className="text-xs text-[#FCA5A5]">Revoked / Expired</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#EF4444] tabular-nums">
            {stats.revoked + stats.expired}
          </div>
        </div>
      </div>

      {/* Generate New License Key Tool */}
      <section className="rounded-2xl border border-[#EF4444]/30 bg-[#0D0D12] p-5 shadow-[0_0_40px_rgba(239,68,68,0.08)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#EF4444]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>License Key Generator</span>
            </div>
            <h2 className="font-display mt-1 text-lg font-semibold text-[#FAFAFA]">
              Generate New License Key
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Create 1-Month, Lifetime, or Custom-duration keys instantly. Keys unlock the WormGPT engine right away.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchLicenses()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#14141A] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] hover:border-[#3A3A46] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Keys</span>
          </button>
        </div>

        <form
          onSubmit={handleGenerate}
          className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-3">
            <label
              htmlFor="license-gen-plan"
              className="mb-1.5 block text-xs font-medium text-[#D4D4D8]"
            >
              Plan Duration
            </label>
            <select
              id="license-gen-plan"
              data-testid="license-gen-plan-select"
              value={planType}
              onChange={(e) => setPlanType(e.target.value as 'monthly' | 'lifetime' | 'custom')}
              className="w-full rounded-xl border border-[#262632] bg-[#060609] px-3 py-2.5 text-xs font-medium text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
            >
              <option value="monthly">1 Month (30 Days)</option>
              <option value="lifetime">Lifetime Access</option>
              <option value="custom">Custom Duration (Days)</option>
            </select>
          </div>

          {planType === 'custom' && (
            <div className="md:col-span-2">
              <label
                htmlFor="license-gen-days"
                className="mb-1.5 block text-xs font-medium text-[#D4D4D8]"
              >
                Duration (Days)
              </label>
              <input
                id="license-gen-days"
                data-testid="license-gen-days-input"
                type="number"
                min={1}
                max={3650}
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                className="w-full rounded-xl border border-[#262632] bg-[#060609] px-3 py-2.5 font-mono text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
              />
            </div>
          )}

          <div className={planType === 'custom' ? 'md:col-span-3' : 'md:col-span-4'}>
            <label
              htmlFor="license-gen-email"
              className="mb-1.5 block text-xs font-medium text-[#D4D4D8]"
            >
              Assign User Email (Optional)
            </label>
            <input
              id="license-gen-email"
              data-testid="license-gen-email-input"
              type="email"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              placeholder="user@domain.com (optional)"
              className="w-full rounded-xl border border-[#262632] bg-[#060609] px-3 py-2.5 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
          </div>

          <div className={planType === 'custom' ? 'md:col-span-2' : 'md:col-span-3'}>
            <label
              htmlFor="license-gen-custom-code"
              className="mb-1.5 block text-xs font-medium text-[#D4D4D8]"
            >
              Custom Key (Optional)
            </label>
            <input
              id="license-gen-custom-code"
              type="text"
              value={customKeyCode}
              onChange={(e) => setCustomKeyCode(e.target.value)}
              placeholder="Auto: WORM-PRO-XXXXXX"
              className="w-full rounded-xl border border-[#262632] bg-[#060609] px-3 py-2.5 font-mono text-xs uppercase text-[#FAFAFA] placeholder:normal-case placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              data-testid="license-gen-submit-btn"
              disabled={generating}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#EF4444] px-3.5 py-2.5 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_22px_rgba(239,68,68,0.32)] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{generating ? 'Generating...' : 'Generate & Activate Key'}</span>
            </button>
          </div>
        </form>

        {/* Newly Generated Key Highlight Card */}
        {lastGenerated && (
          <div
            data-testid="generated-license-result"
            className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-[#10B981]/45 bg-[#081912] px-4 py-3"
          >
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Ready to Share · {formatPlanTypeBadge(lastGenerated.key_type, lastGenerated.duration_days)}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <code
                  data-testid="generated-license-code"
                  className="font-mono text-base font-bold tracking-wider text-[#FAFAFA]"
                >
                  {lastGenerated.key_code}
                </code>
                {lastGenerated.user_email && (
                  <span className="truncate text-xs text-[#A7F3D0]">
                    → {lastGenerated.user_email}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(lastGenerated.key_code, 'latest')}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#10B981]/40 bg-[#0F2A1F] px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#15392B] cursor-pointer whitespace-nowrap"
            >
              {copiedId === 'latest' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#10B981]" />
                  <span className="text-[#10B981]">Copied Key</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Key</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* Master Premium Keys & Approvals Table */}
      <section className="overflow-hidden rounded-2xl border border-[#242429] bg-[#0D0D12]">
        <div className="flex flex-col gap-3 border-b border-[#1E1E28] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
              Premium Keys &amp; Approvals
            </h3>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Approve pending Premium keys to unlock Pro access immediately, or monitor and revoke all WORM-PRO and WORM-TRIAL keys.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search key or email..."
                aria-label="Search license keys"
                className="w-52 rounded-lg border border-[#24242E] bg-[#060609] py-1.5 pl-8 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#20202A] bg-[#060609] p-1">
              {(['all', 'pending', 'active', 'expired', 'revoked'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  data-testid={`license-filter-${st}`}
                  onClick={() => setStatusFilter(st)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                    statusFilter === st
                      ? st === 'pending'
                        ? 'bg-[#F59E0B]/20 text-[#FDE68A]'
                        : 'bg-[#1A1A24] text-[#FAFAFA]'
                      : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                  }`}
                >
                  <span>{st}</span>
                  {st === 'pending' && stats.pending > 0 && (
                    <span className="rounded bg-[#F59E0B]/30 px-1 font-mono text-[10px] font-bold text-[#FDE68A]">
                      {stats.pending}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table data-testid="admin-licenses-table" className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-[#1E1E28] bg-[#08080C] text-[11px] uppercase tracking-wider text-[#71717A]">
              <tr>
                <th className="px-4 py-3 font-medium">License Key</th>
                <th className="px-4 py-3 font-medium">User Email</th>
                <th className="px-4 py-3 font-medium">Plan Type</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Created / Expires</th>
                <th className="px-4 py-3 font-medium">Prompt Usage</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A24]">
              {loading && licenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[#71717A]">
                    Loading license keys...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[#71717A]">
                    No license keys match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const isBusy = busyId === item.id;
                  const isTrial = item.key_type === 'trial';
                  const trialLimit = item.prompts_limit ?? 2;
                  const trialExhausted = isTrial && item.prompts_used >= trialLimit;
                  const statusColor =
                    item.status === 'pending'
                      ? 'border-[#F59E0B]/55 bg-[#F59E0B]/15 text-[#FDE68A]'
                      : item.status === 'active'
                      ? 'border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]'
                      : item.status === 'revoked'
                      ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                      : 'border-[#71717A]/40 bg-[#71717A]/10 text-[#D4D4D8]';

                  return (
                    <tr
                      key={item.id}
                      data-testid={`license-row-${item.key_code}`}
                      className={`transition-colors hover:bg-[#111118] ${
                        item.status === 'pending' ? 'bg-[#141007]/60' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <code className="font-mono text-xs font-semibold text-[#FAFAFA]">
                            {item.key_code}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.key_code, `row-${item.id}`)}
                            aria-label={`Copy license key ${item.key_code}`}
                            className="rounded border border-[#242430] bg-[#14141D] p-1 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {copiedId === `row-${item.id}` ? (
                              <Check className="h-3 w-3 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#71717A]">
                          Source: {item.source}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-[#D4D4D8]">
                        {item.user_email ? (
                          <span className="truncate block max-w-[180px]">{item.user_email}</span>
                        ) : (
                          <span className="text-[#71717A] italic">Unassigned</span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
                            isTrial
                              ? 'border-[#3B82F6]/30 bg-[#3B82F6]/10 text-[#93C5FD]'
                              : 'border-[#262632] bg-[#14141C] text-[#FAFAFA]'
                          }`}
                        >
                          {formatPlanTypeBadge(item.key_type, item.duration_days)}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <span
                          data-testid={`license-status-${item.key_code}`}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${statusColor}`}
                        >
                          {item.status === 'pending' && <Clock className="h-3 w-3" />}
                          <span>{item.status === 'pending' ? 'Pending' : item.status}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3 font-mono text-[11px] text-[#A1A1AA]">
                        <div>Created: {formatDateShort(item.created_at)}</div>
                        <div className="text-[#71717A]">
                          Expires:{' '}
                          {isTrial
                            ? '2-Prompt Cap'
                            : item.status === 'pending'
                            ? 'Starts on Approval'
                            : item.expires_at
                            ? formatDateShort(item.expires_at)
                            : 'Lifetime'}
                        </div>
                      </td>

                      <td className="px-4 py-3 font-mono text-[11px] text-[#D4D4D8] tabular-nums">
                        {isTrial ? (
                          <div className={trialExhausted ? 'text-[#FCA5A5] font-semibold' : 'text-[#6EE7B7]'}>
                            {item.prompts_used} / {trialLimit} prompts
                          </div>
                        ) : (
                          <div>{item.prompts_used} prompts</div>
                        )}
                        <div className="text-[#71717A]">
                          {(item.tokens_used || 0).toLocaleString()} tokens
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {item.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                data-testid={`approve-license-btn-${item.key_code}`}
                                disabled={isBusy}
                                onClick={() => void handleStatusChange(item, 'active')}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#10B981] px-3 py-1.5 text-[11px] font-bold text-[#050505] shadow-[0_0_16px_rgba(16,185,129,0.35)] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Activate / Approve</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`revoke-license-btn-${item.key_code}`}
                                disabled={isBusy}
                                onClick={() => void handleStatusChange(item, 'revoked')}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2 py-1.5 text-[11px] font-semibold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/20 disabled:opacity-50 cursor-pointer"
                              >
                                <Ban className="h-3 w-3" />
                                <span>Revoke</span>
                              </button>
                            </>
                          ) : item.status === 'active' ? (
                            <button
                              type="button"
                              data-testid={`revoke-license-btn-${item.key_code}`}
                              disabled={isBusy}
                              onClick={() => void handleStatusChange(item, 'revoked')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              <Ban className="h-3 w-3" />
                              <span>Revoke / Deactivate</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={`reactivate-license-btn-${item.key_code}`}
                              disabled={isBusy}
                              onClick={() => void handleStatusChange(item, 'active')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#6EE7B7] transition-colors hover:bg-[#10B981]/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Activate</span>
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`delete-license-btn-${item.key_code}`}
                            disabled={isBusy}
                            onClick={() => void handleDelete(item)}
                            aria-label={`Delete license key ${item.key_code}`}
                            className="inline-flex items-center justify-center rounded-lg border border-[#262632] bg-[#14141D] p-1.5 text-[#A1A1AA] transition-colors hover:border-[#EF4444]/50 hover:text-[#EF4444] disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
