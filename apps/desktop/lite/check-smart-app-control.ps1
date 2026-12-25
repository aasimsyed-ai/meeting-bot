# Used by CI only, on a machine that is thrown away afterwards. Turns on the rules of Windows
# Smart App Control, from the copy Microsoft ships for testing, then installs and uses the
# voice assistant. An unsigned program must be blocked, or the test proves nothing.
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'Only for CI: this changes what Windows allows to run.' }

$bad = "$env:RUNNER_TEMP\unsigned.exe"
Add-Type -TypeDefinition "public class P { public static void Main() { System.Console.WriteLine(`"ran $(Get-Random)`"); } }" -OutputAssembly $bad -OutputType ConsoleApplication
Write-Host "Before: $(& $bad)"

[xml]$xml = Get-Content "$env:SystemRoot\schemas\CodeIntegrity\ExamplePolicies\SmartAppControl.xml"
Write-Host 'Rules:'
$xml.SiPolicy.Rules.Rule | ForEach-Object { Write-Host "  $($_.Option)" }
# This option is only for Microsoft's own copy of the policy.
$xml.SiPolicy.Rules.Rule | Where-Object { $_.Option -match 'Conditional Windows Lockdown' } | ForEach-Object { [void]$_.ParentNode.RemoveChild($_) }
$policy = "$env:RUNNER_TEMP\sac.xml"
$xml.Save($policy)
Set-CIPolicyIdInfo -FilePath $policy -PolicyName 'SacTest' -ResetPolicyID | Out-Null
[xml]$xml = Get-Content $policy
$cip = "$env:RUNNER_TEMP\$($xml.SiPolicy.PolicyID).cip"
ConvertFrom-CIPolicy -XmlFilePath $policy -BinaryFilePath $cip | Out-Null
appidtel.exe start -mionly
CiTool.exe --update-policy $cip -json
Start-Sleep 5

$blocked = $false
try { $out = & $bad; Write-Host "After: $out" } catch { $blocked = $true; Write-Host "After: $($_.Exception.Message)" }
if (-not $blocked) { throw 'The unsigned program still ran, so the rules are not on.' }

Write-Host "`n== Install"
# The same line people paste, with the version of this test run.
Invoke-RestMethod "https://raw.githubusercontent.com/aasimsyed-ai/meeting-bot/$env:VOICE_ASSISTANT_REF/windows/get-voice-assistant.ps1" | Invoke-Expression
$home2 = "$env:LOCALAPPDATA\Voice Assistant"
$programs = @(Get-ChildItem $home2 -Recurse -File | Where-Object { $_.Extension -in '.exe', '.dll', '.node', '.sys' })
Write-Host "Program files installed: $($programs.FullName)"
if ($programs.Count -ne 1 -or $programs[0].Name -ne 'node.exe') { throw 'There should be only the signed Node.js' }

Write-Host "`n== Use"
& "$home2\node\node.exe" lite\check-installed.mjs "$home2\app" command.wav
if ($LASTEXITCODE -ne 0) { throw 'Using it failed' }

Write-Host "`n== Install again from the folder, as an update"
& '..\..\windows\voice-assistant\Install.cmd' -Quiet
if ($LASTEXITCODE -ne 0) { throw 'Install.cmd failed' }

Write-Host "`n== Open from the desktop icon"
Start-Process (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voice Assistant.lnk')
$title = $null
for ($i = 0; $i -lt 40 -and -not $title; $i++) {
  Start-Sleep 1
  $title = Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq 'Voice Assistant' } | Select-Object -First 1
}
if (-not $title) { throw 'The window did not open' }
Write-Host 'The window opened.'
[void]$title.CloseMainWindow()
Start-Sleep 12
if (Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$home2\node\node.exe" }) { throw 'It kept running after its window was closed' }
Write-Host 'Closing the window ended it.'

Write-Host "`n== Uninstall"
# With the window still open, as people would.
Start-Process (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Voice Assistant.lnk')
Start-Sleep 12
& "$home2\Uninstall.cmd"
Start-Sleep 5
if ($LASTEXITCODE -ne 0) { throw "Uninstall.cmd ended with $LASTEXITCODE" }
if (Test-Path $home2) { Get-ChildItem $home2 -Recurse | Select-Object -First 20 -ExpandProperty FullName; throw 'Uninstall.cmd left something behind' }

Write-Host "`n== What the rules blocked"
Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-CodeIntegrity/Operational'; Id = 3077 } -ErrorAction SilentlyContinue |
  ForEach-Object { ($_.Message -split "`n")[0] } | Select-Object -Unique -First 30
exit 0
