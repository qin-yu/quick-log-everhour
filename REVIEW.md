# Review guide

This is a browser extension (Manifest V3, Chrome and Firefox) that is public in the Chrome Web Store, so strangers install it. It runs inside Everhour's Power-Up iframes on trello.com and acts with the signed-in user's Everhour access. `CLAUDE.md` describes the architecture; this file lists what a review must catch.

## Always flag

- **Trello REST API.** Any call to `api.trello.com`, or any Trello API key or token. Card data comes only from the Power-Up client `t` (`t.cards()`, `t.showCard()`, `t.set()`).
- **Everhour's DOM.** Any code that inserts, removes or changes elements in an `app.everhour.com` page. All UI lives in the side panel (`src/sidepanel/`).
- **JWTs.** A token from `t.jwt()` that is stored (in `chrome.storage`, a module-level variable, the DOM), logged, put in a `CustomEvent` or message, or sent anywhere other than `https://app.everhour.com/api`. Tokens are minted per request.
- **Writes.** A POST or PUT to `/api/trello/time` that does not come from an explicit user action in the panel (log, save, confirmed delete, undo or redo). A write op in `src/content/everhour-hook.js` that skips the check that the card or record belongs to the signed-in member on this board. An undo or redo replay that does not send `expect`, or an `updateTime` that writes when `expect` no longer matches.
- **Syncing after a write.** A write path that does not mirror Everhour's `applyReportedTime`: update the card's `shared` pluginData and broadcast `data-changed` on `BroadcastChannel('eh-' + t.secret.slice(0, 6))`. See `docs/everhour-api.md`.
- **Bridge and hook messages.** `CustomEvent` details between `everhour-bridge.js` and `everhour-hook.js` must be JSON strings, not objects: Firefox's Xray wrappers stop page code from reading objects created in the isolated world.
- **Manifest.** New `permissions`, `host_permissions` or content-script `matches`; any change to `browser_specific_settings.gecko.id`, which must never change; a key that `scripts/manifest.js` does not strip for the other browser.
- **No build, no dependencies.** A new dependency in `package.json`, a bundler or transpile step, or code that is not a plain ES module. The folder must load unpacked as it is in both browsers.
- **Both browsers.** Code that works in only one of them, such as `chrome.sidePanel` used without the Firefox `sidebarAction` path, or a `chrome.*` call that relies on callbacks instead of promises.
- **Real data.** Real card names, member names, board links or IDs in `dev/mock-chrome.js`, `store/`, `tests/` or the docs. The store listing and the repo are public.

## Also check

- If the change alters what data the extension reads, stores or sends, `PRIVACY.md` and `docs/store-listing.md` (permission justifications, data-use answers) must change with it.
- Changes to the pure helpers in `src/lib/` (`time.js`, `everhour.js`, `history.js`) should come with tests in `tests/`, and `node --test tests/` should pass.
- A change to the architecture should update `CLAUDE.md`.

## Not a finding

- Markdown is written one line per paragraph on purpose. Do not suggest wrapping it.
