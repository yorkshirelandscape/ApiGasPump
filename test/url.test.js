import { setUrlQueryParam } from '../src/server/api/url.js';

describe('setUrlQueryParam', () => {
  it('appends a param when the URL has no existing query string', () => {
    expect(setUrlQueryParam('https://example.com/data.csv', 'offset', 0)).toBe('https://example.com/data.csv?offset=0');
  });

  it('appends a param alongside existing params', () => {
    expect(setUrlQueryParam('https://example.com/data.csv?format=csv', 'offset', 100)).toBe(
      'https://example.com/data.csv?format=csv&offset=100'
    );
  });

  it('overwrites an existing param, leaving other params untouched', () => {
    const result = setUrlQueryParam('https://example.com/data.csv?offset=0&limit=50', 'offset', 50);

    expect(result).toContain('offset=50');
    expect(result).toContain('limit=50');
    expect(result).not.toContain('offset=0');
  });

  it('URL-encodes the param name and value', () => {
    expect(setUrlQueryParam('https://example.com/data.csv', 'my param', 'a value')).toBe(
      'https://example.com/data.csv?my%20param=a%20value'
    );
  });

  it('coerces a numeric value to a string', () => {
    expect(setUrlQueryParam('https://example.com/data.csv', 'page', 3)).toBe('https://example.com/data.csv?page=3');
  });
});
