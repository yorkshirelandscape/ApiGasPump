import { saveConnection } from '../src/server/connections/connectionStore.js';
import {
  listConnectionsForPicker,
  listQueries,
  runAllQueries,
  runQuery,
  saveQuery,
  setQueryOrigin,
} from '../src/server/queries.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('queries server functions', () => {
  let stores;
  let spreadsheetApp;
  let importJson;

  beforeEach(() => {
    const stubs = installGasStubs({ importJsonRows: [['id'], [1]] });
    stores = makeStores(stubs);
    spreadsheetApp = stubs.SpreadsheetApp;
    importJson = stubs.ImportJSON;
  });

  it('listConnectionsForPicker returns a minimal {id, name, authType} shape', () => {
    saveConnection({ id: 'conn-1', name: 'My Conn', authType: 'none', extra: 'not exposed' }, stores);

    expect(listConnectionsForPicker(stores)).toEqual([{ id: 'conn-1', name: 'My Conn', authType: 'none' }]);
  });

  it('runQuery throws for an unknown query id', () => {
    expect(() => runQuery('missing', stores, 'fake-script-id')).toThrow(/No query found/);
  });

  it('runQuery throws when the referenced connection no longer exists', () => {
    saveQuery(
      { id: 'q-1', name: 'Q', connectionId: 'missing-conn', endpoint: 'https://example.com', destination: 'Dest' },
      stores
    );

    expect(() => runQuery('q-1', stores, 'fake-script-id')).toThrow(/No connection found/);
  });

  it('runQuery executes the query and writes the result to its destination', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const query = saveQuery(
      {
        name: 'Q',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/api',
        destination: 'MyDest',
      },
      stores
    );
    setQueryOrigin(query.id, stores);

    runQuery(query.id, stores, 'fake-script-id');

    expect(importJson.parseJSONObject).toHaveBeenCalled();
    const workbook = spreadsheetApp.getActiveSpreadsheet();
    const namedRange = workbook.getNamedRanges().find((r) => r.getName() === 'MyDest');
    expect(namedRange.getRange().setValues).toHaveBeenCalledWith([['id'], [1]]);
  });

  it('runQuery records lastRunAt on a genuine success', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const query = saveQuery(
      { name: 'Q', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'MyDest' },
      stores
    );
    setQueryOrigin(query.id, stores);

    runQuery(query.id, stores, 'fake-script-id');

    const [updated] = listQueries(stores);
    expect(updated.lastRunAt).toEqual(expect.any(Number));
  });

  it('does not record lastRunAt when the connection is not authorized yet', () => {
    saveConnection({ id: 'conn-oauth', name: 'Conn', authType: 'oauth2', oauth2: { clientId: 'x' } }, stores);
    const query = saveQuery(
      { name: 'Q', connectionId: 'conn-oauth', endpoint: 'https://example.com/api', destination: 'MyDest' },
      stores
    );
    setQueryOrigin(query.id, stores);
    installGasStubs({ oauth2: { hasAccess: false } });

    runQuery(query.id, stores, 'fake-script-id');

    const [updated] = listQueries(stores);
    expect(updated.lastRunAt).toBeUndefined();
  });

  it('listQueries returns persisted query configs', () => {
    saveQuery({ id: 'q-1', name: 'Q1', destination: 'D1' }, stores);

    expect(listQueries(stores)).toEqual([{ id: 'q-1', name: 'Q1', destination: 'D1' }]);
  });

  it('runAllQueries runs every query, one failure not blocking the others', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const good = saveQuery(
      { name: 'Good', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'GoodDest' },
      stores
    );
    const bad = saveQuery(
      { name: 'Bad', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'BadDest' },
      stores
    );
    setQueryOrigin(good.id, stores);
    // Deliberately not calling setQueryOrigin for `bad`, so it has no
    // destination range set and runJob throws for it specifically.

    const errors = runAllQueries(stores, 'fake-script-id');

    expect(errors).toHaveLength(1);
    expect(errors[0].id).toBe(bad.id);
  });

  it('runAllQueries records lastRunAt only for queries that actually succeeded', () => {
    saveConnection({ id: 'conn-1', name: 'Conn', authType: 'none' }, stores);
    const good = saveQuery(
      { name: 'Good', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'GoodDest' },
      stores
    );
    const bad = saveQuery(
      { name: 'Bad', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'BadDest' },
      stores
    );
    setQueryOrigin(good.id, stores);

    runAllQueries(stores, 'fake-script-id');

    const byId = Object.fromEntries(listQueries(stores).map((q) => [q.id, q]));
    expect(byId[good.id].lastRunAt).toEqual(expect.any(Number));
    expect(byId[bad.id].lastRunAt).toBeUndefined();
  });
});
