// pnpm content:translate-prep <slug> --lang en|ja|zh
// Writes content/guides/<slug>/<lang>.md (a DRAFT skeleton of the Korean master, with `[번역 필요: ...]` markers so it
// can never be published as generated) and <lang>.brief.md (Korean instructions for the translator; the loader ignores
// it). CONTENT_DIR is honoured outside production. Never overwrites, never writes outside the guide folder, never
// touches the ledger or approvals. The attorney's checklist, not any tool, decides compliance (Patent Attorney Act art. 8-5).
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contentRoot, findEntry, loadGlossary, loadGuides } from "../../lib/content/load.ts";
import { contentHash } from "../../lib/content/canon.ts";
import { buildBrief, buildTranslationFile } from "../../lib/content/translate-prep.ts";
import { PREP_USAGE, parseTranslatePrepArgs } from "./cli-lib.ts";

const die = (msg: string): never => { console.error(`${msg}\n${PREP_USAGE}`); process.exit(2); };
const rel = (p: string) => path.relative(process.cwd(), p).split(path.sep).join("/");

const a = parseTranslatePrepArgs(process.argv.slice(2));
if (!a.ok) die(a.reason);
else {
  const root = contentRoot();
  const found = findEntry(root, "guides");
  if (found?.wrongCase) die(`content 폴더에 "${found.wrongCase}"가 있습니다: 이름을 소문자 guides로 바꾸세요`);
  const sdirFound = found ? findEntry(found.path, a.slug) : null;
  if (!found || !sdirFound) die(`한국어 원문이 없습니다: content/guides/${a.slug}/ko.md (먼저 pnpm content:new ${a.slug} --title "..." 로 원문을 만드세요)`);
  else if (sdirFound.wrongCase) die(`폴더 이름 "${sdirFound.wrongCase}"이(가) 소문자가 아닙니다`);
  else {
    const sdir = sdirFound.path;
    const loaded = loadGuides();
    const master = loaded.entries.find((e) => e.slug === a.slug && e.lang === "ko");
    if (!master) {
      const bad = loaded.errors.find((e) => e.file === `${a.slug}/ko.md`);
      die(bad ? `한국어 원문을 읽을 수 없습니다 (${bad.message}): 원문을 먼저 고치세요` : `한국어 원문이 없습니다: ${rel(path.join(sdir, "ko.md"))}`);
    } else {
      for (const name of [`${a.lang}.md`, `${a.lang}.brief.md`]) {
        if (findEntry(sdir, name)) die(`이미 있습니다: ${rel(path.join(sdir, name))} (덮어쓰지 않습니다. 고치려면 파일을 직접 열거나, 지우고 싶다면 소유자가 직접 지운 뒤 다시 실행하세요)`);
      }
      const hash = contentHash(master, loadGlossary().digest);
      const prep = buildTranslationFile(master, a.lang, hash);
      if (!prep.ok) die(`번역 뼈대를 만들지 못했습니다 (아무것도 쓰지 않았습니다): ${prep.reason}`);
      else {
        const file = path.join(sdir, `${a.lang}.md`);
        const briefFile = path.join(sdir, `${a.lang}.brief.md`);
        const brief = buildBrief(master, a.lang, hash, loadGlossary());
        mkdirSync(sdir, { recursive: true });
        try {
          writeFileSync(file, prep.content, { flag: "wx" });
        } catch {
          die(`이미 있습니다: ${rel(file)} (덮어쓰지 않습니다)`);
        }
        try {
          writeFileSync(briefFile, brief, { flag: "wx" });
        } catch {
          try { unlinkSync(file); } catch { /* best effort: the file was created a moment ago by this run */ }
          die(`이미 있습니다: ${rel(briefFile)} (덮어쓰지 않습니다; 방금 만든 ${rel(file)}도 지웠습니다)`);
        }
        console.log(`번역 초안을 만들었습니다: ${rel(file)}`);
        console.log(`번역 지침을 만들었습니다: ${rel(briefFile)} (사이트에는 올라가지 않습니다)`);
        for (const w of prep.warnings) console.log(`경고: ${w}`);
        console.log("이 파일은 status: draft이고 [번역 필요] 표시가 있어 그대로는 공개되지 않습니다. 다음 순서로 진행하세요:");
        console.log(`  1. ${a.lang}.brief.md 를 읽고 ${a.lang}.md 의 [번역 필요: ...] 자리표시자를 모두 번역으로 바꿉니다 (숫자·단위·링크·블록 구조는 원문과 같게).`);
        console.log("  2. `pnpm content:check` 로 숫자·링크·구조 불일치를 확인합니다 (\"would block publishing\" 줄을 모두 없앱니다).");
        console.log(`  3. 준비가 되면 소유자가 \`pnpm content request ${a.slug} --lang ${a.lang}\` 로 검수를 요청합니다. 번역본은 언어마다 변리사의 별도 승인이 필요합니다.`);
      }
    }
  }
}
