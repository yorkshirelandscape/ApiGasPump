/**
 * A drop-in alternative to ApiClient that delegates the flattening step
 * to the ImportJSON library, rather than leaving response-shaping to
 * the caller's transform. Same constructor shape and run(queryDef,
 * variables) entry point as ApiClient, so it's usable anywhere a job
 * expects a client.
 *
 * Exists because ImportJSON's actual flattening engine (dynamic header
 * discovery across rows, path-based inclusion filtering, configurable
 * inheritance/truncation/title-casing) is meaningfully more capable
 * than reimplementing response-shaping here - and this library already
 * depends on ImportJSON as a Library, so there's no reason not to reuse
 * it directly. Does its own fetch/parse (rather than calling
 * ImportJSON.ImportJSONAdvanced, which owns that step internally) so a
 * rootPath can unwrap an envelope - e.g. a GraphQL response's
 * "data"/query-name/pagination wrapping - before ImportJSON ever sees
 * it, the same way a hand-written script would reach into
 * `result.data.mySessions.edges` before flattening. No pagination
 * support (queries built through this client always run to a single
 * page) - if pagination is ever needed, use ApiClient directly with a
 * caller-supplied queryDef.paginate.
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
   * @param {{method?: string, body?: *, query?: string, options?: string, rootPath?: string, expandArrays?: boolean}} req
   *   query/options are ImportJSON's own query/parseOptions parameters
   *   (comma-separated path filter and comma-separated flags), not to
   *   be confused with ApiClient's querystring-params `query`. rootPath
   *   is a slash-separated path (same separator as ImportJSON's own
   *   query paths) navigated into the parsed response before handing
   *   it to ImportJSON - e.g. "data/mySessions/edges" to skip past a
   *   GraphQL envelope. Empty/omitted means flatten the whole response.
   *   expandArrays converts every array-of-objects *nested inside* each
   *   top-level record (not the top-level record list itself) into an
   *   index-keyed object before flattening - see #expand's doc comment.
   * @returns {Array<Array<*>>} The flattened rows ImportJSON produces -
   *   first row headers, the rest data.
   */
  request({ method = 'GET', body = null, query = '/', options = '', rootPath = '', expandArrays = false } = {}) {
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

    const response = UrlFetchApp.fetch(this.baseEndpoint, fetchOptions);
    const parsed = JSON.parse(response.getContentText());
    let rootObject = ImportJsonClient.#navigate(parsed, rootPath);
    if (expandArrays) {
      rootObject = ImportJsonClient.#expand(rootObject, false);
    }

    return ImportJSON.parseJSONObject(rootObject, query, options, ImportJSON.includeXPath, ImportJSON.defaultTransform);
  }

  /**
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *, query?: string, options?: string, rootPath?: string, expandArrays?: boolean}}} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<*>>>} A single-element array wrapping
   *   ImportJSON's flattened rows, matching ApiClient.run's
   *   one-array-of-pages shape (always exactly one page here).
   */
  run(queryDef, variables = {}) {
    const { body, query, options, rootPath, expandArrays } = queryDef.buildRequest(variables);
    return [this.request({ method: queryDef.method, body, query, options, rootPath, expandArrays })];
  }

  static #navigate(object, path) {
    if (!path) {
      return object;
    }
    let value = object;
    for (const segment of path.split('/').filter(Boolean)) {
      if (value == null || !(segment in value)) {
        throw new Error(`ImportJsonClient: response root path "${path}" not found (missing "${segment}").`);
      }
      value = value[segment];
    }
    return value;
  }

  /**
   * ImportJSON's flattener starts a new row for every element of an
   * array-of-objects it walks into, at any depth - so a record with
   * several array-valued sub-fields (e.g. a session with both GM
   * signups and virtual tabletops) doesn't produce one row per record;
   * it produces one row per sub-array element, stacked, with unrelated
   * columns bleeding across via ImportJSON's inherit-from-row-above
   * behavior. To get "one row per top-level record, sub-arrays spread
   * into numbered columns" instead, this recursively replaces every
   * array-of-objects *below* the top-level record list with a plain
   * object keyed by 1-based position (e.g. players: [a, b] becomes
   * players: {1: a, 2: b}) - ImportJSON treats plain objects as more
   * columns on the current row, never a new row, so nothing below a
   * record ever splits it. The top-level list itself (insideRecord
   * false on the initial call) is left as a real array, since that's
   * what should still produce one row per element.
   */
  static #expand(value, insideRecord) {
    if (Array.isArray(value)) {
      if (!ImportJsonClient.#isObjectArray(value)) {
        return value;
      }
      if (!insideRecord) {
        return value.map((item) => ImportJsonClient.#expand(item, true));
      }
      const pivoted = {};
      value.forEach((item, index) => {
        pivoted[index + 1] = ImportJsonClient.#expand(item, true);
      });
      return pivoted;
    }
    if (ImportJsonClient.#isObject(value)) {
      const out = {};
      for (const key of Object.keys(value)) {
        out[key] = ImportJsonClient.#expand(value[key], insideRecord);
      }
      return out;
    }
    return value;
  }

  static #isObject(value) {
    return Object.prototype.toString.call(value) === '[object Object]';
  }

  static #isObjectArray(value) {
    return value.some((item) => ImportJsonClient.#isObject(item));
  }
}

export { ImportJsonClient };
