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
  });
});
