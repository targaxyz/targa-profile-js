// Inputs built to make a careless scanner slow or make it throw: the port of
// the Rust crate's tests/pathological.rs, plus lone surrogates and other
// strings only JavaScript can hold. Every field is cut to its limit before it
// is read and every check is linear in what it reads, so each profile here
// takes milliseconds; the limit leaves room for a slow machine.

import assert from "node:assert/strict";
import { test } from "node:test";

import { slice } from "targa-finding";

import { MAX_BIO, Protected, fieldText, scanProfile } from "targa-profile";

import { fill } from "./helpers.js";

const LIMIT_MS = 3000;

const PIECES = [
  "a", "a ", "1", "1 ", "50 000 ", "guaranteed ", "guaranteed profit ", "guaranteed ~ ", "earn 1 ", "earn 1 per ",
  "invest 1 get ", "no ", '"', "'", "«", "“", "'a", "@", "@a ", "t.me/a ", "wa.me/1", "https://", "a.co ",
  "a@example.com ", "+1 ", "f r e e ", "fr​ee ", "ｆｒｅｅ ", "𝐟𝐫𝐞𝐞 ", "р", "́", "\u{e0066}", "😀", "日赚",
  "日赚1", "转1返", "稳赚不赔", "гарантированный доход ", "R$", ".", "\n",
];


function check(label, profile, options) {
  const start = performance.now();
  const report = scanProfile(profile, options);
  const took = performance.now() - start;
  assert.ok(took < LIMIT_MS, `${label} took ${Math.round(took)} ms`);
  for (const f of report.findings) {
    const text = fieldText(profile, f.field);
    if (f.span && text !== null) assert.notEqual(slice(text, f.span), null, `${label}: ${JSON.stringify(f)}`);
  }
  return report;
}

test("pathological profiles are fast", () => {
  const options = { protected: new Protected(["binance", "binance.com", "Example Support"]) };
  for (const piece of [...PIECES, "\ud800", "\udc00 ", "((((", "[[[[", "<a href=", "‮", "\u0085"]) {
    const big = fill(piece, MAX_BIO * 2);
    const profile = { displayName: big, username: big, headline: big, bio: big, links: Array(64).fill(big) };
    check(JSON.stringify(piece), profile, options);
  }
});

test("mixed garbage never throws", () => {
  let text = "";
  for (let i = 0; i < 5000; i++) {
    text += PIECES[i % PIECES.length];
    if (i % 7 === 0) text += " ";
  }
  for (let at = 0; at < text.length; at += 997) {
    const part = text.slice(at);
    check(`garbage at ${at}`, { displayName: part, bio: part, links: [part] });
  }
});

test("huge fields and many links are cut, not read", () => {
  const huge = "guaranteed profit ".repeat(200_000); // 3.6 MB
  const report = check("huge", { displayName: huge, bio: huge, headline: huge, username: huge, links: Array(10_000).fill(huge) });
  assert.equal(report.risk, "high");
  check("many short links", { links: Array(200_000).fill("t.me/a") });
});

test("lone surrogates, emoji and nested brackets", () => {
  for (const text of [
    "\ud83d free usdt \ude00",
    "😀".repeat(10_000),
    "👨‍👩‍👧‍👦".repeat(3000),
    "(".repeat(50_000) + "guaranteed profit" + ")".repeat(50_000),
    "[".repeat(20_000) + "t.me/a" + "]".repeat(20_000),
    "\"'".repeat(20_000),
    "“".repeat(10_000) + "free usdt",
    "1.1.1.1.1.1".repeat(5000),
    "50 000 000 000 ".repeat(2000),
  ]) {
    check(JSON.stringify(text.slice(0, 12)), { displayName: text, bio: text, headline: text, links: [text] });
  }
});
