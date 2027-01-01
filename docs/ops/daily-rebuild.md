# 매일 자동 재빌드 (Deploy Hook + 작업 스케줄러)

이 문서의 Vercel 메뉴 이름은 화면에 따라 달라질 수 있어, 확실하지 않은 곳에 `(메뉴 이름은 화면에 따라 다를 수 있음)`을 적었습니다.

사이트 https://www.mustip.co.kr · Vercel 프로젝트 `mustip-site-beff` · 브랜치 `main`

## 1. 무엇을 하고, 왜 필요한가

가이드 글의 공개 여부는 **빌드할 때만** 결정됩니다. 검토 기한(`reviewDue`)이 지나거나, 승인(`expires`)이 만료되거나, 사실의 적용 종료일(`effectiveUntil`)이 지나도, 사이트를 다시 빌드하지 않으면 공개 사이트는 그대로입니다. 그래서 매일 아침 Vercel에 "다시 빌드해 달라"는 요청(Deploy Hook으로 POST)을 보내, 기한이 지난 글이 늦어도 하루 안에 내려가게 합니다.

- 요청을 보내는 것은 `scripts/ops/trigger-rebuild.ts` (`pnpm ops:rebuild`) 입니다. 화면에는 호스트 이름만 나오고, 주소의 경로와 토큰은 어디에도(화면, 오류 메시지, 로그 파일) 나오지 않습니다.
- 매일 06:10(한국 시간)에 Windows 작업 스케줄러가 이것을 실행합니다 (`scripts/ops/register-rebuild-task.ps1`).
- 이 PC가 꺼져 있거나 로그인되어 있지 않으면 그날은 실행되지 않습니다 (다음에 로그인하면 놓친 실행을 한 번 합니다). 며칠 이상 PC를 쓰지 못한다면 Vercel에서 직접 Redeploy 하세요.
- 만료가 다가오는 글은 `pnpm content:digest`로 미리 확인할 수 있습니다 (30·14·7일 이내, 기한 경과 표시).

## 2. Deploy Hook 만들기 (소유자가 직접)

1. Vercel > 프로젝트 `mustip-site-beff` > Settings > Git > Deploy Hooks (메뉴 이름은 화면에 따라 다를 수 있음).
2. 이름(Name)에 `mustip-daily-rebuild`, 브랜치(Branch)에 `main`을 넣고 Create Hook.
3. 나오는 URL이 **비밀번호와 같은 비밀**입니다. 이 URL을 아는 사람은 누구나 배포를 일으킬 수 있습니다. 채팅, 메일, 문서, git, 스크린샷 어디에도 붙이지 마세요.

## 3. URL 보관 (파일 + 소유자만 읽기)

1. 폴더 `%LOCALAPPDATA%\mustip` 를 만들고, 그 안에 `hook.url` 파일을 만들어 **첫 줄에 URL 한 줄만** 저장합니다 (메모장 사용 가능).
2. 파일 권한을 본인 계정만 읽을 수 있게 제한합니다. PowerShell에서:
   ```powershell
   icacls "$env:LOCALAPPDATA\mustip\hook.url" /inheritance:r /grant:r "$($env:USERNAME):(R,W)"
   ```
3. 이 파일은 저장소(git) 밖에 있습니다. 저장소 안으로 옮기지 마세요.
4. 사용자 환경변수 `MUSTIP_HOOK_FILE`에 이 파일의 전체 경로를 설정합니다 (값은 URL이 아니라 **파일 경로**):
   ```powershell
   [Environment]::SetEnvironmentVariable("MUSTIP_HOOK_FILE", "$env:LOCALAPPDATA\mustip\hook.url", "User")
   ```
   새 터미널을 열어야 적용됩니다. 작업 스케줄러에 등록하는 스크립트는 이 URL을 읽지 않습니다.

## 4. 시험

1. `pnpm ops:rebuild -- --dry-run` → `would POST to host api.vercel.com` 처럼 호스트만 나오면 설정이 맞습니다 (요청은 보내지 않습니다).
2. `pnpm ops:rebuild` → `rebuild requested (host ...)` 가 나오고, Vercel > Deployments에 새 배포가 시작되면 성공입니다.
3. 실패하면 한 줄로 이유(HTTP 상태 코드, timeout, network error)가 나오고 종료 코드 1입니다. 자동으로 2번 더(2초, 5초 뒤) 시도합니다.
4. 실행 기록: `%LOCALAPPDATA%\mustip\rebuild.log` (한 줄에 시각과 결과. URL은 기록되지 않습니다).

## 5. 작업 스케줄러에 등록

```powershell
powershell -ExecutionPolicy Bypass -File scripts/ops/register-rebuild-task.ps1 -WhatIf
powershell -ExecutionPolicy Bypass -File scripts/ops/register-rebuild-task.ps1 -Force
```

- 먼저 `-WhatIf`로 작업 내용(매일 06:10, 배터리에서도 실행, 놓치면 가능할 때 실행, 두 번째 인스턴스 시작 안 함, 숨김, 로그인했을 때만)을 확인합니다. 아무것도 바뀌지 않습니다.
- `-Force` 없이 실행하면 하려는 일만 출력하고 끝납니다.
- 비밀번호는 저장하지 않습니다 (로그인한 동안에만 실행).

확인: 작업 스케줄러(Task Scheduler) > 작업 스케줄러 라이브러리 > `mustip-daily-rebuild` > 기록(History) 탭 (기록이 꺼져 있으면 오른쪽 "모든 작업 기록 사용"). 마지막 실행 결과가 `0x0`이면 성공입니다. 또는 `rebuild.log`의 마지막 줄을 봅니다.

## 6. 끄기·폐기

- 작업만 끄기: `powershell -ExecutionPolicy Bypass -File scripts/ops/register-rebuild-task.ps1 -Unregister -Force` (미리 보기는 `-Unregister -WhatIf`).
- **URL을 폐기(revoke)하려면** Vercel에서 그 Deploy Hook을 삭제하세요. 삭제하면 이전 URL은 즉시 쓸 수 없습니다. URL이 노출됐다고 의심되면: Hook 삭제 > 새 Hook 만들기 > `hook.url` 파일 교체.
- 환경변수 제거: `[Environment]::SetEnvironmentVariable("MUSTIP_HOOK_FILE", $null, "User")`

## 7. 실패했을 때

- **재빌드 요청이 실패** (종료 코드 1): 메시지의 HTTP 상태를 봅니다. 401/403/404는 Hook이 삭제됐거나 URL이 틀린 것입니다 (2번부터 다시). 5xx나 timeout은 Vercel 쪽 문제일 수 있으니 잠시 뒤 `pnpm ops:rebuild`를 다시 실행합니다. 급하면 Vercel > Deployments > 최신 Production 배포 > Redeploy.
- **요청은 됐는데 Vercel 배포가 실패**: 빌드가 실패해도 **이전 버전이 계속 공개**됩니다. 즉 기한이 지난 글도 이전 빌드 상태로 남아 있을 수 있으니 Vercel Deployments에서 실패 원인을 확인하세요. 글 파일에 형식 오류(`MALFORMED`)가 있으면 빌드가 실패합니다. 급히 내려야 하면 `docs/ops/correction-runbook.md`의 HOLD를 쓰세요.
- PC가 꺼져 있었던 날이 있으면 `rebuild.log`에 그날 줄이 없습니다. 기한이 임박한 글이 있다면(`pnpm content:digest`) 수동으로 재빌드하세요.

## 8. 첫 글 공개 전 체크리스트

첫 글을 공개하기 전에 해야 할 일은 [`docs/ops/first-publish.md`](first-publish.md)에 있습니다. 이 문서의 2~5번(Deploy Hook, 파일 보관, 시험, 작업 등록)은 그 체크리스트의 선행 조건입니다.
