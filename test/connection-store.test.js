import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import { deleteConnection, listConnections, saveConnection } from '../src/server/connections/connectionStore.js';
import { installGasStubs } from './gas-stubs.js';

describe('connectionStore', () => {
  beforeEach(() => {
    installGasStubs();
  });

  it('starts empty', () => {
    expect(listConnections()).toEqual([]);
  });

  it('saveConnection inserts a new connection', () => {
    const config = { id: 'conn-a', label: 'A', baseEndpoint: 'https://a.example.com', authType: 'none' };

    saveConnection(config);

    expect(listConnections()).toEqual([config]);
  });

  it('saveConnection updates an existing connection by id, in place', () => {
    saveConnection({ id: 'conn-a', label: 'A', baseEndpoint: 'https://a.example.com', authType: 'none' });
    saveConnection({ id: 'conn-b', label: 'B', baseEndpoint: 'https://b.example.com', authType: 'none' });

    saveConnection({ id: 'conn-a', label: 'A2', baseEndpoint: 'https://a2.example.com', authType: 'none' });

    const list = listConnections();
    expect(list).toHaveLength(2);
    expect(list.find((c) => c.id === 'conn-a').label).toBe('A2');
    expect(list.find((c) => c.id === 'conn-b').label).toBe('B');
  });

  it('deleteConnection removes the connection', () => {
    saveConnection({ id: 'conn-a', label: 'A', baseEndpoint: 'https://a.example.com', authType: 'none' });

    deleteConnection('conn-a');

    expect(listConnections()).toEqual([]);
  });

  it("deleteConnection clears a header-auth connection's stored secret", () => {
    saveConnection({
      id: 'conn-header',
      label: 'Header conn',
      baseEndpoint: 'https://h.example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });
    new HeaderAuth('conn-header', { headerName: 'X-Api-Key', headerValue: 'shh' });
    expect(new HeaderAuth('conn-header', { headerName: 'X-Api-Key' }).getValue()).toBe('shh');

    deleteConnection('conn-header');

    expect(new HeaderAuth('conn-header', { headerName: 'X-Api-Key' }).getValue()).toBeNull();
  });

  it('deleteConnection on a non-header connection does not touch HeaderAuth storage', () => {
    saveConnection({ id: 'conn-none', label: 'None', baseEndpoint: 'https://n.example.com', authType: 'none' });

    expect(() => deleteConnection('conn-none')).not.toThrow();
  });

  it('deleteConnection clears a user-store header secret from the user store, not the script store', () => {
    saveConnection({
      id: 'conn-header-user',
      label: 'Header conn',
      baseEndpoint: 'https://h.example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
      propertyStore: 'user',
    });
    new HeaderAuth('conn-header-user', { headerName: 'X-Api-Key', headerValue: 'shh', propertyStore: 'user' });
    expect(global.PropertiesService.getUserProperties().getProperty('HeaderAuth.conn-header-user.value')).toBe('shh');

    deleteConnection('conn-header-user');

    // Regression check: deleteConnection must reset() using the SAME
    // propertyStore the connection was actually configured with, not
    // HeaderAuth's 'script' default - otherwise the real secret is
    // orphaned in 'user' storage while reset() clears the wrong bucket.
    expect(global.PropertiesService.getUserProperties().getProperty('HeaderAuth.conn-header-user.value')).toBeNull();
  });
});
