// scripts/approver/config.ts
// Configuration and local state of the approver (the non-AI Telegram bot handler and `pnpm content send`).
// Configuration comes ONLY from environment variables, never from argv or files in the repository:
//   MUSTIP_APPROVER_BOT_TOKEN       the approver bot's token (or MUSTIP_APPROVER_BOT_TOKEN_FILE: a path to a file holding it)
//   MUSTIP_APPROVER_ALLOW           the owner's numeric Telegram id (exactly one id)
//   MUSTIP_APPROVER_KEY             path to the Ed25519 private key (PKCS#8 PEM) that signs decisions
//   MUSTIP_APPROVER_ALIAS           the alias of the attorney who signs (featuredN, e.g. featured2): REQUIRED with the
//                                   key; the bot and the CLI refuse to sign for a file whose reviewedBy is someone else
//   MUSTIP_APPROVER_STATE           folder for offset.json and pending.json (default %LOCALAPPDATA%\mustip-approver
//                                   on Windows, ~/.mustip-approver elsewhere). `content:send` and `approver:run`
//                                   must use the SAME folder (run both as the approver account in a separated setup)
//   MUSTIP_TELEGRAM_BASE            TEST ONLY: base URL of a fake Bot API; honoured only when NODE_ENV is exactly
//                                   "test" (never in production), and always announced (baseOverrideNote)
// pending.json entries carry a MAC (HMAC-SHA256, key derived from the bot token): the bot refuses an entry
// written by anything that does not hold the token.
// SECRETS: the token and the private key are never printed, logged or put into an error message.
// Error messages name the variable, never its value. File permissions of the key cannot be checked
// on Windows: keep the key file readable only by the account that runs the approver (see the runbook).
// HONEST LIMIT: a process running as the same OS user can read the key file. The signature is a
// boundary only when the approver runs under another account or device; the attorney's checklist in
// the review pack stays the legal control (Patent Attorney Act art. 8-5).
import { createHmac, createPrivateKey, createPublicKey, randomBytes, timingSafeEqual, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fingerprint } from "../../lib/content/sign.ts";
import { findEntry } from "../../lib/content/load.ts";
import type { Lang } from "../../lib/content/schema.ts";

export type Env = Record<string, string | undefined>;

export const TELEGRAM_API = "https://api.telegram.org";

/**
 * The Bot API base URL. MUSTIP_TELEGRAM_BASE is honoured only when NODE_ENV is exactly "test" (PW_UNIT
 * alone is not enough: an AI session's shell may well have it set) and never with VERCEL.
 */
export function telegramBase(env: Env = process.env): string {
  const o = (env.MUSTIP_TELEGRAM_BASE ?? "").trim();
  return env.NODE_ENV === "test" && !env.VERCEL && o ? o.replace(/\/+$/, "") : TELEGRAM_API;
}

/** A warning naming the host when the Bot API base is overridden (approver:run and send print it), else null. */
export function baseOverrideNote(env: Env = process.env): string | null {
  const b = telegramBase(env);
  if (b === TELEGRAM_API) return null;
  let host = b;
  try { host = new URL(b).host; } catch { /* shown as given */ }
  return `주의: 텔레그램 API 주소가 MUSTIP_TELEGRAM_BASE(시험 전용)로 바뀌었습니다: ${host} (Bot API base overridden for tests: ${host})`;
}

/** MUSTIP_APPROVER_ALIAS: the signing attorney's alias (featuredN). Required whenever a key signs. */
export function readApproverAlias(env: Env = process.env): string {
  const v = (env.MUSTIP_APPROVER_ALIAS ?? "").trim();
  if (!/^featured[1-9]\d*$/.test(v)) {
    throw new Error("MUSTIP_APPROVER_ALIAS에 서명하는 변리사의 별칭(예: featured2)을 설정하세요. 이 별칭과 원고의 검수 변리사(reviewedBy)가 같을 때만 서명합니다 (set MUSTIP_APPROVER_ALIAS, e.g. featured2)");
  }
  return v;
}

/** <digits>:<letters, digits, _ and -> (the Bot API token shape); anything else could change the URL path. */
const TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;

/** The bot token from MUSTIP_APPROVER_BOT_TOKEN or the file named by MUSTIP_APPROVER_BOT_TOKEN_FILE. Errors never contain it. */
export function readBotToken(env: Env = process.env): string {
  let t = env.MUSTIP_APPROVER_BOT_TOKEN;
  let from = "MUSTIP_APPROVER_BOT_TOKEN";
  if (!t && env.MUSTIP_APPROVER_BOT_TOKEN_FILE) {
    from = "MUSTIP_APPROVER_BOT_TOKEN_FILE";
    try { t = readFileSync(env.MUSTIP_APPROVER_BOT_TOKEN_FILE, "utf8"); } catch {
      throw new Error("MUSTIP_APPROVER_BOT_TOKEN_FILE 파일을 읽을 수 없습니다 (the token file is not readable)");
    }
  }
  if (!t) throw new Error("승인 봇 토큰이 설정되지 않았습니다: MUSTIP_APPROVER_BOT_TOKEN 또는 MUSTIP_APPROVER_BOT_TOKEN_FILE 환경 변수를 설정하세요 (no bot token)");
  t = t.trim();
  if (!TOKEN_RE.test(t)) throw new Error(`${from}의 값이 봇 토큰 형식이 아닙니다 (the value is not shown) (MUSTIP_APPROVER_BOT_TOKEN format)`);
  return t;
}

/** The owner's Telegram id: one canonical positive integer written in digits (no sign, no leading zero). */
export function readAllowId(env: Env = process.env): string {
  const v = (env.MUSTIP_APPROVER_ALLOW ?? "").trim();
  if (!/^[1-9]\d{0,18}$/.test(v)) {
    throw new Error("MUSTIP_APPROVER_ALLOW에 변리사님의 텔레그램 숫자 ID 하나를 설정하세요 (one numeric Telegram id, digits only, no leading zero)");
  }
  return v;
}

/** The approver's state folder (offset.json, pending.json, and by default the private key). */
export function approverStateDir(env: Env = process.env): string {
  const o = (env.MUSTIP_APPROVER_STATE ?? "").trim();
  if (o) return path.resolve(o);
  if (process.platform === "win32" && env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, "mustip-approver");
  return path.join(homedir(), ".mustip-approver");
}

export type Signer = {
  key: KeyObject;
  publicKeyPem: string;
  /** sha256 of the raw public key (public information, what APPROVER_KEY_FPR pins). */
  fingerprint: string;
  /** content/approver.pub: "ok" when it is this key's public half, "absent" when the file does not exist. */
  repoKey: "ok" | "absent";
  /** MUSTIP_APPROVER_ALIAS: the only reviewer this signer signs for. */
  alias: string;
};

/**
 * The signing key from MUSTIP_APPROVER_KEY, or null when the variable is not set. Throws (without the
 * key's content) when MUSTIP_APPROVER_ALIAS is missing, the file cannot be read, is not an Ed25519
 * private key, or does not belong to <root>/approver.pub (signatures would never verify).
 */
export function loadSigner(env: Env = process.env, root?: string): Signer | null {
  const p = (env.MUSTIP_APPROVER_KEY ?? "").trim();
  if (!p) return null;
  const alias = readApproverAlias(env);
  let key: KeyObject;
  try {
    key = createPrivateKey(readFileSync(p, "utf8"));
  } catch {
    throw new Error("MUSTIP_APPROVER_KEY가 가리키는 파일을 읽을 수 없거나 개인키(PEM)가 아닙니다 (the key file is unreadable or not a PEM private key; its content is not shown)");
  }
  if (key.asymmetricKeyType !== "ed25519") throw new Error("MUSTIP_APPROVER_KEY는 Ed25519 개인키여야 합니다 (not an Ed25519 private key)");
  const publicKeyPem = createPublicKey(key).export({ format: "pem", type: "spki" }).toString();
  const fpr = fingerprint(publicKeyPem);
  let repoKey: Signer["repoKey"] = "absent";
  if (root) {
    const found = findEntry(root, "approver.pub");
    if (found && !found.wrongCase) {
      let theirs = "";
      try { theirs = fingerprint(readFileSync(found.path, "utf8")); } catch { theirs = "unreadable"; }
      if (theirs !== fpr) {
        throw new Error(`MUSTIP_APPROVER_KEY의 키가 content/approver.pub와 짝이 아닙니다 (key ${fpr.slice(0, 8)}… is not approver.pub ${theirs.slice(0, 8)}…): 서명이 검증되지 않습니다`);
      }
      repoKey = "ok";
    }
  }
  return { key, publicKeyPem, fingerprint: fpr, repoKey, alias };
}

/** 8 characters of RFC 4648 base32 (40 random bits). */
export function newShortId(): string {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...randomBytes(5)].map((x) => x.toString(2).padStart(8, "0")).join("");
  let out = "";
  for (let i = 0; i < 40; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

export type Pending = {
  slug: string; lang: Lang; hash: string; packHash: string; messageId: number; createdAt: string;
  /** The message text as sent (the result is appended to it when the buttons are removed). */
  text?: string;
  /** pendingMac(): HMAC over the id and every field above, keyed from the bot token. */
  mac?: string;
  decided?: { action: "approved" | "corrections" | "rejected"; at: string };
};
export type PendingMap = Record<string, Pending>;

/** The MAC key of pending.json entries, derived from the bot token (HMAC-SHA256(token, label)). Never printed. */
export function pendingMacKey(token: string): Buffer {
  return createHmac("sha256", token).update("mustip-approver-pending-v1", "utf8").digest();
}

/** HMAC-SHA256 (hex) over the short id and the entry's fields (not `decided`, which the bot updates). */
export function pendingMac(key: Buffer, id: string, p: Pending): string {
  const fields = [id, p.slug, p.lang, p.hash, p.packHash, String(p.messageId), p.createdAt, p.text ?? ""];
  return createHmac("sha256", key).update(JSON.stringify(fields), "utf8").digest("hex");
}

/** True when the entry carries the MAC this key gives (constant-time compare). */
export function pendingMacOk(key: Buffer, id: string, p: Pending): boolean {
  if (typeof p.mac !== "string" || !/^[0-9a-f]{64}$/.test(p.mac)) return false;
  return timingSafeEqual(Buffer.from(p.mac, "hex"), Buffer.from(pendingMac(key, id, p), "hex"));
}

function writeJsonAtomic(file: string, v: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
}

function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8"));
}

/** <state>/pending.json; a missing file is an empty map. A damaged file throws (decisions are refused, nothing is lost). */
export function readPending(dir: string): PendingMap {
  const v = readJson(path.join(dir, "pending.json"));
  if (v === undefined) return {};
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("pending.json is damaged");
  return v as PendingMap;
}

export function savePending(dir: string, m: PendingMap): void {
  writeJsonAtomic(path.join(dir, "pending.json"), m);
}

/** The next getUpdates offset (0 when nothing was processed yet). */
export function readOffset(dir: string): number {
  try {
    const v = readJson(path.join(dir, "offset.json")) as { offset?: unknown } | undefined;
    return typeof v?.offset === "number" && Number.isSafeInteger(v.offset) && v.offset >= 0 ? v.offset : 0;
  } catch {
    return 0;
  }
}

export function saveOffset(dir: string, offset: number): void {
  writeJsonAtomic(path.join(dir, "offset.json"), { offset });
}

/** Replace every occurrence of each secret with "***" (defence in depth for anything logged or thrown). */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join("***");
  return out;
}
