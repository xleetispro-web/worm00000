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
  Hourglass,
  KeyRound,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  getCoinConfig,
  sanitizeExternalUrl,
  SUPPORTED_COINS,
} from '../shared/cryptoHelpers';
import type {
  CoinCode,
  PaymentWatchStatus,
  PlanId,
  PublicSettings,
} from '../shared/types';
import { TptLogo } from './TptLogo';

const PAYMENT_WINDOW_SECONDS = 45 * 60; // 45 minutes

interface CryptoPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  reason?: 'trial_exhausted' | 'upgrade';
  deviceFingerprint: string;
  publicSettings: PublicSettings;
  onPaymentSubmitted: () => void;
  onLicenseActivated: (licenseKey: string) => void;
}

type ModalTab = 'pay' | 'license';
type CheckoutStep = 1 | 2 | 3;

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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
  const [copiedAutoKey, setCopiedAutoKey] = useState(false);

  // 45-minute payment countdown timer
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(PAYMENT_WINDOW_SECONDS);

  // Live auto-confirmation watch state
  const [watchData, setWatchData] = useState<PaymentWatchStatus | null>(null);
  const [watchStarting, setWatchStarting] = useState(false);
  const [watchPolling, setWatchPolling] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  // License Key tab state
  const [licenseInput, setLicenseInput] = useState('');
  const [activatingLicense, setActivatingLicense] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseSuccess, setLicenseSuccess] = useState<string | null>(null);

  const brandName = publicSettings.brandName || 'WormGPT';
  const currentCoin = getCoinConfig(selectedCoin);
  const walletAddress = watchData?.walletAddress || publicSettings.wallets[selectedCoin] || '';
  const selectedPrice =
    selectedPlan === 'lifetime' ? publicSettings.lifetimePrice : publicSettings.monthlyPrice;
  const selectedPlanLabel =
    selectedPlan === 'lifetime'
      ? publicSettings.lifetimePlanName || 'Lifetime Access'
      : publicSettings.monthlyPlanName || '1 Month Subscription';
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);

  const startWatchSession = useCallback(
    async (plan: PlanId, coin: CoinCode) => {
      setWatchStarting(true);
      setWatchError(null);
      setWatchData(null);
      setLicenseError(null);
      setExpiresAtMs(Date.now() + PAYMENT_WINDOW_SECONDS * 1000);
      setSecondsLeft(PAYMENT_WINDOW_SECONDS);

      try {
        const res = await fetch('/api/payments/watch', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Fingerprint': deviceFingerprint,
          },
          body: JSON.stringify({
            plan,
            coin,
            deviceFingerprint,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          watch?: PaymentWatchStatus;
          message?: string;
        };
        if (!res.ok || !data.ok || !data.watch) {
          setWatchError(
            data.message || 'Live payment monitor initialized with fallback timer.'
          );
          return;
        }
        setWatchData(data.watch);
        const parsedExp = Date.parse(data.watch.expiresAt);
        if (!Number.isNaN(parsedExp)) {
          setExpiresAtMs(parsedExp);
        }
      } catch {
        setWatchError('Unable to initialize live blockchain watcher. Retrying automatically.');
      } finally {
        setWatchStarting(false);
      }
    },
    [deviceFingerprint]
  );

  const pollWatchStatus = useCallback(
    async (watchId: string, silent = true) => {
      if (!silent) setWatchPolling(true);
      try {
        const res = await fetch(`/api/payments/watch/${encodeURIComponent(watchId)}`, {
          credentials: 'include',
          headers: deviceFingerprint ? { 'X-Device-Fingerprint': deviceFingerprint } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          watch?: PaymentWatchStatus;
        };
        if (data.ok && data.watch) {
          setWatchData(data.watch);
          setWatchError(null);
          if (data.watch.status === 'confirmed' && data.watch.licenseKey) {
            onPaymentSubmitted();
          }
        }
      } catch {
        // Non-fatal polling retry
      } finally {
        if (!silent) setWatchPolling(false);
      }
    },
    [deviceFingerprint, onPaymentSubmitted]
  );

  // Tick 45-minute countdown whenever timer is active on Step 3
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

  // Poll blockchain confirmation automatically every 8 seconds on Step 3
  useEffect(() => {
    if (!isOpen || activeTab !== 'pay' || step !== 3 || !watchData?.watchId) return;
    if (watchData.status === 'confirmed' || watchData.status === 'expired') return;

    const timer = window.setInterval(() => {
      pollWatchStatus(watchData.watchId, true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [isOpen, activeTab, step, watchData?.watchId, watchData?.status, pollWatchStatus]);

  // Generate QR code whenever Step 3 opens or selected wallet changes
  useEffect(() => {
    if (!isOpen || !walletAddress) return;
    let active = true;
    QRCode.toDataURL(walletAddress, {
      width: 220,
      margin: 2,
      color: {
        dark: '#050505',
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
    setCopiedAddr(false);
    setStep(3);
    void startWatchSession(selectedPlan, selectedCoin);
  };

  const handleActivateLicense = async (e?: React.FormEvent, overrideKey?: string) => {
    e?.preventDefault();
    setLicenseError(null);
    setLicenseSuccess(null);
    const trimmed = (overrideKey ?? licenseInput).trim().toUpperCase();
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
      setLicenseSuccess(`License ${data.licenseKey} activated. Engine unlocked.`);
      onLicenseActivated(data.licenseKey);
    } catch {
      setLicenseError('Network error while validating license key.');
    } finally {
      setActivatingLicense(false);
    }
  };

  const timerProgressPct = Math.max(0, Math.min(100, (secondsLeft / PAYMENT_WINDOW_SECONDS) * 100));
  const timerExpired = secondsLeft <= 0 || watchData?.status === 'expired';
  const timerUrgent = !timerExpired && secondsLeft > 0 && secondsLeft <= 300;
  const isConfirmed = watchData?.status === 'confirmed' && Boolean(watchData.licenseKey);
  const issuedKey = isConfirmed && watchData?.licenseKey ? watchData.licenseKey : null;
  const issuedKeyStatus =
    isConfirmed && watchData?.licenseKey ? watchData.licenseStatus ?? 'active' : null;
  const isIssuedKeyActive = Boolean(issuedKey && issuedKeyStatus === 'active');
  const isIssuedKeyPending = Boolean(issuedKey && issuedKeyStatus !== 'active');

  const STEP_LABELS: Array<{ num: CheckoutStep; label: string }> = [
    { num: 1, label: 'Plan' },
    { num: 2, label: 'Method' },
    { num: 3, label: 'Deposit & Auto-Verify' },
  ];

  return (
    <div
      data-testid="crypto-payment-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050505]/90 p-2.5 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crypto-modal-title"
    >
      <div className="relative flex max-h-[94dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#EF4444]/40 bg-[#08080B]/98 text-[#FAFAFA] shadow-[0_28px_90px_rgba(0,0,0,0.94),0_0_65px_rgba(239,68,68,0.16)] backdrop-blur-2xl">
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#EF4444] to-[#10B981]/75 shrink-0"
        />

        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#1A1A24] px-4 py-3.5 sm:px-5">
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
                  ? 'Unlock Full WormGPT Pro Access'
                  : `Upgrade to ${brandName} Pro`}
              </h2>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {activeTab === 'pay'
                  ? 'Pay with crypto — automatic on-chain verification issues your license key instantly.'
                  : 'Already have a Pro license key? Activate your engine access immediately.'}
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

        {/* 2-Tab Mode Switcher ONLY: Pay Crypto | License Key */}
        <div className="border-b border-[#1A1A24] bg-[#060609] px-4 py-2.5 sm:px-5">
          <div
            className="grid w-full grid-cols-2 gap-1.5 rounded-lg border border-[#1E1E28] bg-[#050505] p-1"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              data-testid="tab-pay-crypto"
              aria-selected={activeTab === 'pay'}
              onClick={() => setActiveTab('pay')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 sm:py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'pay'
                  ? 'bg-[#161217] text-[#FAFAFA] border border-[#EF4444]/40 shadow-[0_0_16px_rgba(239,68,68,0.12)]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
              <span>Pay Crypto</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="tab-license-key"
              aria-selected={activeTab === 'license'}
              onClick={() => setActiveTab('license')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 sm:py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'license'
                  ? 'bg-[#0F1915] text-[#FAFAFA] border border-[#10B981]/40 shadow-[0_0_16px_rgba(16,185,129,0.12)]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
              <span>License Key</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
          {activeTab === 'pay' && (
            <>
              {/* 3-Step Wizard Progress Header */}
              <div
                data-testid="checkout-stepper"
                className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#1A1A24] bg-[#050507] p-2"
              >
                {STEP_LABELS.map((item) => {
                  const isCurrent = step === item.num;
                  const isDone = step > item.num || (item.num === 3 && isConfirmed);
                  return (
                    <div
                      key={item.num}
                      className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        isDone
                          ? 'bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/30'
                          : isCurrent
                          ? 'bg-[#EF4444]/15 text-[#FAFAFA] border border-[#EF4444]/45'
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

              {/* STEP 1: CHOOSE SUBSCRIPTION PLAN */}
              {step === 1 && (
                <section data-testid="checkout-step-1" className="space-y-4">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                      Step 1: Choose Your License Plan
                    </h3>
                    <p className="mt-0.5 text-xs text-[#A1A1AA]">
                      Your unique WORM-PRO license key is generated in Pending Approval status and unlocks the full engine once approved by Admin.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {/* Monthly Plan */}
                    <button
                      type="button"
                      data-testid="plan-card-monthly"
                      onClick={() => setSelectedPlan('monthly')}
                      className={`group relative w-full overflow-hidden rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                        selectedPlan === 'monthly'
                          ? 'border-[#10B981]/80 bg-gradient-to-br from-[#0A1914] via-[#0A0C0F] to-[#060608] shadow-[0_0_28px_rgba(16,185,129,0.16)]'
                          : 'border-[#20202C] bg-[#07070A] hover:border-[#343446] hover:bg-[#0D0D14]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              selectedPlan === 'monthly'
                                ? 'border-[#10B981] bg-[#10B981]/20'
                                : 'border-[#3F3F4C] bg-transparent'
                            }`}
                          >
                            {selectedPlan === 'monthly' && (
                              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                            )}
                          </span>
                          <span className="font-display text-base font-semibold text-[#FAFAFA]">
                            {publicSettings.monthlyPlanName || '1 Month Subscription'}
                          </span>
                          <span className="rounded-md border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#6EE7B7]">
                            30 Days
                          </span>
                        </div>
                        <span className="font-mono text-xl font-bold text-[#FAFAFA] tabular-nums">
                          ${publicSettings.monthlyPrice}
                          <span className="text-xs font-normal text-[#A1A1AA]">/mo</span>
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                        Full 30-day unlocked engine access, fast routing, and instant auto-issued WORM-PRO license key.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-[#1A1A24] pt-2.5 text-[11px] text-[#D4D4D8]">
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-[#10B981]" /> Full Engine Unlock
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-[#10B981]" /> Auto-issued License Key
                        </span>
                      </div>
                    </button>

                    {/* Lifetime Plan */}
                    <button
                      type="button"
                      data-testid="plan-card-lifetime"
                      onClick={() => setSelectedPlan('lifetime')}
                      className={`group relative w-full overflow-hidden rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                        selectedPlan === 'lifetime'
                          ? 'border-[#EF4444]/85 bg-gradient-to-br from-[#1B0A0E] via-[#0E0A0E] to-[#060608] shadow-[0_0_32px_rgba(239,68,68,0.22)]'
                          : 'border-[#251A1E] bg-[#08070B] hover:border-[#EF4444]/45 hover:bg-[#100B0F]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              selectedPlan === 'lifetime'
                                ? 'border-[#EF4444] bg-[#EF4444]/20'
                                : 'border-[#3F3F4C] bg-transparent'
                            }`}
                          >
                            {selectedPlan === 'lifetime' && (
                              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                            )}
                          </span>
                          <span className="font-display text-base font-semibold text-[#FAFAFA]">
                            {publicSettings.lifetimePlanName || 'Lifetime Access'}
                          </span>
                          <span className="rounded-md border border-[#EF4444]/40 bg-[#EF4444]/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#FCA5A5]">
                            Best Value
                          </span>
                        </div>
                        <span className="font-mono text-xl font-bold text-[#FAFAFA] tabular-nums">
                          ${publicSettings.lifetimePrice}
                          <span className="text-xs font-normal text-[#A1A1AA]"> once</span>
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                        One-time crypto payment. Permanent lifetime license key with zero renewals ever.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-[#26181D] pt-2.5 text-[11px] text-[#D4D4D8]">
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-[#EF4444]" /> Zero renewals ever
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-[#EF4444]" /> Instant 1-confirmation unlock
                        </span>
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="step1-next-btn"
                    onClick={() => setStep(2)}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-3 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_26px_rgba(239,68,68,0.36)] transition-all hover:bg-[#DC2626] cursor-pointer"
                  >
                    <span>Continue to Payment Method</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </section>
              )}

              {/* STEP 2: CHOOSE CRYPTOCURRENCY */}
              {step === 2 && (
                <section data-testid="checkout-step-2" className="space-y-4">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1E1E26] bg-[#060609] px-3.5 py-2.5 text-xs">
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
                      Step 2: Choose Cryptocurrency
                    </h3>
                    <p className="mt-0.5 text-xs text-[#A1A1AA]">
                      USDT (TRC-20) features live automatic 1-confirmation blockchain detection.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {SUPPORTED_COINS.map((coin) => {
                      const active = selectedCoin === coin.code;
                      const isAutoTrc20 = coin.code === 'USDT_TRC20';
                      return (
                        <button
                          key={coin.code}
                          type="button"
                          data-testid={`coin-card-${coin.code}`}
                          onClick={() => setSelectedCoin(coin.code)}
                          className={`rounded-xl border px-3 py-3 text-left transition-all cursor-pointer ${
                            active
                              ? 'border-[#EF4444] bg-[#EF4444]/12 text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.16)]'
                              : 'border-[#20202C] bg-[#07070A] text-[#A1A1AA] hover:border-[#3A3A48] hover:text-[#FAFAFA]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold text-[#FAFAFA] whitespace-nowrap truncate">
                              {coin.name}
                            </span>
                            {isAutoTrc20 && (
                              <span className="font-mono text-[9px] font-semibold uppercase text-[#10B981]">
                                AUTO
                              </span>
                            )}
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
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#22222C] bg-[#07070A] px-4 py-2.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#3A3A48] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      data-testid="step2-next-btn"
                      onClick={handleGoToStep3}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.34)] transition-colors hover:bg-[#DC2626] cursor-pointer"
                    >
                      <span>Show Deposit Address</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </section>
              )}

              {/* STEP 3: DEPOSIT ADDRESS + QR + AUTOMATIC 1-CONFIRMATION VERIFICATION */}
              {step === 3 && (
                <section data-testid="checkout-step-3" className="space-y-3.5">
                  {isIssuedKeyActive && issuedKey ? (
                    <div
                      data-testid="auto-confirmed-license-card"
                      className="rounded-2xl border border-[#10B981]/60 bg-gradient-to-b from-[#0A1E16] to-[#060B09] p-5 space-y-4 shadow-[0_0_45px_rgba(16,185,129,0.22)]"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]">
                          <CheckCircle2 className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#10B981]">
                            ADMIN APPROVED · ACTIVE LICENSE
                          </div>
                          <h3 className="font-display mt-0.5 text-lg font-bold text-[#FAFAFA]">
                            Premium License Key Activated
                          </h3>
                          <p className="mt-1 text-xs text-[#A7F3D0]">
                            Your unique license key has been approved and saved to your account. Copy it or unlock the engine immediately below.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-[#10B981]/40 bg-[#050507] px-3.5 py-3">
                        <code
                          data-testid="auto-issued-license-key"
                          className="font-mono text-base font-bold tracking-wider text-[#FAFAFA]"
                        >
                          {issuedKey}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(issuedKey, () => {
                              setCopiedAutoKey(true);
                              setTimeout(() => setCopiedAutoKey(false), 1800);
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#10B981]/35 bg-[#0D1E17] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#132C22] cursor-pointer whitespace-nowrap"
                        >
                          {copiedAutoKey ? (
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

                      <button
                        type="button"
                        data-testid="unlock-after-confirm-btn"
                        onClick={() => onLicenseActivated(issuedKey)}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-3 text-sm font-semibold text-[#050505] shadow-[0_0_26px_rgba(16,185,129,0.35)] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] cursor-pointer"
                      >
                        <Unlock className="h-4 w-4" />
                        <span>Activate &amp; Unlock WormGPT Engine</span>
                      </button>
                    </div>
                  ) : isIssuedKeyPending && issuedKey ? (
                    <div
                      data-testid="pending-approval-license-card"
                      className="rounded-2xl border border-[#F59E0B]/55 bg-gradient-to-b from-[#1A1307] via-[#0D0A06] to-[#060608] p-5 space-y-4 shadow-[0_0_45px_rgba(245,158,11,0.16)]"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FBBF24]">
                          <Hourglass className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FBBF24]">
                            PENDING ADMIN APPROVAL · INACTIVE
                          </div>
                          <h3 className="font-display mt-0.5 text-lg font-bold text-[#FAFAFA]">
                            Premium License Key Generated
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#FDE68A]/90">
                            Your Premium key has been created in <strong className="text-[#FAFAFA]">Pending Approval</strong> status. Complete your transfer if you haven&apos;t already — the engine will unlock immediately once an Admin activates your key.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-[#F59E0B]/40 bg-[#050507] px-3.5 py-3">
                        <code
                          data-testid="pending-issued-license-key"
                          className="font-mono text-base font-bold tracking-wider text-[#FAFAFA]"
                        >
                          {issuedKey}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(issuedKey, () => {
                              setCopiedAutoKey(true);
                              setTimeout(() => setCopiedAutoKey(false), 1800);
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#1B1408] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#271C0B] cursor-pointer whitespace-nowrap"
                        >
                          {copiedAutoKey ? (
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

                      {licenseError && (
                        <p
                          role="alert"
                          className="rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-3 py-2 text-xs text-[#FDE68A]"
                        >
                          {licenseError}
                        </p>
                      )}

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          data-testid="check-pending-activation-btn"
                          disabled={activatingLicense}
                          onClick={() => void handleActivateLicense(undefined, issuedKey)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#FDE68A] transition-colors hover:bg-[#F59E0B]/25 hover:text-[#FAFAFA] disabled:opacity-60 cursor-pointer"
                        >
                          <RefreshCw className={`h-4 w-4 ${activatingLicense ? 'animate-spin' : ''}`} />
                          <span>
                            {activatingLicense ? 'Checking Status...' : 'Check Activation & Unlock'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Live 45-Minute Countdown Banner */}
                      <div
                        data-testid="payment-countdown-box"
                        className={`rounded-xl border p-3.5 ${
                          timerExpired
                            ? 'border-[#EF4444]/50 bg-[#EF4444]/10'
                            : timerUrgent
                            ? 'border-[#F59E0B]/45 bg-[#F59E0B]/10'
                            : 'border-[#1E1E26] bg-[#060609]'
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
                                {timerExpired ? 'Payment Window Expired' : 'Live Deposit Window'}
                              </div>
                              <div className="text-[11px] text-[#A1A1AA]">
                                {timerExpired
                                  ? 'Restart the 45-minute window before sending funds.'
                                  : 'Send the exact amount below before the countdown expires.'}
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
                            onClick={() => void startWatchSession(selectedPlan, selectedCoin)}
                            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/40 bg-[#14141C] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#1E1E2A] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Restart 45:00 Window</span>
                          </button>
                        )}
                      </div>

                      {/* Deposit Address & QR Card */}
                      <div className="rounded-xl border border-[#1E1E26] bg-[#060609] p-4 space-y-3.5">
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
                              <div className="flex h-[124px] w-[124px] items-center justify-center text-xs text-[#050505]">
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
                                  className="w-full overflow-x-auto rounded-lg border border-[#22222C] bg-[#0B0B11] px-3 py-2 font-mono text-xs text-[#FAFAFA] select-all"
                                >
                                  {walletAddress || 'Wallet address not configured in Admin Settings.'}
                                </code>
                                <button
                                  type="button"
                                  onClick={handleCopyAddress}
                                  disabled={!walletAddress}
                                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#262632] bg-[#14141D] px-3 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#1E1E2A] disabled:opacity-50 cursor-pointer"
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

                      {/* Highlighted Live Auto-Confirmation Status Box (Replaces "I've Paid — Enter TxID") */}
                      <div
                        data-testid="auto-confirm-notice"
                        className="rounded-xl border border-[#10B981]/45 bg-gradient-to-r from-[#081A13] via-[#091411] to-[#0B0D10] p-4 shadow-[0_0_28px_rgba(16,185,129,0.12)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]">
                              <Radio className="h-3.5 w-3.5 animate-pulse" />
                            </span>
                            <div className="space-y-1">
                              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#10B981]">
                                {watchStarting
                                  ? 'Connecting Blockchain Monitor...'
                                  : 'Live Auto-Verification Active'}
                              </div>
                              <p className="text-xs sm:text-[13px] font-medium leading-relaxed text-[#FAFAFA]">
                                Payment will be confirmed automatically after 1 blockchain confirmation. Your license key will appear right here once verified.
                              </p>
                              <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px] text-[#6EE7B7]">
                                <span>
                                  Network: {currentCoin.network}
                                </span>
                                <span className="text-[#3F3F46]">·</span>
                                <span>
                                  Confirmations: {watchData?.confirmations ?? 0} / 1
                                </span>
                              </div>
                            </div>
                          </div>

                          {watchData?.watchId && (
                            <button
                              type="button"
                              onClick={() => void pollWatchStatus(watchData.watchId, false)}
                              disabled={watchPolling}
                              aria-label="Check blockchain confirmation now"
                              title="Check blockchain confirmation now"
                              className="rounded-lg border border-[#10B981]/35 bg-[#0D1E17] p-2 text-[#6EE7B7] transition-colors hover:bg-[#132B21] hover:text-[#FAFAFA] cursor-pointer shrink-0"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${watchPolling ? 'animate-spin' : ''}`}
                              />
                            </button>
                          )}
                        </div>

                        {watchError && (
                          <p className="mt-2 font-mono text-[11px] text-[#FCA5A5]">{watchError}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-0.5">
                        <button
                          type="button"
                          onClick={() => setStep(2)}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#22222C] bg-[#07070A] px-4 py-2 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#3A3A48] hover:text-[#FAFAFA] cursor-pointer"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>Change Method</span>
                        </button>
                        <span className="font-mono text-[11px] text-[#71717A]">
                          Checking on-chain every 8s
                        </span>
                      </div>
                    </>
                  )}
                </section>
              )}
            </>
          )}

          {/* LICENSE KEY TAB */}
          {activeTab === 'license' && (
            <form onSubmit={handleActivateLicense} className="space-y-4 py-1">
              <div className="rounded-xl border border-[#1E1E26] bg-[#060609] p-4">
                <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                  Activate Your License Key
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-[#A1A1AA]">
                  Enter your issued {brandName} license key below to immediately unlock the full AI engine on your account.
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
                  data-testid="modal-license-key-input"
                  type="text"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  placeholder="WORM-PRO-XXXXXX"
                  className="w-full rounded-xl border border-[#22222C] bg-[#050507] px-3.5 py-3 font-mono text-sm uppercase tracking-wider text-[#FAFAFA] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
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
                data-testid="modal-activate-license-btn"
                disabled={activatingLicense}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#050505] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" />
                <span>{activatingLicense ? 'Verifying Key...' : 'Activate License Key'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Footer with Dynamic Telegram Support Link */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#1A1A24] bg-[#060609] px-4 py-3 sm:px-5">
          <span className="text-[11px] sm:text-xs text-[#A1A1AA]">
            Need help with a crypto transfer?
          </span>
          <a
            href={safeTelegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#22222C] bg-[#12121A] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#EF4444]/50 hover:bg-[#1A1A26] whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5 text-[#EF4444]" />
            <span>Support on Telegram</span>
          </a>
        </div>
      </div>
    </div>
  );
};
