const STORAGE_KEY = 'ApiGasPump.queries';

// Mirrors connectionStore.js: config lives in the script-wide store
// regardless of anything else, since every editor of a shared script
// should see the same set of queries.
function loadAll(stores) {
  const raw = stores.script.getProperty(STORAGE_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveAll(queries, stores) {
  stores.script.setProperty(STORAGE_KEY, JSON.stringify(queries));
}

/**
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {Array<object>} All persisted query configs.
 */
function listQueries(stores) {
  return loadAll(stores);
}

/**
 * Inserts or updates (by id) a query config. A config without an id is
 * treated as new and assigned a fresh UUID, same as connections - a
 * query's id is an internal identifier, not something a user types.
 * @param {object} config
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {object} The saved config, with its id.
 */
function saveQuery(config, stores) {
  const record = config.id ? config : { ...config, id: Utilities.getUuid() };
  const queries = loadAll(stores);
  const index = queries.findIndex((q) => q.id === record.id);
  if (index === -1) {
    queries.push(record);
  } else {
    queries[index] = record;
  }
  saveAll(queries, stores);
  return record;
}

/**
 * @param {string} id
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 */
function deleteQuery(id, stores) {
  saveAll(
    loadAll(stores).filter((q) => q.id !== id),
    stores
  );
}

export { deleteQuery, listQueries, saveQuery };
