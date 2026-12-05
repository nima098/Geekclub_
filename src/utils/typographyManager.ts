import {
  DEFAULT_TYPOGRAPHY_SETTINGS,
  DEFAULT_CUSTOM_COMPONENTS,
  MONO_FONT_OPTIONS,
  PERSIAN_FONT_OPTIONS,
  PersianFontFamilyId,
  MonoFontFamilyId,
  TypographyAndStyleSettings,
  ComponentCustomStyleEntry
} from '../types/content';

export interface TypographyStylePreset {
  id: string;
  label: string;
  description: string;
  settings: TypographyAndStyleSettings;
}

function cloneDefault(): TypographyAndStyleSettings {
  return JSON.parse(JSON.stringify(DEFAULT_TYPOGRAPHY_SETTINGS)) as TypographyAndStyleSettings;
}

function normalizeCustomComponents(
  rawList?: ComponentCustomStyleEntry[] | null
): ComponentCustomStyleEntry[] {
  const defaults = DEFAULT_CUSTOM_COMPONENTS.map((d) => ({ ...d }));
  if (!Array.isArray(rawList) || rawList.length === 0) return defaults;

  const byId = new Map<string, ComponentCustomStyleEntry>();
  defaults.forEach((d) => byId.set(d.id, d));

  for (const item of rawList) {
    if (!item || typeof item !== 'object' || !item.id || !item.selector) continue;
    const existing = byId.get(item.id);
    if (existing) {
      byId.set(item.id, { ...existing, ...item });
    } else {
      byId.set(item.id, {
        id: String(item.id),
        name: String(item.name || item.selector),
        selector: String(item.selector),
        description: item.description ? String(item.description) : undefined,
        enabled: item.enabled ?? true,
        bgDark: item.bgDark || '#15181e',
        bgLight: item.bgLight || '#ffffff',
        textDark: item.textDark || '#f1f5f9',
        textLight: item.textLight || '#0f172a',
        borderDark: item.borderDark || '#2d323c',
        borderLight: item.borderLight || '#e2e8f0',
        radiusPx: typeof item.radiusPx === 'number' ? item.radiusPx : 16,
        fontSizePx: typeof item.fontSizePx === 'number' ? item.fontSizePx : 14,
        fontWeight: ([400, 500, 600, 700, 800].includes(Number(item.fontWeight)) ? Number(item.fontWeight) : 500) as ComponentCustomStyleEntry['fontWeight'],
        paddingPx: typeof item.paddingPx === 'number' ? item.paddingPx : 16
      });
    }
  }

  return Array.from(byId.values());
}

export function normalizeTypographySettings(
  raw?: Partial<TypographyAndStyleSettings> | null
): TypographyAndStyleSettings {
  const base = cloneDefault();
  if (!raw || typeof raw !== 'object') return base;

  return {
    enabled: raw.enabled ?? base.enabled,
    globalTypography: {
      ...base.globalTypography,
      ...(raw.globalTypography || {})
    },
    paletteAndSurface: {
      ...base.paletteAndSurface,
      ...(raw.paletteAndSurface || {})
    },
    components: {
      header: { ...base.components.header, ...(raw.components?.header || {}) },
      sidebar: { ...base.components.sidebar, ...(raw.components?.sidebar || {}) },
      cards: { ...base.components.cards, ...(raw.components?.cards || {}) },
      buttons: { ...base.components.buttons, ...(raw.components?.buttons || {}) },
      modals: { ...base.components.modals, ...(raw.components?.modals || {}) },
      profile: { ...base.components.profile, ...(raw.components?.profile || {}) },
      footer: { ...base.components.footer, ...(raw.components?.footer || {}) },
      admin: { ...base.components.admin, ...(raw.components?.admin || {}) },
      customComponents: normalizeCustomComponents(raw.components?.customComponents)
    }
  };
}

export function getPersianFontOption(id: PersianFontFamilyId) {
  return PERSIAN_FONT_OPTIONS.find((f) => f.id === id) || PERSIAN_FONT_OPTIONS[0];
}

export function getMonoFontOption(id: MonoFontFamilyId) {
  return MONO_FONT_OPTIONS.find((f) => f.id === id) || MONO_FONT_OPTIONS[0];
}

export function computeHoverColor(hex: string): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#0062b3';
  const r = Math.max(0, parseInt(clean.slice(0, 2), 16) - 24);
  const g = Math.max(0, parseInt(clean.slice(2, 4), 16) - 24);
  const b = Math.max(0, parseInt(clean.slice(4, 6), 16) - 24);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(0, 119, 217, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const TYPOGRAPHY_STYLE_PRESETS: TypographyStylePreset[] = [
  {
    id: 'daily-modern',
    label: 'دیلی مدرن استاندارد',
    description: 'وزیرمتن، کارت‌های فلت ۱۶ پیکسلی، کنتراست کربنی و آبی #0077d9',
    settings: cloneDefault()
  },
  {
    id: 'editorial-reading',
    label: 'تحریریه و مطالعه عمیق',
    description: 'فونت ساحل، ارتفاع خط بازتر، تیترهای شاخص و مودال مقاله عریض‌تر',
    settings: (() => {
      const s = cloneDefault();
      s.globalTypography.fontFamily = 'sahel';
      s.globalTypography.headingFontFamily = 'estedad';
      s.globalTypography.baseFontSizePx = 15;
      s.globalTypography.bodyLineHeight = 1.95;
      s.globalTypography.headingFontWeight = 800;
      s.globalTypography.headingScale = 'large';
      s.components.cards.titleFontSizePx = 17.5;
      s.components.cards.titleLineHeight = 1.65;
      s.components.cards.titleClamp = 3;
      s.components.cards.descFontSizePx = 13;
      s.components.modals.articleBodyFontSizePx = 16.5;
      s.components.modals.articleLineHeight = 2.15;
      s.components.modals.maxWidthPx = 960;
      return s;
    })()
  },
  {
    id: 'compact-pro',
    label: 'فشرده و داده‌محور',
    description: 'فونت شبنم، تراکم بالا، دکمه‌های جمع‌وجور و نمایش بیشتر محتوا در صفحه',
    settings: (() => {
      const s = cloneDefault();
      s.globalTypography.fontFamily = 'shabnam';
      s.globalTypography.headingFontFamily = 'shabnam';
      s.globalTypography.baseFontSizePx = 13.5;
      s.globalTypography.bodyLineHeight = 1.6;
      s.globalTypography.headingScale = 'compact';
      s.components.header.heightPx = 50;
      s.components.sidebar.widthPx = 244;
      s.components.sidebar.paddingPx = 10;
      s.components.cards.radiusPx = 12;
      s.components.cards.paddingPx = 11;
      s.components.cards.titleFontSizePx = 14.5;
      s.components.buttons.density = 'compact';
      s.components.buttons.radiusPx = 8;
      return s;
    })()
  },
  {
    id: 'rounded-modern',
    label: 'مدرن و نرم (استعداد)',
    description: 'فونت استعداد، گوشه‌های نرم‌تر، سایه‌های لطیف و تایپوگرافی هندسی',
    settings: (() => {
      const s = cloneDefault();
      s.globalTypography.fontFamily = 'estedad';
      s.globalTypography.headingFontFamily = 'estedad';
      s.globalTypography.headingFontWeight = 800;
      s.paletteAndSurface.shadowDepth = 'soft';
      s.components.cards.radiusPx = 22;
      s.components.cards.mediaRadiusPx = 16;
      s.components.cards.flatShadow = false;
      s.components.sidebar.radiusPx = 22;
      s.components.sidebar.showShadow = true;
      s.components.buttons.radiusPx = 12;
      s.components.buttons.tagRadiusPx = 10;
      s.components.modals.radiusPx = 26;
      return s;
    })()
  }
];

function ensureFontLinkElement(id: string, href?: string) {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (!href) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    if (existing.href !== href) {
      existing.href = href;
    }
    return;
  }
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

export function buildTypographyCss(settings: TypographyAndStyleSettings): string {
  const { globalTypography: gt, paletteAndSurface: ps, components: cmp } = settings;

  const bodyFont = getPersianFontOption(gt.fontFamily);
  const headingFont = getPersianFontOption(gt.headingFontFamily);
  const monoFont = getMonoFontOption(gt.monoFontFamily);

  const sanitizeCssColor = (val: string | undefined, fallback: string) => {
    const clean = (val || '').trim();
    return /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|transparent)$/i.test(clean) ? clean : fallback;
  };
  const sanitizeSelector = (sel: string | undefined) => {
    const clean = (sel || '').trim();
    if (!clean || /[{};<>@\\]/.test(clean)) return '';
    return clean;
  };

  const headerBgDark = sanitizeCssColor(cmp.header.backgroundColorDark, '#15181e');
  const headerBgLight = sanitizeCssColor(cmp.header.backgroundColorLight, '#ffffff');
  const headerBorderDark = sanitizeCssColor(cmp.header.borderColorDark, '#2d323c');
  const headerBorderLight = sanitizeCssColor(cmp.header.borderColorLight, '#e2e8f0');

  const sidebarBgDark = sanitizeCssColor(cmp.sidebar.backgroundColorDark, '#1c1f26');
  const sidebarBgLight = sanitizeCssColor(cmp.sidebar.backgroundColorLight, '#f5f8fc');
  const sidebarBorderDark = sanitizeCssColor(cmp.sidebar.borderColorDark, '#2d323c');
  const sidebarBorderLight = sanitizeCssColor(cmp.sidebar.borderColorLight, '#e2e8f0');
  const sidebarHeaderBoxBgDark = sanitizeCssColor(cmp.sidebar.headerBoxBgDark, 'transparent');
  const sidebarHeaderBoxBgLight = sanitizeCssColor(cmp.sidebar.headerBoxBgLight, '#f8f5f5');
  const sidebarHeaderBoxRadius = typeof cmp.sidebar.headerBoxRadiusPx === 'number' ? cmp.sidebar.headerBoxRadiusPx : 8;

  const cardBgDark = sanitizeCssColor(cmp.cards.backgroundColorDark, '#1c1f26');
  const cardBgLight = sanitizeCssColor(cmp.cards.backgroundColorLight, '#f5f8fc');
  const cardBorderDark = sanitizeCssColor(cmp.cards.borderColorDark, '#2d323c');
  const cardBorderLight = sanitizeCssColor(cmp.cards.borderColorLight, '#e2e8f0');
  const cardTitleDark = sanitizeCssColor(cmp.cards.titleColorDark, '#ffffff');
  const cardTitleLight = sanitizeCssColor(cmp.cards.titleColorLight, '#0e1217');

  const modalBgDark = sanitizeCssColor(cmp.modals.backgroundColorDark, '#0f172a');
  const modalBgLight = sanitizeCssColor(cmp.modals.backgroundColorLight, '#ffffff');
  const modalBorderDark = sanitizeCssColor(cmp.modals.borderColorDark, '#334155');
  const modalBorderLight = sanitizeCssColor(cmp.modals.borderColorLight, '#e2e8f0');

  const profileShellBgDark = sanitizeCssColor(cmp.profile.shellBgDark, '#0f172a');
  const profileShellBgLight = sanitizeCssColor(cmp.profile.shellBgLight, '#ffffff');
  const profileSidebarBgDark = sanitizeCssColor(cmp.profile.sidebarBgDark, '#0f172a');
  const profileSidebarBgLight = sanitizeCssColor(cmp.profile.sidebarBgLight, '#f8fafc');
  const profileHeaderBgDark = sanitizeCssColor(cmp.profile.headerBgDark, '#0f172a');
  const profileHeaderBgLight = sanitizeCssColor(cmp.profile.headerBgLight, '#f5f5f5');
  const profileHeaderBorderDark = sanitizeCssColor(cmp.profile.headerBorderDark, '#1e293b');
  const profileHeaderBorderLight = sanitizeCssColor(cmp.profile.headerBorderLight, '#e2caca');
  const profileStatRadius = typeof cmp.profile.statCardRadiusPx === 'number' ? cmp.profile.statCardRadiusPx : 12;
  const profileStatLabelSize = typeof cmp.profile.statLabelFontSizePx === 'number' ? cmp.profile.statLabelFontSizePx : 11;
  const profileStatLabelWeight = cmp.profile.statLabelBold === false ? 500 : 700;
  const statNeutralDark = sanitizeCssColor(cmp.profile.statNeutralBgDark, '#1e293b');
  const statNeutralLight = sanitizeCssColor(cmp.profile.statNeutralBgLight, '#f1f5f9');
  const statLikesDark = sanitizeCssColor(cmp.profile.statLikesBgDark, '#022c22');
  const statLikesLight = sanitizeCssColor(cmp.profile.statLikesBgLight, '#ecfdf5');
  const statDislikesDark = sanitizeCssColor(cmp.profile.statDislikesBgDark, '#4c0519');
  const statDislikesLight = sanitizeCssColor(cmp.profile.statDislikesBgLight, '#fff1f2');
  const statScoreDark = sanitizeCssColor(cmp.profile.statScoreBgDark, '#451a03');
  const statScoreLight = sanitizeCssColor(cmp.profile.statScoreBgLight, '#fffbeb');

  const footerBgDark = sanitizeCssColor(cmp.footer.backgroundColorDark, '#15181e');
  const footerBgLight = sanitizeCssColor(cmp.footer.backgroundColorLight, '#ffffff');
  const footerIconSize = typeof cmp.footer.brandIconSizePx === 'number' ? cmp.footer.brandIconSizePx : 48;

  const customComponentsCss = (cmp.customComponents || [])
    .filter((entry) => entry && entry.enabled)
    .map((entry) => {
      const sel = sanitizeSelector(entry.selector);
      if (!sel) return '';
      const bgD = sanitizeCssColor(entry.bgDark, '#15181e');
      const bgL = sanitizeCssColor(entry.bgLight, '#ffffff');
      const txtD = sanitizeCssColor(entry.textDark, '#f1f5f9');
      const txtL = sanitizeCssColor(entry.textLight, '#0f172a');
      const brdD = sanitizeCssColor(entry.borderDark, '#2d323c');
      const brdL = sanitizeCssColor(entry.borderLight, '#e2e8f0');
      const rad = Number.isFinite(entry.radiusPx) ? entry.radiusPx : 16;
      const fs = Number.isFinite(entry.fontSizePx) ? entry.fontSizePx : 14;
      const fw = Number.isFinite(entry.fontWeight) ? entry.fontWeight : 500;
      const pad = Number.isFinite(entry.paddingPx) ? entry.paddingPx : 16;
      return `
html[data-style]:not(.light) ${sel} {
  background-color: ${bgD} !important;
  color: ${txtD} !important;
  border-color: ${brdD} !important;
  border-radius: ${rad}px !important;
  font-size: ${fs}px !important;
  font-weight: ${fw} !important;
  padding: ${pad}px !important;
}
html[data-style].light ${sel} {
  background-color: ${bgL} !important;
  color: ${txtL} !important;
  border-color: ${brdL} !important;
  border-radius: ${rad}px !important;
  font-size: ${fs}px !important;
  font-weight: ${fw} !important;
  padding: ${pad}px !important;
}`;
    })
    .filter(Boolean)
    .join('\n');

  const headingScaleMultiplier =
    gt.headingScale === 'compact' ? 0.92 : gt.headingScale === 'large' ? 1.12 : 1;

  const letterSpacingVal =
    gt.headingLetterSpacing === 'tighter'
      ? '-0.03em'
      : gt.headingLetterSpacing === 'tight'
      ? '-0.015em'
      : '0em';

  const btnPadding =
    cmp.buttons.density === 'compact'
      ? '0.32rem 0.7rem'
      : cmp.buttons.density === 'spacious'
      ? '0.58rem 1.15rem'
      : '0.45rem 0.9rem';

  const shadowValue =
    ps.shadowDepth === 'elevated'
      ? '0 16px 36px -12px rgba(2, 6, 23, 0.45)'
      : ps.shadowDepth === 'soft'
      ? '0 8px 24px -8px rgba(2, 6, 23, 0.25)'
      : 'none';

  const cardShadow = cmp.cards.flatShadow ? 'none' : shadowValue !== 'none' ? shadowValue : '0 8px 24px -8px rgba(2, 6, 23, 0.28)';
  const sidebarShadow = cmp.sidebar.showShadow ? (shadowValue !== 'none' ? shadowValue : '0 10px 28px -10px rgba(2, 6, 23, 0.28)') : 'none';

  const accent = ps.accentColor || '#0077d9';
  const accentHover = ps.accentHoverColor || computeHoverColor(accent);
  const accentRing = hexToRgba(accent, 0.28);
  const secondaryAccent = ps.secondaryAccentColor || '#ce3df3';

  const borderOpacityCss =
    ps.borderContrast === 'subtle'
      ? `
  html[data-style="daily-dev"]:not(.light) { --gc-border: #22262e; }
  html[data-style="daily-dev"].light { --gc-border: #edf1f7; }
`
      : ps.borderContrast === 'strong'
      ? `
  html[data-style="daily-dev"]:not(.light) { --gc-border: #3d4452; }
  html[data-style="daily-dev"].light { --gc-border: #cbd5e1; }
`
      : '';

  const hoverCss =
    cmp.cards.hoverEffect === 'none'
      ? `
  html body .gc-content-card.gc-content-card-elevated-active {
    transform: none !important;
    box-shadow: ${cardShadow} !important;
  }
`
      : cmp.cards.hoverEffect === 'border'
      ? `
  html body .gc-content-card.gc-content-card-elevated-active {
    transform: translate3d(0, -2px, 0) scale(1.005) !important;
    border-color: ${accent} !important;
    box-shadow: ${cardShadow} !important;
  }
`
      : `
  html body .gc-content-card.gc-content-card-elevated-active {
    transform: translate3d(0, -6px, 0) scale(1.035) !important;
  }
`;

  const blurCss = ps.glassBlur
    ? ''
    : `
  html body .gc-site-header,
  html body .gc-site-footer,
  html body .gc-modal-backdrop,
  html body .feed-right-sidebar {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
`;

  return `
/* === GeekClub Dynamic Typography & Component Style Manager === */
:root,
html[data-style],
html[data-style="daily-dev"] {
  --font-family-base: ${bodyFont.cssFamily};
  --font-sans: ${bodyFont.cssFamily};
  --font-vazir: ${bodyFont.cssFamily};
  --color-primary-blue: ${accent};
  --color-primary-hover: ${accentHover};
  --color-accent-purple: ${secondaryAccent};
  --gc-accent: ${accent};
  --gc-accent-hover: ${accentHover};
  --gc-accent-ring: ${accentRing};
  --gc-radius-card: ${cmp.cards.radiusPx}px;
  --gc-radius-control: ${cmp.buttons.radiusPx}px;
  --gc-card-padding: ${cmp.cards.paddingPx}px;
}

${borderOpacityCss}

/* Global Typography */
html {
  font-size: ${gt.baseFontSizePx}px;
}

html,
html[data-style],
html[data-style] body,
html[data-style] *:not(code):not(pre):not(.font-mono),
html[data-style] *::before,
html[data-style] *::after,
html[data-style] button,
html[data-style] input,
html[data-style] textarea,
html[data-style] select {
  font-family: ${bodyFont.cssFamily} !important;
}

html[data-style] body {
  font-size: ${gt.baseFontSizePx}px;
  font-weight: ${gt.bodyFontWeight};
  line-height: ${gt.bodyLineHeight};
}

html[data-style] p {
  line-height: ${gt.bodyLineHeight};
}

html[data-style] h1,
html[data-style] h2,
html[data-style] h3,
html[data-style] h4,
html[data-style] .gc-content-card-title,
html[data-style] .gc-brand-wordmark,
html[data-style] .gc-article-reader-title,
html[data-style] .gc-profile-header-title {
  font-family: ${headingFont.cssFamily} !important;
  font-weight: ${gt.headingFontWeight};
  letter-spacing: ${letterSpacingVal};
}

html[data-style] h1 { font-size: calc(1.5rem * ${headingScaleMultiplier}); }
html[data-style] h2 { font-size: calc(1.25rem * ${headingScaleMultiplier}); }
html[data-style] h3 { font-size: calc(1.0625rem * ${headingScaleMultiplier}); }
html[data-style] h4 { font-size: calc(0.95rem * ${headingScaleMultiplier}); }

html[data-style] .font-mono,
html[data-style] code,
html[data-style] pre {
  font-family: ${monoFont.cssFamily} !important;
  ${gt.tabularNums ? 'font-variant-numeric: tabular-nums;' : ''}
}

${gt.tabularNums ? `
html[data-style] .tabular-nums,
html[data-style] .gc-reaction-group button,
html[data-style] .gc-card-action-btn,
html[data-style] .gc-admin-stat-card {
  font-variant-numeric: tabular-nums !important;
}
` : ''}

/* Global Accent Color Synchronization */
html[data-style] .btn-daily-primary,
html[data-style] .gc-navbar-primary-btn,
html[data-style] .btn-modal-submit,
html[data-style] .btn-save-profile,
html[data-style] .btn-submit-feedback,
html[data-style] .btn-submit-comment,
html[data-style] .btn-submit-username-setup,
html[data-style] .btn-guestbook-submit,
html[data-style] .btn-admin-enter-panel,
html[data-style] .btn-admin-pin-submit,
html[data-style] .feed-right-sidebar .btn-filter-category.bg-\\[\\#0077d9\\],
html[data-style] .feed-right-sidebar .btn-filter-sort.bg-\\[\\#0077d9\\],
html[data-style] .feed-right-sidebar .btn-filter-viewmode.bg-\\[\\#0077d9\\],
html[data-style] .feed-right-sidebar button[id^="btn-filter-platform-"].bg-\\[\\#0077d9\\],
html[data-style] .gc-user-menu-item-active,
html[data-style] .gc-user-menu-item-primary,
html[data-style] .gc-user-menu-badge {
  background-color: ${accent} !important;
  border-color: ${accent} !important;
}

html[data-style] .btn-daily-primary:hover:not(:disabled),
html[data-style] .gc-navbar-primary-btn:hover,
html[data-style] .btn-modal-submit:hover:not(:disabled),
html[data-style] .btn-save-profile:hover:not(:disabled),
html[data-style] .gc-user-menu-item-active:hover,
html[data-style] .gc-user-menu-item-primary:hover {
  background-color: ${accentHover} !important;
  border-color: ${accentHover} !important;
}

html:not(.light) :is(.admin-panel-daily, .gc-admin-shell, .gc-admin-portal-modal, .gc-admin-help-modal, .gc-admin-edit-modal),
html.light :is(.admin-panel-daily, .gc-admin-shell, .gc-admin-portal-modal, .gc-admin-help-modal, .gc-admin-edit-modal) {
  --gc-adm-primary-bg: ${accent};
  --gc-adm-primary-hover: ${accentHover};
}

/* 1. Component: Header / Navbar */
html[data-style] .gc-site-header {
  position: ${cmp.header.sticky ? 'sticky' : 'relative'} !important;
  ${cmp.header.backdropBlur && ps.glassBlur ? '' : 'backdrop-filter: none !important; -webkit-backdrop-filter: none !important;'}
}

html[data-style]:not(.light) .gc-site-header {
  background-color: ${headerBgDark} !important;
  border-bottom-color: ${headerBorderDark} !important;
}

html[data-style].light .gc-site-header {
  background-color: ${headerBgLight} !important;
  border-bottom-color: ${headerBorderLight} !important;
}

html[data-style] .gc-site-header-inner {
  height: ${cmp.header.heightPx}px !important;
  min-height: ${cmp.header.heightPx}px !important;
}

html[data-style] .gc-brand-wordmark {
  font-size: ${cmp.header.brandFontSizePx}px !important;
  font-family: ${headingFont.cssFamily} !important;
}

html[data-style] .gc-navbar-primary-btn,
html[data-style] .gc-navbar-action-btn {
  font-size: ${cmp.header.navButtonFontSizePx}px !important;
  font-weight: ${cmp.header.navButtonWeight} !important;
  border-radius: ${cmp.header.buttonRadiusPx}px !important;
}

html[data-style] .gc-navbar-primary-btn *,
html[data-style] .gc-navbar-action-btn * {
  font-weight: ${cmp.header.navButtonWeight} !important;
}

/* 2. Component: Filter Sidebar */
@media (min-width: 1024px) {
  html[data-style] .feed-right-sidebar {
    width: ${cmp.sidebar.widthPx}px !important;
  }
}

html[data-style] .feed-right-sidebar {
  border-radius: ${cmp.sidebar.radiusPx}px !important;
  padding: ${cmp.sidebar.paddingPx}px !important;
  box-shadow: ${sidebarShadow} !important;
}

html[data-style]:not(.light) .feed-right-sidebar {
  background-color: ${sidebarBgDark} !important;
  border-color: ${sidebarBorderDark} !important;
}

html[data-style].light .feed-right-sidebar {
  background-color: ${sidebarBgLight} !important;
  border-color: ${sidebarBorderLight} !important;
}

html[data-style] .feed-sidebar-header > div:first-of-type {
  border-radius: ${sidebarHeaderBoxRadius}px !important;
  ${cmp.sidebar.headerBoxFullWidth === false ? 'width: auto !important; flex: 0 1 auto !important;' : 'width: 100% !important; flex: 1 1 0% !important;'}
}

html[data-style]:not(.light) .feed-sidebar-header > div:first-of-type {
  background-color: ${sidebarHeaderBoxBgDark} !important;
}

html[data-style].light .feed-sidebar-header > div:first-of-type {
  background-color: ${sidebarHeaderBoxBgLight} !important;
}

html[data-style] .feed-sidebar-header h3,
html[data-style] .feed-sidebar-section-title {
  font-size: ${cmp.sidebar.sectionTitleSizePx}px !important;
  font-family: ${headingFont.cssFamily} !important;
}

html[data-style] .feed-right-sidebar button[id^="btn-filter-platform-"],
html[data-style] .feed-right-sidebar .btn-filter-category,
html[data-style] .feed-right-sidebar .btn-filter-sort,
html[data-style] .feed-right-sidebar .btn-filter-saved,
html[data-style] .feed-right-sidebar .btn-filter-trash,
html[data-style] .feed-right-sidebar .btn-filter-reset {
  font-size: ${cmp.sidebar.itemFontSizePx}px !important;
  font-weight: ${cmp.sidebar.itemWeight} !important;
  border-radius: ${cmp.buttons.radiusPx}px !important;
}

html[data-style] .feed-right-sidebar button[id^="btn-filter-platform-"] *,
html[data-style] .feed-right-sidebar .btn-filter-category *,
html[data-style] .feed-right-sidebar .btn-filter-sort *,
html[data-style] .feed-right-sidebar .btn-filter-saved *,
html[data-style] .feed-right-sidebar .btn-filter-trash * {
  font-weight: ${cmp.sidebar.itemWeight} !important;
}

/* 3. Component: Content Cards */
html[data-style] .gc-content-card {
  border-radius: ${cmp.cards.radiusPx}px !important;
  box-shadow: ${cardShadow} !important;
}

html[data-style]:not(.light) .gc-content-card {
  background-color: ${cardBgDark} !important;
  border-color: ${cardBorderDark} !important;
}

html[data-style].light .gc-content-card {
  background-color: ${cardBgLight} !important;
  border-color: ${cardBorderLight} !important;
}

html[data-style] .gc-content-card:not(.gc-content-card-compact) .gc-content-card-media,
html[data-style] .gc-content-card-compact .gc-content-card-media {
  border-radius: ${cmp.cards.mediaRadiusPx}px !important;
}

html[data-style] .gc-content-card-body {
  padding: ${cmp.cards.paddingPx}px !important;
}

html[data-style] .gc-content-card-title {
  font-family: ${headingFont.cssFamily} !important;
  font-size: ${cmp.cards.titleFontSizePx}px !important;
  font-weight: ${cmp.cards.titleFontWeight} !important;
  line-height: ${cmp.cards.titleLineHeight} !important;
  -webkit-line-clamp: ${cmp.cards.titleClamp} !important;
}

html[data-style]:not(.light) .gc-content-card-title {
  color: ${cardTitleDark} !important;
}

html[data-style].light .gc-content-card-title {
  color: ${cardTitleLight} !important;
}

html[data-style] .gc-content-card-hover-desc {
  font-size: ${cmp.cards.descFontSizePx}px !important;
}

html[data-style] .content-card-author-name {
  font-size: ${cmp.cards.authorFontSizePx}px !important;
}

html[data-style] .content-card-source-platform {
  font-size: ${Math.max(10, cmp.cards.authorFontSizePx - 1)}px !important;
}

html[data-style] .gc-tag-item {
  font-size: ${cmp.cards.tagFontSizePx}px !important;
  border-radius: ${cmp.buttons.tagRadiusPx}px !important;
}

${hoverCss}

/* 4. Component: Buttons & Badges */
html[data-style] .btn-daily-primary,
html[data-style] .btn-daily-secondary,
html[data-style] .btn-modal-submit,
html[data-style] .btn-modal-cancel,
html[data-style] .btn-save-profile,
html[data-style] .btn-submit-feedback,
html[data-style] .btn-submit-comment,
html[data-style] .btn-submit-username-setup,
html[data-style] .btn-guestbook-submit {
  border-radius: ${cmp.buttons.radiusPx}px !important;
  font-size: ${cmp.buttons.fontSizePx}px !important;
  font-weight: ${cmp.buttons.fontWeight} !important;
  padding: ${btnPadding} !important;
}

html[data-style] .gc-card-action-btn,
html[data-style] .gc-reaction-group button {
  border-radius: ${Math.max(6, cmp.buttons.radiusPx - 2)}px !important;
}

/* 5. Component: Modals & Article Reader */
html[data-style] .gc-article-reader-modal,
html[data-style] .modal-daily-box,
html[data-style] .gc-comments-modal,
html[data-style] .gc-feedback-modal,
html[data-style] .gc-username-setup-modal {
  border-radius: ${cmp.modals.radiusPx}px !important;
}

html[data-style]:not(.light) .gc-article-reader-modal,
html[data-style]:not(.light) .modal-daily-box,
html[data-style]:not(.light) .gc-comments-modal,
html[data-style]:not(.light) .gc-feedback-modal,
html[data-style]:not(.light) .gc-username-setup-modal {
  background-color: ${modalBgDark} !important;
  border-color: ${modalBorderDark} !important;
}

html[data-style].light .gc-article-reader-modal,
html[data-style].light .modal-daily-box,
html[data-style].light .gc-comments-modal,
html[data-style].light .gc-feedback-modal,
html[data-style].light .gc-username-setup-modal {
  background-color: ${modalBgLight} !important;
  border-color: ${modalBorderLight} !important;
}

html[data-style] .gc-article-reader-modal {
  max-width: ${cmp.modals.maxWidthPx}px !important;
}

html[data-style] .gc-article-reader-title {
  font-family: ${headingFont.cssFamily} !important;
  font-size: ${cmp.modals.titleFontSizePx}px !important;
  font-weight: ${gt.headingFontWeight} !important;
}

html[data-style] .gc-article-reader-body {
  font-size: ${cmp.modals.articleBodyFontSizePx}px !important;
  line-height: ${cmp.modals.articleLineHeight} !important;
}

${cmp.modals.backdropBlur && ps.glassBlur ? '' : `
html[data-style] .gc-modal-backdrop {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
`}

/* 6. Component: User Profile Page */
html[data-style] .gc-profile-page-container {
  max-width: ${cmp.profile.fullWidthPage === false ? '80rem' : 'none'} !important;
  margin-left: auto !important;
  margin-right: auto !important;
}

html[data-style] .gc-profile-feedback-wrapper {
  max-width: ${cmp.profile.fullWidthFeedbackForm === false ? '36rem' : 'none'} !important;
  margin-left: auto !important;
  margin-right: auto !important;
}

html[data-style] .gc-profile-shell {
  border-radius: ${cmp.profile.radiusPx}px !important;
}

html[data-style]:not(.light) .gc-profile-shell {
  background-color: ${profileShellBgDark} !important;
}

html[data-style].light .gc-profile-shell {
  background-color: ${profileShellBgLight} !important;
}

html[data-style]:not(.light) .gc-profile-shell .gc-profile-header {
  background-color: ${profileHeaderBgDark} !important;
  border-color: ${profileHeaderBorderDark} !important;
}

html[data-style].light .gc-profile-shell .gc-profile-header {
  background-color: ${profileHeaderBgLight} !important;
  border-color: ${profileHeaderBorderLight} !important;
}

html[data-style]:not(.light) #profile-sidebar-nav {
  background-color: ${profileSidebarBgDark} !important;
}

html[data-style].light #profile-sidebar-nav {
  background-color: ${profileSidebarBgLight} !important;
}

html[data-style] .gc-profile-header-title {
  font-family: ${headingFont.cssFamily} !important;
  font-size: ${cmp.profile.headingFontSizePx}px !important;
}

@media (min-width: 1024px) {
  html[data-style] #profile-sidebar-nav {
    width: ${cmp.profile.sidebarWidthPx}px !important;
  }
}

html[data-style] #profile-sidebar-nav button {
  font-size: ${cmp.profile.navItemFontSizePx}px !important;
  border-radius: ${cmp.buttons.radiusPx}px !important;
}

html[data-style] .gc-profile-stat-card-neutral,
html[data-style] .gc-profile-stat-card-emerald,
html[data-style] .gc-profile-stat-card-rose,
html[data-style] .gc-profile-stat-card-amber {
  border-radius: ${profileStatRadius}px !important;
}

html[data-style] .gc-profile-stat-label {
  font-size: ${profileStatLabelSize}px !important;
  font-weight: ${profileStatLabelWeight} !important;
}

html[data-style]:not(.light) .gc-profile-stat-card-neutral { background-color: ${statNeutralDark} !important; }
html[data-style].light .gc-profile-stat-card-neutral { background-color: ${statNeutralLight} !important; }
html[data-style]:not(.light) .gc-profile-stat-card-emerald { background-color: ${statLikesDark} !important; }
html[data-style].light .gc-profile-stat-card-emerald { background-color: ${statLikesLight} !important; }
html[data-style]:not(.light) .gc-profile-stat-card-rose { background-color: ${statDislikesDark} !important; }
html[data-style].light .gc-profile-stat-card-rose { background-color: ${statDislikesLight} !important; }
html[data-style]:not(.light) .gc-profile-stat-card-amber { background-color: ${statScoreDark} !important; }
html[data-style].light .gc-profile-stat-card-amber { background-color: ${statScoreLight} !important; }

html[data-style] .gc-profile-card-item {
  border-radius: ${cmp.profile.cardRadiusPx}px !important;
}

/* 7. Component: Footer */
html[data-style] .gc-site-footer {
  padding-top: ${cmp.footer.paddingYPx}px !important;
  padding-bottom: ${cmp.footer.paddingYPx}px !important;
  font-size: ${cmp.footer.fontSizePx}px !important;
  border-top-width: ${cmp.footer.borderWidthPx}px !important;
}

html[data-style]:not(.light) .gc-site-footer {
  background-color: ${footerBgDark} !important;
}

html[data-style].light .gc-site-footer {
  background-color: ${footerBgLight} !important;
}

html[data-style] .gc-site-footer .site-brand-icon-wrap {
  width: ${footerIconSize}px !important;
  height: ${footerIconSize}px !important;
}

/* 8. Component: Admin Panel */
html body :is(.admin-panel-daily, .gc-admin-shell) {
  line-height: ${cmp.admin.lineHeight} !important;
  font-size: ${cmp.admin.bodyFontSizePx}px;
}

html body :is(.admin-panel-daily, .gc-admin-shell) :is(.gc-admin-card, .gc-admin-stat-card, .gc-admin-toolbar) {
  border-radius: ${cmp.admin.cardRadiusPx}px !important;
}

@media (min-width: 768px) {
  html body .gc-admin-shell .admin-sidebar-nav {
    width: ${cmp.admin.sidebarWidthPx}px !important;
  }
}

/* 9. Custom & Newly Registered Components */
${customComponentsCss}

${blurCss}
`;
}

export function applyTypographySettings(rawSettings?: Partial<TypographyAndStyleSettings> | null) {
  if (typeof document === 'undefined') return;
  const settings = normalizeTypographySettings(rawSettings);

  const styleElId = 'gc-dynamic-typography-style';
  const existingStyle = document.getElementById(styleElId);

  if (!settings.enabled) {
    if (existingStyle) existingStyle.remove();
    ensureFontLinkElement('gc-dynamic-font-body');
    ensureFontLinkElement('gc-dynamic-font-heading');
    ensureFontLinkElement('gc-dynamic-font-mono');
    return;
  }

  const bodyFont = getPersianFontOption(settings.globalTypography.fontFamily);
  const headingFont = getPersianFontOption(settings.globalTypography.headingFontFamily);
  const monoFont = getMonoFontOption(settings.globalTypography.monoFontFamily);

  // Vazirmatn is already loaded statically in index.html
  ensureFontLinkElement(
    'gc-dynamic-font-body',
    bodyFont.id !== 'vazirmatn' ? bodyFont.stylesheetUrl : undefined
  );
  ensureFontLinkElement(
    'gc-dynamic-font-heading',
    headingFont.id !== 'vazirmatn' && headingFont.id !== bodyFont.id ? headingFont.stylesheetUrl : undefined
  );
  ensureFontLinkElement('gc-dynamic-font-mono', monoFont.stylesheetUrl);

  const css = buildTypographyCss(settings);
  if (existingStyle) {
    existingStyle.textContent = css;
  } else {
    const styleEl = document.createElement('style');
    styleEl.id = styleElId;
    styleEl.textContent = css;
    document.head.appendChild(styleEl);
  }
}
