import { ImportJsonClient } from '../api/ImportJsonClient.js';
import { buildAuth } from '../connections/buildAuth.js';

/**
 * Turns a persisted query config plus its resolved connection into a
 * live job object ApiService.runJob/runJobs already knows how to run.
 * @param {{id: string, connectionId: string, endpoint: string, method?: string, payload?: string, importJsonQuery?: string, importJsonOptions?: string[], responseRootPath?: string, expandArraysAsColumns?: boolean, paginationPageInfoPath?: string, paginationCursorVariable?: string, destination: string}} query
 * @param {object} connection The connection config query.connectionId refers to.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {{id: string, name: string, client: ImportJsonClient, queryDef: object, transform: Function, destination: string}}
 */
function buildJob(query, connection, stores) {
  const auth = buildAuth(connection, stores);
  const client = new ImportJsonClient({ id: query.id, baseEndpoint: query.endpoint, auth });

  return {
    id: query.id,
    name: query.name,
    client,
    queryDef: {
      id: query.id,
      method: query.method || 'GET',
      buildRequest: () => ({
        body: query.payload || null,
        query: query.importJsonQuery || '/',
        options: (query.importJsonOptions || []).join(','),
        rootPath: query.responseRootPath || '',
        // Default on - tabular, one-row-per-record output is this
        // library's primary use case. query.expandArraysAsColumns is
        // undefined for both brand-new queries and any query saved
        // before this option existed, so both cases pick up the
        // default; only an explicit false opts out.
        expandArrays: query.expandArraysAsColumns !== false,
        paginationPageInfoPath: query.paginationPageInfoPath || '',
        paginationCursorVariable: query.paginationCursorVariable || '',
      }),
    },
    // ImportJsonClient.run() already loops through every page itself
    // (see its own doc comment) and returns one combined, already-
    // flattened table wrapped in a single-element array - nothing left
    // for a job's transform to do but unwrap it.
    transform: (pages) => pages[0],
    destination: query.destination,
  };
}

export { buildJob };
