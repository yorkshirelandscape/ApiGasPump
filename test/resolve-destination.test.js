import {
  classifyDestinationValue,
  columnIndexToLetter,
  columnLetterToIndex,
  deriveRangeNameFromQueryName,
  resolveQueryDestination,
} from '../src/server/queries/resolveDestination.js';
import { installGasStubs } from './gas-stubs.js';

describe('columnLetterToIndex / columnIndexToLetter', () => {
  it.each([
    ['A', 1],
    ['Z', 26],
    ['AA', 27],
    ['AZ', 52],
    ['BA', 53],
  ])('%s <-> %i', (letters, index) => {
    expect(columnLetterToIndex(letters)).toBe(index);
    expect(columnIndexToLetter(index)).toBe(letters);
  });

  it('is case-insensitive going from letters to index', () => {
    expect(columnLetterToIndex('aa')).toBe(27);
  });
});

describe('classifyDestinationValue', () => {
  it('classifies a plain A1 cell with no sheet prefix', () => {
    expect(classifyDestinationValue('B7')).toEqual({ type: 'cell', sheetName: null, row: 7, col: 2 });
  });

  it('classifies an A1 cell with absolute-reference dollar signs', () => {
    expect(classifyDestinationValue('$B$7')).toEqual({ type: 'cell', sheetName: null, row: 7, col: 2 });
  });

  it('classifies an A1 cell with an unquoted sheet prefix', () => {
    expect(classifyDestinationValue('Sheet2!B7')).toEqual({ type: 'cell', sheetName: 'Sheet2', row: 7, col: 2 });
  });

  it('classifies an A1 cell with a quoted sheet prefix containing spaces', () => {
    expect(classifyDestinationValue("'My Sheet'!B7")).toEqual({
      type: 'cell',
      sheetName: 'My Sheet',
      row: 7,
      col: 2,
    });
  });

  it('handles an escaped literal quote inside a quoted sheet name', () => {
    expect(classifyDestinationValue("'Bob''s Sheet'!B7")).toEqual({
      type: 'cell',
      sheetName: "Bob's Sheet",
      row: 7,
      col: 2,
    });
  });

  it('classifies an absolute R1C1 cell with no sheet prefix', () => {
    expect(classifyDestinationValue('R7C2')).toEqual({ type: 'cell', sheetName: null, row: 7, col: 2 });
  });

  it('classifies R1C1 case-insensitively', () => {
    expect(classifyDestinationValue('r7c2')).toEqual({ type: 'cell', sheetName: null, row: 7, col: 2 });
  });

  it('classifies an R1C1 cell with a sheet prefix', () => {
    expect(classifyDestinationValue('Sheet2!R7C2')).toEqual({ type: 'cell', sheetName: 'Sheet2', row: 7, col: 2 });
  });

  it('classifies a plain valid named-range name', () => {
    expect(classifyDestinationValue('MyQueryData')).toEqual({ type: 'name', name: 'MyQueryData' });
  });

  it('classifies a name with underscores/periods/digits (not at the start)', () => {
    expect(classifyDestinationValue('My_Query.Data2')).toEqual({ type: 'name', name: 'My_Query.Data2' });
  });

  it('treats a bare cell-shaped string as a cell, never a name', () => {
    expect(classifyDestinationValue('A1')).toEqual({ type: 'cell', sheetName: null, row: 1, col: 1 });
  });

  it('rejects a multi-cell range address as invalid', () => {
    expect(classifyDestinationValue('A1:B5')).toEqual({ type: 'invalid' });
  });

  it('rejects a name starting with a digit as invalid', () => {
    expect(classifyDestinationValue('2Fast')).toEqual({ type: 'invalid' });
  });

  it('rejects an empty/blank value as invalid', () => {
    expect(classifyDestinationValue('   ')).toEqual({ type: 'invalid' });
  });

  it('rejects an unterminated quoted sheet name as invalid', () => {
    expect(classifyDestinationValue("'Unterminated!B7")).toEqual({ type: 'invalid' });
  });

  it('rejects garbage as invalid', () => {
    expect(classifyDestinationValue('!!!not valid!!!')).toEqual({ type: 'invalid' });
  });
});

describe('deriveRangeNameFromQueryName', () => {
  it('passes through an already-legal name unchanged', () => {
    expect(deriveRangeNameFromQueryName('MyQuery')).toBe('MyQuery');
  });

  it('collapses illegal characters (spaces, punctuation) to underscores', () => {
    expect(deriveRangeNameFromQueryName('PF2 AP Issues @ PFWiki')).toBe('PF2_AP_Issues_PFWiki');
  });

  it('prefixes a leading digit with an underscore', () => {
    expect(deriveRangeNameFromQueryName('2026 Sessions')).toBe('_2026_Sessions');
  });

  it('falls back to a fixed placeholder when nothing legal remains', () => {
    expect(deriveRangeNameFromQueryName('!!!')).toBe('Query');
  });

  it('falls back to a fixed placeholder for an empty name', () => {
    expect(deriveRangeNameFromQueryName('')).toBe('Query');
  });
});

describe('resolveQueryDestination', () => {
  it('throws a clear error for an invalid raw value', () => {
    installGasStubs();

    expect(() => resolveQueryDestination({ rawValue: 'A1:B5', queryName: 'Q', currentDestination: null })).toThrow(
      /isn't a valid cell address.*or a valid named range name/
    );
  });

  describe('cell-address branch', () => {
    it('creates a named range derived from the query name, anchored at the given cell on the active sheet', () => {
      const stubs = installGasStubs();

      const result = resolveQueryDestination({ rawValue: 'B7', queryName: 'My Query', currentDestination: null });

      expect(result).toEqual({ ok: true, destination: 'My_Query' });
      expect(stubs.SpreadsheetApp._namedRanges.has('My_Query')).toBe(true);
    });

    it('resolves the named sheet when the cell address is sheet-qualified', () => {
      const stubs = installGasStubs({ sheetNames: ['Sheet1', 'Sheet2'] });
      const workbook = stubs.SpreadsheetApp.getActiveSpreadsheet();
      const sheet2 = workbook.getSheetByName('Sheet2');

      resolveQueryDestination({ rawValue: 'Sheet2!B7', queryName: 'My Query', currentDestination: null });

      expect(sheet2.getRange).toHaveBeenCalledWith(7, 2);
    });

    it('throws a clear error when the sheet-qualified name does not exist', () => {
      installGasStubs();

      expect(() =>
        resolveQueryDestination({ rawValue: 'NoSuchSheet!B7', queryName: 'My Query', currentDestination: null })
      ).toThrow(/Sheet "NoSuchSheet" not found/);
    });

    it('blocks the save when the derived name already belongs to a different, unrelated named range', () => {
      const stubs = installGasStubs();
      stubs.SpreadsheetApp.getActiveSpreadsheet().setNamedRange('My_Query', { getName: () => 'My_Query' });

      expect(() =>
        resolveQueryDestination({ rawValue: 'B7', queryName: 'My Query', currentDestination: null })
      ).toThrow(/A named range called "My_Query" already exists/);
    });

    it("allows re-resolving to the same name when it is already this query's own current destination", () => {
      const stubs = installGasStubs();
      stubs.SpreadsheetApp.getActiveSpreadsheet().setNamedRange('My_Query', { getName: () => 'My_Query' });

      const result = resolveQueryDestination({
        rawValue: 'B7',
        queryName: 'My Query',
        currentDestination: 'My_Query',
      });

      expect(result).toEqual({ ok: true, destination: 'My_Query' });
    });
  });

  describe('name branch', () => {
    it('anchors at the current single-cell selection with no prompt', () => {
      const stubs = installGasStubs({ activeRange: { row: 3, col: 4 } });

      const result = resolveQueryDestination({
        rawValue: 'MyQueryData',
        queryName: 'My Query',
        currentDestination: null,
      });

      expect(result).toEqual({ ok: true, destination: 'MyQueryData' });
      expect(stubs.SpreadsheetApp.getUi().alert).not.toHaveBeenCalled();
    });

    it('confirms and proceeds with the top-left cell when more than one cell is selected and the user says yes', () => {
      const stubs = installGasStubs({
        activeRange: { row: 3, col: 4, numRows: 2, numColumns: 3 },
        uiAlertResponse: 'yes',
      });

      const result = resolveQueryDestination({
        rawValue: 'MyQueryData',
        queryName: 'My Query',
        currentDestination: null,
      });

      expect(result).toEqual({ ok: true, destination: 'MyQueryData' });
      expect(stubs.SpreadsheetApp.getUi().alert).toHaveBeenCalledWith(
        expect.stringContaining('6 cells'),
        stubs.SpreadsheetApp.getUi().ButtonSet.YES_NO
      );
      expect(stubs.SpreadsheetApp.getUi().alert.mock.calls[0][0]).toContain('D3');
    });

    it('declines without touching any named range when the user says no', () => {
      const stubs = installGasStubs({
        activeRange: { row: 1, col: 1, numRows: 2, numColumns: 2 },
        uiAlertResponse: 'no',
      });

      const result = resolveQueryDestination({
        rawValue: 'MyQueryData',
        queryName: 'My Query',
        currentDestination: null,
      });

      expect(result).toEqual({ ok: false, reason: 'declined' });
      expect(stubs.SpreadsheetApp._namedRanges.has('MyQueryData')).toBe(false);
    });

    it('blocks the save when the typed name already belongs to a different, unrelated named range', () => {
      const stubs = installGasStubs({ activeRange: { row: 3, col: 4 } });
      stubs.SpreadsheetApp.getActiveSpreadsheet().setNamedRange('MyQueryData', { getName: () => 'MyQueryData' });

      expect(() =>
        resolveQueryDestination({ rawValue: 'MyQueryData', queryName: 'My Query', currentDestination: null })
      ).toThrow(/A named range called "MyQueryData" already exists/);
    });

    it("allows re-resolving to the same name when it is already this query's own current destination", () => {
      const stubs = installGasStubs({ activeRange: { row: 3, col: 4 } });
      stubs.SpreadsheetApp.getActiveSpreadsheet().setNamedRange('MyQueryData', { getName: () => 'MyQueryData' });

      const result = resolveQueryDestination({
        rawValue: 'MyQueryData',
        queryName: 'My Query',
        currentDestination: 'MyQueryData',
      });

      expect(result).toEqual({ ok: true, destination: 'MyQueryData' });
    });
  });
});
