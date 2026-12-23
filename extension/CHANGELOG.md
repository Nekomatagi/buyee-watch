# Changelog (Chrome extension)

## 0.2.3 (23 Dec 2026): Chrome asks for buyee.jp only (in the store since 23 Dec)
- When you add the extension, Chrome now names one site, buyee.jp. The long server address is gone from that window, because the server lets the store copy in by its ID. Needs watch server 0.7.63 or newer: install that first.
- The welcome box says in plain words what Chrome asked for, and what is sent to the server.
- Nothing else changes. People who already have it see no new question when it updates.

## 0.2.2 (22 Dec 2026): Tester mode · short welcome · Report a problem (in the store since 23 Dec)
- **Tester mode**: try the extension with no account and no server. Watch clicks on Buyee go to a test list kept only in that browser. No emails. Signing in, or "Stop Tester mode", empties it.
- **Welcome box** on first run: what it does, what Chrome asks you to allow, how to give feedback. Hidden once you are signed in.
- **Report a problem** (popup and "Account and help"): one click copies version, browser, mode and the last error. No email, name, link or sign-in token. Item numbers only when the box is ticked.
- A copy added from a zip file says that Google sign-in works only in the store copy.
- For people already signed in, only the Report button is new.

## 0.2.1 (18 Dec 2026): Cleaner install and sign-in
- Chrome now asks for two sites instead of three when you add the extension: Buyee and the Buyee Watch server. The "this PC" address (127.0.0.1) is gone; every copy uses the server's public door.
- Clear sign-in messages: "You chose not to sign in", "Sign-in did not finish", or what Google said, instead of a raw error.
- A short, plain store description and a "website" link.

## 0.2.0 (5 Dec 2026): Works from any PC · terms before sign-in · ready for the Chrome Web Store
- Finds the watch server by itself: on this PC when the server runs here, otherwise through the server's own HTTPS door (/ext, only sign-in and your own items). Friends can use it from their own PC.
- Terms of use (Thai, with English) and a tick box before "Sign in with Google". The server keeps who accepted which version, and when. Accounts already signed in see the terms once, with an Accept button.
- Only invited Google accounts can sign in (the owner invites by email).
- Clear messages from the server (for example "not invited yet"), and a link to the privacy policy.

## 0.1.7 (4 Dec 2026)
- Baht like Buyee: on Buyee pages you already have open, it reads Buyee's own rate from one shown price ("7,000 YEN (1,566.81฿)") and sends the two numbers to the server on this PC. Sent only when the rate changes (Buyee changes it once a day) or every 6 hours, only while signed in, and it never opens a page or loads anything from Buyee for this.

## 0.1.6 (2 Dec 2026)
- At Google sign-in, sends your Google profile picture link to the server PC, which saves the picture in C:\BuyeeWatchData\user-profile for the console's customer cards.
- Accounts already signed in: after reloading the extension, the picture is fetched once, quietly (same Google account only). If Google needs a click, the "Account and help" page shows "Add my profile picture".
- Can reach the server's own pages (127.0.0.1:1880) for this.

## 0.1.5 (2 Dec 2026)
- The icon's handle is orange, matching the emails and the app.
