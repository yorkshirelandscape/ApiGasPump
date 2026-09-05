import { jest } from '@jest/globals';

import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import { exportSecret } from '../src/server/api/auth/secretSharing.js';
import {
  deleteConnection,
  exportConnection,
  getConnectionAuthorizationUrl,
  getConnectionIdByName,
  getOAuth2CallbackUri,
  importConnection,
  listConnections,
  saveConnection,
  setConnectionOAuth2Secret,
  setConnectionSecret,
  toggleConnectionAuth,
} from '../src/server/connections.js';
import { buildAuth } from '../src/server/connections/buildAuth.js';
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

  describe('exportConnection/importConnection', () => {
    it('round-trips a header connection, including its real secret values', () => {
      const saved = saveConnection(
        {
          id: 'header-conn',
          name: 'Header conn',
          authType: 'header',
          headers: [{ name: 'X-Api-Key' }, { name: 'X-Client-Id' }],
        },
        stores
      );
      setConnectionSecret('header-conn', saved.headers[0].id, 'top-secret', stores);
      setConnectionSecret('header-conn', saved.headers[1].id, 'client-123', stores);

      const blob = exportConnection('header-conn', 'a passphrase', stores);
      new HeaderAuth('header-conn', { headers: saved.headers, stores }).reset();
      const imported = importConnection(blob, 'a passphrase', stores);

      expect(imported.id).toBe('header-conn');
      expect(new HeaderAuth('header-conn', { headers: saved.headers, stores }).getHeaders()).toEqual({
        'X-Api-Key': 'top-secret',
        'X-Client-Id': 'client-123',
      });
    });

    it('round-trips an oauth2 connection, including its client secret, without ever putting the secret in the saved config itself', () => {
      const saved = saveConnection(
        {
          id: 'oauth-conn',
          name: 'OAuth conn',
          authType: 'oauth2',
          oauth2: {
            clientId: 'id',
            authEndpoint: 'https://example.com/authorize',
            tokenEndpoint: 'https://example.com/token',
            scopes: ['openid'],
          },
        },
        stores
      );
      setConnectionOAuth2Secret('oauth-conn', 'shh', stores);

      const blob = exportConnection('oauth-conn', 'a passphrase', stores);
      deleteConnection('oauth-conn', stores);
      const imported = importConnection(blob, 'a passphrase', stores);

      // The secret round-tripped through the encrypted blob and is
      // usable again after import...
      expect(buildAuth(imported, stores).getClientSecret()).toBe('shh');
      // ...but never as part of the connection's own config, imported
      // or otherwise - see connections.js's saveConnection.
      expect(imported.oauth2).toEqual({
        clientId: 'id',
        authEndpoint: 'https://example.com/authorize',
        tokenEndpoint: 'https://example.com/token',
        scopes: ['openid'],
      });
      expect(saved.oauth2.clientSecret).toBeUndefined();
    });

    it('setConnectionOAuth2Secret is never persisted as part of the connection config, even if passed to saveConnection directly', () => {
      const saved = saveConnection(
        {
          id: 'oauth-sneaky',
          name: 'OAuth conn',
          authType: 'oauth2',
          oauth2: {
            clientId: 'id',
            clientSecret: 'should-not-be-saved',
            authEndpoint: 'https://example.com/authorize',
            tokenEndpoint: 'https://example.com/token',
          },
        },
        stores
      );

      expect(saved.oauth2.clientSecret).toBeUndefined();
      expect(listConnections(stores).find((c) => c.id === 'oauth-sneaky').oauth2.clientSecret).toBeUndefined();
      expect(buildAuth(saved, stores).getClientSecret()).toBeNull();
    });

    it('round-trips a no-auth connection', () => {
      saveConnection({ id: 'none-conn', name: 'Public API', authType: 'none' }, stores);

      const blob = exportConnection('none-conn', 'a passphrase', stores);
      deleteConnection('none-conn', stores);
      const imported = importConnection(blob, 'a passphrase', stores);

      expect(imported).toEqual({ id: 'none-conn', name: 'Public API', authType: 'none' });
    });

    it('does not require any header secret to already be set', () => {
      saveConnection(
        { id: 'header-conn-empty', name: 'Header conn', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
        stores
      );

      expect(() => exportConnection('header-conn-empty', 'a passphrase', stores)).not.toThrow();
    });

    it('importing the same blob twice updates the existing connection in place, not a duplicate', () => {
      saveConnection({ id: 'reimport-conn', name: 'Original name', authType: 'none' }, stores);
      const blob = exportConnection('reimport-conn', 'a passphrase', stores);

      saveConnection({ id: 'reimport-conn', name: 'Changed locally', authType: 'none' }, stores);
      importConnection(blob, 'a passphrase', stores);

      const all = listConnections(stores).filter((c) => c.id === 'reimport-conn');
      expect(all).toHaveLength(1);
      expect(all[0].name).toBe('Original name');
    });

    it('importConnection rejects a whole-configuration export blob with a clear error', async () => {
      const { exportConfiguration } = await import('../src/server/configExport.js');
      saveConnection({ id: 'conn-a', name: 'A', authType: 'none' }, stores);
      const configBlob = exportConfiguration('a passphrase', stores);

      expect(() => importConnection(configBlob, 'a passphrase', stores)).toThrow(
        /is a "configuration" export, not a "connection" export/
      );
    });

    it('gives a clear error for a blob from before this export format existed', () => {
      // Simulates a blob from the original (pre-JSON-bundle) header
      // secret sharing, which encrypted a bare string directly - not
      // JSON at all, let alone the {kind, version} wrapper.
      const legacyBlob = exportSecret('top-secret', 'a passphrase');

      expect(() => importConnection(legacyBlob, 'a passphrase', stores)).toThrow(
        /doesn't look like an ApiGasPump export/
      );
    });
  });

  it('deleteConnection removes it from the list', () => {
    saveConnection({ id: 'to-delete', name: 'Gone soon', authType: 'none' }, stores);

    deleteConnection('to-delete', stores);

    expect(() => getConnectionAuthorizationUrl('to-delete', stores)).toThrow(/No connection found/);
  });

  it("setConnectionSecret sets one header connection's value directly", () => {
    const saved = saveConnection(
      { id: 'header-direct', name: 'Header conn', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
      stores
    );

    setConnectionSecret('header-direct', saved.headers[0].id, 'set-directly', stores);

    expect(new HeaderAuth('header-direct', { headers: saved.headers, stores }).getValue(saved.headers[0].id)).toBe(
      'set-directly'
    );
  });

  it('setConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(() => setConnectionSecret('none-conn', 'h1', 'value', stores)).toThrow(/not a header-auth connection/);
  });

  it('setConnectionSecret throws for a header id that is not on the connection', () => {
    saveConnection(
      { id: 'header-direct2', name: 'Header conn', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
      stores
    );

    expect(() => setConnectionSecret('header-direct2', 'no-such-header', 'value', stores)).toThrow(
      /has no header with id/
    );
  });

  it("setConnectionOAuth2Secret sets one oauth2 connection's client secret directly", () => {
    const saved = saveConnection(
      {
        id: 'oauth-direct',
        name: 'OAuth conn',
        authType: 'oauth2',
        oauth2: {
          clientId: 'id',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );

    setConnectionOAuth2Secret('oauth-direct', 'set-directly', stores);

    expect(buildAuth(saved, stores).getClientSecret()).toBe('set-directly');
  });

  it('setConnectionOAuth2Secret throws for a non-oauth2 connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);

    expect(() => setConnectionOAuth2Secret('none-conn', 'value', stores)).toThrow(/not an OAuth2 connection/);
  });

  it('saveConnection rejects duplicate header names on the same connection', () => {
    expect(() =>
      saveConnection(
        {
          id: 'header-dupe',
          name: 'Header conn',
          authType: 'header',
          headers: [{ name: 'X-Api-Key' }, { name: 'X-Api-Key' }],
        },
        stores
      )
    ).toThrow(/Duplicate header name/);
  });

  it('saveConnection rejects a blank header name', () => {
    expect(() =>
      saveConnection({ id: 'header-blank', name: 'Header conn', authType: 'header', headers: [{ name: '  ' }] }, stores)
    ).toThrow(/Every header needs a name/);
  });

  it('listConnections annotates each connection with a status summary', () => {
    saveConnection({ id: 'none-conn', name: 'None', authType: 'none' }, stores);
    const headerSet = saveConnection(
      { id: 'header-set', name: 'Header set', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
      stores
    );
    setConnectionSecret('header-set', headerSet.headers[0].id, 'a-value', stores);
    saveConnection(
      { id: 'header-unset', name: 'Header unset', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
      stores
    );
    saveConnection(
      {
        id: 'oauth-authorized',
        name: 'OAuth',
        authType: 'oauth2',
        oauth2: {
          clientId: 'id',
          authEndpoint: 'https://example.com/authorize',
          tokenEndpoint: 'https://example.com/token',
        },
      },
      stores
    );

    const byId = Object.fromEntries(listConnections(stores).map((c) => [c.id, c.status]));

    expect(byId['none-conn']).toEqual({});
    expect(byId['header-set']).toEqual({
      hasSecret: true,
      headers: [{ id: expect.any(String), name: 'X-Api-Key', hasSecret: true }],
    });
    expect(byId['header-unset']).toEqual({
      hasSecret: false,
      headers: [{ id: expect.any(String), name: 'X-Api-Key', hasSecret: false }],
    });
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
      saveConnection(
        { id: 'header-conn', name: 'Header conn', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
        stores
      );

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
