# 첫 가이드 공개 전 체크리스트

첫 가이드를 공개하기 **전에** 순서대로 따라 하세요. 각 항목 앞에 누가 하는지 적었습니다: **소유자**(본인이 직접) 또는 **AI**(도와줄 수 있는 일). 비밀(봇 토큰, 개인키, Deploy Hook 주소)은 어떤 항목에서도 AI에게 보여주거나 채팅·메일·git에 붙이지 않습니다. 이 문서의 Vercel·텔레그램 메뉴 이름은 화면에 따라 다를 수 있습니다.

사이트 https://www.mustip.co.kr · Vercel 프로젝트 `mustip-site-beff` · GitHub `hyenlient-stack/mustip-site` (브랜치 `main`)

현재 세 글(`korea-patent-annual-fees`, `korea-patent-office-action`, `korea-trademark-office-action`)은 모두 `status: draft`이며 공개되지 않습니다. 공개는 두 가지가 모두 있어야 됩니다: 소유자의 `status: published`와 유효한 서명된 승인.

## 1. 변리사의 최종 확인 (소유자 = 담당 변리사)

AI는 초안과 검수 자료까지만 만듭니다. 아래는 AI가 대신할 수 없는 열린 항목입니다 (광고 문구 검사기는 경보 장치일 뿐, 변리사법 제8조의5 준수는 변리사의 검토가 판단합니다).

- [ ] **소유자**: `korea-patent-annual-fees`의 금액표(연차 구간별 기본료·청구항 가산료)를 특허료 등의 징수규칙 별표 1 본문, 그리고 특허로 수수료 안내 페이지와 대조합니다. (그 페이지의 표기는 2023-08-01 기준이고, 별표 1과의 대조는 아직 하지 않았습니다.) 맞으면 본문의 `[확인 필요: 별표 1 본문과 대조]` 줄을 **소유자가** 지웁니다. 이 표시는 공개를 막는 장치이므로 AI는 지우지 않습니다.
- [ ] **소유자**: 새로 넣은 국가법령정보센터(law.go.kr) 주소를 하나씩 직접 열어 해당 조문이 맞는지 확인합니다 (특허법 제14조, 제52조, 제67조의3, 상표법 제185조·제189조·제190조·제193조의2·제45조와 부칙 등: 각 글의 `sources` 목록과 검수 자료의 체크리스트 기준).
- [ ] **소유자**: 두 가지 추론이 맞는지 판단합니다: (1) 상표 재심사 청구가 이후의 불복심판을 막지 않는다, (2) 2027-03-15까지 기간이 끝난 건에는 옛 규정이 계속 적용된다 (연차등록료 글).
- [ ] **소유자**: 마드리드 국제상표등록출원에 관한 "2회까지만" 표현(특허로 안내의 한 줄에서 읽은 내용)이 법적 근거와 맞는지 확인하고, 안내 문구를 확정합니다.
- [ ] **소유자**: 검토 목록의 나머지 항목도 확인합니다: 제13조 제2항 예외, 토요일 기산 표현("첫 번째 근무일"과 "그 다음 날"이 섞인 곳), 한 항목에 출처 두 개가 합쳐진 곳.
- [ ] **소유자**: 글마다 `datePublished`(공개일), `dateModified`(수정일), `lastVerified`(확인일)를 채웁니다 (`YYYY-MM-DD`, 한국 날짜, 오늘 이후 날짜는 안 됩니다). 이 날짜들은 승인 해시에 포함되므로 **8번(`content:send`) 전에** 끝내야 합니다. 보낸 뒤에 본문이나 날짜를 고치면 승인이 무효가 되어 다시 보내야 합니다.
- [ ] **AI**: `pnpm content:check`로 글별 남은 막힘(`would block publishing: ...`)을 보여줍니다. 각 글에 `[확인 필요: ...]` 표시가 남아 있지 않은지도 확인합니다 (AI는 표시를 지우지 않습니다).

## 2. 승인 봇 만들기 (소유자)

- [ ] **소유자**: 텔레그램에서 BotFather에게 `/newbot`을 보내 **승인 전용 새 봇**을 만듭니다 (OpenClaw 라우터 봇과 다른 봇).
- [ ] **소유자**: 받은 토큰을 **저장소 밖의 파일**에 한 줄로 저장합니다 (예: `%LOCALAPPDATA%\mustip-approver\bot.token`). 사용자 환경변수 `MUSTIP_APPROVER_BOT_TOKEN_FILE`에 그 **파일 경로**를 설정합니다 (토큰 자체가 아니라 경로). 토큰은 AI에게 보여주지 않고 대화에 붙이지 않습니다. 새 봇과 대화창을 열어 `/start`를 한 번 보냅니다 (봇이 먼저 말을 걸 수 있게).

## 3. 내 텔레그램 숫자 ID와 허용 목록 (소유자)

- [ ] **소유자**: 내 텔레그램 숫자 ID를 알아냅니다 (텔레그램의 사용자 ID 확인용 공개 봇을 쓰는 방법이 흔합니다. 어떤 방법이든 승인 봇의 토큰을 남에게 주거나 다른 서비스에 입력하지 마세요).
- [ ] **소유자**: 사용자 환경변수 `MUSTIP_APPROVER_ALLOW`에 그 숫자 하나만 설정합니다 (목록·부호·소수점·앞의 0은 거부됩니다). 이 ID가 아닌 사람이 누른 버튼은 아무 응답 없이 무시됩니다.

## 4. 선택, 권장: 승인 봇을 별도 Windows 계정에서 돌리기 (소유자)

- [ ] **소유자(선택)**: Windows에 승인 전용 계정을 하나 만들고(예: `mustip-approver`), 5~6번의 개인키, 봇 토큰 파일, **`pnpm approver:run`과 `pnpm content:send` 둘 다**를 그 계정으로 둡니다. 두 명령은 같은 상태 폴더(`pending.json`)를 써야 하므로 반드시 같은 계정에서, 같은 `MUSTIP_APPROVER_STATE`로 실행합니다 (예: 그 계정의 `%LOCALAPPDATA%\mustip-approver`; 두 명령 모두 이 환경변수를 같은 값으로 설정하거나 둘 다 비워 기본값을 씁니다). 개인키·토큰 파일과 상태 폴더의 권한(ACL)은 그 계정과 SYSTEM만 읽고 쓰게 하고 소유자의 평소 계정은 읽지 못하게 합니다 (`icacls`로 상속을 끊고 그 계정만 허용).
- [ ] **소유자(선택)**: 그 계정에 필요한 저장소 권한: 저장소 폴더 전체 **읽기**(코드, `content/guides/`, `messages/`, `node_modules/`; `content:send`가 검수 자료를 만들고 PDF를 그리기 위해), **쓰기**는 `content/reviews/`(봇과 `content:send`가 기록을 추가)와 `review-packs/`(`content:send`가 검수 자료를 씀)에만. Playwright 브라우저(PDF용)는 그 계정의 `%LOCALAPPDATA%\ms-playwright`에 한 번 설치해야 할 수 있습니다 (`pnpm exec playwright install chromium`을 그 계정으로).
- **이것이 막아 주는 것**: 소유자의 평소 계정에서 도는 AI 세션이나 프로그램이 개인키를 읽고 스스로 서명하는 일. 계정이 분리되어 있으면 평소 계정으로는 서명을 만들 수 없습니다.
- **막지 못하는 것**: 같은 계정에서 돌리면 위 보호가 없습니다 (그러면 서명은 "보안 경계"가 아니라 기록 형식일 뿐입니다). 분리해도 소유자가 직접 속아서 버튼을 누르는 것, PC 전체가 장악된 경우, 두 계정 모두에서 쓰이는 폴더(`content/reviews/`)에 대한 변조 시도는 막지 못합니다. 새로 써 넣은 위조 승인은 서명이 없어 운영 빌드에서 무시됩니다. 그러나 **저장소에 쓸 수 있는 누구나 기록 파일의 끝부분(서명된 revoke 등)이나 서명 없는 revoke 줄을 지워 이전의 서명된 승인을 만료 전까지 되살릴 수 있습니다** (커밋하면 내 PC의 덧붙이기 검사도 통과하고, Vercel은 그 검사를 하지 않습니다). 통제는 (1) push 전 소유자가 `content/reviews/*.jsonl` 변경을 직접 보는 것(줄이 늘어나기만 해야 함), (2) 급할 때 Vercel `REVOKED_HASHES`(`correction-runbook.md` 3번), (3) 새 승인의 90일 유효기간입니다. 글 내용에 대한 실제 통제는 소유자가 PDF를 읽는 것입니다.
- 계정을 분리하지 않기로 했다면 그 사실을 알고 진행합니다. 이 항목을 건너뛰어도 아래 절차는 그대로 작동합니다.
- 분리한 경우 `content:send`도 승인 계정에서 돌리므로 봇 토큰은 평소 계정에서 읽을 필요가 없습니다. `pending.json` 항목마다 토큰으로 만든 확인값(MAC)이 있어, 토큰 없는 다른 프로그램이 상태 폴더에 항목을 써 넣어도 봇이 거부합니다. 토큰이 샌 것 같으면 BotFather `/revoke`를 합니다 (`correction-runbook.md` 8번).
- 승인 계정에서 실행하는 터미널은 winpty 같은 가상 터미널(pty) 도구나 `NODE_OPTIONS` 없이 씁니다 (`content:send`·`approve`는 `NODE_OPTIONS`가 있으면 거부합니다. pty 도구로 진짜 터미널을 흉내 내는 것은 막지 못합니다).

## 5. 승인 키 만들기와 지문 고정 (소유자)

- [ ] **소유자**: 저장소 폴더에서 `pnpm approver:keygen` (4번을 했다면 승인 전용 계정의 폴더로 `--out <저장소 밖의 경로>`). 개인키는 저장소 밖에 만들어지고(기본 `%LOCALAPPDATA%\mustip-approver\approver.key`), 공개키는 `content/approver.pub`에 만들어지며, 출력에 **지문**(64자리 16진수)이 나옵니다. 개인키는 출력되지 않습니다. AI는 이 명령을 실행하거나 출력된 파일을 열지 않습니다.
- [ ] **소유자**: 환경변수 `MUSTIP_APPROVER_KEY`에 개인키 **파일 경로**를, `MUSTIP_APPROVER_ALIAS`에 서명하는 변리사의 별칭 `featured2`를 설정합니다 (승인 봇을 돌리는 계정에). 별칭이 없으면 봇과 `approve`가 서명을 거부하고, 글의 `reviewedBy`가 이 별칭과 다르면 그 글에는 서명하지 않습니다. (`reviewedBy`는 내부 기록일 뿐이고 공개 페이지의 작성자는 사무소(`author: firm`)입니다. 페이지에 표시되는 변리사 이름은 광고 규정 제3조제2항에 따른 광고책임변리사(`lib/site.ts`의 `AD_RESPONSIBLE_ATTORNEY`) 하나뿐입니다.)
- [ ] **소유자**: `content/approver.pub`을 commit 합니다 (공개키라 올려도 됩니다. 개인키 `*.key`는 `.gitignore`로 막혀 있지만 어떤 경우에도 올리지 않습니다).
- [ ] **소유자**: Vercel > Settings > Environment Variables에 `APPROVER_KEY_FPR` = 방금 출력된 지문을 **모든 환경(Production과 Preview)**에 추가합니다. 빠진 환경의 배포(예: Preview)에서는 어떤 글도 공개되지 않습니다. 환경변수는 다음 배포부터 적용됩니다.
- [ ] **소유자**: `APPROVER_KEY_FPR`·`CONTENT_REQUIRE_SIG`·`CONTENT_HOLD`·`REVOKED_HASHES`는 **Vercel 설정에만** 둡니다. 저장소의 `.env`, `.env.local`, `.env.production` 같은 파일에 (주석으로라도) 적으면 `pnpm content:check`가 실패하고 운영 빌드는 아무것도 공개하지 않습니다.

## 6. 승인 봇 켜기 (소유자)

- [ ] **소유자**: 별도 터미널 창(4번을 했다면 승인 전용 계정)에서 `pnpm approver:run`을 켜 둡니다. 토큰·허용 ID·키·별칭(`MUSTIP_APPROVER_ALIAS`) 중 하나라도 없거나 잘못되면 시작을 거부하고 어느 변수가 문제인지 알려줍니다 (값은 출력하지 않음). 승인하는 동안 이 창을 닫지 않습니다.

## 7. 매일 자동 재빌드 설정 (소유자)

글이 공개된 뒤 승인 만료·재검토 기한이 지나면 사이트를 다시 빌드해야 내려갑니다. 그래서 **첫 글을 공개하기 전에** 합니다.

- [ ] **소유자**: [`daily-rebuild.md`](daily-rebuild.md) 2~3번에 따라 Deploy Hook을 만들고 주소를 `%LOCALAPPDATA%\mustip\hook.url`에 저장하고 `MUSTIP_HOOK_FILE`을 설정합니다.
- [ ] **소유자**: `pnpm ops:rebuild -- --dry-run`, 이어서 `pnpm ops:rebuild`로 시험합니다 (Vercel에 새 배포가 시작되는지 확인).
- [ ] **소유자**: 같은 문서 5번으로 작업 스케줄러에 등록합니다 (`-WhatIf`로 먼저 미리 보기, 그다음 `-Force`).
- [ ] **AI**: 설정을 도와줄 수는 있지만 Hook 주소는 보지 않습니다. 결과(성공 메시지, 종료 코드)만 알려 주세요.

## 8. 검수 요청 → PDF 발송 → 버튼 승인 (소유자)

글 하나(언어 하나)마다 합니다. 한국어 원문을 먼저 합니다.

- [ ] **AI(선택)**: `pnpm content:pack <slug>`로 미리 볼 검수 자료를 만들어 보여 줄 수 있습니다 (기록은 바꾸지 않습니다). 텔레그램 승인에는 `pnpm content request`가 필요 없습니다.
- [ ] **소유자**: `pnpm content:send <slug>` 를 본인 터미널에서(4번을 했다면 승인 계정으로) 실행합니다. 지금 원고로 검수 자료를 만들고 받는 사람(허용 ID)·파일·메시지를 보여 줍니다. 맞으면 `yes`를 직접 입력하면 그때 검수 요청이 기록되고 **방금 만든 PDF**가 갑니다. 외국어는 `--lang en|ja|zh`. **AI는 이 명령을 실행하지 않습니다.**
- [ ] **소유자**: 텔레그램에서 받은 PDF를 끝까지 읽고 검토표(변리사법 제8조의5 포함)를 확인합니다. 메시지의 64자리 내용 해시가 PDF 맨 아래의 해시와 같은지 봅니다.
- [ ] **소유자**: 텔레그램에서 **승인** 버튼을 누릅니다 (고칠 곳이 있으면 수정 요청, 아니면 반려). `pnpm approver:run` 창에 기록했다는 한 줄이 나오고, 봇이 메시지를 "승인됨"으로 고쳐 영수증을 보냅니다. `content/reviews/<slug>.jsonl`에 서명된 `approved` 줄이 추가됩니다.
- [ ] **소유자**: 운영과 똑같이 서명을 검사해 보려면 환경변수 `CONTENT_REQUIRE_SIG=1`과 `APPROVER_KEY_FPR`(5번의 지문)을 이 터미널에만 설정하고 `pnpm content:check`를 실행합니다. 그 글이 PUBLISHED가 아니거나(`status`를 아직 안 바꿨다면 정상) 서명 오류가 나오면 원인을 먼저 해결합니다. 확인 뒤 그 환경변수는 지웁니다.

## 9. 공개하고 배포 확인 (소유자의 지시로 AI가 도울 수 있음)

- [ ] **소유자**: 글 맨 위의 `status: draft`를 `status: published`로 직접 바꿉니다 (AI는 바꾸지 않습니다. `status`는 승인 해시에 들어가지 않으므로 승인이 유지됩니다. 본문과 날짜는 이미 1번에서 끝났어야 합니다).
- [ ] **소유자**: commit + push 합니다 (소유자가 이 세션에서 지시한 경우에만 AI가 대신할 수 있습니다).
- [ ] **소유자**: Vercel > Deployments에서 새 Production 배포가 Ready인지 보고, 빌드 로그에 **`signatures: required, key fingerprint ok`** 가 있는지 확인합니다. `mismatch`나 `absent`이면 5번의 `APPROVER_KEY_FPR`과 `content/approver.pub`을 다시 확인합니다 (이때는 어떤 글도 공개되지 않습니다).
- [ ] **소유자**: 글 주소가 열리는지, 목록에 보이는지, 작성자 줄에 "작성 머스트 특허법률사무소"(영어 페이지는 "Written by MUST Patent Law Firm")와 "광고책임변리사 김영애"(영어 페이지는 "Attorney responsible for this advertisement Youngae Kim")가 보이고(인쇄 미리보기에서도), 검수 변리사 이름이나 "검수" 줄이 없는지, 번역본의 "The Korean original was reviewed by the firm on …" 문구와 날짜가 맞는지 봅니다. https://www.mustip.co.kr/sitemap.xml 에 글 주소가 들어 있는지도 봅니다.

## 10. 검색엔진에 사이트맵 제출 (첫 글이 공개된 뒤, 소유자)

- [ ] **소유자**: Google Search Console, Naver Search Advisor, Bing Webmaster Tools에 `https://www.mustip.co.kr/sitemap.xml`을 제출합니다 (이미 제출돼 있으면 다시 읽기 요청).
- [ ] **소유자 또는 AI**: 글 페이지의 소스 보기에서 `hreflang` 링크(언어별 주소)와 `canonical`이 맞는지, 공개하지 않은 언어의 주소가 들어 있지 않은지 확인합니다. Search Console의 URL 검사로도 봅니다.

## 11. 달력 알림 (소유자)

- [ ] **소유자**: **2027-03-01** (세 글의 재검토 기한 `reviewDue`)과 **2027-03-15** (연차등록료 글의 2027-03-16 제도 변경 전날)에 알림을 넣습니다.
- [ ] **소유자**: 각 승인의 만료(승인일 +90일) 한 달 전에도 알림을 넣습니다. `pnpm content:digest`가 30·14·7일 안에 닥친 만료를 보여줍니다.

## 12. 되돌리기·HOLD 연습 (소유자)

공개 직후, 급할 때 당황하지 않도록 한 번 연습합니다 ([`correction-runbook.md`](correction-runbook.md) 1~2번).

- [ ] **소유자**: `content/HOLD`(또는 Vercel `CONTENT_HOLD=1`)로 모든 가이드를 내리고 재배포 → 목록과 sitemap에서 사라졌는지 확인 → HOLD를 풀고 재배포 → 다시 나타나는지 확인합니다.
- [ ] **소유자**: Vercel Deployments에서 이전 배포로 되돌리기(Instant Rollback) 메뉴가 어디 있는지 확인만 해 둡니다 (실제로 되돌릴 필요는 없습니다).
- [ ] **소유자**: 키·토큰이 샜을 때의 교체 순서(`correction-runbook.md` 8번)를 한 번 읽어 둡니다.
- [ ] **소유자**: 글 하나를 영구적으로 내리는 `REVOKED_HASHES` 절차(`correction-runbook.md` 3번: `content:check`의 12자리 → Vercel 변수 → 재배포)를 한 번 읽어 둡니다. 서명 없는 revoke나 기록 끝부분은 저장소에서 지워질 수 있기 때문입니다.
