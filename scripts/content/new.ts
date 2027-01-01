// pnpm content:new <slug> --title "<title>" [--lang ko]
// Writes content/guides/<slug>/ko.md (CONTENT_DIR is honoured outside production): a DRAFT scaffold with
// `[확인 필요: ...]` markers, so it can never be published as generated. Never overwrites an existing folder
// or file and never touches the ledger. Translations are made with translate-prep, not here.
// The attorney's checklist in the review pack, not any tool, decides compliance (Patent Attorney Act art. 8-5).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contentRoot, findEntry } from "../../lib/content/load.ts";
import { todayKST } from "../../lib/content/kst.ts";
import { NEW_USAGE, parseNewArgs, scaffoldGuide } from "./cli-lib.ts";

const die = (msg: string): never => { console.error(`${msg}\n${NEW_USAGE}`); process.exit(2); };

const a = parseNewArgs(process.argv.slice(2));
if (!a.ok) die(a.reason);
else {
  // the real KST date: CONTENT_TODAY (the tests' pinned date) is not used for a date that lands in a file
  const s = scaffoldGuide({ slug: a.slug, title: a.title, lang: a.lang, today: todayKST(new Date()) });
  if (!s.ok) die(s.reason);
  else {
    const root = contentRoot();
    const found = findEntry(root, "guides");
    if (found?.wrongCase) die(`content 폴더에 "${found.wrongCase}"가 있습니다: 이름을 소문자 guides로 바꾸세요`);
    const guides = found?.path ?? path.join(root, "guides");
    const dir = path.join(guides, a.slug);
    const file = path.join(guides, s.relPath);
    if (existsSync(dir) || (findEntry(guides, a.slug) !== null)) die(`이미 있습니다: ${path.relative(process.cwd(), dir).split(path.sep).join("/")} (덮어쓰지 않습니다. 다른 slug를 쓰거나 기존 글을 직접 고치세요)`);
    try {
      mkdirSync(guides, { recursive: true });
      mkdirSync(dir);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code ?? "오류";
      die(`폴더를 만들 수 없습니다 (${code}): ${path.relative(process.cwd(), dir).split(path.sep).join("/")}. 경로에 같은 이름의 파일이 있거나 권한이 없는지 확인하세요`);
    }
    try {
      writeFileSync(file, s.content, { flag: "wx" });
    } catch {
      die(`이미 있습니다: ${path.relative(process.cwd(), file).split(path.sep).join("/")} (덮어쓰지 않습니다)`);
    }
    const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
    console.log(`초안을 만들었습니다: ${rel}`);
    console.log("이 파일은 status: draft이고 [확인 필요] 표시가 있어 그대로는 공개되지 않습니다. 다음 순서로 진행하세요:");
    console.log("  1. docs/content/style-guide.md 를 읽고 sources(공식 출처)와 facts(숫자·날짜·조문마다 한 건)를 먼저 채웁니다.");
    console.log("  2. 본문을 쓰고 [확인 필요] 표시는 확인된 것만 지웁니다.");
    console.log("  3. `pnpm content:check` 로 자체 점검을 하고 막는 항목(would block publishing)을 고칩니다.");
    console.log(`  4. 준비가 되면 열린 항목([확인 필요] 목록, 변리사가 확인할 사실)을 정리해 넘깁니다. 검수 요청은 소유자가 \`pnpm content request ${a.slug}\` 로 만들고, 발송(content:send)과 승인도 소유자가 합니다.`);
  }
}
