/* global browser, chrome */
(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const isGeekClubPage = Boolean(document.querySelector('meta[name="geekclub-app"][content="geekclub"]'));
  if (!isGeekClubPage) return;

  try {
    window.postMessage(
      { type: 'GEEKCLUB_EXTENSION_INSTALLED', version: '1.0.0', browser: 'firefox' },
      window.location.origin
    );
  } catch {}

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'GEEKCLUB_EXTENSION_AUTH_READY') return;
    if (!data.payload || !data.payload.extensionToken || !data.payload.user) return;

    api.runtime
      .sendMessage({
        type: 'EXTENSION_AUTH_SYNC',
        payload: {
          ...data.payload,
          serverUrl: data.payload.serverUrl || window.location.origin
        }
      })
      .then(() => {
        try {
          window.postMessage(
            { type: 'GEEKCLUB_EXTENSION_SYNC_CONFIRMED', email: data.payload.user.email || '' },
            window.location.origin
          );
        } catch {}
      })
      .catch(() => {});
  });

  api.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'REQUEST_SITE_AUTH_SYNC') return false;

    return new Promise((resolve) => {
      let settled = false;
      const timeoutId = setTimeout(() => {
        if (!settled) {
          settled = true;
          window.removeEventListener('message', onSiteReply);
          resolve({ synced: false });
        }
      }, 3000);

      function onSiteReply(event) {
        if (event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || data.type !== 'GEEKCLUB_EXTENSION_AUTH_READY') return;
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        window.removeEventListener('message', onSiteReply);

        const payload = {
          ...data.payload,
          serverUrl: data.payload?.serverUrl || window.location.origin
        };

        api.runtime
          .sendMessage({ type: 'EXTENSION_AUTH_SYNC', payload })
          .then(() => {
            resolve({
              synced: Boolean(payload.extensionToken),
              extensionToken: payload.extensionToken || '',
              user: payload.user || null
            });
          })
          .catch(() => resolve({ synced: false }));
      }

      window.addEventListener('message', onSiteReply);
      window.postMessage({ type: 'GEEKCLUB_REQUEST_EXTENSION_SYNC' }, window.location.origin);
    });
  });
})();
