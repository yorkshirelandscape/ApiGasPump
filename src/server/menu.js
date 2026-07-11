import { getDemoJobs } from '../demo/jobs.js';
import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { ApiService } from './api_service.js';

// Demo/testbed only: this menu and the job list it runs against are
// illustrative wiring for this library, not real API integrations. A
// consuming project defines and owns its own jobs and menu.

/**
 * Runs the demo job list (a fabricated OAuth2 job and a fabricated
 * header-auth job against made-up endpoints) and writes each job's
 * results to its own named range. If a job's auth strategy hasn't
 * been authorized yet, shows its sidebar instead of running it.
 *
 * Run `init()` first to configure credentials and destination ranges.
 */
function refreshApiData() {
  ApiService.runJobs(getDemoJobs());
}

function getDemoHeaderJob() {
  return getDemoJobs().find((job) => job.id === 'demo-header-job');
}

function showCopyableText(title, text) {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = HtmlService.createHtmlOutput(
    '<p>Copy this and send it to your teammate. Share the passphrase separately (e.g. said aloud) - never alongside this blob.</p>' +
      `<textarea readonly rows="4" style="width:100%" onclick="this.select()">${escaped}</textarea>`
  )
    .setWidth(400)
    .setHeight(220);
  SpreadsheetApp.getUi().showModalDialog(html, title);
}

/**
 * Exports the demo header-auth job's currently-configured secret as a
 * passphrase-protected blob (shown in a copyable dialog), so it can be
 * shared with a teammate out-of-band (e.g. pasted into chat) without
 * exposing it in plaintext.
 *
 * Pair with `importSecretDemo()` on their end. Tell them the
 * passphrase separately - never alongside the blob.
 */
function shareSecretDemo() {
  const ui = SpreadsheetApp.getUi();
  const value = getDemoHeaderJob().client.auth.getValue();
  if (!value) {
    ui.alert('No secret is set for the demo header-auth job yet - nothing to share.');
    return;
  }

  const passphraseResponse = ui.prompt(
    'Share secret',
    "Choose a passphrase. Tell your teammate what it is separately (e.g. out loud) - don't send it alongside the exported blob.",
    ui.ButtonSet.OK_CANCEL
  );
  if (passphraseResponse.getSelectedButton() !== ui.Button.OK || !passphraseResponse.getResponseText()) {
    return;
  }

  const blob = exportSecret(value, passphraseResponse.getResponseText());
  showCopyableText('Share this secret', blob);
}

/**
 * Imports a secret blob produced by `shareSecretDemo()` (prompts for
 * the blob and the passphrase your teammate gave you separately), and
 * stores the decoded value as the demo header-auth job's secret. Shows
 * a friendly error if the passphrase is wrong or the blob is corrupted.
 */
function importSecretDemo() {
  const ui = SpreadsheetApp.getUi();

  const blobResponse = ui.prompt('Import secret', 'Paste the shared secret blob:', ui.ButtonSet.OK_CANCEL);
  if (blobResponse.getSelectedButton() !== ui.Button.OK || !blobResponse.getResponseText()) {
    return;
  }

  const passphraseResponse = ui.prompt(
    'Import secret',
    'Enter the passphrase your teammate gave you:',
    ui.ButtonSet.OK_CANCEL
  );
  if (passphraseResponse.getSelectedButton() !== ui.Button.OK || !passphraseResponse.getResponseText()) {
    return;
  }

  try {
    const value = importSecret(blobResponse.getResponseText(), passphraseResponse.getResponseText());
    getDemoHeaderJob().client.auth.setValue(value);
    ui.alert('Secret imported successfully.');
  } catch (e) {
    ui.alert(`Could not import secret: ${e.message}`);
  }
}

/**
 * Prompts for a value, returning null if the user cancels or leaves it
 * blank (treated the same way: skip this step, leave anything already
 * configured untouched).
 */
function promptForValue(ui, title, message) {
  const response = ui.prompt(title, message, ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() !== ui.Button.OK) {
    return null;
  }
  const text = response.getResponseText();
  return text ? text : null;
}

/**
 * START HERE. Guided setup for the demo jobs - walks through the
 * OAuth2 client credentials, the header-auth secret, and the two
 * destination named ranges, in one pass. Every step is skippable
 * (cancel or leave a prompt blank) and safe to re-run: it only
 * touches what you actually enter, and existing named ranges are left
 * alone.
 *
 * SETUP: this is an Apps Script Library. Apps Script's simple
 * triggers (`onOpen`) and menu-item callbacks only resolve plain
 * top-level function names within the calling project itself - they
 * can't reference a library function directly (e.g. `Library.onOpen`
 * doesn't work as a trigger/menu handler). So after adding this
 * library to your own bound script (Resources/Libraries, or the
 * newer editor's Services panel), paste these thin delegating
 * wrappers into your own project's code (substitute whatever
 * identifier you gave the library for `ApiGasPump` below):
 *
 * ```
 * function onOpen() { ApiGasPump.onOpen(); }
 * function init() { ApiGasPump.init(); }
 * function refreshApiData() { ApiGasPump.refreshApiData(); }
 * function shareSecretDemo() { ApiGasPump.shareSecretDemo(); }
 * function importSecretDemo() { ApiGasPump.importSecretDemo(); }
 * function authCallback(request) { return ApiGasPump.authCallback(request); }
 * ```
 *
 * Your own project's manifest (`appsscript.json`) also needs its own
 * explicit `oauthScopes` - Apps Script's automatic scope detection
 * doesn't trace into library code, so without this the library's
 * calls will fail at runtime with "You do not have permission to
 * call ...", not at consent time:
 *
 * ```
 * "oauthScopes": [
 *   "https://www.googleapis.com/auth/spreadsheets.currentonly",
 *   "https://www.googleapis.com/auth/script.container.ui",
 *   "https://www.googleapis.com/auth/script.external_request"
 * ]
 * ```
 *
 * Once that's pasted in: reload the spreadsheet, open the "ApiGasPump
 * Demo" menu, run "Guided setup..." (this function), then
 * "Refresh API data" to see it work end-to-end.
 *
 * Demo/testbed only, same as the rest of this menu: a consuming
 * project would write its own setup flow for its own real jobs.
 */
function init() {
  const ui = SpreadsheetApp.getUi();
  const scriptProperties = PropertiesService.getScriptProperties();

  ui.alert(
    'ApiGasPump setup',
    "This walks through configuring the demo jobs (fabricated example endpoints, not real APIs). Cancel or leave any prompt blank to skip that step - whatever's already configured is left alone.",
    ui.ButtonSet.OK
  );

  const clientId = promptForValue(ui, 'OAuth2 demo: client ID', 'Enter the demo OAuth2 client ID:');
  if (clientId) {
    scriptProperties.setProperty('DEMO_OAUTH2_CLIENT_ID', clientId);
  }

  const clientSecret = promptForValue(ui, 'OAuth2 demo: client secret', 'Enter the demo OAuth2 client secret:');
  if (clientSecret) {
    scriptProperties.setProperty('DEMO_OAUTH2_CLIENT_SECRET', clientSecret);
  }

  ApiService.setOrigin('DemoOAuth2Data');

  const headerValue = promptForValue(ui, 'Header-auth demo: API key', 'Enter the value for the X-Api-Key header:');
  if (headerValue) {
    getDemoHeaderJob().client.auth.setValue(headerValue);
  }

  ApiService.setOrigin('DemoHeaderData');

  ui.alert('Setup complete', 'Open the "ApiGasPump Demo" menu and try "Refresh API data" to test it.', ui.ButtonSet.OK);
}

/**
 * Builds the "ApiGasPump Demo" menu. See `init()`'s doc comment for
 * the full setup instructions - this can't fire automatically from a
 * spreadsheet open on its own, it needs a thin `onOpen()` wrapper in
 * your own bound script that calls this.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ApiGasPump Demo')
    .addItem('Guided setup...', 'init')
    .addItem('Refresh API data', 'refreshApiData')
    .addSeparator()
    .addItem('Share secret...', 'shareSecretDemo')
    .addItem('Import secret...', 'importSecretDemo')
    .addToUi();
}

export { importSecretDemo, init, onOpen, refreshApiData, shareSecretDemo };
