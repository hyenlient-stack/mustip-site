// pnpm approver:run
// The approver bot: a long-polling loop (getUpdates, timeout 30 s) that turns the owner's button press
// on a review request (sent by `pnpm content send`) into a SIGNED ledger event. It is not an AI and
// runs no model: decisions are handler.ts, signatures lib/content/sign.ts.
//   - Only callbacks from MUSTIP_APPROVER_ALLOW count; anyone else gets no reply at all.
//   - Every press is re-validated against the repository at that moment (handler.ts).
//   - 승인 writes `approved` (by = reviewedBy, asOf = today KST, expires +90 days); 수정 요청 and 반려
//     write `corrections` / `rejected`; all are signed with MUSTIP_APPROVER_KEY (read once at start).
//   - The getUpdates offset is saved after every update; pending.json marks decided buttons.
//   - Errors are logged without the token and the loop continues (backoff 1 s up to 30 s). Ctrl-C stops it.
// "Today" is the real KST date (CONTENT_TODAY is not honoured here, like `pnpm content approve`), so a
// decision cannot be back- or forward-dated through the environment.
// Configuration: environment variables only (scripts/approver/config.ts). The approver changes only
// the ledger: publishing happens at the next deploy, through the gate.
// HONEST LIMIT: the signature is a boundary only if this process and its key run under an account the
// AI sessions cannot read; the attorney's checklist in the pack is the legal control (art. 8-5).
import path from "node:path";
import { appendSignedEvent } from "../../lib/content/ledger.ts";
import { contentRoot } from "../../lib/content/load.ts";
import { signEvent, verifyEvent } from "../../lib/content/sign.ts";
import { todayKST } from "../../lib/content/kst.ts";
import {
  approverStateDir, baseOverrideNote, loadSigner, pendingMacKey, readAllowId, readBotToken, readOffset, readPending, redact, saveOffset, savePending, telegramBase,
  type PendingMap, type Signer,
} from "./config.ts";
import { decideCallback } from "./handler.ts";
import { createTelegramClient, type TelegramClient, type Update } from "./telegram.ts";

export type RunDeps = {
  client: TelegramClient;
  allowId: string;
  stateDir: string;
  signer: Signer;
  /** pendingMacKey(token): pending entries are checked against it. */
  macKey: Buffer;
  /** The content root the ledger is written to (default contentRoot()). */
  root?: string;
  today: () => string;
  nowIso: () => string;
  log: (line: string) => void;
  /** getUpdates long-poll timeout in seconds (default 30). */
  pollTimeout?: number;
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Handle one update. Throws only when the ledger could not be written. */
export async function handleUpdate(u: Update, d: RunDeps): Promise<void> {
  const cq = (u as { callback_query?: unknown }).callback_query;
  if (cq === undefined) return; // plain messages are not processed (nothing is printed)
  let pending: PendingMap = {};
  try { pending = readPending(d.stateDir); } catch (e) { d.log(`pending.json unreadable: ${errText(e)}`); }
  const dec = decideCallback(cq, { allowId: d.allowId, pending, today: d.today(), nowIso: d.nowIso(), macKey: d.macKey, alias: d.signer.alias });
  if (dec.kind === "ignore") { d.log(dec.log); return; }
  const tell = async (what: string, f: () => Promise<unknown>) => {
    try { await f(); } catch (e) { d.log(`${what} failed: ${errText(e)}`); }
  };
  if (dec.kind === "answer") {
    d.log(`refused: ${dec.log}`);
    await tell("answerCallbackQuery", () => d.client.answerCallbackQuery(dec.callbackId, dec.text));
    return;
  }
  // signed into the file's chain (prev = the previous signed line); verified before it is appended
  appendSignedEvent(d.root ?? contentRoot(), dec.event, (ev) => {
    const signed = signEvent(ev, d.signer.key);
    if (!verifyEvent(signed, d.signer.publicKeyPem)) throw new Error("the signature did not verify; nothing was written");
    return signed;
  });
  const cur = (() => { try { return readPending(d.stateDir); } catch { return pending; } })();
  if (cur[dec.id]) cur[dec.id] = { ...cur[dec.id], decided: { action: dec.action, at: dec.event.at } };
  savePending(d.stateDir, cur);
  d.log(`recorded ${dec.action} for ${dec.event.slug}/${dec.event.lang} (signed)`);
  await tell("answerCallbackQuery", () => d.client.answerCallbackQuery(dec.callbackId, dec.answer));
  await tell("editMessageText", () => d.client.editMessageText(dec.chatId, dec.messageId, dec.editText, { inline_keyboard: [] }));
  await tell("sendMessage", () => d.client.sendMessage(dec.chatId, dec.receipt));
}

/** One getUpdates round: handle each update in order and save the offset after each. Returns how many were handled. */
export async function pollOnce(d: RunDeps, o: { isStopping?: () => boolean; onBusy?: (busy: boolean) => void } = {}): Promise<number> {
  const offset = readOffset(d.stateDir);
  const updates = await d.client.getUpdates({ offset, timeout: d.pollTimeout ?? 30, allowed_updates: ["callback_query", "message"] });
  if (!Array.isArray(updates)) throw new Error("getUpdates returned no list");
  let n = 0;
  o.onBusy?.(true);
  try {
    for (const u of [...updates].sort((a, b) => a.update_id - b.update_id)) {
      if (!Number.isSafeInteger(u?.update_id) || u.update_id < offset) continue;
      try { await handleUpdate(u, d); } catch (e) { d.log(`update not processed: ${errText(e)}`); }
      saveOffset(d.stateDir, u.update_id + 1);
      n++;
      if (o.isStopping?.()) break;
    }
  } finally {
    o.onBusy?.(false);
  }
  return n;
}

/** Poll until the signal aborts; errors back off from 1 s to 30 s. */
export async function runLoop(d: RunDeps, signal: AbortSignal, onBusy: (busy: boolean) => void = () => {}): Promise<void> {
  let backoff = 1000;
  while (!signal.aborted) {
    try {
      await pollOnce(d, { isStopping: () => signal.aborted, onBusy });
      backoff = 1000;
    } catch (e) {
      d.log(`poll failed: ${errText(e)} (retrying in ${backoff / 1000} s)`);
      await new Promise<void>((r) => {
        const t = setTimeout(r, backoff);
        signal.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true });
      });
      backoff = Math.min(backoff * 2, 30_000);
    }
  }
}

async function main(): Promise<void> {
  const env = process.env;
  let token = "";
  let deps: RunDeps;
  try {
    token = readBotToken(env);
    const allowId = readAllowId(env);
    if (!(env.MUSTIP_APPROVER_KEY ?? "").trim()) throw new Error("서명 키가 설정되지 않았습니다: MUSTIP_APPROVER_KEY에 개인키 파일 경로를 설정하세요 (pnpm approver:keygen)");
    const root = contentRoot();
    const signer = loadSigner(env, root)!;
    const stateDir = approverStateDir(env);
    if (signer.repoKey === "absent") console.error(`warning: content/approver.pub가 없습니다: 이 키(${signer.fingerprint.slice(0, 8)}…)의 서명은 공개 키가 커밋되고 APPROVER_KEY_FPR이 설정될 때까지 검증되지 않습니다`);
    const log = (line: string) => console.log(`${new Date().toISOString()} ${redact(line, [token])}`);
    deps = {
      client: createTelegramClient({ token, baseUrl: telegramBase(env) }),
      allowId, stateDir, signer, root, log, macKey: pendingMacKey(token),
      today: () => todayKST(new Date()),
      nowIso: () => new Date().toISOString(),
    };
    const note = baseOverrideNote(env);
    if (note) log(note);
    log(`approver started: key ${signer.fingerprint.slice(0, 8)}…, signs for ${signer.alias}, content ${path.relative(process.cwd(), root) || "."}, state folder ${stateDir}. Ctrl-C to stop.`);
  } catch (e) {
    console.error(redact(errText(e), [token]));
    process.exit(2);
  }
  const ac = new AbortController();
  let busy = false;
  process.on("SIGINT", () => {
    deps.log("stopping (SIGINT)");
    ac.abort();
    // waiting on getUpdates: nothing is half done, stop now; otherwise the current update finishes first
    if (!busy) process.exit(0);
  });
  try {
    await runLoop(deps, ac.signal, (b) => { busy = b; });
  } catch (e) {
    console.error(`approver stopped: ${redact(errText(e), [token])}`);
    process.exit(1);
  }
  process.exit(0);
}

if (path.basename(process.argv[1] ?? "") === "run.ts") {
  main().catch(() => { console.error("approver stopped: unexpected error"); process.exit(1); });
}
