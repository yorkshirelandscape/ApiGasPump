/**
 * A client for APIs that return XML directly (RSS/Atom feeds
 * especially, but also some legacy/enterprise/government endpoints) -
 * same constructor shape and run(queryDef, variables) entry point as
 * ImportCsvClient/ImportJsonClient, so it's usable anywhere a job
 * expects a client.
 *
 * Parses via Apps Script's own XmlService rather than hand-rolling a
 * parser (the approach taken for CSV in ImportCsvClient/csv.js) - full
 * XML parsing (entities, CDATA, nesting) is complex enough that
 * reimplementing it would be a much bigger, riskier undertaking than
 * this particular platform API is worth distrusting; XmlService is a
 * mature, long-standing part of Apps Script, unlike the newer
 * Utilities.parseCsv this project deliberately avoided.
 *
 * Record extraction/flattening is deliberately narrower than
 * ImportJsonClient's: a slash-separated recordPath navigates to the
 * repeating element representing one row (e.g. "channel/item" for RSS
 * 2.0, "entry" for Atom), matched by *local element name only* -
 * namespaces (e.g. Atom's default xmlns) are ignored entirely, since
 * XmlService's exact namespace-matching semantics aren't independently
 * verifiable outside a real Apps Script runtime, and local-name
 * matching sidesteps that uncertainty while still handling the
 * overwhelming majority of real feeds correctly. Only a row element's
 * direct child *elements* become columns (by local name, text content
 * as the value) - attributes are out of scope for v1, a real
 * documented gap (Atom's `<link href="...">` is an empty element that
 * only carries an attribute, so a bare "link" column comes back empty
 * for Atom specifically; RSS's plain-text `<link>...</link>` works
 * fine).
 */
class ImportXmlClient {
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
   * @param {{method?: string, buildRequest: (vars: object) => {body?: *, recordPath: string}}} queryDef
   * @param {object} [variables]
   * @returns {Array<Array<Array<*>>>} A single-element array wrapping
   *   the flattened rows (first row headers, the rest data - every row
   *   after the first gets `undefined` for any column it lacks),
   *   matching ImportCsvClient.run's/ImportJsonClient.run's
   *   one-array-of-pages shape.
   */
  run(queryDef, variables = {}) {
    const { body, recordPath } = queryDef.buildRequest(variables);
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
    const status = response.getResponseCode();
    const text = response.getContentText();

    if (status < 200 || status >= 300) {
      throw new Error(
        `ImportXmlClient(${this.id}): request to ${this.baseEndpoint} failed with status ${status}: ${ImportXmlClient.#snippet(text)}`
      );
    }

    let root;
    try {
      root = XmlService.parse(text).getRootElement();
    } catch (e) {
      // Covers both genuinely malformed XML and the same WAF/block-page
      // risk ImportCsvClient's HTML sniff guards against - an HTML
      // error page is very rarely also valid XML, so this one check
      // catches both without needing a separate sniff.
      throw new Error(
        `ImportXmlClient(${this.id}): failed to parse response from ${this.baseEndpoint} as XML (${e.message}): ${ImportXmlClient.#snippet(text)}`
      );
    }

    const records = ImportXmlClient.#navigate(root, recordPath);
    if (records.length === 0) {
      throw new Error(`ImportXmlClient(${this.id}): no elements found matching recordPath "${recordPath}".`);
    }

    return [ImportXmlClient.#flatten(records)];
  }

  // All but the last path segment must each find exactly one matching
  // child (by local name) or this throws - a likely-misconfigured path
  // should fail loudly, not silently return nothing. The last segment
  // collects every matching child at that level; each becomes a row.
  static #navigate(root, recordPath) {
    const segments = (recordPath || '').split('/').filter(Boolean);
    if (segments.length === 0) {
      throw new Error('ImportXmlClient: recordPath is required.');
    }

    let current = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const match = current.getChildren().find((child) => child.getName() === segments[i]);
      if (!match) {
        throw new Error(`ImportXmlClient: no child named "${segments[i]}" found under element "${current.getName()}".`);
      }
      current = match;
    }

    const lastSegment = segments[segments.length - 1];
    return current.getChildren().filter((child) => child.getName() === lastSegment);
  }

  // Two passes: first collect the union of column names across every
  // record (so a tag only some records have doesn't silently break the
  // table - Utils.setDataRange needs a rectangular grid), then build
  // each row's actual values, undefined for any column that record
  // lacks (renders as an empty cell, same as ImportJsonClient's own
  // "every record gets every column" rule).
  static #flatten(records) {
    const rowMaps = records.map((record) => ImportXmlClient.#rowMap(record));

    const columnOrder = [];
    const seen = new Set();
    rowMaps.forEach((rowMap) => {
      Object.keys(rowMap).forEach((key) => {
        if (!seen.has(key)) {
          seen.add(key);
          columnOrder.push(key);
        }
      });
    });

    const rows = [columnOrder];
    rowMaps.forEach((rowMap) => {
      rows.push(columnOrder.map((key) => (key in rowMap ? rowMap[key] : undefined)));
    });
    return rows;
  }

  // A repeated tag within one record (e.g. RSS's "category") is
  // numbered "category.1", "category.2", ... (1-based) - the same
  // "field.#" convention ImportJsonClient already uses for repeated
  // array elements, not a new one.
  static #rowMap(record) {
    const children = record.getChildren();
    const counts = {};
    children.forEach((child) => {
      const name = child.getName();
      counts[name] = (counts[name] || 0) + 1;
    });

    const seenSoFar = {};
    const map = {};
    children.forEach((child) => {
      const name = child.getName();
      if (counts[name] > 1) {
        seenSoFar[name] = (seenSoFar[name] || 0) + 1;
        map[`${name}.${seenSoFar[name]}`] = child.getText();
      } else {
        map[name] = child.getText();
      }
    });
    return map;
  }

  static #snippet(text) {
    return text.length > 500 ? `${text.slice(0, 500)}…` : text;
  }
}

export { ImportXmlClient };
