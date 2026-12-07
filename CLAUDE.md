# Buyee Watch server (v0.7.53)

Server for the **Watch** tab of the Buyee Search Builder app (public repo Nekomatagi/buyee-search-builder, now at v0.4.7).
Owner is the CEO; answer in plain, simple English (they are learning English).

## What it does
- Reads watched Yahoo Auctions items on a per-auction schedule (`check-rules.json`: 30 min → 2 h far away, 5 → 15 min, 1 min in the last hour, 5 s in the last 5 min). Buyee links accepted, read via the Yahoo page; never read Buyee.
- Change-only price/bid history. Emails via Gmail API: 1 hour left, 5 min left, auto-extend, price jump.
- English title (DeepL) + 2-line summary (Ollama) once per item.
- Stack: PocketBase (127.0.0.1:8090), Node-RED (127.0.0.1:1880), Ollama. Logic in `node-red/data/lib/*.js`; `npm test` (137 tests).
- Customer monitor: http://127.0.0.1:1880/monitor (`lib/monitor.js` + `monitor.html`, Node-RED http nodes from `tools/build-flows.js`).
- Installs: put changed files in `update\` on the PC; CEO double-clicks `install-update.cmd` (snapshot → copy → restart), or taps Install in the console (phone, v0.7.45).
- Simulator: `npm run simulate` (CEO 77 items + testers A–J, real scheduler, frozen test sets in `tools/sim/sets/`).

## Where it runs
- CEO's Windows 11 PC, native Windows scripts (no Docker), folder D:\buyee-watch. Always on 24/7 (`always-on.cmd`), watchdog every 5 min, downtime email.
- Snapshots: `snapshot.cmd` → C:\buyee-watch-snapshots (60 days); `rollback.cmd` to go back. **Snapshot before every install.**
- BIOS: AC power back on, SVM enabled (2 Dec).

## Status (2 Dec 2026)
- v0.7.53 8 Dec (CEO 00:21 "page just for me ... access to all watched from across all users << MASTER"): home.js masters() from data/roles.json {master:[email|id]} (written on the PC with the CEO's main Google account); master data = all users' items, merged per auction (who = owner ids, own copy wins), accounts [{id, first, me, live}]; home.html MASTER badge, account chips (bw.who), owner name tags, priority buttons only on own items.
- v0.7.52 8 Dec: late.m5 is ~always 0 bids (auto-extend: an auction ends only after 5 min without a bid), so console + Home show late.h1 (last hour; CEO's account: median 5 bids, +23% of final). Home money() keeps < ฿10 in yen. Verified Home with real data on the PC (327 items, 45 live).
- v0.7.51 8 Dec (Sprint 2B story 2): lib/home.js createHome({pb, worth, archive, fx, secret: LINK_SECRET}) + home.html (from draft artifact 1f74c9d3, no account switcher; icon borrowed from monitor.html APP_ICON via __APP_ICON__). signFor = HMAC('home:'+user+':v1')[0:32]; homeLink(linkBase, secret, user). Routes /home, /home/data, /home/worth, POST /home/priority (own item only), /home/img/:month/:file (all signed). summary.homeButton in every digest when linkBase is https. public-links.ps1 adds Funnel /home; update-runner public-links status text. worth index includes category.
- v0.7.50 8 Dec (Sprint 2B story 3): Yahoo /jp/show/ (bid_hist) is Disallow in robots.txt, so NOT read. Instead archive.stepsFrom(history) change-only [sec before end, price, bids] (2 days, ≤300) saved by jobs.keep into prices/YYYY/YYYY-MM.steps.jsonl (side file); list() adds late {steps, h1:{add,bids}, m5} + spark (≤40 pts); backfillSteps(pb) once at start +5 min (writes [] when nothing, so asked once). Console: lateLine + sqrt-time sparkline; arcClimb adds last-5-min median bids and % of final.
- v0.7.49 7 Dec (Sprint 2B story 1, Notion page "Sprint 2B · Know the value"): lib/worth.js createWorth({archive, fx}) lookup(q) (tokens split on spaces, hyphens joined; record index = words + letter/digit splits + 2/3-word joins; Japanese = substring of title_ja; stats from sold only: median, p25–p75 'usual range', min/max, baht at today's rate) + similar(item) (searchKeyword with a digit, 2+ sold, excludes itself) → mail.worthBlock in live alert emails (jobs passes worth). GET /monitor/worth?q=. Console section before Ended auctions (wq remembered per browser). Chrome Web Store: draft saved 7 Dec, ID nofalncmkjkdghkppdohogpbghchmjhi (Privacy tab + contact email still to fill; Chrome blocks every extension and the in-app browser on the store pages, so the CEO clicks and Claude watches the screen read-only). Price-jump emails: kept as is.
- v0.7.48 5 Dec: friend access + Web Store prep (CEO: "do things properly", full permission to install + publish). lib/extapi.js: /ext/hello, /ext/terms (GET status, POST accept v1 → data/terms-accepted.jsonl), /ext/pb/* whitelist proxy (users auth-methods/oauth2/refresh, own items GET/POST/PATCH; writes need terms 428 + invited; owner must be self), /ext/profile/picture, /ext/fx/buyee. Invite list data/allowed-emails.json ({emails:[]}); users created before 2026-12-05T07:00Z grandfathered. Monitor cards show terms. public-links.ps1 adds Funnel /ext (+ -NoPrompt); update-runner action public-links. restart.ps1: Start-ScheduledTask → helper task "Buyee Watch start (update)" (same user/LogonType, Limited) → start.ps1 direct; all try/catch. Extension 0.2.0: base() LOCAL 127.0.0.1:1880/ext or PUBLIC https://desktop-00996mg.tail002cf1.ts.net/ext (daily), terms tick box, errorText; tools/pack-extension.js → out/*.zip without key. Store ID differs from the key's ID: add https://<store-id>.chromiumapp.org/ to the Google OAuth client.
- 5 Dec 13:32: 0.7.47 phone install also failed (PS 5.1: schtasks stderr with ErrorActionPreference Stop throws, so the direct start never ran). Server back 13:38 by watchdog, on 0.7.45 code (restart.ps1 + update-runner.ps1 kept at 0.7.47 by rollback $keep; manual restart unaffected). PAUSED by the CEO. Next: wrap schtasks in try/catch, start.ps1 fallback, or run the update task as the user (S4U/Highest); test the restart path before asking the CEO to tap again. Do not put updates in update\ meanwhile without telling him.
- v0.7.47 5 Dec: first phone install (0.7.46, 13:22) failed at restart: Start-ScheduledTask "Buyee Watch server" as SYSTEM = Access is denied; auto go-back to 0.7.45 also could not start; watchdog recovers. Fix: restart.ps1 tries Start-ScheduledTask → schtasks /run → start.ps1 directly (server then runs as SYSTEM until a manual restart/reboot). update-runner.ps1 Note-Who logs runner identity + start task principal (UserId/LogonType/RunLevel) for a lasting fix (maybe run the update task as the user, Highest).
- v0.7.46 5 Dec: test update for the phone Install button: took() duration on the result card, earlier installs line under Updates. 0.7.45 installed 12:16 by the CEO, remote-update.cmd done (runner heartbeat OK as SYSTEM).
- v0.7.45 5 Dec: install from the phone. lib/updates.js (info: version, waiting update + first CHANGELOG entry, request file, status, runner heartbeat, installed list; request(install|rollback) writes data/update-request.json). GET /monitor/update, POST /monitor/update/:action (X-Buyee-Watch header). Console: top card (Update ready / steps / result) + Updates row under Server health with Roll back. Windows: remote-update.cmd registers task "Buyee Watch update" (SYSTEM, every minute + at startup) → windows/update-runner.ps1 (heartbeat data/update-runner-seen.txt; request older than 30 min dropped; install-update.ps1 -Unattended → exit 0/2/3/1; checks /monitor/update answers new version within ~3 min, else rollback.ps1 -Pick <before-X snapshot> -NoPrompt -NoStart + restart.ps1 -NoWait; status data/update-status.json, log logs/update-runner.log). Watchdog skips while status running < 15 min. rollback $keep includes install tools. CEO travelling from 5 Dec: deliver updates to D:\buyee-watch\update, CEO taps Install.
- v0.7.44 4 Dec: lib/fx.js (createFx: rate() = Buyee report < 36 h, else market × (1+learned markup, default BUYEE_FX_MARKUP 5.8); report() via profiles.verifyUser, ≥¥1,000, ±15% of market; data/buyee-rate.json); POST /fx/buyee (build-flows); extension 0.1.7 content.js reads biggest "N YEN (M฿)" pair → background sendRate (quiet, on change or 6 h). Buyee rate 4 Dec = 0.22383 (market 0.211495, +5.83%). Buyee emails to the CEO: only 'Ending soon' 15 min before the end (price ¥, bids, close time), daily saved-search, cart reminders; no per-bid info.
- v0.7.43 4 Dec (Sprint 2A part 3): archive.pathFrom (p1d/p1h/p5m from history; jobs.keep passes item.path) + COLUMNS price_1d/1h/5m_before; archive.backfillPaths → prices/paths.json side file (index.js +3 min); console Low start chip, #arcClimb median line, pathLine per item. index.fx = market × (1+BUYEE_FX_MARKUP/100, default 5.8), fx.markup; mail.buyeeRate/rateLine in alert + digest footers; monitor out.rateMarkup. ai.js SYSTEM prompts, rule first+last, desc ≤1500, num_ctx 4096, keep_alive 30m, strict retry.
- v0.7.42 4 Dec (Sprint 2A part 2): schedule.LEVEL_RULES (nextCheck level param, from jobs via levelOf); jobs.rushCheck (20×5xx in 5 min → onSlowDown, max every 10 min); closeUnreadable retries 4× within 10 min after end. Ollama model qwen2.5:3b since 4 Dec 14:32 (CEO pulled it).
- v0.7.41 4 Dec: console polls every 10 s (visible tab), instant reload after priority clicks, refreshDetail for the open sheet, monitor cacheMs 5 s; sheet emails list kept (bug since 0.7.22).
- v0.7.40 4 Dec (Sprint 2A part 1): LEVELS low/normal/high (alerts.js; default low; JUMP_EVERY_MS normal 6 h; MOVE_EVERY_MS 30 min, "move" kind = new bid for High); 4 digests (summary.js SLOT_KEYS morning/noon/evening/night 08:00/11:45/17:30/22:30, moversFor from history); look.PRIO colours; header with year; migration 1796600000 priority values. Next: story 4 read by priority, story 5 evening-rush politeness. Sprint page in Notion: "Sprint 2A · Less noise, better data".
- v0.7.39 4 Dec: fixed duplicate summary emails (summary.sendSlot shadowed `sent` store; since 0.7.22). Copy step is try/caught in summary + jobs.
- v0.7.38 4 Dec: console-access safety check reads serve status --json AllowFunnel for :8443 only; never runs "funnel off" (it deletes serve handlers).
- v0.7.37 4 Dec: console-access.cmd (tailscale serve, private, :8443, /monitor + /summary only); iPhone layout fixes; apple-touch-icon. Long-term multi-user access = Cloudflare Access + Google login (0.8.x, needs a domain); roles: CEO main email super user, Deaca user, Krengkrai + Nicotine brand managers (design later).
- v0.7.36 4 Dec: Dismiss on confirm pages (googlegmail:// on iOS); mail.searchKeyword (brand+model) stored as archive.keyword; search-again chip with app icon on unsold items. 0.7.35 tested by CEO (Tailscale Funnel, PUBLIC_URL set) and merged to main.
- v0.7.35 3 Dec: public-links.cmd (windows/public-links.ps1): Tailscale Funnel exposes only /alerts → 127.0.0.1:1880/alerts; CEO sets PUBLIC_URL in .env.
- v0.7.34 3 Dec: tab title "Buyee Watch · Console" + orange-handle favicon (summary.FAVICON, data URI) on all server pages.
- v0.7.33 3 Dec: bulk/single/all cycle on the selected ended-auction chip (BULK_RE in monitor.html).
- v0.7.32 3 Dec: ended-auction KPIs follow the selected filter.
- v0.7.31 3 Dec: customer cards show Normal/High counts (blue), "Latest added"; sheet 840 px.
- v0.7.30 3 Dec: small photo + full-size viewer for each item in the customer sheet (monitor.customer returns img).
- v0.7.29 2 Dec: Task Manager-style Server health (pc.js live 10-min samples: cpu, mem, net via netstat -e, gpu via nvidia-smi); profile pictures (lib/profiles.js, POST /profile/picture from extension 0.1.6, GET /monitor/avatar/:id, C:\\BuyeeWatchData\\user-profile). Sprint 3 profile-picture item done; privacy page on the website should mention it.
- v0.7.28 2 Dec: list/catalog toggle in "Ended auctions" (custom SVG icons, remembered per browser); archive ended_at = last seen when an auction closed early (ended_early column).
- v0.7.27 2 Dec: Storage budget card in Server health (lib/storage.js, GET /monitor/storage; budget STORAGE_BUDGET_GB default 100; growth from data/storage-history.json).
- v0.7.26 2 Dec: full photo viewer in "Ended auctions"; archive keeps 1 full Yahoo photo (1200 px, cap 3 MB); photo collection size in the header.
- v0.7.25 2 Dec: "Ended auctions" section in the monitor (GET /monitor/archive, /monitor/archive/img/:month/:file; archive.list/image; category guess). .gitignore fixed to `/data/` so node-red/data (all server code) is in the private repo.
- v0.7.24 2 Dec: price archive in C:\\BuyeeWatchData (lib/archive.js; JSONL + CSV per month + one small photo; no customer data; CEO core value: know product value from ended prices). Ended auctions that Yahoo answers with HTTP 500 are closed with the last price and never read again.
- v0.7.23 2 Dec: subjects start with the product name (mail.productName: no seller codes/tags/sales words, brand + model first).
- v0.7.22 2 Dec: price-jump emails paused (logged as price.jump, design a batch after 2–3 days of data); copies of sent emails (lib/sent.js, logs/sent, 30 days) + Emails tab in the monitor sheet; preheader padding. Git flow: updates go to branch `test`, merged to `main` after the CEO tests (CEO is told, not asked).
- v0.7.21 2 Dec: two priorities Normal/High (alerts.js LEVELS, levelOf item > user > legacy alert_level > default); per-item ocean-blue buttons in summaries, alerts and the monitor (lib/look.js, priorityLink, POST /monitor/item/:id); self-closing confirm page; emoji-first subjects; shared header with TH | JP times and CSS flags.
- v0.7.20 2 Dec: ☀️ / 🌃 in the summary greeting.
- v0.7.19 2 Dec: 0-bid endings say 'Not sold' (summary + ended email); summary titles cleaned. Claude can read every sent email in the server Gmail's Sent folder (Gmail connector) to check results.
- v0.7.18 2 Dec: 'Send test' summary buttons in the monitor sheet (summary.sendTest, POST /summary/test/:id, header X-Buyee-Watch: monitor).
- v0.7.17 2 Dec: RustDesk light (read-only sc query); install-update shows 'latest version' + version log when nothing waits; installs files without package.json. Always deliver package.json with an update.
- v0.7.16 2 Dec: 'Server health' section in the monitor (shows the PC name, DESKTOP-00996MG) (lib/pc.js, /monitor/pc, /monitor/log/:group/:name).
- v0.7.15 2 Dec: '15 minutes left' email on Normal/All (alerts.js 15m, schedule mark, notified_15m_for migration). Low = 5 min only.
- v0.7.14 2 Dec: seller stars removed from titles; RELEASE.md + `npm run release-check`.
- v0.7.13 2 Dec: alert emails from the CEO's mobile redesign artifact (63391c38-…): photo first, short subjects + preview line, 'since you added it' metrics (lib/metrics.js, bar chart), new final price email (Normal/All). Live box / photo viewer / Quiet-Live settings wait for HTTPS.
- v0.7.12 2 Dec: no-bid badge first in alert emails and summaries; signed "Stop alerts for this item" link (+ Undo); new alert email layout; "Line 1:" labels removed. 16:20 summary went out to all 4 accounts on 2 Dec (0.7.10).
- v0.7.11 2 Dec: monitor ฿/¥ toggle (baht default) and the app's 3 themes.
- v0.7.10 2 Dec: refined summary emails (morning = results first, time-of-day groups, number tiles, clearer level buttons). Figma file "Buyee Watch · Emails" (0O1NUzZDGwWLMrh4NeS9Ke) has a broken first draft; the Figma connector hit the Starter plan limit (~20 actions/month), so the design was finished in code.
- v0.7.9 2 Dec: alert levels (Low default for everyone: 5-min only; Normal; All) + summary emails 08:00 and 16:20 with signed level buttons (`lib/summary.js`).
- v0.7.8 2 Dec: monitor fixes (overflow, emails per customer, reads survive restart), customer detail sheet, built for many customers. v0.7.7 installed 12:50 via install-update.cmd; 4 accounts signed in from the extension 12:53.
- v0.7.7 2 Dec: customer monitor, "Buyee Watch" sender name, extension 0.1.4, install-update.cmd. 4 test accounts (personas in Notion), pick sheet artifact; shared items A/B/C for the overlap test.
- Disk: server folder ~150 MB; D: has ~40 GB free; CEO offers up to 100 GB on C: if ever needed (not needed now).
- v0.7.5 installed 2 Dec (one scheduler, good-guest reading, never-stop slow-down, simulator). `restart-server.cmd` needs admin (the server runs before sign-in).
- Simulator (set 1): ~12,300 reads/day, all final prices right; shared auctions would save 44%; CEO would get ~43 alert emails/day.

## Next steps
- Sprint 3 backlog (CEO decision 2 Dec): at Google sign-in, save the profile picture in the logs folder on C: and show it as the customer's picture in the monitor (needs an extension change; replaces the old "no profile photos" rule once built).
- App Watch tab: show the same Normal / High buttons (via Copilot, later).
- Priority links open 127.0.0.1, so they work on the server PC only; phones need HTTPS (backlog).
- Sprint 2 story 4 shared auctions; story 7 timing; test set 2 from the CEO's own picks.
- Backlog: PC admin page (status, temperature, power use) on the phone.

## Rules
- Every update: follow RELEASE.md and run `npm run release-check` before copying to the PC.
- Secrets only in `.env` or the CEO's own files, never in chat or GitHub. Never write, recreate or read out `.env`.
- Code for the app repo goes through Copilot: prepare the spec, Copilot makes the PR, CEO merges.
- Every change gets a new version number. Business plan / vision is confidential.
- Reader stays honest: no proxies, no IP rotation, honest User-Agent.
- Security approvals (UAC, Copilot trust) are clicked by the CEO.
- Project notes live in Notion ("Japan → Thailand Sourcing Project"); add every new CEO idea there.
