[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$VpsHost,
  [string]$VpsUser = $env:USERNAME,
  [int]$SshPort = 22,
  [string]$IdentityFile = '',
  [string]$KnownHostsFile = '',
  [int]$RemotePort = 3101,
  [int]$LocalPort = 3001,
  [switch]$NonInteractive
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
$DataDir = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$LogPath = Join-Path $DataDir 'tunnel.log'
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
if ($NonInteractive) { $sshArgs += '-oBatchMode=yes' }
$sshArgs += "${VpsUser}@${VpsHost}"

Write-Host "Starting reverse tunnel: VPS 127.0.0.1:$RemotePort -> local 127.0.0.1:$LocalPort"
Write-Host "Log: $LogPath"

# A failed SSH attempt must not terminate the supervisor; retry until it works.
$ErrorActionPreference = 'Continue'
while ($true) {
  & $Ssh @sshArgs *>> $LogPath
  Start-Sleep -Seconds 5
}
