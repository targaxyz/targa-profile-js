// Matches the wording rules on unmasked text.
//
// Each phrase is a short list of pieces (words, word stems, numbers and small
// gaps). Phrases are indexed by the first three letters of their first word,
// so each word of the text is compared with the few phrases that can start
// there, and each comparison reads at most a fixed number of words: the time
// taken grows in step with the length of the text. Nothing backtracks beyond
// the two words a gap may skip. No regular expressions. Internal: not part of
// the public API.

import { THOROUGH, unmask } from "targa-unmask";

import data from "./data.js";
import { ASK, GAP, WARNING, loadRules } from "./rules.js";
import { hasHan } from "./token.js";

/** How many words before a phrase are searched for a negation (two for Chinese, where each character is a word). */
const NEGATION_REACH = 4;

/** The form rule words and text are compared in. */
export const UNMASK_OPTIONS = THOROUGH;

const first3 = (s) => {
  let out = "";
  let n = 0;
  for (const ch of s) {
    if (n === 3) break;
    out += ch;
    n += 1;
  }
  return out;
};

const keyOf = (piece) => (piece.type === "word" || piece.type === "prefix" ? first3(piece.text) : "#");
const keyOfToken = (token) => (token.number ? "#" : first3(token.text));

function fits(piece, token) {
  switch (piece.type) {
    case "word":
      return !token.number && token.text === piece.text;
    case "prefix":
      return !token.number && token.text.startsWith(piece.text);
    case "number":
      return token.number;
    default:
      return true;
  }
}

// Where the phrase ends if it matches at `at`: the shortest match. A phrase
// stays inside one sentence, and a gap never skips a negation.
function matchAt(pieces, p, tokens, at, start, negations) {
  if (p === pieces.length) return at;
  const piece = pieces[p];
  if (piece === GAP) {
    // A phrase never ends with a gap, so a piece follows.
    for (let skip = 0; skip <= 2; skip++) {
      if (at + skip > tokens.length) break;
      if (skip > 0) {
        const t = tokens[at + skip - 1];
        if (t.afterBreak || negations.has(t.text)) break;
      }
      const end = matchAt(pieces, p + 1, tokens, at + skip, start, negations);
      if (end !== null) return end;
    }
    return null;
  }
  const token = tokens[at];
  if (token === undefined) return null;
  if ((at > start && token.afterBreak) || !fits(piece, token)) return null;
  return matchAt(pieces, p + 1, tokens, at + 1, start, negations);
}

/** Slot of a role in tables indexed by role: 0 asks, 1 warnings, 2 + c for category c. */
const slot = (role) => (role === ASK ? 0 : role === WARNING ? 1 : role + 2);

class Matcher {
  constructor(rules) {
    this.rules = rules;
    this.index = new Map();
    rules.phrases.forEach((phrase, i) => {
      if (phrase.pieces.length === 0) return;
      const key = keyOf(phrase.pieces[0]);
      let list = this.index.get(key);
      if (!list) this.index.set(key, (list = []));
      list.push(i);
    });
    this.negations = new Set(rules.negations);
  }

  category(index) {
    return this.rules.categories[index];
  }

  // Is the word at `at` denied by a negation just before it, in the same sentence?
  negated(tokens, at) {
    let i = at;
    // A Chinese character is a word on its own: look less far back.
    const reach = hasHan(tokens[at].text) ? 2 : NEGATION_REACH;
    for (let k = 0; k < reach; k++) {
      if (i === 0 || tokens[i].afterBreak) return false;
      i -= 1;
      if (this.negations.has(tokens[i].text)) return true;
    }
    return false;
  }

  /**
   * Every phrase in `tokens`: `{ role, first, end, strong }` with token
   * indices. Hits of one category that overlap are merged into one; a merged
   * hit is strong when any part is.
   */
  hits(tokens) {
    const hits = [];
    // For each role: its latest hit.
    const last = new Array(this.rules.categories.length + 2).fill(-1);
    for (let at = 0; at < tokens.length; at++) {
      const candidates = this.index.get(keyOfToken(tokens[at]));
      if (!candidates) continue;
      let negated = null;
      for (const i of candidates) {
        const phrase = this.rules.phrases[i];
        const end = matchAt(phrase.pieces, 0, tokens, at, at, this.negations);
        if (end === null) continue;
        // Asks and warnings hold whatever stands before them.
        if (phrase.role >= 0) {
          if (negated === null) negated = this.negated(tokens, at);
          if (negated) continue;
        }
        const s = slot(phrase.role);
        const previous = last[s] >= 0 ? hits[last[s]] : null;
        if (previous && previous.end > at) {
          previous.end = Math.max(previous.end, end);
          previous.strong = previous.strong || phrase.strong;
        } else {
          last[s] = hits.length;
          hits.push({ role: phrase.role, first: at, end, strong: phrase.strong });
        }
      }
    }
    return hits;
  }
}

let matcher;

/** The bundled rules, read once on first use. */
export function getMatcher() {
  if (!matcher) {
    let rules;
    try {
      // The build script loads the same files with the same code and fails
      // the build on any error; unmasking a rule word only lower-cases and
      // folds it, so this does not fail either.
      rules = loadRules(data.wording, (w) => unmask(w, UNMASK_OPTIONS));
    } catch {
      rules = { categories: [], phrases: [], negations: [], languages: [] };
    }
    matcher = new Matcher(rules);
  }
  return matcher;
}
