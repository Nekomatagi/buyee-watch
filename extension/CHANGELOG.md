# Changelog (Chrome extension)

## 0.1.7 (4 Dec 2026)
- Baht like Buyee: on Buyee pages you already have open, it reads Buyee's own rate from one shown price ("7,000 YEN (1,566.81฿)") and sends the two numbers to the server on this PC. Sent only when the rate changes (Buyee changes it once a day) or every 6 hours, only while signed in, and it never opens a page or loads anything from Buyee for this.

## 0.1.6 (2 Dec 2026)
- At Google sign-in, sends your Google profile picture link to the server PC, which saves the picture in C:\BuyeeWatchData\user-profile for the console's customer cards.
- Accounts already signed in: after reloading the extension, the picture is fetched once, quietly (same Google account only). If Google needs a click, the "Account and help" page shows "Add my profile picture".
- Can reach the server's own pages (127.0.0.1:1880) for this.

## 0.1.5 (2 Dec 2026)
- The icon's handle is orange, matching the emails and the app.
