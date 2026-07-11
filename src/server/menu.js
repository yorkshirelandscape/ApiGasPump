import { showConnectionsSidebar } from './connections.js';
import { runAllQueries, showQueriesSidebar } from './queries.js';

/**
 * Builds the "ApiGasPump" menu. This can't fire automatically from a
 * spreadsheet open on its own, it needs a thin onOpen() wrapper in
 * your own bound script that calls this - see this library's README
 * for the full setup instructions.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ApiGasPump')
    .addItem('Manage connections...', 'showConnectionsSidebar')
    .addItem('Manage queries...', 'showQueriesSidebar')
    .addItem('Refresh API data', 'refreshApiData')
    .addToUi();
}

/**
 * Runs every configured query, writing each one's results to its own
 * destination named range. Equivalent to the Queries sidebar's "Run
 * all" button, exposed as a menu item for one-click use without
 * opening the sidebar.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @param {string} scriptId
 * @returns {Array<{id: string, error: Error}>} Any queries that failed.
 */
function refreshApiData(stores, scriptId) {
  return runAllQueries(stores, scriptId);
}

export { onOpen, refreshApiData, showConnectionsSidebar, showQueriesSidebar };
