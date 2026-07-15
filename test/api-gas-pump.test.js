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
    expect(stubs.ImportJSON.parseJSONObject).toHaveBeenCalled();
  });

  it('exposes showConfigurationSidebar with no args (needs no stores/scriptId at all)', () => {
    pump.showConfigurationSidebar();

    expect(stubs.SpreadsheetApp.getUi().showSidebar).toHaveBeenCalledTimes(1);
  });

  it('exposes resolveQueryDestination as a direct passthrough (needs no stores/scriptId either)', () => {
    const result = pump.resolveQueryDestination({ rawValue: 'B7', queryName: 'My Query', currentDestination: null });

    expect(result).toEqual({ ok: true, destination: 'My_Query' });
  });

  it('exposes buildSpecialAskUrl as a direct passthrough (pure, no GAS dependency at all)', () => {
    const url = pump.buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      conditions: [{ property: 'Category', value: 'Foo' }],
    });

    expect(url).toBe(
      'https://wiki.example.com/w/index.php?title=Special:Ask&q=%5B%5BCategory%3A%3AFoo%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow&po='
    );
  });

  it('exposes buildSpecialAskUrlFromQuery as a direct passthrough (parses a free-text Ask query first)', () => {
    const url = pump.buildSpecialAskUrlFromQuery('https://wiki.example.com/w/index.php', '[[Category::Foo]]\n|?Name');

    expect(url).toBe(
      'https://wiki.example.com/w/index.php?title=Special:Ask&q=%5B%5BCategory%3A%3AFoo%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow&po=%3FName%0A'
    );
  });

  it('exposes generateWrapperCode, producing one wrapper per real pump method including itself', () => {
    const code = pump.generateWrapperCode();

    expect(code).toContain('var pump = ApiGasPump.createApiGasPump(');
    expect(code).toContain('function saveConnection(config) { return pump.saveConnection(config); }');
    expect(code).toContain('function generateWrapperCode() { return pump.generateWrapperCode(); }');
    Object.keys(pump).forEach((name) => {
      expect(code).toContain(`pump.${name}(`);
    });
    expect(() => new Function(code)).not.toThrow();
  });

  it('exposes depositWrapperCode, writing generateWrapperCode output one line per row into AGP!M2 (no AgpWrapperCode named range configured) with a toast confirmation', () => {
    const agpStubs = installGasStubs({ importJsonRows: [['id'], [1]], sheetNames: ['Sheet1', 'AGP'] });
    const agpPump = createApiGasPump(
      agpStubs.PropertiesService.getScriptProperties(),
      agpStubs.PropertiesService.getUserProperties(),
      'my-script-id'
    );
    const lines = agpPump.generateWrapperCode().split('\n');

    const result = agpPump.depositWrapperCode();

    expect(result).toEqual({ location: 'AGP!M2' });
    // M2 -> row 2, column 13.
    const destination = agpStubs.SpreadsheetApp.getActiveSpreadsheet()
      .getSheetByName('AGP')
      .getRange(2, 13, lines.length, 1);
    const writtenLines = destination.setValues.mock.calls[0][0].map(([line]) => line);
    expect(writtenLines).toContain('var pump = ApiGasPump.createApiGasPump(');
    expect(writtenLines).toContain('function depositWrapperCode() { return pump.depositWrapperCode(); }');
    expect(agpStubs.SpreadsheetApp.getActiveSpreadsheet().toast).toHaveBeenCalled();
  });

  it('binds stores into showStatusDialog too, so it can list connections/queries live', () => {
    pump.showStatusDialog();

    expect(stubs.SpreadsheetApp.getUi().showModalDialog).toHaveBeenCalledTimes(1);
  });

  it('binds stores into onOpen too, so it can list connections/queries while building the menu', () => {
    pump.onOpen();

    expect(stubs.SpreadsheetApp.getUi().createMenu).toHaveBeenCalledWith('ApiGasPump');
  });

  it('binds stores/scriptId into the numbered menu-item handlers', () => {
    const connection = pump.saveConnection({ name: 'Conn', authType: 'none' });
    const query = pump.saveQuery({
      name: 'Q',
      connectionId: connection.id,
      endpoint: 'https://example.com/api',
      destination: 'MyDest',
    });
    pump.setQueryOrigin(query.id);

    expect(() => pump.toggleConnection1()).not.toThrow();
    expect(() => pump.refreshQuery1()).not.toThrow();
    expect(stubs.ImportJSON.parseJSONObject).toHaveBeenCalled();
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
