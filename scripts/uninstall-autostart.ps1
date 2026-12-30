[CmdletBinding()]
param(
  [string[]]$TaskName = @('CodexMobileBridge', 'CodexMobileTunnel')
)

$ErrorActionPreference = 'Stop'
foreach ($name in $TaskName) {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    Write-Host "Removed scheduled task: $name"
  } else {
    Write-Host "Scheduled task not found: $name"
  }
}
