[CmdletBinding()]
param(
  [string]$TaskName = 'CodexMobileBridge',
  [switch]$StartNow
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$NodePath = (Get-Command node.exe -ErrorAction Stop).Source
$UserId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

$Action = New-ScheduledTaskAction -Execute $NodePath -Argument 'scripts\service-entry.mjs' -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $UserId
$WatchdogTrigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) `
  -RepetitionInterval (New-TimeSpan -Minutes 1) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -Hidden
$Principal = New-ScheduledTaskPrincipal -UserId $UserId -LogonType Interactive -RunLevel Limited

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger @($Trigger, $WatchdogTrigger) `
  -Settings $Settings `
  -Principal $Principal `
  -Description 'Local Codex Mobile Bridge for the current Windows user.' `
  -Force | Out-Null

Write-Host "Installed scheduled task: $TaskName"
Write-Host "Runs at logon as: $UserId"
Write-Host "Node: $NodePath"
if ($StartNow) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Started task: $TaskName"
}
