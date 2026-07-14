import { parseCsv } from './csv.js';

/**
 * A client for APIs that hand back CSV directly (e.g. Semantic
 * MediaWiki's Special:Ask with format=csv) rather than JSON - same
 * constructor shape and run(queryDef, variables) entry point as
 * ImportJsonClient/ApiClient, so it's usable anywhere a job expects a
 * client.
 *
 * Deliberately much simpler than ImportJsonClient: CSV data is already
 * flat/tabular by construction, so there's no root-path navigation, no
 * array-flattening, and (v1 scope) no pagination support - a source
 * API's own limit/offset query params, baked into the endpoint or
 * payload, are the only lever for that. Use ImportJsonClient (or
 * ApiClient with a caller-supplied queryDef.paginate) for APIs that
 * need more than a single request.
 */
class ImportCsvClient {
  /**
   * @param {{
   *   id: string,
   *   baseEndpoint: string,
   *   auth: {getHeaders: Function, hasAccess: Function, getAuthorizationUrl: Function, reset: Function},
   *   requestDefaults?: object,
   * }} options
   */
  constructor({ id, baseEndpoint, auth, requestDefaults = {} }) {
    this.id = id;
    this.baseEndpoint = baseEndpoint;
    this.auth = auth;
    this.requestDefaults = requestDefaults;
  }

  /**
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *}}} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<string>>>} A single-element array
   *   wrapping the parsed CSV rows (first row headers, the rest data),
   *   matching ImportJsonClient.run's/ApiClient.run's
   *   one-array-of-pages shape.
   */
  run(queryDef, variables = {}) {
    const { body } = queryDef.buildRequest(variables);
    const fetchOptions = {
      ...this.requestDefaults,
      method: queryDef.method,
      muteHttpExceptions: true,
      headers: {
        ...this.requestDefaults.headers,
        ...this.auth.getHeaders(),
      },
    };
    if (body !== null && body !== undefined) {
      fetchOptions.payload = body;
    }

    const response = UrlFetchApp.fetch(this.baseEndpoint, fetchOptions);
    return [parseCsv(response.getContentText())];
  }
}

export { ImportCsvClient };
