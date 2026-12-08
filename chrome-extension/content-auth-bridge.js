/* global chrome */
(function () {
  // Activate strictly on actual GeekClub web app pages
  const isGeekClubPage = Boolean(document.querySelector('meta[name="geekclub-app"][content="geekclub"]'));
  if (!isGeekClubPage) return;

  // Announce extension presence to GeekClub web app
  try {
    window.postMessage(
      { type: 'GEEKCLUB_EXTENSION_INSTALLED', version: '1.0.0' },
      window.location.origin
    );
  } catch {}

  // Listen for verified Google auth sync payloads emitted by GeekClub
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'GEEKCLUB_EXTENSION_AUTH_READY') return;
    if (!data.payload || !data.payload.extensionToken || !data.payload.user) return;

    chrome.runtime.sendMessage(
      {
        type: 'EXTENSION_AUTH_SYNC',
        payload: {
          ...data.payload,
          serverUrl: data.payload.serverUrl || window.location.origin
        }
      },
      () => {
        try {
          window.postMessage(
            { type: 'GEEKCLUB_EXTENSION_SYNC_CONFIRMED', email: data.payload.user.email || '' },
            window.location.origin
          );
        } catch {}
      }
    );
  });

  // Listen for sync requests coming from the extension popup or background worker
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'REQUEST_SITE_AUTH_SYNC') return false;

    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        window.removeEventListener('message', onSiteReply);
        sendResponse({ synced: false });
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

      chrome.runtime.sendMessage(
        { type: 'EXTENSION_AUTH_SYNC', payload },
        () => {
          sendResponse({
            synced: Boolean(payload.extensionToken),
            extensionToken: payload.extensionToken || '',
            user: payload.user || null
          });
        }
      );
    }

    window.addEventListener('message', onSiteReply);
    window.postMessage({ type: 'GEEKCLUB_REQUEST_EXTENSION_SYNC' }, window.location.origin);
    return true;
  });
})();
