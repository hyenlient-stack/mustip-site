<#
.SYNOPSIS
  Registers (or removes) the Task Scheduler task "mustip-daily-rebuild", which runs
  `node scripts/ops/trigger-rebuild.ts` every day at 06:10 local time (this machine is on KST).

.DESCRIPTION
  Date-based withdrawals (reviewDue, approval expiry, fact end dates) happen only when the site is
  built, so the site must be rebuilt daily. See docs/ops/daily-rebuild.md.

  This script NEVER reads the Vercel hook URL. The rebuild script finds it through the user-level
  environment variable MUSTIP_HOOK_FILE (a file path the owner sets). Without -Force the script only
  prints what it would do. -WhatIf prints the planned task and changes nothing. -Unregister removes
  the task (also needs -Force, or -WhatIf to preview). The task runs only while the user is logged on
  (no stored password), is allowed on battery, starts when available after a missed run, never starts
  a second instance, and is hidden.

.EXAMPLE
  powershell -File scripts/ops/register-rebuild-task.ps1 -WhatIf
  powershell -File scripts/ops/register-rebuild-task.ps1 -Force
  powershell -File scripts/ops/register-rebuild-task.ps1 -Unregister -Force
#>
[CmdletBinding()]
param(
  [switch]$WhatIf,
  [switch]$Unregister,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$TaskName = 'mustip-daily-rebuild'
$RepoPath = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
$NodePath = if ($NodeCmd) { $NodeCmd.Source } else { '<node not found: install Node first>' }
$Script = 'scripts/ops/trigger-rebuild.ts'
$Arguments = "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON $Script"
$At = '06:10'

if ($Unregister) {
  if ($WhatIf -or -not $Force) {
    Write-Output "Would remove the scheduled task '$TaskName'."
    if (-not $WhatIf) { Write-Output 'Nothing changed. Add -Force to remove it.' }
    exit 0
  }
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "Removed '$TaskName'."
  } else {
    Write-Output "No task named '$TaskName'; nothing to remove."
  }
  exit 0
}

Write-Output "Task:              $TaskName"
Write-Output "Runs:              $NodePath $Arguments"
Write-Output "Working directory: $RepoPath"
Write-Output "Schedule:          daily at $At (local time, KST)"
Write-Output "Settings:          allowed on battery, StartWhenAvailable, MultipleInstances IgnoreNew, hidden"
Write-Output "Account:           $env:USERDOMAIN\$env:USERNAME, only while logged on (no password stored)"
Write-Output "Hook:              read by trigger-rebuild.ts from the file named by MUSTIP_HOOK_FILE (this script never reads it)"

if ($WhatIf) { Write-Output 'WhatIf: nothing was registered.'; exit 0 }
if (-not $Force) { Write-Output 'Nothing changed. Run again with -Force to register this task (use -WhatIf to preview).'; exit 0 }
if (-not $NodeCmd) { Write-Error 'node was not found on PATH.'; exit 1 }

$action = New-ScheduledTaskAction -Execute $NodePath -Argument $Arguments -WorkingDirectory $RepoPath
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -Hidden
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Output "Registered '$TaskName'."
