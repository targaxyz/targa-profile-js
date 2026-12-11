// Check a user profile for the marks of spam, scams and abuse: contacts and
// links parked in the name and bio, disguised text, look-alikes of protected
// names and scam wording in five languages. The JavaScript port of the Rust
// crate targa-profile; reports compare with it through `report.toRust()`.
//
// This entry point never loads targa-qr. For QR codes in the avatar, import
// scanProfile from "targa-profile/qr" instead.

import { scan } from "./scan.js";

export {
  CATEGORIES,
  FIELDS,
  MAX_BIO,
  MAX_DISPLAY_NAME,
  MAX_HEADLINE,
  MAX_LINKS,
  MAX_USERNAME,
  ProfileReport,
  RISKS,
  fieldText,
  readProfile,
  resolveOptions,
  riskRank,
} from "./scan.js";
export { Protected } from "targa-lookalike";

/**
 * Checks a profile: every finding, each with its field and its place in that
 * field, and the overall risk. The avatar is not read here (see
 * "targa-profile/qr"). Each field is cut to its limit before it is read, so
 * the time taken is bounded whatever the input.
 */
export function scanProfile(profile, options) {
  return scan(profile, options, null);
}
