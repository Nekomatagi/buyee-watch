# Changelog (watch server)

## 0.7.68 (1 Jan 2027): Right final prices
- **Fixed: wrong final prices when the PC has no internet.** The server thought Yahoo had closed the page and saved the last price it saw. Now only a real answer from Yahoo can close an auction. Without internet it stays open, and is read again within about a minute after the internet is back.
- **One Yahoo error no longer decides a price,** also long after the end. The server asks 5 times in about an hour and a half. Only then does it keep the last price it saw, marked "last seen".
- **The 12 wrong prices from December are read again,** one time, about 2 minutes after the install. If Yahoo shows the end, the real price and the photo replace the wrong line. If it was listed again, it is watched again. If Yahoo only gives errors, the old price stays. The old lines are kept in `prices\corrections.jsonl`, with a copy of the month's file beside it.
- **Quiet while offline.** One try every 15 seconds for all auctions together, and one log line when the internet goes and one when it is back. The digests do the same: before, each account wrote a "failed" line every minute.
- An auction added while offline is no longer marked as an error. It is set up when the internet is back.
- No "ended" email for an auction that ended more than a day ago.

## 0.7.67 (26 Dec 2026): Nice edges
One small set of curves and edges for every screen and email. Before, Home and the console each used 12 corner sizes.
- **What you press is a pill. Cards have 20, photos and fields have 12.** Low / Normal / High, ฿ / ¥ and Bid / Sniper bid are now the same switch everywhere: the chosen part is a pill inside the pill.
- **Home on the phone:** the bid buttons share the row evenly, long status words sit in a soft box, names and "Comeback" have their own line, and no line starts or ends with a lonely dot. Prices, times and switches stand in straight columns on the computer.
- **Console:** a person's sheet has "See digest" and "Send a test" in two straight lines, and equal buttons under them. In the paper theme every card has a fine edge. The last lists no longer stick out on a phone.
- **Emails:** the small blue buttons are pills, white photos keep their edge, and the two times at the top stay together.
- Fixed: an empty rounded bar on top of the console, "Search customers" showing for fewer than 5 people, and Home staying on its error page after a server restart.
- Every small button has a touch area of about 44 px, and shows at once that you pressed it.

## 0.7.66 (26 Dec 2026): Privacy
What the privacy page promises, the server can now do.
- **Delete this person** in a customer's sheet. It shows what is kept, asks for their first name, and deletes the account, items, bid plans, price history, picture, invitation, accepted terms and saved emails. Your master account can't be deleted. One step stays yours: the emails in your Gmail Sent folder. The server may only send email, so a button opens Gmail with the right search.
- **New Home link** in a customer's sheet. Use it when a digest was forwarded: every old Home link of that person stops working at once, and their next digest brings a new one. Links already sent keep working until you press it.
- **Backups really go after 60 days.** Until now only a snapshot made by hand cleaned up; an install never did. Now it happens once a day. The newest 3 snapshots keep their code, so Roll back always works.
- **The public address repairs itself.** After a PC restart its name was missing twice (22 and 25 Dec): nobody could sign in and the buttons in emails opened nothing. The PC now asks a public DNS service every 15 minutes and puts the 3 public paths back if the name is gone. If you switch Funnel off, it stays off.
- **Someone who is not invited leaves nothing behind.** Before, trying to sign in made an empty account, even though the server said no.
- On a phone, all buttons at the top of a customer's sheet can now be pressed ("Send test" was cut off).

## 0.7.65 (24 Dec 2026): Comeback
An auction nobody bought, listed again, is now called a "comeback" everywhere.
- Digest: a platinum **Comeback** section, before "Ended". Four boxes at the top: ending, price jumps, came back, ended. The subject says it too: "6 came back".
- Home page: "came back" and "ended, last 30 days" in the numbers, a "Came back" filter, and a platinum label on each comeback.
- Console: "Came back" at the top, on each customer's card and in the activity list. Midday and night digests now have their right names there.
- All of them use the same rule, so the numbers match.

## 0.7.64 (24 Dec 2026): Listed again
When nobody buys an auction, Yahoo often lists it again by itself: same number, one more week.
- **Fixed: reminders work in the new round.** Before, an item that had its 1-hour and 5-minute emails in the first week got none in the second week (Normal), or only an "extended" email (High).
- The digest tells you: "6 did not sell and are listed again", with a "Listed again" label and its own list.
- Dates are clear: "18:49 · Wed 30 Dec" instead of "18:49 Wed".
- The three number boxes at the top have the same height on a phone.
- Fixed: the "was offline" email was lost when the network was not up yet right after a PC start. Now it is tried again after 1, 3 and 10 minutes.

## 0.7.63 (23 Dec 2026): Ready for extension 0.2.3
- The server now lets the store copy of the extension call /ext by its store ID. With that, extension 0.2.3 no longer has to ask Chrome for the server's address: the install window names only buyee.jp.
- Nothing else is opened. The console and every other page still refuse other web sites, and sign-in, invitations and terms work as before. Extension 0.2.0 and 0.2.2 keep working.

## 0.7.62 (22 Dec 2026): Friends get their own emails, no extension needed
- **+ Add a person** in the console: type a first name and a Gmail address. They get their own list, and every email goes to their own Gmail (sent from the server's Gmail): the 4 digests, 1 hour and 5 minutes before the end, price jumps, and their own Home page link.
- **Watch for them**: open their card, paste a Buyee link, press Watch. It starts on Normal, so the reminders are on.
- They are invited at the same time. If they sign in with Google later with that address, it is the same account and the same list.
- New items say "Reading…" in the console until the first price is in (it said "ended").
- The RustDesk light is gone from Server health (RustDesk was removed from the PC on 20 Dec).

## 0.7.61 (12 Dec 2026): The PC double-click checks itself too
- install-update.cmd now does what the phone's Install button does: after the restart it checks for up to 3 minutes that the new version really answers. If it does not, it goes back to the snapshot by itself and says so in the window. Nothing to type, no rollback.cmd needed.
- The check and the go-back are now one shared piece (common.ps1), used by both ways, so they can never drift apart.

## 0.7.60 (11 Dec 2026): Home on your phone's home screen
- Open Home from the orange button in a digest, in Safari, then Share → Add to Home Screen. It gets our icon (the orange-handle magnifier) and the name "Buyee Watch", and opens full screen like an app, straight into your own Home.
- Works without Tailscale (Home uses the public door with your personal signed link). The console stays private.

## 0.7.59 (11 Dec 2026): Snipe time in Japan time
- Buyee's email gives the snipe time in Japan time (your WM-150: snipe 22:07, auction ends 22:13 Japan). The "I bid" form now asks for Japan time, and each snipe shows both: "20:07 TH (22:07 JP)".
- A bid on an auction we have not read yet says "Reading the auction…" instead of guessing.

## 0.7.58 (11 Dec 2026): Your bids on Home · View as this user · Sprint 3 starts
- **Your bids** at the top of Home. Tap "+ I bid", paste the Buyee link, your maximum in yen, and for a sniper bid the time Buyee places it. Each bid shows in plain words: likely highest, outbid, at your max, snipe waits, likely won, lost. Change or remove it any time; the watch stays.
- **Snipe at risk email.** Buyee cancels a sniper bid when someone bids higher before it fires, and does not tell you. We do: one email as soon as the price reaches your max, whatever the item's priority. Raise your max = a new warning.
- Items you bid on are read closely (like High), so the warning comes in time. Emails still follow the item's priority. Normal bids get no extra email: Buyee already sends "You have been outbid".
- **View as this user** in the console: a button in each customer's sheet opens their Home in a new tab, look-only (a black bar says so; nothing can be changed).
- Every button on Home blinks until the server confirms (priority buttons too).
- Storage budget 20 GB (was 100 GB): we keep about 0.4 GB and grow about 50 MB a day.
- Not yet: the extension noticing your bids by itself (next).

## 0.7.57 (8 Dec 2026): Seller facts as tags
- Every new summary ends with the seller's facts in brackets, easy to scan: "… [does not work · no returns]", "… [not tested · sold as junk]", "… [powers on · no returns]". The Japanese lines get the same in Japanese: "[不動 · 返品不可]".
- The tags come from the seller's own keywords, not from the model, so they are always there and always right. Still one model call per item.

## 0.7.56 (8 Dec 2026): One good summary, one model call
- **Ollama is asked once per item**, and that one answer gives both the English lines (for buyers) and the Japanese lines (for the price archive). Before, it was 2 calls (English, Japanese) plus retries.
- **Better answers from that one call**, tested on 8 real listings on your PC (8 of 8 right language, about 2 seconds each):
  - The listing is cleaned first: shipping tables, payment, cancellation and greeting text are dropped, so the model reads only about the item.
  - "Seller facts" are written out in plain English from keywords: does not work (不動), not tested (動作未確認), sold as junk, powers on, works, no returns. A 不動 Seiko is now "does not work", not "fine".
  - One worked example shows the model exactly what a good answer looks like, and the answer has a fixed shape.
- **No repeats**: no second "stricter" call, no retries, no repair job. If one language comes out wrong, that part stays empty. Only when Ollama can't be reached at all (switched off) does the server ask again, at most once every 30 minutes.

## 0.7.55 (8 Dec 2026): English summaries repaired
- **Ollama is working** (checked 8 Dec 00:35: qwen2.5:3b answers in about 6 seconds, on the graphics card). The missing English lines came from before 4 Dec: the small model then often answered in Japanese or Chinese, and those answers were kept as "done", so they were never made again.
- Now a summary in the wrong language is made again, one item every 30 seconds, so reads stay on time (up to 3 tries per item). If a retry fails, the old text stays. Each repair is logged as ai.repaired.
- Auctions that already ended keep what they had: Yahoo closes their pages, so there is nothing to read again.
- "Search again" words for a title written as a sentence: "This is a bundle of four Dragon Ball figures" now searches "Dragon Ball figures", not "This is a". (That title itself is right: the seller wrote it as a sentence in Japanese.)

## 0.7.54 (8 Dec 2026): MASTER chips tell same-name accounts apart
- Two accounts with the same first name (like two Google accounts of one person) now show their email name too, so the account chips on the MASTER Home are clear.

## 0.7.53 (8 Dec 2026): MASTER view on Home
- **Your main account's Home page shows every account's watched auctions** (CEO, 8 Dec 00:21). A MASTER badge at the top, and chips to switch: All accounts, or one account at a time (with how many each watches).
- An auction watched by several accounts shows once, with a name tag for each account. Your own items keep their Low · Normal · High buttons; other people's show their names instead (their priorities stay theirs).
- Only the account listed in data/roles.json on the server PC is master. Every other account still sees only its own items.

## 0.7.52 (8 Dec 2026): Near-the-end numbers fixed
- "Last 5 minutes" was nearly always 0 bids, and that is not a bug in the data: with auto-extend, an auction only ends after 5 minutes without a bid. So the console and Home now show **the last hour** instead (on your account today: the middle auction got 5 bids and +23% of its final price in its last hour).
- Home: a ¥1 price showed as "฿0". Tiny amounts now stay in yen.

## 0.7.51 (8 Dec 2026): Home page for each account (Sprint 2B, story 2)
- **Your own Home page**, built from the "Buyee Watch Home" draft: your next 24 hours as a board (each auction is a dot at the minute it ends, higher = pricier, blue = priority), the next auction with "Similar sold for", Watching (Today / Tomorrow / Later / Has bids / High) with Low · Normal · High buttons, your Results of the last 30 days (with the price climb and the last 5 minutes), and What it's worth (the price lookup, plus prices by kind).
- **Opens from every digest email**: an orange "Open your Home page" button. It works on the phone too (public through Tailscale Funnel, like the email buttons).
- **The link is the key**: it is signed for one person and shows only their own items. The price lookup shows prices and photos only, no names. Keep the link to yourself.
- Updates itself every minute while open. Baht or yen, light or dark (follows the phone).
- What it's worth also finds a kind of item by name ("cameras", "watches").

## 0.7.50 (8 Dec 2026): Bid steps near the end (Sprint 2B, story 3)
- **Ended auctions now show how the price moved near the end**: a small step line, and "Near the end: last hour +฿… · N bids · last 5 min +฿… · N bids".
- A new summary line above the list: in the last 5 minutes, how many bids the middle auction got and how much of its final price came then. This tells you how much happens at the very end, before you decide when to bid.
- The steps come from our own reads (every minute in the last hour, every 5 seconds in the last 5 minutes, for Normal and High items). Yahoo's own bid list page is on a path Yahoo's robots.txt asks visitors not to read, so we don't read it: the reader stays a good guest.
- Kept beside each month's prices (prices/2026/2026-12.steps.jsonl); the price lines are never changed. Auctions that ended before this update get their steps once, from the reads still in the database.

## 0.7.49 (7 Dec 2026): What it's worth (Sprint 2B, story 1)
- **New in the console: "What it's worth".** Type a brand and model (like "IXY 650" or "DMC-GF2") and see what it really sold for, from every ended auction we saved: the middle price, the usual range (middle half of sales), cheapest and highest, how many sold, and every sale with its photo. Taps on the brand + model chips narrow a broad search ("canon").
- Finds the same model however the seller wrote it: "IXY650", "IXY 650", "ixy-650". Japanese words search the Japanese titles.
- Baht at today's Buyee rate, so old and new sales compare fairly. Low-start sales (¥1–1,000) get their own middle price.
- **Alert emails** (1 hour, 15 min, 5 min, extended, jumps) now show "Similar sold for ฿…" with the usual range and whether the price now is below, inside or above it. Only when 2 or more auctions with the same model number sold, so it is a real price, not a guess.

## 0.7.48 (5 Dec 2026): Friends can use the extension from their own PC · terms · install from the phone, take 3
- **A door for the extension (/ext).** Through Tailscale Funnel, only the calls the extension needs reach the server: Google sign-in and the person's own items. PocketBase, the console and the Node-RED editor stay private. Anything else answers "Not available".
- **Invited people only.** A Google account must be on the invite list (data/allowed-emails.json) to sign in. Everyone who was already a customer stays in.
- **Terms before use.** Adding or changing items needs the current terms (v1) accepted. Each acceptance is kept in data/terms-accepted.jsonl (who, email, version, time). The console's customer cards say "terms v1 accepted".
- **Extension 0.2.0** (ready for the Chrome Web Store): finds the server by itself, Thai terms with a tick box before "Sign in with Google", clear messages. `npm run pack-extension` makes the store zip.
- **Install from the phone, take 3.** If Windows refuses the start task again, the restart now makes its own copy of the start task for the same Windows user and runs that; last, it starts the server directly. No more crash on the way (the 0.7.47 problem).
- The update task can also put new public paths online when asked (public-links, used once for /ext).

## 0.7.47 (5 Dec 2026): Install from the phone, fixed
- The first install from the phone (0.7.46, 13:22) stopped at "restart": Windows answered "Access is denied" when the update task asked the server's start task to run. The server went back to 0.7.45 by itself and the watchdog started it again.
- Now the restart tries 3 ways: the start task, then schtasks, then it starts the server itself (the same way the watchdog does). The log also notes how the start task is set up, so the first way can be fixed for good later.
- Includes 0.7.46 (install time on the result card, earlier installs list).

## 0.7.46 (5 Dec 2026): First install from the phone (small test update)
- The result card says how long the install took ("took 1 min 20 s").
- Server health > Updates lists the earlier installs (version and time).
- Made small on purpose, to try the new Install button safely before you travel.

## 0.7.45 (5 Dec 2026): Install updates from your phone
- **Install button in the console.** When an update waits in the update folder, the console shows "Update ready" with what is new and an **Install** button (tap twice). Works on the iPhone through Tailscale, like the rest of the console.
- **Same safe steps as install-update.cmd:** snapshot first, copy, restart, then a check that the new version really answers. If it does not answer within about 3 minutes, the server goes back to the snapshot **by itself**. The console shows the 3 steps while it works, and the result after.
- **Roll back** button under Server health > Updates: back to the version before (code only; your data stays).
- **One time at home:** double-click remote-update.cmd and click Yes. It adds the Windows task "Buyee Watch update" (runs every minute as SYSTEM, does nothing unless the console asked). install-update.cmd still works as before.
- The watchdog leaves the server alone while an install restarts it. A rollback keeps the install tools at their newest version.

## 0.7.44 (4 Dec 2026): Baht exactly like Buyee · extension 0.1.7
- **Buyee's own rate, not a guess** (CEO: "take the calculation from Buyee so the numbers match"). Buyee does not publish how it sets its rate; it changes it once a day (11:00–12:00 Japan time). The extension now reads it from a price Buyee shows on a page you already have open ("7,000 YEN (1,566.81฿)" → ¥1 = ฿0.22383) and sends the two numbers to the server. Every baht price (emails, digests, console, archive) then uses exactly that rate. The server itself still never reads Buyee.
- Until the first report, or if none comes for 36 hours: the market rate + the last markup learned from Buyee (5.8% today). Console footer says which one: "Buyee's rate, seen 12:05" or "estimate".
- Safe: only signed-in extension accounts can send it, prices of ¥1,000 and up only, and a rate more than 15% away from the market is refused.
- Install the extension update (0.1.7) in the 4 Chrome profiles, then open any Buyee page once.

## 0.7.43 (4 Dec 2026): Sprint 2A part 3 · price climb, Buyee's baht, better Ollama
- **How low-start auctions climb** (story 6). Ended auctions has a **Low start · ¥1–1,000** filter. Each sold low-start item shows its path: start → 1 day → 1 hour → 5 minutes before the end → final. One line above the list gives the median for all of them (in the data so far: about 30% of the final a day before, 70% an hour before). Honest note: these are the prices at our read times, not every bid; Yahoo's bid list is not read.
- The path is saved with each new ended auction (3 new columns, from next month's Excel file). Auctions archived before today get it once, 3 minutes after the update, from the price history (a small side file; archive lines are never changed).
- **Baht like Buyee** (story 7). Every baht price (emails, digests, console, archive) uses Buyee's rate: the market rate + 5.8% (seen 4 Dec: Buyee ฿0.22383 for ¥1, market about ฿0.212). Every email with baht says "Baht at Buyee's rate, about ¥1 = ฿…". Console footer shows the rate and the markup. `BUYEE_FX_MARKUP` in `.env` changes it (0 = market rate). Buyee is never read; the markup is a setting.
- **Ollama answers in the right language** (story 8). The long Japanese description could push the "answer in English" rule out of the model's memory window. Now: a system rule, the rule first and last, the description cut to 1,500 characters, the English title as a hint, a bigger window (4,096), the model kept in memory for 30 min, low temperature, and one strict retry before giving up. Works with qwen2.5:3b.
- README brought up to date: 3 priorities, 4 digests, baht rate, Ended auctions.

## 0.7.42 (4 Dec 2026): Sprint 2A part 2 · read by priority, polite in the evening rush
- **Read Yahoo by priority** (story 4). High reads as before. Normal: every 15–30 min from 1 to 48 h left, 5 min in the last hour, 1 min in the last 5 min. Low: every 1–2 h from 1 to 48 h left (2–4 h further out), 15 min in the last hour, 2 min in the last 5 min. Every priority keeps the reads at the 1 h / 15 min / 5 min marks and the final read after the end, so every final price is still caught. With most items on Low, daily reads should fall from about 32,000 to well under 10,000.
- **Polite in Yahoo's evening rush** (story 5). 20 HTTP 500 answers within 5 minutes now count as "Yahoo is busy": the reader slows down (as for a CAPTCHA), then speeds up again after a calm half hour.
- **Final prices kept exact**: after a 500 just after the end, the auction is tried up to 4 more times within 10 minutes before the last seen price is saved.

## 0.7.41 (4 Dec 2026): Live numbers in the console
- **Numbers update at once after a click** in the console (priority buttons): the customer's card moves its Low / Normal / High count straight away, then reads the real numbers. Changes made elsewhere (an email button on a phone) show within about 10 seconds, and at once when you come back to the tab. The open customer sheet refreshes too.
- **Fix:** the customer sheet's "Emails · 7 d" tab was always empty (the list was loaded but not kept).
- The Low / Normal / High boxes show the label under the number, so "Normal" is no longer cut off.

## 0.7.40 (4 Dec 2026): Sprint 2A part 1 · three priorities and 4 digests a day
- **Three priorities** (CEO, 4 Dec): **Low** = only the 4 daily digests; **Normal** = digests + 1 hour + 5 minutes before the end + real-time price jumps (at most 1 per item every 6 h); **High** = every movement: new bids (at most 1 per item every 30 min), 1 hour, 15 and 5 minutes, extensions, jumps and the final price. New customers and items start on **Low**. Three ocean blues (pale / light / dark) in every email, the console sheet and the customer cards (Low / Normal / High counts). Migration 1796600000 lets "low" be saved.
- **4 digests a day for everyone** instead of morning/evening: **08:00, 11:45, 17:30, 22:30** Thai time (from the data: jumps peak 19:00–20:59, most auctions end in the evening, so 17:30 comes just before the rush and 22:30 brings tonight's results). Each one: **ending first** with encouraging, urgent words ("Still time to bid"), then **📈 Price jumps** since the last digest (+30% and +¥1,000), then results with **sold first** and **"Not sold · no bids" in dark red**. If nothing ends before the next digest, it shows **"Coming up next"**. Console: preview and Send test for all 4.
- **The year in every email's date**: "Fri 4 Dec 2026".
- Price-jump emails are back for Normal and High; every jump is still logged.

## 0.7.39 (4 Dec 2026): Fix: summary emails sent 2–4 times
- Found in the data review: since 0.7.22, in each morning/evening summary run, the 2nd customer got the email twice, the 3rd three times, the 4th four times (18 "email.failed: sent.save is not a function" on 3–4 Dec). A counter named `sent` hid the sent-email store, so saving the copy crashed **after** the email went out, and the server sent it again a minute later.
- Fixed: the counter has its own name; a customer is marked "sent" right after the send, and a failed copy can never cause a second email (summaries and alert emails). New test with 3 customers.

## 0.7.38 (4 Dec 2026): console-access.cmd safety check fixed
- The 0.7.37 check read all of Tailscale's status text, saw "Funnel on" for the public email pages (:443) and wrongly said :8443 was public, then offered to delete the console. Now it reads only :8443's own Funnel switch, says "Checked: port 8443 is private", and never deletes anything by itself.

## 0.7.37 (4 Dec 2026): Console on the iPhone
- **console-access.cmd**: puts the console on the CEO's private Tailscale address, port 8443 (`https://<pc>.<tailnet>.ts.net:8443/monitor`). Only devices signed in to the CEO's Tailscale can open it; only /monitor and /summary are served (no Node-RED editor, no PocketBase). The public Funnel (port 443) still serves only /alerts. The script checks that 8443 is not public.
- **iPhone layout**: the page no longer scrolls sideways (the Shared auctions / Ending next lists pushed it to 558 px); catalog tiles 2 per row; ended-auction prices and the customer sheet's buttons move under the name; full-screen customer sheet; smaller Server health part buttons and graph.
- **Add to Home Screen**: our orange-handle icon and the name "Buyee Watch".

## 0.7.36 (4 Dec 2026): Dismiss button; search unsold items again
- **Dismiss** next to Undo on every page opened from an email button (CEO, 3 Dec 01:11). On a PC it closes the tab; on an iPhone it switches back to the Gmail app. Pages that close by themselves have it too.
- **Unsold library:** every ended auction now has search words (brand + model, like "YAMAHA GB-100"). On "Not sold · no bids" items the console shows them in a small chip with the Buyee Search Builder icon; click it to search Buyee again for that product. Older archive lines get their search words when the console reads them. Use the "Not sold" filter to see the whole library.
- Product names that came out as junk (one item showed only "]") now fall back to the cleaned title.

## 0.7.35 (3 Dec 2026): Email buttons that work on a phone
- Email buttons (Stop alerts, Normal, High, the summary's priority) pointed to 127.0.0.1, which only works on the server PC (CEO, 3 Dec 00:58: nothing worked from Gmail on the iPhone).
- New **public-links.cmd**: uses Tailscale Funnel (free) to give the PC one HTTPS address and puts **only the /alerts pages** on it. The console, PocketBase and the Node-RED editor stay private. The links are signed, so nobody can change an item without the exact link from the email.
- Then the CEO adds `PUBLIC_URL=https://<pc>.<tailnet>.ts.net` to `.env` (the script copies the line) and restarts. New emails get working buttons; emails already sent keep the old links.

## 0.7.34 (3 Dec 2026): Our icon and name in the browser tab
- The console tab is now called **"Buyee Watch · Console"** and shows our orange-handle icon instead of Node-RED's red one. Same icon on the summary preview, the confirm pages and sent-email copies.

## 0.7.33 (3 Dec 2026): Bulk lots or single items
- Click the chosen filter chip again to switch: **bulk lots** (tiny squares icon) → **single items** (one square icon) → all (no icon). The list and the 4 numbers follow. A lot is found from the title: "bulk", "lot", "set of 11", "8 pieces", "bundle", "roundup", まとめ, セット, 大量, "20点".
- "from ฿0" for ¥1 starts now says "from ¥1".

## 0.7.32 (3 Dec 2026): Ended-auction numbers follow the filter
- Choosing a filter (Sold, Not sold, a category) now changes the 4 numbers above it too: sold / total, median sold price, total sold value, bids per sold item. The first box says which filter it shows.

## 0.7.31 (3 Dec 2026): Customer cards
- Card line is now just "Latest added 2 h ago" (no priority text).
- Two new counts under emails / shared / alerts off: how many watched items are **Normal** and **High**, in the same ocean blues as the priority buttons.
- The customer sheet is 50% wider (840 px), so long titles show more.

## 0.7.30 (3 Dec 2026): Photos in the customer sheet
- Each item in a customer's sheet now has a small photo; click it to see it full size (CEO, 3 Dec 00:21). Live items use Yahoo's photo link.

## 0.7.29 (2 Dec 2026): Server health like Task Manager; profile pictures
- **Server health, Task Manager style** (CEO, 2 Dec 23:32). On the left: CPU, Memory, each disk, Network and GPU, each with a small live graph. Click one to see its last 10 minutes as a big graph (one point every 10 s) and its details: CPU use, speed, logical processors, hour average and peak, how long the PC and server have been on; memory in use and free; disk free and used; network receive and send; GPU use, temperature and memory (Ollama uses the GPU). Network comes from Windows' own `netstat -e`, the GPU from `nvidia-smi` (comes with the NVIDIA driver); if one is missing, its line is simply left out. Your choice is remembered. Updates every 10 s.
- **Auctions closed early look like any other ended auction** (CEO): no "ended early" label; the 2 saved with a future date show the time they were archived.
- **Profile pictures:** at Google sign-in the extension (0.1.6) sends the Google picture link; the server checks the sign-in is real, downloads the picture (256 px, only from Google's picture servers) to `C:\BuyeeWatchData\user-profile`, and the console shows it on each customer card and sheet. Accounts already signed in get theirs once after reloading the extension. "Profile pictures" is added to the Storage card.
- Extension 0.1.6 (reload it on each account).

## 0.7.28 (2 Dec 2026): List / catalog toggle
- **List or catalog** for "Ended auctions" (CEO, 2 Dec 23:24): a small toggle next to the title, with our own icons (rounded photo + line for list; photo tiles with captions for catalog). Catalog shows big square photos, name, category, price or "Not sold · no bids". Your choice is remembered in this browser. Click a photo for the full size, in both views.
- **Auctions closed early** (before their planned end) now get the real end time (when we last saw them) instead of a future date, marked "ended early". The 2 already saved (YAMAHA GB-100, Roland GO-KEYS 3) show "ended early (planned …)".
- Includes 0.7.24–0.7.27 where not installed.

## 0.7.27 (2 Dec 2026): Storage budget card
- **"Storage" in Server health** (CEO, 2 Dec 23:15): everything the server keeps, added up against a budget (100 GB; change with `STORAGE_BUDGET_GB` in .env). One bar for the total, and one line each for the database, event logs, sent email copies, price archive records, price archive photos and snapshots, biggest first.
- **Growth per day** for each, and a plain line: "Growing 12 MB a day. At this rate the budget lasts about 9 years." The first day says it is still learning.
- **Warnings:** red when the total passes 80% of the budget, and "growing fast" when one thing grew more than 3x its usual daily amount (and over 50 MB), e.g. logs after a bug.
- Measured every 10 minutes, in the background, so reading auctions never waits; one sample a day kept in `data/storage-history.json` (90 days).
- Includes 0.7.24–0.7.26 (not installed separately).

## 0.7.26 (2 Dec 2026): Full photo on click
- Click a photo in "Ended auctions" to see it full size (CEO, 2 Dec 23:11). Esc or a click closes it.
- The archive keeps one full photo per ended auction: Yahoo's own 1200 px copy, usually 50–200 KB. Safety limit raised to 3 MB per photo; a bigger one is skipped and logged, never saved.
- The section header shows how big the photo collection is ("photos 4.8 MB").
- Includes 0.7.24 and 0.7.25 (not installed separately).

## 0.7.25 (2 Dec 2026): "Ended auctions" in the console
- **New section "Ended auctions"** in the monitor, just before "Activity" (CEO, 2 Dec 23:02). It shows what is in the price archive: sold / total, median sold price, total sold value, bids per sold item; filters for Sold, Not sold and each category; each row has the saved photo, product name, English and Japanese summaries, final price (or "Not sold · no bids" in red), bids and the end date with the year. Follows the ฿/¥ switch and the 3 themes.
- **Photos are saved while Yahoo still has them.** One minute after the server starts, every ended auction in the database gets its main photo saved to C:\BuyeeWatchData\images (one time). After that, each auction's photo is saved the moment it ends.
- Each archive line now has a first-guess **category** (Cameras, Watches, Game consoles, Bags, Music gear, Kimono & books, Pottery & craft, Toys & cards, Fishing, Other), from the English title. Real category/brand data comes with the 0.9.x catalog.
- Private repo fix: the server code in `node-red/data` was never in GitHub (a `.gitignore` line `data/` also matched it). Now it is; `.env` and the data folder stay out.
- Includes 0.7.24 (not installed separately).

## 0.7.24 (2 Dec 2026): Price archive on drive C; ended auctions are never read again
- **Price archive** (CEO, 2 Dec 22:34: "collect the historical ended prices so I know the product value"). Every ended auction is written once, forever, to `C:\BuyeeWatchData`: `prices\2026\2026-12.jsonl` (master), the same as `.csv` for Excel, and one small main photo in `images\2026-12\`. Product name, titles, start and final price (¥ and ฿ at that day's rate), bids, sold or not, end time, Buyee link. No customer data, so it can be shown to investors later. It lives outside PocketBase: deleting items or users never deletes price history.
- On the first start, every ended auction already in the database is added (backfill).
- **Yahoo closes pages after the end (HTTP 500)**: an auction past its end time that can't be read is now closed at once with the last price we saw ("last seen" in the archive) and is never called again. Before, it was retried every minute forever. A 500 before the end is still retried.
- An auction removed from Yahoo keeps its last price as the final price.
- **2-line summaries in the archive, English and Japanese** (CEO, 2 Dec 22:43). Ollama now also writes the 2 lines in Japanese (new field `summary_ja`, migration 1796500000). New items get both at once; items already watched catch up slowly (one every 30 s, only with more than 2 hours left), so alerts are never late.
- **Summaries in the wrong language are refused and asked again.** In the first 83 ended items, 17 "English" summaries were Japanese or Chinese, and most kept a "Line 1:" label. The archive tidies old ones: labels removed, a Japanese one moved to the Japanese column, Chinese dropped.

## 0.7.23 (2 Dec 2026): The product's name first in every subject
- Subjects now start with what the item is (CEO, 2 Dec 20:07): "⏰ 5 min left — ¥12,500 · SEIKO 8F56-0040 Perpetual Calendar…" instead of "… · Starting at 1 yen…". The same item always gets the same name, so customers learn to spot it.
- How: seller codes (HH11, K-11292SS, W261201-47), [tags], "(notes)" and sales words ("Starting at 1 yen", "Rare", "Like-new") are removed; a known brand + its model number goes first. No AI.
- Includes 0.7.22 (not installed separately).

## 0.7.22 (2 Dec 2026): Sent emails in the monitor; price-jump emails paused
- **Price-jump emails are paused** (CEO, 2 Dec 19:42: too many right after 0.7.21). Every jump is still written to the event log (`price.jump`: from, to, %, end time). After 2–3 days of real data we design one batch email from it.
- **Emails tab** in each customer's sheet on the monitor: everything we sent them in the last 7 days. Click one to see it exactly as they got it. The server keeps a copy of every email it sends, on this PC only (`logs\sent`), for 30 days. Starts with this version.
- The inbox preview line no longer runs on into "● Buyee Watch · …" text.
- Monitor titles without seller stars.
- **Extension 0.1.5:** the icon's handle is now orange (was green), so the extension, the emails and the app colours match. Reload the extension on each account (chrome://extensions → reload).

## 0.7.21 (2 Dec 2026): Two priorities, Normal and High, on every item
- **Only two priorities now** (CEO, 2 Dec). **Normal**: 5 minutes before the end, and a big price jump (at most one a day per item). **High**: 1 hour, 15 and 5 minutes before the end, when extended, the final price, and every big price jump. Old levels move over: Low → Normal, Normal and All → High. Everyone starts on Normal.
- **Each item has its own priority**: two tiny ocean-blue buttons, light = Normal, dark = High, next to every item in the summaries, in every alert email ("Priority for this item"), and in the monitor's customer sheet. The item's current choice is filled and ticked. Choosing one also turns the item's alerts back on.
- Clicking a button in an email opens a small page that says what the server saved, then closes itself. The next summary shows the new priority.
- The summary's box is now "YOUR PRIORITY" (the default for all items), with the same blue colours.
- **Emoji first** in every time email: "⏰ 5 min left — No bids · ¥39,000 · …", "⏰ 1 hour left", "⏰ 15 min left", "⏳ Extended", "🏁 Ended", "📈 Price jump", and "☀️ / 🌃" for the summaries.
- **One header everywhere** (the summary style the CEO liked): "● Buyee Watch · Wed 2 Dec · 18:46 🇹🇭 | 20:46 🇯🇵". The flags are drawn in the email itself (Windows shows no flag emoji). The alert's end time shows both times the same way.
- "**" around titles is removed, like the stars.
- The "No bids yet · you could win it at …" line in alert emails is now plain orange text, centred and italic (no orange pill).
- Database: `priority` on users and items, `jump_email_at` on items (migration 1796400000).

## 0.7.20 (2 Dec 2026): Greeting with a picture
- Summary emails open with "☀️ Good morning" and "🌃 Good evening" (CEO, 2 Dec).

## 0.7.19 (2 Dec 2026): "Not sold" instead of a fake final price
- Found by reading the [TEST] summaries in the sending mailbox (2 Dec, 18:46): auctions that ended with 0 bids showed "Final ¥2,800". Nobody bought them, so they now say **"Not sold · no bids"** (with the last price, grey), and the lead says "6 ended overnight (none sold)".
- The final price email (Normal level) says the same: subject "Ended · Not sold · ¥1,000 · …".
- Seller stars (★☆) are now removed from titles in the summaries too (alerts had it since 0.7.14).

## 0.7.18 (2 Dec 2026): "Send test" for summary emails
- In the monitor, open a customer: next to the morning and evening previews there are now **Send test** buttons. They email that customer's summary right away, as it would look now, with "[TEST]" in the subject (CEO, 2 Dec: to see the result without waiting for 08:00 / 16:20).
- The normal schedule is not touched: the real summaries still go out at 08:00 and 16:20.
- Safe: it only works from the monitor page on this PC (a POST with a header other websites cannot send).

## 0.7.17 (2 Dec 2026): RustDesk light, and "you have the latest version"
- **RustDesk light** (CEO, 2 Dec): green when the RustDesk service is running, red when it is stopped. Read-only: it only asks Windows (`sc query`). A switch to turn it on or off from the page is in the backlog on purpose (security risk for little gain).
- `install-update.cmd` with nothing waiting now says, in green, "You have the latest version: Buyee Watch v0.7.17", when it was installed, and the version log (what changed in this version, and the titles of the 3 before it). Before, it stopped in red with "the update folder is empty".
- Fixed: an update without a new version number was ignored ("folder is empty"). Now it installs as a fix to the version you have. (That is why the RustDesk light did not go in at 18:31.)

## 0.7.16 (2 Dec 2026): "Server health" in the monitor
- New section at the bottom of http://127.0.0.1:1880/monitor (CEO, 2 Dec), titled "Server health on DESKTOP-00996MG" (the PC's name): CPU now (with the hour's average and peak), memory, every disk the server uses (free GB), how long the PC and the server have been on.
- CPU chart for the last hour, one bar a minute. Over 85% turns orange.
- Each part, green or red: Node-RED, PocketBase, Ollama, and the heartbeat the watchdog checks.
- Log files (server logs and the daily event logs), newest first. Click one to read its last 300 lines. Only .txt, .log and .jsonl files in those two folders can be opened.
- Uses only Node's own system numbers: nothing new installed, one tiny sample every 10 seconds.
- Activity list now names the 15-minute and final price emails.

## 0.7.15 (2 Dec 2026): "15 minutes left" email on the Normal level
- New email 15 minutes before the end, for customers on **Normal** (and All). Low stays one email at 5 minutes.
- Why: Buyee's own "Ending soon" email comes about 15 minutes before the end, but with a price about 1 hour old. Ours has the live price, and it leaves time to log in and bid.
- The scheduler books a read exactly at 15 minutes left, like the 1-hour and 5-minute marks.
- Sent once per auction, and never after the 5-minute email (a late bid that extends the auction does not bring it back).
- Uses the item's "ending soon" switch, so the app and extension need no change. New database field `notified_15m_for` (migration).
- Level texts in emails and summaries now list 15 minutes for Normal.
- Includes 0.7.14 (not installed separately).

## 0.7.14 (2 Dec 2026): Cleaner subjects + release checklist
- Seller decorations (★☆…☆★) are taken out of titles, so the subject starts with the real words.
- New: RELEASE.md checklist and `npm run release-check` (versions match, tests pass).

## 0.7.13 (2 Dec 2026): Alert emails from the CEO's mobile redesign, with real metrics
- Built from the artifact "Buyee Watch – mobile email redesign" (1 hour left, 5 minutes left, Ended screens).
- **Short subjects with the facts:** "5 min · No bids · ¥3,000 · Kumi-chan doll…", plus a preview line: "฿635 now · ends 14:36 · +181% since you added it".
- **Layout:** big product photo first (every alert, no-bid ones included), title and one-line summary, price ¥ big + ฿, bids, an "Ends in 59 min · 20:05 Thai time" box (Japan time, "late bids add 5 minutes"), orange "Open on Buyee" and "Pause alerts until it ends" (the signed stop link), 3 more photos + "+N", "About this item" (summary, condition, start price, auto-extend), and the customer's alert level at the bottom.
- **"Since you added it" metrics, from the price history:** price when added → now in baht (+฿ and +%), a bar chart of the price over time (extensions shaded), "Last hour" change, "Watching for", and "Extended 3× · +15 min" when it happened.
- **New final price email** (Normal and All levels): final price, bids, "extended 3× · ended 20:20 (planned 20:05)", the same chart, "Last 20 minutes", "Extra time", "Watched for", and a one-line insight ("Half of the whole rise came in the last 20 minutes, during the 3 extensions"). Last email for that auction.
- Checked against the design's own numbers: +฿1,245 · +67% in the last 20 minutes, 3× · +15 min, watched 3 h 42 min.
- Not built yet (needs the server online with HTTPS): the "live" box that redraws when the email is opened, the photo viewer page and the Quiet/Live settings page. Pause + levels cover the settings for now.
- **Fix: some items never saved.** When the English title came back longer than 300 characters, the database refused the whole save, so the item had no photos, price or end time (3 no-bid items today). Long text is now cut to fit, and those stuck items are read again once after the update.
- Includes 0.7.11 and 0.7.12 (not installed separately).

## 0.7.12 (2 Dec 2026): No-bid items stand out, stop alerts per item
- **No bids = first thing you see** (CEO, 2 Dec). Alert emails with 0 bids open with an orange "No bids yet · you could win it at ¥3,000 (฿635)" badge, and the subject says "No bids". Summary rows get a "No bids" badge, and the summary's first sentence says how many have no bids yet.
- **Stop alerts for one item** (CEO, 2 Dec): a link in every alert email and next to every item in the summaries. It turns that item's alerts off (it stays on the Buyee watch list) and opens a "Done" page with **Undo**. Signed links, like the level buttons.
- **New alert email layout**, like the summaries: price big at the top, then bids and the Thai end time, one big orange "Open on Buyee" button, then title, summary and photos.
- Subjects put the facts first, so they show in the inbox list: "⏰ 5 min left · No bids · ¥3,000 (฿635) — title".
- The AI summary no longer shows "Line 1:" / "Line 2:" labels.
- Includes 0.7.11 (monitor ฿/¥ toggle and themes), which was not installed separately.

## 0.7.11 (2 Dec 2026): Monitor in baht, with the app's themes
- **฿ THB / ¥ JPY toggle** at the top right of the monitor. Baht by default, using the same daily exchange rate as the emails (shown at the bottom). Every price changes: cards, shared auctions, ending next, activity and a customer's list.
- **Theme dot** like the app: Dark → Paper white → Red. The dot shows the next theme.
- Both choices are remembered in this browser.

## 0.7.10 (2 Dec 2026): Refined summary emails
- Design from the Figma file "Buyee Watch · Emails" (CEO, 2 Dec), built in the email code.
- **Morning:** results first ("Ended overnight", final prices), then "Ending today" in groups: morning, afternoon, evening.
- **Evening:** "Ending tonight" first, in groups: before 20:00, 20:00–24:00, after midnight; then "Ended today".
- Three number tiles at the top (ended / ending / watching) and a one-line lead ("4 ended overnight. 6 end today, the first at 10:15.").
- Clearer alert box: each level is its own button with one line on what you get (Low: 5 minutes before the end · Normal: + 1 hour before, + when extended · All: + big price jumps).
- Works on phones (tested at 390 px wide).

## 0.7.9 (2 Dec 2026): Alert levels and summary emails
- **Alert levels** for each customer: **Low** (one email 5 minutes before the end), **Normal** (+ 1 hour left, + extended), **All** (+ big price jumps). Everyone starts on Low (CEO decision, 2 Dec). An email skipped by the level is not marked as sent, so it still goes out if the customer picks more alerts in time.
- **Summary emails**, one per customer, at **08:00** and **16:20** Thai time (`SUMMARY_TIMES` in `.env` to change): what ends next (soonest first, with photo, ¥ and ฿, Thai time), what ended since the last summary, and the customer's level with **Low / Normal / All** buttons to change it. No email when a customer watches nothing. A summary missed by more than 2 hours (PC off) is skipped; a failed send is tried again the next minute; a restart never sends it twice.
- The level buttons are signed links (secret in `data/link-secret.txt`, made on first start), so nobody can change another customer's level by editing a link. They open a small "Done" page on this PC.
- Monitor: each card shows the alert level; a customer's sheet links to a preview of their morning and evening summary (shown in the browser, not sent); summary emails show in Activity.
- Database: users get an `alert_level` field (migration `1796200000_users_alert_level.js`).

## 0.7.8 (2 Dec 2026): Monitor fixes, ready for much more data
- Fixed: long titles and names ran outside the cards and over the times. Every title is now one line with "…" (full title on hover).
- Fixed: "Emails" per customer showed 0. Emails from before 0.7.7 are now matched to the customer who watches that auction (or by masked address).
- Fixed: "Reads today" went back to 0 after a restart. Today's counts are saved every minute (`data/day-stats.json`).
- Items from before sign-in are a small note, not a customer card.
- Two accounts with the same Google name (two "Krengkrai" accounts) now show the masked address next to the name everywhere.
- The error count at the bottom says when the last error was (orange only if it was within the last hour).
- **Click a customer** to open their full list (watching / alerts off / ended in 7 days / all, with search). It loads only then (`/monitor/customer/<id>`).
- **Ready for many customers:** search and sort customers, 12 cards at a time ("Show more"); shared auctions and activity also show more on demand.
- **Light on the server:** the overview asks the database only for live items and the last 7 days, only the fields it shows, and keeps the answer 15 s. The log is read only from where it stopped last time.

## 0.7.7 (2 Dec 2026): Customer monitor, ready for 4 testers
- **Customer monitor**: http://127.0.0.1:1880/monitor (or `Open monitor.url`), this PC only. A card per customer (watching, alerts off, shared, emails in 24 h, next to end), shared auctions with who watches them, ending next, the last 24 hours of activity, disk space and today's reads. Masked emails, read-only, refreshes every 30 s.
- Alert emails now come from **"Buyee Watch"** (sender name), so testers see who wrote and mail filters can sort them.
- The log notes which customer each email went to (user ID, no address), so the monitor can count emails per customer.
- Extension **0.1.4**: the popup shows how many items this account watches (or that sign-in ran out), the version comes from the manifest, orange buttons and badge. The welcome page reminds each Chrome window to sign in with its own Google account.
- **`install-update.cmd`**: one double-click (and one Yes) installs an update from Claude: snapshot first, copy, restart, check.
- Server data today: about 14 MB (+ 138 MB programs). Growth is small (change-only history, logs capped at 500 MB), so no extra disk space is needed.

## 0.7.6 (2 Dec 2026): Test set 2, the CEO's own picks
- `tools/sim/sets/set2-2026-12-02-ceo-picks/`: the 115 auctions the CEO watched on Buyee (read from the server at 12:00), in 6 groups (Game Boy, 3DS, cassette players, cameras, watches, other). The CEO starts with all of them. Now the default set.
- Result: about 12,000 reads a day, all 86 final prices right (137 auto-extends), 46% fewer reads with shared auctions, about 64 alert emails a day for the CEO. When several auctions end at the same time, a last-5-minute read can wait up to 70 s (idea for story 7: read the soonest ending first).

## 0.7.5 (2 Dec 2026): Restart with admin
- `restart-server.cmd` asks for admin once (Yes on the Windows prompt). Found on install day: the server started by the always-on task runs "before sign-in", and Windows refuses a normal window that tries to stop it ("Access is denied"), even when found by its ports (0.7.4).
- After stopping it, the server is started again through the always-on task, so it keeps running before sign-in.

## 0.7.4 (2 Dec 2026): Restart that really restarts
- `restart-server.cmd` / `stop.ps1` now find the server by its ports (8090, 1880) too. Before, a server started by the always-on task ("before sign-in") was invisible to it, so the old server kept running and the new one could not start.
- It waits until the ports are free before starting again.

## 0.7.3 (2 Dec 2026): Test sets
- Set 1 frozen in `tools/sim/sets/set1-2026-12-02-am/`: the 204 real auctions, the CEO's 77 items, every tester action, and the report. It replays the same way every time.
- New sets go next to it. A set can carry the CEO's own picks (`ceo-picks.json`) instead of 77 at random. `--set <name>` picks a set; the newest is the default.

## 0.7.2 (2 Dec 2026): Tester simulator (Sprint 2)
- `npm run simulate`: 3 days of the CEO (77 items) + testers A–J doing random but valid things (watch, un-watch, switch alerts), against the real scheduler and a pretend Yahoo made from 204 real auctions (bids rush near the end, auto-extends, a few removed listings).
- Three runs: today's design, shared auctions (story 4), and a 10-minute CAPTCHA. `--rules` tries other timings safely.
- Result (seed 20261202): about 12,300 reads a day, at most 49 a minute; 95% find nothing new; every final price right (113 of 113, 109 auto-extends); a CAPTCHA slows reading but never stops it. Shared auctions would save 44% of reads. The CEO would get about 43 alert emails a day.
- Server code unchanged.

## 0.7.1 (2 Dec 2026): Code review fixes and a good guest at Yahoo
- Every outside call has a time limit, so one slow site can't freeze the scheduler (and miss an alert).
- Disk: the database is asked for the list every 30 s, not every second (PocketBase logs each request); a read that finds nothing new writes nothing.
- An outage is logged at most once a minute.
- Yahoo pages are downloaded compressed (about 5x less data).
- Slow-down: on a CAPTCHA or HTTP 403/429, reads continue one at a time every 15, 30, 60 then 120 s (most urgent first), one email, faster again after 30 calm minutes. Never a full stop, no daily limit, honest name.
- Snapshots no longer leave PocketBase backup files behind.

## 0.7.0 (2 Dec 2026): One scheduler (Sprint 2, part 1)
- One loop, every second, replaces the 3 timers. Each auction has its own next check time.
- Lean rules in `check-rules.json`: 30 min to 2 h when far, 5 to 15 min, 1 min in the last hour, 5 s in the last 5 minutes, one read after the end.
- History only when price, bids or end time change; history rows keep the end time (auto-extends).
- A failed email is tried again on the next read. A failed read waits at least 1 minute.
- One `reads.daily` log line: reads, changes, % of reads that found nothing.

## 0.6.2 (2 Dec 2026)
- `stop-server.cmd`. `always-on.cmd` keeps a copy of its window in `logs\always-on.txt`. This changelog.

## 0.6.1 (2 Dec 2026): License
- Private: Copyright 2026 Nekomatagi, all rights reserved (server and extension 0.1.3).

## 0.6.0 (2 Dec 2026): Always on
- `always-on.cmd` / `always-on-undo.cmd`: no sleep, starts before sign-in, watchdog every 5 minutes, Windows Update restarts only 01:00 to 07:00.
- One email after more than 10 minutes offline.
- Starts Ollama and Node more reliably.

## 0.5.6 to 0.5.9 (2 Dec 2026): Snapshots
- `snapshot.cmd` / `rollback.cmd`: code, database and PC settings. Folder picked automatically (another disk), kept 60 days. Tested by the CEO.

## 0.5.5 (1 Dec 2026)
- "1 hour left" email is sent once per auction, even after extensions.

## 0.5.3 to 0.5.4 (1 Dec 2026)
- `google-keys.cmd`: check, install and rotate the Google keys (shows only the last 4 characters).
- Event log on the SSD (`logs\app`, 90 days).

## Up to 0.5.2
- Watch server (PocketBase, Node-RED, Ollama, DeepL) with Gmail alerts.
- Chrome extension with Google sign-in: Buyee's "Add to watch list" adds the item here (Sprint 1).
