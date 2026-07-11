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
   *   expandArrays (default true - pass false to opt out) fully
   *   flattens each top-level record before handing it to ImportJSON -
   *   see #expand's doc comment for the exact header-naming rules.
   * @returns {Array<Array<*>>} The flattened rows ImportJSON produces -
   *   first row headers, the rest data.
   */
  request({ method = 'GET', body = null, query = '/', options = '', rootPath = '', expandArrays = true } = {}) {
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
      rootObject = ImportJsonClient.#expand(rootObject);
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
   * Finds the top-level record-producing array - the response itself,
   * if it's already an array of objects, or the first array of objects
   * reached while descending through wrapper objects otherwise (e.g. a
   * GraphQL response whose actual records sit a level or two below a
   * shared "data"/query-name wrapper) - and replaces each record with
   * a fully flattened version of itself (see #flattenRecord). Anything
   * outside that array (wrapper objects around it) is left untouched,
   * so ImportJSON's own native walk still handles it normally,
   * including inheriting any wrapper-level sibling fields down into
   * every row the way it always has.
   *
   * This exists because ImportJSON's flattener starts a new row for
   * every element of an array-of-objects it walks into, at any depth -
   * so a record with several array-valued sub-fields (e.g. a session
   * with both GM signups and virtual tabletops) doesn't produce one
   * row per record; it produces one row per sub-array element,
   * stacked, with unrelated columns bleeding across via ImportJSON's
   * inherit-from-row-above behavior.
   */
  static #expand(value) {
    if (Array.isArray(value)) {
      if (!ImportJsonClient.#isObjectArray(value)) {
        return value;
      }
      return value.map((record) => ImportJsonClient.#flattenRecord(record));
    }
    if (ImportJsonClient.#isObject(value)) {
      const out = {};
      for (const key of Object.keys(value)) {
        out[key] = ImportJsonClient.#expand(value[key]);
      }
      return out;
    }
    return value;
  }

  /**
   * Fully flattens one record into a single-level plain object - every
   * value a scalar, every key already the final header name - so
   * ImportJSON never re-derives a "parent field field" chain for it.
   * Naming rules:
   *   - An ordinary (non-array) nested field's header is just its own
   *     leaf name, no matter how deep the nesting - "slot.venue.name"
   *     becomes the column "name", not "Slot Venue Name".
   *   - An array field's elements become "field.#" (1-based) if the
   *     element is a scalar, or "parent.#.<leafName>" for each of the
   *     element's own leaf fields if it's an object - recursing the
   *     same leaf-name-only rule inside it. A further nested array
   *     inside that element composes onto the same prefix rather than
   *     resetting it (e.g. "sessions.1.tags.2").
   * Throws if two different fields would collide onto the same final
   * key, rather than silently letting one clobber the other in the
   * output - e.g. two differently-nested fields that both happen to
   * be named "name".
   */
  static #flattenRecord(record) {
    const flat = {};
    ImportJsonClient.#collectObject(record, '', flat);
    return flat;
  }

  static #collectObject(object, prefix, flat) {
    for (const key of Object.keys(object)) {
      const value = object[key];
      if (Array.isArray(value)) {
        ImportJsonClient.#collectArray(value, prefix ? `${prefix}.${key}` : key, flat);
      } else if (ImportJsonClient.#isObject(value)) {
        // Ordinary nesting never extends the prefix - only descending
        // into another array does (see #collectArray) - so a leaf
        // stays named after just itself, however deep it's buried.
        ImportJsonClient.#collectObject(value, prefix, flat);
      } else {
        ImportJsonClient.#setLeaf(flat, prefix ? `${prefix}.${key}` : key, value);
      }
    }
  }

  static #collectArray(array, arrayPrefix, flat) {
    array.forEach((item, index) => {
      const itemPrefix = `${arrayPrefix}.${index + 1}`;
      if (ImportJsonClient.#isObject(item)) {
        ImportJsonClient.#collectObject(item, itemPrefix, flat);
      } else {
        ImportJsonClient.#setLeaf(flat, itemPrefix, item);
      }
    });
  }

  static #setLeaf(flat, key, value) {
    if (Object.prototype.hasOwnProperty.call(flat, key)) {
      throw new Error(
        `ImportJsonClient: two fields both map to the column "${key}" - rename one of them (or its parent) to avoid clobbering data.`
      );
    }
    flat[key] = value;
  }

  static #isObject(value) {
    return Object.prototype.toString.call(value) === '[object Object]';
  }

  static #isObjectArray(value) {
    return value.some((item) => ImportJsonClient.#isObject(item));
  }
}

export { ImportJsonClient };
