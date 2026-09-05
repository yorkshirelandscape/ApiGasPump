import { HeaderAuth } from './api/auth/HeaderAuth.js';
import { exportSecret } from './api/auth/secretSharing.js';
import { buildAuth } from './connections/buildAuth.js';
import {
  deleteConnection,
  listConnections as listConnectionConfigs,
  saveConnection as saveConnectionConfig,
} from './connections/connectionStore.js';
import { parseExportBlob, wrapExport } from './exportFormat.js';

/**
 * Builds a full, secrets-inlined snapshot of a connection - the config
 * as stored, plus each header's current value (header-auth) or the
 * current client secret (oauth2), both of which live apart from the
 * rest of the config (see HeaderAuth/OAuth2Auth's own doc comments for
 * why). Deliberately never touches the OAuth2 *token* itself - that's a
 * personal consent grant, not a shared app credential, and stays out
 * of every export (see exportConnection's own doc comment for why).
 * @param {object} connection A connection config (from findConnection,
 *   not the status-annotated listConnections()).
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object}
 */
function withInlinedSecrets(connection, stores) {
  if (connection.authType === 'header') {
    const auth = buildAuth(connection, stores);
    return {
      ...connection,
      headers: connection.headers.map((header) => ({ ...header, value: auth.getValue(header.id) })),
    };
  }
  if (connection.authType === 'oauth2') {
    const auth = buildAuth(connection, stores);
    return { ...connection, oauth2: { ...connection.oauth2, clientSecret: auth.getClientSecret() } };
  }
  return connection;
}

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
 * @param {object} config A connection config. A clientSecret inlined in
 *   config.oauth2 is always dropped before this gets persisted - never
 *   sent here in the first place by the sidebar (see configuration.html's
 *   saveConnectionClicked), but stripped defensively regardless of
 *   caller, the same way normalizeHeaders below drops any header value
 *   a caller might have included. Use setConnectionOAuth2Secret() to
 *   actually set it, once this call has returned a real connection id.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved config, with its id (existing or freshly
 *   generated) and, for header-auth connections, each header's id
 *   (existing or freshly generated - see normalizeHeaders).
 */
function saveConnection(config, stores) {
  if (config.authType === 'oauth2' && config.oauth2) {
    const { clientSecret, ...oauth2Meta } = config.oauth2;
    return saveConnectionConfig({ ...config, oauth2: oauth2Meta }, stores);
  }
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
 * Sets an oauth2 connection's client secret directly - the OAuth2Auth
 * equivalent of setConnectionSecret above, kept separate for the same
 * reason: the plain secret value never has to pass through - or get
 * persisted as part of - the connection config blob.
 * @param {string} id
 * @param {string} value
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function setConnectionOAuth2Secret(id, value, stores) {
  const connection = findConnection(id, stores);
  if (connection.authType !== 'oauth2') {
    throw new Error(`Connection "${id}" is not an OAuth2 connection.`);
  }
  buildAuth(connection, stores).setClientSecret(value);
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
 * Exports a connection as a complete, immediately-usable snapshot -
 * config plus every real secret it currently holds (header values, or
 * an OAuth2 client secret - see withInlinedSecrets) - as one
 * passphrase-protected blob, for handing to a teammate (backup,
 * clone, migration) rather than a sanitized/debugging copy. The id is
 * preserved as-is (see importConnection's doc comment for why).
 * Deliberately excludes the OAuth2 *token* itself - that's a personal
 * consent grant, not a shared app credential; sharing it would let the
 * recipient act as the original authorizer. A recipient importing an
 * OAuth2 connection gets working client credentials but still has to
 * click Authorize themselves. Tell them the passphrase separately -
 * never alongside the blob. Supersedes the old header-only
 * shareConnectionSecret, which this replaces entirely.
 * @param {string} id
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {string} The exported blob.
 */
function exportConnection(id, passphrase, stores) {
  const connection = withInlinedSecrets(findConnection(id, stores), stores);
  return exportSecret(JSON.stringify(wrapExport('connection', { connection })), passphrase);
}

/**
 * Saves a secrets-inlined connection snapshot (the shape
 * withInlinedSecrets/exportConnection produce) back into storage,
 * restoring header secret values along the way - the shared core of
 * importConnection (single-connection) and importConfiguration
 * (whole-configuration), factored out since both need exactly this
 * "given a decrypted snapshot, apply it" step, just with the blob
 * decryption happening at a different level.
 * @param {object} connection A snapshot from withInlinedSecrets.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved connection.
 */
function applyConnectionSnapshot(connection, stores) {
  const isHeader = connection.authType === 'header';
  const isOAuth2 = connection.authType === 'oauth2';
  const configToSave = isHeader
    ? { ...connection, headers: connection.headers.map(({ id: headerId, name }) => ({ id: headerId, name })) }
    : connection;
  // saveConnection() already strips oauth2.clientSecret defensively
  // (see its own doc comment), so configToSave doesn't need its own
  // oauth2 branch the way the header case above does.
  const saved = saveConnection(configToSave, stores);
  if (isHeader) {
    const auth = buildAuth(saved, stores);
    connection.headers.forEach((header) => auth.setValue(header.id, header.value));
  }
  if (isOAuth2) {
    buildAuth(saved, stores).setClientSecret(connection.oauth2.clientSecret);
  }
  return saved;
}

/**
 * Imports a blob produced by exportConnection(). Creates a new
 * connection, or overwrites the existing one in place if its id
 * matches (saveConnection's own upsert-by-id behavior - the id is
 * preserved on export specifically so re-importing an updated copy of
 * the same connection updates it rather than duplicating it).
 * @param {string} blob
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved connection.
 */
function importConnection(blob, passphrase, stores) {
  const { connection } = parseExportBlob(blob, passphrase, 'connection');
  return applyConnectionSnapshot(connection, stores);
}

export {
  applyConnectionSnapshot,
  deleteConnection,
  exportConnection,
  getConnectionAuthorizationUrl,
  getConnectionIdByName,
  getOAuth2CallbackUri,
  importConnection,
  listConnections,
  saveConnection,
  setConnectionOAuth2Secret,
  setConnectionSecret,
  toggleConnectionAuth,
  withInlinedSecrets,
};
