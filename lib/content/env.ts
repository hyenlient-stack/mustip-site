// lib/content/env.ts
// The one production guard of the content system. Test-only switches (CONTENT_DIR, CONTENT_TODAY)
// are ignored whenever this returns true, so a stray variable can never point the real site at the
// fixtures or freeze its clock.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/** The public URL of the real site (lib/site.ts and next-sitemap.config.js use the same value). */
export const PRODUCTION_SITE_URL = "https://www.mustip.co.kr";

/**
 * True on Vercel (VERCEL is set in its builds and functions), under NODE_ENV=production (next build,
 * next start), and when NEXT_PUBLIC_SITE_URL is the production URL. The last one covers the parts of
 * a production build that run outside Next: `prebuild` (content:check) and `postbuild` (next-sitemap,
 * which asks scripts/content/manifest.ts for the published guides) do not get NODE_ENV=production.
 */
export function isProductionRuntime(): boolean {
  if (process.env.VERCEL) return true;
  if (process.env.NODE_ENV === "production") return true;
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "") === PRODUCTION_SITE_URL;
}

/**
 * Must every `approved` ledger event carry a valid Ed25519 signature by the pinned approver key?
 * Always in production (isProductionRuntime; CONTENT_REQUIRE_SIG cannot switch it off there), and
 * locally when CONTENT_REQUIRE_SIG is set to anything except "", "0" or "false" (any case). Local
 * runs and tests otherwise accept unsigned approvals (pass 1 and 2 behaviour).
 */
export function signaturesRequired(): boolean {
  if (isProductionRuntime()) return true;
  const v = (process.env.CONTENT_REQUIRE_SIG ?? "").trim().toLowerCase();
  return v !== "" && v !== "0" && v !== "false";
}

/**
 * APPROVER_KEY_FPR: the approver public key's fingerprint (sha256 hex of the raw 32-byte key, see
 * lib/content/sign.ts fingerprint), pinned OUTSIDE the repository (a Vercel environment variable), so
 * a replaced content/approver.pub in git does not make forged signatures valid. Lowercased; null when
 * unset or not 64 hex characters.
 */
export function pinnedKeyFingerprint(): string | null {
  const v = (process.env.APPROVER_KEY_FPR ?? "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(v) ? v : null;
}

/** Variables that must come from the Vercel project settings only, never from a file in the repository. */
export const PINNED_ENV_KEYS = ["APPROVER_KEY_FPR", "CONTENT_REQUIRE_SIG", "CONTENT_HOLD", "REVOKED_HASHES"] as const;

/**
 * `.env*` files directly in `dir` (the repo root: Next loads them at build time) whose raw text (after a
 * BOM) contains one of PINNED_ENV_KEYS ANYWHERE: comments, look-alike names and odd syntax included
 * (Wave E: dotenv also accepts `KEY: value`, lone CR and other line breaks; matching the bare name covers
 * every variant by construction, at the price of flagging a mere mention). A committed `.env.production`
 * with APPROVER_KEY_FPR would pin the key from inside the repository (where an AI session can write) on
 * any Vercel environment that lacks it. The files are searched for the NAMES only; values are never
 * returned or printed. Never throws.
 */
export function envFileProblems(dir: string = process.cwd()): { file: string; key: string }[] {
  const out: { file: string; key: string }[] = [];
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names.filter((n) => /^\.env/i.test(n)).sort()) {
    let text: string;
    try {
      const full = path.join(dir, name);
      if (!statSync(full).isFile()) continue;
      text = readFileSync(full, "utf8").replace(/^\uFEFF/, "");
    } catch { continue; }
    for (const key of PINNED_ENV_KEYS) if (text.includes(key)) out.push({ file: name, key });
  }
  return out;
}

/**
 * REVOKED_HASHES (Wave E): comma-separated content-hash PREFIXES of at least 12 hex characters (case and
 * spaces ignored), read from the process environment ONLY (set it in the Vercel project settings: a
 * `.env*` file mentioning it fails content:check). A text whose content hash starts with one of them is
 * treated as revoked in EVERY mode, whatever its ledger says: the durable, out-of-repository revocation
 * (a ledger can be truncated by anyone who can write the repository). `invalid` lists entries that
 * are not 12-64 hex characters; they match nothing.
 */
export function revokedHashPrefixes(): { prefixes: string[]; invalid: number } {
  const prefixes: string[] = [];
  let invalid = 0;
  for (const raw of (process.env.REVOKED_HASHES ?? "").split(",")) {
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    if (/^[0-9a-f]{12,64}$/.test(v)) prefixes.push(v);
    else invalid++;
  }
  return { prefixes, invalid };
}
