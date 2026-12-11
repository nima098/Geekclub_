import { Platform } from '../types/content';

/**
 * Highly reliable, 100% offline-compatible SVG Data URIs for platform fallbacks.
 * These data URIs contain zero external network requests and never fail or expire.
 */
export const FALLBACK_IMAGES = {
  youtube: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="ytbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e1b4b"/>
    </linearGradient>
    <linearGradient id="ytred" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ef4444"/>
      <stop offset="100%" stop-color="#dc2626"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="url(#ytbg)"/>
  <circle cx="400" cy="200" r="120" fill="#ffffff" fill-opacity="0.04"/>
  <rect x="330" y="152" width="140" height="96" rx="24" fill="url(#ytred)"/>
  <polygon points="388,180 424,200 388,220" fill="#ffffff"/>
  <text x="400" y="310" font-family="Tahoma, Arial, sans-serif" font-size="22" font-weight="bold" fill="#f8fafc" text-anchor="middle">ویدیوی یوتیوب | GeekClub</text>
  <text x="400" y="345" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">upc.geekclub.ir CDN</text>
</svg>
`.trim())}`,

  instagram: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="igbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#833ab4"/>
      <stop offset="50%" stop-color="#fd1d1d"/>
      <stop offset="100%" stop-color="#fcb045"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="#0f172a"/>
  <circle cx="400" cy="190" r="110" fill="url(#igbg)" fill-opacity="0.15"/>
  <rect x="340" y="130" width="120" height="120" rx="30" fill="none" stroke="url(#igbg)" stroke-width="9"/>
  <circle cx="400" cy="190" r="35" fill="none" stroke="url(#igbg)" stroke-width="9"/>
  <circle cx="435" cy="155" r="8" fill="#fd1d1d"/>
  <text x="400" y="310" font-family="Tahoma, Arial, sans-serif" font-size="22" font-weight="bold" fill="#f8fafc" text-anchor="middle">محتوای اینستاگرام | GeekClub</text>
  <text x="400" y="345" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">upc.geekclub.ir CDN</text>
</svg>
`.trim())}`,

  aparat: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="apbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ed145b"/>
      <stop offset="100%" stop-color="#880e4f"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="#0f172a"/>
  <circle cx="400" cy="190" r="65" fill="url(#apbg)"/>
  <polygon points="390,170 422,190 390,210" fill="#ffffff"/>
  <text x="400" y="305" font-family="Tahoma, Arial, sans-serif" font-size="22" font-weight="bold" fill="#f8fafc" text-anchor="middle">ویدیوی آپارات | GeekClub</text>
  <text x="400" y="340" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">upc.geekclub.ir CDN</text>
</svg>
`.trim())}`,

  telegram: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="tgbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0ea5e9"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="#0f172a"/>
  <circle cx="400" cy="190" r="66" fill="url(#tgbg)"/>
  <path d="M 368 191 L 424 166 L 414 216 L 394 202 L 383 212 L 386 196 Z" fill="#ffffff"/>
  <text x="400" y="305" font-family="Tahoma, Arial, sans-serif" font-size="22" font-weight="bold" fill="#f8fafc" text-anchor="middle">پست کانال تلگرام | GeekClub</text>
  <text x="400" y="340" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">t.me Channel Media</text>
</svg>
`.trim())}`,

  article: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <defs>
    <linearGradient id="artbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#06b6d4"/>
      <stop offset="100%" stop-color="#3b82f6"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" fill="url(#artbg)"/>
  <rect x="330" y="110" width="140" height="150" rx="12" fill="#334155"/>
  <rect x="350" y="135" width="100" height="12" rx="4" fill="url(#accent)"/>
  <rect x="350" y="160" width="80" height="8" rx="3" fill="#94a3b8"/>
  <rect x="350" y="180" width="100" height="8" rx="3" fill="#64748b"/>
  <rect x="350" y="200" width="60" height="8" rx="3" fill="#64748b"/>
  <text x="400" y="315" font-family="Tahoma, Arial, sans-serif" font-size="22" font-weight="bold" fill="#f8fafc" text-anchor="middle">مقاله تخصصی گیک کلاب</text>
  <text x="400" y="350" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">upc.geekclub.ir CDN</text>
</svg>
`.trim())}`,

  avatar: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <defs>
    <linearGradient id="avbg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3b82f6"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="200" height="200" rx="100" fill="#1e293b"/>
  <circle cx="100" cy="75" r="38" fill="url(#avbg)"/>
  <path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="url(#avbg)"/>
</svg>
`.trim())}`
};

/**
 * Generates a colorful, deterministic, 100% reliable SVG avatar with the author's initial letter.
 * Zero external network requests, works everywhere offline and online without 404s.
 */
export const getAuthorAvatar = (name: string = 'کاربر'): string => {
  const cleanName = (name || 'کاربر').trim();
  const initial = cleanName.charAt(0) || 'گ';
  const colors = [
    ['#3b82f6', '#1d4ed8'],
    ['#8b5cf6', '#6d28d9'],
    ['#ec4899', '#be185d'],
    ['#10b981', '#047857'],
    ['#f59e0b', '#b45309'],
    ['#06b6d4', '#0e7490']
  ];
  let hash = 0;
  for (let i = 0; i < cleanName.length; i++) {
    hash = cleanName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const colorPair = colors[Math.abs(hash) % colors.length];

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="g_${Math.abs(hash)}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${colorPair[0]}"/>
      <stop offset="100%" stop-color="${colorPair[1]}"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="50" fill="url(#g_${Math.abs(hash)})"/>
  <text x="50" y="63" font-family="Tahoma, Arial, sans-serif" font-size="42" font-weight="bold" fill="#ffffff" text-anchor="middle" dominant-baseline="middle">${initial}</text>
</svg>
`.trim())}`;
};

/**
 * Returns a reliable fallback image URL based on platform or URL content.
 */
export const getPlatformFallbackImage = (platform?: Platform | string, rawUrl?: string): string => {
  if (platform === 'avatar') {
    return FALLBACK_IMAGES.avatar;
  }

  if (platform === 'youtube' || (rawUrl && (rawUrl.includes('youtube.com') || rawUrl.includes('youtu.be')))) {
    return FALLBACK_IMAGES.youtube;
  }

  if (platform === 'instagram' || (rawUrl && rawUrl.includes('instagram.com'))) {
    return FALLBACK_IMAGES.instagram;
  }

  if (platform === 'aparat' || (rawUrl && rawUrl.includes('aparat.com'))) {
    return FALLBACK_IMAGES.aparat;
  }

  if (platform === 'telegram' || (rawUrl && (rawUrl.includes('t.me/') || rawUrl.includes('telegram.me/')))) {
    return FALLBACK_IMAGES.telegram;
  }

  return FALLBACK_IMAGES.article;
};

export type ImageRenderVariant = 'card' | 'admin' | 'modal' | 'original';

const IMAGE_VARIANT_PARAMS: Record<
  Exclude<ImageRenderVariant, 'original'>,
  { w: number; h?: number; fit: 'cover' | 'inside'; q: number }
> = {
  card: { w: 600, fit: 'inside', q: 80 },
  admin: { w: 128, h: 128, fit: 'cover', q: 74 },
  modal: { w: 1280, fit: 'inside', q: 88 }
};

/**
 * Resolves cover image URL with optional size/quality/crop optimization preset:
 * - Direct load for CDN-optimized images (upc.geekclub.ir) & local static assets for maximum speed
 * - 'card': Aspect-ratio-preserving WebP (600px max width/height, inside fit, q=80) for feed/list cards
 * - 'admin': Exact 128x128 square cover-cropped WebP (q=74) for admin panel thumbnails
 * - 'modal': High-resolution WebP (1280px max width, inside fit, q=88) for popup viewer
 * - 'original': Direct/proxied URL without forced downscaling
 */
export const resolveCoverImageUrl = (
  url?: string | null,
  platform?: Platform | string,
  variant: ImageRenderVariant = 'card'
): string => {
  if (!url || typeof url !== 'string' || !url.trim() || url === 'null' || url === 'undefined') {
    return getPlatformFallbackImage(platform);
  }
  let clean = url.trim();

  if (clean.startsWith('data:') || clean.startsWith('blob:')) {
    return clean;
  }

  if (!clean.startsWith('http://') && !clean.startsWith('https://') && !clean.startsWith('/api/proxy-image')) {
    if (clean.startsWith('uploads/')) {
      clean = '/' + clean;
    } else if (!clean.startsWith('/')) {
      clean = '/' + clean;
    }
  }

  if (clean.endsWith('.svg')) {
    return clean;
  }

  // Load CDN-hosted optimized images directly without hopping through /api/proxy-image
  if (/^https?:\/\/([^/]+\.)?upc\.geekclub\.ir\//i.test(clean)) {
    return clean;
  }

  // Load static local assets directly
  if (
    clean.startsWith('/assets/') ||
    clean.startsWith('/site-icon') ||
    clean.startsWith('/favicon') ||
    clean.startsWith('/pwa-')
  ) {
    return clean;
  }

  // Load local /uploads/ directly in modal/original view (already optimized on upload)
  if ((variant === 'modal' || variant === 'original') && clean.startsWith('/uploads/')) {
    return clean;
  }

  if (variant === 'original') {
    return getProxiedImageUrl(clean);
  }

  const { w, h, fit, q } = IMAGE_VARIANT_PARAMS[variant];
  const sizeQuery = `w=${w}${h ? `&h=${h}` : ''}&fit=${fit}&q=${q}`;

  if (clean.startsWith('/api/proxy-image')) {
    try {
      const parsed = new URL(clean, 'http://localhost');
      const targetUrl = parsed.searchParams.get('url');
      if (targetUrl) {
        if (/^https?:\/\/([^/]+\.)?upc\.geekclub\.ir\//i.test(targetUrl) && !targetUrl.includes('/uploads/')) {
          return targetUrl;
        }
        return `/api/proxy-image?url=${encodeURIComponent(targetUrl)}&${sizeQuery}`;
      }
    } catch {
      return clean;
    }
    return clean;
  }

  return `/api/proxy-image?url=${encodeURIComponent(clean)}&${sizeQuery}`;
};

/**
 * Image onError handler to replace broken or unreachable image URLs with reliable local file, proxy or SVG.
 * Guaranteed never to throw infinite loops or 404 proxy cascades.
 */
export const handleImageError = (
  e: React.SyntheticEvent<HTMLImageElement, Event>,
  fallbackUrl?: string,
  platform?: Platform | string,
  _itemId?: string
) => {
  const target = e.currentTarget;
  const currentSrc = target.src;

  // 1. Stop if already an inline SVG Data URI
  if (currentSrc.startsWith('data:image')) {
    return;
  }

  // 2. If it's an avatar that failed, immediately replace with safe SVG avatar
  if (platform === 'avatar' || currentSrc.includes('avatar')) {
    target.src = FALLBACK_IMAGES.avatar;
    return;
  }

  // 3. If optimized proxy failed, immediately fall back to safe offline SVG (no retry loop)
  if (currentSrc.includes('/api/proxy-image')) {
    target.src = (fallbackUrl && fallbackUrl.startsWith('data:'))
      ? fallbackUrl
      : getPlatformFallbackImage(platform);
    return;
  }

  // 4. If failed on upc.geekclub.ir/uploads/, the file exists locally on the website!
  // Strip the domain and retry with local /uploads/
  if (currentSrc.includes('upc.geekclub.ir/uploads/')) {
    const localRel = currentSrc.substring(currentSrc.indexOf('/uploads/'));
    target.src = localRel;
    return;
  }

  // 5. If failed on local /uploads/ (already retried or direct local path), immediately fallback to offline SVG
  if (currentSrc.includes('/uploads/')) {
    const safeSvg = fallbackUrl || getPlatformFallbackImage(platform);
    target.src = safeSvg;
    return;
  }

  // 6. If failed on upc.geekclub.ir CDN (e.g. broken s1 link), fallback to safe SVG
  if (currentSrc.includes('upc.geekclub.ir')) {
    const safeSvg = fallbackUrl || getPlatformFallbackImage(platform);
    target.src = safeSvg;
    return;
  }

  // 7. If failed on external URL, fallback directly to offline SVG Data URI
  const safeSvg = (fallbackUrl && fallbackUrl.startsWith('data:')) 
    ? fallbackUrl 
    : getPlatformFallbackImage(platform);

  if (target.src !== safeSvg) {
    target.src = safeSvg;
  }
};

/**
 * Automatically proxies Google user profile pictures and external blocked images (Instagram, Facebook, etc.)
 * through /api/proxy-image so they load properly without CORS or referrer filtering.
 */
export const getProxiedImageUrl = (url?: string | null): string => {
  if (!url || typeof url !== 'string' || !url.trim()) return '';
  const clean = url.trim();
  if (clean.startsWith('data:') || clean.startsWith('blob:') || clean.startsWith('/')) {
    return clean;
  }

  if (
    clean.includes('googleusercontent.com') ||
    clean.includes('ggpht.com') ||
    clean.includes('cdninstagram.com') ||
    clean.includes('fbcdn.net') ||
    clean.includes('instagram.com') ||
    clean.includes('twimg.com')
  ) {
    return `/api/proxy-image?url=${encodeURIComponent(clean)}`;
  }

  return clean;
};

/**
 * Resolves external video URLs (Telegram telesco.pe/cdn-telegram, Instagram CDN, etc.)
 * through /api/proxy-video so CORS, Range requests, MIME types, and expired Telegram tokens
 * are handled reliably by the backend server.
 */
export const resolveVideoUrl = (
  url?: string | null,
  options?: {
    postUrl?: string;
    contentId?: string;
    platform?: Platform | string;
    download?: boolean;
  }
): string => {
  if (!url || typeof url !== 'string' || !url.trim() || url === 'null' || url === 'undefined') {
    return '';
  }

  let clean = url.trim();
  if (clean.includes('upc.geekclub.ir/uploads/')) {
    clean = clean.substring(clean.indexOf('/uploads/'));
  }

  if (clean.startsWith('data:') || clean.startsWith('blob:')) {
    return clean;
  }

  if (clean.startsWith('/api/proxy-video')) {
    if (options?.download && !clean.includes('download=1')) {
      return `${clean}${clean.includes('?') ? '&' : '?'}download=1`;
    }
    return clean;
  }

  const isGeekClubCdn = /^https?:\/\/([^/]+\.)?upc\.geekclub\.ir\//i.test(clean);
  if (isGeekClubCdn) {
    if (!options?.download) {
      return clean;
    }
    return `/api/proxy-video?url=${encodeURIComponent(clean)}&download=1`;
  }

  const isExternalMediaCdn =
    /telesco\.pe|cdn-telegram\.org|telegram\.org|t\.me|cdninstagram\.com|fbcdn\.net|instagram\.com/i.test(clean);
  const isStrictCdnPlatform =
    options?.platform === 'instagram' || options?.platform === 'telegram';

  if (isExternalMediaCdn || (isStrictCdnPlatform && !clean.startsWith('/uploads/'))) {
    return '';
  }

  if (clean.startsWith('/uploads/')) {
    const params = new URLSearchParams();
    params.set('url', clean);
    if (options?.contentId) params.set('id', options.contentId);
    if (options?.download) params.set('download', '1');
    return `/api/proxy-video?${params.toString()}`;
  }

  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    const params = new URLSearchParams();
    params.set('url', clean);
    if (options?.postUrl) params.set('postUrl', options.postUrl);
    if (options?.contentId) params.set('id', options.contentId);
    if (options?.download) params.set('download', '1');
    return `/api/proxy-video?${params.toString()}`;
  }

  return clean;
};

const PERSISTENT_COVER_IMAGE_CACHE = new Map<string, HTMLImageElement>();
const MAX_PERSISTENT_COVER_CACHE = 250;

/**
 * Retains loaded cover images in a bounded in-memory browser cache so covers
 * loaded on the site feed or popup remain decoded across modal closes & reopens.
 */
export const retainCoverImageInCache = (src?: string | null): void => {
  if (typeof window === 'undefined' || !src || typeof src !== 'string') return;
  const clean = src.trim();
  if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return;

  if (PERSISTENT_COVER_IMAGE_CACHE.has(clean)) {
    const existing = PERSISTENT_COVER_IMAGE_CACHE.get(clean)!;
    PERSISTENT_COVER_IMAGE_CACHE.delete(clean);
    PERSISTENT_COVER_IMAGE_CACHE.set(clean, existing);
    return;
  }

  const img = new Image();
  img.decoding = 'async';
  img.src = clean;
  PERSISTENT_COVER_IMAGE_CACHE.set(clean, img);

  while (PERSISTENT_COVER_IMAGE_CACHE.size > MAX_PERSISTENT_COVER_CACHE) {
    const oldestKey = PERSISTENT_COVER_IMAGE_CACHE.keys().next().value;
    if (!oldestKey) break;
    PERSISTENT_COVER_IMAGE_CACHE.delete(oldestKey);
  }
};

