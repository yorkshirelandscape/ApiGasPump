import { jest } from '@jest/globals';

import { Utils } from '../src/server/utils.js';

function fakeRange(overrides = {}) {
  return {
    offset: jest.fn(() => fakeRange()),
    isBlank: jest.fn(() => true),
    clear: jest.fn(),
    setValues: jest.fn(),
    setValue: jest.fn(),
    ...overrides,
  };
}

describe('Utils.setDataRange', () => {
  let utils;

  beforeEach(() => {
    utils = new Utils();
  });

  it("clears origin's full extent (not just the new data's size) before writing", () => {
    const written = fakeRange();
    const origin = fakeRange({ offset: jest.fn(() => written) });

    const result = utils.setDataRange(origin, [['id'], [1]], true);

    expect(origin.clear).toHaveBeenCalled();
    expect(written.setValues).toHaveBeenCalledWith([['id'], [1]]);
    expect(written.clear).not.toHaveBeenCalled();
    expect(result).toBe(written);
  });

  it('refuses to write over a non-blank destination when not forced, without clearing anything', () => {
    const written = fakeRange({ isBlank: jest.fn(() => false) });
    const origin = fakeRange({ offset: jest.fn(() => written) });

    const result = utils.setDataRange(origin, [['id'], [1]], false);

    expect(origin.clear).not.toHaveBeenCalled();
    expect(written.setValues).not.toHaveBeenCalled();
    expect(origin.setValue).toHaveBeenCalledWith(expect.any(ReferenceError));
    expect(result).toBeNull();
  });

  it('writes over a blank destination even when not forced', () => {
    const written = fakeRange({ isBlank: jest.fn(() => true) });
    const origin = fakeRange({ offset: jest.fn(() => written) });

    const result = utils.setDataRange(origin, [['id'], [1]], false);

    expect(origin.clear).toHaveBeenCalled();
    expect(written.setValues).toHaveBeenCalledWith([['id'], [1]]);
    expect(result).toBe(written);
  });
});
