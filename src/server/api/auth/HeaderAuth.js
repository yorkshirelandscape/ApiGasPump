import { resolvePropertyStore } from './propertyStore.js';

/**
 * Auth strategy for APIs that expect one or more fixed headers (e.g.
 * an API key and a client id) on every request, with no interactive
 * consent flow. Implements the common auth strategy interface:
 * getHeaders(), hasAccess(), getAuthorizationUrl(), reset().
 */
class HeaderAuth {
  /**
   * @param {string} id Unique identifier for this auth strategy instance
   *   (its owning connection's own id) - part of every header's stored
   *   property key.
   * @param {{ headers: Array<{id: string, name: string}>, propertyStore?: 'user'|'script', stores: {user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties} }} options
   *   headers lists this connection's configured headers - each with
   *   its own stable id (not array position, so reordering/renaming a
   *   header in the UI can never misattribute an existing secret) and
   *   its current name. Values aren't passed in here; call setValue()
   *   per header id once known. propertyStore defaults to 'script'
   *   since header secrets are typically shared by everyone who runs
   *   the script, not something each user has their own copy of - use
   *   'user' if each person should supply their own (e.g. via the
   *   secret-sharing import flow) instead. stores must be supplied by
   *   the caller (ultimately the consuming project's own
   *   PropertiesService.getUserProperties()/getScriptProperties()) -
   *   see propertyStore.js for why this can't be resolved internally.
   */
  constructor(id, { headers, propertyStore = 'script', stores } = {}) {
    this.id = id;
    this.headers = headers || [];
    this.propertyStore = propertyStore;
    this.stores = stores;
  }

  #properties() {
    return resolvePropertyStore(this.propertyStore, this.stores);
  }

  // A header whose own id equals the connection's id is the connection's
  // single legacy header (from before multi-header support existed) -
  // it keeps the exact pre-existing property key format so its secret
  // is found at the same property it's always lived at, no migration
  // needed. Any other header (added since) gets its own suffixed key.
  #propertyKey(headerId) {
    return headerId === this.id ? `HeaderAuth.${this.id}.value` : `HeaderAuth.${this.id}.${headerId}.value`;
  }

  /**
   * Stores one header's value (e.g. an API secret).
   * @param {string} headerId
   * @param {string} value
   */
  setValue(headerId, value) {
    this.#properties().setProperty(this.#propertyKey(headerId), value);
  }

  /**
   * @param {string} headerId
   * @returns {?string} The currently stored value for this header, or null if unset.
   */
  getValue(headerId) {
    return this.#properties().getProperty(this.#propertyKey(headerId));
  }

  getHeaders() {
    const missing = this.headers.filter((header) => !this.getValue(header.id));
    if (missing.length > 0) {
      throw new Error(`HeaderAuth(${this.id}): no value set for "${missing[0].name}". Call setValue(...) first.`);
    }
    return this.headers.reduce((acc, header) => ({ ...acc, [header.name]: this.getValue(header.id) }), {});
  }

  hasAccess() {
    return true;
  }

  getAuthorizationUrl() {
    return null;
  }

  reset() {
    this.headers.forEach((header) => this.#properties().deleteProperty(this.#propertyKey(header.id)));
  }
}

export { HeaderAuth };
