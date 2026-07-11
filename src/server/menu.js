import { showConnectionsSidebar } from './connections.js';

/**
 * Builds the "ApiGasPump" menu. This can't fire automatically from a
 * spreadsheet open on its own, it needs a thin onOpen() wrapper in
 * your own bound script that calls this - see this library's README
 * for the full setup instructions.
 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('ApiGasPump').addItem('Manage connections...', 'showConnectionsSidebar').addToUi();
}

export { onOpen, showConnectionsSidebar };
