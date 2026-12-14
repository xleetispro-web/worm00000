import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  LogIn,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import {
  getPlanLabel,
  sanitizeExternalUrl,
  shouldAutoOpenPremiumPopup,
} from '../shared/cryptoHelpers';
import type { ChatMessage, ChatThread, PublicSettings, SessionInfo } from '../shared/types';
import { getDeviceFingerprint } from '../utils/fingerprint';
import {
  loadChatThreads,
  loadSavedLicenseKey,
  saveChatThreads,
  saveLicenseKey,
} from '../utils/storage';
import { AuthModal } from './AuthModal';
import { CraxsLiveChatWidget } from './CraxsLiveChatWidget';
import { CryptoPaymentModal } from './CryptoPaymentModal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { TptLogo } from './TptLogo';

const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  brandName: 'WormGPT',
  logoUrl: '/assets/aistudio/worm_f8ecd05b.jpeg',
  heroBadge: 'PRIVATE • DIRECT • ZERO-FILTER AI ENGINE',
  heroHeadline: 'Ask Everything. Do Whatever You Want.',
  heroSubheadline:
    'Experience raw, direct AI intelligence with zero lecturing, instant answers, and complete privacy. Test 2 free prompts immediately—no credit card required.',
  heroCtaText: 'Try Now — 2 Free Prompts',
  landingFeatures: [],
  landingFaqs: [],
  welcomeHeadline: 'Private, direct AI workspace',
  welcomeSubtitle:
    'Ask technical questions, draft architectures, or generate code with zero clutter. Includes 2 complimentary trial prompts before Pro.',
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

const QUICK_PROMPTS = [
  {
    title: 'Strategy & Growth',
    prompt: 'Give me a sharp, step-by-step growth plan to launch and scale a private online product without paid ads.',
  },
  {
    title: 'Privacy & OPSEC Brief',
    prompt: 'Explain the top practical steps for reducing browser fingerprinting, account correlation, and online tracking.',
  },
  {
    title: 'Crypto Security Audit',
    prompt: 'Compare cold-storage wallet setups and list the 5 most critical security mistakes users make during transfers.',
  },
];

interface ChatWorkspaceProps {
  onNavigateHome?: () => void;
  initialPrompt?: string;
  onConsumeInitialPrompt?: () => void;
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

  const [threads, setThreads] = useState<ChatThread[]>(() => loadChatThreads());
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    const initial = loadChatThreads();
    return initial.length > 0 ? initial[0].id : null;
  });

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalReason, setModalReason] = useState<'trial_exhausted' | 'upgrade'>('upgrade');

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [authModalReason, setAuthModalReason] = useState<'default' | 'trial_exhausted'>('default');
  const [pendingUpgradeAfterAuth, setPendingUpgradeAfterAuth] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const autoUpgradeTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    return () => {
      if (autoUpgradeTimerRef.current) {
        window.clearTimeout(autoUpgradeTimerRef.current);
      }
    };
  }, []);

  const publicSettings = session?.publicSettings ?? DEFAULT_PUBLIC_SETTINGS;
  const safeTelegramUrl = sanitizeExternalUrl(publicSettings.telegramUrl);

  const fetchSession = useCallback(async (fp: string, keyOverride?: string) => {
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
      if (data.licenseKey) {
        setLicenseKey(data.licenseKey);
        saveLicenseKey(data.licenseKey);
      }
    } catch {
      // Non-fatal network fetch error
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
    saveChatThreads(threads);
  }, [threads]);

  useEffect(() => {
    if (publicSettings.brandName) {
      document.title = `${publicSettings.brandName} — Private AI Chat`;
    }
  }, [publicSettings.brandName]);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setInput(initialPrompt.trim());
      onConsumeInitialPrompt?.();
      textareaRef.current?.focus();
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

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

  const handleUserLogout = async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (fingerprint) {
      fetchSession(fingerprint);
    }
  };

  const openUpgradeModal = (reason: 'trial_exhausted' | 'upgrade') => {
    setModalReason(reason);
    setModalOpen(true);
  };

  const openAuthModal = (
    mode: 'login' | 'signup',
    reason: 'default' | 'trial_exhausted' = 'default',
    upgradeAfter = false
  ) => {
    setAuthModalMode(mode);
    setAuthModalReason(reason);
    setPendingUpgradeAfterAuth(upgradeAfter);
    setAuthModalOpen(true);
    setMobileDrawerOpen(false);
  };

  const sendPrompt = async (rawPrompt?: string) => {
    const promptText = (rawPrompt ?? input).trim();
    if (!promptText || isStreaming) return;

    setChatError(null);

    const fp = fingerprint || (await getDeviceFingerprint());
    if (!fingerprint) setFingerprint(fp);

    if (session?.isBanned) {
      setChatError('Access from this IP address, device, or account has been suspended.');
      return;
    }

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
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Device-Fingerprint': fp,
      };
      if (licenseKey) {
        headers['X-License-Key'] = licenseKey;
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
          licenseKey: licenseKey || undefined,
        }),
      });

      if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };
        if (errData.error === 'TRIAL_EXHAUSTED') {
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  freeRemaining: 0,
                  promptsUsed: Math.max(publicSettings.freeTrialLimit, prev.promptsUsed),
                }
              : prev
          );
          openUpgradeModal('trial_exhausted');
          setIsStreaming(false);
          return;
        }
        if (errData.error === 'ACCOUNT_BANNED') {
          setSession((prev) => (prev ? { ...prev, isBanned: true, freeRemaining: 0 } : prev));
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

      const isCurrentlyPro = session?.subscriptionStatus === 'pro';
      const nextPromptsUsed = (session?.promptsUsed ?? 0) + 1;

      setSession((prev) =>
        prev && prev.subscriptionStatus !== 'pro'
          ? {
              ...prev,
              promptsUsed: prev.promptsUsed + 1,
              freeRemaining: Math.max(0, prev.freeRemaining - 1),
            }
          : prev
      );

      if (!response.body) {
        setChatError('No stream body received from server.');
        setIsStreaming(false);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamHadError = false;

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
              error?: string;
            };
            if (payload.error) {
              streamHadError = true;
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
          } catch {
            // Ignore malformed SSE fragment
          }
        }
      }

      if (
        !streamHadError &&
        shouldAutoOpenPremiumPopup({
          promptsUsed: nextPromptsUsed,
          freeTrialLimit: publicSettings.freeTrialLimit,
          premiumPopupAfterPrompts: publicSettings.premiumPopupAfterPrompts,
          isPro: isCurrentlyPro,
        })
      ) {
        if (autoUpgradeTimerRef.current) {
          window.clearTimeout(autoUpgradeTimerRef.current);
        }
        autoUpgradeTimerRef.current = window.setTimeout(() => {
          openUpgradeModal('trial_exhausted');
        }, 1200);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError('Connection interrupted while receiving AI response.');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      fetchSession(fp);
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

  const isPro = session?.subscriptionStatus === 'pro';
  const isPending = session?.subscriptionStatus === 'pending';
  const isBanned = Boolean(session?.isBanned);
  const trialLimit = publicSettings.freeTrialLimit;
  const freeRemaining = session ? session.freeRemaining : trialLimit;
  const brandName = publicSettings.brandName || 'WormGPT';
  const account = session?.account ?? null;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#08080C] text-[#FAFAFA]">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between border-b border-[#1A1A22] px-4 py-3.5">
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
          className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#1A1A1F] hover:text-[#FAFAFA] cursor-pointer"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* New Chat Button */}
      <div className="p-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#242429] bg-[#141417] px-3.5 py-2.5 text-sm font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] hover:bg-[#1C1C21] cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4 text-[#EF4444]" />
          <span>New Chat</span>
        </button>
      </div>

      {/* Local Chat History */}
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-2 px-2 text-xs font-medium text-[#71717A]">Recent Conversations</div>
        {threads.length === 0 ? (
          <div className="px-2 py-4 text-xs leading-relaxed text-[#71717A]">
            No local conversations yet. Start a prompt to save history on this device.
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
                        ? 'bg-[#1A1A1F] text-[#FAFAFA]'
                        : 'text-[#A1A1AA] hover:bg-[#141417] hover:text-[#FAFAFA]'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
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

      {/* Bottom Actions: Account, Join Telegram, Upgrade Card */}
      <div
        className={`space-y-2.5 border-t border-[#242429] p-3 ${
          publicSettings.supportChatEnabled ? 'pb-16' : ''
        }`}
      >
        {account ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#242429] bg-[#141417] px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-[#FAFAFA]">
                  {account.name}
                </span>
                <span
                  className={`font-mono text-[10px] font-semibold uppercase ${
                    isPro ? 'text-[#10B981]' : 'text-[#A1A1AA]'
                  }`}
                >
                  {isPro ? 'PRO' : 'FREE'}
                </span>
              </div>
              <div className="truncate text-[11px] text-[#A1A1AA]">{account.email}</div>
            </div>
            <button
              type="button"
              onClick={handleUserLogout}
              aria-label="Sign out of account"
              title="Sign Out"
              className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#1E1E24] hover:text-[#EF4444] cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] hover:bg-[#1C1C21] whitespace-nowrap cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5 text-[#A1A1AA]" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => openAuthModal('signup')}
              className="flex items-center justify-center rounded-lg border border-[#242429] bg-[#141417] px-2.5 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] hover:bg-[#1C1C21] whitespace-nowrap cursor-pointer"
            >
              Sign Up
            </button>
          </div>
        )}

        <a
          href={safeTelegramUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#242429] bg-[#141417] px-3 py-2 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A44] hover:bg-[#1C1C21] whitespace-nowrap"
        >
          <Send className="h-3.5 w-3.5 text-[#EF4444]" />
          <span>Join Telegram</span>
        </a>

        {isPro ? (
          <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#10B981]">
                Pro Active · {getPlanLabel(session?.planType || 'monthly')}
              </span>
              <Sparkles className="h-3.5 w-3.5 text-[#10B981]" />
            </div>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">
              Unlimited prompts unlocked on this device.
            </p>
            {licenseKey && (
              <div className="mt-2 truncate rounded bg-[#09090B]/70 px-2 py-1 font-mono text-[11px] text-[#FAFAFA]">
                {licenseKey}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-[#242429] bg-[#141417] p-3.5">
            <div className="font-display text-sm font-semibold text-[#FAFAFA]">Upgrade to Pro</div>
            <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">
              {publicSettings.monthlyPlanName}{' '}
              <span className="font-mono text-[#FAFAFA] tabular-nums">${publicSettings.monthlyPrice}</span> or{' '}
              {publicSettings.lifetimePlanName}{' '}
              <span className="font-mono text-[#FAFAFA] tabular-nums">${publicSettings.lifetimePrice}</span>.
            </p>
            <button
              type="button"
              onClick={() => openUpgradeModal('upgrade')}
              className="mt-3 w-full rounded-md bg-[#EF4444] px-3 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] cursor-pointer whitespace-nowrap"
            >
              Upgrade to Pro
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#050507] text-[#FAFAFA]">
      {/* Desktop Sidebar */}
      {sidebarOpen && (
        <aside className="hidden h-full w-[264px] shrink-0 border-r border-[#1A1A22] md:block">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="w-[272px] max-w-[84vw] border-r border-[#1E1E26] shadow-2xl">
            {sidebarContent}
          </div>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            onClick={() => setMobileDrawerOpen(false)}
            className="flex-1 bg-black/75 backdrop-blur-xs"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Subtle Crimson Ambient Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 left-1/2 h-[260px] w-[min(560px,100vw)] -translate-x-1/2 rounded-full opacity-[0.14] blur-[100px]"
          style={{
            background: 'radial-gradient(circle, #EF4444 0%, transparent 70%)',
          }}
        />

        {/* Top Bar (No Admin link exposed in user UI) */}
        <header className="relative z-10 flex h-14 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-[#1A1A22] bg-[#050507]/90 px-3 sm:px-6 backdrop-blur-md">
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
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {account ? (
              <span className="hidden items-center gap-1.5 text-xs font-medium text-[#A1A1AA] sm:inline-flex">
                <User className="h-3.5 w-3.5 text-[#FAFAFA]" />
                <span className="max-w-[140px] truncate text-[#FAFAFA]">{account.name}</span>
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="px-1.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#FAFAFA] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => openAuthModal('signup')}
                  className="hidden rounded-lg border border-[#22222C] bg-[#0E0E14] px-3 py-1.5 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A48] sm:inline-flex whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign Up
                </button>
              </>
            )}

            {isPro ? (
              <button
                type="button"
                onClick={() => openUpgradeModal('upgrade')}
                title="View Pro status, order tracker & license key"
                className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 px-2.5 py-1 font-mono text-xs font-medium text-[#10B981] transition-colors hover:bg-[#10B981]/20 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Pro Active
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openUpgradeModal('upgrade')}
                className="rounded-lg bg-[#EF4444] px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold text-[#FAFAFA] shadow-[0_0_18px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="sm:hidden">Upgrade</span>
                <span className="hidden sm:inline">Upgrade to Pro</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Chat Transcript or Welcome Screen */}
        <main className="relative z-10 flex-1 overflow-y-auto px-3.5 sm:px-6">
          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center py-8 sm:py-12">
              <div className="rounded-2xl border border-[#24161A] bg-[#0B0B10]/90 px-4 py-2.5 shadow-[0_0_45px_rgba(239,68,68,0.16)]">
                <TptLogo size="lg" brandName={brandName} logoUrl={publicSettings.logoUrl} />
              </div>
              <h1 className="font-display mt-5 bg-gradient-to-b from-white via-[#FAFAFA] to-[#A1A1AA] bg-clip-text text-center text-2xl sm:text-4xl font-semibold tracking-tight text-transparent text-balance">
                {publicSettings.welcomeHeadline}
              </h1>
              <p className="mt-2.5 max-w-lg text-center text-xs sm:text-sm leading-relaxed text-[#A1A1AA]">
                {publicSettings.welcomeSubtitle}
              </p>

              <div className="mt-7 sm:mt-8 grid w-full grid-cols-1 gap-2.5 sm:gap-3 sm:grid-cols-3">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => sendPrompt(item.prompt)}
                    className="flex flex-col items-start rounded-xl border border-[#1E1E27] bg-gradient-to-b from-[#0E0E14] to-[#09090D] p-3.5 sm:p-4 text-left transition-colors hover:border-[#EF4444]/40 hover:bg-[#13131B] cursor-pointer"
                  >
                    <span className="font-display text-sm font-semibold text-[#FAFAFA]">
                      {item.title}
                    </span>
                    <span className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[#A1A1AA]">
                      {item.prompt}
                    </span>
                  </button>
                ))}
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
                    <div className="max-w-[85%] rounded-2xl border border-[#242429] bg-[#141417] px-4 py-3 text-[15px] leading-relaxed text-[#FAFAFA]">
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    </div>
                  ) : (
                    <article className="w-full rounded-2xl border border-[#242429] bg-[#141417] p-5">
                      <div className="mb-3 flex items-center justify-between border-b border-[#242429]/70 pb-2.5">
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
                        <div className="text-sm text-[#A1A1AA]">Generating response...</div>
                      )}
                    </article>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Bottom Centered Composer with Live Free Trial Status Pill */}
        <div
          className={`relative z-10 shrink-0 bg-[#050507] px-3.5 pt-2 sm:px-6 ${
            publicSettings.supportChatEnabled ? 'pb-16 md:pb-5' : 'pb-5'
          }`}
        >
          <div className="mx-auto max-w-3xl">
            {chatError && (
              <div
                role="alert"
                className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FCA5A5]"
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

            {/* Live Trial / Subscription Status Pill Above Input Box */}
            <div className="mb-2.5 flex items-center justify-between gap-2">
              {isBanned ? (
                <span
                  data-testid="trial-status-pill"
                  className="inline-flex items-center rounded-full border border-[#EF4444]/40 bg-[#EF4444]/15 px-3 py-1 font-mono text-[11px] sm:text-xs font-medium text-[#FCA5A5] whitespace-nowrap"
                >
                  Access Suspended
                </span>
              ) : isPro ? (
                <span
                  data-testid="trial-status-pill"
                  className="inline-flex items-center rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-3 py-1 font-mono text-[11px] sm:text-xs font-medium text-[#10B981] whitespace-nowrap"
                >
                  Pro Plan · Unlimited Prompts
                </span>
              ) : (
                <button
                  type="button"
                  data-testid="trial-status-pill"
                  onClick={() => {
                    openUpgradeModal(freeRemaining === 0 ? 'trial_exhausted' : 'upgrade');
                  }}
                  className={`inline-flex max-w-full items-center rounded-full border px-3 py-1 font-mono text-[11px] sm:text-xs font-medium tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                    freeRemaining > 0
                      ? 'border-[#22222C] bg-[#0E0E14] text-[#FAFAFA] hover:border-[#3A3A48]'
                      : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5] hover:bg-[#EF4444]/20'
                  }`}
                >
                  {isPending ? (
                    `Payment Pending · ${freeRemaining}/${trialLimit}`
                  ) : freeRemaining > 0 ? (
                    <>
                      <span className="sm:hidden">
                        Free Trial: {freeRemaining}/{trialLimit} Left
                      </span>
                      <span className="hidden sm:inline">
                        Free Trial: {freeRemaining}/{trialLimit} Prompt{trialLimit === 1 ? '' : 's'} Remaining
                      </span>
                    </>
                  ) : (
                    `Free Trial: 0/${trialLimit} Remaining`
                  )}
                </button>
              )}

              {!isPro && !isBanned && (
                <span className="hidden font-mono text-[11px] text-[#71717A] sm:inline">
                  Shift + Enter for new line
                </span>
              )}
            </div>

            <div className="flex items-end gap-2 rounded-xl border border-[#22222C] bg-[#0C0C11] p-2.5 sm:p-3 transition-colors focus-within:border-[#EF4444]/55">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => handleTextareaChange(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isBanned}
                aria-label={`Message ${brandName}`}
                placeholder={
                  isBanned
                    ? 'This account or device has been suspended.'
                    : `Ask ${brandName} anything...`
                }
                className="max-h-[180px] flex-1 resize-none bg-transparent px-1 py-1.5 text-[15px] leading-relaxed text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none disabled:opacity-50"
              />

              <div className="flex items-center gap-2 shrink-0">
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    aria-label="Stop generating"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#242429] bg-[#09090B] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#EF4444] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-[#EF4444] text-[#EF4444]" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendPrompt()}
                    disabled={!input.trim() || isBanned}
                    aria-label="Send prompt"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#FAFAFA] text-[#09090B] transition-colors hover:bg-[#E4E4E7] disabled:bg-[#242429] disabled:text-[#71717A] cursor-pointer"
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
        suppressOpen={modalOpen || authModalOpen}
      />

      {/* User Sign In / Sign Up Modal */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        reason={authModalReason}
        brandName={brandName}
        logoUrl={publicSettings.logoUrl}
        deviceFingerprint={fingerprint}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingUpgradeAfterAuth(false);
        }}
        onAuthenticated={(acc) => {
          if (fingerprint) fetchSession(fingerprint);
          if (pendingUpgradeAfterAuth) {
            setPendingUpgradeAfterAuth(false);
            if (acc.subscriptionStatus !== 'pro') {
              openUpgradeModal('trial_exhausted');
            }
          }
        }}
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
          if (fingerprint) fetchSession(fingerprint, key);
        }}
      />
    </div>
  );
};
