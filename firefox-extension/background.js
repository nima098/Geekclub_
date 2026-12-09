/* global browser, chrome, GEEKCLUB_DEFAULT_CONFIG */
(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const CONTEXT_MENU_ID = 'send-to-geekclub';
  const STORAGE_KEYS = {
    SERVER_URL: 'geekclub_server_url',
    TOKEN: 'geekclub_extension_token',
    USER: 'geekclub_extension_user',
    RECENT: 'geekclub_recent_submissions',
    SHOW_SUCCESS_NOTIF: 'geekclub_show_success_notification'
  };

  function normalizeServerUrl(raw) {
    const fallback = (typeof GEEKCLUB_DEFAULT_CONFIG !== 'undefined' && GEEKCLUB_DEFAULT_CONFIG.serverUrl)
      ? GEEKCLUB_DEFAULT_CONFIG.serverUrl
      : 'https://geekclub.ir';
    const cleaned = String(raw || fallback).trim().replace(/\/+$/, '');
    if (!cleaned) return fallback;
    return cleaned.startsWith('http://') || cleaned.startsWith('https://') ? cleaned : `https://${cleaned}`;
  }

  async function getExtensionState() {
    const data = await api.storage.local.get([
      STORAGE_KEYS.SERVER_URL,
      STORAGE_KEYS.TOKEN,
      STORAGE_KEYS.USER,
      STORAGE_KEYS.RECENT,
      STORAGE_KEYS.SHOW_SUCCESS_NOTIF
    ]);
    return {
      serverUrl: normalizeServerUrl(data[STORAGE_KEYS.SERVER_URL]),
      extensionToken: data[STORAGE_KEYS.TOKEN] || '',
      user: data[STORAGE_KEYS.USER] || null,
      recentSubmissions: Array.isArray(data[STORAGE_KEYS.RECENT]) ? data[STORAGE_KEYS.RECENT] : [],
      showSuccessNotification: data[STORAGE_KEYS.SHOW_SUCCESS_NOTIF] !== false
    };
  }

  function registerContextMenu() {
    api.contextMenus.removeAll().then(() => {
      api.contextMenus.create({
        id: CONTEXT_MENU_ID,
        title: 'ارسال به گیک کلاب',
        contexts: ['page', 'link', 'video', 'image']
      });
    }).catch(() => {});
  }

  api.runtime.onInstalled.addListener(() => {
    registerContextMenu();
  });

  api.runtime.onStartup.addListener(() => {
    registerContextMenu();
  });

  function setBadge(text, color) {
    try {
      api.browserAction.setBadgeText({ text });
      if (color) {
        api.browserAction.setBadgeBackgroundColor({ color });
      }
    } catch {}
  }

  function clearBadgeAfter(ms) {
    setTimeout(() => {
      try {
        api.browserAction.setBadgeText({ text: '' });
      } catch {}
    }, ms);
  }

  const notificationTargetUrls = new Map();

  function showNotification(title, message, targetUrl) {
    const notifId = `geekclub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (targetUrl) {
      notificationTargetUrls.set(notifId, targetUrl);
    }
    api.notifications.create(notifId, {
      type: 'basic',
      iconUrl: api.runtime.getURL('icons/icon128.png'),
      title,
      message
    });
  }

  api.notifications.onClicked.addListener((notifId) => {
    const url = notificationTargetUrls.get(notifId);
    if (url) {
      notificationTargetUrls.delete(notifId);
      api.tabs.create({ url });
    }
    api.notifications.clear(notifId);
  });

  async function extractPageMetaFromTab(tabId) {
    if (!tabId || tabId < 0) return null;
    try {
      const code = `(() => {
        const pickMeta = (selectors) => {
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            const val = el && el.getAttribute('content') ? el.getAttribute('content') : '';
            if (val && val.trim()) return val.trim();
          }
          return '';
        };
        return {
          title: pickMeta(['meta[property="og:title"]', 'meta[name="twitter:title"]']) || (document.title || '').trim(),
          description: pickMeta(['meta[property="og:description"]', 'meta[name="description"]', 'meta[name="twitter:description"]']),
          thumbnail: pickMeta(['meta[property="og:image"]', 'meta[name="twitter:image"]'])
        };
      })()`;
      const results = await api.tabs.executeScript(tabId, { code });
      return results?.[0] || null;
    } catch {
      return null;
    }
  }

  async function trySyncFromOpenGeekClubTabs(serverUrl) {
    try {
      const originPattern = `${new URL(serverUrl).origin}/*`;
      const tabs = await api.tabs.query({ url: originPattern });
      for (const t of tabs) {
        if (!t.id) continue;
        try {
          const resp = await api.tabs.sendMessage(t.id, { type: 'REQUEST_SITE_AUTH_SYNC' });
          if (resp && resp.synced && resp.extensionToken) {
            return resp;
          }
        } catch {
          // Tab may not have content script ready
        }
      }
    } catch {
      // Ignore query errors
    }
    return null;
  }

  async function openGeekClubAuthTab(serverUrl) {
    const authUrl = `${serverUrl}/?extension_auth=1`;
    const originPattern = `${new URL(serverUrl).origin}/*`;
    const tabs = await api.tabs.query({ url: originPattern });
    if (tabs.length > 0 && tabs[0].id) {
      await api.tabs.update(tabs[0].id, { active: true, url: authUrl });
      if (tabs[0].windowId) {
        await api.windows.update(tabs[0].windowId, { focused: true });
      }
    } else {
      await api.tabs.create({ url: authUrl });
    }
  }

  async function saveRecentSubmission(entry) {
    const { recentSubmissions } = await getExtensionState();
    const updated = [entry, ...recentSubmissions.filter((r) => r.url !== entry.url)].slice(0, 12);
    await api.storage.local.set({ [STORAGE_KEYS.RECENT]: updated });
    return updated;
  }

  async function submitUrlToGeekClub({ targetUrl, tab, isCurrentTabUrl }) {
    if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
      showNotification('خطا در ارسال به گیک کلاب', 'فقط لینک‌های معتبر وب (HTTP/HTTPS) قابل ارسال هستند.');
      return { success: false, error: 'invalid_url' };
    }

    let state = await getExtensionState();

    if (!state.extensionToken) {
      const synced = await trySyncFromOpenGeekClubTabs(state.serverUrl);
      if (synced && synced.extensionToken) {
        state = await getExtensionState();
      }
    }

    if (!state.extensionToken) {
      setBadge('!', '#d97706');
      clearBadgeAfter(3500);
      showNotification(
        'اتصال حساب گوگل لازم است',
        'روی این اعلان کلیک کنید تا حساب گوگل شما در گیک کلاب متصل شود.',
        `${state.serverUrl}/?extension_auth=1`
      );
      await openGeekClubAuthTab(state.serverUrl);
      return { success: false, error: 'auth_required' };
    }

    setBadge('...', '#0077d9');

    let pageMeta = null;
    if (isCurrentTabUrl && tab?.id) {
      pageMeta = await extractPageMetaFromTab(tab.id);
    }

    try {
      const response = await fetch(`${state.serverUrl}/api/extension/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${state.extensionToken}`
        },
        body: JSON.stringify({
          url: targetUrl,
          title: pageMeta?.title || (isCurrentTabUrl ? tab?.title || '' : ''),
          description: pageMeta?.description || '',
          thumbnail: pageMeta?.thumbnail || ''
        })
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 401) {
        await api.storage.local.remove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER]);
        setBadge('!', '#dc2626');
        clearBadgeAfter(3500);
        showNotification(
          'نشست گوگل منقضی شد',
          'لطفاً دوباره حساب گوگل گیک کلاب را متصل کنید.',
          `${state.serverUrl}/?extension_auth=1`
        );
        return { success: false, error: 'unauthorized' };
      }

      if (!response.ok || !data.success) {
        setBadge('!', '#dc2626');
        clearBadgeAfter(3500);
        showNotification(
          'خطا در ارسال به گیک کلاب',
          data.error || 'ارسال لینک با خطا مواجه شد. لطفاً دوباره تلاش کنید.'
        );
        return { success: false, error: data.error || 'submit_failed' };
      }

      const item = data.data || {};
      await saveRecentSubmission({
        id: item.id || `sub-${Date.now()}`,
        url: targetUrl,
        title: item.title || pageMeta?.title || targetUrl,
        platform: item.platform || 'article',
        createdAt: new Date().toISOString(),
        postUrl: `${state.serverUrl}/?post=${encodeURIComponent(item.id || '')}`
      });

      setBadge('✓', '#16a34a');
      clearBadgeAfter(3500);

      const notifMsg = data.reminderMessage
        ? `${item.title || targetUrl}\n${data.reminderMessage}`
        : (item.title || targetUrl);

      if (state.showSuccessNotification) {
        showNotification(
          'با موفقیت در گیک کلاب منتشر شد',
          notifMsg,
          `${state.serverUrl}/?post=${encodeURIComponent(item.id || '')}`
        );
      }

      return { success: true, data: item };
    } catch {
      setBadge('!', '#dc2626');
      clearBadgeAfter(3500);
      showNotification(
        'خطا در ارتباط با سرور گیک کلاب',
        `امکان برقراری ارتباط با ${state.serverUrl} وجود نداشت.`
      );
      return { success: false, error: 'network_error' };
    }
  }

  api.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== CONTEXT_MENU_ID) return;
    const targetUrl = info.linkUrl || info.srcUrl || info.pageUrl || tab?.url || '';
    const isCurrentTabUrl = Boolean(!info.linkUrl && !info.srcUrl && tab?.url && targetUrl === tab.url);
    await submitUrlToGeekClub({ targetUrl, tab, isCurrentTabUrl });
  });

  api.runtime.onMessage.addListener((message) => {
    if (!message || !message.type) return false;

    if (message.type === 'EXTENSION_AUTH_SYNC') {
      const payload = message.payload || {};
      if (!payload.extensionToken || !payload.user) {
        return Promise.resolve({ ok: false });
      }
      const updateObj = {
        [STORAGE_KEYS.TOKEN]: payload.extensionToken,
        [STORAGE_KEYS.USER]: payload.user
      };
      if (payload.serverUrl) {
        updateObj[STORAGE_KEYS.SERVER_URL] = normalizeServerUrl(payload.serverUrl);
      }
      return api.storage.local.set(updateObj).then(() => {
        setBadge('✓', '#16a34a');
        clearBadgeAfter(2500);
        return { ok: true };
      });
    }

    if (message.type === 'EXTENSION_SUBMIT_URL') {
      return submitUrlToGeekClub({
        targetUrl: message.url,
        tab: message.tab || null,
        isCurrentTabUrl: Boolean(message.isCurrentTabUrl)
      });
    }

    if (message.type === 'EXTENSION_TRIGGER_SITE_SYNC') {
      return getExtensionState().then(async (state) => {
        const synced = await trySyncFromOpenGeekClubTabs(state.serverUrl);
        if (synced && synced.extensionToken) {
          return { synced: true, user: synced.user };
        }
        await openGeekClubAuthTab(state.serverUrl);
        return { synced: false, openedTab: true };
      });
    }

    if (message.type === 'EXTENSION_LOGOUT') {
      return api.storage.local.remove([STORAGE_KEYS.TOKEN, STORAGE_KEYS.USER]).then(() => ({ ok: true }));
    }

    return false;
  });
})();
