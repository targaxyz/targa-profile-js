// What each check reports, field by field: the port of the Rust crate's
// tests/profile.rs and the examples in its documentation.

import assert from "node:assert/strict";
import { test } from "node:test";

import { atLeast, hasReason, slice } from "targa-finding";

import {
  CATEGORIES,
  FIELDS,
  MAX_BIO,
  Protected,
  RISKS,
  fieldText,
  readProfile,
  resolveOptions,
  riskRank,
  scanProfile,
} from "targa-profile";

const report = (profile) => scanProfile(profile);

test("every finding has a field and a span in it", () => {
  const profile = {
    displayName: "Ｍｉｋｅ 📈 tg @mike_fx_demo",
    username: "mike_fx_demo_9125550187",
    headline: "Forex signals | VIP",
    bio: "G u a r a n t e e d profit 💰 write to t . me/mike_fx_demo or mike(at)example(dot)com",
    links: ["https://bit.ly/mike-fx-demo", "https://example.org"],
  };
  const found = report(profile);
  assert.ok(found.findings.length > 0);
  for (const f of found.findings) {
    assert.ok(FIELDS.includes(f.field));
    const text = fieldText(profile, f.field);
    assert.ok(text);
    assert.ok(f.span, JSON.stringify(f));
    assert.notEqual(slice(text, f.span), null, JSON.stringify(f));
  }
  assert.equal(found.risk, "high");
});

test("a contact in the name is strong", () => {
  let found = report({ displayName: "Anna WhatsApp +1 912 555 0187" });
  const contact = found.findings[0];
  assert.deepEqual([contact.kind, contact.label], ["contact", "whatsapp"]);
  assert.equal(contact.confidence, "high");
  assert.ok(hasReason(contact, "contact_in_name"));
  assert.equal(found.risk, "medium");

  // The same number in a bio is an ordinary business listing.
  found = report({ displayName: "Anna's Bakery", bio: "Orders: +1 912 555 0187" });
  assert.equal(found.risk, "low");
  assert.ok(!hasReason(found.findings[0], "contact_in_name"));
});

test("a username is not a contact by itself", () => {
  assert.deepEqual(report({ username: "@maria_1987" }).findings, []);
});

test("disguised contacts are found after unmasking", () => {
  const profile = { bio: "text me on ｗｈａｔｓａｐｐ: +1 912 555 0100" };
  const found = report(profile);
  assert.ok(found.findings.some((f) => f.kind === "contact"));
  for (const f of found.findings) assert.notEqual(slice(profile.bio, f.span), null);
});

test("wording confidence follows the rule", () => {
  // A few words on their own: low, and they do not count.
  let found = report({ bio: "free usdt" });
  assert.equal(found.findings[0].confidence, "low");
  assert.ok(hasReason(found.findings[0], "wording_giveaway"));
  assert.deepEqual(found.categories(), []);
  assert.equal(found.risk, "low");

  // A job pitch with an amount and a way to get paid: medium or more (the
  // model may raise it).
  found = report({ bio: "Earn $300/day from home, just like videos and get paid!" });
  let wording = found.findings.find((f) => f.kind === "wording");
  assert.ok(atLeast(wording.confidence, "medium"));
  assert.ok(riskRank(found.risk) >= riskRank("medium"));

  // Low wording and a way to pay: a payment detail does not raise the
  // wording or the risk.
  found = report({ bio: "free usdt, wallet TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW" });
  wording = found.findings.find((f) => f.kind === "wording");
  assert.equal(wording.confidence, "low");
  assert.equal(found.risk, "low");

  // Two categories: high.
  found = report({ bio: "guaranteed profit. Earn $300/day from home with simple tasks" });
  const both = found.findings.filter((f) => f.kind === "wording");
  assert.equal(both.length, 2);
  assert.ok(both.every((f) => f.confidence === "high" && hasReason(f, "several_categories")));
  assert.equal(found.risk, "high");

  // Strong wording alone: high.
  found = report({ bio: "lucro garantido de 20% ao dia" });
  assert.equal(found.findings[0].confidence, "high");
  assert.equal(found.risk, "high");
});

test("payment details", () => {
  let found = report({ displayName: "Ana | zelle 646-555-0177", bio: "tips: paypal.me/ana_demo" });
  const zelle = found.findings[0];
  assert.deepEqual([zelle.label, zelle.value], ["payment_zelle", "6465550177"]);
  assert.ok(hasReason(zelle, "contact_in_name") && zelle.confidence === "high");
  // The phone is reported once, as the payment detail.
  assert.ok(found.findings.every((f) => f.label !== "phone"));
  assert.ok(found.findings.some((f) => f.label === "payment_paypal" && f.value === "ana_demo"));

  // Asking for a recovery phrase, with the wording of the ask: medium or
  // more. A recovery phrase alone (a warning that names one) is not.
  found = report({ bio: "Wallet support. Enter your 12-word recovery phrase to verify your wallet" });
  assert.ok(found.findings.some((f) => f.label === "payment_seed_phrase"));
  assert.ok(riskRank(found.risk) >= riskRank("medium"));

  found = report({ bio: "Never type your 12-word recovery phrase into any site." });
  assert.ok(riskRank(found.risk) <= riskRank("low"));

  // A wallet is not a look-alike of a protected name.
  found = scanProfile({ bio: "BTC 1BoatSLRHtKNngkdXEeobR76b53LETtpyT" }, { protected: new Protected(["binance"]) });
  assert.ok(found.findings.every((f) => f.kind !== "lookalike"));

  // The switch.
  found = scanProfile({ bio: "tips: paypal.me/ana_demo" }, { payments: false });
  assert.ok(found.findings.every((f) => !f.label.startsWith("payment_")));
});

test("quoted and warned phrases do not count", () => {
  const found = report({ bio: "Red flags: 'guaranteed returns' and 'free usdt'. Call +1 912 555 0100." });
  assert.deepEqual(found.categories(), []);
  assert.ok(found.findings.some((f) => hasReason(f, "quoted")));
  assert.equal(found.risk, "low");
});

test("five languages", () => {
  for (const [text, category] of [
    ["guaranteed profit of 5% daily", "investment"],
    ["ganancias garantizadas", "investment"],
    ["ganhe R$300 por dia", "job"],
    ["накрутка подписчиков, продажа аккаунтов оптом, дешево", "account_sale"],
    ["免费领USDT空投，立即领取", "giveaway"],
    ["incall outcall, rates by dm", "adult"],
  ]) {
    assert.ok(report({ bio: text }).categories().includes(category), text);
  }
});

test("look-alikes of protected names", () => {
  let options = { protected: new Protected(["Example Support", "example.com", "binance"]) };
  const profile = {
    displayName: "Example Suppоrt", // Cyrillic "о"
    username: "b1nance_official",
    bio: "login at examp1e.com/verify",
  };
  let found = scanProfile(profile, options);
  const fields = found.findings.filter((f) => f.kind === "lookalike").map((f) => f.field);
  assert.deepEqual(fields, ["display_name", "username", "bio"]);
  assert.equal(found.risk, "high");

  // The allow list covers the real account.
  options = { ...options, allow: { handles: ["b1nance_official"] } };
  found = scanProfile({ username: "b1nance_official" }, options);
  assert.ok(found.findings.every((f) => f.kind !== "lookalike"));
});

test("the protected names may be given as a plain list", () => {
  const found = scanProfile({ username: "b1nance_support" }, { protected: ["binance"] });
  const copy = found.findings.find((f) => f.kind === "lookalike");
  assert.equal(copy.value, "binance");
});

test("the allow list applies everywhere", () => {
  const options = {
    allow: {
      phones: ["+1 800 555 0199"],
      emails: ["help@example.com"],
      handles: ["example_support"],
      domains: ["example.com"],
    },
  };
  const profile = {
    bio: "Support: +1 800 555 0199, help@example.com, t.me/example_support",
    links: ["https://www.example.com/help"],
  };
  assert.deepEqual(scanProfile(profile, options).findings, []);
});

test("options turn checks off", () => {
  const profile = {
    displayName: "Pаvel", // Cyrillic "а"
    bio: "free usdt at t.me/x_promo_demo, call +1 912 555 0100",
    links: ["https://example.org"],
  };
  const all = report(profile);
  for (const kind of ["disguise", "wording", "contact", "link"]) {
    assert.ok(all.findings.some((f) => f.kind === kind), kind);
  }
  const off = { disguise: false, wording: false, contacts: false, links: false };
  assert.deepEqual(scanProfile(profile, off).findings, []);
  const sure = scanProfile(profile, { minConfidence: "high" });
  assert.ok(sure.findings.every((f) => f.confidence === "high"));
  // Each switch alone.
  assert.ok(scanProfile({ bio: "call me on +1 912 555 0100" }, { contacts: false }).findings.length === 0);
  assert.ok(scanProfile({ links: ["https://example.org"] }, { links: false }).findings.length === 0);
  assert.ok(scanProfile({ bio: "guaranteed profit" }, { wording: false }).findings.length === 0);
  assert.ok(scanProfile({ displayName: "Pаvel" }, { disguise: false }).findings.length === 0);
  assert.equal(scanProfile({ bio: "free usdt" }).findings.length, 1);
  assert.equal(scanProfile({ bio: "free usdt" }, { minConfidence: "medium" }).findings.length, 0);
});

test("report helpers", () => {
  const found = report({
    displayName: "Mia",
    bio: "buy followers and likes, cheap instagram accounts. Free usdt airdrop, claim your bonus now",
    links: ["https://t.me/mia_demo"],
  });
  assert.deepEqual(found.categories(), ["giveaway", "account_sale"]);
  assert.equal(found.maxConfidence(), "high");
  assert.deepEqual(Object.keys(found.byField()), ["bio", "links"]);
  assert.ok(CATEGORIES.every((c) => c.length > 0));
  assert.equal(scanProfile({}).maxConfidence(), null);
  assert.equal(report({ bio: "free usdt for everyone" }).byField().bio[0].label, "giveaway");
});

test("the report as the Rust crate writes it", () => {
  const profile = { displayName: "Ana 🌻 +1 912 555 0187" };
  const rust = report(profile).toRust();
  assert.equal(rust.risk, "medium");
  // Spans count UTF-8 bytes there: the sunflower is four.
  assert.deepEqual(rust.findings[0].span, { start: 9, end: 24 });
  assert.equal("avatar_error" in rust, false);
});

test("findings come in field order", () => {
  const found = report({ bio: "free usdt", headline: "simple tasks", displayName: "Mia +1 912 555 0187" });
  const fields = found.findings.map((f) => f.field);
  const sorted = [...fields].sort((a, b) => FIELDS.indexOf(a) - FIELDS.indexOf(b));
  assert.deepEqual(fields, sorted);
});

test("long fields are cut", () => {
  const bio = `${"a ".repeat(MAX_BIO)}free usdt`;
  assert.deepEqual(report({ bio }).findings, []);
  // The limit counts UTF-8 bytes: 4,095 two-byte letters leave two bytes, too few for the phrase.
  assert.deepEqual(report({ bio: `${"é ".repeat(2730)}free usdt` }).findings.length, 0);
  assert.equal(report({ bio: `${"é ".repeat(2000)}free usdt` }).findings[0].label, "giveaway");
});

test("JSON from any app", () => {
  const json = `{
    "name": "Mike | WhatsApp +1 912 555 0187",
    "screen_name": "mike_fx_demo",
    "title": null,
    "about": "guaranteed profit",
    "urls": ["https://t.me/mike_fx_demo"],
    "avatar": "https://cdn.example.com/a.png",
    "followers": 12
  }`;
  const profile = readProfile(json);
  assert.equal(profile.username, "mike_fx_demo");
  assert.equal(profile.links.length, 1);
  const found = scanProfile(json);
  assert.equal(found.risk, "high");
  const out = found.toRust();
  assert.equal(out.risk, "high");
  assert.equal(out.findings[0].field, "display_name");
  assert.deepEqual(readProfile({ links: null }).links, []);
  assert.deepEqual(readProfile({ display_name: "A" }).displayName, "A");
});

test("malformed profiles and options throw a TypeError", () => {
  assert.throws(() => scanProfile(null), TypeError);
  assert.throws(() => scanProfile([]), TypeError);
  assert.throws(() => scanProfile({ bio: 5 }), TypeError);
  assert.throws(() => scanProfile({ links: "https://example.org" }), TypeError);
  assert.throws(() => scanProfile({ links: [1] }), TypeError);
  assert.throws(() => scanProfile({ name: "A", displayName: "B" }), TypeError);
  assert.throws(() => scanProfile({}, { minConfidence: "certain" }), TypeError);
  assert.throws(() => scanProfile({}, { wording: "yes" }), TypeError);
  assert.throws(() => scanProfile({}, { allow: { handles: "x" } }), TypeError);
  assert.throws(() => scanProfile({}, { protected: "binance" }), TypeError);
  // undefined is the same as missing.
  assert.equal(scanProfile({ name: "A", displayName: undefined }).risk, "none");
});

test("fieldText and the constants", () => {
  const p = { links: ["https://a.example", "https://b.example"], bio: "" };
  assert.equal(fieldText(p, "links"), "https://a.example\nhttps://b.example");
  assert.equal(fieldText(p, "bio"), null);
  assert.equal(fieldText(p, "avatar"), null);
  assert.equal(fieldText({ displayName: "Ana 🌻" }, "display_name"), "Ana 🌻");
  assert.equal(CATEGORIES.length, 10);
  assert.ok(CATEGORIES.includes("account_sale"));
  assert.equal(FIELDS[0], "display_name");
  assert.deepEqual(RISKS, ["none", "low", "medium", "high"]);
  assert.ok(riskRank("none") < riskRank("low") && riskRank("medium") < riskRank("high"));
  assert.equal(riskRank("severe"), -1);
  const resolved = resolveOptions();
  assert.equal(resolved.protected, null);
  assert.ok(resolved.wording && resolved.disguise && resolved.contacts && resolved.links && resolved.payments);
});

test("the documentation examples", () => {
  // The crate's first example.
  let found = scanProfile({
    displayName: "Mike | WhatsApp +1 912 555 0187",
    headline: "Forex account manager",
    bio: "GUARANTEED 30% weekly profit. DM me to earn!",
  });
  assert.equal(found.risk, "high");
  assert.deepEqual(found.categories(), ["investment"]);
  const phone = found.findings[0];
  assert.deepEqual([phone.field, phone.label], ["display_name", "whatsapp"]);
  assert.ok(hasReason(phone, "contact_in_name"));
  const honest = {
    displayName: "Rachel Kim",
    headline: "Technical Recruiter at Example Corp",
    bio: "Hiring remote engineers. Satisfaction guaranteed, no profit motive here.",
  };
  assert.equal(scanProfile(honest).risk, "none");

  // scan_profile's example.
  const anna = { displayName: "Anna", bio: "Earn $300/day from home, just like videos and get paid! Write to t.me/anna_jobs_demo" };
  found = scanProfile(anna);
  const job = found.findings.find((f) => f.kind === "wording");
  assert.deepEqual([job.label, job.field], ["job", "bio"]);
  assert.ok(slice(anna.bio, job.span).startsWith("Earn $300/day from home"));
  assert.ok(riskRank(found.risk) >= riskRank("medium"));

  // ProfileReport's example.
  found = scanProfile({ bio: "Crypto signals. Telegram: @fx_mike_demo", links: ["https://t.me/fx_mike_demo"] });
  assert.equal(found.risk, "medium");
  assert.equal(found.maxConfidence(), "high");
  assert.deepEqual(Object.keys(found.byField()), ["bio", "links"]);
});

test("the README examples", () => {
  const profile = {
    name: "Mike | WhatsApp +1 912 555 0187",
    screen_name: "mike_fx_demo",
    title: "Forex account manager",
    about: "GUARANTEED 30% weekly profit 💰 DM me to earn",
    urls: ["https://t.me/mike_fx_demo"],
  };
  const report = scanProfile(profile);
  assert.equal(report.risk, "high");
  assert.deepEqual(report.categories(), ["investment"]);
  const first = report.findings[0];
  assert.equal(first.field, "display_name");
  assert.equal(first.label, "whatsapp");
  assert.deepEqual(first.reasons.map((r) => r.code), ["app_named", "international_prefix", "contact_in_name"]);
  assert.equal(profile.name.slice(first.span.start, first.span.end), "WhatsApp +1 912 555 0187");

  const options = {
    allow: { phones: ["+1 800 555 0199"], emails: ["help@example.com"], handles: ["@example_support"], domains: ["example.com"] },
    protected: new Protected(["Example Support", "example_support", "example.com"]),
    minConfidence: "low",
  };
  assert.ok(scanProfile({ username: "examp1e_support" }, options).findings.some((f) => f.kind === "lookalike"));
});
