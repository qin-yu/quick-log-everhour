# Store listings

Text and choices for each field in the Chrome Web Store and Firefox Add-ons developer dashboards. `npm run package` builds one zip per store from the same source; see [Before each upload](#before-each-upload).

## Chrome Web Store

Upload `dist/quick-time-log-<version>-chrome.zip`.

### Store listing tab

**Name** comes from `manifest.json`: Quick Time Log & Edit for Everhour on Trello

**Summary** also comes from `manifest.json` (113 of 132 characters): See your Everhour week on Trello in a side panel, and log, fix or delete entries without hunting through filters.

**Description** is plain text; paste the block below as is:

```
A side panel for Trello boards that track time with the Everhour Power-Up.

YOUR WEEK, ALWAYS CURRENT
• Cards × Mon–Sun with day and card totals, against your weekly target (35 h by default).
• Move between weeks with ‹ ›. The panel remembers the week you were on.
• Refreshes by itself whenever you add or change time in Everhour's own dialogs.

LOG TIME FAST
• Pick a card (recently used first), date and time, then press Enter.
• Time can be 1.5, 1:30, 90m or 1h 30m.
• Click a cell in the week table to prefill that card and day.

FIX MISTAKES IN SECONDS
• Your latest entries come first. No member filter, no date range.
• Click an entry to change its time, date or comment, or delete it.
• Undo and redo every log, save and delete, with one click or ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y).

SUGGESTED WEEKLY LOGS
• A second tab fills in a week for you: each day suggests the cards and times you logged on the same weekday in recent weeks.
• Change, remove or add suggestions, and comment on them, before anything is logged.
• Confirm logs a day once it adds up to a full day (7 h of 35 h); Confirm All logs the whole week once it reaches your target. One Undo takes either back.

HOW IT WORKS
The extension uses the connection Trello already gives the Everhour Power-Up, and sends the same requests Everhour's own dialogs send. There is no API key, no extra sign-in and no server of its own.

Requires a Trello board with the Everhour Power-Up. Works on your own entries only.

Not affiliated with or endorsed by Everhour, Trello or Atlassian.
```

**Category** is Productivity → Workflow & Planning. **Language** is English (United Kingdom).

**Additional fields:**

- Official URL: leave empty. It needs a site verified in Google Search Console.
- Homepage URL: <https://github.com/qin-yu/quick-log-everhour>
- Support URL: <https://github.com/qin-yu/quick-log-everhour/issues>
- Mature content: no.

**Graphics:**

| Field | File |
|---|---|
| Store icon (128×128) | `icons/icon-128.png` |
| Screenshots (1280×800) | `store/screenshot-1.png`, `store/screenshot-2.png`, `store/screenshot-3.png` |
| Small promo tile (440×280) | `store/promo-small-440x280.png` |

The screenshots use made-up data from `dev/mock-chrome.js`. Never use screenshots of the real board, because the listing is public. Regenerate them with `sh dev/store-assets.sh`.

### Privacy tab

**Single purpose:** Show and edit your own Everhour time entries for the open Trello board in Chrome's side panel.

**Permission justifications:**

- `sidePanel`: Shows the extension's interface (your week and your latest time entries) in Chrome's side panel next to the Trello board.
- `storage`: Remembers the week you were viewing, your weekly hours target and the tab you used last, between sessions, on this computer only.
- Host permission `https://trello.com/*`: Lets the panel read the active tab's address to check whether it is a Trello board, so that it only talks to Everhour on Trello board pages.
- Content scripts on `https://app.everhour.com/trello-powerup/*`: Everhour's Trello Power-Up runs inside Trello in app.everhour.com frames. The scripts run in those frames for two reasons. They read and save your time entries through the Power-Up's own connection. They also notice when Everhour saves time, so the panel can refresh.

**Remote code:** No, I am not using remote code. All JavaScript ships in the package; network requests exchange JSON data with Everhour only.

**Data usage:** tick the following, each with the reason given.

- Personally identifiable information: your Trello name and member ID. The name is shown in the panel footer and the ID picks out your entries.
- Authentication information: short-lived Power-Up tokens created through Trello's library to authorise each request to Everhour. They are never stored.
- User activity: the content script checks whether Everhour's own save requests succeeded, so the panel can refresh. Nothing else is monitored.
- Website content: card names, time entries and comments on the open board.

Tick all three certifications: data is not sold or transferred to third parties, not used for purposes unrelated to the single purpose, and not used for creditworthiness or lending.

**Privacy policy URL:** <https://github.com/qin-yu/quick-log-everhour/blob/main/PRIVACY.md>. It must open without signing in, so the repo has to stay public.

### Test instructions tab

For the reviewer; the field takes at most 500 characters (this is 457). Paste as is:

```
Needs a Trello board with the Everhour Power-Up; the extension has no sign-in of its own.
1. On any Trello board, add the Everhour Power-Up and connect an Everhour account.
2. Reload the board and click the toolbar icon. The side panel shows your week and latest entries.
3. Pick a card, type 1:30, press Log. The entry shows in the panel and on the card's Everhour badge.
4. Click the entry to edit or delete it. Undo at the bottom (or Cmd/Ctrl+Z) reverts.
```

### Distribution tab

- **Visibility:** Public. The first plan was Unlisted, but the user chose Public at submission.
- **Regions:** all.
- **Price:** free.

## Firefox Add-ons (addons.mozilla.org)

Upload `dist/quick-time-log-<version>-firefox.zip` at <https://addons.mozilla.org/developers/>. The add-on ID is `quick-log-everhour@qin-yu.github.io` in `browser_specific_settings.gecko.id`. Once the first version is uploaded, that ID can never change: every later upload must carry it.

### Submit a new add-on

- **Distribution:** On this site (listed), to match the Chrome Web Store's Public.
- **Compatibility:** Firefox only. Untick Firefox for Android: it has no sidebar, and `strict_min_version` 140 is below the Android version (142) that understands `data_collection_permissions`, which is why `web-ext lint` warns about Android.
- **Source code:** No. The package is the source as written: nothing is minified, bundled or transpiled.

### Describe add-on

- **Name:** Quick Time Log (Everhour/Trello). AMO's listing form wouldn't accept the manifest name, which is too long for it, so the listing uses this shorter one. Firefox's Add-ons Manager still shows the manifest name, Quick Time Log & Edit for Everhour on Trello. New uploads don't change the listing name.
- **Add-on URL:** `quick-time-log-everhour-trello`. The public page will be <https://addons.mozilla.org/firefox/addon/quick-time-log-everhour-trello/> and the edit page is <https://addons.mozilla.org/developers/addon/quick-time-log-everhour-trello/edit>.
- **Summary** (at most 250 characters): See your Everhour week on Trello in a sidebar, and log, fix or delete entries without hunting through filters.
- **Description** is plain text; paste the block below as is. It is the Chrome description with "side panel" changed to "sidebar":

```
A sidebar for Trello boards that track time with the Everhour Power-Up.

YOUR WEEK, ALWAYS CURRENT
• Cards × Mon–Sun with day and card totals, against your weekly target (35 h by default).
• Move between weeks with ‹ ›. The sidebar remembers the week you were on.
• Refreshes by itself whenever you add or change time in Everhour's own dialogs.

LOG TIME FAST
• Pick a card (recently used first), date and time, then press Enter.
• Time can be 1.5, 1:30, 90m or 1h 30m.
• Click a cell in the week table to prefill that card and day.

FIX MISTAKES IN SECONDS
• Your latest entries come first. No member filter, no date range.
• Click an entry to change its time, date or comment, or delete it.
• Undo and redo every log, save and delete, with one click or ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y).

SUGGESTED WEEKLY LOGS
• A second tab fills in a week for you: each day suggests the cards and times you logged on the same weekday in recent weeks.
• Change, remove or add suggestions, and comment on them, before anything is logged.
• Confirm logs a day once it adds up to a full day (7 h of 35 h); Confirm All logs the whole week once it reaches your target. One Undo takes either back.

HOW IT WORKS
The extension uses the connection Trello already gives the Everhour Power-Up, and sends the same requests Everhour's own dialogs send. There is no API key, no extra sign-in and no server of its own.

Requires a Trello board with the Everhour Power-Up. Works on your own entries only. Click the toolbar icon to open or close the sidebar.

Not affiliated with or endorsed by Everhour, Trello or Atlassian.
```
- **Categories:** Other. AMO has no Productivity category. **Tags:** none; AMO's fixed list has nothing that fits.
- **Support website:** <https://github.com/qin-yu/quick-log-everhour/issues>. **Homepage:** <https://github.com/qin-yu/quick-log-everhour>.
- **License:** MIT.
- **Privacy policy:** AMO takes the text itself rather than a URL. Paste the body of [PRIVACY.md](../PRIVACY.md).
- **Screenshots:** `store/screenshot-1.png`, `store/screenshot-2.png` and `store/screenshot-3.png`. The icon comes from the package.

### Data collection

Firefox shows the manifest's `browser_specific_settings.gecko.data_collection_permissions` at install, and AMO requires it for new add-ons. It is set to match the Chrome Web Store's data-usage answers: `personallyIdentifyingInfo`, `authenticationInfo`, `websiteActivity` and `websiteContent`, all `required`, so users accept them at install.

**Decided (2026-11-26).** Keep the four categories. Mozilla's policy defines data transmission as any data "handled outside of the add-on" and has no exemption for data sent to the service the user is using, and `"none"` is only for add-ons that collect or transmit nothing. Sending entries to Everhour is transmission, so `"none"` would be wrong.

### Notes to reviewer

Paste as is:

```
Needs a Trello board with the Everhour Power-Up; the extension has no sign-in of its own.
1. On any Trello board, add the Everhour Power-Up and connect an Everhour account.
2. Reload the board and click the toolbar icon (in the Extensions menu). The sidebar shows your week and latest entries.
3. Pick a card, type 1:30, press Log. The entry shows in the sidebar and on the card's Everhour badge.
4. Click the entry to edit or delete it. Undo at the bottom (or Cmd/Ctrl+Z) reverts.

Why a MAIN-world script: src/content/everhour-hook.js runs only in Everhour's own app.everhour.com/trello-powerup frames. It has to receive the Power-Up client handle that Trello's library passes to Everhour, and uses it the way Everhour does (t.jwt() for the request token, t.cards(), t.set()). It wraps fetch there only to notice Everhour's own successful time saves so the sidebar can refresh.

No remote code, and nothing is minified, bundled or transpiled. Data goes only to Everhour and, through the Power-Up library, to Trello.
```

### Review and signing

AMO validates the upload automatically, then signs and publishes it, usually within 24 hours. Mozilla can review the code by hand at any time, including after it is published. Once it is listed, Firefox updates installed copies by itself whenever a new version is uploaded.

## Before each upload

1. Bump `version` in `manifest.json`. Both stores reject a version they have already seen.
2. Run the end-to-end check on the test board in each browser whose store gets the upload: log, edit, delete and Undo, and Confirm and Confirm All in Suggested Weekly Logs, with Everhour's badge and Edit time agreeing. Firefox may trail Chrome while its listing has no users (see Release in `CLAUDE.md`).
3. If anything under `src/content/` changed, do a read-only check on the real board in those browsers.
4. Run `npm run package`. It builds `dist/quick-time-log-<version>-chrome.zip` and `dist/quick-time-log-<version>-firefox.zip`.
5. For a Firefox upload, run `npx web-ext lint --source-dir dist/firefox`. It must report 0 errors. Two warnings are expected: the Android minimum version, and `sidePanel.setPanelBehavior`, which `src/background.js` calls only when `chrome.sidePanel` exists.
6. Upload each zip to its store, or only the Chrome zip while Firefox trails.
7. After the update reaches people, tell them to reload their Trello tab once. The panel says so too if they forget.
