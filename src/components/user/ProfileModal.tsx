import React, { useState, useMemo } from 'react';
import { 
  X, 
  User as UserIcon, 
  Mail, 
  EyeOff, 
  Eye, 
  AtSign, 
  Image as ImageIcon, 
  MessageSquare, 
  Inbox, 
  ShieldCheck, 
  Check, 
  Save, 
  Camera, 
  Sparkles, 
  Send, 
  Bell, 
  ToggleLeft, 
  ToggleRight,
  Crown,
  Clock,
  Trash2,
  List,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
  Youtube,
  Instagram,
  Newspaper,
  BookOpen,
  Filter,
  CheckCircle2,
  Clock3,
  XCircle,
  Award,
  Layers,
  Edit3,
  Link2,
  Tag,
  MessageSquarePlus,
  Puzzle,
  Download,
  RefreshCw
} from 'lucide-react';
import {
  UserProfile,
  InboxMessage,
  ProfileComment,
  ContentItem,
  Platform,
  Category,
  SITE_CATEGORIES,
  getContentScore,
  getUserOwnedContents,
  getUserReputationStats,
  FeedbackItem
} from '../../types/content';
import { ImageCDNUpload } from '../common/ImageCDNUpload';
import {
  handleImageError,
  FALLBACK_IMAGES,
  resolveCoverImageUrl,
  getPlatformFallbackImage
} from '../../utils/imageHelper';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  contents?: ContentItem[];
  onUpdateUser: (updated: UserProfile) => void;
  inbox: InboxMessage[];
  onMarkMessageRead: (messageId: string) => void;
  profileComments: ProfileComment[];
  onAddProfileComment: (text: string) => void;
  onSubmitFeedback?: (feedback: Omit<FeedbackItem, 'id' | 'createdAt' | 'status'>) => void;
  onOpenArticle?: (item: ContentItem) => void;
  onOpenComments?: (item: ContentItem) => void;
  onEditContent?: (contentId: string, updates: Partial<ContentItem>, customSuccessMsg?: string) => Promise<boolean> | boolean | void;
  onSyncExtension?: () => Promise<boolean>;
  onStartGoogleLogin?: () => void;
  initialTab?: 'settings' | 'my_contents' | 'inbox' | 'guestbook' | 'feedback' | 'extensions';
  isFullPage?: boolean;
}

// Preset avatars for quick selection using zero-request SVG Data URIs
const PRESET_AVATARS = [
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%231e293b"/><circle cx="100" cy="75" r="38" fill="%233b82f6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%233b82f6"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%230f172a"/><circle cx="100" cy="75" r="38" fill="%2310b981"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%2310b981"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%23311b92"/><circle cx="100" cy="75" r="38" fill="%23ec4899"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%23ec4899"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%23064e3b"/><circle cx="100" cy="75" r="38" fill="%23f59e0b"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%23f59e0b"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%234c1d95"/><circle cx="100" cy="75" r="38" fill="%238b5cf6"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%238b5cf6"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%23881337"/><circle cx="100" cy="75" r="38" fill="%23f43f5e"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%23f43f5e"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%23164e63"/><circle cx="100" cy="75" r="38" fill="%2306b6d4"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%2306b6d4"/></svg>',
  'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="100" fill="%231e1b4b"/><circle cx="100" cy="75" r="38" fill="%236366f1"/><path d="M 35 175 C 35 130, 165 130, 165 175 Z" fill="%236366f1"/></svg>'
];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  contents = [],
  onUpdateUser,
  inbox,
  onMarkMessageRead,
  profileComments,
  onAddProfileComment,
  onSubmitFeedback,
  onOpenArticle,
  onOpenComments,
  onEditContent,
  onSyncExtension,
  onStartGoogleLogin,
  initialTab,
  isFullPage = false
}) => {
  const [activeTab, setActiveTab] = useState<'settings' | 'my_contents' | 'inbox' | 'guestbook' | 'feedback' | 'extensions'>(initialTab || 'my_contents');
  const [extDetected, setExtDetected] = useState(false);
  const [extSyncConfirmed, setExtSyncConfirmed] = useState(false);
  const [isExtSyncing, setIsExtSyncing] = useState(false);

  // Feedback form state
  const [feedbackType, setFeedbackType] = useState<FeedbackItem['type']>('suggestion');
  const [feedbackTitle, setFeedbackTitle] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const handleFeedbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackTitle.trim() || !feedbackMessage.trim() || !onSubmitFeedback) return;
    onSubmitFeedback({
      senderName: user.displayName,
      senderEmail: user.email || undefined,
      isGuest: false,
      type: feedbackType,
      title: feedbackTitle.trim(),
      message: feedbackMessage.trim()
    });
    setFeedbackSubmitted(true);
    setTimeout(() => {
      setFeedbackSubmitted(false);
      setFeedbackTitle('');
      setFeedbackMessage('');
    }, 2500);
  };

  React.useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleExtMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'GEEKCLUB_EXTENSION_INSTALLED') {
        setExtDetected(true);
      }
      if (event.data?.type === 'GEEKCLUB_EXTENSION_SYNC_CONFIRMED') {
        setExtDetected(true);
        setExtSyncConfirmed(true);
      }
    };
    window.addEventListener('message', handleExtMessage);
    return () => window.removeEventListener('message', handleExtMessage);
  }, [isOpen]);

  // Form states
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username || user.email.split('@')[0]);
  const [photoURL, setPhotoURL] = useState(user.photoURL);
  const [hideEmail, setHideEmail] = useState(user.hideEmail || false);
  const [allowProfileComments, setAllowProfileComments] = useState(
    user.allowProfileComments !== undefined ? user.allowProfileComments : true
  );
  const [bio, setBio] = useState(user.bio || '');

  // Custom avatar URL input toggle
  const [showCustomAvatarInput, setShowCustomAvatarInput] = useState(false);
  const [customAvatarUrl, setCustomAvatarUrl] = useState('');

  // Selected message for details view
  const [selectedMessage, setSelectedMessage] = useState<InboxMessage | null>(null);

  // Profile comment input
  const [newCommentText, setNewCommentText] = useState('');

  // My Contents Filters
  const [filterStatus, setFilterStatus] = useState<'all' | 'approved' | 'pending' | 'rejected'>('all');
  const [filterPlatform, setFilterPlatform] = useState<Platform | 'all'>('all');

  // Edit My Content Modal State
  const [editingItem, setEditingItem] = useState<ContentItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editCategory, setEditCategory] = useState<Category>('tech');
  const [editThumbnail, setEditThumbnail] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editSourceName, setEditSourceName] = useState('');
  const [editSourceHandle, setEditSourceHandle] = useState('');
  const [editArticleContent, setEditArticleContent] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  if (!isOpen) return null;

  const safeInbox: InboxMessage[] = Array.isArray(inbox) ? inbox : [];
  const safeProfileComments: ProfileComment[] = Array.isArray(profileComments)
    ? profileComments
    : profileComments && typeof profileComments === 'object'
    ? Object.values(profileComments as Record<string, ProfileComment[]>)
        .flat()
        .filter((item): item is ProfileComment => Boolean(item && typeof item === 'object'))
    : [];

  // Derive user's shared contents (supports UID, sharedBy, displayName, username)
  const userContents = getUserOwnedContents(contents, user, { activeOnly: false }).filter(
    (c) => !c.isDeleted && !c.isArchived
  );

  // Net Reputation Score = Sum(Likes - Dislikes) across user's active contents
  const reputationStats = getUserReputationStats(contents, user);
  const totalLikes = reputationStats.totalLikes;
  const totalDislikes = reputationStats.totalDislikes;
  const netScore = reputationStats.netScore;

  const approvedCount = userContents.filter((c) => c.approvalStatus === 'approved').length;
  const pendingCount = userContents.filter((c) => c.approvalStatus === 'pending').length;
  const rejectedCount = userContents.filter((c) => c.approvalStatus === 'rejected').length;

  // Filtered list
  const filteredUserContents = userContents.filter((c) => {
    if (filterStatus === 'approved' && c.approvalStatus !== 'approved') return false;
    if (filterStatus === 'pending' && c.approvalStatus !== 'pending') return false;
    if (filterStatus === 'rejected' && c.approvalStatus !== 'rejected') return false;

    if (filterPlatform !== 'all' && c.platform !== filterPlatform) return false;

    return true;
  });

  const openEditContentDialog = (item: ContentItem) => {
    setEditingItem(item);
    setEditTitle(item.title || '');
    setEditDescription(item.description || '');
    setEditUrl(item.url || '');
    setEditCategory((item.category as Category) || 'tech');
    setEditThumbnail(item.thumbnail || '');
    setEditTagsText(Array.isArray(item.tags) ? item.tags.join('، ') : '');
    setEditDuration(item.readingOrWatchTime || '');
    setEditSourceName(item.sourceName || '');
    setEditSourceHandle(item.sourceHandle || '');
    setEditArticleContent(item.articleContent || '');
    setEditError(null);
  };

  const handleSaveEditedContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !onEditContent) return;
    if (!editTitle.trim()) {
      setEditError('عنوان محتوا نمی‌تواند خالی باشد.');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    try {
      const parsedTags = editTagsText
        .split(/[,،]+/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean);

      const updates: Partial<ContentItem> = {
        title: editTitle.trim(),
        hasCustomTitle: true,
        description: editDescription.trim(),
        url: editUrl.trim() || editingItem.url,
        category: editCategory,
        thumbnail: editThumbnail.trim() || editingItem.thumbnail,
        tags: parsedTags.length > 0 ? parsedTags : editingItem.tags,
        readingOrWatchTime: editDuration.trim() || editingItem.readingOrWatchTime,
        sourceName: editSourceName.trim() || undefined,
        sourceHandle: editSourceHandle.trim() || undefined,
        ...(editingItem.platform === 'article' ? { articleContent: editArticleContent } : {})
      };

      const res = await onEditContent(editingItem.id, updates, 'جزییات محتوای شما با موفقیت به‌روزرسانی شد.');
      if (res === false) {
        setEditError('ذخیره تغییرات روی سرور با خطا مواجه شد. لطفاً دوباره تلاش کنید.');
      } else {
        setEditingItem(null);
      }
    } catch (err: any) {
      setEditError(err?.message || 'خطا در ذخیره جزییات محتوا');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateUser({
      ...user,
      displayName: displayName.trim() || user.displayName,
      username: username.trim().replace(/^@/, '') || 'user',
      photoURL,
      hideEmail,
      allowProfileComments,
      bio: bio.trim()
    });
    onClose();
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          setPhotoURL(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCommentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim()) return;
    onAddProfileComment(newCommentText.trim());
    setNewCommentText('');
  };

  const unreadCount = safeInbox.filter((m) => !m.read).length;

  const getPlatformIcon = (platform: Platform) => {
    switch (platform) {
      case 'youtube':
        return <Youtube className="w-4 h-4 text-red-400" />;
      case 'instagram':
        return <Instagram className="w-4 h-4 text-pink-400" />;
      case 'aparat':
        return <VideoIcon className="w-4 h-4 text-rose-500" />;
      case 'telegram':
        return <Send className="w-4 h-4 text-sky-400" />;
      case 'article':
      default:
        return <Newspaper className="w-4 h-4 text-emerald-400" />;
    }
  };

  const renderInnerContent = () => (
    <>
      <div 
      className={`gc-profile-shell w-full ${isFullPage ? 'max-w-none' : 'max-w-3xl'} bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl flex flex-col ${isFullPage ? '' : 'max-h-[92vh]'} overflow-hidden animate-in zoom-in-95 duration-200`}
      onClick={(e) => e.stopPropagation()}
    >
        {/* Top Header */}
        <div className="gc-profile-header p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 gap-3">
          <div className="flex items-center gap-3">
            <img
              src={photoURL}
              alt={displayName}
              className="w-12 h-12 rounded-2xl object-cover ring-2 ring-indigo-500/50 shadow-md shrink-0"
              onError={(e) => handleImageError(e, FALLBACK_IMAGES.avatar)}
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="gc-profile-header-title text-base font-bold text-slate-100">
                  {displayName}
                </h3>
                <span className="text-xs font-mono text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded-md dir-ltr">
                  @{username}
                </span>
              </div>

              {/* Net Reputation Score & Contents count badges */}
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span 
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-xl flex items-center gap-1.5 border shadow-sm ${
                    netScore > 0 
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' 
                      : netScore < 0 
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' 
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                  title="امتیاز اعتبار کاربر = مجموع لایک‌ها منهای دیس‌لایک‌های تمام محتواهای کاربر"
                >
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  <span>امتیاز اعتبار:</span>
                  <span className="font-mono text-sm font-black dir-ltr">
                    {netScore > 0 ? `+${netScore}` : netScore}
                  </span>
                </span>

                <span className="text-[11px] text-slate-300 bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-700 font-medium">
                  {userContents.length} پست اشتراک گذاشته شده
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            id="btn-close-profile-page"
            onClick={onClose}
            aria-label="بازگشت"
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/15 text-slate-200 hover:text-rose-400 border border-slate-700 hover:border-rose-500/40 text-xs font-bold transition cursor-pointer inline-flex items-center justify-center shrink-0 active:scale-95"
          >
            <span>بازگشت</span>
          </button>
        </div>

        {/* Main Layout: Right Sidebar Menu + Content Area */}
        <div className={`flex-1 flex flex-col lg:flex-row overflow-hidden ${isFullPage ? 'min-h-[540px]' : ''}`} dir="rtl">
          {/* Right Sidebar Menu */}
          <nav
            id="profile-sidebar-nav"
            aria-label="منوی صفحه کاربری"
            className="w-full lg:w-64 xl:w-72 shrink-0 border-b lg:border-b-0 lg:border-l border-slate-800 bg-slate-900/60 p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-col gap-1.5"
          >
            <button
              type="button"
              id="profile-tab-my-contents"
              onClick={() => setActiveTab('my_contents')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right ${
                activeTab === 'my_contents'
                  ? 'bg-indigo-600 text-white font-bold shadow-lg shadow-indigo-600/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Layers className="w-4 h-4 shrink-0" />
                <span className="truncate">محتواهای ارسالی من</span>
              </span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ${
                activeTab === 'my_contents'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-800 text-slate-300'
              }`}>
                {userContents.length}
              </span>
            </button>

            <button
              type="button"
              id="profile-tab-settings"
              onClick={() => setActiveTab('settings')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right ${
                activeTab === 'settings'
                  ? 'bg-indigo-600 text-white font-bold shadow-lg shadow-indigo-600/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <UserIcon className="w-4 h-4 shrink-0" />
                <span className="truncate">ویرایش نمایه و اطلاعات</span>
              </span>
            </button>

            <button
              type="button"
              id="profile-tab-inbox"
              onClick={() => setActiveTab('inbox')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right ${
                activeTab === 'inbox'
                  ? 'bg-indigo-600 text-white font-bold shadow-lg shadow-indigo-600/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Inbox className="w-4 h-4 shrink-0" />
                <span className="truncate">صندوق پیام‌ها و اعلانات</span>
              </span>
              {unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              id="profile-tab-guestbook"
              onClick={() => setActiveTab('guestbook')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right ${
                activeTab === 'guestbook'
                  ? 'bg-indigo-600 text-white font-bold shadow-lg shadow-indigo-600/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="truncate">یادداشت های کاربران برای شما</span>
              </span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ${
                activeTab === 'guestbook'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-800 text-slate-300'
              }`}>
                {safeProfileComments.length}
              </span>
            </button>

            <button
              type="button"
              id="profile-tab-feedback"
              onClick={() => setActiveTab('feedback')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right ${
                activeTab === 'feedback'
                  ? 'bg-indigo-600 text-white font-bold shadow-lg shadow-indigo-600/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <MessageSquarePlus className="w-4 h-4 shrink-0" />
                <span className="truncate">ثبت انتقادات و پیشنهادات</span>
              </span>
            </button>

            <button
              type="button"
              id="profile-tab-extensions"
              onClick={() => setActiveTab('extensions')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer text-right col-span-2 sm:col-span-1 ${
                activeTab === 'extensions'
                  ? 'bg-[#0077d9] text-white font-bold shadow-lg shadow-[#0077d9]/25'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white font-semibold'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Puzzle className="w-4 h-4 shrink-0" />
                <span className="truncate">افزونه‌های مرورگر (کروم و فایرفاکس)</span>
              </span>
            </button>
          </nav>

          {/* Tab Content */}
          <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
          {/* 1. My Shared Contents Tab */}
          {activeTab === 'my_contents' && (
            <div className="space-y-5">
              {/* Summary Stats Card */}
              <div className="gc-profile-stats-card p-4 rounded-2xl bg-slate-900 border border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-[14px]">
                <div className="gc-profile-stat-card-neutral p-2.5 rounded-xl bg-slate-800 border border-slate-700">
                  <span className="gc-profile-stat-label text-[11px] font-bold text-slate-400 block mb-0.5">کل پست‌ها</span>
                  <span className="text-base font-mono font-bold text-slate-100">{userContents.length}</span>
                </div>
                <div className="gc-profile-stat-card-emerald p-2.5 rounded-xl bg-emerald-950 border border-emerald-800">
                  <span className="gc-profile-stat-label text-[11px] font-bold text-emerald-400 block mb-0.5">مجموع لایک‌ها</span>
                  <span className="text-base font-mono font-bold text-emerald-300">+{totalLikes}</span>
                </div>
                <div className="gc-profile-stat-card-rose p-2.5 rounded-xl bg-rose-950 border border-rose-800">
                  <span className="gc-profile-stat-label text-[11px] font-bold text-rose-400 block mb-0.5">مجموع دیس‌لایک‌ها</span>
                  <span className="text-base font-mono font-bold text-rose-300">-{totalDislikes}</span>
                </div>
                <div className="gc-profile-stat-card-amber p-2.5 rounded-xl bg-amber-950 border border-amber-800">
                  <span className="gc-profile-stat-label text-[11px] font-bold text-amber-400 block mb-0.5">امتیاز خالص</span>
                  <span className="text-base font-mono font-bold text-amber-300 dir-ltr">
                    {netScore > 0 ? `+${netScore}` : netScore}
                  </span>
                </div>
              </div>

              {/* Interactive Filters Bar */}
              <div className="space-y-3 p-3.5 rounded-2xl bg-slate-800/40 border border-slate-800">
                {/* Status Filter */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-indigo-400" />
                    وضعیت انتشار:
                  </span>

                  <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-750">
                    <button
                      onClick={() => setFilterStatus('all')}
                      className={`px-2.5 py-1 text-xs rounded-lg transition ${
                        filterStatus === 'all'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      همه ({userContents.length})
                    </button>
                    <button
                      onClick={() => setFilterStatus('approved')}
                      className={`px-2.5 py-1 text-xs rounded-lg transition ${
                        filterStatus === 'approved'
                          ? 'bg-emerald-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      منتشر شده ({approvedCount})
                    </button>
                    <button
                      onClick={() => setFilterStatus('pending')}
                      className={`px-2.5 py-1 text-xs rounded-lg transition ${
                        filterStatus === 'pending'
                          ? 'bg-amber-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      در انتظار ({pendingCount})
                    </button>
                    {rejectedCount > 0 && (
                      <button
                        onClick={() => setFilterStatus('rejected')}
                        className={`px-2.5 py-1 text-xs rounded-lg transition ${
                          filterStatus === 'rejected'
                            ? 'bg-rose-600 text-white font-bold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        رد شده ({rejectedCount})
                      </button>
                    )}
                  </div>
                </div>

                {/* Platform Filter */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <span className="text-xs font-bold text-slate-300">پلتفرم:</span>
                  <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-750">
                    <button
                      id="btn-profile-filter-all"
                      onClick={() => setFilterPlatform('all')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition cursor-pointer ${
                        filterPlatform === 'all'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      همه
                    </button>
                    <button
                      id="btn-profile-filter-youtube"
                      onClick={() => setFilterPlatform('youtube')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        filterPlatform === 'youtube'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Youtube className="w-3 h-3 text-red-400" />
                      یوتیوب
                    </button>
                    <button
                      id="btn-profile-filter-instagram"
                      onClick={() => setFilterPlatform('instagram')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        filterPlatform === 'instagram'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Instagram className="w-3 h-3 text-pink-400" />
                      اینستاگرام
                    </button>
                    <button
                      id="btn-profile-filter-telegram"
                      onClick={() => setFilterPlatform('telegram')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        filterPlatform === 'telegram'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Send className="w-3 h-3 text-sky-400" />
                      تلگرام
                    </button>
                    <button
                      id="btn-profile-filter-article"
                      onClick={() => setFilterPlatform('article')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        filterPlatform === 'article'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Newspaper className="w-3 h-3 text-emerald-400" />
                      مقاله
                    </button>
                    <button
                      id="btn-profile-filter-aparat"
                      onClick={() => setFilterPlatform('aparat')}
                      className={`btn-profile-filter-platform px-2.5 py-1 text-xs rounded-lg transition flex items-center gap-1 cursor-pointer ${
                        filterPlatform === 'aparat'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      آپارات
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Contents List */}
              <div className="space-y-2.5">
                {filteredUserContents.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 bg-slate-800/30 rounded-2xl border border-slate-800 text-xs space-y-2">
                    <Layers className="w-8 h-8 mx-auto opacity-40 text-slate-400" />
                    <p>هیچ محتوایی با فیلترهای انتخابی یافت نشد.</p>
                  </div>
                ) : (
                  filteredUserContents.map((item) => {
                    const itemScore = getContentScore(item);
                    return (
                    <div
                      key={item.id}
                      className="p-3 sm:p-3.5 rounded-2xl bg-slate-800/50 border border-slate-800 hover:bg-slate-800/80 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        {/* Thumbnail */}
                        <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-slate-900 shrink-0 border border-slate-700/60">
                          <img
                            src={resolveCoverImageUrl(item.thumbnail, item.platform, 'card')}
                            alt={item.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition"
                            onError={(e) => handleImageError(e, getPlatformFallbackImage(item.platform, item.url), item.platform, item.id)}
                          />
                        </div>

                        {/* Text details */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {getPlatformIcon(item.platform)}
                            <h4 className="text-xs sm:text-sm font-bold text-slate-200 truncate group-hover:text-indigo-300 transition">
                              {item.title}
                            </h4>
                          </div>

                          {/* Inline Metadata */}
                          <div className="flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
                            <span>{item.publishedAt}</span>
                            <span>·</span>
                            <span>{item.readingOrWatchTime}</span>

                            {/* Approval Status Badge */}
                            {item.approvalStatus === 'approved' && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20 font-medium">
                                <CheckCircle2 className="w-3 h-3" />
                                منتشر شده
                              </span>
                            )}
                            {item.approvalStatus === 'pending' && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20 font-medium">
                                <Clock3 className="w-3 h-3" />
                                در انتظار بررسی ادمین
                              </span>
                            )}
                            {item.approvalStatus === 'rejected' && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-md border border-rose-500/20 font-medium">
                                <XCircle className="w-3 h-3" />
                                رد شده
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right Section: Metrics & Actions */}
                      <div className="flex items-center justify-between sm:justify-end gap-2.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800 shrink-0 flex-wrap">
                        {/* Metrics */}
                        <div className="flex items-center gap-1.5 text-xs font-mono">
                          <span
                            className={`flex items-center gap-1 px-2 py-1 rounded-lg border font-bold dir-ltr ${
                              itemScore > 0
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : itemScore < 0
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                            }`}
                            title="امتیاز این محتوا (لایک منهای دیس‌لایک)"
                          >
                            <Award className="w-3 h-3 text-amber-400" />
                            {itemScore > 0 ? `+${itemScore}` : itemScore}
                          </span>
                          <span className="text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20" title="لایک‌ها">
                            <ThumbsUp className="w-3 h-3" />
                            {item.likesCount || 0}
                          </span>
                          <span className="text-rose-400 flex items-center gap-1 bg-rose-500/10 px-2 py-1 rounded-lg border border-rose-500/20" title="دیس‌لایک‌ها">
                            <ThumbsDown className="w-3 h-3" />
                            {item.dislikesCount || 0}
                          </span>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-1.5">
                          {onEditContent && (
                            <button
                              type="button"
                              id={`btn-profile-edit-content-${item.id}`}
                              onClick={() => openEditContentDialog(item)}
                              className="btn-profile-edit-content px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/30 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="ویرایش جزییات این محتوا"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>ویرایش</span>
                            </button>
                          )}

                          {onOpenArticle && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenArticle(item);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="مشاهده محتوا"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">مشاهده</span>
                            </button>
                          )}

                          {onOpenComments && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenComments(item);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-300 hover:text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="مشاهده نظرات"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                              <span className="hidden sm:inline">نظرات ({item.commentsCount || 0})</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* 2. Settings & Profile Tab */}
          {activeTab === 'settings' && (
            <form onSubmit={handleSaveProfile} className="space-y-6">
              {/* Avatar Selection Section */}
              <div className="p-4 rounded-2xl bg-slate-800/40 border border-slate-800 space-y-3">
                <label className="block text-xs font-bold text-slate-200 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-indigo-400" />
                  عکس پروفایل کاربری
                </label>
                
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="relative group">
                    <img
                      src={photoURL}
                      alt="پیش‌نمایش"
                      className="w-20 h-20 rounded-2xl object-cover ring-2 ring-indigo-500 shadow-lg"
                    />
                    <label 
                      htmlFor="avatar-file-upload" 
                      className="absolute inset-0 bg-black/60 rounded-2xl flex flex-col items-center justify-center text-white opacity-0 group-hover:opacity-100 transition cursor-pointer text-[10px]"
                    >
                      <Camera className="w-4 h-4 mb-0.5" />
                      تغییر عکس
                    </label>
                    <input
                      id="avatar-file-upload"
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileUpload}
                      className="hidden"
                    />
                  </div>

                  <div className="flex-1 space-y-2 text-center sm:text-right">
                    <p className="text-xs text-slate-300 font-medium">
                      یکی از آواتارهای منتخب را انتخاب کنید یا عکس دلخواه خود را آپلود فرمایید:
                    </p>
                    
                    {/* Preset Avatars Grid */}
                    <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
                      {PRESET_AVATARS.map((avatar, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPhotoURL(avatar)}
                          className={`w-9 h-9 rounded-xl overflow-hidden border-2 transition ${
                            photoURL === avatar ? 'border-indigo-500 scale-105 ring-2 ring-indigo-500/30' : 'border-transparent hover:border-slate-600'
                          }`}
                        >
                          <img src={avatar} alt="آواتار" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>

                      {/* CDN Avatar Upload */}
                      <div className="pt-2">
                        <ImageCDNUpload
                          currentUrl={photoURL}
                          onUrlChange={(newUrl) => setPhotoURL(newUrl)}
                          label="آپلود تصویر پروفایل در CDN اختصاصی (upc.geekclub.ir)"
                          placeholder="https://upc.geekclub.ir/s1/avatars/2026/10/..."
                          folder="avatars"
                        />
                      </div>
                    </div>
                  </div>
                </div>

              {/* Display Name & Custom Username */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">
                    نام نمایشی
                  </label>
                  <input
                    type="text"
                    id="profileDisplayNameInput"
                    name="profileDisplayName"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800/80 border border-slate-700 text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>نام کاربری اختصاصی (Username)</span>
                    <span className="text-[10px] text-slate-400 font-mono">حروف انگلیسی و ارقام</span>
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400 font-mono text-xs">
                      @
                    </div>
                    <input
                      type="text"
                      id="profileUsernameInput"
                      name="profileUsername"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                      className="w-full pr-8 pl-3.5 py-2.5 rounded-2xl bg-slate-800/80 border border-slate-700 text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 font-mono dir-ltr text-left"
                    />
                  </div>
                </div>
              </div>

              {/* Bio / About */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  درباره من (بیوگرافی)
                </label>
                <textarea
                  id="profileBioTextarea"
                  name="profileBio"
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="چند کلمه درباره علایق تکنولوژی، برنامه‌نویسی یا تخصص‌های خود بنویسید..."
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800/80 border border-slate-700 text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none"
                />
              </div>

              {/* Privacy Settings: Hide Email */}
              <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700/80 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <EyeOff className="w-4 h-4 text-amber-400" />
                    <span className="text-xs sm:text-sm font-bold text-slate-200">
                      پنهان کردن ایمیل از سایر کاربران
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    با فعال کردن این گزینه، آدرس ایمیل شما در صفحه نمایه و بخش دیدگاه‌ها برای سایر کاربران مخفی خواهد شد.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setHideEmail(!hideEmail)}
                  className={`p-1 text-2xl transition cursor-pointer ${
                    hideEmail ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                  title={hideEmail ? 'ایمیل مخفی است' : 'ایمیل نمایش داده می‌شود'}
                >
                  {hideEmail ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                </button>
              </div>

              {/* Profile Comments Setting: Allow Comments */}
              <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700/80 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-indigo-400" />
                    <span className="text-xs sm:text-sm font-bold text-slate-200">
                      امکان درج نظر در پروفایل توسط دیگران
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    به صورت پیش‌فرض فعال است. در صورت غیرفعال کردن، سایر کاربران دیگر نمی‌توانند روی صفحه پروفایل شما کامنت بنویسند.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setAllowProfileComments(!allowProfileComments)}
                  className={`p-1 text-2xl transition cursor-pointer ${
                    allowProfileComments ? 'text-indigo-400' : 'text-slate-500'
                  }`}
                  title={allowProfileComments ? 'ثبت نظر مجاز است' : 'ثبت نظر غیرفعال است'}
                >
                  {allowProfileComments ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                </button>
              </div>

              {/* Submit Button */}
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-indigo-600/30 transition active:scale-95 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  ذخیره تغییرات پروفایل
                </button>
              </div>
            </form>
          )}

          {/* 3. Inbox & Messages Tab */}
          {activeTab === 'inbox' && (
            <div className="space-y-4">
              {selectedMessage ? (
                /* Single Message Detailed View */
                <div className="p-5 rounded-2xl bg-slate-800/60 border border-slate-700/80 space-y-4 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between border-b border-slate-700 pb-3">
                    <button
                      onClick={() => setSelectedMessage(null)}
                      className="text-xs text-indigo-400 hover:text-indigo-300 font-bold flex items-center gap-1"
                    >
                      ← بازگشت به لیست پیام‌ها
                    </button>
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {selectedMessage.createdAt}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <img
                      src={selectedMessage.sender.avatar}
                      alt={selectedMessage.sender.name}
                      className="w-10 h-10 rounded-xl object-cover ring-2 ring-indigo-500/40"
                    />
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-slate-100 text-sm">
                        {selectedMessage.sender.name}
                        {selectedMessage.sender.isSystemAdmin && (
                          <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <Crown className="w-3 h-3 text-amber-400" />
                            مدیریت وبسایت
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-400">
                        {selectedMessage.sender.role || 'کاربر جامعه'}
                      </span>
                    </div>
                  </div>

                  <h4 className="text-base font-bold text-slate-100 pt-1">
                    {selectedMessage.subject}
                  </h4>

                  <p className="text-xs sm:text-sm text-slate-300 leading-loose whitespace-pre-line bg-slate-900/60 p-4 rounded-xl border border-slate-800">
                    {selectedMessage.content}
                  </p>
                </div>
              ) : (
                /* Messages List */
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400 px-1 mb-2">
                    <span>صندوق پیام‌های ورودی از مدیریت و سایر کاربران</span>
                    <span>{safeInbox.length} پیام</span>
                  </div>

                  {safeInbox.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 bg-slate-800/30 rounded-2xl border border-slate-800">
                      <Inbox className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      صندوق پیام‌های شما در حال حاضر خالی است.
                    </div>
                  ) : (
                    safeInbox.map((msg) => (
                      <div
                        key={msg.id}
                        onClick={() => {
                          setSelectedMessage(msg);
                          if (!msg.read) onMarkMessageRead(msg.id);
                        }}
                        className={`p-3.5 rounded-2xl border transition cursor-pointer flex items-center justify-between gap-3 group ${
                          !msg.read
                            ? 'bg-indigo-950/30 border-indigo-500/40 hover:bg-indigo-950/50'
                            : 'bg-slate-800/40 border-slate-800 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={msg.sender.avatar}
                            alt={msg.sender.name}
                            className="w-10 h-10 rounded-xl object-cover ring-1 ring-slate-700"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-200 group-hover:text-indigo-300 transition">
                                {msg.sender.name}
                              </span>
                              {msg.sender.isSystemAdmin && (
                                <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1.5 py-0.2 rounded-full border border-amber-500/30">
                                  مدیریت
                                </span>
                              )}
                              {!msg.read && (
                                <span className="w-2 h-2 rounded-full bg-indigo-500 animate-pulse"></span>
                              )}
                            </div>
                            <div className="text-xs text-slate-300 font-medium truncate max-w-xs sm:max-w-md mt-0.5">
                              {msg.subject}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate max-w-xs sm:max-w-md">
                              {msg.content.slice(0, 70)}...
                            </div>
                          </div>
                        </div>

                        <div className="text-left shrink-0">
                          <span className="text-[10px] text-slate-400 block">
                            {msg.createdAt}
                          </span>
                          <span className="text-xs text-indigo-400 group-hover:translate-x-[-2px] transition block mt-1">
                            مشاهده ←
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* 4. Profile Guestbook / Comments Tab */}
          {activeTab === 'guestbook' && (
            <div className="space-y-5">
              <div className="p-3.5 rounded-2xl bg-slate-800/40 border border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-300">
                  وضعیت پیام‌گذاری روی پروفایل:
                </span>
                {allowProfileComments ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1 bg-emerald-500/10 px-2.5 py-1 rounded-xl border border-emerald-500/20">
                    <Check className="w-3.5 h-3.5" />
                    فعال (سایر کاربران می‌توانند نظر بگذارند)
                  </span>
                ) : (
                  <span className="text-rose-400 font-bold flex items-center gap-1 bg-rose-500/10 px-2.5 py-1 rounded-xl border border-rose-500/20">
                    <EyeOff className="w-3.5 h-3.5" />
                    غیرفعال توسط صاحب حساب
                  </span>
                )}
              </div>

              {/* Comment input form if enabled */}
              {allowProfileComments ? (
                <form onSubmit={handleCommentSubmit} className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">
                    نوشتن پیام جدید روی دیوار پروفایل:
                  </label>
                  <div className="flex gap-2">
                    <textarea
                      id="profileCommentTextarea"
                      name="profileComment"
                      rows={2}
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                      placeholder="پیام یا نظر خود را برای این کاربر بنویسید..."
                      className="flex-1 p-3 rounded-2xl bg-slate-800/80 border border-slate-700 text-slate-100 placeholder-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={!newCommentText.trim()}
                      className="px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-lg shadow-indigo-600/30 transition cursor-pointer self-end py-3"
                    >
                      <Send className="w-4 h-4 ml-0.5" />
                      ارسال
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs leading-relaxed text-center">
                  امکان نوشتن کامنت در این پروفایل توسط صاحب حساب غیرفعال شده است. شما می‌توانید در تب تنظیمات آن را دوباره فعال کنید.
                </div>
              )}

              {/* Comments list */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold text-slate-300">
                  پیام‌های ثبت شده روی دیوار پروفایل ({safeProfileComments.length}):
                </h4>

                {safeProfileComments.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 bg-slate-800/20 rounded-2xl border border-slate-800 text-xs">
                    هنوز پیامی روی پروفایل ثبت نشده است.
                  </div>
                ) : (
                  safeProfileComments.map((pc) => (
                    <div
                      key={pc.id}
                      className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <img
                            src={pc.author.avatar}
                            alt={pc.author.name}
                            className="w-7 h-7 rounded-full object-cover ring-1 ring-slate-700"
                          />
                          <div>
                            <span className="text-xs font-bold text-slate-200">
                              {pc.author.name}
                            </span>
                            {pc.author.username && (
                              <span className="text-[10px] text-slate-400 font-mono ml-1.5">
                                @{pc.author.username}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {pc.createdAt}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed pr-9 whitespace-pre-line">
                        {pc.text}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 5. Feedback Tab */}
          {activeTab === 'feedback' && (
            <div className="gc-profile-feedback-wrapper space-y-6 w-full py-2">
              <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-300 leading-relaxed">
                دیدگاه، ایده، پیشنهاد یا گزارش باگ خود را مستقیماً از طریق این بخش برای تیم مدیریت گیک‌کلاب ارسال کنید.
              </div>

              {feedbackSubmitted ? (
                <div className="p-8 text-center space-y-3 bg-slate-800/40 rounded-3xl border border-slate-700">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center border border-emerald-500/30">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h4 className="text-base font-bold text-white">با تشکر از پیام ارزشمند شما!</h4>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-sm mx-auto">
                    پیام شما با موفقیت در سیستم ثبت گردید و توسط تیم مدیریت بررسی خواهد شد.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleFeedbackSubmit} className="gc-profile-feedback-form space-y-4 bg-slate-800/30 p-5 sm:p-6 rounded-3xl border border-slate-800">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'suggestion', label: 'پیشنهاد قابلیت' },
                      { id: 'critique', label: 'انتقاد و بازخورد' },
                      { id: 'bug', label: 'گزارش باگ' },
                      { id: 'other', label: 'سایر موارد' }
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setFeedbackType(t.id as any)}
                        className={`p-2.5 rounded-xl text-xs font-bold transition border cursor-pointer text-center ${
                          feedbackType === t.id
                            ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg'
                            : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-750'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">موضوع / عنوان پیام *</label>
                    <input
                      type="text"
                      required
                      value={feedbackTitle}
                      onChange={(e) => setFeedbackTitle(e.target.value)}
                      placeholder="عنوان خلاصه پیام..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">متن کامل پیام *</label>
                    <textarea
                      required
                      rows={4}
                      value={feedbackMessage}
                      onChange={(e) => setFeedbackMessage(e.target.value)}
                      placeholder="توضیحات، جزئیات یا پیشنهاد خود را اینجا بنویسید..."
                      className="w-full p-3.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-y leading-relaxed"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 transition cursor-pointer active:scale-95"
                  >
                    <Send className="w-4 h-4" />
                    ارسال دیدگاه به مدیریت
                  </button>
                </form>
              )}
            </div>
          )}

          {/* 6. Browser Extensions Tab (Chrome & Firefox) */}
          {activeTab === 'extensions' && (
            <div className="space-y-5">
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-800/50 border border-slate-700/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <Puzzle className="w-4 h-4 text-[#0077d9]" />
                      <span>افزونه ارسال سریع به گیک کلاب</span>
                    </h4>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      در هر صفحه وب کلیک راست کنید و با زدن گزینه «ارسال به گیک کلاب» لینک را مستقیماً در پس‌زمینه منتشر کنید. در تنظیمات افزونه نیز می‌توانید نمایش نوتیفیکیشن موفقیت‌آمیز را فعال یا غیرفعال کنید.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isExtSyncing}
                    onClick={async () => {
                      if (!onSyncExtension) {
                        onStartGoogleLogin?.();
                        return;
                      }
                      setIsExtSyncing(true);
                      try {
                        const ok = await onSyncExtension();
                        if (ok) setExtSyncConfirmed(true);
                      } finally {
                        setIsExtSyncing(false);
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 text-sky-400 shrink-0 ${isExtSyncing ? 'animate-spin' : ''}`} />
                    <span>همگام‌سازی اکانت گوگل با افزونه</span>
                  </button>
                </div>

                {(extSyncConfirmed || extDetected) && (
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {extSyncConfirmed
                        ? `حساب گوگل (${user.email || user.displayName}) با موفقیت به افزونه متصل شد.`
                        : 'افزونه گیک کلاب روی مرورگر شما شناسایی شد.'}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Google Chrome Card */}
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-sm font-bold text-white">نسخه گوگل کروم (Chrome)</h5>
                      <span className="text-[11px] text-slate-400">Manifest V3</span>
                    </div>
                    <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                      <li>فایل ZIP کروم را دانلود و از حالت فشرده (Extract) خارج کنید.</li>
                      <li>
                        در کروم نشانی <code className="px-1.5 py-0.5 rounded bg-slate-950 text-sky-300" dir="ltr">chrome://extensions</code> را باز کرده و <strong>Developer mode</strong> را فعال کنید.
                      </li>
                      <li>دکمه <strong>Load unpacked</strong> را بزنید و پوشه استخراج‌شده را انتخاب کنید.</li>
                    </ol>
                  </div>
                  <a
                    href="/api/extension/download"
                    download="geekclub-chrome-extension.zip"
                    className="w-full px-4 py-2.5 rounded-xl bg-[#0077d9] hover:bg-[#0066bd] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#0077d9]/25 transition no-underline"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>دانلود افزونه کروم (ZIP)</span>
                  </a>
                </div>

                {/* Mozilla Firefox Card */}
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-sm font-bold text-white">نسخه موزیلا فایرفاکس (Firefox)</h5>
                      <span className="text-[11px] text-slate-400">WebExtension</span>
                    </div>
                    <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                      <li>فایل ZIP فایرفاکس را دانلود و از حالت فشرده (Extract) خارج کنید.</li>
                      <li>
                        در فایرفاکس نشانی <code className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300" dir="ltr">about:debugging#/runtime/this-firefox</code> را باز کنید.
                      </li>
                      <li>دکمه <strong>Load Temporary Add-on</strong> را بزنید و فایل <code className="px-1 py-0.5 rounded bg-slate-950 text-slate-200" dir="ltr">manifest.json</code> را انتخاب کنید.</li>
                    </ol>
                  </div>
                  <a
                    href="/api/extension/download/firefox"
                    download="geekclub-firefox-extension.zip"
                    className="w-full px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-600/20 transition no-underline"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>دانلود افزونه فایرفاکس (ZIP)</span>
                  </a>
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Embedded Edit Content Dialog for User */}
      {editingItem && (
        <div
          id="profile-edit-content-dialog"
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => !isSavingEdit && setEditingItem(null)}
        >
          <div
            className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/95">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-100">ویرایش جزییات محتوا</h4>
                  <p className="text-[11px] text-slate-400 truncate max-w-xs sm:max-w-md">{editingItem.title}</p>
                </div>
              </div>
              <button
                type="button"
                id="btn-close-profile-edit-dialog"
                disabled={isSavingEdit}
                onClick={() => setEditingItem(null)}
                className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedContent} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 font-bold">
                  {editError}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-200 mb-1.5">عنوان محتوا *</label>
                <input
                  type="text"
                  id="profileEditContentTitleInput"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-slate-200 mb-1.5">دسته‌بندی موضوعی</label>
                  <select
                    id="profileEditContentCategorySelect"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as Category)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  >
                    {SITE_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-200 mb-1.5">زمان مطالعه یا مدت ویدیو</label>
                  <input
                    type="text"
                    id="profileEditContentDurationInput"
                    value={editDuration}
                    onChange={(e) => setEditDuration(e.target.value)}
                    placeholder="مثلاً ۵ دقیقه مطالعه یا ۰۸:۳۰"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-200 mb-1.5 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-indigo-400" />
                  لینک اصلی منبع
                </label>
                <input
                  type="url"
                  id="profileEditContentUrlInput"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 font-mono dir-ltr text-left focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-200 mb-1.5">کپشن / توضیحات کامل</label>
                <textarea
                  id="profileEditContentDescInput"
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-y leading-relaxed"
                />
              </div>

              {editingItem.platform === 'article' && (
                <div>
                  <label className="block font-bold text-slate-200 mb-1.5">متن کامل مقاله</label>
                  <textarea
                    id="profileEditContentArticleInput"
                    rows={5}
                    value={editArticleContent}
                    onChange={(e) => setEditArticleContent(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-y leading-relaxed"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-slate-200 mb-1.5">نام کانال / منبع</label>
                  <input
                    type="text"
                    id="profileEditContentSourceNameInput"
                    value={editSourceName}
                    onChange={(e) => setEditSourceName(e.target.value)}
                    placeholder="نام منبع یا کانال"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-200 mb-1.5">آیدی منبع</label>
                  <input
                    type="text"
                    id="profileEditContentSourceHandleInput"
                    value={editSourceHandle}
                    onChange={(e) => setEditSourceHandle(e.target.value)}
                    placeholder="@channel"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 font-mono dir-ltr text-left focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-200 mb-1.5 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-indigo-400" />
                  برچسب‌ها (با ویرگول جدا کنید)
                </label>
                <input
                  type="text"
                  id="profileEditContentTagsInput"
                  value={editTagsText}
                  onChange={(e) => setEditTagsText(e.target.value)}
                  placeholder="هوش مصنوعی، برنامه‌نویسی، تکنولوژی"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>

              <ImageCDNUpload
                currentUrl={editThumbnail}
                onUrlChange={(newUrl) => setEditThumbnail(newUrl)}
                label="تصویر کاور محتوا"
                placeholder="https://..."
                folder="contents"
              />

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  id="btn-cancel-profile-edit"
                  disabled={isSavingEdit}
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  id="btn-save-profile-edit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow-lg shadow-indigo-600/30 transition cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );

  if (isFullPage) {
    return (
      <div className="w-full flex flex-col space-y-4 animate-in fade-in duration-200 pb-12" dir="rtl">
        {renderInnerContent()}
      </div>
    );
  }

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      {renderInnerContent()}
    </div>
  );
};

// Helper component for Aparat icon
const VideoIcon: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/>
  </svg>
);
