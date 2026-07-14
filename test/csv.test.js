import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { parseCsv } from '../src/server/api/csv.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('parseCsv', () => {
  it('parses simple unquoted rows', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });

  it('handles a quoted field containing a comma', () => {
    expect(parseCsv('name,tags\n"Hellknight Hill","Path,Age of Ashes"\n')).toEqual([
      ['name', 'tags'],
      ['Hellknight Hill', 'Path,Age of Ashes'],
    ]);
  });

  it('handles a doubled quote as one literal quote inside a quoted field', () => {
    expect(parseCsv('quote\n"She said ""hi"""\n')).toEqual([['quote'], ['She said "hi"']]);
  });

  it('treats consecutive commas as an empty field', () => {
    expect(parseCsv('a,b,c\n1,,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ]);
  });

  it('parses a file with no trailing newline', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('does not produce a phantom row for a trailing newline', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('normalizes CRLF line endings the same as LF', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('parses the real Semantic MediaWiki Special:Ask CSV export', () => {
    const csv = readFileSync(join(__dirname, 'fixtures', 'smw-ask.csv'), 'utf8');

    const rows = parseCsv(csv);

    expect(rows).toHaveLength(79);
    expect(rows[0]).toEqual([
      'page',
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
    ]);
    expect(rows[1]).toEqual([
      'Facts:Hellknight Hill (adventure)',
      'PF2',
      'Adventure Path issue',
      'Pathfinder Adventure Path,Age of Ashes (adventure path)',
      'Hellknight Hill',
      '1',
      '5',
      'Isger,Citadel Altaerein,Breachill',
      'James Jacobs,Amanda Hamon,Jason Tondro,Logan Bonner',
      '1 August 2019',
      '',
      '',
      'Hellknight Hill (adventure)',
      '',
    ]);
    // Row containing an embedded comma inside a plain (not
    // quote-escaped) name field: "Singer, Stalker, Skinsaw Man".
    const skinsawRow = rows.find((row) => row[4] === 'Singer, Stalker, Skinsaw Man');
    expect(skinsawRow[3]).toBe('Pathfinder Adventure Path,Curtain Call');
  });
});
