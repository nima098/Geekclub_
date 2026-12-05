import React, { useState, useEffect, useMemo } from 'react';
import {
  Type,
  Palette,
  Layout,
  PanelRight,
  CreditCard,
  MousePointerClick,
  BookOpen,
  UserCheck,
  RotateCcw,
  Save,
  Check,
  Eye,
  Sun,
  Moon,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
  Copy,
  Layers,
  Plus,
  Trash2
} from 'lucide-react';
import {
  SiteAdminSettings,
  TypographyAndStyleSettings,
  DEFAULT_TYPOGRAPHY_SETTINGS,
  DEFAULT_CUSTOM_COMPONENTS,
  ComponentCustomStyleEntry,
  PERSIAN_FONT_OPTIONS,
  MONO_FONT_OPTIONS,
  PersianFontFamilyId,
  MonoFontFamilyId
} from '../../types/content';
import {
  normalizeTypographySettings,
  applyTypographySettings,
  TYPOGRAPHY_STYLE_PRESETS,
  computeHoverColor,
  getPersianFontOption,
  getMonoFontOption,
  buildTypographyCss
} from '../../utils/typographyManager';
import { getAdminHeaders } from '../../services/api';

interface AdminTypographyTabProps {
  siteSettings: SiteAdminSettings;
  onUpdateSiteSettings: (settings: SiteAdminSettings) => void;
}

type EditorSectionId =
  | 'global'
  | 'palette'
  | 'header'
  | 'sidebar'
  | 'cards'
  | 'buttons'
  | 'modals'
  | 'layout_other'
  | 'custom_components';

const ACCENT_SWATCHES = [
  { label: 'آبی دیلی مدرن (پیش‌فرض)', hex: '#0077d9' },
  { label: 'آبی آسمانی', hex: '#0284c7' },
  { label: 'زمردی', hex: '#059669' },
  { label: 'بنفش سلطنتی', hex: '#7c3aed' },
  { label: 'یاقوتی', hex: '#e11d48' },
  { label: 'کهربایی تیره', hex: '#d97706' }
];

interface RangeRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (val: number) => void;
}

const RangeRow: React.FC<RangeRowProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = 'px',
  hint,
  onChange
}) => (
  <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="text-xs font-bold gc-admin-text">
        {label}
      </label>
      <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums dir-ltr">
        {value}
        {unit}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-[#0077d9] cursor-pointer"
    />
    {hint && <p className="text-[11px] gc-admin-muted">{hint}</p>}
  </div>
);

interface ColorPairRowProps {
  idPrefix: string;
  title: string;
  subtitle?: string;
  darkValue: string;
  lightValue: string;
  onChangeDark: (val: string) => void;
  onChangeLight: (val: string) => void;
}

const ColorPairRow: React.FC<ColorPairRowProps> = ({
  idPrefix,
  title,
  subtitle,
  darkValue,
  lightValue,
  onChangeDark,
  onChangeLight
}) => {
  const safeHex = (v: string, fb: string) => (/^#[0-9a-fA-F]{6}$/.test((v || '').trim()) ? v.trim() : fb);
  return (
    <div className="gc-admin-inset p-3.5 rounded-xl space-y-2.5">
      <div>
        <span className="text-xs font-bold gc-admin-text block">{title}</span>
        {subtitle && <span className="text-[11px] gc-admin-muted">{subtitle}</span>}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor={`${idPrefix}-dark`} className="text-[11px] font-bold gc-admin-muted block">
            حالت تاریک (Dark):
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${idPrefix}-dark`}
              type="color"
              value={safeHex(darkValue, '#1c1f26')}
              onChange={(e) => onChangeDark(e.target.value)}
              className="w-9 h-8 rounded-lg border gc-admin-divider cursor-pointer p-0.5 shrink-0"
            />
            <input
              type="text"
              value={darkValue}
              onChange={(e) => onChangeDark(e.target.value)}
              className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${idPrefix}-light`} className="text-[11px] font-bold gc-admin-muted block">
            حالت روشن (Light):
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${idPrefix}-light`}
              type="color"
              value={safeHex(lightValue, '#ffffff')}
              onChange={(e) => onChangeLight(e.target.value)}
              className="w-9 h-8 rounded-lg border gc-admin-divider cursor-pointer p-0.5 shrink-0"
            />
            <input
              type="text"
              value={lightValue}
              onChange={(e) => onChangeLight(e.target.value)}
              className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export const AdminTypographyTab: React.FC<AdminTypographyTabProps> = ({
  siteSettings,
  onUpdateSiteSettings
}) => {
  const savedNormalized = useMemo(
    () => normalizeTypographySettings(siteSettings.typographySettings),
    [siteSettings.typographySettings]
  );

  const [draft, setDraft] = useState<TypographyAndStyleSettings>(() => savedNormalized);
  const [activeSection, setActiveSection] = useState<EditorSectionId>('global');
  const [liveSitePreview, setLiveSitePreview] = useState<boolean>(true);
  const [previewMode, setPreviewMode] = useState<'dark' | 'light'>('dark');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCssExport, setShowCssExport] = useState(false);
  const [cssCopied, setCssCopied] = useState(false);
  const [newCompName, setNewCompName] = useState('');
  const [newCompSelector, setNewCompSelector] = useState('');
  const [newCompDesc, setNewCompDesc] = useState('');

  const savedRef = React.useRef(savedNormalized);
  useEffect(() => {
    savedRef.current = savedNormalized;
  }, [savedNormalized]);

  // Sync draft when server settings update externally
  useEffect(() => {
    setDraft(normalizeTypographySettings(siteSettings.typographySettings));
  }, [siteSettings.typographySettings]);

  // Apply live site preview when enabled, and restore saved settings on unmount if unsaved
  useEffect(() => {
    if (liveSitePreview) {
      applyTypographySettings(draft);
    } else {
      applyTypographySettings(savedNormalized);
    }
  }, [draft, liveSitePreview, savedNormalized]);

  useEffect(() => {
    return () => {
      // On leaving typography tab without saving, restore committed siteSettings
      applyTypographySettings(savedRef.current);
    };
  }, []);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedNormalized),
    [draft, savedNormalized]
  );

  const updateGlobal = <K extends keyof TypographyAndStyleSettings['globalTypography']>(
    key: K,
    value: TypographyAndStyleSettings['globalTypography'][K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      globalTypography: { ...prev.globalTypography, [key]: value }
    }));
  };

  const updatePalette = <K extends keyof TypographyAndStyleSettings['paletteAndSurface']>(
    key: K,
    value: TypographyAndStyleSettings['paletteAndSurface'][K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      paletteAndSurface: { ...prev.paletteAndSurface, [key]: value }
    }));
  };

  const updateComponent = <
    C extends keyof TypographyAndStyleSettings['components'],
    K extends keyof TypographyAndStyleSettings['components'][C]
  >(
    comp: C,
    key: K,
    value: TypographyAndStyleSettings['components'][C][K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      components: {
        ...prev.components,
        [comp]: {
          ...prev.components[comp],
          [key]: value
        }
      }
    }));
  };

  const updateCustomComponent = (id: string, patch: Partial<ComponentCustomStyleEntry>) => {
    setDraft((prev) => ({
      ...prev,
      components: {
        ...prev.components,
        customComponents: (prev.components.customComponents || []).map((item) =>
          item.id === id ? { ...item, ...patch } : item
        )
      }
    }));
  };

  const handleAddCustomComponent = () => {
    const cleanName = newCompName.trim();
    const cleanSelector = newCompSelector.trim();
    if (!cleanName || !cleanSelector) return;

    const newEntry: ComponentCustomStyleEntry = {
      id: `custom-${Date.now()}`,
      name: cleanName,
      selector: cleanSelector,
      description: newCompDesc.trim() || undefined,
      enabled: true,
      bgDark: '#1c1f26',
      bgLight: '#ffffff',
      textDark: '#f8fafc',
      textLight: '#0f172a',
      borderDark: '#2d323c',
      borderLight: '#e2e8f0',
      radiusPx: 16,
      fontSizePx: 13,
      fontWeight: 500,
      paddingPx: 16
    };

    setDraft((prev) => ({
      ...prev,
      components: {
        ...prev.components,
        customComponents: [...(prev.components.customComponents || []), newEntry]
      }
    }));
    setNewCompName('');
    setNewCompSelector('');
    setNewCompDesc('');
  };

  const handleRemoveCustomComponent = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      components: {
        ...prev.components,
        customComponents: (prev.components.customComponents || []).filter((item) => item.id !== id)
      }
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveMessage(null);
    const normalized = normalizeTypographySettings(draft);
    const updatedSettings: SiteAdminSettings = {
      ...siteSettings,
      typographySettings: normalized
    };

    onUpdateSiteSettings(updatedSettings);
    applyTypographySettings(normalized);

    try {
      const res = await fetch('/api/site-settings', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify({ typographySettings: normalized })
      });
      if (!res.ok) {
        setSaveMessage({
          ok: false,
          text: `تغییرات در مرورگر اعمال شد اما ذخیره روی سرور با خطا (کد ${res.status}) مواجه شد.`
        });
      } else {
        setSaveMessage({
          ok: true,
          text: 'تنظیمات تایپوگرافی و استایل با موفقیت ذخیره شد و برای تمام کاربران اعمال گردید.'
        });
      }
    } catch {
      setSaveMessage({
        ok: false,
        text: 'خطا در ارتباط با سرور هنگام ذخیره تنظیمات تایپوگرافی.'
      });
    } finally {
      setIsSaving(false);
      setTimeout(() => setSaveMessage(null), 4000);
    }
  };

  const handleResetDefaults = async () => {
    const freshDefaults = normalizeTypographySettings(DEFAULT_TYPOGRAPHY_SETTINGS);
    setDraft(freshDefaults);
    applyTypographySettings(freshDefaults);
    setSaveMessage({
      ok: true,
      text: 'مقادیر به پیش‌فرض دیلی مدرن بازگردانی شد. برای ثبت نهایی دکمه «ذخیره و انتشار» را بزنید.'
    });
  };

  const handleCopyGeneratedCss = () => {
    const css = buildTypographyCss(draft);
    navigator.clipboard.writeText(css);
    setCssCopied(true);
    setTimeout(() => setCssCopied(false), 2000);
  };

  const bodyFontObj = getPersianFontOption(draft.globalTypography.fontFamily);
  const headingFontObj = getPersianFontOption(draft.globalTypography.headingFontFamily);
  const monoFontObj = getMonoFontOption(draft.globalTypography.monoFontFamily);
  const accent = draft.paletteAndSurface.accentColor || '#0077d9';

  const sectionTabs: { id: EditorSectionId; label: string; icon: React.ReactNode }[] = [
    { id: 'global', label: 'تایپوگرافی سراسری', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'palette', label: 'رنگ‌ها و سطوح پایه', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'header', label: 'هدر و منوی بالا', icon: <Layout className="w-3.5 h-3.5" /> },
    { id: 'sidebar', label: 'سایدبار فیلترها', icon: <PanelRight className="w-3.5 h-3.5" /> },
    { id: 'cards', label: 'کارت‌های محتوا', icon: <CreditCard className="w-3.5 h-3.5" /> },
    { id: 'buttons', label: 'دکمه‌ها و برچسب‌ها', icon: <MousePointerClick className="w-3.5 h-3.5" /> },
    { id: 'modals', label: 'مودال‌ها و مقاله', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'layout_other', label: 'پروفایل، فوتر و ادمین', icon: <UserCheck className="w-3.5 h-3.5" /> },
    { id: 'custom_components', label: 'کامپوننت‌های جدید و سفارشی', icon: <Layers className="w-3.5 h-3.5" /> }
  ];

  // Preview palette colors matching Daily Modern Dark / Light
  const pv = previewMode === 'light'
    ? {
        bg: '#ffffff',
        headerBg: draft.components.header.backgroundColorLight || '#ffffff',
        headerBorder: draft.components.header.borderColorLight || '#e2e8f0',
        footerBg: draft.components.footer.backgroundColorLight || '#ffffff',
        sidebar: draft.components.sidebar.backgroundColorLight || '#f5f8fc',
        sidebarBorder: draft.components.sidebar.borderColorLight || '#e2e8f0',
        sidebarHeaderBox: draft.components.sidebar.headerBoxBgLight || '#f8f5f5',
        card: draft.components.cards.backgroundColorLight || '#f5f8fc',
        cardBorder: draft.components.cards.borderColorLight || '#e2e8f0',
        cardTitle: draft.components.cards.titleColorLight || '#0e1217',
        inset: '#ffffff',
        border: '#e2e8f0',
        text: '#0e1217',
        muted: '#525866'
      }
    : {
        bg: '#0e1217',
        headerBg: draft.components.header.backgroundColorDark || '#15181e',
        headerBorder: draft.components.header.borderColorDark || '#2d323c',
        footerBg: draft.components.footer.backgroundColorDark || '#15181e',
        sidebar: draft.components.sidebar.backgroundColorDark || '#1c1f26',
        sidebarBorder: draft.components.sidebar.borderColorDark || '#2d323c',
        sidebarHeaderBox: draft.components.sidebar.headerBoxBgDark || 'transparent',
        card: draft.components.cards.backgroundColorDark || '#1c1f26',
        cardBorder: draft.components.cards.borderColorDark || '#2d323c',
        cardTitle: draft.components.cards.titleColorDark || '#ffffff',
        inset: '#15181e',
        border: '#2d323c',
        text: '#ffffff',
        muted: '#a8b3cf'
      };

  return (
    <div id="admin-typography-manager" className="space-y-6">
      {/* Top Action & Status Card */}
      <div className="gc-admin-card p-5 rounded-2xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b gc-admin-divider pb-4">
          <div className="flex items-start gap-3">
            <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
              <Type className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                  مدیریت تایپوگرافی و استایل تمام کامپوننت‌ها
                </h4>
                <span className={draft.enabled ? 'gc-badge-success px-2 py-0.5 rounded-md text-[10px]' : 'gc-admin-meta-badge px-2 py-0.5 rounded-md text-[10px] font-bold'}>
                  {draft.enabled ? 'فعال' : 'غیرفعال'}
                </span>
                {hasUnsavedChanges && (
                  <span className="gc-badge-warning px-2 py-0.5 rounded-md text-[10px]">
                    تغییرات ذخیره نشده
                  </span>
                )}
              </div>
              <p className="text-xs gc-admin-muted mt-1 leading-relaxed">
                تنظیم فونت فارسی و کدنویسی، اندازه و وزن متون، رنگ‌های تاکیدی، شعاع گردی، سایه‌ها و استایل اختصاصی هر کامپوننت سایت با پیش‌نمایش زنده
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-toggle-typography-enabled"
              onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className="gc-admin-subtle-btn px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="فعال یا غیرفعال کردن اعمال تنظیمات تایپوگرافی و استایل سفارشی"
            >
              {draft.enabled ? (
                <ToggleRight className="w-5 h-5 gc-admin-accent-text" />
              ) : (
                <ToggleLeft className="w-5 h-5 gc-admin-muted" />
              )}
              <span>{draft.enabled ? 'استایل سفارشی: روشن' : 'استایل سفارشی: خاموش'}</span>
            </button>

            <button
              type="button"
              id="btn-toggle-live-site-preview"
              onClick={() => setLiveSitePreview((prev) => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                liveSitePreview ? 'gc-admin-badge-accent' : 'gc-admin-subtle-btn'
              }`}
              title="اعمال لحظه‌ای تغییرات روی کل رابط سایت هنگام ویرایش"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>پیش‌نمایش زنده سایت: {liveSitePreview ? 'روشن' : 'خاموش'}</span>
            </button>

            <button
              type="button"
              id="btn-reset-typography-defaults"
              onClick={handleResetDefaults}
              className="gc-admin-secondary-btn px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازگردانی پیش‌فرض</span>
            </button>

            <button
              type="button"
              id="btn-save-typography-settings"
              onClick={handleSave}
              disabled={isSaving}
              className="gc-admin-primary-btn px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره و انتشار روی سایت'}</span>
            </button>
          </div>
        </div>

        {/* Save / Warning Banner */}
        {saveMessage && (
          <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
            saveMessage.ok ? 'gc-admin-notice-accent' : 'gc-admin-notice'
          }`}>
            {saveMessage.ok ? <Check className="w-4 h-4 gc-admin-accent-text shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{saveMessage.text}</span>
          </div>
        )}

        {/* Quick Style Presets Strip */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold gc-admin-muted flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 gc-admin-accent-text" />
              <span>پروفایل‌های آماده تایپوگرافی و چیدمان:</span>
            </span>
            <button
              type="button"
              onClick={() => setShowCssExport((prev) => !prev)}
              className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <span>{showCssExport ? 'بستن کد CSS خروجی' : 'مشاهده کد CSS تولید شده'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {TYPOGRAPHY_STYLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDraft(normalizeTypographySettings(preset.settings))}
                className="gc-admin-inset p-3 rounded-xl text-right hover:border-[#0077d9] transition cursor-pointer flex flex-col gap-1"
              >
                <span className="text-xs font-bold gc-admin-text">{preset.label}</span>
                <span className="text-[11px] gc-admin-muted leading-snug">{preset.description}</span>
              </button>
            ))}
          </div>
        </div>

        {showCssExport && (
          <div className="gc-admin-code-box p-3.5 rounded-xl border gc-admin-divider space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold gc-admin-text">خروجی CSS پویا (تزریق خودکار در Head):</span>
              <button
                type="button"
                onClick={handleCopyGeneratedCss}
                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                {cssCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{cssCopied ? 'کپی شد' : 'کپی CSS'}</span>
              </button>
            </div>
            <pre className="text-[11px] font-mono dir-ltr text-left max-h-48 overflow-auto gc-admin-muted whitespace-pre-wrap">
              {buildTypographyCss(draft)}
            </pre>
          </div>
        )}
      </div>

      {/* Sub-navigation tabs across all components */}
      <div className="gc-admin-toolbar p-2 rounded-2xl flex flex-wrap gap-1.5">
        {sectionTabs.map((tab) => {
          const isActive = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`typo-section-tab-${tab.id}`}
              onClick={() => setActiveSection(tab.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                isActive ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Split Area: Controls (7 cols) + Live Interactive Preview (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left/Right Editor Controls Panel */}
        <div className="xl:col-span-7 space-y-4">
          {/* 1. GLOBAL TYPOGRAPHY */}
          {activeSection === 'global' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-5">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">تایپوگرافی سراسری سایت</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  انتخاب فونت اصلی رابط کاربری، فونت تیترها، فونت کدها و تنظیمات مقیاس نوشتار
                </p>
              </div>

              {/* Fixed Vazirmatn Font Notice */}
              <div className="gc-admin-inset p-4 rounded-xl flex items-center gap-3">
                <Type className="w-5 h-5 gc-admin-accent-text shrink-0" />
                <div>
                  <span className="text-xs font-bold gc-admin-text block">فونت رسمی سایت: وزیر (Vazirmatn)</span>
                  <span className="text-[11px] gc-admin-muted">
                    فونت سایت روی فونت استاندارد وزیر قفل شده و به صورت بهینه و پرسرعت از فایل‌های داخلی و محلی سایت بارگذاری می‌شود.
                  </span>
                </div>
              </div>

              {/* Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-base-font-size"
                  label="اندازه فونت پایه (Root Font Size)"
                  value={draft.globalTypography.baseFontSizePx}
                  min={12}
                  max={18}
                  step={0.5}
                  onChange={(v) => updateGlobal('baseFontSizePx', v)}
                />
                <RangeRow
                  id="range-body-line-height"
                  label="ارتفاع خط متون بدنه (Line Height)"
                  value={draft.globalTypography.bodyLineHeight}
                  min={1.4}
                  max={2.2}
                  step={0.05}
                  unit="×"
                  onChange={(v) => updateGlobal('bodyLineHeight', v)}
                />
              </div>

              {/* Weights & Scale */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">وزن فونت متون:</span>
                  <div className="flex gap-1.5">
                    {([400, 500, 600] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateGlobal('bodyFontWeight', w)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                          draft.globalTypography.bodyFontWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">وزن فونت تیترها:</span>
                  <div className="flex gap-1">
                    {([600, 700, 800, 900] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateGlobal('headingFontWeight', w)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                          draft.globalTypography.headingFontWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">مقیاس تیترها:</span>
                  <div className="flex gap-1">
                    {([
                      { id: 'compact', label: 'فشرده' },
                      { id: 'normal', label: 'معمول' },
                      { id: 'large', label: 'درشت' }
                    ] as const).map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => updateGlobal('headingScale', sc.id)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          draft.globalTypography.headingScale === sc.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Letter Spacing & Tabular Numerals */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">فاصله حروف تیترها (Letter Spacing):</span>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'tighter', label: 'بسیار فشرده' },
                      { id: 'tight', label: 'فشرده (استاندارد)' },
                      { id: 'normal', label: 'عادی' }
                    ] as const).map((ls) => (
                      <button
                        key={ls.id}
                        type="button"
                        onClick={() => updateGlobal('headingLetterSpacing', ls.id)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          draft.globalTypography.headingLetterSpacing === ls.id
                            ? 'gc-admin-primary-btn'
                            : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {ls.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold gc-admin-text block">اعداد هم‌عرض (Tabular Numerals)</span>
                    <span className="text-[11px] gc-admin-muted">جلوگیری از پرش ستون اعداد لایک و آمار</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateGlobal('tabularNums', !draft.globalTypography.tabularNums)}
                    className={`cursor-pointer ${draft.globalTypography.tabularNums ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                  >
                    {draft.globalTypography.tabularNums ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. PALETTE & SURFACE */}
          {activeSection === 'palette' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-5">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">رنگ‌های تاکیدی و عمق سطوح</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  تنظیم رنگ برند اصلی سایت، رنگ هاور دکمه‌ها، شدت حاشیه خطوط و نوع سایه سطوح
                </p>
              </div>

              <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                <span className="text-xs font-bold gc-admin-text block">انتخاب سریع رنگ تاکیدی اصلی (Accent Color):</span>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => {
                        updatePalette('accentColor', sw.hex);
                        updatePalette('accentHoverColor', computeHoverColor(sw.hex));
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer border ${
                        draft.paletteAndSurface.accentColor.toLowerCase() === sw.hex.toLowerCase()
                          ? 'gc-admin-card-highlight'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <span>{sw.label}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold gc-admin-muted block">رنگ اصلی (Primary):</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={draft.paletteAndSurface.accentColor}
                        onChange={(e) => {
                          const val = e.target.value;
                          updatePalette('accentColor', val);
                          updatePalette('accentHoverColor', computeHoverColor(val));
                        }}
                        className="w-10 h-9 rounded-lg border gc-admin-divider cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={draft.paletteAndSurface.accentColor}
                        onChange={(e) => updatePalette('accentColor', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold gc-admin-muted block">رنگ هاور (Hover):</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={draft.paletteAndSurface.accentHoverColor}
                        onChange={(e) => updatePalette('accentHoverColor', e.target.value)}
                        className="w-10 h-9 rounded-lg border gc-admin-divider cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={draft.paletteAndSurface.accentHoverColor}
                        onChange={(e) => updatePalette('accentHoverColor', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold gc-admin-muted block">رنگ ثانویه (Secondary):</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={draft.paletteAndSurface.secondaryAccentColor}
                        onChange={(e) => updatePalette('secondaryAccentColor', e.target.value)}
                        className="w-10 h-9 rounded-lg border gc-admin-divider cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={draft.paletteAndSurface.secondaryAccentColor}
                        onChange={(e) => updatePalette('secondaryAccentColor', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">کنتراست حاشیه کارت‌ها (Border Contrast):</span>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'subtle', label: 'ظریف' },
                      { id: 'normal', label: 'استاندارد' },
                      { id: 'strong', label: 'واضح' }
                    ] as const).map((bc) => (
                      <button
                        key={bc.id}
                        type="button"
                        onClick={() => updatePalette('borderContrast', bc.id)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          draft.paletteAndSurface.borderContrast === bc.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {bc.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">عمق سایه‌ها (Shadow Depth):</span>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'flat', label: 'فلت (بدون سایه)' },
                      { id: 'soft', label: 'نرم' },
                      { id: 'elevated', label: 'برجسته' }
                    ] as const).map((sd) => (
                      <button
                        key={sd.id}
                        type="button"
                        onClick={() => updatePalette('shadowDepth', sd.id)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          draft.paletteAndSurface.shadowDepth === sd.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {sd.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold gc-admin-text block">افکت شیشه‌ای پس‌زمینه (Glass Backdrop Blur)</span>
                  <span className="text-[11px] gc-admin-muted">اعمال تاری پس‌زمینه روی هدر، فوتر و مودال‌ها</span>
                </div>
                <button
                  type="button"
                  onClick={() => updatePalette('glassBlur', !draft.paletteAndSurface.glassBlur)}
                  className={`cursor-pointer ${draft.paletteAndSurface.glassBlur ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                >
                  {draft.paletteAndSurface.glassBlur ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                </button>
              </div>
            </div>
          )}

          {/* 3. HEADER / NAVBAR */}
          {activeSection === 'header' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-4">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">استایل و تایپوگرافی هدر و منوی بالا</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  تنظیم ارتفاع نوار بالا، اندازه نام برند «گیک کلاب»، فونت دکمه‌ها و چسبندگی هدر
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-header-height"
                  label="ارتفاع نوار هدر"
                  value={draft.components.header.heightPx}
                  min={44}
                  max={84}
                  onChange={(v) => updateComponent('header', 'heightPx', v)}
                />
                <RangeRow
                  id="range-header-brand-size"
                  label="اندازه فونت لوگوتایپ (گیک کلاب)"
                  value={draft.components.header.brandFontSizePx}
                  min={14}
                  max={24}
                  step={0.5}
                  onChange={(v) => updateComponent('header', 'brandFontSizePx', v)}
                />
                <RangeRow
                  id="range-header-btn-size"
                  label="اندازه فونت دکمه‌های نوار بالا"
                  value={draft.components.header.navButtonFontSizePx}
                  min={11}
                  max={16}
                  step={0.5}
                  onChange={(v) => updateComponent('header', 'navButtonFontSizePx', v)}
                />
                <RangeRow
                  id="range-header-btn-radius"
                  label="شعاع گردی دکمه‌های هدر"
                  value={draft.components.header.buttonRadiusPx}
                  min={4}
                  max={20}
                  onChange={(v) => updateComponent('header', 'buttonRadiusPx', v)}
                />
              </div>

              <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                <span className="text-xs font-bold gc-admin-text block">وزن فونت دکمه‌های هدر:</span>
                <div className="flex gap-1.5">
                  {([400, 500, 600, 700] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => updateComponent('header', 'navButtonWeight', w)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                        draft.components.header.navButtonWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-2">
                  <span className="text-xs font-bold gc-admin-text">هدر چسبنده هنگام اسکرول (Sticky)</span>
                  <button
                    type="button"
                    onClick={() => updateComponent('header', 'sticky', !draft.components.header.sticky)}
                    className={`cursor-pointer ${draft.components.header.sticky ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                  >
                    {draft.components.header.sticky ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                  </button>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-2">
                  <span className="text-xs font-bold gc-admin-text">تاری پس‌زمینه هدر (Blur)</span>
                  <button
                    type="button"
                    onClick={() => updateComponent('header', 'backdropBlur', !draft.components.header.backdropBlur)}
                    className={`cursor-pointer ${draft.components.header.backdropBlur ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                  >
                    {draft.components.header.backdropBlur ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <ColorPairRow
                  idPrefix="header-bg"
                  title="رنگ پس‌زمینه هدر سایت"
                  darkValue={draft.components.header.backgroundColorDark || '#15181e'}
                  lightValue={draft.components.header.backgroundColorLight || '#ffffff'}
                  onChangeDark={(v) => updateComponent('header', 'backgroundColorDark', v)}
                  onChangeLight={(v) => updateComponent('header', 'backgroundColorLight', v)}
                />
                <ColorPairRow
                  idPrefix="header-border"
                  title="رنگ خط حاشیه پایین هدر"
                  darkValue={draft.components.header.borderColorDark || '#2d323c'}
                  lightValue={draft.components.header.borderColorLight || '#e2e8f0'}
                  onChangeDark={(v) => updateComponent('header', 'borderColorDark', v)}
                  onChangeLight={(v) => updateComponent('header', 'borderColorLight', v)}
                />
              </div>
            </div>
          )}

          {/* 4. FILTER SIDEBAR */}
          {activeSection === 'sidebar' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-4">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">استایل و تایپوگرافی سایدبار فیلترها</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  کنترل عرض سایدبار سمت راست، شعاع گردی کادر، فاصله داخلی و اندازه فونت گزینه‌ها
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-sidebar-width"
                  label="عرض سایدبار در دسکتاپ"
                  value={draft.components.sidebar.widthPx}
                  min={220}
                  max={340}
                  step={4}
                  onChange={(v) => updateComponent('sidebar', 'widthPx', v)}
                />
                <RangeRow
                  id="range-sidebar-radius"
                  label="شعاع گردی پنل سایدبار"
                  value={draft.components.sidebar.radiusPx}
                  min={6}
                  max={28}
                  onChange={(v) => updateComponent('sidebar', 'radiusPx', v)}
                />
                <RangeRow
                  id="range-sidebar-padding"
                  label="فاصله داخلی (Padding)"
                  value={draft.components.sidebar.paddingPx}
                  min={8}
                  max={24}
                  onChange={(v) => updateComponent('sidebar', 'paddingPx', v)}
                />
                <RangeRow
                  id="range-sidebar-title-size"
                  label="اندازه فونت تیتر بخش‌ها"
                  value={draft.components.sidebar.sectionTitleSizePx}
                  min={10}
                  max={16}
                  step={0.5}
                  onChange={(v) => updateComponent('sidebar', 'sectionTitleSizePx', v)}
                />
                <RangeRow
                  id="range-sidebar-item-size"
                  label="اندازه فونت آیتم‌های فیلتر"
                  value={draft.components.sidebar.itemFontSizePx}
                  min={10.5}
                  max={15}
                  step={0.5}
                  onChange={(v) => updateComponent('sidebar', 'itemFontSizePx', v)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">وزن فونت دکمه‌های فیلتر:</span>
                  <div className="flex gap-1.5">
                    {([400, 500, 600, 700] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateComponent('sidebar', 'itemWeight', w)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                          draft.components.sidebar.itemWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-2">
                  <span className="text-xs font-bold gc-admin-text">نمایش سایه برای سایدبار</span>
                  <button
                    type="button"
                    onClick={() => updateComponent('sidebar', 'showShadow', !draft.components.sidebar.showShadow)}
                    className={`cursor-pointer ${draft.components.sidebar.showShadow ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                  >
                    {draft.components.sidebar.showShadow ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                  </button>
                </div>
              </div>

              <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold gc-admin-text block">رنگ پس‌زمینه پنل سایدبار</span>
                    <span className="text-[11px] gc-admin-muted">
                      تنظیم رنگ پس‌زمینه بخش فیلترها و دسته‌بندی در دو حالت تاریک و روشن
                    </span>
                  </div>
                  <button
                    type="button"
                    id="btn-sidebar-bg-match-cards"
                    onClick={() => {
                      updateComponent('sidebar', 'backgroundColorDark', '#1c1f26');
                      updateComponent('sidebar', 'backgroundColorLight', '#f5f8fc');
                    }}
                    className="gc-admin-subtle-btn px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    هم‌رنگ کارت‌های محتوا
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="input-sidebar-bg-dark" className="text-[11px] font-bold gc-admin-muted block">
                      پس‌زمینه حالت تاریک (Dark):
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="input-sidebar-bg-dark"
                        type="color"
                        value={draft.components.sidebar.backgroundColorDark || '#1c1f26'}
                        onChange={(e) => updateComponent('sidebar', 'backgroundColorDark', e.target.value)}
                        className="w-10 h-9 rounded-lg border gc-admin-divider cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={draft.components.sidebar.backgroundColorDark || '#1c1f26'}
                        onChange={(e) => updateComponent('sidebar', 'backgroundColorDark', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="input-sidebar-bg-light" className="text-[11px] font-bold gc-admin-muted block">
                      پس‌زمینه حالت روشن (Light):
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="input-sidebar-bg-light"
                        type="color"
                        value={draft.components.sidebar.backgroundColorLight || '#f5f8fc'}
                        onChange={(e) => updateComponent('sidebar', 'backgroundColorLight', e.target.value)}
                        className="w-10 h-9 rounded-lg border gc-admin-divider cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={draft.components.sidebar.backgroundColorLight || '#f5f8fc'}
                        onChange={(e) => updateComponent('sidebar', 'backgroundColorLight', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <ColorPairRow
                idPrefix="sidebar-border"
                title="رنگ حاشیه کادر سایدبار"
                darkValue={draft.components.sidebar.borderColorDark || '#2d323c'}
                lightValue={draft.components.sidebar.borderColorLight || '#e2e8f0'}
                onChangeDark={(v) => updateComponent('sidebar', 'borderColorDark', v)}
                onChangeLight={(v) => updateComponent('sidebar', 'borderColorLight', v)}
              />

              {/* Sidebar Header Title Box Controls */}
              <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold gc-admin-text block">باکس عنوان هدر سایدبار (فیلترها و دسته‌بندی)</span>
                    <span className="text-[11px] gc-admin-muted">
                      تنظیم رنگ پس‌زمینه، شعاع گردی و تمام‌عرض بودن باکس عنوان بالای سایدبار
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateComponent('sidebar', 'headerBoxFullWidth', !(draft.components.sidebar.headerBoxFullWidth ?? true))
                    }
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                      (draft.components.sidebar.headerBoxFullWidth ?? true) ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <span>{(draft.components.sidebar.headerBoxFullWidth ?? true) ? 'تمام‌عرض: روشن' : 'تمام‌عرض: خاموش'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="input-sidebar-header-box-dark" className="text-[11px] font-bold gc-admin-muted block">
                      پس‌زمینه حالت تاریک (Dark):
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="input-sidebar-header-box-dark"
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(draft.components.sidebar.headerBoxBgDark || '') ? draft.components.sidebar.headerBoxBgDark! : '#1c1f26'}
                        onChange={(e) => updateComponent('sidebar', 'headerBoxBgDark', e.target.value)}
                        className="w-9 h-8 rounded-lg border gc-admin-divider cursor-pointer p-0.5 shrink-0"
                      />
                      <input
                        type="text"
                        value={draft.components.sidebar.headerBoxBgDark ?? 'transparent'}
                        onChange={(e) => updateComponent('sidebar', 'headerBoxBgDark', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="input-sidebar-header-box-light" className="text-[11px] font-bold gc-admin-muted block">
                      پس‌زمینه حالت روشن (Light):
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="input-sidebar-header-box-light"
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(draft.components.sidebar.headerBoxBgLight || '') ? draft.components.sidebar.headerBoxBgLight! : '#f8f5f5'}
                        onChange={(e) => updateComponent('sidebar', 'headerBoxBgLight', e.target.value)}
                        className="w-9 h-8 rounded-lg border gc-admin-divider cursor-pointer p-0.5 shrink-0"
                      />
                      <input
                        type="text"
                        value={draft.components.sidebar.headerBoxBgLight || '#f8f5f5'}
                        onChange={(e) => updateComponent('sidebar', 'headerBoxBgLight', e.target.value)}
                        className="gc-admin-input flex-1 border rounded-xl px-2.5 py-1.5 text-xs font-mono dir-ltr text-left"
                      />
                    </div>
                  </div>
                </div>

                <RangeRow
                  id="range-sidebar-header-box-radius"
                  label="شعاع گردی باکس عنوان سایدبار"
                  value={draft.components.sidebar.headerBoxRadiusPx ?? 8}
                  min={0}
                  max={20}
                  onChange={(v) => updateComponent('sidebar', 'headerBoxRadiusPx', v)}
                />
              </div>
            </div>
          )}

          {/* 5. CONTENT CARDS */}
          {activeSection === 'cards' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-4">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">استایل و تایپوگرافی کارت‌های محتوا</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  تنظیم کامل ظاهر کارت‌های فید: گوشه‌ها، تیتر، توضیحات، نام نویسنده، تگ‌ها و رفتار هاور
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-card-radius"
                  label="شعاع گردی کارت"
                  value={draft.components.cards.radiusPx}
                  min={4}
                  max={28}
                  onChange={(v) => updateComponent('cards', 'radiusPx', v)}
                />
                <RangeRow
                  id="range-card-media-radius"
                  label="شعاع گردی تصویر/ویدیو"
                  value={draft.components.cards.mediaRadiusPx}
                  min={0}
                  max={24}
                  onChange={(v) => updateComponent('cards', 'mediaRadiusPx', v)}
                />
                <RangeRow
                  id="range-card-padding"
                  label="فاصله داخلی بدنه کارت"
                  value={draft.components.cards.paddingPx}
                  min={8}
                  max={24}
                  onChange={(v) => updateComponent('cards', 'paddingPx', v)}
                />
                <RangeRow
                  id="range-card-title-size"
                  label="اندازه فونت تیتر کارت"
                  value={draft.components.cards.titleFontSizePx}
                  min={13}
                  max={22}
                  step={0.5}
                  onChange={(v) => updateComponent('cards', 'titleFontSizePx', v)}
                />
                <RangeRow
                  id="range-card-title-lh"
                  label="ارتفاع خط تیتر کارت"
                  value={draft.components.cards.titleLineHeight}
                  min={1.25}
                  max={2.0}
                  step={0.05}
                  unit="×"
                  onChange={(v) => updateComponent('cards', 'titleLineHeight', v)}
                />
                <RangeRow
                  id="range-card-desc-size"
                  label="اندازه فونت توضیحات هاور"
                  value={draft.components.cards.descFontSizePx}
                  min={10.5}
                  max={16}
                  step={0.5}
                  onChange={(v) => updateComponent('cards', 'descFontSizePx', v)}
                />
                <RangeRow
                  id="range-card-author-size"
                  label="اندازه فونت نام نویسنده / منبع"
                  value={draft.components.cards.authorFontSizePx}
                  min={10}
                  max={15}
                  step={0.5}
                  onChange={(v) => updateComponent('cards', 'authorFontSizePx', v)}
                />
                <RangeRow
                  id="range-card-tag-size"
                  label="اندازه فونت برچسب‌های کارت"
                  value={draft.components.cards.tagFontSizePx}
                  min={9.5}
                  max={14}
                  step={0.5}
                  onChange={(v) => updateComponent('cards', 'tagFontSizePx', v)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">وزن فونت تیتر کارت:</span>
                  <div className="flex gap-1">
                    {([500, 600, 700, 800, 900] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateComponent('cards', 'titleFontWeight', w)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-mono cursor-pointer ${
                          draft.components.cards.titleFontWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">حداکثر خطوط نمایشی تیتر:</span>
                  <div className="flex gap-1.5">
                    {([1, 2, 3, 4] as const).map((cl) => (
                      <button
                        key={cl}
                        type="button"
                        onClick={() => updateComponent('cards', 'titleClamp', cl)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                          draft.components.cards.titleClamp === cl ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {cl} خط
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">افکت هاور کارت (Hover):</span>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'lift', label: 'برجسته‌سازی' },
                      { id: 'border', label: 'حاشیه رنگی' },
                      { id: 'none', label: 'بدون تغییر' }
                    ] as const).map((hf) => (
                      <button
                        key={hf.id}
                        type="button"
                        onClick={() => updateComponent('cards', 'hoverEffect', hf.id)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          draft.components.cards.hoverEffect === hf.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {hf.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold gc-admin-text block">کارت‌های فلت بدون سایه</span>
                    <span className="text-[11px] gc-admin-muted">سبک دیلی مدرن با خط حاشیه تمیز</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateComponent('cards', 'flatShadow', !draft.components.cards.flatShadow)}
                    className={`cursor-pointer ${draft.components.cards.flatShadow ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                  >
                    {draft.components.cards.flatShadow ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <ColorPairRow
                  idPrefix="cards-bg"
                  title="رنگ پس‌زمینه کارت‌های محتوا"
                  darkValue={draft.components.cards.backgroundColorDark || '#1c1f26'}
                  lightValue={draft.components.cards.backgroundColorLight || '#f5f8fc'}
                  onChangeDark={(v) => updateComponent('cards', 'backgroundColorDark', v)}
                  onChangeLight={(v) => updateComponent('cards', 'backgroundColorLight', v)}
                />
                <ColorPairRow
                  idPrefix="cards-border"
                  title="رنگ حاشیه کارت‌های محتوا"
                  darkValue={draft.components.cards.borderColorDark || '#2d323c'}
                  lightValue={draft.components.cards.borderColorLight || '#e2e8f0'}
                  onChangeDark={(v) => updateComponent('cards', 'borderColorDark', v)}
                  onChangeLight={(v) => updateComponent('cards', 'borderColorLight', v)}
                />
                <ColorPairRow
                  idPrefix="cards-title"
                  title="رنگ تیتر کارت‌های محتوا"
                  darkValue={draft.components.cards.titleColorDark || '#ffffff'}
                  lightValue={draft.components.cards.titleColorLight || '#0e1217'}
                  onChangeDark={(v) => updateComponent('cards', 'titleColorDark', v)}
                  onChangeLight={(v) => updateComponent('cards', 'titleColorLight', v)}
                />
              </div>
            </div>
          )}

          {/* 6. BUTTONS & TAGS */}
          {activeSection === 'buttons' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-4">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">استایل دکمه‌ها، فرم‌ها و برچسب‌ها</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  تنظیم شعاع گردی، وزن فونت، تراکم دکمه‌های عملیاتی و شکل تگ‌ها در کل سایت
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-btn-radius"
                  label="شعاع گردی دکمه‌ها"
                  value={draft.components.buttons.radiusPx}
                  min={4}
                  max={24}
                  onChange={(v) => updateComponent('buttons', 'radiusPx', v)}
                />
                <RangeRow
                  id="range-btn-font-size"
                  label="اندازه فونت دکمه‌ها"
                  value={draft.components.buttons.fontSizePx}
                  min={11}
                  max={16}
                  step={0.5}
                  onChange={(v) => updateComponent('buttons', 'fontSizePx', v)}
                />
                <RangeRow
                  id="range-tag-radius"
                  label="شعاع گردی برچسب‌ها (#Tags)"
                  value={draft.components.buttons.tagRadiusPx}
                  min={3}
                  max={20}
                  onChange={(v) => updateComponent('buttons', 'tagRadiusPx', v)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">وزن فونت دکمه‌ها:</span>
                  <div className="flex gap-1.5">
                    {([400, 500, 600, 700] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updateComponent('buttons', 'fontWeight', w)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-mono cursor-pointer ${
                          draft.components.buttons.fontWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="gc-admin-inset p-3.5 rounded-xl space-y-2">
                  <span className="text-xs font-bold gc-admin-text block">فاصله داخلی دکمه‌ها (Density):</span>
                  <div className="flex gap-1.5">
                    {([
                      { id: 'compact', label: 'فشرده' },
                      { id: 'normal', label: 'استاندارد' },
                      { id: 'spacious', label: 'باز' }
                    ] as const).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => updateComponent('buttons', 'density', d.id)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          draft.components.buttons.density === d.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 7. MODALS & ARTICLE READER */}
          {activeSection === 'modals' && (
            <div className="gc-admin-card p-5 rounded-2xl space-y-4">
              <div className="border-b gc-admin-divider pb-3">
                <h5 className="text-sm font-bold gc-admin-text">استایل مودال‌ها و پنجره مطالعه مقاله</h5>
                <p className="text-xs gc-admin-muted mt-0.5">
                  تنظیم عرض کادر مطالعه، اندازه فونت متن مقاله، ارتفاع خط خواندن و شعاع پنجره‌ها
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <RangeRow
                  id="range-modal-radius"
                  label="شعاع گردی پنجره مودال‌ها"
                  value={draft.components.modals.radiusPx}
                  min={8}
                  max={32}
                  onChange={(v) => updateComponent('modals', 'radiusPx', v)}
                />
                <RangeRow
                  id="range-modal-max-width"
                  label="حداکثر عرض پنجره مطالعه"
                  value={draft.components.modals.maxWidthPx}
                  min={720}
                  max={1280}
                  step={16}
                  onChange={(v) => updateComponent('modals', 'maxWidthPx', v)}
                />
                <RangeRow
                  id="range-modal-title-size"
                  label="اندازه فونت تیتر در مودال"
                  value={draft.components.modals.titleFontSizePx}
                  min={16}
                  max={30}
                  step={0.5}
                  onChange={(v) => updateComponent('modals', 'titleFontSizePx', v)}
                />
                <RangeRow
                  id="range-modal-body-size"
                  label="اندازه فونت متن مقاله / کپشن"
                  value={draft.components.modals.articleBodyFontSizePx}
                  min={13}
                  max={20}
                  step={0.5}
                  onChange={(v) => updateComponent('modals', 'articleBodyFontSizePx', v)}
                />
                <RangeRow
                  id="range-modal-body-lh"
                  label="ارتفاع خط مطالعه مقاله"
                  value={draft.components.modals.articleLineHeight}
                  min={1.5}
                  max={2.4}
                  step={0.05}
                  unit="×"
                  onChange={(v) => updateComponent('modals', 'articleLineHeight', v)}
                />
              </div>

              <div className="gc-admin-inset p-3.5 rounded-xl flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold gc-admin-text block">تاری پس‌زمینه مودال (Backdrop Blur)</span>
                  <span className="text-[11px] gc-admin-muted">محو شدن پس‌زمینه فید هنگام باز بودن مودال</span>
                </div>
                <button
                  type="button"
                  onClick={() => updateComponent('modals', 'backdropBlur', !draft.components.modals.backdropBlur)}
                  className={`cursor-pointer ${draft.components.modals.backdropBlur ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                >
                  {draft.components.modals.backdropBlur ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <ColorPairRow
                  idPrefix="modals-bg"
                  title="رنگ پس‌زمینه مودال‌ها و پنجره مقاله"
                  darkValue={draft.components.modals.backgroundColorDark || '#0f172a'}
                  lightValue={draft.components.modals.backgroundColorLight || '#ffffff'}
                  onChangeDark={(v) => updateComponent('modals', 'backgroundColorDark', v)}
                  onChangeLight={(v) => updateComponent('modals', 'backgroundColorLight', v)}
                />
                <ColorPairRow
                  idPrefix="modals-border"
                  title="رنگ حاشیه مودال‌ها"
                  darkValue={draft.components.modals.borderColorDark || '#334155'}
                  lightValue={draft.components.modals.borderColorLight || '#e2e8f0'}
                  onChangeDark={(v) => updateComponent('modals', 'borderColorDark', v)}
                  onChangeLight={(v) => updateComponent('modals', 'borderColorLight', v)}
                />
              </div>
            </div>
          )}

          {/* 8. PROFILE, FOOTER & ADMIN */}
          {activeSection === 'layout_other' && (
            <div className="space-y-4">
              {/* Profile Page Settings */}
              <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                <div className="border-b gc-admin-divider pb-3">
                  <h5 className="text-sm font-bold gc-admin-text">صفحه کاربری (Profile Page) و کارت‌های آمار</h5>
                  <p className="text-xs gc-admin-muted mt-0.5">
                    تنظیم کامل رنگ هدر، بدنه، کارت‌های آمار، تمام‌عرض بودن و تایپوگرافی صفحه کاربری
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <RangeRow
                    id="range-profile-radius"
                    label="شعاع گردی قاب صفحه کاربری"
                    value={draft.components.profile.radiusPx}
                    min={8}
                    max={30}
                    onChange={(v) => updateComponent('profile', 'radiusPx', v)}
                  />
                  <RangeRow
                    id="range-profile-card-radius"
                    label="شعاع گردی کارت‌های داخلی پروفایل"
                    value={draft.components.profile.cardRadiusPx}
                    min={6}
                    max={28}
                    onChange={(v) => updateComponent('profile', 'cardRadiusPx', v)}
                  />
                  <RangeRow
                    id="range-profile-sidebar-w"
                    label="عرض منوی کناری صفحه کاربری"
                    value={draft.components.profile.sidebarWidthPx}
                    min={220}
                    max={340}
                    step={4}
                    onChange={(v) => updateComponent('profile', 'sidebarWidthPx', v)}
                  />
                  <RangeRow
                    id="range-profile-heading-size"
                    label="اندازه فونت نام کاربر در هدر"
                    value={draft.components.profile.headingFontSizePx}
                    min={14}
                    max={24}
                    step={0.5}
                    onChange={(v) => updateComponent('profile', 'headingFontSizePx', v)}
                  />
                  <RangeRow
                    id="range-profile-nav-size"
                    label="اندازه فونت دکمه‌های منوی کاربری"
                    value={draft.components.profile.navItemFontSizePx}
                    min={11}
                    max={16}
                    step={0.5}
                    onChange={(v) => updateComponent('profile', 'navItemFontSizePx', v)}
                  />
                  <RangeRow
                    id="range-profile-stat-radius"
                    label="شعاع گردی کارت‌های آمار پروفایل"
                    value={draft.components.profile.statCardRadiusPx ?? 12}
                    min={4}
                    max={24}
                    onChange={(v) => updateComponent('profile', 'statCardRadiusPx', v)}
                  />
                  <RangeRow
                    id="range-profile-stat-label-size"
                    label="اندازه فونت عنوان کارت‌های آمار"
                    value={draft.components.profile.statLabelFontSizePx ?? 11}
                    min={9}
                    max={15}
                    step={0.5}
                    onChange={(v) => updateComponent('profile', 'statLabelFontSizePx', v)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="gc-admin-inset p-3 rounded-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-bold gc-admin-text">صفحه کاربری تمام‌عرض</span>
                    <button
                      type="button"
                      onClick={() => updateComponent('profile', 'fullWidthPage', !(draft.components.profile.fullWidthPage ?? true))}
                      className={`cursor-pointer ${(draft.components.profile.fullWidthPage ?? true) ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                    >
                      {(draft.components.profile.fullWidthPage ?? true) ? <ToggleRight className="w-7 h-7" /> : <ToggleLeft className="w-7 h-7" />}
                    </button>
                  </div>
                  <div className="gc-admin-inset p-3 rounded-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-bold gc-admin-text">فرم انتقادات تمام‌عرض</span>
                    <button
                      type="button"
                      onClick={() => updateComponent('profile', 'fullWidthFeedbackForm', !(draft.components.profile.fullWidthFeedbackForm ?? true))}
                      className={`cursor-pointer ${(draft.components.profile.fullWidthFeedbackForm ?? true) ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                    >
                      {(draft.components.profile.fullWidthFeedbackForm ?? true) ? <ToggleRight className="w-7 h-7" /> : <ToggleLeft className="w-7 h-7" />}
                    </button>
                  </div>
                  <div className="gc-admin-inset p-3 rounded-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-bold gc-admin-text">عنوان کارت‌های آمار بولد</span>
                    <button
                      type="button"
                      onClick={() => updateComponent('profile', 'statLabelBold', !(draft.components.profile.statLabelBold ?? true))}
                      className={`cursor-pointer ${(draft.components.profile.statLabelBold ?? true) ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                    >
                      {(draft.components.profile.statLabelBold ?? true) ? <ToggleRight className="w-7 h-7" /> : <ToggleLeft className="w-7 h-7" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <ColorPairRow
                    idPrefix="profile-header-bg"
                    title="رنگ پس‌زمینه هدر صفحه کاربری"
                    darkValue={draft.components.profile.headerBgDark || '#0f172a'}
                    lightValue={draft.components.profile.headerBgLight || '#f5f5f5'}
                    onChangeDark={(v) => updateComponent('profile', 'headerBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'headerBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-header-border"
                    title="رنگ خط حاشیه هدر صفحه کاربری"
                    darkValue={draft.components.profile.headerBorderDark || '#1e293b'}
                    lightValue={draft.components.profile.headerBorderLight || '#e2caca'}
                    onChangeDark={(v) => updateComponent('profile', 'headerBorderDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'headerBorderLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-shell-bg"
                    title="رنگ پس‌زمینه بدنه صفحه کاربری"
                    darkValue={draft.components.profile.shellBgDark || '#0f172a'}
                    lightValue={draft.components.profile.shellBgLight || '#ffffff'}
                    onChangeDark={(v) => updateComponent('profile', 'shellBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'shellBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-sidebar-bg"
                    title="رنگ پس‌زمینه منوی کناری صفحه کاربری"
                    darkValue={draft.components.profile.sidebarBgDark || '#0f172a'}
                    lightValue={draft.components.profile.sidebarBgLight || '#f8fafc'}
                    onChangeDark={(v) => updateComponent('profile', 'sidebarBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'sidebarBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-stat-neutral"
                    title="پس‌زمینه سالید کارت آمار «کل پست‌ها»"
                    darkValue={draft.components.profile.statNeutralBgDark || '#1e293b'}
                    lightValue={draft.components.profile.statNeutralBgLight || '#f1f5f9'}
                    onChangeDark={(v) => updateComponent('profile', 'statNeutralBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'statNeutralBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-stat-likes"
                    title="پس‌زمینه سالید کارت آمار «مجموع لایک‌ها»"
                    darkValue={draft.components.profile.statLikesBgDark || '#022c22'}
                    lightValue={draft.components.profile.statLikesBgLight || '#ecfdf5'}
                    onChangeDark={(v) => updateComponent('profile', 'statLikesBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'statLikesBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-stat-dislikes"
                    title="پس‌زمینه سالید کارت آمار «مجموع دیس‌لایک‌ها»"
                    darkValue={draft.components.profile.statDislikesBgDark || '#4c0519'}
                    lightValue={draft.components.profile.statDislikesBgLight || '#fff1f2'}
                    onChangeDark={(v) => updateComponent('profile', 'statDislikesBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'statDislikesBgLight', v)}
                  />
                  <ColorPairRow
                    idPrefix="profile-stat-score"
                    title="پس‌زمینه سالید کارت آمار «امتیاز خالص»"
                    darkValue={draft.components.profile.statScoreBgDark || '#451a03'}
                    lightValue={draft.components.profile.statScoreBgLight || '#fffbeb'}
                    onChangeDark={(v) => updateComponent('profile', 'statScoreBgDark', v)}
                    onChangeLight={(v) => updateComponent('profile', 'statScoreBgLight', v)}
                  />
                </div>
              </div>

              {/* Footer Settings */}
              <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                <div className="border-b gc-admin-divider pb-3">
                  <h5 className="text-sm font-bold gc-admin-text">فوتر سایت (Footer)</h5>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <RangeRow
                    id="range-footer-py"
                    label="فاصله عمودی فوتر"
                    value={draft.components.footer.paddingYPx}
                    min={8}
                    max={40}
                    onChange={(v) => updateComponent('footer', 'paddingYPx', v)}
                  />
                  <RangeRow
                    id="range-footer-font-size"
                    label="اندازه فونت فوتر"
                    value={draft.components.footer.fontSizePx}
                    min={10.5}
                    max={15}
                    step={0.5}
                    onChange={(v) => updateComponent('footer', 'fontSizePx', v)}
                  />
                  <RangeRow
                    id="range-footer-border"
                    label="ضخامت خط بالای فوتر"
                    value={draft.components.footer.borderWidthPx}
                    min={0}
                    max={4}
                    onChange={(v) => updateComponent('footer', 'borderWidthPx', v)}
                  />
                  <RangeRow
                    id="range-footer-icon-size"
                    label="اندازه آیکون برند در فوتر"
                    value={draft.components.footer.brandIconSizePx ?? 48}
                    min={24}
                    max={72}
                    step={2}
                    onChange={(v) => updateComponent('footer', 'brandIconSizePx', v)}
                  />
                </div>
                <ColorPairRow
                  idPrefix="footer-bg"
                  title="رنگ پس‌زمینه فوتر سایت"
                  darkValue={draft.components.footer.backgroundColorDark || '#15181e'}
                  lightValue={draft.components.footer.backgroundColorLight || '#ffffff'}
                  onChangeDark={(v) => updateComponent('footer', 'backgroundColorDark', v)}
                  onChangeLight={(v) => updateComponent('footer', 'backgroundColorLight', v)}
                />
              </div>

              {/* Admin Panel Settings */}
              <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                <div className="border-b gc-admin-divider pb-3">
                  <h5 className="text-sm font-bold gc-admin-text">پنل مدیریت (Admin Panel)</h5>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <RangeRow
                    id="range-admin-font-size"
                    label="اندازه فونت پایه پنل ادمین"
                    value={draft.components.admin.bodyFontSizePx}
                    min={12}
                    max={17}
                    step={0.5}
                    onChange={(v) => updateComponent('admin', 'bodyFontSizePx', v)}
                  />
                  <RangeRow
                    id="range-admin-line-height"
                    label="ارتفاع خط متون پنل ادمین"
                    value={draft.components.admin.lineHeight}
                    min={1.5}
                    max={2.25}
                    step={0.05}
                    unit="×"
                    onChange={(v) => updateComponent('admin', 'lineHeight', v)}
                  />
                  <RangeRow
                    id="range-admin-card-radius"
                    label="شعاع گردی کارت‌های پنل"
                    value={draft.components.admin.cardRadiusPx}
                    min={6}
                    max={26}
                    onChange={(v) => updateComponent('admin', 'cardRadiusPx', v)}
                  />
                  <RangeRow
                    id="range-admin-sidebar-w"
                    label="عرض منوی سایدبار ادمین"
                    value={draft.components.admin.sidebarWidthPx}
                    min={210}
                    max={320}
                    step={4}
                    onChange={(v) => updateComponent('admin', 'sidebarWidthPx', v)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* 9. CUSTOM & NEWLY REGISTERED COMPONENTS */}
          {activeSection === 'custom_components' && (
            <div className="space-y-4">
              <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                <div className="border-b gc-admin-divider pb-3">
                  <h5 className="text-sm font-bold gc-admin-text">مدیریت رنگ و استایل کامپوننت‌های جدید و سفارشی</h5>
                  <p className="text-xs gc-admin-muted mt-0.5 leading-relaxed">
                    تمام کامپوننت‌های جدید سایت به‌طور خودکار در این فهرست ثبت می‌شوند و همچنین می‌توانید هر سلکتور جدیدی را مستقیماً به این لیست اضافه و شخصی‌سازی کنید.
                  </p>
                </div>

                {/* Add New Component Registry Form */}
                <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                  <span className="text-xs font-bold gc-admin-text block">+ افزودن کامپوننت جدید به تنظیمات استایل</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      value={newCompName}
                      onChange={(e) => setNewCompName(e.target.value)}
                      placeholder="نام کامپوننت (مثلاً: باکس پیشنهاد)"
                      className="gc-admin-input border rounded-xl px-3 py-2 text-xs outline-none"
                    />
                    <input
                      type="text"
                      value={newCompSelector}
                      onChange={(e) => setNewCompSelector(e.target.value)}
                      placeholder="سلکتور CSS (مثلاً: .my-widget)"
                      className="gc-admin-input border rounded-xl px-3 py-2 text-xs font-mono dir-ltr text-left outline-none"
                    />
                    <input
                      type="text"
                      value={newCompDesc}
                      onChange={(e) => setNewCompDesc(e.target.value)}
                      placeholder="توضیح کوتاه (اختیاری)"
                      className="gc-admin-input border rounded-xl px-3 py-2 text-xs outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddCustomComponent}
                      disabled={!newCompName.trim() || !newCompSelector.trim()}
                      className="gc-admin-primary-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>افزودن کامپوننت</span>
                    </button>
                  </div>
                </div>

                {/* Registered Components List */}
                <div className="space-y-4">
                  {(draft.components.customComponents || []).map((comp) => {
                    const isBuiltIn = DEFAULT_CUSTOM_COMPONENTS.some((d) => d.id === comp.id);
                    return (
                      <div key={comp.id} className="gc-admin-inset p-4 rounded-2xl space-y-3 border gc-admin-divider">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b gc-admin-divider pb-2.5">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold gc-admin-text">{comp.name}</span>
                              <code className="text-[11px] font-mono px-2 py-0.5 rounded-md gc-admin-meta-badge dir-ltr">
                                {comp.selector}
                              </code>
                            </div>
                            {comp.description && (
                              <p className="text-[11px] gc-admin-muted mt-0.5">{comp.description}</p>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateCustomComponent(comp.id, { enabled: !comp.enabled })}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                                comp.enabled ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                              }`}
                            >
                              <span>{comp.enabled ? 'فعال' : 'غیرفعال'}</span>
                            </button>
                            {!isBuiltIn && (
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomComponent(comp.id)}
                                className="gc-admin-secondary-btn p-1.5 rounded-lg cursor-pointer"
                                title="حذف کامپوننت سفارشی"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5">
                          <ColorPairRow
                            idPrefix={`custom-${comp.id}-bg`}
                            title="رنگ پس‌زمینه"
                            darkValue={comp.bgDark}
                            lightValue={comp.bgLight}
                            onChangeDark={(v) => updateCustomComponent(comp.id, { bgDark: v })}
                            onChangeLight={(v) => updateCustomComponent(comp.id, { bgLight: v })}
                          />
                          <ColorPairRow
                            idPrefix={`custom-${comp.id}-text`}
                            title="رنگ متن"
                            darkValue={comp.textDark}
                            lightValue={comp.textLight}
                            onChangeDark={(v) => updateCustomComponent(comp.id, { textDark: v })}
                            onChangeLight={(v) => updateCustomComponent(comp.id, { textLight: v })}
                          />
                          <ColorPairRow
                            idPrefix={`custom-${comp.id}-border`}
                            title="رنگ حاشیه (Border)"
                            darkValue={comp.borderDark}
                            lightValue={comp.borderLight}
                            onChangeDark={(v) => updateCustomComponent(comp.id, { borderDark: v })}
                            onChangeLight={(v) => updateCustomComponent(comp.id, { borderLight: v })}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <RangeRow
                            id={`range-custom-${comp.id}-radius`}
                            label="شعاع گردی"
                            value={comp.radiusPx}
                            min={0}
                            max={32}
                            onChange={(v) => updateCustomComponent(comp.id, { radiusPx: v })}
                          />
                          <RangeRow
                            id={`range-custom-${comp.id}-size`}
                            label="اندازه فونت"
                            value={comp.fontSizePx}
                            min={10}
                            max={24}
                            step={0.5}
                            onChange={(v) => updateCustomComponent(comp.id, { fontSizePx: v })}
                          />
                          <RangeRow
                            id={`range-custom-${comp.id}-pad`}
                            label="فاصله داخلی (Padding)"
                            value={comp.paddingPx}
                            min={0}
                            max={40}
                            onChange={(v) => updateCustomComponent(comp.id, { paddingPx: v })}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] font-bold gc-admin-muted">وزن فونت:</span>
                          <div className="flex gap-1.5">
                            {([400, 500, 600, 700, 800] as const).map((w) => (
                              <button
                                key={w}
                                type="button"
                                onClick={() => updateCustomComponent(comp.id, { fontWeight: w })}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${
                                  comp.fontWeight === w ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                                }`}
                              >
                                {w}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Live Component Preview Canvas */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 space-y-3">
          <div className="gc-admin-card p-4 rounded-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b gc-admin-divider pb-2.5">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 gc-admin-accent-text" />
                <h5 className="text-xs sm:text-sm font-bold gc-admin-text">پیش‌نمایش زنده کامپوننت‌ها</h5>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewMode('dark')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    previewMode === 'dark' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span>تاریک</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('light')}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    previewMode === 'light' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                  }`}
                >
                  <Sun className="w-3 h-3" />
                  <span>روشن</span>
                </button>
              </div>
            </div>

            {/* Scoped Preview Box */}
            <div
              className="rounded-2xl overflow-hidden border space-y-3 p-3 transition-colors"
              style={{
                backgroundColor: pv.bg,
                borderColor: pv.border,
                color: pv.text,
                fontFamily: bodyFontObj.cssFamily,
                fontSize: `${draft.globalTypography.baseFontSizePx}px`,
                lineHeight: draft.globalTypography.bodyLineHeight,
                fontWeight: draft.globalTypography.bodyFontWeight
              }}
            >
              {/* 1. Preview Header */}
              <div
                className="flex items-center justify-between px-3 border-b"
                style={{
                  height: `${Math.min(64, Math.max(40, draft.components.header.heightPx * 0.85))}px`,
                  borderColor: pv.headerBorder,
                  backgroundColor: pv.headerBg
                }}
              >
                <span
                  style={{
                    fontFamily: headingFontObj.cssFamily,
                    fontSize: `${draft.components.header.brandFontSizePx}px`,
                    fontWeight: draft.globalTypography.headingFontWeight,
                    color: pv.text
                  }}
                >
                  گیک کلاب
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className="px-2.5 py-1 border"
                    style={{
                      backgroundColor: pv.card,
                      borderColor: pv.border,
                      color: pv.muted,
                      fontSize: `${draft.components.header.navButtonFontSizePx}px`,
                      fontWeight: draft.components.header.navButtonWeight,
                      borderRadius: `${draft.components.header.buttonRadiusPx}px`
                    }}
                  >
                    حساب کاربری
                  </span>
                  <span
                    className="px-2.5 py-1 text-white"
                    style={{
                      backgroundColor: accent,
                      fontSize: `${draft.components.header.navButtonFontSizePx}px`,
                      fontWeight: draft.components.header.navButtonWeight,
                      borderRadius: `${draft.components.header.buttonRadiusPx}px`
                    }}
                  >
                    ارسال محتوا
                  </span>
                </div>
              </div>

              {/* 2. Preview Sidebar Chip Strip + Content Card */}
              <div className="grid grid-cols-12 gap-2.5 items-start">
                {/* Mini Sidebar Preview */}
                <div
                  className="col-span-4 border space-y-1.5"
                  style={{
                    backgroundColor: pv.sidebar,
                    borderColor: pv.sidebarBorder,
                    borderRadius: `${draft.components.sidebar.radiusPx}px`,
                    padding: `${Math.max(8, draft.components.sidebar.paddingPx * 0.7)}px`
                  }}
                >
                  <div
                    className="px-1.5 py-1"
                    style={{
                      backgroundColor: pv.sidebarHeaderBox,
                      borderRadius: `${draft.components.sidebar.headerBoxRadiusPx ?? 8}px`,
                      fontFamily: headingFontObj.cssFamily,
                      fontSize: `${draft.components.sidebar.sectionTitleSizePx}px`,
                      fontWeight: draft.globalTypography.headingFontWeight,
                      color: pv.text
                    }}
                  >
                    دسته‌بندی
                  </div>
                  <div
                    className="px-2 py-1 text-white truncate"
                    style={{
                      backgroundColor: accent,
                      borderRadius: `${draft.components.buttons.radiusPx}px`,
                      fontSize: `${draft.components.sidebar.itemFontSizePx}px`,
                      fontWeight: draft.components.sidebar.itemWeight
                    }}
                  >
                    هوش مصنوعی
                  </div>
                  <div
                    className="px-2 py-1 truncate"
                    style={{
                      color: pv.muted,
                      borderRadius: `${draft.components.buttons.radiusPx}px`,
                      fontSize: `${draft.components.sidebar.itemFontSizePx}px`,
                      fontWeight: draft.components.sidebar.itemWeight
                    }}
                  >
                    برنامه‌نویسی
                  </div>
                </div>

                {/* Mini Content Card Preview */}
                <div
                  className="col-span-8 border overflow-hidden"
                  style={{
                    backgroundColor: pv.card,
                    borderColor: pv.cardBorder,
                    borderRadius: `${draft.components.cards.radiusPx}px`
                  }}
                >
                  <div
                    className="h-20 m-2 flex items-center justify-center text-xs font-bold text-white"
                    style={{
                      borderRadius: `${draft.components.cards.mediaRadiusPx}px`,
                      backgroundColor: accent
                    }}
                  >
                    پیش‌نمایش تصویر کاور
                  </div>
                  <div style={{ padding: `${Math.max(8, draft.components.cards.paddingPx * 0.85)}px` }} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        style={{
                          fontSize: `${draft.components.cards.authorFontSizePx}px`,
                          color: pv.text,
                          fontWeight: 600
                        }}
                      >
                        محمد رضایی
                      </span>
                      <span
                        style={{
                          fontFamily: monoFontObj.cssFamily,
                          fontSize: `${Math.max(10, draft.components.cards.authorFontSizePx - 1)}px`,
                          color: pv.muted
                        }}
                      >
                        14:20
                      </span>
                    </div>

                    <div
                      style={{
                        fontFamily: headingFontObj.cssFamily,
                        fontSize: `${draft.components.cards.titleFontSizePx}px`,
                        fontWeight: draft.components.cards.titleFontWeight,
                        lineHeight: draft.components.cards.titleLineHeight,
                        color: pv.cardTitle
                      }}
                    >
                      راهنمای جامع معماری سیستم‌های مدرن وب در سال جدید
                    </div>

                    <div
                      style={{
                        fontSize: `${draft.components.cards.descFontSizePx}px`,
                        color: pv.muted
                      }}
                    >
                      بررسی نکات کلیدی عملکرد، تایپوگرافی خوانا و تجربه کاربری استاندارد.
                    </div>

                    <div className="flex flex-wrap gap-1 pt-0.5">
                      <span
                        className="px-2 py-0.5 border"
                        style={{
                          backgroundColor: pv.inset,
                          borderColor: pv.border,
                          color: pv.muted,
                          fontSize: `${draft.components.cards.tagFontSizePx}px`,
                          borderRadius: `${draft.components.buttons.tagRadiusPx}px`
                        }}
                      >
                        #تایپوگرافی
                      </span>
                      <span
                        className="px-2 py-0.5 border"
                        style={{
                          backgroundColor: pv.inset,
                          borderColor: pv.border,
                          color: pv.muted,
                          fontSize: `${draft.components.cards.tagFontSizePx}px`,
                          borderRadius: `${draft.components.buttons.tagRadiusPx}px`
                        }}
                      >
                        #فرانت_اند
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t" style={{ borderColor: pv.border }}>
                      <span
                        className="px-2 py-1 text-white"
                        style={{
                          backgroundColor: accent,
                          borderRadius: `${draft.components.buttons.radiusPx}px`,
                          fontSize: `${draft.components.buttons.fontSizePx}px`,
                          fontWeight: draft.components.buttons.fontWeight
                        }}
                      >
                        دکمه اصلی
                      </span>
                      <span
                        className="tabular-nums"
                        style={{
                          fontFamily: monoFontObj.cssFamily,
                          fontSize: `${draft.components.buttons.fontSizePx}px`,
                          color: pv.muted
                        }}
                      >
                        +128
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Preview Article Reader Modal Snippet */}
              <div
                className="border p-3 space-y-1.5"
                style={{
                  backgroundColor: pv.inset,
                  borderColor: pv.border,
                  borderRadius: `${Math.min(24, draft.components.modals.radiusPx)}px`
                }}
              >
                <div
                  style={{
                    fontFamily: headingFontObj.cssFamily,
                    fontSize: `${Math.min(22, draft.components.modals.titleFontSizePx * 0.8)}px`,
                    fontWeight: draft.globalTypography.headingFontWeight,
                    color: pv.text
                  }}
                >
                  متن نمونه در مودال مطالعه مقاله
                </div>
                <p
                  style={{
                    fontFamily: bodyFontObj.cssFamily,
                    fontSize: `${draft.components.modals.articleBodyFontSizePx}px`,
                    lineHeight: draft.components.modals.articleLineHeight,
                    color: pv.muted
                  }}
                >
                  تنظیم دقیق ارتفاع خط و اندازه قلم باعث می‌شود خوانندگان بدون خستگی چشم مقالات تخصصی را تا انتها مطالعه کنند.
                </p>
                <div
                  className="px-2.5 py-1.5 rounded-lg border text-[11px] dir-ltr text-left"
                  style={{
                    fontFamily: monoFontObj.cssFamily,
                    backgroundColor: pv.bg,
                    borderColor: pv.border,
                    color: pv.text
                  }}
                >
                  const score = (likes - dislikes); // 1024 pts
                </div>
              </div>

              {/* 4. Preview Footer */}
              <div
                className="flex items-center justify-between px-2 border-t"
                style={{
                  backgroundColor: pv.footerBg,
                  borderColor: pv.border,
                  borderTopWidth: `${draft.components.footer.borderWidthPx}px`,
                  paddingTop: `${Math.max(6, draft.components.footer.paddingYPx * 0.5)}px`,
                  paddingBottom: `${Math.max(4, draft.components.footer.paddingYPx * 0.35)}px`,
                  fontSize: `${draft.components.footer.fontSizePx}px`,
                  color: pv.muted
                }}
              >
                <span>گیک کلاب - پلتفرم اشتراک محتوا</span>
                <span style={{ color: accent }}>بازگشت به بالا ↑</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
