# Release checklist (every update)

Run `npm run release-check` first. It checks the items marked ✓auto.

1. ✓auto Tests pass (`npm test`).
2. ✓auto Same version in package.json, CHANGELOG (top entry), README, CLAUDE.md.
3. ✓auto Extension: manifest version = top of extension/CHANGELOG.md (only when the extension changed).
4. Copy changed files to `D:\buyee-watch\update` and compare fingerprints (md5) with the workspace.
5. CEO runs `install-update.cmd` (snapshot → copy → restart). Check the monitor shows the new version.
6. Private GitHub repo for the server + extension: commit and push the same files. Never `.env`, `data/`, logs, or the business plan.
7. App repo (Nekomatagi/buyee-search-builder): only when the app changes. Spec → Copilot PR → CEO merges.
8. Website (Nekomatagi.github.io): only when what we collect or email changes (privacy page).
9. Notion: one short note on the sprint page (what changed, what waits).
10. Extension zip for the 4 accounts / Web Store: only when the extension changed.
