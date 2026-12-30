[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ConfigPath = Join-Path $Root 'codex.config.json'
$DesktopConfigPath = Join-Path $Root 'desktop.config.json'
$DataDir = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$Sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$Targets = @(
  @{ Path = $ConfigPath; IsDir = $false },
  @{ Path = $DesktopConfigPath; IsDir = $false },
  @{ Path = $DataDir; IsDir = $true }
)

foreach ($target in $Targets) {
  if (-not (Test-Path -LiteralPath $target.Path)) { continue }
  $perm = if ($target.IsDir) { '(OI)(CI)F' } else { 'F' }
  & icacls.exe $target.Path /inheritance:r /grant:r "*${Sid}:$perm" "*S-1-5-18:$perm" "*S-1-5-32-544:$perm" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls failed for $($target.Path)" }
}

Write-Host 'Applied owner-only ACLs to codex.config.json, desktop.config.json, and data/.'
Write-Host 'The current user, SYSTEM, and local Administrators retain access.'
