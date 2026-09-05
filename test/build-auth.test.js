import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import { NoAuth } from '../src/server/api/auth/NoAuth.js';
import { OAuth2Auth } from '../src/server/api/auth/OAuth2Auth.js';
import { buildAuth } from '../src/server/connections/buildAuth.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('buildAuth', () => {
  let stores;

  beforeEach(() => {
    stores = makeStores(installGasStubs());
  });

  it('builds a NoAuth instance for authType "none"', () => {
    expect(buildAuth({ id: 'c1', authType: 'none' }, stores)).toBeInstanceOf(NoAuth);
  });

  it('builds a HeaderAuth instance for authType "header", passing its headers array through', () => {
    const headers = [{ id: 'h1', name: 'X-Api-Key' }];
    const auth = buildAuth({ id: 'c2', authType: 'header', headers }, stores);

    expect(auth).toBeInstanceOf(HeaderAuth);
    auth.setValue('h1', 'secret');
    expect(new HeaderAuth('c2', { headers, stores }).getValue('h1')).toBe('secret');
  });

  it('builds an OAuth2Auth instance for authType "oauth2", forcing the authorization_code grant type', () => {
    const auth = buildAuth(
      {
        id: 'c3',
        authType: 'oauth2',
        // clientSecret is deliberately absent - buildAuth/OAuth2Auth
        // never take it from config.oauth2 (see OAuth2Auth's own JSDoc).
        oauth2: {
          clientId: 'id',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
          scopes: ['openid'],
          grantType: 'client_credentials',
        },
      },
      stores
    );

    expect(auth).toBeInstanceOf(OAuth2Auth);
    expect(auth.service.setGrantType).toHaveBeenCalledWith('authorization_code');
  });

  it('throws for an unrecognized authType', () => {
    expect(() => buildAuth({ id: 'c4', authType: 'bogus' }, stores)).toThrow(/unknown authType/);
  });

  it('passes propertyStore through to HeaderAuth', () => {
    const headers = [{ id: 'c5', name: 'X-Api-Key' }];
    buildAuth({ id: 'c5', authType: 'header', headers, propertyStore: 'user' }, stores).setValue('c5', 'secret');

    expect(stores.user.getProperty('HeaderAuth.c5.value')).toBe('secret');
    expect(stores.script.getProperty('HeaderAuth.c5.value')).toBeNull();
  });

  it('defaults HeaderAuth to script-store when propertyStore is omitted', () => {
    const headers = [{ id: 'c6', name: 'X-Api-Key' }];
    buildAuth({ id: 'c6', authType: 'header', headers }, stores).setValue('c6', 'secret');

    expect(stores.script.getProperty('HeaderAuth.c6.value')).toBe('secret');
  });

  it('passes propertyStore through to OAuth2Auth', () => {
    const auth = buildAuth(
      {
        id: 'c7',
        authType: 'oauth2',
        propertyStore: 'script',
        oauth2: {
          clientId: 'id',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );

    expect(auth.service.setPropertyStore).toHaveBeenCalledWith(stores.script);
  });
});
