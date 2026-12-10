export type Platform = 'youtube' | 'instagram' | 'article' | 'aparat' | 'telegram';

export type SiteStyleId = 'classic' | 'daily-dev' | 'emerald-tech' | 'royal-amethyst' | 'warm-graphite';

export interface SiteStyleOption {
  id: SiteStyleId;
  label: string;
  description: string;
}

export const SITE_STYLES: SiteStyleOption[] = [
  { id: 'daily-dev', label: 'دیلی مدرن (پیش‌فرض)', description: 'کارت‌های تمیز و فشرده با کنتراست کربنی و دکمه‌های ظریف' },
  { id: 'classic', label: 'کلاسیک گیک‌کلاب', description: 'استایل استاندارد آبی و اسلیت' },
  { id: 'emerald-tech', label: 'زمردی مدرن', description: 'تم سبز زمردی با پس‌زمینه عمیق' },
  { id: 'royal-amethyst', label: 'کهکشانی بنفش', description: 'تم بنفش ابسیدین با کنتراست بالا' },
  { id: 'warm-graphite', label: 'گرافیت گرم', description: 'تم گرم کاغذی و ذغالی' }
];

export type Category = 
  | 'all'
  | 'tech'
  | 'ai'
  | 'programming'
  | 'design'
  | 'business'
  | 'science'
  | 'entertainment';

export interface CategoryDefinition {
  id: Category;
  label: string;
  keywords: string[];
}

export const SITE_CATEGORIES: CategoryDefinition[] = [
  { id: 'ai', label: 'هوش مصنوعی', keywords: ['ai', 'هوش مصنوعی', 'gpt', 'llm', 'پرامپت', 'ماشین', 'deep learning'] },
  { id: 'programming', label: 'برنامه‌نویسی', keywords: ['کد', 'کدنویسی', 'react', 'javascript', 'python', 'تایپ‌اسکریپت', 'جاوااسکریپت', 'فرانت‌اند', 'برنامه‌نویسی', 'vscode', 'توسعه'] },
  { id: 'tech', label: 'تکنولوژی', keywords: ['تکنولوژی', 'فناوری', 'سخت‌افزار', 'گجت', 'موبایل', 'دیتابیس', 'سرور', 'شبکه'] },
  { id: 'design', label: 'طراحی رابط کاربری', keywords: ['ui', 'ux', 'دیزاین', 'طراحی', 'فیگما', 'تجربه کاربری', 'رابط کاربری'] },
  { id: 'business', label: 'استارتاپ و بیزینس', keywords: ['استارتاپ', 'کسب‌وکار', 'کارآفرینی', 'مارکتینگ', 'mvp', 'سرمایه', 'بیزینس'] },
  { id: 'entertainment', label: 'سرگرمی و رسانه', keywords: ['سرگرمی', 'رسانه', 'پادکست', 'ویدیو', 'گیم', 'بازی', 'فیلم'] },
  { id: 'science', label: 'علم و پژوهش', keywords: ['علم', 'دانش', 'پژوهش', 'فیزیک', 'نجوم', 'پزشکی', 'تحقیق'] },
];

export function inferCategoryFromContent(title: string, description: string, tags: string[] = []): Category {
  const combined = `${title} ${description} ${tags.join(' ')}`.toLowerCase();
  for (const cat of SITE_CATEGORIES) {
    if (cat.keywords.some((k) => combined.includes(k.toLowerCase()))) {
      return cat.id;
    }
  }
  return 'tech';
}


export interface Author {
  name: string;
  avatar: string;
  handle?: string;
  isVerified?: boolean;
}

export interface CommentItem {
  id: string;
  contentId: string;
  author: {
    name: string;
    avatar: string;
    email?: string;
  };
  text: string;
  createdAt: string;
  likes: number;
  userLiked?: boolean;
}

export interface MediaSlide {
  type: 'image' | 'video';
  url: string;
  thumbnail?: string;
}

export type UserRole = 'super_admin' | 'admin' | 'editor' | 'user' | 'مدیر کل سایت (Super Admin)' | 'کاربر عضو' | string;

export interface ProviderMetadata {
  provider: 'apify' | 'socialcrawl';
  actorId?: string;
  endpoint?: string;
  fetchedAt: string;
  shortCode?: string;
  postId?: string;
  postType?: string;
  productType?: string;
  publishedTimestamp?: string;
  likesCount?: number;
  commentsCount?: number;
  viewsCount?: number;
  playsCount?: number;
  sharesCount?: number;
  savesCount?: number;
  videoDurationSec?: number;
  dimensions?: { width?: number; height?: number };
  hashtags?: string[];
  mentions?: string[];
  taggedUsers?: any[];
  coauthorProducers?: any[];
  altText?: string;
  location?: { id?: string; name?: string; slug?: string; lat?: number; lng?: number };
  musicInfo?: any;
  owner?: {
    id?: string;
    username?: string;
    fullName?: string;
    profilePicUrl?: string;
    isVerified?: boolean;
    followersCount?: number;
  };
  firstComment?: string;
  latestComments?: any[];
  creditsUsed?: number;
  creditsRemaining?: number;
  audioStatus?: 'native_audio' | 'progressive_fallback' | 'dash_muxed' | 'recovered_embed_graphql' | 'yt_dlp_merged' | 'source_silent' | 'unverified_muted';
  sourceSilent?: boolean;
  rawResponse: any;
}

export interface PreviouslyDeletedNotice {
  message: string;
  deletedAt: string;
  deleteKind: 'soft' | 'permanent';
  previousTitle?: string;
}

export interface ContentItem {
  id: string;
  title: string;
  description: string;
  url: string;
  platform: Platform;
  embedUrl: string;
  thumbnail: string;
  author: Author;
  category: Category;
  tags: string[];
  publishedAt: string;
  readingOrWatchTime: string;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  userReaction?: 'like' | 'dislike' | null;
  saved?: boolean;
  articleContent?: string;
  sourceDomain?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  isArchived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  seedStatus?: 'active' | 'pending_approval' | 'rejected';
  authorUid?: string;
  approvalStatus?: 'approved' | 'pending' | 'rejected';
  moderationReason?: string;
  needsEnrichment?: boolean;
  videoUrl?: string;
  mediaType?: 'video' | 'image' | 'carousel';
  images?: string[];
  slides?: MediaSlide[];
  apifyFetched?: boolean;
  hasCustomTitle?: boolean;
  hasCustomDescription?: boolean;
  sourceName?: string;
  sourceHandle?: string;
  providerMetadata?: ProviderMetadata;
  data?: any;
  sharedBy?: {
    name?: string;
    username?: string;
    avatar?: string;
    uid?: string;
  };
  isAutoFeed?: boolean;
  autoFeedSourceId?: string;
  previouslyDeletedNotice?: PreviouslyDeletedNotice;
}

export type AutoFeedSourceType = 'auto' | 'website' | 'instagram' | 'youtube' | 'aparat' | 'telegram';

export interface AutoFeedSource {
  id: string;
  url: string;
  normalizedUrl?: string;
  platform: Platform;
  sourceType: AutoFeedSourceType;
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

export interface AutoFeedQueueStatus {
  isRunning: boolean;
  activeSourceId: string | null;
  queuedSourceIds: string[];
  intervalHours: number;
  lastSchedulerTickAt?: string | null;
}

export function isGenericContentTitle(title?: string): boolean {
  const t = (title || '').trim();
  if (!t) return true;
  return (
    t === 'ویدیوی یوتیوب' ||
    t === 'ویدیوی آپارات' ||
    t === 'پست اینستاگرام' ||
    t === 'ریلز اینستاگرام' ||
    t === 'پست منتخب در اینستاگرام' ||
    t === 'پست کانال تلگرام' ||
    t === 'محتوای اشتراک‌گذاری شده' ||
    t === 'مقاله وب' ||
    t.startsWith('مقاله در ') ||
    t.startsWith('مقاله تخصصی در ') ||
    t.startsWith('پست منتخب در') ||
    t.startsWith('ویدیوی آموزشی')
  );
}

export function isGenericContentDescription(description?: string): boolean {
  const d = (description || '').trim();
  if (!d) return true;
  return (
    d.includes('محتوای اشتراک‌گذاری شده از صفحه') ||
    d.includes('محتوای به اشتراک گذاشته شده از اینستاگرام') ||
    d.includes('محتوای اشتراک‌گذاری شده از اینستاگرام') ||
    d.includes('به اشتراک گذاشته شده') ||
    d.startsWith('مقاله تخصصی در ') ||
    d.startsWith('مقاله و بررسی تحلیلی منتشر شده در وبسایت ') ||
    d.startsWith('محتوای منتشر شده در کانال') ||
    d.startsWith('ویدیوی جذاب منتشر شده در پلتفرم ')
  );
}

export function getContentScore(item: Pick<ContentItem, 'likesCount' | 'dislikesCount'>): number {
  return (item.likesCount || 0) - (item.dislikesCount || 0);
}

export function isContentOwnedByUser(item: ContentItem, targetUser: Pick<UserProfile, 'uid' | 'displayName' | 'username'>): boolean {
  if (!item || !targetUser) return false;
  if (item.authorUid && targetUser.uid) {
    return item.authorUid === targetUser.uid;
  }
  if (item.sharedBy?.uid && targetUser.uid) {
    return item.sharedBy.uid === targetUser.uid;
  }
  const normalizedTargetUsername = (targetUser.username || '').replace(/^@+/, '').trim().toLowerCase();
  const normalizedSharerUsername = (item.sharedBy?.username || '').replace(/^@+/, '').trim().toLowerCase();
  if (normalizedTargetUsername && normalizedSharerUsername && normalizedTargetUsername === normalizedSharerUsername) {
    return true;
  }
  const normalizedTargetName = (targetUser.displayName || '').trim().toLowerCase();
  const normalizedAuthorName = (item.author?.name || '').trim().toLowerCase();
  const normalizedSharerName = (item.sharedBy?.name || '').trim().toLowerCase();
  if (normalizedTargetName && (normalizedAuthorName === normalizedTargetName || normalizedSharerName === normalizedTargetName)) {
    return true;
  }
  const normalizedAuthorHandle = (item.author?.handle || '').replace(/^@+/, '').trim().toLowerCase();
  if (normalizedTargetUsername && normalizedAuthorHandle && normalizedAuthorHandle === normalizedTargetUsername) {
    return true;
  }
  return false;
}

export function getUserOwnedContents(
  contents: ContentItem[],
  targetUser: Pick<UserProfile, 'uid' | 'displayName' | 'username'>,
  options: { activeOnly?: boolean } = {}
): ContentItem[] {
  return (contents || []).filter((item) => {
    if (options.activeOnly && (item.isDeleted || item.isArchived || item.approvalStatus === 'rejected')) {
      return false;
    }
    return isContentOwnedByUser(item, targetUser);
  });
}

export function getUserReputationStats(
  contents: ContentItem[],
  targetUser: Pick<UserProfile, 'uid' | 'displayName' | 'username'>
): { totalContents: number; totalLikes: number; totalDislikes: number; netScore: number } {
  const owned = getUserOwnedContents(contents, targetUser, { activeOnly: true });
  const totalLikes = owned.reduce((sum, c) => sum + (c.likesCount || 0), 0);
  const totalDislikes = owned.reduce((sum, c) => sum + (c.dislikesCount || 0), 0);
  return {
    totalContents: owned.length,
    totalLikes,
    totalDislikes,
    netScore: totalLikes - totalDislikes
  };
}

export function shouldDisplayTitle(item: ContentItem): boolean {
  if (item.platform !== 'instagram') return true;
  if (item.hasCustomTitle) return true;
  const title = (item.title || '').trim();
  if (!title) return false;
  if (
    title === 'پست اینستاگرام' ||
    title === 'ریلز اینستاگرام' ||
    title === 'پست منتخب در اینستاگرام' ||
    title.startsWith('ریلز اینستاگرام (') ||
    title.startsWith('پست اینستاگرام (')
  ) {
    return false;
  }
  return true;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  username: string; // custom @handle
  email: string;
  hideEmail: boolean; // hide email from other users
  photoURL: string;
  bio?: string;
  allowProfileComments: boolean; // default true
  joinedAt?: string;
  isAdmin?: boolean;
  role?: UserRole;
  isArchived?: boolean;
  archivedAt?: string;
  autoApproveContent?: boolean; // When true, content is published immediately without admin approval
  hasCompletedRegistration?: boolean;
}

export interface ApifyApiKeyEntry {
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

export interface FailedDownloadReport {
  id: string;
  url: string;
  platform: Platform;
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

export type PersianFontFamilyId =
  | 'vazirmatn'
  | 'sahel'
  | 'shabnam'
  | 'estedad'
  | 'lalezar'
  | 'samim'
  | 'system';

export type MonoFontFamilyId = 'jetbrains' | 'ibm_plex' | 'fira_code' | 'system_mono';

export interface FontFamilyOption {
  id: PersianFontFamilyId;
  label: string;
  cssFamily: string;
  stylesheetUrl?: string;
  description: string;
}

export interface MonoFontFamilyOption {
  id: MonoFontFamilyId;
  label: string;
  cssFamily: string;
  stylesheetUrl?: string;
}

export const PERSIAN_FONT_OPTIONS: FontFamilyOption[] = [
  {
    id: 'vazirmatn',
    label: 'وزیرمتن (Vazirmatn - پیش‌فرض)',
    cssFamily: "'Vazirmatn', 'Vazir', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    stylesheetUrl: 'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css',
    description: 'خوانا، مدرن و استاندارد برای رابط کاربری و مقالات فارسی'
  },
  {
    id: 'estedad',
    label: 'استعداد (Estedad)',
    cssFamily: "'Estedad', 'Vazirmatn', sans-serif",
    stylesheetUrl: 'https://cdn.jsdelivr.net/gh/aminabedi68/Estedad@master/dist/fonts/web/Estedad-font-face.css',
    description: 'هندسی، مدرن و تمیز برای تیترها و داشبوردها'
  },
  {
    id: 'sahel',
    label: 'ساحل (Sahel)',
    cssFamily: "'Sahel', 'Vazirmatn', sans-serif",
    stylesheetUrl: 'https://cdn.jsdelivr.net/gh/rastikerdar/sahel-font@v3.4.0/dist/font-face.css',
    description: 'نرم، متعادل و مناسب برای مطالعه طولانی'
  },
  {
    id: 'shabnam',
    label: 'شبنم (Shabnam)',
    cssFamily: "'Shabnam', 'Vazirmatn', sans-serif",
    stylesheetUrl: 'https://cdn.jsdelivr.net/gh/rastikerdar/shabnam-font@v5.0.1/dist/font-face.css',
    description: 'فشرده، ظریف و مناسب رابط‌های کاربری پرتراکم'
  },
  {
    id: 'samim',
    label: 'صمیم (Samim)',
    cssFamily: "'Samim', 'Vazirmatn', sans-serif",
    stylesheetUrl: 'https://cdn.jsdelivr.net/gh/rastikerdar/samim-font@v4.0.5/dist/font-face.css',
    description: 'خوانایی بالا در متون کوتاه و کارت‌های خبری'
  },
  {
    id: 'lalezar',
    label: 'لاله‌زار (Lalezar - نمایشی)',
    cssFamily: "'Lalezar', 'Vazirmatn', sans-serif",
    stylesheetUrl: 'https://fonts.googleapis.com/css2?family=Lalezar&display=swap',
    description: 'تیترهای شاخص، جسورانه و مجله‌ای'
  },
  {
    id: 'system',
    label: 'فونت پیش‌فرض سیستم‌عامل',
    cssFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, Arial, sans-serif",
    description: 'استفاده از فونت بومی سیستم کاربر با سرعت بارگذاری صفر'
  }
];

export const MONO_FONT_OPTIONS: MonoFontFamilyOption[] = [
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    cssFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    stylesheetUrl: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&display=swap'
  },
  {
    id: 'ibm_plex',
    label: 'IBM Plex Mono',
    cssFamily: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
    stylesheetUrl: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;700&display=swap'
  },
  {
    id: 'fira_code',
    label: 'Fira Code',
    cssFamily: "'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace",
    stylesheetUrl: 'https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;700&display=swap'
  },
  {
    id: 'system_mono',
    label: 'System Monospace',
    cssFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
  }
];

export interface AdminNotepadEntry {
  id: string;
  apiApify1: string;
  apiApify2: string;
  apiSocialcrawl: string;
  name: string;
}

export interface UnifiedApifySlot {
  token: string;
  status?: 'active' | 'exhausted' | 'invalid' | 'unknown';
  lastError?: string;
  exhaustedAt?: string;
  lastUsedAt?: string;
  username?: string;
  remainingCreditUsd?: number;
  monthlyUsageUsd?: number;
  maxMonthlyUsageUsd?: number;
}

export interface UnifiedSocialCrawlSlot {
  apiKey: string;
  status?: 'active' | 'exhausted' | 'invalid' | 'unknown';
  remainingCredits?: number;
  lastError?: string;
  exhaustedAt?: string;
  lastUsedAt?: string;
}

export interface UnifiedApiProviderRow {
  id: string;
  name: string;
  enabled?: boolean;
  apifyApi1: UnifiedApifySlot;
  apifyApi2: UnifiedApifySlot;
  socialcrawl: UnifiedSocialCrawlSlot;
  socialcrawl2?: UnifiedSocialCrawlSlot;
}

export interface ComponentCustomStyleEntry {
  id: string;
  name: string;
  selector: string;
  description?: string;
  enabled: boolean;
  bgDark: string;
  bgLight: string;
  textDark: string;
  textLight: string;
  borderDark: string;
  borderLight: string;
  radiusPx: number;
  fontSizePx: number;
  fontWeight: 400 | 500 | 600 | 700 | 800;
  paddingPx: number;
}

export interface TypographyAndStyleSettings {
  enabled: boolean;
  globalTypography: {
    fontFamily: PersianFontFamilyId;
    headingFontFamily: PersianFontFamilyId;
    monoFontFamily: MonoFontFamilyId;
    baseFontSizePx: number;
    bodyLineHeight: number;
    bodyFontWeight: 400 | 500 | 600;
    headingFontWeight: 600 | 700 | 800 | 900;
    headingScale: 'compact' | 'normal' | 'large';
    headingLetterSpacing: 'tighter' | 'tight' | 'normal';
    tabularNums: boolean;
  };
  paletteAndSurface: {
    accentColor: string;
    accentHoverColor: string;
    secondaryAccentColor: string;
    borderContrast: 'subtle' | 'normal' | 'strong';
    shadowDepth: 'flat' | 'soft' | 'elevated';
    glassBlur: boolean;
  };
  components: {
    header: {
      heightPx: number;
      brandFontSizePx: number;
      navButtonFontSizePx: number;
      navButtonWeight: 400 | 500 | 600 | 700;
      buttonRadiusPx: number;
      sticky: boolean;
      backdropBlur: boolean;
      backgroundColorDark?: string;
      backgroundColorLight?: string;
      borderColorDark?: string;
      borderColorLight?: string;
    };
    sidebar: {
      widthPx: number;
      radiusPx: number;
      paddingPx: number;
      sectionTitleSizePx: number;
      itemFontSizePx: number;
      itemWeight: 400 | 500 | 600 | 700;
      showShadow: boolean;
      backgroundColorDark?: string;
      backgroundColorLight?: string;
      borderColorDark?: string;
      borderColorLight?: string;
      headerBoxBgDark?: string;
      headerBoxBgLight?: string;
      headerBoxRadiusPx?: number;
      headerBoxFullWidth?: boolean;
    };
    cards: {
      radiusPx: number;
      mediaRadiusPx: number;
      paddingPx: number;
      titleFontSizePx: number;
      titleFontWeight: 500 | 600 | 700 | 800 | 900;
      titleLineHeight: number;
      titleClamp: 1 | 2 | 3 | 4;
      descFontSizePx: number;
      authorFontSizePx: number;
      tagFontSizePx: number;
      hoverEffect: 'lift' | 'border' | 'none';
      flatShadow: boolean;
      backgroundColorDark?: string;
      backgroundColorLight?: string;
      borderColorDark?: string;
      borderColorLight?: string;
      titleColorDark?: string;
      titleColorLight?: string;
    };
    buttons: {
      radiusPx: number;
      fontSizePx: number;
      fontWeight: 400 | 500 | 600 | 700;
      tagRadiusPx: number;
      density: 'compact' | 'normal' | 'spacious';
    };
    modals: {
      radiusPx: number;
      titleFontSizePx: number;
      articleBodyFontSizePx: number;
      articleLineHeight: number;
      maxWidthPx: number;
      backdropBlur: boolean;
      backgroundColorDark?: string;
      backgroundColorLight?: string;
      borderColorDark?: string;
      borderColorLight?: string;
    };
    profile: {
      radiusPx: number;
      cardRadiusPx: number;
      sidebarWidthPx: number;
      headingFontSizePx: number;
      navItemFontSizePx: number;
      fullWidthPage?: boolean;
      fullWidthFeedbackForm?: boolean;
      shellBgDark?: string;
      shellBgLight?: string;
      sidebarBgDark?: string;
      sidebarBgLight?: string;
      headerBgDark?: string;
      headerBgLight?: string;
      headerBorderDark?: string;
      headerBorderLight?: string;
      statCardRadiusPx?: number;
      statLabelFontSizePx?: number;
      statLabelBold?: boolean;
      statNeutralBgDark?: string;
      statNeutralBgLight?: string;
      statLikesBgDark?: string;
      statLikesBgLight?: string;
      statDislikesBgDark?: string;
      statDislikesBgLight?: string;
      statScoreBgDark?: string;
      statScoreBgLight?: string;
    };
    footer: {
      paddingYPx: number;
      fontSizePx: number;
      borderWidthPx: number;
      backgroundColorDark?: string;
      backgroundColorLight?: string;
      brandIconSizePx?: number;
    };
    admin: {
      bodyFontSizePx: number;
      lineHeight: number;
      cardRadiusPx: number;
      sidebarWidthPx: number;
    };
    customComponents?: ComponentCustomStyleEntry[];
  };
}

export const DEFAULT_CUSTOM_COMPONENTS: ComponentCustomStyleEntry[] = [
  {
    id: 'welcome-banner',
    name: 'بنر خوش‌آمدگویی صفحه اصلی',
    selector: '.gc-welcome-banner',
    description: 'کادر معرفی بالای فید برای کاربران مهمان',
    enabled: false,
    bgDark: '#0f172a',
    bgLight: '#ffffff',
    textDark: '#f8fafc',
    textLight: '#0f172a',
    borderDark: '#334155',
    borderLight: '#e2e8f0',
    radiusPx: 24,
    fontSizePx: 14,
    fontWeight: 500,
    paddingPx: 24
  },
  {
    id: 'profile-stats-wrapper',
    name: 'کادر کلی آمار صفحه کاربری',
    selector: '.gc-profile-stats-card',
    description: 'ظرف اصلی کارت‌های آمار (کل پست‌ها، لایک‌ها، امتیاز خالص)',
    enabled: false,
    bgDark: '#0f172a',
    bgLight: '#ffffff',
    textDark: '#f1f5f9',
    textLight: '#0f172a',
    borderDark: '#1e293b',
    borderLight: '#e2e8f0',
    radiusPx: 16,
    fontSizePx: 14,
    fontWeight: 700,
    paddingPx: 16
  },
  {
    id: 'profile-feedback-form',
    name: 'فرم انتقادات و پیشنهادات پروفایل',
    selector: '.gc-profile-feedback-form',
    description: 'فرم ارسال دیدگاه در تب انتقادات صفحه کاربری',
    enabled: false,
    bgDark: '#1e293b',
    bgLight: '#f8fafc',
    textDark: '#f1f5f9',
    textLight: '#0f172a',
    borderDark: '#334155',
    borderLight: '#cbd5e1',
    radiusPx: 24,
    fontSizePx: 12,
    fontWeight: 500,
    paddingPx: 20
  },
  {
    id: 'admin-batch-import',
    name: 'پنل ایمپورت دسته‌ای کانال‌ها (ادمین)',
    selector: '#admin-batch-import-panel',
    description: 'بخش استخراج و افزودن دسته‌ای محتوای یوتیوب و اینستاگرام',
    enabled: false,
    bgDark: '#131d31',
    bgLight: '#ffffff',
    textDark: '#f8fafc',
    textLight: '#0f172a',
    borderDark: '#2d3b55',
    borderLight: '#e2e8f0',
    radiusPx: 16,
    fontSizePx: 14,
    fontWeight: 500,
    paddingPx: 20
  }
];

export const DEFAULT_TYPOGRAPHY_SETTINGS: TypographyAndStyleSettings = {
  enabled: true,
  globalTypography: {
    fontFamily: 'vazirmatn',
    headingFontFamily: 'vazirmatn',
    monoFontFamily: 'jetbrains',
    baseFontSizePx: 14,
    bodyLineHeight: 1.75,
    bodyFontWeight: 400,
    headingFontWeight: 700,
    headingScale: 'normal',
    headingLetterSpacing: 'tight',
    tabularNums: true
  },
  paletteAndSurface: {
    accentColor: '#0077d9',
    accentHoverColor: '#0062b3',
    secondaryAccentColor: '#ce3df3',
    borderContrast: 'normal',
    shadowDepth: 'flat',
    glassBlur: true
  },
  components: {
    header: {
      heightPx: 56,
      brandFontSizePx: 17,
      navButtonFontSizePx: 12.5,
      navButtonWeight: 500,
      buttonRadiusPx: 10,
      sticky: true,
      backdropBlur: true,
      backgroundColorDark: '#15181e',
      backgroundColorLight: '#ffffff',
      borderColorDark: '#2d323c',
      borderColorLight: '#e2e8f0'
    },
    sidebar: {
      widthPx: 264,
      radiusPx: 16,
      paddingPx: 14,
      sectionTitleSizePx: 11.5,
      itemFontSizePx: 12,
      itemWeight: 500,
      showShadow: false,
      backgroundColorDark: '#1c1f26',
      backgroundColorLight: '#f5f8fc',
      borderColorDark: '#2d323c',
      borderColorLight: '#e2e8f0',
      headerBoxBgDark: 'transparent',
      headerBoxBgLight: '#f8f5f5',
      headerBoxRadiusPx: 8,
      headerBoxFullWidth: true
    },
    cards: {
      radiusPx: 16,
      mediaRadiusPx: 12,
      paddingPx: 14,
      titleFontSizePx: 16,
      titleFontWeight: 700,
      titleLineHeight: 1.5,
      titleClamp: 2,
      descFontSizePx: 12,
      authorFontSizePx: 12,
      tagFontSizePx: 11,
      hoverEffect: 'lift',
      flatShadow: true,
      backgroundColorDark: '#1c1f26',
      backgroundColorLight: '#f5f8fc',
      borderColorDark: '#2d323c',
      borderColorLight: '#e2e8f0',
      titleColorDark: '#ffffff',
      titleColorLight: '#0e1217'
    },
    buttons: {
      radiusPx: 10,
      fontSizePx: 12.5,
      fontWeight: 500,
      tagRadiusPx: 7,
      density: 'normal'
    },
    modals: {
      radiusPx: 22,
      titleFontSizePx: 22,
      articleBodyFontSizePx: 15,
      articleLineHeight: 1.9,
      maxWidthPx: 1120,
      backdropBlur: true,
      backgroundColorDark: '#0f172a',
      backgroundColorLight: '#ffffff',
      borderColorDark: '#334155',
      borderColorLight: '#e2e8f0'
    },
    profile: {
      radiusPx: 20,
      cardRadiusPx: 16,
      sidebarWidthPx: 268,
      headingFontSizePx: 17,
      navItemFontSizePx: 12.5,
      fullWidthPage: true,
      fullWidthFeedbackForm: true,
      shellBgDark: '#0f172a',
      shellBgLight: '#ffffff',
      sidebarBgDark: '#0f172a',
      sidebarBgLight: '#f8fafc',
      headerBgDark: '#0f172a',
      headerBgLight: '#f5f5f5',
      headerBorderDark: '#1e293b',
      headerBorderLight: '#e2caca',
      statCardRadiusPx: 12,
      statLabelFontSizePx: 11,
      statLabelBold: true,
      statNeutralBgDark: '#1e293b',
      statNeutralBgLight: '#f1f5f9',
      statLikesBgDark: '#022c22',
      statLikesBgLight: '#ecfdf5',
      statDislikesBgDark: '#4c0519',
      statDislikesBgLight: '#fff1f2',
      statScoreBgDark: '#451a03',
      statScoreBgLight: '#fffbeb'
    },
    footer: {
      paddingYPx: 16,
      fontSizePx: 12,
      borderWidthPx: 1,
      backgroundColorDark: '#15181e',
      backgroundColorLight: '#ffffff',
      brandIconSizePx: 48
    },
    admin: {
      bodyFontSizePx: 14,
      lineHeight: 1.85,
      cardRadiusPx: 16,
      sidebarWidthPx: 256
    },
    customComponents: DEFAULT_CUSTOM_COMPONENTS
  }
};

export interface SiteAdminSettings {
  requireContentApproval: boolean;
  notifyOnPending?: boolean;
  allowYouTube: boolean;
  allowInstagram: boolean;
  allowArticles: boolean;
  allowAparat: boolean;
  allowTelegram?: boolean;
  enableCaptcha: boolean;
  bannedKeywords?: string[];
  bannedDomains?: string[];
  enableAutoModeration?: boolean;
  apifyApiToken?: string;
  apifyApiTokens?: ApifyApiKeyEntry[];
  apifyActorId?: string;
  enableApifyInstagram?: boolean;
  enableAgeRestrictedAltApi?: boolean;
  ageRestrictedAltApiProvider?: 'socialcrawl' | 'apify' | 'custom_http';
  ageRestrictedAltApifyToken?: string;
  ageRestrictedAltApifyActorId?: string;
  ageRestrictedAltSessionCookie?: string;
  ageRestrictedAltEndpointUrl?: string;
  ageRestrictedAltApiKey?: string;
  ageRestrictedAltApiHeaderName?: string;
  composioApiKey?: string;
  composioInstagramUsername?: string;
  composioBotAccount?: string;
  composioSenderAccount?: string;
  enableComposioAutoSync?: boolean;
  composioLastSyncAt?: string;
  composioSyncedCount?: number;
  autoBackup12h?: boolean;
  lastBackupAt?: string;
  backupDriveFolder?: string;
  typographySettings?: TypographyAndStyleSettings;
  apiNotepadEntries?: AdminNotepadEntry[];
  unifiedApiProviders?: UnifiedApiProviderRow[];
  cdnSecret?: string;
  cdnEndpoint?: string;
  userGroupPermissions?: UserGroupPermissionsConfig;
}

export type UserGroupId = 'guest' | 'member';

export interface UserGroupPermissions {
  canViewFeed: boolean;
  canReadFullArticles: boolean;
  canSearchAndFilter: boolean;
  canViewMediaEmbeds: boolean;
  canViewUserProfiles: boolean;
  canUseRssFeed: boolean;
  canSubmitContent: boolean;
  autoApproveSubmissions: boolean;
  canComment: boolean;
  canReact: boolean;
  canBookmark: boolean;
  canShareLinks: boolean;
  canSendFeedback: boolean;
  canSendProfileComments: boolean;
  dailySubmissionLimit: number;
  dailyCommentLimit: number;
}

export interface UserGroupPermissionsConfig {
  guest: UserGroupPermissions;
  member: UserGroupPermissions;
  updatedAt?: string;
}

export const DEFAULT_USER_GROUP_PERMISSIONS: UserGroupPermissionsConfig = {
  guest: {
    canViewFeed: true,
    canReadFullArticles: true,
    canSearchAndFilter: true,
    canViewMediaEmbeds: true,
    canViewUserProfiles: true,
    canUseRssFeed: true,
    canSubmitContent: true,
    autoApproveSubmissions: false,
    canComment: false,
    canReact: false,
    canBookmark: true,
    canShareLinks: true,
    canSendFeedback: true,
    canSendProfileComments: false,
    dailySubmissionLimit: 3,
    dailyCommentLimit: 0
  },
  member: {
    canViewFeed: true,
    canReadFullArticles: true,
    canSearchAndFilter: true,
    canViewMediaEmbeds: true,
    canViewUserProfiles: true,
    canUseRssFeed: true,
    canSubmitContent: true,
    autoApproveSubmissions: true,
    canComment: true,
    canReact: true,
    canBookmark: true,
    canShareLinks: true,
    canSendFeedback: true,
    canSendProfileComments: true,
    dailySubmissionLimit: 0,
    dailyCommentLimit: 0
  }
};

export function createEmptyUnifiedProviderRow(index = 1): UnifiedApiProviderRow {
  return {
    id: `provider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `اکانت ${index}`,
    enabled: true,
    apifyApi1: { token: '', status: 'unknown' },
    apifyApi2: { token: '', status: 'unknown' },
    socialcrawl: { apiKey: '', status: 'unknown' },
    socialcrawl2: { apiKey: '', status: 'unknown' }
  };
}

export function normalizeUnifiedApiProviders(settings?: Partial<SiteAdminSettings> | null): UnifiedApiProviderRow[] {
  const s = settings || {};
  if (Array.isArray(s.unifiedApiProviders) && s.unifiedApiProviders.length > 0) {
    return s.unifiedApiProviders.map((row, idx) => ({
      id: String(row?.id || `provider-${idx + 1}`),
      name: String(row?.name ?? '').trim() || `اکانت ${idx + 1}`,
      enabled: row?.enabled !== false,
      apifyApi1: {
        token: String(row?.apifyApi1?.token || '').trim(),
        status: row?.apifyApi1?.status || 'unknown',
        lastError: row?.apifyApi1?.lastError,
        exhaustedAt: row?.apifyApi1?.exhaustedAt,
        lastUsedAt: row?.apifyApi1?.lastUsedAt,
        username: row?.apifyApi1?.username,
        remainingCreditUsd: row?.apifyApi1?.remainingCreditUsd,
        monthlyUsageUsd: row?.apifyApi1?.monthlyUsageUsd,
        maxMonthlyUsageUsd: row?.apifyApi1?.maxMonthlyUsageUsd
      },
      apifyApi2: {
        token: String(row?.apifyApi2?.token || '').trim(),
        status: row?.apifyApi2?.status || 'unknown',
        lastError: row?.apifyApi2?.lastError,
        exhaustedAt: row?.apifyApi2?.exhaustedAt,
        lastUsedAt: row?.apifyApi2?.lastUsedAt,
        username: row?.apifyApi2?.username,
        remainingCreditUsd: row?.apifyApi2?.remainingCreditUsd,
        monthlyUsageUsd: row?.apifyApi2?.monthlyUsageUsd,
        maxMonthlyUsageUsd: row?.apifyApi2?.maxMonthlyUsageUsd
      },
      socialcrawl: {
        apiKey: String(row?.socialcrawl?.apiKey || '').trim(),
        status: row?.socialcrawl?.status || 'unknown',
        remainingCredits: row?.socialcrawl?.remainingCredits,
        lastError: row?.socialcrawl?.lastError,
        exhaustedAt: row?.socialcrawl?.exhaustedAt,
        lastUsedAt: row?.socialcrawl?.lastUsedAt
      },
      socialcrawl2: {
        apiKey: String(row?.socialcrawl2?.apiKey || '').trim(),
        status: row?.socialcrawl2?.status || 'unknown',
        remainingCredits: row?.socialcrawl2?.remainingCredits,
        lastError: row?.socialcrawl2?.lastError,
        exhaustedAt: row?.socialcrawl2?.exhaustedAt,
        lastUsedAt: row?.socialcrawl2?.lastUsedAt
      }
    }));
  }

  // Migrate from legacy notepad entries + apifyApiTokens + ageRestrictedAltApiKey
  const migrated: UnifiedApiProviderRow[] = [];
  const legacyNotepad = Array.isArray(s.apiNotepadEntries) ? s.apiNotepadEntries : [];
  for (let i = 0; i < legacyNotepad.length; i++) {
    const n = legacyNotepad[i] as any;
    const apify1 = String(n?.apiApify1 ?? n?.apiApify ?? '').trim();
    const apify2 = String(n?.apiApify2 ?? '').trim();
    const sc = String(n?.apiSocialcrawl ?? '').trim();
    const sc2 = String(n?.apiSocialcrawl2 ?? '').trim();
    const nm = String(n?.name ?? '').trim();
    if (!apify1 && !apify2 && !sc && !sc2 && !nm) continue;
    migrated.push({
      id: String(n?.id || `migrated-note-${i + 1}`),
      name: nm || `اکانت ${migrated.length + 1}`,
      enabled: true,
      apifyApi1: { token: apify1, status: 'unknown' },
      apifyApi2: { token: apify2, status: 'unknown' },
      socialcrawl: { apiKey: sc, status: 'unknown' },
      socialcrawl2: { apiKey: sc2, status: 'unknown' }
    });
  }

  const legacyTokens: ApifyApiKeyEntry[] = [];
  if (Array.isArray(s.apifyApiTokens) && s.apifyApiTokens.length > 0) {
    legacyTokens.push(...s.apifyApiTokens.filter((t) => t && String(t.token || '').trim()));
  } else if (s.apifyApiToken && String(s.apifyApiToken).trim()) {
    legacyTokens.push({
      id: 'legacy-apify-1',
      label: 'اکانت اصلی',
      token: String(s.apifyApiToken).trim(),
      enabled: true,
      status: 'unknown'
    });
  }

  const seenTokens = new Set(
    migrated.flatMap((r) => [r.apifyApi1.token, r.apifyApi2.token]).filter(Boolean)
  );
  const remainingTokens = legacyTokens.filter((t) => !seenTokens.has(t.token.trim()));

  for (let i = 0; i < remainingTokens.length; i += 2) {
    const t1 = remainingTokens[i];
    const t2 = remainingTokens[i + 1];
    migrated.push({
      id: t1.id || `migrated-apify-${migrated.length + 1}`,
      name: (t1.label || '').trim() || `اکانت ${migrated.length + 1}`,
      enabled: t1.enabled !== false || (t2 ? t2.enabled !== false : false),
      apifyApi1: {
        token: t1.token.trim(),
        status: t1.status || 'unknown',
        lastError: t1.lastError,
        exhaustedAt: t1.exhaustedAt,
        lastUsedAt: t1.lastUsedAt,
        username: t1.username,
        remainingCreditUsd: t1.remainingCreditUsd,
        monthlyUsageUsd: t1.monthlyUsageUsd,
        maxMonthlyUsageUsd: t1.maxMonthlyUsageUsd
      },
      apifyApi2: t2
        ? {
            token: t2.token.trim(),
            status: t2.status || 'unknown',
            lastError: t2.lastError,
            exhaustedAt: t2.exhaustedAt,
            lastUsedAt: t2.lastUsedAt,
            username: t2.username,
            remainingCreditUsd: t2.remainingCreditUsd,
            monthlyUsageUsd: t2.monthlyUsageUsd,
            maxMonthlyUsageUsd: t2.maxMonthlyUsageUsd
          }
        : { token: '', status: 'unknown' },
      socialcrawl: { apiKey: '', status: 'unknown' },
      socialcrawl2: { apiKey: '', status: 'unknown' }
    });
  }

  const legacyScKey = String(s.ageRestrictedAltApiKey || '').trim();
  if (legacyScKey) {
    const alreadyHasSc = migrated.some((r) => r.socialcrawl.apiKey === legacyScKey || r.socialcrawl2?.apiKey === legacyScKey);
    if (!alreadyHasSc) {
      if (migrated.length > 0 && !migrated[0].socialcrawl.apiKey) {
        migrated[0].socialcrawl.apiKey = legacyScKey;
      } else {
        migrated.push({
          id: 'migrated-sc-1',
          name: `اکانت ${migrated.length + 1}`,
          enabled: true,
          apifyApi1: { token: '', status: 'unknown' },
          apifyApi2: { token: '', status: 'unknown' },
          socialcrawl: { apiKey: legacyScKey, status: 'unknown' },
          socialcrawl2: { apiKey: '', status: 'unknown' }
        });
      }
    }
  }

  if (migrated.length === 0) {
    return [createEmptyUnifiedProviderRow(1)];
  }
  return migrated;
}

export interface FeedbackItem {
  id: string;
  senderName: string;
  senderEmail?: string;
  isGuest: boolean;
  type: 'suggestion' | 'critique' | 'bug' | 'other';
  title: string;
  message: string;
  createdAt: string;
  status: 'pending' | 'reviewed' | 'resolved';
  adminReply?: string;
}

export interface InboxMessage {
  id: string;
  sender: {
    name: string;
    avatar: string;
    isSystemAdmin?: boolean;
    role?: string;
  };
  subject: string;
  content: string;
  createdAt: string;
  read: boolean;
  type: 'admin' | 'user' | 'system';
}

export interface ProfileComment {
  id: string;
  profileUserId: string;
  author: {
    name: string;
    avatar: string;
    username?: string;
  };
  text: string;
  createdAt: string;
}

export type SortOption = 'highest_score' | 'newest' | 'most_liked' | 'most_comments' | 'trending';
export type ViewMode = 'grid6' | 'grid5' | 'grid4' | 'grid3' | 'grid2' | 'compact';
