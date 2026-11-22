# کد CSS رنگ‌ها و سایه‌ها — قالب گیک‌کلاب (حالت روشن و تیره)

این کد **فقط شامل متغیرهای رنگ و سایه** است و هیچ تغییری در چیدمان، ابعاد، فاصله‌ها یا فونت ایجاد نمی‌کند. می‌توانید آن را مستقیماً در فایل `extra.less` (یا فایل استایل اصلی) قرار دهید.

```css
/* =========================================================
   GeekClub Theme — Colors & Shadows Only (Light & Dark)
   ========================================================= */

:root,
[data-theme="light"] {
  /* پس‌زمینه‌ها */
  --gc-bg-page: #edf2f7;
  --gc-bg-surface: #ffffff;
  --gc-bg-surface-hover: #f8fafc;
  --gc-bg-subnav: #ffffff;
  --gc-bg-header: #164e7a;
  --gc-bg-header-active: #ffffff;
  --gc-bg-input: #f8fafc;
  --gc-bg-button: #ffffff;
  --gc-bg-button-hover: #f1f5f9;
  --gc-bg-button-primary: #164e7a;
  --gc-bg-button-primary-hover: #1b5e8a;
  --gc-bg-badge: #f1f5f9;

  /* متن و لینک‌ها */
  --gc-text-primary: #1e293b;
  --gc-text-secondary: #475569;
  --gc-text-muted: #64748b;
  --gc-text-on-header: #e2e8f0;
  --gc-text-on-header-active: #164e7a;
  --gc-text-on-primary: #ffffff;
  --gc-link: #165b8c;
  --gc-link-hover: #0ea5e9;

  /* کادرها */
  --gc-border-subtle: #e2e8f0;
  --gc-border-strong: #cbd5e1;
  --gc-border-header: #123f63;

  /* سایه‌ها */
  --gc-shadow-card: 0 2px 10px rgba(15, 23, 42, 0.06);
  --gc-shadow-header: 0 2px 8px rgba(15, 23, 42, 0.12);
  --gc-shadow-button: 0 1px 3px rgba(15, 23, 42, 0.08);
  --gc-shadow-input: inset 0 1px 2px rgba(15, 23, 42, 0.05);
}

[data-theme="dark"] {
  /* پس‌زمینه‌ها */
  --gc-bg-page: #11161c;
  --gc-bg-surface: #1b222c;
  --gc-bg-surface-hover: #212a36;
  --gc-bg-subnav: #161c24;
  --gc-bg-header: #164e7a;
  --gc-bg-header-active: #1b222c;
  --gc-bg-input: #141a22;
  --gc-bg-button: #242e3b;
  --gc-bg-button-hover: #2d3949;
  --gc-bg-button-primary: #1b5e8a;
  --gc-bg-button-primary-hover: #2374a8;
  --gc-bg-badge: #242e3b;

  /* متن و لینک‌ها */
  --gc-text-primary: #e2e8f0;
  --gc-text-secondary: #cbd5e1;
  --gc-text-muted: #94a3b8;
  --gc-text-on-header: #e2e8f0;
  --gc-text-on-header-active: #38bdf8;
  --gc-text-on-primary: #ffffff;
  --gc-link: #38bdf8;
  --gc-link-hover: #7dd3fc;

  /* کادرها */
  --gc-border-subtle: #2a3441;
  --gc-border-strong: #364354;
  --gc-border-header: #0f3a5c;

  /* سایه‌ها */
  --gc-shadow-card: 0 4px 14px rgba(0, 0, 0, 0.35);
  --gc-shadow-header: 0 2px 10px rgba(0, 0, 0, 0.45);
  --gc-shadow-button: 0 2px 4px rgba(0, 0, 0, 0.30);
  --gc-shadow-input: inset 0 1px 3px rgba(0, 0, 0, 0.40);
}

/* فعال‌سازی خودکار حالت تیره بر اساس تنظیمات سیستم کاربر (در صورت نبود data-theme) */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --gc-bg-page: #11161c;
    --gc-bg-surface: #1b222c;
    --gc-bg-surface-hover: #212a36;
    --gc-bg-subnav: #161c24;
    --gc-bg-header: #164e7a;
    --gc-bg-header-active: #1b222c;
    --gc-bg-input: #141a22;
    --gc-bg-button: #242e3b;
    --gc-bg-button-hover: #2d3949;
    --gc-bg-button-primary: #1b5e8a;
    --gc-bg-button-primary-hover: #2374a8;
    --gc-bg-badge: #242e3b;

    --gc-text-primary: #e2e8f0;
    --gc-text-secondary: #cbd5e1;
    --gc-text-muted: #94a3b8;
    --gc-text-on-header: #e2e8f0;
    --gc-text-on-header-active: #38bdf8;
    --gc-text-on-primary: #ffffff;
    --gc-link: #38bdf8;
    --gc-link-hover: #7dd3fc;

    --gc-border-subtle: #2a3441;
    --gc-border-strong: #364354;
    --gc-border-header: #0f3a5c;

    --gc-shadow-card: 0 4px 14px rgba(0, 0, 0, 0.35);
    --gc-shadow-header: 0 2px 10px rgba(0, 0, 0, 0.45);
    --gc-shadow-button: 0 2px 4px rgba(0, 0, 0, 0.30);
    --gc-shadow-input: inset 0 1px 3px rgba(0, 0, 0, 0.40);
  }
}

/* =========================================================
   اعمال رنگ‌ها و سایه‌ها روی کلاس‌های قالب (XenForo 2)
   ========================================================= */

body,
.p-pageWrapper {
  background-color: var(--gc-bg-page);
  color: var(--gc-text-primary);
}

/* هدر و منوی اصلی */
.p-header,
.p-nav {
  background-color: var(--gc-bg-header);
  color: var(--gc-text-on-header);
  box-shadow: var(--gc-shadow-header);
}

.p-nav-list .p-navEl-link {
  color: var(--gc-text-on-header);
}

.p-nav-list .p-navEl.is-selected .p-navEl-link {
  background-color: var(--gc-bg-header-active);
  color: var(--gc-text-on-header-active);
}

/* زیرمنو */
.p-sectionLinks {
  background-color: var(--gc-bg-subnav);
  border-bottom-color: var(--gc-border-subtle);
  color: var(--gc-text-secondary);
}

.p-sectionLinks-list a {
  color: var(--gc-link);
}

/* باکس‌ها و کارت‌ها */
.block-container {
  background-color: var(--gc-bg-surface);
  border-color: var(--gc-border-subtle);
  box-shadow: var(--gc-shadow-card);
  color: var(--gc-text-primary);
}

.block-header {
  background-color: var(--gc-bg-header);
  border-bottom-color: var(--gc-border-header);
  color: var(--gc-text-on-header);
}

/* ردیف موضوعات */
.structItem {
  border-top-color: var(--gc-border-subtle);
}

.structItem:hover {
  background-color: var(--gc-bg-surface-hover);
}

.structItem-title a {
  color: var(--gc-link);
}

.structItem-title a:hover {
  color: var(--gc-link-hover);
}

.structItem-minor,
.structItem-meta,
.pairs > dt {
  color: var(--gc-text-muted);
}

.pairs > dd {
  color: var(--gc-text-primary);
}

/* دکمه‌ها */
.button,
a.button {
  background-color: var(--gc-bg-button);
  border-color: var(--gc-border-strong);
  color: var(--gc-text-primary);
  box-shadow: var(--gc-shadow-button);
}

.button:hover,
a.button:hover {
  background-color: var(--gc-bg-button-hover);
}

.button.button--cta,
.button.button--primary {
  background-color: var(--gc-bg-button-primary);
  border-color: var(--gc-border-header);
  color: var(--gc-text-on-primary);
}

.button.button--cta:hover,
.button.button--primary:hover {
  background-color: var(--gc-bg-button-primary-hover);
}

/* فیلد جستجو و ورودی‌ها */
.input {
  background-color: var(--gc-bg-input);
  border-color: var(--gc-border-strong);
  color: var(--gc-text-primary);
  box-shadow: var(--gc-shadow-input);
}

/* شماره صفحات و برچسب‌ها */
.structItem-pageJump a,
.pageNav-page {
  background-color: var(--gc-bg-badge);
  border-color: var(--gc-border-subtle);
  color: var(--gc-text-secondary);
}
```
