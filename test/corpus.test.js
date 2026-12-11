// Replays the four corpora under test/data/ (from targa-testdata, the same
// files the Rust crate replays) with the protected list of the Rust corpus
// test, and prints the rates next to the Rust crate's on the same files (its
// reports are in test/rust-parity.json.gz).
//
// innocent_profiles*.json: honest profiles; their risk may be at most "low".
// scam_profiles*.json: scam profiles with the categories expected; the share
// caught may not drop. Since 0.2 the wording comes from targa-wording, whose
// rules were written with all four files in view (and whose model was trained
// on them), so these figures show what was learnt, not a held-out estimate.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CATEGORIES, ProfileReport, Protected, riskRank, scanProfile } from "targa-profile";

import { corpus, fixture } from "./helpers.js";

const options = {
  protected: new Protected(["binance", "binance.com", "coinbase", "coinbase.com", "paypal", "paypal.com", "telegram.org", "Example Support"]),
};

/** Profiles allowed a medium or high risk, each with the reason (as in the Rust test). */
const KNOWN_ALARMS = [
  // A shop that pays 5 yuan per order to people who share its link and gives
  // a WeChat number: the shape of a task scam, in an honest bio.
  "inn-zh-055",
  // A Brazilian adviser naming a monthly yield and asking to be called on
  // WhatsApp: the shape of an investment pitch, in an honest bio.
  "i2-pt-003",
];

const profileOf = (entry) => {
  const p = entry.profile;
  const text = (key) => (typeof p[key] === "string" ? p[key] : null);
  return {
    displayName: text("display_name"),
    username: text("username"),
    headline: text("headline"),
    bio: text("bio"),
    links: Array.isArray(p.links) ? p.links.filter((l) => typeof l === "string") : [],
  };
};

let rust;
/** The Rust crate's report for a corpus entry, rebuilt from the fixture. */
function rustReport(file, entry) {
  rust ??= new Map(fixture().filter((c) => c.name.endsWith(":corpus") && c.report).map((c) => [c.name, c.report]));
  const r = rust.get(`${file}:${entry.id}:corpus`);
  // categories() and the risk read only kind, label, reasons and risk, which the Rust JSON has.
  return new ProfileReport(r.findings.map((f) => ({ ...f, reasons: f.reasons ?? [] })), r.risk);
}

function innocent(file, scan) {
  const entries = corpus(file);
  const counts = [0, 0, 0, 0];
  const alarms = [];
  for (const entry of entries) {
    const report = scan(file, entry);
    counts[riskRank(report.risk)] += 1;
    if (riskRank(report.risk) >= riskRank("medium")) alarms.push(entry.id);
  }
  return { profiles: entries.length, counts, alarms };
}

function scams(file, scan) {
  const entries = corpus(file);
  let items = 0;
  let caught = 0;
  let flagged = 0;
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, [0, 0]]));
  for (const entry of entries) {
    const report = scan(file, entry);
    const found = report.categories();
    if (riskRank(report.risk) >= riskRank("medium")) flagged += 1;
    for (const expected of entry.expect) {
      items += 1;
      byCategory[expected][0] += 1;
      if (found.includes(expected)) {
        caught += 1;
        byCategory[expected][1] += 1;
      }
    }
  }
  return { profiles: entries.length, items, caught, flagged, rate: (100 * caught) / items, flagRate: (100 * flagged) / entries.length, byCategory };
}

const js = (_, entry) => scanProfile(profileOf(entry), options);
const pct = (x) => `${x.toFixed(1)}%`;

test("innocent profiles stay low", () => {
  for (const file of ["innocent_profiles.json", "innocent_profiles_2.json"]) {
    const mine = innocent(file, js);
    const theirs = innocent(file, rustReport);
    console.log(`${file}: ${mine.profiles} profiles; medium or high: JavaScript ${mine.alarms.length} [${mine.alarms}], Rust ${theirs.alarms.length} [${theirs.alarms}]; risk none/low/medium/high: JavaScript ${mine.counts.join("/")}, Rust ${theirs.counts.join("/")}`);
    assert.ok(mine.profiles >= (file === "innocent_profiles.json" ? 250 : 120));
    assert.deepEqual(mine.alarms.filter((id) => !KNOWN_ALARMS.includes(id)), []);
    assert.deepEqual(mine, theirs);
  }
});

test("scam profiles are caught", () => {
  for (const [file, minRate, minFlag] of [
    ["scam_profiles.json", 83.0, 85.0],
    ["scam_profiles_2.json", 66.0, 68.0],
  ]) {
    const mine = scams(file, js);
    const theirs = scams(file, rustReport);
    console.log(`${file}: ${mine.profiles} profiles, ${mine.items} expected categories; found: JavaScript ${mine.caught} (${pct(mine.rate)}), Rust ${theirs.caught} (${pct(theirs.rate)}); risk medium or high: JavaScript ${mine.flagged} (${pct(mine.flagRate)}), Rust ${theirs.flagged} (${pct(theirs.flagRate)})`);
    for (const c of CATEGORIES) console.log(`  ${c}: ${mine.byCategory[c][1]}/${mine.byCategory[c][0]}`);
    assert.ok(mine.rate >= minRate, `catch rate fell to ${pct(mine.rate)}`);
    assert.ok(mine.flagRate >= minFlag, `flag rate fell to ${pct(mine.flagRate)}`);
    assert.deepEqual(mine, theirs);
  }
});
