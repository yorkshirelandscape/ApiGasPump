import { jest } from '@jest/globals';

import { ApiClient } from '../src/server/api/ApiClient.js';
import { installGasStubs } from './gas-stubs.js';

function fakeAuth(headers = { Authorization: 'Bearer fake' }) {
  return {
    getHeaders: jest.fn(() => headers),
    hasAccess: jest.fn(() => true),
    getAuthorizationUrl: jest.fn(() => null),
    reset: jest.fn(),
  };
}

describe('ApiClient', () => {
  let urlFetchApp;

  beforeEach(() => {
    urlFetchApp = installGasStubs().UrlFetchApp;
  });

  describe('request', () => {
    it('merges requestDefaults, auth, and per-call headers, with per-call taking precedence', () => {
      urlFetchApp.fetch.mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => '{"ok":true}' });
      const auth = fakeAuth({ Authorization: 'Bearer fake', 'X-Shared': 'auth' });
      const client = new ApiClient({
        id: 'test',
        baseEndpoint: 'https://example.com/api',
        auth,
        requestDefaults: { headers: { 'X-Default': 'default', 'X-Shared': 'default' } },
      });

      const result = client.request({ headers: { 'X-Shared': 'call' } });

      expect(result).toEqual({ ok: true });
      const [url, options] = urlFetchApp.fetch.mock.calls[0];
      expect(url).toBe('https://example.com/api');
      expect(options.headers).toEqual({
        'X-Default': 'default',
        Authorization: 'Bearer fake',
        'X-Shared': 'call',
      });
    });

    it('appends path and query params to the base endpoint', () => {
      urlFetchApp.fetch.mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => '{}' });
      const client = new ApiClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });

      client.request({ path: 'search', query: { q: 'hello world', page: 2 } });

      const [url] = urlFetchApp.fetch.mock.calls[0];
      expect(url).toBe('https://example.com/api/search?q=hello%20world&page=2');
    });

    it('JSON-encodes a non-string body and sets contentType', () => {
      urlFetchApp.fetch.mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => '{}' });
      const client = new ApiClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });

      client.request({ method: 'POST', body: { query: 'x' } });

      const [, options] = urlFetchApp.fetch.mock.calls[0];
      expect(options.payload).toBe(JSON.stringify({ query: 'x' }));
      expect(options.contentType).toBe('application/json');
    });

    it('throws on a non-2xx response', () => {
      urlFetchApp.fetch.mockReturnValueOnce({ getResponseCode: () => 500, getContentText: () => 'boom' });
      const client = new ApiClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });

      expect(() => client.request()).toThrow(/500/);
    });
  });

  describe('run', () => {
    it('follows pagination until paginate() reports no next page', () => {
      urlFetchApp.fetch
        .mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ page: 1 }) })
        .mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ page: 2 }) });

      const client = new ApiClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });
      const buildRequest = jest.fn((vars) => ({ query: { cursor: vars.cursor ?? null } }));
      const paginate = jest.fn((response) =>
        response.page === 1 ? { hasNext: true, nextVars: { cursor: 'abc' } } : null,
      );

      const pages = client.run({ id: 'q', method: 'GET', buildRequest, paginate }, {});

      expect(pages).toEqual([{ page: 1 }, { page: 2 }]);
      expect(buildRequest).toHaveBeenNthCalledWith(1, {});
      expect(buildRequest).toHaveBeenNthCalledWith(2, { cursor: 'abc' });
    });

    it('returns a single page when paginate is omitted', () => {
      urlFetchApp.fetch.mockReturnValueOnce({ getResponseCode: () => 200, getContentText: () => '{"a":1}' });
      const client = new ApiClient({ id: 'test', baseEndpoint: 'https://example.com/api', auth: fakeAuth() });

      const pages = client.run({ id: 'q', method: 'GET', buildRequest: () => ({}) });

      expect(pages).toEqual([{ a: 1 }]);
    });
  });
});
