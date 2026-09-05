import { HeaderAuth } from '../api/auth/HeaderAuth.js';
import { NoAuth } from '../api/auth/NoAuth.js';
import { OAuth2Auth } from '../api/auth/OAuth2Auth.js';

/**
 * Constructs a live auth strategy instance from a persisted connection
 * config, keyed by the connection's own id. Reusing the same id across
 * calls is what lets OAuth2Auth/HeaderAuth's own storage - and, for
 * OAuth2, the underlying OAuth2 library's token storage - be shared
 * across every query built against this connection, rather than each
 * query needing its own separate authorization.
 * @param {{id: string, authType: 'none'|'header'|'oauth2', headers?: Array<{id: string, name: string}>, oauth2?: object, propertyStore?: 'user'|'script'}} config
 *   propertyStore, if omitted, falls back to each strategy's own default
 *   (HeaderAuth: 'script', OAuth2Auth: 'user') - see their JSDoc for why.
 *   config.headers is expected to already be normalized (legacy
 *   headerName-only connections synthesized into a headers array) by
 *   the time it reaches here - see connectionStore.js's load path.
 *   config.oauth2 never carries a clientSecret - OAuth2Auth reads/
 *   writes that itself via propertyStore (see its own JSDoc for why).
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 *   Must come from the consuming project's own PropertiesService calls -
 *   see propertyStore.js for why buildAuth can't obtain these itself.
 * @returns {{getHeaders: Function, hasAccess: Function, getAuthorizationUrl: Function, reset: Function}}
 */
function buildAuth(config, stores) {
  switch (config.authType) {
    case 'header':
      return new HeaderAuth(config.id, { headers: config.headers, propertyStore: config.propertyStore, stores });
    case 'oauth2':
      return new OAuth2Auth(config.id, {
        ...config.oauth2,
        grantType: 'authorization_code',
        propertyStore: config.propertyStore,
        stores,
      });
    case 'none':
      return new NoAuth();
    default:
      throw new Error(`buildAuth: unknown authType "${config.authType}" for connection "${config.id}".`);
  }
}

export { buildAuth };
