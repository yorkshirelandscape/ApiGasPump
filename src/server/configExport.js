import { exportSecret } from './api/auth/secretSharing.js';
import { applyConnectionSnapshot, withInlinedSecrets } from './connections.js';
import { listConnections as listConnectionConfigs } from './connections/connectionStore.js';
import { parseExportBlob, wrapExport } from './exportFormat.js';
import { listQueries, saveQuery } from './queries.js';

/**
 * Exports every connection and every query as one passphrase-protected
 * blob - each connection in the same secrets-inlined shape
 * exportConnection() uses, plus every query as stored, minus
 * lastRunAt (a derived/runtime field that's meaningless - and could be
 * misleading - in an exported copy, since it wouldn't reflect reality
 * in whatever environment the blob ends up imported into).
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {string} The exported blob.
 */
function exportConfiguration(passphrase, stores) {
  const connections = listConnectionConfigs(stores).map((connection) => withInlinedSecrets(connection, stores));
  const queries = listQueries(stores).map((query) => {
    const { lastRunAt, ...rest } = query;
    return rest;
  });
  return exportSecret(JSON.stringify(wrapExport('configuration', { connections, queries })), passphrase);
}

/**
 * Imports a blob produced by exportConfiguration(). Connections import
 * first (each via the same overwrite-or-create-by-id logic
 * importConnection() uses), then queries - since both sides preserve
 * their original ids on export/import, every query's connectionId is
 * already valid the moment its connection has been imported, with no
 * remapping needed.
 * @param {string} blob
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {{connections: number, queries: number}} Counts imported.
 */
function importConfiguration(blob, passphrase, stores) {
  const { connections, queries } = parseExportBlob(blob, passphrase, 'configuration');
  connections.forEach((connection) => applyConnectionSnapshot(connection, stores));
  queries.forEach((query) => saveQuery(query, stores));
  return { connections: connections.length, queries: queries.length };
}

export { exportConfiguration, importConfiguration };
