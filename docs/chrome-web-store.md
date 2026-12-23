# Chrome Web Store listing: Buyee Watch (extension 0.2.3)

Upload: `npm run pack-extension` → `out/buyee-watch-extension-0.2.3.zip` (the "key" line is left out; the store gives its own ID).

## Distribution
- Visibility now: **Public** (23 Dec 2026). Recommended: **Private**, trusted testers only, because the public page shows the owner's contact details.
- Regions: all. Pricing: free.

## Store listing
- Name: Buyee Watch
- Category: Shopping · Language: English (plus the Thai text below in the description)
- Short description (max 132): Email alerts for the Yahoo! JAPAN auctions you watch on Buyee. For invited users of a private Buyee Watch server.

Description:

> Buyee Watch sends you email alerts about the Japanese auctions you watch on Buyee.
>
> Click "Watch" on a Buyee auction page as usual. The extension notices that click, sends the auction ID to the owner's Buyee Watch server, and the server emails you: four short digests a day, and, if you choose, reminders 1 hour and 5 minutes before the end, price jumps and new bids. Prices are shown in baht at Buyee's own rate.
>
> This is a private tool. Only Google accounts invited by the owner can sign in, and you accept the terms of use before your first sign-in.
>
> What it reads: only Buyee's own "add to / remove from watch list" requests (the auction ID) and one yen/baht price pair on Buyee pages you open. It never reads your Buyee password, payments or other websites.
>
> Why Chrome shows a warning: "Read and change your data on buyee.jp" is Chrome's standard wording for any extension that works on a website. Buyee Watch only reads: it notices your Watch click and one shown price. "Not trusted by Enhanced Safe Browsing" appears for new developers, and it takes at least a few months of following Google's rules to join the trusted list. More: https://nekomatagi.github.io/
>
> ภาษาไทย: Buyee Watch ส่งอีเมลแจ้งเตือนการประมูลญี่ปุ่นที่คุณกด "รายการที่ติดตาม" บน Buyee สรุปวันละ 4 ครั้ง และเตือนก่อนจบได้ตามที่เลือก ราคาเป็นบาทตามเรทของ Buyee ใช้ได้เฉพาะบัญชี Google ที่เจ้าของเชิญไว้ และต้องกดยอมรับข้อตกลงก่อนใช้งาน
>
> ทำไม Chrome ถึงขึ้นคำเตือน: "อ่านและเปลี่ยนแปลงข้อมูลของคุณบน buyee.jp" เป็นประโยคมาตรฐานของ Chrome สำหรับทุกส่วนขยายที่ทำงานบนเว็บไซต์ แต่ Buyee Watch อ่านอย่างเดียว ส่วนคำเตือนของ Enhanced Safe Browsing จะขึ้นกับนักพัฒนารายใหม่ ต้องทำตามกฎของ Google อย่างน้อยหลายเดือนจึงจะอยู่ในรายชื่อที่เชื่อถือ

- Screenshots (1280×800): `out/store/screenshot-1-terms.png` (terms + sign-in), `out/store/screenshot-2-signed-in.png`.
- Icon: `extension/icons/icon-128.png`.

## Privacy practices
- Single purpose: Copy the auctions a user watches on Buyee to that user's list on the Buyee Watch server, so the server can email price and end-time alerts.
- Permission justifications:
  - `webRequest`: to notice Buyee's own watch-list requests (buyee.jp/api/v1/watch_list/add and /remove) when the user clicks Watch, and read the auction ID. Nothing is changed or blocked.
  - `storage`: keeps the sign-in token, the terms acceptance and a short activity log on this device.
  - `identity`: Google sign-in (launchWebAuthFlow) to the Buyee Watch server, so it knows whose watch list it is.
  - Host `https://buyee.jp/*`: to notice when the user adds or removes an item with Buyee's own Watch button (the requests to buyee.jp/api/v1/watch_list/), and to read one yen/baht price pair on Buyee pages, so baht prices in the emails match Buyee. Nothing on the page is changed.
  - (Since 0.2.3 no other host: the server allows the extension by its store ID.)
- Remote code: No. All code is in the package.
- Data collected: personally identifiable information (Google email, name), authentication information (sign-in token, kept on the device), website content (auction IDs the user watches; Buyee's shown baht rate), user activity: no; web history: no; location: no; financial or health information: no.
- Certify: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used to determine creditworthiness or for lending.
- Privacy policy: https://nekomatagi.github.io/privacy.html

## After the first upload (draft is enough)
1. Copy the item ID from the dashboard.
2. Google Cloud → APIs & Services → Credentials → the OAuth client used by PocketBase's Google sign-in → Authorized redirect URIs → add `https://<item ID>.chromiumapp.org/`.
3. Google Cloud → OAuth consent screen: while it says "Testing", add each invited Gmail under Test users.
4. Watch server: add each invited Gmail to `data/allowed-emails.json`.
5. Store: add the same Gmail under trusted testers; submit for review (Private).
