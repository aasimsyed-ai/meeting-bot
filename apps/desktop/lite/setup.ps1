# Voice Assistant: installs for this Windows user only. No administrator rights are needed.
# Everything goes into one folder: %LOCALAPPDATA%\Voice Assistant, plus a desktop shortcut.
param([ValidateSet('Install', 'Uninstall')][string]$Action = 'Install', [switch]$Quiet)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$NodeVersion = 'v22.24.0'
$NodeSha256 = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
$Home2 = Join-Path $env:LOCALAPPDATA 'Voice Assistant'
$App = Join-Path $Home2 'app'
$Node = Join-Path $Home2 'node\node.exe'
$Link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voice Assistant.lnk'

function Stop-Running {
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Node } | Stop-Process -Force
  Start-Sleep -Milliseconds 500
}

function Get-Node {
  if ((Test-Path $Node) -and (& $Node --version) -eq $NodeVersion) { return }
  Write-Host 'Getting Node.js, the program that runs the scripts (about 35 MB)...'
  $zip = Join-Path $Home2 'node.zip'
  $new = Join-Path $Home2 'node-new'
  if (Test-Path $new) { Remove-Item $new -Recurse -Force }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest "https://nodejs.org/dist/$NodeVersion/node-$NodeVersion-win-x64.zip" -OutFile $zip -UseBasicParsing
  if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $NodeSha256) {
    Remove-Item $zip -Force
    throw 'The Node.js download did not match its checksum, so it was deleted. Please try again.'
  }
  Expand-Archive $zip $new
  $exe = Join-Path $new "node-$NodeVersion-win-x64\node.exe"
  $signed = Get-AuthenticodeSignature $exe
  if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Subject -notmatch 'OpenJS Foundation') {
    throw 'Node.js is not signed as expected, so it was not used.'
  }
  [void](New-Item -ItemType Directory -Force (Split-Path $Node))
  Move-Item $exe $Node -Force
  Remove-Item $new -Recurse -Force
  Remove-Item $zip -Force
}

function Install {
  if ([Environment]::OSVersion.Version.Build -lt 17763) { throw 'This needs Windows 10 (1809) or newer.' }
  [void](New-Item -ItemType Directory -Force $Home2)
  Stop-Running
  Get-Node
  if (Test-Path $App) { Remove-Item $App -Recurse -Force }
  Copy-Item $PSScriptRoot $App -Recurse
  $shell = New-Object -ComObject WScript.Shell
  $s = $shell.CreateShortcut($Link)
  $s.TargetPath = $Node
  $s.Arguments = '"' + (Join-Path $App 'voice-assistant.mjs') + '"'
  $s.WorkingDirectory = $App
  $s.WindowStyle = 7
  $s.IconLocation = "$env:SystemRoot\System32\SndVol.exe,0"
  $s.Save()
  Write-Host ''
  Write-Host 'Done. There is a "Voice Assistant" icon on your desktop.'
  if (-not $Quiet) { Start-Process $Link }
}

function Uninstall {
  Stop-Running
  if (Test-Path $Link) { Remove-Item $Link -Force }
  if (Test-Path $Home2) { Remove-Item $Home2 -Recurse -Force }
  Write-Host 'Voice Assistant and its settings were removed.'
}

try { & $Action }
catch {
  Write-Host ''
  Write-Host "It did not work: $($_.Exception.Message)"
  exit 1
}
