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
      setClientSecret: () => service,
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
function createRangeStub() {
  return {
    offset: jest.fn(() => createRangeStub()),
    isBlank: jest.fn(() => true),
    clear: jest.fn(),
    setValues: jest.fn(),
    setValue: jest.fn(),
  };
}

function createSpreadsheetAppStub() {
  const namedRanges = new Map();
  const workbook = {
    getNamedRanges: jest.fn(() =>
      [...namedRanges.keys()].map((name) => ({
        getName: () => name,
        getRange: () => namedRanges.get(name),
        setRange: jest.fn((r) => namedRanges.set(name, r)),
      }))
    ),
    setNamedRange: jest.fn((name, range) => namedRanges.set(name, range)),
    getActiveCell: jest.fn(() => createRangeStub()),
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
    alert: jest.fn(() => 'ok'),
    ButtonSet: { OK_CANCEL: 'OK_CANCEL' },
    Button: { OK: 'ok', CANCEL: 'cancel' },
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
 * Installs minimal GAS global stubs for a test. Call in beforeEach so
 * each test gets fresh, isolated state.
 * @param {{urlFetchResponses?: Array, oauth2?: object, importJsonRows?: Array<Array<*>>}} [overrides]
 * @returns {object} The installed stubs, for making assertions against.
 */
function installGasStubs(overrides = {}) {
  const stubs = {
    UrlFetchApp: createUrlFetchAppStub(overrides.urlFetchResponses),
    PropertiesService: createPropertiesServiceStub(),
    HtmlService: createHtmlServiceStub(),
    SpreadsheetApp: createSpreadsheetAppStub(),
    OAuth2: createOAuth2Stub(overrides.oauth2),
    ScriptApp: createScriptAppStub(),
    Logger: createLoggerStub(),
    Utilities: createUtilitiesStub(),
    ImportJSON: createImportJsonStub(overrides.importJsonRows),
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
