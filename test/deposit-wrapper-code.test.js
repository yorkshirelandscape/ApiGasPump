import { depositWrapperCode, SHEET_NAME } from '../src/server/depositWrapperCode.js';
import { installGasStubs } from './gas-stubs.js';

describe('depositWrapperCode', () => {
  let stubs;

  beforeEach(() => {
    stubs = installGasStubs({ sheetNames: ['Sheet1'] });
  });

  it('creates the sheet when missing and writes instructions + code into it', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    expect(workbook.insertSheet).toHaveBeenCalledWith(SHEET_NAME);
    const sheet = workbook.getSheetByName(SHEET_NAME);
    expect(sheet.getRange(1, 1).setValue).toHaveBeenCalledWith(expect.stringContaining('Code.gs'));
    expect(sheet.getRange(2, 1).setValue).toHaveBeenCalledWith('function foo() {}');
  });

  it('reuses an existing sheet on a second call rather than creating a duplicate', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');
    depositWrapperCode('function foo() { /* v2 */ }');

    expect(workbook.insertSheet).toHaveBeenCalledTimes(1);
    const sheet = workbook.getSheetByName(SHEET_NAME);
    expect(sheet.getRange(2, 1).setValue).toHaveBeenLastCalledWith('function foo() { /* v2 */ }');
  });

  it('formats the code cell for readability and activates it', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    const sheet = workbook.getSheetByName(SHEET_NAME);
    const codeCell = sheet.getRange(2, 1);
    expect(codeCell.setFontFamily).toHaveBeenCalledWith('Courier New');
    expect(codeCell.setWrap).toHaveBeenCalledWith(true);
    expect(workbook.setActiveSheet).toHaveBeenCalledWith(sheet);
    expect(sheet.activate).toHaveBeenCalled();
    expect(codeCell.activate).toHaveBeenCalled();
  });

  it('confirms via toast, not a modal', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    expect(workbook.toast).toHaveBeenCalledWith(expect.stringContaining(SHEET_NAME), 'ApiGasPump');
  });

  it('returns the sheet name and cell the code landed in', () => {
    expect(depositWrapperCode('function foo() {}')).toEqual({ sheetName: SHEET_NAME, cell: 'A2' });
  });
});
