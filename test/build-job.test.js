import { ImportJsonClient } from '../src/server/api/ImportJsonClient.js';
import { buildJob } from '../src/server/queries/buildJob.js';
import { installGasStubs, makeStores } from './gas-stubs.js';

describe('buildJob', () => {
  let stores;
  let importJson;

  beforeEach(() => {
    const stubs = installGasStubs({ importJsonRows: [['id'], [1]] });
    stores = makeStores(stubs);
    importJson = stubs.ImportJSON;
  });

  it('builds a job whose client is an ImportJsonClient bound to the query endpoint and connection auth', () => {
    const query = {
      id: 'query-1',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      method: 'POST',
      payload: '{"query":"{ x }"}',
      importJsonQuery: '/data',
      importJsonOptions: ['noHeaders', 'allHeaders'],
      destination: 'MyDest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);

    expect(job.id).toBe('query-1');
    expect(job.destination).toBe('MyDest');
    expect(job.client).toBeInstanceOf(ImportJsonClient);
    expect(job.client.baseEndpoint).toBe('https://example.com/graphql');
  });

  it("the job's queryDef.buildRequest passes through payload/query/options to ImportJsonClient", () => {
    const query = {
      id: 'query-2',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/api',
      method: 'GET',
      importJsonQuery: '/items',
      importJsonOptions: ['noInherit'],
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const built = job.queryDef.buildRequest();

    expect(job.queryDef.method).toBe('GET');
    expect(built).toEqual({
      body: null,
      query: '/items',
      options: 'noInherit',
      rootPath: '',
      expandArrays: true,
      paginationPageInfoPath: '',
      paginationCursorVariable: '',
    });
  });

  it("threads responseRootPath through to the job's queryDef as rootPath", () => {
    const query = {
      id: 'query-5',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      responseRootPath: 'data/mySessions/edges',
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const built = job.queryDef.buildRequest();

    expect(built.rootPath).toBe('data/mySessions/edges');
  });

  it("threads expandArraysAsColumns through to the job's queryDef as expandArrays", () => {
    const query = {
      id: 'query-6',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      expandArraysAsColumns: true,
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const built = job.queryDef.buildRequest();

    expect(built.expandArrays).toBe(true);
  });

  it('defaults expandArrays to true when expandArraysAsColumns is unset (e.g. a query saved before the option existed)', () => {
    const query = {
      id: 'query-7',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(built.expandArrays).toBe(true);
  });

  it('honors an explicit expandArraysAsColumns: false opt-out', () => {
    const query = {
      id: 'query-8',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      expandArraysAsColumns: false,
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(built.expandArrays).toBe(false);
  });

  it("threads paginationPageInfoPath/paginationCursorVariable through to the job's queryDef", () => {
    const query = {
      id: 'query-9',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      paginationPageInfoPath: 'data/mySessions/pageInfo',
      paginationCursorVariable: 'after',
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(built.paginationPageInfoPath).toBe('data/mySessions/pageInfo');
    expect(built.paginationCursorVariable).toBe('after');
  });

  it('defaults method to GET and query to "/" when omitted', () => {
    const query = { id: 'query-3', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'Dest' };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const built = job.queryDef.buildRequest();

    expect(job.queryDef.method).toBe('GET');
    expect(built).toEqual({
      body: null,
      query: '/',
      options: '',
      rootPath: '',
      expandArrays: true,
      paginationPageInfoPath: '',
      paginationCursorVariable: '',
    });
  });

  it("the job's transform unwraps ImportJsonClient's single-page result", () => {
    const query = { id: 'query-4', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'Dest' };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const pages = job.client.run(job.queryDef, {});

    expect(job.transform(pages)).toEqual([['id'], [1]]);
    expect(importJson.parseJSONObject).toHaveBeenCalled();
  });
});
