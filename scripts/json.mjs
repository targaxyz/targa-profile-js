// A small, strict JSON reader for the rule files under data/wording/, the
// port of the Rust crate's src/json.rs: a key that appears twice, a trailing
// comma or a control character in a string is an error with its line. Used by
// scripts/build-data.mjs only; the package ships the files already read.

export function parse(text) {
  let at = 0;
  let depth = 0;

  const fail = (what) => {
    let line = 1;
    for (let i = 0; i < Math.min(at, text.length); i++) if (text.charCodeAt(i) === 10) line += 1;
    return new Error(`line ${line}: ${what}`);
  };
  const space = () => {
    while (at < text.length && " \n\r\t".includes(text[at])) at += 1;
  };
  const eat = (c) => {
    if (text[at] === c) {
      at += 1;
      return true;
    }
    return false;
  };
  const word = (w, value) => {
    if (text.startsWith(w, at)) {
      at += w.length;
      return value;
    }
    throw fail("unknown word");
  };
  const hex4 = () => {
    const digits = text.slice(at, at + 4);
    if (digits.length < 4) throw fail("short \\u escape");
    if (!/^[0-9a-fA-F]{4}$/.test(digits)) throw fail("bad \\u escape");
    at += 4;
    return parseInt(digits, 16);
  };
  const string = () => {
    at += 1;
    let out = "";
    for (;;) {
      const start = at;
      while (at < text.length && text[at] !== '"' && text[at] !== "\\" && text.charCodeAt(at) > 0x1f) at += 1;
      out += text.slice(start, at);
      if (at >= text.length) throw fail("unfinished string");
      const c = text[at];
      if (c === '"') {
        at += 1;
        return out;
      }
      if (c !== "\\") throw fail("control character in a string");
      at += 1;
      if (at >= text.length) throw fail("unfinished escape");
      const escape = text[at];
      at += 1;
      const simple = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
      if (escape in simple) {
        out += simple[escape];
      } else if (escape === "u") {
        let unit = hex4();
        if (unit >= 0xd800 && unit < 0xdc00 && text.startsWith("\\u", at)) {
          at += 2;
          const low = hex4();
          if (low >= 0xdc00 && low < 0xe000) unit = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
          else throw fail("bad surrogate pair");
        }
        if (unit >= 0xd800 && unit < 0xe000) throw fail("bad \\u escape");
        out += String.fromCodePoint(unit);
      } else {
        throw fail("unknown escape");
      }
    }
  };
  const number = () => {
    const start = at;
    while (at < text.length && "-+.eE0123456789".includes(text[at])) at += 1;
    const s = text.slice(start, at);
    const n = Number(s);
    if (s === "" || !/\d/.test(s) || Number.isNaN(n)) throw fail("not a number");
    return n;
  };
  const object = () => {
    at += 1;
    const members = Object.create(null);
    space();
    if (eat("}")) return members;
    for (;;) {
      space();
      if (text[at] !== '"') throw fail("expected a key in quotes");
      const key = string();
      if (Object.prototype.hasOwnProperty.call(members, key)) throw fail(`the key "${key}" appears twice`);
      space();
      if (!eat(":")) throw fail("expected ':' after a key");
      members[key] = value();
      space();
      if (eat(",")) continue;
      if (eat("}")) return members;
      throw fail("expected ',' or '}'");
    }
  };
  const array = () => {
    at += 1;
    const items = [];
    space();
    if (eat("]")) return items;
    for (;;) {
      items.push(value());
      space();
      if (eat(",")) continue;
      if (eat("]")) return items;
      throw fail("expected ',' or ']'");
    }
  };
  const value = () => {
    space();
    depth += 1;
    if (depth > 32) throw fail("nested too deeply");
    let v;
    const c = text[at];
    if (c === "{") v = object();
    else if (c === "[") v = array();
    else if (c === '"') v = string();
    else if (c === "t") v = word("true", true);
    else if (c === "f") v = word("false", false);
    else if (c === "n") v = word("null", null);
    else if (c === "-" || (c >= "0" && c <= "9")) v = number();
    else throw fail("expected a value");
    depth -= 1;
    return v;
  };

  const v = value();
  space();
  if (at !== text.length) throw fail("text after the end of the document");
  return v;
}
