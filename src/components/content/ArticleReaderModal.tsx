import React, { useState, useEffect } from 'react';
import { 
  X, 
  ExternalLink, 
  BookOpen, 
  Clock, 
  ThumbsUp, 
  ThumbsDown, 
  Share2, 
  MessageSquare,
  Bookmark,
  Youtube,
  Video,
  Play,
  ChevronLeft,
  ChevronRight,
  Layers,
  Check,
  Send,
  TrendingUp,
  Download,
  RefreshCw
} from 'lucide-react';
import { ContentItem, MediaSlide, shouldDisplayTitle, getContentScore } from '../../types/content';
import { handleImageError, getPlatformFallbackImage, resolveCoverImageUrl, resolveVideoUrl, retainCoverImageInCache } from '../../utils/imageHelper';
import { YouTubePlayer } from './YouTubePlayer';

interface ArticleReaderModalProps {
  item: ContentItem | null;
  onClose: () => void;
  onLike: (id: string) => void;
  onDislike: (id: string) => void;
  onOpenComments: (item: ContentItem) => void;
  onToggleSave: (id: string) => void;
  onShare: (item: ContentItem) => void;
  onEnrichedContent?: (contentId: string, updates: Partial<ContentItem>) => void;
}

export const ArticleReaderModal: React.FC<ArticleReaderModalProps> = ({
  item,
  onClose,
  onLike,
  onDislike,
  onOpenComments,
  onToggleSave,
  onShare,
  onEnrichedContent
}) => {
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [isPlayingIgVideo, setIsPlayingIgVideo] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const [isFetchingSlides, setIsFetchingSlides] = useState(false);
  const [fetchedSlidesOverride, setFetchedSlidesOverride] = useState<MediaSlide[] | null>(null);
  const [openedSlideIndices, setOpenedSlideIndices] = useState<number[]>([0]);
  const [showTelegramWidget, setShowTelegramWidget] = useState(false);
  const [tgVideoSrcOverride, setTgVideoSrcOverride] = useState<string | null>(null);
  const [tgVideoError, setTgVideoError] = useState(false);
  const [isRefreshingTgVideo, setIsRefreshingTgVideo] = useState(false);
  const [igVideoError, setIgVideoError] = useState(false);

  const autoFetchedIdsRef = React.useRef<Set<string>>(new Set());
  const tgRefreshAttemptedRef = React.useRef<Set<string>>(new Set());
  const igVideoRef = React.useRef<HTMLVideoElement | null>(null);

  // Normalize slides for Instagram (merges slides[] + extra images[] + videoUrl/thumbnail fallback without duplicating cover+video)
  const slideList: MediaSlide[] = React.useMemo(() => {
    if (!item) return [];
    const baseSlides = (fetchedSlidesOverride && fetchedSlidesOverride.length > 0 ? fetchedSlidesOverride : item.slides) || [];
    const merged: MediaSlide[] = [];
    const seenUrls = new Set<string>();

    const normalizeKey = (u?: string) => {
      if (!u) return '';
      let trimmed = u.trim().split('#')[0].split('?')[0];
      if (!trimmed) return '';
      if (trimmed.includes('/uploads/')) {
        trimmed = trimmed.substring(trimmed.indexOf('/uploads/'));
      }
      return trimmed;
    };

    for (const s of baseSlides) {
      if (!s || (!s.url && !s.thumbnail)) continue;
      const key = normalizeKey(s.url || s.thumbnail);
      if (key && !seenUrls.has(key)) {
        seenUrls.add(key);
        if (s.thumbnail) seenUrls.add(normalizeKey(s.thumbnail));
        merged.push(s);
      }
    }

    const extraImages = (item.images || []).filter(Boolean);

    // Ensure item.videoUrl is never dropped when baseSlides is empty and extraImages contains only the cover
    if (item.videoUrl && !merged.some((s) => s.type === 'video')) {
      const videoThumb = item.thumbnail || extraImages[0];
      const videoKey = normalizeKey(item.videoUrl);
      if (videoKey) seenUrls.add(videoKey);
      if (item.thumbnail) seenUrls.add(normalizeKey(item.thumbnail));
      merged.unshift({ type: 'video' as const, url: item.videoUrl, thumbnail: videoThumb });
    }

    const hasSingleBaseVideo =
      baseSlides.length <= 1 && merged.some((s) => s.type === 'video');

    for (const img of extraImages) {
      const key = normalizeKey(img);
      if (!key || seenUrls.has(key)) continue;
      // Single cover+video post: fold single cover image onto the video slide instead of creating a 2nd slide
      if (hasSingleBaseVideo && item.mediaType !== 'carousel' && extraImages.length <= 1) {
        const firstVid = merged.find((s) => s.type === 'video');
        if (firstVid && !firstVid.thumbnail) {
          firstVid.thumbnail = img;
        }
        seenUrls.add(key);
        continue;
      }
      seenUrls.add(key);
      merged.push({ type: 'image', url: img, thumbnail: img });
    }

    // Collapse 1 video + 1 cover image into a single video slide so slide badges do not appear
    if (merged.length === 2) {
      const vidSlide = merged.find((s) => s.type === 'video');
      const imgSlide = merged.find((s) => s.type === 'image');
      if (vidSlide && imgSlide) {
        const imgKey = normalizeKey(imgSlide.url || imgSlide.thumbnail);
        const vidThumbKey = normalizeKey(vidSlide.thumbnail);
        const isGenuineCarousel = item.mediaType === 'carousel' && baseSlides.length >= 2;
        if (!isGenuineCarousel || (imgKey && vidThumbKey && imgKey === vidThumbKey)) {
          return [{ ...vidSlide, thumbnail: vidSlide.thumbnail || imgSlide.url || item.thumbnail }];
        }
      }
    }

    if (merged.length > 0) return merged;
    if (item.videoUrl) {
      return [{ type: 'video' as const, url: item.videoUrl, thumbnail: item.thumbnail }];
    }
    if (item.thumbnail) {
      return [{ type: 'image' as const, url: item.thumbnail, thumbnail: item.thumbnail }];
    }
    return [];
  }, [item, fetchedSlidesOverride]);

  const hasMultipleSlides = slideList.length > 1;
  const activeSlide = slideList[activeSlideIndex] || slideList[0];

  const handlePlayIgVideo = React.useCallback((e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    setIgVideoError(false);
    setIsPlayingIgVideo(true);
    const videoEl = igVideoRef.current;
    if (videoEl) {
      try {
        const playPromise = videoEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            if (!videoEl.muted) {
              videoEl.muted = true;
              videoEl.play().catch(() => {});
            }
          });
        }
      } catch {}
    }
  }, []);

  const goToPrevSlide = () => {
    if (!hasMultipleSlides) return;
    setIsPlayingIgVideo(false);
    setIgVideoError(false);
    setActiveSlideIndex((prev) => (prev - 1 + slideList.length) % slideList.length);
  };

  const goToNextSlide = () => {
    if (!hasMultipleSlides) return;
    setIsPlayingIgVideo(false);
    setIgVideoError(false);
    setActiveSlideIndex((prev) => (prev + 1) % slideList.length);
  };

  const handleFetchAllSlides = React.useCallback(async () => {
    if (!item || item.platform !== 'instagram' || !item.url || isFetchingSlides) return;
    setIsFetchingSlides(true);
    try {
      let data: any = null;
      if (!item.id.startsWith('ig-')) {
        try {
          const enrichRes = await fetch(`/api/contents/${encodeURIComponent(item.id)}/enrich`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: item.url })
          });
          if (enrichRes.ok) {
            const json = await enrichRes.json();
            if (json?.success && json?.data && !json.data?.data?.instantFallback) {
              data = json.data;
            }
          }
        } catch {}
      }

      if (!data) {
        const res = await fetch(`/api/extract-metadata?url=${encodeURIComponent(item.url)}`);
        if (res.ok) {
          const json = await res.json();
          if (json && !json.data?.instantFallback) {
            data = json;
          }
        }
      }

      if (data) {
        const extractedSlides: MediaSlide[] = Array.isArray(data.slides) && data.slides.length > 0
          ? data.slides
          : Array.isArray(data.images) && data.images.length > 0
            ? data.images.map((img: string) => ({ type: 'image' as const, url: img, thumbnail: img }))
            : [];
        if (extractedSlides.length > 0 && extractedSlides.length >= slideList.length) {
          setFetchedSlidesOverride(extractedSlides);
          setActiveSlideIndex(0);
          onEnrichedContent?.(item.id, {
            slides: extractedSlides,
            apifyFetched: Boolean(data.apifyFetched || data.data?.apify),
            ...(Array.isArray(data.images) && data.images.length > 0 ? { images: data.images } : {}),
            ...(data.videoUrl ? { videoUrl: data.videoUrl } : {}),
            ...(data.thumbnail ? { thumbnail: data.thumbnail } : {}),
            mediaType: extractedSlides.length > 1 ? 'carousel' : (data.mediaType || item.mediaType)
          });
        }
      }
    } catch {
      // Ignore silent background check error
    } finally {
      setIsFetchingSlides(false);
    }
  }, [item, isFetchingSlides, slideList.length, onEnrichedContent]);

  // Reset slide index and clear modal image cache only when switching item or closing modal
  useEffect(() => {
    setActiveSlideIndex(0);
    setOpenedSlideIndices([0]);
    setIsPlayingIgVideo(false);
    setIsCopied(false);
    setIsZoomed(false);
    setFetchedSlidesOverride(null);
    setShowTelegramWidget(false);
    setTgVideoSrcOverride(null);
    setTgVideoError(false);
    setIsRefreshingTgVideo(false);
    setIgVideoError(false);

    if (
      item &&
      item.platform === 'instagram' &&
      item.url &&
      !item.id.startsWith('ig-') &&
      !item.videoUrl &&
      !item.apifyFetched &&
      (!item.slides || item.slides.length <= 1) &&
      (!item.images || item.images.length <= 1) &&
      !autoFetchedIdsRef.current.has(item.id)
    ) {
      autoFetchedIdsRef.current.add(item.id);
      void handleFetchAllSlides();
    }
  }, [item?.id]);

  const handleRefreshTelegramVideo = React.useCallback(async (): Promise<boolean> => {
    if (!item || item.platform !== 'telegram' || !item.url || isRefreshingTgVideo) return false;
    setIsRefreshingTgVideo(true);
    try {
      let freshData: any = null;
      if (item.id && !item.id.startsWith('tg_')) {
        try {
          const enrichRes = await fetch(`/api/contents/${encodeURIComponent(item.id)}/enrich`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: item.url })
          });
          if (enrichRes.ok) {
            const json = await enrichRes.json();
            if (json?.success && json?.data?.videoUrl) {
              freshData = json.data;
            }
          }
        } catch {}
      }

      if (!freshData) {
        const res = await fetch(`/api/extract-metadata?url=${encodeURIComponent(item.url)}`);
        if (res.ok) {
          const json = await res.json();
          if (json?.videoUrl) {
            freshData = json;
          }
        }
      }

      if (freshData?.videoUrl) {
        setTgVideoSrcOverride(freshData.videoUrl);
        setTgVideoError(false);
        onEnrichedContent?.(item.id, {
          videoUrl: freshData.videoUrl,
          ...(freshData.thumbnail ? { thumbnail: freshData.thumbnail } : {}),
          ...(Array.isArray(freshData.slides) && freshData.slides.length > 0 ? { slides: freshData.slides } : {})
        });
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setIsRefreshingTgVideo(false);
    }
  }, [item, isRefreshingTgVideo, onEnrichedContent]);

  // Reset opened slide tracker when popup closes while keeping loaded cover images cached in browser memory
  useEffect(() => {
    if (!item) {
      setOpenedSlideIndices([0]);
    }
  }, [item]);

  // Keep popup item cover image cached in browser memory across open/close cycles
  useEffect(() => {
    if (!item?.thumbnail) return;
    retainCoverImageInCache(resolveCoverImageUrl(item.thumbnail, item.platform, 'modal'));
  }, [item?.id, item?.thumbnail, item?.platform]);

  // Record every opened slide in state & retain its decoded Image object in persistent browser cache
  useEffect(() => {
    if (!item || item.platform !== 'instagram' || slideList.length === 0) return;
    setOpenedSlideIndices((prev) => (prev.includes(activeSlideIndex) ? prev : [...prev, activeSlideIndex]));
    const slide = slideList[activeSlideIndex];
    if (slide) {
      const rawUrl = slide.type === 'video' ? (slide.thumbnail || '') : (slide.url || slide.thumbnail || '');
      if (rawUrl) {
        retainCoverImageInCache(resolveCoverImageUrl(rawUrl, 'instagram', 'modal'));
      }
    }
  }, [item, activeSlideIndex, slideList]);

  // Keyboard navigation (ArrowLeft = Prev, ArrowRight = Next in LTR, Escape to close zoom or modal)
  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isZoomed) {
          setIsZoomed(false);
          return;
        }
        onClose();
        return;
      }
      if (item.platform === 'instagram' && slideList.length > 1) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setIsPlayingIgVideo(false);
          setActiveSlideIndex((prev) => (prev + 1) % slideList.length);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setIsPlayingIgVideo(false);
          setActiveSlideIndex((prev) => (prev - 1 + slideList.length) % slideList.length);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, slideList.length, isZoomed, onClose]);

  if (!item) return null;

  const getSourceButtonLabel = (): string => {
    if (!item) return 'بازکردن در منبع خبر';

    const urlLower = (item.url || '').toLowerCase();
    const domainLower = (item.sourceDomain || '').toLowerCase().replace(/^www\./, '');

    if (item.platform === 'instagram' || urlLower.includes('instagram.com') || domainLower.includes('instagram')) {
      return 'این صفحه را فالو کنید';
    }
    if (item.platform === 'youtube' || urlLower.includes('youtube.com') || urlLower.includes('youtu.be') || domainLower.includes('youtube')) {
      return 'نمایش در یوتیوب';
    }
    if (item.platform === 'aparat' || urlLower.includes('aparat.com') || domainLower.includes('aparat')) {
      return 'بازکردن در آپارات';
    }
    if (item.platform === 'telegram' || urlLower.includes('t.me') || urlLower.includes('telegram.me') || urlLower.includes('telegram.org') || domainLower.includes('telegram')) {
      return 'بازکردن در تلگرام';
    }

    if (domainLower) {
      if (domainLower.includes('zoomit')) return 'بازکردن در زومیت';
      if (domainLower.includes('digiato')) return 'بازکردن در دیجیاتو';
      if (domainLower.includes('virgool')) return 'بازکردن در ویرگول';
      if (domainLower.includes('zoomg')) return 'بازکردن در زومجی';
      if (domainLower.includes('gadgetnews')) return 'بازکردن در گجت نیوز';
      if (domainLower.includes('sarzamindownload')) return 'بازکردن در سرزمین دانلود';
      if (domainLower.includes('medium')) return 'بازکردن در مدیوم';
      if (domainLower.includes('github')) return 'بازکردن در گیت‌هاب';
      if (domainLower.includes('dev.to')) return 'بازکردن در Dev.to';
      if (domainLower.includes('p30download')) return 'بازکردن در پی‌سی دانلود';
      
      const siteName = domainLower.split('.')[0];
      const formattedName = siteName ? siteName.charAt(0).toUpperCase() + siteName.slice(1) : domainLower;
      return `بازکردن در ${formattedName}`;
    }

    return 'بازکردن در منبع خبر';
  };

  const getYouTubeVideoId = (): string => {
    const rawEmbed = (item?.embedUrl || '').trim();
    const rawUrl = (item?.url || '').trim();
    const match =
      rawEmbed.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i) ||
      rawUrl.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
    return match && match[1] ? match[1] : '';
  };

  const getYouTubeEmbedSrc = (): string => {
    const id = getYouTubeVideoId();
    if (id) {
      return `https://www.youtube.com/embed/${id}?autoplay=1&controls=1&rel=0&fs=1&playsinline=1&iv_load_policy=3`;
    }
    const base = (item?.embedUrl || item?.url || '').trim();
    if (!base) return '';
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}autoplay=1&controls=1&rel=0&fs=1&playsinline=1&iv_load_policy=3`;
  };

  const handleShareClick = () => {
    onShare(item);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const activeTgVideoUrl = item.platform === 'telegram' ? (tgVideoSrcOverride || item.videoUrl || '') : '';
  const hasTelegramMedia =
    item.platform === 'telegram' &&
    Boolean(
      showTelegramWidget ||
        activeTgVideoUrl ||
        item.thumbnail ||
        (item.embedUrl?.includes('t.me/') && item.embedUrl.includes('embed=1'))
    );
  const hasMediaSection = Boolean(
    item.platform === 'youtube' ||
      item.platform === 'aparat' ||
      (item.platform === 'instagram' && activeSlide) ||
      hasTelegramMedia ||
      (item.platform === 'article' && item.thumbnail)
  );

  return (
    <div 
      className="gc-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div 
        className={`gc-article-reader-modal modal-daily-box w-full ${
          hasMediaSection ? 'max-w-6xl' : 'max-w-4xl'
        } bg-slate-900 border border-slate-750 rounded-3xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden animate-in zoom-in-95 duration-200 my-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Header Bar */}
        <div className="p-3 sm:p-3.5 border-b border-slate-800 flex items-center justify-start bg-slate-900/95 backdrop-blur-xl shrink-0">
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن"
              className="w-9 h-9 p-0 m-0 leading-none text-center rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-400 hover:text-white transition cursor-pointer inline-flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5 block m-0 shrink-0" />
            </button>
          </div>
        </div>

        {/* Modal Body / Main Viewport (2-Column Desktop: Right = Details & Text, Left = Media) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 lg:p-6">
          <div
            dir="rtl"
            className={
              hasMediaSection
                ? 'grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-6 items-start'
                : 'space-y-5'
            }
          >
            {/* Right Column: Title, Author, Description & Tags */}
            <div className={hasMediaSection ? 'order-2 md:order-1 md:col-span-5 space-y-4 min-w-0' : 'space-y-4'}>
              {shouldDisplayTitle(item) && (
                <h1 className="gc-article-reader-title text-xl sm:text-2xl font-black text-slate-100 leading-relaxed">
                  {item.title}
                </h1>
              )}

              {/* Author & Published Time Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
                <div className="flex items-center gap-3">
                  <img
                    src={item.author.avatar}
                    alt={item.author.name}
                    className="w-10 h-10 rounded-full object-cover ring-2 ring-indigo-500/40"
                    onError={(e) => handleImageError(e, getPlatformFallbackImage('avatar'))}
                  />
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-slate-200 text-sm">
                      {item.author.name}
                      {item.author.isVerified && (
                        <span className="w-4 h-4 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center text-[10px] font-bold">
                          ✓
                        </span>
                      )}
                    </div>
                    {item.author.handle && (
                      <span className="text-xs text-slate-400 dir-ltr text-right font-mono">
                        {item.author.handle}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-xs text-slate-400">
                  {(() => {
                    const score = getContentScore(item);
                    return (
                      <span
                        className={`px-2.5 py-1 rounded-xl font-bold inline-flex items-center gap-1 ${
                          score > 0
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : score < 0
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : 'bg-slate-700/60 text-slate-300 border border-slate-600/40'
                        }`}
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>امتیاز:</span>
                        <span className="font-mono" dir="ltr">{score > 0 ? `+${score}` : score}</span>
                      </span>
                    );
                  })()}
                  <span>{item.publishedAt}</span>
                </div>
              </div>

              {/* Full Text / Description */}
              <div className="gc-article-reader-body prose prose-invert max-w-none text-slate-300 text-sm sm:text-base leading-loose sm:leading-[2.1] whitespace-pre-line bg-slate-950/40 p-4 sm:p-5 rounded-2xl border border-slate-800/80">
                {item.platform === 'article' 
                  ? (item.articleContent || item.description)
                  : item.description}
              </div>

              {/* Tags List */}
              {item.tags && item.tags.length > 0 && (
                <div className="pt-1 flex flex-wrap gap-2">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="text-xs font-semibold px-3 py-1 rounded-xl bg-slate-800 text-slate-300 border border-slate-700/60"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Left Column: Media Viewer (Video / Carousel / Cover Image) */}
            {hasMediaSection && (
              <div className="order-1 md:order-2 md:col-span-7 md:sticky md:top-0 space-y-4 min-w-0">
          {/* 1. YouTube Video Embed Player (Unified Bottom Control Bar, No More Videos Overlay) */}
          {item.platform === 'youtube' && (() => {
            const ytId = getYouTubeVideoId();
            if (ytId) {
              return (
                <YouTubePlayer
                  videoId={ytId}
                  title={item.title}
                  posterUrl={resolveCoverImageUrl(item.thumbnail, 'youtube', 'modal')}
                />
              );
            }
            return (
              <div
                dir="ltr"
                className="relative w-full mx-auto aspect-video min-h-[210px] sm:min-h-[300px] shrink-0 rounded-2xl overflow-hidden bg-black shadow-2xl border border-slate-800"
                style={{ maxWidth: 'min(100%, max(480px, calc(56vh * 16 / 9)))' }}
              >
                <iframe
                  src={getYouTubeEmbedSrc()}
                  title={item.title}
                  className="absolute inset-0 w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
            );
          })()}

          {/* 2. Aparat Video Embed Player */}
          {item.platform === 'aparat' && (
            <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-black shadow-2xl border border-slate-800">
              <iframe
                src={item.embedUrl}
                title={item.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}

          {/* 3. Instagram Multi-Slide Carousel or Video Player (LTR order, fixed viewport height, keeps opened images mounted in cache) */}
          {item.platform === 'instagram' && activeSlide && (
            <div className="space-y-3">
              <div
                dir="ltr"
                className="relative w-full h-[360px] sm:h-[440px] lg:h-[480px] bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center group/ig shadow-2xl select-none"
                onTouchStart={(e) => {
                  if (e.touches && e.touches.length === 1) {
                    setTouchStartX(e.touches[0].clientX);
                  }
                }}
                onTouchEnd={(e) => {
                  if (touchStartX === null || !hasMultipleSlides) return;
                  const endX = e.changedTouches?.[0]?.clientX;
                  if (typeof endX === 'number') {
                    const diff = endX - touchStartX;
                    if (diff > 45) {
                      goToPrevSlide();
                    } else if (diff < -45) {
                      goToNextSlide();
                    }
                  }
                  setTouchStartX(null);
                }}
              >
                {/* Counter Badge (Top-Right inside media frame) */}
                {(hasMultipleSlides || isFetchingSlides) && (
                  <div dir="rtl" className="absolute top-3 right-3 z-30">
                    <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 border border-slate-700/60 flex items-center gap-1.5 shadow-lg">
                      <Layers className="w-3.5 h-3.5 text-slate-300" />
                      {isFetchingSlides
                        ? 'در حال بررسی اسلایدها...'
                        : `اسلاید ${activeSlideIndex + 1} از ${slideList.length}`}
                    </span>
                  </div>
                )}

                {/* Mounted Slide Layers: keep every opened slide mounted in browser DOM until popup closes */}
                {slideList.map((slide, idx) => {
                  const isCurrent = idx === activeSlideIndex;
                  const isOpened = isCurrent || openedSlideIndices.includes(idx);
                  if (!isOpened) return null;

                  const slideImgSrc = resolveCoverImageUrl(
                    slide.type === 'video' ? (slide.thumbnail || slide.url || item.thumbnail) : (slide.url || slide.thumbnail || item.thumbnail),
                    'instagram',
                    'modal'
                  );

                  return (
                    <div
                      key={`${item.id}-slide-layer-${idx}`}
                      aria-hidden={!isCurrent}
                      className={`absolute inset-0 w-full h-full flex items-center justify-center overflow-hidden transition-opacity duration-200 ${
                        isCurrent ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
                      }`}
                    >
                      {slide.type === 'video' ? (
                        <div className="relative w-full h-full bg-black flex items-center justify-center px-2.5 pt-2.5 pb-4 sm:px-3.5 sm:pt-3 sm:pb-5">
                          {igVideoError && isPlayingIgVideo && isCurrent ? (
                            <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-950 rounded-xl overflow-hidden">
                              <img
                                src={slideImgSrc}
                                alt={item.title || 'پست اینستاگرام'}
                                className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm pointer-events-none"
                              />
                              <div className="relative z-10 max-w-sm space-y-3 bg-slate-900/90 border border-slate-700/70 rounded-2xl p-5 shadow-2xl">
                                <p className="text-sm font-bold text-slate-100">پخش مستقیم این ویدیو در مرورگر پشتیبانی نشد.</p>
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  <button
                                    type="button"
                                    onClick={handlePlayIgVideo}
                                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>تلاش مجدد</span>
                                  </button>
                                  <a
                                    href={resolveVideoUrl(slide.url || item.videoUrl, { postUrl: item.url, contentId: item.id, platform: 'instagram', download: true })}
                                    className="px-3.5 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>دانلود ویدیو</span>
                                  </a>
                                  <a
                                    href={item.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>بازکردن در اینستاگرام</span>
                                  </a>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              {isCurrent && (
                                <video
                                  key={`${item.id}-ig-video-${idx}-${slide.url || item.videoUrl || ''}`}
                                  ref={igVideoRef}
                                  src={resolveVideoUrl(slide.url || item.videoUrl, { postUrl: item.url, contentId: item.id, platform: 'instagram' })}
                                  poster={slideImgSrc}
                                  controls={isPlayingIgVideo}
                                  playsInline
                                  preload={isPlayingIgVideo ? 'auto' : 'metadata'}
                                  disablePictureInPicture
                                  onLoadedData={(e) => {
                                    if (isPlayingIgVideo && e.currentTarget.paused) {
                                      e.currentTarget.play().catch(() => {});
                                    }
                                  }}
                                  onError={() => {
                                    if (isPlayingIgVideo) {
                                      setIgVideoError(true);
                                    }
                                  }}
                                  className={`w-full h-full max-w-full max-h-full object-contain rounded-xl bg-black ${
                                    isPlayingIgVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
                                  }`}
                                />
                              )}

                              {(!isPlayingIgVideo || !isCurrent) && (
                                <div
                                  className="absolute inset-0 w-full h-full cursor-pointer overflow-hidden flex items-center justify-center bg-slate-950 z-20"
                                  onClick={handlePlayIgVideo}
                                >
                                  <img
                                    src={slideImgSrc}
                                    alt=""
                                    aria-hidden="true"
                                    loading="eager"
                                    decoding="async"
                                    className="absolute inset-0 w-full h-full object-cover blur-xl scale-125 opacity-60 select-none pointer-events-none"
                                    onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram', item.url), 'instagram', item.id)}
                                  />
                                  <div className="absolute inset-0 bg-black/30 pointer-events-none z-10" />
                                  <img
                                    src={slideImgSrc}
                                    alt={`${item.title || 'پست اینستاگرام'} - اسلاید ${idx + 1}`}
                                    loading="eager"
                                    decoding="async"
                                    className="w-full h-full object-contain relative z-10 opacity-95 hover:opacity-100 transition drop-shadow-md"
                                    onLoad={(e) => retainCoverImageInCache(e.currentTarget.currentSrc || e.currentTarget.src)}
                                    onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram', item.url), 'instagram', item.id)}
                                  />
                                  <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
                                    <button
                                      type="button"
                                      onClick={handlePlayIgVideo}
                                      aria-label="پخش ویدیو"
                                      style={{ backgroundColor: "oklch(0.592 0.249 0.584)" }}
                                      className="pointer-events-auto w-16 h-16 rounded-2xl text-white flex items-center justify-center shadow-2xl shadow-[oklch(0.592_0.249_0.584)]/50 hover:scale-110 active:scale-95 transition-all duration-300 backdrop-blur-md cursor-pointer"
                                    >
                                      <Play className="w-8 h-8 fill-white ml-1" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="relative w-full h-full flex items-center justify-center bg-slate-950 overflow-hidden">
                          <img
                            src={slideImgSrc}
                            alt=""
                            aria-hidden="true"
                            loading="eager"
                            decoding="async"
                            className="absolute inset-0 w-full h-full object-cover blur-xl scale-125 opacity-60 select-none pointer-events-none"
                            onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram', item.url), 'instagram', item.id)}
                          />
                          <div className="absolute inset-0 bg-black/30 pointer-events-none z-10" />
                          <img
                            src={slideImgSrc}
                            alt={`${item.title || 'پست اینستاگرام'} - اسلاید ${idx + 1}`}
                            loading="eager"
                            decoding="async"
                            onClick={() => {
                              if (isCurrent) setIsZoomed(true);
                            }}
                            className="w-full h-full object-contain relative z-10 drop-shadow-md cursor-zoom-in"
                            onLoad={(e) => retainCoverImageInCache(e.currentTarget.currentSrc || e.currentTarget.src)}
                            onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram', item.url), 'instagram', item.id)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Side Slider Arrows in LTR Order: Left = Previous, Right = Next */}
                {(hasMultipleSlides || !item.videoUrl) && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (hasMultipleSlides) {
                          goToPrevSlide();
                        } else {
                          handleFetchAllSlides();
                        }
                      }}
                      className="absolute left-3 top-1/2 -translate-y-1/2 z-30 p-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 shadow-xl transition active:scale-95 cursor-pointer"
                      title={hasMultipleSlides ? 'اسلاید قبلی' : 'بررسی اسلایدهای بیشتر'}
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (hasMultipleSlides) {
                          goToNextSlide();
                        } else {
                          handleFetchAllSlides();
                        }
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 z-30 p-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 shadow-xl transition active:scale-95 cursor-pointer"
                      title={hasMultipleSlides ? 'اسلاید بعدی' : 'بررسی اسلایدهای بیشتر'}
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}

                {/* Dots Indicator (LTR left-to-right, hidden while active video plays so it never blocks video controls) */}
                {hasMultipleSlides && !isPlayingIgVideo && (
                  <div dir="ltr" className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/80 border border-slate-800 backdrop-blur-md shadow-xl">
                    {slideList.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlayingIgVideo(false);
                          setActiveSlideIndex(idx);
                        }}
                        className={`transition-all rounded-full cursor-pointer ${
                          idx === activeSlideIndex
                            ? 'w-5 h-2 bg-pink-400'
                            : 'w-2 h-2 bg-slate-500 hover:bg-slate-300'
                        }`}
                        title={`اسلاید ${idx + 1}`}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Thumbnail Filmstrip for Multi-Page Instagram Carousels (LTR order left-to-right) */}
              {hasMultipleSlides && (
                <div dir="ltr" className="flex items-center gap-2 overflow-x-auto pb-1 px-1 scrollbar-thin">
                  {slideList.map((slide, idx) => {
                    const thumbSrc = resolveCoverImageUrl(
                      slide.thumbnail || slide.url || item.thumbnail,
                      'instagram',
                      'card'
                    );
                    const isActive = idx === activeSlideIndex;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setIsPlayingIgVideo(false);
                          setActiveSlideIndex(idx);
                        }}
                        className={`relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden border-2 transition-all cursor-pointer bg-slate-950 ${
                          isActive
                            ? 'border-pink-500 ring-2 ring-pink-500/35 scale-[1.03]'
                            : 'border-slate-800 opacity-65 hover:opacity-100 hover:border-slate-600'
                        }`}
                        title={`نمایش اسلاید ${idx + 1}`}
                      >
                        <img
                          src={thumbSrc}
                          alt={`اسلاید ${idx + 1}`}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                          onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram', item.url), 'instagram', item.id)}
                        />
                        {slide.type === 'video' && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                            <Play className="w-4 h-4 text-white fill-white" />
                          </span>
                        )}
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.2 rounded-md bg-slate-950/85 text-[10px] font-bold text-slate-200 border border-slate-700/70">
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Fullscreen Zoom Overlay for Active Instagram Slide (LTR arrows) */}
          {isZoomed && item.platform === 'instagram' && activeSlide && activeSlide.type !== 'video' && (
            <div
              className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-4"
              onClick={() => setIsZoomed(false)}
            >
              <button
                type="button"
                onClick={() => setIsZoomed(false)}
                aria-label="بستن بزرگ‌نمایی"
                className="absolute top-4 left-4 z-10 w-10 h-10 p-0 m-0 leading-none text-center rounded-xl bg-slate-900/90 hover:bg-slate-800 text-white border border-slate-700 cursor-pointer inline-flex items-center justify-center shrink-0"
                title="بستن بزرگ‌نمایی"
              >
                <X className="w-5 h-5 block m-0 shrink-0" />
              </button>
              {hasMultipleSlides && (
                <>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); goToPrevSlide(); }}
                    className="absolute left-4 top-1/2 -translate-y-1/2 z-10 p-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 cursor-pointer"
                    title="اسلاید قبلی"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); goToNextSlide(); }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 z-10 p-3 rounded-full bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 cursor-pointer"
                    title="اسلاید بعدی"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </>
              )}
              <img
                src={resolveCoverImageUrl(activeSlide.url || activeSlide.thumbnail || item.thumbnail, 'instagram', 'modal')}
                alt={`${item.title || 'پست اینستاگرام'} - اسلاید ${activeSlideIndex + 1}`}
                className="max-w-full max-h-[92vh] object-contain rounded-xl shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          )}

          {/* 3.5. Telegram Post Media / Video / Optional Live Widget */}
          {item.platform === 'telegram' && (() => {
            const proxiedTgVideoSrc = resolveVideoUrl(activeTgVideoUrl, {
              postUrl: item.url,
              contentId: item.id,
              platform: 'telegram'
            });
            const downloadTgVideoSrc = resolveVideoUrl(activeTgVideoUrl, {
              postUrl: item.url,
              contentId: item.id,
              platform: 'telegram',
              download: true
            });
            const tgPosterSrc = resolveCoverImageUrl(item.thumbnail, 'telegram', 'modal');

            return (
              <div className="space-y-3">
                {showTelegramWidget && item.embedUrl?.includes('t.me/') ? (
                  <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 p-2">
                    <iframe
                      src={item.embedUrl}
                      title={item.title}
                      className="w-full min-h-[380px] rounded-xl border-0 bg-white"
                    />
                  </div>
                ) : activeTgVideoUrl ? (
                  <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-800 shadow-2xl flex items-center justify-center min-h-[260px]">
                    {tgVideoError ? (
                      <div className="relative w-full min-h-[320px] flex flex-col items-center justify-center p-6 text-center bg-slate-950">
                        {item.thumbnail && (
                          <img
                            src={tgPosterSrc}
                            alt={item.title}
                            decoding="async"
                            className="absolute inset-0 w-full h-full object-cover opacity-30 blur-sm pointer-events-none"
                            onError={(e) => handleImageError(e, getPlatformFallbackImage('telegram', item.url), 'telegram', item.id)}
                          />
                        )}
                        <div className="relative z-10 max-w-md space-y-3 bg-slate-900/90 border border-slate-700/80 rounded-2xl p-5 shadow-2xl backdrop-blur-md">
                          <p className="text-sm font-bold text-slate-100 leading-relaxed">
                            پخش مستقیم این ویدیو در مرورگر شما پشتیبانی نشد یا لینک منبع منقضی شده است.
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isRefreshingTgVideo}
                              onClick={async () => {
                                await handleRefreshTelegramVideo();
                              }}
                              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingTgVideo ? 'animate-spin' : ''}`} />
                              <span>{isRefreshingTgVideo ? 'در حال دریافت مجدد...' : 'تلاش مجدد پخش'}</span>
                            </button>
                            {item.embedUrl?.includes('t.me/') && (
                              <button
                                type="button"
                                onClick={() => setShowTelegramWidget(true)}
                                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>پخش با ویجت تلگرام</span>
                              </button>
                            )}
                            {downloadTgVideoSrc && (
                              <a
                                href={downloadTgVideoSrc}
                                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>دانلود ویدیو</span>
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <video
                          key={proxiedTgVideoSrc}
                          src={proxiedTgVideoSrc}
                          poster={tgPosterSrc}
                          controls
                          playsInline
                          preload="metadata"
                          onError={async () => {
                            if (!tgRefreshAttemptedRef.current.has(item.id)) {
                              tgRefreshAttemptedRef.current.add(item.id);
                              const refreshed = await handleRefreshTelegramVideo();
                              if (refreshed) return;
                            }
                            setTgVideoError(true);
                          }}
                          className="w-full max-h-[520px] object-contain"
                        />
                        {isRefreshingTgVideo && (
                          <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center gap-2 z-20 text-slate-200 text-xs font-bold">
                            <RefreshCw className="w-5 h-5 animate-spin text-sky-400" />
                            <span>در حال به‌روزرسانی لینک ویدیو تلگرام...</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : item.thumbnail ? (
                  <div className="rounded-2xl overflow-hidden aspect-video max-h-[420px] w-full border border-slate-800 shadow-xl bg-slate-950">
                    <img
                      src={tgPosterSrc}
                      alt={item.title}
                      decoding="async"
                      className="w-full h-full object-contain"
                      onLoad={(e) => retainCoverImageInCache(e.currentTarget.currentSrc || e.currentTarget.src)}
                      onError={(e) => handleImageError(e, getPlatformFallbackImage('telegram', item.url), 'telegram', item.id)}
                    />
                  </div>
                ) : null}

                {item.embedUrl?.includes('t.me/') && item.embedUrl.includes('embed=1') && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowTelegramWidget(!showTelegramWidget)}
                      className="px-3 py-1.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/30 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{showTelegramWidget ? 'نمایش نسخه بهینه گیک‌کلاب' : 'نمایش ویجت رسمی تلگرام'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 4. Article Featured Image */}
          {item.platform === 'article' && item.thumbnail && (
            <div className="rounded-2xl overflow-hidden aspect-video max-h-[420px] w-full border border-slate-800 shadow-xl">
              <img
                src={resolveCoverImageUrl(item.thumbnail, 'article', 'modal')}
                alt={item.title}
                decoding="async"
                className="w-full h-full object-cover"
                onLoad={(e) => retainCoverImageInCache(e.currentTarget.currentSrc || e.currentTarget.src)}
                onError={(e) => handleImageError(e, getPlatformFallbackImage('article', item.url), 'article', item.id)}
              />
            </div>
          )}

          {(item.platform === 'youtube' ||
            item.platform === 'aparat' ||
            (item.platform === 'instagram' && activeSlide?.type === 'video') ||
            (item.platform === 'telegram' && Boolean(activeTgVideoUrl) && !showTelegramWidget)) && (
            <p className="text-[11px] text-center text-slate-400">
              برای فول اسکرین دبل کلیک کنید
            </p>
          )}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer Action Bar */}
        <div className="p-4 sm:p-5 border-t border-slate-800 bg-slate-900/95 backdrop-blur-xl flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {/* Like */}
            <button
              onClick={() => onLike(item.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                item.userReaction === 'like'
                  ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                  : 'bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700/60'
              }`}
              title="پسندیدم"
            >
              <ThumbsUp className="w-4 h-4" />
              <span>پسندیدم ({item.likesCount})</span>
            </button>

            {/* Dislike */}
            <button
              onClick={() => onDislike(item.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                item.userReaction === 'dislike'
                  ? 'bg-rose-500 text-white shadow-md shadow-rose-500/30'
                  : 'bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700/60'
              }`}
              title="نپسندیدم"
            >
              <ThumbsDown className="w-4 h-4" />
              <span>({item.dislikesCount})</span>
            </button>

            {/* Comments button */}
            <button
              onClick={() => {
                onClose();
                onOpenComments(item);
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white border border-slate-700/60 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              title="مشاهده دیدگاه‌ها"
            >
              <MessageSquare className="w-4 h-4 text-indigo-400" />
              <span>نظرات ({item.commentsCount})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Open Source Link Button */}
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white border border-slate-700/60 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer no-underline active:scale-95"
              title={getSourceButtonLabel()}
            >
              <ExternalLink className="w-4 h-4" />
              <span className="text-xs font-bold">{getSourceButtonLabel()}</span>
            </a>

            <button
              onClick={() => onToggleSave(item.id)}
              className={`p-2.5 rounded-xl border transition cursor-pointer ${
                item.saved
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-800 text-slate-300 hover:text-white border-slate-700/60'
              }`}
              title={item.saved ? 'حذف از نشان‌شده‌ها' : 'نشان‌کردن محتوا'}
            >
              <Bookmark className={`w-4 h-4 ${item.saved ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>

            <button
              onClick={handleShareClick}
              className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white border border-slate-700/60 transition cursor-pointer"
              title="کپی لینک"
            >
              {isCopied ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
