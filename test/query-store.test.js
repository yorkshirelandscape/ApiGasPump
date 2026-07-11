import { deleteQuery, listQueries, saveQuery } from '../src/server/queries/queryStore.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('queryStore', () => {
  let stores;

  beforeEach(() => {
    stores = makeStores(installGasStubs());
  });

  it('starts empty', () => {
    expect(listQueries(stores)).toEqual([]);
  });

  it('saveQuery inserts a new query', () => {
    const config = { id: 'q-a', name: 'A', connectionId: 'conn-a', endpoint: 'https://example.com', destination: 'A' };

    saveQuery(config, stores);

    expect(listQueries(stores)).toEqual([config]);
  });

  it('saveQuery assigns a fresh UUID when no id is given, and returns it', () => {
    const saved = saveQuery({ name: 'No id yet', connectionId: 'conn-a', destination: 'Dest' }, stores);

    expect(saved.id).toEqual(expect.any(String));
    expect(saved.id).not.toBe('');
    expect(listQueries(stores)).toEqual([saved]);
  });

  it('saveQuery updates an existing query by id, in place', () => {
    saveQuery({ id: 'q-a', name: 'A', destination: 'DestA' }, stores);
    saveQuery({ id: 'q-b', name: 'B', destination: 'DestB' }, stores);

    saveQuery({ id: 'q-a', name: 'A2', destination: 'DestA' }, stores);

    const list = listQueries(stores);
    expect(list).toHaveLength(2);
    expect(list.find((q) => q.id === 'q-a').name).toBe('A2');
    expect(list.find((q) => q.id === 'q-b').name).toBe('B');
  });

  it('deleteQuery removes the query', () => {
    saveQuery({ id: 'q-a', name: 'A', destination: 'DestA' }, stores);

    deleteQuery('q-a', stores);

    expect(listQueries(stores)).toEqual([]);
  });
});
