import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AdminApiKeysState, AdminApiKeysUpdatePayload, SecretSource } from '../shared/types';

interface AdminApiKeysTabProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
};

function getSourceBadge(source: SecretSource, configured: boolean): {
  label: string;
  classes: string;
} {
  if (!configured || source === 'none') {
    return {
      label: 'Not Set',
      classes: 'border-[#2D2D38] bg-[#14141C] text-[#A1A1AA]',
    };
  }
  if (source === 'admin_panel') {
    return {
      label: 'Admin Panel (Encrypted)',
      classes: 'border-[#10B981]/40 bg-[#10B981]/12 text-[#6EE7B7]',
    };
  }
  return {
    label: 'Active via .env',
    classes: 'border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#7DD3FC]',
  };
}

export const AdminApiKeysTab: React.FC<AdminApiKeysTabProps> = ({ onNotify }) => {
  const [state, setState] = useState<AdminApiKeysState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Draft input fields (never prefilled with raw secrets)
  const [veniceKey, setVeniceKey] = useState('');
  const [veniceBaseUrl, setVeniceBaseUrl] = useState('https://api.venice.ai/api/v1');
  const [veniceModel, setVeniceModel] = useState('venice-uncensored');

  const [tronKey, setTronKey] = useState('');

  const [openAiKey, setOpenAiKey] = useState('');
  const [openAiBaseUrl, setOpenAiBaseUrl] = useState('https://api.venice.ai/api/v1');
  const [openAiModel, setOpenAiModel] = useState('venice-uncensored');

  const [geminiKey, setGeminiKey] = useState('');

  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [testingTarget, setTestingTarget] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; message: string }>
  >({});

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/api-keys', { credentials: 'include' });
      if (!res.ok) {
        onNotify('error', 'Failed to load API key configuration.');
        return;
      }
      const data = (await res.json()) as { ok?: boolean; apiKeys?: AdminApiKeysState };
      if (data.ok && data.apiKeys) {
        setState(data.apiKeys);
        setVeniceBaseUrl(data.apiKeys.venice.baseUrl);
        setVeniceModel(data.apiKeys.venice.model);
        setOpenAiBaseUrl(data.apiKeys.openAi.baseUrl);
        setOpenAiModel(data.apiKeys.openAi.model);
      }
    } catch {
      onNotify('error', 'Network error while fetching API key settings.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const submitUpdate = async (
    payload: AdminApiKeysUpdatePayload,
    successMessage: string,
    clearDrafts?: () => void
  ) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/api-keys', {
        method: 'PUT',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        apiKeys?: AdminApiKeysState;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.apiKeys) {
        onNotify('error', data.message || 'Could not save API configuration.');
        return;
      }
      setState(data.apiKeys);
      setVeniceBaseUrl(data.apiKeys.venice.baseUrl);
      setVeniceModel(data.apiKeys.venice.model);
      setOpenAiBaseUrl(data.apiKeys.openAi.baseUrl);
      setOpenAiModel(data.apiKeys.openAi.model);
      clearDrafts?.();
      onNotify('success', successMessage);
    } catch {
      onNotify('error', 'Network error while saving API configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (target: 'venice' | 'openai' | 'trongrid') => {
    setTestingTarget(target);
    try {
      const res = await fetch('/api/admin/api-keys/test', {
        method: 'POST',
        credentials: 'include',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ target }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        latencyMs?: number;
        message?: string;
      };
      setTestResults((prev) => ({
        ...prev,
        [target]: {
          ok: Boolean(data.ok),
          latencyMs: data.latencyMs ?? 0,
          message: data.message || (data.ok ? 'Connected.' : 'Connection check failed.'),
        },
      }));
    } catch {
      setTestResults((prev) => ({
        ...prev,
        [target]: {
          ok: false,
          latencyMs: 0,
          message: 'Network error while running connection test.',
        },
      }));
    } finally {
      setTestingTarget(null);
    }
  };

  const toggleShow = (field: string) => {
    setShowKey((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const veniceBadge = getSourceBadge(state?.venice.source ?? 'none', Boolean(state?.venice.configured));
  const tronBadge = getSourceBadge(state?.tronGrid.source ?? 'none', Boolean(state?.tronGrid.configured));
  const openAiBadge = getSourceBadge(state?.openAi.source ?? 'none', Boolean(state?.openAi.configured));
  const geminiBadge = getSourceBadge(state?.gemini.source ?? 'none', Boolean(state?.gemini.configured));

  return (
    <div data-testid="admin-api-keys-tab" className="space-y-6">
      {/* Top Status Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#EF4444]/35 bg-gradient-to-r from-[#13090D] via-[#0B0B10] to-[#08130F] p-5 shadow-[0_0_45px_rgba(239,68,68,0.1)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#EF4444]">
              <Lock className="h-3.5 w-3.5" />
              <span>Encrypted Server-Side API Vault</span>
            </div>
            <h2 className="font-display text-xl font-bold text-[#FAFAFA]">
              API Keys &amp; AI Engine Control
            </h2>
            <p className="text-xs text-[#A1A1AA]">
              Configure Venice AI, TronGrid TRC-20 auto-verification, and fallback keys directly from here. Changes apply live immediately—no server restart required.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-xl border border-[#10B981]/35 bg-[#081611] px-3.5 py-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#6EE7B7]">
                Active Chat Engine
              </div>
              <div
                data-testid="active-engine-summary"
                className="mt-0.5 font-mono text-xs font-semibold text-[#FAFAFA]"
              >
                {loading && !state ? 'Checking...' : state?.activeEngine || 'Not Configured'}
              </div>
            </div>
            <div className="rounded-xl border border-[#242432] bg-[#0B0B11] px-3.5 py-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                Output Token Cap
              </div>
              <div className="mt-0.5 font-mono text-xs font-semibold text-[#EF4444] tabular-nums">
                {state?.maxOutputTokens ?? 600} tokens / reply
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={loading}
              aria-label="Refresh API keys status"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#242432] bg-[#0E0E15] px-3 text-xs font-medium text-[#FAFAFA] transition-colors hover:border-[#3A3A4A] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Primary Cards Grid: Venice AI + TronGrid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 1. VENICE AI CARD */}
        <section
          data-testid="api-card-venice"
          className="flex flex-col justify-between rounded-2xl border border-[#242432] bg-[#0A0A0F] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.5)]"
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/12 text-[#EF4444]">
                  <Cpu className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Venice AI (Primary Engine)
                  </h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Powers uncensored WormGPT responses (600-token cap enforced)
                  </p>
                </div>
              </div>
              <span
                data-testid="venice-status-badge"
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase whitespace-nowrap ${veniceBadge.classes}`}
              >
                {veniceBadge.label}
              </span>
            </div>

            {state?.venice.configured && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#1C1C28] bg-[#060609] px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#71717A]">Saved Key Preview</div>
                  <code
                    data-testid="venice-masked-key"
                    className="font-mono text-xs font-semibold text-[#6EE7B7]"
                  >
                    {state.venice.maskedKey}
                  </code>
                </div>
                {state.venice.source === 'admin_panel' && (
                  <button
                    type="button"
                    data-testid="clear-venice-key-btn"
                    disabled={saving}
                    onClick={() =>
                      void submitUpdate(
                        { clearVeniceApiKey: true },
                        'Venice AI Admin Panel key cleared (reverted to .env if set).'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear Override</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="venice-api-key-input"
                  className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                >
                  Venice AI API Key
                </label>
                <div className="relative">
                  <input
                    id="venice-api-key-input"
                    data-testid="venice-api-key-input"
                    type={showKey.venice ? 'text' : 'password'}
                    autoComplete="off"
                    value={veniceKey}
                    onChange={(e) => setVeniceKey(e.target.value)}
                    placeholder={
                      state?.venice.configured
                        ? 'Paste new key to replace existing key...'
                        : 'Paste your Venice AI API key...'
                    }
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] py-2.5 pl-3.5 pr-10 font-mono text-xs text-[#FAFAFA] placeholder:font-sans placeholder:text-[#52525B] focus:border-[#EF4444] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShow('venice')}
                    aria-label={showKey.venice ? 'Hide Venice key' : 'Show Venice key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                  >
                    {showKey.venice ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="venice-base-url-input"
                    className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                  >
                    Base URL (HTTPS)
                  </label>
                  <input
                    id="venice-base-url-input"
                    data-testid="venice-base-url-input"
                    type="url"
                    value={veniceBaseUrl}
                    onChange={(e) => setVeniceBaseUrl(e.target.value)}
                    placeholder="https://api.venice.ai/api/v1"
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] px-3 py-2.5 font-mono text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="venice-model-input"
                    className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                  >
                    Model Name
                  </label>
                  <input
                    id="venice-model-input"
                    data-testid="venice-model-input"
                    type="text"
                    value={veniceModel}
                    onChange={(e) => setVeniceModel(e.target.value)}
                    placeholder="venice-uncensored"
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] px-3 py-2.5 font-mono text-xs text-[#FAFAFA] focus:border-[#EF4444] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {testResults.venice && (
              <div
                className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  testResults.venice.ok
                    ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#A7F3D0]'
                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                }`}
              >
                {testResults.venice.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                )}
                <span>{testResults.venice.message}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#1A1A24] pt-4">
            <button
              type="button"
              data-testid="save-venice-btn"
              disabled={saving}
              onClick={() =>
                void submitUpdate(
                  {
                    veniceApiKey: veniceKey.trim() || undefined,
                    veniceBaseUrl: veniceBaseUrl.trim(),
                    veniceModel: veniceModel.trim(),
                  },
                  'Venice AI configuration encrypted and saved.',
                  () => setVeniceKey('')
                )
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EF4444] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] shadow-[0_0_20px_rgba(239,68,68,0.3)] transition-colors hover:bg-[#DC2626] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Venice AI</span>
            </button>
            <button
              type="button"
              data-testid="test-venice-btn"
              disabled={testingTarget === 'venice'}
              onClick={() => void handleTest('venice')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#262634] bg-[#12121A] px-3.5 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#10B981]/50 hover:text-[#6EE7B7] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{testingTarget === 'venice' ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>
        </section>

        {/* 2. TRONGRID BLOCKCHAIN AUTO-VERIFY CARD */}
        <section
          data-testid="api-card-trongrid"
          className="flex flex-col justify-between rounded-2xl border border-[#242432] bg-[#0A0A0F] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.5)]"
        >
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#10B981]/40 bg-[#10B981]/12 text-[#10B981]">
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                    TronGrid Pro API (USDT TRC-20)
                  </h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Auto-detects 1 blockchain confirmation &amp; issues WORM-PRO keys
                  </p>
                </div>
              </div>
              <span
                data-testid="trongrid-status-badge"
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase whitespace-nowrap ${tronBadge.classes}`}
              >
                {tronBadge.label}
              </span>
            </div>

            {state?.tronGrid.configured && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#1C1C28] bg-[#060609] px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase text-[#71717A]">Saved Key Preview</div>
                  <code
                    data-testid="trongrid-masked-key"
                    className="font-mono text-xs font-semibold text-[#6EE7B7]"
                  >
                    {state.tronGrid.maskedKey}
                  </code>
                </div>
                {state.tronGrid.source === 'admin_panel' && (
                  <button
                    type="button"
                    data-testid="clear-trongrid-key-btn"
                    disabled={saving}
                    onClick={() =>
                      void submitUpdate(
                        { clearTronGridApiKey: true },
                        'TronGrid Admin Panel key cleared.'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear Override</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="trongrid-api-key-input"
                  className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                >
                  TronGrid API Key (Free at trongrid.io)
                </label>
                <div className="relative">
                  <input
                    id="trongrid-api-key-input"
                    data-testid="trongrid-api-key-input"
                    type={showKey.trongrid ? 'text' : 'password'}
                    autoComplete="off"
                    value={tronKey}
                    onChange={(e) => setTronKey(e.target.value)}
                    placeholder={
                      state?.tronGrid.configured
                        ? 'Paste new TronGrid key to replace...'
                        : 'Paste your TronGrid API key...'
                    }
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] py-2.5 pl-3.5 pr-10 font-mono text-xs text-[#FAFAFA] placeholder:font-sans placeholder:text-[#52525B] focus:border-[#10B981] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShow('trongrid')}
                    aria-label={showKey.trongrid ? 'Hide TronGrid key' : 'Show TronGrid key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                  >
                    {showKey.trongrid ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#1C1C28] bg-[#060609] p-3 text-xs leading-relaxed text-[#A1A1AA]">
                Works out-of-the-box on TronGrid&apos;s public tier too. Adding a free TronGrid key eliminates rate limits when multiple buyers check out simultaneously.
              </div>
            </div>

            {testResults.trongrid && (
              <div
                className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  testResults.trongrid.ok
                    ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#A7F3D0]'
                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                }`}
              >
                {testResults.trongrid.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                )}
                <span>{testResults.trongrid.message}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#1A1A24] pt-4">
            <button
              type="button"
              data-testid="save-trongrid-btn"
              disabled={saving || !tronKey.trim()}
              onClick={() =>
                void submitUpdate(
                  { tronGridApiKey: tronKey.trim() },
                  'TronGrid API key encrypted and saved.',
                  () => setTronKey('')
                )
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2.5 text-xs font-semibold text-[#050505] shadow-[0_0_20px_rgba(16,185,129,0.28)] transition-colors hover:bg-[#059669] hover:text-[#FAFAFA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save TronGrid Key</span>
            </button>
            <button
              type="button"
              data-testid="test-trongrid-btn"
              disabled={testingTarget === 'trongrid'}
              onClick={() => void handleTest('trongrid')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#262634] bg-[#12121A] px-3.5 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#10B981]/50 hover:text-[#6EE7B7] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{testingTarget === 'trongrid' ? 'Testing...' : 'Test TronGrid'}</span>
            </button>
          </div>
        </section>

        {/* 3. CUSTOM OPENAI-COMPATIBLE FALLBACK */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#242432] bg-[#0A0A0F] p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Custom OpenAI-Compatible API
                  </h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Optional fallback (OpenRouter, Together, Fireworks, etc.)
                  </p>
                </div>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase whitespace-nowrap ${openAiBadge.classes}`}
              >
                {openAiBadge.label}
              </span>
            </div>

            {state?.openAi.configured && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#1C1C28] bg-[#060609] px-3.5 py-2.5">
                <code className="font-mono text-xs font-semibold text-[#7DD3FC]">
                  {state.openAi.maskedKey}
                </code>
                {state.openAi.source === 'admin_panel' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void submitUpdate(
                        { clearOpenAiApiKey: true },
                        'Custom OpenAI API override cleared.'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="openai-api-key-input"
                  className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                >
                  API Key
                </label>
                <div className="relative">
                  <input
                    id="openai-api-key-input"
                    type={showKey.openai ? 'text' : 'password'}
                    autoComplete="off"
                    value={openAiKey}
                    onChange={(e) => setOpenAiKey(e.target.value)}
                    placeholder="sk-or-v1-... or custom provider key"
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] py-2.5 pl-3.5 pr-10 font-mono text-xs text-[#FAFAFA] placeholder:font-sans placeholder:text-[#52525B] focus:border-[#38BDF8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShow('openai')}
                    aria-label={showKey.openai ? 'Hide custom key' : 'Show custom key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                  >
                    {showKey.openai ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="openai-base-url-input"
                    className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                  >
                    Base URL (HTTPS)
                  </label>
                  <input
                    id="openai-base-url-input"
                    type="url"
                    value={openAiBaseUrl}
                    onChange={(e) => setOpenAiBaseUrl(e.target.value)}
                    placeholder="https://openrouter.ai/api/v1"
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] px-3 py-2.5 font-mono text-xs text-[#FAFAFA] focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="openai-model-input"
                    className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                  >
                    Model Name
                  </label>
                  <input
                    id="openai-model-input"
                    type="text"
                    value={openAiModel}
                    onChange={(e) => setOpenAiModel(e.target.value)}
                    placeholder="venice-uncensored"
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] px-3 py-2.5 font-mono text-xs text-[#FAFAFA] focus:border-[#38BDF8] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {testResults.openai && (
              <div
                className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  testResults.openai.ok
                    ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#A7F3D0]'
                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
                }`}
              >
                {testResults.openai.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
                )}
                <span>{testResults.openai.message}</span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#1A1A24] pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void submitUpdate(
                  {
                    openAiApiKey: openAiKey.trim() || undefined,
                    openAiBaseUrl: openAiBaseUrl.trim(),
                    openAiModel: openAiModel.trim(),
                  },
                  'Custom OpenAI-compatible provider saved.',
                  () => setOpenAiKey('')
                )
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2C2C3C] bg-[#161622] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#38BDF8]/60 hover:bg-[#1C1C2C] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Custom Provider</span>
            </button>
            <button
              type="button"
              disabled={testingTarget === 'openai'}
              onClick={() => void handleTest('openai')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#262634] bg-[#12121A] px-3.5 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#38BDF8]/50 hover:text-[#7DD3FC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{testingTarget === 'openai' ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>
        </section>

        {/* 4. GEMINI BACKUP FALLBACK */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#242432] bg-[#0A0A0F] p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#A855F7]/35 bg-[#A855F7]/12 text-[#C084FC]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-[#FAFAFA]">
                    Gemini Backup Key (Optional)
                  </h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Used automatically only if Venice AI &amp; Custom API are empty
                  </p>
                </div>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase whitespace-nowrap ${geminiBadge.classes}`}
              >
                {geminiBadge.label}
              </span>
            </div>

            {state?.gemini.configured && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#1C1C28] bg-[#060609] px-3.5 py-2.5">
                <code className="font-mono text-xs font-semibold text-[#D8B4FE]">
                  {state.gemini.maskedKey}
                </code>
                {state.gemini.source === 'admin_panel' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void submitUpdate(
                        { clearGeminiApiKey: true },
                        'Gemini Admin Panel override cleared.'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#EF4444]/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="gemini-api-key-input"
                  className="mb-1 block text-xs font-medium text-[#D4D4D8]"
                >
                  Backup Gemini API Key
                </label>
                <div className="relative">
                  <input
                    id="gemini-api-key-input"
                    type={showKey.gemini ? 'text' : 'password'}
                    autoComplete="off"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="Paste backup key..."
                    className="w-full rounded-xl border border-[#242432] bg-[#050507] py-2.5 pl-3.5 pr-10 font-mono text-xs text-[#FAFAFA] placeholder:font-sans placeholder:text-[#52525B] focus:border-[#A855F7] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShow('gemini')}
                    aria-label={showKey.gemini ? 'Hide Gemini key' : 'Show Gemini key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#71717A] hover:text-[#FAFAFA] cursor-pointer"
                  >
                    {showKey.gemini ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#1C1C28] bg-[#060609] p-3 text-xs leading-relaxed text-[#A1A1AA]">
                All keys saved here are encrypted with AES-256-GCM inside your server&apos;s SQLite database and never sent back to the browser in plaintext.
              </div>
            </div>
          </div>

          <div className="mt-5 border-t border-[#1A1A24] pt-4">
            <button
              type="button"
              disabled={saving || !geminiKey.trim()}
              onClick={() =>
                void submitUpdate(
                  { geminiApiKey: geminiKey.trim() },
                  'Gemini backup API key encrypted and saved.',
                  () => setGeminiKey('')
                )
              }
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#2C2C3C] bg-[#161622] px-4 py-2.5 text-xs font-semibold text-[#FAFAFA] transition-colors hover:border-[#A855F7]/60 hover:bg-[#1C1C2C] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Backup Key</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
