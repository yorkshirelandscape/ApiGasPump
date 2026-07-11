import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { buildAuth } from './connections/buildAuth.js';
import {
  deleteConnection,
  listConnections as listConnectionConfigs,
  saveConnection,
} from './connections/connectionStore.js';
import { Utils } from './utils.js';

const utils = new Utils();

function findConnection(id) {
  const connection = listConnectionConfigs().find((c) => c.id === id);
  if (!connection) {
    throw new Error(`No connection found with id "${id}".`);
  }
  return connection;
}

/**
 * @param {object} connection A connection config.
 * @returns {object} A small status summary for display - {} for a
 *   no-auth connection, {hasSecret} for header-auth, {authorized} for
 *   OAuth2. Never throws - a broken/unreachable OAuth2 service (or any
 *   other status-check failure) for one connection shouldn't take the
 *   whole list down with it; {error} is returned instead so the caller
 *   can still show every other connection.
 */
function computeStatus(connection) {
  try {
    if (connection.authType === 'header') {
      return { hasSecret: Boolean(buildAuth(connection).getValue()) };
    }
    if (connection.authType === 'oauth2') {
      return { authorized: buildAuth(connection).hasAccess() };
    }
    return {};
  } catch (e) {
    Logger.log(`connections: status check failed for "${connection.id}": ${e.message}`);
    return { error: e.message };
  }
}

/**
 * @returns {Array<object>} All persisted connection configs, each
 *   annotated with a `status` summary (see computeStatus).
 */
function listConnections() {
  return listConnectionConfigs().map((connection) => ({ ...connection, status: computeStatus(connection) }));
}

/**
 * Sets a header-auth connection's secret value directly. Kept separate
 * from saveConnection() so the plain secret value never has to pass
 * through - or get persisted as part of - the connection config blob,
 * consistent with how HeaderAuth already stores it apart from its own
 * non-secret settings.
 * @param {string} id
 * @param {string} value
 */
function setConnectionSecret(id, value) {
  const connection = findConnection(id);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  buildAuth(connection).setValue(value);
}

/**
 * Looks up a connection's id by its (user-editable, not-necessarily-
 * unique) name - for code that needs to reference a connection (e.g. a
 * future query definition) without hardcoding its opaque id.
 * @param {string} name
 * @returns {string} The matching connection's id.
 */
function getConnectionIdByName(name) {
  const matches = listConnectionConfigs().filter((c) => c.name === name);
  if (matches.length === 0) {
    throw new Error(`No connection found with name "${name}".`);
  }
  if (matches.length > 1) {
    throw new Error(
      `Multiple connections are named "${name}" (ids: ${matches.map((c) => c.id).join(', ')}) - rename one, or reference by id directly.`
    );
  }
  return matches[0].id;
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
 * The redirect/callback URL an OAuth2 provider needs registered against
 * a client ID before it'll issue one - most providers require this at
 * app-registration time, before the user even has credentials to enter
 * into a Connection's form. Deterministic from this script's own id, so
 * there's nothing for the user to compute or guess.
 * @returns {string}
 */
function getOAuth2CallbackUri() {
  return utils.getCallbackUri();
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
  getConnectionIdByName,
  getOAuth2CallbackUri,
  importConnectionSecret,
  listConnections,
  saveConnection,
  setConnectionSecret,
  shareConnectionSecret,
  showConnectionsSidebar,
};
