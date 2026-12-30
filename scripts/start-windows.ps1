[CmdletBinding()]
param(
  [switch]$NoLog
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $Root

$Node = (Get-Command node.exe -ErrorAction Stop).Source
if ($NoLog) {
  & $Node 'server.js'
} else {
  & $Node 'scripts\service-entry.mjs'
}
exit $LASTEXITCODE
