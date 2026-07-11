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
 * Inserts or updates (by id) a connection config. A config without an
 * id is treated as new and assigned a fresh UUID - callers (the
 * sidebar) never mint ids themselves, so a connection's id is purely
 * an internal identifier a user should never need to see or type.
 * @param {object} config
 * @returns {object} The saved config, with its id (existing or freshly
 *   generated).
 */
function saveConnection(config) {
  const record = config.id ? config : { ...config, id: Utilities.getUuid() };
  const connections = loadAll();
  const index = connections.findIndex((c) => c.id === record.id);
  if (index === -1) {
    connections.push(record);
  } else {
    connections[index] = record;
  }
  saveAll(connections);
  return record;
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
