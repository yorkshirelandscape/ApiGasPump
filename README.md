# ApiGasPump

[![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-V8-blue)](https://developers.google.com/apps-script)
[![MIT License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

A generic, distributable Google Apps Script **Library** for authenticated API access from Google Sheets — OAuth2 (authorization-code flow) and static-header auth, with pluggable, spreadsheet-writing job descriptors on top. Built to be pointed at *your own* API endpoints via configuration, not tied to any specific service.

## Architecture

- **Auth strategies** (`src/server/api/auth/`) — `NoAuth`, `HeaderAuth`, and `OAuth2Auth`, all implementing a common interface (`getHeaders()`, `hasAccess()`, `getAuthorizationUrl()`, `reset()`). Credential storage is configurable per instance (`propertyStore: 'user'|'script'`) — `OAuth2Auth` defaults to `'user'` (each person's consent grant is theirs alone), `HeaderAuth` defaults to `'script'` (a header secret is typically one value shared by whoever runs the script). `secretSharing.js` provides passphrase-based export/import for sharing a `HeaderAuth` secret between people without exposing it in plaintext — deliberately **not** available for OAuth2 tokens, since sharing someone's OAuth grant would let the recipient act as them.
- **Connections** (`src/server/connections/`, `src/server/connections.js`) — a persisted, user-configured **auth strategy only** (name + auth type + credentials), managed via the **Manage connections...** sidebar (`src/sidebar/connections.html`). Deliberately does **not** include an API endpoint URL — a single set of credentials (one OAuth2 registration, one API key) is often valid across multiple distinct endpoint URLs, so pinning one endpoint to a Connection would force duplicating the same auth config just to reach a second URL. The endpoint belongs to a Query instead (not built yet — see `PLAN.md`), which references a Connection by id. `connectionStore.js` persists connection configs; `buildAuth.js` turns a config into a live auth strategy instance, keyed by the connection's own id so re-authorizing (OAuth2) or re-entering a secret (header) only ever has to happen once per connection, however many queries end up using it. A connection's `id` is a server-generated UUID the user never sees or types — `saveConnection()` mints one automatically for a new connection; the only user-facing identifier is its editable, not-necessarily-unique `name` (`getConnectionIdByName()` resolves one to the other for code that needs it, throwing on no match or an ambiguous duplicate name). The sidebar exposes each header/OAuth2 connection's `propertyStore` choice directly (defaulting to the same per-strategy defaults as above), a direct "secret value" field for header connections (separate from the passphrase share/import flow — either works), and each connection's current status (secret set? authorized?) in the list. The sidebar also always shows this script's OAuth2 callback URL at the bottom (`getOAuth2CallbackUri(scriptId)`, built from the *consuming* project's own `ScriptApp.getScriptId()` - same scoping reasoning as `PropertiesService`, see below - with a Copy button), regardless of whether any OAuth2 connection is even being configured yet — most OAuth2 providers require registering a redirect URI *before* they'll issue a client ID/secret, so the user needs this value before they've necessarily gotten as far as adding a connection at all.
- **`ApiClient`** (`src/server/api/ApiClient.js`) — the transport-agnostic fetch layer. `request()` makes a single call; `run(queryDef, variables)` executes a caller-supplied query descriptor with pagination support. No GraphQL- or REST-specific assumptions baked in.
- **Query jobs** — a job is a plain descriptor (`{ id, client, queryDef, transform, destination }`) pairing an `ApiClient` with a response-shaping `transform` and a destination named range. `ApiService` (`src/server/api_service.js`) runs jobs and writes results, keyed per job so multiple named ranges coexist cleanly.

This library ships no real API integrations — any real Warhorn/SMW/whatever-specific query or response logic belongs in a *consuming* project, never here.

## Using this as a Library

Add this project to your own Apps Script project via **Resources → Libraries** (or the newer editor's **Services** panel), using this project's Script ID. Apps Script's simple triggers (`onOpen`) and menu-item callbacks only resolve plain top-level function names within the *calling* project itself — they can't reference a library function directly — so your own bound script needs thin delegating wrappers:

```javascript
function onOpen() {
  ApiGasPump.onOpen();
}
function authCallback(request) {
  return ApiGasPump.authCallback(request);
}
function showConnectionsSidebar() {
  ApiGasPump.showConnectionsSidebar();
}
function listConnections() {
  return ApiGasPump.listConnections(getPropertyStores_());
}
function saveConnection(config) {
  return ApiGasPump.saveConnection(config, getPropertyStores_());
}
function deleteConnection(id) {
  return ApiGasPump.deleteConnection(id, getPropertyStores_());
}
function getConnectionAuthorizationUrl(id) {
  return ApiGasPump.getConnectionAuthorizationUrl(id, getPropertyStores_());
}
function shareConnectionSecret(id, passphrase) {
  return ApiGasPump.shareConnectionSecret(id, passphrase, getPropertyStores_());
}
function importConnectionSecret(id, blob, passphrase) {
  return ApiGasPump.importConnectionSecret(id, blob, passphrase, getPropertyStores_());
}
function setConnectionSecret(id, value) {
  return ApiGasPump.setConnectionSecret(id, value, getPropertyStores_());
}
function getOAuth2CallbackUri() {
  return ApiGasPump.getOAuth2CallbackUri(ScriptApp.getScriptId());
}
function getConnectionIdByName(name) {
  return ApiGasPump.getConnectionIdByName(name, getPropertyStores_());
}
function getPropertyStores_() {
  return {
    user: PropertiesService.getUserProperties(),
    script: PropertiesService.getScriptProperties(),
  };
}
```

(`ApiGasPump` here is whatever identifier you gave the library when adding it — substitute accordingly.) The `connections.html` sidebar's client-side JS calls most of these via `google.script.run`, which — like triggers and menu items — only resolves plain top-level function names in the *calling* project, so every one of them needs its own wrapper too, not just the ones you call directly. `getConnectionIdByName` isn't used by the sidebar itself — it's there for your own code (e.g. a query definition) to resolve a connection's opaque id from the name you gave it, without hardcoding or looking up the id by hand.

**`getPropertyStores_()` is not boilerplate you can skip.** Apps Script scopes `PropertiesService` to whichever project's own code makes the call — since this library is itself a separate Apps Script project, if it called `PropertiesService.getScriptProperties()` internally, it would read and write *its own* properties, not yours, and every connection you configure would silently vanish into a store you can't see. Every function above that touches storage takes an explicit `{user, script}` Properties object *you* obtain and pass in, for exactly this reason - don't restructure these wrappers to omit it.

Your own project's manifest (`appsscript.json`) also needs its own explicit `oauthScopes` — Apps Script's automatic scope detection doesn't trace into library code, so without this the library's calls fail at runtime with `"You do not have permission to call ..."`, not at consent time:

```json
"oauthScopes": [
  "https://www.googleapis.com/auth/spreadsheets.currentonly",
  "https://www.googleapis.com/auth/script.container.ui",
  "https://www.googleapis.com/auth/script.external_request"
]
```

Once that's in place: reload the spreadsheet, open the **ApiGasPump** menu, run **Manage connections...** to get started.

**Manage connections...** opens a sidebar for configuring **Connections** — a reusable `{ endpoint, auth }` pair (no auth, a static header like an API key, or OAuth2), independent of any particular request against it. This is the first half of an API-Connector-style split between *connections* (this) and *queries* (a specific request + response shape + destination, not yet built — see `PLAN.md`). A connection's auth strategy is keyed by its own id, so authorizing an OAuth2 connection once (or setting a header secret once) is reused by everything that references that connection later, rather than re-authorizing per query.

## Developing ApiGasPump itself

### Prerequisites

- [Node.js](https://nodejs.org/) (which includes npm)
- A Google account, with the [Apps Script API](https://script.google.com/home/usersettings) enabled on it

### Setup

```bash
git clone <this repo's URL>
cd ApiGasPump
npm install
npx clasp login
```

### Build

```bash
npm run build
```

Bundles `src/index.js` and everything it imports into a single `dist/code.js` via Vite, since Apps Script's V8 runtime has no concept of ES module `import`/`export` across files. A custom Vite plugin (`vite-plugins/gas-expose.js`) then generates top-level global function wrappers for each of `index.js`'s exports (required for Apps Script menu/trigger/manifest callbacks, which only resolve plain global function names) and copies each function's JSDoc onto its wrapper, so Apps Script's auto-generated library documentation and editor autocomplete pick it up correctly.

Deliberately **not minified** — the deployed code is what you see directly in the Apps Script online editor and in Stackdriver/Cloud Logging error traces, with no source-map support to unminify a stack trace back to something readable. Minifying buys nothing here (no network download to shrink, nowhere near Apps Script's size quota) while making production debugging genuinely painful.

`npm run dev` runs the same build in watch mode (rebuilds `dist/` on file change) — there's no dev server involved; this project never runs in a browser.

### Test

```bash
npm test
```

Runs the Jest suite. `test/gas-stubs.js` provides minimal mocks for the Google Apps Script globals used throughout (`UrlFetchApp`, `PropertiesService`, `SpreadsheetApp`, `HtmlService`, `OAuth2`, `ScriptApp`, `Logger`, `Utilities` — the last backed by Node's real `crypto`/`Buffer`, not a fake, so the crypto-dependent tests in `secretSharing.test.js` validate actual correctness rather than self-consistency with the code under test).

### Deploy

```bash
npm run deploy
```

Builds, then `clasp push --force` to the Script ID in `.clasp.json`. `--force` is needed because `clasp push` silently no-ops ("Skipping push.") when the manifest changed and it can't prompt for confirmation non-interactively.

### Lint / format

```bash
npm run lint
npm run format
```

### Adding a custom Sheets function

This project has no custom `=SOMETHING()` cell functions of its own right now, but if that ever changes: Apps Script custom functions need `@customfunction` in their JSDoc to show up in Sheets' formula autocomplete, a name that doesn't shadow a built-in like `SUM()` or end in `_` (which hides a function from autocomplete instead), and a plain `function name() {}` declaration.

Route them through a `functions/` directory copied verbatim into `dist/` (re-add a `{ src: 'functions/**/*.js', dest: '.', rename: { stripBase: true } }` target to `vite.config.js`'s `targets` array — removed when the last sample function was, since nothing used it), rather than through `src/index.js`'s normal bundle-and-wrap pipeline. Reason: Sheets' formula-helper tooltip reads a function's *real* parameter names from its actual declaration (e.g. showing `CALCULATEDISCOUNT(price, percent)`), not just its JSDoc - the wrapper functions `vite-plugins/gas-expose.js` generates all share the generic signature `(...args)`, so a custom function routed through that pipeline would work correctly but show an uninformative signature in the formula helper. `ImportJSON.gs` (this project's former custom-function dependency, now [its own separate Library](https://forge.volfied.net/volfied/ImportJSON)) is a working example of unbundled, real-signature custom functions.

## License

MIT — see [LICENSE](LICENSE).

`ImportJSON` was originally bundled directly into this project (via the `apps-script-starter` template this was built on) but has since been extracted into its own repository under its real license (GPL-3.0), since compiling GPL-3.0 source directly into an MIT-declared build is a genuine compliance problem, not a style concern.

---

Built on [labnol/apps-script-starter](https://github.com/labnol/apps-script-starter) by [Amit Agarwal](https://www.labnol.org/about), substantially rewritten and repurposed as a generic API-access library.
