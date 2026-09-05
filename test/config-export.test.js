import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import { exportConfiguration, importConfiguration } from '../src/server/configExport.js';
import {
  exportConnection,
  listConnections,
  saveConnection,
  setConnectionOAuth2Secret,
  setConnectionSecret,
} from '../src/server/connections.js';
import { buildAuth } from '../src/server/connections/buildAuth.js';
import { listQueries, saveQuery } from '../src/server/queries.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('configExport', () => {
  let stores;

  beforeEach(() => {
    stores = makeStores(installGasStubs());
  });

  it('round-trips every connection (with real secrets) and every query, connectionId references intact', () => {
    const headerConn = saveConnection(
      { id: 'header-conn', name: 'Header conn', authType: 'header', headers: [{ name: 'X-Api-Key' }] },
      stores
    );
    setConnectionSecret('header-conn', headerConn.headers[0].id, 'top-secret', stores);
    saveConnection(
      {
        id: 'oauth-conn',
        name: 'OAuth conn',
        authType: 'oauth2',
        oauth2: { clientId: 'id', authEndpoint: 'https://a', tokenEndpoint: 'https://b' },
      },
      stores
    );
    setConnectionOAuth2Secret('oauth-conn', 'shh', stores);
    saveQuery(
      { id: 'q1', name: 'Query 1', connectionId: 'header-conn', endpoint: 'https://example.com', destination: 'D1' },
      stores
    );
    saveQuery(
      { id: 'q2', name: 'Query 2', connectionId: 'oauth-conn', endpoint: 'https://example.com', destination: 'D2' },
      stores
    );

    const blob = exportConfiguration('a passphrase', stores);

    const freshStores = makeStores(installGasStubs());
    const summary = importConfiguration(blob, 'a passphrase', freshStores);

    expect(summary).toEqual({ connections: 2, queries: 2 });
    const importedConnections = listConnections(freshStores);
    expect(importedConnections.find((c) => c.id === 'header-conn').status.hasSecret).toBe(true);
    expect(
      new HeaderAuth('header-conn', { headers: headerConn.headers, stores: freshStores }).getValue(
        headerConn.headers[0].id
      )
    ).toBe('top-secret');
    const importedOAuthConn = importedConnections.find((c) => c.id === 'oauth-conn');
    expect(importedOAuthConn.oauth2.clientSecret).toBeUndefined();
    expect(buildAuth(importedOAuthConn, freshStores).getClientSecret()).toBe('shh');

    const importedQueries = listQueries(freshStores);
    expect(importedQueries.find((q) => q.id === 'q1').connectionId).toBe('header-conn');
    expect(importedQueries.find((q) => q.id === 'q2').connectionId).toBe('oauth-conn');
  });

  it('excludes lastRunAt from the export', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    saveQuery(
      {
        id: 'q1',
        name: 'Query 1',
        connectionId: 'conn-1',
        endpoint: 'https://example.com',
        destination: 'D1',
        lastRunAt: Date.now(),
      },
      stores
    );

    const blob = exportConfiguration('a passphrase', stores);
    const freshStores = makeStores(installGasStubs());
    importConfiguration(blob, 'a passphrase', freshStores);

    const [imported] = listQueries(freshStores);
    expect(imported.lastRunAt).toBeUndefined();
  });

  it('re-importing the same blob updates existing connections/queries in place, not duplicates', () => {
    saveConnection({ id: 'conn-1', name: 'Original', authType: 'none' }, stores);
    saveQuery(
      { id: 'q1', name: 'Original query', connectionId: 'conn-1', endpoint: 'https://example.com', destination: 'D1' },
      stores
    );
    const blob = exportConfiguration('a passphrase', stores);

    saveConnection({ id: 'conn-1', name: 'Changed locally', authType: 'none' }, stores);
    saveQuery(
      { id: 'q1', name: 'Changed locally', connectionId: 'conn-1', endpoint: 'https://example.com', destination: 'D1' },
      stores
    );
    importConfiguration(blob, 'a passphrase', stores);

    expect(listConnections(stores)).toHaveLength(1);
    expect(listConnections(stores)[0].name).toBe('Original');
    expect(listQueries(stores)).toHaveLength(1);
    expect(listQueries(stores)[0].name).toBe('Original query');
  });

  it('importConfiguration rejects a single-connection export blob with a clear error', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const connectionBlob = exportConnection('conn-1', 'a passphrase', stores);

    expect(() => importConfiguration(connectionBlob, 'a passphrase', stores)).toThrow(
      /is a "connection" export, not a "configuration" export/
    );
  });
});
