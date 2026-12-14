import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  Lock,
  Send,
  Shield,
  Wallet,
  Zap,
} from 'lucide-react';
import { sanitizeExternalUrl } from '../shared/cryptoHelpers';
import type { PublicSettings, SessionInfo } from '../shared/types';
import { getDeviceFingerprint } from '../utils/fingerprint';
import { loadSavedLicenseKey, saveLicenseKey } from '../utils/storage';
import { AuthModal } from './AuthModal';
import { CraxsLiveChatWidget } from './CraxsLiveChatWidget';
import { CryptoPaymentModal } from './CryptoPaymentModal';
import { TptLogo } from './TptLogo';

interface LandingPageProps {
  onLaunchChat: (initialPrompt?: string) => void;
}

const DEFAULT_FAQ_ITEMS = [
  {
    q: 'What is WormGPT and how is it different from standard AI?',
    a: 'WormGPT is built for direct, unfiltered clarity without preachy disclaimers, filler paragraphs, or slow multi-step gates. You get a sleek obsidian workspace focused on instant, high-signal answers.',
  },
  {
    q: 'How does the 1 Free Prompt trial work?',
    a: 'Click "Try Now" or type directly in the prompt bar to open the chat workspace immediately—no registration or credit card required. Every new visitor receives their complimentary trial prompt tracked across IP and device fingerprint before upgrading to Pro.',
  },
  {
    q: 'Which cryptocurrencies do you accept for Pro plans?',
    a: 'We accept USDT (TRC-20), USDT (BEP-20), Bitcoin (BTC), BNB (BEP-20), Ethereum (ERC-20), and Solana (SOL). Every checkout displays the live wallet address, network verification warning, and scannable QR code.',
  },
  {
    q: 'How fast is my account upgraded after sending crypto?',
    a: 'Submit your blockchain Transaction Hash (TxID) in the checkout modal immediately after sending. Once verified on-chain by our team, your account and device unlock automatically and your personal License Key is issued.',
  },
  {
    q: 'Is my chat history and identity kept private?',
    a: 'Conversation threads stay stored locally in your own browser storage rather than a public feed. Accounts use salted password hashing and HTTP-only signed cookies, and crypto billing requires zero banking or card information.',
  },
];

const DEFAULT_FEATURE_ITEMS = [
  {
    title: 'Direct & Unfiltered Responses',
    description:
      'Straight-to-the-point answers without unnecessary warnings, lectures, or delays. Built for power users who want raw signal immediately.',
  },
  {
    title: 'Zero-Log Privacy',
    description:
      'Ephemeral local sessions, encrypted account credentials, and anonymous crypto billing—no credit cards, no identity verification, and no public prompt logs.',
  },
  {
    title: 'Instant Crypto Access',
    description:
      'Pay seamlessly with BTC, USDT, BNB, ETH, or SOL via QR code and TxID verification, or unlock across devices anytime using your personal license key.',
  },
];

const HERO_QUICK_STARTERS = [
  {
    label: 'Strategy & Execution',
    prompt: 'Give me a sharp, step-by-step growth strategy for launching a private digital product with zero paid ads.',
  },
  {
    label: 'Deep Research Brief',
    prompt: 'Break down the key privacy risks of modern web tracking and the most effective ways to minimize digital footprints.',
  },
  {
    label: 'Direct Analysis',
    prompt: 'Compare cold-storage crypto security practices and list the most common operational mistakes people make.',
  },
];

const FEATURE_ICONS = [Zap, Shield, Wallet];

const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  brandName: 'WormGPT',
  logoUrl: '/assets/aistudio/worm_f8ecd05b.jpeg',
  heroBadge: 'PRIVATE • DIRECT • ZERO-FILTER AI ENGINE',
  heroHeadline: 'Ask Everything. Do Whatever You Want.',
  heroSubheadline:
    'Experience raw, direct AI intelligence with zero lecturing, instant answers, and complete privacy. Test 2 free prompts immediately—no credit card required.',
  heroCtaText: 'Try Now — 2 Free Prompts',
  landingFeatures: DEFAULT_FEATURE_ITEMS,
  landingFaqs: DEFAULT_FAQ_ITEMS,
  welcomeHeadline: 'Private, direct AI workspace',
  welcomeSubtitle:
    'Ask anything and get fast, direct answers in a distraction-free obsidian workspace. Includes 2 complimentary trial prompts before Pro.',
  freeTrialLimit: 2,
  premiumPopupAfterPrompts: 5,
  telegramUrl: 'https://t.me/wormgpt_official',
  monthlyPlanName: '1 Month Subscription',
  monthlyPrice: 89,
  lifetimePlanName: 'Lifetime Access',
  lifetimePrice: 299,
  supportChatEnabled: true,
  supportChatName: 'Craxs',
  supportChatEta: '10–15 minutes',
  supportChatWelcome:
    'Share a few quick details below and our support team will respond shortly.',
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
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [cryptoModalOpen, setCryptoModalOpen] = useState(false);

  const publicSettings = session?.publicSettings ?? DEFAULT_PUBLIC_SETTINGS;
  const brandName = publicSettings.brandName || 'WormGPT';
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);
  const trialLimit = publicSettings.freeTrialLimit;
  const freeRemaining = session ? session.freeRemaining : trialLimit;
  const isPro = session?.subscriptionStatus === 'pro';
  const account = session?.account ?? null;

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
    document.title = `${brandName} — Ask Everything. Private, Direct AI.`;
  }, [brandName]);

  const openAuth = (mode: 'login' | 'signup') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleHeroPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = heroPrompt.trim();
    onLaunchChat(cleaned || undefined);
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#050507] text-[#FAFAFA] selection:bg-[#EF4444]/30 selection:text-[#FAFAFA]">
      {/* Deep Obsidian Cyber-Grid & Atmospheric Crimson Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #23232D 1px, transparent 1px), linear-gradient(to bottom, #23232D 1px, transparent 1px)',
            backgroundSize: '56px 56px',
            maskImage:
              'radial-gradient(ellipse 80% 55% at 50% 0%, #000 30%, transparent 100%)',
          }}
        />
        <div
          className="absolute -top-36 left-1/2 h-[380px] w-[min(780px,130vw)] -translate-x-1/2 rounded-full opacity-[0.22] blur-[120px]"
          style={{
            background: 'radial-gradient(circle, #EF4444 0%, #7F1D1D 38%, transparent 72%)',
          }}
        />
        <div
          className="absolute bottom-[-180px] right-[-120px] h-[360px] w-[360px] rounded-full opacity-[0.1] blur-[120px]"
          style={{
            background: 'radial-gradient(circle, #EF4444 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Sticky 3-Zone Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1A1A22] bg-[#050507]/90 backdrop-blur-xl">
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
            {account ? (
              <button
                type="button"
                onClick={() => onLaunchChat()}
                className="max-w-[180px] truncate text-sm font-medium text-[#10B981] transition-colors hover:text-[#34D399] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {account.email}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {!account && (
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="min-h-[38px] px-2 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] md:hidden whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={() => onLaunchChat()}
              className="inline-flex min-h-[38px] items-center gap-1.5 sm:gap-2 rounded-lg bg-[#EF4444] px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.35)] transition-colors hover:bg-[#DC2626] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Try Now</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-5 sm:mb-6 flex justify-center">
              <div className="rounded-2xl border border-[#24161A] bg-[#0B0B10]/90 px-4 py-2.5 shadow-[0_0_50px_rgba(239,68,68,0.18)]">
                <TptLogo size="lg" brandName={brandName} logoUrl={publicSettings.logoUrl} />
              </div>
            </div>

            <p className="font-mono text-[11px] sm:text-xs font-medium tracking-[0.14em] sm:tracking-[0.2em] text-[#EF4444]">
              {publicSettings.heroBadge}
            </p>

            <h1 className="font-display mt-3.5 sm:mt-4 bg-gradient-to-b from-white via-[#FAFAFA] to-[#A1A1AA] bg-clip-text text-[2.15rem] sm:text-6xl font-bold leading-[1.08] tracking-tight text-transparent text-balance">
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
                onClick={() => onLaunchChat()}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl bg-[#EF4444] px-6 py-3.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_36px_rgba(239,68,68,0.38)] transition-colors hover:bg-[#DC2626] whitespace-nowrap cursor-pointer"
              >
                <span>{publicSettings.heroCtaText}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>

              <a
                href={safeTelegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl border border-[#22222C] bg-[#0C0C11] px-6 py-3.5 text-sm font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#13131B] whitespace-nowrap"
              >
                <Send className="h-4 w-4 text-[#EF4444] shrink-0" />
                <span>Join Telegram</span>
              </a>
            </div>
          </div>

          {/* Interactive Obsidian Quick-Launch Workspace Box (No Coding Clutter) */}
          <div
            data-testid="hero-quick-launcher"
            className="mx-auto mt-10 sm:mt-14 max-w-3xl overflow-hidden rounded-2xl border border-[#22222C] bg-gradient-to-b from-[#101016] to-[#0A0A0F] shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
          >
            {/* Clean Non-Colliding Top Status Strip */}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[#1C1C24] bg-[#08080C] px-4 py-3 sm:px-5">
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
                <span aria-hidden="true" className="hidden sm:inline text-xs text-[#3F3F46]">·</span>
                <span className="hidden sm:inline text-xs text-[#71717A] whitespace-nowrap">Direct Engine</span>
              </div>

              <span
                data-testid="landing-trial-status"
                className="font-mono text-[11px] sm:text-xs font-medium text-[#10B981] whitespace-nowrap shrink-0 tabular-nums"
              >
                {isPro ? (
                  'Pro · Unlimited'
                ) : (
                  <>
                    <span className="sm:hidden">
                      Free Trial: {freeRemaining}/{trialLimit} Left
                    </span>
                    <span className="hidden sm:inline">
                      Free Trial: {freeRemaining}/{trialLimit} Prompt{trialLimit === 1 ? '' : 's'} Remaining
                    </span>
                  </>
                )}
              </span>
            </div>

            {/* Interactive Prompt Bar */}
            <div className="p-4 sm:p-6">
              <form onSubmit={handleHeroPromptSubmit} className="space-y-4">
                <div className="flex items-center gap-2 rounded-xl border border-[#24242F] bg-[#060609] p-2 pl-3.5 sm:pl-4 transition-colors focus-within:border-[#EF4444]/60">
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
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EF4444] text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.35)] transition-colors hover:bg-[#DC2626] cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>

                {/* Quick-Start Topic Triggers (Non-Coding) */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {HERO_QUICK_STARTERS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => onLaunchChat(item.prompt)}
                      className="group flex items-center justify-between gap-2 rounded-xl border border-[#1E1E27] bg-[#0C0C12] px-3.5 py-2.5 text-left transition-colors hover:border-[#EF4444]/40 hover:bg-[#12121A] cursor-pointer"
                    >
                      <span className="text-xs font-medium text-[#D4D4D8] group-hover:text-[#FAFAFA] truncate">
                        {item.label}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#52525B] transition-transform group-hover:translate-x-0.5 group-hover:text-[#EF4444]" />
                    </button>
                  ))}
                </div>
              </form>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#1A1A22] pt-3.5 text-xs text-[#71717A]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#10B981] shrink-0" />
                  <span>Private local sessions · No credit card required</span>
                </span>
                <button
                  type="button"
                  onClick={() => onLaunchChat()}
                  className="inline-flex items-center gap-1 font-semibold text-[#EF4444] transition-colors hover:text-[#F87171] whitespace-nowrap cursor-pointer"
                >
                  <span>Open Full Workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* FEATURE GRID (3 OBSIDIAN CARDS) */}
        <section id="features" className="border-t border-[#181820] py-16 sm:py-20">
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
                    className="group flex flex-col justify-between rounded-2xl border border-[#1E1E26] bg-gradient-to-b from-[#0E0E14] to-[#09090D] p-5 sm:p-6 transition-colors hover:border-[#EF4444]/40"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-[#71717A] tabular-nums">
                          {num}
                        </span>
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#22222C] bg-[#07070A] text-[#EF4444] transition-colors group-hover:border-[#EF4444]/40">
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
        <section id="pricing" className="border-t border-[#181820] py-16 sm:py-20">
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
              {/* Plan 1 */}
              <div className="flex flex-col justify-between rounded-2xl border border-[#1E1E26] bg-gradient-to-b from-[#0E0E14] to-[#09090D] p-5 sm:p-7">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#FAFAFA]">
                      {publicSettings.monthlyPlanName}
                    </h3>
                    <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#FAFAFA] tabular-nums whitespace-nowrap">
                      ${publicSettings.monthlyPrice}
                      <span className="text-xs sm:text-sm font-normal text-[#A1A1AA]">/mo</span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-[#A1A1AA]">
                    Unlimited prompts with standard & priority response speed and a personal license key.
                  </p>

                  <ul className="mt-6 space-y-3 border-t border-[#1C1C24] pt-6 text-sm text-[#D4D4D8]">
                    {[
                      'Unlimited streaming AI prompts for 30 days',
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
                    className="min-h-[44px] flex-1 rounded-xl border border-[#262632] bg-[#14141C] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] transition-colors hover:border-[#3A3A48] hover:bg-[#1B1B26] cursor-pointer whitespace-nowrap"
                  >
                    Pay with Crypto
                  </button>
                  <button
                    type="button"
                    onClick={() => onLaunchChat()}
                    className="min-h-[44px] rounded-xl border border-[#1E1E26] px-4 py-2.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Try Free First
                  </button>
                </div>
              </div>

              {/* Plan 2 (Featured Lifetime) */}
              <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#EF4444]/45 bg-gradient-to-b from-[#140B0E] via-[#0E0E14] to-[#09090D] p-5 sm:p-7 shadow-[0_0_50px_rgba(239,68,68,0.1)]">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#FAFAFA]">
                      {publicSettings.lifetimePlanName}
                    </h3>
                    <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#FAFAFA] tabular-nums whitespace-nowrap">
                      ${publicSettings.lifetimePrice}
                      <span className="text-xs sm:text-sm font-normal text-[#A1A1AA]"> once</span>
                    </div>
                  </div>
                  <p className="mt-2 text-sm text-[#A1A1AA]">
                    Full unlimited access, fastest routing, advanced models, and zero recurring billing.
                  </p>

                  <ul className="mt-6 space-y-3 border-t border-[#26191D] pt-6 text-sm text-[#D4D4D8]">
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
                    className="min-h-[44px] flex-1 rounded-xl bg-[#EF4444] px-4 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] cursor-pointer whitespace-nowrap"
                  >
                    Get Pro with Crypto
                  </button>
                  <button
                    type="button"
                    onClick={() => onLaunchChat()}
                    className="min-h-[44px] rounded-xl border border-[#262632] bg-[#0B0B10]/60 px-4 py-2.5 text-sm font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Try Now
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* COMPREHENSIVE FAQ ACCORDION */}
        <section id="faq" className="border-t border-[#181820] py-16 sm:py-20">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="text-center">
              <p className="font-mono text-xs text-[#EF4444]">FAQ</p>
              <h2 className="font-display mt-2 text-2xl sm:text-4xl font-semibold tracking-tight text-[#FAFAFA]">
                Frequently Asked Questions
              </h2>
            </div>

            <div className="mt-8 sm:mt-10 divide-y divide-[#1C1C24] overflow-hidden rounded-2xl border border-[#1E1E26] bg-[#0B0B10]">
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
                      className="flex min-h-[52px] w-full items-center justify-between gap-4 px-4 py-4 sm:px-6 sm:py-5 text-left transition-colors hover:bg-[#111118] cursor-pointer"
                    >
                      <span className="font-display text-sm sm:text-base font-semibold text-[#FAFAFA]">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#A1A1AA] transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#EF4444]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 sm:px-6 sm:pb-5 text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* BOTTOM CTA */}
        <section className="border-t border-[#181820] py-14 sm:py-16">
          <div className="mx-auto flex max-w-6xl flex-col items-start sm:items-center justify-between gap-5 px-4 sm:flex-row sm:px-6">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#FAFAFA]">
                Ready to test {brandName} directly?
              </h2>
              <p className="mt-1 text-sm text-[#A1A1AA]">
                Launch the chat workspace immediately and use your complimentary trial prompt.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onLaunchChat()}
              className="inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-6 py-3 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_28px_rgba(239,68,68,0.35)] transition-colors hover:bg-[#DC2626] whitespace-nowrap cursor-pointer"
            >
              <span>Launch {brandName}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      </main>

      {/* QUIET FOOTER (Extra bottom padding on mobile so Craxs widget never overlaps footer) */}
      <footer className="relative z-10 border-t border-[#181820] bg-[#040406] pt-10 pb-20 sm:py-10">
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
              onClick={() => onLaunchChat()}
              className="transition-colors hover:text-[#FAFAFA] cursor-pointer"
            >
              Try Now
            </button>
            <button
              type="button"
              onClick={() => (account ? onLaunchChat() : openAuth('login'))}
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
        suppressOpen={cryptoModalOpen || authModalOpen}
      />

      {/* User Auth Modal */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        brandName={brandName}
        logoUrl={publicSettings.logoUrl}
        deviceFingerprint={fingerprint}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={() => {
          if (fingerprint) fetchSession(fingerprint);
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
