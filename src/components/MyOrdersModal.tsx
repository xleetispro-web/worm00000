import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import type { PublicSettings, UserOrdersSummary } from '../shared/types';
import { TptLogo } from './TptLogo';

interface MyOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
  publicSettings: PublicSettings;
  userEmail?: string | null;
  onUpgradeClick: () => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Lifetime / Never';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusBadge(status: 'active' | 'pending' | 'expired' | 'revoked' | 'none') {
  switch (status) {
    case 'active':
      return {
        label: 'Active',
        classes: 'border-[#10B981]/45 bg-[#10B981]/15 text-[#6EE7B7]',
      };
    case 'pending':
      return {
        label: 'Pending Admin Approval',
        classes: 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#FDE68A]',
      };
    case 'revoked':
      return {
        label: 'Revoked',
        classes: 'border-[#EF4444]/45 bg-[#EF4444]/15 text-[#FCA5A5]',
      };
    case 'expired':
      return {
        label: 'Expired',
        classes: 'border-[#71717A]/45 bg-[#71717A]/15 text-[#D4D4D8]',
      };
    default:
      return {
        label: 'Inactive',
        classes: 'border-[#27272A] bg-[#141418] text-[#A1A1AA]',
      };
  }
}

export const MyOrdersModal: React.FC<MyOrdersModalProps> = ({
  isOpen,
  onClose,
  publicSettings,
  userEmail,
  onUpgradeClick,
}) => {
  const [summary, setSummary] = useState<UserOrdersSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  const brandName = publicSettings.brandName || 'WormGPT';

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/account/orders', { credentials: 'include' });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: UserOrdersSummary;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.summary) {
        setError(data.message || 'Unable to load your subscription and order history.');
        return;
      }
      setSummary(data.summary);
    } catch {
      setError('Network error while fetching your orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadOrders();
  }, [isOpen, loadOrders]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async (keyCode: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(keyCode);
      setCopiedKeyId(tag);
      setTimeout(() => setCopiedKeyId((prev) => (prev === tag ? null : prev)), 1800);
    } catch {
      // Fallback copy
      const el = document.createElement('textarea');
      el.value = keyCode;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedKeyId(tag);
      setTimeout(() => setCopiedKeyId((prev) => (prev === tag ? null : prev)), 1800);
    }
  };

  const primaryBadge = getStatusBadge(summary?.activeOrPendingStatus ?? 'none');

  return (
    <div
      data-testid="my-orders-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050505]/90 p-3 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-orders-modal-title"
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#EF4444]/35 bg-[#08080C]/98 text-[#FAFAFA] shadow-[0_30px_90px_rgba(0,0,0,0.95),0_0_65px_rgba(239,68,68,0.14)] backdrop-blur-2xl">
        <div
          aria-hidden="true"
          className="h-[2px] w-full shrink-0 bg-gradient-to-r from-transparent via-[#EF4444] to-[#10B981]/80"
        />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#1A1A24] px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <TptLogo
              size="sm"
              brandName={brandName}
              logoUrl={publicSettings.logoUrl}
              showWordmark={false}
              className="shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="my-orders-modal-title"
                  className="font-display text-base sm:text-lg font-bold text-[#FAFAFA] truncate"
                >
                  My Orders &amp; Subscription
                </h2>
                <span className="hidden sm:inline-flex items-center gap-1 rounded border border-[#242432] bg-[#101018] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                  <Receipt className="h-3 w-3 text-[#10B981]" />
                  <span>Account Billing</span>
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#A1A1AA] truncate">
                {userEmail
                  ? `Signed in as ${userEmail} — view your active plan, license keys, and status.`
                  : 'Manage your active plan, license keys, and subscription orders.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadOrders()}
              disabled={loading}
              aria-label="Refresh orders"
              title="Refresh orders"
              className="rounded-lg border border-[#22222C] bg-[#0E0E14] p-1.5 text-[#A1A1AA] transition-colors hover:border-[#343444] hover:text-[#FAFAFA] cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-[#10B981]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close My Orders modal"
              className="rounded-lg border border-transparent p-1.5 text-[#A1A1AA] transition-colors hover:border-[#242429] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
          {loading && !summary ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#A1A1AA] gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-[#EF4444]" />
              <span>Loading your subscription details...</span>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-xs text-[#FCA5A5]"
            >
              {error}
            </div>
          ) : summary ? (
            <>
              {/* Current Subscription Highlight Card */}
              <div
                data-testid="my-orders-current-plan"
                className="rounded-2xl border border-[#242432] bg-gradient-to-br from-[#0F0B10] via-[#0B0B10] to-[#070E0B] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#A1A1AA]">
                      Current Subscription Plan
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="font-display text-xl font-bold text-[#FAFAFA]">
                        {summary.currentPlanLabel}
                      </span>
                      <span
                        data-testid="my-orders-status-badge"
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${primaryBadge.classes}`}
                      >
                        {summary.activeOrPendingStatus === 'active' ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        <span>{primaryBadge.label}</span>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="my-orders-upgrade-btn"
                    onClick={() => {
                      onClose();
                      onUpgradeClick();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#EF4444] px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.32)] transition-colors hover:bg-[#DC2626] cursor-pointer whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Upgrade / Renew Subscription</span>
                  </button>
                </div>

                {/* Active or Pending License Key Row */}
                <div className="rounded-xl border border-[#1E1E2B] bg-[#050507] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
                    <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider">
                      <KeyRound className="h-3.5 w-3.5 text-[#10B981]" />
                      <span>Active / Pending License Key</span>
                    </span>
                    {summary.remainingPrompts !== null ? (
                      <span className="font-mono font-semibold text-[#6EE7B7]">
                        {summary.remainingPrompts} / 2 Prompts Remaining
                      </span>
                    ) : (
                      <span className="font-mono text-[#D4D4D8]">
                        Expires: {formatDateTime(summary.expiresAt)}
                      </span>
                    )}
                  </div>

                  {summary.activeOrPendingKey ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#222230] bg-[#0B0B11] px-3 py-2">
                      <code
                        data-testid="my-orders-primary-key"
                        className="font-mono text-sm font-bold tracking-wider text-[#FAFAFA] truncate"
                      >
                        {summary.activeOrPendingKey}
                      </code>
                      <button
                        type="button"
                        data-testid="my-orders-copy-primary-key"
                        onClick={() => void handleCopy(summary.activeOrPendingKey!, 'primary')}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2A2A38] bg-[#14141F] px-2.5 py-1 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#10B981]/50 hover:bg-[#102019] cursor-pointer"
                      >
                        {copiedKeyId === 'primary' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#10B981]" />
                            <span className="text-[#10B981]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy Key</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-[#71717A]">
                      No license key issued yet. Claim your Free Trial Key or upgrade to Pro below.
                    </p>
                  )}
                </div>
              </div>

              {/* Order & License History List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#FAFAFA]">
                    Order &amp; License History ({summary.orders.length})
                  </h3>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    Synced Live
                  </span>
                </div>

                {summary.orders.length === 0 ? (
                  <div className="rounded-xl border border-[#1E1E28] bg-[#0B0B10] p-6 text-center text-xs text-[#71717A]">
                    You haven&apos;t activated any trial or Pro subscription orders yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {summary.orders.map((order) => {
                      const badge = getStatusBadge(order.status);
                      return (
                        <div
                          key={order.id}
                          data-testid={`my-order-item-${order.licenseKey || order.id}`}
                          className="rounded-xl border border-[#1E1E2A] bg-[#0B0B10] p-3.5 space-y-2.5 transition-colors hover:border-[#2C2C3C]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Sparkles
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  order.keyType === 'trial' ? 'text-[#10B981]' : 'text-[#EF4444]'
                                }`}
                              />
                              <span className="font-display text-sm font-semibold text-[#FAFAFA]">
                                {order.planLabel}
                              </span>
                              {order.amountUsd !== null && (
                                <span className="font-mono text-xs text-[#A1A1AA]">
                                  · ${order.amountUsd} {order.coin ? `(${order.coin.replace('_', ' ')})` : ''}
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${badge.classes}`}
                            >
                              {badge.label}
                            </span>
                          </div>

                          {order.licenseKey && (
                            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1C1C26] bg-[#050507] px-3 py-2">
                              <code className="font-mono text-xs font-semibold text-[#FAFAFA] truncate">
                                {order.licenseKey}
                              </code>
                              <button
                                type="button"
                                onClick={() => void handleCopy(order.licenseKey!, order.id)}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-[#262634] bg-[#14141E] px-2 py-1 text-[11px] font-medium text-[#D4D4D8] hover:text-[#FAFAFA] cursor-pointer"
                              >
                                {copiedKeyId === order.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-[#10B981]" />
                                    <span className="text-[#10B981]">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#71717A]">
                            <span>Ordered: {formatDateTime(order.createdAt)}</span>
                            <span>
                              {order.promptsLimit !== null
                                ? `${order.promptsRemaining ?? 0} / ${order.promptsLimit} prompts left`
                                : order.status === 'pending'
                                ? 'Validity starts upon Admin approval'
                                : `Expires: ${formatDateTime(order.expiresAt)}`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
