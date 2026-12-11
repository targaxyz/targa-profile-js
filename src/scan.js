// The checks, field by field, and the profile-wide rules for confidence and
// risk. A port of the Rust crate's src/scan.rs. Internal: the public names
// are exported from index.js (and qr.js).

import { findWith } from "targa-contacts";
import { atLeast, compareConfidence, confidenceRank, finding, hasReason, reason, span as spanOf, toRust } from "targa-finding";
import { appLink, findingsWith as linkFindings } from "targa-links";
import { findingsWith as disguiseFindings, unmaskMapped } from "targa-unmask";
import { Protected } from "targa-lookalike";

import { ASK, WARNING } from "./rules.js";
import { isAlphanumeric, isWhitespace, tokens, trim, utf8Length } from "./token.js";
import { UNMASK_OPTIONS, getMatcher } from "./wording.js";

/** The wording categories, as they appear in a wording finding's label and in its reason code `wording_<category>`. */
export const CATEGORIES = Object.freeze(["investment", "romance", "job", "giveaway", "adult", "account_sale"]);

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

// The byte ranges of `text` that stand between quotation marks, as string
// indices: “…”, «…», „…“, 「…」, 『…』, ‘…’, and "…" or '…' when the mark opens
// and closes a stretch of words (not an apostrophe inside a word). At most
// 300 UTF-8 bytes each; an unclosed quote quotes nothing.
export function quoted(text) {
  const MAX = 300;
  const out = [];
  // The open quote: its start as a string index and in bytes, and its closing mark.
  let open = null;
  let prev = -1;
  const n = text.length;
  let i = 0;
  let byte = 0;
  while (i < n) {
    const c = text.codePointAt(i);
    const width = c > 0xffff ? 2 : 1;
    const len = utf8Length(c >= 0xd800 && c <= 0xdfff ? 0xfffd : c);
    const next = i + width < n ? text.codePointAt(i + width) : -1;
    const symmetric = c === 0x22 || c === 0x27 || c === 0x2019;
    if (open) {
      const symmetricClose = symmetric && !(prev >= 0 && isWhitespace(prev)) && !(next >= 0 && isAlphanumeric(next));
      if (c === open.close && (!symmetric || symmetricClose)) {
        out.push([open.start, i]);
        open = null;
      } else if (byte - open.byte > MAX) {
        open = null;
      }
    }
    if (!open) {
      let close = -1;
      switch (c) {
        case 0x201c:
          close = 0x201d;
          break;
        case 0x201e:
          close = 0x201c;
          break;
        case 0xab:
          close = 0xbb;
          break;
        case 0x300c:
          close = 0x300d;
          break;
        case 0x300e:
          close = 0x300f;
          break;
        case 0x2018:
          close = 0x2019;
          break;
        case 0x22:
        case 0x27:
          if (!(prev >= 0 && isAlphanumeric(prev)) && next >= 0 && !isWhitespace(next)) close = c;
          break;
        default:
          break;
      }
      // The quote starts after the mark.
      if (close >= 0) open = { start: i + width, byte: byte + len, close };
    }
    prev = c;
    i += width;
    byte += len;
  }
  return out;
}

// --- the checks --------------------------------------------------------------

// The contacts, links, disguises and wording of one text field.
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
    found.push(...fromContacts);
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

  if (options.wording && (field.name === "display_name" || field.name === "headline" || field.name === "bio")) {
    const matcher = getMatcher();
    const plain = unmasked.text;
    const words = tokens(plain);
    const hits = matcher.hits(words);
    const warned = hits.some((h) => h.role === WARNING);
    const quotes = quoted(plain);
    for (const hit of hits) {
      const start = words[hit.first].start;
      const end = words[hit.end - 1].end;
      if (hit.role === ASK) {
        out.asked = true;
      } else if (hit.role !== WARNING) {
        const held = quotes.some(([a, b]) => a <= start && end <= b) ? "quoted" : warned ? "warning_context" : null;
        out.phrases.push({
          field: field.name,
          category: hit.role,
          span: unmasked.originalSpan(start, end),
          value: plain.slice(start, end),
          strong: hit.strong,
          held,
        });
      }
    }
  }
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
      } else if (f.label !== "phone" && f.value !== "" && !allowedHandle(options, f.value)) {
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

/** Does this finding show a way to talk elsewhere? */
function offPlatform(f) {
  if (f.kind === "contact") return f.label !== PLAIN_HANDLE;
  return f.kind === "link" || f.kind === "qr_code";
}

/** Does this finding show a messenger, phone or email (not merely a web page)? */
function messenger(f) {
  if (f.kind === "contact") return f.label !== PLAIN_HANDLE;
  if (f.kind === "link") return f.label !== "web";
  return false;
}

// Turns the wording phrases into findings with the profile-wide rule.
function wording(found) {
  const matcher = getMatcher();
  const asked = found.asked || found.findings.some(messenger);
  found.phrases = found.phrases.filter((p) => asked || !matcher.category(p.category).needsAsk);
  const counts = new Map();
  for (const p of found.phrases) if (p.held === null) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const several = counts.size >= 2;
  const elsewhere = found.findings.some(offPlatform);
  const phrases = found.phrases;
  found.phrases = [];
  for (const phrase of phrases) {
    const category = matcher.category(phrase.category);
    const f = finding("wording", category.name, phrase.value, {
      span: phrase.span,
      field: phrase.field,
      confidence: "low",
      reasons: [reason(`wording_${category.name}`, category.detail)],
    });
    if (phrase.held === "quoted") {
      addReason(f, "quoted", "The phrase stands in quotation marks: it is quoted, not used.");
    } else if (phrase.held !== null) {
      addReason(f, "warning_context", "The text warns against scams, so the phrase is likely quoted, not used.");
    } else {
      if (phrase.strong) {
        f.confidence = "high";
        addReason(f, "strong_phrase", "Honest profiles almost never use this phrase.");
      }
      if (several) {
        f.confidence = "high";
        addReason(f, "several_categories", "The profile uses the wording of more than one kind of scam.");
      }
      if (elsewhere) {
        f.confidence = maxOf(f.confidence, "medium");
        addReason(f, "off_platform_contact", "The profile also gives a way to reach the person elsewhere.");
      }
      if ((counts.get(phrase.category) ?? 0) >= 2) {
        f.confidence = maxOf(f.confidence, "medium");
        addReason(f, "repeated_wording", "The profile uses more than one phrase of this kind.");
      }
    }
    found.findings.push(f);
  }
}

/** A wording finding that counts: not quoted, not in a warning. */
export function counts(f) {
  return f.kind === "wording" && !hasReason(f, "quoted") && !hasReason(f, "warning_context");
}

/** The overall level, by the rule in the README. */
function risk(findings) {
  const wordingAt = (level) => findings.some((f) => counts(f) && atLeast(f.confidence, level));
  const lookalikeAt = (level) => findings.some((f) => f.kind === "lookalike" && atLeast(f.confidence, level));
  const nameContact = findings.some((f) => hasReason(f, "contact_in_name") && f.confidence === "high");
  const fromQr = findings.some((f) => hasReason(f, "in_qr_code"));
  const anyWording = wordingAt("low");
  if (wordingAt("high") || lookalikeAt("high") || (nameContact && anyWording) || (fromQr && anyWording)) return "high";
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

  /** The wording categories found, each once, in the order of CATEGORIES. Quoted and warned phrases do not count. */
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

  const found = { findings: [], phrases: [], asked: false };
  for (const field of fields) scanField(field, opts, found);
  const avatarError = avatar ? avatar(found, opts) : null;
  lookalikes(fields, opts, found);
  wording(found);

  let findings = found.findings.filter(
    (f) =>
      atLeast(f.confidence, opts.minConfidence) &&
      (f.kind === "contact" ? opts.contacts : f.kind === "link" ? opts.links : true),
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
