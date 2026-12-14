import { GoogleGenAI } from '@google/genai';

export interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

function getValidOpenAiConfig(): {
  baseUrl: string;
  apiKey: string;
  model: string;
} | null {
  const apiKey = process.env.AI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_AI_API_KEY') return null;

  const rawBaseUrl = (process.env.AI_API_BASE_URL?.trim() || 'https://openrouter.ai/api/v1').replace(
    /\/+$/,
    ''
  );
  // Enforce safe http/https scheme
  try {
    const parsed = new URL(rawBaseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
  } catch {
    return null;
  }

  const model = process.env.AI_MODEL_NAME?.trim() || 'openai/gpt-4o-mini';
  return { baseUrl: rawBaseUrl, apiKey, model };
}

function getValidGeminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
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

export async function streamAiResponse(params: {
  messages: IncomingMessage[];
  systemPrompt: string;
  onToken: (text: string) => void;
  signal?: AbortSignal;
}): Promise<number> {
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
    });
  }

  const geminiKey = getValidGeminiKey();
  if (geminiKey) {
    return streamGeminiFallback({
      apiKey: geminiKey,
      messages: params.messages,
      systemPrompt: params.systemPrompt,
      onToken: params.onToken,
    });
  }

  throw new Error(
    'No AI provider API key is configured on the server. Set AI_API_KEY (and AI_API_BASE_URL / AI_MODEL_NAME) or GEMINI_API_KEY in .env.'
  );
}

async function streamOpenAiCompatible(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: IncomingMessage[];
  systemPrompt: string;
  onToken: (text: string) => void;
  signal?: AbortSignal;
}): Promise<number> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.apiKey}`,
  };
  if (process.env.APP_URL) {
    headers['HTTP-Referer'] = process.env.APP_URL;
  }
  headers['X-Title'] = 'WormGPT';

  const response = await fetch(`${params.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      stream: true,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...params.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Upstream AI provider returned HTTP ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`
    );
  }

  if (!response.body) {
    throw new Error('Upstream AI provider returned an empty response stream.');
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

  const stream = await ai.models.generateContentStream({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction: params.systemPrompt,
    },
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
