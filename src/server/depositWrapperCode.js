const NAMED_RANGE_NAME = 'AgpWrapperCode';
const FALLBACK_SHEET_NAME = 'AGP';
const FALLBACK_CELL = 'M2';

/**
 * Writes an already-generated wrapper-code snippet (see
 * generateWrapperCode.js) into a Sheet instead of returning it for
 * display in the Configuration sidebar. This exists because the
 * sidebar itself may not be reachable yet: a brand-new, never-
 * authorized copy of a consuming project can't build its custom
 * "ApiGasPump" menu at all (onOpen() is a simple trigger - it runs
 * unauthorized and silently can't do anything requiring the script's
 * OAuth scopes until the user has granted permissions once), so there
 * may be no path to the sidebar, let alone this button, on first use.
 * A cell has no such requirement - it's readable, and this function
 * writable, the moment *any* authorized call succeeds, including one
 * triggered by a Sheets macro or a drawing/button assigned to run this
 * function directly (see README's onboarding recipe), neither of which
 * needs the custom menu or the sidebar to exist first.
 *
 * Prefers the NAMED_RANGE_NAME named range - lets a consuming project's
 * own starter file put the code wherever suits its own layout (own
 * instructions, own formatting) - falling back to a fixed
 * FALLBACK_SHEET_NAME!FALLBACK_CELL cell if that named range doesn't
 * exist. Deliberately doesn't create FALLBACK_SHEET_NAME if it's
 * missing too (unlike the sheet this replaced) - by this point the
 * consuming project is expected to have set up its own landing sheet
 * (instructions and all - out of scope here), so a missing destination
 * is a real setup problem worth a clear error, not something to paper
 * over silently.
 *
 * Only the resolved target's *top-left corner* is used as an anchor -
 * writes one line of code per row, in a single column, starting there,
 * rather than the whole snippet as one multi-line cell value. A single
 * cell holding embedded newlines gets wrapped in quotes when copied out
 * of Sheets (its grid-copy always serializes a selection as TSV/CSV-
 * style fields, and a field containing a literal newline gets quoted
 * per that convention - confirmed as a real problem a user hit after
 * pasting the deposited code straight into Code.gs), so one line per
 * row sidesteps it entirely: no individual cell then contains a
 * newline. This means the target's own size/format beyond its top-left
 * cell no longer matters - a wide or tall AgpWrapperCode named range
 * only ever anchors the write, it doesn't bound it. A *horizontally*
 * merged anchor (spanning columns, one row) is fine, since only row 1
 * is affected; a *vertically* merged anchor (spanning multiple rows)
 * will collide with writing separate values into the rows below it.
 *
 * Confirms success via SpreadsheetApp's toast, not a sidebar alert -
 * matching this project's established convention that user-visible
 * success feedback belongs server-side (see AGENTS.md), since a modal
 * naming the sidebar's own googleusercontent.com hostname reads as
 * untrustworthy.
 * @param {string} code The snippet from generateWrapperCode(pump).
 * @returns {{location: string}}
 */
function depositWrapperCode(code) {
  const workbook = SpreadsheetApp.getActiveSpreadsheet();
  const namedRange = workbook.getRangeByName(NAMED_RANGE_NAME);
  const anchor = namedRange || fallbackTarget(workbook);

  const lines = code.split('\n');
  const sheet = anchor.getSheet();
  const destination = sheet.getRange(anchor.getRow(), anchor.getColumn(), lines.length, 1);
  destination
    .setValues(lines.map((line) => [line]))
    .setFontFamily('Courier New')
    .setWrap(false);

  workbook.setActiveSheet(sheet);
  destination.activate();

  const location = namedRange ? NAMED_RANGE_NAME : `${FALLBACK_SHEET_NAME}!${FALLBACK_CELL}`;
  workbook.toast(`Wrapper code written to "${location}".`, 'ApiGasPump');

  return { location };
}

function fallbackTarget(workbook) {
  const sheet = workbook.getSheetByName(FALLBACK_SHEET_NAME);
  if (!sheet) {
    throw new Error(
      `depositWrapperCode: no "${NAMED_RANGE_NAME}" named range and no "${FALLBACK_SHEET_NAME}" sheet to fall back to.`
    );
  }
  return sheet.getRange(FALLBACK_CELL);
}

export { depositWrapperCode, FALLBACK_CELL, FALLBACK_SHEET_NAME, NAMED_RANGE_NAME };
