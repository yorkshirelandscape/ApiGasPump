import { HeaderAuth } from '../api/auth/HeaderAuth.js';

const STORAGE_KEY = 'ApiGasPump.connections';

function loadAll() {
  const raw = PropertiesService.getScriptProperties().getProperty(STORAGE_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveAll(connections) {
  PropertiesService.getScriptProperties().setProperty(STORAGE_KEY, JSON.stringify(connections));
}

/**
 * @returns {Array<object>} All persisted connection configs.
 */
function listConnections() {
  return loadAll();
}

/**
 * Inserts or updates (by id) a connection config.
 * @param {object} config
 * @returns {object} The saved config.
 */
function saveConnection(config) {
  const connections = loadAll();
  const index = connections.findIndex((c) => c.id === config.id);
  if (index === -1) {
    connections.push(config);
  } else {
    connections[index] = config;
  }
  saveAll(connections);
  return config;
}

/**
 * Deletes a connection config. If it was a header-auth connection, also
 * clears its stored secret via HeaderAuth's own reset() - otherwise the
 * secret would be orphaned in the property store with no config left
 * pointing at it.
 * @param {string} id
 */
function deleteConnection(id) {
  const connections = loadAll();
  const target = connections.find((c) => c.id === id);
  saveAll(connections.filter((c) => c.id !== id));

  if (target && target.authType === 'header') {
    new HeaderAuth(id, { headerName: target.headerName, propertyStore: target.propertyStore }).reset();
  }
}

export { deleteConnection, listConnections, saveConnection };
