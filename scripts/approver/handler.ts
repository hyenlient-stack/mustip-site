// scripts/approver/handler.ts
// Pure decision logic of the approver bot: given one Telegram callback_query and the pending map, what
// happens? Nothing here talks to Telegram, signs or writes; run.ts does that with the decision.
// Review Focus: a callback from anyone but the owner, an unknown or expired button, an old/stale hash,
// a revoked guide, a superseded request or a replayed button must never produce an event.
// What an approval means is the attorney's read of the pack (its checklist is the control under the
// Patent Attorney Act art. 8-5); this code only makes sure the press belongs to the current request.
import { createHash } from "node:crypto";
import { loadAttorneys, loadGlossary, loadGuides, loadLedger, type GuideEntry } from "../../lib/content/load.ts";
import { contentHash } from "../../lib/content/canon.ts";
import { APPROVAL_DAYS, LANGS, addDays, type Lang } from "../../lib/content/schema.ts";
import { integrityProblems, type LedgerEvent } from "../../lib/content/ledger.ts";
import { pendingMacOk, type PendingMap } from "./config.ts";

export type Action = "approved" | "corrections" | "rejected";
const ACTIONS: Record<string, Action> = { a: "approved", c: "corrections", r: "rejected" };
export const LABEL: Record<Action, string> = { approved: "승인", corrections: "수정 요청", rejected: "반려" };

/** A pending button older than this is refused as expired. */
export const PENDING_MAX_DAYS = 30;

export const MSG = {
  unknown: "만료되었거나 알 수 없는 요청입니다",
  replay: "이미 처리되었습니다",
  ledger: "승인 기록(reviews/*.jsonl)에 오류가 있어 처리할 수 없습니다",
  noFile: "이 언어의 원고 파일이 없거나 읽을 수 없습니다",
  stale: "검수 요청 이후 원고가 바뀌었습니다: pnpm content:send로 새로 보내야 합니다",
  superseded: "더 최근의 검수 요청이 있어 이 요청은 무효입니다: 최신 요청의 메시지를 사용하세요",
  noRequest: "이 원고에 대한 검수 요청이 승인 기록에 없습니다",
  revoked: "철회(revoke)된 원고입니다: 새로 검수 요청이 필요합니다",
  reviewer: "이 원고의 검수 변리사(reviewedBy)가 올바르지 않습니다",
  alias: "이 원고의 검수 변리사(reviewedBy)가 승인 봇에 설정된 변리사(MUSTIP_APPROVER_ALIAS)와 다릅니다: 서명하지 않습니다",
  future: "검수 요청 날짜가 오늘보다 늦습니다",
  ref: "검수 요청 기록의 검수 자료 경로(ref)가 review-packs/ 아래의 파일이 아닙니다: pnpm content:send로 다시 보내 주세요",
} as const;

/** A `requested` event's ref must name a file directly under review-packs/ (what content:send and request write). */
export function isPackRef(ref: unknown): boolean {
  return typeof ref === "string" && /^review-packs\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:pdf|html)$/.test(ref);
}

/** What the handler needs from the repository, read NOW (default: the content loaders). */
export type RepoView = {
  entry?: GuideEntry;
  hash?: string;
  events: LedgerEvent[];
  /** Parse errors AND integrity problems (duplicate signature, broken chain: the bot always signs, so the chain counts). */
  errors: string[];
  attorneys: Set<string>;
};

export function repoView(slug: string, lang: Lang): RepoView {
  const entry = loadGuides().entries.find((e) => e.slug === slug && e.lang === lang);
  const ledger = loadLedger(slug, lang);
  return {
    entry,
    hash: entry ? contentHash(entry, loadGlossary().digest) : undefined,
    events: ledger.events,
    errors: [...ledger.errors, ...integrityProblems(ledger, true)],
    attorneys: loadAttorneys().keys,
  };
}

export type DecideContext = {
  /** MUSTIP_APPROVER_ALLOW (readAllowId: canonical digits). */
  allowId: string;
  pending: PendingMap;
  /** KST date used for asOf. */
  today: string;
  /** ISO time used for the event `at`. */
  nowIso: string;
  /** pendingMacKey(token): an entry without a valid MAC was not written by a holder of the token and is refused. */
  macKey: Buffer;
  /** MUSTIP_APPROVER_ALIAS (Signer.alias): the bot signs only for files whose reviewedBy is this alias. */
  alias: string;
  repo?: (slug: string, lang: Lang) => RepoView;
};

export type Decision =
  | { kind: "ignore"; log: string }
  | { kind: "answer"; text: string; log: string; callbackId: string }
  | {
    kind: "write"; id: string; action: Action; event: LedgerEvent; callbackId: string;
    answer: string; editText: string; receipt: string; chatId: string; messageId: number;
  };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The sender id as canonical digits, or null. A number must be a safe positive integer; a string must already be canonical digits. */
function senderId(v: unknown): string | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
  if (typeof v === "string") return /^[1-9]\d{0,18}$/.test(v) ? v : null;
  return null;
}

/** First 8 hex characters of sha256(String(from.id)): an audit tag that does not put the raw id in the ledger. */
export function senderTag(id: string): string {
  return createHash("sha256").update(String(id), "utf8").digest("hex").slice(0, 8);
}

/** HH:MM in Asia/Seoul. */
export function kstTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** Decide one callback_query (any shape: Telegram data is untrusted input). */
export function decideCallback(cq: unknown, ctx: DecideContext): Decision {
  // (1) the owner only: anyone else gets no reply at all, and the log carries no ids
  if (!isObj(cq) || !isObj(cq.from)) return { kind: "ignore", log: "ignored non-owner callback" };
  const from = senderId(cq.from.id);
  if (from === null || from !== ctx.allowId) return { kind: "ignore", log: "ignored non-owner callback" };
  const callbackId = typeof cq.id === "string" ? cq.id : "";
  if (!callbackId) return { kind: "ignore", log: "ignored callback without an id" };
  const refuse = (text: string, log: string = text): Decision => ({ kind: "answer", text, log, callbackId });

  // (2) the short id
  const m = typeof cq.data === "string" ? /^([acr]):([A-Z2-7]{8})$/.exec(cq.data) : null;
  if (!m) return refuse(MSG.unknown, "unknown callback data");
  const action = ACTIONS[m[1]];
  const id = m[2];
  const p = Object.prototype.hasOwnProperty.call(ctx.pending, id) ? ctx.pending[id] : undefined;
  if (!p || !isObj(p)) return refuse(MSG.unknown, "unknown short id");
  // written by `content:send` with the token (not by another process that can write the state folder)
  if (!pendingMacOk(ctx.macKey, id, p)) return refuse(MSG.unknown, "pending entry without a valid MAC (not written by content:send)");
  const messageId = isObj(cq.message) && typeof cq.message.message_id === "number" ? cq.message.message_id : undefined;
  if (messageId === undefined || messageId !== p.messageId) return refuse(MSG.unknown, "button of another message");
  if (p.decided) return refuse(MSG.replay, "replayed button (pending.json)");
  const age = Date.parse(ctx.nowIso) - Date.parse(p.createdAt);
  if (!Number.isFinite(age) || age > PENDING_MAX_DAYS * 86_400_000 || age < -86_400_000) return refuse(MSG.unknown, "expired pending request");
  if (!(LANGS as readonly string[]).includes(p.lang)) return refuse(MSG.noFile, "pending entry with an unknown language");

  // (3) re-validate against the repository NOW
  const v = (ctx.repo ?? repoView)(p.slug, p.lang);
  if (v.errors.length) return refuse(MSG.ledger, "damaged ledger");
  if (!v.entry || !v.hash) return refuse(MSG.noFile, "file missing or malformed");
  if (v.hash !== p.hash) return refuse(MSG.stale, "stale hash");
  let reqIdx = -1;
  v.events.forEach((e, i) => { if (e.event === "requested") reqIdx = i; });
  const req = v.events[reqIdx];
  if (!req) return refuse(MSG.noRequest, "no request in the ledger");
  if (req.hash !== p.hash || req.packHash !== p.packHash) return refuse(MSG.superseded, "superseded by a newer request");
  if (!isPackRef(req.ref)) return refuse(MSG.ref, "request ref is not a file under review-packs/");
  const after = v.events.slice(reqIdx + 1);
  if (after.some((e) => e.event === "revoked")) return refuse(MSG.revoked, "revoked after the request");
  const decidedAfter = after.filter((e) => e.event === "approved" || e.event === "corrections" || e.event === "rejected");
  if (decidedAfter.some((e) => e.hash === p.hash)) return refuse(MSG.replay, "already decided in the ledger");
  if (decidedAfter.length) return refuse(MSG.superseded, "another text was decided after this request");
  if (req.asOf > ctx.today) return refuse(MSG.future, "request dated after today");
  const reviewer = v.entry.frontmatter.reviewedBy;
  if (!reviewer || !v.attorneys.has(reviewer)) return refuse(MSG.reviewer, "bad reviewedBy");
  if (reviewer !== ctx.alias) return refuse(MSG.alias, "reviewedBy is not MUSTIP_APPROVER_ALIAS");

  // (4) the event (run.ts signs and appends it)
  const event: LedgerEvent = {
    at: ctx.nowIso, event: action, slug: p.slug, lang: p.lang, hash: p.hash, packHash: p.packHash,
    asOf: ctx.today, ...(action === "approved" ? { expires: addDays(ctx.today, APPROVAL_DAYS) } : {}),
    // the raw Telegram id is not written to the git-tracked ledger: only a short sha256 tag of it
    by: reviewer, ref: "telegram", note: `from#${senderTag(from)} message_id=${messageId}`,
  };
  const when = `${ctx.today} ${kstTime(ctx.nowIso)}`;
  const result = action === "approved" ? `승인됨 · ${when} (유효기간 ${event.expires}까지)` : action === "corrections" ? `수정 요청됨 · ${when}` : `반려됨 · ${when}`;
  const receipt = action === "approved"
    ? `기록했습니다: ${p.slug}/${p.lang} 승인 (${event.expires}까지). 사이트에는 다음 배포부터 반영됩니다.`
    : action === "corrections"
      ? `기록했습니다: ${p.slug}/${p.lang} 수정 요청. 고칠 내용을 알려 주시면 원고를 고쳐 새로 검수 요청을 드리겠습니다.`
      : `기록했습니다: ${p.slug}/${p.lang} 반려. 이 원고는 게시되지 않습니다.`;
  return {
    kind: "write", id, action, event, callbackId, chatId: ctx.allowId, messageId,
    answer: `${LABEL[action]}을(를) 기록했습니다`,
    editText: `${p.text ?? `${p.slug}/${p.lang}`}\n\n${result}`,
    receipt,
  };
}
