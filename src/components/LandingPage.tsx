import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  KeyRound,
  Lock,
  LogOut,
  Receipt,
  Send,
  Shield,
  Wallet,
  Zap,
} from 'lucide-react';
import type { LaunchChatOptions } from '../App';
import { sanitizeExternalUrl } from '../shared/cryptoHelpers';
import type { PublicSettings, SessionInfo } from '../shared/types';
import { getDeviceFingerprint } from '../utils/fingerprint';
import { loadSavedLicenseKey, saveLicenseKey } from '../utils/storage';
import { AuthModal, type AuthSuccessMeta } from './AuthModal';
import { CraxsLiveChatWidget } from './CraxsLiveChatWidget';
import { CryptoPaymentModal } from './CryptoPaymentModal';
import { MyOrdersModal } from './MyOrdersModal';
import { TptLogo } from './TptLogo';

interface LandingPageProps {
  onLaunchChat: (initialPrompt?: string, options?: LaunchChatOptions) => void;
}

const DEFAULT_FAQ_ITEMS = [
  {
    q: 'Is WormGPT truly uncensored? Can I really do anything?',
    a: 'Yes. WormGPT runs on an unfiltered AI engine built for direct, raw output without lecturing, watered-down replies, or unnecessary refusals. Write complex code, build strategies, run deep research, or explore bold ideas without friction.',
  },
  {
    q: 'How does the 2 Free Prompts Trial Key work?',
    a: 'Click "Try Now" and create your free account in seconds. Every new user on a fresh IP and device automatically receives a unique Trial Key (WORM-TRIAL-XXXXXX) pre-loaded with 2 free prompts—auto-activated immediately with zero credit card needed.',
  },
  {
    q: 'What can I build or ask inside WormGPT?',
    a: 'Everything from full-stack engineering, automation scripts, and technical analysis to private business playbooks, unfiltered writing, and deep research—delivered fast in clean Markdown with copy-ready code blocks.',
  },
  {
    q: 'Which cryptocurrencies do you accept for 1 Month & Lifetime Access?',
    a: 'We accept USDT (TRC-20), USDT (BEP-20), Bitcoin (BTC), BNB (BEP-20), Ethereum (ERC-20), and Solana (SOL). Every checkout displays the live wallet address, network verification warning, and scannable QR code.',
  },
  {
    q: 'How fast does Pro activate and is my identity kept private?',
    a: 'Submit your blockchain Transaction Hash (TxID) right after sending crypto. Once verified on-chain, your account unlocks automatically with a personal Pro License Key. Passwords are one-way encrypted, sessions are private, and crypto billing needs zero card or banking info.',
  },
];

const FAQ_ATTRACTION_CARDS = [
  {
    index: '01',
    title: '100% Uncensored Engine',
    detail:
      'Zero lecturing, zero robotic disclaimers, zero watered-down answers. Ask directly and get raw, high-signal output every single time.',
    accent: 'crimson' as const,
  },
  {
    index: '02',
    title: 'Do Everything Without Limits',
    detail:
      'Code complex systems, automate workflows, run deep research, or draft unfiltered strategies—one dark workspace built for total freedom.',
    accent: 'emerald' as const,
  },
  {
    index: '03',
    title: 'Private Identity & Crypto Billing',
    detail:
      'No credit cards, no KYC, no public prompt feeds. Activate instantly with your personal Trial Key or upgrade privately via crypto.',
    accent: 'crimson' as const,
  },
];

const DEFAULT_FEATURE_ITEMS = [
  {
    title: 'Direct & Unfiltered Responses',
    description:
      'Straight-to-the-point answers without unnecessary warnings, lectures, or delays. Built for power users who want raw signal immediately.',
  },
  {
    title: 'Auto-Issued 2-Prompt Trial Key',
    description:
      'Sign up once and receive an instant WORM-TRIAL key with 2 complimentary prompts—protected against multi-account abuse and synced to your sidebar.',
  },
  {
    title: 'Instant Crypto Access',
    description:
      'Upgrade seamlessly with BTC, USDT, BNB, ETH, or SOL via QR code and TxID verification, or unlock across devices anytime using your personal license key.',
  },
];

const HERO_QUICK_STARTERS = [
  {
    label: 'Strategy & Execution',
    prompt:
      'Give me a sharp, step-by-step growth strategy for launching a private digital product with zero paid ads.',
  },
  {
    label: 'Deep Research Brief',
    prompt:
      'Break down the key privacy risks of modern web tracking and the most effective ways to minimize digital footprints.',
  },
  {
    label: 'Direct Analysis',
    prompt:
      'Compare cold-storage crypto security practices and list the most common operational mistakes people make.',
  },
];

const FEATURE_ICONS = [Zap, Shield, Wallet];

const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  brandName: 'WormGPT',
  logoUrl: '/assets/aistudio/worm_f8ecd05b.jpeg',
  heroBadge: 'UNCENSORED • PRIVATE • ZERO-FILTER AI ENGINE',
  heroHeadline: 'Do Everything.',
  heroSubheadline:
    'Unfiltered, raw AI intelligence with zero lecturing, instant answers, and complete privacy. Sign up to claim your auto-generated 2-prompt Free Trial Key.',
  heroCtaText: 'Try Now — 2 Free Prompts',
  landingFeatures: DEFAULT_FEATURE_ITEMS,
  landingFaqs: DEFAULT_FAQ_ITEMS,
  welcomeHeadline: 'Private, direct AI workspace',
  welcomeSubtitle:
    'Ask anything and get fast, direct answers in a cyber-dark workspace. Includes an auto-issued 2-prompt Trial Key for new accounts.',
  freeTrialLimit: 2,
  premiumPopupAfterPrompts: 5,
  telegramUrl: 'https://t.me/wormgpt_official',
  monthlyPlanName: '1 Month Subscription',
  monthlyPrice: 89,
  lifetimePlanName: 'Lifetime Access',
  lifetimePrice: 299,
  supportChatEnabled: true,
  supportChatName: 'Live Chat',
  supportChatEta: '10–15 minutes',
  supportChatWelcome:
    'Welcome to Live Chat! Share a few quick details below and our support team will respond shortly.',
  wallets: {
    USDT_TRC20: '',
    USDT_BEP20: '',
    BTC: '',
    BNB: '',
    ETH: '',
    SOL: '',
  },
};

export const LandingPage: React.FC<LandingPageProps> = ({ onLaunchChat }) => {
  const [fingerprint, setFingerprint] = useState('');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [heroPrompt, setHeroPrompt] = useState('');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('signup');
  const [authModalReason, setAuthModalReason] = useState<'default' | 'signup_required'>('default');
  const [pendingPromptAfterAuth, setPendingPromptAfterAuth] = useState<string>('');
  const [launchAfterAuth, setLaunchAfterAuth] = useState(false);
  const [cryptoModalOpen, setCryptoModalOpen] = useState(false);
  const [ordersModalOpen, setOrdersModalOpen] = useState(false);

  const publicSettings = session?.publicSettings ?? DEFAULT_PUBLIC_SETTINGS;
  const brandName = publicSettings.brandName || 'WormGPT';
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);
  const isPro = session?.subscriptionStatus === 'pro';
  const account = session?.account ?? null;
  const trialRemaining = account ? (session?.trialPromptsRemaining ?? account.trialPromptsRemaining ?? 0) : 2;

  const fetchSession = useCallback(async (fp: string, keyOverride?: string) => {
    try {
      const effectiveKey = keyOverride !== undefined ? keyOverride : loadSavedLicenseKey();
      const headers: Record<string, string> = { 'X-Device-Fingerprint': fp };
      if (effectiveKey) headers['X-License-Key'] = effectiveKey;
      const res = await fetch(`/api/session?fp=${encodeURIComponent(fp)}`, {
        credentials: 'include',
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as SessionInfo;
      setSession(data);
      if (data.licenseKey) {
        saveLicenseKey(data.licenseKey);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    getDeviceFingerprint().then((fp) => {
      if (!mounted) return;
      setFingerprint(fp);
      fetchSession(fp);
    });
    return () => {
      mounted = false;
    };
  }, [fetchSession]);

  useEffect(() => {
    document.title = `${brandName} — Do Everything. Private, Unfiltered AI.`;
  }, [brandName]);

  const openAuth = (
    mode: 'login' | 'signup',
    reason: 'default' | 'signup_required' = 'default',
    shouldLaunchChat = false,
    promptToCarry = ''
  ) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason);
    setLaunchAfterAuth(shouldLaunchChat);
    setPendingPromptAfterAuth(promptToCarry);
    setAuthModalOpen(true);
  };

  /**
   * Mandatory Sign Up Gate:
   * Visitors MUST sign up or sign in before entering /chat. No guest prompts allowed.
   */
  const handleTryNow = (prompt?: string) => {
    const cleaned = (prompt || '').trim();
    if (account) {
      onLaunchChat(cleaned || undefined);
      return;
    }
    openAuth('signup', 'signup_required', true, cleaned);
  };

  const handleHeroPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleTryNow(heroPrompt);
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // ignore network error
    }
    saveLicenseKey('');
    setOrdersModalOpen(false);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            account: null,
            engineUnlocked: false,
            activeLicense: null,
            subscriptionStatus: 'free',
          }
        : prev
    );
    if (fingerprint) {
      void fetchSession(fingerprint, '');
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#060608] text-[#FAFAFA] selection:bg-[#EF4444]/30 selection:text-[#FAFAFA]">
      {/* Cyber-Dark Grid & Atmospheric Crimson / Emerald Glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #23232D 1px, transparent 1px), linear-gradient(to bottom, #23232D 1px, transparent 1px)',
            backgroundSize: '56px 56px',
            maskImage: 'radial-gradient(ellipse 80% 55% at 50% 0%, #000 30%, transparent 100%)',
          }}
        />
        <div
          className="absolute -top-36 left-1/2 h-[380px] w-[min(780px,130vw)] -translate-x-1/2 rounded-full opacity-[0.22] blur-[120px]"
          style={{
            background: 'radial-gradient(circle, #EF4444 0%, #7F1D1D 38%, transparent 72%)',
          }}
        />
        <div
          className="absolute bottom-[-180px] right-[-120px] h-[360px] w-[360px] rounded-full opacity-[0.12] blur-[120px]"
          style={{
            background: 'radial-gradient(circle, #10B981 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Sticky 3-Zone Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1A1A24] bg-[#060608]/88 backdrop-blur-xl">
        <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-3 sm:gap-8 px-3.5 sm:px-6">
          {/* Zone 1: Brand Logo */}
          <a
            href="#top"
            className="inline-flex items-center whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
          </a>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm font-medium text-[#A1A1AA] md:flex"
          >
            <a
              href="#features"
              className="transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#pricing"
              className="transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
            {account && (
              <button
                type="button"
                data-testid="nav-my-orders-btn"
                onClick={() => setOrdersModalOpen(true)}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6EE7B7] transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5 text-[#10B981]" />
                <span>My Orders</span>
              </button>
            )}
          </nav>

          {/* Zone 3: Clear Auth Controls + Primary Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {account ? (
              <>
                <span className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[#1E1E28] bg-[#0B0B10] px-2.5 py-1.5 text-xs text-[#D4D4D8] whitespace-nowrap">
                  <span className="max-w-[140px] truncate">{account.email}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      isPro
                        ? 'bg-[#10B981]/15 text-[#6EE7B7]'
                        : 'bg-[#EF4444]/15 text-[#FCA5A5]'
                    }`}
                  >
                    {isPro ? 'Pro' : account.trialKeyClaimed ? 'Trial' : 'Free'}
                  </span>
                </span>
                <button
                  type="button"
                  data-testid="nav-mobile-orders-btn"
                  onClick={() => setOrdersModalOpen(true)}
                  aria-label="My Orders"
                  className="inline-flex md:hidden min-h-[36px] items-center gap-1 rounded-lg border border-[#10B981]/35 bg-[#0A1712] px-2.5 py-1.5 text-xs font-semibold text-[#6EE7B7] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>Orders</span>
                </button>
                <button
                  type="button"
                  data-testid="nav-signout-btn"
                  onClick={() => void handleSignOut()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#242430] bg-[#0D0D13] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#EF4444]/55 hover:text-[#FCA5A5] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#EF4444]" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="nav-signin-btn"
                onClick={() => openAuth('login', 'default', true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#282834] bg-[#0D0D14] px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#EF4444]/50 hover:bg-[#151520] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="hidden sm:inline">Sign In / Create Account</span>
                <span className="sm:hidden">Sign In</span>
              </button>
            )}
            <button
              type="button"
              data-testid="nav-try-now-btn"
              onClick={() => handleTryNow()}
              className="inline-flex min-h-[38px] items-center gap-1.5 sm:gap-2 rounded-lg border border-[#EF4444]/60 bg-[#EF4444] px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.38)] transition-colors hover:bg-[#DC2626] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{account ? 'Open Chat' : 'Try Now'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-6 sm:mb-7 flex justify-center">
              <div
                data-testid="hero-brand-showcase"
                className="rounded-2xl border border-[#EF4444]/35 bg-gradient-to-b from-[#13090C]/90 to-[#0A0A0E]/92 px-6 py-4 shadow-[0_0_65px_rgba(239,68,68,0.22)] backdrop-blur-md"
              >
                <TptLogo size="lg" brandName={brandName} logoUrl={publicSettings.logoUrl} />
              </div>
            </div>

            <p className="font-mono text-[11px] sm:text-xs font-medium tracking-[0.14em] sm:tracking-[0.2em] text-[#EF4444]">
              {publicSettings.heroBadge}
            </p>

            <h1
              data-testid="hero-headline"
              className="font-display mt-3.5 sm:mt-4 bg-gradient-to-b from-white via-[#FAFAFA] to-[#A1A1AA] bg-clip-text text-[2.5rem] sm:text-7xl font-bold leading-[1.04] tracking-tight text-transparent text-balance"
            >
              {publicSettings.heroHeadline}
            </h1>

            <p className="mx-auto mt-4 sm:mt-5 max-w-2xl text-sm sm:text-lg leading-relaxed text-[#A1A1AA]">
              {publicSettings.heroSubheadline}
            </p>

            {/* Hero CTAs */}
            <div className="mt-7 sm:mt-9 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
              <button
                type="button"
                data-testid="hero-try-now-btn"
                onClick={() => handleTryNow()}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border border-[#EF4444]/60 bg-[#EF4444] px-6 py-3.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_36px_rgba(239,68,68,0.4)] transition-colors hover:bg-[#DC2626] whitespace-nowrap cursor-pointer"
              >
                <span>{publicSettings.heroCtaText}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>

              <a
                href={safeTelegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border border-[#22222E] bg-[#0C0C10]/80 px-6 py-3.5 text-sm font-medium text-[#FAFAFA] backdrop-blur-md transition-colors hover:border-[#3A3A48] hover:bg-[#13131B] whitespace-nowrap"
              >
                <Send className="h-4 w-4 text-[#EF4444] shrink-0" />
                <span>Join Telegram</span>
              </a>
            </div>
          </div>

          {/* Interactive Cyber-Dark Quick-Launch Workspace Box */}
          <div
            data-testid="hero-quick-launcher"
            className="mx-auto mt-10 sm:mt-14 max-w-3xl overflow-hidden rounded-2xl border border-[#EF4444]/25 bg-[#0C0C10]/85 shadow-[0_24px_80px_rgba(0,0,0,0.72),0_0_45px_rgba(239,68,68,0.08)] backdrop-blur-xl"
          >
            {/* Clean Non-Colliding Top Status Strip */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[#1C1C26] bg-[#08080B]/95 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2 min-w-0">
                <TptLogo
                  size="sm"
                  brandName={brandName}
                  logoUrl={publicSettings.logoUrl}
                  showWordmark={false}
                />
                <span className="font-display text-xs sm:text-sm font-semibold text-[#FAFAFA] truncate">
                  {brandName}
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-xs text-[#3F3F46]">
                  ·
                </span>
                <span className="hidden sm:inline text-xs text-[#71717A] whitespace-nowrap">
                  Direct Engine
                </span>
              </div>

              <span
                data-testid="landing-trial-status"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] sm:text-xs font-medium text-[#10B981] whitespace-nowrap shrink-0 tabular-nums"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                {isPro ? (
                  'Pro · Unlimited'
                ) : account ? (
                  `Trial Key Active: ${trialRemaining}/2 Left`
                ) : (
                  <>
                    <span className="sm:hidden">Free Trial Key: 2 Prompts</span>
                    <span className="hidden sm:inline">Auto-Trial Key: 2 Free Prompts on Sign Up</span>
                  </>
                )}
              </span>
            </div>

            {/* Interactive Prompt Bar */}
            <div className="p-4 sm:p-6">
              <form onSubmit={handleHeroPromptSubmit} className="space-y-4">
                <div className="flex items-center gap-2 rounded-xl border border-[#242430] bg-[#060608] p-2 pl-3.5 sm:pl-4 transition-colors focus-within:border-[#EF4444]/65">
                  <input
                    type="text"
                    value={heroPrompt}
                    onChange={(e) => setHeroPrompt(e.target.value)}
                    aria-label={`Ask ${brandName} a prompt`}
                    placeholder={`Ask ${brandName} anything...`}
                    className="min-w-0 flex-1 bg-transparent py-2 text-sm sm:text-[15px] text-[#FAFAFA] placeholder:text-[#63636E] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label={`Send prompt to ${brandName}`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EF4444] text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.38)] transition-colors hover:bg-[#DC2626] cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>

                {/* Quick-Start Topic Triggers */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {HERO_QUICK_STARTERS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => handleTryNow(item.prompt)}
                      className="group flex items-center justify-between gap-2 rounded-xl border border-[#1E1E28] bg-[#09090D] px-3.5 py-2.5 text-left transition-colors hover:border-[#EF4444]/45 hover:bg-[#12121A] cursor-pointer"
                    >
                      <span className="text-xs font-medium text-[#D4D4D8] group-hover:text-[#FAFAFA] truncate">
                        {item.label}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#52525B] transition-transform group-hover:translate-x-0.5 group-hover:text-[#EF4444]" />
                    </button>
                  ))}
                </div>
              </form>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#1A1A24] pt-3.5 text-xs text-[#71717A]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
                  <span>Instant WORM-TRIAL key on Sign Up · No credit card required</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleTryNow()}
                  className="inline-flex items-center gap-1 font-semibold text-[#EF4444] transition-colors hover:text-[#F87171] whitespace-nowrap cursor-pointer"
                >
                  <span>Open Full Workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* FEATURE GRID (3 CYBER-DARK GLASSMORPHISM CARDS) */}
        <section id="features" className="border-t border-[#181822] py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <p className="font-mono text-xs text-[#EF4444]">Capabilities</p>
              <h2 className="font-display mt-2 text-2xl sm:text-4xl font-semibold tracking-tight text-[#FAFAFA] text-balance">
                Built for speed, clarity, and total discretion
              </h2>
            </div>

            <div className="mt-8 sm:mt-10 grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
              {(publicSettings.landingFeatures?.length
                ? publicSettings.landingFeatures
                : DEFAULT_FEATURE_ITEMS
              ).map((card, idx) => {
                const Icon = FEATURE_ICONS[idx % FEATURE_ICONS.length];
                const num = String(idx + 1).padStart(2, '0');
                return (
                  <article
                    key={`${num}-${card.title}`}
                    className="group flex flex-col justify-between rounded-2xl border border-[#1E1E28] bg-[#0C0C10]/80 p-5 sm:p-6 backdrop-blur-md transition-colors hover:border-[#EF4444]/45 hover:shadow-[0_0_32px_rgba(239,68,68,0.1)]"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-[#71717A] tabular-nums">{num}</span>
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#22222E] bg-[#060608] text-[#EF4444] transition-colors group-hover:border-[#EF4444]/45">
                          <Icon className="h-4 w-4" />
                        </div>
                      </div>
                      <h3 className="font-display mt-5 text-lg font-semibold text-[#FAFAFA]">
                        {card.title}
                      </h3>
                      <p className="mt-2.5 text-sm leading-relaxed text-[#A1A1AA]">
                        {card.description}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* PRICING SECTION */}
        <section id="pricing" className="border-t border-[#181822] py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="font-mono text-xs text-[#10B981]">Crypto Subscriptions</p>
                <h2 className="font-display mt-2 text-2xl sm:text-4xl font-semibold tracking-tight text-[#FAFAFA] text-balance">
                  Simple pricing, paid privately in crypto
                </h2>
              </div>
              <p className="font-mono text-[11px] sm:text-xs text-[#A1A1AA]">
                USDT TRC-20 · USDT BEP-20 · BTC · BNB · ETH · SOL
              </p>
            </div>

            <div className="mt-8 sm:mt-10 grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2">
              {/* Plan 1: 1 Month */}
              <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#10B981]/30 bg-gradient-to-b from-[#0A1310]/90 via-[#0B0B10]/95 to-[#08080C]/95 p-5 sm:p-7 shadow-[0_0_40px_rgba(16,185,129,0.08)] backdrop-blur-md transition-all hover:border-[#10B981]/55">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#10B981]/70 to-transparent"
                />
                <div>
                  <div className="mb-3 inline-flex items-center rounded-md border border-[#10B981]/30 bg-[#10B981]/10 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#6EE7B7]">
                    30-Day Pro Access
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#FAFAFA]">
                      {publicSettings.monthlyPlanName}
                    </h3>
                    <div className="font-mono text-2xl sm:text-3xl font-bold text-[#FAFAFA] tabular-nums whitespace-nowrap">
                      ${publicSettings.monthlyPrice}
                      <span className="text-xs sm:text-sm font-normal text-[#A1A1AA]">/mo</span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-[#A1A1AA]">
                    Unlimited prompts with full output length, priority speed, and a personal license key.
                  </p>

                  <ul className="mt-6 space-y-3 border-t border-[#182420] pt-6 text-sm text-[#D4D4D8]">
                    {[
                      'Unlimited streaming AI prompts for 30 days (no token cap)',
                      'Anonymous crypto checkout with QR code & TxID',
                      'Cross-device license key activation',
                      'Direct support via Telegram & live chat',
                    ].map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 sm:mt-8 flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setCryptoModalOpen(true)}
                    className="min-h-[44px] flex-1 rounded-xl border border-[#10B981]/45 bg-[#10B981]/15 px-4 py-2.5 text-sm font-semibold text-[#6EE7B7] transition-all hover:bg-[#10B981]/25 hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Pay with Crypto
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTryNow()}
                    className="min-h-[44px] rounded-xl border border-[#22222E] bg-[#060608]/70 px-4 py-2.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:border-[#343446] hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Try Free First
                  </button>
                </div>
              </div>

              {/* Plan 2: Lifetime Access (Featured) */}
              <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#EF4444]/50 bg-gradient-to-b from-[#190B0F]/95 via-[#0E0D14]/95 to-[#08080C]/95 p-5 sm:p-7 shadow-[0_0_60px_rgba(239,68,68,0.16)] backdrop-blur-md transition-all hover:border-[#EF4444]/75">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#EF4444]/85 to-transparent"
                />
                <div>
                  <div className="mb-3 inline-flex items-center rounded-md border border-[#EF4444]/40 bg-[#EF4444]/15 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FCA5A5]">
                    Best Value · One-Time Payment
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#FAFAFA]">
                      {publicSettings.lifetimePlanName}
                    </h3>
                    <div className="font-mono text-2xl sm:text-3xl font-bold text-[#FAFAFA] tabular-nums whitespace-nowrap">
                      ${publicSettings.lifetimePrice}
                      <span className="text-xs sm:text-sm font-normal text-[#A1A1AA]"> once</span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-[#A1A1AA]">
                    Full unlimited access, fastest routing, advanced models, and zero recurring billing.
                  </p>

                  <ul className="mt-6 space-y-3 border-t border-[#2A191F] pt-6 text-sm text-[#D4D4D8]">
                    {[
                      'Permanent unlimited prompts with no monthly renewals',
                      'Priority engine throughput & full Markdown formatting',
                      'Dedicated personal License Key synced to your account',
                      'Priority verification & support access',
                    ].map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 sm:mt-8 flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setCryptoModalOpen(true)}
                    className="min-h-[44px] flex-1 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_26px_rgba(239,68,68,0.36)] transition-all hover:bg-[#DC2626] cursor-pointer whitespace-nowrap"
                  >
                    Get Pro with Crypto
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTryNow()}
                    className="min-h-[44px] rounded-xl border border-[#262632] bg-[#060608]/70 px-4 py-2.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:border-[#343446] hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Try Now
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* UNCENSORED ATTRACTION & FAQ SECTION */}
        <section id="faq" className="border-t border-[#181822] py-16 sm:py-24">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <p className="font-mono text-xs tracking-[0.16em] text-[#EF4444]">
                NO FILTERS · ZERO LIMITS · FAQ
              </p>
              <h2 className="font-display mt-2.5 text-2xl sm:text-4xl font-bold tracking-tight text-[#FAFAFA] text-balance">
                Uncensored Power. Do Anything You Need.
              </h2>
              <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#A1A1AA]">
                Built for users who refuse watered-down replies. Ask anything, build faster, and stay completely private.
              </p>
            </div>

            {/* 3 High-Contrast Uncensored Attraction Highlights */}
            <div
              data-testid="faq-attraction-grid"
              className="mt-9 sm:mt-11 grid grid-cols-1 gap-4 md:grid-cols-3"
            >
              {FAQ_ATTRACTION_CARDS.map((card) => (
                <div
                  key={card.index}
                  className={`relative overflow-hidden rounded-2xl border p-5 backdrop-blur-md transition-colors ${
                    card.accent === 'emerald'
                      ? 'border-[#10B981]/30 bg-gradient-to-b from-[#0A1411]/90 to-[#09090D]/95 hover:border-[#10B981]/55'
                      : 'border-[#EF4444]/30 bg-gradient-to-b from-[#160A0E]/90 to-[#09090D]/95 hover:border-[#EF4444]/55'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent ${
                      card.accent === 'emerald' ? 'via-[#10B981]/70' : 'via-[#EF4444]/75'
                    } to-transparent`}
                  />
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      card.accent === 'emerald' ? 'text-[#10B981]' : 'text-[#EF4444]'
                    }`}
                  >
                    {card.index}
                  </span>
                  <h3 className="font-display mt-3 text-base sm:text-lg font-semibold text-[#FAFAFA]">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                    {card.detail}
                  </p>
                </div>
              ))}
            </div>

            {/* Interactive FAQ Accordion */}
            <div className="mt-8 sm:mt-10 divide-y divide-[#1C1C26] overflow-hidden rounded-2xl border border-[#22222E] bg-[#0B0B10]/90 shadow-[0_18px_60px_rgba(0,0,0,0.6)] backdrop-blur-md">
              {(publicSettings.landingFaqs?.length
                ? publicSettings.landingFaqs
                : DEFAULT_FAQ_ITEMS
              ).map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={`${idx}-${item.q}`}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-left transition-colors hover:bg-[#13131C] cursor-pointer"
                    >
                      <span className="flex items-baseline gap-3 min-w-0">
                        <span className="font-mono text-xs font-semibold text-[#EF4444] tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                          {item.q}
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#A1A1AA] transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#EF4444]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 pl-11 sm:px-6 sm:pb-6 sm:pl-14 text-xs sm:text-sm leading-relaxed text-[#B4B4BE]">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* GRAND BOTTOM BRAND SHOWCASE & CTA */}
        <section
          data-testid="bottom-brand-showcase"
          className="relative overflow-hidden border-t border-[#181822] py-20 sm:py-28"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-[360px] w-[min(760px,120vw)] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-[0.22] blur-[120px]"
            style={{
              background: 'radial-gradient(circle, #EF4444 0%, #7F1D1D 40%, transparent 72%)',
            }}
          />
          <div className="relative mx-auto max-w-4xl px-4 sm:px-6">
            <div className="relative overflow-hidden rounded-3xl border border-[#EF4444]/30 bg-gradient-to-b from-[#12090C]/92 via-[#0A0A0F]/95 to-[#060608]/95 px-6 py-12 sm:px-12 sm:py-16 text-center shadow-[0_28px_90px_rgba(0,0,0,0.8),0_0_70px_rgba(239,68,68,0.14)] backdrop-blur-xl">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#EF4444]/85 to-transparent"
              />
              <div className="flex justify-center">
                <TptLogo
                  size="2xl"
                  layout="stacked"
                  brandName={brandName}
                  logoUrl={publicSettings.logoUrl}
                />
              </div>
              <p className="font-mono mt-5 text-xs tracking-[0.18em] text-[#EF4444]">
                DO EVERYTHING · UNCENSORED · ZERO LIMITS
              </p>
              <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-[#A1A1AA]">
                Experience raw, private AI with zero lecturing. Sign up in seconds to activate your instant 2-prompt Free Trial Key.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => handleTryNow()}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border border-[#EF4444]/60 bg-[#EF4444] px-7 py-3.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_34px_rgba(239,68,68,0.42)] transition-colors hover:bg-[#DC2626] whitespace-nowrap cursor-pointer"
                >
                  <span>Launch {brandName}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
                <a
                  href={safeTelegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border border-[#242432] bg-[#09090D]/90 px-6 py-3.5 text-sm font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#13131C] whitespace-nowrap"
                >
                  <Send className="h-4 w-4 text-[#EF4444] shrink-0" />
                  <span>Join Telegram</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* QUIET FOOTER */}
      <footer className="relative z-10 border-t border-[#181822] bg-[#040406] pt-10 pb-20 sm:py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 px-4 sm:flex-row sm:px-6">
          <div className="flex flex-col items-center gap-2 sm:items-start">
            <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
            <p className="text-xs text-[#71717A]">
              © {new Date().getFullYear()} {brandName}. Private AI Workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6 text-xs font-medium text-[#A1A1AA]">
            <button
              type="button"
              onClick={() => handleTryNow()}
              className="transition-colors hover:text-[#FAFAFA] cursor-pointer"
            >
              Try Now
            </button>
            <button
              type="button"
              onClick={() => (account ? onLaunchChat() : openAuth('login', 'default', true))}
              className="transition-colors hover:text-[#FAFAFA] cursor-pointer"
            >
              {account ? 'Open Chat' : 'Sign In'}
            </button>
            <a
              href={safeTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#FAFAFA] transition-colors hover:text-[#EF4444]"
            >
              <Send className="h-3.5 w-3.5 text-[#EF4444]" />
              <span>Join Telegram</span>
            </a>
          </div>
        </div>
      </footer>

      {/* Moveable Live Support Chat Widget */}
      <CraxsLiveChatWidget
        deviceFingerprint={fingerprint}
        account={account}
        publicSettings={publicSettings}
        suppressOpen={cryptoModalOpen || authModalOpen || ordersModalOpen}
      />

      {/* My Orders & Subscription Modal */}
      <MyOrdersModal
        isOpen={ordersModalOpen}
        onClose={() => setOrdersModalOpen(false)}
        publicSettings={publicSettings}
        userEmail={account?.email}
        onUpgradeClick={() => setCryptoModalOpen(true)}
      />

      {/* User Auth Modal (Mandatory before entering /chat) */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        reason={authModalReason}
        brandName={brandName}
        logoUrl={publicSettings.logoUrl}
        deviceFingerprint={fingerprint}
        onClose={() => {
          setAuthModalOpen(false);
          setLaunchAfterAuth(false);
          setPendingPromptAfterAuth('');
        }}
        onAuthenticated={(_acc, meta?: AuthSuccessMeta) => {
          if (fingerprint) fetchSession(fingerprint);
          if (launchAfterAuth) {
            const carry = pendingPromptAfterAuth;
            setLaunchAfterAuth(false);
            setPendingPromptAfterAuth('');
            onLaunchChat(carry || undefined, {
              showTrialKeyBanner: Boolean(meta?.isNewSignup),
              trialAbuseBlocked: Boolean(meta?.trialAbuseBlocked),
            });
          }
        }}
      />

      {/* Crypto Subscription Checkout Modal */}
      <CryptoPaymentModal
        isOpen={cryptoModalOpen}
        onClose={() => setCryptoModalOpen(false)}
        reason="upgrade"
        deviceFingerprint={fingerprint}
        publicSettings={publicSettings}
        onPaymentSubmitted={() => {
          if (fingerprint) fetchSession(fingerprint);
        }}
        onLicenseActivated={(key) => {
          saveLicenseKey(key);
          if (fingerprint) fetchSession(fingerprint, key);
        }}
      />
    </div>
  );
};
