import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { getDemoJobs } from '../demo/jobs.js';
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
      `<textarea readonly rows="4" style="width:100%" onclick="this.select()">${escaped}</textarea>`,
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
    ui.ButtonSet.OK_CANCEL,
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
    ui.ButtonSet.OK_CANCEL,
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

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ApiGasPump Demo')
    .addItem('Refresh API data', 'refreshApiData')
    .addSeparator()
    .addItem('Share secret...', 'shareSecretDemo')
    .addItem('Import secret...', 'importSecretDemo')
    .addToUi();
}

export { onOpen, refreshApiData, shareSecretDemo, importSecretDemo };
