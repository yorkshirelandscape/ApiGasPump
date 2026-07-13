import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { buildAuth } from './connections/buildAuth.js';
import {
  deleteConnection,
  listConnections as listConnectionConfigs,
  saveConnection,
} from './connections/connectionStore.js';

function findConnection(id, stores) {
  const connection = listConnectionConfigs(stores).find((c) => c.id === id);
  if (!connection) {
    throw new Error(`No connection found with id "${id}".`);
  }
  return connection;
}

/**
 * @param {object} connection A connection config.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} A small status summary for display - {} for a
 *   no-auth connection, {hasSecret} for header-auth, {authorized} for
 *   OAuth2 (a fast, local-only estimate - see OAuth2Auth.isAuthorizedLocally,
 *   deliberately not the network-capable hasAccess(), since this runs
 *   once per OAuth2 connection every time the list loads and a real
 *   refresh call per connection would be a noticeable delay). Never
 *   throws - a broken/unreachable OAuth2 service (or any other
 *   status-check failure) for one connection shouldn't take the whole
 *   list down with it; {error} is returned instead so the caller can
 *   still show every other connection.
 */
function computeStatus(connection, stores) {
  try {
    if (connection.authType === 'header') {
      return { hasSecret: Boolean(buildAuth(connection, stores).getValue()) };
    }
    if (connection.authType === 'oauth2') {
      return { authorized: buildAuth(connection, stores).isAuthorizedLocally() };
    }
    return {};
  } catch (e) {
    Logger.log(`connections: status check failed for "${connection.id}": ${e.message}`);
    return { error: e.message };
  }
}

/**
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 *   Must come from the consuming project's own PropertiesService calls -
 *   library code can't obtain these itself (see propertyStore.js).
 * @returns {Array<object>} All persisted connection configs, each
 *   annotated with a `status` summary (see computeStatus).
 */
function listConnections(stores) {
  return listConnectionConfigs(stores).map((connection) => ({
    ...connection,
    status: computeStatus(connection, stores),
  }));
}

/**
 * Sets a header-auth connection's secret value directly. Kept separate
 * from saveConnection() so the plain secret value never has to pass
 * through - or get persisted as part of - the connection config blob,
 * consistent with how HeaderAuth already stores it apart from its own
 * non-secret settings.
 * @param {string} id
 * @param {string} value
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function setConnectionSecret(id, value, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  buildAuth(connection, stores).setValue(value);
}

/**
 * Looks up a connection's id by its (user-editable, not-necessarily-
 * unique) name - for code that needs to reference a connection (e.g. a
 * future query definition) without hardcoding its opaque id.
 * @param {string} name
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {string} The matching connection's id.
 */
function getConnectionIdByName(name, stores) {
  const matches = listConnectionConfigs(stores).filter((c) => c.name === name);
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
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {?string} The OAuth2 consent URL for this connection, or null
 *   if it's not an OAuth2 connection (or is already authorized).
 */
function getConnectionAuthorizationUrl(id, stores) {
  return buildAuth(findConnection(id, stores), stores).getAuthorizationUrl();
}

/**
 * Toggles an OAuth2 connection's authorization state when clicked from
 * the ApiGasPump menu - logs out if currently authorized (clearing the
 * stored token), or shows a dialog with a consent link if not (a menu
 * click can't open a new browser tab directly the way the sidebar's own
 * JS can). Uses the real hasAccess() here, not isAuthorizedLocally() -
 * this is a deliberate one-off action with real consequences (logging
 * out a still-valid connection, or showing a redundant authorize link),
 * so it's worth the occasional network call that a passive status
 * display isn't. A no-op for header/no-auth connections - neither has a
 * single "authorize" action to toggle.
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function toggleConnectionAuth(id, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'oauth2') {
    return;
  }
  const auth = buildAuth(connection, stores);
  if (auth.hasAccess()) {
    auth.reset();
    SpreadsheetApp.getActiveSpreadsheet().toast(`Logged out of "${connection.name}".`, 'ApiGasPump');
    return;
  }
  const url = auth.getAuthorizationUrl();
  if (!url) {
    SpreadsheetApp.getActiveSpreadsheet().toast(`"${connection.name}" is already authorized.`, 'ApiGasPump');
    return;
  }
  const template = HtmlService.createTemplate(
    '<a href="<?= url ?>" target="_blank">Authorize "<?= name ?>"</a>. You can close this dialog once you\'re done.'
  );
  template.url = url;
  template.name = connection.name;
  SpreadsheetApp.getUi().showModalDialog(template.evaluate().setWidth(320).setHeight(80), 'Authorize connection');
}

/**
 * The redirect/callback URL an OAuth2 provider needs registered against
 * a client ID before it'll issue one - most providers require this at
 * app-registration time, before the user even has credentials to enter
 * into a Connection's form. Built from the caller's own script id
 * rather than calling ScriptApp.getScriptId() here - library code's
 * ScriptApp calls aren't reliably scoped to the consuming project (the
 * same class of issue as PropertiesService - see propertyStore.js).
 * @param {string} scriptId The consuming project's own ScriptApp.getScriptId().
 * @returns {string}
 */
function getOAuth2CallbackUri(scriptId) {
  return `https://script.google.com/macros/d/${scriptId}/usercallback`;
}

/**
 * Exports a header-auth connection's currently-configured secret as a
 * passphrase-protected blob, so it can be shared with a teammate
 * out-of-band (e.g. pasted into chat) without exposing it in plaintext.
 * Tell them the passphrase separately - never alongside the blob.
 * @param {string} id
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {string} The exported blob.
 */
function shareConnectionSecret(id, passphrase, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection - nothing to share.`);
  }
  const value = buildAuth(connection, stores).getValue();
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
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function importConnectionSecret(id, blob, passphrase, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  const value = importSecret(blob, passphrase);
  buildAuth(connection, stores).setValue(value);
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
  toggleConnectionAuth,
};
