import { ImportCsvClient } from '../src/server/api/ImportCsvClient.js';
import { ImportJsonClient } from '../src/server/api/ImportJsonClient.js';
import { ImportXmlClient } from '../src/server/api/ImportXmlClient.js';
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

  it('composes a {query, variables} envelope when structured variables are configured, coercing each value', () => {
    const query = {
      id: 'query-10',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      payload: 'query($after: String) { sessions(after: $after) { id } }',
      variables: [
        { name: 'after', value: 'null' },
        { name: 'first', value: '10' },
        { name: 'active', value: 'true' },
        { name: 'filter', value: '{"tag":"gm"}' },
        { name: 'label', value: 'not json' },
      ],
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(JSON.parse(built.body)).toEqual({
      query: 'query($after: String) { sessions(after: $after) { id } }',
      variables: { after: null, first: 10, active: true, filter: { tag: 'gm' }, label: 'not json' },
    });
  });

  it('leaves payload untouched (no envelope) when variables is absent - every query saved before this feature existed', () => {
    const query = {
      id: 'query-11',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/graphql',
      payload: '{"query":"{ x }","variables":{"after":null}}',
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(built.body).toBe('{"query":"{ x }","variables":{"after":null}}');
  });

  it('leaves payload untouched when variables is an empty array', () => {
    const query = {
      id: 'query-12',
      connectionId: 'conn-1',
      endpoint: 'https://example.com/api',
      payload: 'raw body text',
      variables: [],
      destination: 'Dest',
    };
    const connection = { id: 'conn-1', authType: 'none' };

    const built = buildJob(query, connection, stores).queryDef.buildRequest();

    expect(built.body).toBe('raw body text');
  });

  it("the job's transform unwraps ImportJsonClient's single-page result", () => {
    const query = { id: 'query-4', connectionId: 'conn-1', endpoint: 'https://example.com/api', destination: 'Dest' };
    const connection = { id: 'conn-1', authType: 'none' };

    const job = buildJob(query, connection, stores);
    const pages = job.client.run(job.queryDef, {});

    expect(job.transform(pages)).toEqual([['id'], [1]]);
    expect(importJson.parseJSONObject).toHaveBeenCalled();
  });

  describe('responseFormat: csv', () => {
    it('builds a job whose client is an ImportCsvClient bound to the query endpoint and connection auth', () => {
      const query = {
        id: 'query-csv-1',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        // JSON-only fields present on the query config but should be
        // completely ignored for a csv job, not error.
        importJsonQuery: '/data',
        responseRootPath: 'results',
        expandArraysAsColumns: true,
        paginationPageInfoPath: 'pageInfo',
        paginationCursorVariable: 'after',
        variables: [{ name: 'x', value: '1' }],
        destination: 'MyDest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);

      expect(job.id).toBe('query-csv-1');
      expect(job.destination).toBe('MyDest');
      expect(job.client).toBeInstanceOf(ImportCsvClient);
      expect(job.client.baseEndpoint).toBe('https://example.com/w/index.php');
    });

    it("the csv job's queryDef.buildRequest passes only method/payload through, defaulting method to GET", () => {
      const query = {
        id: 'query-csv-2',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);
      const built = job.queryDef.buildRequest();

      expect(job.queryDef.method).toBe('GET');
      expect(built).toEqual({ body: null, pagination: null });
    });

    it('threads payload through as the csv body untouched (no GraphQL variables envelope)', () => {
      const query = {
        id: 'query-csv-3',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        method: 'POST',
        responseFormat: 'csv',
        payload: 'q=some+query',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);
      const built = job.queryDef.buildRequest();

      expect(job.queryDef.method).toBe('POST');
      expect(built.body).toBe('q=some+query');
    });

    it("the csv job's transform unwraps ImportCsvClient's single-page result", () => {
      const stubs = installGasStubs({ urlFetchResponses: [{ text: 'a,b\n1,2\n' }] });
      const csvStores = makeStores(stubs);
      const query = {
        id: 'query-csv-4',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, csvStores);
      const pages = job.client.run(job.queryDef, {});

      expect(job.transform(pages)).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
    });

    it('threads paginationParam/Style/PageSize/Start through to the pagination config', () => {
      const query = {
        id: 'query-csv-5',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        paginationParam: 'page',
        paginationStyle: 'page',
        paginationPageSize: 50,
        paginationStart: 1,
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toEqual({ param: 'page', style: 'page', pageSize: 50, start: 1 });
    });

    it('leaves pagination null when paginationParam is blank, defaulting style to offset and start to 0', () => {
      const query = {
        id: 'query-csv-6',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toBeNull();
    });

    it('defaults paginationStyle to offset and paginationStart to 0 when only paginationParam/PageSize are set', () => {
      const query = {
        id: 'query-csv-7',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        paginationParam: 'offset',
        paginationPageSize: 100,
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toEqual({ param: 'offset', style: 'offset', pageSize: 100, start: 0 });
    });

    it('throws a clear error when paginationParam is set but paginationPageSize is missing', () => {
      const query = {
        id: 'query-csv-8',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/w/index.php',
        responseFormat: 'csv',
        paginationParam: 'offset',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      expect(() => buildJob(query, connection, stores)).toThrow(/Pagination page size is required/);
    });
  });

  describe('responseFormat: smw-ask', () => {
    it('builds a job whose client is an ImportCsvClient bound to the constructed Special:Ask endpoint', () => {
      const query = {
        id: 'query-smw-1',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Book type::Adventure Path issue]]\n|?Name\n|limit=500',
        responseFormat: 'smw-ask',
        // JSON/CSV-only fields present on the query config but should
        // be completely ignored for an smw-ask job, not error.
        endpoint: 'https://should-not-be-used.example.com',
        method: 'POST',
        payload: 'should not be sent',
        destination: 'MyDest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);

      expect(job.id).toBe('query-smw-1');
      expect(job.destination).toBe('MyDest');
      expect(job.client).toBeInstanceOf(ImportCsvClient);
      expect(job.client.baseEndpoint).toBe(
        'https://example.org/w/index.php?title=Special:Ask&q=%5B%5BBook+type%3A%3AAdventure+Path+issue%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow&po=%3FName%0A&limit=500'
      );
    });

    it("always uses GET with no body, ignoring the query's own method/payload fields", () => {
      const query = {
        id: 'query-smw-2',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]',
        method: 'POST',
        payload: 'ignored',
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);
      const built = job.queryDef.buildRequest();

      expect(job.queryDef.method).toBe('GET');
      expect(built.body).toBeNull();
    });

    it('defaults to an empty Ask query when smwAskQuery is absent, still building a valid endpoint', () => {
      const query = {
        id: 'query-smw-3',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);

      expect(job.client.baseEndpoint).toBe(
        'https://example.org/w/index.php?title=Special:Ask&q=&p=format%3Dcsv%2Fheaders%3Dshow&po='
      );
    });

    it('throws a clear error when smwAskQuery has an unrecognized line', () => {
      const query = {
        id: 'query-smw-5',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: 'not a valid ask query line',
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      expect(() => buildJob(query, connection, stores)).toThrow(/Unrecognized line in Ask query/);
    });

    it("the smw-ask job's transform unwraps ImportCsvClient's single-page result", () => {
      const stubs = installGasStubs({ urlFetchResponses: [{ text: 'a,b\n1,2\n' }] });
      const csvStores = makeStores(stubs);
      const query = {
        id: 'query-smw-4',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, csvStores);
      const pages = job.client.run(job.queryDef, {});

      expect(job.transform(pages)).toEqual([
        ['a', 'b'],
        ['1', '2'],
      ]);
    });

    it("derives pagination pageSize/start from the Ask query's own limit=/offset= when smwPaginate is true", () => {
      const query = {
        id: 'query-smw-6',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]\n|limit=250\n|offset=50',
        smwPaginate: true,
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toEqual({ param: 'offset', style: 'offset', pageSize: 250, start: 50 });
    });

    it('defaults start to 0 when the Ask query has limit= but no offset=', () => {
      const query = {
        id: 'query-smw-7',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]\n|limit=250',
        smwPaginate: true,
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toEqual({ param: 'offset', style: 'offset', pageSize: 250, start: 0 });
    });

    it('leaves pagination null when smwPaginate is not set', () => {
      const query = {
        id: 'query-smw-8',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]\n|limit=250',
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.pagination).toBeNull();
    });

    it('throws a clear error when smwPaginate is true but the Ask query has no limit=', () => {
      const query = {
        id: 'query-smw-9',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]',
        smwPaginate: true,
        responseFormat: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      expect(() => buildJob(query, connection, stores)).toThrow(
        /smw-ask pagination requires a limit= parameter in the Ask query/
      );
    });
  });

  describe('responseFormat: xml', () => {
    function xmlElement(name, { children = [], text = '' } = {}) {
      return {
        getName: () => name,
        getChildren: () => children,
        getText: () => text,
      };
    }

    it('builds a job whose client is an ImportXmlClient bound to the query endpoint and connection auth', () => {
      const query = {
        id: 'query-xml-1',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/feed.xml',
        responseFormat: 'xml',
        xmlRecordPath: 'channel/item',
        destination: 'MyDest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);

      expect(job.id).toBe('query-xml-1');
      expect(job.destination).toBe('MyDest');
      expect(job.client).toBeInstanceOf(ImportXmlClient);
      expect(job.client.baseEndpoint).toBe('https://example.com/feed.xml');
    });

    it("the job's queryDef.buildRequest passes through method/payload/xmlRecordPath, defaulting method to GET", () => {
      const query = {
        id: 'query-xml-2',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/feed.xml',
        responseFormat: 'xml',
        xmlRecordPath: 'entry',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);
      const built = job.queryDef.buildRequest();

      expect(job.queryDef.method).toBe('GET');
      expect(built).toEqual({ body: null, recordPath: 'entry' });
    });

    it('defaults recordPath to an empty string when xmlRecordPath is absent', () => {
      const query = {
        id: 'query-xml-3',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/feed.xml',
        responseFormat: 'xml',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const built = buildJob(query, connection, stores).queryDef.buildRequest();

      expect(built.recordPath).toBe('');
    });

    it("the xml job's transform unwraps ImportXmlClient's single-page result", () => {
      const feed = {
        getRootElement: () =>
          xmlElement('feed', { children: [xmlElement('entry', { children: [xmlElement('title', { text: 'A' })] })] }),
      };
      const stubs = installGasStubs({ xmlDocument: feed });
      const xmlStores = makeStores(stubs);
      const query = {
        id: 'query-xml-4',
        connectionId: 'conn-1',
        endpoint: 'https://example.com/feed.xml',
        responseFormat: 'xml',
        xmlRecordPath: 'entry',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, xmlStores);
      const pages = job.client.run(job.queryDef, {});

      expect(job.transform(pages)).toEqual([['title'], ['A']]);
    });
  });

  // apiStyle is the new, real, always-persisted field new queries save
  // going forward (see the 'responseFormat: smw-ask' describe block
  // above for proof the old, apiStyle-less shape still works too).
  describe('apiStyle', () => {
    it("apiStyle: 'smw-ask' builds the same Special:Ask job as responseFormat: 'smw-ask', with no responseFormat set", () => {
      const query = {
        id: 'query-style-smw',
        connectionId: 'conn-1',
        smwEndpoint: 'https://example.org/w/index.php',
        smwAskQuery: '[[Category::Foo]]',
        apiStyle: 'smw-ask',
        destination: 'Dest',
      };
      const connection = { id: 'conn-1', authType: 'none' };

      const job = buildJob(query, connection, stores);

      expect(job.client).toBeInstanceOf(ImportCsvClient);
      expect(job.client.baseEndpoint).toBe(
        'https://example.org/w/index.php?title=Special:Ask&q=%5B%5BCategory%3A%3AFoo%5D%5D&p=format%3Dcsv%2Fheaders%3Dshow&po='
      );
    });

    it("apiStyle: 'rest' with responseFormat: 'csv'/'xml' still pick ImportCsvClient/ImportXmlClient", () => {
      const connection = { id: 'conn-1', authType: 'none' };

      const csvJob = buildJob(
        {
          id: 'query-style-rest-csv',
          connectionId: 'conn-1',
          endpoint: 'https://example.com/w/index.php',
          apiStyle: 'rest',
          responseFormat: 'csv',
          destination: 'Dest',
        },
        connection,
        stores
      );
      expect(csvJob.client).toBeInstanceOf(ImportCsvClient);

      const xmlJob = buildJob(
        {
          id: 'query-style-rest-xml',
          connectionId: 'conn-1',
          endpoint: 'https://example.com/feed.xml',
          apiStyle: 'rest',
          responseFormat: 'xml',
          xmlRecordPath: 'entry',
          destination: 'Dest',
        },
        connection,
        stores
      );
      expect(xmlJob.client).toBeInstanceOf(ImportXmlClient);
    });

    it("apiStyle: 'rest' with responseFormat: 'json', and apiStyle: 'graphql' with no responseFormat, both pick ImportJsonClient", () => {
      const connection = { id: 'conn-1', authType: 'none' };

      const restJsonJob = buildJob(
        {
          id: 'query-style-rest-json',
          connectionId: 'conn-1',
          endpoint: 'https://example.com/api',
          apiStyle: 'rest',
          responseFormat: 'json',
          destination: 'Dest',
        },
        connection,
        stores
      );
      expect(restJsonJob.client).toBeInstanceOf(ImportJsonClient);

      const graphqlJob = buildJob(
        {
          id: 'query-style-graphql',
          connectionId: 'conn-1',
          endpoint: 'https://example.com/graphql',
          apiStyle: 'graphql',
          destination: 'Dest',
        },
        connection,
        stores
      );
      expect(graphqlJob.client).toBeInstanceOf(ImportJsonClient);
    });
  });
});
