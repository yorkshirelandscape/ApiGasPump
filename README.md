# ApiGasPump

[![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-V8-blue)](https://developers.google.com/apps-script)
[![MIT License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

A generic, distributable Google Apps Script **Library** for authenticated API access from Google Sheets — OAuth2 (authorization-code flow) and static-header auth, with pluggable, spreadsheet-writing job descriptors on top. Built to be pointed at _your own_ API endpoints via configuration, not tied to any specific service.

## Architecture

- **Auth strategies** (`src/server/api/auth/`) — `NoAuth`, `HeaderAuth`, and `OAuth2Auth`, all implementing a common interface (`getHeaders()`, `hasAccess()`, `getAuthorizationUrl()`, `reset()`). Credential storage is configurable per instance (`propertyStore: 'user'|'script'`) — `OAuth2Auth` defaults to `'user'` (each person's consent grant is theirs alone), `HeaderAuth` defaults to `'script'` (header secrets are typically shared by whoever runs the script). `HeaderAuth` supports any number of static headers on one connection (e.g. both `X-Api-Key` and `X-Client-Id`) — each header has its own stable id (not array position, so renaming/reordering can't misattribute an existing secret) and its own storage slot; `getHeaders()` merges all of them into one object. `secretSharing.js` provides the passphrase-based crypto primitives (`exportSecret`/`importSecret` — generic string-in/string-out) that `exportConnection`/`exportConfiguration` (see below) build on, so a whole connection or configuration - not just a bare secret - can travel as one encrypted blob. `OAuth2Auth` also has `isAuthorizedLocally()` alongside `hasAccess()` — a fast, network-free authorization _estimate_, reading the stored token's own expiry directly (`apps-script-oauth2`'s `Service_.getToken()` is a pure storage/cache read) rather than calling `hasAccess()`, which can trigger a real token-refresh network call when a token looks expired. Used for display-only status checks (the Connections tab's list) where a network round trip per connection would be a noticeable delay; anything that's about to actually use a connection should keep calling `hasAccess()`.
- **Export/import** (`exportConnection`/`importConnection` in `connections.js`, `exportQuery`/`importQuery` in `queries.js`, `exportConfiguration`/`importConfiguration` in `configExport.js`) — a full, immediately-working snapshot of one Connection, one Query, or every Connection plus every Query, passphrase-encrypted with the same primitives as above, for handing to a teammate (backup, clone, migration) rather than a sanitized/debugging copy. Real secrets travel with a Connection export: header values, and for OAuth2, `clientId`/`clientSecret` (the app registration - already stored unencrypted as part of the connection config, so it rides along with no extra step). **Deliberately excludes the OAuth2 token itself** - a personal consent grant, not a shared app credential; sharing it would let the recipient act as the original authorizer, so a recipient importing an OAuth2 connection still has to click Authorize themselves. A Query export is independent of its Connection - it doesn't bundle or validate `connectionId`, so it can be exported/imported before the connection it references exists locally; it just won't run successfully until one does (same as hand-editing a query to reference a connection id that isn't there yet). Every export is wrapped as `{kind, version, ...}` (`exportFormat.js`) so import can tell "is this actually the kind of thing I'm trying to import" before acting on it, with a clear error otherwise. Ids are preserved as-is on export/import - re-importing an updated copy of something already present overwrites it in place (matching `saveConnection`/`saveQuery`'s existing upsert-by-id behavior, unchanged for this) rather than duplicating it; import a fresh copy of the same blob as many times as you like. Supersedes the old header-only `shareConnectionSecret`/`importConnectionSecret`, which this replaces entirely.
- **Connections** (`src/server/connections/`, `src/server/connections.js`) — a persisted, user-configured **auth strategy only** (name + auth type + credentials), managed via the **Connections** tab of the **Configuration** sidebar (`src/sidebar/configuration.html`). Deliberately does **not** include an API endpoint URL — a single set of credentials (one OAuth2 registration, one API key) is often valid across multiple distinct endpoint URLs, so pinning one endpoint to a Connection would force duplicating the same auth config just to reach a second URL. The endpoint belongs to a Query instead, which references a Connection by id. `connectionStore.js` persists connection configs; `buildAuth.js` turns a config into a live auth strategy instance, keyed by the connection's own id so re-authorizing (OAuth2) or re-entering a secret (header) only ever has to happen once per connection, however many queries end up using it. A connection's `id` is a server-generated UUID the user never sees or types — `saveConnection()` mints one automatically for a new connection; the only user-facing identifier is its editable, not-necessarily-unique `name` (`getConnectionIdByName()` resolves one to the other for code that needs it, throwing on no match or an ambiguous duplicate name). The tab exposes each header/OAuth2 connection's `propertyStore` choice directly (defaulting to the same per-strategy defaults as above — labeled "Shared within file" / "Private to you" in the UI, since end users think in terms of the spreadsheet file, not Apps Script's `'script'`/`'user'` property-store vocabulary), a repeatable list of header rows for header connections (each with its own name + secret-value field, "blank = keep current" when editing, an "Add header" button), each connection's current status (secrets set? authorized?) in the list, and an **Export** button per connection (a full, immediately-usable copy including real secrets - see "Export/import" above) — its Authorize button turns into a Refresh button once a connection reports authorized, both on click and on sidebar reopen. The action bar's **Import** button is a standalone action, not tied to any particular row - the pasted blob carries its own id, which decides whether it creates a new connection or overwrites an existing one. The Queries tab has the same pattern: an **Export** button per query, and a standalone **Import** button in its own action bar. The sidebar's footer has matching **Export configuration...**/**Import configuration...** buttons for the whole setup (every Connection and Query) at once. The sidebar also always shows this script's OAuth2 callback URL at the bottom (`getOAuth2CallbackUri(scriptId)`, built from the _consuming_ project's own `ScriptApp.getScriptId()` - same scoping reasoning as `PropertiesService`, see below - with a Copy button), regardless of whether any OAuth2 connection is even being configured yet — most OAuth2 providers require registering a redirect URI _before_ they'll issue a client ID/secret, so the user needs this value before they've necessarily gotten as far as adding a connection at all.
- **Queries** (`src/server/queries/`, `src/server/queries.js`) — a persisted request against a Connection: endpoint URL, HTTP method, optional payload, a `responseFormat` (`'json'`, the default, or `'csv'` - see below), an optional `variables` array (`{name, value}` pairs) for a structured GraphQL variables editor - see below, an optional `responseRootPath` to navigate into the response before flattening, an `expandArraysAsColumns` flag - **on by default**, since tabular one-row-per-record output is this library's primary use case, not an opt-in extra - and optional `paginationPageInfoPath`/`paginationCursorVariable` for Relay-style pagination (all explained under `ImportJsonClient` below), ImportJSON's `query`/`options` params (comma-separated path filter + processing flags), and a destination named range. Managed via the **Queries** tab of the same **Configuration** sidebar (`src/sidebar/configuration.html`). That form has an "API style" selector (Simple/REST vs. GraphQL) that only controls which fields are shown - `responseRootPath`, the pagination fields, and the Variables editor are hidden under "Simple/REST" since they're rare/confusing for a plain REST call - it isn't a persisted field itself; editing an existing query infers the right selection from whether those fields already have values. This is deliberately unrelated to a Connection's auth type: a connection's auth strategy (none/header/OAuth2) and a query's request shape (REST vs. GraphQL) are orthogonal - a header-auth connection can back a GraphQL API just as easily as an OAuth2 one backs plain REST. When `variables` is non-empty, `payload` becomes just the GraphQL query text (not a full request-body envelope) - `buildJob.js` composes the standard `{query, variables}` GraphQL-over-HTTP body around it, coercing each variable's typed-in value (`10`, `true`, `null`, `{"a":1}` parse to their real type; anything else is used as plain text). Queries saved before this feature existed have no `variables` field, so `payload` is used exactly as-is (the full hand-typed envelope) - purely additive, no migration needed. Unlike "API style", **`responseFormat` is a real persisted field**, not a UI-only convenience - it decides which client class `buildJob.js` builds. Picking "CSV" in the form hides the entire JSON/ImportJSON section (API style, response root path, pagination, variables, expand-arrays, ImportJSON query/options) wholesale, since none of it applies to an already-flat CSV response; only Endpoint/Method/Payload/Destination stay relevant. `queryStore.js` mirrors `connectionStore.js` exactly (server-generated UUID ids, script-wide storage). `buildJob.js` turns a query config plus its resolved Connection into a job `ApiService` already knows how to run. The Destination field's raw text is resolved into an actual named range by `resolveQueryDestination()` (`src/server/queries/resolveDestination.js`) when the sidebar saves a query - see below.
- **`resolveQueryDestination`** (`src/server/queries/resolveDestination.js`) — turns the sidebar's "Destination named range" field into an actual named range when a query is saved, replacing the old flow (save first, then a separate `setQueryOrigin` call that could pop a bare "Use active cell?" modal). The typed value is read two ways: a single-cell address (A1 like `B7`/`$B$7`, or absolute R1C1 like `R7C2`, either optionally sheet-qualified with `Sheet2!`/`'Sheet Name'!`) creates a *new* named range at that exact cell, named after the query itself (`deriveRangeNameFromQueryName` sanitizes the query's own name into a legal named-range name - non-alphanumeric runs collapse to `_`, a leading digit gets a `_` prefix); anything that's already a legal named-range name instead uses whatever's currently selected in the sheet - if that's more than one cell, a Yes/No prompt confirms using the selection's top-left cell before proceeding, and declining leaves the query unsaved so the form stays open to adjust. A cell-address form always wins over the name interpretation for an ambiguous string like `A1`, matching Sheets' own rule that a named range can't be named something that looks like a cell reference. If the name resolved either way already belongs to a different, unrelated named range, the save is blocked with a clear error rather than silently repointing it. This whole resolution step - including the confirmation prompt - only runs when the destination text has actually changed since the query was last saved (`configuration.html` tracks the original value), so editing something unrelated (e.g. just the endpoint URL) never touches the named range or prompts about the current selection.
- **`ImportJsonClient`** (`src/server/api/ImportJsonClient.js`) — the client Queries use. Same shape as `ApiClient` (`request()`/`run(queryDef, variables)`), and delegates the actual flattening to the `ImportJSON` library (a declared Library dependency of this project - see `appsscript.json`), since ImportJSON's flattening engine (dynamic header discovery across rows, path-based inclusion filtering, configurable inheritance/truncation/title-casing) is meaningfully more capable than reimplementing response-shaping here. Does its own fetch/`JSON.parse` rather than calling `ImportJSON.ImportJSONAdvanced` (which owns that step internally), for two reasons: a query's `responseRootPath` can navigate into the parsed response - e.g. `data/mySessions/edges` - before ImportJSON ever sees it, unwrapping an envelope like GraphQL's `data`/query-name/pagination wrapping rather than flattening the whole raw response; and `expandArraysAsColumns` (default on - pass `false` per-query to opt out and get ImportJSON-native full-path headers instead) fully flattens each top-level record into a single-level plain object before handing it to ImportJSON, so every column name is already final - an ordinary nested field collapses to just its own leaf name regardless of depth (`slot.venue.name` becomes the column `name`, not `Slot Venue Name`), and an array field's elements become `field.#` columns for scalar elements or `parent.#.<leafName>` columns for object elements (recursing the same leaf-name-only rule inside each element, composing further if that element itself contains another array). This also solves a correctness problem, not just naming: ImportJSON's own walker starts a new row for _every_ array-of-objects it finds, at any depth, with no crossjoin - so a record with several array-valued sub-fields (e.g. a session with both GM signups and virtual tabletops) would otherwise produce one row per sub-array element stacked together rather than one row per record, with unrelated columns bleeding across via ImportJSON's inherit-from-row-above behavior. If two different fields would collide onto the same leaf name (e.g. an `event.name` and a `venue.name`), both get qualified by their immediate parent instead (`event.name`, `venue.name` as actual column names) rather than one silently clobbering the other - simplified back down to just the parent's own name (`gm.name` → `gm`) if that parent never has any property other than the one being qualified, anywhere in the whole dataset; a field sitting directly on a record always keeps the bare name over a colliding nested one. See `#flattenAll`'s doc comment for the full two-step algorithm. Supports [Relay Cursor Connections](https://relay.dev/graphql/connections.htm)-style pagination (the convention most GraphQL APIs already follow) via a query's optional `paginationPageInfoPath`/`paginationCursorVariable` - see `run()`'s doc comment. Every page's records are concatenated into one combined list before `expandArraysAsColumns` or ImportJSON ever see any of them, so naming/collision decisions are made from the whole dataset, not page-by-page. New queries default to ImportJSON's `rawHeaders` option too (skips its title-casing, since the column names computed above are already meant to be read directly) - also strips the leading `/` `rawHeaders` otherwise leaves on every header (a side effect of ImportJSON's own `rawHeaders` skipping its common-prefix-stripping step along with the title-casing it's actually meant to disable). Column order also comes from `#flattenAll`, not ImportJSON's own per-column-first-seen discovery: an array family's columns (`links.1.text`, `links.1.url`, `links.2.text`, `links.2.url`, ...) are grouped together at the position the family first appears, sorted by index then field, rather than a later element (e.g. a second "links" entry some records don't have) landing after unrelated columns just because it was only discovered on a later record.
- **`ApiClient`** (`src/server/api/ApiClient.js`) — the transport-agnostic fetch layer `ImportJsonClient` is modeled on. `request()` makes a single call; `run(queryDef, variables)` executes a caller-supplied query descriptor with pagination support. Not used by Queries directly (they use `ImportJsonClient`), but available for extending this library with something that needs raw pagination without ImportJSON's flattening.
- **`ImportCsvClient`** (`src/server/api/ImportCsvClient.js`) — the client a Query with `responseFormat: 'csv'` uses instead of `ImportJsonClient`, for APIs that hand back CSV directly (e.g. [Semantic MediaWiki](https://www.semantic-mediawiki.org/)'s `Special:Ask` with `format=csv`). Same `run(queryDef, variables)` shape and single-element-array-of-rows return convention as `ImportJsonClient`, so `buildJob.js`'s `transform: (pages) => pages[0]` unwraps either client's result identically - but deliberately much simpler, since CSV data is already flat/tabular: no root-path navigation, no array flattening, and (v1 scope) no built-in pagination - a source API's own `limit`/`offset` params, baked into the endpoint or payload, are the only lever for paging through more than one request's worth of data. Parses the response body with `parseCsv()` (`src/server/api/csv.js`), a small hand-written RFC4180-ish parser (quoted fields, embedded commas, `""`-escaped quotes, CRLF/LF normalization) rather than Apps Script's own `Utilities.parseCsv()` - its exact edge-case behavior isn't verifiable outside a real Apps Script runtime, and testing it would mean writing an equivalent parser inside a Jest stub anyway with no more confidence it matches reality, so this one is written once, used in both production and tests, and validated directly against a real Semantic MediaWiki CSV export (`test/fixtures/smw-ask.csv`). Assumes the first row is always a header row, and returns every cell as a string - CSV has no type information, unlike the JSON path, which preserves numbers/booleans/null from the source response.
- **`ApiService`** (`src/server/api_service.js`) — runs jobs (built from either client type) and writes results, keyed per job so multiple named ranges coexist cleanly. `setOrigin(name, range)`/`getOrigin(name)` manage the named-range mapping (prompting for the active cell if no range is given); `runJob`/`runJobs` execute one job or an array of them, showing the OAuth2 authorize sidebar instead of running if a job's connection isn't authorized yet, and (for `runJobs`) letting one job's failure not block the rest. After each successful write, `runJob` resizes the destination named range to match exactly what was written (`Utils.setDataRange`'s return value) - so `setDataRange` clears that full previous footprint before the _next_ run, rather than only clearing the incoming data's own size. Without this, a result smaller than the previous run (fewer rows, fewer columns) would leave stale cells behind past the new data's edge, easily mistaken for current data.
- **`createApiGasPump`** (`src/server/apiGasPump.js`) — the recommended integration point (see "Using this as a Library" below). A plain factory function, not a class, returning a plain object whose methods have your `PropertiesService`/`ScriptApp` values pre-bound - the individual functions above remain independently exported and usable, but this is what most consuming projects should actually call through.

This library ships no real API integrations — any real Warhorn/SMW/whatever-specific query or response logic belongs in a _consuming_ project, never here.

## Using this as a Library

Add this project to your own Apps Script project via **Resources → Libraries** (or the newer editor's **Services** panel), using this project's Script ID. Apps Script's simple triggers (`onOpen`) and menu-item callbacks only resolve plain top-level function names within the _calling_ project itself — they can't reference a library function directly — so your own bound script needs thin delegating wrappers.

Most of this library's functions need to know about your own project's `PropertiesService` stores and `ScriptApp.getScriptId()` — not this library's own (see the note below on why). Rather than obtaining and passing those on every single call, construct one `ApiGasPump.createApiGasPump(...)` instance and delegate every wrapper to a method on it:

```javascript
const pump = ApiGasPump.createApiGasPump(
  PropertiesService.getScriptProperties(),
  PropertiesService.getUserProperties(),
  ScriptApp.getScriptId()
);

function onOpen() { pump.onOpen(); }
function authCallback(request) { return pump.authCallback(request); }
function showConfigurationSidebar() { pump.showConfigurationSidebar(); }
function showStatusDialog() { pump.showStatusDialog(); }
function listConnections() { return pump.listConnections(); }
function saveConnection(config) { return pump.saveConnection(config); }
function deleteConnection(id) { return pump.deleteConnection(id); }
function getConnectionAuthorizationUrl(id) { return pump.getConnectionAuthorizationUrl(id); }
function exportConnection(id, passphrase) { return pump.exportConnection(id, passphrase); }
function importConnection(blob, passphrase) { return pump.importConnection(blob, passphrase); }
function setConnectionSecret(id, headerId, value) { return pump.setConnectionSecret(id, headerId, value); }
function getOAuth2CallbackUri() { return pump.getOAuth2CallbackUri(); }
function exportConfiguration(passphrase) { return pump.exportConfiguration(passphrase); }
function importConfiguration(blob, passphrase) { return pump.importConfiguration(blob, passphrase); }
function getConnectionIdByName(name) { return pump.getConnectionIdByName(name); }
function listQueries() { return pump.listQueries(); }
function listConnectionsForPicker() { return pump.listConnectionsForPicker(); }
function saveQuery(config) { return pump.saveQuery(config); }
function deleteQuery(id) { return pump.deleteQuery(id); }
function exportQuery(id, passphrase) { return pump.exportQuery(id, passphrase); }
function importQuery(blob, passphrase) { return pump.importQuery(blob, passphrase); }
function setQueryOrigin(id) { return pump.setQueryOrigin(id); }
function resolveQueryDestination(args) { return pump.resolveQueryDestination(args); }
function runQuery(id) { return pump.runQuery(id); }
function runAllQueries() { return pump.runAllQueries(); }
function refreshApiData() { return pump.refreshApiData(); }
function toggleConnection1() { return pump.toggleConnection1(); }
function toggleConnection2() { return pump.toggleConnection2(); }
function toggleConnection3() { return pump.toggleConnection3(); }
function toggleConnection4() { return pump.toggleConnection4(); }
function toggleConnection5() { return pump.toggleConnection5(); }
function refreshQuery1() { return pump.refreshQuery1(); }
function refreshQuery2() { return pump.refreshQuery2(); }
function refreshQuery3() { return pump.refreshQuery3(); }
function refreshQuery4() { return pump.refreshQuery4(); }
function refreshQuery5() { return pump.refreshQuery5(); }
```

(`ApiGasPump` here is whatever identifier you gave the library when adding it — substitute accordingly.) The `configuration.html` sidebar's client-side JS calls most of these via `google.script.run`, which — like triggers and menu items — only resolves plain top-level function names in the _calling_ project, so every one of them needs its own wrapper too, not just the ones you call directly. `getConnectionIdByName` isn't used by the sidebar — it's there for your own code (e.g. hand-written query wiring) to resolve a connection's opaque id from the name you gave it, without hardcoding or looking up the id by hand.

`onOpen()` builds a menu that lists your configured Connections and Queries individually (see "Using the ApiGasPump menu" below) — clicking one of those list entries needs its own dedicated wrapper too, since a menu item can only call a plain no-arg function, never one taking a real parameter. `toggleConnection1`-`toggleConnection5`/`refreshQuery1`-`refreshQuery5` are those slots (five each, matching how many the menu lists individually before falling back to a "More..." item) — wire up all ten even if you have fewer than five of either right now, since the menu shows however many you actually have.

**Breaking change if you're upgrading from before multi-header connections existed:** `setConnectionSecret` gained a `headerId` parameter (`(id, value)` → `(id, headerId, value)`) since a connection can now have more than one header. Update your wrapper to the three-argument form above.

**Breaking change if you're upgrading from before full connection/configuration export existed:** `shareConnectionSecret`/`importConnectionSecret` were removed entirely, replaced by `exportConnection`/`importConnection` (see "Export/import" above) - a strict superset (structure and secrets together, works for OAuth2 too, not just header connections). Remove the old wrappers and add the new ones (plus `exportConfiguration`/`importConfiguration`, both new) shown above.

**Why `createApiGasPump(...)` needs your own `PropertiesService`/`ScriptApp` values, not this library's:** Apps Script scopes `PropertiesService` (and `ScriptApp.getScriptId()`) to whichever project's own code makes the call — since this library is itself a separate Apps Script project, if it called `PropertiesService.getScriptProperties()` internally, it would read and write _its own_ properties, not yours, and every connection you configure would silently vanish into a store you can't see. `createApiGasPump` is a plain function (not a class) that bundles what you pass it into pre-bound methods — don't restructure your wrappers to skip constructing it and call the library's functions directly, since most of them require those values as explicit parameters and will misbehave (or throw) without them.

Your own project's manifest (`appsscript.json`) also needs its own explicit `oauthScopes` — Apps Script's automatic scope detection doesn't trace into library code, so without this the library's calls fail at runtime with `"You do not have permission to call ..."`, not at consent time:

```json
"oauthScopes": [
  "https://www.googleapis.com/auth/spreadsheets.currentonly",
  "https://www.googleapis.com/auth/script.container.ui",
  "https://www.googleapis.com/auth/script.external_request"
]
```

Once that's in place: reload the spreadsheet, open the **ApiGasPump** menu, run **Configuration...** to set up an endpoint's credentials on the Connections tab, then switch to the Queries tab to point a request at it and pick a destination named range. **Refresh API data** (menu item, or the sidebar's "Run"/"Run all" buttons) runs a query and writes its results into that named range.

**Configuration...** opens a single sidebar with two tabs: **Connections**, for configuring a reusable auth strategy (no auth, a static header like an API key, or OAuth2) independent of any particular request against it; and **Queries**, for a specific request (endpoint URL, method, payload, ImportJSON response-shaping options) against a chosen Connection, writing to a destination named range. This is the API-Connector-style split between _connections_ and _queries_ this project settled on. A connection's auth strategy is keyed by its own id, so authorizing an OAuth2 connection once (or setting a header secret once) is reused by every query that references that connection later, rather than re-authorizing per query.

### Using the ApiGasPump menu

The **ApiGasPump** menu also lists your Connections and Queries directly, up to 5 of each (a "More..." item opens Configuration if you have more than that) - built fresh every time the menu rebuilds, which only happens when the spreadsheet itself is opened or reloaded, not live while it stays open:

- **Connections** submenu - each connection listed by name. Clicking an OAuth2 connection toggles it - logs out if currently authorized, or opens a dialog with a consent link if not (a menu click can't open a new browser tab directly the way the sidebar's own JS can). Clicking a header-auth or no-auth connection does nothing - neither has a single "authorize" action to toggle.
- **Queries** submenu - each query listed by name. Clicking a query runs it, same as the sidebar's "Run" button.
- Neither submenu shows a status icon or "last refreshed" label next to the name - a menu can only be rebuilt when the spreadsheet is opened/reloaded (see above), so anything baked into these captions could go stale the moment you make a change, with no visual cue that it had. **Show status...** (below) is the actual answer for "what's the current status," not the submenus.
- The Configuration sidebar's Connections and Queries tabs *do* show a status icon/"last refreshed" label per entry (bottom-right corner of each box) - that's safe there because opening the sidebar is itself a fresh page load, not a cached menu caption.
- **Show status...** - only shown once at least one Connection or Query exists. Opens a small read-only modal listing every Connection's status icon (🟢/🔴 for OAuth2, 🔑 for header-auth, ⚪ for no-auth) and every Query's "last refreshed" label ("<1m", "5m", "3h", "2d", or "N/A"), computed fresh at the moment you click it - a real function call, not a pre-built caption, so it's never stale the way the submenus above would be.
- **Refresh all** - only shown once at least one Connection and one Query exist.
- **Configure...** - always shown; opens the full sidebar.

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

Runs the Jest suite. `test/gas-stubs.js` provides minimal mocks for the Google Apps Script globals used throughout (`UrlFetchApp`, `PropertiesService`, `SpreadsheetApp`, `HtmlService`, `OAuth2`, `ScriptApp`, `Logger`, `Utilities`, `ImportJSON` — `Utilities` is backed by Node's real `crypto`/`Buffer`, not a fake, so the crypto-dependent tests in `secretSharing.test.js` validate actual correctness rather than self-consistency with the code under test). `makeStores(stubs)` builds the `{user, script}` Properties objects most storage-touching functions require - see the `PropertiesService` gotcha in `AGENTS.md`.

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

Route them through a `functions/` directory copied verbatim into `dist/` (re-add a `{ src: 'functions/**/*.js', dest: '.', rename: { stripBase: true } }` target to `vite.config.js`'s `targets` array — removed when the last sample function was, since nothing used it), rather than through `src/index.js`'s normal bundle-and-wrap pipeline. Reason: Sheets' formula-helper tooltip reads a function's _real_ parameter names from its actual declaration (e.g. showing `CALCULATEDISCOUNT(price, percent)`), not just its JSDoc - the wrapper functions `vite-plugins/gas-expose.js` generates all share the generic signature `(...args)`, so a custom function routed through that pipeline would work correctly but show an uninformative signature in the formula helper. `ImportJSON.gs` (this project's former custom-function dependency, now [its own separate Library](https://forge.volfied.net/volfied/ImportJSON)) is a working example of unbundled, real-signature custom functions.

## License

MIT — see [LICENSE](LICENSE).

`ImportJSON` was originally bundled directly into this project (via the `apps-script-starter` template this was built on) but has since been extracted into its own repository under its real license (GPL-3.0), since compiling GPL-3.0 source directly into an MIT-declared build is a genuine compliance problem, not a style concern.

---

Built on [labnol/apps-script-starter](https://github.com/labnol/apps-script-starter) by [Amit Agarwal](https://www.labnol.org/about), substantially rewritten and repurposed as a generic API-access library.
