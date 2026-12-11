import type { Options as QrOptions, Report as QrReport } from "targa-qr";

import type { Avatar, Profile, ProfileOptions, ProfileReport } from "./index.js";

export * from "./index.js";

/** The options of scanProfile with the avatar. */
export interface QrProfileOptions extends ProfileOptions {
  /** Scan the avatar for QR codes. Default true. */
  qr?: boolean;
  /** targa-qr's limits and time budget for the avatar scan (250 ms by default). */
  qrOptions?: QrOptions;
}

/**
 * Checks a profile, its avatar included: everything scanProfile from
 * "targa-profile" reports, plus QR codes in `profile.avatar` (kind "qr_code",
 * field "avatar") and the contacts and links they carry (reason "in_qr_code",
 * no span). An avatar that cannot be read sets `avatarError`. Needs the
 * package targa-qr.
 */
export declare function scanProfile(profile: Profile | string, options?: QrProfileOptions): Promise<ProfileReport>;

/**
 * Scans an avatar alone: `{ report }`, `{ error }` with why the image could
 * not be read, or null when the value is not an image (a URL string, say).
 */
export declare function scanAvatar(avatar: Avatar | unknown, qrOptions?: QrOptions): Promise<{ report: QrReport } | { error: string } | null>;
