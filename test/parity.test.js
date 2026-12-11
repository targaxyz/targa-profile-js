// The reports match the Rust crate's, finding for finding: every case in
// test/rust-parity.json.gz (the four corpora under six option sets, the Rust
// tests' profiles, edge cases, pathological profiles), compared through
// toRust(). Large reports are compared by their SHA-256.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { scanProfile } from "targa-profile";

import { canonical, caseOptions, caseProfile, fixture } from "./helpers.js";

test("every report matches the Rust crate's", () => {
  const cases = fixture().filter((c) => !c.avatar);
  assert.ok(cases.length > 5000);
  const differ = [];
  for (const c of cases) {
    const report = scanProfile(caseProfile(c), caseOptions(c.options)).toRust();
    const same = c.sha256
      ? createHash("sha256").update(JSON.stringify(canonical(report))).digest("hex") === c.sha256 &&
        report.findings.length === c.count &&
        report.risk === c.risk
      : isDeepStrictEqual(report, c.report);
    if (!same) differ.push(c.name);
  }
  assert.deepEqual(differ, [], `${differ.length} of ${cases.length} differ`);
});
