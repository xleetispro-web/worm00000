import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  clearAllAdminSessions,
  deleteAdminSession,
  deleteUserSession,
  getAccountBySessionTokenHash,
  getAdminSessionRecord,
  getSetting,
  hasValidAdminSession,
  setSetting,
  storeAdminSession,
  storeUserSession,
} from './db.ts';
import type { AdminRole, RegisteredAccount, SubAdminAccount } from '../src/shared/types.ts';

const ADMIN_COOKIE_NAME = 'tpt_admin_session';
const USER_COOKIE_NAME = 'tpt_user_session';
const ADMIN_SESSION_TTL = 60 * 60 * 24; // 24 hours
const USER_SESSION_TTL = 60 * 60 * 24 * 14; // 14 days
const ADMIN_HASH_KEY = 'admin_password_hash';

function getEnvAdminPassword(): string {
  const raw = process.env.ADMIN_PASSWORD?.trim() ?? '';
  if (!raw || raw === 'MY_ADMIN_PASSWORD') return '';
  return raw;
}

export function getAdminAuthState(): { needsSetup: boolean; envConfigured: boolean } {
  const storedHash = getSetting(ADMIN_HASH_KEY);
  if (storedHash) {
    return { needsSetup: false, envConfigured: false };
  }
  const envPw = getEnvAdminPassword();
  if (envPw.length > 0) {
    return { needsSetup: false, envConfigured: true };
  }
  return { needsSetup: true, envConfigured: false };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScryptHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function verifyAdminPassword(candidate: string): boolean {
  if (!candidate) return false;
  const storedHash = getSetting(ADMIN_HASH_KEY);
  if (storedHash) {
    return verifyScryptHash(candidate, storedHash);
  }
  const envPw = getEnvAdminPassword();
  if (envPw.length > 0) {
    return timingSafeCompareStrings(candidate, envPw);
  }
  return false;
}

export function claimInitialAdminPassword(password: string): boolean {
  const { needsSetup } = getAdminAuthState();
  if (!needsSetup) return false;
  const hash = hashPassword(password);
  setSetting(ADMIN_HASH_KEY, hash);
  return true;
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): { ok: true } | { ok: false; error: string } {
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, error: 'Current admin password is incorrect.' };
  }
  const trimmed = newPassword.trim();
  if (trimmed.length < 6 || trimmed.length > 128) {
    return { ok: false, error: 'New password must be between 6 and 128 characters.' };
  }
  const nextHash = hashPassword(trimmed);
  setSetting(ADMIN_HASH_KEY, nextHash);
  clearAllAdminSessions();
  return { ok: true };
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function getSessionCookieAttributes(req?: Request): string {
  const mode = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();
  let isHttps = false;
  if (mode === 'true' || mode === '1') {
    isHttps = true;
  } else if (mode === 'false' || mode === '0') {
    isHttps = false;
  } else if (req) {
    const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    isHttps = Boolean(req.secure) || fwdProto.split(',').some((p) => p.trim() === 'https');
  } else {
    isHttps = true;
  }
  return isHttps ? 'HttpOnly; Secure; SameSite=None; Partitioned' : 'HttpOnly; SameSite=Lax';
}

// =============================================================================
// Admin & Sub-Admin Session Cookies
// =============================================================================
export function issueAdminSessionCookie(
  res: Response,
  role: AdminRole = 'super_admin',
  subAdminId: number | null = null,
  req?: Request
): void {
  const rawToken = crypto.randomBytes(32).toString('hex');
  storeAdminSession(hashToken(rawToken), ADMIN_SESSION_TTL, role, subAdminId);
  appendSetCookie(
    res,
    `${ADMIN_COOKIE_NAME}=${rawToken}; Path=/; Max-Age=${ADMIN_SESSION_TTL}; ${getSessionCookieAttributes(req)}`
  );
}

export function clearAdminSessionCookie(req: Request, res: Response): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[ADMIN_COOKIE_NAME];
  if (rawToken) {
    deleteAdminSession(hashToken(rawToken));
  }
  appendSetCookie(
    res,
    `${ADMIN_COOKIE_NAME}=; Path=/; Max-Age=0; ${getSessionCookieAttributes(req)}`
  );
}

export function getAdminSessionIdentity(
  req: Request
): { role: 'super_admin'; subAdmin: null } | { role: 'sub_admin'; subAdmin: SubAdminAccount } | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[ADMIN_COOKIE_NAME];
  if (!rawToken) return null;
  return getAdminSessionRecord(hashToken(rawToken));
}

export function isRequestAdminAuthenticated(req: Request): boolean {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[ADMIN_COOKIE_NAME];
  if (!rawToken) return false;
  return hasValidAdminSession(hashToken(rawToken));
}

function getJwtSigningSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16 && envSecret !== 'MY_JWT_SECRET') {
    return envSecret;
  }
  const existing = getSetting('jwt_secret');
  if (existing && existing.length >= 32) {
    return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  setSetting('jwt_secret', generated);
  return generated;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signUserJwt(accountId: number, jti: string, ttlSeconds: number): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = base64UrlEncode(
    JSON.stringify({ sub: accountId, jti, iat: now, exp: now + ttlSeconds })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSigningSecret()).update(`${header}.${payload}`).digest()
  );
  return `${header}.${payload}.${signature}`;
}

function verifyUserJwt(token: string): { sub: number; jti: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSigningSecret()).update(`${header}.${payload}`).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(base64UrlDecode(payload)) as {
      sub?: number;
      jti?: string;
      exp?: number;
    };
    if (
      typeof decoded.sub !== 'number' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return { sub: decoded.sub, jti: decoded.jti };
  } catch {
    return null;
  }
}

// =============================================================================
// User Account Session Cookies (HTTP-Only Signed JWT + DB Revocation)
// =============================================================================
export function issueUserSessionCookie(res: Response, accountId: number, req?: Request): void {
  const jti = crypto.randomBytes(24).toString('hex');
  storeUserSession(hashToken(jti), accountId, USER_SESSION_TTL);
  const jwt = signUserJwt(accountId, jti, USER_SESSION_TTL);
  appendSetCookie(
    res,
    `${USER_COOKIE_NAME}=${jwt}; Path=/; Max-Age=${USER_SESSION_TTL}; ${getSessionCookieAttributes(req)}`
  );
}

export function clearUserSessionCookie(req: Request, res: Response): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[USER_COOKIE_NAME];
  if (rawToken) {
    const parsed = verifyUserJwt(rawToken);
    if (parsed) {
      deleteUserSession(hashToken(parsed.jti));
    } else {
      deleteUserSession(hashToken(rawToken));
    }
  }
  appendSetCookie(
    res,
    `${USER_COOKIE_NAME}=; Path=/; Max-Age=0; ${getSessionCookieAttributes(req)}`
  );
}

export function getAuthenticatedUserAccount(req: Request): RegisteredAccount | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[USER_COOKIE_NAME];
  if (!rawToken) return null;
  const parsed = verifyUserJwt(rawToken);
  if (parsed) {
    const acc = getAccountBySessionTokenHash(hashToken(parsed.jti));
    if (acc && acc.id === parsed.sub) return acc;
    return null;
  }
  return getAccountBySessionTokenHash(hashToken(rawToken));
}

export function verifyCsrfHeader(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const identity = getAdminSessionIdentity(req);
  if (!identity) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Admin authentication required.' });
    return;
  }
  if (identity.role !== 'super_admin') {
    res.status(403).json({
      error: 'FORBIDDEN',
      message: 'Super Admin access is required for this section.',
    });
    return;
  }
  next();
}

export function requireStaffAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifyCsrfHeader(req)) {
    res.status(403).json({ error: 'CSRF_CHECK_FAILED', message: 'Invalid request origin.' });
    return;
  }
  const identity = getAdminSessionIdentity(req);
  if (!identity) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Staff authentication required.' });
    return;
  }
  next();
}
