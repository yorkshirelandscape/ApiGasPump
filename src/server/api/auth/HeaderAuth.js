import { resolvePropertyStore } from './propertyStore.js';

/**
 * Auth strategy for APIs that expect a fixed header (e.g. an API
 * key/secret) on every request, with no interactive consent flow.
 * Implements the common auth strategy interface: getHeaders(),
 * hasAccess(), getAuthorizationUrl(), reset().
 */
class HeaderAuth {
  /**
   * @param {string} id Unique identifier for this auth strategy instance;
   *   used to key the stored header value in the chosen property store.
   * @param {{ headerName: string, headerValue?: string, propertyStore?: 'user'|'script', stores: {user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties} }} options
   *   headerValue is optional at construction time; call setValue()
   *   separately if it isn't known yet. propertyStore defaults to
   *   'script' since a header secret is typically one value shared by
   *   everyone who runs the script, not something each user has their
   *   own copy of - use 'user' if each person should supply their own
   *   (e.g. via the secret-sharing import flow) instead. stores must be
   *   supplied by the caller (ultimately the consuming project's own
   *   PropertiesService.getUserProperties()/getScriptProperties()) -
   *   see propertyStore.js for why this can't be resolved internally.
   */
  constructor(id, { headerName, headerValue, propertyStore = 'script', stores } = {}) {
    this.id = id;
    this.headerName = headerName;
    this.propertyStore = propertyStore;
    this.stores = stores;
    if (headerValue !== undefined) {
      this.setValue(headerValue);
    }
  }

  #properties() {
    return resolvePropertyStore(this.propertyStore, this.stores);
  }

  #propertyKey() {
    return `HeaderAuth.${this.id}.value`;
  }

  /**
   * Stores the header value (e.g. an API secret).
   * @param {string} value
   */
  setValue(value) {
    this.#properties().setProperty(this.#propertyKey(), value);
  }

  /**
   * @returns {?string} The currently stored header value, or null if unset.
   */
  getValue() {
    return this.#properties().getProperty(this.#propertyKey());
  }

  getHeaders() {
    const value = this.getValue();
    if (!value) {
      throw new Error(`HeaderAuth(${this.id}): no header value set. Call setValue(value) first.`);
    }
    return { [this.headerName]: value };
  }

  hasAccess() {
    return true;
  }

  getAuthorizationUrl() {
    return null;
  }

  reset() {
    this.#properties().deleteProperty(this.#propertyKey());
  }
}

export { HeaderAuth };
