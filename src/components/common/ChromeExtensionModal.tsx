import React, { useEffect, useState } from 'react';
import { Puzzle, Download, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { UserProfile } from '../../types/content';

interface ChromeExtensionModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onStartGoogleLogin: () => void;
  onSyncExtension: () => Promise<boolean>;
}

export const ChromeExtensionModal: React.FC<ChromeExtensionModalProps> = ({
  isOpen,
  onClose,
  user,
  onStartGoogleLogin,
  onSyncExtension
}) => {
  const [extensionDetected, setExtensionDetected] = useState(false);
  const [syncConfirmed, setSyncConfirmed] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'GEEKCLUB_EXTENSION_INSTALLED') {
        setExtensionDetected(true);
      }
      if (event.data?.type === 'GEEKCLUB_EXTENSION_SYNC_CONFIRMED') {
        setExtensionDetected(true);
        setSyncConfirmed(true);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSyncClick = async () => {
    if (!user) {
      onStartGoogleLogin();
      return;
    }
    setIsSyncing(true);
    try {
      const ok = await onSyncExtension();
      if (ok) {
        setSyncConfirmed(true);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-150"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-3xl bg-slate-900 border border-slate-700/80 p-6 shadow-2xl text-right space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <h3 className="text-base font-bold text-white flex items-center gap-2.5">
            <Puzzle className="w-5 h-5 text-[#0077d9]" />
            <span>افزونه مرورگر گیک کلاب (کروم و فایرفاکس)</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label="بستن"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          با نصب این افزونه روی کروم یا فایرفاکس، در هر صفحه وب کافی است کلیک راست کرده و گزینه{' '}
          <strong className="text-white">«ارسال به گیک کلاب»</strong> را بزنید تا لینک صفحه به‌صورت مستقیم در پس‌زمینه و با حساب گوگل شما منتشر شود. در تنظیمات افزونه نیز می‌توانید پیام نوتیفیکیشن موفقیت‌آمیز را فعال یا غیرفعال کنید.
        </p>

        {/* Primary ZIP Download CTAs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href="/api/extension/download"
            download="geekclub-chrome-extension.zip"
            className="px-4 py-3 rounded-2xl bg-[#0077d9] hover:bg-[#0066bd] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#0077d9]/25 transition no-underline whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>دانلود نسخه گوگل کروم (ZIP)</span>
          </a>

          <a
            href="/api/extension/download/firefox"
            download="geekclub-firefox-extension.zip"
            className="px-4 py-3 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-600/20 transition no-underline whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>دانلود نسخه فایرفاکس (ZIP)</span>
          </a>
        </div>

        <button
          type="button"
          onClick={handleSyncClick}
          disabled={isSyncing}
          className="w-full px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-750 border border-slate-700 text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 text-sky-400 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>
            {user ? 'همگام‌سازی اکانت گوگل با افزونه' : 'ورود با گوگل و اتصال افزونه'}
          </span>
        </button>

        {(syncConfirmed || extensionDetected) && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {syncConfirmed
                ? `حساب گوگل (${user?.email || user?.displayName}) با موفقیت به افزونه متصل شد.`
                : 'افزونه گیک کلاب روی مرورگر شما شناسایی شد.'}
            </span>
          </div>
        )}

        {/* Installation Guide */}
        <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed pt-1">
          <div className="text-xs font-bold text-slate-200">راهنمای نصب سریع:</div>

          <div className="flex items-start gap-2.5 bg-slate-800/60 p-3 rounded-2xl border border-slate-700/60">
            <span className="w-5 h-5 rounded-full bg-[#0077d9] text-white font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums">
              ۱
            </span>
            <div>
              <strong>گوگل کروم:</strong> فایل ZIP را Extract کنید، به <code className="px-1.5 py-0.5 rounded bg-slate-950 text-sky-300" dir="ltr">chrome://extensions</code> بروید، <strong>Developer mode</strong> را روشن کرده و با <strong>Load unpacked</strong> پوشه را انتخاب کنید.
            </div>
          </div>

          <div className="flex items-start gap-2.5 bg-slate-800/60 p-3 rounded-2xl border border-slate-700/60">
            <span className="w-5 h-5 rounded-full bg-amber-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums">
              ۲
            </span>
            <div>
              <strong>فایرفاکس:</strong> فایل ZIP را Extract کنید، به <code className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300" dir="ltr">about:debugging#/runtime/this-firefox</code> بروید و با <strong>Load Temporary Add-on</strong> فایل <code className="px-1 py-0.5 rounded bg-slate-950 text-slate-200" dir="ltr">manifest.json</code> را انتخاب کنید.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
