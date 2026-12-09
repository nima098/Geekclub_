/* global browser, chrome, GEEKCLUB_DEFAULT_CONFIG */
(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const STORAGE_KEYS = {
    SERVER_URL: 'geekclub_server_url',
    TOKEN: 'geekclub_extension_token',
    USER: 'geekclub_extension_user',
    RECENT: 'geekclub_recent_submissions',
    SHOW_SUCCESS_NOTIF: 'geekclub_show_success_notification'
  };

  const els = {
    openSiteBtn: document.getElementById('openSiteBtn'),
    loggedOutView: document.getElementById('loggedOutView'),
    loggedInView: document.getElementById('loggedInView'),
    connectGoogleBtn: document.getElementById('connectGoogleBtn'),
    connectBtnLabel: document.getElementById('connectBtnLabel'),
    userAvatar: document.getElementById('userAvatar'),
    userName: document.getElementById('userName'),
    userMeta: document.getElementById('userMeta'),
    logoutBtn: document.getElementById('logoutBtn'),
    currentTabTitle: document.getElementById('currentTabTitle'),
    currentTabUrl: document.getElementById('currentTabUrl'),
    submitCurrentBtn: document.getElementById('submitCurrentBtn'),
    statusMessage: document.getElementById('statusMessage'),
    recentCount: document.getElementById('recentCount'),
    recentList: document.getElementById('recentList'),
    toggleSettingsBtn: document.getElementById('toggleSettingsBtn'),
    settingsDrawer: document.getElementById('settingsDrawer'),
    successNotifToggle: document.getElementById('successNotifToggle'),
    serverUrlInput: document.getElementById('serverUrlInput'),
    saveServerBtn: document.getElementById('saveServerBtn'),
    settingsMsg: document.getElementById('settingsMsg')
  };

  let activeTab = null;
  let currentServerUrl = getDefaultServerUrl();

  function getDefaultServerUrl() {
    const raw = (typeof GEEKCLUB_DEFAULT_CONFIG !== 'undefined' && GEEKCLUB_DEFAULT_CONFIG.serverUrl)
      ? GEEKCLUB_DEFAULT_CONFIG.serverUrl
      : 'https://geekclub.ir';
    return String(raw).trim().replace(/\/+$/, '');
  }

  function normalizeServerUrl(raw) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return getDefaultServerUrl();
    return trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
  }

  function showStatus(type, text) {
    els.statusMessage.className = `status-msg ${type}`;
    els.statusMessage.textContent = text;
    els.statusMessage.classList.remove('hidden');
  }

  function hideStatus() {
    els.statusMessage.classList.add('hidden');
  }

  function platformLabel(platform) {
    switch (platform) {
      case 'youtube':
        return 'یوتیوب';
      case 'aparat':
        return 'آپارات';
      case 'instagram':
        return 'اینستاگرام';
      case 'telegram':
        return 'تلگرام';
      default:
        return 'وب‌سایت';
    }
  }

  function formatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function renderUser(user, token) {
    if (token && user) {
      els.loggedOutView.classList.add('hidden');
      els.loggedInView.classList.remove('hidden');
      els.userName.textContent = user.displayName || user.email || 'کاربر گیک کلاب';
      const metaParts = [];
      if (user.email) metaParts.push(user.email);
      if (user.username) metaParts.push(`@${user.username}`);
      els.userMeta.textContent = metaParts.join(' · ');
      if (user.photoURL) {
        els.userAvatar.src = user.photoURL.startsWith('/')
          ? `${currentServerUrl}${user.photoURL}`
          : user.photoURL;
      } else {
        els.userAvatar.src = 'icons/icon48.png';
      }
      els.submitCurrentBtn.disabled = !activeTab?.url || !activeTab.url.startsWith('http');
    } else {
      els.loggedInView.classList.add('hidden');
      els.loggedOutView.classList.remove('hidden');
      els.submitCurrentBtn.disabled = !activeTab?.url || !activeTab.url.startsWith('http');
    }
  }

  function renderRecent(items) {
    const list = Array.isArray(items) ? items : [];
    els.recentCount.textContent = `${list.length.toLocaleString('fa-IR')} مورد`;
    if (list.length === 0) {
      els.recentList.innerHTML = '<div class="empty-recent">هنوز لینکی از طریق افزونه ارسال نشده است.</div>';
      return;
    }

    els.recentList.innerHTML = '';
    for (const item of list.slice(0, 8)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-item';
      btn.style.textAlign = 'right';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'recent-title';
      titleDiv.textContent = item.title || item.url;

      const metaDiv = document.createElement('div');
      metaDiv.className = 'recent-meta';
      const timeStr = formatTime(item.createdAt);
      metaDiv.textContent = timeStr
        ? `${platformLabel(item.platform)} · ${timeStr}`
        : platformLabel(item.platform);

      btn.appendChild(titleDiv);
      btn.appendChild(metaDiv);
      btn.addEventListener('click', () => {
        api.tabs.create({ url: item.postUrl || currentServerUrl });
      });
      els.recentList.appendChild(btn);
    }
  }

  async function refreshState() {
    const data = await api.storage.local.get([
      STORAGE_KEYS.SERVER_URL,
      STORAGE_KEYS.TOKEN,
      STORAGE_KEYS.USER,
      STORAGE_KEYS.RECENT,
      STORAGE_KEYS.SHOW_SUCCESS_NOTIF
    ]);
    currentServerUrl = normalizeServerUrl(data[STORAGE_KEYS.SERVER_URL] || getDefaultServerUrl());
    els.serverUrlInput.value = currentServerUrl;
    if (els.successNotifToggle) {
      els.successNotifToggle.checked = data[STORAGE_KEYS.SHOW_SUCCESS_NOTIF] !== false;
    }
    renderUser(data[STORAGE_KEYS.USER] || null, data[STORAGE_KEYS.TOKEN] || '');
    renderRecent(data[STORAGE_KEYS.RECENT] || []);
  }

  async function loadCurrentTab() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs?.[0] || null;
    if (activeTab?.url && activeTab.url.startsWith('http')) {
      els.currentTabTitle.textContent = activeTab.title || 'صفحه وب';
      els.currentTabUrl.textContent = activeTab.url;
      els.submitCurrentBtn.disabled = false;
    } else {
      els.currentTabTitle.textContent = 'صفحه قابل ارسال نیست';
      els.currentTabUrl.textContent = activeTab?.url || '';
      els.submitCurrentBtn.disabled = true;
    }
  }

  els.openSiteBtn.addEventListener('click', () => {
    api.tabs.create({ url: currentServerUrl });
  });

  els.connectGoogleBtn.addEventListener('click', async () => {
    els.connectGoogleBtn.disabled = true;
    els.connectBtnLabel.textContent = 'در حال همگام‌سازی...';
    hideStatus();
    try {
      const resp = await api.runtime.sendMessage({ type: 'EXTENSION_TRIGGER_SITE_SYNC' });
      if (resp?.synced) {
        await refreshState();
        showStatus('success', 'اکانت گوگل شما با حساب گیک کلاب همگام شد.');
      } else if (resp?.openedTab) {
        showStatus('info', 'صفحه گیک کلاب باز شد؛ پس از ورود با گوگل، اتصال خودکار برقرار می‌شود.');
      }
    } finally {
      els.connectGoogleBtn.disabled = false;
      els.connectBtnLabel.textContent = 'اتصال با اکانت گوگل گیک کلاب';
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    await api.runtime.sendMessage({ type: 'EXTENSION_LOGOUT' });
    await refreshState();
    showStatus('info', 'اتصال اکانت گوگل از افزونه جدا شد.');
  });

  els.submitCurrentBtn.addEventListener('click', async () => {
    if (!activeTab?.url) return;
    els.submitCurrentBtn.disabled = true;
    els.submitCurrentBtn.textContent = 'در حال ارسال و انتشار...';
    hideStatus();

    try {
      const resp = await api.runtime.sendMessage({
        type: 'EXTENSION_SUBMIT_URL',
        url: activeTab.url,
        tab: activeTab,
        isCurrentTabUrl: true
      });
      await refreshState();

      if (resp?.success) {
        showStatus('success', 'لینک با موفقیت در گیک کلاب منتشر شد.');
      } else if (resp?.error === 'auth_required' || resp?.error === 'unauthorized') {
        showStatus('info', 'ابتدا حساب گوگل خود را در گیک کلاب متصل کنید.');
      } else {
        showStatus('error', 'ارسال لینک ناموفق بود. تنظیمات سرور و اتصال اینترنت را بررسی کنید.');
      }
    } finally {
      els.submitCurrentBtn.disabled = false;
      els.submitCurrentBtn.textContent = 'ارسال مستقیم به گیک کلاب';
    }
  });

  els.toggleSettingsBtn.addEventListener('click', () => {
    els.settingsDrawer.classList.toggle('hidden');
  });

  if (els.successNotifToggle) {
    els.successNotifToggle.addEventListener('change', async () => {
      const enabled = Boolean(els.successNotifToggle.checked);
      await api.storage.local.set({ [STORAGE_KEYS.SHOW_SUCCESS_NOTIF]: enabled });
      els.settingsMsg.textContent = enabled
        ? 'نوتیفیکیشن موفقیت‌آمیز فعال شد.'
        : 'نوتیفیکیشن موفقیت‌آمیز غیرفعال شد.';
      els.settingsMsg.classList.remove('hidden');
      setTimeout(() => {
        els.settingsMsg.classList.add('hidden');
      }, 2500);
    });
  }

  els.saveServerBtn.addEventListener('click', async () => {
    const nextUrl = normalizeServerUrl(els.serverUrlInput.value);
    currentServerUrl = nextUrl;
    els.serverUrlInput.value = nextUrl;
    await api.storage.local.set({ [STORAGE_KEYS.SERVER_URL]: nextUrl });
    els.settingsMsg.textContent = 'نشانی سرور ذخیره شد.';
    els.settingsMsg.classList.remove('hidden');
    setTimeout(() => {
      els.settingsMsg.classList.add('hidden');
    }, 2500);
  });

  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes[STORAGE_KEYS.TOKEN] || changes[STORAGE_KEYS.USER] || changes[STORAGE_KEYS.RECENT]) {
      refreshState();
    }
  });

  loadCurrentTab().then(refreshState);
})();
