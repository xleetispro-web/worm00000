import { GoogleGenAI } from '@google/genai';
import { clampMaxTokens, STRICT_MAX_OUTPUT_TOKENS } from '../src/shared/cryptoHelpers.ts';
import { getEffectiveRuntimeKeys, validateSafeApiBaseUrl } from './apiKeyVault.ts';

export const MAX_RESPONSE_TOKENS = STRICT_MAX_OUTPUT_TOKENS;

export interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

function getValidOpenAiConfig(): {
  baseUrl: string;
  apiKey: string;
  model: string;
  isVenice: boolean;
} | null {
  const runtime = getEffectiveRuntimeKeys();
  const useVenice = Boolean(runtime.veniceApiKey);
  const apiKey = useVenice ? runtime.veniceApiKey : runtime.openAiApiKey;
  if (!apiKey) return null;

  const rawBaseUrl = (useVenice ? runtime.veniceBaseUrl : runtime.openAiBaseUrl).replace(/\/+$/, '');
  const checked = validateSafeApiBaseUrl(rawBaseUrl);
  if (!checked.valid || !checked.normalized) {
    return null;
  }

  const model = useVenice ? runtime.veniceModel : runtime.openAiModel;
  return { baseUrl: checked.normalized, apiKey, model, isVenice: useVenice };
}

function getValidGeminiKey(): string | null {
  return getEffectiveRuntimeKeys().geminiApiKey;
}

export function getActiveProviderSummary(): {
  provider: 'openai_compatible' | 'gemini_fallback' | 'unconfigured';
  model: string;
} {
  const openAi = getValidOpenAiConfig();
  if (openAi) {
    return { provider: 'openai_compatible', model: openAi.model };
  }
  if (getValidGeminiKey()) {
    return { provider: 'gemini_fallback', model: 'gemini-4-hydrogen' };
  }
  return { provider: 'unconfigured', model: 'none' };
}

/**
 * Sanitizes any upstream AI runtime error so end users NEVER see third-party
 * provider names, API key variable names, or raw upstream payloads.
 */
export function sanitizeUserFacingEngineError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = raw.toLowerCase();
  if (lower.includes('abort')) {
    return 'Generation stopped.';
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return 'WormGPT-v4 Engine is experiencing high demand. Please retry in a few seconds.';
  }
  if (lower.includes('401') || lower.includes('403') || lower.includes('not configured') || lower.includes('api key')) {
    return 'WormGPT-v4 Engine is currently undergoing maintenance. Please try again shortly or contact Live Chat.';
  }
  return 'WormGPT-v4 Engine encountered a temporary connection interruption. Please retry your prompt.';
}

export async function streamAiResponse(params: {
  messages: IncomingMessage[];
  systemPrompt: string;
  onToken: (text: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
}): Promise<number> {
  // Enforce strict 600-token output cap on every generation
  const cappedTokens = clampMaxTokens(params.maxTokens);

  const openAi = getValidOpenAiConfig();
  if (openAi) {
    return streamOpenAiCompatible({
      baseUrl: openAi.baseUrl,
      apiKey: openAi.apiKey,
      model: openAi.model,
      messages: params.messages,
      systemPrompt: params.systemPrompt,
      onToken: params.onToken,
      signal: params.signal,
      maxTokens: cappedTokens,
    });
  }

  const geminiKey = getValidGeminiKey();
  if (geminiKey) {
    return streamGeminiFallback({
      apiKey: geminiKey,
      messages: params.messages,
      systemPrompt: params.systemPrompt,
      onToken: params.onToken,
      maxTokens: cappedTokens,
    });
  }

  throw new Error('AI_ENGINE_NOT_CONFIGURED');
}

async function streamOpenAiCompatible(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: IncomingMessage[];
  systemPrompt: string;
  onToken: (text: string) => void;
  signal?: AbortSignal;
  maxTokens: number;
}): Promise<number> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.apiKey}`,
  };
  if (process.env.APP_URL) {
    headers['HTTP-Referer'] = process.env.APP_URL;
  }
  headers['X-Title'] = 'WormGPT';

  const requestBody: Record<string, unknown> = {
    model: params.model,
    stream: true,
    max_tokens: clampMaxTokens(params.maxTokens),
    messages: [
      { role: 'system', content: params.systemPrompt },
      ...params.messages.map((m) => ({ role: m.role, content: m.content })),
    ],
  };

  const response = await fetch(`${params.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.error(`[WormGPT Engine] Upstream HTTP ${response.status}: ${errText.slice(0, 200)}`);
    throw new Error(`ENGINE_HTTP_${response.status}`);
  }

  if (!response.body) {
    throw new Error('ENGINE_EMPTY_STREAM');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let emittedChars = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return emittedChars;
      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
        if (typeof delta === 'string' && delta.length > 0) {
          emittedChars += delta.length;
          params.onToken(delta);
        }
      } catch {
        // Ignore partial non-JSON SSE keepalives
      }
    }
  }

  return emittedChars;
}

async function streamGeminiFallback(params: {
  apiKey: string;
  messages: IncomingMessage[];
  systemPrompt: string;
  onToken: (text: string) => void;
  maxTokens: number;
}): Promise<number> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const contents = params.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const config: { systemInstruction: string; maxOutputTokens: number } = {
    systemInstruction: params.systemPrompt,
    maxOutputTokens: clampMaxTokens(params.maxTokens),
  };

  const stream = await ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config,
  });

  let emittedChars = 0;
  for await (const chunk of stream) {
    const text = chunk.text;
    if (text) {
      emittedChars += text.length;
      params.onToken(text);
    }
  }
  return emittedChars;
}
