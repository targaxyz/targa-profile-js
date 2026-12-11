// Splits text into the words that wording rules are matched on.
//
// A word is a run of letters, a number is a run of digits (with a dot or comma
// between two digits kept inside it), and every Chinese or Japanese character
// is a word of its own. Everything else separates words. Used by the build
// script on the rule files and at run time on unmasked text, so both are split
// the same way. Offsets are JavaScript string indices; where the Rust crate
// counts UTF-8 bytes (the currency sign rule), bytes are counted too. Linear
// in the length of the text. Internal: not part of the public API.

import unicode from "./unicode.js";

let starts;
let ends;

function table() {
  if (!starts) {
    starts = [];
    ends = [];
    for (const entry of unicode.alnum.split(",")) {
      const [lo, hi] = entry.split("-");
      starts.push(parseInt(lo, 36));
      ends.push(hi === undefined ? parseInt(lo, 36) : parseInt(lo, 36) + parseInt(hi, 36));
    }
  }
}

/** As Rust's `char::is_alphanumeric` (Alphabetic or Numeric), from the bundled table. */
export function isAlphanumeric(cp) {
  if (cp < 0x80) return (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  table();
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < starts[mid]) hi = mid - 1;
    else if (cp > ends[mid]) lo = mid + 1;
    else return true;
  }
  return false;
}

/** As Rust's `char::is_whitespace`: the White_Space property. */
export function isWhitespace(cp) {
  return (
    (cp >= 0x09 && cp <= 0x0d) ||
    cp === 0x20 ||
    cp === 0x85 ||
    cp === 0xa0 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x202f ||
    cp === 0x205f ||
    cp === 0x3000
  );
}

/** As Rust's `str::trim`: White_Space removed from both ends. */
export function trim(s) {
  let a = 0;
  let b = s.length;
  // White_Space is all in the Basic Multilingual Plane.
  while (a < b && isWhitespace(s.charCodeAt(a))) a += 1;
  while (b > a && isWhitespace(s.charCodeAt(b - 1))) b -= 1;
  return a === 0 && b === s.length ? s : s.slice(a, b);
}

/** UTF-8 length of a code point; a lone surrogate counts as U+FFFD, three bytes. */
export function utf8Length(cp) {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/** Chinese characters, kana and the CJK compatibility block: one word each. */
export function isHan(cp) {
  return (
    (cp >= 0x3040 && cp <= 0x30ff) || // Hiragana, Katakana
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Extension A
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0x20000 && cp <= 0x3134f) // CJK Extensions B to G
  );
}

/** True when any character of `s` is Chinese or Japanese. */
export function hasHan(s) {
  for (const ch of s) if (isHan(ch.codePointAt(0))) return true;
  return false;
}

const isDigit = (cp) => cp >= 0x30 && cp <= 0x39;

const isLetter = (cp) => !isDigit(cp) && !isHan(cp) && isAlphanumeric(cp);

// A combining mark that belongs to the letter before it (Devanagari vowel
// signs and the like). Without this, a word in such a script would be cut at
// every mark.
function isMark(cp) {
  return (
    ((cp >= 0x0300 && cp <= 0x036f) ||
      (cp >= 0x0483 && cp <= 0x0489) ||
      (cp >= 0x0591 && cp <= 0x05c7) ||
      (cp >= 0x0610 && cp <= 0x061a) ||
      (cp >= 0x064b && cp <= 0x065f) ||
      (cp >= 0x0900 && cp <= 0x0dff) ||
      (cp >= 0x1ab0 && cp <= 0x1aff) ||
      (cp >= 0x1dc0 && cp <= 0x1dff) ||
      (cp >= 0x20d0 && cp <= 0x20ff) ||
      (cp >= 0xfe20 && cp <= 0xfe2f)) &&
    !isAlphanumeric(cp)
  );
}

function isBreak(cp) {
  switch (cp) {
    case 0x2e: // .
    case 0x21: // !
    case 0x3f: // ?
    case 0x3b: // ;
    case 0x0a:
    case 0x0d:
    case 0x2026: // …
    case 0x3002: // 。
    case 0xff01: // ！
    case 0xff1f: // ？
    case 0xff1b: // ；
    case 0x7c: // |
      return true;
    default:
      return false;
  }
}

/** Does the text at `i` start with exactly three ASCII digits? */
function thousands(text, i) {
  return (
    i + 3 <= text.length &&
    isDigit(text.charCodeAt(i)) &&
    isDigit(text.charCodeAt(i + 1)) &&
    isDigit(text.charCodeAt(i + 2)) &&
    !isDigit(text.charCodeAt(i + 3))
  );
}

/** Folds the letters that two spellings of a word differ by: "ё" reads as "е". */
function fold(word) {
  return word.includes("ё") ? word.replaceAll("ё", "е") : word;
}

/**
 * The words and numbers of `text`, in order: `{ text, start, end, number,
 * afterBreak }`, with `start` and `end` string indices into `text`.
 * `afterBreak` is true when a sentence break (a full stop, a question or
 * exclamation mark, a semicolon, a line break) stands between the token and
 * the one before it.
 */
export function tokens(text) {
  const out = [];
  const n = text.length;
  let broken = false;
  let at = 0;
  while (at < n) {
    const cp = text.codePointAt(at);
    const width = cp > 0xffff ? 2 : 1;
    if (isHan(cp)) {
      const end = at + width;
      out.push({ text: text.slice(at, end), start: at, end, number: false, afterBreak: broken });
      broken = false;
      at = end;
    } else if (isDigit(cp)) {
      let end = at + 1;
      for (;;) {
        if (end >= n) break;
        const next = text.charCodeAt(end);
        if (isDigit(next)) {
          end += 1;
        } else if ((next === 0x2e || next === 0x2c) && isDigit(text.charCodeAt(end + 1))) {
          end += 1;
        } else if ((next === 0x20 || next === 0xa0 || next === 0x202f) && thousands(text, end + 1)) {
          // "50 000": a group of three digits after a space.
          end += 1;
        } else {
          break;
        }
      }
      out.push({ text: text.slice(at, end), start: at, end, number: true, afterBreak: broken });
      broken = false;
      at = end;
    } else if (isLetter(cp)) {
      let end = at + width;
      let bytes = utf8Length(cp);
      while (end < n) {
        const next = text.codePointAt(end);
        if (isLetter(next) || isMark(next)) {
          end += next > 0xffff ? 2 : 1;
          bytes += utf8Length(next);
        } else {
          break;
        }
      }
      // "R$", "US$", "C$": a currency sign, not a word.
      if (bytes <= 3 && text.charCodeAt(end) === 0x24) {
        at = end;
        continue;
      }
      out.push({ text: fold(text.slice(at, end)), start: at, end, number: false, afterBreak: broken });
      broken = false;
      at = end;
    } else {
      if (isBreak(cp)) broken = true;
      at += width;
    }
  }
  return out;
}
