import { jest } from '@jest/globals';

import { installGasStubs, makeStores } from './gas-stubs.js';

describe('OAuth2Auth', () => {
  let OAuth2Auth;
  let stores;

  beforeEach(async () => {
    // OAuth2Auth keeps a static per-instance registry for callback
    // dispatch; reset the module each test so it starts empty instead
    // of accumulating instances registered by earlier tests.
    jest.resetModules();
    const stubs = installGasStubs({ oauth2: { hasAccess: true, accessToken: 'tok-123' } });
    stores = makeStores(stubs);
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));
  });

  const auth = () =>
    new OAuth2Auth('oauth2-test', {
      clientId: 'id',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
      grantType: 'authorization_code',
      scopes: ['openid'],
      stores,
    });

  it('getHeaders returns a Bearer token when authorized', () => {
    expect(auth().getHeaders()).toEqual({ Authorization: 'Bearer tok-123' });
  });

  it('getHeaders throws when not authorized', async () => {
    jest.resetModules();
    const stubs = installGasStubs({ oauth2: { hasAccess: false } });
    stores = makeStores(stubs);
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));

    expect(() => auth().getHeaders()).toThrow(/not authorized/);
  });

  it('hasAccess delegates to the underlying OAuth2 service', () => {
    expect(auth().hasAccess()).toBe(true);
  });

  it('isAuthorizedLocally is true for a token that expires well in the future', () => {
    expect(auth().isAuthorizedLocally()).toBe(true);
  });

  it('isAuthorizedLocally is false when no token is stored at all', async () => {
    jest.resetModules();
    const stubs = installGasStubs({ oauth2: { token: null } });
    stores = makeStores(stubs);
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));

    expect(auth().isAuthorizedLocally()).toBe(false);
  });

  it('isAuthorizedLocally is false once expiresAt is within the 60-second buffer', async () => {
    jest.resetModules();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const stubs = installGasStubs({ oauth2: { token: { access_token: 'tok', expiresAt: nowSeconds + 30 } } });
    stores = makeStores(stubs);
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));

    expect(auth().isAuthorizedLocally()).toBe(false);
  });

  it('isAuthorizedLocally supports the legacy granted_time/expires_in shape', async () => {
    jest.resetModules();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const stubs = installGasStubs({
      oauth2: { token: { access_token: 'tok', granted_time: nowSeconds - 10, expires_in: 3600 } },
    });
    stores = makeStores(stubs);
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));

    expect(auth().isAuthorizedLocally()).toBe(true);
  });

  it('isAuthorizedLocally never calls hasAccess (no network refresh attempt)', () => {
    const instance = auth();

    instance.isAuthorizedLocally();

    expect(instance.service.hasAccess).not.toHaveBeenCalled();
  });

  it('reset delegates to the underlying OAuth2 service', () => {
    const instance = auth();
    instance.reset();
    expect(instance.service.reset).toHaveBeenCalled();
  });

  it('handleCallback dispatches to a registered instance', () => {
    const instance = auth();

    const handled = OAuth2Auth.handleCallback({ parameter: {} });

    expect(handled).toBe(true);
    expect(instance.service.handleCallback).toHaveBeenCalled();
  });

  it('handleCallback returns false when no registered service authorizes the request', () => {
    const stubs = installGasStubs({ oauth2: { hasAccess: false } });
    stores = makeStores(stubs);
    // No instance constructed with the fresh stubs -> empty registry.
    expect(OAuth2Auth.handleCallback({ parameter: {} })).toBe(false);
  });

  it('defaults to UserProperties for token storage, isolating it from other editors', () => {
    const instance = auth();

    expect(instance.service.setPropertyStore).toHaveBeenCalledWith(stores.user);
  });

  it('uses ScriptProperties when propertyStore is explicitly set to "script"', () => {
    const instance = new OAuth2Auth('oauth2-script-store-test', {
      clientId: 'id',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
      grantType: 'authorization_code',
      propertyStore: 'script',
      stores,
    });

    expect(instance.service.setPropertyStore).toHaveBeenCalledWith(stores.script);
  });

  it("setClientSecret/getClientSecret round-trip the client secret, apart from the rest of the connection's config", () => {
    const instance = auth();

    instance.setClientSecret('shh');

    expect(instance.getClientSecret()).toBe('shh');
    expect(stores.user.getProperty('OAuth2Auth.oauth2-test.clientSecret')).toBe('shh');
  });

  it('getClientSecret returns null when nothing has been set', () => {
    expect(auth().getClientSecret()).toBeNull();
  });

  it('isolates the client secret in UserProperties/ScriptProperties the same way as the token', () => {
    const scriptScoped = new OAuth2Auth('oauth2-script-secret-test', {
      clientId: 'id',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
      grantType: 'authorization_code',
      propertyStore: 'script',
      stores,
    });

    scriptScoped.setClientSecret('shared-secret');

    expect(stores.script.getProperty('OAuth2Auth.oauth2-script-secret-test.clientSecret')).toBe('shared-secret');
    expect(stores.user.getProperty('OAuth2Auth.oauth2-script-secret-test.clientSecret')).toBeNull();
  });

  it('a previously-stored client secret is picked up automatically the next time an instance is built for the same connection', () => {
    auth().setClientSecret('previously-set');

    const instance = auth();

    expect(instance.service.setClientSecret).toHaveBeenCalledWith('previously-set');
  });

  it('deleteClientSecret clears it, leaving getClientSecret null again', () => {
    const instance = auth();
    instance.setClientSecret('shh');

    instance.deleteClientSecret();

    expect(instance.getClientSecret()).toBeNull();
  });

  it("deleteClientSecret doesn't touch reset() - logging out never forgets the app's own credential", () => {
    const instance = auth();
    instance.setClientSecret('shh');

    instance.reset();

    expect(instance.getClientSecret()).toBe('shh');
  });
});

describe('HeaderAuth', () => {
  let HeaderAuth;
  let stores;

  beforeEach(async () => {
    const stubs = installGasStubs();
    stores = makeStores(stubs);
    ({ HeaderAuth } = await import('../src/server/api/auth/HeaderAuth.js'));
  });

  it('getHeaders returns each configured header name/value', () => {
    const auth = new HeaderAuth('header-test', {
      headers: [
        { id: 'h1', name: 'X-Api-Key' },
        { id: 'h2', name: 'X-Client-Id' },
      ],
      stores,
    });
    auth.setValue('h1', 'secret-value');
    auth.setValue('h2', 'client-123');

    expect(auth.getHeaders()).toEqual({ 'X-Api-Key': 'secret-value', 'X-Client-Id': 'client-123' });
  });

  it('hasAccess is always true and getAuthorizationUrl is a no-op', () => {
    const auth = new HeaderAuth('header-test', { headers: [{ id: 'h1', name: 'X-Api-Key' }], stores });

    expect(auth.hasAccess()).toBe(true);
    expect(auth.getAuthorizationUrl()).toBeNull();
  });

  it('getHeaders throws naming the specific header with no value set', () => {
    const auth = new HeaderAuth('header-test', {
      headers: [
        { id: 'h1', name: 'X-Api-Key' },
        { id: 'h2', name: 'X-Client-Id' },
      ],
      stores,
    });
    auth.setValue('h1', 'secret-value');

    expect(() => auth.getHeaders()).toThrow(/no value set for "X-Client-Id"/);
  });

  it("reset clears every configured header's stored value", () => {
    const auth = new HeaderAuth('header-test', {
      headers: [
        { id: 'h1', name: 'X-Api-Key' },
        { id: 'h2', name: 'X-Client-Id' },
      ],
      stores,
    });
    auth.setValue('h1', 'secret-value');
    auth.setValue('h2', 'client-123');

    auth.reset();

    expect(() => auth.getHeaders()).toThrow(/no value set/);
    expect(auth.getValue('h1')).toBeNull();
    expect(auth.getValue('h2')).toBeNull();
  });

  it('a header whose id equals the connection id uses the pre-multi-header property key format', () => {
    const auth = new HeaderAuth('header-test', { headers: [{ id: 'header-test', name: 'X-Api-Key' }], stores });

    auth.setValue('header-test', 'secret-value');

    expect(stores.script.getProperty('HeaderAuth.header-test.value')).toBe('secret-value');
  });

  it('any other header gets its own suffixed property key', () => {
    const auth = new HeaderAuth('header-test', { headers: [{ id: 'h2', name: 'X-Client-Id' }], stores });

    auth.setValue('h2', 'client-123');

    expect(stores.script.getProperty('HeaderAuth.header-test.h2.value')).toBe('client-123');
  });

  it('defaults to ScriptProperties, since a header secret is typically shared', () => {
    const auth = new HeaderAuth('header-store-test', { headers: [{ id: 'h1', name: 'X-Api-Key' }], stores });

    auth.setValue('h1', 'shared-secret');

    expect(stores.script.getProperty('HeaderAuth.header-store-test.h1.value')).toBe('shared-secret');
    expect(stores.user.getProperty('HeaderAuth.header-store-test.h1.value')).toBeNull();
  });

  it('isolates the value in UserProperties when propertyStore is "user"', () => {
    const auth = new HeaderAuth('header-user-store-test', {
      headers: [{ id: 'h1', name: 'X-Api-Key' }],
      propertyStore: 'user',
      stores,
    });
    auth.setValue('h1', 'my-own-secret');

    expect(stores.user.getProperty('HeaderAuth.header-user-store-test.h1.value')).toBe('my-own-secret');
    expect(stores.script.getProperty('HeaderAuth.header-user-store-test.h1.value')).toBeNull();
    expect(auth.getValue('h1')).toBe('my-own-secret');
  });
});
