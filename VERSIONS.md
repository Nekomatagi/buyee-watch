# Versions: why the app says 0.4.7 and the server says 0.7.23

Short answer: they are **different products, and each one counts its own versions**. The server is not "newer" than the app. It just changed more times, in smaller steps.

## The four parts

| Part | What it does | Where the code lives | Version (2 Dec) |
|---|---|---|---|
| **Buyee Search Builder** (app) | Windows app: English → Japanese search, Buyee filters, Watch tab | Public repo `Nekomatagi/buyee-search-builder` | **0.4.7** |
| **Watch server** | Reads Yahoo auctions, sends alert and summary emails, customer monitor | Private repo `Nekomatagi/buyee-watch` (this one), runs on the CEO's PC in `D:\buyee-watch` | **0.7.23** |
| **Chrome extension** | Google sign-in; Buyee's "Add to watch list" also adds the item to the server | This repo, `extension/` | **0.1.4** |
| **Website** | Home and privacy pages | Public repo `Nekomatagi.github.io` | no version |

## Why the numbers are so far apart

1. **Different start and different pace.** The app went 0.1.0 → 0.4.4 in one day (26 Nov), then 0.4.5 → 0.4.7 on 2 Dec. The server started on 1 Dec and changed about 30 times in two days, because the 4 testers were going live.
2. **Different way of working.** App changes go through GitHub Copilot: a spec, a pull request, the CEO merges. That gives fewer, bigger versions. Server changes are made directly and installed with `install-update.cmd`. That gives many small versions.
3. **Every server change got its own number**, even a one-line fix, so we can always tell which code is running and roll back to it (each install is saved in `updates-installed\`).

The numbers do not depend on each other. Nothing in the app needs a certain server version yet. If that ever changes, it will be written here.

## Timeline

| Date | App | Server | Extension |
|---|---|---|---|
| 26 Nov | 0.1.0 → 0.4.4: translation, presets, Buyee filters, themes, self-update | – | – |
| 1 Dec | – | up to 0.5.5: PocketBase + Node-RED + Gmail alerts, Google keys tool, event log | sign-in, "Add to watch list" (Sprint 1) |
| 2 Dec | 0.4.5 license · 0.4.6 seller filter, Used only · 0.4.7 update prompt in 1 minute | 0.5.6 → 0.7.23 (below) | 0.1.3 license · 0.1.4 popup count, orange |

## Server 0.5.6 → 0.7.23, in groups (all on 2 Dec)

| Versions | What changed |
|---|---|
| 0.5.6 – 0.5.9 | Snapshots and rollback (code, database, PC settings) |
| 0.6.0 – 0.6.2 | Always on: no sleep, starts before sign-in, watchdog, offline email; license; changelog |
| 0.7.0 – 0.7.1 | One scheduler for all auctions (reads faster near the end); time limits; polite to Yahoo (slow-down on CAPTCHA) |
| 0.7.2 – 0.7.6 | Tester simulator and frozen test sets (204 auctions; the CEO's 115 picks): about 12,000 reads a day, every final price right |
| 0.7.4 – 0.7.5 | Restart that really restarts (with admin) |
| 0.7.7 – 0.7.8 | Customer monitor at `/monitor`; one-click `install-update.cmd`; extension 0.1.4 |
| 0.7.9 – 0.7.10 | Alert levels (Low / Normal / All, default Low); 08:00 and 16:20 summary emails |
| 0.7.11 | Monitor in baht, app themes |
| 0.7.12 | No-bid items stand out; stop alerts per item |
| 0.7.13 | Mobile email redesign with "since you added it" numbers; final price email; fix for items that never saved |
| 0.7.14 | Seller stars removed from titles; release checklist |
| 0.7.15 | "15 minutes left" email on Normal |
| 0.7.16 | "Server health" in the monitor: CPU, memory, disks, parts, logs |
| 0.7.17 | RustDesk light; the installer says when you have the latest version |
| 0.7.18 | "Send test" for the morning and evening summaries |
| 0.7.19 | "Not sold" for auctions that ended with no bids |
| 0.7.20 | ☀️ / 🌃 in the summary greeting |
| 0.7.21 | Two priorities (Normal / High) with blue buttons on every item; emoji-first subjects; one header with Thai and Japan time |
| 0.7.22 | Emails tab in the monitor (copies of sent emails); price-jump emails paused; orange extension icon |
| 0.7.23 | Product name (brand + model) first in every subject |

Full detail: `CHANGELOG.md` (server) and the app repo's `CHANGELOG.md`.

## Next

- App 0.4.8 (Enter key, "Add current") and 0.4.9 (Product box uses words Japanese sellers really use): via Copilot, waiting for the CEO's go.
- Server: daily "biggest moves"; live box and photo page (need HTTPS); profile pictures (Sprint 3).
- Extension: profile pictures at sign-in (Sprint 3), then the Web Store.

## Version rule from now on

- `x.y.Z` (last number): a fix or a small change.
- `x.Y.0` (middle number): a new sprint or a new feature set.
- Each part keeps its own number. Every update follows `RELEASE.md`, which updates every place (PC, GitHub, Notion, website when needed).
