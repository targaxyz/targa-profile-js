# Changelog

All notable changes to this package. Versions follow [semantic versioning](https://semver.org).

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
