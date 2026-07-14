import { exportSecret } from './api/auth/secretSharing.js';
import { ApiService } from './api_service.js';
import { listConnections as listConnectionConfigs } from './connections/connectionStore.js';
import { parseExportBlob, wrapExport } from './exportFormat.js';
import { buildSpecialAskUrl, buildSpecialAskUrlFromQuery } from './queries/buildAskUrl.js';
import { buildJob } from './queries/buildJob.js';
import { deleteQuery, listQueries as listQueryConfigs, saveQuery } from './queries/queryStore.js';
import { resolveQueryDestination } from './queries/resolveDestination.js';

function findConnection(connectionId, stores) {
  const connection = listConnectionConfigs(stores).find((c) => c.id === connectionId);
  if (!connection) {
    throw new Error(`No connection found with id "${connectionId}".`);
  }
  return connection;
}

function findQuery(id, stores) {
  const query = listQueryConfigs(stores).find((q) => q.id === id);
  if (!query) {
    throw new Error(`No query found with id "${id}".`);
  }
  return query;
}

/**
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {Array<object>} All persisted query configs.
 */
function listQueries(stores) {
  return listQueryConfigs(stores);
}

/**
 * A minimal connection list for the sidebar's "Connection" picker -
 * just {id, name, authType}, not the fuller status-annotated shape
 * connections.js's own listConnections() returns (that status check
 * can be expensive/flaky for a dropdown that's just choosing an id).
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {Array<{id: string, name: string, authType: string}>}
 */
function listConnectionsForPicker(stores) {
  return listConnectionConfigs(stores).map(({ id, name, authType }) => ({ id, name, authType }));
}

/**
 * Sets a query's destination named range, prompting to use the active
 * cell if no range is given - same active-cell-prompt flow
 * ApiService.setOrigin already provides. Keyed by the query's own
 * destination *name* (not its id) - runJob looks up a job's origin by
 * job.destination, which buildJob sets to query.destination, so this
 * has to match that or the named range and the job's read of it will
 * silently point at two different keys.
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function setQueryOrigin(id, stores) {
  const query = findQuery(id, stores);
  ApiService.setOrigin(query.destination);
}

/**
 * Records that a query genuinely succeeded just now - used to compute
 * the menu's "last refreshed" labels (see menu.js). Deliberately not
 * called for a job that bailed out because its connection isn't
 * authorized yet (ApiService.runJob returns false, doesn't throw, for
 * that case) - "never refreshed" should stay accurate until a run
 * actually writes data, not just gets attempted.
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function recordQueryRun(id, stores) {
  const query = findQuery(id, stores);
  saveQuery({ ...query, lastRunAt: Date.now() }, stores);
}

/**
 * Runs a single query: builds its job from the persisted config and its
 * connection, then executes it via ApiService.runJob.
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @param {string} scriptId See ApiService.showSidebar's JSDoc for why
 *   this has to come from the caller.
 */
function runQuery(id, stores, scriptId) {
  const query = findQuery(id, stores);
  const connection = findConnection(query.connectionId, stores);
  const succeeded = ApiService.runJob(buildJob(query, connection, stores), scriptId);
  if (succeeded) {
    recordQueryRun(id, stores);
  }
}

/**
 * Runs every persisted query. One query's failure doesn't block the
 * others (see ApiService.runJobs).
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @param {string} scriptId
 * @returns {Array<{id: string, error: Error}>} Any queries that failed.
 */
function runAllQueries(stores, scriptId) {
  const jobs = listQueryConfigs(stores).map((query) =>
    buildJob(query, findConnection(query.connectionId, stores), stores)
  );
  return ApiService.runJobs(jobs, scriptId, (job, succeeded) => {
    if (succeeded) {
      recordQueryRun(job.id, stores);
    }
  });
}

/**
 * Exports a query as one passphrase-protected blob, independent of any
 * connection - the recipient's own Connection picker (or a matching
 * connectionId already present locally) resolves what it runs against
 * after import; nothing here validates or bundles the referenced
 * connection. lastRunAt is stripped (a derived/runtime field,
 * meaningless in an exported copy - configExport.js's
 * exportConfiguration does the same for every query it exports).
 * @param {string} id
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {string} The exported blob.
 */
function exportQuery(id, passphrase, stores) {
  const { lastRunAt, ...query } = findQuery(id, stores);
  return exportSecret(JSON.stringify(wrapExport('query', { query })), passphrase);
}

/**
 * Imports a blob produced by exportQuery(). Creates a new query, or
 * overwrites the existing one in place if its id matches (saveQuery's
 * own upsert-by-id behavior - the id is preserved on export
 * specifically so re-importing an updated copy of the same query
 * updates it rather than duplicating it - same design as
 * importConnection). Doesn't validate connectionId against what's
 * locally configured - a query pointing at a connection that doesn't
 * exist yet saves fine and just fails at run time (same as any query
 * hand-edited to reference a bad id); re-point it via the Connection
 * picker if needed.
 * @param {string} blob
 * @param {string} passphrase
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved query.
 */
function importQuery(blob, passphrase, stores) {
  const { query } = parseExportBlob(blob, passphrase, 'query');
  return saveQuery(query, stores);
}

export {
  buildSpecialAskUrl,
  buildSpecialAskUrlFromQuery,
  deleteQuery,
  exportQuery,
  importQuery,
  listConnectionsForPicker,
  listQueries,
  resolveQueryDestination,
  runAllQueries,
  runQuery,
  saveQuery,
  setQueryOrigin,
};
