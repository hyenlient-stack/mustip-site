// e2e/fixtures/regen-ledger.ts
// Rebuilds the fixture approval ledger. Run after ANY edit to the fixture guides or glossary:
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/fixtures/regen-ledger.ts
// 1. writes the Korean master's current contentHash into en.md's translation.fromHash;
// 2. truncates reviews/sample-fixture.jsonl and appends a `requested` and an `approved` event for
//    the current hash of each file that should be published (ko, en).
// ja (stale on purpose) and zh (draft) get no events. `by` is each file's own reviewedBy (for en
// that is the master's reviewer, featured2: the gate requires a translation's author and reviewedBy
// to equal the master's; en keeps its own lastVerified 2026-12-20 so the page test can prove the
// page shows the master's 2026-12-15). `approved` must carry `expires`, at most six months after
// `asOf`, or the gate ignores it. The dates are fixed (2026-12-31 + 6 months): the tests pin "today"
// to 2026-12-31 with CONTENT_TODAY (playwright.config.ts), so the fixture never expires. Test data only.
// The events are UNSIGNED on purpose (local mode accepts them; no key is ever stored with the fixture).
// Tests that need signed lines sign a temp copy with a throwaway key through ledger.ts appendSignedEvent
// (signing strings v2 with the `prev` chain link); never sign this file by hand: a signed line must
// carry `prev` = sha256 of the previous signed line of the file, or the chain is broken.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadGuides, loadGlossary } from "../../lib/content/load.ts";
import { contentHash } from "../../lib/content/canon.ts";
import { appendEvent } from "../../lib/content/ledger.ts";
import { addMonths } from "../../lib/content/schema.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "content");
process.env.CONTENT_DIR = root;
const SLUG = "sample-fixture";
const PUBLISHED = ["ko", "en"] as const;
/** The pinned test "today" (CONTENT_TODAY in playwright.config.ts). */
const AS_OF = "2026-12-31";

/** Each file's events are by that file's own reviewedBy; the gate requires it. */
function reviewerOf(lang: string): string {
  const e = loadGuides().entries.find((x) => x.slug === SLUG && x.lang === lang);
  if (!e?.frontmatter.reviewedBy) throw new Error(`${SLUG}/${lang} has no reviewedBy`);
  return e.frontmatter.reviewedBy;
}

function hashOf(lang: string): string {
  const { entries, errors } = loadGuides();
  if (errors.length) throw new Error(`fixture does not load: ${JSON.stringify(errors)}`);
  const e = entries.find((x) => x.slug === SLUG && x.lang === lang);
  if (!e) throw new Error(`no ${SLUG}/${lang}.md`);
  return contentHash(e, loadGlossary().digest);
}

// 1. en records the master hash it was translated from (this changes en's own hash, so it comes first)
const ko = hashOf("ko");
const enFile = path.join(root, "guides", SLUG, "en.md");
const before = readFileSync(enFile, "utf8");
const after = before.replace(/^(\s*)fromHash:.*$/m, `$1fromHash: "${ko}"`);
if (!/^\s*fromHash:/m.test(before)) throw new Error("en.md has no translation.fromHash line");
if (after !== before) writeFileSync(enFile, after);

// 2. a fresh ledger
const reviews = path.join(root, "reviews");
mkdirSync(reviews, { recursive: true });
writeFileSync(path.join(reviews, `${SLUG}.jsonl`), "");
const packHash = createHash("sha256").update("fixture-pack").digest("hex");
for (const lang of PUBLISHED) {
  const hash = hashOf(lang);
  const base = { slug: SLUG, lang, hash, packHash, asOf: AS_OF, by: reviewerOf(lang), ref: "fixture" };
  appendEvent(root, { ...base, at: `${AS_OF}T00:00:00.000Z`, event: "requested" });
  appendEvent(root, { ...base, at: `${AS_OF}T00:00:01.000Z`, event: "approved", expires: addMonths(AS_OF, 6) });
  console.log(`${lang}  ${hash}`);
}
