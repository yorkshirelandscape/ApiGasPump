import { HeaderAuth } from './api/auth/HeaderAuth.js';
import { exportSecret, importSecret } from './api/auth/secretSharing.js';
import { buildAuth } from './connections/buildAuth.js';
import {
  deleteConnection,
  listConnections as listConnectionConfigs,
  saveConnection as saveConnectionConfig,
} from './connections/connectionStore.js';

// Assigns a stable id to any header lacking one (new rows added in the
// sidebar arrive as {name} only) and rejects blank/duplicate names -
// getHeaders()'s {[name]: value} merge would otherwise let one header
// silently clobber another with the same name.
function normalizeHeaders(headers) {
  const seen = new Set();
  return (headers || []).map((header) => {
    const name = (header.name || '').trim();
    if (!name) {
      throw new Error('Every header needs a name.');
    }
    if (seen.has(name)) {
      throw new Error(`Duplicate header name "${name}" - each header on a connection needs a unique name.`);
    }
    seen.add(name);
    return { id: header.id || Utilities.getUuid(), name };
  });
}

/**
 * @param {object} config A connection config.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved config, with its id (existing or freshly
 *   generated) and, for header-auth connections, each header's id
 *   (existing or freshly generated - see normalizeHeaders).
 */
function saveConnection(config, stores) {
  if (config.authType !== 'header') {
    return saveConnectionConfig(config, stores);
  }
  const headers = normalizeHeaders(config.headers);
  const previous = config.id ? listConnectionConfigs(stores).find((c) => c.id === config.id) : null;
  const keptIds = new Set(headers.map((header) => header.id));
  // A header dropped from the form during an edit (not a whole-
  // connection delete, which connectionStore.js's deleteConnection
  // already handles) would otherwise leave its secret orphaned in the
  // property store forever - nothing left pointing at it, but never
  // cleaned up either.
  const removedHeaders = ((previous && previous.headers) || []).filter((header) => !keptIds.has(header.id));
  const saved = saveConnectionConfig({ ...config, headers }, stores);
  if (removedHeaders.length > 0) {
    new HeaderAuth(saved.id, { headers: removedHeaders, propertyStore: saved.propertyStore, stores }).reset();
  }
  return saved;
}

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
 *   no-auth connection, {authorized} for OAuth2 (a fast, local-only
 *   estimate - see OAuth2Auth.isAuthorizedLocally, deliberately not the
 *   network-capable hasAccess(), since this runs once per OAuth2
 *   connection every time the list loads and a real refresh call per
 *   connection would be a noticeable delay), or {hasSecret, headers}
 *   for header-auth - hasSecret is true only if every configured header
 *   has a value (false for zero configured headers too - nothing
 *   configured isn't "secured"), and headers lists each one's own
 *   {id, name, hasSecret} for a more detailed display than one flag can
 *   give. Never throws - a broken/unreachable OAuth2 service (or any
 *   other status-check failure) for one connection shouldn't take the
 *   whole list down with it; {error} is returned instead so the caller
 *   can still show every other connection.
 */
function computeStatus(connection, stores) {
  try {
    if (connection.authType === 'header') {
      const auth = buildAuth(connection, stores);
      const headers = connection.headers.map((header) => ({
        id: header.id,
        name: header.name,
        hasSecret: Boolean(auth.getValue(header.id)),
      }));
      return { hasSecret: headers.length > 0 && headers.every((header) => header.hasSecret), headers };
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
 * Sets one header's secret value directly. Kept separate from
 * saveConnection() so the plain secret value never has to pass through
 * - or get persisted as part of - the connection config blob,
 * consistent with how HeaderAuth already stores it apart from its own
 * non-secret settings.
 * @param {string} id
 * @param {string} headerId
 * @param {string} value
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function setConnectionSecret(id, headerId, value, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  if (!connection.headers.some((header) => header.id === headerId)) {
    throw new Error(`Connection "${id}" has no header with id "${headerId}".`);
  }
  buildAuth(connection, stores).setValue(headerId, value);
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
 * Exports every one of a header-auth connection's currently-set header
 * values as one passphrase-protected blob, so they can be shared with a
 * teammate out-of-band (e.g. pasted into chat) without exposing them in
 * plaintext. All of a connection's headers move together, on the
 * assumption that they're necessarily-related secrets for the same
 * connection, rather than requiring a separate share per header. Tell
 * them the passphrase separately - never alongside the blob.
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
  const auth = buildAuth(connection, stores);
  const values = connection.headers.reduce((acc, header) => {
    const value = auth.getValue(header.id);
    return value ? { ...acc, [header.name]: value } : acc;
  }, {});
  if (Object.keys(values).length === 0) {
    throw new Error(`Connection "${id}" has no secrets set yet - nothing to share.`);
  }
  return exportSecret(JSON.stringify(values), passphrase);
}

/**
 * Imports a secret blob produced by shareConnectionSecret() and applies
 * each entry to the matching current header (by name). A header present
 * in the blob but no longer configured on this connection (renamed or
 * removed since the blob was exported) is skipped rather than failing
 * the whole import - the returned summary reports which names actually
 * landed and which didn't, so the caller can explain what happened
 * instead of a silent partial no-op.
 * @param {string} id
 * @param {string} blob
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {{imported: string[], skipped: string[]}} Header names applied
 *   vs. header names present in the blob but not found on this connection.
 */
function importConnectionSecret(id, blob, passphrase, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'header') {
    throw new Error(`Connection "${id}" is not a header-auth connection.`);
  }
  const decrypted = importSecret(blob, passphrase);
  let values;
  try {
    values = JSON.parse(decrypted);
  } catch (e) {
    throw new Error(
      `Connection "${id}": this secret was shared from an older version of ApiGasPump (before multiple headers per connection) - ask them to re-share it.`
    );
  }
  const auth = buildAuth(connection, stores);
  const imported = [];
  const skipped = [];
  Object.keys(values).forEach((name) => {
    const header = connection.headers.find((h) => h.name === name);
    if (header) {
      auth.setValue(header.id, values[name]);
      imported.push(name);
    } else {
      skipped.push(name);
    }
  });
  return { imported, skipped };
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
