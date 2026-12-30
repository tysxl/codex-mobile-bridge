[CmdletBinding()]
param(
  [string]$ShortcutName = 'Codex Mobile Bridge',
  [switch]$StartMenu
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Electron = Join-Path $Root 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path -LiteralPath $Electron)) {
  throw "Electron is not installed. Run 'npm install' in $Root first."
}

$Folder = if ($StartMenu) {
  Join-Path ([Environment]::GetFolderPath('Programs')) $ShortcutName
} else {
  [Environment]::GetFolderPath('Desktop')
}
New-Item -ItemType Directory -Force -Path $Folder | Out-Null
$LinkPath = Join-Path $Folder "$ShortcutName.lnk"
$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($LinkPath)
$Shortcut.TargetPath = $Electron
$Shortcut.Arguments = "`"$Root`""
$Shortcut.WorkingDirectory = $Root
$Shortcut.IconLocation = "$Electron,0"
$Shortcut.Description = 'Codex Mobile Bridge desktop control panel'
$Shortcut.Save()

Write-Host "Created desktop shortcut: $LinkPath"
Write-Host "Target: $Electron `"$Root`""
