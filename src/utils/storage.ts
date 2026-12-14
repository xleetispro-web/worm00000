import type { ChatThread } from '../shared/types';

const CHATS_KEY = 'tpt_chat_threads_v1';
const LICENSE_KEY = 'tpt_license_key_v1';

export function loadChatThreads(): ChatThread[] {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is ChatThread =>
        t &&
        typeof t.id === 'string' &&
        typeof t.title === 'string' &&
        Array.isArray(t.messages) &&
        typeof t.updatedAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveChatThreads(threads: ChatThread[]): void {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(threads.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedLicenseKey(): string {
  try {
    return localStorage.getItem(LICENSE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLicenseKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(LICENSE_KEY, key.trim().toUpperCase());
    } else {
      localStorage.removeItem(LICENSE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}
