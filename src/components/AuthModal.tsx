import React, { useEffect, useState } from 'react';
import { LogIn, ShieldAlert, UserPlus, X } from 'lucide-react';
import type { AuthUser } from '../shared/types';
import { TptLogo } from './TptLogo';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'signup';
  reason?: 'default' | 'trial_exhausted';
  brandName?: string;
  logoUrl?: string;
  deviceFingerprint: string;
  onClose: () => void;
  onAuthenticated: (account: AuthUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'login',
  reason = 'default',
  brandName = 'WormGPT',
  logoUrl = '',
  deviceFingerprint,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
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
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter a username (at least 2 characters).');
      return;
    }
    if (!email.trim().includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          name: mode === 'signup' ? name.trim() : undefined,
          email: email.trim(),
          password,
          deviceFingerprint,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        account?: AuthUser;
        retryAfterSeconds?: number;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.account) {
        if (res.status === 429 && typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setLockoutSecondsLeft(Math.ceil(data.retryAfterSeconds));
        }
        setError(data.message || 'Authentication failed.');
        return;
      }
      setLockoutSecondsLeft(0);
      setPassword('');
      onAuthenticated(data.account);
      onClose();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#242429] bg-[#141417] text-[#FAFAFA] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#242429] px-5 py-4">
          <TptLogo size="sm" brandName={brandName} logoUrl={logoUrl} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-lg p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#1E1E24] hover:text-[#FAFAFA] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          {reason === 'trial_exhausted' && (
            <div className="mb-4 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FCA5A5]">
              Your free trial prompt has been used. Sign up or sign in below to proceed to Pro crypto checkout.
            </div>
          )}

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg border border-[#242429] bg-[#09090B] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#1A1A1F] text-[#FAFAFA] border border-[#2C2C33]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-[#1A1A1F] text-[#FAFAFA] border border-[#2C2C33]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] border border-transparent'
              }`}
            >
              Sign Up
            </button>
          </div>

          <h2 id="auth-modal-title" className="font-display text-lg font-semibold text-[#FAFAFA]">
            {mode === 'signup' ? `Create your ${brandName} account` : `Sign in to ${brandName}`}
          </h2>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            {mode === 'signup'
              ? 'Save your subscription status and license key across sessions.'
              : 'Access your active subscription and license key on this device.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                  Username
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="username"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="alex_m"
                  className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
              />
            </div>

            {lockoutSecondsLeft > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/15 p-3 text-xs text-[#FCA5A5]"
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
              <p role="alert" className="text-xs text-[#EF4444]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || lockoutSecondsLeft > 0}
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
            >
              {lockoutSecondsLeft > 0 ? (
                <span>
                  Locked ({String(Math.floor(lockoutSecondsLeft / 60)).padStart(2, '0')}:
                  {String(lockoutSecondsLeft % 60).padStart(2, '0')})
                </span>
              ) : mode === 'signup' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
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
