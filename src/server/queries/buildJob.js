import { ImportCsvClient } from '../api/ImportCsvClient.js';
import { ImportJsonClient } from '../api/ImportJsonClient.js';
import { ImportXmlClient } from '../api/ImportXmlClient.js';
import { buildAuth } from '../connections/buildAuth.js';
import { buildSpecialAskUrlFromQuery, parseAskQuery } from './buildAskUrl.js';

// A variable's value is stored exactly as typed (a raw string), so
// editing a query always shows back exactly what was typed - this
// coercion happens fresh at request-build time instead. JSON.parse
// gives numbers/booleans/null/objects/arrays their real type (10,
// true, null, {"a":1} etc.); anything that fails to parse (plain text
// like "hello") is used as a literal string.
function coerceVariableValue(rawValue) {
  try {
    return JSON.parse(rawValue);
  } catch (e) {
    return rawValue;
  }
}

// Builds the standard GraphQL-over-HTTP request body ({query,
// variables}) when a query has structured variables configured - in
// that case query.payload is just the GraphQL query text, not a full
// envelope. Falls back to using payload as-is (exactly today's
// behavior) when there are no variables, which is true of every query
// saved before this feature existed - so this is purely additive, no
// migration needed. ImportJsonClient's pagination-cursor injection
// (#withCursor) already expects a top-level "variables" object in the
// body it parses - this produces exactly that shape, so it needed no
// changes of its own.
function buildBody(query) {
  if (!query.variables || query.variables.length === 0) {
    return query.payload || null;
  }
  const variables = query.variables.reduce(
    (acc, variable) => ({ ...acc, [variable.name]: coerceVariableValue(variable.value) }),
    {}
  );
  return JSON.stringify({ query: query.payload, variables });
}

// Shared by both CSV-flavored branches below ('csv' and 'smw-ask') -
// they differ only in how the endpoint/method/body/pagination get
// decided, not in the job shape itself. ImportCsvClient.run() returns
// its single combined table wrapped in a single-element array, same
// convention as ImportJsonClient, so this transform works unchanged
// for either.
function buildCsvJob(query, endpoint, method, body, auth, pagination = null) {
  return {
    id: query.id,
    name: query.name,
    client: new ImportCsvClient({ id: query.id, baseEndpoint: endpoint, auth }),
    queryDef: {
      id: query.id,
      method,
      buildRequest: () => ({ body, pagination }),
    },
    transform: (pages) => pages[0],
    destination: query.destination,
  };
}

// Generic CSV pagination: query.paginationParam blank means no
// pagination (matches the blank-means-off convention already used for
// responseRootPath/paginationPageInfoPath elsewhere in this file).
function buildCsvPagination(query) {
  if (!query.paginationParam) {
    return null;
  }
  const pageSize = Number(query.paginationPageSize);
  if (!pageSize) {
    throw new Error('Pagination page size is required when a pagination parameter name is set.');
  }
  return {
    param: query.paginationParam,
    style: query.paginationStyle === 'page' ? 'page' : 'offset',
    pageSize,
    start: query.paginationStart ? Number(query.paginationStart) : 0,
  };
}

// smw-ask pagination reuses whatever limit=/offset= the Ask query
// itself already specifies (SMW's own convention, already recognized
// by buildAskUrl.js as top-level params) rather than asking for a
// redundant separate page-size field - there's no way to derive a
// sensible default page size without one, so a missing limit= is a
// hard error rather than a silent guess.
function buildSmwAskPagination(askQueryText) {
  const { parameters } = parseAskQuery(askQueryText);
  const limitParam = parameters.find((p) => p.key === 'limit');
  if (!limitParam) {
    throw new Error('smw-ask pagination requires a limit= parameter in the Ask query.');
  }
  const offsetParam = parameters.find((p) => p.key === 'offset');
  return {
    param: 'offset',
    style: 'offset',
    pageSize: Number(limitParam.value),
    start: offsetParam ? Number(offsetParam.value) : 0,
  };
}

/**
 * Turns a persisted query config plus its resolved connection into a
 * live job object ApiService.runJob/runJobs already knows how to run.
 * query.apiStyle === 'smw-ask' (Semantic MediaWiki's Special:Ask) uses
 * ImportCsvClient - not because SMW is a "response format" (it isn't;
 * Ask can return far more than CSV, this library just only speaks that
 * one), but because Special:Ask's CSV output is the shape this client
 * already knows how to parse. Its endpoint is computed fresh on every
 * call from a free-text Ask query (query.smwAskQuery, parsed by
 * buildSpecialAskUrlFromQuery - see that file's own doc comment)
 * rather than reading query.endpoint directly - always a GET with no
 * body, so Method/Payload never apply here. **Also matches
 * query.responseFormat === 'smw-ask'** - back-compat for any query
 * saved before apiStyle existed as a real persisted field; don't
 * remove that half of the check.
 * query.responseFormat === 'csv' (a hand-typed endpoint that happens
 * to return CSV directly) picks the same ImportCsvClient, with a
 * minimal queryDef - none of the ImportJSON-specific fields apply,
 * since CSV responses are already flat/tabular with no envelope to
 * navigate or flatten.
 * Both CSV-flavored paths support offset/page-based pagination (see
 * ImportCsvClient.run's own doc comment) - query.paginationParam for
 * 'csv' (blank means no pagination), query.smwPaginate for smw-ask
 * (deriving its page size/start from the Ask query's own limit=/
 * offset= rather than a redundant separate field).
 * query.responseFormat === 'xml' picks ImportXmlClient - a hand-typed
 * endpoint like 'csv', plus query.xmlRecordPath telling it which
 * repeating element represents one row (see that client's own doc
 * comment). No pagination support for xml in v1.
 * Every other query - responseFormat undefined/'json', true of every
 * query saved before this option existed, and also true of every
 * apiStyle: 'graphql' query (GraphQL-over-HTTP is always JSON, so
 * nothing needs to force-write an implicit responseFormat for it) -
 * keeps today's ImportJsonClient path unchanged.
 * @param {{id: string, connectionId: string, endpoint: string, method?: string, payload?: string, apiStyle?: string, responseFormat?: string, paginationParam?: string, paginationStyle?: string, paginationPageSize?: number, paginationStart?: number, smwEndpoint?: string, smwAskQuery?: string, smwPaginate?: boolean, xmlRecordPath?: string, variables?: Array<{name: string, value: string}>, importJsonQuery?: string, importJsonOptions?: string[], responseRootPath?: string, expandArraysAsColumns?: boolean, paginationPageInfoPath?: string, paginationCursorVariable?: string, destination: string}} query
 * @param {object} connection The connection config query.connectionId refers to.
 * @param {{user: GoogleAppsScript.Properties.Properties, script: GoogleAppsScript.Properties.Properties}} stores
 * @returns {{id: string, name: string, client: ImportJsonClient|ImportCsvClient|ImportXmlClient, queryDef: object, transform: Function, destination: string}}
 */
function buildJob(query, connection, stores) {
  const auth = buildAuth(connection, stores);

  if (query.apiStyle === 'smw-ask' || query.responseFormat === 'smw-ask') {
    const endpoint = buildSpecialAskUrlFromQuery(query.smwEndpoint, query.smwAskQuery || '');
    const pagination = query.smwPaginate ? buildSmwAskPagination(query.smwAskQuery || '') : null;
    return buildCsvJob(query, endpoint, 'GET', null, auth, pagination);
  }

  if (query.responseFormat === 'csv') {
    return buildCsvJob(
      query,
      query.endpoint,
      query.method || 'GET',
      query.payload || null,
      auth,
      buildCsvPagination(query)
    );
  }

  if (query.responseFormat === 'xml') {
    return {
      id: query.id,
      name: query.name,
      client: new ImportXmlClient({ id: query.id, baseEndpoint: query.endpoint, auth }),
      queryDef: {
        id: query.id,
        method: query.method || 'GET',
        buildRequest: () => ({ body: query.payload || null, recordPath: query.xmlRecordPath || '' }),
      },
      transform: (pages) => pages[0],
      destination: query.destination,
    };
  }

  const client = new ImportJsonClient({ id: query.id, baseEndpoint: query.endpoint, auth });

  return {
    id: query.id,
    name: query.name,
    client,
    queryDef: {
      id: query.id,
      method: query.method || 'GET',
      buildRequest: () => ({
        body: buildBody(query),
        query: query.importJsonQuery || '/',
        options: (query.importJsonOptions || []).join(','),
        rootPath: query.responseRootPath || '',
        // Default on - tabular, one-row-per-record output is this
        // library's primary use case. query.expandArraysAsColumns is
        // undefined for both brand-new queries and any query saved
        // before this option existed, so both cases pick up the
        // default; only an explicit false opts out.
        expandArrays: query.expandArraysAsColumns !== false,
        paginationPageInfoPath: query.paginationPageInfoPath || '',
        paginationCursorVariable: query.paginationCursorVariable || '',
      }),
    },
    // ImportJsonClient.run() already loops through every page itself
    // (see its own doc comment) and returns one combined, already-
    // flattened table wrapped in a single-element array - nothing left
    // for a job's transform to do but unwrap it.
    transform: (pages) => pages[0],
    destination: query.destination,
  };
}

export { buildJob };
