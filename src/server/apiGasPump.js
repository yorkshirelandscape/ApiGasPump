import { authCallback } from './api_service.js';
import { exportConfiguration, importConfiguration } from './configExport.js';
import {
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
} from './connections.js';
import { depositWrapperCode } from './depositWrapperCode.js';
import { generateWrapperCode } from './generateWrapperCode.js';
import {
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
} from './menu.js';
import {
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
} from './queries.js';

/**
 * Bundles this library's PropertiesService/ScriptApp dependencies into
 * one object, so your own wrapper functions don't need to obtain and
 * repeat them on every call. Call this once at the top of your script
 * and delegate every wrapper to a method on the result. See README.md,
 * "Using this as a Library," for the full pattern and why this is a
 * plain function rather than a class.
 * @param {GoogleAppsScript.Properties.Properties} scriptProperties Your own PropertiesService.getScriptProperties().
 * @param {GoogleAppsScript.Properties.Properties} userProperties Your own PropertiesService.getUserProperties().
 * @param {string} scriptId Your own ScriptApp.getScriptId().
 * @returns {object} One method per library function that needed those, pre-bound.
 */
function createApiGasPump(scriptProperties, userProperties, scriptId) {
  const stores = { script: scriptProperties, user: userProperties };

  const pump = {
    // Connections
    listConnections: () => listConnections(stores),
    saveConnection: (config) => saveConnection(config, stores),
    deleteConnection: (id) => deleteConnection(id, stores),
    getConnectionAuthorizationUrl: (id) => getConnectionAuthorizationUrl(id, stores),
    exportConnection: (id, passphrase) => exportConnection(id, passphrase, stores),
    importConnection: (blob, passphrase) => importConnection(blob, passphrase, stores),
    setConnectionSecret: (id, headerId, value) => setConnectionSecret(id, headerId, value, stores),
    setConnectionOAuth2Secret: (id, value) => setConnectionOAuth2Secret(id, value, stores),
    getConnectionIdByName: (name) => getConnectionIdByName(name, stores),
    getOAuth2CallbackUri: () => getOAuth2CallbackUri(scriptId),
    exportConfiguration: (passphrase) => exportConfiguration(passphrase, stores),
    importConfiguration: (blob, passphrase) => importConfiguration(blob, passphrase, stores),

    // Queries
    listQueries: () => listQueries(stores),
    saveQuery: (config) => saveQuery(config, stores),
    deleteQuery: (id) => deleteQuery(id, stores),
    setQueryOrigin: (id) => setQueryOrigin(id, stores),
    // No stores/scriptId needed - resolveQueryDestination only touches
    // SpreadsheetApp/Ui, so it's a direct passthrough (same as
    // showConfigurationSidebar below), not a bound wrapper.
    resolveQueryDestination,
    // Both pure, no GAS dependency at all - also direct passthroughs.
    // buildSpecialAskUrl takes the already-structured
    // {conditions, printouts, parameters} shape (still useful for a
    // caller that already has it); buildSpecialAskUrlFromQuery is what
    // the sidebar's "Preview URL" button and buildJob.js's smw-ask
    // branch actually use, parsing a free-text Ask query first.
    buildSpecialAskUrl,
    buildSpecialAskUrlFromQuery,
    runQuery: (id) => runQuery(id, stores, scriptId),
    runAllQueries: () => runAllQueries(stores, scriptId),
    listConnectionsForPicker: () => listConnectionsForPicker(stores),
    exportQuery: (id, passphrase) => exportQuery(id, passphrase, stores),
    importQuery: (blob, passphrase) => importQuery(blob, passphrase, stores),

    // Misc
    onOpen: () => onOpen(stores),
    showConfigurationSidebar,
    showStatusDialog: () => showStatusDialog(stores),
    refreshApiData: () => refreshApiData(stores, scriptId),
    authCallback: (request) => authCallback(request, stores),

    // Numbered menu-item handlers - see menu.js's own comment on why
    // these exist as individually-named slots instead of one function
    // taking a real parameter (menu items can't pass one).
    toggleConnection1: () => toggleConnection1(stores),
    toggleConnection2: () => toggleConnection2(stores),
    toggleConnection3: () => toggleConnection3(stores),
    toggleConnection4: () => toggleConnection4(stores),
    toggleConnection5: () => toggleConnection5(stores),
    refreshQuery1: () => refreshQuery1(stores, scriptId),
    refreshQuery2: () => refreshQuery2(stores, scriptId),
    refreshQuery3: () => refreshQuery3(stores, scriptId),
    refreshQuery4: () => refreshQuery4(stores, scriptId),
    refreshQuery5: () => refreshQuery5(stores, scriptId),
  };

  // Only possible once pump itself fully exists (this line has to come
  // after the object literal above, not inside it) - lets the
  // generator introspect the complete, real pump surface, including
  // this method itself. That means the very first Code.gs bootstrap a
  // consuming project ever hand-writes (just enough to open the
  // Configuration sidebar) is also the last one they ever need to
  // hand-write - every later regeneration, including after a library
  // upgrade adds new methods, can be triggered from that same
  // already-generated wrapper.
  pump.generateWrapperCode = () => generateWrapperCode(pump);
  // Same self-reference requirement as the line above (needs the
  // complete pump) - writes the generated snippet into a Sheet instead
  // of returning it, so it's reachable even before the sidebar is (see
  // depositWrapperCode.js's own doc comment for why).
  pump.depositWrapperCode = () => depositWrapperCode(generateWrapperCode(pump));

  return pump;
}

export { createApiGasPump };
