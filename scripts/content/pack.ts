// pnpm content:pack <slug>
// Builds the review pack an attorney reads: the Korean draft, a fact-by-fact source table, the
// advertising checklist and the questions that need an answer. Output: review-packs/<slug>-<date>.pdf (+ .html)
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadGuides, loadGlossary, publishProblems } from "../../lib/content/load.ts";

const slug = process.argv[2];
if (!slug) { console.error("usage: pnpm content:pack <slug>"); process.exit(2); }

const { entries } = loadGuides();
const ko = entries.find((e) => e.slug === slug && e.lang === "ko");
if (!ko) { console.error(`no Korean master for "${slug}"`); process.exit(2); }
const f = ko.frontmatter;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bodyHtml = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, ko.body));
const open = f.facts.filter((x) => !x.verified);
const gate = publishProblems(ko, undefined);
const today = new Date().toISOString().slice(0, 10);
const gloss = loadGlossary();
const attorneys = JSON.parse(readFileSync("messages/ko.json", "utf8")).attorneys as Record<string, string>;
const who = (key?: string) => (key ? `${attorneys[`${key}Name`] ?? key} 변리사` : "(미정)");

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>검수 요청 – ${esc(f.title)}</title>
<style>
 body{font-family:"Malgun Gothic","Noto Sans KR",sans-serif;font-size:11pt;line-height:1.6;color:#111;margin:0}
 h1{font-size:18pt;margin:0 0 4pt} h2{font-size:14pt;margin:22pt 0 6pt;border-bottom:1px solid #999;padding-bottom:3pt}
 h3{font-size:12pt;margin:14pt 0 4pt} table{border-collapse:collapse;width:100%;margin:6pt 0;font-size:10pt}
 th,td{border:1px solid #888;padding:4pt 6pt;vertical-align:top;text-align:left} th{background:#eee}
 .meta{color:#444;font-size:10pt} .box{border:1px solid #888;padding:8pt 10pt;margin:8pt 0;background:#fafafa}
 .draft{border:2px solid #b00;color:#b00;padding:6pt 10pt;font-weight:bold;margin:10pt 0}
 .src{word-break:break-all;font-size:9pt} li{margin:2pt 0} .cb{font-size:13pt}
</style></head><body>
<h1>검수 요청: ${esc(f.title)}</h1>
<p class="meta">파일 content/guides/${esc(slug)}/ko.md · 상태 ${esc(f.status)} · 작성일 ${today}</p>
<div class="draft">초안입니다. 변리사 확인 전에는 사이트에 게시되지 않습니다.</div>

<h2>0. 이 문서에서 부탁드리는 것</h2>
<ol>
 <li><b>3장 사실 대조표</b>의 각 항목이 맞는지 확인해 주세요(출처 원문과 대조). 틀리거나 불확실한 항목은 번호로 알려 주세요.</li>
 <li><b>2장 본문</b>에서 고칠 문장이 있으면 해당 문장을 그대로 인용해 알려 주세요.</li>
 <li><b>5장</b>의 질문에 답해 주세요.</li>
 <li>모두 괜찮으면 <b>"승인"</b>이라고 답해 주세요. 승인 전에는 게시하지 않습니다.</li>
</ol>

<h2>1. 요약</h2>
<div class="box"><b>제목</b> ${esc(f.title)}<br><b>설명</b> ${esc(f.description)}<br>
<b>작성자 표기</b> ${esc(who(f.author))} · <b>검수자 표기</b> ${esc(who(f.reviewedBy))}<br>
<b>사실 항목</b> ${f.facts.length}개 중 <b>미확인 ${open.length}개</b> · <b>출처</b> ${f.sources.length}개</div>

<h2>2. 본문</h2>
${bodyHtml}

<h2>3. 사실 대조표</h2>
<p class="meta">본문의 모든 숫자·날짜·조문은 아래 항목에 연결되어 있어야 합니다. 확인한 항목은 ☑로 표시해 주세요.</p>
<table><tr><th>번호</th><th>내용</th><th>출처</th><th>확인</th></tr>
${f.facts.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.claim)}</td><td class="src">${esc(x.source)}</td><td class="cb">${x.verified ? "☑ (기확인)" : "☐"}</td></tr>`).join("\n")}
</table>

<h2>4. 광고 규정 체크리스트 (변리사법 제8조의5)</h2>
<table><tr><th>점검</th><th>확인</th></tr>
 <tr><td>등록률·승소율·성공률 등 업무 결과를 암시하는 표현이 없다</td><td class="cb">☐</td></tr>
 <tr><td>"최고", "1위", "최저가" 등 과장·순위 표현이 없다</td><td class="cb">☐</td></tr>
 <tr><td>다른 변리사·사무소와의 비교나 비방이 없다</td><td class="cb">☐</td></tr>
 <tr><td>업무 결과에 대한 부당한 기대를 일으키지 않는다(보장, 반드시 등)</td><td class="cb">☐</td></tr>
 <tr><td>사례가 나오면 익명화되어 있고 결과를 보장하지 않는다는 문구가 있다</td><td class="cb">☐</td></tr>
 <tr><td>저자·검수자 표시가 사실과 같다</td><td class="cb">☐</td></tr>
</table>

<h2>5. 변리사님께 묻는 질문</h2>
<ol>
 <li>이 글의 <b>작성자·검수자</b>로 이름을 공개해도 되나요? (작성 ${esc(who(f.author))}, 검수 ${esc(who(f.reviewedBy))})</li>
 <li>이 글은 공개 후 얼마 뒤에 다시 확인해야 하나요? (제안: 법령 개정이 잦으면 6개월, 아니면 1년${f.reviewDue ? `; 현재 ${esc(f.reviewDue)}` : ""})</li>
 <li>본문에 <b>빠진 중요한 예외나 주의사항</b>이 있나요?</li>
 ${open.length ? `<li>미확인 사실 항목 ${open.length}개(${open.map((x) => esc(x.id)).join(", ")})는 어떻게 처리할까요?</li>` : ""}
</ol>

<h2>6. 번역 용어 (영·일·중 번역본을 낼 때 적용)</h2>
<p class="meta">${gloss.reviewed ? "승인 완료된 용어집입니다." : "<b>아직 승인되지 않은 용어집입니다.</b> 일본어·중국어 표기가 맞는지 확인해 주세요. 승인 전에는 번역본을 게시하지 않습니다."}</p>
<table><tr><th>한국어</th><th>English</th><th>日本語</th><th>中文</th></tr>
${gloss.terms.map((g) => `<tr><td>${esc(g.ko)}</td><td>${esc(g.en)}</td><td>${esc(g.ja)}</td><td>${esc(g.zh)}</td></tr>`).join("\n")}
</table>

</body></html>`;

const outDir = path.resolve("review-packs");
mkdirSync(outDir, { recursive: true });
const base = path.join(outDir, `${slug}-${today}`);
writeFileSync(`${base}.html`, html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
await page.pdf({ path: `${base}.pdf`, format: "A4", margin: { top: "16mm", bottom: "16mm", left: "14mm", right: "14mm" }, printBackground: true });
await browser.close();
console.log(`wrote ${base}.pdf`);
console.log(gate.length ? `not publishable yet: ${gate.join("; ")}` : "all publish conditions met");
console.log(`send:  openclaw message send --channel telegram --target <attorney chat id or @name> --media "${base}.pdf" --message "검수 요청: ${f.title}"`);
