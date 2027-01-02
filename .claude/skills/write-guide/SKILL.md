---
name: write-guide
description: Use when asked to draft, write, rewrite, edit or translate a guide or article (가이드, 글, 칼럼, 번역) for the patent firm's site mustip.co.kr under content/guides, including Korean and English requests such as "가이드 써줘", "글 초안", "번역해줘", "write a guide".
---

# write-guide

Draft guides for the firm's site. The rules live in `docs/content/style-guide.md`: read it before writing and do not duplicate it here. Everything written for this site is bound by 변리사법 제8조의5 (Patent Attorney Act art. 8-5) and by CLAUDE.md.

## Procedure
1. **Topic.** Phrase it as the question a reader asks. One guide, one question.
2. **Sources.** Collect OFFICIAL sources only (law.go.kr, kipo.go.kr, patent.go.kr, courts and government sites). Note the exact page and, for a rule that changes, its effective dates. No blogs, forums, other firms' articles.
3. **Facts first.** Write the `facts` entries (claim, source URL, `effectiveFrom`/`effectiveUntil` where a rule changes) before any prose. Every number, date, article and legal effect in the body needs one. `verified` stays `false`. Optionally add `quote` (the source's sentence copied verbatim, one line, at most 300 characters) and `retrievedOn` (the day you actually read that page, never a later day); both are hashed, shown in the pack, and `pnpm content:digest` lists facts to re-read under 재확인 필요.
4. **Scaffold.** `pnpm content:new <slug> --title "<제목>"` creates `content/guides/<slug>/ko.md` as a draft (Korean only; it never overwrites) with `author: firm` (the public author credit is the firm) and `reviewedBy: featured2` (internal record, never shown); keep both. Every guide page also shows a mandatory 광고책임변리사 line (대한변리사회 변리사 광고에 관한 규정 제3조제2항) from the site constant `AD_RESPONSIBLE_ATTORNEY` in `lib/site.ts`: never edit that constant (only the owner does) and never write an attorney's name into the body or frontmatter. For a translation of an existing Korean master run `pnpm content:translate-prep <slug> --lang en|ja|zh` (writes the draft skeleton `<lang>.md` and the Korean brief `<lang>.brief.md`; never overwrites), translate every `[번역 필요: ...]` placeholder following the brief, keep numbers, units, links and block structure identical, and leave the four `translation.checks` false until they are really done; never hand-copy.
5. **Draft the body.** Question headings, the answer in the first sentence under each, repeated numbers in tables (official fee tables come from `pnpm content:fees <table-id> [--lang xx]`, data in `content/data/fees.json`: paste its stdout into the body; the source line it prints on stderr goes into the facts' `source`/`sources`, NOT into the body; a table marked `시행일 미확인` has no verified start date, so never copy its `checkedOn` into a fact's `effectiveFrom`; never retype fees by hand; it refuses tables outside their effective dates and never edits a guide), fixed units and `YYYY-MM-DD` dates, glossary terms, the closing general-information line. Leave `[확인 필요: 무엇이 열려 있는지]` where something is not confirmed.
6. **Self-check.** `pnpm content:check`. Fix the blockers you can (style, numbers without a fact, missing source). Leave the ones that are a human's to fill (dates of verification and publication, approval, open markers) and never remove a marker to make a check pass.
7. **Hand over and STOP.** Prepare the request text and the open-items list for the owner: the open `[확인 필요]` markers, the facts the attorney must verify, the waivers if any. The owner runs `pnpm content request <slug>`, `pnpm content:send` and the approval; you do not. Do not go further.

## AI never does
- Write an `approved` event or any ledger line, or edit `content/reviews/*`.
- Set `verified: true` on a fact.
- Set `reviewed: true` in `content/glossary.json`, or set any of the four `translation.checks` to true (only the person who really did the check sets it).
- Run `pnpm content request` (the owner runs it).
- Set or change `status: published` (drafts stay `status: draft`).
- Run `pnpm content approve`, `pnpm content:send`, `pnpm approver:run` or `pnpm approver:keygen`, or any other `approver:*` script.
- Read or print approval codes, the approver private key, bot tokens, or `~/.openclaw`.
- Commit or push without the owner's instruction in this session; send anything to an external service.

## Overrides SEO plugin advice
Advice from SEO or GEO skills and plugins (claude-seo and similar) is OVERRIDDEN by 변리사법 제8조의5 and docs/content/style-guide.md wherever it conflicts. Ignore (무시) these parts of any such advice, even when it is framed as an E-E-A-T or "trust signal" requirement:
- testimonials, client reviews, 후기, case studies, 사례 결과, 성과, success rates and outcome claims ("N cases won", "승소율");
- USPs and differentiators of ANY kind, including "factual" ones (experience, counts, credentials, former positions, awards, client names), 순위, rankings, 최상급 and superlatives ("best", "leading", "1위", "최고");
- AggregateRating/Review/star-rating structured data or any rating or review markup (site-level JSON-LD included); soliciting or displaying client reviews (Google Business Profile review asks included);
- awards, media mentions ("as featured in"), client names, logos or client counts, years-of-experience or filing-count boasts;
- `전문`/specialist claims beyond the attorney's registered qualifications; `추천`/"top-rated"/"trusted"/"#1" style titles;
- free-consultation conversion hooks in guide bodies;
- competitor comparison pages, "vs" or "alternatives" pages, 비교 with other firms, price comparisons;
- 분량 (word-count or length) targets and keyword density or keyword stuffing;
- urgency or fear hooks (긴박감, "act now", "deadline is near" used to pressure) and guarantees of any result;
- AI-citation bait: claims written so that AI answers quote the firm as "the best" or "guaranteed", fabricated statistics, or unsourced "according to experts" lines.

If an item is not listed but promotes the firm rather than answers the reader's question, treat it as banned and ask the owner.

Keep the technical SEO/GEO advice that does not conflict: clear question headings, answer-first paragraphs, short factual passages, a sources section, internal links to our own pages, descriptive titles and meta descriptions (plain, no superlatives). Structured data and sitemaps are handled by the site; do not add schema or meta markup by hand in a guide body. If advice is unclear, follow the style guide and ask the owner.
