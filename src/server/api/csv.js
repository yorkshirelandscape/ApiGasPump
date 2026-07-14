/**
 * Parses RFC4180-ish CSV text into a plain Array<Array<string>> - one
 * row per line, one cell per comma-separated field. A field wrapped in
 * double quotes may contain commas, newlines, or a literal quote
 * (written as "") without being split. CRLF and bare CR are both
 * treated as a row break, matching what real-world CSV exports (like
 * Semantic MediaWiki's Special:Ask) actually send.
 *
 * Hand-written rather than delegating to Apps Script's own
 * Utilities.parseCsv - its exact edge-case behavior can't be verified
 * outside a real Apps Script runtime, and stubbing it for tests would
 * mean writing (and trusting) an equivalent parser anyway. This one is
 * directly unit-testable with no platform dependency at all.
 * @param {string} text
 * @returns {Array<Array<string>>}
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      i += 1;
      continue;
    }
    if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  // Only the final line has no trailing newline to trigger the push
  // above - an empty trailing line (the common "file ends with \n"
  // case) correctly contributes nothing here.
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

export { parseCsv };
