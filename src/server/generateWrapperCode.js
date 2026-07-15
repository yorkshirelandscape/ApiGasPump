// Splits a parameter-list string on its top-level commas only - depth-
// aware, so a comma inside a destructured/default-valued segment (e.g.
// "{ a = [], b = [] } = {}") doesn't get mistaken for a parameter
// separator.
function splitTopLevelParams(text) {
  const segments = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
    }
    if (ch === ',' && depth === 0) {
      segments.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    segments.push(current.trim());
  }
  return segments;
}

const SIMPLE_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// A plain identifier (e.g. "config") is safe to reuse verbatim in both
// the wrapper's own declaration and its forwarded call - the two are
// identical text. Anything else - a default value ("count = 10") or a
// destructured pattern ("{ a, b }"), with or without its own defaults
// - is NOT safe to reuse for forwarding: reusing "b = someFn()" as a
// call argument would re-invoke someFn() and pass an assignment
// expression instead of the value the wrapper actually received;
// reusing a destructured pattern with property-level defaults
// ("{ a = [] }") isn't even valid as a call-argument expression at
// all (object literals don't allow "=" for property values). Falling
// back to a generic argN name sidesteps every one of these correctness
// pitfalls - the wrapper never needs to replicate a destructuring
// pattern itself, since destructuring only matters inside the real
// implementation's own body, not a bare pass-through.
// A single-parameter arrow function may omit its parens entirely
// ("config => config" instead of "(config) => config") - both are
// valid JS, and some tooling (confirmed: Jest's own test-file
// transform) rewrites one into the other, so both forms need
// recognizing here, not just whichever one happens to appear in this
// project's own source today.
const BARE_ARROW_PARAM_RE = /^(?:async\s+)?([A-Za-z_$][A-Za-z0-9_$]*)\s*=>/;

function extractParamNames(fn) {
  const text = fn.toString();

  const bareArrowMatch = BARE_ARROW_PARAM_RE.exec(text);
  if (bareArrowMatch) {
    return [bareArrowMatch[1]];
  }

  const start = text.indexOf('(');
  if (start === -1) {
    return [];
  }

  let depth = 0;
  let paramListText = '';
  for (let i = start; i < text.length; i++) {
    if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')') {
      depth--;
      if (depth === 0) {
        paramListText = text.slice(start + 1, i);
        break;
      }
    }
  }

  return splitTopLevelParams(paramListText).map((segment, index) =>
    SIMPLE_IDENTIFIER_RE.test(segment) ? segment : `arg${index}`
  );
}

/**
 * Generates a ready-to-paste Code.gs snippet - the bootstrap
 * `createApiGasPump(...)` call plus one thin wrapper function per pump
 * method - by introspecting a live pump object's own keys and each
 * method's real parameter names (via Function.prototype.toString(),
 * not a hand-maintained list), so the output can never silently drift
 * out of sync with what createApiGasPump actually returns. Relies on
 * the deployed bundle staying unminified (see AGENTS.md) - a minified
 * build would rename parameters and silently produce garbage wrapper
 * signatures instead of failing loudly.
 *
 * A parameter only keeps its real name when it's a plain identifier
 * with no default value - anything more complex (destructuring, a
 * default value) falls back to a generic `argN` name for that
 * position, which is always correct to forward as-is (see
 * extractParamNames's own doc comment for why reusing the declaration
 * text verbatim isn't safe in general). `return` is included in every
 * generated wrapper unconditionally, even for functions with no
 * meaningful return value - harmless, and avoids needing to know which
 * pump methods actually return something.
 *
 * The bootstrap line calls `ApiGasPump.createApiGasPump(...)`, not a
 * bare `createApiGasPump(...)` - a library's exports are only reachable
 * through whatever identifier the consuming project gave it when adding
 * the dependency (Apps Script does not inject them as bare globals),
 * and that identifier is a per-project choice this function - running
 * inside the library itself - has no way to see. "ApiGasPump" is used
 * as a default/example (it's this library's own project name, and the
 * identifier Apps Script suggests by default when adding it), with a
 * leading comment telling the user to substitute their own if they
 * renamed it. Confirmed for real: a bare `createApiGasPump(...)` throws
 * "createApiGasPump is not defined" when actually run from a consuming
 * project - don't revert this back to the unprefixed form.
 * @param {object} pump A createApiGasPump(...) result.
 * @returns {string} The full snippet, ready to paste into Code.gs.
 */
function generateWrapperCode(pump) {
  const bootstrap = [
    '// If you named this library dependency something other than "ApiGasPump" when adding it, replace that below.',
    'var pump = ApiGasPump.createApiGasPump(',
    '  PropertiesService.getScriptProperties(),',
    '  PropertiesService.getUserProperties(),',
    '  ScriptApp.getScriptId()',
    ');',
  ].join('\n');

  const wrappers = Object.keys(pump)
    .map((name) => {
      const params = extractParamNames(pump[name]).join(', ');
      return `function ${name}(${params}) { return pump.${name}(${params}); }`;
    })
    .join('\n');

  return `${bootstrap}\n\n${wrappers}\n`;
}

export { extractParamNames, generateWrapperCode };
