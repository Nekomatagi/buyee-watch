'use strict';
// Comebacks (v0.7.64–0.7.65): nobody bought it, so Yahoo listed the same auction again for a new round.
// One place decides what a comeback is, so the emails, Home and the console always show the same number.
// Nothing extra is stored: the history rows remember the old end time.

const { isRelisted } = require('./alerts');

const pbDate = (t) => new Date(t).toISOString().replace('T', ' ');
const live = (i) => i.status === 'new' || i.status === 'running';

// History rows of running items whose end time has already passed:
// extended (a few minutes) or listed again (12 hours or more). Never blocks a page or an email.
function pastEnds(pb, t, owner = '') {
  return pb
    .list('history', {
      filter: 'item.status = "running" && ' + (owner ? 'item.owner = "' + owner + '"' : 'item.owner != ""') + ' && end_time != "" && end_time < "' + pbDate(t) + '"',
      sort: 'end_time',
      fields: 'item,end_time',
    })
    .catch(() => []);
}

// Adds relisted_at (ms) to every comeback: the end of its last round.
function markRelisted(items, rows) {
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const h of rows || []) {
    const i = h && byId.get(h.item);
    if (i && live(i) && isRelisted(h.end_time, i.end_time)) i.relisted_at = Math.max(i.relisted_at || 0, new Date(h.end_time).getTime());
  }
  return items;
}

module.exports = { pastEnds, markRelisted };
