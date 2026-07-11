import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { buildAuth } from './connections/buildAuth.js';
import { deleteConnection, listConnections, saveConnection } from './connections/connectionStore.js';

function findConnection(id) {
  const connection = listConnections().find((c) => c.id === id);
  if (!connection) {
    throw new Error(`No connection found with id "${id}".`);
  }
  return connection;
}

/**
 * @param {string} id
 * @returns {?string} The OAuth2 consent URL for this connection, or null
 *   if it's not an OAuth2 connection (or is already authorized).
 */
function getConnectionAuthorizationUrl(id) {
  return buildAuth(findConnection(id)).getAuthorizationUrl();
}

/**
 * Exports a header-auth connection's currently-configured secret as a
 * passphrase-protected blob, so it can be shared with a teammate
 * out-of-band (e.g. pasted into chat) without exposing it in plaintext.
 * Tell them the passphrase separately - never alongside the blob.
 * @param {string} id
 * @param {string} passphrase
 * @returns {string} The exported blob.
 */
function shareConnectionSecret(id, passphrase) {
  const connection = findConnection(id);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection - nothing to share.`);
  }
  const value = buildAuth(connection).getValue();
  if (!value) {
    throw new Error(`Connection "${id}" has no secret set yet - nothing to share.`);
  }
  return exportSecret(value, passphrase);
}

/**
 * Imports a secret blob produced by shareConnectionSecret() and stores
 * the decoded value as this header-auth connection's secret.
 * @param {string} id
 * @param {string} blob
 * @param {string} passphrase
 */
function importConnectionSecret(id, blob, passphrase) {
  const connection = findConnection(id);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  const value = importSecret(blob, passphrase);
  buildAuth(connection).setValue(value);
}

/**
 * Opens the connections management sidebar.
 */
function showConnectionsSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('connections').setTitle('Manage connections');
  SpreadsheetApp.getUi().showSidebar(html);
}

export {
  deleteConnection,
  getConnectionAuthorizationUrl,
  importConnectionSecret,
  listConnections,
  saveConnection,
  shareConnectionSecret,
  showConnectionsSidebar,
};
