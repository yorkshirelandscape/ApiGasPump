/**
 * A drop-in alternative to ApiClient that delegates the entire
 * fetch+parse+flatten step to the ImportJSON library, rather than
 * fetching/parsing itself and leaving flattening to the caller's
 * transform. Same constructor shape and run(queryDef, variables) entry
 * point as ApiClient, so it's usable anywhere a job expects a client.
 *
 * Exists because ImportJSON's actual flattening engine (dynamic header
 * discovery across rows, path-based inclusion filtering, configurable
 * inheritance/truncation/title-casing) is meaningfully more capable
 * than reimplementing response-shaping here - and this library already
 * depends on ImportJSON as a Library, so there's no reason not to reuse
 * it directly. No pagination support (queries built through this
 * client always run to a single page) - if pagination is ever needed,
 * use ApiClient directly with a caller-supplied queryDef.paginate.
 */
class ImportJsonClient {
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
   * @param {{method?: string, body?: *, query?: string, options?: string}} req
   *   query/options are ImportJSON's own query/parseOptions parameters
   *   (comma-separated path filter and comma-separated flags), not to
   *   be confused with ApiClient's querystring-params `query`.
   * @returns {Array<Array<*>>} The flattened rows ImportJSON produces -
   *   first row headers, the rest data.
   */
  request({ method = 'GET', body = null, query = '/', options = '' } = {}) {
    const fetchOptions = {
      ...this.requestDefaults,
      method,
      muteHttpExceptions: true,
      headers: {
        ...this.requestDefaults.headers,
        ...this.auth.getHeaders(),
      },
    };
    if (body !== null && body !== undefined) {
      fetchOptions.contentType = fetchOptions.contentType || 'application/json';
      fetchOptions.payload = body;
    }

    return ImportJSON.ImportJSONAdvanced(
      this.baseEndpoint,
      fetchOptions,
      query,
      options,
      ImportJSON.includeXPath,
      ImportJSON.defaultTransform
    );
  }

  /**
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *, query?: string, options?: string}}} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<*>>>} A single-element array wrapping
   *   ImportJSON's flattened rows, matching ApiClient.run's
   *   one-array-of-pages shape (always exactly one page here).
   */
  run(queryDef, variables = {}) {
    const { body, query, options } = queryDef.buildRequest(variables);
    return [this.request({ method: queryDef.method, body, query, options })];
  }
}

export { ImportJsonClient };
