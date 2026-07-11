import { createApiGasPump } from '../src/server/apiGasPump.js';
import { installGasStubs } from './gas-stubs.js';

describe('createApiGasPump', () => {
  let stubs;
  let pump;

  beforeEach(() => {
    stubs = installGasStubs({ importJsonRows: [['id'], [1]] });
    pump = createApiGasPump(
      stubs.PropertiesService.getScriptProperties(),
      stubs.PropertiesService.getUserProperties(),
      'my-script-id'
    );
  });

  it('binds the given stores, so a connection saved via one method is visible via another', () => {
    const saved = pump.saveConnection({ name: 'Conn', authType: 'none' });

    expect(pump.listConnections()).toEqual([{ ...saved, status: {} }]);
  });

  it('isolates connections saved through a differently-constructed pump (different stores)', () => {
    pump.saveConnection({ name: 'Conn', authType: 'none' });

    const otherStubs = installGasStubs();
    const otherPump = createApiGasPump(
      otherStubs.PropertiesService.getScriptProperties(),
      otherStubs.PropertiesService.getUserProperties(),
      'other-script-id'
    );

    expect(otherPump.listConnections()).toEqual([]);
  });

  it('binds the given scriptId for getOAuth2CallbackUri', () => {
    expect(pump.getOAuth2CallbackUri()).toBe('https://script.google.com/macros/d/my-script-id/usercallback');
  });

  it('binds stores and scriptId together for a full connection -> query -> run round trip', () => {
    const connection = pump.saveConnection({ name: 'Conn', authType: 'none' });
    const query = pump.saveQuery({
      name: 'Q',
      connectionId: connection.id,
      endpoint: 'https://example.com/api',
      destination: 'MyDest',
    });
    pump.setQueryOrigin(query.id);

    expect(() => pump.runQuery(query.id)).not.toThrow();
    expect(stubs.ImportJSON.ImportJSONAdvanced).toHaveBeenCalled();
  });

  it('exposes showConnectionsSidebar/showQueriesSidebar/onOpen unbound (no stores/scriptId needed)', () => {
    pump.showConnectionsSidebar();
    pump.showQueriesSidebar();
    pump.onOpen();

    expect(stubs.SpreadsheetApp.getUi().showSidebar).toHaveBeenCalledTimes(2);
    expect(stubs.SpreadsheetApp.getUi().createMenu).toHaveBeenCalled();
  });

  it('binds stores for authCallback too, so it can reconstruct oauth2 connections before dispatching', () => {
    pump.saveConnection({
      id: 'oauth-conn',
      name: 'Conn',
      authType: 'oauth2',
      oauth2: {
        clientId: 'id',
        clientSecret: 'secret',
        authEndpoint: 'https://example.com/authorize',
        tokenEndpoint: 'https://example.com/token',
      },
    });

    const output = pump.authCallback({ parameter: {} });

    expect(output.getContent()).toContain('Success');
  });
});
