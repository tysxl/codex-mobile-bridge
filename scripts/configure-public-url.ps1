[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Origin,
  [string]$ConfigPath = '',
  [string]$TrustedProxyIp = '127.0.0.1',
  [switch]$RestartTask,
  [string]$TaskName = 'CodexMobileBridge'
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $ConfigPath) { $ConfigPath = Join-Path $Root 'codex.config.json' }
if (-not (Test-Path -LiteralPath $ConfigPath)) { throw "Missing $ConfigPath" }

$uri = $null
if (-not [Uri]::TryCreate($Origin, [UriKind]::Absolute, [ref]$uri)) { throw "Invalid Origin: $Origin" }
if ($uri.Scheme -ne 'https') { throw 'Public Origin must use https://.' }
if ($uri.AbsolutePath -ne '/' -or $uri.Query -or $uri.Fragment -or $uri.UserInfo) {
  throw 'Origin must contain only scheme, host, and optional port, for example https://codex.example.com.'
}

$cleanOrigin = $uri.GetLeftPart([UriPartial]::Authority)
$config = Get-Content -Raw -LiteralPath $ConfigPath | ConvertFrom-Json
if ($config.HOST -and $config.HOST -notin @('127.0.0.1', '::1', 'localhost')) {
  throw "Refusing to configure a public proxy while HOST=$($config.HOST). Keep the bridge bound to loopback."
}

$origins = [string[]]@($cleanOrigin)
$proxyIps = [string[]]@($TrustedProxyIp.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$config | Add-Member -NotePropertyName 'CODEX_ALLOWED_ORIGINS' -NotePropertyValue $origins -Force
$config | Add-Member -NotePropertyName 'CODEX_TRUSTED_PROXY_IPS' -NotePropertyValue $proxyIps -Force
$config | Add-Member -NotePropertyName 'CODEX_ALLOW_INSECURE_REMOTE' -NotePropertyValue $false -Force

$json = ($config | ConvertTo-Json -Depth 20) + "`n"
[System.IO.File]::WriteAllText($ConfigPath, $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Configured public origin: $cleanOrigin"
Write-Host "Trusted proxy IP: $TrustedProxyIp"
Write-Host 'Keep the reverse proxy on the VPS and reach the bridge only through HTTPS.'

if ($RestartTask) {
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($task) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    Start-ScheduledTask -TaskName $TaskName
    Write-Host "Restarted scheduled task: $TaskName"
  } else {
    Write-Warning "Scheduled task not found: $TaskName. Restart the local bridge manually."
  }
}
