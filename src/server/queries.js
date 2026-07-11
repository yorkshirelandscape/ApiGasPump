import { ApiService } from './api_service.js';
import { listConnections as listConnectionConfigs } from './connections/connectionStore.js';
import { buildJob } from './queries/buildJob.js';
import { deleteQuery, listQueries as listQueryConfigs, saveQuery } from './queries/queryStore.js';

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
  ApiService.runJob(buildJob(query, connection, stores), scriptId);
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
  return ApiService.runJobs(jobs, scriptId);
}

/**
 * Opens the queries management sidebar.
 */
function showQueriesSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('queries').setTitle('Manage queries');
  SpreadsheetApp.getUi().showSidebar(html);
}

export {
  deleteQuery,
  listConnectionsForPicker,
  listQueries,
  runAllQueries,
  runQuery,
  saveQuery,
  setQueryOrigin,
  showQueriesSidebar,
};
