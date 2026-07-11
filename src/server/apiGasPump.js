import { authCallback } from './api_service.js';
import {
  deleteConnection,
  getConnectionAuthorizationUrl,
  getConnectionIdByName,
  getOAuth2CallbackUri,
  importConnectionSecret,
  listConnections,
  saveConnection,
  setConnectionSecret,
  shareConnectionSecret,
  showConnectionsSidebar,
} from './connections.js';
import { onOpen, refreshApiData } from './menu.js';
import {
  deleteQuery,
  listConnectionsForPicker,
  listQueries,
  runAllQueries,
  runQuery,
  saveQuery,
  setQueryOrigin,
  showQueriesSidebar,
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

  return {
    // Connections
    listConnections: () => listConnections(stores),
    saveConnection: (config) => saveConnection(config, stores),
    deleteConnection: (id) => deleteConnection(id, stores),
    getConnectionAuthorizationUrl: (id) => getConnectionAuthorizationUrl(id, stores),
    shareConnectionSecret: (id, passphrase) => shareConnectionSecret(id, passphrase, stores),
    importConnectionSecret: (id, blob, passphrase) => importConnectionSecret(id, blob, passphrase, stores),
    setConnectionSecret: (id, value) => setConnectionSecret(id, value, stores),
    getConnectionIdByName: (name) => getConnectionIdByName(name, stores),
    getOAuth2CallbackUri: () => getOAuth2CallbackUri(scriptId),
    showConnectionsSidebar,

    // Queries
    listQueries: () => listQueries(stores),
    saveQuery: (config) => saveQuery(config, stores),
    deleteQuery: (id) => deleteQuery(id, stores),
    setQueryOrigin: (id) => setQueryOrigin(id, stores),
    runQuery: (id) => runQuery(id, stores, scriptId),
    runAllQueries: () => runAllQueries(stores, scriptId),
    listConnectionsForPicker: () => listConnectionsForPicker(stores),
    showQueriesSidebar,

    // Misc
    onOpen,
    refreshApiData: () => refreshApiData(stores, scriptId),
    authCallback: (request) => authCallback(request, stores),
  };
}

export { createApiGasPump };
