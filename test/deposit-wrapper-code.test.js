import {
  depositWrapperCode,
  FALLBACK_CELL,
  FALLBACK_SHEET_NAME,
  NAMED_RANGE_NAME,
} from '../src/server/depositWrapperCode.js';
import { installGasStubs } from './gas-stubs.js';

describe('depositWrapperCode', () => {
  let stubs;

  beforeEach(() => {
    stubs = installGasStubs({ sheetNames: ['Sheet1', FALLBACK_SHEET_NAME] });
  });

  it('writes into the named range when it exists, without touching the fallback sheet', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();
    const namedRangeCell = workbook.getSheetByName('Sheet1').getRange(5, 3);
    workbook.setNamedRange(NAMED_RANGE_NAME, namedRangeCell);

    const result = depositWrapperCode('function foo() {}');

    expect(namedRangeCell.setValue).toHaveBeenCalledWith('function foo() {}');
    const fallbackCell = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(FALLBACK_CELL);
    expect(fallbackCell.setValue).not.toHaveBeenCalled();
    expect(result).toEqual({ location: NAMED_RANGE_NAME });
  });

  it('falls back to FALLBACK_SHEET_NAME!FALLBACK_CELL when the named range does not exist', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    const result = depositWrapperCode('function foo() {}');

    const fallbackCell = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(FALLBACK_CELL);
    expect(fallbackCell.setValue).toHaveBeenCalledWith('function foo() {}');
    expect(result).toEqual({ location: `${FALLBACK_SHEET_NAME}!${FALLBACK_CELL}` });
  });

  it('throws a clear error when neither the named range nor the fallback sheet exists', () => {
    stubs = installGasStubs({ sheetNames: ['Sheet1'] });

    expect(() => depositWrapperCode('function foo() {}')).toThrow(
      `no "${NAMED_RANGE_NAME}" named range and no "${FALLBACK_SHEET_NAME}" sheet`
    );
  });

  it('formats the target cell for readability and activates its sheet', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    const fallbackCell = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(FALLBACK_CELL);
    expect(fallbackCell.setFontFamily).toHaveBeenCalledWith('Courier New');
    expect(fallbackCell.setWrap).toHaveBeenCalledWith(true);
    expect(workbook.setActiveSheet).toHaveBeenCalledWith(workbook.getSheetByName(FALLBACK_SHEET_NAME));
    expect(fallbackCell.activate).toHaveBeenCalled();
  });

  it('confirms via toast, not a modal', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    expect(workbook.toast).toHaveBeenCalledWith(
      expect.stringContaining(`${FALLBACK_SHEET_NAME}!${FALLBACK_CELL}`),
      'ApiGasPump'
    );
  });
});
