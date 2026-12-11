// scanProfile with the avatar: QR codes in the profile picture, and the
// contacts and links they carry. The Rust crate's `qr` feature. targa-qr (and
// its WebAssembly decoder) is loaded on the first scan of an avatar, so
// importing this module costs nothing until then.

import { findWith } from "targa-contacts";
import { finding, hasReason, reason } from "targa-finding";
import { findingsWith as linkFindings } from "targa-links";

import { contactOptions, linkOptions, readProfile, resolveOptions, scan } from "./scan.js";

export * from "./index.js";

let qr;

async function loadQr() {
  qr ??= import("targa-qr").catch((error) => {
    qr = undefined;
    throw new Error(`targa-profile/qr needs the package targa-qr: npm install targa-qr (${error.message})`);
  });
  return qr;
}

const isBytes = (v) => v instanceof Uint8Array || v instanceof ArrayBuffer || ArrayBuffer.isView(v);
const isLuma = (v) => v !== null && typeof v === "object" && !isBytes(v) && "width" in v && "height" in v && "pixels" in v;

/**
 * Scans the avatar alone: `{ report }` with targa-qr's report, `{ error }`
 * with the reason the image could not be read, or null when there is no
 * avatar to scan. The avatar is an image file's bytes (Uint8Array,
 * ArrayBuffer) or grey pixels `{ width, height, pixels }`; anything else,
 * such as a URL string from an app's JSON, is not read.
 */
export async function scanAvatar(avatar, qrOptions) {
  if (!isBytes(avatar) && !isLuma(avatar)) return null;
  const { scanLuma, scanWith, QrError } = await loadQr();
  try {
    const report = isLuma(avatar)
      ? await scanLuma(avatar.width, avatar.height, avatar.pixels, qrOptions)
      : await scanWith(avatar, qrOptions);
    return { report };
  } catch (error) {
    if (error instanceof QrError || (error && error.name === "QrError")) return { error: error.message };
    throw error;
  }
}

/**
 * Checks a profile, its avatar included: as scanProfile from "targa-profile",
 * plus QR codes in `profile.avatar` (finding kind "qr_code", field "avatar")
 * and the contacts and links they carry (reason "in_qr_code", no span).
 * Options also take `qr` (default true) and `qrOptions` (targa-qr's limits
 * and time budget, 250 ms by default). An avatar that cannot be read sets
 * `report.avatarError` and gives no findings.
 */
export async function scanProfile(profile, options) {
  const p = readProfile(profile);
  resolveOptions(options); // malformed options fail before the avatar is read
  const o = options ?? {};
  if (o.qr !== undefined && o.qr !== null && typeof o.qr !== "boolean") throw new TypeError("qr must be true or false");
  const scanned = o.qr === false ? null : await scanAvatar(p.avatar, o.qrOptions);
  return scan(p, options, (found, resolved) => {
    if (!scanned) return null;
    if (scanned.error !== undefined) return scanned.error;
    const contacts = contactOptions(resolved);
    const links = linkOptions(resolved);
    const { codes, findings } = scanned.report;
    for (let i = 0; i < Math.min(codes.length, findings.length); i++) {
      const f = findings[i];
      found.findings.push(finding(f.kind, f.label, f.value, { span: f.span ?? null, field: "avatar", confidence: f.confidence, reasons: f.reasons }));
      const payload = codes[i].text;
      for (const carried of [...findWith(payload, contacts), ...linkFindings(payload, links)]) {
        const g = finding(carried.kind, carried.label, carried.value, {
          field: "avatar",
          confidence: carried.confidence,
          reasons: carried.reasons,
        });
        if (!hasReason(g, "in_qr_code")) g.reasons.push(reason("in_qr_code", "Found in a QR code in the profile picture."));
        found.findings.push(g);
      }
    }
    return null;
  });
}
