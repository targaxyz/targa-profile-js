// Shared by the tests: the Rust parity fixture and how to replay its cases.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const here = new URL(".", import.meta.url);

/** A corpus under test/data/. */
export const corpus = (name) => JSON.parse(readFileSync(new URL(`data/${name}`, here), "utf8"));

/** The cases and Rust reports written by scripts/make-fixture.mjs. */
export const fixture = () => JSON.parse(gunzipSync(readFileSync(new URL("rust-parity.json.gz", here))).toString("utf8")).cases;

/** `piece` repeated to `size` UTF-8 bytes and a little more, as the Rust pathological test does. */
export function fill(piece, size) {
  return piece.repeat(Math.floor(size / new TextEncoder().encode(piece).length) + 1);
}

/** The profile of a fixture case. */
export function caseProfile(c) {
  if (!c.fill) return c.profile;
  const big = fill(c.fill.piece, c.fill.size);
  return { displayName: big, username: big, headline: big, bio: big, links: Array(c.fill.links).fill(big) };
}

/** The options of a fixture case (written as the Rust dump reads them). */
export function caseOptions(spec) {
  return {
    allow: spec.allow,
    protected: spec.protected,
    disguise: spec.disguise,
    contacts: spec.contacts,
    links: spec.links,
    wording: spec.wording,
    payments: spec.payments,
    minConfidence: spec.min_confidence,
    qr: spec.qr,
  };
}

/** The avatar of a fixture case: grey pixels from the rows Rust drew, or the bytes it was given. */
export function caseAvatar(c) {
  if (c.qr) {
    const pixels = new Uint8Array(c.qr.width * c.qr.height);
    let i = 0;
    for (const row of c.qr.rows) for (const ch of row) pixels[i++] = ch === "." ? 255 : 0;
    return { width: c.qr.width, height: c.qr.height, pixels };
  }
  return c.encoded === undefined ? undefined : new TextEncoder().encode(c.encoded);
}

/** A value with the keys of every object sorted, as the fixture hashes reports. */
export const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;
