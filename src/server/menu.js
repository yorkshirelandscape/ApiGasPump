import { getDemoJobs } from '../demo/jobs.js';
import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { ApiService } from './api_service.js';

// Demo/testbed only: this menu and the job list it runs against are
// illustrative wiring for this library, not real API integrations. A
// consuming project defines and owns its own jobs and menu.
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
 * Guided setup for the demo jobs: walks through the OAuth2 client
 * credentials, the header-auth secret, and the two destination named
 * ranges, in one pass. Every step is skippable (cancel or leave blank)
 * and safe to re-run - it only touches what you actually enter, and
 * ApiService.setOrigin() no-ops on a named range that already exists.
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
