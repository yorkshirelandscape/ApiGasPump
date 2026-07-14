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
  });
});
