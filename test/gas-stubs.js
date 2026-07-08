import { jest } from '@jest/globals';

function createPropertiesServiceStub() {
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
  };
  return {
    getScriptProperties: jest.fn(() => properties),
    getDocumentProperties: jest.fn(() => properties),
    getUserProperties: jest.fn(() => properties),
    _store: store,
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

function createOAuth2Stub({ hasAccess = true, accessToken = 'fake-token' } = {}) {
  const services = new Map();
  const makeService = (name) => {
    const service = {
      setAuthorizationBaseUrl: () => service,
      setTokenUrl: () => service,
      setClientId: () => service,
      setClientSecret: () => service,
      setCallbackFunction: () => service,
      setScope: () => service,
      setGrantType: () => service,
      setPropertyStore: () => service,
      hasAccess: jest.fn(() => hasAccess),
      getAccessToken: jest.fn(() => accessToken),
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
  return {
    createHtmlOutput: jest.fn((content) => ({ getContent: () => content })),
    createTemplate: jest.fn((html) => ({
      evaluate: jest.fn(() => ({ getContent: () => html })),
    })),
  };
}

function createRangeStub() {
  const range = {
    offset: jest.fn(() => range),
    isBlank: jest.fn(() => true),
    clear: jest.fn(),
    setValues: jest.fn(),
    setValue: jest.fn(),
  };
  return range;
}

function createSpreadsheetAppStub() {
  const namedRanges = new Map();
  const workbook = {
    getNamedRanges: jest.fn(() =>
      [...namedRanges.keys()].map((name) => ({
        getName: () => name,
        getRange: () => namedRanges.get(name),
        setRange: jest.fn((r) => namedRanges.set(name, r)),
      })),
    ),
    setNamedRange: jest.fn((name, range) => namedRanges.set(name, range)),
    getActiveCell: jest.fn(() => createRangeStub()),
  };
  const menu = {
    addItem: jest.fn(() => menu),
    addToUi: jest.fn(),
  };
  const ui = {
    alert: jest.fn(() => 'ok'),
    ButtonSet: { OK_CANCEL: 'OK_CANCEL' },
    Button: { OK: 'ok', CANCEL: 'cancel' },
    createMenu: jest.fn(() => menu),
    showSidebar: jest.fn(),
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

function createLoggerStub() {
  return { log: jest.fn() };
}

/**
 * Installs minimal GAS global stubs for a test. Call in beforeEach so
 * each test gets fresh, isolated state.
 * @param {{urlFetchResponses?: Array, oauth2?: object}} [overrides]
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
  };
  Object.assign(globalThis, stubs);
  return stubs;
}

export { installGasStubs };
