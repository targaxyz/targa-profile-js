import type { Confidence, Finding } from "targa-finding";
import type { AllowList } from "targa-contacts";
import type { Protected } from "targa-lookalike";

export type { Confidence, Finding, Kind, Reason, RustFinding, Span } from "targa-finding";
export type { AllowList } from "targa-contacts";
export { Protected } from "targa-lookalike";

/** A wording category of targa-wording: a wording finding's `label`, and its reason code `wording_<category>`. */
export type { Category } from "targa-wording";
import type { Category } from "targa-wording";

/** A field a finding can be in: a finding's `field`. */
export type Field = "display_name" | "username" | "headline" | "bio" | "links" | "avatar";

/**
 * How much a profile looks like spam, a scam or abuse, worked out from its
 * findings by a fixed rule. A ranking aid for review queues, not a verdict.
 */
export type Risk = "none" | "low" | "medium" | "high";

/** The wording categories, in their order. */
export declare const CATEGORIES: readonly Category[];
/** The fields a finding can be in, in the order findings are reported. */
export declare const FIELDS: readonly Field[];
/** Every risk, lowest first. */
export declare const RISKS: readonly Risk[];

/** The longest display name read, in UTF-8 bytes; the rest is not checked. 512. */
export declare const MAX_DISPLAY_NAME: number;
/** The longest username read, in UTF-8 bytes. 256. */
export declare const MAX_USERNAME: number;
/** The longest headline read, in UTF-8 bytes. 1024. */
export declare const MAX_HEADLINE: number;
/** The longest bio read, in UTF-8 bytes. 8192. */
export declare const MAX_BIO: number;
/** The most of the links read, in UTF-8 bytes of the links joined by line breaks. 8192. */
export declare const MAX_LINKS: number;

/** 0 for "none" up to 3 for "high"; -1 for anything else. */
export declare function riskRank(risk: Risk | string): number;

/** An avatar for "targa-profile/qr": an image file's bytes, or grey pixels (one byte a pixel, row by row). */
export type Avatar = Uint8Array | ArrayBuffer | { width: number; height: number; pixels: Uint8Array | Uint8ClampedArray | ArrayLike<number> };

/**
 * A user profile, from any platform. Every part is optional, and null is the
 * same as missing. Each field may also be given under the name the Rust crate
 * uses in JSON (`display_name`) or under the names most apps use: `name`,
 * `full_name`, `fullName`; `handle`, `screen_name`, `screenName`, `login`,
 * `user_name`; `title`, `tagline`, `status`; `about`, `description`,
 * `summary`, `about_me`; `urls`, `websites`, `website_urls`. Unknown keys are
 * ignored.
 */
export interface Profile {
  /** The name shown to other people. */
  displayName?: string | null;
  /** The handle, with or without "@". */
  username?: string | null;
  /** A one-line title: job title, tagline, status. */
  headline?: string | null;
  /** The free text about the person. */
  bio?: string | null;
  /** Links the person lists, one per entry. */
  links?: readonly string[] | null;
  /** The profile picture. Read only by scanProfile from "targa-profile/qr". */
  avatar?: Avatar | string | null;
  [key: string]: unknown;
}

/** A profile in the package's own form, as readProfile returns it. */
export interface ReadProfile {
  displayName: string | null;
  username: string | null;
  headline: string | null;
  bio: string | null;
  links: string[];
  avatar: unknown;
}

/** What to check and what to leave alone. Every field is optional. */
export interface ProfileOptions {
  /** The platform's own phones, emails, handles and domains, never reported: they apply to contacts, links and look-alikes. */
  allow?: AllowList;
  /**
   * Names, usernames and domains to protect; look-alikes of them are
   * reported. A Protected list from targa-lookalike, or the names alone.
   * Default none: the look-alike check is off.
   */
  protected?: Protected | Iterable<string> | null;
  /** Report disguised text. Default true. */
  disguise?: boolean;
  /** Report contacts. Default true. A contact in the name or a QR code still counts for the risk when off. */
  contacts?: boolean;
  /** Report links. Default true, and counted like contacts when off. */
  links?: boolean;
  /** Report scam wording (targa-wording, over the name, headline and bio read together). Default true. */
  wording?: boolean;
  /** Report payment details (targa-payments): wallets, payment handles, bank and card details, gift-card codes, recovery phrases. Default true. */
  payments?: boolean;
  /** Leave out findings below this confidence. Default "low", which reports everything. The risk is worked out from the findings kept. */
  minConfidence?: Confidence;
}

/** The options with the defaults filled in. */
export interface ResolvedOptions {
  allow: { phones: string[]; emails: string[]; handles: string[]; domains: string[] };
  protected: Protected | null;
  disguise: boolean;
  contacts: boolean;
  links: boolean;
  wording: boolean;
  payments: boolean;
  minConfidence: Confidence;
}

/** The report exactly as the Rust crate serializes it. */
export interface RustReport {
  findings: import("targa-finding").RustFinding[];
  risk: Risk;
  avatar_error?: string;
}

/** What scanProfile found. */
export declare class ProfileReport {
  constructor(findings?: Finding[], risk?: Risk, avatarError?: string | null);
  /**
   * Every finding, by field in the order of FIELDS, then by position. Each
   * has `field` set; its `span` is relative to that field's text
   * (fieldText). Findings in the avatar have no span.
   */
  findings: Finding[];
  /** The overall level, from the findings above. */
  risk: Risk;
  /** Why the avatar could not be scanned (not an image, over a limit); null when it was scanned or not given. */
  avatarError: string | null;
  /** The highest confidence among the findings, null when there are none. */
  maxConfidence(): Confidence | null;
  /** The findings grouped by field, fields in alphabetical order. */
  byField(): Record<string, Finding[]>;
  /** The wording categories found at medium or high, each once, in the order of CATEGORIES. Low wording (a few words, or wording that is quoted or warned against) does not count. */
  categories(): Category[];
  /** The report exactly as the Rust crate serializes it: spans in UTF-8 bytes. */
  toRust(): RustReport;
}

/**
 * Checks a profile: every finding, each with its field and its place in that
 * field, and the overall risk. Each field is cut to its limit before it is
 * read. The avatar is not read here: use scanProfile from "targa-profile/qr".
 * Throws a TypeError for a malformed profile or option.
 */
export declare function scanProfile(profile: Profile | string, options?: ProfileOptions): ProfileReport;

/** A profile in the package's own form, from an object or a JSON string with any of the accepted key names. Throws a TypeError for a value of the wrong type or two keys for one field. */
export declare function readProfile(profile: Profile | string): ReadProfile;

/** The text a finding's span in `field` refers to: the field, or for "links" the links joined by "\n". null for an empty field, "avatar" and unknown names. */
export declare function fieldText(profile: Profile | string, field: Field | string): string | null;

/** The options with the defaults filled in; throws a TypeError for a malformed option. */
export declare function resolveOptions(options?: ProfileOptions): ResolvedOptions;
