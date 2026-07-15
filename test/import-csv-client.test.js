import { jest } from '@jest/globals';

import { ImportCsvClient } from '../src/server/api/ImportCsvClient.js';
import { installGasStubs } from './gas-stubs.js';

function fakeAuth(headers = { Authorization: 'Bearer fake' }) {
  return {
    getHeaders: jest.fn(() => headers),
    hasAccess: jest.fn(() => true),
    getAuthorizationUrl: jest.fn(() => null),
    reset: jest.fn(),
  };
}

describe('ImportCsvClient', () => {
  describe('run', () => {
    it('fetches the endpoint with merged auth headers and parses the CSV body', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a,b\n1,2\n3,4\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
        requestDefaults: { headers: { 'X-Default': 'default' } },
      });

      const result = client.run({ method: 'GET', buildRequest: () => ({}) });

      expect(result).toEqual([
        [
          ['a', 'b'],
          ['1', '2'],
          ['3', '4'],
        ],
      ]);
      const [url, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      expect(url).toBe('https://example.com/ask');
      expect(fetchOptions).toEqual({
        headers: { 'X-Default': 'default', Authorization: 'Bearer fake' },
        method: 'GET',
        muteHttpExceptions: true,
      });
    });

    it('sends a payload body when buildRequest returns one', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a\n1\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      client.run({ method: 'POST', buildRequest: () => ({ body: 'q=foo' }) });

      const [, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      expect(fetchOptions.payload).toBe('q=foo');
    });

    it('handles quoted fields with embedded commas from a real-shaped response', () => {
      installGasStubs({
        urlFetchResponses: [{ text: 'name,tags\n"Hellknight Hill","Path,Age of Ashes"\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      const [rows] = client.run({ method: 'GET', buildRequest: () => ({}) });

      expect(rows).toEqual([
        ['name', 'tags'],
        ['Hellknight Hill', 'Path,Age of Ashes'],
      ]);
    });

    it('throws a clear error on a non-2xx status instead of trying to parse the error body as CSV', () => {
      installGasStubs({
        urlFetchResponses: [{ status: 503, text: 'Service Unavailable' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      expect(() => client.run({ method: 'GET', buildRequest: () => ({}) })).toThrow(
        /request to https:\/\/example\.com\/ask failed with status 503: Service Unavailable/
      );
    });

    it('throws a clear error when a 200 response is actually an HTML page (e.g. a WAF block/challenge page)', () => {
      installGasStubs({
        urlFetchResponses: [
          { status: 200, text: '<!DOCTYPE html><html><body>Attention Required! Cloudflare</body></html>' },
        ],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      expect(() => client.run({ method: 'GET', buildRequest: () => ({}) })).toThrow(
        /expected CSV from https:\/\/example\.com\/ask but got what looks like an HTML page/
      );
    });

    it('truncates a very long error body to a readable snippet', () => {
      installGasStubs({
        urlFetchResponses: [{ status: 500, text: 'x'.repeat(1000) }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      try {
        client.run({ method: 'GET', buildRequest: () => ({}) });
        throw new Error('expected client.run to throw');
      } catch (e) {
        expect(e.message).toContain('x'.repeat(500));
        expect(e.message).not.toContain('x'.repeat(501));
      }
    });
  });

  describe('run - pagination', () => {
    it('fetches subsequent pages with an incrementing offset, dropping repeated header rows, until a short page', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a,b\n1,2\n3,4\n' }, { text: 'a,b\n5,6\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      const [rows] = client.run({
        method: 'GET',
        buildRequest: () => ({ pagination: { param: 'offset', style: 'offset', pageSize: 2, start: 0 } }),
      });

      expect(rows).toEqual([
        ['a', 'b'],
        ['1', '2'],
        ['3', '4'],
        ['5', '6'],
      ]);
      expect(stubs.UrlFetchApp.fetch.mock.calls[0][0]).toBe('https://example.com/ask?offset=0');
      expect(stubs.UrlFetchApp.fetch.mock.calls[1][0]).toBe('https://example.com/ask?offset=2');
    });

    it('advances a "page" style pagination param by 1 instead of by pageSize', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a\n1\n2\n' }, { text: 'a\n3\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      client.run({
        method: 'GET',
        buildRequest: () => ({ pagination: { param: 'page', style: 'page', pageSize: 2, start: 1 } }),
      });

      expect(stubs.UrlFetchApp.fetch.mock.calls[0][0]).toBe('https://example.com/ask?page=1');
      expect(stubs.UrlFetchApp.fetch.mock.calls[1][0]).toBe('https://example.com/ask?page=2');
    });

    it('stops immediately when the very first page is already short', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a,b\n1,2\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      const [rows] = client.run({
        method: 'GET',
        buildRequest: () => ({ pagination: { param: 'offset', style: 'offset', pageSize: 500, start: 0 } }),
      });

      expect(rows).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
      expect(stubs.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
    });

    it('throws once MAX_PAGES is exceeded rather than looping indefinitely', () => {
      const responses = Array.from({ length: ImportCsvClient.MAX_PAGES + 1 }, () => ({ text: 'a\n1\n2\n' }));
      installGasStubs({ urlFetchResponses: responses });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      expect(() =>
        client.run({
          method: 'GET',
          buildRequest: () => ({ pagination: { param: 'offset', style: 'offset', pageSize: 2, start: 0 } }),
        })
      ).toThrow(/exceeded 100 pages/);
    });

    it('makes exactly one request when buildRequest returns no pagination config (regression guard)', () => {
      const stubs = installGasStubs({
        urlFetchResponses: [{ text: 'a,b\n1,2\n' }],
      });
      const client = new ImportCsvClient({
        id: 'test',
        baseEndpoint: 'https://example.com/ask',
        auth: fakeAuth(),
      });

      client.run({ method: 'GET', buildRequest: () => ({}) });

      expect(stubs.UrlFetchApp.fetch).toHaveBeenCalledTimes(1);
      expect(stubs.UrlFetchApp.fetch.mock.calls[0][0]).toBe('https://example.com/ask');
    });
  });
});
