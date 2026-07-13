import { saveConnection } from '../src/server/connections/connectionStore.js';
import {
  onOpen,
  refreshApiData,
  refreshQuery1,
  showConfigurationSidebar,
  showStatusDialog,
  toggleConnection1,
} from '../src/server/menu.js';
import { listQueries, saveQuery, setQueryOrigin } from '../src/server/queries.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('menu', () => {
  let stubs;
  let stores;

  beforeEach(() => {
    stubs = installGasStubs({ importJsonRows: [['id'], [1]] });
    stores = makeStores(stubs);
  });

  function topLevelMenu() {
    // createMenu() is called once per menu/submenu built - the very
    // first call is always the top-level "ApiGasPump" menu itself.
    return stubs.SpreadsheetApp.getUi().createMenu.mock.results[0].value;
  }

  function subMenuNamed(name) {
    const match = topLevelMenu().items.find((item) => item.type === 'submenu' && item.subMenu.name === name);
    return match?.subMenu;
  }

  it('onOpen builds the ApiGasPump menu', () => {
    onOpen(stores);

    expect(stubs.SpreadsheetApp.getUi().createMenu).toHaveBeenCalledWith('ApiGasPump');
    expect(topLevelMenu().addToUi).toHaveBeenCalled();
  });

  it('shows only Configure... when nothing is configured yet', () => {
    onOpen(stores);

    expect(subMenuNamed('Connections')).toBeUndefined();
    expect(subMenuNamed('Queries')).toBeUndefined();
    expect(topLevelMenu().items.map((item) => item.caption)).toEqual(['Configure...']);
  });

  it('lists the Queries submenu before Connections', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    saveQuery({ id: 'q-1', name: 'Q', connectionId: 'conn-1', destination: 'D1' }, stores);

    onOpen(stores);

    const submenuNames = topLevelMenu()
      .items.filter((item) => item.type === 'submenu')
      .map((item) => item.subMenu.name);
    expect(submenuNames).toEqual(['Queries', 'Connections']);
  });

  it('lists each connection by name only (no status icon - see "Show status..."), and skips "Refresh all" with no queries', () => {
    saveConnection({ id: 'conn-oauth', name: 'Warhorn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);
    saveConnection({ id: 'conn-header', name: 'SMW', authType: 'header', headerName: 'X-Api-Key' }, stores);
    saveConnection({ id: 'conn-public', name: 'Public API', authType: 'none' }, stores);

    onOpen(stores);

    const captions = subMenuNamed('Connections').items.map((item) => item.caption);
    expect(captions).toEqual(['Warhorn', 'SMW', 'Public API']);
    expect(topLevelMenu().items.map((item) => item.caption)).not.toContain('Refresh all');
  });

  it('lists each query by name only (no "last refreshed" label - see "Show status...")', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    saveQuery({ id: 'q-1', name: 'Fresh', connectionId: 'conn-1', destination: 'D1', lastRunAt: Date.now() }, stores);
    saveQuery({ id: 'q-2', name: 'Stale', connectionId: 'conn-1', destination: 'D2' }, stores);

    onOpen(stores);

    const captions = subMenuNamed('Queries').items.map((item) => item.caption);
    expect(captions).toEqual(['Fresh', 'Stale']);
  });

  it('shows "Refresh all" only when both connections and queries exist', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    saveQuery({ id: 'q-1', name: 'Q', connectionId: 'conn-1', destination: 'D1' }, stores);

    onOpen(stores);

    expect(topLevelMenu().items.map((item) => item.caption)).toEqual([
      undefined,
      undefined,
      'Show status...',
      'Refresh all',
      'Configure...',
    ]);
  });

  it('caps individually-listed connections at 5, adding a "More..." item beyond that', () => {
    for (let i = 1; i <= 6; i++) {
      saveConnection({ id: `conn-${i}`, name: `Conn ${i}`, authType: 'none' }, stores);
    }

    onOpen(stores);

    const items = subMenuNamed('Connections').items;
    expect(items).toHaveLength(6);
    expect(items.slice(0, 5).map((item) => item.functionName)).toEqual([
      'toggleConnection1',
      'toggleConnection2',
      'toggleConnection3',
      'toggleConnection4',
      'toggleConnection5',
    ]);
    expect(items[5]).toEqual({ type: 'item', caption: 'More...', functionName: 'showConfigurationSidebar' });
  });

  it('showConfigurationSidebar shows the configuration.html file in a sidebar', () => {
    showConfigurationSidebar();

    expect(stubs.HtmlService.createHtmlOutputFromFile).toHaveBeenCalledWith('configuration');
    expect(stubs.SpreadsheetApp.getUi().showSidebar).toHaveBeenCalled();
  });

  it('hides "Show status..." when nothing is configured', () => {
    onOpen(stores);

    expect(topLevelMenu().items.map((item) => item.caption)).not.toContain('Show status...');
  });

  it('shows "Show status..." once a connection or query exists', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);

    onOpen(stores);

    expect(topLevelMenu().items.map((item) => item.caption)).toContain('Show status...');
  });

  it("showStatusDialog shows a live-computed modal, not the menu's own (possibly stale) captions", () => {
    saveConnection({ id: 'conn-1', name: 'Warhorn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);
    saveQuery({ id: 'q-1', name: 'Fresh', connectionId: 'conn-1', destination: 'D1', lastRunAt: Date.now() }, stores);
    saveQuery({ id: 'q-2', name: 'Stale', connectionId: 'conn-1', destination: 'D2' }, stores);

    showStatusDialog(stores);

    expect(stubs.SpreadsheetApp.getUi().showModalDialog).toHaveBeenCalledTimes(1);
    const [output, title] = stubs.SpreadsheetApp.getUi().showModalDialog.mock.calls[0];
    expect(title).toBe('ApiGasPump Status');
    const html = output.getContent();
    expect(html).toContain('Warhorn');
    expect(html).toContain('🟢');
    expect(html).toContain('Fresh');
    expect(html).toContain('<1m');
    expect(html).toContain('Stale');
    expect(html).toContain('N/A');
    expect(html.indexOf('<h3>Queries</h3>')).toBeLessThan(html.indexOf('<h3>Connections</h3>'));
  });

  it('showStatusDialog shows 🔴 for an OAuth2 connection with no stored token', () => {
    stubs = installGasStubs({ oauth2: { hasAccess: false } });
    stores = makeStores(stubs);
    saveConnection({ id: 'conn-1', name: 'Warhorn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);

    showStatusDialog(stores);

    const [output] = stubs.SpreadsheetApp.getUi().showModalDialog.mock.calls[0];
    expect(output.getContent()).toContain('🔴');
  });

  it('showStatusDialog HTML-escapes connection/query names to avoid injecting markup', () => {
    saveConnection({ id: 'conn-1', name: '<b>evil</b>', authType: 'none' }, stores);

    showStatusDialog(stores);

    const [output] = stubs.SpreadsheetApp.getUi().showModalDialog.mock.calls[0];
    const html = output.getContent();
    expect(html).not.toContain('<b>evil</b>');
    expect(html).toContain('&lt;b&gt;evil&lt;/b&gt;');
  });

  it('showStatusDialog shows a friendly empty message for whichever of connections/queries has none', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);

    showStatusDialog(stores);

    const [output] = stubs.SpreadsheetApp.getUi().showModalDialog.mock.calls[0];
    expect(output.getContent()).toContain('No queries configured.');
  });

  it('refreshApiData delegates to runAllQueries with the given stores/scriptId', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const query = saveQuery(
      { name: 'Q', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'Dest' },
      stores
    );
    setQueryOrigin(query.id, stores);

    const errors = refreshApiData(stores, 'fake-script-id');

    expect(errors).toEqual([]);
    expect(stubs.ImportJSON.parseJSONObject).toHaveBeenCalled();
  });

  it('toggleConnection1 acts on the first connection in listConnections() order', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);

    toggleConnection1(stores);

    // Not currently authorized (default stub hasAccess: true, but no
    // service was ever built for this id until toggle ran) - either
    // way, it should have reached the OAuth2 service, not thrown.
    expect(stubs.OAuth2.createService).toHaveBeenCalledWith('conn-1');
  });

  it('refreshQuery1 runs the first query in listQueries() order and records lastRunAt', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const query = saveQuery(
      { name: 'Q', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'Dest' },
      stores
    );
    setQueryOrigin(query.id, stores);

    refreshQuery1(stores, 'fake-script-id');

    const [updated] = listQueries(stores);
    expect(updated.lastRunAt).toEqual(expect.any(Number));
  });

  it('does nothing when clicked past the end of the current list (e.g. an item was deleted)', () => {
    expect(() => toggleConnection1(stores)).not.toThrow();
    expect(() => refreshQuery1(stores, 'fake-script-id')).not.toThrow();
  });
});
