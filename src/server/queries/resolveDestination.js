const A1_CELL_RE = /^\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,6})$/;
const R1C1_CELL_RE = /^[Rr]([1-9][0-9]*)[Cc]([1-9][0-9]*)$/;
// Absolute R1C1 only ("R7C2") - relative R1C1 ("R[1]C[-1]") has no
// meaning here, since there's no "current cell" to offset from.
const NAMED_RANGE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.]{0,249}$/;
const BARE_SHEET_NAME_RE = /^[A-Za-z0-9_]+$/;

/**
 * 1-based column index -> letters ("A" -> 1, "Z" -> 26, "AA" -> 27).
 * @param {string} letters
 * @returns {number}
 */
function columnLetterToIndex(letters) {
  let index = 0;
  for (const ch of letters.toUpperCase()) {
    index = index * 26 + (ch.charCodeAt(0) - 64);
  }
  return index;
}

/**
 * The reverse of columnLetterToIndex - used to render a resolved cell
 * back as A1 text for a confirmation prompt.
 * @param {number} index
 * @returns {string}
 */
function columnIndexToLetter(index) {
  let letters = '';
  let n = index;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Splits a possible "SheetName!" or "'Sheet Name'!" prefix off a raw
 * reference string. A quoted sheet name may contain anything (spaces,
 * punctuation), with '' as an escaped literal quote, mirroring how
 * Sheets itself lets you reference a sheet with an unusual name; an
 * unquoted one is restricted to a simple identifier so a bare "!" in
 * something that isn't actually a sheet-qualified reference doesn't
 * get misread as one.
 * @param {string} value
 * @returns {?{sheetName: ?string, rest: string}} null if a sheet-prefix
 *   was attempted but malformed (unterminated quote, or an unquoted
 *   name with characters that could never be a real bare sheet name) -
 *   the caller falls through to treating the whole value as invalid.
 */
function splitSheetPrefix(value) {
  if (value.startsWith("'")) {
    let i = 1;
    let sheetName = '';
    while (i < value.length) {
      if (value[i] === "'") {
        if (value[i + 1] === "'") {
          sheetName += "'";
          i += 2;
          continue;
        }
        if (value[i + 1] === '!') {
          return { sheetName, rest: value.slice(i + 2) };
        }
        return null;
      }
      sheetName += value[i];
      i += 1;
    }
    return null;
  }

  const bangIndex = value.indexOf('!');
  if (bangIndex === -1) {
    return { sheetName: null, rest: value };
  }
  const sheetName = value.slice(0, bangIndex);
  if (!BARE_SHEET_NAME_RE.test(sheetName)) {
    return null;
  }
  return { sheetName, rest: value.slice(bangIndex + 1) };
}

/**
 * Classifies a raw "Destination named range" field value. Cell-address
 * forms are checked first and always win over the named-range-name
 * check - e.g. "A1" is a cell, never a name, matching Sheets' own rule
 * that a named range can't be named something that looks like a cell
 * reference.
 * @param {string} rawValue
 * @returns {{type: 'cell', sheetName: ?string, row: number, col: number}
 *   | {type: 'name', name: string}
 *   | {type: 'invalid'}}
 */
function classifyDestinationValue(rawValue) {
  const value = (rawValue || '').trim();
  if (!value) {
    return { type: 'invalid' };
  }

  const split = splitSheetPrefix(value);
  if (split) {
    const { sheetName, rest } = split;
    const a1Match = A1_CELL_RE.exec(rest);
    if (a1Match) {
      return { type: 'cell', sheetName, row: Number(a1Match[2]), col: columnLetterToIndex(a1Match[1]) };
    }
    const r1c1Match = R1C1_CELL_RE.exec(rest);
    if (r1c1Match) {
      return { type: 'cell', sheetName, row: Number(r1c1Match[1]), col: Number(r1c1Match[2]) };
    }
  }

  if (NAMED_RANGE_NAME_RE.test(value)) {
    return { type: 'name', name: value };
  }

  return { type: 'invalid' };
}

/**
 * Sanitizes a Query's own name into a legal named-range name, for the
 * cell-address branch of resolveQueryDestination (a named range gets
 * created *named after the query*, not after the typed cell address).
 * @param {string} queryName
 * @returns {string}
 */
function deriveRangeNameFromQueryName(queryName) {
  const collapsed = (queryName || '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  const named = /^[0-9]/.test(collapsed) ? `_${collapsed}` : collapsed;
  const truncated = named.slice(0, 250);
  return truncated || 'Query';
}

/**
 * Throws if `name` is already used by a named range that isn't this
 * query's own current destination - deliberately never silently
 * repoints or auto-suffixes a colliding name (a derived or typed name
 * could otherwise steal an unrelated range's location).
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} workbook
 * @param {string} name
 * @param {?string} currentDestination
 */
function assertNoCollision(workbook, name, currentDestination) {
  if (name === currentDestination) {
    return;
  }
  const collides = workbook.getNamedRanges().some((range) => range.getName() === name);
  if (collides) {
    throw new Error(
      `A named range called "${name}" already exists and isn't this query's current destination - rename the query or pick a different destination.`
    );
  }
}

/**
 * Resolves a Query's raw "Destination named range" field value into an
 * actual named range, per two rules:
 *
 * A single-cell address (A1 or absolute R1C1, optionally sheet-
 * qualified) anchors a *new* named range there, named after the query
 * itself (deriveRangeNameFromQueryName) - the typed address is only
 * ever used to place the cell, never stored.
 *
 * A value that's already a legal named-range name instead uses
 * whatever's currently selected in the sheet as the anchor - if more
 * than one cell is selected, confirms using the selection's top-left
 * cell first; declining leaves everything untouched.
 *
 * Never called for a query whose destination field is unchanged from
 * its last save - see configuration.html's saveQueryClicked - so an
 * unrelated edit (e.g. just the endpoint URL) never re-triggers any of
 * this, including the confirmation prompt.
 * @param {{rawValue: string, queryName: string, currentDestination: ?string}} params
 *   currentDestination is the query's own destination *before* this
 *   edit (null for a brand-new query) - the one case a same-named
 *   collision is allowed, since it's this query reclaiming its own
 *   existing range.
 * @returns {{ok: true, destination: string} | {ok: false, reason: 'declined'}}
 */
function resolveQueryDestination({ rawValue, queryName, currentDestination }) {
  const classified = classifyDestinationValue(rawValue);

  if (classified.type === 'invalid') {
    throw new Error(`"${rawValue}" isn't a valid cell address (like B7 or Sheet2!B7) or a valid named range name.`);
  }

  const workbook = SpreadsheetApp.getActiveSpreadsheet();

  if (classified.type === 'cell') {
    const sheet = classified.sheetName ? workbook.getSheetByName(classified.sheetName) : workbook.getActiveSheet();
    if (!sheet) {
      throw new Error(`Sheet "${classified.sheetName}" not found.`);
    }
    const cell = sheet.getRange(classified.row, classified.col);
    const name = deriveRangeNameFromQueryName(queryName);
    assertNoCollision(workbook, name, currentDestination);
    workbook.setNamedRange(name, cell);
    return { ok: true, destination: name };
  }

  const selection = workbook.getActiveRange();
  if (!selection) {
    throw new Error('No cell is currently selected - select a cell and try again.');
  }

  let anchor = selection;
  if (selection.getNumRows() * selection.getNumColumns() > 1) {
    const ui = SpreadsheetApp.getUi();
    const topLeft = selection.getCell(1, 1);
    const a1 = `${columnIndexToLetter(topLeft.getColumn())}${topLeft.getRow()}`;
    const response = ui.alert(
      `Your selection has ${selection.getNumRows() * selection.getNumColumns()} cells. Use the top-left cell, ${a1}, as the origin for "${queryName}"?`,
      ui.ButtonSet.YES_NO
    );
    if (response !== ui.Button.YES) {
      return { ok: false, reason: 'declined' };
    }
    anchor = topLeft;
  }

  assertNoCollision(workbook, classified.name, currentDestination);
  workbook.setNamedRange(classified.name, anchor);
  return { ok: true, destination: classified.name };
}

export {
  classifyDestinationValue,
  columnIndexToLetter,
  columnLetterToIndex,
  deriveRangeNameFromQueryName,
  resolveQueryDestination,
};
