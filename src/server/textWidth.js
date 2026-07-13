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

/**
 * Estimates one character's rendered width in em units, for a typical
 * UI sans-serif font.
 * @param {string} ch A single character (or grapheme, for emoji).
 * @returns {number}
 */
function charWidth(ch) {
  if (ch === ' ') {
    return SPACE_WIDTH;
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

// Unicode space characters, widest first, each an exact fraction of the
// em - so any target width can be approximated by greedily taking the
// widest space that still fits, same idea as making change with coins.
const SPACES = [
  { char: ' ', width: 1.0 }, // em space
  { char: ' ', width: 0.5 }, // en space
  { char: ' ', width: 0.333 }, // three-per-em space
  { char: ' ', width: 0.25 }, // four-per-em space
  { char: ' ', width: 0.167 }, // six-per-em space
  { char: ' ', width: 0.2 }, // thin space
  { char: ' ', width: 0.1 }, // hair space
];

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
  for (const { char, width } of SPACES) {
    while (remaining >= width) {
      padding += char;
      remaining -= width;
    }
  }
  return text + padding;
}

export { estimateWidth, padToWidth };
