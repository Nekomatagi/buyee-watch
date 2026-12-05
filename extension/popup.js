import { pb, getAuth, getLog } from './shared.js';

chrome.action.setBadgeText({ text: '' });

const a = await getAuth();
document.getElementById('ver').textContent = chrome.runtime.getManifest().version;
document.getElementById('who').textContent = a ? 'Signed in as ' + a.email : 'Not signed in yet.';

// How many items this account is watching (alerts on), straight from the server.
if (a) {
  const count = document.getElementById('count');
  try {
    const filter = 'status != "ended" && status != "error" && (alert_1h = true || alert_5m = true || alert_jump = true)';
    const res = await fetch((await pb()) + '/api/collections/items/records?perPage=1&fields=id&filter=' + encodeURIComponent(filter), {
      headers: { Authorization: a.token },
    });
    if (res.status === 401 || res.status === 403) {
      count.textContent = 'Sign-in ran out. Open "Account and help" to sign in again.';
      count.className = 'err';
    } else {
      if (!res.ok) throw new Error();
      const n = (await res.json()).totalItems;
      count.innerHTML = 'Watching <b>' + Number(n) + '</b> item' + (n === 1 ? '' : 's');
    }
  } catch {
    count.textContent = 'Watch server not reachable. Check your internet.';
    count.className = 'err';
  }
  count.hidden = false;
}

const log = await getLog();
if (log.length) {
  const ul = document.getElementById('log');
  ul.textContent = '';
  for (const e of log.slice(0, 8)) {
    const li = document.createElement('li');
    const t = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.textContent = t + ' – ' + e.text;
    if (e.error) li.className = 'err';
    ul.appendChild(li);
  }
}
