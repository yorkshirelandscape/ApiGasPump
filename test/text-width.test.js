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
  });
});
