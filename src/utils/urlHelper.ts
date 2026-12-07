import { Platform, Category, MediaSlide, ProviderMetadata, inferCategoryFromContent } from '../types/content';
import { FALLBACK_IMAGES } from './imageHelper';
import { transferExternalUrlToCDN } from '../services/cdnService';

export interface ParsedUrlResult {
  platform: Platform;
  embedUrl: string;
  sourceDomain: string;
  detectedId?: string;
}

export interface ExtractedMetadata {
  platform: Platform;
  title: string;
  description: string;
  authorName: string;
  thumbnail: string;
  embedUrl: string;
  tags: string[];
  category: Category;
  readingOrWatchTime: string;
  sourceDomain: string;
  sourceName?: string;
  sourceHandle?: string;
  slides?: MediaSlide[];
  videoUrl?: string;
  mediaType?: 'video' | 'image' | 'carousel';
  images?: string[];
  providerMetadata?: ProviderMetadata;
  data?: any;
}

export function extractInstagramShortcode(rawUrl: string): string {
  if (!rawUrl) return '';
  const clean = rawUrl.trim();
  const match = clean.match(/(?:instagram\.com|instagr\.am)\/(?:[^\/\s]+\/)*(?:p|reel|reels|tv|share\/p|share\/reel|share)\/([a-zA-Z0-9_-]+)/i) ||
                clean.match(/(?:instagram\.com|instagr\.am)\/(?:p|reel|reels|tv)\/([a-zA-Z0-9_-]+)/i) ||
                clean.match(/(?:instagram\.com|instagr\.am)\/([a-zA-Z0-9_-]{5,})/i);
  return match ? match[1] : '';
}

export function parseContentUrl(inputUrl: string): ParsedUrlResult {
  const url = inputUrl.trim();
  
  // Check YouTube
  const youtubeMatch = url.match(
    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i
  );
  if (youtubeMatch && youtubeMatch[1]) {
    const videoId = youtubeMatch[1];
    return {
      platform: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
      sourceDomain: 'youtube.com',
      detectedId: videoId
    };
  }

  // Check Instagram
  if (url.includes('instagram.com') || url.includes('instagr.am')) {
    const postCode = extractInstagramShortcode(url) || 'post';
    return {
      platform: 'instagram',
      embedUrl: `https://www.instagram.com/p/${postCode}/embed`,
      sourceDomain: 'instagram.com',
      detectedId: postCode !== 'post' ? postCode : undefined
    };
  }

  // Check Aparat (aparat.com/v/XXXXX)
  const aparatMatch = url.match(
    /(?:aparat\.com\/(?:v|video\/video\/embed\/videohash)\/([a-zA-Z0-9]+))/i
  );
  if (aparatMatch && aparatMatch[1]) {
    const videoId = aparatMatch[1];
    return {
      platform: 'aparat',
      embedUrl: `https://www.aparat.com/video/video/embed/videohash/${videoId}/vt/frame`,
      sourceDomain: 'aparat.com',
      detectedId: videoId
    };
  }

  // Check Telegram (t.me/channel/123 or t.me/s/channel/123 or telegram.me/channel/123)
  const tgMatch = url.match(/(?:t\.me|telegram\.me|telegram\.dog)\/(?:s\/)?([a-zA-Z0-9_]{3,})(?:\/(\d+))?/i);
  if (tgMatch && tgMatch[1]) {
    const channel = tgMatch[1];
    const msgId = tgMatch[2];
    const slug = msgId ? `${channel}/${msgId}` : channel;
    return {
      platform: 'telegram',
      embedUrl: msgId ? `https://t.me/${channel}/${msgId}?embed=1` : `https://t.me/s/${channel}`,
      sourceDomain: 't.me',
      detectedId: slug
    };
  }

  // Fallback to website article
  let domain = 'web';
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    domain = parsed.hostname.replace('www.', '');
  } catch {
    // keep default
  }

  return {
    platform: 'article',
    embedUrl: url.startsWith('http') ? url : `https://${url}`,
    sourceDomain: domain
  };
}

// Convert slug like 'modern-web-architecture-guide' into readable title
function slugToTitle(slug: string): string {
  if (!slug) return '';
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, ' ')
    .replace(/\.[a-z0-9]+$/i, '')
    .trim();
}

/**
 * Automatically fetches / extracts platform metadata (Title, Author, Thumbnail, Description)
 * from YouTube, Instagram, or Web Articles using oEmbed APIs and heuristic parsing.
 */
export async function fetchMetadataFromUrl(rawUrl: string): Promise<ExtractedMetadata> {
  const cleanUrl = rawUrl.trim();
  const parsed = parseContentUrl(cleanUrl);

  // 1. PRIMARY STEP: Use Server-side Proxy (/api/extract-metadata) - allow up to 120s for Instagram (Apify + +18 SocialCrawl + batch CDN slides)
  try {
    const controller = new AbortController();
    const requestTimeoutMs = parsed.platform === 'instagram' ? 120000 : 12000;
    const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
    const res = await fetch(`/api/extract-metadata?url=${encodeURIComponent(cleanUrl)}`, {
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data.success && (data.title || data.thumbnail)) {
        const platform = data.platform || parsed.platform;
        const inferredCat = inferCategoryFromContent(data.title || '', data.description || '', data.tags || []);
        let rawThumbnail = data.thumbnail || '';
        if (rawThumbnail && rawThumbnail.includes('upc.geekclub.ir/uploads/')) {
          rawThumbnail = rawThumbnail.substring(rawThumbnail.indexOf('/uploads/'));
        }
        if (rawThumbnail && !rawThumbnail.startsWith('http') && !rawThumbnail.startsWith('data:')) {
          rawThumbnail = rawThumbnail.startsWith('/') ? rawThumbnail : `/${rawThumbnail}`;
        }
        return {
          platform,
          title: data.title || '',
          description: data.description || '',
          authorName: data.authorName || '',
          thumbnail: rawThumbnail,
          embedUrl: data.embedUrl || parsed.embedUrl,
          tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags : ['محتوا', 'فناوری'],
          category: data.category || inferredCat,
          readingOrWatchTime: data.readingOrWatchTime || (platform === 'youtube' ? 'ویدیو یوتیوب' : '۵ دقیقه'),
          sourceDomain: parsed.sourceDomain,
          sourceName: data.sourceName || '',
          sourceHandle: data.sourceHandle || '',
          videoUrl: data.videoUrl || '',
          mediaType: data.mediaType,
          images: data.images,
          slides: data.slides,
          providerMetadata: data.providerMetadata,
          data: data.data
        };
      }
    }
  } catch (err) {
    console.warn('Server metadata extract timeout or error, executing instant local fallback:', err);
  }

  // Default fallback values
  let title = '';
  let description = '';
  let authorName = '';
  let thumbnail = '';
  let tags: string[] = [];
  let category: Category = 'tech';
  let readingOrWatchTime = '۵ دقیقه';

  // 1. YouTube metadata extraction
  if (parsed.platform === 'youtube') {
    const videoId = parsed.detectedId;
    thumbnail = videoId 
      ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
      : FALLBACK_IMAGES.youtube;
    
    tags = ['یوتیوب', 'ویدیو', 'تکنولوژی'];
    category = 'tech';
    readingOrWatchTime = cleanUrl.includes('shorts') ? '۶۰ ثانیه شورت' : 'ویدیو یوتیوب';

    let ytHandle = '';
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      // Call public oEmbed for YouTube
      const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(cleanUrl)}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data.title) title = data.title;
        if (data.author_name) authorName = data.author_name;
        if (data.thumbnail_url) thumbnail = data.thumbnail_url;
        if (typeof data.author_url === 'string') {
          const hm = data.author_url.match(/youtube\.com\/@([a-zA-Z0-9_.-]+)/i) ||
                     data.author_url.match(/youtube\.com\/(?:user|c)\/([a-zA-Z0-9_.-]+)/i);
          if (hm?.[1]) ytHandle = `@${hm[1]}`;
        }
      }
    } catch {
      // Graceful fallback
    }

    if (!title) {
      title = cleanUrl.includes('shorts') ? 'ویدیو کوتاه یوتیوب (Shorts)' : 'ویدیو آموزشی در یوتیوب';
    }
    if (!authorName) {
      authorName = 'کانال یوتیوب';
    }
    if (!description) {
      description = `ویدیوی جذاب منتشر شده در پلتفرم یوتیوب توسط ${authorName}. جهت مشاهده کامل ویدیو روی دکمه پخش کلیک کنید.`;
    }

    const inferredCat = inferCategoryFromContent(title, description, tags);

    // Auto transfer cover photo to CDN or clean SVG fallback
    if (thumbnail && !thumbnail.includes('upc.geekclub.ir') && !thumbnail.startsWith('data:')) {
      try {
        thumbnail = await transferExternalUrlToCDN(thumbnail, 'contents', 'yt_cover');
      } catch {
        thumbnail = FALLBACK_IMAGES.youtube;
      }
    }

    return {
      platform: 'youtube',
      title,
      description,
      authorName,
      thumbnail,
      embedUrl: parsed.embedUrl,
      tags,
      category: inferredCat,
      readingOrWatchTime,
      sourceDomain: 'youtube.com',
      sourceName: authorName,
      sourceHandle: ytHandle
    };
  }

  // 2. Instagram metadata extraction
  if (parsed.platform === 'instagram') {
    thumbnail = FALLBACK_IMAGES.instagram;
    tags = ['اینستاگرام', 'رسانه', 'آلبوم'];
    category = 'entertainment';
    readingOrWatchTime = cleanUrl.includes('reel') ? 'ریلز اینستاگرام' : 'پست اینستاگرام';
    authorName = 'پیج اینستاگرام';

    const slides: MediaSlide[] = [];
    const videoUrl = '';
    const mediaType: 'video' | 'image' | 'carousel' = 'image';
    const images: string[] = [];
    const igHandle = '';

    if (!title) {
      title = cleanUrl.includes('reel') ? 'ریلز ویدیویی در اینستاگرام' : 'پست منتخب در اینستاگرام';
    }
    if (!description) {
      description = `محتوای به اشتراک گذاشته شده در اینستاگرام توسط ${authorName}. برای مشاهده تعاملی روی کارت کلیک نمایید.`;
    }

    const inferredIgCat = inferCategoryFromContent(title, description, tags);

    return {
      platform: 'instagram',
      title,
      description,
      authorName,
      thumbnail,
      embedUrl: parsed.embedUrl,
      tags,
      category: inferredIgCat,
      readingOrWatchTime,
      sourceDomain: 'instagram.com',
      sourceName: authorName,
      sourceHandle: igHandle,
      slides,
      videoUrl,
      mediaType,
      images
    };
  }

  // 3. Aparat metadata extraction
  if (parsed.platform === 'aparat') {
    thumbnail = FALLBACK_IMAGES.aparat;
    tags = ['آپارات', 'ویدیو', 'فناوری'];
    category = 'tech';
    readingOrWatchTime = 'ویدیو آپارات';
    authorName = 'کانال آپارات';

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetch(`https://www.aparat.com/etc/api/oembed?url=${encodeURIComponent(cleanUrl)}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data.title) title = data.title;
        if (data.author_name) authorName = data.author_name;
        if (data.thumbnail_url) thumbnail = data.thumbnail_url;
      }
    } catch {
      // Graceful fallback
    }

    if (!title) {
      title = 'ویدیو آموزشی در آپارات';
    }
    if (!description) {
      description = `ویدیوی جذاب منتشر شده در پلتفرم آپارات توسط ${authorName}. برای پخش مستقیم ویدیو روی کارت کلیک کنید.`;
    }

    const inferredAparatCat = inferCategoryFromContent(title, description, tags);

    return {
      platform: 'aparat',
      title,
      description,
      authorName,
      thumbnail,
      embedUrl: parsed.embedUrl,
      tags,
      category: inferredAparatCat,
      readingOrWatchTime,
      sourceDomain: 'aparat.com'
    };
  }

  // 3.5 Telegram fallback metadata
  if (parsed.platform === 'telegram') {
    const channelMatch = cleanUrl.match(/(?:t\.me|telegram\.me|telegram\.dog)\/(?:s\/)?([a-zA-Z0-9_]{3,})/i);
    const channelHandle = channelMatch?.[1] || 'telegram';
    const inferredTitle = `پست کانال @${channelHandle} در تلگرام`;
    const inferredDesc = `محتوای منتشر شده در کانال تلگرامی @${channelHandle}.`;
    return {
      platform: 'telegram',
      title: inferredTitle,
      description: inferredDesc,
      authorName: `@${channelHandle}`,
      thumbnail: FALLBACK_IMAGES.telegram,
      embedUrl: parsed.embedUrl,
      tags: ['تلگرام', channelHandle, 'محتوا'],
      category: inferCategoryFromContent(inferredTitle, inferredDesc, ['تلگرام']),
      readingOrWatchTime: 'پست تلگرام',
      sourceDomain: 't.me',
      sourceName: channelHandle,
      sourceHandle: `@${channelHandle}`
    };
  }

  // 4. Web Article metadata extraction
  thumbnail = FALLBACK_IMAGES.article;
  tags = ['مقاله', 'وبسایت', parsed.sourceDomain];
  category = 'tech';
  readingOrWatchTime = '۶ دقیقه مطالعه';
  authorName = parsed.sourceDomain;
  let articleSiteName = '';

  // 1. Call server proxy route (/api/extract-metadata) to bypass browser CORS and fetch real meta description, title, image
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);
    const apiRes = await fetch(`/api/extract-metadata?url=${encodeURIComponent(cleanUrl)}`, {
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (apiRes.ok) {
      const contentType = apiRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const metaData = await apiRes.json();
        if (metaData.title) title = metaData.title;
        if (metaData.description) description = metaData.description;
        if (metaData.image) thumbnail = metaData.image;
        if (metaData.author) authorName = metaData.author;
        if (metaData.sourceName) articleSiteName = metaData.sourceName;
      }
    }
  } catch (err) {
    console.warn('Server metadata proxy extraction fallback:', err);
  }

  // 2. Client-side fallback: if title or description is missing, try allorigins CORS proxy
  if (!title || !description) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(cleanUrl)}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data && data.contents && typeof data.contents === 'string') {
          const html = data.contents;

          if (!articleSiteName) {
            const sm = html.match(/<meta\s+property=["']og:site_name["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:site_name["']/i);
            if (sm && sm[1]) articleSiteName = sm[1].trim();
          }

          if (!title) {
            const tm = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i) ||
                       html.match(/<title[^>]*>(.*?)<\/title>/i);
            if (tm && tm[1]) title = tm[1].replace(/<[^>]*>/g, '').trim();
          }

          if (!description) {
            const dm = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:description["']/i) ||
                       html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i);
            if (dm && dm[1]) description = dm[1].trim();
          }

          if (!thumbnail || thumbnail.includes('unsplash')) {
            const im = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:image["']/i);
            if (im && im[1]) thumbnail = im[1].trim();
          }
        }
      }
    } catch {
      // Fallback
    }
  }

  // 3. Fallback to oEmbed if title or author is still missing
  if (!title || !authorName) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(cleanUrl)}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (!title && data.title) title = data.title;
        if (data.author_name) authorName = data.author_name;
        if (data.thumbnail_url) thumbnail = data.thumbnail_url;
        if (!articleSiteName && data.provider_name) articleSiteName = data.provider_name;
      }
    } catch {
      // Graceful fallback
    }
  }

  if (!title) {
    title = `مقاله تخصصی در ${parsed.sourceDomain}`;
  }

  if (!description) {
    description = `مقاله و بررسی تحلیلی منتشر شده در وبسایت ${parsed.sourceDomain}. برای مطالعه کامل، گزینه حالت مطالعه را انتخاب فرمایید.`;
  }

  const inferredArtCat = inferCategoryFromContent(title, description, tags);

  return {
    platform: 'article',
    title,
    description,
    authorName,
    thumbnail,
    embedUrl: parsed.embedUrl,
    tags,
    category: inferredArtCat,
    readingOrWatchTime,
    sourceDomain: parsed.sourceDomain,
    sourceName: articleSiteName
  };
}
