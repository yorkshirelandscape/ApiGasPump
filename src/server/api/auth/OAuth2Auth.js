import { resolvePropertyStore } from './propertyStore.js';

/**
 * Auth strategy wrapping the Apps Script OAuth2 library's
 * authorization-code flow. Implements the common auth strategy
 * interface: getHeaders(), hasAccess(), getAuthorizationUrl(), reset().
 */
class OAuth2Auth {
  // A single Apps Script project may have several OAuth2Auth instances
  // (one per job/API), but Apps Script only allows one globally-named
  // callback function. This registry lets a single `authCallback`
  // dispatch to whichever instance the incoming request belongs to.
  static #registry = new Map();

  /**
   * @param {string} id Unique identifier for this auth strategy instance;
   *   used as the OAuth2 service name and to key token storage.
   * @param {{
   *   clientId: string,
   *   clientSecret: string,
   *   authEndpoint: string,
   *   tokenEndpoint: string,
   *   grantType: string,
   *   scopes?: string|string[],
   *   propertyStore?: 'user'|'script',
   *   stores: {user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties},
   * }} auth propertyStore defaults to 'user' - each person's OAuth
   *   consent grant is theirs alone, so their token should be isolated
   *   from other editors of a shared script by default. Pass 'script'
   *   only if a single shared identity making all the calls is
   *   actually what's wanted. stores must be supplied by the caller
   *   (ultimately the consuming project's own PropertiesService) - see
   *   propertyStore.js for why this can't be resolved internally.
   */
  constructor(id, auth) {
    this.id = id;
    this.auth = auth;
    this.propertyStore = auth.propertyStore ?? 'user';
    this.stores = auth.stores;
    this.service = OAuth2.createService(id)
      .setAuthorizationBaseUrl(auth.authEndpoint)
      .setTokenUrl(auth.tokenEndpoint)
      .setClientId(auth.clientId)
      .setClientSecret(auth.clientSecret)
      .setCallbackFunction('authCallback')
      .setScope(auth.scopes)
      .setGrantType(auth.grantType)
      .setPropertyStore(resolvePropertyStore(this.propertyStore, this.stores));

    OAuth2Auth.#registry.set(id, this);
  }

  getHeaders() {
    if (!this.hasAccess()) {
      throw new Error(
        `OAuth2Auth(${this.id}): not authorized yet. Complete the consent flow via getAuthorizationUrl() first.`
      );
    }
    return { Authorization: `Bearer ${this.service.getAccessToken()}` };
  }

  hasAccess() {
    return this.service.hasAccess();
  }

  getAuthorizationUrl() {
    return this.service.getAuthorizationUrl();
  }

  reset() {
    this.service.reset();
  }

  /**
   * Shared callback for all OAuth2Auth instances in the script. Wire a
   * single global `authCallback(request)` function (Apps Script requires
   * the callback to be a top-level global) that delegates here.
   * @param {!Object} request The callback request object.
   * @returns {boolean} True if the request was authorized by one of the
   *   registered instances, false otherwise.
   */
  static handleCallback(request) {
    for (const auth of OAuth2Auth.#registry.values()) {
      if (auth.service.handleCallback(request)) {
        return true;
      }
    }
    return false;
  }
}

export { OAuth2Auth };
