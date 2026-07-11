import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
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

  it("deleteConnection clears a header-auth connection's stored secret", () => {
    saveConnection(
      {
        id: 'conn-header',
        name: 'Header conn',
        authType: 'header',
        headerName: 'X-Api-Key',
      },
      stores
    );
    new HeaderAuth('conn-header', { headerName: 'X-Api-Key', headerValue: 'shh', stores });
    expect(new HeaderAuth('conn-header', { headerName: 'X-Api-Key', stores }).getValue()).toBe('shh');

    deleteConnection('conn-header', stores);

    expect(new HeaderAuth('conn-header', { headerName: 'X-Api-Key', stores }).getValue()).toBeNull();
  });

  it('deleteConnection on a non-header connection does not touch HeaderAuth storage', () => {
    saveConnection({ id: 'conn-none', name: 'None', authType: 'none' }, stores);

    expect(() => deleteConnection('conn-none', stores)).not.toThrow();
  });

  it('deleteConnection clears a user-store header secret from the user store, not the script store', () => {
    saveConnection(
      {
        id: 'conn-header-user',
        name: 'Header conn',
        authType: 'header',
        headerName: 'X-Api-Key',
        propertyStore: 'user',
      },
      stores
    );
    new HeaderAuth('conn-header-user', {
      headerName: 'X-Api-Key',
      headerValue: 'shh',
      propertyStore: 'user',
      stores,
    });
    expect(stores.user.getProperty('HeaderAuth.conn-header-user.value')).toBe('shh');

    deleteConnection('conn-header-user', stores);

    // Regression check: deleteConnection must reset() using the SAME
    // propertyStore the connection was actually configured with, not
    // HeaderAuth's 'script' default - otherwise the real secret is
    // orphaned in 'user' storage while reset() clears the wrong bucket.
    expect(stores.user.getProperty('HeaderAuth.conn-header-user.value')).toBeNull();
  });
});
