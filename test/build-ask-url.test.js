import { buildSpecialAskUrl, buildSpecialAskUrlFromQuery, parseAskQuery } from '../src/server/queries/buildAskUrl.js';

describe('buildSpecialAskUrl', () => {
  it('builds the exact real PathfinderWiki URL already verified via curl', () => {
    const url = buildSpecialAskUrl('https://pathfinderwiki.com/w/index.php', {
      conditions: [
        { property: 'Book type', value: 'Adventure Path issue' },
        { property: 'Rule system', value: 'PF2' },
      ],
      printouts: [
        'Rule system',
        'Book type',
        'Series',
        'Name',
        'Level range start',
        'Level range end',
        'Location',
        'Author all',
        'Release date',
        'Pubcode',
        'Sanctioned',
        'Represented by page',
        'Website',
      ],
      parameters: [
        { key: 'format', value: 'csv' },
        { key: 'headers', value: 'show' },
        { key: 'mainlabel', value: 'page' },
        { key: 'sort', value: 'Release date sort' },
        { key: 'order', value: 'asc' },
        { key: 'eq', value: 'yes' },
        { key: 'limit', value: '500' },
      ],
    });

    expect(url).toBe(
      'https://pathfinderwiki.com/w/index.php?title=Special:Ask&q=%5B%5BBook+type%3A%3AAdventure+Path+issue%5D%5D%0A%5B%5BRule+system%3A%3APF2%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow%2Fmainlabel%3Dpage&po=%3FRule+system%0A%3FBook+type%0A%3FSeries%0A%3FName%0A%3FLevel+range+start%0A%3FLevel+range+end%0A%3FLocation%0A%3FAuthor+all%0A%3FRelease+date%0A%3FPubcode%0A%3FSanctioned%0A%3FRepresented+by+page%0A%3FWebsite%0A&sort=Release+date+sort&order=asc&eq=yes&limit=500'
    );
  });

  it('joins multiple conditions into q= with a newline, no trailing separator', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      conditions: [
        { property: 'Category', value: 'Foo' },
        { property: 'Status', value: 'Active' },
      ],
      parameters: [],
    });

    expect(url).toContain('q=%5B%5BCategory%3A%3AFoo%5D%5D%0A%5B%5BStatus%3A%3AActive%5D%5D&');
  });

  it('joins printouts into po= with a trailing newline', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      printouts: ['Name', 'Date'],
      parameters: [],
    });

    expect(url).toContain('po=%3FName%0A%3FDate%0A');
  });

  it('omits po= content entirely when there are no printouts', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', { parameters: [] });

    expect(url.endsWith('&po=')).toBe(true);
  });

  it('classifies sort/order/eq/limit/offset as top-level params, not folded into p=', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      parameters: [
        { key: 'sort', value: 'Name' },
        { key: 'order', value: 'desc' },
        { key: 'eq', value: 'no' },
        { key: 'limit', value: '50' },
        { key: 'offset', value: '10' },
      ],
    });

    expect(url).toContain('&sort=Name&order=desc&eq=no&limit=50&offset=10');
    expect(url).not.toContain('sort%3D');
  });

  it('folds an unrecognized parameter into p= alongside format/headers', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      parameters: [{ key: 'searchlabel', value: 'CSV output' }],
    });

    expect(url).toContain('p=format%3Dcsv%2Fheaders%3Dshow%2Fsearchlabel%3DCSV+output');
  });

  it('forces format=csv and headers=show even when absent from parameters', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', { parameters: [] });

    expect(url).toContain('p=format%3Dcsv%2Fheaders%3Dshow');
  });

  it('forces format=csv and headers=show even when the caller supplies different values', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      parameters: [
        { key: 'format', value: 'json' },
        { key: 'headers', value: 'hide' },
        { key: 'mainlabel', value: 'page' },
      ],
    });

    expect(url).toContain('p=format%3Dcsv%2Fheaders%3Dshow%2Fmainlabel%3Dpage');
    expect(url).not.toContain('json');
    expect(url).not.toContain('hide');
  });

  it('leaves mainlabel and other non-forced parameters passed through untouched', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      parameters: [{ key: 'mainlabel', value: 'page' }],
    });

    expect(url).toContain('mainlabel%3Dpage');
  });

  it('uses + rather than %20 for spaces throughout the constructed URL', () => {
    const url = buildSpecialAskUrl('https://wiki.example.com/w/index.php', {
      conditions: [{ property: 'Rule system', value: 'PF2' }],
      parameters: [{ key: 'sort', value: 'Release date' }],
    });

    expect(url).not.toContain('%20');
    expect(url).toContain('Rule+system');
    expect(url).toContain('Release+date');
  });
});

const REAL_ASK_QUERY = `{{#ask:
[[Book type::Adventure Path issue]]
[[Rule system::PF2]]
|?Rule system
|?Book type
|?Series
|?Name
|?Level range start
|?Level range end
|?Location
|?Author all
|?Release date
|?Pubcode
|?Sanctioned
|?Represented by page
|?Website
|format=csv
|headers=show
|mainlabel=page
|sort=Release date sort
|order=asc
|eq=yes
|limit=500
}}`;

const REAL_ASK_URL =
  'https://pathfinderwiki.com/w/index.php?title=Special:Ask&q=%5B%5BBook+type%3A%3AAdventure+Path+issue%5D%5D%0A%5B%5BRule+system%3A%3APF2%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow%2Fmainlabel%3Dpage&po=%3FRule+system%0A%3FBook+type%0A%3FSeries%0A%3FName%0A%3FLevel+range+start%0A%3FLevel+range+end%0A%3FLocation%0A%3FAuthor+all%0A%3FRelease+date%0A%3FPubcode%0A%3FSanctioned%0A%3FRepresented+by+page%0A%3FWebsite%0A&sort=Release+date+sort&order=asc&eq=yes&limit=500';

describe('parseAskQuery', () => {
  it('parses the exact real PathfinderWiki wikitext, wrapper included, into the structured shape', () => {
    expect(parseAskQuery(REAL_ASK_QUERY)).toEqual({
      conditions: [
        { property: 'Book type', value: 'Adventure Path issue' },
        { property: 'Rule system', value: 'PF2' },
      ],
      printouts: [
        'Rule system',
        'Book type',
        'Series',
        'Name',
        'Level range start',
        'Level range end',
        'Location',
        'Author all',
        'Release date',
        'Pubcode',
        'Sanctioned',
        'Represented by page',
        'Website',
      ],
      parameters: [
        { key: 'format', value: 'csv' },
        { key: 'headers', value: 'show' },
        { key: 'mainlabel', value: 'page' },
        { key: 'sort', value: 'Release date sort' },
        { key: 'order', value: 'asc' },
        { key: 'eq', value: 'yes' },
        { key: 'limit', value: '500' },
      ],
    });
  });

  it('parses just the inner content when the {{#ask: }} wrapper is omitted', () => {
    const inner = REAL_ASK_QUERY.replace(/^\{\{#ask:\n/, '').replace(/\n\}\}$/, '');

    expect(parseAskQuery(inner)).toEqual(parseAskQuery(REAL_ASK_QUERY));
  });

  it('matches the wrapper case-insensitively', () => {
    expect(parseAskQuery('{{#ASK:\n[[Category::Foo]]\n}}')).toEqual({
      conditions: [{ property: 'Category', value: 'Foo' }],
      printouts: [],
      parameters: [],
    });
  });

  it('ignores blank lines', () => {
    expect(parseAskQuery('[[Category::Foo]]\n\n|?Name\n\n')).toEqual({
      conditions: [{ property: 'Category', value: 'Foo' }],
      printouts: ['Name'],
      parameters: [],
    });
  });

  it('throws a clear error naming an unrecognized line', () => {
    expect(() => parseAskQuery('[[Category::Foo]]\nnot a valid line')).toThrow(
      /Unrecognized line in Ask query: "not a valid line"/
    );
  });

  it('returns empty arrays for an empty query', () => {
    expect(parseAskQuery('')).toEqual({ conditions: [], printouts: [], parameters: [] });
  });
});

describe('buildSpecialAskUrlFromQuery', () => {
  it('parses and builds the exact real, curl-verified URL from the raw pasted wikitext', () => {
    expect(buildSpecialAskUrlFromQuery('https://pathfinderwiki.com/w/index.php', REAL_ASK_QUERY)).toBe(REAL_ASK_URL);
  });

  it('propagates a parse error rather than building a malformed URL', () => {
    expect(() => buildSpecialAskUrlFromQuery('https://wiki.example.com/w/index.php', 'garbage')).toThrow(
      /Unrecognized line in Ask query/
    );
  });
});
