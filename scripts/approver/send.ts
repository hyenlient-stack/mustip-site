// scripts/approver/send.ts
// `pnpm content:send <slug> [--lang xx]`: the pieces behind the terminal prompt in scripts/content/cli.ts.
// REQUEST AND SEND IN ONE OWNER-RUN STEP (Wave D, red-team C1). It never sends a file made earlier:
//   prepareSend   builds the review pack IN THIS PROCESS from the file's current text (buildPack), takes
//                 packHash = sha256 of THOSE html bytes, renders the PDF from that same html string, writes
//                 both files to review-packs/ and checks what is on disk hashes back to packHash. Nothing
//                 is recorded or sent yet.
//   (cli.ts prints sendSummary; the owner types `yes`)
//   performSend   re-checks the plan (html still hashes to packHash, the file's text unchanged), appends the
//                 `requested` event (by `system`, ref `review-packs/<file>`, that packHash), sends THE PDF
//                 BYTES OF THE PLAN and a message with the full 64-character content hash, the 12-character
//                 code and the buttons 승인 / 수정 요청 / 반려, then records the pending entry with its MAC.
// The callback data is `a:<id>`, `c:<id>`, `r:<id>` with an 8-character random id stored in
// <state>/pending.json; run.ts re-validates everything against the repository when a button is pressed.
// The recipient is only MUSTIP_APPROVER_ALLOW. The token never appears in anything printed or thrown.
// `pnpm content request` still writes local review packs (and the CLI approve flow), but Telegram
// approval does not need it.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contentRoot, loadGlossary, loadGuides, loadLedger } from "../../lib/content/load.ts";
import { approvalCode, contentHash } from "../../lib/content/canon.ts";
import { appendEvent, integrityProblems } from "../../lib/content/ledger.ts";
import type { Lang } from "../../lib/content/schema.ts";
import { approvalWithSignatures, signatureContext, signatureStatus } from "../../lib/content/gate.ts";
import { ledgerUsable } from "../content/cli-lib.ts";
import { buildPack, packDir } from "../content/pack-lib.ts";
import { newShortId, pendingMac, readPending, savePending, type Pending } from "./config.ts";
import { LABEL } from "./handler.ts";
import type { InlineKeyboard, TelegramClient } from "./telegram.ts";

export type SendPlan = {
  slug: string; lang: Lang; title: string; hash: string; packHash: string; code: string; packDate: string;
  /** The pack html exactly as hashed (packHash = sha256 of it). */
  html: string;
  /** The PDF rendered from `html` in prepareSend, sent as is. */
  pdf: Uint8Array;
  /** packHash of the html the PDF was rendered from (set by prepareSend; performSend requires it to equal packHash). */
  pdfFrom: string;
  htmlPath: string; pdfPath: string; fileName: string; ref: string; size: number; chatId: string; text: string; caption: string;
};

export type RenderPdf = (html: string) => Promise<Uint8Array>;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** The real renderer: Chromium (Playwright) prints the given html string to an A4 PDF. */
export const renderPdfWithChromium: RenderPdf = async (html) => {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({ format: "A4", margin: { top: "16mm", bottom: "20mm", left: "14mm", right: "14mm" }, printBackground: true });
  } finally {
    await browser.close();
  }
};

/**
 * Everything `send` will do, or why it refuses. Builds and writes the pack files (html, pdf) but records
 * and sends nothing. Refuses when the current text is already approved and live (a request would
 * withdraw the page), when the ledger is damaged or untrusted, or when the renderer gives no PDF.
 */
export async function prepareSend(
  slug: string, lang: Lang, o: { allowId: string; today: string; renderPdf?: RenderPdf },
): Promise<{ ok: true; plan: SendPlan } | { ok: false; reason: string }> {
  const entry = loadGuides().entries.find((e) => e.slug === slug && e.lang === lang);
  if (!entry) return { ok: false, reason: `${slug}/${lang}.md 파일이 없거나 읽을 수 없습니다` };
  const ledger = loadLedger(slug, lang);
  const bad = ledgerUsable(ledger.errors, integrityProblems(ledger, true));
  if (bad) return { ok: false, reason: bad };
  const hash = contentHash(entry, loadGlossary().digest);
  const live = approvalWithSignatures(ledger.events, hash, o.today, [], entry.frontmatter.reviewedBy ?? "(none)", signatureContext(signatureStatus()));
  if (live.approved) return { ok: false, reason: `${slug}/${lang}의 현재 원고는 이미 승인되어 공개 중입니다: 보내지 않습니다 (검수 요청을 기록하면 다시 승인될 때까지 내려갑니다)` };

  // ONE pack: these html bytes are hashed, written and rendered; nothing made earlier is used
  const pack = buildPack(slug, lang, o.today);
  const html = pack.html;
  const packHash = sha256(html);
  if (packHash !== pack.packHash || pack.hash !== hash) return { ok: false, reason: "검수 자료를 만드는 중 해시가 맞지 않습니다 (internal: pack hash mismatch)" };
  let pdf: Uint8Array;
  try {
    pdf = await (o.renderPdf ?? renderPdfWithChromium)(html);
  } catch (e) {
    return { ok: false, reason: `검수 자료 PDF를 만들 수 없습니다: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!(pdf instanceof Uint8Array) || Buffer.from(pdf.subarray(0, 5)).toString("latin1") !== "%PDF-") return { ok: false, reason: "검수 자료 PDF를 만들 수 없습니다 (the renderer returned no PDF)" };
  if (pdf.length > 45 * 1024 * 1024) return { ok: false, reason: "검수 자료 PDF가 너무 큽니다 (텔레그램 봇 한도)" };

  const dir = packDir();
  mkdirSync(dir, { recursive: true });
  const fileName = `${slug}-${lang}-${o.today}.pdf`;
  const htmlPath = path.join(dir, `${slug}-${lang}-${o.today}.html`);
  const pdfPath = path.join(dir, fileName);
  writeFileSync(htmlPath, html, "utf8");
  writeFileSync(pdfPath, pdf);
  if (sha256(readFileSync(htmlPath, "utf8")) !== packHash) return { ok: false, reason: "검수 자료 파일을 쓴 뒤 다시 읽은 내용이 다릅니다 (the written html does not hash back)" };

  const code = approvalCode(hash);
  const title = entry.frontmatter.title;
  const text = [
    `[검수 요청] ${title}`,
    `가이드: ${slug} · 언어: ${lang}`,
    `확인번호: ${code}`,
    `내용 해시(전체): ${hash}`,
    `검수 자료 작성일: ${o.today} (${fileName}, 자료 해시 ${packHash.slice(0, 12)})`,
    "",
    "PDF 맨 아래의 내용 해시가 위의 64자리와 같은지 확인해 주세요. '승인'을 누르시면 첨부한 검수 자료를 모두 읽고 확인하셨다는 뜻으로 서명되어 기록됩니다. 고칠 곳이 있으면 '수정 요청', 게시하지 않으려면 '반려'를 눌러 주세요.",
  ].join("\n");
  return {
    ok: true,
    plan: {
      slug, lang, title, hash, packHash, code, packDate: o.today, html, pdf, pdfFrom: packHash, htmlPath, pdfPath, fileName,
      ref: `review-packs/${fileName}`, size: pdf.length, chatId: o.allowId, text, caption: `검수 자료: ${title} (${slug}/${lang}, 확인번호 ${code})`,
    },
  };
}

/** The Korean summary printed before the owner types `yes`: recipient, file, message and buttons. */
export function sendSummary(p: SendPlan): string {
  return [
    "다음 내용을 텔레그램으로 보냅니다 (보내기 직전에 검수 요청이 기록됩니다):",
    `  받는 사람: 텔레그램 ID ${p.chatId} (MUSTIP_APPROVER_ALLOW)`,
    `  파일: ${p.fileName} (${p.size.toLocaleString("en-US")} 바이트, 방금 현재 원고로 만든 자료)  설명: ${p.caption}`,
    "  메시지:",
    ...p.text.split("\n").map((l) => `    ${l}`),
    `  버튼: ${LABEL.approved} / ${LABEL.corrections} / ${LABEL.rejected}`,
    "보내려면 yes 를 입력하세요: ",
  ].join("\n");
}

export const keyboard = (id: string): InlineKeyboard => ({
  inline_keyboard: [[
    { text: LABEL.approved, callback_data: `a:${id}` },
    { text: LABEL.corrections, callback_data: `c:${id}` },
    { text: LABEL.rejected, callback_data: `r:${id}` },
  ]],
});

/**
 * Records the `requested` event, sends the plan's PDF, then the message with the buttons, and records the
 * pending entry with its MAC. Throws (before anything is recorded or sent) when the plan's html no longer
 * hashes to its packHash, the PDF was not rendered from it, or the file's text changed since prepareSend.
 */
export async function performSend(
  p: SendPlan, client: TelegramClient, stateDir: string, o: { now?: Date; macKey: Buffer; root?: string },
): Promise<{ id: string; messageId: number }> {
  if (sha256(p.html) !== p.packHash || p.pdfFrom !== p.packHash) throw new Error("검수 자료가 준비된 뒤 바뀌었습니다: 보내지 않습니다 (plan html/pdf do not match packHash)");
  const entry = loadGuides().entries.find((e) => e.slug === p.slug && e.lang === p.lang);
  if (!entry || contentHash(entry, loadGlossary().digest) !== p.hash) throw new Error("검수 자료를 만든 뒤 원고가 바뀌었습니다: 다시 실행하세요 (text changed since prepare)");
  const now = o.now ?? new Date();
  const pending = readPending(stateDir);
  let id = newShortId();
  while (Object.prototype.hasOwnProperty.call(pending, id)) id = newShortId();
  appendEvent(o.root ?? contentRoot(), { at: now.toISOString(), event: "requested", slug: p.slug, lang: p.lang, hash: p.hash, packHash: p.packHash, asOf: p.packDate, by: "system", ref: p.ref });
  await client.sendDocument(p.chatId, { data: p.pdf, fileName: p.fileName, caption: p.caption });
  const msg = await client.sendMessage(p.chatId, p.text, keyboard(id));
  // re-read: the bot may have marked another entry decided meanwhile
  const cur = readPending(stateDir);
  const entryP: Pending = { slug: p.slug, lang: p.lang, hash: p.hash, packHash: p.packHash, messageId: msg.message_id, createdAt: now.toISOString(), text: p.text };
  cur[id] = { ...entryP, mac: pendingMac(o.macKey, id, entryP) };
  savePending(stateDir, cur);
  return { id, messageId: msg.message_id };
}
