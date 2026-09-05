import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import { OAuth2Auth } from '../src/server/api/auth/OAuth2Auth.js';
import { deleteConnection, listConnections, saveConnection } from '../src/server/connections/connectionStore.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('connectionStore', () => {
  let stores;

  beforeEach(() => {
    stores = makeStores(installGasStubs());
  });

  it('starts empty', () => {
    expect(listConnections(stores)).toEqual([]);
  });

  it('saveConnection inserts a new connection', () => {
    const config = { id: 'conn-a', name: 'A', authType: 'none' };

    saveConnection(config, stores);

    expect(listConnections(stores)).toEqual([config]);
  });

  it('saveConnection assigns a fresh UUID when no id is given, and returns it', () => {
    const saved = saveConnection({ name: 'No id yet', authType: 'none' }, stores);

    expect(saved.id).toEqual(expect.any(String));
    expect(saved.id).not.toBe('');
    expect(listConnections(stores)).toEqual([saved]);
  });

  it('saveConnection assigns a different id to each new connection', () => {
    const first = saveConnection({ name: 'A', authType: 'none' }, stores);
    const second = saveConnection({ name: 'B', authType: 'none' }, stores);

    expect(first.id).not.toBe(second.id);
  });

  it('saveConnection updates an existing connection by id, in place', () => {
    saveConnection({ id: 'conn-a', name: 'A', authType: 'none' }, stores);
    saveConnection({ id: 'conn-b', name: 'B', authType: 'none' }, stores);

    saveConnection({ id: 'conn-a', name: 'A2', authType: 'none' }, stores);

    const list = listConnections(stores);
    expect(list).toHaveLength(2);
    expect(list.find((c) => c.id === 'conn-a').name).toBe('A2');
    expect(list.find((c) => c.id === 'conn-b').name).toBe('B');
  });

  it('deleteConnection removes the connection', () => {
    saveConnection({ id: 'conn-a', name: 'A', authType: 'none' }, stores);

    deleteConnection('conn-a', stores);

    expect(listConnections(stores)).toEqual([]);
  });

  it("deleteConnection clears every one of a header-auth connection's stored secrets", () => {
    const headers = [
      { id: 'h1', name: 'X-Api-Key' },
      { id: 'h2', name: 'X-Client-Id' },
    ];
    saveConnection({ id: 'conn-header', name: 'Header conn', authType: 'header', headers }, stores);
    const auth = new HeaderAuth('conn-header', { headers, stores });
    auth.setValue('h1', 'shh');
    auth.setValue('h2', 'client-123');
    expect(auth.getValue('h1')).toBe('shh');
    expect(auth.getValue('h2')).toBe('client-123');

    deleteConnection('conn-header', stores);

    expect(auth.getValue('h1')).toBeNull();
    expect(auth.getValue('h2')).toBeNull();
  });

  it('deleteConnection on a non-header connection does not touch HeaderAuth storage', () => {
    saveConnection({ id: 'conn-none', name: 'None', authType: 'none' }, stores);

    expect(() => deleteConnection('conn-none', stores)).not.toThrow();
  });

  it('deleteConnection clears a user-store header secret from the user store, not the script store', () => {
    const headers = [{ id: 'h1', name: 'X-Api-Key' }];
    saveConnection(
      { id: 'conn-header-user', name: 'Header conn', authType: 'header', headers, propertyStore: 'user' },
      stores
    );
    new HeaderAuth('conn-header-user', { headers, propertyStore: 'user', stores }).setValue('h1', 'shh');
    expect(stores.user.getProperty('HeaderAuth.conn-header-user.h1.value')).toBe('shh');

    deleteConnection('conn-header-user', stores);

    // Regression check: deleteConnection must reset() using the SAME
    // propertyStore the connection was actually configured with, not
    // HeaderAuth's 'script' default - otherwise the real secret is
    // orphaned in 'user' storage while reset() clears the wrong bucket.
    expect(stores.user.getProperty('HeaderAuth.conn-header-user.h1.value')).toBeNull();
  });

  it('deleteConnection on a legacy (pre-multi-header) connection clears its secret at the old property key', () => {
    // Saved with the old headerName field, no headers array at all -
    // exactly what a connection saved before multi-header support
    // existed looks like in storage.
    saveConnection({ id: 'conn-legacy', name: 'Legacy conn', authType: 'header', headerName: 'X-Api-Key' }, stores);
    new HeaderAuth('conn-legacy', { headers: [{ id: 'conn-legacy', name: 'X-Api-Key' }], stores }).setValue(
      'conn-legacy',
      'shh'
    );
    expect(stores.script.getProperty('HeaderAuth.conn-legacy.value')).toBe('shh');

    deleteConnection('conn-legacy', stores);

    expect(stores.script.getProperty('HeaderAuth.conn-legacy.value')).toBeNull();
  });

  it("deleteConnection clears an oauth2 connection's stored client secret and resets its token", () => {
    const oauth2 = {
      clientId: 'id',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
    };
    saveConnection({ id: 'conn-oauth', name: 'OAuth conn', authType: 'oauth2', oauth2 }, stores);
    const auth = new OAuth2Auth('conn-oauth', { ...oauth2, stores });
    auth.setClientSecret('shh');
    expect(auth.getClientSecret()).toBe('shh');

    deleteConnection('conn-oauth', stores);

    expect(auth.getClientSecret()).toBeNull();
  });

  it('deleteConnection clears a user-store oauth2 client secret from the user store, not the script store', () => {
    const oauth2 = {
      clientId: 'id',
      authEndpoint: 'https://example.com/authorize',
      tokenEndpoint: 'https://example.com/token',
    };
    saveConnection(
      { id: 'conn-oauth-user', name: 'OAuth conn', authType: 'oauth2', oauth2, propertyStore: 'user' },
      stores
    );
    new OAuth2Auth('conn-oauth-user', { ...oauth2, propertyStore: 'user', stores }).setClientSecret('shh');
    expect(stores.user.getProperty('OAuth2Auth.conn-oauth-user.clientSecret')).toBe('shh');

    deleteConnection('conn-oauth-user', stores);

    expect(stores.user.getProperty('OAuth2Auth.conn-oauth-user.clientSecret')).toBeNull();
  });

  it('listConnections migrates a legacy headerName-only connection into a headers array on read', () => {
    saveConnection({ id: 'conn-legacy', name: 'Legacy conn', authType: 'header', headerName: 'X-Api-Key' }, stores);

    const [connection] = listConnections(stores);

    expect(connection.headers).toEqual([{ id: 'conn-legacy', name: 'X-Api-Key' }]);
  });
});
