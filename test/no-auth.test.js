import { NoAuth } from '../src/server/api/auth/NoAuth.js';

describe('NoAuth', () => {
  it('getHeaders returns an empty object', () => {
    expect(new NoAuth().getHeaders()).toEqual({});
  });

  it('hasAccess is always true and getAuthorizationUrl is a no-op', () => {
    const auth = new NoAuth();

    expect(auth.hasAccess()).toBe(true);
    expect(auth.getAuthorizationUrl()).toBeNull();
  });

  it('reset does not throw', () => {
    expect(() => new NoAuth().reset()).not.toThrow();
  });
});
