import { jest } from '@jest/globals';

import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import {
  deleteConnection,
  getConnectionAuthorizationUrl,
  getConnectionIdByName,
  getOAuth2CallbackUri,
  importConnectionSecret,
  listConnections,
  saveConnection,
  setConnectionSecret,
  shareConnectionSecret,
  toggleConnectionAuth,
} from '../src/server/connections.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('connections server functions', () => {
  let stubs;
  let stores;

  beforeEach(() => {
    stubs = installGasStubs();
    stores = makeStores(stubs);
  });

  it('getConnectionAuthorizationUrl returns the OAuth2 consent URL for an oauth2 connection', () => {
    saveConnection(
      {
        id: 'oauth-conn',
        name: 'OAuth conn',
        authType: 'oauth2',
        oauth2: {
          clientId: 'id',
          clientSecret: 'secret',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );

    expect(getConnectionAuthorizationUrl('oauth-conn', stores)).toBe(
      'https://example.com/authorize?service=oauth-conn'
    );
  });

  it('getConnectionAuthorizationUrl returns null for a non-interactive connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(getConnectionAuthorizationUrl('none-conn', stores)).toBeNull();
  });

  it('getConnectionAuthorizationUrl throws for an unknown connection id', () => {
    expect(() => getConnectionAuthorizationUrl('missing', stores)).toThrow(/No connection found/);
  });

  it("shareConnectionSecret exports the connection's stored header value, importable elsewhere", () => {
    saveConnection(
      {
        id: 'header-conn',
        name: 'Header conn',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );
    new HeaderAuth('header-conn', { headerName: 'X-Api-Key', headerValue: 'top-secret', stores });

    const blob = shareConnectionSecret('header-conn', 'a passphrase', stores);

    new HeaderAuth('header-conn', { headerName: 'X-Api-Key', stores }).reset();
    importConnectionSecret('header-conn', blob, 'a passphrase', stores);

    expect(new HeaderAuth('header-conn', { headerName: 'X-Api-Key', stores }).getValue()).toBe('top-secret');
  });

  it('shareConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(() => shareConnectionSecret('none-conn', 'pass', stores)).toThrow(/not a header-auth connection/);
  });

  it('shareConnectionSecret throws when no secret has been set yet', () => {
    saveConnection(
      {
        id: 'header-conn-empty',
        name: 'Header conn',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );

    expect(() => shareConnectionSecret('header-conn-empty', 'pass', stores)).toThrow(/no secret set/);
  });

  it('importConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(() => importConnectionSecret('none-conn', 'blob', 'pass', stores)).toThrow(/not a header-auth connection/);
  });

  it('deleteConnection removes it from the list', () => {
    saveConnection({ id: 'to-delete', name: 'Gone soon', authType: 'none' }, stores);

    deleteConnection('to-delete', stores);

    expect(() => getConnectionAuthorizationUrl('to-delete', stores)).toThrow(/No connection found/);
  });

  it("setConnectionSecret sets a header connection's value directly", () => {
    saveConnection(
      {
        id: 'header-direct',
        name: 'Header conn',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );

    setConnectionSecret('header-direct', 'set-directly', stores);

    expect(new HeaderAuth('header-direct', { headerName: 'X-Api-Key', stores }).getValue()).toBe('set-directly');
  });

  it('setConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(() => setConnectionSecret('none-conn', 'value', stores)).toThrow(/not a header-auth connection/);
  });

  it('listConnections annotates each connection with a status summary', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);
    saveConnection(
      {
        id: 'header-set',
        name: 'Header set',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );
    setConnectionSecret('header-set', 'a-value', stores);
    saveConnection(
      {
        id: 'header-unset',
        name: 'Header unset',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );
    saveConnection(
      {
        id: 'oauth-authorized',
        name: 'OAuth',
        authType: 'oauth2',
        oauth2: {
          clientId: 'id',
          clientSecret: 'secret',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );

    const byId = Object.fromEntries(listConnections(stores).map((c) => [c.id, c.status]));

    expect(byId['none-conn']).toEqual({});
    expect(byId['header-set']).toEqual({ hasSecret: true });
    expect(byId['header-unset']).toEqual({ hasSecret: false });
    expect(byId['oauth-authorized']).toEqual({ authorized: true });
  });

  it('listConnections keeps every connection even if one status check throws', () => {
    saveConnection(
      {
        id: 'oauth-broken',
        name: 'Broken',
        authType: 'oauth2',
        oauth2: {
          clientId: 'id',
          clientSecret: 'secret',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );
    saveConnection({ id: 'none-ok', name: 'Fine', authType: 'none' }, stores);

    const originalCreateService = globalThis.OAuth2.createService;
    globalThis.OAuth2.createService = jest.fn((name) => {
      const service = originalCreateService(name);
      service.getToken = jest.fn(() => {
        throw new Error('boom');
      });
      return service;
    });

    const byId = Object.fromEntries(listConnections(stores).map((c) => [c.id, c]));

    expect(byId['oauth-broken'].status.error).toBe('boom');
    expect(byId['none-ok'].status).toEqual({});
  });

  it('saveConnection without an id assigns a fresh one, usable right away for follow-up calls', () => {
    const saved = saveConnection({ name: 'New one', authType: 'none' }, stores);

    expect(saved.id).toEqual(expect.any(String));
    expect(getConnectionAuthorizationUrl(saved.id, stores)).toBeNull();
  });

  it('getConnectionIdByName resolves a unique name to its id', () => {
    const saved = saveConnection({ name: 'Findable', authType: 'none' }, stores);

    expect(getConnectionIdByName('Findable', stores)).toBe(saved.id);
  });

  it('getConnectionIdByName throws when no connection has that name', () => {
    expect(() => getConnectionIdByName('Does not exist', stores)).toThrow(/No connection found with name/);
  });

  it('getConnectionIdByName throws when the name is ambiguous', () => {
    saveConnection({ name: 'Duplicate', authType: 'none' }, stores);
    saveConnection({ name: 'Duplicate', authType: 'none' }, stores);

    expect(() => getConnectionIdByName('Duplicate', stores)).toThrow(/Multiple connections are named/);
  });

  it('getOAuth2CallbackUri builds the callback URL from the given script id', () => {
    expect(getOAuth2CallbackUri('my-script-id')).toBe('https://script.google.com/macros/d/my-script-id/usercallback');
  });

  describe('toggleConnectionAuth', () => {
    it('logs out an authorized OAuth2 connection and resets its token', () => {
      saveConnection({ id: 'oauth-conn', name: 'OAuth conn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);

      toggleConnectionAuth('oauth-conn', stores);

      expect(stubs.SpreadsheetApp.getActiveSpreadsheet().toast).toHaveBeenCalledWith(
        expect.stringContaining('Logged out'),
        'ApiGasPump'
      );
    });

    it('shows a modal dialog with the consent link for an unauthorized OAuth2 connection', () => {
      stubs = installGasStubs({ oauth2: { hasAccess: false } });
      stores = makeStores(stubs);
      saveConnection({ id: 'oauth-conn', name: 'OAuth conn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);

      toggleConnectionAuth('oauth-conn', stores);

      expect(stubs.SpreadsheetApp.getUi().showModalDialog).toHaveBeenCalled();
    });

    it('is a no-op for a header-auth connection', () => {
      saveConnection({ id: 'header-conn', name: 'Header conn', authType: 'header', headerName: 'X-Api-Key' }, stores);

      toggleConnectionAuth('header-conn', stores);

      expect(stubs.SpreadsheetApp.getActiveSpreadsheet().toast).not.toHaveBeenCalled();
      expect(stubs.SpreadsheetApp.getUi().showModalDialog).not.toHaveBeenCalled();
    });

    it('is a no-op for a no-auth connection', () => {
      saveConnection({ id: 'public-conn', name: 'Public', authType: 'none' }, stores);

      toggleConnectionAuth('public-conn', stores);

      expect(stubs.SpreadsheetApp.getActiveSpreadsheet().toast).not.toHaveBeenCalled();
      expect(stubs.SpreadsheetApp.getUi().showModalDialog).not.toHaveBeenCalled();
    });
  });
});
