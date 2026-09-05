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
   *   authEndpoint: string,
   *   tokenEndpoint: string,
   *   grantType: string,
   *   scopes?: string|string[],
   *   propertyStore?: 'user'|'script',
   *   stores: {user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties},
   * }} auth clientSecret is deliberately not accepted here - unlike
   *   clientId (an identifier, not a credential), it's a real secret
   *   and stays out of this object entirely; call setClientSecret()
   *   once known, same as HeaderAuth keeps header values out of its own
   *   constructor. propertyStore defaults to 'user' - each person's
   *   OAuth consent grant is theirs alone, so their token should be
   *   isolated from other editors of a shared script by default. Pass
   *   'script' only if a single shared identity making all the calls is
   *   actually what's wanted. Also governs where setClientSecret()
   *   writes - a shared script-wide app registration and a per-editor
   *   one both make sense depending on how the connection is set up, so
   *   the client secret follows the same choice as the token rather
   *   than always living in one or the other. stores must be supplied
   *   by the caller (ultimately the consuming project's own
   *   PropertiesService) - see propertyStore.js for why this can't be
   *   resolved internally.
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
      .setClientSecret(this.getClientSecret())
      .setCallbackFunction('authCallback')
      .setScope(auth.scopes)
      .setGrantType(auth.grantType)
      .setPropertyStore(resolvePropertyStore(this.propertyStore, this.stores));

    OAuth2Auth.#registry.set(id, this);
  }

  #properties() {
    return resolvePropertyStore(this.propertyStore, this.stores);
  }

  #propertyKey() {
    return `OAuth2Auth.${this.id}.clientSecret`;
  }

  /**
   * Stores the client secret for this connection's OAuth app
   * registration - kept apart from the rest of the connection config
   * (see this class's constructor doc) so a connection's propertyStore
   * choice actually governs it, the same as HeaderAuth's header values.
   * @param {string} value
   */
  setClientSecret(value) {
    this.#properties().setProperty(this.#propertyKey(), value);
  }

  /**
   * @returns {?string} The currently stored client secret, or null if unset.
   */
  getClientSecret() {
    return this.#properties().getProperty(this.#propertyKey());
  }

  /**
   * Clears the stored client secret - only for a whole-connection
   * deletion (see connectionStore.js's deleteConnection); logging out
   * (reset()) should never touch it, since it's the app's own
   * credential, not part of any one person's consent grant.
   */
  deleteClientSecret() {
    this.#properties().deleteProperty(this.#propertyKey());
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

  /**
   * A fast, local-only estimate of authorization status - reads the
   * stored token's own expiry directly (apps-script-oauth2's own
   * Service_.getToken() is a pure PropertiesService/cache read, never
   * a network call) instead of calling hasAccess(), which can trigger
   * a real network call to refresh an expired token. Mirrors the same
   * expiry math (and 60-second buffer) apps-script-oauth2's own
   * Service_.isExpired_() uses internally, so it agrees with hasAccess()
   * in the common case - except it never attempts a refresh, so it can
   * occasionally still say "authorized" for a few seconds after a token
   * has genuinely gone stale, right up until the next real request
   * refreshes or fails. That's an accepted tradeoff for display-only
   * status checks (e.g. a sidebar/menu list) where a network round trip
   * per connection would be a noticeable, unnecessary delay - anything
   * that's about to actually use the connection should keep calling
   * hasAccess() instead, not this. Doesn't check an id_token's own JWT
   * expiry (unlike isExpired_()) - decoding that requires a private
   * library function this can't reach across the Library boundary; not
   * a gap for a plain access-token-only flow like this project's.
   * @returns {boolean} true if a token is stored and doesn't look
   *   expired - false if there's no token at all, or it does.
   */
  isAuthorizedLocally() {
    const token = this.service.getToken();
    if (!token) {
      return false;
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    const bufferSeconds = 60;

    if (token.expiresAt && token.expiresAt - nowSeconds < bufferSeconds) {
      return false;
    }
    const expiresIn = token.expires_in_sec || token.expires_in || token.expires;
    if (expiresIn && token.granted_time && token.granted_time + Number(expiresIn) - nowSeconds < bufferSeconds) {
      return false;
    }
    return true;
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
