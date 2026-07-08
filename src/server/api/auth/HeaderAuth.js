/**
 * Auth strategy for APIs that expect a fixed header (e.g. an API
 * key/secret) on every request, with no interactive consent flow.
 * Implements the common auth strategy interface: getHeaders(),
 * hasAccess(), getAuthorizationUrl(), reset().
 */
class HeaderAuth {
  /**
   * @param {string} id Unique identifier for this auth strategy instance;
   *   used to key the stored header value in script properties.
   * @param {{ headerName: string, headerValue?: string }} options
   *   headerValue is optional at construction time; call setValue()
   *   separately if it isn't known yet.
   */
  constructor(id, { headerName, headerValue } = {}) {
    this.id = id;
    this.headerName = headerName;
    if (headerValue !== undefined) {
      this.setValue(headerValue);
    }
  }

  #propertyKey() {
    return `HeaderAuth.${this.id}.value`;
  }

  /**
   * Stores the header value (e.g. an API secret) in script properties.
   * @param {string} value
   */
  setValue(value) {
    PropertiesService.getScriptProperties().setProperty(this.#propertyKey(), value);
  }

  getHeaders() {
    const value = PropertiesService.getScriptProperties().getProperty(this.#propertyKey());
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
    PropertiesService.getScriptProperties().deleteProperty(this.#propertyKey());
  }
}

export { HeaderAuth };
