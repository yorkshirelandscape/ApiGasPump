import { saveConnection } from '../src/server/connections/connectionStore.js';
import { onOpen, refreshApiData, showConfigurationSidebar } from '../src/server/menu.js';
import { saveQuery, setQueryOrigin } from '../src/server/queries.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('menu', () => {
  let stubs;
  let stores;

  beforeEach(() => {
    stubs = installGasStubs({ importJsonRows: [['id'], [1]] });
    stores = makeStores(stubs);
  });

  it('onOpen builds the ApiGasPump menu', () => {
    onOpen();

    expect(stubs.SpreadsheetApp.getUi().createMenu).toHaveBeenCalledWith('ApiGasPump');
  });

  it('showConfigurationSidebar shows the configuration.html file in a sidebar', () => {
    showConfigurationSidebar();

    expect(stubs.HtmlService.createHtmlOutputFromFile).toHaveBeenCalledWith('configuration');
    expect(stubs.SpreadsheetApp.getUi().showSidebar).toHaveBeenCalled();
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
    expect(stubs.ImportJSON.ImportJSONAdvanced).toHaveBeenCalled();
  });
});
