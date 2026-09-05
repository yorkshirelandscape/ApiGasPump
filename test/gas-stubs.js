import crypto from 'node:crypto';

import { jest } from '@jest/globals';

function createPropertiesStub() {
  const store = new Map();
  const properties = {
    getProperty: jest.fn((key) => (store.has(key) ? store.get(key) : null)),
    setProperty: jest.fn((key, value) => {
      store.set(key, value);
      return properties;
    }),
    deleteProperty: jest.fn((key) => {
      store.delete(key);
      return properties;
    }),
    _store: store,
  };
  return properties;
}

function createPropertiesServiceStub() {
  // Genuinely separate stores, matching real GAS semantics, so tests
  // can verify a 'user' vs 'script' propertyStore choice actually
  // isolates values rather than silently sharing one bucket.
  const scriptProperties = createPropertiesStub();
  const documentProperties = createPropertiesStub();
  const userProperties = createPropertiesStub();
  return {
    getScriptProperties: jest.fn(() => scriptProperties),
    getDocumentProperties: jest.fn(() => documentProperties),
    getUserProperties: jest.fn(() => userProperties),
  };
}

/**
 * @param {Array<{status?: number, text?: string}|Function>} [responses]
 *   A queue of canned responses (or functions computing one from the
 *   request) returned by successive fetch() calls, in order.
 */
function createUrlFetchAppStub(responses = []) {
  const queue = [...responses];
  const fetch = jest.fn((url, options) => {
    const next = queue.shift();
    const resolved = typeof next === 'function' ? next(url, options) : next;
    const status = resolved?.status ?? 200;
    const text = resolved?.text ?? '{}';
    return {
      getResponseCode: () => status,
      getContentText: () => text,
    };
  });
  return { fetch };
}

/**
 * @param {?boolean} [token] The value getToken() should return - defaults
 *   to a token that expires an hour from now when hasAccess is true, or
 *   null (no stored token) when hasAccess is false. Pass an explicit
 *   object (e.g. with an already-past expiresAt) to test isAuthorizedLocally()
 *   scenarios independently of hasAccess.
 */
function createOAuth2Stub({ hasAccess = true, accessToken = 'fake-token', token } = {}) {
  const defaultToken = hasAccess
    ? { access_token: accessToken, expiresAt: Math.floor(Date.now() / 1000) + 3600 }
    : null;
  const resolvedToken = token !== undefined ? token : defaultToken;
  const services = new Map();
  const makeService = (name) => {
    const service = {
      setAuthorizationBaseUrl: () => service,
      setTokenUrl: () => service,
      setClientId: () => service,
      setClientSecret: jest.fn(() => service),
      setCallbackFunction: () => service,
      setScope: () => service,
      setGrantType: jest.fn(() => service),
      setPropertyStore: jest.fn(() => service),
      hasAccess: jest.fn(() => hasAccess),
      getAccessToken: jest.fn(() => accessToken),
      getToken: jest.fn(() => resolvedToken),
      getAuthorizationUrl: jest.fn(() => `https://example.com/authorize?service=${name}`),
      reset: jest.fn(),
      handleCallback: jest.fn(() => true),
    };
    return service;
  };
  return {
    createService: jest.fn((name) => {
      const service = makeService(name);
      services.set(name, service);
      return service;
    }),
    getServiceNames: jest.fn(() => [...services.keys()]),
  };
}

function createHtmlServiceStub() {
  const makeOutput = (content) => {
    const output = {
      getContent: () => content,
      setTitle: jest.fn(() => output),
      setWidth: jest.fn(() => output),
      setHeight: jest.fn(() => output),
    };
    return output;
  };
  return {
    createHtmlOutput: jest.fn((content) => makeOutput(content)),
    createHtmlOutputFromFile: jest.fn((filename) => makeOutput(`[file:${filename}]`)),
    createTemplate: jest.fn((html) => ({
      evaluate: jest.fn(() => makeOutput(html)),
    })),
  };
}

// offset() returns a genuinely distinct stub (as a real Range would for
// a different-sized range), not the same object - lets tests tell
// apart "the range about to be cleared" from "the range about to be
// written into" when they're not the same size (see setDataRange).
// Optional row/col/numRows/numColumns give the stub a real position and
// size (both default to a single cell at 1,1, matching every call site
// that predates this - see resolveQueryDestination's tests for the
// positioned/multi-cell use). Optional sheet lets getSheet() resolve
// back to whichever sheet stub created this range (defaults to null -
// every call site that predates this never calls getSheet()).
function createRangeStub({ row = 1, col = 1, numRows = 1, numColumns = 1, sheet = null } = {}) {
  const range = {
    offset: jest.fn(() => createRangeStub()),
    isBlank: jest.fn(() => true),
    clear: jest.fn(),
    // Chainable, like the real Range methods - lets code under test
    // fluently call e.g. .setValues(x).setFontFamily(y).setWrap(false)
    // the way real GAS Range methods do.
    setValues: jest.fn(() => range),
    setValue: jest.fn(() => range),
    setFontFamily: jest.fn(() => range),
    setWrap: jest.fn(() => range),
    activate: jest.fn(() => range),
    getNumRows: jest.fn(() => numRows),
    getNumColumns: jest.fn(() => numColumns),
    getRow: jest.fn(() => row),
    getColumn: jest.fn(() => col),
    getSheet: jest.fn(() => sheet),
    // 1-based, relative to this range's own top-left - real GAS
    // Range.getCell semantics - so getCell(1, 1) on a multi-cell
    // selection returns that selection's own top-left absolute cell.
    getCell: jest.fn((r, c) => createRangeStub({ row: row + r - 1, col: col + c - 1, sheet })),
  };
  return range;
}

const A1_CELL_RE = /^([A-Za-z]+)([0-9]+)$/;

// Minimal A1-notation parser for the stub's own getRange(a1) overload -
// not the real thing (see resolveDestination.js's own A1_CELL_RE for
// that), just enough to give an A1-addressed range stub a real
// row/col so getRow()/getColumn() stay meaningful.
function parseA1Cell(a1) {
  const match = A1_CELL_RE.exec(a1);
  if (!match) {
    throw new Error(`gas-stubs: getRange("${a1}") isn't a plain A1 cell reference the stub understands.`);
  }
  const [, letters, rowText] = match;
  let col = 0;
  for (const ch of letters.toUpperCase()) {
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  return { row: Number(rowText), col };
}

/**
 * @param {{activeRange?: {row: number, col: number, numRows?: number, numColumns?: number}, sheetNames?: Array<string>, uiAlertResponse?: 'yes'|'no'|'ok'|'cancel'}} [options]
 *   activeRange configures what getActiveRange() returns (defaults to a
 *   single cell at 1,1, i.e. no selection override needed for tests
 *   that don't care). sheetNames seeds which names getSheetByName()
 *   resolves (defaults to just 'Sheet1'). uiAlertResponse controls what
 *   ui.alert() returns - defaults to 'ok', preserving every test
 *   written before the Yes/No variant existed.
 */
function createSpreadsheetAppStub({ activeRange, sheetNames = ['Sheet1'], uiAlertResponse = 'ok' } = {}) {
  const namedRanges = new Map();
  // Which sheet names currently "exist" - starts from sheetNames but
  // grows via insertSheet, so a test can create a sheet and then find
  // it again via getSheetByName, same as real Sheets.
  const existingSheetNames = new Set(sheetNames);
  // Memoized by name so repeated lookups (e.g. one in the code under
  // test, one in the test's own assertion) return the same mock
  // object, not a fresh jest.fn() each time.
  const sheets = new Map();
  const sheetStub = (name) => {
    if (!sheets.has(name)) {
      // Memoized by "row,col,numRows,numColumns" too - same reasoning as
      // sheets themselves (see above): code under test and a test's own
      // assertion both calling getRange(2, 1, 3, 1) need to see the same
      // mock, not two independent ones that each think they were never
      // called. Every 2-arg/A1-string call implicitly asks for a single
      // cell (numRows/numColumns default to 1), so pre-existing call
      // sites keep resolving to the same key shape they always did.
      const ranges = new Map();
      const sheet = {
        getName: () => name,
        // Supports both the numeric (row, col[, numRows, numColumns])
        // form used throughout this codebase and a plain A1-notation
        // string ("M2") - real Sheet.getRange() supports both, and
        // depositWrapperCode's fixed-cell fallback is naturally
        // expressed as A1 text.
        getRange: jest.fn((rowOrA1, col, numRows = 1, numColumns = 1) => {
          const { row, col: colNum } = typeof rowOrA1 === 'string' ? parseA1Cell(rowOrA1) : { row: rowOrA1, col };
          const key = `${row},${colNum},${numRows},${numColumns}`;
          if (!ranges.has(key)) {
            ranges.set(key, createRangeStub({ row, col: colNum, numRows, numColumns, sheet }));
          }
          return ranges.get(key);
        }),
        activate: jest.fn(),
      };
      sheets.set(name, sheet);
    }
    return sheets.get(name);
  };
  const workbook = {
    getNamedRanges: jest.fn(() =>
      [...namedRanges.keys()].map((name) => ({
        getName: () => name,
        getRange: () => namedRanges.get(name),
        setRange: jest.fn((r) => namedRanges.set(name, r)),
      }))
    ),
    setNamedRange: jest.fn((name, range) => namedRanges.set(name, range)),
    getRangeByName: jest.fn((name) => namedRanges.get(name) || null),
    getActiveCell: jest.fn(() => createRangeStub()),
    getActiveSheet: jest.fn(() => sheetStub(sheetNames[0])),
    getSheetByName: jest.fn((name) => (existingSheetNames.has(name) ? sheetStub(name) : null)),
    insertSheet: jest.fn((name) => {
      existingSheetNames.add(name);
      return sheetStub(name);
    }),
    setActiveSheet: jest.fn(),
    getActiveRange: jest.fn(() => (activeRange ? createRangeStub(activeRange) : createRangeStub())),
    toast: jest.fn(),
  };
  // Each createMenu() call returns its own distinct stub (as the real
  // Menu builder does), tracking its own items/submenus, so tests can
  // tell apart "the top-level menu got this item" from "a submenu did".
  const createMenuStub = (name) => {
    const items = [];
    const menuStub = {
      name,
      items,
      addItem: jest.fn((caption, functionName) => {
        items.push({ type: 'item', caption, functionName });
        return menuStub;
      }),
      addSubMenu: jest.fn((subMenu) => {
        items.push({ type: 'submenu', subMenu });
        return menuStub;
      }),
      addSeparator: jest.fn(() => menuStub),
      addToUi: jest.fn(),
    };
    return menuStub;
  };
  const ui = {
    alert: jest.fn(() => uiAlertResponse),
    ButtonSet: { OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
    Button: { OK: 'ok', CANCEL: 'cancel', YES: 'yes', NO: 'no' },
    createMenu: jest.fn((name) => createMenuStub(name)),
    showSidebar: jest.fn(),
    showModalDialog: jest.fn(),
  };
  return {
    getActiveSpreadsheet: jest.fn(() => workbook),
    getUi: jest.fn(() => ui),
    _namedRanges: namedRanges,
  };
}

function createScriptAppStub() {
  return { getScriptId: jest.fn(() => 'fake-script-id') };
}

/**
 * @param {Array<Array<*>>} [rows] The flattened rows parseJSONObject
 *   should return - defaults to a trivial one-column, one-row table.
 */
function createImportJsonStub(rows = [['header'], ['value']]) {
  return {
    parseJSONObject: jest.fn(() => rows),
    includeXPath: jest.fn(),
    defaultTransform: jest.fn(),
  };
}

function createLoggerStub() {
  return { log: jest.fn() };
}

/**
 * Backed by Node's real crypto/Buffer rather than a fake, so tests
 * exercise genuine HMAC-SHA256/base64 math - not just self-consistency
 * with whatever assumptions the code under test happens to make.
 * Converts at the boundary to/from GAS's signed-byte (-128..127, Java
 * byte[] convention) representation to faithfully match what
 * Utilities' real methods return.
 */
function createUtilitiesStub() {
  const toSignedBytes = (buffer) => Array.from(buffer, (b) => (b > 127 ? b - 256 : b));
  const toBuffer = (signedBytes) => Buffer.from(signedBytes.map((b) => (b < 0 ? b + 256 : b)));
  const toNodeBytes = (value) => (typeof value === 'string' ? Buffer.from(value, 'utf8') : toBuffer(value));

  return {
    getUuid: jest.fn(() => crypto.randomUUID()),
    computeHmacSha256Signature: jest.fn((value, key) => {
      const hmac = crypto.createHmac('sha256', toNodeBytes(key));
      hmac.update(toNodeBytes(value));
      return toSignedBytes(hmac.digest());
    }),
    base64Encode: jest.fn((value) => toNodeBytes(value).toString('base64')),
    base64Decode: jest.fn((value) => toSignedBytes(Buffer.from(value, 'base64'))),
    newBlob: jest.fn((value) => {
      const buffer = toNodeBytes(value);
      return {
        getBytes: jest.fn(() => toSignedBytes(buffer)),
        getDataAsString: jest.fn(() => buffer.toString('utf8')),
      };
    }),
  };
}

/**
 * @param {*|Function} [document] What XmlService.parse() should
 *   return - a pre-built fake Document (see
 *   test/import-xml-client.test.js's own element()/document()
 *   helpers), not a real string-to-tree parser. Deliberately not
 *   reimplemented here either - ImportXmlClient trusts the real
 *   XmlService directly rather than hand-rolling XML parsing (unlike
 *   parseCsv), so nothing in this codebase needs a working fake
 *   parser, only a stand-in for whatever tree a real parse would have
 *   produced from given XML text. Pass a function instead of a plain
 *   document to simulate a genuine parse failure (it's called with the
 *   fetched text and can throw, matching what a real malformed
 *   response would do).
 */
function createXmlServiceStub(document) {
  return {
    parse: jest.fn((text) => {
      if (typeof document === 'function') {
        return document(text);
      }
      if (!document) {
        throw new Error('XmlService stub: no document configured - pass overrides.xmlDocument to installGasStubs.');
      }
      return document;
    }),
  };
}

/**
 * Installs minimal GAS global stubs for a test. Call in beforeEach so
 * each test gets fresh, isolated state.
 * @param {{urlFetchResponses?: Array, oauth2?: object, importJsonRows?: Array<Array<*>>, activeRange?: object, sheetNames?: Array<string>, uiAlertResponse?: string, xmlDocument?: *}} [overrides]
 * @returns {object} The installed stubs, for making assertions against.
 */
function installGasStubs(overrides = {}) {
  const stubs = {
    UrlFetchApp: createUrlFetchAppStub(overrides.urlFetchResponses),
    PropertiesService: createPropertiesServiceStub(),
    HtmlService: createHtmlServiceStub(),
    SpreadsheetApp: createSpreadsheetAppStub({
      activeRange: overrides.activeRange,
      sheetNames: overrides.sheetNames,
      uiAlertResponse: overrides.uiAlertResponse,
    }),
    OAuth2: createOAuth2Stub(overrides.oauth2),
    ScriptApp: createScriptAppStub(),
    Logger: createLoggerStub(),
    Utilities: createUtilitiesStub(),
    ImportJSON: createImportJsonStub(overrides.importJsonRows),
    XmlService: createXmlServiceStub(overrides.xmlDocument),
  };
  Object.assign(globalThis, stubs);
  return stubs;
}

/**
 * Builds the {user, script} Properties stores the library now requires
 * every storage-touching call to receive explicitly (see
 * src/server/api/auth/propertyStore.js for why) - convenience for
 * tests, mirroring what a real consuming project's wrapper functions
 * do via PropertiesService.getUserProperties()/getScriptProperties().
 * @param {object} stubs The object returned by installGasStubs().
 */
function makeStores(stubs) {
  return { user: stubs.PropertiesService.getUserProperties(), script: stubs.PropertiesService.getScriptProperties() };
}

export { installGasStubs, makeStores };
