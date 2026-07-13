// Sheets custom menu items are plain, unstyled text with no CSS - so
// aligning a "column" of icons/labels before each item's name can't be
// done with markup. Instead, this estimates each character's rendered
// width in em units (Helvetica/Arial/Roboto/Google Sans share similar
// enough proportions for a UI sans-serif face that one rough table
// works reasonably across all of them) and pads with Unicode space
// characters - each defined by the Unicode spec as an exact fraction
// of the font's em size, so the padding scales correctly no matter
// which of those fonts Sheets actually renders with. Not pixel-perfect,
// but should get close without needing to know the exact font.

const NARROW_CHARS = new Set(['i', 'l', 'j', 't', 'f', 'I', '.', ',', "'", '!', '|', ':', ';']);
const WIDE_CHARS = new Set(['m', 'w', 'M', 'W']);
const DEFAULT_WIDTH = 0.55;
const SPACE_WIDTH = 0.28;
const DIGIT_WIDTH = 0.55;
const UPPERCASE_WIDTH = 0.68;
const WIDE_WIDTH = 0.85;
const EMOJI_WIDTH = 1.0;

const EMOJI_PATTERN = /\p{Emoji_Presentation}/u;

// Named Unicode space characters, widest first, each an exact fraction
// of the em - so any target width can be approximated by greedily
// taking the widest one that still fits, same idea as making change
// with coins (see padToWidth). Also doubles as the width lookup
// estimateWidth uses for these characters specifically (see
// SPACE_WIDTHS below) - without that, re-measuring a string this
// module already padded would treat each padding character as an
// ordinary DEFAULT_WIDTH letter instead of its real (much narrower)
// width, badly overestimating it.
//
// Deliberately NOT included:
//   - U+0020 regular space: unlike the named spaces below, its width
//     isn't a defined em-fraction at all - it's just whatever a given
//     font's designer chose for the space glyph, the least predictable
//     width on this whole list. Still measured via SPACE_WIDTH, just
//     never emitted as padding.
//   - U+2008 punctuation space ("width of a comma/period"): its width
//     rides on a specific glyph's design rather than a clean fraction,
//     and lands close enough to thin space's 0.2em that including it
//     wouldn't add real resolution to the greedy fit below.
//   - U+3000 ideographic space: same 1.0em as em space, so no added
//     resolution - and being CJK-associated, some renderers give it
//     different font-fallback treatment, an extra variable worth
//     avoiding for no benefit here.
const NAMED_SPACES = [
  { char: ' ', width: 1.0 }, // em space
  { char: ' ', width: DIGIT_WIDTH }, // figure space (defined as digit width)
  { char: ' ', width: 0.5 }, // en space
  { char: ' ', width: 0.333 }, // three-per-em space
  { char: ' ', width: 0.25 }, // four-per-em space
  { char: ' ', width: 2 / 9 }, // medium mathematical space (4/18 em)
  { char: ' ', width: 0.2 }, // thin space
  { char: ' ', width: 0.167 }, // six-per-em space
  { char: ' ', width: 0.1 }, // hair space
];

const SPACE_WIDTHS = new Map([[' ', SPACE_WIDTH], ...NAMED_SPACES.map(({ char, width }) => [char, width])]);

/**
 * Estimates one character's rendered width in em units, for a typical
 * UI sans-serif font.
 * @param {string} ch A single character (or grapheme, for emoji).
 * @returns {number}
 */
function charWidth(ch) {
  if (SPACE_WIDTHS.has(ch)) {
    return SPACE_WIDTHS.get(ch);
  }
  if (/[0-9]/.test(ch)) {
    return DIGIT_WIDTH;
  }
  if (NARROW_CHARS.has(ch)) {
    return SPACE_WIDTH;
  }
  if (WIDE_CHARS.has(ch)) {
    return WIDE_WIDTH;
  }
  if (/[A-Z]/.test(ch)) {
    return UPPERCASE_WIDTH;
  }
  if (EMOJI_PATTERN.test(ch)) {
    return EMOJI_WIDTH;
  }
  return DEFAULT_WIDTH;
}

/**
 * Estimates a string's total rendered width in em units.
 * @param {string} text
 * @returns {number}
 */
function estimateWidth(text) {
  return Array.from(text).reduce((total, ch) => total + charWidth(ch), 0);
}

/**
 * Right-pads text with Unicode space characters so its estimated width
 * reaches (as closely as achievable) targetWidth em units.
 * @param {string} text
 * @param {number} targetWidth In em units - see estimateWidth.
 * @returns {string}
 */
function padToWidth(text, targetWidth) {
  let remaining = targetWidth - estimateWidth(text);
  let padding = '';
  for (const { char, width } of NAMED_SPACES) {
    while (remaining >= width) {
      padding += char;
      remaining -= width;
    }
  }
  return text + padding;
}

export { estimateWidth, padToWidth };
