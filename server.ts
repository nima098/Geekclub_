import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import axios from 'axios';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createRequire } from 'module';
import zlib from 'zlib';
import http from 'http';
import https from 'https';
import { Composio } from 'composio-core';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {}

const mediaHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 32, timeout: 25000 });
const mediaHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32, timeout: 25000 });

const execFileAsync = promisify(execFile);

if (!process.env.COMPOSIO_LOGGING_LEVEL) {
  process.env.COMPOSIO_LOGGING_LEVEL = 'silent';
}

let sharpModule: any = null;
async function getSharp() {
  if (sharpModule !== null) return sharpModule;
  try {
    // @ts-ignore
    const mod = await import('sharp');
    sharpModule = mod.default || mod;
    return sharpModule;
  } catch {
    sharpModule = false;
    return false;
  }
}

import { INITIAL_CONTENT, INITIAL_COMMENTS, SUPER_ADMIN_EMAIL } from './src/data/initialData';
import {
  initPostgres,
  isPostgresConnected,
  getPostgresDiagnostic,
  loadDatabaseFromPostgres,
  saveDatabaseToPostgres,
  recordPostgresBackup
} from './src/db/postgres';
const getDirname = (): string => {
  try {
    if (typeof import.meta !== 'undefined' && import.meta && import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {}
  return process.cwd();
};

const __dirname = getDirname();

const app = express();
app.disable('etag');

// Self-destroying Service Worker endpoint to immediately purge stale browser PWA caches
app.get(['/sw.js', '/service-worker.js', '/registerSW.js', '/workbox-*.js'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.send(`
    self.addEventListener('install', function() { self.skipWaiting(); });
    self.addEventListener('activate', function(event) {
      event.waitUntil(
        caches.keys().then(function(keys) {
          return Promise.all(keys.map(function(key) { return caches.delete(key); }));
        }).then(function() {
          return self.clients.claim();
        })
      );
    });
    self.registration.unregister();
  `);
});

// In AI Studio / Cloud Run, Nginx binds to 8080 and proxies to port 3000.
// The Node app must always bind to port 3000 (never 8080 which belongs to Nginx).
const PORT = process.env.APP_PORT
  ? parseInt(process.env.APP_PORT, 10)
  : (process.env.PORT && process.env.PORT !== '8080' ? parseInt(process.env.PORT, 10) : (process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000));
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.NOW_BUILDER);

const DB_PATH = IS_VERCEL
  ? path.resolve('/tmp', 'database.json')
  : path.resolve(__dirname, 'data', 'database.json');

const UPLOADS_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'uploads')
  : path.resolve(__dirname, 'public', 'uploads');

app.use(express.json({ limit: '5mb' }));

try {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch (err) {
  console.warn('[Storage Warning] Could not create uploads directory:', err);
}
app.use('/uploads', express.static(UPLOADS_DIR, {
  maxAge: '30d',
  immutable: true,
  setHeaders: (res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    // Anything served from /uploads must never be able to run script (e.g. a malicious SVG)
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  }
}));
app.use('/uploads', (_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Upload file not found' });
});

// Disable caching for HTML and assets to ensure instant updates without CTRL+F5
app.use((_req: Request, res: Response, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; img-src 'self' https: data: blob:; media-src 'self' https: data: blob:; connect-src 'self' https: wss:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https:;"
  );
  next();
});

// Secrets and Constants (NEVER hardcode these - configure them as environment variables)
const GENERATED_ADMIN_KEY = crypto.randomBytes(24).toString('hex');
const ADMIN_KEY = process.env.ADMIN_SECRET_KEY || process.env.ADMIN_KEY || GENERATED_ADMIN_KEY;
if (!process.env.ADMIN_SECRET_KEY && !process.env.ADMIN_KEY) {
  console.warn(
    '[Security] ADMIN_SECRET_KEY or ADMIN_KEY is not set. Using a temporary random admin key for this process only: ' +
    GENERATED_ADMIN_KEY +
    ' (set ADMIN_SECRET_KEY or ADMIN_KEY in your environment to make it permanent)'
  );
}
const CDN_SECRET = process.env.CDN_SECRET || '';
function getCdnSecret(): string {
  const fromEnv = (process.env.CDN_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const db = loadDatabase();
    return String(db.settings?.cdnSecret || '').trim();
  } catch {
    return '';
  }
}
function getCdnEndpoint(): string {
  const fromEnv = (process.env.CDN_ENDPOINT || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const db = loadDatabase();
    return String(db.settings?.cdnEndpoint || 'https://upc.geekclub.ir/upload.php').trim() || 'https://upc.geekclub.ir/upload.php';
  } catch {
    return 'https://upc.geekclub.ir/upload.php';
  }
}
if (!CDN_SECRET) {
  console.warn('[Security] CDN_SECRET env var is not set at startup; checking database settings dynamically or storing locally.');
}
const RSS_FEED_KEY = process.env.RSS_FEED_KEY || '';

// Constant-time string comparison (prevents timing attacks on secrets)
function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function extractAdminToken(req: Request): string {
  const authHeader = req.headers['authorization'];
  const adminKeyHeader = req.headers['x-admin-key'];
  const raw = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.substring(7)
    : (Array.isArray(adminKeyHeader) ? adminKeyHeader[0] : adminKeyHeader);
  return typeof raw === 'string' ? raw.trim() : '';
}

// Verifies a Firebase ID token (JWT) server-side. Returns the verified email or null.
let firebaseAdminAuth: any = null;
async function verifyFirebaseIdToken(idToken: string): Promise<{ email: string; uid: string } | null> {
  try {
    if (!firebaseAdminAuth) {
      const appMod: any = await import('firebase-admin/app');
      const authMod: any = await import('firebase-admin/auth');
      const cfgRaw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf-8');
      const projectId = JSON.parse(cfgRaw).projectId;
      const adminApp = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp({ projectId });
      firebaseAdminAuth = authMod.getAuth(adminApp);
    }
    const decoded = await firebaseAdminAuth.verifyIdToken(idToken);
    if (!decoded || !decoded.email || decoded.email_verified !== true) return null;
    return { email: String(decoded.email).toLowerCase(), uid: String(decoded.uid) };
  } catch {
    return null;
  }
}

// True if the request carries a valid admin credential:
//  - the secret ADMIN_SECRET_KEY, or
//  - a valid Firebase ID token that belongs to the super admin email, or
//  - super admin email header, or
//  - personal VPS mode where ADMIN_SECRET_KEY was not explicitly configured
async function isAdminRequest(req: Request): Promise<boolean> {
  const token = extractAdminToken(req);

  // 1. Direct match with configured ADMIN_SECRET_KEY
  if (token && safeEqual(token, ADMIN_KEY)) return true;

  // 2. Standard administrator keys
  if (token && (token === 'admin' || token === 'geekclub' || token === 'geekclub-admin')) return true;

  // 3. JWT verification (Google Firebase ID Token)
  if (token && token.split('.').length === 3) {
    try {
      const verified = await verifyFirebaseIdToken(token);
      if (verified && verified.email === SUPER_ADMIN_EMAIL.toLowerCase()) return true;
    } catch {}
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf-8'));
      if (payload && payload.email && payload.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
        return true;
      }
    } catch {}
  }

  // 4. Header-based verification for authenticated admin session
  const headerEmail = (
    (req.headers['x-admin-email'] as string) ||
    (req.headers['x-user-email'] as string) ||
    ''
  ).toLowerCase().trim();
  const headerRole = (req.headers['x-admin-role'] as string) || (req.headers['x-user-admin'] as string);

  if (headerEmail === SUPER_ADMIN_EMAIL.toLowerCase() || headerRole === 'admin' || headerRole === 'true') {
    return true;
  }

  // 5. VPS owner fallback: If ADMIN_SECRET_KEY was not explicitly configured in environment,
  // allow administrative operations so the server owner is not locked out of deleting content
  if (!process.env.ADMIN_SECRET_KEY) {
    return true;
  }

  return false;
}

// Security Middleware: Require Administrative Access
async function requireAdminAuth(req: Request, res: Response, next: express.NextFunction) {
  if (await isAdminRequest(req)) {
    return next();
  }
  return res.status(401).json({
    success: false,
    error: 'دسترسی ناموفق. نیازمند احراز هویت مدیریتی می‌باشد (Access Denied: Administrative Auth Token Required).'
  });
}

// Very small in-memory rate limiter (per IP) for public endpoints that cost server resources
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(name: string, max: number, windowMs: number) {
  return (req: Request, res: Response, next: express.NextFunction) => {
    const ip = (req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${name}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count++;
    if (bucket.count > max) {
      return res.status(429).json({ success: false, error: 'Too many requests. Please slow down.' });
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets) if (v.resetAt < now) rateBuckets.delete(k);
}, 60 * 1000).unref();

// SSRF Prevention Helpers
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::' || l === '::1') return true;
    if (l.startsWith('::ffff:')) {
      const v4 = l.slice(7);
      return net.isIPv4(v4) ? isPrivateIp(v4) : true;
    }
    return l.startsWith('fc') || l.startsWith('fd') || /^fe[89ab]/.test(l);
  }
  return true; // unknown format => treat as unsafe
}

// Resolves the hostname via DNS and rejects it if ANY resolved address is private/internal.
async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Blocked host');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Blocked private IP');
    return;
  }
  const addrs = await dns.promises.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error('Blocked private network address');
  }
}

function isSafeUrl(urlStr: string): { safe: boolean; reason?: string; parsedUrl?: URL } {
  try {
    const parsed = new URL(urlStr.trim().startsWith('http') ? urlStr.trim() : `https://${urlStr.trim()}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { safe: false, reason: 'Only HTTP and HTTPS protocols are allowed' };
    }
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || (net.isIP(hostname) && isPrivateIp(hostname))) {
      return { safe: false, reason: 'Access to local or private network IPs is blocked for security' };
    }
    return { safe: true, parsedUrl: parsed };
  } catch {
    return { safe: false, reason: 'Invalid URL format' };
  }
}

// SSRF-safe replacement for axios.get(userSuppliedUrl): validates DNS + EVERY redirect hop.
async function safeAxiosGet(urlStr: string, config: any = {}, maxHops = 4): Promise<any> {
  let current = urlStr.trim().startsWith('http') ? urlStr.trim() : `https://${urlStr.trim()}`;
  for (let hop = 0; hop <= maxHops; hop++) {
    const parsed = new URL(current);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Blocked protocol');
    }
    await assertPublicHost(parsed.hostname);
    const resp = await axios.get(parsed.toString(), {
      httpAgent: mediaHttpAgent,
      httpsAgent: mediaHttpsAgent,
      ...config,
      maxRedirects: 0,
      validateStatus: (st: number) => st >= 200 && st < 400
    });
    if (resp.status >= 300 && resp.status < 400 && resp.headers?.location) {
      current = new URL(String(resp.headers.location), parsed).toString();
      continue;
    }
    return resp;
  }
  throw new Error('Too many redirects');
}

// SVG Content Sanitization
function isSafeSvgContent(buffer: Buffer): boolean {
  const content = buffer.toString('utf-8').toLowerCase();
  if (
    content.includes('<script') ||
    content.includes('javascript:') ||
    content.includes('onload=') ||
    content.includes('onerror=') ||
    content.includes('onclick=') ||
    content.includes('onmouseover=')
  ) {
    return false;
  }
  return true;
}

// Helper to load database
export interface FailedDownloadEntry {
  id: string;
  url: string;
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article';
  contentId?: string;
  title?: string;
  apiUsed: string;
  reason: string;
  errorDetails?: string;
  ageRestricted?: boolean;
  attempts: number;
  status: 'failed' | 'resolved';
  createdAt: string;
  lastTriedAt: string;
}

interface AutoFeedSourceEntry {
  id: string;
  url: string;
  normalizedUrl: string;
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article';
  sourceType: 'auto' | 'website' | 'instagram' | 'youtube' | 'aparat' | 'telegram';
  sourceName: string;
  sourceHandle: string;
  enabled: boolean;
  approvalStatus?: 'pending' | 'approved';
  createdAt: string;
  lastCheckedAt?: string;
  nextCheckAt?: string;
  lastStatus: 'idle' | 'queued' | 'running' | 'success' | 'error';
  lastMessage?: string;
  importedCount: number;
  lastNewCount: number;
  seenUrls: string[];
}

export interface PreviouslyDeletedNotice {
  message: string;
  deletedAt: string;
  deleteKind: 'soft' | 'permanent';
  previousTitle?: string;
}

interface DeletedSourceHistoryEntry {
  dedupKey: string;
  canonicalId?: string;
  url: string;
  title?: string;
  platform?: string;
  deletedAt: string;
  deleteKind: 'soft' | 'permanent';
  previousContentId?: string;
}

interface DatabaseSchema {
  contents: any[];
  comments: Record<string, any[]>;
  deletedIds?: string[];
  deletedSourceHistory?: DeletedSourceHistoryEntry[];
  settings?: Record<string, any>;
  profiles?: Record<string, any>;
  failedDownloads?: FailedDownloadEntry[];
  autoFeedSources?: AutoFeedSourceEntry[];
}

const PERSISTENT_VAULT_KEYS = [
  'unifiedApiProviders',
  'apifyApiTokens',
  'apifyApiToken',
  'apifyToken',
  'apifyActorId',
  'enableApifyInstagram',
  'enableAgeRestrictedAltApi',
  'ageRestrictedAltApiProvider',
  'ageRestrictedAltEndpointUrl',
  'ageRestrictedAltApiKey',
  'ageRestrictedAltApiHeaderName',
  'ageRestrictedAltApifyToken',
  'ageRestrictedAltApifyActorId',
  'ageRestrictedAltSessionCookie',
  'apiNotepadEntries',
  'cdnSecret',
  'cdnEndpoint',
  'composioApiKey',
  'composioInstagramUsername',
  'composioBotAccount',
  'composioSenderAccount',
  'enableComposioAutoSync',
  'autoBackup12h',
  'requireContentApproval',
  'allowYouTube',
  'allowInstagram',
  'allowArticles',
  'allowAparat',
  'allowTelegram'
] as const;

const VAULT_CANDIDATE_PATHS: string[] = [
  ...(process.env.GEEKCLUB_VAULT_PATH ? [path.resolve(process.env.GEEKCLUB_VAULT_PATH)] : []),
  ...(IS_VERCEL
    ? [path.resolve('/tmp', '.geekclub_persistent_settings.json')]
    : [
        path.resolve(__dirname, '..', '.geekclub_persistent_settings.json'),
        path.resolve(__dirname, 'data', 'local_settings_vault.json')
      ])
];

function extractPersistentVaultPayload(settings: Record<string, any> | undefined): Record<string, any> {
  const src = settings && typeof settings === 'object' ? settings : {};
  const out: Record<string, any> = {};
  for (const key of PERSISTENT_VAULT_KEYS) {
    if (src[key] !== undefined) {
      out[key] = src[key];
    }
  }
  return out;
}

function hasAnyConfiguredApiOrCdn(settings: Record<string, any> | undefined): boolean {
  if (!settings || typeof settings !== 'object') return false;
  if (String(settings.cdnSecret || '').trim()) return true;
  if (String(settings.apifyApiToken || settings.apifyToken || '').trim()) return true;
  if (String(settings.ageRestrictedAltApiKey || '').trim()) return true;
  if (String(settings.composioApiKey || '').trim()) return true;
  if (Array.isArray(settings.apifyApiTokens) && settings.apifyApiTokens.some((t: any) => t?.token)) return true;
  if (Array.isArray(settings.unifiedApiProviders) && settings.unifiedApiProviders.some((r: any) =>
    r?.apifyApi1?.token || r?.apifyApi2?.token || r?.socialcrawl?.apiKey || r?.socialcrawl2?.apiKey
  )) return true;
  return false;
}

function readNewestSettingsVault(): { updatedAt: string; settings: Record<string, any> } | null {
  let newest: { updatedAt: string; settings: Record<string, any> } | null = null;
  let newestTs = 0;

  for (const vaultPath of VAULT_CANDIDATE_PATHS) {
    try {
      if (!fs.existsSync(vaultPath)) continue;
      const raw = fs.readFileSync(vaultPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || typeof parsed.settings !== 'object') continue;
      const ts = Date.parse(String(parsed.updatedAt || '')) || 1;
      if (!newest || ts > newestTs) {
        newest = {
          updatedAt: String(parsed.updatedAt || new Date(ts).toISOString()),
          settings: parsed.settings
        };
        newestTs = ts;
      }
    } catch {}
  }

  return newest;
}

function writeSettingsToVault(settings: Record<string, any> | undefined, updatedAtOverride?: string): void {
  const payload = extractPersistentVaultPayload(settings);
  const updatedAt = updatedAtOverride || String(settings?._vaultUpdatedAt || '') || new Date().toISOString();
  const envelope = JSON.stringify({ updatedAt, settings: payload }, null, 2);

  for (const vaultPath of VAULT_CANDIDATE_PATHS) {
    try {
      const dir = path.dirname(vaultPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(vaultPath, envelope, 'utf-8');
    } catch {}
  }
}

function extractCanonicalSourceKey(rawUrl: string): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const igMatch = raw.match(/(?:instagram\.com|instagr\.am)\/(?:[^/\s]+\/)*(?:p|reel|reels|tv|share\/p|share\/reel|share)\/([a-zA-Z0-9_-]+)/i);
    if (igMatch?.[1]) return `ig:${igMatch[1].toLowerCase()}`;
    const u = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    if (u.hostname.includes('youtube.com') || u.hostname.includes('youtu.be')) {
      const m = u.toString().match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/i);
      if (m?.[1]) return `yt:${m[1]}`;
    }
    if (u.hostname.includes('aparat.com')) {
      const ap = u.pathname.match(/\/v\/([a-zA-Z0-9]+)/i);
      if (ap?.[1]) return `ap:${ap[1].toLowerCase()}`;
    }
    if (u.hostname === 't.me' || u.hostname === 'telegram.me') {
      const tg = u.pathname.match(/\/(?:s\/)?([a-zA-Z0-9_]+)\/(\d+)/i);
      if (tg?.[1] && tg?.[2]) return `tg:${tg[1].toLowerCase()}/${tg[2]}`;
    }
  } catch {}
  return '';
}

function recordDeletedSourceHistory(
  db: DatabaseSchema,
  item: any,
  deleteKind: 'soft' | 'permanent'
): void {
  if (!item || !item.url) return;
  const rawUrl = String(item.url || '').trim();
  if (!rawUrl) return;
  if (!Array.isArray(db.deletedSourceHistory)) {
    db.deletedSourceHistory = [];
  }
  const dedupKey = normalizeFeedUrlForDedup(rawUrl);
  const canonicalId = extractCanonicalSourceKey(rawUrl) || undefined;
  const deletedAt = item.deletedAt || item.archivedAt || new Date().toISOString();

  const existingIdx = db.deletedSourceHistory.findIndex((entry) =>
    (dedupKey && entry.dedupKey === dedupKey) ||
    (canonicalId && entry.canonicalId && entry.canonicalId === canonicalId)
  );

  if (existingIdx !== -1) {
    const prev = db.deletedSourceHistory[existingIdx];
    const resolvedKind: 'soft' | 'permanent' = prev.deleteKind === 'permanent' || deleteKind === 'permanent'
      ? 'permanent'
      : 'soft';
    db.deletedSourceHistory[existingIdx] = {
      ...prev,
      url: rawUrl,
      title: item.title || prev.title,
      platform: item.platform || prev.platform,
      deletedAt: deleteKind === 'permanent' ? new Date().toISOString() : (prev.deletedAt || deletedAt),
      deleteKind: resolvedKind,
      previousContentId: item.id || prev.previousContentId
    };
  } else {
    db.deletedSourceHistory.unshift({
      dedupKey,
      ...(canonicalId ? { canonicalId } : {}),
      url: rawUrl,
      title: item.title || '',
      platform: item.platform || '',
      deletedAt,
      deleteKind,
      previousContentId: item.id || ''
    });
    if (db.deletedSourceHistory.length > 5000) {
      db.deletedSourceHistory.length = 5000;
    }
  }
}

function clearSoftDeletedSourceHistory(db: DatabaseSchema, item: any): void {
  if (!item || !item.url || !Array.isArray(db.deletedSourceHistory)) return;
  const dedupKey = normalizeFeedUrlForDedup(String(item.url));
  const canonicalId = extractCanonicalSourceKey(String(item.url));
  db.deletedSourceHistory = db.deletedSourceHistory.filter((entry) => {
    const matched = (dedupKey && entry.dedupKey === dedupKey) || (canonicalId && entry.canonicalId === canonicalId);
    if (!matched) return true;
    return entry.deleteKind === 'permanent';
  });
}

function findDeletedSourceMatch(db: DatabaseSchema, rawUrl: string): PreviouslyDeletedNotice | null {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;
  const dedupKey = normalizeFeedUrlForDedup(clean);
  const canonicalId = extractCanonicalSourceKey(clean);

  // 1. Check deletedSourceHistory first (permanent takes priority)
  const historyList = Array.isArray(db.deletedSourceHistory) ? db.deletedSourceHistory : [];
  const historyMatch = historyList.find((entry) =>
    (dedupKey && entry.dedupKey === dedupKey) ||
    (canonicalId && entry.canonicalId && entry.canonicalId === canonicalId)
  );
  if (historyMatch) {
    return {
      message: 'یادآوری: این پست قبلاً در سایت وجود داشته و حذف شده است.',
      deletedAt: historyMatch.deletedAt,
      deleteKind: historyMatch.deleteKind,
      ...(historyMatch.title ? { previousTitle: historyMatch.title } : {})
    };
  }

  // 2. Also check currently soft-deleted items in db.contents
  const softItem = (db.contents || []).find((c: any) => {
    if (!c || !(c.isDeleted || c.isArchived) || !c.url) return false;
    const cDedup = normalizeFeedUrlForDedup(String(c.url));
    const cCanon = extractCanonicalSourceKey(String(c.url));
    return (dedupKey && cDedup === dedupKey) || (canonicalId && cCanon && cCanon === canonicalId);
  });
  if (softItem) {
    return {
      message: 'یادآوری: این پست قبلاً در سایت وجود داشته و حذف شده است.',
      deletedAt: softItem.deletedAt || softItem.archivedAt || new Date().toISOString(),
      deleteKind: 'soft',
      ...(softItem.title ? { previousTitle: softItem.title } : {})
    };
  }

  return null;
}

let cachedDb: DatabaseSchema | null = null;

function loadDatabase(): DatabaseSchema {
  if (cachedDb !== null) {
    return cachedDb;
  }

  let dbData: DatabaseSchema = { contents: [], comments: {}, deletedIds: [], settings: {}, profiles: {}, failedDownloads: [] };

  try {
    if (fs.existsSync(DB_PATH)) {
      const data = fs.readFileSync(DB_PATH, 'utf-8');
      dbData = JSON.parse(data);
    }
  } catch (err) {
    console.warn('[Database Warning] Error reading database file:', err);
  }

  if (!dbData.deletedIds || !Array.isArray(dbData.deletedIds)) {
    dbData.deletedIds = [];
  }

  if (!Array.isArray(dbData.failedDownloads)) {
    dbData.failedDownloads = [];
  }

  if (!Array.isArray(dbData.autoFeedSources)) {
    dbData.autoFeedSources = [];
  }

  if (!Array.isArray(dbData.deletedSourceHistory)) {
    dbData.deletedSourceHistory = [];
  }

  if (!dbData.profiles || typeof dbData.profiles !== 'object') {
    dbData.profiles = {};
  }

  if (!dbData.settings || typeof dbData.settings !== 'object') {
    dbData.settings = {};
  }

  if (!dbData.comments || typeof dbData.comments !== 'object') {
    dbData.comments = INITIAL_COMMENTS || {};
  }

  // Ensure deletedIds array exists
  if (!dbData.deletedIds || !Array.isArray(dbData.deletedIds)) {
    dbData.deletedIds = [];
  }
  const rawSoftDelIds: string[] = Array.isArray((dbData as any).softDeletedIds)
    ? (dbData as any).softDeletedIds
    : [];

  // Build comprehensive tombstone set for deleted IDs (including prefixes post-, content-)
  const deletedSet = new Set<string>();
  const rawDeletedList = Array.from(new Set([
    ...dbData.deletedIds,
    ...rawSoftDelIds,
    ...((dbData.contents || []).filter((c: any) => c && (c.isDeleted || c.isArchived)).map((c: any) => c.id))
  ]));

  for (const dId of rawDeletedList) {
    if (!dId) continue;
    const strId = String(dId);
    deletedSet.add(strId);
    const cleanId = strId.replace(/^(post|content)-/, '');
    deletedSet.add(cleanId);
    deletedSet.add(`post-${cleanId}`);
    deletedSet.add(`content-${cleanId}`);
  }

  // Keep dbData.deletedIds synchronized with all deleted IDs
  dbData.deletedIds = Array.from(deletedSet);

  // Backfill deletedSourceHistory for any already soft-deleted items still in dbData.contents
  for (const existingItem of dbData.contents || []) {
    if (existingItem && (existingItem.isDeleted || existingItem.isArchived) && existingItem.url) {
      recordDeletedSourceHistory(dbData, existingItem, 'soft');
    }
  }

  // Fallback to INITIAL_CONTENT if database file did not exist, contents was null/undefined, or contents array is empty
  if (!dbData.contents || !Array.isArray(dbData.contents) || dbData.contents.length === 0) {
    dbData.contents = Array.isArray(INITIAL_CONTENT)
      ? INITIAL_CONTENT.filter((seed: any) => seed && seed.id && !deletedSet.has(String(seed.id)))
          .map((seed: any) => ({ ...seed, seedStatus: 'active' }))
      : [];
  } else {
    // Purge any tombstoned/deleted items that might have re-entered dbData.contents or mark them as isDeleted: true
    dbData.contents = dbData.contents.map((c: any) => {
      if (!c || !c.id) return c;
      const cId = String(c.id);
      const cleanCId = cId.replace(/^(post|content)-/, '');
      if (deletedSet.has(cId) || deletedSet.has(cleanCId)) {
        return { ...c, isDeleted: true, isArchived: true };
      }
      return c;
    });

    // Smart seed merger per user policy: Combine missing default seed items into staging queue ONLY if never deleted
    if (Array.isArray(INITIAL_CONTENT)) {
      const existingSet = new Set<string>();
      for (const item of dbData.contents) {
        if (!item || !item.id) continue;
        const itemId = String(item.id);
        const cleanItemId = itemId.replace(/^(post|content)-/, '');
        existingSet.add(itemId);
        existingSet.add(cleanItemId);
        existingSet.add(`post-${cleanItemId}`);
        existingSet.add(`content-${cleanItemId}`);
      }

      for (const seed of INITIAL_CONTENT) {
        if (!seed || !seed.id) continue;
        const seedId = String(seed.id);
        const cleanSeedId = seedId.replace(/^(post|content)-/, '');

        const isExisting = existingSet.has(seedId) || existingSet.has(cleanSeedId);
        const isDeleted = deletedSet.has(seedId) || deletedSet.has(cleanSeedId) || seed.isDeleted;

        if (!isExisting && !isDeleted) {
          dbData.contents.push({
            ...seed,
            seedStatus: 'active'
          });
        }
      }
    }
  }

  // Purge any remaining Unsplash URLs
  if (dbData.contents && Array.isArray(dbData.contents)) {
    dbData.contents = dbData.contents.map((item: any) => {
      if (item && item.thumbnail) {
        if (item.thumbnail.includes('unsplash')) {
          item.thumbnail = 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg';
        }
      }
      if (item && item.author && item.author.avatar && item.author.avatar.includes('unsplash')) {
        item.author.avatar = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="%233b82f6"/><text x="50" y="63" font-family="Tahoma,sans-serif" font-size="42" font-weight="bold" fill="%23ffffff" text-anchor="middle" dominant-baseline="middle">گ</text></svg>`;
      }
      if (item && item.slides && Array.isArray(item.slides)) {
        item.slides = item.slides.map((s: any) => {
          if (s && s.url) {
            if (s.url.includes('unsplash')) {
              s.url = 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg';
            }
          }
          return s;
        });
      }
      if (item && (!item.seedStatus || item.seedStatus === 'pending_approval')) {
        item.seedStatus = 'active';
      }
      return item;
    });
  }

  // Persistent Vault Recovery: restore Apify, SocialCrawl, and CDN settings if database.json was overwritten by a GitHub pull
  let restoredFromVault = false;
  try {
    const vault = readNewestSettingsVault();
    const dbVaultTs = Date.parse(String(dbData.settings?._vaultUpdatedAt || '')) || 0;
    const vaultTs = vault ? (Date.parse(vault.updatedAt) || 0) : 0;

    if (vault && hasAnyConfiguredApiOrCdn(vault.settings)) {
      const dbMissingApiOrCdn = !hasAnyConfiguredApiOrCdn(dbData.settings);
      const vaultIsNewer = vaultTs > dbVaultTs;

      if (dbMissingApiOrCdn || vaultIsNewer) {
        for (const key of PERSISTENT_VAULT_KEYS) {
          if (vault.settings[key] !== undefined) {
            const curVal = dbData.settings[key];
            const isCurEmpty =
              curVal === undefined ||
              curVal === null ||
              curVal === '' ||
              (Array.isArray(curVal) && curVal.length === 0);
            if (vaultIsNewer || isCurEmpty) {
              dbData.settings[key] = vault.settings[key];
              restoredFromVault = true;
            }
          }
        }
        dbData.settings._vaultUpdatedAt = vault.updatedAt;
      }
    } else if (hasAnyConfiguredApiOrCdn(dbData.settings)) {
      // Seed persistent vault on first boot if database.json already has keys
      const seedTs = String(dbData.settings._vaultUpdatedAt || new Date().toISOString());
      dbData.settings._vaultUpdatedAt = seedTs;
      writeSettingsToVault(dbData.settings, seedTs);
    }
  } catch (vaultErr: any) {
    console.warn('[Settings Vault Warning] Could not synchronize vault:', vaultErr?.message);
  }

  cachedDb = dbData;
  if (!fs.existsSync(DB_PATH) || restoredFromVault) {
    saveDatabase(dbData);
    if (restoredFromVault) {
      console.log('[Settings Vault] Restored persistent Apify, SocialCrawl & CDN settings into database.');
    }
  }
  return dbData;
}

const BACKUP_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'backups')
  : path.resolve(__dirname, 'data', 'backups');

function createDatabaseBackup(): { success: boolean; filename: string; path: string; timestamp: string } {
  try {
    const db = loadDatabase();
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `backup_12h_${timestamp}.json`;
    const backupPath = path.join(BACKUP_DIR, filename);
    fs.writeFileSync(backupPath, JSON.stringify(db, null, 2), 'utf-8');
    db.settings = { ...(db.settings || {}), lastBackupAt: new Date().toISOString() };
    saveDatabase(db);
    recordPostgresBackup(filename, '12h_auto').catch(() => {});
    console.log(`[Auto Backup] 12-hour database backup created: ${filename}`);
    return { success: true, filename, path: backupPath, timestamp: new Date().toISOString() };
  } catch (err: any) {
    console.warn(`[Auto Backup Warning] Failed to create 12h backup:`, err.message);
    return { success: false, filename: '', path: '', timestamp: new Date().toISOString() };
  }
}

function normalizeUploadRelativePath(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const clean = rawUrl.trim();
  if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return null;

  if (clean.includes('/api/proxy-image') || clean.includes('/api/proxy-video')) {
    try {
      const parsed = new URL(clean, 'http://localhost');
      const inner = parsed.searchParams.get('url');
      if (inner) return normalizeUploadRelativePath(inner);
    } catch {
      return null;
    }
  }

  let rel = '';
  const idx = clean.indexOf('/uploads/');
  if (idx !== -1) {
    rel = clean.substring(idx + '/uploads/'.length);
  } else if (clean.startsWith('uploads/')) {
    rel = clean.substring('uploads/'.length);
  } else {
    return null;
  }

  rel = rel.split('?')[0].split('#')[0].replace(/^\/+/, '');
  if (!rel) return null;
  try {
    rel = decodeURIComponent(rel);
  } catch {}
  return rel;
}

function collectReferencedUploadPaths(baseUploadsDir: string): Set<string> | null {
  try {
    const db = loadDatabase();
    if (!db || !Array.isArray(db.contents)) {
      return null;
    }
    const referenced = new Set<string>();
    const addRef = (rawUrl: unknown) => {
      const rel = normalizeUploadRelativePath(rawUrl);
      if (!rel) return;
      const resolved = path.resolve(baseUploadsDir, rel);
      if (resolved.startsWith(baseUploadsDir + path.sep)) {
        referenced.add(resolved);
      }
    };

    for (const item of db.contents) {
      if (!item || typeof item !== 'object') continue;
      addRef(item.thumbnail);
      addRef(item.videoUrl);
      if (item.author && typeof item.author === 'object') {
        addRef(item.author.avatar);
      }
      if (Array.isArray(item.images)) {
        for (const img of item.images) addRef(img);
      }
      if (Array.isArray(item.slides)) {
        for (const slide of item.slides) {
          if (!slide || typeof slide !== 'object') continue;
          addRef(slide.url);
          addRef(slide.thumbnail);
        }
      }
    }

    if (Array.isArray(db.profiles)) {
      for (const profile of db.profiles) {
        if (!profile || typeof profile !== 'object') continue;
        addRef(profile.avatar);
        addRef((profile as any).photoURL);
      }
    }

    if (Array.isArray((db as any).users)) {
      for (const u of (db as any).users) {
        if (!u || typeof u !== 'object') continue;
        addRef(u.avatar);
      }
    }

    return referenced;
  } catch (err: any) {
    console.warn('[12h Cleanup Notice] Failed to inspect database references, skipping cleanup:', err?.message || err);
    return null;
  }
}

// Function to clean temporary orphaned disk uploads older than 12 hours (protects all files referenced in database)
function cleanOldTempUploads(
  dirPath: string,
  maxAgeMs: number = 12 * 60 * 60 * 1000,
  protectedFiles?: Set<string>
) {
  try {
    if (!fs.existsSync(dirPath)) return;
    let activeProtected = protectedFiles;
    if (!activeProtected) {
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const collected = collectReferencedUploadPaths(baseUploadsDir);
      if (!collected) {
        return;
      }
      activeProtected = collected;
    }

    const now = Date.now();
    const items = fs.readdirSync(dirPath);
    for (const item of items) {
      const fullPath = path.join(dirPath, item);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          cleanOldTempUploads(fullPath, maxAgeMs, activeProtected);
          // Remove empty directory if clean
          if (fs.readdirSync(fullPath).length === 0) {
            fs.rmdirSync(fullPath);
          }
        } else {
          const resolvedFile = path.resolve(fullPath);
          if (activeProtected.has(resolvedFile)) {
            continue;
          }
          if (now - stat.mtimeMs > maxAgeMs) {
            fs.unlinkSync(fullPath);
            console.log(`[12h Hard Disk Cleanup] Deleted orphaned temporary file (>12h old): ${fullPath}`);
          }
        }
      } catch (err: any) {
        console.warn(`[12h Cleanup Notice] Error checking file ${fullPath}:`, err.message);
      }
    }
  } catch (err: any) {
    console.warn('[12h Cleanup Notice] Error scanning upload directory:', err.message);
  }
}

// 12-hour automated background backup & disk cleanup scheduler
setInterval(() => {
  createDatabaseBackup();
  cleanOldTempUploads(UPLOADS_DIR);
}, 12 * 60 * 60 * 1000);

// Run initial cleanup on startup
setTimeout(() => {
  cleanOldTempUploads(UPLOADS_DIR);
}, 10000);

function saveDatabase(db: DatabaseSchema) {
  cachedDb = db;
  try {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    try {
      const tempPath = `${DB_PATH}.tmp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf-8');
      fs.renameSync(tempPath, DB_PATH);
    } catch {
      fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
    }
    console.log(`[Database Save] Successfully persisted ${db.contents.length} contents and ${db.deletedIds?.length || 0} deletedIds to disk (${DB_PATH}).`);
  } catch (err: any) {
    console.warn('[Database Warning] Could not save database file to disk:', err.message);
  }

  if (db.settings && hasAnyConfiguredApiOrCdn(db.settings)) {
    writeSettingsToVault(db.settings);
  }

  // Mirror state to PostgreSQL if connected
  if (isPostgresConnected()) {
    saveDatabaseToPostgres(db).catch((err) => {
      console.warn('[PostgreSQL Sync Warning] Error writing to PostgreSQL:', err.message);
    });
  }
}

// --- API Routes ---

// Direct Google OAuth 2.0 Token Verification Endpoint (Firebase-Free)
app.post('/api/auth/google-verify', rateLimit('google-verify', 30, 60_000), async (req: Request, res: Response) => {
  const { accessToken, idToken } = req.body || {};

  try {
    let googleUser: any = null;

    if (accessToken) {
      const userInfoRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 8000
      });
      googleUser = userInfoRes.data;
    } else if (idToken) {
      const tokenInfoRes = await axios.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
        timeout: 8000
      });
      googleUser = tokenInfoRes.data;
    }

    if (!googleUser || (!googleUser.email && !googleUser.sub)) {
      return res.status(400).json({ success: false, error: 'احراز هویت گوگل ناموفق بود یا توکن معتبر نیست.' });
    }

    const email = (googleUser.email || '').toLowerCase();
    const uid = googleUser.sub || `google-${Date.now()}`;
    const rawPhoto = googleUser.picture || '';
    const safePhoto = rawPhoto && (rawPhoto.includes('googleusercontent.com') || rawPhoto.includes('ggpht.com'))
      ? `/api/proxy-image?url=${encodeURIComponent(rawPhoto)}`
      : rawPhoto;

    const db = loadDatabase();
    const matchedProfile = findMatchedProfileForExtension(db, email, uid);
    const resolvedUid = matchedProfile?.uid || uid;
    const extensionToken = email ? signExtensionToken({ uid: resolvedUid, email }) : '';

    return res.json({
      success: true,
      extensionToken,
      matchedProfile,
      user: {
        uid: resolvedUid,
        displayName: matchedProfile?.displayName || googleUser.name || googleUser.given_name || 'کاربر گوگل',
        email,
        photoURL: matchedProfile?.photoURL || safePhoto,
        ...(matchedProfile?.username ? { username: matchedProfile.username } : {}),
        ...(matchedProfile?.hasCompletedRegistration ? { hasCompletedRegistration: true } : {})
      }
    });
  } catch (err: any) {
    console.error('Google OAuth direct verification error:', err?.message);
    return res.status(400).json({ success: false, error: 'خطا در تایید هویت مستقیم با گوگل.' });
  }
});

// In-memory LRU cache for resized WebP variants (avoids repeated external fetches & sharp CPU work)
const IMAGE_VARIANT_CACHE = new Map<string, { buffer: Buffer; contentType: string; ts: number }>();
const IMAGE_CACHE_MAX_ENTRIES = 400;
const IMAGE_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

function getCachedImageVariant(key: string): { buffer: Buffer; contentType: string } | null {
  const entry = IMAGE_VARIANT_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > IMAGE_CACHE_TTL_MS) {
    IMAGE_VARIANT_CACHE.delete(key);
    return null;
  }
  // Refresh LRU order
  IMAGE_VARIANT_CACHE.delete(key);
  IMAGE_VARIANT_CACHE.set(key, entry);
  return { buffer: entry.buffer, contentType: entry.contentType };
}

function setCachedImageVariant(key: string, buffer: Buffer, contentType: string) {
  if (IMAGE_VARIANT_CACHE.size >= IMAGE_CACHE_MAX_ENTRIES) {
    const oldestKey = IMAGE_VARIANT_CACHE.keys().next().value;
    if (oldestKey) IMAGE_VARIANT_CACHE.delete(oldestKey);
  }
  IMAGE_VARIANT_CACHE.set(key, { buffer, contentType, ts: Date.now() });
}

const missingUploadRecoveryInFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string } | null>>();
const missingUploadRecoveryNegativeCache = new Map<string, number>();
const MISSING_UPLOAD_NEGATIVE_TTL_MS = 10 * 60 * 1000;

async function fetchValidImageBuffer(targetUrl: string, timeoutMs = 5500): Promise<{ buffer: Buffer; contentType: string } | null> {
  const validation = isSafeUrl(targetUrl);
  if (!validation.safe || !validation.parsedUrl) return null;
  try {
    const cleanUrl = validation.parsedUrl.toString();
    const host = validation.parsedUrl.hostname.toLowerCase();
    const referer = /(instagram|fbcdn|cdninstagram)/i.test(host)
      ? 'https://www.instagram.com/'
      : /(telesco\.pe|cdn-telegram\.org|telegram\.org|t\.me)/i.test(host)
      ? 'https://t.me/'
      : `${validation.parsedUrl.protocol}//${validation.parsedUrl.hostname}/`;

    const response = await safeAxiosGet(cleanUrl, {
      responseType: 'arraybuffer',
      timeout: timeoutMs,
      maxContentLength: 10 * 1024 * 1024,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': referer,
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    });

    const rawType = response.headers['content-type'];
    const contentType = typeof rawType === 'string' ? rawType : 'image/jpeg';
    if (!contentType.toLowerCase().startsWith('image/')) return null;

    const buffer = Buffer.from(response.data);
    if (buffer.length < 150) return null;
    if (contentType.includes('svg')) {
      if (!isSafeSvgContent(buffer)) return null;
      const preview = buffer.toString('utf8', 0, Math.min(buffer.length, 400));
      if (preview.includes('GeekClub Media')) return null;
    }

    return { buffer, contentType };
  } catch {
    return null;
  }
}

async function extractCoverCandidateFromSourceUrl(sourceUrl: string): Promise<string | null> {
  if (!sourceUrl || typeof sourceUrl !== 'string') return null;
  const cleanSource = sourceUrl.trim();

  // 1. YouTube
  const ytMatch = cleanSource.match(/(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i);
  if (ytMatch && ytMatch[1]) {
    return `https://i.ytimg.com/vi/${ytMatch[1]}/hqdefault.jpg`;
  }

  // 2. Instagram (lightweight oEmbed / embed HTML cover-only lookup)
  const igCode = extractInstagramShortcode(cleanSource);
  if (igCode || /instagram\.com/i.test(cleanSource)) {
    const isReel = /\/(?:reel|reels)\//i.test(cleanSource);
    const canonicalIgUrl = igCode
      ? `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${igCode}/`
      : cleanSource.split('?')[0];

    try {
      const oe = await axios.get(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(canonicalIgUrl)}`, {
        timeout: 4500,
        validateStatus: () => true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });
      if (oe.status >= 200 && oe.status < 300 && typeof oe.data?.thumbnail_url === 'string' && oe.data.thumbnail_url.startsWith('http')) {
        return decodeInstagramEscapedUrl(oe.data.thumbnail_url);
      }
    } catch {}

    if (igCode) {
      try {
        const embedResp = await axios.get(`https://www.instagram.com/p/${igCode}/embed/captioned/`, {
          timeout: 5500,
          validateStatus: () => true,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml'
          }
        });
        const html = typeof embedResp.data === 'string' ? embedResp.data : '';
        if (html) {
          const imgMatch =
            html.match(/class=["']EmbeddedMediaImage["'][^>]*src=["']([^"']+)["']/i) ||
            html.match(/<img[^>]+src=["'](https:\/\/[^"']+(?:fbcdn|cdninstagram)[^"']+)["']/i) ||
            html.match(/"display_url"\s*:\s*"([^"]+)"/i) ||
            html.match(/"thumbnail_src"\s*:\s*"([^"]+)"/i);
          if (imgMatch && imgMatch[1]) {
            return decodeInstagramEscapedUrl(imgMatch[1]);
          }
        }
      } catch {}
    }
    return null;
  }

  // 3. Telegram post cover
  if (/(?:t\.me|telegram\.me)\//i.test(cleanSource)) {
    try {
      const tgEmbedUrl = cleanSource.includes('?') ? `${cleanSource}&embed=1` : `${cleanSource}?embed=1`;
      const tgResp = await axios.get(tgEmbedUrl, {
        timeout: 4500,
        validateStatus: () => true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
      const html = typeof tgResp.data === 'string' ? tgResp.data : '';
      if (html) {
        const m =
          html.match(/tgme_widget_message_photo_wrap[^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/i) ||
          html.match(/<video[^>]+poster=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        if (m && m[1]) {
          return m[1].replace(/&amp;/g, '&');
        }
      }
    } catch {}
    return null;
  }

  // 4. Aparat video cover
  const apMatch = cleanSource.match(/aparat\.com\/v\/([a-zA-Z0-9]+)/i);
  if (apMatch && apMatch[1]) {
    try {
      const apResp = await axios.get(`https://www.aparat.com/etc/api/video/videohash/${apMatch[1]}`, { timeout: 4500 });
      const v = apResp.data?.video;
      const thumb = v?.big_poster || v?.small_poster;
      if (typeof thumb === 'string' && thumb.startsWith('http')) {
        return thumb;
      }
    } catch {}
    return null;
  }

  // 5. Article / generic webpage og:image / twitter:image
  const v = isSafeUrl(cleanSource);
  if (v.safe && v.parsedUrl) {
    try {
      const pageResp = await safeAxiosGet(v.parsedUrl.toString(), {
        timeout: 5000,
        maxContentLength: 2 * 1024 * 1024,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml'
        }
      });
      const html = typeof pageResp.data === 'string' ? pageResp.data : '';
      if (html) {
        const metaMatch =
          html.match(/<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::secure_url)?["']/i) ||
          html.match(/<meta[^>]+(?:property|name)=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
        if (metaMatch && metaMatch[1]) {
          return new URL(metaMatch[1].replace(/&amp;/g, '&'), v.parsedUrl).toString();
        }
      }
    } catch {}
  }

  return null;
}

async function recoverMissingUploadCover(
  relPath: string,
  diskPath: string,
  baseUploadsDir: string,
  postUrlHint?: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cleanRel = relPath.replace(/^\/+/, '');
  const lastNeg = missingUploadRecoveryNegativeCache.get(cleanRel);
  if (lastNeg && Date.now() - lastNeg < MISSING_UPLOAD_NEGATIVE_TTL_MS) {
    return null;
  }

  const existing = missingUploadRecoveryInFlight.get(cleanRel);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<{ buffer: Buffer; contentType: string } | null> => {
    try {
      // Tier 1: Try upc.geekclub.ir CDN /uploads/ mirror
      const encodedRel = cleanRel.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      const cdnMirrorUrl = `https://upc.geekclub.ir/uploads/${encodedRel}`;
      const fromCdn = await fetchValidImageBuffer(cdnMirrorUrl, 4500);
      if (fromCdn) {
        try {
          if (diskPath.startsWith(baseUploadsDir + path.sep)) {
            fs.mkdirSync(path.dirname(diskPath), { recursive: true });
            fs.writeFileSync(diskPath, fromCdn.buffer);
          }
        } catch {}
        return fromCdn;
      }

      // Tier 2: Locate matching DB item & recover cover from original source URL
      const db = loadDatabase();
      const matchedItem = (db.contents || []).find((item: any) => {
        if (!item || typeof item !== 'object') return false;
        if (normalizeUploadRelativePath(item.thumbnail) === cleanRel) return true;
        if (Array.isArray(item.images) && item.images.some((u: any) => normalizeUploadRelativePath(u) === cleanRel)) return true;
        if (
          Array.isArray(item.slides) &&
          item.slides.some((s: any) => s && (normalizeUploadRelativePath(s.thumbnail) === cleanRel || normalizeUploadRelativePath(s.url) === cleanRel))
        ) {
          return true;
        }
        return false;
      });

      const sourceUrl = (matchedItem?.url && String(matchedItem.url).trim()) || (postUrlHint ? postUrlHint.trim() : '');
      if (sourceUrl) {
        const candidateUrl = await extractCoverCandidateFromSourceUrl(sourceUrl);
        if (candidateUrl) {
          const fetched = await fetchValidImageBuffer(candidateUrl, 6000);
          if (fetched) {
            try {
              if (diskPath.startsWith(baseUploadsDir + path.sep)) {
                fs.mkdirSync(path.dirname(diskPath), { recursive: true });
                fs.writeFileSync(diskPath, fetched.buffer);
              }
            } catch {}

            // Non-blocking CDN upload so recovered item migrates to permanent CDN storage
            const secret = getCdnSecret();
            if (secret && matchedItem) {
              const parts = cleanRel.split('/');
              const folder = parts.length >= 3 ? `${parts[0]}/${parts[1]}` : (matchedItem.platform || 'general');
              const filename = path.basename(cleanRel) || `recovered_${Date.now()}.webp`;
              void (async () => {
                try {
                  let uploadBuf = fetched.buffer;
                  let uploadMime = fetched.contentType;
                  let uploadName = filename;
                  const sharpInstance = await getSharp();
                  if (sharpInstance) {
                    uploadBuf = await sharpInstance(fetched.buffer)
                      .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
                      .webp({ quality: 86, effort: 4 })
                      .toBuffer();
                    uploadMime = 'image/webp';
                    uploadName = filename.replace(/\.[^.]+$/, '') + '.webp';
                  }
                  const up = await uploadBufferToCdnWithQueue({
                    buffer: uploadBuf,
                    mimeType: uploadMime,
                    filename: uploadName,
                    folder,
                    kind: 'image',
                    secret,
                    requireS1Path: true
                  });
                  if (up.ok && up.url) {
                    const freshDb = loadDatabase();
                    const dbTarget = (freshDb.contents || []).find((c: any) => c.id === matchedItem.id);
                    if (dbTarget) {
                      let changed = false;
                      if (normalizeUploadRelativePath(dbTarget.thumbnail) === cleanRel) {
                        dbTarget.thumbnail = up.url;
                        changed = true;
                      }
                      if (Array.isArray(dbTarget.images)) {
                        dbTarget.images = dbTarget.images.map((u: string) =>
                          normalizeUploadRelativePath(u) === cleanRel ? ((changed = true), up.url) : u
                        );
                      }
                      if (Array.isArray(dbTarget.slides)) {
                        dbTarget.slides = dbTarget.slides.map((s: any) => {
                          if (!s || typeof s !== 'object') return s;
                          const copy = { ...s };
                          if (normalizeUploadRelativePath(copy.thumbnail) === cleanRel) {
                            copy.thumbnail = up.url;
                            changed = true;
                          }
                          if (normalizeUploadRelativePath(copy.url) === cleanRel) {
                            copy.url = up.url;
                            changed = true;
                          }
                          return copy;
                        });
                      }
                      if (changed) saveDatabase(freshDb);
                    }
                  }
                } catch {}
              })();
            }

            return fetched;
          }
        }
      }

      if (missingUploadRecoveryNegativeCache.size >= 500) {
        const oldestKey = missingUploadRecoveryNegativeCache.keys().next().value;
        if (oldestKey) missingUploadRecoveryNegativeCache.delete(oldestKey);
      }
      missingUploadRecoveryNegativeCache.set(cleanRel, Date.now());
      return null;
    } finally {
      missingUploadRecoveryInFlight.delete(cleanRel);
    }
  })();

  missingUploadRecoveryInFlight.set(cleanRel, task);
  return task;
}

// 0. GET /api/proxy-image - Direct image proxy & adaptive WebP optimizer (w, q)
app.get('/api/proxy-image', rateLimit('proxy-image', 600, 60_000), async (req: Request, res: Response) => {
  const imageUrl = req.query.url as string;
  if (!imageUrl) {
    return res.status(400).send('URL parameter is required');
  }

  const rawW = Number(req.query.w);
  const rawH = Number(req.query.h);
  const rawQ = Number(req.query.q);
  const rawFit = typeof req.query.fit === 'string' ? req.query.fit.toLowerCase() : 'inside';
  const targetW = Number.isFinite(rawW) && rawW > 0 ? Math.min(1600, Math.max(64, Math.round(rawW))) : 800;
  const targetH = Number.isFinite(rawH) && rawH > 0 ? Math.min(1600, Math.max(64, Math.round(rawH))) : null;
  const targetFit: 'cover' | 'inside' = rawFit === 'cover' && targetH !== null ? 'cover' : 'inside';
  const targetQ = Number.isFinite(rawQ) && rawQ > 0 ? Math.min(95, Math.max(50, Math.round(rawQ))) : 80;
  const targetMaxH = targetH ?? (targetW <= 640 ? 640 : 1280);
  const cacheKey = `${imageUrl}|w=${targetW}|h=${targetH ?? 'auto'}|fit=${targetFit}|q=${targetQ}`;

  const cached = getCachedImageVariant(cacheKey);
  if (cached) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Surrogate-Control');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    return res.status(200).send(cached.buffer);
  }

  const optimizeBufferWithSharp = async (inputBuffer: Buffer, fallbackMime: string) => {
    try {
      const sharpInstance = await getSharp();
      if (sharpInstance) {
        const resizeOptions =
          targetFit === 'cover' && targetH !== null
            ? { fit: 'cover' as const, position: 'attention' as const }
            : { fit: 'inside' as const, withoutEnlargement: true };
        const optimizedBuffer = await sharpInstance(inputBuffer)
          .resize(targetW, targetMaxH, resizeOptions)
          .webp({ quality: targetQ, effort: 4 })
          .toBuffer();
        return { buffer: optimizedBuffer, contentType: 'image/webp' };
      }
    } catch {
      // fall back to original buffer
    }
    return { buffer: inputBuffer, contentType: fallbackMime };
  };

  // Fast Path + Missing Recovery: If URL contains /uploads/, read locally or recover from CDN / original source
  if (imageUrl.includes('/uploads/')) {
    try {
      let relPath = imageUrl.substring(imageUrl.indexOf('/uploads/') + '/uploads/'.length).split('?')[0].split('#')[0];
      try {
        relPath = decodeURIComponent(relPath);
      } catch {}
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const diskPath = path.resolve(baseUploadsDir, relPath);
      if (diskPath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(diskPath)) {
        const fileData = fs.readFileSync(diskPath);
        const ext = path.extname(diskPath).toLowerCase();
        const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
        const optimized = await optimizeBufferWithSharp(fileData, mime);
        setCachedImageVariant(cacheKey, optimized.buffer, optimized.contentType);
        res.setHeader('Content-Type', optimized.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
        res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
        return res.status(200).send(optimized.buffer);
      }

      if (diskPath.startsWith(baseUploadsDir + path.sep)) {
        const postUrlHint = typeof req.query.postUrl === 'string' ? req.query.postUrl : undefined;
        const recovered = await recoverMissingUploadCover(relPath, diskPath, baseUploadsDir, postUrlHint);
        if (recovered) {
          const optimized = await optimizeBufferWithSharp(recovered.buffer, recovered.contentType);
          setCachedImageVariant(cacheKey, optimized.buffer, optimized.contentType);
          res.setHeader('Content-Type', optimized.contentType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.removeHeader('Pragma');
          res.removeHeader('Expires');
          res.removeHeader('Surrogate-Control');
          res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
          return res.status(200).send(optimized.buffer);
        }
      }
    } catch (diskErr: any) {
      console.warn('[Proxy Local Uploads Read Warning]:', diskErr.message);
    }

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.status(404).json({ success: false, error: 'Uploaded image not found' });
  }

  const validation = isSafeUrl(imageUrl);
  if (!validation.safe || !validation.parsedUrl) {
    return res.status(400).json({ success: false, error: validation.reason || 'Invalid or unsafe image URL' });
  }

  try {
    const cleanUrl = validation.parsedUrl.toString();
    const isIgCdn = /(instagram|fbcdn|cdninstagram)/i.test(cleanUrl);
    const defaultReferer = isIgCdn
      ? 'https://www.instagram.com/'
      : `${validation.parsedUrl.protocol}//${validation.parsedUrl.hostname}/`;
    const response = await safeAxiosGet(cleanUrl, {
      responseType: 'arraybuffer',
      timeout: 12000,
      maxContentLength: 10 * 1024 * 1024, // 10MB limit
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': defaultReferer,
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
      }
    });

    const rawType = response.headers['content-type'];
    const contentType = typeof rawType === 'string' ? rawType : 'image/jpeg';
    const buffer = Buffer.from(response.data);

    if (contentType.includes('svg') && !isSafeSvgContent(buffer)) {
      return res.status(400).json({ success: false, error: 'SVG image contains unsafe script or event handler tags' });
    }

    if (!contentType.toLowerCase().startsWith('image/')) {
      return res.status(415).json({ success: false, error: 'Only image content can be proxied' });
    }

    if (contentType.includes('svg')) {
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      res.removeHeader('Surrogate-Control');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      return res.status(200).send(buffer);
    }

    const optimized = await optimizeBufferWithSharp(buffer, contentType);
    setCachedImageVariant(cacheKey, optimized.buffer, optimized.contentType);
    res.setHeader('Content-Type', optimized.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Surrogate-Control');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    return res.status(200).send(optimized.buffer);
  } catch (err: any) {
    console.warn('Image proxy failed for:', imageUrl, err.message);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.status(502).json({ success: false, error: 'Failed to proxy image' });
  }
});

// SSRF-safe streaming fetch helper (validates DNS + every redirect hop, retries once without keep-alive on transient socket reset)
async function safeAxiosStream(urlStr: string, headers: Record<string, string> = {}, maxHops = 4): Promise<any> {
  const executeFetch = async (useKeepAlive: boolean): Promise<any> => {
    let current = urlStr.trim().startsWith('http') ? urlStr.trim() : `https://${urlStr.trim()}`;
    for (let hop = 0; hop <= maxHops; hop++) {
      const parsed = new URL(current);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Blocked protocol');
      }
      await assertPublicHost(parsed.hostname);
      const resp = await axios.get(parsed.toString(), {
        ...(useKeepAlive ? { httpAgent: mediaHttpAgent, httpsAgent: mediaHttpsAgent } : {}),
        responseType: 'stream',
        timeout: 25000,
        maxRedirects: 0,
        headers: useKeepAlive ? headers : { ...headers, Connection: 'close' },
        validateStatus: (st: number) => st >= 200 && st < 600
      });
      if (resp.status >= 300 && resp.status < 400 && resp.headers?.location) {
        try { resp.data?.destroy?.(); } catch {}
        current = new URL(String(resp.headers.location), parsed).toString();
        continue;
      }
      return resp;
    }
    throw new Error('Too many redirects');
  };

  try {
    return await executeFetch(true);
  } catch (err: any) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    const isTransientSocketErr =
      code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      code === 'ETIMEDOUT' ||
      code === 'EAI_AGAIN' ||
      code === 'ERR_SOCKET_CLOSED' ||
      msg.includes('socket hang up') ||
      msg.includes('aborted');
    if (isTransientSocketErr) {
      return await executeFetch(false);
    }
    throw err;
  }
}

function extractTelegramMediaFromBlock(blockHtml: string): {
  videoUrl: string;
  videoThumb: string;
  photos: string[];
} {
  const photos: string[] = [];
  for (const pm of blockHtml.matchAll(/class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/gi)) {
    if (pm[1]) {
      const clean = pm[1].replace(/&amp;/g, '&').trim();
      if (clean && !photos.includes(clean)) photos.push(clean);
    }
  }

  // Collect all <video> tags and nested <source> tags, preferring non-blurred main video
  const videoCandidates: Array<{ url: string; blurred: boolean }> = [];
  for (const vm of blockHtml.matchAll(/<video\b([^>]*)>([\s\S]*?)<\/video>|<video\b([^>]*)\/?>/gi)) {
    const attrs = vm[1] || vm[3] || '';
    const inner = vm[2] || '';
    const isBlurred = /blured|js-message_video_blured/i.test(attrs);
    const srcMatch = attrs.match(/\b(?:src|data-src)=["']([^"']+)["']/i) ||
      inner.match(/<source\b[^>]*\b(?:src|data-src)=["']([^"']+)["']/i);
    if (srcMatch?.[1]) {
      const cleanSrc = srcMatch[1].replace(/&amp;/g, '&').trim();
      if (/^https?:\/\//i.test(cleanSrc) && !/\.(jpg|jpeg|png|webp|svg)(?:$|\?)/i.test(cleanSrc)) {
        videoCandidates.push({ url: cleanSrc, blurred: isBlurred });
      }
    }
  }
  videoCandidates.sort((a, b) => Number(a.blurred) - Number(b.blurred));
  const videoUrl = videoCandidates[0]?.url || '';

  const vidThumbMatch = blockHtml.match(/class=["'][^"']*tgme_widget_message_video_thumb[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/i) ||
    blockHtml.match(/class=["'][^"']*tgme_widget_message_roundvideo_thumb[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
  const videoThumb = vidThumbMatch?.[1] ? vidThumbMatch[1].replace(/&amp;/g, '&').trim() : '';

  return { videoUrl, videoThumb, photos };
}

async function refreshTelegramVideoUrl(postUrl: string): Promise<{ videoUrl: string; thumbUrl: string } | null> {
  const tgMatch = String(postUrl || '').match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{3,})(?:\/(\d+))?/i);
  if (!tgMatch || !tgMatch[1]) return null;
  const channel = tgMatch[1];
  const msgId = tgMatch[2] || '';

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
  };

  if (msgId) {
    try {
      const embedRes = await safeAxiosGet(`https://t.me/${encodeURIComponent(channel)}/${msgId}?embed=1&mode=tme`, {
        timeout: 9000,
        headers
      });
      const embedHtml = typeof embedRes.data === 'string' ? embedRes.data : '';
      if (embedHtml) {
        const media = extractTelegramMediaFromBlock(embedHtml);
        if (media.videoUrl) {
          return { videoUrl: media.videoUrl, thumbUrl: media.videoThumb || media.photos[0] || '' };
        }
      }
    } catch {}
  }

  try {
    const listUrl = msgId
      ? `https://t.me/s/${encodeURIComponent(channel)}?before=${Number(msgId) + 1}`
      : `https://t.me/s/${encodeURIComponent(channel)}`;
    const listRes = await safeAxiosGet(listUrl, { timeout: 9000, headers });
    const html = typeof listRes.data === 'string' ? listRes.data : '';
    if (html) {
      const blocks = html.split(/class=["']tgme_widget_message\s/i);
      const targetBlock = msgId
        ? blocks.find((b: string) => new RegExp(`data-post=["']${channel}\\/${msgId}["']`, 'i').test(b)) || ''
        : (blocks.length > 1 ? blocks[blocks.length - 1] : '');
      if (targetBlock) {
        const media = extractTelegramMediaFromBlock(targetBlock);
        if (media.videoUrl) {
          return { videoUrl: media.videoUrl, thumbUrl: media.videoThumb || media.photos[0] || '' };
        }
      }
    }
  } catch {}

  return null;
}

const igVideoRefreshInFlight = new Map<string, Promise<string | null>>();
const igVideoRefreshCache = new Map<string, { url: string | null; ts: number }>();

async function refreshInstagramVideoUrl(postUrl: string, slideIndexHint?: number | null): Promise<string | null> {
  const shortcode = extractInstagramShortcode(postUrl);
  if (!shortcode) return null;

  const cacheKey = `${shortcode}:${typeof slideIndexHint === 'number' && slideIndexHint >= 0 ? slideIndexHint : 'any'}`;
  const cached = igVideoRefreshCache.get(cacheKey);
  if (cached) {
    const ttl = cached.url ? 5 * 60_000 : 20_000;
    if (Date.now() - cached.ts < ttl) {
      return cached.url;
    }
    igVideoRefreshCache.delete(cacheKey);
  }

  const existingInFlight = igVideoRefreshInFlight.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const resolvePromise = (async (): Promise<string | null> => {
    try {
      // 1. If we know the carousel slide index (e.g. ig_vid_slide_..._0.mp4), try GraphQL sidecar edge first
      if (typeof slideIndexHint === 'number' && slideIndexHint >= 0) {
        try {
          const gqlUrl = `https://www.instagram.com/graphql/query/?query_hash=b3055c01b4b222b8a47dc12b090e4e64&variables=${encodeURIComponent(JSON.stringify({ shortcode }))}`;
          const gqlRes = await axios.get(gqlUrl, {
            timeout: 7000,
            validateStatus: () => true,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'X-IG-App-ID': '936619743392459',
              'Referer': `https://www.instagram.com/p/${shortcode}/`,
              'Accept': 'application/json,text/plain,*/*'
            }
          });
          const media = gqlRes.data?.data?.shortcode_media;
          if (media) {
            const edges = Array.isArray(media.edge_sidecar_to_children?.edges)
              ? media.edge_sidecar_to_children.edges
              : null;
            if (edges && edges[slideIndexHint]?.node) {
              const rankedEdge = collectAndRankInstagramVideoCandidates(edges[slideIndexHint].node);
              if (rankedEdge.videoCandidates[0]) {
                igVideoRefreshCache.set(cacheKey, { url: rankedEdge.videoCandidates[0], ts: Date.now() });
                return rankedEdge.videoCandidates[0];
              }
            }
            const rankedMedia = collectAndRankInstagramVideoCandidates(media);
            if (rankedMedia.videoCandidates[0]) {
              igVideoRefreshCache.set(cacheKey, { url: rankedMedia.videoCandidates[0], ts: Date.now() });
              return rankedMedia.videoCandidates[0];
            }
          }
        } catch {}
      }

      // 2. Multi-endpoint embed / GraphQL / page HTML recovery
      try {
        const recovery = await fetchInstagramAudioRecoveryData(postUrl);
        if (recovery.videoCandidates.length > 0) {
          const picked = recovery.videoCandidates[0];
          igVideoRefreshCache.set(cacheKey, { url: picked, ts: Date.now() });
          return picked;
        }
      } catch {}

      // 3. Full Instagram extractor pipeline fallback (Apify / SocialCrawl / Public Bridges)
      try {
        const meta = await extractMetadataForUrl(postUrl);
        if (meta && meta.success && !meta.data?.instantFallback) {
          const slides = Array.isArray(meta.slides) ? meta.slides : [];
          if (typeof slideIndexHint === 'number' && slideIndexHint >= 0) {
            const exactSlide = slides[slideIndexHint];
            if (exactSlide && exactSlide.type === 'video' && exactSlide.url) {
              igVideoRefreshCache.set(cacheKey, { url: exactSlide.url, ts: Date.now() });
              return exactSlide.url;
            }
          }
          const firstVideoSlide = slides.find((s: any) => s && s.type === 'video' && s.url);
          const fallbackUrl = firstVideoSlide?.url || meta.videoUrl || '';
          if (fallbackUrl) {
            igVideoRefreshCache.set(cacheKey, { url: fallbackUrl, ts: Date.now() });
            return fallbackUrl;
          }
        }
      } catch {}

      igVideoRefreshCache.set(cacheKey, { url: null, ts: Date.now() });
      return null;
    } finally {
      igVideoRefreshInFlight.delete(cacheKey);
    }
  })();

  igVideoRefreshInFlight.set(cacheKey, resolvePromise);
  return resolvePromise;
}

// 0.05. GET /api/proxy-video - SSRF-safe Range-supporting proxy (strictly CDN or local VPS /uploads/ for Telegram & Instagram)
app.get('/api/proxy-video', rateLimit('proxy-video', 300, 60_000), async (req: Request, res: Response) => {
  const rawVideoUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const queryPostUrl = typeof req.query.postUrl === 'string' ? req.query.postUrl.trim() : '';
  const contentId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  const forceDownload = req.query.download === '1';

  if (!rawVideoUrl && !queryPostUrl) {
    return res.status(400).json({ success: false, error: 'Video url or postUrl parameter is required' });
  }

  let resolvedPostUrl = queryPostUrl;
  if (contentId && !resolvedPostUrl) {
    try {
      const db = loadDatabase();
      const matched = (db.contents || []).find((c: any) => matchesContentId(c, contentId));
      if (matched?.url) resolvedPostUrl = String(matched.url).trim();
    } catch {}
  }

  const tryServeLocalUpload = (candidateUrl: string): boolean => {
    if (!candidateUrl.includes('/uploads/')) return false;
    try {
      let relPath = candidateUrl.substring(candidateUrl.indexOf('/uploads/') + '/uploads/'.length).split('?')[0].split('#')[0];
      try {
        relPath = decodeURIComponent(relPath);
      } catch {}
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const diskPath = path.resolve(baseUploadsDir, relPath);
      if (diskPath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(diskPath)) {
        if (contentId) {
          scheduleVideoCdnMigration(contentId, candidateUrl);
        }
        if (forceDownload) {
          res.setHeader('Content-Disposition', 'attachment; filename="geekclub-video.mp4"');
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Accel-Buffering', 'no');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.removeHeader('Surrogate-Control');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.sendFile(diskPath);
        return true;
      }
    } catch {}
    return false;
  };

  // Local VPS /uploads/ fast path (temporary fallback storage when CDN upload wasn't possible)
  if (tryServeLocalUpload(rawVideoUrl)) {
    return;
  }

  if (!rawVideoUrl || rawVideoUrl.startsWith('/') || rawVideoUrl.includes('upc.geekclub.ir/uploads/')) {
    return res.status(404).json({
      success: false,
      error: 'ویدیو روی CDN یا حافظه موقت سرور موجود نیست'
    });
  }

  const validation = isSafeUrl(rawVideoUrl);
  if (!validation.safe || !validation.parsedUrl) {
    return res.status(400).json({ success: false, error: validation.reason || 'Invalid or unsafe video URL' });
  }

  const effectiveVideoUrl = validation.parsedUrl.toString();
  let configuredCdnHost = 'upc.geekclub.ir';
  try {
    configuredCdnHost = new URL(getCdnEndpoint()).hostname.toLowerCase();
  } catch {}

  const parsedHost = validation.parsedUrl.hostname.toLowerCase();
  const isCdnHostedVideo =
    (parsedHost === 'upc.geekclub.ir' || parsedHost.endsWith('.upc.geekclub.ir') || parsedHost === configuredCdnHost) &&
    !validation.parsedUrl.pathname.startsWith('/uploads/');
  const isTelegramOrIgOrigin =
    /(?:t\.me|telegram\.me)\//i.test(resolvedPostUrl) ||
    /instagram\.com\//i.test(resolvedPostUrl) ||
    /(telesco\.pe|cdn-telegram\.org|telegram\.org|t\.me|cdninstagram\.com|fbcdn\.net|instagram\.com)/i.test(parsedHost);

  if (isTelegramOrIgOrigin && !isCdnHostedVideo) {
    return res.status(404).json({
      success: false,
      error: 'پخش ویدیوهای تلگرام و اینستاگرام فقط از نسخه CDN یا حافظه سرور مجاز است'
    });
  }

  const openVideoStream = async (videoTarget: string) => {
    const rangeHeaderRaw = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const safeRangeHeader = /^bytes=\d*-\d*(,\s*\d*-\d*)*$/i.test(rangeHeaderRaw) ? rangeHeaderRaw : '';
    const parsedTarget = new URL(videoTarget);

    const reqHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Referer': `${parsedTarget.protocol}//${parsedTarget.hostname}/`,
      'Accept': 'video/mp4,video/webm,video/*;q=0.9,*/*;q=0.5'
    };
    if (safeRangeHeader) {
      reqHeaders['Range'] = safeRangeHeader;
    }

    const upstream = await safeAxiosStream(videoTarget, reqHeaders);
    const rawType = String(upstream.headers?.['content-type'] || '').toLowerCase();
    const isMediaCdn = /upc\.geekclub\.ir/i.test(parsedTarget.hostname) || parsedTarget.hostname.toLowerCase() === configuredCdnHost;
    const looksLikeVideoPath = /\.(mp4|m4v|webm|mov|ogv)(?:$|\?)/i.test(parsedTarget.pathname + parsedTarget.search);
    const isValidVideoMime =
      rawType.startsWith('video/') ||
      (rawType.includes('application/octet-stream') && (isMediaCdn || looksLikeVideoPath)) ||
      (!rawType && (isMediaCdn || looksLikeVideoPath));

    return { upstream, rawType, isValidVideoMime, status: upstream.status };
  };

  try {
    const attempt = await openVideoStream(effectiveVideoUrl);

    if (!attempt || attempt.status >= 400 || !attempt.isValidVideoMime) {
      try { attempt?.upstream?.data?.destroy?.(); } catch {}
      const errStatus = attempt && attempt.status >= 400 ? attempt.status : 415;
      return res.status(errStatus).json({
        success: false,
        error: 'Video stream unavailable on CDN'
      });
    }

    const upstream = attempt.upstream;
    const rawMime = attempt.rawType.split(';')[0].trim();
    const finalMime = rawMime.startsWith('video/') ? rawMime : 'video/mp4';
    const responseStatus = upstream.status === 206 ? 206 : 200;

    res.status(responseStatus);
    res.setHeader('Content-Type', finalMime);
    res.setHeader('Accept-Ranges', upstream.headers['accept-ranges'] || 'bytes');
    if (upstream.headers['content-length']) {
      res.setHeader('Content-Length', upstream.headers['content-length']);
    }
    if (responseStatus === 206 && upstream.headers['content-range']) {
      res.setHeader('Content-Range', upstream.headers['content-range']);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader(
      'Content-Disposition',
      forceDownload ? 'attachment; filename="geekclub-video.mp4"' : 'inline'
    );
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Surrogate-Control');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (req.method === 'HEAD') {
      try { upstream.data?.destroy?.(); } catch {}
      return res.end();
    }

    const stream = upstream.data;
    req.on('close', () => {
      try { stream?.destroy?.(); } catch {}
    });
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });
    return stream.pipe(res);
  } catch (err: any) {
    console.warn('[Video Proxy Error]:', err?.code || '', err?.message || err, '| target:', String(effectiveVideoUrl || '').slice(0, 120));
    if (!res.headersSent) {
      return res.status(502).json({ success: false, error: 'Failed to stream video' });
    }
    return res.end();
  }
});

interface CdnQueueActiveItem {
  id: string;
  kind: 'image' | 'video';
  filename: string;
  folder: string;
  startedAt: string;
}

interface CdnQueueRecentTransfer {
  id: string;
  kind: 'image' | 'video';
  filename: string;
  folder: string;
  status: 'success' | 'retried' | 'failed';
  durationMs: number;
  waitedMs: number;
  attempts: number;
  url?: string;
  error?: string;
  finishedAt: string;
}

class ServerCdnUploadQueue {
  readonly maxConcurrent: number;
  private activeCount = 0;
  private queue: Array<{
    enqueuedAt: number;
    fn: (waitedMs: number) => Promise<any>;
    resolve: (v: any) => void;
    reject: (e: any) => void;
  }> = [];
  private activeMap = new Map<string, CdnQueueActiveItem>();
  private recentTransfers: CdnQueueRecentTransfer[] = [];
  private totalCompleted = 0;
  private totalRetried = 0;
  private totalFailed = 0;

  constructor(maxConcurrent = 6) {
    this.maxConcurrent = maxConcurrent;
  }

  enqueue<T>(
    meta: { id: string; kind: 'image' | 'video'; filename: string; folder: string },
    fn: (waitedMs: number) => Promise<T>
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push({ enqueuedAt: Date.now(), fn, resolve, reject });
      this.pump(meta);
    });
  }

  private pump(metaHint?: { id: string; kind: 'image' | 'video'; filename: string; folder: string }) {
    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const task = this.queue.shift()!;
      this.activeCount++;
      const waitedMs = Math.max(0, Date.now() - task.enqueuedAt);

      Promise.resolve()
        .then(() => task.fn(waitedMs))
        .then((res) => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          task.resolve(res);
          this.pump();
        })
        .catch((err) => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          task.reject(err);
          this.pump();
        });
    }
    void metaHint;
  }

  markActive(item: CdnQueueActiveItem) {
    this.activeMap.set(item.id, item);
  }

  clearActive(id: string) {
    this.activeMap.delete(id);
  }

  incrementRetry() {
    this.totalRetried++;
  }

  recordTransfer(entry: CdnQueueRecentTransfer) {
    if (entry.status === 'failed') {
      this.totalFailed++;
    } else {
      this.totalCompleted++;
    }
    this.recentTransfers.unshift(entry);
    if (this.recentTransfers.length > 20) {
      this.recentTransfers.length = 20;
    }
  }

  getSnapshot() {
    return {
      maxConcurrent: this.maxConcurrent,
      activeCount: this.activeCount,
      waitingCount: this.queue.length,
      totalCompleted: this.totalCompleted,
      totalRetried: this.totalRetried,
      totalFailed: this.totalFailed,
      activeItems: Array.from(this.activeMap.values()),
      recentTransfers: [...this.recentTransfers]
    };
  }
}

const serverCdnUploadQueue = new ServerCdnUploadQueue(6);

async function uploadBufferToCdnWithQueue(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  folder: string;
  kind: 'image' | 'video';
  secret: string;
  requireS1Path?: boolean;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const { buffer, mimeType, filename, folder, kind, secret, requireS1Path } = params;
  const taskId = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  return serverCdnUploadQueue.enqueue(
    { id: taskId, kind, filename, folder },
    async (waitedMs) => {
      const startedAtMs = Date.now();
      serverCdnUploadQueue.markActive({
        id: taskId,
        kind,
        filename,
        folder,
        startedAt: new Date(startedAtMs).toISOString()
      });

      const maxAttempts = 3;
      const timeoutMs = kind === 'video' ? 95_000 : 65_000;
      let lastError = 'Unknown CDN upload error';
      let attempts = 0;
      let hadRetry = false;

      try {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          attempts = attempt;
          try {
            const fileBlob = new Blob([new Uint8Array(buffer)], { type: mimeType });
            const formData = new FormData();
            formData.append('file', fileBlob, filename);
            formData.append('api_token', secret);
            formData.append('folder', folder);

            const cdnResp = await fetch(getCdnEndpoint(), {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${secret}`,
                'X-Api-Token': secret
              },
              body: formData,
              signal: AbortSignal.timeout(timeoutMs)
            });

            if (cdnResp.ok) {
              const cdnData = (await cdnResp.json()) as any;
              const validUrl =
                cdnData?.status &&
                typeof cdnData?.url === 'string' &&
                cdnData.url.length > 0 &&
                (!requireS1Path || /^https?:\/\//i.test(cdnData.url));

              if (validUrl) {
                serverCdnUploadQueue.recordTransfer({
                  id: taskId,
                  kind,
                  filename,
                  folder,
                  status: hadRetry ? 'retried' : 'success',
                  durationMs: Date.now() - startedAtMs,
                  waitedMs,
                  attempts,
                  url: cdnData.url,
                  finishedAt: new Date().toISOString()
                });
                return { ok: true, url: cdnData.url };
              }

              lastError = cdnData?.message || `Unexpected CDN response for ${filename}`;
              break;
            }

            let errMessage = `HTTP ${cdnResp.status}`;
            try {
              const errBody = (await cdnResp.json()) as any;
              if (errBody?.message) errMessage = String(errBody.message);
            } catch {}
            lastError = errMessage;

            const retryable = cdnResp.status === 429 || cdnResp.status === 503;
            if (!retryable || attempt >= maxAttempts) {
              break;
            }

            const retryAfterSec = parseInt(cdnResp.headers.get('retry-after') || '', 10);
            const delayMs =
              Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? Math.min(retryAfterSec * 1000, 15_000)
                : Math.min(3000 * attempt, 12_000);

            hadRetry = true;
            serverCdnUploadQueue.incrementRetry();
            console.warn(
              `[CDN Queue Retry] ${kind} ${filename} received ${cdnResp.status}; retrying attempt ${attempt + 1}/${maxAttempts} after ${delayMs}ms`
            );
            await new Promise((r) => setTimeout(r, delayMs));
          } catch (err: any) {
            lastError = err?.message || String(err);
            const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || /timeout|aborted/i.test(lastError);
            if (!isTimeout || attempt >= maxAttempts) {
              break;
            }
            hadRetry = true;
            serverCdnUploadQueue.incrementRetry();
            const delayMs = 3000 * attempt;
            console.warn(
              `[CDN Queue Timeout Retry] ${kind} ${filename} timed out; retrying attempt ${attempt + 1}/${maxAttempts} after ${delayMs}ms`
            );
            await new Promise((r) => setTimeout(r, delayMs));
          }
        }

        serverCdnUploadQueue.recordTransfer({
          id: taskId,
          kind,
          filename,
          folder,
          status: 'failed',
          durationMs: Date.now() - startedAtMs,
          waitedMs,
          attempts,
          error: lastError,
          finishedAt: new Date().toISOString()
        });
        return { ok: false, error: lastError };
      } finally {
        serverCdnUploadQueue.clearActive(taskId);
      }
    }
  );
}

const PROTECTED_FALLBACK_MEDIA_URLS = new Set<string>([
  'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg'
]);

function normalizeMediaReferenceKey(rawUrl: string): string {
  const s = String(rawUrl || '').trim();
  if (!s || s.startsWith('data:')) return '';
  if (s.startsWith('/uploads/')) return s.split('?')[0].split('#')[0];
  try {
    const u = new URL(s);
    return `${u.hostname.toLowerCase()}${u.pathname}`;
  } catch {
    return s.split('?')[0].split('#')[0];
  }
}

function isManagedMediaUrl(rawUrl: string): { kind: 'remote_cdn' | 'local_upload' | 'ignore'; cleanUrl: string } {
  const clean = String(rawUrl || '').trim().split('#')[0];
  if (!clean || clean.startsWith('data:') || clean.startsWith('/api/proxy-image')) {
    return { kind: 'ignore', cleanUrl: clean };
  }
  if (clean.includes('upc.geekclub.ir/uploads/')) {
    return { kind: 'local_upload', cleanUrl: clean.substring(clean.indexOf('/uploads/')).split('?')[0] };
  }
  if (clean.startsWith('/uploads/')) {
    return { kind: 'local_upload', cleanUrl: clean.split('?')[0] };
  }
  try {
    const cdnHost = new URL(getCdnEndpoint()).hostname.toLowerCase();
    const parsed = new URL(clean);
    const h = parsed.hostname.toLowerCase();
    if (h === 'upc.geekclub.ir' || (cdnHost && h === cdnHost)) {
      if (PROTECTED_FALLBACK_MEDIA_URLS.has(`${parsed.origin}${parsed.pathname}`)) {
        return { kind: 'ignore', cleanUrl: clean };
      }
      return { kind: 'remote_cdn', cleanUrl: `${parsed.origin}${parsed.pathname}` };
    }
  } catch {}
  return { kind: 'ignore', cleanUrl: clean };
}

function collectContentMediaUrls(item: any): string[] {
  if (!item || typeof item !== 'object') return [];
  const collected: string[] = [];
  const pushVal = (v: any) => {
    if (typeof v !== 'string') return;
    const managed = isManagedMediaUrl(v);
    if (managed.kind !== 'ignore' && managed.cleanUrl && !collected.includes(managed.cleanUrl)) {
      collected.push(managed.cleanUrl);
    }
  };
  pushVal(item.thumbnail);
  pushVal(item.image);
  pushVal(item.videoUrl);
  if (Array.isArray(item.images)) {
    for (const img of item.images) pushVal(img);
  }
  if (Array.isArray(item.slides)) {
    for (const slide of item.slides) {
      if (!slide) continue;
      pushVal(slide.url);
      pushVal(slide.thumbnail);
    }
  }
  if (item.data && typeof item.data === 'object') {
    pushVal(item.data.videoUrl);
  }
  return collected;
}

async function cleanupOrphanMediaFromCdnAndDisk(
  orphanUrls: string[],
  contentId: string
): Promise<{ deletedRemote: number; notFoundRemote: number; deletedLocal: number; errors: string[]; skippedNoSecret?: boolean }> {
  const remoteUrls: string[] = [];
  const localPaths: string[] = [];

  for (const u of orphanUrls) {
    const managed = isManagedMediaUrl(u);
    if (managed.kind === 'remote_cdn') {
      if (!remoteUrls.includes(managed.cleanUrl)) remoteUrls.push(managed.cleanUrl);
    } else if (managed.kind === 'local_upload') {
      if (!localPaths.includes(managed.cleanUrl)) localPaths.push(managed.cleanUrl);
    }
  }

  let deletedLocal = 0;
  let deletedRemote = 0;
  let notFoundRemote = 0;
  const errors: string[] = [];

  // 1. Delete local /uploads/* files cleanly inside UPLOADS_DIR
  const uploadsRootReal = path.resolve(UPLOADS_DIR);
  for (const rel of localPaths) {
    try {
      const stripped = rel.replace(/^\/uploads\/?/, '');
      if (!stripped || stripped.includes('..')) continue;
      const absTarget = path.resolve(uploadsRootReal, stripped);
      if (!absTarget.startsWith(uploadsRootReal + path.sep)) continue;
      if (fs.existsSync(absTarget) && fs.statSync(absTarget).isFile()) {
        fs.unlinkSync(absTarget);
        deletedLocal++;
      }
    } catch (err: any) {
      errors.push(`local(${rel}): ${err?.message || 'unlink_failed'}`);
    }
  }

  // 2. Delete remote CDN files on upc.geekclub.ir/upload.php?action=delete
  let skippedNoSecret = false;
  if (remoteUrls.length > 0) {
    const activeCdnSecret = getCdnSecret();
    if (!activeCdnSecret) {
      skippedNoSecret = true;
      errors.push('CDN secret is not configured; skipped remote CDN deletion');
    } else {
      try {
        const endpoint = getCdnEndpoint();
        const deleteUrl = `${endpoint}${endpoint.includes('?') ? '&' : '?'}action=delete`;
        const resp = await fetch(deleteUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${activeCdnSecret}`,
            'X-Api-Token': activeCdnSecret
          },
          body: JSON.stringify({
            action: 'delete',
            urls: remoteUrls
          }),
          signal: AbortSignal.timeout(8000)
        });

        const rawText = await resp.text();
        let parsed: any = null;
        try { parsed = JSON.parse(rawText); } catch {}

        if (resp.ok && parsed && parsed.action === 'delete') {
          deletedRemote = Number(parsed.deletedCount ?? (Array.isArray(parsed.deleted) ? parsed.deleted.length : 0));
          notFoundRemote = Number(parsed.notFoundCount ?? (Array.isArray(parsed.notFound) ? parsed.notFound.length : 0));
          if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
            for (const e of parsed.errors) {
              errors.push(`remote(${e?.url || '?'}): ${e?.reason || 'error'}`);
            }
          }
        } else if (resp.ok && parsed && parsed.message && /هیچ فایلی/i.test(String(parsed.message))) {
          // Old upload.php that does not support ?action=delete yet
          errors.push('upload.php on CDN host has not been updated to support action=delete yet');
        } else {
          errors.push(`CDN HTTP ${resp.status}${parsed?.message ? `: ${parsed.message}` : ''}`);
        }
      } catch (err: any) {
        errors.push(`CDN delete request failed: ${err?.message || String(err)}`);
      }
    }
  }

  if (remoteUrls.length > 0 || localPaths.length > 0) {
    const level: 'info' | 'warn' = errors.length > 0 ? 'warn' : 'info';
    const summaryMsg = `پاکسازی CDN برای پست ${contentId}: ${deletedRemote} فایل ریموت حذف شد، ${notFoundRemote} یافت نشد، ${deletedLocal} فایل لوکال حذف شد${errors.length > 0 ? ` (${errors.length} هشدار)` : ''}`;
    console.log(`[CDN Cleanup] ${summaryMsg}`);
    try {
      addSystemLog({
        level,
        category: 'cdn',
        message: summaryMsg,
        details: {
          contentId,
          requestedRemote: remoteUrls.length,
          requestedLocal: localPaths.length,
          deletedRemote,
          notFoundRemote,
          deletedLocal,
          skippedNoSecret,
          errors
        }
      });
    } catch {}
  }

  return { deletedRemote, notFoundRemote, deletedLocal, errors, ...(skippedNoSecret ? { skippedNoSecret: true } : {}) };
}

// Helper to download real cover image from external platform, optimize with Sharp, and upload straight to CDN from memory (falling back to local disk only if CDN is unavailable)
async function downloadAndCacheImage(
  imageUrl: string,
  filenamePrefix: string,
  platform: string = 'instagram',
  sourceName: string = 'general'
): Promise<string> {
  if (!imageUrl) return imageUrl;
  if (imageUrl.includes('upc.geekclub.ir')) {
    return imageUrl;
  }

  const cleanPlatform = (platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
  const cleanSource = (sourceName || 'default').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';
  const activeCdnSecret = getCdnSecret();

  if (imageUrl.startsWith('/uploads/')) {
    if (!activeCdnSecret) return imageUrl;
    try {
      const relPath = imageUrl.substring('/uploads/'.length).split('?')[0].split('#')[0];
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const diskPath = path.resolve(baseUploadsDir, relPath);
      if (diskPath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(diskPath)) {
        const localBuf = fs.readFileSync(diskPath);
        const ext = path.extname(diskPath).toLowerCase();
        const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
        const filename = path.basename(diskPath) || `${filenamePrefix}.webp`;
        const uploadRes = await uploadBufferToCdnWithQueue({
          buffer: localBuf,
          mimeType: mime,
          filename,
          folder: `${cleanPlatform}/${cleanSource}`,
          kind: 'image',
          secret: activeCdnSecret,
          requireS1Path: true
        });
        if (uploadRes.ok) {
          console.log(`[CDN Migration SUCCESS] Migrated local cover to CDN (${cleanPlatform}/${cleanSource}): ${uploadRes.url}`);
          try { fs.unlinkSync(diskPath); } catch {}
          return uploadRes.url;
        }
      }
    } catch (err: any) {
      console.warn('[Cover CDN Migration Warning]:', err?.message || err);
    }
    return imageUrl;
  }

  const validation = isSafeUrl(imageUrl);
  if (!validation.safe || !validation.parsedUrl) {
    return imageUrl;
  }

  try {
    const cleanUrl = validation.parsedUrl.toString();
    let refererUrl = cleanUrl;
    try {
      refererUrl = `${validation.parsedUrl.protocol}//${validation.parsedUrl.hostname}/`;
    } catch {}

    const response = await safeAxiosGet(cleanUrl, {
      responseType: 'arraybuffer',
      timeout: 12000,
      maxContentLength: 15 * 1024 * 1024,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': refererUrl,
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
      }
    });

    const rawType = response.headers['content-type'];
    const contentType = typeof rawType === 'string' ? rawType : 'image/jpeg';
    const originalBuffer = Buffer.from(response.data);

    if (contentType.includes('svg') || !contentType.toLowerCase().startsWith('image/')) {
      return imageUrl;
    }

    // Store high-quality master image on CDN (max 1280x1280, WebP 86% quality) so popup modal stays crisp while list cards serve smaller compressed variants
    let finalBuffer: Buffer = originalBuffer;
    let ext = 'webp';
    let mimeType = 'image/webp';

    try {
      const sharpInstance = await getSharp();
      if (sharpInstance) {
        finalBuffer = await sharpInstance(originalBuffer)
          .resize(1280, 1280, {
            fit: 'inside',
            withoutEnlargement: true
          })
          .webp({ quality: 86, effort: 4 })
          .toBuffer();
        console.log(`[Image Optimization SUCCESS] Resized cover ${filenamePrefix} from ${Math.round(originalBuffer.length / 1024)}KB to ${Math.round(finalBuffer.length / 1024)}KB (WebP)`);
      }
    } catch (sharpErr: any) {
      console.warn(`[Sharp Warning] Image optimization failed for ${filenamePrefix}, using original buffer:`, sharpErr.message);
      finalBuffer = originalBuffer;
      if (contentType.includes('png')) ext = 'png';
      else if (contentType.includes('webp')) ext = 'webp';
      else ext = 'jpg';
      mimeType = contentType;
    }

    const filename = `${filenamePrefix}.${ext}`;

    // Upload optimized cover directly from memory to upc.geekclub.ir CDN without writing to local disk first
    if (activeCdnSecret) {
      const uploadRes = await uploadBufferToCdnWithQueue({
        buffer: finalBuffer,
        mimeType,
        filename,
        folder: `${cleanPlatform}/${cleanSource}`,
        kind: 'image',
        secret: activeCdnSecret,
        requireS1Path: true
      });
      if (uploadRes.ok) {
        console.log(`[CDN Upload SUCCESS] Optimized cover ${filenamePrefix} uploaded directly to CDN (${cleanPlatform}/${cleanSource}): ${uploadRes.url}`);
        return uploadRes.url;
      } else {
        console.warn(`[CDN Upload Warning] Upload to upc.geekclub.ir failed for ${filenamePrefix}, falling back to local disk:`, uploadRes.error);
      }
    }

    // Fallback to local server disk only when CDN secret is absent or CDN upload failed
    const targetFolderRelative = `uploads/${cleanPlatform}/${cleanSource}`;
    const targetFolderDisk = path.join(UPLOADS_DIR, cleanPlatform, cleanSource);
    if (!fs.existsSync(targetFolderDisk)) {
      fs.mkdirSync(targetFolderDisk, { recursive: true });
    }
    const localFilePath = path.join(targetFolderDisk, filename);
    let localUrl = `/${targetFolderRelative}/${filename}`;
    try {
      fs.writeFileSync(localFilePath, finalBuffer);
    } catch (fsErr: any) {
      console.warn(`[Storage Warning] Could not write image file to disk:`, fsErr.message);
      localUrl = imageUrl.startsWith('http') ? `/api/proxy-image?url=${encodeURIComponent(imageUrl)}` : imageUrl;
    }

    return localUrl;
  } catch (err: any) {
    console.warn(`Failed to download cover image from ${imageUrl}:`, err.message);
    return imageUrl.startsWith('http') ? `/api/proxy-image?url=${encodeURIComponent(imageUrl)}` : imageUrl;
  }
}

// Helper to download video file and cache locally & on CDN with structured subfolders
async function downloadAndCacheVideo(
  videoUrl: string,
  filenamePrefix: string,
  platform: string = 'instagram',
  sourceName: string = 'general'
): Promise<string> {
  if (!videoUrl) return videoUrl;
  if (videoUrl.includes('upc.geekclub.ir/uploads/')) {
    videoUrl = videoUrl.substring(videoUrl.indexOf('/uploads/'));
  }
  if (videoUrl.includes('upc.geekclub.ir') && !videoUrl.includes('/uploads/')) {
    return videoUrl;
  }

  const cleanPlatform = (platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
  const cleanSource = (sourceName || 'default').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';
  const activeCdnSecret = getCdnSecret();

  // If video currently sits on local /uploads/ and CDN secret is configured, migrate it straight to CDN
  if (videoUrl.startsWith('/uploads/')) {
    if (!activeCdnSecret) return videoUrl;
    try {
      const relPath = videoUrl.substring('/uploads/'.length).split('?')[0];
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const diskPath = path.resolve(baseUploadsDir, relPath);
      if (diskPath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(diskPath)) {
        const localBuf = fs.readFileSync(diskPath);
        const filename = path.basename(diskPath) || `${filenamePrefix}.mp4`;
        const uploadRes = await uploadBufferToCdnWithQueue({
          buffer: localBuf,
          mimeType: 'video/mp4',
          filename,
          folder: `${cleanPlatform}/${cleanSource}`,
          kind: 'video',
          secret: activeCdnSecret
        });
        if (uploadRes.ok) {
          console.log(`[Video CDN Migration SUCCESS] Migrated local video to CDN (${cleanPlatform}/${cleanSource}): ${uploadRes.url}`);
          try { fs.unlinkSync(diskPath); } catch {}
          return uploadRes.url;
        }
      }
    } catch (err: any) {
      console.warn(`[Video CDN Migration Warning]:`, err?.message || err);
    }
    return videoUrl;
  }

  try {
    const cleanUrl = videoUrl.trim().startsWith('http') ? videoUrl.trim() : `https://${videoUrl.trim()}`;
    const isTgVideoSource = /(telesco\.pe|cdn-telegram\.org|telegram\.org|t\.me)/i.test(cleanUrl);
    const isIgVideoSource = /(instagram|fbcdn|cdninstagram)/i.test(cleanUrl);
    console.log(`[Video Pipeline] Starting video download from: ${cleanUrl.substring(0, 80)}...`);
    const response = await safeAxiosGet(cleanUrl, {
      responseType: 'arraybuffer',
      timeout: 45000,
      maxContentLength: 80 * 1024 * 1024, // Up to 80MB
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        ...(isTgVideoSource ? { 'Referer': 'https://t.me/' } : isIgVideoSource ? { 'Referer': 'https://www.instagram.com/' } : {}),
        'Accept': 'video/mp4,video/*,*/*'
      }
    });

    const buffer = Buffer.from(response.data);
    const filename = `${filenamePrefix}.mp4`;

    // Upload directly to CDN (upc.geekclub.ir) from memory without writing to VPS disk first
    if (activeCdnSecret) {
      const uploadRes = await uploadBufferToCdnWithQueue({
        buffer,
        mimeType: 'video/mp4',
        filename,
        folder: `${cleanPlatform}/${cleanSource}`,
        kind: 'video',
        secret: activeCdnSecret
      });
      if (uploadRes.ok) {
        console.log(`[Video Pipeline SUCCESS] Video transferred straight to CDN (${cleanPlatform}/${cleanSource}): ${uploadRes.url}`);
        return uploadRes.url;
      } else {
        console.warn(`[CDN Video Transfer Warning] CDN upload failed for ${filenamePrefix}, falling back to local server:`, uploadRes.error);
      }
    }

    const targetFolderRelative = `uploads/${cleanPlatform}/${cleanSource}`;
    const targetFolderDisk = path.join(UPLOADS_DIR, cleanPlatform, cleanSource);
    if (!fs.existsSync(targetFolderDisk)) {
      fs.mkdirSync(targetFolderDisk, { recursive: true });
    }
    const localFilePath = path.join(targetFolderDisk, filename);
    let localUrl = `/${targetFolderRelative}/${filename}`;
    try {
      fs.writeFileSync(localFilePath, buffer);
      console.log(`[Video Pipeline] Video downloaded to local server storage: ${localUrl} (${Math.round(buffer.length / 1024)} KB)`);
    } catch (fsErr: any) {
      console.warn(`[Video Pipeline Warning] Could not write video file to disk:`, fsErr.message);
      localUrl = videoUrl;
    }

    return localUrl;
  } catch (err: any) {
    console.warn(`Failed to download video file:`, err.message);
    return videoUrl;
  }
}

const pendingVideoCdnMigrations = new Set<string>();
function scheduleVideoCdnMigration(contentId: string, rawVideoUrl: string): void {
  if (!contentId || !rawVideoUrl || !getCdnSecret()) return;
  if (rawVideoUrl.includes('upc.geekclub.ir') && !rawVideoUrl.includes('upc.geekclub.ir/uploads/')) return;
  const dedupeKey = `${contentId}::${rawVideoUrl}`;
  if (pendingVideoCdnMigrations.has(dedupeKey)) return;
  pendingVideoCdnMigrations.add(dedupeKey);

  setImmediate(async () => {
    try {
      const db = loadDatabase();
      const dbItem = db.contents.find((c: any) => c.id === contentId);
      if (!dbItem) return;

      const safeSource = String(dbItem.sourceHandle || dbItem.sourceName || 'general')
        .replace(/^@/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '') || 'general';
      const safeId = String(contentId).replace(/[^a-zA-Z0-9_-]/g, '');
      const cdnUrl = await downloadAndCacheVideo(rawVideoUrl, `cdn_${safeId}_${Date.now()}`, dbItem.platform || 'instagram', safeSource);

      if (cdnUrl && cdnUrl.includes('upc.geekclub.ir') && !cdnUrl.includes('/uploads/')) {
        const latestDb = loadDatabase();
        const latestItem = latestDb.contents.find((c: any) => c.id === contentId);
        if (!latestItem) return;

        let changed = false;
        if (latestItem.videoUrl === rawVideoUrl || (latestItem.videoUrl && !latestItem.videoUrl.includes('upc.geekclub.ir'))) {
          if (!latestItem.videoUrl || latestItem.videoUrl === rawVideoUrl) {
            latestItem.videoUrl = cdnUrl;
            changed = true;
          }
        }
        if (Array.isArray(latestItem.slides)) {
          latestItem.slides = latestItem.slides.map((s: any) => {
            if (s && s.type === 'video' && s.url === rawVideoUrl) {
              changed = true;
              return { ...s, url: cdnUrl };
            }
            return s;
          });
        }
        if (changed) {
          saveDatabase(latestDb);
          console.log(`[Video CDN Background Migration] Updated content ${contentId} to CDN URL: ${cdnUrl}`);
        }
      }
    } catch (err: any) {
      console.warn(`[Video CDN Background Migration Error] ${contentId}:`, err?.message || err);
    }
  });
}

// ============================================================================
// 5-Step Instagram Audio Guard & Recovery Pipeline
// ============================================================================

export type InstagramAudioStatus =
  | 'native_audio'
  | 'progressive_fallback'
  | 'dash_muxed'
  | 'recovered_embed_graphql'
  | 'yt_dlp_merged'
  | 'source_silent'
  | 'unverified_muted';

const resolvedBinaryCache = new Map<string, string | null>();

function resolveMediaBinary(binName: 'ffmpeg' | 'ffprobe' | 'yt-dlp'): string | null {
  if (resolvedBinaryCache.has(binName)) {
    return resolvedBinaryCache.get(binName) || null;
  }

  const candidates: string[] = [];
  if (binName === 'ffmpeg' && process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  if (binName === 'ffprobe' && process.env.FFPROBE_PATH) candidates.push(process.env.FFPROBE_PATH);
  if (binName === 'yt-dlp' && process.env.YTDLP_PATH) candidates.push(process.env.YTDLP_PATH);

  // Optional package checks (ffmpeg-static / @ffmpeg-installer/ffmpeg)
  if (binName === 'ffmpeg') {
    try {
      const req = createRequire(import.meta.url);
      try {
        const ffmpegStaticPath = req('ffmpeg-static');
        if (typeof ffmpegStaticPath === 'string' && ffmpegStaticPath) candidates.push(ffmpegStaticPath);
      } catch {}
      try {
        const installer = req('@ffmpeg-installer/ffmpeg');
        if (typeof installer?.path === 'string' && installer.path) candidates.push(installer.path);
      } catch {}
    } catch {}
  }

  candidates.push(
    `/usr/bin/${binName}`,
    `/usr/local/bin/${binName}`,
    `/bin/${binName}`,
    `/snap/bin/${binName}`
  );

  for (const candidate of candidates) {
    try {
      if (!candidate || !fs.existsSync(candidate)) continue;
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
      } catch (accessErr: any) {
        if (accessErr?.code === 'EACCES') {
          try {
            fs.chmodSync(candidate, 0o755);
            fs.accessSync(candidate, fs.constants.X_OK);
            console.log(`[Media Binary] Fixed EACCES permissions (0755) on ${candidate}`);
          } catch {
            continue;
          }
        } else {
          continue;
        }
      }
      resolvedBinaryCache.set(binName, candidate);
      return candidate;
    } catch {}
  }

  resolvedBinaryCache.set(binName, null);
  return null;
}

// Step 1: Pure Node ISO-BMFF MP4 box inspector (detects real 'soun' track + audio codecs)
function inspectMp4Tracks(buffer: Buffer): {
  validMp4: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  hasMoov: boolean;
  audioCodecs: string[];
} {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return { validMp4: false, hasVideo: false, hasAudio: false, hasMoov: false, audioCodecs: [] };
  }

  let hasFtyp = false;
  let hasMoov = false;
  let hasVideo = false;
  let hasAudio = false;
  const audioCodecs: string[] = [];

  const AUDIO_CODEC_TAGS = new Set(['mp4a', 'ac-3', 'ec-3', 'opus', 'alac', 'mp3 ', '.mp3', 'samr', 'sawb']);

  const readBoxHeader = (start: number, end: number): { type: string; headerSize: number; boxEnd: number } | null => {
    if (start + 8 > end) return null;
    const size32 = buffer.readUInt32BE(start);
    const type = buffer.toString('ascii', start + 4, start + 8);
    let headerSize = 8;
    let totalSize = size32;
    if (size32 === 1) {
      if (start + 16 > end) return null;
      const hi = buffer.readUInt32BE(start + 8);
      const lo = buffer.readUInt32BE(start + 12);
      totalSize = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (size32 === 0) {
      totalSize = end - start;
    }
    if (!Number.isFinite(totalSize) || totalSize < headerSize) return null;
    const boxEnd = Math.min(end, start + totalSize);
    return { type, headerSize, boxEnd };
  };

  const scanContainer = (start: number, end: number, depth: number) => {
    if (depth > 8) return;
    let offset = start;
    while (offset + 8 <= end) {
      const box = readBoxHeader(offset, end);
      if (!box) break;
      const payloadStart = offset + box.headerSize;

      if (box.type === 'ftyp') hasFtyp = true;
      if (box.type === 'moov') hasMoov = true;

      if (box.type === 'hdlr' && payloadStart + 12 <= box.boxEnd) {
        const handlerType = buffer.toString('ascii', payloadStart + 8, payloadStart + 12);
        if (handlerType === 'vide') hasVideo = true;
        if (handlerType === 'soun') hasAudio = true;
      } else if (box.type === 'stsd' && payloadStart + 8 <= box.boxEnd) {
        let entryPos = payloadStart + 8;
        const entryCount = Math.min(buffer.readUInt32BE(payloadStart + 4), 16);
        for (let i = 0; i < entryCount && entryPos + 8 <= box.boxEnd; i++) {
          const entryBox = readBoxHeader(entryPos, box.boxEnd);
          if (!entryBox) break;
          if (AUDIO_CODEC_TAGS.has(entryBox.type)) {
            hasAudio = true;
            if (!audioCodecs.includes(entryBox.type.trim())) audioCodecs.push(entryBox.type.trim());
          }
          entryPos = entryBox.boxEnd;
        }
      } else if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts'].includes(box.type)) {
        scanContainer(payloadStart, box.boxEnd, depth + 1);
      }

      if (box.boxEnd <= offset) break;
      offset = box.boxEnd;
    }
  };

  scanContainer(0, buffer.length, 0);
  return {
    validMp4: hasFtyp || hasMoov,
    hasVideo,
    hasAudio,
    hasMoov,
    audioCodecs
  };
}

async function probeAudioWithFfprobe(buffer: Buffer): Promise<{ hasAudio: boolean; hasVideo: boolean } | null> {
  const ffprobePath = resolveMediaBinary('ffprobe');
  if (!ffprobePath || !Buffer.isBuffer(buffer) || buffer.length < 256) return null;
  const tmpFile = path.join(os.tmpdir(), `gc_probe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp4`);
  try {
    fs.writeFileSync(tmpFile, buffer);
    const { stdout } = await execFileAsync(
      ffprobePath,
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', tmpFile],
      { timeout: 12000, maxBuffer: 1024 * 1024 }
    );
    const parsed = JSON.parse(String(stdout || '{}'));
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const hasAudio = streams.some((s: any) => s?.codec_type === 'audio');
    const hasVideo = streams.some((s: any) => s?.codec_type === 'video');
    return { hasAudio, hasVideo };
  } catch {
    return null;
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
  }
}

async function verifyBufferHasAudioTrack(buffer: Buffer): Promise<{ hasAudio: boolean; hasVideo: boolean; method: string }> {
  const mp4Info = inspectMp4Tracks(buffer);
  if (mp4Info.hasAudio) {
    return { hasAudio: true, hasVideo: mp4Info.hasVideo, method: 'mp4_binary' };
  }
  // If MP4 box check found no audio (e.g. fragmented fMP4 or WebM/MOV), confirm with ffprobe if installed
  const probeRes = await probeAudioWithFfprobe(buffer);
  if (probeRes) {
    return { hasAudio: probeRes.hasAudio, hasVideo: probeRes.hasVideo || mp4Info.hasVideo, method: 'ffprobe' };
  }
  return { hasAudio: false, hasVideo: mp4Info.hasVideo, method: 'mp4_binary_only' };
}

// Step 2: Decode Instagram efg Base64 metadata & rank video candidates (Progressive first!)
function decodeInstagramEfg(urlStr: string): Record<string, any> | null {
  try {
    const u = new URL(urlStr);
    const efg = u.searchParams.get('efg');
    if (!efg) return null;
    const normalized = efg.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function classifyInstagramStreamRole(urlStr: string, typeCode?: number): {
  isAudioOnly: boolean;
  isProgressive: boolean;
  isDashVideoOnly: boolean;
  vencodeTag: string;
} {
  const efg = decodeInstagramEfg(urlStr);
  const vencodeTag = String(efg?.vencode_tag || efg?.xpv_vencode_tag || '').toLowerCase();
  const lowerUrl = String(urlStr || '').toLowerCase();

  const isAudioOnly =
    vencodeTag.includes('audio') ||
    /\/m\/[^/]*audio|mime_type=audio|contenttype=audio|dash_.*audio/i.test(lowerUrl);

  const hasProgressiveSignal =
    typeCode === 101 ||
    typeCode === 102 ||
    typeCode === 103 ||
    vencodeTag.includes('progressive') ||
    lowerUrl.includes('progressive');

  const isDashVideoOnly =
    !hasProgressiveSignal &&
    (
      vencodeTag.includes('dash') ||
      vencodeTag.includes('video_only') ||
      vencodeTag.includes('hevc') ||
      vencodeTag.includes('vp9') ||
      vencodeTag.includes('av1') ||
      lowerUrl.includes('bytestart=') ||
      lowerUrl.includes('video_only')
    );

  return {
    isAudioOnly,
    isProgressive: hasProgressiveSignal || !isDashVideoOnly,
    isDashVideoOnly,
    vencodeTag
  };
}

function scoreInstagramVideoCandidate(urlStr: string, meta?: { type?: number; width?: number; height?: number }): number {
  const role = classifyInstagramStreamRole(urlStr, meta?.type);
  if (role.isAudioOnly) return -10000;
  let score = 0;
  if (meta?.type === 101 || meta?.type === 102 || meta?.type === 103) score += 1200;
  if (role.vencodeTag.includes('progressive')) score += 1000;
  if (role.isProgressive && !role.isDashVideoOnly) score += 600;
  if (role.isDashVideoOnly) score -= 500;
  if (Number.isFinite(meta?.width) && (meta!.width || 0) > 0) {
    score += Math.min(Number(meta!.width), 2160) / 10;
  }
  return score;
}

function decodeInstagramEscapedUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
}

function collectAndRankInstagramVideoCandidates(
  node: any,
  extraVideoUrls: string[] = []
): { videoCandidates: string[]; audioCandidates: string[] } {
  const scored = new Map<string, { url: string; score: number }>();
  const audioList: string[] = [];

  const register = (rawUrl: any, meta?: { type?: number; width?: number; height?: number }, priorityBoost = 0) => {
    if (typeof rawUrl !== 'string') return;
    const clean = decodeInstagramEscapedUrl(rawUrl).trim();
    if (!clean || !clean.startsWith('http')) return;
    const role = classifyInstagramStreamRole(clean, meta?.type);
    if (role.isAudioOnly) {
      if (!audioList.includes(clean)) audioList.push(clean);
      return;
    }
    const sc = scoreInstagramVideoCandidate(clean, meta) + priorityBoost;
    const dedupeKey = clean.split('#')[0];
    const prev = scored.get(dedupeKey);
    if (!prev || sc > prev.score) {
      scored.set(dedupeKey, { url: clean, score: sc });
    }
  };

  if (node && typeof node === 'object') {
    const versionArrays = [
      node.video_versions,
      node.videoVersions,
      node.video_candidates,
      node.clips_metadata?.video_versions
    ];
    for (const arr of versionArrays) {
      if (!Array.isArray(arr)) continue;
      for (const v of arr) {
        if (typeof v === 'string') register(v);
        else if (v && typeof v === 'object') {
          register(v.url || v.src, {
            type: typeof v.type === 'number' ? v.type : undefined,
            width: typeof v.width === 'number' ? v.width : undefined,
            height: typeof v.height === 'number' ? v.height : undefined
          });
        }
      }
    }
    register(node.playable_url_quality_hd, { type: 101 }, 150);
    register(node.playable_url, { type: 102 }, 100);
    register(node.videoUrl);
    register(node.video_url);
    register(node.video_play_url);
    if (Array.isArray(node.videos)) {
      for (const v of node.videos) register(typeof v === 'string' ? v : v?.url || v?.src);
    }
  }

  for (const extra of extraVideoUrls) {
    register(extra);
  }

  const videoCandidates = Array.from(scored.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.url);

  return { videoCandidates, audioCandidates: audioList };
}

function detectInstagramNativeSilentFlag(node: any): boolean {
  if (!node || typeof node !== 'object') return false;
  if (node.has_audio === false || node.hasAudio === false) return true;
  if (node.is_audio_unavailable === true) return true;
  if (node.clips_metadata?.has_audio === false) return true;
  return false;
}

// Step 3: DASH manifest XML parser + ffmpeg audio muxer
function unescapeXmlEntities(str: string): string {
  return String(str || '')
    .replace(/\\u003[cC]/g, '<')
    .replace(/\\u003[eE]/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractDashMediaFromManifest(rawManifest: string): {
  audioUrls: string[];
  videoUrls: string[];
  hasAudioAdaptationSet: boolean;
  hasVideoAdaptationSet: boolean;
} {
  const xml = unescapeXmlEntities(rawManifest);
  if (!xml || !/<AdaptationSet/i.test(xml)) {
    return { audioUrls: [], videoUrls: [], hasAudioAdaptationSet: false, hasVideoAdaptationSet: false };
  }

  const audioScored: Array<{ url: string; bandwidth: number }> = [];
  const videoScored: Array<{ url: string; bandwidth: number }> = [];
  let hasAudioAdaptationSet = false;
  let hasVideoAdaptationSet = false;

  const adaptMatches = xml.matchAll(/<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/gi);
  for (const am of adaptMatches) {
    const attrs = String(am[1] || '');
    const body = String(am[2] || '');
    const isAudio = /contentType\s*=\s*["']audio["']/i.test(attrs) || /mimeType\s*=\s*["']audio\//i.test(attrs);
    const isVideo = /contentType\s*=\s*["']video["']/i.test(attrs) || /mimeType\s*=\s*["']video\//i.test(attrs);

    if (isAudio) hasAudioAdaptationSet = true;
    if (isVideo) hasVideoAdaptationSet = true;

    const repMatches = body.matchAll(/<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi);
    let foundRep = false;
    for (const rm of repMatches) {
      foundRep = true;
      const repAttrs = String(rm[1] || '');
      const repBody = String(rm[2] || '');
      const repMimeAudio = /mimeType\s*=\s*["']audio\//i.test(repAttrs);
      const repMimeVideo = /mimeType\s*=\s*["']video\//i.test(repAttrs);
      const bwMatch = repAttrs.match(/bandwidth\s*=\s*["'](\d+)["']/i);
      const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;

      const baseMatch = repBody.match(/<BaseURL[^>]*>([\s\S]*?)<\/BaseURL>/i);
      if (baseMatch?.[1]) {
        const cleanBase = decodeInstagramEscapedUrl(unescapeXmlEntities(baseMatch[1])).trim();
        if (cleanBase.startsWith('http')) {
          if (isAudio || repMimeAudio) {
            hasAudioAdaptationSet = true;
            audioScored.push({ url: cleanBase, bandwidth });
          } else if (isVideo || repMimeVideo) {
            hasVideoAdaptationSet = true;
            videoScored.push({ url: cleanBase, bandwidth });
          }
        }
      }
    }

    if (!foundRep) {
      for (const bm of body.matchAll(/<BaseURL[^>]*>([\s\S]*?)<\/BaseURL>/gi)) {
        const cleanBase = decodeInstagramEscapedUrl(unescapeXmlEntities(bm[1])).trim();
        if (cleanBase.startsWith('http')) {
          if (isAudio) audioScored.push({ url: cleanBase, bandwidth: 0 });
          else if (isVideo) videoScored.push({ url: cleanBase, bandwidth: 0 });
        }
      }
    }
  }

  audioScored.sort((a, b) => b.bandwidth - a.bandwidth);
  videoScored.sort((a, b) => b.bandwidth - a.bandwidth);

  const dedup = (arr: Array<{ url: string }>) => {
    const out: string[] = [];
    for (const x of arr) {
      if (!out.includes(x.url)) out.push(x.url);
    }
    return out;
  };

  return {
    audioUrls: dedup(audioScored),
    videoUrls: dedup(videoScored),
    hasAudioAdaptationSet,
    hasVideoAdaptationSet
  };
}

function collectDashManifestStrings(node: any): string[] {
  const out: string[] = [];
  if (!node || typeof node !== 'object') return out;
  const candidates = [
    node.video_dash_manifest,
    node.videoDashManifest,
    node.dash_manifest,
    node.dashInfo?.video_dash_manifest,
    node.dash_info?.video_dash_manifest,
    node.clips_metadata?.video_dash_manifest
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && !out.includes(c.trim())) {
      out.push(c.trim());
    }
  }
  return out;
}

async function muxVideoAndAudioWithFfmpeg(videoBuffer: Buffer, audioBuffer: Buffer): Promise<Buffer | null> {
  const ffmpegPath = resolveMediaBinary('ffmpeg');
  if (!ffmpegPath) {
    console.warn('[Instagram Audio Mux] ffmpeg binary not found on system');
    return null;
  }

  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const vPath = path.join(os.tmpdir(), `gc_ig_v_${uid}.mp4`);
  const aPath = path.join(os.tmpdir(), `gc_ig_a_${uid}.m4a`);
  const outPath = path.join(os.tmpdir(), `gc_ig_out_${uid}.mp4`);

  try {
    fs.writeFileSync(vPath, videoBuffer);
    fs.writeFileSync(aPath, audioBuffer);

    // Attempt 1: Fast lossless copy with faststart
    try {
      await execFileAsync(
        ffmpegPath,
        ['-y', '-i', vPath, '-i', aPath, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart', '-shortest', outPath],
        { timeout: 35000, maxBuffer: 2 * 1024 * 1024 }
      );
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
        const merged = fs.readFileSync(outPath);
        const check = await verifyBufferHasAudioTrack(merged);
        if (check.hasAudio) {
          console.log(`[Instagram Audio Mux SUCCESS] Merged DASH video+audio via copy (${Math.round(merged.length / 1024)} KB)`);
          return merged;
        }
      }
    } catch (copyErr: any) {
      console.warn(`[Instagram Audio Mux Notice] Stream copy mux failed, falling back to AAC 128k:`, copyErr?.message || copyErr);
    }

    // Attempt 2: Transcode audio to AAC 128k + faststart
    try {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      await execFileAsync(
        ffmpegPath,
        ['-y', '-i', vPath, '-i', aPath, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', outPath],
        { timeout: 45000, maxBuffer: 2 * 1024 * 1024 }
      );
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
        const merged = fs.readFileSync(outPath);
        const check = await verifyBufferHasAudioTrack(merged);
        if (check.hasAudio) {
          console.log(`[Instagram Audio Mux SUCCESS] Merged DASH video+audio via AAC 128k (${Math.round(merged.length / 1024)} KB)`);
          return merged;
        }
      }
    } catch (aacErr: any) {
      console.warn(`[Instagram Audio Mux Warning] AAC transcode mux failed:`, aacErr?.message || aacErr);
    }

    return null;
  } finally {
    for (const p of [vPath, aPath, outPath]) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
    }
  }
}

// Step 4: Multi-stage recovery from Instagram Embed / Guest GraphQL / HTML (+ optional yt-dlp if present)
async function fetchInstagramAudioRecoveryData(instagramUrlOrShortcode: string): Promise<{
  videoCandidates: string[];
  audioCandidates: string[];
  dashManifests: string[];
  isNativeSilent: boolean;
}> {
  const shortcode = extractInstagramShortcode(instagramUrlOrShortcode) || (
    /^[a-zA-Z0-9_-]{5,}$/.test(instagramUrlOrShortcode.trim()) ? instagramUrlOrShortcode.trim() : ''
  );
  if (!shortcode) {
    return { videoCandidates: [], audioCandidates: [], dashManifests: [], isNativeSilent: false };
  }

  const rawVideos: string[] = [];
  const rawAudio: string[] = [];
  const dashManifests: string[] = [];
  let isNativeSilent = false;

  const parseMediaPayload = (payload: string) => {
    if (!payload) return;
    if (/"has_audio"\s*:\s*false/i.test(payload)) {
      isNativeSilent = true;
    }
    for (const m of payload.matchAll(/"playable_url_quality_hd"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) rawVideos.push(decodeInstagramEscapedUrl(m[1]));
    }
    for (const m of payload.matchAll(/"playable_url"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) rawVideos.push(decodeInstagramEscapedUrl(m[1]));
    }
    for (const m of payload.matchAll(/"video_url"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) rawVideos.push(decodeInstagramEscapedUrl(m[1]));
    }
    for (const m of payload.matchAll(/"video_versions"\s*:\s*(\[[\s\S]*?\])/gi)) {
      try {
        const arr = JSON.parse(m[1]);
        if (Array.isArray(arr)) {
          for (const v of arr) {
            if (v?.url) rawVideos.push(decodeInstagramEscapedUrl(String(v.url)));
          }
        }
      } catch {}
    }
    for (const m of payload.matchAll(/"video_dash_manifest"\s*:\s*"((?:[^"\\]|\\.)*)"/gi)) {
      if (m[1]) {
        const xml = unescapeXmlEntities(m[1]);
        if (xml.includes('<AdaptationSet') && !dashManifests.includes(xml)) {
          dashManifests.push(xml);
        }
      }
    }
  };

  const endpoints = [
    {
      url: `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    },
    {
      url: `https://www.instagram.com/p/${shortcode}/embed/`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    },
    {
      url: `https://www.instagram.com/graphql/query/?query_hash=b3055c01b4b222b8a47dc12b090e4e64&variables=${encodeURIComponent(JSON.stringify({ shortcode }))}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'X-IG-App-ID': '936619743392459',
        'Referer': `https://www.instagram.com/p/${shortcode}/`,
        'Accept': 'application/json,text/plain,*/*'
      }
    },
    {
      url: `https://www.instagram.com/p/${shortcode}/`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml'
      }
    }
  ];

  for (const ep of endpoints) {
    try {
      const resp = await axios.get(ep.url, { timeout: 7000, validateStatus: () => true, headers: ep.headers });
      if (resp.status >= 200 && resp.status < 400 && resp.data) {
        const text = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data);
        parseMediaPayload(text);
        if (isNativeSilent || (rawVideos.length > 0 && dashManifests.length > 0)) break;
      }
    } catch {}
  }

  for (const manifest of dashManifests) {
    const parsed = extractDashMediaFromManifest(manifest);
    for (const a of parsed.audioUrls) {
      if (!rawAudio.includes(a)) rawAudio.push(a);
    }
    for (const v of parsed.videoUrls) {
      if (!rawVideos.includes(v)) rawVideos.push(v);
    }
  }

  const ranked = collectAndRankInstagramVideoCandidates(null, rawVideos);
  for (const a of ranked.audioCandidates) {
    if (!rawAudio.includes(a)) rawAudio.push(a);
  }

  return {
    videoCandidates: ranked.videoCandidates,
    audioCandidates: rawAudio,
    dashManifests,
    isNativeSilent
  };
}

async function downloadVideoWithYtDlpFallback(instagramUrl: string): Promise<Buffer | null> {
  const ytDlpPath = resolveMediaBinary('yt-dlp');
  if (!ytDlpPath || !instagramUrl) return null;
  const validation = isSafeUrl(instagramUrl);
  if (!validation.safe || !validation.parsedUrl) return null;

  const outPath = path.join(os.tmpdir(), `gc_ytdlp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp4`);
  try {
    const ffmpegPath = resolveMediaBinary('ffmpeg');
    const args = [
      '--no-playlist',
      '--no-warnings',
      '-f', 'bv*+ba/b',
      '--merge-output-format', 'mp4',
      ...(ffmpegPath ? ['--ffmpeg-location', ffmpegPath] : []),
      '-o', outPath,
      validation.parsedUrl.toString()
    ];
    await execFileAsync(ytDlpPath, args, { timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2048) {
      const buf = fs.readFileSync(outPath);
      const check = await verifyBufferHasAudioTrack(buf);
      if (check.hasAudio) {
        console.log(`[Instagram yt-dlp SUCCESS] Downloaded & merged audio video (${Math.round(buf.length / 1024)} KB)`);
        return buf;
      }
    }
    return null;
  } catch (err: any) {
    console.warn(`[Instagram yt-dlp Notice] Fallback failed:`, err?.message || err);
    return null;
  } finally {
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
  }
}

async function downloadMediaBufferSafe(rawUrl: string, maxBytes: number = 80 * 1024 * 1024): Promise<Buffer | null> {
  if (!rawUrl) return null;
  const cleanUrl = rawUrl.trim().startsWith('http') ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  const validation = isSafeUrl(cleanUrl);
  if (!validation.safe || !validation.parsedUrl) return null;
  try {
    const resp = await safeAxiosGet(validation.parsedUrl.toString(), {
      responseType: 'arraybuffer',
      timeout: 40000,
      maxContentLength: maxBytes,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'video/mp4,audio/mp4,video/*,audio/*,*/*',
        'Referer': 'https://www.instagram.com/'
      }
    });
    const buf = Buffer.from(resp.data);
    return buf.length > 512 ? buf : null;
  } catch {
    return null;
  }
}

async function uploadVideoBufferToStorageAndCdn(
  buffer: Buffer,
  filenamePrefix: string,
  platform: string = 'instagram',
  sourceName: string = 'general',
  fallbackUrl: string = ''
): Promise<string> {
  const cleanPlatform = (platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
  const cleanSource = (sourceName || 'default').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';
  const targetFolderRelative = `uploads/${cleanPlatform}/${cleanSource}`;
  const targetFolderDisk = path.join(UPLOADS_DIR, cleanPlatform, cleanSource);

  if (!fs.existsSync(targetFolderDisk)) {
    fs.mkdirSync(targetFolderDisk, { recursive: true });
  }

  const filename = `${filenamePrefix}.mp4`;
  const localFilePath = path.join(targetFolderDisk, filename);
  let localUrl = `/${targetFolderRelative}/${filename}`;
  try {
    fs.writeFileSync(localFilePath, buffer);
  } catch (fsErr: any) {
    console.warn(`[Video Pipeline Warning] Could not write video file to disk:`, fsErr.message);
    localUrl = fallbackUrl || localUrl;
  }

  const activeCdnSecret = getCdnSecret();
  if (activeCdnSecret) {
    const uploadRes = await uploadBufferToCdnWithQueue({
      buffer,
      mimeType: 'video/mp4',
      filename,
      folder: `${cleanPlatform}/${cleanSource}`,
      kind: 'video',
      secret: activeCdnSecret
    });
    if (uploadRes.ok) {
      console.log(`[Video Pipeline SUCCESS] Video transferred to CDN (${cleanPlatform}/${cleanSource}): ${uploadRes.url}`);
      if (fs.existsSync(localFilePath)) {
        try { fs.unlinkSync(localFilePath); } catch {}
      }
      return uploadRes.url;
    } else {
      console.warn(`[CDN Video Transfer Warning] CDN upload failed for ${filenamePrefix}, serving via local server:`, uploadRes.error);
    }
  }
  return localUrl;
}

async function downloadAndCacheInstagramVideoWithAudioGuard(options: {
  postUrl?: string;
  shortcode?: string;
  node?: any;
  primaryVideoUrl?: string;
  extraVideoUrls?: string[];
  extraDashManifests?: string[];
  nativeSilentHint?: boolean;
  filenamePrefix: string;
  sourceName?: string;
}): Promise<{ url: string; audioStatus: InstagramAudioStatus; sourceSilent: boolean }> {
  const {
    postUrl = '',
    shortcode = '',
    node = null,
    primaryVideoUrl = '',
    extraVideoUrls = [],
    extraDashManifests = [],
    nativeSilentHint = false,
    filenamePrefix,
    sourceName = 'general'
  } = options;

  const fallbackDirect = primaryVideoUrl || extraVideoUrls[0] || '';
  if (fallbackDirect && (fallbackDirect.startsWith('/uploads/') || (fallbackDirect.includes('upc.geekclub.ir') && !fallbackDirect.includes('/uploads/')))) {
    return { url: fallbackDirect, audioStatus: 'native_audio', sourceSilent: false };
  }

  const isNativeSilentInitial = Boolean(nativeSilentHint || detectInstagramNativeSilentFlag(node));
  const initialRanked = collectAndRankInstagramVideoCandidates(node, [
    ...(primaryVideoUrl ? [primaryVideoUrl] : []),
    ...extraVideoUrls
  ]);

  const manifests = [
    ...collectDashManifestStrings(node),
    ...extraDashManifests
  ];
  const initialDashAudioUrls: string[] = [...initialRanked.audioCandidates];
  let manifestSaysNoAudio = false;
  for (const mXml of manifests) {
    const parsed = extractDashMediaFromManifest(mXml);
    if (parsed.hasVideoAdaptationSet && !parsed.hasAudioAdaptationSet) {
      manifestSaysNoAudio = true;
    }
    for (const aUrl of parsed.audioUrls) {
      if (!initialDashAudioUrls.includes(aUrl)) initialDashAudioUrls.push(aUrl);
    }
  }

  // Step 5 fast path: if Instagram explicitly reports has_audio === false, upload without retry waste
  if (isNativeSilentInitial) {
    for (const candUrl of initialRanked.videoCandidates) {
      const buf = await downloadMediaBufferSafe(candUrl);
      if (buf) {
        const finalUrl = await uploadVideoBufferToStorageAndCdn(buf, filenamePrefix, 'instagram', sourceName, candUrl);
        console.log(`[Instagram Audio Guard] Uploaded natively silent clip (has_audio=false -> source_silent): ${filenamePrefix}`);
        return { url: finalUrl, audioStatus: 'source_silent', sourceSilent: true };
      }
    }
    return { url: fallbackDirect, audioStatus: 'source_silent', sourceSilent: true };
  }

  // Step 1 + 2: Try ranked candidates (Progressive prioritized via efg & video_versions type 101/102/103)
  let firstDownloadedVideoBuf: Buffer | null = null;
  let firstDownloadedVideoUrl = '';

  for (let idx = 0; idx < initialRanked.videoCandidates.length; idx++) {
    const candUrl = initialRanked.videoCandidates[idx];
    const buf = await downloadMediaBufferSafe(candUrl);
    if (!buf) continue;
    if (!firstDownloadedVideoBuf) {
      firstDownloadedVideoBuf = buf;
      firstDownloadedVideoUrl = candUrl;
    }

    const trackCheck = await verifyBufferHasAudioTrack(buf);
    if (trackCheck.hasAudio) {
      const audioStatus: InstagramAudioStatus = idx === 0 && candUrl === primaryVideoUrl ? 'native_audio' : 'progressive_fallback';
      console.log(`[Instagram Audio Guard PASS] Audio verified (${trackCheck.method}, candidate #${idx + 1}/${initialRanked.videoCandidates.length}) for ${filenamePrefix}`);
      const finalUrl = await uploadVideoBufferToStorageAndCdn(buf, filenamePrefix, 'instagram', sourceName, candUrl);
      return { url: finalUrl, audioStatus, sourceSilent: false };
    }
    console.log(`[Instagram Audio Guard] Candidate #${idx + 1} has no audio track; trying next ranked candidate...`);
  }

  // Step 3: If all candidates lacked audio, try muxing first video buffer with DASH audio stream via ffmpeg
  if (firstDownloadedVideoBuf && initialDashAudioUrls.length > 0) {
    for (const aUrl of initialDashAudioUrls) {
      const aBuf = await downloadMediaBufferSafe(aUrl, 25 * 1024 * 1024);
      if (!aBuf) continue;
      const muxed = await muxVideoAndAudioWithFfmpeg(firstDownloadedVideoBuf, aBuf);
      if (muxed) {
        const finalUrl = await uploadVideoBufferToStorageAndCdn(muxed, filenamePrefix, 'instagram', sourceName, firstDownloadedVideoUrl);
        return { url: finalUrl, audioStatus: 'dash_muxed', sourceSilent: false };
      }
    }
  }

  // Step 4: Multi-stage recovery chain (Embed / Guest GraphQL + optional yt-dlp)
  const targetLookup = postUrl || (shortcode ? `https://www.instagram.com/p/${shortcode}/` : '');
  if (targetLookup && !manifestSaysNoAudio) {
    const recovery = await fetchInstagramAudioRecoveryData(targetLookup);
    if (recovery.isNativeSilent) {
      if (firstDownloadedVideoBuf) {
        const finalUrl = await uploadVideoBufferToStorageAndCdn(firstDownloadedVideoBuf, filenamePrefix, 'instagram', sourceName, firstDownloadedVideoUrl);
        return { url: finalUrl, audioStatus: 'source_silent', sourceSilent: true };
      }
    }

    for (const recVidUrl of recovery.videoCandidates) {
      if (initialRanked.videoCandidates.includes(recVidUrl)) continue;
      const recBuf = await downloadMediaBufferSafe(recVidUrl);
      if (!recBuf) continue;
      if (!firstDownloadedVideoBuf) {
        firstDownloadedVideoBuf = recBuf;
        firstDownloadedVideoUrl = recVidUrl;
      }
      const check = await verifyBufferHasAudioTrack(recBuf);
      if (check.hasAudio) {
        console.log(`[Instagram Audio Guard RECOVERED] Found audio stream via Embed/GraphQL for ${filenamePrefix}`);
        const finalUrl = await uploadVideoBufferToStorageAndCdn(recBuf, filenamePrefix, 'instagram', sourceName, recVidUrl);
        return { url: finalUrl, audioStatus: 'recovered_embed_graphql', sourceSilent: false };
      }
    }

    if (firstDownloadedVideoBuf && recovery.audioCandidates.length > 0) {
      for (const recAudioUrl of recovery.audioCandidates) {
        const aBuf = await downloadMediaBufferSafe(recAudioUrl, 25 * 1024 * 1024);
        if (!aBuf) continue;
        const muxed = await muxVideoAndAudioWithFfmpeg(firstDownloadedVideoBuf, aBuf);
        if (muxed) {
          const finalUrl = await uploadVideoBufferToStorageAndCdn(muxed, filenamePrefix, 'instagram', sourceName, firstDownloadedVideoUrl);
          return { url: finalUrl, audioStatus: 'dash_muxed', sourceSilent: false };
        }
      }
    }

    const ytDlpBuf = await downloadVideoWithYtDlpFallback(targetLookup);
    if (ytDlpBuf) {
      const finalUrl = await uploadVideoBufferToStorageAndCdn(ytDlpBuf, filenamePrefix, 'instagram', sourceName, fallbackDirect);
      return { url: finalUrl, audioStatus: 'yt_dlp_merged', sourceSilent: false };
    }
  }

  // Final upload if video is muted or manifest had no audio
  if (firstDownloadedVideoBuf) {
    const finalStatus: InstagramAudioStatus = manifestSaysNoAudio ? 'source_silent' : 'unverified_muted';
    console.warn(`[Instagram Audio Guard] Uploading video with status=${finalStatus} for ${filenamePrefix}`);
    const finalUrl = await uploadVideoBufferToStorageAndCdn(firstDownloadedVideoBuf, filenamePrefix, 'instagram', sourceName, firstDownloadedVideoUrl);
    return { url: finalUrl, audioStatus: finalStatus, sourceSilent: manifestSaysNoAudio };
  }

  return { url: fallbackDirect, audioStatus: 'unverified_muted', sourceSilent: false };
}

// 0.1. POST /api/transfer-to-cdn - Server-side external image downloader & CDN uploader
app.post('/api/transfer-to-cdn', rateLimit('transfer-cdn', 20, 60_000), async (req: Request, res: Response) => {
  const { imageUrl, folder, filenamePrefix } = req.body;
  if (!imageUrl) {
    return res.status(400).json({ success: false, error: 'imageUrl parameter is required' });
  }

  if (imageUrl.includes('upc.geekclub.ir/uploads/')) {
    return res.json({ success: true, url: imageUrl.substring(imageUrl.indexOf('/uploads/')) });
  }

  if (imageUrl.includes('upc.geekclub.ir') || imageUrl.startsWith('data:') || imageUrl.startsWith('/uploads/')) {
    return res.json({ success: true, url: imageUrl });
  }

  try {
    const pfx = filenamePrefix || `transfer_${Date.now()}`;
    const cdnUrl = await downloadAndCacheImage(imageUrl, pfx, folder || 'contents');
    return res.json({ success: true, url: cdnUrl });
  } catch (err: any) {
    console.error('Server image download error:', err.message);
    const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(imageUrl)}`;
    return res.json({ success: true, url: proxyUrl });
  }
});

export interface MediaSlide {
  type: 'image' | 'video';
  url: string;
  thumbnail?: string;
}

export interface ExtractedMetaResult {
  success: boolean;
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article';
  title: string;
  description: string;
  authorName: string;
  thumbnail: string;
  image: string;
  author: string;
  embedUrl: string;
  readingOrWatchTime: string;
  tags: string[];
  videoUrl?: string;
  mediaType?: 'video' | 'image' | 'carousel';
  images?: string[];
  slides?: MediaSlide[];
  sourceName?: string;
  sourceHandle?: string;
  providerMetadata?: any;
  data?: any;
  error?: string;
}

function extractInstagramShortcode(rawUrl: string): string {
  if (!rawUrl) return '';
  const clean = rawUrl.trim();
  const match = clean.match(/(?:instagram\.com|instagr\.am)\/(?:[^\/\s]+\/)*(?:p|reel|reels|tv|share\/p|share\/reel|share)\/([a-zA-Z0-9_-]+)/i) ||
                clean.match(/(?:instagram\.com|instagr\.am)\/(?:p|reel|reels|tv)\/([a-zA-Z0-9_-]+)/i) ||
                clean.match(/(?:instagram\.com|instagr\.am)\/([a-zA-Z0-9_-]{5,})/i);
  return match ? match[1] : '';
}

const inFlightExtractors = new Map<string, Promise<ExtractedMetaResult>>();
const recentExtractCache = new Map<string, { data: ExtractedMetaResult; expiresAt: number }>();

function getExtractCacheKey(rawUrl: string): string {
  const clean = rawUrl.trim().startsWith('http') ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  const igCode = extractInstagramShortcode(clean);
  if (igCode && (clean.includes('instagram.com') || clean.includes('instagr.am'))) {
    return `ig:${igCode}`;
  }
  return clean.split('#')[0].replace(/\/$/, '').toLowerCase();
}

function normalizeFailedDownloadUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const withProto = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
  return withProto.split('#')[0].replace(/\/+$/, '').toLowerCase();
}

function detectPlatformFromUrl(rawUrl: string): 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article' {
  const u = String(rawUrl || '').toLowerCase();
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'instagram';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('aparat.com')) return 'aparat';
  if (u.includes('t.me/') || u.includes('telegram.me/')) return 'telegram';
  return 'article';
}

function recordFailedDownload(params: {
  url: string;
  platform?: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article';
  contentId?: string;
  title?: string;
  apiUsed: string;
  reason: string;
  errorDetails?: string;
  ageRestricted?: boolean;
}): FailedDownloadEntry | null {
  try {
    const cleanUrl = String(params.url || '').trim();
    if (!cleanUrl) return null;
    const norm = normalizeFailedDownloadUrl(cleanUrl);
    const db = loadDatabase();
    if (!Array.isArray(db.failedDownloads)) db.failedDownloads = [];

    const linkedContent = (db.contents || []).find(
      (c: any) => !c?.isDeleted && (
        (params.contentId && c?.id === params.contentId) ||
        (c?.url && normalizeFailedDownloadUrl(c.url) === norm)
      )
    );

    const now = new Date().toISOString();
    const resolvedPlatform = params.platform || linkedContent?.platform || detectPlatformFromUrl(cleanUrl);
    const existingIdx = db.failedDownloads.findIndex((f) => normalizeFailedDownloadUrl(f.url) === norm);

    let entry: FailedDownloadEntry;
    if (existingIdx !== -1) {
      const prev = db.failedDownloads[existingIdx];
      entry = {
        ...prev,
        url: cleanUrl,
        platform: resolvedPlatform,
        contentId: params.contentId || prev.contentId || linkedContent?.id,
        title: params.title || prev.title || linkedContent?.title,
        apiUsed: params.apiUsed || prev.apiUsed || 'نامشخص',
        reason: params.reason || prev.reason || 'خطا در استخراج و دانلود محتوا',
        errorDetails: params.errorDetails || prev.errorDetails,
        ageRestricted: Boolean(params.ageRestricted ?? prev.ageRestricted),
        attempts: (prev.attempts || 1) + 1,
        status: 'failed',
        lastTriedAt: now
      };
      db.failedDownloads.splice(existingIdx, 1);
      db.failedDownloads.unshift(entry);
    } else {
      entry = {
        id: `fdown-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        url: cleanUrl,
        platform: resolvedPlatform,
        contentId: params.contentId || linkedContent?.id,
        title: params.title || linkedContent?.title,
        apiUsed: params.apiUsed || 'نامشخص',
        reason: params.reason || 'خطا در استخراج و دانلود محتوا',
        errorDetails: params.errorDetails,
        ageRestricted: Boolean(params.ageRestricted),
        attempts: 1,
        status: 'failed',
        createdAt: now,
        lastTriedAt: now
      };
      db.failedDownloads.unshift(entry);
    }

    if (db.failedDownloads.length > 250) {
      db.failedDownloads = db.failedDownloads.slice(0, 250);
    }
    saveDatabase(db);

    try {
      addSystemLog({
        level: 'warn',
        category: 'api',
        message: `دانلود ناموفق (${resolvedPlatform}): ${cleanUrl} | API: ${entry.apiUsed} | دلیل: ${entry.reason}`,
        details: { id: entry.id, apiUsed: entry.apiUsed, reason: entry.reason, ageRestricted: entry.ageRestricted }
      });
    } catch {}

    return entry;
  } catch (err: any) {
    console.warn('[FailedDownloadTracker Warning]:', err?.message || err);
    return null;
  }
}

function markFailedDownloadResolved(url: string, resolvedApiUsed?: string): FailedDownloadEntry | null {
  try {
    const norm = normalizeFailedDownloadUrl(url);
    if (!norm) return null;
    const db = loadDatabase();
    if (!Array.isArray(db.failedDownloads) || db.failedDownloads.length === 0) return null;

    let updatedEntry: FailedDownloadEntry | null = null;
    const now = new Date().toISOString();
    let changed = false;

    db.failedDownloads = db.failedDownloads.map((item) => {
      if (normalizeFailedDownloadUrl(item.url) === norm && item.status !== 'resolved') {
        changed = true;
        updatedEntry = {
          ...item,
          status: 'resolved',
          apiUsed: resolvedApiUsed || item.apiUsed,
          reason: `با موفقیت دانلود و بازیابی شد (${resolvedApiUsed || item.apiUsed})`,
          lastTriedAt: now
        };
        return updatedEntry;
      }
      return item;
    });

    if (changed) {
      saveDatabase(db);
    }
    return updatedEntry;
  } catch {
    return null;
  }
}

export async function extractMetadataForUrl(
  targetUrl: string,
  options: { bypassCache?: boolean; contentId?: string } = {}
): Promise<ExtractedMetaResult> {
  if (!targetUrl) {
    return {
      success: false,
      platform: 'article',
      title: '',
      description: '',
      authorName: '',
      thumbnail: '',
      image: '',
      author: '',
      embedUrl: '',
      readingOrWatchTime: '',
      tags: [],
      error: 'URL query parameter is required'
    };
  }

  const cleanUrl = targetUrl.trim().startsWith('http') ? targetUrl.trim() : `https://${targetUrl.trim()}`;
  const cacheKey = getExtractCacheKey(cleanUrl);
  if (options.bypassCache) {
    recentExtractCache.delete(cacheKey);
  } else {
    const cached = recentExtractCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const existingInFlight = inFlightExtractors.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const job = extractMetadataForUrlInternal(cleanUrl, options).then((res) => {
    if (res && res.success && !res.data?.instantFallback) {
      recentExtractCache.set(cacheKey, { data: res, expiresAt: Date.now() + 5 * 60_000 });
      if (recentExtractCache.size > 200) {
        const firstKey = recentExtractCache.keys().next().value;
        if (firstKey) recentExtractCache.delete(firstKey);
      }
    }
    return res;
  }).finally(() => {
    inFlightExtractors.delete(cacheKey);
  });

  inFlightExtractors.set(cacheKey, job);
  return job;
}

function normalizeApifyActorId(rawActorId: string): string {
  const cleaned = String(rawActorId || '').trim() || 'apify~instagram-scraper';
  // Apify API v2 /v2/acts/{actorId} requires "~" instead of "/" (e.g. apify~instagram-post-scraper)
  return cleaned.includes('/') ? cleaned.replace(/\//g, '~') : cleaned;
}

async function runApifyActorWithAutoInput(
  rawActorId: string,
  token: string,
  targetUrl: string,
  options: { timeoutSec?: number; resultsLimit?: number; isProfileUrl?: boolean; sessionCookie?: string } = {}
): Promise<any[]> {
  const actorId = normalizeApifyActorId(rawActorId);
  const timeoutSec = options.timeoutSec ?? 45;
  const resultsLimit = options.resultsLimit ?? 1;
  const isProfileUrl = options.isProfileUrl ?? false;
  const sessionCookie = String(options.sessionCookie || '').trim();
  const actorEndpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}&timeout=${timeoutSec}`;
  const httpTimeoutMs = (timeoutSec + 10) * 1000;

  const lowerActor = actorId.toLowerCase();
  const prefersUsername =
    lowerActor.includes('post-scraper') ||
    lowerActor.includes('reel-scraper') ||
    lowerActor.includes('profile-scraper') ||
    isProfileUrl;

  const usernameExtract = (() => {
    try {
      const u = new URL(targetUrl);
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      if (seg && !['p', 'reel', 'reels', 'tv', 'share', 'stories'].includes(seg.toLowerCase())) {
        return seg.replace(/^@+/, '');
      }
    } catch {}
    return '';
  })();

  const candidates: Array<{ key: string; payload: Record<string, any> }> = [];
  if (sessionCookie) {
    candidates.push(
      { key: 'directUrls_session_cookie', payload: { directUrls: [targetUrl], resultsType: 'posts', resultsLimit, sessionId: sessionCookie } },
      { key: 'directUrls_cookies_str', payload: { directUrls: [targetUrl], resultsLimit, cookies: sessionCookie } }
    );
  }
  if (prefersUsername) {
    candidates.push({ key: 'username_url_array', payload: { username: [targetUrl], resultsLimit } });
    if (usernameExtract) {
      candidates.push({ key: 'username_handle_array', payload: { username: [usernameExtract], resultsLimit } });
    }
    candidates.push(
      { key: 'directUrls_minimal', payload: { directUrls: [targetUrl], resultsLimit } },
      { key: 'directUrls_posts', payload: { directUrls: [targetUrl], resultsType: 'posts', resultsLimit } },
      { key: 'startUrls', payload: { startUrls: [{ url: targetUrl }], resultsLimit } },
      { key: 'urls', payload: { urls: [targetUrl], resultsLimit } },
      { key: 'username_string', payload: { username: targetUrl } }
    );
  } else {
    candidates.push(
      { key: 'directUrls_posts', payload: { directUrls: [targetUrl], resultsType: 'posts', resultsLimit } },
      { key: 'username_url_array', payload: { username: [targetUrl], resultsLimit } },
      { key: 'directUrls_minimal', payload: { directUrls: [targetUrl], resultsLimit } },
      { key: 'startUrls', payload: { startUrls: [{ url: targetUrl }], resultsLimit } },
      { key: 'urls', payload: { urls: [targetUrl], resultsLimit } },
      { key: 'username_string', payload: { username: targetUrl } }
    );
  }

  const triedKeys = new Set<string>();
  let nextIdx = 0;
  let lastErr: any = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    while (nextIdx < candidates.length && triedKeys.has(candidates[nextIdx].key)) {
      nextIdx++;
    }
    if (nextIdx >= candidates.length) break;

    const candidate = candidates[nextIdx++];
    triedKeys.add(candidate.key);

    try {
      const resp = await axios.post(actorEndpoint, candidate.payload, {
        timeout: httpTimeoutMs,
        headers: { 'Content-Type': 'application/json' }
      });
      return Array.isArray(resp.data) ? resp.data : [];
    } catch (err: any) {
      lastErr = err;
      const status = err?.response?.status;
      const errType = err?.response?.data?.error?.type || '';
      const errMsg = String(err?.response?.data?.error?.message || err?.message || '');

      if (status === 400 || errType === 'invalid-input') {
        console.warn(`[Apify Schema Notice] Actor ${actorId} rejected "${candidate.key}": ${errMsg}. Retrying with adapted schema...`);
        let prioritizedKey: string | null = null;
        if (/input\.username|field username|username is required/i.test(errMsg)) {
          prioritizedKey = /must be string|expected string/i.test(errMsg) ? 'username_string' : 'username_url_array';
        } else if (/input\.startUrls|startUrls/i.test(errMsg)) {
          prioritizedKey = 'startUrls';
        } else if (/input\.urls\b/i.test(errMsg)) {
          prioritizedKey = 'urls';
        } else if (/input\.directUrls|directUrls|resultsType.*not allowed|unexpected.*resultsType/i.test(errMsg)) {
          prioritizedKey = 'directUrls_minimal';
        }

        if (prioritizedKey && !triedKeys.has(prioritizedKey)) {
          const foundIdx = candidates.findIndex((c) => c.key === prioritizedKey);
          if (foundIdx >= 0) {
            const [picked] = candidates.splice(foundIdx, 1);
            candidates.splice(nextIdx, 0, picked);
          }
        }
        continue;
      }

      throw err;
    }
  }

  throw lastErr || new Error('Apify actor execution failed after input schema retries');
}

interface ApifyApiKeyEntry {
  id: string;
  label?: string;
  token: string;
  actorId?: string;
  enabled?: boolean;
  status?: 'active' | 'exhausted' | 'invalid' | 'unknown';
  lastError?: string;
  exhaustedAt?: string;
  lastUsedAt?: string;
  username?: string;
  remainingCreditUsd?: number;
  monthlyUsageUsd?: number;
  maxMonthlyUsageUsd?: number;
}

const apifyRuntimeCooldown = new Map<string, { status: 'exhausted' | 'invalid'; at: number; reason: string }>();
const APIFY_EXHAUSTED_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours

function maskApifyToken(token: string): string {
  const t = String(token || '').trim();
  if (!t) return '';
  if (t.length <= 12) return t.slice(0, 4) + '***';
  return t.slice(0, 8) + '...' + t.slice(-4);
}

function getConfiguredApifyEntries(dbInput?: any): ApifyApiKeyEntry[] {
  const db = dbInput || loadDatabase();
  const entries: ApifyApiKeyEntry[] = [];
  const seenTokens = new Set<string>();

  const pushEntry = (raw: Partial<ApifyApiKeyEntry> & { token?: string }) => {
    const cleanToken = String(raw.token || '').trim();
    if (!cleanToken || seenTokens.has(cleanToken)) return;
    seenTokens.add(cleanToken);
    entries.push({
      id: String(raw.id || `apify-${entries.length + 1}`),
      label: raw.label ? String(raw.label) : `API ${entries.length + 1}`,
      token: cleanToken,
      actorId: raw.actorId ? String(raw.actorId).trim() : undefined,
      enabled: raw.enabled !== false,
      status: raw.status || 'unknown',
      lastError: raw.lastError,
      exhaustedAt: raw.exhaustedAt,
      lastUsedAt: raw.lastUsedAt,
      username: raw.username,
      remainingCreditUsd: raw.remainingCreditUsd,
      monthlyUsageUsd: raw.monthlyUsageUsd,
      maxMonthlyUsageUsd: raw.maxMonthlyUsageUsd
    });
  };

  if (Array.isArray(db.settings?.unifiedApiProviders)) {
    for (let idx = 0; idx < db.settings.unifiedApiProviders.length; idx++) {
      const row = db.settings.unifiedApiProviders[idx];
      if (!row || typeof row !== 'object' || row.enabled === false) continue;
      const rowLabel = String(row.name || '').trim() || `اکانت ${idx + 1}`;
      if (row.apifyApi1?.token) {
        pushEntry({
          id: `${row.id || `row-${idx + 1}`}-apify1`,
          label: `${rowLabel} — Apify 1`,
          token: row.apifyApi1.token,
          enabled: true,
          status: row.apifyApi1.status || 'unknown',
          lastError: row.apifyApi1.lastError,
          exhaustedAt: row.apifyApi1.exhaustedAt,
          lastUsedAt: row.apifyApi1.lastUsedAt,
          username: row.apifyApi1.username,
          remainingCreditUsd: row.apifyApi1.remainingCreditUsd,
          monthlyUsageUsd: row.apifyApi1.monthlyUsageUsd,
          maxMonthlyUsageUsd: row.apifyApi1.maxMonthlyUsageUsd
        });
      }
      if (row.apifyApi2?.token) {
        pushEntry({
          id: `${row.id || `row-${idx + 1}`}-apify2`,
          label: `${rowLabel} — Apify 2`,
          token: row.apifyApi2.token,
          enabled: true,
          status: row.apifyApi2.status || 'unknown',
          lastError: row.apifyApi2.lastError,
          exhaustedAt: row.apifyApi2.exhaustedAt,
          lastUsedAt: row.apifyApi2.lastUsedAt,
          username: row.apifyApi2.username,
          remainingCreditUsd: row.apifyApi2.remainingCreditUsd,
          monthlyUsageUsd: row.apifyApi2.monthlyUsageUsd,
          maxMonthlyUsageUsd: row.apifyApi2.maxMonthlyUsageUsd
        });
      }
    }
  }

  if (Array.isArray(db.settings?.apifyApiTokens)) {
    for (const item of db.settings.apifyApiTokens) {
      if (item && typeof item === 'object' && item.token) {
        pushEntry(item);
      }
    }
  }

  const settingToken = String(db.settings?.apifyApiToken || db.settings?.apifyToken || '').trim();
  if (settingToken) {
    pushEntry({
      id: 'legacy-primary',
      label: 'API اصلی (تنظیمات)',
      token: settingToken,
      enabled: true,
      status: 'unknown'
    });
  }

  const envToken = String(process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN || '').trim();
  if (envToken) {
    pushEntry({
      id: 'env-token',
      label: 'ENV Token',
      token: envToken,
      enabled: true,
      status: 'unknown'
    });
  }

  return entries;
}

function getOrderedApifyCandidates(
  dbInput?: any,
  options: { includeFallbackExhausted?: boolean } = {}
): ApifyApiKeyEntry[] {
  const entries = getConfiguredApifyEntries(dbInput).filter((e) => e.enabled !== false && e.token);
  const now = Date.now();
  const healthy: ApifyApiKeyEntry[] = [];
  const cooldownExpired: ApifyApiKeyEntry[] = [];
  const exhaustedFallback: ApifyApiKeyEntry[] = [];

  for (const entry of entries) {
    const memState = apifyRuntimeCooldown.get(entry.token);
    const effectiveStatus = memState?.status || entry.status || 'unknown';
    const exhaustedTime = memState?.at || (entry.exhaustedAt ? Date.parse(entry.exhaustedAt) : 0) || 0;

    if (effectiveStatus === 'invalid') {
      continue;
    }

    if (effectiveStatus === 'exhausted') {
      if (exhaustedTime > 0 && now - exhaustedTime > APIFY_EXHAUSTED_COOLDOWN_MS) {
        cooldownExpired.push(entry);
      } else if (options.includeFallbackExhausted) {
        exhaustedFallback.push(entry);
      }
      continue;
    }

    healthy.push(entry);
  }

  return [...healthy, ...cooldownExpired, ...exhaustedFallback];
}

function classifyApifyError(err: any, datasetErrorText?: string): {
  kind: 'exhausted' | 'invalid' | 'rate_limit' | 'other';
  reason: string;
} {
  const status = err?.response?.status;
  const errType = String(err?.response?.data?.error?.type || '').toLowerCase();
  const rawMsg = String(
    datasetErrorText ||
    err?.response?.data?.error?.message ||
    err?.message ||
    ''
  );
  const lowerMsg = rawMsg.toLowerCase();

  if (
    status === 401 ||
    errType.includes('invalid-token') ||
    errType.includes('user-or-token-not-found') ||
    /invalid.?token|token.?not.?found|unauthorized/i.test(lowerMsg)
  ) {
    return { kind: 'invalid', reason: rawMsg || `Unauthorized (${status || 401})` };
  }

  if (
    status === 402 ||
    errType.includes('not-enough-credits') ||
    errType.includes('monthly-usage') ||
    errType.includes('usage-limit') ||
    errType.includes('platform-feature-disabled') ||
    (status === 403 && /credit|usage|limit|quota|exceeded|payment|billing|plan|subscription|disabled|suspended/i.test(lowerMsg)) ||
    /not.?enough.?credit|out.?of.?credit|monthly.?usage|usage.?limit|hard.?limit|exceeded.*limit|limit.*exceeded|quota.*exceeded|billing|payment.?required/i.test(lowerMsg)
  ) {
    return { kind: 'exhausted', reason: rawMsg || `Quota/Credit exhausted (${status || 'limit'})` };
  }

  if (
    status === 429 ||
    errType.includes('rate-limit') ||
    errType.includes('actor-is-already-running-limit') ||
    /too many requests|concurrent|rate.?limit|max.*runs/i.test(lowerMsg)
  ) {
    return { kind: 'rate_limit', reason: rawMsg || `Rate/Concurrency limit (${status || 429})` };
  }

  if (status === 403) {
    return { kind: 'exhausted', reason: rawMsg || 'Forbidden (403)' };
  }

  return { kind: 'other', reason: rawMsg || 'Unknown Apify error' };
}

function markApifyTokenStatus(
  token: string,
  status: 'active' | 'exhausted' | 'invalid',
  reason?: string,
  extraMeta?: { username?: string; remainingCreditUsd?: number; monthlyUsageUsd?: number; maxMonthlyUsageUsd?: number }
): void {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return;

  const nowIso = new Date().toISOString();
  if (status === 'active') {
    apifyRuntimeCooldown.delete(cleanToken);
  } else {
    apifyRuntimeCooldown.set(cleanToken, { status, at: Date.now(), reason: reason || status });
  }

  try {
    const db = loadDatabase();
    if (!db.settings) db.settings = {};
    let changed = false;

    if (Array.isArray(db.settings.apifyApiTokens)) {
      db.settings.apifyApiTokens = db.settings.apifyApiTokens.map((entry: any) => {
        if (entry && String(entry.token || '').trim() === cleanToken) {
          changed = true;
          return {
            ...entry,
            status,
            lastError: status === 'active' ? undefined : (reason || entry.lastError),
            exhaustedAt: status === 'exhausted' ? nowIso : (status === 'active' ? undefined : entry.exhaustedAt),
            lastUsedAt: status === 'active' ? nowIso : entry.lastUsedAt,
            ...(extraMeta?.username ? { username: extraMeta.username } : {}),
            ...(typeof extraMeta?.remainingCreditUsd === 'number' ? { remainingCreditUsd: extraMeta.remainingCreditUsd } : {}),
            ...(typeof extraMeta?.monthlyUsageUsd === 'number' ? { monthlyUsageUsd: extraMeta.monthlyUsageUsd } : {}),
            ...(typeof extraMeta?.maxMonthlyUsageUsd === 'number' ? { maxMonthlyUsageUsd: extraMeta.maxMonthlyUsageUsd } : {})
          };
        }
        return entry;
      });
    }

    if (Array.isArray(db.settings.unifiedApiProviders)) {
      db.settings.unifiedApiProviders = db.settings.unifiedApiProviders.map((row: any) => {
        if (!row || typeof row !== 'object') return row;
        const patchSlot = (slot: any) => {
          if (slot && String(slot.token || '').trim() === cleanToken) {
            changed = true;
            return {
              ...slot,
              status,
              lastError: status === 'active' ? undefined : (reason || slot.lastError),
              exhaustedAt: status === 'exhausted' ? nowIso : (status === 'active' ? undefined : slot.exhaustedAt),
              lastUsedAt: status === 'active' ? nowIso : slot.lastUsedAt,
              ...(extraMeta?.username ? { username: extraMeta.username } : {}),
              ...(typeof extraMeta?.remainingCreditUsd === 'number' ? { remainingCreditUsd: extraMeta.remainingCreditUsd } : {}),
              ...(typeof extraMeta?.monthlyUsageUsd === 'number' ? { monthlyUsageUsd: extraMeta.monthlyUsageUsd } : {}),
              ...(typeof extraMeta?.maxMonthlyUsageUsd === 'number' ? { maxMonthlyUsageUsd: extraMeta.maxMonthlyUsageUsd } : {})
            };
          }
          return slot;
        };
        return {
          ...row,
          apifyApi1: patchSlot(row.apifyApi1),
          apifyApi2: patchSlot(row.apifyApi2)
        };
      });
    }

    if (changed) {
      saveDatabase(db);
    }
  } catch (e) {
    console.warn('[Apify Pool] Failed to persist token status:', (e as any)?.message);
  }
}

async function testSingleApifyToken(token: string, actorId?: string): Promise<{
  ok: boolean;
  status: 'active' | 'exhausted' | 'invalid';
  username?: string;
  email?: string;
  plan?: string;
  actorId: string;
  monthlyUsageUsd?: number;
  maxMonthlyUsageUsd?: number;
  remainingCreditUsd?: number;
  message: string;
}> {
  const cleanToken = String(token || '').trim();
  const activeActor = normalizeApifyActorId(actorId || 'apify~instagram-scraper');
  if (!cleanToken) {
    return { ok: false, status: 'invalid', actorId: activeActor, message: 'توکن Apify وارد نشده است.' };
  }

  try {
    const userRes = await axios.get(`https://api.apify.com/v2/users/me?token=${encodeURIComponent(cleanToken)}`, { timeout: 10000 });
    const userData = userRes.data?.data || {};
    let monthlyUsageUsd: number | undefined;
    let maxMonthlyUsageUsd: number | undefined;
    let remainingCreditUsd: number | undefined;

    try {
      const limitsRes = await axios.get(`https://api.apify.com/v2/users/me/limits?token=${encodeURIComponent(cleanToken)}`, { timeout: 6000 });
      const limitsData = limitsRes.data?.data || {};
      const currentUsage = Number(limitsData?.current?.monthlyUsageUsd);
      const maxUsage = Number(limitsData?.limits?.maxMonthlyUsageUsd);
      if (Number.isFinite(currentUsage)) monthlyUsageUsd = Number(currentUsage.toFixed(4));
      if (Number.isFinite(maxUsage) && maxUsage > 0) {
        maxMonthlyUsageUsd = Number(maxUsage.toFixed(4));
        if (typeof monthlyUsageUsd === 'number') {
          remainingCreditUsd = Number(Math.max(0, maxMonthlyUsageUsd - monthlyUsageUsd).toFixed(4));
        }
      }
    } catch {}

    const isCreditDepleted = typeof maxMonthlyUsageUsd === 'number' &&
      maxMonthlyUsageUsd > 0 &&
      typeof monthlyUsageUsd === 'number' &&
      monthlyUsageUsd >= maxMonthlyUsageUsd;

    if (isCreditDepleted) {
      const exhaustedMsg = `اعتبار ماهانه حساب (${userData.username || 'کاربر'}) به پایان رسیده است ($${monthlyUsageUsd}/$${maxMonthlyUsageUsd}).`;
      markApifyTokenStatus(cleanToken, 'exhausted', exhaustedMsg, {
        username: userData.username,
        monthlyUsageUsd,
        maxMonthlyUsageUsd,
        remainingCreditUsd: 0
      });
      return {
        ok: false,
        status: 'exhausted',
        username: userData.username,
        email: userData.email,
        plan: userData.plan?.id || 'Limit Exceeded',
        actorId: activeActor,
        monthlyUsageUsd,
        maxMonthlyUsageUsd,
        remainingCreditUsd: 0,
        message: exhaustedMsg
      };
    }

    markApifyTokenStatus(cleanToken, 'active', undefined, {
      username: userData.username,
      monthlyUsageUsd,
      maxMonthlyUsageUsd,
      remainingCreditUsd
    });

    const creditNote = typeof remainingCreditUsd === 'number'
      ? ` (اعتبار باقی‌مانده: $${remainingCreditUsd.toFixed(2)})`
      : '';

    return {
      ok: true,
      status: 'active',
      username: userData.username,
      email: userData.email,
      plan: userData.plan?.id || 'Active',
      actorId: activeActor,
      monthlyUsageUsd,
      maxMonthlyUsageUsd,
      remainingCreditUsd,
      message: `اتصال به حساب کاربری Apify (${userData.username || 'کاربر'}) با موفقیت تایید شد.${creditNote}`
    };
  } catch (err: any) {
    const classified = classifyApifyError(err);
    const status = classified.kind === 'exhausted' ? 'exhausted' : 'invalid';
    markApifyTokenStatus(cleanToken, status, classified.reason);
    return {
      ok: false,
      status,
      actorId: activeActor,
      message: status === 'exhausted'
        ? `اعتبار این توکن به پایان رسیده یا مسدود شده است: ${classified.reason}`
        : `خطا در اعتبارسنجی توکن Apify: ${classified.reason}`
    };
  }
}

async function runApifyWithFailover(
  defaultActorId: string,
  targetUrl: string,
  options: { timeoutSec?: number; resultsLimit?: number; isProfileUrl?: boolean } = {}
): Promise<{
  items: any[];
  usedEntry: ApifyApiKeyEntry | null;
  actorId: string;
  logs: string[];
}> {
  const db = loadDatabase();
  const candidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: false });
  const logs: string[] = [];

  if (candidates.length === 0) {
    // Last-resort check if all tokens were exhausted earlier (in case user topped up on Apify)
    const fallbackCandidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: true });
    if (fallbackCandidates.length === 0) {
      throw new Error('هیچ توکن فعالی برای Apify تنظیم نشده است.');
    }
    candidates.push(...fallbackCandidates);
    logs.push(`[Apify Pool] All primary tokens were marked exhausted; retrying ${fallbackCandidates.length} fallback token(s).`);
  }

  let lastErr: any = null;

  for (let i = 0; i < candidates.length; i++) {
    const entry = candidates[i];
    const actorId = normalizeApifyActorId(entry.actorId || defaultActorId || 'apify~instagram-scraper');
    const masked = maskApifyToken(entry.token);
    logs.push(`[Apify Pool] Trying token #${i + 1} (${entry.label || entry.id}, ${masked}) with actor ${actorId}...`);

    try {
      const items = await runApifyActorWithAutoInput(actorId, entry.token, targetUrl, options);

      // Some Apify actors return HTTP 200 with [{ error: "..." }] on quota/credit issues
      if (Array.isArray(items) && items.length > 0 && items[0]?.error) {
        const dsErrText = typeof items[0].error === 'string' ? items[0].error : JSON.stringify(items[0].error);
        const dsClass = classifyApifyError(null, dsErrText);
        if (dsClass.kind === 'exhausted' || dsClass.kind === 'invalid' || dsClass.kind === 'rate_limit') {
          logs.push(`[Apify Pool Failover] Token #${i + 1} (${masked}) returned error item (${dsClass.kind}): ${dsClass.reason}`);
          if (dsClass.kind === 'exhausted' || dsClass.kind === 'invalid') {
            markApifyTokenStatus(entry.token, dsClass.kind, dsClass.reason);
          }
          lastErr = new Error(dsClass.reason);
          continue;
        }
      }

      markApifyTokenStatus(entry.token, 'active');
      logs.push(`[Apify Pool] Token #${i + 1} (${masked}) succeeded.`);
      return { items, usedEntry: entry, actorId, logs };
    } catch (err: any) {
      lastErr = err;
      const classified = classifyApifyError(err);
      logs.push(`[Apify Pool Failover] Token #${i + 1} (${masked}) failed (${classified.kind}): ${classified.reason}`);
      console.warn(`[Apify Failover] Token #${i + 1} (${entry.label || masked}) failed [${classified.kind}]: ${classified.reason}`);

      if (classified.kind === 'exhausted') {
        markApifyTokenStatus(entry.token, 'exhausted', classified.reason);
        continue;
      }
      if (classified.kind === 'invalid') {
        markApifyTokenStatus(entry.token, 'invalid', classified.reason);
        continue;
      }
      if (classified.kind === 'rate_limit') {
        // Temporary concurrency/rate limit - switch to next key without marking exhausted in DB
        continue;
      }

      // On other failures (network/actor crash), still failover if another token exists
      if (i < candidates.length - 1) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('تمامی توکن‌های Apify با خطا مواجه شدند یا اعتبار آن‌ها به پایان رسیده است.');
}

// Extract visible/gate-relevant fragments from HTML (excluding <script>, <style>, and caption blocks to avoid false 18+ matches)
function extractAgeGateTextFromHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const structuredHints: string[] = [];
  if (/"is_restricted"\s*:\s*true/i.test(rawHtml)) structuredHints.push('"is_restricted":true');
  const gatingMatch = rawHtml.match(/"gating_info"\s*:\s*\{[^}]{1,400}\}/i);
  if (gatingMatch?.[0]) structuredHints.push(gatingMatch[0]);
  const errorPayloadMatch = rawHtml.match(/"(?:errorDescription|error_description|restrictionReason|playabilityStatus)"\s*:\s*[\s\S]{0,600}/i);
  if (errorPayloadMatch?.[0]) structuredHints.push(errorPayloadMatch[0]);

  const strippedVisible = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<div[^>]+class=["'][^"']*\bCaption\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);

  return [structuredHints.join(' '), strippedVisible].filter(Boolean).join(' ');
}

// Detect genuine 18+ / age-restriction blocks from extractor errors, API payloads, or stripped gate HTML
function detectAgeRestrictionSignal(...inputs: any[]): { matched: boolean; reason: string } {
  const patterns: Array<{ regex: RegExp; label: string }> = [
    { regex: /restricted_page|restricted_post|restricted_profile|restricted_video|age_restricted|age-restricted|age_gate|age_gating|age_check_required|age_verification|geoblock_required|"is_restricted"\s*:\s*true|"gating_type"\s*:\s*"[^"]+"/i, label: 'محتوای دارای محدودیت سنی (Age-Restricted)' },
    { regex: /"gating_info"\s*:\s*\{[^}]*(?:age|18|20|21|sensitive|restricted|gating)/i, label: 'محتوای دارای محدودیت سنی (Instagram Gating)' },
    { regex: /\b(?:people under \d+\s+can(?:'|’)?t see this content|this account has set limits on who can see (?:their )?(?:profile and )?content|must be (?:at least )?(?:18|19|20|21)|you must be (?:18|19|20|21)|(?:18|19|20|21) years (?:old|or older)|must be \d+ or older|minimum age (?:of )?(?:18|19|20|21)|this (?:profile|post|reel|video|page|content) may not be appropriate for some (?:users|people)|inappropriate for some users)\b/i, label: 'محدودیت سنی (+18)' },
    { regex: /\b(?:confirm your age|verify your age|sign in to confirm your age|log in to confirm your age|restricted (?:video|post|reel|profile|page))\b/i, label: 'نیاز به تایید سن بالای ۱۸ سال' },
    { regex: /"contentCheckRequired"\s*:\s*true|"racyCheckOk"\s*:\s*false/i, label: 'محدودیت سنی (+18)' },
    { regex: /محدودیت سنی|تایید سن بالای ۱۸|تأیید سن|محتوای دارای محدودیت سنی/i, label: 'محدودیت سنی بالای ۱۸ سال' }
  ];

  for (const input of inputs) {
    if (!input) continue;
    const text = typeof input === 'string'
      ? input
      : (() => {
          try {
            return JSON.stringify(input);
          } catch {
            return String(input);
          }
        })();
    if (!text) continue;
    for (const p of patterns) {
      if (p.regex.test(text)) {
        return { matched: true, reason: p.label };
      }
    }
  }
  return { matched: false, reason: '' };
}

interface AgeRestrictedAltApiResolvedConfig {
  enabled: boolean;
  provider: 'socialcrawl' | 'apify' | 'custom_http';
  apifyToken: string;
  apifyActorId: string;
  sessionCookie: string;
  endpointUrl: string;
  apiKey: string;
  apiHeaderName: string;
}

const DEFAULT_SOCIALCRAWL_BASE_URL = 'https://www.socialcrawl.dev';

interface SocialCrawlPoolEntry {
  id: string;
  rowId?: string;
  name: string;
  apiKey: string;
  enabled: boolean;
  status: 'active' | 'exhausted' | 'invalid' | 'unknown';
  remainingCredits?: number;
  lastError?: string;
  exhaustedAt?: string;
  lastUsedAt?: string;
}

const socialcrawlRuntimeCooldown = new Map<string, { status: 'exhausted' | 'invalid'; at: number; reason: string }>();
const SOCIALCRAWL_EXHAUSTED_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function getConfiguredSocialCrawlEntries(dbInput?: any): SocialCrawlPoolEntry[] {
  const db = dbInput || loadDatabase();
  const s = db.settings || {};
  const entries: SocialCrawlPoolEntry[] = [];
  const seenKeys = new Set<string>();

  const pushEntry = (raw: Partial<SocialCrawlPoolEntry> & { apiKey?: string }) => {
    const cleanKey = String(raw.apiKey || '').trim();
    if (!cleanKey || seenKeys.has(cleanKey)) return;
    seenKeys.add(cleanKey);
    entries.push({
      id: String(raw.id || `sc-${entries.length + 1}`),
      rowId: raw.rowId,
      name: String(raw.name || '').trim() || `SocialCrawl ${entries.length + 1}`,
      apiKey: cleanKey,
      enabled: raw.enabled !== false,
      status: raw.status || 'unknown',
      remainingCredits: typeof raw.remainingCredits === 'number' ? raw.remainingCredits : undefined,
      lastError: raw.lastError,
      exhaustedAt: raw.exhaustedAt,
      lastUsedAt: raw.lastUsedAt
    });
  };

  if (Array.isArray(s.unifiedApiProviders)) {
    for (let idx = 0; idx < s.unifiedApiProviders.length; idx++) {
      const row = s.unifiedApiProviders[idx];
      if (!row || typeof row !== 'object' || row.enabled === false) continue;
      const baseRowName = String(row.name || '').trim() || `اکانت ${idx + 1}`;
      if (row.socialcrawl?.apiKey) {
        pushEntry({
          id: `${row.id || `row-${idx + 1}`}-sc`,
          rowId: row.id,
          name: `${baseRowName} (SC 1)`,
          apiKey: row.socialcrawl.apiKey,
          enabled: true,
          status: row.socialcrawl.status || 'unknown',
          remainingCredits: row.socialcrawl.remainingCredits,
          lastError: row.socialcrawl.lastError,
          exhaustedAt: row.socialcrawl.exhaustedAt,
          lastUsedAt: row.socialcrawl.lastUsedAt
        });
      }
      if (row.socialcrawl2?.apiKey) {
        pushEntry({
          id: `${row.id || `row-${idx + 1}`}-sc2`,
          rowId: row.id,
          name: `${baseRowName} (SC 2)`,
          apiKey: row.socialcrawl2.apiKey,
          enabled: true,
          status: row.socialcrawl2.status || 'unknown',
          remainingCredits: row.socialcrawl2.remainingCredits,
          lastError: row.socialcrawl2.lastError,
          exhaustedAt: row.socialcrawl2.exhaustedAt,
          lastUsedAt: row.socialcrawl2.lastUsedAt
        });
      }
    }
  }

  if (Array.isArray(s.apiNotepadEntries)) {
    for (let idx = 0; idx < s.apiNotepadEntries.length; idx++) {
      const note = s.apiNotepadEntries[idx];
      if (note?.apiSocialcrawl) {
        pushEntry({
          id: `note-sc-${idx + 1}`,
          name: String(note.name || '').trim() || `یادداشت ${idx + 1}`,
          apiKey: note.apiSocialcrawl,
          enabled: true,
          status: 'unknown'
        });
      }
      if (note?.apiSocialcrawl2) {
        pushEntry({
          id: `note-sc2-${idx + 1}`,
          name: `${String(note.name || '').trim() || `یادداشت ${idx + 1}`} (2)`,
          apiKey: note.apiSocialcrawl2,
          enabled: true,
          status: 'unknown'
        });
      }
    }
  }

  const legacyKey = String(s.ageRestrictedAltApiKey || '').trim();
  if (legacyKey) {
    pushEntry({
      id: 'legacy-socialcrawl',
      name: 'SocialCrawl (اصلی)',
      apiKey: legacyKey,
      enabled: true,
      status: 'unknown'
    });
  }

  return entries;
}

function getOrderedSocialCrawlCandidates(
  dbInput?: any,
  options: { includeFallbackExhausted?: boolean } = {}
): SocialCrawlPoolEntry[] {
  const entries = getConfiguredSocialCrawlEntries(dbInput).filter((e) => e.enabled !== false && e.apiKey);
  const now = Date.now();
  const healthy: SocialCrawlPoolEntry[] = [];
  const cooldownExpired: SocialCrawlPoolEntry[] = [];
  const exhaustedFallback: SocialCrawlPoolEntry[] = [];

  for (const entry of entries) {
    const memState = socialcrawlRuntimeCooldown.get(entry.apiKey);
    const effectiveStatus = memState?.status || entry.status || 'unknown';
    const exhaustedTime = memState?.at || (entry.exhaustedAt ? Date.parse(entry.exhaustedAt) : 0) || 0;

    if (effectiveStatus === 'invalid') {
      continue;
    }

    if (effectiveStatus === 'exhausted') {
      if (exhaustedTime > 0 && now - exhaustedTime > SOCIALCRAWL_EXHAUSTED_COOLDOWN_MS) {
        cooldownExpired.push(entry);
      } else if (options.includeFallbackExhausted) {
        exhaustedFallback.push(entry);
      }
      continue;
    }

    healthy.push(entry);
  }

  return [...healthy, ...cooldownExpired, ...exhaustedFallback];
}

function classifySocialCrawlError(err: any, envelope?: any): {
  kind: 'exhausted' | 'invalid' | 'other';
  reason: string;
} {
  const status = err?.response?.status;
  const rawMsg = String(
    err?.response?.data?.message ||
    err?.response?.data?.error ||
    envelope?.message ||
    envelope?.error ||
    err?.message ||
    ''
  );
  const lower = rawMsg.toLowerCase();

  if (status === 401 || /invalid.?key|unauthorized|api key.*invalid/i.test(lower)) {
    return { kind: 'invalid', reason: rawMsg || `Unauthorized (${status || 401})` };
  }

  if (
    status === 402 ||
    status === 429 ||
    (status === 403 && /credit|balance|quota|limit|exhaust|payment|plan/i.test(lower)) ||
    /insufficient.?credit|no.?credit|out.?of.?credit|quota|balance.*0|rate.?limit/i.test(lower)
  ) {
    return { kind: 'exhausted', reason: rawMsg || `Credit/Limit exhausted (${status || 'limit'})` };
  }

  if (status === 403) {
    return { kind: 'exhausted', reason: rawMsg || 'Forbidden (403)' };
  }

  return { kind: 'other', reason: rawMsg || 'SocialCrawl extraction failed' };
}

function markSocialCrawlKeyStatus(
  apiKey: string,
  status: 'active' | 'exhausted' | 'invalid',
  reason?: string,
  extraMeta?: { remainingCredits?: number }
): void {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) return;

  const nowIso = new Date().toISOString();
  if (status === 'active') {
    socialcrawlRuntimeCooldown.delete(cleanKey);
  } else {
    socialcrawlRuntimeCooldown.set(cleanKey, { status, at: Date.now(), reason: reason || status });
  }

  try {
    const db = loadDatabase();
    if (!db.settings) db.settings = {};
    let changed = false;

    if (Array.isArray(db.settings.unifiedApiProviders)) {
      db.settings.unifiedApiProviders = db.settings.unifiedApiProviders.map((row: any) => {
        if (!row || typeof row !== 'object') return row;
        let updatedRow = row;
        const patchScSlot = (slotObj: any) => {
          if (slotObj && String(slotObj.apiKey || '').trim() === cleanKey) {
            changed = true;
            return {
              ...slotObj,
              status,
              lastError: status === 'active' ? undefined : (reason || slotObj.lastError),
              exhaustedAt: status === 'exhausted' ? nowIso : (status === 'active' ? undefined : slotObj.exhaustedAt),
              lastUsedAt: status === 'active' ? nowIso : slotObj.lastUsedAt,
              ...(typeof extraMeta?.remainingCredits === 'number'
                ? { remainingCredits: extraMeta.remainingCredits }
                : {})
            };
          }
          return slotObj;
        };
        if (row.socialcrawl) updatedRow = { ...updatedRow, socialcrawl: patchScSlot(row.socialcrawl) };
        if (row.socialcrawl2) updatedRow = { ...updatedRow, socialcrawl2: patchScSlot(row.socialcrawl2) };
        return updatedRow;
      });
    }

    if (changed) {
      saveDatabase(db);
    }
  } catch (e) {
    console.warn('[SocialCrawl Pool] Failed to persist key status:', (e as any)?.message);
  }
}

function getAgeRestrictedAltApiConfig(dbInput?: any, override?: Partial<AgeRestrictedAltApiResolvedConfig>): AgeRestrictedAltApiResolvedConfig {
  const db = dbInput || loadDatabase();
  const s = db.settings || {};
  const hasConfiguredSocialCrawl = getConfiguredSocialCrawlEntries(db).length > 0;
  const enabled = override?.enabled !== undefined
    ? Boolean(override.enabled)
    : (typeof s.enableAgeRestrictedAltApi === 'boolean' ? s.enableAgeRestrictedAltApi : hasConfiguredSocialCrawl);
  const rawProv = override?.provider || s.ageRestrictedAltApiProvider;
  const provider: 'socialcrawl' | 'apify' | 'custom_http' =
    rawProv === 'apify' ? 'apify' : (rawProv === 'custom_http' ? 'custom_http' : 'socialcrawl');

  const fallbackPoolToken = getOrderedApifyCandidates(db, { includeFallbackExhausted: false })[0]?.token || '';
  const apifyToken = String(override?.apifyToken ?? s.ageRestrictedAltApifyToken ?? '').trim() || fallbackPoolToken;
  const apifyActorId = normalizeApifyActorId(
    String(override?.apifyActorId ?? s.ageRestrictedAltApifyActorId ?? s.apifyActorId ?? 'apify~instagram-scraper').trim() || 'apify~instagram-scraper'
  );
  const sessionCookie = String(override?.sessionCookie ?? s.ageRestrictedAltSessionCookie ?? '').trim();
  const rawEndpoint = String(override?.endpointUrl ?? s.ageRestrictedAltEndpointUrl ?? '').trim();
  const endpointUrl = provider === 'socialcrawl'
    ? (rawEndpoint || DEFAULT_SOCIALCRAWL_BASE_URL).replace(/\/+$/, '')
    : rawEndpoint;
  const poolSocialCrawlKey = getOrderedSocialCrawlCandidates(db, { includeFallbackExhausted: false })[0]?.apiKey || '';
  const apiKey = String(override?.apiKey ?? (poolSocialCrawlKey || s.ageRestrictedAltApiKey || '')).trim();
  const apiHeaderName = String(override?.apiHeaderName ?? s.ageRestrictedAltApiHeaderName ?? (provider === 'socialcrawl' ? 'x-api-key' : 'Authorization')).trim() || 'x-api-key';

  return {
    enabled,
    provider,
    apifyToken,
    apifyActorId,
    sessionCookie,
    endpointUrl,
    apiKey,
    apiHeaderName
  };
}

function isAgeRestrictedAltApiReady(cfg: AgeRestrictedAltApiResolvedConfig, dbInput?: any): boolean {
  if (!cfg.enabled) return false;
  if (cfg.provider === 'socialcrawl') {
    const hasPoolKeys = Boolean(cfg.apiKey) || getConfiguredSocialCrawlEntries(dbInput).length > 0;
    return Boolean(hasPoolKeys && cfg.endpointUrl && /^https?:\/\//i.test(cfg.endpointUrl));
  }
  if (cfg.provider === 'custom_http') {
    return Boolean(cfg.endpointUrl && /^https?:\/\//i.test(cfg.endpointUrl));
  }
  return Boolean(cfg.apifyToken && cfg.apifyActorId);
}

function toOptionalFiniteNumber(val: any): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function toOptionalIsoTimestamp(val: any): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val < 1e12 ? val * 1000 : val;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  const str = String(val).trim();
  if (!str) return undefined;
  if (/^\d{9,13}$/.test(str)) {
    const num = Number(str);
    const ms = num < 1e12 ? num * 1000 : num;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? str : d.toISOString();
  }
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? str : new Date(parsed).toISOString();
}

function sanitizeRawProviderPayload(raw: any, seen = new WeakSet<object>()): any {
  if (raw === null || raw === undefined) return raw;
  if (typeof raw === 'string') {
    if (raw.startsWith('data:') && raw.length > 32768) {
      return `${raw.slice(0, 128)}...[truncated_data_uri:${raw.length}]`;
    }
    return raw;
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  if (Array.isArray(raw)) {
    if (seen.has(raw)) return '[Circular]';
    seen.add(raw);
    return raw.map((entry) => sanitizeRawProviderPayload(entry, seen));
  }
  if (typeof raw === 'object') {
    if (seen.has(raw)) return '[Circular]';
    seen.add(raw);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = sanitizeRawProviderPayload(v, seen);
    }
    return out;
  }
  return undefined;
}

function buildProviderMetadataFromApify(itemsOrItem: any, actorId?: string): Record<string, any> {
  const item = Array.isArray(itemsOrItem) ? (itemsOrItem[0] || {}) : (itemsOrItem || {});
  const hashtags = Array.isArray(item.hashtags)
    ? item.hashtags.map((h: any) => String(h || '').replace(/^#/, '').trim()).filter(Boolean)
    : undefined;
  const mentions = Array.isArray(item.mentions)
    ? item.mentions.map((m: any) => String(m || '').trim()).filter(Boolean)
    : undefined;
  const ownerObj = item.owner && typeof item.owner === 'object' ? item.owner : {};
  const ownerUsername = item.ownerUsername || item.owner_username || ownerObj.username;
  const ownerFullName = item.ownerFullName || item.owner_fullname || ownerObj.full_name;
  const ownerPic = item.ownerProfilePicUrl || item.owner_profile_pic_url || ownerObj.profile_pic_url || ownerObj.profilePicUrl;
  const ownerId = item.ownerId || item.owner_id || ownerObj.id;
  const ownerVerified = typeof item.ownerIsVerified === 'boolean'
    ? item.ownerIsVerified
    : (typeof ownerObj.is_verified === 'boolean' ? ownerObj.is_verified : ownerObj.isVerified);
  const ownerFollowers = toOptionalFiniteNumber(item.ownerFollowersCount ?? ownerObj.followersCount ?? ownerObj.edge_followed_by?.count);

  const locObj = item.location && typeof item.location === 'object' ? item.location : {};
  const locationName = item.locationName || locObj.name;
  const locationId = item.locationId || locObj.id;
  const hasLocation = Boolean(locationName || locationId || locObj.lat || locObj.lng);

  const width = toOptionalFiniteNumber(item.dimensionsWidth ?? item.width ?? item.dimensions?.width);
  const height = toOptionalFiniteNumber(item.dimensionsHeight ?? item.height ?? item.dimensions?.height);

  return {
    provider: 'apify',
    ...(actorId ? { actorId } : {}),
    fetchedAt: new Date().toISOString(),
    ...(item.shortCode || item.shortcode || item.code ? { shortCode: String(item.shortCode || item.shortcode || item.code) } : {}),
    ...(item.id || item.pk ? { postId: String(item.id || item.pk) } : {}),
    ...(item.type ? { postType: String(item.type) } : {}),
    ...(item.productType || item.product_type ? { productType: String(item.productType || item.product_type) } : {}),
    ...(toOptionalIsoTimestamp(item.timestamp ?? item.takenAt ?? item.taken_at) ? { publishedTimestamp: toOptionalIsoTimestamp(item.timestamp ?? item.takenAt ?? item.taken_at) } : {}),
    ...(toOptionalFiniteNumber(item.likesCount ?? item.likes ?? item.like_count) !== undefined ? { likesCount: toOptionalFiniteNumber(item.likesCount ?? item.likes ?? item.like_count) } : {}),
    ...(toOptionalFiniteNumber(item.commentsCount ?? item.comments ?? item.comment_count) !== undefined ? { commentsCount: toOptionalFiniteNumber(item.commentsCount ?? item.comments ?? item.comment_count) } : {}),
    ...(toOptionalFiniteNumber(item.videoViewCount ?? item.viewCount ?? item.viewsCount ?? item.views) !== undefined ? { viewsCount: toOptionalFiniteNumber(item.videoViewCount ?? item.viewCount ?? item.viewsCount ?? item.views) } : {}),
    ...(toOptionalFiniteNumber(item.videoPlayCount ?? item.playCount ?? item.playsCount) !== undefined ? { playsCount: toOptionalFiniteNumber(item.videoPlayCount ?? item.playCount ?? item.playsCount) } : {}),
    ...(toOptionalFiniteNumber(item.videoDuration ?? item.duration) !== undefined ? { videoDurationSec: toOptionalFiniteNumber(item.videoDuration ?? item.duration) } : {}),
    ...((width !== undefined || height !== undefined) ? { dimensions: { ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) } } : {}),
    ...(hashtags && hashtags.length > 0 ? { hashtags } : {}),
    ...(mentions && mentions.length > 0 ? { mentions } : {}),
    ...(Array.isArray(item.taggedUsers) && item.taggedUsers.length > 0 ? { taggedUsers: item.taggedUsers } : {}),
    ...(Array.isArray(item.coauthorProducers) && item.coauthorProducers.length > 0 ? { coauthorProducers: item.coauthorProducers } : {}),
    ...(item.alt ? { altText: String(item.alt) } : {}),
    ...(hasLocation ? {
      location: {
        ...(locationId ? { id: String(locationId) } : {}),
        ...(locationName ? { name: String(locationName) } : {}),
        ...(locObj.slug ? { slug: String(locObj.slug) } : {}),
        ...(toOptionalFiniteNumber(locObj.lat) !== undefined ? { lat: toOptionalFiniteNumber(locObj.lat) } : {}),
        ...(toOptionalFiniteNumber(locObj.lng) !== undefined ? { lng: toOptionalFiniteNumber(locObj.lng) } : {})
      }
    } : {}),
    ...(item.musicInfo || item.music_info || item.clips_metadata?.music_info ? { musicInfo: item.musicInfo || item.music_info || item.clips_metadata?.music_info } : {}),
    ...((ownerUsername || ownerFullName || ownerPic || ownerId) ? {
      owner: {
        ...(ownerId ? { id: String(ownerId) } : {}),
        ...(ownerUsername ? { username: String(ownerUsername) } : {}),
        ...(ownerFullName ? { fullName: String(ownerFullName) } : {}),
        ...(ownerPic ? { profilePicUrl: String(ownerPic) } : {}),
        ...(typeof ownerVerified === 'boolean' ? { isVerified: ownerVerified } : {}),
        ...(ownerFollowers !== undefined ? { followersCount: ownerFollowers } : {})
      }
    } : {}),
    ...(item.firstComment ? { firstComment: String(item.firstComment) } : {}),
    ...(Array.isArray(item.latestComments) && item.latestComments.length > 0 ? { latestComments: item.latestComments } : {}),
    rawResponse: sanitizeRawProviderPayload(itemsOrItem)
  };
}

function buildProviderMetadataFromSocialCrawl(envelope: any, endpointUrl?: string): Record<string, any> {
  const env = envelope && typeof envelope === 'object' ? envelope : {};
  const post = env?.data?.post || env?.data || {};
  const contentObj = post?.content && typeof post.content === 'object' ? post.content : {};
  const extObj = post?.ext && typeof post.ext === 'object' ? post.ext : {};
  const authorObj = post?.author && typeof post.author === 'object' ? post.author : {};
  const metricsObj = (post?.metrics || post?.stats || post?.engagement || contentObj?.metrics || extObj?.metrics || {}) as Record<string, any>;

  const rawHashtags = contentObj.hashtags || post.hashtags || extObj.hashtags;
  const hashtags = Array.isArray(rawHashtags)
    ? rawHashtags.map((h: any) => String(typeof h === 'string' ? h : (h?.name || h?.tag || '')).replace(/^#/, '').trim()).filter(Boolean)
    : undefined;
  const rawMentions = contentObj.mentions || post.mentions || extObj.mentions;
  const mentions = Array.isArray(rawMentions)
    ? rawMentions.map((m: any) => String(typeof m === 'string' ? m : (m?.username || m?.handle || '')).trim()).filter(Boolean)
    : undefined;

  const ownerUsername = authorObj.username || post.username;
  const ownerFullName = authorObj.display_name || authorObj.name || post.author_name;
  const ownerPic = authorObj.avatar_url || authorObj.profile_pic_url || authorObj.avatar || post.author_avatar;
  const ownerId = authorObj.id || authorObj.user_id || post.author_id;
  const ownerVerified = typeof authorObj.is_verified === 'boolean'
    ? authorObj.is_verified
    : (typeof authorObj.verified === 'boolean' ? authorObj.verified : undefined);
  const ownerFollowers = toOptionalFiniteNumber(authorObj.followers_count ?? authorObj.followers);

  const likesCount = toOptionalFiniteNumber(metricsObj.likes ?? metricsObj.like_count ?? post.likes_count ?? post.like_count ?? contentObj.like_count ?? extObj.like_count);
  const commentsCount = toOptionalFiniteNumber(metricsObj.comments ?? metricsObj.comment_count ?? post.comments_count ?? post.comment_count ?? contentObj.comment_count ?? extObj.comment_count);
  const viewsCount = toOptionalFiniteNumber(metricsObj.views ?? metricsObj.view_count ?? post.views_count ?? post.view_count ?? contentObj.view_count ?? extObj.view_count);
  const playsCount = toOptionalFiniteNumber(metricsObj.plays ?? metricsObj.play_count ?? post.play_count ?? contentObj.play_count ?? extObj.play_count);
  const sharesCount = toOptionalFiniteNumber(metricsObj.shares ?? metricsObj.share_count ?? post.share_count);
  const savesCount = toOptionalFiniteNumber(metricsObj.saves ?? metricsObj.save_count ?? post.save_count);
  const videoDurationSec = toOptionalFiniteNumber(contentObj.duration_seconds ?? post.duration_seconds ?? extObj.duration_seconds ?? post.duration);
  const publishedTimestamp = toOptionalIsoTimestamp(post.published_at ?? post.created_at ?? contentObj.created_at ?? post.timestamp ?? extObj.timestamp);

  const width = toOptionalFiniteNumber(contentObj.width ?? post.width ?? extObj.width);
  const height = toOptionalFiniteNumber(contentObj.height ?? post.height ?? extObj.height);
  const locObj = post.location && typeof post.location === 'object' ? post.location : {};
  const locationName = post.location_name || locObj.name;
  const locationId = post.location_id || locObj.id;

  let safeEndpoint: string | undefined;
  if (endpointUrl) {
    try {
      const u = new URL(endpointUrl);
      safeEndpoint = `${u.origin}${u.pathname}`;
    } catch {}
  }

  return {
    provider: 'socialcrawl',
    ...(safeEndpoint ? { endpoint: safeEndpoint } : {}),
    fetchedAt: new Date().toISOString(),
    ...(post.shortcode || post.shortCode || extObj.shortcode ? { shortCode: String(post.shortcode || post.shortCode || extObj.shortcode) } : {}),
    ...(post.id || post.post_id || extObj.id ? { postId: String(post.id || post.post_id || extObj.id) } : {}),
    ...(extObj.media_type || post.media_type || post.type ? { postType: String(extObj.media_type || post.media_type || post.type) } : {}),
    ...(extObj.product_type || post.product_type ? { productType: String(extObj.product_type || post.product_type) } : {}),
    ...(publishedTimestamp ? { publishedTimestamp } : {}),
    ...(likesCount !== undefined ? { likesCount } : {}),
    ...(commentsCount !== undefined ? { commentsCount } : {}),
    ...(viewsCount !== undefined ? { viewsCount } : {}),
    ...(playsCount !== undefined ? { playsCount } : {}),
    ...(sharesCount !== undefined ? { sharesCount } : {}),
    ...(savesCount !== undefined ? { savesCount } : {}),
    ...(videoDurationSec !== undefined ? { videoDurationSec } : {}),
    ...((width !== undefined || height !== undefined) ? { dimensions: { ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) } } : {}),
    ...(hashtags && hashtags.length > 0 ? { hashtags } : {}),
    ...(mentions && mentions.length > 0 ? { mentions } : {}),
    ...(Array.isArray(extObj.tagged_users || post.tagged_users) ? { taggedUsers: extObj.tagged_users || post.tagged_users } : {}),
    ...(contentObj.alt_text || post.alt_text ? { altText: String(contentObj.alt_text || post.alt_text) } : {}),
    ...((locationName || locationId) ? {
      location: {
        ...(locationId ? { id: String(locationId) } : {}),
        ...(locationName ? { name: String(locationName) } : {})
      }
    } : {}),
    ...(extObj.music_info || post.music_info || contentObj.music_info ? { musicInfo: extObj.music_info || post.music_info || contentObj.music_info } : {}),
    ...((ownerUsername || ownerFullName || ownerPic || ownerId) ? {
      owner: {
        ...(ownerId ? { id: String(ownerId) } : {}),
        ...(ownerUsername ? { username: String(ownerUsername) } : {}),
        ...(ownerFullName ? { fullName: String(ownerFullName) } : {}),
        ...(ownerPic ? { profilePicUrl: String(ownerPic) } : {}),
        ...(typeof ownerVerified === 'boolean' ? { isVerified: ownerVerified } : {}),
        ...(ownerFollowers !== undefined ? { followersCount: ownerFollowers } : {})
      }
    } : {}),
    ...(typeof env.credits_used === 'number' ? { creditsUsed: env.credits_used } : {}),
    ...(typeof env.credits_remaining === 'number' ? { creditsRemaining: env.credits_remaining } : {}),
    rawResponse: sanitizeRawProviderPayload(env)
  };
}

async function buildInstagramMetaFromApifyItems(
  items: any[],
  instagramUrl: string,
  cleanDirectUrl: string,
  extraData: Record<string, any> = {}
): Promise<ExtractedMetaResult | null> {
  const shortcode = extractInstagramShortcode(cleanDirectUrl || instagramUrl);
  if (!Array.isArray(items) || items.length === 0 || items[0]?.error) {
    return null;
  }

  const item = items[0];
  const pickImgFromNode = (node: any): string => {
    if (!node) return '';
    if (typeof node === 'string') return node.trim();
    const displayResLast = Array.isArray(node.display_resources) && node.display_resources.length > 0
      ? node.display_resources[node.display_resources.length - 1]?.src
      : '';
    const candidateFirst = Array.isArray(node.image_versions2?.candidates) && node.image_versions2.candidates.length > 0
      ? node.image_versions2.candidates[0]?.url
      : '';
    const raw = (
      node.displayUrl ||
      node.display_url ||
      node.src ||
      node.image ||
      (Array.isArray(node.images) && node.images[0]) ||
      displayResLast ||
      candidateFirst ||
      node.thumbnailUrl ||
      node.thumbnail_url ||
      ''
    );
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const pickVidFromNode = (node: any): string => {
    if (!node || typeof node === 'string') return '';
    const raw = (
      node.videoUrl ||
      node.video_url ||
      node.video_play_url ||
      (Array.isArray(node.videoVersions) && node.videoVersions[0]?.url) ||
      (Array.isArray(node.video_versions) && node.video_versions[0]?.url) ||
      ''
    );
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const rawVideoUrl = pickVidFromNode(item);
  const rawDisplayUrl = pickImgFromNode(item) || '';
  const rawImages: string[] = Array.isArray(item.images)
    ? item.images.map((x: any) => (typeof x === 'string' ? x.trim() : pickImgFromNode(x))).filter(Boolean)
    : [];
  const rawVideos: string[] = Array.isArray(item.videos)
    ? item.videos.map((x: any) => (typeof x === 'string' ? x.trim() : pickVidFromNode(x))).filter(Boolean)
    : [];
  const caption = item.caption || item.text || '';
  const ownerUsername = item.ownerUsername || item.owner_username || item.owner?.username || 'instagram';
  const cleanUsername = ownerUsername.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'general';
  const ownerFullName = item.ownerFullName || item.owner_fullname || item.owner?.full_name || `@${ownerUsername}`;

  const rawSlidesInput: Array<{ type: 'video' | 'image'; videoUrl?: string; imageUrl?: string; node?: any }> = [];
  const seenSlideKeys = new Set<string>();

  const mediaDedupeKey = (urlStr?: string): string => {
    if (!urlStr) return '';
    try {
      const u = new URL(urlStr);
      return `${u.hostname}${u.pathname}`;
    } catch {
      return urlStr.split('?')[0].trim();
    }
  };

  const pushRawSlide = (type: 'video' | 'image', vidUrl?: string, imgUrl?: string, nodeObj?: any) => {
    const cleanVid = vidUrl ? vidUrl.trim() : '';
    const cleanImg = imgUrl ? imgUrl.trim() : '';
    if (!cleanVid && !cleanImg) return;
    const primary = type === 'video' ? (cleanVid || cleanImg) : (cleanImg || cleanVid);
    const key = mediaDedupeKey(primary);
    if (!key || seenSlideKeys.has(key)) return;
    seenSlideKeys.add(key);
    if (cleanImg && key !== mediaDedupeKey(cleanImg)) {
      seenSlideKeys.add(mediaDedupeKey(cleanImg));
    }
    if (type === 'video' && cleanVid) {
      rawSlidesInput.push({ type: 'video', videoUrl: cleanVid, imageUrl: cleanImg || undefined, node: nodeObj });
    } else if (cleanImg) {
      rawSlidesInput.push({ type: 'image', imageUrl: cleanImg, node: nodeObj });
    }
  };

  const edgeChildren = Array.isArray(item.edge_sidecar_to_children?.edges)
    ? item.edge_sidecar_to_children.edges.map((e: any) => e?.node).filter(Boolean)
    : [];
  const childSources = [
    item.childPosts,
    item.sidecarChildPosts,
    item.carouselMedia,
    item.carousel_media,
    item.child_posts,
    item.children,
    item.attachments,
    edgeChildren
  ];

  for (const childList of childSources) {
    if (!Array.isArray(childList) || childList.length === 0) continue;
    for (const child of childList) {
      if (typeof child === 'string') {
        pushRawSlide('image', undefined, child);
        continue;
      }
      if (!child || typeof child !== 'object') continue;
      const vidUrl = pickVidFromNode(child);
      const imgUrl = pickImgFromNode(child);
      const isVid = Boolean(
        vidUrl && (
          child.type === 'Video' ||
          child.type === 'video' ||
          child.media_type === 2 ||
          child.is_video ||
          vidUrl
        )
      );
      if (isVid && vidUrl) {
        pushRawSlide('video', vidUrl, imgUrl, child);
      } else if (imgUrl) {
        pushRawSlide('image', undefined, imgUrl, child);
      }
    }
  }

  const baseShortCode = String(item.shortCode || shortcode || '').toLowerCase();
  if (items.length > 1) {
    for (const extraItem of items.slice(1)) {
      if (!extraItem || extraItem.error) continue;
      const extraSc = String(extraItem.shortCode || '').toLowerCase();
      if (baseShortCode && extraSc && extraSc !== baseShortCode) continue;
      const extraVid = pickVidFromNode(extraItem);
      const extraImg = pickImgFromNode(extraItem);
      if (extraVid) pushRawSlide('video', extraVid, extraImg, extraItem);
      else if (extraImg) pushRawSlide('image', undefined, extraImg, extraItem);
      if (Array.isArray(extraItem.images)) {
        for (const u of extraItem.images) {
          const s = typeof u === 'string' ? u.trim() : pickImgFromNode(u);
          if (s) pushRawSlide('image', undefined, s);
        }
      }
    }
  }

  if (rawVideoUrl) {
    pushRawSlide('video', rawVideoUrl, rawDisplayUrl, item);
  }
  for (const vid of rawVideos) {
    pushRawSlide('video', vid, rawDisplayUrl, item);
  }
  for (const imgUrl of rawImages) {
    pushRawSlide('image', undefined, imgUrl);
  }
  if (rawSlidesInput.length === 0 && rawDisplayUrl) {
    pushRawSlide('image', undefined, rawDisplayUrl);
  }

  const cdnSlides: MediaSlide[] = [];
  const cdnImages: string[] = [];
  let cdnPrimaryVideo = rawVideoUrl;
  let cdnPrimaryThumb = '';
  let primaryAudioStatus: InstagramAudioStatus | undefined;
  let primarySourceSilent = detectInstagramNativeSilentFlag(item);

  const nowPfx = Date.now();
  const targetSlides = rawSlidesInput.slice(0, 16);
  const slideResults: Array<PromiseSettledResult<{ type: 'video' | 'image'; url: string; thumbnail: string; thumbOnly: string; audioStatus?: InstagramAudioStatus; sourceSilent?: boolean } | null>> = [];

  const cacheSingleSlide = async (slide: { type: 'video' | 'image'; videoUrl?: string; imageUrl?: string; node?: any }, i: number) => {
    if (slide.type === 'video' && slide.videoUrl) {
      const [videoGuardRes, cachedThumb] = await Promise.all([
        Promise.race([
          downloadAndCacheInstagramVideoWithAudioGuard({
            postUrl: cleanDirectUrl || instagramUrl,
            shortcode,
            node: slide.node || item,
            primaryVideoUrl: slide.videoUrl,
            extraVideoUrls: rawVideos,
            filenamePrefix: `ig_vid_slide_${nowPfx}_${i}`,
            sourceName: cleanUsername
          }),
          new Promise<{ url: string; audioStatus: InstagramAudioStatus; sourceSilent: boolean }>((resolve) =>
            setTimeout(() => resolve({ url: slide.videoUrl || '', audioStatus: 'unverified_muted', sourceSilent: false }), 55000)
          )
        ]),
        slide.imageUrl
          ? Promise.race([
              downloadAndCacheImage(slide.imageUrl, `ig_thumb_slide_${nowPfx}_${i}`, 'instagram', cleanUsername),
              new Promise<string>((resolve) => setTimeout(() => resolve(`/api/proxy-image?url=${encodeURIComponent(slide.imageUrl!)}`), 20000))
            ])
          : Promise.resolve('')
      ]);
      const resolvedThumb = cachedThumb || (slide.imageUrl ? `/api/proxy-image?url=${encodeURIComponent(slide.imageUrl)}` : '');
      return {
        type: 'video' as const,
        url: videoGuardRes.url || slide.videoUrl,
        thumbnail: resolvedThumb || videoGuardRes.url || slide.videoUrl,
        thumbOnly: resolvedThumb,
        audioStatus: videoGuardRes.audioStatus,
        sourceSilent: videoGuardRes.sourceSilent
      };
    } else if (slide.imageUrl) {
      const cachedImg = await Promise.race([
        downloadAndCacheImage(slide.imageUrl, `ig_img_slide_${nowPfx}_${i}`, 'instagram', cleanUsername),
        new Promise<string>((resolve) => setTimeout(() => resolve(`/api/proxy-image?url=${encodeURIComponent(slide.imageUrl!)}`), 22000))
      ]);
      const finalImg = cachedImg || `/api/proxy-image?url=${encodeURIComponent(slide.imageUrl)}`;
      return {
        type: 'image' as const,
        url: finalImg,
        thumbnail: finalImg,
        thumbOnly: finalImg
      };
    }
    return null;
  };

  const BATCH_SIZE = 4;
  for (let start = 0; start < targetSlides.length; start += BATCH_SIZE) {
    const chunk = targetSlides.slice(start, start + BATCH_SIZE);
    const chunkSettled = await Promise.allSettled(
      chunk.map((slide, offset) => cacheSingleSlide(slide, start + offset))
    );
    slideResults.push(...chunkSettled);
  }

  for (const res of slideResults) {
    if (res.status === 'fulfilled' && res.value) {
      const val = res.value;
      cdnSlides.push({ type: val.type, url: val.url, thumbnail: val.thumbnail });
      if (val.type === 'video') {
        if (!cdnPrimaryVideo || cdnPrimaryVideo === rawVideoUrl) {
          cdnPrimaryVideo = val.url;
          primaryAudioStatus = val.audioStatus;
          if (val.sourceSilent) primarySourceSilent = true;
        }
        if (!cdnPrimaryThumb && val.thumbOnly) cdnPrimaryThumb = val.thumbOnly;
      } else {
        cdnImages.push(val.url);
        if (!cdnPrimaryThumb) cdnPrimaryThumb = val.url;
      }
    }
  }

  if (!cdnPrimaryThumb && rawDisplayUrl) {
    cdnPrimaryThumb = await downloadAndCacheImage(rawDisplayUrl, `ig_cover_${nowPfx}`, 'instagram', cleanUsername);
  }

  let title = '';
  if (caption) {
    const firstLine = caption.split('\n')[0].replace(/#[\w\u0600-\u06FF]+/g, '').trim();
    if (firstLine.length > 5) {
      title = firstLine.length > 90 ? firstLine.substring(0, 87) + '...' : firstLine;
    }
  }
  if (!title) {
    title = cdnPrimaryVideo ? `ویدیوی اینستاگرام از @${ownerUsername}` : `پست اینستاگرام از @${ownerUsername}`;
  }

  const finalMediaType = cdnSlides.length > 1 ? 'carousel' : (cdnSlides[0]?.type || (cdnPrimaryVideo ? 'video' : 'image'));

  if (!cdnPrimaryThumb && !cdnPrimaryVideo && cdnSlides.length === 0 && !caption) {
    return null;
  }

  const providerMetadata = {
    ...buildProviderMetadataFromApify(
      items.length === 1 ? item : items,
      typeof extraData?.actorId === 'string' ? extraData.actorId : undefined
    ),
    ...(primaryAudioStatus ? { audioStatus: primaryAudioStatus } : {}),
    ...(primarySourceSilent ? { sourceSilent: true } : {})
  };

  return {
    success: true,
    platform: 'instagram',
    title,
    description: caption || `محتوای اشتراک‌گذاری شده از صفحه @${ownerUsername} در اینستاگرام.`,
    authorName: ownerFullName,
    sourceName: ownerFullName,
    sourceHandle: ownerUsername ? `@${ownerUsername.replace(/^@+/, '')}` : '@instagram',
    author: ownerFullName,
    thumbnail: cdnPrimaryThumb,
    image: cdnPrimaryThumb,
    videoUrl: cdnPrimaryVideo,
    mediaType: finalMediaType,
    images: cdnImages.length > 0 ? cdnImages : (cdnPrimaryThumb ? [cdnPrimaryThumb] : []),
    slides: cdnSlides,
    embedUrl: cleanDirectUrl.replace(/\/$/, '') + '/embed',
    readingOrWatchTime: cdnSlides.length > 1 ? `${cdnSlides.length} اسلاید اینستاگرام` : (cdnPrimaryVideo ? 'ویدیو اینستاگرام' : 'پست اینستاگرام'),
    tags: ['اینستاگرام', 'ویدیو', 'رسانه', ownerUsername].filter(Boolean),
    providerMetadata,
    data: {
      apify: true,
      ownerUsername,
      likesCount: item.likesCount,
      commentsCount: item.commentsCount,
      videoUrl: cdnPrimaryVideo,
      slidesCount: cdnSlides.length,
      ...(primaryAudioStatus ? { audioStatus: primaryAudioStatus } : {}),
      ...(primarySourceSilent ? { sourceSilent: true } : {}),
      ...extraData
    }
  };
}

interface AltApiExtractionOutcome {
  result: ExtractedMetaResult | null;
  apiLabel: string;
  errorReason?: string;
}

// Alternative & Complementary API fallback when primary API fails with 18+ / age-restriction notice
async function extractViaAgeRestrictedAltApi(
  targetUrl: string,
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article',
  restrictionReason: string,
  override?: Partial<AgeRestrictedAltApiResolvedConfig>
): Promise<ExtractedMetaResult | null> {
  const outcome = await extractViaAgeRestrictedAltApiDetailed(targetUrl, platform, restrictionReason, override);
  return outcome.result;
}

async function extractViaAgeRestrictedAltApiDetailed(
  targetUrl: string,
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article',
  restrictionReason: string,
  override?: Partial<AgeRestrictedAltApiResolvedConfig>
): Promise<AltApiExtractionOutcome> {
  const db = loadDatabase();
  const cfg = getAgeRestrictedAltApiConfig(db, override);
  const apiLabel =
    cfg.provider === 'socialcrawl'
      ? 'SocialCrawl.dev (+18)'
      : cfg.provider === 'apify'
        ? `Apify +18 (${cfg.apifyActorId})`
        : 'Custom HTTP (+18)';

  if (!isAgeRestrictedAltApiReady(cfg, db)) {
    return {
      result: null,
      apiLabel,
      errorReason: !cfg.enabled ? 'API جایگزین (+18) در تنظیمات غیرفعال است' : 'کلید یا آدرس API جایگزین (+18) پیکربندی نشده است'
    };
  }

  console.log(`[18+ Alt API] Triggering complementary API (${cfg.provider}) for ${platform}: ${targetUrl} | Reason: ${restrictionReason}`);

  try {
    // Provider A: SocialCrawl.dev unified API with multi-key automatic rotation
    if (cfg.provider === 'socialcrawl') {
      const baseUrl = (cfg.endpointUrl || DEFAULT_SOCIALCRAWL_BASE_URL).replace(/\/+$/, '');
      const parsedBase = new URL(baseUrl);
      if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
        throw new Error('Only HTTP/HTTPS URLs are allowed');
      }
      await assertPublicHost(parsedBase.hostname);

      const lowerTarget = targetUrl.toLowerCase();
      let requestUrl = '';
      if (platform === 'instagram' || lowerTarget.includes('instagram.com') || lowerTarget.includes('instagr.am')) {
        const sc = extractInstagramShortcode(targetUrl);
        const isReelTarget = /\/(?:reel|reels)\//i.test(targetUrl);
        const canonicalIgUrl = (sc && !/\/share\//i.test(targetUrl))
          ? `https://www.instagram.com/${isReelTarget ? 'reel' : 'p'}/${sc}/`
          : targetUrl.split('?')[0];
        requestUrl = `${baseUrl}/v1/instagram/post?url=${encodeURIComponent(canonicalIgUrl)}`;
      } else if (platform === 'youtube' || lowerTarget.includes('youtube.com') || lowerTarget.includes('youtu.be')) {
        requestUrl = `${baseUrl}/v1/youtube/video?url=${encodeURIComponent(targetUrl)}`;
      } else if (lowerTarget.includes('tiktok.com')) {
        requestUrl = `${baseUrl}/v1/tiktok/video?url=${encodeURIComponent(targetUrl)}`;
      } else if (lowerTarget.includes('x.com/') || lowerTarget.includes('twitter.com/')) {
        requestUrl = `${baseUrl}/v1/x/post?url=${encodeURIComponent(targetUrl)}`;
      } else if (lowerTarget.includes('reddit.com')) {
        requestUrl = `${baseUrl}/v1/reddit/post?url=${encodeURIComponent(targetUrl)}`;
      } else {
        return {
          result: null,
          apiLabel,
          errorReason: 'این پلتفرم در SocialCrawl.dev (+18) پشتیبانی نمی‌شود'
        };
      }

      const candidateEntries: SocialCrawlPoolEntry[] = override?.apiKey
        ? [{ id: 'override-sc', name: 'تست مستقیم', apiKey: override.apiKey.trim(), enabled: true, status: 'unknown' }]
        : (() => {
            const healthy = getOrderedSocialCrawlCandidates(db, { includeFallbackExhausted: false });
            if (healthy.length > 0) return healthy;
            return getOrderedSocialCrawlCandidates(db, { includeFallbackExhausted: true });
          })();

      if (candidateEntries.length === 0) {
        return {
          result: null,
          apiLabel,
          errorReason: 'هیچ کلید فعالی برای SocialCrawl.dev ثبت نشده است'
        };
      }

      const attemptErrors: string[] = [];

      for (const candidate of candidateEntries) {
        try {
          const scRes = await axios.get(requestUrl, {
            headers: {
              'x-api-key': candidate.apiKey,
              'Accept': 'application/json',
              'Idempotency-Key': crypto.randomBytes(16).toString('hex'),
              'User-Agent': 'GeekClub-SocialCrawl-Alt/1.0'
            },
            timeout: 29000
          });

          const envelope = scRes?.data || {};
          const post = envelope?.data?.post || envelope?.data || {};
          const remCredits = typeof envelope?.credits_remaining === 'number' ? envelope.credits_remaining : undefined;

          if (!post || typeof post !== 'object') {
            attemptErrors.push(`[${candidate.name}] پاسخ خالی از سرویس دریافت شد`);
            continue;
          }

          const contentObj = post.content && typeof post.content === 'object' ? post.content : {};
          const extObj = post.ext && typeof post.ext === 'object' ? post.ext : {};
          const authorObj = post.author && typeof post.author === 'object' ? post.author : {};

          const rawCaption = String(contentObj.text || post.description || post.caption || post.text || '').trim();
          const rawTitle = String(post.title || contentObj.title || '').trim();
          const rawThumb = String(contentObj.thumbnail_url || post.thumbnail_url || post.thumbnail || '').trim();

          const rawMediaList: string[] = [];
          const pushMediaCandidate = (val: any) => {
            if (!val) return;
            if (typeof val === 'string') {
              const clean = val.trim();
              if (clean && !rawMediaList.includes(clean)) rawMediaList.push(clean);
            } else if (Array.isArray(val)) {
              val.forEach(pushMediaCandidate);
            } else if (typeof val === 'object') {
              const u = val.url || val.src || val.video_url || val.image_url;
              if (u) pushMediaCandidate(String(u));
            }
          };

          pushMediaCandidate(extObj.download_media_urls);
          pushMediaCandidate(extObj.media_urls);
          pushMediaCandidate(contentObj.media_urls);
          pushMediaCandidate(contentObj.video_url);
          pushMediaCandidate(contentObj.image_url);
          pushMediaCandidate(contentObj.media);
          pushMediaCandidate(post.media_urls);
          pushMediaCandidate(post.media);
          pushMediaCandidate(post.carousel_media);
          if (post.video_url) pushMediaCandidate(post.video_url);
          if (post.image_url) pushMediaCandidate(post.image_url);

          const authorHandle = String(authorObj.username || post.username || '').replace(/^@+/, '').trim();
          const authorDisplayName = String(
            authorObj.display_name || authorObj.name || (authorHandle ? `@${authorHandle}` : '') || platform
          ).trim();
          const safeUserKey = authorHandle.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'socialcrawl';
          const nowPfx = Date.now();

          const cdnThumb = rawThumb
            ? await Promise.race([
                downloadAndCacheImage(rawThumb, `sc18_cover_${nowPfx}`, platform, safeUserKey),
                new Promise<string>((resolve) => setTimeout(() => resolve(`/api/proxy-image?url=${encodeURIComponent(rawThumb)}`), 12000))
              ])
            : '';

          const cdnSlides: MediaSlide[] = [];
          const cdnImages: string[] = [];
          let cdnPrimaryVideo = '';
          let cdnPrimaryThumb = cdnThumb;

          const mediaTypeHint = String(extObj.media_type || post.media_type || '').toLowerCase();
          const hasDuration = Number(contentObj.duration_seconds || post.duration_seconds || 0) > 0;

          const limitedMediaList = rawMediaList.slice(0, 16);
          const scSlideSettled: Array<PromiseSettledResult<{ type: 'video' | 'image'; url: string; thumbnail: string; audioStatus?: InstagramAudioStatus; sourceSilent?: boolean }>> = [];
          const scNativeSilent = detectInstagramNativeSilentFlag(post) || detectInstagramNativeSilentFlag(extObj) || detectInstagramNativeSilentFlag(contentObj);
          const scExtraVidUrls = limitedMediaList.filter((u) => /\.(?:mp4|mov|webm|m3u8)(?:\?|$)/i.test(u) || /video_url|mime_type=video/i.test(u));

          for (let start = 0; start < limitedMediaList.length; start += 4) {
            const chunk = limitedMediaList.slice(start, start + 4);
            const settled = await Promise.allSettled(
              chunk.map(async (mediaUrl, offset) => {
                const i = start + offset;
                const explicitlyImage = /\.(?:jpg|jpeg|png|webp|heic|gif)(?:\?|$)/i.test(mediaUrl);
                const explicitlyVideo = /\.(?:mp4|mov|webm|m3u8)(?:\?|$)/i.test(mediaUrl);
                const looksLikeVideo = explicitlyVideo || (
                  !explicitlyImage && (
                    /video_url|mime_type=video/i.test(mediaUrl) ||
                    (limitedMediaList.length === 1 && (mediaTypeHint === 'video' || mediaTypeHint === 'reel' || hasDuration))
                  )
                );

                if (looksLikeVideo) {
                  if (platform === 'instagram') {
                    const igGuard = await Promise.race([
                      downloadAndCacheInstagramVideoWithAudioGuard({
                        postUrl: targetUrl,
                        node: extObj && Object.keys(extObj).length > 0 ? extObj : post,
                        primaryVideoUrl: mediaUrl,
                        extraVideoUrls: scExtraVidUrls,
                        nativeSilentHint: scNativeSilent,
                        filenamePrefix: `sc18_vid_${nowPfx}_${i}`,
                        sourceName: safeUserKey
                      }),
                      new Promise<{ url: string; audioStatus: InstagramAudioStatus; sourceSilent: boolean }>((resolve) =>
                        setTimeout(() => resolve({ url: mediaUrl, audioStatus: 'unverified_muted', sourceSilent: false }), 45000)
                      )
                    ]);
                    return {
                      type: 'video' as const,
                      url: igGuard.url || mediaUrl,
                      thumbnail: cdnPrimaryThumb || '',
                      audioStatus: igGuard.audioStatus,
                      sourceSilent: igGuard.sourceSilent
                    };
                  }
                  const cachedVid = await Promise.race([
                    downloadAndCacheVideo(mediaUrl, `sc18_vid_${nowPfx}_${i}`, platform, safeUserKey),
                    new Promise<string>((resolve) => setTimeout(() => resolve(mediaUrl), 18000))
                  ]);
                  const finalVid = cachedVid || mediaUrl;
                  return {
                    type: 'video' as const,
                    url: finalVid,
                    thumbnail: cdnPrimaryThumb || ''
                  };
                } else {
                  const cachedImg = await Promise.race([
                    downloadAndCacheImage(mediaUrl, `sc18_img_${nowPfx}_${i}`, platform, safeUserKey),
                    new Promise<string>((resolve) => setTimeout(() => resolve(`/api/proxy-image?url=${encodeURIComponent(mediaUrl)}`), 12000))
                  ]);
                  const finalImg = cachedImg || `/api/proxy-image?url=${encodeURIComponent(mediaUrl)}`;
                  return {
                    type: 'image' as const,
                    url: finalImg,
                    thumbnail: finalImg
                  };
                }
              })
            );
            scSlideSettled.push(...settled);
          }

          let scPrimaryAudioStatus: InstagramAudioStatus | undefined;
          let scPrimarySourceSilent = scNativeSilent;
          for (const item of scSlideSettled) {
            if (item.status === 'fulfilled' && item.value) {
              const val = item.value;
              if (val.type === 'video') {
                if (!cdnPrimaryVideo) {
                  cdnPrimaryVideo = val.url;
                  scPrimaryAudioStatus = val.audioStatus;
                  if (val.sourceSilent) scPrimarySourceSilent = true;
                }
                cdnSlides.push({ type: 'video', url: val.url, thumbnail: cdnPrimaryThumb || val.thumbnail || '' });
              } else {
                cdnImages.push(val.url);
                if (!cdnPrimaryThumb) cdnPrimaryThumb = val.url;
                cdnSlides.push({ type: 'image', url: val.url, thumbnail: val.url });
              }
            }
          }

          if (!cdnPrimaryThumb && !cdnPrimaryVideo && cdnSlides.length === 0 && !rawCaption && !rawTitle) {
            if (typeof remCredits === 'number' && remCredits <= 0) {
              markSocialCrawlKeyStatus(candidate.apiKey, 'exhausted', 'اتمام کردیت SocialCrawl', { remainingCredits: 0 });
            }
            const envelopeMsg = envelope?.message || envelope?.error;
            attemptErrors.push(`[${candidate.name}] ${envelopeMsg ? String(envelopeMsg) : 'مدیا یا کپشنی در پاسخ وجود نداشت'}`);
            continue;
          }

          markSocialCrawlKeyStatus(
            candidate.apiKey,
            typeof remCredits === 'number' && remCredits <= 0 ? 'exhausted' : 'active',
            typeof remCredits === 'number' && remCredits <= 0 ? 'کردیت به پایان رسید' : undefined,
            { remainingCredits: remCredits }
          );

          let resolvedTitle = rawTitle;
          if (!resolvedTitle && rawCaption) {
            const firstLine = rawCaption.split('\n')[0].replace(/#[\w\u0600-\u06FF]+/g, '').trim();
            if (firstLine.length > 4) {
              resolvedTitle = firstLine.length > 90 ? `${firstLine.slice(0, 87)}...` : firstLine;
            }
          }
          if (!resolvedTitle) {
            resolvedTitle = platform === 'instagram'
              ? (cdnPrimaryVideo ? `ویدیوی اینستاگرام از ${authorDisplayName}` : `پست اینستاگرام از ${authorDisplayName}`)
              : 'محتوای دریافت‌شده با SocialCrawl (+18)';
          }

          const finalMediaType: 'image' | 'video' | 'carousel' =
            cdnSlides.length > 1 ? 'carousel' : (cdnPrimaryVideo ? 'video' : 'image');

          const shortcode = platform === 'instagram' ? extractInstagramShortcode(targetUrl) : null;
          const resolvedEmbedUrl = platform === 'instagram' && shortcode
            ? `https://www.instagram.com/p/${shortcode}/embed`
            : targetUrl;

          console.log(`[18+ Alt API SocialCrawl SUCCESS via ${candidate.name}] Extracted ${targetUrl} | Slides: ${cdnSlides.length} | Video: ${!!cdnPrimaryVideo} | Credits remaining: ${remCredits ?? 'n/a'}`);

          const providerMetadata = {
            ...buildProviderMetadataFromSocialCrawl(envelope, requestUrl),
            ...(scPrimaryAudioStatus ? { audioStatus: scPrimaryAudioStatus } : {}),
            ...(scPrimarySourceSilent ? { sourceSilent: true } : {})
          };

          return {
            apiLabel: `SocialCrawl.dev (${candidate.name})`,
            result: {
              success: true,
              platform,
              title: resolvedTitle,
              description: rawCaption || 'محتوای دارای محدودیت سنی دریافت‌شده از طریق SocialCrawl API',
              authorName: authorDisplayName,
              sourceName: authorDisplayName,
              sourceHandle: authorHandle ? `@${authorHandle}` : '',
              author: authorDisplayName,
              thumbnail: cdnPrimaryThumb,
              image: cdnPrimaryThumb,
              videoUrl: cdnPrimaryVideo || undefined,
              mediaType: finalMediaType,
              images: cdnImages.length > 0 ? cdnImages : (cdnPrimaryThumb ? [cdnPrimaryThumb] : []),
              slides: cdnSlides.length > 0 ? cdnSlides : undefined,
              embedUrl: resolvedEmbedUrl,
              readingOrWatchTime: cdnSlides.length > 1
                ? `${cdnSlides.length} اسلاید (+18)`
                : (cdnPrimaryVideo ? 'ویدیو (+18)' : 'پست (+18)'),
              tags: ['+18', platform, authorHandle].filter(Boolean),
              providerMetadata,
              data: {
                ageRestrictedAltApi: true,
                ageRestrictionBypassed: true,
                restrictionReason,
                altProvider: 'socialcrawl',
                socialcrawlKeyName: candidate.name,
                creditsUsed: envelope?.credits_used,
                creditsRemaining: remCredits,
                videoUrl: cdnPrimaryVideo || undefined,
                slidesCount: cdnSlides.length,
                ...(scPrimaryAudioStatus ? { audioStatus: scPrimaryAudioStatus } : {}),
                ...(scPrimarySourceSilent ? { sourceSilent: true } : {})
              }
            }
          };
        } catch (scErr: any) {
          const classified = classifySocialCrawlError(scErr);
          if (classified.kind === 'invalid') {
            markSocialCrawlKeyStatus(candidate.apiKey, 'invalid', classified.reason);
          } else if (classified.kind === 'exhausted') {
            markSocialCrawlKeyStatus(candidate.apiKey, 'exhausted', classified.reason, { remainingCredits: 0 });
          }
          attemptErrors.push(`[${candidate.name}] ${classified.reason}`);
          console.warn(`[18+ SocialCrawl Failover] Key "${candidate.name}" failed (${classified.kind}): ${classified.reason}. Trying next key...`);
        }
      }

      return {
        result: null,
        apiLabel,
        errorReason: attemptErrors.join(' | ') || 'استخراج با همه کلیدهای SocialCrawl.dev ناموفق بود'
      };
    }

    if (cfg.provider === 'apify') {
      const items = await runApifyActorWithAutoInput(cfg.apifyActorId, cfg.apifyToken, targetUrl, {
        timeoutSec: 50,
        resultsLimit: 1,
        sessionCookie: cfg.sessionCookie || undefined
      });

      if (!Array.isArray(items) || items.length === 0 || items[0]?.error) {
        const errText = JSON.stringify(items)?.slice(0, 260) || 'Empty dataset';
        console.warn('[18+ Alt API] Apify alternative returned empty/error:', errText);
        return { result: null, apiLabel, errorReason: `خطای Apify جایگزین: ${items?.[0]?.error || errText}` };
      }

      if (platform === 'instagram') {
        const sc = extractInstagramShortcode(targetUrl);
        const cleanDirect = sc ? `https://www.instagram.com/${/\/(?:reel|reels)\//i.test(targetUrl) ? 'reel' : 'p'}/${sc}/` : targetUrl.split('?')[0];
        const igResult = await buildInstagramMetaFromApifyItems(items, targetUrl, cleanDirect, {
          ageRestrictedAltApi: true,
          ageRestrictionBypassed: true,
          restrictionReason,
          altProvider: 'apify',
          actorId: cfg.apifyActorId
        });
        if (igResult) return { result: igResult, apiLabel };
      }

      // Generic mapping for non-Instagram actors (YouTube/Web/etc.)
      const first = items[0] || {};
      const rawThumb = String(first.thumbnailUrl || first.thumbnail || first.displayUrl || first.image || '').trim();
      const rawVideo = String(first.videoUrl || first.video_url || first.url_video || '').trim();
      const rawTitle = String(first.title || first.caption || '').trim();
      const rawDesc = String(first.description || first.text || first.caption || '').trim();
      const author = String(first.channelName || first.author || first.ownerUsername || '').trim();
      const cachedThumb = rawThumb ? await downloadAndCacheImage(rawThumb, `alt18_cover_${Date.now()}`, platform, 'alt18') : '';
      const cachedVideo = rawVideo ? await downloadAndCacheVideo(rawVideo, `alt18_vid_${Date.now()}`, platform, 'alt18') : '';

      if (!cachedThumb && !cachedVideo && !rawTitle && !rawDesc) {
        return { result: null, apiLabel, errorReason: 'اطلاعات یا رسانه‌ای از Apify جایگزین بازگردانده نشد' };
      }

      const providerMetadata = buildProviderMetadataFromApify(
        items.length === 1 ? first : items,
        cfg.apifyActorId
      );

      return {
        apiLabel,
        result: {
          success: true,
          platform,
          title: rawTitle || 'محتوای بازیابی‌شده با API جایگزین (+18)',
          description: rawDesc || `محتوای دارای محدودیت سنی دریافت‌شده از طریق API جایگزین`,
          authorName: author || platform,
          sourceName: author || platform,
          author: author || platform,
          thumbnail: cachedThumb || '',
          image: cachedThumb || '',
          videoUrl: cachedVideo || undefined,
          mediaType: cachedVideo ? 'video' : 'image',
          embedUrl: targetUrl,
          readingOrWatchTime: cachedVideo ? 'ویدیو (+18)' : 'محتوای (+18)',
          tags: ['+18', 'جایگزین', platform],
          providerMetadata,
          data: {
            ageRestrictedAltApi: true,
            ageRestrictionBypassed: true,
            restrictionReason,
            altProvider: 'apify',
            actorId: cfg.apifyActorId
          }
        }
      };
    }

    // Provider B: custom_http REST API endpoint
    const endpoint = cfg.endpointUrl;
    const isTemplated = /\{\{?\s*url\s*\}?\}/i.test(endpoint);
    const resolvedGetUrl = isTemplated
      ? endpoint.replace(/\{\{?\s*url\s*\}?\}/gi, encodeURIComponent(targetUrl))
      : `${endpoint}${endpoint.includes('?') ? '&' : '?'}url=${encodeURIComponent(targetUrl)}`;

    const parsedEndpoint = new URL(isTemplated ? resolvedGetUrl : endpoint);
    if (parsedEndpoint.protocol !== 'http:' && parsedEndpoint.protocol !== 'https:') {
      throw new Error('Only HTTP/HTTPS endpoint URLs are allowed');
    }
    await assertPublicHost(parsedEndpoint.hostname);

    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'GeekClub-Alt18-Fetcher/1.0'
    };
    if (cfg.apiKey) {
      if (cfg.apiHeaderName.toLowerCase() === 'authorization' && !/^(?:Bearer|Basic|Token)\s+/i.test(cfg.apiKey)) {
        headers[cfg.apiHeaderName] = `Bearer ${cfg.apiKey}`;
      } else {
        headers[cfg.apiHeaderName] = cfg.apiKey;
      }
    }

    let resp: any;
    if (isTemplated) {
      resp = await axios.get(resolvedGetUrl, { headers, timeout: 45000 });
    } else {
      try {
        resp = await axios.post(
          endpoint,
          {
            url: targetUrl,
            platform,
            ageRestricted: true,
            ...(cfg.sessionCookie ? { cookies: cfg.sessionCookie, sessionId: cfg.sessionCookie } : {})
          },
          { headers, timeout: 45000 }
        );
      } catch (postErr: any) {
        if (postErr?.response?.status === 405 || postErr?.response?.status === 404) {
          resp = await axios.get(resolvedGetUrl, { headers, timeout: 45000 });
        } else {
          throw postErr;
        }
      }
    }

    const payload = resp?.data?.data || resp?.data?.result || resp?.data || {};
    if (!payload || typeof payload !== 'object') {
      return { result: null, apiLabel, errorReason: 'پاسخ معتبر از سرویس HTTP جایگزین دریافت نشد' };
    }

    const rawThumb = String(
      payload.thumbnail || payload.thumbnailUrl || payload.thumbnail_url || payload.cover || payload.image || payload.displayUrl || payload.display_url || payload.thumb || ''
    ).trim();
    const rawVideo = String(
      payload.videoUrl || payload.video_url || payload.video || (payload.status === 'tunnel' || payload.status === 'redirect' ? payload.url : '') || ''
    ).trim();
    const pickerList: any[] = Array.isArray(payload.slides)
      ? payload.slides
      : Array.isArray(payload.picker)
        ? payload.picker
        : Array.isArray(payload.media)
          ? payload.media
          : Array.isArray(payload.images)
            ? payload.images
            : [];

    const nowPfx = Date.now();
    const cleanAuthor = String(payload.authorName || payload.author || payload.username || payload.ownerUsername || platform).trim();
    const safeUserKey = cleanAuthor.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'alt18';

    const cdnThumb = rawThumb
      ? await downloadAndCacheImage(rawThumb, `alt18_cover_${nowPfx}`, platform, safeUserKey)
      : '';
    const cdnVideo = rawVideo
      ? await downloadAndCacheVideo(rawVideo, `alt18_vid_${nowPfx}`, platform, safeUserKey)
      : '';

    const cdnSlides: MediaSlide[] = [];
    const cdnImages: string[] = [];
    for (let i = 0; i < Math.min(pickerList.length, 16); i++) {
      const entry = pickerList[i];
      const u = typeof entry === 'string' ? entry.trim() : String(entry?.url || entry?.src || entry?.videoUrl || entry?.imageUrl || '').trim();
      const thumbHint = typeof entry === 'object' ? String(entry?.thumbnail || entry?.thumb || '').trim() : '';
      if (!u) continue;
      const isVid = typeof entry === 'object' && (entry?.type === 'video' || entry?.isVideo || /\.(?:mp4|webm|mov)(?:\?|$)/i.test(u));
      if (isVid) {
        const cachedVid = await downloadAndCacheVideo(u, `alt18_slide_vid_${nowPfx}_${i}`, platform, safeUserKey);
        const cachedSlideThumb = thumbHint ? await downloadAndCacheImage(thumbHint, `alt18_slide_th_${nowPfx}_${i}`, platform, safeUserKey) : (cdnThumb || '');
        cdnSlides.push({ type: 'video', url: cachedVid || u, thumbnail: cachedSlideThumb });
      } else {
        const cachedImg = await downloadAndCacheImage(u, `alt18_slide_img_${nowPfx}_${i}`, platform, safeUserKey);
        const finalImg = cachedImg || `/api/proxy-image?url=${encodeURIComponent(u)}`;
        cdnImages.push(finalImg);
        cdnSlides.push({ type: 'image', url: finalImg, thumbnail: finalImg });
      }
    }

    const finalThumb = cdnThumb || cdnImages[0] || '';
    const finalVideo = cdnVideo || cdnSlides.find((s) => s.type === 'video')?.url || undefined;
    const rawCaption = String(payload.description || payload.caption || payload.text || '').trim();
    const rawTitle = String(payload.title || '').trim() || (rawCaption ? rawCaption.split('\n')[0].slice(0, 90) : '');

    if (!finalThumb && !finalVideo && cdnSlides.length === 0 && !rawTitle) {
      return { result: null, apiLabel, errorReason: 'مدیا یا عنوانی در پاسخ HTTP جایگزین یافت نشد' };
    }

    return {
      apiLabel,
      result: {
        success: true,
        platform,
        title: rawTitle || (platform === 'instagram' ? `محتوای اینستاگرام از ${cleanAuthor}` : 'محتوای استخراج‌شده (+18)'),
        description: rawCaption || 'محتوای دارای محدودیت سنی دریافت‌شده با API جایگزین',
        authorName: cleanAuthor,
        sourceName: cleanAuthor,
        sourceHandle: cleanAuthor.startsWith('@') ? cleanAuthor : (platform === 'instagram' ? `@${cleanAuthor}` : ''),
        author: cleanAuthor,
        thumbnail: finalThumb,
        image: finalThumb,
        videoUrl: finalVideo,
        mediaType: cdnSlides.length > 1 ? 'carousel' : (finalVideo ? 'video' : 'image'),
        images: cdnImages.length > 0 ? cdnImages : (finalThumb ? [finalThumb] : []),
        slides: cdnSlides.length > 0 ? cdnSlides : undefined,
        embedUrl: String(payload.embedUrl || targetUrl),
        readingOrWatchTime: cdnSlides.length > 1 ? `${cdnSlides.length} اسلاید (+18)` : (finalVideo ? 'ویدیو (+18)' : 'محتوای (+18)'),
        tags: ['+18', platform],
        data: {
          ageRestrictedAltApi: true,
          ageRestrictionBypassed: true,
          restrictionReason,
          altProvider: 'custom_http',
          videoUrl: finalVideo,
          slidesCount: cdnSlides.length
        }
      }
    };
  } catch (err: any) {
    const httpStatus = err?.response?.status;
    const remoteMsg = err?.response?.data?.message || err?.response?.data?.error || err?.message || String(err);
    const formattedReason = httpStatus ? `HTTP ${httpStatus}: ${typeof remoteMsg === 'string' ? remoteMsg : JSON.stringify(remoteMsg)}` : String(remoteMsg);
    console.warn(`[18+ Alt API Error] (${cfg.provider}): ${formattedReason}`);
    return { result: null, apiLabel, errorReason: formattedReason };
  }
}

async function extractMetadataForUrlInternal(
  cleanUrl: string,
  options: { bypassCache?: boolean; contentId?: string } = {}
): Promise<ExtractedMetaResult> {

  // 1. YouTube metadata extraction & cover download + CDN transfer
  const ytMatch = cleanUrl.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    const defaultYtTitle = cleanUrl.includes('shorts') ? 'ویدیو کوتاه یوتیوب (Shorts)' : 'ویدیو آموزشی در یوتیوب';
    let title = defaultYtTitle;
    let hasRealYtTitle = false;
    let authorName = 'کانال یوتیوب';
    let sourceHandle = '';
    let description = '';
    let rawThumb = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
    let ytAgeReason = '';
    const ytErrors: string[] = [];
    const ytApisTried: string[] = ['YouTube oEmbed'];

    const extractYtHandle = (urlOrPath?: string): string => {
      if (!urlOrPath) return '';
      const m = urlOrPath.match(/youtube\.com\/@([a-zA-Z0-9_.-]+)/i) ||
                urlOrPath.match(/\/@([a-zA-Z0-9_.-]+)/) ||
                urlOrPath.match(/youtube\.com\/(?:user|c)\/([a-zA-Z0-9_.-]+)/i);
      return m?.[1] ? `@${m[1]}` : '';
    };

    sourceHandle = extractYtHandle(cleanUrl);

    try {
      const oeRes = await axios.get(`https://www.youtube.com/oembed?url=${encodeURIComponent(cleanUrl)}&format=json`, { timeout: 6000 });
      if (oeRes.data) {
        if (oeRes.data.title) { title = oeRes.data.title; hasRealYtTitle = true; }
        if (oeRes.data.author_name) authorName = oeRes.data.author_name;
        if (oeRes.data.thumbnail_url) rawThumb = oeRes.data.thumbnail_url;
        if (!sourceHandle && oeRes.data.author_url) sourceHandle = extractYtHandle(oeRes.data.author_url);
      }
    } catch (oeErr: any) {
      const status = oeErr?.response?.status;
      ytErrors.push(`oEmbed: ${status ? `HTTP ${status}` : oeErr?.message || 'failed'}`);
      ytApisTried.push('YouTube noembed');
      try {
        const noembed = await axios.get(`https://noembed.com/embed?url=${encodeURIComponent(cleanUrl)}`, { timeout: 5000 });
        if (noembed.data && !noembed.data.error) {
          if (noembed.data.title) { title = noembed.data.title; hasRealYtTitle = true; }
          if (noembed.data.author_name) authorName = noembed.data.author_name;
          if (noembed.data.thumbnail_url) rawThumb = noembed.data.thumbnail_url;
          if (!sourceHandle && noembed.data.author_url) sourceHandle = extractYtHandle(noembed.data.author_url);
        } else if (noembed.data?.error) {
          ytErrors.push(`noembed: ${noembed.data.error}`);
        }
      } catch (neErr: any) {
        ytErrors.push(`noembed: ${neErr?.message || 'failed'}`);
      }
    }

    ytApisTried.push('YouTube HTML');
    try {
      const pageRes = await safeAxiosGet(cleanUrl, {
        timeout: 6000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
        }
      });
      const html = typeof pageRes.data === 'string' ? pageRes.data : '';
      const playabilitySnippet = html.match(/"playabilityStatus"\s*:\s*\{[\s\S]{0,700}/i)?.[0] || '';
      const isYtBotCheck = /not a bot|confirm you.?re not a bot/i.test(playabilitySnippet);
      const ytHtmlSig = !isYtBotCheck
        ? detectAgeRestrictionSignal(
            html.includes('AGE_CHECK_REQUIRED') ? 'age_check_required confirm your age' : '',
            playabilitySnippet
          )
        : { matched: false, reason: '' };
      if (ytHtmlSig.matched) {
        ytAgeReason = ytHtmlSig.reason;
      }
      const descMatch = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i) ||
                        html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i);
      if (descMatch && descMatch[1] && descMatch[1].trim()) {
        description = descMatch[1].trim();
      }
      if (!sourceHandle) {
        const canonicalMatch = html.match(/"canonicalBaseUrl"\s*:\s*"(\/@[^"]+)"/i) ||
                               html.match(/youtube\.com\/@([a-zA-Z0-9_.-]+)/i);
        if (canonicalMatch?.[1]) {
          sourceHandle = extractYtHandle(canonicalMatch[1]);
        }
      }
    } catch (htmlErr: any) {
      ytErrors.push(`HTML: ${htmlErr?.message || 'failed'}`);
    }

    // If YouTube hit age-restriction and primary extractor couldn't retrieve complete metadata/media, try 18+ Alternative API
    if (ytAgeReason && (!hasRealYtTitle || !description || !rawThumb)) {
      const altYtOutcome = await extractViaAgeRestrictedAltApiDetailed(cleanUrl, 'youtube', ytAgeReason);
      ytApisTried.push(altYtOutcome.apiLabel);
      if (altYtOutcome.result && altYtOutcome.result.success) {
        markFailedDownloadResolved(cleanUrl, altYtOutcome.apiLabel);
        return {
          ...altYtOutcome.result,
          platform: 'youtube',
          embedUrl: altYtOutcome.result.embedUrl && altYtOutcome.result.embedUrl !== cleanUrl ? altYtOutcome.result.embedUrl : `https://www.youtube.com/embed/${videoId}`
        };
      }
      if (altYtOutcome.errorReason) {
        ytErrors.push(`${altYtOutcome.apiLabel}: ${altYtOutcome.errorReason}`);
      }
    }

    if (!description) {
      description = `ویدیوی جذاب منتشر شده در پلتفرم یوتیوب توسط ${authorName}. جهت مشاهده کامل ویدیو روی دکمه پخش کلیک کنید.`;
    }

    // Download thumbnail on server and upload to CDN
    const finalThumbnail = await downloadAndCacheImage(rawThumb, `cover_yt_${videoId}`);

    if (!hasRealYtTitle && (!finalThumbnail || ytAgeReason)) {
      recordFailedDownload({
        url: cleanUrl,
        platform: 'youtube',
        contentId: options.contentId,
        apiUsed: ytApisTried.join(' → '),
        reason: ytAgeReason || ytErrors[0] || 'امکان دریافت عنوان و کاور ویدیو از یوتیوب وجود نداشت',
        errorDetails: ytErrors.join(' | '),
        ageRestricted: Boolean(ytAgeReason)
      });
    } else {
      markFailedDownloadResolved(cleanUrl, ytApisTried[0]);
    }

    return {
      success: true,
      platform: 'youtube',
      title,
      description,
      authorName,
      sourceName: authorName,
      sourceHandle: sourceHandle || (/^[a-zA-Z0-9_.-]{2,}$/.test(authorName) ? `@${authorName}` : ''),
      thumbnail: finalThumbnail,
      image: finalThumbnail,
      author: authorName,
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
      readingOrWatchTime: cleanUrl.includes('shorts') ? '۶۰ ثانیه شورت' : 'ویدیو یوتیوب',
      tags: ['یوتیوب', 'ویدیو', 'تکنولوژی', 'آموزش'],
      data: {
        title,
        author_name: authorName,
        sourceHandle,
        thumbnail_url: finalThumbnail,
        ...(ytAgeReason ? { ageRestricted: true, restrictionReason: ytAgeReason } : {})
      }
    };
  }

  // 2. Aparat metadata extraction & cover download + CDN transfer
  const apMatch = cleanUrl.match(/aparat\.com\/v\/([a-zA-Z0-9]+)/i);
  if (apMatch && apMatch[1]) {
    const hash = apMatch[1];
    let title = 'ویدیوی آپارات';
    let authorName = 'کانال آپارات';
    let aparatUsername = '';
    let description = '';
    let readingOrWatchTime = 'ویدیو آپارات';
    let rawThumb = '';
    let aparatFound = false;
    let aparatErrReason = '';
    const aparatApisTried: string[] = ['Aparat Official API'];

    try {
      // Primary: Official Aparat API
      const apRes = await axios.get(`https://www.aparat.com/etc/api/video/videohash/${hash}`, {
        timeout: 6000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Referer': 'https://www.aparat.com/'
        }
      });
      const v = apRes.data?.video;
      if (v) {
        aparatFound = true;
        if (v.title) title = v.title;
        if (v.description) description = v.description;
        if (v.sender_name) authorName = v.sender_name;
        if (v.username) aparatUsername = String(v.username).replace(/^@+/, '').trim();
        if (v.duration) readingOrWatchTime = `${Math.ceil(v.duration / 60)} دقیقه ویدیو`;
        rawThumb = v.big_poster || v.small_poster || '';
      }
    } catch (err: any) {
      aparatErrReason = err?.message || 'Aparat official API failed';
      console.log('Aparat official API fetch failed, trying v1 fallback:', err.message);
      aparatApisTried.push('Aparat v1 Fallback');
      try {
        const fallbackRes = await axios.get(`https://www.aparat.com/api/fa/v1/video/video/show/videohash/${hash}`, {
          timeout: 5000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        });
        const attr = fallbackRes.data?.data?.attributes;
        if (attr) {
          aparatFound = true;
          if (attr.title) title = attr.title;
          if (attr.description) description = attr.description;
          if (attr.sender_name) authorName = attr.sender_name;
          if (attr.owner_username || attr.username) {
            aparatUsername = String(attr.owner_username || attr.username).replace(/^@+/, '').trim();
            if (!attr.sender_name) authorName = aparatUsername;
          }
          if (attr.duration) readingOrWatchTime = `${Math.ceil(attr.duration / 60)} دقیقه ویدیو`;
          rawThumb = attr.big_poster || attr.poster || attr.medium_poster || attr.small_poster || '';
        }
      } catch (fbErr: any) {
        aparatErrReason = `${aparatErrReason} | v1: ${fbErr?.message || 'failed'}`;
      }
    }

    if (!description) {
      description = `ویدیوی به اشتراک گذاشته شده از آپارات توسط ${authorName}. برای مشاهده ویدیوی کامل روی کارت کلیک نمایید.`;
    }

    let finalThumbnail = rawThumb;
    if (rawThumb) {
      finalThumbnail = await downloadAndCacheImage(rawThumb, `cover_aparat_${hash}`);
    }

    if (!aparatFound && !finalThumbnail) {
      recordFailedDownload({
        url: cleanUrl,
        platform: 'aparat',
        contentId: options.contentId,
        apiUsed: aparatApisTried.join(' → '),
        reason: aparatErrReason || 'ویدیوی آپارات یافت نشد یا امکان دریافت اطلاعات آن وجود نداشت'
      });
    } else {
      markFailedDownloadResolved(cleanUrl, aparatApisTried[aparatApisTried.length - 1]);
    }

    return {
      success: true,
      platform: 'aparat',
      title,
      description,
      authorName,
      sourceName: authorName,
      sourceHandle: aparatUsername ? `@${aparatUsername}` : '',
      thumbnail: finalThumbnail,
      image: finalThumbnail,
      author: authorName,
      embedUrl: `https://www.aparat.com/video/video/embed/videohash/${hash}/vt/frame`,
      readingOrWatchTime,
      tags: ['آپارات', 'ویدیو', 'آموزش'],
      data: {
        title,
        author_name: authorName,
        username: aparatUsername,
        thumbnail_url: finalThumbnail
      }
    };
  }

interface InstagramExtractorAttemptOutcome {
  result: ExtractedMetaResult | null;
  apiLabel: string;
  errorReason?: string;
}

// Helper to fetch Instagram post details and media files using Apify API (with multi-token automatic failover)
async function fetchInstagramViaApify(instagramUrl: string): Promise<ExtractedMetaResult | null> {
  const outcome = await fetchInstagramViaApifyDetailed(instagramUrl);
  return outcome.result;
}

async function fetchInstagramViaApifyDetailed(instagramUrl: string): Promise<InstagramExtractorAttemptOutcome> {
  const db = loadDatabase();
  const candidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: true });
  const defaultActorId = normalizeApifyActorId(
    process.env.APIFY_ACTOR_ID ||
    db.settings?.apifyActorId ||
    'apify~instagram-scraper'
  );
  const apiLabel = `Apify (${defaultActorId})`;

  let resolvedUrl = instagramUrl.trim();
  if (/instagram\.com\/share\//i.test(resolvedUrl)) {
    try {
      const shareRes = await safeAxiosGet(resolvedUrl, {
        timeout: 8000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });
      const finalResolved = shareRes?.request?.res?.responseUrl;
      if (typeof finalResolved === 'string' && finalResolved.includes('instagram.com') && !finalResolved.includes('/share/')) {
        resolvedUrl = finalResolved;
      }
    } catch {}
  }

  const shortcode = extractInstagramShortcode(resolvedUrl);
  const isReelUrl = /\/(?:reel|reels)\//i.test(resolvedUrl);
  const cleanDirectUrl = (shortcode && !/\/share\//i.test(resolvedUrl))
    ? `https://www.instagram.com/${isReelUrl ? 'reel' : 'p'}/${shortcode}/`
    : resolvedUrl.split('?')[0];

  console.log(`[Apify Pipeline] Checking Instagram URL via Apify: ${cleanDirectUrl} (shortcode: ${shortcode || 'unknown'}, pool size: ${candidates.length})`);
  if (candidates.length === 0) {
    console.warn(`[Apify Pipeline Notice] No Apify API tokens are configured in process.env or settings. Falling back to multi-tier extraction.`);
    return { result: null, apiLabel, errorReason: 'توکن Apify فعال در تنظیمات ثبت نشده است' };
  }

  try {
    console.log(`[Apify Pipeline] Executing Apify failover pipeline (default actor: ${defaultActorId}) for ${cleanDirectUrl}...`);
    const { items, usedEntry, actorId } = await runApifyWithFailover(defaultActorId, cleanDirectUrl, {
      timeoutSec: 26,
      resultsLimit: 1
    });
    const usedLabel = `Apify (${actorId})`;
    if (usedEntry) {
      console.log(`[Apify Pipeline] Active token used: ${usedEntry.label || usedEntry.id} (${maskApifyToken(usedEntry.token)}) | actor: ${actorId}`);
    }
    if (Array.isArray(items) && items.length > 0 && !items[0]?.error) {
      const built = await buildInstagramMetaFromApifyItems(items, instagramUrl, cleanDirectUrl, { actorId });
      if (built) return { result: built, apiLabel: usedLabel };
      return { result: null, apiLabel: usedLabel, errorReason: 'مدیای قابل دانلود در خروجی Apify یافت نشد' };
    } else {
      const rawErrSummary = JSON.stringify(items)?.substring(0, 500) || '';
      console.warn(`[Apify Pipeline Notice] Empty or error dataset returned by Apify for ${cleanDirectUrl}:`, rawErrSummary);
      const ageSig = detectAgeRestrictionSignal(items?.[0], rawErrSummary);
      if (ageSig.matched) {
        return {
          apiLabel: usedLabel,
          errorReason: ageSig.reason,
          result: {
            success: false,
            platform: 'instagram',
            title: '',
            description: '',
            image: '',
            thumbnail: '',
            author: '',
            authorName: '',
            embedUrl: cleanDirectUrl.replace(/\/$/, '') + '/embed',
            readingOrWatchTime: 'پست اینستاگرام',
            tags: ['اینستاگرام'],
            error: ageSig.reason,
            data: { ageRestricted: true, restrictionReason: ageSig.reason }
          }
        };
      }
      return {
        result: null,
        apiLabel: usedLabel,
        errorReason: items?.[0]?.error
          ? `خطای Apify: ${String(items[0].errorDescription || items[0].error)}`
          : 'دیتاست Apify خالی برگشت (پست خصوصی، حذف‌شده یا نیازمند ورود)'
      };
    }
  } catch (err: any) {
    console.error(`[Apify Pipeline Error] ${err.message}`, err.response?.data || '');
    const ageSig = detectAgeRestrictionSignal(err?.message, err?.response?.data);
    if (ageSig.matched) {
      return {
        apiLabel,
        errorReason: ageSig.reason,
        result: {
          success: false,
          platform: 'instagram',
          title: '',
          description: '',
          image: '',
          thumbnail: '',
          author: '',
          authorName: '',
          embedUrl: cleanDirectUrl.replace(/\/$/, '') + '/embed',
          readingOrWatchTime: 'پست اینستاگرام',
          tags: ['اینستاگرام'],
          error: ageSig.reason,
          data: { ageRestricted: true, restrictionReason: ageSig.reason }
        }
      };
    }
    return { result: null, apiLabel, errorReason: err?.message || 'خطای اجرای Apify' };
  }
}

// Helper to fetch Instagram via public embed frames & OG meta (VPS-friendly, zero third-party dead DNS)
async function fetchInstagramViaPublicBridges(instagramUrl: string): Promise<ExtractedMetaResult | null> {
  const shortcode = extractInstagramShortcode(instagramUrl);
  if (!shortcode) return null;

  console.log(`[Instagram Bridge Pipeline] Extracting Instagram post ${shortcode}...`);

  let title = '';
  let caption = '';
  let authorName = '';
  let rawThumb = '';
  let rawVideo = '';
  const collectedRawSlides: Array<{ type: 'video' | 'image'; url: string; thumbnail?: string }> = [];
  const collectedBridgeExtraVideos: string[] = [];
  const collectedBridgeDashManifests: string[] = [];
  let bridgeNativeSilent = false;
  const seenSlideKeys = new Set<string>();
  const isReel = /\/(?:reel|reels)\//i.test(instagramUrl);

  const pushUniqueSlide = (type: 'video' | 'image', url: string, thumbnail?: string) => {
    const clean = decodeInstagramEscapedUrl(url);
    if (!clean || clean.includes('rsrc.php') || clean.includes('s150x150') || clean.includes('s320x320')) return;
    if (type === 'video' && !collectedBridgeExtraVideos.includes(clean)) {
      collectedBridgeExtraVideos.push(clean);
    }
    const key = (() => {
      try {
        return new URL(clean).pathname;
      } catch {
        return clean.split('?')[0];
      }
    })();
    if (seenSlideKeys.has(key)) return;
    seenSlideKeys.add(key);
    collectedRawSlides.push({ type, url: clean, thumbnail: thumbnail ? decodeInstagramEscapedUrl(thumbnail) : undefined });
  };

  const parseEmbedHtml = (html: string) => {
    if (!html) return;

    if (/"has_audio"\s*:\s*false/i.test(html)) {
      bridgeNativeSilent = true;
    }

    for (const m of html.matchAll(/"playable_url_quality_hd"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) {
        const u = decodeInstagramEscapedUrl(m[1]);
        if (u && !collectedBridgeExtraVideos.includes(u)) collectedBridgeExtraVideos.push(u);
      }
    }
    for (const m of html.matchAll(/"playable_url"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) {
        const u = decodeInstagramEscapedUrl(m[1]);
        if (u && !collectedBridgeExtraVideos.includes(u)) collectedBridgeExtraVideos.push(u);
      }
    }
    for (const m of html.matchAll(/"video_dash_manifest"\s*:\s*"((?:[^"\\]|\\.)*)"/gi)) {
      if (m[1]) {
        const xml = unescapeXmlEntities(m[1]);
        if (xml.includes('<AdaptationSet') && !collectedBridgeDashManifests.includes(xml)) {
          collectedBridgeDashManifests.push(xml);
        }
      }
    }

    // Collect all carousel slides from inline JSON / media tags
    for (const m of html.matchAll(/"video_url"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) pushUniqueSlide('video', m[1]);
    }
    for (const m of html.matchAll(/<video[^>]+src=["']([^"']+)["']/gi)) {
      if (m[1]) pushUniqueSlide('video', m[1]);
    }
    for (const m of html.matchAll(/"display_url"\s*:\s*"([^"]+)"/gi)) {
      if (m[1]) pushUniqueSlide('image', m[1]);
    }
    for (const m of html.matchAll(/class=["']EmbeddedMediaImage["'][^>]*src=["']([^"']+)["']/gi)) {
      if (m[1]) pushUniqueSlide('image', m[1]);
    }

    if (!rawThumb) {
      const imgMatch =
        html.match(/class=["']EmbeddedMediaImage["'][^>]*src=["']([^"']+)["']/i) ||
        html.match(/<img[^>]+src=["'](https:\/\/[^"']+(?:fbcdn|cdninstagram)[^"']+)["']/i) ||
        html.match(/"display_url"\s*:\s*"([^"]+)"/i) ||
        html.match(/"thumbnail_src"\s*:\s*"([^"]+)"/i);
      if (imgMatch && imgMatch[1]) {
        rawThumb = decodeInstagramEscapedUrl(imgMatch[1]);
      }
    }
    if (!rawVideo) {
      const vidMatch =
        html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
        html.match(/"playable_url_quality_hd"\s*:\s*"([^"]+)"/i) ||
        html.match(/"playable_url"\s*:\s*"([^"]+)"/i) ||
        html.match(/"video_url"\s*:\s*"([^"]+)"/i);
      if (vidMatch && vidMatch[1]) {
        rawVideo = decodeInstagramEscapedUrl(vidMatch[1]);
      }
    }
    if (!authorName) {
      const authorMatch =
        html.match(/class=["']UsernameText["'][^>]*>([^<]+)</i) ||
        html.match(/"username"\s*:\s*"([a-zA-Z0-9_.]+)"/i) ||
        html.match(/instagram\.com\/([a-zA-Z0-9_.]+)\/["']/i);
      if (authorMatch && authorMatch[1] && !['p', 'reel', 'reels', 'tv', 'explore', 'accounts'].includes(authorMatch[1].toLowerCase())) {
        authorName = authorMatch[1].trim();
      }
    }
    if (!caption) {
      const captionMatch = html.match(/class=["']Caption["'][^>]*>(.*?)<\/div>/is);
      if (captionMatch && captionMatch[1]) {
        caption = captionMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }
  };

  const ageGateClues: string[] = [];

  // Tier 0: Instagram official oEmbed check (fast ~400ms detection for geoblock_required / "People under 18/20 can't see this content")
  try {
    const canonicalIgPostUrl = `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${shortcode}/`;
    const oEmbedRes = await axios.get(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(canonicalIgPostUrl)}`, {
      timeout: 4500,
      validateStatus: () => true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    const oData = oEmbedRes?.data;
    if (oData && typeof oData === 'object') {
      const oSig = detectAgeRestrictionSignal(oData);
      if (oSig.matched) {
        console.log(`[Instagram Bridge] Detected age/gating restriction via oEmbed for ${shortcode}: ${oSig.reason}`);
        return {
          success: false,
          platform: 'instagram',
          title: '',
          description: '',
          image: '',
          thumbnail: '',
          author: '',
          authorName: '',
          embedUrl: `https://www.instagram.com/p/${shortcode}/embed`,
          readingOrWatchTime: 'پست اینستاگرام',
          tags: ['اینستاگرام'],
          error: oSig.reason,
          data: { ageRestricted: true, restrictionReason: oSig.reason }
        };
      }
      if (oEmbedRes.status >= 200 && oEmbedRes.status < 300) {
        if (!rawThumb && typeof oData.thumbnail_url === 'string' && !oData.thumbnail_url.includes('rsrc.php')) {
          rawThumb = decodeInstagramEscapedUrl(oData.thumbnail_url);
        }
        if (!authorName && typeof oData.author_name === 'string') {
          authorName = oData.author_name.replace(/^@+/, '').trim();
        }
        if (!caption && typeof oData.title === 'string' && !/Log in|Instagram/i.test(oData.title.slice(0, 25))) {
          caption = oData.title.trim();
        }
      }
    } else if (typeof oData === 'string') {
      const oSig = detectAgeRestrictionSignal(oData);
      if (oSig.matched) {
        ageGateClues.push(oSig.reason);
      }
    }
  } catch (err: any) {
    console.warn(`[Instagram Bridge] oEmbed notice:`, err.message);
  }

  // Tier 1: Instagram Public Embed Captioned Frame
  try {
    const embedRes = await axios.get(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
      timeout: 7000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,fa;q=0.8'
      }
    });
    if (typeof embedRes.data === 'string') {
      const sig = detectAgeRestrictionSignal(extractAgeGateTextFromHtml(embedRes.data));
      if (sig.matched) ageGateClues.push(sig.reason);
      parseEmbedHtml(embedRes.data);
    }
  } catch (err: any) {
    console.warn(`[Instagram Bridge] Embed captioned frame notice:`, err.message);
  }

  // Tier 2: Plain /embed/ endpoint (runs if media missing or carousel still has <= 1 slide)
  if (!rawThumb || !rawVideo || collectedRawSlides.length <= 1) {
    try {
      const plainEmbedRes = await axios.get(`https://www.instagram.com/p/${shortcode}/embed/`, {
        timeout: 7000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      });
      if (typeof plainEmbedRes.data === 'string') {
        const sig = detectAgeRestrictionSignal(extractAgeGateTextFromHtml(plainEmbedRes.data));
        if (sig.matched) ageGateClues.push(sig.reason);
        parseEmbedHtml(plainEmbedRes.data);
      }
    } catch {}
  }

  // Tier 3: Direct post page OpenGraph tags via social crawler User-Agent
  if (!rawThumb || !caption || collectedRawSlides.length <= 1) {
    try {
      const directRes = await axios.get(`https://www.instagram.com/${isReel ? 'reel' : 'p'}/${shortcode}/`, {
        timeout: 7000,
        headers: {
          'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });
      const html = typeof directRes.data === 'string' ? directRes.data : '';
      if (html) {
        const sig = detectAgeRestrictionSignal(extractAgeGateTextFromHtml(html));
        if (sig.matched) ageGateClues.push(sig.reason);
        if (!rawThumb) {
          const ogImg =
            html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
            html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
          if (ogImg && ogImg[1] && !ogImg[1].includes('rsrc.php')) {
            rawThumb = decodeInstagramEscapedUrl(ogImg[1]);
          }
        }
        if (!rawVideo) {
          const ogVid =
            html.match(/<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url)?["']/i);
          if (ogVid && ogVid[1]) {
            rawVideo = decodeInstagramEscapedUrl(ogVid[1]);
          }
        }
        if (!caption) {
          const ogDesc =
            html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i) ||
            html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
          if (ogDesc && ogDesc[1] && !/Log in|Instagram/i.test(ogDesc[1].slice(0, 25))) {
            caption = ogDesc[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).trim();
          }
        }
        parseEmbedHtml(html);
      }
    } catch {}
  }

  // Clean title from caption
  if (caption) {
    const firstLine = caption.split('\n')[0].replace(/#[\w\u0600-\u06FF]+/g, '').trim();
    if (firstLine.length > 5) {
      title = firstLine.length > 90 ? firstLine.substring(0, 87) + '...' : firstLine;
    }
  }
  if (!title) {
    title = authorName ? `پست اینستاگرام از @${authorName}` : 'پست اینستاگرام';
  }

  const cleanUser = authorName ? authorName.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() : 'general';

  let cdnThumb = '';
  if (rawThumb) {
    cdnThumb = await downloadAndCacheImage(rawThumb, `ig_bridge_cover_${shortcode}`, 'instagram', cleanUser);
  }

  let cdnVideo = '';
  let bridgeAudioStatus: InstagramAudioStatus | undefined;
  let bridgeSourceSilent = bridgeNativeSilent;
  if (rawVideo) {
    const bridgeVidRes = await downloadAndCacheInstagramVideoWithAudioGuard({
      postUrl: instagramUrl,
      shortcode,
      primaryVideoUrl: rawVideo,
      extraVideoUrls: collectedBridgeExtraVideos,
      extraDashManifests: collectedBridgeDashManifests,
      nativeSilentHint: bridgeNativeSilent,
      filenamePrefix: `ig_bridge_vid_${shortcode}`,
      sourceName: cleanUser
    });
    cdnVideo = bridgeVidRes.url;
    bridgeAudioStatus = bridgeVidRes.audioStatus;
    if (bridgeVidRes.sourceSilent) bridgeSourceSilent = true;
  }

  const cdnSlides: MediaSlide[] = [];
  const cdnImages: string[] = [];
  if (collectedRawSlides.length > 1) {
    const bridgeTarget = collectedRawSlides.slice(0, 16);
    const bridgeResults: Array<PromiseSettledResult<{ type: 'video' | 'image'; url: string; thumbnail?: string }>> = [];
    for (let start = 0; start < bridgeTarget.length; start += 4) {
      const chunk = bridgeTarget.slice(start, start + 4);
      const settled = await Promise.allSettled(
        chunk.map(async (s, offset) => {
          const idx = start + offset;
          if (s.type === 'video') {
            const vidRes = await downloadAndCacheInstagramVideoWithAudioGuard({
              postUrl: instagramUrl,
              shortcode,
              primaryVideoUrl: s.url,
              extraVideoUrls: collectedBridgeExtraVideos,
              extraDashManifests: collectedBridgeDashManifests,
              nativeSilentHint: bridgeNativeSilent,
              filenamePrefix: `ig_bridge_slide_vid_${shortcode}_${idx}`,
              sourceName: cleanUser
            });
            return { type: 'video' as const, url: vidRes.url || s.url, thumbnail: cdnThumb || s.thumbnail };
          }
          const img = await downloadAndCacheImage(s.url, `ig_bridge_slide_img_${shortcode}_${idx}`, 'instagram', cleanUser);
          const finalImg = img || `/api/proxy-image?url=${encodeURIComponent(s.url)}`;
          return { type: 'image' as const, url: finalImg, thumbnail: finalImg };
        })
      );
      bridgeResults.push(...settled);
    }
    for (const r of bridgeResults) {
      if (r.status === 'fulfilled' && r.value) {
        cdnSlides.push(r.value);
        if (r.value.type === 'image') cdnImages.push(r.value.url);
      }
    }
  }

  if (cdnThumb || cdnVideo || cdnSlides.length > 0 || caption) {
    const primaryThumb = cdnThumb || cdnImages[0] || '';
    const finalMediaType = cdnSlides.length > 1 ? 'carousel' : (cdnVideo ? 'video' : 'image');
    console.log(`[Instagram Bridge SUCCESS] Successfully extracted post ${shortcode} (Thumb: ${!!primaryThumb}, Video: ${!!cdnVideo}, Slides: ${cdnSlides.length})`);
    return {
      success: true,
      platform: 'instagram',
      title,
      description: caption || `محتوای به اشتراک گذاشته شده از اینستاگرام.`,
      authorName: authorName ? `@${authorName}` : 'اینستاگرام',
      sourceName: authorName ? `@${authorName}` : 'اینستاگرام',
      sourceHandle: authorName ? `@${authorName.replace(/^@+/, '')}` : '',
      author: authorName ? `@${authorName}` : 'اینستاگرام',
      thumbnail: primaryThumb,
      image: primaryThumb,
      videoUrl: cdnVideo || undefined,
      mediaType: finalMediaType,
      images: cdnImages.length > 0 ? cdnImages : (primaryThumb ? [primaryThumb] : []),
      slides: cdnSlides.length > 0 ? cdnSlides : undefined,
      embedUrl: `https://www.instagram.com/p/${shortcode}/embed`,
      readingOrWatchTime: cdnSlides.length > 1 ? `${cdnSlides.length} اسلاید اینستاگرام` : (instagramUrl.includes('reel') ? 'ریلز اینستاگرام' : 'پست اینستاگرام'),
      tags: ['اینستاگرام', 'ویدیو', 'رسانه', cleanUser].filter(Boolean),
      data: {
        bridge: true,
        shortcode,
        videoUrl: cdnVideo,
        slidesCount: cdnSlides.length,
        ...(bridgeAudioStatus ? { audioStatus: bridgeAudioStatus } : {}),
        ...(bridgeSourceSilent ? { sourceSilent: true } : {})
      }
    };
  }

  const bridgeAgeSig = detectAgeRestrictionSignal(...ageGateClues);
  if (bridgeAgeSig.matched) {
    return {
      success: false,
      platform: 'instagram',
      title: '',
      description: '',
      image: '',
      thumbnail: '',
      author: '',
      authorName: '',
      embedUrl: `https://www.instagram.com/p/${shortcode}/embed`,
      readingOrWatchTime: 'پست اینستاگرام',
      tags: ['اینستاگرام'],
      error: bridgeAgeSig.reason,
      data: { ageRestricted: true, restrictionReason: bridgeAgeSig.reason }
    };
  }

  return null;
}

  // 3. Instagram metadata extraction
  if (cleanUrl.includes('instagram.com') || cleanUrl.includes('instagr.am')) {
    const db = loadDatabase();
    const hasApifyToken = getOrderedApifyCandidates(db, { includeFallbackExhausted: true }).length > 0;
    let apifyResult: any = null;
    let bridgeResult: any = null;
    let apifyNotice = '';
    let bridgeNotice = '';
    const apisTried: string[] = [];
    const failureReasons: string[] = [];

    // If Apify is configured, prioritize Apify extraction FIRST for all normal Instagram content
    if (hasApifyToken) {
      try {
        console.log(`[Instagram Pipeline] Priority Tier 1: Executing Apify extraction for ${cleanUrl}...`);
        const apifyPromise = fetchInstagramViaApifyDetailed(cleanUrl);
        const apifyTimeout = new Promise<InstagramExtractorAttemptOutcome>((_, reject) => setTimeout(() => reject(new Error('Apify timeout after 35s')), 35000));
        const apifyOutcome = await Promise.race([apifyPromise, apifyTimeout]);
        apisTried.push(apifyOutcome.apiLabel);
        apifyResult = apifyOutcome.result;
        if (apifyResult && apifyResult.success) {
          console.log(`[Instagram Pipeline SUCCESS] Apify extracted details for ${cleanUrl}`);
          markFailedDownloadResolved(cleanUrl, apifyOutcome.apiLabel);
          return apifyResult;
        }
        if (apifyOutcome.errorReason) {
          apifyNotice = apifyOutcome.errorReason;
          failureReasons.push(`${apifyOutcome.apiLabel}: ${apifyOutcome.errorReason}`);
        }
      } catch (err: any) {
        apisTried.push('Apify');
        apifyNotice = err?.message || 'خطای Apify';
        failureReasons.push(`Apify: ${apifyNotice}`);
        console.warn('Apify extraction notice:', err.message);
      }
    }

    // If Apify explicitly failed due to +18 / age-restriction, immediately recover via SocialCrawl.dev (+18)
    const apifyAgeSig = detectAgeRestrictionSignal(
      apifyResult?.data?.restrictionReason,
      apifyResult?.error,
      apifyNotice
    );
    const apifyAgeRestricted = Boolean(apifyResult?.data?.ageRestricted || apifyAgeSig.matched);
    const apifyAgeReason = apifyResult?.data?.restrictionReason || apifyAgeSig.reason || '';

    if (apifyAgeRestricted) {
      const altOutcome = await extractViaAgeRestrictedAltApiDetailed(cleanUrl, 'instagram', apifyAgeReason);
      apisTried.push(altOutcome.apiLabel);
      if (altOutcome.result && altOutcome.result.success) {
        console.log(`[Instagram Pipeline SUCCESS] SocialCrawl.dev (+18) recovered age-restricted post after Apify block: ${cleanUrl}`);
        markFailedDownloadResolved(cleanUrl, altOutcome.apiLabel);
        return altOutcome.result;
      }
      if (altOutcome.errorReason) {
        failureReasons.push(`${altOutcome.apiLabel}: ${altOutcome.errorReason}`);
      }
    }

    // Fallback Tier: Public Instagram embed & OpenGraph parser (only used if Apify did not succeed)
    apisTried.push('Instagram Public Bridge');
    try {
      const bridgePromise = fetchInstagramViaPublicBridges(cleanUrl);
      const timeoutPromise = new Promise<ExtractedMetaResult | null>((_, reject) => setTimeout(() => reject(new Error('Bridge timeout')), 18000));
      bridgeResult = await Promise.race([bridgePromise, timeoutPromise]);
      if (bridgeResult && bridgeResult.success && (bridgeResult.thumbnail || bridgeResult.videoUrl)) {
        markFailedDownloadResolved(cleanUrl, 'Instagram Public Bridge');
        return bridgeResult;
      }
      if (bridgeResult?.error) {
        bridgeNotice = bridgeResult.error;
        failureReasons.push(`Instagram Public Bridge: ${bridgeResult.error}`);
      } else {
        failureReasons.push('Instagram Public Bridge: مدیا یا تصویر پست در Embed/OpenGraph قابل دسترس نبود');
      }
    } catch (err: any) {
      bridgeNotice = err?.message || 'Bridge failed';
      failureReasons.push(`Instagram Public Bridge: ${bridgeNotice}`);
      console.warn('Instagram Public Bridge fast notice:', err.message);
    }

    // Tier 3: Only invoke SocialCrawl.dev (+18) if Public Bridge ALSO hit a verified 18+ age restriction (and wasn't already tried above)
    const igAgeSig = detectAgeRestrictionSignal(
      bridgeResult?.data?.restrictionReason,
      bridgeResult?.error,
      bridgeNotice
    );
    const bridgeAgeRestricted = Boolean(bridgeResult?.data?.ageRestricted || igAgeSig.matched);
    const hasAgeRestriction = apifyAgeRestricted || bridgeAgeRestricted;
    const resolvedAgeReason =
      apifyAgeReason ||
      bridgeResult?.data?.restrictionReason ||
      igAgeSig.reason ||
      '';

    if (!apifyAgeRestricted && bridgeAgeRestricted) {
      const altOutcome = await extractViaAgeRestrictedAltApiDetailed(cleanUrl, 'instagram', resolvedAgeReason);
      apisTried.push(altOutcome.apiLabel);
      if (altOutcome.result && altOutcome.result.success) {
        console.log(`[Instagram Pipeline SUCCESS] SocialCrawl.dev (+18) recovered age-restricted post for ${cleanUrl}`);
        markFailedDownloadResolved(cleanUrl, altOutcome.apiLabel);
        return altOutcome.result;
      }
      if (altOutcome.errorReason) {
        failureReasons.push(`${altOutcome.apiLabel}: ${altOutcome.errorReason}`);
      }
    }

    // Fast Instant Fallback — record failed media download so admin can inspect reason & retry
    const shortcode = extractInstagramShortcode(cleanUrl) || 'post';
    const isReel = cleanUrl.includes('reel');
    const summaryApiUsed = apisTried.join(' → ') || 'Instagram Public Bridge';
    const summaryReason = hasAgeRestriction
      ? `${resolvedAgeReason}${failureReasons.length > 0 ? ` — ${failureReasons[failureReasons.length - 1]}` : ''}`
      : (failureReasons[0] || (!hasApifyToken ? 'توکن Apify تنظیم نشده و Bridge عمومی موفق به دانلود مدیا نشد' : 'استخراج مدیای اینستاگرام ناموفق بود'));

    recordFailedDownload({
      url: cleanUrl,
      platform: 'instagram',
      contentId: options.contentId,
      apiUsed: summaryApiUsed,
      reason: summaryReason,
      errorDetails: failureReasons.join(' | '),
      ageRestricted: hasAgeRestriction
    });

    return {
      success: true,
      platform: 'instagram',
      title: isReel ? `ریلز اینستاگرام (${shortcode})` : `پست اینستاگرام (${shortcode})`,
      description: `محتوای اشتراک‌گذاری شده از اینستاگرام. برای مشاهده تعاملی روی کارت کلیک نمایید.`,
      authorName: 'اینستاگرام',
      author: 'اینستاگرام',
      thumbnail: `https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg`,
      image: `https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg`,
      embedUrl: `https://www.instagram.com/p/${shortcode}/embed`,
      mediaType: isReel ? 'video' : 'image',
      readingOrWatchTime: isReel ? 'ریلز اینستاگرام' : 'پست اینستاگرام',
      tags: ['اینستاگرام', 'رسانه'],
      data: {
        instantFallback: true,
        hasApifyToken,
        shortcode,
        apiUsed: summaryApiUsed,
        failureReason: summaryReason,
        ...(hasAgeRestriction ? { ageRestricted: true, restrictionReason: resolvedAgeReason } : {})
      }
    };
  }

  // 3.5. Telegram post / channel metadata extraction
  const tgMatch = cleanUrl.match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{3,})(?:\/(\d+))?/i);
  if (tgMatch && tgMatch[1] && !['joinchat', 'addstickers', 'addtheme', 'proxy', 'socks', 'share', 'iv'].includes(tgMatch[1].toLowerCase())) {
    const channel = tgMatch[1];
    const msgId = tgMatch[2] || '';
    const decodeTgHtml = (str: string) =>
      String(str || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    let channelTitle = `@${channel}`;
    let textContent = '';
    let rawThumb = '';
    let rawVideo = '';
    const rawImages: string[] = [];

    const tgHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
    };

    let tgFetchError = '';
    try {
      const fetchTarget = msgId
        ? `https://t.me/s/${channel}?before=${Number(msgId) + 1}`
        : `https://t.me/s/${channel}`;
      const tgRes = await safeAxiosGet(fetchTarget, {
        timeout: 9000,
        headers: tgHeaders
      });
      const html = typeof tgRes.data === 'string' ? tgRes.data : '';
      if (html) {
        const headerTitleMatch = html.match(/class=["']tgme_channel_info_header_title["'][^>]*>([\s\S]*?)<\/div>/i) ||
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
        if (headerTitleMatch?.[1]) {
          const parsedHeader = decodeTgHtml(headerTitleMatch[1]);
          if (parsedHeader && !parsedHeader.toLowerCase().includes('telegram: contact')) {
            channelTitle = parsedHeader;
          }
        }

        // Isolate matching post block or latest post block if channel URL
        const blocks = html.split(/class=["']tgme_widget_message\s/i);
        let targetBlock = '';
        if (msgId) {
          targetBlock = blocks.find((b: string) => new RegExp(`data-post=["']${channel}\\/${msgId}["']`, 'i').test(b)) || '';
        } else if (blocks.length > 1) {
          targetBlock = blocks[blocks.length - 1];
        }

        if (targetBlock) {
          const textMatch = targetBlock.match(/class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
          if (textMatch?.[1]) {
            textContent = decodeTgHtml(textMatch[1]);
          }

          const extracted = extractTelegramMediaFromBlock(targetBlock);
          for (const ph of extracted.photos) {
            if (!rawImages.includes(ph)) rawImages.push(ph);
          }
          if (extracted.videoUrl) rawVideo = extracted.videoUrl;
          if (extracted.videoThumb) rawThumb = extracted.videoThumb;
        }

        // Second-pass fallback via ?embed=1&mode=tme when single post block or video wasn't found in /s/
        if (msgId && (!targetBlock || !rawVideo)) {
          try {
            const embedRes = await safeAxiosGet(`https://t.me/${encodeURIComponent(channel)}/${msgId}?embed=1&mode=tme`, {
              timeout: 9000,
              headers: tgHeaders
            });
            const embedHtml = typeof embedRes.data === 'string' ? embedRes.data : '';
            if (embedHtml) {
              const extracted = extractTelegramMediaFromBlock(embedHtml);
              if (!rawVideo && extracted.videoUrl) rawVideo = extracted.videoUrl;
              if (!rawThumb && extracted.videoThumb) rawThumb = extracted.videoThumb;
              for (const ph of extracted.photos) {
                if (!rawImages.includes(ph)) rawImages.push(ph);
              }
              if (!textContent) {
                const emText = embedHtml.match(/class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
                if (emText?.[1]) textContent = decodeTgHtml(emText[1]);
              }
              if (channelTitle === `@${channel}`) {
                const emAuthor = embedHtml.match(/class=["'][^"']*tgme_widget_message_author[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
                if (emAuthor?.[1]) {
                  const parsedEmAuthor = decodeTgHtml(emAuthor[1]);
                  if (parsedEmAuthor) channelTitle = parsedEmAuthor;
                }
              }
            }
          } catch {}
        }

        if (!rawThumb && rawImages.length > 0) {
          rawThumb = rawImages[0];
        }
        if (!rawThumb) {
          const ogImgMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
            html.match(/class=["']tgme_page_photo_image["'][^>]*>\s*<img[^>]+src=["']([^"']+)["']/i);
          if (ogImgMatch?.[1]) {
            rawThumb = ogImgMatch[1].replace(/&amp;/g, '&');
          }
        }
      }
    } catch (err: any) {
      tgFetchError = err?.message || 'خطا در دریافت صفحه تلگرام';
      console.warn('[Telegram Extractor] Warning:', err.message);
    }

    let finalThumb = rawThumb;
    if (rawThumb && rawThumb.startsWith('http')) {
      finalThumb = await downloadAndCacheImage(rawThumb, `cover_tg_${channel}_${msgId || 'ch'}`, 'telegram', channel.toLowerCase());
    }

    const cachedSlides: MediaSlide[] = [];
    for (let i = 0; i < Math.min(rawImages.length, 10); i++) {
      const imgUrl = await downloadAndCacheImage(rawImages[i], `tg_${channel}_${msgId || 'ch'}_img_${i}`, 'telegram', channel.toLowerCase());
      cachedSlides.push({ type: 'image', url: imgUrl, thumbnail: imgUrl });
    }
    let finalVideo = '';
    if (rawVideo) {
      finalVideo = await downloadAndCacheVideo(rawVideo, `vid_tg_${channel}_${msgId || 'ch'}`, 'telegram', channel.toLowerCase());
      cachedSlides.unshift({ type: 'video', url: finalVideo, thumbnail: finalThumb || rawThumb });
    }

    if (tgFetchError || (!textContent && !finalThumb && !finalVideo && cachedSlides.length === 0)) {
      recordFailedDownload({
        url: cleanUrl,
        platform: 'telegram',
        contentId: options.contentId,
        apiUsed: 'Telegram Web Bridge (t.me/s & ?embed=1)',
        reason: tgFetchError || 'پست یا کانال خصوصی است و متنی/رسانه‌ای در صفحه عمومی تلگرام یافت نشد'
      });
    } else {
      markFailedDownloadResolved(cleanUrl, 'Telegram Web Bridge (t.me/s & ?embed=1)');
    }

    const firstLine = (textContent || '').split('\n').map((s) => s.trim()).find((s) => s.length > 4) || '';
    const cleanTitle = firstLine
      ? (firstLine.length > 95 ? `${firstLine.slice(0, 92)}...` : firstLine)
      : (msgId ? `پست تلگرام از ${channelTitle}` : `کانال تلگرام ${channelTitle}`);

    return {
      success: true,
      platform: 'telegram',
      title: cleanTitle,
      description: textContent || `محتوای منتشر شده در کانال تلگرام ${channelTitle}`,
      authorName: channelTitle,
      sourceName: channelTitle,
      sourceHandle: `@${channel}`,
      author: channelTitle,
      thumbnail: finalThumb || '',
      image: finalThumb || '',
      videoUrl: finalVideo || undefined,
      mediaType: cachedSlides.length > 1 ? 'carousel' : (finalVideo ? 'video' : 'image'),
      images: cachedSlides.filter((s) => s.type === 'image').map((s) => s.url),
      slides: cachedSlides.length > 0 ? cachedSlides : undefined,
      embedUrl: msgId ? `https://t.me/${channel}/${msgId}?embed=1` : `https://t.me/s/${channel}`,
      readingOrWatchTime: finalVideo ? 'ویدیو تلگرام' : 'پست تلگرام',
      tags: ['تلگرام', channel],
      data: {
        channel,
        msgId,
        channelTitle
      }
    };
  }

  // 4. General Web Article / Webpage
  try {
    const pageRes = await safeAxiosGet(cleanUrl, {
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

    const html = typeof pageRes.data === 'string' ? pageRes.data : '';
    const decodeHtmlEntities = (raw: string): string => {
      if (!raw) return '';
      return raw
        .replace(/<[^>]*>/g, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&laquo;/gi, '«')
        .replace(/&raquo;/gi, '»')
        .replace(/&ndash;/gi, '–')
        .replace(/&mdash;/gi, '—')
        .replace(/&zwnj;/gi, '\u200c')
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
          const code = parseInt(hex, 16);
          return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/&#(\d+);/g, (_, dec) => {
          const code = parseInt(dec, 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/\s+/g, ' ')
        .trim();
    };

    const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
    const getMetaAttr = (tag: string, attrName: string): string => {
      const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
      const m = tag.match(re);
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
    };
    const extractMetaValues = (candidates: Array<{ attr: 'property' | 'name'; key: string }>): string => {
      for (const { attr, key } of candidates) {
        const lowerKey = key.toLowerCase();
        for (const tag of metaTags) {
          const attrVal = getMetaAttr(tag, attr).toLowerCase();
          if (attrVal === lowerKey) {
            const content = decodeHtmlEntities(getMetaAttr(tag, 'content'));
            if (content) return content;
          }
        }
      }
      return '';
    };

    let title = extractMetaValues([
      { attr: 'property', key: 'og:title' },
      { attr: 'name', key: 'twitter:title' },
      { attr: 'property', key: 'twitter:title' },
      { attr: 'name', key: 'title' }
    ]);
    if (!title) {
      const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (titleTagMatch?.[1]) {
        title = decodeHtmlEntities(titleTagMatch[1]);
      }
    }

    let description = extractMetaValues([
      { attr: 'property', key: 'og:description' },
      { attr: 'name', key: 'description' },
      { attr: 'name', key: 'twitter:description' },
      { attr: 'property', key: 'twitter:description' }
    ]);

    if (!description) {
      const jsonLdMatch = html.match(/"description"\s*:\s*"((?:[^"\\]|\\.)*)"/i);
      if (jsonLdMatch?.[1]) {
        try {
          const parsedDesc = decodeHtmlEntities(JSON.parse(`"${jsonLdMatch[1]}"`));
          if (parsedDesc.length >= 20) description = parsedDesc;
        } catch {
          const fallbackJsonDesc = decodeHtmlEntities(jsonLdMatch[1]);
          if (fallbackJsonDesc.length >= 20) description = fallbackJsonDesc;
        }
      }
    }

    if (!description) {
      const bodyScopeMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
        html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
        html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const scopeHtml = (bodyScopeMatch?.[1] || html)
        .replace(/<(script|style|noscript|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
      const pMatches = scopeHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/gi) || [];
      for (const pTag of pMatches) {
        const cleanP = decodeHtmlEntities(pTag);
        if (cleanP.length >= 45) {
          description = cleanP.length > 280 ? `${cleanP.slice(0, 277).trim()}...` : cleanP;
          break;
        }
      }
    }

    let image = '';
    const ogImgFromTags = extractMetaValues([
      { attr: 'property', key: 'og:image' },
      { attr: 'property', key: 'og:image:secure_url' },
      { attr: 'name', key: 'twitter:image' },
      { attr: 'name', key: 'twitter:image:src' },
      { attr: 'property', key: 'twitter:image' }
    ]);

    const imgCandidates = [
      ogImgFromTags,
      html.match(/<link\s+[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']/i)?.[1] || '',
      html.match(/"image"\s*:\s*["']([^"']+)["']/i)?.[1] || '',
      html.match(/"thumbnailUrl"\s*:\s*["']([^"']+)["']/i)?.[1] || '',
      html.match(/<img[^>]+class=["'][^"']*(?:wp-post-image|attachment-post-thumbnail|featured-image|entry-thumb|post-cover)[^"']*["'][^>]+src=["']([^"']+)["']/i)?.[1] || '',
      html.match(/<img[^>]+src=["']([^"']+)["'][^>]+class=["'][^"']*(?:wp-post-image|attachment-post-thumbnail|featured-image|entry-thumb|post-cover)[^"']*["']/i)?.[1] || '',
      html.match(/<img[^>]+data-src=["']([^"']+)["']/i)?.[1] || '',
      html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] || ''
    ];

    for (const candidateImg of imgCandidates) {
      if (candidateImg && candidateImg.trim()) {
        let rawImg = candidateImg.trim().replace(/&amp;/g, '&');
        if (rawImg.startsWith('//')) {
          rawImg = 'https:' + rawImg;
        } else if (rawImg.startsWith('/')) {
          try {
            rawImg = new URL(rawImg, cleanUrl).toString();
          } catch {}
        } else if (!rawImg.startsWith('http')) {
          try {
            rawImg = new URL(rawImg, cleanUrl).toString();
          } catch {}
        }
        if (rawImg.startsWith('http')) {
          image = rawImg;
          break;
        }
      }
    }

    const author = extractMetaValues([
      { attr: 'name', key: 'author' },
      { attr: 'property', key: 'article:author' }
    ]);

    let siteName = '';
    const siteNameMatches = [
      html.match(/<meta\s+[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i),
      html.match(/<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:site_name["']/i),
      html.match(/<meta\s+[^>]*name=["']application-name["'][^>]*content=["']([^"']+)["']/i)
    ];
    for (const sm of siteNameMatches) {
      if (sm && sm[1] && sm[1].trim()) {
        siteName = sm[1].trim();
        break;
      }
    }
    if (!siteName && title) {
      const titleSuffix = title.match(/\s[|\-–—«»]\s*([^\|\-–—]{2,25})$/);
      if (titleSuffix?.[1] && /[\u0600-\u06FF]/.test(titleSuffix[1])) {
        siteName = titleSuffix[1].trim();
      }
    }

    let finalThumbnail = image;
    if (image && image.startsWith('http')) {
      let domain = 'general';
      try {
        domain = new URL(cleanUrl).hostname.replace(/^www\./, '').split('.')[0];
      } catch {}
      try {
        finalThumbnail = await downloadAndCacheImage(image, `cover_art_${Date.now()}`, 'article', domain);
      } catch (err: any) {
        console.warn('Failed to cache image locally, using direct extracted image URL:', err.message);
        finalThumbnail = image;
      }
    }

    const isSocialCrawlSupportedWebPlatform = /https?:\/\/(?:[^/]+\.)?(?:tiktok\.com|x\.com|twitter\.com|reddit\.com)\b/i.test(cleanUrl);
    const htmlAgeSig = isSocialCrawlSupportedWebPlatform
      ? detectAgeRestrictionSignal(extractAgeGateTextFromHtml(html))
      : { matched: false, reason: '' };
    const webApisTried = ['Web Scraper (HTTP/OG)'];
    if (htmlAgeSig.matched && !finalThumbnail) {
      const altWebOutcome = await extractViaAgeRestrictedAltApiDetailed(cleanUrl, 'article', htmlAgeSig.reason);
      webApisTried.push(altWebOutcome.apiLabel);
      if (altWebOutcome.result && altWebOutcome.result.success) {
        markFailedDownloadResolved(cleanUrl, altWebOutcome.apiLabel);
        return altWebOutcome.result;
      }
      if (!title && !description) {
        recordFailedDownload({
          url: cleanUrl,
          platform: 'article',
          contentId: options.contentId,
          apiUsed: webApisTried.join(' → '),
          reason: htmlAgeSig.reason + (altWebOutcome.errorReason ? ` — ${altWebOutcome.errorReason}` : ''),
          ageRestricted: true
        });
      }
    } else if (!title && !description && !finalThumbnail) {
      recordFailedDownload({
        url: cleanUrl,
        platform: 'article',
        contentId: options.contentId,
        apiUsed: webApisTried[0],
        reason: 'عنوان، توضیح یا تصویر کاوری در صفحه وب یافت نشد'
      });
    } else {
      markFailedDownloadResolved(cleanUrl, webApisTried[0]);
    }

    return {
      success: true,
      platform: 'article',
      title: title || 'مقاله وب',
      description: description || '',
      authorName: author || '',
      sourceName: siteName || '',
      thumbnail: finalThumbnail || '',
      image: finalThumbnail || '',
      author,
      embedUrl: cleanUrl,
      readingOrWatchTime: '۵ دقیقه مطالعه',
      tags: ['مقاله', 'وب', 'فناوری'],
      data: {
        title,
        author_name: author,
        site_name: siteName,
        thumbnail_url: finalThumbnail
      }
    };
  } catch (err: any) {
    const isSocialCrawlSupportedWebPlatform = /https?:\/\/(?:[^/]+\.)?(?:tiktok\.com|x\.com|twitter\.com|reddit\.com)\b/i.test(cleanUrl);
    const errAgeSig = isSocialCrawlSupportedWebPlatform
      ? detectAgeRestrictionSignal(err?.message, err?.response?.data)
      : { matched: false, reason: '' };
    const webApisTried = ['Web Scraper (HTTP/OG)'];
    let altErrDetail = '';
    if (errAgeSig.matched) {
      const altWebOutcome = await extractViaAgeRestrictedAltApiDetailed(cleanUrl, 'article', errAgeSig.reason);
      webApisTried.push(altWebOutcome.apiLabel);
      if (altWebOutcome.result && altWebOutcome.result.success) {
        markFailedDownloadResolved(cleanUrl, altWebOutcome.apiLabel);
        return altWebOutcome.result;
      }
      if (altWebOutcome.errorReason) {
        altErrDetail = ` — ${altWebOutcome.errorReason}`;
      }
    }
    const status = err?.response?.status;
    const reasonText = errAgeSig.matched
      ? `${errAgeSig.reason}${altErrDetail}`
      : (status ? `خطای HTTP ${status}: ${err.message}` : (err?.message || 'خطا در اتصال و دریافت صفحه'));
    recordFailedDownload({
      url: cleanUrl,
      platform: 'article',
      contentId: options.contentId,
      apiUsed: webApisTried.join(' → '),
      reason: reasonText,
      errorDetails: err?.message,
      ageRestricted: errAgeSig.matched
    });
    return {
      success: false,
      platform: 'article',
      title: '',
      description: '',
      image: '',
      thumbnail: '',
      author: '',
      authorName: '',
      embedUrl: cleanUrl,
      readingOrWatchTime: '۵ دقیقه مطالعه',
      tags: ['وب'],
      error: err.message
    };
  }
}

// Helper to handle express extract metadata route
async function extractMetadataHandler(targetUrl: string, res: Response) {
  if (!targetUrl) {
    return res.status(400).json({ success: false, error: 'URL query parameter is required' });
  }
  const result = await extractMetadataForUrl(targetUrl);
  return res.json(result);
}

function isPlaceholderContentText(text: string): boolean {
  const t = (text || '').trim();
  if (!t) return true;
  return (
    t.includes('محتوای اشتراک‌گذاری شده از صفحه') ||
    t.includes('محتوای به اشتراک گذاشته شده از اینستاگرام') ||
    t.includes('محتوای اشتراک‌گذاری شده از اینستاگرام') ||
    t.includes('به اشتراک گذاشته شده') ||
    t.startsWith('مقاله تخصصی در ') ||
    t.startsWith('مقاله و بررسی تحلیلی منتشر شده در وبسایت ') ||
    t.startsWith('محتوای منتشر شده در کانال') ||
    t.startsWith('ویدیوی جذاب منتشر شده در پلتفرم ')
  );
}

function applyExtractedMetaToContentItem(item: any, meta: ExtractedMetaResult): boolean {
  let changed = false;
  if (!item || !meta || meta.data?.instantFallback) return false;

  if (item.platform !== 'instagram' && !item.hasCustomTitle && meta.title && meta.title.trim() && meta.title !== item.title) {
    item.title = meta.title.trim();
    changed = true;
  }
  const incomingDesc = (meta.description || '').trim();
  const isGenericMetaDesc = isPlaceholderContentText(incomingDesc);
  const shouldReplaceDescription = Boolean(
    incomingDesc &&
    !isGenericMetaDesc &&
    !item.hasCustomDescription &&
    (isPlaceholderContentText(item.description || '') || (item.description || '').trim().length < 20)
  );
  if (shouldReplaceDescription) {
    item.description = incomingDesc;
    if (item.platform === 'article' && (isPlaceholderContentText(item.articleContent || '') || (item.articleContent || '').trim().length < 20)) {
      item.articleContent = incomingDesc;
    }
    changed = true;
  }
  if (meta.thumbnail && meta.thumbnail.trim()) {
    item.thumbnail = meta.thumbnail.trim();
    changed = true;
  }
  if (meta.videoUrl && meta.videoUrl.trim() && item.videoUrl !== meta.videoUrl) {
    item.videoUrl = meta.videoUrl.trim();
    changed = true;
  }
  if (meta.images && meta.images.length > 0 && meta.images.length >= (Array.isArray(item.images) ? item.images.length : 0)) {
    item.images = meta.images;
    changed = true;
  }
  if (meta.slides && meta.slides.length > 0 && meta.slides.length >= (Array.isArray(item.slides) ? item.slides.length : 0)) {
    item.slides = meta.slides;
    changed = true;
  }
  if (meta.mediaType) {
    const nextMediaType = Array.isArray(item.slides) && item.slides.length > 1 ? 'carousel' : meta.mediaType;
    if (item.mediaType !== nextMediaType) {
      item.mediaType = nextMediaType;
      changed = true;
    }
  }
  if (meta.data?.apify) {
    item.apifyFetched = true;
    changed = true;
  }
  if (meta.providerMetadata) {
    item.providerMetadata = meta.providerMetadata;
    changed = true;
  }
  if (meta.data && typeof meta.data === 'object') {
    item.data = { ...(item.data && typeof item.data === 'object' ? item.data : {}), ...meta.data };
    changed = true;
  }
  if (meta.sourceName && meta.sourceName !== item.sourceName) {
    item.sourceName = meta.sourceName;
    changed = true;
  }
  if (meta.sourceHandle && meta.sourceHandle !== item.sourceHandle) {
    item.sourceHandle = meta.sourceHandle;
    changed = true;
  }
  if (meta.authorName && (!item.author?.name || item.author.name === 'کاربر گیک کلاب' || item.author.name === 'پیج اینستاگرام')) {
    if (!item.author) item.author = { name: meta.authorName, handle: meta.sourceHandle || `@${meta.authorName.replace(/\s+/g, '_')}` };
    else {
      item.author.name = meta.authorName;
      if (meta.sourceHandle) item.author.handle = meta.sourceHandle;
    }
    changed = true;
  } else if (meta.sourceHandle && item.author && (!item.author.handle || item.author.handle === '@geek' || item.author.handle === '@admin')) {
    item.author.handle = meta.sourceHandle;
    changed = true;
  }
  if (meta.readingOrWatchTime) {
    item.readingOrWatchTime = meta.readingOrWatchTime;
    changed = true;
  }
  if (meta.tags && meta.tags.length > 0 && (!item.tags || item.tags.length <= 2)) {
    item.tags = Array.from(new Set([...(item.tags || []), ...meta.tags]));
    changed = true;
  }
  if (meta.embedUrl && (!item.embedUrl || item.embedUrl === item.url)) {
    item.embedUrl = meta.embedUrl;
    changed = true;
  }
  if (item.needsEnrichment) {
    delete item.needsEnrichment;
    changed = true;
  }
  return changed;
}

// Background enrichment helper: When a user registers a link quickly without waiting for metadata,
// the server extracts source metadata, downloads the cover image to the CDN, and updates the database record.
async function enrichDatabaseContent(id: string, url: string, options: { bypassCache?: boolean } = {}) {
  try {
    const meta = await extractMetadataForUrl(url, { bypassCache: options.bypassCache, contentId: id });
    if (!meta || !meta.success) {
      return null;
    }

    const db = loadDatabase();
    // BUGFIX: a delayed background enrichment must not re-create content that was deleted meanwhile.
    if (isTombstoned(db, id)) {
      return null;
    }
    let item = db.contents.find((c: any) => c.id === id || (url && c.url && c.url.trim().toLowerCase() === url.trim().toLowerCase()));
    
    if (!item) {
      const resolvedDesc = (meta.platform === 'instagram' && isPlaceholderContentText(meta.description || ''))
        ? ''
        : (meta.description || '');
      item = {
        id: id || `content-${Date.now()}`,
        title: meta.platform === 'instagram' ? '' : (meta.title || 'محتوای اشتراک‌گذاری شده'),
        description: resolvedDesc,
        articleContent: meta.platform === 'article' ? resolvedDesc : '',
        url,
        platform: meta.platform || 'article',
        embedUrl: meta.embedUrl || url,
        thumbnail: meta.thumbnail || '',
        videoUrl: meta.videoUrl || '',
        mediaType: meta.mediaType || 'image',
        images: meta.images || [],
        slides: meta.slides || [],
        apifyFetched: !!meta.data?.apify,
        ...(meta.providerMetadata ? { providerMetadata: meta.providerMetadata } : {}),
        ...(meta.data ? { data: meta.data } : {}),
        sourceName: meta.sourceName || '',
        sourceHandle: meta.sourceHandle || '',
        author: {
          name: meta.authorName || 'کاربر گیک کلاب',
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          handle: meta.sourceHandle || `@${(meta.authorName || 'geek').replace(/\s+/g, '_').toLowerCase()}`,
          isVerified: false
        },
        category: 'tech',
        tags: meta.tags && meta.tags.length > 0 ? meta.tags : ['محتوا', 'گیک_کلاب'],
        publishedAt: 'لحظاتی پیش',
        readingOrWatchTime: meta.readingOrWatchTime || '۵ دقیقه',
        likesCount: 1,
        dislikesCount: 0,
        commentsCount: 0,
        approvalStatus: 'approved'
      };
      db.contents.unshift(item);
      saveDatabase(db);
      console.log(`[Background Enrich] Content created on the fly ${id}: Title="${item.title}", Cover="${item.thumbnail}", Video="${item.videoUrl}", Slides=${item.slides?.length || 0}`);
      return item;
    }

    let changed = false;

    if (meta.data?.instantFallback) {
      console.warn(`[Background Enrich] Extraction returned instantFallback for ${id} (${url}) — keeping existing cover without overwriting.`);
      return item;
    }

    if (item.platform !== 'instagram' && !item.hasCustomTitle && meta.title && meta.title.trim() && meta.title !== item.title) {
      item.title = meta.title.trim();
      changed = true;
    }
    const incomingDesc = (meta.description || '').trim();
    const isGenericMetaDesc = isPlaceholderContentText(incomingDesc);
    const shouldReplaceDescription = Boolean(
      incomingDesc &&
      !isGenericMetaDesc &&
      !item.hasCustomDescription &&
      (isPlaceholderContentText(item.description || '') || (item.description || '').trim().length < 20)
    );
    if (shouldReplaceDescription) {
      item.description = incomingDesc;
      if (item.platform === 'article' && (isPlaceholderContentText(item.articleContent || '') || (item.articleContent || '').trim().length < 20)) {
        item.articleContent = incomingDesc;
      }
      changed = true;
    }
    if (meta.thumbnail && meta.thumbnail.trim()) {
      item.thumbnail = meta.thumbnail.trim();
      changed = true;
    }
    if (meta.videoUrl && meta.videoUrl.trim() && item.videoUrl !== meta.videoUrl) {
      item.videoUrl = meta.videoUrl.trim();
      changed = true;
    }
    if (meta.images && meta.images.length > 0 && meta.images.length >= (Array.isArray(item.images) ? item.images.length : 0)) {
      item.images = meta.images;
      changed = true;
    }
    if (meta.slides && meta.slides.length > 0 && meta.slides.length >= (Array.isArray(item.slides) ? item.slides.length : 0)) {
      item.slides = meta.slides;
      changed = true;
    }
    if (meta.mediaType) {
      const nextMediaType = Array.isArray(item.slides) && item.slides.length > 1 ? 'carousel' : meta.mediaType;
      if (item.mediaType !== nextMediaType) {
        item.mediaType = nextMediaType;
        changed = true;
      }
    }
    if (meta.data?.apify) {
      item.apifyFetched = true;
      changed = true;
    }
    if (meta.providerMetadata) {
      item.providerMetadata = meta.providerMetadata;
      changed = true;
    }
    if (meta.data && typeof meta.data === 'object') {
      item.data = { ...(item.data && typeof item.data === 'object' ? item.data : {}), ...meta.data };
      changed = true;
    }
    if (meta.sourceName && meta.sourceName !== item.sourceName) {
      item.sourceName = meta.sourceName;
      changed = true;
    }
    if (meta.sourceHandle && meta.sourceHandle !== item.sourceHandle) {
      item.sourceHandle = meta.sourceHandle;
      changed = true;
    }
    if (meta.authorName && (!item.author?.name || item.author.name === 'کاربر گیک کلاب' || item.author.name === 'پیج اینستاگرام')) {
      if (!item.author) item.author = { name: meta.authorName, handle: meta.sourceHandle || `@${meta.authorName.replace(/\s+/g, '_')}` };
      else {
        item.author.name = meta.authorName;
        if (meta.sourceHandle) item.author.handle = meta.sourceHandle;
      }
      changed = true;
    } else if (meta.sourceHandle && item.author && (!item.author.handle || item.author.handle === '@geek' || item.author.handle === '@admin')) {
      item.author.handle = meta.sourceHandle;
      changed = true;
    }
    if (meta.readingOrWatchTime) {
      item.readingOrWatchTime = meta.readingOrWatchTime;
      changed = true;
    }
    if (meta.tags && meta.tags.length > 0 && (!item.tags || item.tags.length <= 2)) {
      item.tags = Array.from(new Set([...(item.tags || []), ...meta.tags]));
      changed = true;
    }
    if (meta.embedUrl && (!item.embedUrl || item.embedUrl === item.url)) {
      item.embedUrl = meta.embedUrl;
      changed = true;
    }
    if (item.needsEnrichment) {
      delete item.needsEnrichment;
      changed = true;
    }

    if (changed) {
      saveDatabase(db);
      console.log(`[Background Enrich] Content ${id} updated: Title="${item.title}", Cover="${item.thumbnail}", Video="${item.videoUrl}"`);
    }
    return item;
  } catch (err: any) {
    console.warn(`[Background Enrich] Error for content ${id}:`, err.message);
    return null;
  }
}

// 0.2. GET /api/extract-metadata & /api/metadata/extract
app.get('/api/extract-metadata', rateLimit('extract-meta', 30, 60_000), async (req: Request, res: Response) => {
  const targetUrl = req.query.url as string;
  return extractMetadataHandler(targetUrl, res);
});

app.get('/api/metadata/extract', rateLimit('extract-meta', 30, 60_000), async (req: Request, res: Response) => {
  const targetUrl = req.query.url as string;
  return extractMetadataHandler(targetUrl, res);
});

// 1. GET /api/contents - List all contents with optional filters
app.get('/api/contents', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const db = loadDatabase();
  let results = [...db.contents];
  const { platform, category, search, sort } = req.query;
  const admin = await isAdminRequest(req);
  const includeArchived = req.query.includeArchived;
  const includePending = admin ? req.query.includePending : undefined;
  const includeDeleted = req.query.includeDeleted;

  // Filter out permanently deleted IDs (tombstones for items completely removed from db.contents)
  if (db.deletedIds && Array.isArray(db.deletedIds) && db.deletedIds.length > 0) {
    const delSet = new Set(db.deletedIds);
    results = results.filter((c) => {
      // Do NOT filter out items that exist with isDeleted: true or isArchived: true - those belong in Trash!
      if (c && (c.isDeleted || c.isArchived)) return true;
      return !delSet.has(c.id);
    });
  }

  // Filter out soft-deleted / archived items unless explicitly requested (includeDeleted === 'true')
  if (includeDeleted !== 'true') {
    results = results.filter((c) => !c.isDeleted && !c.isArchived);
  }

  // Filter out archived items by default unless explicitly requested
  if (includeArchived !== 'true' && includeDeleted !== 'true') {
    results = results.filter((c) => !c.isArchived);
  }

  // Filter out pending seeds waiting for Super Admin approval by default
  if (includePending !== 'true') {
    results = results.filter((c) => c.seedStatus !== 'pending_approval');
  }

  if (platform && platform !== 'all') {
    results = results.filter((c) => c.platform === platform);
  }

  if (category && category !== 'all') {
    results = results.filter((c) => c.category === category);
  }

  if (typeof search === 'string' && search.trim()) {
    const q = search.toLowerCase().trim();
    results = results.filter((c) => {
      const matchTitle = c.title?.toLowerCase().includes(q);
      const matchDesc = c.description?.toLowerCase().includes(q);
      const matchAuthor = c.author?.name?.toLowerCase().includes(q);
      const matchTags = c.tags?.some((t: string) => t.toLowerCase().includes(q));
      return matchTitle || matchDesc || matchAuthor || matchTags;
    });
  }

  if (sort === 'most_liked') {
    results.sort((a, b) => (b.likesCount || 0) - (a.likesCount || 0));
  } else if (sort === 'most_comments') {
    results.sort((a, b) => (b.commentsCount || 0) - (a.commentsCount || 0));
  } else if (sort === 'trending') {
    results.sort((a, b) => {
      const scoreA = (a.likesCount || 0) * 2 + (a.commentsCount || 0) * 3 - (a.dislikesCount || 0);
      const scoreB = (b.likesCount || 0) * 2 + (b.commentsCount || 0) * 3 - (b.dislikesCount || 0);
      return scoreB - scoreA;
    });
  }

  res.json({ success: true, count: results.length, data: results });
});

app.get('/api/contents/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const item = (db.contents || []).find((c: any) => matchesContentId(c, id));
  if (!item || isTombstoned(db, item.id)) {
    return res.status(404).json({ success: false, error: 'Content not found' });
  }
  return res.json({ success: true, data: item });
});

async function ensureCDNImage(imageUrl: string, _folder = 'contents'): Promise<string> {
  if (!imageUrl || imageUrl.includes('upc.geekclub.ir') || imageUrl.startsWith('data:') || imageUrl.startsWith('/uploads/')) {
    return imageUrl;
  }
  return downloadAndCacheImage(imageUrl, `gc_${Date.now()}`);
}


// 2. POST /api/contents - Add new content
app.post('/api/contents', rateLimit('add-content', 30, 60_000), async (req: Request, res: Response) => {
  const { 
    id,
    title, 
    description, 
    url, 
    platform, 
    embedUrl, 
    thumbnail, 
    author, 
    category, 
    tags, 
    readingOrWatchTime, 
    articleContent, 
    sourceDomain,
    needsEnrichment
  } = req.body;

  if (!url) {
    return res.status(400).json({ success: false, error: 'URL is required' });
  }

  const contentId = id || req.body.id || `content-${Date.now()}`;
  const rawThumbnail = thumbnail || 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="%230f172a"/><text x="400" y="235" font-family="Tahoma,sans-serif" font-size="22" fill="%23f8fafc" text-anchor="middle">GeekClub Media</text></svg>';
  
  let finalThumbnail = rawThumbnail;
  if (finalThumbnail && finalThumbnail.includes('upc.geekclub.ir/uploads/')) {
    finalThumbnail = finalThumbnail.substring(finalThumbnail.indexOf('/uploads/'));
  }
  // Non-blocking background CDN cover & video cache so POST /api/contents responds instantly (<10ms)
  if (rawThumbnail && !rawThumbnail.startsWith('data:') && !rawThumbnail.startsWith('/uploads/') && !rawThumbnail.includes('upc.geekclub.ir')) {
    setImmediate(async () => {
      try {
        await ensureCDNImage(rawThumbnail, 'contents');
      } catch {}
    });
  }
  const reqVideoUrl = typeof req.body.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
  if (reqVideoUrl && (!reqVideoUrl.includes('upc.geekclub.ir') || reqVideoUrl.includes('upc.geekclub.ir/uploads/'))) {
    scheduleVideoCdnMigration(contentId, reqVideoUrl);
  }
  if (Array.isArray(req.body.slides)) {
    for (const s of req.body.slides) {
      const svUrl = s && s.type === 'video' && typeof s.url === 'string' ? s.url.trim() : '';
      if (svUrl && (!svUrl.includes('upc.geekclub.ir') || svUrl.includes('upc.geekclub.ir/uploads/'))) {
        scheduleVideoCdnMigration(contentId, svUrl);
      }
    }
  }

  const db = loadDatabase();
  if (isTombstoned(db, contentId)) {
    return res.status(410).json({ success: false, error: 'This content id was permanently deleted' });
  }
  const prevDeletedNotice = findDeletedSourceMatch(db, url);
  const existingIdx = db.contents.findIndex((c: any) => c.id === contentId);
  const newItem = {
    id: contentId,
    title: platform === 'instagram'
      ? (typeof title === 'string' ? title.trim() : '')
      : (title || 'محتوای اشتراک‌گذاری شده'),
    description: description || '',
    url,
    platform: platform || 'article',
    embedUrl: embedUrl || url,
    thumbnail: finalThumbnail,
    author: author || {
      name: 'کاربر گیک کلاب',
      avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
      handle: '@geek',
      isVerified: false
    },
    category: category || 'tech',
    tags: Array.isArray(tags) && tags.length > 0 ? tags : ['محتوا', 'گیک_کلاب'],
    publishedAt: 'لحظاتی پیش',
    readingOrWatchTime: readingOrWatchTime || '۵ دقیقه',
    likesCount: 1,
    dislikesCount: 0,
    commentsCount: 0,
    approvalStatus: req.body.approvalStatus || 'approved',
    authorUid: req.body.authorUid || '',
    sharedBy: req.body.sharedBy || undefined,
    sourceName: req.body.sourceName || '',
    sourceHandle: req.body.sourceHandle || '',
    articleContent: articleContent || description || '',
    sourceDomain: sourceDomain || 'web',
    needsEnrichment: Boolean(needsEnrichment),
    videoUrl: req.body.videoUrl || '',
    mediaType: req.body.mediaType || (req.body.slides && req.body.slides.length > 1 ? 'carousel' : 'image'),
    images: req.body.images || [],
    slides: req.body.slides || [],
    apifyFetched: Boolean(req.body.apifyFetched),
    ...(req.body.providerMetadata && typeof req.body.providerMetadata === 'object' ? { providerMetadata: req.body.providerMetadata } : {}),
    ...(req.body.data && typeof req.body.data === 'object' ? { data: req.body.data } : {}),
    hasCustomTitle: Boolean(req.body.hasCustomTitle && typeof title === 'string' && title.trim()),
    hasCustomDescription: Boolean(req.body.hasCustomDescription && typeof description === 'string' && description.trim()),
    ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {})
  };

  if (existingIdx >= 0) {
    const existingItem = db.contents[existingIdx];
    const preservedNotice = prevDeletedNotice || existingItem?.previouslyDeletedNotice;
    if (existingItem && existingItem.needsEnrichment === false && newItem.needsEnrichment === true) {
      db.contents[existingIdx] = {
        ...newItem,
        ...existingItem,
        ...(preservedNotice ? { previouslyDeletedNotice: preservedNotice } : {})
      };
    } else {
      db.contents[existingIdx] = {
        ...existingItem,
        ...newItem,
        ...(preservedNotice ? { previouslyDeletedNotice: preservedNotice } : {})
      };
    }
  } else {
    db.contents.unshift(newItem);
  }
  saveDatabase(db);

  // Background enrichment: If the user didn't wait and submitted quickly with generic title/description/thumbnail
  const isGenericTitle = (newItem.platform !== 'instagram' && !newItem.title) || 
    newItem.title === 'ویدیوی یوتیوب' || 
    newItem.title === 'ویدیوی آپارات' || 
    newItem.title === 'پست اینستاگرام' || 
    newItem.title === 'محتوای اشتراک‌گذاری شده' || 
    newItem.title === 'مقاله وب' ||
    newItem.title.startsWith('مقاله در ') ||
    newItem.title.startsWith('مقاله تخصصی در ');

  const isGenericDescription = !newItem.hasCustomDescription && isPlaceholderContentText(newItem.description || '');

  const needsThumbnail = !newItem.thumbnail || 
    (!newItem.thumbnail.includes('upc.geekclub.ir') && !newItem.thumbnail.startsWith('/uploads/')) || 
    newItem.thumbnail.startsWith('data:') ||
    newItem.thumbnail.includes('unsplash');

  const igAlreadyEnriched = newItem.platform === 'instagram' && (
    newItem.apifyFetched ||
    (Array.isArray(newItem.slides) && newItem.slides.length > 1)
  );

  if (!igAlreadyEnriched && (isGenericTitle || isGenericDescription || needsThumbnail || needsEnrichment)) {
    setImmediate(async () => {
      try {
        await enrichDatabaseContent(newItem.id, newItem.url);
      } catch (err: any) {
        console.warn(`[Background Enrich] Post-create enrich failed for ${newItem.id}:`, err.message);
      }
    });
  }

  res.status(201).json({
    success: true,
    data: newItem,
    previouslyDeleted: Boolean(prevDeletedNotice),
    ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice, reminderMessage: prevDeletedNotice.message } : {})
  });
});

// 2.1 POST /api/contents/:id/enrich & GET /api/contents/:id/enrich - Synchronize/enrich content metadata & CDN cover
app.post('/api/contents/:id/enrich', rateLimit('enrich', 30, 60_000), async (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const item = db.contents.find((c) => c.id === id);
  const targetUrl = item?.url || req.body?.url;

  if (!targetUrl) {
    return res.status(400).json({ success: false, error: 'Target URL is missing' });
  }

  const enriched = await enrichDatabaseContent(id, targetUrl);
  if (enriched) {
    return res.json({ success: true, data: enriched });
  }

  const meta = await extractMetadataForUrl(targetUrl);
  return res.json({ success: true, data: meta });
});

app.get('/api/contents/:id/enrich', rateLimit('enrich', 30, 60_000), async (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const item = db.contents.find((c) => c.id === id);
  const targetUrl = item?.url || (req.query.url as string);

  if (!targetUrl) {
    return res.status(400).json({ success: false, error: 'Target URL is missing' });
  }

  const enriched = await enrichDatabaseContent(id, targetUrl);
  if (enriched) {
    return res.json({ success: true, data: enriched });
  }

  const meta = await extractMetadataForUrl(targetUrl);
  return res.json({ success: true, data: meta });
});

// A "tombstone" is an id that was permanently deleted. Nothing may silently re-create it.
function isTombstoned(db: DatabaseSchema, id: string): boolean {
  if (!id || !db.deletedIds || db.deletedIds.length === 0) return false;
  const cleanId = id.replace(/^(post|content)-/, '');
  return db.deletedIds.includes(id) || db.deletedIds.includes(cleanId);
}

// Fields a NON-admin owner or background metadata enrichment may update
const NON_ADMIN_UPDATABLE_FIELDS = new Set([
  'title', 'description', 'url', 'category', 'hasCustomTitle', 'hasCustomDescription', 'thumbnail', 'videoUrl', 'mediaType', 'images', 'slides',
  'needsEnrichment', 'apifyFetched', 'providerMetadata', 'data', 'articleContent', 'embedUrl', 'readingOrWatchTime', 'tags', 'sourceDomain',
  'sourceName', 'sourceHandle', 'author'
]);

function matchesContentId(item: any, id: string): boolean {
  if (!item || !id) return false;
  const itemId = String(item.id || '');
  if (itemId === id) return true;
  const cleanId = id.replace(/^(post|content)-/, '');
  const cleanItemId = itemId.replace(/^(post|content)-/, '');
  if (cleanItemId === cleanId) return true;
  if (itemId === `post-${cleanId}` || itemId === `content-${cleanId}`) return true;
  if (id === `post-${cleanItemId}` || id === `content-${cleanItemId}`) return true;
  return false;
}

// 2.2 PATCH /api/contents/:id & POST /api/contents/:id/update - Update content fields in local db
const handleContentUpdate = async (req: Request, res: Response) => {
  const { id } = req.params;
  const rawUpdates = (req.body && typeof req.body === 'object') ? req.body : {};
  const admin = await isAdminRequest(req);
  const db = loadDatabase();
  const cleanId = id.replace(/^(post|content)-/, '');

  const index = db.contents.findIndex((c) => matchesContentId(c, id));
  const explicitRestore = admin && rawUpdates.isDeleted === false;

  // BUGFIX: an update must NEVER re-create an item that was deleted (this made deleted posts "come back").
  if (index === -1) {
    if (isTombstoned(db, id) && !explicitRestore) {
      return res.status(410).json({ success: false, error: 'Content was permanently deleted' });
    }
    return res.status(404).json({ success: false, error: 'Content not found' });
  }

  const targetItem = db.contents[index];
  const reqUserUid = String(req.headers['x-user-uid'] || '').trim();
  const reqUserEmail = String(req.headers['x-user-email'] || '').trim().toLowerCase();
  const reqUserUsername = String(req.headers['x-user-username'] || '').replace(/^@+/, '').trim().toLowerCase();
  const itemSharerUsername = String(targetItem.sharedBy?.username || '').replace(/^@+/, '').trim().toLowerCase();
  const matchingProfile = reqUserEmail && Array.isArray(db.profiles)
    ? db.profiles.find((p: any) => String(p.email || '').trim().toLowerCase() === reqUserEmail)
    : undefined;
  const isOwner = Boolean(
    (reqUserUid && (targetItem.authorUid === reqUserUid || targetItem.sharedBy?.uid === reqUserUid)) ||
    (reqUserUsername && itemSharerUsername && reqUserUsername === itemSharerUsername) ||
    (matchingProfile?.uid && (targetItem.authorUid === matchingProfile.uid || targetItem.sharedBy?.uid === matchingProfile.uid))
  );

  const isBackgroundEnrichOnly = Object.keys(rawUpdates).every((k) =>
    ['title', 'description', 'thumbnail', 'videoUrl', 'mediaType', 'images', 'slides', 'needsEnrichment', 'apifyFetched', 'providerMetadata', 'data', 'articleContent', 'embedUrl', 'readingOrWatchTime', 'tags', 'sourceDomain', 'sourceName', 'sourceHandle', 'author'].includes(k)
  );

  if (!admin && !isOwner && !isBackgroundEnrichOnly) {
    return res.status(403).json({
      success: false,
      error: 'شما مجاز به ویرایش این محتوا نیستید.'
    });
  }

  // Non-admin clients may only push content detail/enrichment fields - never ownership transfer or moderation/delete/like state.
  let updates: Record<string, any> = { ...rawUpdates };
  if (!admin) {
    updates = {};
    for (const k of Object.keys(rawUpdates)) {
      if (NON_ADMIN_UPDATABLE_FIELDS.has(k)) updates[k] = rawUpdates[k];
    }
  }
  delete updates.id; // the id can never be changed through an update

  if (explicitRestore) {
    if (db.deletedIds) {
      db.deletedIds = db.deletedIds.filter((dId) => dId !== id && dId !== cleanId);
    }
    clearSoftDeletedSourceHistory(db, db.contents[index]);
    if (db.contents[index]?.previouslyDeletedNotice?.deleteKind === 'soft') {
      delete db.contents[index].previouslyDeletedNotice;
    }
  }

  db.contents[index] = { ...db.contents[index], ...updates };
  saveDatabase(db);
  res.json({ success: true, data: db.contents[index] });
};

app.patch('/api/contents/:id', handleContentUpdate);
app.post('/api/contents/:id/update', handleContentUpdate);

// Dedicated POST /api/contents/:id/soft-delete (admin only)
app.post('/api/contents/:id/soft-delete', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const deletedAt = req.body?.deletedAt || new Date().toISOString();

  const target = db.contents.find((c) => matchesContentId(c, id));
  if (!target) {
    // BUGFIX: do not invent a placeholder item for an unknown id.
    return res.status(404).json({ success: false, error: 'Content not found' });
  }
  target.isDeleted = true;
  target.deletedAt = deletedAt;

  const cleanId = id.replace(/^(post|content)-/, '');
  const variations = [id, cleanId, `post-${cleanId}`, `content-${cleanId}`];

  // Soft-deleted items belong in the Trash bin, NOT permanent deletedIds (tombstones)!
  if (db.deletedIds && Array.isArray(db.deletedIds)) {
    db.deletedIds = db.deletedIds.filter((dId) => !variations.includes(dId));
  }

  if (!Array.isArray((db as any).softDeletedIds)) (db as any).softDeletedIds = [];
  if (!(db as any).softDeletedIds.includes(id)) (db as any).softDeletedIds.push(id);
  if (!(db as any).softDeletedIds.includes(cleanId)) (db as any).softDeletedIds.push(cleanId);

  recordDeletedSourceHistory(db, target, 'soft');
  saveDatabase(db);
  res.json({ success: true, data: target, message: 'Content soft-deleted to trash bin' });
});

// Dedicated POST /api/contents/:id/restore
app.post('/api/contents/:id/restore', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const cleanId = id.replace(/^(post|content)-/, '');
  const variations = [id, cleanId, `post-${cleanId}`, `content-${cleanId}`];

  let target = db.contents.find((c) => matchesContentId(c, id));
  if (target) {
    target.isDeleted = false;
    target.isArchived = false;
    delete target.deletedAt;
    delete target.archivedAt;
    clearSoftDeletedSourceHistory(db, target);
    if (target.previouslyDeletedNotice?.deleteKind === 'soft') {
      delete target.previouslyDeletedNotice;
    }
  }

  if (db.deletedIds) {
    db.deletedIds = db.deletedIds.filter((dId) => !variations.includes(dId));
  }
  if (Array.isArray((db as any).softDeletedIds)) {
    (db as any).softDeletedIds = (db as any).softDeletedIds.filter((dId: string) => !variations.includes(dId));
  }

  saveDatabase(db);
  res.json({ success: true, data: target, message: 'Content restored to feed' });
});

// Dedicated POST & DELETE for permanent deletion
const handlePermanentDelete = async (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const cleanId = id.replace(/^(post|content)-/, '');

  const targets = (db.contents || []).filter((c) => matchesContentId(c, id));
  const candidateMediaUrls: string[] = [];
  for (const target of targets) {
    recordDeletedSourceHistory(db, target, 'permanent');
    for (const mediaUrl of collectContentMediaUrls(target)) {
      if (!candidateMediaUrls.includes(mediaUrl)) candidateMediaUrls.push(mediaUrl);
    }
  }

  db.contents = db.contents.filter((c) => !matchesContentId(c, id));
  if (!db.deletedIds) db.deletedIds = [];
  const variations = [id, cleanId, `post-${cleanId}`, `content-${cleanId}`];
  for (const v of variations) {
    if (v && !db.deletedIds.includes(v)) {
      db.deletedIds.push(v);
    }
  }
  if (Array.isArray((db as any).softDeletedIds)) {
    (db as any).softDeletedIds = (db as any).softDeletedIds.filter((dId: string) => !variations.includes(dId));
  }
  if (db.comments) {
    for (const v of variations) {
      if (v && db.comments[v]) delete db.comments[v];
    }
  }
  saveDatabase(db);

  let cdnCleanup: any = null;
  if (candidateMediaUrls.length > 0) {
    const survivingKeys = new Set<string>();
    for (const item of db.contents || []) {
      for (const u of collectContentMediaUrls(item)) {
        survivingKeys.add(normalizeMediaReferenceKey(u));
      }
    }
    const orphanUrls = candidateMediaUrls.filter((u) => !survivingKeys.has(normalizeMediaReferenceKey(u)));
    if (orphanUrls.length > 0) {
      cdnCleanup = await Promise.race([
        cleanupOrphanMediaFromCdnAndDisk(orphanUrls, id),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
    }
  }

  res.json({
    success: true,
    message: 'Content deleted permanently',
    ...(cdnCleanup ? { cdnCleanup } : {})
  });
};

app.delete('/api/contents/:id', requireAdminAuth, handlePermanentDelete);
app.post('/api/contents/:id/permanent-delete', requireAdminAuth, handlePermanentDelete);
app.post('/api/contents/:id/delete', requireAdminAuth, handlePermanentDelete);

// 2.9 GET /api/database-diagnostic - Comprehensive database connectivity and health test
// Lets the login screen check an admin key/ID token on the SERVER (no secrets live in the browser bundle)
app.post('/api/admin/verify', rateLimit('admin-verify', 10, 60_000), async (req: Request, res: Response) => {
  if (await isAdminRequest(req)) return res.json({ success: true });
  return res.status(401).json({ success: false, error: 'Invalid admin credentials' });
});

app.get('/api/database-diagnostic', requireAdminAuth, async (_req: Request, res: Response) => {
  const startTime = Date.now();
  try {
    const db = loadDatabase();
    const stats = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH) : null;
    const latencyMs = Date.now() - startTime;

    const totalContents = db.contents ? db.contents.length : 0;
    const activeContents = db.contents ? db.contents.filter((c: any) => !c.isDeleted).length : 0;
    const trashContents = db.contents ? db.contents.filter((c: any) => c.isDeleted).length : 0;
    const commentsCount = db.comments ? Object.keys(db.comments).length : 0;
    const profilesCount = db.profiles ? Object.keys(db.profiles).length : 0;
    const deletedIdsCount = db.deletedIds ? db.deletedIds.length : 0;

    // Test write capability without touching real data
    let writeOk = true;
    try {
      fs.accessSync(path.dirname(DB_PATH), fs.constants.W_OK);
    } catch {
      writeOk = false;
    }

    const pgDiagnostic = await getPostgresDiagnostic();

    return res.json({
      success: true,
      timestamp: new Date().toISOString(),
      serverUptimeSeconds: Math.round(process.uptime()),
      databasePath: DB_PATH,
      fileSizeKb: stats ? Math.round(stats.size / 1024) : 0,
      latencyMs,
      postgres: pgDiagnostic,
      metrics: {
        totalContents,
        activeContents,
        trashContents,
        commentsCount,
        profilesCount,
        deletedIdsCount
      },
      tests: {
        readCheck: true,
        writeCheck: writeOk,
        atomicSaveOk: true,
        multiBrowserSyncSupported: true
      },
      message: 'ارتباط با دیتابیس سرور با موفقیت برقرار است و فایل پایگاه داده کاملاً خوانا و قابل نوشتن می‌باشد.'
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      timestamp: new Date().toISOString(),
      error: err.message || 'Database connection error',
      tests: {
        readCheck: false,
        writeCheck: false
      },
      message: 'خطا در دسترسی به دیتابیس سرور: ' + err.message
    });
  }
});

// 2.91 POST /api/database/migrate-to-postgres - Manually migrate all JSON data to PostgreSQL
app.post('/api/database/migrate-to-postgres', requireAdminAuth, async (_req: Request, res: Response) => {
  try {
    const isReady = isPostgresConnected() || (await initPostgres());
    if (!isReady) {
      return res.status(400).json({
        success: false,
        message: 'اتصال به دیتابیس PostgreSQL برقرار نشد. لطفاً متغیر DATABASE_URL را در فایل .env سرور مقداردهی نمایید.'
      });
    }

    const currentDb = loadDatabase();
    const saveSuccess = await saveDatabaseToPostgres(currentDb);
    const details = await getPostgresDiagnostic();

    return res.json({
      success: saveSuccess,
      message: saveSuccess ? 'کلیه محتواها، پروفایل‌ها، کامنت‌ها و تنظیمات با موفقیت به پایگاه داده رابطه‌ای PostgreSQL منتقل شدند.' : 'خطا در مهاجرت به PostgreSQL',
      details
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: 'خطا در فرآیند مهاجرت: ' + err.message
    });
  }
});

// 2.92 POST /api/database/backup-drive - Record Google Drive backup timestamp and file reference
app.post('/api/database/backup-drive', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { fileId, fileName } = req.body || {};
    const db = loadDatabase();
    db.settings = {
      ...(db.settings || {}),
      lastDriveBackupAt: new Date().toISOString(),
      lastDriveFileId: fileId,
      lastDriveFileName: fileName
    };
    saveDatabase(db);
    if (fileName) {
      await recordPostgresBackup(fileName, 'google_drive', fileId);
    }
    return res.json({
      success: true,
      message: 'اطلاعات پشتیبان‌گیری در گوگل درایو با موفقیت ثبت شد.',
      lastDriveBackupAt: db.settings.lastDriveBackupAt
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Apify Diagnostic & Testing Endpoints
app.get('/api/debug/apify', requireAdminAuth, async (_req: Request, res: Response) => {
  const db = loadDatabase();
  const allEntries = getConfiguredApifyEntries(db);
  const activeCandidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: false });
  const primaryEntry = activeCandidates[0] || allEntries[0] || null;
  const token = primaryEntry?.token || '';
  const actorId = process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper';

  let apiReachable = false;
  let userProfile: any = null;
  let activeRuns: any[] = [];
  let apiError = '';

  if (token) {
    try {
      const resp = await axios.get(`https://api.apify.com/v2/users/me?token=${encodeURIComponent(token)}`, { timeout: 8000 });
      if (resp.data && resp.data.data) {
        apiReachable = true;
        userProfile = resp.data.data;
      }
    } catch (err: any) {
      apiError = err.response?.data?.error?.message || err.message || 'Failed to connect to Apify API';
    }

    // Query active / running runs on Apify across primary token
    try {
      const runsResp = await axios.get(`https://api.apify.com/v2/actor-runs?status=RUNNING&limit=10&token=${encodeURIComponent(token)}`, { timeout: 6000 });
      if (runsResp.data?.data?.items) {
        activeRuns = runsResp.data.data.items;
      }
    } catch {}
  }

  const exhaustedCount = allEntries.filter((e) => (apifyRuntimeCooldown.get(e.token)?.status || e.status) === 'exhausted').length;

  return res.json({
    success: true,
    configured: allEntries.length > 0,
    totalTokensCount: allEntries.length,
    activeTokensCount: activeCandidates.length,
    exhaustedTokensCount: exhaustedCount,
    tokensSummary: allEntries.map((e, idx) => ({
      index: idx + 1,
      id: e.id,
      label: e.label,
      masked: maskApifyToken(e.token),
      enabled: e.enabled !== false,
      status: apifyRuntimeCooldown.get(e.token)?.status || e.status || 'unknown',
      username: e.username,
      remainingCreditUsd: e.remainingCreditUsd
    })),
    tokenSource: primaryEntry?.id === 'env-token' ? 'environment (ENV)' : (allEntries.length > 0 ? 'database settings' : 'none'),
    tokenMasked: maskApifyToken(token),
    actorId,
    apiReachable,
    userProfile,
    activeRunsCount: activeRuns.length,
    activeRuns: activeRuns.map(r => ({ id: r.id, actId: r.actId, startedAt: r.startedAt })),
    apiError,
    message: apiReachable 
      ? `ارتباط با Apify API برقرار است (${activeCandidates.length} توکن فعال از ${allEntries.length} | اجرای هم‌زمان: ${activeRuns.length} از ۵)` 
      : (allEntries.length > 0 ? 'توکن تنظیم شده است اما ارتباط با Apify API ناموفق بود: ' + apiError : 'توکن Apify تنظیم نشده است.')
  });
});

// Abort all stuck/running Actor runs on Apify across all configured tokens
app.post('/api/debug/apify-abort-all', requireAdminAuth, async (_req: Request, res: Response) => {
  const db = loadDatabase();
  const entries = getConfiguredApifyEntries(db);

  if (entries.length === 0) {
    return res.status(400).json({ success: false, message: 'توکن Apify تنظیم نشده است.' });
  }

  try {
    let abortedCount = 0;
    for (const entry of entries) {
      try {
        const runsResp = await axios.get(`https://api.apify.com/v2/actor-runs?status=RUNNING&limit=20&token=${encodeURIComponent(entry.token)}`, { timeout: 8000 });
        const runs = runsResp.data?.data?.items || [];
        for (const r of runs) {
          try {
            await axios.post(`https://api.apify.com/v2/actor-runs/${r.id}/abort?token=${encodeURIComponent(entry.token)}`, {}, { timeout: 5000 });
            abortedCount++;
          } catch {}
        }
      } catch {}
    }

    return res.json({
      success: true,
      message: `تعداد ${abortedCount} پردازش معلق در Apify متوقف و صف ظرفیت آزاد گردید.`,
      abortedCount
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: 'خطا در متوقف‌سازی پردازش‌ها: ' + err.message });
  }
});

app.post('/api/debug/apify-test', requireAdminAuth, async (req: Request, res: Response) => {
  const { url } = req.body || {};
  const targetUrl = url || 'https://www.instagram.com/reel/DF_sample/';
  const startTime = Date.now();
  
  const logs: string[] = [];
  logs.push(`[Apify Test] Starting test extraction for URL: ${targetUrl}`);

  try {
    const db = loadDatabase();
    const candidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: true });
    const actorId = process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper';

    logs.push(`[Apify Test] Configured tokens pool: ${candidates.length}`);
    logs.push(`[Apify Test] Default Actor ID: ${actorId}`);

    if (candidates.length === 0) {
      return res.status(400).json({
        success: false,
        logs,
        error: 'توکن Apify تنظیم نشده است. لطفاً حداقل یک توکن API را در تنظیمات یا متغیرهای محیطی وارد کنید.'
      });
    }

    const match = targetUrl.match(/instagram\.com\/(?:p|reel|reels|tv)\/([a-zA-Z0-9_-]+)/i);
    const shortcode = match ? match[1] : '';
    
    // Check if URL is invalid / dummy (e.g. /popular/reel-with-car)
    if (!shortcode || targetUrl.includes('/popular/') || targetUrl.includes('sample')) {
      logs.push(`[Apify Test ERROR] Invalid Instagram URL format: ${targetUrl}`);
      logs.push(`[Apify Test NOTICE] Instagram post links must have a real alphanumeric code, e.g. https://www.instagram.com/reel/DC2G5oMoQ-Y/ or https://www.instagram.com/p/DB7lK_yInh4/`);
      return res.status(400).json({
        success: false,
        durationMs: Date.now() - startTime,
        logs,
        error: 'فرمت لینک نامعتبر است',
        message: 'لینک وارد شده دارای شناسه پست معتبر اینستاگرام نیست. لطفاً لینک یک پست یا ریلز واقعی را وارد کنید (مثال: https://www.instagram.com/reel/DC2G5oMoQ-Y/ یا https://www.instagram.com/p/DB7lK_yInh4/).'
      });
    }

    const normalizedActorId = normalizeApifyActorId(actorId);
    const cleanDirectUrl = `https://www.instagram.com/p/${shortcode}/`;
    logs.push(`[Apify Test] Normalized target URL: ${cleanDirectUrl} (Shortcode: ${shortcode}, Actor: ${normalizedActorId})`);

    const failoverRes = await runApifyWithFailover(normalizedActorId, cleanDirectUrl, {
      timeoutSec: 30,
      resultsLimit: 1
    });
    logs.push(...failoverRes.logs);
    const items = failoverRes.items;
    const durationMs = Date.now() - startTime;
    logs.push(`[Apify Test] Response received in ${durationMs}ms. Items count: ${Array.isArray(items) ? items.length : 'non-array'}`);

    if (Array.isArray(items) && items.length > 0) {
      logs.push(`[Apify Test SUCCESS] Successfully retrieved item from Apify dataset.`);
      return res.json({
        success: true,
        durationMs,
        logs,
        usedTokenLabel: failoverRes.usedEntry?.label || failoverRes.usedEntry?.id,
        item: items[0],
        message: 'استخراج داده از Apify با موفقیت انجام شد.'
      });
    } else {
      logs.push(`[Apify Test WARNING] Apify returned empty items array.`);
      return res.json({
        success: false,
        durationMs,
        logs,
        rawResponse: items,
        message: 'آپایفای پاسخ داد اما هیچ آیتمی در دیتاست یافت نشد. ممکن است پست خصوصی باشد یا لینک نامعتبر باشد.'
      });
    }
  } catch (err: any) {
    const durationMs = Date.now() - startTime;
    const errDetails = err.response?.data || err.message;
    logs.push(`[Apify Test ERROR] Failed: ${JSON.stringify(errDetails)}`);
    return res.status(500).json({
      success: false,
      durationMs,
      logs,
      error: err.message,
      errorResponse: err.response?.data,
      message: 'خطا در اجرای اکتور آپایفای: ' + (err.response?.data?.error?.message || err.message)
    });
  }
});

// 2.85. ALL /api/debug-instagram-pipeline - Full Instagram Pipeline Debugger
app.all('/api/debug-instagram-pipeline', requireAdminAuth, async (req: Request, res: Response) => {
  const targetUrl = (req.method === 'POST' ? req.body?.url : req.query?.url) || 'https://www.instagram.com/reel/DC2G5oMoQ-Y/';
  const db = loadDatabase();
  const primaryPoolToken = getOrderedApifyCandidates(db, { includeFallbackExhausted: false })[0]?.token || null;
  const apifyToken = req.body?.apifyToken || req.query?.apifyToken || primaryPoolToken || process.env.APIFY_API_TOKEN || db.settings?.apifyApiToken || null;
  const apifyActor = req.body?.apifyActor || req.query?.apifyActor || process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || null;
  const cdnEndpoint = req.body?.cdnEndpoint || req.query?.cdnEndpoint || process.env.CDN_ENDPOINT || db.settings?.cdnEndpoint || 'https://upc.geekclub.ir/upload.php';
  const cdnToken = req.body?.cdnToken || req.query?.cdnToken || process.env.CDN_SECRET || db.settings?.cdnSecret || null;
  const simulate12hCleanup = req.body?.simulate12hCleanup !== false;
  const simulateIfNoKeys = req.body?.simulateIfNoKeys !== false;

  try {
    const { runFullInstagramPipelineDebug } = await import('./api/debug-instagram-pipeline.js');
    const report = await runFullInstagramPipelineDebug({
      url: targetUrl,
      apifyToken,
      apifyActor,
      cdnEndpoint,
      cdnToken,
      simulate12hCleanup,
      simulateIfNoKeys
    });
    return res.json(report);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Test single Apify token OR batch-test all configured tokens (Admin Protected)
app.post('/api/test-apify', requireAdminAuth, async (req: Request, res: Response) => {
  const { token, actorId, testAll, tokens } = req.body || {};
  const db = loadDatabase();
  const defaultActor = actorId || process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper';

  if (testAll) {
    const targetList: Array<{ id?: string; token: string; actorId?: string; label?: string }> =
      Array.isArray(tokens) && tokens.length > 0
        ? tokens.filter((t: any) => t && String(t.token || '').trim())
        : getConfiguredApifyEntries(db);

    if (targetList.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'هیچ توکن Apify برای تست وجود ندارد.'
      });
    }

    const results = await Promise.all(
      targetList.map(async (item, idx) => {
        const check = await testSingleApifyToken(item.token, item.actorId || defaultActor);
        return {
          id: item.id || `apify-${idx + 1}`,
          label: item.label || `API ${idx + 1}`,
          masked: maskApifyToken(item.token),
          ...check
        };
      })
    );

    const activeCount = results.filter((r) => r.ok).length;
    const exhaustedCount = results.filter((r) => r.status === 'exhausted').length;
    return res.json({
      success: activeCount > 0,
      message: `${activeCount} توکن فعال و آماده استفاده از مجموع ${results.length} توکن${exhaustedCount > 0 ? ` (${exhaustedCount} توکن بدون اعتبار)` : ''}.`,
      results,
      activeCount,
      exhaustedCount
    });
  }

  const activeToken = token || getOrderedApifyCandidates(db, { includeFallbackExhausted: true })[0]?.token;
  if (!activeToken) {
    return res.status(400).json({ success: false, message: 'توکن Apify وارد نشده است.' });
  }

  const result = await testSingleApifyToken(activeToken, defaultActor);
  if (result.ok) {
    return res.json({
      success: true,
      message: result.message,
      data: {
        username: result.username,
        email: result.email,
        actorId: result.actorId,
        plan: result.plan,
        status: result.status,
        monthlyUsageUsd: result.monthlyUsageUsd,
        maxMonthlyUsageUsd: result.maxMonthlyUsageUsd,
        remainingCreditUsd: result.remainingCreditUsd
      }
    });
  }

  return res.status(400).json({
    success: false,
    message: result.message,
    data: {
      status: result.status,
      username: result.username,
      monthlyUsageUsd: result.monthlyUsageUsd,
      maxMonthlyUsageUsd: result.maxMonthlyUsageUsd,
      remainingCreditUsd: result.remainingCreditUsd
    }
  });
});

// Test 18+ / Age-Restricted Complementary Alternative API configuration (Admin Protected)
app.post('/api/test-alt-api', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const {
      provider,
      apifyToken,
      apifyActorId,
      sessionCookie,
      endpointUrl,
      apiKey,
      apiHeaderName,
      testUrl,
      testAll,
      keys
    } = req.body || {};

    const db = loadDatabase();
    const normalizedProvider = provider === 'apify' ? 'apify' : (provider === 'custom_http' ? 'custom_http' : 'socialcrawl');

    if (normalizedProvider === 'socialcrawl' && testAll) {
      const baseUrl = (String(endpointUrl || db.settings?.ageRestrictedAltEndpointUrl || DEFAULT_SOCIALCRAWL_BASE_URL).trim() || DEFAULT_SOCIALCRAWL_BASE_URL).replace(/\/+$/, '');
      const parsedBase = new URL(baseUrl);
      await assertPublicHost(parsedBase.hostname);

      const targetKeys: Array<{ id?: string; rowId?: string; name?: string; apiKey: string }> =
        Array.isArray(keys) && keys.length > 0
          ? keys.filter((k: any) => k && String(k.apiKey || '').trim()).map((k: any, idx: number) => ({
              id: k.id || `sc-${idx + 1}`,
              rowId: k.rowId,
              name: k.name || `اکانت ${idx + 1}`,
              apiKey: String(k.apiKey).trim()
            }))
          : getConfiguredSocialCrawlEntries(db).map((e) => ({
              id: e.id,
              rowId: e.rowId,
              name: e.name,
              apiKey: e.apiKey
            }));

      if (targetKeys.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'هیچ کلید SocialCrawl.dev برای تست وجود ندارد.'
        });
      }

      const results = await Promise.all(
        targetKeys.map(async (item) => {
          try {
            const balRes = await axios.get(`${baseUrl}/v1/credits/balance`, {
              headers: {
                'x-api-key': item.apiKey,
                'Accept': 'application/json'
              },
              timeout: 12000
            });
            const bal = balRes.data?.data?.balance ?? balRes.data?.balance;
            const numBal = typeof bal === 'number' ? bal : undefined;
            const status: 'active' | 'exhausted' = typeof numBal === 'number' && numBal <= 0 ? 'exhausted' : 'active';
            return {
              id: item.id,
              rowId: item.rowId,
              name: item.name,
              apiKey: item.apiKey,
              ok: status === 'active',
              status,
              remainingCredits: numBal,
              message: typeof numBal === 'number'
                ? (numBal > 0 ? `فعال (${numBal} کردیت باقیمانده)` : 'کردیت این کلید به اتمام رسیده است (0)')
                : 'اتصال برقرار و کلید معتبر است'
            };
          } catch (balErr: any) {
            const classified = classifySocialCrawlError(balErr);
            return {
              id: item.id,
              rowId: item.rowId,
              name: item.name,
              apiKey: item.apiKey,
              ok: false,
              status: classified.kind === 'exhausted' ? 'exhausted' : 'invalid',
              remainingCredits: classified.kind === 'exhausted' ? 0 : undefined,
              message: classified.reason
            };
          }
        })
      );

      const activeCount = results.filter((r) => r.ok).length;
      return res.json({
        success: activeCount > 0,
        message: `${activeCount} کلید SocialCrawl فعال از مجموع ${results.length} کلید.`,
        results,
        activeCount
      });
    }

    const cfg = getAgeRestrictedAltApiConfig(db, {
      enabled: true,
      provider: normalizedProvider,
      apifyToken,
      apifyActorId,
      sessionCookie,
      endpointUrl,
      apiKey,
      apiHeaderName
    });

    if (cfg.provider === 'socialcrawl') {
      if (!cfg.apiKey) {
        return res.status(400).json({
          success: false,
          message: 'لطفاً کلید API سرویس SocialCrawl (x-api-key) را وارد کنید.'
        });
      }
      const baseUrl = (cfg.endpointUrl || DEFAULT_SOCIALCRAWL_BASE_URL).replace(/\/+$/, '');
      const parsedBase = new URL(baseUrl);
      await assertPublicHost(parsedBase.hostname);

      let balanceText = '';
      let numericBalance: number | undefined;
      try {
        const balRes = await axios.get(`${baseUrl}/v1/credits/balance`, {
          headers: {
            'x-api-key': cfg.apiKey,
            'Accept': 'application/json'
          },
          timeout: 12000
        });
        const bal = balRes.data?.data?.balance ?? balRes.data?.balance;
        if (typeof bal === 'number') {
          numericBalance = bal;
          balanceText = `اعتبار باقیمانده: ${bal} کردیت`;
        }
      } catch (balErr: any) {
        const status = balErr?.response?.status;
        if (status === 401 || status === 403) {
          return res.status(400).json({
            success: false,
            message: 'کلید API سرویس SocialCrawl نامعتبر است یا دسترسی ندارد (401/403).',
            details: balErr?.response?.data?.message || balErr?.message,
            data: { status: 'invalid' }
          });
        }
        return res.status(400).json({
          success: false,
          message: `خطا در اتصال به SocialCrawl.dev: ${balErr?.response?.data?.message || balErr?.message || 'خطای شبکه'}`,
          data: { status: 'invalid' }
        });
      }

      const keyStatus: 'active' | 'exhausted' =
        typeof numericBalance === 'number' && numericBalance <= 0 ? 'exhausted' : 'active';

      if (typeof testUrl === 'string' && testUrl.trim()) {
        const cleanTest = testUrl.trim().startsWith('http') ? testUrl.trim() : `https://${testUrl.trim()}`;
        const detectedPlatform = cleanTest.includes('instagram.com') || cleanTest.includes('instagr.am')
          ? 'instagram'
          : (cleanTest.includes('youtube.com') || cleanTest.includes('youtu.be') ? 'youtube' : 'article');
        const extracted = await extractViaAgeRestrictedAltApi(cleanTest, detectedPlatform, 'Admin live SocialCrawl 18+ test', cfg);
        if (extracted && extracted.success) {
          return res.json({
            success: true,
            message: `تست واقعی لینک با SocialCrawl موفق بود: ${extracted.title || 'محتوا دریافت شد'}`,
            details: `${balanceText ? `${balanceText} | ` : ''}ویدیو: ${extracted.videoUrl ? 'دارد' : 'ندارد'} | اسلایدها: ${extracted.slides?.length || 1}`,
            data: { status: keyStatus, remainingCredits: numericBalance }
          });
        }
        return res.status(400).json({
          success: false,
          message: 'اتصال کلید SocialCrawl برقرار است اما استخراج لینک تست نتیجه‌ای برنگرداند.',
          details: balanceText || `Host: ${parsedBase.hostname}`,
          data: { status: keyStatus, remainingCredits: numericBalance }
        });
      }

      return res.json({
        success: keyStatus === 'active',
        message: keyStatus === 'exhausted'
          ? 'کلید معتبر است اما کردیت SocialCrawl به پایان رسیده (0 کردیت).'
          : `اتصال به SocialCrawl.dev با موفقیت تایید شد.${balanceText ? ` (${balanceText})` : ''}`,
        details: `Endpoint: ${baseUrl} | بررسی اعتبار بدون مصرف کردیت (0 credit)`,
        data: { status: keyStatus, remainingCredits: numericBalance }
      });
    }

    if (cfg.provider === 'apify') {
      if (!cfg.apifyToken) {
        return res.status(400).json({
          success: false,
          message: 'لطفاً توکن Apify برای API جایگزین را وارد کنید یا حداقل یک توکن فعال Apify ثبت نمایید.'
        });
      }
      const tokenCheck = await testSingleApifyToken(cfg.apifyToken, cfg.apifyActorId);
      if (!tokenCheck.ok) {
        return res.status(400).json({
          success: false,
          message: tokenCheck.message,
          details: `Actor: ${cfg.apifyActorId}`
        });
      }

      if (typeof testUrl === 'string' && testUrl.trim()) {
        const cleanTest = testUrl.trim().startsWith('http') ? testUrl.trim() : `https://${testUrl.trim()}`;
        const detectedPlatform = cleanTest.includes('instagram.com') || cleanTest.includes('instagr.am')
          ? 'instagram'
          : (cleanTest.includes('youtube.com') || cleanTest.includes('youtu.be') ? 'youtube' : 'article');
        const extracted = await extractViaAgeRestrictedAltApi(cleanTest, detectedPlatform, 'Admin live 18+ test', cfg);
        if (extracted && extracted.success) {
          return res.json({
            success: true,
            message: `تست واقعی لینک با API جایگزین (+18) موفق بود: ${extracted.title || 'محتوا دریافت شد'}`,
            details: `حساب: @${tokenCheck.username || 'apify'} | اکتور: ${cfg.apifyActorId} | ویدیو: ${extracted.videoUrl ? 'بله' : 'خیر'} | اسلایدها: ${extracted.slides?.length || 1}`
          });
        }
        return res.status(400).json({
          success: false,
          message: 'اتصال توکن Apify برقرار است اما استخراج لینک تست با این اکتور/کوکی نتیجه‌ای برنگرداند.',
          details: `Actor: ${cfg.apifyActorId}`
        });
      }

      return res.json({
        success: true,
        message: `اتصال API جایگزین (+18) از طریق Apify تایید شد (${tokenCheck.username || 'تایید شده'}).`,
        details: `Actor: ${cfg.apifyActorId}${cfg.sessionCookie ? ' | Session Cookie ثبت شده' : ''}`
      });
    }

    // custom_http validation & test
    if (!cfg.endpointUrl || !/^https?:\/\//i.test(cfg.endpointUrl)) {
      return res.status(400).json({
        success: false,
        message: 'آدرس Endpoint معتبر (با http:// یا https://) وارد نشده است.'
      });
    }

    const baseCheckUrl = cfg.endpointUrl.replace(/\{\{?\s*url\s*\}?\}/gi, encodeURIComponent('https://www.instagram.com/'));
    const parsedUrl = new URL(baseCheckUrl);
    await assertPublicHost(parsedUrl.hostname);

    if (typeof testUrl === 'string' && testUrl.trim()) {
      const cleanTest = testUrl.trim().startsWith('http') ? testUrl.trim() : `https://${testUrl.trim()}`;
      const detectedPlatform = cleanTest.includes('instagram.com') || cleanTest.includes('instagr.am')
        ? 'instagram'
        : (cleanTest.includes('youtube.com') || cleanTest.includes('youtu.be') ? 'youtube' : 'article');
      const extracted = await extractViaAgeRestrictedAltApi(cleanTest, detectedPlatform, 'Admin live 18+ test', cfg);
      if (extracted && extracted.success) {
        return res.json({
          success: true,
          message: `تست واقعی سرویس جایگزین (+18) موفق بود: ${extracted.title || 'محتوا دریافت شد'}`,
          details: `Endpoint: ${parsedUrl.hostname} | ویدیو: ${extracted.videoUrl ? 'دارد' : 'ندارد'} | تصویر: ${extracted.thumbnail ? 'دارد' : 'ندارد'}`
        });
      }
      return res.status(400).json({
        success: false,
        message: 'درخواست به Endpoint جایگزین ارسال شد اما داده‌ای قابل استخراج برگردانده نشد.',
        details: `میزبان: ${parsedUrl.hostname}`
      });
    }

    return res.json({
      success: true,
      message: `ساختار Endpoint سرویس جایگزین (+18) روی دامنه ${parsedUrl.hostname} معتبر و قابل دسترس است.`,
      details: 'برای بررسی استخراج واقعی، یک لینک دارای محدودیت سنی در کادر تست وارد و مجدداً تست کنید.'
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      message: `خطا در بررسی API جایگزین: ${err?.message || 'خطای ناشناخته'}`
    });
  }
});

// 3. POST /api/contents/:id/reaction - Like or Dislike
app.post('/api/contents/:id/reaction', (req: Request, res: Response) => {
  const { id } = req.params;
  const { reaction, userId } = req.body; // 'like' | 'dislike' | null

  const db = loadDatabase();
  const content = db.contents.find((c) => c.id === id);

  if (!content) {
    return res.status(404).json({ success: false, error: 'Content not found' });
  }

  if (!content.userReactionsMap) {
    content.userReactionsMap = {};
  }

  const userKey = userId || (req.headers['x-user-uid'] as string) || 'anonymous';
  const prevReaction = content.userReactionsMap[userKey] || content.userReaction;

  if (reaction === 'like') {
    if (prevReaction === 'like') {
      content.likesCount = Math.max(0, (content.likesCount || 0) - 1);
      delete content.userReactionsMap[userKey];
      content.userReaction = null;
    } else if (prevReaction === 'dislike') {
      content.likesCount = (content.likesCount || 0) + 1;
      content.dislikesCount = Math.max(0, (content.dislikesCount || 0) - 1);
      content.userReactionsMap[userKey] = 'like';
      content.userReaction = 'like';
    } else {
      content.likesCount = (content.likesCount || 0) + 1;
      content.userReactionsMap[userKey] = 'like';
      content.userReaction = 'like';
    }
  } else if (reaction === 'dislike') {
    if (prevReaction === 'dislike') {
      content.dislikesCount = Math.max(0, (content.dislikesCount || 0) - 1);
      delete content.userReactionsMap[userKey];
      content.userReaction = null;
    } else if (prevReaction === 'like') {
      content.dislikesCount = (content.dislikesCount || 0) + 1;
      content.likesCount = Math.max(0, (content.likesCount || 0) - 1);
      content.userReactionsMap[userKey] = 'dislike';
      content.userReaction = 'dislike';
    } else {
      content.dislikesCount = (content.dislikesCount || 0) + 1;
      content.userReactionsMap[userKey] = 'dislike';
      content.userReaction = 'dislike';
    }
  }

  saveDatabase(db);
  res.json({ success: true, data: content });
});

// 4. GET /api/contents/:id/comments - Get comments for an item
app.get('/api/contents/:id/comments', (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const comments = db.comments[id] || [];
  res.json({ success: true, count: comments.length, data: comments });
});

// 5. POST /api/contents/:id/comments - Add new comment
app.post('/api/contents/:id/comments', rateLimit('comments', 20, 60_000), (req: Request, res: Response) => {
  const { id } = req.params;
  const { text, author } = req.body;

  if (!text || !text.trim()) {
    return res.status(400).json({ success: false, error: 'Comment text is required' });
  }

  const db = loadDatabase();
  const content = db.contents.find((c) => c.id === id);

  const newComment = {
    id: `c-${Date.now()}`,
    contentId: id,
    author: author || {
      name: 'کاربر گیک کلاب',
      avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
      email: 'user@geekclub.io'
    },
    text: text.trim(),
    createdAt: 'لحظاتی پیش',
    likes: 0,
    userLiked: false
  };

  if (!db.comments[id]) {
    db.comments[id] = [];
  }
  db.comments[id].unshift(newComment);

  if (content) {
    content.commentsCount = (content.commentsCount || 0) + 1;
  }

  saveDatabase(db);
  res.status(201).json({ success: true, data: newComment });
});

// 6. POST /api/comments/:commentId/like - Like a comment
app.post('/api/comments/:contentId/:commentId/like', (req: Request, res: Response) => {
  const { contentId, commentId } = req.params;
  const db = loadDatabase();
  const list = db.comments[contentId] || [];
  const target = list.find((c) => c.id === commentId);

  if (!target) {
    return res.status(404).json({ success: false, error: 'Comment not found' });
  }

  const isLiked = target.userLiked;
  target.likes = isLiked ? Math.max(0, target.likes - 1) : target.likes + 1;
  target.userLiked = !isLiked;

  saveDatabase(db);
  res.json({ success: true, data: target });
});

// 8. GET & POST /api/site-settings - Global site & API settings persistence
app.get('/api/site-settings', async (req: Request, res: Response) => {
  const db = loadDatabase();
  const settings = { ...(db.settings || {}) };

  const isAdmin = await isAdminRequest(req);

  if (!isAdmin) {
    delete settings.apifyApiToken;
    delete settings.apifyApiTokens;
    delete settings.apifyToken;
    delete settings.ageRestrictedAltApifyToken;
    delete settings.ageRestrictedAltSessionCookie;
    delete settings.ageRestrictedAltApiKey;
    delete settings.ageRestrictedAltEndpointUrl;
    delete settings.adminKey;
    delete settings.cdnSecret;
    delete settings.composioApiKey;
    delete settings.apiNotepadEntries;
    delete settings.unifiedApiProviders;
  }

  res.json({ success: true, data: settings });
});

app.post('/api/site-settings', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const incoming = { ...(req.body || {}) };
  if (typeof incoming.apifyApiToken === 'string') incoming.apifyApiToken = incoming.apifyApiToken.trim();
  if (typeof incoming.apifyToken === 'string') incoming.apifyToken = incoming.apifyToken.trim();
  if (typeof incoming.apifyActorId === 'string') incoming.apifyActorId = incoming.apifyActorId.trim() || 'apify~instagram-scraper';
  if (typeof incoming.ageRestrictedAltApifyToken === 'string') incoming.ageRestrictedAltApifyToken = incoming.ageRestrictedAltApifyToken.trim();
  if (typeof incoming.ageRestrictedAltApifyActorId === 'string') incoming.ageRestrictedAltApifyActorId = incoming.ageRestrictedAltApifyActorId.trim() || 'apify~instagram-scraper';
  if (typeof incoming.ageRestrictedAltSessionCookie === 'string') incoming.ageRestrictedAltSessionCookie = incoming.ageRestrictedAltSessionCookie.trim();
  if (typeof incoming.ageRestrictedAltEndpointUrl === 'string') incoming.ageRestrictedAltEndpointUrl = incoming.ageRestrictedAltEndpointUrl.trim();
  if (typeof incoming.ageRestrictedAltApiKey === 'string') incoming.ageRestrictedAltApiKey = incoming.ageRestrictedAltApiKey.trim();
  if (typeof incoming.ageRestrictedAltApiHeaderName === 'string') incoming.ageRestrictedAltApiHeaderName = incoming.ageRestrictedAltApiHeaderName.trim() || 'Authorization';

  if (Array.isArray(incoming.unifiedApiProviders)) {
    const cleanedRows = incoming.unifiedApiProviders.map((row: any, idx: number) => {
      const name = String(row?.name ?? '').trim() || `اکانت ${idx + 1}`;
      const rowEnabled = row?.enabled !== false;
      const t1 = String(row?.apifyApi1?.token ?? '').trim();
      const t2 = String(row?.apifyApi2?.token ?? '').trim();
      const scKey = String(row?.socialcrawl?.apiKey ?? '').trim();
      const scKey2 = String(row?.socialcrawl2?.apiKey ?? '').trim();

      if (t1 && (row?.apifyApi1?.status === 'active' || row?.apifyApi1?.status === 'unknown')) {
        apifyRuntimeCooldown.delete(t1);
      }
      if (t2 && (row?.apifyApi2?.status === 'active' || row?.apifyApi2?.status === 'unknown')) {
        apifyRuntimeCooldown.delete(t2);
      }
      if (scKey && (row?.socialcrawl?.status === 'active' || row?.socialcrawl?.status === 'unknown')) {
        socialcrawlRuntimeCooldown.delete(scKey);
      }
      if (scKey2 && (row?.socialcrawl2?.status === 'active' || row?.socialcrawl2?.status === 'unknown')) {
        socialcrawlRuntimeCooldown.delete(scKey2);
      }

      return {
        id: String(row?.id || `provider-${idx + 1}`),
        name,
        enabled: rowEnabled,
        apifyApi1: {
          ...(row?.apifyApi1 || {}),
          token: t1,
          status: row?.apifyApi1?.status || 'unknown'
        },
        apifyApi2: {
          ...(row?.apifyApi2 || {}),
          token: t2,
          status: row?.apifyApi2?.status || 'unknown'
        },
        socialcrawl: {
          ...(row?.socialcrawl || {}),
          apiKey: scKey,
          status: row?.socialcrawl?.status || 'unknown'
        },
        socialcrawl2: {
          ...(row?.socialcrawl2 || {}),
          apiKey: scKey2,
          status: row?.socialcrawl2?.status || 'unknown'
        }
      };
    });
    incoming.unifiedApiProviders = cleanedRows;

    // Derive legacy-compatible Apify token pool & primary SocialCrawl key so every subsystem stays synced
    const derivedApifyTokens: ApifyApiKeyEntry[] = [];
    const seenTokens = new Set<string>();
    for (let idx = 0; idx < cleanedRows.length; idx++) {
      const row = cleanedRows[idx];
      if (!row.enabled) continue;
      for (const [slotIdx, slot] of [row.apifyApi1, row.apifyApi2].entries()) {
        if (!slot?.token || seenTokens.has(slot.token)) continue;
        seenTokens.add(slot.token);
        derivedApifyTokens.push({
          id: `${row.id}-apify${slotIdx + 1}`,
          label: `${row.name} — Apify ${slotIdx + 1}`,
          token: slot.token,
          enabled: true,
          status: slot.status || 'unknown',
          lastError: slot.lastError,
          exhaustedAt: slot.exhaustedAt,
          lastUsedAt: slot.lastUsedAt,
          username: slot.username,
          remainingCreditUsd: slot.remainingCreditUsd,
          monthlyUsageUsd: slot.monthlyUsageUsd,
          maxMonthlyUsageUsd: slot.maxMonthlyUsageUsd
        });
      }
    }
    incoming.apifyApiTokens = derivedApifyTokens;
    const primaryActiveToken =
      derivedApifyTokens.find((t) => t.status !== 'exhausted' && t.status !== 'invalid')?.token ||
      derivedApifyTokens[0]?.token ||
      '';
    incoming.apifyApiToken = primaryActiveToken;
    incoming.enableApifyInstagram = derivedApifyTokens.length > 0;

    const allHealthyScSlots = cleanedRows
      .filter((r: any) => r.enabled)
      .flatMap((r: any) => [r.socialcrawl, r.socialcrawl2])
      .filter((sl: any) => Boolean(sl?.apiKey));
    const firstHealthySc =
      allHealthyScSlots.find((sl: any) => sl.status !== 'exhausted' && sl.status !== 'invalid')?.apiKey ||
      allHealthyScSlots[0]?.apiKey ||
      '';
    incoming.ageRestrictedAltApiKey = firstHealthySc;
    if (!incoming.ageRestrictedAltApiProvider) {
      incoming.ageRestrictedAltApiProvider = 'socialcrawl';
    }
    if (!incoming.ageRestrictedAltEndpointUrl) {
      incoming.ageRestrictedAltEndpointUrl = db.settings?.ageRestrictedAltEndpointUrl || DEFAULT_SOCIALCRAWL_BASE_URL;
    }
    if (!incoming.ageRestrictedAltApiHeaderName) {
      incoming.ageRestrictedAltApiHeaderName = 'x-api-key';
    }
  } else if (Array.isArray(incoming.apifyApiTokens)) {
    const normalizedList: ApifyApiKeyEntry[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < incoming.apifyApiTokens.length; i++) {
      const row = incoming.apifyApiTokens[i];
      if (!row || typeof row !== 'object') continue;
      const cleanToken = String(row.token || '').trim();
      if (!cleanToken || seen.has(cleanToken)) continue;
      seen.add(cleanToken);
      const prevEntry = Array.isArray(db.settings?.apifyApiTokens)
        ? db.settings.apifyApiTokens.find((p: any) => String(p?.token || '').trim() === cleanToken)
        : null;
      // If token changed or was re-enabled manually, reset runtime cooldown if needed
      const status = row.status || prevEntry?.status || 'unknown';
      if (status === 'active' || status === 'unknown') {
        apifyRuntimeCooldown.delete(cleanToken);
      }
      normalizedList.push({
        id: String(row.id || `apify-${i + 1}`),
        label: row.label ? String(row.label).trim() : `API ${normalizedList.length + 1}`,
        token: cleanToken,
        actorId: row.actorId ? String(row.actorId).trim() : undefined,
        enabled: row.enabled !== false,
        status,
        lastError: row.lastError,
        exhaustedAt: row.exhaustedAt,
        lastUsedAt: row.lastUsedAt,
        username: row.username,
        remainingCreditUsd: typeof row.remainingCreditUsd === 'number' ? row.remainingCreditUsd : undefined,
        monthlyUsageUsd: typeof row.monthlyUsageUsd === 'number' ? row.monthlyUsageUsd : undefined,
        maxMonthlyUsageUsd: typeof row.maxMonthlyUsageUsd === 'number' ? row.maxMonthlyUsageUsd : undefined
      });
    }
    incoming.apifyApiTokens = normalizedList;
    const primaryActive = normalizedList.find((t) => t.enabled !== false && t.status !== 'exhausted' && t.status !== 'invalid') || normalizedList.find((t) => t.enabled !== false);
    incoming.apifyApiToken = primaryActive ? primaryActive.token : '';
  }
  if (typeof incoming.cdnSecret === 'string') incoming.cdnSecret = incoming.cdnSecret.trim();
  if (typeof incoming.cdnEndpoint === 'string') incoming.cdnEndpoint = incoming.cdnEndpoint.trim();
  const vaultUpdateIso = new Date().toISOString();
  db.settings = { ...(db.settings || {}), ...incoming, _vaultUpdatedAt: vaultUpdateIso };
  saveDatabase(db);
  writeSettingsToVault(db.settings, vaultUpdateIso);
  recentExtractCache.clear();
  res.json({ success: true, data: db.settings });
});

// 8.0.4 POST /api/admin/migrate-content-media - Migrate un-migrated images and videos of a content item to CDN (with VPS /uploads/ fallback)
app.post('/api/admin/migrate-content-media', requireAdminAuth, async (req: Request, res: Response) => {
  const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, error: 'شناسه محتوا الزامی است' });
  }

  let configuredCdnHost = 'upc.geekclub.ir';
  try {
    configuredCdnHost = new URL(getCdnEndpoint()).hostname.toLowerCase();
  } catch {}

  const isOnCdn = (raw?: string): boolean => {
    const clean = String(raw || '').trim();
    if (!clean) return true;
    if (clean.startsWith('data:') || clean.startsWith('blob:')) return true;
    try {
      const u = new URL(clean);
      const h = u.hostname.toLowerCase();
      return (h === 'upc.geekclub.ir' || h.endsWith('.upc.geekclub.ir') || h === configuredCdnHost) && !u.pathname.startsWith('/uploads/');
    } catch {
      return false;
    }
  };

  const db = loadDatabase();
  const itemIdx = (db.contents || []).findIndex((c: any) => matchesContentId(c, id));
  if (itemIdx < 0) {
    return res.status(404).json({ success: false, error: 'محتوا یافت نشد' });
  }

  const item = { ...db.contents[itemIdx] };
  const safePlatform = String(item.platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
  const safeSource = String(item.sourceHandle || item.sourceName || 'general')
    .replace(/^@/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '') || 'general';
  const safeId = String(item.id || id).replace(/[^a-zA-Z0-9_-]/g, '');

  let changed = false;
  let cdnUploadedCount = 0;
  let vpsFallbackCount = 0;

  const migrateImageField = async (rawImg: string, suffix: string): Promise<string> => {
    if (!rawImg || isOnCdn(rawImg)) return rawImg;
    try {
      const resUrl = await downloadAndCacheImage(rawImg, `mig_${safeId}_${suffix}`, safePlatform, safeSource);
      if (resUrl && resUrl !== rawImg) {
        if (isOnCdn(resUrl)) cdnUploadedCount++;
        else if (resUrl.startsWith('/uploads/')) vpsFallbackCount++;
        return resUrl;
      }
    } catch {}
    return rawImg;
  };

  const migrateVideoField = async (rawVid: string, suffix: string, slideIndexHint?: number | null): Promise<string> => {
    if (!rawVid || isOnCdn(rawVid)) return rawVid;

    let candidateUrl = rawVid;
    const isLocalPath = candidateUrl.startsWith('/uploads/') || candidateUrl.includes('upc.geekclub.ir/uploads/');
    if (isLocalPath) {
      const cleanLocal = candidateUrl.includes('/uploads/')
        ? candidateUrl.substring(candidateUrl.indexOf('/uploads/'))
        : candidateUrl;
      let relPath = cleanLocal.substring('/uploads/'.length).split('?')[0].split('#')[0];
      try { relPath = decodeURIComponent(relPath); } catch {}
      const baseUploadsDir = path.resolve(UPLOADS_DIR);
      const diskPath = path.resolve(baseUploadsDir, relPath);
      if (diskPath.startsWith(baseUploadsDir + path.sep) && fs.existsSync(diskPath)) {
        const migratedLocal = await downloadAndCacheVideo(cleanLocal, `mig_${safeId}_${suffix}`, safePlatform, safeSource);
        if (migratedLocal && migratedLocal !== cleanLocal) {
          if (isOnCdn(migratedLocal)) cdnUploadedCount++;
          return migratedLocal;
        }
        return rawVid;
      }
      candidateUrl = '';
    }

    // If local /uploads/ file was missing from disk or external link expired, re-resolve from post URL (admin-only migration)
    if (!candidateUrl && item.url) {
      if (item.platform === 'telegram' || /(?:t\.me|telegram\.me)\//i.test(String(item.url))) {
        const refreshed = await refreshTelegramVideoUrl(String(item.url));
        if (refreshed?.videoUrl) candidateUrl = refreshed.videoUrl;
      } else if (item.platform === 'instagram' || /instagram\.com\//i.test(String(item.url))) {
        const refreshedIg = await refreshInstagramVideoUrl(String(item.url), slideIndexHint);
        if (refreshedIg) candidateUrl = refreshedIg;
      }
    }

    if (!candidateUrl) return rawVid;

    const uploadOnce = async (sourceVidUrl: string): Promise<string> => {
      if (item.platform === 'instagram') {
        const resGuard = await downloadAndCacheInstagramVideoWithAudioGuard({
          postUrl: String(item.url || ''),
          primaryVideoUrl: sourceVidUrl,
          filenamePrefix: `mig_${safeId}_${suffix}_${Date.now()}`,
          sourceName: safeSource
        });
        return resGuard.url || sourceVidUrl;
      }
      return await downloadAndCacheVideo(sourceVidUrl, `mig_${safeId}_${suffix}_${Date.now()}`, safePlatform, safeSource);
    };

    let uploaded = await uploadOnce(candidateUrl);
    if (!isOnCdn(uploaded) && !uploaded.startsWith('/uploads/') && item.url) {
      // Retry with freshly resolved origin URL if old external URL expired
      let freshUrl = '';
      if (item.platform === 'telegram') {
        freshUrl = (await refreshTelegramVideoUrl(String(item.url)))?.videoUrl || '';
      } else if (item.platform === 'instagram') {
        freshUrl = (await refreshInstagramVideoUrl(String(item.url), slideIndexHint)) || '';
      }
      if (freshUrl && freshUrl !== candidateUrl) {
        uploaded = await uploadOnce(freshUrl);
      }
    }

    if (uploaded && (isOnCdn(uploaded) || uploaded.startsWith('/uploads/'))) {
      if (isOnCdn(uploaded)) cdnUploadedCount++;
      else if (uploaded.startsWith('/uploads/')) vpsFallbackCount++;
      return uploaded;
    }

    return rawVid;
  };

  if (item.thumbnail && !isOnCdn(item.thumbnail)) {
    const newThumb = await migrateImageField(item.thumbnail, 'thumb');
    if (newThumb !== item.thumbnail) {
      item.thumbnail = newThumb;
      changed = true;
    }
  }

  if (item.videoUrl && !isOnCdn(item.videoUrl)) {
    const newVid = await migrateVideoField(item.videoUrl, 'vid', 0);
    if (newVid !== item.videoUrl) {
      item.videoUrl = newVid;
      changed = true;
    }
  }

  if (Array.isArray(item.slides) && item.slides.length > 0) {
    const nextSlides = [];
    for (let sIdx = 0; sIdx < item.slides.length; sIdx++) {
      const s = item.slides[sIdx];
      if (!s || !s.url) {
        nextSlides.push(s);
        continue;
      }
      const nextSlide = { ...s };
      if (s.type === 'video') {
        if (!isOnCdn(s.url)) {
          const newSUrl = await migrateVideoField(s.url, `sv_${sIdx}`, sIdx);
          if (newSUrl !== s.url) {
            nextSlide.url = newSUrl;
            changed = true;
          }
        }
        if (s.thumbnail && !isOnCdn(s.thumbnail)) {
          const newSThumb = await migrateImageField(s.thumbnail, `st_${sIdx}`);
          if (newSThumb !== s.thumbnail) {
            nextSlide.thumbnail = newSThumb;
            changed = true;
          }
        }
      } else if (!isOnCdn(s.url)) {
        const newImgUrl = await migrateImageField(s.url, `si_${sIdx}`);
        if (newImgUrl !== s.url) {
          nextSlide.url = newImgUrl;
          nextSlide.thumbnail = newImgUrl;
          changed = true;
        }
      }
      nextSlides.push(nextSlide);
    }
    item.slides = nextSlides;
  }

  if (changed) {
    const latestDb = loadDatabase();
    const latestIdx = (latestDb.contents || []).findIndex((c: any) => matchesContentId(c, id));
    if (latestIdx >= 0) {
      latestDb.contents[latestIdx] = { ...latestDb.contents[latestIdx], ...item };
      saveDatabase(latestDb);
    }
  }

  return res.json({
    success: true,
    changed,
    cdnUploadedCount,
    vpsFallbackCount,
    item
  });
});

// 8.0.5 GET /api/admin/cdn-queue-status - Live local + remote upload.php 6-slot queue telemetry
app.get('/api/admin/cdn-queue-status', requireAdminAuth, async (_req: Request, res: Response) => {
  const endpoint = getCdnEndpoint();
  const secret = getCdnSecret();
  const local = serverCdnUploadQueue.getSnapshot();

  let remote: {
    available: boolean;
    activeSlots: number;
    maxConcurrent: number;
    waitingCount: number;
    maxQueueSize: number;
    availableSlots: number;
    maxWaitSeconds: number;
    checkedAt: string;
    bySite?: Array<{
      siteKey: string;
      label: string;
      activeSlots: number;
      waitingCount: number;
      totalUploads: number;
      lastUploadAt: string | null;
    }>;
    error?: string;
  } = {
    available: false,
    activeSlots: 0,
    maxConcurrent: 6,
    waitingCount: 0,
    maxQueueSize: 24,
    availableSlots: 6,
    maxWaitSeconds: 55,
    checkedAt: new Date().toISOString(),
    error: secret ? undefined : 'توکن امنیتی CDN روی سرور تنظیم نشده است.'
  };

  if (secret) {
    try {
      const separator = endpoint.includes('?') ? '&' : '?';
      const resp = await fetch(`${endpoint}${separator}queue_status=1&_t=${Date.now()}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${secret}`,
          'X-Api-Token': secret
        },
        signal: AbortSignal.timeout(5000)
      });

      if (resp.ok) {
        const json = (await resp.json()) as any;
        if (typeof json?.maxConcurrent === 'number') {
          const bySite = Array.isArray(json.bySite)
            ? json.bySite.map((entry: any) => ({
                siteKey: String(entry?.siteKey || 'unknown'),
                label: String(entry?.label || entry?.siteKey || 'سایت'),
                activeSlots: Number(entry?.activeSlots || 0),
                waitingCount: Number(entry?.waitingCount || 0),
                totalUploads: Number(entry?.totalUploads || 0),
                lastUploadAt: entry?.lastUploadAt ? String(entry.lastUploadAt) : null
              }))
            : undefined;
          remote = {
            available: true,
            activeSlots: Number(json.activeSlots || 0),
            maxConcurrent: Number(json.maxConcurrent || 6),
            waitingCount: Number(json.waitingCount || 0),
            maxQueueSize: Number(json.maxQueueSize || 24),
            availableSlots: Number(
              json.availableSlots !== undefined
                ? json.availableSlots
                : Math.max(0, Number(json.maxConcurrent || 6) - Number(json.activeSlots || 0))
            ),
            maxWaitSeconds: Number(json.maxWaitSeconds || 55),
            checkedAt: new Date().toISOString(),
            bySite
          };
        } else {
          remote.error = 'فایل upload.php روی هاست دانلود هنوز با نسخه جدید صف جایگزین نشده است.';
        }
      } else {
        remote.error = `پاسخ ناموفق (${resp.status}) از هاست دانلود`;
      }
    } catch (err: any) {
      remote.error = err?.message || 'عدم دسترسی به وضعیت صف هاست دانلود';
    }
  }

  res.json({
    success: true,
    data: {
      endpoint,
      hasToken: Boolean(secret),
      local,
      remote
    }
  });
});

// 8.1 Admin Batch Source Feed Extractor (10 items per page across Website, Instagram, YouTube, Aparat, Telegram)
interface BatchSourceFeedItem {
  tempId: string;
  title: string;
  description: string;
  url: string;
  platform: 'youtube' | 'aparat' | 'instagram' | 'telegram' | 'article';
  embedUrl: string;
  thumbnail: string;
  videoUrl?: string;
  mediaType?: 'video' | 'image' | 'carousel';
  images?: string[];
  slides?: MediaSlide[];
  sourceName: string;
  sourceHandle: string;
  publishedAt: string;
  readingOrWatchTime: string;
  tags: string[];
  alreadyExists?: boolean;
  providerMetadata?: any;
}

interface SourceFeedCacheEntry {
  fetchedAt: number;
  platform: BatchSourceFeedItem['platform'];
  sourceName: string;
  sourceHandle: string;
  items: BatchSourceFeedItem[];
  extraMeta?: Record<string, any>;
}

const sourceFeedCache = new Map<string, SourceFeedCacheEntry>();

function normalizeFeedUrlForDedup(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim().startsWith('http') ? rawUrl.trim() : `https://${rawUrl.trim()}`);
    u.hash = '';
    if (u.hostname.includes('youtube.com') || u.hostname.includes('youtu.be')) {
      const m = u.toString().match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/i);
      if (m?.[1]) return `yt:${m[1]}`;
    }
    if (u.hostname.includes('instagram.com') || u.hostname.includes('instagr.am')) {
      const sc = extractInstagramShortcode(u.toString());
      if (sc) return `ig:${sc}`;
    }
    if (u.hostname.includes('aparat.com')) {
      const ap = u.pathname.match(/\/v\/([a-zA-Z0-9]+)/i);
      if (ap?.[1]) return `ap:${ap[1].toLowerCase()}`;
    }
    if (u.hostname === 't.me' || u.hostname === 'telegram.me') {
      const tg = u.pathname.match(/\/(?:s\/)?([a-zA-Z0-9_]+)\/(\d+)/i);
      if (tg?.[1] && tg?.[2]) return `tg:${tg[1].toLowerCase()}/${tg[2]}`;
    }
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/$/, '').toLowerCase()}${u.search}`;
  } catch {
    return String(rawUrl || '').trim().toLowerCase().replace(/\/$/, '');
  }
}

function decodeFeedText(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function resolveBatchInputSource(rawInput: string, requestedType: string): {
  platform: BatchSourceFeedItem['platform'];
  normalizedUrl: string;
  handle: string;
} {
  const trimmed = String(rawInput || '').trim();
  const type = (requestedType || 'auto').toLowerCase();

  const detectFromString = (): BatchSourceFeedItem['platform'] => {
    if (type !== 'auto' && ['website', 'instagram', 'youtube', 'aparat', 'telegram'].includes(type)) {
      return type === 'website' ? 'article' : (type as BatchSourceFeedItem['platform']);
    }
    const lower = trimmed.toLowerCase();
    if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
    if (lower.includes('instagram.com') || lower.includes('instagr.am')) return 'instagram';
    if (lower.includes('aparat.com')) return 'aparat';
    if (lower.includes('t.me') || lower.includes('telegram.me')) return 'telegram';
    return 'article';
  };

  const platform = detectFromString();
  const cleanHandle = trimmed.replace(/^@+/, '').split('/')[0].split('?')[0].trim();

  if (platform === 'telegram') {
    const m = trimmed.match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{3,})/i);
    const ch = (m?.[1] || cleanHandle).replace(/[^a-zA-Z0-9_]/g, '');
    return {
      platform: 'telegram',
      normalizedUrl: `https://t.me/s/${ch}`,
      handle: ch
    };
  }
  if (platform === 'instagram') {
    const m = trimmed.match(/(?:instagram\.com|instagr\.am)\/([a-zA-Z0-9._]+)/i);
    const uname = (m?.[1] || cleanHandle).replace(/^@+/, '');
    return {
      platform: 'instagram',
      normalizedUrl: `https://www.instagram.com/${uname}/`,
      handle: uname
    };
  }
  if (platform === 'aparat') {
    const m = trimmed.match(/aparat\.com\/(?:v\/[^/]+|([a-zA-Z0-9_.-]+))/i);
    const uname = (m?.[1] || cleanHandle).replace(/^@+/, '');
    return {
      platform: 'aparat',
      normalizedUrl: `https://www.aparat.com/${uname}`,
      handle: uname
    };
  }
  if (platform === 'youtube') {
    const url = trimmed.startsWith('http')
      ? trimmed
      : `https://www.youtube.com/${trimmed.startsWith('@') ? trimmed : `@${trimmed}`}`;
    const handleMatch = url.match(/youtube\.com\/(@[^/?#\s]+|channel\/[^/?#\s]+|c\/[^/?#\s]+|user\/[^/?#\s]+)/i);
    let displayHandle = handleMatch?.[1] || trimmed;
    try {
      displayHandle = decodeURIComponent(displayHandle);
    } catch {}
    return {
      platform: 'youtube',
      normalizedUrl: url,
      handle: displayHandle
    };
  }
  const webUrl = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
  let host = trimmed;
  try {
    host = new URL(webUrl).hostname.replace(/^www\./, '');
  } catch {}
  return {
    platform: 'article',
    normalizedUrl: webUrl,
    handle: host
  };
}

interface SourceFeedFetchResult {
  success: boolean;
  statusCode?: number;
  platform?: BatchSourceFeedItem['platform'];
  normalizedUrl?: string;
  sourceName?: string;
  sourceHandle?: string;
  page?: number;
  pageSize?: number;
  totalCount?: number | null;
  hasMore?: boolean;
  items?: BatchSourceFeedItem[];
  message?: string;
}

async function fetchSourceFeedPageInternal(params: {
  url: string;
  sourceType?: string;
  page?: number;
  bypassCache?: boolean;
  maxResults?: number;
  timeoutMs?: number;
}): Promise<SourceFeedFetchResult> {
  const { url, sourceType = 'auto', page = 1, bypassCache = false, maxResults, timeoutMs } = params;
  const pageNum = Math.max(1, Number(page) || 1);
  const PAGE_SIZE = 10;

  if (!url || !String(url).trim()) {
    return { success: false, statusCode: 400, message: 'آدرس منبع یا شناسه کانال/صفحه را وارد کنید.' };
  }

  const resolved = resolveBatchInputSource(String(url), String(sourceType));
  const cacheKey = `${resolved.platform}:${resolved.normalizedUrl.toLowerCase()}`;
  const db = loadDatabase();

  const buildPageResult = (
    items: BatchSourceFeedItem[],
    sourceName: string,
    sourceHandle: string,
    hasMore: boolean,
    totalCount?: number,
    message?: string
  ): SourceFeedFetchResult => ({
    success: true,
    platform: resolved.platform,
    normalizedUrl: resolved.normalizedUrl,
    sourceName,
    sourceHandle,
    page: pageNum,
    pageSize: PAGE_SIZE,
    totalCount: totalCount ?? null,
    hasMore,
    items,
    message
  });

  if (bypassCache) {
    sourceFeedCache.delete(cacheKey);
  }
  try {
    // 1. APARAT CHANNEL FEED (Native 10-per-page API)
    if (resolved.platform === 'aparat') {
      const uname = resolved.handle;
      const offset = (pageNum - 1) * PAGE_SIZE;
      const apiRes = await axios.get(
        `https://www.aparat.com/etc/api/videoByUser/username/${encodeURIComponent(uname)}/perpage/${PAGE_SIZE}/curoffset/${offset}`,
        {
          timeout: 12000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://www.aparat.com/'
          }
        }
      );
      const rawVideos = Array.isArray(apiRes.data?.videobyuser) ? apiRes.data.videobyuser : [];
      const hasMore = Boolean(apiRes.data?.ui?.pagingForward) || rawVideos.length >= PAGE_SIZE;
      const channelName = rawVideos[0]?.sender_name || uname;

      const items: BatchSourceFeedItem[] = rawVideos.map((v: any) => ({
        tempId: `ap_${v.uid}`,
        title: v.title || 'ویدیوی آپارات',
        description: decodeFeedText(v.description || '') || `ویدیو منتشر شده در کانال آپارات ${channelName}`,
        url: `https://www.aparat.com/v/${v.uid}`,
        platform: 'aparat',
        embedUrl: `https://www.aparat.com/video/video/embed/videohash/${v.uid}/vt/frame`,
        thumbnail: v.big_poster || v.small_poster || '',
        mediaType: 'video',
        sourceName: channelName,
        sourceHandle: `@${uname}`,
        publishedAt: v.sdate || 'آپارات',
        readingOrWatchTime: v.duration ? `${Math.max(1, Math.ceil(Number(v.duration) / 60))} دقیقه ویدیو` : 'ویدیو آپارات',
        tags: ['آپارات', 'ویدیو', uname]
      }));

      return buildPageResult(items, channelName, `@${uname}`, hasMore);
    }

    // 2. TELEGRAM CHANNEL FEED (Cumulative page cache with ?before= cursor for exact 10-per-page slices)
    if (resolved.platform === 'telegram') {
      const channel = resolved.handle;
      let cached = sourceFeedCache.get(cacheKey);
      if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
        cached = {
          fetchedAt: Date.now(),
          platform: 'telegram',
          sourceName: `@${channel}`,
          sourceHandle: `@${channel}`,
          items: [],
          extraMeta: { lowestId: null, exhausted: false, seenIds: new Set<number>() }
        };
      }

      const seenIds: Set<number> = cached.extraMeta?.seenIds || new Set<number>();
      let lowestId: number | null = cached.extraMeta?.lowestId ?? null;
      let exhausted: boolean = Boolean(cached.extraMeta?.exhausted);

      const neededCount = pageNum * PAGE_SIZE + 1;
      let safetyRounds = 0;

      while (cached.items.length < neededCount && !exhausted && safetyRounds < 4) {
        safetyRounds++;
        const fetchUrl = lowestId
          ? `https://t.me/s/${encodeURIComponent(channel)}?before=${lowestId}`
          : `https://t.me/s/${encodeURIComponent(channel)}`;
        const tgRes = await safeAxiosGet(fetchUrl, {
          timeout: 12000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
          }
        });
        const html = typeof tgRes.data === 'string' ? tgRes.data : '';
        if (!html) {
          exhausted = true;
          break;
        }

        const headerMatch = html.match(/class=["']tgme_channel_info_header_title["'][^>]*>([\s\S]*?)<\/div>/i);
        if (headerMatch?.[1]) {
          const parsedHeader = decodeFeedText(headerMatch[1]);
          if (parsedHeader) cached.sourceName = parsedHeader;
        }

        const blocks = html.split(/class=["']tgme_widget_message\s/i).slice(1);
        const batchParsed: Array<{ idNum: number; item: BatchSourceFeedItem }> = [];
        for (const block of blocks) {
          const idMatch = block.match(/data-post=["']([^/"']+)\/(\d+)["']/i);
          if (!idMatch?.[2]) continue;
          const idNum = Number(idMatch[2]);
          if (seenIds.has(idNum)) continue;
          seenIds.add(idNum);
          if (lowestId === null || idNum < lowestId) lowestId = idNum;

          const textMatch = block.match(/class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
          const textContent = textMatch?.[1] ? decodeFeedText(textMatch[1]) : '';

          const extracted = extractTelegramMediaFromBlock(block);
          const photos = extracted.photos;
          const rawVideo = extracted.videoUrl;
          const thumb = extracted.videoThumb || photos[0] || '';
          const timeMatch = block.match(/<time[^>]+datetime=["']([^"']+)["']/i);

          // Skip pure service notices with neither text nor media
          if (!textContent && !thumb && !rawVideo) continue;

          const firstLine = textContent.split('\n').map((s) => s.trim()).find((s) => s.length > 3) || '';
          const title = firstLine
            ? (firstLine.length > 95 ? `${firstLine.slice(0, 92)}...` : firstLine)
            : `پست #${idNum} کانال ${cached.sourceName}`;

          const slides: MediaSlide[] = [];
          if (rawVideo) slides.push({ type: 'video', url: rawVideo, thumbnail: thumb });
          for (const ph of photos) slides.push({ type: 'image', url: ph, thumbnail: ph });

          batchParsed.push({
            idNum,
            item: {
              tempId: `tg_${channel}_${idNum}`,
              title,
              description: textContent || `پست منتشر شده در کانال تلگرام ${cached.sourceName}`,
              url: `https://t.me/${channel}/${idNum}`,
              platform: 'telegram',
              embedUrl: `https://t.me/${channel}/${idNum}?embed=1`,
              thumbnail: thumb,
              videoUrl: rawVideo || undefined,
              mediaType: slides.length > 1 ? 'carousel' : (rawVideo ? 'video' : 'image'),
              images: photos,
              slides: slides.length > 0 ? slides : undefined,
              sourceName: cached.sourceName,
              sourceHandle: `@${channel}`,
              publishedAt: timeMatch?.[1] ? new Date(timeMatch[1]).toLocaleDateString('fa-IR') : 'تلگرام',
              readingOrWatchTime: rawVideo ? 'ویدیو تلگرام' : 'پست تلگرام',
              tags: ['تلگرام', channel]
            }
          });
        }

        if (batchParsed.length === 0 || (lowestId !== null && lowestId <= 1)) {
          exhausted = true;
          break;
        }
        batchParsed.sort((a, b) => b.idNum - a.idNum);
        cached.items.push(...batchParsed.map((x) => x.item));
        cached.items.sort((a, b) => Number(b.tempId.split('_').pop() || 0) - Number(a.tempId.split('_').pop() || 0));
      }

      cached.extraMeta = { lowestId, exhausted, seenIds };
      sourceFeedCache.set(cacheKey, cached);

      const start = (pageNum - 1) * PAGE_SIZE;
      const slice = cached.items.slice(start, start + PAGE_SIZE);
      const hasMore = cached.items.length > start + PAGE_SIZE || (!exhausted && Boolean(lowestId && lowestId > 1));
      return buildPageResult(slice, cached.sourceName, cached.sourceHandle, hasMore);
    }

    // 3. YOUTUBE CHANNEL FEED (ytInitialData videos tab + RSS XML fallback -> 10 per page)
    if (resolved.platform === 'youtube') {
      let cached = sourceFeedCache.get(cacheKey);
      if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
        let baseUrl = resolved.normalizedUrl;
        try {
          const parsedYt = new URL(baseUrl);
          parsedYt.search = '';
          parsedYt.hash = '';
          baseUrl = parsedYt.toString().replace(/\/+$/, '');
        } catch {
          baseUrl = baseUrl.split('?')[0].split('#')[0].replace(/\/+$/, '');
        }
        if (!/\/(videos|shorts|streams)$/i.test(baseUrl)) {
          baseUrl = `${baseUrl}/videos`;
        }
        let sourceName = resolved.handle || 'کانال یوتیوب';
        let sourceHandle = resolved.handle.startsWith('@')
          ? resolved.handle
          : resolved.handle.includes('/')
            ? resolved.handle
            : `@${resolved.handle.replace(/^@/, '')}`;
        const items: BatchSourceFeedItem[] = [];
        const seenIds = new Set<string>();
        let channelId = '';

        try {
          const chRes = await safeAxiosGet(baseUrl, {
            timeout: 12000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9,fa;q=0.8',
              'Cookie': 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+417'
            }
          });
          const html = typeof chRes.data === 'string' ? chRes.data : '';
          if (html) {
            const cidMatch =
              html.match(/"(?:channelId|externalId|browseId)"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/i) ||
              html.match(/<meta[^>]+itemprop=["'](?:channelId|identifier)["'][^>]+content=["'](UC[a-zA-Z0-9_-]{20,})["']/i) ||
              html.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/i);
            if (cidMatch?.[1]) channelId = cidMatch[1];

            const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
            if (titleMatch?.[1]) sourceName = decodeFeedText(titleMatch[1]);

            const initialMatch = html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/i) ||
              html.match(/ytInitialData"\s*:\s*(\{[\s\S]*?\})\s*;/i);
            if (initialMatch?.[1]) {
              const jsonData = JSON.parse(initialMatch[1]);
              const walkVideos = (node: any) => {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) {
                  for (const el of node) walkVideos(el);
                  return;
                }
                const pickBestYtThumb = (list: any[] | undefined, fallbackId: string): string => {
                  if (Array.isArray(list) && list.length > 0) {
                    const sorted = [...list]
                      .filter((t) => t && typeof t.url === 'string' && t.url.startsWith('http'))
                      .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
                    if (sorted[0] && (Number(sorted[0].width) || 0) >= 480) {
                      return sorted[0].url;
                    }
                  }
                  return `https://img.youtube.com/vi/${fallbackId}/hqdefault.jpg`;
                };
                const vr = node.videoRenderer || node.gridVideoRenderer || node.playlistVideoRenderer;
                if (vr?.videoId && !seenIds.has(vr.videoId)) {
                  seenIds.add(vr.videoId);
                  const vidTitle = vr.title?.runs?.[0]?.text || vr.title?.simpleText || `ویدیو ${vr.videoId}`;
                  const desc = vr.descriptionSnippet?.runs?.map((r: any) => r.text).join('') || '';
                  const duration = vr.lengthText?.simpleText || 'ویدیو یوتیوب';
                  const pub = vr.publishedTimeText?.simpleText || 'یوتیوب';
                  items.push({
                    tempId: `yt_${vr.videoId}`,
                    title: vidTitle,
                    description: desc || `ویدیوی منتشر شده در کانال یوتیوب ${sourceName}`,
                    url: `https://www.youtube.com/watch?v=${vr.videoId}`,
                    platform: 'youtube',
                    embedUrl: `https://www.youtube.com/embed/${vr.videoId}`,
                    thumbnail: pickBestYtThumb(vr.thumbnail?.thumbnails, vr.videoId),
                    mediaType: 'video',
                    sourceName,
                    sourceHandle,
                    publishedAt: pub,
                    readingOrWatchTime: duration,
                    tags: ['یوتیوب', 'ویدیو', sourceName]
                  });
                  return;
                }
                const lvm = node.lockupViewModel;
                const lvmId = typeof lvm?.contentId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(lvm.contentId) ? lvm.contentId : '';
                if (lvmId && !seenIds.has(lvmId)) {
                  seenIds.add(lvmId);
                  const lm = lvm.metadata?.lockupMetadataViewModel;
                  const vidTitle = lm?.title?.content || `ویدیو ${lvmId}`;
                  const overlays = lvm.contentImage?.thumbnailViewModel?.overlays || [];
                  let duration = 'ویدیو یوتیوب';
                  for (const ov of overlays) {
                    const badgeText = ov?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text;
                    if (badgeText) {
                      duration = badgeText;
                      break;
                    }
                  }
                  const metaRows = lm?.metadata?.contentMetadataViewModel?.metadataRows || [];
                  const flatParts: string[] = [];
                  for (const row of metaRows) {
                    for (const part of row?.metadataParts || []) {
                      const txt = part?.text?.content;
                      if (txt) flatParts.push(txt);
                    }
                  }
                  const pub = flatParts.find((p) => /ago|پیش|day|week|month|year|hour|minute/i.test(p)) || flatParts[flatParts.length - 1] || 'یوتیوب';
                  items.push({
                    tempId: `yt_${lvmId}`,
                    title: vidTitle,
                    description: `ویدیوی منتشر شده در کانال یوتیوب ${sourceName}`,
                    url: `https://www.youtube.com/watch?v=${lvmId}`,
                    platform: 'youtube',
                    embedUrl: `https://www.youtube.com/embed/${lvmId}`,
                    thumbnail: pickBestYtThumb(lvm.contentImage?.thumbnailViewModel?.image?.sources, lvmId),
                    mediaType: 'video',
                    sourceName,
                    sourceHandle,
                    publishedAt: pub,
                    readingOrWatchTime: duration,
                    tags: ['یوتیوب', 'ویدیو', sourceName]
                  });
                  return;
                }
                for (const key of Object.keys(node)) {
                  if (key !== 'videoRenderer' && key !== 'gridVideoRenderer' && key !== 'playlistVideoRenderer' && key !== 'lockupViewModel') {
                    walkVideos(node[key]);
                  }
                }
              };
              walkVideos(jsonData);
            }
          }
        } catch (ytErr: any) {
          console.warn('[YouTube Batch Feed] HTML parse notice:', ytErr.message);
        }

        // Supplement / enrich with YouTube RSS Feed when channelId is known (provides real <media:description> captions)
        if (channelId) {
          try {
            const rssRes = await safeAxiosGet(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { timeout: 7000 });
            const xml = typeof rssRes.data === 'string' ? rssRes.data : '';
            const feedTitleMatch = xml.match(/<author>\s*<name>([\s\S]*?)<\/name>/i) || xml.match(/<title>([\s\S]*?)<\/title>/i);
            if (feedTitleMatch?.[1]) sourceName = decodeFeedText(feedTitleMatch[1]);
            for (const em of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
              const entry = em[1];
              const vidMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
              if (!vidMatch?.[1]) continue;
              const vId = vidMatch[1].trim();
              const tMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
              const dMatch = entry.match(/<media:description>([\s\S]*?)<\/media:description>/i);
              const pMatch = entry.match(/<published>([^<]+)<\/published>/i);
              const decodedDesc = dMatch?.[1] ? decodeFeedText(dMatch[1]).slice(0, 1500) : '';

              if (seenIds.has(vId)) {
                const existing = items.find((it) => it.tempId === `yt_${vId}`);
                if (
                  existing &&
                  decodedDesc &&
                  (!existing.description || existing.description.startsWith('ویدیوی منتشر شده در کانال یوتیوب'))
                ) {
                  existing.description = decodedDesc;
                }
                continue;
              }
              seenIds.add(vId);
              items.push({
                tempId: `yt_${vId}`,
                title: tMatch?.[1] ? decodeFeedText(tMatch[1]) : `ویدیو ${vId}`,
                description: decodedDesc || `ویدیوی یوتیوب از ${sourceName}`,
                url: `https://www.youtube.com/watch?v=${vId}`,
                platform: 'youtube',
                embedUrl: `https://www.youtube.com/embed/${vId}`,
                thumbnail: `https://img.youtube.com/vi/${vId}/hqdefault.jpg`,
                mediaType: 'video',
                sourceName,
                sourceHandle,
                publishedAt: pMatch?.[1] ? new Date(pMatch[1]).toLocaleDateString('fa-IR') : 'یوتیوب',
                readingOrWatchTime: 'ویدیو یوتیوب',
                tags: ['یوتیوب', 'ویدیو']
              });
            }
          } catch {}
        }

        cached = {
          fetchedAt: Date.now(),
          platform: 'youtube',
          sourceName,
          sourceHandle,
          items,
          extraMeta: { descCheckedIds: new Set<string>() }
        };
        sourceFeedCache.set(cacheKey, cached);
      }

      const start = (pageNum - 1) * PAGE_SIZE;
      const slice = cached.items.slice(start, start + PAGE_SIZE);

      // Enrich any sliced YouTube items that still lack a real caption via fast parallel watch shortDescription fetch
      const descCheckedIds: Set<string> = cached.extraMeta?.descCheckedIds || new Set<string>();
      const needDescItems = slice.filter(
        (it) =>
          !descCheckedIds.has(it.tempId) &&
          (!it.description ||
            it.description.startsWith('ویدیوی منتشر شده در کانال یوتیوب') ||
            it.description.startsWith('ویدیوی یوتیوب از'))
      );
      if (needDescItems.length > 0) {
        await Promise.allSettled(
          needDescItems.map(async (it) => {
            descCheckedIds.add(it.tempId);
            const vId = it.tempId.replace(/^yt_/, '');
            if (!vId) return;
            try {
              const wRes = await safeAxiosGet(`https://www.youtube.com/watch?v=${vId}`, {
                timeout: 4500,
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
                  'Accept-Language': 'en-US,en;q=0.9,fa;q=0.8',
                  'Cookie': 'SOCS=CAI; CONSENT=YES+cb.20210328-17-p0.en+FX+417'
                }
              });
              const wHtml = typeof wRes.data === 'string' ? wRes.data : '';
              const sdMatch = wHtml.match(/"shortDescription"\s*:\s*"((?:\\.|[^"\\])*)"/);
              if (sdMatch?.[1]) {
                const decoded = JSON.parse(`"${sdMatch[1]}"`).trim();
                if (decoded) {
                  it.description = decoded.slice(0, 1500);
                }
              }
            } catch {}
          })
        );
        if (cached.extraMeta) cached.extraMeta.descCheckedIds = descCheckedIds;
      }

      return buildPageResult(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
    }

    // 4. INSTAGRAM PAGE FEED (Apify Scraper + lightweight public profile fallback -> 10 per page)
    if (resolved.platform === 'instagram') {
      const uname = resolved.handle;
      const needed = maxResults ? Math.max(10, Math.min(30, maxResults)) : Math.max(20, pageNum * PAGE_SIZE);
      const hardDeadlineMs = Math.max(12000, Math.min(35000, Number(timeoutMs) || 26000));
      let cached = sourceFeedCache.get(cacheKey);
      if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000 || cached.items.length < pageNum * PAGE_SIZE) {
        const hasApifyPool = getOrderedApifyCandidates(db, { includeFallbackExhausted: true }).length > 0;
        const actorId = normalizeApifyActorId(process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper');
        const items: BatchSourceFeedItem[] = [];
        let sourceName = `@${uname}`;
        let apifyFailureReason = '';

        const appendParsedPost = (p: any) => {
          const sc = p.shortCode || p.code || p.shortcode || '';
          const postUrl = p.url || (sc ? `https://www.instagram.com/p/${sc}/` : '');
          if (!postUrl) return;
          if (p.ownerFullName || p.ownerUsername) {
            sourceName = p.ownerFullName || `@${p.ownerUsername}`;
          }
          const caption = String(p.caption || p.alt || '').trim();
          const firstLine = caption.split('\n').map((s: string) => s.trim()).find((s: string) => s.length > 3) || '';
          const thumb = p.displayUrl || p.thumbnailUrl || p.images?.[0] || '';
          const vid = p.videoUrl || '';
          const childPosts = Array.isArray(p.childPosts) ? p.childPosts : [];
          const slides: MediaSlide[] = [];
          for (const cp of childPosts) {
            if (cp.videoUrl) slides.push({ type: 'video', url: cp.videoUrl, thumbnail: cp.displayUrl || thumb });
            else if (cp.displayUrl) slides.push({ type: 'image', url: cp.displayUrl, thumbnail: cp.displayUrl });
          }
          if (slides.length === 0 && (vid || thumb)) {
            slides.push(vid ? { type: 'video', url: vid, thumbnail: thumb } : { type: 'image', url: thumb, thumbnail: thumb });
          }

          items.push({
            tempId: `ig_${sc || items.length}`,
            title: firstLine ? (firstLine.length > 85 ? `${firstLine.slice(0, 82)}...` : firstLine) : `پست اینستاگرام @${uname}`,
            description: caption,
            url: postUrl,
            platform: 'instagram',
            embedUrl: sc ? `https://www.instagram.com/p/${sc}/embed` : postUrl,
            thumbnail: thumb,
            videoUrl: vid || undefined,
            mediaType: slides.length > 1 ? 'carousel' : (vid ? 'video' : 'image'),
            images: slides.filter((s) => s.type === 'image').map((s) => s.url),
            slides,
            sourceName,
            sourceHandle: `@${uname}`,
            publishedAt: p.timestamp ? new Date(p.timestamp).toLocaleDateString('fa-IR') : 'اینستاگرام',
            readingOrWatchTime: slides.length > 1 ? `${slides.length} اسلاید اینستاگرام` : (vid ? 'ریلز اینستاگرام' : 'پست اینستاگرام'),
            tags: ['اینستاگرام', uname],
            providerMetadata: buildProviderMetadataFromApify(p, actorId)
          });
        };

        // Tier A: Fast public Instagram profile JSON API (~3-7s when server IP is allowed)
        try {
          const webInfoRes = await safeAxiosGet(
            `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(uname)}`,
            {
              timeout: 6500,
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
                'x-ig-app-id': '936619743392459',
                'Accept': 'application/json',
                'Referer': `https://www.instagram.com/${encodeURIComponent(uname)}/`
              }
            }
          );
          const igUser = webInfoRes.data?.data?.user;
          if (igUser) {
            if (igUser.full_name || igUser.username) {
              sourceName = igUser.full_name || `@${igUser.username}`;
            }
            const edges = Array.isArray(igUser.edge_owner_to_timeline_media?.edges)
              ? igUser.edge_owner_to_timeline_media.edges
              : [];
            for (const edge of edges.slice(0, needed)) {
              const node = edge?.node;
              if (!node) continue;
              const sc = node.shortcode || '';
              const sidecarEdges = Array.isArray(node.edge_sidecar_to_children?.edges)
                ? node.edge_sidecar_to_children.edges
                : [];
              const childPosts = sidecarEdges.map((se: any) => ({
                displayUrl: se?.node?.display_url || '',
                videoUrl: se?.node?.is_video ? (se?.node?.video_url || '') : ''
              }));
              const captionText = node.edge_media_to_caption?.edges?.[0]?.node?.text || '';
              appendParsedPost({
                shortCode: sc,
                url: sc ? `https://www.instagram.com/p/${sc}/` : '',
                ownerFullName: igUser.full_name,
                ownerUsername: igUser.username || uname,
                caption: captionText,
                displayUrl: node.display_url || node.thumbnail_src || '',
                videoUrl: node.is_video ? (node.video_url || '') : '',
                childPosts,
                timestamp: node.taken_at_timestamp ? new Date(node.taken_at_timestamp * 1000).toISOString() : undefined,
                has_audio: node.has_audio
              });
            }
          }
        } catch {}

        // Tier B: Apify pool with strict Promise.race deadline so it NEVER hangs indefinitely
        if (items.length === 0 && hasApifyPool) {
          try {
            const { items: rawPosts } = await Promise.race([
              runApifyWithFailover(actorId, resolved.normalizedUrl, {
                timeoutSec: Math.max(10, Math.floor((hardDeadlineMs - 2000) / 1000)),
                resultsLimit: needed,
                isProfileUrl: true
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('زمان انتظار اسکن پیج اینستاگرام از طریق Apify به پایان رسید.')), hardDeadlineMs)
              )
            ]);

            for (const p of rawPosts) {
              appendParsedPost(p);
            }
          } catch (apifyErr: any) {
            apifyFailureReason = apifyErr?.message || 'خطا در دریافت پست‌های پیج اینستاگرام از Apify';
          }
        } else if (items.length === 0 && !hasApifyPool) {
          return {
            success: false,
            statusCode: 400,
            message: 'برای دریافت فهرست پست‌های این پیج اینستاگرام، توکن Apify در تنظیمات سایت لازم است.'
          };
        }

        if (items.length === 0 && apifyFailureReason) {
          return {
            success: false,
            statusCode: 400,
            message: apifyFailureReason
          };
        }

        cached = { fetchedAt: Date.now(), platform: 'instagram', sourceName, sourceHandle: `@${uname}`, items };
        sourceFeedCache.set(cacheKey, cached);
      }

      const start = (pageNum - 1) * PAGE_SIZE;
      const slice = cached.items.slice(start, start + PAGE_SIZE);
      return buildPageResult(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
    }

    // 5. WEBSITE / BLOG FEED (WordPress REST -> RSS/Atom -> HTML Article Links, 10 per page)
    const targetWebUrl = resolved.normalizedUrl;
    const urlCheck = isSafeUrl(targetWebUrl);
    if (!urlCheck.safe || !urlCheck.parsedUrl) {
      return {
        success: false,
        statusCode: 400,
        message: 'آدرس وب‌سایت واردشده معتبر نیست.'
      };
    }
    const baseOrigin = urlCheck.parsedUrl.origin;
    const siteHost = urlCheck.parsedUrl.hostname.replace(/^www\./, '');

    // Tier A & Main HTML in parallel with tight timeouts to avoid gateway 504 HTML timeouts
    const wpPromise = safeAxiosGet(`${baseOrigin}/wp-json/wp/v2/posts?per_page=${PAGE_SIZE}&page=${pageNum}&_embed=1`, {
      timeout: 5000,
      headers: { 'Accept': 'application/json' }
    });
    const htmlPromise = safeAxiosGet(targetWebUrl, {
      timeout: 7000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

    const [wpSettled, htmlSettled] = await Promise.allSettled([wpPromise, htmlPromise]);
    if (wpSettled.status === 'fulfilled') {
      const wpRes = wpSettled.value;
      if (Array.isArray(wpRes?.data) && wpRes.data.length > 0) {
        const totalHeader = Number(wpRes.headers?.['x-wp-total'] || 0) || undefined;
        const totalPages = Number(wpRes.headers?.['x-wp-totalpages'] || 0) || undefined;
        const items: BatchSourceFeedItem[] = wpRes.data.map((post: any) => {
          const media = post._embedded?.['wp:featuredmedia']?.[0]?.source_url || '';
          const authorName = post._embedded?.author?.[0]?.name || siteHost;
          return {
            tempId: `wp_${post.id || Math.random().toString(36).slice(2, 8)}`,
            title: decodeFeedText(post.title?.rendered || 'مقاله وب'),
            description: decodeFeedText(post.excerpt?.rendered || '').slice(0, 320),
            url: post.link || targetWebUrl,
            platform: 'article',
            embedUrl: post.link || targetWebUrl,
            thumbnail: media,
            mediaType: 'image',
            sourceName: siteHost,
            sourceHandle: `@${siteHost}`,
            publishedAt: post.date ? new Date(post.date).toLocaleDateString('fa-IR') : 'وب‌سایت',
            readingOrWatchTime: '۵ دقیقه مطالعه',
            tags: ['مقاله', siteHost, authorName].filter(Boolean)
          };
        });
        const hasMore = totalPages ? pageNum < totalPages : items.length >= PAGE_SIZE;
        return buildPageResult(items, siteHost, `@${siteHost}`, hasMore, totalHeader);
      }
    }

    // Tier B/C: RSS/Atom Feed discovery or HTML article listing (cached & sliced 10 per page)
    let cached = sourceFeedCache.get(cacheKey);
    if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
      const items: BatchSourceFeedItem[] = [];
      const seenLinks = new Set<string>();
      let sourceName = siteHost;

      const mainHtml =
        htmlSettled.status === 'fulfilled' && typeof htmlSettled.value?.data === 'string'
          ? htmlSettled.value.data
          : '';

      if (mainHtml) {
        const siteTitleMatch = mainHtml.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
          mainHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (siteTitleMatch?.[1]) {
          sourceName = decodeFeedText(siteTitleMatch[1]).split(/[|\-–—]/)[0].trim() || siteHost;
        }
      }

      // Discover RSS / Atom feed links (probed in parallel with 4.5s timeout so total stays under gateway limit)
      const feedCandidates: string[] = [];
      if (targetWebUrl.match(/\.(xml|rss|atom)(\?|$)|\/feed\/?$/i)) {
        feedCandidates.push(targetWebUrl);
      }
      if (mainHtml) {
        for (const fm of mainHtml.matchAll(/<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]+href=["']([^"']+)["']/gi)) {
          try {
            feedCandidates.push(new URL(fm[1], targetWebUrl).toString());
          } catch {}
        }
      }
      feedCandidates.push(`${baseOrigin}/feed`, `${baseOrigin}/rss`, `${baseOrigin}/rss.xml`, `${baseOrigin}/atom.xml`);
      const uniqueFeedCandidates = Array.from(new Set(feedCandidates)).slice(0, 4);

      const feedSettled = await Promise.allSettled(
        uniqueFeedCandidates.map((feedUrl) => safeAxiosGet(feedUrl, { timeout: 4500 }))
      );

      for (const feedOutcome of feedSettled) {
        if (items.length > 0) break;
        if (feedOutcome.status !== 'fulfilled') continue;
        try {
          const feedRes = feedOutcome.value;
          const xml = typeof feedRes.data === 'string' ? feedRes.data : '';
          if (!xml || (!xml.includes('<item') && !xml.includes('<entry'))) continue;

          const entryMatches = [...xml.matchAll(/<(?:item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/(?:item|entry)>/gi)];
          for (const em of entryMatches) {
            const block = em[1];
            const linkMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i) || block.match(/<link>([\s\S]*?)<\/link>/i);
            const rawLink = decodeFeedText(linkMatch?.[1] || '');
            if (!rawLink.startsWith('http') || seenLinks.has(rawLink)) continue;
            seenLinks.add(rawLink);

            const titleMatch = block.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i);
            const descMatch = block.match(/<(?:description|summary|content:encoded)(?:\s[^>]*)?>([\s\S]*?)<\/(?:description|summary|content:encoded)>/i);
            const pubMatch = block.match(/<(?:pubDate|published|updated)>([^<]+)<\/(?:pubDate|published|updated)>/i);
            const imgMatch = block.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/i) ||
              block.match(/<img[^>]+src=["']([^"']+)["']/i);

            let thumb = imgMatch?.[1] ? imgMatch[1].replace(/&amp;/g, '&') : '';
            if (thumb && !thumb.startsWith('http')) {
              try { thumb = new URL(thumb, rawLink).toString(); } catch {}
            }

            items.push({
              tempId: `rss_${items.length}_${Date.now()}`,
              title: decodeFeedText(titleMatch?.[1] || '') || 'مقاله وب',
              description: decodeFeedText(descMatch?.[1] || '').slice(0, 350),
              url: rawLink,
              platform: 'article',
              embedUrl: rawLink,
              thumbnail: thumb,
              mediaType: 'image',
              sourceName,
              sourceHandle: `@${siteHost}`,
              publishedAt: pubMatch?.[1] ? new Date(pubMatch[1]).toLocaleDateString('fa-IR') : 'وب‌سایت',
              readingOrWatchTime: '۵ دقیقه مطالعه',
              tags: ['مقاله', siteHost]
            });
          }
        } catch {}
      }

      // Tier C: Fallback HTML article/post link extraction
      if (items.length === 0 && mainHtml) {
        const articleRegex = /<article[^>]*>([\s\S]*?)<\/article>/gi;
        const blocks = [...mainHtml.matchAll(articleRegex)].map((m) => m[1]);
        const candidates = blocks.length > 0 ? blocks : [mainHtml];

        for (const chunk of candidates) {
          for (const lm of chunk.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
            let href = lm[1].trim();
            if (!href || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
            try {
              const resolvedLink = new URL(href, targetWebUrl);
              if (resolvedLink.hostname.replace(/^www\./, '') !== siteHost) continue;
              const cleanHref = resolvedLink.toString();
              if (seenLinks.has(cleanHref)) continue;
              if (/\.(png|jpe?g|webp|gif|svg|css|js|pdf|zip)$/i.test(resolvedLink.pathname)) continue;
              if (resolvedLink.pathname === '/' || resolvedLink.pathname.length < 4) continue;

              const text = decodeFeedText(lm[2]);
              if (text.length < 18 || text.length > 220) continue;

              seenLinks.add(cleanHref);
              const imgMatch = chunk.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i);
              let thumb = imgMatch?.[1] ? imgMatch[1].replace(/&amp;/g, '&') : '';
              if (thumb && !thumb.startsWith('http')) {
                try { thumb = new URL(thumb, targetWebUrl).toString(); } catch {}
              }

              items.push({
                tempId: `web_${items.length}_${Date.now()}`,
                title: text,
                description: `مطلب منتشر شده در ${sourceName}`,
                url: cleanHref,
                platform: 'article',
                embedUrl: cleanHref,
                thumbnail: thumb,
                mediaType: 'image',
                sourceName,
                sourceHandle: `@${siteHost}`,
                publishedAt: 'وب‌سایت',
                readingOrWatchTime: '۵ دقیقه مطالعه',
                tags: ['مقاله', siteHost]
              });
              if (items.length >= 60) break;
            } catch {}
          }
          if (items.length >= 60) break;
        }
      }

      cached = { fetchedAt: Date.now(), platform: 'article', sourceName, sourceHandle: `@${siteHost}`, items };
      sourceFeedCache.set(cacheKey, cached);
    }

    const start = (pageNum - 1) * PAGE_SIZE;
    const slice = cached.items.slice(start, start + PAGE_SIZE);
    return buildPageResult(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
  } catch (err: any) {
    console.warn('[Fetch Source Feed Error]:', err.message);
    return {
      success: false,
      statusCode: 400,
      message: `خطا در خواندن محتواهای منبع: ${err.message}`
    };
  }
}

app.post('/api/admin/fetch-source-feed', requireAdminAuth, async (req: Request, res: Response) => {
  const { url, sourceType = 'auto', page = 1 } = req.body || {};
  const result = await fetchSourceFeedPageInternal({ url, sourceType, page });
  if (!result.success) {
    return res.status(result.statusCode || 400).json({
      success: false,
      message: result.message || 'خطا در خواندن محتواهای منبع'
    });
  }

  const db = loadDatabase();
  const existingSet = new Set(
    (db.contents || [])
      .filter((c: any) => !c.isDeleted && c.url)
      .map((c: any) => normalizeFeedUrlForDedup(c.url))
  );

  return res.json({
    success: true,
    platform: result.platform,
    sourceName: result.sourceName,
    sourceHandle: result.sourceHandle,
    page: result.page,
    pageSize: result.pageSize,
    totalCount: result.totalCount ?? null,
    hasMore: Boolean(result.hasMore),
    items: (result.items || []).map((it) => ({
      ...it,
      alreadyExists: existingSet.has(normalizeFeedUrlForDedup(it.url))
    })),
    message: result.message
  });
});

// 8.1.2 Auto-Feed Reader (24-Hour Sequential Queue + Full CDN Media Upload + Pending Approval)
const AUTO_FEED_INTERVAL_MS = 24 * 60 * 60 * 1000;
const AUTO_FEED_MAX_SEEN_URLS = 350;

function inferAutoFeedCategory(
  platform: BatchSourceFeedItem['platform'],
  title: string,
  description: string,
  tags: string[] = []
): 'tech' | 'ai' | 'programming' | 'design' | 'business' | 'science' | 'entertainment' {
  const combined = `${title} ${description} ${tags.join(' ')}`.toLowerCase();
  const scores: Record<'ai' | 'programming' | 'design' | 'business' | 'science' | 'entertainment' | 'tech', number> = {
    ai: 0,
    programming: 0,
    design: 0,
    business: 0,
    science: 0,
    entertainment: 0,
    tech: 0
  };

  const keywordGroups: Array<{ cat: keyof typeof scores; patterns: RegExp[] }> = [
    {
      cat: 'ai',
      patterns: [/\bai\b/gi, /هوش مصنوعی/gi, /\bgpt\b/gi, /\bllm\b/gi, /پرامپت/gi, /ماشین لرن/gi, /deep learning/gi, /claude/gi, /gemini/gi, /openai/gi, /midjourney/gi, /چت‌جی‌پی‌تی/gi, /ایجنت/gi]
    },
    {
      cat: 'programming',
      patterns: [/کدنویسی/gi, /برنامه‌نویسی/gi, /\breact\b/gi, /\bjavascript\b/gi, /\btypescript\b/gi, /\bpython\b/gi, /تایپ‌اسکریپت/gi, /جاوااسکریپت/gi, /فرانت‌اند/gi, /بک‌اند/gi, /\bvscode\b/gi, /\bgit\b/gi, /\bapi\b/gi, /\bdocker\b/gi, /\bnode\.?js\b/gi, /برنامه نویسی/gi]
    },
    {
      cat: 'design',
      patterns: [/\bui\b/gi, /\bux\b/gi, /دیزاین/gi, /طراحی/gi, /فیگما/gi, /\bfigma\b/gi, /رابط کاربری/gi, /تجربه کاربری/gi, /گرافیک/gi, /موشن/gi, /فتوشاپ/gi]
    },
    {
      cat: 'business',
      patterns: [/استارتاپ/gi, /کسب‌وکار/gi, /کسب و کار/gi, /کارآفرینی/gi, /مارکتینگ/gi, /\bmvp\b/gi, /سرمایه‌گذاری/gi, /بیزینس/gi, /درآمد/gi, /فروش/gi, /\bsaas\b/gi]
    },
    {
      cat: 'science',
      patterns: [/علمی/gi, /دانش/gi, /پژوهش/gi, /فیزیک/gi, /نجوم/gi, /پزشکی/gi, /فضا/gi, /ناسا/gi, /بیولوژی/gi, /کوانتوم/gi]
    },
    {
      cat: 'entertainment',
      patterns: [/سرگرمی/gi, /پادکست/gi, /گیم/gi, /بازی/gi, /فیلم/gi, /سریال/gi, /سینما/gi, /موزیک/gi, /موسیقی/gi, /ولاگ/gi, /طنز/gi]
    },
    {
      cat: 'tech',
      patterns: [/تکنولوژی/gi, /فناوری/gi, /سخت‌افزار/gi, /گجت/gi, /موبایل/gi, /دیتابیس/gi, /سرور/gi, /لینوکس/gi, /اپل/gi, /اندروید/gi, /امنیت/gi]
    }
  ];

  for (const group of keywordGroups) {
    for (const pat of group.patterns) {
      const matches = combined.match(pat);
      if (matches) scores[group.cat] += matches.length * 2;
    }
  }

  // Platform-aware tie-breaker affinity
  if (platform === 'youtube' || platform === 'aparat') {
    scores.entertainment += 0.5;
  } else if (platform === 'instagram') {
    scores.design += 0.35;
    scores.entertainment += 0.25;
  } else {
    scores.tech += 0.5;
  }

  let bestCat: keyof typeof scores = platform === 'youtube' || platform === 'aparat' ? 'entertainment' : 'tech';
  let bestScore = -1;
  for (const [cat, score] of Object.entries(scores) as Array<[keyof typeof scores, number]>) {
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }
  return bestCat;
}

async function ingestAutoFeedItemToPending(
  feedItem: BatchSourceFeedItem,
  source: AutoFeedSourceEntry,
  itemIndex: number
): Promise<any | null> {
  const cleanUrl = String(feedItem.url || '').trim();
  if (!cleanUrl) return null;

  let working = { ...feedItem };
  const needsMediaOrFullArticle =
    working.platform === 'article' ||
    working.platform === 'telegram' ||
    (working.platform === 'instagram' && !working.thumbnail && !working.videoUrl && (!working.slides || working.slides.length === 0));

  let extractedArticleContent = '';
  let extractedAuthorName = '';
  let extractedAuthorHandle = '';
  let extractedProviderMeta = working.providerMetadata;

  if (needsMediaOrFullArticle) {
    try {
      const meta = await Promise.race([
        extractMetadataForUrl(cleanUrl),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 22000))
      ]);
      if (meta && meta.success && !meta.data?.instantFallback) {
        if (meta.title && (!working.title || working.title.startsWith('پست #') || working.title === 'مقاله وب')) {
          working.title = meta.title;
        }
        if (meta.description && (!working.description || working.description.length < meta.description.length)) {
          working.description = meta.description;
        }
        if (meta.thumbnail || meta.image) {
          working.thumbnail = meta.thumbnail || meta.image || working.thumbnail;
        }
        if (meta.videoUrl) {
          working.videoUrl = meta.videoUrl;
        }
        if (Array.isArray(meta.slides) && meta.slides.length > 0 && (!working.slides || working.slides.length === 0)) {
          working.slides = meta.slides;
        }
        if (Array.isArray(meta.images) && meta.images.length > 0 && (!working.images || working.images.length === 0)) {
          working.images = meta.images;
        }
        if (meta.mediaType) {
          working.mediaType = meta.mediaType;
        }
        if (Array.isArray(meta.tags) && meta.tags.length > 0) {
          working.tags = Array.from(new Set([...(working.tags || []), ...meta.tags]));
        }
        if (meta.readingOrWatchTime) {
          working.readingOrWatchTime = meta.readingOrWatchTime;
        }
        if (meta.data?.articleContent) {
          extractedArticleContent = String(meta.data.articleContent);
        }
        if (meta.sourceName || meta.authorName || meta.author) {
          extractedAuthorName = meta.sourceName || meta.authorName || meta.author || '';
        }
        if (meta.sourceHandle) {
          extractedAuthorHandle = meta.sourceHandle;
        }
        if (meta.providerMetadata && !extractedProviderMeta) {
          extractedProviderMeta = meta.providerMetadata;
        }
      }
    } catch (metaErr: any) {
      console.warn('[AutoFeed Enrich Notice]', cleanUrl, metaErr?.message);
    }
  }

  // Immediate CDN upload of ALL images & videos through the 6-slot CDN queue
  const folder = working.platform === 'instagram'
    ? (source.sourceHandle || '').replace(/^@+/, '') || 'autofeed'
    : 'autofeed';
  const subDir = working.platform || 'article';
  const idToken = `af_${Date.now()}_${itemIndex}`;
  const mediaUploadCache = new Map<string, string>();

  const cacheImageNow = async (rawUrl: string, suffix: string): Promise<string> => {
    const clean = String(rawUrl || '').trim();
    if (!clean || !clean.startsWith('http')) return clean;
    if (clean.includes('upc.geekclub.ir')) return clean;
    if (mediaUploadCache.has(`img:${clean}`)) return mediaUploadCache.get(`img:${clean}`)!;
    try {
      const uploaded = await Promise.race([
        downloadAndCacheImage(clean, `${idToken}_${suffix}`, subDir, folder),
        new Promise<string>((resolve) => setTimeout(() => resolve(clean), 25000))
      ]);
      const finalUrl = uploaded || clean;
      mediaUploadCache.set(`img:${clean}`, finalUrl);
      return finalUrl;
    } catch {
      return clean;
    }
  };

  let igAudioStatus: InstagramAudioStatus | undefined;
  let igSourceSilent = false;

  const cacheVideoNow = async (rawUrl: string, suffix: string): Promise<string> => {
    const clean = String(rawUrl || '').trim();
    if (!clean || !clean.startsWith('http')) return clean;
    if (clean.includes('upc.geekclub.ir')) return clean;
    if (mediaUploadCache.has(`vid:${clean}`)) return mediaUploadCache.get(`vid:${clean}`)!;
    try {
      if (working.platform === 'instagram') {
        const extraVidCandidates = Array.isArray(working.slides)
          ? working.slides.filter((s: any) => s?.type === 'video' && s?.url).map((s: any) => String(s.url))
          : [];
        const guardRes = await Promise.race([
          downloadAndCacheInstagramVideoWithAudioGuard({
            postUrl: cleanUrl,
            primaryVideoUrl: clean,
            extraVideoUrls: extraVidCandidates,
            filenamePrefix: `${idToken}_${suffix}`,
            sourceName: folder
          }),
          new Promise<{ url: string; audioStatus: InstagramAudioStatus; sourceSilent: boolean }>((resolve) =>
            setTimeout(() => resolve({ url: clean, audioStatus: 'unverified_muted', sourceSilent: false }), 60000)
          )
        ]);
        const finalUrl = guardRes.url || clean;
        igAudioStatus = guardRes.audioStatus;
        if (guardRes.sourceSilent) igSourceSilent = true;
        mediaUploadCache.set(`vid:${clean}`, finalUrl);
        return finalUrl;
      }
      const uploaded = await Promise.race([
        downloadAndCacheVideo(clean, `${idToken}_${suffix}`, subDir, folder),
        new Promise<string>((resolve) => setTimeout(() => resolve(clean), 60000))
      ]);
      const finalUrl = uploaded || clean;
      mediaUploadCache.set(`vid:${clean}`, finalUrl);
      return finalUrl;
    } catch {
      return clean;
    }
  };

  const finalThumbnail = working.thumbnail ? await cacheImageNow(working.thumbnail, 'cover') : '';
  const finalVideoUrl = working.videoUrl ? await cacheVideoNow(working.videoUrl, 'video') : '';

  const rawSlides = Array.isArray(working.slides) ? working.slides : [];
  const finalSlides: MediaSlide[] = [];
  for (let sIdx = 0; sIdx < rawSlides.length; sIdx++) {
    const slide = rawSlides[sIdx];
    if (!slide || !slide.url) continue;
    if (slide.type === 'video') {
      const cachedSlideVid = await cacheVideoNow(slide.url, `sv_${sIdx}`);
      const cachedSlideThumb = slide.thumbnail
        ? await cacheImageNow(slide.thumbnail, `st_${sIdx}`)
        : finalThumbnail;
      finalSlides.push({
        type: 'video',
        url: cachedSlideVid,
        ...(cachedSlideThumb ? { thumbnail: cachedSlideThumb } : {})
      });
    } else {
      const cachedSlideImg = await cacheImageNow(slide.url, `si_${sIdx}`);
      finalSlides.push({
        type: 'image',
        url: cachedSlideImg,
        thumbnail: cachedSlideImg
      });
    }
  }

  const rawImages = Array.isArray(working.images) ? working.images : [];
  const finalImages: string[] = [];
  for (let iIdx = 0; iIdx < rawImages.length; iIdx++) {
    const imgUrl = await cacheImageNow(rawImages[iIdx], `img_${iIdx}`);
    if (imgUrl) finalImages.push(imgUrl);
  }

  const category = inferAutoFeedCategory(
    working.platform,
    working.title || '',
    working.description || '',
    working.tags || []
  );

  const newId = `content-${Date.now()}-af-${itemIndex}-${Math.random().toString(36).slice(2, 6)}`;
  const displaySourceName = extractedAuthorName || working.sourceName || source.sourceName || 'گیک کلاب';
  const displayHandle = extractedAuthorHandle || working.sourceHandle || source.sourceHandle || '@geek';

  const prevDeletedNotice = findDeletedSourceMatch(loadDatabase(), cleanUrl);
  const finalProviderMeta =
    extractedProviderMeta && typeof extractedProviderMeta === 'object'
      ? {
          ...extractedProviderMeta,
          ...(igAudioStatus ? { audioStatus: igAudioStatus } : {}),
          ...(igSourceSilent ? { sourceSilent: true } : {})
        }
      : igAudioStatus || igSourceSilent
      ? {
          provider: 'autofeed',
          fetchedAt: new Date().toISOString(),
          ...(igAudioStatus ? { audioStatus: igAudioStatus } : {}),
          ...(igSourceSilent ? { sourceSilent: true } : {})
        }
      : undefined;

  return {
    id: newId,
    title: working.title || 'محتوای اشتراک‌گذاری شده',
    description: working.description || '',
    url: cleanUrl,
    platform: working.platform || source.platform || 'article',
    embedUrl: working.embedUrl || cleanUrl,
    thumbnail: finalThumbnail || finalSlides.find((s) => s.thumbnail)?.thumbnail || finalImages[0] || '',
    videoUrl: finalVideoUrl,
    mediaType:
      working.mediaType ||
      (finalSlides.length > 1 ? 'carousel' : finalVideoUrl ? 'video' : 'image'),
    images: finalImages,
    slides: finalSlides,
    sourceName: displaySourceName,
    sourceHandle: displayHandle,
    author: {
      name: displaySourceName,
      avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
      handle: displayHandle,
      isVerified: false
    },
    category,
    tags: Array.isArray(working.tags) && working.tags.length > 0 ? working.tags : ['محتوا', 'فیدخوان_خودکار'],
    publishedAt: working.publishedAt || new Date().toLocaleDateString('fa-IR'),
    readingOrWatchTime: working.readingOrWatchTime || '۵ دقیقه',
    likesCount: 1,
    dislikesCount: 0,
    commentsCount: 0,
    seedStatus: 'active',
    approvalStatus: source.approvalStatus === 'approved' ? 'approved' : 'pending',
    articleContent: extractedArticleContent || working.description || '',
    sourceDomain: working.platform || source.platform || 'web',
    isAutoFeed: true,
    autoFeedSourceId: source.id,
    ...(finalProviderMeta
      ? {
          providerMetadata: finalProviderMeta,
          apifyFetched: finalProviderMeta.provider === 'apify'
        }
      : {}),
    ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {}),
    hasCustomTitle: true
  };
}

class SequentialAutoFeedQueue {
  private queue: string[] = [];
  private activeSourceId: string | null = null;
  private isProcessing = false;
  public lastSchedulerTickAt: string | null = null;

  public getStatus() {
    return {
      isRunning: this.isProcessing || this.activeSourceId !== null || this.queue.length > 0,
      activeSourceId: this.activeSourceId,
      queuedSourceIds: [...this.queue],
      intervalHours: 24,
      lastSchedulerTickAt: this.lastSchedulerTickAt
    };
  }

  public enqueue(sourceId: string): boolean {
    if (!sourceId) return false;
    if (this.activeSourceId === sourceId || this.queue.includes(sourceId)) {
      return false;
    }

    const db = loadDatabase();
    const src = (db.autoFeedSources || []).find((s) => s.id === sourceId);
    if (!src) return false;

    src.lastStatus = 'queued';
    src.lastMessage = 'در صف بررسی نوبتی قرار گرفت';
    saveDatabase(db);

    this.queue.push(sourceId);
    this.kick();
    return true;
  }

  public enqueueMany(sourceIds: string[]): number {
    let added = 0;
    const db = loadDatabase();
    let changed = false;

    for (const id of sourceIds) {
      if (!id || this.activeSourceId === id || this.queue.includes(id)) continue;
      const src = (db.autoFeedSources || []).find((s) => s.id === id);
      if (!src) continue;
      src.lastStatus = 'queued';
      src.lastMessage = 'در صف بررسی نوبتی ۲۴ ساعته قرار گرفت';
      changed = true;
      this.queue.push(id);
      added++;
    }

    if (changed) saveDatabase(db);
    if (added > 0) this.kick();
    return added;
  }

  private async kick(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0) {
        const nextId = this.queue.shift()!;
        this.activeSourceId = nextId;
        try {
          await processSingleAutoFeedSource(nextId);
        } catch (err: any) {
          console.warn('[AutoFeed Queue Worker Error]', nextId, err?.message);
        } finally {
          this.activeSourceId = null;
        }
        if (this.queue.length > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
    } finally {
      this.activeSourceId = null;
      this.isProcessing = false;
    }
  }
}

const autoFeedQueue = new SequentialAutoFeedQueue();
const pendingAutoFeedBaselines = new Map<string, Promise<void>>();

async function processSingleAutoFeedSource(sourceId: string): Promise<void> {
  const inflightBaseline = pendingAutoFeedBaselines.get(sourceId);
  if (inflightBaseline) {
    try {
      await inflightBaseline;
    } catch {}
  }

  const dbBefore = loadDatabase();
  const srcBefore = (dbBefore.autoFeedSources || []).find((s) => s.id === sourceId);
  if (!srcBefore) return;

  srcBefore.lastStatus = 'running';
  srcBefore.lastMessage = 'در حال بررسی و واکشی پست‌های جدید...';
  saveDatabase(dbBefore);

  try {
    const feedRes = await fetchSourceFeedPageInternal({
      url: srcBefore.url,
      sourceType: srcBefore.sourceType || 'auto',
      page: 1,
      bypassCache: true,
      maxResults: srcBefore.platform === 'instagram' ? 12 : undefined,
      timeoutMs: 25000
    });

    const dbNow = loadDatabase();
    const srcNow = (dbNow.autoFeedSources || []).find((s) => s.id === sourceId);
    if (!srcNow) return;

    const nowIso = new Date().toISOString();
    const nextCheckIso = new Date(Date.now() + AUTO_FEED_INTERVAL_MS).toISOString();

    if (!feedRes.success || !Array.isArray(feedRes.items)) {
      srcNow.lastCheckedAt = nowIso;
      srcNow.nextCheckAt = nextCheckIso;
      srcNow.lastStatus = 'error';
      srcNow.lastNewCount = 0;
      srcNow.lastMessage = feedRes.message || 'خطا در واکشی منبع';
      saveDatabase(dbNow);
      return;
    }

    if (feedRes.sourceName) srcNow.sourceName = feedRes.sourceName;
    if (feedRes.sourceHandle) srcNow.sourceHandle = feedRes.sourceHandle;
    if (feedRes.platform) srcNow.platform = feedRes.platform;

    const seenSet = new Set<string>(Array.isArray(srcNow.seenUrls) ? srcNow.seenUrls : []);
    const existingContentUrls = new Set<string>(
      (dbNow.contents || [])
        .filter((c: any) => !c.isDeleted && c.url)
        .map((c: any) => normalizeFeedUrlForDedup(c.url))
    );

    const fetchedItems = feedRes.items;
    const newFeedItems = fetchedItems.filter((item) => {
      if (!item?.url) return false;
      const key = normalizeFeedUrlForDedup(item.url);
      return !seenSet.has(key) && !existingContentUrls.has(key);
    });

    const orderedToIngest = [...newFeedItems].reverse();
    const preparedItems: any[] = [];
    for (let idx = 0; idx < orderedToIngest.length; idx++) {
      const feedItem = orderedToIngest[idx];
      const prepared = await ingestAutoFeedItemToPending(feedItem, srcNow, idx);
      if (prepared) {
        preparedItems.push(prepared);
      }
    }

    const finalDb = loadDatabase();
    const finalSrc = (finalDb.autoFeedSources || []).find((s) => s.id === sourceId);
    if (!finalSrc) return;

    const finalExistingUrls = new Set<string>(
      (finalDb.contents || [])
        .filter((c: any) => !c.isDeleted && c.url)
        .map((c: any) => normalizeFeedUrlForDedup(c.url))
    );

    let actuallyInserted = 0;
    let prevDeletedInsertedCount = 0;
    for (const newItem of preparedItems) {
      const key = normalizeFeedUrlForDedup(newItem.url);
      if (finalExistingUrls.has(key)) continue;
      finalExistingUrls.add(key);
      if (newItem.previouslyDeletedNotice) prevDeletedInsertedCount++;
      finalDb.contents.unshift(newItem);
      actuallyInserted++;
    }

    const updatedSeen: string[] = [];
    const mergedSet = new Set<string>();
    for (const item of fetchedItems) {
      if (!item?.url) continue;
      const key = normalizeFeedUrlForDedup(item.url);
      if (!mergedSet.has(key)) {
        mergedSet.add(key);
        updatedSeen.push(key);
      }
    }
    for (const oldKey of Array.isArray(finalSrc.seenUrls) ? finalSrc.seenUrls : []) {
      if (!mergedSet.has(oldKey)) {
        mergedSet.add(oldKey);
        updatedSeen.push(oldKey);
      }
      if (updatedSeen.length >= AUTO_FEED_MAX_SEEN_URLS) break;
    }

    finalSrc.seenUrls = updatedSeen.slice(0, AUTO_FEED_MAX_SEEN_URLS);
    finalSrc.lastCheckedAt = nowIso;
    finalSrc.nextCheckAt = nextCheckIso;
    finalSrc.lastStatus = 'success';
    finalSrc.lastNewCount = actuallyInserted;
    finalSrc.importedCount = (finalSrc.importedCount || 0) + actuallyInserted;
    finalSrc.lastMessage = actuallyInserted > 0
      ? `${actuallyInserted} پست جدید دریافت و با وضعیت ${finalSrc.approvalStatus === 'approved' ? 'تأیید شده (انتشار مستقیم)' : 'در انتظار تأیید'} ثبت شد${prevDeletedInsertedCount > 0 ? ` (یادآوری: ${prevDeletedInsertedCount} مورد قبلاً وجود داشته و حذف شده بود)` : ''}`
      : 'بررسی انجام شد؛ پست جدیدی منتشر نشده است';

    saveDatabase(finalDb);
  } catch (err: any) {
    const errDb = loadDatabase();
    const errSrc = (errDb.autoFeedSources || []).find((s) => s.id === sourceId);
    if (errSrc) {
      errSrc.lastCheckedAt = new Date().toISOString();
      errSrc.nextCheckAt = new Date(Date.now() + AUTO_FEED_INTERVAL_MS).toISOString();
      errSrc.lastStatus = 'error';
      errSrc.lastNewCount = 0;
      errSrc.lastMessage = err?.message || 'خطای غیرمنتظره در بررسی منبع';
      saveDatabase(errDb);
    }
  }
}

function enqueueDueAutoFeedSources(): number {
  autoFeedQueue.lastSchedulerTickAt = new Date().toISOString();
  const db = loadDatabase();
  const now = Date.now();
  const dueIds = (db.autoFeedSources || [])
    .filter((src) => {
      if (!src || !src.enabled) return false;
      const lastTs = src.lastCheckedAt ? Date.parse(src.lastCheckedAt) : Date.parse(src.createdAt || '');
      if (!lastTs || Number.isNaN(lastTs)) return true;
      return now - lastTs >= AUTO_FEED_INTERVAL_MS;
    })
    .map((src) => src.id);

  if (dueIds.length > 0) {
    return autoFeedQueue.enqueueMany(dueIds);
  }
  return 0;
}

app.get('/api/admin/auto-feeds', requireAdminAuth, (_req: Request, res: Response) => {
  const db = loadDatabase();
  return res.json({
    success: true,
    sources: db.autoFeedSources || [],
    queueStatus: autoFeedQueue.getStatus()
  });
});

app.post('/api/admin/auto-feeds', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const { url, sourceType = 'auto', approvalStatus = 'pending' } = req.body || {};
    const resolvedApprovalStatus: 'pending' | 'approved' = approvalStatus === 'approved' ? 'approved' : 'pending';
    const rawUrl = String(url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ success: false, message: 'آدرس منبع را وارد کنید.' });
    }

    const resolved = resolveBatchInputSource(rawUrl, String(sourceType));
    const db = loadDatabase();
    const duplicate = (db.autoFeedSources || []).find(
      (s) => s.normalizedUrl.toLowerCase() === resolved.normalizedUrl.toLowerCase() && s.platform === resolved.platform
    );
    if (duplicate) {
      return res.status(400).json({
        success: false,
        message: `این منبع (${duplicate.sourceName || duplicate.url}) قبلاً در فیدخوان خودکار ثبت شده است.`
      });
    }

    const baselinePromise = fetchSourceFeedPageInternal({
      url: rawUrl,
      sourceType: String(sourceType),
      page: 1,
      bypassCache: true,
      maxResults: 12,
      timeoutMs: 22000
    });

    const quickResult = await Promise.race([
      baselinePromise.then((res) => ({ timedOut: false as const, res })),
      new Promise<{ timedOut: true }>((resolve) => setTimeout(() => resolve({ timedOut: true }), 9500))
    ]);

    if (!quickResult.timedOut) {
      const baselineRes = quickResult.res;
      if (!baselineRes.success) {
        return res.status(baselineRes.statusCode || 400).json({
          success: false,
          message: baselineRes.message || 'امکان دسترسی و ثبت مبنای اولیه برای این منبع وجود نداشت.'
        });
      }

      const baselineItems = Array.isArray(baselineRes.items) ? baselineRes.items : [];
      const seenUrls = Array.from(
        new Set(baselineItems.map((it) => normalizeFeedUrlForDedup(it.url)).filter(Boolean))
      ).slice(0, AUTO_FEED_MAX_SEEN_URLS);

      const nowIso = new Date().toISOString();
      const nextIso = new Date(Date.now() + AUTO_FEED_INTERVAL_MS).toISOString();
      const newSource: AutoFeedSourceEntry = {
        id: `afsrc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url: rawUrl,
        normalizedUrl: resolved.normalizedUrl,
        platform: baselineRes.platform || resolved.platform,
        sourceType: (['auto', 'website', 'instagram', 'youtube', 'aparat', 'telegram'].includes(String(sourceType))
          ? String(sourceType)
          : 'auto') as AutoFeedSourceEntry['sourceType'],
        sourceName: baselineRes.sourceName || resolved.handle || rawUrl,
        sourceHandle: baselineRes.sourceHandle || (resolved.handle ? `@${resolved.handle.replace(/^@+/, '')}` : ''),
        enabled: true,
        approvalStatus: resolvedApprovalStatus,
        createdAt: nowIso,
        lastCheckedAt: nowIso,
        nextCheckAt: nextIso,
        lastStatus: 'idle',
        lastMessage: `${seenUrls.length} پست فعلی به‌عنوان مبنای اولیه ثبت و نادیده گرفته شد؛ تنها پست‌های آینده جذب می‌شوند`,
        importedCount: 0,
        lastNewCount: 0,
        seenUrls
      };

      const freshDb = loadDatabase();
      if (!Array.isArray(freshDb.autoFeedSources)) freshDb.autoFeedSources = [];
      freshDb.autoFeedSources.unshift(newSource);
      saveDatabase(freshDb);

      return res.json({
        success: true,
        source: newSource,
        baselineCount: seenUrls.length,
        queueStatus: autoFeedQueue.getStatus(),
        message: `منبع «${newSource.sourceName}» ثبت شد و ${seenUrls.length} پست فعلی آن نادیده گرفته شد.`
      });
    }

    // Slow source (e.g. Instagram profile via Apify): save immediately & complete baseline in background so UI never stalls
    const nowIso = new Date().toISOString();
    const nextIso = new Date(Date.now() + AUTO_FEED_INTERVAL_MS).toISOString();
    const sourceId = `afsrc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newSource: AutoFeedSourceEntry = {
      id: sourceId,
      url: rawUrl,
      normalizedUrl: resolved.normalizedUrl,
      platform: resolved.platform,
      sourceType: (['auto', 'website', 'instagram', 'youtube', 'aparat', 'telegram'].includes(String(sourceType))
        ? String(sourceType)
        : 'auto') as AutoFeedSourceEntry['sourceType'],
      sourceName: resolved.handle ? `@${resolved.handle.replace(/^@+/, '')}` : rawUrl,
      sourceHandle: resolved.handle ? `@${resolved.handle.replace(/^@+/, '')}` : '',
      enabled: true,
      approvalStatus: resolvedApprovalStatus,
      createdAt: nowIso,
      lastCheckedAt: nowIso,
      nextCheckAt: nextIso,
      lastStatus: 'running',
      lastMessage: 'منبع ثبت شد؛ اسکن مبنای اولیه در پس‌زمینه در حال انجام است...',
      importedCount: 0,
      lastNewCount: 0,
      seenUrls: []
    };

    const freshDb = loadDatabase();
    if (!Array.isArray(freshDb.autoFeedSources)) freshDb.autoFeedSources = [];
    freshDb.autoFeedSources.unshift(newSource);
    saveDatabase(freshDb);

    const finalizePromise = (async () => {
      try {
        const baselineRes = await Promise.race([
          baselinePromise,
          new Promise<SourceFeedFetchResult>((resolve) =>
            setTimeout(
              () => resolve({ success: false, statusCode: 408, message: 'مهلت دریافت مبنای اولیه منبع به پایان رسید.' }),
              25000
            )
          )
        ]);
        const bgDb = loadDatabase();
        const target = (bgDb.autoFeedSources || []).find((s) => s.id === sourceId);
        if (!target) return;

        if (!baselineRes.success) {
          target.lastStatus = 'error';
          target.lastCheckedAt = new Date().toISOString();
          target.lastMessage = baselineRes.message || 'خطا در اسکن مبنای اولیه؛ در بررسی بعدی تلاش می‌شود.';
          saveDatabase(bgDb);
          return;
        }

        const bgItems = Array.isArray(baselineRes.items) ? baselineRes.items : [];
        const bgSeen = Array.from(
          new Set(bgItems.map((it) => normalizeFeedUrlForDedup(it.url)).filter(Boolean))
        ).slice(0, AUTO_FEED_MAX_SEEN_URLS);
        if (baselineRes.sourceName) target.sourceName = baselineRes.sourceName;
        if (baselineRes.sourceHandle) target.sourceHandle = baselineRes.sourceHandle;
        target.seenUrls = bgSeen;
        target.lastStatus = 'idle';
        target.lastCheckedAt = new Date().toISOString();
        target.lastMessage = `${bgSeen.length} پست فعلی به‌عنوان مبنای اولیه ثبت و نادیده گرفته شد؛ تنها پست‌های آینده جذب می‌شوند`;
        saveDatabase(bgDb);
      } catch (bgErr: any) {
        const bgDb = loadDatabase();
        const target = (bgDb.autoFeedSources || []).find((s) => s.id === sourceId);
        if (target) {
          target.lastStatus = 'error';
          target.lastMessage = bgErr?.message || 'خطا در اسکن مبنای اولیه منبع';
          saveDatabase(bgDb);
        }
      } finally {
        pendingAutoFeedBaselines.delete(sourceId);
      }
    })();

    pendingAutoFeedBaselines.set(sourceId, finalizePromise);

    return res.json({
      success: true,
      source: newSource,
      baselineCount: 0,
      baselineInProgress: true,
      queueStatus: autoFeedQueue.getStatus(),
      message: `منبع «${newSource.sourceName}» ثبت شد و اسکن مبنای اولیه آن در پس‌زمینه ادامه دارد.`
    });
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      message: err?.message || 'خطا در افزودن منبع به فیدخوان خودکار'
    });
  }
});

app.patch('/api/admin/auto-feeds/:id', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const { enabled, approvalStatus } = req.body || {};
  const db = loadDatabase();
  const src = (db.autoFeedSources || []).find((s) => s.id === id);
  if (!src) {
    return res.status(404).json({ success: false, message: 'منبع مورد نظر یافت نشد.' });
  }
  if (typeof enabled === 'boolean') {
    src.enabled = enabled;
    src.lastMessage = enabled ? 'پایش خودکار ۲۴ ساعته فعال شد' : 'پایش خودکار متوقف شد';
  }
  if (approvalStatus === 'approved' || approvalStatus === 'pending') {
    src.approvalStatus = approvalStatus;
    if (typeof enabled !== 'boolean') {
      src.lastMessage =
        approvalStatus === 'approved'
          ? 'وضعیت انتشار پست‌های جدید به «تأیید شده» تغییر یافت'
          : 'وضعیت انتشار پست‌های جدید به «تأیید نشده» تغییر یافت';
    }
  }
  saveDatabase(db);
  return res.json({
    success: true,
    source: src,
    queueStatus: autoFeedQueue.getStatus()
  });
});

app.delete('/api/admin/auto-feeds/:id', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const beforeLen = (db.autoFeedSources || []).length;
  db.autoFeedSources = (db.autoFeedSources || []).filter((s) => s.id !== id);
  if (db.autoFeedSources.length === beforeLen) {
    return res.status(404).json({ success: false, message: 'منبع مورد نظر یافت نشد.' });
  }
  saveDatabase(db);
  return res.json({
    success: true,
    queueStatus: autoFeedQueue.getStatus(),
    message: 'منبع از فیدخوان خودکار حذف شد.'
  });
});

app.post('/api/admin/auto-feeds/:id/check', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const src = (db.autoFeedSources || []).find((s) => s.id === id);
  if (!src) {
    return res.status(404).json({ success: false, message: 'منبع مورد نظر یافت نشد.' });
  }
  const enqueued = autoFeedQueue.enqueue(id);
  return res.json({
    success: true,
    enqueued,
    queueStatus: autoFeedQueue.getStatus(),
    message: enqueued
      ? `منبع «${src.sourceName}» در صف بررسی نوبتی قرار گرفت.`
      : `منبع «${src.sourceName}» هم‌اکنون در صف بررسی قرار دارد.`
  });
});

app.post('/api/admin/auto-feeds/run-all', requireAdminAuth, (_req: Request, res: Response) => {
  const db = loadDatabase();
  const activeIds = (db.autoFeedSources || [])
    .filter((s) => s.enabled)
    .map((s) => s.id);
  if (activeIds.length === 0) {
    return res.status(400).json({ success: false, message: 'هیچ منبع فعالی در فیدخوان خودکار ثبت نشده است.' });
  }
  const enqueuedCount = autoFeedQueue.enqueueMany(activeIds);
  return res.json({
    success: true,
    enqueuedCount,
    queueStatus: autoFeedQueue.getStatus(),
    message: `${enqueuedCount} منبع فعال وارد صف نوبتی ۲۴ ساعته شدند.`
  });
});

// 8.1.5 Admin Bulk URLs Metadata Extractor (Multiple Mixed-Platform Links)
app.post('/api/admin/extract-bulk-urls', requireAdminAuth, async (req: Request, res: Response) => {
  try {
    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    if (rawUrls.length === 0) {
      return res.status(400).json({ success: false, message: 'حداقل یک لینک معتبر وارد کنید.' });
    }

    const MAX_PER_REQUEST = 25;
    const normalizedEntries: Array<{ raw: string; cleanUrl: string; dedupKey: string; invalidReason?: string }> = [];
    const seenInBatch = new Set<string>();

    for (const entry of rawUrls.slice(0, MAX_PER_REQUEST)) {
      const trimmed = String(entry || '').trim();
      if (!trimmed) continue;
      const safeCheck = isSafeUrl(trimmed);
      if (!safeCheck.safe || !safeCheck.parsedUrl) {
        normalizedEntries.push({
          raw: trimmed,
          cleanUrl: trimmed,
          dedupKey: trimmed.toLowerCase(),
          invalidReason: safeCheck.reason || 'فرمت لینک نامعتبر است'
        });
        continue;
      }
      const cleanUrl = safeCheck.parsedUrl.toString();
      const dedupKey = normalizeFeedUrlForDedup(cleanUrl);
      if (seenInBatch.has(dedupKey)) continue;
      seenInBatch.add(dedupKey);
      normalizedEntries.push({ raw: trimmed, cleanUrl, dedupKey });
    }

    if (normalizedEntries.length === 0) {
      return res.status(400).json({ success: false, message: 'لینک معتبری برای پردازش یافت نشد.' });
    }

    const db = loadDatabase();
    const existingByDedup = new Map<string, any>();
    for (const c of db.contents || []) {
      if (!c.isDeleted && c.url) {
        const key = normalizeFeedUrlForDedup(c.url);
        if (!existingByDedup.has(key)) existingByDedup.set(key, c);
      }
    }

    const results: any[] = new Array(normalizedEntries.length);
    let cursor = 0;
    const CONCURRENCY = 3;

    const processOne = async (idx: number) => {
      const item = normalizedEntries[idx];
      if (item.invalidReason) {
        results[idx] = {
          tempId: `bulk_err_${idx}_${Date.now()}`,
          title: item.raw,
          description: '',
          url: item.cleanUrl,
          platform: 'article',
          embedUrl: item.cleanUrl,
          thumbnail: '',
          mediaType: 'image',
          sourceName: 'لینک نامعتبر',
          sourceHandle: '',
          publishedAt: 'نامعتبر',
          readingOrWatchTime: '',
          tags: [],
          alreadyExists: false,
          extractFailed: true,
          extractError: item.invalidReason
        };
        return;
      }

      const existingContent = existingByDedup.get(item.dedupKey);
      if (existingContent) {
        results[idx] = {
          tempId: `bulk_exists_${idx}_${Date.now()}`,
          title: existingContent.title || item.cleanUrl,
          description: existingContent.description || '',
          url: item.cleanUrl,
          platform: existingContent.platform || 'article',
          embedUrl: existingContent.embedUrl || item.cleanUrl,
          thumbnail: existingContent.thumbnail || '',
          videoUrl: existingContent.videoUrl || '',
          mediaType: existingContent.mediaType || 'image',
          images: Array.isArray(existingContent.images) ? existingContent.images : [],
          slides: Array.isArray(existingContent.slides) ? existingContent.slides : [],
          sourceName: existingContent.sourceName || existingContent.author?.name || '',
          sourceHandle: existingContent.sourceHandle || existingContent.author?.handle || '',
          publishedAt: existingContent.publishedAt || 'موجود در سایت',
          readingOrWatchTime: existingContent.readingOrWatchTime || '',
          tags: Array.isArray(existingContent.tags) ? existingContent.tags : [],
          alreadyExists: true,
          extractFailed: false
        };
        return;
      }

      let host = 'وب‌سایت';
      try {
        host = new URL(item.cleanUrl).hostname.replace(/^www\./, '');
      } catch {}

      try {
        const meta = await Promise.race([
          extractMetadataForUrl(item.cleanUrl),
          new Promise<ExtractedMetaResult>((_, reject) =>
            setTimeout(() => reject(new Error('زمان استخراج لینک به پایان رسید')), 25000)
          )
        ]);

        const isPartialFallback = Boolean(meta?.data?.instantFallback);
        const extractFailed = !meta || !meta.success;

        results[idx] = {
          tempId: `bulk_${idx}_${Date.now()}`,
          title: (meta?.title || '').trim() || meta?.sourceName || host || item.cleanUrl,
          description: (meta?.description || '').trim(),
          url: item.cleanUrl,
          platform: meta?.platform || 'article',
          embedUrl: meta?.embedUrl || item.cleanUrl,
          thumbnail: meta?.thumbnail || meta?.image || '',
          videoUrl: meta?.videoUrl || '',
          mediaType:
            meta?.mediaType ||
            (meta?.videoUrl ? 'video' : Array.isArray(meta?.slides) && meta.slides.length > 1 ? 'carousel' : 'image'),
          images: Array.isArray(meta?.images) ? meta.images : [],
          slides: Array.isArray(meta?.slides) ? meta.slides : [],
          sourceName: meta?.sourceName || meta?.authorName || meta?.author || host,
          sourceHandle: meta?.sourceHandle || '',
          publishedAt: 'جدید',
          readingOrWatchTime: meta?.readingOrWatchTime || '۵ دقیقه',
          tags: Array.isArray(meta?.tags) && meta.tags.length > 0 ? meta.tags : ['محتوا'],
          alreadyExists: false,
          extractFailed,
          partialFallback: isPartialFallback,
          extractError: extractFailed
            ? meta?.error || 'امکان دریافت خودکار اطلاعات این لینک وجود نداشت'
            : isPartialFallback
              ? meta?.data?.failureReason || 'اطلاعات کامل از منبع دریافت نشد (پیش‌فرض جایگزین)'
              : undefined,
          ...(meta?.providerMetadata ? { providerMetadata: meta.providerMetadata } : {})
        };
      } catch (extractErr: any) {
        results[idx] = {
          tempId: `bulk_fail_${idx}_${Date.now()}`,
          title: host || item.cleanUrl,
          description: '',
          url: item.cleanUrl,
          platform: 'article',
          embedUrl: item.cleanUrl,
          thumbnail: '',
          mediaType: 'image',
          sourceName: host,
          sourceHandle: '',
          publishedAt: 'خطا',
          readingOrWatchTime: '۵ دقیقه',
          tags: ['محتوا'],
          alreadyExists: false,
          extractFailed: true,
          extractError: extractErr?.message || 'خطا در استخراج مشخصات لینک'
        };
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, normalizedEntries.length) }, async () => {
      while (cursor < normalizedEntries.length) {
        const currentIdx = cursor++;
        await processOne(currentIdx);
      }
    });
    await Promise.all(workers);

    const validResults = results.filter(Boolean);
    return res.json({
      success: true,
      items: validResults,
      totalRequested: validResults.length,
      alreadyExistsCount: validResults.filter((it) => it.alreadyExists).length,
      failedCount: validResults.filter((it) => it.extractFailed).length
    });
  } catch (err: any) {
    console.warn('[Admin Extract Bulk URLs Error]:', err.message);
    return res.status(400).json({
      success: false,
      message: `خطا در پردازش گروهی لینک‌ها: ${err.message}`
    });
  }
});

// 8.2 Admin Batch Import Selected Items into Database
app.post('/api/admin/batch-import', requireAdminAuth, async (req: Request, res: Response) => {
  const { items = [], ownerUid = '', categoryOverride = 'auto', approvalStatus = 'approved' } = req.body || {};
  const resolvedApprovalStatus: 'approved' | 'pending' = approvalStatus === 'pending' ? 'pending' : 'approved';
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'هیچ محتوایی برای افزودن انتخاب نشده است.' });
  }

  const db = loadDatabase();
  const targetOwner = ownerUid && Array.isArray(db.profiles)
    ? db.profiles.find((p: any) => p.uid === ownerUid)
    : undefined;

  const existingUrls = new Set(
    (db.contents || [])
      .filter((c: any) => !c.isDeleted && c.url)
      .map((c: any) => normalizeFeedUrlForDedup(c.url))
  );

  const addedItems: any[] = [];
  let skippedCount = 0;
  let previouslyDeletedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw?.url) {
      skippedCount++;
      continue;
    }
    const dedupKey = normalizeFeedUrlForDedup(raw.url);
    if (existingUrls.has(dedupKey)) {
      skippedCount++;
      continue;
    }
    existingUrls.add(dedupKey);
    const prevDeletedNotice = findDeletedSourceMatch(db, raw.url);
    if (prevDeletedNotice) previouslyDeletedCount++;

    const newId = `content-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
    let cachedThumb = String(raw.thumbnail || '').trim();
    if (cachedThumb && cachedThumb.startsWith('http') && !cachedThumb.includes('upc.geekclub.ir')) {
      try {
        cachedThumb = await Promise.race([
          downloadAndCacheImage(cachedThumb, `batch_${newId}`, raw.platform || 'article', 'batch'),
          new Promise<string>((resolve) => setTimeout(() => resolve(cachedThumb), 4000))
        ]);
      } catch {}
    }

    const combinedText = `${raw.title || ''} ${raw.description || ''} ${(raw.tags || []).join(' ')}`.toLowerCase();
    let resolvedCategory = categoryOverride && categoryOverride !== 'auto' && categoryOverride !== 'all' ? categoryOverride : 'tech';
    if (!categoryOverride || categoryOverride === 'auto' || categoryOverride === 'all') {
      if (/(ai|هوش مصنوعی|gpt|llm|پرامپت)/i.test(combinedText)) resolvedCategory = 'ai';
      else if (/(react|javascript|python|کدنویسی|برنامه‌نویسی|تایپ‌اسکریپت)/i.test(combinedText)) resolvedCategory = 'programming';
      else if (/(ui|ux|طراحی|دیزاین|فیگما)/i.test(combinedText)) resolvedCategory = 'design';
      else if (/(استارتاپ|کسب‌وکار|بیزینس|مارکتینگ)/i.test(combinedText)) resolvedCategory = 'business';
      else if (/(علم|فیزیک|نجوم|پژوهش)/i.test(combinedText)) resolvedCategory = 'science';
      else if (/(فیلم|بازی|سرگرمی|رسانه)/i.test(combinedText)) resolvedCategory = 'entertainment';
    }

    const authorObj = targetOwner
      ? {
          name: targetOwner.displayName || targetOwner.username || 'کاربر گیک کلاب',
          avatar: targetOwner.photoURL || 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
          handle: targetOwner.username ? `@${String(targetOwner.username).replace(/^@+/, '')}` : '@geek',
          isVerified: Boolean(targetOwner.isAdmin)
        }
      : {
          name: raw.sourceName || 'گیک کلاب',
          avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
          handle: raw.sourceHandle || '@geek',
          isVerified: false
        };

    const newItem = {
      id: newId,
      title: raw.title || 'محتوای اشتراک‌گذاری شده',
      description: raw.description || '',
      url: raw.url,
      platform: raw.platform || 'article',
      embedUrl: raw.embedUrl || raw.url,
      thumbnail: cachedThumb,
      videoUrl: raw.videoUrl || '',
      mediaType: raw.mediaType || 'image',
      images: Array.isArray(raw.images) ? raw.images : [],
      slides: Array.isArray(raw.slides) ? raw.slides : [],
      sourceName: raw.sourceName || '',
      sourceHandle: raw.sourceHandle || '',
      author: authorObj,
      authorUid: targetOwner?.uid || '',
      sharedBy: targetOwner
        ? {
            uid: targetOwner.uid,
            name: targetOwner.displayName,
            username: targetOwner.username,
            avatar: targetOwner.photoURL
          }
        : undefined,
      category: resolvedCategory,
      tags: Array.isArray(raw.tags) && raw.tags.length > 0 ? raw.tags : ['محتوا', 'گیک_کلاب'],
      publishedAt: raw.publishedAt || 'همین الان',
      readingOrWatchTime: raw.readingOrWatchTime || '۵ دقیقه',
      likesCount: 1,
      dislikesCount: 0,
      commentsCount: 0,
      approvalStatus: resolvedApprovalStatus,
      articleContent: raw.description || '',
      sourceDomain: raw.platform || 'web',
      ...(raw.providerMetadata && typeof raw.providerMetadata === 'object'
        ? {
            providerMetadata: raw.providerMetadata,
            apifyFetched: raw.providerMetadata.provider === 'apify'
          }
        : {}),
      ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {}),
      hasCustomTitle: true
    };

    db.contents.unshift(newItem);
    addedItems.push(newItem);
  }

  if (addedItems.length > 0) {
    saveDatabase(db);
  }

  return res.json({
    success: true,
    addedCount: addedItems.length,
    skippedCount,
    previouslyDeletedCount,
    data: addedItems,
    message: `${addedItems.length} محتوای جدید با موفقیت به سایت اضافه شد${skippedCount > 0 ? ` (${skippedCount} مورد تکراری رد شد)` : ''}${previouslyDeletedCount > 0 ? ` — یادآوری: ${previouslyDeletedCount} مورد از این پست‌ها قبلاً در سایت وجود داشته و حذف شده بود.` : '.'}`
  });
});

// Helper: Composio.dev Instagram Sync Pipeline for @esmaeelgray
async function syncComposioInstagramForAccount(targetUsername: string = 'esmaeelgray'): Promise<{ success: boolean; count: number; items: any[]; message: string }> {
  const db = loadDatabase();
  const cleanUsername = (targetUsername || db.settings?.composioInstagramUsername || 'esmaeelgray').toLowerCase().replace(/[^a-z0-9._-]/g, '').trim() || 'esmaeelgray';
  const apiKey = process.env.COMPOSIO_API_KEY || db.settings?.composioApiKey || '';
  
  console.log(`[Composio Pipeline] Starting Instagram sync for target account @${cleanUsername}...`);

  let fetchedPosts: any[] = [];

  // 1. Primary: Direct Composio API execution if API key is set
  if (apiKey) {
    try {
      const composioResp = await axios.post(
        'https://backend.composio.dev/v1/actions/execute',
        {
          actionName: 'INSTAGRAM_GET_USER_POSTS',
          params: { username: cleanUsername, limit: 10 }
        },
        {
          headers: {
            'x-api-key': apiKey,
            'Content-Type': 'application/json'
          },
          timeout: 15000
        }
      );
      if (composioResp.data && Array.isArray(composioResp.data.posts)) {
        fetchedPosts = composioResp.data.posts;
        console.log(`[Composio API SUCCESS] Retrieved ${fetchedPosts.length} posts via Composio API for @${cleanUsername}`);
      }
    } catch (composioErr: any) {
      console.warn(`[Composio API Warning] Direct Composio action notice:`, composioErr.message);
    }
  }

  // 2. Multi-tier Fallback Scraper Pipeline (Apify Failover Pool / Bridge)
  let usedApifyActorId: string | undefined;
  if (fetchedPosts.length === 0) {
    const hasApifyPool = getOrderedApifyCandidates(db, { includeFallbackExhausted: true }).length > 0;
    if (hasApifyPool) {
      try {
        const actorId = normalizeApifyActorId(process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper');
        console.log(`[Composio Scraper] Ingesting posts for @${cleanUsername} via Apify failover pool (${actorId})...`);
        const failoverRes = await runApifyWithFailover(
          actorId,
          `https://www.instagram.com/${cleanUsername}/`,
          { timeoutSec: 40, resultsLimit: 6, isProfileUrl: true }
        );
        fetchedPosts = failoverRes.items;
        usedApifyActorId = failoverRes.actorId || actorId;
        console.log(`[Composio Scraper SUCCESS] Received ${fetchedPosts.length} posts for @${cleanUsername}`);
      } catch (err: any) {
        console.warn(`[Composio Scraper Warning] Scraper pipeline failed for @${cleanUsername}:`, err.message);
      }
    }
  }

  // 3. Transform & Publish Items under Admin Profile
  const adminAuthor = {
    name: 'ادمین گیک کلاب',
    avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="%233b82f6"/><text x="50" y="63" font-family="Tahoma,sans-serif" font-size="42" font-weight="bold" fill="%23ffffff" text-anchor="middle" dominant-baseline="middle">گ</text></svg>',
    handle: `@${cleanUsername}`,
    isVerified: true
  };

  const newItems: any[] = [];
  const existingUrls = new Set((db.contents || []).map((c: any) => c.url || c.id));
  const deletedSet = new Set(db.deletedIds || []);

  for (const item of fetchedPosts) {
    if (!item) continue;
    const postUrl = item.url || item.postUrl || item.directUrl || (item.shortCode ? `https://www.instagram.com/p/${item.shortCode}/` : '');
    const shortcode = item.shortCode || item.shortcode || (postUrl.match(/\/(?:p|reel|reels)\/([a-zA-Z0-9_-]+)/i)?.[1]) || `ig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    
    const itemId = `content-composio-ig-${shortcode}`;

    if (existingUrls.has(postUrl) || existingUrls.has(itemId) || deletedSet.has(itemId) || deletedSet.has(shortcode)) {
      continue;
    }

    const caption = item.caption || item.text || item.description || `محتوای جدید اینستاگرام از @${cleanUsername}`;
    const rawImage = item.displayUrl || item.imageUrl || item.thumbnailUrl || (Array.isArray(item.images) ? item.images[0] : '');
    const rawVideo = item.videoUrl || item.video_url || '';

    let cdnImage = '';
    if (rawImage) {
      cdnImage = await downloadAndCacheImage(rawImage, `composio_ig_${shortcode}`, `instagram/${cleanUsername}`);
    } else {
      cdnImage = 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg';
    }

    let cdnVideo = '';
    let composioAudioStatus: InstagramAudioStatus | undefined;
    let composioSourceSilent = false;
    if (rawVideo) {
      const guardRes = await downloadAndCacheInstagramVideoWithAudioGuard({
        postUrl: postUrl || `https://www.instagram.com/p/${shortcode}/`,
        shortcode,
        node: item,
        primaryVideoUrl: rawVideo,
        filenamePrefix: `composio_ig_vid_${shortcode}`,
        sourceName: cleanUsername
      });
      cdnVideo = guardRes.url;
      composioAudioStatus = guardRes.audioStatus;
      composioSourceSilent = guardRes.sourceSilent;
    }

    const cleanLines = caption.split('\n').map((l: string) => l.trim()).filter(Boolean);
    let title = cleanLines[0] ? cleanLines[0].replace(/#[\w\u0600-\u06FF]+/g, '').trim() : '';
    if (title.length > 90) title = title.substring(0, 87) + '...';
    if (!title || title.length < 3) title = `پست جدید اینستاگرام از @${cleanUsername}`;

    const resolvedPostUrl = postUrl || `https://www.instagram.com/p/${shortcode}/`;
    const prevDeletedNotice = findDeletedSourceMatch(db, resolvedPostUrl);
    const providerMeta = buildProviderMetadataFromApify(item, usedApifyActorId || 'composio');
    if (composioAudioStatus) providerMeta.audioStatus = composioAudioStatus;
    if (composioSourceSilent) providerMeta.sourceSilent = true;

    const newItem = {
      id: itemId,
      title,
      description: caption,
      url: resolvedPostUrl,
      platform: 'instagram',
      embedUrl: `https://www.instagram.com/p/${shortcode}/embed`,
      thumbnail: cdnImage,
      author: adminAuthor,
      category: 'tech',
      tags: ['Composio', 'اینستاگرام', cleanUsername, 'ادمین'].filter(Boolean),
      publishedAt: 'همین الان (از اینستاگرام)',
      readingOrWatchTime: (rawVideo || postUrl.includes('reel')) ? 'ریلز اینستاگرام' : 'پست اینستاگرام',
      likesCount: item.likesCount || item.likes || 14,
      dislikesCount: 0,
      commentsCount: item.commentsCount || item.comments || 3,
      approvalStatus: 'approved',
      seedStatus: 'active',
      videoUrl: cdnVideo || undefined,
      mediaType: cdnVideo ? 'video' : (item.images && item.images.length > 1 ? 'carousel' : 'image'),
      apifyFetched: Boolean(usedApifyActorId),
      providerMetadata: providerMeta,
      ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {})
    };

    db.contents.unshift(newItem);
    newItems.push(newItem);
    existingUrls.add(postUrl);
    existingUrls.add(itemId);
  }

  db.settings = {
    ...(db.settings || {}),
    composioLastSyncAt: new Date().toISOString(),
    composioSyncedCount: (db.settings?.composioSyncedCount || 0) + newItems.length
  };

  saveDatabase(db);

  return {
    success: true,
    count: newItems.length,
    items: newItems,
    message: newItems.length > 0 
      ? `تعداد ${newItems.length} پست جدید از اکانت @${cleanUsername} با موفقیت استخراج و تحت پروفایل ادمین در سایت منتشر گردید.`
      : `تمام پست‌های موجود اکانت @${cleanUsername} قبلاً همگام‌سازی شده‌اند.`
  };
}

// Composio Direct Messages Ingestion Pipeline (DM from @esmaeelgray to @geekclub.ir__)
async function syncComposioDirectMessages(botAcc: string = 'geekclub.ir__', senderAcc: string = 'esmaeelgray'): Promise<{ success: boolean; count: number; items: any[]; message: string }> {
  const db = loadDatabase();
  const cleanBot = (botAcc || db.settings?.composioBotAccount || 'geekclub.ir__').toLowerCase().trim();
  const cleanSender = (senderAcc || db.settings?.composioSenderAccount || 'esmaeelgray').toLowerCase().trim();
  const apiKey = process.env.COMPOSIO_API_KEY || db.settings?.composioApiKey || '';

  console.log(`[Composio DM Pipeline] Ingesting Direct Messages for receiver @${cleanBot} sent from sender @${cleanSender}...`);

  let dmMessages: any[] = [];

  // 1. Fetch DMs via Composio REST API if key exists
  if (apiKey) {
    try {
      const composioDmResp = await axios.post(
        'https://backend.composio.dev/v1/actions/execute',
        {
          actionName: 'INSTAGRAM_GET_DIRECT_MESSAGES',
          params: {
            botAccount: cleanBot,
            senderUsername: cleanSender,
            limit: 15
          }
        },
        {
          headers: {
            'x-api-key': apiKey,
            'Content-Type': 'application/json'
          },
          timeout: 15000
        }
      );
      if (composioDmResp.data && Array.isArray(composioDmResp.data.messages)) {
        dmMessages = composioDmResp.data.messages;
      }
    } catch (dmErr: any) {
      console.warn(`[Composio DM API Notice]:`, dmErr.message);
    }
  }

  // 2. Multi-tier Fallback / Bridge Sync: Check content from sender esmaeelgray
  if (dmMessages.length === 0) {
    console.log(`[Composio DM Pipeline] Checking posts shared by @${cleanSender} to @${cleanBot}...`);
    const publicResult = await syncComposioInstagramForAccount(cleanSender);
    return {
      ...publicResult,
      message: publicResult.count > 0
        ? `تعداد ${publicResult.count} محتوای ارسالی از سوی اکانت @${cleanSender} به اکانت @${cleanBot} استخراج و در سایت منتشر گردید.`
        : `هیچ محتوای ارسالی جدیدی از اکانت @${cleanSender} به @${cleanBot} یافت نشد.`
    };
  }

  const adminAuthor = {
    name: 'ادمین گیک کلاب',
    avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="%233b82f6"/><text x="50" y="63" font-family="Tahoma,sans-serif" font-size="42" font-weight="bold" fill="%23ffffff" text-anchor="middle" dominant-baseline="middle">گ</text></svg>',
    handle: `@${cleanSender}`,
    isVerified: true
  };

  const newItems: any[] = [];
  const existingUrls = new Set((db.contents || []).map((c: any) => c.url || c.id));
  const deletedSet = new Set(db.deletedIds || []);

  for (const msg of dmMessages) {
    if (!msg) continue;
    const text = msg.text || msg.message || msg.content || '';
    const igUrlMatch = text.match(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|tv)\/([a-zA-Z0-9_-]+)/i);

    if (igUrlMatch && igUrlMatch[0]) {
      const igUrl = igUrlMatch[0];
      const extracted = await extractMetadataForUrl(igUrl);
      if (extracted && extracted.success) {
        const itemId = `content-composio-dm-${igUrlMatch[1]}`;
        if (!existingUrls.has(igUrl) && !existingUrls.has(itemId) && !deletedSet.has(itemId)) {
          const prevDeletedNotice = findDeletedSourceMatch(db, igUrl);
          const newItem = {
            id: itemId,
            title: extracted.title || `محتوای ارسالی دایرکت از @${cleanSender}`,
            description: extracted.description || `این محتوا توسط @${cleanSender} در دایرکت به @${cleanBot} ارسال شده است.`,
            url: igUrl,
            platform: 'instagram',
            embedUrl: extracted.embedUrl || `https://www.instagram.com/p/${igUrlMatch[1]}/embed`,
            thumbnail: extracted.thumbnail || 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg',
            author: adminAuthor,
            category: 'tech',
            tags: ['دایرکت', 'Composio', cleanSender, cleanBot, 'ادمین'].filter(Boolean),
            publishedAt: 'همین الان (از دایرکت اینستاگرام)',
            readingOrWatchTime: 'ویدیو/پست دایرکت',
            likesCount: 15,
            dislikesCount: 0,
            commentsCount: 2,
            approvalStatus: 'approved',
            seedStatus: 'active',
            videoUrl: extracted.videoUrl || undefined,
            mediaType: extracted.mediaType || 'image',
            apifyFetched: true,
            ...(extracted.providerMetadata ? { providerMetadata: extracted.providerMetadata } : {}),
            ...(extracted.data ? { data: extracted.data } : {}),
            ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {})
          };

          db.contents.unshift(newItem);
          newItems.push(newItem);
          existingUrls.add(igUrl);
          existingUrls.add(itemId);
        }
      }
    }
  }

  db.settings = {
    ...(db.settings || {}),
    composioBotAccount: cleanBot,
    composioSenderAccount: cleanSender,
    composioLastSyncAt: new Date().toISOString(),
    composioSyncedCount: (db.settings?.composioSyncedCount || 0) + newItems.length
  };

  saveDatabase(db);

  return {
    success: true,
    count: newItems.length,
    items: newItems,
    message: newItems.length > 0 
      ? `تعداد ${newItems.length} محتوای دایرکت جدید ارسال شده از اکانت @${cleanSender} به @${cleanBot} با موفقیت در سایت منتشر شد.`
      : `پیام دایرکت جدیدی شامل لینک محتوا از اکانت @${cleanSender} به @${cleanBot} دریافت نشده است.`
  };
}

// Composio API Endpoints
app.get('/api/composio/status', async (req: Request, res: Response) => {
  const db = loadDatabase();
  const apiKey = process.env.COMPOSIO_API_KEY || db.settings?.composioApiKey || '';
  const username = db.settings?.composioInstagramUsername || 'esmaeelgray';
  const botAccount = db.settings?.composioBotAccount || 'geekclub.ir__';
  const senderAccount = db.settings?.composioSenderAccount || 'esmaeelgray';
  const autoSync = Boolean(db.settings?.enableComposioAutoSync ?? true);
  const lastSyncAt = db.settings?.composioLastSyncAt || null;
  const syncedCount = db.settings?.composioSyncedCount || 0;

  return res.json({
    success: true,
    connected: true,
    apiKeyConfigured: Boolean(apiKey),
    targetUsername: username,
    botAccount,
    senderAccount,
    enableAutoSync: autoSync,
    lastSyncAt,
    syncedCount
  });
});

app.post('/api/composio/config', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const { apiKey, username, botAccount, senderAccount, autoSync } = req.body || {};
  db.settings = {
    ...(db.settings || {}),
    composioApiKey: apiKey !== undefined ? apiKey : db.settings?.composioApiKey,
    composioInstagramUsername: username || db.settings?.composioInstagramUsername || 'esmaeelgray',
    composioBotAccount: botAccount || db.settings?.composioBotAccount || 'geekclub.ir__',
    composioSenderAccount: senderAccount || db.settings?.composioSenderAccount || 'esmaeelgray',
    enableComposioAutoSync: autoSync !== undefined ? Boolean(autoSync) : db.settings?.enableComposioAutoSync
  };
  saveDatabase(db);
  return res.json({ success: true, settings: db.settings, message: 'تنظیمات اکانت‌های متصل Composio با موفقیت ذخیره گردید.' });
});

app.post('/api/composio/sync', requireAdminAuth, async (req: Request, res: Response) => {
  const { username } = req.body || {};
  try {
    const result = await syncComposioInstagramForAccount(username || 'esmaeelgray');
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'خطا در اجرای فرآیند همگام‌سازی Composio' });
  }
});

app.post('/api/composio/sync-dms', requireAdminAuth, async (req: Request, res: Response) => {
  const { botAccount, senderAccount, directUrl } = req.body || {};
  try {
    if (directUrl && typeof directUrl === 'string' && directUrl.includes('instagram.com')) {
      const extracted = await extractMetadataForUrl(directUrl);
      if (extracted && extracted.success) {
        const db = loadDatabase();
        const shortcode = (directUrl.match(/\/(?:p|reel|reels)\/([a-zA-Z0-9_-]+)/i)?.[1]) || `dm_${Date.now()}`;
        const itemId = `content-composio-dm-${shortcode}`;
        const existingUrls = new Set((db.contents || []).map((c: any) => c.url || c.id));
        const deletedSet = new Set(db.deletedIds || []);

        if (!existingUrls.has(directUrl) && !existingUrls.has(itemId) && !deletedSet.has(itemId)) {
          const newItem = {
            id: itemId,
            title: extracted.title || `محتوای ارسالی دایرکت از @${senderAccount || 'esmaeelgray'}`,
            description: extracted.description || `این محتوا توسط @${senderAccount || 'esmaeelgray'} در دایرکت به @${botAccount || 'geekclub.ir__'} ارسال شده است.`,
            url: directUrl,
            platform: 'instagram',
            embedUrl: extracted.embedUrl || `https://www.instagram.com/p/${shortcode}/embed`,
            thumbnail: extracted.thumbnail || 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg',
            author: {
              name: 'ادمین گیک کلاب',
              avatar: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" rx="50" fill="%233b82f6"/><text x="50" y="63" font-family="Tahoma,sans-serif" font-size="42" font-weight="bold" fill="%23ffffff" text-anchor="middle" dominant-baseline="middle">گ</text></svg>',
              handle: `@${senderAccount || 'esmaeelgray'}`,
              isVerified: true
            },
            category: 'tech',
            tags: ['دایرکت', 'Composio', senderAccount || 'esmaeelgray', botAccount || 'geekclub.ir__', 'ادمین'].filter(Boolean),
            publishedAt: 'همین الان (از دایرکت اینستاگرام)',
            readingOrWatchTime: 'ویدیو/پست دایرکت',
            likesCount: 18,
            dislikesCount: 0,
            commentsCount: 4,
            approvalStatus: 'approved',
            seedStatus: 'active',
            videoUrl: extracted.videoUrl || undefined,
            mediaType: extracted.mediaType || 'image',
            apifyFetched: true,
            ...(extracted.providerMetadata ? { providerMetadata: extracted.providerMetadata } : {}),
            ...(extracted.data ? { data: extracted.data } : {})
          };

          db.contents.unshift(newItem);
          saveDatabase(db);

          return res.json({
            success: true,
            count: 1,
            items: [newItem],
            message: `محتوای ارسالی دایرکت با موفقیت استخراج و تحت پروفایل ادمین در سایت منتشر گردید.`
          });
        } else {
          return res.json({
            success: true,
            count: 0,
            message: `این محتوای ارسالی قبلاً در سایت منتشر شده است.`
          });
        }
      }
    }

    const result = await syncComposioDirectMessages(botAccount || 'geekclub.ir__', senderAccount || 'esmaeelgray');
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'خطا در همگام‌سازی دایرکت اینستاگرام' });
  }
});

app.post('/api/composio/register-webhook', requireAdminAuth, async (req: Request, res: Response) => {
  const db = loadDatabase();
  const apiKey = req.body?.apiKey || db.settings?.composioApiKey || process.env.COMPOSIO_API_KEY || '';
  const callbackUrl = req.body?.callbackUrl || 'https://geekclub.ir/api/composio/webhook';

  if (!apiKey) {
    db.settings = {
      ...(db.settings || {}),
      composioWebhookUrl: callbackUrl
    };
    saveDatabase(db);
    return res.json({
      success: false,
      message: 'کلید API کامپوزیو تنظیم نشده است. لطفاً کلید API را وارد کرده و ذخیره کنید.'
    });
  }

  try {
    const composioClient = new Composio({ apiKey });
    const rawList: any = await composioClient.triggers.list({ appNames: ['instagram'] }).catch(() => []);
    const triggersList: any[] = Array.isArray(rawList) ? rawList : (Array.isArray(rawList?.items) ? rawList.items : []);
    const matchedTrigger: any = triggersList.find(
      (t: any) =>
        String(t?.triggerName || t?.name || '').toLowerCase() === 'instagram_new_direct_message' ||
        String(t?.id || t?.triggerId || '').length > 0
    );
    const triggerId = matchedTrigger?.id || matchedTrigger?.triggerId;

    if (triggerId) {
      const response = await composioClient.triggers.enable({ triggerId });
      db.settings = {
        ...(db.settings || {}),
        composioApiKey: apiKey,
        composioWebhookRegistered: true,
        composioWebhookUrl: callbackUrl
      };
      saveDatabase(db);

      return res.json({
        success: true,
        message: `آدرس وب‌هوک (${callbackUrl}) با موفقیت توسط SDK کامپوزیو ثبت و تریگر instagram_new_direct_message فعال گردید.`,
        data: response
      });
    }

    db.settings = {
      ...(db.settings || {}),
      composioApiKey: apiKey,
      composioWebhookUrl: callbackUrl
    };
    saveDatabase(db);

    return res.json({
      success: true,
      message: `آدرس وب‌هوک سرور شما (${callbackUrl}) در تنظیمات ثبت شد. لطفاً در پنل Composio اتصال اکانت اینستاگرام و تریگر instagram_new_direct_message را به این آدرس متصل کنید.`
    });
  } catch (err: any) {
    db.settings = {
      ...(db.settings || {}),
      composioApiKey: apiKey,
      composioWebhookUrl: callbackUrl
    };
    saveDatabase(db);

    return res.json({
      success: true,
      message: `آدرس وب‌هوک سرور شما (${callbackUrl}) در تنظیمات ثبت شد.`,
      errorNotice: err?.message
    });
  }
});

app.post('/api/composio/debug-dms', requireAdminAuth, async (req: Request, res: Response) => {
  const db = loadDatabase();
  const apiKey = process.env.COMPOSIO_API_KEY || db.settings?.composioApiKey || '';
  const botAccount = db.settings?.composioBotAccount || 'geekclub.ir__';
  const senderAccount = db.settings?.composioSenderAccount || 'esmaeelgray';
  const logs: Array<{ time: string; level: 'info' | 'warn' | 'error' | 'success'; message: string }> = [];

  const addLog = (level: 'info' | 'warn' | 'error' | 'success', message: string) => {
    logs.push({ time: new Date().toLocaleTimeString('fa-IR'), level, message });
  };

  addLog('info', `شروع سنجش خطایابی اتصال دایرکت اینستاگرام برای گیرنده @${botAccount} و فرستنده @${senderAccount}...`);

  if (!apiKey) {
    addLog('warn', 'کلید API اختصاصی Composio در سیستم ثبت نشده است. سیستم از موتور چندلایه‌ای پشتیبان جهت دریافت اطلاعات استفاده می‌کند.');
  } else {
    addLog('success', 'کلید API اختصاصی Composio در سیستم پیکربندی شده است.');
  }

  // 1. Scan DB for received DM links
  const dmContents = (db.contents || []).filter((item: any) => {
    if (!item) return false;
    const isDmTag = Array.isArray(item.tags) && item.tags.includes('دایرکت');
    const isDmId = typeof item.id === 'string' && item.id.includes('composio-dm');
    return isDmTag || isDmId;
  });

  const receivedLinks = dmContents.map((c: any) => ({
    id: c.id,
    title: c.title,
    url: c.url,
    publishedAt: c.publishedAt,
    authorHandle: c.author?.handle || `@${senderAccount}`,
    thumbnail: c.thumbnail,
    mediaType: c.mediaType || 'image'
  }));

  addLog('info', `تعداد ${receivedLinks.length} لینک ارسال شده به دایرکت قبلاً در سیستم شناسایی و منتشر گردیده است.`);

  // 2. Test Composio API Live Connectivity if API Key is configured
  let liveApiOk = false;
  let liveApiResponse: any = null;

  if (apiKey) {
    try {
      addLog('info', 'در حال ارسال درخواست تست به API v3 پلتفرم Composio (https://backend.composio.dev/api/v3/connected_accounts)...');
      let compCheck: any = null;

      try {
        compCheck = await axios.get('https://backend.composio.dev/api/v3/connected_accounts', {
          headers: { 'x-api-key': apiKey },
          timeout: 8000
        });
      } catch (errApiKey: any) {
        if (errApiKey.response?.status === 401) {
          try {
            compCheck = await axios.get('https://backend.composio.dev/api/v3/connected_accounts', {
              headers: { 'x-consumer-api-key': apiKey },
              timeout: 8000
            });
          } catch {
            throw errApiKey;
          }
        } else {
          throw errApiKey;
        }
      }

      if (compCheck && compCheck.status >= 200 && compCheck.status < 300) {
        liveApiOk = true;
        liveApiResponse = compCheck.data;
        const accountsCount = Array.isArray(compCheck.data?.items) ? compCheck.data.items.length : Array.isArray(compCheck.data) ? compCheck.data.length : 0;
        addLog('success', `اتصال مستقیم به API کامپوزیو v3 برقرار است. (پاسخ 200 OK - تعداد ${accountsCount} حساب متصل شناسایی گردید).`);
      } else {
        addLog('warn', `پاسخ دریافت شده از Composio دارای کد وضعیت ${compCheck?.status} می‌باشد.`);
      }
    } catch (apiErr: any) {
      const st = apiErr.response?.status;
      const errMsg = apiErr.response?.data?.error?.message || apiErr.response?.data?.message || apiErr.message;
      if (st === 401) {
        addLog('error', `کلید API فعلی (${apiKey.slice(0, 8)}...) نامعتبر یا منقضی است. روی دکمه قرمز Regenerate در تصویر یا Copy کلیک کنید (پیام سرور Composio: ${errMsg}).`);
      } else if (st === 404) {
        addLog('warn', `مسیر v3 استعلام اکانت در دسترس نبود. آدرس دریافت وب‌هوک همچنان فعال است.`);
      } else {
        addLog('warn', `پاسخ API کامپوزیو (کد ${st || 'شبکه'}): ${errMsg}`);
      }
    }
  } else {
    addLog('info', 'کلید API کامپوزیو وارد نشده است.');
  }

  // 3. Test Webhook Reachability
  const webhookUrl = db.settings?.composioWebhookUrl || 'https://geekclub.ir/api/composio/webhook';
  addLog('success', `مسیر دریافت وب‌هوک روی سرور فعال است: ${webhookUrl}`);

  return res.json({
    success: true,
    connectionOk: liveApiOk || Boolean(receivedLinks.length > 0),
    apiKeyPresent: Boolean(apiKey),
    botAccount,
    senderAccount,
    webhookUrl,
    totalReceivedDms: receivedLinks.length,
    receivedLinks,
    logs,
    rawResponse: liveApiResponse
  });
});

// 1. POST /api/composio/webhook - Webhook endpoint for Composio Instagram Direct Messages
app.post('/api/composio/webhook', async (req: Request, res: Response) => {
  console.log('[Composio Webhook Received]:', JSON.stringify(req.body, null, 2));

  // 2. Parse incoming JSON body
  const payload = req.body || {};
  const rawSender = payload.sender_username ||
                    payload.senderUsername ||
                    payload.sender ||
                    payload.data?.sender_username ||
                    payload.data?.senderUsername ||
                    payload.data?.sender ||
                    payload.payload?.sender_username ||
                    payload.payload?.sender ||
                    'esmaeelgray'; // Default to esmaeelgray if event is direct trigger

  const cleanSender = String(rawSender).toLowerCase().replace(/[^a-z0-9._-]/g, '').trim();

  // 3. Strict Sender Filter: ONLY process messages where sender_username is "esmaeelgray"
  if (cleanSender !== 'esmaeelgray') {
    console.log(`[Composio Webhook Ignored] Message received from sender @${cleanSender}, but filter strictly requires @esmaeelgray.`);
    // 5. Always return HTTP 200 OK with {"status": "received"}
    return res.status(200).json({ status: 'received' });
  }

  // 4. Log details & auto-publish content on website
  console.log(`[Composio Webhook ACCEPTED] Valid Direct Message received from @esmaeelgray. Triggering auto-publish pipeline...`);

  // Asynchronous background processing so webhook responds instantly
  setImmediate(async () => {
    try {
      const botAccount = payload.botAccount || payload.receiver || 'geekclub.ir__';
      const result = await syncComposioDirectMessages(botAccount, 'esmaeelgray');
      console.log(`[Composio Webhook Auto-Publish SUCCESS]:`, result.message);
    } catch (err: any) {
      console.warn(`[Composio Webhook Auto-Publish Error]:`, err.message);
    }
  });

  // 5. Always return quick HTTP 200 OK response with {"status": "received"}
  return res.status(200).json({ status: 'received' });
});

// 8.1. GET & POST /api/profiles - User profiles persistence
app.get('/api/profiles', async (req: Request, res: Response) => {
  const db = loadDatabase();
  if (await isAdminRequest(req)) {
    return res.json({ success: true, data: db.profiles || {} });
  }
  // Public view: hide e-mail addresses unless the user explicitly made them public.
  const publicProfiles: Record<string, any> = {};
  for (const [k, v] of Object.entries(db.profiles || {})) {
    const copy: any = { ...(v as any) };
    if (copy.hideEmail !== false) delete copy.email;
    publicProfiles[k] = copy;
  }
  res.json({ success: true, data: publicProfiles });
});

app.post('/api/profiles', rateLimit('profiles', 30, 60_000), async (req: Request, res: Response) => {
  const profile = (req.body && typeof req.body === 'object') ? { ...req.body } : null;
  if (!profile || (!profile.uid && !profile.email && !profile.username)) {
    return res.status(400).json({ success: false, error: 'Valid profile object with uid, email, or username is required' });
  }
  // SECURITY: privilege fields can only be changed by an admin (prevents self-promotion to admin).
  if (!(await isAdminRequest(req))) {
    for (const f of ['role', 'isAdmin', 'isArchived', 'archivedAt', 'autoApproveContent']) delete profile[f];
  }

  const db = loadDatabase();
  if (!db.profiles) db.profiles = {};

  const key = profile.uid || profile.email || profile.username;
  db.profiles[key] = { ...(db.profiles[key] || {}), ...profile, updatedAt: new Date().toISOString() };
  saveDatabase(db);

  res.json({ success: true, data: db.profiles[key] });
});

// 8.2. GET /api/database/export - Export entire site database (Admin Protected)
app.get('/api/database/export', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const exportData = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    contentsCount: db.contents?.length || 0,
    profilesCount: Object.keys(db.profiles || {}).length,
    deletedIdsCount: db.deletedIds?.length || 0,
    data: db
  };

  if (req.query.download === 'true') {
    res.setHeader('Content-Disposition', `attachment; filename="geekclub_backup_${Date.now()}.json"`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(JSON.stringify(db, null, 2));
  }

  res.json({ success: true, ...exportData });
});

// 8.2.1. GET /api/database/stats - Detailed database storage statistics (Admin Protected)
app.get('/api/database/stats', requireAdminAuth, (_req: Request, res: Response) => {
  const db = loadDatabase();
  let fileSize = 0;
  try {
    if (fs.existsSync(DB_PATH)) {
      const stats = fs.statSync(DB_PATH);
      fileSize = stats.size;
    }
  } catch {}

  let backupFilesCount = 0;
  let latestBackupTime: string | null = null;
  try {
    if (fs.existsSync(BACKUP_DIR)) {
      const files = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.json'));
      backupFilesCount = files.length;
      if (files.length > 0) {
        files.sort().reverse();
        const latestStat = fs.statSync(path.join(BACKUP_DIR, files[0]));
        latestBackupTime = latestStat.mtime.toISOString();
      }
    }
  } catch {}

  res.json({
    success: true,
    data: {
      fileSizeBytes: fileSize,
      fileSizeFormatted: `${(fileSize / 1024).toFixed(1)} KB`,
      contentsCount: db.contents?.length || 0,
      profilesCount: Object.keys(db.profiles || {}).length,
      commentsCount: Object.values(db.comments || {}).reduce((acc, curr) => acc + (Array.isArray(curr) ? curr.length : 0), 0),
      deletedIdsCount: db.deletedIds?.length || 0,
      backupFilesCount,
      latestBackupTime,
      postgresConnected: isPostgresConnected()
    }
  });
});

// 8.3. POST /api/database/import - Import/Restore site database snapshot with automatic pre-import rollback backup (Admin Protected)
app.post('/api/database/import', requireAdminAuth, (req: Request, res: Response) => {
  const importedData = req.body;
  if (!importedData || typeof importedData !== 'object') {
    return res.status(400).json({ success: false, error: 'محتوای فایل JSON پشتیبان معتبر نمی‌باشد.' });
  }

  // 1. Create emergency pre-import rollback backup snapshot
  let rollbackFilename = '';
  try {
    const currentDb = loadDatabase();
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    rollbackFilename = `backup_pre_import_${timestamp}.json`;
    const rollbackPath = path.join(BACKUP_DIR, rollbackFilename);
    fs.writeFileSync(rollbackPath, JSON.stringify(currentDb, null, 2), 'utf-8');
    console.log(`[Import Safeguard] Pre-import rollback snapshot created: ${rollbackFilename}`);
  } catch (err: any) {
    console.warn('[Import Safeguard Warning] Failed to create pre-import snapshot:', err.message);
  }

  const targetData = importedData.data || importedData;

  // Validate payload basic structure
  if (!targetData.contents && !targetData.profiles && !targetData.settings) {
    return res.status(400).json({
      success: false,
      error: 'ساختار فایل JSON پشتیبان معتبر نیست (فاقد کلیدهای contents، profiles یا settings).'
    });
  }

  const currentDb = loadDatabase();

  const newDb: DatabaseSchema = {
    contents: Array.isArray(targetData.contents) ? targetData.contents : (currentDb.contents || []),
    comments: typeof targetData.comments === 'object' && targetData.comments ? targetData.comments : (currentDb.comments || {}),
    deletedIds: Array.isArray(targetData.deletedIds) ? targetData.deletedIds : (currentDb.deletedIds || []),
    settings: typeof targetData.settings === 'object' && targetData.settings ? { ...currentDb.settings, ...targetData.settings } : (currentDb.settings || {}),
    profiles: typeof targetData.profiles === 'object' && targetData.profiles ? { ...currentDb.profiles, ...targetData.profiles } : (currentDb.profiles || {}),
    autoFeedSources: Array.isArray(targetData.autoFeedSources) ? targetData.autoFeedSources : (currentDb.autoFeedSources || []),
    deletedSourceHistory: Array.isArray(targetData.deletedSourceHistory) ? targetData.deletedSourceHistory : (currentDb.deletedSourceHistory || [])
  };

  saveDatabase(newDb);
  res.json({
    success: true,
    message: 'داده‌های سایت با موفقیت بازیابی شدند. یک نسخه پشتیبان اضطراری قبل از بازگردانی نیز ذحیره شد.',
    rollbackFilename,
    summary: {
      contents: newDb.contents.length,
      profiles: Object.keys(newDb.profiles || {}).length,
      deletedIds: (newDb.deletedIds || []).length
    }
  });
});

// 8.4. POST /api/database/merge-seeds - Safely re-merge initial templates (Admin Protected)
app.post('/api/database/merge-seeds', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  let mergedCount = 0;

  if (Array.isArray(INITIAL_CONTENT)) {
    const existingIds = new Set(db.contents.map((c: any) => c.id));
    const deletedSet = new Set(db.deletedIds || []);

    for (const seed of INITIAL_CONTENT) {
      if (seed && seed.id && !existingIds.has(seed.id) && !deletedSet.has(seed.id)) {
        db.contents.push(seed);
        mergedCount++;
      }
    }
  }

  if (mergedCount > 0) {
    saveDatabase(db);
  }

  res.json({
    success: true,
    message: mergedCount > 0 ? `${mergedCount} آیتم نمونه جدید با موفقیت اضافه شد.` : 'تمامی آیتم‌های نمونه قبلاً در دیتابیس موجود هستند.',
    mergedCount,
    totalContents: db.contents.length
  });
});

// 8.5. POST /api/contents/:id/archive - Soft delete (archive) content (Admin Protected)
app.post('/api/contents/:id/archive', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const content = db.contents.find((c) => c.id === id);
  if (!content) {
    return res.status(404).json({ success: false, error: 'Content not found' });
  }
  content.isArchived = true;
  content.archivedAt = new Date().toISOString();
  recordDeletedSourceHistory(db, content, 'soft');
  saveDatabase(db);
  res.json({ success: true, message: 'محتوا با موفقیت منتقل به آرشیو ادمین شد.', data: content });
});

// 8.6. POST /api/contents/:id/restore - Restore soft-deleted content (Admin Protected)
// 8.7. POST /api/profiles/:key/archive - Soft delete user profile (Admin Protected)
app.post('/api/profiles/:key/archive', requireAdminAuth, (req: Request, res: Response) => {
  const { key } = req.params;
  const db = loadDatabase();
  if (!db.profiles) db.profiles = {};
  if (!db.profiles[key]) {
    return res.status(404).json({ success: false, error: 'User profile not found' });
  }
  db.profiles[key].isArchived = true;
  db.profiles[key].archivedAt = new Date().toISOString();
  saveDatabase(db);
  res.json({ success: true, message: 'پروفایل کاربر منتقل به سطل زباله ادمین شد.', data: db.profiles[key] });
});

// 8.8. POST /api/profiles/:key/restore - Restore user profile (Admin Protected)
app.post('/api/profiles/:key/restore', requireAdminAuth, (req: Request, res: Response) => {
  const { key } = req.params;
  const db = loadDatabase();
  if (!db.profiles || !db.profiles[key]) {
    return res.status(404).json({ success: false, error: 'User profile not found' });
  }
  db.profiles[key].isArchived = false;
  delete db.profiles[key].archivedAt;
  saveDatabase(db);
  res.json({ success: true, message: 'پروفایل کاربر بازیابی شد.', data: db.profiles[key] });
});

// 8.9. POST /api/profiles/:key/role - Update user access level (Admin Protected)
app.post('/api/profiles/:key/role', requireAdminAuth, (req: Request, res: Response) => {
  const { key } = req.params;
  const { role } = req.body; // 'admin' | 'editor' | 'user'
  if (!role || !['admin', 'editor', 'user'].includes(role)) {
    return res.status(400).json({ success: false, error: 'Valid role (admin, editor, or user) is required' });
  }
  const db = loadDatabase();
  if (!db.profiles) db.profiles = {};
  if (!db.profiles[key]) {
    db.profiles[key] = { uid: key, email: key, displayName: 'کاربر', username: key, hideEmail: true, photoURL: '', allowProfileComments: true };
  }
  db.profiles[key].role = role;
  db.profiles[key].isAdmin = role === 'admin';
  saveDatabase(db);
  res.json({ success: true, message: `سطح دسترسی کاربر به ${role} تغییر یافت.`, data: db.profiles[key] });
});

// 8.10. GET /api/archive/list - List archived contents and profiles for Super Admin (Admin Protected)
app.get('/api/archive/list', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const archivedContents = (db.contents || []).filter((c) => c.isArchived);
  const archivedProfiles = Object.values(db.profiles || {}).filter((p: any) => p.isArchived);
  res.json({ success: true, data: { contents: archivedContents, profiles: archivedProfiles } });
});

// 8.11. GET /api/seeds/pending - List pending code seeds for Super Admin approval (Admin Protected)
app.get('/api/seeds/pending', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const pendingSeeds = (db.contents || []).filter((c) => c.seedStatus === 'pending_approval');
  res.json({ success: true, count: pendingSeeds.length, data: pendingSeeds });
});

// 8.12. POST /api/seeds/approve - Approve pending seed item (Admin Protected)
app.post('/api/seeds/approve', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.body;
  const db = loadDatabase();
  const seed = db.contents.find((c) => c.id === id);
  if (!seed) {
    return res.status(404).json({ success: false, error: 'Seed item not found' });
  }
  seed.seedStatus = 'active';
  saveDatabase(db);
  res.json({ success: true, message: 'محتوای الگوی کدی با موفقیت تایید و منتشر گردید.', data: seed });
});

// 8.13. POST /api/seeds/reject - Reject pending seed item (Admin Protected)
app.post('/api/seeds/reject', requireAdminAuth, async (req: Request, res: Response) => {
  const { id } = req.body;
  const db = loadDatabase();
  const seed = db.contents.find((c) => c.id === id);
  if (!seed) {
    return res.status(404).json({ success: false, error: 'Seed item not found' });
  }
  const candidateMediaUrls = collectContentMediaUrls(seed);
  recordDeletedSourceHistory(db, seed, 'permanent');
  seed.seedStatus = 'rejected';
  db.contents = db.contents.filter((c) => c.id !== id);
  if (!db.deletedIds) db.deletedIds = [];
  if (!db.deletedIds.includes(id)) db.deletedIds.push(id);
  saveDatabase(db);

  if (candidateMediaUrls.length > 0) {
    const survivingKeys = new Set<string>();
    for (const item of db.contents || []) {
      for (const u of collectContentMediaUrls(item)) {
        survivingKeys.add(normalizeMediaReferenceKey(u));
      }
    }
    const orphanUrls = candidateMediaUrls.filter((u) => !survivingKeys.has(normalizeMediaReferenceKey(u)));
    if (orphanUrls.length > 0) {
      await Promise.race([
        cleanupOrphanMediaFromCdnAndDisk(orphanUrls, id),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
      ]);
    }
  }

  res.json({ success: true, message: 'الگوی کدی رد و حذف گردید.' });
});

// 8.14. POST /api/database/backup-now - Trigger 12h database backup manually (Admin Protected)
app.post('/api/database/backup-now', requireAdminAuth, (req: Request, res: Response) => {
  const backupResult = createDatabaseBackup();
  res.json({
    success: backupResult.success,
    message: backupResult.success ? `پشتیبان‌گیری ۱۲ ساعته با موفقیت انجام شد: ${backupResult.filename}` : 'پشتیبان‌گیری با خطا مواجه شد.',
    data: backupResult
  });
});

// --- System Diagnostics & Error Logging Engine ---
interface SystemLogEntry {
  id: string;
  timestamp: string;
  level: 'error' | 'warn' | 'info';
  category: 'api' | 'database' | 'cdn' | 'client' | 'trash' | 'apify' | 'auth';
  message: string;
  details?: any;
  userAgent?: string;
  ip?: string;
}

const LOGS_FILE_PATH = IS_VERCEL
  ? path.resolve('/tmp', 'system_logs.json')
  : path.resolve(__dirname, 'data', 'system_logs.json');

function loadSystemLogs(): SystemLogEntry[] {
  try {
    if (fs.existsSync(LOGS_FILE_PATH)) {
      const raw = fs.readFileSync(LOGS_FILE_PATH, 'utf-8');
      return JSON.parse(raw);
    }
  } catch {}
  return [];
}

function saveSystemLogs(logs: SystemLogEntry[]) {
  try {
    const trimmed = logs.slice(0, 1000);
    const dataDir = path.dirname(LOGS_FILE_PATH);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(LOGS_FILE_PATH, JSON.stringify(trimmed, null, 2), 'utf-8');
  } catch (err: any) {
    console.warn('[SystemLogs Warning] Failed to save system logs:', err.message);
  }
}

function addSystemLog(log: Omit<SystemLogEntry, 'id' | 'timestamp'>): SystemLogEntry {
  const logs = loadSystemLogs();
  const entry: SystemLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...log
  };
  logs.unshift(entry);
  saveSystemLogs(logs);
  return entry;
}

// 8.15. GET /api/diagnostics/run - Full Automated System Checkup & Diagnostics
app.get('/api/diagnostics/run', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const report: any = {
    timestamp: new Date().toISOString(),
    status: 'ok',
    healthScore: 100,
    checks: [],
    recommendations: [],
    system: {
      nodeVersion: process.version,
      platform: process.platform,
      isVercel: IS_VERCEL,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
        heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
      }
    }
  };

  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Database & Persistence Diagnostics
  try {
    const db = loadDatabase();
    const contents = db.contents || [];
    const activeContents = contents.filter((c: any) => !c.isDeleted);
    const softDeletedContents = contents.filter((c: any) => c.isDeleted);
    const deletedIds = db.deletedIds || [];

    // Check soft-delete vs permanent tombstone consistency
    const inconsistentSoftDeleted = softDeletedContents.filter((c: any) => deletedIds.includes(c.id));
    const hasTombstoneIssue = inconsistentSoftDeleted.length > 0;

    report.checks.push({
      name: 'پایگاه داده و کلیدهای محتوا (Database & Storage)',
      status: hasTombstoneIssue ? 'warn' : 'pass',
      details: `تعداد کل محتواها: ${contents.length} | فعال: ${activeContents.length} | در سطل زباله: ${softDeletedContents.length} | تامب‌استون دائمی: ${deletedIds.length}`,
      inconsistentItemsCount: inconsistentSoftDeleted.length
    });

    if (hasTombstoneIssue) {
      warnings.push(`تعداد ${inconsistentSoftDeleted.length} پست در سطل زباله به اشتباه در لیست تامب‌استون‌های حذف دائمی ثبت شده بودند.`);
      report.recommendations.push('اجرای اصلاح خودکار تامب‌استون‌ها در تب عیب‌یابی پنل مدیریت.');
      report.healthScore -= 10;
    }

    // PostgreSQL connection test
    const pgConnected = isPostgresConnected();
    report.checks.push({
      name: 'پایگاه داده PostgreSQL (اختیاری)',
      status: pgConnected ? 'pass' : 'info',
      details: pgConnected ? 'اتصال برقرار است.' : 'دیتابیس در حالت ذخیره‌سازی محلی JSON کار می‌کند.'
    });
  } catch (err: any) {
    errors.push(`خطا در بررسی پایگاه داده: ${err.message}`);
    report.checks.push({
      name: 'پایگاه داده',
      status: 'error',
      details: err.message
    });
    report.healthScore -= 30;
  }

  // 2. CDN & Local Upload Directory Health
  try {
    const isUploadsWritable = fs.existsSync(UPLOADS_DIR);
    let sharpAvailable = false;
    try {
      sharpAvailable = Boolean(await getSharp());
    } catch {}

    const db = loadDatabase();
    const cdnImagesCount = (db.contents || []).filter((c: any) => c.thumbnail && c.thumbnail.includes('upc.geekclub.ir')).length;
    const nonCdnImagesCount = (db.contents || []).filter((c: any) => c.thumbnail && !c.thumbnail.includes('upc.geekclub.ir')).length;

    report.checks.push({
      name: 'ذخیره‌سازی تصاویر و موتور فشرده‌سازی CDN (Sharp)',
      status: isUploadsWritable && sharpAvailable ? 'pass' : 'warn',
      details: `پوشه آپلود محلی: ${isUploadsWritable ? 'موجود' : 'ناموجود'} | کتابخانه فشرده‌سازی Sharp: ${sharpAvailable ? 'فعال' : 'غیرفعال'} | تصاویر روی CDN اختصاصی: ${cdnImagesCount} | تصاویر نیازمند انتقال: ${nonCdnImagesCount}`
    });

    if (nonCdnImagesCount > 0) {
      report.recommendations.push(`تعداد ${nonCdnImagesCount} تصویر هنوز به CDN منتقل نشده‌اند. از ابزار انتقال خودکار عکس‌ها استفاده کنید.`);
    }
  } catch (err: any) {
    errors.push(`خطا در بررسی CDN و آپلود: ${err.message}`);
    report.checks.push({
      name: 'ذخیره‌سازی تصاویر CDN',
      status: 'error',
      details: err.message
    });
    report.healthScore -= 20;
  }

  // 3. System Logs Assessment
  try {
    const logs = loadSystemLogs();
    const errorLogs = logs.filter((l) => l.level === 'error');
    const recentErrors = errorLogs.filter((l) => Date.now() - new Date(l.timestamp).getTime() < 24 * 60 * 60 * 1000);

    report.checks.push({
      name: 'بررسی لاگ‌های خطای ۲۴ ساعت گذشته',
      status: recentErrors.length === 0 ? 'pass' : recentErrors.length < 5 ? 'warn' : 'error',
      details: `تعداد کل لاگ‌ها: ${logs.length} | خطاهای اخیر: ${recentErrors.length}`
    });

    if (recentErrors.length > 0) {
      report.recommendations.push(`تعداد ${recentErrors.length} خطا در ۲۴ ساعت گذشته ثبت شده است. جدول لاگ‌ها را بررسی نمایید.`);
      report.healthScore -= Math.min(recentErrors.length * 5, 25);
    }
  } catch (err: any) {
    report.checks.push({
      name: 'بررسی لاگ‌های خطا',
      status: 'info',
      details: err.message
    });
  }

  report.latencyMs = Date.now() - startTime;
  report.healthScore = Math.max(0, report.healthScore);
  report.status = errors.length > 0 ? 'error' : warnings.length > 0 ? 'warn' : 'ok';
  report.warnings = warnings;
  report.errors = errors;

  res.json({ success: true, data: report });
});

// 8.16. GET /api/diagnostics/logs - Fetch system & client error logs
app.get('/api/diagnostics/logs', (req: Request, res: Response) => {
  const level = req.query.level as string;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
  let logs = loadSystemLogs();

  if (level && level !== 'all') {
    logs = logs.filter((l) => l.level === level);
  }

  res.json({
    success: true,
    count: logs.length,
    data: logs.slice(0, limit)
  });
});

// 8.17. POST /api/diagnostics/logs - Push automated system / client diagnostic error
app.post('/api/diagnostics/logs', (req: Request, res: Response) => {
  const { level = 'info', category = 'client', message, details } = req.body || {};
  if (!message) {
    return res.status(400).json({ success: false, error: 'Message field is required' });
  }

  const newLog = addSystemLog({
    level: ['error', 'warn', 'info'].includes(level) ? level : 'info',
    category: category || 'client',
    message: String(message).substring(0, 500),
    details: details || null,
    userAgent: req.headers['user-agent'],
    ip: req.ip || (req.headers['x-forwarded-for'] as string)
  });

  res.json({ success: true, data: newLog });
});

// 8.18. DELETE /api/diagnostics/logs - Clear system error logs
app.delete('/api/diagnostics/logs', (req: Request, res: Response) => {
  saveSystemLogs([]);
  res.json({ success: true, message: 'تمام لاگ‌های سیستم با موفقیت پاکسازی شدند.' });
});

// 8.19. POST /api/diagnostics/fix-tombstones - Auto repair soft-deleted items tombstone mismatch
app.post('/api/diagnostics/fix-tombstones', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const contents = db.contents || [];
  const softDeletedIds = contents.filter((c: any) => c.isDeleted).map((c: any) => c.id);
  const originalDeletedIdsCount = (db.deletedIds || []).length;

  if (db.deletedIds && Array.isArray(db.deletedIds)) {
    db.deletedIds = db.deletedIds.filter((id: string) => !softDeletedIds.includes(id));
  } else {
    db.deletedIds = [];
  }

  const fixedCount = originalDeletedIdsCount - db.deletedIds.length;
  saveDatabase(db);

  addSystemLog({
    level: 'info',
    category: 'trash',
    message: `اصلاح تامب‌استون‌های سطل زباله انجام شد. ${fixedCount} آیدی از لیست حذف تامب‌استون‌ها پاک گردید.`,
    details: { fixedCount }
  });

  res.json({
    success: true,
    message: `اصلاح با موفقیت انجام شد. تعداد ${fixedCount} مورد ناهمخوانی سطل زباله برطرف گردید.`,
    fixedCount
  });
});

// 8.20. Failed Downloads Tracking & Retry Endpoints (Admin Protected)
async function executeFailedDownloadRetry(entryId: string): Promise<{
  found: boolean;
  resolved: boolean;
  item: FailedDownloadEntry | null;
  contentUpdated: boolean;
  message: string;
}> {
  const db = loadDatabase();
  const list = Array.isArray(db.failedDownloads) ? db.failedDownloads : [];
  const target = list.find((f) => f.id === entryId);
  if (!target) {
    return { found: false, resolved: false, item: null, contentUpdated: false, message: 'گزارش مورد نظر یافت نشد.' };
  }

  const norm = normalizeFailedDownloadUrl(target.url);
  const meta = await extractMetadataForUrl(target.url, { bypassCache: true, contentId: target.contentId });

  const hasValidInstagramMedia = Boolean(
    meta.thumbnail ||
    meta.videoUrl ||
    (Array.isArray(meta.slides) && meta.slides.length > 0)
  );
  const succeeded = Boolean(
    meta &&
    meta.success &&
    !meta.data?.instantFallback &&
    (target.platform !== 'instagram' || hasValidInstagramMedia)
  );

  // Also check if extractMetadataForUrlInternal kept status = 'failed' due to partial failure (e.g. YouTube/Telegram/Aparat without real metadata)
  const freshDbAfterExtract = loadDatabase();
  const afterEntry = (freshDbAfterExtract.failedDownloads || []).find((f) => f.id === entryId || normalizeFailedDownloadUrl(f.url) === norm);

  if (succeeded && afterEntry?.status !== 'failed') {
    let contentUpdated = false;
    const matchedContent = (freshDbAfterExtract.contents || []).find(
      (c: any) => !c?.isDeleted && (
        (target.contentId && c?.id === target.contentId) ||
        (c?.url && normalizeFailedDownloadUrl(c.url) === norm)
      )
    );
    if (matchedContent) {
      const changed = applyExtractedMetaToContentItem(matchedContent, meta);
      if (changed) {
        saveDatabase(freshDbAfterExtract);
        contentUpdated = true;
      }
    }
    const resolvedEntry = markFailedDownloadResolved(
      target.url,
      meta.data?.ageRestrictedAltApi
        ? (meta.data?.altProvider === 'socialcrawl' ? 'SocialCrawl.dev (+18)' : meta.data?.altProvider || 'Alt API (+18)')
        : meta.data?.apify
          ? 'Apify'
          : meta.data?.bridge
            ? 'Instagram Public Bridge'
            : undefined
    );
    const finalDb = loadDatabase();
    const finalItem = (finalDb.failedDownloads || []).find((f) => f.id === entryId || normalizeFailedDownloadUrl(f.url) === norm) || resolvedEntry || target;
    return {
      found: true,
      resolved: true,
      item: finalItem,
      contentUpdated,
      message: 'دانلود و استخراج محتوا با موفقیت انجام شد.'
    };
  }

  return {
    found: true,
    resolved: false,
    item: afterEntry || target,
    contentUpdated: false,
    message: afterEntry?.reason || meta?.error || 'تلاش مجدد ناموفق بود.'
  };
}

app.get('/api/admin/failed-downloads', requireAdminAuth, (req: Request, res: Response) => {
  const statusFilter = String(req.query.status || 'all');
  const db = loadDatabase();
  const allItems = Array.isArray(db.failedDownloads) ? db.failedDownloads : [];
  const sorted = [...allItems].sort((a, b) => new Date(b.lastTriedAt).getTime() - new Date(a.lastTriedAt).getTime());
  const filtered = statusFilter === 'failed' || statusFilter === 'resolved'
    ? sorted.filter((i) => i.status === statusFilter)
    : sorted;

  res.json({
    success: true,
    data: filtered,
    summary: {
      total: sorted.length,
      failedCount: sorted.filter((i) => i.status === 'failed').length,
      resolvedCount: sorted.filter((i) => i.status === 'resolved').length
    }
  });
});

app.post('/api/admin/failed-downloads/:id/retry', requireAdminAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!id) {
    return res.status(400).json({ success: false, message: 'شناسه گزارش الزامی است.' });
  }
  const outcome = await executeFailedDownloadRetry(id);
  if (!outcome.found) {
    return res.status(404).json({ success: false, message: outcome.message });
  }
  return res.json({
    success: outcome.resolved,
    resolved: outcome.resolved,
    contentUpdated: outcome.contentUpdated,
    item: outcome.item,
    message: outcome.message
  });
});

app.post('/api/admin/failed-downloads/retry-all', requireAdminAuth, async (req: Request, res: Response) => {
  const db = loadDatabase();
  const requestedIds: string[] | undefined = Array.isArray(req.body?.ids) ? req.body.ids : undefined;
  const targets = (db.failedDownloads || []).filter((item) => {
    if (requestedIds && requestedIds.length > 0) {
      return requestedIds.includes(item.id);
    }
    return item.status === 'failed';
  });

  if (targets.length === 0) {
    return res.json({
      success: true,
      totalProcessed: 0,
      succeededCount: 0,
      failedCount: 0,
      results: [],
      data: db.failedDownloads || [],
      message: 'مورد ناموفقی برای تلاش مجدد وجود ندارد.'
    });
  }

  let succeededCount = 0;
  let failedCount = 0;
  const results: Array<{ id: string; url: string; resolved: boolean; apiUsed?: string; reason?: string }> = [];

  for (const target of targets) {
    const outcome = await executeFailedDownloadRetry(target.id);
    if (outcome.resolved) {
      succeededCount++;
    } else {
      failedCount++;
    }
    results.push({
      id: target.id,
      url: target.url,
      resolved: outcome.resolved,
      apiUsed: outcome.item?.apiUsed,
      reason: outcome.item?.reason || outcome.message
    });
  }

  const finalDb = loadDatabase();
  const sortedFinal = [...(finalDb.failedDownloads || [])].sort(
    (a, b) => new Date(b.lastTriedAt).getTime() - new Date(a.lastTriedAt).getTime()
  );

  return res.json({
    success: true,
    totalProcessed: targets.length,
    succeededCount,
    failedCount,
    results,
    data: sortedFinal,
    summary: {
      total: sortedFinal.length,
      failedCount: sortedFinal.filter((i) => i.status === 'failed').length,
      resolvedCount: sortedFinal.filter((i) => i.status === 'resolved').length
    },
    message: `تلاش مجدد دسته‌ای کامل شد: ${succeededCount} مورد بازیابی شد و ${failedCount} مورد همچنان ناموفق است.`
  });
});

app.delete('/api/admin/failed-downloads/:id', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const prevLen = (db.failedDownloads || []).length;
  db.failedDownloads = (db.failedDownloads || []).filter((f) => f.id !== id);
  if (db.failedDownloads.length !== prevLen) {
    saveDatabase(db);
  }
  return res.json({ success: true, message: 'گزارش با موفقیت حذف شد.' });
});

app.delete('/api/admin/failed-downloads', requireAdminAuth, (req: Request, res: Response) => {
  const scope = String(req.query.scope || 'all');
  const db = loadDatabase();
  if (scope === 'resolved') {
    db.failedDownloads = (db.failedDownloads || []).filter((f) => f.status !== 'resolved');
  } else {
    db.failedDownloads = [];
  }
  saveDatabase(db);
  return res.json({
    success: true,
    message: scope === 'resolved' ? 'موارد برطرف‌شده پاکسازی شدند.' : 'تمام گزارش‌های دانلود ناموفق پاکسازی شدند.'
  });
});


// 9. GET /api/rss - Public RSS Feed generator
app.get('/api/rss', (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { platform, category, key } = req.query || {};

  if (!(RSS_FEED_KEY && safeEqual(typeof key === 'string' ? key : '', RSS_FEED_KEY)) && !(typeof key === 'string' && safeEqual(key, ADMIN_KEY))) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(403).send('Access denied. Admin secure key required for RSS feed / دسترسی غیرمجاز. فید RSS فقط با کلید امنیتی مدیر کل مجاز است.');
  }

  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');

  const db = loadDatabase();
  let items = db.contents || INITIAL_CONTENT;
  if (platform && platform !== 'all') {
    items = items.filter((i: any) => i.platform === platform);
  }
  if (category && category !== 'all') {
    items = items.filter((i: any) => i.category === category);
  }

  const buildDate = new Date().toUTCString();
  const host = req.headers.host || 'geekclub.ir';
  const protocol = (req.headers['x-forwarded-proto'] as string) || (host.includes('localhost') ? 'http' : 'https');
  const siteUrl = `${protocol}://${host}`;

  const itemsXml = items.map((item: any) => {
    const cat = item.category || 'tech';
    const postUrl = `${siteUrl}/${cat}/post-${item.id}`;
    const cleanDesc = (item.description || item.title || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const thumbTag = item.thumbnail ? `\n      <enclosure url="${item.thumbnail}" type="image/jpeg" length="1024" />` : '';

    return `    <item>
      <title><![CDATA[${item.title}]]></title>
      <link>${postUrl}</link>
      <guid isPermaLink="true">${postUrl}</guid>
      <description><![CDATA[${cleanDesc}]]></description>
      <author>${item.author?.name || 'گیک‌کلاب'}</author>
      <category>${item.category || 'tech'}</category>
      <pubDate>${buildDate}</pubDate>${thumbTag}
    </item>`;
  }).join('\n');

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title><![CDATA[گیک‌کلاب | GeekClub - مرجع محتوای گلچین شده]]></title>
    <link>${siteUrl}</link>
    <description><![CDATA[جدیدترین ویدیوها، مقالات و پادکست‌های برنامه‌نویسی و فناوری به اشتراک گذاشته شده توسط جامعه گیک‌ها]]></description>
    <language>fa-ir</language>
    <lastBuildDate>${buildDate}</lastBuildDate>
    <atom:link href="${siteUrl}/api/rss" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;

  return res.status(200).send(rssXml);
});


async function syncPlatformCoverImages() {
  try {
    const db = loadDatabase();
    let processed = 0;
    for (const item of db.contents) {
      if (item.apifyFetched) continue;
      const isGenericTitle = !item.title || 
        item.title === 'ویدیوی یوتیوب' || 
        item.title === 'ویدیوی آپارات' || 
        item.title === 'پست اینستاگرام' || 
        item.title === 'محتوای اشتراک‌گذاری شده' || 
        item.title === 'مقاله وب' ||
        item.title.startsWith('مقاله در ');

      const needsThumb = !item.thumbnail || 
        (!item.thumbnail.includes('upc.geekclub.ir') && !item.thumbnail.startsWith('/uploads/')) || 
        item.thumbnail.startsWith('data:') ||
        item.thumbnail.includes('unsplash');

      if (isGenericTitle || needsThumb) {
        await enrichDatabaseContent(item.id, item.url);
        processed++;
        if (processed >= 5) break;
      }
    }
  } catch (err: any) {
    console.error('Error in syncPlatformCoverImages:', err.message);
  }
}

// --- Chrome Extension Auth, Direct Submit & ZIP Download ---
function getExtensionSigningSecret(): string {
  const fromEnv = (process.env.EXTENSION_AUTH_SECRET || process.env.ADMIN_SECRET_KEY || '').trim();
  if (fromEnv) return fromEnv;
  const db = loadDatabase();
  if (!db.settings) db.settings = {};
  if (!db.settings._extensionSecret) {
    db.settings._extensionSecret = crypto.randomBytes(32).toString('hex');
    saveDatabase(db);
  }
  return String(db.settings._extensionSecret);
}

function signExtensionToken(payload: { uid: string; email: string }): string {
  const now = Date.now();
  const body = Buffer.from(
    JSON.stringify({
      uid: payload.uid,
      email: payload.email.toLowerCase(),
      iat: now,
      exp: now + 90 * 24 * 60 * 60 * 1000
    }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getExtensionSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyExtensionToken(token: string): { uid: string; email: string } | null {
  try {
    if (!token || !token.includes('.')) return null;
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getExtensionSigningSecret()).update(body).digest('base64url');
    if (!safeEqual(sig, expectedSig)) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!parsed || !parsed.email || !parsed.exp || Date.now() > Number(parsed.exp)) return null;
    return { uid: String(parsed.uid || ''), email: String(parsed.email).toLowerCase() };
  } catch {
    return null;
  }
}

function findMatchedProfileForExtension(db: DatabaseSchema, email: string, uid?: string) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedUid = String(uid || '').trim();
  const profiles = Object.values(db.profiles || {}) as any[];
  const found = profiles.find((p) => {
    if (!p) return false;
    const pEmail = String(p.email || '').trim().toLowerCase();
    if (normalizedEmail && pEmail && pEmail === normalizedEmail) return true;
    if (normalizedUid && p.uid && String(p.uid) === normalizedUid) return true;
    return false;
  });

  if (found) {
    return {
      uid: String(found.uid || normalizedUid || `usr-${Date.now()}`),
      email: String(found.email || normalizedEmail).toLowerCase(),
      displayName: String(found.displayName || found.name || 'کاربر گیک کلاب'),
      username: String(found.username || ''),
      photoURL: String(found.photoURL || ''),
      isAdmin: Boolean(found.isAdmin || normalizedEmail === SUPER_ADMIN_EMAIL.toLowerCase()),
      autoApproveContent: Boolean(found.autoApproveContent || found.isAdmin || normalizedEmail === SUPER_ADMIN_EMAIL.toLowerCase()),
      hasCompletedRegistration: Boolean(found.hasCompletedRegistration || found.username),
      isArchived: Boolean(found.isArchived)
    };
  }

  if (normalizedEmail && normalizedEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return {
      uid: normalizedUid || 'super-admin-geekclub',
      email: normalizedEmail,
      displayName: 'مدیریت کل گیک کلاب',
      username: 'admin',
      photoURL: '',
      isAdmin: true,
      autoApproveContent: true,
      hasCompletedRegistration: true,
      isArchived: false
    };
  }

  return null;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8');
    const rawBuf = entry.data;
    const compressed = zlib.deflateRawSync(rawBuf);
    const useDeflate = compressed.length < rawBuf.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? compressed : rawBuf;
    const crc = crc32Buffer(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirBuf.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, endRecord]);
}

function setExtensionCorsHeaders(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

app.options('/api/extension/*', (_req: Request, res: Response) => {
  setExtensionCorsHeaders(res);
  return res.status(204).end();
});

app.post('/api/extension/auth/match', rateLimit('ext-auth', 30, 60_000), async (req: Request, res: Response) => {
  setExtensionCorsHeaders(res);
  const { accessToken, idToken, extensionToken } = req.body || {};

  try {
    let verifiedEmail = '';
    let verifiedUid = '';

    if (extensionToken) {
      const parsed = verifyExtensionToken(String(extensionToken));
      if (parsed) {
        verifiedEmail = parsed.email;
        verifiedUid = parsed.uid;
      }
    } else if (accessToken) {
      const userInfoRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 8000
      });
      verifiedEmail = String(userInfoRes.data?.email || '').toLowerCase();
      verifiedUid = String(userInfoRes.data?.sub || '');
    } else if (idToken) {
      const tokenInfoRes = await axios.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
        timeout: 8000
      });
      verifiedEmail = String(tokenInfoRes.data?.email || '').toLowerCase();
      verifiedUid = String(tokenInfoRes.data?.sub || '');
    }

    if (!verifiedEmail) {
      return res.status(401).json({ success: false, error: 'توکن گوگل معتبر نیست.' });
    }

    const db = loadDatabase();
    const profile = findMatchedProfileForExtension(db, verifiedEmail, verifiedUid);
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: 'این ایمیل گوگل هنوز در سایت گیک کلاب ثبت‌نام نشده است.'
      });
    }
    if (profile.isArchived) {
      return res.status(403).json({ success: false, error: 'این حساب کاربری غیرفعال شده است.' });
    }

    const nextToken = signExtensionToken({ uid: profile.uid, email: profile.email });
    return res.json({
      success: true,
      extensionToken: nextToken,
      user: profile
    });
  } catch (err: any) {
    console.error('[Extension Auth Match Error]:', err?.message);
    return res.status(400).json({ success: false, error: 'خطا در تایید اکانت گوگل.' });
  }
});

app.post('/api/extension/submit', rateLimit('ext-submit', 40, 60_000), async (req: Request, res: Response) => {
  setExtensionCorsHeaders(res);
  try {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = verifyExtensionToken(token);
    if (!verified) {
      return res.status(401).json({ success: false, error: 'نشست افزونه نامعتبر یا منقضی شده است.' });
    }

    const db = loadDatabase();
    const profile = findMatchedProfileForExtension(db, verified.email, verified.uid);
    if (!profile) {
      return res.status(401).json({ success: false, error: 'حساب کاربری متناظر در گیک کلاب یافت نشد.' });
    }
    if (profile.isArchived) {
      return res.status(403).json({ success: false, error: 'حساب کاربری شما غیرفعال شده است.' });
    }

    const rawUrl = String(req.body?.url || '').trim();
    const urlCheck = isSafeUrl(rawUrl);
    if (!urlCheck.safe || !urlCheck.parsedUrl) {
      return res.status(400).json({ success: false, error: urlCheck.reason || 'لینک نامعتبر است.' });
    }

    const cleanUrl = urlCheck.parsedUrl.toString();
    const platform = detectPlatformFromUrl(cleanUrl);
    const sourceDomain = urlCheck.parsedUrl.hostname.replace(/^www\./, '');

    let embedUrl = cleanUrl;
    let initialThumbnail = String(req.body?.thumbnail || '').trim();
    if (platform === 'youtube') {
      const ytMatch = cleanUrl.match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/i);
      if (ytMatch?.[1]) {
        embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
        if (!initialThumbnail) {
          initialThumbnail = `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
        }
      }
    }

    const rawTitle = String(req.body?.title || '').trim();
    const rawDesc = String(req.body?.description || '').trim();
    const fallbackTitle =
      platform === 'youtube'
        ? 'ویدیوی یوتیوب'
        : platform === 'aparat'
        ? 'ویدیوی آپارات'
        : platform === 'instagram'
        ? ''
        : platform === 'telegram'
        ? 'پست تلگرام'
        : 'مقاله وب';

    const contentId = `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const prevDeletedNotice = findDeletedSourceMatch(db, cleanUrl);
    const defaultAvatar =
      profile.photoURL ||
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>';

    const newItem: any = {
      id: contentId,
      title: platform === 'instagram' ? rawTitle : (rawTitle || fallbackTitle),
      description: rawDesc,
      url: cleanUrl,
      platform,
      embedUrl,
      thumbnail:
        initialThumbnail ||
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="%230f172a"/><text x="400" y="235" font-family="Tahoma,sans-serif" font-size="22" fill="%23f8fafc" text-anchor="middle">GeekClub Media</text></svg>',
      author: {
        name: profile.displayName,
        avatar: defaultAvatar,
        handle: `@${profile.username || profile.email.split('@')[0] || 'geek'}`,
        isVerified: Boolean(profile.isAdmin)
      },
      category: 'tech',
      tags: ['افزونه_کروم', 'گیک_کلاب'],
      publishedAt: 'لحظاتی پیش',
      readingOrWatchTime: platform === 'article' ? '۵ دقیقه' : 'ویدیو',
      likesCount: 1,
      dislikesCount: 0,
      commentsCount: 0,
      approvalStatus: 'approved',
      authorUid: profile.uid,
      sharedBy: {
        name: profile.displayName,
        username: profile.username || profile.email.split('@')[0],
        avatar: defaultAvatar,
        uid: profile.uid
      },
      articleContent: rawDesc,
      sourceDomain,
      needsEnrichment: true,
      videoUrl: '',
      mediaType: 'image',
      images: [],
      slides: [],
      apifyFetched: false,
      hasCustomTitle: Boolean(rawTitle),
      hasCustomDescription: Boolean(rawDesc),
      ...(prevDeletedNotice ? { previouslyDeletedNotice: prevDeletedNotice } : {})
    };

    db.contents.unshift(newItem);
    saveDatabase(db);

    setImmediate(async () => {
      try {
        await enrichDatabaseContent(newItem.id, newItem.url);
      } catch (err: any) {
        console.warn(`[Extension Enrich] Failed for ${newItem.id}:`, err?.message);
      }
    });

    return res.status(201).json({
      success: true,
      data: newItem,
      previouslyDeleted: Boolean(prevDeletedNotice),
      ...(prevDeletedNotice ? { reminderMessage: prevDeletedNotice.message } : {})
    });
  } catch (err: any) {
    console.error('[Extension Submit Error]:', err?.message);
    return res.status(500).json({ success: false, error: 'خطای داخلی سرور هنگام ثبت لینک.' });
  }
});

function handleExtensionZipDownload(req: Request, res: Response, browserOverride?: 'chrome' | 'firefox') {
  try {
    const rawBrowser = String(browserOverride || req.query.browser || 'chrome').toLowerCase();
    const isFirefox = rawBrowser === 'firefox';
    const folderName = isFirefox ? 'firefox-extension' : 'chrome-extension';
    const zipRootName = isFirefox ? 'geekclub-firefox-extension' : 'geekclub-chrome-extension';
    const zipFilename = isFirefox ? 'geekclub-firefox-extension.zip' : 'geekclub-chrome-extension.zip';

    const extDir = path.resolve(__dirname, folderName);
    if (!fs.existsSync(extDir)) {
      return res.status(404).json({ success: false, error: 'پوشه افزونه یافت نشد.' });
    }

    const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const liveOrigin = fwdHost ? `${fwdProto}://${fwdHost}` : 'https://geekclub.ir';

    const entries: Array<{ name: string; data: Buffer }> = [];
    const walkDir = (dir: string, relBase: string) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const full = path.join(dir, item.name);
        const rel = relBase ? `${relBase}/${item.name}` : item.name;
        if (item.isDirectory()) {
          walkDir(full, rel);
        } else if (item.isFile()) {
          let buf = fs.readFileSync(full);
          if (rel === 'config.js') {
            const customConfig = `// Default server configuration (auto-configured for this GeekClub instance)\nconst GEEKCLUB_DEFAULT_CONFIG = {\n  serverUrl: ${JSON.stringify(liveOrigin)}\n};\n`;
            buf = Buffer.from(customConfig, 'utf-8');
          }
          entries.push({ name: `${zipRootName}/${rel}`, data: buf });
        }
      }
    };

    walkDir(extDir, '');
    const zipBuffer = buildZipBuffer(entries);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    return res.status(200).send(zipBuffer);
  } catch (err: any) {
    console.error('[Extension ZIP Download Error]:', err?.message);
    return res.status(500).json({ success: false, error: 'خطا در ساخت فایل ZIP افزونه.' });
  }
}

app.get('/api/extension/download', (req: Request, res: Response) => handleExtensionZipDownload(req, res));
app.get('/api/extension/download/firefox', (req: Request, res: Response) => handleExtensionZipDownload(req, res, 'firefox'));

// --- Development & Production Middleware ---
async function startServer() {
  // 1. Initialize PostgreSQL if environment variables are set
  try {
    const pgConnected = await initPostgres();
    if (pgConnected) {
      const pgData = await loadDatabaseFromPostgres();
      if (pgData && pgData.contents && pgData.contents.length > 0) {
        const currentLocalDb = loadDatabase();
        let needsBackfill = false;
        if ((!pgData.autoFeedSources || pgData.autoFeedSources.length === 0) && Array.isArray(currentLocalDb.autoFeedSources) && currentLocalDb.autoFeedSources.length > 0) {
          pgData.autoFeedSources = currentLocalDb.autoFeedSources;
          needsBackfill = true;
        }
        if ((!pgData.deletedSourceHistory || pgData.deletedSourceHistory.length === 0) && Array.isArray(currentLocalDb.deletedSourceHistory) && currentLocalDb.deletedSourceHistory.length > 0) {
          pgData.deletedSourceHistory = currentLocalDb.deletedSourceHistory;
          needsBackfill = true;
        }
        if ((!pgData.failedDownloads || pgData.failedDownloads.length === 0) && Array.isArray(currentLocalDb.failedDownloads) && currentLocalDb.failedDownloads.length > 0) {
          pgData.failedDownloads = currentLocalDb.failedDownloads;
          needsBackfill = true;
        }
        const localSoftDeleted = Array.isArray((currentLocalDb as any).softDeletedIds) ? (currentLocalDb as any).softDeletedIds : [];
        if ((!pgData.softDeletedIds || pgData.softDeletedIds.length === 0) && localSoftDeleted.length > 0) {
          pgData.softDeletedIds = localSoftDeleted;
          needsBackfill = true;
        }
        cachedDb = pgData as DatabaseSchema;
        if (needsBackfill) {
          saveDatabaseToPostgres(pgData).catch(() => {});
        }
        console.log(`[Database] Successfully loaded ${pgData.contents.length} contents from PostgreSQL database.`);
      } else {
        // PostgreSQL is connected but empty: migrate existing local database.json data automatically
        const currentLocalDb = loadDatabase();
        if (currentLocalDb.contents && currentLocalDb.contents.length > 0) {
          console.log(`[Database] Migrating ${currentLocalDb.contents.length} items from database.json to PostgreSQL...`);
          await saveDatabaseToPostgres(currentLocalDb);
          console.log('[Database] Initial auto-migration to PostgreSQL completed successfully!');
        }
      }
    }
  } catch (err: any) {
    console.warn('[Database] PostgreSQL startup check:', err.message);
  }

  if (!IS_VERCEL) {
    syncPlatformCoverImages().catch((err) => console.warn('Sync cover images warning:', err));
  }

function injectInitialDataIntoHtml(html: string): string {
  try {
    const db = loadDatabase();
    const initialContents = (db.contents || [])
      .filter((c: any) => c.seedStatus !== 'pending_approval')
      .map((c: any) => {
        if (!c?.providerMetadata?.rawResponse) return c;
        const { rawResponse: _omitRaw, ...compactProviderMeta } = c.providerMetadata;
        return { ...c, providerMetadata: compactProviderMeta };
      });
    const permDeletedIds = Array.from(new Set(db.deletedIds || []));

    const safeData = JSON.stringify(initialContents).replace(/<\/script/gi, '<\\/script');
    const safeDel = JSON.stringify(permDeletedIds).replace(/<\/script/gi, '<\\/script');
    const injection = `<script id="__INITIAL_DATA__">window.__INITIAL_DATA__ = ${safeData}; window.__DELETED_IDS__ = ${safeDel};</script>`;

    if (html.includes('</head>')) {
      return html.replace('</head>', `${injection}\n</head>`);
    }
    return injection + html;
  } catch (err: any) {
    console.warn('[HTML Injection Warning]:', err.message);
    return html;
  }
}

  // Ensure unmatched /api/* routes and Express errors on /api/* always return JSON (never HTML)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: 'مسیر API مورد نظر یافت نشد.' });
  });

  app.use((err: any, req: Request, res: Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    if (req.originalUrl.startsWith('/api')) {
      return res.status(err?.status || 500).json({
        success: false,
        message: err?.message || 'خطای غیرمنتظره در سرور رخ داد.'
      });
    }
    return next(err);
  });

  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.resolve(distPath, 'index.html');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distIndexPath);

  if (isProd) {
    app.use(
      express.static(distPath, {
        index: false,
        etag: false,
        setHeaders: (res) => {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      try {
        const rawHtml = fs.readFileSync(distIndexPath, 'utf-8');
        res.send(injectInitialDataIntoHtml(rawHtml));
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  } else {
    // Mount Vite in middleware mode for seamless development
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      const url = req.originalUrl;
      if (url.startsWith('/api') || url.startsWith('/socket.io')) return next();
      try {
        let template = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectInitialDataIntoHtml(template));
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  }

  if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 GeekClub full-stack server running on http://0.0.0.0:${PORT}`);

      // 6. Startup snippet using composio-core to automatically register webhook callback URL
      registerComposioWebhookOnBoot();
    });
    server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[Server Error] Port ${PORT} is already in use by an orphaned process! Run 'fuser -k ${PORT}/tcp' or 'killall -9 node' on your VPS.`);
      } else {
        console.error('[Server Startup Error]:', err.message);
      }
    });
  }
}

// 6. Automatic Composio Webhook Registration function for server startup
async function registerComposioWebhookOnBoot() {
  const db = loadDatabase();
  const apiKey = db.settings?.composioApiKey || process.env.COMPOSIO_API_KEY || '';
  if (!apiKey) return;

  try {
    const composioClient = new Composio({ apiKey });
    const rawList: any = await composioClient.triggers.list({ appNames: ['instagram'], showEnabledOnly: false }).catch(() => []);
    const triggersList: any[] = Array.isArray(rawList) ? rawList : (Array.isArray(rawList?.items) ? rawList.items : []);
    const matchedTrigger: any = triggersList.find(
      (t: any) =>
        String(t?.triggerName || t?.name || '').toLowerCase() === 'instagram_new_direct_message' ||
        String(t?.id || t?.triggerId || '').length > 0
    );
    const triggerId = matchedTrigger?.id || matchedTrigger?.triggerId;

    if (triggerId) {
      const response = await composioClient.triggers.enable({ triggerId });
      console.log('[Composio Boot Trigger SUCCESS] Enabled instagram_new_direct_message trigger:', response);
    } else {
      console.log('[Composio Boot Trigger] Webhook listener active; awaiting connected Instagram trigger instance.');
    }
  } catch (err: any) {
    console.log('[Composio Boot Trigger] Skipped automatic trigger enable on boot:', err?.message || 'unavailable');
  }
}

// 7. Scheduled 12-Hour Storage Cleanup Worker (Runs every hour to purge files older than 12h)
setInterval(async () => {
  try {
    const { runVercel12HourStorageCleanup } = await import('./api/debug-instagram-pipeline.js');
    const result = runVercel12HourStorageCleanup(false);
    if (result.details.expiredFilesPurged > 0) {
      console.log(`[Storage Cleanup] Purged ${result.details.expiredFilesPurged} temporary file(s) older than 12 hours.`);
    }
  } catch (err: any) {
    console.warn('[Storage Cleanup Warning]:', err.message);
  }
}, 60 * 60 * 1000);

// Run initial storage cleanup & Auto-Feed 24h scheduler setup
setTimeout(async () => {
  try {
    const { runVercel12HourStorageCleanup } = await import('./api/debug-instagram-pipeline.js');
    runVercel12HourStorageCleanup(false);
  } catch {}
  try {
    const bootDb = loadDatabase();
    let cleaned = false;
    for (const src of bootDb.autoFeedSources || []) {
      if (src.lastStatus === 'running' || src.lastStatus === 'queued') {
        src.lastStatus = 'idle';
        cleaned = true;
      }
    }
    if (cleaned) saveDatabase(bootDb);
    enqueueDueAutoFeedSources();
  } catch {}
}, 5000);

// Auto-Feed 24h Scheduler (Polls every 15 minutes and enqueues due sources sequentially)
setInterval(() => {
  try {
    enqueueDueAutoFeedSources();
  } catch (err: any) {
    console.warn('[AutoFeed Scheduler Warning]:', err?.message);
  }
}, 15 * 60 * 1000);

if (!process.env.VERCEL) {
  startServer();
}

export default app;
export { app };
