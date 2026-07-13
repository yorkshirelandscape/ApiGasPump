import { listConnections, toggleConnectionAuth } from './connections.js';
import { listQueries, runAllQueries, runQuery } from './queries.js';
import { estimateWidth, padToWidth } from './textWidth.js';

// How many connections/queries the menu lists individually before
// falling back to a "More..." item that opens the full Configuration
// sidebar instead. Also the number of numbered toggleConnection#/
// refreshQuery# handlers that exist (see the bottom of this file) -
// menu items can only call a plain no-arg top-level function, so each
// individually-clickable list entry needs its own dedicated slot.
const MAX_MENU_ITEMS = 5;

/**
 * Builds the "ApiGasPump" menu. This can't fire automatically from a
 * spreadsheet open on its own, it needs a thin onOpen() wrapper in
 * your own bound script that calls this - see this library's README
 * for the full setup instructions.
 *
 * Lists each configured Connection (status as a leading emoji - 🟢/🔴
 * for OAuth2 depending on isAuthorizedLocally(), 🔑 for header-auth
 * regardless of whether a secret is actually valid, ⚪ for no-auth,
 * neither of the latter two ever changing on click) and each
 * configured Query (a leading "last refreshed" label - see
 * formatLastRun) as their own submenus, each only shown if at least
 * one exists. The icon/label goes before the name, not after -
 * Sheets menu items are plain unstyled text, so there's no way to
 * truly right-align a trailing label against the item's right edge;
 * putting it first at least keeps it in a consistent position. Each
 * submenu pads its icons/labels to a common estimated width (see
 * textWidth.js) so names still start at roughly the same spot even
 * though "N/A"/"<1m"/"3d" etc. aren't the same length.
 * "Refresh all" only shows if both exist (nothing to refresh
 * otherwise). A menu can only be rebuilt when onOpen() actually runs -
 * i.e. when the spreadsheet itself is opened/reloaded, not implicitly
 * whenever the user clicks the menu bar - so these labels reflect
 * reality as of the last reload, not live. "Show status..." is the
 * escape hatch for that: it opens a modal dialog computed fresh at
 * click time (a real function call, not a cached caption), rather
 * than rebuilding the menu itself in place - see showStatusDialog.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function onOpen(stores) {
  const ui = SpreadsheetApp.getUi();
  const menu = ui.createMenu('ApiGasPump');

  const connections = listConnections(stores);
  const queries = listQueries(stores);

  if (connections.length > 0) {
    menu.addSubMenu(buildConnectionsMenu(ui, connections));
  }
  if (queries.length > 0) {
    menu.addSubMenu(buildQueriesMenu(ui, queries));
  }
  if (connections.length > 0 || queries.length > 0) {
    menu.addItem('Show status...', 'showStatusDialog');
  }
  if (connections.length > 0 && queries.length > 0) {
    menu.addItem('Refresh all', 'refreshApiData');
  }
  menu.addItem('Configure...', 'showConfigurationSidebar');

  menu.addToUi();
}

function buildConnectionsMenu(ui, connections) {
  const sub = ui.createMenu('Connections');
  const shown = connections.slice(0, MAX_MENU_ITEMS);
  const icons = shown.map(connectionStatusIcon);
  const prefixWidth = Math.max(...icons.map(estimateWidth));
  shown.forEach((connection, index) => {
    const icon = padToWidth(icons[index], prefixWidth);
    sub.addItem(`${icon}  ${connection.name}`, `toggleConnection${index + 1}`);
  });
  if (connections.length > MAX_MENU_ITEMS) {
    sub.addItem('More...', 'showConfigurationSidebar');
  }
  return sub;
}

function connectionStatusIcon(connection) {
  if (connection.authType === 'oauth2') {
    return connection.status.authorized ? '🟢' : '🔴';
  }
  if (connection.authType === 'header') {
    return '🔑';
  }
  return '⚪';
}

function buildQueriesMenu(ui, queries) {
  const sub = ui.createMenu('Queries');
  const shown = queries.slice(0, MAX_MENU_ITEMS);
  const labels = shown.map((query) => formatLastRun(query.lastRunAt));
  const prefixWidth = Math.max(...labels.map(estimateWidth));
  shown.forEach((query, index) => {
    const label = padToWidth(labels[index], prefixWidth);
    sub.addItem(`${label}  ${query.name}`, `refreshQuery${index + 1}`);
  });
  if (queries.length > MAX_MENU_ITEMS) {
    sub.addItem('More...', 'showConfigurationSidebar');
  }
  return sub;
}

/**
 * Humanizes a query's lastRunAt (millis since epoch, set by
 * queries.js's recordQueryRun) into a short "how long ago" label -
 * computed fresh every time the menu builds, not maintained live
 * while the sheet stays open (a menu can only be rebuilt from
 * onOpen() - see this file's own doc comment).
 * @param {?number} lastRunAt
 * @returns {string}
 */
function formatLastRun(lastRunAt) {
  if (!lastRunAt) {
    return 'N/A';
  }
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - lastRunAt) / 1000));
  if (elapsedSeconds < 60) {
    return '<1m';
  }
  const minutes = Math.floor(elapsedSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

/**
 * Opens a modal dialog listing every configured Connection's status
 * and every configured Query's "last refreshed" label, computed fresh
 * at click time - unlike the menu's own icons/labels (see onOpen's doc
 * comment), this is a real function call triggered by opening the
 * dialog, so it's never stale. Connection status still uses
 * isAuthorizedLocally() rather than a real hasAccess() network check,
 * same as the menu/sidebar list views - showing several connections at
 * once shouldn't cost a network round trip per connection.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function showStatusDialog(stores) {
  const html = buildStatusHtml(listConnections(stores), listQueries(stores));
  const output = HtmlService.createHtmlOutput(html).setWidth(340).setHeight(400);
  SpreadsheetApp.getUi().showModalDialog(output, 'ApiGasPump Status');
}

function buildStatusHtml(connections, queries) {
  const style =
    '<style>' +
    'body{font-family:Arial,sans-serif;font-size:13px;margin:4px 8px}' +
    'h3{margin:12px 0 4px}' +
    'table{border-collapse:collapse;width:100%}' +
    'td,th{padding:3px 6px;text-align:left}' +
    'th{border-bottom:1px solid #ccc;font-size:12px;color:#666}' +
    '.empty{color:#666;font-style:italic}' +
    '</style>';
  return `${style}<h3>Connections</h3>${statusTable(
    connections,
    'No connections configured.',
    connectionStatusIcon
  )}<h3>Queries</h3>${statusTable(queries, 'No queries configured.', (query) => formatLastRun(query.lastRunAt))}`;
}

function statusTable(items, emptyMessage, statusFor) {
  if (items.length === 0) {
    return `<p class="empty">${escapeHtml(emptyMessage)}</p>`;
  }
  const rows = items.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${statusFor(item)}</td></tr>`).join('');
  return `<table>${rows}</table>`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Opens the Configuration sidebar (Connections and Queries, as tabs).
 */
function showConfigurationSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('configuration').setTitle('ApiGasPump');
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Runs every configured query, writing each one's results to its own
 * destination named range. Equivalent to the Queries tab's "Run all"
 * button, exposed as a menu item for one-click use without opening
 * the sidebar.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @param {string} scriptId
 * @returns {Array<{id: string, error: Error}>} Any queries that failed.
 */
function refreshApiData(stores, scriptId) {
  return runAllQueries(stores, scriptId);
}

/**
 * Toggles the (0-based) index-th connection's authorization state -
 * see connections.js's toggleConnectionAuth doc comment for what
 * "toggle" actually does per auth type. Re-fetches the connection list
 * itself, in the same order the menu was built in (listConnections()
 * has no random ordering), since a menu click can't carry the id it
 * needs along with it - only a plain no-arg function name.
 * @param {number} index
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function toggleConnectionAt(index, stores) {
  const connection = listConnections(stores)[index];
  if (connection) {
    toggleConnectionAuth(connection.id, stores);
  }
}

/**
 * Refreshes the (0-based) index-th query - see toggleConnectionAt's
 * doc comment for why this re-fetches by position rather than taking
 * an id directly.
 * @param {number} index
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @param {string} scriptId
 */
function refreshQueryAt(index, stores, scriptId) {
  const query = listQueries(stores)[index];
  if (query) {
    runQuery(query.id, stores, scriptId);
  }
}

// Menu items can only call a plain no-arg top-level function - these
// exist as individually-named slots (rather than one function taking
// a real parameter) purely to satisfy that constraint. See
// toggleConnectionAt/refreshQueryAt for the actual behavior; see
// apiGasPump.js for how these get bound to stores/scriptId, and the
// README for the consuming-project wrapper functions each of these
// needs (same requirement as every other menu-callable function here).
function toggleConnection1(stores) {
  return toggleConnectionAt(0, stores);
}
function toggleConnection2(stores) {
  return toggleConnectionAt(1, stores);
}
function toggleConnection3(stores) {
  return toggleConnectionAt(2, stores);
}
function toggleConnection4(stores) {
  return toggleConnectionAt(3, stores);
}
function toggleConnection5(stores) {
  return toggleConnectionAt(4, stores);
}

function refreshQuery1(stores, scriptId) {
  return refreshQueryAt(0, stores, scriptId);
}
function refreshQuery2(stores, scriptId) {
  return refreshQueryAt(1, stores, scriptId);
}
function refreshQuery3(stores, scriptId) {
  return refreshQueryAt(2, stores, scriptId);
}
function refreshQuery4(stores, scriptId) {
  return refreshQueryAt(3, stores, scriptId);
}
function refreshQuery5(stores, scriptId) {
  return refreshQueryAt(4, stores, scriptId);
}

export {
  MAX_MENU_ITEMS,
  onOpen,
  refreshApiData,
  refreshQuery1,
  refreshQuery2,
  refreshQuery3,
  refreshQuery4,
  refreshQuery5,
  showConfigurationSidebar,
  showStatusDialog,
  toggleConnection1,
  toggleConnection2,
  toggleConnection3,
  toggleConnection4,
  toggleConnection5,
};
