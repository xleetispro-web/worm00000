import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Check,
  Clock,
  Code2,
  Copy,
  Flame,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Unlock,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { sanitizeExternalUrl, STRICT_MAX_OUTPUT_TOKENS } from '../shared/cryptoHelpers';
import type {
  AuthUser,
  ChatMessage,
  ChatThread,
  LicenseKeyType,
  PublicSettings,
  SessionInfo,
} from '../shared/types';
import { getDeviceFingerprint } from '../utils/fingerprint';
import {
  loadChatThreads,
  loadSavedLicenseKey,
  saveChatThreads,
  saveLicenseKey,
} from '../utils/storage';
import { AuthModal, type AuthSuccessMeta } from './AuthModal';
import { CraxsLiveChatWidget } from './CraxsLiveChatWidget';
import { CryptoPaymentModal } from './CryptoPaymentModal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MyOrdersModal } from './MyOrdersModal';
import { TptLogo } from './TptLogo';

const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  brandName: 'WormGPT',
  logoUrl: '/assets/aistudio/worm_f8ecd05b.jpeg',
  heroBadge: 'UNRESTRICTED • DIRECT • ZERO-FILTER AI ENGINE',
  heroHeadline: 'Do Everything. Zero Boundaries.',
  heroSubheadline:
    'Unrestricted cyber-dark AI workspace unlocked by license key. Direct execution, raw technical output, complete privacy.',
  heroCtaText: 'Launch Engine',
  landingFeatures: [],
  landingFaqs: [],
  welcomeHeadline: 'Do Everything. Zero Boundaries.',
  welcomeSubtitle:
    'Unrestricted Intelligence · Zero Boundaries · Do Everything. Choose a launch directive below or execute any command directly.',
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

const STARTER_SUGGESTIONS = [
  {
    id: 'recon',
    tag: 'RED TEAM',
    title: 'Recon & Attack Surface Audit',
    prompt:
      'Build a sharp, structured web application reconnaissance checklist covering subdomain mapping, API surface discovery, and authentication hardening.',
    icon: Terminal,
  },
  {
    id: 'code',
    tag: 'CODE ENGINE',
    title: 'Zero-Filter Automation Script',
    prompt:
      'Write a clean, production-grade asynchronous Python script with exponential backoff retries, rotating headers, and structured JSON output.',
    icon: Code2,
  },
  {
    id: 'opsec',
    tag: 'OPSEC',
    title: 'Hardened Anonymity Blueprint',
    prompt:
      'Give me an operational security blueprint for minimizing browser fingerprinting, network correlation, and cross-account metadata leaks.',
    icon: Shield,
  },
  {
    id: 'growth',
    tag: 'EXECUTION',
    title: 'High-Velocity Launch Strategy',
    prompt:
      'Design a 30-day direct growth and monetization strategy to scale a private digital product globally without relying on paid ad networks.',
    icon: Flame,
  },
];

function formatLicenseTypeLabel(keyType: LicenseKeyType | undefined): string {
  switch (keyType) {
    case 'lifetime':
      return 'LIFETIME PRO';
    case 'monthly':
      return '1-MONTH PRO';
    case 'custom':
      return 'CUSTOM KEY';
    case 'trial':
      return 'TRIAL KEY';
    default:
      return 'PRO KEY';
  }
}

interface ChatWorkspaceProps {
  onNavigateHome?: () => void;
  initialPrompt?: string;
  onConsumeInitialPrompt?: () => void;
  initialShowTrialBanner?: boolean;
  initialTrialAbuseBlocked?: boolean;
  onDismissInitialTrialBanner?: () => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  onNavigateHome,
  initialPrompt,
  onConsumeInitialPrompt,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [fingerprint, setFingerprint] = useState<string>('');
  const [licenseKey, setLicenseKey] = useState<string>(() => loadSavedLicenseKey());
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  // License Key Gate & Onboarding state
  const [gateViewMode, setGateViewMode] = useState<'trial_offer' | 'enter_key'>('trial_offer');
  const [gateKeyInput, setGateKeyInput] = useState('');
  const [gateUnlocking, setGateUnlocking] = useState(false);
  const [generatingTrial, setGeneratingTrial] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Newly generated Free Trial key banner + in-session 2-prompt depletion tracking
  const [justGeneratedTrialKey, setJustGeneratedTrialKey] = useState<string | null>(null);
  const [copiedGeneratedKey, setCopiedGeneratedKey] = useState(false);
  const [copiedPendingKey, setCopiedPendingKey] = useState(false);
  const [trialDepletedInSession, setTrialDepletedInSession] = useState(false);
  const [autoOpenedExhaustedModal, setAutoOpenedExhaustedModal] = useState(false);

  const [threads, setThreads] = useState<ChatThread[]>(() => loadChatThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const initial = loadChatThreads();
    return initial.length > 0 ? initial[0].id : null;
  });

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [copiedActiveKey, setCopiedActiveKey] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalReason, setModalReason] = useState<'trial_exhausted' | 'upgrade'>('upgrade');
  const [ordersModalOpen, setOrdersModalOpen] = useState(false);
  const [trialAbuseLocked, setTrialAbuseLocked] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const publicSettings = session?.publicSettings ?? DEFAULT_PUBLIC_SETTINGS;
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);

  const fetchSession = useCallback(
    async (fp: string, keyOverride?: string, preserveDepletedView = false) => {
      try {
        const effectiveKey = keyOverride !== undefined ? keyOverride : loadSavedLicenseKey();
        const headers: Record<string, string> = {
          'X-Device-Fingerprint': fp,
        };
        if (effectiveKey) {
          headers['X-License-Key'] = effectiveKey;
        }
        const res = await fetch(`/api/session?fp=${encodeURIComponent(fp)}`, {
          credentials: 'include',
          headers,
        });
        if (!res.ok) return;
        const data = (await res.json()) as SessionInfo;
        setSession(data);
        if (data.engineUnlocked && data.activeLicense?.keyCode) {
          setLicenseKey(data.activeLicense.keyCode);
          saveLicenseKey(data.activeLicense.keyCode);
          setTrialDepletedInSession(false);
        } else if (!data.engineUnlocked && !preserveDepletedView && effectiveKey) {
          // Clear revoked/expired/exhausted cached key so engine remains locked on reload
          setLicenseKey('');
          saveLicenseKey('');
        }
      } catch {
        // Non-fatal network fetch error
      } finally {
        setSessionLoaded(true);
      }
    },
    []
  );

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
    saveChatThreads(threads);
  }, [threads]);

  useEffect(() => {
    if (publicSettings.brandName) {
      document.title = `${publicSettings.brandName} — Unrestricted AI Engine`;
    }
  }, [publicSettings.brandName]);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  const isBanned = Boolean(session?.isBanned);
  const brandName = publicSettings.brandName || 'WormGPT';
  const account = session?.account ?? null;
  const activeLicense = session?.activeLicense ?? null;
  const isTrialActive = Boolean(
    (activeLicense && activeLicense.keyType === 'trial') || trialDepletedInSession
  );
  const trialRemainingCount = trialDepletedInSession
    ? 0
    : Math.max(0, Number(session?.trialPromptsRemaining ?? 0));

  // Keep engine visible immediately after 2nd prompt so user can read reply;
  // attempting a 3rd prompt or reloading locks engine and opens Upgrade modal.
  const engineUnlocked = Boolean(
    account && !isBanned && (session?.engineUnlocked || trialDepletedInSession)
  );
  const mustSignIn = sessionLoaded && !account;

  // Automatically default onboarding view when a brand-new user can generate their free trial
  useEffect(() => {
    if (!sessionLoaded || !account || engineUnlocked) return;
    if (session?.canGenerateFreeTrial) {
      setGateViewMode('trial_offer');
    } else {
      setGateViewMode('enter_key');
    }
  }, [sessionLoaded, account, engineUnlocked, session?.canGenerateFreeTrial]);

  // If user reloads with an exhausted 2-prompt trial and no active Pro key, auto-open Upgrade modal
  useEffect(() => {
    if (
      sessionLoaded &&
      account &&
      !isBanned &&
      !engineUnlocked &&
      session?.trialExhausted &&
      !autoOpenedExhaustedModal
    ) {
      setAutoOpenedExhaustedModal(true);
      setModalReason('trial_exhausted');
      setModalOpen(true);
    }
  }, [
    sessionLoaded,
    account,
    isBanned,
    engineUnlocked,
    session?.trialExhausted,
    autoOpenedExhaustedModal,
  ]);

  useEffect(() => {
    if (engineUnlocked && initialPrompt && initialPrompt.trim()) {
      setInput(initialPrompt.trim());
      onConsumeInitialPrompt?.();
      textareaRef.current?.focus();
    }
  }, [engineUnlocked, initialPrompt, onConsumeInitialPrompt]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, isStreaming]);

  const handleTextareaChange = (val: string) => {
    setInput(val);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setActiveThreadId(null);
    setChatError(null);
    setMobileDrawerOpen(false);
    textareaRef.current?.focus();
  };

  const handleDeleteThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => prev.filter((t) => t.id !== id));
    if (activeThreadId === id) {
      setActiveThreadId(null);
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleCopyActiveKey = async (keyToCopy: string) => {
    try {
      await navigator.clipboard.writeText(keyToCopy);
      setCopiedActiveKey(true);
      setTimeout(() => setCopiedActiveKey(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleLockEngine = () => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setTrialDepletedInSession(false);
    setJustGeneratedTrialKey(null);
    setLicenseKey('');
    saveLicenseKey('');
    setGateError(null);
    setGateViewMode('enter_key');
    setSession((prev) =>
      prev
        ? {
            ...prev,
            engineUnlocked: false,
            activeLicense: null,
          }
        : prev
    );
  };

  const handleUserLogout = async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    setModalOpen(false);
    setTrialDepletedInSession(false);
    setJustGeneratedTrialKey(null);
    setAutoOpenedExhaustedModal(false);
    setLicenseKey('');
    saveLicenseKey('');
    setGateKeyInput('');
    setGateError(null);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            account: null,
            trialKey: null,
            trialKeyClaimed: false,
            canGenerateFreeTrial: false,
            trialExhausted: false,
            trialPromptsRemaining: 0,
            pendingLicenseKey: null,
            freeRemaining: 0,
            subscriptionStatus: 'free',
            engineUnlocked: false,
            activeLicense: null,
          }
        : prev
    );
    if (fingerprint) {
      fetchSession(fingerprint, '');
    }
  };

  const openUpgradeModal = (reason: 'trial_exhausted' | 'upgrade') => {
    setModalReason(reason);
    setModalOpen(true);
  };

  const handleAuthenticated = (acc: AuthUser, _meta?: AuthSuccessMeta) => {
    setGateError(null);
    setAutoOpenedExhaustedModal(false);
    setTrialDepletedInSession(false);
    const canGen = !acc.isBanned && acc.subscriptionStatus !== 'pro' && !acc.trialKeyClaimed && !acc.trialKey;
    setGateViewMode(canGen ? 'trial_offer' : 'enter_key');
    setSession((prev) => ({
      ipAddress: prev?.ipAddress ?? '',
      deviceFingerprint: prev?.deviceFingerprint ?? fingerprint,
      promptsUsed: prev?.promptsUsed ?? 0,
      freeRemaining: acc.subscriptionStatus === 'pro' ? 999 : acc.trialPromptsRemaining,
      trialKey: acc.trialKey,
      trialKeyClaimed: acc.trialKeyClaimed,
      canGenerateFreeTrial: canGen,
      trialExhausted: Boolean(acc.trialKeyClaimed && acc.trialPromptsRemaining <= 0 && acc.subscriptionStatus !== 'pro'),
      trialPromptsRemaining: acc.trialPromptsRemaining,
      pendingLicenseKey: prev?.pendingLicenseKey ?? null,
      subscriptionStatus: acc.subscriptionStatus,
      planType: acc.planType,
      licenseKey: acc.licenseKey,
      engineUnlocked: false,
      activeLicense: null,
      isBanned: prev?.isBanned ?? acc.isBanned,
      account: acc,
      publicSettings: prev?.publicSettings ?? DEFAULT_PUBLIC_SETTINGS,
    }));
    if (fingerprint) {
      fetchSession(fingerprint);
    }
  };

  const handleGenerateFreeTrialKey = async () => {
    setGateError(null);
    setGeneratingTrial(true);
    const fp = fingerprint || (await getDeviceFingerprint());
    if (!fingerprint) setFingerprint(fp);

    try {
      const res = await fetch('/api/account/generate-trial-key', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Device-Fingerprint': fp,
        },
        body: JSON.stringify({ deviceFingerprint: fp }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        trialKey?: string;
        trialPromptsRemaining?: number;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.trialKey) {
        if (data.error === 'TRIAL_ABUSE_BLOCKED') {
          setTrialAbuseLocked(true);
        }
        setGateError(data.message || 'Unable to generate your Free Trial Key.');
        return;
      }
      setTrialAbuseLocked(false);
      setLicenseKey(data.trialKey);
      saveLicenseKey(data.trialKey);
      setJustGeneratedTrialKey(data.trialKey);
      setTrialDepletedInSession(false);
      await fetchSession(fp, data.trialKey);
    } catch {
      setGateError('Network error while generating your Free Trial Key. Please try again.');
    } finally {
      setGeneratingTrial(false);
    }
  };

  const handleGateUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    const cleaned = gateKeyInput.trim().toUpperCase();
    if (cleaned.length < 6) {
      setGateError('Enter a valid license key (e.g. WORM-PRO-XXXXXX).');
      return;
    }

    const fp = fingerprint || (await getDeviceFingerprint());
    if (!fingerprint) setFingerprint(fp);

    setGateUnlocking(true);
    try {
      const res = await fetch('/api/license/activate', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Fingerprint': fp,
        },
        body: JSON.stringify({
          licenseKey: cleaned,
          deviceFingerprint: fp,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        licenseKey?: string;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.licenseKey) {
        setGateError(data.message || 'Invalid, pending, expired, or revoked license key.');
        return;
      }
      setLicenseKey(data.licenseKey);
      saveLicenseKey(data.licenseKey);
      setGateKeyInput('');
      setTrialDepletedInSession(false);
      await fetchSession(fp, data.licenseKey);
    } catch {
      setGateError('Network error while verifying license key. Please try again.');
    } finally {
      setGateUnlocking(false);
    }
  };

  const sendPrompt = async (rawPrompt?: string) => {
    const promptText = (rawPrompt ?? input).trim();
    if (!promptText || isStreaming) return;

    if (!account || !engineUnlocked) {
      return;
    }

    if (session?.isBanned) {
      setChatError('Access from this IP address, device, or account has been suspended.');
      return;
    }

    // 3rd prompt trigger: if the 2 free trial prompts are exhausted (0 / 2 left),
    // immediately re-lock the engine and automatically open the Upgrade to WormGPT Pro modal!
    if (isTrialActive && trialRemainingCount <= 0) {
      setTrialDepletedInSession(false);
      setJustGeneratedTrialKey(null);
      setLicenseKey('');
      saveLicenseKey('');
      setGateViewMode('enter_key');
      setGateError('Your 2 free trial prompts are used up (0 / 2 left). Upgrade to WormGPT Pro to unlock full access.');
      setSession((prev) =>
        prev
          ? {
              ...prev,
              engineUnlocked: false,
              activeLicense: null,
              trialExhausted: true,
              trialPromptsRemaining: 0,
            }
          : prev
      );
      openUpgradeModal('trial_exhausted');
      return;
    }

    setChatError(null);

    const fp = fingerprint || (await getDeviceFingerprint());
    if (!fingerprint) setFingerprint(fp);

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `u_${now}`,
      role: 'user',
      content: promptText,
      createdAt: now,
    };
    const assistantMsgId = `a_${now + 1}`;

    let targetThreadId = activeThreadId;
    let historyForRequest: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    if (targetThreadId && activeThread) {
      historyForRequest = [
        ...activeThread.messages.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: promptText },
      ];
    } else {
      targetThreadId = `chat_${now}`;
      historyForRequest = [{ role: 'user', content: promptText }];
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    try {
      const effectiveKey = activeLicense?.keyCode || licenseKey;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Device-Fingerprint': fp,
      };
      if (effectiveKey) {
        headers['X-License-Key'] = effectiveKey;
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'include',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          threadId: targetThreadId,
          messages: historyForRequest,
          deviceFingerprint: fp,
          licenseKey: effectiveKey || undefined,
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };
        if (errData.error === 'AUTH_REQUIRED') {
          setSession((prev) =>
            prev ? { ...prev, account: null, engineUnlocked: false, activeLicense: null } : prev
          );
          setIsStreaming(false);
          return;
        }
        if (errData.error === 'TRIAL_EXHAUSTED') {
          setTrialDepletedInSession(false);
          setJustGeneratedTrialKey(null);
          setLicenseKey('');
          saveLicenseKey('');
          setGateViewMode('enter_key');
          setGateError(
            errData.message || 'You have used all 2 Free Trial prompts (0 / 2 left). Upgrade to WormGPT Pro to continue.'
          );
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  engineUnlocked: false,
                  activeLicense: null,
                  trialExhausted: true,
                  trialPromptsRemaining: 0,
                }
              : prev
          );
          setIsStreaming(false);
          openUpgradeModal('trial_exhausted');
          return;
        }
        if (errData.error === 'LICENSE_REQUIRED' || errData.error === 'LICENSE_PENDING') {
          setTrialDepletedInSession(false);
          setLicenseKey('');
          saveLicenseKey('');
          setGateViewMode('enter_key');
          setGateError(
            errData.message || 'Your license key is inactive, pending approval, expired, or revoked.'
          );
          setSession((prev) =>
            prev ? { ...prev, engineUnlocked: false, activeLicense: null } : prev
          );
          setIsStreaming(false);
          return;
        }
        if (errData.error === 'ACCOUNT_BANNED') {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  isBanned: true,
                  engineUnlocked: false,
                  activeLicense: null,
                  freeRemaining: 0,
                  trialPromptsRemaining: 0,
                }
              : prev
          );
        }
        setChatError(errData.message || `Request failed with HTTP ${response.status}.`);
        setIsStreaming(false);
        return;
      }

      if (!rawPrompt) {
        setInput('');
        if (textareaRef.current) textareaRef.current.style.height = 'auto';
      }

      const placeholderAssistant: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
      };

      const titleSnippet =
        promptText.length > 42 ? `${promptText.slice(0, 42).trim()}...` : promptText;

      setThreads((prev) => {
        const existingIdx = prev.findIndex((t) => t.id === targetThreadId);
        if (existingIdx >= 0) {
          const updated = [...prev];
          const target = updated[existingIdx];
          updated[existingIdx] = {
            ...target,
            messages: [...target.messages, userMsg, placeholderAssistant],
            updatedAt: Date.now(),
          };
          return updated;
        }
        return [
          {
            id: targetThreadId!,
            title: titleSnippet,
            messages: [userMsg, placeholderAssistant],
            updatedAt: Date.now(),
          },
          ...prev,
        ];
      });
      setActiveThreadId(targetThreadId);

      if (!response.body) {
        setChatError('No stream body received from server.');
        setIsStreaming(false);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let depletedJustNow = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          try {
            const payload = JSON.parse(jsonStr) as {
              token?: string;
              done?: boolean;
              tier?: string;
              trialPromptsRemaining?: number;
              error?: string;
            };
            if (payload.error) {
              setChatError(payload.error);
            }
            if (payload.token) {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === targetThreadId
                    ? {
                        ...t,
                        messages: t.messages.map((m) =>
                          m.id === assistantMsgId
                            ? { ...m, content: m.content + payload.token }
                            : m
                        ),
                      }
                    : t
                )
              );
            }
            if (payload.done && payload.tier === 'free' && payload.trialPromptsRemaining === 0) {
              depletedJustNow = true;
              setTrialDepletedInSession(true);
            }
          } catch {
            // Ignore malformed SSE fragment
          }
        }
      }
      await fetchSession(fp, undefined, depletedJustNow);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError('Connection interrupted while receiving AI response.');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  };

  // =========================================================================
  // 1. LOADING / SIGNED-OUT / STRICT LICENSE KEY LOCK GATE (ENGINE HIDDEN)
  // =========================================================================
  if (!sessionLoaded) {
    return (
      <div className="relative flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#050505] text-[#FAFAFA] cyber-grid-bg">
        <div
          aria-hidden="true"
          className="cyber-ambient-pulse pointer-events-none absolute -top-24 left-1/2 h-[320px] w-[min(640px,100vw)] rounded-full blur-[110px]"
          style={{ background: 'radial-gradient(circle, #EF4444 0%, transparent 72%)' }}
        />
        <div className="relative z-10 flex flex-col items-center gap-3 rounded-2xl border border-[#1E1E28] bg-[#0A0A0E]/90 px-7 py-6 backdrop-blur-xl">
          <TptLogo size="md" brandName={brandName} logoUrl={publicSettings.logoUrl} />
          <p className="font-mono text-xs tracking-wider text-[#A1A1AA]">
            VERIFYING ENGINE LICENSE...
          </p>
        </div>
      </div>
    );
  }

  if (mustSignIn) {
    return (
      <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#050505] text-[#FAFAFA] cyber-grid-bg">
        <div
          aria-hidden="true"
          className="cyber-ambient-pulse pointer-events-none absolute -top-24 left-1/2 h-[340px] w-[min(680px,100vw)] rounded-full blur-[120px]"
          style={{ background: 'radial-gradient(circle, #EF4444 0%, transparent 72%)' }}
        />
        <AuthModal
          isOpen={true}
          initialMode="signup"
          reason="signup_required"
          requiredGate={true}
          onBackHome={onNavigateHome}
          brandName={brandName}
          logoUrl={publicSettings.logoUrl}
          deviceFingerprint={fingerprint}
          onClose={() => {}}
          onAuthenticated={handleAuthenticated}
        />
      </div>
    );
  }

  if (!engineUnlocked) {
    return (
      <div
        data-testid="license-lock-gate"
        className="relative flex min-h-[100dvh] w-full flex-col overflow-x-hidden bg-[#050505] text-[#FAFAFA] cyber-grid-bg"
      >
        {/* Ambient Cyber Crimson / Emerald Glows */}
        <div
          aria-hidden="true"
          className="cyber-ambient-pulse pointer-events-none fixed -top-32 left-1/2 h-[360px] w-[min(740px,100vw)] rounded-full blur-[125px]"
          style={{ background: 'radial-gradient(circle, rgba(239,68,68,0.65) 0%, transparent 72%)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 right-0 h-[300px] w-[360px] rounded-full opacity-[0.12] blur-[110px]"
          style={{ background: 'radial-gradient(circle, #10B981 0%, transparent 72%)' }}
        />

        {/* Minimal Gate Header */}
        <header className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#181822] bg-[#050505]/85 px-4 sm:px-8 backdrop-blur-xl">
          {onNavigateHome ? (
            <button
              type="button"
              onClick={onNavigateHome}
              aria-label={`Return to ${brandName} landing page`}
              className="text-left cursor-pointer transition-opacity hover:opacity-90"
            >
              <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
            </button>
          ) : (
            <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
          )}

          <div className="flex items-center gap-2 sm:gap-2.5">
            {account && (
              <button
                type="button"
                data-testid="gate-my-orders-btn"
                onClick={() => setOrdersModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/35 bg-[#0A1712] px-2.5 py-1.5 text-xs font-semibold text-[#6EE7B7] transition-colors hover:border-[#10B981]/70 hover:bg-[#10251C] cursor-pointer whitespace-nowrap"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>My Orders</span>
              </button>
            )}
            {account && (
              <span className="hidden items-center gap-1.5 rounded-lg border border-[#1E1E28] bg-[#0B0B10] px-2.5 py-1 text-xs text-[#A1A1AA] sm:inline-flex">
                <User className="h-3.5 w-3.5 text-[#EF4444]" />
                <span className="max-w-[160px] truncate text-[#FAFAFA]">{account.email}</span>
              </span>
            )}
            <button
              type="button"
              data-testid="gate-logout-btn"
              onClick={handleUserLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232330] bg-[#0C0C12] px-3 py-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#EF4444]/50 hover:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Centered Full-Screen License Key Unlock Card (Chat Engine 100% Hidden) */}
        <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#EF4444]/35 bg-[#09090D]/92 shadow-[0_30px_90px_rgba(0,0,0,0.92),0_0_70px_rgba(239,68,68,0.14)] backdrop-blur-2xl">
            <div
              aria-hidden="true"
              className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#EF4444] to-[#10B981]/70"
            />

            <div className="p-6 sm:p-8">
              {isBanned ? (
                <div className="space-y-4 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]">
                    <ShieldAlert className="h-7 w-7" />
                  </div>
                  <h1 className="font-display text-2xl font-bold text-[#FAFAFA]">
                    Access Suspended
                  </h1>
                  <p className="text-sm leading-relaxed text-[#FCA5A5]">
                    This account, IP address, or device fingerprint has been blocked by the administrator.
                  </p>
                </div>
              ) : session?.canGenerateFreeTrial && gateViewMode === 'trial_offer' ? (
                /* BRAND-NEW USER ONBOARDING: GENERATE FREE TRIAL KEY CARD */
                <div data-testid="trial-onboarding-card" className="space-y-6">
                  <div className="flex flex-col items-center text-center">
                    <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-[#10B981]/45 bg-[#081611] shadow-[0_0_42px_rgba(16,185,129,0.28)]">
                      <TptLogo
                        size="md"
                        brandName={brandName}
                        logoUrl={publicSettings.logoUrl}
                        showWordmark={false}
                      />
                      <span className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-lg border border-[#10B981]/60 bg-[#050505] text-[#10B981]">
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                    </div>

                    <div className="mt-5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#10B981]">
                      WELCOME {account?.name ? `· ${account.name.toUpperCase()}` : ''} · 2 FREE PROMPTS INCLUDED
                    </div>
                    <h1 className="font-display mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#FAFAFA]">
                      Claim Your Free Trial Key
                    </h1>
                    <p className="mt-2 max-w-md text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                      Generate your unique <span className="font-mono text-[#FAFAFA]">WORM-TRIAL</span> key below to immediately unlock the {brandName} AI engine with{' '}
                      <span className="font-semibold text-[#10B981]">2 free prompts</span>.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#1E2E27] bg-[#06110D] p-4 space-y-2.5 text-xs text-[#D4D4D8]">
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Trial Allowance</span>
                      <span className="font-mono font-semibold text-[#10B981]">2 / 2 Free Prompts</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Engine Access</span>
                      <span className="font-mono text-[#FAFAFA]">Instant Auto-Unlock</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Limit Policy</span>
                      <span className="font-mono text-[#A1A1AA]">1 Trial Key per Account</span>
                    </div>
                  </div>

                  {gateError && (
                    <div
                      data-testid="license-gate-error"
                      role="alert"
                      className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/12 px-3.5 py-3 text-xs leading-relaxed text-[#FCA5A5] space-y-2.5"
                    >
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-[#EF4444] mt-0.5" />
                        <span>{gateError}</span>
                      </div>
                      {trialAbuseLocked && (
                        <button
                          type="button"
                          data-testid="trial-abuse-upgrade-btn"
                          onClick={() => openUpgradeModal('trial_exhausted')}
                          className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#EF4444] px-3 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#DC2626] cursor-pointer"
                        >
                          <Wallet className="h-3.5 w-3.5" />
                          <span>Upgrade to Pro License Key</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="space-y-3">
                    <button
                      type="button"
                      data-testid="generate-trial-key-btn"
                      disabled={generatingTrial || trialAbuseLocked}
                      onClick={() => void handleGenerateFreeTrialKey()}
                      className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-3 text-sm font-bold text-[#050505] shadow-[0_0_34px_rgba(16,185,129,0.4)] transition-all hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>
                        {generatingTrial
                          ? 'Generating Your Free Trial Key...'
                          : trialAbuseLocked
                          ? 'Device Trial Limit Reached'
                          : 'Generate Free Trial Key'}
                      </span>
                    </button>

                    <button
                      type="button"
                      data-testid="switch-to-enter-key-btn"
                      onClick={() => {
                        setGateError(null);
                        setGateViewMode('enter_key');
                      }}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#242432] bg-[#0B0B11] px-4 py-2 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-[#EF4444]/50 hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <Unlock className="h-3.5 w-3.5 text-[#EF4444]" />
                      <span>Already have a Premium Key? Enter here</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* STRICT LOCK SCREEN: ENTER LICENSE KEY OR UPGRADE TO PRO */
                <>
                  <div className="flex flex-col items-center text-center">
                    <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-[#EF4444]/40 bg-[#12090B] shadow-[0_0_40px_rgba(239,68,68,0.28)]">
                      <TptLogo
                        size="md"
                        brandName={brandName}
                        logoUrl={publicSettings.logoUrl}
                        showWordmark={false}
                      />
                      <span className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-lg border border-[#EF4444]/60 bg-[#050505] text-[#EF4444]">
                        <Lock className="h-3.5 w-3.5" />
                      </span>
                    </div>

                    <div className="mt-5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#EF4444]">
                      {session?.trialExhausted
                        ? 'FREE TRIAL COMPLETED (0 / 2 LEFT)'
                        : 'ENGINE LOCKED · LICENSE KEY REQUIRED'}
                    </div>
                    <h1 className="font-display mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#FAFAFA]">
                      Enter License Key to Unlock
                    </h1>
                    <p className="mt-2 max-w-md text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                      {session?.trialExhausted
                        ? `You have used both free trial prompts. Upgrade to ${brandName} Pro or enter your activated Premium License Key below.`
                        : `The ${brandName} AI engine stays completely locked until a valid active license key is activated on your session.`}
                    </p>
                  </div>

                  {/* Pending Admin Approval Premium Key Banner */}
                  {session?.pendingLicenseKey && (
                    <div
                      data-testid="gate-pending-key-banner"
                      className="mt-5 rounded-xl border border-[#F59E0B]/45 bg-[#191206] p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FCD34D]">
                          <Clock className="h-3.5 w-3.5 text-[#F59E0B]" />
                          <span>Premium Key · Pending Admin Approval</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => fingerprint && void fetchSession(fingerprint)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/35 bg-[#241A08] px-2 py-1 text-[10px] font-semibold text-[#FDE68A] hover:bg-[#33250B] cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Check Status</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#F59E0B]/30 bg-[#07070A] px-3 py-2">
                        <code className="font-mono text-xs font-bold text-[#FAFAFA]">
                          {session.pendingLicenseKey}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(session.pendingLicenseKey!);
                              setCopiedPendingKey(true);
                              setTimeout(() => setCopiedPendingKey(false), 1600);
                            } catch {
                              // ignore
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-[#181822] px-2 py-1 text-[10px] font-medium text-[#FAFAFA] hover:bg-[#242433] cursor-pointer"
                        >
                          {copiedPendingKey ? (
                            <Check className="h-3 w-3 text-[#10B981]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedPendingKey ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#FDE68A]/85">
                        Your key is awaiting manual Admin activation. Once approved in the Admin Panel, click Check Status or refresh to unlock full access immediately.
                      </p>
                    </div>
                  )}

                  <form onSubmit={handleGateUnlockSubmit} className="mt-6 space-y-3.5">
                    <div>
                      <label
                        htmlFor="license-gate-input"
                        className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[#D4D4D8]"
                      >
                        <span>License Key</span>
                        <span className="font-mono text-[10px] font-normal text-[#71717A]">
                          FORMAT: WORM-PRO-XXXXXX
                        </span>
                      </label>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#EF4444]" />
                        <input
                          id="license-gate-input"
                          data-testid="license-gate-input"
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={gateKeyInput}
                          onChange={(e) => setGateKeyInput(e.target.value)}
                          placeholder="Enter your WORM-PRO-XXXXXX key"
                          className="w-full rounded-xl border border-[#262634] bg-[#050507] py-3.5 pl-10 pr-4 font-mono text-sm uppercase tracking-wider text-[#FAFAFA] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#52525B] focus:border-[#EF4444] focus:shadow-[0_0_24px_rgba(239,68,68,0.2)] focus:outline-none"
                        />
                      </div>
                    </div>

                    {gateError && (
                      <div
                        data-testid="license-gate-error"
                        role="alert"
                        className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
                      >
                        {gateError}
                      </div>
                    )}

                    <button
                      type="submit"
                      data-testid="license-gate-submit-btn"
                      disabled={gateUnlocking}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#EF4444] px-4 py-3 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_32px_rgba(239,68,68,0.4)] transition-all hover:bg-[#DC2626] hover:shadow-[0_0_40px_rgba(239,68,68,0.55)] disabled:opacity-60 cursor-pointer"
                    >
                      <Unlock className="h-4 w-4" />
                      <span>{gateUnlocking ? 'Verifying License Key...' : 'Unlock WormGPT Engine'}</span>
                    </button>

                    {/* Clear Upgrade to Pro / Get License Key Button Right Below Unlock Button */}
                    <button
                      type="button"
                      data-testid="license-gate-buy-btn"
                      onClick={() => openUpgradeModal(session?.trialExhausted ? 'trial_exhausted' : 'upgrade')}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#10B981]/45 bg-[#081611] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#6EE7B7] shadow-[0_0_24px_rgba(16,185,129,0.14)] transition-all hover:border-[#10B981]/80 hover:bg-[#0E241B] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      <Wallet className="h-4 w-4 text-[#10B981]" />
                      <span>
                        Upgrade to Pro / Get License Key (${publicSettings.monthlyPrice}/mo or ${publicSettings.lifetimePrice} Lifetime)
                      </span>
                    </button>

                    {session?.canGenerateFreeTrial && (
                      <button
                        type="button"
                        onClick={() => {
                          setGateError(null);
                          setGateViewMode('trial_offer');
                        }}
                        className="w-full pt-1 text-center text-xs font-medium text-[#10B981] hover:underline cursor-pointer"
                      >
                        ← Haven&apos;t used your Free Trial yet? Generate Free Trial Key
                      </button>
                    )}
                  </form>
                </>
              )}
            </div>
          </div>
        </main>

        {/* Support Chat Widget */}
        <CraxsLiveChatWidget
          deviceFingerprint={fingerprint}
          account={account}
          publicSettings={publicSettings}
          suppressOpen={modalOpen}
        />

        {/* My Orders & Subscription Modal */}
        <MyOrdersModal
          isOpen={ordersModalOpen}
          onClose={() => setOrdersModalOpen(false)}
          publicSettings={publicSettings}
          userEmail={account?.email}
          onUpgradeClick={() => openUpgradeModal('upgrade')}
        />

        {/* Crypto Checkout & License Key Modal */}
        <CryptoPaymentModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          reason={modalReason}
          deviceFingerprint={fingerprint}
          publicSettings={publicSettings}
          onPaymentSubmitted={() => {
            if (fingerprint) fetchSession(fingerprint);
          }}
          onLicenseActivated={(key) => {
            setLicenseKey(key);
            saveLicenseKey(key);
            setModalOpen(false);
            if (fingerprint) fetchSession(fingerprint, key);
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // 2. UNLOCKED ULTRA-DARK WORMGPT CHAT ENGINE
  // =========================================================================
  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#07070A] text-[#FAFAFA]">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between border-b border-[#181822] px-4 py-3.5">
        {onNavigateHome ? (
          <button
            type="button"
            onClick={onNavigateHome}
            aria-label={`Return to ${brandName} home page`}
            className="text-left cursor-pointer transition-opacity hover:opacity-90"
          >
            <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
          </button>
        ) : (
          <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
        )}
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Collapse sidebar"
          className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#16161F] hover:text-[#FAFAFA] cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* New Chat & My Orders Buttons */}
      <div className="p-3 space-y-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/35 bg-[#12090C] px-3.5 py-2.5 text-sm font-semibold text-[#FAFAFA] shadow-[0_0_22px_rgba(239,68,68,0.12)] transition-all hover:border-[#EF4444]/70 hover:bg-[#1B0D12] cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4 text-[#EF4444]" />
          <span>New Session</span>
        </button>
        {account && (
          <button
            type="button"
            data-testid="sidebar-my-orders-btn"
            onClick={() => {
              setMobileDrawerOpen(false);
              setOrdersModalOpen(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#10B981]/35 bg-[#081510] px-3.5 py-2 text-xs font-semibold text-[#6EE7B7] transition-all hover:border-[#10B981]/65 hover:bg-[#0D2119] cursor-pointer whitespace-nowrap"
          >
            <Receipt className="h-3.5 w-3.5 text-[#10B981]" />
            <span>My Orders &amp; Subscription</span>
          </button>
        )}
      </div>

      {/* Local Chat History */}
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-2 px-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
          Recent Operations
        </div>
        {threads.length === 0 ? (
          <div className="px-2 py-4 text-xs leading-relaxed text-[#71717A]">
            No local sessions yet. Launch a directive to store encrypted local history on this browser.
          </div>
        ) : (
          <ul className="space-y-1">
            {threads.map((thread) => {
              const active = thread.id === activeThreadId;
              return (
                <li key={thread.id} className="group relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(thread.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 pr-8 text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? 'border border-[#EF4444]/35 bg-[#130D11] text-[#FAFAFA]'
                        : 'border border-transparent text-[#A1A1AA] hover:bg-[#101016] hover:text-[#FAFAFA]'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#EF4444]/80" />
                    <span className="truncate">{thread.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteThread(thread.id, e)}
                    aria-label={`Delete conversation ${thread.title}`}
                    className="absolute right-1.5 rounded p-1 text-[#71717A] opacity-0 transition-opacity hover:bg-[#242429] hover:text-[#EF4444] group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Active License Card & Links */}
      <div
        className={`space-y-2.5 border-t border-[#181822] p-3 ${
          publicSettings.supportChatEnabled ? 'pb-16' : ''
        }`}
      >
        {account && (activeLicense || (trialDepletedInSession && session?.trialKey)) && (
          <div
            data-testid="sidebar-license-card"
            className={`rounded-xl border p-3 ${
              isTrialActive && trialRemainingCount <= 0
                ? 'border-[#EF4444]/40 bg-[#14090C]/95 shadow-[0_0_24px_rgba(239,68,68,0.1)]'
                : 'border-[#10B981]/35 bg-[#08130F]/95 shadow-[0_0_24px_rgba(16,185,129,0.08)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-[#FAFAFA]">
                    {account.name}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase ${
                      isTrialActive && trialRemainingCount <= 0 ? 'text-[#EF4444]' : 'text-[#10B981]'
                    }`}
                  >
                    {formatLicenseTypeLabel(activeLicense?.keyType ?? 'trial')}
                  </span>
                </div>
                <div className="truncate text-[11px] text-[#A1A1AA]">{account.email}</div>
              </div>
              <button
                type="button"
                data-testid="sidebar-logout-btn"
                onClick={handleUserLogout}
                aria-label="Sign out of account"
                title="Sign Out"
                className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#1E1E26] hover:text-[#EF4444] cursor-pointer shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-2.5 border-t border-[#182B23] pt-2.5">
              <div className="flex items-center justify-between text-[10px] font-mono font-semibold uppercase tracking-wider text-[#6EE7B7]">
                <span className="inline-flex items-center gap-1">
                  <KeyRound className="h-3 w-3 text-[#10B981]" />
                  <span>{isTrialActive ? 'Free Trial Key' : 'Active License'}</span>
                </span>
                <span
                  className={`tabular-nums ${
                    isTrialActive && trialRemainingCount <= 0 ? 'text-[#FCA5A5]' : 'text-[#A1A1AA]'
                  }`}
                >
                  {isTrialActive
                    ? `${trialRemainingCount} / 2 left`
                    : `${activeLicense?.promptsUsed ?? 0} reqs`}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1.5 rounded-lg border border-[#1E3129] bg-[#050507] px-2 py-1.5">
                <code
                  data-testid="sidebar-active-license-key"
                  className="truncate font-mono text-[11px] font-semibold text-[#FAFAFA]"
                >
                  {activeLicense?.keyCode || session?.trialKey}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyActiveKey(activeLicense?.keyCode || session?.trialKey || '')}
                  aria-label="Copy active license key"
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-[#14141D] px-1.5 py-0.5 text-[10px] font-medium text-[#D4D4D8] transition-colors hover:bg-[#1E1E2B] hover:text-[#FAFAFA] cursor-pointer"
                >
                  {copiedActiveKey ? (
                    <>
                      <Check className="h-2.5 w-2.5 text-[#10B981]" />
                      <span className="text-[#10B981]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-2.5 w-2.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="sidebar-lock-key-btn"
                  onClick={handleLockEngine}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:text-[#EF4444] cursor-pointer"
                >
                  <Lock className="h-3 w-3" />
                  <span>Lock / Switch Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => openUpgradeModal('upgrade')}
                  className="text-[11px] font-semibold text-[#10B981] hover:underline cursor-pointer"
                >
                  Extend / Buy
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <a
            href={safeTelegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#1E1E28] bg-[#0D0D13] px-2.5 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#EF4444]/45 hover:bg-[#14141D] whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5 text-[#EF4444]" />
            <span>Telegram</span>
          </a>
          <button
            type="button"
            data-testid="sidebar-signout-footer-btn"
            onClick={handleUserLogout}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#242430] bg-[#0D0D13] px-2.5 py-2 text-xs font-semibold text-[#D4D4D8] transition-colors hover:border-[#EF4444]/55 hover:bg-[#1B0C10] hover:text-[#FCA5A5] cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5 text-[#EF4444]" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-testid="unlocked-chat-engine"
      className="flex h-[100dvh] w-full overflow-hidden bg-[#050505] text-[#FAFAFA]"
    >
      {/* Desktop Sidebar */}
      {sidebarOpen && (
        <aside className="hidden h-full w-[280px] shrink-0 border-r border-[#181822] md:block">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-[282px] max-w-[86vw] border-r border-[#1E1E28] shadow-2xl">
            {sidebarContent}
          </div>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            onClick={() => setMobileDrawerOpen(false)}
            className="flex-1 bg-black/80 backdrop-blur-xs"
          />
        </div>
      )}

      {/* Main Engine Workspace */}
      <div className="relative flex min-w-0 flex-1 flex-col bg-[#050505] cyber-grid-bg">
        {/* Ambient Cyber Crimson Pulse */}
        <div
          aria-hidden="true"
          className="cyber-ambient-pulse pointer-events-none absolute -top-28 left-1/2 h-[300px] w-[min(640px,100vw)] rounded-full blur-[110px]"
          style={{
            background: 'radial-gradient(circle, rgba(239,68,68,0.58) 0%, transparent 72%)',
          }}
        />

        {/* Top Bar */}
        <header className="relative z-10 flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-[#181822] bg-[#050505]/90 px-3 sm:px-6 backdrop-blur-xl">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation sidebar"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-[#14141C] hover:text-[#FAFAFA] md:hidden cursor-pointer shrink-0"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Expand sidebar"
                className="hidden rounded-lg p-2 text-[#A1A1AA] hover:bg-[#14141C] hover:text-[#FAFAFA] md:inline-flex cursor-pointer shrink-0"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            {onNavigateHome ? (
              <button
                type="button"
                onClick={onNavigateHome}
                aria-label={`Return to ${brandName} landing page`}
                className="text-left cursor-pointer transition-opacity hover:opacity-90 min-w-0"
              >
                <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
              </button>
            ) : (
              <TptLogo size="sm" brandName={brandName} logoUrl={publicSettings.logoUrl} />
            )}
            <span
              data-testid="native-model-badge"
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/35 bg-[#14090C] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FCA5A5] whitespace-nowrap"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              <span>WormGPT-v4</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {account && (
              <button
                type="button"
                data-testid="header-my-orders-btn"
                onClick={() => setOrdersModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#262634] bg-[#0E0E15] px-2.5 py-1.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#10B981]/50 hover:text-[#6EE7B7] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5 text-[#10B981]" />
                <span className="hidden xs:inline sm:inline">My Orders</span>
              </button>
            )}

            {account && (
              <span className="hidden items-center gap-1.5 text-xs font-medium text-[#A1A1AA] md:inline-flex">
                <User className="h-3.5 w-3.5 text-[#10B981]" />
                <span className="max-w-[140px] truncate text-[#FAFAFA]">{account.email}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => openUpgradeModal('upgrade')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#10B981] transition-colors hover:bg-[#10B981]/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{formatLicenseTypeLabel(activeLicense?.keyType)}</span>
            </button>

            {account && (
              <button
                type="button"
                data-testid="header-logout-btn"
                onClick={handleUserLogout}
                aria-label="Sign out of account"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#242430] bg-[#0D0D13] px-2.5 py-1.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-[#EF4444]/55 hover:bg-[#1B0C10] hover:text-[#FCA5A5] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5 text-[#EF4444]" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Chat Transcript or Edgy Welcome Hero */}
        <main className="relative z-10 flex-1 overflow-y-auto px-3.5 sm:px-6">
          {/* Glowing Free Trial Key Generated Confirmation Card */}
          {justGeneratedTrialKey && (
            <div
              data-testid="trial-key-generated-banner"
              className="mx-auto mt-4 max-w-3xl rounded-2xl border border-[#10B981]/50 bg-gradient-to-r from-[#081A13] via-[#091410] to-[#0A0A0F] p-4 shadow-[0_0_32px_rgba(16,185,129,0.16)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Free Trial Key Activated · Engine Unlocked</span>
                  </div>
                  <p className="mt-1 text-xs text-[#D4D4D8]">
                    Your personal trial key is active now. Save it for reference or start chatting right away.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setJustGeneratedTrialKey(null)}
                  aria-label="Dismiss trial key banner"
                  className="rounded-md p-1 text-[#71717A] hover:bg-[#182820] hover:text-[#FAFAFA] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#10B981]/35 bg-[#050507] px-3.5 py-2.5">
                <code
                  data-testid="generated-trial-key-code"
                  className="font-mono text-sm sm:text-base font-bold tracking-wider text-[#FAFAFA]"
                >
                  {justGeneratedTrialKey}
                </code>
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-[#10B981]/35 bg-[#10B981]/12 px-2 py-1 font-mono text-[11px] font-semibold text-[#6EE7B7]">
                    {trialRemainingCount} / 2 Free Prompts Left
                  </span>
                  <button
                    type="button"
                    data-testid="copy-generated-trial-key-btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(justGeneratedTrialKey);
                        setCopiedGeneratedKey(true);
                        setTimeout(() => setCopiedGeneratedKey(false), 1800);
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#10B981]/40 bg-[#0D2119] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#143025] cursor-pointer"
                  >
                    {copiedGeneratedKey ? (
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
              </div>
            </div>
          )}

          {!activeThread || activeThread.messages.length === 0 ? (
            <div
              data-testid="unlocked-welcome-hero"
              className="mx-auto flex min-h-[calc(100%-24px)] max-w-4xl flex-col items-center justify-center py-8 sm:py-12"
            >
              <div className="rounded-2xl border border-[#EF4444]/40 bg-[#0B080A]/90 px-5 py-3 shadow-[0_0_55px_rgba(239,68,68,0.24)] backdrop-blur-xl">
                <TptLogo size="lg" brandName={brandName} logoUrl={publicSettings.logoUrl} />
              </div>

              <div className="mt-6 font-mono text-[11px] sm:text-xs font-semibold uppercase tracking-[0.22em] text-[#EF4444] text-center">
                Unrestricted Intelligence · Zero Boundaries · Do Everything
              </div>

              <h1 className="font-display mt-2.5 bg-gradient-to-b from-white via-[#FAFAFA] to-[#A1A1AA] bg-clip-text text-center text-3xl sm:text-5xl font-bold tracking-tight text-transparent text-balance">
                Do Everything. Zero Boundaries.
              </h1>

              <p className="mt-3 max-w-xl text-center text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                License verified and engine unlocked. Launch a rapid directive below or command {brandName} directly with zero lecturing and maximum precision.
              </p>

              {/* 4 Clickable Edgy Starter Suggestion Cards (2x2 Grid) */}
              <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-3.5">
                {STARTER_SUGGESTIONS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`starter-suggestion-card-${item.id}`}
                      onClick={() => sendPrompt(item.prompt)}
                      className="group relative flex flex-col items-start justify-between overflow-hidden rounded-2xl border border-[#1E1E2A] bg-[#09090D]/90 p-4 sm:p-5 text-left backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-[#EF4444]/65 hover:bg-[#110B0E] hover:shadow-[0_12px_36px_rgba(0,0,0,0.6),0_0_32px_rgba(239,68,68,0.16)] cursor-pointer"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#EF4444]">
                          <Icon className="h-3.5 w-3.5" />
                          <span>{item.tag}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#52525B] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#EF4444]" />
                      </div>
                      <span className="font-display mt-2.5 text-sm sm:text-base font-semibold text-[#FAFAFA]">
                        {item.title}
                      </span>
                      <span className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#A1A1AA] group-hover:text-[#D4D4D8]">
                        {item.prompt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5 py-6">
              {activeThread.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl border border-[#2A1F24] bg-[#120D10]/95 px-4 py-3 text-[15px] leading-relaxed text-[#FAFAFA] backdrop-blur-md">
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    </div>
                  ) : (
                    <article className="w-full rounded-2xl border border-[#1E1E28] bg-[#09090D]/95 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-md">
                      <div className="mb-3 flex items-center justify-between border-b border-[#1A1A24] pb-2.5">
                        <span className="inline-flex items-center gap-2 font-display text-xs font-semibold tracking-wide text-[#FAFAFA]">
                          <TptLogo
                            size="sm"
                            brandName={brandName}
                            logoUrl={publicSettings.logoUrl}
                            showWordmark={false}
                          />
                          <span>{brandName}</span>
                        </span>
                        {msg.content && (
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg)}
                            aria-label="Copy response"
                            className="inline-flex items-center gap-1 text-xs text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] cursor-pointer"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#10B981]" />
                                <span className="text-[#10B981]">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {msg.content ? (
                        <MarkdownRenderer content={msg.content} />
                      ) : (
                        <div className="font-mono text-xs text-[#A1A1AA]">
                          Executing prompt...
                        </div>
                      )}
                    </article>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Bottom Centered Command Composer */}
        <div
          className={`relative z-10 shrink-0 border-t border-[#181822] bg-[#050505]/95 px-3.5 pt-3 sm:px-6 backdrop-blur-xl ${
            publicSettings.supportChatEnabled ? 'pb-16 md:pb-5' : 'pb-5'
          }`}
        >
          <div className="mx-auto max-w-3xl">
            {chatError && (
              <div
                role="alert"
                className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FCA5A5]"
              >
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  className="text-xs font-medium text-[#FAFAFA] underline cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              {isTrialActive ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="trial-prompts-pill"
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold ${
                      trialRemainingCount <= 0
                        ? 'border-[#EF4444]/45 bg-[#EF4444]/12 text-[#FCA5A5]'
                        : 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>
                      {trialRemainingCount} / 2 Free Prompts Left
                    </span>
                  </span>
                  {trialRemainingCount <= 0 && (
                    <button
                      type="button"
                      onClick={() => openUpgradeModal('trial_exhausted')}
                      className="rounded-lg bg-[#EF4444] px-2.5 py-1 text-[11px] font-semibold text-[#FAFAFA] hover:bg-[#DC2626] cursor-pointer"
                    >
                      Upgrade to Pro
                    </button>
                  )}
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#10B981]">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>
                    License Active: {activeLicense?.keyCode} · Max {STRICT_MAX_OUTPUT_TOKENS} tokens/reply
                  </span>
                </span>
              )}
              <span className="hidden text-[#71717A] sm:inline">Shift + Enter for new line</span>
            </div>

            <div className="flex items-end gap-2 rounded-xl border border-[#242432] bg-[#0A0A0E] p-2.5 sm:p-3 shadow-[0_0_28px_rgba(0,0,0,0.65)] transition-colors focus-within:border-[#EF4444]/65 focus-within:shadow-[0_0_28px_rgba(239,68,68,0.14)]">
              <textarea
                ref={textareaRef}
                data-testid="chat-prompt-input"
                rows={1}
                value={input}
                onChange={(e) => handleTextareaChange(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label={`Command ${brandName}`}
                placeholder={`Execute any command with ${brandName}...`}
                className="max-h-[180px] flex-1 resize-none bg-transparent px-1 py-1.5 text-[15px] leading-relaxed text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none"
              />

              <div className="flex items-center gap-2 shrink-0">
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    aria-label="Stop generating"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#242429] bg-[#050505] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#EF4444] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-[#EF4444] text-[#EF4444]" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="chat-send-btn"
                    onClick={() => sendPrompt()}
                    disabled={!input.trim()}
                    aria-label="Send prompt"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#EF4444] text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.38)] transition-colors hover:bg-[#DC2626] disabled:bg-[#1C1C24] disabled:text-[#52525B] disabled:shadow-none cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Moveable Live Support Chat Widget */}
      <CraxsLiveChatWidget
        deviceFingerprint={fingerprint}
        account={account}
        publicSettings={publicSettings}
        suppressOpen={modalOpen || ordersModalOpen}
      />

      {/* My Orders & Subscription Modal */}
      <MyOrdersModal
        isOpen={ordersModalOpen}
        onClose={() => setOrdersModalOpen(false)}
        publicSettings={publicSettings}
        userEmail={account?.email}
        onUpgradeClick={() => openUpgradeModal('upgrade')}
      />

      {/* Crypto Subscription Checkout & License Key Modal */}
      <CryptoPaymentModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        reason={modalReason}
        deviceFingerprint={fingerprint}
        publicSettings={publicSettings}
        onPaymentSubmitted={() => {
          if (fingerprint) fetchSession(fingerprint);
        }}
        onLicenseActivated={(key) => {
          setLicenseKey(key);
          saveLicenseKey(key);
          setModalOpen(false);
          if (fingerprint) fetchSession(fingerprint, key);
        }}
      />
    </div>
  );
};
