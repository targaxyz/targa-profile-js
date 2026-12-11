// Reads and checks the wording rule files under data/wording/.
//
// The build script (scripts/build-data.mjs) runs this same code on the same
// files, so a mistake in a rule file fails the build with the file and the
// phrase. Internal: not part of the public API.

import { hasHan, isWhitespace, tokens } from "./token.js";

/** The shortest stem a `stem*` word may have, in characters. */
const MIN_STEM = 4;

export const GAP = Object.freeze({ type: "gap" });
export const NUMBER = Object.freeze({ type: "number" });

const word = (text) => ({ type: "word", text });
const prefix = (text) => ({ type: "prefix", text });

/** Role slots: 0 asks, 1 warnings, 2 + c for category c. */
export const ASK = -2;
export const WARNING = -1;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function checkVersion(doc) {
  if (!isObject(doc) || doc.version !== 1) throw new Error('"version" must be 1');
}

function strings(doc, key) {
  if (!Object.prototype.hasOwnProperty.call(doc, key)) return [];
  const value = doc[key];
  if (!Array.isArray(value)) throw new Error(`"${key}" must be a list of strings`);
  for (const item of value) if (typeof item !== "string") throw new Error(`"${key}" must hold only strings`);
  return value;
}

function members(value) {
  return isObject(value) ? Object.entries(value) : [];
}

const get = (doc, key) => (isObject(doc) && Object.prototype.hasOwnProperty.call(doc, key) ? doc[key] : undefined);

/** As Rust's `str::split_whitespace`. */
function splitWhitespace(s) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= s.length; i++) {
    const space = i === s.length || isWhitespace(s.charCodeAt(i));
    if (space) {
      if (start >= 0) out.push(s.slice(start, i));
      start = -1;
    } else if (start < 0) {
      start = i;
    }
  }
  return out;
}

const charCount = (s) => {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
};

/** Reads one phrase: words separated by spaces, `stem*`, `{n}` and `~`. Throws an Error with the reason. */
export function pattern(phrase, normalize) {
  const pieces = [];
  for (let w of splitWhitespace(phrase)) {
    if (w === "~") {
      pieces.push(GAP);
      continue;
    }
    const isPrefix = w.endsWith("*");
    if (isPrefix) w = w.slice(0, -1);
    const parts = w.split("{n}");
    parts.forEach((part, i) => {
      if (i > 0) pieces.push(NUMBER);
      if (/[{}*~]/.test(part)) throw new Error(`"${part}" holds a stray {, }, * or ~`);
      const found = tokens(normalize(part));
      const last = i + 1 === parts.length;
      found.forEach((token, j) => {
        if (token.number) throw new Error("write numbers as {n}");
        if (isPrefix && last && j + 1 === found.length) {
          if (charCount(token.text) < MIN_STEM || hasHan(token.text)) {
            throw new Error(`the stem "${token.text}" is shorter than ${MIN_STEM} letters`);
          }
          pieces.push(prefix(token.text));
        } else {
          pieces.push(word(token.text));
        }
      });
      if (isPrefix && last && found.length === 0) throw new Error("a * must follow a word");
    });
  }
  if (pieces.length === 0) throw new Error("the phrase is empty");
  if (pieces[0] === GAP || pieces[pieces.length - 1] === GAP) throw new Error("a phrase cannot start or end with ~");
  for (let i = 1; i < pieces.length; i++) {
    if (pieces[i - 1] === GAP && pieces[i] === GAP) throw new Error("two ~ in a row");
  }
  const solid = pieces.filter((p) => p !== GAP).length;
  const words = pieces.filter((p) => p.type === "word" || p.type === "prefix").length;
  if (solid < 2 || words === 0) {
    throw new Error("a phrase needs at least two words (or two Chinese characters), one of them a word");
  }
  return pieces;
}

function language(rules, file, doc, normalize) {
  checkVersion(doc);
  const lang = get(doc, "language");
  if (typeof lang !== "string") throw new Error('"language" is missing');
  if (`${lang}.json` !== file) throw new Error(`"language" is "${lang}" but the file is ${file}`);
  rules.languages.push(lang);
  for (const w of strings(doc, "negations")) {
    const found = tokens(normalize(w));
    if (found.length !== 1) throw new Error(`negation "${w}" must be one word`);
    rules.negations.push(found[0].text);
  }
  for (const [key, role] of [
    ["asks", ASK],
    ["warnings", WARNING],
  ]) {
    for (const phrase of strings(doc, key)) {
      let pieces;
      try {
        pieces = pattern(phrase, normalize);
      } catch (e) {
        throw new Error(`"${key}" "${phrase}": ${e.message}`);
      }
      rules.phrases.push({ pieces, role, strong: false, language: lang });
    }
  }
  for (const [key, strong] of [
    ["phrases", false],
    ["strong", true],
  ]) {
    for (const [name, list] of members(get(doc, key))) {
      const category = rules.categories.findIndex((c) => c.name === name);
      if (category < 0) throw new Error(`"${key}"."${name}" is not in categories.json`);
      if (!Array.isArray(list)) throw new Error(`"${key}"."${name}" must be a list of phrases`);
      for (const item of list) {
        if (typeof item !== "string") throw new Error(`"${key}"."${name}" must hold only strings`);
        let pieces;
        try {
          pieces = pattern(item, normalize);
        } catch (e) {
          throw new Error(`phrase "${item}": ${e.message}`);
        }
        rules.phrases.push({ pieces, role: category, strong, language: lang });
      }
    }
  }
}

/**
 * Reads the rule files: `files` is a list of [file name, parsed JSON
 * document], `normalize` turns a word of a rule into the form text is
 * matched in. Throws an Error naming the file and the phrase.
 */
export function loadRules(files, normalize) {
  const rules = { categories: [], phrases: [], negations: [], languages: [] };
  const entry = files.find(([name]) => name === "categories.json");
  if (!entry) throw new Error("categories.json is missing");
  try {
    checkVersion(entry[1]);
  } catch (e) {
    throw new Error(`categories.json: ${e.message}`);
  }
  for (const [name, value] of members(get(entry[1], "categories"))) {
    if (!/^[a-z_]+$/.test(name)) throw new Error(`categories.json: "${name}" must be lower case with underscores`);
    const detail = get(value, "detail");
    if (typeof detail !== "string") throw new Error(`categories.json: "${name}" needs a "detail" sentence`);
    const ask = get(value, "needs_ask");
    if (ask !== undefined && typeof ask !== "boolean") {
      throw new Error(`categories.json: "${name}"."needs_ask" must be true or false`);
    }
    rules.categories.push({ name, detail, needsAsk: ask === true });
  }
  if (rules.categories.length === 0) throw new Error("categories.json: no categories");
  for (const [file, doc] of files) {
    if (file === "categories.json") continue;
    try {
      language(rules, file, doc, normalize);
    } catch (e) {
      throw new Error(`${file}: ${e.message}`);
    }
  }
  rules.negations = [...new Set(rules.negations)].sort();
  return rules;
}
