// Compiled in CI (tsc --noEmit) to check the published types.
import {
  CATEGORIES,
  FIELDS,
  MAX_BIO,
  Protected,
  RISKS,
  fieldText,
  readProfile,
  resolveOptions,
  riskRank,
  scanProfile,
  type Category,
  type Confidence,
  type Field,
  type Finding,
  type ProfileOptions,
  type ProfileReport,
  type Risk,
  type RustReport,
} from "targa-profile";
import { scanAvatar, scanProfile as scanWithAvatar, type QrProfileOptions } from "targa-profile/qr";

const options: ProfileOptions = {
  allow: { phones: ["+1 800 555 0199"], domains: ["example.com"] },
  protected: new Protected(["Example Support", "example.com"]),
  minConfidence: "medium",
};
const report: ProfileReport = scanProfile({ displayName: "Mia", bio: "free usdt", links: ["https://t.me/mia_demo"] }, options);
const risk: Risk = report.risk;
const findings: Finding[] = report.findings;
const top: Confidence | null = report.maxConfidence();
const kinds: Category[] = report.categories();
const groups: Record<string, Finding[]> = report.byField();
const rust: RustReport = report.toRust();
const fromJson: ProfileReport = scanProfile('{"name": "Mia", "about": "free usdt"}', { protected: ["binance"] });
const text: string | null = fieldText({ bio: "hello" }, "bio");
const name: string | null = readProfile({ screen_name: "mia" }).username;
const fields: readonly Field[] = FIELDS;
const all: readonly Category[] = CATEGORIES;
const pay: boolean = resolveOptions({ payments: false }).payments;
const levels: readonly Risk[] = RISKS;
const rank: number = riskRank("high") + MAX_BIO;
const qrOptions: QrProfileOptions = { qr: true, qrOptions: { timeBudget: 100 } };
const later: Promise<ProfileReport> = scanWithAvatar({ avatar: new Uint8Array(4) }, qrOptions);
const alone = scanAvatar({ width: 1, height: 1, pixels: new Uint8Array(1) });
export { risk, findings, top, kinds, groups, rust, fromJson, text, name, fields, all, levels, rank, later, alone };
