# ApiGasPump

A generic, distributable Google Apps Script Library for authenticated API access from Google Sheets (OAuth2 + static-header auth), with pluggable job descriptors on top. See `README.md` for the full architecture, usage, and development workflow — this file is about conventions and gotchas specific to working in this codebase.

## Technologies

Google Apps Script (V8 runtime) · JavaScript ES6+ · Node.js · Vite (bundling only, no dev server) · Jest · ESLint · Prettier · clasp

## Key files

- `src/index.js` — the Vite entry point; whatever it exports becomes a global Apps Script function via `vite-plugins/gas-expose.js`.
- `src/server/api/` — the generic, endpoint-agnostic library surface (auth strategies, `ApiClient`, `secretSharing.js`).
- `src/server/api_service.js`, `src/server/menu.js` — the spreadsheet-facing orchestrator and demo/testbed menu wiring.
- `src/demo/jobs.js` — illustrative job examples against fabricated endpoints. **Never real API logic.**
- `vite-plugins/gas-expose.js` — generates the actual global functions Apps Script sees; also copies JSDoc onto them (see gotchas below).
- `test/gas-stubs.js` — GAS global mocks for every test file.
- `src/server/connections/`, `src/server/connections.js`, `src/sidebar/connections.html` — Connection management (auth only - name + auth type + credentials, deliberately no endpoint URL). See `PLAN.md` for the connections/queries split rationale, including why an endpoint URL belongs to a (not-yet-built) Query instead.

## Gotchas (read before touching related code)

- **This library ships no real API integrations, ever.** `src/demo/jobs.js` and the demo menu items use fabricated `example.com` endpoints on purpose — real Warhorn/SMW/whatever-specific query or response logic belongs in a *consuming* project, never here. This is a deliberate, repeatedly-confirmed design constraint, not an oversight to "fix."
- **Apps Script's automatic OAuth scope detection doesn't trace into library code.** A consuming project must explicitly declare `oauthScopes` in its own manifest, or library calls fail at runtime with `"You do not have permission to call ..."` instead of failing at consent time. This library's own `appsscript.json` scopes don't help consumers at all.
- **Simple triggers and menu-item callbacks only resolve plain top-level function names in the *calling* project.** A library's exported function can't be referenced directly as a trigger/menu handler (`Library.onOpen` doesn't work) — consuming projects need thin delegating wrapper functions. See `README.md`'s "Using this as a Library" section for the exact snippet.
- **`vite-plugins/gas-expose.js` generates the *only* global functions Apps Script actually sees** — the real implementations live inside a bundled IIFE and are never directly reachable. The plugin also copies each function's JSDoc onto its generated wrapper; if you're editing this plugin, see `vite-plugins/gas-expose.test.js` for the two real regressions already found here (regex metacharacters in function names, and comment-boundary detection when a plain non-JSDoc comment sits between an unrelated earlier JSDoc and the real declaration).
- **Apps Script's "Open in new tab" library documentation viewer does not render Markdown, HTML, or even preserve blank lines** — confirmed empirically, contrary to some third-party reports (which likely cover a different Apps Script surface). It strips comment decoration and joins everything into one flowed block of text. Keep JSDoc descriptions short, plain prose; put anything richer (code snippets, lists) in `README.md`, which *does* render properly on the git host.
- **The deployed bundle is deliberately not minified.** It's viewed directly in the Apps Script online editor and Stackdriver logs, with no source-map support — minifying only hurts debuggability here, with no real benefit (no network download to shrink, nowhere near Apps Script's size quota).
- **`npm run deploy` needs `clasp push --force`.** `clasp push` silently no-ops ("Skipping push.") when the manifest changed and it can't prompt for confirmation non-interactively.
- **`ImportJSON` is GPL-3.0 and lives in its own separate repo** (`forge.volfied.net/volfied/ImportJSON`), not vendored here. This project is MIT-licensed — never copy GPL-licensed source back into this repo; that's exactly the compliance problem it was extracted to fix. If a job scaffold needs JSON-flattening, delegate to the `ImportJSON` Library as a dependency, don't reimplement or re-vendor its logic.
- **A future custom Sheets function should not go through `src/index.js`'s normal bundle-and-wrap pipeline.** Sheets' formula-helper tooltip reads a function's *real* parameter names from its actual declaration; the generated wrappers all share the generic signature `(...args)`. Route custom functions through an unbundled `functions/` directory instead (see `README.md`'s "Adding a custom Sheets function" section) — `ImportJSON.gs` is a working example of the unbundled approach.
- **Credential storage is a deliberate, configurable choice (`propertyStore: 'user'|'script'`), not an oversight.** No in-script storage location defends against a malicious script editor — that's an inherent Apps Script platform boundary. `UserProperties`' real value is not showing in the Project Settings UI to other editors, reducing casual exposure. Don't "simplify" this back to a single hardcoded store.
- **`HtmlService.createHtmlOutputFromFile()`/`createTemplateFromFile()` called from *library* code resolves against the library's own bound `.html` files, not the consuming project's** — confirmed 2026-07-11 against a real deployed library + consuming project (`showConnectionsSidebar()` opens correctly). Safe to rely on for future sidebar/dialog work.
- **New sidebar HTML files need a `viteStaticCopy` target with `rename: { stripBase: true }`** (see `vite.config.js`) — a plain string `rename` value does *not* flatten the path; `vite-plugin-static-copy` always preserves source directory structure unless `stripBase` is set, so `src/sidebar/foo.html` would land at `dist/src/sidebar/foo.html` (wrong — `HtmlService` needs it at `dist/foo.html`) without it.
- **Every `google.script.run` call in a sidebar needs a `.withFailureHandler()`, no exceptions.** Without one, a server-side throw fails completely silently — no error, no visible effect, nothing in the UI at all. This caused two real, confusing-to-diagnose bugs in `connections.html` (a field that just never populated, and a list that appeared to lose data on refresh) before every call got one. `connections.html` has a `#globalError` banner (`showGlobalError()`) for calls with no more specific place to show an error — reuse it rather than inventing a new pattern.

## Conventions

- **Tests live in `test/`**, not co-located with source — this differs from the upstream `apps-script-starter` template's own convention (which co-locates `*.test.js` next to the file it tests). Match the `test/` convention already established here.
- **Commit messages**: imperative subject line, a body explaining *why* (not just what), and a `Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>` trailer when an agent contributed.
- **Coding style**: Prettier + ESLint (`.prettierrc`, `eslint.config.js`). No comments explaining *what* code does; comments only for non-obvious *why*.
