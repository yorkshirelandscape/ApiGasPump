const SHEET_NAME = 'ApiGasPump Setup';
const INSTRUCTIONS = 'Copy the code below into your Code.gs, then delete this sheet.';

/**
 * Writes an already-generated wrapper-code snippet (see
 * generateWrapperCode.js) into a dedicated sheet instead of returning
 * it for display in the Configuration sidebar. This exists because the
 * sidebar itself may not be reachable yet: a brand-new, never-
 * authorized copy of a consuming project can't build its custom
 * "ApiGasPump" menu at all (onOpen() is a simple trigger - it runs
 * unauthorized and silently can't do anything requiring the script's
 * OAuth scopes until the user has granted permissions once), so there
 * may be no path to the sidebar, let alone this button, on first use.
 * A Sheet has no such requirement - it's readable, and this function
 * writable, the moment *any* authorized call succeeds, including one
 * triggered by a Sheets macro or a drawing/button assigned to run this
 * function directly (see README's onboarding recipe), neither of which
 * needs the custom menu or the sidebar to exist first.
 *
 * Gets-or-creates SHEET_NAME so re-running this (the upgrade path,
 * after bumping the library version) overwrites the same cells in
 * place rather than accumulating duplicate sheets. Confirms success via
 * SpreadsheetApp's toast, not a sidebar alert - matching this project's
 * established convention that user-visible success feedback belongs
 * server-side (see AGENTS.md), since a modal naming the sidebar's own
 * googleusercontent.com hostname reads as untrustworthy.
 * @param {string} code The snippet from generateWrapperCode(pump).
 * @returns {{sheetName: string, cell: string}}
 */
function depositWrapperCode(code) {
  const workbook = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = workbook.getSheetByName(SHEET_NAME) || workbook.insertSheet(SHEET_NAME);

  sheet.getRange(1, 1).setValue(INSTRUCTIONS);
  sheet.getRange(2, 1).setValue(code).setFontFamily('Courier New').setWrap(true);

  workbook.setActiveSheet(sheet);
  sheet.activate();
  sheet.getRange(2, 1).activate();

  workbook.toast(`Wrapper code written to "${SHEET_NAME}".`, 'ApiGasPump');

  return { sheetName: SHEET_NAME, cell: 'A2' };
}

export { depositWrapperCode, SHEET_NAME };
