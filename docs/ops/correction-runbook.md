# 정정·내리기 런북 (한 페이지)

급할 때 위에서부터 하나만 따라 하세요. 휴대폰에서도 가능합니다. 이 문서의 메뉴 이름은 서비스 화면에 따라 달라질 수 있어, 불확실한 곳에 `(메뉴 이름은 화면에 따라 다를 수 있음)`을 적었습니다.

사이트 https://www.mustip.co.kr · GitHub `hyenlient-stack/mustip-site` (브랜치 `main`) · Vercel 프로젝트 `mustip-site-beff`

## 1. 전부 내리기 (가장 빠른 방법)

모든 가이드가 공개 목록에서 사라집니다. 아래 둘 중 하나를 하고, **반드시 다시 배포**해야 적용됩니다.

**방법 A. GitHub 웹에서 파일 만들기**
1. GitHub의 `hyenlient-stack/mustip-site` 저장소 루트에서 Add file > Create new file.
2. 파일 이름 칸에 `content/HOLD` 입력 (GitHub 편집기가 폴더를 이미 채워 두면 `HOLD`만 입력). 결과 경로가 content/HOLD인지 확인. 내용은 아무 한 줄이면 됩니다 (예: hold. GitHub 편집기가 빈 파일을 거부할 수 있습니다). 대소문자·전각은 상관없고, `HOLD.txt`·`hold.md`·`.hold`·`HOLD (1).txt`처럼 이름에 `hold`가 들어가기만 하면 파일이든 폴더든 작동합니다. 단, `content` 폴더 **바로 안**에 있어야 합니다 (`content/guides/HOLD`는 작동하지 않습니다).
3. Commit directly to `main`으로 저장. Vercel이 자동 배포합니다.

**방법 B. Vercel 환경변수**
1. Vercel > 프로젝트 `mustip-site-beff` > Settings > Environment Variables.
2. `CONTENT_HOLD` = `1` 추가 (Production 포함). 비어 있지 않고 `0`·`false`가 아닌 값이면 작동합니다.
3. Deployments > 최신 Production 배포 > Redeploy.

**확인**
- Vercel > Deployments에서 새 배포가 성공(초록색, Ready)했는지 봅니다. **배포가 실패(빨간색)하면 이전 버전이 계속 공개 중입니다: Vercel Deployments에서 상태를 확인**하고, 실패했으면 2번(이전 배포로 되돌리기)이나 방법 B를 씁니다. (HOLD가 켜져 있으면 글 파일의 형식 오류, `.env*` 파일 문제, `content/` 안의 개인키가 있어도 `content:check`는 크게 경고만 하고 배포는 실패하지 않게 되어 있습니다. HOLD를 풀기 전에 그 문제부터 고치세요.)
- 사이트의 가이드 목록에 가이드가 하나도 보이지 않는다.
- https://www.mustip.co.kr/sitemap.xml 에 가이드 주소(`/guides/…`)가 없다.

**되돌리기(다시 공개)**: `content/HOLD` 파일 삭제 또는 `CONTENT_HOLD` 삭제 후 다시 배포. 각 글의 승인은 그대로 유지됩니다.

## 2. Vercel에서 이전 배포로 되돌리기

1. Vercel > 프로젝트 `mustip-site-beff` > Deployments.
2. 문제 없던 이전 Production 배포를 찾아 오른쪽 `⋯` 메뉴에서 **Instant Rollback** 또는 **Promote to Production** 선택 (메뉴 이름은 화면에 따라 다를 수 있음).
3. 확인 후 사이트를 새로고침해 이전 상태인지 봅니다.

주의: 롤백 후에는 자동 배포가 멈출 수 있습니다. 문제를 고친 뒤 다시 정상 배포로 돌려놓으세요. 롤백은 코드·글만 되돌리며, Cloudflare·검색엔진에 남은 사본은 5번을 보세요.

## 3. 글 하나만 내리기

PC 터미널(프로젝트 폴더)에서 소유자가 직접 합니다.

```
pnpm content revoke <slug> --lang <ko|en|ja|zh> "<사유 5자 이상>"
```

예: `pnpm content revoke korea-patent-annual-fees --lang ko "금액 오류"`

언어는 반드시 `--lang`으로 적습니다 (생략하면 ko). `--lang` 없이 적은 단어는 모두 사유가 됩니다: `pnpm content revoke <slug> en 오류`는 **한국어(ko)** 를 사유 "en 오류"로 내립니다.

- `content/reviews/<slug>.jsonl`에 `revoked` 이벤트가 추가됩니다: 현재 본문의 해시, 그리고 아직 승인 상태인 이전 본문의 해시마다 한 줄씩 (`by: system`, 사유는 `note`). 승인 키가 설정된 터미널(`MUSTIP_APPROVER_KEY`, `MUSTIP_APPROVER_ALIAS`)에서 실행하면 `revoked`도 **서명되어 기록 체인에 들어갑니다**(`by`는 그 별칭). 이때 `NODE_OPTIONS`가 설정돼 있으면 거부합니다. 키 없이 한 revoke도 그대로 글을 내립니다 (체인에는 들어가지 않을 뿐입니다).
- 그다음 **commit + push**를 소유자가 합니다 (배포되어야 내려갑니다). 배포가 실패(빨간색)하면 이전 버전이 계속 공개 중입니다: Vercel Deployments에서 상태를 확인하세요.
- **revoke 줄은 지워질 수 있습니다.** 저장소에 쓸 수 있는 사람(또는 같은 계정의 AI)이 기록 파일에서 `revoked` 줄이나 끝부분의 서명된 줄들을 지우면, 이전의 서명된 승인이 만료 전이라면 다시 살아납니다. 커밋하면 내 PC의 덧붙이기 검사도 통과하고, Vercel에서는 그 검사를 하지 않습니다. 그래서 push 전에 소유자가 `content/reviews/*.jsonl`의 변경(diff)을 직접 봅니다: 기록 파일은 **줄이 늘어나기만** 해야 합니다.
- **확실히(영구적으로) 내리기: `REVOKED_HASHES`.** 급하거나 다시 살아나면 안 되는 글은 저장소 밖에서 막습니다: `pnpm content:check`가 그 글 옆에 보여 주는 `[...]` 안의 12자리(검수 자료의 확인번호와 같음)를 복사 → Vercel > Settings > Environment Variables > `REVOKED_HASHES`에 추가(여러 개는 쉼표로, Production과 Preview 모두) → Redeploy. 그 본문은 기록과 상관없이 어떤 환경에서도 공개되지 않습니다(`revoked by REVOKED_HASHES`). 같은 본문을 다시 공개하려면 그 값을 지우고 재배포합니다. 이 변수를 저장소의 `.env*` 파일에 적으면 `content:check`가 실패합니다.
- 서명 키가 설정돼 있는데 쓸 수 없으면(파일 없음, 별칭 없음, 키 불일치, `NODE_OPTIONS`) revoke는 **서명 없이** 기록하고 크게 경고합니다 (위의 이유로 `REVOKED_HASHES`가 확실한 방법입니다).
- 한국어 원문을 내리면 번역본도 함께 내려갑니다. 번역본만 내리려면 `--lang en`/`--lang ja`/`--lang zh`로 지정합니다.
- 글 파일 자체에 형식 오류가 있어도 revoke는 작동합니다: 그 글의 승인된 본문을 모두 취소하고 경고를 냅니다 (취소할 승인이 하나도 없으면 오류로 끝납니다).
- revoke 뒤에 "다음 배포 빌드가 실패하고 기존 공개본이 그대로 남습니다" 경고가 나오면, 다른 글·용어집·승인 기록 파일에 형식 오류가 있다는 뜻입니다. 그대로 push하면 배포가 실패해 내린 글이 계속 공개됩니다: 먼저 형식 오류를 고치거나 1번(content/HOLD)을 쓰세요.

**휴대폰으로 글 하나만 내리기**: GitHub 웹 편집기에서 `content/guides/<slug>/<lang>.md`를 열어 연필(Edit) 버튼 → 맨 위 `status: published`를 `status: draft`로 바꾸고 Commit directly to `main`. 배포가 끝나면 그 글은 공개되지 않습니다 (한국어 원문을 draft로 바꾸면 번역본도 내려갑니다).

**오탈자 고치기**: 파일 수정 → 다시 승인 → commit + push. **운영 사이트는 서명된 승인만 인정합니다**(8번). 그래서 승인은 둘 중 하나로 합니다:
- **권장: 텔레그램 버튼.** 소유자가 `pnpm content:send <slug> --lang <lang>` (검수 자료를 지금 원고로 만들고, `yes` 입력 뒤 검수 요청 기록과 PDF 발송을 한 번에 함) → PDF를 읽고 **승인** 버튼. `pnpm approver:run`이 켜져 있어야 합니다.
- **터미널 승인.** `pnpm content request <slug> --lang <lang>` (12자리 확인번호 출력) → 변리사 본인이 **승인 키가 설정된 터미널**(`MUSTIP_APPROVER_KEY`와 `MUSTIP_APPROVER_ALIAS`)에서 `pnpm content approve <slug> --lang <lang> <확인번호 12자리>`. 키 없이 승인하면 운영 배포에서는 무시되어 **그 글은 내려간 채로 남습니다**: `content/approver.pub`이 있는데 키가 없으면 `approve`가 크게 경고하고, 서명이 필요한 모드(`CONTENT_REQUIRE_SIG=1`)에서는 아예 거부합니다.

본문이 바뀌면 해시가 바뀌므로 이전 승인은 자동으로 효력을 잃고, 새 승인 전까지 그 글은 공개되지 않습니다. 새 본문이 승인된 뒤에는 이전 본문으로 되돌려도 예전 승인이 되살아나지 않습니다: 되돌린 본문도 다시 request → 변리사 승인을 거쳐야 공개됩니다 (가장 나중의 승인만 유효).
- **한국어 원문을 한 글자라도 고치면 모든 번역본(en/ja/zh)이 낡은(stale) 상태가 되어 함께 내려갑니다.** 번역본마다 다시: 원문의 새 해시를 `translation.fromHash`에 적고 → `pnpm content request <slug> --lang <lang>` → 변리사 승인 을 각각 해야 다시 공개됩니다.
- 이미 승인되어 공개 중인 글의 검수 자료(PDF)만 다시 필요하면 `pnpm content:pack <slug> --lang <lang>`을 씁니다. 승인 기록을 바꾸지 않습니다. (`pnpm content request`는 공개 중인 글에는 거부합니다: 요청을 기록하면 다시 승인될 때까지 그 글이 내려가기 때문입니다. 일부러 내리고 다시 요청하려면 `--again`.)
- `content/glossary.json`을 고치면 (용어 하나, 메모, `reviewed` 표시까지 포함) 모든 **번역본(en/ja/zh)**의 해시가 바뀌어 번역본을 모두 다시 승인받아야 합니다 (한국어 원문은 용어집과 무관하여 영향이 없습니다). 번역 점검 항목(`translation.checks`)을 바꿔도 그 번역본은 다시 승인받아야 합니다.
- `content` 안의 폴더·파일 이름은 소문자입니다 (`guides`, `reviews`, `glossary.json`). `Reviews`처럼 대문자가 섞이면 형식 오류로 배포가 실패합니다.

## 4. 인스타그램 게시물 삭제

계정은 사무소 소유입니다. 삭제는 **소유자만** 합니다 (AI·자동화 도구는 삭제하지 않습니다).
- 앱: 해당 게시물 > 오른쪽 위 `⋯` > 삭제 (메뉴 이름은 화면에 따라 다를 수 있음). 보관(보관함으로 이동)은 공개만 막고 지우지는 않습니다.
- API로 지우는 경우도 소유자가 직접, 공식 Instagram Graph API로만 합니다.
- 삭제 전에 게시물 화면을 캡처해 기록으로 남깁니다.

## 5. 검색엔진에서 내리기

먼저 해당 주소가 404/410을 반환하거나 `noindex`가 되도록 사이트 쪽을 정리(1번 또는 3번 후 배포)해야 합니다.

- **Google**: Search Console > 삭제(Removals) > 새 요청 > 임시 삭제. 주소 입력 후 제출. 임시 삭제는 약 6개월간 숨기며, 영구 제거는 404/410 또는 noindex로 합니다. (메뉴 이름은 화면에 따라 다를 수 있음)
- **Naver**: Search Advisor > 웹페이지 수집 > 삭제 요청 (정확한 메뉴 이름은 화면에서 확인; 메뉴 이름은 화면에 따라 다를 수 있음).
- **Bing**: Webmaster Tools > URL 차단 (Block URLs) (메뉴 이름은 화면에 따라 다를 수 있음).

AI 검색·캐시에는 별도 삭제 창구가 없습니다. 사이트에서 내려간 뒤 재수집될 때까지 기다려야 합니다.

## 6. 누구에게 알리나

- **담당 변리사에게 알림**: 모든 정정·내리기. 무엇을, 언제, 왜 내렸는지 한두 줄로.
- 의뢰인에게 전달된 오류(잘못된 금액·기한 등)가 있으면 담당 변리사가 판단해 해당 의뢰인에게 직접 정정 안내를 합니다.
- 기록: 사유와 시각을 `content/reviews/<slug>.jsonl`(revoke 사유)과 commit 메시지에 남깁니다.

## 7. 한계 (알아두세요)

- **날짜와 취소는 다음 배포 때에만 적용됩니다.** 페이지는 배포할 때 만들어지므로, 승인 만료(새 승인은 90일), 재검토 기한(reviewDue) 경과, 사실 항목의 시행·종료일, `revoke`, HOLD 파일은 사이트를 다시 배포하기 전까지 공개 사이트에 반영되지 않습니다. 해결책은 매일 자동 재빌드(Vercel deploy hook)이며 [`docs/ops/daily-rebuild.md`](daily-rebuild.md)에 있습니다. **첫 글을 공개하기 전에 설정**해야 합니다([`first-publish.md`](first-publish.md)). 그 전까지는 revoke·hold·만료 뒤에 손으로 다시 배포(Deployments > Redeploy)하고, 달력에 2027-03-01(시범 가이드 재검토 기한)과 2027-03-15(연차등록료 글의 2027-03-16 제도 변경 전날) 알림을 넣어 두세요.
- `approve`·`content:send` 명령이 터미널에서만 동작하게 막은 것은 **보강 장치이지 보안 경계가 아닙니다**. 같은 사용자 권한의 프로그램은 기록 파일을 직접 고칠 수 있고, winpty 같은 가상 터미널(pty) 도구로 스크립트에 진짜 터미널을 줄 수도 있습니다 (이 우회는 막지 못한다고 인정합니다). 같은 계정의 AI는 검사하는 코드 자체(`lib/content/gate.ts`, `sign.ts`, `next.config.ts`, `package.json`, `.env*`)와 사용자 환경변수도 바꿀 수 있습니다: 지문 고정은 글·기록의 위조를 막을 뿐 코드 변경은 막지 못하며, **push 전에 소유자가 변경 내용(diff)을 확인하는 것**이 통제입니다. 운영(Vercel) 빌드에서는 서명된 승인만 인정하지만(8번), **서명이 진짜 경계가 되려면 승인 봇(`pnpm approver:run`)과 개인키가 AI 세션이 읽을 수 없는 별도 OS 계정이나 별도 기기에서 돌아야 합니다.** 같은 Windows 계정에서 돌리면 같은 계정의 프로그램이 키를 읽어 서명할 수 있습니다. 어느 경우든 실제 통제는 소유자(변리사)의 직접 검토입니다.
- 내린 페이지도 검색엔진·Cloudflare·브라우저·AI 캐시에 한동안 남습니다. 즉시 사라지지 않습니다.
- 광고 문구 검사기는 경보 장치일 뿐이며, 변리사법 제8조의5 준수 여부는 변리사의 검토표가 판단합니다.

## 8. 서명과 승인 키 (운영 빌드)

**규칙.** 운영 빌드(Vercel)에서는 `approved` 기록에 승인 키(`content/approver.pub`)로 만든 유효한 서명이 있어야 승인으로 인정됩니다. 그 공개키의 지문이 Vercel 환경변수 `APPROVER_KEY_FPR`(고정값)과 같아야 하며, 같지 않거나 파일·환경변수가 없으면 어떤 글도 공개되지 않습니다. 서명이 없거나 틀린 승인은 **무시됩니다** (그 글은 "승인 대기"로 남습니다). 서명 없는 `revoked`·`requested`·`corrections`·`rejected` 기록도 남아 있는 동안은 효력이 있습니다 (내리는 데는 서명이 필요 없습니다). 단, **그 줄이 지워지면 효력도 사라집니다**: 영구적으로 막으려면 3번의 `REVOKED_HASHES`를 씁니다. 새 승인의 유효기간은 90일입니다(게이트는 6개월까지 된 예전 승인도 받아들입니다). 내 PC에서 `pnpm content:check`를 돌릴 때는 서명이 선택입니다. 빌드 로그와 `pnpm content:check`의 둘째 줄이 상태를 보여줍니다: `signatures: required, key fingerprint ok`가 정상, `mismatch`·`absent`는 공개가 막힌 상태입니다.

**키·토큰 보관.** 개인키(기본 `%LOCALAPPDATA%\mustip-approver\approver.key`)와 봇 토큰 파일은 저장소 밖에 둡니다. 채팅, 메일, git, 스크린샷, AI 대화에 붙이지 마세요. 개인키는 `content/` 안의 어떤 파일에도 들어가면 안 됩니다: `PRIVATE KEY` 블록이 보이면 `pnpm content:check`가 실패합니다.

**환경변수는 Vercel 설정에만.** `APPROVER_KEY_FPR`은 Vercel의 **모든 환경(Production과 Preview)**에 설정합니다. 빠진 환경의 배포에서는 어떤 글도 공개되지 않습니다. `APPROVER_KEY_FPR`·`CONTENT_REQUIRE_SIG`·`CONTENT_HOLD`·`REVOKED_HASHES`가 저장소의 `.env*` 파일에 **어떤 형태로든(주석 포함) 적혀 있으면** `pnpm content:check`가 실패하고 운영 빌드는 아무것도 공개하지 않습니다 (저장소 안의 파일은 AI가 쓸 수 있으므로). HOLD 중에는 크게 경고만 하고 실패하지 않습니다.

**기록 체인.** 서명된 줄마다 `prev`(같은 파일의 바로 앞 서명된 줄의 sha256)가 있고 서명에 포함됩니다 (`mustip-approval-v2`/`mustip-decision-v2`). 서명된 줄을 지우거나, 옮기거나, 복사해 붙이거나, 고치면 체인이 끊겨 **운영 빌드에서 그 파일의 모든 글이 내려갑니다** (같은 서명이 두 번 나오면 어디서든 신뢰하지 않음). `pnpm content:check`의 `LEDGER  reviews/<slug>.jsonl  …` 줄이 그 상태를 보여줍니다. **마지막 서명 줄(들)을 지우는 것은 체인으로는 보이지 않습니다.** 그래서 내 PC의 `content:check`는 실제 `content/`(`CONTENT_DIR` 미설정)에 한해 각 기록 파일이 git에 커밋된 내용 뒤에 덧붙이기만 했는지 검사합니다 (BOM·줄 끝 차이는 무시, 아니면 실패; git이 없거나 거부하면 `append-only check skipped: …` 한 줄). 이 검사는 **커밋하면 통과해 버리고 Vercel에서는 하지 않으므로** 보안 경계가 아닙니다: 통제는 push 전 소유자의 diff 확인, 급할 때의 `REVOKED_HASHES`, 그리고 90일 유효기간입니다. 정상 사용(봇, `approve`, `revoke`)으로는 체인이 끊기지 않습니다. 봇과 터미널이 **같은 순간에** 같은 파일에 서명하면 드물게 끊길 수 있습니다. 끊겼다면: 원인을 확인한 뒤(위조 의심이면 아래 "이상하게 동작할 때"), 그 글의 기록 파일을 소유자가 정리하고(git 이력에 남음) **커밋한 뒤**(커밋하기 전에는 덧붙이기 검사 때문에 내 PC의 `pnpm content:check`와 `pnpm build`가 실패합니다) 새로 `content:send` → 승인합니다.

### 정정 요청 (텔레그램 버튼)
1. 오탈자 등을 고칩니다.
2. 소유자가 `pnpm content:send <slug> --lang <lang>`를 실행합니다. 지금 원고로 검수 자료(HTML·PDF)를 만들고, 받는 사람·파일·메시지를 보여 준 뒤 `yes`를 입력하면 **그 자리에서** 검수 요청(`requested`, 그 HTML의 해시)을 기록하고 **방금 만든 PDF**를 보냅니다. 미리 만들어 둔 파일은 보내지 않습니다. 메시지에는 64자리 내용 해시와 12자리 확인번호가 있으니 PDF 맨 아래 해시와 같은지 봅니다. `pnpm approver:run`이 켜져 있어야 버튼이 처리됩니다. (`pnpm content request`는 내 PC용 검수 자료와 터미널 승인에만 필요합니다.)
3. PDF를 읽고 버튼을 누릅니다: **승인**(서명된 `approved` 기록), **수정 요청**(`corrections`), **반려**(`rejected`). 눌린 버튼은 지금 저장소 상태와 다시 대조하며, 그 사이 글이 바뀌었거나 취소·재요청이 있었으면 거부됩니다. 같은 버튼을 두 번 눌러도 한 번만 기록됩니다. 봇은 `MUSTIP_APPROVER_ALIAS`와 글의 `reviewedBy`가 다르면 서명하지 않고, `pending.json` 항목에 토큰으로 만든 확인값(MAC)이 없으면(다른 프로그램이 써 넣은 항목) 거부합니다. (`reviewedBy`는 내부 기록입니다. 공개 페이지의 작성자는 사무소(`author: firm`)이며, 정정할 때도 검수 변리사 이름을 페이지에 넣지 않습니다. 모든 가이드 페이지의 "광고책임변리사" 줄은 대한변리사회 변리사 광고에 관한 규정 제3조제2항에 따른 필수 표시로 `lib/site.ts`의 `AD_RESPONSIBLE_ATTORNEY`에서 오며, 글을 정정해도 그대로 둡니다. 광고책임변리사 지정이 바뀌면 소유자가 그 상수를 바꾸고 재배포합니다. 승인 해시에 들어가지 않으므로 승인은 다시 받을 필요가 없습니다.)
4. 기록(`content/reviews/<slug>.jsonl`)을 commit + push 하면 배포 때 반영됩니다 (소유자의 지시로).

### 키가 분실·노출됐거나 의심될 때 (교체 체크리스트)
먼저 필요하면 1번(HOLD)으로 전부 내립니다. 그다음:
- [ ] 승인 봇을 멈춥니다 (`pnpm approver:run` 창을 닫거나 Ctrl-C).
- [ ] 새 키를 **새 경로**에 만듭니다: 기존 `content/approver.pub`을 지우거나 옮긴 뒤 `pnpm approver:keygen --out <저장소 밖의 새 경로>` (기존 파일은 덮어쓰지 않고 거부합니다). 출력되는 새 지문을 기록합니다.
- [ ] `content/approver.pub`을 새 공개키로 교체하고 commit 합니다 (소유자의 지시로).
- [ ] Vercel > Settings > Environment Variables > `APPROVER_KEY_FPR`을 새 지문으로 바꿉니다 (**Production과 Preview 모두**).
- [ ] 환경변수 `MUSTIP_APPROVER_KEY`를 새 개인키 경로로 바꾸고(`MUSTIP_APPROVER_ALIAS`는 그대로), 옛 개인키 파일을 삭제합니다.
- [ ] 옛 키로 서명한 승인은 새 키로 검증되지 않으므로 **공개 중이던 모든 글의 승인이 효력을 잃습니다.** 글마다(언어마다) `content:send` → 버튼 승인을 다시 하고 재배포합니다. 새 키의 서명도 같은 기록 체인에 이어집니다. 그때까지 그 글은 공개되지 않습니다.
- [ ] 노출된 것이 개인키가 아니라 봇 토큰이면 아래를 따릅니다. 둘 다 의심되면 모두 합니다.

### 봇 토큰이 노출됐을 때
- [ ] 텔레그램 BotFather에서 **승인 봇**을 골라 `/revoke`로 토큰을 폐기하고 새 토큰을 받습니다. 새 토큰을 저장소 밖의 토큰 파일에 저장합니다 (`MUSTIP_APPROVER_BOT_TOKEN_FILE`이 가리키는 파일). 옛 토큰은 즉시 쓸 수 없습니다.
- [ ] 라우터 봇(OpenClaw)의 토큰이 노출됐다면 마찬가지로 BotFather에서 그 봇을 골라 `/revoke` 합니다 (`~/.openclaw`는 열지 않습니다. 새 토큰 반영은 소유자가 합니다).
- [ ] Vercel Deploy Hook URL이 노출됐다면 Vercel에서 그 Hook을 삭제하고 새로 만듭니다 ([`daily-rebuild.md`](daily-rebuild.md) 6번).
- [ ] 나중에 인스타그램을 연결한 경우, 노출된 Meta(Graph API) 토큰은 Meta 개발자 화면에서 폐기·재발급합니다 (아직 연결하지 않았다면 해당 없음).

### 승인 봇이 이상하게 동작할 때
승인하지 않은 글이 승인으로 기록됐거나, 모르는 기록이 생기거나, 알림이 이상하면:
1. **즉시 `pnpm approver:run`을 멈춥니다.**
2. **HOLD**(1번)로 전부 내리고 재배포합니다.
3. `content/reviews/<slug>.jsonl`의 최근 기록(`ref: telegram`, `note`의 `from#…`)을 확인합니다. 의심되는 글은 `pnpm content revoke`로 내립니다.
4. 키·토큰을 교체합니다 (위 체크리스트). 끝난 뒤에만 HOLD를 풉니다.
