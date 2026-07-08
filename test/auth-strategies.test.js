import { jest } from '@jest/globals';

import { installGasStubs } from './gas-stubs.js';

describe('OAuth2Auth', () => {
  let OAuth2Auth;

  beforeEach(async () => {
    // OAuth2Auth keeps a static per-instance registry for callback
    // dispatch; reset the module each test so it starts empty instead
    // of accumulating instances registered by earlier tests.
    jest.resetModules();
    installGasStubs({ oauth2: { hasAccess: true, accessToken: 'tok-123' } });
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));
  });

  const auth = () =>
    new OAuth2Auth('oauth2-test', {
      clientId: 'id',
      clientSecret: 'secret',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
      grantType: 'authorization_code',
      scopes: ['openid'],
    });

  it('getHeaders returns a Bearer token when authorized', () => {
    expect(auth().getHeaders()).toEqual({ Authorization: 'Bearer tok-123' });
  });

  it('getHeaders throws when not authorized', async () => {
    jest.resetModules();
    installGasStubs({ oauth2: { hasAccess: false } });
    ({ OAuth2Auth } = await import('../src/server/api/auth/OAuth2Auth.js'));

    expect(() => auth().getHeaders()).toThrow(/not authorized/);
  });

  it('hasAccess delegates to the underlying OAuth2 service', () => {
    expect(auth().hasAccess()).toBe(true);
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
    installGasStubs({ oauth2: { hasAccess: false } });
    // No instance constructed with the fresh stubs -> empty registry.
    expect(OAuth2Auth.handleCallback({ parameter: {} })).toBe(false);
  });

  it('defaults to UserProperties for token storage, isolating it from other editors', () => {
    const propertiesService = global.PropertiesService;
    const instance = auth();

    expect(instance.service.setPropertyStore).toHaveBeenCalledWith(propertiesService.getUserProperties());
  });

  it('uses ScriptProperties when propertyStore is explicitly set to "script"', () => {
    const propertiesService = global.PropertiesService;
    const instance = new OAuth2Auth('oauth2-script-store-test', {
      clientId: 'id',
      clientSecret: 'secret',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
      grantType: 'authorization_code',
      propertyStore: 'script',
    });

    expect(instance.service.setPropertyStore).toHaveBeenCalledWith(propertiesService.getScriptProperties());
  });
});

describe('HeaderAuth', () => {
  let HeaderAuth;

  beforeEach(async () => {
    installGasStubs();
    ({ HeaderAuth } = await import('../src/server/api/auth/HeaderAuth.js'));
  });

  it('getHeaders returns the configured header name/value', () => {
    const auth = new HeaderAuth('header-test', { headerName: 'X-Api-Key', headerValue: 'secret-value' });

    expect(auth.getHeaders()).toEqual({ 'X-Api-Key': 'secret-value' });
  });

  it('hasAccess is always true and getAuthorizationUrl is a no-op', () => {
    const auth = new HeaderAuth('header-test', { headerName: 'X-Api-Key' });

    expect(auth.hasAccess()).toBe(true);
    expect(auth.getAuthorizationUrl()).toBeNull();
  });

  it('getHeaders throws when no value has been set', () => {
    const auth = new HeaderAuth('header-test', { headerName: 'X-Api-Key' });

    expect(() => auth.getHeaders()).toThrow(/no header value set/);
  });

  it('reset clears the stored value', () => {
    const auth = new HeaderAuth('header-test', { headerName: 'X-Api-Key', headerValue: 'secret-value' });

    auth.reset();

    expect(() => auth.getHeaders()).toThrow(/no header value set/);
  });

  it('defaults to ScriptProperties, since a header secret is typically shared', () => {
    const auth = new HeaderAuth('header-store-test', { headerName: 'X-Api-Key', headerValue: 'shared-secret' });

    expect(global.PropertiesService.getScriptProperties().getProperty('HeaderAuth.header-store-test.value')).toBe(
      'shared-secret',
    );
    expect(global.PropertiesService.getUserProperties().getProperty('HeaderAuth.header-store-test.value')).toBeNull();
  });

  it('isolates the value in UserProperties when propertyStore is "user"', () => {
    const auth = new HeaderAuth('header-user-store-test', {
      headerName: 'X-Api-Key',
      headerValue: 'my-own-secret',
      propertyStore: 'user',
    });

    expect(global.PropertiesService.getUserProperties().getProperty('HeaderAuth.header-user-store-test.value')).toBe(
      'my-own-secret',
    );
    expect(
      global.PropertiesService.getScriptProperties().getProperty('HeaderAuth.header-user-store-test.value'),
    ).toBeNull();
    expect(auth.getValue()).toBe('my-own-secret');
  });
});
