import { estimateWidth, padToWidth } from '../src/server/textWidth.js';

describe('textWidth', () => {
  describe('estimateWidth', () => {
    it('gives narrow letters less width than wide ones', () => {
      expect(estimateWidth('i')).toBeLessThan(estimateWidth('m'));
    });

    it('sums per-character widths across a whole string', () => {
      expect(estimateWidth('ii')).toBeCloseTo(estimateWidth('i') * 2);
    });

    it('treats emoji as a single wide character, not one per UTF-16 code unit', () => {
      expect(estimateWidth('🟢')).toBeCloseTo(1.0);
    });
  });

  describe('padToWidth', () => {
    it('adds no padding when text already meets the target width', () => {
      const width = estimateWidth('never');
      expect(padToWidth('never', width)).toBe('never');
    });

    it('adds no padding when text already exceeds the target width', () => {
      expect(padToWidth('just now', 0)).toBe('just now');
    });

    it("pads a shorter string to (approximately) match a longer one's width", () => {
      const target = estimateWidth('just now');
      const padded = padToWidth('never', target);

      expect(padded.startsWith('never')).toBe(true);
      expect(padded.length).toBeGreaterThan('never'.length);
      expect(estimateWidth(padded)).toBeGreaterThan(estimateWidth('never'));
      expect(estimateWidth(padded)).toBeLessThanOrEqual(target + 0.1); // smallest space char is 0.1em
    });

    it('only uses Unicode space characters, never a plain ASCII space, for padding', () => {
      const padded = padToWidth('never', estimateWidth('just now'));
      const addedChars = padded.slice('never'.length);

      expect(addedChars).not.toHaveLength(0);
      expect(addedChars).not.toMatch(/ /);
    });

    it('hits an exact target width when a single named space matches it precisely', () => {
      // Medium mathematical space is defined as exactly 4/18 (= 2/9) em -
      // a gap none of the per-em spaces (1/3, 1/4, 1/6) land on exactly.
      const target = estimateWidth('a') + 2 / 9;

      expect(estimateWidth(padToWidth('a', target))).toBeCloseTo(target);
    });

    it('correctly re-measures text it has already padded, not as ordinary default-width characters', () => {
      // The padding characters themselves must be in estimateWidth's own
      // lookup table, or a second measurement of already-padded text
      // would wildly overestimate it (each Unicode space character is
      // much narrower than an ordinary letter).
      const padded = padToWidth('a', estimateWidth('a') + 0.5); // adds one en space
      const addedChar = padded.slice(1);

      expect(estimateWidth(addedChar)).toBeCloseTo(0.5);
      expect(estimateWidth(addedChar)).toBeLessThan(estimateWidth('x')); // an ordinary default-width letter
    });
  });
});
