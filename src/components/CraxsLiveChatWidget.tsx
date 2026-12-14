import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  GripHorizontal,
  MessageCircle,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import type { AuthUser, PublicSettings, SupportChatSession, SupportMessage } from '../shared/types';

const CRAXS_SESSION_KEY = 'craxs_support_session_v1';

interface CraxsLiveChatWidgetProps {
  deviceFingerprint: string;
  account: AuthUser | null;
  publicSettings: PublicSettings;
  suppressOpen?: boolean;
}

const TOPICS = [
  'Payment / Crypto Verification',
  'Subscription & License Key',
  'Account Access Help',
  'Technical Support',
  'General Inquiry',
];

const LAUNCHER_WIDTH = 122;
const LAUNCHER_HEIGHT = 40;
const EDGE_MARGIN = 14;

function clampPosition(x: number, y: number, width: number, height: number) {
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - width - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - height - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, y), maxY),
  };
}

function getDefaultCornerPosition(openState: boolean) {
  if (typeof window === 'undefined') return { x: EDGE_MARGIN, y: EDGE_MARGIN };
  const height = openState
    ? Math.min(500, window.innerHeight - EDGE_MARGIN * 2)
    : LAUNCHER_HEIGHT;
  return {
    x: EDGE_MARGIN,
    y: Math.max(EDGE_MARGIN, window.innerHeight - height - EDGE_MARGIN),
  };
}

export const CraxsLiveChatWidget: React.FC<CraxsLiveChatWidgetProps> = ({
  deviceFingerprint,
  account,
  publicSettings,
  suppressOpen = false,
}) => {
  const rawChatName = (publicSettings.supportChatName || '').trim();
  const chatName =
    !rawChatName || rawChatName.toLowerCase() === 'craxs' ? 'Live Chat' : rawChatName;
  const chatEta = publicSettings.supportChatEta || '10–15 minutes';
  const chatWelcome =
    publicSettings.supportChatWelcome ||
    'Share a few quick details below and our support team will respond shortly.';
  const [isOpen, setIsOpen] = useState(false);

  // Position of floating widget (top-left coordinates in px), anchored bottom-left by default
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    getDefaultCornerPosition(false)
  );
  const hasUserDraggedRef = useRef(false);
  const prevOpenRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const widgetRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      return localStorage.getItem(CRAXS_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [sessionInfo, setSessionInfo] = useState<SupportChatSession | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);

  // Intake form fields
  const [visitorName, setVisitorName] = useState(account?.name || '');
  const [visitorContact, setVisitorContact] = useState(
    account?.telegramUsername || account?.email || ''
  );
  const [topic, setTopic] = useState(TOPICS[0]);
  const [initialMessage, setInitialMessage] = useState('');
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // Follow-up reply
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  useEffect(() => {
    if (account) {
      setVisitorName((prev) => prev || account.name);
      setVisitorContact((prev) => prev || account.telegramUsername || account.email);
    }
  }, [account]);

  // Auto-collapse while payment/auth modals are open so checkout is never obstructed
  useEffect(() => {
    if (suppressOpen && isOpen) {
      setIsOpen(false);
    }
  }, [suppressOpen, isOpen]);

  // Keep widget cleanly anchored to bottom-left corner (or clamped if user dragged it)
  const syncBounds = useCallback((openState: boolean, toggled: boolean) => {
    if (!hasUserDraggedRef.current) {
      setPos(getDefaultCornerPosition(openState));
      return;
    }
    const panelW = Math.min(360, window.innerWidth - EDGE_MARGIN * 2);
    const panelH = Math.min(500, window.innerHeight - EDGE_MARGIN * 2);
    const w = openState ? panelW : LAUNCHER_WIDTH;
    const h = openState ? panelH : LAUNCHER_HEIGHT;
    setPos((prev) => {
      const nextY = toggled
        ? openState
          ? prev.y - (panelH - LAUNCHER_HEIGHT)
          : prev.y + (panelH - LAUNCHER_HEIGHT)
        : prev.y;
      return clampPosition(prev.x, nextY, w, h);
    });
  }, []);

  useEffect(() => {
    const toggled = prevOpenRef.current !== isOpen;
    prevOpenRef.current = isOpen;
    syncBounds(isOpen, toggled);
  }, [isOpen, syncBounds]);

  useEffect(() => {
    const onResize = () => syncBounds(isOpen, false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, syncBounds]);

  const fetchThread = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/support/session/${encodeURIComponent(id)}`);
      if (res.status === 404) {
        try {
          localStorage.removeItem(CRAXS_SESSION_KEY);
        } catch {
          // ignore
        }
        setSessionId('');
        setSessionInfo(null);
        setMessages([]);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        session: SupportChatSession;
        messages: SupportMessage[];
      };
      setSessionInfo(data.session);
      setMessages(data.messages ?? []);
    } catch {
      // Non-fatal polling error
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !sessionId) return;
    fetchThread(sessionId);
    const timer = window.setInterval(() => {
      fetchThread(sessionId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isOpen, sessionId, fetchThread]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Only drag with primary button
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button[data-no-drag="true"]')) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || !d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      hasUserDraggedRef.current = true;
    }
    if (d.moved) {
      const rect = widgetRef.current?.getBoundingClientRect();
      const width = rect?.width || (isOpen ? 360 : LAUNCHER_WIDTH);
      const height = rect?.height || (isOpen ? 500 : LAUNCHER_HEIGHT);
      setPos(clampPosition(d.originX + dx, d.originY + dy, width, height));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>, toggleOnClick: boolean) => {
    const d = dragRef.current;
    if (!d) return;
    const wasMoved = d.moved;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (toggleOnClick && !wasMoved) {
      setIsOpen(true);
    }
  };

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntakeError(null);
    if (visitorName.trim().length < 2) {
      setIntakeError('Please enter your name.');
      return;
    }
    if (visitorContact.trim().length < 3) {
      setIntakeError('Please enter your email or Telegram username.');
      return;
    }
    if (initialMessage.trim().length < 2) {
      setIntakeError('Please enter a short message describing your request.');
      return;
    }

    setStarting(true);
    try {
      const res = await fetch('/api/support/start', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: visitorName.trim(),
          contact: visitorContact.trim(),
          topic,
          message: initialMessage.trim(),
          deviceFingerprint,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        session?: SupportChatSession;
        messages?: SupportMessage[];
        message?: string;
      };
      if (!res.ok || !data.ok || !data.session) {
        setIntakeError(data.message || 'Unable to start Live Chat right now.');
        return;
      }
      setSessionId(data.session.id);
      setSessionInfo(data.session);
      setMessages(data.messages ?? []);
      setInitialMessage('');
      try {
        localStorage.setItem(CRAXS_SESSION_KEY, data.session.id);
      } catch {
        // ignore
      }
    } catch {
      setIntakeError('Network error. Please try again.');
    } finally {
      setStarting(false);
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await fetch(`/api/support/session/${encodeURIComponent(sessionId)}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyText.trim(), deviceFingerprint }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: SupportMessage };
      if (res.ok && data.ok && data.message) {
        setMessages((prev) => [...prev, data.message!]);
        setReplyText('');
      }
    } finally {
      setSendingReply(false);
    }
  };

  const handleResetChat = () => {
    try {
      localStorage.removeItem(CRAXS_SESSION_KEY);
    } catch {
      // ignore
    }
    setSessionId('');
    setSessionInfo(null);
    setMessages([]);
  };

  if (!publicSettings.supportChatEnabled) {
    return null;
  }

  return (
    <div
      ref={widgetRef}
      data-testid="craxs-widget-container"
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
      }}
      className={`fixed left-0 top-0 z-30 select-none transition-opacity duration-150 ${
        suppressOpen ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {!isOpen ? (
        <button
          type="button"
          data-testid="craxs-launcher"
          aria-label="Open Live Chat (drag to move)"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => handlePointerUp(e, true)}
          className="flex h-10 items-center gap-2 rounded-full border border-[#EF4444]/40 bg-[#0B0B10]/95 px-3.5 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_24px_rgba(239,68,68,0.22)] backdrop-blur-md transition-all hover:border-[#EF4444] hover:bg-[#14141C] cursor-grab active:cursor-grabbing touch-none whitespace-nowrap"
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
          </span>
          <MessageCircle className="h-3.5 w-3.5 text-[#EF4444]" />
          <span className="font-display">{chatName}</span>
          <GripHorizontal className="h-3 w-3 text-[#71717A]" />
        </button>
      ) : (
        <div
          data-testid="craxs-panel"
          className="flex h-[500px] max-h-[calc(100dvh-24px)] w-[360px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[#EF4444]/35 bg-[#0A0A0F]/96 text-[#FAFAFA] shadow-[0_0_55px_rgba(0,0,0,0.85)] backdrop-blur-xl"
        >
          <div
            aria-hidden="true"
            className="h-px w-full shrink-0 bg-gradient-to-r from-transparent via-[#EF4444]/70 to-[#10B981]/60"
          />

          {/* Draggable Header Bar */}
          <div
            data-testid="craxs-drag-handle"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => handlePointerUp(e, false)}
            className="flex shrink-0 items-center justify-between gap-2 border-b border-[#1E1E28] bg-[#060608] px-4 py-3 cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <GripHorizontal className="h-4 w-4 shrink-0 text-[#71717A]" />
              <div className="min-w-0">
                <div
                  data-testid="live-chat-header-title"
                  className="font-display text-sm font-semibold text-[#FAFAFA] leading-tight truncate"
                >
                  Welcome to Live Chat
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#A1A1AA]">
                  <Clock className="h-3 w-3 text-[#10B981] shrink-0" />
                  <span className="truncate">Est. reply time: {chatEta}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {sessionId && (
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={handleResetChat}
                  aria-label="Start new Live Chat conversation"
                  title="Start new conversation"
                  className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#171720] hover:text-[#FAFAFA] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                data-no-drag="true"
                onClick={() => setIsOpen(false)}
                aria-label="Minimize Live Chat"
                className="rounded-md p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#171720] hover:text-[#FAFAFA] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body: Intake Form or Live Conversation */}
          {!sessionId ? (
            <form
              onSubmit={handleStartChat}
              className="flex flex-1 flex-col justify-between overflow-y-auto overscroll-contain p-3.5 space-y-2.5 select-text"
            >
              <div className="space-y-2.5">
                <div className="rounded-xl border border-[#1E1E28] bg-[#060608] p-2.5 text-xs leading-snug text-[#D4D4D8]">
                  <strong className="text-[#FAFAFA]">Welcome to Live Chat.</strong> {chatWelcome}{' '}
                  Estimated reply time:{' '}
                  <span className="font-mono font-semibold text-[#10B981]">{chatEta}</span>.
                </div>

                <div>
                  <label htmlFor="craxs-name" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                    Your Name
                  </label>
                  <input
                    id="craxs-name"
                    type="text"
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="craxs-contact" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                    Email or Telegram Username
                  </label>
                  <input
                    id="craxs-contact"
                    type="text"
                    value={visitorContact}
                    onChange={(e) => setVisitorContact(e.target.value)}
                    placeholder="@username or email@domain.com"
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="craxs-topic" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                    Topic
                  </label>
                  <select
                    id="craxs-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                  >
                    {TOPICS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="craxs-message" className="mb-1 block text-xs font-medium text-[#A1A1AA]">
                    How can we help?
                  </label>
                  <textarea
                    id="craxs-message"
                    rows={2}
                    value={initialMessage}
                    onChange={(e) => setInitialMessage(e.target.value)}
                    placeholder="Share your question, TxID, or account issue..."
                    className="w-full resize-none rounded-lg border border-[#242429] bg-[#09090B] px-3 py-1.5 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>

                {intakeError && (
                  <p role="alert" className="text-xs text-[#EF4444]">
                    {intakeError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={starting}
                className="inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{starting ? 'Starting Live Chat...' : 'Start Live Chat'}</span>
              </button>
            </form>
          ) : (
            <>
              {/* Active Live Chat Banner */}
              <div className="flex shrink-0 items-center justify-between border-b border-[#1E1E28] bg-[#060608] px-4 py-2 text-[11px] text-[#A1A1AA] select-text">
                <span className="truncate">
                  {sessionInfo?.visitor_name} · {sessionInfo?.topic}
                </span>
                <span className="font-mono text-[#10B981] shrink-0">{chatEta} ETA</span>
              </div>

              {/* Messages */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-3.5 space-y-2.5 select-text">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      m.sender === 'user'
                        ? 'flex justify-end'
                        : 'flex justify-start'
                    }
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                        m.sender === 'user'
                          ? 'bg-[#EF4444] text-[#FAFAFA]'
                          : m.sender === 'agent'
                          ? 'border border-[#10B981]/35 bg-[#10B981]/10 text-[#FAFAFA]'
                          : 'border border-[#1E1E28] bg-[#060608] text-[#D4D4D8]'
                      }`}
                    >
                      {m.sender === 'agent' && (
                        <div className="mb-0.5 font-display text-[10px] font-semibold text-[#10B981]">
                          Live Chat Support
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    </div>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Follow-up Composer */}
              <form
                onSubmit={handleSendFollowUp}
                className="flex shrink-0 items-center gap-2 border-t border-[#1E1E28] bg-[#060608] p-3"
              >
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  aria-label="Reply to Live Chat support"
                  placeholder="Write a message..."
                  className="flex-1 rounded-lg border border-[#22222E] bg-[#0B0B10] px-3 py-2 text-xs text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || sendingReply}
                  aria-label="Send Live Chat message"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EF4444] text-[#FAFAFA] transition-colors hover:bg-[#DC2626] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
};
