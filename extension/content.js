// Buyee Watch – page helper. Only tells the background worker which auction's
// watch button was clicked, as a backup check. Reads nothing else.
document.addEventListener(
  'click',
  (e) => {
    const btn = e.target.closest && e.target.closest('#addWatch, .recommendItem__watch-list-btn, [data-id].watchButton');
    if (btn && btn.dataset && btn.dataset.id) chrome.runtime.sendMessage({ type: 'watchClick', id: btn.dataset.id });
  },
  true
);
