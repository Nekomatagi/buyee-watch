// Buyee Watch – page helper.
// 1. Tells the background worker which auction's watch button was clicked, as a backup check.
// 2. Buyee's baht rate (v0.1.7): Buyee shows prices as "7,000 YEN (1,566.81฿)". The helper takes the
//    biggest such pair on the page you have open, so the server can show baht exactly like Buyee.
//    Only these two numbers are sent; nothing about you or the page. It never loads anything from Buyee.
document.addEventListener(
  'click',
  (e) => {
    const btn = e.target.closest && e.target.closest('#addWatch, .recommendItem__watch-list-btn, [data-id].watchButton');
    if (btn && btn.dataset && btn.dataset.id) chrome.runtime.sendMessage({ type: 'watchClick', id: btn.dataset.id });
  },
  true
);

(function buyeeRate() {
  const PAIR = /([\d,]{4,})\s*(?:YEN|円)\s*\(\s*([\d,]+\.\d{2})\s*฿\s*\)/g;
  const text = (document.body && document.body.innerText) || '';
  let best = null;
  for (const m of text.matchAll(PAIR)) {
    const yen = Number(m[1].replace(/,/g, ''));
    const baht = Number(m[2].replace(/,/g, ''));
    if (yen >= 1000 && baht > 0 && (!best || yen > best.yen)) best = { yen, baht };
  }
  if (best) chrome.runtime.sendMessage({ type: 'buyeeRate', yen: best.yen, baht: best.baht });
})();
