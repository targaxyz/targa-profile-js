// The checks, field by field, and the profile-wide rules for confidence and
// risk. A port of the Rust crate's src/scan.rs. Internal: the public names
// are exported from index.js (and qr.js).

import { findWith } from "targa-contacts";
import { atLeast, compareConfidence, confidenceRank, finding, hasReason, reason, span as spanOf, toRust } from "targa-finding";
import { appLink, findingsWith as linkFindings } from "targa-links";
import { Protected } from "targa-lookalike";
import { find as findPayments } from "targa-payments";
import { THOROUGH, findingsWith as disguiseFindings, unmaskMapped } from "targa-unmask";
import { CATEGORIES, findFields as wordingFields } from "targa-wording";

import { trim, utf8Length } from "./token.js";

/** The form contacts and links are looked for in a second time. */
const UNMASK_OPTIONS = THOROUGH;

/** The wording categories of targa-wording, as they appear in a wording finding's label and in its reason code `wording_<category>`. */
export { CATEGORIES };

/** The fields a finding can be in, in the order findings are reported. */
export const FIELDS = Object.freeze(["display_name", "username", "headline", "bio", "links", "avatar"]);

/** Every risk, lowest first. */
export const RISKS = Object.freeze(["none", "low", "medium", "high"]);

/** The longest display name read, in UTF-8 bytes; the rest is not checked. */
export const MAX_DISPLAY_NAME = 512;
/** The longest username read, in UTF-8 bytes. */
export const MAX_USERNAME = 256;
/** The longest headline read, in UTF-8 bytes. */
export const MAX_HEADLINE = 1024;
/** The longest bio read, in UTF-8 bytes. */
export const MAX_BIO = 8192;
/** The most of the links read, in UTF-8 bytes of the links joined by line breaks. */
export const MAX_LINKS = 8192;

const KIND_ORDER = { disguise: 0, contact: 1, link: 2, lookalike: 3, qr_code: 4, wording: 5 };

/** 0 for "none" up to 3 for "high"; -1 for anything else. */
export function riskRank(risk) {
  return RISKS.indexOf(risk);
}

// --- the profile -------------------------------------------------------------

// The keys each field is read from: the JavaScript name, the Rust (JSON) name,
// then the names most apps use, as the Rust crate's serde aliases.
const KEYS = {
  displayName: ["displayName", "display_name", "name", "full_name", "fullName"],
  username: ["username", "handle", "screen_name", "screenName", "login", "user_name"],
  headline: ["headline", "title", "tagline", "status"],
  bio: ["bio", "about", "description", "summary", "about_me"],
  links: ["links", "urls", "websites", "website_urls"],
};

const RUST_NAME = { displayName: "display_name", username: "username", headline: "headline", bio: "bio", links: "links" };

/**
 * A profile in the package's own form, from a plain object or a JSON string
 * with any of the key names the Rust crate reads. Unknown keys are ignored,
 * and null is the same as a missing key. Throws a TypeError, as the Rust crate
 * fails to read such JSON, for a value of the wrong type or two keys for one
 * field.
 */
export function readProfile(input) {
  const o = typeof input === "string" ? JSON.parse(input) : input;
  if (o === null || typeof o !== "object" || Array.isArray(o)) throw new TypeError("a profile must be an object");
  const out = { displayName: null, username: null, headline: null, bio: null, links: [], avatar: null };
  for (const [field, keys] of Object.entries(KEYS)) {
    let seen = null;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(o, key) || o[key] === undefined) continue;
      if (seen !== null) throw new TypeError(`duplicate field "${RUST_NAME[field]}": both "${seen}" and "${key}" are given`);
      seen = key;
      const value = o[key];
      if (value === null) continue;
      if (field === "links") {
        if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
          throw new TypeError(`"${key}" must be a list of strings`);
        }
        out.links = value.slice();
      } else {
        if (typeof value !== "string") throw new TypeError(`"${key}" must be a string`);
        out[field] = value;
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(o, "avatar") && o.avatar !== undefined) out.avatar = o.avatar;
  return out;
}

/**
 * The text a finding's span in `field` refers to: the field itself, or for
 * "links" the links joined by line breaks. null for an empty field, "avatar"
 * and unknown names.
 */
export function fieldText(profile, field) {
  const p = readProfile(profile);
  let text = null;
  switch (field) {
    case "display_name":
      text = p.displayName;
      break;
    case "username":
    case "headline":
    case "bio":
      text = p[field];
      break;
    case "links":
      text = p.links.length ? p.links.join("\n") : null;
      break;
    default:
      text = null;
  }
  return text ? text : null;
}

// --- the options -------------------------------------------------------------

function list(value, name) {
  if (value === undefined || value === null) return [];
  if (typeof value === "string" || typeof value[Symbol.iterator] !== "function") {
    throw new TypeError(`${name} must be a list of strings`);
  }
  const out = [...value];
  if (!out.every((v) => typeof v === "string")) throw new TypeError(`${name} must hold only strings`);
  return out;
}

function flag(options, key) {
  const value = options[key];
  if (value === undefined || value === null) return true;
  if (typeof value !== "boolean") throw new TypeError(`${key} must be true or false`);
  return value;
}

/** The options with the defaults filled in; throws a TypeError for a malformed option. */
export function resolveOptions(options) {
  const o = options ?? {};
  if (typeof o !== "object") throw new TypeError("options must be an object");
  const allow = o.allow ?? {};
  if (typeof allow !== "object") throw new TypeError("allow must be an object");
  let protectedList = o.protected ?? null;
  if (protectedList !== null && typeof protectedList.checkName !== "function") {
    protectedList = new Protected(list(protectedList, "protected"));
  }
  const minConfidence = o.minConfidence ?? "low";
  if (confidenceRank(minConfidence) < 0) throw new TypeError(`unknown confidence: ${minConfidence}`);
  return {
    allow: {
      phones: list(allow.phones, "allow.phones"),
      emails: list(allow.emails, "allow.emails"),
      handles: list(allow.handles, "allow.handles"),
      domains: list(allow.domains, "allow.domains"),
    },
    protected: protectedList,
    disguise: flag(o, "disguise"),
    contacts: flag(o, "contacts"),
    links: flag(o, "links"),
    wording: flag(o, "wording"),
    payments: flag(o, "payments"),
    minConfidence,
  };
}

// --- helpers -----------------------------------------------------------------

/** The longest prefix of `text` of at most `max` UTF-8 bytes that ends on a character boundary. */
export function cut(text, max) {
  // A UTF-16 unit is at most three UTF-8 bytes.
  if (text.length * 3 <= max) return text;
  let bytes = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const cp = text.codePointAt(i);
    const len = utf8Length(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp);
    if (bytes + len > max) return text.slice(0, i);
    bytes += len;
    i += cp > 0xffff ? 2 : 1;
  }
  return text;
}

/** UTF-8 length of a whole string; lone surrogates count as U+FFFD. */
function byteLength(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    bytes += utf8Length(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return bytes;
}

/** Labels of contact findings that name no app: they do not on their own show a way to talk elsewhere. */
const PLAIN_HANDLE = "handle";

/** Is this a finding of targa-payments? */
export const payment = (f) => f.kind === "contact" && f.label.startsWith("payment_");

const PAYMENT_REQUESTS = new Set(["payment_seed_phrase", "payment_gift_card", "payment_bank_account"]);

/**
 * Payment details that pay a scammer when the wording asks for them: a
 * recovery phrase, gift-card codes, bank or card details. They raise the risk
 * only together with scam wording: alone they are as common in honest
 * profiles (an IBAN for invoices, a warning that quotes a phrase).
 */
const paymentRequest = (f) => PAYMENT_REQUESTS.has(f.label) && atLeast(f.confidence, "medium");

function addReason(f, code, detail) {
  if (!hasReason(f, code)) f.reasons.push(reason(code, detail));
}

const raise = (confidence) => (confidence === "low" ? "medium" : "high");
const maxOf = (a, b) => (compareConfidence(a, b) >= 0 ? a : b);

const sameSpan = (a, b) => (a && b ? a.start === b.start && a.end === b.end : !a && !b);

/** A fresh finding with the fields in the Rust order. */
const rebuild = (f) =>
  finding(f.kind, f.label, f.value, { span: f.span ?? null, field: f.field ?? null, confidence: f.confidence, reasons: f.reasons });

// Runs `find` on the text and on its unmasked form. A finding seen only in the
// unmasked form is placed back on the original text and gets the reason
// `found_after_unmasking`; one seen in both is reported once, from the
// original, with the reasons of both.
function bothWays(text, unmasked, find) {
  const found = find(text).map(rebuild);
  if (unmasked.text === text) return found;
  const original = found.length;
  for (const extra of find(unmasked.text)) {
    if (!extra.span) continue;
    const sp = unmasked.originalSpan(extra.span.start, extra.span.end);
    if (sp.start === sp.end) continue;
    let kept = null;
    for (let i = 0; i < original; i++) {
      const f = found[i];
      if (f.kind === extra.kind && f.span && f.span.start < sp.end && sp.start < f.span.end) {
        kept = f;
        break;
      }
    }
    if (kept) {
      for (const r of extra.reasons) if (!hasReason(kept, r.code)) kept.reasons.push(reason(r.code, r.detail));
    } else {
      const moved = rebuild({ ...extra, span: sp });
      addReason(moved, "found_after_unmasking", "Found once the disguised text around it was read as plain text.");
      found.push(moved);
    }
  }
  // Stable, by (start, end); a finding without a span first, as Rust orders None.
  found.sort((a, b) => {
    if (!a.span || !b.span) return (a.span ? 1 : 0) - (b.span ? 1 : 0);
    return a.span.start - b.span.start || a.span.end - b.span.end;
  });
  return found;
}

const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const stripAt = (s) => {
  let i = 0;
  while (s.charCodeAt(i) === 0x40) i += 1;
  return s.slice(i);
};

/** Is this handle on the allow list (ASCII case and "@" aside)? */
function allowedHandle(options, handle) {
  const h = asciiLower(stripAt(handle));
  return options.allow.handles.some((a) => asciiLower(stripAt(a)) === h);
}

/** Is this a messenger link to a handle on the allow list? */
function allowedAppLink(f, options) {
  if (f.label === "web") return false;
  const handle = appLink(f.value).handleOrCode;
  return handle !== null && handle !== undefined && allowedHandle(options, handle);
}

export function contactOptions(options) {
  return { allow: options.allow };
}

export function linkOptions(options) {
  return { allow: options.allow.domains };
}

// --- the checks --------------------------------------------------------------

// The contacts, payment details, links and disguises of one text field.
function scanField(field, options, out) {
  const text = field.text;
  if (trim(text) === "") return;
  const unmasked = unmaskMapped(text, UNMASK_OPTIONS);
  const found = [];

  if (field.name !== "links") {
    if (options.disguise) for (const f of disguiseFindings(text, UNMASK_OPTIONS)) found.push(rebuild(f));
    const contacts = contactOptions(options);
    let fromContacts = bothWays(text, unmasked, (t) => findWith(t, contacts));
    // A username is a handle by nature.
    if (field.name === "username") fromContacts = fromContacts.filter((f) => f.label !== PLAIN_HANDLE);
    if (options.payments) {
      // A payment detail says more than the contact it may also be (the
      // email of a PayPal account, the phone of a Zelle one).
      const payments = findPayments(text).map(rebuild);
      fromContacts = fromContacts.filter((c) => !payments.some((p) => c.span && p.span && c.span.start < p.span.end && p.span.start < c.span.end));
      found.push(...payments);
    }
    found.push(...fromContacts);
  } else if (options.payments) {
    found.push(...findPayments(text).map(rebuild));
  }
  const links = linkOptions(options);
  const fromLinks = bothWays(text, unmasked, (t) => linkFindings(t, links)).filter((f) => !allowedAppLink(f, options));
  found.push(...fromLinks);

  const inName = field.name === "display_name" || field.name === "username";
  for (const f of found) {
    f.field = field.name;
    if (f.kind === "contact" && inName) {
      if (f.label === PLAIN_HANDLE) f.confidence = maxOf(f.confidence, "medium");
      else if (field.name === "username" && f.label === "phone") f.confidence = raise(f.confidence);
      else f.confidence = "high";
      addReason(f, "contact_in_name", "A way to reach the person elsewhere is written in the name.");
    } else if (f.kind === "link" && field.name === "display_name") {
      f.confidence = raise(f.confidence);
      addReason(f, "contact_in_name", "A link is written in the name.");
    }
  }
  out.findings.push(...found);
}

// Look-alikes of the protected list: the display name, the username, the
// handles and the hosts of links and emails found.
function lookalikes(fields, options, found) {
  const prot = options.protected;
  if (!prot) return;
  const added = [];
  for (const field of fields) {
    const text = trim(field.text);
    if (text === "") continue;
    let hit = null;
    if (field.name === "display_name") hit = prot.checkName(text);
    else if (field.name === "username" && !allowedHandle(options, text)) hit = prot.checkUsername(text);
    if (hit) added.push(rebuild({ ...hit, span: spanOf(field.text, 0, field.text.length), field: field.name }));
  }
  for (const f of found.findings) {
    let hit = null;
    if (f.kind === "link") {
      hit = prot.checkDomain(f.value);
    } else if (f.kind === "contact") {
      if (f.label === "email") {
        const at = f.value.lastIndexOf("@");
        if (at >= 0) hit = prot.checkDomain(f.value.slice(at + 1));
      } else if (f.label !== "phone" && !payment(f) && f.value !== "" && !allowedHandle(options, f.value)) {
        // A wallet or a card is not a name.
        hit = prot.checkUsername(f.value);
      }
    }
    if (hit) added.push(rebuild({ ...hit, span: f.span ?? null, field: f.field ?? null }));
  }
  // One finding per place and protected entry: sorted by (field, span start, value), stable.
  const fieldKey = (f) => (f.field === undefined ? null : f.field);
  const cmpOpt = (a, b, cmp) => (a === null ? (b === null ? 0 : -1) : b === null ? 1 : cmp(a, b));
  added.sort(
    (a, b) =>
      cmpOpt(fieldKey(a), fieldKey(b), cmpUtf8) ||
      cmpOpt(a.span ? a.span.start : null, b.span ? b.span.start : null, (x, y) => x - y) ||
      cmpUtf8(a.value, b.value) ||
      0,
  );
  const kept = [];
  for (const f of added) {
    const last = kept[kept.length - 1];
    if (last && fieldKey(last) === fieldKey(f) && sameSpan(last.span, f.span) && last.value === f.value) continue;
    kept.push(f);
  }
  found.findings.push(...kept);
}

/** Compares strings as Rust does: by UTF-8 bytes, which is by code point. */
function cmpUtf8(a, b) {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.codePointAt(i);
    const y = b.codePointAt(i);
    if (x !== y) return x - y;
    if (x > 0xffff) i += 1;
  }
  return a.length - b.length;
}

// The wording of the name, headline and bio, read together by targa-wording,
// then raised when the profile is built around more than one kind of scam.
function wording(fields, options, found) {
  if (!options.wording) return;
  const parts = fields.filter((f) => f.name === "display_name" || f.name === "headline" || f.name === "bio").map((f) => [f.name, f.text]);
  if (parts.length === 0) return;
  const added = wordingFields(parts).map(rebuild);
  // Wording of two kinds, each at medium or more on its own: the profile is
  // built around a scam.
  const several = added.filter(counts).length >= 2;
  for (const f of added) {
    if (several && counts(f)) {
      f.confidence = "high";
      addReason(f, "several_categories", "The profile uses the wording of more than one kind of scam.");
    }
  }
  found.findings.push(...added);
}

/** A wording finding that counts: at medium or more, so not quoted and not in a warning (targa-wording holds those at low). */
export function counts(f) {
  return f.kind === "wording" && atLeast(f.confidence, "medium");
}

/** The overall level, by the rule in the README. */
function risk(findings) {
  const wordingAt = (level) => findings.some((f) => counts(f) && atLeast(f.confidence, level));
  const lookalikeAt = (level) => findings.some((f) => f.kind === "lookalike" && atLeast(f.confidence, level));
  const nameContact = findings.some((f) => hasReason(f, "contact_in_name") && f.confidence === "high");
  const fromQr = findings.some((f) => hasReason(f, "in_qr_code"));
  const payRequest = findings.some(paymentRequest);
  const anyWording = wordingAt("medium");
  if (wordingAt("high") || lookalikeAt("high") || (nameContact && anyWording) || (fromQr && anyWording) || (payRequest && anyWording)) {
    return "high";
  }
  if (wordingAt("medium") || lookalikeAt("medium") || nameContact || fromQr) return "medium";
  return findings.length === 0 ? "none" : "low";
}

// --- the report --------------------------------------------------------------

/** What scanProfile found: the findings, the risk and, when the avatar could not be read, why. */
export class ProfileReport {
  constructor(findings = [], risk = "none", avatarError = null) {
    /** Every finding, by field in the order of FIELDS, then by position. */
    this.findings = findings;
    /** The overall level: "none", "low", "medium" or "high". */
    this.risk = risk;
    /** Why the avatar could not be scanned, or null. */
    this.avatarError = avatarError;
  }

  /** The highest confidence among the findings, null when there are none. */
  maxConfidence() {
    let best = null;
    for (const f of this.findings) if (best === null || compareConfidence(f.confidence, best) > 0) best = f.confidence;
    return best;
  }

  /** The findings grouped by field, fields in alphabetical order. */
  byField() {
    const groups = new Map();
    for (const f of this.findings) {
      const key = f.field ?? "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    const out = {};
    for (const key of [...groups.keys()].sort(cmpUtf8)) out[key] = groups.get(key);
    return out;
  }

  /** The wording categories found at medium or high, each once, in the order of CATEGORIES. Low wording (a few words, or wording that is quoted or warned against) does not count. */
  categories() {
    return CATEGORIES.filter((c) => this.findings.some((f) => counts(f) && f.label === c));
  }

  /** The report exactly as the Rust crate serializes it: spans in UTF-8 bytes, avatar_error left out when null. */
  toRust() {
    const out = { findings: this.findings.map(toRust), risk: this.risk };
    if (this.avatarError !== null && this.avatarError !== undefined) out.avatar_error = this.avatarError;
    return out;
  }
}

/**
 * The whole scan. `avatar(found)` adds the avatar's findings and returns an
 * error message or null; the core entry point has none, the qr entry point
 * passes the result of its scan.
 */
export function scan(input, options, avatar) {
  const profile = readProfile(input);
  const opts = resolveOptions(options);

  // The links joined by line breaks, read no further than the limit.
  let joined = "";
  let joinedBytes = 0;
  profile.links.forEach((link, i) => {
    if (joinedBytes > MAX_LINKS) return;
    if (i > 0) {
      joined += "\n";
      joinedBytes += 1;
    }
    const part = cut(link, MAX_LINKS + 1);
    joined += part;
    joinedBytes += byteLength(part);
  });
  const textFields = [
    ["display_name", profile.displayName, MAX_DISPLAY_NAME],
    ["username", profile.username, MAX_USERNAME],
    ["headline", profile.headline, MAX_HEADLINE],
    ["bio", profile.bio, MAX_BIO],
    ["links", joined, MAX_LINKS],
  ];
  const fields = textFields.filter(([, text]) => text !== null).map(([name, text, max]) => ({ name, text: cut(text, max) }));

  const found = { findings: [] };
  for (const field of fields) scanField(field, opts, found);
  const avatarError = avatar ? avatar(found, opts) : null;
  lookalikes(fields, opts, found);
  wording(fields, opts, found);

  let findings = found.findings.filter(
    (f) =>
      atLeast(f.confidence, opts.minConfidence) &&
      (payment(f) ? opts.payments : f.kind === "contact" ? opts.contacts : f.kind === "link" ? opts.links : true),
  );
  const order = (f) => {
    const field = FIELDS.indexOf(f.field);
    const category = CATEGORIES.indexOf(f.label);
    return [
      field < 0 ? FIELDS.length : field,
      f.span ? f.span.start : Infinity,
      f.span ? f.span.end : Infinity,
      KIND_ORDER[f.kind],
      category < 0 ? 0 : category,
    ];
  };
  const keyed = findings.map((f) => [order(f), f]);
  keyed.sort(([a], [b]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return 0;
  });
  findings = keyed.map(([, f]) => rebuild(f));
  return new ProfileReport(findings, risk(findings), avatarError);
}
