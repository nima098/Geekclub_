import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  ShieldCheck,
  Eye,
  FilePlus2,
  MessageSquare,
  RotateCcw,
  Save,
  Check,
  AlertTriangle,
  Search,
  ToggleLeft,
  ToggleRight,
  Lock,
  Unlock,
  Layers
} from 'lucide-react';
import {
  SiteAdminSettings,
  UserProfile,
  UserGroupId,
  UserGroupPermissions,
  UserGroupPermissionsConfig,
  DEFAULT_USER_GROUP_PERMISSIONS
} from '../../types/content';
import { getAdminHeaders } from '../../services/api';

interface AdminUserGroupsTabProps {
  siteSettings: SiteAdminSettings;
  onUpdateSiteSettings: (settings: SiteAdminSettings) => void;
  usersList: UserProfile[];
}

type BooleanPermissionKey = Exclude<
  keyof UserGroupPermissions,
  'dailySubmissionLimit' | 'dailyCommentLimit'
>;

type PermissionCategoryId = 'all' | 'discovery' | 'publishing' | 'communication';

interface PermissionDefinition {
  key: BooleanPermissionKey;
  category: Exclude<PermissionCategoryId, 'all'>;
  title: string;
  description: string;
}

const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: 'canViewFeed',
    category: 'discovery',
    title: 'مشاهده فید و صفحه اصلی',
    description: 'دسترسی به مشاهده فهرست مطالب منتشرشده در صفحه اصلی سایت'
  },
  {
    key: 'canReadFullArticles',
    category: 'discovery',
    title: 'مطالعه کامل مقالات و جزئیات',
    description: 'باز کردن پنجره مطالعه کامل مقالات و مشاهده متن و توضیحات کامل'
  },
  {
    key: 'canSearchAndFilter',
    category: 'discovery',
    title: 'جستجو و فیلتر پیشرفته',
    description: 'استفاده از نوار جستجو، فیلتر دسته‌بندی‌ها و مرتب‌سازی پلتفرم‌ها'
  },
  {
    key: 'canViewMediaEmbeds',
    category: 'discovery',
    title: 'پخش ویدیو و رسانه‌های جاسازی‌شده',
    description: 'مشاهده پلیر ویدیو، ریلز اینستاگرام و اسلایدهای چندرسانه‌ای'
  },
  {
    key: 'canViewUserProfiles',
    category: 'discovery',
    title: 'مشاهده پروفایل عمومی کاربران',
    description: 'باز کردن صفحه پروفایل نویسندگان و مشاهده امتیاز و مطالب آن‌ها'
  },
  {
    key: 'canUseRssFeed',
    category: 'discovery',
    title: 'دسترسی به فید خبرخوان RSS',
    description: 'مشاهده و کپی لینک فیدهای RSS دسته‌بندی‌های مختلف سایت'
  },
  {
    key: 'canSubmitContent',
    category: 'publishing',
    title: 'ارسال و اشتراک‌گذاری محتوای جدید',
    description: 'استفاده از فرم افزودن محتوا برای ثبت لینک یا مقاله جدید'
  },
  {
    key: 'autoApproveSubmissions',
    category: 'publishing',
    title: 'انتشار مستقیم بدون تایید ادمین',
    description: 'محتوای ارسالی بلافاصله بدون صف انتظار تایید مدیریت منتشر شود'
  },
  {
    key: 'canComment',
    category: 'publishing',
    title: 'ثبت دیدگاه و پاسخ زیر مطالب',
    description: 'امکان نوشتن نظر و مشارکت در بحث‌های زیر هر پست'
  },
  {
    key: 'canReact',
    category: 'publishing',
    title: 'ثبت واکنش (لایک و دیس‌لایک)',
    description: 'امکان پسندیدن یا عدم رضایت برای مطالب و دیدگاه‌ها'
  },
  {
    key: 'canBookmark',
    category: 'publishing',
    title: 'نشان‌کردن و ذخیره مطالب',
    description: 'افزودن مطالب به لیست نشان‌شده‌ها برای مطالعه بعدی'
  },
  {
    key: 'canShareLinks',
    category: 'publishing',
    title: 'کپی و اشتراک‌گذاری لینک اختصاصی',
    description: 'دسترسی به دکمه اشتراک‌گذاری و دریافت لینک کوتاه پست‌ها'
  },
  {
    key: 'canSendFeedback',
    category: 'communication',
    title: 'ارسال انتقادات، پیشنهادات و گزارش',
    description: 'ثبت پیام یا گزارش خطا از طریق فرم بازخورد به مدیریت'
  },
  {
    key: 'canSendProfileComments',
    category: 'communication',
    title: 'ثبت یادداشت در پروفایل کاربران',
    description: 'ارسال پیام یا دیدگاه در دفتر یادداشت پروفایل سایر اعضا'
  }
];

const CATEGORY_TABS: Array<{ id: PermissionCategoryId; label: string }> = [
  { id: 'all', label: 'همه دسترسی‌ها' },
  { id: 'discovery', label: 'مشاهده و کشف محتوا' },
  { id: 'publishing', label: 'انتشار و تعامل' },
  { id: 'communication', label: 'ارتباط و بازخورد' }
];

function normalizeGroupPermissions(
  raw?: Partial<UserGroupPermissionsConfig> | null
): UserGroupPermissionsConfig {
  const guestRaw: Partial<UserGroupPermissions> = raw?.guest || {};
  const memberRaw: Partial<UserGroupPermissions> = raw?.member || {};
  const clampLimit = (val: unknown, fallback: number) => {
    const n = typeof val === 'number' && Number.isFinite(val) ? Math.floor(val) : fallback;
    return Math.max(0, Math.min(1000, n));
  };

  return {
    guest: {
      ...DEFAULT_USER_GROUP_PERMISSIONS.guest,
      ...guestRaw,
      dailySubmissionLimit: clampLimit(
        guestRaw.dailySubmissionLimit,
        DEFAULT_USER_GROUP_PERMISSIONS.guest.dailySubmissionLimit
      ),
      dailyCommentLimit: clampLimit(
        guestRaw.dailyCommentLimit,
        DEFAULT_USER_GROUP_PERMISSIONS.guest.dailyCommentLimit
      )
    },
    member: {
      ...DEFAULT_USER_GROUP_PERMISSIONS.member,
      ...memberRaw,
      dailySubmissionLimit: clampLimit(
        memberRaw.dailySubmissionLimit,
        DEFAULT_USER_GROUP_PERMISSIONS.member.dailySubmissionLimit
      ),
      dailyCommentLimit: clampLimit(
        memberRaw.dailyCommentLimit,
        DEFAULT_USER_GROUP_PERMISSIONS.member.dailyCommentLimit
      )
    },
    updatedAt: raw?.updatedAt
  };
}

function countEnabledPermissions(perms: UserGroupPermissions): number {
  return PERMISSION_DEFINITIONS.filter((def) => Boolean(perms[def.key])).length;
}

export const AdminUserGroupsTab: React.FC<AdminUserGroupsTabProps> = ({
  siteSettings,
  onUpdateSiteSettings,
  usersList
}) => {
  const savedConfig = useMemo(
    () => normalizeGroupPermissions(siteSettings.userGroupPermissions),
    [siteSettings.userGroupPermissions]
  );

  const [draft, setDraft] = useState<UserGroupPermissionsConfig>(savedConfig);
  const [selectedGroup, setSelectedGroup] = useState<UserGroupId>('guest');
  const [viewMode, setViewMode] = useState<'group' | 'matrix'>('group');
  const [categoryFilter, setCategoryFilter] = useState<PermissionCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDraft(savedConfig);
  }, [savedConfig]);

  const hasUnsavedChanges = useMemo(() => {
    const stripMeta = (cfg: UserGroupPermissionsConfig) => ({
      guest: cfg.guest,
      member: cfg.member
    });
    return JSON.stringify(stripMeta(draft)) !== JSON.stringify(stripMeta(savedConfig));
  }, [draft, savedConfig]);

  const memberUsersCount = useMemo(
    () => usersList.filter((u) => !u.isArchived && !u.isAdmin).length,
    [usersList]
  );

  const adminUsersCount = useMemo(
    () => usersList.filter((u) => !u.isArchived && u.isAdmin).length,
    [usersList]
  );

  const filteredDefinitions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PERMISSION_DEFINITIONS.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [categoryFilter, searchQuery]);

  const togglePermission = (group: UserGroupId, key: BooleanPermissionKey) => {
    setDraft((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [key]: !prev[group][key]
      }
    }));
  };

  const updateLimit = (
    group: UserGroupId,
    field: 'dailySubmissionLimit' | 'dailyCommentLimit',
    value: number
  ) => {
    const safeVal = Number.isFinite(value) ? Math.max(0, Math.min(1000, Math.floor(value))) : 0;
    setDraft((prev) => ({
      ...prev,
      [group]: {
        ...prev[group],
        [field]: safeVal
      }
    }));
  };

  const applyPreset = (group: UserGroupId, preset: 'read_only' | 'standard' | 'full') => {
    if (preset === 'read_only') {
      setDraft((prev) => ({
        ...prev,
        [group]: {
          canViewFeed: true,
          canReadFullArticles: true,
          canSearchAndFilter: true,
          canViewMediaEmbeds: true,
          canViewUserProfiles: false,
          canUseRssFeed: false,
          canSubmitContent: false,
          autoApproveSubmissions: false,
          canComment: false,
          canReact: false,
          canBookmark: false,
          canShareLinks: true,
          canSendFeedback: true,
          canSendProfileComments: false,
          dailySubmissionLimit: 0,
          dailyCommentLimit: 0
        }
      }));
    } else if (preset === 'standard') {
      setDraft((prev) => ({
        ...prev,
        [group]: {
          ...DEFAULT_USER_GROUP_PERMISSIONS[group]
        }
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        [group]: {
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
      }));
    }
  };

  const handleResetDefaults = () => {
    setDraft(normalizeGroupPermissions(DEFAULT_USER_GROUP_PERMISSIONS));
    setSaveMessage({
      ok: true,
      text: 'مقادیر پیش‌فرض در پیش‌نویس اعمال شد. برای ثبت نهایی، دکمه ذخیره تنظیمات را بزنید.'
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveMessage(null);
    const payloadConfig: UserGroupPermissionsConfig = {
      ...normalizeGroupPermissions(draft),
      updatedAt: new Date().toISOString()
    };

    const nextSettings: SiteAdminSettings = {
      ...siteSettings,
      userGroupPermissions: payloadConfig
    };

    onUpdateSiteSettings(nextSettings);

    try {
      const res = await fetch('/api/site-settings', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify({ userGroupPermissions: payloadConfig })
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setSaveMessage({
          ok: false,
          text:
            errBody.error ||
            `تغییرات در مرورگر اعمال شد اما ذخیره روی سرور با خطا (کد ${res.status}) مواجه شد.`
        });
      } else {
        const savedJson = await res.json().catch(() => null);
        if (savedJson?.data && typeof savedJson.data === 'object') {
          onUpdateSiteSettings({
            ...nextSettings,
            ...savedJson.data,
            userGroupPermissions: payloadConfig
          });
        }
        setSaveMessage({
          ok: true,
          text: 'تنظیمات دسترسی گروه کاربران مهمان و عضو با موفقیت ذخیره شد.'
        });
      }
    } catch {
      setSaveMessage({
        ok: false,
        text: 'خطا در ارتباط با سرور هنگام ذخیره تنظیمات دسترسی گروه‌ها.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const activeGroupPerms = draft[selectedGroup];
  const guestEnabledCount = countEnabledPermissions(draft.guest);
  const memberEnabledCount = countEnabledPermissions(draft.member);
  const totalPermsCount = PERMISSION_DEFINITIONS.length;

  return (
    <div id="admin-user-groups-panel" className="space-y-5 w-full">
      {/* Header & Save Bar */}
      <div className="gc-admin-card p-4 sm:p-5 rounded-2xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h4 className="text-sm sm:text-base font-bold gc-admin-text">
              گروه‌بندی کاربران و مدیریت دسترسی‌ها
            </h4>
            <p className="text-xs gc-admin-muted leading-relaxed">
              سطح دسترسی، اختیارات انتشار، تعاملات و محدودیت‌های روزانه را برای گروه کاربران مهمان و گروه کاربران عضو تنظیم کنید.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto justify-end shrink-0">
          <button
            type="button"
            id="btn-reset-group-permissions"
            onClick={handleResetDefaults}
            disabled={isSaving}
            className="gc-admin-subtle-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازگردانی به پیش‌فرض</span>
          </button>

          <button
            type="button"
            id="btn-save-group-permissions"
            onClick={handleSave}
            disabled={isSaving}
            className="gc-admin-primary-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isSaving ? (
              <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>
              {isSaving
                ? 'در حال ذخیره...'
                : hasUnsavedChanges
                ? 'ذخیره تغییرات دسترسی'
                : 'ذخیره تنظیمات دسترسی'}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {saveMessage && (
        <div
          className={`gc-admin-notice p-3.5 rounded-2xl flex items-center justify-between gap-3 text-xs ${
            saveMessage.ok ? 'gc-admin-text' : 'text-rose-500'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {saveMessage.ok ? (
              <Check className="w-4 h-4 gc-admin-accent-text shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            )}
            <span className="font-semibold">{saveMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveMessage(null)}
            className="gc-admin-muted hover:gc-admin-text text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {/* Two User Groups Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Guest Group Card */}
        <div
          className={`gc-admin-card p-4 rounded-2xl transition border ${
            viewMode === 'group' && selectedGroup === 'guest'
              ? 'ring-2 ring-[#0077d9]/50'
              : ''
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="gc-admin-inset p-2.5 rounded-xl shrink-0">
                <UserX className="w-5 h-5 gc-admin-muted" />
              </div>
              <div className="space-y-1">
                <h5 className="text-sm font-bold gc-admin-text">
                  گروه کاربران مهمان
                </h5>
                <p className="text-xs gc-admin-muted">
                  بازدیدکنندگان بدون ورود به حساب کاربری
                </p>
                <div className="flex items-center gap-2 text-xs gc-admin-muted pt-1 tabular-nums flex-wrap">
                  <span className="gc-admin-text font-semibold">
                    {guestEnabledCount} از {totalPermsCount} دسترسی فعال
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    سقف ارسال روزانه:{' '}
                    {draft.guest.dailySubmissionLimit === 0
                      ? 'نامحدود'
                      : `${draft.guest.dailySubmissionLimit} مورد`}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              id="btn-select-group-guest"
              onClick={() => {
                setViewMode('group');
                setSelectedGroup('guest');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                viewMode === 'group' && selectedGroup === 'guest'
                  ? 'gc-admin-primary-btn'
                  : 'gc-admin-subtle-btn'
              }`}
            >
              {viewMode === 'group' && selectedGroup === 'guest' ? 'در حال ویرایش' : 'تنظیم دسترسی'}
            </button>
          </div>

          <div className="mt-3 pt-3 border-t gc-admin-divider flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] gc-admin-muted">الگوی سریع:</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => applyPreset('guest', 'read_only')}
                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                فقط مشاهده
              </button>
              <button
                type="button"
                onClick={() => applyPreset('guest', 'standard')}
                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                استاندارد مهمان
              </button>
            </div>
          </div>
        </div>

        {/* Member Group Card */}
        <div
          className={`gc-admin-card p-4 rounded-2xl transition border ${
            viewMode === 'group' && selectedGroup === 'member'
              ? 'ring-2 ring-[#0077d9]/50'
              : ''
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h5 className="text-sm font-bold gc-admin-text">
                  گروه کاربران عضو
                </h5>
                <p className="text-xs gc-admin-muted">
                  کاربران ثبت‌نام‌شده با حساب کاربری معتبر
                </p>
                <div className="flex items-center gap-2 text-xs gc-admin-muted pt-1 tabular-nums flex-wrap">
                  <span className="gc-admin-text font-semibold">
                    {memberEnabledCount} از {totalPermsCount} دسترسی فعال
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{memberUsersCount} عضو عادی</span>
                  <span aria-hidden="true">·</span>
                  <span>{adminUsersCount} مدیر</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              id="btn-select-group-member"
              onClick={() => {
                setViewMode('group');
                setSelectedGroup('member');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                viewMode === 'group' && selectedGroup === 'member'
                  ? 'gc-admin-primary-btn'
                  : 'gc-admin-subtle-btn'
              }`}
            >
              {viewMode === 'group' && selectedGroup === 'member' ? 'در حال ویرایش' : 'تنظیم دسترسی'}
            </button>
          </div>

          <div className="mt-3 pt-3 border-t gc-admin-divider flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] gc-admin-muted">الگوی سریع:</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => applyPreset('member', 'standard')}
                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                استاندارد عضو
              </button>
              <button
                type="button"
                onClick={() => applyPreset('member', 'full')}
                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                دسترسی کامل
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* View Switcher & Filters Toolbar */}
      <div className="gc-admin-toolbar flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 p-3.5 rounded-2xl">
        <div className="flex items-center gap-2 flex-wrap">
          {/* View Mode Segmented Control */}
          <div className="gc-admin-inset p-1 rounded-xl flex items-center gap-1">
            <button
              type="button"
              id="btn-group-view-single"
              onClick={() => setViewMode('group')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                viewMode === 'group' ? 'gc-admin-primary-btn' : 'gc-admin-muted hover:gc-admin-text'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>تنظیمات گروه انتخابی</span>
            </button>
            <button
              type="button"
              id="btn-group-view-matrix"
              onClick={() => setViewMode('matrix')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                viewMode === 'matrix' ? 'gc-admin-primary-btn' : 'gc-admin-muted hover:gc-admin-text'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>جدول مقایسه مهمان و عضو</span>
            </button>
          </div>

          {/* Category Filter Buttons */}
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  categoryFilter === cat.id
                    ? 'gc-admin-badge-accent font-bold'
                    : 'gc-admin-subtle-btn'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search Permissions */}
        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 absolute right-3 top-3 gc-admin-muted" />
          <input
            type="text"
            id="groupPermissionSearch"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجوی نام دسترسی..."
            className="gc-admin-input w-full pr-8 pl-3 py-2 rounded-xl border text-xs focus:outline-none"
          />
        </div>
      </div>

      {/* Mode 1: Single Group Detailed View */}
      {viewMode === 'group' && (
        <div className="space-y-4">
          {/* Active Group Selector Bar */}
          <div className="gc-admin-card p-3.5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {selectedGroup === 'guest' ? (
                <UserX className="w-4 h-4 gc-admin-muted shrink-0" />
              ) : (
                <UserCheck className="w-4 h-4 gc-admin-accent-text shrink-0" />
              )}
              <span className="text-xs sm:text-sm font-bold gc-admin-text">
                {selectedGroup === 'guest'
                  ? 'در حال تنظیم دسترسی‌های گروه کاربران مهمان'
                  : 'در حال تنظیم دسترسی‌های گروه کاربران عضو'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedGroup('guest')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                  selectedGroup === 'guest' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                }`}
              >
                کاربران مهمان ({guestEnabledCount})
              </button>
              <button
                type="button"
                onClick={() => setSelectedGroup('member')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                  selectedGroup === 'member' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                }`}
              >
                کاربران عضو ({memberEnabledCount})
              </button>
            </div>
          </div>

          {/* Permissions List */}
          {filteredDefinitions.length === 0 ? (
            <div className="gc-admin-card text-center py-10 gc-admin-muted rounded-2xl text-xs font-medium">
              هیچ دسترسی‌ای با عبارت جستجو‌شده یافت نشد.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredDefinitions.map((perm) => {
                const isEnabled = Boolean(activeGroupPerms[perm.key]);
                return (
                  <div
                    key={perm.key}
                    className="gc-admin-card p-4 rounded-2xl flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold gc-admin-text">
                          {perm.title}
                        </span>
                      </div>
                      <p className="text-[11px] gc-admin-muted leading-relaxed">
                        {perm.description}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] pt-0.5">
                        {isEnabled ? (
                          <span className="gc-admin-accent-text font-semibold flex items-center gap-1">
                            <Unlock className="w-3 h-3" />
                            مجاز برای این گروه
                          </span>
                        ) : (
                          <span className="gc-admin-muted font-semibold flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            محدود شده
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      id={`toggle-${selectedGroup}-${perm.key}`}
                      aria-pressed={isEnabled}
                      onClick={() => togglePermission(selectedGroup, perm.key)}
                      className={`p-1 rounded-xl transition cursor-pointer shrink-0 ${
                        isEnabled ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'
                      }`}
                      title={isEnabled ? 'غیرفعال کردن این دسترسی' : 'فعال کردن این دسترسی'}
                    >
                      {isEnabled ? (
                        <ToggleRight className="w-9 h-9" />
                      ) : (
                        <ToggleLeft className="w-9 h-9" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Numeric Rate Limits & Quotas Section */}
          <div className="gc-admin-card p-4 sm:p-5 rounded-2xl space-y-4">
            <div className="flex items-center gap-2.5 border-b gc-admin-divider pb-3">
              <FilePlus2 className="w-4 h-4 gc-admin-accent-text shrink-0" />
              <div>
                <h5 className="text-xs sm:text-sm font-bold gc-admin-text">
                  سقف فعالیت روزانه ({selectedGroup === 'guest' ? 'گروه مهمان' : 'گروه عضو'})
                </h5>
                <p className="text-[11px] gc-admin-muted">
                  مقدار ۰ به معنای عدم اعمال محدودیت عددی روزانه (نامحدود) است.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`limit-sub-${selectedGroup}`}
                    className="text-xs font-bold gc-admin-text flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5 gc-admin-muted" />
                    <span>سقف ارسال محتوا در روز</span>
                  </label>
                  <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums">
                    {activeGroupPerms.dailySubmissionLimit === 0
                      ? 'نامحدود'
                      : `${activeGroupPerms.dailySubmissionLimit} پست`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id={`limit-sub-${selectedGroup}`}
                    type="number"
                    min={0}
                    max={1000}
                    value={activeGroupPerms.dailySubmissionLimit}
                    onChange={(e) =>
                      updateLimit(
                        selectedGroup,
                        'dailySubmissionLimit',
                        parseInt(e.target.value || '0', 10)
                      )
                    }
                    className="gc-admin-input w-full px-3 py-2 rounded-xl border text-xs font-mono tabular-nums dir-ltr focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => updateLimit(selectedGroup, 'dailySubmissionLimit', 0)}
                    className="gc-admin-subtle-btn px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    نامحدود
                  </button>
                </div>
              </div>

              <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`limit-comm-${selectedGroup}`}
                    className="text-xs font-bold gc-admin-text flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5 gc-admin-muted" />
                    <span>سقف ثبت دیدگاه در روز</span>
                  </label>
                  <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums">
                    {activeGroupPerms.dailyCommentLimit === 0
                      ? 'نامحدود'
                      : `${activeGroupPerms.dailyCommentLimit} دیدگاه`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id={`limit-comm-${selectedGroup}`}
                    type="number"
                    min={0}
                    max={1000}
                    value={activeGroupPerms.dailyCommentLimit}
                    onChange={(e) =>
                      updateLimit(
                        selectedGroup,
                        'dailyCommentLimit',
                        parseInt(e.target.value || '0', 10)
                      )
                    }
                    className="gc-admin-input w-full px-3 py-2 rounded-xl border text-xs font-mono tabular-nums dir-ltr focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => updateLimit(selectedGroup, 'dailyCommentLimit', 0)}
                    className="gc-admin-subtle-btn px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    نامحدود
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: Side-by-Side Comparison Matrix */}
      {viewMode === 'matrix' && (
        <div className="gc-admin-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b gc-admin-divider gc-admin-inset">
                  <th className="py-3 px-4 text-xs font-bold gc-admin-text">
                    قابلیت / سطح دسترسی
                  </th>
                  <th className="py-3 px-4 text-xs font-bold gc-admin-text text-center whitespace-nowrap w-40">
                    کاربران مهمان ({guestEnabledCount}/{totalPermsCount})
                  </th>
                  <th className="py-3 px-4 text-xs font-bold gc-admin-text text-center whitespace-nowrap w-40">
                    کاربران عضو ({memberEnabledCount}/{totalPermsCount})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y gc-admin-divider">
                {filteredDefinitions.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-xs gc-admin-muted">
                      هیچ دسترسی‌ای با عبارت جستجو‌شده یافت نشد.
                    </td>
                  </tr>
                ) : (
                  filteredDefinitions.map((perm) => {
                    const guestAllowed = Boolean(draft.guest[perm.key]);
                    const memberAllowed = Boolean(draft.member[perm.key]);
                    return (
                      <tr key={perm.key} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition">
                        <td className="py-3 px-4">
                          <div className="text-xs font-bold gc-admin-text">{perm.title}</div>
                          <div className="text-[11px] gc-admin-muted mt-0.5">{perm.description}</div>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => togglePermission('guest', perm.key)}
                            aria-pressed={guestAllowed}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                              guestAllowed ? 'gc-admin-badge-accent' : 'gc-admin-subtle-btn'
                            }`}
                          >
                            {guestAllowed ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>مجاز</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                <span>مسدود</span>
                              </>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => togglePermission('member', perm.key)}
                            aria-pressed={memberAllowed}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                              memberAllowed ? 'gc-admin-badge-accent' : 'gc-admin-subtle-btn'
                            }`}
                          >
                            {memberAllowed ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>مجاز</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" />
                                <span>مسدود</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
                {/* Daily Quotas Matrix Rows */}
                <tr className="gc-admin-inset">
                  <td className="py-3 px-4">
                    <div className="text-xs font-bold gc-admin-text">سقف ارسال محتوا در روز</div>
                    <div className="text-[11px] gc-admin-muted mt-0.5">مقدار ۰ به معنای نامحدود است</div>
                  </td>
                  <td className="py-3 px-4 text-center">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={draft.guest.dailySubmissionLimit}
                      onChange={(e) =>
                        updateLimit('guest', 'dailySubmissionLimit', parseInt(e.target.value || '0', 10))
                      }
                      className="gc-admin-input w-24 px-2.5 py-1.5 rounded-xl border text-xs font-mono tabular-nums text-center dir-ltr focus:outline-none"
                    />
                  </td>
                  <td className="py-3 px-4 text-center">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={draft.member.dailySubmissionLimit}
                      onChange={(e) =>
                        updateLimit('member', 'dailySubmissionLimit', parseInt(e.target.value || '0', 10))
                      }
                      className="gc-admin-input w-24 px-2.5 py-1.5 rounded-xl border text-xs font-mono tabular-nums text-center dir-ltr focus:outline-none"
                    />
                  </td>
                </tr>
                <tr className="gc-admin-inset">
                  <td className="py-3 px-4">
                    <div className="text-xs font-bold gc-admin-text">سقف ثبت دیدگاه در روز</div>
                    <div className="text-[11px] gc-admin-muted mt-0.5">مقدار ۰ به معنای نامحدود است</div>
                  </td>
                  <td className="py-3 px-4 text-center">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={draft.guest.dailyCommentLimit}
                      onChange={(e) =>
                        updateLimit('guest', 'dailyCommentLimit', parseInt(e.target.value || '0', 10))
                      }
                      className="gc-admin-input w-24 px-2.5 py-1.5 rounded-xl border text-xs font-mono tabular-nums text-center dir-ltr focus:outline-none"
                    />
                  </td>
                  <td className="py-3 px-4 text-center">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={draft.member.dailyCommentLimit}
                      onChange={(e) =>
                        updateLimit('member', 'dailyCommentLimit', parseInt(e.target.value || '0', 10))
                      }
                      className="gc-admin-input w-24 px-2.5 py-1.5 rounded-xl border text-xs font-mono tabular-nums text-center dir-ltr focus:outline-none"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
