[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$VpsHost,
  [string]$VpsUser = $env:USERNAME,
  [int]$SshPort = 22,
  [string]$IdentityFile = '',
  [string]$KnownHostsFile = '',
  [int]$RemotePort = 3101,
  [int]$LocalPort = 3001,
  [string]$TaskName = 'CodexMobileTunnel',
  [switch]$StartNow
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$DataDir = Join-Path $Root 'data'
$Ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
$UserId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not $KnownHostsFile) { $KnownHostsFile = Join-Path $DataDir 'ssh\known_hosts' }

$sshArgs = @(
  '-N', '-T',
  '-o', 'ExitOnForwardFailure=yes',
  '-o', 'IdentitiesOnly=yes',
  '-o', 'PasswordAuthentication=no',
  '-o', 'StrictHostKeyChecking=yes',
  '-o', "UserKnownHostsFile=$KnownHostsFile",
  '-o', 'ServerAliveInterval=30',
  '-o', 'ServerAliveCountMax=3',
  '-p', "$SshPort",
  '-R', "127.0.0.1:${RemotePort}:127.0.0.1:${LocalPort}"
)
if ($IdentityFile) { $sshArgs += @('-i', $IdentityFile) }
$sshArgs += "${VpsUser}@${VpsHost}"

function Quote-SshArg([string]$Value) {
  if ($Value -match '[\s"]') { return '"' + ($Value -replace '"', '\"') + '"' }
  return $Value
}
$ArgumentString = ($sshArgs | ForEach-Object { Quote-SshArg $_ }) -join ' '

$Action = New-ScheduledTaskAction -Execute $Ssh -Argument $ArgumentString -WorkingDirectory $Root
$LogonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $UserId
$WatchdogTrigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) `
  -RepetitionInterval (New-TimeSpan -Minutes 1) `
  -RepetitionDuration (New-TimeSpan -Days 3650)
$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew `
  -Hidden
$Principal = New-ScheduledTaskPrincipal -UserId $UserId -LogonType Interactive -RunLevel Limited

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger @($LogonTrigger, $WatchdogTrigger) `
  -Settings $Settings `
  -Principal $Principal `
  -Description 'Reverse SSH tunnel for the local Codex Mobile Bridge.' `
  -Force | Out-Null

Write-Host "Installed scheduled task: $TaskName"
Write-Host "Tunnel: VPS 127.0.0.1:$RemotePort -> local 127.0.0.1:$LocalPort"
Write-Host "SSH: $Ssh"
if ($StartNow) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Started task: $TaskName"
}
