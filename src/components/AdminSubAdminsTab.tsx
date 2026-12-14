import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Power,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { SubAdminAccount } from '../shared/types';

interface AdminSubAdminsTabProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshOverview?: () => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function generateManagerPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#';
  return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export const AdminSubAdminsTab: React.FC<AdminSubAdminsTabProps> = ({
  onNotify,
  onRefreshOverview,
}) => {
  const [subAdmins, setSubAdmins] = useState<SubAdminAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);

  const [copiedLink, setCopiedLink] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [resetModalSub, setResetModalSub] = useState<SubAdminAccount | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resettingPw, setResettingPw] = useState(false);

  const managerPortalUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/manager` : '/manager';

  const loadSubAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/sub-admins', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as { subAdmins?: SubAdminAccount[] };
      setSubAdmins(data.subAdmins ?? []);
    } catch {
      onNotify('error', 'Failed to load sub-admin managers.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadSubAdmins();
  }, [loadSubAdmins]);

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(managerPortalUrl);
      setCopiedLink(true);
      onNotify('success', 'Manager login link copied.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onNotify('error', 'Could not copy link.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      onNotify('error', 'Manager name must be at least 2 characters.');
      return;
    }
    if (!/^[a-z0-9_.-]{3,32}$/.test(username.trim().toLowerCase())) {
      onNotify('error', 'Username must be 3–32 characters (letters, numbers, _, ., -).');
      return;
    }
    if (password.trim().length < 6) {
      onNotify('error', 'Password must be at least 6 characters.');
      return;
    }

    setCreating(true);
    try {
      const res = await fetch('/api/admin/sub-admins', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          password: password.trim(),
          notes: notes.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Could not create manager account.');
        return;
      }
      setName('');
      setUsername('');
      setPassword('');
      setNotes('');
      onNotify('success', 'Manager (Sub-Admin) account created! Share their login details.');
      await loadSubAdmins();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while creating manager.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (sub: SubAdminAccount) => {
    setBusyId(sub.id);
    try {
      const res = await fetch(`/api/admin/sub-admins/${sub.id}/toggle`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      if (!res.ok) {
        onNotify('error', 'Failed to update manager status.');
        return;
      }
      onNotify(
        'success',
        sub.is_active
          ? `Manager @${sub.username} suspended and signed out.`
          : `Manager @${sub.username} reactivated.`
      );
      await loadSubAdmins();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while toggling manager.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (sub: SubAdminAccount) => {
    setBusyId(sub.id);
    try {
      const res = await fetch(`/api/admin/sub-admins/${sub.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      if (!res.ok) {
        onNotify('error', 'Failed to delete manager.');
        return;
      }
      onNotify('success', `Manager @${sub.username} removed permanently.`);
      await loadSubAdmins();
      onRefreshOverview?.();
    } catch {
      onNotify('error', 'Network error while deleting manager.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetModalSub) return;
    if (resetPw.trim().length < 6) {
      onNotify('error', 'New password must be at least 6 characters.');
      return;
    }
    setResettingPw(true);
    try {
      const res = await fetch(`/api/admin/sub-admins/${resetModalSub.id}/reset-password`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ newPassword: resetPw.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        onNotify('error', data.message || 'Password reset failed.');
        return;
      }
      onNotify('success', `Password updated for @${resetModalSub.username}.`);
      setResetModalSub(null);
      setResetPw('');
    } catch {
      onNotify('error', 'Network error while resetting password.');
    } finally {
      setResettingPw(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="sub-admins-panel">
      {/* Header + Manager Portal Link */}
      <div className="rounded-xl border border-[#242429] bg-[#111116] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#10B981]" />
              <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">
                Sub-Admins &amp; Support Managers
              </h1>
            </div>
            <p className="mt-1 text-xs text-[#71717A]">
              (Iska kaam: Kisi ko Manager / Sub-Admin hire karke unka login banana. Manager ko sirf &quot;AI Chat Logs&quot; aur &quot;Live Chat (Craxs)&quot; ka access milega — wo users, payments, wallets ya settings nahi dekh sakta)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2">
            <Link2 className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
            <span className="text-[11px] text-[#A1A1AA]">Manager Login URL:</span>
            <code className="font-mono text-xs text-[#FAFAFA]">{managerPortalUrl}</code>
            <button
              type="button"
              onClick={handleCopyPortalLink}
              className="inline-flex items-center gap-1 rounded-md border border-[#242429] bg-[#141417] px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA] hover:border-[#10B981]/50 cursor-pointer"
            >
              {copiedLink ? (
                <Check className="h-3 w-3 text-[#10B981]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
            </button>
          </div>
        </div>

        {/* Strict Permission Boundary Summary */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-lg border border-[#10B981]/25 bg-[#10B981]/5 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-[#10B981]">Allowed for Managers:</span>{' '}
            <span className="text-[#D4D4D8]">
              View User AI Chat History (Name, IP, Prompts, Responses) &amp; Reply to Craxs Live Support Chat.
            </span>
          </div>
          <div className="rounded-lg border border-[#EF4444]/25 bg-[#EF4444]/5 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-[#FCA5A5]">Blocked for Managers:</span>{' '}
            <span className="text-[#D4D4D8]">
              Crypto Payments, Wallet Addresses, User Ban/Pro Controls, Site Settings, Super Admin Password &amp; Sub-Admins.
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Create New Manager Form */}
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-xl border border-[#242429] bg-[#111116] p-5 lg:col-span-4"
        >
          <div className="flex items-center gap-2 border-b border-[#1E1E26] pb-3">
            <UserPlus className="h-4 w-4 text-[#EF4444]" />
            <h2 className="font-display text-sm font-semibold text-[#FAFAFA]">
              Hire / Add New Manager
            </h2>
          </div>

          <div>
            <label htmlFor="sub-name" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
              Manager Full Name
            </label>
            <input
              id="sub-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Support"
              data-testid="subadmin-name-input"
              className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#71717A]">
              (Iska kaam: Manager ka display naam)
            </p>
          </div>

          <div>
            <label htmlFor="sub-username" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
              Login Username
            </label>
            <input
              id="sub-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ''))}
              placeholder="e.g. rahul_mod"
              data-testid="subadmin-username-input"
              className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 font-mono text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#71717A]">
              (Iska kaam: Is username se manager /manager par login karega)
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="sub-password" className="text-xs font-medium text-[#FAFAFA]">
                Login Password
              </label>
              <button
                type="button"
                onClick={() => setPassword(generateManagerPassword())}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981] hover:underline cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>Generate</span>
              </button>
            </div>
            <input
              id="sub-password"
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 characters"
              data-testid="subadmin-password-input"
              className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 font-mono text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#71717A]">
              (Iska kaam: Manager ko dene wala password — safely hash hokar save hota hai)
            </p>
          </div>

          <div>
            <label htmlFor="sub-notes" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
              Shift / Note (Optional)
            </label>
            <input
              id="sub-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Night shift live chat & chat monitoring"
              className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            data-testid="create-subadmin-btn"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#EF4444] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.28)] transition-colors hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>{creating ? 'Creating Manager...' : 'Create Manager Account'}</span>
          </button>
        </form>

        {/* Managers List */}
        <div className="overflow-hidden rounded-xl border border-[#242429] bg-[#111116] lg:col-span-8">
          <div className="flex items-center justify-between border-b border-[#242429] bg-[#141418] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#A1A1AA]" />
              <h2 className="font-display text-sm font-semibold text-[#FAFAFA]">
                Hired Managers ({subAdmins.length})
              </h2>
            </div>
            <span className="text-[11px] text-[#71717A]">
              Suspend karte hi unka session turant logout ho jayega
            </span>
          </div>

          <div className="divide-y divide-[#1D1D24]">
            {loading && subAdmins.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-[#71717A]">
                Loading managers...
              </div>
            ) : subAdmins.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <ShieldCheck className="mx-auto h-8 w-8 text-[#3F3F46]" />
                <p className="mt-3 text-sm font-medium text-[#FAFAFA]">No managers added yet</p>
                <p className="mt-1 text-xs text-[#71717A]">
                  Create your first sub-admin manager on the left to delegate Craxs Live Chat &amp; AI Chat History monitoring safely.
                </p>
              </div>
            ) : (
              subAdmins.map((sub) => (
                <div
                  key={sub.id}
                  data-testid={`subadmin-row-${sub.username}`}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#FAFAFA]">
                        {sub.name}
                      </span>
                      <span className="font-mono text-xs text-[#A1A1AA]">@{sub.username}</span>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          sub.is_active
                            ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                            : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                        }`}
                      >
                        {sub.is_active ? 'Active' : 'Suspended'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#71717A]">
                      <span className="rounded bg-[#09090B] px-2 py-0.5 text-[#D4D4D8]">
                        AI Chat Logs
                      </span>
                      <span className="rounded bg-[#09090B] px-2 py-0.5 text-[#D4D4D8]">
                        Live Chat (Craxs)
                      </span>
                      <span>·</span>
                      <span>
                        Last login:{' '}
                        <span className="font-mono text-[#A1A1AA]">
                          {sub.last_login_at || 'Never'}
                        </span>
                      </span>
                    </div>

                    {sub.notes && (
                      <p className="text-xs text-[#A1A1AA]">Note: {sub.notes}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() => handleToggle(sub)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        sub.is_active
                          ? 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FCD34D] hover:bg-[#F59E0B]/20'
                          : 'border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981] hover:bg-[#10B981]/20'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>{sub.is_active ? 'Suspend' : 'Activate'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() => {
                        setResetModalSub(sub);
                        setResetPw('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] hover:border-[#3A3A44] cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>Password</span>
                    </button>

                    <button
                      type="button"
                      disabled={busyId === sub.id}
                      onClick={() => handleDelete(sub)}
                      title="Delete manager"
                      className="inline-flex items-center rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 p-1.5 text-[#FCA5A5] hover:bg-[#EF4444]/20 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Reset Manager Password Modal */}
      {resetModalSub && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#242429] bg-[#141417] p-6 text-[#FAFAFA] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Reset Manager Password
                </h3>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  {resetModalSub.name} (@{resetModalSub.username})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetModalSub(null)}
                className="rounded-md p-1 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                  New Password
                </label>
                <input
                  type="text"
                  value={resetPw}
                  onChange={(e) => setResetPw(e.target.value)}
                  placeholder="Enter new password (min 6 chars)"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 font-mono text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModalSub(null)}
                  className="rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPw}
                  className="rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer"
                >
                  {resettingPw ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
