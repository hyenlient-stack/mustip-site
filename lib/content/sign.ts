// lib/content/sign.ts
// Ed25519 signatures over ledger decisions (server side and scripts only: never import this from a
// client component). Only `node:crypto`, no dependency.
//
// What a signature proves: the event was produced by whoever holds the approver's private key. It is
// a real boundary only when that key is kept away from the AI sessions (another OS account or
// device); a process running as the same user as the key file can read it. It says nothing about
// whether the text is lawful: the attorney's checklist in the review pack is the control (Patent
// Attorney Act art. 8-5), and the ad lint is a tripwire.
//
// Signed strings v2 (UTF-8, fields joined by "\n", a missing optional field is the empty string):
//   approved:  mustip-approval-v2\n<slug>\n<lang>\n<hash>\n<packHash>\n<by>\n<asOf>\n<expires>\n<at>\n<prev>
//   any other: mustip-decision-v2\n<event>\n<slug>\n<lang>\n<hash>\n<packHash>\n<by>\n<asOf>\n<expires>\n<at>\n<prev>
// <prev> is the sha256 (hex) of the exact previous SIGNED line of the same ledger file ("" for the first);
// lib/content/ledger.ts appendSignedEvent fills it in and parseLedger checks the chain (Wave D: a copied,
// moved, deleted or edited signed line breaks it). Only v2 verifies: a v1 line (no prev) is invalid.
// `note` and `ref` are audit trail only and are not signed. A field that contains a line break could
// shift the lines of the string, so signEvent refuses it and verifyEvent rejects it.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import type { LedgerEvent } from "./ledger.ts";

export const SIG_ALG = "ed25519";

type Signable = Pick<LedgerEvent, "event" | "slug" | "lang" | "hash" | "asOf" | "by" | "at"> &
  Partial<Pick<LedgerEvent, "packHash" | "expires" | "prev">>;

function fields(ev: Signable): string[] {
  return [ev.slug, ev.lang, ev.hash, ev.packHash ?? "", ev.by, ev.asOf, ev.expires ?? "", ev.at, ev.prev ?? ""];
}

function hasLineBreak(ev: Signable): boolean {
  return [ev.event, ...fields(ev)].some((v) => typeof v !== "string" || /[\r\n]/.test(v));
}

/** `prev` must be "" or 64 lowercase hex characters (the chain link). */
const PREV_RE = /^(?:[0-9a-f]{64})?$/;
const hasPrev = (ev: Signable) => typeof ev.prev === "string" && PREV_RE.test(ev.prev);

/** The exact UTF-8 string that is signed for this event (see the header). */
export function signingString(ev: Signable): string {
  const head = ev.event === "approved" ? ["mustip-approval-v2"] : ["mustip-decision-v2", ev.event];
  return [...head, ...fields(ev)].join("\n");
}

/**
 * The event with `sig` (base64) and `sigAlg: "ed25519"`. Throws on a bad key, a field with a line break,
 * or a missing/invalid `prev` (use ledger.ts appendSignedEvent, which computes the chain link).
 */
export function signEvent<T extends Signable>(ev: T, privateKeyPem: string | KeyObject): T & { sig: string; sigAlg: typeof SIG_ALG } {
  if (!hasPrev(ev)) throw new Error("a signed event needs `prev` (\"\" or the sha256 of the previous signed line): use appendSignedEvent");
  if (hasLineBreak(ev)) throw new Error("a signed field contains a line break");
  const key = typeof privateKeyPem === "string" ? createPrivateKey(normalizePem(privateKeyPem)) : privateKeyPem;
  if (key.asymmetricKeyType !== "ed25519") throw new Error("the approver key must be an Ed25519 private key");
  const sig = sign(null, Buffer.from(signingString(ev), "utf8"), key).toString("base64");
  return { ...ev, sig, sigAlg: SIG_ALG };
}

/** An Ed25519 public key from PEM, or null (never throws). */
function publicKey(pem: string): KeyObject | null {
  try {
    const k = createPublicKey(normalizePem(pem));
    return k.asymmetricKeyType === "ed25519" && k.type === "public" ? k : null;
  } catch {
    return null;
  }
}

/** Canonical base64 of exactly 64 bytes (an Ed25519 signature). */
const SIG_RE = /^[A-Za-z0-9+/]{86}==$/;

/**
 * True only for `sigAlg: "ed25519"`, a `prev` field, and a 64-byte CANONICAL base64 signature (the
 * string the bytes re-encode to: the unused trailing bits cannot vary) that verifies over the v2
 * signingString(ev) with this Ed25519 public key. Never throws: anything malformed is false.
 */
export function verifyEvent(ev: Signable & Partial<Pick<LedgerEvent, "sig" | "sigAlg" | "note" | "ref">>, publicKeyPem: string): boolean {
  try {
    if (ev.sigAlg !== SIG_ALG || typeof ev.sig !== "string" || !SIG_RE.test(ev.sig)) return false;
    if (!hasPrev(ev) || hasLineBreak(ev)) return false;
    const key = publicKey(publicKeyPem);
    if (!key) return false;
    const sig = Buffer.from(ev.sig, "base64");
    if (sig.length !== 64 || sig.toString("base64") !== ev.sig) return false;
    return verify(null, Buffer.from(signingString(ev), "utf8"), key, sig);
  } catch {
    return false;
  }
}

/**
 * sha256 (lowercase hex) of the raw 32-byte Ed25519 public key. Line endings and surrounding
 * whitespace of the PEM do not matter. Throws when the PEM is not an Ed25519 public key.
 */
export function fingerprint(publicKeyPem: string): string {
  const key = publicKey(publicKeyPem);
  if (!key) throw new Error("not an Ed25519 public key (PEM)");
  const raw = key.export({ format: "der", type: "spki" }).subarray(-32);
  return createHash("sha256").update(raw).digest("hex");
}

/** A fresh key pair as PEM (SPKI / PKCS#8), for setup and tests. Keep the private key out of the repo and out of logs. */
export function generateKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey: pub, privateKey: priv } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: pub.export({ format: "pem", type: "spki" }).toString(),
    privateKeyPem: priv.export({ format: "pem", type: "pkcs8" }).toString(),
  };
}

/** LF line endings, no indentation, one trailing newline. */
function normalizePem(pem: string): string {
  return pem.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n") + "\n";
}
