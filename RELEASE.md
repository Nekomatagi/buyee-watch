# Release checklist (every update)

Run `npm run release-check` first. It checks the items marked ✓auto.

1. ✓auto Tests pass (`npm test`).
2. ✓auto Same version in package.json, CHANGELOG (top entry), README, CLAUDE.md.
3. ✓auto Extension: manifest version = top of extension/CHANGELOG.md (only when the extension changed).
4. Copy changed files to `D:\buyee-watch\update`, always with `package.json` (the new version), and compare fingerprints (md5) with the workspace. PNG files are re-saved by the copy tool: for those, compare the pixels, not the md5.
5. CEO runs `install-update.cmd` (snapshot → copy → restart). Check the monitor shows the new version.
6. Private repo `Nekomatagi/buyee-watch`: Claude pushes the update to branch `test`. After the CEO tests it and says it works, Claude merges `test` into `main` and tells the CEO (no need to ask). Never `.env`, `data/`, logs, or the business plan.
7. App repo `Nekomatagi/buyee-search-builder` (only when the app changes), through Copilot:
   a. Claude writes the spec as a GitHub issue and assigns it to Copilot.
   b. Copilot opens a pull request. Claude reviews it and says what to fix.
   c. CEO merges. Claude checks the release built and the app offers the update within a minute.
   d. Server-side changes for the same feature ship in the same update (steps 4–6).
8. Website (Nekomatagi.github.io): only when what we collect or email changes (privacy page).
9. Notion: one short note on the sprint page (what changed, what waits).
10. Extension zip for the 4 accounts / Web Store: only when the extension changed.
