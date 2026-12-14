import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Coins,
  ExternalLink,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { getExplorerUrl, getPlanLabel, SUPPORTED_COINS } from '../shared/cryptoHelpers';
import type {
  AdminOverviewStats,
  AdminRole,
  AdminSettings,
  CoinCode,
  PaymentOrder,
  PaymentStatus,
  PlanId,
  SupportChatSession,
  SupportMessage,
  TrackedUser,
} from '../shared/types';
import { AdminChatLogsTab } from './AdminChatLogsTab';
import { AdminSecurityTab } from './AdminSecurityTab';
import { AdminSubAdminsTab } from './AdminSubAdminsTab';
import { TptLogo } from './TptLogo';

type AdminTab =
  | 'overview'
  | 'chat_logs'
  | 'users'
  | 'payments'
  | 'support'
  | 'sub_admins'
  | 'security'
  | 'settings';

interface AdminStatusResponse {
  authenticated: boolean;
  role: AdminRole | null;
  staffName: string | null;
  staffUsername: string | null;
  needsSetup: boolean;
  envConfigured: boolean;
  provider?: { provider: string; model: string };
}

interface AdminDashboardProps {
  onBackToChat: () => void;
  initialLoginMode?: AdminRole;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function generateClientPreviewKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `WORM-${seg()}-${seg()}-${seg()}-${seg()}`;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onBackToChat,
  initialLoginMode = 'super_admin',
}) => {
  const [authLoading, setAuthLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [staffName, setStaffName] = useState<string | null>(null);
  const [staffUsername, setStaffUsername] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  const [loginMode, setLoginMode] = useState<AdminRole>(initialLoginMode);
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [showChangePwModal, setShowChangePwModal] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loadingData, setLoadingData] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [users, setUsers] = useState<TrackedUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<string>('all');

  // Custom license key assignment dialog for a tracked user
  const [grantModalUser, setGrantModalUser] = useState<TrackedUser | null>(null);
  const [grantPlanType, setGrantPlanType] = useState<PlanId>('monthly');
  const [grantCustomKey, setGrantCustomKey] = useState('');
  const [grantSubmitting, setGrantSubmitting] = useState(false);

  // Reset user password dialog & Delete user confirmation dialog
  const [resetPwModalUser, setResetPwModalUser] = useState<TrackedUser | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resetPwError, setResetPwError] = useState<string | null>(null);
  const [resetPwSubmitting, setResetPwSubmitting] = useState(false);

  const [deleteModalUser, setDeleteModalUser] = useState<TrackedUser | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const [payments, setPayments] = useState<PaymentOrder[]>([]);
  const [paymentFilter, setPaymentFilter] = useState<string>('all');
  const [paymentCustomKeys, setPaymentCustomKeys] = useState<Record<number, string>>({});
  const [paymentStatusDrafts, setPaymentStatusDrafts] = useState<Record<number, PaymentStatus>>({});
  const [paymentNotesDrafts, setPaymentNotesDrafts] = useState<Record<number, string>>({});
  const [updatingPaymentId, setUpdatingPaymentId] = useState<number | null>(null);

  // Craxs Live Support Chat state
  const [supportSessions, setSupportSessions] = useState<SupportChatSession[]>([]);
  const [selectedSupportId, setSelectedSupportId] = useState<string | null>(null);
  const [selectedSupportSession, setSelectedSupportSession] = useState<SupportChatSession | null>(null);
  const [selectedSupportMessages, setSelectedSupportMessages] = useState<SupportMessage[]>([]);
  const [supportReply, setSupportReply] = useState('');
  const [sendingSupportReply, setSendingSupportReply] = useState(false);

  const [settingsForm, setSettingsForm] = useState<AdminSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Admin password change state
  const [currentAdminPw, setCurrentAdminPw] = useState('');
  const [newAdminPw, setNewAdminPw] = useState('');
  const [confirmNewAdminPw, setConfirmNewAdminPw] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const checkAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/status', { credentials: 'include' });
      const data = (await res.json()) as AdminStatusResponse;
      setAuthenticated(Boolean(data.authenticated));
      setAdminRole(data.role ?? null);
      setStaffName(data.staffName ?? null);
      setStaffUsername(data.staffUsername ?? null);
      setNeedsSetup(Boolean(data.needsSetup));
      if (data.authenticated && data.role === 'sub_admin') {
        setActiveTab((prev) => (prev === 'support' ? 'support' : 'chat_logs'));
      }
    } catch {
      setAuthError('Unable to reach server.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  useEffect(() => {
    if (lockoutSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSecondsLeft]);

  const loadSupportThread = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/admin/support/${encodeURIComponent(sessionId)}`, {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        session: SupportChatSession;
        messages: SupportMessage[];
      };
      setSelectedSupportSession(data.session);
      setSelectedSupportMessages(data.messages ?? []);
    } catch {
      // ignore
    }
  }, []);

  const loadAllAdminData = useCallback(async () => {
    setLoadingData(true);
    try {
      if (adminRole === 'sub_admin') {
        const supRes = await fetch('/api/admin/support', { credentials: 'include' });
        if (supRes.status === 401) {
          setAuthenticated(false);
          setAdminRole(null);
          return;
        }
        const supData = (await supRes.json()) as { sessions: SupportChatSession[] };
        const sessionsList = supData.sessions ?? [];
        setSupportSessions(sessionsList);
        if (selectedSupportId) {
          loadSupportThread(selectedSupportId);
        } else if (sessionsList.length > 0) {
          setSelectedSupportId(sessionsList[0].id);
          loadSupportThread(sessionsList[0].id);
        }
        return;
      }

      const [ovRes, uRes, pRes, supRes, sRes] = await Promise.all([
        fetch('/api/admin/overview', { credentials: 'include' }),
        fetch('/api/admin/users', { credentials: 'include' }),
        fetch('/api/admin/payments', { credentials: 'include' }),
        fetch('/api/admin/support', { credentials: 'include' }),
        fetch('/api/admin/settings', { credentials: 'include' }),
      ]);

      if (ovRes.status === 401 || uRes.status === 401) {
        setAuthenticated(false);
        setAdminRole(null);
        return;
      }

      const [ovData, uData, pData, supData, sData] = await Promise.all([
        ovRes.json() as Promise<AdminOverviewStats>,
        uRes.json() as Promise<{ users: TrackedUser[] }>,
        pRes.json() as Promise<{ payments: PaymentOrder[] }>,
        supRes.json() as Promise<{ sessions: SupportChatSession[] }>,
        sRes.json() as Promise<AdminSettings>,
      ]);

      setOverview(ovData);
      setUsers(uData.users ?? []);
      setPayments(pData.payments ?? []);
      const sessionsList = supData.sessions ?? [];
      setSupportSessions(sessionsList);
      setSettingsForm(sData);

      if (selectedSupportId) {
        loadSupportThread(selectedSupportId);
      } else if (sessionsList.length > 0) {
        setSelectedSupportId(sessionsList[0].id);
        loadSupportThread(sessionsList[0].id);
      }
    } catch {
      showNotice('error', 'Failed to refresh admin data.');
    } finally {
      setLoadingData(false);
    }
  }, [adminRole, selectedSupportId, loadSupportThread]);

  useEffect(() => {
    if (authenticated && adminRole) {
      loadAllAdminData();
    }
  }, [authenticated, adminRole, loadAllAdminData]);

  // Poll Craxs live chat thread when Admin or Manager is viewing Support tab
  useEffect(() => {
    if (!authenticated || activeTab !== 'support' || !selectedSupportId) return;
    const timer = window.setInterval(() => {
      loadSupportThread(selectedSupportId);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authenticated, activeTab, selectedSupportId, loadSupportThread]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (loginMode === 'sub_admin') {
      if (!usernameInput.trim() || !passwordInput) {
        setAuthError('Enter both manager username and password.');
        return;
      }
    } else if (needsSetup) {
      if (passwordInput.trim().length < 6) {
        setAuthError('Choose a password with at least 6 characters.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
    } else if (!passwordInput) {
      setAuthError('Enter your admin password.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint =
        loginMode === 'super_admin' && needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const payload =
        loginMode === 'sub_admin'
          ? {
              mode: 'sub_admin',
              username: usernameInput.trim().toLowerCase(),
              password: passwordInput,
            }
          : { mode: 'super_admin', password: passwordInput };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        role?: AdminRole;
        staffName?: string;
        staffUsername?: string | null;
        retryAfterSeconds?: number;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        if (res.status === 429 && typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setLockoutSecondsLeft(Math.ceil(data.retryAfterSeconds));
        }
        setAuthError(data.message || 'Authentication failed.');
        return;
      }
      setLockoutSecondsLeft(0);
      const nextRole: AdminRole = data.role === 'sub_admin' ? 'sub_admin' : 'super_admin';
      setUsernameInput('');
      setPasswordInput('');
      setConfirmPasswordInput('');
      setNeedsSetup(false);
      setAdminRole(nextRole);
      setStaffName(data.staffName || (nextRole === 'sub_admin' ? 'Manager' : 'Super Admin'));
      setStaffUsername(data.staffUsername ?? null);
      setActiveTab(nextRole === 'sub_admin' ? 'chat_logs' : 'overview');
      setAuthenticated(true);
    } catch {
      setAuthError('Network error during authentication.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'include',
      headers: ADMIN_HEADERS,
    });
    setAuthenticated(false);
    setAdminRole(null);
    setStaffName(null);
    setStaffUsername(null);
    setOverview(null);
  };

  const handleUserAction = async (
    userId: number,
    action:
      | 'grant_pro'
      | 'reset_limit'
      | 'revoke_pro'
      | 'toggle_ban'
      | 'reset_password'
      | 'delete_user',
    extra?: { customLicenseKey?: string; planType?: PlanId; newPassword?: string }
  ) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}/action`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          action,
          customLicenseKey: extra?.customLicenseKey,
          planType: extra?.planType,
          newPassword: extra?.newPassword,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; user?: TrackedUser; message?: string };
      if (!res.ok || !data.ok) {
        showNotice('error', data.message || 'Action failed.');
        return false;
      }
      const labelMap = {
        grant_pro: `Pro (${getPlanLabel(data.user?.plan_type || 'monthly')}) granted with key ${data.user?.license_key}.`,
        reset_limit: 'Free trial limit reset.',
        revoke_pro: 'Pro access revoked.',
        toggle_ban: data.user?.is_banned ? 'User, IP & Device banned.' : 'User, IP & Device unbanned.',
        reset_password: 'User password reset and existing user sessions revoked.',
        delete_user: 'User record and linked account permanently deleted.',
      };
      showNotice('success', labelMap[action]);
      await loadAllAdminData();
      return true;
    } catch {
      showNotice('error', 'Network error while updating user.');
      return false;
    }
  };

  const openGrantModal = (u: TrackedUser) => {
    setGrantModalUser(u);
    setGrantPlanType(u.plan_type === 'lifetime' ? 'lifetime' : 'monthly');
    setGrantCustomKey(u.license_key || generateClientPreviewKey());
  };

  const handleConfirmGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantModalUser) return;
    setGrantSubmitting(true);
    const ok = await handleUserAction(grantModalUser.id, 'grant_pro', {
      customLicenseKey: grantCustomKey.trim() || undefined,
      planType: grantPlanType,
    });
    setGrantSubmitting(false);
    if (ok) {
      setGrantModalUser(null);
    }
  };

  const openResetPwModal = (u: TrackedUser) => {
    setResetPwModalUser(u);
    setResetPwValue('');
    setResetPwError(null);
  };

  const handleConfirmResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwModalUser) return;
    if (resetPwValue.trim().length < 6) {
      setResetPwError('Password must be at least 6 characters.');
      return;
    }
    setResetPwError(null);
    setResetPwSubmitting(true);
    const ok = await handleUserAction(resetPwModalUser.id, 'reset_password', {
      newPassword: resetPwValue.trim(),
    });
    setResetPwSubmitting(false);
    if (ok) {
      setResetPwModalUser(null);
      setResetPwValue('');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteModalUser) return;
    setDeleteSubmitting(true);
    const ok = await handleUserAction(deleteModalUser.id, 'delete_user');
    setDeleteSubmitting(false);
    if (ok) {
      setDeleteModalUser(null);
    }
  };

  const handleUpdatePaymentStatus = async (
    order: PaymentOrder,
    statusOverride?: PaymentStatus
  ) => {
    const targetStatus: PaymentStatus =
      statusOverride ?? paymentStatusDrafts[order.id] ?? order.status;
    const customKey = (paymentCustomKeys[order.id] || '').trim();
    const note =
      paymentNotesDrafts[order.id] !== undefined
        ? paymentNotesDrafts[order.id]
        : order.admin_note || '';

    setUpdatingPaymentId(order.id);
    try {
      const res = await fetch(`/api/admin/payments/${order.id}/status`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          status: targetStatus,
          customLicenseKey:
            (targetStatus === 'approved' || targetStatus === 'completed') && customKey
              ? customKey
              : undefined,
          adminNote: note,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        payment?: PaymentOrder;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        showNotice('error', data.message || 'Failed to update order status.');
        return;
      }
      const keySuffix = data.payment?.license_key ? ` · Key: ${data.payment.license_key}` : '';
      showNotice(
        'success',
        `Order ${order.order_code || `#${order.id}`} updated to "${targetStatus.toUpperCase()}"${keySuffix}.`
      );
      await loadAllAdminData();
    } catch {
      showNotice('error', 'Network error while updating order status.');
    } finally {
      setUpdatingPaymentId(null);
    }
  };

  const handleSendSupportReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupportId || !supportReply.trim() || sendingSupportReply) return;
    setSendingSupportReply(true);
    try {
      const res = await fetch(`/api/admin/support/${encodeURIComponent(selectedSupportId)}/reply`, {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ body: supportReply.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: SupportMessage };
      if (res.ok && data.ok && data.message) {
        setSelectedSupportMessages((prev) => [...prev, data.message!]);
        setSupportReply('');
        loadAllAdminData();
      }
    } finally {
      setSendingSupportReply(false);
    }
  };

  const handleToggleSupportStatus = async (session: SupportChatSession) => {
    const nextStatus = session.status === 'open' ? 'closed' : 'open';
    const res = await fetch(`/api/admin/support/${encodeURIComponent(session.id)}/status`, {
      method: 'POST',
      credentials: 'include',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      showNotice('success', `Craxs conversation marked as ${nextStatus}.`);
      await loadAllAdminData();
      await loadSupportThread(session.id);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify(settingsForm),
      });
      const data = (await res.json()) as { ok?: boolean; settings?: AdminSettings; message?: string };
      if (!res.ok || !data.ok || !data.settings) {
        showNotice('error', data.message || 'Failed to save settings.');
        return;
      }
      setSettingsForm(data.settings);
      showNotice('success', 'All live settings saved and synced across the application.');
    } catch {
      showNotice('error', 'Network error while saving settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!currentAdminPw) {
      setPasswordFeedback({ type: 'error', text: 'Enter your current admin password.' });
      return;
    }
    if (newAdminPw.trim().length < 6) {
      setPasswordFeedback({
        type: 'error',
        text: 'New admin password must be at least 6 characters.',
      });
      return;
    }
    if (newAdminPw !== confirmNewAdminPw) {
      setPasswordFeedback({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setChangingPassword(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          currentPassword: currentAdminPw,
          newPassword: newAdminPw.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setPasswordFeedback({
          type: 'error',
          text: data.message || 'Unable to update admin password.',
        });
        return;
      }
      setCurrentAdminPw('');
      setNewAdminPw('');
      setConfirmNewAdminPw('');
      setPasswordFeedback({
        type: 'success',
        text: 'Admin password updated. Previous sessions have been revoked.',
      });
      showNotice('success', 'Admin Panel password changed successfully.');
    } catch {
      setPasswordFeedback({ type: 'error', text: 'Network error while updating password.' });
    } finally {
      setChangingPassword(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      u.ip_address.toLowerCase().includes(q) ||
      u.device_fingerprint.toLowerCase().includes(q) ||
      u.last_prompt_text.toLowerCase().includes(q) ||
      (u.license_key || '').toLowerCase().includes(q) ||
      (u.account_email || '').toLowerCase().includes(q) ||
      (u.account_name || '').toLowerCase().includes(q);

    if (!matchesQuery) return false;
    if (userStatusFilter === 'all') return true;
    if (userStatusFilter === 'registered') return Boolean(u.account_id);
    if (userStatusFilter === 'banned') return Boolean(u.is_banned);
    return !u.is_banned && u.subscription_status === userStatusFilter;
  });

  const filteredPayments = payments.filter((p) => {
    if (paymentFilter === 'all') return true;
    return p.status === paymentFilter;
  });

  const isSuperAdmin = adminRole === 'super_admin';

  const navItems: Array<{
    id: AdminTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = isSuperAdmin
    ? [
        { id: 'overview', label: 'Overview', mobileLabel: 'Overview', icon: LayoutDashboard },
        {
          id: 'chat_logs',
          label: 'AI Chat Logs',
          mobileLabel: 'AI Chats',
          icon: History,
          badge: overview?.totalChatLogs,
        },
        {
          id: 'support',
          label: `Live Chat (${settingsForm?.supportChatName || 'Craxs'})`,
          mobileLabel: 'Live Chat',
          icon: MessageSquare,
          badge: overview?.openSupportChats,
        },
        { id: 'users', label: 'Users & Access', mobileLabel: 'Users', icon: Users },
        {
          id: 'payments',
          label: 'Crypto Approvals',
          mobileLabel: 'Crypto',
          icon: Coins,
          badge: overview?.pendingPayments,
        },
        {
          id: 'sub_admins',
          label: 'Sub-Admins',
          mobileLabel: 'Managers',
          icon: ShieldCheck,
          badge: overview?.activeSubAdmins,
        },
        {
          id: 'security',
          label: 'Security Shield',
          mobileLabel: 'Shield',
          icon: ShieldAlert,
          badge: (overview?.activeLockouts ?? 0) + (overview?.blockedIpsCount ?? 0),
        },
        { id: 'settings', label: 'Settings', mobileLabel: 'Settings', icon: Settings },
      ]
    : [
        { id: 'chat_logs', label: 'AI Chat Logs', mobileLabel: 'AI Chat Logs', icon: History },
        {
          id: 'support',
          label: 'Live Chat (Craxs)',
          mobileLabel: 'Live Chat (Craxs)',
          icon: MessageSquare,
          badge: supportSessions.filter((s) => s.status === 'open').length,
        },
      ];

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] text-[#A1A1AA]">
        Verifying staff session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090B] px-4 py-12 text-[#FAFAFA]">
        <div className="w-full max-w-md rounded-xl border border-[#242429] bg-[#141417] p-7">
          <div className="flex items-center justify-between">
            <TptLogo size="md" />
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Chat</span>
            </button>
          </div>

          {/* Role Switcher: Super Admin vs Manager (Sub-Admin) */}
          <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] p-1">
            <button
              type="button"
              data-testid="login-mode-super"
              onClick={() => {
                setLoginMode('super_admin');
                setAuthError(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                loginMode === 'super_admin'
                  ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/40'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              Super Admin
            </button>
            <button
              type="button"
              data-testid="login-mode-sub"
              onClick={() => {
                setLoginMode('sub_admin');
                setAuthError(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                loginMode === 'sub_admin'
                  ? 'bg-[#10B981]/15 text-[#FAFAFA] border border-[#10B981]/40'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              Manager (Sub-Admin)
            </button>
          </div>

          <div className="mt-5">
            <h1 className="font-display text-xl font-semibold text-[#FAFAFA]">
              {loginMode === 'sub_admin'
                ? 'Manager Panel Sign In'
                : needsSetup
                ? 'Set Initial Admin Password'
                : 'Super Admin Sign In'}
            </h1>
            <p className="mt-1.5 text-sm text-[#A1A1AA]">
              {loginMode === 'sub_admin'
                ? 'Sign in with your assigned Manager username & password to access User AI Chat History and Craxs Live Support.'
                : needsSetup
                ? 'ADMIN_PASSWORD is not set in .env yet. Create your initial password to lock and access the Super Admin Panel.'
                : 'Enter your Super Admin password to manage users, AI chat logs, managers, crypto approvals, and settings.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            {loginMode === 'sub_admin' && (
              <div>
                <label htmlFor="subadmin-username" className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                  Manager Username
                </label>
                <input
                  id="subadmin-username"
                  type="text"
                  autoComplete="username"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="Enter manager username"
                  data-testid="login-username-input"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="admin-password" className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                {loginMode === 'sub_admin'
                  ? 'Manager Password'
                  : needsSetup
                  ? 'New Admin Password'
                  : 'Admin Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete={needsSetup && loginMode === 'super_admin' ? 'new-password' : 'current-password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter password"
                data-testid="login-password-input"
                className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>

            {loginMode === 'super_admin' && needsSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  Confirm Admin Password
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
              </div>
            )}

            {lockoutSecondsLeft > 0 && (
              <div
                data-testid="login-lockout-banner"
                role="alert"
                className="rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/15 p-3.5 text-xs text-[#FCA5A5]"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-[#FAFAFA]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-[#EF4444]" />
                    <span>Brute-Force Shield Active</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-[#EF4444] tabular-nums">
                    {`${String(Math.floor(lockoutSecondsLeft / 60)).padStart(2, '0')}:${String(lockoutSecondsLeft % 60).padStart(2, '0')}`}
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-[#FCA5A5]">
                  {authError || 'Too many failed password attempts. Please wait for the countdown timer to expire.'}
                </p>
              </div>
            )}

            {authError && lockoutSecondsLeft === 0 && (
              <p role="alert" className="text-xs text-[#EF4444]">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting || lockoutSecondsLeft > 0}
              data-testid="admin-login-submit-btn"
              className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] transition-colors disabled:opacity-60 cursor-pointer ${
                loginMode === 'sub_admin'
                  ? 'bg-[#10B981] text-[#050507] hover:bg-[#059669] hover:text-[#FAFAFA]'
                  : 'bg-[#EF4444] hover:bg-[#DC2626]'
              }`}
            >
              <Lock className="h-4 w-4" />
              <span>
                {lockoutSecondsLeft > 0
                  ? `Locked (${String(Math.floor(lockoutSecondsLeft / 60)).padStart(2, '0')}:${String(lockoutSecondsLeft % 60).padStart(2, '0')})`
                  : authSubmitting
                  ? 'Authenticating...'
                  : loginMode === 'sub_admin'
                  ? 'Sign In to Manager Panel'
                  : needsSetup
                  ? 'Save Password & Enter Admin'
                  : 'Sign In to Super Admin'}
              </span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      {/* Top Bar (Row 1: Brand + Role + Actions; Row 2: Clean Section Tabs) */}
      <header className="sticky top-0 z-30 border-b border-[#242429] bg-[#09090B]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <div className="shrink-0">
              <TptLogo
                size="sm"
                brandName={settingsForm?.brandName || 'WormGPT'}
                logoUrl={settingsForm?.logoUrl}
              />
            </div>
            <span className="text-[#242429] shrink-0" aria-hidden="true">/</span>
            {isSuperAdmin ? (
              <span className="font-display text-xs sm:text-sm font-medium text-[#A1A1AA] truncate">
                Super Admin
              </span>
            ) : (
              <span
                data-testid="manager-role-badge"
                className="inline-flex min-w-0 max-w-[125px] sm:max-w-[260px] items-center gap-1.5 rounded-md border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#10B981]"
              >
                <ShieldCheck className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {staffName || 'Manager'}{staffUsername ? ` (@${staffUsername})` : ''}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isSuperAdmin && (
              <button
                type="button"
                data-testid="open-change-pw-modal-btn"
                onClick={() => {
                  setPasswordFeedback(null);
                  setShowChangePwModal(true);
                }}
                title="Change Super Admin Password"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#EF4444]/60 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#EF4444]" />
                <span className="hidden sm:inline">Change Password</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadAllAdminData}
              disabled={loadingData}
              aria-label="Refresh admin data"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden xs:inline sm:inline">Chat</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out of Admin Panel"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#EF4444]/50 hover:text-[#EF4444] cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Dedicated Section Tabs Bar (cleanly fits all tabs on desktop & horizontally scrollable on mobile) */}
        <nav
          aria-label="Admin sections"
          className="border-t border-[#1D1D24] bg-[#0B0B0F]"
        >
          <div className="mx-auto flex max-w-[1440px] items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`admin-tab-${item.id}`}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#18181F] text-[#FAFAFA] border border-[#2D2D38] shadow-xs'
                      : 'text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-[#121218] border border-transparent'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#EF4444]' : ''}`} />
                  <span>{item.label}</span>
                  {(item.badge ?? 0) > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-[#EF4444] tabular-nums">
                      ({item.badge})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 space-y-6">
        {notice && (
          <div
            role="status"
            className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${
              notice.type === 'success'
                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#D1FAE5]'
                : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: DASHBOARD OVERVIEW */}
        {activeTab === 'overview' && isSuperAdmin && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: 'Registered Users',
                  hint: '(Kitne logo ne account signup kiya)',
                  value: overview?.registeredAccounts ?? 0,
                  accent: 'text-[#FAFAFA]',
                },
                {
                  label: 'Guest IPs Tracked',
                  hint: '(Bina login wale total visitors)',
                  value: overview?.guestIpsTracked ?? 0,
                  accent: 'text-[#FAFAFA]',
                },
                {
                  label: 'Prompts Generated',
                  hint: '(Total kitne AI sawal puche gaye)',
                  value: overview?.totalPrompts ?? 0,
                  accent: 'text-[#FAFAFA]',
                },
                {
                  label: 'Active Pro Users',
                  hint: '(Kitne users ka Pro plan chalu hai)',
                  value: overview?.activePro ?? 0,
                  accent: 'text-[#10B981]',
                },
                {
                  label: 'Pending Crypto',
                  hint: '(Approve hone baaki crypto orders)',
                  value: overview?.pendingPayments ?? 0,
                  accent: 'text-[#F59E0B]',
                },
                {
                  label: 'Banned IPs',
                  hint: '(Kitne users ya IP block kiye gaye)',
                  value: overview?.bannedUsers ?? 0,
                  accent: 'text-[#EF4444]',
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

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-xl border border-[#242429] bg-[#141417]">
                <div className="flex items-center justify-between border-b border-[#242429] px-5 py-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                      Recent Crypto Orders
                    </h2>
                    <p className="mt-0.5 text-[11px] text-[#71717A]">
                      (Iska kaam: Haal hi me aaye crypto payment orders ki list dekhna)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('payments')}
                    className="text-xs font-medium text-[#EF4444] hover:underline cursor-pointer shrink-0"
                  >
                    View all orders
                  </button>
                </div>
                <div className="divide-y divide-[#242429]">
                  {overview?.recentPayments && overview.recentPayments.length > 0 ? (
                    overview.recentPayments.map((order) => (
                      <div key={order.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#FAFAFA]">
                            <span className="font-semibold">{order.order_code || `#${order.id}`}</span>
                            <span className="text-[#71717A]">·</span>
                            <span>{getPlanLabel(order.plan)}</span>
                            <span className="text-[#71717A]">·</span>
                            <span>{order.coin}</span>
                            <span className="text-[#71717A]">·</span>
                            <span className="tabular-nums">${order.amount_usd}</span>
                          </div>
                          <div className="mt-1 truncate font-mono text-xs text-[#A1A1AA]">
                            {order.tx_id}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-medium capitalize whitespace-nowrap ${
                            order.status === 'approved' || order.status === 'completed'
                              ? 'text-[#10B981]'
                              : order.status === 'rejected'
                              ? 'text-[#EF4444]'
                              : order.status === 'verifying'
                              ? 'text-[#38BDF8]'
                              : 'text-[#F59E0B]'
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="px-5 py-8 text-center text-sm text-[#71717A]">
                      No crypto payment orders submitted yet.
                    </div>
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-[#242429] bg-[#141417]">
                <div className="flex items-center justify-between border-b border-[#242429] px-5 py-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                      Latest Tracked Users
                    </h2>
                    <p className="mt-0.5 text-[11px] text-[#71717A]">
                      (Iska kaam: Sabse naye registered accounts aur guest visitors ko track karna)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="text-xs font-medium text-[#EF4444] hover:underline cursor-pointer shrink-0"
                  >
                    Manage access
                  </button>
                </div>
                <div className="divide-y divide-[#242429]">
                  {overview?.recentUsers && overview.recentUsers.length > 0 ? (
                    overview.recentUsers.map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-[#FAFAFA]">
                            <span className="font-medium truncate">
                              {u.account_email ? `${u.account_name} (${u.account_email})` : u.ip_address}
                            </span>
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-[#71717A]">
                            {u.ip_address} · {u.device_fingerprint}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs font-medium ${
                              u.is_banned
                                ? 'text-[#EF4444]'
                                : u.subscription_status === 'pro'
                                ? 'text-[#10B981]'
                                : 'text-[#A1A1AA]'
                            }`}
                          >
                            {u.is_banned
                              ? 'Banned'
                              : u.subscription_status === 'pro'
                              ? `Pro (${getPlanLabel(u.plan_type)})`
                              : u.subscription_status.toUpperCase()}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#71717A] tabular-nums">
                            {u.prompts_used} prompts
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="px-5 py-8 text-center text-sm text-[#71717A]">
                      No tracked visitors yet.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: FULL USER ACCESS, ACCOUNTS & CUSTOM LICENSE KEY CONTROL */}
        {activeTab === 'users' && isSuperAdmin && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#242429] bg-[#141417] px-5 py-3.5 text-xs leading-relaxed text-[#A1A1AA]">
              <span className="font-semibold text-[#FAFAFA]">User Controls Guide: </span>
              <span className="text-[#10B981]">Grant Pro / Edit Key</span> (User ko Pro plan aur custom license key dena) ·{' '}
              <span className="text-[#FAFAFA]">Revoke</span> (Pro access hatana) ·{' '}
              <span className="text-[#FAFAFA]">Reset Limit</span> (Free trial prompt wapas reset karna) ·{' '}
              <span className="text-[#FAFAFA]">Reset PW</span> (User ka login password badalna) ·{' '}
              <span className="text-[#FCA5A5]">Ban / Unban</span> (User, IP aur Device block ya unblock karna) ·{' '}
              <span className="text-[#EF4444]">Delete</span> (User aur account ko permanently hatana)
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  aria-label="Search tracked users and accounts"
                  placeholder="Search name, email, IP, device ID, or license key..."
                  className="w-full rounded-lg border border-[#242429] bg-[#141417] py-2 pl-10 pr-4 text-sm text-[#FAFAFA] placeholder:text-[#71717A] focus:border-[#EF4444] focus:outline-none"
                />
              </div>

              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#242429] bg-[#141417] p-1">
                {['all', 'registered', 'free', 'pending', 'pro', 'banned'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setUserStatusFilter(st)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      userStatusFilter === st
                        ? 'bg-[#242429] text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#242429] bg-[#141417]">
              <table className="w-full min-w-[1220px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#242429] bg-[#111114] text-xs font-medium text-[#A1A1AA]">
                    <th className="px-4 py-3">Username & Email</th>
                    <th className="px-4 py-3">Reg IP / Last Login IP & Device</th>
                    <th className="px-4 py-3 text-right">Prompts</th>
                    <th className="px-4 py-3">Last Prompt</th>
                    <th className="px-4 py-3">Status & Expiry</th>
                    <th className="px-4 py-3">License Key</th>
                    <th className="px-4 py-3 text-right">Full Access Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242429]">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#71717A]">
                        No matching users found.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const regIp = u.registration_ip || u.ip_address;
                      const lastIp = u.last_login_ip || u.ip_address;
                      return (
                        <tr key={u.id} className="hover:bg-[#19191E]">
                          <td className="px-4 py-3.5 align-top">
                            {u.account_email ? (
                              <div>
                                <div className="text-xs font-semibold text-[#FAFAFA]">
                                  {u.account_name}
                                </div>
                                <div className="mt-0.5 text-xs text-[#A1A1AA]">
                                  {u.account_email}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="text-xs font-medium text-[#71717A]">
                                  Guest Visitor
                                </div>
                                <div className="mt-0.5 font-mono text-[11px] text-[#52525B]">
                                  #{u.id} · {u.last_active_at}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="font-mono text-xs text-[#D4D4D8]">
                              <span className="text-[#71717A]">Reg:</span> {regIp}
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-[#A1A1AA]">
                              <span className="text-[#71717A]">Last:</span> {lastIp}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                              {u.device_fingerprint}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right align-top font-mono text-xs text-[#FAFAFA] tabular-nums">
                            {u.prompts_used}
                          </td>
                          <td className="max-w-[200px] px-4 py-3.5 align-top">
                            <div className="truncate text-xs text-[#D4D4D8]" title={u.last_prompt_text}>
                              {u.last_prompt_text || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div
                              className={`text-xs font-semibold ${
                                u.is_banned
                                  ? 'text-[#EF4444]'
                                  : u.subscription_status === 'pro'
                                  ? 'text-[#10B981]'
                                  : u.subscription_status === 'pending'
                                  ? 'text-[#F59E0B]'
                                  : 'text-[#A1A1AA]'
                              }`}
                            >
                              {u.is_banned
                                ? 'Banned'
                                : u.subscription_status === 'pro'
                                ? `Pro · ${getPlanLabel(u.plan_type)}`
                                : u.subscription_status === 'pending'
                                ? 'Pending'
                                : 'Free'}
                            </div>
                            {u.subscription_status === 'pro' && !u.is_banned && (
                              <div className="mt-0.5 font-mono text-[11px] text-[#71717A] whitespace-nowrap">
                                {u.plan_type === 'lifetime'
                                  ? 'Never expires'
                                  : u.plan_expires_at
                                  ? `Exp: ${u.plan_expires_at.slice(0, 10)}`
                                  : 'Active'}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top font-mono text-xs text-[#FAFAFA]">
                            {u.license_key || '—'}
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                aria-label={`Assign license key for user #${u.id}`}
                                onClick={() => openGrantModal(u)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1 text-xs font-medium text-[#10B981] hover:bg-[#10B981]/20 cursor-pointer whitespace-nowrap"
                              >
                                <KeyRound className="h-3 w-3" />
                                <span>{u.subscription_status === 'pro' ? 'Edit Key' : 'Grant Pro'}</span>
                              </button>
                              {u.subscription_status === 'pro' && (
                                <button
                                  type="button"
                                  onClick={() => handleUserAction(u.id, 'revoke_pro')}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 text-xs font-medium text-[#A1A1AA] hover:border-[#EF4444]/50 hover:text-[#EF4444] cursor-pointer whitespace-nowrap"
                                >
                                  <XCircle className="h-3 w-3" />
                                  <span>Revoke</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleUserAction(u.id, 'reset_limit')}
                                className="inline-flex items-center gap-1 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 text-xs font-medium text-[#FAFAFA] hover:border-[#3A3A44] cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Reset Limit</span>
                              </button>
                              {u.account_id && (
                                <button
                                  type="button"
                                  aria-label={`Reset password for ${u.account_email}`}
                                  onClick={() => openResetPwModal(u)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 text-xs font-medium text-[#FAFAFA] hover:border-[#3A3A44] cursor-pointer whitespace-nowrap"
                                >
                                  <Lock className="h-3 w-3 text-[#A1A1AA]" />
                                  <span>Reset PW</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleUserAction(u.id, 'toggle_ban')}
                                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                                  u.is_banned
                                    ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981] hover:bg-[#10B981]/20'
                                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5] hover:bg-[#EF4444]/20'
                                }`}
                              >
                                {u.is_banned ? <Check className="h-3 w-3" /> : <Ban className="h-3 w-3" />}
                                <span>{u.is_banned ? 'Unban' : 'Ban'}</span>
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete user #${u.id}`}
                                onClick={() => setDeleteModalUser(u)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#242429] bg-[#09090B] px-2 py-1 text-xs font-medium text-[#71717A] hover:border-[#EF4444]/50 hover:text-[#EF4444] cursor-pointer whitespace-nowrap"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Delete</span>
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
          </div>
        )}

        {/* TAB 3: CRYPTO PAYMENT APPROVALS (WITH CUSTOM LICENSE KEY SELECTION) */}
        {activeTab === 'payments' && isSuperAdmin && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#FAFAFA]">
                  Crypto Payment Orders & Status Tracking
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  Verify transaction hashes on-chain, update live tracking status & user-visible status notes, and issue custom or auto-generated License Keys.
                </p>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  (Iska kaam: Har order ka live status — Pending, Verifying, Approved, Completed, ya Rejected — yahan se update karna aur optional note likhna, jo user ko turant &quot;Track Order&quot; me dikhega. Approved/Completed par Pro unlock aur License Key issue ho jati hai)
                </p>
              </div>
              <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[#242429] bg-[#141417] p-1">
                {['all', 'pending', 'verifying', 'approved', 'completed', 'rejected'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPaymentFilter(st)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      paymentFilter === st
                        ? 'bg-[#242429] text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:text-[#FAFAFA]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#242429] bg-[#141417]">
              <table className="w-full min-w-[1180px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#242429] bg-[#111114] text-xs font-medium text-[#A1A1AA]">
                    <th className="px-4 py-3">Order ID</th>
                    <th className="px-4 py-3">Account / IP & Device</th>
                    <th className="px-4 py-3">Plan & Amount</th>
                    <th className="px-4 py-3">Coin</th>
                    <th className="px-4 py-3">Transaction Hash (TxID)</th>
                    <th className="px-4 py-3">Current Status / Key</th>
                    <th className="px-4 py-3 text-right">Update Status, Note & License Key</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242429]">
                  {filteredPayments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#71717A]">
                        No crypto payments found for this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPayments.map((order) => {
                      const explorerUrl = getExplorerUrl(order.coin, order.tx_id);
                      const draftStatus = paymentStatusDrafts[order.id] ?? order.status;
                      const draftNote =
                        paymentNotesDrafts[order.id] !== undefined
                          ? paymentNotesDrafts[order.id]
                          : order.admin_note || '';
                      const isSaving = updatingPaymentId === order.id;

                      return (
                        <tr
                          key={order.id}
                          data-testid={`admin-order-row-${order.order_code || order.id}`}
                          className="hover:bg-[#19191E]"
                        >
                          <td className="px-4 py-3.5 align-top font-mono text-xs tabular-nums">
                            <div className="font-semibold text-[#FAFAFA]">
                              {order.order_code || `ORD-${order.id}`}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#71717A]">
                              #{order.id} · {order.created_at}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top font-mono text-xs">
                            {order.account_email && (
                              <div className="mb-0.5 font-sans text-xs font-medium text-[#FAFAFA]">
                                {order.account_email}
                              </div>
                            )}
                            <div className="text-[#D4D4D8]">{order.ip_address}</div>
                            <div className="mt-0.5 text-[11px] text-[#71717A]">
                              {order.device_fingerprint}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="text-xs font-semibold text-[#FAFAFA]">
                              {getPlanLabel(order.plan)}
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-[#10B981] tabular-nums">
                              ${order.amount_usd} USD
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top font-mono text-xs text-[#FAFAFA]">
                            {order.coin}
                          </td>
                          <td className="max-w-[220px] px-4 py-3.5 align-top">
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-mono text-xs text-[#EF4444] hover:underline break-all"
                            >
                              <span className="truncate max-w-[170px]">{order.tx_id}</span>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            </a>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div
                              className={`text-xs font-semibold capitalize ${
                                order.status === 'approved' || order.status === 'completed'
                                  ? 'text-[#10B981]'
                                  : order.status === 'rejected'
                                  ? 'text-[#EF4444]'
                                  : order.status === 'verifying'
                                  ? 'text-[#38BDF8]'
                                  : 'text-[#F59E0B]'
                              }`}
                            >
                              {order.status}
                            </div>
                            {order.license_key && (
                              <div className="mt-1 font-mono text-[11px] text-[#FAFAFA]">
                                {order.license_key}
                              </div>
                            )}
                            {order.admin_note && (
                              <div className="mt-1 max-w-[180px] text-[11px] text-[#A1A1AA]">
                                Note: {order.admin_note}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <div className="flex flex-col items-end gap-1.5">
                              <select
                                aria-label={`Order status for ${order.order_code || order.id}`}
                                data-testid={`admin-order-status-select-${order.order_code || order.id}`}
                                value={draftStatus}
                                onChange={(e) =>
                                  setPaymentStatusDrafts((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value as PaymentStatus,
                                  }))
                                }
                                className="w-52 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1.5 text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                              >
                                <option value="pending">Pending Verification</option>
                                <option value="verifying">Verifying On-Chain</option>
                                <option value="approved">Approved (Unlock Pro)</option>
                                <option value="completed">Completed (Unlock Pro)</option>
                                <option value="rejected">Rejected / Issue</option>
                              </select>

                              <input
                                type="text"
                                aria-label={`Admin status note for ${order.order_code || order.id}`}
                                data-testid={`admin-order-note-${order.order_code || order.id}`}
                                value={draftNote}
                                onChange={(e) =>
                                  setPaymentNotesDrafts((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value,
                                  }))
                                }
                                placeholder="Status note for user (optional)"
                                className="w-52 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 text-[11px] text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#38BDF8] focus:outline-none"
                              />

                              {(draftStatus === 'approved' || draftStatus === 'completed') && (
                                <input
                                  type="text"
                                  aria-label={`Custom license key for order #${order.id}`}
                                  value={paymentCustomKeys[order.id] ?? order.license_key ?? ''}
                                  onChange={(e) =>
                                    setPaymentCustomKeys((prev) => ({
                                      ...prev,
                                      [order.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Custom key (blank = auto)"
                                  className="w-52 rounded-md border border-[#242429] bg-[#09090B] px-2.5 py-1 font-mono text-[11px] uppercase text-[#FAFAFA] placeholder:normal-case placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
                                />
                              )}

                              <div className="inline-flex items-center gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  data-testid={`admin-order-save-${order.order_code || order.id}`}
                                  onClick={() => handleUpdatePaymentStatus(order)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#EF4444] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  <Save className="h-3 w-3" />
                                  <span>{isSaving ? 'Saving...' : 'Update Status'}</span>
                                </button>
                                {(order.status === 'pending' || order.status === 'verifying') && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    aria-label={`Quick approve order ${order.order_code || order.id}`}
                                    onClick={() => handleUpdatePaymentStatus(order, 'approved')}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#10B981] px-2.5 py-1.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>Approve</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: LIVE CHAT (CRAXS) SUPPORT INBOX */}
        {/* TAB: AI CHAT LOGS (Super Admin + Manager) */}
        {activeTab === 'chat_logs' && adminRole && (
          <AdminChatLogsTab role={adminRole} onNotify={showNotice} />
        )}

        {/* TAB: SUB-ADMINS / MANAGERS (Super Admin ONLY) */}
        {activeTab === 'sub_admins' && isSuperAdmin && (
          <AdminSubAdminsTab onNotify={showNotice} onRefreshOverview={loadAllAdminData} />
        )}

        {/* TAB: CRAXS LIVE SUPPORT CHAT (Super Admin + Manager) */}
        {activeTab === 'support' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 min-h-[580px]">
            {/* Left List */}
            <div className="lg:col-span-4 rounded-xl border border-[#242429] bg-[#141417] overflow-hidden flex flex-col">
              <div className="border-b border-[#242429] px-4 py-3.5">
                <h2 className="font-display text-sm font-semibold text-[#FAFAFA]">
                  {settingsForm?.supportChatName || 'Craxs'} Live Chat Inbox
                </h2>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  All incoming visitor chats ({settingsForm?.supportChatEta || '10–15 minutes'} ETA)
                </p>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  (Iska kaam: Website par aane wale sabhi live support messages yahan dekhna aur right side se reply karna)
                </p>
              </div>
              <div className="flex-1 divide-y divide-[#242429] overflow-y-auto max-h-[540px]">
                {supportSessions.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-[#71717A]">
                    No Craxs live support chats yet.
                  </div>
                ) : (
                  supportSessions.map((s) => {
                    const active = s.id === selectedSupportId;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSelectedSupportId(s.id);
                          loadSupportThread(s.id);
                        }}
                        className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                          active ? 'bg-[#1D1D23]' : 'hover:bg-[#19191E]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#FAFAFA] truncate">
                            {s.visitor_name}
                          </span>
                          <span
                            className={`text-[11px] font-medium capitalize ${
                              s.status === 'open' ? 'text-[#10B981]' : 'text-[#71717A]'
                            }`}
                          >
                            {s.status}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#A1A1AA] truncate">
                          {s.topic} · {s.visitor_contact}
                        </div>
                        {s.last_message && (
                          <div className="mt-1.5 truncate text-xs text-[#71717A]">
                            {s.last_message}
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Thread View */}
            <div className="lg:col-span-8 rounded-xl border border-[#242429] bg-[#141417] overflow-hidden flex flex-col">
              {selectedSupportSession ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242429] bg-[#111114] px-5 py-3.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#FAFAFA]">
                          {selectedSupportSession.visitor_name}
                        </h3>
                        <span className="text-xs text-[#71717A]">·</span>
                        <span className="font-mono text-xs text-[#10B981]">
                          {selectedSupportSession.visitor_contact}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-[#A1A1AA]">
                        Topic: {selectedSupportSession.topic} · IP: {selectedSupportSession.ip_address}
                        {selectedSupportSession.account_email
                          ? ` · Account: ${selectedSupportSession.account_email}`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleSupportStatus(selectedSupportSession)}
                      className="rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] hover:border-[#3A3A44] cursor-pointer"
                    >
                      {selectedSupportSession.status === 'open' ? 'Mark Closed' : 'Reopen Chat'}
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[420px]">
                    {selectedSupportMessages.map((m) => (
                      <div
                        key={m.id}
                        className={m.sender === 'agent' ? 'flex justify-end' : 'flex justify-start'}
                      >
                        <div
                          className={`max-w-[80%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            m.sender === 'agent'
                              ? 'bg-[#10B981] text-[#09090B] font-medium'
                              : m.sender === 'system'
                              ? 'border border-[#242429] bg-[#09090B] text-[#A1A1AA]'
                              : 'border border-[#242429] bg-[#1E1E24] text-[#FAFAFA]'
                          }`}
                        >
                          <div className="mb-1 text-[10px] opacity-75">
                            {m.sender === 'agent'
                              ? 'Craxs Support (You)'
                              : m.sender === 'system'
                              ? 'Craxs Auto-Reply'
                              : selectedSupportSession.visitor_name}{' '}
                            · {m.created_at}
                          </div>
                          <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={handleSendSupportReply}
                    className="flex items-center gap-2 border-t border-[#242429] bg-[#111114] p-4"
                  >
                    <input
                      type="text"
                      value={supportReply}
                      onChange={(e) => setSupportReply(e.target.value)}
                      aria-label="Reply to visitor as Craxs Support"
                      placeholder="Type your reply as Craxs Support..."
                      className="flex-1 rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!supportReply.trim() || sendingSupportReply}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#09090B] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Reply</span>
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-10 text-sm text-[#71717A]">
                  Select a Craxs conversation from the inbox to respond.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4B: SUPER BRUTE-FORCE SHIELD (SUPER ADMIN ONLY) */}
        {activeTab === 'security' && isSuperAdmin && (
          <AdminSecurityTab onNotify={showNotice} onRefreshOverview={loadAllAdminData} />
        )}

        {/* TAB 5: FULL SITE SETTINGS, LANDING PAGE, FAQ, LIVE CHAT, PLANS, WALLETS, AI & ADMIN PASSWORD */}
        {activeTab === 'settings' && isSuperAdmin && settingsForm && (
          <div className="space-y-6">
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#242429] bg-[#141417] px-5 py-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Application & Monetization Configuration
                  </h2>
                  <p className="mt-0.5 text-xs text-[#A1A1AA]">
                    Edit brand identity, landing page hero, feature cards, FAQ, free trial limits, pricing, Telegram link, live chat widget, crypto wallets, and AI prompt live.
                  </p>
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    (Iska kaam: Yahan se aap puri website ki har setting live change kar sakte hain — koi bhi change karne ke baad &quot;Save All Live Settings&quot; button zaroor dabayein)
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingSettings ? 'Saving...' : 'Save All Live Settings'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* 1. Brand, Logo, Chat Welcome Copy & Free Trial Limit */}
                <section className="rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                      Brand, Logo, Chat Welcome & Trial Limit
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                      (Iska kaam: App ka naam, logo image, chat screen ka welcome text aur guest user ke free trial prompts ki limit set karna)
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="brand-name-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Brand / App Name
                      </label>
                      <input
                        id="brand-name-input"
                        type="text"
                        value={settingsForm.brandName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, brandName: e.target.value })
                        }
                        placeholder="WormGPT"
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Puri website, Landing Page aur Chat header me aapke brand ka naam dikhana)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="free-trial-limit-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Free Trial Prompts
                      </label>
                      <input
                        id="free-trial-limit-input"
                        data-testid="free-trial-limit-input"
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={settingsForm.freeTrialLimit}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            freeTrialLimit: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-sm text-[#FAFAFA] tabular-nums focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Bina payment user ko kitne free sawal puchne milenge, jaise 2)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="premium-popup-after-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Auto Premium Popup (Prompts)
                      </label>
                      <input
                        id="premium-popup-after-input"
                        data-testid="premium-popup-after-input"
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={settingsForm.premiumPopupAfterPrompts}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            premiumPopupAfterPrompts: Math.max(
                              0,
                              Math.min(100, Number(e.target.value) || 0)
                            ),
                          })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-sm text-[#FAFAFA] tabular-nums focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Free trial khatam hone par ya itne prompts pure hote hi Premium lene ka popup automatic khul jayega, jaise 5)
                      </p>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="logo-url-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      Logo Image URL (LOGO_URL)
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        id="logo-url-input"
                        type="text"
                        value={settingsForm.logoUrl}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, logoUrl: e.target.value })
                        }
                        placeholder="/assets/aistudio/worm_f8ecd05b.jpeg"
                        className="flex-1 rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                      />
                      <div className="flex h-10 shrink-0 items-center rounded-lg border border-[#242429] bg-[#09090B] px-3">
                        <TptLogo
                          size="sm"
                          brandName={settingsForm.brandName || 'WormGPT'}
                          logoUrl={settingsForm.logoUrl}
                          showWordmark={false}
                        />
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: Apna custom logo image lagana — khali chhodne par aapka default brand logo dikhega)
                    </p>
                  </div>

                  <div>
                    <label htmlFor="welcome-headline-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      Chat Welcome Screen Headline
                    </label>
                    <input
                      id="welcome-headline-input"
                      type="text"
                      value={settingsForm.welcomeHeadline}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, welcomeHeadline: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: /chat page par naya chat kholne par beech me dikhne wali heading badalna)
                    </p>
                  </div>

                  <div>
                    <label htmlFor="welcome-subtitle-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      Chat Welcome Screen Subtitle
                    </label>
                    <textarea
                      id="welcome-subtitle-input"
                      rows={2}
                      value={settingsForm.welcomeSubtitle}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, welcomeSubtitle: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm leading-relaxed text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: /chat welcome heading ke niche dikhne wala chhota description text badalna)
                    </p>
                  </div>
                </section>

                {/* 2. Subscription Plans, Pricing & Telegram */}
                <section className="rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                      Subscription Plans, Pricing & Telegram
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                      (Iska kaam: Monthly aur Lifetime plan ka naam, dollar me price aur aapka Telegram link update karna)
                    </p>
                  </div>

                  <div>
                    <label htmlFor="telegram-url-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      Telegram Channel / Support Link
                    </label>
                    <input
                      id="telegram-url-input"
                      type="url"
                      value={settingsForm.telegramUrl}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, telegramUrl: e.target.value })
                      }
                      placeholder="https://t.me/your_channel"
                      className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: Landing Page aur Chat sidebar ke &quot;Join Telegram&quot; button par click karne par user is link par jayega)
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="monthly-plan-name-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        1 Month Plan Title
                      </label>
                      <input
                        id="monthly-plan-name-input"
                        type="text"
                        value={settingsForm.monthlyPlanName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, monthlyPlanName: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: 1 mahine wale Pro plan ka naam dikhana)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="monthly-price-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Price ($ USD)
                      </label>
                      <input
                        id="monthly-price-input"
                        type="number"
                        min={1}
                        step="1"
                        value={settingsForm.monthlyPrice}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            monthlyPrice: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-sm text-[#FAFAFA] tabular-nums focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: 1 Month plan ki price $ USD me set karna)
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="lifetime-plan-name-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Lifetime Plan Title
                      </label>
                      <input
                        id="lifetime-plan-name-input"
                        type="text"
                        value={settingsForm.lifetimePlanName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, lifetimePlanName: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Lifetime Pro plan ka naam dikhana)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="lifetime-price-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Price ($ USD)
                      </label>
                      <input
                        id="lifetime-price-input"
                        type="number"
                        min={1}
                        step="1"
                        value={settingsForm.lifetimePrice}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            lifetimePrice: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-sm text-[#FAFAFA] tabular-nums focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Lifetime plan ki price $ USD me set karna)
                      </p>
                    </div>
                  </div>
                </section>

                {/* 3. Landing Page Hero & 3 Feature Cards (Full Width) */}
                <section className="lg:col-span-2 rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-5">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                      Landing Page Hero & Feature Cards (/)
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                      (Iska kaam: Website kholte hi jo main Landing Page dikhta hai uski headline, badge, button text aur 3 feature cards yahan se change karna)
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label htmlFor="hero-badge-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Hero Top Badge
                      </label>
                      <input
                        id="hero-badge-input"
                        type="text"
                        value={settingsForm.heroBadge}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, heroBadge: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Main heading ke upar red colour me dikhne wali tagline badalna)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="hero-cta-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Primary CTA Button Text
                      </label>
                      <input
                        id="hero-cta-input"
                        type="text"
                        value={settingsForm.heroCtaText}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, heroCtaText: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Hero section ke main red &quot;Try Now&quot; button par likha text badalna)
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label htmlFor="hero-headline-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Hero Main Headline
                      </label>
                      <input
                        id="hero-headline-input"
                        type="text"
                        value={settingsForm.heroHeadline}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, heroHeadline: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Landing Page ki sabse badi main heading badalna)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="hero-subheadline-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Hero Subheadline
                      </label>
                      <textarea
                        id="hero-subheadline-input"
                        rows={2}
                        value={settingsForm.heroSubheadline}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, heroSubheadline: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm leading-relaxed text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Main heading ke niche likhi detail line badalna)
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-[#242429] pt-4">
                    <div className="mb-3">
                      <span className="text-xs font-semibold text-[#FAFAFA]">
                        3 Feature Cards (Capabilities Grid)
                      </span>
                      <p className="mt-0.5 text-[11px] text-[#71717A]">
                        (Iska kaam: Landing Page ke 3 dark feature cards ka title aur description badalna)
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {settingsForm.landingFeatures.map((feat, idx) => (
                        <div
                          key={idx}
                          className="space-y-2.5 rounded-lg border border-[#242429] bg-[#09090B] p-4"
                        >
                          <div className="font-mono text-[11px] text-[#EF4444]">
                            Feature Card 0{idx + 1}
                          </div>
                          <input
                            type="text"
                            aria-label={`Feature ${idx + 1} title`}
                            value={feat.title}
                            onChange={(e) => {
                              const next = [...settingsForm.landingFeatures];
                              next[idx] = { ...next[idx], title: e.target.value };
                              setSettingsForm({ ...settingsForm, landingFeatures: next });
                            }}
                            placeholder="Feature title"
                            className="w-full rounded-md border border-[#242429] bg-[#141417] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                          />
                          <textarea
                            rows={3}
                            aria-label={`Feature ${idx + 1} description`}
                            value={feat.description}
                            onChange={(e) => {
                              const next = [...settingsForm.landingFeatures];
                              next[idx] = { ...next[idx], description: e.target.value };
                              setSettingsForm({ ...settingsForm, landingFeatures: next });
                            }}
                            placeholder="Feature description"
                            className="w-full rounded-md border border-[#242429] bg-[#141417] px-3 py-1.5 text-xs leading-relaxed text-[#D4D4D8] focus:border-[#EF4444] focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                {/* 4. Landing Page FAQ Accordion Manager (Full Width) */}
                <section className="lg:col-span-2 rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                        Landing Page FAQ Accordion
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                        (Iska kaam: Landing Page ke FAQ section me dikhne wale sawal aur jawab yahan se edit karna, naya FAQ jodna ya purana hatana)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsForm({
                          ...settingsForm,
                          landingFaqs: [
                            ...settingsForm.landingFaqs,
                            { q: 'New question?', a: 'Enter the answer here.' },
                          ],
                        })
                      }
                      disabled={settingsForm.landingFaqs.length >= 15}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#10B981] hover:text-[#10B981] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add FAQ Item</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {settingsForm.landingFaqs.map((faq, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-[#242429] bg-[#09090B] p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[#A1A1AA]">
                            FAQ #{idx + 1} (Sawal aur Jawab)
                          </span>
                          {settingsForm.landingFaqs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = settingsForm.landingFaqs.filter((_, i) => i !== idx);
                                setSettingsForm({ ...settingsForm, landingFaqs: next });
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          aria-label={`FAQ ${idx + 1} question`}
                          value={faq.q}
                          onChange={(e) => {
                            const next = [...settingsForm.landingFaqs];
                            next[idx] = { ...next[idx], q: e.target.value };
                            setSettingsForm({ ...settingsForm, landingFaqs: next });
                          }}
                          placeholder="Question"
                          className="w-full rounded-md border border-[#242429] bg-[#141417] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                        />
                        <textarea
                          rows={2}
                          aria-label={`FAQ ${idx + 1} answer`}
                          value={faq.a}
                          onChange={(e) => {
                            const next = [...settingsForm.landingFaqs];
                            next[idx] = { ...next[idx], a: e.target.value };
                            setSettingsForm({ ...settingsForm, landingFaqs: next });
                          }}
                          placeholder="Answer"
                          className="w-full rounded-md border border-[#242429] bg-[#141417] px-3 py-1.5 text-xs leading-relaxed text-[#D4D4D8] focus:border-[#EF4444] focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* 5. Moveable Live Support Chat Widget Settings */}
                <section className="rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                        Live Support Chat Widget
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                        (Iska kaam: Website par chalne wale moveable Craxs live chat widget ko ON/OFF karna, naam aur reply time badalna)
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] cursor-pointer shrink-0">
                      <input
                        id="support-chat-enabled-toggle"
                        type="checkbox"
                        checked={settingsForm.supportChatEnabled}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            supportChatEnabled: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 accent-[#10B981] cursor-pointer"
                      />
                      <span>{settingsForm.supportChatEnabled ? 'Enabled' : 'Hidden'}</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="support-chat-name-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Chat Widget Name
                      </label>
                      <input
                        id="support-chat-name-input"
                        type="text"
                        value={settingsForm.supportChatName}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, supportChatName: e.target.value })
                        }
                        placeholder="Craxs"
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: Floating chat button par dikhne wala naam set karna, jaise Craxs)
                      </p>
                    </div>
                    <div>
                      <label htmlFor="support-chat-eta-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                        Estimated Reply Time
                      </label>
                      <input
                        id="support-chat-eta-input"
                        type="text"
                        value={settingsForm.supportChatEta}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, supportChatEta: e.target.value })
                        }
                        placeholder="10–15 minutes"
                        className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        (Iska kaam: User ko reply ka estimated time batana, jaise 10-15 minutes)
                      </p>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="support-chat-welcome-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      Intake Greeting Message
                    </label>
                    <textarea
                      id="support-chat-welcome-input"
                      rows={3}
                      value={settingsForm.supportChatWelcome}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, supportChatWelcome: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm leading-relaxed text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: Live chat kholne par user ko sabse pehle dikhne wala welcome message set karna)
                    </p>
                  </div>
                </section>

                {/* 6. AI Engine System Prompt */}
                <section className="rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                      AI Engine System Prompt
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                      (Iska kaam: AI model ko rules aur behaviour batana ki wo har user ke sawal ka jawab kis tone aur style me de)
                    </p>
                  </div>

                  <div>
                    <label htmlFor="system-prompt-input" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                      SYSTEM_PROMPT
                    </label>
                    <textarea
                      id="system-prompt-input"
                      rows={7}
                      value={settingsForm.systemPrompt}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, systemPrompt: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm leading-relaxed text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#71717A]">
                      (Iska kaam: Ye instruction har AI chat request ke saath background me bheja jata hai)
                    </p>
                  </div>
                </section>

                {/* 7. Cryptocurrency Deposit Wallets */}
                <section className="lg:col-span-2 rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                        Cryptocurrency Deposit Wallets
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                        (Iska kaam: Har crypto coin ke liye apna payment wallet address dalna — user ko checkout me yahi address aur iska live QR code dikhega)
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {SUPPORTED_COINS.map((coin) => (
                      <div key={coin.code}>
                        <label
                          htmlFor={`wallet-${coin.code}`}
                          className="mb-1 block text-xs font-medium text-[#FAFAFA]"
                        >
                          {coin.name} <span className="text-[#71717A]">· {coin.network}</span>
                        </label>
                        <input
                          id={`wallet-${coin.code}`}
                          type="text"
                          value={settingsForm.wallets[coin.code] || ''}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              wallets: {
                                ...settingsForm.wallets,
                                [coin.code as CoinCode]: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 font-mono text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                        />
                        <p className="mt-1 text-[11px] text-[#71717A]">
                          (Iska kaam: {coin.name} ({coin.network}) payment receive karne ke liye aapka wallet address)
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#EF4444] px-5 py-2.5 text-sm font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      <span>{savingSettings ? 'Saving Settings...' : 'Save All Live Settings'}</span>
                    </button>
                  </div>
                </section>
              </div>
            </form>

            {/* 8. Separate Security Card: Change Admin Panel Password */}
            <form
              onSubmit={handleChangeAdminPassword}
              className="rounded-xl border border-[#242429] bg-[#141417] p-6 space-y-4"
            >
              <div>
                <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                  Change Admin Panel Password
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                  (Iska kaam: /admin login ka password kabhi bhi badalna — password change hote hi baaki sabhi purane admin sessions logout ho jayenge)
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label htmlFor="current-admin-pw" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                    Current Password
                  </label>
                  <input
                    id="current-admin-pw"
                    type="password"
                    autoComplete="current-password"
                    value={currentAdminPw}
                    onChange={(e) => setCurrentAdminPw(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    (Iska kaam: Abhi jo purana admin password chal raha hai wo dalein)
                  </p>
                </div>
                <div>
                  <label htmlFor="new-admin-pw" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                    New Password
                  </label>
                  <input
                    id="new-admin-pw"
                    type="password"
                    autoComplete="new-password"
                    value={newAdminPw}
                    onChange={(e) => setNewAdminPw(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    (Iska kaam: Naya password dalein, kam se kam 6 characters)
                  </p>
                </div>
                <div>
                  <label htmlFor="confirm-new-admin-pw" className="mb-1.5 block text-xs font-medium text-[#FAFAFA]">
                    Confirm New Password
                  </label>
                  <input
                    id="confirm-new-admin-pw"
                    type="password"
                    autoComplete="new-password"
                    value={confirmNewAdminPw}
                    onChange={(e) => setConfirmNewAdminPw(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#71717A]">
                    (Iska kaam: Confirm karne ke liye naya password dobara dalein)
                  </p>
                </div>
              </div>

              {passwordFeedback && (
                <p
                  role="alert"
                  className={`text-xs ${
                    passwordFeedback.type === 'success' ? 'text-[#10B981]' : 'text-[#EF4444]'
                  }`}
                >
                  {passwordFeedback.text}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#EF4444] hover:text-[#FAFAFA] disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5 text-[#EF4444]" />
                  <span>{changingPassword ? 'Updating Password...' : 'Update Admin Password'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      {/* Assign Custom License Key & Plan Modal */}
      {grantModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grant-key-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#242429] bg-[#141417] p-6 text-[#FAFAFA] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="grant-key-modal-title" className="font-display text-lg font-semibold">
                  Assign License Key & Access
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  {grantModalUser.account_email
                    ? `${grantModalUser.account_name} (${grantModalUser.account_email})`
                    : `${grantModalUser.ip_address} · ${grantModalUser.device_fingerprint}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrantModalUser(null)}
                aria-label="Close assign key dialog"
                className="rounded-md p-1.5 text-[#A1A1AA] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmGrant} className="mt-5 space-y-4">
              <div>
                <span className="mb-1.5 block text-xs font-medium text-[#A1A1AA]">
                  Subscription Plan
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGrantPlanType('monthly')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      grantPlanType === 'monthly'
                        ? 'border-[#EF4444] bg-[#EF4444]/10 text-[#FAFAFA]'
                        : 'border-[#242429] bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    1 Month (${settingsForm?.monthlyPrice ?? 89})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrantPlanType('lifetime')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                      grantPlanType === 'lifetime'
                        ? 'border-[#EF4444] bg-[#EF4444]/10 text-[#FAFAFA]'
                        : 'border-[#242429] bg-[#09090B] text-[#A1A1AA]'
                    }`}
                  >
                    Lifetime (${settingsForm?.lifetimePrice ?? 299})
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="custom-license-key-field" className="text-xs font-medium text-[#A1A1AA]">
                    License Key to Issue
                  </label>
                  <button
                    type="button"
                    onClick={() => setGrantCustomKey(generateClientPreviewKey())}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#10B981] hover:underline cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Auto-Generate</span>
                  </button>
                </div>
                <input
                  id="custom-license-key-field"
                  type="text"
                  value={grantCustomKey}
                  onChange={(e) => setGrantCustomKey(e.target.value)}
                  placeholder="Enter custom key e.g. WORM-VIP-2026-01"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 font-mono text-sm uppercase text-[#FAFAFA] focus:border-[#10B981] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGrantModalUser(null)}
                  className="rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={grantSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-60 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{grantSubmitting ? 'Saving...' : 'Grant Access & Assign Key'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Reset Registered Account Password Modal */}
      {resetPwModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#242429] bg-[#141417] p-6 text-[#FAFAFA] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="reset-pw-modal-title" className="font-display text-lg font-semibold">
                  Reset User Password
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  {resetPwModalUser.account_name} ({resetPwModalUser.account_email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetPwModalUser(null)}
                aria-label="Close reset password dialog"
                className="rounded-md p-1.5 text-[#A1A1AA] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmResetPw} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="reset-user-pw-input"
                  className="mb-1.5 block text-xs font-medium text-[#A1A1AA]"
                >
                  New Account Password
                </label>
                <input
                  id="reset-user-pw-input"
                  type="password"
                  autoComplete="new-password"
                  value={resetPwValue}
                  onChange={(e) => setResetPwValue(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[#71717A]">
                  Existing login sessions for this user will be immediately revoked.
                </p>
              </div>

              {resetPwError && (
                <p role="alert" className="text-xs text-[#EF4444]">
                  {resetPwError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPwModalUser(null)}
                  className="rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetPwSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{resetPwSubmitting ? 'Resetting...' : 'Reset Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-user-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#EF4444]/30 bg-[#141417] p-6 text-[#FAFAFA] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="delete-user-modal-title" className="font-display text-lg font-semibold">
                  Delete User Record?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
                  This permanently removes{' '}
                  <span className="font-semibold text-[#FAFAFA]">
                    {deleteModalUser.account_email
                      ? `${deleteModalUser.account_name} (${deleteModalUser.account_email})`
                      : `${deleteModalUser.ip_address} / ${deleteModalUser.device_fingerprint}`}
                  </span>{' '}
                  including active sessions and tracked history. This action cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                aria-label="Close delete confirmation dialog"
                className="rounded-md p-1.5 text-[#A1A1AA] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteSubmitting}
                onClick={handleConfirmDeleteUser}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deleteSubmitting ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Change Super Admin Password Modal */}
      {isSuperAdmin && showChangePwModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-change-pw-title"
          data-testid="change-pw-modal"
        >
          <div className="w-full max-w-md rounded-xl border border-[#242429] bg-[#141417] p-6 text-[#FAFAFA] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="quick-change-pw-title" className="font-display text-lg font-semibold">
                  Change Super Admin Password
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  (Iska kaam: Super Admin Panel ka password turant badalna. Naya password save hote hi purane admin sessions logout ho jayenge.)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowChangePwModal(false)}
                aria-label="Close change password dialog"
                className="rounded-md p-1.5 text-[#A1A1AA] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleChangeAdminPassword} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="modal-current-admin-pw"
                  className="mb-1.5 block text-xs font-medium text-[#FAFAFA]"
                >
                  Current Password
                </label>
                <input
                  id="modal-current-admin-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentAdminPw}
                  onChange={(e) => setCurrentAdminPw(e.target.value)}
                  placeholder="Enter current admin password"
                  data-testid="modal-current-pw-input"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-new-admin-pw"
                  className="mb-1.5 block text-xs font-medium text-[#FAFAFA]"
                >
                  New Password
                </label>
                <input
                  id="modal-new-admin-pw"
                  type="password"
                  autoComplete="new-password"
                  value={newAdminPw}
                  onChange={(e) => setNewAdminPw(e.target.value)}
                  placeholder="At least 6 characters"
                  data-testid="modal-new-pw-input"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-confirm-new-admin-pw"
                  className="mb-1.5 block text-xs font-medium text-[#FAFAFA]"
                >
                  Confirm New Password
                </label>
                <input
                  id="modal-confirm-new-admin-pw"
                  type="password"
                  autoComplete="new-password"
                  value={confirmNewAdminPw}
                  onChange={(e) => setConfirmNewAdminPw(e.target.value)}
                  placeholder="Re-enter new password"
                  data-testid="modal-confirm-pw-input"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
              </div>

              {passwordFeedback && (
                <p
                  role="alert"
                  className={`text-xs ${
                    passwordFeedback.type === 'success' ? 'text-[#10B981]' : 'text-[#EF4444]'
                  }`}
                >
                  {passwordFeedback.text}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChangePwModal(false)}
                  className="rounded-lg border border-[#242429] bg-[#09090B] px-4 py-2 text-xs font-medium text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={changingPassword}
                  data-testid="modal-save-pw-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{changingPassword ? 'Updating...' : 'Update Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
