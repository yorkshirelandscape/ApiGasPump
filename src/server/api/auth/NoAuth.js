/**
 * Auth strategy for public endpoints that need no credentials at all.
 * Implements the common auth strategy interface: getHeaders(),
 * hasAccess(), getAuthorizationUrl(), reset().
 */
class NoAuth {
  getHeaders() {
    return {};
  }

  hasAccess() {
    return true;
  }

  getAuthorizationUrl() {
    return null;
  }

  reset() {}
}

export { NoAuth };
