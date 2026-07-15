import { jest } from '@jest/globals';

import { ImportXmlClient } from '../src/server/api/ImportXmlClient.js';
import { installGasStubs } from './gas-stubs.js';

function fakeAuth(headers = { Authorization: 'Bearer fake' }) {
  return {
    getHeaders: jest.fn(() => headers),
    hasAccess: jest.fn(() => true),
    getAuthorizationUrl: jest.fn(() => null),
    reset: jest.fn(),
  };
}

// Minimal stand-ins for what a real XmlService.parse(text) would have
// produced - not a real parser, just enough of the Document/Element
// shape (getName/getChildren/getText) ImportXmlClient actually reads.
function element(name, { children = [], text = '' } = {}) {
  return {
    getName: () => name,
    getChildren: () => children,
    getText: () => text,
  };
}

function xmlDocument(root) {
  return { getRootElement: () => root };
}

function buildQueryDef(recordPath, { method = 'GET', body = null } = {}) {
  return { method, buildRequest: () => ({ body, recordPath }) };
}

describe('ImportXmlClient', () => {
  describe('run', () => {
    it('fetches the endpoint with merged auth headers', () => {
      const feed = xmlDocument(
        element('rss', {
          children: [
            element('channel', {
              children: [element('item', { children: [element('title', { text: 'A' })] })],
            }),
          ],
        })
      );
      const stubs = installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
        requestDefaults: { headers: { 'X-Default': 'default' } },
      });

      client.run(buildQueryDef('channel/item'));

      const [url, fetchOptions] = stubs.UrlFetchApp.fetch.mock.calls[0];
      expect(url).toBe('https://example.com/feed.xml');
      expect(fetchOptions).toEqual({
        headers: { 'X-Default': 'default', Authorization: 'Bearer fake' },
        method: 'GET',
        muteHttpExceptions: true,
      });
    });

    it('extracts RSS-shaped items, numbering a repeated tag and union-filling a column a later item lacks', () => {
      const feed = xmlDocument(
        element('rss', {
          children: [
            element('channel', {
              children: [
                element('item', {
                  children: [
                    element('title', { text: 'Item A' }),
                    element('link', { text: 'https://example.com/a' }),
                    element('category', { text: 'News' }),
                    element('category', { text: 'Tech' }),
                  ],
                }),
                element('item', {
                  children: [element('title', { text: 'Item B' }), element('link', { text: 'https://example.com/b' })],
                }),
              ],
            }),
          ],
        })
      );
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      const [rows] = client.run(buildQueryDef('channel/item'));

      expect(rows).toEqual([
        ['title', 'link', 'category.1', 'category.2'],
        ['Item A', 'https://example.com/a', 'News', 'Tech'],
        ['Item B', 'https://example.com/b', undefined, undefined],
      ]);
    });

    it('extracts Atom-shaped entries via a single-segment record path (no intermediate wrapper)', () => {
      const feed = xmlDocument(
        element('feed', {
          children: [
            element('entry', {
              children: [element('title', { text: 'X' }), element('id', { text: 'idX' })],
            }),
            element('entry', {
              children: [element('title', { text: 'Y' }), element('id', { text: 'idY' })],
            }),
          ],
        })
      );
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/atom.xml',
        auth: fakeAuth(),
      });

      const [rows] = client.run(buildQueryDef('entry'));

      expect(rows).toEqual([
        ['title', 'id'],
        ['X', 'idX'],
        ['Y', 'idY'],
      ]);
    });

    it('throws a clear error on a non-2xx status', () => {
      installGasStubs({ urlFetchResponses: [{ status: 503, text: 'Service Unavailable' }] });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      expect(() => client.run(buildQueryDef('channel/item'))).toThrow(
        /request to https:\/\/example\.com\/feed\.xml failed with status 503: Service Unavailable/
      );
    });

    it('throws a clear error (with a response snippet) when XmlService.parse fails', () => {
      installGasStubs({
        urlFetchResponses: [{ text: '<!DOCTYPE html><html><body>Attention Required!</body></html>' }],
        xmlDocument: () => {
          throw new Error('mismatched tag');
        },
      });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      expect(() => client.run(buildQueryDef('channel/item'))).toThrow(
        /failed to parse response from https:\/\/example\.com\/feed\.xml as XML \(mismatched tag\): <!DOCTYPE html>/
      );
    });

    it('throws a clear error when an intermediate path segment has no matching child', () => {
      const feed = xmlDocument(element('rss', { children: [] }));
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      expect(() => client.run(buildQueryDef('channel/item'))).toThrow(
        /no child named "channel" found under element "rss"/
      );
    });

    it('throws a clear error when the final path segment matches nothing', () => {
      const feed = xmlDocument(element('rss', { children: [element('channel', { children: [] })] }));
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      expect(() => client.run(buildQueryDef('channel/item'))).toThrow(
        /no elements found matching recordPath "channel\/item"/
      );
    });

    it('throws a clear error when recordPath is blank', () => {
      const feed = xmlDocument(element('rss', { children: [] }));
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/feed.xml',
        auth: fakeAuth(),
      });

      expect(() => client.run(buildQueryDef(''))).toThrow(/recordPath is required/);
    });

    it('ignores XML namespaces, matching by local element name only', () => {
      // Simulates an Atom feed's default xmlns - the fake Document just
      // reports plain local names via getName(), same as the real
      // XmlService would for an unprefixed, namespaced element -
      // confirming ImportXmlClient never tries to filter by namespace.
      const feed = xmlDocument(
        element('feed', {
          children: [element('entry', { children: [element('title', { text: 'Namespaced' })] })],
        })
      );
      installGasStubs({ xmlDocument: feed });
      const client = new ImportXmlClient({
        id: 'test',
        baseEndpoint: 'https://example.com/atom.xml',
        auth: fakeAuth(),
      });

      const [rows] = client.run(buildQueryDef('entry'));

      expect(rows).toEqual([['title'], ['Namespaced']]);
    });
  });
});
