# Watch server (v0.7.68)

Collects price history for the app's **Watch** tab and sends Gmail alerts.
Private: keep this folder in the private repo only.

## What runs

| Part | Job |
|---|---|
| Node-RED | One scheduler, every second: reads each auction when it is due (new items, prices, alerts, history) |
| PocketBase | Database; the app reads it over HTTPS |
| Ollama | 2-line English summary, once per item |
| Caddy | Optional: HTTPS if you use the app away from this PC |

Data comes from the **Yahoo Auctions page** of each auction (same ID as the Buyee link).
Buyee pages block automated readers, so the server never reads Buyee.

## How often each auction is read (`check-rules.json`)

| Time left | Read every |
|---|---|
| More than 48 h | 30 min, up to 2 h while nothing changes |
| 48 h to 1 h | 5 min, up to 15 min while nothing changes |
| Last hour | 1 min |
| Last 5 min (and after each auto-extend) | 5 s |
| After the end | one final read, then stop |

One read at a time, at least 1 s apart. History keeps a row only when price, bids or end time change.
**Good guest:** the reader always says who it is, asks for compressed pages, and never hides behind other IPs.
If Yahoo asks us to slow down (CAPTCHA, HTTP 403/429), reads keep going one at a time every 15 → 30 → 60 → 120 s, and get faster again after 30 calm minutes (`slowDown` in `check-rules.json`). You get one email.
The log has one `reads.daily` line a day. Change a number in `check-rules.json`, then run `restart-server.cmd`.

## Simulator (try before you change)

`npm run simulate` plays 3 days of the CEO (77 watched items) and testers A–J against the real scheduler, with a pretend Yahoo built from real Buyee auctions (a test set in `tools/sim/sets/`). It never reads Yahoo and never touches the real database. It reports reads per day and per minute, missed endings, emails per person, database growth and download size, three ways: today, shared auctions (story 4), and with a 10-minute CAPTCHA.
Try new timings first: copy `check-rules.json`, change it, then `node tools/simulate.js --rules my-rules.json`.
Test sets are frozen in `tools/sim/sets/` (set 1: 2 Dec morning, random picks; set 2: the CEO's own 115 picks). The newest set runs by default; `--set set1-2026-12-02-am` replays an older one.

## Setup on Windows, no Docker (once)

These scripts run the server directly on Windows (no Docker).

1. **Fill `.env`** (copy of `.env.example`): `PB_ADMIN_PASSWORD` and `DEEPL_API_KEY`. Leave `DATA_DIR` empty.
2. **Install everything:** open PowerShell and run
   ```
   powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\setup.ps1
   ```
   If it installs Node.js or Ollama, it asks you to open a **new** PowerShell and run it again.
3. **Start:** `powershell -ExecutionPolicy Bypass -File D:\buyee-watch\windows\start.ps1`
4. **24/7:** double-click `always-on.cmd` (see "Always on" below).
5. **App login:** open `http://127.0.0.1:8090/_/`, sign in with `PB_ADMIN_EMAIL`, **users** → New record.
6. **Test email:** open `http://127.0.0.1:1880` and click **click: test email**.

Stop: `windows\stop.ps1`. Logs: `D:\buyee-watch\logs`. Data: `D:\buyee-watch\data`.
Keep the PC awake: Settings → System → Power → Sleep: Never (when plugged in).

## Setup with Docker (later: BIOS virtualization on, or a Raspberry Pi)

Install Docker Desktop, then `docker compose up -d` and `docker compose exec ollama ollama pull qwen2.5:1.5b`. Same `.env`, same data folder.

## Gmail alerts (OAuth, once)

1. console.cloud.google.com → new project → **APIs & Services → Library** → enable **Gmail API**.
2. **OAuth consent screen**: External, your Gmail as a test user. Then **Publish app** (otherwise the token stops working after 7 days). Google will warn that the app isn't verified; that's fine for your own account.
3. **Credentials → Create OAuth client → Desktop app.** Copy the client ID and secret.
4. On your PC: `node tools/get-gmail-token.js CLIENT_ID CLIENT_SECRET`, sign in, allow **Send email**.
5. Put `GMAIL_ADDRESS`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` in `.env`, then `docker compose restart node-red`.

## Google keys (secrets) – rules and rotation

Two Google keys, one per app part. Users never get a key; each user only has a sign-in token in their own extension (7 days, renews itself).

| Key | Google client | Lives in |
| --- | --- | --- |
| Gmail key | `watch-server` (Desktop) | `.env` on this PC |
| Sign-in key | `buyee-watch-extension` (Web) | PocketBase on this PC |

**Rules**
- A key is never put in chat, GitHub, the extension, logs or screenshots. Tools show only the last 4 characters.
- A person (not Claude) clicks **Add secret** and **Download JSON** in Google Cloud.
- Downloaded key files are deleted after install. `google-keys.cmd` offers to do it.
- Rotate every 6 months, and at once if a key may have leaked.

**Rotate a key (no downtime)**
1. Google Cloud → Google Auth Platform → Clients → the client → **Add secret** → **Download JSON**.
2. Double-click `google-keys.cmd`. It tests the new key with Google first and only installs it if Google accepts it.
   - Gmail key only: then double-click `restart-server.cmd`.
3. In Google Cloud, **Disable** the old secret (the one whose last 4 characters are not shown as in use).
4. Run `google-keys.cmd` again: it must say "works". Then **Delete** the old secret in Google Cloud.

If a key leaked: same steps, but disable the old one straight after step 2.

## Logs (on the SSD, in `logs\`)

| What | Where | Kept |
| --- | --- | --- |
| Events: emails sent or failed, items added/ended, job results, errors | `logs\app\YYYY-MM-DD.jsonl` (one JSON line per event) | 90 days, max 500 MB |
| Console output of the last runs | `logs\*.log`, older ones in `logs\old\` | newest 60 files |
| Requests and sign-ins (PocketBase) | admin page → Logs | 30 days |

No secrets or tokens are ever logged; email addresses are masked (`s***@gmail.com`).
Change the limits in `.env`: `LOG_KEEP_DAYS`, `LOG_MAX_MB`.

## Always on (24/7)

- **`always-on.cmd`** (asks for admin) makes this PC a 24/7 server. It takes a snapshot first, then:
  - **Power:** the power button and sleep key only turn off the screen; Sleep is hidden from the Start menu; sleep, hibernate and disk sleep are "never".
  - **Start:** the server starts 1 minute after Windows starts, even before anyone signs in.
  - **Watchdog:** every 5 minutes; restarts the server if it stops answering (`logs\watchdog.txt`).
  - **Windows Update:** restarts only between 01:00 and 07:00.
- **`always-on-undo.cmd`** puts every one of those settings back. **`stop-server.cmd`** stops the server (the watchdog starts it again within 5 minutes).
- **Wrong price in the archive?** (v0.7.68) `archive.reopen(id)` lets the next final read replace that line; old lines stay in `prices\corrections.jsonl`
- **No internet:** auctions stay open and nothing is saved until Yahoo really answers. The log says `internet.lost` and `internet.back` once each; for digests `email.waiting` and `email.back`
- **Downtime email:** after more than 10 minutes offline (sleep, power cut, restart, crash) you get one email with the times.
- **BIOS (by hand):** `Settings > Platform Power > AC BACK = Always On` and `Tweaker > Advanced CPU Settings > SVM Mode = Enabled`.

## Priorities and digests (v0.7.40)

| Priority | Emails |
|---|---|
| **Low** (everyone starts here) | Only the 4 digests a day |
| **Normal** | Low + 1 hour and 5 minutes before the end + big price jumps (at most every 6 h) |
| **High** | Every movement: 1 hour, 15 and 5 minutes, extended, new bids (at most every 30 min), jumps, final price |

Each customer has a default priority, and each item can have its own: the blue buttons (pale = Low, light = Normal, dark = High) in the digests, the alert emails and the console. The console updates right after a click.

**Digests** at **08:00, 11:45, 17:30 and 22:30** Thai time: what ends next, 📈 price jumps (+30% and ¥1,000 or more), and results (sold first). Change the times with `SUMMARY_TIMES=08:00,11:45,17:30,22:30` in `.env` (exactly 4 times).

**Baht** is shown at Buyee's own rate (v0.7.44): the extension reads it from a price Buyee shows on a page you already have open, e.g. "7,000 YEN (1,566.81฿)". Until then (or after 36 hours without a report) it is the market rate + the last markup learned from Buyee (start: 5.8%, `BUYEE_FX_MARKUP` in `.env`). Every email with baht says the rate; the console footer says where it came from.

## Customer monitor (v0.7.7)

Open **`Open monitor.url`** in the server folder (or http://127.0.0.1:1880/monitor). This PC only.

- One card per customer (each Google account signed in from the extension): items watched, alerts off, shared items, emails in the last 24 hours, next auction to end.
- **Shared auctions**: items on 2 or more customers' lists (the overlap test). A crossed-out name has turned alerts off.
- **Ending next**, **Activity** (added, emails, ended) and, at the bottom, disk space, reads and errors today.
- **Click a customer** for their full list (watching, alerts off, ended in the last 7 days), with search.
- Many customers: search and sort, 12 cards at a time. The page stays fast: it loads live items and the last 7 days only, and one customer's list only when opened.
- Top right: **฿ THB / ¥ JPY** (baht by default) and the theme dot (Dark → Paper white → Red, like the app). Both are remembered.
- Emails are masked (m***@gmail.com). Refreshes every 10 s.
- **Delete this person** (v0.7.66): in their sheet. Shows what is kept, asks for their first name, then deletes everything about them on this PC. Do the last step yourself: their emails in the server Gmail's Sent folder and Trash (the button opens the right search). Not deleted at once: the event log (masked, 90 days) and snapshots (60 days). If you ever put back an old database, delete the person again.
- **New Home link** (v0.7.66): in their sheet. Closes every Home link they have (`data\home-links.jsonl`); the next digest has the new one. The Low / Normal / High and Stop alerts buttons in old emails keep working: they can only change alerts, not show the list.
- **Ended auctions**: the price archive in `C:\BuyeeWatchData` (prices, one photo each, 2-line summaries). Filters: sold, not sold, **Low start (¥1–1,000)**, category. For low-start items it shows how the price climbed: 1 day, 1 hour and 5 minutes before the end, and the median for all of them (v0.7.43). These are the prices we saw at read times, not every single bid.

## Snapshots and rollback

- **`snapshot.cmd`**: saves one snapshot folder: `code.zip` (code), `db.zip` (database) and `pc\` (power plan, sleep, startup task). Optional Windows restore point (asks for admin). Make one **before every change**.
- **Where:** picked automatically: another internal disk if the PC has one (one broken disk can't take both), otherwise `D:\buyee-watch-snapshots`. Never a USB disk. The window shows the folder; it's kept in `data\snapshot-settings.json` (edit it to change).
- **How long:** 60 days. The update task cleans up once a day (v0.7.66; the last result is in `data\old-copies.txt`). The newest 3 snapshots keep their code, but not their database copy. A database that a rollback set aside in `data\` goes after 60 days too. `history.log` in the snapshot folder lists every snapshot.
- **`rollback.cmd`**: lists the snapshots and puts the code back (and the database, if you say so). It saves the current state first, so a rollback can be undone too.
- Never in a snapshot: `.env`, Google key files, logs, programs in `bin\`.

## Day to day

- **Install an update from Claude:** Claude puts the new files in `update\`. Double-click **`install-update.cmd`** and click **Yes**: it takes a snapshot, copies the files in, restarts the server and checks it. A copy of each installed update stays in `updates-installed\`.
- **The public address repairs itself (v0.7.66):** every 15 minutes the update task asks dns.google if the PC's public name still exists. If not (it can go missing after a restart), it runs `public-links.ps1` again: only `/alerts`, `/ext` and `/home`. Last result: `data\public-address.txt`. Funnel switched off by you stays off. Tailscale must be connected: turn on **Preferences > Run unattended** once, so it also connects before anyone signs in to Windows.
- **MASTER view (v0.7.53):** `data\roles.json` = `{"master": ["<main account email or user id>"]}`. That account's Home shows every account's auctions (one row per auction, name tags, account chips); priority buttons only on its own items.
- **Home page (v0.7.51):** `/home?u=<user>&s=<signature>` (`lib/home.js` + `home.html`), opened from the button in every digest (only when `PUBLIC_URL` is https). Data `/home/data`, lookup `/home/worth`, priority `POST /home/priority`, photos `/home/img/…`, all checked against the signed link. Public through Funnel: `public-links.cmd` (or the update task's public-links action) adds `/home`.
- **Bid steps (v0.7.50):** each ended auction keeps the change-only steps we read (`prices/YYYY/YYYY-MM.steps.jsonl`, `[seconds before end, price, bids]`); Ended auctions shows a step line and what the last hour / 5 min added. Yahoo's bid list (`/jp/show/bid_hist`) is disallowed by robots.txt, so it is never read.
- **What it's worth (v0.7.49):** console section that searches the price archive (`GET /monitor/worth?q=`, `lib/worth.js`): middle price, usual range, cheapest/highest, sold count, each sale with its photo. Alert emails get a "Similar sold for" box when 2+ auctions with the same model number sold.
- **Friends on their own PC (v0.7.48):** the extension reaches the server through `/ext` (Tailscale Funnel; sign-in and own items only). Invite a Google account by adding its email to `data\allowed-emails.json` (`{"emails": ["friend@gmail.com"]}`); it must accept the terms (v1) in the extension before adding items. Acceptances: `data\terms-accepted.jsonl`. Store zip: `npm run pack-extension`.
- **Install from your phone (v0.7.45):** once, at home, double-click **`remote-update.cmd`** and click **Yes**. From then on the console (Tailscale, also on the iPhone) shows **Update ready · Install** when Claude has put an update in `update\`. Tap it: within a minute the PC takes a snapshot, copies, restarts and checks. If the new version does not start, it goes back to the snapshot by itself. **Roll back** is under Server health > Updates. Remove with `remote-update.cmd undo`.
- Restart (after changing `.env`, `check-rules.json` or code): double-click `restart-server.cmd` and click **Yes** on the Windows admin prompt. The server runs "before sign-in", so a normal window may not stop it.
- Logs (Docker): `docker compose logs -f node-red`
- Update: `docker compose up -d --build`
- Stop everything: `docker compose down` (data is kept)
- Backup: copy the `pocketbase` folder inside `DATA_DIR` (stop first: `docker compose stop pocketbase`)

## For developers

- Logic lives in `node-red/data/lib/` (plain Node.js); the flow nodes only call it.
- Tests: `npm test` (uses a real Yahoo page sample in `test/fixtures`, and a short simulator run).
- After changing timers or names: `node tools/build-flows.js`.

## License

Private. Copyright 2026 Nekomatagi. All rights reserved. See `LICENSE`.
