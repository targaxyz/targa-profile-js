# targa-profile (JavaScript)

[![Tests](https://github.com/targaxyz/targa-profile-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-profile-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Check a user profile for the marks of spam, scams and abuse: contacts parked in the name, disguised text, look-alikes of names you protect, scam wording in five languages and QR codes in the avatar, in JavaScript and TypeScript.

A scam account often says what it is before it sends a single message. The
display name carries a WhatsApp number, the bio promises "guaranteed 30%
weekly profit", the username copies your support team, the avatar is a QR
code that leads to a group chat. This library reads a profile from any
platform (chat app, dating app, job board, marketplace) and returns every
finding with the field it is in, where it sits in that field, how sure it is
and why, plus an overall risk level to sort a review queue by.

It assumes no platform: you map your profile fields to six optional ones.

ES modules, TypeScript types included. Node.js 18+, Deno, Bun and browsers.
The JavaScript port of the Rust crate
[`targa-profile`](https://github.com/targaxyz/targa-profile-rs): the same
wording rule files, tokenizer and rules, and the tests check that both give
the same report, finding for finding, on more than 5,000 profiles.

## Install

```sh
npm install targa-profile
```

It works with pnpm, yarn, Bun and Deno (`npm:targa-profile`). For QR codes in
the avatar, also install [`targa-qr`](https://github.com/targaxyz/targa-qr-js)
(an optional peer dependency) and import from `targa-profile/qr`.

## Example

```js
import { scanProfile } from "targa-profile";

// Any app's JSON: keys such as "name", "screen_name", "about" and "urls" are understood.
const profile = {
  name: "Mike | WhatsApp +1 912 555 0187",
  screen_name: "mike_fx_demo",
  title: "Forex account manager",
  about: "GUARANTEED 30% weekly profit 💰 DM me to earn",
  urls: ["https://t.me/mike_fx_demo"],
};
const report = scanProfile(profile);

report.risk;         // "high"
report.categories(); // ["investment"]

const first = report.findings[0];
first.field;  // "display_name"
first.label;  // "whatsapp"
first.reasons.map((r) => r.code); // ["app_named", "international_prefix", "contact_in_name"]
profile.name.slice(first.span.start, first.span.end); // "WhatsApp +1 912 555 0187"
```

With the avatar:

```js
import { scanProfile } from "targa-profile/qr";

const report = await scanProfile({ displayName: "Mia", avatar: imageBytes }); // a Uint8Array of a PNG, JPEG, GIF or WebP
report.findings.filter((f) => f.field === "avatar"); // the QR code, and the contacts and links it carries
```

## What it checks

`scanProfile(profile, options)` returns a `ProfileReport`: `findings` (each a
[`targa-finding`](https://github.com/targaxyz/targa-finding-js) object, the
result type shared by the Targa tools), `risk`, and `avatarError` when the
avatar could not be read. Every finding has `field` set, and its `span` is a
place in that field's text: `fieldText(profile, field)`, which for `links` is
the links joined by line breaks. `span.start` and `span.end` are string
indices; `span.byteStart` and `span.byteEnd` count UTF-8 bytes as the Rust
crate does. Findings come by field, in the order of the table, then by place.

| Field | Checked for |
|---|---|
| `display_name` | Contacts and links (reason `contact_in_name`, raised confidence), disguised text, look-alike of a protected name, scam wording. |
| `username` | Phone numbers and messenger links in it (`contact_in_name`), disguised text, look-alike of a protected username. A plain @handle is not reported: a username is one. |
| `headline` | Contacts, links, disguised text, scam wording. |
| `bio` | Contacts, links, disguised text, scam wording. |
| `links` | Links (with the app they lead to), look-alike domains. |
| `avatar` | With `targa-profile/qr`: QR codes, and the contacts and links in them (reason `in_qr_code`, no span). |

Handles, emails and link hosts found anywhere are also checked against the
protected list.

Each check comes from a Targa tool:
[targa-contacts](https://github.com/targaxyz/targa-contacts-js) (kind `contact`),
[targa-links](https://github.com/targaxyz/targa-links-js) (`link`),
[targa-unmask](https://github.com/targaxyz/targa-unmask-js) (`disguise`),
[targa-lookalike](https://github.com/targaxyz/targa-lookalike-js) (`lookalike`),
[targa-qr](https://github.com/targaxyz/targa-qr-js) (`qr_code`), and this
package's own wording rules (`wording`). Their labels and reason codes are
documented there. Contacts and links are looked for in the text as written
and again once disguises are undone ("ｗｈａｔｓａｐｐ", "t . me"); one found
only the second way gets the reason `found_after_unmasking` and a span in the
original text.

## Scam wording

A wording finding has `kind: "wording"`, `label` set to the category,
`value` set to the phrase as matched (in plain, unmasked form), a span in the
field, and the reason `wording_<category>` with a plain sentence.

| Category | What it covers |
|---|---|
| `investment` | Guaranteed returns, crypto and forex signals, "account managers", "DM me to earn", invest X get Y, copy trading, cloud mining, fund recovery |
| `romance` | The stock personas (widower, officer or doctor abroad, oil rig, ship), counted only with a request to talk elsewhere |
| `job` | Pay for likes or simple tasks, "earn $X/day from home", recruiters who move you to a messenger, reshipping, upfront fees |
| `giveaway` | Free money or crypto, airdrops, prizes won, send X get 2X |
| `adult` | Escort and explicit-service adverts, in plain words |
| `account_sale` | Selling or buying accounts, followers, likes, logins |

The rules hold 1,369 phrases in English, Spanish, Portuguese, Russian and
Chinese, 110 of them marked strong. Phrases are matched on the unmasked
text, so fancy letters, spaced letters, leetspeak, look-alike letters and
invisible characters do not hide them. They are matched as whole words and
never as a single common word: every phrase has at least two words (or two
Chinese characters). A phrase does not cross a sentence break. Each language
file also holds:

- **negations**: a phrase right after "no", "not", "never", "sin", "não",
  "не", "不" and the like is skipped ("no guaranteed returns");
- **asks**: requests to talk elsewhere ("I rarely come here", "text me on",
  "пиши в телеграм", "加我微信"), which `romance` needs;
- **warnings**: words that warn against scams ("red flags", "sinal de golpe",
  "请远离"). In a field with a warning, phrases get the reason
  `warning_context`; a phrase between quotation marks gets the reason
  `quoted`. Both stay at `low` and do not count for the risk or for
  `categories()`.

## Confidence and risk

A wording phrase starts at `low`. Then, across the whole profile:

| Rule | Confidence | Reason |
|---|---|---|
| The phrase is marked strong ("guaranteed profit", "incall outcall", "稳赚不赔") | `high` | `strong_phrase` |
| Phrases of two or more categories | `high` | `several_categories` |
| A way to reach the person elsewhere: any contact other than a bare @handle, any link, a QR code | at least `medium` | `off_platform_contact` |
| Two phrases of the same category | at least `medium` | `repeated_wording` |

A contact in the display name is `high` (a bare @handle `medium`); in the
username a phone number is raised one level and a messenger `high`. A link
in the display name is raised one level. All carry `contact_in_name`.

`report.risk` is worked out from the findings kept after `minConfidence`, by
this rule, first match wins:

| Risk | When |
|---|---|
| `high` | A wording finding at `high`; a look-alike at `high`; wording together with a `high` contact in the name; wording together with a contact or link from a QR code. |
| `medium` | A wording finding at `medium`; a look-alike at `medium`; a `high` contact in the name; a contact or link from a QR code. |
| `low` | Any other finding: a link, a phone number in the bio, fancy letters, one phrase on its own. |
| `none` | No findings. |

The risk is a ranking aid for a review queue, not a verdict: `high` is where
a person should look first.

Measured on the four corpora of [targa-testdata](https://github.com/targaxyz/targa-testdata)
(under `test/data/`), with the protected list of the corpus test, next to the
Rust crate on the same files:

| Corpus | Profiles | JavaScript | Rust |
|---|---|---|---|
| `innocent_profiles.json` | 287 honest (en, es, pt, ru, zh) | risk `medium` or `high`: 0 | 0 |
| `scam_profiles.json` | 280 scams, 287 expected categories | category found: 95.1%; risk `medium` or `high`: 93.6% | 95.1%; 93.6% |
| `innocent_profiles_2.json` (used once for tuning) | 120 honest, built to be hard | risk `medium` or `high`: 1 (0.8%) | 1 (0.8%) |
| `scam_profiles_2.json` (held out) | 120 scams | category found: 51.7%; risk `medium` or `high`: 37.5% | 51.7%; 37.5% |

The scam profiles of the second pair were never used to tune the rules:
about half is what to expect on scam text the rules were not built around.
`node --test test/corpus.test.js` prints the rates.

## API

| Name | What it is |
|---|---|
| `scanProfile(profile, options?)` | Every finding in the profile and the risk: a `ProfileReport`. Synchronous; the avatar is not read. |
| `scanProfile(profile, options?)` from `targa-profile/qr` | The same, plus the avatar: returns a `Promise<ProfileReport>`. |
| `scanAvatar(avatar, qrOptions?)` from `targa-profile/qr` | targa-qr's report for the avatar alone, `{ error }`, or null when it is not an image. |
| `ProfileReport` | `findings`, `risk`, `avatarError`; `maxConfidence()`, `byField()` (fields in alphabetical order), `categories()` (in the order of `CATEGORIES`), `toRust()` (the Rust crate's JSON). |
| `readProfile(profile)` | The profile in this package's form, from an object or a JSON string with any accepted keys. |
| `fieldText(profile, field)` | The text a span in `field` refers to; null for an empty field and `avatar`. |
| `resolveOptions(options?)` | The options with the defaults filled in. |
| `CATEGORIES`, `FIELDS`, `RISKS` | The wording categories, the fields in report order, the risks lowest first. |
| `riskRank(risk)` | 0 for `none` up to 3 for `high`, to compare risks. |
| `MAX_DISPLAY_NAME`, `MAX_USERNAME`, `MAX_HEADLINE`, `MAX_BIO`, `MAX_LINKS` | The field limits, in UTF-8 bytes. |
| `Protected` | The protected list of targa-lookalike, re-exported. |

**The profile** is a plain object: `displayName`, `username`, `headline`,
`bio`, `links` (a list), and for `targa-profile/qr` `avatar` (a `Uint8Array`
or `ArrayBuffer` of an image file, or grey pixels `{ width, height, pixels }`).
Every part is optional and null is the same as missing. The names the Rust
crate uses in JSON (`display_name`) and the names most apps use are read too:
`name`, `full_name`, `fullName`; `handle`, `screen_name`, `screenName`,
`login`, `user_name`; `title`, `tagline`, `status`; `about`, `description`,
`summary`, `about_me`; `urls`, `websites`, `website_urls`. Unknown keys are
ignored; a value of the wrong type, or two keys for one field, throws a
`TypeError`, as the Rust crate refuses such JSON. An avatar given as a URL
string is not read.

**The options**:

```js
import { Protected, scanProfile } from "targa-profile";

const options = {
  // Your own contacts and domains: never reported, never look-alikes.
  allow: {
    phones: ["+1 800 555 0199"],
    emails: ["help@example.com"],
    handles: ["@example_support"],
    domains: ["example.com"],
  },
  // Names, usernames and domains that scammers copy.
  protected: new Protected(["Example Support", "example_support", "example.com"]),
  minConfidence: "low",
};

const report = scanProfile({ username: "examp1e_support" }, options);
report.findings.some((f) => f.kind === "lookalike"); // true
```

| Option | Default | Meaning |
|---|---|---|
| `allow` | empty | targa-contacts' allow list: `phones`, `emails`, `handles` (also for messenger links and look-alikes), `domains` (also for links). |
| `protected` | none | A `Protected` list from targa-lookalike (its own `allow` and typo settings apply), or the names alone; none turns the look-alike check off. |
| `disguise` | `true` | Report disguised text. |
| `contacts` | `true` | Report contacts. Contacts still count for wording confidence when off. |
| `links` | `true` | Report links; still counted when off. |
| `wording` | `true` | Report scam wording. |
| `minConfidence` | `"low"` | Leave out findings below this. |
| `qr`, `qrOptions` | `true`, defaults | `targa-profile/qr` only: scan the avatar, with targa-qr's limits and time budget (250 ms by default). |

A malformed option throws a `TypeError`.

## Limits

Said plainly:

- **Wording is phrase lists.** A scam written in words not on the list is
  not found: on the held-out corpus about half the scam profiles had no
  phrase the rules know. Emoji between letters, slang that changes monthly
  and text in images are not read.
- **Honest profiles can match.** A financial adviser writing "guaranteed
  returns" without a negation, a dating profile of a widower who works on a
  ship and gives a messenger number. Quotation marks and warning words cover
  people who quote scam phrases; a scammer can add a warning word to hold
  their own phrases at `low` (the contacts and links still count).
- **Negations are near words only**: up to four words before (two Chinese
  characters).
- **Five languages for wording.** English, Spanish, Portuguese, Russian,
  Chinese. Contacts, links, disguises and look-alikes work in any language.
  There is no language detection: every language's phrases are tried on
  every field.
- **Fields are cut.** Display name 512 UTF-8 bytes, username 256, headline
  1,024, bio 8,192, the links 8,192 (joined by line breaks); the rest is not
  read. The cut falls on a character boundary, exactly where the Rust crate
  cuts. Spans stay valid on the full field text.
- **The avatar** is read only through `targa-profile/qr`, only for QR codes,
  and within targa-qr's limits; a file it cannot read gives `avatarError` and
  no findings.
- **A finding is not a verdict.** Use the risk to order a queue; act
  automatically only on what your platform has measured.

Wording is matched without regular expressions, word by word, each word compared with the few phrases that can start
there, and a gap skips at most two words. Every check is linear in the text
it reads and the fields are cut, so a profile takes a bounded time whatever
it holds; `test/pathological.test.js` runs every field at twice its limit
(and far beyond) with inputs chosen to be slow, lone surrogates included.
The core entry point never loads targa-qr, so a bundle of it carries no
image decoder.

## Alternatives

- General text classifiers and moderation services score a message for
  toxicity or spam as a whole. They do not say that the display name carries
  a phone number, which brand a username copies, or where a phrase sits.
- Keyword lists in a moderation bot catch the words as written; fancy
  letters, spaced letters and look-alike letters get past them.
- This package reads the parts of a profile separately, undoes disguises
  first, and explains every finding, so a moderator sees why a profile is at
  the top of the queue.

## Rule files

The wording rules are data under `data/wording/`, the same files as the Rust
crate: `categories.json` (a `detail` sentence and `needs_ask` per category)
and one file per language with `negations`, `asks`, `warnings`, `phrases`
and `strong`. `node scripts/build-data.mjs` reads them with a strict JSON
reader, checks every phrase with the code the package runs, and writes
`src/data.js`; a mistake fails with the file and the phrase. A phrase is
words separated by spaces, compared after unmasking; `word*` matches a stem
of at least four letters, `{n}` any number, `~` up to two words.

## Unicode data

`src/unicode.js` holds the characters Rust's `char::is_alphanumeric` accepts,
from the Unicode Character Database, **Unicode version 17.0.0**, © Unicode,
Inc., used under the Unicode License v3 ([LICENSE-UNICODE](LICENSE-UNICODE)),
so the tokenizer splits words as the Rust crate does on every Node.js
version.

## License

MIT, see [LICENSE](LICENSE). Unicode data under the Unicode License v3, see
[LICENSE-UNICODE](LICENSE-UNICODE).

Built and used by [Targa](https://targa.dev)
