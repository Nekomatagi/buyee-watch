'use strict';
// Wires the pieces together from .env settings. Loaded once by settings.js.

const yahoo = require('./yahoo');
const ai = require('./ai');
const { createPb } = require('./pb');
const { createMailer, buildEmail } = require('./mail');
const { createFx } = require('./fx');
const { createJobs } = require('./jobs');
const { createLogger } = require('./log');
const { createUptime, buildDowntimeEmail, sendLater } = require('./uptime');
const { createMonitor } = require('./monitor');
const { createPc } = require('./pc');
const { createSentStore } = require('./sent');
const { createSummary } = require('./summary');
const { createArchive } = require('./archive');
const { createRepair } = require('./repair');
const { createWorth } = require('./worth');
const { createHome } = require('./home');
const { createPeople } = require('./people');
const { createHomeLinks } = require('./homelinks');
const { createStorage } = require('./storage');
const { createUpdates } = require('./updates');
const { createExtApi } = require('./extapi');
const { createProfiles } = require('./profiles');
const path = require('node:path');

const env = process.env;

// Event log on the SSD: logs/app/YYYY-MM-DD.jsonl in the server folder (90 days, max 500 MB).
const LOG_DIR = env.LOG_DIR || path.join(__dirname, '..', '..', '..', 'logs', 'app');
const DATA_DIR = env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data');
const logger = createLogger({
  dir: LOG_DIR,
  keepDays: Number(env.LOG_KEEP_DAYS || 90),
  maxBytes: Number(env.LOG_MAX_MB || 500) * 1024 * 1024,
});
let version = '?';
try {
  version = require('../../../package.json').version;
} catch {}
logger.info('server.start', { version, gmail: Boolean(env.GMAIL_REFRESH_TOKEN), deepl: Boolean(env.DEEPL_API_KEY) });

const pb = createPb({
  url: env.PB_URL || 'http://pocketbase:8090',
  email: env.PB_ADMIN_EMAIL,
  password: env.PB_ADMIN_PASSWORD,
});

const mailer = createMailer({
  clientId: env.GMAIL_CLIENT_ID,
  clientSecret: env.GMAIL_CLIENT_SECRET,
  refreshToken: env.GMAIL_REFRESH_TOKEN,
  address: env.GMAIL_ADDRESS,
});

// Downtime alert: a heartbeat every minute in data/heartbeat.json. After a gap of more than
// DOWNTIME_ALERT_MIN minutes (default 10) the owner gets one short email.
const uptime = createUptime({
  file: path.join(DATA_DIR, 'heartbeat.json'),
  gapMs: Number(env.DOWNTIME_ALERT_MIN || 10) * 60 * 1000,
  onGap: async (gap) => {
    logger.warn('server.downtime', gap);
    if (!env.GMAIL_REFRESH_TOKEN) return;
    try {
      await sendLater(() => mailer.send(buildDowntimeEmail(gap)));
      logger.info('email.sent', { kind: 'downtime', minutes: gap.minutes });
    } catch (e) {
      logger.error('email.failed', { kind: 'downtime', error: e });
    }
  },
});
function beat() {
  try {
    uptime.beat();
  } catch (e) {
    logger.error('uptime.error', { error: e });
  }
}
beat();
setInterval(beat, 60 * 1000).unref();

// Yen → baht at Buyee's own rate (v0.7.44): reported by the extension from Buyee pages the customer
// already has open; until then the market rate + the last markup learned (BUYEE_FX_MARKUP, default 5.8).
const FX_MARKUP = env.BUYEE_FX_MARKUP != null && env.BUYEE_FX_MARKUP.trim() !== '' && Number.isFinite(Number(env.BUYEE_FX_MARKUP)) ? Number(env.BUYEE_FX_MARKUP) : 5.8;
const fxStore = createFx({ dataDir: DATA_DIR, pbUrl: env.PB_URL || 'http://pocketbase:8090', markupPct: FX_MARKUP, logger });
const fx = () => fxStore.rate();
fx.info = () => fxStore.info();

// How often to read each auction: check-rules.json in the server folder (defaults if missing or broken).
function loadRules() {
  try {
    return JSON.parse(require('node:fs').readFileSync(path.join(__dirname, '..', '..', '..', 'check-rules.json'), 'utf8'));
  } catch (e) {
    logger.warn('rules.default', { why: e.message });
    return {};
  }
}

// Signs the alert-level buttons in summary emails. Made once, kept in the data folder (not in .env).
function linkSecret() {
  const fsx = require('node:fs');
  const file = path.join(DATA_DIR, 'link-secret.txt');
  try {
    const s = fsx.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  } catch {}
  const s = require('node:crypto').randomBytes(32).toString('hex');
  fsx.mkdirSync(DATA_DIR, { recursive: true });
  fsx.writeFileSync(file, s);
  return s;
}

const LINK_BASE = env.PUBLIC_URL || 'http://127.0.0.1:1880';
const LINK_SECRET = linkSecret();
const homeLinks = createHomeLinks({ dataDir: DATA_DIR }); // each person's link number (v0.7.66)
// Signed "stop alerts for this item" links in alert emails (v0.7.12).
const links = {
  stopItem: (id) => require('./summary').itemLink(LINK_BASE, LINK_SECRET, id),
  priority: (id, p) => require('./summary').priorityLink(LINK_BASE, LINK_SECRET, id, p), // v0.7.21
};

// Today's counts (reads, emails...) are saved every minute, so a restart doesn't reset them (v0.7.8).
const DAY_FILE = path.join(DATA_DIR, 'day-stats.json');
let initialDay = null;
try {
  initialDay = JSON.parse(require('node:fs').readFileSync(DAY_FILE, 'utf8'));
} catch {}

// A copy of every email sent, for the monitor (v0.7.22). Next to the event logs, 30 days.
const sent = createSentStore({ dir: env.SENT_DIR || path.join(path.dirname(LOG_DIR), 'sent') });

// Long-term price archive (v0.7.24): what things really sold for, plus one small photo each.
// Outside the server folder on purpose (C:\BuyeeWatchData), so it survives updates and clean-ups.
const ARCHIVE_DIR = env.ARCHIVE_DIR || (process.platform === 'win32' ? 'C:\\BuyeeWatchData' : path.join(DATA_DIR, 'archive'));
const archive = createArchive({ dir: ARCHIVE_DIR, fx, logger });
setTimeout(() => archive.backfill(pb).catch((e) => logger.warn('archive.backfill_failed', { error: e })), 60 * 1000);
// Price paths for auctions archived before v0.7.43 (one time; later ones get it when they end).
setTimeout(() => archive.backfillPaths(pb).catch((e) => logger.warn('archive.paths_failed', { error: e })), 3 * 60 * 1000);
// Bid steps for auctions archived before v0.7.50 (one time, while their reads are still in PocketBase).
setTimeout(() => archive.backfillSteps(pb).catch((e) => logger.warn('archive.steps_failed', { error: e })), 5 * 60 * 1000);
// The 12 wrong final prices of December 2026: read again on Yahoo, one time (v0.7.68).
const repair = createRepair({ pb, archive, file: path.join(DATA_DIR, 'repair-0.7.68.json'), logger });
setTimeout(repair.run, 2 * 60 * 1000);
// What it's worth (v0.7.49, Sprint 2B): search the archive; "similar items sold for" in alert emails.
const worth = createWorth({ archive, fx });

const jobs = createJobs({
  archive,
  worth,
  sent,
  initialDay,
  links,
  pb,
  mailer,
  fx,
  readItem: (id) => yahoo.fetchItem(id),
  ai: {
    translateTitle: (text) => ai.translateTitle(text, { key: env.DEEPL_API_KEY }),
    // English + Japanese 2-line summaries in one model call (v0.7.56).
    summarizeBoth: (item) => ai.summarizeBoth(item, { url: env.OLLAMA_URL || 'http://ollama:11434', model: env.OLLAMA_MODEL }),
  },
  config: {
    defaultLevel: env.ALERT_LEVEL_DEFAULT || 'low', // v0.7.40: everyone starts on Low (the 4 digests); Normal / High one click away
    jumpPct: Number(env.JUMP_PCT || 30),
    jumpMinYen: Number(env.JUMP_MIN_YEN || 1000),
    rules: loadRules(),
  },
  log: (m) => console.log('[watch] ' + m),
  logger,
});

setInterval(() => {
  try {
    require('node:fs').writeFileSync(DAY_FILE, JSON.stringify(jobs.stats()));
  } catch {}
}, 60 * 1000).unref();

// Sends a test alert using a real watched item when there is one (else a sample).
async function testEmail() {
  let item = null;
  try {
    const items = await pb.list('items', { filter: 'status = "running"', sort: 'end_time' });
    item = items[0] || null;
  } catch (e) {
    console.log('[watch] test email: ' + e.message);
  }
  const sample = item || {
    auction_id: 'x1252813999',
    title_en: 'Test: Seiko automatic (sample)',
    summary_en: 'This is a test email from your watch server.\nIf you see it, Gmail alerts work.',
    price: 2400,
    bids: 12,
    end_time: new Date(Date.now() + 5 * 60000).toISOString(),
  };
  const mail = buildEmail('5m', sample, { rate: await fx().catch(() => null) });
  mail.subject = '[TEST] ' + mail.subject;
  await mailer.send(mail);
  logger.info('email.test', { auction: sample.auction_id, real_item: Boolean(item) });
  return 'sent to ' + env.GMAIL_ADDRESS + (item ? ' (real item ' + item.auction_id + ')' : ' (sample)');
}

// Customer monitor page: http://127.0.0.1:1880/monitor (this PC only).
const monitor = createMonitor({ pb, jobs, fx, sent, terms: () => (ext ? ext.accepted() : {}), logDir: LOG_DIR, dataDir: DATA_DIR, version });

// PC section of the monitor (v0.7.16): CPU, memory, disks, parts answering, logs.
const ROOT = path.join(__dirname, '..', '..', '..');
const pcDisks = [...new Set([path.parse(ROOT).root, path.parse(LOG_DIR).root, process.platform === 'win32' ? 'C:\\' : '/'])];
// Customer profile pictures (v0.7.29): saved at Google sign-in, shown on the monitor's customer cards.
const profiles = createProfiles({ dir: path.join(ARCHIVE_DIR, 'user-profile'), pbUrl: env.PB_URL || 'http://pocketbase:8090', logger });

// Storage budget card (v0.7.27): everything the server keeps, against the CEO's budget.
// 20 GB since v0.7.58 (CEO 9 Dec: drive C: is for other projects too; we use ~0.4 GB, ~50 MB a day).
const storage = createStorage({
  budgetGB: Number(env.STORAGE_BUDGET_GB || 20),
  historyFile: path.join(DATA_DIR, 'storage-history.json'),
  parts: [
    { key: 'db', name: 'Database', dir: path.join(ROOT, 'data') },
    { key: 'logs', name: 'Event logs', dir: path.join(ROOT, 'logs', 'app') },
    { key: 'sent', name: 'Sent email copies', dir: env.SENT_DIR || path.join(path.dirname(LOG_DIR), 'sent') },
    { key: 'prices', name: 'Price archive · records', dir: path.join(ARCHIVE_DIR, 'prices') },
    { key: 'photos', name: 'Price archive · photos', dir: path.join(ARCHIVE_DIR, 'images') },
    { key: 'profiles', name: 'Profile pictures', dir: path.join(ARCHIVE_DIR, 'user-profile') },
    { key: 'snapshots', name: 'Snapshots', dir: env.SNAPSHOT_DIR || (process.platform === 'win32' ? 'C:\\buyee-watch-snapshots' : path.join(ROOT, 'snapshots')) },
  ],
});

const pc = createPc({
  disks: pcDisks,
  logDirs: { server: path.join(ROOT, 'logs'), events: LOG_DIR },
  probes: {
    'PocketBase (database)': (env.PB_URL || 'http://pocketbase:8090') + '/api/health',
    'Ollama (AI summaries)': (env.OLLAMA_URL || 'http://ollama:11434') + '/api/tags',
  },
  services: {}, // RustDesk was removed from the PC on 20 Dec 2026 (v0.7.62)
  heartbeatFile: path.join(DATA_DIR, 'heartbeat.json'),
});
pc.start();

// 4 digests a day (v0.7.40): 08:00, 11:45, 17:30, 22:30 Thai time, unless SUMMARY_TIMES gives 4 other times.
const summary = createSummary({
  sent,
  pb,
  mailer,
  fx,
  logger,
  stateFile: path.join(DATA_DIR, 'summary-state.json'),
  times: env.SUMMARY_TIMES || '',
  linkBase: LINK_BASE,
  secret: LINK_SECRET,
  linkNo: homeLinks.number,
  defaultLevel: env.ALERT_LEVEL_DEFAULT || 'low',
});

// Home page for each account (v0.7.51): personal signed link in every digest, public through Funnel (/home).
const home = createHome({ pb, worth, archive, fx, secret: LINK_SECRET, linkNo: homeLinks.number, dataDir: DATA_DIR, defaultLevel: env.ALERT_LEVEL_DEFAULT || 'low', logger });

// Install updates from the console, also on the phone (v0.7.45). The Windows task does the work.
const updates = createUpdates({ root: ROOT, dataDir: DATA_DIR, logger });

// The door for the extension from any PC (v0.7.48): /ext, public through Tailscale Funnel.
const ext = createExtApi({ dataDir: DATA_DIR, pbUrl: env.PB_URL || 'http://pocketbase:8090', version, forget: (id) => pb.remove('users', id), logger });

// People without the extension (v0.7.62): their own account, made in the console. Also: delete a person
// and close their Home links (v0.7.66).
const people = createPeople({ pb, dataDir: DATA_DIR, logger, sent, profiles, homeLinks, isMaster: home.isMaster, gmail: env.GMAIL_ADDRESS || '' });

module.exports = { linkBase: LINK_BASE, people, jobs, testEmail, yahoo, logger, monitor, summary, pc, archive, worth, home, storage, profiles, fx: fxStore, updates, ext };
