import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Send,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { normalizeTelegramUsername, validateEmail, validateTelegramUsername } from '../shared/cryptoHelpers';
import type { AuthUser } from '../shared/types';
import { TptLogo } from './TptLogo';

export interface AuthSuccessMeta {
  isNewSignup: boolean;
  trialAbuseBlocked: boolean;
}

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'signup';
  reason?: 'default' | 'trial_exhausted' | 'signup_required';
  requiredGate?: boolean;
  onBackHome?: () => void;
  brandName?: string;
  logoUrl?: string;
  deviceFingerprint: string;
  onClose: () => void;
  onAuthenticated: (account: AuthUser, meta?: AuthSuccessMeta) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'signup',
  reason = 'default',
  requiredGate = false,
  onBackHome,
  brandName = 'WormGPT',
  logoUrl = '',
  deviceFingerprint,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [telegram, setTelegram] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
      setShowPassword(false);
    }
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (lockoutSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSecondsLeft]);

  useEffect(() => {
    if (!isOpen || requiredGate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, requiredGate, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup' && name.trim().length < 2) {
      setError('Username is required (at least 2 characters).');
      return;
    }
    if (!validateEmail(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'signup' && !validateTelegramUsername(telegram)) {
      setError('Telegram username is required (e.g. @yourhandle, 3–32 letters/numbers/underscores).');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const normalizedTg = mode === 'signup' ? normalizeTelegramUsername(telegram) : undefined;
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(deviceFingerprint ? { 'X-Device-Fingerprint': deviceFingerprint } : {}),
        },
        body: JSON.stringify({
          name: mode === 'signup' ? name.trim() : undefined,
          email: email.trim(),
          telegram: normalizedTg,
          password,
          deviceFingerprint,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: AuthUser;
        trialKey?: string | null;
        trialPromptsRemaining?: number;
        trialAbuseBlocked?: boolean;
        retryAfterSeconds?: number;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (
          res.status === 429 &&
          typeof data.retryAfterSeconds === 'number' &&
          data.retryAfterSeconds > 0
        ) {
          setLockoutSecondsLeft(Math.ceil(data.retryAfterSeconds));
        }
        setError(data.message || 'Authentication failed.');
        return;
      }
      setLockoutSecondsLeft(0);
      setPassword('');
      onAuthenticated(data.account, {
        isNewSignup: mode === 'signup',
        trialAbuseBlocked: Boolean(data.trialAbuseBlocked),
      });
      if (!requiredGate) {
        onClose();
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="auth-modal"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#060608]/88 p-3 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative my-auto flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#EF4444]/35 bg-[#0B0B10]/96 text-[#FAFAFA] shadow-[0_0_70px_rgba(239,68,68,0.18)] backdrop-blur-xl">
        {/* Top Glow Hairline */}
        <div
          aria-hidden="true"
          className="h-px w-full shrink-0 bg-gradient-to-r from-transparent via-[#EF4444]/70 to-[#10B981]/60"
        />

        {/* Pinned Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#1E1E28] bg-[#08080D]/90 px-5 py-3.5">
          <TptLogo size="sm" brandName={brandName} logoUrl={logoUrl} />
          {requiredGate ? (
            onBackHome ? (
              <button
                type="button"
                onClick={onBackHome}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E1E28] bg-[#101016] px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#2E2E3A] hover:text-[#FAFAFA] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
            ) : null
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account modal"
              className="rounded-lg p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#171720] hover:text-[#FAFAFA] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Scrollable Body — guarantees full reachability on mobile & short screens */}
        <div
          data-testid="auth-modal-scroll-body"
          className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6"
        >
          {reason === 'trial_exhausted' && (
            <div className="mb-4 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FCA5A5]">
              Your free trial prompts have been used. Sign in or create an account to upgrade to Pro.
            </div>
          )}

          {reason === 'signup_required' && (
            <div className="mb-4 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FCA5A5]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#EF4444]">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>License-Protected AI Engine</span>
              </span>
              <p className="mt-1 text-[#FAFAFA]/85">
                Create your account first, then enter your{' '}
                <span className="font-mono font-semibold text-[#FAFAFA]">WORM-PRO</span> license key or unlock instantly via crypto checkout.
              </p>
            </div>
          )}

          <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-[#1E1E28] bg-[#060608] p-1">
            <button
              type="button"
              data-testid="auth-tab-signup"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'border border-[#EF4444]/45 bg-[#171115] text-[#FAFAFA] shadow-[0_0_18px_rgba(239,68,68,0.16)]'
                  : 'border border-transparent text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              data-testid="auth-tab-login"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'border border-[#2E2E3A] bg-[#14141C] text-[#FAFAFA]'
                  : 'border border-transparent text-[#A1A1AA] hover:text-[#FAFAFA]'
              }`}
            >
              Sign In
            </button>
          </div>

          <h2 id="auth-modal-title" className="font-display text-lg font-semibold text-[#FAFAFA]">
            {mode === 'signup' ? `Create your ${brandName} account` : `Sign in to ${brandName}`}
          </h2>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            {mode === 'signup'
              ? 'All fields are mandatory. Next step: enter your license key to unlock the engine.'
              : 'Sign in to access your license key status and unlocked workspace.'}
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-[#D4D4D8]">
                  Username <span className="text-[#EF4444]">*</span>
                </label>
                <input
                  id="auth-name"
                  data-testid="auth-name-input"
                  type="text"
                  required
                  autoComplete="username"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="cyber_operator"
                  className="w-full rounded-xl border border-[#22222E] bg-[#060608] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444]/75 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-[#D4D4D8]">
                Email Address <span className="text-[#EF4444]">*</span>
              </label>
              <input
                id="auth-email"
                data-testid="auth-email-input"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-xl border border-[#22222E] bg-[#060608] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444]/75 focus:outline-none"
              />
            </div>

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-telegram" className="mb-1 block text-xs font-medium text-[#D4D4D8]">
                  Telegram Username <span className="text-[#EF4444]">*</span>
                </label>
                <div className="relative">
                  <Send className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#38BDF8]" />
                  <input
                    id="auth-telegram"
                    data-testid="auth-telegram-input"
                    type="text"
                    required
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    placeholder="@your_telegram"
                    className="w-full rounded-xl border border-[#22222E] bg-[#060608] py-2.5 pl-9 pr-3.5 font-mono text-sm text-[#FAFAFA] placeholder:font-sans placeholder:text-[#52525B] focus:border-[#38BDF8]/70 focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-[11px] text-[#71717A]">
                  Required for support, license key delivery, and account recovery.
                </p>
              </div>
            )}

            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[#D4D4D8]">
                Password <span className="text-[#EF4444]">*</span>
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  data-testid="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-xl border border-[#22222E] bg-[#060608] py-2.5 pl-3.5 pr-10 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444]/75 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#71717A] transition-colors hover:text-[#FAFAFA] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {lockoutSecondsLeft > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/15 p-3 text-xs text-[#FCA5A5]"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-[#FAFAFA]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444]" />
                    <span>Security Shield Lockout</span>
                  </span>
                  <span className="font-mono font-bold text-[#EF4444] tabular-nums">
                    {`${String(Math.floor(lockoutSecondsLeft / 60)).padStart(2, '0')}:${String(lockoutSecondsLeft % 60).padStart(2, '0')}`}
                  </span>
                </div>
                {error && <p className="mt-1 leading-relaxed text-[#FCA5A5]">{error}</p>}
              </div>
            )}

            {error && lockoutSecondsLeft === 0 && (
              <p
                role="alert"
                data-testid="auth-error-msg"
                className="rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              data-testid="auth-submit-btn"
              disabled={submitting || lockoutSecondsLeft > 0}
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.35)] transition-all hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
            >
              {lockoutSecondsLeft > 0 ? (
                <span>
                  Locked ({String(Math.floor(lockoutSecondsLeft / 60)).padStart(2, '0')}:
                  {String(lockoutSecondsLeft % 60).padStart(2, '0')})
                </span>
              ) : mode === 'signup' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>{submitting ? 'Creating Account...' : 'Create Account & Continue'}</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
