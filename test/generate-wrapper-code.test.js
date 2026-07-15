import { extractParamNames, generateWrapperCode } from '../src/server/generateWrapperCode.js';

describe('extractParamNames', () => {
  // Written as an arrow function specifically to also exercise the
  // bare, parenless single-parameter form ("config => config") - a
  // separate parsing path from the parenthesized one below, since
  // parens around a single arrow param are optional JS (confirmed:
  // Jest's own test-file transform actually strips them from this
  // exact literal, so this test exercises that path whether or not
  // the source below still has the parens).
  it('keeps the real name for a plain identifier parameter', () => {
    expect(extractParamNames((config) => config)).toEqual(['config']);
  });

  it('keeps the real name for a single-parameter function declaration (always parenthesized, unlike an arrow)', () => {
    function fn(config) {
      return config;
    }
    expect(extractParamNames(fn)).toEqual(['config']);
  });

  it('keeps real names for multiple plain identifier parameters', () => {
    expect(extractParamNames((id, headerId, value) => id + headerId + value)).toEqual(['id', 'headerId', 'value']);
  });

  it('returns an empty array for a zero-parameter function', () => {
    expect(extractParamNames(() => null)).toEqual([]);
  });

  it('falls back to a generic argN name for a destructured parameter', () => {
    function fn({ rawValue, queryName }) {
      return rawValue + queryName;
    }
    expect(extractParamNames(fn)).toEqual(['arg0']);
  });

  it('falls back to a generic argN name for a defaulted destructured parameter without breaking on its internal commas', () => {
    function fn(baseUrl, { conditions = [], printouts = [], parameters = [] } = {}) {
      return baseUrl + conditions.length + printouts.length + parameters.length;
    }
    expect(extractParamNames(fn)).toEqual(['baseUrl', 'arg1']);
  });

  it('falls back to a generic argN name for a plain parameter with a default value', () => {
    function fn(a, count = 10) {
      return a + count;
    }
    expect(extractParamNames(fn)).toEqual(['a', 'arg1']);
  });

  it('does not truncate at a paren nested inside a default value (depth-aware, not a naive regex)', () => {
    function outerHelper(x, y) {
      return x + y;
    }
    function fn(a, b = outerHelper(1, 2)) {
      return a + b;
    }
    expect(extractParamNames(fn)).toEqual(['a', 'arg1']);
  });

  it('works identically for a direct function reference (not just an arrow-function wrapper)', () => {
    function realImplementation(id, passphrase) {
      return id + passphrase;
    }
    expect(extractParamNames(realImplementation)).toEqual(['id', 'passphrase']);
  });
});

describe('generateWrapperCode', () => {
  it('produces a bootstrap line followed by one correct, forwardable wrapper per pump key, in order', () => {
    const pump = {
      listQueries: () => [],
      saveConnection: (config) => config,
      setConnectionSecret: (id, headerId, value) => `${id}${headerId}${value}`,
    };

    const code = generateWrapperCode(pump);

    expect(code).toContain('var pump = ApiGasPump.createApiGasPump(');
    expect(code).toContain('PropertiesService.getScriptProperties(),');
    expect(code).toContain('PropertiesService.getUserProperties(),');
    expect(code).toContain('ScriptApp.getScriptId()');
    expect(code).toContain('function listQueries() { return pump.listQueries(); }');
    expect(code).toContain('function saveConnection(config) { return pump.saveConnection(config); }');
    expect(code).toContain(
      'function setConnectionSecret(id, headerId, value) { return pump.setConnectionSecret(id, headerId, value); }'
    );
    // listQueries should appear before saveConnection, matching pump's
    // own key order (object key iteration follows insertion order).
    expect(code.indexOf('listQueries')).toBeLessThan(code.indexOf('saveConnection'));
  });

  it('generates valid, directly evaluable JS even for destructured/defaulted real-shaped parameters', () => {
    const pump = {
      resolveQueryDestination: function resolveQueryDestination({ rawValue, queryName, currentDestination }) {
        return rawValue + queryName + currentDestination;
      },
      buildSpecialAskUrl: function buildSpecialAskUrl(
        baseUrl,
        { conditions = [], printouts = [], parameters = [] } = {}
      ) {
        return baseUrl + conditions.length + printouts.length + parameters.length;
      },
    };

    const code = generateWrapperCode(pump);

    expect(code).toContain('function resolveQueryDestination(arg0) { return pump.resolveQueryDestination(arg0); }');
    expect(code).toContain(
      'function buildSpecialAskUrl(baseUrl, arg1) { return pump.buildSpecialAskUrl(baseUrl, arg1); }'
    );
    expect(() => new Function(code)).not.toThrow();
  });
});
