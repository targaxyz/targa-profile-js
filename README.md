# targa-profile (JavaScript)

[![Tests](https://github.com/targaxyz/targa-profile-js/actions/workflows/test.yml/badge.svg)](https://github.com/targaxyz/targa-profile-js/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Check a user profile for the marks of spam, scams and abuse: contacts parked in the name, disguised text, look-alikes of names you protect, scam wording in five languages, payment details and QR codes in the avatar, in JavaScript and TypeScript.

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
[`targa-profile`](https://github.com/targaxyz/targa-profile-rs), built on the
JavaScript ports of the same Targa tools; the tests check that both give the
same report, finding for finding, on 5,928 cases (the corpora under seven
option sets, the Rust tests' profiles, edge cases, pathological profiles,
QR codes).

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
| `display_name` | Contacts, payment details and links (reason `contact_in_name`, raised confidence), disguised text, look-alike of a protected name, scam wording. |
| `username` | Phone numbers, payment details and messenger links in it (`contact_in_name`), disguised text, look-alike of a protected username. A plain @handle is not reported: a username is one. |
| `headline` | Contacts, payment details, links, disguised text, scam wording. |
| `bio` | Contacts, payment details, links, disguised text, scam wording. |
| `links` | Links (with the app they lead to), payment links, look-alike domains. |
| `avatar` | With `targa-profile/qr`: QR codes, and the contacts and links in them (reason `in_qr_code`, no span). |

Handles, emails and link hosts found anywhere are also checked against the
protected list.

Each check comes from a Targa tool:
[targa-contacts](https://github.com/targaxyz/targa-contacts-js) (kind `contact`),
[targa-links](https://github.com/targaxyz/targa-links-js) (`link`),
[targa-unmask](https://github.com/targaxyz/targa-unmask-js) (`disguise`),
[targa-lookalike](https://github.com/targaxyz/targa-lookalike-js) (`lookalike`),
[targa-qr](https://github.com/targaxyz/targa-qr-js) (`qr_code`),
[targa-wording](https://github.com/targaxyz/targa-wording-js) (`wording`) and
[targa-payments](https://github.com/targaxyz/targa-payments-js) (`contact`
with a `payment_` label: checked crypto addresses, recovery phrases, payment
handles and links, gift-card requests, IBANs, masked card numbers, requests
for bank details). Their labels and reason codes are documented there. When
a contact is also a payment detail (the phone of a Zelle account), only the
payment detail is reported. Contacts and links are looked for in the text as written
and again once disguises are undone ("ｗｈａｔｓａｐｐ", "t . me"); one found
only the second way gets the reason `found_after_unmasking` and a span in the
original text.

## Scam wording

The name, headline and bio are read together by
[targa-wording](https://github.com/targaxyz/targa-wording-js): ten
categories (`investment`, `job`, `romance`, `giveaway`, `marketplace`,
`impersonation`, `phishing`, `adult`, `account_sale`, `extortion`), in
English, Spanish, Portuguese, Russian and Chinese, from weighted signal
families and a small trained model rather than fixed phrases, so a persona
in the headline and a request in the bio make one romance finding. A wording
finding has `kind: "wording"`, `label` set to the category, `value` the
terms that counted, a span in the field where they weigh most, and the
reasons `wording_<category>` and `signal_<family>`. Wording in quotation
marks or in a text that warns against scams carries `quoted` or
`warning_context` and stays at `low`. targa-wording's README describes the
families, scores and thresholds.

## Confidence and risk

A wording finding comes with the confidence targa-wording gives it. Then,
across the whole profile:

| Rule | Confidence | Reason |
|---|---|---|
| Wording of two or more categories, each at `medium` or more | `high` | `several_categories` |

A contact or payment detail in the display name is `high` (a bare @handle
`medium`); in the username a phone number is raised one level and a
messenger `high`. A link in the display name is raised one level. All carry
`contact_in_name`.

`report.risk` is worked out from the findings kept after `minConfidence`, by
this rule, first match wins. "Wording" means a wording finding at `medium`
or more; `low` wording does not count.

| Risk | When |
|---|---|
| `high` | Wording at `high`; a look-alike at `high`; wording together with a `high` contact in the name, a contact or link from a QR code, or a request for a recovery phrase, gift-card codes or bank details. |
| `medium` | Wording at `medium`; a look-alike at `medium`; a `high` contact in the name; a contact or link from a QR code. |
| `low` | Any other finding: a link, a phone number or a wallet in the bio, fancy letters, `low` wording. |
| `none` | No findings. |

The risk is a ranking aid for a review queue, not a verdict: `high` is where
a person should look first.

Measured on the four corpora of [targa-testdata](https://github.com/targaxyz/targa-testdata)
(under `test/data/`), with the protected list of the corpus test, next to the
Rust crate on the same files:

| Corpus | Profiles | JavaScript | Rust |
|---|---|---|---|
| `innocent_profiles.json` | 287 honest (en, es, pt, ru, zh) | risk `medium` or `high`: 0 | 0 |
| `scam_profiles.json` | 280 scams, 287 expected categories | category at `medium` or more: 97.6%; risk `medium` or `high`: 98.2% | 97.6%; 98.2% |
| `innocent_profiles_2.json` | 120 honest, built to be hard | risk `medium` or `high`: 0 | 0 |
| `scam_profiles_2.json` | 120 scams | category at `medium` or more: 95.8%; risk `medium` or `high`: 95.8% | 95.8%; 95.8% |

These files are training data for targa-wording's model, so the figures
show fit, not what to expect on new text. The Rust crate's README gives the
held-out estimate: on 300 scam and 300 honest profiles from a writer whose
work was kept out of training, 81.0% of scam profiles and 0.3% of honest
ones reach risk `medium` or more. `node --test test/corpus.test.js` prints
the rates.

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
| `CATEGORIES`, `FIELDS`, `RISKS` | The wording categories (targa-wording's), the fields in report order, the risks lowest first. |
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
| `contacts` | `true` | Report contacts. A contact in the name or a QR code still counts for the risk when off. |
| `links` | `true` | Report links; still counted when off. |
| `wording` | `true` | Report scam wording. |
| `payments` | `true` | Look for payment details. When off they are not looked for, and a contact that is also one is reported as a contact. |
| `minConfidence` | `"low"` | Leave out findings below this. |
| `qr`, `qrOptions` | `true`, defaults | `targa-profile/qr` only: scan the avatar, with targa-qr's limits and time budget (250 ms by default). |

A malformed option throws a `TypeError`.

## Limits

Said plainly:

- **Wording is word lists with weights.** Scam text in words none of the
  families know is missed. Emoji between letters, slang that changes
  monthly and text in images are not read.
- **Honest profiles can match.** A financial adviser naming a yield and a
  WhatsApp number, a shop paying per shared order. Quotation marks and
  warning words cover people who quote scam wording; a scammer can add a
  warning word to hold their own wording at `low` (contacts, links and
  payment details still count).
- **Five languages for wording.** English, Spanish, Portuguese, Russian,
  Chinese. Contacts, links, payment details, disguises and look-alikes work
  in any language.
- **Payment details are reported, not judged.** A wallet or a PayPal link
  in an honest bio (donations, a shop) is a finding at `high` that keeps the
  risk at `low` on its own, as does a recovery phrase or bank details named
  in a warning; payment details raise the risk only together with wording
  at `medium` or more.
- **Fields are cut.** Display name 512 UTF-8 bytes, username 256, headline
  1,024, bio 8,192, the links 8,192 (joined by line breaks); the rest is not
  read. The cut falls on a character boundary, exactly where the Rust crate
  cuts. Spans stay valid on the full field text.
- **The avatar** is read only through `targa-profile/qr`, only for QR codes,
  and within targa-qr's limits; a file it cannot read gives `avatarError` and
  no findings.
- **A finding is not a verdict.** Use the risk to order a queue; act
  automatically only on what your platform has measured.

No check uses regular expressions. Every check is linear in the text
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

## License

MIT, see [LICENSE](LICENSE).

Built and used by [Targa](https://targa.dev)
