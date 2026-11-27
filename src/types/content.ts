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
  sourceName?: string;
  sourceHandle?: string;
  data?: any;
  sharedBy?: {
    name?: string;
    username?: string;
    avatar?: string;
    uid?: string;
  };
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
