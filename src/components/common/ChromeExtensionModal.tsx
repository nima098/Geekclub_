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
      <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-700/80 p-6 shadow-2xl text-right space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <h3 className="text-base font-bold text-white flex items-center gap-2.5">
            <Puzzle className="w-5 h-5 text-[#0077d9]" />
            <span>افزونه گوگل کروم گیک کلاب</span>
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
          با نصب این افزونه روی مرورگر کروم، در هر صفحه وب که باشید کافی است کلیک راست کرده و گزینه{' '}
          <strong className="text-white">«ارسال به گیک کلاب»</strong> را بزنید تا لینک صفحه به‌صورت مستقیم در پس‌زمینه و با نام حساب گوگل شما منتشر شود.
        </p>

        {/* Primary ZIP Download CTA */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <a
            href="/api/extension/download"
            download="geekclub-chrome-extension.zip"
            className="flex-1 px-4 py-3 rounded-2xl bg-[#0077d9] hover:bg-[#0066bd] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#0077d9]/25 transition no-underline whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>دانلود فایل ZIP افزونه کروم</span>
          </a>

          <button
            type="button"
            onClick={handleSyncClick}
            disabled={isSyncing}
            className="px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-750 border border-slate-700 text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 text-sky-400 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>
              {user ? 'همگام‌سازی اکانت گوگل با افزونه' : 'ورود با گوگل و اتصال افزونه'}
            </span>
          </button>
        </div>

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

        {/* 3-Step Installation Guide */}
        <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed pt-1">
          <div className="text-xs font-bold text-slate-200">راهنمای نصب در گوگل کروم (۳ مرحله):</div>

          <div className="flex items-start gap-2.5 bg-slate-800/60 p-3 rounded-2xl border border-slate-700/60">
            <span className="w-5 h-5 rounded-full bg-[#0077d9] text-white font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums">
              ۱
            </span>
            <div>
              فایل <strong>geekclub-chrome-extension.zip</strong> را دانلود کرده و پوشه داخل آن را از حالت فشرده (Extract) خارج کنید.
            </div>
          </div>

          <div className="flex items-start gap-2.5 bg-slate-800/60 p-3 rounded-2xl border border-slate-700/60">
            <span className="w-5 h-5 rounded-full bg-[#0077d9] text-white font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums">
              ۲
            </span>
            <div>
              در مرورگر کروم به نشانی <code className="px-1.5 py-0.5 rounded bg-slate-950 text-sky-300" dir="ltr">chrome://extensions</code> بروید و کلید <strong>Developer mode</strong> را در گوشه بالا روشن کنید.
            </div>
          </div>

          <div className="flex items-start gap-2.5 bg-slate-800/60 p-3 rounded-2xl border border-slate-700/60">
            <span className="w-5 h-5 rounded-full bg-[#0077d9] text-white font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums">
              ۳
            </span>
            <div>
              دکمه <strong>Load unpacked</strong> را بزنید و پوشه استخراج‌شده را انتخاب کنید؛ سپس روی «همگام‌سازی اکانت گوگل» کلیک کنید تا آماده استفاده شود.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
