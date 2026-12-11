// Writes test/rust-parity.json.gz: every parity case with the report the Rust
// crate gives for it. The cases are the four corpora (with seven option
// sets), the profiles of the Rust unit tests, hand-written edge cases,
// pathological profiles and QR codes in the avatar.
//
//   cd scripts/rust-dump && CARGO_TARGET_DIR=/tmp/profile-dump cargo build --release
//   node scripts/make-fixture.mjs /tmp/profile-dump/release/profile-dump
//
// The Rust program (scripts/rust-dump) reads the cases on stdin and writes the
// reports. Reports of pathological profiles are large, so the fixture keeps
// their SHA-256 (of JSON.stringify of the Rust JSON, keys sorted), finding count and risk.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = process.argv[2];
if (!binary) {
  console.error("usage: node scripts/make-fixture.mjs <path to profile-dump>");
  process.exit(2);
}

const load = (name) => JSON.parse(readFileSync(join(root, "test", "data", name), "utf8"));

// Option sets, as the Rust dump reads them.
const BRANDS = ["binance", "binance.com", "coinbase", "coinbase.com", "paypal", "paypal.com", "telegram.org", "Example Support"];
const OPTIONS = {
  default: {},
  corpus: { protected: BRANDS },
  medium: { protected: BRANDS, min_confidence: "medium" },
  allow: {
    protected: BRANDS,
    allow: {
      phones: ["+1 912 555 0143"],
      emails: ["help@example.com"],
      handles: ["@example_help", "example_support"],
      domains: ["example.com", "t.me"],
    },
  },
  parts: { disguise: false, contacts: false },
  nowording: { wording: false, links: false },
  lookalike: { protected: ["Example Support", "example.com", "binance"] },
  lookalike_allow: { protected: ["Example Support", "example.com", "binance"], allow: { handles: ["b1nance_official"] } },
  allow_everywhere: {
    allow: {
      phones: ["+1 800 555 0199"],
      emails: ["help@example.com"],
      handles: ["example_support"],
      domains: ["example.com"],
    },
  },
  off: { disguise: false, wording: false, contacts: false, links: false },
  sure: { min_confidence: "high" },
  readme: {
    allow: {
      phones: ["+1 800 555 0199"],
      emails: ["help@example.com"],
      handles: ["@example_support"],
      domains: ["example.com"],
    },
    protected: ["Example Support", "example_support", "example.com"],
  },
  pathological: { protected: ["binance", "binance.com", "Example Support"] },
  noqr: { qr: false },
  nopay: { payments: false },
  onlypay: { disguise: false, contacts: false, links: false, wording: false },
};

const cases = [];
const add = (name, options, profile, extra = {}) => cases.push({ name, options, spec: OPTIONS[options], profile, ...extra });

// The corpora, read as tests/corpus.rs reads them.
const corpusProfile = (entry) => {
  const p = entry.profile;
  const text = (key) => (typeof p[key] === "string" ? p[key] : null);
  return {
    display_name: text("display_name"),
    username: text("username"),
    headline: text("headline"),
    bio: text("bio"),
    links: Array.isArray(p.links) ? p.links.filter((l) => typeof l === "string") : [],
  };
};
for (const file of ["innocent_profiles.json", "scam_profiles.json", "innocent_profiles_2.json", "scam_profiles_2.json"]) {
  for (const entry of load(file)) {
    for (const options of ["corpus", "default", "medium", "allow", "parts", "nowording", "nopay"]) {
      add(`${file}:${entry.id}:${options}`, options, corpusProfile(entry));
    }
  }
}

// The profiles of the Rust tests (tests/profile.rs, src/lib.rs, README).
const unit = [
  ["every_finding", "default", { display_name: "Ｍｉｋｅ 📈 tg @mike_fx_demo", username: "mike_fx_demo_9125550187", headline: "Forex signals | VIP", bio: "G u a r a n t e e d profit 💰 write to t . me/mike_fx_demo or mike(at)example(dot)com", links: ["https://bit.ly/mike-fx-demo", "https://example.org"] }],
  ["contact_in_name", "default", { display_name: "Anna WhatsApp +1 912 555 0187" }],
  ["bakery", "default", { display_name: "Anna's Bakery", bio: "Orders: +1 912 555 0187" }],
  ["username_handle", "default", { username: "@maria_1987" }],
  ["disguised_contact", "default", { bio: "text me on ｗｈａｔｓａｐｐ: +1 912 555 0100" }],
  ["free_usdt", "default", { bio: "free usdt" }],
  ["job_pitch", "default", { bio: "Earn $300/day from home, just like videos and get paid!" }],
  ["low_and_wallet", "default", { bio: "free usdt, wallet TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW" }],
  ["two_categories", "default", { bio: "guaranteed profit. Earn $300/day from home with simple tasks" }],
  ["strong", "default", { bio: "lucro garantido de 20% ao dia" }],
  ["payment_details", "default", { display_name: "Ana | zelle 646-555-0177", bio: "tips: paypal.me/ana_demo" }],
  ["payment_details_off", "nopay", { display_name: "Ana | zelle 646-555-0177", bio: "tips: paypal.me/ana_demo" }],
  ["payment_details_only", "onlypay", { display_name: "Ana | zelle 646-555-0177", bio: "tips: paypal.me/ana_demo" }],
  ["seed_ask", "default", { bio: "Wallet support. Enter your 12-word recovery phrase to verify your wallet" }],
  ["seed_warning", "default", { bio: "Never type your 12-word recovery phrase into any site." }],
  ["wallet_not_lookalike", "lookalike", { bio: "BTC 1BoatSLRHtKNngkdXEeobR76b53LETtpyT" }],
  ["payments_doc", "nopay", { bio: "tips: paypal.me/ana_demo" }],
  ["simple_tasks", "default", { bio: "simple tasks" }],
  ["widower", "default", { bio: "I am a widower, God fearing, looking for an honest woman." }],
  ["widower_ask", "default", { bio: "I am a widower, God fearing, looking for an honest woman.", headline: "I rarely come here, text me on hangouts" }],
  ["quoted", "default", { bio: "Red flags: 'guaranteed returns' and 'free usdt'. Call +1 912 555 0100." }],
  ["lang_en", "default", { bio: "guaranteed profit of 5% daily" }],
  ["lang_es", "default", { bio: "ganancias garantizadas" }],
  ["lang_pt", "default", { bio: "ganhe R$300 por dia" }],
  ["lang_ru", "default", { bio: "накрутка подписчиков, продажа аккаунтов оптом, дешево" }],
  ["lang_zh", "default", { bio: "免费领USDT空投，立即领取" }],
  ["lang_adult", "default", { bio: "incall outcall, rates by dm" }],
  ["lookalikes", "lookalike", { display_name: "Example Suppоrt", username: "b1nance_official", bio: "login at examp1e.com/verify" }],
  ["lookalike_allowed", "lookalike_allow", { username: "b1nance_official" }],
  ["allow_everywhere", "allow_everywhere", { bio: "Support: +1 800 555 0199, help@example.com, t.me/example_support", links: ["https://www.example.com/help"] }],
  ["options_all", "default", { display_name: "Pаvel", bio: "free usdt at t.me/x_promo_demo, call +1 912 555 0100", links: ["https://example.org"] }],
  ["options_off", "off", { display_name: "Pаvel", bio: "free usdt at t.me/x_promo_demo, call +1 912 555 0100", links: ["https://example.org"] }],
  ["options_sure", "sure", { display_name: "Pаvel", bio: "free usdt at t.me/x_promo_demo, call +1 912 555 0100", links: ["https://example.org"] }],
  ["helpers", "default", { display_name: "Mia", bio: "buy followers and likes, cheap instagram accounts. Free usdt airdrop, claim your bonus now", links: ["https://t.me/mia_demo"] }],
  ["field_order", "default", { bio: "free usdt", headline: "simple tasks", display_name: "Mia +1 912 555 0187" }],
  ["long_bio", "default", { bio: `${"a ".repeat(8192)}free usdt` }],
  ["json_any_app", "default", { name: "Mike | WhatsApp +1 912 555 0187", screen_name: "mike_fx_demo", title: null, about: "guaranteed profit", urls: ["https://t.me/mike_fx_demo"], avatar: "https://cdn.example.com/a.png", followers: 12 }],
  ["null_links", "default", { links: null }],
  ["lib_doc", "default", { display_name: "Mike | WhatsApp +1 912 555 0187", headline: "Forex account manager", bio: "GUARANTEED 30% weekly profit. DM me to earn!" }],
  ["lib_honest", "default", { display_name: "Rachel Kim", headline: "Technical Recruiter at Example Corp", bio: "Hiring remote engineers. Satisfaction guaranteed, no profit motive here." }],
  ["report_doc", "default", { bio: "Crypto signals. Telegram: @fx_mike_demo", links: ["https://t.me/fx_mike_demo"] }],
  ["scan_doc", "default", { display_name: "Anna", bio: "Earn $300/day from home, just like videos and get paid! Write to t.me/anna_jobs_demo" }],
  ["readme_json", "default", { name: "Mike | WhatsApp +1 912 555 0187", screen_name: "mike_fx_demo", title: "Forex account manager", about: "GUARANTEED 30% weekly profit 💰 DM me to earn", urls: ["https://t.me/mike_fx_demo"] }],
  ["readme_options", "readme", { username: "examp1e_support" }],
  ["allow_doc", "allow_everywhere", { bio: "Support: +1 800 555 0199" }],
  ["protected_doc", "lookalike", { username: "b1nance_support" }],
  ["contacts_doc", "default", { bio: "call me on +1 912 555 0100" }],
  ["giveaway_doc", "default", { bio: "free usdt for everyone" }],
  ["categories_doc", "default", { bio: "Buy followers and likes, cheap instagram accounts. Free usdt airdrop, claim your bonus now" }],
];
for (const [name, options, profile] of unit) add(`unit:${name}`, options, profile);

// Edge cases: tokenizer, quotes, negations, fields, keys.
const edges = [
  { bio: "earn $1,500/day — from home!" },
  { bio: "日赚500元，稳赚不赔" },
  { bio: "от 50 000 ₽ в месяц, пассивный доход, пиши в телеграм" },
  { bio: "ganhe R$300, US$ 5 por dia, renda extra garantida" },
  { bio: "Ещё гарантированный доход" },
  { bio: "red flags: 'guaranteed returns', «доход», “free usdt” and don't say it's fine; \"open" },
  { bio: "there are no guaranteed returns. No fees. Guaranteed returns" },
  { bio: "it is guaranteed. Profit" },
  { bio: "unguaranteed profitability" },
  { bio: "I'd never say guaranteed returns" },
  { bio: "不刷粉，真实互动 | 刷粉丝 涨粉" },
  { bio: "Sign of a scam: \"send 1 BTC get 2 BTC\" — never do it" },
  { bio: "„garantierter Gewinn“ 「稳赚不赔」 『免费领USDT』 ‘free usdt’" },
  { bio: "G u a r a n t e e d   p r o f i t" },
  { bio: "ｇｕａｒａｎｔｅｅｄ ｐｒｏｆｉｔ" },
  { bio: "𝐠𝐮𝐚𝐫𝐚𝐧𝐭𝐞𝐞𝐝 𝐩𝐫𝐨𝐟𝐢𝐭 📈💰🚀" },
  { bio: "gu​aranteed pro​fit" },
  { bio: "nams: नमस्ते दुनिया guaranteed profit" },
  { bio: "  \u0085   " },
  { display_name: "\u0085Example Support\u0085" },
  { display_name: "﻿Example Support" },
  { display_name: "", username: "", headline: "", bio: "", links: [] },
  { display_name: "https://t.me/+AbCdEf123 crypto" },
  { username: "+1 912 555 0187" },
  { username: "wa.me/19125550187" },
  { username: "@Example_Support" },
  { headline: "WhatsApp: +1 912 555 0187 | free usdt", bio: "help@examp1e.com, @c0inbase_demo, @b1nance_help_demo" },
  { links: ["https://example.org", "", "t.me/binance_help_demo", "https://examp1e.com/verify"] },
  { links: ["a".repeat(9000), "https://t.me/late_demo"] },
  { links: ["https://ok.example", "é".repeat(5000)] },
  { bio: `${"é".repeat(4095)}free usdt` },
  { bio: `${"x".repeat(8189)}日赚500` },
  { display_name: `${"😀".repeat(127)}+1 912 555 0187` },
  { fullName: "Mike +1 912 555 0187", login: "mike", tagline: "guaranteed profit", summary: "free usdt", websites: ["https://t.me/mike_demo"] },
  { displayName: "Anna", user_name: "anna_demo", status: "online", about_me: "incall outcall", website_urls: [] },
  { bio: "simple tasks; telegram: @jobs_demo_agent" },
  { bio: "I rarely come here. widower, engineer on an oil rig" },
  { bio: "I rarely come here, widower, engineer on an oil rig, text me on telegram" },
  { headline: "Recruiter | remote job | earn $500 per day | WhatsApp +1 912 555 0100" },
  { bio: "send 0.1 BTC and get 0.2 BTC back, airdrop live, claim now" },
  { bio: "selling aged accounts, buy instagram followers, cheap likes" },
  { bio: "Send the fee in Steam gift cards: scratch them and send me the codes" },
  { bio: "Invoices: IBAN DE89 3704 0044 0532 0130 00, Example GmbH" },
  { bio: "To verify, send your card number 4111 1111 1111 1111 and the code on the back" },
  { display_name: "cashapp $ana_demo", username: "venmo_ana_demo", bio: "PIX: ana@example.com, chave aleatória" },
  { headline: "USDT TRC20 TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW", bio: "ETH 0x5ca8464611b4f81ea7c83ec30f7bd2e2db1cd08e, guaranteed 3% daily returns, DM me" },
  { bio: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about" },
  { links: ["https://paypal.me/ana_demo", "https://cash.app/$ana_demo", "bitcoin:1BoatSLRHtKNngkdXEeobR76b53LETtpyT"] },
];
edges.forEach((profile, i) => {
  add(`edge:${i}:default`, "default", profile);
  add(`edge:${i}:corpus`, "corpus", profile);
  add(`edge:${i}:lookalike`, "lookalike", profile);
});

// Pathological profiles, as tests/pathological.rs builds them.
const PIECES = [
  "a", "a ", "1", "1 ", "50 000 ", "guaranteed ", "guaranteed profit ", "guaranteed ~ ", "earn 1 ", "earn 1 per ",
  "invest 1 get ", "no ", '"', "'", "«", "“", "'a", "@", "@a ", "t.me/a ", "wa.me/1", "https://", "a.co ",
  "a@example.com ", "+1 ", "f r e e ", "fr​ee ", "ｆｒｅｅ ", "𝐟𝐫𝐞𝐞 ", "р", "́", "\u{e0066}", "😀", "日赚",
  "日赚1", "转1返", "稳赚不赔", "гарантированный доход ", "R$", ".", "\n",
];
for (const piece of PIECES) {
  cases.push({ name: `fill:${JSON.stringify(piece)}`, options: "pathological", spec: OPTIONS.pathological, fill: { piece, size: 8192 * 2, links: 64 }, hash: true });
}
let garbage = "";
for (let i = 0; i < 5000; i++) {
  garbage += PIECES[i % PIECES.length];
  if (i % 7 === 0) garbage += " ";
}
// Cut every 997 UTF-8 bytes, moved forward to a character boundary.
const bytes = Buffer.from(garbage, "utf8");
for (let at = 0; at < bytes.length; ) {
  const part = bytes.subarray(at).toString("utf8");
  cases.push({ name: `garbage:${at}`, options: "default", spec: OPTIONS.default, profile: { display_name: part, bio: part, links: [part] }, hash: true });
  at += 997;
  while (at < bytes.length && (bytes[at] & 0xc0) === 0x80) at += 1;
}

// QR codes in the avatar (read only by the "targa-profile/qr" entry point).
for (const [name, options, profile, qr] of [
  ["qr_invite", "default", { display_name: "Mia" }, "https://t.me/+AbCdEf123"],
  ["qr_wording", "default", { bio: "free usdt airdrop, claim your bonus now" }, "https://t.me/+AbCdEf123"],
  ["qr_low_wording", "default", { bio: "free usdt" }, "https://t.me/+AbCdEf123"],
  ["qr_phone", "corpus", { display_name: "Ana" }, "tel:+15550100"],
  ["qr_lookalike", "lookalike", {}, "https://examp1e.com/login"],
  ["qr_mail", "allow", { bio: "hello" }, "mailto:help@example.com"],
  ["qr_text", "default", { bio: "WhatsApp me" }, "WhatsApp +1 912 555 0187 or @mia_fx_demo"],
  ["qr_off", "noqr", {}, "https://example.com"],
]) {
  cases.push({ name: `qr:${name}`, options, spec: OPTIONS[options], profile, qr, avatar: true });
}
cases.push({ name: "qr:unreadable", options: "default", spec: OPTIONS.default, profile: {}, encoded: "not an image", avatar: true });

// Ask Rust.
const input = cases.map((c) => ({ options: c.spec, profile: c.profile ?? {}, fill: c.fill, qr: c.qr, encoded: c.encoded }));
const output = JSON.parse(execFileSync(binary, { input: JSON.stringify(input), maxBuffer: 1 << 30 }).toString("utf8"));
if (output.length !== cases.length) throw new Error("the Rust program gave the wrong number of reports");

// Keys sorted at every level, so the hash does not depend on key order.
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;
const sha = (value) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const fixture = cases.map((c, i) => {
  const { report, luma } = output[i];
  const out = { name: c.name, options: c.spec };
  if (c.fill) out.fill = c.fill;
  else out.profile = c.profile;
  if (c.qr) out.qr = { payload: c.qr, ...luma };
  if (c.encoded) out.encoded = c.encoded;
  if (c.avatar) out.avatar = true;
  if (c.hash) {
    out.sha256 = sha(report);
    out.count = report.findings.length;
    out.risk = report.risk;
  } else {
    out.report = report;
  }
  return out;
});
const json = JSON.stringify({ about: "Reports of targa-profile (Rust) for the parity test; written by scripts/make-fixture.mjs.", cases: fixture });
writeFileSync(join(root, "test", "rust-parity.json.gz"), gzipSync(Buffer.from(json), { level: 9 }));
console.log(`${fixture.length} cases, ${json.length} bytes of JSON`);
