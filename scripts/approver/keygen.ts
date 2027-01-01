// pnpm approver:keygen [--out <path>]
// Creates the approver's Ed25519 key pair, ONCE, on the owner's machine:
//   - the public key goes to content/approver.pub (commit it);
//   - the private key goes to --out, by default <state folder>\approver.key (%LOCALAPPDATA%\mustip-approver
//     on Windows, ~/.mustip-approver elsewhere; MUSTIP_APPROVER_STATE overrides the folder).
// It refuses to overwrite either file and refuses a private key path inside the repository (the working
// folder, the git top level or the nearest folder with package.json) or the content folder, and any UNC
// or device path (\\server\share, \\?\C:\...). It prints only the public fingerprint, to pin in Vercel as APPROVER_KEY_FPR,
// and NEVER prints the private key. File permissions cannot be checked on Windows: keep the key file
// readable only by the account that runs `pnpm approver:run` (ideally another OS account: a process
// running as the same user as the key file can read it, and then the signature proves nothing).
import { mkdirSync, realpathSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fingerprint, generateKeyPair } from "../../lib/content/sign.ts";
import { contentRoot } from "../../lib/content/load.ts";
import { APPROVER_PUB } from "../../lib/content/gate.ts";
import { approverStateDir, type Env } from "./config.ts";

/** The real path of p, or of its nearest existing ancestor with the rest appended (symlinks resolved). */
function realish(p: string): string {
  const abs = path.resolve(p);
  const rest: string[] = [];
  let cur = abs;
  for (;;) {
    try { return path.join(realpathSync.native(cur), ...rest.reverse()); } catch { /* go up */ }
    const up = path.dirname(cur);
    if (up === cur) return abs;
    rest.push(path.basename(cur));
    cur = up;
  }
}

/** Is `child` the folder `dir` or inside it (case-insensitive on Windows)? */
export function isInside(child: string, dir: string): boolean {
  const norm = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
  const rel = path.relative(norm(realish(dir)), norm(realish(child)));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export type KeygenResult = { fingerprint: string; pubPath: string; keyPath: string };

/**
 * The repository top of `cwd`: `git rev-parse --show-toplevel` when git answers, else the nearest
 * ancestor (or cwd itself) that contains package.json, else cwd.
 */
export function repoTop(cwd: string): string {
  try {
    const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return path.resolve(r.stdout.trim());
  } catch { /* no git */ }
  let dir = path.resolve(cwd);
  for (;;) {
    if (existsSync(path.join(dir, "package.json"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return path.resolve(cwd);
    dir = up;
  }
}

/** A UNC or device path (\\server\share, \\?\C:\..., //server/share): another way to name a folder in the repository. */
const isUncLike = (p: string) => /^[\\/]{2}/.test(p);

export function keygen(o: { out?: string; root?: string; cwd?: string; env?: Env } = {}): KeygenResult {
  const cwd = o.cwd ?? process.cwd();
  const root = o.root ?? contentRoot();
  if (o.out !== undefined && isUncLike(o.out)) throw new Error(`개인키를 UNC 경로(\\\\서버\\공유, \\\\?\\ 등)에 둘 수 없습니다: 로컬 드라이브의 저장소 밖 경로를 주세요 (UNC and device paths are refused): ${o.out}`);
  const keyPath = path.resolve(cwd, o.out ?? path.join(approverStateDir(o.env ?? process.env), "approver.key"));
  if (isUncLike(keyPath)) throw new Error(`개인키를 UNC 경로에 둘 수 없습니다 (UNC and device paths are refused): ${keyPath}`);
  const pubPath = path.join(root, APPROVER_PUB);
  const top = repoTop(cwd);
  if (isInside(keyPath, cwd) || isInside(keyPath, top)) throw new Error(`개인키를 저장소(작업 폴더) 안에 둘 수 없습니다: ${keyPath}. --out으로 저장소 밖의 경로를 주세요 (the private key must be outside the repository ${top})`);
  if (isInside(keyPath, root)) throw new Error(`개인키를 콘텐츠 폴더 안에 둘 수 없습니다: ${keyPath} (the private key must be outside the content folder)`);
  if (existsSync(pubPath)) throw new Error(`${pubPath}가 이미 있습니다: 덮어쓰지 않습니다. 키를 바꾸려면 교체 절차(runbook)를 따르세요 (refusing to overwrite)`);
  if (existsSync(keyPath)) throw new Error(`${keyPath}가 이미 있습니다: 덮어쓰지 않습니다 (refusing to overwrite)`);
  const pair = generateKeyPair();
  mkdirSync(path.dirname(keyPath), { recursive: true });
  // "wx": fail if the file appeared meanwhile; 0o600 where the OS honours it (not on Windows)
  writeFileSync(keyPath, pair.privateKeyPem, { encoding: "utf8", flag: "wx", mode: 0o600 });
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(pubPath, pair.publicKeyPem, { encoding: "utf8", flag: "wx" });
  } catch (e) {
    rmSync(keyPath, { force: true }); // no orphan private key without its public half
    throw new Error(`${pubPath}를 쓸 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { fingerprint: fingerprint(pair.publicKeyPem), pubPath, keyPath };
}

function main(): void {
  const argv = process.argv.slice(2);
  let out: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" || a.startsWith("--out=")) {
      out = a === "--out" ? argv[++i] : a.slice("--out=".length);
      if (!out) { console.error("--out needs a path"); process.exit(2); }
    } else { console.error(`unknown argument ${a}\nusage: pnpm approver:keygen [--out <path outside the repository>]`); process.exit(2); }
  }
  try {
    const r = keygen({ out });
    console.log(`공개키를 썼습니다: ${path.relative(process.cwd(), r.pubPath) || r.pubPath} (커밋하세요)`);
    console.log(`개인키를 썼습니다: ${r.keyPath} (내용은 표시하지 않습니다. 저장소에 넣거나 다른 사람·AI 세션이 읽을 수 있는 곳에 두지 마세요)`);
    console.log(`공개키 지문(fingerprint): ${r.fingerprint}`);
    console.log("다음 단계: Vercel 프로젝트 환경 변수에 APPROVER_KEY_FPR=<위 지문>을 설정하고, 승인 봇을 실행할 때 MUSTIP_APPROVER_KEY에 개인키 경로를 설정하세요.");
    console.log(`(set APPROVER_KEY_FPR=${r.fingerprint} in Vercel; keep the private key out of git)`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(2);
  }
}

if (path.basename(process.argv[1] ?? "") === "keygen.ts") main();
