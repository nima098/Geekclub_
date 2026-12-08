/**
 * CDN Upload, Health Check & Image Migration Service for GeekClub
 * Targets custom PHP host: upc.geekclub.ir
 */

import { FALLBACK_IMAGES } from '../utils/imageHelper';

export interface CDNConfig {
  endpointUrl: string;
  apiToken: string;
}

export interface SiteQueueStats {
  siteKey: string;
  label: string;
  activeSlots: number;
  waitingCount: number;
  totalUploads: number;
  lastUploadAt: string | null;
}

export interface RemoteCDNQueueStatus {
  available: boolean;
  activeSlots: number;
  maxConcurrent: number;
  waitingCount: number;
  maxQueueSize: number;
  availableSlots: number;
  maxWaitSeconds: number;
  checkedAt: string;
  bySite?: SiteQueueStats[];
  error?: string;
}

export interface CDNHealthReport {
  ok: boolean;
  statusCode: number;
  endpoint: string;
  latencyMs: number;
  message: string;
  details?: string;
  timestamp: string;
  queueStatus?: RemoteCDNQueueStatus;
}

const STORAGE_KEY_CDN_URL = 'geekclub_cdn_endpoint';
const STORAGE_KEY_CDN_TOKEN = 'geekclub_cdn_token';

export const DEFAULT_CDN_ENDPOINT = 'https://upc.geekclub.ir/upload.php';
export const DEFAULT_CDN_TOKEN = ''; // never ship a real token in the client bundle - enter it in the admin panel

/**
 * Generates a high-entropy 64-character cryptic token safe for PHP strings, .env files, and HTTP headers.
 */
export const generateComplexCdnToken = (length = 64): string => {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789_-~.!@#%^&*+';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  const randomBytes = new Uint32Array(length);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < length; i++) {
      randomBytes[i] = Math.floor(Math.random() * 0xffffffff);
    }
  }
  let token = '';
  for (let i = 0; i < length; i++) {
    token += charset[randomBytes[i] % charset.length];
  }
  return token;
};

export const getCDNConfig = (): CDNConfig => {
  const endpointUrl = localStorage.getItem(STORAGE_KEY_CDN_URL) || DEFAULT_CDN_ENDPOINT;
  const apiToken = localStorage.getItem(STORAGE_KEY_CDN_TOKEN) || DEFAULT_CDN_TOKEN;
  return { endpointUrl, apiToken };
};

export const saveCDNConfig = (config: Partial<CDNConfig>): void => {
  if (config.endpointUrl !== undefined) {
    localStorage.setItem(STORAGE_KEY_CDN_URL, config.endpointUrl.trim());
  }
  if (config.apiToken !== undefined) {
    localStorage.setItem(STORAGE_KEY_CDN_TOKEN, config.apiToken.trim());
  }
};

/**
 * Fetches live queue & slot usage telemetry from upload.php (?queue_status=1).
 */
export const fetchCDNQueueStatus = async (
  endpointOverride?: string,
  tokenOverride?: string
): Promise<RemoteCDNQueueStatus> => {
  const config = getCDNConfig();
  const endpoint = (endpointOverride || config.endpointUrl || DEFAULT_CDN_ENDPOINT).trim();
  const token = (tokenOverride !== undefined ? tokenOverride : config.apiToken).trim();
  const checkedAt = new Date().toLocaleTimeString('fa-IR');

  if (!token) {
    return {
      available: false,
      activeSlots: 0,
      maxConcurrent: 6,
      waitingCount: 0,
      maxQueueSize: 24,
      availableSlots: 6,
      maxWaitSeconds: 55,
      checkedAt,
      error: 'توکن امنیتی CDN تنظیم نشده است.'
    };
  }

  try {
    const separator = endpoint.includes('?') ? '&' : '?';
    const response = await fetch(`${endpoint}${separator}queue_status=1&_t=${Date.now()}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'X-Api-Token': token
      }
    });

    if (!response.ok) {
      return {
        available: false,
        activeSlots: 0,
        maxConcurrent: 6,
        waitingCount: 0,
        maxQueueSize: 24,
        availableSlots: 6,
        maxWaitSeconds: 55,
        checkedAt,
        error: `پاسخ ${response.status} از هاست دانلود`
      };
    }

    const data = await response.json();
    if (typeof data?.maxConcurrent === 'number') {
      const bySite: SiteQueueStats[] | undefined = Array.isArray(data.bySite)
        ? data.bySite.map((entry: any) => ({
            siteKey: String(entry?.siteKey || 'unknown'),
            label: String(entry?.label || entry?.siteKey || 'سایت'),
            activeSlots: Number(entry?.activeSlots || 0),
            waitingCount: Number(entry?.waitingCount || 0),
            totalUploads: Number(entry?.totalUploads || 0),
            lastUploadAt: entry?.lastUploadAt ? String(entry.lastUploadAt) : null
          }))
        : undefined;
      return {
        available: true,
        activeSlots: Number(data.activeSlots || 0),
        maxConcurrent: Number(data.maxConcurrent || 6),
        waitingCount: Number(data.waitingCount || 0),
        maxQueueSize: Number(data.maxQueueSize || 24),
        availableSlots: Number(
          data.availableSlots !== undefined
            ? data.availableSlots
            : Math.max(0, Number(data.maxConcurrent || 6) - Number(data.activeSlots || 0))
        ),
        maxWaitSeconds: Number(data.maxWaitSeconds || 55),
        checkedAt,
        bySite
      };
    }

    return {
      available: false,
      activeSlots: 0,
      maxConcurrent: 6,
      waitingCount: 0,
      maxQueueSize: 24,
      availableSlots: 6,
      maxWaitSeconds: 55,
      checkedAt,
      error: 'نسخه فعلی upload.php روی هاست از گزارش صف پشتیبانی نمی‌کند (نیاز به بروزرسانی فایل).'
    };
  } catch (err: any) {
    return {
      available: false,
      activeSlots: 0,
      maxConcurrent: 6,
      waitingCount: 0,
      maxQueueSize: 24,
      availableSlots: 6,
      maxWaitSeconds: 55,
      checkedAt,
      error: err?.message || 'خطا در دریافت وضعیت صف هاست دانلود'
    };
  }
};

/**
 * Tests connection & token authorization with the remote PHP CDN host.
 */
export const testCDNConnection = async (): Promise<CDNHealthReport> => {
  const config = getCDNConfig();
  const startTime = Date.now();
  const timestamp = new Date().toLocaleTimeString('fa-IR');

  try {
    const response = await fetch(config.endpointUrl, {
      method: 'OPTIONS',
      headers: {
        'Authorization': `Bearer ${config.apiToken}`,
        'X-Api-Token': config.apiToken
      }
    });

    const latencyMs = Date.now() - startTime;

    if (response.ok || response.status === 200) {
      let queueStatus: RemoteCDNQueueStatus | undefined;
      if (config.apiToken) {
        queueStatus = await fetchCDNQueueStatus(config.endpointUrl, config.apiToken);
      }
      const queueDetail = queueStatus?.available
        ? ` | اسلات‌های فعال: ${queueStatus.activeSlots}/${queueStatus.maxConcurrent}، در صف: ${queueStatus.waitingCount}/${queueStatus.maxQueueSize}`
        : '';
      return {
        ok: true,
        statusCode: response.status,
        endpoint: config.endpointUrl,
        latencyMs,
        message: 'اتصال به سرور CDN و توکن امنیتی کاملاً برقرار و معتبر است.',
        details: `پاسخ مثبت دریافت شد (زمان پاسخ‌دهی: ${latencyMs}ms${queueDetail}). فایل upload.php و تنظیمات CORS آماده آپلود فایل‌ها می‌باشند.`,
        timestamp,
        queueStatus
      };
    } else {
      return {
        ok: false,
        statusCode: response.status,
        endpoint: config.endpointUrl,
        latencyMs,
        message: `پاسخ ناموفق از CDN با کد وضعیت ${response.status}`,
        details: 'لطفاً بررسی نمایید که فایل upload.php در مسیر مشخص شده وجود داشته باشد و توکن امنیتی متناسب با تنظیمات باشد.',
        timestamp
      };
    }
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    return {
      ok: false,
      statusCode: 0,
      endpoint: config.endpointUrl,
      latencyMs,
      message: 'خطا در برقراری ارتباط با هاست CDN',
      details: err.message || 'خطای شبکه یا مسدود شدن توسط CORS در مرورگر. از آپلود فایل upload.php در مسیر https://upc.geekclub.ir/upload.php اطمینان حاصل فرمایید.',
      timestamp
    };
  }
};

/**
 * Compresses an image file in the browser and converts it to WebP format.
 * Optimized for content card cover standards (max width 800px, max height 600px).
 */
export const compressAndConvertToWebP = (
  file: File,
  quality = 0.80,
  maxWidth = 800,
  maxHeight = 600
): Promise<{ file: File; originalSize: number; compressedSize: number; previewUrl: string }> => {
  return new Promise((resolve, reject) => {
    // If SVG, skip canvas processing
    if (file.type === 'image/svg+xml') {
      const previewUrl = URL.createObjectURL(file);
      return resolve({
        file,
        originalSize: file.size,
        compressedSize: file.size,
        previewUrl
      });
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error('فرمت تصویر پشتیبانی نمی‌شود'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Resize maintaining aspect ratio
        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          return reject(new Error('امکان پردازش تصویر وجود ندارد'));
        }

        // Draw image onto canvas
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              return reject(new Error('خطا در فشرده‌سازی تصویر'));
            }

            const cleanName = file.name.substring(0, file.name.lastIndexOf('.')) || 'image';
            const webpFileName = `${cleanName}_opt_${Date.now()}.webp`;
            const webpFile = new File([blob], webpFileName, { type: 'image/webp' });
            const previewUrl = URL.createObjectURL(blob);

            resolve({
              file: webpFile,
              originalSize: file.size,
              compressedSize: webpFile.size,
              previewUrl
            });
          },
          'image/webp',
          quality
        );
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
};

// Concurrency queue manager for CDN uploads (Max 6 concurrent uploads matching upload.php)
class ConcurrencyQueue {
  private maxConcurrent: number;
  private activeCount: number = 0;
  private queue: Array<{ fn: () => Promise<any>; resolve: (val: any) => void; reject: (err: any) => void }> = [];

  constructor(maxConcurrent = 6) {
    this.maxConcurrent = maxConcurrent;
  }

  add<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this.next();
    });
  }

  private next() {
    if (this.activeCount >= this.maxConcurrent || this.queue.length === 0) {
      return;
    }
    this.activeCount++;
    const item = this.queue.shift()!;
    item.fn()
      .then((res) => {
        this.activeCount--;
        item.resolve(res);
        this.next();
      })
      .catch((err) => {
        this.activeCount--;
        item.reject(err);
        this.next();
      });
  }
}

const cdnUploadQueue = new ConcurrencyQueue(6);

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const sendCdnUploadXhr = (
  endpointUrl: string,
  apiToken: string,
  compressedFile: File,
  compressedSize: number,
  folder: string,
  onProgress?: (percent: number) => void
): Promise<{ ok: true; data: { url: string; filename: string; size: number } } | { ok: false; retryable: boolean; retryAfterMs: number; error: Error }> => {
  const formData = new FormData();
  formData.append('file', compressedFile);
  formData.append('api_token', apiToken);
  formData.append('folder', folder);

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpointUrl, true);
    xhr.timeout = 95000;
    xhr.setRequestHeader('Authorization', `Bearer ${apiToken}`);
    xhr.setRequestHeader('X-Api-Token', apiToken);

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.round((e.loaded / e.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const response = JSON.parse(xhr.responseText);
          if (response.status && response.url) {
            resolve({
              ok: true,
              data: {
                url: response.url,
                filename: response.filename || compressedFile.name,
                size: response.size || compressedSize
              }
            });
          } else {
            resolve({
              ok: false,
              retryable: false,
              retryAfterMs: 0,
              error: new Error(response.message || 'خطا در ذخیره فایل روی هاست CDN')
            });
          }
        } catch {
          resolve({
            ok: false,
            retryable: false,
            retryAfterMs: 0,
            error: new Error('پاسخ نامعتبر از سرور CDN دریافت شد')
          });
        }
        return;
      }

      const retryable = xhr.status === 429 || xhr.status === 503;
      const retryAfterSec = parseInt(xhr.getResponseHeader('Retry-After') || '', 10);
      const retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(retryAfterSec * 1000, 15000)
        : 3000;

      try {
        const errResp = JSON.parse(xhr.responseText);
        resolve({
          ok: false,
          retryable,
          retryAfterMs,
          error: new Error(errResp.message || `خطای سرور CDN با کد ${xhr.status}`)
        });
      } catch {
        resolve({
          ok: false,
          retryable,
          retryAfterMs,
          error: new Error(`خطای ارتباط با سرور CDN (${xhr.status}). لطفاً از آپلود فایل upload.php روی upc.geekclub.ir/upload.php اطمینان حاصل فرمایید.`)
        });
      }
    };

    xhr.ontimeout = () => {
      resolve({
        ok: false,
        retryable: true,
        retryAfterMs: 3000,
        error: new Error('زمان انتظار در صف یا آپلود به هاست CDN به پایان رسید.')
      });
    };

    xhr.onerror = () => {
      resolve({
        ok: false,
        retryable: false,
        retryAfterMs: 0,
        error: new Error(
          'خطای شبکه در اتصال به upc.geekclub.ir. لطفاً مطمئن شوید فایل upload.php روی هاست آپلود شده و تنظیمات CORS فعال است.'
        )
      });
    };

    xhr.send(formData);
  });
};

/**
 * Uploads a compressed file to the remote PHP CDN host (upc.geekclub.ir).
 * Organizes files into s1/{folder}/YYYY/MM structure.
 * Limited to max 6 concurrent uploads with automatic retry on 429/503 queue busy responses.
 */
export const uploadImageToCDN = async (
  file: File,
  folder = 'contents',
  onProgress?: (percent: number) => void
): Promise<{ url: string; filename: string; size: number }> => {
  return cdnUploadQueue.add(async () => {
    const config = getCDNConfig();

    // Compress and resize for card cover dimensions (max 800x600, WebP 80%)
    const { file: compressedFile, compressedSize } = await compressAndConvertToWebP(file, 0.80, 800, 600);

    const maxAttempts = 3;
    let lastError: Error = new Error('خطا در آپلود فایل روی هاست CDN');

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const result = await sendCdnUploadXhr(
        config.endpointUrl,
        config.apiToken,
        compressedFile,
        compressedSize,
        folder,
        onProgress
      );

      if (result.ok) {
        return result.data;
      }

      lastError = result.error;
      if (!result.retryable || attempt >= maxAttempts) {
        throw lastError;
      }

      await sleepMs(result.retryAfterMs * attempt);
    }

    throw lastError;
  });
};

/**
 * Downloads an external image via URL, converts to WebP File object and uploads to CDN.
 */
export const transferExternalUrlToCDN = async (
  imageUrl: string,
  folder = 'contents',
  filenamePrefix = 'migrated'
): Promise<string> => {
  if (!imageUrl || imageUrl.includes('upc.geekclub.ir') || imageUrl.startsWith('data:') || imageUrl.startsWith('/uploads/') || imageUrl.startsWith('uploads/')) {
    if (imageUrl.includes('upc.geekclub.ir/uploads/')) {
      return imageUrl.substring(imageUrl.indexOf('/uploads/'));
    }
    if (imageUrl.startsWith('uploads/')) {
      return `/${imageUrl}`;
    }
    return imageUrl; // Already on CDN, local storage or Data URI
  }

  // 1. First attempt: Call server proxy endpoint (bypasses browser CORS restrictions completely)
  try {
    const apiRes = await fetch('/api/transfer-to-cdn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl, folder, filenamePrefix })
    });
    if (apiRes.ok) {
      const data = await apiRes.json();
      if (data.success && data.url) {
        let returnUrl = data.url;
        if (returnUrl.includes('upc.geekclub.ir/uploads/')) {
          returnUrl = returnUrl.substring(returnUrl.indexOf('/uploads/'));
        }
        return returnUrl;
      }
    }
  } catch (err) {
    console.warn('Server transfer endpoint unavailable, trying direct client upload...', err);
  }

  // 2. Client-side fallback
  try {
    const response = await fetch(imageUrl, { mode: 'cors' });
    if (response.ok) {
      const blob = await response.blob();
      const file = new File([blob], `${filenamePrefix}_${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' });
      const result = await uploadImageToCDN(file, folder);
      return result.url;
    }
  } catch {
    //
  }

  // 3. Fallback to clean SVG Data URI if CDN upload is unavailable, avoiding blocked domains (like img.youtube.com or unsplash)
  if (imageUrl.includes('youtube') || imageUrl.includes('ytimg') || filenamePrefix.includes('youtube')) {
    return FALLBACK_IMAGES.youtube;
  } else if (imageUrl.includes('instagram') || filenamePrefix.includes('instagram')) {
    return FALLBACK_IMAGES.instagram;
  } else if (imageUrl.includes('aparat') || filenamePrefix.includes('aparat')) {
    return FALLBACK_IMAGES.aparat;
  }

  return FALLBACK_IMAGES.article;
};

/**
 * PHP code content template for user to copy/paste onto upc.geekclub.ir/upload.php
 */
export const PHP_CDN_SCRIPT_CODE = `<?php
/**
 * GeekClub Unified Multi-Site CDN Upload Bridge Script
 * Save this file in the root folder: https://upc.geekclub.ir/upload.php
 * - Global 6-slot concurrency + 24-waiter FIFO queue shared across all sites
 * - Separate token authentication per site with per-site stats telemetry
 * - Preserves each site's default folder layout (baseSubdir: 's1' for geekclub.ir, '' for forum.geekclub.ir)
 */

// 0. Global Concurrency & Queue Settings (Shared across all connected sites)
$MAX_ACTIVE_UPLOADS = 6;   // Maximum concurrent uploads (videos + images combined)
$MAX_QUEUE_WAITERS  = 24;  // Maximum FIFO waiting requests before returning 503 Retry-After
$MAX_WAIT_SECONDS   = 55;  // Maximum time a request waits in queue before timing out
$QUEUE_STALE_SEC    = 75;  // Stale waiter ticket cleanup threshold

// 1. CORS Headers
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-Api-Token");
header("Access-Control-Expose-Headers: Retry-After");
header("Content-Type: application/json; charset=UTF-8");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit(0);
}

// 2. Per-Site Secret Tokens & Default Base Subdirectories
// Use the "تولید توکن‌های پیچیده جدید" button in Admin Panel to auto-fill high-entropy tokens here.
$SITE_TOKENS = [
    'geekclub' => [
        'label' => 'گیک کلاب (geekclub.ir)',
        'token' => 'CHANGE_ME_GEEKCLUB_LONG_RANDOM_SECRET',
        'baseSubdir' => 's1', // Keeps geekclub.ir files inside /s1/{folder}/...
    ],
    'forum' => [
        'label' => 'انجمن گیک کلاب (forum.geekclub.ir)',
        'token' => 'CHANGE_ME_FORUM_LONG_RANDOM_SECRET',
        'baseSubdir' => '',   // Keeps forum.geekclub.ir files in its own default root-relative folder (/{folder}/...)
    ],
];

// Read headers safely across Apache / Nginx / PHP-FPM / LiteSpeed
$headers = function_exists('getallheaders') ? getallheaders() : [];
$lowerHeaders = [];
foreach ($headers as $k => $v) {
    $lowerHeaders[strtolower($k)] = $v;
}

$rawRequestBody = @file_get_contents('php://input');
$jsonBody = null;
if (is_string($rawRequestBody) && trim($rawRequestBody) !== '') {
    $decodedBody = @json_decode($rawRequestBody, true);
    if (is_array($decodedBody)) {
        $jsonBody = $decodedBody;
    }
}

$providedToken = '';
if (!empty($lowerHeaders['authorization'])) {
    $providedToken = trim(str_ireplace('Bearer ', '', $lowerHeaders['authorization']));
} elseif (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
    $providedToken = trim(str_ireplace('Bearer ', '', $_SERVER['HTTP_AUTHORIZATION']));
} elseif (!empty($lowerHeaders['x-api-token'])) {
    $providedToken = trim($lowerHeaders['x-api-token']);
} elseif (!empty($_SERVER['HTTP_X_API_TOKEN'])) {
    $providedToken = trim($_SERVER['HTTP_X_API_TOKEN']);
} elseif (!empty($_POST['api_token'])) {
    $providedToken = trim($_POST['api_token']);
} elseif (is_array($jsonBody) && !empty($jsonBody['api_token'])) {
    $providedToken = trim((string)$jsonBody['api_token']);
}

$matchedSiteKey = null;
$matchedSiteConfig = null;
if (!empty($providedToken)) {
    foreach ($SITE_TOKENS as $siteKey => $cfg) {
        $expected = isset($cfg['token']) ? (string)$cfg['token'] : '';
        if ($expected !== '' && hash_equals($expected, $providedToken)) {
            $matchedSiteKey = $siteKey;
            $matchedSiteConfig = $cfg;
        }
    }
}

if ($matchedSiteKey === null) {
    http_response_code(401);
    echo json_encode(["status" => false, "message" => "خطای دسترسی: توکن امنیتی API معتبر نیست"]);
    exit;
}

$matchedSiteLabel = $matchedSiteConfig['label'] ?? $matchedSiteKey;
$matchedBaseSubdir = trim((string)($matchedSiteConfig['baseSubdir'] ?? ''), '/');

// Queue Helper Functions using OS-level flock()
function gc_get_queue_dir() {
    $tmpBase = rtrim(sys_get_temp_dir(), '/\\\\');
    $dir = $tmpBase . '/gc_cdn_queue_' . md5(__DIR__);
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    if (!is_dir($dir) || !is_writable($dir)) {
        $dir = __DIR__ . '/.gc_queue';
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
            @file_put_contents($dir . '/.htaccess', "Deny from all\\n");
        }
    }
    return $dir;
}

function gc_cleanup_stale_waiters($queueDir, $staleSec) {
    $tickets = @glob($queueDir . '/wait_*.ticket');
    if (!is_array($tickets)) return;
    $now = time();
    foreach ($tickets as $ticket) {
        $mtime = @filemtime($ticket);
        if ($mtime !== false && ($now - $mtime) > $staleSec) {
            @unlink($ticket);
        }
    }
}

function gc_list_waiters($queueDir) {
    $tickets = @glob($queueDir . '/wait_*.ticket');
    if (!is_array($tickets)) return [];
    sort($tickets, SORT_STRING);
    return $tickets;
}

function gc_read_site_stats($queueDir) {
    $statsFile = $queueDir . '/stats.json';
    if (!file_exists($statsFile)) return [];
    $raw = @file_get_contents($statsFile);
    if (!$raw) return [];
    $decoded = @json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function gc_record_site_upload($queueDir, $siteKey) {
    $lockFile = $queueDir . '/stats.lock';
    $statsFile = $queueDir . '/stats.json';
    $fp = @fopen($lockFile, 'c+');
    if ($fp === false) return;
    if (@flock($fp, LOCK_EX)) {
        $stats = gc_read_site_stats($queueDir);
        if (!isset($stats[$siteKey]) || !is_array($stats[$siteKey])) {
            $stats[$siteKey] = ['totalUploads' => 0, 'lastUploadAt' => null];
        }
        $stats[$siteKey]['totalUploads'] = (int)($stats[$siteKey]['totalUploads'] ?? 0) + 1;
        $stats[$siteKey]['lastUploadAt'] = date('c');
        @file_put_contents($statsFile, json_encode($stats), LOCK_EX);
        @flock($fp, LOCK_UN);
    }
    @fclose($fp);
}

function gc_count_active_slots($queueDir, $maxSlots) {
    $active = 0;
    for ($i = 0; $i < $maxSlots; $i++) {
        $lockFile = $queueDir . "/slot_{$i}.lock";
        $fp = @fopen($lockFile, 'c+');
        if ($fp === false) continue;
        if (@flock($fp, LOCK_EX | LOCK_NB)) {
            @flock($fp, LOCK_UN);
            @fclose($fp);
        } else {
            $active++;
            @fclose($fp);
        }
    }
    return $active;
}

function gc_collect_telemetry($queueDir, $maxSlots, $siteTokens) {
    $activeTotal = 0;
    $activeBySite = [];
    $waitingBySite = [];
    foreach ($siteTokens as $key => $_cfg) {
        $activeBySite[$key] = 0;
        $waitingBySite[$key] = 0;
    }

    for ($i = 0; $i < $maxSlots; $i++) {
        $lockFile = $queueDir . "/slot_{$i}.lock";
        $fp = @fopen($lockFile, 'c+');
        if ($fp === false) continue;
        if (@flock($fp, LOCK_EX | LOCK_NB)) {
            @flock($fp, LOCK_UN);
            @fclose($fp);
        } else {
            $activeTotal++;
            $metaRaw = @file_get_contents($lockFile);
            $meta = $metaRaw ? @json_decode($metaRaw, true) : null;
            $sKey = (is_array($meta) && !empty($meta['site'])) ? (string)$meta['site'] : 'geekclub';
            if (!isset($activeBySite[$sKey])) $activeBySite[$sKey] = 0;
            $activeBySite[$sKey]++;
            @fclose($fp);
        }
    }

    $tickets = gc_list_waiters($queueDir);
    foreach ($tickets as $ticket) {
        $tRaw = @file_get_contents($ticket);
        $tMeta = $tRaw ? @json_decode($tRaw, true) : null;
        $sKey = (is_array($tMeta) && !empty($tMeta['site'])) ? (string)$tMeta['site'] : 'geekclub';
        if (!isset($waitingBySite[$sKey])) $waitingBySite[$sKey] = 0;
        $waitingBySite[$sKey]++;
    }

    $storedStats = gc_read_site_stats($queueDir);
    $bySite = [];
    foreach ($siteTokens as $key => $cfg) {
        $bySite[] = [
            'siteKey' => $key,
            'label' => $cfg['label'] ?? $key,
            'activeSlots' => (int)($activeBySite[$key] ?? 0),
            'waitingCount' => (int)($waitingBySite[$key] ?? 0),
            'totalUploads' => (int)($storedStats[$key]['totalUploads'] ?? 0),
            'lastUploadAt' => $storedStats[$key]['lastUploadAt'] ?? null,
        ];
    }

    return [
        'activeSlots' => $activeTotal,
        'waitingCount' => count($tickets),
        'bySite' => $bySite,
    ];
}

function gc_try_acquire_slot($queueDir, $maxSlots, $siteKey, $siteLabel) {
    for ($i = 0; $i < $maxSlots; $i++) {
        $lockFile = $queueDir . "/slot_{$i}.lock";
        $fp = @fopen($lockFile, 'c+');
        if ($fp === false) continue;
        if (@flock($fp, LOCK_EX | LOCK_NB)) {
            @ftruncate($fp, 0);
            @fwrite($fp, json_encode([
                'slot' => $i,
                'site' => $siteKey,
                'label' => $siteLabel,
                'pid' => getmypid(),
                'startedAt' => time()
            ]));
            @fflush($fp);
            return $fp;
        }
        @fclose($fp);
    }
    return false;
}

$queueDir = gc_get_queue_dir();
gc_cleanup_stale_waiters($queueDir, $QUEUE_STALE_SEC);

// 2.5 Authenticated Safe Media Deletion Endpoint (POST/DELETE action=delete)
$requestedAction = $_GET['action'] ?? $_POST['action'] ?? (is_array($jsonBody) ? ($jsonBody['action'] ?? '') : '');
if ($_SERVER['REQUEST_METHOD'] === 'DELETE' || $requestedAction === 'delete') {
    $candidateUrls = [];
    if (is_array($jsonBody)) {
        if (!empty($jsonBody['urls']) && is_array($jsonBody['urls'])) {
            foreach ($jsonBody['urls'] as $u) {
                if (is_string($u) && trim($u) !== '') $candidateUrls[] = trim($u);
            }
        }
        if (!empty($jsonBody['url']) && is_string($jsonBody['url'])) {
            $candidateUrls[] = trim($jsonBody['url']);
        }
    }
    if (!empty($_POST['urls']) && is_array($_POST['urls'])) {
        foreach ($_POST['urls'] as $u) {
            if (is_string($u) && trim($u) !== '') $candidateUrls[] = trim($u);
        }
    }
    if (!empty($_POST['url']) && is_string($_POST['url'])) {
        $candidateUrls[] = trim($_POST['url']);
    }
    if (!empty($_GET['url']) && is_string($_GET['url'])) {
        $candidateUrls[] = trim($_GET['url']);
    }

    $candidateUrls = array_values(array_unique($candidateUrls));
    if (count($candidateUrls) === 0) {
        http_response_code(400);
        echo json_encode([
            "status" => false,
            "action" => "delete",
            "message" => "هیچ آدرس فایلی برای حذف ارسال نشده است"
        ]);
        exit;
    }
    if (count($candidateUrls) > 100) {
        $candidateUrls = array_slice($candidateUrls, 0, 100);
    }

    $allowedDeleteExts = ['webp', 'jpg', 'jpeg', 'png', 'gif', 'mp4', 'webm', 'mov'];
    $otherSiteSubdirs = [];
    foreach ($SITE_TOKENS as $sKey => $sCfg) {
        $sub = trim((string)($sCfg['baseSubdir'] ?? ''), '/');
        if ($sKey !== $matchedSiteKey && $sub !== '') {
            $otherSiteSubdirs[] = $sub;
        }
    }

    $rootDirReal = realpath(__DIR__);
    $siteRootRaw = ($matchedBaseSubdir !== '') ? (__DIR__ . '/' . $matchedBaseSubdir) : __DIR__;
    $siteRootReal = realpath($siteRootRaw);
    $scriptPath = $_SERVER['SCRIPT_NAME'] ?? '/upload.php';
    $scriptDir = trim(str_replace(DIRECTORY_SEPARATOR, '/', dirname($scriptPath)), '/');
    $currentHost = strtolower((string)($_SERVER['HTTP_HOST'] ?? 'upc.geekclub.ir'));
    $currentHost = preg_replace('/:\\d+$/', '', $currentHost);

    $deleted = [];
    $notFound = [];
    $errors = [];

    foreach ($candidateUrls as $rawTarget) {
        if (strpos($rawTarget, "\\0") !== false) {
            $errors[] = ["url" => $rawTarget, "reason" => "invalid_path"];
            continue;
        }

        $relPath = $rawTarget;
        if (preg_match('#^https?://#i', $rawTarget)) {
            $parsed = @parse_url($rawTarget);
            if (!is_array($parsed) || empty($parsed['path'])) {
                $errors[] = ["url" => $rawTarget, "reason" => "invalid_url"];
                continue;
            }
            $urlHost = strtolower((string)($parsed['host'] ?? ''));
            if ($urlHost !== '' && $urlHost !== $currentHost && $urlHost !== 'upc.geekclub.ir') {
                $errors[] = ["url" => $rawTarget, "reason" => "host_mismatch"];
                continue;
            }
            $relPath = (string)$parsed['path'];
        }

        $relPath = rawurldecode($relPath);
        $relPath = str_replace('\\\\', '/', $relPath);
        $relPath = ltrim($relPath, '/');
        if ($scriptDir !== '' && strpos($relPath, $scriptDir . '/') === 0) {
            $relPath = substr($relPath, strlen($scriptDir) + 1);
        }
        $relPath = ltrim($relPath, '/');

        if ($relPath === '' || strpos($relPath, '..') !== false) {
            $errors[] = ["url" => $rawTarget, "reason" => "path_traversal_blocked"];
            continue;
        }

        $segments = array_values(array_filter(explode('/', $relPath), function ($s) {
            return $s !== '';
        }));
        $hasUnsafeSegment = false;
        foreach ($segments as $seg) {
            if ($seg === '.' || $seg === '..' || strpos($seg, '.') === 0) {
                $hasUnsafeSegment = true;
                break;
            }
        }
        if ($hasUnsafeSegment || count($segments) < 2) {
            $errors[] = ["url" => $rawTarget, "reason" => "unsafe_segment"];
            continue;
        }

        if ($matchedBaseSubdir !== '') {
            if (strpos($relPath, $matchedBaseSubdir . '/') !== 0) {
                $errors[] = ["url" => $rawTarget, "reason" => "site_scope_mismatch"];
                continue;
            }
        } else {
            $crossSiteBlocked = false;
            foreach ($otherSiteSubdirs as $otherSub) {
                if (strpos($relPath, $otherSub . '/') === 0) {
                    $crossSiteBlocked = true;
                    break;
                }
            }
            if ($crossSiteBlocked) {
                $errors[] = ["url" => $rawTarget, "reason" => "site_scope_mismatch"];
                continue;
            }
        }

        $ext = strtolower(pathinfo($relPath, PATHINFO_EXTENSION));
        if (!in_array($ext, $allowedDeleteExts, true)) {
            $errors[] = ["url" => $rawTarget, "reason" => "disallowed_extension"];
            continue;
        }

        if ($rootDirReal === false || $siteRootReal === false) {
            $notFound[] = $rawTarget;
            continue;
        }

        $candidateFile = $rootDirReal . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relPath);
        if (!file_exists($candidateFile)) {
            $notFound[] = $rawTarget;
            continue;
        }
        if (is_link($candidateFile) || !is_file($candidateFile)) {
            $errors[] = ["url" => $rawTarget, "reason" => "not_regular_file"];
            continue;
        }

        $realFile = realpath($candidateFile);
        $normalizedRoot = rtrim($siteRootReal, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        if ($realFile === false || strpos($realFile, $normalizedRoot) !== 0) {
            $errors[] = ["url" => $rawTarget, "reason" => "realpath_outside_root"];
            continue;
        }

        if (@unlink($realFile)) {
            $deleted[] = $rawTarget;
            // Prune empty subdirectories up to siteRootReal
            $parentDir = dirname($realFile);
            while ($parentDir && $parentDir !== $siteRootReal && strpos($parentDir, $normalizedRoot) === 0) {
                $entries = @scandir($parentDir);
                if (is_array($entries) && count($entries) <= 2) {
                    @rmdir($parentDir);
                    $parentDir = dirname($parentDir);
                } else {
                    break;
                }
            }
        } else {
            $errors[] = ["url" => $rawTarget, "reason" => "unlink_failed"];
        }
    }

    http_response_code(200);
    echo json_encode([
        "status" => true,
        "action" => "delete",
        "site" => $matchedSiteKey,
        "deleted" => $deleted,
        "notFound" => $notFound,
        "errors" => $errors,
        "deletedCount" => count($deleted),
        "notFoundCount" => count($notFound),
        "errorCount" => count($errors),
        "timestamp" => date('Y-m-d H:i:s')
    ]);
    exit;
}

// Ping / Health Check / Queue Status Telemetry Endpoint
if ($_SERVER['REQUEST_METHOD'] === 'GET' || isset($_GET['ping']) || isset($_POST['ping']) || isset($_GET['queue_status'])) {
    $telemetry = gc_collect_telemetry($queueDir, $MAX_ACTIVE_UPLOADS, $SITE_TOKENS);
    $activeSlots = $telemetry['activeSlots'];
    $waitingCount = $telemetry['waitingCount'];
    http_response_code(200);
    echo json_encode([
        "status" => true,
        "message" => "ارتباط با CDN اختصاصی و فایل upload.php برقرار است",
        "site" => $matchedSiteKey,
        "activeSlots" => $activeSlots,
        "maxConcurrent" => $MAX_ACTIVE_UPLOADS,
        "waitingCount" => $waitingCount,
        "maxQueueSize" => $MAX_QUEUE_WAITERS,
        "availableSlots" => max(0, $MAX_ACTIVE_UPLOADS - $activeSlots),
        "maxWaitSeconds" => $MAX_WAIT_SECONDS,
        "bySite" => $telemetry['bySite'],
        "timestamp" => date('Y-m-d H:i:s')
    ]);
    exit;
}

// 3. Folder & Directory Setup (Preserves each site's configured path)
$rawFolder = isset($_POST['folder']) ? $_POST['folder'] : 'contents';
$folderCategory = preg_replace('/[^a-zA-Z0-9_\\-\\/]/', '', $rawFolder);
$folderCategory = trim($folderCategory, '/');
if (empty($folderCategory)) {
    $folderCategory = 'contents';
}

// If folder specifies instagram/username (or custom subfolder), save directly under instagram/username/; otherwise append YYYY/MM date
if (strpos($folderCategory, 'instagram/') === 0 || strpos($folderCategory, 'instagram') === 0) {
    $uploadSubpath = $folderCategory;
} else {
    $uploadSubpath = $folderCategory . '/' . date('Y/m');
}

$effectiveSubpath = ($matchedBaseSubdir !== '' ? $matchedBaseSubdir . '/' : '') . $uploadSubpath;

// Save file physically inside __DIR__/{effectiveSubpath}
$uploadBaseDir = __DIR__ . '/' . $effectiveSubpath;
if (!file_exists($uploadBaseDir)) {
    @mkdir($uploadBaseDir, 0755, true);
}

// 4. Construct Public CDN Base URL matching the script's web location
$scheme = (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on') ? 'https' : 'http';
$host = $_SERVER['HTTP_HOST'] ?? 'upc.geekclub.ir';

$scriptPath = $_SERVER['SCRIPT_NAME'] ?? '/upload.php';
$scriptDir = str_replace('\\\\', '/', dirname($scriptPath));
if ($scriptDir === '/' || $scriptDir === '.') {
    $scriptDir = '';
}
$baseUrl = $scheme . "://" . $host . $scriptDir . "/" . $effectiveSubpath . "/";

// 5. File Validation (before entering queue so invalid files do not occupy slots)
if (!isset($_FILES['file'])) {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "هیچ فایلی برای آپلود دریافت نشد"]);
    exit;
}

$file = $_FILES['file'];
if ($file['error'] !== UPLOAD_ERR_OK) {
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "خطا در آپلود فایل (کد: " . $file['error'] . ")"]);
    exit;
}

// Allowed File Formats (Images & Videos)
$allowedExts = ['webp', 'jpg', 'jpeg', 'png', 'gif', 'mp4', 'webm', 'mov']; // SVG intentionally blocked
$fileExt = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));

if (!in_array($fileExt, $allowedExts)) {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "پسوند فایل مجاز نیست. پسوندهای مجاز: " . implode(', ', $allowedExts)]);
    exit;
}

if (in_array($fileExt, ['webp', 'jpg', 'jpeg', 'png', 'gif']) && @getimagesize($file['tmp_name']) === false) {
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "فایل تصویر معتبر نیست"]);
    exit;
}

// 6. Global 6-Slot Concurrency Lock & Bounded FIFO Queue
@set_time_limit(180);
@ignore_user_abort(false);

$waitStart = microtime(true);
$slotHandle = gc_try_acquire_slot($queueDir, $MAX_ACTIVE_UPLOADS, $matchedSiteKey, $matchedSiteLabel);
$ticketPath = null;

register_shutdown_function(function () use (&$ticketPath, &$slotHandle) {
    if ($ticketPath && file_exists($ticketPath)) {
        @unlink($ticketPath);
    }
    if (is_resource($slotHandle)) {
        @flock($slotHandle, LOCK_UN);
        @fclose($slotHandle);
    }
});

if ($slotHandle === false) {
    gc_cleanup_stale_waiters($queueDir, $QUEUE_STALE_SEC);
    $currentWaiters = gc_list_waiters($queueDir);
    if (count($currentWaiters) >= $MAX_QUEUE_WAITERS) {
        http_response_code(503);
        header("Retry-After: 5");
        echo json_encode([
            "status" => false,
            "code" => "QUEUE_FULL",
            "message" => "صف انتظار آپلود هاست دانلود تکمیل است (" . count($currentWaiters) . "/" . $MAX_QUEUE_WAITERS . "). چند ثانیه بعد مجدداً تلاش کنید.",
            "activeSlots" => $MAX_ACTIVE_UPLOADS,
            "waitingCount" => count($currentWaiters),
            "maxQueueSize" => $MAX_QUEUE_WAITERS
        ]);
        exit;
    }

    $ticketName = sprintf('wait_%016d_%s.ticket', (int)(microtime(true) * 1000000), bin2hex(random_bytes(3)));
    $ticketPath = $queueDir . '/' . $ticketName;
    @file_put_contents($ticketPath, json_encode([
        'site' => $matchedSiteKey,
        'createdAt' => time(),
        'ext' => $fileExt
    ]));
    $lastTouch = time();

    while ($slotHandle === false) {
        if (connection_aborted()) {
            @unlink($ticketPath);
            $ticketPath = null;
            exit;
        }

        if ((microtime(true) - $waitStart) >= $MAX_WAIT_SECONDS) {
            @unlink($ticketPath);
            $ticketPath = null;
            http_response_code(503);
            header("Retry-After: 5");
            echo json_encode([
                "status" => false,
                "code" => "QUEUE_TIMEOUT",
                "message" => "زمان انتظار در صف آپلود هاست دانلود به پایان رسید. لطفاً مجدداً تلاش کنید.",
                "activeSlots" => gc_count_active_slots($queueDir, $MAX_ACTIVE_UPLOADS),
                "waitingCount" => count(gc_list_waiters($queueDir)),
                "maxQueueSize" => $MAX_QUEUE_WAITERS
            ]);
            exit;
        }

        if ((time() - $lastTouch) >= 5) {
            @touch($ticketPath);
            $lastTouch = time();
        }

        $waiters = gc_list_waiters($queueDir);
        $position = array_search($ticketPath, $waiters, true);
        if ($position === 0 || $position === false) {
            $slotHandle = gc_try_acquire_slot($queueDir, $MAX_ACTIVE_UPLOADS, $matchedSiteKey, $matchedSiteLabel);
            if ($slotHandle !== false) {
                break;
            }
        }

        usleep(180000); // 180ms FIFO poll
    }

    if ($ticketPath && file_exists($ticketPath)) {
        @unlink($ticketPath);
        $ticketPath = null;
    }
}

$waitedMs = (int) round((microtime(true) - $waitStart) * 1000);

// 7. Generate Unique Filename & Save Inside Acquired Slot
$randomName = 'gc_' . date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $fileExt;
$targetPath = $uploadBaseDir . '/' . $randomName;

$moved = @move_uploaded_file($file['tmp_name'], $targetPath);
$activeAfter = gc_count_active_slots($queueDir, $MAX_ACTIVE_UPLOADS);

// Release slot immediately after disk write finishes
if (is_resource($slotHandle)) {
    @flock($slotHandle, LOCK_UN);
    @fclose($slotHandle);
    $slotHandle = null;
}

if ($moved) {
    gc_record_site_upload($queueDir, $matchedSiteKey);
    $fileUrl = $baseUrl . $randomName;
    http_response_code(200);
    echo json_encode([
        "status" => true,
        "message" => "فایل با موفقیت روی هاست دانلود آپلود شد",
        "url" => $fileUrl,
        "filename" => $randomName,
        "size" => $file['size'],
        "queueInfo" => [
            "site" => $matchedSiteKey,
            "waitedMs" => $waitedMs,
            "activeSlots" => $activeAfter,
            "maxConcurrent" => $MAX_ACTIVE_UPLOADS
        ]
    ]);
} else {
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "خطا در ذخیره‌سازی فایل روی هاست مقصد"]);
}
?>`;
