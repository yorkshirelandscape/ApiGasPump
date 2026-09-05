import { jest } from '@jest/globals';

import { ImportJsonClient } from '../src/server/api/ImportJsonClient.js';
import { installGasStubs } from './gas-stubs.js';

function fakeAuth(headers = { Authorization: 'Bearer fake' }) {
  return {
    getHeaders: jest.fn(() => headers),
    hasAccess: jest.fn(() => true),
    getAuthorizationUrl: jest.fn(() => null),
    reset: jest.fn(),
  };
}

describe('ImportJsonClient', () => {
  let stubs;
  let importJson;

  beforeEach(() => {
    stubs = installGasStubs({
      importJsonRows: [
        ['a', 'b'],
        [1, 2],
      ],
    });
    importJson = stubs.ImportJSON;
  });

  describe('request', () => {
    it('fetches the endpoint and delegates the parsed response to ImportJSON.parseJSONObject', () => {
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
        requestDefaults: { headers: { 'X-Default': 'default' } },
      });

      const result = client.request({
        method: 'POST',
        body: '{"query":"{ x }"}',
        query: '/data',
        options: 'noHeaders',
      });

      expect(result).toEqual([
        ['a', 'b'],
        [1, 2],
      ]);
      const [url, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      expect(url).toBe('https://example.com/graphql');
      expect(fetchOptions).toEqual({
        headers: { 'X-Default': 'default', Authorization: 'Bearer fake' },
        method: 'POST',
        muteHttpExceptions: true,
        contentType: 'application/json',
        payload: '{"query":"{ x }"}',
      });
      const [rootObject, query, options, includeFunc, transformFunc] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual({});
      expect(query).toBe('/data');
      expect(options).toBe('noHeaders');
      expect(includeFunc).toBe(importJson.includeXPath);
      expect(transformFunc).toBe(importJson.defaultTransform);
    });

    it('lets requestDefaults override the default JSON contentType for a body', () => {
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/api',
        auth: fakeAuth(),
        requestDefaults: { contentType: 'application/x-www-form-urlencoded' },
      });

      client.request({ method: 'POST', body: 'a=1&b=2' });

      const [, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      expect(fetchOptions.contentType).toBe('application/x-www-form-urlencoded');
    });

    it('defaults to GET with no body when not specified', () => {
      const client = new ImportJsonClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });

      client.request();

      const [, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      const [, query, options] = importJson.parseJSONObject.mock.calls[0];
      expect(fetchOptions.method).toBe('GET');
      expect(fetchOptions.payload).toBeUndefined();
      expect(query).toBe('/');
      expect(options).toBe('');
    });

    it('navigates rootPath before handing the response to ImportJSON, unwrapping a GraphQL-style envelope', () => {
      stubs = installGasStubs({
        importJsonRows: [['id'], [1]],
        urlFetchResponses: [{ text: JSON.stringify({ data: { mySessions: { edges: [{ id: 1 }, { id: 2 }] } } }) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request({ rootPath: 'data/mySessions/edges' });

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('throws a clear error when rootPath does not match the response shape', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify({ data: {} }) }],
      });
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      expect(() => client.request({ rootPath: 'data/mySessions/edges' })).toThrow(/missing "mySessions"/);
    });

    it('expandArrays is on by default: leaves the top-level record list as a real array, one row per element', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ id: 1 }, { id: 2 }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(Array.isArray(rootObject)).toBe(true);
      expect(rootObject).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('collapses an ordinary nested field to just its own leaf name, regardless of depth', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ id: 1, slot: { venue: { name: 'Hall A' } } }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ id: 1, name: 'Hall A' }]);
    });

    it("pivots an array field's scalar elements into field.# columns", () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ id: 1, tags: ['x', 'y'] }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ id: 1, 'tags.1': 'x', 'tags.2': 'y' }]);
    });

    it("pivots an array field's object elements into parent.# columns when every element is single-property", () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify([
              { id: 1, players: [{ name: 'A' }, { name: 'B' }] },
              { id: 2, players: [{ name: 'C' }] },
            ]),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([
        { id: 1, 'players.1': 'A', 'players.2': 'B' },
        { id: 2, 'players.1': 'C' },
      ]);
    });

    it('keeps the parent.#.field form when even one element anywhere in the whole dataset has an extra property', () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify([{ players: [{ name: 'A' }] }, { players: [{ name: 'B', title: 'Captain' }] }]),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ 'players.1.name': 'A' }, { 'players.1.name': 'B', 'players.1.title': 'Captain' }]);
    });

    it("lets an array element's field claim the bare parent.# slot when its key matches the array's own field name, qualifying only its siblings", () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify([
              {
                id: 1,
                link: [
                  { link: 'Warhorn', url: 'https://warhorn.example/1' },
                  { link: 'Discord', url: 'https://discord.example/2' },
                ],
              },
            ]),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([
        {
          id: 1,
          'link.1': 'Warhorn',
          'link.1.url': 'https://warhorn.example/1',
          'link.2': 'Discord',
          'link.2.url': 'https://discord.example/2',
        },
      ]);
    });

    it('composes prefixes through a nested array inside a pivoted array element', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ players: [{ name: 'A', tags: ['x', 'y'] }] }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ 'players.1.name': 'A', 'players.1.tags.1': 'x', 'players.1.tags.2': 'y' }]);
    });

    it('resolves colliding leaf names by qualifying with the immediate parent, simplified since each parent is single-property', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ event: { name: 'Con' }, venue: { name: 'Hall A' } }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ event: 'Con', venue: 'Hall A' }]);
    });

    it('a field sitting directly on the record always keeps the bare name; a colliding nested field yields to it', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ name: 'Friday Night', venue: { name: 'Hall A' } }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ name: 'Friday Night', venue: 'Hall A' }]);
    });

    it('opts out of expansion with expandArrays: false, keeping ImportJSON-native nested structure/headers', () => {
      stubs = installGasStubs({
        urlFetchResponses: [{ text: JSON.stringify([{ id: 1, players: [{ name: 'A' }] }]) }],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request({ expandArrays: false });

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ id: 1, players: [{ name: 'A' }] }]);
    });

    it('strips the leading slash rawHeaders otherwise leaves on every header', () => {
      stubs = installGasStubs({
        importJsonRows: [
          ['/name', '/players.1.name'],
          ['Friday', 'A'],
        ],
      });
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      const result = client.request({ options: 'rawHeaders' });

      expect(result[0]).toEqual(['name', 'players.1.name']);
      expect(result[1]).toEqual(['Friday', 'A']);
    });

    it('leaves rows untouched when noHeaders means there is no header row to strip', () => {
      stubs = installGasStubs({
        importJsonRows: [['/not/a/header', 'A']],
      });
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      const result = client.request({ options: 'rawHeaders,noHeaders' });

      expect(result[0]).toEqual(['/not/a/header', 'A']);
    });

    it("groups an array family's columns together (sorted by index, then field) even when a later element is only discovered on a later record", () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify([
              { links: [{ text: 'a', url: 'b' }], foo: 1, bar: 2 },
              {
                links: [
                  { text: 'c', url: 'd' },
                  { text: 'e', url: 'f' },
                ],
                foo: 3,
                bar: 4,
              },
            ]),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      const expectedOrder = ['links.1.text', 'links.1.url', 'links.2.text', 'links.2.url', 'foo', 'bar'];
      expect(Object.keys(rootObject[0])).toEqual(expectedOrder);
      expect(Object.keys(rootObject[1])).toEqual(expectedOrder);
      expect(rootObject[0]).toMatchObject({ 'links.1.text': 'a', 'links.1.url': 'b', foo: 1, bar: 2 });
      expect(rootObject[0]['links.2.text']).toBeUndefined();
      expect(rootObject[1]).toMatchObject({
        'links.1.text': 'c',
        'links.1.url': 'd',
        'links.2.text': 'e',
        'links.2.url': 'f',
        foo: 3,
        bar: 4,
      });
    });

    it('keeps an array family at its natural position even when only a later record actually has elements', () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify([
              { id: 1, links: [], foo: 1 },
              { id: 2, links: [{ text: 'a', url: 'b' }], foo: 2 },
            ]),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });

      client.request();

      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      // "links" sits between "id" and "foo" in the query - it should
      // stay there, not get bumped after "foo" just because the first
      // record's links array happened to be empty.
      const expectedOrder = ['id', 'links.1.text', 'links.1.url', 'foo'];
      expect(Object.keys(rootObject[0])).toEqual(expectedOrder);
      expect(Object.keys(rootObject[1])).toEqual(expectedOrder);
    });
  });

  describe('run', () => {
    it('returns a single-element array wrapping the flattened rows', () => {
      const client = new ImportJsonClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });
      const buildRequest = jest.fn(() => ({ query: '/items', options: 'allHeaders' }));

      const pages = client.run({ method: 'GET', buildRequest }, { foo: 'bar' });

      expect(pages).toEqual([
        [
          ['a', 'b'],
          [1, 2],
        ],
      ]);
      expect(buildRequest).toHaveBeenCalledWith({ foo: 'bar' });
    });

    it('does not paginate when paginationPageInfoPath is unset - single fetch, same as before', () => {
      const client = new ImportJsonClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });
      const buildRequest = jest.fn(() => ({ query: '/', options: '', rootPath: '' }));

      client.run({ method: 'GET', buildRequest });

      expect(stubs.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
    });

    it('loops pages via paginationPageInfoPath/paginationCursorVariable, concatenating records before flattening', () => {
      stubs = installGasStubs({
        urlFetchResponses: [
          {
            text: JSON.stringify({
              data: {
                sessions: {
                  edges: [{ id: 1 }],
                  pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
                },
              },
            }),
          },
          {
            text: JSON.stringify({
              data: {
                sessions: {
                  edges: [{ id: 2 }],
                  pageInfo: { hasNextPage: false, endCursor: 'cursor-2' },
                },
              },
            }),
          },
        ],
      });
      importJson = stubs.ImportJSON;
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });
      const buildRequest = jest.fn(() => ({
        body: JSON.stringify({ query: '{ x }', variables: { after: null } }),
        query: '/',
        options: '',
        rootPath: 'data/sessions/edges',
        paginationPageInfoPath: 'data/sessions/pageInfo',
        paginationCursorVariable: 'after',
      }));

      client.run({ method: 'POST', buildRequest });

      expect(stubs.UrlFetchApp.fetch).toHaveBeenCalledTimes(2);
      const secondCallBody = JSON.parse(stubs.UrlFetchApp.fetch.mock.calls[1][1].payload);
      expect(secondCallBody.variables.after).toBe('cursor-1');
      const [rootObject] = importJson.parseJSONObject.mock.calls[0];
      expect(rootObject).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('throws if paginationPageInfoPath is set without paginationCursorVariable', () => {
      const client = new ImportJsonClient({
        id: 'test',
        baseEndpoint: 'https://example.com/graphql',
        auth: fakeAuth(),
      });
      const buildRequest = jest.fn(() => ({
        query: '/',
        options: '',
        rootPath: '',
        paginationPageInfoPath: 'data/sessions/pageInfo',
      }));

      expect(() => client.run({ method: 'POST', buildRequest })).toThrow(/both are required together/);
    });
  });
});
