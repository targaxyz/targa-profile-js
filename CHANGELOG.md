# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

## 0.2.0 (2026-12-11)

- JavaScript port of targa-profile 0.2.0 (Rust); `report.toRust()` gives
  exactly the Rust crate's JSON, checked on 5,928 cases.
- Scam wording now comes from
  [targa-wording](https://github.com/targaxyz/targa-wording-js): ten
  categories instead of six (`marketplace`, `impersonation`, `phishing` and
  `extortion` added), weighted signal families and a trained model instead
  of phrase lists, and the name, headline and bio read together.
  `CATEGORIES` has ten entries. Wording findings carry `signal_<family>`
  reasons; their `value` lists the terms that counted.
- Only wording at `medium` or more counts for `categories()` and the risk;
  `low` wording is still reported. The `strong_phrase`, `repeated_wording`
  and `off_platform_contact` reasons are gone. Quoted and warned-against
  wording stays at `low`.
- Payment details from
  [targa-payments](https://github.com/targaxyz/targa-payments-js) in every
  text field (kind `contact`, `payment_*` labels). A contact that is also a
  payment detail is reported once, as the payment detail. Payment details
  are never checked as look-alikes. New option `payments` (default true).
- Risk: payment details never raise the risk on their own; a request for a
  recovery phrase, gift-card codes or bank details makes wording at
  `medium` a `high` risk.
- The wording rule files, the build script, the Unicode table and the JSON
  reader are removed; the package now depends on targa-wording and
  targa-payments.

## 0.1.0 (2026-12-11)

- JavaScript port of targa-profile 0.1.2 (Rust): `scanProfile(profile,
  options)` returns a `ProfileReport` with every finding (a `targa-finding`
  object with its field and a span in that field) and a risk (`none`, `low`,
  `medium`, `high`) by the same rule. `report.toRust()` gives exactly the
  Rust crate's JSON, checked on 5,049 profiles.
- Contacts and links in every text field, also once disguises are undone
  (`found_after_unmasking`); a contact in the display name or username is
  raised and gets `contact_in_name`.
- Disguised text (targa-unmask) and look-alikes of a protected list
  (targa-lookalike) for names, usernames, handles, emails and link hosts.
- Scam wording in six categories and five languages, from the Rust crate's
  rule files, bundled as a module and checked by `scripts/build-data.mjs`.
- `targa-profile/qr`: an async `scanProfile` that also reads QR codes in the
  avatar through targa-qr (an optional peer dependency), and `scanAvatar`.
  The core entry point never loads it.
- Profiles as plain objects or JSON, with the key names the Rust crate reads
  (`display_name`, `name`, `screen_name`, `about`, `urls` and the others).
- Fields cut to the Rust limits in UTF-8 bytes; pathological inputs tested.
- The four corpora of targa-testdata replayed with the Rust rates.
