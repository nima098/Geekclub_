import React, { useState, useEffect } from 'react';
import {
  Rss,
  Plus,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Zap,
  ToggleRight,
  ToggleLeft,
  ExternalLink,
  Trash2
} from 'lucide-react';
import {
  AutoFeedSource,
  AutoFeedSourceType,
  AutoFeedQueueStatus,
  Platform
} from '../../types/content';
import { api } from '../../services/api';

interface AutoFeedSectionProps {
  pendingCount: number;
  onOpenPendingQueue: () => void;
  onRefreshContents: () => void;
}

export const AutoFeedSection: React.FC<AutoFeedSectionProps> = ({
  pendingCount,
  onOpenPendingQueue,
  onRefreshContents
}) => {
  const [autoFeedSources, setAutoFeedSources] = useState<AutoFeedSource[]>([]);
  const [autoFeedQueueStatus, setAutoFeedQueueStatus] = useState<AutoFeedQueueStatus>({
    isRunning: false,
    activeSourceId: null,
    queuedSourceIds: [],
    intervalHours: 24,
    lastSchedulerTickAt: null
  });
  const [isLoadingAutoFeeds, setIsLoadingAutoFeeds] = useState(false);
  const [autoFeedUrlInput, setAutoFeedUrlInput] = useState('');
  const [autoFeedTypeInput, setAutoFeedTypeInput] = useState<AutoFeedSourceType>('auto');
  const [autoFeedApprovalStatusInput, setAutoFeedApprovalStatusInput] = useState<'pending' | 'approved'>('pending');
  const [isAddingAutoFeed, setIsAddingAutoFeed] = useState(false);
  const [autoFeedActionLoadingId, setAutoFeedActionLoadingId] = useState<string | null>(null);
  const [isRunningAllAutoFeeds, setIsRunningAllAutoFeeds] = useState(false);
  const [autoFeedError, setAutoFeedError] = useState<string | null>(null);
  const [autoFeedNotice, setAutoFeedNotice] = useState<string | null>(null);

  const fetchAutoFeeds = async (silent = false) => {
    if (!silent) setIsLoadingAutoFeeds(true);
    try {
      const res = await api.getAutoFeedSources();
      if (res.success) {
        const wasRunning = autoFeedQueueStatus.isRunning;
        setAutoFeedSources(res.sources);
        setAutoFeedQueueStatus(res.queueStatus);
        if (wasRunning && !res.queueStatus.isRunning) {
          onRefreshContents();
        }
      } else if (!silent && res.message) {
        setAutoFeedError(res.message);
      }
    } catch (err: any) {
      if (!silent) setAutoFeedError(err?.message || 'خطا در دریافت لیست منابع فیدخوان خودکار');
    } finally {
      if (!silent) setIsLoadingAutoFeeds(false);
    }
  };

  useEffect(() => {
    fetchAutoFeeds();
  }, []);

  const hasActiveSourceWork =
    autoFeedQueueStatus.isRunning ||
    autoFeedSources.some((s) => s.lastStatus === 'running' || s.lastStatus === 'queued');

  useEffect(() => {
    if (!hasActiveSourceWork) return;
    const timer = setInterval(() => {
      fetchAutoFeeds(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [hasActiveSourceWork]);

  const handleAddAutoFeedSource = async () => {
    const trimmed = autoFeedUrlInput.trim();
    if (!trimmed) {
      setAutoFeedError('لطفاً آدرس یا شناسه منبع را وارد کنید.');
      return;
    }
    setIsAddingAutoFeed(true);
    setAutoFeedError(null);
    setAutoFeedNotice(null);
    try {
      const res = await api.addAutoFeedSource({
        url: trimmed,
        sourceType: autoFeedTypeInput,
        approvalStatus: autoFeedApprovalStatusInput
      });
      if (!res.success || !res.source) {
        setAutoFeedError(res.message || 'امکان ثبت منبع در فیدخوان خودکار وجود نداشت.');
        return;
      }
      setAutoFeedUrlInput('');
      setAutoFeedNotice(res.message || 'منبع با موفقیت در فیدخوان خودکار ثبت شد.');
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
      await fetchAutoFeeds(true);
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در ثبت منبع');
    } finally {
      setIsAddingAutoFeed(false);
    }
  };

  const handleToggleAutoFeedSource = async (src: AutoFeedSource) => {
    setAutoFeedActionLoadingId(src.id);
    setAutoFeedError(null);
    try {
      const res = await api.toggleAutoFeedSource(src.id, !src.enabled);
      if (!res.success) {
        setAutoFeedError(res.message || 'خطا در تغییر وضعیت منبع');
        return;
      }
      if (res.source) {
        setAutoFeedSources((prev) => prev.map((item) => (item.id === src.id ? res.source! : item)));
      }
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در تغییر وضعیت منبع');
    } finally {
      setAutoFeedActionLoadingId(null);
    }
  };

  const handleChangeAutoFeedApprovalStatus = async (
    src: AutoFeedSource,
    nextApprovalStatus: 'pending' | 'approved'
  ) => {
    setAutoFeedActionLoadingId(src.id);
    setAutoFeedError(null);
    setAutoFeedNotice(null);
    try {
      const res = await api.updateAutoFeedSource(src.id, { approvalStatus: nextApprovalStatus });
      if (!res.success) {
        setAutoFeedError(res.message || 'خطا در تغییر وضعیت انتشار منبع');
        return;
      }
      if (res.source) {
        setAutoFeedSources((prev) => prev.map((item) => (item.id === src.id ? res.source! : item)));
      }
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
      setAutoFeedNotice(
        `وضعیت انتشار پست‌های جدید منبع «${src.sourceName || src.url}» به «${
          nextApprovalStatus === 'approved' ? 'تأیید شده (انتشار مستقیم)' : 'تأیید نشده (در انتظار بررسی)'
        }» تغییر یافت.`
      );
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در تغییر وضعیت انتشار منبع');
    } finally {
      setAutoFeedActionLoadingId(null);
    }
  };

  const handleDeleteAutoFeedSource = async (src: AutoFeedSource) => {
    setAutoFeedActionLoadingId(src.id);
    setAutoFeedError(null);
    setAutoFeedNotice(null);
    try {
      const res = await api.deleteAutoFeedSource(src.id);
      if (!res.success) {
        setAutoFeedError(res.message || 'خطا در حذف منبع');
        return;
      }
      setAutoFeedSources((prev) => prev.filter((item) => item.id !== src.id));
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
      setAutoFeedNotice(res.message || `منبع «${src.sourceName}» حذف شد.`);
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در حذف منبع');
    } finally {
      setAutoFeedActionLoadingId(null);
    }
  };

  const handleCheckAutoFeedSourceNow = async (src: AutoFeedSource) => {
    setAutoFeedActionLoadingId(src.id);
    setAutoFeedError(null);
    setAutoFeedNotice(null);
    try {
      const res = await api.checkAutoFeedSourceNow(src.id);
      if (!res.success) {
        setAutoFeedError(res.message || 'خطا در افزودن منبع به صف');
        return;
      }
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
      setAutoFeedNotice(res.message || `منبع «${src.sourceName}» در صف بررسی قرار گرفت.`);
      await fetchAutoFeeds(true);
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در اجرای بررسی منبع');
    } finally {
      setAutoFeedActionLoadingId(null);
    }
  };

  const handleRunAllAutoFeeds = async () => {
    setIsRunningAllAutoFeeds(true);
    setAutoFeedError(null);
    setAutoFeedNotice(null);
    try {
      const res = await api.runAllAutoFeedSources();
      if (!res.success) {
        setAutoFeedError(res.message || 'خطا در شروع صف نوبتی');
        return;
      }
      if (res.queueStatus) setAutoFeedQueueStatus(res.queueStatus);
      setAutoFeedNotice(res.message || 'همه منابع فعال وارد صف نوبتی شدند.');
      await fetchAutoFeeds(true);
    } catch (err: any) {
      setAutoFeedError(err?.message || 'خطا در شروع صف نوبتی');
    } finally {
      setIsRunningAllAutoFeeds(false);
    }
  };

  const getAutoFeedPlatformLabel = (platform: Platform): string => {
    switch (platform) {
      case 'youtube':
        return 'یوتیوب';
      case 'instagram':
        return 'اینستاگرام';
      case 'aparat':
        return 'آپارات';
      case 'telegram':
        return 'تلگرام';
      default:
        return 'وب‌سایت / RSS';
    }
  };

  const formatAutoFeedTimestamp = (iso?: string): string => {
    if (!iso) return '—';
    const ts = Date.parse(iso);
    if (Number.isNaN(ts)) return '—';
    return new Date(ts).toLocaleString('fa-IR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  return (
    <div className="space-y-5">
      <div className="gc-admin-card p-5 rounded-2xl space-y-4">
        {/* Add Auto-Feed Source Form */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold gc-admin-muted mb-1">پلتفرم منبع</label>
            <select
              id="autoFeedTypeSelect"
              value={autoFeedTypeInput}
              onChange={(e) => setAutoFeedTypeInput(e.target.value as AutoFeedSourceType)}
              className="gc-admin-input w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none"
            >
              <option value="auto">تشخیص خودکار از آدرس</option>
              <option value="website">وب‌سایت / وبلاگ / RSS</option>
              <option value="instagram">پیج اینستاگرام</option>
              <option value="youtube">کانال یوتیوب</option>
              <option value="aparat">کانال آپارات</option>
              <option value="telegram">کانال تلگرام</option>
            </select>
          </div>

          <div className="md:col-span-6">
            <label className="block text-[11px] font-bold gc-admin-muted mb-1">آدرس منبع یا آیدی کانال / پیج</label>
            <input
              type="text"
              id="autoFeedUrlInput"
              value={autoFeedUrlInput}
              onChange={(e) => setAutoFeedUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddAutoFeedSource();
                }
              }}
              placeholder="https://t.me/channel یا youtube.com/@channel یا aparat.com/user یا آدرس سایت / RSS..."
              className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono dir-ltr text-left focus:outline-none"
            />
          </div>

          <div className="md:col-span-3 flex items-end">
            <button
              type="button"
              id="btn-add-auto-feed"
              onClick={handleAddAutoFeedSource}
              disabled={isAddingAutoFeed || !autoFeedUrlInput.trim()}
              className="gc-admin-primary-btn w-full py-2.5 px-4 rounded-xl disabled:opacity-50 font-bold text-xs flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer"
            >
              {isAddingAutoFeed ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>{isAddingAutoFeed ? 'ثبت و اسکن مبنا...' : 'افزودن به فیدخوان خودکار'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] gc-admin-muted leading-relaxed flex-1 min-w-[240px]">
            در لحظه ثبت، پست‌های فعلی منبع به‌عنوان خط مبنا نادیده گرفته می‌شوند؛ از آن پس هر ۲۴ ساعت به‌صورت نوبتی، پست‌های جدید با دسته‌بندی خودکار و رسانه CDN مطابق وضعیت انتشار انتخابی ثبت می‌گردند.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="autoFeedApprovalStatusSelect" className="text-[11px] font-bold gc-admin-muted whitespace-nowrap">
              وضعیت انتشار:
            </label>
            <select
              id="autoFeedApprovalStatusSelect"
              value={autoFeedApprovalStatusInput}
              onChange={(e) => setAutoFeedApprovalStatusInput(e.target.value as 'pending' | 'approved')}
              className="gc-admin-input px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none"
            >
              <option value="pending">تأیید نشده (در انتظار بررسی)</option>
              <option value="approved">تأیید شده (انتشار مستقیم)</option>
            </select>
          </div>
        </div>

        {autoFeedError && (
          <div className="gc-admin-notice p-3 rounded-xl text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 gc-admin-accent-text shrink-0" />
            <span>{autoFeedError}</span>
          </div>
        )}

        {autoFeedNotice && (
          <div className="gc-admin-notice-accent p-3 rounded-xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 gc-admin-accent-text shrink-0" />
            <span>{autoFeedNotice}</span>
          </div>
        )}

        {/* Sequential 24h Queue Toolbar */}
        <div className="pt-3 border-t gc-admin-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-bold gc-admin-text flex items-center gap-1.5">
              <Clock className={`w-3.5 h-3.5 ${autoFeedQueueStatus.isRunning ? 'gc-admin-accent-text animate-pulse' : 'gc-admin-muted'}`} />
              <span>
                {autoFeedQueueStatus.isRunning ? 'صف نوبتی در حال اجراست' : 'آماده · پایش خودکار هر ۲۴ ساعت'}
              </span>
            </span>
            <span className="gc-admin-muted tabular-nums">
              · {autoFeedSources.length} منبع ثبت‌شده
            </span>
            <span className="gc-admin-muted tabular-nums">
              · {autoFeedSources.filter((s) => s.enabled).length} منبع فعال
            </span>
            {autoFeedQueueStatus.queuedSourceIds.length > 0 && (
              <span className="gc-admin-accent-text font-semibold tabular-nums">
                · {autoFeedQueueStatus.queuedSourceIds.length} مورد در انتظار نوبت
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-refresh-auto-feeds"
              onClick={() => fetchAutoFeeds()}
              disabled={isLoadingAutoFeeds}
              className="gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAutoFeeds ? 'animate-spin' : ''}`} />
              <span>بروزرسانی</span>
            </button>
            <button
              type="button"
              id="btn-run-all-auto-feeds"
              onClick={handleRunAllAutoFeeds}
              disabled={isRunningAllAutoFeeds || autoFeedSources.filter((s) => s.enabled).length === 0}
              className="gc-admin-primary-btn px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Zap className={`w-3.5 h-3.5 ${isRunningAllAutoFeeds ? 'animate-pulse' : ''}`} />
              <span>{isRunningAllAutoFeeds ? 'در حال افزودن به صف...' : 'بررسی نوبتی همه منابع'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Auto-Feed Sources Hairline List (Zero nested cards, zero pill badges) */}
      <div className="gc-admin-card p-5 rounded-2xl">
        <div className="flex items-center justify-between gap-3 pb-3 border-b gc-admin-divider">
          <div className="flex items-center gap-2">
            <span className="text-xs sm:text-sm font-bold gc-admin-text">فهرست منابع فیدخوان خودکار</span>
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={onOpenPendingQueue}
                className="text-xs font-bold gc-admin-accent-text hover:underline cursor-pointer tabular-nums"
              >
                · {pendingCount} پست در انتظار تأیید ←
              </button>
            )}
          </div>
          <span className="text-[11px] gc-admin-muted tabular-nums">
            مجموع جذب‌شده: {autoFeedSources.reduce((acc, s) => acc + (s.importedCount || 0), 0)} پست
          </span>
        </div>

        {isLoadingAutoFeeds ? (
          <div className="divide-y gc-admin-divider">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-48 rounded bg-slate-700/30" />
                  <div className="h-3 w-72 rounded bg-slate-700/20" />
                </div>
                <div className="h-7 w-28 rounded-xl bg-slate-700/20" />
              </div>
            ))}
          </div>
        ) : autoFeedSources.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Rss className="w-8 h-8 gc-admin-muted mx-auto opacity-60" />
            <p className="text-xs font-bold gc-admin-text">هنوز منبعی در فیدخوان خودکار ثبت نشده است</p>
            <p className="text-[11px] gc-admin-muted max-w-md mx-auto">
              آدرس یک کانال تلگرام، یوتیوب، آپارات، پیج اینستاگرام یا وب‌سایت خبری را در بالا وارد کنید تا پست‌های آینده آن به‌صورت خودکار جذب شوند.
            </p>
          </div>
        ) : (
          <div className="divide-y gc-admin-divider">
            {autoFeedSources.map((src) => {
              const isBusy = autoFeedActionLoadingId === src.id;
              const isRunningNow = autoFeedQueueStatus.activeSourceId === src.id || src.lastStatus === 'running';
              const isQueuedNow = autoFeedQueueStatus.queuedSourceIds.includes(src.id) || src.lastStatus === 'queued';
              const statusLabel = isRunningNow
                ? 'در حال بررسی'
                : isQueuedNow
                  ? 'در صف نوبت'
                  : !src.enabled
                    ? 'متوقف'
                    : src.lastStatus === 'error'
                      ? 'خطا در آخرین بررسی'
                      : 'فعال';

              return (
                <div
                  key={src.id}
                  className={`py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${!src.enabled ? 'opacity-70' : ''}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-xs sm:text-sm font-bold gc-admin-text truncate">
                        {src.sourceName || src.url}
                      </span>
                      {src.sourceHandle && (
                        <span className="text-[11px] font-mono gc-admin-muted dir-ltr">
                          {src.sourceHandle}
                        </span>
                      )}
                      <span className="text-[11px] gc-admin-muted">
                        · {getAutoFeedPlatformLabel(src.platform)}
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          isRunningNow || isQueuedNow
                            ? 'gc-admin-accent-text'
                            : src.lastStatus === 'error'
                              ? 'text-rose-400'
                              : src.enabled
                                ? 'text-emerald-400'
                                : 'gc-admin-muted'
                        }`}
                      >
                        · وضعیت: {statusLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] gc-admin-muted tabular-nums">
                      <span className="font-mono dir-ltr truncate max-w-xs">{src.normalizedUrl || src.url}</span>
                      <span>· آخرین بررسی: {formatAutoFeedTimestamp(src.lastCheckedAt)}</span>
                      <span>· بررسی بعدی: {src.enabled ? formatAutoFeedTimestamp(src.nextCheckAt) : 'متوقف'}</span>
                      <span>· جذب‌شده: {src.importedCount || 0}</span>
                      <span>· خط مبنا: {(src.seenUrls || []).length}</span>
                      <span className={src.approvalStatus === 'approved' ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                        · انتشار: {src.approvalStatus === 'approved' ? 'تأیید شده' : 'تأیید نشده'}
                      </span>
                    </div>

                    {src.lastMessage && (
                      <p className="text-[11px] gc-admin-muted">
                        {src.lastMessage}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <select
                      aria-label={`وضعیت انتشار ${src.sourceName || src.url}`}
                      disabled={isBusy}
                      value={src.approvalStatus === 'approved' ? 'approved' : 'pending'}
                      onChange={(e) =>
                        handleChangeAutoFeedApprovalStatus(src, e.target.value as 'pending' | 'approved')
                      }
                      className="gc-admin-input px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-45"
                      title="تغییر وضعیت انتشار پست‌های جدید این منبع"
                    >
                      <option value="pending">انتشار: تأیید نشده</option>
                      <option value="approved">انتشار: تأیید شده</option>
                    </select>

                    <button
                      type="button"
                      disabled={isBusy || isRunningNow || isQueuedNow}
                      onClick={() => handleCheckAutoFeedSourceNow(src)}
                      className="gc-admin-subtle-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
                      title="قرار دادن این منبع در صف بررسی نوبتی"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRunningNow ? 'animate-spin' : ''}`} />
                      <span>{isRunningNow ? 'در حال بررسی...' : isQueuedNow ? 'در صف...' : 'بررسی فوری'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleAutoFeedSource(src)}
                      className="gc-admin-subtle-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
                      title={src.enabled ? 'توقف پایش ۲۴ ساعته' : 'فعال‌سازی پایش ۲۴ ساعته'}
                    >
                      {src.enabled ? (
                        <ToggleRight className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <ToggleLeft className="w-4 h-4 gc-admin-muted" />
                      )}
                      <span>{src.enabled ? 'توقف' : 'فعال‌سازی'}</span>
                    </button>

                    <a
                      href={src.normalizedUrl || src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gc-admin-subtle-btn p-1.5 rounded-lg"
                      title="مشاهده منبع"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDeleteAutoFeedSource(src)}
                      className="gc-admin-subtle-btn p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-45"
                      title="حذف منبع از فیدخوان خودکار"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default AutoFeedSection;
