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

    const rows = ImportJSON.parseJSONObject(
      rootObject,
      query,
      options,
      ImportJSON.includeXPath,
      ImportJSON.defaultTransform
    );
    return ImportJsonClient.#stripLeadingSlash(rows, options);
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
   * column-naming and collision-resolution decisions (see #flattenAll)
   * are made from the whole dataset, not page-by-page. Leaving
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
    return [ImportJsonClient.#stripLeadingSlash(rows, options)];
  }

  // ImportJSON's rawHeaders option skips its own common-prefix-stripping
  // step along with the title-casing it's actually meant to disable
  // (both gated by the same condition in defaultTransform) - since every
  // header path starts from an empty root ("" + "/" + key), that leaves
  // a leading "/" on every header when rawHeaders is set. Strip it
  // ourselves rather than touch the shared ImportJSON library for this.
  // A no-op when rawHeaders isn't set (already stripped by ImportJSON's
  // own prefix removal) or when noHeaders means there's no header row.
  static #stripLeadingSlash(rows, options) {
    const optionList = (options || '').split(',').map((o) => o.trim());
    if (rows.length === 0 || optionList.includes('noHeaders')) {
      return rows;
    }
    rows[0] = rows[0].map((header) => (typeof header === 'string' ? header.replace(/^\//, '') : header));
    return rows;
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
   * shared "data"/query-name wrapper) - and replaces the whole array
   * with a fully flattened version, deciding every record's column
   * names together (see #flattenAll). Anything outside that array
   * (wrapper objects around it) is left untouched, so ImportJSON's own
   * native walk still handles it normally, including inheriting any
   * wrapper-level sibling fields down into every row the way it always
   * has.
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
      return ImportJsonClient.#flattenAll(value);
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
   * Fully flattens every record at once into an array of single-level
   * plain objects (every value a scalar, every key already the final
   * header name) - deciding every column's name from the *whole*
   * record set together, not one record at a time, so a field only
   * shows up qualified where the aggregate genuinely needs it to, and
   * consistently across every row regardless of which record or page
   * it came from.
   *
   * Naming, in two steps:
   *
   *  1. Collision resolution: an ordinary (non-array) nested field
   *     normally gets just its own leaf name ("slot.venue.name"
   *     becomes the column "name"). If two *different* fields would
   *     collide onto the same leaf name anywhere in the whole record
   *     set, every one of them gets qualified by its own immediate
   *     parent instead ("venue.name", "gm.name") - except a field that
   *     sits directly on a record itself, which always keeps the bare
   *     name (it never has to share). An array field's elements are
   *     always qualified this way regardless of collisions, since
   *     multiple elements of the same array would otherwise collide
   *     with each other within one record: "field.#" (1-based) for a
   *     scalar element, "parent.#.<leafName>" for an object element
   *     (applying this same collision rule to the leaves inside it, so
   *     a nested array inside an element composes onto the same
   *     prefix rather than resetting it, e.g. "sessions.1.tags.2").
   *
   *  2. Simplification: a field that ended up qualified gets checked
   *     against every occurrence of its same parent anywhere in the
   *     whole record set - if that parent *never* has any property
   *     other than the one being qualified (e.g. every "gm" object
   *     anywhere only ever has "name"), the qualifying suffix is
   *     dropped and every occurrence uses just the parent's own name
   *     instead ("gm.name" -> "gm", "players.1.name" -> "players.1").
   *     If even one occurrence anywhere in the whole dataset has an
   *     extra property, every occurrence keeps the full qualified
   *     form, even the ones that individually only had the one
   *     property - e.g. if any player anywhere also has a "title",
   *     every player's name column stays "players.#.name", not just
   *     that one player's.
   *
   *  3. Primary field: an array element's field whose own key is
   *     exactly its family's name (the array field's own key, once
   *     collisions strip out the "#" index - see #family) claims the
   *     bare "family.#" slot outright, no matter how many sibling
   *     properties the element has - e.g. a GraphQL query that aliases
   *     both the array and its display field to "link" (`link: links {
   *     link: text, url }`) yields "link.1"/"link.1.url" rather than
   *     "link.1.link"/"link.1.url". This is a deliberate, opt-in
   *     naming choice made by whoever aliased the field that way, not
   *     a guess (no pluralizing "links" to "link" happens here) - so it
   *     only ever fires when the query itself set it up. Only one field
   *     per element can win it (an object can't have two identically-
   *     keyed properties); every other property on that element still
   *     goes through steps 1-2 normally, qualified against the same
   *     family.
   *
   * A final check still throws if two different fields somehow still
   * land on the same computed key, rather than silently letting one
   * clobber the other - should be unreachable for any normal schema,
   * since qualifiers are built from real distinguishing field names,
   * but it's cheap insurance against a shape this hasn't seen yet.
   *
   * Column order: ImportJSON assigns each header a position the first
   * time it sees that column, scanning records in order - so a column
   * that only exists on a later record (e.g. a second "links" entry
   * some records don't have) lands *after* unrelated columns that
   * happened to appear on an earlier record, splitting one array
   * family's columns apart instead of keeping them together. Rather
   * than post-process ImportJSON's output (its header text may have
   * been title-cased, so it can't be reliably matched back to our own
   * key strings), every record is given *every* known column - in one
   * precomputed order, grouping each array family's columns together
   * (sorted by index, then by each element's own field order) at the
   * position where that family first appears - with `undefined` for
   * whichever ones a given record doesn't actually have. ImportJSON
   * treats a present-but-undefined value exactly like an absent one
   * (both hit its own null-coalescing/inherit logic), so this changes
   * nothing about the data - only guarantees the first record already
   * defines every column, so ImportJSON's own discovery order already
   * matches the order this method decided, no reordering needed after.
   */
  static #flattenAll(records) {
    const occurrences = [];
    const familyDirectKeys = new Map();
    records.forEach((record, recordIndex) => {
      ImportJsonClient.#walkObject(record, null, false, recordIndex, occurrences, familyDirectKeys);
    });

    const finalKeys = ImportJsonClient.#resolveNames(occurrences, familyDirectKeys);
    const columnOrder = ImportJsonClient.#computeColumnOrder(occurrences, finalKeys);

    const valuesByRecord = records.map(() => new Map());
    for (const occ of occurrences) {
      const key = finalKeys.get(occ) ?? occ.qualifier;
      const values = valuesByRecord[occ.recordIndex];
      if (values.has(key)) {
        throw new Error(
          `ImportJsonClient: two fields both map to the column "${key}" - rename one of them (or its parent) to avoid clobbering data.`
        );
      }
      values.set(key, occ.value);
    }

    return valuesByRecord.map((values) => {
      const flat = {};
      for (const key of columnOrder) {
        flat[key] = values.get(key);
      }
      return flat;
    });
  }

  // Decides the order columns should appear in: each array family's
  // columns are grouped together (sorted by index, then by the order
  // each field first appears within one element) at the position where
  // that family's first column would otherwise have appeared;
  // everything else keeps its own natural first-seen order untouched.
  static #computeColumnOrder(occurrences, finalKeys) {
    const familyMembers = new Map(); // family -> Map(key -> {index, leafOrder})
    const leafOrderByFamily = new Map(); // family -> Map(bareLeaf -> order)

    for (const occ of occurrences) {
      // A family marker (an empty array reserving its position - see
      // #walkArray) carries no element of its own to register here;
      // only real elements, wherever they were found, define what the
      // family's columns actually are.
      if (!occ.isArrayQualifier || occ.isFamilyMarker) {
        continue;
      }
      const key = finalKeys.get(occ) ?? occ.qualifier;
      const family = ImportJsonClient.#family(occ.qualifier);
      const index = Number(occ.qualifier.split('.').pop());
      const leaf = occ.bareLeaf ?? '';

      if (!leafOrderByFamily.has(family)) {
        leafOrderByFamily.set(family, new Map());
      }
      const leafOrders = leafOrderByFamily.get(family);
      if (!leafOrders.has(leaf)) {
        leafOrders.set(leaf, leafOrders.size);
      }

      if (!familyMembers.has(family)) {
        familyMembers.set(family, new Map());
      }
      familyMembers.get(family).set(key, { index, leaf });
    }

    const order = [];
    const seenKeys = new Set();
    const emittedFamilies = new Set();

    // Emits a family's already-known columns (gathered above, from
    // wherever its real elements actually turned up) at the position of
    // whichever occurrence - a real element or just a reserving marker,
    // whichever came first - is the first to ask for it.
    const emitFamily = (family) => {
      if (emittedFamilies.has(family) || !familyMembers.has(family)) {
        return;
      }
      emittedFamilies.add(family);
      const leafOrders = leafOrderByFamily.get(family);
      const members = [...familyMembers.get(family).entries()].sort(([, a], [, b]) => {
        if (a.index !== b.index) {
          return a.index - b.index;
        }
        return leafOrders.get(a.leaf) - leafOrders.get(b.leaf);
      });
      for (const [memberKey] of members) {
        seenKeys.add(memberKey);
        order.push(memberKey);
      }
    };

    for (const occ of occurrences) {
      if (occ.isArrayQualifier) {
        emitFamily(ImportJsonClient.#family(occ.qualifier));
        continue;
      }

      const key = finalKeys.get(occ) ?? occ.qualifier;
      if (seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);
      order.push(key);
    }

    return order;
  }

  static #walkObject(object, qualifier, isArrayQualifier, recordIndex, occurrences, familyDirectKeys) {
    for (const key of Object.keys(object)) {
      const value = object[key];
      if (Array.isArray(value)) {
        ImportJsonClient.#walkArray(value, qualifier, key, recordIndex, occurrences, familyDirectKeys);
      } else if (ImportJsonClient.#isObject(value)) {
        // Ordinary nesting: the nearest containing object's own key
        // becomes the qualifier-if-ever-needed, overriding any earlier
        // one - only an array crossing (below) sticks once set.
        const nextQualifier = isArrayQualifier ? qualifier : key;
        if (!isArrayQualifier) {
          ImportJsonClient.#recordFamilyKeys(familyDirectKeys, key, value);
        }
        ImportJsonClient.#walkObject(
          value,
          nextQualifier,
          isArrayQualifier,
          recordIndex,
          occurrences,
          familyDirectKeys
        );
      } else {
        occurrences.push({ recordIndex, bareLeaf: key, qualifier, isArrayQualifier, value });
      }
    }
  }

  static #walkArray(array, parentQualifier, fieldName, recordIndex, occurrences, familyDirectKeys) {
    const base = parentQualifier ? `${parentQualifier}.${fieldName}` : fieldName;
    if (array.length === 0) {
      // An empty array contributes no elements to walk, and so - with
      // nothing pushed here - none of the usual occurrences that would
      // otherwise mark where this family belongs in column order (see
      // #computeColumnOrder). Left alone, a family that's empty on
      // early records but populated on a later one drifts to wherever
      // that later record happens to introduce it, since every column
      // from every empty-here record in between claims its slot first
      // - not to wherever the field actually sits in the query. This
      // marker carries no data of its own (isFamilyMarker, filtered out
      // everywhere a real element would be counted) and exists solely
      // so this record still stakes the family's position, the same as
      // if it had at least one element.
      occurrences.push({
        recordIndex,
        bareLeaf: null,
        qualifier: base,
        isArrayQualifier: true,
        isFamilyMarker: true,
        value: undefined,
      });
      return;
    }
    array.forEach((item, index) => {
      const itemQualifier = `${base}.${index + 1}`;
      if (ImportJsonClient.#isObject(item)) {
        ImportJsonClient.#recordFamilyKeys(familyDirectKeys, ImportJsonClient.#family(base), item);
        ImportJsonClient.#walkObject(item, itemQualifier, true, recordIndex, occurrences, familyDirectKeys);
      } else {
        // A scalar array element has no property name of its own -
        // "field.#" is already the final, simplest possible form.
        occurrences.push({
          recordIndex,
          bareLeaf: null,
          qualifier: itemQualifier,
          isArrayQualifier: true,
          value: item,
        });
      }
    });
  }

  static #recordFamilyKeys(familyDirectKeys, family, object) {
    if (!familyDirectKeys.has(family)) {
      familyDirectKeys.set(family, new Set());
    }
    const keys = familyDirectKeys.get(family);
    for (const key of Object.keys(object)) {
      keys.add(key);
    }
  }

  static #resolveNames(occurrences, familyDirectKeys) {
    const named = occurrences.filter((occ) => occ.bareLeaf !== null);
    const finalKeys = new Map();

    // Primary field (step 3): pulled out ahead of the collision pass
    // below, since it's decided per-occurrence from its own family, not
    // from what else in the dataset happens to share its leaf name.
    const remaining = [];
    for (const occ of named) {
      if (occ.isArrayQualifier && occ.bareLeaf === ImportJsonClient.#family(occ.qualifier)) {
        finalKeys.set(occ, occ.qualifier);
      } else {
        remaining.push(occ);
      }
    }

    const byBareLeaf = new Map();
    for (const occ of remaining) {
      if (!byBareLeaf.has(occ.bareLeaf)) {
        byBareLeaf.set(occ.bareLeaf, []);
      }
      byBareLeaf.get(occ.bareLeaf).push(occ);
    }

    for (const [bareLeaf, occs] of byBareLeaf) {
      const hasDirect = occs.some((occ) => occ.qualifier === null);
      const ordinaryQualifiers = new Set(
        occs.filter((occ) => occ.qualifier !== null && !occ.isArrayQualifier).map((occ) => occ.qualifier)
      );
      const soleOrdinaryOccupant =
        !hasDirect && ordinaryQualifiers.size === 1 && !occs.some((occ) => occ.isArrayQualifier);

      for (const occ of occs) {
        finalKeys.set(occ, occ.qualifier === null || soleOrdinaryOccupant ? bareLeaf : `${occ.qualifier}.${bareLeaf}`);
      }
    }

    for (const occ of remaining) {
      if (finalKeys.get(occ) === occ.bareLeaf) {
        continue; // stayed bare - nothing qualified, nothing to simplify
      }
      const directKeys = familyDirectKeys.get(ImportJsonClient.#family(occ.qualifier));
      if (directKeys && directKeys.size === 1) {
        finalKeys.set(occ, occ.qualifier);
      }
    }

    return finalKeys;
  }

  // Strips array-index segments so every element of the same array
  // (players.1, players.2, ...) is judged as one "family" together,
  // rather than each index getting its own independent decision.
  static #family(qualifier) {
    return qualifier
      .split('.')
      .filter((segment) => !/^\d+$/.test(segment))
      .join('.');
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
