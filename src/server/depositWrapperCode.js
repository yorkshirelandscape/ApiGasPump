const NAMED_RANGE_NAME = 'AgpWrapperCode';
const FALLBACK_SHEET_NAME = 'AGP';
const FALLBACK_CELL = 'M2';

/**
 * Writes an already-generated wrapper-code snippet (see
 * generateWrapperCode.js) into a cell instead of returning it for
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
 * over silently. Confirms success via SpreadsheetApp's toast, not a
 * sidebar alert - matching this project's established convention that
 * user-visible success feedback belongs server-side (see AGENTS.md),
 * since a modal naming the sidebar's own googleusercontent.com
 * hostname reads as untrustworthy.
 * @param {string} code The snippet from generateWrapperCode(pump).
 * @returns {{location: string}}
 */
function depositWrapperCode(code) {
  const workbook = SpreadsheetApp.getActiveSpreadsheet();
  const namedRange = workbook.getRangeByName(NAMED_RANGE_NAME);
  const target = namedRange || fallbackTarget(workbook);

  target.setValue(code).setFontFamily('Courier New').setWrap(true);

  const sheet = target.getSheet();
  workbook.setActiveSheet(sheet);
  target.activate();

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
