'use strict';
// Shared email pieces (v0.7.21, CEO 2 Dec), so every email looks the same:
//   header   ● Buyee Watch · Wed 2 Dec · 18:46 [TH] | 20:46 [JP]
//   flags    tiny Thai and Japanese flags drawn with plain HTML (Windows shows no flag emoji,
//            and an image would have to come from another website)
//   buttons  the two tiny priority buttons, ocean blue: light = Normal, dark = High

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ORANGE = '#f39200';
const GRAY = '#86868b';
const OCEAN = { pale: '#ade8f4', paleInk: '#03506f', light: '#48cae4', lightInk: '#03506f', dark: '#0077b6', darkInk: '#ffffff' };
// Three priorities, three ocean blues (v0.7.40): Low = pale, Normal = light, High = dark.
const PRIO = {
  low: { name: 'Low', fill: OCEAN.pale, ink: OCEAN.paleInk, line: '#48cae4', off: '#0096c7' },
  normal: { name: 'Normal', fill: OCEAN.light, ink: OCEAN.lightInk, line: OCEAN.light, off: '#0096c7' },
  high: { name: 'High', fill: OCEAN.dark, ink: OCEAN.darkInk, line: OCEAN.dark, off: OCEAN.dark },
};

const fmt = (t, timeZone, opts) => new Intl.DateTimeFormat('en-GB', { timeZone, ...opts }).format(new Date(t));
const hmIn = (t, timeZone) => fmt(t, timeZone, { hour: '2-digit', minute: '2-digit', hour12: false });
const dayIn = (t, timeZone) => fmt(t, timeZone, { weekday: 'short', day: 'numeric', month: 'short' });

const BOX = 'display:inline-block;width:16px;height:11px;vertical-align:-1px;border-radius:2px;overflow:hidden;line-height:0;font-size:0;box-shadow:0 0 0 1px rgba(0,0,0,.12)';
const stripe = (h, c) => '<span style="display:block;height:' + h + 'px;background-color:' + c + '"></span>';
const FLAG = {
  // Thailand: red, white, blue (double), white, red
  th: '<span title="Thai time" style="' + BOX + '">' + stripe(2, '#a51931') + stripe(2, '#f4f5f8') + stripe(3, '#2d2a4a') + stripe(2, '#f4f5f8') + stripe(2, '#a51931') + '</span>',
  // Japan: white with a red circle
  jp: '<span title="Japan time" style="' + BOX + ';background-color:#ffffff"><span style="display:block;width:7px;height:7px;margin:2px auto 0;border-radius:50%;background-color:#bc002d"></span></span>',
};

// "18:46 [TH] | 20:46 [JP]" for one moment.
function timePair(t, { sep = ' | ' } = {}) {
  return hmIn(t, 'Asia/Bangkok') + '&nbsp;' + FLAG.th + '<span style="color:' + GRAY + '">' + sep + '</span>' + hmIn(t, 'Asia/Tokyo') + '&nbsp;' + FLAG.jp;
}

// The line at the top of every email, with the year: "Fri 4 Dec 2026" (CEO, 2 Dec; v0.7.40).
function header(t) {
  return '<div style="font-size:13px;line-height:18px;font-weight:500;color:' + GRAY + '"><span style="color:' + ORANGE + '">●</span>&nbsp; Buyee Watch · ' +
    dayIn(t, 'Asia/Bangkok') + ' ' + fmt(t, 'Asia/Bangkok', { year: 'numeric' }) + ' · ' + timePair(t) + '</div>';
}

// Three tiny rectangles: [Low] [Normal] [High]. The item's current priority is filled and ticked.
// href(p) gives the signed link for each. Nothing is shown without links.
function prioButtons(current, href) {
  if (!href) return '';
  const one = (p) => {
    const on = current === p;
    const c = PRIO[p];
    return '<a href="' + esc(href(p)) + '" style="display:inline-block;padding:0 7px;margin-right:4px;border:1px solid ' + c.line + ';border-radius:4px;background:' + (on ? c.fill : '#ffffff') +
      ';color:' + (on ? c.ink : c.off) + ';font-size:11px;line-height:17px;font-weight:600;text-decoration:none;white-space:nowrap">' + (on ? '✓ ' : '') + c.name + '</a>';
  };
  return '<span style="white-space:nowrap">' + one('low') + one('normal') + one('high') + '</span>';
}

module.exports = { header, timePair, prioButtons, FLAG, OCEAN, PRIO, hmIn, dayIn };
