'use strict';
// Builds node-red/data/flows.json. Run:  node tools/build-flows.js
const fs = require('node:fs');
const path = require('node:path');

const TAB = 'watch_tab';
const nodes = [{ id: TAB, type: 'tab', label: 'Buyee Watch', disabled: false, info: 'One scheduler for the Watch tab (v0.7.0). Timing rules: check-rules.json. Customer monitor: /monitor (v0.7.7, details v0.7.8).' }];

function fn(job) {
  return [
    "const watch = global.get('watch');",
    'try {',
    '  const r = await ' + job + ';',
    "  node.status({ fill: 'green', shape: 'dot', text: new Date().toLocaleTimeString('en-GB') + ' ' + JSON.stringify(r).slice(0, 60) });",
    '  msg.payload = r;',
    '  return msg;',
    '} catch (e) {',
    "  node.status({ fill: 'red', shape: 'ring', text: e.message.slice(0, 60) });",
    '  node.error(e.message, msg);',
    '  return null;',
    '}',
  ].join('\n');
}

let row = 0;
function lane({ key, name, every, cron, job, note, quiet }) {
  const y = 80 + row * 100;
  row++;
  const ids = { inject: key + '_timer', fn: key + '_job', debug: key + '_out', note: key + '_note' };
  nodes.push(
    { id: ids.note, type: 'comment', z: TAB, name: note, info: '', x: 330, y: y - 35, wires: [] },
    {
      id: ids.inject,
      type: 'inject',
      z: TAB,
      name,
      props: [{ p: 'payload' }],
      repeat: every ? String(every) : '',
      crontab: cron || '',
      once: Boolean(every),
      onceDelay: '20',
      topic: '',
      payload: '',
      payloadType: 'date',
      x: 150,
      y,
      wires: [[ids.fn]],
    },
    { id: ids.fn, type: 'function', z: TAB, name: job.split('(')[0].replace('watch.', ''), func: fn(job), outputs: 1, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 420, y, wires: [[ids.debug]] },
    { id: ids.debug, type: 'debug', z: TAB, name: name + ' result', active: !quiet, tosidebar: true, console: false, tostatus: false, complete: 'payload', targetType: 'msg', x: 690, y, wires: [] }
  );
}

lane({ key: 'tick', name: 'every second', every: 1, job: 'watch.jobs.tick()', quiet: true, note: 'One scheduler: reads each auction when it is due (new items, prices, alerts, history)' });
lane({ key: 'testmail', name: 'click: test email', job: 'watch.testEmail()', note: 'Click the button to send a test alert to your Gmail' });
lane({ key: 'summary', name: 'every minute', every: 60, job: 'watch.summary.tick()', quiet: true, note: 'Morning and evening summary emails (08:00 and 16:20 Thai time), v0.7.9' });

// Customer monitor (v0.7.7): a page on this PC only (Node-RED listens on 127.0.0.1).
function web({ key, url, note, func, method = 'get' }) {
  const y = 80 + row * 100;
  row++;
  const ids = { in: key + '_in', fn: key + '_fn', out: key + '_out', note: key + '_note' };
  nodes.push(
    { id: ids.note, type: 'comment', z: TAB, name: note, info: '', x: 330, y: y - 35, wires: [] },
    { id: ids.in, type: 'http in', z: TAB, name: method.toUpperCase() + ' ' + url, url, method, upload: false, swaggerDoc: '', x: 150, y, wires: [[ids.fn]] },
    { id: ids.fn, type: 'function', z: TAB, name: key, func: func.join('\n'), outputs: 1, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [], x: 420, y, wires: [[ids.out]] },
    { id: ids.out, type: 'http response', z: TAB, name: '', statusCode: '', headers: {}, x: 690, y, wires: [] }
  );
}

web({
  key: 'monitor_page',
  url: '/monitor',
  note: 'Customer monitor: open http://127.0.0.1:1880/monitor on this PC',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.monitor.page();',
    "  msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    "  msg.payload = 'Monitor page missing: ' + e.message;",
    '}',
    'return msg;',
  ],
});
web({
  key: 'monitor_data',
  url: '/monitor/data',
  note: 'Data for the monitor page (customers, shared auctions, activity)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.monitor.data();',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorPc',
  url: '/monitor/pc',
  note: 'PC status for the monitor: CPU, memory, disks, parts, logs (v0.7.16)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.pc.status();',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorArchive',
  url: '/monitor/archive',
  note: 'Ended auctions from the price archive in C:\\BuyeeWatchData (v0.7.25)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.archive.list();',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorArchiveImg',
  url: '/monitor/archive/img/:month/:file',
  note: 'One saved product photo from the price archive (v0.7.25)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  const img = watch.archive.image(msg.req.params.month, msg.req.params.file);',
    '  msg.payload = img.body;',
    "  msg.headers = { 'Content-Type': img.type, 'Cache-Control': 'max-age=86400' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    '  msg.payload = e.message;',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorWorth',
  url: '/monitor/worth',
  note: "What it's worth: search the price archive for a brand + model (v0.7.49)",
  func: [
    "const watch = global.get('watch');",
    'try {',
    "  const q = String((msg.req.query && msg.req.query.q) || '');",
    '  msg.payload = await watch.worth.lookup(q);',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorStorage',
  url: '/monitor/storage',
  note: 'Storage budget card: sizes, growth per day, budget (v0.7.27)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.storage.status();',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'profilePicture',
  url: '/profile/picture',
  method: 'post',
  note: 'Extension sends the Google picture link at sign-in; saved to C:\\BuyeeWatchData\\user-profile (v0.7.29)',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  msg.payload = await watch.profiles.save({ token: msg.req.get('Authorization') || '', url: (msg.payload && msg.payload.url) || '' });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'fxBuyee',
  url: '/fx/buyee',
  method: 'post',
  note: "Extension sends one yen/baht pair Buyee showed; the server uses Buyee's own rate (v0.7.44)",
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const b = msg.payload || {};",
    "  msg.payload = await watch.fx.report({ token: msg.req.get('Authorization') || '', yen: b.yen, baht: b.baht });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorAvatar',
  url: '/monitor/avatar/:id',
  note: "A customer's saved profile picture (v0.7.29)",
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  const img = watch.profiles.image(msg.req.params.id);',
    '  msg.payload = img.body;',
    "  msg.headers = { 'Content-Type': img.type, 'Cache-Control': 'max-age=3600' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    '  msg.payload = e.message;',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorLog',
  url: '/monitor/log/:group/:name',
  note: 'The last 300 lines of one log file, as plain text (v0.7.16)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.pc.log(msg.req.params.group, msg.req.params.name);',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    '  msg.payload = e.message;',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitor_customer',
  url: '/monitor/customer/:id',
  note: "One customer's items, loaded when their card is opened (v0.7.8)",
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.monitor.customer(msg.req.params.id);',
    "  msg.headers = { 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

// Home page for each account (v0.7.51). Public through Tailscale Funnel (/home); the signed ?u=&s= in the
// link from the digest email decides whose page it is.
const homeJson = (call) => [
  "const watch = global.get('watch');",
  'try {',
  '  msg.payload = await ' + call + ';',
  "  msg.headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };",
  '} catch (e) {',
  '  msg.statusCode = e.status || 500;',
  '  msg.payload = { error: e.message };',
  '}',
  'return msg;',
];
web({
  key: 'home_page',
  url: '/home',
  note: 'Home page for each account (v0.7.51), opened from the digest email',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.home.page();',
    "  msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };",
    '} catch (e) {',
    '  msg.statusCode = 500;',
    "  msg.payload = 'Home page missing: ' + e.message;",
    '}',
    'return msg;',
  ],
});
web({ key: 'home_data', url: '/home/data', note: "Home: this person's items, prices by kind (signed)", func: homeJson('watch.home.data(msg.req.query)') });
web({ key: 'home_worth', url: '/home/worth', note: "Home: What it's worth lookup (signed, prices only)", func: homeJson('watch.home.lookup(msg.req.query)') });
web({ key: 'home_priority', url: '/home/priority', method: 'post', note: 'Home: Low / Normal / High for one own item (signed)', func: homeJson('watch.home.setPriority(msg.req.query, msg.payload)') });
web({ key: 'home_bid', url: '/home/bid', method: 'post', note: 'Home: "I bid" sets your bid or sniper bid on one auction (signed, v0.7.58)', func: homeJson('watch.home.setBid(msg.req.query, msg.payload)') });
web({ key: 'home_bid_clear', url: '/home/bid/clear', method: 'post', note: 'Home: remove your bid from one item; the watch stays (signed, v0.7.58)', func: homeJson('watch.home.clearBid(msg.req.query, msg.payload)') });
web({
  key: 'home_icon',
  url: '/home/icon.png',
  note: 'Home: the icon for Add to Home Screen (public, no account data), v0.7.60',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.home.touchIcon();',
    "  msg.headers = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' };",
    '} catch (e) {',
    '  msg.statusCode = 404;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    "  msg.payload = 'No icon';",
    '}',
    'return msg;',
  ],
});

web({
  key: 'home_img',
  url: '/home/img/:month/:file',
  note: 'Home: a saved product photo from the price archive (signed)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  const img = watch.home.image(msg.req.query, msg.req.params.month, msg.req.params.file);',
    '  msg.payload = img.body;',
    "  msg.headers = { 'Content-Type': img.type, 'Cache-Control': 'private, max-age=86400' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    '  msg.payload = e.message;',
    '}',
    'return msg;',
  ],
});

web({
  key: 'alerts_level',
  url: '/alerts',
  note: 'Alert level buttons in the summary emails (signed links), v0.7.9',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.summary.setLevel(msg.req.query);',
    '} catch (e) {',
    '  msg.statusCode = 500;',
    "  msg.payload = 'Could not save: ' + e.message;",
    '}',
    "msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    'return msg;',
  ],
});
web({
  key: 'alerts_item',
  url: '/alerts/item',
  note: '"Stop alerts for this item" links in emails (signed), v0.7.12',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.summary.setItemAlerts(msg.req.query);',
    '} catch (e) {',
    '  msg.statusCode = 500;',
    "  msg.payload = 'Could not save: ' + e.message;",
    '}',
    "msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    'return msg;',
  ],
});
web({
  key: 'summary_preview',
  url: '/summary/preview/:id',
  note: "See a customer's summary email in the browser, not sent (?slot=morning)",
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = await watch.summary.preview(msg.req.params.id, msg.req.query.slot);',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = e.message;',
    '}',
    "msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    'return msg;',
  ],
});

web({
  key: 'monitorSent',
  url: '/monitor/sent/:day/:id',
  note: 'One email exactly as it was sent to a customer (copies kept 30 days, v0.7.22)',
  func: [
    "const watch = global.get('watch');",
    'try {',
    '  msg.payload = watch.monitor.sentEmail(msg.req.params.day, msg.req.params.id);',
    "  msg.headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    "  msg.headers = { 'Content-Type': 'text/plain; charset=utf-8' };",
    '  msg.payload = e.message;',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitor_viewas',
  url: '/monitor/viewas/:id',
  note: "View as this user: a look-only link to that person's Home (v0.7.58). Console only.",
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const base = /^https:/.test(watch.linkBase || '') ? watch.linkBase : '';",
    '  msg.payload = { url: watch.home.viewLink(base, msg.req.params.id) };',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitor_bid',
  url: '/monitor/bid',
  method: 'post',
  note: "Add a bid for an account from the console (v0.7.58). POST from the monitor only.",
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    "if (msg.req.get('X-Buyee-Watch') !== 'monitor') { msg.statusCode = 403; msg.payload = { error: 'Only from the monitor' }; return msg; }",
    'try {',
    '  msg.payload = await watch.home.bids.set(String((msg.payload && msg.payload.owner) || ""), msg.payload || {});',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

// People without the extension (v0.7.62): console only.
for (const [key, call, note] of [
  ['person', 'watch.people.add(msg.payload || {})', 'Add a person by Gmail: their emails go to them (v0.7.62). POST from the monitor only.'],
  ['watch', 'watch.people.watch(msg.payload || {})', 'Watch an auction for a person (v0.7.62). POST from the monitor only.'],
  ['person_link', 'watch.people.newHomeLink(msg.payload || {})', 'New Home link: closes the links a person has (v0.7.66). POST from the monitor only.'],
  ['person_delete', 'watch.people.remove(msg.payload || {})', 'Delete a person and everything we keep about them (v0.7.66). POST from the monitor only.'],
]) {
  web({
    key: 'monitor_' + key,
    url: '/monitor/' + key.replace('_', '/'),
    method: 'post',
    note,
    func: [
      "const watch = global.get('watch');",
      "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
      "if (msg.req.get('X-Buyee-Watch') !== 'monitor') { msg.statusCode = 403; msg.payload = { error: 'Only from the monitor' }; return msg; }",
      'try {',
      '  msg.payload = await ' + call + ';',
      '} catch (e) {',
      '  msg.statusCode = e.status || 500;',
      '  msg.payload = { error: e.status ? e.message : "Not saved. Try again; if it repeats, tell Claude." };',
      '}',
      'return msg;',
    ],
  });
}

web({
  key: 'monitor_person_about',
  url: '/monitor/person/:id',
  note: 'What the server keeps about a person, counts only (v0.7.66). Console only.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    '  msg.payload = await watch.people.about(msg.req.params.id);',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.status ? e.message : "Could not read this. Try again; if it repeats, tell Claude." };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorPriority',
  url: '/monitor/item/:id',
  method: 'post',
  note: 'Blue Normal / High buttons in a customer sheet (v0.7.21). POST from the monitor only.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    "if (msg.req.get('X-Buyee-Watch') !== 'monitor') { msg.statusCode = 403; msg.payload = { error: 'Only from the monitor' }; return msg; }",
    'try {',
    '  msg.payload = await watch.monitor.setPriority(msg.req.params.id, msg.req.query.p);',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'summary_test',
  url: '/summary/test/:id',
  method: 'post',
  note: "Send a customer's summary now, marked [TEST] (v0.7.18). POST from the monitor only.",
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    "// Only the monitor page can ask: it sends this header, and other web pages cannot (no CORS).",
    "if (msg.req.get('X-Buyee-Watch') !== 'monitor') { msg.statusCode = 403; msg.payload = { error: 'Only from the monitor' }; return msg; }",
    'try {',
    '  msg.payload = await watch.summary.sendTest(msg.req.params.id, msg.req.query.slot);',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorUpdate',
  url: '/monitor/update',
  method: 'get',
  note: 'Updates card: version, what waits in the update folder, progress (v0.7.45). The update task also uses it to check a new version runs.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    '  msg.payload = watch.updates.info();',
    '} catch (e) {',
    '  msg.statusCode = 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'monitorUpdateDo',
  url: '/monitor/update/:action',
  method: 'post',
  note: 'Install / Roll back buttons (v0.7.45): only writes the request; the Windows task "Buyee Watch update" does it. POST from the monitor only.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    "if (msg.req.get('X-Buyee-Watch') !== 'monitor') { msg.statusCode = 403; msg.payload = { error: 'Only from the monitor' }; return msg; }",
    'try {',
    '  msg.payload = watch.updates.request(msg.req.params.action);',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message };',
    '}',
    'return msg;',
  ],
});

web({
  key: 'extHello',
  url: '/ext/hello',
  method: 'get',
  note: 'Extension finds its server (v0.7.48): app name, version, terms version.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    '  msg.payload = watch.ext.hello();',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extTermsGet',
  url: '/ext/terms',
  method: 'get',
  note: 'Has this signed-in person accepted the current terms? (v0.7.48)',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  msg.payload = await watch.ext.termsStatus({ token: msg.req.get('Authorization') || '' });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extTermsPost',
  url: '/ext/terms',
  method: 'post',
  note: 'The tick box: records who accepted which terms version, and when (v0.7.48).',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  msg.payload = await watch.ext.acceptTerms({ token: msg.req.get('Authorization') || '', version: (msg.payload || {}).version, agent: msg.req.get('User-Agent') || '' });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extPbGet',
  url: '/ext/pb/*',
  method: 'get',
  note: 'Only the PocketBase calls the extension needs: sign-in and its own items (v0.7.48). Everything else 404.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const q = (msg.req.originalUrl.split('?')[1]) || '';",
    "  const r = await watch.ext.pb({ method: 'GET', path: '/' + msg.req.params[0], query: q, token: msg.req.get('Authorization') || '', body: msg.payload });",
    '  msg.statusCode = r.status;',
    '  msg.payload = r.body;',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extPbPost',
  url: '/ext/pb/*',
  method: 'post',
  note: 'Only the PocketBase calls the extension needs: sign-in and its own items (v0.7.48). Everything else 404.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const q = (msg.req.originalUrl.split('?')[1]) || '';",
    "  const r = await watch.ext.pb({ method: 'POST', path: '/' + msg.req.params[0], query: q, token: msg.req.get('Authorization') || '', body: msg.payload });",
    '  msg.statusCode = r.status;',
    '  msg.payload = r.body;',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extPbPatch',
  url: '/ext/pb/*',
  method: 'patch',
  note: 'Only the PocketBase calls the extension needs: sign-in and its own items (v0.7.48). Everything else 404.',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const q = (msg.req.originalUrl.split('?')[1]) || '';",
    "  const r = await watch.ext.pb({ method: 'PATCH', path: '/' + msg.req.params[0], query: q, token: msg.req.get('Authorization') || '', body: msg.payload });",
    '  msg.statusCode = r.status;',
    '  msg.payload = r.body;',
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extProfilePicture',
  url: '/ext/profile/picture',
  method: 'post',
  note: 'Same as /profile/picture, through the door (v0.7.48).',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  msg.payload = await watch.profiles.save({ token: msg.req.get('Authorization') || '', url: (msg.payload && msg.payload.url) || '' });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

web({
  key: 'extFxBuyee',
  url: '/ext/fx/buyee',
  method: 'post',
  note: 'Same as /fx/buyee, through the door (v0.7.48).',
  func: [
    "const watch = global.get('watch');",
    "msg.headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };",
    'try {',
    "  const b = msg.payload || {};",
    "  msg.payload = await watch.fx.report({ token: msg.req.get('Authorization') || '', yen: b.yen, baht: b.baht });",
    '} catch (e) {',
    '  msg.statusCode = e.status || 500;',
    '  msg.payload = { error: e.message, terms: e.terms };',
    '}',
    'return msg;'
  ],
});

const out = path.join(__dirname, '..', 'node-red', 'data', 'flows.json');
fs.writeFileSync(out, JSON.stringify(nodes, null, 2) + '\n');
console.log('wrote ' + out + ' (' + nodes.length + ' nodes)');
