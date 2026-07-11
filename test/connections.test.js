import { HeaderAuth } from '../src/server/api/auth/HeaderAuth.js';
import {
  deleteConnection,
  getConnectionAuthorizationUrl,
  getConnectionIdByName,
  importConnectionSecret,
  listConnections,
  saveConnection,
  setConnectionSecret,
  shareConnectionSecret,
  showConnectionsSidebar,
} from '../src/server/connections.js';
import { installGasStubs } from './gas-stubs.js';

describe('connections server functions', () => {
  beforeEach(() => {
    installGasStubs();
  });

  it('getConnectionAuthorizationUrl returns the OAuth2 consent URL for an oauth2 connection', () => {
    saveConnection({
      id: 'oauth-conn',
      name: 'OAuth conn',
      baseEndpoint: 'https://example.com/api',
      authType: 'oauth2',
      oauth2: {
        clientId: 'id',
        clientSecret: 'secret',
        authEndpoint: 'https://example.com/authorize',
        tokenEndpoint: 'https://example.com/token',
      },
    });

    expect(getConnectionAuthorizationUrl('oauth-conn')).toBe('https://example.com/authorize?service=oauth-conn');
  });

  it('getConnectionAuthorizationUrl returns null for a non-interactive connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(getConnectionAuthorizationUrl('none-conn')).toBeNull();
  });

  it('getConnectionAuthorizationUrl throws for an unknown connection id', () => {
    expect(() => getConnectionAuthorizationUrl('missing')).toThrow(/No connection found/);
  });

  it("shareConnectionSecret exports the connection's stored header value, importable elsewhere", () => {
    saveConnection({
      id: 'header-conn',
      name: 'Header conn',
      baseEndpoint: 'https://example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });
    new HeaderAuth('header-conn', { headerName: 'X-Api-Key', headerValue: 'top-secret' });

    const blob = shareConnectionSecret('header-conn', 'a passphrase');

    new HeaderAuth('header-conn', { headerName: 'X-Api-Key' }).reset();
    importConnectionSecret('header-conn', blob, 'a passphrase');

    expect(new HeaderAuth('header-conn', { headerName: 'X-Api-Key' }).getValue()).toBe('top-secret');
  });

  it('shareConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(() => shareConnectionSecret('none-conn', 'pass')).toThrow(/not a header-auth connection/);
  });

  it('shareConnectionSecret throws when no secret has been set yet', () => {
    saveConnection({
      id: 'header-conn-empty',
      name: 'Header conn',
      baseEndpoint: 'https://example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });

    expect(() => shareConnectionSecret('header-conn-empty', 'pass')).toThrow(/no secret set/);
  });

  it('importConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(() => importConnectionSecret('none-conn', 'blob', 'pass')).toThrow(/not a header-auth connection/);
  });

  it('deleteConnection removes it from the list', () => {
    saveConnection({ id: 'to-delete', name: 'Gone soon', baseEndpoint: 'https://example.com', authType: 'none' });

    deleteConnection('to-delete');

    expect(() => getConnectionAuthorizationUrl('to-delete')).toThrow(/No connection found/);
  });

  it('showConnectionsSidebar shows the connections.html file in a sidebar', () => {
    showConnectionsSidebar();

    expect(globalThis.HtmlService.createHtmlOutputFromFile).toHaveBeenCalledWith('connections');
    expect(globalThis.SpreadsheetApp.getUi().showSidebar).toHaveBeenCalled();
  });

  it("setConnectionSecret sets a header connection's value directly", () => {
    saveConnection({
      id: 'header-direct',
      name: 'Header conn',
      baseEndpoint: 'https://example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });

    setConnectionSecret('header-direct', 'set-directly');

    expect(new HeaderAuth('header-direct', { headerName: 'X-Api-Key' }).getValue()).toBe('set-directly');
  });

  it('setConnectionSecret throws for a non-header connection', () => {
    saveConnection({ id: 'none-conn', name: 'None', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(() => setConnectionSecret('none-conn', 'value')).toThrow(/not a header-auth connection/);
  });

  it('listConnections annotates each connection with a status summary', () => {
    saveConnection({ id: 'none-conn', name: 'None', baseEndpoint: 'https://example.com', authType: 'none' });
    saveConnection({
      id: 'header-set',
      name: 'Header set',
      baseEndpoint: 'https://example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });
    setConnectionSecret('header-set', 'a-value');
    saveConnection({
      id: 'header-unset',
      name: 'Header unset',
      baseEndpoint: 'https://example.com',
      authType: 'header',
      headerName: 'X-Api-Key',
    });
    saveConnection({
      id: 'oauth-authorized',
      name: 'OAuth',
      baseEndpoint: 'https://example.com',
      authType: 'oauth2',
      oauth2: {
        clientId: 'id',
        clientSecret: 'secret',
        authEndpoint: 'https://example.com/authorize',
        tokenEndpoint: 'https://example.com/token',
      },
    });

    const byId = Object.fromEntries(listConnections().map((c) => [c.id, c.status]));

    expect(byId['none-conn']).toEqual({});
    expect(byId['header-set']).toEqual({ hasSecret: true });
    expect(byId['header-unset']).toEqual({ hasSecret: false });
    expect(byId['oauth-authorized']).toEqual({ authorized: true });
  });

  it('saveConnection without an id assigns a fresh one, usable right away for follow-up calls', () => {
    const saved = saveConnection({ name: 'New one', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(saved.id).toEqual(expect.any(String));
    expect(getConnectionAuthorizationUrl(saved.id)).toBeNull();
  });

  it('getConnectionIdByName resolves a unique name to its id', () => {
    const saved = saveConnection({ name: 'Findable', baseEndpoint: 'https://example.com', authType: 'none' });

    expect(getConnectionIdByName('Findable')).toBe(saved.id);
  });

  it('getConnectionIdByName throws when no connection has that name', () => {
    expect(() => getConnectionIdByName('Does not exist')).toThrow(/No connection found with name/);
  });

  it('getConnectionIdByName throws when the name is ambiguous', () => {
    saveConnection({ name: 'Duplicate', baseEndpoint: 'https://a.example.com', authType: 'none' });
    saveConnection({ name: 'Duplicate', baseEndpoint: 'https://b.example.com', authType: 'none' });

    expect(() => getConnectionIdByName('Duplicate')).toThrow(/Multiple connections are named/);
  });
});
