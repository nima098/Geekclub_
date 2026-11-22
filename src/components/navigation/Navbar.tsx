import React, { useState, useRef, useEffect } from 'react';
import { 
  PlusCircle, 
  MessageSquarePlus,
  Sun,
  Moon,
  Rss
} from 'lucide-react';
import { UserProfile } from '../../types/content';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { handleImageError, FALLBACK_IMAGES } from '../../utils/imageHelper';

interface NavbarProps {
  user: UserProfile | null;
  onOpenAddModal: () => void;
  onStartGoogleLogin: () => void;
  isLoggingIn?: boolean;
  onOpenProfileModal: (tab?: 'settings' | 'my_contents' | 'inbox' | 'guestbook') => void;
  onOpenFeedbackModal: () => void;
  onOpenAdminModal: () => void;
  onOpenRSSModal?: () => void;
  onLogout: () => void;
  savedCount: number;
  unreadInboxCount: number;
  onToggleSavedOnly: () => void;
  showSavedOnly: boolean;
  totalItemsCount: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onGoHome?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  onOpenAddModal,
  onStartGoogleLogin,
  isLoggingIn = false,
  onOpenProfileModal,
  onOpenFeedbackModal,
  onOpenAdminModal,
  onOpenRSSModal,
  onLogout,
  savedCount,
  unreadInboxCount,
  onToggleSavedOnly,
  showSavedOnly,
  totalItemsCount,
  theme,
  onToggleTheme,
  onGoHome
}) => {
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowProfileMenu(false);
      }
    };

    if (showProfileMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showProfileMenu]);

  return (
    <header className="gc-site-header sticky top-0 z-30 w-full max-w-full overflow-x-clip bg-slate-900/95 backdrop-blur-xl border-b border-slate-800/80 shadow-md shadow-slate-950/20">
      <div className="gc-site-header-inner max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 h-16 sm:h-18 flex items-center justify-between gap-1.5 sm:gap-4 w-full min-w-0">
        {/* Brand & Wordmark Zone */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 min-w-0">
          <a 
            href="/"
            className="flex items-center gap-3 cursor-pointer group no-underline text-inherit" 
            onClick={(e) => {
              e.preventDefault();
              if (onGoHome) {
                onGoHome();
              } else {
                window.history.pushState({}, '', '/');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            title="صفحه اصلی گیک کلاب"
          >
            <div className="site-brand-icon-wrap w-8.5 h-8.5 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-white p-0.5 flex items-center justify-center shadow-lg shadow-slate-950/20 ring-1 ring-slate-200/80 group-hover:scale-105 transition-transform duration-200 shrink-0 overflow-hidden">
              <img
                src="/site-icon.png"
                alt="گیک کلاب"
                className="site-brand-icon-img w-full h-full object-contain rounded-lg sm:rounded-xl"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="gc-brand-wordmark text-sm sm:text-xl font-black text-slate-100 tracking-tight whitespace-nowrap hover:text-[#0077d9] transition-colors">
                گیک کلاب
              </span>
            </div>
          </a>

        </div>

        {/* Action Controls & User Account Zone */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 min-w-0">
          {/* Theme Mode Toggle Button (Sun / Moon) - Moved to Right Side */}
          <button
            onClick={onToggleTheme}
            className="gc-navbar-action-btn p-2 sm:p-2.5 rounded-xl bg-slate-800/80 shrink-0 hover:bg-slate-750 text-slate-300 hover:text-amber-400 border border-slate-700/60 transition cursor-pointer flex items-center justify-center group order-first"
            title={theme === 'dark' ? 'تغییر به حالت روشن (Light Mode)' : 'تغییر به حالت تاریک (Dark Mode)'}
            aria-label="تغییر پوسته"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400 transition-transform duration-300 group-hover:rotate-45" />
            ) : (
              <Moon className="w-4 h-4 text-slate-300 transition-transform duration-300 group-hover:-rotate-12" />
            )}
          </button>

          {/* Feedback & Suggestions Button */}
          {user && (
            <button
              onClick={onOpenFeedbackModal}
              className="gc-navbar-action-btn p-2 sm:px-3 sm:py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 text-slate-300 hover:text-sky-300 border border-slate-700/60 font-medium text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0"
              title="ثبت انتقادات و پیشنهادات"
            >
              <MessageSquarePlus className="w-4 h-4 text-[#0077d9]" />
              <span className="hidden lg:inline">انتقادات و پیشنهادات</span>
            </button>
          )}

          {/* RSS Feed Button - Admin Only */}
          {Boolean(user?.isAdmin || user?.email?.toLowerCase() === '3dsaz1990@gmail.com') && (
            <button
              onClick={onOpenRSSModal}
              className="gc-navbar-action-btn p-2 sm:px-3 sm:py-2 rounded-xl bg-slate-800/80 hover:bg-slate-750 text-slate-300 hover:text-amber-400 border border-slate-700/60 font-medium text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0"
              title="فید خبرخوان RSS سایت"
            >
              <Rss className="w-4 h-4 text-amber-400" />
              <span className="hidden xl:inline">فید RSS</span>
            </button>
          )}

          {/* Primary Material Add Content Button */}
          <button
            onClick={onOpenAddModal}
            className="gc-navbar-primary-btn px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#0077d9] hover:bg-[#0066bd] active:scale-95 text-white font-bold text-xs sm:text-sm flex items-center gap-1 sm:gap-1.5 shadow-lg shadow-[#0077d9]/30 transition-all cursor-pointer shrink-0"
          >
            <PlusCircle className="w-4 h-4 text-white fill-none" />
            <span className="whitespace-nowrap text-white">اشتراک محتوا</span>
          </button>

          {/* Google Auth / User Profile */}
          {user ? (
            <div className="relative" ref={profileMenuRef}>
              <button
                onClick={() => setShowProfileMenu(!showProfileMenu)}
                className="flex items-center gap-2 p-1.5 pr-2.5 rounded-2xl bg-slate-800/90 hover:bg-slate-750 border border-slate-700/80 transition cursor-pointer text-right"
              >
                <div className="hidden lg:block text-right">
                  <div className="text-xs font-bold text-slate-100 truncate max-w-[100px]">
                    {user.displayName}
                  </div>
                </div>
                <div className="relative">
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    className="w-8 h-8 rounded-xl object-cover ring-2 ring-indigo-500/60 shadow-sm"
                    onError={(e) => handleImageError(e, FALLBACK_IMAGES.avatar)}
                  />
                  {unreadInboxCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-1 rounded-full bg-slate-800/90 border border-slate-700/60 text-slate-200 text-[9px] font-bold flex items-center justify-center ring-2 ring-slate-900">
                      {unreadInboxCount}
                    </span>
                  )}
                </div>
              </button>

              {/* Profile Dropdown */}
              {showProfileMenu && (
                <div className="gc-user-menu-dropdown absolute left-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl shadow-2xl py-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="gc-user-menu-header px-4 py-3 space-y-1">
                    <p className="gc-user-menu-muted text-[11px] font-medium">نمایه کاربری گیک کلاب</p>
                    <p className="gc-user-menu-title text-sm font-bold truncate">{user.displayName}</p>
                    <div className="flex items-center justify-between text-xs">
                      <span className="gc-user-menu-muted font-mono dir-ltr">@{user.username || 'user'}</span>
                      {user.hideEmail ? (
                        <span className="gc-user-menu-chip text-[10px] px-1.5 py-0.5 rounded font-medium">
                          ایمیل مخفی
                        </span>
                      ) : (
                        <span className="gc-user-menu-muted text-[10px] font-mono dir-ltr truncate max-w-[130px]">
                          {user.email}
                        </span>
                      )}
                    </div>
                  </div>
                  
                  <div className="p-2 space-y-1">
                    {/* 1. Edit Profile / User Settings */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenProfileModal('settings');
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>ویرایش نمایه و اطلاعات کاربری</span>
                    </button>

                    {/* 2. Inbox & Notifications */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenProfileModal('inbox');
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>صندوق پیام‌ها و اعلانات</span>
                      {unreadInboxCount > 0 && (
                        <span className="gc-user-menu-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                          {unreadInboxCount} جدید
                        </span>
                      )}
                    </button>

                    {/* 3. My Submitted Content */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenProfileModal('my_contents');
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>محتواهای ارسالی من</span>
                    </button>

                    {/* 4. Guestbook & Comments */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenProfileModal('guestbook');
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>دفترچه یادبود و نظرات</span>
                    </button>

                    {/* 5. Bookmarked / Saved Items */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onToggleSavedOnly();
                      }}
                      className={`gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer ${
                        showSavedOnly ? 'gc-user-menu-item-active font-bold' : ''
                      }`}
                    >
                      <span>مطالب نشان‌شده / ذخیره‌شده</span>
                      {savedCount > 0 && (
                        <span className="gc-user-menu-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                          {savedCount} مورد
                        </span>
                      )}
                    </button>

                    {/* 6. Feedback & Suggestions */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onOpenFeedbackModal();
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>ثبت انتقادات و پیشنهادات</span>
                    </button>

                    {/* 7. Theme Toggle */}
                    <button
                      onClick={() => {
                        onToggleTheme();
                      }}
                      className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                    >
                      <span>تغییر پوسته سایت (حالت {theme === 'dark' ? 'روشن' : 'تاریک'})</span>
                    </button>

                    {/* 8. PWA Install Button inside menu */}
                    <PWAInstallButton />

                    {/* 9. RSS Feed Modal (Admin Only) */}
                    {Boolean(user.isAdmin || user.email?.toLowerCase() === '3dsaz1990@gmail.com') && onOpenRSSModal && (
                      <button
                        onClick={() => {
                          setShowProfileMenu(false);
                          onOpenRSSModal();
                        }}
                        className="gc-user-menu-item w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer"
                      >
                        <span>فید خبرخوان RSS (ویژه مدیران)</span>
                      </button>
                    )}

                    {/* 10. Admin Panel (Admin Only) */}
                    {Boolean(user.isAdmin || user.email?.toLowerCase() === '3dsaz1990@gmail.com') && (
                      <button
                        onClick={() => {
                          setShowProfileMenu(false);
                          onOpenAdminModal();
                        }}
                        className="gc-user-menu-item gc-user-menu-item-primary w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition cursor-pointer font-bold"
                      >
                        <span>پنل مدیریت کل سایت</span>
                      </button>
                    )}

                    {/* 11. Sign Out */}
                    <button
                      onClick={() => {
                        setShowProfileMenu(false);
                        onLogout();
                      }}
                      className="gc-user-menu-item gc-user-menu-item-secondary w-full text-right px-3 py-2 text-xs rounded-xl flex items-center justify-between transition mt-1 cursor-pointer"
                    >
                      <span>خروج از حساب کاربری</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onStartGoogleLogin}
              disabled={isLoggingIn}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 active:scale-95 disabled:opacity-75 text-slate-900 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-md transition-all cursor-pointer"
            >
              {isLoggingIn ? (
                <>
                  <div className="w-4 h-4 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin shrink-0" />
                  <span>در حال اتصال به گوگل...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span className="whitespace-nowrap">ورود با گوگل</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

