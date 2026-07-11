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
 * `result.data.mySessions.edges` before flattening.
 *
 * Pagination follows the Relay Cursor Connections convention most
 * GraphQL APIs already use (a "pageInfo" object with hasNextPage/
 * endCursor, sibling to the record list) - see run()'s doc comment.
 * Not a general-purpose pagination mechanism; APIs using something
 * else (offset/limit, page numbers) aren't supported here - use
 * ApiClient directly with a caller-supplied queryDef.paginate instead.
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
   * A single HTTP call, no pagination - see run() for the paginating
   * entry point queries actually use.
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
    const parsed = this.#fetchAndParse(method, body);
    let rootObject = ImportJsonClient.#navigate(parsed, rootPath);
    if (expandArrays) {
      rootObject = ImportJsonClient.#expand(rootObject);
    }

    return ImportJSON.parseJSONObject(rootObject, query, options, ImportJSON.includeXPath, ImportJSON.defaultTransform);
  }

  #fetchAndParse(method, body) {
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
    return JSON.parse(response.getContentText());
  }

  /**
   * @param {{
   *   method?: string,
   *   buildRequest: (vars: object) => {
   *     body?: *, query?: string, options?: string, rootPath?: string, expandArrays?: boolean,
   *     paginationPageInfoPath?: string, paginationCursorVariable?: string,
   *   },
   * }} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<*>>>} A single-element array wrapping
   *   ImportJSON's flattened rows, matching ApiClient.run's
   *   one-array-of-pages shape - "pages" here means HTTP requests
   *   fetched, not the returned shape, which is always one combined
   *   table regardless of how many pages it took to build it.
   *
   * Pagination (Relay Cursor Connections style, the convention most
   * GraphQL APIs already follow): if paginationPageInfoPath is set, it
   * points (same slash syntax as rootPath) at a "pageInfo"-shaped
   * object - sibling to whatever rootPath navigates to, not inside it
   * - with the standard Relay field names hasNextPage/endCursor. After
   * each page, if hasNextPage is true, paginationCursorVariable names
   * the key inside body's own "variables" object that gets overwritten
   * with endCursor for the next request (body must be valid JSON with
   * a "variables" object for this to work - true of any GraphQL POST
   * body). Every page's records get concatenated into one combined
   * list *before* expandArrays/ImportJSON ever see any of them, so
   * column-naming decisions (and eventually collision resolution) can
   * be made from the whole dataset, not page-by-page. Leaving
   * paginationPageInfoPath unset means a single page, same as before.
   */
  run(queryDef, variables = {}) {
    const { body, query, options, rootPath, expandArrays, paginationPageInfoPath, paginationCursorVariable } =
      queryDef.buildRequest(variables);

    if (paginationPageInfoPath && !paginationCursorVariable) {
      throw new Error(
        'ImportJsonClient: paginationPageInfoPath is set but paginationCursorVariable is not - both are required together.'
      );
    }

    const records = [];
    let currentBody = body;
    for (let page = 1; ; page++) {
      if (page > ImportJsonClient.MAX_PAGES) {
        throw new Error(
          `ImportJsonClient: exceeded ${ImportJsonClient.MAX_PAGES} pages - check paginationPageInfoPath.`
        );
      }

      const parsed = this.#fetchAndParse(queryDef.method, currentBody);
      const pageRecords = ImportJsonClient.#navigate(parsed, rootPath);
      if (Array.isArray(pageRecords)) {
        records.push(...pageRecords);
      } else if (pageRecords !== null && pageRecords !== undefined) {
        records.push(pageRecords);
      }

      if (!paginationPageInfoPath) {
        break;
      }
      const pageInfo = ImportJsonClient.#navigate(parsed, paginationPageInfoPath);
      if (!pageInfo || !pageInfo.hasNextPage) {
        break;
      }
      currentBody = ImportJsonClient.#withCursor(currentBody, paginationCursorVariable, pageInfo.endCursor);
    }

    const rootObject = expandArrays ? ImportJsonClient.#expand(records) : records;
    const rows = ImportJSON.parseJSONObject(
      rootObject,
      query,
      options,
      ImportJSON.includeXPath,
      ImportJSON.defaultTransform
    );
    return [rows];
  }

  static #withCursor(bodyText, variableName, cursor) {
    const payload = JSON.parse(bodyText);
    payload.variables = { ...(payload.variables || {}), [variableName]: cursor };
    return JSON.stringify(payload);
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
   * be named "name". TODO: resolve collisions with a parent-qualified
   * name instead of throwing, decided from the whole record set's
   * aggregate shape (not just one record) now that run() collects
   * every page before flattening - not yet built.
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

ImportJsonClient.MAX_PAGES = 100;

export { ImportJsonClient };
