/**
 * Generic, transport-agnostic API fetch layer. Knows nothing about any
 * specific API's query shape or response format — that's supplied by
 * the caller via a query descriptor. GraphQL becomes "POST with a
 * query/variables body"; REST becomes "GET with querystring params."
 * Same executor either way.
 */
class ApiClient {
  /**
   * @typedef {{
   *   id: string,
   *   method: string,
   *   buildRequest: (vars: object) => {path?: string, query?: object, body?: *},
   *   paginate?: (response: *) => ({hasNext: boolean, nextVars: object}|null),
   * }} QueryDef
   */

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
   * Makes a single HTTP request, merging auth headers with any per-call
   * headers, JSON-encoding bodies, and parsing JSON responses.
   * @param {{method?: string, path?: string, headers?: object, query?: object, body?: *}} req
   * @returns {*} The parsed JSON response body.
   */
  request({ method = 'GET', path = '', headers = {}, query = null, body = null } = {}) {
    const url = ApiClient.#buildUrl(this.baseEndpoint, path, query);
    const options = {
      ...this.requestDefaults,
      method,
      muteHttpExceptions: true,
      headers: {
        ...this.requestDefaults.headers,
        ...this.auth.getHeaders(),
        ...headers,
      },
    };

    if (body !== null && body !== undefined) {
      options.contentType = options.contentType || 'application/json';
      options.payload = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const response = UrlFetchApp.fetch(url, options);
    const status = response.getResponseCode();
    const text = response.getContentText();

    if (status < 200 || status >= 300) {
      throw new Error(`ApiClient(${this.id}): request to ${url} failed with status ${status}: ${text}`);
    }

    return ApiClient.#parseJson(text);
  }

  /**
   * Executes a query descriptor, following pagination until exhausted.
   * @param {QueryDef} queryDef
   * @param {object} [variables] Initial variables passed to buildRequest.
   * @returns {Array<*>} One parsed response per page fetched. Combining/
   *   flattening across pages is the caller's job (e.g. a job's
   *   transform), since this layer has no idea what "the data" looks
   *   like inside any given response shape.
   */
  run(queryDef, variables = {}) {
    const pages = [];
    let vars = variables;
    let hasNext = true;

    while (hasNext) {
      const { path, query, body } = queryDef.buildRequest(vars);
      const response = this.request({ method: queryDef.method, path, query, body });
      pages.push(response);

      const next = queryDef.paginate ? queryDef.paginate(response) : null;
      if (next && next.hasNext) {
        vars = next.nextVars;
      } else {
        hasNext = false;
      }
    }

    return pages;
  }

  static #buildUrl(baseEndpoint, path, query) {
    let url = path ? `${baseEndpoint.replace(/\/$/, '')}/${String(path).replace(/^\//, '')}` : baseEndpoint;
    if (query) {
      const params = Object.entries(query)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
      if (params) {
        url += (url.includes('?') ? '&' : '?') + params;
      }
    }
    return url;
  }

  static #parseJson(text) {
    if (!text) {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error(`ApiClient: failed to parse response as JSON: ${e.message}`);
    }
  }
}

export { ApiClient };
