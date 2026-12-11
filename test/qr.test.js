// "targa-profile/qr": QR codes in the avatar, as the Rust crate's `qr`
// feature reads them; and the core entry point never loads targa-qr.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { hasReason } from "targa-finding";

import { scanAvatar, scanProfile } from "targa-profile/qr";

import { caseAvatar, caseOptions, fixture } from "./helpers.js";

const avatars = () => fixture().filter((c) => c.avatar);

test("avatar reports match the Rust crate's", async () => {
  const cases = avatars();
  assert.ok(cases.length >= 8);
  for (const c of cases) {
    const report = await scanProfile({ ...c.profile, avatar: caseAvatar(c) }, caseOptions(c.options));
    assert.ok(isDeepStrictEqual(report.toRust(), c.report), `${c.name}: ${JSON.stringify(report.toRust())}`);
  }
});

const invite = () => caseAvatar(avatars().find((c) => c.name === "qr:qr_invite"));

test("a QR code in the avatar", async () => {
  const found = await scanProfile({ displayName: "Mia", avatar: invite() });
  const qr = found.findings.find((f) => f.kind === "qr_code");
  assert.equal(qr.field, "avatar");
  const link = found.findings.find((f) => f.kind === "link");
  assert.equal(link.label, "telegram_invite");
  assert.ok(hasReason(link, "in_qr_code") && link.span === undefined);
  assert.equal(found.risk, "medium");

  const withWording = await scanProfile({ bio: "free usdt airdrop, claim your bonus now", avatar: invite() });
  assert.equal(withWording.risk, "high");
});

test("an unreadable avatar", async () => {
  let found = await scanProfile({ avatar: new TextEncoder().encode("not an image") });
  assert.deepEqual(found.findings, []);
  assert.equal(typeof found.avatarError, "string");
  assert.equal(found.toRust().avatar_error, found.avatarError);
  found = await scanProfile({ avatar: invite() }, { qr: false });
  assert.deepEqual(found.findings, []);
  assert.equal(found.avatarError, null);
  // A URL, as apps put in their JSON, is not read.
  found = await scanProfile({ name: "Mia", avatar: "https://cdn.example.com/a.png" });
  assert.equal(found.avatarError, null);
  assert.equal(await scanAvatar("https://cdn.example.com/a.png"), null);
  await assert.rejects(scanProfile({}, { qr: "yes" }), TypeError);
});

test("the core entry point never imports targa-qr", () => {
  const dir = new URL("../src/", import.meta.url);
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".js") || name === "qr.js") continue;
    const source = readFileSync(new URL(name, dir), "utf8");
    assert.ok(!/(from|import\()\s*["'](targa-qr|\.\/qr\.js)["']/.test(source), `${name} imports targa-qr`);
  }
});

test("the README example with the avatar", async () => {
  const report = await scanProfile({ displayName: "Mia", avatar: invite() });
  assert.deepEqual(
    report.findings.filter((f) => f.field === "avatar").map((f) => f.kind),
    ["contact", "link", "qr_code"],
  );
});
