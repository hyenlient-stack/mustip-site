// pnpm ops:rebuild [-- --dry-run]
// Asks Vercel to rebuild the site by POSTing (no body) to a Deploy Hook. Date-based withdrawals
// (reviewDue, approval expiry, a fact's effectiveUntil) happen only at BUILD time, so this runs daily.
//
// The hook URL is a SECRET (anyone who has it can trigger deploys). It comes from env VERCEL_DEPLOY_HOOK_URL
// or from the first line of the file named by env MUSTIP_HOOK_FILE. This script prints only the HOST
// name: never the URL, its path, its query or any part of the token, not in errors either (error text
// from fetch is never printed; only a short code). Exit 0 on a 2xx answer, 1 otherwise.
// Test switches: MUSTIP_HOOK_TIMEOUT_MS, MUSTIP_HOOK_BACKOFF_MS (comma list), MUSTIP_LOG_DIR.
import { readFileSync, mkdirSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const dryRun = process.argv.includes("--dry-run");
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

function logFile(): string {
  const dir = process.env.MUSTIP_LOG_DIR
    ? process.env.MUSTIP_LOG_DIR
    : process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "mustip") : path.join(homedir(), ".mustip");
  return path.join(dir, "rebuild.log");
}

/** One line per run: timestamp and result. Never throws, never contains the URL. */
function log(result: string): void {
  try {
    const f = logFile();
    mkdirSync(path.dirname(f), { recursive: true });
    appendFileSync(f, `${new Date().toISOString()} ${result}\n`, "utf8");
  } catch { /* logging must not change the exit code */ }
}

function fail(message: string): never {
  console.error(message);
  log(`FAIL ${message}`);
  process.exit(1);
}

function readHookUrl(): string {
  const direct = (process.env.VERCEL_DEPLOY_HOOK_URL ?? "").trim();
  if (direct) return direct;
  const file = (process.env.MUSTIP_HOOK_FILE ?? "").trim();
  if (!file) fail("rebuild failed: no hook configured (set MUSTIP_HOOK_FILE to a file whose first line is the hook URL, or VERCEL_DEPLOY_HOOK_URL)");
  let text: string;
  try { text = readFileSync(file, "utf8"); } catch { fail("rebuild failed: the hook file named by MUSTIP_HOOK_FILE cannot be read"); }
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/)[0].trim();
  if (!first) fail("rebuild failed: the hook file is empty");
  return first;
}

const testMode = process.env.PW_UNIT === "1" || process.env.NODE_ENV === "test";
const hookUrl = readHookUrl();
let url: URL;
try { url = new URL(hookUrl); } catch { fail("rebuild failed: the hook URL is not a valid URL"); }
const host = url.hostname;
if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(host) && testMode)) {
  fail(`rebuild failed: the hook URL must be https (host ${host || "unknown"})`);
}

if (dryRun) {
  console.log(`would POST to host ${host}`);
  process.exit(0);
}

const num = (v: string | undefined, d: number) => { const n = Number(v); return v && Number.isFinite(n) && n >= 0 ? n : d; };
const timeoutMs = num(process.env.MUSTIP_HOOK_TIMEOUT_MS, 10_000);
const backoff = (process.env.MUSTIP_HOOK_BACKOFF_MS ?? "2000,5000").split(",").map((x) => num(x.trim(), 2000));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Short, secret-free reason for a failed attempt. */
function describe(e: unknown): string {
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "timeout";
  const code = (e as { cause?: { code?: unknown } })?.cause?.code;
  return typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code) ? `network error ${code}` : "network error";
}

let last = "";
for (let attempt = 0; attempt <= backoff.length; attempt++) {
  if (attempt > 0) await sleep(backoff[attempt - 1]);
  try {
    const res = await fetch(url, { method: "POST", signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    await res.body?.cancel().catch(() => {});
    if (res.status >= 200 && res.status < 300) {
      console.log(`rebuild requested (host ${host})`);
      log(`OK ${res.status} host ${host}`);
      process.exit(0);
    }
    last = `HTTP ${res.status}`;
    if (res.status < 500) break; // a client error will not get better by retrying
  } catch (e) {
    last = describe(e);
  }
}
fail(`rebuild failed: ${last} (host ${host})`);
