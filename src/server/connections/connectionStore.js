import { HeaderAuth } from '../api/auth/HeaderAuth.js';
import { OAuth2Auth } from '../api/auth/OAuth2Auth.js';

const STORAGE_KEY = 'ApiGasPump.connections';

// Read-time-only migration for connections saved before multi-header
// support existed (headerName: string) - synthesizes the equivalent
// headers array rather than rewriting stored data. Reuses the
// connection's own id as this single legacy header's id, which is
// what makes HeaderAuth's property-key scheme find its secret at the
// exact key it's always lived at (see HeaderAuth.js's #propertyKey) -
// no secret ever needs to move. Never persisted back; every load just
// re-derives this the same way, and any future save through
// connections.js's saveConnection naturally writes the real headers
// array going forward.
function migrateConnection(connection) {
  if (connection.authType === 'header' && !connection.headers && connection.headerName) {
    return { ...connection, headers: [{ id: connection.id, name: connection.headerName }] };
  }
  return connection;
}

// Config metadata (as opposed to secret values) always lives in the
// script-wide store, regardless of any individual connection's own
// propertyStore choice (that choice only applies to secrets) - every
// editor of a shared script should see the same set of connections.
function loadAll(stores) {
  const raw = stores.script.getProperty(STORAGE_KEY);
  const connections = raw ? JSON.parse(raw) : [];
  return connections.map(migrateConnection);
}

function saveAll(connections, stores) {
  stores.script.setProperty(STORAGE_KEY, JSON.stringify(connections));
}

/**
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 *   Must come from the consuming project's own PropertiesService calls -
 *   library code can't obtain these itself (see propertyStore.js).
 * @returns {Array<object>} All persisted connection configs.
 */
function listConnections(stores) {
  return loadAll(stores);
}

/**
 * Inserts or updates (by id) a connection config. A config without an
 * id is treated as new and assigned a fresh UUID - callers (the
 * sidebar) never mint ids themselves, so a connection's id is purely
 * an internal identifier a user should never need to see or type.
 * @param {object} config
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved config, with its id (existing or freshly
 *   generated).
 */
function saveConnection(config, stores) {
  const record = config.id ? config : { ...config, id: Utilities.getUuid() };
  const connections = loadAll(stores);
  const index = connections.findIndex((c) => c.id === record.id);
  if (index === -1) {
    connections.push(record);
  } else {
    connections[index] = record;
  }
  saveAll(connections, stores);
  return record;
}

/**
 * Deletes a connection config. If it was a header-auth connection, also
 * clears its stored secrets via HeaderAuth's own reset(); if oauth2,
 * clears both its stored client secret and its OAuth token/service
 * state - otherwise either would be orphaned in the property store with
 * no config left pointing at it.
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function deleteConnection(id, stores) {
  const connections = loadAll(stores);
  const target = connections.find((c) => c.id === id);
  saveAll(
    connections.filter((c) => c.id !== id),
    stores
  );

  if (target && target.authType === 'header') {
    new HeaderAuth(id, { headers: target.headers, propertyStore: target.propertyStore, stores }).reset();
  }
  if (target && target.authType === 'oauth2') {
    const auth = new OAuth2Auth(id, { ...target.oauth2, propertyStore: target.propertyStore, stores });
    auth.reset();
    auth.deleteClientSecret();
  }
}

export { deleteConnection, listConnections, saveConnection };
