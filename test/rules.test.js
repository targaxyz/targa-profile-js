// The internals the Rust crate tests in its modules: the tokenizer, the rule
// files and their reader, the matcher, quotes and the field cut.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { THOROUGH, unmask } from "targa-unmask";

import { parse } from "../scripts/json.mjs";
import data from "../src/data.js";
import { loadRules, pattern } from "../src/rules.js";
import { cut, quoted } from "../src/scan.js";
import { isAlphanumeric, tokens, trim } from "../src/token.js";
import unicode from "../src/unicode.js";
import { getMatcher } from "../src/wording.js";

const words = (text) => tokens(text).map((t) => t.text);
const lower = (s) => s.toLowerCase();

test("tokens", () => {
  assert.deepEqual(words("earn $1,500/day — from home!"), ["earn", "1,500", "day", "from", "home"]);
  assert.deepEqual(words("日赚500元"), ["日", "赚", "500", "元"]);
  assert.deepEqual(words("500k 3.5%"), ["500", "k", "3.5"]);
  assert.deepEqual(words("от 50 000 ₽, 1 2"), ["от", "50 000", "1", "2"]);
  assert.deepEqual(words("ganhe R$300, US$ 5"), ["ganhe", "300", "5"]);
  assert.deepEqual(words("ещё"), ["еще"]);
  assert.deepEqual(words("नमस्ते दुनिया"), ["नमस्ते", "दुनिया"]);
  assert.deepEqual(words(""), []);
  let t = tokens("no. guaranteed");
  assert.ok(t[1].afterBreak && !t[0].afterBreak);
  t = tokens("1. 2");
  assert.equal(t.length, 2);
  // Offsets are string indices; "R$" counts UTF-8 bytes: "éé$" is four bytes, so a word.
  assert.deepEqual(words("éé$ 𝐟𝐫𝐞𝐞"), ["éé", "𝐟𝐫𝐞𝐞"]);
  assert.deepEqual(tokens("😀ab").map((x) => [x.start, x.end]), [[2, 4]]);
  assert.deepEqual(words("a\ud800b"), ["a", "b"]);
});

test("characters as Rust reads them", () => {
  assert.match(unicode.version, /^\d+\.\d+\.\d+$/);
  assert.ok(isAlphanumeric(0x61) && isAlphanumeric(0x0661) && isAlphanumeric(0x4e00) && isAlphanumeric(0x2167));
  assert.ok(!isAlphanumeric(0x20) && !isAlphanumeric(0x5f) && !isAlphanumeric(0x1f600) && !isAlphanumeric(0xd800));
  assert.equal(trim("\u0085 a 　"), "a");
  assert.equal(trim("﻿a"), "﻿a"); // not White_Space, unlike String.prototype.trim
});

test("patterns", () => {
  assert.deepEqual(pattern("Earn {n} ~ from home*", lower), [
    { type: "word", text: "earn" },
    { type: "number" },
    { type: "gap" },
    { type: "word", text: "from" },
    { type: "prefix", text: "home" },
  ]);
  assert.deepEqual(pattern("日赚{n}", lower), [{ type: "word", text: "日" }, { type: "word", text: "赚" }, { type: "number" }]);
  for (const bad of ["day*", "free", "ab* cd", "~ free money", "free ~ ~ money", "{n} {n}", "free 100", "free mon{ey", "*", "a *"]) {
    assert.throws(() => pattern(bad, lower), Error, bad);
  }
  assert.ok(pattern("money*  makers*", lower));
});

test("the bundled rule files load", () => {
  const rules = loadRules(data.wording, lower);
  assert.equal(rules.categories.length, 6);
  assert.deepEqual(rules.languages, ["en", "es", "pt", "ru", "zh"]);
  assert.equal(getMatcher().rules.phrases.length, rules.phrases.length);
  const categories = rules.phrases.filter((p) => p.role >= 0).length;
  assert.equal(categories, 1369);
  assert.equal(rules.phrases.filter((p) => p.role >= 0 && p.strong).length, 110);
});

test("rule file mistakes are named", () => {
  const categories = ["categories.json", { version: 1, categories: { job: { detail: "Jobs." } } }];
  const lang = (doc) => loadRules([categories, ["en.json", { version: 1, language: "en", ...doc }]], lower);
  assert.throws(() => lang({ phrases: { job: ["free"] } }), /en\.json: phrase "free": a phrase needs at least two words/);
  assert.throws(() => lang({ phrases: { crime: ["free money"] } }), /"phrases"\."crime" is not in categories\.json/);
  assert.throws(() => lang({ negations: ["not at all"] }), /negation "not at all" must be one word/);
  assert.throws(() => lang({ asks: "text me" }), /"asks" must be a list of strings/);
  assert.throws(() => loadRules([categories, ["en.json", { version: 1, language: "es" }]], lower), /"language" is "es" but the file is en\.json/);
  assert.throws(() => loadRules([["categories.json", { version: 2, categories: {} }]], lower), /"version" must be 1/);
  assert.throws(() => loadRules([["categories.json", { version: 1, categories: { Job: { detail: "x" } } }]], lower), /lower case/);
  assert.throws(() => loadRules([["categories.json", { version: 1, categories: { job: { detail: "x", needs_ask: 1 } } }]], lower), /needs_ask/);
  assert.throws(() => loadRules([], lower), /categories\.json is missing/);
});

test("the strict JSON reader", () => {
  const doc = parse(String.raw` {"a": [1, -2.5, true, null], "b": {"c": "d\né😀"}, "e": []} `);
  assert.deepEqual(doc.a, [1, -2.5, true, null]);
  assert.equal(doc.b.c, "d\né😀");
  for (const bad of ["", "{", "[1,]", '{"a":1,}', '{"a":1,"a":2}', '"abc', '"\\x"', '"\\u12"', '"\\ud800\\u0041"', "tru", "1 2", "{a:1}", '"a\tb"', "-"]) {
    assert.throws(() => parse(bad), Error, bad);
  }
  assert.throws(() => parse("[".repeat(100_000)), /nested too deeply/);
  assert.throws(() => parse('{\n"a": 1,\n"a": 2}'), /line 3: the key "a" appears twice/);
});

test("the data modules are up to date", () => {
  const script = fileURLToPath(new URL("../scripts/build-data.mjs", import.meta.url));
  execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" });
});

function found(text) {
  const matcher = getMatcher();
  const plain = unmask(text, THOROUGH);
  const toks = tokens(plain);
  return matcher.hits(toks).map((h) => [
    h.role >= 0 ? matcher.category(h.role).name : h.role === -2 ? "ask" : "warning",
    plain.slice(toks[h.first].start, toks[h.end - 1].end),
    h.strong,
  ]);
}

test("the matcher", () => {
  assert.deepEqual(found("GUARANTEED 30% weekly profit"), [["investment", "guaranteed 30% weekly profit", true]]);
  assert.equal(found("earn $300/day from home")[0][0], "job");
  assert.equal(found("日赚500元")[0][0], "job");
  assert.equal(found("Гарантированный доход")[0][0], "investment");
  // Whole words only, and negations hold.
  assert.deepEqual(found("unguaranteed profitability"), []);
  assert.deepEqual(found("there are no guaranteed returns"), []);
  assert.equal(found("No fees. Guaranteed returns").length, 1);
  assert.deepEqual(found("free"), []);
  assert.deepEqual(found("satisfaction guaranteed, no profit motive"), []);
  assert.deepEqual(found("it is guaranteed. Profit"), []);
});

test("quotes", () => {
  const text = "red flags: 'guaranteed returns', «доход», “free usdt” and don't say it's fine; \"open";
  assert.deepEqual(quoted(text).map(([a, b]) => text.slice(a, b)), ["guaranteed returns", "доход", "free usdt"]);
  // A quote ends 300 UTF-8 bytes in: a character more than 300 bytes after the mark ends it.
  assert.equal(quoted(`"${"é".repeat(151)}"`).length, 1);
  assert.equal(quoted(`"${"é".repeat(152)}"`).length, 0);
});

test("the cut keeps characters whole", () => {
  assert.equal(cut("héllo", 2), "h");
  assert.equal(cut("héllo", 3), "hé");
  assert.equal(cut("abc", 10), "abc");
  assert.equal(cut("a😀", 4), "a");
  assert.equal(cut("a😀", 5), "a😀");
  assert.equal(cut("a\ud800b", 4), "a\ud800");
});
