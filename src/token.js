// Small text helpers that follow Rust's definitions, so that limits and
// blank fields are judged as the Rust crate judges them. Internal: not part
// of the public API.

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
