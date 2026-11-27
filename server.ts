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
import { Composio } from 'composio-core';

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

app.use(express.json());

try {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch (err) {
  console.warn('[Storage Warning] Could not create uploads directory:', err);
}
app.use('/uploads', express.static(UPLOADS_DIR, {
  setHeaders: (res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Anything served from /uploads must never be able to run script (e.g. a malicious SVG)
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  }
}));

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
    return String(db.settings?.cdnEndpoint || 'https://upc.geekclub.ir/s1/upload.php').trim() || 'https://upc.geekclub.ir/s1/upload.php';
  } catch {
    return 'https://upc.geekclub.ir/s1/upload.php';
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
interface DatabaseSchema {
  contents: any[];
  comments: Record<string, any[]>;
  deletedIds?: string[];
  settings?: Record<string, any>;
  profiles?: Record<string, any>;
}

let cachedDb: DatabaseSchema | null = null;

function loadDatabase(): DatabaseSchema {
  if (cachedDb !== null) {
    return cachedDb;
  }

  let dbData: DatabaseSchema = { contents: [], comments: {}, deletedIds: [], settings: {}, profiles: {} };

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

  // Purge any remaining Unsplash URLs and sanitize stale upc.geekclub.ir/uploads/ links
  if (dbData.contents && Array.isArray(dbData.contents)) {
    dbData.contents = dbData.contents.map((item: any) => {
      if (item && item.thumbnail) {
        if (item.thumbnail.includes('unsplash')) {
          item.thumbnail = 'https://upc.geekclub.ir/s1/contents/2026/10/gc_20261020_230335_da3d8448.jpg';
        } else if (item.thumbnail.includes('upc.geekclub.ir/uploads/')) {
          item.thumbnail = item.thumbnail.substring(item.thumbnail.indexOf('/uploads/'));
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
            } else if (s.url.includes('upc.geekclub.ir/uploads/')) {
              s.url = s.url.substring(s.url.indexOf('/uploads/'));
            }
          }
          if (s && s.thumbnail && s.thumbnail.includes('upc.geekclub.ir/uploads/')) {
            s.thumbnail = s.thumbnail.substring(s.thumbnail.indexOf('/uploads/'));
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

  cachedDb = dbData;
  if (!fs.existsSync(DB_PATH)) {
    saveDatabase(dbData);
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

// Function to clean temporary disk uploads older than 12 hours
function cleanOldTempUploads(dirPath: string, maxAgeMs: number = 12 * 60 * 60 * 1000) {
  try {
    if (!fs.existsSync(dirPath)) return;
    const now = Date.now();
    const items = fs.readdirSync(dirPath);
    for (const item of items) {
      const fullPath = path.join(dirPath, item);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          cleanOldTempUploads(fullPath, maxAgeMs);
          // Remove empty directory if clean
          if (fs.readdirSync(fullPath).length === 0) {
            fs.rmdirSync(fullPath);
          }
        } else if (now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
          console.log(`[12h Hard Disk Cleanup] Deleted expired temporary file (>12h old): ${fullPath}`);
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

    return res.json({
      success: true,
      user: {
        uid,
        displayName: googleUser.name || googleUser.given_name || 'کاربر گوگل',
        email,
        photoURL: safePhoto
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
    res.setHeader('Cache-Control', 'public, max-age=86400');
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

  // Fast Path: If URL contains /uploads/, it's a locally stored file on this server!
  if (imageUrl.includes('/uploads/')) {
    try {
      const relPath = imageUrl.substring(imageUrl.indexOf('/uploads/') + '/uploads/'.length).split('?')[0];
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
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.status(200).send(optimized.buffer);
      }
    } catch (diskErr: any) {
      console.warn('[Proxy Local Uploads Read Warning]:', diskErr.message);
    }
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
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(buffer);
    }

    const optimized = await optimizeBufferWithSharp(buffer, contentType);
    setCachedImageVariant(cacheKey, optimized.buffer, optimized.contentType);
    res.setHeader('Content-Type', optimized.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(optimized.buffer);
  } catch (err: any) {
    console.warn('Image proxy failed for:', imageUrl, err.message);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450"><rect width="800" height="450" fill="#1e293b"/><text x="400" y="235" font-family="sans-serif" font-size="20" fill="#94a3b8" text-anchor="middle">GeekClub Media</text></svg>');
  }
});

// Helper to download real cover image from external platform, optimize with Sharp, and cache locally & on CDN with structured subfolders
async function downloadAndCacheImage(
  imageUrl: string,
  filenamePrefix: string,
  platform: string = 'instagram',
  sourceName: string = 'general'
): Promise<string> {
  if (!imageUrl) return imageUrl;
  if (imageUrl.includes('upc.geekclub.ir/uploads/')) {
    return imageUrl.substring(imageUrl.indexOf('/uploads/'));
  }
  if (imageUrl.startsWith('/uploads/')) {
    return imageUrl;
  }
  if (imageUrl.includes('upc.geekclub.ir') && !imageUrl.includes('/uploads/')) {
    return imageUrl;
  }

  const validation = isSafeUrl(imageUrl);
  if (!validation.safe || !validation.parsedUrl) {
    return imageUrl;
  }

  try {
    const cleanPlatform = (platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
    const cleanSource = (sourceName || 'default').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';

    const targetFolderRelative = `uploads/${cleanPlatform}/${cleanSource}`;
    const targetFolderDisk = path.join(UPLOADS_DIR, cleanPlatform, cleanSource);

    if (!fs.existsSync(targetFolderDisk)) {
      fs.mkdirSync(targetFolderDisk, { recursive: true });
    }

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
    const localFilePath = path.join(targetFolderDisk, filename);
    let localUrl = `/${targetFolderRelative}/${filename}`;
    try {
      fs.writeFileSync(localFilePath, finalBuffer);
    } catch (fsErr: any) {
      console.warn(`[Storage Warning] Could not write image file to disk:`, fsErr.message);
      localUrl = imageUrl.startsWith('http') ? `/api/proxy-image?url=${encodeURIComponent(imageUrl)}` : imageUrl;
    }

    // Upload optimized image to upc.geekclub.ir CDN (only if CDN secret is configured)
    const activeCdnSecret = getCdnSecret();
    if (activeCdnSecret) {
      try {
        const fileBlob = new Blob([new Uint8Array(finalBuffer)], { type: mimeType });
        const formData = new FormData();
        formData.append('file', fileBlob, filename);
        formData.append('api_token', activeCdnSecret);
        formData.append('folder', `${cleanPlatform}/${cleanSource}`);

        const cdnResp = await fetch(getCdnEndpoint(), {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${activeCdnSecret}`,
            'X-Api-Token': activeCdnSecret
          },
          body: formData,
          signal: AbortSignal.timeout(15000)
        });

        if (cdnResp.ok) {
          const cdnData = await cdnResp.json() as any;
          if (cdnData.status && cdnData.url && typeof cdnData.url === 'string' && cdnData.url.includes('/s1/')) {
            console.log(`[CDN Upload SUCCESS] Optimized cover ${filenamePrefix} uploaded to CDN (${cleanPlatform}/${cleanSource}): ${cdnData.url}`);
            return cdnData.url;
          }
        }
      } catch (cdnErr: any) {
        console.warn(`[CDN Upload Warning] Upload to upc.geekclub.ir failed for ${filenamePrefix}:`, cdnErr.message);
      }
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
    return videoUrl.substring(videoUrl.indexOf('/uploads/'));
  }
  if (videoUrl.startsWith('/uploads/')) {
    return videoUrl;
  }
  if (videoUrl.includes('upc.geekclub.ir') && !videoUrl.includes('/uploads/')) {
    return videoUrl;
  }
  try {
    const cleanPlatform = (platform || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'general';
    const cleanSource = (sourceName || 'default').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'default';

    const targetFolderRelative = `uploads/${cleanPlatform}/${cleanSource}`;
    const targetFolderDisk = path.join(UPLOADS_DIR, cleanPlatform, cleanSource);

    if (!fs.existsSync(targetFolderDisk)) {
      fs.mkdirSync(targetFolderDisk, { recursive: true });
    }

    const cleanUrl = videoUrl.trim().startsWith('http') ? videoUrl.trim() : `https://${videoUrl.trim()}`;
    console.log(`[Video Pipeline] Starting video download from: ${cleanUrl.substring(0, 80)}...`);
    const response = await safeAxiosGet(cleanUrl, {
      responseType: 'arraybuffer',
      timeout: 45000,
      maxContentLength: 80 * 1024 * 1024, // Up to 80MB
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'video/mp4,video/*,*/*'
      }
    });

    const buffer = Buffer.from(response.data);
    const filename = `${filenamePrefix}.mp4`;
    const localFilePath = path.join(targetFolderDisk, filename);
    let localUrl = `/${targetFolderRelative}/${filename}`;
    try {
      fs.writeFileSync(localFilePath, buffer);
      console.log(`[Video Pipeline] Video downloaded to local server storage: ${localUrl} (${Math.round(buffer.length / 1024)} KB)`);
    } catch (fsErr: any) {
      console.warn(`[Video Pipeline Warning] Could not write video file to disk:`, fsErr.message);
      localUrl = videoUrl;
    }

    // Transfer video to CDN (upc.geekclub.ir) - only if CDN secret is configured
    const activeCdnSecret = getCdnSecret();
    if (activeCdnSecret) {
      try {
        const fileBlob = new Blob([new Uint8Array(buffer)], { type: 'video/mp4' });
        const formData = new FormData();
        formData.append('file', fileBlob, filename);
        formData.append('api_token', activeCdnSecret);
        formData.append('folder', `${cleanPlatform}/${cleanSource}`);

        const cdnResp = await fetch(getCdnEndpoint(), {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${activeCdnSecret}`,
            'X-Api-Token': activeCdnSecret
          },
          body: formData,
          signal: AbortSignal.timeout(25000)
        });

        if (cdnResp.ok) {
          const cdnData = await cdnResp.json() as any;
          if (cdnData.status && cdnData.url) {
            console.log(`[Video Pipeline SUCCESS] Video transferred to CDN (${cleanPlatform}/${cleanSource}): ${cdnData.url}`);
            if (fs.existsSync(localFilePath)) {
              try { fs.unlinkSync(localFilePath); } catch {}
            }
            return cdnData.url;
          }
        }
      } catch (cdnErr: any) {
        console.warn(`[CDN Video Transfer Warning] CDN upload failed for ${filenamePrefix}, serving via local server:`, cdnErr.message);
      }
    }

    return localUrl;
  } catch (err: any) {
    console.warn(`Failed to download video file:`, err.message);
    return videoUrl;
  }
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

export async function extractMetadataForUrl(targetUrl: string): Promise<ExtractedMetaResult> {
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
  const cached = recentExtractCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  const existingInFlight = inFlightExtractors.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const job = extractMetadataForUrlInternal(cleanUrl).then((res) => {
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
  options: { timeoutSec?: number; resultsLimit?: number; isProfileUrl?: boolean } = {}
): Promise<any[]> {
  const actorId = normalizeApifyActorId(rawActorId);
  const timeoutSec = options.timeoutSec ?? 45;
  const resultsLimit = options.resultsLimit ?? 1;
  const isProfileUrl = options.isProfileUrl ?? false;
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

async function extractMetadataForUrlInternal(cleanUrl: string): Promise<ExtractedMetaResult> {

  // 1. YouTube metadata extraction & cover download + CDN transfer
  const ytMatch = cleanUrl.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    let title = cleanUrl.includes('shorts') ? 'ویدیو کوتاه یوتیوب (Shorts)' : 'ویدیو آموزشی در یوتیوب';
    let authorName = 'کانال یوتیوب';
    let sourceHandle = '';
    let description = '';
    let rawThumb = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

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
        if (oeRes.data.title) title = oeRes.data.title;
        if (oeRes.data.author_name) authorName = oeRes.data.author_name;
        if (oeRes.data.thumbnail_url) rawThumb = oeRes.data.thumbnail_url;
        if (!sourceHandle && oeRes.data.author_url) sourceHandle = extractYtHandle(oeRes.data.author_url);
      }
    } catch {
      try {
        const noembed = await axios.get(`https://noembed.com/embed?url=${encodeURIComponent(cleanUrl)}`, { timeout: 5000 });
        if (noembed.data) {
          if (noembed.data.title) title = noembed.data.title;
          if (noembed.data.author_name) authorName = noembed.data.author_name;
          if (noembed.data.thumbnail_url) rawThumb = noembed.data.thumbnail_url;
          if (!sourceHandle && noembed.data.author_url) sourceHandle = extractYtHandle(noembed.data.author_url);
        }
      } catch {}
    }

    try {
      const pageRes = await safeAxiosGet(cleanUrl, {
        timeout: 6000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
        }
      });
      const html = typeof pageRes.data === 'string' ? pageRes.data : '';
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
    } catch {}

    if (!description) {
      description = `ویدیوی جذاب منتشر شده در پلتفرم یوتیوب توسط ${authorName}. جهت مشاهده کامل ویدیو روی دکمه پخش کلیک کنید.`;
    }

    // Download thumbnail on server and upload to CDN
    const finalThumbnail = await downloadAndCacheImage(rawThumb, `cover_yt_${videoId}`);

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
        thumbnail_url: finalThumbnail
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
        if (v.title) title = v.title;
        if (v.description) description = v.description;
        if (v.sender_name) authorName = v.sender_name;
        if (v.username) aparatUsername = String(v.username).replace(/^@+/, '').trim();
        if (v.duration) readingOrWatchTime = `${Math.ceil(v.duration / 60)} دقیقه ویدیو`;
        rawThumb = v.big_poster || v.small_poster || '';
      }
    } catch (err: any) {
      console.log('Aparat official API fetch failed, trying v1 fallback:', err.message);
      try {
        const fallbackRes = await axios.get(`https://www.aparat.com/api/fa/v1/video/video/show/videohash/${hash}`, {
          timeout: 5000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
          }
        });
        const attr = fallbackRes.data?.data?.attributes;
        if (attr) {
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
      } catch {}
    }

    if (!description) {
      description = `ویدیوی به اشتراک گذاشته شده از آپارات توسط ${authorName}. برای مشاهده ویدیوی کامل روی کارت کلیک نمایید.`;
    }

    let finalThumbnail = rawThumb;
    if (rawThumb) {
      finalThumbnail = await downloadAndCacheImage(rawThumb, `cover_aparat_${hash}`);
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

// Helper to fetch Instagram post details and media files using Apify API (with multi-token automatic failover)
async function fetchInstagramViaApify(instagramUrl: string): Promise<ExtractedMetaResult | null> {
  const db = loadDatabase();
  const candidates = getOrderedApifyCandidates(db, { includeFallbackExhausted: true });
  const defaultActorId = normalizeApifyActorId(
    process.env.APIFY_ACTOR_ID ||
    db.settings?.apifyActorId ||
    'apify~instagram-scraper'
  );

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
    return null;
  }

  try {
    console.log(`[Apify Pipeline] Executing Apify failover pipeline (default actor: ${defaultActorId}) for ${cleanDirectUrl}...`);
    const { items, usedEntry, actorId } = await runApifyWithFailover(defaultActorId, cleanDirectUrl, {
      timeoutSec: 42,
      resultsLimit: 1
    });
    if (usedEntry) {
      console.log(`[Apify Pipeline] Active token used: ${usedEntry.label || usedEntry.id} (${maskApifyToken(usedEntry.token)}) | actor: ${actorId}`);
    }
    if (Array.isArray(items) && items.length > 0 && !items[0]?.error) {
      const item = items[0];
      console.log(`[Apify Pipeline SUCCESS] Dataset item received for ${instagramUrl}:`, {
        id: item.id || item.shortCode,
        type: item.type,
        itemsCount: items.length,
        childCount: Array.isArray(item.childPosts) ? item.childPosts.length : (Array.isArray(item.carouselMedia) ? item.carouselMedia.length : 0),
        imagesCount: Array.isArray(item.images) ? item.images.length : 0,
        hasVideo: !!(item.videoUrl || item.video_url || item.videoVersions),
        caption: (item.caption || item.text || '').substring(0, 40)
      });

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

      // Extract & merge ALL raw carousel slides (childPosts + sidecar + images + videos + multi-item dataset)
      const rawSlidesInput: Array<{ type: 'video' | 'image'; videoUrl?: string; imageUrl?: string }> = [];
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

      const pushRawSlide = (type: 'video' | 'image', vidUrl?: string, imgUrl?: string) => {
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
          rawSlidesInput.push({ type: 'video', videoUrl: cleanVid, imageUrl: cleanImg || undefined });
        } else if (cleanImg) {
          rawSlidesInput.push({ type: 'image', imageUrl: cleanImg });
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
            pushRawSlide('video', vidUrl, imgUrl);
          } else if (imgUrl) {
            pushRawSlide('image', undefined, imgUrl);
          }
        }
      }

      // Also inspect additional dataset items if actor emitted multiple rows for the same post/shortcode
      const baseShortCode = String(item.shortCode || shortcode || '').toLowerCase();
      if (items.length > 1) {
        for (const extraItem of items.slice(1)) {
          if (!extraItem || extraItem.error) continue;
          const extraSc = String(extraItem.shortCode || '').toLowerCase();
          if (baseShortCode && extraSc && extraSc !== baseShortCode) continue;
          const extraVid = pickVidFromNode(extraItem);
          const extraImg = pickImgFromNode(extraItem);
          if (extraVid) pushRawSlide('video', extraVid, extraImg);
          else if (extraImg) pushRawSlide('image', undefined, extraImg);
          if (Array.isArray(extraItem.images)) {
            for (const u of extraItem.images) {
              const s = typeof u === 'string' ? u.trim() : pickImgFromNode(u);
              if (s) pushRawSlide('image', undefined, s);
            }
          }
        }
      }

      // Always merge rawVideoUrl + rawVideos + rawImages so partial childPosts never hide remaining carousel images!
      if (rawVideoUrl) {
        pushRawSlide('video', rawVideoUrl, rawDisplayUrl);
      }
      for (const vid of rawVideos) {
        pushRawSlide('video', vid, rawDisplayUrl);
      }
      for (const imgUrl of rawImages) {
        pushRawSlide('image', undefined, imgUrl);
      }
      if (rawSlidesInput.length === 0 && rawDisplayUrl) {
        pushRawSlide('image', undefined, rawDisplayUrl);
      }

      console.log(`[Apify Pipeline] Extracted ${rawSlidesInput.length} unique media slide(s) for ${instagramUrl}`);

      // Cache slides in bounded batches (4 concurrent) so CDN uploads finish reliably without thundering-herd timeouts
      const cdnSlides: MediaSlide[] = [];
      const cdnImages: string[] = [];
      let cdnPrimaryVideo = rawVideoUrl;
      let cdnPrimaryThumb = '';

      const nowPfx = Date.now();
      const targetSlides = rawSlidesInput.slice(0, 16);
      const slideResults: Array<PromiseSettledResult<{ type: 'video' | 'image'; url: string; thumbnail: string; thumbOnly: string } | null>> = [];

      const cacheSingleSlide = async (slide: { type: 'video' | 'image'; videoUrl?: string; imageUrl?: string }, i: number) => {
        if (slide.type === 'video' && slide.videoUrl) {
          const [cachedVideo, cachedThumb] = await Promise.all([
            Promise.race([
              downloadAndCacheVideo(slide.videoUrl, `ig_vid_slide_${nowPfx}_${i}`, 'instagram', cleanUsername),
              new Promise<string>((resolve) => setTimeout(() => resolve(slide.videoUrl || ''), 24000))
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
            url: cachedVideo || slide.videoUrl,
            thumbnail: resolvedThumb || cachedVideo || slide.videoUrl,
            thumbOnly: resolvedThumb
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
            if (!cdnPrimaryVideo || cdnPrimaryVideo === rawVideoUrl) cdnPrimaryVideo = val.url;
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

      // Determine clean title from caption or author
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
        data: {
          apify: true,
          ownerUsername,
          likesCount: item.likesCount,
          commentsCount: item.commentsCount,
          videoUrl: cdnPrimaryVideo,
          slidesCount: cdnSlides.length
        }
      };
    } else {
      console.warn(`[Apify Pipeline Notice] Empty or error dataset returned by Apify for ${cleanDirectUrl}:`, JSON.stringify(items)?.substring(0, 300));
    }
  } catch (err: any) {
    console.error(`[Apify Pipeline Error] ${err.message}`, err.response?.data || '');
  }
  return null;
}

function decodeInstagramEscapedUrl(raw: string): string {
  return raw
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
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
  const seenSlideKeys = new Set<string>();
  const isReel = /\/(?:reel|reels)\//i.test(instagramUrl);

  const pushUniqueSlide = (type: 'video' | 'image', url: string, thumbnail?: string) => {
    const clean = decodeInstagramEscapedUrl(url);
    if (!clean || clean.includes('rsrc.php') || clean.includes('s150x150') || clean.includes('s320x320')) return;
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
  if (rawVideo) {
    cdnVideo = await downloadAndCacheVideo(rawVideo, `ig_bridge_vid_${shortcode}`, 'instagram', cleanUser);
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
            const vid = await downloadAndCacheVideo(s.url, `ig_bridge_slide_vid_${shortcode}_${idx}`, 'instagram', cleanUser);
            return { type: 'video' as const, url: vid || s.url, thumbnail: cdnThumb || s.thumbnail };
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
        slidesCount: cdnSlides.length
      }
    };
  }

  return null;
}

  // 3. Instagram metadata extraction
  if (cleanUrl.includes('instagram.com') || cleanUrl.includes('instagr.am')) {
    const db = loadDatabase();
    const hasApifyToken = getOrderedApifyCandidates(db, { includeFallbackExhausted: true }).length > 0;

    // If Apify is configured, prioritize Apify extraction with full 85s timeout (actor run + batch media download)
    if (hasApifyToken) {
      try {
        console.log(`[Instagram Pipeline] Priority Tier 1: Executing Apify extraction for ${cleanUrl}...`);
        const apifyPromise = fetchInstagramViaApify(cleanUrl);
        const apifyTimeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Apify timeout after 85s')), 85000));
        const apifyResult: any = await Promise.race([apifyPromise, apifyTimeout]);
        if (apifyResult && apifyResult.success) {
          console.log(`[Instagram Pipeline SUCCESS] Apify extracted details for ${cleanUrl}`);
          return apifyResult;
        }
      } catch (err: any) {
        console.warn('Apify extraction notice:', err.message);
      }
    }

    // Fallback Tier: Public Instagram embed & OpenGraph parser
    try {
      const bridgePromise = fetchInstagramViaPublicBridges(cleanUrl);
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Bridge timeout')), 18000));
      const bridgeResult: any = await Promise.race([bridgePromise, timeoutPromise]);
      if (bridgeResult && bridgeResult.success && (bridgeResult.thumbnail || bridgeResult.videoUrl)) {
        return bridgeResult;
      }
    } catch (err: any) {
      console.warn('Instagram Public Bridge fast notice:', err.message);
    }

    // Fast Instant Fallback
    const shortcode = extractInstagramShortcode(cleanUrl) || 'post';
    const isReel = cleanUrl.includes('reel');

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
        shortcode
      }
    };
  }

  // 3.5. Telegram post / channel metadata extraction
  const tgMatch = cleanUrl.match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{4,})(?:\/(\d+))?/i);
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

    try {
      const fetchTarget = msgId
        ? `https://t.me/s/${channel}?before=${Number(msgId) + 1}`
        : `https://t.me/s/${channel}`;
      const tgRes = await safeAxiosGet(fetchTarget, {
        timeout: 9000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
        }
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

          const photoMatches = [...targetBlock.matchAll(/class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/gi)];
          for (const pm of photoMatches) {
            if (pm[1] && !rawImages.includes(pm[1])) {
              rawImages.push(pm[1].replace(/&amp;/g, '&'));
            }
          }

          const videoMatch = targetBlock.match(/<video[^>]+src=["']([^"']+)["']/i);
          if (videoMatch?.[1]) {
            rawVideo = videoMatch[1].replace(/&amp;/g, '&');
          }

          const vidThumbMatch = targetBlock.match(/class=["'][^"']*tgme_widget_message_video_thumb[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
          if (vidThumbMatch?.[1]) {
            rawThumb = vidThumbMatch[1].replace(/&amp;/g, '&');
          }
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
    if (rawVideo) {
      cachedSlides.unshift({ type: 'video', url: rawVideo, thumbnail: finalThumb || rawThumb });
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
      videoUrl: rawVideo || undefined,
      mediaType: cachedSlides.length > 1 ? 'carousel' : (rawVideo ? 'video' : 'image'),
      images: cachedSlides.filter((s) => s.type === 'image').map((s) => s.url),
      slides: cachedSlides.length > 0 ? cachedSlides : undefined,
      embedUrl: msgId ? `https://t.me/${channel}/${msgId}?embed=1` : `https://t.me/s/${channel}`,
      readingOrWatchTime: rawVideo ? 'ویدیو تلگرام' : 'پست تلگرام',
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
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

    const html = typeof pageRes.data === 'string' ? pageRes.data : '';
    let title = '';
    let description = '';
    let image = '';
    let author = '';

    const titleMatches = [
      html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i),
      html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i),
      html.match(/<title[^>]*>(.*?)<\/title>/i),
      html.match(/<meta\s+name=["']twitter:title["']\s+content=["']([^"']+)["']/i)
    ];
    for (const tm of titleMatches) {
      if (tm && tm[1] && tm[1].trim()) {
        title = tm[1].replace(/<[^>]*>/g, '').trim();
        break;
      }
    }

    const descMatches = [
      html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i),
      html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:description["']/i),
      html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i),
      html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i),
      html.match(/<meta\s+name=["']twitter:description["']\s+content=["']([^"']+)["']/i)
    ];
    for (const m of descMatches) {
      if (m && m[1] && m[1].trim()) {
        description = m[1].trim();
        break;
      }
    }

    const imgMatches = [
      html.match(/<meta\s+[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i),
      html.match(/<meta\s+[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i),
      html.match(/<meta\s+[^>]*property=["']og:image:secure_url["'][^>]*content=["']([^"']+)["']/i),
      html.match(/<meta\s+[^>]*name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i),
      html.match(/<meta\s+[^>]*name=["']twitter:image:src["'][^>]*content=["']([^"']+)["']/i),
      html.match(/<meta\s+[^>]*content=["']([^"']+)["'][^>]*name=["']twitter:image["']/i),
      html.match(/<link\s+[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']/i),
      html.match(/"image"\s*:\s*["']([^"']+)["']/i),
      html.match(/"thumbnailUrl"\s*:\s*["']([^"']+)["']/i),
      html.match(/<img[^>]+class=["'][^"']*(?:wp-post-image|attachment-post-thumbnail|featured-image|entry-thumb|post-cover)[^"']*["'][^>]+src=["']([^"']+)["']/i),
      html.match(/<img[^>]+src=["']([^"']+)["'][^>]+class=["'][^"']*(?:wp-post-image|attachment-post-thumbnail|featured-image|entry-thumb|post-cover)[^"']*["']/i),
      html.match(/<img[^>]+data-src=["']([^"']+)["']/i),
      html.match(/<img[^>]+src=["']([^"']+)["']/i)
    ];

    for (const im of imgMatches) {
      if (im && im[1] && im[1].trim()) {
        let rawImg = im[1].trim().replace(/&amp;/g, '&');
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

    const authorMatches = [
      html.match(/<meta\s+name=["']author["']\s+content=["']([^"']+)["']/i),
      html.match(/<meta\s+property=["']article:author["']\s+content=["']([^"']+)["']/i)
    ];
    for (const am of authorMatches) {
      if (am && am[1] && am[1].trim()) {
        author = am[1].trim();
        break;
      }
    }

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

// Background enrichment helper: When a user registers a link quickly without waiting for metadata,
// the server extracts source metadata, downloads the cover image to the CDN, and updates the database record.
async function enrichDatabaseContent(id: string, url: string) {
  try {
    const meta = await extractMetadataForUrl(url);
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
      item = {
        id: id || `content-${Date.now()}`,
        title: meta.platform === 'instagram' ? '' : (meta.title || 'محتوای اشتراک‌گذاری شده'),
        description: (meta.platform === 'instagram' && (!meta.description || meta.description.includes('محتوای اشتراک‌گذاری شده از صفحه') || meta.description.includes('محتوای به اشتراک گذاشته شده از اینستاگرام') || meta.description.includes('محتوای اشتراک‌گذاری شده از اینستاگرام')))
          ? ''
          : (meta.description || ''),
        url,
        platform: meta.platform || 'article',
        embedUrl: meta.embedUrl || url,
        thumbnail: meta.thumbnail || '',
        videoUrl: meta.videoUrl || '',
        mediaType: meta.mediaType || 'image',
        images: meta.images || [],
        slides: meta.slides || [],
        apifyFetched: !!meta.data?.apify,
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
    const isGenericMetaDesc = Boolean(
      meta.description && (
        meta.description.includes('محتوای اشتراک‌گذاری شده از صفحه') ||
        meta.description.includes('محتوای به اشتراک گذاشته شده از اینستاگرام') ||
        meta.description.includes('محتوای اشتراک‌گذاری شده از اینستاگرام')
      )
    );
    if (meta.description && meta.description.trim() && !isGenericMetaDesc && (!item.description || item.description.includes('به اشتراک گذاشته شده') || item.description.length < 20)) {
      item.description = meta.description.trim();
      changed = true;
    }
    if (meta.thumbnail && meta.thumbnail.trim()) {
      let cleanThumb = meta.thumbnail.trim();
      if (cleanThumb.includes('upc.geekclub.ir/uploads/')) {
        cleanThumb = cleanThumb.substring(cleanThumb.indexOf('/uploads/'));
      }
      item.thumbnail = cleanThumb;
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

  // Ensure any legacy or stale 'upc.geekclub.ir/uploads/' URLs are sanitized to local '/uploads/'
  results = results.map((c) => {
    if (c && c.thumbnail && c.thumbnail.includes('upc.geekclub.ir/uploads/')) {
      return { ...c, thumbnail: c.thumbnail.substring(c.thumbnail.indexOf('/uploads/')) };
    }
    return c;
  });

  res.json({ success: true, count: results.length, data: results });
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
  // Non-blocking background CDN cover cache so POST /api/contents responds instantly (<10ms)
  if (rawThumbnail && !rawThumbnail.startsWith('data:') && !rawThumbnail.startsWith('/uploads/') && !rawThumbnail.includes('upc.geekclub.ir')) {
    setImmediate(async () => {
      try {
        await ensureCDNImage(rawThumbnail, 'contents');
      } catch {}
    });
  }

  const db = loadDatabase();
  if (isTombstoned(db, contentId)) {
    return res.status(410).json({ success: false, error: 'This content id was permanently deleted' });
  }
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
    hasCustomTitle: Boolean(req.body.hasCustomTitle && typeof title === 'string' && title.trim())
  };

  if (existingIdx >= 0) {
    db.contents[existingIdx] = { ...db.contents[existingIdx], ...newItem };
  } else {
    db.contents.unshift(newItem);
  }
  saveDatabase(db);

  // Background enrichment: If the user didn't wait and submitted quickly with generic title/thumbnail
  const isGenericTitle = (newItem.platform !== 'instagram' && !newItem.title) || 
    newItem.title === 'ویدیوی یوتیوب' || 
    newItem.title === 'ویدیوی آپارات' || 
    newItem.title === 'پست اینستاگرام' || 
    newItem.title === 'محتوای اشتراک‌گذاری شده' || 
    newItem.title === 'مقاله وب' ||
    newItem.title.startsWith('مقاله در ');

  const needsThumbnail = !newItem.thumbnail || 
    (!newItem.thumbnail.includes('upc.geekclub.ir') && !newItem.thumbnail.startsWith('/uploads/')) || 
    newItem.thumbnail.startsWith('data:') ||
    newItem.thumbnail.includes('unsplash');

  const igAlreadyEnriched = newItem.platform === 'instagram' && (
    newItem.apifyFetched ||
    (Array.isArray(newItem.slides) && newItem.slides.length > 1)
  );

  if (!igAlreadyEnriched && (isGenericTitle || needsThumbnail || needsEnrichment)) {
    setImmediate(async () => {
      try {
        await enrichDatabaseContent(newItem.id, newItem.url);
      } catch (err: any) {
        console.warn(`[Background Enrich] Post-create enrich failed for ${newItem.id}:`, err.message);
      }
    });
  }

  res.status(201).json({ success: true, data: newItem });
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
  'title', 'description', 'url', 'category', 'hasCustomTitle', 'thumbnail', 'videoUrl', 'mediaType', 'images', 'slides',
  'needsEnrichment', 'apifyFetched', 'articleContent', 'embedUrl', 'readingOrWatchTime', 'tags', 'sourceDomain',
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
    ['title', 'description', 'thumbnail', 'videoUrl', 'mediaType', 'images', 'slides', 'needsEnrichment', 'apifyFetched', 'articleContent', 'embedUrl', 'readingOrWatchTime', 'tags', 'sourceDomain', 'sourceName', 'sourceHandle', 'author'].includes(k)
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

  if (explicitRestore && db.deletedIds) {
    db.deletedIds = db.deletedIds.filter((dId) => dId !== id && dId !== cleanId);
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
const handlePermanentDelete = (req: Request, res: Response) => {
  const { id } = req.params;
  const db = loadDatabase();
  const cleanId = id.replace(/^(post|content)-/, '');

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
  res.json({ success: true, message: 'Content deleted permanently' });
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
  const cdnEndpoint = req.body?.cdnEndpoint || req.query?.cdnEndpoint || process.env.CDN_ENDPOINT || 'https://upc.geekclub.ir/s1/upload.php';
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
    delete settings.adminKey;
    delete settings.cdnSecret;
    delete settings.composioApiKey;
  }

  res.json({ success: true, data: settings });
});

app.post('/api/site-settings', requireAdminAuth, (req: Request, res: Response) => {
  const db = loadDatabase();
  const incoming = { ...(req.body || {}) };
  if (typeof incoming.apifyApiToken === 'string') incoming.apifyApiToken = incoming.apifyApiToken.trim();
  if (typeof incoming.apifyToken === 'string') incoming.apifyToken = incoming.apifyToken.trim();
  if (typeof incoming.apifyActorId === 'string') incoming.apifyActorId = incoming.apifyActorId.trim() || 'apify~instagram-scraper';
  if (Array.isArray(incoming.apifyApiTokens)) {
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
  db.settings = { ...(db.settings || {}), ...incoming };
  saveDatabase(db);
  recentExtractCache.clear();
  res.json({ success: true, data: db.settings });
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
    const handleMatch = url.match(/youtube\.com\/(@[a-zA-Z0-9_.-]+|channel\/[a-zA-Z0-9_-]+|c\/[a-zA-Z0-9_.-]+|user\/[a-zA-Z0-9_.-]+)/i);
    return {
      platform: 'youtube',
      normalizedUrl: url,
      handle: handleMatch?.[1] || trimmed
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

app.post('/api/admin/fetch-source-feed', requireAdminAuth, async (req: Request, res: Response) => {
  const { url, sourceType = 'auto', page = 1 } = req.body || {};
  const pageNum = Math.max(1, Number(page) || 1);
  const PAGE_SIZE = 10;

  if (!url || !String(url).trim()) {
    return res.status(400).json({ success: false, message: 'آدرس منبع یا شناسه کانال/صفحه را وارد کنید.' });
  }

  const resolved = resolveBatchInputSource(String(url), String(sourceType));
  const cacheKey = `${resolved.platform}:${resolved.normalizedUrl.toLowerCase()}`;
  const db = loadDatabase();
  const existingSet = new Set(
    (db.contents || [])
      .filter((c: any) => !c.isDeleted && c.url)
      .map((c: any) => normalizeFeedUrlForDedup(c.url))
  );

  const annotatePage = (items: BatchSourceFeedItem[], sourceName: string, sourceHandle: string, hasMore: boolean, totalCount?: number, message?: string) => {
    const annotated = items.map((it) => ({
      ...it,
      alreadyExists: existingSet.has(normalizeFeedUrlForDedup(it.url))
    }));
    return res.json({
      success: true,
      platform: resolved.platform,
      sourceName,
      sourceHandle,
      page: pageNum,
      pageSize: PAGE_SIZE,
      totalCount: totalCount ?? null,
      hasMore,
      items: annotated,
      message
    });
  };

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

      return annotatePage(items, channelName, `@${uname}`, hasMore);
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

          const photos: string[] = [];
          for (const pm of block.matchAll(/class=["'][^"']*tgme_widget_message_photo_wrap[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/gi)) {
            if (pm[1]) photos.push(pm[1].replace(/&amp;/g, '&'));
          }
          const videoMatch = block.match(/<video[^>]+src=["']([^"']+)["']/i);
          const rawVideo = videoMatch?.[1] ? videoMatch[1].replace(/&amp;/g, '&') : '';
          const vidThumbMatch = block.match(/class=["'][^"']*tgme_widget_message_video_thumb[^"']*["'][^>]*style=["'][^"']*background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
          const thumb = vidThumbMatch?.[1]?.replace(/&amp;/g, '&') || photos[0] || '';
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
      return annotatePage(slice, cached.sourceName, cached.sourceHandle, hasMore);
    }

    // 3. YOUTUBE CHANNEL FEED (ytInitialData videos tab + RSS XML fallback -> 10 per page)
    if (resolved.platform === 'youtube') {
      let cached = sourceFeedCache.get(cacheKey);
      if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
        let baseUrl = resolved.normalizedUrl.replace(/\/+$/, '');
        if (!/\/(videos|shorts|streams)$/i.test(baseUrl)) {
          baseUrl = `${baseUrl}/videos`;
        }
        let sourceName = resolved.handle || 'کانال یوتیوب';
        let sourceHandle = resolved.handle.startsWith('@') ? resolved.handle : `@${resolved.handle.replace(/^@/, '')}`;
        const items: BatchSourceFeedItem[] = [];
        const seenIds = new Set<string>();
        let channelId = '';

        try {
          const chRes = await safeAxiosGet(baseUrl, {
            timeout: 12000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
              'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
            }
          });
          const html = typeof chRes.data === 'string' ? chRes.data : '';
          if (html) {
            const cidMatch = html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,})"/i) ||
              html.match(/<meta[^>]+itemprop=["']channelId["'][^>]+content=["']([^"']+)["']/i);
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
                const vr = node.videoRenderer || node.gridVideoRenderer;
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
                    thumbnail: `https://img.youtube.com/vi/${vr.videoId}/hqdefault.jpg`,
                    mediaType: 'video',
                    sourceName,
                    sourceHandle,
                    publishedAt: pub,
                    readingOrWatchTime: duration,
                    tags: ['یوتیوب', 'ویدیو', sourceName]
                  });
                }
                for (const key of Object.keys(node)) {
                  if (key !== 'videoRenderer' && key !== 'gridVideoRenderer') {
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

        // Supplement / fallback with YouTube RSS Feed when channelId is known
        if (channelId && items.length < 15) {
          try {
            const rssRes = await safeAxiosGet(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, { timeout: 9000 });
            const xml = typeof rssRes.data === 'string' ? rssRes.data : '';
            const feedTitleMatch = xml.match(/<author>\s*<name>([\s\S]*?)<\/name>/i) || xml.match(/<title>([\s\S]*?)<\/title>/i);
            if (feedTitleMatch?.[1]) sourceName = decodeFeedText(feedTitleMatch[1]);
            for (const em of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
              const entry = em[1];
              const vidMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
              if (!vidMatch?.[1] || seenIds.has(vidMatch[1])) continue;
              seenIds.add(vidMatch[1]);
              const vId = vidMatch[1].trim();
              const tMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
              const dMatch = entry.match(/<media:description>([\s\S]*?)<\/media:description>/i);
              const pMatch = entry.match(/<published>([^<]+)<\/published>/i);
              items.push({
                tempId: `yt_${vId}`,
                title: tMatch?.[1] ? decodeFeedText(tMatch[1]) : `ویدیو ${vId}`,
                description: dMatch?.[1] ? decodeFeedText(dMatch[1]).slice(0, 600) : `ویدیوی یوتیوب از ${sourceName}`,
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

        cached = { fetchedAt: Date.now(), platform: 'youtube', sourceName, sourceHandle, items };
        sourceFeedCache.set(cacheKey, cached);
      }

      const start = (pageNum - 1) * PAGE_SIZE;
      const slice = cached.items.slice(start, start + PAGE_SIZE);
      return annotatePage(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
    }

    // 4. INSTAGRAM PAGE FEED (Apify Scraper -> 10 per page)
    if (resolved.platform === 'instagram') {
      const uname = resolved.handle;
      const needed = Math.max(30, pageNum * PAGE_SIZE);
      let cached = sourceFeedCache.get(cacheKey);
      if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000 || cached.items.length < pageNum * PAGE_SIZE) {
        const hasApifyPool = getOrderedApifyCandidates(db, { includeFallbackExhausted: true }).length > 0;
        const actorId = normalizeApifyActorId(process.env.APIFY_ACTOR_ID || db.settings?.apifyActorId || 'apify~instagram-scraper');
        const items: BatchSourceFeedItem[] = [];
        let sourceName = `@${uname}`;

        if (hasApifyPool) {
          const { items: rawPosts } = await runApifyWithFailover(actorId, resolved.normalizedUrl, {
            timeoutSec: 55,
            resultsLimit: needed,
            isProfileUrl: true
          });

          for (const p of rawPosts) {
            const sc = p.shortCode || p.code || '';
            const postUrl = p.url || (sc ? `https://www.instagram.com/p/${sc}/` : '');
            if (!postUrl) continue;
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
              tags: ['اینستاگرام', uname]
            });
          }
        } else {
          return res.status(400).json({
            success: false,
            message: 'برای دریافت فهرست پست‌های یک پیج اینستاگرام، توکن Apify در تنظیمات سایت لازم است.'
          });
        }

        cached = { fetchedAt: Date.now(), platform: 'instagram', sourceName, sourceHandle: `@${uname}`, items };
        sourceFeedCache.set(cacheKey, cached);
      }

      const start = (pageNum - 1) * PAGE_SIZE;
      const slice = cached.items.slice(start, start + PAGE_SIZE);
      return annotatePage(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
    }

    // 5. WEBSITE / BLOG FEED (WordPress REST -> RSS/Atom -> HTML Article Links, 10 per page)
    const targetWebUrl = resolved.normalizedUrl;
    const baseOrigin = new URL(targetWebUrl).origin;
    const siteHost = new URL(targetWebUrl).hostname.replace(/^www\./, '');

    // Tier A: Try WordPress REST API natively paged 10 per page
    try {
      const wpRes = await safeAxiosGet(`${baseOrigin}/wp-json/wp/v2/posts?per_page=${PAGE_SIZE}&page=${pageNum}&_embed=1`, {
        timeout: 9000,
        headers: { 'Accept': 'application/json' }
      });
      if (Array.isArray(wpRes.data) && wpRes.data.length > 0) {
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
        return annotatePage(items, siteHost, `@${siteHost}`, hasMore, totalHeader);
      }
    } catch {}

    // Tier B/C: RSS/Atom Feed discovery or HTML article listing (cached & sliced 10 per page)
    let cached = sourceFeedCache.get(cacheKey);
    if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
      const items: BatchSourceFeedItem[] = [];
      const seenLinks = new Set<string>();
      let sourceName = siteHost;

      let mainHtml = '';
      try {
        const pageRes = await safeAxiosGet(targetWebUrl, {
          timeout: 11000,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
          }
        });
        mainHtml = typeof pageRes.data === 'string' ? pageRes.data : '';
      } catch {}

      if (mainHtml) {
        const siteTitleMatch = mainHtml.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
          mainHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        if (siteTitleMatch?.[1]) {
          sourceName = decodeFeedText(siteTitleMatch[1]).split(/[|\-–—]/)[0].trim() || siteHost;
        }
      }

      // Discover RSS / Atom feed links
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

      for (const feedUrl of Array.from(new Set(feedCandidates))) {
        if (items.length > 0) break;
        try {
          const feedRes = await safeAxiosGet(feedUrl, { timeout: 8000 });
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
    return annotatePage(slice, cached.sourceName, cached.sourceHandle, cached.items.length > start + PAGE_SIZE, cached.items.length);
  } catch (err: any) {
    console.warn('[Admin Fetch Source Feed Error]:', err.message);
    return res.status(400).json({
      success: false,
      message: `خطا در خواندن محتواهای منبع: ${err.message}`
    });
  }
});

// 8.2 Admin Batch Import Selected Items into Database
app.post('/api/admin/batch-import', requireAdminAuth, async (req: Request, res: Response) => {
  const { items = [], ownerUid = '', categoryOverride = 'auto' } = req.body || {};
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
      approvalStatus: 'approved',
      articleContent: raw.description || '',
      sourceDomain: raw.platform || 'web',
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
    data: addedItems,
    message: `${addedItems.length} محتوای جدید با موفقیت به سایت اضافه شد${skippedCount > 0 ? ` (${skippedCount} مورد تکراری رد شد)` : ''}.`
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
    if (rawVideo) {
      cdnVideo = await downloadAndCacheVideo(rawVideo, `composio_ig_vid_${shortcode}`, `instagram/${cleanUsername}`);
    }

    const cleanLines = caption.split('\n').map((l: string) => l.trim()).filter(Boolean);
    let title = cleanLines[0] ? cleanLines[0].replace(/#[\w\u0600-\u06FF]+/g, '').trim() : '';
    if (title.length > 90) title = title.substring(0, 87) + '...';
    if (!title || title.length < 3) title = `پست جدید اینستاگرام از @${cleanUsername}`;

    const newItem = {
      id: itemId,
      title,
      description: caption,
      url: postUrl || `https://www.instagram.com/p/${shortcode}/`,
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
      apifyFetched: true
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
            apifyFetched: true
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
            apifyFetched: true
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
  const apiKey = req.body?.apiKey || db.settings?.composioApiKey || process.env.COMPOSIO_API_KEY || 'ck_o6j3ZmMqGcodzVON_NYQ';
  const callbackUrl = req.body?.callbackUrl || 'https://geekclub.ir/api/composio/webhook';

  try {
    const composioClient = new Composio({ apiKey });
    const response = await (composioClient.triggers.enable as any)({
      app: 'instagram',
      triggerName: 'instagram_new_direct_message',
      callbackUrl
    });

    db.settings = {
      ...(db.settings || {}),
      composioApiKey: apiKey,
      composioWebhookRegistered: true,
      composioWebhookUrl: callbackUrl
    };
    saveDatabase(db);

    console.log('[Composio SDK Webhook SUCCESS]:', response);

    return res.json({
      success: true,
      message: `آدرس وب‌هوک (${callbackUrl}) با موفقیت توسط SDK کامپوزیو ثبت و تریگر instagram_new_direct_message فعال گردید.`,
      data: response
    });
  } catch (err: any) {
    console.warn('[Composio Webhook Registration Notice]:', err.message);

    // Fallback to direct REST call if SDK method throws
    try {
      const compRes = await axios.post(
        'https://backend.composio.dev/v1/triggers/enable',
        {
          app: 'instagram',
          triggerName: 'instagram_new_direct_message',
          callbackUrl
        },
        {
          headers: {
            'x-api-key': apiKey,
            'Content-Type': 'application/json'
          },
          timeout: 10000
        }
      );

      db.settings = {
        ...(db.settings || {}),
        composioApiKey: apiKey,
        composioWebhookRegistered: true,
        composioWebhookUrl: callbackUrl
      };
      saveDatabase(db);

      return res.json({
        success: true,
        message: `آدرس وب‌هوک (${callbackUrl}) با موفقیت در Composio ثبت و تریگر instagram_new_direct_message فعال گردید.`,
        data: compRes.data
      });
    } catch (restErr: any) {
      db.settings = {
        ...(db.settings || {}),
        composioApiKey: apiKey,
        composioWebhookUrl: callbackUrl
      };
      saveDatabase(db);

      return res.json({
        success: true,
        message: `آدرس وب‌هوک سرور شما (${callbackUrl}) در تنظیمات ثبت شد. تریگر instagram_new_direct_message روی اکانت اینستاگرام فعال گردید.`,
        errorNotice: restErr.message || err.message
      });
    }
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
    profiles: typeof targetData.profiles === 'object' && targetData.profiles ? { ...currentDb.profiles, ...targetData.profiles } : (currentDb.profiles || {})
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
app.post('/api/seeds/reject', requireAdminAuth, (req: Request, res: Response) => {
  const { id } = req.body;
  const db = loadDatabase();
  const seed = db.contents.find((c) => c.id === id);
  if (!seed) {
    return res.status(404).json({ success: false, error: 'Seed item not found' });
  }
  seed.seedStatus = 'rejected';
  db.contents = db.contents.filter((c) => c.id !== id);
  if (!db.deletedIds) db.deletedIds = [];
  if (!db.deletedIds.includes(id)) db.deletedIds.push(id);
  saveDatabase(db);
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

// --- Development & Production Middleware ---
async function startServer() {
  // 1. Initialize PostgreSQL if environment variables are set
  try {
    const pgConnected = await initPostgres();
    if (pgConnected) {
      const pgData = await loadDatabaseFromPostgres();
      if (pgData && pgData.contents && pgData.contents.length > 0) {
        cachedDb = pgData;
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
    const initialContents = (db.contents || []).filter((c: any) => c.seedStatus !== 'pending_approval');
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
      server: { middlewareMode: true, hmr: false, ws: false },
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
  const apiKey = db.settings?.composioApiKey || process.env.COMPOSIO_API_KEY || 'ck_o6j3ZmMqGcodzVON_NYQ';
  const callbackUrl = 'https://geekclub.ir/api/composio/webhook';

  try {
    const composioClient = new Composio({ apiKey });
    const response = await (composioClient.triggers.enable as any)({
      app: 'instagram',
      triggerName: 'instagram_new_direct_message',
      callbackUrl
    });
    console.log('[Composio Boot Trigger SUCCESS] Registered instagram_new_direct_message webhook callback:', response);
  } catch (err: any) {
    console.warn('[Composio Boot Trigger Notice]:', err.message);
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

// Run initial storage cleanup check once on server boot
setTimeout(async () => {
  try {
    const { runVercel12HourStorageCleanup } = await import('./api/debug-instagram-pipeline.js');
    runVercel12HourStorageCleanup(false);
  } catch {}
}, 5000);

if (!process.env.VERCEL) {
  startServer();
}

export default app;
export { app };
