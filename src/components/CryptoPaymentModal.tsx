import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  getCoinConfig,
  getPlanLabel,
  sanitizeExternalUrl,
  SUPPORTED_COINS,
} from '../shared/cryptoHelpers';
import type {
  CoinCode,
  PaymentStatus,
  PlanId,
  PublicSettings,
  PublicTrackedOrder,
} from '../shared/types';
import { TptLogo } from './TptLogo';

const PAYMENT_WINDOW_SECONDS = 45 * 60; // 45 minutes
const LAST_ORDER_CODE_KEY = 'wormgpt_last_order_code_v1';

interface CryptoPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  reason?: 'trial_exhausted' | 'upgrade';
  deviceFingerprint: string;
  publicSettings: PublicSettings;
  onPaymentSubmitted: () => void;
  onLicenseActivated: (licenseKey: string) => void;
}

type ModalTab = 'pay' | 'track' | 'license';
type CheckoutStep = 1 | 2 | 3 | 4;

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatCoinLabel(coin: string): string {
  const found = SUPPORTED_COINS.find((n) => n.code === coin);
  return found ? found.name : coin;
}

function getStatusMeta(status: PaymentStatus): {
  label: string;
  description: string;
  textColor: string;
  borderColor: string;
  bgColor: string;
} {
  switch (status) {
    case 'verifying':
      return {
        label: 'Verifying On-Chain',
        description: 'Our team is checking your blockchain transaction and network confirmations.',
        textColor: 'text-[#38BDF8]',
        borderColor: 'border-[#38BDF8]/35',
        bgColor: 'bg-[#38BDF8]/10',
      };
    case 'approved':
      return {
        label: 'Approved — Pro Active',
        description: 'Payment confirmed. Your Pro subscription and personal license key are active.',
        textColor: 'text-[#10B981]',
        borderColor: 'border-[#10B981]/40',
        bgColor: 'bg-[#10B981]/10',
      };
    case 'completed':
      return {
        label: 'Completed — Pro Active',
        description: 'Order completed. Unlimited Pro access is unlocked with your license key below.',
        textColor: 'text-[#10B981]',
        borderColor: 'border-[#10B981]/40',
        bgColor: 'bg-[#10B981]/10',
      };
    case 'rejected':
      return {
        label: 'Rejected / Action Needed',
        description: 'This transaction could not be verified. Check the admin note or contact Telegram support.',
        textColor: 'text-[#EF4444]',
        borderColor: 'border-[#EF4444]/40',
        bgColor: 'bg-[#EF4444]/10',
      };
    default:
      return {
        label: 'Pending Verification',
        description: 'Order received. Waiting for admin verification of your submitted transaction hash.',
        textColor: 'text-[#F59E0B]',
        borderColor: 'border-[#F59E0B]/35',
        bgColor: 'bg-[#F59E0B]/10',
      };
  }
}

export const CryptoPaymentModal: React.FC<CryptoPaymentModalProps> = ({
  isOpen,
  onClose,
  reason = 'upgrade',
  deviceFingerprint,
  publicSettings,
  onPaymentSubmitted,
  onLicenseActivated,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('pay');
  const [step, setStep] = useState<CheckoutStep>(1);

  // Checkout state
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('monthly');
  const [selectedCoin, setSelectedCoin] = useState<CoinCode>('USDT_TRC20');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedAddr, setCopiedAddr] = useState(false);

  // 45-minute payment countdown timer (timestamp in ms when payment window expires)
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(PAYMENT_WINDOW_SECONDS);

  // Step 4 TxID state
  const [txId, setTxId] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Order Tracker state
  const [trackQuery, setTrackQuery] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<PublicTrackedOrder | null>(null);
  const [myOrders, setMyOrders] = useState<PublicTrackedOrder[]>([]);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [copiedOrderCode, setCopiedOrderCode] = useState(false);
  const [copiedTrackedKey, setCopiedTrackedKey] = useState(false);

  // License Key tab state
  const [licenseInput, setLicenseInput] = useState('');
  const [activatingLicense, setActivatingLicense] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseSuccess, setLicenseSuccess] = useState<string | null>(null);

  const brandName = publicSettings.brandName || 'WormGPT';
  const currentCoin = getCoinConfig(selectedCoin);
  const walletAddress = publicSettings.wallets[selectedCoin] || '';
  const selectedPrice =
    selectedPlan === 'lifetime' ? publicSettings.lifetimePrice : publicSettings.monthlyPrice;
  const selectedPlanLabel =
    selectedPlan === 'lifetime'
      ? publicSettings.lifetimePlanName || 'Lifetime Access'
      : publicSettings.monthlyPlanName || '1 Month Subscription';
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);

  const startFreshTimer = useCallback(() => {
    setExpiresAtMs(Date.now() + PAYMENT_WINDOW_SECONDS * 1000);
    setSecondsLeft(PAYMENT_WINDOW_SECONDS);
  }, []);

  // Tick 45-minute countdown whenever timer is active on Step 3 or Step 4
  useEffect(() => {
    if (!isOpen || !expiresAtMs) return;
    const updateRemaining = () => {
      const diff = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateRemaining();
    const interval = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, expiresAtMs]);

  // Generate QR code whenever Step 3 opens or selected wallet changes
  useEffect(() => {
    if (!isOpen || !walletAddress) return;
    let active = true;
    QRCode.toDataURL(walletAddress, {
      width: 220,
      margin: 2,
      color: {
        dark: '#09090B',
        light: '#FAFAFA',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, walletAddress]);

  const fetchMyOrders = useCallback(
    async (silent = false) => {
      if (!silent) setTrackLoading(true);
      try {
        const res = await fetch(
          `/api/payments/my?fp=${encodeURIComponent(deviceFingerprint || '')}`,
          {
            credentials: 'include',
            headers: deviceFingerprint ? { 'X-Device-Fingerprint': deviceFingerprint } : undefined,
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; orders?: PublicTrackedOrder[] };
        if (data.ok && Array.isArray(data.orders)) {
          setMyOrders(data.orders);
          setTrackedOrder((prev) => {
            if (!prev) {
              return data.orders![0] ?? null;
            }
            const refreshed = data.orders!.find((o) => o.id === prev.id || o.order_code === prev.order_code);
            return refreshed ?? prev;
          });
        }
      } catch {
        // Non-fatal
      } finally {
        if (!silent) setTrackLoading(false);
      }
    },
    [deviceFingerprint]
  );

  const fetchOrderByCode = useCallback(async (query: string, silent = false) => {
    const clean = query.trim();
    if (!clean) return;
    if (!silent) {
      setTrackLoading(true);
      setTrackError(null);
    }
    try {
      const res = await fetch(`/api/payments/track?q=${encodeURIComponent(clean)}`, {
        credentials: 'include',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: PublicTrackedOrder;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.order) {
        if (!silent) {
          setTrackError(data.message || 'Order not found.');
        }
        return;
      }
      setTrackedOrder(data.order);
      setTrackError(null);
    } catch {
      if (!silent) {
        setTrackError('Network error while checking order status.');
      }
    } finally {
      if (!silent) setTrackLoading(false);
    }
  }, []);

  // Load recent orders when modal opens, and poll live while on Track Order tab
  useEffect(() => {
    if (!isOpen) return;
    fetchMyOrders(true);
    try {
      const lastCode = localStorage.getItem(LAST_ORDER_CODE_KEY);
      if (lastCode && !trackQuery) {
        setTrackQuery(lastCode);
      }
    } catch {
      // ignore
    }
  }, [isOpen, fetchMyOrders]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'track') return;
    const poll = () => {
      fetchMyOrders(true);
      if (trackedOrder?.order_code) {
        fetchOrderByCode(trackedOrder.order_code, true);
      }
    };
    const timer = window.setInterval(poll, 8000);
    return () => window.clearInterval(timer);
  }, [isOpen, activeTab, trackedOrder?.order_code, fetchMyOrders, fetchOrderByCode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyText = async (text: string, onDone: () => void) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    onDone();
  };

  const handleCopyAddress = () => {
    copyText(walletAddress, () => {
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    });
  };

  const handleGoToStep3 = () => {
    setPaymentError(null);
    setCopiedAddr(false);
    startFreshTimer();
    setStep(3);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError(null);
    const trimmed = txId.trim();
    if (trimmed.length < 16) {
      setPaymentError('Please paste a valid blockchain transaction hash (at least 16 characters).');
      return;
    }
    setSubmittingPayment(true);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Fingerprint': deviceFingerprint,
        },
        body: JSON.stringify({
          plan: selectedPlan,
          coin: selectedCoin,
          txId: trimmed,
          deviceFingerprint,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: PublicTrackedOrder;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.order) {
        setPaymentError(data.message || 'Could not submit order. Please verify your TxID.');
        return;
      }
      setTxId('');
      setTrackedOrder(data.order);
      setTrackQuery(data.order.order_code);
      setMyOrders((prev) => [data.order!, ...prev.filter((o) => o.id !== data.order!.id)]);
      try {
        localStorage.setItem(LAST_ORDER_CODE_KEY, data.order.order_code);
      } catch {
        // ignore
      }
      setStep(1);
      setExpiresAtMs(null);
      setActiveTab('track');
      onPaymentSubmitted();
    } catch {
      setPaymentError('Network error while submitting order. Please try again.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleTrackSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchOrderByCode(trackQuery, false);
  };

  const handleActivateLicense = async (e?: React.FormEvent, overrideKey?: string) => {
    e?.preventDefault();
    setLicenseError(null);
    setLicenseSuccess(null);
    const trimmed = (overrideKey ?? licenseInput).trim();
    if (trimmed.length < 6) {
      setLicenseError('Enter a valid license key.');
      return;
    }
    setActivatingLicense(true);
    try {
      const res = await fetch('/api/license/activate', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Fingerprint': deviceFingerprint,
        },
        body: JSON.stringify({
          licenseKey: trimmed,
          deviceFingerprint,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        licenseKey?: string;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.licenseKey) {
        setLicenseError(data.message || 'License key could not be verified.');
        return;
      }
      setLicenseSuccess(`License ${data.licenseKey} activated. Pro access unlocked.`);
      onLicenseActivated(data.licenseKey);
    } catch {
      setLicenseError('Network error while validating license key.');
    } finally {
      setActivatingLicense(false);
    }
  };

  const timerProgressPct = Math.max(0, Math.min(100, (secondsLeft / PAYMENT_WINDOW_SECONDS) * 100));
  const timerExpired = secondsLeft <= 0;
  const timerUrgent = secondsLeft > 0 && secondsLeft <= 300;

  const STEP_LABELS: Array<{ num: CheckoutStep; label: string }> = [
    { num: 1, label: 'Plan' },
    { num: 2, label: 'Method' },
    { num: 3, label: 'Pay' },
    { num: 4, label: 'TxID' },
  ];

  const activeOrderStatusMeta = trackedOrder ? getStatusMeta(trackedOrder.status) : null;
  const activeOrderStage = trackedOrder
    ? trackedOrder.status === 'approved' || trackedOrder.status === 'completed'
      ? 3
      : trackedOrder.status === 'verifying'
      ? 2
      : trackedOrder.status === 'rejected'
      ? -1
      : 1
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-2.5 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crypto-modal-title"
    >
      <div className="relative flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#22222C] bg-[#0C0C11] text-[#FAFAFA] shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#1C1C24] px-4 py-3.5 sm:px-5">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <TptLogo
              size="md"
              brandName={brandName}
              logoUrl={publicSettings.logoUrl}
              showWordmark={false}
              className="mt-0.5 shrink-0"
            />
            <div className="min-w-0">
              <h2
                id="crypto-modal-title"
                className="font-display text-base sm:text-lg font-semibold text-[#FAFAFA] leading-snug"
              >
                {reason === 'trial_exhausted'
                  ? 'Free Trial Complete — Upgrade to Pro'
                  : `Upgrade to ${brandName} Pro`}
              </h2>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {activeTab === 'pay'
                  ? 'Complete crypto checkout in 4 quick steps or track an existing order.'
                  : activeTab === 'track'
                  ? 'Check real-time verification status and retrieve your issued license key.'
                  : 'Already have a Pro license key? Activate unlimited access instantly.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="rounded-lg border border-transparent p-1.5 text-[#A1A1AA] transition-colors hover:border-[#242429] hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 3-Tab Mode Switcher: Pay | Track Order | License Key */}
        <div className="border-b border-[#1C1C24] bg-[#08080C] px-4 py-2.5 sm:px-5">
          <div
            className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[#1E1E26] bg-[#050507] p-1"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              data-testid="tab-pay-crypto"
              aria-selected={activeTab === 'pay'}
              onClick={() => setActiveTab('pay')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 sm:py-1.5 text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'pay'
                  ? 'bg-[#16161F] text-[#FAFAFA] border border-[#2C2C38]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span>Pay Crypto</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="tab-track-order"
              aria-selected={activeTab === 'track'}
              onClick={() => {
                setActiveTab('track');
                fetchMyOrders(true);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 sm:py-1.5 text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'track'
                  ? 'bg-[#16161F] text-[#FAFAFA] border border-[#2C2C38]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              <PackageSearch className="h-3.5 w-3.5 shrink-0" />
              <span>
                Track Order{myOrders.length > 0 ? ` (${myOrders.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="tab-license-key"
              aria-selected={activeTab === 'license'}
              onClick={() => setActiveTab('license')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-2 sm:py-1.5 text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'license'
                  ? 'bg-[#16161F] text-[#FAFAFA] border border-[#2C2C38]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>License Key</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
          {activeTab === 'pay' && (
            <>
              {/* 4-Step Wizard Progress Header */}
              <div
                data-testid="checkout-stepper"
                className="grid grid-cols-4 gap-1.5 rounded-xl border border-[#1C1C24] bg-[#07070A] p-2"
              >
                {STEP_LABELS.map((item) => {
                  const isCurrent = step === item.num;
                  const isDone = step > item.num;
                  return (
                    <div
                      key={item.num}
                      className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        isCurrent
                          ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/40'
                          : isDone
                          ? 'bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/25'
                          : 'text-[#71717A] border border-transparent'
                      }`}
                    >
                      <span className="font-mono text-[10px] font-semibold">
                        {isDone ? '✓' : item.num}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* ============================================================= */}
              {/* STEP 1: CHOOSE SUBSCRIPTION PLAN                              */}
              {/* ============================================================= */}
              {step === 1 && (
                <section data-testid="checkout-step-1" className="space-y-4">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                      Step 1: Choose Your Subscription Plan
                    </h3>
                    <p className="mt-0.5 text-xs text-[#A1A1AA]">
                      Select the plan you want to unlock. Instant Pro activation once payment is verified.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {/* Monthly Plan */}
                    <button
                      type="button"
                      data-testid="plan-card-monthly"
                      onClick={() => setSelectedPlan('monthly')}
                      className={`w-full rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        selectedPlan === 'monthly'
                          ? 'border-[#EF4444] bg-[#EF4444]/10 shadow-[0_0_24px_rgba(239,68,68,0.12)]'
                          : 'border-[#22222C] bg-[#08080C] hover:border-[#3A3A48]'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-display text-base font-semibold text-[#FAFAFA]">
                          {publicSettings.monthlyPlanName || '1 Month Subscription'}
                        </span>
                        <span className="font-mono text-xl font-semibold text-[#FAFAFA] tabular-nums">
                          ${publicSettings.monthlyPrice}
                          <span className="text-xs font-normal text-[#A1A1AA]">/mo</span>
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                        Full 30-day unlimited prompts, fast response routing, and personal license key.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#D4D4D8]">
                        <span className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5 text-[#10B981]" /> Unlimited prompts
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5 text-[#10B981]" /> Cross-device license key
                        </span>
                      </div>
                    </button>

                    {/* Lifetime Plan */}
                    <button
                      type="button"
                      data-testid="plan-card-lifetime"
                      onClick={() => setSelectedPlan('lifetime')}
                      className={`w-full rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        selectedPlan === 'lifetime'
                          ? 'border-[#EF4444] bg-[#EF4444]/10 shadow-[0_0_24px_rgba(239,68,68,0.12)]'
                          : 'border-[#22222C] bg-[#08080C] hover:border-[#3A3A48]'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-display text-base font-semibold text-[#FAFAFA]">
                          {publicSettings.lifetimePlanName || 'Lifetime Access'}
                        </span>
                        <span className="font-mono text-xl font-semibold text-[#FAFAFA] tabular-nums">
                          ${publicSettings.lifetimePrice}
                          <span className="text-xs font-normal text-[#A1A1AA]"> once</span>
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                        One-time payment. Permanent unlimited prompts, priority engine throughput & dedicated support.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#D4D4D8]">
                        <span className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5 text-[#EF4444]" /> Zero renewals ever
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5 text-[#EF4444]" /> Priority verification
                        </span>
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="step1-next-btn"
                    onClick={() => setStep(2)}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-3 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] cursor-pointer"
                  >
                    <span>Continue to Payment Method</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </section>
              )}

              {/* ============================================================= */}
              {/* STEP 2: CHOOSE CRYPTOCURRENCY / PAYMENT METHOD                */}
              {/* ============================================================= */}
              {step === 2 && (
                <section data-testid="checkout-step-2" className="space-y-4">
                  {/* Selected Plan Summary Strip */}
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1E1E26] bg-[#07070A] px-3.5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[#A1A1AA]">Selected Plan: </span>
                      <span className="font-semibold text-[#FAFAFA]">{selectedPlanLabel}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono font-semibold text-[#10B981] tabular-nums">
                        ${selectedPrice} USD
                      </span>
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="text-[11px] font-medium text-[#EF4444] hover:underline cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                      Step 2: Choose How You Want to Pay
                    </h3>
                    <p className="mt-0.5 text-xs text-[#A1A1AA]">
                      Pick your preferred cryptocurrency and network. You will receive the live deposit address next.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {SUPPORTED_COINS.map((coin) => {
                      const active = selectedCoin === coin.code;
                      return (
                        <button
                          key={coin.code}
                          type="button"
                          data-testid={`coin-card-${coin.code}`}
                          onClick={() => setSelectedCoin(coin.code)}
                          className={`rounded-xl border px-3 py-3 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#EF4444] bg-[#EF4444]/10 text-[#FAFAFA]'
                              : 'border-[#22222C] bg-[#08080C] text-[#A1A1AA] hover:border-[#3A3A48] hover:text-[#FAFAFA]'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[#FAFAFA] whitespace-nowrap truncate">
                            {coin.name}
                          </div>
                          <div className="mt-1 text-[11px] text-[#A1A1AA] truncate">
                            {coin.network}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#22222C] bg-[#08080C] px-4 py-2.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#3A3A48] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      data-testid="step2-next-btn"
                      onClick={handleGoToStep3}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] cursor-pointer"
                    >
                      <span>Show Payment Address</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>
              )}

              {/* ============================================================= */}
              {/* STEP 3: DEPOSIT ADDRESS + QR + 45:00 LIVE COUNTDOWN TIMER     */}
              {/* ============================================================= */}
              {step === 3 && (
                <section data-testid="checkout-step-3" className="space-y-3.5">
                  {/* Live 45-Minute Countdown Banner */}
                  <div
                    data-testid="payment-countdown-box"
                    className={`rounded-xl border p-3.5 ${
                      timerExpired
                        ? 'border-[#EF4444]/50 bg-[#EF4444]/10'
                        : timerUrgent
                        ? 'border-[#F59E0B]/45 bg-[#F59E0B]/10'
                        : 'border-[#1E1E26] bg-[#07070A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Clock
                          className={`h-4 w-4 shrink-0 ${
                            timerExpired
                              ? 'text-[#EF4444]'
                              : timerUrgent
                              ? 'text-[#F59E0B]'
                              : 'text-[#10B981]'
                          }`}
                        />
                        <div>
                          <div className="text-xs font-semibold text-[#FAFAFA]">
                            {timerExpired ? 'Payment Window Expired' : 'Payment Countdown Timer'}
                          </div>
                          <div className="text-[11px] text-[#A1A1AA]">
                            {timerExpired
                              ? 'Restart the 45-minute window before sending funds.'
                              : 'Complete your crypto transfer before the timer runs out.'}
                          </div>
                        </div>
                      </div>
                      <div
                        data-testid="payment-countdown-timer"
                        className={`font-mono text-xl sm:text-2xl font-bold tabular-nums shrink-0 ${
                          timerExpired
                            ? 'text-[#EF4444]'
                            : timerUrgent
                            ? 'text-[#F59E0B]'
                            : 'text-[#10B981]'
                        }`}
                      >
                        {formatCountdown(secondsLeft)}
                      </div>
                    </div>

                    {/* Visual Progress Bar */}
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1A1A22]">
                      <div
                        className={`h-full transition-all duration-500 ${
                          timerExpired
                            ? 'bg-[#EF4444]'
                            : timerUrgent
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#10B981]'
                        }`}
                        style={{ width: `${timerProgressPct}%` }}
                      />
                    </div>

                    {timerExpired && (
                      <button
                        type="button"
                        onClick={startFreshTimer}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/40 bg-[#14141C] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#1E1E2A] cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restart 45:00 Timer</span>
                      </button>
                    )}
                  </div>

                  {/* Deposit Address & QR Card */}
                  <div className="rounded-xl border border-[#1E1E26] bg-[#07070A] p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A1A22] pb-3">
                      <div>
                        <div className="text-xs text-[#A1A1AA]">Amount to Send</div>
                        <div className="font-mono text-lg font-semibold text-[#10B981] tabular-nums">
                          ${selectedPrice} USD{' '}
                          <span className="text-xs font-normal text-[#D4D4D8]">
                            in {currentCoin.name}
                          </span>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#A1A1AA]">
                        {selectedPlanLabel}
                      </span>
                    </div>

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      <div className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-[#242429] bg-[#FAFAFA] p-2 self-center">
                        {qrDataUrl ? (
                          <img
                            src={qrDataUrl}
                            alt={`QR code for ${currentCoin.name} wallet address`}
                            width={124}
                            height={124}
                            className="h-[124px] w-[124px] block"
                          />
                        ) : (
                          <div className="flex h-[124px] w-[124px] items-center justify-center text-xs text-[#09090B]">
                            Generating QR...
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex items-start gap-2 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-2.5 py-2 text-xs text-[#FCA5A5]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                          <span>{currentCoin.warning}</span>
                        </div>

                        <div>
                          <div className="mb-1 text-[11px] font-medium text-[#A1A1AA]">
                            Official Deposit Address ({currentCoin.network})
                          </div>
                          <div className="flex flex-col gap-2">
                            <code
                              data-testid="crypto-wallet-address"
                              className="w-full overflow-x-auto rounded-lg border border-[#22222C] bg-[#0E0E14] px-3 py-2 font-mono text-xs text-[#FAFAFA] select-all"
                            >
                              {walletAddress || 'Wallet address not configured in Admin Settings.'}
                            </code>
                            <button
                              type="button"
                              onClick={handleCopyAddress}
                              disabled={!walletAddress}
                              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#262632] bg-[#16161F] px-3 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#1E1E2A] disabled:opacity-50 cursor-pointer"
                            >
                              {copiedAddr ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#10B981]" />
                                  <span className="text-[#10B981]">Address Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
                                  <span>Copy Deposit Address</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#22222C] bg-[#08080C] px-4 py-2.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#3A3A48] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      data-testid="step3-next-btn"
                      disabled={timerExpired}
                      onClick={() => {
                        setPaymentError(null);
                        setStep(4);
                      }}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer"
                    >
                      <span>I&apos;ve Paid — Enter TxID</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>
              )}

              {/* ============================================================= */}
              {/* STEP 4: ENTER TRANSACTION HASH (TxID) & SUBMIT ORDER          */}
              {/* ============================================================= */}
              {step === 4 && (
                <form
                  data-testid="checkout-step-4"
                  onSubmit={handleSubmitPayment}
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-[#1E1E26] bg-[#07070A] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#A1A1AA]">Order Summary</span>
                      <span className="font-mono text-[#10B981] tabular-nums">
                        Time left: {formatCountdown(secondsLeft)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 border-t border-[#1A1A22] pt-2.5 text-xs">
                      <div>
                        <div className="text-[11px] text-[#71717A]">Plan</div>
                        <div className="font-semibold text-[#FAFAFA]">{selectedPlanLabel}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#71717A]">Amount & Method</div>
                        <div className="font-mono font-semibold text-[#FAFAFA] tabular-nums">
                          ${selectedPrice} · {currentCoin.name}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                      Step 4: Enter Transaction Hash (TxID)
                    </h3>
                    <p className="mt-0.5 text-xs text-[#A1A1AA]">
                      Paste the blockchain transaction hash from your wallet or exchange after sending your transfer.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="txid-input" className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]">
                      Transaction Hash (TxID)
                    </label>
                    <input
                      id="txid-input"
                      data-testid="txid-input"
                      type="text"
                      value={txId}
                      onChange={(e) => setTxId(e.target.value)}
                      placeholder="Paste blockchain TxID / hash (e.g. 0x9f3b... or 64-char TRON hash)"
                      className="w-full rounded-xl border border-[#24242F] bg-[#060609] px-3.5 py-3 font-mono text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                    />
                  </div>

                  {paymentError && (
                    <p className="text-xs text-[#EF4444]" role="alert">
                      {paymentError}
                    </p>
                  )}

                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#22222C] bg-[#08080C] px-4 py-2.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#3A3A48] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="submit"
                      data-testid="submit-order-btn"
                      disabled={submittingPayment}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>{submittingPayment ? 'Submitting Order...' : 'Submit Order'}</span>
                    </button>
                  </div>
                </form>
              )}
            </>
          )}

          {/* ================================================================= */}
          {/* TRACK ORDER TAB (LIVE STATUS TIMELINE + ORDER SEARCH)             */}
          {/* ================================================================= */}
          {activeTab === 'track' && (
            <div data-testid="order-tracker-panel" className="space-y-4">
              {/* Search by Order ID or TxID */}
              <form onSubmit={handleTrackSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
                  <input
                    type="text"
                    data-testid="track-order-input"
                    value={trackQuery}
                    onChange={(e) => setTrackQuery(e.target.value)}
                    aria-label="Enter Order ID or Transaction Hash to track"
                    placeholder="Enter Order ID (ORD-...) or TxID"
                    className="w-full rounded-xl border border-[#22222C] bg-[#07070A] py-2.5 pl-9 pr-3 font-mono text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="track-order-submit"
                  disabled={trackLoading || trackQuery.trim().length < 3}
                  className="rounded-xl bg-[#EF4444] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {trackLoading ? 'Checking...' : 'Track'}
                </button>
              </form>

              {trackError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
                >
                  {trackError}
                </div>
              )}

              {/* Active Tracked Order Details */}
              {trackedOrder && activeOrderStatusMeta ? (
                <div
                  data-testid="tracked-order-card"
                  className="rounded-xl border border-[#22222C] bg-[#07070A] p-4 space-y-4"
                >
                  {/* Order ID + Live Status Header */}
                  <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[#1A1A22] pb-3.5">
                    <div>
                      <div className="text-[11px] text-[#71717A]">Order Tracking ID</div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span
                          data-testid="tracked-order-code"
                          className="font-mono text-base font-bold tracking-wide text-[#FAFAFA]"
                        >
                          {trackedOrder.order_code}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(trackedOrder.order_code, () => {
                              setCopiedOrderCode(true);
                              setTimeout(() => setCopiedOrderCode(false), 1600);
                            })
                          }
                          aria-label="Copy Order ID"
                          className="rounded-md border border-[#22222C] bg-[#12121A] p-1 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                        >
                          {copiedOrderCode ? (
                            <Check className="h-3.5 w-3.5 text-[#10B981]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        data-testid="tracked-order-status"
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${activeOrderStatusMeta.borderColor} ${activeOrderStatusMeta.bgColor} ${activeOrderStatusMeta.textColor}`}
                      >
                        {activeOrderStatusMeta.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => fetchOrderByCode(trackedOrder.order_code, false)}
                        aria-label="Refresh order status"
                        title="Refresh live status"
                        className="rounded-lg border border-[#22222C] bg-[#111118] p-1.5 text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${trackLoading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Visual 3-Step Status Progress */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { stepNum: 1, title: 'Submitted' },
                      { stepNum: 2, title: 'Verifying' },
                      {
                        stepNum: 3,
                        title: trackedOrder.status === 'rejected' ? 'Rejected' : 'Pro Active',
                      },
                    ].map((stage) => {
                      const rejectedEnd = trackedOrder.status === 'rejected' && stage.stepNum === 3;
                      const done =
                        !rejectedEnd &&
                        ((stage.stepNum === 1 && activeOrderStage >= 1) ||
                          (stage.stepNum === 2 && activeOrderStage >= 2) ||
                          (stage.stepNum === 3 && activeOrderStage >= 3) ||
                          (trackedOrder.status === 'rejected' && stage.stepNum === 1));
                      return (
                        <div
                          key={stage.stepNum}
                          className={`flex flex-col items-center rounded-lg border px-2 py-2 text-center ${
                            rejectedEnd
                              ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                              : done
                              ? 'border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]'
                              : 'border-[#1C1C24] bg-[#0B0B10] text-[#71717A]'
                          }`}
                        >
                          {rejectedEnd ? (
                            <XCircle className="h-4 w-4 text-[#EF4444]" />
                          ) : done ? (
                            <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
                          ) : (
                            <Clock className="h-4 w-4 text-[#52525B]" />
                          )}
                          <span className="mt-1 text-[11px] font-medium">{stage.title}</span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    {activeOrderStatusMeta.description}
                  </p>

                  {/* Admin Live Status Note */}
                  {trackedOrder.admin_note && (
                    <div
                      data-testid="tracked-order-admin-note"
                      className="rounded-lg border border-[#2C2C38] bg-[#12121A] px-3 py-2.5 text-xs"
                    >
                      <div className="font-semibold text-[#FAFAFA]">Admin Update Note</div>
                      <p className="mt-0.5 text-[#D4D4D8]">{trackedOrder.admin_note}</p>
                    </div>
                  )}

                  {/* Issued License Key once Approved / Completed */}
                  {trackedOrder.license_key && (
                    <div
                      data-testid="tracked-order-license"
                      className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#10B981]">
                          Your Pro License Key Is Ready
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(trackedOrder.license_key!, () => {
                              setCopiedTrackedKey(true);
                              setTimeout(() => setCopiedTrackedKey(false), 1800);
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#FAFAFA] hover:text-[#10B981] cursor-pointer"
                        >
                          {copiedTrackedKey ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#10B981]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Key</span>
                            </>
                          )}
                        </button>
                      </div>
                      <code className="block w-full overflow-x-auto rounded-lg border border-[#10B981]/30 bg-[#050507] px-3 py-2 font-mono text-xs text-[#FAFAFA]">
                        {trackedOrder.license_key}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleActivateLicense(undefined, trackedOrder.license_key!)}
                        disabled={activatingLicense}
                        className="w-full rounded-lg bg-[#10B981] px-3 py-2 text-xs font-semibold text-[#050507] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] cursor-pointer"
                      >
                        {activatingLicense ? 'Activating...' : 'Activate Pro on This Device'}
                      </button>
                    </div>
                  )}

                  {/* Metadata Summary */}
                  <div className="grid grid-cols-2 gap-2.5 border-t border-[#1A1A22] pt-3 text-xs">
                    <div>
                      <div className="text-[11px] text-[#71717A]">Plan</div>
                      <div className="font-medium text-[#FAFAFA]">
                        {getPlanLabel(trackedOrder.plan)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#71717A]">Amount & Coin</div>
                      <div className="font-mono text-[#FAFAFA] tabular-nums">
                        ${trackedOrder.amount_usd} · {formatCoinLabel(trackedOrder.coin)}
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[11px] text-[#71717A]">Submitted TxID</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[#D4D4D8]">
                        {trackedOrder.tx_id}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#71717A]">Submitted</div>
                      <div className="font-mono text-[11px] text-[#A1A1AA]">
                        {trackedOrder.created_at}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#71717A]">Last Updated</div>
                      <div className="font-mono text-[11px] text-[#A1A1AA]">
                        {trackedOrder.updated_at}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[#1E1E26] bg-[#07070A] px-4 py-8 text-center">
                  <PackageSearch className="mx-auto h-7 w-7 text-[#52525B]" />
                  <p className="mt-2.5 text-sm font-medium text-[#FAFAFA]">
                    No orders tracked yet
                  </p>
                  <p className="mt-1 text-xs text-[#A1A1AA]">
                    Submit a crypto payment or enter your Order ID (`ORD-...`) above to check live status.
                  </p>
                </div>
              )}

              {/* Recent Orders on This Device / Account */}
              {myOrders.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#A1A1AA]">Your Recent Orders</div>
                  <div className="divide-y divide-[#1A1A22] overflow-hidden rounded-xl border border-[#1E1E26] bg-[#07070A]">
                    {myOrders.map((ord) => {
                      const meta = getStatusMeta(ord.status);
                      const isSelected = trackedOrder?.order_code === ord.order_code;
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => {
                            setTrackedOrder(ord);
                            setTrackQuery(ord.order_code);
                            setTrackError(null);
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#14141D]' : 'hover:bg-[#101017]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-mono text-xs text-[#FAFAFA]">
                              <span className="font-semibold">{ord.order_code}</span>
                              <span className="text-[#52525B]">·</span>
                              <span className="tabular-nums">${ord.amount_usd}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#71717A] truncate">
                              {getPlanLabel(ord.plan)} · {formatCoinLabel(ord.coin)}
                            </div>
                          </div>
                          <span className={`text-[11px] font-semibold whitespace-nowrap ${meta.textColor}`}>
                            {meta.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================= */}
          {/* LICENSE KEY TAB                                                   */}
          {/* ================================================================= */}
          {activeTab === 'license' && (
            <form onSubmit={handleActivateLicense} className="space-y-4 py-1">
              <div className="rounded-xl border border-[#1E1E26] bg-[#07070A] p-4">
                <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                  Instant Pro Unlock
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-[#A1A1AA]">
                  Enter your assigned {brandName} license key below to unlock unlimited prompts immediately on this browser and account.
                </p>
              </div>

              <div>
                <label
                  htmlFor="license-key-input"
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                >
                  License Key
                </label>
                <input
                  id="license-key-input"
                  type="text"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  placeholder="WORM-XXXX-XXXX-XXXX-XXXX"
                  className="w-full rounded-xl border border-[#22222C] bg-[#07070A] px-3.5 py-3 font-mono text-sm uppercase tracking-wider text-[#FAFAFA] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
                />
              </div>

              {licenseError && (
                <p className="text-xs text-[#EF4444]" role="alert">
                  {licenseError}
                </p>
              )}
              {licenseSuccess && (
                <div className="flex items-center gap-2 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 px-3.5 py-2.5 text-xs text-[#10B981]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{licenseSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={activatingLicense}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#050507] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" />
                <span>{activatingLicense ? 'Activating...' : 'Activate License Key'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Footer with Dynamic Telegram Support Link */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#1C1C24] bg-[#08080C] px-4 py-3 sm:px-5">
          <span className="text-[11px] sm:text-xs text-[#A1A1AA]">
            Need help with a transfer or fast approval?
          </span>
          <a
            href={safeTelegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#22222C] bg-[#12121A] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#1A1A26] whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5 text-[#EF4444]" />
            <span>Support on Telegram</span>
          </a>
        </div>
      </div>
    </div>
  );
};
