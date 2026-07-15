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

  it('writes one line per row starting at the named range anchor, without touching the fallback sheet', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();
    const namedRangeAnchor = workbook.getSheetByName('Sheet1').getRange(5, 3);
    workbook.setNamedRange(NAMED_RANGE_NAME, namedRangeAnchor);

    const result = depositWrapperCode('line one\nline two\nline three');

    const destination = workbook.getSheetByName('Sheet1').getRange(5, 3, 3, 1);
    expect(destination.setValues).toHaveBeenCalledWith([['line one'], ['line two'], ['line three']]);
    const fallbackCell = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(FALLBACK_CELL);
    expect(fallbackCell.setValues).not.toHaveBeenCalled();
    expect(result).toEqual({ location: NAMED_RANGE_NAME });
  });

  it('falls back to a FALLBACK_SHEET_NAME!FALLBACK_CELL anchor when the named range does not exist', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    const result = depositWrapperCode('line one\nline two');

    const destination = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(2, 13, 2, 1);
    expect(destination.setValues).toHaveBeenCalledWith([['line one'], ['line two']]);
    expect(result).toEqual({ location: `${FALLBACK_SHEET_NAME}!${FALLBACK_CELL}` });
  });

  it('writes a single-line snippet into a single-row destination', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    const destination = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(2, 13, 1, 1);
    expect(destination.setValues).toHaveBeenCalledWith([['function foo() {}']]);
  });

  it('throws a clear error when neither the named range nor the fallback sheet exists', () => {
    stubs = installGasStubs({ sheetNames: ['Sheet1'] });

    expect(() => depositWrapperCode('function foo() {}')).toThrow(
      `no "${NAMED_RANGE_NAME}" named range and no "${FALLBACK_SHEET_NAME}" sheet`
    );
  });

  it('formats the destination range for readability (monospace, no wrap) and activates its sheet', () => {
    const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();

    depositWrapperCode('function foo() {}');

    const destination = workbook.getSheetByName(FALLBACK_SHEET_NAME).getRange(2, 13, 1, 1);
    expect(destination.setFontFamily).toHaveBeenCalledWith('Courier New');
    expect(destination.setWrap).toHaveBeenCalledWith(false);
    expect(workbook.setActiveSheet).toHaveBeenCalledWith(workbook.getSheetByName(FALLBACK_SHEET_NAME));
    expect(destination.activate).toHaveBeenCalled();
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
