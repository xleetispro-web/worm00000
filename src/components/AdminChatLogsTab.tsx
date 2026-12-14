import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  Clock,
  Copy,
  Globe,
  History,
  Laptop,
  Mail,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { AdminRole, AiChatLogEntry, AiChatLogUserSummary } from '../shared/types';

interface AdminChatLogsTabProps {
  role: AdminRole;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function summarizeDevice(ua: string): string {
  if (!ua) return 'Unknown Browser';
  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}${isMobile ? ' (Mobile)' : ''}`;
}

function getInitials(name: string): string {
  const cleaned = (name || 'G').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export const AdminChatLogsTab: React.FC<AdminChatLogsTabProps> = ({ role, onNotify }) => {
  const [users, setUsers] = useState<AiChatLogUserSummary[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'registered' | 'guest' | 'pro'>('all');

  const [selectedIdentity, setSelectedIdentity] = useState<string | null>(null);
  const [logs, setLogs] = useState<AiChatLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  const isSuperAdmin = role === 'super_admin';

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (filter !== 'all') params.set('filter', filter);
      const res = await fetch(`/api/admin/chat-logs?${params.toString()}`, {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { users?: AiChatLogUserSummary[] };
      const list = data.users ?? [];
      setUsers(list);
      setSelectedIdentity((prev) => {
        if (prev && list.some((u) => u.identity_key === prev)) return prev;
        return list.length > 0 ? list[0].identity_key : null;
      });
    } catch {
      onNotify('error', 'Failed to load AI chat logs.');
    } finally {
      setLoadingUsers(false);
    }
  }, [search, filter, onNotify]);

  const loadUserLogs = useCallback(async (identityKey: string) => {
    setLoadingLogs(true);
    try {
      const res = await fetch(
        `/api/admin/chat-logs/thread?identity=${encodeURIComponent(identityKey)}`,
        { credentials: 'include' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { logs?: AiChatLogEntry[] };
      setLogs(data.logs ?? []);
      setSelectedThreadId('all');
    } catch {
      // ignore
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadUsers();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  useEffect(() => {
    if (selectedIdentity) {
      loadUserLogs(selectedIdentity);
    } else {
      setLogs([]);
    }
  }, [selectedIdentity, loadUserLogs]);

  const selectedSummary = useMemo(
    () => users.find((u) => u.identity_key === selectedIdentity) ?? null,
    [users, selectedIdentity]
  );

  const threadIds = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) {
      set.add(l.thread_id || 'default');
    }
    return Array.from(set);
  }, [logs]);

  const visibleLogs = useMemo(() => {
    if (selectedThreadId === 'all') return logs;
    return logs.filter((l) => (l.thread_id || 'default') === selectedThreadId);
  }, [logs, selectedThreadId]);

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onNotify('error', 'Clipboard copy failed.');
    }
  };

  const handleCopyFullTranscript = async () => {
    if (!selectedSummary || visibleLogs.length === 0) return;
    const header = [
      `User: ${selectedSummary.user_name}${selectedSummary.user_email ? ` (${selectedSummary.user_email})` : ' (Guest)'}`,
      `IP: ${selectedSummary.ip_address} | Device: ${selectedSummary.device_fingerprint}`,
      `Total Prompts: ${visibleLogs.length}`,
      '----------------------------------------',
    ].join('\n');

    const body = [...visibleLogs]
      .reverse()
      .map(
        (entry, idx) =>
          `#${idx + 1} [${entry.created_at}] (${entry.thread_id || 'default'})\nUSER: ${entry.prompt_text}\n\nWORMGPT: ${entry.response_text}\n`
      )
      .join('\n----------------------------------------\n');

    await copyValue('full-transcript', `${header}\n${body}`);
    onNotify('success', 'Full chat transcript copied to clipboard.');
  };

  const handleDeleteSingleLog = async (logId: number) => {
    if (!isSuperAdmin) return;
    try {
      const res = await fetch(`/api/admin/chat-logs/${logId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: ADMIN_HEADERS,
      });
      if (!res.ok) {
        onNotify('error', 'Failed to delete chat log entry.');
        return;
      }
      setLogs((prev) => prev.filter((l) => l.id !== logId));
      loadUsers();
      onNotify('success', 'Prompt log entry removed.');
    } catch {
      onNotify('error', 'Network error while deleting log.');
    }
  };

  const handleClearUserLogs = async () => {
    if (!isSuperAdmin || !selectedIdentity) return;
    setClearingAll(true);
    try {
      const res = await fetch('/api/admin/chat-logs/clear', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ identity: selectedIdentity }),
      });
      if (!res.ok) {
        onNotify('error', 'Failed to clear user logs.');
        return;
      }
      setLogs([]);
      await loadUsers();
      onNotify('success', 'All AI chat logs cleared for this user.');
    } catch {
      onNotify('error', 'Network error while clearing user logs.');
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="ai-chat-logs-panel">
      {/* Header + Search + Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#242429] bg-[#111116] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <History className="h-4 w-4 text-[#EF4444] shrink-0" />
            <h1 className="font-display text-lg font-semibold text-[#FAFAFA]">
              User AI Prompts &amp; Chat History
            </h1>
            <span className="rounded-md border border-[#242429] bg-[#09090B] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA] tabular-nums whitespace-nowrap shrink-0">
              {users.length} {users.length === 1 ? 'user' : 'users'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#71717A]">
            (Iska kaam: Har user ya guest ka naam, email, IP address, device ID aur unke poore AI prompts + WormGPT ke jawab yahan se real-time dekhna aur copy/handle karna)
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            loadUsers();
            if (selectedIdentity) loadUserLogs(selectedIdentity);
          }}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#242429] bg-[#09090B] px-3 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] sm:self-center cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers || loadingLogs ? 'animate-spin' : ''}`} />
          <span>Refresh Logs</span>
        </button>
      </div>

      {/* Search Bar & Filter Pills */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#52525B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, IP address, device ID, or prompt text..."
            data-testid="chat-logs-search-input"
            className="w-full rounded-lg border border-[#242429] bg-[#141417] py-2 pl-9 pr-3 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[#242429] bg-[#141417] p-1 self-start">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'registered', label: 'Registered' },
              { id: 'guest', label: 'Guests' },
              { id: 'pro', label: 'Pro' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/40'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: User / Visitor Directory */}
        <div className="overflow-hidden rounded-xl border border-[#242429] bg-[#111116] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-[#242429] bg-[#141418] px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
              Active Chatters ({users.length})
            </span>
            <span className="text-[11px] text-[#71717A]">Latest first</span>
          </div>

          <div className="max-h-[640px] divide-y divide-[#1D1D24] overflow-y-auto">
            {loadingUsers && users.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[#71717A]">
                Loading user chat histories...
              </div>
            ) : users.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Sparkles className="mx-auto h-7 w-7 text-[#3F3F46]" />
                <p className="mt-2.5 text-sm font-medium text-[#FAFAFA]">No AI chat history yet</p>
                <p className="mt-1 text-xs text-[#71717A]">
                  Whenever any visitor or user sends a prompt on WormGPT, their full profile, IP, and conversation will appear here.
                </p>
              </div>
            ) : (
              users.map((u) => {
                const isSelected = u.identity_key === selectedIdentity;
                return (
                  <button
                    key={u.identity_key}
                    type="button"
                    onClick={() => setSelectedIdentity(u.identity_key)}
                    data-testid={`chat-log-user-${u.identity_key}`}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#191418] border-l-2 border-l-[#EF4444]'
                        : 'hover:bg-[#16161C] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-display text-xs font-bold ${
                        u.subscription_status === 'pro'
                          ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                          : u.account_id
                          ? 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5]'
                          : 'border-[#2B2B35] bg-[#0B0B0F] text-[#A1A1AA]'
                      }`}
                    >
                      {getInitials(u.user_name)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-[#FAFAFA]">
                          {u.user_name}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            u.subscription_status === 'pro'
                              ? 'bg-[#10B981]/15 text-[#10B981]'
                              : 'bg-[#242429] text-[#A1A1AA]'
                          }`}
                        >
                          {u.subscription_status}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#A1A1AA]">
                        {u.user_email ? (
                          <span className="truncate max-w-[160px] text-[#D4D4D8]">{u.user_email}</span>
                        ) : (
                          <span className="text-[#71717A]">Guest</span>
                        )}
                        <span className="text-[#3F3F46]">·</span>
                        <span className="font-mono text-[10px] text-[#A1A1AA]">{u.ip_address}</span>
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#A1A1AA]">
                        “{u.last_prompt}”
                      </p>

                      <div className="mt-2 flex items-center justify-between text-[10px] text-[#71717A]">
                        <span className="font-mono">
                          {u.total_messages} prompt{u.total_messages === 1 ? '' : 's'} · {u.thread_count}{' '}
                          chat{u.thread_count === 1 ? '' : 's'}
                        </span>
                        <span className="font-mono">{u.last_active_at}</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Detailed User Identity Card + Full Prompt/Response Timeline */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-[#242429] bg-[#111116] lg:col-span-8">
          {selectedSummary ? (
            <>
              {/* Rich User Identity Card */}
              <div className="border-b border-[#242429] bg-[#14141A] p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 font-display text-sm font-bold text-[#FAFAFA]">
                      {getInitials(selectedSummary.user_name)}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-base font-semibold text-[#FAFAFA]">
                          {selectedSummary.user_name}
                        </h2>
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            selectedSummary.subscription_status === 'pro'
                              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                              : 'border-[#2B2B35] bg-[#0B0B0F] text-[#A1A1AA]'
                          }`}
                        >
                          {selectedSummary.subscription_status}
                        </span>
                        <span className="rounded-md border border-[#242429] bg-[#09090B] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                          {selectedSummary.account_id ? 'Registered Account' : 'Guest Session'}
                        </span>
                      </div>

                      <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs text-[#A1A1AA] sm:grid-cols-2">
                        <div className="flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5 text-[#71717A]" />
                          <span className="truncate">
                            {selectedSummary.user_email || 'No email (Guest visitor)'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Globe className="h-3.5 w-3.5 text-[#EF4444]" />
                          <span className="font-mono text-[#FAFAFA]" data-testid="chat-log-detail-ip">
                            {selectedSummary.ip_address}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyValue('ip', selectedSummary.ip_address)}
                            title="Copy IP address"
                            className="rounded p-0.5 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {copiedId === 'ip' ? (
                              <Check className="h-3 w-3 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Laptop className="h-3.5 w-3.5 text-[#71717A]" />
                          <span className="truncate">
                            {summarizeDevice(selectedSummary.user_agent)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[#71717A]">Device ID:</span>
                          <span className="truncate font-mono text-[11px] text-[#D4D4D8] max-w-[170px]">
                            {selectedSummary.device_fingerprint}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyValue('fp', selectedSummary.device_fingerprint)}
                            title="Copy Device ID"
                            className="rounded p-0.5 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {copiedId === 'fp' ? (
                              <Check className="h-3 w-3 text-[#10B981]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyFullTranscript}
                      disabled={visibleLogs.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] disabled:opacity-40 cursor-pointer"
                    >
                      {copiedId === 'full-transcript' ? (
                        <Check className="h-3.5 w-3.5 text-[#10B981]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      )}
                      <span>Copy Chat</span>
                    </button>

                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={handleClearUserLogs}
                        disabled={clearingAll || logs.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 text-xs font-medium text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/20 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{clearingAll ? 'Clearing...' : 'Clear Logs'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Thread Filter Tabs (when user has multiple threads) */}
                {threadIds.length > 1 && (
                  <div className="mt-3 flex items-center gap-1.5 overflow-x-auto border-t border-[#22222A] pt-3">
                    <button
                      type="button"
                      onClick={() => setSelectedThreadId('all')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                        selectedThreadId === 'all'
                          ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/40'
                          : 'bg-[#09090B] text-[#A1A1AA] border border-[#242429]'
                      }`}
                    >
                      All Threads ({logs.length})
                    </button>
                    {threadIds.map((tid, idx) => (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => setSelectedThreadId(tid)}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] whitespace-nowrap cursor-pointer ${
                          selectedThreadId === tid
                            ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/40'
                            : 'bg-[#09090B] text-[#A1A1AA] border border-[#242429]'
                        }`}
                      >
                        Chat #{idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Conversation Prompts & Responses List */}
              <div className="max-h-[560px] flex-1 space-y-4 overflow-y-auto bg-[#08080B] p-4 sm:p-5">
                {loadingLogs ? (
                  <div className="py-12 text-center text-xs text-[#71717A]">
                    Loading conversation transcript...
                  </div>
                ) : visibleLogs.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#71717A]">
                    No prompt entries recorded for this selection.
                  </div>
                ) : (
                  visibleLogs.map((entry, idx) => (
                    <div
                      key={entry.id}
                      data-testid={`chat-log-entry-${entry.id}`}
                      className="overflow-hidden rounded-xl border border-[#22222B] bg-[#101015] shadow-sm"
                    >
                      {/* Exchange Metadata Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D1D25] bg-[#14141B] px-3.5 py-2 text-[11px] text-[#A1A1AA]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-[#FAFAFA]">
                            Prompt #{visibleLogs.length - idx}
                          </span>
                          <span className="text-[#3F3F46]">·</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                            <Clock className="h-3 w-3 text-[#71717A]" />
                            {entry.created_at}
                          </span>
                          {entry.model_name && (
                            <>
                              <span className="text-[#3F3F46]">·</span>
                              <span className="rounded bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                                {entry.model_name}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              copyValue(
                                `entry-${entry.id}`,
                                `USER: ${entry.prompt_text}\n\nWORMGPT: ${entry.response_text}`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-[#242429] bg-[#09090B] px-2 py-0.5 text-[10px] text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {copiedId === `entry-${entry.id}` ? (
                              <Check className="h-2.5 w-2.5 text-[#10B981]" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                            <span>Copy</span>
                          </button>

                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSingleLog(entry.id)}
                              title="Delete this log entry"
                              className="inline-flex items-center rounded border border-[#242429] bg-[#09090B] p-1 text-[#71717A] hover:border-[#EF4444]/40 hover:text-[#EF4444] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* User Prompt Bubble */}
                      <div className="border-b border-[#1A1A22] bg-[#161013]/70 p-3.5 sm:p-4">
                        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#FCA5A5]">
                          <User className="h-3 w-3 text-[#EF4444]" />
                          <span>User Prompt ({entry.user_name})</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#FAFAFA]">
                          {entry.prompt_text}
                        </p>
                      </div>

                      {/* WormGPT Response Bubble */}
                      <div className="bg-[#0D0D12] p-3.5 sm:p-4">
                        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
                          <Bot className="h-3 w-3 text-[#10B981]" />
                          <span>WormGPT Response</span>
                        </div>
                        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-xs sm:text-sm leading-relaxed text-[#D4D4D8]">
                          {entry.response_text || (
                            <span className="italic text-[#71717A]">(No response text captured)</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="flex h-[520px] flex-col items-center justify-center px-6 text-center">
              <History className="h-8 w-8 text-[#3F3F46]" />
              <p className="mt-3 text-sm font-medium text-[#FAFAFA]">
                Select a user to inspect their AI chat history
              </p>
              <p className="mt-1 max-w-sm text-xs text-[#71717A]">
                Click any user or guest on the left to view their name, IP address, device ID, and complete WormGPT prompt &amp; response timeline.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
