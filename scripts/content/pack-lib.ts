// scripts/content/pack-lib.ts
// The review pack an attorney reads, as a pure function (no PDF, no file writes in buildPack).
// The pack shows EVERY field that goes into the content hash (lib/content/canon.ts), the body as the
// site renders it (the shared markdown options), a table of every link target in the body with its
// visible label, the sources, status, dates and translation checks, the advertising checklist and
// the waivers, and prints the full 64-character hash in a footer. The confirmation code the attorney
// types is the first 12 characters of the hash (approvalCode).
// The checklist is the control under the Korean Patent Attorney Act art. 8-5; the lint is a tripwire.
//
// packHash = sha256 of the html string. The html contains `today`, so a pack is matched to its
// request by the packHash the `requested` ledger event recorded; approval never rebuilds the pack.
// Nothing ledger-dependent (gate state, approvals) is rendered, so requesting does not change the pack.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadGuides, loadGlossary, messagesKoPath, type GuideEntry } from "../../lib/content/load.ts";
import { approvalCode, contentHash, shortHash } from "../../lib/content/canon.ts";
import { waivers } from "../../lib/content/rules.ts";
import { markdownOptions } from "../../lib/content/markdown-options.ts";
import { renderText } from "../../lib/content/render-text.ts";
import { FIRM_AUTHOR, type Lang } from "../../lib/content/schema.ts";
import { AD_RESPONSIBLE_ATTORNEY } from "../../lib/site.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A glossary rendering, or an em dash when the term has none for that language. */
const term = (s?: string) => (s && s.trim() ? esc(s) : "—");

function attorneyNames(): Record<string, string> {
  try {
    const f = messagesKoPath();
    return f ? (JSON.parse(readFileSync(f, "utf8")).attorneys as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export type Pack = { html: string; hash: string; packHash: string; entry: GuideEntry };

export function buildPack(slug: string, lang: Lang, today: string): Pack {
  const entry = loadGuides().entries.find((e) => e.slug === slug && e.lang === lang);
  if (!entry) throw new Error(`no ${lang} file for "${slug}" (missing, or it failed to load)`);
  const f = entry.frontmatter;
  const gloss = loadGlossary();
  const hash = contentHash(entry, gloss.digest);
  const names = attorneyNames();
  // Internal document: the reviewing attorney is named here. The public author credit is the firm
  // (owner's decision), so `author: firm` reads 사무소(firm); the public 광고책임변리사 line is shown below.
  const who = (key?: string) => (key === FIRM_AUTHOR ? "사무소(firm)" : key ? `${names[`${key}Name`] ?? "(이름 없음)"} 변리사 [${key}]` : "(미정)");
  const bodyHtml = renderToStaticMarkup(createElement(ReactMarkdown, { ...markdownOptions }, entry.body));
  const ws = waivers(entry.body);
  const dash = (s?: string) => (s ? esc(s) : "-");
  const code = approvalCode(hash);
  // What every guide page shows publicly: the firm as author, and the 광고책임변리사 (site constant,
  // 대한변리사회 변리사 광고에 관한 규정 제3조제2항). Not frontmatter, so not in the hash.
  const adName = names[`${AD_RESPONSIBLE_ATTORNEY}Name`] ?? "(이름 없음)";
  // The optional fact fields (quote, retrievedOn) are hashed when present, so the attorney sees them:
  // two extra columns, only when at least one fact has one (packs of older files look as before).
  const meta = f.facts.some((x) => x.quote !== undefined || x.retrievedOn !== undefined);
  // Every link and image target of the body (the same parse as the site), so the attorney sees where
  // each visible label really points. Images are not allowed in guides yet (the gate blocks them).
  const links = renderText(entry.body).links;
  const linkRows = links.map((x) => `<tr><td>${x.kind === "image" ? "[이미지] " : ""}${esc(x.label) || "(표시 텍스트 없음)"}</td><td class="src">${esc(x.url)}</td></tr>`).join("\n");
  const checks = f.translation?.checks;
  const checkRows = checks
    ? (Object.entries(checks) as [string, boolean][]).map(([k, ok]) => `<tr><td>${esc(k)}</td><td>${ok ? "통과 (true)" : "미통과 (false): 게시되지 않습니다"}</td></tr>`).join("\n")
    : "";
  // A translation is judged against the Korean master's CURRENT text (ledger-free: no approval state shown).
  const master = lang === "ko" ? undefined : loadGuides().entries.find((e) => e.slug === slug && e.lang === "ko");
  const masterHash = master ? contentHash(master, gloss.digest) : undefined;
  const masterBlock = lang === "ko" ? "" : master && masterHash ? `<h3>한국어 원본(master)과의 관계</h3>
<table>
<tr><th>원본 현재 해시</th><td class="src"><b>${shortHash(masterHash)}</b> · ${masterHash}</td></tr>
<tr><th>translation.fromHash가 원본 현재 해시와 같은가</th><td><b>${f.translation?.fromHash === masterHash ? "YES (같음)" : "NO (다름: 번역이 최신 원본을 따르지 않음)"}</b></td></tr>
<tr><th>원본 검수자</th><td>${esc(who(master.frontmatter.reviewedBy))}</td></tr>
<tr><th>원본 상태</th><td>${esc(master.frontmatter.status)}</td></tr>
<tr><th>원본 최종 확인일(lastVerified)</th><td>${dash(master.frontmatter.lastVerified)}</td></tr>
</table>` : `<h3>한국어 원본(master)과의 관계</h3><p><b>한국어 원본 파일이 없습니다.</b> translation.fromHash 일치 여부: NO</p>`;

  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>검수 요청 – ${esc(f.title)}</title>
<style>
 body{font-family:"Malgun Gothic","Noto Sans KR",sans-serif;font-size:11pt;line-height:1.6;color:#111;margin:0;padding-bottom:28pt}
 h1{font-size:18pt;margin:0 0 4pt} h2{font-size:14pt;margin:22pt 0 6pt;border-bottom:1px solid #999;padding-bottom:3pt}
 h3{font-size:12pt;margin:14pt 0 4pt} table{border-collapse:collapse;width:100%;margin:6pt 0;font-size:10pt}
 th,td{border:1px solid #888;padding:4pt 6pt;vertical-align:top;text-align:left} th{background:#eee}
 .meta{color:#444;font-size:10pt} .box{border:1px solid #888;padding:8pt 10pt;margin:8pt 0;background:#fafafa}
 .draft{border:2px solid #b00;color:#b00;padding:6pt 10pt;font-weight:bold;margin:10pt 0}
 .src{word-break:break-all;font-size:9pt} li{margin:2pt 0} .cb{font-size:13pt}
 .hashfoot{position:fixed;left:0;right:0;bottom:0;font:8pt monospace;color:#222;border-top:1px solid #888;background:#fff;padding:3pt 0;word-break:break-all}
</style></head><body>
<h1>검수 요청: ${esc(f.title)}</h1>
<p class="meta">파일 ${esc(entry.file)} (${lang}) · 상태 ${esc(f.status)} · 작성일 ${esc(today)} · 확인번호 <b>${code}</b></p>
<div class="draft">초안입니다. 변리사 확인 전에는 사이트에 게시되지 않습니다.</div>
<div class="box">공개 표시: 작성 = 사무소, 광고책임변리사 = ${esc(adName)} (사이트 공통 설정, 승인 해시에는 포함되지 않음)</div>

<h2>0. 이 문서에서 부탁드리는 것</h2>
<ol>
 <li><b>3장 사실 대조표</b>와 <b>1장 기재 사항</b>의 각 항목이 맞는지 확인해 주세요(출처 원문과 대조).</li>
 <li><b>2장 본문</b>에서 고칠 문장이 있으면 해당 문장을 그대로 인용해 알려 주세요.</li>
 <li><b>5장</b>의 질문에 답해 주세요.</li>
 <li>모두 괜찮으면 변리사님 본인의 터미널에서 확인번호(${code}, 12자리)로 승인해 주세요. 승인 전에는 게시하지 않습니다.</li>
</ol>

<h2>1. 기재 사항 (승인 대상 전체)</h2>
<table>
<tr><th>제목</th><td>${esc(f.title)}</td></tr>
<tr><th>설명</th><td>${esc(f.description)}</td></tr>
<tr><th>작성자</th><td>${esc(who(f.author))}</td></tr>
<tr><th>검수자(내부 기록, 공개되지 않음)</th><td>${esc(who(f.reviewedBy))}</td></tr>
<tr><th>상태(status)</th><td>${esc(f.status)}</td></tr>
<tr><th>최초 게시일(datePublished)</th><td>${dash(f.datePublished)}</td></tr>
<tr><th>최종 수정일(dateModified)</th><td>${dash(f.dateModified)}</td></tr>
<tr><th>재검토 기한(reviewDue)</th><td>${dash(f.reviewDue)}</td></tr>
<tr><th>최종 확인일(lastVerified)</th><td>${dash(f.lastVerified)}</td></tr>
<tr><th>용어집 버전 · 내용 해시 (번역본의 승인에만 반영)</th><td>${gloss.version} · ${shortHash(gloss.digest)}</td></tr>
<tr><th>번역 원본 해시(translation.fromHash)</th><td class="src">${dash(f.translation?.fromHash)}</td></tr>
</table>
${checks ? `<h3>번역 점검(translation.checks)</h3>
<p class="meta">하나라도 false이면 게시되지 않습니다.</p>
<table><tr><th>점검</th><th>결과</th></tr>
${checkRows}
</table>` : ""}
${masterBlock}
<h3>출처</h3>
<table><tr><th>이름</th><th>URL</th></tr>
${f.sources.map((s) => `<tr><td>${esc(s.label)}</td><td class="src">${esc(s.url)}</td></tr>`).join("\n") || `<tr><td colspan="2">없음</td></tr>`}
</table>

<h2>2. 본문</h2>
${bodyHtml}
<h3>본문의 링크 (표시 텍스트와 실제 주소)</h3>
<p class="meta">본문에서 독자가 누르는 모든 링크입니다. 표시 텍스트와 실제 주소가 맞는지 확인해 주세요.</p>
<table><tr><th>표시 텍스트</th><th>실제 주소(URL)</th></tr>
${linkRows || `<tr><td colspan="2">없음</td></tr>`}
</table>

<h2>3. 사실 대조표</h2>
<p class="meta">본문의 모든 숫자·날짜·조문은 아래 항목에 연결되어 있어야 합니다. 확인한 항목은 ☑로 표시해 주세요.</p>
<table><tr><th>번호</th><th>내용</th><th>출처</th><th>시행일</th><th>종료일</th>${meta ? "<th>원문 인용</th><th>확인일(retrievedOn)</th>" : ""}<th>확인</th></tr>
${f.facts.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.claim)}</td><td class="src">${esc(x.source)}</td><td>${dash(x.effectiveFrom)}</td><td>${dash(x.effectiveUntil)}</td>${meta ? `<td>${dash(x.quote)}</td><td>${dash(x.retrievedOn)}</td>` : ""}<td class="cb">☐</td></tr>`).join("\n") || `<tr><td colspan="6">없음</td></tr>`}
</table>

<h2>4. 광고 규정 체크리스트 (변리사법 제8조의5)</h2>
<table><tr><th>점검</th><th>확인</th></tr>
 <tr><td>등록률·승소율·성공률 등 업무 결과를 암시하는 표현이 없다</td><td class="cb">☐</td></tr>
 <tr><td>"최고", "1위", "최저가" 등 과장·순위 표현이 없다</td><td class="cb">☐</td></tr>
 <tr><td>다른 변리사·사무소와의 비교나 비방이 없다</td><td class="cb">☐</td></tr>
 <tr><td>업무 결과에 대한 부당한 기대를 일으키지 않는다(보장, 반드시 등)</td><td class="cb">☐</td></tr>
 <tr><td>사례가 나오면 익명화되어 있고 결과를 보장하지 않는다는 문구가 있다</td><td class="cb">☐</td></tr>
 <tr><td>작성자 표시(사무소), 광고책임변리사 표시(${esc(adName)})와 검수 변리사 기록이 사실과 같다</td><td class="cb">☐</td></tr>
</table>
<h3>광고 검사 예외(waiver) 목록</h3>
<p class="meta">자동 검사는 보조 수단일 뿐이며, 판단은 위 체크리스트로 해 주세요. 아래 문장은 작성자가 자동 검사에서 예외로 표시한 것입니다.</p>
${ws.length ? `<ul>${ws.map((w) => `<li>본문 ${w.line}행: ${esc(w.reason)} (${esc(w.suppressed.map((h) => `${h.rule} "${h.excerpt}"`).join("; ") || "해당 없음")})</li>`).join("")}</ul>` : "<p>없음</p>"}

<h2>5. 변리사님께 묻는 질문</h2>
<ol>
 <li>참고: 공개 페이지의 작성자 표시는 사무소 이름이고, 광고 규정(대한변리사회 변리사 광고에 관한 규정 제3조제2항)에 따라 광고책임변리사(${esc(adName)})의 이름이 모든 가이드 페이지에 표시됩니다. 검수 변리사(${esc(who(f.reviewedBy))})는 공개되지 않고 내부 승인 기록에만 남습니다.</li>
 <li>이 글은 공개 후 얼마 뒤에 다시 확인해야 하나요? (제안: 법령 개정이 잦으면 6개월, 아니면 1년${f.reviewDue ? `; 현재 ${esc(f.reviewDue)}` : ""})</li>
 <li>본문에 <b>빠진 중요한 예외나 주의사항</b>이 있나요?</li>
</ol>

<h2>6. 번역 용어 (영·일·중 번역본을 낼 때 적용)</h2>
<p class="meta">${gloss.reviewed ? "승인 완료된 용어집입니다." : "<b>아직 승인되지 않은 용어집입니다.</b> 일본어·중국어 표기가 맞는지 확인해 주세요. 승인 전에는 번역본을 게시하지 않습니다."}</p>
<table><tr><th>한국어</th><th>English</th><th>日本語</th><th>中文</th></tr>
${gloss.terms.map((g) => `<tr><td>${esc(g.ko)}</td><td>${term(g.en)}</td><td>${term(g.ja)}</td><td>${term(g.zh)}</td></tr>`).join("\n")}
</table>

<div class="hashfoot">내용 해시(SHA-256, 전체): ${hash} · ${esc(entry.file)} · ${esc(today)}</div>
</body></html>`;

  return { html, hash, packHash: createHash("sha256").update(html, "utf8").digest("hex"), entry };
}

/** Where packs are written: PACK_DIR (tests) or ./review-packs (git-ignored). */
export function packDir(): string {
  return path.resolve(process.env.PACK_DIR || "review-packs");
}

/** Write <slug>-<lang>-<today>.html (and .pdf unless pdf is false). Returns the path without extension. */
export async function writePackFiles(pack: Pack, today: string, opts: { pdf: boolean }): Promise<string> {
  const dir = packDir();
  mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${pack.entry.slug}-${pack.entry.lang}-${today}`);
  writeFileSync(`${base}.html`, pack.html);
  if (opts.pdf) {
    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(pack.html, { waitUntil: "load" });
      await page.pdf({ path: `${base}.pdf`, format: "A4", margin: { top: "16mm", bottom: "20mm", left: "14mm", right: "14mm" }, printBackground: true });
    } finally {
      await browser.close();
    }
  }
  return base;
}
