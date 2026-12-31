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
- Vercel > Deployments에서 새 배포가 성공(초록색, Ready)했는지 봅니다. **배포가 실패(빨간색)하면 이전 버전이 계속 공개 중입니다: Vercel Deployments에서 상태를 확인**하고, 실패했으면 2번(이전 배포로 되돌리기)이나 방법 B를 씁니다. (HOLD가 켜져 있으면 글 파일에 형식 오류가 있어도 배포는 실패하지 않게 되어 있습니다.)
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

- `content/reviews/<slug>.jsonl`에 `revoked` 이벤트가 추가됩니다: 현재 본문의 해시, 그리고 아직 승인 상태인 이전 본문의 해시마다 한 줄씩 (`by: system`, 사유는 `note`).
- 그다음 **commit + push**를 소유자가 합니다 (배포되어야 내려갑니다). 배포가 실패(빨간색)하면 이전 버전이 계속 공개 중입니다: Vercel Deployments에서 상태를 확인하세요.
- 한국어 원문을 내리면 번역본도 함께 내려갑니다. 번역본만 내리려면 `--lang en`/`--lang ja`/`--lang zh`로 지정합니다.
- 글 파일 자체에 형식 오류가 있어도 revoke는 작동합니다: 그 글의 승인된 본문을 모두 취소하고 경고를 냅니다 (취소할 승인이 하나도 없으면 오류로 끝납니다).
- revoke 뒤에 "다음 배포 빌드가 실패하고 기존 공개본이 그대로 남습니다" 경고가 나오면, 다른 글·용어집·승인 기록 파일에 형식 오류가 있다는 뜻입니다. 그대로 push하면 배포가 실패해 내린 글이 계속 공개됩니다: 먼저 형식 오류를 고치거나 1번(content/HOLD)을 쓰세요.

**휴대폰으로 글 하나만 내리기**: GitHub 웹 편집기에서 `content/guides/<slug>/<lang>.md`를 열어 연필(Edit) 버튼 → 맨 위 `status: published`를 `status: draft`로 바꾸고 Commit directly to `main`. 배포가 끝나면 그 글은 공개되지 않습니다 (한국어 원문을 draft로 바꾸면 번역본도 내려갑니다).

**오탈자 고치기**: 파일 수정 → `pnpm content request <slug> --lang <lang>` (검토 자료 생성, 12자리 확인번호 출력) → 변리사 검토 → 변리사 본인이 자기 터미널에서 `pnpm content approve <slug> --lang <lang> <확인번호 12자리>` → commit + push. 본문이 바뀌면 해시가 바뀌므로 이전 승인은 자동으로 효력을 잃고, 새 승인 전까지 그 글은 공개되지 않습니다. 새 본문이 승인된 뒤에는 이전 본문으로 되돌려도 예전 승인이 되살아나지 않습니다: 되돌린 본문도 다시 request → 변리사 승인을 거쳐야 공개됩니다 (가장 나중의 승인만 유효).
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

- **날짜와 취소는 다음 배포 때에만 적용됩니다.** 페이지는 배포할 때 만들어지므로, 승인 만료(6개월), 재검토 기한(reviewDue) 경과, 사실 항목의 시행·종료일, `revoke`, HOLD 파일은 사이트를 다시 배포하기 전까지 공개 사이트에 반영되지 않습니다. 해결책은 매일 자동 배포(Vercel deploy hook)이며, **첫 가이드를 공개하기 전에 가장 먼저 설정**해야 합니다. 그 전까지는 revoke·hold·만료 뒤에 손으로 다시 배포(Deployments > Redeploy)하고, 달력에 2027-03-01(시범 가이드 재검토 기한)과 2027-03-15(연차등록료 글의 2027-03-16 제도 변경 전날) 알림을 넣어 두세요.
- `approve` 명령이 터미널에서만 동작하게 막은 것은 **보강 장치이지 보안 경계가 아닙니다**. 같은 사용자 권한의 프로그램은 기록 파일을 직접 고칠 수 있습니다. 실제 통제는 소유자의 직접 검토이고, 추가 장치(AI가 아닌 두 번째 승인 봇, 서명된 기록)는 3차 작업으로 계획되어 있습니다.
- 내린 페이지도 검색엔진·Cloudflare·브라우저·AI 캐시에 한동안 남습니다. 즉시 사라지지 않습니다.
- 광고 문구 검사기는 경보 장치일 뿐이며, 변리사법 제8조의5 준수 여부는 변리사의 검토표가 판단합니다.
